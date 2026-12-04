# Content Signatures (Product Knowledge Base)

## Overview

**Content Signatures** maintains vxsure's MIME-type detection database and lets you catalog MIME types, file extensions, and category names for reuse elsewhere in the product — most notably as autocomplete suggestions in DLP and profile-related fields.

::: warn
**Important — read before relying on this section for policy.** The entries you add here (Content Signatures List, Content File Extensions) are stored and offered as autocomplete suggestions elsewhere, but in the current build they are **not applied to live traffic**. Adding an entry here does not label, block, or categorize any actual request or response. For live, request-time detection and labeling by MIME type, use **Response Types** instead — that section implements the equivalent matching against real traffic.
:::

## How it works — step by step

1. **On configuration load, and on the scheduled update cycle**, vxsure may download the vendor's content-signature database and reload it, merging in any custom entries you've added here.
2. **Custom entries you add or edit in the Web UI are saved** to the underlying signature database alongside the vendor entries.
3. **The MIME-detection library this section maintains is used for body-type detection wherever vxsure needs it** — including DLP and general logging.
4. **The signature-matching step itself — checking a live response against these entries and applying their values — is not implemented in the current build.** List entries here do not add or remove anything from a connection at request time; they exist to populate the underlying database and to appear as autocomplete suggestions elsewhere.

::: note
Selectors such as **Transfer Encoding Chunk**, **multi-part byte-range**, and **Trace Entry**, which appear as legacy options under Content Signatures, are not wired to anything in this section and have no effect here. The same-named options do affect matching on **Response Types** — don't confuse the two when configuring either section.
:::

## What it does and does not do

Does:

- Maintains the MIME-detection database used for body-type detection across DLP, logging, and Response Types.
- Downloads and merges vendor signature updates on the normal update schedule.
- Stores custom MIME type, file extension, and category entries that populate autocomplete pickers in other sections (notably DLP).

Does not:

- Does not label, block, or categorize any live connection or response — no entry in this section is matched against real traffic in the current build.
- Does not make the legacy **Transfer Encoding Chunk**, **multi-part byte-range**, or **Trace Entry** selectors do anything under this section.
- Does not require a matching entry in **Content Categories List** for a category name to be usable — that list only exists to populate autocomplete pickers.

## Schema Fields

### Global fields

- **Enabled (`enabled`)** — master switch for the signature database download and reload, and for MIME-detection library setup. Off: the database is not downloaded or reloaded, and MIME setup does not run. On: download/reload and setup proceed; entries you've added are always saved regardless of this setting.

### Content Signatures List (entry fields)

- **Enabled (`enabled`)** — when off, this entry is skipped when the signature database is saved or reloaded. As with the whole list, this entry is not matched against live traffic regardless of this setting — see the warning above.
- **Comment (`comment`)** — administrator note stored with this entry.
- **Mime type (`valueField`)** — a regular expression describing the MIME type this entry represents. For example: `^text/html` or `^image/`. Blank represents all MIME types.
- **Added Content Signatures (`add_content_signatures`)** — the signature value(s) this entry defines. These populate autocomplete pickers in other sections (notably DLP and profile fields) but are not added to any connection at request time.
- **category (`group`)** — category value(s) associated with this entry, feeding category autocomplete lists elsewhere. Not applied to any connection at request time.

### Content Categories List (entry fields)

- **Enabled (`enabled`)** — when off, this category definition is skipped on save or reload.
- **Comment (`comment`)** — administrator note for this category definition.
- **Add Application Category (`add_content_category`)** — defines one or more content category names, appearing in autocomplete for other Content Signatures entries. Not enforced against any connection at request time.

### Content File Extensions (entry fields)

- **Enabled (`enabled`)** — when off, this file-extension entry is skipped on save or reload.
- **Comment (`comment`)** — administrator note stored with this entry.
- **File Extension (`valueField`)** — a regular expression matching one or more file extensions (comma-separated patterns are combined as an OR, the same convention Response Types uses). Blank represents all extensions.
- **Added File Extensions (`add_file_extensions`)** — the extension value(s) this entry defines, stored for autocomplete; not applied to any response at request time.
- **group (`group`)** — category value(s) for this extension entry.

## Examples

### 1 — Maintain a custom MIME entry for DLP autocomplete

- **Configuration:** Content Signatures List entry — Mime type `^application/x-custom`, Added Content Signatures `CustomApp`.
- **Result:** the value `CustomApp` becomes available as an autocomplete suggestion when configuring DLP or profile fields elsewhere. No connection is automatically tagged `CustomApp` — this entry is a naming aid only. If you need live traffic actually tagged for policy, add the equivalent entry under **Response Types** instead.

### 2 — Live policy on detected downloads (use Response Types, not this section)

- **Configuration:** on **Response Types** (not Content Signatures) — Content type `^application/zip`, Added Response Types `archive-download`.
- **Result:** live traffic is tagged using the response's actual Content-Type header and detected body type; Access Profiles can then match `archive-download` for policy decisions. This is the section to use whenever you need enforcement against real traffic, rather than Content Signatures.

## How to verify

1. Check the Web UI's module status or statistics view for the content-signature database's load or download status.
2. After adding or editing entries here, confirm the underlying signature database has updated (the Web UI's status view reflects the current load state).
3. For anything you expect to actually affect live traffic, verify it under **Response Types** in **Reports → Detailed logs**, not by looking for Content Signatures activity — this section produces no per-request log entries of its own.
