# Elevated Privacy (Product Knowledge Base)

## Overview

**Elevated Privacy** reduces cross-site tracking of user activity by stripping third-party cookies and selected tracking-related headers from web traffic. Without it, third-party cookies and related trackers can follow a user from site to site across the network — Elevated Privacy is how an administrator curbs that kind of tracking for some or all users.

## How it works — step by step

1. **Master switch.** If Enabled is off, request and response processing exits without changing any headers.
2. **Per-connection evaluation.** On each request and response header pass, vxsure walks the enabled entries top to bottom.
3. **First match wins.** The first enabled entry whose Profiles field matches the connection sets the privacy level for that connection; entries below it are not evaluated.
4. **What each privacy level does, in increasing strictness:**
   - **NOT-REQUIRED** — no stripping at all; this connection is effectively exempt from Elevated Privacy.
   - **LOW** — drops third-party `Cookie` and `Set-Cookie` headers.
   - **STANDARD** — everything LOW does, plus removes the `Referer` and `Origin` headers from outgoing requests.
   - **PARANOID** — everything STANDARD does, plus removes the `User-Agent` header from outgoing requests. This is the strictest level and can break sites that vary their content by browser, since the site no longer knows what browser is asking.
5. **Logging.** Every change is recorded to the privacy log and to Detailed logs under the filter name Elevated Privacy. When **Send Debugging Headers** includes the client, a debug header on the response reports which privacy level was applied — useful for confirming what a given connection actually received without digging through logs.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — Master switch. When off, header processors exit without making any changes.

### Policy entry fields

- **Profiles (`profiles`)** — Limits this entry to connections that carry the listed Access Profiles; blank matches every connection.
- **Privacy Levels (`action`)** — NOT-REQUIRED, LOW, STANDARD, or PARANOID, applied when this entry is the first match (see step 3 above).
- **Comment (`comment`)** — Operator note only; does not affect matching.

## Examples

### Standard privacy for everyone

- **Configuration:** One entry, Profiles blank, Privacy Levels STANDARD.
- **Result:** every connection has third-party cookies dropped and Referer/Origin removed from outgoing requests.

### Strict privacy for guests, an exemption for staff

- **Configuration:** Entry A (top): Profiles `STAFF`, Privacy Levels NOT-REQUIRED. Entry B (below): Profiles blank, Privacy Levels PARANOID.
- **Result:** connections carrying the `STAFF` profile match entry A first and keep every header intact — useful when internal applications depend on cookies or the Referer header to function. Every other connection falls through to entry B and gets the strictest stripping, including User-Agent removal.

### Cookie stripping only, for a specific group

- **Configuration:** Profiles `MARKETING USERS`, Privacy Levels LOW.
- **Result:** only third-party cookies are stripped for that group; Referer, Origin, and User-Agent all remain intact.

## Recommended practice

- Start with LOW or STANDARD before moving to PARANOID — removing User-Agent can break sites and applications that adapt their content based on browser type.
- Place any NOT-REQUIRED exemption entries above broader PARANOID or STANDARD entries, since the first match wins — an exemption placed below a broad catch-all will never be reached.

## How to verify

1. Browse across multiple sites and inspect the outgoing request headers upstream of the proxy to confirm which headers were stripped.
2. Check the privacy log under **Reports**.
3. Enable the Elevated Privacy log level to see native privacy-related log lines.
4. Where **Send Debugging Headers** includes the client, check the debug header on the response — it reports which privacy level was actually applied to that connection.
