# Request Types (Product Knowledge Base)

## Overview

**Request Types** labels each request with values describing how the client is talking to the destination — based on the method, protocol, host, URL path, headers, and upload content of the request itself. It does not block anything on its own; it only adds or removes labels for other sections (most importantly Access Profiles, but also cache and redirect handling) to match on.

Request Types only ever inspects the **request** side of a connection — what the browser or client sent. It has no visibility into what the destination server actually sends back; that is the job of the Response Types section. This matters for a security administrator because it draws a firm line between what these two sections can and cannot answer: Request Types can tell you what destination and what kind of activity a client is attempting, but it cannot tell you what was actually delivered, and it should not be relied on to determine that.

Request Types also supports a second, more specific pattern that a flat site-category allow/deny cannot express: a Request Types entry can inspect the URL path of a connection that has *already* been tagged by an earlier Request Types entry, and apply a more specific label only when a particular activity is detected within that already-tagged destination — for example, distinguishing "browsing and searching a video site" from "actually playing a video on it," by checking whether the URL path contains the internal call the site's player fires only on playback. Access Profiles can then allow the broad label while denying the narrower one, or the reverse.

## How it works — step by step

1. **Application Signatures** run first when this section is enabled and the request has a host. This built-in matching can add labels before either of the two configurable entry lists below are even reached.
2. **Domains and Urls** entries are then tested, top to bottom. Each entry is a plain substring match — not a regular expression — against the request's host, top-level domain, URL path, and (depending on the entry's **Match** setting) the referrer's host and path. Every entry whose needle list is non-empty and whose needle is found adds or removes the labels it specifies. An entry with an empty needle list, or with neither an Added nor a Removed Request Types value set, is skipped outright — it can never match anything.
3. If a Domains and Urls entry that matches has **Bypass DNSBL and Categorization** turned on, vxsure skips DNS Blacklist checking and website categorization for this connection. If more than one matching entry sets this differently, the last matching entry's setting is the one that takes effect.
4. **Request Types** entries are then tested, top to bottom, against the combined set of labels already on the connection (from Application Signatures and from any Domains and Urls entry that already matched) plus each entry's own detailed criteria. Every one of an entry's non-blank criteria must fit the connection for that entry to match — method, protocol, content type, destination port, request-body size, URL path, hostname, referrer, User-Agent, X-Forwarded-For, and the raw request headers.
5. **Every matching entry is applied — there is no first-match stop.** If two entries both act on the same label, whichever runs later wins: an entry lower in the list can remove a label an entry above it just added.
6. For the **Hostname** field, if the regular expression does not match the full host and the entry has **Smart TLD** turned on, vxsure retries the same expression against the host with its public suffix (top-level domain) removed — this lets one entry match a domain across all its country-code variants without listing them individually.
7. For the request-body-size fields, be aware of the actual comparison: the field labeled **Minimum Post Data Size** is really an upper bound the entry allows before it is skipped — a non-zero Minimum means the entry is skipped once the body is larger than that value, so the entry can only match when the body is at or below the stated minimum. Symmetrically, **Maximum Post Data Size** is really a lower bound — a non-zero Maximum means the entry is skipped when the body is smaller than that value, so the entry only matches at or above the stated maximum. Given how easy this is to get backwards, prefer Method, Content type, and File matching for production rules and treat the size fields as a secondary refinement rather than the primary control.
8. Once all entries in both lists have been walked, the connection's final Request Types labels are what Access Profiles (and any other section that reads Request Types) will see for the rest of that request's evaluation.

## What it does and does not do

Does:

- Labels a connection based on the request it sent — method, protocol, host, path, headers, and detected upload content type.
- Supports specific-activity sub-tagging within an already-tagged destination, by chaining a second entry that inspects the URL path for a particular action.
- Lets every matching entry, in both Domains and Urls and Request Types, add or remove labels — later entries can override earlier ones on the same label.
- Can suppress DNS Blacklist checking and categorization for a matched connection, via a Domains and Urls entry.

Does not:

- Does not inspect the response — it cannot tell you the actual Content-Type, file type, or size of what the destination returns. That is Response Types.
- Does not block or allow anything by itself — labeling only. Access Profiles (or another section reading these labels) makes the actual decision.
- Does not evaluate any entry at all if the connection has no host to test against.

## Schema Fields

### Global field

- **Enabled** (`req_policy`) — master switch for the whole section. Off: no labels are added or removed here at all, and neither entry list is evaluated.

### Domains and Urls entry

