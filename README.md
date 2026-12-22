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
until an administrator approves them. Super-account users can also view the
current administrator account list in User management.

### Public administrator requests and approvals

Anyone with the administrator-request page link can submit a request. Supabase
Auth handles signup and email verification according to the project's Auth
settings. The request remains `pending_admin` and cannot use the site until a
super account approves it.

Run this SQL once in the Supabase SQL Editor. It lets the server insert only a
pending administrator profile without granting direct insert access to
`service_role`:

```sql
alter table users.members
  add column if not exists privacy_consent_at timestamptz;

create or replace function public.create_pending_admin_profile(
  p_user_id uuid,
  p_full_name text,
  p_student_id text,
  p_email text
)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into users.members (
    id, full_name, student_id, email, role, privacy_consent_at
  )
  values (
    p_user_id, p_full_name, p_student_id, p_email, 'pending_admin', now()
  );
end;
$function$;

revoke all on function public.create_pending_admin_profile(
  uuid, text, text, text
) from public, anon, authenticated;
grant execute on function public.create_pending_admin_profile(
  uuid, text, text, text
) to service_role;

notify pgrst, 'reload schema';
```

Super-account approval uses a separate function, also restricted to
`service_role`:

```sql
create or replace function public.approve_pending_admin(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update users.members
  set role = 'admin'
  where id = p_member_id
    and role = 'pending_admin';

  if not found then
    raise exception 'Pending administrator account not found'
      using errcode = 'P0002';
  end if;
end;
$function$;

revoke all on function public.approve_pending_admin(uuid)
  from public, anon, authenticated;
grant execute on function public.approve_pending_admin(uuid)
  to service_role;

notify pgrst, 'reload schema';
```

The API also requires super-account access before calling this function. The
function only changes a `pending_admin` profile to `admin`; it does not grant
the browser direct update permission on `users.members`.

To allow super-account users to demote administrators, run this function in
the Supabase SQL Editor as well:

```sql
create or replace function public.demote_admin_to_member(p_member_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $function$
begin
  update users.members
  set role = 'member'
  where id = p_member_id
    and role = 'admin';

  if not found then
    raise exception 'Administrator account not found'
      using errcode = 'P0002';
  end if;
end;
$function$;

revoke all on function public.demote_admin_to_member(uuid)
  from public, anon, authenticated;
grant execute on function public.demote_admin_to_member(uuid)
  to service_role;

notify pgrst, 'reload schema';
```

Only the server-side service role can execute the function, and the API checks
super-account access before calling it. It changes only `admin` profiles to
`member`; it cannot demote the super account.

## Events, RSVPs, and QR check-in

The Events and Event Calendar pages read the existing `public.events` and
`public.event_rsvps` tables. Signed-in members can RSVP and cancel their own
RSVPs. Visitors who are not approved members can RSVP by providing their name,
course, year level, and student ID; a confirmed guest RSVP receives a QR ticket.
Guest RSVP inserts and public attendance totals are handled server-side so guest
details are not exposed through anonymous table reads. Guests should save or
download their ticket because they cannot retrieve it through a member profile.
Administrators create events and edit or delete events, and see RSVP, waitlist,
and check-in totals on event cards. Deleting an event also deletes its RSVP and
ticket records. Administrators can also use the organizer attendee list,
scanner, or manual check-in to manage attendance. The server verifies admin
access before event creation, attendee lookup, or check-in; both event APIs use
the existing `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, and
`REGISTRATION_ALLOWED_ORIGIN` Vercel variables.

Run this migration in the Supabase SQL Editor before deploying guest RSVPs. It
allows null `member_id` values only when required guest details are present,
requires an email for new guest RSVPs, and prevents duplicate active guest
RSVPs for the same event and student ID. Guest student IDs must match
`00-00000` (two digits, a hyphen, then five digits), and year level must be
`1`, `2`, `3`, or `4`.

```sql
alter table public.event_rsvps
  alter column member_id drop not null;

