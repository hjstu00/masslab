"""배치 엔진 워커: runs 큐에서 작업을 하나씩 꺼내 계산하고 결과를 저장한다.

    python worker.py          # 상시 실행 (5초마다 확인)
    python worker.py --once   # 대기 작업 하나만 처리

Supabase REST(service_role 키)와 DB 함수 claim_run / finish_run 만 쓴다.
"""
import http.client
import json
import sys
import time
import traceback
import urllib.request

from db import env
from masslab_engine import from_app, plan

E = env()
BASE = E["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/rpc/"
KEY = E["SUPABASE_SERVICE_ROLE_KEY"]


def rpc(name: str, body: dict):
    req = urllib.request.Request(BASE + name, data=json.dumps(body).encode(), method="POST",
                                 headers={"apikey": KEY, "content-type": "application/json"})
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
    return json.loads(raw) if raw else None


def handle_one() -> bool:
    runs = rpc("claim_run", {})
    if not runs:
        return False
    run = runs[0]
    try:
        out = plan(from_app(run["settings_snapshot"]))
        status, error, results = out["status"], out.get("reason"), out["results"]
    except ValueError as ex:  # 사용자 입력 문제
        status, error, results = "needs_check", str(ex), []
    except Exception:  # 엔진 버그: 사용자에게는 짧게, 로그에는 자세히
        traceback.print_exc()
        status, error, results = "failed", "계산 중 오류가 났습니다.", []
    rpc("finish_run", {"p_run": run["id"], "p_status": status, "p_error": error, "p_results": results})
    print(f"run {run['id'][:8]} -> {status} ({len(results)}개)", flush=True)
    return True


def main():
    once = "--once" in sys.argv
    print("worker 시작", flush=True)
    while True:
        try:
            busy = handle_one()
        # 네트워크 끊김·응답 시간 초과·연결 끊김: 잠시 뒤 다시. URLError 만 잡으면 TimeoutError·ConnectionResetError 에
        # 워커가 조용히 죽어 계산이 큐에 쌓인다(2026-11-04 전체 테스트 중 발생). 둘 다 OSError 다
        except (OSError, http.client.HTTPException) as ex:
            print("연결 오류:", ex, flush=True)
            busy = False
        if once:
            return
        if not busy:
            time.sleep(5)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
