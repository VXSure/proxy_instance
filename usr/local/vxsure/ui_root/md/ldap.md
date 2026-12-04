# Integrate LDAP (Product Knowledge Base)

## Overview

**Integrate LDAP** loads users and groups from Active Directory or OpenLDAP into an in-memory cache, so vxsure can recognize directory identities — the foundation for regulating web access by role or group membership rather than by IP address alone. That cached identity is what feeds Access restrictions' **LDAP Profiles** match field, LDAP-based sign-in, and every downstream policy that needs to tell one user or group apart from another.

A background sync keeps the cache current: on a timer, and whenever the configuration changes. Every enabled, valid **LDAP servers** entry connects, searches for users, and contributes its results to the shared cache of identities and group lists that everything else checks against.

## How it works — step by step

### Background sync — every valid server contributes, on every cycle

1. On a timer, and whenever configuration changes, vxsure walks **every** enabled **LDAP servers** entry — not just the first one.
2. An entry is skipped for this cycle if it's disabled, or if it fails validation (see "What makes an entry valid" below).
3. Each valid entry connects (or reuses an existing pooled connection), runs a paged search for users, and adds its results into the shared cache.
4. **All successful servers contribute in the same cycle** — this is not a first-match-wins mechanism. If you have two directory servers configured, both populate the cache together.
5. If the section's global **Enabled** is off, the entire cache is cleared and every server connection is closed — LDAP sign-in and LDAP Profiles matching behave as though no directory were configured at all until it's turned back on and a sync completes.

### What makes an entry valid

An **LDAP servers** entry only participates in sync and sign-in once it has: a non-zero **Ldap Port**, a **Ldap Basedn**, a **Ldap Domain**, and at least one **Login Attributes** value. If **Host Name** is set, it must also exactly equal this appliance's own hostname — otherwise the entry is treated as invalid on this node (useful for pinning one directory entry to one specific proxy in a multi-node deployment, so it doesn't try to connect from every node). An invalid entry is skipped silently: it won't appear under LDAP Entries, and it plays no part in sign-in.

### Login caching and the default domain suffix

1. Each cached login is stored as `LOGIN@domain`, uppercased.
2. If a directory attribute's value already contains an `@`, it's cached as-is (uppercased). If it doesn't, vxsure appends a default domain suffix.
3. That default domain suffix comes from the **first valid entry, in list order,** whose **Ldap Domain** is set — not necessarily the entry that matched the user. If you have multiple servers, list the one whose domain should be the fallback for bare usernames first.
4. **At sign-in:** when a user types a bare username with no `@` (for example, `jane`), vxsure appends the default domain suffix, uppercases the result, and looks it up in the cache (for example, `JANE@CORP.EXAMPLE.COM`). If the user includes their own domain (`jane@other.com`), that domain is used for the lookup instead, matched against whichever server entry's Ldap Domain corresponds to it.
5. **Cache miss:** if the computed key isn't found in the cache, vxsure makes an on-demand, single-user lookup against the directory before giving up — this covers a user who was created in the directory after the last full sync.

### Authentication — first matching server wins, and the loop stops there

When a user signs in, vxsure looks for an **LDAP servers** entry whose domain (and, if set, base DN) matches the credentials being authenticated, connects to it, and attempts a bind with the supplied username and password. The very first entry that produces either a successful bind or a definite credential failure stops the search — later matching entries are never tried once one of those two outcomes occurs. In practice this means: if two configured servers could both plausibly match a login, only the first one in list order that gives a conclusive answer is ever actually contacted for that attempt.

### Building each user's group list for LDAP Profiles

For each cached user, vxsure builds a group list from two sources combined: the values of the attributes listed under **Group Identifier** (commas within a value are replaced with spaces), plus the organizational-unit (OU) components taken from the user's own directory DN (also with commas replaced by spaces). This combined, de-duplicated list is exactly what Access restrictions' **LDAP Profiles** field performs an exact-string match against.

::: note
**Ldap Group Filter** is present in the configuration and can be edited, but it is not currently used anywhere in the search that builds this group list — group membership comes entirely from the Group Identifier attributes on user entries and from OU components of the user's DN. Leaving it at its default has no effect on runtime behavior.
:::

## Schema Fields

### Global

- **Enabled (`ldap_enabled`)** — master switch. Off: the cache is cleared and every server connection is closed; nothing here participates in sign-in or LDAP Profiles matching. On: the background sync runs and populates the cache for the entries below.

### LDAP servers entry (subsection)

