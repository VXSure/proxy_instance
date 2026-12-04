# External Applications (Product Knowledge Base)

## Overview

**External applications** lets vxsure hand off request or response content to an outside program or script — for custom authentication, logging, or content rewriting that isn't built into any other section. vxsure pipes the relevant HTTP content (headers, body, or both, depending on configuration) to the program, then acts on what the program returns based on its exit code.

This is a genuine extension point into content you don't otherwise control from the Web UI, so treat every executable referenced here as trusted code running with vxsure's own privileges: it sees live request and response traffic, and — depending on how it exits — can replace that traffic outright or inject a username and additional Access Profiles into the connection.

## How it works — step by step

1. On request processing, response processing, or external authentication (whichever the connection currently needs), vxsure walks the enabled **Application policies** entries top to bottom.
2. An entry only runs if all of the following hold:
   - **Profiles** matches the connection (blank matches every connection).
   - **Applies to** includes the current pass — REQUESTS for request processing, RESPONSES for response processing.
   - **Run once per session** matches the current pass type: an entry set to Yes only runs during the external-authentication pass and is skipped during ordinary request/response processing; an entry set to No is the reverse — it runs during ordinary processing and is skipped during the authentication pass.
   - **Executable** is not blank — an empty command skips the entry outright.
3. vxsure builds the input to send the program: optionally the raw request header and/or raw response header (per **Send header** — request header first, when both are selected), followed by the body. With **Type** Pipe, this is streamed to the program's standard input; with **Type** File, it's written to a temporary file whose path is appended as the program's last command-line argument.
4. The program runs and exits. **Regardless of its exit code**, if the program's output parses as a well-formed HTTP request or response header, vxsure scans that output for two specific headers and acts on them immediately: an `X-username` header sets the connection's username, and an `X-profiles` header adds each listed value to the connection's Access Profiles (values already present are not duplicated). This extraction is not conditional on a non-zero exit — it happens whenever the output parses successfully, on any exit code.
5. **What happens next depends on the exit code:**
   - **Exit code 0:** the program's output is treated as the complete replacement for the original — its parsed header (and any body that followed the header in the output) replaces the connection's request or response entirely. For a REQUESTS-pass entry that returns a complete HTTP *response* (not a request), this lets the script answer the client directly without vxsure ever contacting the origin server. Once an entry replaces content this way, the walk stops for that pass — entries below it are not tried.
   - **Any non-zero exit code:** the original request or response is left untouched. The `X-username`/`X-profiles` extraction from step 4 may still have taken effect, but no content is replaced, and vxsure continues walking to the next entry for this pass.
6. If the winning pass was a **Run once per session = Yes** entry and it exited non-zero, the session is marked so it will not be sent through the external-authentication pass again — this prevents an authentication script from being re-invoked on every subsequent request in the same session once it has already given its answer.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — master switch. Off: External applications takes no part in processing any connection (subject to the same Access restrictions Bypass behavior as any other module).

### Application policies entry fields

- **Enabled (`enabled`)** — disabled entries are skipped. The walk continues down the list until an entry fully replaces content (exit code 0) or the list ends.
- **Comment (`comment`)** — administrator note; shown only in configuration, never sent to the client or the executable.
- **Profiles (`profiles`)** — limits this entry to connections carrying one of the listed Access Profiles. Blank matches every connection.
- **Executable (`exec`)** — the command line: program path plus space-separated arguments. A relative path is resolved using the system `PATH`. With Type File, the temporary file's path is appended as the last argument automatically — don't add it yourself. An empty value skips the entry.
- **Type (`type`)** — **Pipe**: the body is streamed to the program's standard input. **File**: the body is written to a temporary file, whose path is passed as the program's last argument.
- **Applies to (`flags`)** — **REQUESTS**: runs during outgoing request processing (its output may replace the request, or return a complete response that answers the client without reaching the origin). **RESPONSES**: runs during response processing.
- **Run once per session (`persession`)** — **Yes**: this entry only runs during the external-authentication pass, never during ordinary request/response processing; a non-zero exit marks the session so authentication isn't re-run on it again. **No**: this entry runs during ordinary request/response processing and is skipped during the authentication pass.
- **Send header (`sendheader`)** — which raw header blocks to prepend to the executable's input, before the body: request header, response header, or both. When both are selected, the request header is sent first. The response-header option only has anything to send during response processing.

## Examples

### Sanitizing HTML responses through an external script

- **Configuration:** Executable `/opt/vxsure/bin/sanitize.pl`, Type Pipe, Applies to RESPONSES.
- **Result:** on exit code 0 with a valid HTTP response header and body on standard output, vxsure replaces the server's response with the script's output. On any non-zero exit, the original response is kept unchanged.

### External authentication assigning a username

- **Configuration:** Run once per session Yes; the executable's output includes an `X-username` header (for example, `X-username: jane@corp.com`), regardless of its exit code.
- **Result:** the connection's username is set from that header as soon as the output parses. If the exit code is non-zero, no content is replaced, but the username still takes effect, and the session is flagged so this entry's authentication pass isn't repeated on later requests in the same session.

### A request-time entry answering the client directly

- **Configuration:** Applies to REQUESTS; the script exits 0 and returns a complete HTTP response header (for example, a 403) with an optional body.
- **Result:** the client receives the script's response immediately, without vxsure ever contacting the origin server for that request. The walk stops at this entry.

### An earlier broad entry shadowing a later specific one

- **Configuration:** entry 1 (top) — Profiles blank, Executable left empty; entry 2 — Profiles `Developers`, a valid script that exits 0.
- **Result:** entry 1 is skipped for every connection because its Executable is empty (matching, but with nothing to run). Connections carrying the `Developers` profile reach entry 2 and have their content replaced; every other connection falls through the rest of the list with no entry ever matching.

## How to verify

1. Run the executable manually with representative sample input on standard input (or as a file argument, for Type File) and confirm both its exit code and that its output is a well-formed HTTP header when you expect content replacement.
2. Reproduce the scenario from a client whose connection carries the matching Profiles, and check whether the response or authentication outcome you expected actually occurred.
3. Confirm whether `X-username` or `X-profiles` values are taking effect when using a non-zero-exit authentication helper — remember this extraction happens on any exit code, not only non-zero ones, so unexpected profile or username changes can come from an entry you assumed only ran on failure.
4. If a REQUESTS entry is meant to answer the client directly without reaching the origin, confirm its script is actually returning a complete HTTP *response* header (not a request header) on exit code 0 — the wrong header type parses differently and won't produce the intended short-circuit.
