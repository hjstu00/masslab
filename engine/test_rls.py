"""실제 Supabase 에 대한 통합 검사: 접근 규칙(RLS)과 run 큐 → 워커 → 결과 흐름.

테스트용 사용자 2명을 만들고 끝나면 지운다(프로젝트도 함께 삭제됨).
    python test_rls.py
"""
import json
import sys
import urllib.error
import urllib.request
import uuid

from db import env
import worker

E = env()
URL = E["NEXT_PUBLIC_SUPABASE_URL"].rstrip("/")
PUB, SECRET = E["NEXT_PUBLIC_SUPABASE_ANON_KEY"], E["SUPABASE_SERVICE_ROLE_KEY"]


def call(method, path, body=None, token=None, key=PUB, prefer=None):
    # 사용자 토큰이 없으면 키 자체를 Bearer 로(새 프로젝트의 auth admin 은 Bearer 가 없으면 401)
    h = {"apikey": key, "content-type": "application/json", "authorization": f"Bearer {token or key}"}
    if prefer:
        h["prefer"] = prefer
    req = urllib.request.Request(URL + path, method=method, headers=h, data=json.dumps(body).encode() if body is not None else None)
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            raw = r.read()
            return r.status, (json.loads(raw) if raw else None)
    except urllib.error.HTTPError as ex:
        return ex.code, json.loads(ex.read() or b"null")


def make_user():
    email, pw = f"rls-{uuid.uuid4().hex[:8]}@example.com", uuid.uuid4().hex
    st, u = call("POST", "/auth/v1/admin/users", {"email": email, "password": pw, "email_confirm": True}, key=SECRET)
    assert st == 200, (st, u)
    st, t = call("POST", "/auth/v1/token?grant_type=password", {"email": email, "password": pw})
    assert st == 200, (st, t)
    return u["id"], t["access_token"]


SQUARE = [[1000000, 1950000], [1000120, 1950000], [1000120, 1950090], [1000000, 1950090]]
SETTINGS = {"bcr": 60, "far": 250, "minFloors": 5, "maxFloors": 20, "floorHeight": 2.8, "setback": 3,
            "spacingRatio": 0.8, "sideGap": 8, "northSunlight": True, "buildingKind": "auto",
            "shapes": [{"shape": "slab_I", "unitsPerFloor": 4}, {"shape": "tower_Y", "unitsPerFloor": 6}], "unitMix": [{"area": 84, "ratio": 100}]}


