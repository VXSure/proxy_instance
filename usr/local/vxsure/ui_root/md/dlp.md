# DLP (Product Knowledge Base)

## Overview

**DLP** (Data Loss Prevention) inspects content that users **upload** — it does not look at downloads. It exists to stop sensitive data from leaving the network through file uploads, web forms, or webmail attachments, and it works in two layers that build on each other:

- **A MIME-based layer** — entries that match on the declared content type of an upload (a spreadsheet, a Word document, a PDF, an image, a zip archive, and so on) and set an Allow/Deny/hard-block action for it.
- **A content-inspection layer (OCR and document text extraction)** — unless the MIME layer already decided on a hard block, the actual text inside the upload is pulled out and scored against a list of keyword entries; crossing a configured score threshold escalates the outcome to a hard block regardless of what the MIME layer decided.

Because the MIME layer alone only looks at declared content type, administrators typically pair a MIME-based allow entry (for example, allowing spreadsheet uploads) with a matching restriction on which destinations that upload is allowed to reach, configured elsewhere in Access Profiles — otherwise, allowing a common upload type through DLP is effectively a blanket permission to upload that type anywhere, which defeats the purpose of a data-loss-prevention control.

## How it works — step by step

1. **Master switch.** If Enabled is off, no upload is inspected by either layer.
2. **MIME layer, per uploaded part.** vxsure walks the enabled DLP entries top to bottom, testing each entry's **Upload Content type** pattern against the part's actual detected MIME type. Unlike most policy lists in the product, this list is **last-match-wins**: every enabled entry whose pattern matches overwrites the running action as the walk continues, so the entry that matches last (nearest the bottom of the list, among matching entries) is the one whose Action applies — not the first.
3. **Early exit for a hard block.** If the action the MIME layer settled on is already **DO NOT BYPASS**, the upload is blocked immediately and the content-inspection layer below is skipped entirely for this part.
4. **Content extraction, only when needed.** Otherwise, vxsure extracts whatever text it can from the upload, using a different method depending on what the part actually is:
   - Any part whose MIME type starts with `image/` is decoded and run through an OCR (optical character recognition) engine to pull out any text the image contains.
   - Any part that is a modern, zip-based Office document (`.docx`, `.xlsx`, `.pptx`) is unarchived. Its real paragraph or cell text is extracted directly — no OCR needed for that text — **and** any images embedded inside the document are separately OCR'd for text they contain.
   - Plain text parts are read directly.
   - **Current limitation:** legacy binary Office formats (`.doc`, `.xls`, `.ppt` — the pre-2007 formats) and PDF are not zip containers, so the unarchive-and-extract step cannot open them. These pass through as a single unmodified block of data — neither their text nor any images embedded inside them are inspected. This is a known gap in today's content inspection, not something a configuration change can work around.
5. **Keyword scoring.** Whatever text was extracted (from OCR, from an unarchived Office document, or from a plain-text part) is checked against every enabled keyword entry whose Profiles match the connection, for as long as the running score stays below the section's Threshold. Each entry pairs a regular expression against the extracted text with a Weight; every entry whose expression matches adds its Weight to the running score.
6. **Threshold escalation.** If the total score reaches the Threshold, the outcome becomes **DO NOT BYPASS** — a hard block — regardless of what the MIME layer had decided for this part. This means even an upload that the MIME layer explicitly allowed can still be hard-blocked once its content matches enough keyword weight.
7. **Block severity.** A **DENY** outcome is a soft block: a connection with the **Allow bypassing** access right and a valid bypass cookie can continue anyway. **DO NOT BYPASS** is a hard block that cannot be bypassed under any circumstances, however the connection is configured.
8. **Access-level bypass.** If Access restrictions grants a connection the **Bypass** setting for DLP, none of this runs for that connection — both layers are skipped.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — Master switch for both the MIME layer and the content-inspection (OCR/text) layer.
- **Threshold (`threshold`)** — The keyword-weight total at which an upload's outcome escalates to DO NOT BYPASS, overriding whatever the MIME layer decided.

### DLP policy entry fields (MIME layer)

- **Enabled (`enabled`)** — When off, this entry is skipped during MIME matching.
- **Comment (`comment`)** — Shown to the user as the block reason when this entry's Action is DENY or DO NOT BYPASS.
- **Profiles (`profiles`)** — Connection must carry at least one listed Access Profile (blank matches every connection).
- **Upload Content type (`mime`)** — A regular expression matched against the detected MIME type of the uploaded part. Commas in the pattern act as alternation. For example: `image/,application/pdf` matches either image types or PDF uploads. Blank matches every upload type. Because this list is last-match-wins, the entry nearest the bottom of the list among those that match is the one whose Action is used.
- **Action (`action`)** — ALLOW, DENY, or DO NOT BYPASS, applied when this entry is the last match. The content-inspection layer can still escalate ALLOW or DENY to DO NOT BYPASS once the keyword score crosses Threshold; it never downgrades an existing DO NOT BYPASS.

### OCR policy entry fields (content-inspection layer)

- **Search For (`keyword`)** — A regular expression tested against the text extracted from the upload (by OCR, by Office-document unarchiving, or read directly from a plain-text part).
- **Weight (`score`)** — Added to the running score when this entry's expression matches. A Weight of `0` effectively disables the entry's contribution regardless of whether it matches.

## Examples

### Block PDF uploads outright

- **Configuration:** Upload Content type `application/pdf`, Action DENY, Comment `PDF uploads are not permitted from this network`.
- **Result:** any upload part whose MIME type matches PDF is blocked, with that comment shown as the reason.

### Keyword threshold escalates an otherwise-allowed upload

- **Configuration:** Threshold `100`; MIME entry Upload Content type blank, Action ALLOW; OCR entry `confidential` Weight `60`; OCR entry `internal use only` Weight `50`.
- **Result:** an uploaded image containing both phrases is initially allowed by the MIME layer, but scores `110` against a Threshold of `100` once OCR runs — the outcome escalates to DO NOT BYPASS and the upload is hard-blocked.

### A legacy document format bypasses content inspection

- **Configuration:** Threshold `100`; an OCR entry looking for a sensitive keyword; a user uploads a `.doc` file (legacy binary Word format) containing that keyword in its body text.
- **Result:** the MIME layer's action for `.doc` (whatever it is set to) applies, but the content-inspection layer cannot open the legacy binary format to extract its text, so the keyword is never seen and never contributes to the score. This is a known limitation of the pre-2007 Office formats and PDF, not a misconfiguration — a policy relying on keyword detection alone should not be assumed to cover these formats.

### Last match overriding an earlier allow

- **Configuration:** Entry A: Upload Content type blank, Action ALLOW. Entry B (below A): Upload Content type `image/`, Action DO NOT BYPASS.
- **Result:** image uploads match both entries, but entry B is last, so its DO NOT BYPASS applies and the content-inspection layer is skipped for those uploads. Non-image uploads match only entry A and remain subject to keyword scoring.

## How to verify

1. Upload test content through a connection that does not carry the DLP Access-level bypass.
2. Enable the DLP log level to see native inspection lines for troubleshooting.
3. Check **Reports → Detailed logs**, filtering on DLP, to see the action and score recorded for a given upload.
4. To confirm the Access-level bypass path, pair the Bypass setting for DLP on an Access restrictions entry with a matching connection and confirm no DLP entries fire for it.
5. When testing keyword scoring against Office documents, use the modern `.docx`/`.xlsx`/`.pptx` formats — testing with `.doc`/`.xls`/`.ppt` or PDF will not exercise the content-inspection layer at all, by design.
