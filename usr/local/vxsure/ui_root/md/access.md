# Access Restrictions (Product Knowledge Base)

## Overview

**Access restrictions** is the front door: it decides *whether* a client may connect to vxsure at all, and what rights (Web interface, Proxy requests, HTTP requests, Transparent proxying, CONNECT requests, Allow bypassing) it gets if so. It runs before content is inspected — Access Profiles, Categories, DLP, and every filter section only ever see a connection that Access restrictions has already let through.

Two lists carry the actual entries: **Allow list** and **Deny list**. **Default Access Policy** (global) picks which list is walked first:

- **Deny** (recommended): walk **Allow list** first (a match permits), then **Deny list** (a match there can override and re-block). Nothing matching either list → denied.
- **Allow**: walk **Deny list** first (a match blocks), then **Allow list** (a match there can override and re-permit). Nothing matching either list → allowed.

Each matching entry can also require credentials (**System authentication**) or Kerberos/SSO (global **Kerberos / SSO** switch), in which case vxsure challenges the client and re-evaluates once a username/password arrives.

## How Access Restrictions decides — step by step

**This is the single most important fact about this section, and the one most likely to be assumed wrong by analogy with Access Profiles.** Access Profiles is cumulative: every enabled entry is evaluated top to bottom, and a later entry can add to or override what an earlier one set. **Access restrictions is not cumulative.** Within a list, vxsure checks enabled entries from top to bottom, and the moment one entry's match fields all fit the connection, that entry wins the pass and no entry below it in that same list is ever considered.

Practically: if a broad entry with no IP/username restriction (for example, a catch-all Allow entry meant for "everyone who authenticates") sits above a narrower entry meant for one user or one group, the narrow entry can never fire — every connection that would have matched it matches the broad entry first, and checking stops right there. There is no warning, no conflict indicator, nothing in the Web UI to flag it. The only way to catch it is to read the list top to bottom, in order, before relying on it.

The full walk, in order:

1. **Which list is checked first** is decided by **Default Access Policy** (see Overview above).
2. **Within that list**, each enabled entry is tested top to bottom. An entry only counts as a match once every one of its non-blank match fields fits the connection — a blank field is treated as "any" for that field.
3. **The match fields, and what each one tests:**
   - **Profiles** — the connection must already carry one of the Access Profiles listed here.
   - **Interface** — the client must have connected to one of the listed `IP:port` listener sockets.
   - **IP Address** — the client's IP must fall in the listed address(es)/range. If the request carries an `X-Forwarded-For` header (typically added by an upstream proxy or load balancer in front of vxsure), that value is matched instead of the real client IP — if nothing upstream of vxsure strips or validates that header, a client can forge it to impersonate a different IP for this test.
   - **LDAP Profiles** — the signed-in user's login or directory group list must contain one of the listed values. This only has anything to test once vxsure already knows the user (from a prior Kerberos/SSO login, a completed authentication, or an IP-to-user map) — on the very first request with no identity yet, an entry that only sets LDAP Profiles cannot match, and by itself will not trigger a login prompt.
