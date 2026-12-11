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

Registration records are written directly to
`users.registration_applications` in Supabase. Applicant files are stored in
the private Supabase Storage bucket `application-documents`, inside a folder
named for the applicant's Supabase user ID. Registration no longer writes to
Google Sheets or uses Google OAuth. The public officers spreadsheet used by
the Our Team page is separate and unchanged. Existing historical Google Drive
file IDs are not converted to Supabase paths.

Set these Vercel environment variables for the API:

| Variable | Value |
| --- | --- |
| `REGISTRATION_ALLOWED_ORIGIN` | Exact website origin, e.g. `https://example.org` |
| `REGISTRATION_TOKEN_SECRET` | Random secret of at least 32 characters |
| `REGISTRATION_ENABLED` | Defaults to enabled; set to `false` to suspend submissions |
| `REGISTRATION_PRIVACY_NOTICE_APPROVED` | Defaults to enabled; set to `false` to suspend submissions |
| `SUPABASE_URL` | Supabase project URL; server-side API configuration |
| `SUPABASE_ANON_KEY` | Supabase anon/publishable key used by the server for Auth signup |
| `SUPABASE_SERVICE_ROLE_KEY` | Supabase service-role secret; server-side only, never prefix with `VITE_` |
| `SUPABASE_PRIVACY_NOTICE_APPROVED` | Must be `true` only after the updated notice is approved |
| `VITE_SUPABASE_URL` | Public Supabase project URL for signed browser uploads |
| `VITE_SUPABASE_ANON_KEY` | Public Supabase anon/publishable key for signed browser uploads |

Generate `REGISTRATION_TOKEN_SECRET` locally with
`node -e "console.log(require('node:crypto').randomBytes(32).toString('base64url'))"`.

Supabase Auth handles password hashing. The member API never stores the
password in `users.registration_applications` or the `users.members` profile
table. An applicant's sign-in account is created in Supabase Auth, but no
`users.members` row is created until an administrator approves the application.
The profile table should use `id` as the matching Supabase Auth user UUID and
contain `full_name`, `email`, `student_id`, and `role`; remove its `password`
column or make it nullable and unused. The `users` schema must be exposed to
the Supabase Data API, and the service role must have access to it.

Run this migration in the Supabase SQL Editor. Existing profiles become
`member` by default, and applications that already have a member profile are
marked approved. The migration also removes any old foreign key from
`registration_applications` to `members`, since pending applicants do not have
a member profile yet:

```sql
alter table users.members
  add column if not exists role text;

update users.members
set role = 'member'
where role is null;

alter table users.members
  alter column role set default 'member',
  alter column role set not null;

alter table users.registration_applications
  add column if not exists status text;

update users.registration_applications registration
set status = case
  when exists (
    select 1
    from users.members member
    where member.id = registration.user_id
  ) then 'approved'
  else 'pending'
end
where status is null;

alter table users.registration_applications
  alter column status set default 'pending',
  alter column status set not null;

-- Pending applications have no members row; remove any old FK to members.
do $migration$
declare
  existing_foreign_key record;
begin
  for existing_foreign_key in
    select constraint_row.conname
    from pg_constraint constraint_row
    where constraint_row.contype = 'f'
      and constraint_row.conrelid =
        'users.registration_applications'::regclass
      and constraint_row.confrelid = 'users.members'::regclass
  loop
    execute format(
      'alter table users.registration_applications drop constraint %I',
      existing_foreign_key.conname
    );
  end loop;
end;
$migration$;

grant usage on schema users to service_role;
grant select on table users.members to service_role;
grant select, insert, update, delete
  on table users.registration_applications to service_role;
revoke insert, update, delete on table users.members from anon, authenticated;
revoke all on table users.registration_applications from anon, authenticated;

create or replace function public.approve_registration_application(
  p_submission_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
declare
  application_record users.registration_applications%rowtype;
begin
  select *
  into application_record
  from users.registration_applications
  where submission_id = p_submission_id
    and status = 'pending'
  for update;

  if not found then
    raise exception 'Pending application not found'
      using errcode = 'P0002';
  end if;

  insert into users.members (id, full_name, email, student_id, role)
  values (
    application_record.user_id,
    application_record.full_name,
    application_record.personal_email,
    application_record.student_id,
    'member'
  );

  update users.registration_applications
  set status = 'approved'
  where submission_id = p_submission_id;
end;
$function$;

revoke all on function public.approve_registration_application(uuid)
  from public, anon, authenticated;
grant execute on function public.approve_registration_application(uuid)
  to service_role;
```

