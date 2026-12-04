# vxsure documentation manifest

Master index for man pages (`ui_root/man/`) and HTML guides (`ui_root/docs/`).

**Status legend:** `planned` | `draft` | `review` | `done`

**Conventions**

- **UI title** — label from `sectionMaster.xml` `<comment>` (what administrators see).
- **Man page** — installed to `/usr/share/man/manN/` by the `.deb` build; source troff lives under `ui_root/man/manN/`.
- **HTML** — same topic as `ui_root/docs/<name>.html`, linked from the Web UI.
- **Authoring** — write full prose here first; later trim `sectionMaster.xml` `<desc>` to short inline help only.
- **New-user tone** — lead with outcomes and UI labels; include worked examples and “how to verify”; keep man pages tighter than HTML.

---

## 1. Core (start here)

| Man page | HTML | UI / title | Purpose | Status |
|----------|------|------------|---------|--------|
| — | [first-configuration.html](first-configuration.html) | First configuration | New-admin path: service → listen → Access → test → Profiles → logs | draft |
| [vxsure(8)](../man/man8/vxsure.8) | [daemon.html](daemon.html) | vxsure daemon | Start/stop, CLI flags, paths, service, files | draft |
| [vxsure(7)](../man/man7/vxsure.7) | [architecture.html](architecture.html) | Architecture | Request pipeline, profiles, policy flow overview | draft |
| [vxsure-sections(7)](../man/man7/vxsure-sections.7) | [index.html](index.html) | Documentation index | This tree; links to all section and topic pages | draft |

---

## 2. Cross-cutting topics

| Man page | HTML | Purpose | Must cover | SEE ALSO | Status |
|----------|------|---------|------------|----------|--------|
| vxsure-logging(7) | logging.html | Logs and diagnosis | Log families, levels, native/extended/config logs, `putlog` phrases, correlating with policies | vxsure(7), vxsure-tools(1) | draft |
| vxsure-auth(7) | auth.html | Authentication | Kerberos / SSO, System authentication, LDAP, password cache, credential prompts | vxsure-access(5), vxsure-ldap(5) | draft |
| vxsure-feeds(7) | feeds.html | Cloud / categorisation feeds | CCS, SSqore, category updates, DNS_CAT_ZONE, offline behaviour | vxsure-category-editor(5), vxsure-startup(5) | draft |
| vxsure-integrations(7) | integrations.html | External systems | LDAP, Active Directory, Monit, ClamAV, ICAP, WCCP, BIND, rbldnsd | vxsure-* section pages | draft |
| vxsure-debug-headers(7) | debug-headers.html | Debug response headers | `dheader` / System configuration Send Debugging Headers To | vxsure-general(5), vxsure-logging(7) | draft |
| vxsure-startup(5) | startup.html | startup.ini | Process tunables not in sectionMaster (listen, threads, logs, TLS, sync, DNS zone, …) | vxsure(8), vxsure-logging(7) | draft |
| vxsure-tools(1) | tools.html | Bundled utilities | Support tar, encrypt password, upload templates, Reports views, troubleshooting tools | vxsure-logging(7) | draft |

> **Access bypass:** Access restrictions **Bypass** field (skip filters for a role); Access right **Allow bypassing** (temporary Access Profiles DENY cookie).
>
> **Two config layers:** Web UI / `sectionMaster` = policy XML. `/opt/vxsure/startup.ini` = host/process tunables (document in `vxsure-startup(5)`).

---

## 3. UI groups (navigation only — no separate policy lists)

These are menu groups in the Web UI. Document in **vxsure-sections(7)** and link to child sections.

| XML tag | UI title | Child sections |
|---------|----------|----------------|
| configure | Configure | infrastructure, policymgr, profilesdef, … |
| infrastructure | Application Setup | access, network, general, ldap, sslcert, … |
| accelerator | Accelerators | cache, prefetch |
| antivirus | Real time content security | clamav, sqscan, imgfilter, dlp, icap, … |
| filter | Privacy control | cookies-filtering, header-filtering, elevated |
| policymgr | Restriction Policies | profiles, limits, filter children, … |
| profilesdef | Custom Settings | templates, timeProfiles, reqProfiles, respProfiles, signatures, … |
| reporting | Reports | dashboard, logs, stats, live views |
| utilities | Support | password, upload, support tools |

