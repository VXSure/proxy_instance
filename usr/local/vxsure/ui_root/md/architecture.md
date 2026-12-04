# Architecture and request pipeline (Product Knowledge Base)

## Overview

vxsure sits between client browsers (or other HTTP/HTTPS/FTP clients) and the Internet, or an upstream proxy. Every connection is handled by a worker that processes one HTTP transaction at a time — or, for HTTPS, a CONNECT tunnel that may or may not get decrypted for inspection, depending on **HTTPS Inspection**.

This page describes the order in which a live request actually moves through the Web UI sections — which check runs first, second, and so on, and what each stage's job is. It answers questions like "why did this request get blocked, and by which section?" and "why didn't my rule fire?"

vxsure has two separate configuration layers:

- **Web UI policy** — Access restrictions, Access Profiles, and every filter/scanner section covered by this documentation corpus. This is what an administrator edits day to day.
- **Process-level tunables** — listener fallback behaviour, thread counts, log verbosity, TLS/sync settings, and similar. These are edited on the appliance itself, outside the Web UI, and are not covered here.

::: note
**The order you configure sections in is not the order a live request passes through them.** Set things up in this order — **Network settings** (where vxsure listens), then **Access restrictions** (who may connect at all, and with what rights), then **Access Profiles** (which sites and content are allowed) — and only then everything else (HTTPS Inspection, antivirus, filters, Caching), because each later stage depends on the people and labels the earlier ones establish. The step-by-step walk below is the *runtime* order, which loops back through some of these sections more than once per request — that repetition is normal, not a bug.
:::

## How a request is processed — step by step

A request is **either HTTPS or HTTP, never both in sequence** — HTTPS only becomes an ordinary HTTP request internally if HTTPS Inspection decides to decrypt it (step 15). The walk below is precisely sequential; a stage that blocks the request always stops everything after it.

1. **Network settings** accepts the incoming connection at the configured listen address and port. At this point vxsure has only accepted a TCP connection — it hasn't read the request itself yet.

2. **The request headers are read.** If the client disconnects before sending a complete request, the connection is simply dropped here — there is nothing to inspect and nothing to log as a policy decision.

3. **System configuration** applies in the background from this point on. It doesn't accept or reject a request on its own; it supplies settings later stages rely on — connection timeouts, which ports CONNECT tunnels are permitted to use (checked in step 16), and a compression/buffering setting that quietly decides whether a downloaded response will be fully buffered for inspection or streamed straight through. That buffering choice, made here, matters a great deal later (see the streamed-vs-buffered note in step 27).

