# Prefetching (Product Knowledge Base)

## Overview

**Prefetching** improves page load time by fetching linked content — stylesheets, scripts, images, and similar linked resources — into cache early, while the main HTML page is still being delivered to the client. When the browser later requests those linked resources itself, they can already be sitting in cache, ready to serve instantly. Prefetching depends on Caching being enabled to have any real benefit — a prefetched object that can't be cached provides no speed-up on the next request.

Work happens on a background queue, separate from the connection serving the original page, so prefetching does not hold up delivery of the page itself.

## How it works — step by step

1. Prefetching only runs when the global **Enabled** switch is on; when off, no scanning of HTML responses for prefetchable links happens at all.
2. As an HTML response is being delivered to a client, vxsure scans it against the enabled **Prefetch** entries, top to bottom, for each element it encounters.
3. For a given element, an entry only applies if all of the following match:
   - **Profiles** — the connection must carry a listed Access Profile (or, with a `!`-prefixed value, must lack it). Blank matches every connection.
   - **Tag name** — the HTML element name, matched case-insensitively (for example, `a`, `img`, `link`). A blank Tag name skips the entry entirely — it can never match.
   - **Tag attribute** — the attribute on that element expected to hold a URL (for example, `href` or `src`). The element must actually carry this attribute for the entry to proceed.
   - **Attribute pattern** — a regular expression tested against the attribute's value. Blank accepts any non-empty value.
4. **The first entry that matches a given element wins** for that element — vxsure queues the URL and moves on; entries below it are not tested against that same element (though they're still available for other elements later in the same page).
5. A matched URL is queued for prefetch unless it is already cached (no benefit to re-fetching what's already there) or the queue is full.
6. Once queued and fetched, the resulting object is subject to the same **Maximum file size** and **Recursion level** limits from the matching entry, and to Caching's own size and freshness rules once it's stored.
7. **Duplicate suppression:** the same URL is never queued twice at the same time, and Caching's own **Prefetch window** setting additionally suppresses a second prefetch write for the same URL for a configured number of seconds after the first, even across separate scans.

### Capacity limits

- **Queue size** caps how many URLs can be waiting for prefetch at once; once full, additional matches are simply not queued (they are not retried automatically — the next scan of that page, or a later page linking the same resource, can queue it if there's room by then).
- **Host limit** caps how many prefetches can be queued per destination host name at once (`0` disables this particular cap), independent of the overall Queue size.

### Recursion — following links inside prefetched content

Prefetched HTML content is itself analyzed for further prefetchable links, and **Recursion level** limits how many levels deep this goes. A positive integer sets a hard limit on how many hops of "page links to page" prefetching will follow. **Setting Recursion level to `0` removes that limit — links are followed indefinitely** rather than being capped at zero levels, which is the opposite of what the number might suggest; use `0` deliberately, and only if you intend genuinely open-ended recursive prefetching.

::: note
The **Threads** field is present in the configuration but currently has no effect — the code path that would start dedicated prefetch worker threads is not active in this build. Do not rely on raising this value to increase prefetch throughput.
:::

::: note
Manual triggering via **Prefetch now**, and some related prefetch behavior, depends on prefetch support being compiled into your specific build. If a manual prefetch request appears to do nothing, confirm your build includes it.
:::

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — off: no HTML parsing for prefetchable links happens at all.
- **Threads (`threads`)** — configured worker count for prefetch queue processing. Currently has no effect — see the note above.
- **Queue size (`queuesize`)** — maximum URLs waiting in the prefetch queue at once. A full queue rejects new matches rather than replacing older ones.
- **Host limit (`hostlimit`)** — maximum simultaneously queued prefetches per destination host name. `0` disables this cap.

### Prefetch entry fields

- **Enabled (`enabled`)** — disabled entries are skipped. Enabled entries are tested top to bottom for each scanned element; the first match wins.
- **Comment (`comment`)** — administrator note; does not affect matching.
- **Profiles (`profiles`)** — limits this entry to connections carrying one of the listed Access Profiles; a `!`-prefixed value applies the entry when that profile is absent instead. Blank matches every connection.
- **Tag name (`tag`)** — the HTML element name to scan for, case-insensitive (for example, `a`, `img`, `link`). Left blank, this entry can never match.
- **Tag attribute (`attribute`)** — the attribute on the matched element expected to hold a URL (for example, `href` or `src`).
- **Attribute pattern (`pattern`)** — a regular expression tested against the attribute's value once Tag name and Tag attribute match. Blank accepts any non-empty value.
- **Maximum file size (`maxsize`)** — skip prefetching a matched URL if the response's declared Content-Length exceeds this size. `0` disables the cap.
- **Recursion level (`recursion`)** — how many levels of "prefetched page links to more prefetchable links" are followed. `0` means unlimited — see the note above.

## Examples

### Prefetching stylesheets and all script sources

- **Configuration:** entry 1 — Tag name `link`, Tag attribute `href`, Attribute pattern `\.css$`; entry 2 — Tag name `script`, Tag attribute `src`, Attribute pattern blank.
- **Result:** while an HTML page is delivered, stylesheet links ending in `.css` are queued via entry 1, and every script's `src` URL is queued via entry 2 — assuming, for any given element, that entry ends up being the first one to match it.

### Prefetching only for one group of users

- **Configuration:** a Prefetch entry with Profiles `STAFF`; an Access Profiles entry elsewhere adds `STAFF` for internal users only.
- **Result:** only connections carrying the `STAFF` profile trigger this entry's prefetch behavior. Other users' HTML pages are still parsed for links, but nothing is queued from this entry for them.

### Manually warming up a known page

- **Configuration:** in **Prefetch now**, enter `https://intranet.example.com/`.
- **Result:** For example: when the handler is available in your build, the URL is queued and fetched into cache immediately, so the next real visitor to that page is more likely to get a cache hit on first request.

## How to verify

1. Load an HTML page twice through a client behind vxsure — the second load should show cache hits for the resources your Prefetch entries are meant to cover, provided Caching itself allows those resources to be cached.
2. Use **Manage cached objects** (in Caching) to search for the prefetched URLs directly and confirm they're present.
3. If expected prefetches aren't happening, check Queue size and Host limit — a saturated queue silently drops new matches rather than queuing them late.
4. Confirm Caching is enabled and not excluding the relevant profiles — Prefetching queues fetches, but Caching decides whether the result is actually kept.
