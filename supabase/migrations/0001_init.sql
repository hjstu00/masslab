-- MASSLAB 초기 스키마 (Supabase Postgres + PostGIS). 접근 규칙은 RLS.
-- replica/schema.sql 에서 M1 데이터 계층에 맞게 정리: 경위도·로컬 좌표를 jsonb 로도 보관, 워커용 함수 2개 추가.
create extension if not exists postgis with schema extensions;

create or replace function set_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end $$;

create table projects (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  no int not null,                                   -- 사용자별 번호 (트리거가 채움)
  type text not null check (type in ('AI','DESIGNER','PLANNING')),
  status text not null default 'draft'
    check (status in ('draft','analyzing','done','needs_check','failed')),
  name text not null default '새 프로젝트' check (char_length(name) <= 200),
  memo text not null default '' check (char_length(memo) <= 500),
  favorite boolean not null default false,
  deleted_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, no)
);
create index on projects (user_id, deleted_at, created_at desc);

create or replace function next_project_no() returns trigger language plpgsql set search_path = public as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.user_id::text));
  select coalesce(max(no), 0) + 1 into new.no from projects where user_id = new.user_id;
  return new;
end $$;
create trigger projects_no before insert on projects for each row execute function next_project_no();

create table sites (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references projects(id) on delete cascade,
  pnus text[] not null default '{}',
  address text not null,
  zone text not null,
  ring jsonb not null,                               -- 경위도 [[lon,lat],...] 지도 표시용
  local jsonb not null,                              -- EPSG:5179 [[x,y],...] 계산용
  boundary extensions.geometry(Polygon, 5179),       -- local 에서 트리거가 만든다
  area_m2 numeric(12,2) not null check (area_m2 > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on sites using gist (boundary);

create or replace function sites_boundary() returns trigger language plpgsql set search_path = public, extensions as $$
begin
  new.boundary = ST_SetSRID(ST_GeomFromGeoJSON(jsonb_build_object(
    'type', 'Polygon', 'coordinates', jsonb_build_array(new.local || jsonb_build_array(new.local->0)))::text), 5179);
  return new;
end $$;
create trigger sites_boundary before insert or update of local on sites for each row execute function sites_boundary();

create table design_settings (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null unique references projects(id) on delete cascade,
  bcr numeric(5,2) not null check (bcr > 0 and bcr <= 100),
  far numeric(6,2) not null check (far > 0 and far <= 2000),
  min_floors int not null check (min_floors >= 1),
  max_floors int not null check (max_floors between 1 and 80),
  floor_height_m numeric(4,2) not null check (floor_height_m between 2.4 and 6),
  site_setback_m numeric(5,2) not null check (site_setback_m between 0 and 30),
  building_spacing numeric(4,2) not null check (building_spacing between 0 and 2),  -- 인동거리 계수 (× 높이)
  side_gap_m numeric(5,2) not null check (side_gap_m between 0 and 50),
  north_sunlight boolean not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (min_floors <= max_floors)
);

create table building_types (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  shape text not null check (shape in ('slab_I','slab_L','tower_T','tower_Y','corridor_I','corridor_L')),
  units_per_floor int not null check (units_per_floor between 2 and 8),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, shape)
);

create table unit_mixes (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  area_m2 numeric(6,2) not null check (area_m2 between 15 and 149),
  ratio numeric(5,2) not null check (ratio > 0 and ratio <= 100),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, area_m2)
);

create table runs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references projects(id) on delete cascade,
  status text not null default 'queued' check (status in ('queued','analyzing','done','needs_check','failed')),
  settings_snapshot jsonb not null,                  -- 실행 당시 입력 (워커가 다시 검증)
  error text,
  heartbeat_at timestamptz,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on runs (status, created_at);
create index on runs (project_id, created_at desc);
create unique index runs_one_active on runs (project_id) where status in ('queued','analyzing');  -- 중복 실행 방지

create or replace function check_unit_mix_total() returns trigger language plpgsql set search_path = public as $$
declare total numeric;
begin
  select coalesce(sum(ratio), 0) into total from unit_mixes where project_id = new.project_id;
  if total <> 100 then raise exception '세대 비율 합계가 100%%가 아닙니다 (%)', total; end if;
  return new;
end $$;
create trigger runs_unit_mix before insert on runs for each row execute function check_unit_mix_total();