---

## 4. Configuration sections (`man5` + HTML)

One page per configurable section. Filename pattern: `vxsure-<tag>(5)` → `docs/<tag>.html`.

| Man page | HTML | XML tag | UI title | Type | Globals / subsections (summary) | Processing notes | Status |
|----------|------|---------|----------|------|--------------------------------|------------------|--------|
| vxsure-access(5) | access.html | access | Access restrictions | section | Default Access Policy, Kerberos / SSO; Allow list, Deny list | Deny default → Allow list first, then Deny; Allow default → reverse; top-down first match | draft |
| vxsure-network(5) | network.html | network | Network settings | section | Listen; Interface | Interface: first match selects source IP; Listen falls back to startup.ini | draft |
| vxsure-general(5) | general.html | general | System configuration | section | hostname, pool, …; Compression and buffering; Connection pool; Send Debugging Headers To | First matching profile entry | draft |
| vxsure-ldap(5) | ldap.html | ldap | Integrate LDAP | section | LDAP servers; LDAP Entries | Directory setup, not allow/deny list | draft |
| vxsure-cache(5) | cache.html | cache | Caching | section | Global cache options; Store; Refresh; Manage cached objects | Refresh: first match; disk Store select currently disabled in daemon | draft |
| vxsure-prefetch(5) | prefetch.html | prefetch | Prefetching | section | Prefetch; Prefetch now | First successful URL match | draft |
| vxsure-profiles(5) | profiles.html | profiles | Access Profiles | section | Default Policies; Secondary Policies | Defaults then secondary; all matches; last action wins | draft |
| vxsure-limits(5) | limits.html | limits | Speed Limits | section | Set limits | All matching limits apply | draft |
| vxsure-cookies-filtering(5) | cookies-filtering.html | cookies-filtering | Cookie filter | section | Policy; Allow; Deny | Dual-list allow/deny like access | draft |
| vxsure-header-filtering(5) | header-filtering.html | header-filtering | Header filter | section | Policy; Allow; Deny; Insert; View headers | Dual-list; Insert all matches | draft |
| vxsure-dnsbl(5) | dnsbl.html | dnsbl | DNS Blacklist | section | Global limits; DNS and IP Black Listing Policies | Top-down until block | draft |
| vxsure-keywords-filtering(5) | keywords-filtering.html | keywords-filtering | Text analyzer | section | Threshold; Filtering policies | Score sum vs threshold | draft |
| vxsure-redirect(5) | redirect.html | redirect | Redirect | section | Redirection policies | First match | draft |
| vxsure-forward(5) | forward.html | forward | Proxy chain | section | CARP; Forwarding proxies | Collect all matches, then select peer | draft |
| vxsure-rewrite(5) | rewrite.html | rewrite | Content modifier | module | Rewriting policies | All matches in order | draft |
| vxsure-external(5) | external.html | external | External applications | section | Application policies | Top-down until done | draft |
| vxsure-sslcert(5) | sslcert.html | sslcert | HTTPS Inspection | section | Inspection Policies; Setup; SSL Certs/Cache | First https_scan match | draft |
| vxsure-reqProfiles(5) | reqProfiles.html | reqProfiles | Request Types | section | Domains and Urls; Request Types | All matches add/remove tags | draft |
| vxsure-respProfiles(5) | respProfiles.html | respProfiles | Response Types | section | Response Types | All matches add/remove tags | draft |
| vxsure-timeProfiles(5) | timeProfiles.html | timeProfiles | Time Profiler | section | Time profiles | All matching time windows | draft |
| vxsure-templates(5) | templates.html | templates | Templates | section | Manage templates | First profile+name match | draft |
| vxsure-clamav(5) | clamav.html | clamav | Clam antivirus | section | Global; clamav policies | First match | draft |
| vxsure-sqscan(5) | sqscan.html | sqscan | SqScan | module | Virus scanning policies | First match | draft |
| vxsure-imgfilter(5) | imgfilter.html | imgfilter | Image analyzer | module | Filtering policies | First match | draft |
| vxsure-dlp(5) | dlp.html | dlp | DLP | module | DLP policies; OCR policies | DLP last match; OCR score | draft |
| vxsure-icap(5) | icap.html | icap | ICAP | module | ICAP | Stop on first success | draft |
| vxsure-elevated(5) | elevated.html | elevated | Elevated Privacy | module | Elevated policies | First match | draft |
| vxsure-wccp(5) | wccp.html | wccp | WCCP | module | WCCP policies | All enabled routers | draft |
| vxsure-ftp(5) | ftp.html | ftp | FTP browsing | section | Globals only | Settings, no policy list | draft |
| vxsure-category-editor(5) | category-editor.html | category_editor | Categorize Web-Sites | section | CATEGORY EDITOR | UI app | draft |
| vxsure-applicationSignatures(5) | applicationSignatures.html | applicationSignatures | Application Signatures | section | Application Signatures List; Categories | All matches | draft |
| vxsure-contentSignatures(5) | contentSignatures.html | contentSignatures | Content Signatures | section | Content lists; libmagic DB | Request-time hooks stubbed; use Response Types for live tags | draft |
| vxsure-buitins(5) | buitins.html | buitins | Suggested Profiles | section | Default Policies | UI-only cookie tag suggestions; no runtime section | draft |
| vxsure-subscription(5) | subscription.html | subscription | Subscription | section | subscription view | License info | draft |
| vxsure-ssqore(5) | ssqore.html | ssqore | SSqore | section | SSqore policies | Cloud categorisation feed | draft |

