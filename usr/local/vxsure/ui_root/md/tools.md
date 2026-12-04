# Tools and Reports (Product Knowledge Base)

## Overview

Alongside the policy sections that decide what happens to traffic, the Web UI ships a set of Reports views and Support utilities that are not policy at all — they exist to tell you what the appliance is doing right now and historically, and to help you operate it: renew a license, refresh a signature feed, recover diagnostic information for support, encrypt a password for a policy field, or install a custom block page. This topic maps what is available and what each one is for; the sections it touches in more depth (Logging, Subscription, feeds, Categorize Web-Sites) each have their own topic.

## Reports

### Live and historical state

- **Dashboard and Statistics** — a traffic overview: request volume, and per-module counters such as DLP blocks and scan totals. This is the first place to look for "is the appliance under unusual load" or "did a scanning module actually process anything today" questions.
- **Active Connections** and **Connection Pool** — currently open client connections and the pool of reusable connections to origin servers or upstream proxies. Useful when diagnosing a specific client's session in real time, or when suspecting connection exhaustion under heavy load.
- **DNS Cache** — resolved hostnames currently cached by the appliance. Check here before assuming a stale DNS answer is a resolver problem outside vxsure — the appliance's own cache may be the one serving the stale answer.
- **Password Cache** — recently cached authentication results, both successes and failures. Clear this when troubleshooting a credential change that does not seem to take effect, since a cached failure or a cached stale success can otherwise mask the real state for the remainder of the cache's expiry window.
- **SSL Certs / Cache** — certificates generated and cached for HTTPS Inspection. Relevant when a client reports certificate errors that persist even after you believe you have fixed the underlying HTTPS Inspection configuration.

### Logs

- **Native logs**, **Detailed logs**, and **Config logs** — the primary transaction and audit trail. Detailed logs is where you confirm what happened to any single request (username, URL, outcome, and which filter decided it); Config logs is the audit trail of who changed policy and when; Native logs is the raw diagnostic stream, most useful once you already suspect which module is involved. See the Logging and troubleshooting topic for the full workflow.

### License, subscription, and directory state

- **License/Users Info** — current subscription validity and licensed user count; the first place to check when signature-dependent behaviour or feed updates appear to have stopped.
- **Modules Status** — load status and timestamps for signature and categorisation modules (Application Signatures, Content Signatures, and related feeds). Use this to confirm a feed actually refreshed after a subscription renewal, rather than assuming an upload succeeded means the data is already live.
- **LDAP Entries** — a browse view of the directory users and groups vxsure has synchronised, available once Integrate LDAP is configured and enabled. Use it to confirm a directory sync actually populated the expected users and groups before writing Access restrictions or Access Profiles rules that depend on them.

## Support utilities

- **Support** — generates a support archive bundling diagnostic information for escalation to vendor support, and also offers a license refresh helper for re-checking subscription state on demand rather than waiting for the next scheduled cycle.
- **password** — a small utility for producing an encrypted form of a password intended for a policy field that stores one — for example, a cached certificate password used by HTTPS Inspection, or an encrypted packet-authentication password on a WCCP policy entry. Fields that accept an encrypted password value show a dedicated button in the Web UI that opens this tool, rather than expecting you to type or paste an already-encrypted value by hand.
- **Upload templates** — uploads custom block and information page templates, which any policy section's Template field (Access Profiles DENY actions, ClamAV, DNS Blacklist, and others) can then reference by name. Use this to replace the built-in block page with one carrying your organisation's branding and messaging.
- **Subscription** — activation key upload and license status view; see the Integrations topic and the Subscription topic for how license validity gates feed updates and signature processing.
- **Categorize Web-Sites** — a Web UI application, not a policy entry list like most other sections, for maintaining local category overrides that take precedence over cloud categorisation results for the hosts you specify.

## Command line and file layout

The appliance service is controlled through its init script, which accepts start, stop, restart, and status commands, plus a foreground mode useful for interactive debugging — it prints startup output to the console instead of only to log files — and a maintenance mode for reclaiming disk space. Manual pages are installed alongside the package for the daemon itself and for each major policy section, useful as an offline quick reference on the appliance host when the Web UI is not the fastest way to check a field's exact behaviour.

Policy configuration and process tunables live in two separate places on the appliance: the policy configuration the Web UI edits, and startup.ini for process-level tunables — see the startup.ini tunables topic for the full list of what lives there instead of in a Web UI section.

## Examples

### Confirm signature feeds after a subscription renewal

For example: upload the new activation key under **Subscription**, then open **Modules Status** — the Application Signatures and Content Signatures timestamps should advance after the next scheduled update cycle runs, not immediately on upload. Reproduce a test request afterward; Detailed logs should show application signature matching resume on that connection, confirming the renewal actually took effect end to end rather than just being accepted by the upload form.

### Recover a forgotten encrypted cache-certificate password

For example: you need to set the same cached-certificate password on a replacement HTTPS Inspection entry but only have the plaintext value written down. Open the **password** utility, enter the plaintext, and paste the resulting encrypted value directly into the policy field's encrypted-password field — do not attempt to hand-construct an encrypted value or reuse one copied from a different password.

### Ship a branded block page

For example: use **Upload templates** to add a new template with your organisation's logo and support contact details, then set that template's name in the Template field of the Access Profiles DENY entry — or any other section's Template field — that should use it. Trigger the block and confirm the new page, not the built-in default, is what the client actually sees.

## How to verify

1. After any Support-utility action (key upload, template upload), confirm the change is visible where it is supposed to take effect — Modules Status for a key upload, the actual block page for a template upload — rather than trusting the upload confirmation alone.
2. When troubleshooting with Reports, start with Detailed logs for a single-request question and only move to Native logs, with the matching log family enabled, once you know which module is involved — Native logs without a specific family enabled are a poor first stop.
3. Cross-check LDAP Entries against Integrate LDAP configuration whenever a directory-dependent policy field appears not to match — an empty or stale LDAP Entries view, not the policy field, is the more common root cause.
4. Treat Active Connections and Connection Pool as point-in-time snapshots — refresh and re-check rather than diagnosing a live capacity issue from a single stale view.
