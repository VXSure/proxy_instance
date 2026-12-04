# WCCP (Product Knowledge Base)

## Overview

**WCCP** (Web Cache Communication Protocol) lets a WCCP-capable router or switch transparently redirect client web traffic to vxsure, so traffic reaches the proxy without every client browser being configured to use it as an explicit proxy. The router (or switch) intercepts matching traffic on the network path and forwards it to vxsure's cache address; vxsure processes it exactly as it would proxy traffic arriving any other way, and — depending on the configured return method — sends processed traffic back through the router or returns it directly.

::: warn
**WCCP redirection is not reliable in the current build. Do not depend on it for transparent traffic delivery.** Until this is resolved, use explicit proxy configuration on clients, or another network-level redirection mechanism, for transparent delivery instead. The schema and mechanism below are documented in full because the configuration entries still exist in the Web UI and because understanding them matters for when this is resolved — but treat any WCCP deployment today as unverified, and confirm actual traffic delivery with the router or switch team rather than assuming configuration alone means traffic is flowing.
:::

WCCP is a router-driven protocol: the router or switch, not vxsure, decides which packets get redirected, based on the service group it and vxsure have agreed on. vxsure's role is to register itself with the router(s) as a cache willing to serve one or more service groups, describe which traffic it wants redirected, and accept and process the redirected packets.

## How it works — step by step

1. **A WCCP policy entry describes one service group** — a specific redirection arrangement between one or more routers and vxsure. You can configure multiple entries for different traffic types, router groups, or redirection parameters, and every enabled entry can be used for router communication.
2. **vxsure announces itself to the configured router(s)** using the WCCP protocol version selected on the entry — version 1 (one router per service group) or version 2 (multiple routers can share a service group). The routers listed under **Router IP Address** are the ones vxsure attempts to speak WCCP with for that entry.
3. **The service group is identified** either as a well-known service — a predefined, universally recognised service group requiring no further group-level detail — or as a dynamic service, in which case you must specify a **Service Group ID** (97–255) and a descriptive **Service Group Name** yourself, and both ends of the WCCP relationship, router and vxsure, must agree on that ID.
4. **Traffic selection is described two ways at once**: **Application Protocol** tells vxsure which protocols it expects to receive over this redirection (HTTP, HTTPS, FTP, or SFTP, in any combination), while **Ports** restricts redirection further to specific TCP port numbers or ranges (WCCP version 2 supports up to eight separate ports or ranges per entry). The router applies its own redirection rule based on what vxsure has registered; both settings need to reflect what you actually intend to intercept, or traffic that the router captures may not be what vxsure expects to see arriving on this entry.
5. **Packets travel from router to vxsure using the Acceptable Forward Method** — either a GRE tunnel (the default, and the more broadly supported option across router hardware) or Layer 2 redirection, which requires the router and vxsure to be on the same network segment and requires router support for it. If the router does not support the forward method vxsure has requested, vxsure negotiates with the router for a method both sides support.
6. **When more than one vxsure instance shares a service group**, the **Acceptable Assignment Method** decides how the router splits traffic between them — a hash-based assignment or a mask-based assignment (mask is the default), again negotiated with the router if its preferred method is not supported.
7. **Return traffic** — processed traffic on its way back — uses the **Acceptable Packet Return Method**, configured independently of the forward method though drawing from the same two choices, GRE or Layer 2. A common source of misconfiguration is selecting Layer 2 as the assignment method while still expecting GRE as the return method, or vice versa, when the router's own capabilities do not actually support that combination — confirm supported forwarding and return methods with the router's own documentation and the network team before assuming a mismatch will simply negotiate itself away.
8. **Security** on the service group is either open — no authentication of WCCP protocol packets between router and vxsure — or MD5-secured, in which case both the router and this vxsure entry must be configured with the same shared secret, set on the vxsure side as an **Encrypted Password** produced by the password encryption utility, never typed in as plaintext.
9. **Network Protocol** tells the router whether vxsure wants TCP, UDP, or both kinds of redirected traffic for this service group — this is independent of the Application Protocol selection above, which describes the higher-layer protocols riding on that transport.
10. **Webcache IP Address** is the address (or addresses) on vxsure that the router should treat as the cache endpoint for this service group — this is the address the router actually redirects traffic to, and it must be an address vxsure is genuinely listening on.

## Schema Fields

### Global fields

- **Enabled (`wccp_enable`)** — master switch for the whole section. Off means no WCCP registration or redirection handling happens at all, regardless of how many policy entries exist below it.

### WCCP policy entry fields

