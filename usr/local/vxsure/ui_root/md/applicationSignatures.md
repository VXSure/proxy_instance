# Application Signatures (Product Knowledge Base)

## Overview

**Application Signatures** identifies which client application is actually generating a request — for example Skype, BitTorrent, or a specific webmail provider — by testing the request against a list of match conditions (method, protocol, host, MIME type, headers, and similar) and attaching Application Signature values to the connection when an entry's conditions are met. Other sections — Access Profiles, Request Profiles, Refresh, and similar — then match on those same signature values with an exact string comparison, the same mechanism used for Access Profiles.

## How Application Signatures decides — step by step

1. At the start of processing each request, any signatures left over from a prior pass are cleared, and a small set of built-in signatures may be added automatically: `IPV4 Host`, `IPV6 Host`, and `Cross Site Request`, depending on the request.
2. The **Application Signatures List** is then walked top to bottom. **This list is cumulative, not first-match**: every enabled entry whose conditions pass gets to add or remove signatures — there is no "stop at the first match" behavior here.
3. **Each entry's conditions, and what each one tests:**
   - **Application signatures** — a prerequisite: the signature(s) named here must already be present (or, with `!`, absent) on the connection *before* this entry's other conditions are even checked. Because the list is processed top to bottom and each entry's additions are visible immediately, an entry lower in the list can require a signature that only an earlier entry added. Blank skips this check.
   - **Method** — the request's HTTP method must be one of the selected values, compared exactly (case-sensitive). Leaving nothing selected means any method is accepted; if the field has selections but the request has no discoverable method, the entry is skipped.
   - **Protocol** — the request's protocol (`HTTP`, `HTTPS`, `FTP`) must be one of the selected values. Same all-or-skip behavior as Method.
   - **Mime type** — a regular expression tested against the request's Content-Type header. Blank skips this check; if the expression is set but the request carries no discernible protocol, the entry is skipped.
   - **Port range list** — the request's destination port must fall within the listed port(s) or range(s). Blank skips this check.
   - **Minimum Post Data Size** and **Maximum Post Data Size** — optional gates on the request's Content-Length, active only when explicitly turned on for that field. Read their descriptions carefully below: their runtime behavior is the reverse of what the field names suggest.
   - **File**, **Registered Domain**, **Host Name**, **Referer Domain Name**, **Referer Host Name**, **Referer**, **User Agent**, **X-Forwarded-For**, **Request header pattern** — each is a regular expression tested against the corresponding part of the request. Blank skips the corresponding check; where the underlying value is absent from the request (for example, no Referer header when a Referer-based field is set), the entry is skipped.
4. **When every condition on an entry passes**, its **Added application signatures** and **category** values are added to the connection's signatures, and then its **Removed application signatures** values are removed.
5. **Signatures added by an earlier entry are visible to later entries in the same pass**, through the **Application signatures** prerequisite condition (step 3, first bullet) — this is what lets you layer a narrower, custom entry on top of a broader vendor-supplied one.
6. The final, fully assembled set of Application Signatures becomes the connection's recognized request types and is what gets logged for that connection.

::: note
If your subscription has expired, Application Signatures processing is skipped entirely for the connection — no built-in signatures are added, and the Application Signatures List is not evaluated.
:::

## What it does and does not do

Does:

- Attaches Application Signature values to a connection based on method, protocol, host, MIME type, header, and similar conditions, so downstream sections can match on the actual client application rather than guessing from the URL alone.
- Evaluates every enabled, matching entry in the list on every pass — cumulative, not first-match — so a general vendor entry and a specific custom entry can both contribute to the same connection.
- Lets a later entry in the list build on signatures a prior entry already added, via the **Application signatures** prerequisite condition.
- Also assigns **category** values (using the same signature mechanism) that other sections can match on for reporting or policy without needing a dedicated category-matching entry.

Does not:

- Does not itself decide whether the connection is allowed — Access Profiles and other policy sections make that decision, using the signatures this section produces.
- Does not evaluate **URL commands** — that field is stored in configuration but has no effect on matching; leave it blank.
- Does not apply the entries in the **Application Categories List** to live traffic by themselves — that list only defines names for use in the **category** field on Application Signatures List entries; defining a category name here does nothing until a signature entry actually references it.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — stored in configuration, but at request time only each entry's own **Enabled** field is actually checked. Toggling this global switch does not, by itself, turn entry evaluation on or off — an individually enabled entry keeps running regardless of this setting.

