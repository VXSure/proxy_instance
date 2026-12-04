# SSqore (Product Knowledge Base)

## Overview

**SSqore** is vxsure's live, cloud-backed website categorization service. When a request's destination hasn't already been categorized by anything else (your own **Categorize Web-Sites** entries, or a DNS-based category feed), SSqore looks the destination up against vxsure's cloud categorization service and returns a Category label for it — for example, "Travel." That label is added to the connection alongside any other categories it already carries, and **Access Profiles** and other filtering sections can then match on it, the same way they match on any other Category.

SSqore has no policy list of its own — it is a pair of global switches, not a set of entries you author.

## How it works — step by step

1. **Enabled** controls whether SSqore runs at all. When it is off, vxsure skips SSqore lookups entirely and no categories are added from this source.
2. When Enabled is on, and only after a request's destination has failed to get a category from your own **Categorize Web-Sites** entries and any configured DNS category feed, vxsure sends the destination's host name to SSqore for categorization. SSqore is the last-resort, cloud-backed tier in that lookup order — not the first place a destination is checked.
3. **The lookup itself is hybrid and tiered**, checked fresh for each request that reaches this stage:
   - vxsure first checks a fast in-memory cache of destinations it has categorized recently.
   - If that misses, it checks a second, larger on-disk cache of previously-seen results.
   - If both miss, vxsure performs a live lookup against the cloud categorization service and caches the result for next time.
4. **The result is a Category label, never a numeric score.** SSqore returns one or more category names for a destination (for example, "Social Networking," "Gambling," "News") — it does not return a risk score, a confidence percentage, or any other numeric rating. Whatever filtering decision gets made from that label — Allow, Deny, or anything else — is entirely up to how your Access Profiles entries are written to match on it.
5. A destination that cannot be categorized at all (neither from cache nor from a live lookup) may be queued internally and retried later, rather than being categorized immediately on that first request.
6. **The Heuristic switch is present in the Web UI and stored in the configuration, but it has no effect on how URLs are actually categorized in the current release.** Toggling it does not change lookup behavior in any way — only **Enabled** controls whether SSqore categorizes anything.
7. **SSqore's category database updates itself on an ongoing basis**, the same way other live feeds in this product keep themselves current — you do not maintain or author the category mapping yourself; you only decide, through Access Profiles, what to do once a category comes back.
8. If the appliance's subscription has expired, SSqore categorization is skipped for that connection, the same way several other subscription-dependent labeling features are — see [Subscription](subscription.md).

## Using categories in policies

Access Profiles' Secondary Policies match against Category values on the connection — whichever section supplied them, including SSqore. Since SSqore's category names come from the cloud service rather than from something you define, design your Access Profiles entries to reference the exact category names the service actually returns, rather than a name you'd expect it to use.

Local overrides from **Categorize Web-Sites** always take precedence over an SSqore result for the same destination, since SSqore only ever runs once the earlier tiers have already failed to produce a category (see step 2 above).

## Examples

### Enabling cloud categorization

For example: with **Enabled** turned on and a working network path to the categorization service, ordinary browsing adds a Category to each connection once one is found, and an Access Profiles entry can then Allow or Deny based on that Category — for example, denying anything categorized "Gambling."

### An appliance with no outbound connectivity to the service

For example: with **Enabled** on but the categorization service unreachable, lookups fall back to whatever is already cached; destinations with nothing cached and no successful live lookup receive no new category until connectivity is restored.

## Recommended practice

- Keep SSqore enabled whenever any Access Profiles entry depends on a cloud-sourced Category.
- Don't rely on Heuristic to change behavior — treat it as a stored setting with no current effect, not a tuning control.
- Monitor category-database update status alongside your other live feeds, and confirm the subscription is valid — an expired subscription silently stops SSqore from adding new categories.

## How to verify

1. Browse to a site with a well-known category (for example, a major social-networking site) from a client that isn't already covered by a local **Categorize Web-Sites** entry.
2. Open **Reports → Detailed logs** for that request and confirm a Category appears against the connection.
3. Build or test an Access Profiles entry that matches on that Category (Allow or Deny) and confirm it fires as expected.
4. If no category ever appears for destinations you expect SSqore to cover, confirm **Enabled** is on and that the appliance has a working network path to the categorization service, and check the subscription status before assuming SSqore itself is at fault.
