-- Marginalia — Supabase schema (Phase 3)
-- Run in the Supabase SQL editor on a fresh project.
-- Design notes
--   * Every row carries user_id; Row Level Security restricts every operation to auth.uid().
--   * Deletes are soft (deleted_at) so a sync client can tell "deleted" from "never seen"
--     and an offline device can never resurrect or silently lose data.
--   * client_id is generated on the device at capture time, so offline captures upsert idempotently.
--   * text_hash mirrors the client's hash() and prevents the same passage being filed twice.

create extension if not exists pgcrypto;

-- ---------- tables ----------
create table public.books (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade default auth.uid(),
  title         text not null check (char_length(title) between 1 and 300),
  author        text not null default '',
  cover_url     text,
  description   text,
  personal_note text,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz
);
create unique index books_user_title_author on public.books (user_id, lower(title), lower(author)) where deleted_at is null;

create table public.collections (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name        text not null check (char_length(name) between 1 and 200),
  description text not null default '',
  cover_url   text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  deleted_at  timestamptz
);
create unique index collections_user_name on public.collections (user_id, lower(name)) where deleted_at is null;

create table public.tags (
  id      uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  name    text not null check (char_length(name) between 1 and 80),
  unique (user_id, name)
);

create table public.passages (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade default auth.uid(),
  client_id     uuid not null,                       -- id minted on the device that captured it
  text          text not null check (char_length(text) between 1 and 20000),
  text_hash     text not null,
  source_url    text,
  source_title  text,
  book_id       uuid references public.books(id) on delete set null,
  chapter       text,
  page_number   text,
  personal_note text,
  captured_at   timestamptz not null default now(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  deleted_at    timestamptz,
  fts           tsvector generated always as (
                  to_tsvector('english', coalesce(text,'') || ' ' || coalesce(personal_note,'') || ' ' || coalesce(source_title,''))
                ) stored,
  unique (user_id, client_id)
);
create index passages_user_captured on public.passages (user_id, captured_at desc) where deleted_at is null;
create index passages_user_hash     on public.passages (user_id, text_hash);
create index passages_fts           on public.passages using gin (fts);

create table public.passage_tags (
  passage_id uuid not null references public.passages(id) on delete cascade,
  tag_id     uuid not null references public.tags(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade default auth.uid(),
  primary key (passage_id, tag_id)
);
create table public.passage_collections (
  passage_id    uuid not null references public.passages(id) on delete cascade,
  collection_id uuid not null references public.collections(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade default auth.uid(),
  primary key (passage_id, collection_id)
);

-- ---------- updated_at maintenance ----------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;

create trigger trg_books_touch       before update on public.books       for each row execute function public.touch_updated_at();
create trigger trg_collections_touch before update on public.collections for each row execute function public.touch_updated_at();
create trigger trg_passages_touch    before update on public.passages    for each row execute function public.touch_updated_at();

-- ---------- Row Level Security ----------
alter table public.books               enable row level security;
alter table public.collections         enable row level security;
alter table public.tags                enable row level security;
alter table public.passages            enable row level security;
alter table public.passage_tags        enable row level security;
alter table public.passage_collections enable row level security;

do $$
declare t text;
begin
  foreach t in array array['books','collections','tags','passages','passage_tags','passage_collections'] loop
    execute format('create policy "%1$s: owner can read"   on public.%1$s for select using (user_id = auth.uid())', t);
    execute format('create policy "%1$s: owner can insert" on public.%1$s for insert with check (user_id = auth.uid())', t);
    execute format('create policy "%1$s: owner can update" on public.%1$s for update using (user_id = auth.uid()) with check (user_id = auth.uid())', t);
    execute format('create policy "%1$s: owner can delete" on public.%1$s for delete using (user_id = auth.uid())', t);
  end loop;
end $$;

-- Junction rows must point at the caller's own passage / tag / collection / book.
create or replace function public.assert_same_owner() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'passage_tags' then
    if not exists (select 1 from passages p where p.id = new.passage_id and p.user_id = new.user_id)
       or not exists (select 1 from tags t where t.id = new.tag_id and t.user_id = new.user_id) then
      raise exception 'cross-user reference rejected';
    end if;
  elsif tg_table_name = 'passage_collections' then
    if not exists (select 1 from passages p where p.id = new.passage_id and p.user_id = new.user_id)
       or not exists (select 1 from collections c where c.id = new.collection_id and c.user_id = new.user_id) then
      raise exception 'cross-user reference rejected';
    end if;
  elsif tg_table_name = 'passages' and new.book_id is not null then
    if not exists (select 1 from books b where b.id = new.book_id and b.user_id = new.user_id) then
      raise exception 'cross-user reference rejected';
    end if;
  end if;
  return new;
end $$;

create trigger trg_pt_owner before insert or update on public.passage_tags        for each row execute function public.assert_same_owner();
create trigger trg_pc_owner before insert or update on public.passage_collections for each row execute function public.assert_same_owner();
create trigger trg_p_owner  before insert or update on public.passages            for each row execute function public.assert_same_owner();

-- ---------- Account deletion (called by the app's "Delete account" button) ----------
-- Deleting the auth user cascades to every table above (all use ON DELETE CASCADE).
create or replace function public.delete_my_account() returns void
language sql security definer set search_path = public, auth as $$
  delete from auth.users where id = auth.uid();
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
