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
- Residents and admins can upload; consultants can view and open/print; interns and office administrators are denied. For manual deletion, a resident may delete only their own upload; an admin may delete any upload.
- The server rechecks that the patient exists and is currently marked ML before starting an upload.
- Upload uses a short-lived signed upload token. The service then re-downloads the object and checks its PDF header, byte count and SHA-256 digest before changing the database state to `stored`.
- Download links are signed and expire after five minutes. Bucket objects are never public.
- Manual deletion is available only to the uploading resident or an admin. It requires a reason of at least 20 characters, typing `DELETE`, an acknowledgement checkbox and a final browser confirmation. The server independently enforces the role, reason and confirmation. The warning instructs the user to check legal hold, court/police directions, statutory retention and backup before proceeding.
- A deletion request and its reason are committed to the database before Storage removal. On success, the file bytes are removed from the private bucket and the database row becomes a `deleted` tombstone. The uploader identity, title, page count, checksum, original dates, deletion requester/completer, deletion time and reason remain in the database; append-only audit events record request, retry, failure and completion.
- If Storage removal fails, the record remains `deletion_pending`; the app does not retry automatically. A permitted user must reopen the record, enter a reason again and explicitly confirm another attempt.
- No scheduled job, Storage lifecycle rule, retention-expiry task, trigger or background cleanup deletes documents. The 20-year date is a retention target, not an automatic deletion schedule. Only the explicit manual deletion route removes a file. Patient rows remain protected by foreign keys with `ON DELETE RESTRICT`.
- Pending uploads are distinguished from completed records. A pending row is not displayed as a completed archive item.

## 20-year retention — important limitation

The migration assigns a 20-year minimum retention date and blocks ordinary edits or deletion of document metadata/audit entries. An explicitly authorised and audited manual deletion is the exception: the PDF bytes are removed, but the metadata and deletion history remain as a tombstone.

This alone is **not a legal WORM guarantee for the file bytes**. A Supabase project owner or a privileged operator can still alter/delete Storage objects, disable database triggers, or delete the project. Supabase's database backup does not include Storage object bytes. The Free plan does not provide automatic backups and has a 1 GB Storage allowance.

Because manual deletion is now an authorised feature, deletion can shorten the electronic file's lifetime before the 20-year date. The UI requires an explicit reason and warns about legal holds, but it cannot determine whether deletion is legally permissible. An immutable off-site archive with a 20-year retention rule would prevent even authorised manual deletion of that independent copy until the lock expires. Decide whether the institution requires that stronger policy before relying on the system as the sole legal copy.

## Deployment sequence

1. Review and apply `migrations/r2_0_18_ml_case_documents.sql`.
2. Deploy `supabase/functions/ml-case-documents/index.ts` with JWT verification disabled for the function only; it performs its own Ward Sync session validation through `r17_actor`.
3. Merge the app changes so the host deploys `index.html`, `ml-documents.js`, and the updated `sw.js`.
4. Test on a non-production/test ML patient: one camera page, multipage scan, image/PDF mix, page reordering, 1-bit and grayscale output, 20 MiB rejection, interrupted-upload retry, consultant read-only access, intern/office-admin denial, uploader-only resident deletion, admin deletion, blocked consultant deletion, missing/short reason, incorrect typed phrase, cancelled final confirmation, Storage deletion failure/retry, tombstone persistence, inline open/print, and absence of the action on non-ML patients.
5. Configure and test the independent immutable archive before calling the 20-year requirement satisfied.

## Existing project security advisory

The live project also reports two pre-existing tables with Row Level Security disabled: `public.fcm_device_tokens` and `private.office_admin_pgt_group_sets`. This feature does not use or modify either table; their policies should be reviewed separately rather than changed as part of this migration.

## Checks completed for this change

- The modified main app script parses with JavaScript's syntax parser.
- The new `ml-documents.js` module parses with JavaScript's syntax parser.
- Confirmed the live schema uses text IDs for patients, snapshots and residents, and confirmed the actual role names are `resident`, `admin`, `consultant`, `intern`, and `office_admin`.
- No production migration or Edge Function deployment has been performed from this branch.
- No live app files have been merged or deployed.
