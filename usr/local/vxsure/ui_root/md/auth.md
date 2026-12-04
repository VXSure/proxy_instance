# Authentication (Product Knowledge Base)

## Overview

vxsure does not have one single "Authentication" section in the Web UI — identity is established through switches and fields spread across other sections, mainly **Access restrictions** and **Integrate LDAP**, plus the appliance's own credential validation and a short-lived cache. This page pulls those pieces together into one view of how vxsure turns an anonymous connection into a named user.

Identity matters because most of what vxsure does downstream depends on it: **Access Profiles**, **DLP**, and every rule that matches on **User-Groups** or **LDAP Profiles** only work once a username (or at least a User-Groups set) is attached to the connection. Without any authentication at all, vxsure still works perfectly well by IP address or listener — but every connection looks the same to policy, Detailed logs show no username, and per-user or per-group rules simply have nothing to match against.

Authentication switches live on an Access restrictions entry: **Kerberos / SSO** is a single global switch, **System authentication** is a per-entry switch, and a fixed **User name / Password** pair is a per-entry fallback. See the Access restrictions topic for the full entry-matching walk; this page focuses on identity itself — what each mechanism proves, in what order vxsure tries them, and what happens once identity is known.

::: note
Get IP-based access working first (an Access restrictions Allow entry with no identity requirement), confirm it, and only then layer authentication on top. Debugging a broken Allow list and a broken login prompt at the same time is much harder than debugging them one at a time.
:::

## Three ways vxsure learns who is asking

### 1. Kerberos / SSO — silent, ticket-based

A global switch in Access restrictions. When it is on and a valid Kerberos keytab is installed on the appliance at startup, vxsure can offer Negotiate authentication to the browser. A domain-joined browser answers automatically with a ticket it already holds — the user never sees a login box, and never types a password into vxsure at all. The username vxsure records comes straight from the ticket. This only works for clients whose domain matches the one the appliance's keytab was issued for.

### 2. System authentication — prompted, appliance-checked

A per-entry switch. The browser is challenged for a username and password (a proxy credential prompt, or a Web UI login box). vxsure then validates the credentials itself, trying three checks in a fixed order and stopping at the first one that returns a definite success or a definite failure:

1. **Password cache** — a short-lived record of recently validated logins, so the same user is not re-checked against the next two methods on every single request.
2. **PAM** — the appliance's own local operating-system account check, independent of any directory server.
3. **LDAP bind** — attempted only when Integrate LDAP is configured and vxsure already knows which directory entry this login belongs to; it binds to the directory using the password the browser supplied.

### 3. Entry User name / Password — fixed, entry-checked

A per-entry fixed pair, used only when neither Kerberos / SSO nor System authentication applies to that entry. Both sides — the entry's stored value and the credential the browser sends — are compared as exact, literal strings; there is no regular expression and no directory lookup involved. Reasonable for a single lab or test account; does not scale to a real user population, since every credential change means editing the entry by hand.

## How it works — step by step

1. **Where this sits in the pipeline.** Authentication runs after Time Profiler and Request Types have already tagged the request, but before Speed Limits and the content-inspection filters. Nothing further down the pipeline sees the connection until identity (or the deliberate absence of it) is resolved.
2. **Access restrictions finds a candidate entry.** The Allow (or Deny) list is walked top to bottom, and the first entry whose non-identity fields already fit the connection — IP, Interface, Profiles, and so on — is the one that will decide whether identity is even needed.
3. **If that entry requires identity**, vxsure does not decide the connection's fate yet. It requires identity when Kerberos / SSO is globally on and has not yet succeeded for this connection, when System authentication is on for this entry, or when a User name is set on this entry. Depending on which of those applies, vxsure either issues a silent Kerberos challenge (invisible if the browser already holds a valid ticket) or an explicit credential prompt.
4. **The browser answers.** For Kerberos / SSO, the ticket is validated against the installed keytab and the username comes from the ticket. For System authentication, vxsure runs the password cache → PAM → LDAP bind sequence described above. For a fixed entry, the Basic credentials the browser sends are compared literally against User name and Password.
5. **Once identity is known, Access restrictions re-checks the same list with that identity now available.** This matters specifically for entries that only test **LDAP Profiles** — on the very first, identity-less pass such an entry has nothing to test and cannot match; it only gets a real chance once a username (and the directory groups behind it) exists.
6. **The winning entry's Access rights, Bypass skips, and User-Groups are attached to the connection.** From this point on, every section that matches on User-Groups, LDAP Profiles, or username sees this identity — not just Access restrictions itself.
7. **The username is written into Detailed logs** for the request, regardless of which of the three mechanisms produced it.

