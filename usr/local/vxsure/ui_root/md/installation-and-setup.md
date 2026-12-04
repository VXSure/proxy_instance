# Installation and setup (Product Knowledge Base)

## Overview

This page covers getting a vxsure appliance from nothing to a running service you can log into. For configuring policy once it's already running, start at [Access restrictions](access.md) instead — this page stops at the point where the Web UI first becomes reachable.

::: note
**Current distribution channel (confirmed as of August 2026, re-check before relying on it):** vxsure is currently distributed as the **vxsure ISO** — a bootable appliance image. A directly installable package repository and a cloud-init provisioning image are both in progress but not yet publicly available. If you were expecting to install vxsure through your system's package manager or launch it from a cloud-init template, that path isn't ready yet — use the ISO for now. This is a point-in-time operational fact about how the product is currently shipped, not something that changes with the software itself, so confirm it is still current before treating it as settled.
:::

## How it works — step by step

1. **Obtain the current vxsure ISO** through your usual vxsure distribution channel, and boot it — either as a virtual machine, with the ISO attached as install media, or on dedicated hardware. Follow the on-screen installer through to completion.
2. **Once installation finishes and the appliance reboots, vxsure's own post-install setup runs automatically**, with no further action needed from you. This automated setup is confirmed to run fully on a Debian-based system; on a Red Hat–based system, only the dependency-package installation step runs automatically — the DNS resolver and DNS Blacklist setup described below is not configured for you on that path, and needs to be done separately.
3. **The automated setup does the following**, in order, on a Debian-based system:
   - Suspends any process-monitoring service temporarily, if one is already present, so it doesn't interfere with the install.
   - Detects which Linux distribution family it's running on, to decide which of the remaining steps apply.
   - Creates a dedicated **`vxs`** service account and adds it to the system's `root` group. vxsure itself runs as this account, not as `root`.
   - Removes any leftover files recorded from a previous installation on the same machine, if one existed.
   - Installs every supporting system package vxsure depends on, including:
     - Kerberos and SASL components, which is why **Kerberos / SSO** and **LDAP** authentication work without any extra package installation on your part — see [Integrate LDAP](ldap.md).
     - OCR components, which is why **DLP** and **Image analyzer** can extract and score text from images without any extra setup — see [DLP](dlp.md).
     - A set of general-purpose system utilities the appliance relies on internally.
   - Stops the vxsure service if it happens to already be running (relevant on a re-install or upgrade).
   - Configures a local DNS resolver on the appliance itself, tuned for appliance use, with IPv6 disabled and the zone data that **DNS Blacklist** depends on already in place.
   - Copies the full appliance file tree into place on the system.
   - Stands up a local DNS blacklist server bound only to the appliance's own loopback address, feeding the **DNS Blacklist** zone.
   - Enables the vxsure service so it starts automatically on every subsequent boot, and starts it immediately.
4. **Confirm the service is actually running** by checking its status through your system's standard service-management command (for example, `systemctl status vxsure` or the equivalent for your distribution). If it isn't running, start it the same way.
5. **Open the Web UI.** Browse to `http://vxsure.cfg/` from a machine that can reach the appliance's network interface. From this point on, all policy configuration happens through the Web UI, not through anything installed automatically above.

## Not verified — do not assume

- The ISO installer's own on-screen wizard (partitioning choices, network prompts, disk-space requirements) has not been separately walked through and verified for this documentation — don't describe specific installer screens as fact without checking them yourself against the current ISO.
- No specific public download location for the ISO is documented here — obtain it through your usual vxsure distribution channel rather than assuming a particular URL.

## What to do next

- [Access restrictions](access.md) — lock down who may connect before opening the appliance up further.
- [Browser configuration](browser-configuration.md) — point client browsers at the appliance.
- [Network settings](network.md) — confirm or change the listen address if it isn't already what you expect.
- [Subscription](subscription.md) — activate or renew the license.

## How to verify

1. After installation, confirm the vxsure service reports a running state through your system's service-management command.
2. Confirm `http://vxsure.cfg/` loads the Web UI from a machine on the appliance's network.
3. If Kerberos/SSO or LDAP authentication doesn't work as expected, confirm you're on the fully-automated (Debian-based) installation path rather than one where only dependency packages were installed automatically.
4. If DNS Blacklist doesn't appear to be resolving anything, confirm the local DNS resolver and blacklist server were actually set up during installation — on a Red Hat–based install, this step needs to be done manually rather than assumed.
5. Check **Subscription** and activate the appliance before relying on any subscription-dependent feature — see [Subscription](subscription.md).

## See also

[Access restrictions](access.md), [Browser configuration](browser-configuration.md), [Subscription](subscription.md), [DNS Blacklist](dnsbl.md), [Integrate LDAP](ldap.md), [DLP](dlp.md).