### Web UI apps (tools / reports — document under vxsure-tools(1))

| XML tag | UI title | Notes |
|---------|----------|-------|
| configure | Configure | Top-level menu group |
| reporting | Reports | Dashboard, logs, stats, live monitors |
| password | password | Encrypt password |
| upload | Upload templates | Template upload |
| utilities | Support | Support page, license refresh |
| sample | Sample module | Developer sample only — omit from user docs |

---

## 5. Build and install

| Artifact | Repository path | On appliance after `.deb` install |
|----------|-----------------|-----------------------------------|
| Man source | `ui_root/man/man{1,5,7,8}/*.N` | `/usr/share/man/manN/` (deb build copies here) |
| HTML | `ui_root/docs/*.html` | Served at `http://vxsure.cfg/docs/` (via Web UI) |
| This manifest | `ui_root/docs/MANIFEST.md` | Not served; authoring only |

**Deb requirements (future):** copy `ui_root/man/*` → `/usr/share/man/`; optional `Recommends: man-db`; `mandb` via man-db triggers.

---

## 6. Writing status

All manifest pages are **draft**. Next steps outside content:
deb install of man pages; optional review pass; later trim `sectionMaster.xml` inline help to link here.

---

## 7. Change log

| Date | Change |
|------|--------|
| 2026-08-13 | Initial manifest and page tree |
| 2026-08-13 | Pilot pages: vxsure(8), vxsure(7), vxsure-sections(7), vxsure-access(5) + HTML |
| 2026-08-13 | Topic pages: vxsure-logging(7), vxsure-auth(7) + HTML |
| 2026-08-13 | Added vxsure-debug-headers(7) (`dheader`) |
| 2026-08-13 | Access Bypass / Allow bypassing help; general + profiles pages |
| 2026-08-13 | Added vxsure-startup(5) for startup.ini |
| 2026-08-13 | Removed retired module docs from the published tree |
| 2026-08-13 | Section pages: ldap, network, cache |
| 2026-08-13 | Section pages: sslcert, forward, limits |
| 2026-08-13 | Remaining sections + feeds/integrations/tools completed |
| 2026-08-13 | New-user depth: first-configuration.html; examples on access, profiles, auth, logging, network, architecture |
| 2026-08-13 | sectionMaster Access/Network/Profiles help: hyphen IP ranges (no CIDR); Bypass vs Allow bypassing; Action clarified |
| 2026-08-14 | Full docs + man5: cookies-filtering, header-filtering, keywords-filtering, redirect, dnsbl, external, limits (code-validated examples) |
| 2026-08-14 | Profilesdef batch: reqProfiles, respProfiles, timeProfiles, templates, applicationSignatures, contentSignatures, buitins, subscription, category-editor HTML + man5 (access.html depth); reqProfiles postdata min/max ambiguity noted; wccp skipped |
| 2026-08-14 | Section pages (code-validated depth): clamav, sqscan, dlp, icap, imgfilter, rewrite, elevated, ssqore, sslcert — HTML + man5; documents DLP last-match MIME regex, SqScan BYPASS-only scan levels, sslcert Setup unused, ssqore Heuristic unused, rewrite MIME BODY-only |
| 2026-08-14 | Infrastructure batch: network, general, forward, ftp, prefetch, cache, ldap — full HTML + man5 (access.html depth, code-validated examples) |
| 2026-08-17 | Access batch: enriched access.md (ordering, two-pass LDAP, XFF, ntlm=Negotiate); access.html with SVG flowchart; config-swg.xml ~20 teaching rows; doc.css flowchart styles |
| 2026-08-17 | Batch 1: network, general, cache, ftp, ldap — md/html/man5 + config teaching rows; Listen fallback nuance documented |
| 2026-08-17 | Batch 2–3: reqProfiles, respProfiles, timeProfiles, templates, profiles — md/html/man5; fixed timeProfiles lunch row; disabled dead urlcommand row |
| 2026-08-17 | Batch 4–5: sslcert, clamav, dnsbl, keywords, limits, cookies, header, redirect, rewrite, imgfilter, external, forward, elevated, prefetch, dlp, sqscan, icap — md/html/man5; keywords porn lists removed; header private domains sanitized |
| 2026-08-17 | Batch 6–7: md for ssqore, subscription, category-editor; applicationSignatures/contentSignatures/buitins HTML + man5; topic pages enriched; config teaching rows for signatures/buitins |
| 2026-08-17 | config-swg.xml cleanup: removed fprot, kaspersky, sophie, url-filtering, svscan, sscore; network RFC5737 IPs; general row order fixed (catch-all last) |
| 2026-08-17 | architecture.html: SVG mental-model + request-pipeline flowcharts; pipeline list aligned to main.cpp; architecture.md + vxsure(7) HIGH-LEVEL FLOW updated |
| 2026-08-17 | architecture.html / architecture.md / vxsure(7): request pipeline sequenced by Web UI section titles in call order (Time Profiler → … → Proxy chain) |
| 2026-08-17 | architecture.html: queued DLP and malware scanners as distinct upload vs downloaded-body steps (DLP upload-only; Clam antivirus / SqScan both) |
| 2026-09-01 | ui_root/md/ corpus review: found 37 of 38 existing md files still carried the pre-correction "(AI Knowledge Base)" framing (title suffix, `Source:` lines, inline `file.cpp:NN` citations) despite the product-facing/no-source-identifier rule already being formalized for this directory. Rewrote all 37 in place — same verified facts, plain administrator language, zero source-code identifiers — retitled to `(Product Knowledge Base)`. buitins.md had a real content gap beyond the framing: it described only cookie-profile suggestions when the catalog actually has 14 lists (rewritten to cover all of them, including the User Group / Permissions Group / System Access three-way split). Added the 10 missing md files matching existing docs/ HTML coverage: auth, daemon, debug-headers, feeds, first-configuration, integrations, logging, startup, tools, wccp. md/ now has 48 files, full parity with docs/. Several real accuracy corrections surfaced during the rewrite (verified against source, not just reworded): rewrite.md's evaluation model was documented as first-match when the code applies every matching entry cumulatively; templates.md and imgfilter.md each documented a schema field that no longer exists live; external.md's exit-code condition for header extraction was backwards; architecture.md had HTTPS Inspection wired into a hook chain that's actually dead code; subscription.md was missing that an expired subscription also disables Header filter, not just Application Signatures; ftp.md's anonymous-login caching checks a literal constant rather than the configured anonymous username field. man/ pages were checked (full sweep across all 45 real pages, not the earlier local upload's stale placeholder) and found to have the identical, still-unfixed violation: 29 of 45 carried the old "(AI Knowledge Base)" title framing plus `Source:`/`.cpp`/`Class::method()` citations, and vxsure-buitins.5 had the same content gap buitins.md had (documented only the cookie-profile-tag hints, not the full builtins catalog). |
| 2026-09-01 | man/ rewrite completed: 38 of 45 real man pages rewritten (29 citation-framing rewrites dispatched to parallel subagents, sourced from the already-verified md/ counterparts and restructured onto the clean vxsure-category-editor(5) template; vxsure-buitins.5's content gap fixed to cover the full 14-list catalog matching buitins.md). A broader follow-up sweep (bare `function()` references, not just `Class::method()`/`.cpp`/`Source:`) caught additional Rule 9 violations the first pass missed: vxsure-contentSignatures.5 (`is_enabled()`, `content_signatures_update()`), vxsure-applicationSignatures.5 (`content_length` pseudocode, `SUBSCRIPTION_EXPIRED`), vxsure-logging.7 (`putlog()`), vxsure-auth.7 (`PROCESS_AUTH`/`SESSION_AUTHENTICATE`), vxsure-debug-headers.7 and vxsure.7 (internal `dheader` list name) — all rewritten in plain administrator language. Also swept and fixed the remaining Rule 10 ("row"→"entry"), Rule 11 (generic "tag"→proper noun), and Rule 12 ("For example:" capitalized-with-colon) violations across both the newly rewritten files and a few previously-untouched "clean" files that had these narrower issues. man/ now has zero remaining citation patterns, zero "AI Knowledge Base" titles, and zero Pandoc artifacts across all 45 files. |
| 2026-09-02 | docs/ HTML review (the third and final leg of this corpus, prompted by a user question after md/ and man/ were done): 32 of 48 files leaked visible source citations directly in rendered `<code>` spans and, in several cases, inside embedded SVG flowchart `<text>` labels (`.cpp` paths, `Class::method()` calls, internal constants like `CACHE_VIOLATION`/`SUBSCRIPTION_EXPIRED`) — no "(AI Knowledge Base)" title tag this time, but the same underlying Rule 9 violation. A broader sweep added auth.html ("internal tag" phrasing) and subscription.html (bare `SUBSCRIPTION_EXPIRED`, missed by the citation-pattern grep) for 34 total. Dispatched to parallel subagents for a surgical in-place fix (not a rebuild): existing HTML structure, doc.css classes, and SVG diagram geometry were preserved; only violating prose and diagram label text were rewritten in plain administrator language, sourced from the already-verified md/ counterparts. Two more files needed separate treatment: buitins.html had the same cookie-only content gap buitins.md/vxsure-buitins.5 had (rewritten to cover the full 14-list catalog), and architecture.html — otherwise large and accurate — had one real inconsistency (a note claiming the Web UI console path "skips Access Profiles entirely," when the verified model is that Access Profiles still evaluates on that path, just isn't enforced there) fixed with a narrow, targeted edit rather than a rewrite. subscription.html also picked up the same missing fact found in subscription.md: an expired subscription disables Header filter too, not just Application Signatures. Several agents also found and fixed pre-existing UTF-8 mojibake (double-encoded em dashes/arrows) unrelated to the citation issue but visibly broken. Final count: 37 files changed (36 dispatched + a 1-line integrations.html "Access rows"→"Access entries" fix and the architecture.html "tags"→"values" line done directly). docs/ now has zero remaining citation patterns across all 48 files — all three legs of this corpus (docs/, md/, man/) are now consistent. |
