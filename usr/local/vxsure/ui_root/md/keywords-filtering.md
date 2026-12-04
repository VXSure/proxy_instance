# Text Analyzer (Product Knowledge Base)

## Overview

**Text analyzer** reads the actual text content of a response body and blocks the page once enough matched keywords add up to a configured threshold. Unlike the block/allow filters elsewhere in vxsure, it does not stop at the first match — every enabled entry that matches the body contributes its own score to a running total for that response, and the page is only blocked once the total reaches the **Threshold**. This makes it well suited to catching content that no single keyword proves is a problem on its own, but that becomes clearly objectionable once several related terms appear together on the same page — useful for enforcing acceptable-use policy against gambling, adult content, extremist material, or other content categories that are easier to describe as a pattern of language than as a single blocked word.

## How Text Analyzer decides — step by step

1. Text analyzer only runs on responses whose `Content-Type` matches at least one enabled entry's **Mime type**; a blank Mime type on an entry matches the general "text" family (text, CSS, JavaScript, XML, JSON). If nothing matches, the response body is never buffered or scanned, and Text analyzer has no effect on it — this is why a binary file that happens to contain a blocked word still passes if its `Content-Type` isn't a text-family type.
2. Once at least one entry's Mime type matches, vxsure buffers the full response body so it can be scanned as one piece of text (rather than as it streams).
3. Entries are then walked top to bottom. For each enabled entry whose **Keyword(s)** regular expression is found anywhere in the buffered body, that entry's **Score** is added once to a running total for this response. An entry with **Score** 0, or a blank **Keyword(s)** field, is never applied, no matter how it is configured otherwise.
4. A negative **Score** on an entry reduces the running total when it matches — useful for a keyword that should offset an otherwise-alarming score in a legitimate context (for example, a news article that discusses a sensitive topic responsibly).
5. Scanning stops as soon as the running total reaches **Threshold** — later entries are not evaluated once the page is already going to be blocked.
6. If the final total is at or above **Threshold**, the response is blocked with an HTTP 451 status, the configured **Template** page is served in its place, and the connection's cache entry is marked so it is never served from cache. Even when the matching Access entry grants **Allow bypassing**, a Text analyzer block does not offer the user a click-through link to continue anyway — that override only applies to some other block reasons, not this one.
7. If the total stays below **Threshold**, the response passes through to the user unchanged.

## Schema Fields

### Global fields

- **Enabled (`text_enabled`)** — turns Text analyzer on or off for all connections, unless the matching Access entry's **Bypass** grants **Text analyzer**.
- **Threshold (`threshold`)** — the minimum running total that triggers a block. A total strictly below this value is allowed.
- **Template (`templ`)** — the block page shown once the total reaches **Threshold**. Blank uses the built-in `blocked` template. The template receives the connection's score and threshold values so a custom page can display them to the user.

### Entry fields

- **Enabled (`enabled`)** — disabled entries are skipped; an entry with Score 0 or a blank Keyword(s) field is also never applied even when enabled.
- **Comment (`comment`)** — an operator note; logged whenever the entry matches.
- **Profiles (`profiles`)** — limits the entry to connections that already carry one of these Access Profiles. Blank matches every connection. Prefix a Profile with `!` to apply the entry only when that Profile is absent. vxsure's built-in Profile catalog includes one meant for this section specifically: apply it (or its negation on enforcement entries) to exempt a connection from scoring altogether, rather than adjusting every entry's Profiles field individually.
- **Mime type (`mime`)** — a regular expression against the response's `Content-Type`. Blank defaults to matching the general text family (text, CSS, JavaScript, XML, JSON).
- **Keyword(s) (`keyword`)** — a regular expression searched for in the response body. Required; an entry with this field blank is skipped entirely. For example: `\b(gambling|casino)\b`. A match adds the entry's Score once per response, no matter how many times the pattern actually occurs in the body.
- **Score (`score`)** — points added to the running total when this entry's Keyword(s) regex matches. `0` disables the entry. A negative value reduces the total instead of adding to it.

## Examples

### 1 — Block pages that combine multiple mild terms

For example: neither term alone is conclusive, but a page mentioning both together is worth blocking.

- **Configuration:** Threshold **100**; entry A with Keyword(s) `gambling`, Score **40**; entry B with Keyword(s) `casino`, Score **70**.
- **Result:** a page containing both terms scores 110, reaches the Threshold, and is blocked with an HTTP 451 status and the configured template. A page containing only `gambling` scores 40 and is allowed through.

### 2 — Single high-weight term

- **Configuration:** Threshold **50**; entry with Keyword(s) `\bweapon\b`, Score **100**, Mime type left blank.
- **Result:** any text-family response matching the regular expression is blocked on its own — one match already exceeds the Threshold, so scanning stops immediately.

### 3 — Scope enforcement to one group

- **Configuration:** entry with Profiles `Students`, Keyword(s) `weapon`, Score **80**; Threshold **50**.
- **Result:** connections without the Students Access Profile skip this entry entirely and are unaffected by it; student connections whose response body contains `weapon` are blocked.

### 4 — Non-text responses are never scanned

- **Configuration:** entry with Mime type `text`, Keyword(s) `badword`, Score **100**.
- **Result:** an `image/png` response never matches the Mime type regular expression, is never buffered for scanning, and passes through — even if the raw binary data happened to contain the byte sequence for that word.

## How to verify

1. Fetch a test page through vxsure and confirm it is blocked or allowed as expected, given the body content and your configured entries.
2. Inspect the `X-Text-Analyzer` response header: it reports the resulting score and threshold as plain text (for example, "score 110 above threshold 100"), or `Buffering Requested` while the body is still being assembled for scanning, or `Disabled` when the section is off for that connection.
3. Open **Reports → Detailed logs** for the request — a blocked response shows the text analyzer's outcome and the reason for the block.
4. If a page you expect to be blocked passes through, check its actual `Content-Type` first — a Mime type mismatch is the most common reason a response is never scanned at all.