The approval function inserts the member profile and marks the application
approved in one database transaction. Its execute permission is restricted to
`service_role`; the API additionally verifies the caller's Supabase session and
requires `members.role = 'admin'`. Assign the first administrator directly in
the SQL Editor after verifying the account:

```sql
update users.members
set role = 'admin'
where email = 'admin@example.com';
```

Administrators can open **User management** from their profile to review and
accept pending applications. Their own application is excluded from that
list. Administrators can request 10-minute signed links to each applicant's
private CV, OVRF, and letter of intent. Applicants cannot log in as members
until an administrator approves them.

## Lobby slider management

An administrator sees **Manage slider** on the lobby carousel. The lobby reads
active slider rows from `public.slider_images` in
`display_order` order and renders their public URLs from the `slider_pics`
bucket. Make the bucket public for visitors and run this SQL once to allow
public reads while keeping all writes behind the admin API:

```sql
update storage.buckets
set public = true
where id = 'slider_pics';

alter table public.slider_images enable row level security;
grant select on table public.slider_images to anon, authenticated, service_role;
revoke insert, update, delete
  on table public.slider_images from anon, authenticated;

drop policy if exists slider_images_public_read on public.slider_images;
create policy slider_images_public_read
  on public.slider_images
  for select
  to anon, authenticated
  using (is_active = true);

create or replace function public.publish_slider_images(
  p_storage_paths text[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if p_storage_paths is null
    or cardinality(p_storage_paths) = 0
    or array_position(p_storage_paths, null) is not null
  then
    raise exception 'At least one slider image is required';
  end if;

  if exists (
    select 1
    from unnest(p_storage_paths) as paths(storage_path)
    group by storage_path
    having count(*) > 1
  ) then
    raise exception 'Duplicate slider image paths are not allowed';
  end if;

  delete from public.slider_images;

  insert into public.slider_images (
    id,
    created_at,
    storage_path,
    display_order,
    is_active
  )
  select
    pg_catalog.gen_random_uuid(),
    now(),
    paths.storage_path,
    (paths.ordinality - 1)::integer,
    true
  from unnest(p_storage_paths) with ordinality
    as paths(storage_path, ordinality);
end;
$function$;

revoke all on function public.publish_slider_images(text[])
  from public, anon, authenticated;
grant execute on function public.publish_slider_images(text[])
  to service_role;
```

Only an authenticated admin can request upload URLs or publish. Uploads are
limited to JPG, PNG, WebP, GIF, and AVIF images up to 10 MB. Publishing replaces
the table order, then removes all other objects from the dedicated `slider_pics`
bucket. If storage cleanup fails after publication, the admin page reports it;
publishing again retries cleanup.

For login, the browser also needs read-only access to the signed-in member's
profile. Enable row-level security and grant authenticated users access only to
their own `members` row:

```sql
grant usage on schema users to authenticated;
grant select on table users.members to authenticated;

alter table users.members enable row level security;
drop policy if exists members_read_own_profile on users.members;
create policy members_read_own_profile
  on users.members
  for select
  to authenticated
  using (id = (select auth.uid()));
```

Login verifies email and password with Supabase Auth, then loads
`users.members` by the authenticated user's UUID. Passwords are never read
from or compared against the profile table. If email confirmation is enabled
in Supabase Auth, members must confirm their address before they can log in.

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
uploaded objects and temporary account data.

The final application step asks for a password and confirmation; the
confirmation must match. The client creates the applicant's Supabase Auth
account, uploads files to private Storage, then submits the application to
`users.registration_applications`. It does not create a `users.members` row.
Only administrator approval creates the member profile. Supabase Auth, the
application table, and Storage cannot provide a fully atomic registration
transaction, so check for leftover account data or files if the app reports a
rollback failure.

