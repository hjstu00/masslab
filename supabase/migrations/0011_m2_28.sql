-- M2-28: CAD 자료함(파일 관리). 불러온 나의 동평면·사업영역·배치안을 저장해 다른 프로젝트에서 다시 쓴다.
-- data: unit_plan {coords, unitsPerFloor} (원점 중심 m) / site {local} (EPSG:5179) / layout {buildings: [{coords, floors}]} (EPSG:5179)
create table cad_files (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  kind text not null check (kind in ('unit_plan', 'site', 'layout')),
  name text not null check (char_length(name) between 1 and 100),
  data jsonb not null check (jsonb_typeof(data) = 'object' and pg_column_size(data) < 500000),
  created_at timestamptz not null default now()
);
create index cad_files_user on cad_files (user_id, kind, created_at desc);
alter table cad_files enable row level security;
create policy own on cad_files for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
