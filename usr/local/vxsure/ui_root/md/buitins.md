# Suggested Profiles (Product Knowledge Base)

## Overview

**Suggested Profiles** is a curated catalog of ready-made names and short descriptions that the Web UI offers as autocomplete suggestions whenever you're filling in a Profiles-style field elsewhere in the product — an Access Profiles entry's Profiles field, an Access restrictions entry's Add to User-Groups field, a Domains and Urls entry's Request Types field, and similar fields across HTTPS Inspection, ClamAV, Text analyzer, Redirect, Image analyzer, DLP, Time Profiler, Cookie Filtering, Header Filtering, Elevated Privacy, and Speed Limits.

**Suggested Profiles is not itself policy.** Picking (or typing) a suggested name here does nothing on its own — it only becomes real behavior once you configure the matching section's entries to actually key off that name. The catalog exists purely to standardize naming across your configuration, so that a value you add to one entry's "produces this profile" field lines up exactly with what another entry's "requires this profile" field expects, without typos or inconsistent capitalization creeping in between sections.

Suggested Profiles is organized into **fourteen separate suggestion lists**, each aimed at a different part of the product. Thirteen of them are simple flat lists; the fourteenth — user/group suggestions — is itself split into three distinct sub-lists (organizational roles, permissions, and operational access) that appear together in the Web UI but serve different purposes.

## How it works

1. Each suggestion list is tied to one Web UI field elsewhere in the product (see the catalog listing below). When you open that field's picker, the matching suggestion list's names and descriptions appear as autocomplete choices.
2. Choosing a suggested name simply fills in the field with that exact text — nothing else happens at that moment. No connection is tagged, no policy changes, and no traffic is affected by browsing or selecting from this catalog.
3. The name only becomes meaningful once it is used consistently: one entry (in Access Profiles, Access restrictions, DLP, or wherever) is configured to *add* that name to a connection or Add to User-Groups, and one or more other entries (in the same or a different section) are configured to *require* that same name in one of their own matching fields.
4. Because the names are plain text, you are never limited to only what's suggested here — you can type any name you like into these fields. The catalog exists to give you a sensible, pre-thought-out starting vocabulary so different administrators (or the same administrator, months apart) land on the same naming rather than inventing slightly different variants each time.

## What it does and does not do

Does:

- Populates autocomplete suggestions for Profiles-style fields across Access Profiles, Access restrictions, HTTPS Inspection, ClamAV, Text analyzer, Redirect, Image analyzer, DLP, Time Profiler, Cookie Filtering, Header Filtering, Elevated Privacy, Speed Limits, Network, and Request Types.
- Documents, in each suggestion's own description, which Web UI field and which kind of entry is expected to produce or consume that name — a quick reference for how a given naming convention is meant to be used.

Does not:

- Does not enforce anything on its own — it appears nowhere in the request-processing path. Enforcement always comes from the section whose entries you configure using these names.
- Does not restrict you to only these names — every Profiles-style field elsewhere accepts free text; this catalog is a convenience, not a whitelist.
- Does not require every suggested name to be used — an unused suggestion has no effect of any kind.

## The fourteen suggestion catalogs

### Network Settings (`network_settings_profiles`)

Feeds: the **Access Profiles** field on **Network → Interface** entries.

- **ALTERNATE OUTBOUND IP** — when an Access Profiles entry adds this profile and a Network Interface entry lists it, outbound connections for matching traffic may be bound to a specific source IP (or rotated among several) defined on that Interface entry, instead of the default outbound address.

### HTTPS Inspection (`https_inspection_profiles`)

Feeds: the Profiles field on **HTTPS Inspection → Scan policies** entries.

- **BYPASS SSL INSPECTION** — pair with a scan policy entry that has deep scanning turned off, so matching HTTPS connections are tunneled through untouched rather than decrypted and inspected.
- **BYPASS SELF-SIGNED CERT ERROR** — pair with a scan policy entry configured to tolerate self-signed certificate errors, so handshakes to self-signed destinations aren't blocked by certificate validation.
- **BYPASS NO ISSUER CERT LOCALLY ERROR** — pair with a scan policy entry configured to tolerate an incomplete or locally-untrusted certificate chain, rather than requiring strict validation.

### ClamAV (`clamav_profiles`)

Feeds: the Profiles field on **Clam antivirus** policy entries.