## Schema Fields

These fields live on Access restrictions entries; they are gathered here because together they define what "authentication" means for a given entry.

- **Kerberos / SSO (`ntlm_authentication`)** — global. On, with a valid keytab installed at startup, offers Negotiate on entries that need identity. On without a valid keytab has no effect — Negotiate is silently never offered, and matching falls through to whatever else the entry specifies. Off never offers Negotiate.
- **System authentication (`pamauth`)** — per entry. On challenges the browser and validates via password cache, then PAM, then LDAP bind; while this is on, the entry's own Password field is never read. Off means identity for this entry comes from Kerberos / SSO (if globally on), from the entry's own User name/Password pair, or the connection remains anonymous if both are blank.
- **User name (`username`)** — per entry; its meaning depends on System authentication. With System authentication on, it is a regular expression tested against the login that authentication has already produced — it restricts *who may use this entry*, it does not itself check a password. With System authentication off, it is an exact literal string, paired with Password.
- **Password (`password`)** — per entry, read only when System authentication is off; an exact literal string.

Related fields outside the Access entry itself:

- **Integrate LDAP → LDAP servers** — the directory connection used both for LDAP bind (the last step of System authentication) and to populate the group data that **LDAP Profiles** and User-Groups matching depend on elsewhere. These are two separate checks over the same connection: a successful LDAP bind only proves the password is correct — it says nothing on its own about which entries the user's group membership then matches.
- **Reports → Password Cache** — view, and clear, the currently cached successful and failed login attempts.

## Kerberos / SSO in depth

- **Purpose.** No login box for domain-joined browsers — the browser proves identity to vxsure using a ticket it already obtained from the domain controller, entirely behind the scenes.
- **Preconditions.** A valid Kerberos keytab must be installed on the appliance before the daemon starts; the appliance's domain name resolution must be set up correctly; and clients' browsers must be configured (or already default) to offer Negotiate to this proxy.
- **The failure mode to know.** A missing or invalid keytab produces no error anywhere in the Web UI — the global switch simply has no practical effect. Clients fall through silently to whichever fallback the matching entry provides (System authentication, a fixed User name/Password, or an outright deny if the entry required identity and offers no fallback at all).
- **Interaction with licensing.** An expired appliance subscription can stop certain licensed modules (such as Application Signatures and cloud categorisation) from processing a request further, but it does not itself affect Kerberos / SSO's ability to authenticate the user — those are independent checks.

For example: once Kerberos / SSO is switched on and the keytab is valid, a domain-joined workstation browses through vxsure with no visible login prompt at all, and its domain username shows up in Detailed logs from the very first request.

## System authentication in depth

- The three checks — password cache, PAM, LDAP bind — always run in that fixed order for a given challenge, and vxsure stops at the first one that returns a definite result. A definite failure at one step is not passed through to the next step; only a "not applicable" result (for example, no LDAP configured) moves on.
- The **password cache** exists purely to avoid re-running PAM/LDAP on every request from an already-validated user. Cache entries expire after a configured window and are visible — and clearable — under **Reports → Password Cache**. Clearing the cache after fixing a password or a directory issue is a standard first step, since a stale cached failure would otherwise keep blocking an already-corrected login until it naturally expires.
- **PAM** validates against the appliance's own local operating-system accounts, completely independent of any directory server — useful for a small number of local/admin accounts, or as a stopgap while LDAP is still being configured.
- **LDAP bind** is only attempted once Integrate LDAP is configured and vxsure already knows which directory entry this login corresponds to. It is a password check only — a successful bind does not, by itself, decide which Access entry or which Access Profile then applies; that still depends on the User-Groups and LDAP Profiles matching described for Access restrictions.
- While System authentication is on for an entry, that entry's own Password field is never consulted — only User name, and only as a regular-expression filter on the already-authenticated login.

## Credential prompts — when a user sees a login box

vxsure challenges for credentials only when the entry that already matches by IP, Interface, or Profiles also needs identity: Kerberos / SSO is globally on and no valid ticket has been presented yet, or System authentication is on for that entry, or that entry has a User name set. If none of those apply — the entry matches purely by IP, Interface, or Access Profiles — the connection proceeds anonymously: no prompt, and no username recorded in the logs.

