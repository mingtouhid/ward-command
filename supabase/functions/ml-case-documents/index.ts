// Ward Sync R2.0.18 — private ML document archive API.
// This function authenticates Ward Sync's custom session token. Supabase Auth JWT
// verification is intentionally disabled because Ward Sync uses ward_sessions;
// every action is checked against r17_actor() before data or Storage is touched.

import { createClient } from "npm:@supabase/supabase-js@2";

const BUCKET = "ml-case-documents";
const MAX_FILE_BYTES = 20 * 1024 * 1024;
const CORS_HEADERS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, x-client-info, content-type, x-ward-session",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, "Content-Type": "application/json" },
  });
}

function serviceKey(): string {
  const ring = Deno.env.get("SUPABASE_SECRET_KEYS") || "";
  if (ring) {
    try {
      const parsed = JSON.parse(ring);
      if (typeof parsed === "string") return parsed;
      if (parsed && typeof parsed === "object") {
        const value = parsed.default || parsed.secret || parsed.service_role;
        if (typeof value === "string" && value) return value;
      }
    } catch {
      // Fall through to the conventional Supabase service-role environment variable.
    }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_SECRET_KEY") || "";
}

function cleanText(value: unknown, max: number): string {
  return String(value ?? "").trim().replace(/\s+/g, " ").slice(0, max);
}

function validUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value);
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (n) => n.toString(16).padStart(2, "0")).join("");
}

async function ensurePrivateBucket(admin: ReturnType<typeof createClient>) {
  const current = await admin.storage.getBucket(BUCKET);
  if (current.data) {
    if (current.data.public !== false) {
      throw new HttpError(500, "The ML document bucket is not private. Ask the administrator to correct its settings.");
    }
    return;
  }
  const created = await admin.storage.createBucket(BUCKET, {
    public: false,
    fileSizeLimit: MAX_FILE_BYTES,
    allowedMimeTypes: ["application/pdf"],
  });
  if (created.error && !/already exists|duplicate/i.test(created.error.message || "")) {
    throw new HttpError(500, "Private document storage could not be initialized.");
  }
  const check = await admin.storage.getBucket(BUCKET);
  if (check.error || !check.data || check.data.public !== false) {
    throw new HttpError(500, "Private document storage could not be verified.");
  }
}

async function actorFor(admin: ReturnType<typeof createClient>, token: string) {
  if (!validUuid(token)) throw new HttpError(401, "Your session has expired. Sign in again.");
  const result = await admin.rpc("r17_actor", { p_token: token });
  if (result.error || !result.data) throw new HttpError(401, "Your session has expired. Sign in again.");
  const actor = Array.isArray(result.data) ? result.data[0] : result.data;
  if (!actor || actor.actor_kind !== "ward") {
    throw new HttpError(403, "This account cannot access medico-legal documents.");
  }
  const role = String(actor.actor_role || "").toLowerCase();
  if (!["resident", "admin", "consultant"].includes(role)) {
    throw new HttpError(403, "This account cannot access medico-legal documents.");
  }
  return {
    id: String(actor.actor_id),
    role,
    name: cleanText(actor.actor_name, 120) || "Clinician",
    canWrite: role === "resident" || role === "admin",
    canDeleteOwn: role === "resident",
    canDeleteAny: role === "admin",
  };
}

async function requirePatient(admin: ReturnType<typeof createClient>, patientId: string) {
  if (!patientId || patientId.length > 200) throw new HttpError(400, "Invalid patient reference.");
  const patient = await admin.from("patients").select("id").eq("id", patientId).maybeSingle();
  if (patient.error || !patient.data) throw new HttpError(404, "Patient record not found.");
}

async function requireMlFlag(admin: ReturnType<typeof createClient>, patientId: string) {
  const snap = await admin.from("patient_snapshots").select("tags").eq("patient_id", patientId).maybeSingle();
  if (snap.error || !Array.isArray(snap.data?.tags) || !snap.data.tags.includes("ml")) {
    throw new HttpError(403, "Document scanning is available only for patients currently marked ML.");
  }
}