- **BYPASS CLAMAV SCANNING** — keep this profile off scan entries (or exclude it explicitly), so connections carrying it have no matching antivirus entry and are not scanned.
- **ENFORCE CLAMAV SCANNING** — pair with a Clam antivirus entry so that matching connections have their buffered uploads and downloads sent to the antivirus engine; a positive detection blocks with that entry's template.

### Text Analyzer (`text_analyzer_profiles`)

Feeds: the Profiles field on **Text analyzer** keyword-scoring entries.

- **BYPASS TEXT FILTER** — keep this profile off keyword-scoring entries (or exclude it explicitly), so matching connections' response bodies are not scored for keyword content.

### Redirect (`redirection_profiles`)

Feeds: the Profiles field on **Redirect** entries.

- **ENFORCE BING SAFE SEARCH** — pair with a Redirect entry whose URL pattern matches Bing search requests, rewriting or redirecting them to the safe-search variant.
- **ENFORCE GOOGLE SAFE SEARCH** — same idea for Google search requests.
- **ENFORCE YOUTUBE SAFESEARCH** — same idea for YouTube search requests.
- **ENFORCE YAHOO SAFE SEARCH** — same idea for Yahoo search requests.
- **ENFORCE DUCKDUCKGO SAFE SEARCH** — same idea for DuckDuckGo search requests.

### Image Analyzer (`image_analyzer_profiles`)

Feeds: the Profiles field on **Image analyzer** entries.

- **BYPASS IMAGE FILTER** — pair with an image-analyzer entry that has image scanning bypassed, so matching image responses skip buffering and content scoring.
- **ENFORCE PARANOID IMAGE SCAN** — pair with an image-analyzer entry that has scanning enabled and a strict threshold, so matching image responses that score at or above the threshold are blocked (or, in a debug/testing mode, blurred instead).

### DLP (`dlp_profiles`)

Feeds: the Profiles field on **DLP** entries.

- **ALLOW ALL UPLOADS** — pair with a DLP entry set to Allow for a broad upload pattern.
- **BLOCK UPLOADS** — pair with a DLP entry set to Deny (or DO NOT BYPASS) for a broad upload pattern, so most upload types are blocked by default.
- **ALLOW SPREADSHEET DOCUMENT UPLOAD** — pair with a DLP Allow entry whose upload content-type pattern matches spreadsheet formats.
- **ALLOW WORD DOCUMENT UPLOAD** — pair with a DLP Allow entry matching word-processor document formats.
- **ALLOW POWERPOINT DOCUMENT UPLOAD** — pair with a DLP Allow entry matching presentation document formats.
- **ALLOW PDF FILE UPLOAD** — pair with a DLP Allow entry matching PDF uploads.
- **ALLOW ZIP FILE UPLOAD** — pair with a DLP Allow entry matching archive/compressed-file uploads.
- **ALLOW IMAGE FILE UPLOAD** — pair with a DLP Allow entry matching image uploads.
- **ALLOW BASIC TEXT POSTS** — pair with a DLP Allow entry matching plain textual content types (for example, JSON, HTML, plain text, or XML form submissions).

### Time Profiler (`time_profiler_profiles`)

Feeds: **Time Profiler** entries, and in turn any **Time Schedule** matching in Access Profiles or Speed Limits.

- **LUNCH** — a Time Profiler entry with the matching clock window adds this profile to the connection during that window; other sections' Time Schedule fields can then match on it using the same matching rules as any other Profiles field.
- **OFFICE WORKING HOURS** — same mechanism, for a working-hours window.

### Cookie Filtering (`cookie_profiles`)

Feeds: **Cookie filter** deny entries, and the corresponding matching field elsewhere.

- **READ ONLY** — pair with a Cookie filter deny entry so that, when this profile is present on the connection and the entry's domain/path/expiry conditions match, outbound cookies are blocked — the user retains no login state for that site.

### Header Filtering (`header_filter_profiles`)

Feeds: **Header Filtering → Insert** entries, and (for RBI) the block outcome on **Access Profiles** entries.

