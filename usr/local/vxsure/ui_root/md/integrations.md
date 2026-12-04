# Integrations (Product Knowledge Base)

## Overview

vxsure rarely operates alone. Beyond the browser traffic it proxies, it talks to a directory service for identity, to local or external scanners for malware inspection, to cloud services for URL and application categorisation, to a router or switch for transparent traffic redirection, and to host-level services (a process supervisor, log rotation, configuration sync) that keep the appliance itself healthy. This topic maps every external system vxsure integrates with, where each one is configured, and what breaks when it is missing or misconfigured. It intentionally does not repeat the full configuration detail already covered by each integration's own topic — use this page to find the right topic, and to understand how the pieces fit together.

## Directory and identity

### LDAP / Active Directory

The **Ldap** section (Web UI: **Integrate LDAP**) connects vxsure to one or more LDAP-compatible directory servers, including Active Directory. Once configured and enabled, vxsure periodically synchronises directory users and their group memberships into an in-memory cache; the same servers are also used, on demand, to validate a submitted username and password (an LDAP bind) when **System authentication** is enabled on an Access restrictions entry.

Two settings matter for how policy is written once LDAP is integrated:

- The **Login Attributes** you configure (commonly `sAMAccountName` for Active Directory) determine the username string vxsure uses. For a login submitted without an `@domain` suffix, vxsure appends the domain from the first valid, enabled LDAP servers entry, then uppercases the result for lookup — practically, a user who types `jane` against a directory domain of `corp.example.com` is looked up and logged as `JANE@CORP.EXAMPLE.COM`.
- The **Group Identifier** attribute (commonly `memberOf`) supplies the group strings that populate **LDAP Profiles** matching on Access restrictions and other policy sections. These are exact strings copied from the directory attribute — get the attribute name wrong and LDAP Profiles matching silently never fires, with no error anywhere.

If the section is disabled, the directory cache is cleared entirely, and any Access restrictions entry relying on LDAP Profiles or LDAP-backed System authentication stops matching until the section is re-enabled and the next sync completes.

### Kerberos / SSO

The global **Kerberos / SSO** switch in Access restrictions lets a browser sign a user in transparently (Negotiate) instead of prompting for a username and password. This depends on a valid Kerberos keytab being present and readable by the vxsure service at process start — if the keytab is missing or invalid when the service starts, Negotiate is never offered to browsers even though the Web UI switch shows it as enabled. Installing or replacing the keytab requires a service restart to take effect.

### System authentication (PAM)

When **System authentication** is enabled on an Access restrictions entry, vxsure validates submitted credentials in order: a short-lived password cache of recent results, then the appliance's own operating-system authentication stack, then — if Integrate LDAP is configured and the user's directory entry is already known — an LDAP bind. This lets local operating-system accounts and directory accounts share the same authentication path on the same Access entry.

### IP-to-user mapping

For clients that authenticate outside of vxsure entirely — a VPN concentrator being the typical case — vxsure can consult a maintained IP-to-username map so that traffic from a known IP address is logged and policed under that user's identity without a login prompt. This is a process-level tunable rather than a Web UI policy entry; see the startup.ini tunables topic for how it is pointed at the map file.

## Scanning and content adaptation

### Clam antivirus

