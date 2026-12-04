# Debug Response Headers (Product Knowledge Base)

## Overview

When a request behaves unexpectedly — blocked when it should be allowed, categorised differently than expected, or picking up the wrong Access Profile — the fastest way to see exactly what vxsure decided is often not the logs but the HTTP traffic itself. vxsure can attach a set of diagnostic `X-vxsure-*` headers (plus a handful of module-specific ones) directly onto the request or response it is already handling, so a single browser request reveals the username, User-Groups, Access Profiles, categories, and which filters ran — all without opening a report.

This behaviour is controlled by one global setting, **Send Debugging Headers To**, in System configuration.

::: warn
These headers can reveal usernames, User-Groups, categories, and policy decisions to anyone who can see the HTTP traffic. Send headers to the client only on a test profile or an isolated management network — never broadly in production.
:::

## How it works — step by step

1. **Send Debugging Headers To**, a global field in System configuration, is set to one of **NONE**, **CLIENT**, **SERVER**, or **BOTH**.
2. As a request moves through the pipeline, each section or filter that reaches a decision about the connection records its own outcome as a candidate for inclusion.
3. When the connection is about to send a request onward to the origin (or an upstream proxy), and/or send a response back to the browser, vxsure checks the setting and acts accordingly:
   - **NONE** — nothing is added in either direction. This is the production default.
   - **CLIENT** — the full set of diagnostic headers is added to the response sent back to the browser.
   - **SERVER** — the same set is added to the request sent onward to the origin or upstream proxy instead.
   - **BOTH** — added in both directions at once.
4. The headers reflect the state of the connection at the point they are attached — the identity, categorisation, and policy results already resolved earlier in the pipeline for this same request.
5. An administrator reads the headers directly off the live traffic — the browser's own developer tools, or a packet capture — with no separate report needing to be opened at all.

## Schema Fields

- **Send Debugging Headers To (`dheaders`)** — System configuration, global field. **NONE** (default; no headers sent), **CLIENT** (added to responses toward the browser), **SERVER** (added to requests toward the origin or upstream proxy), **BOTH** (both directions at once).

## Headers always included when enabled

These appear on essentially every request once sending is turned on, regardless of which filters happened to run:

- **`X-Powered-By`** — identifies vxsure as the product handling the request.
- **`X-vxsure-Client-ID`** — a per-connection identifier; matching this value against Detailed logs is the most reliable way to find the exact log entry for the request you are looking at in the browser.
- **`X-vxsure-User`** — the authenticated username for the connection (blank for an anonymous connection).
- **`X-vxsure-User-Groups`** — the User-Groups assembled for this connection by Access restrictions.
- **`X-vxsure-Profiles`** — the Access Profiles currently applied to the connection.
- **`X-vxsure-Categories`** and **`X-vxsure-Ref-Categories`** — the category result for the requested page, and for the page that referred to it.
- **`X-vxsure-Request-Types`** / **`X-vxsure-Response-Types`** — the Request Types and Response Types currently on the connection.
- **`X-vxsure-Application-Signatures`** — the client application(s) identified for the connection.
- **`X-vxsure-Time-Profiles`** — which Time Profiler windows are currently active for the connection.

## Module and policy headers

Beyond the always-included set, individual sections and filters attach their own named header describing what they specifically did with the request — but only when that module actually ran and had something worth reporting. Which of these appear on any given request therefore depends entirely on which filters that particular request passed through. Commonly seen examples include:

- **`X-vxsure-Instance`**, **`X-vxsure-Subscription`**, **`X-Registered-Domain`** — appliance and licensing identity.
- **`X-vxsure-Access-Policy`** — the reason Access Profiles reached its decision.
- **`X-vxsure-Template`** — the block or informational template that was served, if one was.
- **`X-Cookie-Filter`**, **`X-Text-Analyzer`**, **`X-DNSBL-Filter`** — outcomes from Cookie filter, Text analyzer, and DNS Blacklist respectively.
- **`X-Clam-AV`**, **`X-Virus-Scan`**, **`X-DLP-Check`**, **`X-Image-Filter`** — outcomes from Clam antivirus, SqScan, DLP, and Image analyzer respectively.
- **`X-Elevated-Privacy`**, **`X-URL-Cat`**, **`X-REF-Cat`** — outcomes from Elevated Privacy and URL/referrer categorisation.

For example: a request blocked by DLP typically shows `X-DLP-Check` describing the match, alongside `X-vxsure-Template` naming the block page that was actually returned to the browser.

## Relationship to Bypass

Debug headers only report what happened — they do not change policy on their own. To actually skip filters for a role, use the Access restrictions **Bypass** field on the matching entry; to permit a temporary override of an Access Profiles DENY, grant that same entry the **Allow bypassing** Access right. Turning on debug headers alongside a Bypass configuration is a good way to confirm the bypass is genuinely taking effect: the relevant module's header will simply be absent from a request that was correctly skipped.

## Examples

### Diagnose an unexpected block on a test client

- **Configuration:** Set **Send Debugging Headers To** to **CLIENT**, temporarily, on a test or management network only. Reproduce the blocked request from the affected client's own browser.
- **Result:** the browser's developer tools show the response headers, including `X-vxsure-Profiles`, `X-vxsure-Categories`, `X-vxsure-User-Groups`, and `X-vxsure-Template` — together these usually identify exactly which Access Profile and which category decided the block, without needing to search Detailed logs at all.

### Correlate a header capture with Detailed logs

- **Configuration:** Capture the response headers for one specific request and note its `X-vxsure-Client-ID` value.
- **Result:** searching **Reports → Detailed logs** for that same client identifier returns the exact log entry for that request, confirming the header capture and the log record describe the same transaction.

## How to verify

1. Set **Send Debugging Headers To** to **CLIENT** on a test profile or management network.
2. Reproduce the request in question and inspect the response headers in the browser's developer tools (or a packet capture).
3. Note `X-vxsure-Client-ID` and cross-check it against **Reports → Detailed logs** to confirm both views describe the same request.
4. Once diagnosis is complete, set **Send Debugging Headers To** back to **NONE** — leaving it enabled outside a controlled test exposes policy and identity information on every single response.
