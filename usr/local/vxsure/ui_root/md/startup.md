# startup.ini Tunables (Product Knowledge Base)

## Overview

vxsure configuration lives in two independent layers. Policy — Access restrictions, Access Profiles, and every other section visible in the Web UI navigation — is read from the product's policy configuration and can, for most sections, be changed without restarting the service. **startup.ini**, by contrast, holds process- and host-level tunables: the address vxsure falls back to when no Listen entry is configured, how many worker threads it runs, how verbose its logging is, TLS cipher preferences, how it synchronises configuration from a master appliance, and similar settings that exist outside any Web UI section. Every value in startup.ini is read once, when the vxsure process starts — editing the file has no effect on an already-running process, and every change described on this page requires a service restart to take effect.

Two files are involved:

- `startup.ini` — the file you actually edit for your deployment.
- A shipped default file — the reference copy showing every recognised key and its out-of-the-box value. Consult it, rather than guessing, when you are unsure whether a key you are about to add is spelled correctly, since an unrecognised key is silently ignored rather than rejected.

Because these are process tunables and not policy, none of them appear in Access restrictions, Access Profiles, or any other Web UI section — an administrator who only ever uses the Web UI will never need this file, and that is normal. You only need it when a Web UI default (typically the fallback listen address, thread and connection ceilings, or logging verbosity) does not fit your deployment.

## How it works — step by step

1. **At process start**, vxsure reads startup.ini once and applies every recognised key as a fixed value for the life of that process. There is no live-reload for these settings — a configuration sync from a master appliance, or a Web UI policy save, does not touch startup.ini and does not re-read it.
2. **Listen fallback**: if no Web UI Network settings Listen entry is enabled, vxsure binds to the address and port given by the listen tunables in this file instead, so a freshly installed appliance is reachable even before any Listen entry has been configured. Once you add and enable a real Listen entry, that entry is used and the fallback becomes irrelevant — but it is never actively disabled, so if every Listen entry is later disabled or removed, the appliance silently falls back to these defaults again rather than refusing to bind at all.
3. **Resource ceilings** — threads, file descriptors, memory, socket buffers, and keepalive timing — bound how much of the host's capacity the process is allowed to use. These exist to protect the host, not to express security policy: set them according to the hardware the appliance runs on, not according to how many users you intend to allow (that belongs in Access restrictions and Limits).
4. **Logging verbosity** is controlled by a single bitmask value: each log family (security events, LDAP activity, profile matching, and so on) contributes a fixed value; the active setting is the sum of every family you want included. This is independent of which Reports views you look at in the Web UI — the bitmask controls what gets written to the underlying diagnostic log in the first place, before anything reaches Reports.
5. **Master/replica sync** tunables control whether this appliance pulls its policy configuration from another appliance acting as master, on what interval, and which sections are exempted from or forced into that sync regardless of the general rule.
6. **After any edit**, restart the vxsure service. There is no partial-reload path for startup.ini — every tunable on this page requires the same restart, whether you changed one value or several.

## Schema Fields

These are startup.ini keys, not Web UI fields — there is no Web UI label or policy schema entry for any of them. Each is written as `KEY=value` in the file, one setting per line.

### Listen and identity

- **`LISTEN_IP` / `LISTEN_PORT`** — default bind address and port, used only when no Web UI Listen entry is enabled. Superseded entirely by any enabled Listen entry.
- **`HOSTNAME` / `DOMAIN`** — the appliance's own hostname and domain, used wherever vxsure needs to identify itself (for example, to avoid forwarding to itself within a proxy chain).

### Threads, memory, and sockets

