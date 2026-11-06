"""supabase/migrations/*.sql 을 순서대로 한 번씩 적용한다."""
import sys

from db import ROOT, connect


def main(e: dict | None = None):
    files = sorted((ROOT / "supabase" / "migrations").glob("*.sql"))
    with connect(e) as c:
        c.execute("create table if not exists public.schema_migrations (name text primary key, applied_at timestamptz not null default now())")
        c.execute("alter table public.schema_migrations enable row level security")  # API 로는 안 보이게
        done = {r[0] for r in c.execute("select name from public.schema_migrations")}
        for f in files:
            if f.name in done:
                continue
            with c.transaction():
                c.execute(f.read_text(encoding="utf-8"))
                c.execute("insert into public.schema_migrations (name) values (%s)", (f.name,))
            print("적용:", f.name)
    print("완료")


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