### Application Signatures List (entry fields)

- **Enabled (`enabled`)** — when off, this entry is skipped in the top-to-bottom pass and adds or removes nothing.
- **Comment (`comment`)** — administrator note; not read by the matching engine.
- **Application signatures (`app_signatures`)** — prerequisite condition on signatures already present (or, with `!`, absent). Blank ignores this check. See step 3.
- **Method (`method`)** — one or more HTTP methods the request must match.
- **Protocol (`protocol`)** — one or more protocols (`HTTP`, `HTTPS`, `FTP`) the request must match.
- **Mime type (`mime`)** — regular expression against the request Content-Type.
- **Port range list (`portrange`)** — destination port or port range the request must fall within.
- **URL commands** — loaded from configuration but never evaluated at request time. Leave blank.
- **Minimum Post Data Size (`postdata_min_length`)** — optional; when active, the entry is skipped when the request's Content-Length is *greater than* this value. Despite the name suggesting a floor to require, it actually behaves as a ceiling to allow. Only applies when a Content-Length header is present.
- **Maximum Post Data Size (`postdata_max_length`)** — optional; when active, the entry is skipped when the request's Content-Length is *less than* this value. Despite the name suggesting a ceiling to enforce, it actually behaves as a floor to require. Only applies when a Content-Length header is present.
- **File (`file`)** — regular expression against the URL path.
- **Registered Domain (`registered_domain`)** — regular expression against the request host's registered domain.
- **Host Name (`hostname`)** — regular expression against the request's fully-qualified hostname.
- **Referer Domain Name (`referer_domain`)** — regular expression against the referrer's registered domain.
- **Referer Host Name (`referer_host`)** — regular expression against the referrer's fully-qualified hostname.
- **Referer (`referer`)** — regular expression against the full Referer header.
- **User Agent (`user_agent`)** — regular expression against the User-Agent header.
- **X-Forwarded-For (`xforwardedfor`)** — regular expression against the X-Forwarded-For header.
- **Request header pattern (`requestheader`)** — regular expression against the raw request headers.
- **Added application signatures (`add_app_signatures`)** — signature values added to the connection when every condition above passes.
- **Removed application signatures (`remove_app_signatures`)** — signature values removed from the connection (after additions) when every condition above passes.
- **category (`group`)** — category values added to the connection's signatures on match, using the same mechanism as Added application signatures.

### Application Categories List (entry fields)

- **Enabled (`enabled`)** — when off, this category definition is not loaded into the in-memory category list on the next configuration reload. Neither On nor Off causes any category to be applied to live traffic by itself — see "Does not," above.
- **Comment (`comment`)** — administrator note; not used in matching.
- **Add Application Category (`add_app_category`)** — defines a category name for use elsewhere (autocomplete and configuration export). Does not apply to any connection until an Application Signatures List entry's **category** field references the same name.

## Examples

### 1 — Mark webmail traffic from a vendor-supplied entry

- **Configuration:** an entry matches on Host Name and User Agent for a known webmail provider and sets Added application signatures to `Webmail`.
- **Result:** any policy entry elsewhere (Access Profiles, Request Profiles, and similar) matching Application Signature `Webmail` now applies to this traffic.

### 2 — A custom entry layered on top of a vendor entry

- **Configuration:** a custom entry with Application signatures prerequisite `Webmail` and Host Name `mail\.partner\.com`, Added application signatures `Partner-Webmail`.
- **Result:** only webmail traffic to the partner's mail host also receives the `Partner-Webmail` signature; generic webmail traffic elsewhere keeps only `Webmail`.

### 3 — A category value for reporting

- **Configuration:** an entry's **category** field is set to `SocialMedia` for social-media host matches.
- **Result:** policy entries and log reports can match the category value `SocialMedia` directly, without needing a separate signature entry for reporting purposes.

## How to verify

1. Check the Web UI's module status or statistics view for the current signature database load or download state.
2. Reproduce a request from a client whose traffic should match, then check **Reports → Detailed logs** for the Application Signatures recorded against that connection.
3. Where available, enable **Trace Entry** on the entry you expect to match, and confirm the signature appears in the native profile log for that connection.