- **`MAXTHREADS`** — the worker thread ceiling; the practical limit on concurrently handled connections.
- **`MAX_FDS`** — file descriptor ceiling, sized at roughly four times `MAXTHREADS` by convention (each connection can hold more than one descriptor at once — client socket, origin socket, and cache file, for example).
- **`STACKSIZE`** — per-thread stack size.
- **`OVERLOAD_FACTOR`** — how far past normal capacity the process stretches before it starts shedding load rather than accepting more connections.
- **`SOCKET_TIMEOUT`** / **`THREAD_TIMEOUT`** — idle socket and idle thread timeouts.
- **`MAX_CONCURRENT`** — a global concurrent-connection ceiling for the whole process, distinct from the per-user, per-client-IP ceiling set by **MAX Concurrent Connections** on an individual Access restrictions entry.
- **`HEAP_MEM` / `SOCK_MEM`** — memory ceilings for general heap use and socket buffers respectively; lower these on a memory-constrained host.
- **`SEND_SOCKET_BUFFERS` / `RECEIVE_SOCKET_BUFFERS`** — explicit socket buffer sizes; `0` means no artificial limit is imposed (the operating system default applies).
- **`TCP_KEEPIDLE_TIME` / `TCP_KEEPINTVL_TIME` / `TCP_KEEPCNT_COUNTS`** — TCP keepalive timing used to detect a dead peer.
- **`CLIENT_DEFER_ACCEPT`** — defers accepting a client connection until data has actually arrived, reducing wasted thread time on connections that open and immediately go idle.

### CPU placement

- **`LISTEN_CPUS`** — CPU cores reserved specifically for accepting new client connections, separate from the cores handling already-accepted traffic (default `0,1`). On a busy multi-core appliance, keeping accept handling on dedicated cores avoids new connections queuing behind CPU-bound request processing elsewhere.
- **`CPU_RESERVATION`** — the strategy used to reserve those cores (default `1`).

### Authentication cache

- **`PASSWORD_CACHE_SIZE`** — the maximum number of recent authentication results (both success and failure) vxsure keeps in memory, so repeated requests from an already-authenticated client do not have to re-run PAM or an LDAP bind every time.
- **`PASSWORD_CACHE_EXPIRE_TIME`** — how long a cached result remains valid before vxsure re-checks the credential. View current entries under **Reports → Password Cache**; clearing that view forces re-authentication on the next request from every affected client.

### Logging

- **`LOG_LEVEL`** — a bitmask controlling which native log families are written; add the values for every family you want. Commonly combined families: security, authentication, and access-decision events; LDAP lookups and LDAP-based authentication; Access Profiles and profile matching; basic request flow and connection events; warnings and errors, worth enabling on every deployment. A very verbose diagnostic family exists as well, but it is excluded from the shipped default bitmask and should only be added temporarily while actively diagnosing a specific issue — it is high-volume and is not intended to stay on in production.
- **`LOG_SIZE_LIMIT`** — size at which a log file rotates (default `1G`).
- **`PROCESS_OLD_LOGS`** — what happens to a rotated log file: delete it, compress it, or simply close it and leave it in place. The appliance default is to close it and take no further action, leaving retention housekeeping to you.
- **`DATE_TIME_FORMAT`** — timestamp format used in log lines.
- **`NATIVE_UDP_*` / `EXTENDED_UDP_*` / `CONFIG_UDP_*`** — optional settings that, when configured, forward a copy of the corresponding log family to a remote collector over UDP in addition to writing it locally.

### Master sync

- **`MASTER_IP` / `MASTER_PORT`** — address of the master appliance this instance pulls configuration from, when running as a replica.
- **`NEVER_SYNC` / `ALWAYS_SYNC`** — comma-separated lists of section names always excluded from, or always forced into, the sync regardless of the general sync behaviour. The Cache section is excluded by default (`NEVER_SYNC=cache`) — cache state is inherently local to each appliance and is not meaningful to copy from a master.
- **`SYNCTIME`** — how often the replica checks the master for configuration changes.

### Updates and HTTPS

- **`UPDATE_INTVL` / `UPDATE_RETRY_DELAY`** — how often vxsure checks for signature, feed, and related vendor updates, and how long it waits before retrying a failed update attempt.
- **`FORCE_SNI`** — forces use of SNI when selecting a client certificate during HTTPS Inspection.
- **`USE_SESSION_TICKETS`** — enables TLS session ticket resumption.
- **`CLIENT_CIPHERS_LIST` / `SERVER_CIPHERS_LIST`** — cipher suite preferences for TLS 1.2 and earlier, on the client-facing and origin-facing sides of an inspected connection respectively.
- **`CLIENT_CIPHERS_SUITE` / `SERVER_CIPHERS_SUITE`** — the equivalent cipher suite preferences for TLS 1.3.