- **Enabled (`enabled`)** — this entry is skipped for sync and sign-in when off.
- **Comment (`comment`)** — administrator note.
- **Host Name (`ldaphost`)** — if set, must exactly equal this appliance's own hostname, or the entry is invalid on this node. Leave blank for an entry that should be valid on every node.
- **Ldap FQDN\IP (`ldapip`)** — the directory server's address, as an FQDN, or as `FQDN\IP` (a backslash followed by a literal IP) when a Kerberos/keytab script specifically needs the IP form. Required.
- **Ldap Port (`ldapport`)** — TCP port for the directory connection; typically `389` for plain LDAP or `636` for LDAPS. Must be greater than `0` for the entry to be valid.
- **Use SSL (`ldapssl`)** — connect over LDAPS (encrypted) instead of plain LDAP. Without a CA certificate configured for LDAP, an LDAPS connection still proceeds but without verifying the directory server's certificate — supply a CA certificate for a properly verified connection.
- **Ldap Bind Method (`ldapmethod`)** — Simple, NTLM, or Negotiate. Simple binds with a username and password (the service account for search, or the signing-in user's own credentials at sign-in). NTLM and Negotiate are available depending on platform and build support; where unavailable, the bind falls back to Simple regardless of this selection.
- **Query Record Limit (`ldaplimit`)** — page size used for the bulk sync search, and the upper bound on results for any single search. A single-user lookup (used for a cache miss at sign-in) temporarily uses a limit of `1` regardless of this setting.
- **Ldap User Filter (`ldapuserfilter`)** — an LDAP filter fragment combined with a per-attribute test built from Login Attributes, used both for the full sync and for single-user lookups.
- **Ldap Group Filter (`ldapgroupfilter`)** — stored in configuration but not used in the current search logic that builds group lists; group membership comes from Group Identifier attributes and DN-derived OU components instead. Setting it has no effect on behavior.
- **Ldap Username (`ldapusername`)** / **Ldap Password (`ldappassword`)** — the service account used to bind for directory search. May be left blank on a directory that allows anonymous bind. Store the password using the Encrypt Password utility, never as plain text — an entry whose stored password fails to decrypt is treated as invalid.
- **Ldap Basedn (`ldapbasedn`)** — the base DN to search under; the entire subtree beneath it is searched. Required for a valid entry.
- **Ldap Domain (`ldapdomain`)** — the domain suffix appended to logins that arrive with no `@`, and the key used to route a sign-in to the right server when more than one directory is configured. Required for a valid entry. The first valid entry's domain (in list order) becomes the default suffix used when nothing else identifies which domain a bare username belongs to.
- **Login Attributes (`ldaploginattr`)** — one or more directory attributes used as login identifiers (for example, `sAMAccountName`, `UserPrincipalName`, or `uid`). At least one is required for a valid entry. Each is cached as `LOGIN@domain`, uppercased.
- **Group Identifier (`ldapgroupid`)** — one or more attributes read from each user entry and merged into that user's cached group list (for example, `memberOf` or `member`). Combined with the user's DN-derived OU components, this produces the exact strings Access restrictions' LDAP Profiles field matches against.

## Examples

### Syncing an Active Directory server

- **Configuration:** Enabled TRUE; one LDAP servers entry — Ldap FQDN\IP `dc01.corp.example.com`, Ldap Port `389`, Ldap Basedn `DC=corp,DC=example,DC=com`, Ldap Domain `corp.example.com`, Login Attributes `sAMAccountName`, Group Identifier `memberOf`.
- **Result:** after the next sync cycle, keys such as `JDOE@CORP.EXAMPLE.COM` appear under LDAP Entries, each with a group list built from that user's `memberOf` values (commas replaced with spaces) — ready to reference in Access restrictions' LDAP Profiles field.

### A bare username picks up the default domain

- **Configuration:** the entry above is the first valid entry in the list, so `corp.example.com` is the default domain; a user signs in simply as `jane`, with no `@` in what they typed.
- **Result:** vxsure looks up `JANE@CORP.EXAMPLE.COM` in the cache. Access restrictions' LDAP Profiles field must reference this same uppercased, domain-qualified form to match this user by login rather than by group.

### Granting access by cached group membership

- **Configuration:** an Access restrictions Allow-list entry sets LDAP Profiles to the exact group string taken from a user's `memberOf` values (spaces, not commas).
- **Result:** once the user has signed in and their identity is known to vxsure — whether from a prior authentication or from Kerberos/SSO — the entry matches on the pass that re-checks Access restrictions with credentials present, because the user's cached group list contains that exact string.

### Section disabled

- **Configuration:** global Enabled set to FALSE.
- **Result:** the cache is cleared immediately; LDAP-based sign-in fails, and Access restrictions' LDAP Profiles field never matches any user — cached or not — until the section is re-enabled and a sync completes.

## How to verify

1. Open **LDAP Entries** to see the users and groups currently cached from your directory servers. Use its Refresh option to force a re-sync rather than waiting for the next scheduled cycle — the page waits a few seconds, then reloads.
2. Sign in from a test client and confirm the resulting username and group list look correct wherever they're logged.
3. Cross-check the group strings suggested in Access restrictions' LDAP Profiles picker against what you see under LDAP Entries — they should be exact matches, spaces rather than commas.
4. If a directory server never appears to sync, double-check Ldap Basedn, Ldap Domain, and Login Attributes are all set (an entry missing any of these is silently invalid), and — in a multi-node deployment — that Host Name, if set, matches this appliance's own hostname.
