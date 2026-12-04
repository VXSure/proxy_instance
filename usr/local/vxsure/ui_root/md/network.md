# Network Settings (Product Knowledge Base)

## Overview

**Network settings** defines two independent, unrelated lists:

- **Listen** — the `IP:port` sockets vxsure accepts client connections on. Nothing can reach vxsure at all unless a Listen entry is bound.
- **Interface** — which local IP address vxsure uses as the *source* address when it opens outbound connections to origin servers. This matters on a multi-homed appliance (more than one network interface or ISP uplink) where you need certain traffic to leave from a specific IP.

These are infrastructure-plumbing settings, not a security control in themselves: Listen decides where clients can knock, and Interface decides which door vxsure uses to walk out. The actual decision of *who* is allowed in, and what they may do once connected, belongs to Access restrictions — which references the Listen sockets you define here through its own **Interface** match field (for example, to grant the Web interface only on a loopback listener while proxy traffic uses a public one).

## How it works — step by step

### Listen — bound once, at service startup

1. On service start, vxsure walks every **Listen** entry. An entry is skipped if it is disabled, or if its **Port** is `-1`.
2. Every remaining enabled entry binds a listening socket at its configured **IP** and **Port**.
3. Separately, vxsure checks whether any enabled entry's IP and port exactly match the IP and port configured directly in the appliance's startup settings (outside this Web UI). If none does, vxsure binds one additional fallback listener using those startup-level values. This fallback is *extra* — it does not replace or disable any of the entries you configured; it only fires when nothing in your list already covers that address.
4. **Sockets are bound once, at startup.** Adding, editing, or disabling a Listen entry through the Web UI has no effect on already-running listeners — you must restart the service for a Listen change to take effect.

### Interface — first match wins, per outbound connection

For every outbound connection vxsure opens to an origin server, it walks the **Interface** entries top to bottom and applies the following gates to each one, in order:

1. **Disabled entries are skipped.**
2. **Entries with no usable Source IP are skipped.** (See "Source IP validation" below — an entry can lose all of its Source IP addresses at load time and become permanently unusable until corrected.)
3. **Excluded Destination IPs.** If this entry lists one or more destination ranges and the connection's destination IP falls inside that list, the entry is skipped for this connection — this field excludes destinations, it does not restrict to them.
4. **Profiles.** The entry's Profiles field is tested against the connection the same way every other Profiles field is tested in vxsure — with one addition: for Interface selection specifically, the match also considers the destination hostname and the matching service's identifier and name, not just the connection's own Access Profiles. A blank Profiles field matches every connection.
5. **The first entry that survives all three gates wins.** vxsure stops walking the list right there and does not consider any entry below it.
6. From the winning entry's **Source IP** list, vxsure picks one address (when more than one is listed, it rotates by client identity, spreading different clients across the available addresses) and binds the outbound connection to it.
7. **If no entry survives all the gates, vxsure does not set a source IP at all** — the connection uses whatever the operating system's own routing would normally choose.

### Source IP validation — happens once, when the entry loads

Each comma-separated address in an Interface entry's **Source IP** field is checked, when the configuration loads, against the list of IP addresses actually present on the appliance itself. Any address that is not one of the appliance's own local addresses is silently dropped from that entry — no error is raised in the Web UI. If every address in the field turns out to be invalid this way, the entry ends up with an empty Source IP list and is skipped for every connection at runtime (per step 2 above), exactly as if you had left Source IP blank.

**Practical consequence:** if you type an IP into Source IP that is not actually configured on the appliance's network interfaces, the entry silently becomes a no-op. There is nothing in the Web UI that flags this — the only way to catch it is to confirm the address really is assigned to the appliance.

## Schema Fields

### Listen entries

- **Enabled (`enabled`)** — the entry binds a socket at startup only when this is TRUE and Port is not `-1`.
- **Comment (`comment`)** — administrator note; describe what the entry is for and the result when it's enabled, not just its on/off state.
- **Port (`port`)** — the TCP port clients connect to. Commonly `8080`. Must not be `-1`, or the entry is skipped entirely.
- **IP (`ip`)** — the local address to bind. Blank binds every address in a dual-stack (IPv4 + IPv6) fashion where IPv6 is available; `0.0.0.0` binds every IPv4 address; `::` binds every IPv6 address; a specific address binds only that one.
- **Bindings (`listen_flag`)** — optional flags applied to connections accepted on this listener: **SSL_TRANSPARENT** and **CAPTIVE_PORTAL** are active; **SSL_AUTHENTICATION** and **SSL_BRIDGE** are documented options with no effect in the current build — selecting them changes nothing.