- **Enabled (`enabled`)** — turns this specific service-group entry on or off independently of the global switch. All enabled entries can be used for router communication simultaneously.
- **Comment (`comment`)** — operator notes only; does not affect matching or behaviour.
- **Proxy host (`proxyhost`)** — a pattern matching which vxsure host this entry applies to, relevant only if a single policy configuration is shared across more than one vxsure instance (for example, a CARP cluster or a master/replica pair) and different instances need different WCCP behaviour.
- **WCCP Version (`wccp_version`)** — **WCCP v1** (one router per service group only) or **WCCP v2** (multiple routers can participate in the same service group). Defaults to v2.
- **Router IP Address (`router_ip`)** — the router(s) this entry communicates with for WCCP messaging. Accepts a single address, a comma-separated list, or hyphen ranges; CIDR notation is not supported.
- **Application Protocol (`traffic_capture`)** — which protocols this entry expects: HTTP, HTTPS, FTP, SFTP, in any combination. HTTP and HTTPS are enabled by default; FTP and SFTP are off by default.
- **Service Type (`service_type`)** — **WELL KNOWN** (a predefined service group needing no further group detail; the default) or **DYNAMIC** (a custom service group you must fully describe with a Service Group ID and Service Group Name).
- **Service Group ID (`service_id`)** — required only for a dynamic service type; must be between 97 and 255, and must match what is configured on the router side for the same service group.
- **Service Group Name (`service_name`)** — a descriptive label for the dynamic service group; operator-facing only.
- **Security (`security`)** — **NO SECURITY** (default) or **MD5 SECURITY**, requiring the router and vxsure to share the same authentication secret for WCCP protocol packets.
- **Encrypted Password (`enc_pwd`)** — the shared secret for MD5 security, entered through the password encryption utility rather than typed as plaintext. Only meaningful when Security is set to MD5 SECURITY.
- **Acceptable Forward Method (`forward_method`)** — **GRE** (default; the method by which the router transfers redirected packets to vxsure, broadly supported across hardware) or **L2** (Layer 2; requires router and network support). vxsure negotiates with the router if its preferred method is unsupported.
- **Acceptable Assignment Method (`assignment_method`)** — the method used to decide which vxsure instance handles a given flow when more than one shares the service group: **HASH** or **MASK** (mask-based assignment is the default). Negotiated with the router if unsupported.
- **Acceptable Packet Return Method (`packet_return_method`)** — how vxsure returns processed packets to the router: **GRE** or **L2**, using the same option set as Acceptable Forward Method but configured independently — the two do not have to match, though both must be something the router actually supports.
- **Ports (`portrange`)** — a comma-separated list of ports or port ranges this entry applies to. WCCP version 2 allows up to eight separate ports or ranges per entry.
- **Network Protocol (`network_protocol`)** — which transport-layer protocol(s) the router should redirect for this service group: **TCP**, **UDP**, or both (both are enabled by default).
- **Webcache IP Address (`webcache_ip`)** — the vxsure address(es) that interact with the WCCP router(s) for this entry; accepts a single address, a comma-separated list, or hyphen ranges (no CIDR).

## Examples

### A standard well-known HTTP/HTTPS redirection

For example: Enabled on; WCCP Version v2; Router IP Address `192.168.1.1`; Application Protocol HTTP and HTTPS; Service Type WELL KNOWN; Security NO SECURITY; Acceptable Forward Method GRE; Acceptable Assignment Method MASK; Acceptable Packet Return Method GRE; Network Protocol TCP; Webcache IP Address the appliance's client-facing address. This is the shape of the most common single-router deployment — well-known service type means no Service Group ID or Name is needed, and every other field uses its default.

### A custom dynamic service group with authentication

For example: Service Type DYNAMIC; Service Group ID `98` (agreed in advance with the network team, and configured identically on the router); Service Group Name `vxsure-Web`; Security MD5 SECURITY with an Encrypted Password matching the router's configured secret for that service group; Router IP Address listing two routers under WCCP v2 so both can participate. This shape is needed whenever the well-known service group does not fit — for example, redirecting only a specific port range rather than standard web ports — and it requires close coordination with whoever manages the router, since a mismatched Service Group ID or shared secret on either side prevents the service group from forming at all.

### Restricting to specific ports

For example: Ports `8081,9000-9010` alongside Application Protocol HTTP. Only traffic on those specific ports is what vxsure has told the router it wants for this entry — traffic on standard port 80 would need a separate entry, or would need to be added to this entry's Ports list, if you intend to capture it under the same service group.

## How to verify

::: warn
Given the current build's WCCP issue, treat the following as configuration-completeness checks, not confirmation that transparent redirection is actually working end to end. Confirm real traffic delivery with explicit proxy configuration or another redirection mechanism until the underlying issue is resolved.
:::

1. Confirm the global **Enabled** switch and the entry's own **Enabled** switch are both on — a disabled entry never registers with the router regardless of how completely the rest of the entry is configured.
2. Confirm the **Service Group ID** (for a dynamic service) and any **Encrypted Password** (for MD5 security) exactly match what is configured on the router side — these must agree on both ends for the service group to form, and vxsure does not surface a clear mismatch error in the Web UI.
3. Work with the network team to confirm, from the router or switch's own status output, that it has actually formed the service group with vxsure and is redirecting matching traffic — this is router-side visibility the Web UI cannot show you.
4. Once redirected traffic is confirmed arriving, check **Reports → Detailed logs** for those transactions the same way you would for explicitly-proxied traffic — Access restrictions and Access Profiles evaluate WCCP-redirected traffic exactly as they evaluate any other traffic reaching vxsure.
5. Re-confirm this entire chain after any router firmware change, network re-addressing, or vxsure version update — WCCP is a negotiated protocol between two independently managed systems, and either side changing independently can silently break the arrangement.

## Notes

Coordinate Service Group IDs, shared passwords, and Router IP Addresses with the network team before deploying or changing a WCCP entry — most WCCP failures come from the two sides of the negotiation (router configuration and this Web UI section) drifting out of agreement, not from either side being wrong in isolation.
