-- M2: 건물종류, 인접도로 폭, 결과 지표(주차·공사비·세대비율), 합필.
alter table design_settings add column building_kind text not null default 'auto'
  check (building_kind in ('auto','apartment','multi_family','officetel'));
alter table sites add column roads jsonb not null default '[]';  -- 변 i(local[i]→local[i+1])에 붙은 도로 폭(m). 0 = 도로 아님
alter table results add column metrics jsonb not null default '{}';
alter table results add column shape text;

create or replace function finish_run(p_run uuid, p_status text, p_error text, p_results jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_project uuid; v_user uuid;
begin
  if p_status not in ('done','needs_check','failed') then raise exception 'bad status %', p_status; end if;
  update runs set status = p_status, error = p_error, finished_at = now()
   where id = p_run and status = 'analyzing' returning project_id into v_project;
  if v_project is null then return; end if;          -- 이미 끝났거나 회수된 run: 아무것도 하지 않는다 (재시도 안전)
  insert into results (run_id, idx, building_type, shape, far, bcr, far_gfa_m2, footprint_m2, households, building_count, max_floors, max_height_m, layout, metrics)
  select p_run, (r->>'idx')::int, coalesce(r->>'building_type', 'apartment'), r->>'shape', (r->>'far')::numeric, (r->>'bcr')::numeric,
         (r->>'gfa_m2')::numeric, (r->>'footprint_m2')::numeric, (r->>'households')::int, (r->>'building_count')::int, (r->>'floors')::int,
         (r->>'height')::numeric, jsonb_build_object('angle', r->'angle', 'buildings', r->'buildings'), coalesce(r->'metrics', '{}'::jsonb)
    from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r;
  update projects set status = p_status where id = v_project returning user_id into v_user;
  insert into notifications (user_id, project_id, kind)
  values (v_user, v_project, case p_status when 'done' then 'run_done' when 'needs_check' then 'run_needs_check' else 'run_failed' end);
end $$;
revoke execute on function finish_run(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function finish_run(uuid, text, text, jsonb) to service_role;

-- 합필: 로컬 좌표(5179) 외곽선 여럿을 합쳐 하나의 외곽선으로 돌려준다. 떨어져 있으면 거부한다.
-- 지적도 경계가 mm 단위로 어긋나 생기는 틈은 0.05m 부풀렸다 줄여서 메운다. 테이블을 읽지 않는 순수 계산이다.
create or replace function merge_parcels(p_rings jsonb) returns jsonb language plpgsql stable set search_path = public, extensions as $$
declare u geometry;
begin
  if jsonb_typeof(p_rings) <> 'array' or jsonb_array_length(p_rings) not between 2 and 30 then
    raise exception '합칠 필지는 2~30개여야 합니다.';
  end if;
  select ST_Buffer(ST_Union(ST_Buffer(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(jsonb_build_object(
           'type', 'Polygon', 'coordinates', jsonb_build_array(r || jsonb_build_array(r->0)))::text), 5179)), 0.05, 'join=mitre')),
         -0.05, 'join=mitre')
    into u from jsonb_array_elements(p_rings) r;
  if ST_NumGeometries(u) <> 1 then raise exception '떨어진 필지는 합칠 수 없습니다. 맞닿은 필지만 고르세요.'; end if;
  u := ST_SimplifyPreserveTopology(ST_GeometryN(u, 1), 0.02);
  return (select jsonb_agg(jsonb_build_array(round(ST_X(p.geom)::numeric, 3), round(ST_Y(p.geom)::numeric, 3)) order by p.path)
            from ST_DumpPoints(ST_ExteriorRing(u)) p where p.path[1] < ST_NPoints(ST_ExteriorRing(u)));
end $$;
revoke execute on function merge_parcels(jsonb) from public, anon;
grant execute on function merge_parcels(jsonb) to authenticated;