alter table public.event_rsvps
  add column if not exists guest_name text,
  add column if not exists guest_email text,
  add column if not exists guest_course text,
  add column if not exists guest_year_level text,
  add column if not exists guest_student_id text;

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'event_rsvps_guest_details_required'
      and conrelid = 'public.event_rsvps'::regclass
  ) then
    alter table public.event_rsvps
      add constraint event_rsvps_guest_details_required
      check (
        member_id is not null
        or (
          guest_name is not null
          and guest_course is not null
          and guest_year_level is not null
          and guest_student_id is not null
        )
      );
  end if;
  if not exists (
    select 1
    from pg_constraint
    where conname = 'event_rsvps_guest_student_id_format'
      and conrelid = 'public.event_rsvps'::regclass
  ) then
    alter table public.event_rsvps
      add constraint event_rsvps_guest_student_id_format
      check (
        guest_student_id is null
        or guest_student_id ~ '^[0-9]{2}-[0-9]{5}$'
      );
  end if;
  if not exists (
    select 1
    from pg_constraint
    where conname = 'event_rsvps_guest_year_level_range'
      and conrelid = 'public.event_rsvps'::regclass
  ) then
    alter table public.event_rsvps
      add constraint event_rsvps_guest_year_level_range
      check (
        guest_year_level is null
        or guest_year_level in ('1', '2', '3', '4')
      );
  end if;
end
$$;

alter table public.event_rsvps
  drop constraint if exists event_rsvps_guest_email_required;

alter table public.event_rsvps
  add constraint event_rsvps_guest_email_required
  check (member_id is not null or guest_email is not null)
  not valid;

create unique index if not exists event_rsvps_guest_active_student_id_unique
  on public.event_rsvps (event_id, upper(guest_student_id))
  where member_id is null
    and guest_student_id is not null
    and rsvp_status <> 'cancelled';
```

Keep anonymous insert and select access disabled on `public.event_rsvps`.
Member RSVP policies can remain as-is; the guest endpoint uses the server-only
service-role key and accepts only validated guest RSVP fields.

The existing database policies should allow public event reads, authenticated
members to read and manage only their own RSVP rows, and the service role to
access both tables plus `users.members`. The frontend needs authenticated
access to the signed-in member's `users.members.role` row for admin controls.
No event tables are created by the application. Camera check-in requires a
secure browser context (HTTPS, or localhost in development) and camera
permission.

## Community project uploads

Community Projects shows active rows from `public.projects`; owners and admins
can also see inactive rows. Member submissions are inserted after a required
thumbnail is uploaded to the public `project_thumbnails` bucket. The public
URL and Storage object ID are saved with the project when available. The work
status is either `In development` or `Finished`; `is_active` controls
visibility. Run this SQL in the Supabase SQL Editor to configure the policies
and defaults required by the browser client:

```sql
insert into storage.buckets (id, name, public)
values ('project_thumbnails', 'project_thumbnails', true)
on conflict (id) do update
set public = true;

alter table public.projects enable row level security;
update public.projects
set status = 'In development'
where status is null or status not in ('In development', 'Finished');
alter table public.projects
  alter column status set default 'In development',
  alter column status set not null;
update public.projects
set is_active = true
where is_active is null;
alter table public.projects
  alter column is_active set default true,
  alter column is_active set not null;
grant select on table public.projects to anon, authenticated;
grant insert on table public.projects to authenticated;
grant update on table public.projects to authenticated;
grant delete on table public.projects to authenticated;
grant usage on schema users to authenticated;
grant select on table users.members to authenticated;
revoke insert on table public.projects from anon;

drop policy if exists projects_public_read on public.projects;
drop policy if exists "Public projects are viewable by everyone"
  on public.projects;
create policy projects_public_read
  on public.projects
  for select
  to anon
  using (is_active = true);

drop policy if exists projects_authenticated_read on public.projects;
create policy projects_authenticated_read
  on public.projects
  for select
  to authenticated
  using (
    is_active = true
    or member_id = (select auth.uid())
    or exists (
      select 1
      from users.members as member
      where member.id = (select auth.uid())
        and member.role = 'admin'
    )
  );

