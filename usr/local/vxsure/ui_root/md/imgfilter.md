# Image Analyzer (Product Knowledge Base)

## Overview

**Image analyzer** scores image content in both downloads and uploads and blocks or flags images the scoring engine considers inappropriate. It exists to keep unwanted image content (for example, adult material) off the network — useful both for blocking what users download and for stopping the same kind of content from being uploaded through the proxy.

Blocked images are normally replaced with a template — by default, a plain checkered placeholder image.

## How it works — step by step

1. **Master switch and engine readiness.** If Enabled is off, image scanning is skipped entirely. If it is on, scanning also requires the scoring engine to have initialized successfully.
2. **MIME gate.** Only response or upload parts whose MIME type starts with `image/` are candidates for scoring — everything else passes through untouched.
3. **Size gate.** Images smaller than 50×50 pixels in either dimension are skipped — too small to meaningfully score, and excluding them avoids wasted work on tracking pixels and icons.
4. **Per-part evaluation.** For each candidate image, vxsure walks the enabled entries top to bottom.
5. **First match wins.** The first enabled entry whose Profiles field matches the connection sets the Threshold, Bypass, Debug, and Template that apply to this image — entries below it are not evaluated for this image.
6. **Bypass.** If the matching entry's **Bypass Image Scanning** is on, the image is not buffered or scored at all for that connection.
7. **Scoring.** Otherwise, the engine scores the image. The scale runs roughly from **-10** (unlikely to be inappropriate) to **0** (very likely to be inappropriate) — a lower Threshold number is stricter (blocks more), a higher one is more permissive.
8. **Decision.** If the score is at or above the entry's Threshold, the image is treated as a match:
   - On a **response** (a download) with the matching entry's **Debug** setting on, the image is blurred and annotated with its score and swapped into the page in place — the connection is still recorded as blocked, but the visitor sees the annotated image rather than the block template. This is meant for tuning thresholds, not as a production setting.
   - Otherwise, the image is replaced with the block template: the matching entry's own **Template**, then the section's **Default template**, then the built-in checkered placeholder — whichever is first non-blank.
9. If the score is below Threshold, the image is delivered unchanged.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — Master switch; requires the scoring engine to initialize successfully.
- **Default template (`dtempl`)** — Fallback template used when a matching entry's own Template is blank. If this is also blank, vxsure uses the built-in checkered placeholder.

### Policy entry fields

- **Profiles (`profiles`)** — Limits this entry to connections that carry at least one of the listed Access Profiles; blank matches every connection. The first entry (top to bottom) whose Profiles match sets Threshold, Bypass, Debug, and Template for that image.
- **Threshold (`threshold`)** — The image is blocked when the engine's score is at or above this value. Scale runs roughly -10 (unlikely inappropriate) through 0 (very likely). For example: a Threshold of `-2` blocks less aggressively than a Threshold of `0`.
- **Bypass Image Scanning (`bypass`)** — When on, matching connections skip buffering and scoring entirely for this entry.
- **Debug (`debug`)** — When on, a scored-and-blocked response image is blurred and annotated in place instead of being replaced with the block template. Has no equivalent effect on the upload path, which always uses the block template.
- **Template (`template`)** — Replacement image shown when this entry matches and the score is at or above Threshold. Blank falls through to Default template, then the built-in checkered placeholder.

## Examples

### Block for a monitored group

- **Configuration:** Profiles `STUDENTS`, Threshold `0`, Template `checkeredgif`.
- **Result:** images in responses or uploads on connections carrying the `STUDENTS` profile that score `0` or higher (very likely inappropriate) are replaced with the checkered template.

### Exempt a trusted group, score everyone else

- **Configuration:** Entry A (top): Profiles `STAFF`, Bypass Image Scanning on. Entry B: Profiles blank, Threshold `-2`.
- **Result:** connections carrying `STAFF` skip image analysis entirely; every other connection is scored against a Threshold of `-2`.

### Tuning a threshold with Debug mode

- **Configuration:** Debug on, Threshold `-5`.
- **Result:** borderline response images (score at or above -5) are blurred with the score annotated on the image rather than replaced outright — useful for watching what the engine is scoring before committing to a stricter Threshold. The connection is still logged as blocked even though the visitor sees the annotated image.

## How to verify

1. Fetch an image through a connection whose Access Profiles carry the profile a scanning entry expects, with Image analyzer enabled.
2. Enable the Image analyzer log level to see per-image score lines.
3. **Reports → Detailed logs** shows filter name Image analyzer on any blocked request — if a request you expected to be scored is missing, check whether an earlier entry's Bypass Image Scanning claimed it first.
