"""한 번 쓰는 도구(M2-42): Supabase 를 새 프로젝트(서울 ap-northeast-2)로 옮긴다. 옛 프로젝트는 읽기만 한다.

    python move_region.py ../.env.seoul            # 새 DB 에 스키마 → 소유자 계정 → 데이터 복사 → 검증 (.env.local 은 그대로)
    python move_region.py ../.env.seoul --switch   # 위가 끝난 뒤 .env.local 을 새 값으로 바꾼다(옛 값은 .env.local.eu-west-1)

새 env 파일에는 NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_DB_PASSWORD,
SUPABASE_REGION 을 적는다. 되돌리기: .env.local.eu-west-1 을 .env.local 로 되돌리면 옛 프로젝트를 그대로 쓴다.
데이터는 표마다 사용자 트리거(번호 매기기·updated_at·경계 계산·세대 비율 검사)를 잠시 끄고 원본 행을 그대로 옮기며,
user_id 만 새 프로젝트의 소유자 id 로 바꾼다. 끝나면 표마다 행 수와 내용 해시(user_id 뺀 열)를 비교한다.
"""
import json
import shutil
import sys
import urllib.error
import urllib.request

from psycopg import sql

import migrate
from db import ROOT, connect, env, read_env

NEED = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_ANON_KEY", "SUPABASE_SERVICE_ROLE_KEY", "SUPABASE_DB_PASSWORD", "SUPABASE_REGION"]
# 외래키 순서. auth 쪽은 소유자 계정만 새로 만든다(옛 DB 에 다른 사용자가 있으면 멈춘다)
TABLES = ["projects", "sites", "design_settings", "building_types", "unit_mixes", "runs", "results", "notifications", "cad_files"]


def owner_id(e: dict, email: str, password: str) -> str:
    """새 프로젝트에 소유자 계정을 만들고(있으면 비밀번호만 맞춘다) id 를 돌려준다"""
    url = e["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") + "/auth/v1/admin/users"
    h = {"apikey": e["SUPABASE_SERVICE_ROLE_KEY"], "authorization": "Bearer " + e["SUPABASE_SERVICE_ROLE_KEY"], "content-type": "application/json"}
    def call(u, method, body=None):
        req = urllib.request.Request(u, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                return r.status, json.loads(r.read() or b"{}")
        except urllib.error.HTTPError as ex:
            return ex.code, json.loads(ex.read() or b"{}")
    st, u = call(url, "POST", {"email": email, "password": password, "email_confirm": True})
    if st in (200, 201):
        return u["id"]
    st, lst = call(url + "?per_page=1000", "GET")
    found = [x for x in lst.get("users", []) if x["email"] == email]
    if not found:
        raise SystemExit(f"새 프로젝트에 소유자 계정을 만들지 못했습니다: {st} {lst}")
    call(f"{url}/{found[0]['id']}", "PUT", {"password": password})
    return found[0]["id"]


def columns(c, table: str) -> list[str]:
    return [r[0] for r in c.execute("select column_name from information_schema.columns where table_schema='public' and table_name=%s "
                                    "and is_generated='NEVER' order by ordinal_position", (table,))]


def digest(c, table: str, cols: list[str]) -> tuple[int, str]:
    body = sql.SQL(", ").join(sql.Identifier(x) for x in cols if x != "user_id")
    q = sql.SQL("select count(*), md5(coalesce(string_agg(t::text, '|' order by t.id::text), '')) from (select {} from public.{}) t").format(body, sql.Identifier(table))
    n, h = c.execute(q).fetchone()
    return n, h


def main(path: str, switch: bool):
    old, new = env(), read_env((ROOT / "engine" / path).resolve())
    if missing := [k for k in NEED if not new.get(k)]:
        raise SystemExit(f"새 env 파일에 값이 없습니다: {', '.join(missing)}")
    if new["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/") == old["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/"):
        raise SystemExit("새 프로젝트 주소가 지금 것과 같습니다")
    with connect(old) as src:
        users = src.execute("select id::text, email from auth.users").fetchall()
        others = [e for i, e in users if e != old["MASSLAB_OWNER_EMAIL"]]
        if others:
            raise SystemExit(f"옛 DB 에 소유자 말고 다른 계정이 있습니다(테스트가 도는 중?): {others}")
        old_owner = next(i for i, e in users if e == old["MASSLAB_OWNER_EMAIL"])
        print("1/4 새 DB 스키마")
        migrate.main(new)
        new_owner = owner_id(new, old["MASSLAB_OWNER_EMAIL"], old["MASSLAB_OWNER_PASSWORD"])
        print("2/4 소유자 계정", new_owner[:8])
        with connect(new) as dst:
            if dst.execute("select count(*) from public.projects").fetchone()[0]:
                raise SystemExit("새 DB 에 이미 프로젝트가 있습니다. 두 번 복사하지 않으려고 멈춥니다(새 프로젝트를 비우고 다시)")
            print("3/4 데이터 복사")
            for t in TABLES:
                cols = columns(src, t)
                pick = sql.SQL(", ").join(sql.Literal(new_owner) if x == "user_id" else sql.Identifier(x) for x in cols)
                names = sql.SQL(", ").join(sql.Identifier(x) for x in cols)
                with dst.transaction():
                    dst.execute(sql.SQL("alter table public.{} disable trigger user").format(sql.Identifier(t)))
                    with src.cursor().copy(sql.SQL("copy (select {} from public.{}) to stdout").format(pick, sql.Identifier(t))) as out, \
                         dst.cursor().copy(sql.SQL("copy public.{} ({}) from stdin").format(sql.Identifier(t), names)) as inp:
                        for chunk in out:
                            inp.write(chunk)
                    dst.execute(sql.SQL("alter table public.{} enable trigger user").format(sql.Identifier(t)))
            print("4/4 검증")
            bad = []
            for t in TABLES:
                cols = columns(src, t)
                a, b = digest(src, t, cols), digest(dst, t, cols)
                print(f"  {t:16} {a[0]:5}행  {'같음' if a == b else '다름'}")
                if a != b:
                    bad.append(t)
            moved = dst.execute("select count(*) from public.projects where user_id = %s", (new_owner,)).fetchone()[0]
            print(f"  새 소유자의 프로젝트 {moved}개 (옛 소유자 {old_owner[:8]} → 새 {new_owner[:8]})")
            if bad:
                raise SystemExit(f"내용이 다른 표: {bad}. .env.local 은 바꾸지 않았습니다")
    if switch:
        f = ROOT / ".env.local"
        backup = ROOT / ".env.local.eu-west-1"
        if not backup.exists():
            shutil.copy2(f, backup)
        lines, seen = [], set()
        for line in f.read_text(encoding="utf-8").splitlines():
            k = line.split("=", 1)[0].strip() if "=" in line else ""
            if k in NEED:
                lines.append(f"{k}={new[k]}"); seen.add(k)
            else:
                lines.append(line)
        lines += [f"{k}={new[k]}" for k in NEED if k not in seen]
        f.write_text("\n".join(lines) + "\n", encoding="utf-8")
        print(f".env.local 을 새 프로젝트로 바꿨습니다(옛 값: {backup.name}). MASSLAB 을 다시 띄우면 새 프로젝트를 쓴다")
    else:
        print("복사·검증 끝. .env.local 은 그대로입니다(--switch 로 바꿈)")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if len(sys.argv) < 2:
        print(__doc__)
        sys.exit(2)
    main(sys.argv[1], "--switch" in sys.argv)
