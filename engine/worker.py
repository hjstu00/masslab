"""배치 엔진 워커: runs 큐에서 작업을 하나씩 꺼내 계산하고 결과를 저장한다.

    python worker.py          # 상시 실행 (1초마다 확인)
    python worker.py --once   # 대기 작업 하나만 처리

Supabase REST(service_role 키)와 DB 함수 claim_run / finish_run / recover_runs 만 쓴다.
"""
import hashlib
import http.client
import json
import os
import pathlib
import socket
import sys
import time
import traceback
import urllib.error
import urllib.request

from db import env
from eventlog import event
from masslab_engine import from_app, plan

E = env()
# 같은 settings_snapshot 으로 결과를 다시 낼 때 엔진이 같은지 확인하려고 남긴다
ENGINE = hashlib.sha256((pathlib.Path(__file__).parent / "masslab_engine.py").read_bytes()).hexdigest()[:12]
BASE = E["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/"
KEY = E["SUPABASE_SERVICE_ROLE_KEY"]
# run 을 받은 워커 이름(기기 이름). 시작할 때 이 이름으로 받아 두고 못 끝낸 run 만 되살린다(recover_runs).
# 자동 테스트의 워커는 MASSLAB_WORKER 로 다른 이름을 써서, 같은 PC 에서 켜 둔 MASSLAB 의 계산을 건드리지 않는다
WORKER = os.environ.get("MASSLAB_WORKER") or socket.gethostname()
CONN = (OSError, http.client.HTTPException)  # 네트워크 끊김·응답 시간 초과·연결 끊김


def rpc(name: str, body: dict):
    req = urllib.request.Request(BASE + name, data=json.dumps(body).encode(), method="POST",
                                 headers={"apikey": KEY, "authorization": "Bearer " + KEY, "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    return json.loads(raw) if raw else None


def finish(body: dict) -> str | None:
    """결과 저장. 저장하지 못해 '실패'로 바꿔 끝냈으면 그 사유를, 아니면 None 을 돌려준다.
    잠깐 끊긴 연결로 다 낸 결과를 버리지 않게 두 번 더 시도한다. finish_run 은 다시 불러도 안전하다:
    앞 호출이 저장됐으면 run 이 이미 끝나 있어 건너뛴다.
    DB 가 값을 거절하면(4xx. HTTPError 도 OSError 다) 다시 보내도 같으므로, 결과 없이 '실패'로 끝낸다.
    그대로 두면 run 이 '분석 중'으로 30분 남았다가 '제시간에 끝나지 않았습니다'가 된다"""
    for wait in (1, 3, None):
        try:
            rpc("finish_run", body)
            return None
        except urllib.error.HTTPError as ex:
            if 400 <= ex.code < 500 and ex.code not in (408, 429):
                why = f"HTTP {ex.code}: {ex.read()[:500].decode('utf-8', 'replace')}"
                print(f"결과 저장 거절: {why}", flush=True)
                rpc("finish_run", {**body, "p_status": "failed", "p_error": "계산 결과를 저장하지 못했습니다.", "p_results": []})
                return why
            err = ex
        except CONN as ex:
            err = ex
        if wait is None:
            raise err
        print(f"결과 저장 실패, {wait}초 뒤 다시: {err}", flush=True)
        time.sleep(wait)


def handle_one() -> bool:
    runs = rpc("claim_run", {"p_worker": WORKER})
    if not runs:
        return False
    run = runs[0]
    ids = {"run": run["id"], "project": run.get("project_id")}
    # 대기 시간은 남기지 않는다: DB 의 created_at 과 이 PC 시계가 2~3초 어긋나 음수가 나왔다(M2-38).
    # 화면의 runs insert 이벤트와 이 이벤트의 ts(같은 PC 시계)로 잰다
    event("op", "run.claim", **ids)
    t0, trace = time.perf_counter(), None
    try:
        out = plan(from_app(run["settings_snapshot"]))
        status, error, results = out["status"], out.get("reason"), out["results"]
    except ValueError as ex:  # 사용자 입력 문제
        status, error, results = "needs_check", str(ex), []
    except Exception:  # 엔진 버그: 사용자에게는 짧게, 로그에는 자세히
        trace = traceback.format_exc()
        print(trace, end="", flush=True)
        status, error, results = "failed", "계산 중 오류가 났습니다.", []
    dur = round((time.perf_counter() - t0) * 1000)
    refused = finish({"p_run": run["id"], "p_status": status, "p_error": error, "p_results": results})
    if refused:
        trace, status, error, results = refused, "failed", "계산 결과를 저장하지 못했습니다.", []
    event("error" if trace else "op", "run.finish", **ids, dur_ms=dur, ok=status == "done",
          data={"status": status, "error": error, "results": len(results), "engine": ENGINE, "trace": trace})
    print(f"run {run['id'][:8]} -> {status} ({len(results)}개, {dur / 1000:.1f}초)", flush=True)
    return True


def recover() -> None:
    """앞 실행이 받아 놓고 못 끝낸 run(계산 중에 MASSLAB 을 끄거나 PC 가 꺼짐)을 큐로 되돌린다.
    안 그러면 30분 뒤에야 '제시간에 끝나지 않았습니다'가 된다. 두 번 받고도 못 끝낸 run 은 DB 함수가 실패로 닫는다"""
    try:
        n = rpc("recover_runs", {"p_worker": WORKER})
    except CONN as ex:  # 못 되살려도 워커는 뜬다(30분 규칙이 남아 있다)
        print("남은 계산 확인 실패:", ex, flush=True)
        return
    if n:
        print(f"앞 실행이 못 끝낸 계산 {n}개를 다시 합니다", flush=True)
        event("op", "worker.recover", data={"runs": n})


def main():
    once = "--once" in sys.argv
    print("worker 시작", flush=True)
    event("op", "worker.start", data={"engine": ENGINE, "version": os.environ.get("MASSLAB_VERSION"), "worker": WORKER})
    recover()
    while True:
        try:
            busy = handle_one()
        # 네트워크 끊김·응답 시간 초과·연결 끊김: 잠시 뒤 다시. URLError 만 잡으면 TimeoutError·ConnectionResetError 에
        # 워커가 조용히 죽어 계산이 큐에 쌓인다(2026-11-04 전체 테스트 중 발생). 둘 다 OSError 다
        except CONN as ex:
            print("연결 오류:", ex, flush=True)
            event("error", "worker.conn", data={"error": f"{type(ex).__name__}: {ex}"})
            busy = False
        # 그 밖의 예외(JSON 이 아닌 응답 등)에도 워커는 살아 있어야 한다. 기록하고 5초 쉰 뒤 다음 작업을 본다
        except Exception:
            trace = traceback.format_exc()
            print(trace, end="", flush=True)
            event("error", "worker.error", data={"trace": trace})
            busy = False
            if not once:
                time.sleep(5)
        if once:
            return
        if not busy:
            # 1초: 5초였을 때 계산 요청 → 워커가 받기까지 p50 2.8초(2026-11-06 로그 분석 3번)
            time.sleep(1)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