Two mechanisms surface differently to the user:

- On ordinary proxy traffic, vxsure answers with a proxy authentication challenge; on traffic aimed directly at the appliance, such as the Web interface, it can answer with a similar direct authentication challenge instead. Either way, the browser's own native credential dialog appears — this is not a page vxsure renders itself.
- Kerberos / SSO, when it succeeds, produces no visible prompt at all.

## Username without a prompt

Besides a successful System authentication challenge, vxsure can also attach a username with no prompt shown to the user at all:

- Kerberos / SSO succeeds silently, as described above.
- An IP-to-user mapping is already known for the connection (for example, from a VPN client whose identity was established elsewhere).
- The client's browser already sent matching Basic credentials for a fixed User name/Password entry, so no separate challenge is needed on this particular request.

In every case the resulting username appears in Detailed logs exactly as if a prompt had been shown, and any **Add to User-Groups** value on the matching entry is layered on top of it for downstream policy.

## Common problems

- **Repeated login prompts.** Confirm Kerberos / SSO is actually enabled and the keytab is present and valid; check that the appliance's clock is not skewed relative to the domain controller, since Kerberos tickets are time-sensitive and skew alone can cause silent, repeated failures. Clearing Password Cache is worth trying if a stale failed attempt appears to be getting replayed.
- **A user is denied even though their login clearly succeeded.** Identity resolved correctly, but no Access entry actually matches this user's IP, Interface, LDAP Profiles, or User name once identity is known. Walk the Allow list top to bottom exactly as described for Access restrictions — a broader entry positioned above the one you expect can still be intercepting the connection.
- **PAM keeps failing for a known-good account.** Confirm the account is actually usable for a login on the appliance itself, not only for some other interactive purpose elsewhere — a valid desktop account is not automatically a valid PAM account on this appliance.
- **LDAP-based logins fail even though PAM succeeds.** Confirm Integrate LDAP is actually configured, the directory server is reachable, and the user's entry has already been synced — a missing directory sync looks identical to a bad password from the browser's point of view, and is a much more common cause.

## Examples

### Turn on Kerberos / SSO after IP-only access already works

- **Configuration:** Start from a working IP-based Allow entry. Install and verify a valid Kerberos keytab on the appliance, restarting the service if needed. Enable **Kerberos / SSO** globally in Access restrictions.
- **Result:** domain-joined browsers now sign in silently; Detailed logs show the domain username instead of an anonymous entry, with no change needed to the Allow entry itself.

### System authentication for an office IP range

- **Configuration:** Allow entry — **IP Address** `192.168.10.0-192.168.10.255` (a hyphen range, not CIDR); **System authentication** on; **User name** left blank so any successfully authenticated login is accepted, or set to a regular expression restricting which logins may use this entry; **Password** left blank so the appliance's own cache → PAM → LDAP bind sequence supplies the credential check.
- **Result:** clients on that range see a proxy login prompt; a successful login populates the username in Detailed logs and makes it available to every downstream User-Groups or username match.

### Restrict access to one LDAP group regardless of IP

- **Configuration:** **Default Access Policy** Deny. Allow entry with **LDAP Profiles** set to the directory group that should be let through, and **System authentication** (or Kerberos / SSO) enabled so identity is known before LDAP Profiles is ever tested.
- **Result:** only members of that directory group get through — being on an otherwise-trusted IP range is not enough by itself, because the entry's LDAP Profiles field still has to match, and it can only match once the user is authenticated.

## How to verify

1. Generate a request from a test client and open **Reports → Detailed logs**. A populated username column confirms authentication resolved; an anonymous entry with no prompt shown means the matching entry required no identity at all.
2. For Kerberos / SSO, confirm no visible login prompt appeared and that Detailed logs shows the client's actual domain identity, not a generic or shared account.
3. For System authentication, check **Reports → Password Cache** right after a successful login — a fresh entry there confirms the cache step is populating correctly; clear it to force a fresh PAM/LDAP check when specifically testing a password change.
4. If a login is unexpectedly refused, re-walk the Allow list (and Deny list) top to bottom as described for Access restrictions — a broader entry above the one you expect can still be winning the match even after identity is correctly established.
5. For LDAP-related failures, confirm the user actually appears under LDAP Entries before assuming the password itself is wrong — a missing directory sync presents identically to an incorrect password.
