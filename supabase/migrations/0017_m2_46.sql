-- M2-46: 계산 중에 MASSLAB 을 끄거나 PC 가 꺼지면 run 이 '분석 중'으로 남아, 30분 뒤에야 실패로 바뀌었다(claim_run 의 stale 규칙).
-- 워커가 시작할 때 '이 워커가 받아 놓고 못 끝낸 run'을 큐로 되돌린다(recover_runs). 누가 받았는지(worker)와 몇 번 받았는지(attempts)를 남긴다.
-- 계산 자체가 워커를 죽이는 run 이 끝없이 되돌아오지 않게, 두 번 받고도 못 끝낸 run 은 실패로 닫는다.
alter table runs add column if not exists worker text;
alter table runs add column if not exists attempts int not null default 0;

-- 인자가 생겼다: 옛 claim_run() 을 남기면 PostgREST 가 {} 호출을 둘 중 어느 것인지 가리지 못한다
drop function if exists claim_run();
create or replace function claim_run(p_worker text default null) returns setof runs language plpgsql security definer set search_path = public as $$
declare r runs;
begin
  with stale as (
    update runs set status = 'failed', error = '계산이 제시간에 끝나지 않았습니다.', finished_at = now()
     where status = 'analyzing' and heartbeat_at < now() - interval '30 minutes' returning project_id)
  update projects set status = 'failed' where id in (select project_id from stale);

  select * into r from runs where status = 'queued' order by created_at for update skip locked limit 1;
  if not found then return; end if;
  update runs set status = 'analyzing', started_at = now(), heartbeat_at = now(), worker = p_worker, attempts = attempts + 1
   where id = r.id returning * into r;
  return next r;
end $$;

-- 워커 전용: p_worker 가 받아 놓고 못 끝낸 run 을 큐로 되돌리고 그 개수를 돌려준다. 다른 워커(다른 기기, 자동 테스트)의 run 은 건드리지 않는다.
create or replace function recover_runs(p_worker text) returns int language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if p_worker is null then return 0; end if;
  with dead as (
    update runs set status = 'failed', error = '계산이 중간에 멈췄습니다. 다시 계산해 주세요.', finished_at = now()
     where status = 'analyzing' and worker = p_worker and attempts >= 2 returning project_id)
  update projects set status = 'failed' where id in (select project_id from dead);

  update runs set status = 'queued', started_at = null, heartbeat_at = null where status = 'analyzing' and worker = p_worker;
  get diagnostics n = row_count;
  return n;
end $$;

revoke execute on function claim_run(text), recover_runs(text) from public, anon, authenticated;
grant execute on function claim_run(text), recover_runs(text) to service_role;
