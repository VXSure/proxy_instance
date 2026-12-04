# First Configuration (Product Knowledge Base)

## Overview

This is the path a new administrator follows on a freshly installed, running vxsure appliance to reach a safe, minimal, working state before building out the rest of policy: only the clients you intend to serve can use the proxy, a real browser can successfully fetch pages through it, and — critically — you know exactly where to look to explain why any one request was allowed or blocked.

vxsure configuration has two independent layers, and this page only touches the first one:

- **Web UI policy** — the sections you configure from the browser-based administration interface (Access restrictions, Access Profiles, and every other policy section). This is where day-to-day security decisions live, and it is what this walkthrough configures.
- **Process tunables** (startup.ini) — host- and process-level settings such as the default listen address, thread limits, and log verbosity, loaded once at process start rather than read from policy. These matter mainly when a Web UI default does not fit your environment; see the startup.ini tunables topic. You do not need to touch them to reach a first, working configuration.

Do not skip the Access restrictions step below. A newly installed appliance with a reachable listen socket and no Access restrictions configured yet will, depending on **Default Access Policy**, either deny everyone (safe but useless) or — if that policy is set to Allow before any restrictions are added — let anyone who can reach the socket use the proxy. Treat "lock down who may connect" as the real priority even though the numbered walkthrough below covers the service check first, for the practical reason that you cannot configure a Web UI that is not running.

## The first-configuration path — step by step

Follow these in order. Each step depends on the one before it: there is no point testing a browser (step 4) before Access restrictions are in place (step 3), and no point reaching for the Web UI at all before the service is confirmed running (step 1).

### 1. Confirm the service is running

Check the appliance service status. If it reports stopped, start it. If it fails to start, run it in the foreground instead of as a background service for this first attempt — foreground mode prints startup errors directly to the console instead of only to log files, which is the fastest way to see a misconfiguration (a listen address already in use, a permissions problem, or similar) on a box you are setting up for the first time.

Once the service is confirmed running, open the Web UI from a machine that can reach the appliance's management address.

### 2. Confirm how clients will reach vxsure

Open **Network settings → Listen**. You should see at least one enabled entry with an IP and port — commonly port 8080 for proxy traffic. Each enabled Listen entry binds when the service starts; if you add or change a Listen entry, the change only takes effect after the service is restarted, not on a simple configuration save.

If the Listen list is empty, vxsure does not fail to start — it falls back to the default bind address and port defined in startup.ini. That is a safety net for an untouched appliance, not something to rely on for a real deployment: add an explicit Listen entry for the address and port you actually intend clients to use.

It is common, and often a good idea from day one, to run two separate Listen entries: a broad one for proxy traffic reachable from the client network, and a second, narrower one bound only to a management address for the Web UI. You can then use the **Interface** match field in Access restrictions to require that Web UI logins only succeed on the management listener, keeping the administration interface off the general client-facing socket.

### 3. Lock down Access restrictions

Open **Access restrictions**. This is the section that decides whether a connection is allowed onto vxsure at all — everything else in the product, including Access Profiles and every content filter, only ever sees traffic that Access restrictions has already let through.

For a first, safe configuration:

1. Set **Default Access Policy** to **Deny**. This means the Allow list is checked first: a connection must match something in the Allow list to get through at all, and the Deny list is only consulted afterward to override a match. Starting from Deny means an empty or incomplete Allow list fails safe — nothing gets through by accident.
2. Leave **Kerberos / SSO** off for this first pass. Add single sign-on once IP-based access is already working and you are ready to integrate a directory.
3. Add exactly one entry to the **Allow list** that matches your office or lab network by IP address, and grant it the Access rights your deployment needs immediately — typically **Proxy requests**, **HTTP requests**, and **CONNECT requests**, so browsers can both make plain HTTP requests and tunnel HTTPS. Only also grant **Web interface** on this entry if the same network should be able to reach the administration UI.

Two details matter enormously here, both because they are easy to get wrong and because nothing in the Web UI warns you when you do:

- **IP Address ranges use a hyphen, not CIDR.** Write `10.0.0.0-10.255.255.255`, not `10.0.0.0/8`. A CIDR-style value will not match the way you expect.
- **A blank match field means "match anything."** An Allow entry with no IP Address, no Interface, and no identity restriction at all matches every connection that reaches it. Always fill in at least IP Address, Interface, or an identity requirement on this first entry — an empty Allow entry with the Web interface right granted is an open door to your administration interface from anywhere the listener is reachable.

### 4. Point a browser at the proxy and test

