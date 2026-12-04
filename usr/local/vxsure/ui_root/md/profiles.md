# Access Profiles (Product Knowledge Base)

## Overview

**Access Profiles** is vxsure's content-policy engine — the section that decides *what* an already-connected client may fetch. **Access restrictions** decides *whether* a client may connect to vxsure at all; Access Profiles only ever sees connections that have already been let through. This is the section a security administrator uses to actually block phishing, malware, data exfiltration, and general misuse of web access, because it is the one place that pulls together every other signal — who the user is, what time it is, what kind of request or response this is, and what category the destination belongs to — into a single Allow/Deny decision.

Access Profiles reads labels produced by other sections (Time Profiler, Request Types, Response Types, domain Categories, and the User-Groups built by Access restrictions), and can add its own **Profile** labels on top. Every entry that matches also sets an **Action**: ALLOW, DENY, DO NOT BYPASS, or INHERIT.

**The single most important fact about this section:** unlike Access restrictions (first match in a list wins), Access Profiles evaluation is **cumulative**. Every enabled entry — in both Default Policies and Secondary Policies — is tested in order, and every one that matches is applied. A later entry can add to, remove from, or override what an earlier entry set. This means a broad DENY early in the list is not necessarily final: a later, more specific ALLOW can still override it. The reverse pattern — a broad ALLOW being narrowed by a later DENY — also works, but the practical, recommended shape almost always runs the other way: deny broadly first, then carve out specific exceptions after.

## How it works — step by step

1. At the start of evaluation for a connection, its running Action is set to ALLOW and its Profile labels are cleared and rebuilt from scratch — nothing carries over from a previous pass.
2. vxsure walks **Default Policies** top to bottom. Every enabled entry whose match fields all fit the connection is applied — not just the first one.
3. vxsure then walks **Secondary Policies** top to bottom, using the same cumulative rule. Because Default Policies has already run, a Secondary Policies entry can match on Profile labels that a Default Policies entry just added.
4. For each entry, in order, gates are tested: which appliance instance the entry applies to (for a multi-node deployment sharing one configuration), the Profiles already on the connection, the Time Schedule already on the connection, the website Categories, the Request Types, the User-Groups, and the Response Types. Every non-blank gate on the entry must fit the connection or the entry is skipped entirely — it contributes nothing and moves on to the next entry.
5. One gate deserves special attention: **Response Types**. Response Types can only be known once the destination has actually replied, so an entry that sets a Response Types gate is skipped for the initial request-time pass and only takes effect once a real response exists. This is why the same connection is evaluated by Access Profiles more than once: once at request time (before the destination is even contacted) and again after the response headers — and, in some configurations, the response body — arrive.
6. Once an entry's gates all fit, vxsure applies its effects in order: first it adds any labels listed in **Added Profiles**, then it removes any labels listed in **Removed profiles** (so an entry can add a label and remove a different one in the same pass, but cannot remove a label it just added on the same entry). Finally, if the entry's Action is not INHERIT and differs from the connection's current Action, the connection's Action is updated to the entry's Action.
7. INHERIT is the "label only" action — it lets an entry add or remove Profile labels for later entries to match on, without touching the Allow/Deny outcome itself.
8. After every entry in both Default Policies and Secondary Policies has been tested, vxsure looks at the connection's final Action. If it is ALLOW, the connection proceeds and every downstream section (HTTPS Inspection, filters, DLP, antivirus, and so on) sees the final set of Profile labels. If the final Action is DENY or DO NOT BYPASS, the connection is blocked with an HTTP 451 response and the matching entry's Comment is shown as the block reason.
9. DENY and DO NOT BYPASS are not the same strength of block. A DENY can be "soft": if Access restrictions granted the connection the **Allow bypassing** right, vxsure can offer (or already have honored) a temporary bypass cookie that lets the user click through the block page and continue for a limited time. DO NOT BYPASS is a hard block — no bypass cookie is offered or honored, regardless of what Access restrictions granted.

## What it does and does not do

Does:

- Builds the connection's Profile labels by combining Added Profiles and Removed profiles across every matching entry, in order.
- Sets and can repeatedly change the connection's Action (ALLOW / DENY / DO NOT BYPASS) as later entries match, with INHERIT leaving the current Action untouched.
- Blocks the connection with an HTTP 451 response when the final Action is not ALLOW, honoring a bypass cookie only for a soft DENY.
- Matches on User Groups, Request Types, Response Types, Categories, Time Schedule, and its own Profile labels — singly or in any combination on one entry.

Does not:

- Does not decide whether a client may connect at all — that is Access restrictions, which always runs first.
- Does not stop at the first match — every enabled entry in both policy lists is tested, unlike Access restrictions' first-match-wins model.
- Does not itself resolve a User Agent, MIME type, or category — those labels come from Request Types, Response Types, and the categorization engine respectively; Access Profiles only matches on labels those sections have already produced.

## Schema Fields

### Entry fields (shared by Default Policies and Secondary Policies)