create table results (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references runs(id) on delete cascade,
  idx int not null check (idx between 1 and 10),
  building_type text not null check (building_type in ('apartment','multi_family','officetel')),
  far numeric(7,2) not null,
  bcr numeric(5,2) not null,
  far_gfa_m2 numeric(12,2) not null,
  footprint_m2 numeric(12,2) not null,
  households int,
  building_count int not null,
  max_floors int not null,
  max_height_m numeric(6,2) not null,
  layout jsonb not null,                             -- {angle, buildings:[{coords, floors}]} (5179)
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (run_id, idx)
);

create table notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  project_id uuid references projects(id) on delete cascade,
  kind text not null check (kind in ('run_done','run_needs_check','run_failed')),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index on notifications (user_id, read_at, created_at desc);

do $$ declare t text; begin
  foreach t in array array['projects','sites','design_settings','building_types','unit_mixes','runs','results','notifications'] loop
    execute format('create trigger %I before update on %I for each row execute function set_updated_at()', t || '_updated', t);
  end loop;
end $$;

-- 워커 전용: 대기 중인 run 하나를 잡는다. 30분 넘게 멈춘 run 은 실패로 돌린다.
create or replace function claim_run() returns setof runs language plpgsql security definer set search_path = public as $$
declare r runs;
begin
  with stale as (
    update runs set status = 'failed', error = '계산이 제시간에 끝나지 않았습니다.', finished_at = now()
     where status = 'analyzing' and heartbeat_at < now() - interval '30 minutes' returning project_id)
  update projects set status = 'failed' where id in (select project_id from stale);

  select * into r from runs where status = 'queued' order by created_at for update skip locked limit 1;
  if not found then return; end if;
  update runs set status = 'analyzing', started_at = now(), heartbeat_at = now() where id = r.id returning * into r;
  return next r;
end $$;

-- 워커 전용: 결과 저장, run·프로젝트 상태 변경, 알림을 한 트랜잭션으로.
create or replace function finish_run(p_run uuid, p_status text, p_error text, p_results jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_project uuid; v_user uuid;
begin
  if p_status not in ('done','needs_check','failed') then raise exception 'bad status %', p_status; end if;
  update runs set status = p_status, error = p_error, finished_at = now()
   where id = p_run and status = 'analyzing' returning project_id into v_project;
  if v_project is null then return; end if;          -- 이미 끝났거나 회수된 run: 아무것도 하지 않는다 (재시도 안전)
  insert into results (run_id, idx, building_type, far, bcr, far_gfa_m2, footprint_m2, households, building_count, max_floors, max_height_m, layout)
  select p_run, (r->>'idx')::int, 'apartment', (r->>'far')::numeric, (r->>'bcr')::numeric, (r->>'gfa_m2')::numeric,
         (r->>'footprint_m2')::numeric, (r->>'households')::int, (r->>'building_count')::int, (r->>'floors')::int,
         (r->>'height')::numeric, jsonb_build_object('angle', r->'angle', 'buildings', r->'buildings')
    from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r;
  update projects set status = p_status where id = v_project returning user_id into v_user;
  insert into notifications (user_id, project_id, kind)
  values (v_user, v_project, case p_status when 'done' then 'run_done' when 'needs_check' then 'run_needs_check' else 'run_failed' end);
end $$;

revoke execute on function claim_run(), finish_run(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function claim_run(), finish_run(uuid, text, text, jsonb) to service_role;

-- RLS: 본인 소유만. 워커는 service_role + 위 함수로만 쓴다.
alter table projects enable row level security;
create policy own on projects for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

alter table notifications enable row level security;
create policy own_read on notifications for select to authenticated using (user_id = auth.uid());
create policy own_mark on notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

do $$ declare t text; begin
  foreach t in array array['sites','design_settings','building_types','unit_mixes'] loop
    execute format('alter table %I enable row level security', t);
    execute format($p$create policy own on %I for all to authenticated
      using (exists (select 1 from projects p where p.id = project_id and p.user_id = auth.uid()))
      with check (exists (select 1 from projects p where p.id = project_id and p.user_id = auth.uid()))$p$, t);
  end loop;
end $$;

-- run 은 사용자가 만들고 읽기만 한다. 상태 변경은 워커 함수만.
alter table runs enable row level security;
create policy own_read on runs for select to authenticated
  using (exists (select 1 from projects p where p.id = project_id and p.user_id = auth.uid()));
create policy own_insert on runs for insert to authenticated
  with check (status = 'queued' and exists (select 1 from projects p where p.id = project_id and p.user_id = auth.uid()));

alter table results enable row level security;
create policy own_read on results for select to authenticated using (exists (
  select 1 from runs r join projects p on p.id = r.project_id where r.id = run_id and p.user_id = auth.uid()));

-- 분석 완료를 화면에 바로 알리기 위한 실시간 구독
alter publication supabase_realtime add table projects;
