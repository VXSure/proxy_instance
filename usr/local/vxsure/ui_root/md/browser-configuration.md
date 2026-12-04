# Browser configuration (Product Knowledge Base)

## Overview

Before vxsure can apply any policy to a client's traffic, that traffic has to actually reach it. There are two ways to arrange that — pointing the browser at vxsure directly, or redirecting traffic to it at the network level without the browser knowing — and which one a client uses determines which **Access restrictions** rights that client actually needs.

## The two delivery modes

| Mode | How the client is configured | Access restrictions right required | How traffic reaches vxsure |
|---|---|---|---|
| Explicit proxy | The browser or operating system is given vxsure's address and port, and sends requests to it directly, knowing it's talking to a proxy | **Proxy requests** | The client connects to vxsure's listen address itself |
| Transparent | The client is configured as if going straight to the Internet — it has no idea vxsure exists | **Transparent proxying** | Network-level redirection sends the traffic to vxsure instead |

These two rights are independent of each other — a client can be allowed one and denied the other — and both are independent of the **CONNECT requests** right, which specifically governs HTTPS tunnels regardless of which delivery mode got the traffic there in the first place. A client can have HTTP allowed and HTTPS (CONNECT) denied, or the reverse.

## Access rights that gate each request type

Every one of these is a separate right on the matching **Access restrictions** entry (see [Access restrictions](access.md)); none of them implies any other:

- **Web interface** — permits requests to vxsure's own configuration console. Without it, console requests are blocked (block pages themselves still display regardless, so a denied client still sees something rather than a broken connection).
- **Proxy requests** — permits explicit proxy requests, as described in the table above.
- **HTTP requests** — permits plain HTTP (non-CONNECT) traffic. Independent of the CONNECT right below — one can be allowed while the other is denied.
- **Transparent proxying** — permits traffic that reached vxsure through network-level redirection, as described in the table above.
- **CONNECT requests** — permits CONNECT tunnels, which covers HTTPS and similar protocols. Without this right, CONNECT is blocked even when HTTP requests are otherwise allowed.
- **Allow bypassing** — a separate, narrower right: it permits a temporary continue after an Access Profiles Deny, using a bypass cookie. An Access Profiles entry marked "do not bypass" still blocks regardless of this right. This is distinct from the per-entry Bypass checkboxes that skip specific filtering modules for a matching client.

## Finding vxsure's proxy address

Open **Network settings → Listen** in the Web UI and note the IP address and port vxsure is listening on for the interface you want clients to use (commonly port 8080, but this is set per deployment — don't assume it without checking). That address is what every client below is pointed at for explicit proxy configuration.

## Configuring a client for explicit proxy

Most operating systems have one system-wide proxy setting that most browsers inherit automatically; Firefox is the common exception, since it keeps its own independent proxy setting separate from the OS.

- **Windows** — Settings → Network & Internet → Proxy → configure a manual proxy with vxsure's IP address and port. Most browsers built on the system network stack (Edge, Chrome) pick this up automatically.
- **macOS** — System Settings → Network → (the active connection) → Details → Proxies → enable Web Proxy (HTTP) and Secure Web Proxy (HTTPS), each with vxsure's IP address and port.
- **Firefox (any operating system)** — Settings → Network Settings → Manual proxy configuration → enter vxsure's IP address and port for HTTP, and either check "Also use this proxy for HTTPS" or configure the HTTPS field separately, depending on whether your deployment routes HTTP and HTTPS the same way.
- **Linux** — the exact settings vary by desktop environment; most browsers, along with many command-line tools, also honor the `http_proxy` and `https_proxy` environment variables.

::: note
Exact menu wording and navigation drift with OS and browser versions — if a path above doesn't match what you see on screen, search that OS or browser's current documentation for "proxy settings" rather than assuming vxsure changed something.
:::

## Rolling this out to many clients

Configuring every browser by hand doesn't scale past a handful of machines. The common approaches:

- **Group Policy or MDM push** — push the same manual proxy setting described above to every managed machine centrally.
- **A separately hosted PAC file or WPAD record** — a proxy auto-configuration file that browsers fetch and evaluate, letting different destinations be routed differently, or letting clients fail over between proxies. vxsure does not generate or serve a PAC file itself — if you want this, you host the PAC file elsewhere (your own web server, or a WPAD DNS/DHCP record) and simply name vxsure's listen address as the proxy target inside it.
- **Transparent redirection** — skip client-side configuration entirely by redirecting traffic to vxsure at the network level. This requires its own separate setup and is not covered on this page.

## HTTPS Inspection and certificate trust

If **HTTPS Inspection** is enabled, vxsure decrypts HTTPS traffic in order to inspect it, then re-encrypts it with its own certificate before forwarding it to the client. Unless the client already trusts that certificate, the browser shows a certificate warning on every HTTPS site it visits through vxsure. Deploy vxsure's CA certificate into each client's trust store — again, Group Policy or MDM push is the usual way to do this at scale — before turning HTTPS Inspection on broadly.

::: warn
Turning on HTTPS Inspection before clients trust the certificate breaks HTTPS browsing for everyone behind it, not just for one site. Test with one machine that already trusts the certificate before enabling it network-wide.
:::

## FTP clients

An `ftp://` URL opened inside a browser follows the same explicit-proxy or transparent path as HTTP and HTTPS. A standalone FTP client needs its own proxy configuration, if it supports one at all — consult that client's own documentation for how to set it.

## Examples

### Office LAN, explicit proxy, HTTP only for now

For example: vxsure listens on `10.0.0.5:8080`. The Access restrictions Allow entry for the LAN's address range grants **Proxy requests** and **HTTP requests**, with **CONNECT requests** and **Transparent proxying** both off. Each client's browser proxy setting is configured to `10.0.0.5:8080`.

**Result:** plain HTTP sites load normally through vxsure. An HTTPS site fails at the CONNECT stage until the **CONNECT requests** right is also granted to that entry.

### No client configuration, transparent deployment

For example: the Access restrictions Allow entry for the LAN's address range grants **Transparent proxying** with **Proxy requests** off. Client browsers have no proxy configured at all — network-level redirection sends their traffic to vxsure instead.

**Result:** users browse normally with no visible proxy setting on their machines, and vxsure still applies policy because **Transparent proxying** is granted. If that right were off instead, this same traffic would be blocked even though nothing changed on any client.

## How to verify

1. From a configured client, browse to a plain HTTP test page, then open **Reports → Detailed logs** and confirm an entry appears for that client's IP address or username.
2. If nothing shows up at all, the request most likely never reached vxsure — recheck the proxy address and port on the client (or the network-level redirection, for a transparent deployment) before looking at Access restrictions or Access Profiles.
3. If an entry shows an access denial, check which right — **Proxy requests**, **HTTP requests**, **CONNECT requests**, or **Transparent proxying** — is missing on the Access restrictions entry that matched.
4. For an HTTPS Inspection certificate problem, a browser certificate-warning page (rather than a vxsure block page) points to the client not yet trusting vxsure's certificate, not to a policy misconfiguration.

## See also

[Access restrictions](access.md), [HTTPS Inspection](sslcert.md), [Network settings](network.md), [FTP browsing](ftp.md), [Architecture and request pipeline](architecture.md).