- **ENFORCE CORPORATE GOOGLE ACCOUNTS** — pair with a Header Filtering Insert entry that adds the header Google Workspace uses to prefer your organization's accounts.
- **ENFORCE YOUTUBE RESTRICTED MODE** — pair with a Header Filtering Insert entry that adds YouTube's restricted-mode header to requests toward YouTube.
- **MINIMAL CONTENT ACCESS** — pair with a Header Filtering Insert entry that adds a strict Content-Security-Policy response header, tightly limiting what a page may load or execute.
- **STANDARD CONTENT ACCESS** — a less restrictive Content-Security-Policy than Minimal, permitting connections back to your own organization's domain while still restricting most other content sources.
- **FULL CONTENT ACCESS** — pair with a Header Filtering entry that removes the Minimal Content Access restriction once a connection is confirmed trusted, so no added Content-Security-Policy restricts the page beyond what the destination site sends on its own.
- **DROP ORIGINAL CSP** — pair with a Header Filtering entry that strips a response's own Content-Security-Policy header before any of the profiles above are applied. Without this, the browser merges the site's own policy with yours — usually producing a *more* restrictive result than intended, not less.
- **RBI** — routes a connection into Remote Browser Isolation: an Access Profiles entry that denies the connection while adding this profile (typically paired with DROP ORIGINAL CSP) causes the isolated-browsing page to be served instead of the standard block page. It's listed under Header Filtering as the closest fit among the fourteen catalogs, since it doesn't cleanly belong to any one module — it's really a routing profile rather than a header or content-policy transform.

### Elevated Privacy (`elevated_privacy_profiles`)

Feeds: the Profiles field on **Elevated Privacy** entries.

- **BYPASS ELEVATED PRIVACY** — pair with an Elevated Privacy entry set to a not-required privacy level, so matching connections get no cookie, referrer, or user-agent stripping on cross-site traffic.
- **ENFORCE LOW PRIVACY LEVEL** — pair with an Elevated Privacy entry set to its low level, which removes third-party cookie headers on cross-site requests and responses.
- **ENFORCE PARANOID PRIVACY LEVEL** — pair with an Elevated Privacy entry set to its strictest level: the low-level behavior plus stripping Referer, Origin, and User-Agent on client requests — be aware this can break content that depends on browser identification.

### Speed Limits (`speed_limits_profiles`)

Feeds: the Profiles field on **Speed Limits** entries.

- **RESTRICTED DOWNLOAD TRANSFER RATES** — pair with a Speed Limits entry that sets a non-zero Download rate; the lowest matching rate across all matching entries applies to the connection.
- **RESTRICTED UPLOAD TRANSFER RATES** — pair with a Speed Limits entry that caps upload bytes or other upload-side limits; multiple matching entries can all contribute stricter caps together.

### User/Group suggestions (`suggested_user_group`)

This one list splits into **three distinct groupings** in the Web UI, each with its own label, though all three feed the same kind of field: **Add to User-Groups** on Access restrictions entries (and, from there, any downstream User-Groups matching in Access Profiles, DLP, and similar).

**Suggested: User Group** — organizational roles:

- **ACCOUNTANTS** — finance and accounts-payable staff. Commonly paired with DLP Allow-Upload profiles for spreadsheets, word-processor documents, and PDFs (invoices, statements), rather than the default upload restrictions.
- **IT SUPPORT TEAM** — helpdesk and infrastructure staff who diagnose issues across the network. Commonly paired with bypass-style profiles (HTTPS Inspection, ClamAV, Elevated Privacy) so diagnostic traffic isn't altered while they're troubleshooting.
- **HR TEAM** — Human Resources staff who need access to recruitment portals, background-check services, and personal data — typically broader web access than general staff, balanced with stricter DLP controls on what they may upload.
- **C-SUITE** — CEO, CFO, COO, CTO, and similar top executives. Often exempted from generic content restrictions, but also the organization's highest-value phishing and business-email-compromise target — many deployments pair this with stricter anti-spoofing or header-filtering profiles rather than a blanket bypass.
- **DEPARTMENT HEADS** — mid-level and department managers: broader access than individual-contributor staff, without the same targeted-attack profile as C-Suite.
- **MARKETING TEAM** — marketing and communications staff needing access to social media, advertising platforms, and analytics tools normally blocked by default.
- **LEGAL TEAM** — legal and compliance staff needing access to litigation research, e-discovery, and regulatory sites often blocked for general staff — frequently paired with elevated audit or trace-entry logging rather than a content bypass.
- **DEVELOPERS** — software engineering staff needing access to code repositories, package registries, and developer documentation sites that general content or application-control policy would otherwise block.
- **CONTRACTORS** — temporary or third-party contractors who need internet access but should be scoped more narrowly and monitored more closely than regular staff — typically paired with stricter DLP and Elevated Privacy profiles than employees get.
- **BYOD USERS** — authenticated staff connecting from personal (bring-your-own) devices rather than corporate-issued hardware — often paired with stricter DLP and content controls than the same person gets on a managed device.