- **Enabled** (`enabled`) — disabled entries are skipped entirely; they never match and never affect the connection.
- **Comment** (`comment`) — free text describing why the entry exists; also shown to the user as the block reason if this entry's Action sets DENY or DO NOT BYPASS.
- **Trace Entry** (`profile_tracing`) — when on, vxsure writes a native log line every time this entry adds or removes a Profile label; meant to be switched off again once testing is done.
- **Proxy instance** (`proxyhost`) — a regular expression matched against this appliance's own hostname, for deployments where several instances share one configuration but should apply different entries. Leave blank to apply on every instance.
- **Applicable Profiles** (`profiles`) — restricts the entry to connections that already carry one of the listed Profile labels (from an earlier entry in this same pass, or an earlier section). A `!` prefix negates a value. Leave blank to ignore this gate.
- **Time Schedule** (`time_profiles`) — restricts the entry to connections already carrying a matching label from Time Profiler. Same blank/negation rules as Applicable Profiles.
- **User Groups** (`user_groups`) — restricts the entry to connections that already carry one of the listed User-Groups from Access restrictions. If this field is set but the connection has no User-Groups at all (an anonymous connection), the entry is skipped — but setting this field never by itself forces a login prompt.
- **Request Types** (`req_types`) — restricts the entry to connections already carrying a matching label from the Request Types section.
- **Categories** (`web_categories`) — restricts the entry to connections whose website category (and, when referer categorization is enabled, referer category) matches one of the listed values. A connection with no category yet is treated as uncategorized for this test.
- **Response Types** (`res_types`) — restricts the entry to connections already carrying a matching label from the Response Types section. If this field is set, the entry is skipped until a response actually exists, and is also skipped for a response that is confirmed empty (not chunked, with a Content-Length of zero).
- **Action** (`action`) — ALLOW, DENY, DO NOT BYPASS, or INHERIT. Only takes effect (changes the connection's running Action) when it differs from the current Action and is not INHERIT.
- **Added Profiles** (`add_profiles`) — Profile labels appended to the connection when this entry matches; a label already present is not duplicated.
- **Removed profiles** (`remove_profiles`) — Profile labels removed from the connection when this entry matches, applied after Added Profiles on the same entry; removing a label that is not present has no effect.

### Subsections

- **Default Policies** — evaluated first, for every connection, on every pass.
- **Secondary Policies** — evaluated after Default Policies, using the Profile labels and Action Default Policies left behind. This is the natural home for scoped exceptions layered on top of a broad Default Policies DENY.

## Examples

### Org-wide deny with a scoped exception (the standard shape)

- **Default Policies:** one entry, all match fields blank, Action **DENY**, Comment "Internet access requires an approved exception."
- **Secondary Policies:** one entry below it, User Groups set to a specific department's group and Request Types set to a specific label, Action **ALLOW**.

For example: an organization denies general web access by default, then a Secondary Policies entry allows the Finance User-Group to reach a Request Types label built for the company's banking portals. Anyone not in that group, or in that group but requesting something outside that label, stays denied — because the Secondary Policies entry's gates simply don't fit them, and the Default Policies DENY they already picked up is never overridden.

### Label now, decide later

- **Default Policies:** an entry with User Groups set to a Guest User-Group, Added Profiles `guest-traffic`, Action **INHERIT**.
- **Secondary Policies:** an entry with Applicable Profiles `guest-traffic`, Categories set to a risk-relevant category, Action **DENY**.

For example: guests are labeled `guest-traffic` early without changing the Allow/Deny outcome yet, and a later entry uses that Profile combined with a category match to make the actual blocking decision — keeping the labeling logic and the blocking logic in separate, individually readable entries.

### Combining Request Types and Response Types

- **Secondary Policies:** one entry with Request Types set to a broad "video destination" label, Action **ALLOW**; a second entry below it with the more specific "video playback" label, Action **DENY**.

For example: this lets an administrator permit browsing and searching a video destination while still blocking actual video playback — something a single, flat category allow/deny cannot express, because it depends on Request Types distinguishing the general destination from the specific playback action, and on Access Profiles being able to act on both labels independently.

### Soft deny vs. hard deny

- **Default Policies:** an entry matching an uncategorized destination, Action **DENY**.
- **Secondary Policies:** an entry matching a known-malicious category, Action **DO NOT BYPASS**.

For example: a user hitting the uncategorized-site DENY, if their Access restrictions entry granted the Allow bypassing right, can click through on a bypass cookie and continue temporarily. A user hitting the malicious-category DO NOT BYPASS entry gets no such option, regardless of what rights their Access restrictions entry granted.

## How to verify

1. Turn on **Trace Entry** on the entry you expect to match, then generate a matching request. **Reports → Detailed logs** should show the added or removed Profile labels for that entry.
2. Confirm the final Profile labels and Action recorded against the request in **Reports → Detailed logs** — if a label you expected is missing, check whether an earlier entry's gates actually fit the connection, since a skipped entry contributes nothing.
3. To confirm cumulative behavior, deliberately place a DENY entry in Default Policies and a narrower ALLOW entry below it in Secondary Policies; verify the connection is allowed, not blocked, when it matches the narrower entry — this is the behavior that most clearly distinguishes Access Profiles from Access restrictions.
4. For a Response Types-gated entry, confirm it has no effect at request time and only takes effect once a real response exists; test with a destination that returns a very small or empty body to check the Content-Length-zero exception.
5. When a block is unexpected, check the Comment recorded as the block reason and the Action (DENY vs. DO NOT BYPASS) — a DO NOT BYPASS block will not respond to a bypass cookie even for a user who otherwise has the Allow bypassing right.