drop policy if exists projects_authenticated_insert on public.projects;
create policy projects_authenticated_insert
  on public.projects
  for insert
  to authenticated
  with check (true);

drop policy if exists projects_member_update_own on public.projects;
create policy projects_member_update_own
  on public.projects
  for update
  to authenticated
  using (member_id = (select auth.uid()))
  with check (member_id = (select auth.uid()));

drop policy if exists projects_member_delete_own_or_admin on public.projects;
create policy projects_member_delete_own_or_admin
  on public.projects
  for delete
  to authenticated
  using (
    member_id = (select auth.uid())
    or exists (
      select 1
      from users.members as member
      where member.id = (select auth.uid())
        and member.role = 'admin'
    )
  );

drop policy if exists project_thumbnails_member_upload on storage.objects;
create policy project_thumbnails_member_upload
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id = 'project_thumbnails'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

drop policy if exists project_thumbnails_member_cleanup on storage.objects;
create policy project_thumbnails_member_cleanup
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'project_thumbnails'
    and (
      (storage.foldername(name))[1] = (select auth.uid())::text
      or exists (
        select 1
        from users.members as member
        where member.id = (select auth.uid())
          and member.role = 'admin'
      )
    )
  );
```

The upload path starts with the authenticated member UUID, so the Storage
policies permit that member to upload and clean up their own thumbnail only.
Public bucket visibility allows visitors to view thumbnails; it does not grant
permission to upload. The UI also verifies the signed-in user has a matching
`users.members` row before submitting and fills `uploader_name` from that
member's `full_name`; `project_link` is stored as text. Members can update
their own project rows; the UI only shows
the edit action for posts whose `member_id` matches the signed-in member.
Owners can toggle their projects between active and inactive; only active
projects are visible to visitors, while owners and admins can see inactive
posts.
Owners can delete their own projects, and admins can delete any project.
Replacing a thumbnail uploads the new file and updates the project first, then
removes the previous object from Storage. Deleting a project removes its
thumbnail after the row is deleted. If the database update fails, the new
upload is removed instead. If a database operation fails, the form identifies
the failed step.

Project cards also let authenticated members star or unstar projects. Each
member can have only one star per project; `public.projects.star` is maintained
as the public count. Create the star table and policies with:

```sql
begin;

create table if not exists public.project_stars (
  project_id uuid not null
    references public.projects(id) on delete cascade,
  member_id uuid not null
    references users.members(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (project_id, member_id)
);

update public.projects
set star = 0
where star is null;

alter table public.projects
  alter column star set default 0,
  alter column star set not null;

alter table public.project_stars enable row level security;
grant select, insert, delete
  on table public.project_stars to authenticated;

drop policy if exists project_stars_read_own
  on public.project_stars;
create policy project_stars_read_own
  on public.project_stars
  for select
  to authenticated
  using (member_id = (select auth.uid()));

drop policy if exists project_stars_insert_own
  on public.project_stars;
create policy project_stars_insert_own
  on public.project_stars
  for insert
  to authenticated
  with check (
    member_id = (select auth.uid())
    and exists (
      select 1
      from public.projects as project
      where project.id = project_id
        and project.is_active = true
    )
  );

drop policy if exists project_stars_delete_own
  on public.project_stars;
create policy project_stars_delete_own
  on public.project_stars
  for delete
  to authenticated
  using (member_id = (select auth.uid()));

create or replace function public.sync_project_star_count()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if tg_op = 'INSERT' then
    update public.projects
    set star = coalesce(star, 0) + 1
    where id = new.project_id;
    return new;
  end if;

  update public.projects
  set star = greatest(coalesce(star, 0) - 1, 0)
  where id = old.project_id;
  return old;
end;
$function$;

revoke all on function public.sync_project_star_count()
  from public, anon, authenticated;

drop trigger if exists project_stars_sync_count
  on public.project_stars;
create trigger project_stars_sync_count
  after insert or delete on public.project_stars
  for each row
  execute function public.sync_project_star_count();

commit;
```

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
