# ICAP (Product Knowledge Base)

## Overview

**ICAP** sends HTTP request or response bodies to an external ICAP server for scanning or modification. It is the integration point for third-party security tools that speak the ICAP protocol — typical uses include an external antivirus engine, a dedicated DLP appliance, or content-adaptation services — letting vxsure delegate inspection to specialized scanners rather than relying only on its own built-in engines.

If Access restrictions grants a connection the **Bypass** setting for ICAP, ICAP processing is skipped entirely for that connection.

## How it works — step by step

1. **Master switch.** If Enabled is off, ICAP processing is skipped for both uploads and downloads.
2. **Which hook fires.** ICAP runs on two independent hooks: REQMOD for request (upload) bodies, and RESPMOD for response (download) bodies. An entry only participates in a given hook if its **Applies to** setting includes REQUESTS (for REQMOD) or RESPONSES (for RESPMOD).
3. **Per-hook evaluation.** For the hook currently firing, vxsure walks the enabled entries top to bottom. An entry is eligible only if it matches Profiles, its Applies to flags cover the current hook, and it has a valid ICAP Service URL configured.
4. **Calling the ICAP server.** The first eligible entry is used to call its configured ICAP server.
5. **Reading the response — this determines whether processing stops or continues to the next entry:**
   - **204 No Content** — the content is clean. Processing stops here; no later entry is tried.
   - **200 OK**, with one of the configured Threat ID Header names present in the response — this is a positive detection. The connection is blocked (or the content is replaced, depending on the service). Processing stops on the first successful 200 response — no later entry is tried.
   - **5xx** (server error) — the error template is shown and a "server failed" reason is logged.
   - **Timeout or connection failure** — this entry's attempt fails, and vxsure tries the next matching entry, giving a fallback ICAP server a chance to respond.
6. **No match at all.** If no entry is eligible for the current hook (Profiles, Applies to, or Service URL don't line up), ICAP simply does not run for that hook on this connection.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — Master switch for both REQMOD (uploads) and RESPMOD (downloads) processing.

### Policy entry fields

- **Profiles (`profiles`)** — Connection must carry at least one listed Access Profile (blank matches every connection). Entries are tried in order until one returns 204 (clean) or a positive 200 (threat/modify).
- **ICAP Timeout (`timeout`)** — Seconds to wait for the ICAP server during connect and read/write. On timeout, this entry's attempt fails and the next matching entry is tried.
- **ICAP Service URL (`icapurl`)** — Full ICAP service URI, including host, port, and service path. For example: `icap://127.0.0.1:1344/avscan`.
- **Applies to (`flags`)** — REQUESTS (participates in REQMOD, i.e. upload scanning) and/or RESPONSES (participates in RESPMOD, i.e. download scanning). An entry must include the flag matching the hook currently being processed to be eligible.
- **Threat ID Header (`threatheader`)** — One or more response header names to check when the ICAP server returns 200 OK. The first of these headers present in the response supplies the threat name used for logging and the block template. If none of the configured headers are present in a 200 response, the reason is recorded as a missing threat header.

## Examples

### Scan downloads only

- **Configuration:** Applies to RESPONSES, ICAP Service URL `icap://10.0.0.5:1344/respmod`.
- **Result:** response bodies are sent to the ICAP server for RESPMOD. A 204 response allows the download through; a 200 response carrying a configured Threat ID Header blocks it.

### Scan uploads before they leave the network

- **Configuration:** Applies to REQUESTS, ICAP Service URL `icap://127.0.0.1:1344/reqmod`.
- **Result:** uploaded content is scanned by the ICAP server before being forwarded to the destination — useful as a data-loss-prevention or malware check on outbound traffic.

### A primary server with a fallback

- **Configuration:** Entry A (top): primary Service URL, ICAP Timeout `30`. Entry B (below): backup Service URL, ICAP Timeout `60`.
- **Result:** if entry A's server times out, vxsure tries entry B. If entry A responds 204 (clean), processing stops there and entry B is never tried for that request.

## How to verify

1. Enable the ICAP log level and look for the response codes returned by the configured server.
2. Check **Reports → Detailed logs** — a blocked connection shows filter name ICAP when an ICAP entry caused the block.
3. Download the EICAR test file through a connection covered by an ICAP-enabled entry pointed at an antivirus-capable ICAP service, and confirm it is blocked with the expected threat name.
