-- M2-41: 설정 화면의 '계산 시작'을 한 트랜잭션으로.
-- 예전에는 대지 저장 → 이름 갱신 → 설정 저장 → 프로젝트 전체 다시 읽기 → 상태 '분석중' → run 등록을 요청 6~10개로 차례로 보냈다
-- (2026-11-06 로그 분석 3번: 클릭 → 큐 등록 p50 5.3초, M2-38 뒤 4.1초). 계산 입력(p_snapshot)은 화면이 가진 값으로 만든다.
-- security invoker: RLS 그대로. 하나라도 실패하면(남의 프로젝트, 세대 비율 합계, 이미 계산 중 23505) 전부 되돌린다.
-- sites 에 열을 더하면 아래 두 열 목록과 data.ts 의 siteRow 에도 넣는다.
create or replace function start_run(p_project uuid, p_site jsonb, p_settings jsonb, p_shapes jsonb, p_mix jsonb, p_snapshot jsonb)
returns void language plpgsql security invoker set search_path = public as $$
begin
  insert into sites (project_id, pnus, address, zone, ring, local, area_m2, roads, restricted, open_spaces, neighbors, keywords, ground, terrain)
  select p_project, coalesce(r.pnus, '{}'), r.address, r.zone, r.ring, r.local, r.area_m2, coalesce(r.roads, '[]'), coalesce(r.restricted, '[]'),
         coalesce(r.open_spaces, '[]'), coalesce(r.neighbors, '[]'), coalesce(r.keywords, '[]'), coalesce(r.ground, '[]'), r.terrain
    from jsonb_populate_record(null::sites, p_site) r
  on conflict (project_id) do update set
    pnus = excluded.pnus, address = excluded.address, zone = excluded.zone, ring = excluded.ring, local = excluded.local, area_m2 = excluded.area_m2,
    roads = excluded.roads, restricted = excluded.restricted, open_spaces = excluded.open_spaces, neighbors = excluded.neighbors,
    keywords = excluded.keywords, ground = excluded.ground, terrain = excluded.terrain, updated_at = now();
  update projects set name = p_site->>'address' where id = p_project and name = '새 프로젝트';
  perform save_settings(p_project, p_settings, p_shapes, p_mix);
  -- 상태를 run 보다 먼저 바꾼다(한 트랜잭션이라 워커는 커밋 뒤에야 run 을 본다)
  update projects set status = 'analyzing' where id = p_project;
  insert into runs (project_id, settings_snapshot) values (p_project, p_snapshot);
end $$;
revoke execute on function start_run(uuid, jsonb, jsonb, jsonb, jsonb, jsonb) from public, anon;
grant execute on function start_run(uuid, jsonb, jsonb, jsonb, jsonb, jsonb) to authenticated;
