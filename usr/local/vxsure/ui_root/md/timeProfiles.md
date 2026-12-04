# Time Profiler (Product Knowledge Base)

## Overview

**Time Profiler** labels each connection with **Time Profile** tags based on the appliance's own local clock — for example `business-hours`, `after-hours`, or `weekend`. It does not block or allow anything by itself; it only attaches labels. Other sections, most notably Access Profiles' **Time Schedule** matching, then read those labels to make time-gated decisions — for example, denying social-media Categories only outside `business-hours`, or granting an exception Profile only during a scheduled maintenance window. Time Profiler runs early in request processing, before Request Types and Access Profiles, so its labels are already available by the time those sections evaluate the connection.

## How Time Profiler decides — step by step

1. At the start of processing each request, vxsure clears any Time Profile labels left over from a previous request on the same connection and reads the appliance's local time once for this pass.
2. Enabled entries are walked top to bottom. Each one is tested independently, and **every** entry that matches can add or remove labels — this is not first-match-wins; a later entry's condition can even depend on a label an earlier entry just added (see "Layering" below).
3. Per entry, the checks run in this order:
   - **Time Profiles** — a prerequisite: the connection must already carry one of the listed Time Profile labels (from an earlier entry in this same pass) for this entry to be eligible. Blank ignores this check.
   - **Weekday range** — always evaluated, regardless of whether you have turned this field on or off in the Web UI. The current weekday (Sunday = 0 through Saturday = 6) must fall within the configured range. Because this check always runs, an entry whose weekday range you intended to leave unrestricted must still be set explicitly to cover every day (0–6, or whatever span you actually mean) — leaving it at a narrow default can silently exclude days you meant to include.
   - **Time match mode** decides how the remaining fields combine: **ABSOLUTE** requires the current moment to fall within one continuous window built from the configured start month/day/hour/minute through the end month/day/hour/minute. **ALL RANGES** instead requires the current month, day-of-month, and time-of-day (hour and minute combined into minutes-since-midnight) to each independently fall within their own configured range.
4. On a match, the entry's **Added Time profiles** are attached to the connection, and its **Removed Time profiles** are taken off (if present) — added labels apply before removed ones on the same entry.
5. Processing continues through every enabled entry in the list, accumulating and removing labels as it goes, and the final label set is what downstream sections (chiefly Access Profiles' Time Schedule matching) see.

::: warn
**The Weekday range field is always active, even when its on/off switch in the Web UI is turned off.** A day range left at its default can quietly narrow an entry to a single day without any visible warning — always set an explicit weekday range on every entry, rather than relying on it being ignored.
:::

::: warn
**A backwards hour range matches nothing.** If the configured start hour is later than the end hour (for example, 17 to 9, intending "evening through morning"), the resulting time-of-day window can end up empty rather than wrapping past midnight — the entry silently never matches. Split an overnight window into two entries instead: one from the start hour to 23:59, and one from 00:00 to the end hour.
:::

## Layering Time Profiles

Because every matching entry applies (not just the first), you can build up a specific label from a more general one across several entries: an early entry adds a broad label like `weekend`, and a later entry restricts itself to connections already carrying `weekend` in its own **Time Profiles** field, adding a more specific label like `weekend-evening` on top. This lets Access Profiles gate policy on the more specific label without repeating the weekday and hour logic in every downstream entry.

## Schema Fields

### Global fields

- **Enabled** — the master switch for the section. Off: no Time Profile labels are added or removed for any connection, and downstream Time Schedule matching never has anything to see.

### Entry fields

- **Enabled (`enabled`)** — disabled entries are skipped entirely and never add or remove labels.
- **Comment (`comment`)** — an operator note describing why this entry exists; this section only ever labels connections by time, so the comment is your record of intent.
- **Trace Entry (`profile_tracing`)** — when on, vxsure writes a native log line for each Time Profile label this entry adds or removes. Turn off again after testing.
- **Time Profiles (`timeprofiles`)** — a prerequisite: this entry only applies to connections that already carry one of the listed labels from an earlier entry in the pass. Blank means the entry ignores existing labels. Prefix a label with `!` to require its absence instead.
- **Month range (`tmonth`)**, **Day range (`tday`)**, **Weekday range (`tweekday`)**, **Hour range (`thour`)**, **Minute range (`tminute`)** — inclusive bounds. Hour and minute combine into one minutes-since-midnight window in ALL RANGES mode; in ABSOLUTE mode, all five fields together build the single start and end timestamps.
- **Time match mode (`matchmode`)** — **ABSOLUTE**: the current local time must fall between one start timestamp and one end timestamp built from the configured fields. **ALL RANGES**: month, day-of-month, and time-of-day must each independently fall in their own configured range.
- **Added Time profiles (`add_time_profiles`)** — labels attached to the connection when this entry matches; a label already present is left as-is.
- **Removed Time profiles (`remove_time_profiles`)** — labels taken off the connection when this entry matches, if present. Applied after Added Time profiles on the same entry.

## Examples

### Business hours, Monday through Friday

For example: labeling ordinary office hours so other sections can loosen or tighten policy around them.

- **Configuration:** Weekday range Monday–Friday, Hour range 9–17, Minute range 0–59, Time match mode **ALL RANGES**, Added Time profiles `business-hours`.
- **Result:** every connection between 09:00 and 17:59 local time on a weekday carries `business-hours`. An Access Profiles entry can then deny non-essential Categories whenever `business-hours` is absent, or the reverse, by negating the same label.

### Lunch window

- **Configuration:** Weekday range Monday–Friday, Hour range 12–13, Time match mode **ALL RANGES**, Added Time profiles `lunch-time`.
- **Result:** the label is present only during the configured lunch-hour window on weekdays local time — useful for briefly relaxing a restriction (streaming media, for example) during a defined break.

### Absolute maintenance window

- **Configuration:** Time match mode **ABSOLUTE**, month/day/hour/minute fields set to a specific maintenance weekend's start and end, Added Time profiles `maintenance`.
- **Result:** the label is present only inside that one absolute window — suited to a one-time exception (for example, opening a vendor's update servers) rather than a recurring weekly pattern.

### Layering a narrower label on a broader one

- **Configuration:** entry A — weekend days, Added Time profiles `weekend`. Entry B, below it — Time Profiles `weekend` (prerequisite), evening hours, Added Time profiles `weekend-evening`.
- **Result:** Saturday-night traffic ends up carrying both `weekend` and `weekend-evening`, and a downstream Access Profiles entry can target the more specific label without repeating entry B's own weekday and hour configuration.

## How to verify

1. Turn on **Trace Entry** on the entry you expect to match, then generate a request from within and outside its intended window, and check the native logs for the label it added or removed.
2. Open **Reports → Detailed logs** and check the Time Profiles recorded against the request.
3. Confirm the appliance's system clock and configured timezone — Time Profiler always uses the appliance's own local time, never the client's.
4. If an entry that should always apply seems to exclude certain days, double-check its Weekday range is explicitly set to cover every day you intend — the on/off switch next to that field does not actually disable the check.
