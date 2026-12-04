# Header Filter (Product Knowledge Base)

## Overview

**Header filter** removes or adds HTTP header fields on the traffic passing through vxsure — on the client's request going out to a website, on the website's response coming back, or on both. It works one header field at a time: each field on a message (`Referer`, `User-Agent`, `Server`, `Content-Security-Policy`, and so on) is tested independently against the configured entries.

Three entry lists carry the actual configuration:

- **Allow list** and **Deny list** — together they decide which header fields are allowed through and which are stripped. The section's **Policy** setting decides which list is checked first.
- **Insert list** — independent of Allow/Deny, it adds brand-new header fields to the stream (for example, tagging outbound requests with the signed-in username).

Header filter is a different control from Access Profiles and Data Loss Prevention. Access Profiles decides whether a destination is reached **at all**; DLP inspects what a user **uploads**. Header filter — specifically its Insert entries — can also shape what an **already-allowed** page is permitted to **do** once it has loaded, by writing a Content-Security-Policy (CSP) onto the response. That makes it a meaningful defense even for destinations you have chosen to allow: a legitimate site can still be abused to run injected scripts, load a tracking pixel from a third-party host, or exfiltrate data to an unexpected destination, and a well-built CSP narrows that room to maneuver. See "Content-Security-Policy tiers" below.

## How Header Filter decides — step by step

1. For every header field on the message being filtered (request or response, depending on what the entry applies to):
2. If **Policy** is **Deny**, vxsure walks the **Allow list** first, then the **Deny list**.
3. If **Policy** is **Allow**, vxsure walks the **Deny list** first, then the **Allow list** — this lets an Allow entry restore a field an earlier Deny entry removed, and lets a Deny entry strip a field an earlier Allow entry kept.
4. Within each list pass, entries are checked top to bottom; the **first** entry whose Type (header name) and Value (header value) both match wins for that field, and no entry below it in that pass is checked for that field.
5. A field that ends up stripped is removed from the message entirely and logged as `removed` in the native logs; a field that is kept is logged as `allowed`.
6. **Insert** runs after the Allow/Deny decision is final. Every enabled, matching Insert entry whose **Type** and **Value** are both non-blank adds its header to the message — Insert entries are cumulative, not first-match: more than one can fire on the same message.
7. Inserted values go through variable expansion, so a value like the signed-in username or the client's IP address can be embedded directly in the header text sent onward.

::: warn
**Order matters within each list pass.** Put a specific pattern (an exact header name, a narrow value regex) above a broad one in the same list — the first match wins per field, so a broad entry sitting above a specific one will always claim the field first.
:::

## Content-Security-Policy tiers

Content-Security-Policy is a response header that tells the browser what an already-loaded page is allowed to do: which hosts its scripts may connect to, whether it may embed frames, whether it may submit forms to another domain, and more. Because a browser combines multiple `Content-Security-Policy` headers by intersecting them (taking whichever directive is more restrictive), a CSP written by an Insert entry only takes clean effect if the destination's **own** CSP is stripped first with a Deny entry. Skip that step and the browser merges the site's own policy with vxsure's — the practical result is usually **more** restrictive than intended, not less, and pages can appear broken (missing fonts, broken widgets) for reasons that are not obvious from the Insert entry alone.

vxsure's built-in Profile catalog offers a ready-made pattern for this, built around three tiers of increasing openness that you assign to a connection via its Access Profile and then reference from Insert entries:

- **Minimal content access** — the default baseline every connection should get. A CSP sandbox that disables everything on the page except same-origin scripts and forms; `connect-src` and `script-src` are restricted to the page's own host domain, and any attempted violation is reported back to vxsure.
- **Standard content access** — relaxes `connect-src` and `child-src` to also reach the page's own host domain, while keeping the other directives as tight as the minimal tier. Useful when a legitimate web application needs its own JavaScript to call its own backend, while still limiting what that JavaScript can send to a third party.
- **Full content access** — removes the added restriction entirely, once a connection is confirmed trustworthy, so nothing beyond whatever the destination itself sends is applied.