4. **If the entry also requires authentication** (**System authentication** on, or a **User name** set), and vxsure does not yet have credentials for this connection, it stops here and challenges the client for a username and password (or, on the Web interface, a login prompt) rather than deciding anything yet.
5. **Once credentials arrive**, vxsure re-checks the same list with those credentials. If **System authentication** is on, it tries, in order: a short-lived password cache (recently-succeeded logins), then PAM (the appliance's own operating-system authentication), then an LDAP bind — stopping at the first definite success or failure. If **System authentication** is off, the entry's own **User name** and **Password** fields must match the supplied credentials exactly.
   - With **System authentication** on, the **User name** field (if not blank) is a regular expression tested against the authenticated login — not an exact match.
   - With **System authentication** off, **User name** and **Password** must both match as exact, literal strings.
6. **Two passes, not one.** After the first list produces a match (or a definite non-match), vxsure walks the *other* list as a second pass, which can override the first pass's result — this is how a Deny list entry can revoke something an Allow list entry just granted, or vice versa. If the first list produces no match at all, the second list is skipped and Default Access Policy decides the outcome directly.
7. **What the winning entry grants.** Once an entry's match is fully resolved (credentials validated, if required), vxsure applies that entry's **MAX Concurrent Connections**, **Interface username**/**Interface password**, **Bypass** module skips, and **Access** rights to the connection, and rebuilds the connection's **User-Groups**: the entry's own **Add to User-Groups** values, followed by every LDAP group the signed-in user belongs to, followed by the user's own directory identity. **This assembled User-Groups set — not just the entry's own Add to User-Groups field — is what every later section's User-Groups matching actually tests** (Access Profiles, DLP, and so on). Turning on **Trace Entry** on the matching entry writes a native log line for each User-Group it adds, which is the most direct way to confirm which entry actually matched and what it produced.
8. **If nothing matches either list**, the connection is denied outright: it receives a block page and the connection is closed. If a match still needs credentials that never arrived, the client instead receives an authentication challenge and can retry.

## The #1 mistake: order matters more than content

Given the step-by-step description above, the single most common way to break this section is to build a perfectly correct entry and place it in the wrong position relative to a broader one already in the same list. The entry itself can be flawless — right Access Profiles, right LDAP Profiles, right User name pattern — and still never fire, because something above it in the same list already claims every connection it was meant to catch.

**Ordering rule, in order of priority:**

1. Entries that require no authentication (System authentication off, User name blank) before entries that do require it.
2. Within the no-authentication entries, IP- or Interface-restricted entries before entries with no restriction at all.
3. LDAP Profiles entries before User-name-pattern entries, so directory group membership is checked before a username pattern.
4. A fully open, authenticated catch-all (blank IP, System authentication on, blank User name) must be last in the Allow list — it is the widest possible match and will claim everything placed below it, but nothing placed above it.

General form: **put specific rules (one user, one IP) above broad rules (a group, an IP range, or no restriction at all)** — in both the Allow list and the Deny list independently, since each list is its own top-to-bottom walk.

## What it does and does not do

Does:

- Decides whether a connection is allowed onto vxsure at all, before any content inspection runs.
- Grants **Access** rights (Web interface, Proxy requests, HTTP requests, Transparent proxying, CONNECT requests, Allow bypassing) and per-connection **Bypass** module skips from the one matching entry.
- Builds the connection's **User-Groups** (Add to User-Groups, plus LDAP groups, plus the user's directory identity) that every downstream section's group-matching fields depend on.
- Enforces System authentication (password cache → PAM → LDAP bind) and Kerberos/SSO, and issues login challenges.
- Evaluates strictly first-match-wins, per list, in the order Default Access Policy selects.

Does not:

- Does not evaluate cumulatively — unlike Access Profiles, only one entry per list (per pass) ever applies; every entry after it in that list is skipped for that pass.
- Does not inspect request URL, category, application, or content — that is Access Profiles, Categories, and the filter/DLP sections, all of which run only after Access restrictions has already let the connection through.
- Does not itself define what an **Add to User-Groups** value means — it is a group name that other sections' User-Groups fields choose to match on.

::: note
Access restrictions and Access Profiles look similar (both are ordered lists of entries with match fields and an outcome) but use **opposite evaluation models**. Access Profiles: cumulative — every enabled entry is evaluated, and later entries can add to or override earlier ones. Access restrictions: first-match-wins per list — one entry decides the pass, and every entry after it in that list is skipped. When building or auditing an Access restrictions list, always check entry order explicitly — do not assume "it works like Access Profiles."
:::

## Schema Fields

### Global fields

- **Default Access Policy (`policy`)** — Deny (recommended) or Allow. Selects which list is walked first and what happens when nothing matches either list.
- **Kerberos / SSO (`ntlm_authentication`)** — global switch; only takes effect if a keytab is present at startup. When active, the browser can sign the user in via Negotiate with no User name/Password needed on an entry.

### Access entry fields (Allow list and Deny list share the same entry template)

- **Enabled (`enabled`)** — disabled entries are skipped entirely during the walk.
- **Comment (`comment`)** — written to native security logs when this entry matches.
- **Trace Entry (`profile_tracing`)** — logs each User-Group this entry adds; turn off after testing.
- **LDAP Profiles (`ldap_profiles`)** — exact-match against the signed-in user's login or directory group list. `!value` negates. Blank = ignored.
- **Profiles (`add_profiles`)** — limits the entry to connections that already carry a listed Access Profile. `!value` negates. Blank = ignored.
- **Interface (`interface`)** — limits the entry to one or more `IP:port` listener sockets. Blank = any listener.
- **IP Address (`ip`)** — single address, comma list, or hyphen range (no CIDR). `X-Forwarded-For`, when present, is matched instead of the real client IP. Blank = any client IP.
- **System authentication (`pamauth`)** — On challenges for credentials and validates via password cache → PAM → LDAP bind; Off uses this entry's own User name/Password as an exact pair (or leaves the entry anonymous if both are blank).
- **User name (`username`)** — regular expression against the authenticated login when System authentication is on; exact literal string (paired with Password) when it is off.
- **Password (`password`)** — exact literal string, only used when System authentication is off.
- **Access (`access`)** — rights granted on match: Web interface, Proxy requests, HTTP requests, Transparent proxying, CONNECT requests, Allow bypassing.
- **Bypass (`bypass`)** — modules skipped on match (Header filtering, Redirect, Cookie filtering, Rewrite, External, Forward, Text analyzer/Keyword filtering, DNSBL, Limits, Antivirus, ICAP, DLP). DLP only actually skips if Access right **Allow bypassing** is also granted.
- **Interface username / Interface password (`ifusername` / `ifpassword`)** — optional second Web UI login, required together; only relevant if this entry also grants the **Web interface** Access right.
- **Add to User-Groups (`add_user_groups`)** — group names to add to the connection's User-Groups when this entry matches. LDAP groups and the user's directory identity are added automatically alongside these, regardless of this field.
- **MAX Concurrent Connections (`max_concurrency`)** — per-user, per-client-IP concurrency cap; `0` means uncapped (still counted, not limited).

## Examples

### The bug this file exists to prevent

- **Configuration:** Allow list, in this order: (1) a general Allow entry — no IP, no Interface, no LDAP Profiles, no User name: matches any authenticated user; (2) an Accountants entry — LDAP Profiles set to the Accountants directory group, granting `Add to User-Groups: ACCOUNTANTS`.
- **Result:** every accountant matches entry (1) first, because it is unconditional and sits above entry (2). Entry (2) is unreachable — never logged as matched, never adds the `ACCOUNTANTS` User-Group — and nothing anywhere flags this. The fix is to reorder: the Accountants entry above the general entry, matching the specific-before-broad rule above.

### Recommended Allow-list shape

- **Configuration, top to bottom:** IP-restricted no-authentication entries → LDAP-Profiles-restricted entries → User-name-pattern entries for named roles → a single blank/blank/blank authenticated catch-all last.
- **Result:** every more specific entry gets a chance to match before the catch-all can claim it. Moving any entry above a broader one it should stay below silently reopens the same failure as the example above.

### Deny list overriding an Allow match

- **Configuration:** Default Access Policy Deny. Allow list has a broad entry granting general access by IP range. Deny list has a specific entry for one IP within that range, Enabled, no other filters.
- **Result:** the first pass (Allow list) matches the broad entry. The second pass (Deny list) then matches the specific entry and overrides — that one IP is blocked even though it fell inside an allowed range.

## How to verify

1. Read the Allow list and Deny list top to bottom before trusting them — first-match-wins means order alone can silently defeat a correctly configured entry, with no error anywhere in the Web UI.
2. Turn on **Trace Entry** on the entry you expect to match, then generate a request from a matching client. **Reports → Detailed logs** should show the "Access Restrictions — Added" lines for that entry's User-Groups.
3. Confirm which entry actually matched by checking the User-Groups recorded against that request in **Reports → Detailed logs** — if a broader entry's groups show up instead of the one you expected, an ordering mistake like the one above is in effect.
4. For an authentication-gated entry, confirm the behavior for both an unauthenticated first request (should prompt for credentials) and a follow-up with credentials (should resolve via password cache, PAM, or LDAP per **System authentication**).
5. If Default Access Policy is Deny and an Allow-listed client is unexpectedly blocked, check the Deny list for a second-pass override before assuming the Allow entry itself is wrong.