The **ClamAV** section connects vxsure to a `clamd` scanning daemon — either a local instance on the appliance or a remote one reachable over TCP — and streams buffered upload and download bodies to it for malware scanning. vxsure does not bundle virus signature management itself; keeping the ClamAV signature database current is the responsibility of whatever process manages the `clamd` installation (local package updates for an on-box daemon, or the remote scanner host's own update schedule). Confirm `clamd` is reachable and responding before relying on this integration in production — a scan target that cannot be reached fails scanning for that connection rather than silently skipping it, so verify behaviour matches your policy's expectations.

### SqScan

**SqScan** is vxsure's own in-memory scanning engine — unlike ClamAV, it needs no external daemon and nothing to reach over the network. Use it where you want scanning with no external dependency, and use ClamAV or ICAP where you specifically need a separately maintained, swappable scanning engine.

### ICAP

The **ICAP** section sends request or response bodies out to any ICAP-compliant server (REQMOD for uploads, RESPMOD for downloads) and acts on the result: a clean response allows the transaction, a response carrying the configured threat-indicator header blocks or replaces the content, and a server error or timeout falls through to the next matching ICAP entry, if any. This is the integration point for third-party antivirus appliances, DLP adapters, and any other content-adaptation service that already speaks ICAP — vxsure does not need to know what the ICAP server actually does internally, only how to reach it and how to recognise its threat header.

### DLP and Image analyzer

**DLP** inspects uploaded content for sensitive data and can call out to an OCR component to score embedded text in images; the **Image analyzer** module scores image content directly. Neither talks to a mandatory external system by default, but both can be resource-intensive — treat them as scanning integrations worth budgeting capacity for, even though there is no separate daemon to configure.

## Categorisation and licensing

### SSqore (cloud URL categorisation)

**SSqore** queries a cloud categorisation service to classify a requested URL by category during request processing. This is the primary source of website categories used throughout Access Profiles. It requires network reachability from the appliance to the categorisation service and a valid subscription. When the appliance cannot reach the service, or the subscription is not valid, requests to previously-uncategorised hosts may pass through with no category at all rather than being held back — which matters if your policy denies by category, since an uncategorised host is not automatically denied unless you have written policy that treats "no category" as denied.

### Categorize Web-Sites (local overrides)

**Categorize Web-Sites** is a purely local override list you maintain yourself — it takes precedence over whatever the cloud categorisation service returns for the same host, and needs no external connectivity at all. Use it for the small number of hosts where you need a category assignment cloud categorisation gets wrong or does not cover, without waiting on the vendor feed.

### Application Signatures and Content Signatures

These two feeds are vendor-maintained signature databases (application identification and content/file-type identification respectively) downloaded on a scheduled interval. Both require a valid subscription to update — see Subscription below.

### Subscription — the gate on everything above

**Subscription** governs whether the appliance's license is considered valid, which in turn governs whether the scheduled update cycle can refresh the Application Signatures, Content Signatures, and SSqore-related feeds, and whether per-request Application Signatures processing runs at all. An expired subscription is not the same thing as an Access restrictions denial — existing traffic keeps flowing — but signature-dependent labelling stops being applied to new connections, and feed refresh stops. Renewing consists of uploading a new activation key under **Subscription** in the Web UI (or checking **Reports → License/Users Info** for current state) and waiting for the next scheduled refresh to confirm signature timestamps have advanced.

## Network-level integrations

### WCCP

**WCCP** lets a WCCP-capable router or switch transparently redirect client traffic to vxsure without configuring an explicit proxy address on every client. See the WCCP topic for the full mechanism and schema — and note the current caveat recorded there before planning a deployment around it: WCCP redirection is not reliable in the current build, and explicit proxy configuration or another network-level redirection mechanism should be used instead until that is resolved.

### Proxy chain (Forward)

The **Forward** section chains vxsure to one or more upstream proxies — a parent proxy, sibling caches, or a Cache Array Routing Protocol (CARP) cluster of peer vxsure instances sharing load by URL hash. This is the integration to use when vxsure itself needs to sit behind another proxy layer, or when you are running more than one vxsure instance and want requests distributed deterministically across them rather than duplicated.

### DNS: BIND stubs and the DNS categorisation zone

The appliance can run local DNS service components to support two distinct needs: ordinary name resolution for the appliance itself and its clients, and a DNS categorisation zone that vxsure queries as part of website categorisation (configured as a process tunable, with a working default already in place — see the startup.ini tunables topic). Coordinate any change to either — the categorisation zone or the appliance's own DNS resolution setup — with whoever manages your DNS infrastructure. Getting either wrong affects ordinary browsing and categorisation accuracy at the same time, and the symptoms can look identical from inside vxsure.

### DNS blacklist zones (rbldnsd-style)

The **DNS Blacklist** section's DNSBL checks work by querying DNS-based blacklist zones — the same style of zone commonly served by tools such as `rbldnsd`. Whether you point a DNS Blacklist entry at a public blacklist provider or run your own zone locally, the mechanism is the same: vxsure appends the configured suffix to a request's host name and treats specific returned addresses as a block signal. If you run your own zone — for a private blacklist, or to avoid depending on a public provider's availability — that zone server is the external system this integration depends on. Verify it resolves correctly for both known-bad and known-good test host names before relying on it, since a zone that fails open (returns nothing rather than a clear miss) can silently stop blocking anything.

## Host-level operations

These are not Web UI sections at all — they are how the appliance's own service is supervised and maintained, and they matter to a security administrator because a proxy that silently stops running is a silent policy failure.

- **Process supervision (Monit)** — the appliance can run a Monit configuration that watches the vxsure service and restarts it if it stops unexpectedly or fails a health check. If you rely on this for availability, periodically confirm it is actually active and correctly pointed at the vxsure service — a supervisor that is itself not running gives you no safety net at all.
- **Service start, stop, and restart** — the vxsure service is managed like any other appliance service, with a status check, start and stop, a combined restart, and a foreground mode for interactive debugging. See the First configuration topic for the specific check to run when setting up a new appliance.
- **Log rotation** — native, detailed, and configuration logs rotate on a size and retention policy managed at the host level, independent of any Web UI setting; see the startup.ini tunables topic for the size and retention tunables that control it.
- **Configuration sync (master/replica)** — an appliance can be configured to pull policy configuration from a master appliance on a schedule, with the ability to exclude specific sections from that sync, or force specific sections to always sync regardless of the general rule. This is a process tunable rather than a Web UI policy entry — see the startup.ini tunables topic.

## Examples

### New directory integration end to end

For example: to bring a new Active Directory domain online — add an LDAP servers entry under Integrate LDAP with the domain controller's address, port, base DN, domain, `sAMAccountName` as the Login Attributes, and `memberOf` as the Group Identifier; enable the section; wait for the first cache sync; confirm directory users appear under **Reports → LDAP Entries**; then reference the directory group you need in an Access restrictions entry's **LDAP Profiles** field. Only after that chain is confirmed working should you turn on Kerberos/SSO for the same domain, since SSO depends on separate keytab setup and is easier to debug once directory sync is already known-good.

### Diagnosing "feeds stopped updating"

For example: Application Signatures timestamps have not advanced in days. Check **Reports → License/Users Info** first — an expired subscription is the most common cause and explains why signature processing has also silently stopped on live connections, not just why the feed download stopped. If the subscription is valid, confirm outbound connectivity from the appliance to the vendor's update service before assuming anything in the Web UI configuration is wrong.

## How to verify

1. For any directory integration, confirm entries actually appear under **Reports → LDAP Entries** after enabling — an empty list after enough time for a sync cycle means the connection, credentials, or base DN are wrong, not that there are no users.
2. For any scanning integration (ClamAV, ICAP), send a known test payload through a profile that should be scanned, and confirm both a block page and a matching filter name in **Reports → Detailed logs**.
3. For subscription-gated feeds, check **Reports → Modules Status** for load timestamps rather than assuming a successful key upload means the feed has already refreshed — refresh happens on the next scheduled cycle, not immediately on upload.
4. For any network-level redirection (WCCP, proxy chaining), confirm with the network team that traffic is actually arriving at vxsure before troubleshooting inside the Web UI — a redirection misconfiguration upstream looks identical, from inside vxsure, to no traffic arriving at all.
5. For host-level supervision, confirm independently, outside the Web UI, that the supervising process is itself running — a monitoring integration that has stopped gives no visible signal inside vxsure's own Reports.