**Suggested: Permissions Group** — browsing-activity permissions:

- **YOUTUBE USERS** — users permitted broader YouTube access (for example, marketing or training teams), exempted from the default YouTube restricted-mode policy applied to general staff.
- **PERMITTED PERSONAL GOOGLE ACCOUNT** — users allowed to sign in to a personal Google account on the corporate network, exempted from the default corporate-accounts-only policy.
- **SOCIAL MEDIA PERMITTED** — users allowed access to social media platforms normally blocked for general staff — typically marketing, HR recruiting, or customer-support teams who use these sites for work.
- **GENERATIVE AI TOOLS PERMITTED** — users permitted to access generative-AI assistants where the organization otherwise restricts them. Kept as one durable category name rather than naming a specific product, since which tools are in use tends to change faster than the policy should.
- **PERSONAL CLOUD STORAGE PERMITTED** — users allowed to upload to personal cloud-storage accounts — a common DLP exception for staff who exchange files with external partners, weighed against exfiltration risk for everyone else.

**Suggested: System Access** — operational exemptions:

- **USER_AUTHENTICATION_BYPASSED** — for applications that cannot complete a proxy-authentication challenge (older or embedded HTTP clients with incomplete authentication support). A default configuration typically grants this User-Group from an Access restrictions entry matching a bypass-authentication Access Profile, with System authentication off, so no login prompt is issued.
- **TUNNELLED_UI_ACCESS** — for administrators reaching the Web interface over a local loopback tunnel (for example, an SSH port-forward) rather than directly from a LAN address — lets an admin reach full configuration access remotely without exposing it on the network. A default configuration typically grants this to the loopback address entry with configuration access.
- **PROXY_SLAVES** — for peer vxsure instances in a master/slave cluster, permitted configuration-only access to this instance so they can synchronize policy. Restrict the corresponding Access restrictions entry's IP Address field to the actual slave instances' addresses — never leave it open to any address.

### Request Type (`suggested_request_type`)

Feeds: the **Request Types** field on Request Types **Domains and Urls** entries, and Request Types matching elsewhere.

- **Taxation Regulatory Sites** — tax regulatory websites.
- **RBI ONLY** — hosts routed to Remote Browser Isolation instead of direct access. Add this Request Type to a Domains and Urls entry (and turn its DNS-blacklist check off, since the host list already reflects a manual risk judgment) to feed it into an RBI-routing Access Profiles entry.
- **Authorized Software Sources** — IT-approved software vendor or update sites, exempted from a Response Types download restriction (for example, a blanket block on executable files) that applies to everyone else. Add this Request Type to a Domains and Urls entry to grant the exception.

## Examples

### Naming a custom DLP exception consistently

- **Configuration:** you create a DLP Allow entry for spreadsheet uploads and want it available to specific staff. In the DLP entry's Profiles field, you type `ALLOW SPREADSHEET DOCUMENT UPLOAD` (an autocomplete suggestion from the DLP catalog above) instead of inventing your own name. Separately, an Access Profiles entry adds that same profile to Accountants' connections.
- **Result:** the two entries agree on the exact same name, so the DLP exception reliably applies to Accountants' connections. The suggestion itself did nothing — the DLP entry and the Access Profiles entry are what make it work.

### Using a User Group suggestion for onboarding new staff categories

- **Configuration:** an Access restrictions entry's Add to User-Groups field uses the suggested value `CONTRACTORS` (from Suggested: User Group) for connections matching a contractor LDAP group. Elsewhere, DLP and Elevated Privacy entries are configured to require the `CONTRACTORS` User-Group.
- **Result:** any new contractor added to the matching LDAP group automatically picks up the stricter DLP and Elevated Privacy handling, because every entry involved agreed on the same User-Group name from the start.

## How to verify

1. Open the Profiles-style field on the section you're configuring (for example, DLP's Profiles field, or Access restrictions' Add to User-Groups field) and confirm the suggested name you expect appears in its autocomplete list.
2. Remember that picking a suggestion changes nothing by itself — after selecting it, go configure (or confirm) the entries on both the "producing" side (the entry that adds the profile or User-Group) and the "consuming" side (the entry that requires it) so the name actually does something.
3. Reproduce a request from a client that should pick up the suggested name, and check **Reports → Detailed logs** to confirm the profile or User-Group you expected is actually present on that connection.
