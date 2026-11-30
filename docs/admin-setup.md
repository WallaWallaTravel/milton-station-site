# Milton Station admin setup

The public site stays static on GitHub Pages. Sign-in, package handoffs, certificate history, and vendor email run on the existing Supabase project **Walla Walla Travel** (`eabqmcvmpkbpyhhpbcij`, `https://eabqmcvmpkbpyhhpbcij.supabase.co`). Nothing in this setup should change the other business’s tables. Every new table, function, and bucket is prefixed `milton_station_` and has row level security.

Apply this after the pull request is on `main` and GitHub Pages has published `https://miltonstation.com/admin/`.

## 1. Database

In the Supabase SQL editor, or with the CLI, apply:

`supabase/migrations/20261130183000_milton_station_admin.sql`

The file is idempotent. It creates:

- `public.milton_station_admins` — who may open `/admin/`. Roles start as `owner` or `admin`. The handoff migration below adds `helper`.
- `public.milton_station_business_settings` — one row of purchaser details, seeded with Milton Station’s Oregon registry information.
- `public.milton_station_certificates` — one row per certificate.
- private bucket `milton_station_certificates` — the filled PDFs.
- `milton_station_private` helper functions used by the policies. That schema is not on the Data API.
- `public.milton_station_auth_user_id(text)` — executable only by `service_role`, used when an invitee already has a login on this shared project.

Anon has no privileges on these tables. Authenticated users can read them only when their user id is in `milton_station_admins`. The handoff migration narrows a helper to their own staff row. They cannot mark a certificate as emailed; the send function does that with the service role.

### Handoffs and the helper role

After the file above, apply:

`supabase/migrations/20261201120000_milton_station_handoffs.sql`

The file is idempotent. It:

- Adds the `helper` role on `milton_station_admins`. A helper can sign in. They are not an admin.
- Changes `milton_station_private.milton_station_is_admin()` so it is true only for `owner` and `admin`. Certificate, settings, storage, and the full staff list stay behind that check. Existing policies pick up the new function.
- Lets a helper read their own staff row and nothing else on `milton_station_admins`.
- Creates `public.milton_station_handoffs`. The signed-in person is stored by a trigger from `auth.uid()`. A typed handler id, name, or email is overwritten. A helper or admin insert is stamped with the current time. Only an owner can keep a different time, correct the details, or void the row. Voided rows stay. Authenticated users cannot delete.

Who can do what, in the database:

| | Helper | Admin | Owner |
| --- | --- | --- | --- |
| Log a handoff as themselves | yes | yes | yes |
| See other people’s handoffs | no | yes | yes |
| Reports, certificates, settings, staff list | no | yes | yes |
| Correct or void a handoff | no | no | yes |
| Invite, remove, or change a role | no | no | yes |

There is no new edge function. Handoffs are written with the signed-in user’s Supabase key, and row level security applies. Do not add a handler field that the browser can set.

## 2. First owner

The migration does not create a login.

1. Dashboard → Authentication → Users → Add user.
2. Create the owner with an email and a password. Confirm the email if the project requires it.
3. Open `supabase/snippets/milton_station_owner.sql`.
4. Replace the placeholder `REPLACE_WITH_OWNER_EMAIL` with that same email. The script stops if the placeholder is still there.
5. Run the script in the SQL editor. It inserts Ryan Madsen, title Owner, role `owner`.
6. Sign in at `https://miltonstation.com/admin/`.

Do not delete that Auth user from the shared project without first removing Milton Station rows that reference them. Removing someone inside the app only deletes the `milton_station_admins` row, and it refuses when that person has handoff records. It does not delete the Auth user, because this project is shared.

## 3. Auth URLs

Dashboard → Authentication → URL configuration:

- Site URL: `https://miltonstation.com`
- Redirect URLs:
  - `https://miltonstation.com/admin/`
  - `https://miltonstation.com/admin`
  - `http://localhost:4173/admin/`
  - `http://127.0.0.1:4173/admin/`

Add any other local port you use. Password reset, invite, and magic-link emails land on `/admin/`.

Leave the project’s “allow new sign-ups” setting however the other business needs it. A stranger who creates an Auth user still cannot open Milton Station admin unless an owner adds them.

The admin pages use the implicit auth flow so the reset link works in the browser that opens it, including GitHub Pages, which has no server to exchange a code.

## 4. Edge functions

From this repo, with the Supabase CLI logged in:

```bash
supabase functions deploy milton_station_invite_admin --project-ref eabqmcvmpkbpyhhpbcij
supabase functions deploy milton_station_remove_admin --project-ref eabqmcvmpkbpyhhpbcij
supabase functions deploy milton_station_send_certificate --project-ref eabqmcvmpkbpyhhpbcij
```

Redeploy all three after the handoff migration, even if a function’s own file barely changed. They share `supabase/functions/_shared/staff.ts`, and that file is bundled at deploy time. The shared check now rejects the `helper` role unless a function opts in. None of these three opt in. Invite and remove still require `owner`. Invite accepts a role of `helper`, `admin`, or `owner`.

`verify_jwt` is off in `supabase/config.toml`. Each function checks the bearer token with `auth.getUser()` and then requires a row in `milton_station_admins`. That keeps browser preflight working and accepts the project’s current signing keys.

`SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` are injected by Supabase. Do not put the service role key in the website.

## 5. Email secrets and DNS

