# DNS Blacklist (Product Knowledge Base)

## Overview

**DNS Blacklist** blocks requests to malicious or unauthorized destinations before vxsure ever fetches them, by checking the destination at DNS-resolution stage — earlier than Access Profiles' own category and request checks act, and well before any content from the destination is retrieved. This is a core anti-phishing and anti-malware control: it catches known-bad destinations by category (Malware, Phishing & Fraud, Botnets, Compromised, Hacking, Illegal Software, Anonymizers, Spam Sites, and the same content/compliance categories Access Profiles' Categories field uses, such as Nudity or Gambling), by country of the resolved server, and by classic external blocklist lookups — plus a set of heuristics that catch a brand-new malicious domain the category feed has not labeled yet.

That last point matters for a security administrator: category-based blocking alone always lags a newly-registered attack domain by however long it takes the categorization feed to see and label it. The uncategorized-domain heuristics in this section — unusually long hostnames, an unusual number of distinct hosts under one uncategorized domain, and homograph (lookalike-character) detection — exist specifically to close that gap, catching suspicious new domains on structural grounds before any external feed has categorized them at all.

## How it works — step by step

1. When this section is enabled, and the connection's destination has no website categories yet (uncategorized), vxsure runs the uncategorized-domain heuristics first, before any policy entry is even considered: hostname length, then homograph detection, then a check on how many distinct hosts have been seen under that same uncategorized registered domain. Any of these three failing blocks the connection immediately, on structural grounds alone, with no policy entry involved.
2. Once the destination has categories (or has passed the uncategorized heuristics), vxsure walks the configured policy entries for a **category** match: top to bottom, the first entry whose **Threatful Categories** list includes any category already on the connection blocks immediately. This check requires no DNS lookup at all — it only needs the categorization the connection already carries.
3. Next, vxsure walks the same policy entries for a **request type** match: the first entry whose **Threatful Requests** list includes a Request Type label already on the connection blocks immediately. Like the category check, this needs no DNS lookup.
4. Next, for entries that specify a **DNSBL Domain**, vxsure appends that suffix to the request's hostname and resolves it — the classic DNS-blacklist lookup pattern. The resulting address (or a direct match against the destination's own resolved address, or a reverse-DNSBL answer) is compared to the entry's **Blocked IP addresses** list; a match blocks the connection. A DNSBL lookup that fails outright is itself treated as an answer of `0.0.0.0` — so if an administrator wants a failed lookup to count as a block, `0.0.0.0` needs to be explicitly included in Blocked IP addresses.
5. Finally, vxsure resolves the destination's own address record and checks it two ways: against the entry's **Blocked IP addresses** list directly, and — via GeoIP lookup on that address — against the entry's **Threatful Countries** list. The first entry to produce a block in this pass wins.
6. Whichever pass produces the block, vxsure serves the entry's configured block **Template** (or a default template if none is set) with an HTTP 451 response, and closes the connection to the destination rather than allowing it to proceed.
7. The whole module — heuristics and every policy entry — is skipped entirely for a connection whose Access restrictions entry granted it a bypass for this section, and for requests destined at vxsure's own management interface.

## What it does and does not do

Does:

- Blocks known-malicious and unauthorized destinations by category, by country, and by classic external DNS blacklist lookup, before any content is fetched from them.
- Runs structural heuristics (hostname length, homograph detection, unusual host count under one domain) against destinations that have no category yet, closing the gap a category feed alone leaves open for brand-new malicious domains.
- Blocks with an HTTP 451 response and the configured block template, and treats a failed DNSBL lookup as an explicit `0.0.0.0` result rather than silently allowing the connection through.
- Can be bypassed selectively, per connection, via a matching Access restrictions entry — so a trusted user or diagnostic workflow can skip this section while everyone else continues to be checked.

Does not:

- Does not run its policy entries at all until the uncategorized-domain heuristics have had their say, for a destination with no category yet.
- Does not require a DNS lookup for a category or request-type match — those are the fastest and cheapest checks in the sequence, and are tried first for that reason.
- Does not treat every check as independent: within each pass (category, request type, DNSBL, IP/country), the first entry that triggers a block wins, and entries below it in that same pass are not reached for that decision.

## Schema Fields

### Global fields