def main():
    ids = []
    try:
        a_id, a = make_user(); ids.append(a_id)
        b_id, b = make_user(); ids.append(b_id)

        st, rows = call("POST", "/rest/v1/projects", {"type": "AI"}, a, prefer="return=representation")
        assert st == 201 and rows[0]["no"] == 1 and rows[0]["user_id"] == a_id, (st, rows)
        pid = rows[0]["id"]
        st, _ = call("POST", "/rest/v1/sites", {"project_id": pid, "pnus": ["test"], "address": "테스트 대지", "zone": "제2종일반주거지역",
                                                "ring": [[127, 37]] * 4, "local": SQUARE, "area_m2": 10800}, a)
        assert st == 201, st
        st, _ = call("POST", "/rest/v1/unit_mixes", {"project_id": pid, "area_m2": 84, "ratio": 100}, a)
        assert st == 201, st

        # 다른 사용자·비로그인은 아무것도 볼 수 없고, 남의 프로젝트에 run 을 넣을 수 없다
        assert call("GET", "/rest/v1/projects?select=id", token=b)[1] == []
        assert call("GET", "/rest/v1/sites?select=id", token=b)[1] == []
        assert call("GET", "/rest/v1/projects?select=id")[1] == []

        # 설정 저장 함수(0015): 남의 프로젝트에는 못 쓰고, 본인 것은 한 번에 바뀌며, 하나라도 틀리면 전부 되돌린다
        kv = {"bcr": 60, "far": 250, "min_floors": 5, "max_floors": 25, "floor_height_m": 2.8, "site_setback_m": 3,
              "building_spacing": 0.8, "side_gap_m": 8, "cost_per_m2_manwon": 260, "north_sunlight": True, "sunlight_south": False, "building_kind": "auto"}
        save = lambda tok, shapes, mix: call("POST", "/rest/v1/rpc/save_settings", {"p_project": pid, "p_settings": kv, "p_shapes": shapes, "p_mix": mix}, tok)
        mixes = lambda: call("GET", f"/rest/v1/unit_mixes?select=area_m2,ratio&project_id=eq.{pid}", key=SECRET, token=None)[1]
        shapes = lambda: sorted(r["shape"] for r in call("GET", f"/rest/v1/building_types?select=shape&project_id=eq.{pid}", key=SECRET, token=None)[1])
        st, _ = save(b, [{"shape": "slab_L", "units_per_floor": 4}], [{"area_m2": 59, "ratio": 100}])
        assert 400 <= st < 500 and mixes() == [{"area_m2": 84, "ratio": 100}], f"남의 프로젝트 설정이 바뀌었다: {st} {mixes()}"
        st, _ = save(None, [], [{"area_m2": 59, "ratio": 100}])
        assert st in (401, 403, 404) or mixes() == [{"area_m2": 84, "ratio": 100}], f"save_settings 가 비로그인에 열려 있다: {st}"
        st, _ = save(a, [{"shape": "slab_I", "units_per_floor": 4}, {"shape": "tower_Y", "units_per_floor": 4}], [{"area_m2": 84, "ratio": 100}])
        assert st in (200, 204) and shapes() == ["slab_I", "tower_Y"], (st, shapes())
        st, _ = save(a, [{"shape": "slab_L", "units_per_floor": 4}, {"shape": "없는 동타입", "units_per_floor": 4}], [{"area_m2": 59, "ratio": 100}])
        assert st >= 400 and shapes() == ["slab_I", "tower_Y"] and mixes() == [{"area_m2": 84, "ratio": 100}], \
            f"중간에 실패했는데 일부만 바뀌었다: {st} {shapes()} {mixes()}"
        # 배치 키트 선택(0018, M2-48): save_settings 가 layout_kit 을 저장하고, 객체가 아니면 거절한다
        lk = {"strategies": [{"id": "da-south", "name": "100% 정남향", "firm": "디에이", "rules": {"fewest": True, "angles": "south"}, "rank": "far"}], "viewEdges": [2]}
        st, _ = call("POST", "/rest/v1/rpc/save_settings", {"p_project": pid, "p_settings": {**kv, "layout_kit": lk},
                                                            "p_shapes": [{"shape": "slab_I", "units_per_floor": 4}], "p_mix": [{"area_m2": 84, "ratio": 100}]}, a)
        kit_row = lambda: call("GET", f"/rest/v1/design_settings?select=layout_kit&project_id=eq.{pid}", key=SECRET, token=None)[1]  # noqa: E731
        assert st in (200, 204) and kit_row() == [{"layout_kit": lk}], (st, kit_row())
        st, _ = call("POST", "/rest/v1/rpc/save_settings", {"p_project": pid, "p_settings": {**kv, "layout_kit": [1, 2]},
                                                            "p_shapes": [{"shape": "slab_I", "units_per_floor": 4}], "p_mix": [{"area_m2": 84, "ratio": 100}]}, a)
        assert st >= 400 and kit_row() == [{"layout_kit": lk}], f"배열 layout_kit 이 저장됐다: {st} {kit_row()}"

        snap ={"local": SQUARE, "zone": "제2종일반주거지역", "settings": SETTINGS}
        st, _ = call("POST", "/rest/v1/runs", {"project_id": pid, "settings_snapshot": snap}, b)
        # 트리거(세대 비율 검사)가 RLS 보다 먼저 막을 수도 있으니 응답 코드 대신 실제로 들어갔는지 관리자 권한으로 본다
        assert 400 <= st < 500 and call("GET", f"/rest/v1/runs?select=id&project_id=eq.{pid}", key=SECRET, token=None)[1] == [], \
            f"남의 프로젝트에 run 이 들어갔다: {st}"
        # 일반 사용자는 워커 함수를 부를 수 없다
        st, _ = call("POST", "/rest/v1/rpc/claim_run", {}, a)
        assert st in (401, 403, 404), f"claim_run 이 사용자에게 열려 있다: {st}"
        st, _ = call("POST", "/rest/v1/rpc/recover_runs", {"p_worker": worker.WORKER}, a)
        assert st in (401, 403, 404), f"recover_runs 가 사용자에게 열려 있다: {st}"

        # 본인 run → 워커 처리 → 결과
        st, _ = call("POST", "/rest/v1/runs", {"project_id": pid, "settings_snapshot": snap}, a)
        assert st == 201, st
        st, _ = call("POST", "/rest/v1/runs", {"project_id": pid, "settings_snapshot": snap}, a)
        assert st == 409, f"중복 run 이 막히지 않았다: {st}"
        while worker.handle_one():  # 다른 대기 작업이 있으면 함께 처리된다
            pass
        st, res = call("GET", f"/rest/v1/runs?select=status,worker,attempts,results(far,bcr,shape,metrics,sun_units)&project_id=eq.{pid}", token=a)
        assert res[0]["status"] == "done" and 1 <= len(res[0]["results"]) <= 10, res
        assert res[0]["worker"] == worker.WORKER and res[0]["attempts"] == 1, "누가 몇 번 받았는지 남아야 한다(0017)"
        assert all(r["far"] <= 250 and r["bcr"] <= 60 and r["metrics"]["parking"] > 0 for r in res[0]["results"])
        # '추천'이면 고르지 않은 동타입도 섞이므로, 고른 두 동타입이 결과에 저장됐는지만 본다
        assert {"slab_I", "tower_Y"} <= {r["shape"] for r in res[0]["results"]}, "동타입·지표가 결과에 저장돼야 한다"
        assert all(r["sun_units"] and "sun_units" not in r["metrics"] for r in res[0]["results"]), "세대별 일조는 따로 저장돼야 한다"
        # 합필 함수: 로그인 사용자만, 떨어진 필지는 거부
        st, merged = call("POST", "/rest/v1/rpc/merge_parcels", {"p_rings": [SQUARE, [[x + 120, y] for x, y in SQUARE]]}, a)
        assert st == 200 and len(merged) == 4, (st, merged)
        st, _ = call("POST", "/rest/v1/rpc/merge_parcels", {"p_rings": [SQUARE, [[x + 500, y] for x, y in SQUARE]]}, a)
        assert st == 400, f"떨어진 필지가 합쳐졌다: {st}"
        st, _ = call("POST", "/rest/v1/rpc/merge_parcels", {"p_rings": [SQUARE, SQUARE]})
        assert st in (401, 403, 404), f"merge_parcels 가 비로그인에 열려 있다: {st}"
        assert call("GET", "/rest/v1/results?select=id", token=b)[1] == []
        # CAD 자료함(M2-28): 남의 파일은 보지도, 고치지도, 남의 이름으로 넣지도 못한다
        st, rows = call("POST", "/rest/v1/cad_files", {"kind": "site", "name": "a 사업영역", "data": {"local": SQUARE}}, a, prefer="return=representation")
        assert st == 201 and rows[0]["user_id"] == a_id, (st, rows)
        fid = rows[0]["id"]
        assert call("GET", "/rest/v1/cad_files?select=id", token=b)[1] == []
        call("PATCH", f"/rest/v1/cad_files?id=eq.{fid}", {"name": "b 가 바꿈"}, b)
        assert call("GET", f"/rest/v1/cad_files?select=name&id=eq.{fid}", token=a)[1] == [{"name": "a 사업영역"}]
        st, _ = call("POST", "/rest/v1/cad_files", {"user_id": a_id, "kind": "site", "name": "남의 이름", "data": {"local": SQUARE}}, b)
        assert 400 <= st < 500, f"남의 user_id 로 자료함에 넣어졌다: {st}"
        st, _ = call("POST", "/rest/v1/cad_files", {"kind": "dwg", "name": "x", "data": {}}, a)
        assert st == 400, f"없는 종류가 들어갔다: {st}"
        st, notes = call("GET", "/rest/v1/notifications?select=kind", token=a)
        assert [n["kind"] for n in notes] == ["run_done"], notes

        # 계산 시작 함수(0016): 남의 프로젝트는 거부, 세대 비율이 틀리면 대지까지 전부 되돌림, 맞으면 대지·설정·상태·run 이 한 번에
        site = {"pnus": ["test"], "address": "바뀐 대지", "zone": "제2종일반주거지역", "ring": [[127, 37]] * 4, "local": SQUARE, "area_m2": 10800,
                "roads": [6, 0, 0, 0], "restricted": [], "open_spaces": [], "neighbors": [], "keywords": [], "ground": [], "terrain": None}
        start = lambda tok, mix: call("POST", "/rest/v1/rpc/start_run", {"p_project": pid, "p_site": site, "p_settings": kv,
                                                                         "p_shapes": [{"shape": "slab_I", "units_per_floor": 4}], "p_mix": mix, "p_snapshot": snap}, tok)
        runs = lambda: len(call("GET", f"/rest/v1/runs?select=id&project_id=eq.{pid}", key=SECRET, token=None)[1])
        addr = lambda: call("GET", f"/rest/v1/sites?select=address&project_id=eq.{pid}", key=SECRET, token=None)[1][0]["address"]
        n0 = runs()
        st, _ = start(b, [{"area_m2": 84, "ratio": 100}])
        assert 400 <= st < 500 and runs() == n0 and addr() == "테스트 대지", f"남의 프로젝트에 계산이 시작됐다: {st}"
        st, _ = start(a, [{"area_m2": 84, "ratio": 50}])
        assert 400 <= st < 500 and runs() == n0 and addr() == "테스트 대지" and mixes() == [{"area_m2": 84, "ratio": 100}], \
            f"세대 비율이 틀렸는데 일부가 저장됐다: {st} {addr()} {mixes()}"
        st, _ = start(a, [{"area_m2": 84, "ratio": 100}])
        assert st in (200, 204) and runs() == n0 + 1 and addr() == "바뀐 대지" and shapes() == ["slab_I"], (st, runs(), addr(), shapes())
        assert call("GET", f"/rest/v1/projects?select=status&id=eq.{pid}", token=a)[1][0]["status"] == "analyzing"
        st, err = start(a, [{"area_m2": 84, "ratio": 100}])
        assert st == 409 and err.get("code") == "23505", f"계산 중에 또 시작됐다: {st} {err}"

        # 되살리기(0017): 받아 놓고 못 끝낸 run 은 그 워커 이름으로만 큐로 돌아가고, 두 번 받고도 못 끝냈으면 실패로 닫힌다.
        # claim_run 은 남의 대기 run 을 집을 수 있어, 관리자 권한으로 '받은 상태'를 직접 만든다
        me = f"rls-{uuid.uuid4().hex[:8]}"
        run = lambda: call("GET", f"/rest/v1/runs?select=id,status,attempts,error&project_id=eq.{pid}&order=created_at.desc&limit=1", key=SECRET, token=None)[1][0]
        took = lambda n: call("PATCH", f"/rest/v1/runs?id=eq.{run()['id']}", {"status": "analyzing", "worker": me, "attempts": n}, key=SECRET)
        recover = lambda w: call("POST", "/rest/v1/rpc/recover_runs", {"p_worker": w}, key=SECRET)
        assert run()["status"] == "queued", run()
        took(1)
        assert recover("다른 워커") == (200, 0) and run()["status"] == "analyzing", "남의 워커 이름으로 되살아났다"
        assert recover(me) == (200, 1) and run()["status"] == "queued", run()
        took(2)
        assert recover(me) == (200, 0) and run()["status"] == "failed" and "멈췄습니다" in run()["error"], run()
        assert call("GET", f"/rest/v1/projects?select=status&id=eq.{pid}", token=a)[1][0]["status"] == "failed"
        print(f"ok: RLS 격리, 중복 실행 방지, 워커 결과 {len(res[0]['results'])}개, 알림, 설정 저장·계산 시작 함수, 못 끝낸 계산 되살리기")
    finally:
        for i in ids:
            call("DELETE", f"/auth/v1/admin/users/{i}", key=SECRET)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    main()
