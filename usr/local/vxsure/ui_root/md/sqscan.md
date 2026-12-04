# SqScan (Product Knowledge Base)

## Overview

**SqScan** is vxsure's built-in, in-memory antivirus scanner for uploaded and downloaded content. Unlike Clam antivirus, it needs no external scanning daemon — scanning happens inside vxsure itself. When malware is detected, the connection is hard-blocked (**DO NOT BYPASS**) with no continue option, regardless of any bypass right the connection holds.

Use the **sqscan status** panel in the Web UI to confirm the scanner is Ready and that its signatures are current before relying on it. See also Clam antivirus and ICAP for additional scanning layers.

## How it works — step by step

1. **Master switch.** If Enabled is off, every SqScan hook returns immediately — nothing is scanned. If it is on, scanning also requires the scanner engine to have initialized successfully (shown as Ready in sqscan status); a policy that is enabled but whose engine failed to initialize does not scan.
2. **Per-part evaluation.** For each buffered upload or download, vxsure walks the enabled entries top to bottom.
3. **First match wins.** The first enabled entry whose Profiles field matches the connection is selected for that part; entries below it are not evaluated for that part.
4. **BYPASS is the only level that changes behavior today.** If the matching entry's Malware Security Level is **BYPASS**, scanning is skipped entirely for that connection and it is counted as bypassed. If the level is STANDARD, HIGH, or PARANOID, the content is scanned using the engine's built-in, fixed scan options — these three labels are stored on the entry for operator reference but do not currently change how deeply the engine scans.
5. **Malware Types is informational only.** The Malware Types selections on an entry (Virus, Spyware, Adware, Spam, Rootkit, Dialer, Malicious App, Archive Bomb) are stored with the entry but are not passed to the scanner. Detection is driven entirely by the scanner engine's own built-in signature set, not by which boxes are checked here.
6. **Enforcement.** If the scanner reports a virus, the connection is blocked with **DO NOT BYPASS** — this is always a hard block; the **Allow bypassing** access right has no effect on a SqScan block.
7. **Access-level bypass.** If Access restrictions grants a connection the **Bypass** setting for antivirus, SqScan is skipped entirely for that connection (the same Bypass setting also covers Clam antivirus).

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — Master switch. When off, hooks exit immediately. When on, scanning also requires the scanner engine to have initialized successfully (Ready in sqscan status).

### Policy entry fields

- **Profiles (`profiles`)** — Limits this entry to connections that carry at least one of the listed Access Profiles; blank matches every connection. The first entry (top to bottom) whose Profiles match selects the scan level for that connection.
- **Malware Security Level (`scan_flag`)** — **BYPASS** skips SqScan entirely for a matching connection. **STANDARD**, **HIGH**, and **PARANOID** label the entry but currently all scan with the same fixed engine options.
- **Malware Types (`malware_types`)** — Threat categories (Virus, Spyware, Adware, Spam, Rootkit, Dialer, Malicious App, Archive Bomb) recorded on the entry for operator reference. Not forwarded to the scan engine — detection uses the engine's own signature set regardless of which categories are checked here.

## Examples

### Scan everyone

- **Configuration:** Enabled on; one entry with Profiles blank, Malware Security Level STANDARD.
- **Result:** all buffered upload and download content on matching connections is scanned in memory; a detected virus hard-blocks the connection.

### Skip scanning for a trusted group

- **Configuration:** Entry A (top): Profiles `ADMIN`, Malware Security Level BYPASS. Entry B: Profiles blank, Malware Security Level STANDARD.
- **Result:** connections carrying the `ADMIN` profile match entry A first and skip scanning; every other connection falls through to entry B and is scanned.

### Verifying with the EICAR test file

- **Configuration:** sqscan status shows Ready; download the EICAR test file through a connection covered by a scanning entry.
- **Result:** the download is blocked with DO NOT BYPASS, and Detailed logs record the detection.

## How to verify

1. Check **sqscan status** in the Web UI — confirm the module is enabled, the scanner reports Ready, and signatures are current.
2. Download the EICAR test file through the proxy from a scanned connection.
3. Enable the antivirus log level to see native SqScan lines for troubleshooting.
4. Watch the dashboard counters: Objects Scanned, Threats Detected, and Scan Bypassed — a rising Scan Bypassed count with no corresponding BYPASS entries usually points to the scanner not being Ready.
