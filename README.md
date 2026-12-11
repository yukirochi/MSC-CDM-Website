# React + TypeScript + shadcn/ui

Vite app using React, TypeScript, Tailwind CSS v4, and shadcn/ui component aliases.

## Development

```sh
npm install
npm run dev
```

## Add shadcn/ui components

```sh
npx shadcn@latest add card
```

The button component is already installed and can be imported with
`import { Button } from "@/components/ui/button"`.

## Team roster

The Our Team page fetches its roster from the public officers spreadsheet as
CSV whenever the page loads. Keep the headers `Name`, `Position`, `Image Link`,
and `Role Description`; the description header may also be `Description` or
`Desction`. Add profile URLs in the optional `LinkedIn` column to enable the
profile buttons; blank entries show disabled buttons.
Spreadsheet edits appear on a page refresh without a site rebuild. The sheet
must allow anyone with its link to view it. Google Drive photo links are
converted to thumbnail requests and are not shown as clickable links.

## Registration submissions

Registration records are written to a restricted Google spreadsheet and
`users.registration_applications` in Supabase. Applicant files are stored in
the private Supabase Storage bucket `application-documents`, inside a folder
named for the applicant's Supabase user ID. Do not put applicant data in the
public officers spreadsheet. The registration API creates an `Applications`
tab and its header row if missing. If the tab already has a header row, it
must match the API's expected columns; update its first row before deploying
this migration. Existing historical Google Drive file IDs are not converted
to Supabase paths.

The Vercel API uses server-side OAuth for Google Sheets only. Enable the Google
Sheets API in the same Google Cloud project as the OAuth client. The account
authorized by OAuth must be able to edit the private registration spreadsheet.

The default spreadsheet ID is the private registration resource provided for
this integration. The corresponding environment variable below is an optional
override.

Create an OAuth consent screen, enable the Sheets API, and add the Google
Sheets scope used by this integration. Create an OAuth client ID of type
**Desktop app**.
For an External consent screen in Testing status, add the Google account that
will authorize the integration as a test user. From the repository root, run
`node scripts\google-oauth-setup.mjs`, enter the client ID and secret, open the
printed URL, and authorize the account that owns or can edit the registration
spreadsheet. The script prints a refresh token and the
environment-variable names to configure. Keep the output private. This
one-time authorization is for the site backend; applicants do not sign in with
Google.
For local development, put the generated variables in the ignored `.env.local`
as well as the needed Vercel environment scopes.

Set these Vercel environment variables for the API:

| Variable | Value |
| --- | --- |
| `GOOGLE_OAUTH_CLIENT_ID` | OAuth client ID; server-side only, never prefix with `VITE_` |
| `GOOGLE_OAUTH_CLIENT_SECRET` | OAuth client secret; store as a Vercel Secret |
| `GOOGLE_OAUTH_REFRESH_TOKEN` | Refresh token from the local setup script; store as a Vercel Secret |
| `REGISTRATION_SHEET_ID` | ID of the private registration spreadsheet |
| `REGISTRATION_SHEET_TAB` | Optional tab name; defaults to `Applications` |
| `REGISTRATION_ALLOWED_ORIGIN` | Exact website origin, e.g. `https://example.org` |
| `REGISTRATION_TOKEN_SECRET` | Random secret of at least 32 characters |
| `REGISTRATION_ENABLED` | Defaults to enabled; set to `false` to suspend submissions |
| `REGISTRATION_PRIVACY_NOTICE_APPROVED` | Defaults to enabled; set to `false` to suspend submissions |
| `TURNSTILE_SECRET_KEY` | Cloudflare Turnstile secret key |
| `SUPABASE_URL` | Supabase project URL; server-side API configuration |
| `SUPABASE_ANON_KEY` | Supabase anon/publishable key used by the server for Auth signup |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role secret; server-side only, never prefix with `VITE_` |
| `SUPABASE_PRIVACY_NOTICE_APPROVED` | Must be `true` only after the updated notice is approved |
| `VITE_SUPABASE_URL` | Public Supabase project URL for signed browser uploads |
| `VITE_SUPABASE_ANON_KEY` | Public Supabase anon/publishable key for signed browser uploads |

