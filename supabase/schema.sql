create table if not exists public.admin_authorizations (
  user_id uuid primary key references auth.users (id) on delete cascade,
  role text not null check (role in ('reviewer', 'admin', 'super_admin')),
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  tracking_code text not null unique
    check (tracking_code ~ '^LSPD-[0-9]{4}-[A-HJ-NP-Z2-9]{6}$'),
  submission_token uuid not null unique,
  character_name text not null check (char_length(character_name) between 2 and 100),
  discord_username text not null check (char_length(discord_username) between 2 and 100),
  discord_user_id text not null check (discord_user_id ~ '^[0-9]{17,20}$'),
  character_age smallint not null check (character_age between 1 and 99),
  timezone text not null check (char_length(timezone) between 2 and 100),
  previous_character_names text not null default '' check (char_length(previous_character_names) <= 1000),
  roleplay_experience text not null check (char_length(roleplay_experience) between 2 and 3000),
  law_enforcement_experience text not null default '' check (char_length(law_enforcement_experience) <= 3000),
  previous_departments text not null default '' check (char_length(previous_departments) <= 2000),
  reason_for_leaving text not null default '' check (char_length(reason_for_leaving) <= 2000),
  availability text not null check (char_length(availability) between 2 and 1500),
  preferred_activity_hours text not null check (char_length(preferred_activity_hours) between 2 and 1000),
  motivation text not null check (char_length(motivation) between 2 and 3000),
  personal_statement text not null check (char_length(personal_statement) between 2 and 3000),
  professionalism text not null check (char_length(professionalism) between 2 and 2500),
  department_contribution text not null check (char_length(department_contribution) between 2 and 2500),
  long_term_goals text not null check (char_length(long_term_goals) between 2 and 2500),
  situational_answers jsonb not null
    check (
      jsonb_typeof(situational_answers) = 'object'
      and coalesce(jsonb_typeof(situational_answers->'civilianInteraction') = 'string', false)
      and coalesce(jsonb_typeof(situational_answers->'policyViolation') = 'string', false)
      and coalesce(jsonb_typeof(situational_answers->'supervisorCommunication') = 'string', false)
      and coalesce(jsonb_typeof(situational_answers->'radioCommunication') = 'string', false)
      and coalesce(jsonb_typeof(situational_answers->'professionalismUnderPressure') = 'string', false)
    ),
  accuracy_confirmed boolean not null check (accuracy_confirmed),
  terms_accepted boolean not null check (terms_accepted),
  status text not null default 'PENDING'
    check (status in ('PENDING', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED')),
  general_message text not null default '' check (char_length(general_message) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists applications_status_created_at_idx
  on public.applications (status, created_at desc);
create index if not exists applications_character_name_idx
  on public.applications (lower(character_name));
create index if not exists applications_discord_username_idx
  on public.applications (lower(discord_username));

create table if not exists public.application_status_history (
  id bigint generated always as identity primary key,
  application_id uuid not null references public.applications (id) on delete cascade,
  previous_status text,
  new_status text not null
    check (new_status in ('PENDING', 'UNDER_REVIEW', 'ACCEPTED', 'REJECTED')),
  changed_by uuid references auth.users (id) on delete set null,
  changed_at timestamptz not null default now()
);

create index if not exists application_status_history_application_idx
  on public.application_status_history (application_id, changed_at desc);

create table if not exists public.application_notes (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications (id) on delete cascade,
  author_id uuid not null references auth.users (id) on delete restrict,
  note text not null check (char_length(note) between 1 and 4000),
  created_at timestamptz not null default now()
);

create index if not exists application_notes_application_idx
  on public.application_notes (application_id, created_at desc);

create table if not exists public.application_rate_limits (
  action text not null check (action in ('submit', 'status')),
  subject_hash text not null check (subject_hash ~ '^[0-9a-f]{64}$'),
  bucket_start timestamptz not null,
  attempts integer not null default 1 check (attempts > 0),
  primary key (action, subject_hash, bucket_start)
);

create index if not exists application_rate_limits_bucket_idx
  on public.application_rate_limits (bucket_start);

create or replace function public.has_lspd_admin_role(p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1
    from public.admin_authorizations
    where user_id = auth.uid()
      and role = any (p_roles)
  );
$function$;

revoke all on function public.has_lspd_admin_role(text[]) from public, anon;
grant execute on function public.has_lspd_admin_role(text[]) to authenticated;

create or replace function public.consume_application_rate_limit(
  p_action text,
  p_subject_hash text,
  p_window_seconds integer,
  p_limit integer
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_bucket_start timestamptz;
  v_attempts integer;
begin
  if p_action not in ('submit', 'status')
    or p_window_seconds < 1
    or p_limit < 1
    or p_subject_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid rate limit parameters';
  end if;

  v_bucket_start := to_timestamp(
    floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds
  );

  insert into public.application_rate_limits (action, subject_hash, bucket_start, attempts)
  values (p_action, p_subject_hash, v_bucket_start, 1)
  on conflict (action, subject_hash, bucket_start)
  do update set attempts = public.application_rate_limits.attempts + 1
  returning attempts into v_attempts;

  delete from public.application_rate_limits
  where bucket_start < now() - interval '2 days';

  return v_attempts <= p_limit;
end;
$function$;

revoke all on function public.consume_application_rate_limit(text, text, integer, integer)
  from public, anon, authenticated;
grant execute on function public.consume_application_rate_limit(text, text, integer, integer)
  to service_role;

create or replace function public.set_application_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function public.record_application_status_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
begin
  if tg_op = 'INSERT' then
    insert into public.application_status_history (application_id, previous_status, new_status, changed_by)
    values (new.id, null, new.status, auth.uid());
  elsif new.status is distinct from old.status then
    insert into public.application_status_history (application_id, previous_status, new_status, changed_by)
    values (new.id, old.status, new.status, auth.uid());
  end if;
  return new;
end;
$function$;

drop trigger if exists applications_set_updated_at on public.applications;
create trigger applications_set_updated_at
before update on public.applications
for each row execute function public.set_application_updated_at();

drop trigger if exists applications_record_status_change on public.applications;
create trigger applications_record_status_change
after insert or update of status on public.applications
for each row execute function public.record_application_status_change();

alter table public.admin_authorizations enable row level security;
alter table public.applications enable row level security;
alter table public.application_status_history enable row level security;
alter table public.application_notes enable row level security;
alter table public.application_rate_limits enable row level security;

revoke all on public.admin_authorizations, public.applications,
  public.application_status_history, public.application_notes,
  public.application_rate_limits from public, anon, authenticated;

grant select on public.admin_authorizations to authenticated;
grant select on public.applications to authenticated;
grant update (status, general_message) on public.applications to authenticated;
grant select on public.application_status_history to authenticated;
grant select, insert on public.application_notes to authenticated;
grant all on public.admin_authorizations, public.applications,
  public.application_status_history, public.application_notes,
  public.application_rate_limits to service_role;
grant usage, select on all sequences in schema public to service_role;

drop policy if exists "admins can read their own authorization" on public.admin_authorizations;
create policy "admins can read their own authorization"
on public.admin_authorizations for select to authenticated
using (user_id = auth.uid());

drop policy if exists "authorized staff can read applications" on public.applications;
create policy "authorized staff can read applications"
on public.applications for select to authenticated
using (public.has_lspd_admin_role(array['reviewer', 'admin', 'super_admin']));

drop policy if exists "authorized administrators can update applications" on public.applications;
create policy "authorized administrators can update applications"
on public.applications for update to authenticated
using (public.has_lspd_admin_role(array['admin', 'super_admin']))
with check (public.has_lspd_admin_role(array['admin', 'super_admin']));

drop policy if exists "authorized staff can read status history" on public.application_status_history;
create policy "authorized staff can read status history"
on public.application_status_history for select to authenticated
using (public.has_lspd_admin_role(array['reviewer', 'admin', 'super_admin']));

drop policy if exists "authorized staff can read internal notes" on public.application_notes;
create policy "authorized staff can read internal notes"
on public.application_notes for select to authenticated
using (public.has_lspd_admin_role(array['reviewer', 'admin', 'super_admin']));

drop policy if exists "authorized administrators can add internal notes" on public.application_notes;
create policy "authorized administrators can add internal notes"
on public.application_notes for insert to authenticated
with check (
  author_id = auth.uid()
  and public.has_lspd_admin_role(array['admin', 'super_admin'])
);