async function audit(
  admin: ReturnType<typeof createClient>,
  documentId: string,
  patientId: string,
  eventType: string,
  actor: { id: string; name: string },
  deletionReason?: string,
) {
  const result = await admin.from("ml_case_document_events").insert({
    document_id: documentId,
    patient_id: patientId,
    event_type: eventType,
    actor_id: actor.id,
    actor_name: actor.name,
    deletion_reason: deletionReason || null,
  });
  if (result.error) throw new HttpError(500, "The document audit event could not be saved.");
}

async function findDocument(admin: ReturnType<typeof createClient>, id: unknown) {
  if (!validUuid(id)) throw new HttpError(400, "Invalid document reference.");
  const result = await admin.from("ml_case_documents").select(
    "id,patient_id,storage_path,title,document_type,reference_number,page_count,size_bytes,sha256_hex,uploaded_by,uploaded_by_name,status,created_at,completed_at,retention_until,deletion_requested_at,deletion_requested_by,deletion_requested_by_name,deletion_reason,deleted_at,deleted_by,deleted_by_name",
  ).eq("id", id).maybeSingle();
  if (result.error || !result.data) throw new HttpError(404, "Document record not found.");
  return result.data;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS_HEADERS });
  if (req.method !== "POST") return json({ ok: false, error: "Method not allowed." }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL") || "";
    const key = serviceKey();
    if (!url || !key) throw new HttpError(500, "The document service is not configured.");

    const admin = createClient(url, key, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
    const token = req.headers.get("x-ward-session") || "";
    const actor = await actorFor(admin, token);
    const body = await req.json().catch(() => {
      throw new HttpError(400, "Invalid request body.");
    });
    const action = String(body?.action || "");
    const patientId = String(body?.patientId || "");

    if (action === "list") {
      await requirePatient(admin, patientId);
      const result = await admin.from("ml_case_documents").select(
        "id,patient_id,title,document_type,reference_number,page_count,size_bytes,uploaded_by,uploaded_by_name,status,created_at,completed_at,retention_until,deletion_requested_at,deletion_requested_by,deletion_requested_by_name,deletion_reason,deleted_at,deleted_by,deleted_by_name",
      ).eq("patient_id", patientId).order("created_at", { ascending: false });
      if (result.error) throw new HttpError(500, "The document list could not be loaded.");
      const rows = (result.data || []).filter((row) =>
        row.status !== "pending" || row.uploaded_by === actor.id
      ).map((row) => ({
        ...row,
        can_delete: actor.canDeleteAny || (actor.canDeleteOwn && row.uploaded_by === actor.id),
      }));
      for (const row of rows) {
        await audit(admin, row.id, patientId, "list_view", actor);
      }
      return json({ ok: true, documents: rows });
    }

    if (action === "initiate") {
      if (!actor.canWrite) throw new HttpError(403, "Your account is view-only.");
      await requirePatient(admin, patientId);
      await requireMlFlag(admin, patientId);

      const title = cleanText(body.title, 120);
      const documentType = String(body.documentType || "other");
      const referenceNumber = cleanText(body.referenceNumber, 100);
      const pageCount = Number(body.pageCount);
      const sizeBytes = Number(body.sizeBytes);
      const sha256 = String(body.sha256 || "").toLowerCase();
      const validTypes = ["mlc", "police_report", "consent", "court_order", "referral", "other"];

      if (!title) throw new HttpError(400, "Enter a document title.");
      if (!validTypes.includes(documentType)) throw new HttpError(400, "Invalid document category.");
      if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > 200) {
        throw new HttpError(400, "A document must contain between 1 and 200 pages.");
      }
      if (!Number.isInteger(sizeBytes) || sizeBytes < 1 || sizeBytes > MAX_FILE_BYTES) {
        throw new HttpError(413, "The PDF exceeds the 20 MB limit. Split it into smaller documents.");
      }
      if (!/^[a-f0-9]{64}$/.test(sha256)) throw new HttpError(400, "Invalid document checksum.");

      await ensurePrivateBucket(admin);
      const documentId = crypto.randomUUID();
      const storagePath = "cases/" + crypto.randomUUID() + "/" + documentId + ".pdf";
      const inserted = await admin.from("ml_case_documents").insert({
        id: documentId,
        patient_id: patientId,
        storage_path: storagePath,
        title,
        document_type: documentType,
        reference_number: referenceNumber || null,
        page_count: pageCount,
        size_bytes: sizeBytes,
        sha256_hex: sha256,
        content_type: "application/pdf",
        uploaded_by: actor.id,
        uploaded_by_name: actor.name,
        status: "pending",
      }).select("id").single();
      if (inserted.error || !inserted.data) {
        throw new HttpError(500, "The document record could not be created.");
      }

      const signed = await admin.storage.from(BUCKET).createSignedUploadUrl(storagePath);
      if (signed.error || !signed.data?.token) {
        throw new HttpError(500, "A secure upload link could not be created. The pending record has been retained for audit.");
      }
      await audit(admin, documentId, patientId, "upload_initiated", actor);
      return json({
        ok: true,
        documentId,
        path: storagePath,
        uploadToken: signed.data.token,
      });
    }

    if (action === "retry_upload") {
      if (!actor.canWrite) throw new HttpError(403, "Your account is view-only.");
      const doc = await findDocument(admin, body.documentId);
      if (doc.status !== "pending") throw new HttpError(409, "Only a pending upload can be retried.");
      if (doc.status === "stored") return json({ ok: true, alreadyUploaded: true });
      if (doc.uploaded_by !== actor.id && actor.role !== "admin") {
        throw new HttpError(403, "Only the uploading clinician or an administrator can retry this upload.");
      }
      const existing = await admin.storage.from(BUCKET).download(doc.storage_path);
      if (existing.data) {
        const current = new Uint8Array(await existing.data.arrayBuffer());
        if (current.length === Number(doc.size_bytes) &&
            current.length <= MAX_FILE_BYTES &&
            await sha256Hex(current) === doc.sha256_hex) {
          return json({ ok: true, alreadyUploaded: true });
        }
      }
      await ensurePrivateBucket(admin);
      const signed = await admin.storage.from(BUCKET).createSignedUploadUrl(doc.storage_path, { upsert: true });
      if (signed.error || !signed.data?.token) {
        throw new HttpError(500, "A new secure upload link could not be created.");
      }
      return json({ ok: true, path: doc.storage_path, uploadToken: signed.data.token, alreadyUploaded: false });
    }

    if (action === "complete") {
      if (!actor.canWrite) throw new HttpError(403, "Your account is view-only.");
      const doc = await findDocument(admin, body.documentId);
      if (doc.uploaded_by !== actor.id && actor.role !== "admin") {
        throw new HttpError(403, "Only the uploading clinician or an administrator can verify this upload.");
      }
      if (doc.status === "stored") {
        return json({ ok: true, documentId: doc.id, alreadyComplete: true });
      }
      if (doc.status !== "pending") {
        throw new HttpError(409, "This document is not in a state that can be completed.");
      }

      const downloaded = await admin.storage.from(BUCKET).download(doc.storage_path);
      if (downloaded.error || !downloaded.data) {
        throw new HttpError(409, "The PDF has not reached private storage yet. Retry verification after uploading.");
      }
      const bytes = new Uint8Array(await downloaded.data.arrayBuffer());
      if (bytes.length !== Number(doc.size_bytes) || bytes.length > MAX_FILE_BYTES) {
        throw new HttpError(422, "The stored file size does not match the scan. Do not discard the source pages; contact an administrator.");
      }
      const signature = new TextDecoder().decode(bytes.slice(0, 5));
      if (signature !== "%PDF-") throw new HttpError(422, "The uploaded file is not a valid PDF.");
      const actualHash = await sha256Hex(bytes);
      if (actualHash !== doc.sha256_hex) {
        throw new HttpError(422, "The stored PDF checksum does not match the original scan.");
      }

      const updated = await admin.from("ml_case_documents").update({
        status: "stored",
        completed_at: new Date().toISOString(),
      }).eq("id", doc.id).eq("status", "pending").select("id").maybeSingle();
      if (updated.error || !updated.data) {
        throw new HttpError(500, "The file was uploaded, but its archive record could not be finalized.");
      }
      await audit(admin, doc.id, doc.patient_id, "upload_completed", actor);
      return json({ ok: true, documentId: doc.id });
    }

    if (action === "delete") {
      const doc = await findDocument(admin, body.documentId);
      const allowed = actor.canDeleteAny || (actor.canDeleteOwn && doc.uploaded_by === actor.id);
      if (!allowed) {
        throw new HttpError(403, "Only the uploading resident or an administrator can delete this document.");
      }
      if (body.confirmation !== "DELETE") {
        throw new HttpError(400, "Type DELETE to confirm the document deletion.");
      }
      const reason = cleanText(body.reason, 500);
      if (reason.length < 20) {
        throw new HttpError(400, "Enter a deletion reason of at least 20 characters.");
      }
      if (doc.status === "deleted") return json({ ok: true, alreadyDeleted: true });
      if (doc.status === "pending") {
        throw new HttpError(409, "This document upload is not yet verified. Complete or resolve the pending upload first.");
      }
      if (doc.status !== "stored" && doc.status !== "deletion_pending") {
        throw new HttpError(409, "This document cannot be deleted from its current state.");
      }

      if (doc.status === "stored") {
        const requested = await admin.from("ml_case_documents").update({
          status: "deletion_pending",
          deletion_requested_at: new Date().toISOString(),
          deletion_requested_by: actor.id,
          deletion_requested_by_name: actor.name,
          deletion_reason: reason,
        }).eq("id", doc.id).eq("status", "stored").select("id").maybeSingle();
        if (requested.error || !requested.data) {
          throw new HttpError(409, "The deletion request could not be recorded. The file has not been deleted.");
        }
        // The reason is committed in the immutable document record before object removal.
        await audit(admin, doc.id, doc.patient_id, "deletion_requested", actor, reason);
      } else {
        // A failed prior attempt is retried only after a fresh explicit confirmation.
        await audit(admin, doc.id, doc.patient_id, "deletion_retry_requested", actor, reason);
      }

      const removed = await admin.storage.from(BUCKET).remove([doc.storage_path]);
      if (removed.error) {
        await audit(admin, doc.id, doc.patient_id, "deletion_failed", actor, reason).catch(() => {});
        throw new HttpError(502, "Storage did not confirm deletion. The archive has retained the file's pending-deletion state; retry only after reviewing the record.");
      }

      const completed = await admin.from("ml_case_documents").update({
        status: "deleted",
        deleted_at: new Date().toISOString(),
        deleted_by: actor.id,
        deleted_by_name: actor.name,
      }).eq("id", doc.id).eq("status", "deletion_pending").select("id").maybeSingle();
      if (completed.error || !completed.data) {
        await audit(admin, doc.id, doc.patient_id, "deletion_failed", actor, reason).catch(() => {});
        throw new HttpError(500, "The file was removed, but the tombstone could not be finalised. An administrator must reconcile this record.");
      }
      await audit(admin, doc.id, doc.patient_id, "deletion_completed", actor, reason);
      return json({ ok: true, documentId: doc.id, deleted: true });
    }

    if (action === "download") {
      const doc = await findDocument(admin, body.documentId);
      if (doc.status !== "stored") throw new HttpError(409, "This document is still being verified.");
      const signed = await admin.storage.from(BUCKET).createSignedUrl(doc.storage_path, 300);
      if (signed.error || !signed.data?.signedUrl) {
        throw new HttpError(500, "A secure document link could not be created.");
      }
      await audit(admin, doc.id, doc.patient_id, "download_link_issued", actor);
      return json({ ok: true, url: signed.data.signedUrl });
    }

    throw new HttpError(400, "Unknown document action.");
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    const message = error instanceof HttpError ? error.message : "The document service encountered an unexpected error.";
    if (status >= 500) console.error("ml-case-documents request failed", error instanceof Error ? error.name : "unknown");
    return json({ ok: false, error: message }, status);
  }
});