Do not set `VITE_SUPABASE_REGISTRATION_ENABLED=true` or
`SUPABASE_PRIVACY_NOTICE_APPROVED=true` until the published privacy notice and
consent language have been updated to explain Supabase Auth and profile data
storage and approved for use. The form remains disabled unless the public
`VITE_SUPABASE_REGISTRATION_ENABLED` value is exactly `true`.

The form is enabled when `VITE_SUPABASE_REGISTRATION_ENABLED=true`,
`VITE_SUPABASE_URL`, and
`VITE_SUPABASE_ANON_KEY` are configured. Set
`VITE_REGISTRATION_ENABLED=false` or
`VITE_PRIVACY_NOTICE_APPROVED=false` to suspend it. The attached notice is
served from `public/data-privacy-consent-notice.pdf`. These `VITE_` values are
public; never put credentials in them. The browser uploads documents directly
to Supabase Storage using a short-lived signed upload URL; each file is
limited to 10 MB.

Registration writes directly to the configured Supabase project and Storage
bucket. Remove the obsolete `GOOGLE_OAUTH_*`, `REGISTRATION_SHEET_*`, and
`REGISTRATION_TEST_SHEET_TAB` variables from Vercel. There is no test-mode
submission path; remove any old `REGISTRATION_TEST_MODE` or
`VITE_REGISTRATION_TEST_MODE` variables as well. The API is enabled by default
when its required credentials are present. Set
`REGISTRATION_ENABLED=false` or
`REGISTRATION_PRIVACY_NOTICE_APPROVED=false` on the server to suspend
submissions. Supabase must be configured.

Do not enable submissions until the privacy notice and consent language are
approved, the production origin and credentials are configured, and the
Supabase project is configured. Ensure the approved notice explains the
collection and handling of applicant information, Supabase Auth account and
password processing, the member and application tables, Supabase Storage for
applicant documents.

Registration no longer uses Turnstile. Removing this bot check reduces
protection against automated submissions; configure rate limiting or monitor
for abuse before opening public registration.

The registration page links to the supplied privacy notice PDF.

## Landing page event posts

The bottom of the landing page lists published rows from
`public.event_posts` with their related `public.event_post_photos`, ordered by
photo display order. Administrators can create, edit, and delete posts there. The
tables must use the supplied event-post schema and its foreign key from
`event_post_photos.post_id` to `event_posts.id`.

Create the public `post` Storage bucket, then run this SQL to allow visitors to
read published posts and their photos. Writes are handled by the admin API and
do not require public or authenticated write policies:

```sql
update storage.buckets
set public = true
where id = 'post';

alter table public.event_posts enable row level security;
alter table public.event_post_photos enable row level security;

grant select on table public.event_posts, public.event_post_photos
  to anon, authenticated, service_role;
revoke insert, update, delete
  on table public.event_posts, public.event_post_photos
  from anon, authenticated;

drop policy if exists event_posts_public_read
  on public.event_posts;
create policy event_posts_public_read
  on public.event_posts
  for select
  to anon, authenticated
  using (is_published = true);

drop policy if exists event_post_photos_public_read
  on public.event_post_photos;
create policy event_post_photos_public_read
  on public.event_post_photos
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.event_posts
      where event_posts.id = event_post_photos.post_id
        and event_posts.is_published = true
    )
  );
```

The API uses the existing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and
`REGISTRATION_ALLOWED_ORIGIN` settings and verifies the caller's admin role.
Photos upload to `post/<post-id>/...`; failed uploads or photo-row inserts
trigger cleanup of the incomplete post and its uploaded files. Deleting a post
removes its stored photos before deleting the row.

## Facebook embed

The homepage uses Facebook's Page Plugin to embed the public Page timeline.
It does not require a Meta app or access token. Facebook controls the embedded
feed's appearance, and the Page must be public and unrestricted for the timeline
to display. Visitors' browser privacy settings or content blockers may also
prevent the embed from loading. See the
[Page Plugin documentation](https://developers.facebook.com/docs/plugins/page-plugin/).