Vendor email uses [Resend](https://resend.com). The free plan covers this volume (about 100 emails a day / 3,000 a month). Download still works before any of this is set; History keeps the PDF.

Create an API key with sending access. Then:

```bash
supabase secrets set --project-ref eabqmcvmpkbpyhhpbcij \
  RESEND_API_KEY=re_your_key_here
```

Optional secrets (defaults shown):

| Secret | Default |
| --- | --- |
| `RESEND_API_KEY` | none — required before email works |
| `MILTON_STATION_FROM_EMAIL` | `Milton Station LLC <certificates@miltonstation.com>` |
| `MILTON_STATION_REPLY_TO` | `info@miltonstation.com` |
| `MILTON_STATION_CC` | `info@miltonstation.com` |
| `MILTON_STATION_SITE_URL` | `https://miltonstation.com` |

The from-address domain must be verified in Resend. The sending admin and `info@miltonstation.com` are copied. Reply-To is `info@miltonstation.com`. The note says the Oregon certificate is offered and that Milton Station will fill out the vendor’s own state form (for example Washington) on request.

### DNS for miltonstation.com

Add the domain (or a subdomain) in the Resend dashboard and copy the records it shows. The DKIM value is unique to the account — do not reuse an example key. Names below are the usual ones for the root domain `miltonstation.com` in Resend’s US East region. If you pick another region, the MX host changes; use the dashboard values.

| Type | Host | Value | Why |
| --- | --- | --- | --- |
| TXT | `resend._domainkey` | the DKIM key Resend displays | proves the mail is from this domain |
| MX | `send` | `feedback-smtp.us-east-1.amazonses.com` priority 10 | bounce / SPF return path (region-specific) |
| TXT | `send` | `v=spf1 include:amazonses.com ~all` | SPF for that return path |

Resend may also offer a tracking CNAME (`links`). Skip it, and turn off open and click tracking on the domain. These messages do not need tracking.

SPF here is on the `send` subdomain, so it does not replace an existing SPF record on the root domain.

If `miltonstation.com` does not already have DMARC, add a TXT record at `_dmarc`:

`v=DMARC1; p=none; rua=mailto:info@miltonstation.com`

Do not overwrite an existing DMARC record.

Resend recommends sending from a subdomain. If you verify `mail.miltonstation.com` instead of the root, set `MILTON_STATION_FROM_EMAIL` to an address on that subdomain, for example `Milton Station LLC <certificates@mail.miltonstation.com>`. The default from-address will not send until its domain is verified.

Invite and password-reset mail is sent by Supabase Auth, not Resend. If those messages are slow or rate-limited, the project can use Resend as custom SMTP later (`smtp.resend.com`, user `resend`, password the API key). That is optional and shared with the other business, so don’t change it unless you mean to.

## 6. What staff do

1. Open `https://miltonstation.com/admin/` (also linked in small type in the public footer). The pages send `noindex`.
2. Sign in. Forgot-password and an email sign-in link are on that page. A helper who needs a new password uses that; the settings page is not available to them.
3. Handoffs is the counter form. It asks for the customer, how many packages, an optional tracking or carrier note, an optional note, and whether ID was checked. The person who handed the package off is whoever is signed in. The form does not ask, and the database will not keep a different person if one is sent. Helpers see only their own recent rows. Admins and owners see everyone’s.
4. The time defaults to the moment you tap Log. An owner can set a different time, correct the customer or the package count, or void a row with a reason. A void is not a delete. Voided rows stay on the recent list and are left out of report counts. An admin cannot void or correct. A helper cannot change a row after it is logged, including the time, so a count cannot be moved into another pay period without the owner.
5. Reports is for owners and admins. Presets are today, this week (Monday–Sunday), this month, and last month, or a custom range. Days are Pacific time. The page shows handoffs and packages per person, a breakdown by day, and each handoff for the person you open. Summary and detail CSV files download from that page. Voided rows are not in the counts or the files.
6. Settings holds the purchaser block (name, registry `265247396`, address, phone, Oregon-only location, what the business sells) and each person’s name, title, and signature. Helpers do not see it.
7. Certificate asks only for the vendor, the goods (a B-Stock / overstock default is filled in; a blanket checkbox swaps in blanket wording), the signer, and a signature. Typed names use a script face. A drawn signature can be saved on the profile. Helpers do not see it, and they cannot call the send function.
8. Download PDF works before email is configured. Email to vendor stores the PDF, then calls `milton_station_send_certificate`.
9. History lists every certificate. Download fetches the private file. Resend emails it again.
10. Owners invite or remove people and can set each person to helper, admin, or owner. An invite to an address that already has a login on this project does not send a second Auth email; they use the password they already have. Someone who has logged a handoff cannot be removed, because the history has to stay attached to them. Change their role instead. Removing a person here does not delete their login on the shared project.

## 7. Local preview

On `localhost` or `127.0.0.1` only, add `?demo=1` to an admin URL (for example `http://127.0.0.1:4173/admin/handoffs/?demo=1`). The pages use sample data in the browser and fill the real Oregon PDF. They do not call Supabase and do not send email. The flag does nothing on `miltonstation.com`.

Add `&as=helper` or `&as=admin` to preview that role. `as=owner` is the default. A helper preview can log a handoff and only sees their own. Reports, certificates, settings, and admins redirect them to the handoff page. Sample handoffs include a voided row so the report can show it left out of the counts.

```bash
python3 -m http.server 4173
```

Open `http://127.0.0.1:4173/admin/` for the real sign-in screen (it will not succeed until the migration and owner seed are applied).

## Libraries on the admin pages

Loaded only under `/admin/`, not on the public site:

- `pdf-lib` 1.17.1 (MIT) — `assets/vendor/pdf-lib.min.js`
- `@supabase/supabase-js` 2.120.0 (MIT) — `assets/vendor/supabase.js`
- Great Vibes from Google Fonts, for typed signatures

The blank form is Oregon Department of Revenue Form 150-800-002 (Rev. 03-17), saved at `assets/forms/or-business-registry-resale-cert_800-002.pdf` so the site can fill it without calling oregon.gov. The certification sentence is the one printed on that form.
