# Subscription (Product Knowledge Base)

## Overview

**Subscription** is the Web UI screen for license status and activation-key management. It does not carry a policy list of entries the way most other sections do — it controls one thing: whether the appliance currently considers its subscription valid, and, through that, whether certain signature-driven labeling and background update features are allowed to keep running.

An expired subscription is **not** the same as an Access restrictions denial. Users can continue browsing through vxsure while a subscription is expired — what stops is specifically the signature-dependent labeling and update paths described below, plus an occasional interruption described in step 4.

## What you can do here

- View current subscription and license information (the same information is also available under **Reports → License/Users Info**).
- Upload an activation key file when renewing or registering the appliance.

## How it works — step by step

1. **On every request, vxsure re-checks subscription validity** and marks the connection as either valid or expired for that request. This is a per-request check, not a one-time state set at startup.
2. **While a connection is marked expired, Application Signatures does not run at all for it** — no vendor or built-in signature rule is evaluated, no application or request-type label from Application Signatures is attached, and this is recorded in the security log against the filter name "subscription."
3. **Header filter is also skipped entirely for a connection marked expired** — no header-filtering entry is evaluated for it, allow or deny, while the subscription is invalid.
4. **At certain points while a request is being processed, an expired subscription can interrupt it with a renewal notice instead of the normal response** — this happens only occasionally (not on every single request) and does not amount to a permanent block: browsing continues normally in between. The same renewal-notice mechanism can also interrupt Image analyzer processing specifically, in addition to ordinary page loads.
5. **Background subscription accounting** runs independently of any single request: it communicates with the licensing service, refreshes the appliance's entitlement status, and drives the scheduled update jobs for several other features — application signatures, content signatures, categorization feeds, and trusted certificate updates among them.
6. **Uploading a new activation key** is only accepted while the current subscription state permits it; an uploaded key file is validated and applied by the appliance's own security handling.

::: warn
Do not assume an expired subscription silently blocks all traffic the way an Access restrictions denial does. What actually stops is Application Signatures, Header filter, and the update paths listed above — everything else continues to function, aside from the occasional renewal-notice interruption in step 4.
:::

## Examples

### Renewing after expiry

For example: open **Subscription**, upload the new activation key file provided by your vendor, and wait for the subscription to refresh (or restart the service if your standard procedure calls for it). Once **License/Users Info** shows valid dates again, Application Signatures and Header filter both resume normally on new connections, and scheduled updates for signatures and categorization feeds pick back up.

## How to verify

1. Check **Reports → License/Users Info** and **Modules Status** for current subscription state.
2. Look at native security logs for entries naming the filter "subscription" with a reason of "expired" to confirm which requests were actually affected.
3. After renewal, confirm Application Signatures statistics resume updating and that **Reports → Detailed logs** shows an application-signature label populated again on new connections.
4. If Header filter rules appear not to be firing, check subscription status before assuming the Header filter configuration itself is wrong — an expired subscription is a common, easy-to-miss cause.
