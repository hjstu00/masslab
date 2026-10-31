-- M2-6: 주변 기존 건물(일조 장애물·3D 표시), 세대별 일조 결과(내려받을 때만 읽도록 따로 둔다).
alter table sites add column neighbors jsonb not null default '[]';  -- [{coords: 5179 외곽선, height: m}]
alter table results add column sun_units jsonb;                       -- [[동, 층, 호, 합계 시간, 최장 연속 시간], ...]

create or replace function finish_run(p_run uuid, p_status text, p_error text, p_results jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare v_project uuid; v_user uuid;
begin
  if p_status not in ('done','needs_check','failed') then raise exception 'bad status %', p_status; end if;
  update runs set status = p_status, error = p_error, finished_at = now()
   where id = p_run and status = 'analyzing' returning project_id into v_project;
  if v_project is null then return; end if;          -- 이미 끝났거나 회수된 run: 아무것도 하지 않는다 (재시도 안전)
  insert into results (run_id, idx, building_type, shape, far, bcr, far_gfa_m2, footprint_m2, households, building_count, max_floors, max_height_m, layout, metrics, sun_units)
  select p_run, (r->>'idx')::int, coalesce(r->>'building_type', 'apartment'), r->>'shape', (r->>'far')::numeric, (r->>'bcr')::numeric,
         (r->>'gfa_m2')::numeric, (r->>'footprint_m2')::numeric, (r->>'households')::int, (r->>'building_count')::int, (r->>'floors')::int,
         (r->>'height')::numeric, jsonb_build_object('angle', r->'angle', 'buildings', r->'buildings'),
         coalesce(r->'metrics', '{}'::jsonb) - 'sun_units', r->'metrics'->'sun_units'
    from jsonb_array_elements(coalesce(p_results, '[]'::jsonb)) r;
  update projects set status = p_status where id = v_project returning user_id into v_user;
  insert into notifications (user_id, project_id, kind)
  values (v_user, v_project, case p_status when 'done' then 'run_done' when 'needs_check' then 'run_needs_check' else 'run_failed' end);
end $$;
revoke execute on function finish_run(uuid, text, text, jsonb) from public, anon, authenticated;
grant execute on function finish_run(uuid, text, text, jsonb) to service_role;
