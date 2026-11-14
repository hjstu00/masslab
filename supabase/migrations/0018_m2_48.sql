-- M2-48: 배치 키트 선택. 고른 전략(규칙째, 키트 파일이 바뀌어도 예전 계산을 다시 낼 수 있게)과 조망 대상 변 번호.
-- 형식: {"strategies": [{id, name, firm, rules, rank}], "viewEdges": [변 번호]}. 검사는 앱(parseLayoutKit)과 엔진(from_app)이 한다.
alter table design_settings add column if not exists layout_kit jsonb
  check (layout_kit is null or (jsonb_typeof(layout_kit) = 'object' and pg_column_size(layout_kit) < 20000));

-- 0015 의 save_settings 에 layout_kit 을 더한다(열 목록 두 곳). start_run(0016)은 이 함수를 부르므로 그대로.
-- design_settings 에 열을 더하면 아래 두 열 목록과 data.ts 의 settingsArgs·projectCols 에도 넣는다.
create or replace function save_settings(p_project uuid, p_settings jsonb, p_shapes jsonb, p_mix jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  insert into design_settings (project_id, bcr, far, min_floors, max_floors, floor_height_m, site_setback_m, building_spacing, side_gap_m,
                               cost_per_m2_manwon, custom_plan, north_sunlight, sunlight_south, building_kind, layout_kit)
  select p_project, r.bcr, r.far, r.min_floors, r.max_floors, r.floor_height_m, r.site_setback_m, r.building_spacing, r.side_gap_m,
         r.cost_per_m2_manwon, r.custom_plan, r.north_sunlight, r.sunlight_south, r.building_kind, r.layout_kit
    from jsonb_populate_record(null::design_settings, p_settings) r
  on conflict (project_id) do update set
    bcr = excluded.bcr, far = excluded.far, min_floors = excluded.min_floors, max_floors = excluded.max_floors,
    floor_height_m = excluded.floor_height_m, site_setback_m = excluded.site_setback_m, building_spacing = excluded.building_spacing,
    side_gap_m = excluded.side_gap_m, cost_per_m2_manwon = excluded.cost_per_m2_manwon, custom_plan = excluded.custom_plan,
    north_sunlight = excluded.north_sunlight, sunlight_south = excluded.sunlight_south, building_kind = excluded.building_kind,
    layout_kit = excluded.layout_kit, updated_at = now();
  delete from building_types where project_id = p_project;
  insert into building_types (project_id, shape, units_per_floor)
  select p_project, x->>'shape', (x->>'units_per_floor')::int from jsonb_array_elements(coalesce(p_shapes, '[]'::jsonb)) x;
  delete from unit_mixes where project_id = p_project;
  insert into unit_mixes (project_id, area_m2, ratio)
  select p_project, (x->>'area_m2')::numeric, (x->>'ratio')::numeric from jsonb_array_elements(coalesce(p_mix, '[]'::jsonb)) x;
end $$;
revoke execute on function save_settings(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function save_settings(uuid, jsonb, jsonb, jsonb) to authenticated;
