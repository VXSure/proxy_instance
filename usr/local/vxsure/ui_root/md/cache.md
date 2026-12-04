# Caching (Product Knowledge Base)

## Overview

**Caching** keeps a copy of HTTP responses in memory, keyed by URL, so a repeat request for the same object is served instantly instead of being re-fetched from the origin server — cutting bandwidth use and speeding up browsing for every user behind vxsure. When global **Enabled** is off, caching is skipped entirely: every request goes straight to the origin, and nothing is stored.

Three parts work together: global limits (memory ceiling, object size bounds, ICP settings used by Proxy chain's peer selection), **Refresh** entries (which decide, per connection, whether a new response is cacheable and how long it stays fresh), and **Store** entries plus **Manage cached objects** for inspecting and purging what's cached.

**Disk caching is currently disabled in this build.** Store entries can be defined, but every newly cached object is kept in memory only — the disk path, quota, and integrity-check settings on a Store entry have no effect on new writes regardless of what's configured. This section documents Store fields as they exist in the configuration for completeness, but administrators should not expect disk persistence from them today.

## How it works — step by step

### Refresh — first match wins, decides cacheability and freshness

1. When a response is cacheable in principle, vxsure walks the **Refresh** entries top to bottom.
2. Skip disabled entries.
3. For each enabled entry, its **Profiles** field is tested against the connection; a blank Profiles field matches every connection.
4. **The first entry that matches wins** — its **Cachable**, **Minimum age**, **Maximum age**, **Revalidate age**, and **Last-Modified time factor** values are applied, and vxsure stops checking further entries. No entry below it is consulted for this response.
5. If the winning entry's **Cachable** is off, the new object is marked invalid on arrival — it will not be served as a cache hit later, unless a size- or force-related override elsewhere causes it to be cached anyway.

### Freshness — how "still good" is decided on a later read

- **Minimum age** guards against serving an object that changed very recently and might still be in flux: if the origin's Last-Modified time is more recent than this many seconds ago, the object isn't treated as safe to serve without revalidating.
- **Maximum age** is a hard ceiling: no matter what freshness the origin itself promised (via its own caching headers), vxsure still expires the object after this many seconds since it was cached. `0` disables the ceiling.
- **Revalidate age** applies only when the origin gave no explicit freshness guidance at all (no `Expires`, no `max-age`): the object is considered fresh for this many seconds since it was cached, then must be revalidated.
- **Last-Modified time factor** is a last-resort heuristic, used only when the origin gave no freshness guidance but did supply a Last-Modified date: the longer ago the object was last modified relative to when it was fetched, the longer vxsure assumes it will likely stay fresh, scaled by this percentage — the common assumption that content unchanged for a long time is less likely to change again soon.

### Serving a cached object on a later request

1. If global caching is off, or the connection was explicitly flagged elsewhere to bypass the cache, no cache lookup happens at all.
2. If the stored object came from a response whose `Cache-Control` explicitly said `no-cache` or `no-store`, it's treated specially: with **Violate RFC** off, it is never served from cache — every request for it goes back to the origin. With Violate RFC on, it may be served from cache; a client request that itself demands revalidation can still force a fresh check.
3. Otherwise, normal freshness rules from the entry that matched at write time apply, and the object is served from memory if still fresh.

### Object size limits

- **Minimum file size:** once a write finishes, if the completed object is smaller than this, it's discarded rather than kept in cache. `0` disables the check.
- **Maximum file size:** if a response's declared or actual size exceeds this during writing, the object is discarded rather than cached — unless the matching Refresh entry has explicitly forced caching regardless of size. `0` disables the cap.

### Memory management

When total memory used for cached objects exceeds **Memory cache size**, a cleanup pass runs, evicting the least-recently-used, currently-unread entries first, with a target of freeing down to **Memory cache size** minus **Memory free extra**. **Clean interval** sets the minimum time between cleanup passes so cleanup doesn't run continuously under sustained pressure.

## Schema Fields

### Global fields

- **Enabled (`cache_policy`)** — master switch. Off: no cache lookup or write happens for any request.
- **Violate RFC (`violate_rfc`)** — off: an object whose response was marked `no-cache`/`no-store` is never served from cache. On: such objects may be served, relaxing strict RFC behavior in favor of performance.
- **Memory cache size (`maxmemsize`)** — soft cap on total bytes kept in memory for cached objects; exceeding it triggers cleanup. Accepts `K`/`M`/`G` suffixes.
- **Memory free extra (`memextra`)** — bytes to free below Memory cache size during cleanup; the cleanup target is Memory cache size minus this value.
- **Minimum file size (`minsize`)** — objects smaller than this after a completed write are discarded rather than cached.
- **Maximum file size (`maxsize`)** — objects larger than this are discarded rather than cached, unless a matching Refresh entry forces caching regardless of size. `0` disables the cap.
- **Prefetch window (`prefetchwindow`)** — seconds after a Prefetching-driven fetch during which a second prefetch write for the same URL is rejected, leaving the existing entry alone. After the window elapses, normal write rules resume.
- **ICP port (`icpport`)** — UDP port this appliance binds for ICP query/reply, used when Proxy chain is configured to select peers via ICP. `0` means ICP stays unbound.
- **ICP timeout (`icptimeout`)** — milliseconds to wait for an ICP reply from a peer during forward peer selection; a peer that doesn't respond in time is treated as down for that query.
- **Store balance method (`sbalancemethod`)** — algorithm that would choose among enabled Store entries when disk caching is active: **FILL SIZE** (the store holding the least data wins) or **FILL PERCENT** (the store least full by percentage of its own quota wins). Has no effect while disk caching remains disabled in this build.
- **journal size (`journalsize`)** — number of incremental change records accumulated per store before a full journal snapshot is written to disk. `0` uses a default of 128,000 records.
- **Clean interval (`cleaninterval`)** — minimum seconds between cache cleanup passes when over the memory limit. `0` uses a default of 30 seconds.

### Store entry fields (disk caching — currently inactive)

- **Enabled (`enabled`)** — off skips this entry during store selection.
- **Comment (`comment`)** — administrator note.
- **Profiles (`profiles`)** — limits this store to connections carrying one of the listed Access Profiles. Blank matches every connection.
- **Path (`path`)** — directory intended for this store's disk cache and journal. Blank skips the entry. Disk caching is currently disabled, so no new writes go here regardless.
- **Maximum disk size (`maxdisksize`)** — quota for the store. `0` is treated as unconfigured and is skipped in selection.
- **Disk free extra (`diskextra`)** — when a store is full, cleanup targets this much free space below its quota.
- **MD5 integrity check (`md5`)** — when disk caching is active, verifies each object's content hash on read and invalidates it on a mismatch, protecting against corruption or tampering on disk. Has no effect while disk caching remains disabled.

### Refresh entry fields

- **Enabled (`enabled`)** — disabled entries are skipped while walking the list top to bottom.
- **Comment (`comment`)** — administrator note.
- **Profiles (`profiles`)** — the first enabled entry whose Profiles match the connection wins; no entry below it is checked. Blank matches every connection.
- **Cachable (`cachable`)** — off: new objects matching this entry are marked invalid on arrival and not served from cache later, unless forced by a size override elsewhere. On: normal caching, expiry governed by the age fields below and the response's own headers.
- **Minimum age (`minage`)**, **Maximum age (`maxage`)**, **Revalidate age (`validate`)**, **Last-Modified time factor (`lmfactor`)** — see "Freshness" above.

## Examples

### An uncachable profile ahead of a general rule

- **Configuration:** Refresh entry 1 — Profiles `uncachable`, Cachable off; Refresh entry 2 — Profiles blank, Cachable on with normal age settings.
- **Result:** connections carrying the `uncachable` profile get new objects marked invalid on arrival — nothing from those connections is served as a cache hit. Every other connection falls through to entry 2's age settings.

### Violate RFC off — a no-store response is never replayed from cache

- **Configuration:** Violate RFC off; the origin server sent `Cache-Control: no-store` on a response that was nonetheless written to cache during the fetch.
- **Result:** on a second client request for the same URL, vxsure finds the entry flagged from that header, refuses to serve it, and re-fetches from the origin instead — a cache miss even though an entry technically exists.

### A Store entry configured, but writes stay memory-only

- **Configuration:** a Store entry Enabled with Path `/var/cache/vxsure` and a configured quota; global caching Enabled.
- **Result:** objects continue to be cached in memory only. The configured disk path and quota have no effect on new writes, because disk caching is currently disabled in this build.

### Purging matching entries with Manage cached objects

- **Configuration:** in Manage cached objects, a regular-expression pattern is entered along with "Delete matches."
- **Result:** every currently cached entry whose key matches the pattern is invalidated and removed — except an entry a client is actively reading at that moment, which is left alone rather than being pulled out from under it.

## How to verify

1. Request the same URL twice from a client behind vxsure; the second request should show a cache hit in the logging, provided a matching Refresh entry allows caching.
2. Use **Manage cached objects** to search for the URL and confirm it is present, its size, and whether it's held in memory.
3. Toggle **Violate RFC** and re-test against an origin response that sends `Cache-Control: no-store`, to see the behavior change directly.
4. If an object you expect to be cached never shows up as a hit, check the Refresh entries top to bottom for the first one matching that connection's profiles — a broader entry positioned above the one you intended can be winning instead, exactly as with any other first-match list in vxsure.
