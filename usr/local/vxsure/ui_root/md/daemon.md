# vxsure Daemon (Product Knowledge Base)

## Overview

The vxsure daemon is the single running process that does the actual proxying: it accepts every client connection, applies whichever policy is currently loaded from the Web UI, and forwards permitted traffic on to its destination (directly, or via an upstream/parent proxy, if one is configured). Everything else described in this Knowledge Base — Access restrictions, Authentication, Access Profiles, filters, DLP, logging — is policy that this one process evaluates on each connection. None of it takes effect unless the daemon itself is running with that policy loaded.

This page covers the appliance-level facts an administrator needs when operating the daemon directly, outside the Web UI: how to start, stop, and check it; what its own command-line options do; where its key files live on the appliance; and how it reacts to a policy change made through the Web UI.

## How it works — step by step

1. **Start.** The daemon starts as a background service. On startup it reads its own startup configuration, opens its configured listeners, loads the currently saved policy, and begins accepting connections.
2. **Accept.** Each new client connection lands on one of the configured listener sockets (see Network settings for how listeners and interfaces are configured).
3. **Evaluate.** The connection runs through the request pipeline — Access restrictions, Authentication, Access Profiles, filters, and the rest — using whichever policy is currently loaded in memory.
4. **Forward or block.** A permitted request is forwarded to its destination; a denied request instead receives a block response and the connection is closed.
5. **Log.** Every completed transaction is written to the relevant log families as it finishes (see Logs and Diagnosis).
6. **React to policy changes.** Saving a change in the Web UI updates the running daemon's policy for most sections without requiring a restart — the daemon simply applies the new policy to the next connections it evaluates. A small minority of low-level settings instead require a restart, because they affect resources (such as listener sockets) that the daemon only opens once, at startup.
7. **Stop.** On a stop request, the daemon finishes or drops any in-flight connections cleanly and exits.

## Service control

The daemon is managed like any other appliance service, with the usual set of controls:

- **Start** — bring the daemon up as a background service.
- **Stop** — shut the daemon down cleanly.
- **Restart** — stop followed by start; use this after a change that specifically requires a restart to take effect (a small minority of settings — most policy edits apply live, with no restart needed).
- **Status** — report whether the service is currently running.
- **Foreground** — run the daemon attached to the current session instead of as a background service, so its own startup output and any immediate errors are visible directly. Used for first-time setup and low-level troubleshooting, not for normal day-to-day operation.

## Command-line options

The daemon binary itself accepts only a small number of direct command-line flags, separate from both the Web UI and from startup configuration:

- **Foreground flag** — run without the normal service double-fork, keeping the process attached to the invoking session. This has the same effect as the service control's Foreground verb, and is used mainly for debugging a startup problem where the service manager's own summary is not detailed enough.
- **Version flag** — print the daemon's build version and exit immediately, without starting the proxy at all. Useful for confirming exactly which build is installed before comparing appliances or filing a support request.

Almost everything else an administrator would think of as a startup option — listen addresses, thread and connection limits, log verbosity, and similar host-level tunables — is not a command-line flag at all. It is read from the daemon's own startup configuration at launch, which is a separate configuration layer from the Web UI's policy sections documented throughout the rest of this Knowledge Base; changing it is a deliberate, restart-requiring step, not routine day-to-day tuning.

## Where things live on the appliance

An administrator troubleshooting the daemon from outside the Web UI generally needs to know these locations:

| What | Location |
|---|---|
| Daemon binary | `/opt/vxsure/bin/vxsure` |
| Service account | runs as `vxs` |
| PID file | `/var/run/vxsure/vxsure.pid` |
| Init script (service control) | `/etc/init.d/vxsure` |
| systemd unit | `/etc/systemd/system/vxsure.service` |
| Startup configuration | `/opt/vxsure/startup.ini` |
| Active policy (what the Web UI edits) | `/usr/local/vxsure/security/policies/config.xml` |
| Web UI files | `/usr/local/vxsure/ui_root/` |
| Logs | `/var/log/vxsure/` (native, extended/detailed, config, performance) |
| On-disk cache | `/var/cache/vxsure/` |

The Web UI itself is served from the appliance and browsed at its own configured hostname (`http://vxsure.cfg/` by default).

These are fixed appliance locations, not something normally edited by hand day to day — the Web UI is the supported way to change policy, and a startup-configuration edit is a deliberate, restart-requiring step rather than routine tuning.

::: note
The active policy file is what every Web UI section — Access restrictions, Access Profiles, and every other configurable section — ultimately reads from and writes to. Editing it directly outside the Web UI is unsupported, and risks putting the running daemon and the Web UI's own view of policy out of sync with each other.
:::

## Subscription and background updates

While running, the daemon periodically refreshes several things on its own schedule, entirely in the background: application-signature and content-signature databases, categorisation feeds, and related license/subscription state. This refresh does not require restarting the daemon or interrupting any active connection. See Subscription for license status, and Cloud and Categorisation Feeds for how these background updates affect categorisation and application detection on live traffic.

## Common problems

- **The service shows stopped, but was not deliberately stopped.** Check status first, then start it. If it will not stay running, use Foreground mode instead of the background service so the actual startup error is visible directly, rather than only a generic failure summary.
- **A Web UI change does not seem to take effect.** First confirm the change was actually saved, not just entered into a field. Most sections apply live; a restart is a reasonable next step only for the small set of settings that specifically require one — restarting to "fix" a section that should already apply live usually just masks the real problem.
- **Need to confirm exactly which build is installed.** Use the version flag rather than inferring it from the Web UI, especially when comparing two appliances or preparing a support request.
- **Suspected conflicting or unexpected policy.** Check Config logs (see Logs and Diagnosis) for the most recent changes and who made them before assuming the daemon itself is misbehaving — most "the daemon is acting strangely" reports turn out to be an unnoticed policy change.

## How to verify

1. Check service status — a healthy daemon reports as running, with a valid PID file present.
2. Confirm the daemon is actually accepting connections by generating one test request through the proxy and checking that it appears in **Reports → Detailed logs**.
3. After any change expected to require a restart, restart the service and re-test rather than assuming it applied live.
4. If startup itself is in question, stop the service and start it in Foreground mode instead, so any error surfaces immediately rather than only in a log file after the fact.
5. Use the version flag to confirm the installed build matches what you expect, particularly right after an upgrade.