Pair any of these with a Deny entry that strips the response's own `Content-Security-Policy` header first — without that step, the tiers above compound with the site's own policy instead of replacing it.

## Schema Fields

### Global fields

- **Enabled (`header_enabled`)** — turns Header filter on or off for all connections, unless the matching Access entry's **Bypass** grants **Header filtering**.
- **Policy (`header_policy`)** — the default outcome when no Allow/Deny entry matches a header field: **Deny** strips it, **Allow** forwards it. This setting also decides which list is walked first (see step 2–3 above).

### Entry fields (Allow list and Deny list share this template)

- **Enabled (`enabled`)** — disabled entries are skipped and never match.
- **Comment (`comment`)** — an operator note; shown only in the configuration, never to end users.
- **Profiles (`profiles`)** — limits the entry to connections that already carry one of these Access Profiles. Blank matches every connection. Prefix a Profile with `!` to apply the entry only when that Profile is absent (for example: `!Guest`).
- **Type (`type`)** — a regular expression against the header field name (for example `Referer`, `User-Agent`). Blank matches any header name.
- **Value (`value`)** — a regular expression against the header field's value. Blank matches any value.
- **Applies to (`which`)** — CLIENT HEADER (request headers), SERVER HEADER (response headers), or both selected together. The entry only affects the direction(s) you select here.

### Insert entry fields

Insert shares the same **Enabled**, **Comment**, **Profiles**, and **Applies to** fields as above, plus:

- **Type (`type`)** — here it is the **literal** header name to add (not a regular expression).
- **Value (`value`)** — the header's body text. Supports connection variables, so it can carry the signed-in username, client IP, or similar values into the header. Both **Type** and **Value** must be non-blank for the entry to apply.

## Examples

### 1 — Strip Referer for everyone except Marketing

- **Configuration:** Policy **Deny**; Allow entry with Profiles `Marketing`, Type `Referer`, Applies to CLIENT HEADER.
- **Result:** every client request loses the `Referer` field, except connections carrying the Marketing Access Profile, which keep it.

### 2 — Allow everything, hide the server banner

- **Configuration:** Policy **Allow**; Deny entry with Type `Server`, Applies to SERVER HEADER.
- **Result:** the `Server` field is stripped from every response, hiding the origin's web-server signature; all other fields pass through unless another Deny entry matches.

### 3 — Insert a custom request header

- **Configuration:** Insert entry with Type `X-Proxy-User`, Value carrying the signed-in username, Applies to CLIENT HEADER.
- **Result:** matching connections get an `X-Proxy-User` field added to the forwarded request, with the username variable expanded to its real value.

### 4 — Enforce a Content-Security-Policy correctly

For example: an administrator wants every connection to default to the minimal-access CSP tier, but a specific line-of-business web tool needs to reach its own backend.

- **Configuration:** Deny entry that strips the response's `Content-Security-Policy` field on all connections (so nothing merges with it later); Insert entry applying the minimal-access CSP tier to all connections by default; a second Insert entry, gated to the Profile assigned to the line-of-business tool, applying the standard-access tier instead.
- **Result:** every response gets a clean, vxsure-authored CSP rather than a merged one. Most sites run under the tight, same-origin-only policy; the one tool that needs to reach its own backend gets the slightly more permissive tier, without opening up every other site.

## How to verify

1. Use **View headers** in the Web UI to capture the real header names and values vxsure is seeing before writing a regular expression against them.
2. Turn on native logging for header filtering and look for `removed:` / `allowed:` lines matching the field you expect to be affected.
3. Open **Reports → Detailed logs** while reproducing the request from a known client, and confirm which entry actually matched.
4. Turn on **System configuration → Send Debugging Headers To** (client-only on test networks) to see the outcome reflected on the wire, and use browser devtools to confirm the `Content-Security-Policy` header a page actually received matches the tier you intended — a page that looks broken after adding a CSP entry is the classic symptom of the site's own CSP not having been stripped first.