Generate `REGISTRATION_TOKEN_SECRET` locally with
`node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.
Create a Cloudflare Turnstile widget for the production hostname and use its
site key and secret key in the variables above.

Supabase Auth handles password hashing. The member API never stores the
password in Google Sheets or the `users.members` profile table. The profile
table should use `id` as the matching Supabase Auth user UUID and contain
`full_name`, `email`, and `student_id`; remove its `password` column or make
it nullable and unused. The `users` schema must be exposed to the Supabase
Data API, and the service role must have access to it.

Create a **private** Storage bucket named `application-documents` and set its
maximum file size to 10 MB. The backend creates short-lived signed upload URLs;
the browser's anon key cannot write arbitrary files. Configure
`VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` for the same Vercel
environments as the website.

Migrate the application table's three document columns:

```sql
alter table users.registration_applications
  drop column if exists cv_drive_file_id,
  drop column if exists ovrf_drive_file_id,
  drop column if exists letter_of_intent_drive_file_id,
  drop column if exists documents_folder_id,
  add column if not exists cv_path text,
  add column if not exists ovrf_path text,
  add column if not exists letter_of_intent_path text;
```

The application endpoint inserts through `supabase.schema('users')` and stores
the private object paths. On upload or database failure, it attempts to remove
uploaded objects and temporary account data. If a Google Sheets write fails
after the Supabase insert, it also attempts to roll back the Supabase
application, files, profile, and Auth account.

The final application step asks for a password and confirmation; the
confirmation must match. The client creates the Supabase Auth account and
profile, uploads the files to private Storage, then submits the application to
Supabase and Sheets. These services cannot provide a fully atomic transaction,
so check each destination if the app reports a rollback failure.

Do not set `VITE_SUPABASE_REGISTRATION_ENABLED=true` or
`SUPABASE_PRIVACY_NOTICE_APPROVED=true` until the published privacy notice and
consent language have been updated to explain Supabase Auth and profile data
storage and approved for use. The form remains disabled unless the public
`VITE_SUPABASE_REGISTRATION_ENABLED` value is exactly `true`.

If the Google OAuth consent screen is External and remains in Testing status,
Google may expire refresh tokens after seven days. For a persistent deployment,
publish the consent screen and complete any verification Google requires for
the Sheets scope.

The form is enabled when `VITE_TURNSTILE_SITE_KEY`,
`VITE_SUPABASE_REGISTRATION_ENABLED=true`, `VITE_SUPABASE_URL`, and
`VITE_SUPABASE_ANON_KEY` are configured. Set
`VITE_REGISTRATION_ENABLED=false` or
`VITE_PRIVACY_NOTICE_APPROVED=false` to suspend it. The attached notice is
served from `public/data-privacy-consent-notice.pdf`. These `VITE_` values are
public; never put credentials in them. The browser uploads documents directly
to Supabase Storage using a short-lived signed upload URL; each file is
limited to 10 MB.

Registration writes directly to the configured production spreadsheet tab
and Supabase Storage bucket. There is no test-mode submission path; remove any old
`REGISTRATION_TEST_MODE`, `VITE_REGISTRATION_TEST_MODE`,
or `REGISTRATION_TEST_SHEET_TAB` variables from Vercel. The API is enabled by default when its required
credentials and Turnstile configuration are present. Set
`REGISTRATION_ENABLED=false` or
`REGISTRATION_PRIVACY_NOTICE_APPROVED=false` on the server to suspend
submissions. Turnstile and Google OAuth must be configured.

Do not enable submissions until the privacy notice and consent language are
approved, the production origin and credentials are configured, and the
Turnstile widget is configured. Ensure the approved notice explains
the collection and handling of applicant information, Google Sheets storage,
Supabase Auth account/password processing, the member profile table,
Supabase Storage for applicant documents, and the Cloudflare Turnstile check.

The registration page links to the supplied privacy notice PDF.

## Facebook embed

The homepage uses Facebook's Page Plugin to embed the public Page timeline.
It does not require a Meta app or access token. Facebook controls the embedded
feed's appearance, and the Page must be public and unrestricted for the timeline
to display. Visitors' browser privacy settings or content blockers may also
prevent the embed from loading. See the
[Page Plugin documentation](https://developers.facebook.com/docs/plugins/page-plugin/).
