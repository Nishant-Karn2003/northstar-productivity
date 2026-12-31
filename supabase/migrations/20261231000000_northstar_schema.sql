create extension if not exists pgcrypto;

create table if not exists public.user_profiles (
  user_id uuid primary key references auth.users (id) on delete cascade,
  display_name text,
  theme text not null default 'light' check (theme in ('light', 'dark')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.planning_periods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  start_date date not null,
  end_date date not null,
  objective text not null default '',
  notes text,
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint planning_periods_valid_range check (end_date >= start_date),
  constraint planning_periods_id_owner_unique unique (id, user_id)
);

create table if not exists public.planning_goals (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  plan_id uuid not null,
  title text not null,
  due_date date,
  done boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  constraint planning_goals_plan_owner_fk
    foreign key (plan_id, user_id) references public.planning_periods (id, user_id) on delete cascade
);

create table if not exists public.daily_tasks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  description text,
  task_date date not null,
  due_date date,
  priority text not null default 'Medium' check (priority in ('High', 'Medium', 'Low')),
  category text,
  done boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint daily_tasks_due_after_task check (due_date is null or due_date >= task_date)
);

create table if not exists public.vision_cards (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  image_url text,
  description text,
  category text not null default 'Other',
  target_date date,
  affirmation text,
  status text not null default 'Not started' check (status in ('Not started', 'In progress', 'Achieved')),
  pinned boolean not null default false,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.personal_documents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null,
  file_name text not null,
  category text not null default 'Personal',
  notes text not null default '',
  file_size bigint not null check (file_size > 0 and file_size <= 20971520),
  mime_type text not null,
  storage_key text not null,
  uploaded_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create index if not exists planning_periods_user_range_idx
  on public.planning_periods (user_id, start_date, end_date);
create index if not exists planning_goals_plan_idx
  on public.planning_goals (plan_id, sort_order);
create index if not exists daily_tasks_user_date_idx
  on public.daily_tasks (user_id, task_date, sort_order);
create index if not exists vision_cards_user_pinned_idx
  on public.vision_cards (user_id, pinned desc, sort_order);
create index if not exists personal_documents_user_uploaded_idx
  on public.personal_documents (user_id, uploaded_at desc);

alter table public.user_profiles enable row level security;
alter table public.planning_periods enable row level security;
alter table public.planning_goals enable row level security;
alter table public.daily_tasks enable row level security;
alter table public.vision_cards enable row level security;
alter table public.personal_documents enable row level security;

create policy "Profiles are private to their owner"
  on public.user_profiles for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Planning periods are private to their owner"
  on public.planning_periods for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Planning goals are private to their owner"
  on public.planning_goals for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Daily tasks are private to their owner"
  on public.daily_tasks for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Vision cards are private to their owner"
  on public.vision_cards for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Personal documents are private to their owner"
  on public.personal_documents for all to authenticated
  using (auth.uid() = user_id) with check (auth.uid() = user_id);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('vision-images', 'vision-images', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

create policy "Users manage their own vision images"
  on storage.objects for all to authenticated
  using (bucket_id = 'vision-images' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'vision-images' and (storage.foldername(name))[1] = auth.uid()::text);

insert into storage.buckets (id, name, public, file_size_limit)
values ('personal-documents', 'personal-documents', false, 20971520)
on conflict (id) do nothing;

create policy "Users manage their own personal documents"
  on storage.objects for all to authenticated
  using (bucket_id = 'personal-documents' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'personal-documents' and (storage.foldername(name))[1] = auth.uid()::text);
