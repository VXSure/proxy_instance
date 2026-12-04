# Response Types (Product Knowledge Base)

## Overview

**Response Types** labels each response with values describing what the destination server actually sent back — based on the response's Content-Type header, the file extension in the request URL, response size, whether it is chunked, and the raw response headers. Like Request Types, it does not block anything on its own; it only produces labels for other sections, most importantly Access Profiles, to match on.

This is the only section that can answer the question "is this response actually an executable, an archive, an image, and so on" — Request Types, which only ever sees the outbound request, cannot determine that, because the true nature of a response is only knowable once the destination has replied. A security administrator who wants to block downloads by actual file type — not by what the URL merely suggests — depends on Response Types to establish that label before Access Profiles or a scanner acts on it.

Because a response only exists once the destination has replied, Response Types entries are tested twice for the same connection where relevant: once as soon as the response headers arrive, and again if the response body is buffered and a more specific type can be detected from the buffered content that the headers alone did not reveal.

## How it works — step by step

1. Response Types entries are tested top to bottom, every time this pass runs (once at response-header time, and again if a buffered body pass runs). Every enabled entry whose non-blank criteria all fit the response is applied — there is no first-match stop, matching the same cumulative model as Request Types.
2. For each entry, the gates are: an existing-label prerequisite (**Response Types**), whether the response is chunked (**Transfer Encoding Chunk**), minimum and maximum content size, MIME type (**Content type**), URL/attachment file extension (**File Extension**), and a raw-header pattern (**Response header pattern**). Every non-blank gate on the entry must fit, or the entry is skipped for that pass.
3. The **Content type** gate is tried against the response's actual Content-Type header first; if that does not match, it is retried against a body-detected type (available once buffered content has been inspected). A response with neither available skips an entry that has this gate set.
4. The **File Extension** gate is tried against the request URL's path (with the query string removed) first; if that does not match, it is retried against the response's attachment filename (from a Content-Disposition header), when one is present.
5. The size gates are only meaningful when non-zero: a non-zero Minimum or Maximum skips the entry when either the buffered body size or the Content-Length header falls outside the stated range. Setting a size field to `0` disables that particular test.
6. Once an entry's gates all fit, its Added Response Types are applied, then its Removed Response Types are applied — the same add-then-remove ordering used in Request Types and Access Profiles.
7. Once Response Types has produced its final labels for a response, Access Profiles (or any other section reading Response Types) can act on them — including denying the response outright.
8. A Response Types-driven DENY in Access Profiles blocks the download by exactly the same mechanism as a request-side DENY — the same HTTP 451 block response — not a weaker or partial block. This holds even in a buffered-response configuration where the full response body may already have been pulled from the destination server before the client-side block is applied: the block still prevents the client from receiving the content, even though vxsure itself has already retrieved it from the origin.

## What it does and does not do

Does:

- Labels a response using its actual Content-Type, detected body type, file extension, size, chunking, and raw headers — the ground truth of what the destination sent.
- Runs again on a buffered body when one is available, so a type Content-Type alone did not reveal can still be caught.
- Lets every matching entry, in order, add or remove labels — a later entry can remove a label an earlier one added.
- Provides the labels a Response Types-based DENY in Access Profiles uses to block a download exactly as strongly as a request-side DENY, even after the body has already been fetched from the origin in a buffered configuration.

Does not:

- Does not inspect the outbound request on its own — Request Types owns that side of a connection.
- Does not block or allow anything itself — the label only becomes a decision once Access Profiles (or another consuming section) acts on it.
- Does not apply Content type or File Extension gates when nothing is available to test against — those entries are simply skipped, not treated as a match or a non-match on missing data.

## Schema Fields

### Global field

- **Enabled** (`res_policy`) — master switch for the section. Off: no Response Type labels are added or removed here.

### Response Types entry

- **Enabled** (`enabled`), **Comment** (`comment`), **Trace Entry** (`profile_tracing`) — standard entry controls; Trace Entry logs each label this entry adds or removes.
- **Response Types** (`res_types`) — restricts this entry to responses already carrying a matching label from an earlier entry. Supports `!` negation; blank ignores this gate.
- **Content type** (`mime`) — a regular expression (commas act as alternation) tried against the response Content-Type header, then against a body-detected type. If set and neither is available, the entry is skipped.
- **File Extension** (`file_extension`) — a regular expression (commas act as alternation) tried against the request URL path (query string removed), then against the attachment filename.
- **Transfer Encoding Chunk** (`transfer_encoding_chunk`) — YES (applies only to a chunked response), NO (applies only to a non-chunked response), or ANY (chunking does not matter).
- **Minimum / Maximum Content Size** (`content_min_length` / `content_max_length`) — in bytes; `0` disables the respective test.
- **Response header pattern** (`responseheader`) — a regular expression against the raw response headers. If set and raw headers are unavailable, the entry is skipped.
- **Added / Removed Response Types** (`add_res_types` / `remove_res_types`) — labels applied when this entry matches; Removed runs after Added on the same entry.

## Examples

### Labeling executable downloads by file extension

- **Configuration:** File Extension matching common executable and archive extensions, Added Response Types `Executable Download`.

For example: a request whose URL path or attachment filename ends in an executable or archive extension picks up `Executable Download`, regardless of what the Content-Type header claims — a scanning policy or Access Profiles entry can then require this label to trigger antivirus inspection or an outright block.

### Blocking a real executable Access Profiles could not have caught on the request alone

- **Response Types entry:** Content type matching `application/x-msdownload` (or similar), Added Response Types `Executable Download`.
- **Access Profiles Secondary Policies entry:** Response Types `Executable Download`, Action **DENY**.

For example: a URL with no telltale extension that nonetheless serves an executable body is caught once the response's real Content-Type is known — something Request Types could never have flagged from the request alone, since the request gave no indication of what would actually be returned.

### Tagging large downloads for a size-based policy

- **Configuration:** Content type `^image/`, Minimum Content Size set to roughly one megabyte, Added Response Types `Large Image`.

For example: an ordinary small image on a page is not tagged, but a multi-megabyte image download is — letting a bandwidth or storage policy elsewhere match specifically on unusually large image responses.

## How to verify

1. Turn on **Trace Entry** on the entry you expect to match, then fetch a matching URL; native logs should show the label being added or removed.
2. Check **Reports → Detailed logs** for the Response Types and download content type recorded against that request to confirm which labels actually landed.
3. Confirm that an entry using **Content type** or **Response header pattern** genuinely has no effect at request time — it should only take effect once a response actually exists — by testing it against a request that never completes.
4. To confirm a Response Types DENY blocks as strongly as a request-side DENY, trigger one against a large download and verify the client's transfer is cut off with the HTTP 451 block page, even though vxsure may have already retrieved some or all of the body from the origin in a buffered configuration.
