# System Configuration (Product Knowledge Base)

## Overview

**System configuration** sets vxsure's global proxy identity and connection behavior — the proxy hostname, the outbound connection pool, debug headers, and whether category information from a referring page is merged into dependency requests (Dynamic Categorization). These global values apply to every connection.

Alongside the global values, a **Compression and buffering policies** list lets you tune per-connection behavior — timeouts, buffer sizes, allowed CONNECT ports, and compression/streaming choices — differently for different traffic. Entries in this list are checked top to bottom, and the **first entry whose Profiles field matches wins** for that connection; every timing, buffering, and compression value for that connection comes from that one entry.

## How it works — step by step

1. **Global values apply unconditionally.** Proxy hostname, Connection pool size, Connection pool timeout, Send Debugging Headers To, and Dynamic Categorization are not matched against anything — they simply apply to all traffic through this instance. Changes to Connection pool size or Connection pool timeout take effect immediately, without a restart.
2. **For each connection, the Compression and buffering policies list is walked top to bottom.** Each enabled entry's **Profiles** field is tested: a blank Profiles field matches every connection; a listed Access Profile applies the entry only when the connection carries it; a profile written with a leading `!` applies the entry only when the connection does *not* carry it.
3. **The walk stops at the first matching entry.** That one entry supplies every one of its fields for this connection — Connection timeout, Header timeout, Keepalive timeout, Maximum download buffer size, Maximum upload buffer size, Buffer wait time, CONNECT ports, Always compress mimetype, Compress outgoing, Compress incoming, Buffer Chunked Responses, Add X-Forwarded-For header, and Add Via header. No entry below it in the list is ever consulted for this connection — put more specific entries above broader ones, exactly as with any other first-match list in vxsure.
4. **If no entry matches**, every one of those attributes falls back to its built-in default for that connection — including CONNECT port control (see next point).
5. **HTTP CONNECT (tunneled HTTPS) port control** only happens when an entry matched: the destination port must appear in that entry's **CONNECT ports** list, or the CONNECT attempt is blocked with a security-restriction page. **If no entry matched at all, CONNECT is allowed to any port** — there is nothing to enforce against. This is worth confirming deliberately: a Compression and buffering policies list with no catch-all entry, or with all entries scoped to narrow Profiles, leaves CONNECT completely unrestricted for any connection that doesn't match one of them.
6. **Compress outgoing** is effectively always on for requests to vxsure's own Web interface, regardless of what the matched entry (or the lack of one) says — only traffic to external origins is subject to the matched entry's setting.
7. **Compress incoming** controls what vxsure tells the upstream origin it can accept: `FALSE` sends identity-only (no compression) upstream; `TRUE` and `AUTO` both currently send the full accepted-encoding list upstream — they behave identically today, and AUTO is not a distinct auto-detection mode despite the name.
8. **Buffer Chunked Responses** controls whether a chunked-transfer response body may be fully buffered when an inspecting module needs the complete body: `NEVER` streams chunks through without buffering for inspection; `ENCODED` buffers only when the response's Content-Encoding is identity (uncompressed); `ALWAYS` allows buffering regardless of encoding.

## What it does and does not do

Does:

- Sets the proxy's own identity (hostname) and outbound connection-pool sizing.
- Controls whether internal diagnostic headers are exposed to the client, the origin server, both, or neither.
- Controls whether a referring page's custom categories are merged onto its dependency requests (Dynamic Categorization), so a permitted page's supporting resources aren't unexpectedly blocked.
- Sets, per matching connection, request timeouts, buffer sizes, permitted CONNECT ports, and compression/buffering behavior.

Does not:

- Does not itself decide whether a connection is allowed onto vxsure — that is Access restrictions.
- Does not inspect or filter request or response content — it only governs timeouts, buffering, and compression around that inspection.
- Does not apply more than one Compression and buffering policies entry to the same connection — it is strictly first-match, not cumulative.

::: warn
**Send Debugging Headers To** exposes internal information — matched profiles, categories, user identity, and filter results — in HTTP headers. Keep this **NONE** in production. If you must use **CLIENT** or **BOTH** for troubleshooting, do it only on an isolated test network or a single test profile, then turn it back off.
:::

## Schema Fields

### Global fields

- **Proxy hostname (`hostname`)** — identifies this instance to peer vxsure instances and in Kerberos keytab setup. Falls back to the system hostname when left blank. If your organization uses a single LDAP domain, setting this to that domain name lets users log in without typing the domain themselves.
- **Connection pool size (`poolsize`)** — maximum outbound connections vxsure keeps ready for reuse. Should be at least as large as your typical concurrent request volume; when the pool is full, the oldest pooled connection is dropped to make room for a new one.
- **Connection pool timeout (`pooltimeout`)** — seconds an idle pooled connection may sit before it is removed from the pool. The idle clock resets every time the connection is reused.
- **Send Debugging Headers To (`dheaders`)** — `NONE`, `CLIENT`, `SERVER`, or `BOTH`. Selects who receives diagnostic `X-vxsure-*` headers. See the warning above.
- **Dynamic Categorization (`catreferer`)** — when on, categories assigned to a referring page (through a Custom Category) are also applied to that page's own dependency requests (images, scripts, and similar sub-resources), so a permitted page renders fully instead of showing broken pieces. When off, only the categories of the exact requested URL are considered.

