"""계산 다시 내기: runs.settings_snapshot 으로 엔진을 다시 돌려 저장된 결과와 비교한다. DB 는 읽기만 한다.

    python replay_run.py <run id>     # 같으면 0, 다르면 1, 못 찾으면 2

이벤트 로그(MASSLAB_LOG_DIR)에 그 run 의 run.finish 가 있으면 당시 엔진 해시와 지금 해시도 비교해 알려 준다.
"""
import json
import os
import pathlib
import sys
import urllib.parse
import urllib.request

from masslab_engine import from_app, plan
from worker import E, ENGINE

KEYS = ["shape", "building_count", "households", "floors", "far", "bcr"]  # 결과 표 열 이름은 floors → max_floors


def rest(path: str):
    req = urllib.request.Request(E["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") + "/rest/v1/" + path,
                                 headers={"apikey": E["SUPABASE_SERVICE_ROLE_KEY"], "authorization": "Bearer " + E["SUPABASE_SERVICE_ROLE_KEY"]})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read())


def row(r: dict) -> tuple:
    return tuple(round(float(r[k]), 2) if k in ("far", "bcr") else r[k] for k in KEYS)


def finished(run_id: str):
    """로그의 run.finish (run 은 앞 8자 이상이면 앞부분으로도 찾는다)"""
    d = os.environ.get("MASSLAB_LOG_DIR")
    for f in sorted(pathlib.Path(d).glob("*.jsonl"), reverse=True) if d else []:
        for line in f.read_text(encoding="utf-8").splitlines():
            if '"run.finish"' in line and run_id in line:
                e = json.loads(line)
                if str(e.get("run", "")).startswith(run_id):
                    return e
    return None


def main(run_id: str) -> int:
    log = finished(run_id) if len(run_id) >= 8 else None
    if len(run_id) < 36:
        if not log:
            print(f"로그에 없는 run 입니다. 전체 ID 를 주세요: {run_id}")
            return 2
        run_id = log["run"]
    q = urllib.parse.quote(run_id)
    runs = rest(f"runs?id=eq.{q}&select=id,status,error,settings_snapshot")
    if not runs:
        print(f"run 을 찾지 못했습니다: {run_id}")
        return 2
    run = runs[0]
    saved = [{**r, "floors": r.pop("max_floors")} for r in rest(f"results?run_id=eq.{q}&select=idx,{','.join(KEYS).replace('floors', 'max_floors')}&order=idx")]
    try:
        out = plan(from_app(run["settings_snapshot"]))
        status, error, results = out["status"], out.get("reason"), out["results"]
    except ValueError as ex:  # 워커와 같은 규칙
        status, error, results = "needs_check", str(ex), []
    old = (log or {}).get("data", {}).get("engine")
    print(f"run {run_id}")
    print(f"엔진 {ENGINE} (당시 {old or '기록 없음'}{', 다름' if old and old != ENGINE else ''})")
    diffs = []
    if (status, error) != (run["status"], run["error"]):
        diffs.append(f"상태: 저장 {run['status']} {run['error'] or ''} / 다시 {status} {error or ''}")
    a, b = {r["idx"]: row(r) for r in saved}, {r["idx"]: row(r) for r in results}
    for i in sorted(a.keys() | b.keys()):
        if a.get(i) != b.get(i):
            diffs.append(f"{i}안: 저장 {a.get(i)} / 다시 {b.get(i)}  ({', '.join(KEYS)})")
    print(f"결과 {len(saved)}안 / 다시 {len(results)}안")
    for d in diffs:
        print("  다름 " + d)
    print("같음" if not diffs else f"다름 {len(diffs)}건")
    return 1 if diffs else 0


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    sys.exit(main(sys.argv[1]))
