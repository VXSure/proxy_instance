# FTP Browsing (Product Knowledge Base)

## Overview

**FTP browsing** lets vxsure act as an HTTP-to-FTP gateway: a client whose browser or application only knows how to speak HTTP to a proxy can still open `ftp://` URLs, with vxsure handling the actual FTP conversation to the origin server on its behalf. This is entirely global configuration — there is no list of entries or rules here, and every `ftp://` request handled by vxsure shares the same settings.

Whether a client is allowed to use FTP browsing at all is decided by Access restrictions (the connection needs the appropriate proxy rights), not by anything in this section — this section only controls *how* an already-permitted FTP request is carried out.

## How it works — step by step

1. A client's browser sends an `ftp://` URL to vxsure as an ordinary HTTP proxy request.
2. **If the request carries no username** (nothing was supplied in the URL or via an Authorization header), vxsure substitutes the configured **Username for anonymous login** and **Password for anonymous login** before continuing — the client gets anonymous access without needing to know or supply anything.
3. If the request does carry a username, vxsure uses exactly what the client supplied — the anonymous-login fields are not touched.
4. **Firefox encoding workaround:** if the request's User-Agent header contains "Firefox", vxsure re-encodes any `+` character in the username or password to `%2B` before decoding it. This corrects for a quirk in how Firefox and vxsure's own decoding would otherwise interact — without it, a `+` in a username or password would be misread as a space.
5. vxsure opens the FTP control connection and logs in with the resulting username and password.
6. **Data channel:** for the directory listing or file transfer that follows, **Passive mode** decides how the data connection opens — see the field description below.
7. **Directory listings:** when the client doesn't specify its own sort order and field (via its own request parameters), vxsure falls back to the configured **Sort order** and **Sort field** for the generated HTML listing.
8. **File transfers:** the requested file is streamed to the client. Whether it is also written into cache depends on the caching rule below.
9. **Control-channel timeout:** while waiting for the FTP server to respond on the control connection, vxsure gives up after **Timeout** seconds. If Timeout is `0`, vxsure instead uses the operating system's own TCP keepalive interval as the effective wait.

### Caching FTP transfers — an anonymous-only, name-sensitive check

FTP file caching only happens when directory information for the file is available *and* the request's username is exactly the literal word `anonymous` (case-insensitive) — **this check is against the fixed word "anonymous" itself, not against whatever value you have configured in the Username for anonymous login field.** This has a direct, easy-to-miss consequence: if you change **Username for anonymous login** to anything other than `anonymous` (for example, to something more descriptive), anonymous FTP logins still work exactly as before — but files fetched anonymously stop being cached, because the username vxsure substitutes no longer matches the fixed word the caching check looks for. Authenticated FTP transfers (any request that supplied its own real username) are never cached through this path, regardless of what that username is.

## Schema Fields

- **Passive mode (`passive`)** — TRUE: vxsure asks the FTP server for a passive data port and connects to it (both the control and data connections originate from vxsure's side). FALSE: vxsure opens a local port and tells the server to connect back to it (active/PORT mode). Passive mode is the one to use when vxsure itself sits behind a firewall or NAT that would block an unsolicited inbound data connection — it avoids exactly that problem by keeping both channels outbound from vxsure.
- **Timeout (`timeout`)** — seconds to wait for FTP control-channel replies before giving up. `0` falls back to the operating system's TCP keepalive interval instead of a fixed number of seconds.
- **Username for anonymous login (`anonlogin`)** — substituted as the FTP username whenever the client's own request carries none.
- **Password for anonymous login (`anonpass`)** — substituted alongside Username for anonymous login under the same condition; conventionally an email-address-shaped string, which is the long-standing convention for anonymous FTP passwords.
- **Sort order (`sortorder`)** — ascending or descending; used for the generated directory listing only when the client's own request doesn't specify a sort direction.
- **Sort field (`sortfield`)** — name, size, or date; used for the generated directory listing only when the client's own request doesn't specify a sort field.

## Examples

### Anonymous FTP behind a restrictive firewall

- **Configuration:** Passive mode TRUE; Username for anonymous login `anonymous`; Password for anonymous login `noone@nowhere.com`.
- **Result:** a client opening `ftp://files.example.com/pub/` with no credentials of its own is logged in anonymously and served over a passive data connection. Active mode would frequently fail here, because the origin server would be unable to open an inbound data connection back through the firewall.

### A large directory sorted by size

- **Configuration:** Sort field `SIZE`; Sort order descending.
- **Result:** when a client requests a directory listing without specifying its own sort parameters, the generated HTML listing shows the largest files first.

### Changing the anonymous username breaks caching, not login

- **Configuration:** Username for anonymous login changed from `anonymous` to `ftpguest`.
- **Result:** clients with no credentials of their own still log in successfully (now as `ftpguest`), but files fetched this way are no longer cached — the caching check looks specifically for the literal username `anonymous`, which no longer appears anywhere in these anonymous requests.

### FTP browsing without proxy rights

- **Configuration:** FTP browsing configured normally; the client's Access restrictions entry does not grant it proxy or FTP rights.
- **Result:** the connection is refused by Access restrictions before any of the above ever runs — Passive mode, anonymous credentials, and sort settings never come into play.

## How to verify

1. With a client's browser proxy set to vxsure, open an `ftp://` URL and confirm the directory listing or file transfer succeeds.
2. If directory listings work but file downloads stall or fail (or vice versa), toggle **Passive mode** — this is the classic symptom of a firewall blocking the data channel in whichever mode is currently selected.
3. Confirm the client's Access restrictions entry actually grants proxy/FTP rights before troubleshooting anything in this section.
4. To confirm anonymous caching is active, fetch the same anonymous FTP file twice and check whether the second fetch is served from cache — and confirm Username for anonymous login is still set to `anonymous` if it unexpectedly isn't.
