# Cloud and Categorisation Feeds (Product Knowledge Base)

## Overview

vxsure decides what kind of site or application is involved in a request — its category, and which client application generated it — using a mix of cloud lookups, vendor signature databases the appliance keeps refreshed in the background, and local overrides an administrator maintains directly. These results, **Categories** and **Application Signatures**, are what **Access Profiles**, filters, and Detailed logs actually match and record. "Feeds" is the collective term for everything that keeps those results current.

This page is the cross-cutting view: what the moving pieces are, how they refresh, what happens when the appliance cannot reach the cloud, and how to confirm feeds are healthy. Each piece named below also has its own dedicated topic for configuring it in depth.

::: note
Cloud signature downloads, and the per-request processing that Application Signatures and cloud categorisation depend on, require a valid **Subscription**. Check **Reports → License/Users Info** and **Modules Status** first whenever feeds appear stale or categorisation looks wrong — an expired subscription is a common and easy-to-miss cause.
:::

## The pieces

- **SSqore** — cloud URL categorisation performed while a request is processed; returns a category for the requested host.
- **Categorize Web-Sites** — local, administrator-maintained category overrides. These take precedence over the cloud result for any host they explicitly cover.
- **Application Signatures** — identifies the client application making the request (a browser extension, a messaging client, an update service, and so on), combining a vendor-maintained signature database with any custom rules added in the Web UI.
- **Content Signatures** — identifies the actual file type of a response or upload body, independent of what its filename or declared content type claims, combining a vendor-maintained signature database with local file-type detection.
- **Categorisation zone lookup** — an appliance-level setting, outside the Web UI's policy sections, that governs whether vxsure uses a DNS-based categorisation lookup path at all. Disabling it turns that particular lookup method off entirely, without affecting SSqore or local overrides.
- **Update scheduling** — appliance-level settings governing how often, and how aggressively after a failure, the appliance re-fetches signature and feed updates.

## How it works — step by step

1. **On a schedule**, the appliance's background update process fetches the current vendor Application Signatures and Content Signatures databases, and related feed data, from the vxsure cloud service — provided the subscription is valid.
2. **Downloaded data lands on local storage** on the appliance and is treated as the current baseline until the next successful update completes.
3. **On a configuration reload** (or automatically after certain updates), the freshly downloaded vendor data is merged with any custom rules already added through the Web UI. Custom Application Signature rules, custom Content Signature rules, and local category overrides all layer on top of the vendor data — they do not replace it.
4. **Per request**, as the connection is processed:
   - SSqore and any DNS categorisation-zone lookup determine the website category for the requested host, checked against local **Categorize Web-Sites** overrides. A local override always wins for a host it explicitly covers, even if the cloud result disagrees.
   - **Application Signatures** matches the request against the merged database (vendor plus custom rules) to identify which client application generated it.
   - **Content Signatures** inspects response and upload bodies against the merged database to identify the actual file type, independent of the declared content type or the file's extension.
5. **Results are attached to the connection** as Categories and Application Signatures, which Access Profiles, filters, and Detailed logs then read like any other match field.

## Offline behaviour

When the appliance cannot reach the cloud service — no connectivity, a DNS failure, or an expired subscription — feeds do not stop the proxy from working, but they do stop improving:

- vxsure keeps using whichever signature databases and cached categorisation results it already has on local storage from the last successful update. Existing categorisation and application detection for previously-seen hosts continues to work exactly as before.
- A host vxsure has never categorised before may come back with no category at all until connectivity is restored — there is no cached result to fall back on, and no way to reach the cloud for a fresh one.
- Local overrides in **Categorize Web-Sites** are entirely unaffected, since they never depend on cloud connectivity in the first place — they are maintained and stored locally.
- Custom Application Signature and Content Signature rules likewise keep working during an outage, since only the vendor database refresh itself depends on connectivity, not the matching of rules already loaded.

This matters directly for policy: a DENY rule that depends on Categories matching a specific cloud category simply will not fire for an uncategorised new host during an outage — the request is not automatically blocked because categorisation failed, it is only left uncategorised, and whatever the rest of policy says about uncategorised traffic applies to it instead.

## Examples

### Block a whole category by cloud categorisation

- **Configuration:** Confirm SSqore is enabled and the subscription is valid. In Access Profiles' Secondary Policies, add a DENY that matches **Categories** against the cloud category name for the sites to be blocked, using the exact category string as it appears in Detailed logs for a known site in that category.
- **Result:** already-categorised hosts in that category are blocked immediately. A brand-new, not-yet-categorised host in the same category may still pass on its first request or two, until a cloud lookup or the categorisation zone returns a category for it.

### Override one miscategorised partner site

- **Configuration:** In Categorize Web-Sites, assign a custom category, such as `Business-Partners`, to the partner's hostname. Allow that custom category for trusted users in Access Profiles.
- **Result:** the local override applies immediately and takes precedence over whatever category the cloud service returns for that same host — the two categorisation sources are not merged for a host the local editor explicitly covers; the local one simply wins outright.

## How to verify

1. **Reports → Modules Status** — confirms when Application Signatures and Content Signatures databases last loaded successfully, and surfaces load errors.
2. **Reports → License/Users Info** — confirms the subscription is valid; an expired subscription is the single most common reason feeds stop updating.
3. Pick a known test URL and check its Categories and Application Signatures values in **Reports → Detailed logs** — this confirms what the appliance is actually returning right now, not just what is expected.
4. If categorisation looks stale or wrong, check Modules Status for the last successful update time before assuming a policy problem — a feed that has not refreshed in a long time behaves very differently from a policy that is simply misconfigured, and the two are easy to confuse.
