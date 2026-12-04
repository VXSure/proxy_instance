# Categorize Web-Sites (Product Knowledge Base)

## Overview

**Categorize Web-Sites** is the Web UI tool for reviewing and correcting website category assignments locally — search a site, see what categories it currently carries, and add, remove, or change those category links. Use it whenever a cloud-provided category is wrong for your organization, or when you need an internal-only category name to reference from Access Profiles.

Categories assigned here are stored locally and feed the same in-memory categorization vxsure uses on the request path, alongside categories arriving from cloud feeds and DNS-zone-based category lookups. A local override made in this editor takes precedence over the cloud/DNS-zone value for that site.

## Subsections

### CATEGORY EDITOR

The single working screen for this section: search, edit, bulk-upload, and refresh local category assignments.

## What you can do

- **Search for category** — enter a hostname or domain to view every category currently assigned to that site.
- **Modify** — add, remove, or change the category links for the site you searched.
- **Upload websites file** — bulk-assign one or more categories to many hosts at once, from a plain text file of hostnames plus the categories to apply.
- **Update from database** (the refresh control) — reload category counts and last-updated timestamps from the backend store, so the totals shown reflect the current state.

## How categories are used in policy

1. While categorizing a request, vxsure resolves categories for the request's host (and any related lookup paths).
2. The resolved category names are recorded on the connection and appear in the categories column of your logs.
3. **Access Profiles** entries can match on **Categories** to ALLOW or DENY a connection.
4. **Request Types** Domains and Urls entries can set **Bypass DNSBL and Categorization** to skip DNS-blacklist checking and categorization entirely for specific hosts — useful for sites you've already vetted and don't want re-evaluated on every request.

## Examples

### Fix a miscategorized partner site

- **Configuration:** search `partner.example.com`. Remove the incorrect category, add `Business-Partners`, then click Modify.
- **Result:** subsequent requests to that host are classified with your local category. Any Access Profiles entry matching Category `Business-Partners` now applies to it.

### Bulk-onboard internal domains

- **Configuration:** prepare a text file listing internal hostnames, one per line. Upload the file and select the category `Internal`.
- **Result:** every listed host is assigned the `Internal` category in one operation, without editing each site individually. Search any one of the listed hosts afterward to confirm the category took effect.

## How to verify

1. Search the same site again after modifying it — the categories shown should match your edit.
2. Reproduce a browser request to the site and check the **categories** column in **Reports → Detailed logs**.
3. Confirm that Access Profiles ALLOW/DENY entries matching the category behave as expected against the site you just edited.