4. **Host check.** vxsure takes a first look at where the request is headed and blocks obviously unsafe, internal, or malformed destinations immediately — the connection is closed with a block page, and nothing below this step runs for that request. This same check also determines whether the request is actually addressed to the Web UI itself (the appliance's own configuration console) rather than an ordinary destination — which changes several of the steps that follow.

5. **Time Profiler, Application Signatures, Request Types, Categorize Web-Sites, and SSqore all run — unless this is a Web UI request, in which case all five are skipped entirely** and the walk continues at step 10. For an ordinary site visit:
   - **Time Profiler** notes what time window the request falls in — day of week, time of day — so that Access Profiles entries restricted to certain hours can apply correctly.
   - **Application Signatures** works out what application is actually making the request (not just "a browser"), so policies aimed at a specific application can match it.
   - **Request Types** classifies the request itself — matching the domain and URL — and attaches the resulting labels for Access Profiles to use.
   - **Categorize Web-Sites** looks the destination up against your own locally-maintained category entries.
   - **SSqore** only runs if the destination still has no category after the check above: it performs a live cloud lookup as a last resort and returns a category label. See [SSqore](ssqore.md).
   - None of these five block a request by themselves — they only attach labels that Access Profiles reads next.

6. **Access Profiles is evaluated for the first time.** It works out what its verdict would be — Allow or Deny — based on everything gathered so far, but does not act on that verdict yet. (This first check runs even for a Web UI request, using whatever labels are available — which, per step 5, is none.)

7. **Authentication.** vxsure works out who is asking — an LDAP directory lookup, or local system authentication — following the same match logic described in [Access Restrictions](access.md).

8. **Access Profiles is evaluated a second time**, now that the connection's identity and directory group memberships may be known. The verdict can change from step 6 once identity is known.

9. **Speed Limits** can apply bandwidth and concurrent-connection caps here. This happens before Access restrictions has finished granting the connection's full set of rights (step 16) — worth knowing if a limit seems to take effect earlier than expected.

10. If the request carries an upload body, it is held onto at this point — accepted from the client, but not yet inspected. Inspection happens later, in step 18.

11. **Request-modify stage.** Several checks run here, and any one of them can answer the request directly on its own, skipping everything below down to step 24:
    - **Content modifier** can rewrite the outgoing request's headers here (find/replace style rules), but it never answers a request by itself — it always lets the request continue afterward, rewritten or not.
    - **External applications** can hand the request off to a script or program you configure, for custom authentication, logging, or rewriting that vxsure's built-in features don't cover. If that program returns a complete response, vxsure sends it to the client as-is and stops here.
    - **ICAP** can also step in at this point — not only on downloads — if a rule is configured to apply to requests. On the way in, it works the same way External applications does: the ICAP server can answer on vxsure's behalf before the destination is ever contacted.
    - A subscription/entitlement check also runs in this stage: if the appliance's subscription has exceeded what it currently permits, the request can be stopped here with a renewal notice instead of continuing. See [Subscription](subscription.md).
    - Whichever of these answers the request first stops the rest of this stage. If none of them answers it, the request simply continues.

12. **Access Profiles is evaluated a third time.**

13. **The request now branches**, depending on what it's for — this is the point where a Web UI request finally diverges from an ordinary one:

    - **Web UI request:** the console is served here and processing for this request stops. Critically, **Access Profiles content policy never applies to the console** — even if the three Access Profiles checks above computed a Deny verdict, that verdict is simply never enforced on this path, so a mistaken Deny elsewhere can never lock you out of the configuration screen. Who may reach the console *at all* is still governed by Access restrictions (its Interface/IP Address fields are the way to restrict console access to a management network) — and the Header filter module is bypassed for the console as well. Actually changing configuration, rather than just viewing it, requires a separate console-access right beyond simply reaching the console.

    - **HTTPS (a CONNECT request):**
      1. Access restrictions must grant the **CONNECT requests** right for this client, or the connection is blocked here.
      2. System configuration's configured CONNECT port range is checked next — a port outside that range stops the request.
      3. **HTTPS Inspection** then decides whether to decrypt this connection or leave it as an opaque tunnel:
         - If it decrypts, the request re-enters this walk at step 2, "The request headers are read," and continues from there as an ordinary HTTP request — every step below (Access Profiles, filters, scanners) now applies to it.
         - If it doesn't decrypt, the connection becomes a raw, byte-for-byte relay between client and destination. Nothing past this point can see inside it — no header filter, no cookie filter, no response-side Access Profiles, no scanning of any kind. That is an inherent limit of an encrypted tunnel vxsure never decrypted, not a deliberate policy choice.

    - **HTTP:**
      1. Access restrictions must grant the **HTTP requests**, **Proxy requests**, or **Transparent proxying** right (whichever applies to how this client is connecting), or the connection is blocked here.
      2. **Redirect** gets a look next — a matching rule sends back a redirect response immediately and the request stops here.

14. If the request carries an upload, it is inspected now, before the destination is ever contacted:
    - **Application Signatures** and **Request Types** both run again, refining the earlier guess now that the upload's actual content is available.
    - **Access Profiles** is checked a fourth time, now that the upload's content type is known.
    - **Clam antivirus** scans the upload for malware.
    - **SqScan** — vxsure's own built-in scanner — also scans it, with no external service to depend on.
    - **Image analyzer** scores any image content in the upload and can block or replace anything that scores above the threshold you set.
    - **DLP** looks for sensitive data leaving the network, combining MIME-type rules with OCR/text scoring on whatever it can extract from the upload. DLP only ever looks at the upload — it does not run again on the response that eventually comes back.
    - Exactly which of these runs first, second, and so on depends on which scan engines are actually installed on your appliance, not on one fixed order built into vxsure. Whichever module blocks first stops the request right there with a block page.

15. **Caching** checks whether this request can be served from a local copy instead of going out to the destination.

16. **DNS Blacklist** — a matching entry blocks the request here, before vxsure even attempts to connect to the destination.

17. A proxy-loop check catches a request that would otherwise end up routing back to vxsure itself, then **Proxy chain** decides whether this request goes to an upstream proxy or straight to the destination.

18. From here, the path differs by protocol:

    - **HTTP** continues below.
    - **CONNECT (an undecrypted tunnel)** ends here: the client receives a "connection established" response and the rest is a raw byte relay — none of the steps below run on this path.
    - **FTP** does its own login (separate from, and in addition to, the Access restrictions check already performed earlier) and follows a shorter path: a directory listing receives no scanning, no categorization, and no Access Profiles check at all. A downloaded file goes through the same antivirus chain as an HTTP download if it is fully buffered first, or no scanning at all if it is streamed. FTP never gets a Response Types classification or a response-side Access Profiles check on any path — that is a genuine, permanent gap in coverage compared to HTTP, not a smaller version of the same thing.

19. **On the HTTP path, the outgoing request headers are sent to the destination**, passing through, in order: **Header filter** (the first matching entry in a list decides the outcome), **Cookie filter** (the opposite — the *last* matching entry decides), **Elevated Privacy** (strips third-party cookies first, then Referer/Origin, then User-Agent, as its level is turned up), and **Content modifier** again for anything the other three don't cover.

20. **The response is fetched** — either it's already available from Caching, or vxsure retrieves it: reusing an already-open, idle connection to the same destination if one exists, or opening a fresh one and completing a proxy handshake first if routing through an upstream proxy that requires one. A failed connection attempt is retried automatically, up to a small fixed number of times, and retrying stops early if the client itself has already disconnected.

21. **Response Types** makes a first classification pass based on the response headers alone.

22. **Access Profiles** is checked again, now against what those response headers say.

23. **Redirect** can rewrite a redirect response coming back from the destination itself.

24. **Prefetching** sets up to fetch linked objects on the page ahead of time, before the browser asks for them.

25. Whether the response body gets inspected at all now depends entirely on the buffering decision made back in step 3:
    - **If the response is streamed** rather than fully downloaded, only a basic Access Profiles check runs against it — nothing else inspects it: no antivirus, no image analysis, nothing. This is worth testing directly if scan coverage matters to you (try downloading something large) — it is easy to assume every download gets scanned when a streamed one simply doesn't.
    - **If the response is fully downloaded first**, **Response Types** and **Access Profiles** are both re-checked against the real, downloaded content type, and then **SqScan**, **Clam antivirus**, **Image analyzer**, **Text analyzer**, **ICAP**, and **External applications** all get a chance to inspect the actual body — Text analyzer works differently from its neighbors here, adding up scores across every matching rule rather than stopping at the first one, so several mild matches together can block a page that no single one would have on its own. A match on any of these stops the request with a block page; otherwise the response is sent to the client.

26. The request is logged.

## Verified gaps and non-claims

- **Subscription**, **Content Signatures**, and **Suggested Profiles** are not part of the live pipeline above: Subscription is a licensing/entitlement check that can interrupt the flow at the point noted in step 11, not a content-policy stage with its own list of entries; Content Signatures and Suggested Profiles exist as Web UI sections, but neither currently runs against a live request — there is nothing to place them at in this walk because nothing actually executes for them yet.
- **WCCP** governs how traffic reaches vxsure in the first place (network-level redirection so clients need no proxy setting of their own) — it is not a step in what happens *after* a request has already arrived, so it is not part of this walk either. Confirm its current working status in your build before relying on it for a transparent deployment.

## How to verify

1. For a request you expect to be blocked, check **Reports → Detailed logs** for that connection: the recorded filter name and reason tell you which stage in the walk above actually stopped it, rather than guessing from the symptom alone.
2. If a Deny you expect from Access Profiles doesn't seem to apply, confirm you're not looking at a Web UI request (step 13) — content policy never applies to the console, by design, regardless of what Access Profiles would otherwise decide.
3. If a large file downloads without ever being scanned, check whether it was streamed rather than buffered (step 25) — this is expected behavior for streamed responses, not a scanning failure.
4. If HTTPS traffic seems completely invisible to every filter and scanner, confirm HTTPS Inspection actually decrypted that connection (step 13) rather than passing it through as an opaque tunnel — an undecrypted tunnel is a hard limit, not a misconfiguration to chase in some other section.

## See also

[Access restrictions](access.md), [Browser configuration](browser-configuration.md), [SSqore](ssqore.md), [Subscription](subscription.md).
