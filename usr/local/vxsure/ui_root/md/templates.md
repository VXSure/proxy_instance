# Templates (Product Knowledge Base)

## Overview

**Templates** are the named pages and files vxsure serves whenever it needs to show something other than the requested content — a block page, an error page, a placeholder image, or a notice. Other sections never embed page content themselves; they simply ask for a template **by name** (for example, a block page named `blocked`, or an error page named `error`), and this section resolves that name to an actual file. That indirection is what lets you replace vxsure's default block pages with your own branded versions without touching the sections that trigger them.

Beyond mapping names to files, Templates is also the last step of a three-part mechanism for sending a denied user into an isolated browsing session instead of a dead-end block page — see "Routing a block into an isolated session" below.

## How Templates resolves a name — step by step

1. Whenever another section needs to send a template (a block page from Access Profiles, a keyword-filter block page, an antivirus notice, and so on), it asks Templates to resolve a specific name.
2. Configured entries are walked top to bottom. An entry is skipped if it is disabled, or if its **Name** field is blank.
3. **Profiles** gates the entry the same way it does elsewhere: the connection must already carry one of the listed Access Profiles for the entry to be eligible (blank Profiles matches every connection).
4. **Name** is compared case-insensitively against the requested name. The **first** enabled, profile-matching entry whose Name equals the requested name wins — later entries with the same Name are never reached for that request. This is how you serve a different page to different groups under the same template name: put the more specific Profile-gated entry above the general one.
5. If no configured entry matches, vxsure falls back to its own built-in default page for that name, so a missing or misconfigured entry never results in a blank response — the user still sees a generic version of the intended page.
6. Once an entry is selected: a **FILE** entry sends the file's bytes (loaded from disk when the configuration was last applied) with the entry's **Mime type** and **Response code**. An **EXECUTABLE** entry instead runs the configured program and sends whatever HTTP response that program produces on its standard output — including a status code and Content-Type the program supplies itself.
7. If **Parsable** is on, the body is scanned for variable placeholders before being sent, and connection details (such as the requested URL, the reason for the block, or the client's identity) are substituted into the page text. If Parsable is off, the file's bytes are sent exactly as stored.

## Routing a block into an isolated session

Ordinarily, a denied request just gets a block page — the user's browsing stops there. vxsure can instead route a denied user into a Remote Browser Isolation (RBI) session, where the risky site is rendered in a disposable, sandboxed session elsewhere and only a safe video-like stream reaches the user's real browser. This is a three-part chain across three sections, with Templates supplying the final piece:

1. A curated domain list (in Request Types) marks matching hosts with a dedicated Request Type meant specifically for isolation-worthy destinations — vxsure's built-in catalog includes an example named **RBI ONLY** for exactly this purpose.
2. An Access Profiles entry matches that Request Type, sets its Action to **Deny**, and — instead of leaving the connection as a flat block — also adds an isolation Profile to it (the built-in catalog's example is named **RBI**). The connection is still technically denied, but it now carries a marker saying it should be handled specially.
3. A Templates entry, gated to that isolation Profile, maps the block to a dedicated isolation-session page instead of the generic block page. This is the step that actually routes the user into the isolated session rather than a dead end — everything upstream only produces a deny decision with a Profile attached; Templates is what turns that Profile into a different page.

For this to render cleanly, pair the isolation Profile with one that strips the response's own Content-Security-Policy first (vxsure's catalog names this example **Drop Original CSP** — see the Header Filter documentation), since the isolation page is itself served as a response and is subject to the same CSP-merging behavior as any other page. Separately, the isolation service's own domain needs its own Access Profiles entry allowing it through cleanly — otherwise the isolated session itself would be blocked before it can load.

## Schema Fields

Templates has no section-wide (global) settings — every field lives on the entry itself.

### Entry fields

- **Enabled (`enabled`)** — when off, this entry is ignored when vxsure resolves a template name.
- **Comment (`comment`)** — an operator note; logged when the entry is loaded.
- **Profiles (`profiles`)** — the connection must carry at least one listed Access Profile for this entry to be eligible. Blank matches every connection. When several entries share the same **Name**, the first enabled entry whose Profiles match wins.
- **Name (`name`)** — the identifier other sections use to request this template (for example `error`, `blocked`). Matched case-insensitively; an entry with a blank Name is always skipped.
- **File (`file`)** — the path to the template file. A relative path resolves under the templates directory. Used when loading the file for this entry.
- **Mime type (`mime`)** — the Content-Type sent with a FILE entry. Blank defaults to a generic binary type. For an EXECUTABLE entry, the Content-Type is instead taken from the program's own HTTP response when it supplies one.
- **Response code (`code`)** — the HTTP status code sent with this template, when set to a non-zero value. Zero means vxsure uses whatever status code the triggering event supplied, or a built-in default if none was given.
- **Type (`type`)** — **FILE** sends the static file's contents; **EXECUTABLE** runs an external program and sends its output as the HTTP response (requires external program execution to be enabled on the appliance).
- **Parsable (`parsable`)** — when on, `%variable%` placeholders in the body are substituted with connection details before the response is sent. When off, the stored bytes are sent as-is.

## Examples

### Branded block page

For example: replacing vxsure's default block page with a company-branded one.

- **Configuration:** Name `company-block`, Type FILE, File `block.html`, Mime type `text/html`, Parsable on, Response code 403.
- **Result:** any section that requests the template `company-block` (typically an Access Profiles Deny entry) gets your branded HTML page back, with connection details substituted into it, and an HTTP 403 status.

### Different pages for different groups, same name

- **Configuration:** entry A — Name `blocked`, Profiles `Staff`, File `staff-block.html`; entry B below it — Name `blocked`, Profiles blank, File `guest-block.html`.
- **Result:** connections carrying the Staff Access Profile get entry A's page when `blocked` is requested; every other connection falls through to entry B. The order matters — the more specific, Profile-gated entry must sit above the general one, or it will never be reached.

### Falling back to a built-in default

- **Configuration:** no entry configured for the name `error`.
- **Result:** whenever a section requests the `error` template, vxsure serves its own compiled-in default error page instead of failing with no response at all.

### Executable template

- **Configuration:** Type EXECUTABLE, File pointing to a small server-side script, Parsable off.
- **Result:** at send time, vxsure runs the script and forwards whatever HTTP response (status, headers, and body) it prints to standard output — useful for a block page that needs to look up something dynamic, such as the requesting user's ticket status, before rendering.

## How to verify

1. Trigger the block or notice you configured (for example, deny a request through Access Profiles, or exceed a Text analyzer threshold) and confirm the expected page is shown.
2. Check native logs for template loading and "template not found" errors after a configuration change.
3. Confirm the file exists under the templates directory with the expected content — a file changed on disk after the configuration was last applied needs a configuration reload before a FILE entry picks up the change.
4. Inspect the `X-vxsure-Template` response header (visible when **System configuration → Send Debugging Headers To** is on) to confirm which template name was actually sent for a given response.

## Related sections

- Access Profiles — a Deny action invokes a block template by name.
- Header Filter — the Drop Original CSP pattern that keeps an isolation or block page's own CSP from merging incorrectly with the destination's.
