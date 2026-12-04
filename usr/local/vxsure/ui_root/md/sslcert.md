# HTTPS Inspection (Product Knowledge Base)

## Overview

**HTTPS Inspection** lets vxsure see what is actually happening inside encrypted traffic. Most phishing, malware delivery, and data exfiltration today travels over HTTPS, so a proxy that only sees an opaque CONNECT tunnel is blind to it — this section controls whether and how vxsure decrypts that traffic for inspection (Deep Scan), and how strictly it validates the destination site's SSL certificate before doing so.

Deep Scan works by terminating the client's TLS connection at vxsure — presenting a certificate signed by vxsure's own root CA — and separately connecting to the real destination and validating its certificate there, so the decrypted HTTP traffic in between can pass through every other filtering and inspection section normally. This requires a valid root CA certificate to be loaded from this appliance's activation; until that is in place, HTTPS Inspection has no active policy and every CONNECT is tunneled untouched, decrypted by nothing.

By default, general web traffic should be fully verified and fully inspected. The realistic exception is internal or development infrastructure whose certificates are self-signed, whose issuing chain is incomplete because the corporate root is not installed locally, or that is simply expired — common on internal dev/staging servers that were never meant to face the public internet. Rather than relaxing verification globally, an administrator should grant these specific relaxations only to the specific traffic that genuinely needs them, ideally scoped by a Request Type built for those internal hosts rather than opened up for everyone.

## How it works — step by step

1. On every CONNECT, vxsure checks the **Inspection Policies** entries top to bottom and applies the **first** enabled entry whose **Profiles** field matches the connection — this is first-match-wins, not cumulative like Access Profiles.
2. If that entry's **DeepScan** is off, the CONNECT is forwarded as an untouched tunnel — nothing inside it is inspected, and none of that entry's certificate-verification settings apply, because there is no destination certificate to validate in a pure tunnel.
3. If DeepScan is on and the root CA is valid, vxsure completes a TLS handshake with the client using a certificate signed by its own root CA, and separately connects to the real destination to retrieve and validate its own certificate.
4. Before any decrypted content is passed through, vxsure validates the destination's certificate against that entry's three checks, evaluated together: whether the destination presented a certificate at all (**Block Access to Sites that do not have an SSL Certificate**), how severe an error the certificate chain is allowed to have before it is rejected (**Acceptable Errors in SSL Verification**), and whether a hostname or IP mismatch specifically should block regardless of where it falls in that error list (**Block domain mismatch**). A destination that fails validation is blocked rather than silently decrypted and passed through.
5. **Acceptable Errors in SSL Verification** is an ordered list, strictest first. Selecting a level tolerates that error and every error listed above it in strictness — but does not tolerate anything listed below it. Choosing "no error at all" is the strictest possible setting: only a fully valid certificate chain passes.
6. Hostname and IP-address mismatch are handled slightly differently from the rest of that list: even if the chosen error level would otherwise tolerate them, **Block domain mismatch** independently controls whether a mismatch blocks the connection. This lets an administrator, for example, tolerate an incomplete certificate chain on an internal host while still insisting the certificate's name actually matches the host being reached.
7. Once decrypted content is available, it passes through the rest of vxsure's filtering and inspection pipeline exactly as an unencrypted HTTP request would — HTTPS Inspection's own job ends at the point of decryption and destination-certificate validation.

## What it does and does not do

Does:

- Decrypts HTTPS traffic for inspection (Deep Scan) using vxsure's own root CA, when an Inspection Policies entry calls for it.
- Validates the destination's own certificate — presence, error severity, and hostname/IP match — before passing decrypted content through, and blocks a destination that fails that validation.
- Lets specific, scoped traffic get relaxed certificate checks (for example, tolerating a self-signed certificate or an incomplete local chain on internal infrastructure) via an Inspection Policies entry whose Profiles field limits it to that traffic, while every other connection still gets the strict default.
- Applies first-match-wins across Inspection Policies entries — the first enabled entry whose Profiles fit the connection is the only one that governs it.

Does not:

- Does not decrypt or validate anything for a connection whose matching entry has DeepScan off — that traffic is a pure, uninspected tunnel.
- Does not apply any policy at all if the root CA setup has not succeeded — every CONNECT is tunneled untouched in that state, regardless of what the Inspection Policies entries say.
- Does not evaluate every Inspection Policies entry cumulatively — unlike Access Profiles, only the first matching entry governs a given CONNECT; entries below it are never consulted for that connection.

## Schema Fields

### Global field

- **Enabled** (`enabled`) — master switch for the whole section. Off: no Inspection Policies entry is ever applied and Deep Scan never activates; all HTTPS is tunneled untouched. On: policies only take effect once the root CA setup itself has succeeded.

### Inspection Policies entry