From a PC inside the range you just allowed, set its HTTP and HTTPS proxy to the appliance's address and the listen port you confirmed in step 2 (for example `10.0.0.5:8080`). Browse to a plain HTTP site first. If your clients do not yet trust the appliance's certificate for HTTPS interception, leave HTTPS Inspection alone for day one and test HTTP only — fetching an HTTPS site through an uninspected connection is a reasonable secondary check, but it will not exercise Access restrictions any differently.

Open **Reports → Detailed logs** and confirm your test request appears, showing the client's username (or an anonymous marker if you have not configured authentication yet), the requested URL, and the outcome. Seeing the request here at all is the proof that traffic is reaching vxsure and being evaluated — if nothing shows up, the request never reached the proxy in the first place (wrong proxy address or port in the browser, a firewall in the way, or the service not actually listening where you think it is).

As a deliberate negative test, temporarily edit the Allow entry's IP Address to a range that excludes your test PC, save, and reload the page — the browser should now fail to use the proxy. This confirms Access restrictions is actually being enforced and not merely present. Restore the correct range immediately afterward.

### 5. Add one Access Profiles rule

Access restrictions decided *whether* the client may connect at all. **Access Profiles** decides *what* an already-connected client may fetch — which categories, sites, or applications are permitted.

Open **Access Profiles → Default Policies** (or **Secondary Policies**) and add one entry you can test safely: DENY a single test host, or a category if your categorisation feed is already populated. Choose **DENY** as the Action for a hard block, or **DO NOT BYPASS** if you specifically want to prevent the temporary-bypass cookie from letting a user click through. Save, then repeat the browser test from step 4 against that host or category — you should see a block page, and Detailed logs should show a profiles-related filter reason against that request.

### 6. Know where to look when something fails

Before you build out the rest of policy, get comfortable with the troubleshooting loop you will use constantly afterward:

1. Note the time, the client's IP address, and the requested URL.
2. Search **Reports → Detailed logs** for that request, and read the filter name and filtering reason columns — they name the section and entry that decided the outcome.
3. If you need to see the decision from the client's own perspective, and only on a test network, turn on debugging response headers (**System configuration → Send Debugging Headers To → CLIENT**) and inspect the response headers in the browser's developer tools. Turn this back to NONE the moment you are done — leaving it on exposes internal policy detail to every client on a production network.

## Examples

### Allow the office network, deny everyone else

For example: on the single Allow list entry — Enabled on; Comment `LAN proxy users`; IP Address `10.0.0.0-10.255.255.255` (your real office range, hyphen form); Access rights Proxy requests, HTTP requests, CONNECT requests; Profiles, LDAP Profiles, and User name left blank so the entry matches by IP alone. With Default Access Policy set to Deny and no other entries in either list, a PC inside that range can use the proxy and a PC outside it is denied outright with a closed connection.

### Confirm enforcement with a negative test

For example: with the Allow entry above in place and working, edit its IP Address to `10.1.0.0-10.1.0.255` — a range that does not include your test PC — save, and reload a page in the test browser. The browser should fail to reach the internet through the proxy. Restore the original range and confirm the browser works again. This two-minute check catches the single most common first-configuration mistake: an Allow entry that looks right but was saved against the wrong subnet.

### Block one test site for everyone

For example: an Access Profiles entry — Enabled on; Comment `Block example test host`; matching the test host or category your lab uses; Action DENY. Requests to that host now return a block page, and Detailed logs show a profiles-related filter name and reason on the matching request.

## How to verify

1. Confirm the service reports running before doing anything else — a Web UI you cannot reach means every later step is moot.
2. Confirm the Listen entry you expect is enabled and, after any change, that the service has been restarted — Listen changes do not take effect on a configuration save alone.
3. Read the Allow list top to bottom before trusting it: Access restrictions evaluates first-match-wins per list, so a broad entry sitting above your intended entry will silently claim every connection meant for the one below it, with no warning anywhere in the Web UI.
4. Generate one allowed and one denied test request, and confirm both appear correctly in Detailed logs with the outcome and filter reason you expect.
5. Confirm the Access Profiles test entry blocks only what you intended, and that Detailed logs attribute the block to Access Profiles rather than Access restrictions — the two sections produce different filter reasons, and confusing one for the other is a common early debugging mistake.

## Where to go next

Once this baseline is working, reasonable next steps — each with its own topic in this documentation set — are: adding Kerberos/SSO or system authentication so Detailed logs show real usernames instead of anonymous connections; integrating LDAP so policy can match on directory groups; enabling HTTPS Inspection once you have planned client certificate trust; turning on cloud categorisation and application signature matching for content-aware Access Profiles; and enabling malware scanning through the built-in scanner, ClamAV, or an ICAP service.
