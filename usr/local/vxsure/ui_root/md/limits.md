# Speed Limits (Product Knowledge Base)

## Overview

**Speed Limits** shares bandwidth fairly and stops any single user or profile from consuming too much capacity. It constrains download speed, upload speed, request counts, and total transfer volume, scoped to whichever connections a given entry's **Profiles** field matches.

Unlike Access restrictions (first-match-wins) or System configuration's Compression and buffering policies (also first-match-wins), **Speed Limits is cumulative**: every enabled entry whose Profiles condition is satisfied applies to the connection, not just the first one. When several entries match the same connection, their effects combine — see the step-by-step section for exactly how each kind of limit combines.

## How Speed Limits decides — step by step

1. The section-wide **Enabled** switch gates everything: off, no caps or rates are enforced anywhere, regardless of what entries exist.
2. For each connection and each request, every enabled entry whose **Profiles** condition matches (present, or absent when written with `!`; blank matches everything) is evaluated — there is no "first match and stop" here.
3. **Request limit**: each matching entry counts requests toward its own limit since the last counter reset (roughly every 10 seconds). The moment any one matching entry's request count exceeds its **Request limit**, the connection is blocked with HTTP 429 and that entry's **Template** block page (or the default block page if Template is blank).
4. **Download / Upload transfer limit**: each matching entry counts bytes transferred since the last reset. Once any matching entry's remaining allowance for a direction reaches zero, further transfer in that direction on connections matching that entry is blocked. When several entries match, the tightest (soonest-to-exhaust) cap among them governs.
5. **Download rate**: each matching entry with a non-zero rate throttles downloads for the connection. When several entries match with different non-zero rates, the **lowest** rate wins — the connection is throttled to the most restrictive of its matching entries.
6. **Adjust Transfer Limits** flags on a matching entry change how its own limits are tracked:
   - **Limit cache transfers** — this entry's limits also count content served from cache, not just fresh downloads.
   - **Per-request limit** — this entry's transfer limit is enforced per individual request rather than accumulated across the life of the connection, so each request gets its own full allowance.
   - **Group limit** — this entry's transfer allowance (particularly its rate) is shared across *all* connections currently matching it, rather than each connection getting its own separate allowance.
7. After a connection completes, byte and request counters for every entry that matched it are incremented (unless **Per-request limit** or a cache exclusion applies to that entry); all counters clear together on the periodic reset.

::: warn
**Action does nothing.** Each entry has an **Action** field (Allow / Deny) in the Web UI, and it is saved with your configuration, but it has no effect on enforcement. Speed Limits only ever blocks a connection because a numeric cap (Request limit, or a transfer limit reaching zero) was exceeded — never because of this field. Do not rely on Action to permit or exempt a connection; use **Profiles** to control which entries a connection matches instead.
:::

## What it does and does not do

Does:

- Applies download/upload byte caps, request-count caps, and download-rate throttling to any connection matching an entry's Profiles.
- Combines every matching entry's effects on a connection (cumulative), taking the tightest byte cap and the lowest non-zero rate among matches.
- Can share a single rate or byte allowance across a whole group of matching connections via **Group limit**, or apply per single request via **Per-request limit**.

Does not:

- Does not stop evaluating after the first matching entry — unlike Access restrictions or System configuration policy entries.
- Does not use the **Action** field for anything at request time.
- Does not itself decide which connections carry which Access Profiles — that comes from Access restrictions, Access Profiles, and similar upstream sections.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — turns the whole Speed Limits subsystem on or off. Off means no entry, however configured, enforces anything.

### Entry fields (Set limits)

- **Enabled (`enabled`)** — disabled entries are skipped entirely; they neither count nor enforce anything.
- **Comment (`comment`)** — administrator note; not used as the block reason shown to users.
- **Profiles (`profiles`)** — limits this entry to connections carrying (or, with `!`, not carrying) the listed Access Profiles. Blank matches every connection. Typical Profile names used here (offered as suggestions in the built-in catalog) are `RESTRICTED DOWNLOAD TRANSFER RATES` and `RESTRICTED UPLOAD TRANSFER RATES`.
- **Action (`action`)** — Allow or Deny; stored in configuration but not evaluated at enforcement time. See the warning above.
- **Template (`templ`)** — block page shown when this entry's **Request limit** is exceeded. Blank uses the default `blocked` template. Download/upload transfer overruns always use the default block page regardless of this field.
- **Download transfer limit (`maxdownloadbytes`)** — maximum download bytes counted against this entry since the last counter reset (roughly 10 seconds). `0` means this entry imposes no download cap.
- **Upload transfer limit (`maxuploadbytes`)** — maximum upload bytes counted against this entry since the last counter reset. `0` means this entry imposes no upload cap.
- **Request limit (`maxrequests`)** — maximum requests counted against this entry since the last counter reset. `0` means unlimited. Exceeding it returns HTTP 429.
- **Download rate (`downloadrate`)** — throttle in bytes per second for connections matching this entry. `0` means this entry imposes no rate limit. When multiple entries match, the lowest non-zero rate applies.
- **Adjust Transfer Limits (`flags`)** — one or more of **Limit cache transfers**, **Per-request limit**, **Group limit**. See step 6 above.

## Examples

### 1 — Guest download cap and throttle

- **Configuration:** Profiles `Guest`; Download transfer limit `50M`; Download rate `512000` (bytes/sec).
- **Result:** connections carrying the `Guest` Access Profile are throttled to roughly 500 KB/s and stop receiving further data once 50 MB has been transferred within the current counter window. Connections without the `Guest` profile are unaffected by this entry.

### 2 — Request flood cap

- **Configuration:** Request limit `100`; Template `too-many-requests`.
- **Result:** once a matching connection has made 100 counted requests within the reset window, its next request receives HTTP 429 and the `too-many-requests` block page.

### 3 — Per-request cap instead of a shared window

- **Configuration:** Download transfer limit `5M`; Adjust Transfer Limits: **Per-request limit**.
- **Result:** each individual request on a matching connection may transfer up to 5 MB. Because **Per-request limit** is set, this allowance is not accumulated across the connection's lifetime — every request effectively gets its own fresh 5 MB, rather than the connection sharing one 5 MB budget across all its requests.

### 4 — Two matching entries tighten together

- **Configuration:** Entry A — Profiles `Guest`, Download rate `1M`/sec. Entry B — Profiles `Guest`, Download rate `256K`/sec.
- **Result:** both entries match the same connection. The lower of the two rates, 256 KB/sec, is what actually applies. If both entries also set byte caps, the tighter (soonest-exhausted) remaining allowance governs.

## How to verify

1. Assign a test Access Profile to a client and reproduce either a large download or a burst of requests against it.
2. Reproduce the scenario and check **Reports → Detailed logs** for the blocked transfer or request — it should show a limits-related reason such as a request-limit block or a transfer-limit block.
3. To confirm counter-reset behavior, wait roughly 10 seconds after hitting a cap and retry — a fresh counter window should allow traffic again (subject to the cap re-applying once exceeded again).
4. If a Speed Limits entry doesn't seem to have any effect at all, check the section-wide **Enabled** switch first, then confirm the entry's **Profiles** field actually matches the connection you're testing — remember **Action** has no bearing on whether the entry is active.
