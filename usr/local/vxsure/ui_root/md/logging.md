# Logs and Diagnosis (Product Knowledge Base)

## Overview

When something goes wrong — a user is blocked who should not be, a site loads that should have been denied, or a login keeps failing — logs are how an administrator proves what vxsure actually did, as opposed to what policy was only intended to do. vxsure keeps several distinct log families, each answering a different question. The habit worth building early is to start with **Detailed logs** for almost any user-facing complaint, and only turn on a specific Native log family once Detailed logs has already pointed at which module is responsible.

## Which log should I open first?

| Symptom | Open first |
|---|---|
| One user or one URL blocked or allowed unexpectedly | **Reports → Detailed logs** |
| Login, Kerberos, PAM, or LDAP trouble | Detailed logs, then the matching Native log family |
| "It worked yesterday, now it doesn't" | **Reports → Config logs**, to see who changed policy and when |
| Unsure which Access Profile or filter actually matched | Detailed logs together with Debug response headers on a test client |

## The log families

- **Detailed logs** — one entry per client transaction. This is the single most useful log for day-to-day troubleshooting: it records the username, URL, outcome, which module made the decision and why, the Access Profiles and Categories that applied, and the User-Groups the connection carried. Start here for essentially any user-facing complaint.
- **Native logs** — the appliance's internal diagnostic stream. Each line is timestamped and tagged by subsystem — for instance a security-related line, an LDAP-related line, or a caching-related line — and the level of detail is governed by the log-level setting described below. Use this once Detailed logs has already told you which area to look at, rather than as a first stop.
- **Config logs** — an audit trail of changes made through the Web UI: which section, what action, what was changed, and (when supplied) why. This is the first place to look whenever something that used to work suddenly stopped, since it shows exactly what changed and when, independent of any traffic at all.
- **Performance log** — resource and throughput statistics for the appliance itself; useful for capacity and performance investigations rather than for troubleshooting a single request.
- **Syslog** — native diagnostic messages are also mirrored to the appliance's own system log under certain conditions, such as when running in foreground mode or if the normal logger is unavailable, alongside the service's own start and stop messages.

## Viewing logs in the Web UI

Everything above is reachable from **Reports**:

- **Native logs** — a live tail of diagnostic messages.
- **Detailed logs** — searchable by user, URL, filter/module, and date range.
- **Config logs** — the configuration audit trail.
- **Dashboard / Statistics** — a traffic overview, useful for spotting a broad problem versus one affected user.
- **Active Connections, Password Cache, SSL Certs/Cache** — live appliance state alongside the historical logs, useful for confirming what is happening right now rather than only what already happened.

## Log level — how much detail Native logs record

Native log verbosity is controlled by a log-level setting that works as a set of independently combinable families: turning on more than one at a time adds their detail together rather than replacing it. The families that matter most day to day:

- **Security** — access decisions, authentication attempts, and blocks; the essential family for anything involving logins or the network perimeter.
- **LDAP** — directory lookups and LDAP-based authentication attempts.
- **Profiles** — Access Profiles evaluation and profile-matching activity.
- **Request / Network** — request flow and connection-level activity.
- **Warn / Error** — worth reviewing on every incident, regardless of which other families are enabled.
- **Debug** — extremely verbose, and excluded from the level the appliance ships with by default. Turn it on only temporarily, for the specific incident being chased, and only for as long as reproducing that one incident takes.

Additional families exist for specific modules — header handling, cookie filtering, redirect, content rewriting, caching, forwarding, TLS, categorisation, antivirus, ICAP, and general module activity — each matching the module that Detailed logs already named as responsible for a given request. Enable the one family that matches, rather than turning everything on at once.

::: warn
Do not leave full Debug logging on in production. It fills disk quickly, and makes it harder — not easier — to find the one line that actually matters. Turn it on for the reproduction, then turn it back off immediately afterward.
:::

## Detailed logs — the fields that matter most

Each entry in Detailed logs is one client transaction, and carries, among others:

