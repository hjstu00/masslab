-- M2-38: 설정 저장을 한 트랜잭션으로.
-- 예전에는 design_settings upsert → building_types 지우고 넣기 → unit_mixes 지우고 넣기를 요청 6개로 따로 보내,
-- 중간에 끊기면(탭 닫기·새로고침) 동타입이 지워진 채 남을 수 있었다(2026-11-06 로그 분석 1번: delete 204 뒤 insert 끊김 2건).
-- security invoker: 사용자 권한(RLS)으로 실행되므로 남의 프로젝트에는 쓸 수 없고, 하나라도 실패하면 전부 되돌린다.
-- design_settings 에 열을 더하면 아래 두 열 목록과 data.ts 의 saveSettings·projectCols 에도 넣는다.
create or replace function save_settings(p_project uuid, p_settings jsonb, p_shapes jsonb, p_mix jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  insert into design_settings (project_id, bcr, far, min_floors, max_floors, floor_height_m, site_setback_m, building_spacing, side_gap_m,
                               cost_per_m2_manwon, custom_plan, north_sunlight, sunlight_south, building_kind)
  select p_project, r.bcr, r.far, r.min_floors, r.max_floors, r.floor_height_m, r.site_setback_m, r.building_spacing, r.side_gap_m,
         r.cost_per_m2_manwon, r.custom_plan, r.north_sunlight, r.sunlight_south, r.building_kind
    from jsonb_populate_record(null::design_settings, p_settings) r
  on conflict (project_id) do update set
    bcr = excluded.bcr, far = excluded.far, min_floors = excluded.min_floors, max_floors = excluded.max_floors,
    floor_height_m = excluded.floor_height_m, site_setback_m = excluded.site_setback_m, building_spacing = excluded.building_spacing,
    side_gap_m = excluded.side_gap_m, cost_per_m2_manwon = excluded.cost_per_m2_manwon, custom_plan = excluded.custom_plan,
    north_sunlight = excluded.north_sunlight, sunlight_south = excluded.sunlight_south, building_kind = excluded.building_kind,
    updated_at = now();
  delete from building_types where project_id = p_project;
  insert into building_types (project_id, shape, units_per_floor)
  select p_project, x->>'shape', (x->>'units_per_floor')::int from jsonb_array_elements(coalesce(p_shapes, '[]'::jsonb)) x;
  delete from unit_mixes where project_id = p_project;
  insert into unit_mixes (project_id, area_m2, ratio)
  select p_project, (x->>'area_m2')::numeric, (x->>'ratio')::numeric from jsonb_array_elements(coalesce(p_mix, '[]'::jsonb)) x;
end $$;
revoke execute on function save_settings(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function save_settings(uuid, jsonb, jsonb, jsonb) to authenticated;
