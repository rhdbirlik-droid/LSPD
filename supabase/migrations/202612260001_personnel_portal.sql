create table if not exists public.personnel_divisions (
  id uuid primary key default gen_random_uuid(),
  name text not null unique check (char_length(name) between 2 and 100),
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.personnel_divisions (name) values
  ('Patrol Division'), ('Traffic Division'), ('Metropolitan Division'),
  ('Detective Bureau'), ('Internal Affairs'), ('Training Division')
on conflict (name) do nothing;

create table if not exists public.personnel_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  character_name text not null check (char_length(character_name) between 2 and 100),
  discord_username text not null check (char_length(discord_username) between 2 and 100),
  discord_user_id text not null unique check (discord_user_id ~ '^[0-9]{17,20}$'),
  badge_number text not null check (badge_number ~ '^[A-Za-z0-9-]{1,20}$'),
  rank text not null check (char_length(rank) between 2 and 80),
  role text not null check (role in (
    'officer', 'senior_officer', 'sergeant', 'lieutenant',
    'captain', 'command_staff', 'administrator'
  )),
  division_id uuid references public.personnel_divisions (id) on delete set null,
  email text not null unique check (char_length(email) <= 254 and email = lower(email)),
  active boolean not null default true,
  photo_url text check (photo_url is null or (photo_url like 'https://%' and char_length(photo_url) <= 2048)),
  appointed_at date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists personnel_profiles_name_idx
  on public.personnel_profiles (lower(character_name));
create unique index if not exists personnel_profiles_badge_number_unique_idx
  on public.personnel_profiles (upper(badge_number));
create index if not exists personnel_profiles_division_rank_idx
  on public.personnel_profiles (division_id, role);

create table if not exists public.personnel_role_permissions (
  role text not null check (role in (
    'officer', 'senior_officer', 'sergeant', 'lieutenant',
    'captain', 'command_staff', 'administrator'
  )),
  permission text not null,
  primary key (role, permission)
);

insert into public.personnel_role_permissions (role, permission) values
  ('officer', 'view_own_dashboard'),
  ('officer', 'view_announcements'),
  ('officer', 'view_assigned_training'),
  ('senior_officer', 'view_own_dashboard'),
  ('senior_officer', 'view_announcements'),
  ('senior_officer', 'view_assigned_training'),
  ('senior_officer', 'mentor_officers'),
  ('sergeant', 'view_own_dashboard'),
  ('sergeant', 'view_announcements'),
  ('sergeant', 'view_assigned_training'),
  ('sergeant', 'manage_subordinates'),
  ('sergeant', 'review_permitted_reports'),
  ('lieutenant', 'view_own_dashboard'),
  ('lieutenant', 'view_announcements'),
  ('lieutenant', 'view_assigned_training'),
  ('lieutenant', 'manage_subordinates'),
  ('lieutenant', 'manage_division'),
  ('lieutenant', 'review_permitted_reports'),
  ('captain', 'view_own_dashboard'),
  ('captain', 'view_announcements'),
  ('captain', 'view_assigned_training'),
  ('captain', 'manage_subordinates'),
  ('captain', 'manage_division'),
  ('captain', 'manage_department'),
  ('command_staff', 'view_own_dashboard'),
  ('command_staff', 'view_announcements'),
  ('command_staff', 'view_assigned_training'),
  ('command_staff', 'manage_subordinates'),
  ('command_staff', 'manage_division'),
  ('command_staff', 'manage_department'),
  ('administrator', 'view_own_dashboard'),
  ('administrator', 'view_announcements'),
  ('administrator', 'view_assigned_training'),
  ('administrator', 'manage_subordinates'),
  ('administrator', 'manage_division'),
  ('administrator', 'manage_department'),
  ('administrator', 'manage_accounts'),
  ('administrator', 'manage_configuration')
on conflict do nothing;

create table if not exists public.personnel_announcements (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 180),
  body text not null check (char_length(body) between 1 and 12000),
  published boolean not null default false,
  published_at timestamptz,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists personnel_announcements_published_idx
  on public.personnel_announcements (published_at desc) where published;

create table if not exists public.personnel_training_records (
  id uuid primary key default gen_random_uuid(),
  personnel_id uuid not null references public.personnel_profiles (user_id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180),
  status text not null check (status in ('assigned', 'in_progress', 'completed')),
  completed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists personnel_training_personnel_idx
  on public.personnel_training_records (personnel_id, created_at desc);

create table if not exists public.personnel_attendance (
  id uuid primary key default gen_random_uuid(),
  personnel_id uuid not null references public.personnel_profiles (user_id) on delete cascade,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  notes text not null default '' check (char_length(notes) <= 2000),
  created_at timestamptz not null default now(),
  check (ended_at is null or ended_at >= started_at)
);
create index if not exists personnel_attendance_personnel_idx
  on public.personnel_attendance (personnel_id, started_at desc);
create unique index if not exists personnel_attendance_one_open_shift_idx
  on public.personnel_attendance (personnel_id) where ended_at is null;

create table if not exists public.personnel_reports (
  id uuid primary key default gen_random_uuid(),
  personnel_id uuid not null references public.personnel_profiles (user_id) on delete cascade,
  title text not null check (char_length(title) between 2 and 180),
  body text not null check (char_length(body) between 2 and 12000),
  status text not null default 'submitted'
    check (status in ('submitted', 'under_review', 'closed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists personnel_reports_personnel_idx
  on public.personnel_reports (personnel_id, created_at desc);

create table if not exists public.personnel_promotions (
  id uuid primary key default gen_random_uuid(),
  personnel_id uuid not null references public.personnel_profiles (user_id) on delete cascade,
  previous_rank text,
  new_rank text not null check (char_length(new_rank) between 2 and 80),
  effective_at date not null default current_date,
  notes text not null default '' check (char_length(notes) <= 2000),
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists personnel_promotions_personnel_idx
  on public.personnel_promotions (personnel_id, effective_at desc);

create table if not exists public.personnel_awards (
  id uuid primary key default gen_random_uuid(),
  personnel_id uuid not null references public.personnel_profiles (user_id) on delete cascade,
  title text not null check (char_length(title) between 2 and 180),
  description text not null default '' check (char_length(description) <= 3000),
  awarded_at date not null default current_date,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists personnel_awards_personnel_idx
  on public.personnel_awards (personnel_id, awarded_at desc);

create table if not exists public.personnel_documents (
  id uuid primary key default gen_random_uuid(),
  personnel_id uuid references public.personnel_profiles (user_id) on delete cascade,
  title text not null check (char_length(title) between 2 and 180),
  storage_path text not null,
  visibility text not null default 'private' check (visibility in ('private', 'department', 'division')),
  division_id uuid references public.personnel_divisions (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists personnel_documents_personnel_idx
  on public.personnel_documents (personnel_id, created_at desc);

create table if not exists public.personnel_notifications (
  id uuid primary key default gen_random_uuid(),
  personnel_id uuid not null references public.personnel_profiles (user_id) on delete cascade,
  title text not null check (char_length(title) between 1 and 180),
  body text not null check (char_length(body) between 1 and 3000),
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists personnel_notifications_personnel_idx
  on public.personnel_notifications (personnel_id, created_at desc);

create table if not exists public.personnel_audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users (id) on delete set null,
  subject_id uuid references auth.users (id) on delete set null,
  action text not null,
  old_data jsonb,
  new_data jsonb,
  created_at timestamptz not null default now()
);
create index if not exists personnel_audit_logs_subject_idx
  on public.personnel_audit_logs (subject_id, created_at desc);

create table if not exists public.personnel_management_rate_limits (
  actor_id uuid not null references auth.users (id) on delete cascade,
  action text not null check (action in ('create', 'reset')),
  bucket_start timestamptz not null,
  attempts integer not null default 1 check (attempts > 0),
  primary key (actor_id, action, bucket_start)
);

create or replace function public.personnel_is_admin()
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1 from public.admin_authorizations a
    where a.user_id = auth.uid() and a.role in ('admin', 'super_admin')
  ) and not exists (
    select 1 from public.personnel_profiles p
    where p.user_id = auth.uid() and not p.active
  );
$function$;

create or replace function public.consume_personnel_management_rate_limit(p_action text)
returns boolean
language plpgsql security definer
set search_path = pg_catalog, public
as $function$
declare
  v_bucket timestamptz;
  v_attempts integer;
begin
  if p_action not in ('create', 'reset') or not public.personnel_is_admin() then
    raise exception 'Not authorized';
  end if;
  v_bucket := to_timestamp(floor(extract(epoch from clock_timestamp()) / 3600) * 3600);
  insert into public.personnel_management_rate_limits (actor_id, action, bucket_start)
  values (auth.uid(), p_action, v_bucket)
  on conflict (actor_id, action, bucket_start)
  do update set attempts = public.personnel_management_rate_limits.attempts + 1
  returning attempts into v_attempts;
  delete from public.personnel_management_rate_limits
  where bucket_start < now() - interval '2 days';
  return v_attempts <= case p_action when 'create' then 20 else 10 end;
end;
$function$;

revoke all on function public.consume_personnel_management_rate_limit(text) from public, anon;
grant execute on function public.consume_personnel_management_rate_limit(text) to authenticated;

create or replace function public.personnel_is_active()
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1 from public.personnel_profiles p
    where p.user_id = auth.uid() and p.active
  );
$function$;

create or replace function public.personnel_has_permission(p_permission text)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $function$
  select exists (
    select 1
    from public.personnel_profiles p
    join public.personnel_role_permissions rp on rp.role = p.role
    where p.user_id = auth.uid()
      and p.active
      and rp.permission = p_permission
  );
$function$;

create or replace function public.personnel_can_manage(p_target_id uuid)
returns boolean
language sql stable security definer
set search_path = pg_catalog, public
as $function$
  select public.personnel_is_admin() or exists (
    select 1
    from public.personnel_profiles actor
    join public.personnel_profiles target on target.user_id = p_target_id
    where actor.user_id = auth.uid()
      and actor.active
      and target.active
      and exists (
        select 1 from public.personnel_role_permissions rp
        where rp.role = actor.role and rp.permission = 'manage_subordinates'
      )
      and case actor.role
        when 'lieutenant' then exists (
          select 1 from public.personnel_role_permissions rp
          where rp.role = actor.role and rp.permission = 'manage_division'
        )
        when 'captain' then exists (
          select 1 from public.personnel_role_permissions rp
          where rp.role = actor.role and rp.permission = 'manage_department'
        )
        when 'command_staff' then exists (
          select 1 from public.personnel_role_permissions rp
          where rp.role = actor.role and rp.permission = 'manage_department'
        )
        else true
      end
      and case actor.role
        when 'sergeant' then actor.division_id = target.division_id
          and target.role in ('officer', 'senior_officer')
        when 'lieutenant' then actor.division_id = target.division_id
          and target.role in ('officer', 'senior_officer', 'sergeant')
        when 'captain' then target.role not in ('command_staff', 'administrator')
        when 'command_staff' then target.role <> 'administrator'
        else false
      end
  );
$function$;

revoke all on function public.personnel_is_admin() from public, anon;
revoke all on function public.personnel_is_active() from public, anon;
revoke all on function public.personnel_has_permission(text) from public, anon;
revoke all on function public.personnel_can_manage(uuid) from public, anon;
grant execute on function public.personnel_is_admin() to authenticated, service_role;
grant execute on function public.personnel_is_active() to authenticated, service_role;
grant execute on function public.personnel_has_permission(text) to authenticated, service_role;
grant execute on function public.personnel_can_manage(uuid) to authenticated, service_role;

create or replace function public.personnel_set_updated_at()
returns trigger language plpgsql set search_path = pg_catalog, public
as $function$
begin
  new.updated_at := now();
  return new;
end;
$function$;

create or replace function public.personnel_protect_attendance()
returns trigger language plpgsql set search_path = pg_catalog, public
as $function$
begin
  if old.ended_at is not null
    or new.ended_at is null
    or new.ended_at < old.started_at
    or new.ended_at > now()
    or new.personnel_id is distinct from old.personnel_id
    or new.started_at is distinct from old.started_at then
    raise exception 'An attendance shift can only be ended once by its owner.';
  end if;
  return new;
end;
$function$;

create or replace function public.personnel_audit_profile_change()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;
  insert into public.personnel_audit_logs (actor_id, subject_id, action, old_data, new_data)
  values (
    auth.uid(),
    case when tg_op = 'DELETE' then old.user_id else new.user_id end,
    lower(tg_op),
    case when tg_op = 'INSERT' then null else to_jsonb(old) - 'email' - 'discord_user_id' end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) - 'email' - 'discord_user_id' end
  );
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;

drop trigger if exists personnel_profiles_set_updated_at on public.personnel_profiles;
create trigger personnel_profiles_set_updated_at before update on public.personnel_profiles
for each row execute function public.personnel_set_updated_at();
drop trigger if exists personnel_profiles_audit on public.personnel_profiles;
create trigger personnel_profiles_audit after insert or update or delete on public.personnel_profiles
for each row execute function public.personnel_audit_profile_change();
drop trigger if exists personnel_reports_set_updated_at on public.personnel_reports;
create trigger personnel_reports_set_updated_at before update on public.personnel_reports
for each row execute function public.personnel_set_updated_at();
drop trigger if exists personnel_attendance_protect_update on public.personnel_attendance;
create trigger personnel_attendance_protect_update before update on public.personnel_attendance
for each row execute function public.personnel_protect_attendance();

alter table public.personnel_divisions enable row level security;
alter table public.personnel_profiles enable row level security;
alter table public.personnel_role_permissions enable row level security;
alter table public.personnel_announcements enable row level security;
alter table public.personnel_training_records enable row level security;
alter table public.personnel_attendance enable row level security;
alter table public.personnel_reports enable row level security;
alter table public.personnel_promotions enable row level security;
alter table public.personnel_awards enable row level security;
alter table public.personnel_documents enable row level security;
alter table public.personnel_notifications enable row level security;
alter table public.personnel_audit_logs enable row level security;
alter table public.personnel_management_rate_limits enable row level security;

revoke all on public.personnel_divisions, public.personnel_profiles,
  public.personnel_role_permissions, public.personnel_announcements,
  public.personnel_training_records, public.personnel_attendance,
  public.personnel_reports, public.personnel_promotions, public.personnel_awards,
  public.personnel_documents, public.personnel_notifications, public.personnel_audit_logs,
  public.personnel_management_rate_limits
from public, anon, authenticated;
grant select on public.personnel_divisions, public.personnel_profiles,
  public.personnel_role_permissions, public.personnel_announcements,
  public.personnel_training_records, public.personnel_attendance,
  public.personnel_reports, public.personnel_promotions, public.personnel_awards,
  public.personnel_documents, public.personnel_notifications, public.personnel_audit_logs
to authenticated;
grant update (photo_url) on public.personnel_profiles to authenticated;
grant insert (personnel_id, notes), update (ended_at, notes)
  on public.personnel_attendance to authenticated;
grant insert (personnel_id, title, body) on public.personnel_reports to authenticated;
grant update (read_at) on public.personnel_notifications to authenticated;
grant all on public.personnel_divisions, public.personnel_profiles,
  public.personnel_role_permissions, public.personnel_announcements,
  public.personnel_training_records, public.personnel_attendance,
  public.personnel_reports, public.personnel_promotions, public.personnel_awards,
  public.personnel_documents, public.personnel_notifications, public.personnel_audit_logs
to service_role;
grant all on public.personnel_management_rate_limits to service_role;
grant usage, select on all sequences in schema public to service_role;

create policy personnel_divisions_read_active on public.personnel_divisions
for select to authenticated using (active and public.personnel_is_active());
create policy personnel_profiles_read_self on public.personnel_profiles
for select to authenticated using (user_id = auth.uid() and active);
create policy personnel_profiles_read_managed on public.personnel_profiles
for select to authenticated using (public.personnel_can_manage(user_id));
create policy personnel_profiles_edit_own_photo on public.personnel_profiles
for update to authenticated using (user_id = auth.uid() and active)
with check (user_id = auth.uid() and active);
create policy personnel_role_permissions_read_self on public.personnel_role_permissions
for select to authenticated using (exists (
  select 1 from public.personnel_profiles p
  where p.user_id = auth.uid() and p.active and p.role = personnel_role_permissions.role
));
create policy personnel_announcements_read_published on public.personnel_announcements
for select to authenticated using (
  published and published_at <= now()
  and public.personnel_has_permission('view_announcements')
);

create policy personnel_training_read_authorized on public.personnel_training_records
for select to authenticated using (
  (personnel_id = auth.uid() and public.personnel_has_permission('view_assigned_training'))
  or public.personnel_can_manage(personnel_id)
);
create policy personnel_attendance_read_authorized on public.personnel_attendance
for select to authenticated using (
  (personnel_id = auth.uid() and public.personnel_is_active())
  or public.personnel_can_manage(personnel_id)
);
create policy personnel_attendance_insert_self on public.personnel_attendance
for insert to authenticated with check (
  personnel_id = auth.uid() and exists (
    select 1 from public.personnel_profiles p where p.user_id = auth.uid() and p.active
  )
);
create policy personnel_attendance_update_self on public.personnel_attendance
for update to authenticated using (personnel_id = auth.uid() and public.personnel_is_active())
with check (personnel_id = auth.uid() and public.personnel_is_active());
create policy personnel_reports_read_authorized on public.personnel_reports
for select to authenticated using (
  (personnel_id = auth.uid() and public.personnel_is_active())
  or public.personnel_can_manage(personnel_id)
);
create policy personnel_reports_insert_self on public.personnel_reports
for insert to authenticated with check (
  personnel_id = auth.uid() and status = 'submitted' and exists (
    select 1 from public.personnel_profiles p where p.user_id = auth.uid() and p.active
  )
);
create policy personnel_promotions_read_authorized on public.personnel_promotions
for select to authenticated using (
  (personnel_id = auth.uid() and public.personnel_is_active())
  or public.personnel_can_manage(personnel_id)
);
create policy personnel_awards_read_authorized on public.personnel_awards
for select to authenticated using (
  (personnel_id = auth.uid() and public.personnel_is_active())
  or public.personnel_can_manage(personnel_id)
);
create policy personnel_documents_read_authorized on public.personnel_documents
for select to authenticated using (
  (public.personnel_is_active() and (
  personnel_id = auth.uid()
  or (visibility = 'department' and personnel_id is null)
  or (visibility = 'division' and exists (
    select 1 from public.personnel_profiles p
    where p.user_id = auth.uid() and p.active and p.division_id = personnel_documents.division_id
  ))
  or (personnel_id is not null and public.personnel_can_manage(personnel_id))
  ))
);
create policy personnel_notifications_read_self on public.personnel_notifications
for select to authenticated using (personnel_id = auth.uid() and public.personnel_is_active());
create policy personnel_notifications_mark_read on public.personnel_notifications
for update to authenticated using (personnel_id = auth.uid() and public.personnel_is_active())
with check (personnel_id = auth.uid() and public.personnel_is_active());
create policy personnel_audit_read_admin on public.personnel_audit_logs
for select to authenticated using (public.personnel_is_admin());

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('personnel-documents', 'personnel-documents', false, 10485760,
  array['application/pdf', 'image/jpeg', 'image/png'])
on conflict (id) do nothing;
create policy personnel_documents_storage_read on storage.objects
for select to authenticated using (
  bucket_id = 'personnel-documents'
  and public.personnel_is_active()
  and exists (
    select 1 from public.personnel_documents d
    where d.storage_path = storage.objects.name
      and (
        d.personnel_id = auth.uid()
        or (d.visibility = 'department' and d.personnel_id is null)
        or (d.visibility = 'division' and exists (
          select 1 from public.personnel_profiles p
          where p.user_id = auth.uid() and p.active and p.division_id = d.division_id
        ))
        or (d.personnel_id is not null and public.personnel_can_manage(d.personnel_id))
      )
  )
);
