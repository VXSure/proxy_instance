# Documentation index (Product Knowledge Base)

## Overview

This is the starting point for vxsure's product documentation. Each linked page covers one Web UI configuration screen, or — for a handful of pages, marked below — a topic that spans several screens at once.

## Start here

- [Installation and setup](installation-and-setup.md) — getting a vxsure appliance running for the first time.
- [Browser configuration](browser-configuration.md) — pointing client browsers at vxsure once it's running.
- [Architecture and request pipeline](architecture.md) — what actually happens to a request, step by step, as it passes through vxsure.
- [Access restrictions](access.md) — deciding who may connect at all; usually the first policy screen to configure.

## Infrastructure and access

- [Access restrictions](access.md)
- [Network settings](network.md)
- [System configuration](general.md)
- [Integrate LDAP](ldap.md)
- [HTTPS Inspection](sslcert.md)
- [Proxy chain](forward.md)
- [FTP browsing](ftp.md)
- [Subscription](subscription.md)
- [SSqore](ssqore.md)

## Policies and profiles

- [Access Profiles](profiles.md)
- [Speed Limits](limits.md)
- [Request Types](reqProfiles.md)
- [Response Types](respProfiles.md)
- [Time Profiler](timeProfiles.md)
- [Templates](templates.md)
- [Application Signatures](applicationSignatures.md)
- [Content Signatures](contentSignatures.md)
- [Suggested Profiles](buitins.md)
- [Categorize Web-Sites](category-editor.md)

## Filtering and privacy

- [Cookie filter](cookies-filtering.md)
- [Header filter](header-filtering.md)
- [Text analyzer](keywords-filtering.md)
- [DNS Blacklist](dnsbl.md)
- [Redirect](redirect.md)
- [Content modifier](rewrite.md)
- [Elevated Privacy](elevated.md)
- [External applications](external.md)

## Performance

- [Caching](cache.md)
- [Prefetching](prefetch.md)

## Security scanners

- [Clam antivirus](clamav.md)
- [SqScan](sqscan.md)
- [Image analyzer](imgfilter.md)
- [DLP](dlp.md)
- [ICAP](icap.md)

## Known gaps

- **WCCP** (transparent redirection) does not yet have a dedicated page in this documentation set. See [Browser configuration](browser-configuration.md) for how transparent deployment fits in generally.
- A few broader topics — authentication end-to-end, day-to-day logging and troubleshooting, the full set of cloud/categorization feeds, and appliance service management — aren't split out into their own pages yet. Where relevant, the pages above cover the parts of those topics that touch their own screen; ask your vxsure support contact if you need something not yet covered here.
