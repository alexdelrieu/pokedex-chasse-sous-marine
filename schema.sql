-- Pokédex sous-marin : à coller dans Supabase > SQL Editor, puis « Run ».

-- Profils (pseudo affiché dans le classement)
create table if not exists public.profils (
  id uuid primary key references auth.users on delete cascade,
  pseudo text not null check (char_length(pseudo) between 2 and 24),
  cree_le timestamptz not null default now()
);

-- Prises
create table if not exists public.prises (
  id uuid primary key,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  num int not null check (num between 1 and 999),
  date date not null,
  zone text not null,
  taille numeric check (taille is null or taille between 0 and 400),
  poids numeric check (poids is null or poids between 0 and 50000),
  lat double precision,
  lon double precision,
  photos text[] not null default '{}' check (cardinality(photos) <= 6),  -- chemins dans le bucket « photos »
  couverture boolean not null default false,  -- sa 1re photo = couverture de l'espèce pour ce membre
  cree_le timestamptz not null default now()
);
create unique index if not exists prises_couverture_unique on public.prises (user_id, num) where couverture;
create index if not exists prises_user_idx on public.prises(user_id);

alter table public.profils enable row level security;
alter table public.prises enable row level security;

-- Les membres connectés voient tout le groupe ; chacun ne modifie que ses données.
drop policy if exists "profils lecture" on public.profils;
create policy "profils lecture" on public.profils for select to authenticated using (true);
drop policy if exists "profils ecriture" on public.profils;
create policy "profils ecriture" on public.profils for insert to authenticated with check (id = auth.uid());
drop policy if exists "profils maj" on public.profils;
create policy "profils maj" on public.profils for update to authenticated using (id = auth.uid());

drop policy if exists "prises lecture" on public.prises;
create policy "prises lecture" on public.prises for select to authenticated using (true);
drop policy if exists "prises ajout" on public.prises;
create policy "prises ajout" on public.prises for insert to authenticated with check (user_id = auth.uid());
drop policy if exists "prises suppression" on public.prises;
create policy "prises suppression" on public.prises for delete to authenticated using (user_id = auth.uid());
-- Modification : ses propres prises, et seulement la liste des photos
revoke update on public.prises from authenticated, anon;
grant update (photos, couverture) on public.prises to authenticated;
drop policy if exists "prises maj photos" on public.prises;
create policy "prises maj photos" on public.prises for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Administrateurs (création des comptes via la fonction Edge « comptes »)
create table if not exists public.admins (user_id uuid primary key references auth.users on delete cascade);
alter table public.admins enable row level security;
drop policy if exists "admins lecture soi" on public.admins;
create policy "admins lecture soi" on public.admins for select to authenticated using (user_id = auth.uid());

-- Photos : dossier privé, lisible par les membres connectés, chacun écrit dans son dossier.
insert into storage.buckets (id, name, public) values ('photos', 'photos', false) on conflict (id) do nothing;
drop policy if exists "photos lecture" on storage.objects;
create policy "photos lecture" on storage.objects for select to authenticated using (bucket_id = 'photos');
drop policy if exists "photos ajout" on storage.objects;
create policy "photos ajout" on storage.objects for insert to authenticated with check (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "photos suppression" on storage.objects;
create policy "photos suppression" on storage.objects for delete to authenticated using (bucket_id = 'photos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Fil : légende de la prise et commentaires des membres (migration fil_commentaires)
alter table public.prises add column if not exists legende text check (legende is null or char_length(legende) <= 280);
grant update (photos, couverture, legende) on public.prises to authenticated;
create table if not exists public.commentaires (
  id uuid primary key default gen_random_uuid(),
  prise_id uuid not null references public.prises on delete cascade,
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  texte text not null check (char_length(btrim(texte)) between 1 and 500),
  cree_le timestamptz not null default now()
);
create index if not exists commentaires_prise_idx on public.commentaires (prise_id, cree_le);
create index if not exists commentaires_user_idx on public.commentaires (user_id);
alter table public.commentaires enable row level security;
revoke all on public.commentaires from anon, authenticated;
grant select, delete on public.commentaires to authenticated;
grant insert (prise_id, texte) on public.commentaires to authenticated;
drop policy if exists "commentaires lecture" on public.commentaires;
create policy "commentaires lecture" on public.commentaires for select to authenticated using (true);
drop policy if exists "commentaires ajout" on public.commentaires;
create policy "commentaires ajout" on public.commentaires for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists "commentaires suppression" on public.commentaires;
create policy "commentaires suppression" on public.commentaires for delete to authenticated using (
  user_id = (select auth.uid()) or exists (select 1 from public.prises p where p.id = prise_id and p.user_id = (select auth.uid())));