### Categorisation and identity side channels

- **`DNS_CAT_ZONE`** — the DNS zone suffix vxsure queries as part of website categorisation (default `.c.vxs.in`). Set to `.` to disable this categorisation path entirely. Coordinate any change here with whoever manages DNS for the appliance — an incorrect zone silently degrades categorisation rather than producing an obvious error.
- **`USER_IP_DB_FILE`** — path to a locally maintained database mapping client IP addresses to usernames, used to identify clients (VPN users being the typical case) that authenticate outside vxsure entirely.
- **`OPENVPN_CLIENT_HEAD`** — path to an OpenVPN client-head file, used when that specific VPN integration populates the IP-to-user map above.
- **`IPV6_DETECT_SITE`** — an `FQDN:PORT` target vxsure uses to test whether the host actually has working IPv6 reachability, rather than assuming it does from configuration alone.

### Reporting database

- **`REAL_TIME_DB_WRITE`** — whether transaction records are written to the reporting database in real time versus batched.
- **`STATEMENT_COUNT`** — batch size for database writes when not writing in real time.
- **`MAX_MAIL_THRESHOLD` / `MIN_MAIL_THRESHOLD`** — thresholds governing scheduled reporting and alert email behaviour.
- **`KEEP_DATA`** — how long reporting data is retained before ageing out.

### Debugging

- **`MALLOC_CHECKING`** — enables the host system library's memory-allocation consistency checking for the vxsure process. This is a diagnostic aid for suspected memory corruption, not something to leave on for routine operation — it carries a measurable performance cost.

## Examples

### Fitting resource limits to a smaller host

For example: on a lower-memory appliance, lower `HEAP_MEM` and `SOCK_MEM` alongside `MAXTHREADS` and `MAX_FDS` (keeping `MAX_FDS` at roughly four times `MAXTHREADS`), so the process cannot be pushed into memory exhaustion by traffic volume the host cannot actually support. Restart the service, then watch **Reports → Dashboard and Statistics** under load to confirm the appliance stays responsive rather than degrading.

### Turning on temporary verbose logging for one incident

For example: to diagnose a login loop, add the security and LDAP log family values to `LOG_LEVEL` (leaving the very verbose diagnostic family out unless the security-family logs alone do not explain the behaviour), restart the service, reproduce the problem once, then remove the added values and restart again. Leaving elevated verbosity on indefinitely fills disks faster and makes the log noisier for the next, unrelated investigation.

### Disabling DNS categorisation temporarily

For example: if the DNS categorisation zone is unreachable from your network (a firewall change, typically) and is producing errors rather than simply degrading gracefully, set `DNS_CAT_ZONE=.` and restart to disable that specific categorisation path while you resolve the underlying DNS reachability issue — other categorisation sources, such as SSqore and local category overrides, continue to function.

## How to verify

1. After any startup.ini edit, restart the service — then confirm the appliance is actually running the new configuration, not just that the file was saved. A misspelled tunable is silently ignored, which looks identical from the outside to the tunable simply not mattering.
2. For listen-related changes, confirm with a direct connection test (point a client at the expected address and port) rather than trusting the Web UI Network settings page alone — that page shows configured Listen entries, not the process's actual fallback behaviour when none are enabled.
3. For logging changes, generate one test request after the restart and confirm the expected native log lines appear before assuming a family value was entered correctly.
4. For master sync changes, confirm on the replica appliance that a policy change made on the master actually arrives within the configured sync interval, and that any section placed in `NEVER_SYNC` genuinely does not change.
5. Revert any temporary diagnostic change (elevated `LOG_LEVEL`, `MALLOC_CHECKING`) and restart again once the investigation is complete.