- **Enabled** (`enabled`) — master switch. Off: DNSBL, category, country, and IP checks in this section are all skipped. On: uncategorized-domain heuristics run first, then the policy entries.
- **Maximum Permissible Unique Hosts In An Uncategorized Domain** (`limit`) — before any policy entry runs, blocks hosts under an uncategorized registered domain once the number of distinct hosts seen under that domain exceeds this value.
- **Maximum Permissible Host Name Length In An Uncategorized Domain** (`namelegth`) — before any policy entry runs, blocks a host under an uncategorized domain whose hostname label exceeds this length.
- **Block Homograph based Uncategorized Domain** (`homograph`) — when on, blocks a host under an uncategorized domain whose registered domain contains confusable (lookalike) characters, a common phishing technique for imitating a trusted brand's domain.

### DNS and IP Black Listing Policies entry

- **Enabled** (`enabled`) — disabled entries are skipped in every pass.
- **Comment** (`comment`) — notes for the administrator; also used as the block reason when the entry triggers via the category or request-type check.
- **Threatful Categories** (`bl_categories`) — blocks when the connection's website categories include any listed value. No DNS lookup; the first matching entry in this pass wins.
- **Threatful Requests** (`bl_requests`) — blocks when the connection's Request Types include any listed value. No DNS lookup; the first matching entry in this pass wins.
- **Threatful Countries** (`bl_countries`) — after the destination's address record resolves, blocks when the GeoIP country of that address is in this list. Evaluated in the IP-check pass, alongside Blocked IP addresses.
- **DNSBL Domain** (`domain`) — the suffix appended to the request's hostname for a DNSBL lookup. For example: an entry with `.in.dnsbl.org` set here checks `somehost.example.com.in.dnsbl.org`. Leave blank on an entry that only uses category, request, country, or direct-IP checks.
- **Blocked IP addresses** (`badips`) — addresses (single, comma-listed, or hyphen-ranged) that count as a match, compared against the destination's own resolved address, a DNSBL lookup's answer, or a reverse-DNSBL answer. A failed DNSBL lookup is itself treated as `0.0.0.0` — include that address here to have lookup failures counted as a block.
- **Template** (`templ`) — the block page shown when this entry triggers. Left blank, a default template is used; for a request-type match, the specific matching label may be appended to help the block page explain why.

## Examples

### Blocking a known-malware category without any DNS lookup

- **Policy entry:** Threatful Categories includes `Malware`.

For example: any connection whose destination is already categorized as Malware is blocked immediately with the HTTP 451 response and this entry's template — no DNSBL lookup is performed for that decision, because the category check alone was enough.

### Classic DNSBL lookup against an external blocklist

- **Policy entry:** DNSBL Domain `.in.dnsbl.org`, Blocked IP addresses `0.0.0.0,127.0.0.1-127.0.0.6`.

For example: vxsure looks up the destination hostname under that DNSBL suffix; if the resolved answer falls in the blocked range — including `0.0.0.0`, which is what a failed lookup itself resolves to — the request is blocked before vxsure ever fetches it.

### Catching a brand-new, not-yet-categorized phishing domain

- **Global field:** Maximum Permissible Host Name Length In An Uncategorized Domain set to a modest value.
- **Situation:** a destination with no category yet, and a hostname label longer than that value.

For example: a newly-registered phishing domain using an unusually long, randomly-generated hostname label is blocked by the length heuristic alone, before it has ever been categorized by any external feed — closing exactly the gap that pure category-based blocking would leave open on day one of that domain's use.

### Letting a trusted diagnostic workflow skip this section

- **Access restrictions entry:** Access right **Allow bypassing** granted, with **DNS Blacklist** included in that entry's Bypass modules.

For example: a helpdesk workflow that deliberately needs to reach a destination this section would otherwise block — to confirm what a blocked destination actually serves — can be scoped a bypass for this module specifically, while every other user continues to have their traffic checked normally.

## How to verify

1. Request a known-listed or deliberately test-blocked destination and confirm the HTTP 451 block page is served.
2. Check the debug response header this section adds (visible when debugging headers are sent to the client) — it names the category, the matching request-type label, the DNSBL host or IP that matched, or the specific heuristic reason.
3. Check **Reports → Detailed logs** for an entry showing this section as the filtering reason, and read its recorded detail to confirm which pass (heuristic, category, request, DNSBL, or IP/country) actually produced the block.
4. If a category or country block was expected but did not fire, confirm the destination's own categorization or resolved address first — this section can only act on categories and addresses that are already available to it.
