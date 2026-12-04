# Ward Sync — Medico-Legal Document Archive (R2.0.18)

## Scope and UI

- Adds a **Scan documents / View documents** action inside the existing patient Notes card.
- The action is rendered only when the patient's existing snapshot tags contain `ml`.
- Does not change the admission form, patient status, notes feed, medication chart, discharge workflow, or existing patient timeline.
- The scanner supports camera capture, selecting multiple image files, and selecting existing PDFs. Users can reorder pages before saving.
- One document is saved as one multipage PDF; page order, document title, category and optional MLC/reference number are recorded.

## File format and storage

- Image capture is normalized locally to an A4 page at up to 3508 pixels on the long edge (approximately 300 dpi for A4).
- Clean, high-contrast printed text can use thresholded black-and-white input; grayscale is recommended for handwriting, signatures, stamps, faded copies and low-contrast text; colour is available where colour carries evidentiary meaning.
- The page images are embedded losslessly in a PDF using Flate/deflate compression. There is no JPEG-quality reduction in this scan path.
- A single supplied PDF is preserved as supplied. Multiple source PDFs are merged with scanned images without rasterizing the PDF pages.
- Generated scans are standard PDF files; they are not currently certified PDF/A. A PDF/A conversion/validation step should be considered before treating this as a formal archival master.
- The scan pipeline reuses the existing on-device `WardOCR.prepare` document-edge detection, deskewing, and quality-warning engine when available. It does not send the source photographs to an OCR service.
- Limits: 200 pages and 20 MiB per saved PDF. Larger files must be split into separately indexed documents.
- Binary files live in a **private** Supabase Storage bucket named `ml-case-documents`. Postgres stores only metadata, ownership snapshot, size, page count, hash, status and retention dates. The object key contains random UUIDs, not patient names or hospital numbers.

## Integrity, access and audit

- The Edge Function validates the existing Ward Sync session using `r17_actor`; it does not trust a role or patient identifier supplied by the browser.
- Residents and admins can upload; consultants can view and open/print; interns and office administrators are denied.
- The server rechecks that the patient exists and is currently marked ML before starting an upload.
- Upload uses a short-lived signed upload token. The service then re-downloads the object and checks its PDF header, byte count and SHA-256 digest before changing the database state to `stored`.
- Download links are signed and expire after five minutes. Bucket objects are never public.
- There is no delete action or delete endpoint. The metadata and audit tables have restrictive RLS, append-only triggers and patient foreign keys with `ON DELETE RESTRICT`. A stored document's identifying fields cannot be changed.
- Pending uploads are distinguished from completed records. A pending row is not displayed as a completed archive item.

## 20-year retention — important limitation

The migration assigns a minimum retention date 20 years after record creation and blocks normal application-level updates/deletes of completed document metadata and audit entries. The app also has no document-delete route.

This alone is **not a legal WORM guarantee for the file bytes**. A Supabase project owner or a privileged operator can still alter/delete Storage objects, disable database triggers, or delete the project. Supabase's database backup does not include Storage object bytes. The Free plan does not provide automatic backups and has a 1 GB Storage allowance.

Before relying on this as the sole legal copy, provision a separate immutable off-site archive (for example, an S3 bucket with Object Lock in Compliance mode and a 20-year retention rule), copy every completed PDF there, verify its SHA-256 checksum, and periodically verify recoverability. The application archive should not be represented as “never removable for 20 years” until that independent retention layer is operational.

## Deployment sequence

1. Review and apply `migrations/r2_0_18_ml_case_documents.sql`.
2. Deploy `supabase/functions/ml-case-documents/index.ts` with JWT verification disabled for the function only; it performs its own Ward Sync session validation through `r17_actor`.
3. Merge the app changes so the host deploys `index.html`, `ml-documents.js`, and the updated `sw.js`.
4. Test on a non-production/test ML patient: one camera page, multipage scan, image/PDF mix, page reordering, 1-bit and grayscale output, 20 MiB rejection, interrupted-upload retry, consultant read-only access, intern/office-admin denial, checksum mismatch, inline open/print, and absence of the action on non-ML patients.
5. Configure and test the independent immutable archive before calling the 20-year requirement satisfied.

## Existing project security advisory

The live project also reports two pre-existing tables with Row Level Security disabled: `public.fcm_device_tokens` and `private.office_admin_pgt_group_sets`. This feature does not use or modify either table; their policies should be reviewed separately rather than changed as part of this migration.

## Checks completed for this change

- The modified main app script parses with JavaScript's syntax parser.
- The new `ml-documents.js` module parses with JavaScript's syntax parser.
- Confirmed the live schema uses text IDs for patients, snapshots and residents, and confirmed the actual role names are `resident`, `admin`, `consultant`, `intern`, and `office_admin`.
- No production migration or Edge Function deployment has been performed from this branch.
- No live app files have been merged or deployed.
