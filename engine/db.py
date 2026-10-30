"""DB 직접 연결 (마이그레이션·테스트용). 비밀번호는 .env.local 에서만 읽는다."""
import os
import pathlib

import psycopg

ROOT = pathlib.Path(__file__).resolve().parent.parent


def env() -> dict:
    out = {}
    for line in (ROOT / ".env.local").read_text(encoding="utf-8").splitlines():
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1)
            out[k.strip()] = v.strip()
    return {**out, **{k: v for k, v in os.environ.items() if k in out}}


def connect():
    e = env()
    ref = e["NEXT_PUBLIC_SUPABASE_URL"].split("//")[1].split(".")[0]
    pw = e["SUPABASE_DB_PASSWORD"]
    # 직접 연결은 IPv6 전용이라 실패하면 세션 모드 풀러로 붙는다.
    tries = [
        dict(host=f"db.{ref}.supabase.co", user="postgres"),
        *[dict(host=f"aws-{n}-{e.get('SUPABASE_REGION', 'eu-west-1')}.pooler.supabase.com", user=f"postgres.{ref}") for n in (0, 1)],
    ]
    errors = []
    for t in tries:
        try:
            return psycopg.connect(host=t["host"], port=5432, dbname="postgres", user=t["user"], password=pw,
                                   sslmode="require", connect_timeout=8, autocommit=True)
        except psycopg.OperationalError as ex:
            errors.append(f"{t['host']}: {str(ex).splitlines()[0][:120]}")
    raise RuntimeError("DB 연결 실패\n" + "\n".join(errors))


if __name__ == "__main__":
    with connect() as c:
        print(c.info.host, c.execute("select version()").fetchone()[0][:60])
