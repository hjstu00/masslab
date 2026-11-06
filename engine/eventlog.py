"""이벤트 로그: 한 줄에 JSON 하나를 MASSLAB_LOG_DIR/YYYY-MM-DD_<기기>.jsonl 에 덧붙인다.

실행기(runtime.mjs)가 MASSLAB_LOG_DIR 를 넘긴다. 없으면 아무것도 쓰지 않는다.
웹(2단계)도 같은 파일·같은 형식에 쓴다: ts, src, kind, name, pid, 그리고 run/project/dur_ms/ok/data 중 필요한 것.
"""
import datetime
import json
import os
import pathlib
import socket

DIR = os.environ.get("MASSLAB_LOG_DIR")
HOST = socket.gethostname()


def event(kind: str, name: str, **fields) -> None:
    if not DIR:
        return
    now = datetime.datetime.now().astimezone()
    row = {"ts": now.isoformat(timespec="milliseconds"), "src": "worker", "kind": kind, "name": name, "pid": os.getpid(),
           **{k: v for k, v in fields.items() if v is not None}}
    try:
        with open(pathlib.Path(DIR) / f"{now:%Y-%m-%d}_{HOST}.jsonl", "a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False, default=str) + "\n")
    except OSError as ex:  # OneDrive 잠김 등: 기록 실패로 계산을 멈추지 않는다
        print("로그 기록 실패:", ex, flush=True)
