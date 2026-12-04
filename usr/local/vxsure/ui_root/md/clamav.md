# Clam Antivirus (Product Knowledge Base)

## Overview

**Clam antivirus** sends the content of uploads and downloads to a ClamAV scanning daemon (`clamd`) and blocks the connection when a virus is detected. Use it to stop malware from reaching users' browsers (drive-by downloads, malicious attachments) and to stop infected files from leaving the network on the way out.

Clam antivirus is one of two built-in scan engines — the other is SqScan, an in-memory scanner that needs no external daemon. Many deployments run both, or add ICAP-based scanning, for defense in depth.

## How it works — step by step

1. **Connection to the scanner.** On every configuration reload, vxsure tests the connection to `clamd` using the configured hostname/socket and port. If the section is disabled, every scan hook returns immediately and no content is sent to the scanner at all.
2. **Per-part evaluation.** For each buffered upload or downloaded file, vxsure walks the enabled entries top to bottom.
3. **First match wins.** The first enabled entry whose Profiles field matches the connection is the one used for that part — no entry below it is evaluated for that part.
4. **Streaming to the scanner.** The matching entry triggers a scan: the content is streamed to `clamd`, which replies either with a clean result or a `FOUND` result naming the detected threat.
5. **On a clean result**, the content is delivered normally.
6. **On a `FOUND` result**, vxsure blocks the connection and shows a template page. The detected virus name is made available to the block page. Template resolution is: the matching entry's own **Template**, then the section's **Default template**, then the built-in error page — whichever is the first one that is not blank.
7. **Block severity.** If the connection also carries the **Allow bypassing** access right, the block is a soft block (**DENY**): the block page can offer a way to continue anyway. If it does not, the block is a hard block (**DO NOT BYPASS**) with no continue option, regardless of how the entry itself is configured.
8. **Access-level bypass.** If Access restrictions grants a connection the **Bypass** setting for antivirus, Clam antivirus is skipped entirely for that connection — it never reaches step 2.

Two performance notes worth knowing: content already sitting in the vxsure cache and marked clean from a prior scan is not re-scanned, and scan results for identical in-memory content are reused rather than sent to `clamd` again. Neither of these change what gets blocked — they only avoid re-scanning something already known to be clean.

## The single most important ordering fact

Clam antivirus entries are **first-match-wins**, not cumulative — this is the same evaluation model as Access restrictions, and the opposite of Access Profiles. If a broad entry with a blank Profiles field sits above a narrower one, the narrow entry can never fire for any connection the broad entry also matches. Put specific-profile entries above broad or blank-profile entries.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — Master switch. When on, vxsure scans buffered uploads and downloads through ClamAV. When off, the scan hooks return immediately and the section shows as disabled.
- **ClamAV hostname or socket path (`clamavhost`)** — Either the TCP hostname/IP of `clamd`, or an absolute Unix socket path starting with `/`. For example: `/var/run/clamav/clamd.ctl`. A path connects over a local socket; a hostname connects over TCP using the ClamAV port below.
- **ClamAV port (`clamavport`)** — TCP port for `clamd` when the host field above is a hostname (default 3310). Ignored when the host field is a Unix socket path.
- **Default template (`dtempl`)** — Template shown when a virus is detected and the matching entry leaves **Template** blank. If this is also blank, vxsure falls back to the built-in error page.

### Policy entry fields

- **Enabled (`enabled`)** — When off, this entry is skipped entirely during the walk.
- **Comment (`comment`)** — Operator note appended to the block reason when ClamAV reports a virus on a connection this entry matched.
- **Profiles (`profiles`)** — Limits this entry to connections that already carry the listed Access Profiles. Blank matches any connection; a plain profile name applies the entry when that profile is present; a profile prefixed with `!` applies the entry when it is absent. With several profiles listed, the first one that resolves (present, or explicitly confirmed absent) decides. The first matching enabled entry (top to bottom) is the one that triggers scanning and selects the block template.
- **Template (`templ`)** — Template shown when this entry's match results in a block. If blank: falls through to the section's Default template, then the built-in error page.

## Examples

### Scan everyone through a local scanner

- **Configuration:** Enabled on; ClamAV hostname or socket path `/var/run/clamav/clamd.ctl`; one entry with Profiles blank, Enabled on, Template `virus`.
- **Result:** every buffered upload and download is scanned; infected content is blocked and shown the `virus` template.

### Scan staff, skip a bypass-tagged group

- **Configuration:** Entry A (top): Profiles `!BYPASS CLAMAV SCANNING`, Enabled on. Entry B: Profiles `BYPASS CLAMAV SCANNING`, Enabled off (or simply absent) — connections carrying that profile never match entry A and fall through unmatched.
- **Result:** only connections that do not carry the bypass profile are scanned. This depends entirely on entry order and on the Access Profiles design that assigns the bypass profile.

### Remote scanner over TCP

- **Configuration:** ClamAV hostname or socket path `10.0.0.20`; ClamAV port `3310`.
- **Result:** vxsure opens a TCP connection to the scanner host for each scan instead of using a local socket.

## Recommended practice

- Keep the ClamAV signature database current, whether the scanner runs on the appliance or a separate host.
- Confirm the scanner is reachable before relying on this section — check the native antivirus log lines after a configuration reload.
- Consider SqScan or ICAP as a second scanning layer where policy calls for defense in depth.
- Reserve the antivirus Bypass setting in Access restrictions for break-glass roles only — granting it broadly defeats malware scanning for those users entirely.

## How to verify

1. Download the EICAR test file through the proxy from a connection carrying a profile that is scanned.
2. Open **Reports → Detailed logs** and look for filter name Clam antivirus with a virus name in the reason.
3. Enable the antivirus and debug log levels to see native scan lines for troubleshooting.
4. The dashboard's Objects Scanned and Threats Detected counters increase while scanning is active — a flat Objects Scanned counter usually means the connection to the scanner, entry Profiles, or the Access-level Bypass setting needs checking.
