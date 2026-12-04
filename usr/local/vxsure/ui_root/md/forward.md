# Proxy Chain (Product Knowledge Base)

## Overview

**Proxy chain** sends matching traffic through one or more upstream proxies instead of connecting directly to origin servers — an HTTP proxy, a SOCKS4/SOCKS5 proxy, or an upstream reached via HTTP CONNECT. It is infrastructure routing, not a security control: it decides *where a request goes next* on its way out, not whether it is allowed.

Two selection mechanisms exist for choosing among multiple candidate upstreams: **CARP** (Cache Array Routing Protocol — a deterministic hash so the same URL consistently picks the same peer, useful for spreading cache ownership across an array of proxies) and **ICP** (Internet Cache Protocol — priorities driven by live hit/miss queries to peer proxies). Only one is in effect at a time, controlled by the global **Enable CARP** switch.

## How it works — step by step

1. If the section is disabled globally, or the connection has Access restrictions' **Bypass → Forward** applied to it, vxsure sends the request direct and none of the following runs.
2. vxsure walks the **Forwarding proxies** entries top to bottom. Every enabled entry whose Profiles and **Applies to** protocol flags match the connection is added to a candidate list — except:
   - An entry whose **Proxy** field is blank still counts as a match, but instead of being added as a candidate it **stops the walk immediately** — no entry below it is considered, and nothing is forwarded for this connection (it goes direct). Use this deliberately to create a "go direct" cutoff below more specific upstream entries.
   - An entry whose **Proxy** equals this instance's own hostname, or the **Proxy hostname** value from System configuration, is skipped outright (never added as a candidate) — this prevents a shared configuration from accidentally routing a proxy to itself.
3. HTTP CONNECT requests skip step 4 (CARP/ICP selection) entirely — proxy chaining for CONNECT uses the plain candidate list without hash or priority scoring.
4. For non-CONNECT requests with more than one candidate, vxsure picks exactly one:
   - **If Enable CARP is on:** every candidate gets a score from a deterministic hash combining the request's URL and that candidate's hostname. vxsure also computes what its own score would be for that same URL, using its own hostname. If its own score is the highest, the request is **not forwarded at all** — vxsure resolves it directly, as though it were itself the winning array member. Otherwise, the candidate with the highest score is selected. When a request is forwarded to a peer selected this way, vxsure also marks the connection so the response is **not cached locally** — the idea is that the CARP-selected peer is the one logical owner of that object's cache entry, so it isn't duplicated across the array.
   - **If Enable CARP is off:** each candidate's priority comes from its own **ICP peer type**: `NONE` gets a fixed priority with no UDP query; `PARENT` and `SIBLING` query the peer over ICP and set the priority from the hit/miss response (a `SIBLING` peer is only actually used on an ICP hit; a `PARENT` peer is still used even on a miss). Ties are broken at random.
5. The request is sent through the selected peer, using its **Type** (HTTP, SOCKS4, SOCKS5, or CONNECT tunnel) and **User name**/**Password**/**Domain** if the peer requires authentication. If no candidate survives selection, the request goes direct.

::: warn
**A blank Proxy field on a matching entry is a stop signal, not a skip signal.** It halts candidate collection at that point in the list — any entry below it, even a perfectly valid one, is never reached for that connection. Place a deliberate "go direct from here down" entry carefully, and keep more specific upstream entries above it.
:::

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — master switch for the whole section. Off: no forwarding, and Forwarding proxies entries are never consulted.
- **Enable CARP (`carp`)** — turns on CARP-based peer selection for non-CONNECT requests with multiple candidates. Off: ICP priorities (or fixed priority 1 for entries with ICP peer type NONE) decide instead.
- **CARP hash size (`carphashsize`)** — an upper bound the combined CARP hash is reduced against. `0` uses the full hash range (matches the behavior of other CARP-compatible proxies when every peer in the array also uses `0`). A non-zero value increases the chance that different URLs land on the same peer (more cache overlap across peers); every peer in the array must be configured with the same non-zero value for consistent results.

### Forwarding proxies entry fields

- **Enabled (`enabled`)** — disabled entries are skipped during candidate collection.
- **Comment (`comment`)** — administrator note.
- **Profiles (`profiles`)** — limits this entry to connections that already carry one of the listed Access Profiles. A profile prefixed with `!` applies the entry when that profile is absent instead. Blank matches every connection.
- **Proxy (`proxy`)** — hostname or IP of the upstream. Blank on a matching entry stops candidate collection without forwarding (see above). An entry whose Proxy matches this instance's own hostname, or System configuration's Proxy hostname, is skipped.
- **User name (`username`)** / **Password (`password`)** / **Domain (`domain`)** — credentials sent to the upstream proxy when it requires authentication (Domain is for NTLM authentication specifically).
- **Port (`port`)** — TCP port on the upstream. `0` defaults to `443` when Type is CONNECT, or `3128` for every other Type.
- **ICP peer type (`icptype`)** — this peer's relationship for ICP-based selection when Enable CARP is off: **NONE** (fixed priority, no ICP query), **PARENT** (forwarded even on an ICP miss), or **SIBLING** (forwarded only on an ICP hit).
- **ICP port (`icpport`)** — UDP port used for ICP queries to this peer.
- **Type (`type`)** — upstream protocol: **HTTP** (standard proxy forwarding, the only type eligible for ICP), **SOCKS4**, **SOCKS5**, or **CONNECT** (tunnel-style).
- **Applies to (`which`)** — which protocols this entry covers: **HTTP**, **FTP**, **CONNECT**. The entry is skipped for a connection whose protocol matches none of the selected flags.

## Examples

### All HTTP and CONNECT traffic through one upstream

- **Configuration:** section Enabled; one Forwarding proxies entry — Proxy `upstream.example.com`, Port `3128`, Type HTTP, Applies to HTTP + CONNECT.
- **Result:** matching HTTP and CONNECT traffic is sent through that upstream. A connection with Access restrictions' Bypass → Forward applied instead goes direct, bypassing this entry entirely.

### A profile-specific upstream with a direct fallback below it

- **Configuration:** entry 1 — Profiles `USE PARENT PROXY`, Proxy `parent.internal`, Port `8080`; entry 2 — Profiles blank, Proxy blank.
- **Result:** connections carrying the `USE PARENT PROXY` profile match entry 1 and forward to `parent.internal:8080`. Every other connection matches entry 2, whose blank Proxy stops collection right there — those connections go direct.

### CARP spreading load across two peers

- **Configuration:** Enable CARP on; two Forwarding proxies entries with different Proxy hosts, both matching the same profiles and protocols.
- **Result:** for each URL, vxsure computes a CARP score for both peers (and for itself). The highest-scoring peer is used; if vxsure's own score for that URL happens to be the highest, the request is handled locally instead of being forwarded to either peer.

## How to verify

1. From a client behind vxsure, generate a request that should match your Forwarding proxies entry and confirm the configured upstream actually receives it — check the upstream's own access logs, or watch the connection from the appliance side.
2. Confirm Access restrictions isn't applying **Bypass → Forward** to your test client, which would send it direct regardless of what's configured here.
3. If a request that should be forwarded is instead going direct, check for a blank-Proxy entry positioned above the one you expected to match — it stops collection silently.
4. For a CARP setup, confirm consistent peer selection for the same URL across repeated requests, and confirm every peer in the array is configured with the same CARP hash size.