- **Enabled** (`enabled`), **Comment** (`comment`) — standard entry controls; a disabled entry, or one with an empty needle list, or with neither Added nor Removed Request Types set, is skipped.
- **Domains and URLs** (`hosts`) — a list of needles (separated by comma, space, tab, newline, or semicolon) searched as plain substrings against the request's host/top-level-domain plus path. Not a regular expression and not a wildcard — do not include a scheme prefix or a `*`.
- **Match** (`where`) — Host, Referer, or Both: which string the needles are searched against.
- **Added / Removed Request Types** (`add_req_types` / `remove_req_types`) — labels applied when a needle matches.
- **Bypass DNSBL and Categorization** (`dnsbl_check`) — when on for the last entry that matched, DNS Blacklist checking and categorization are skipped for this connection.

### Request Types entry

- **Enabled** (`enabled`), **Comment** (`comment`), **Trace Entry** (`profile_tracing`) — standard entry controls; Trace Entry logs each label this entry adds or removes.
- **Request Types** (`req_types`) — restricts this entry to connections already carrying a matching label (from Application Signatures, an earlier Domains and Urls match, or an earlier Request Types entry). Supports `!` negation; blank ignores this gate.
- **Method** (`method`) — an exact match (not a regular expression) against the HTTP method; multiple selected methods are OR'd together. Blank ignores method.
- **Protocol** (`protocol`) — an exact match against the request protocol (for example http, https, ftp); multiple selected values are OR'd together. Blank ignores protocol.
- **Content type** (`content_types`) — a regular expression (commas act as alternation) against the request's Content-Type and any already-detected upload content types. If set but nothing exists to test, the entry is skipped.
- **Port range list** (`portrange`) — a comma list of ports and/or hyphenated ranges against the destination port. Not CIDR. Blank ignores port.
- **Minimum / Maximum Post Data Size** (`postdata_min_length` / `postdata_max_length`) — see the step-by-step note above on how these two fields actually compare; `0` disables each test.
- **File** (`file`) — a regular expression (commas act as alternation) against the URL path. If set but there is no path, the entry is skipped.
- **Host Name** (`hostname`) — a regular expression against the request host; see the Smart TLD note above for the retry behavior. If the connection has no host at all, the whole section does not run.
- **Smart TLD** (`smart_tld`) — when on, and Host Name is set but did not match the full host, retries the same expression against the host with its top-level domain stripped.
- **Referer** (`referer`) — a regular expression against the Referer header. If set and the header is absent, the entry is skipped.
- **User Agent** (`user_agent`) — a regular expression against the User-Agent header. If set and the header is absent, the entry is skipped.
- **X-Forwarded-For** (`xforwardedfor`) — a regular expression against the X-Forwarded-For header. If set and the header is absent, the entry is skipped.
- **Request header pattern** (`requestheader`) — a regular expression against the raw request headers. If set and raw headers are unavailable, the entry is skipped.
- **Added / Removed Request Types** (`add_req_types` / `remove_req_types`) — labels applied when this entry matches; Removed runs after Added on the same entry.

## Examples

### Distinguishing browsing from playback on a video destination

- **Domains and Urls entry:** needle matching the video site's domain, Match Host, Added Request Types set to a broad label such as `Video Site`.
- **Request Types entry, below it:** Request Types (prerequisite) set to `Video Site`, File set to a pattern matching the internal path the site's player calls only during actual playback, Added Request Types set to a narrower label such as `Video Site Playback`.

For example: any request to the video site picks up `Video Site` from the first entry. Only requests whose URL path also matches the player-call pattern additionally pick up `Video Site Playback`. An Access Profiles entry can then allow `Video Site` while denying `Video Site Playback`, letting staff browse and search the site while blocking video playback specifically — a distinction a plain category block on the whole site cannot make.

### Tagging uploads for closer inspection

- **Request Types entry:** Method `POST`, Content type matching multipart form data, Added Request Types `upload`.

For example: any multipart POST picks up the `upload` label, which a DLP or antivirus policy elsewhere can match on to scan the upload before it leaves the network — without this section needing to know anything about what is actually inside the upload.

### Skipping categorization for a trusted partner domain

- **Domains and Urls entry:** needle for the partner's domain, Match Host, Bypass DNSBL and Categorization on, Added Request Types `trusted-partner`.

For example: traffic to that specific partner domain is labeled and skips DNS Blacklist and categorization lookups, while every other destination continues to be checked normally.

## How to verify

1. Turn on **Trace Entry** on the Request Types entry you expect to match, then reproduce the request; native logs should show the label being added or removed.
2. Check **Reports → Detailed logs** for the Request Types recorded against that request to confirm which labels actually landed, in case an earlier or later entry altered what you expected.
3. If an entry using Minimum or Maximum Post Data Size behaves unexpectedly, re-check which direction each field actually filters — see the step-by-step note above — before assuming the entry itself is broken.
4. To confirm a "browse vs. specific activity" pair of entries is working as intended, test both a plain destination request and one that matches the specific-activity pattern, and confirm only the second picks up the narrower label.
