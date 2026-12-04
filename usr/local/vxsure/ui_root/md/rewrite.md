# Content Modifier (Product Knowledge Base)

## Overview

**Content modifier** performs search-and-replace on HTTP headers and bodies using regular expressions. Use it to inject or strip cookies, remove sensitive header values before they reach a client or origin server, or modify page content in real time — for example, stripping a script tag or a tracking parameter out of a response before it reaches the browser.

## How it works — step by step

1. **Master switch.** If Enabled is off, none of the four hook points below run — headers and bodies pass through unmodified.
2. **Four independent hook points**, each carrying its own set of eligible entries:
   - **CLIENT HEADER** — outgoing request headers, before they leave vxsure toward the destination.
   - **SERVER HEADER** — response headers coming back from the destination, before they reach the client.
   - **BODY** — the response body itself.
   - **POST DATA** — the uploaded request body (form posts and file uploads), before it is forwarded onward.
3. **Every matching entry applies — this is cumulative, not first-match-wins.** For the hook currently firing, vxsure walks the enabled entries top to bottom and applies **every** entry that matches, not just the first. A later matching entry sees content already changed by an earlier one, so entry order can matter even though every match applies — two entries that both touch the same text can interact.
4. **What makes an entry eligible for a given pass:**
   - It must be Enabled.
   - Its **Applies to** flags must include the hook currently firing.
   - Its Profiles must match the connection (blank matches every connection).
   - Its **Pattern** must not be blank — an entry with an empty Pattern is skipped outright, on every hook.
   - For the BODY hook only, its **MIME type** field, if not blank, must match the response's actual Content-Type; a blank MIME type matches any body once the other conditions pass.
5. **What happens on a match.** Every occurrence of Pattern in the selected header or body is replaced with Replace — not just the first occurrence. Replace can reference capture groups from Pattern.
6. **Buffering.** For the BODY hook, vxsure only buffers (holds and re-assembles) a response body when at least one enabled, matching BODY entry has a non-blank Pattern — bodies are not buffered needlessly when no BODY entry could possibly apply.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — Master switch for all four hook points. When off, none of them modify headers or bodies. When on, every matching enabled entry applies, in list order.

### Policy entry fields

- **Enabled (`enabled`)** — When off, this entry is skipped on every hook. Other matching enabled entries still run.
- **Comment (`comment`)** — Operator notes only; does not affect matching.
- **Profiles (`profiles`)** — Connection must carry at least one listed Access Profile (blank matches every connection). Every matching enabled entry applies, in order.
- **MIME type (`mime`)** — A regular expression matched against the response's Content-Type; used only for the BODY hook. For example: `text/html`, `^image/`, `^application/`, or `application/x-shockwave-flash`. It is strongly recommended to set this to a specific MIME type — leaving it blank means every response body is checked.
- **Pattern (`pattern`)** — The regular expression identifying the text to modify (required — a blank Pattern makes the entry a no-op on every hook). May be trailed with a `/` followed by flag characters, the way Perl-style regular expressions are, and must be if a `/` character appears anywhere else in the pattern.
- **Replace (`replace`)** — The replacement text used for every match of Pattern. Supports back-references to Pattern's capture groups.
- **Applies to (`which`)** — Which of the four hook points (CLIENT HEADER, SERVER HEADER, BODY, POST DATA) this entry participates in. An entry can apply to more than one.

## Examples

### Injecting a cookie into outgoing requests

- **Configuration:** Profiles `UNSAFE_YOUTUBE`, Pattern `Cookie: ([^\r\n]*)`, Replace `Cookie: ; PREF=f2=8000000;\r\n`, Applies to CLIENT HEADER.
- **Result:** for matching connections, the outgoing request's Cookie header is rewritten to inject a preference value before the request reaches the destination.

### Stripping a response header

- **Configuration:** Pattern matching the response's Server header value, Applies to SERVER HEADER.
- **Result:** the Server header's value is replaced (or removed, depending on Replace) before the response reaches the client.

### Modifying page content

- **Configuration:** MIME type `text/html`, Pattern and Replace targeting specific HTML content, Applies to BODY.
- **Result:** the response body is buffered, every occurrence of Pattern in HTML responses is replaced, and the modified body is what reaches the client.

### Two entries touching the same content

- **Configuration:** Entry A (top): Pattern `foo`, Replace `bar`, Applies to BODY. Entry B (below): Pattern `bar`, Replace `baz`, Applies to BODY.
- **Result:** because every matching entry applies in order, entry A turns `foo` into `bar`, and entry B then matches that same now-rewritten text and turns it into `baz` — the end result is `foo` becoming `baz`. Reversing the entry order would leave pre-existing occurrences of `bar` alone from entry B and only rewrite what entry A itself produces.

## How to verify

1. Enable the Content Modifier log level to see processing lines showing which hook point fired and which entry matched.
2. Capture the request or response before and after, using the Web UI's header viewer or a raw response inspection, to confirm the expected replacement happened.
3. If a rewritten value triggers a block in a downstream section (for example, a header value that now matches a filtering rule), check Detailed logs for that connection — content modifications run before later sections see the traffic.