- **Client and request identifiers** — correlate every log entry belonging to one client, and match a specific entry to a header capture taken from the same request (see Debug response headers).
- **Client IP, username, interface** — who connected, from where, and through which listener.
- **Method, URL, status, size** — the request itself and its outcome.
- **Filter and filtering reason** — which module actually decided the outcome for this request, and why. This is usually the single most useful pair of values on the entry: it tells you exactly where to look next — which section's configuration to open — instead of having to guess.
- **Profiles, User-Groups, Categories, Request Types, Application Signatures** — the full set of values the connection carried by the time it was decided, letting you confirm whether policy actually saw what you expected it to see.
- **Bypass status** — whether a Bypass exemption was active for this specific request.

## Examples

### "I cannot browse at all"

- **Configuration:** Confirm the proxy address and port, and the listener configuration the client is supposed to be using. Search Detailed logs for the client's IP address.
- **Result:** if no entries appear at all for that IP, the request never reached vxsure in the first place — the problem is upstream of the proxy (a firewall, a wrong proxy address configured on the client, or the service simply not running), not a policy problem. If entries do appear showing an access denial, the fix belongs in Access restrictions (subnet, Interface, or Default Access Policy), not somewhere further down the pipeline.

### "Only one site is blocked"

- **Configuration:** Find the specific URL in Detailed logs.
- **Result:** the filter and filtering-reason pair on that entry names the responsible module directly — commonly Access Profiles, a redirect rule, or a content scanner. Check the Profiles and Categories recorded on the same entry, then adjust the matching rule in that module, or turn on Trace Entry on the specific rule under suspicion and reproduce, for direct confirmation of which rule actually fired.

### "Login keeps asking for a password"

- **Configuration:** Confirm whether Kerberos / SSO or System authentication is the mechanism in play for this client (see Authentication). Watch Native logs with the Security family enabled, alongside LDAP if directory authentication is involved.
- **Result:** the Native log lines around the failed attempt usually name the specific step that failed — the cache, the local system check, or the directory bind. After fixing the underlying credential or directory problem, clear **Reports → Password Cache** so a previously cached failure is not still being replayed against the now-correct credential.

## Rotation and remote copy

- Logs rotate automatically once they reach a configured maximum size, keeping any single log file from growing without bound.
- A rotated log can be handled in one of three ways depending on appliance configuration: deleted outright, compressed and retained, or simply closed off in place for an administrator to archive manually — the last of these is the appliance's own default.
- Optionally, copies of Native, Detailed, and Config log traffic can be forwarded over the network to a remote collector — for example a central SIEM — as each entry is written, independent of local rotation and retention.

## Debug response headers

For live, per-request policy visibility without opening any log at all, System configuration's **Send Debugging Headers To** setting, set to CLIENT on a test network only, attaches the same profile, category, user, and module information directly onto the HTTP response, visible in the browser's own developer tools. See Debug Response Headers for the full header reference.

## Policy trace

Rather than turning on broad Native log detail, a single Access restrictions entry (or an equivalent entry elsewhere) can have **Trace Entry** switched on directly. This logs specifically when that one entry is evaluated and what it produces — a far more targeted way to confirm one specific rule is, or is not, the one matching, without the noise a global Debug level would add.

## Troubleshooting workflow

1. Note the time, client IP, username, and URL involved.
2. Search **Detailed logs** for that request; read its filter and filtering-reason fields.
3. Enable the one Native log family that matches — Security is the most common starting point — and reproduce the request once.
4. For authentication problems specifically, look for the Security and LDAP family lines around the same timestamp.
5. For an unexplained change in behaviour, check **Config logs** across the same time window for a policy change that predates the symptom.
6. Turn Debug-level logging and CLIENT debug headers back off once the incident is resolved — neither one is meant to stay on afterward.

## How to verify

1. Reproduce the issue once and confirm a corresponding entry appears in Detailed logs with the timestamp, client, and URL expected.
2. Confirm the filter and filtering-reason on that entry names the module actually under suspicion before changing that module's configuration.
3. If a Native log family or Trace Entry was enabled for the investigation, confirm the expected line appears, then turn it back off.
4. After a configuration change intended to fix the issue, reproduce again and confirm the new Detailed logs entry shows the expected outcome.