- **Enabled** (`enabled`) — disabled entries are skipped; the first enabled entry whose Profiles match wins for each CONNECT.
- **Comment** (`comment`) — an operator note only; it is not used in SSL verification logging.
- **Profiles** (`profiles`) — restricts this entry to connections that already carry one of the listed Access Profiles. Blank matches every connection. A `!`-prefixed value skips the entry when that Profile is present. Entries are checked from the top, and the first enabled entry whose Profiles resolve to a match is the one applied.
- **DeepScan** (`deepscan`) — when on, vxsure performs the client-side TLS handshake described above and decrypts HTTP for inspection. When off, the CONNECT is tunneled without decrypting, and this entry's certificate-verification fields have no effect. Leave this off for protocols that ride on TLS but are not actually HTTP — for example: file-sync clients, version-control clients, and remote-access tools that break when forced through interception.
- **Block Access to Sites that do not have an SSL Certificate** (`block_no_cert`) — on by default: blocks the connection if the destination presents no certificate at all, a common sign of a misconfigured or spoofed endpoint. Off allows such connections to continue.
- **Acceptable Errors in SSL Verification** (`block_err_level`) — the most severe certificate-verification error this entry will still tolerate on the destination's certificate, from an ordered list running from "no error at all" (strictest) through progressively more tolerant conditions such as an incomplete local certificate chain, a self-signed certificate, or an expired certificate. Choosing a level tolerates that condition and everything listed above it in strictness; anything below it still blocks.
- **Block domain mismatch in the web-site SSL certificate** (`block_domain_mismatch`) — on by default: a hostname or IP-address mismatch on the destination's certificate blocks the connection regardless of the Acceptable Errors setting. Off allows a mismatch through even if it would otherwise exceed the chosen error level.

### Setup entry

- **Enabled** (`enabled`), **Comment** (`comment`), **Proxy Host** (`proxy_server`), **Encrypted Password** (`enc_pwd`), **SSL Cache Store Size** (`ssl_cache_store_size`) — these fields are present for operator reference, but the passphrase that actually unlocks and loads the root CA comes from this appliance's activation, not from any entry here, and the cache-size field does not currently change how the outbound SSL session cache sizes itself. Treat this subsection as informational rather than as an active control, and manage the root CA passphrase through activation and certificate files through SSL Certs/Cache instead.

### SSL Certs/Cache

- Download, upload, or refresh the root CA certificate files, and view the current SSL session and context cache. Install the root CA's public certificate on every client that should trust this appliance's Deep Scan.

## Examples

### Inspecting general web browsing by default

- **Inspection Policies entry:** Profiles blank (matches everyone), DeepScan on, Acceptable Errors set strict, Block domain mismatch on.

For example: with a valid root CA loaded and clients configured to trust it, ordinary web browsing is decrypted, validated against a strict certificate policy, and passed through the normal filtering pipeline — this is the entry that should sit last, as the default outcome for anything not matched by a more specific entry above it.

### Tunneling a non-HTTP protocol that happens to use TLS

- **Inspection Policies entry, above the default:** Profiles set to a label for known non-HTTP applications, DeepScan off.
- **Default entry below it:** Profiles blank, DeepScan on.

For example: a sync client or remote-access tool whose traffic is tagged with that Profile is tunneled untouched, because DeepScan-off traffic breaks when decryption is forced on it, while every other HTTPS connection still falls through to the default entry and is inspected normally.

### Scoped relaxation for internal development servers

- **Inspection Policies entry, above the default:** Profiles set to a label applied only to known internal/development hosts, DeepScan on, Acceptable Errors relaxed enough to tolerate a self-signed certificate or an incomplete local chain, Block domain mismatch left on.

For example: internal staging servers using a self-signed certificate, or a certificate whose issuing chain is incomplete because the corporate root was never installed on that build box, still pass through Deep Scan without triggering a certificate block — while Block domain mismatch staying on still catches a genuine hostname mismatch even on this relaxed entry, and every connection outside that Profile still gets the strict default entry.

## How to verify

1. CONNECT to an ordinary HTTPS site and confirm that filters expecting decrypted content (such as antivirus scanning) actually see it when the matching entry's DeepScan is on.
2. Confirm a destination with a genuinely broken certificate (expired, wrong hostname, self-signed) is blocked under the strict default entry, and only passes through when routed to an entry whose Acceptable Errors and Block domain mismatch settings were deliberately relaxed for it.
3. Check **Reports → Detailed logs** for the CONNECT and confirm which Inspection Policies entry actually matched, and what certificate-verification outcome it recorded.
4. After uploading a new root CA or corporate trusted-CA certificate, use SSL Certs/Cache to refresh the cache so the change takes effect without waiting for existing cached entries to expire.
