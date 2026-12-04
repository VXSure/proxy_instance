# Cookie Filter (Product Knowledge Base)

## Overview

**Cookie filter** removes `Cookie` and `Set-Cookie` header fields that match your policy before they cross vxsure — stopping a browser from sending its cookies to a site, or stopping a site from setting new ones. It is a direct lever against session hijacking, persistent tracking, and undesired "stay signed in" behavior on sites you would rather users not remain authenticated to.

Two entry lists carry the actual configuration: **Allow list** and **Deny list**. The section's **Policy** setting decides which list is checked first, the same Allow/Deny relationship used in Header filter. Cookie filter is skipped entirely when the section is disabled, or when the matching Access entry's **Bypass** grants **Cookie filtering**. Whenever any cookie is dropped from a connection, vxsure also adds `Clear-Site-Data: "*"` to that connection, which asks the browser to clear its stored site data — a stronger cleanup than simply not forwarding the one cookie field.

## How Cookie Filter decides — step by step

1. If **Policy** is **Deny**, vxsure walks the **Allow list** first, then the **Deny list**.
2. If **Policy** is **Allow**, vxsure walks the **Deny list** first, then the **Allow list**.
3. Within each list, every enabled entry whose match fields fit the cookie is evaluated — this is **not** first-match-wins. The **last** matching entry in that list pass sets the outcome, so a broad entry near the top of a list can still be overridden by a narrower one placed below it.
4. Each `Cookie` header field is evaluated on its own; a field a matching Deny entry blocks is erased from the header before the request or response continues.
5. **Domain**, **Path**, and the expiry-range fields only apply when **Direction** is **IN** — that is, to `Set-Cookie` fields sent by a website to the browser, where vxsure can read the cookie's own `Expires` attribute. For **OUT** direction (the browser's own `Cookie` field sent to a website), only **Profiles** and **Direction** are tested; there is no per-cookie domain or expiry to inspect on an outbound `Cookie` field.

::: warn
**Order matters, but the winner is different from most other sections.** Because the *last* matching entry in a list pass wins (not the first), put your broadest catch-all near the **top** of the list and your specific exceptions **below** it — the opposite placement from Header filter or Access restrictions, where the first match wins.
:::

## Schema Fields

### Global fields

- **Enabled (`cookie_enable`)** — turns Cookie filter on or off. When off, `Cookie` and `Set-Cookie` fields pass through unmodified.
- **Policy (`policy`)** — the default action when no configured entry matches a cookie: **Allow** forwards it, **Deny** strips it. Also decides which list is walked first (see step 1–2 above).

### Entry fields (Allow list and Deny list share this template)

- **Enabled (`enabled`)** — disabled entries are skipped and never match.
- **Comment (`comment`)** — an operator note only; does not affect matching.
- **Profiles (`profiles`)** — limits the entry to connections that already carry one of these Access Profiles. Blank matches every connection; a plain Profile applies the entry when present; a Profile prefixed with `!` applies the entry when absent. With several Profiles listed, the first one that resolves — present or explicitly absent — decides. vxsure's built-in Profile catalog includes one named **Read Only**, meant for Deny entries: apply it to a connection and matching cookies are blocked, so the user cannot stay signed in to that site.
- **Expiry year range (`year`)**, **Expiry month range (`month`)**, **Expiry day range (`day`)**, **Expiry weekday range (`weekday`)**, **Expiry hour range (`hour`)**, **Expiry minute range (`minute`)** — inclusive bounds tested against the cookie's own `Expires` attribute, not the appliance's clock. Only meaningful for **Direction: IN**. For example: an hour range of 1–10 matches a cookie that expires sometime between 1 AM and 10 AM.
- **Domain (`domain`)** — a regular expression (pipe-separated alternatives are fine, for example `vxsure.com|google.com`) matched against the cookie's originating host. Only applies to **Direction: IN**.
- **Path (`path`)** — a regular expression matched against the cookie's `Path` attribute (for example `/`). Only applies to **Direction: IN**.
- **Direction (`direction`)** — **IN** matches `Set-Cookie` fields from the website to the browser (domain, path, and expiry filters apply); **OUT** matches `Cookie` fields from the browser to the website (only Profiles apply); **BOTH** matches either direction, with IN-side filters applying only when the field actually is a `Set-Cookie`.
- **Time match mode (`matchmode`)** — how the expiry-range fields combine. **ABSOLUTE** requires the expiry to fall within one continuous window running from the start fields through the end fields (for example: 9:00 Monday through 17:00 Friday). **ALL RANGES** requires the expiry to satisfy every configured range at once (weekday, hour, month, and so on must all match independently).

## Examples

### 1 — Deny by default, allow an intranet single-sign-on cookie

For example: an administrator wants cookies blocked everywhere except the internal identity provider, so staff still get single sign-on but no other site can set persistent cookies.

- **Configuration:** Policy **Deny**; Allow entry with Profiles `Staff`, Direction **OUT**, Domain `corp\.example\.com`.
- **Result:** staff connections keep their `Cookie` field for `corp.example.com`; every other outbound cookie on a matching request is stripped, and `Clear-Site-Data: "*"` is added whenever a cookie is dropped.

### 2 — Allow by default, block known ad-tracking domains

- **Configuration:** Policy **Allow**; Deny entry with Direction **OUT**, Domain `doubleclick\.net|ads\.example\.com`.
- **Result:** cookies destined for domains matching that pattern are removed from the outbound request; cookies for every other site pass through unchanged.

### 3 — IT staff bypass cookie filtering entirely

- **Configuration:** an Access restrictions Allow entry for the IT group grants **Bypass → Cookie filtering**.
- **Result:** IT connections skip Cookie filter entirely; every other user's connections still run against the Allow/Deny entries.

### 4 — Last-match-wins in practice

- **Configuration:** Policy **Deny**; Allow list, top to bottom: entry 1, Domain `.*` (permits everything); entry 2 below it, Profiles `Guest`, Direction **OUT**, no Domain restriction.
- **Result:** for Guest connections, entry 2 is the *last* Allow match and decides the outcome; for every other connection, entry 1 is the last (and only) Allow match. If a connection matches nothing in either list, Policy **Deny** blocks the cookie by default.

## How to verify

1. From a test client, browse a site that sets cookies and watch the browser's developer tools Network tab for the `Cookie` and `Set-Cookie` fields actually sent — capture real values before writing Domain or Path regular expressions.
2. Open **Reports → Detailed logs** for the request and look for the cookie filter's outcome against that connection.
3. Turn on **System configuration → Send Debugging Headers To** and inspect the `X-Cookie-Filter` response header on the connection — it reads `Dropped-Cookie-In` or `Dropped-Cookie-Out` followed by a count whenever cookies were stripped.
4. Confirm the appliance and browser agree on which direction is which: **OUT** is what the browser sends, **IN** is what the website sets — a Domain or Path filter that never seems to match is often pointed at the wrong Direction.
