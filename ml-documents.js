/* Ward Sync R2.0.18 — ML document scanner and private archive client.
   PDF/image processing stays on the device. Only the final PDF and non-clinical index
   metadata are sent to the authenticated Edge Function / private Storage bucket. */
(function () {
  "use strict";

  const BUCKET = "ml-case-documents";
  const MAX_FILE_BYTES = 20 * 1024 * 1024;
  const MAX_PAGES = 200;
  const A4_W = 595.28;
  const A4_H = 841.89;
  let context = null;
  let overlay = null;
  let stream = null;
  let pages = [];
  let docs = [];
  let lastPdfBlob = null;
  let pendingDocumentId = null;
  let deleteTargetId = null;
  let isDeleting = false;
  let isSaving = false;
  let wardOcrPromise = null;
  let pdfLibPromise = null;
  let objectUrls = [];

  const DOC_TYPES = {
    mlc: "MLC / hospital papers",
    police_report: "Police report / seizure list",
    consent: "Consent / attendant statement",
    court_order: "Court order / legal notice",
    referral: "Referral / transfer papers",
    other: "Other"
  };

  function esc(value) {
    return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function sizeLabel(n) {
    n = Number(n) || 0;
    if (n < 1024) return n + " B";
    if (n < 1024 * 1024) return (n / 1024).toFixed(0) + " KB";
    return (n / (1024 * 1024)).toFixed(2) + " MB";
  }

  function dateLabel(value) {
    const d = new Date(value || "");
    if (Number.isNaN(d.getTime())) return "Date unavailable";
    return d.toLocaleString("en-IN", {
      day: "2-digit", month: "short", year: "numeric",
      hour: "2-digit", minute: "2-digit"
    });
  }

  function ensureStyles() {
    if (document.getElementById("ward-ml-docs-style")) return;
    const style = document.createElement("style");
    style.id = "ward-ml-docs-style";
    style.textContent =
      ".ml-docs-overlay{position:fixed;inset:0;z-index:9998;display:flex;align-items:center;justify-content:center;padding:12px;background:var(--mask,rgba(0,0,0,.65));}" +
      ".ml-docs-dialog{width:min(100%,680px);max-height:min(92dvh,900px);display:flex;flex-direction:column;overflow:hidden;background:var(--panel,#fff);color:var(--ink,#111);border:1px solid var(--line,#ddd);border-radius:22px;box-shadow:0 18px 60px rgba(0,0,0,.3);}" +
      ".ml-docs-content{overflow:auto;padding:16px;overscroll-behavior:contain;}" +
      ".ml-docs-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin-bottom:12px;}" +
      ".ml-docs-head h2{font-size:18px;line-height:1.25;margin:0;}" +
      ".ml-docs-sub{font-size:12px;color:var(--muted);line-height:1.45;margin:0 0 12px;}" +
      ".ml-docs-actions{display:flex;flex-wrap:wrap;gap:8px;margin:10px 0;}" +
      ".ml-docs-btn{min-height:40px;border:1px solid var(--line);border-radius:12px;padding:8px 12px;background:var(--ghost,var(--panel2));color:var(--ink);font:inherit;font-size:13px;font-weight:700;cursor:pointer;}" +
      ".ml-docs-btn.primary{background:var(--teal);color:var(--btn-ink,#fff);border-color:var(--teal);}" +
      ".ml-docs-btn.danger{background:var(--danger-bg,rgba(185,28,28,.1));color:var(--danger);border-color:var(--danger);}" +
      ".ml-docs-btn.danger-solid{background:var(--danger,#b91c1c);color:#fff;border-color:var(--danger,#b91c1c);}" +
      ".ml-docs-confirm-phrase{font-weight:800;letter-spacing:.08em;text-transform:uppercase;}" +
      ".ml-docs-warning{border:1px solid var(--danger);background:var(--danger-bg,rgba(185,28,28,.1));color:var(--danger);padding:12px;border-radius:12px;font-size:12px;line-height:1.5;margin:10px 0;}" +
      ".ml-docs-btn:disabled{opacity:.55;cursor:wait;}" +
      ".ml-docs-field{display:block;margin:10px 0;}" +
      ".ml-docs-field>span{display:block;font-size:12px;font-weight:700;margin:0 0 5px;color:var(--muted);}" +
      ".ml-docs-field input:not([type=checkbox]),.ml-docs-field select{width:100%;min-height:42px;border-radius:11px;border:1px solid var(--line);background:var(--panel);color:var(--ink);padding:9px 11px;font:inherit;font-size:14px;}" +
      ".ml-docs-field input[type=checkbox]{width:18px;min-height:18px;vertical-align:middle;margin:0 8px 0 0;accent-color:var(--danger);}" +
      ".ml-docs-camera{width:100%;max-height:42dvh;object-fit:contain;background:#111;border-radius:14px;margin-top:8px;display:none;}" +
      ".ml-docs-tray{display:grid;grid-template-columns:repeat(auto-fill,minmax(120px,1fr));gap:8px;margin:10px 0;}" +
      ".ml-docs-page{position:relative;border:1px solid var(--line);border-radius:12px;padding:6px;min-width:0;background:var(--panel2);}" +
      ".ml-docs-page img{width:100%;height:94px;object-fit:contain;border-radius:7px;background:#fff;display:block;}" +
      ".ml-docs-page small{display:block;margin:5px 0 2px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;color:var(--muted);font-size:11px;}" +
      ".ml-docs-page button{border:0;border-radius:7px;padding:4px 7px;background:var(--ghost);color:var(--ink);font-size:11px;margin:2px 2px 0 0;}" +
      ".ml-docs-page .ml-docs-pdf-icon{height:94px;display:flex;align-items:center;justify-content:center;font-weight:800;color:var(--danger);font-size:20px;background:var(--panel);border-radius:7px;}" +
      ".ml-docs-card{border:1px solid var(--line);border-radius:13px;padding:11px;margin:8px 0;background:var(--panel);}" +
      ".ml-docs-card b{font-size:14px;line-height:1.35;display:block;overflow-wrap:anywhere;}" +
      ".ml-docs-meta{font-size:11px;color:var(--muted);line-height:1.5;margin-top:5px;}" +
      ".ml-docs-error{border:1px solid rgba(185,28,28,.3);background:rgba(185,28,28,.08);color:var(--danger);padding:9px 11px;border-radius:10px;margin:9px 0;font-size:12px;line-height:1.45;}" +
      ".ml-docs-note{border:1px solid var(--line);background:var(--panel2);padding:9px 11px;border-radius:10px;color:var(--muted);font-size:12px;line-height:1.5;margin:10px 0;}" +
      ".ml-docs-link{display:inline-block;color:var(--teal);font-weight:700;font-size:13px;margin-top:8px;overflow-wrap:anywhere;}" +
      "@media(max-width:600px){.ml-docs-overlay{padding:0;align-items:flex-end}.ml-docs-dialog{width:100%;max-height:94dvh;border-radius:22px 22px 0 0;padding-bottom:env(safe-area-inset-bottom,0px)}.ml-docs-content{padding:15px 14px 18px;}}" +
      "@media print{.ml-docs-overlay{display:none!important;}}";
    document.head.appendChild(style);
  }

  function closeStream() {
    if (stream) {
      try { stream.getTracks().forEach(function (track) { track.stop(); }); } catch (e) {}
    }
    stream = null;
  }

  function cleanPageUrls() {
    objectUrls.forEach(function (url) { try { URL.revokeObjectURL(url); } catch (e) {} });
    objectUrls = [];
  }

  function close() {
    closeStream();
    cleanPageUrls();
    pages = [];
    lastPdfBlob = null;
    pendingDocumentId = null;
    deleteTargetId = null;
    if (overlay && overlay.parentNode) overlay.parentNode.removeChild(overlay);
    overlay = null;
  }

  function mount(content) {
    ensureStyles();
    if (!overlay) {
      overlay = document.createElement("div");
      overlay.className = "ml-docs-overlay";
      overlay.setAttribute("role", "dialog");
      overlay.setAttribute("aria-modal", "true");
      overlay.addEventListener("click", function (event) {
        if (event.target === overlay) close();
      });
      document.body.appendChild(overlay);
    }
    closeStream();
    overlay.innerHTML = '<div class="ml-docs-dialog"><div class="ml-docs-content">' + content + "</div></div>";
  }

  function showError(message) {
    const node = overlay && overlay.querySelector("#mlDocError");
    if (node) {
      node.textContent = String(message || "Something went wrong.");
      node.style.display = "block";
    } else {
      window.alert(String(message || "Something went wrong."));
    }
  }

  function invoke(action, payload) {
    if (!context || !context.client || !context.token) {
      return Promise.reject(new Error("The ward session is unavailable. Sign in again."));
    }
    return context.client.functions.invoke("ml-case-documents", {
      body: Object.assign({ action: action }, payload || {}),
      headers: { "x-ward-session": context.token }
    }).then(function (result) {
      if (result.error) throw new Error(result.error.message || "The document service could not be reached.");
      if (!result.data || result.data.ok !== true) {
        throw new Error(result.data && result.data.error ? result.data.error : "The document request failed.");
      }
      return result.data;
    });
  }

  function managerHtml() {
    const uploadButton = context && context.canWrite && context.isML
      ? '<button class="ml-docs-btn primary" type="button" onclick="WardMLDocs.beginScan()">Scan / add pages</button>'
      : "";
    return '<div class="ml-docs-head"><h2>Medico-legal documents</h2><button class="ml-docs-btn" type="button" onclick="WardMLDocs.close()">Close</button></div>' +
      '<p class="ml-docs-sub">' + esc(context.patientName || "Patient") + ' · ' + esc(context.patientId || "") + '</p>' +
      '<p class="ml-docs-note">Scanned PDFs are stored in a private archive. Completed records carry a 20-year minimum retention date. There is no automatic deletion or expiry. Manual deletion is restricted and permanently audited.</p>' +
      '<div class="ml-docs-actions">' + uploadButton + '<button class="ml-docs-btn" type="button" onclick="WardMLDocs.refresh()">Refresh</button></div>' +
      '<div id="mlDocumentsList"><p class="ml-docs-sub">Loading archive…</p></div>' +
      '<div id="mlDocError" class="ml-docs-error" role="alert" style="display:none"></div>' +
      '<a id="mlDocFallbackDownload" class="ml-docs-link" style="display:none" target="_blank" rel="noopener">Open document</a>';
  }

  function renderDocuments() {
    const host = overlay && overlay.querySelector("#mlDocumentsList");
    if (!host) return;
    if (!docs.length) {
      host.innerHTML = '<div class="ml-docs-note">No scanned documents are recorded for this patient.</div>';
      return;
    }
    host.innerHTML = docs.map(function (doc) {
      const pending = doc.status === "pending";
      const deletionPending = doc.status === "deletion_pending";
      const deleted = doc.status === "deleted";
      const type = DOC_TYPES[doc.document_type] || "Other";
      const ref = doc.reference_number ? " · Ref: " + esc(doc.reference_number) : "";
      let actions = "";
      if (pending) {
        actions = '<div class="ml-docs-actions"><button class="ml-docs-btn" type="button" onclick="WardMLDocs.verifyPending(\'' + esc(doc.id) + '\')">Verify upload</button></div>';
      } else if (deletionPending) {
        actions = doc.can_delete
          ? '<div class="ml-docs-actions"><button class="ml-docs-btn danger" type="button" onclick="WardMLDocs.openDeleteConfirm(\'' + esc(doc.id) + '\')">Retry deletion · confirm again</button></div>'
          : "";
      } else if (!deleted) {
        actions = '<div class="ml-docs-actions"><button class="ml-docs-btn primary" type="button" onclick="WardMLDocs.download(\'' + esc(doc.id) + '\')">Open / print PDF</button>' +
          (doc.can_delete ? '<button class="ml-docs-btn danger" type="button" onclick="WardMLDocs.openDeleteConfirm(\'' + esc(doc.id) + '\')">Delete</button>' : '') + '</div>';
      }
      let status = "";
      if (pending) status = '<span style="color:var(--warn)">Pending verification — not yet part of the completed archive</span>';
      else if (deletionPending) status = '<span style="color:var(--danger)">Deletion pending — file may still exist. No automatic retry will occur.</span><br>Request recorded ' + esc(dateLabel(doc.deletion_requested_at)) + ' by ' + esc(doc.deletion_requested_by_name || "Clinician") + '<br>Reason: ' + esc(doc.deletion_reason || "Not recorded");
      else if (deleted) status = '<span style="color:var(--muted)">File deleted manually</span><br>Deleted ' + esc(dateLabel(doc.deleted_at)) + ' by ' + esc(doc.deleted_by_name || "Clinician") + '<br>Reason: ' + esc(doc.deletion_reason || "Not recorded");
      else status = 'Retain until ' + esc(dateLabel(doc.retention_until));
      return '<div class="ml-docs-card"><b>' + esc(doc.title) + '</b>' +
        '<div class="ml-docs-meta">' + esc(type) + ' · ' + Number(doc.page_count || 0) + ' pages · ' + sizeLabel(doc.size_bytes) + ref + '<br>' +
        'Uploaded ' + esc(dateLabel(doc.created_at)) + ' by ' + esc(doc.uploaded_by_name || "Clinician") + '<br>' + status + '</div>' + actions + '</div>';
    }).join("");
  }

  function deleteConfirmHtml(doc) {
    const isRetry = doc.status === "deletion_pending";
    return '<div class="ml-docs-head"><h2>' + (isRetry ? "Retry document deletion" : "Delete medico-legal document") + '</h2><button class="ml-docs-btn" type="button" onclick="WardMLDocs.open()">Back</button></div>' +
      '<p class="ml-docs-sub">' + esc(doc.title) + ' · ' + Number(doc.page_count || 0) + ' pages · ' + sizeLabel(doc.size_bytes) + '</p>' +
      '<div class="ml-docs-warning"><b>PERMANENT FILE DELETION</b><br>This removes the PDF file from the private archive. The electronic file cannot be restored through Ward Sync. The database audit record, uploader details, checksum, timestamps and deletion reason will remain. Check for a court direction, police request, legal hold, statutory retention duty and an approved backup before proceeding. Do not delete the only available evidentiary copy.</div>' +
      '<label class="ml-docs-field"><span>Reason for deletion (required; at least 20 characters)</span><textarea id="mlDocDeleteReason" rows="4" maxlength="500" placeholder="Record the specific reason and authorisation for deleting this file." oninput="WardMLDocs.updateDeleteConfirmState()"></textarea></label>' +
      '<label class="ml-docs-field"><span>Type DELETE to confirm</span><input id="mlDocDeletePhrase" class="ml-docs-confirm-phrase" maxlength="6" autocomplete="off" placeholder="DELETE" oninput="WardMLDocs.updateDeleteConfirmState()"></label>' +
      '<label class="ml-docs-field"><input id="mlDocDeleteAck" type="checkbox" onchange="WardMLDocs.updateDeleteConfirmState()"> I have authority to delete this record, checked legal/retention requirements and understand that the PDF will be permanently removed while its audit tombstone remains.</label>' +
      '<div id="mlDocError" class="ml-docs-error" role="alert" style="display:none"></div>' +
      '<div class="ml-docs-actions"><button class="ml-docs-btn" type="button" onclick="WardMLDocs.open()">Cancel</button><button class="ml-docs-btn danger-solid" id="mlDocDeleteFinal" type="button" onclick="WardMLDocs.confirmDelete()" disabled>' + (isRetry ? "Confirm retry deletion" : "Continue to final warning") + '</button></div>';
  }

  function openDeleteConfirm(documentId) {
    const doc = docs.find(function (row) { return row.id === documentId; });
    if (!doc || !doc.can_delete || (doc.status !== "stored" && doc.status !== "deletion_pending")) return;
    deleteTargetId = documentId;
    mount(deleteConfirmHtml(doc));
  }

  function updateDeleteConfirmState() {
    const reason = overlay && overlay.querySelector("#mlDocDeleteReason");
    const phrase = overlay && overlay.querySelector("#mlDocDeletePhrase");
    const ack = overlay && overlay.querySelector("#mlDocDeleteAck");
    const button = overlay && overlay.querySelector("#mlDocDeleteFinal");
    if (!button) return;
    button.disabled = isDeleting || !reason || reason.value.trim().length < 20 ||
      !phrase || phrase.value.trim() !== "DELETE" || !ack || !ack.checked;
  }

  async function confirmDelete() {
    if (isDeleting || !deleteTargetId) return;
    const reasonNode = overlay && overlay.querySelector("#mlDocDeleteReason");
    const phraseNode = overlay && overlay.querySelector("#mlDocDeletePhrase");
    const ackNode = overlay && overlay.querySelector("#mlDocDeleteAck");
    const reason = reasonNode ? reasonNode.value.trim() : "";
    if (reason.length < 20 || reason.length > 500 || !phraseNode || phraseNode.value.trim() !== "DELETE" || !ackNode || !ackNode.checked) {
      showError("A reason of at least 20 characters, the exact word DELETE and the acknowledgement are required.");
      return;
    }
    const doc = docs.find(function (row) { return row.id === deleteTargetId; });
    if (!doc) return showError("The document record could not be found. Refresh the archive.");
    const finalOk = window.confirm(
      "FINAL CONFIRMATION\n\nDelete the PDF for: " + doc.title +
      "?\n\nThis is an irreversible manual action. The reason, your identity and the deletion time will be recorded. The file will not be deleted automatically at any later date.\n\nPress OK only if you have verified authority and legal retention requirements."
    );
    if (!finalOk) return;

    const button = overlay.querySelector("#mlDocDeleteFinal");
    isDeleting = true;
    if (button) { button.disabled = true; button.textContent = "Recording and deleting…"; }
    try {
      await invoke("delete", { documentId: deleteTargetId, reason: reason, confirmation: "DELETE" });
      isDeleting = false;
      deleteTargetId = null;
      mount(managerHtml());
      await refresh();
    } catch (error) {
      isDeleting = false;
      showError(error.message || "The deletion could not be completed.");
      if (button) { button.disabled = false; button.textContent = "Retry only after reviewing"; }
    }
  }

  async function refresh() {
    const host = overlay && overlay.querySelector("#mlDocumentsList");
    if (host) host.innerHTML = '<p class="ml-docs-sub">Loading archive…</p>';
    try {
      const result = await invoke("list", { patientId: context.patientId });
      docs = Array.isArray(result.documents) ? result.documents : [];
      renderDocuments();
    } catch (error) {
      if (host) host.innerHTML = "";
      showError(error.message);
    }
  }

  async function open() {
    if (!context || !context.canRead || !context.patientId) return;
    if (!context.client || !context.token) {
      window.alert("The ward session is unavailable. Sign in again.");
      return;
    }
    mount(managerHtml());
    await refresh();
  }

  function buttonHtml(canWrite) {
    if (!context || !context.isML || !context.canRead) return "";
    const label = canWrite ? "Scan documents" : "View documents";
    return '<button type="button" class="btn sm ghost" onclick="WardMLDocs.open()">' + label + '</button>';
  }

  function scannerHtml() {
    const canCamera = !!(navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    return '<div class="ml-docs-head"><h2>Scan ML documents</h2><button class="ml-docs-btn" type="button" onclick="WardMLDocs.open()">Back</button></div>' +
      '<p class="ml-docs-sub">' + esc(context.patientName || "Patient") + ' · multipage PDF</p>' +
      '<div class="ml-docs-actions">' +
      (canCamera ? '<button class="ml-docs-btn primary" type="button" onclick="WardMLDocs.startCamera()">Start camera</button>' : '') +
      '<label class="ml-docs-btn" for="mlDocFiles">Add images / PDF</label>' +
      '<input id="mlDocFiles" type="file" accept="application/pdf,image/*" multiple style="display:none" onchange="WardMLDocs.addFiles(this.files)">' +
      '</div>' +
      '<video id="mlDocVideo" class="ml-docs-camera" playsinline autoplay muted></video>' +
      '<div class="ml-docs-actions"><button class="ml-docs-btn primary" id="mlDocCapture" type="button" onclick="WardMLDocs.capturePage()" disabled>Capture page</button><button class="ml-docs-btn" type="button" onclick="WardMLDocs.stopCamera()">Stop camera</button></div>' +
      '<div class="ml-docs-note">Capture each page in order, or select multiple images / an existing multipage PDF. Move pages up or down before saving. Check the complete scan for legibility, correct orientation, signatures and stamps.</div>' +
      '<div id="mlDocPages" class="ml-docs-tray"></div>' +
      '<label class="ml-docs-field"><span>Document title *</span><input id="mlDocTitle" maxlength="120" placeholder="e.g. MLC papers – admission 04 Dec 2026"></label>' +
      '<label class="ml-docs-field"><span>Document category</span><select id="mlDocType">' +
      Object.keys(DOC_TYPES).map(function (key) { return '<option value="' + key + '">' + esc(DOC_TYPES[key]) + '</option>'; }).join("") +
      '</select></label>' +
      '<label class="ml-docs-field"><span>Reference / MLC number (optional)</span><input id="mlDocRef" maxlength="100" placeholder="Enter reference number"></label>' +
      '<label class="ml-docs-field"><span>Scan quality / compression</span><select id="mlDocMode">' +
      '<option value="gray">Grayscale – lossless, recommended for signatures and stamps</option>' +
      '<option value="bw">Compact black &amp; white – text-only pages</option>' +
      '<option value="color">Colour – retain coloured seals / markings</option>' +
      '</select></label>' +
      '<p class="ml-docs-sub">Image pages are processed locally at up to 300 DPI and packed into one PDF. PDFs selected from files are preserved or merged without rasterizing their pages. Maximum final PDF size: 20 MB; maximum: 200 pages.</p>' +
      '<div id="mlDocError" class="ml-docs-error" role="alert" style="display:none"></div>' +
      '<div class="ml-docs-actions"><button class="ml-docs-btn" type="button" onclick="WardMLDocs.open()">Cancel</button><button class="ml-docs-btn primary" id="mlDocSave" type="button" onclick="WardMLDocs.save()">Save to archive</button></div>';
  }

  function updatePageTray() {
    const host = overlay && overlay.querySelector("#mlDocPages");
    if (!host) return;
    if (!pages.length) {
      host.innerHTML = '<p class="ml-docs-sub">No pages added yet.</p>';
      return;
    }
    host.innerHTML = pages.map(function (page, index) {
      const preview = page.kind === "image"
        ? '<img src="' + esc(page.url) + '" alt="Page ' + (index + 1) + '">'
        : '<div class="ml-docs-pdf-icon">PDF</div>';
      return '<div class="ml-docs-page">' + preview +
        '<small>Page source ' + (index + 1) + ' · ' + esc(page.name || (page.kind === "pdf" ? "PDF" : "Image")) + '</small>' +
        '<button type="button" onclick="WardMLDocs.movePage(' + index + ',-1)" ' + (index === 0 ? "disabled" : "") + '>↑</button>' +
        '<button type="button" onclick="WardMLDocs.movePage(' + index + ',1)" ' + (index === pages.length - 1 ? "disabled" : "") + '>↓</button>' +
        '<button type="button" onclick="WardMLDocs.removePage(' + index + ')">Remove</button></div>';
    }).join("");
  }

  function beginScan() {
    if (!context || !context.canWrite || !context.isML) return;
    closeStream();
    pages = [];
    cleanPageUrls();
    lastPdfBlob = null;
    pendingDocumentId = null;
    mount(scannerHtml());
    updatePageTray();
  }

  async function startCamera() {
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      showError("Camera scanning is not supported in this browser. Add images from the device instead.");
      return;
    }
    try {
      closeStream();
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: "environment" }, width: { ideal: 3840 }, height: { ideal: 2160 } }
      });
      const video = overlay && overlay.querySelector("#mlDocVideo");
      if (!video) return closeStream();
      video.srcObject = stream;
      video.style.display = "block";
      await video.play();
      const capture = overlay.querySelector("#mlDocCapture");
      if (capture) capture.disabled = false;
    } catch (error) {
      closeStream();
      showError("Camera permission was not granted or the camera is unavailable. Use Add images / PDF instead.");
    }
  }

  function stopCamera() {
    closeStream();
    const video = overlay && overlay.querySelector("#mlDocVideo");
    if (video) {
      video.pause();
      video.srcObject = null;
      video.style.display = "none";
    }
    const capture = overlay && overlay.querySelector("#mlDocCapture");
    if (capture) capture.disabled = true;
  }

  function addPage(page) {
    if (pages.length >= MAX_PAGES) throw new Error("The document cannot exceed 200 pages.");
    if (page.url) objectUrls.push(page.url);
    pages.push(page);
  }

  function addFiles(fileList) {
    const selected = Array.from(fileList || []);
    const picker = overlay && overlay.querySelector("#mlDocFiles");
    if (picker) picker.value = "";
    try {
      selected.forEach(function (file) {
        const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(file.name || "");
        if (isPdf) addPage({ kind: "pdf", file: file, name: file.name });
        else if (/^image\//i.test(file.type)) {
          addPage({ kind: "image", blob: file, name: file.name, url: URL.createObjectURL(file) });
        } else {
          throw new Error("Unsupported file: " + (file.name || "unknown") + ". Select PDF or image files.");
        }
      });
      updatePageTray();
    } catch (error) {
      updatePageTray();
      showError(error.message);
    }
  }

  async function capturePage() {
    const video = overlay && overlay.querySelector("#mlDocVideo");
    if (!video || !stream || !video.videoWidth || !video.videoHeight) {
      showError("Start the camera before capturing a page.");
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext("2d", { alpha: false });
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(function (resolve) {
      canvas.toBlob(resolve, "image/jpeg", 0.96);
    });
    if (!blob) {
      showError("The camera image could not be captured.");
      return;
    }
    try {
      addPage({
        kind: "image",
        blob: blob,
        name: "Camera page " + (pages.length + 1),
        url: URL.createObjectURL(blob)
      });
      updatePageTray();
    } catch (error) {
      showError(error.message);
    }
  }

  function movePage(index, direction) {
    const next = index + direction;
    if (next < 0 || next >= pages.length) return;
    const item = pages.splice(index, 1)[0];
    pages.splice(next, 0, item);
    updatePageTray();
  }

  function removePage(index) {
    const page = pages[index];
    if (!page) return;
    if (page.url) {
      try { URL.revokeObjectURL(page.url); } catch (e) {}
      objectUrls = objectUrls.filter(function (url) { return url !== page.url; });
    }
    pages.splice(index, 1);
    updatePageTray();
  }

  function loadScript(src) {
    return new Promise(function (resolve, reject) {
      const script = document.createElement("script");
      script.src = src;
      script.async = true;
      script.onload = resolve;
      script.onerror = function () { reject(new Error("The PDF processing library could not be loaded.")); };
      document.head.appendChild(script);
    });
  }

  async function loadPdfLib() {
    if (window.PDFLib) return window.PDFLib;
    if (!pdfLibPromise) {
      pdfLibPromise = loadScript("https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js")
        .then(function () {
          if (!window.PDFLib) throw new Error("PDF processing is unavailable.");
          return window.PDFLib;
        }).catch(function (error) {
          pdfLibPromise = null;
          throw error;
        });
    }
    return pdfLibPromise;
  }

  async function loadWardOcr() {
    if (window.WardOCR) return window.WardOCR;
    if (!wardOcrPromise) {
      wardOcrPromise = loadScript("./ocr/ward-ocr.js").then(function () {
        return window.WardOCR || null;
      }).catch(function () {
        wardOcrPromise = null;
        return null;
      });
    }
    return wardOcrPromise;
  }

  function crcTable() {
    const table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      table[n] = c >>> 0;
    }
    return table;
  }
  const CRC_TABLE = crcTable();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function u32(value) {
    return new Uint8Array([(value >>> 24) & 255, (value >>> 16) & 255, (value >>> 8) & 255, value & 255]);
  }

  function joinBytes(parts) {
    const length = parts.reduce(function (sum, part) { return sum + part.length; }, 0);
    const out = new Uint8Array(length);
    let offset = 0;
    parts.forEach(function (part) { out.set(part, offset); offset += part.length; });
    return out;
  }

  function pngChunk(type, data) {
    const typeBytes = new TextEncoder().encode(type);
    const payload = joinBytes([typeBytes, data]);
    return joinBytes([u32(data.length), payload, u32(crc32(payload))]);
  }

  async function pngEncode(width, height, channels, pixels, bitDepth, threshold) {
    if (typeof CompressionStream !== "function") throw new Error("Lossless PDF compression is not supported by this browser.");
    const colorType = channels === 3 ? 2 : 0;
    const rowBytes = bitDepth === 1 ? Math.ceil(width / 8) : width * channels;
    const raw = new Uint8Array((rowBytes + 1) * height);
    for (let y = 0; y < height; y++) {
      const rowOffset = y * (rowBytes + 1);
      raw[rowOffset] = 0;
      if (bitDepth === 1) {
        const limit = Number(threshold) || 128;
        for (let x = 0; x < width; x++) {
          const black = pixels[y * width + x] < limit;
          if (!black) raw[rowOffset + 1 + (x >> 3)] |= (1 << (7 - (x & 7)));
        }
      } else {
        raw.set(pixels.subarray(y * rowBytes, (y + 1) * rowBytes), rowOffset + 1);
      }
    }
    const compressed = await new Response(
      new Blob([raw]).stream().pipeThrough(new CompressionStream("deflate"))
    ).arrayBuffer();
    const ihdr = new Uint8Array(13);
    ihdr.set(u32(width), 0);
    ihdr.set(u32(height), 4);
    ihdr[8] = bitDepth;
    ihdr[9] = colorType;
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;
    const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    return joinBytes([
      signature,
      pngChunk("IHDR", ihdr),
      pngChunk("IDAT", new Uint8Array(compressed)),
      pngChunk("IEND", new Uint8Array(0))
    ]);
  }

  function otsuThreshold(gray) {
    const hist = new Uint32Array(256);
    for (let i = 0; i < gray.length; i++) hist[gray[i]]++;
    let sum = 0;
    for (let i = 0; i < 256; i++) sum += i * hist[i];
    let sumBackground = 0, weightBackground = 0, maxVariance = 0, best = 150;
    for (let i = 0; i < 256; i++) {
      weightBackground += hist[i];
      if (!weightBackground) continue;
      const weightForeground = gray.length - weightBackground;
      if (!weightForeground) break;
      sumBackground += i * hist[i];
      const meanBackground = sumBackground / weightBackground;
      const meanForeground = (sum - sumBackground) / weightForeground;
      const variance = weightBackground * weightForeground *
        Math.pow(meanBackground - meanForeground, 2);
      if (variance > maxVariance) {
        maxVariance = variance;
        best = i;
      }
    }
    return Math.max(80, Math.min(220, best));
  }

  async function imagePageToPng(page, mode) {
    const bitmap = await createImageBitmap(page.blob);
    const scale = Math.min(1, 3508 / Math.max(bitmap.width, bitmap.height));
    const sourceWidth = Math.max(1, Math.round(bitmap.width * scale));
    const sourceHeight = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement("canvas");
    canvas.width = sourceWidth;
    canvas.height = sourceHeight;
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    ctx.drawImage(bitmap, 0, 0, sourceWidth, sourceHeight);
    bitmap.close && bitmap.close();
    const data = ctx.getImageData(0, 0, sourceWidth, sourceHeight);

    if (mode === "color") {
      const rgb = new Uint8Array(sourceWidth * sourceHeight * 3);
      for (let i = 0, j = 0; i < data.data.length; i += 4) {
        rgb[j++] = data.data[i];
        rgb[j++] = data.data[i + 1];
        rgb[j++] = data.data[i + 2];
      }
      return {
        bytes: await pngEncode(sourceWidth, sourceHeight, 3, rgb, 8, 0),
        width: sourceWidth, height: sourceHeight, warnings: []
      };
    }

    let gray, width = sourceWidth, height = sourceHeight, warnings = [];
    const engine = await loadWardOcr();
    if (engine && typeof engine.prepare === "function") {
      const prepared = engine.prepare(data.data, sourceWidth, sourceHeight, { longEdge: 3508 });
      gray = prepared.grey;
      width = prepared.w;
      height = prepared.h;
      if (prepared.quality && prepared.quality.blurry) warnings.push("A page may be blurred.");
      if (prepared.quality && prepared.quality.lowRes) warnings.push("A page has low camera resolution.");
      if (prepared.quality && !prepared.quality.pageFound) warnings.push("Page edges were not confidently detected; the full photo frame was retained.");
    } else {
      gray = new Uint8Array(sourceWidth * sourceHeight);
      for (let i = 0, j = 0; i < data.data.length; i += 4, j++) {
        gray[j] = (data.data[i] * 77 + data.data[i + 1] * 150 + data.data[i + 2] * 29) >> 8;
      }
    }
    const binary = mode === "bw";
    const png = await pngEncode(width, height, 1, gray, binary ? 1 : 8, binary ? otsuThreshold(gray) : 0);
    return { bytes: png, width: width, height: height, warnings: warnings };
  }

  async function buildPdf() {
    const PDF = await loadPdfLib();
    if (!pages.length) throw new Error("Add at least one page before saving.");
    const modeNode = overlay.querySelector("#mlDocMode");
    const mode = modeNode ? modeNode.value : "gray";
    const pdf = await PDF.PDFDocument.create();
    pdf.setTitle("Medico-legal document");
    pdf.setCreator("Ward Sync");
    pdf.setProducer("Ward Sync");
    let totalPages = 0;
    const warnings = [];

    if (pages.length === 1 && pages[0].kind === "pdf") {
      const bytes = new Uint8Array(await pages[0].file.arrayBuffer());
      const source = await PDF.PDFDocument.load(bytes, { updateMetadata: false });
      totalPages = source.getPageCount();
      if (!totalPages || totalPages > MAX_PAGES) throw new Error("The PDF must contain between 1 and 200 pages.");
      return { bytes: bytes, pageCount: totalPages, warnings: warnings };
    }

    for (let index = 0; index < pages.length; index++) {
      const item = pages[index];
      if (item.kind === "pdf") {
        const sourceBytes = new Uint8Array(await item.file.arrayBuffer());
        const source = await PDF.PDFDocument.load(sourceBytes, { updateMetadata: false });
        const count = source.getPageCount();
        if (totalPages + count > MAX_PAGES) throw new Error("The combined document cannot exceed 200 pages.");
        const copied = await pdf.copyPages(source, source.getPageIndices());
        copied.forEach(function (page) { pdf.addPage(page); });
        totalPages += copied.length;
        continue;
      }

      const scan = await imagePageToPng(item, mode);
      warnings.push.apply(warnings, scan.warnings);
      const image = await pdf.embedPng(scan.bytes);
      const landscape = image.width > image.height;
      const pageWidth = landscape ? A4_H : A4_W;
      const pageHeight = landscape ? A4_W : A4_H;
      const ratio = Math.min(pageWidth / image.width, pageHeight / image.height);
      const width = image.width * ratio;
      const height = image.height * ratio;
      const page = pdf.addPage([pageWidth, pageHeight]);
      page.drawImage(image, {
        x: (pageWidth - width) / 2,
        y: (pageHeight - height) / 2,
        width: width,
        height: height
      });
      totalPages++;
      if (totalPages > MAX_PAGES) throw new Error("The document cannot exceed 200 pages.");
    }

    if (!totalPages) throw new Error("No pages were included in the PDF.");
    const bytes = await pdf.save({ useObjectStreams: true });
    return { bytes: bytes, pageCount: totalPages, warnings: warnings };
  }

  async function digest(bytes) {
    const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
    return Array.from(hash, function (n) { return n.toString(16).padStart(2, "0"); }).join("");
  }

  async function save() {
    if (isSaving || !context || !context.canWrite || !context.isML) return;
    const titleNode = overlay && overlay.querySelector("#mlDocTitle");
    const typeNode = overlay && overlay.querySelector("#mlDocType");
    const refNode = overlay && overlay.querySelector("#mlDocRef");
    const title = titleNode ? titleNode.value.trim() : "";
    if (!title) return showError("Enter a document title.");
    if (!pages.length) return showError("Add at least one scanned page or PDF.");

    const saveButton = overlay.querySelector("#mlDocSave");
    isSaving = true;
    if (saveButton) { saveButton.disabled = true; saveButton.textContent = "Preparing PDF…"; }
    try {
      if (pendingDocumentId && lastPdfBlob) {
        if (saveButton) saveButton.textContent = "Retrying secure upload…";
        const retry = await invoke("retry_upload", { documentId: pendingDocumentId });
        if (!retry.alreadyUploaded) {
          const upload = await context.client.storage.from(BUCKET).uploadToSignedUrl(
            retry.path, retry.uploadToken, lastPdfBlob,
            { contentType: "application/pdf", cacheControl: "0", upsert: true }
          );
          if (upload.error) throw new Error("The retry upload failed. Keep the source scan and try again.");
        }
        if (saveButton) saveButton.textContent = "Verifying checksum…";
        await invoke("complete", { documentId: pendingDocumentId });
        closeStream();
        cleanPageUrls();
        pages = [];
        lastPdfBlob = null;
        pendingDocumentId = null;
        isSaving = false;
        mount(managerHtml());
        await refresh();
        return;
      }
      const built = await buildPdf();
      if (built.bytes.length > MAX_FILE_BYTES) {
        throw new Error("The PDF is " + sizeLabel(built.bytes.length) + ". The maximum is 20 MB. Use compact B&W only for clean text pages, or split the document.");
      }
      if (built.warnings.length) {
        const unique = Array.from(new Set(built.warnings));
        const proceed = window.confirm(
          "Scan quality warning:\n\n" + unique.join("\n") +
          "\n\nCheck the original and proceed only when every page is readable and complete."
        );
        if (!proceed) {
          if (saveButton) { saveButton.disabled = false; saveButton.textContent = "Save to archive"; }
          return;
        }
      }
      if (saveButton) saveButton.textContent = "Uploading securely…";
      const sha = await digest(built.bytes);
      const blob = new Blob([built.bytes], { type: "application/pdf" });
      lastPdfBlob = blob;

      const initiated = await invoke("initiate", {
        patientId: context.patientId,
        title: title,
        documentType: typeNode ? typeNode.value : "other",
        referenceNumber: refNode ? refNode.value.trim() : "",
        pageCount: built.pageCount,
        sizeBytes: built.bytes.length,
        sha256: sha
      });
      pendingDocumentId = initiated.documentId;

      const upload = await context.client.storage.from(BUCKET).uploadToSignedUrl(
        initiated.path,
        initiated.uploadToken,
        blob,
        { contentType: "application/pdf", cacheControl: "0", upsert: false }
      );
      if (upload.error) {
        throw new Error("The scan could not be uploaded. The pending record has been retained; retry from the archive.");
      }

      if (saveButton) saveButton.textContent = "Verifying checksum…";
      await invoke("complete", { documentId: initiated.documentId });
      closeStream();
      cleanPageUrls();
      pages = [];
      lastPdfBlob = null;
      pendingDocumentId = null;
      isSaving = false;
      mount(managerHtml());
      await refresh();
      return;
    } catch (error) {
      showError(error.message || "The document could not be saved.");
      if (saveButton) { saveButton.disabled = false; saveButton.textContent = "Retry / save to archive"; }
    } finally {
      isSaving = false;
    }
  }

  async function verifyPending(documentId) {
    try {
      if (pendingDocumentId === documentId && lastPdfBlob) {
        const retry = await invoke("retry_upload", { documentId: documentId });
        if (!retry.alreadyUploaded) {
          const upload = await context.client.storage.from(BUCKET).uploadToSignedUrl(
            retry.path, retry.uploadToken, lastPdfBlob,
            { contentType: "application/pdf", cacheControl: "0", upsert: true }
          );
          if (upload.error) throw new Error("The retry upload failed. Keep the source scan and try again.");
        }
      }
      await invoke("complete", { documentId: documentId });
      await refresh();
    } catch (error) {
      showError(error.message);
    }
  }

  async function download(documentId) {
    const popup = window.open("about:blank", "_blank");
    try {
      const result = await invoke("download", { documentId: documentId });
      if (popup) {
        popup.location.href = result.url;
      } else {
        const link = overlay && overlay.querySelector("#mlDocFallbackDownload");
        if (link) {
          link.href = result.url;
          link.style.display = "inline-block";
          link.textContent = "Open / print document";
        }
      }
    } catch (error) {
      if (popup) popup.close();
      showError(error.message);
    }
  }

  function setContext(value) {
    context = value || null;
  }

  window.WardMLDocs = {
    setContext: setContext,
    buttonHtml: buttonHtml,
    open: open,
    close: close,
    refresh: refresh,
    beginScan: beginScan,
    startCamera: startCamera,
    stopCamera: stopCamera,
    capturePage: capturePage,
    addFiles: addFiles,
    movePage: movePage,
    removePage: removePage,
    save: save,
    verifyPending: verifyPending,
    openDeleteConfirm: openDeleteConfirm,
    updateDeleteConfirmState: updateDeleteConfirmState,
    confirmDelete: confirmDelete,
    download: download
  };
})();