### Compression and buffering policies (entry fields)

- **Enabled (`enabled`)** — disabled entries are skipped entirely during the top-to-bottom walk.
- **Comment (`comment`)** — administrator note; not evaluated.
- **Profiles (`profiles`)** — limits this entry to connections carrying (or, with `!`, not carrying) the listed Access Profiles. Blank matches every connection. See step 2 above.
- **Connection timeout (`ctimeout`)** — seconds allowed for the outbound connection to the origin server and its I/O before timing out.
- **Header timeout (`timeout`)** — seconds allowed for the client to finish sending its request headers.
- **Keepalive timeout (`keeptimeout`)** — seconds an idle client connection is kept open for reuse.
- **Maximum download buffer size (`maxdbuffer`)** — largest response body vxsure will fully buffer for inspection (only applies when Content-Length is known and the body isn't chunked). Larger bodies stream through without full buffering.
- **Maximum upload buffer size (`maxubuffer`)** — largest client upload vxsure will buffer for inspection; larger uploads pass through unbuffered.
- **Buffer wait time (`bufferwait`)** — seconds between re-sending the "downloading" holding page to the client while a large response is still being buffered.
- **CONNECT ports (`cportrange`)** — ports allowed for HTTP CONNECT (tunneled HTTPS) when this entry matches. For example: `443,563`. The tunneled payload itself cannot be filtered by vxsure, so this is your main control point for CONNECT traffic. See step 5 above for what happens when no entry matches at all.
- **Always compress mimetype (`encodemime`)** — comma-separated regular expressions matched (as an OR) against the response's Content-Type. When **Compress outgoing** is on and the type matches, vxsure may buffer the response to gzip it for the client.
- **Compress outgoing (`compressout`)** — gzip-compress eligible responses toward the client, when the client accepts gzip and the origin didn't already compress the response.
- **Compress incoming (`compressin`)** — `FALSE`, `TRUE`, or `AUTO`; controls the Accept-Encoding vxsure advertises upstream. See step 7 above.
- **Buffer Chunked Responses (`buffer_chunked`)** — `NEVER`, `ENCODED`, or `ALWAYS`. See step 8 above.
- **Add X-Forwarded-For header (`xforwardedfor`)** — when on, upstream requests include the client's address in `X-Forwarded-For`.
- **Add Via header (`via`)** — when on, upstream requests include a `Via` header naming this proxy hop.

### Connection pool (view)

A read-only Web UI panel showing the connections currently held open in the pool, or awaiting reuse. Useful for confirming Connection pool size and Connection pool timeout are sized correctly under real load.

## Examples

### A catch-all entry placed first blocks a specific one

- **Configuration:** Entry 1 — Profiles blank, CONNECT ports `80,443,21,1025-65535`. Entry 2 — Profiles `text-filter`, Maximum download buffer size `128M`.
- **Result:** every connection matches entry 1 first, because it has no Profiles restriction. Entry 2 never applies to anything. The fix is to move entry 2 above entry 1, so connections carrying `text-filter` get its buffer size before the catch-all claims them.

### Restricting CONNECT to HTTPS only

- **Configuration:** A single catch-all entry (Profiles blank) with CONNECT ports set to `443`.
- **Result:** CONNECT to port 443 (standard HTTPS) succeeds. CONNECT to any other port — for example, an attempt to tunnel a non-HTTPS protocol over port `8080` — is blocked with a security-restriction page.

### Larger buffer for a filtered profile

- **Configuration:** Entry 1 — Profiles `text-filter`, Maximum download buffer size `128M`, placed above Entry 2 — Profiles blank, Maximum download buffer size `0`.
- **Result:** connections carrying the `text-filter` Access Profile can be buffered up to 128M for inspection; every other connection streams through with no download buffering at all.

### No matching entry leaves CONNECT unrestricted

- **Configuration:** every Compression and buffering policies entry is either disabled or scoped by Profiles to traffic that excludes a given connection.
- **Result:** for that connection, no entry ever matches, so CONNECT is allowed to any destination port — there is no CONNECT ports list in effect to check against. If you need CONNECT restricted for all traffic, keep an always-matching entry (blank Profiles) as your last entry with the CONNECT ports you intend to enforce.

## How to verify

1. Confirm entry order in the Compression and buffering policies list before relying on it — first match wins, and a broad entry above a specific one silently makes the specific one unreachable.
2. Test HTTP CONNECT to an allowed port and a disallowed port from a client that matches your intended entry; confirm the disallowed one is blocked with the security-restriction page.
3. Set **Send Debugging Headers To** to **CLIENT** on a test profile only, and inspect the `X-vxsure-*` response headers in the browser to confirm which entry (and which matched profile) applied.
4. Open the **Connection pool** view under System configuration while under load to confirm Connection pool size and Connection pool timeout are adequate.
