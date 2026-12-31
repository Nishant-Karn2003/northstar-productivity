alter table public.personal_documents
  add column if not exists priority text not null default 'Medium'
  check (priority in ('High', 'Medium', 'Low'));