### Interface entries

- **Enabled (`enabled`)** — the entry participates in outbound source-IP selection only when TRUE.
- **Comment (`comment`)** — administrator note.
- **Profiles (`profiles`)** — limits this entry to connections whose Access Profiles, destination hostname, or matching service identifier/name include one of the listed values. A profile prefixed with `!` applies the entry when that value is absent instead of present. Blank matches every connection.
- **Excluded Destination IPs (`dest_ips`)** — one or more hyphenated address ranges (no CIDR notation). When the destination IP falls inside this list, the entry is skipped for that connection. Blank excludes nothing.
- **Source IP (`ip`)** — one or more comma-separated local addresses to bind outbound connections to. Only addresses that are actually present on the appliance are kept when the configuration loads; the rest are dropped silently. When more than one usable address remains, vxsure rotates across them by client identity.

## Examples

### Single proxy port for everyone

- **Configuration:** one Listen entry, Enabled, IP blank, Port `8080`.
- **Result:** after a restart, vxsure accepts proxy connections on port 8080 across all addresses. Whether a given connection is actually let through, and with what rights, is then decided entirely by Access restrictions — Network settings only opens the socket.

### Separate management listener

- **Configuration:** Listen entry A, Enabled, IP `0.0.0.0`, Port `8080` (for regular users); Listen entry B, Enabled, IP `127.0.0.1`, Port `8080` (for administration).
- **Result:** after a restart, both sockets are open. An Access restrictions entry that matches Interface `127.0.0.1:8080` can grant the Web interface right on the loopback listener, while entries matching `0.0.0.0:8080` grant proxy rights on the general-purpose one — separating administrative access from ordinary browsing traffic by which socket the connection arrived on.

### Sending specific traffic out a second IP

- **Configuration:** an Interface entry with Profiles set to a value such as `ALTERNATE OUTBOUND IP`, Source IP `203.0.113.5` (an address actually configured on the appliance); an Access Profiles entry elsewhere adds that same profile to matching connections.
- **Result:** For example: a connection carrying the `ALTERNATE OUTBOUND IP` profile has its outbound connection bound to `203.0.113.5`. Every other connection either falls through to a lower Interface entry or, if none matches, uses the operating system's normal routing.

### Excluding a destination range from an entry

- **Configuration:** an Interface entry with Source IP `10.0.0.5`, Excluded Destination IPs `10.0.0.0-10.255.255.255`, Profiles blank.
- **Result:** a request to a destination inside `10.0.0.0-10.255.255.255` skips this entry (it's excluded), so vxsure moves on to the next entry or falls back to OS routing. A request to a destination outside that range, such as `203.0.113.10`, can match this entry and bind outbound to `10.0.0.5`.

### A Source IP that isn't actually on the appliance

- **Configuration:** an Interface entry with Source IP `198.51.100.99`, where that address is not assigned to any interface on the appliance.
- **Result:** the address is dropped when the configuration loads. The entry behaves exactly as if Source IP were left blank — it is skipped for every connection, with no warning shown anywhere in the Web UI.

## How to verify

1. After any Listen change, restart the service — Web UI changes alone do not rebind sockets.
2. From a client machine, point a browser or a command-line HTTP client at the appliance's listener address and port and confirm the connection is accepted (or correctly rejected by Access restrictions, if that's what you intended).
3. To confirm which listener a connection arrived on, check that connection's entry in Access restrictions — the **Interface** match field there is what ties a Listen socket to specific rights.
4. To confirm an Interface entry is actually selecting your intended source IP, generate outbound traffic that should match it and check the observed source address at the destination (or in your own network capture) rather than assuming the Web UI configuration alone guarantees the bind succeeded — an invalid Source IP fails silently, as described above.
