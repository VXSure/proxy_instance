# Redirect (Product Knowledge Base)

## Overview

**Redirect** intercepts requests for specific URLs and sends the client somewhere else — either by fetching a different destination internally and serving that content back to the client transparently, or by sending the browser an HTTP 302 response so it navigates there itself. Typical uses include enforcing a search engine's safe-search mode, sending users away from a decommissioned internal site, or rewriting an insecure link a server returned into its secure equivalent before it reaches the browser.

A single list, **Redirection policies**, carries the configuration. Entries are checked top to bottom, and the first one that matches wins — later entries are never reached for that request.

## How Redirect decides — step by step

1. On a client request, vxsure builds the full URL (`protocol://host/path`) and tests it against every enabled entry whose **Applies to** setting includes **URL**.
2. On a response that itself contains a redirect, vxsure tests that response's `Location` header value against every enabled entry whose **Applies to** setting includes **LOCATION HEADER**. An entry set to **BOTH** is tested in both situations, as two separate passes.
3. Entries are walked top to bottom; the first one whose **Profiles**, **URL** pattern, and direction all match wins, and processing stops there for that pass.
4. **302 redirect: No** (the default) performs an internal rewrite: vxsure updates the protocol, host, path, and (if **Port** is set above 0) the destination port on the request, then fetches that new destination itself and serves the content back to the client — the client's address bar never changes.
5. **302 redirect: Yes** instead sends the client an HTTP 302 response with the rewritten URL as the `Location` header; vxsure does not fetch anything on the client's behalf for that request, and the browser's address bar changes to the new URL.
6. The **Options** you select control how the URL text itself is handled around the match: decoding percent-encoded characters before the pattern is tested, and encoding or decoding the path portion of the result after the replacement is built.

::: warn
**Order matters.** Put specific URL patterns above broad catch-alls — the first enabled entry that matches wins, and every entry below it is skipped for that request.
:::

## Schema Fields

### Global fields

- **Enabled (`redirect_policy`)** — turns URL redirection on or off for all connections, unless the matching Access entry's **Bypass** grants **Redirect**.

### Entry fields

- **Enabled (`enabled`)** — disabled entries are skipped and never match.
- **Comment (`comment`)** — an operator note; logged when the entry matches.
- **Profiles (`profiles`)** — limits the entry to connections that already carry one of these Access Profiles. Blank matches every connection. Prefix a Profile with `!` to apply the entry only when that Profile is absent.
- **URL (`url`)** — a Perl-compatible regular expression, with capture groups, matched against the request URL or the response `Location` header (depending on **Applies to**). Required; an entry with a blank URL is skipped.
- **Redirect (`redirect`)** — the replacement URL template applied after the URL pattern matches. Supports numbered capture-group references (`$1`, `$2`, …) from the URL pattern, along with connection variables.
- **Port (`port`)** — when greater than 0, forces this destination port on an internal rewrite. `0` keeps whatever port the rewritten URL specifies.
- **302 redirect (`send302`)** — **Yes** sends an HTTP 302 to the client with the rewritten URL as `Location`. **No** fetches the rewritten URL internally and serves it back transparently.
- **Options (`options`)** — any combination of: decode the URL before matching, encode the rewritten path, or decode the rewritten path after substitution.
- **Applies to (`which`)** — **URL** (request only), **LOCATION HEADER** (response redirects only), or **BOTH** (tested in both situations, as separate passes).

## Examples

### 1 — Enforce safe search on a request (internal rewrite)

For example: forcing Google's safe-search mode without the user noticing anything changed in their address bar.

- **Configuration:** URL `^https://(www\.)?google\.com/search\?(.*)`, Redirect `https://www.google.com/search?safe=active&$2`, 302 redirect **No**, Applies to **URL**.
- **Result:** matching Google search requests are rewritten to include `safe=active` and fetched by vxsure on the client's behalf; the browser's address bar stays on the original search URL. vxsure's built-in Profile catalog includes ready-made examples of exactly this pattern for Google, Bing, Yahoo, YouTube, and DuckDuckGo search safety.

### 2 — Send users to a notice page for a retired site (302)

- **Configuration:** URL `^https://old-portal\.example\.com/`, Redirect `https://intranet.example.com/moved.html`, 302 redirect **Yes**.
- **Result:** the client receives an HTTP 302 with `Location` set to the new page; vxsure never fetches the old portal for that request, and the browser's address bar changes to the new URL.

### 3 — Rewrite an outbound redirect's Location header

- **Configuration:** Applies to **LOCATION HEADER**, URL `^http://cdn\.example\.com/(.*)`, Redirect `https://cdn.example.com/$1`.
- **Result:** when an origin server itself returns a redirect whose `Location` value matches, vxsure rewrites that `Location` to the HTTPS form before the response reaches the browser — useful for closing a gap where an otherwise-secure site still issues an insecure redirect internally.

### 4 — Redirect only for a specific group

- **Configuration:** Profiles `Guest`, URL `^https://mail\.example\.com/`, Redirect `https://webmail-lite.example.com/`, 302 redirect **Yes**.
- **Result:** connections carrying the Guest Access Profile are sent to the lightweight webmail site instead; connections without that Profile skip this entry and reach the real mail site normally.

## How to verify

1. Reproduce the request from a test client and confirm whether the browser receives an HTTP 302 or vxsure-fetched content, matching what you configured.
2. Turn on native logging for Redirect and look for lines showing the entry that matched and whether it performed an internal rewrite or sent an HTTP 302.
3. Open **Reports → Detailed logs** for the request and confirm the requested URL and the response code you expected.
4. If a Profile-gated entry never fires, confirm the same Profile name is spelled identically wherever it is granted (typically an Access Profiles entry) and where Redirect expects it — the two sections match on the exact Profile text, so a mismatch silently prevents the entry from ever being eligible.
