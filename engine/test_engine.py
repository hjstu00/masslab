"""엔진 자체 검사: 법정 한도, 대지 안 배치, 동 간격, 정북일조 근사, 동타입·세대비율·도로가 지켜지는지."""
import math

import numpy as np
from shapely.geometry import Polygon

from masslab_engine import SHAPES, VIEW_R, footprint, from_app, parking, plan, split_mix, sunlight

MIX = [{"area": 59, "ratio": 50}, {"area": 84, "ratio": 50}]
SETTINGS = dict(bcr=60, far=250, max_floors=25, min_floors=5, floor_height=2.8, setback=3, spacing_ratio=0.8, side_gap=8,
                north_sunlight=True, kind="auto", shapes=[{"shape": "slab_I", "units_per_floor": 4}], mix=MIX)
SITE = [[0, 0], [120, 0], [120, 90], [0, 90]]


def test_limits_and_geometry():
    out = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": SETTINGS})
    assert out["status"] == "done" and 1 <= len(out["results"]) <= 10
    combos = [(r["shape"], r["building_count"], r["floors"]) for r in out["results"]]
    assert len(combos) == len(set(combos)), f"동타입·동수·층수가 같은 안이 중복됨: {combos}"
    assert len({r["shape"] for r in out["results"]}) > 1, "'추천'이면 고르지 않은 동타입도 섞여야 한다"
    only = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": {**SETTINGS, "kind": "apartment"}})
    assert {r["shape"] for r in only["results"]} == {"slab_I"}, "건물종류를 직접 고르면 고른 동타입만 쓴다"
    site = Polygon(SITE)
    inner = site.buffer(-SETTINGS["setback"] + 1e-6, join_style="mitre")
    for r in out["results"]:
        assert r["far"] <= SETTINGS["far"] + 1e-6 and r["bcr"] <= SETTINGS["bcr"] + 1e-6
        assert sum(m["count"] for m in r["metrics"]["mix"]) == r["households"]
        assert r["metrics"]["parking"] >= r["households"] * 0.7
        polys = [Polygon(b["coords"]) for b in r["buildings"]]
        assert all(inner.contains(p) for p in polys), "대지안의 공지 위반"
        # 정북일조 근사: 정사각 대지에서는 북쪽 경계까지 H/2 이상
        assert all(90 - p.bounds[3] >= max(1.5, b["floors"] * 2.8 / 2) - 1e-6 for p, b in zip(polys, r["buildings"])), "정북일조 위반"
        tol = 1e-2  # 출력 좌표를 mm 단위로 반올림하므로
        for i, a in enumerate(polys):
            for b in polys[i + 1:]:
                assert a.distance(b) >= SETTINGS["side_gap"] - tol or a.distance(b) >= 0.8 * r["height"] - tol, "동 간격 위반"


def test_commercial_skips_north_rule_and_tiny_site_needs_check():
    com = plan({"site": SITE, "zone": "일반상업지역", "settings": {**SETTINGS, "bcr": 60, "far": 800, "max_floors": 29, "spacing_ratio": 0}})
    res = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": SETTINGS})
    assert com["results"][0]["far"] > res["results"][0]["far"]
    for r in com["results"]:  # 인동거리 0이어도 동끼리 붙지 않는다
        ps = [Polygon(b["coords"]) for b in r["buildings"]]
        assert all(a.distance(b) >= SETTINGS["side_gap"] - 1e-2 for i, a in enumerate(ps) for b in ps[i + 1:])
    tiny = plan({"site": [[0, 0], [10, 0], [10, 10], [0, 10]], "zone": "제2종일반주거지역", "settings": SETTINGS})
    assert tiny["status"] == "needs_check" and tiny["reason"]


def test_shapes_mix_kinds():
    for sh in SHAPES:  # 6종 모두 한 덩어리 평면이고, 세대수가 늘면 커진다
        a, b = footprint(sh, 84, 4), footprint(sh, 84, 6)
        assert a.is_valid and a.geom_type == "Polygon" and b.area > a.area, sh
    all6 = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": {**SETTINGS, "shapes": [{"shape": s, "units_per_floor": 4} for s in SHAPES]}})
    assert {r["shape"] for r in all6["results"]} == set(SHAPES), "고른 동타입마다 안이 하나 이상 있어야 한다"
    assert split_mix(7, MIX) in ([{"area": 59, "count": 4}, {"area": 84, "count": 3}], [{"area": 59, "count": 3}, {"area": 84, "count": 4}])
    multi = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": {**SETTINGS, "kind": "multi_family", "min_floors": 1,
                                                                           "mix": [{"area": 30, "ratio": 100}], "shapes": [{"shape": "slab_I", "units_per_floor": 2}]}})
    assert multi["results"] and all(r["floors"] <= 4 and r["building_type"] == "multi_family" for r in multi["results"])
    apt = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": {**SETTINGS, "kind": "apartment", "min_floors": 1}})
    assert all(r["floors"] >= 5 for r in apt["results"])


def test_narrow_road_cuts_site_and_north_road_helps():
    narrow = plan({"site": SITE, "roads": [3, 0, 0, 0], "zone": "제2종일반주거지역", "settings": SETTINGS})
    assert narrow["results"][0]["metrics"]["net_site_area_m2"] == 120 * 90 - 120 * 0.5  # 3m 도로 → 0.5m 후퇴
    low = {**SETTINGS, "max_floors": 8, "min_floors": 8, "far": 2000, "bcr": 100, "kind": "apartment"}  # 8층: 도로가 없으면 2줄, 북쪽 20m 도로면 3줄
    no_road = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": low})
    north = plan({"site": SITE, "roads": [0, 0, 20, 0], "zone": "제2종일반주거지역", "settings": low})  # 변 2 = 북쪽
    assert north["results"][0]["building_count"] > no_road["results"][0]["building_count"], "북쪽 도로가 있으면 더 북쪽까지 지을 수 있어야 한다"


def test_restricted_area_and_daylight_rule():
    hole = [[0, 0], [120, 0], [120, 45], [0, 45]]  # 남쪽 절반 배치 금지
    out = plan({"site": SITE, "restricted": [hole], "zone": "제2종일반주거지역", "settings": SETTINGS})
    assert all(not Polygon(b["coords"]).intersects(Polygon(hole).buffer(-1e-6)) for r in out["results"] for b in r["buildings"]), "배치제한영역 침범"
    # 채광사선: 정남향 동은 남·북 경계까지 H/2 이상(주거지역)
    for r in plan({"site": SITE, "zone": "제2종일반주거지역", "settings": {**SETTINGS, "north_sunlight": False}})["results"]:
        if r["angle"] == 0:
            assert all(Polygon(b["coords"]).bounds[1] >= b["floors"] * 2.8 / 2 - 1e-2 for b in r["buildings"]), "채광사선 위반"


def test_sunlight_rule_by_law():
    # 정북일조: 높이 10m 이하 1.5m, 초과 H/2 (시행령 제86조 제1항). 채광사선이 겹치지 않게 오피스텔(채광사선 없음)로 본다. 대지 북쪽 경계 y = 90
    gaps = lambda out: [(90 - Polygon(b["coords"]).bounds[3], Polygon(b["coords"]).bounds[1]) for r in out["results"] for b in r["buildings"]]
    run = lambda fl, south=False: gaps(plan({"site": SITE, "zone": "제2종일반주거지역", "settings": {
        **SETTINGS, "kind": "officetel", "min_floors": fl, "max_floors": fl, "setback": 0, "far": 2000, "bcr": 100, "sunlight_south": south}}))
    low = run(3)  # 8.4m: 예전 엔진은 4.2m 를 띄웠다
    assert low and min(n for n, _ in low) >= 1.5 - 1e-6 and min(n for n, _ in low) < 4.2, low[:3]
    hi = run(15)  # 42m: 북쪽 21m
    assert hi and min(n for n, _ in hi) >= 21 - 1e-6 and min(s for _, s in hi) < 21
    # 정남 기준(정비구역 등, 건축법 제61조 제3항): 남쪽 경계에서 21m, 북쪽은 풀린다
    sth = run(15, True)
    assert sth and min(s for _, s in sth) >= 21 - 1e-6 and min(n for n, _ in sth) < 21, sth[:3]


def test_per_building_floors_follow_north_rule():
    slant = [[0, 0], [160, 0], [160, 50], [0, 110]]  # 북쪽 경계가 기울어 서쪽이 깊다
    out = plan({"site": slant, "zone": "제2종일반주거지역", "settings": {**SETTINGS, "far": 2000, "bcr": 100}})
    varied = [r for r in out["results"] if len({b["floors"] for b in r["buildings"]}) > 1]
    assert varied, "깊은 쪽 동이 더 높게 올라간 안이 있어야 한다"
    north = lambda x: 110 - 60 * x / 160  # 북쪽 경계의 y
    for r in out["results"]:
        assert r["floors"] == max(b["floors"] for b in r["buildings"]) and r["metrics"]["min_floors"] == min(b["floors"] for b in r["buildings"])
        assert r["households"] == sum(b["floors"] for b in r["buildings"]) * 4
        for b in r["buildings"]:  # 동마다 자기 높이로 정북일조
            assert all(north(x) - y >= b["floors"] * 2.8 / 2 - 1e-2 for x, y in b["coords"])


# 일조·조망 기준 구현: 세대마다 벽 전체와 교차를 구하던 M2-12 까지의 sunlight 그대로. 빠른 구현과 결과가 같아야 한다.
def sunlight_ref(buildings: list, upf: int, floor_height: float, lat: float, neighbors: list = ()) -> dict:
    """동지 일조(진태양시 08~16시, 10분 간격). 세대마다 동의 가장 남쪽을 향한 벽에 창 하나를 두고,
    다른 동과 주변 기존 건물(neighbors: [{coords, height}])에 가리는지 본다. 지형과 자기 동이 만드는 그림자는 보지 않는다(L·T·Y형은 근사).
    조망: 창에서 바깥 법선 ±60° 를 10° 간격 13방향으로 수평으로 보아, 100m 안에 창보다 높은 건물이 가로막지 않은 방향의 비율(0~100).
    반환: 평균 일조시간(08~16시 합계), 09~15시 연속 2시간 미만 세대 비율(%), 평균 조망 점수,
          세대별 [동, 층, 호, 합계 시간, 최장 연속 시간, 조망 점수]."""
    pts, z, own, nrm = [], [], [], []
    ea, eb, eh, eid = [], [], [], []
    for j, nb in enumerate(neighbors):  # 주변 건물: 장애물만. id 는 음수라 어느 세대의 '자기 동'과도 같지 않다
        ring = nb["coords"]
        for k, a in enumerate(ring):
            ea.append(a), eb.append(ring[(k + 1) % len(ring)]), eh.append(nb["height"]), eid.append(-1 - j)
    units = []
    for i, b in enumerate(buildings):
        ring = b["coords"]
        poly = Polygon(ring)
        ccw = poly.exterior.is_ccw
        best = None
        for j, a in enumerate(ring):
            c = ring[(j + 1) % len(ring)]
            dx, dy = c[0] - a[0], c[1] - a[1]
            ln = math.hypot(dx, dy)
            ea.append(a), eb.append(c), eh.append(b["floors"] * floor_height), eid.append(i)
            if ln < 3:
                continue
            nx, ny = (dy / ln, -dx / ln) if ccw else (-dy / ln, dx / ln)  # 바깥쪽 법선
            if best is None or ny < best[3]:
                best = (a, (dx, dy), nx, ny)
        a, (dx, dy), nx, ny = best
        for k in range(upf):
            f = (k + 0.5) / upf
            for fl in range(b["floors"]):
                pts.append((a[0] + dx * f + nx * 0.1, a[1] + dy * f + ny * 0.1)), z.append((fl + 0.5) * floor_height)
                own.append(i), nrm.append((nx, ny)), units.append((i + 1, fl + 1, k + 1))
    P, Z, OWN, NRM = np.array(pts), np.array(z), np.array(own), np.array(nrm)
    A, B, H, ID = np.array(ea), np.array(eb), np.array(eh), np.array(eid)
    E = B - A
    phi, dec = math.radians(lat), math.radians(-23.44)
    times = np.arange(8 + 1 / 12, 16, 1 / 6)  # 10분 구간의 가운데
    lit = np.zeros((len(times), len(P)), bool)
    for ti, t in enumerate(times):
        h = math.radians(15 * (t - 12))
        e_, n_ = -math.cos(dec) * math.sin(h), math.cos(phi) * math.sin(dec) - math.sin(phi) * math.cos(dec) * math.cos(h)
        u_ = math.sin(phi) * math.sin(dec) + math.cos(phi) * math.cos(dec) * math.cos(h)
        hz = math.hypot(e_, n_)
        if u_ <= 0:
            continue
        d, tan_e = np.array([e_, n_]) / hz, u_ / hz
        faces = NRM @ d > 0
        den = d[0] * E[:, 1] - d[1] * E[:, 0]
        ok = np.abs(den) > 1e-12
        AP = A[None] - P[:, None]  # (N, E, 2)
        with np.errstate(divide="ignore", invalid="ignore"):
            sd = (AP[..., 0] * E[:, 1] - AP[..., 1] * E[:, 0]) / den
            u = (AP[..., 0] * d[1] - AP[..., 1] * d[0]) / den
        hit = ok & (sd > 0) & (u >= 0) & (u <= 1) & (OWN[:, None] != ID[None]) & (Z[:, None] + sd * tan_e < H[None])
        lit[ti] = faces & ~hit.any(1)
    hours = lit.sum(0) / 6
    view = np.zeros(len(P))
    base = np.arctan2(NRM[:, 1], NRM[:, 0])
    for deg in range(-60, 61, 10):
        a = base + math.radians(deg)
        dx, dy = np.cos(a)[:, None], np.sin(a)[:, None]  # 세대마다 방향이 다르다(N, 1)
        den = dx * E[None, :, 1] - dy * E[None, :, 0]
        AP = A[None] - P[:, None]
        with np.errstate(divide="ignore", invalid="ignore"):
            sd = (AP[..., 0] * E[None, :, 1] - AP[..., 1] * E[None, :, 0]) / den
            u = (AP[..., 0] * dy - AP[..., 1] * dx) / den
        hit = (np.abs(den) > 1e-12) & (sd > 0) & (sd < VIEW_R) & (u >= 0) & (u <= 1) & (OWN[:, None] != ID[None]) & (H[None] > Z[:, None])
        view += ~hit.any(1)
    view = view / 13 * 100
    win = lit[(times > 9) & (times < 15)]  # 09~15시
    run = best_run = np.zeros(len(P), int)
    for row in win:
        run = np.where(row, run + 1, 0)
        best_run = np.maximum(best_run, run)
    return {"sun_avg_h": round(float(hours.mean()), 2), "sun_lt2_pct": round(float((best_run < 12).mean() * 100), 1),
            "view_avg": round(float(view.mean()), 1),
            "sun_units": [[*u, round(float(h), 2), round(float(r) / 6, 2), round(float(v), 1)] for u, h, r, v in zip(units, hours, best_run, view)]}


def test_sunlight():
    slab = lambda y, f: {"coords": [[0, y], [40, y], [40, y + 11], [0, y + 11]], "floors": f}
    alone = sunlight([slab(0, 10)], 4, 2.8, 37.5)
    assert 7.5 <= alone["sun_avg_h"] <= 8 and alone["sun_lt2_pct"] == 0, alone  # 남향 단독 동: 08~16시 거의 내내
    # 바로 앞(남쪽 5m)에 30층 동이 있으면 뒤 동 아래층은 가린다
    shaded = sunlight([slab(0, 30), slab(16, 10)], 4, 2.8, 37.5)
    assert shaded["sun_avg_h"] < alone["sun_avg_h"] and shaded["sun_lt2_pct"] > 0, shaded
    # 단지 밖 기존 건물(남쪽 5m, 높이 84m)도 같은 그림자를 만든다
    nb = sunlight([slab(16, 10)], 4, 2.8, 37.5, [{"coords": slab(0, 30)["coords"], "height": 84}])
    assert abs(nb["sun_avg_h"] - sunlight([slab(16, 10)], 4, 2.8, 37.5)["sun_avg_h"]) > 1, nb["sun_avg_h"]
    assert len(alone["sun_units"]) == 40 and alone["sun_units"][0][:3] == [1, 1, 1]  # 4세대 × 10층
    assert alone["view_avg"] == 100 and shaded["view_avg"] < 100, (alone["view_avg"], shaded["view_avg"])  # 앞 동이 시야를 가린다
    assert sunlight([slab(16, 10)], 4, 2.8, 37.5, [{"coords": slab(-200, 30)["coords"], "height": 84}])["view_avg"] == 100  # 100m 밖은 안 가린다
    for r in plan({"site": SITE, "zone": "제2종일반주거지역", "settings": SETTINGS})["results"]:
        assert 0 <= r["metrics"]["sun_avg_h"] <= 8 and 0 <= r["metrics"]["sun_lt2_pct"] <= 100


def test_from_app_rejects_bad_input():
    good = {"local": SITE, "zone": "제2종일반주거지역", "roads": [], "settings": {
        "bcr": 60, "far": 250, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3, "spacingRatio": 0.8, "sideGap": 8,
        "northSunlight": True, "buildingKind": "auto", "shapes": [{"shape": "slab_I", "unitsPerFloor": 4}],
        "unitMix": [{"area": 59, "ratio": 50}, {"area": 84, "ratio": 50}]}}
    assert from_app(good)["settings"]["max_floors"] == 25
    st = good["settings"]
    # 공사비 단가: 없으면 260만원/㎡, 넣으면 그 값으로 계산한다(천원 = 연면적 × 만원 × 10)
    assert from_app(good)["settings"]["cost_per_m2"] == 260
    for unit in (260, 400):
        r = plan(from_app({**good, "settings": {**st, "costPerM2": unit}}))["results"][0]
        assert r["metrics"]["cost_per_m2"] == unit and abs(r["metrics"]["cost_kkrw"] - r["gfa_m2"] * unit * 10) <= unit * 0.1, r["metrics"]  # gfa_m2 는 소수 둘째 자리 반올림
    for bad in ({**good, "local": [[0, 0], [1, 1]]},
                {**good, "roads": [1, 2]},
                {**good, "restricted": [[[0, 0], [1, 1]]]},
                {**good, "neighbors": [{"coords": SITE, "height": -1}]},
                {**good, "settings": {**st, "far": 99999}},
                {**good, "settings": {**st, "minFloors": 30}},
                {**good, "settings": {**st, "bcr": True}},
                {**good, "settings": {**st, "costPerM2": 10}},
                {**good, "settings": {**st, "buildingKind": "villa"}},
                {**good, "settings": {**st, "shapes": []}},
                {**good, "settings": {**st, "shapes": [{"shape": "dome", "unitsPerFloor": 4}]}},
                {**good, "settings": {**st, "unitMix": [{"area": 59, "ratio": 60}]}}):
        try:
            from_app(bad)
        except ValueError:
            continue
        raise AssertionError(f"통과하면 안 되는 입력: {bad}")


def _side_walls(p, ang, depth=11.0):
    """검사용(엔진과 따로 구현): 장축 앞뒤가 아닌, 동 깊이보다 긴 벽 = 옆 창 벽. [(벽 선, 바깥 법선)]"""
    from shapely.geometry import LineString
    r = math.radians(ang)
    px, py = -math.sin(r), math.cos(r)
    ring = list(p.exterior.coords)[:-1]
    out = []
    for k, a in enumerate(ring):
        c = ring[(k + 1) % len(ring)]
        dx, dy = c[0] - a[0], c[1] - a[1]
        ln = math.hypot(dx, dy)
        n = (dy / ln, -dx / ln) if p.exterior.is_ccw else (-dy / ln, dx / ln)
        if ln > depth + 0.1 and abs(n[0] * px + n[1] * py) <= 0.95:
            out.append((LineString([a, c]), n))
    return out


def _assert_side_windows(r, ratio, site, fh=2.8):
    """검사용: 옆 창 벽 앞 동까지 ≥ 계수 × 높은 동 높이, 경계까지 ≥ H/2(채광사선, 도로 없는 대지)."""
    polys = [Polygon(b["coords"]) for b in r["buildings"]]
    hs = [b["floors"] * fh for b in r["buildings"]]
    angs = [r["angle"]] * len(polys) if r.get("angle") is not None else [None] * len(polys)
    for i, p in enumerate(polys):
        for wall, (nx, ny) in _side_walls(p, angs[i] if angs[i] is not None else 0):
            a, c = wall.coords
            # 벽 끝을 5cm 씩 줄인다(엔진은 1cm): 결과 좌표의 mm 반올림으로 생기는, 한 줄에 놓인 변의 얇은 조각을 빼려고
            ln = math.dist(a, c)
            ux, uy = (c[0] - a[0]) / ln * 0.05, (c[1] - a[1]) / ln * 0.05
            a, c = (a[0] + ux, a[1] + uy), (c[0] - ux, c[1] - uy)
            strip = Polygon([a, c, (c[0] + nx * 500, c[1] + ny * 500), (a[0] + nx * 500, a[1] + ny * 500)])
            for j, q in enumerate(polys):
                part = strip.intersection(q)
                if j != i and part.area >= 0.05:  # 엔진(0.01㎡)보다 크게: 결과 좌표의 mm 반올림에 흔들리지 않게
                    need = ratio * max(hs[i], hs[j])
                    assert wall.distance(part) >= need - 1e-2, (r["idx"], r["metrics"].get("strategy"), i + 1, j + 1, wall.distance(part), need)
            edge = strip.difference(site)
            assert edge.is_empty or wall.distance(edge) >= hs[i] / 2 - 1e-2, ("채광", r["idx"], i + 1, wall.distance(edge), hs[i] / 2)


def test_side_windows_keep_spacing_and_daylight():
    """M2-47: L·T·Y 처럼 옆으로 창이 나는 동은 그 방향에도 인동간격(계수 × 높은 동 높이)과 채광사선(경계까지 H/2)을 지킨다
    (건축법 시행령 제86조 제3항 제1호·제2호 가목). 2026-11-14 측정에서 L형 9.0m < 25.2m 등 미달이 나왔던 경우."""
    site_ring = [[0, 0], [220, 0], [220, 160], [0, 160]]
    site = Polygon(site_ring)
    for ratio in (0.5, 0.8):
        for shape, upf in (("slab_L", 4), ("tower_T", 6), ("tower_Y", 6)):
            st = {**SETTINGS, "spacing_ratio": ratio, "kind": "apartment", "shapes": [{"shape": shape, "units_per_floor": upf}]}
            out = plan({"site": site_ring, "zone": "제3종일반주거지역", "settings": st})
            assert out["status"] == "done" and out["results"], (shape, ratio, out.get("reason"))
            for r in out["results"]:
                _assert_side_windows(r, ratio, site)
    # 일자형은 옆 창 벽이 없어 예전과 같다
    assert not _side_walls(footprint("slab_I", 71.5, 4), 0)
    # 사용자 배치안 평가: L형 두 동을 옆으로 9m 붙이면 경고
    L = footprint("slab_L", 71.5, 4)
    w = L.bounds[2] - L.bounds[0]
    lay = [{"coords": [[x + 90, y + 30] for x, y in L.exterior.coords[:-1]], "floors": 18},
           {"coords": [[x + 90 - w - 9, y + 30] for x, y in L.exterior.coords[:-1]], "floors": 18}]
    ev = plan({"site": site_ring, "zone": "제3종일반주거지역", "settings": {**SETTINGS, "spacing_ratio": 0.5}, "layout": lay})
    # 가로·세로가 비슷한 ㄱ자는 장축을 세로로 볼 수 있어, 같은 미달이 '인동거리'(앞뒤) 또는 '옆으로 난 창' 경고로 나온다
    checks = ev["results"][0]["metrics"]["checks"]
    assert all(any(c.startswith(f"{i}동") and ("인동" in c or "옆으로 난 창" in c) for c in checks) for i in (1, 2)), checks


# 배치 키트 시험용 전략: 앱 폴더의 최신 키트(app/layoutkit/layoutkit_20261115.json, 2판 M2-49)와 같은 규칙.
# KIT1 은 1판(M2-48) 7개, KIT2 는 2판에서 더한 9개
KIT1 = ["haeahn-min-view", "anu-min-park", "heerim-front-row", "da-south", "junglim-wide", "seoul-skyline", "haeahn-axis"]
KIT = {
    "haeahn-min-view": {"name": "최소 주동 + 조망 1열", "firm": "해안", "rules": {"fewest": True, "viewFirst": True, "angles": "south15"}, "rank": "view"},
    "anu-min-park": {"name": "최소 주동 + 중앙공원", "firm": "ANU", "rules": {"fewest": True, "openCenter": 0.2, "bcrCap": 20, "angles": "south15"}, "rank": "open"},
    "heerim-front-row": {"name": "전면 1열 조망", "firm": "희림", "rules": {"viewFirst": True, "angles": "view"}, "rank": "view"},
    "da-south": {"name": "100% 정남향", "firm": "디에이", "rules": {"fewest": True, "angles": "south"}, "rank": "far"},
    "junglim-wide": {"name": "동 수 줄이고 동 간 거리 넓힘", "firm": "정림", "rules": {"fewest": True, "spacingScale": 1.3}, "rank": "count"},
    "seoul-skyline": {"name": "경계부 저층 → 중앙 고층", "firm": "서울 신속통합기획", "rules": {"edgeLow": {"from": "view", "steps": [[30, 0.4], [80, 0.75]]}}, "rank": "far"},
    "haeahn-axis": {"name": "통경축 30m + 열린 단지", "firm": "해안", "rules": {"axis": {"width": 30, "dir": "view"}, "edgeLow": {"from": "all", "steps": [[20, 0.6]]}}, "rank": "far"},
    "heerim-south-cross": {"name": "남향(남동·남서) + 십자 통경축", "firm": "희림",
                           "rules": {"angles": "south30", "axis": [{"width": 40, "dir": "ns"}, {"width": 30, "dir": "ew"}]}, "rank": "far"},
    "da-axis-plaza": {"name": "광폭 통경축 + 대형 중앙광장", "firm": "디에이",
                      "rules": {"angles": "south", "axis": [{"width": 52, "dir": "view"}], "openCenter": 0.3}, "rank": "far"},
    "kunwon-park-view": {"name": "중앙 공원 비우고 조망 1열", "firm": "건원",
                         "rules": {"fewest": True, "viewFirst": True, "angles": "south15", "openCenter": 0.25}, "rank": "view"},
    "kunwon-wind-axis": {"name": "녹지 쪽 바람길 100m + 100% 남향", "firm": "건원", "rules": {"angles": "south", "axis": [{"width": 100, "dir": "view"}]}, "rank": "far"},
    "nowdongin-ring-park": {"name": "주동 줄이고 원형 중앙광장", "firm": "나우동인", "rules": {"fewest": True, "angles": "south", "openCenter": 0.2}, "rank": "open"},
    "nowdongin-south-river": {"name": "100% 남향 + 하천 쪽 중저층", "firm": "나우동인",
                              "rules": {"angles": "south", "edgeLow": {"from": "view", "steps": [[50, 0.5]]}}, "rank": "far"},
    "junglim-south-axes": {"name": "남향 + 통경축 두 개 + 가장자리 중층", "firm": "정림",
                           "rules": {"angles": "south", "axis": [{"width": 13, "dir": "short", "at": -0.17}, {"width": 10, "dir": "short", "at": 0.17}],
                                     "edgeLow": {"from": "all", "steps": [[30, 0.6], [80, 0.78]]}}, "rank": "far"},
    "junglim-big-yard": {"name": "최소 동 + 직사각 대형 마당", "firm": "정림",
                         "rules": {"fewest": True, "angles": "south", "openCenter": {"area": 0.26, "ratio": 2.9}}, "rank": "open"},
    "seoul-axis-low": {"name": "통경축 30m + 축 옆 중저층", "firm": "서울 신속통합기획",
                       "rules": {"axis": [{"width": 30, "dir": "view"}], "edgeLow": {"from": "axis", "steps": [[20, 0.4], [50, 0.7]]}}, "rank": "far"},
}
KIT2 = [k for k in KIT if k not in KIT1]
BIG =[[0, 0], [220, 0], [220, 160], [0, 160]]  # 변 0 남, 1 동, 2 북, 3 서


def _kit(ids, view_edges=(2,)):
    return {"strategies": [{"id": i, **KIT[i]} for i in ids], "view_edges": list(view_edges)}


def _strat(out, sid):
    return [r for r in out["results"] if (r["metrics"].get("strategy") or {}).get("id") == sid]


def test_layout_strategies():
    """M2-48 배치 키트: 전략 규칙대로 배치하고, 전략 결과도 법규를 지키며, 전략이 없으면 결과가 그대로다."""
    from shapely import maximum_inscribed_circle
    from shapely.geometry import LineString, Point
    site = Polygon(BIG)
    st = {**SETTINGS, "spacing_ratio": 0.5, "bcr": 50, "far": 250}
    req = {"site": BIG, "zone": "제3종일반주거지역", "settings": st}
    base_out = plan(req)
    # 전략 없음(빈 키트)은 키트를 안 준 것과 같다
    assert plan({**req, "settings": {**st, "layout_kit": {"strategies": [], "view_edges": []}}}) == base_out
    out = plan({**req, "settings": {**st, "layout_kit": _kit(KIT1)}})
    assert out["status"] == "done" and len(out["results"]) <= 10
    # 전략 규칙이 걸리지 않아 기본 안과 똑같아진 안은 한 번만 나온다(전략 이름이 붙은 쪽을 남김)
    import json as _json
    layouts = [_json.dumps(r["buildings"]) for r in out["results"]]
    assert len(layouts) == len(set(layouts)), "같은 배치가 두 번 나왔다"
    two = plan({**req, "settings": {**st, "layout_kit": _kit(["haeahn-min-view", "seoul-skyline"])}})
    layouts = [_json.dumps(r["buildings"]) for r in two["results"]]
    assert len(layouts) == len(set(layouts)), "같은 배치가 두 번 나왔다(전략 2개)"
    assert all("view_target_pct" in r["metrics"] for r in out["results"]), "조망 변이 있으면 모든 결과에 조망 세대 비율"
    north = LineString([(220, 160), (0, 160)])
    best = max(base_out["results"], key=lambda r: r["far"])
    mean_d = lambda r: sum(Polygon(b["coords"]).distance(north) for b in r["buildings"]) / len(r["buildings"])  # noqa: E731
    for sid in KIT1:
        rs = _strat(out, sid)
        assert 1 <= len(rs) <= 2, (sid, len(rs))
        for r in rs:
            assert r["metrics"]["strategy"]["name"] == KIT[sid]["name"] and r["metrics"]["strategy"]["firm"] == KIT[sid]["firm"]
            ratio = 0.5 * KIT[sid]["rules"].get("spacingScale", 1)
            _assert_side_windows(r, ratio, site)
            for b in r["buildings"]:  # 정북일조: 북쪽 경계까지 10m 이하 1.5m, 초과 H/2
                h = b["floors"] * 2.8
                assert 160 - Polygon(b["coords"]).bounds[3] >= (1.5 if h <= 10 else h / 2) - 1e-6, (sid, b["floors"])
    # 조망 1열: 첫 줄을 조망 변(북) 쪽부터 놓아, 가장 가까운 동이 정북일조 한계(H/2)에 붙는다(줄을 남쪽부터 쌓으면 15m 쯤 남았다)
    for r in _strat(out, "haeahn-min-view"):
        near = min(r["buildings"], key=lambda b: Polygon(b["coords"]).distance(north))
        assert Polygon(near["coords"]).distance(north) <= near["floors"] * 2.8 / 2 + 3, (r["angle"], Polygon(near["coords"]).distance(north))
    assert min(mean_d(r) for r in _strat(out, "haeahn-min-view")) <= mean_d(best) + 1e-6
    # 중앙공원: 내접원 중심의 원(대지 × 0.2) 안에 동이 없고 건폐율 20% 이하
    base_area = site.buffer(-st["setback"], join_style="mitre")
    c = Point(maximum_inscribed_circle(base_area).coords[0])
    park = c.buffer(math.sqrt(0.2 * site.area / math.pi))
    for r in _strat(out, "anu-min-park"):
        assert r["bcr"] <= 20 + 1e-6 and not any(Polygon(b["coords"]).intersection(park).area > 0.01 for b in r["buildings"])
    # 통경축(조망 변에 직각 = 남북, 폭 30m, 대지 중심)
    axis = LineString([(site.centroid.x, -1000), (site.centroid.x, 1000)]).buffer(15, cap_style="flat")
    for r in _strat(out, "haeahn-axis"):
        assert not any(Polygon(b["coords"]).intersection(axis).area > 0.01 for b in r["buildings"])
    # 경계부 저층: 조망 변 30m 안 ≤ 0.4 × 25 = 10층, 80m 안 ≤ 18층
    for r in _strat(out, "seoul-skyline"):
        for b in r["buildings"]:
            d = Polygon(b["coords"]).distance(north)
            assert b["floors"] <= (10 if d < 30 else 18 if d < 80 else 25), (d, b["floors"])
    # 동수 줄이기: 기본 최고 용적률 안보다 동이 많지 않다
    assert min(r["building_count"] for r in _strat(out, "junglim-wide")) <= best["building_count"]
    # 조망 변 없이 조망 전략: 대체값으로 계산하고 메모를 남긴다
    nov = plan({**req, "settings": {**st, "layout_kit": _kit(["heerim-front-row"], ())}})
    rs = _strat(nov, "heerim-front-row")
    assert rs and any("조망 변" in n for n in rs[0]["metrics"]["strategy_notes"])
    # 범위 밖 변 번호는 버린다
    assert plan({**req, "settings": {**st, "layout_kit": _kit(["haeahn-min-view"], (99,))}})["status"] == "done"
    # 작은 대지: 마당 때문에 전략 안이 없어도 기본 결과는 나온다
    small = plan({"site": [[0, 0], [40, 0], [40, 30], [0, 30]], "zone": "제3종일반주거지역",
                  "settings": {**st, "min_floors": 1, "layout_kit": _kit(["anu-min-park"])}})
    assert small["status"] == "done" and small["results"]
    # 경사대지 + 나의 동평면과 함께
    custom = {"shape": "custom", "coords": [[-15, -6], [15, -6], [15, 6], [-15, 6]], "units_per_floor": 4, "name": "시험 동평면"}
    tr = plan({**req, "terrain": {"levels": [0, 0, 6, 6], "adj": None}, "settings": {**st, "custom": [custom], "layout_kit": _kit(["da-south"])}})
    rs = _strat(tr, "da-south")
    assert rs and all("ground" in b for b in rs[0]["buildings"])
    # 앱 폴더의 최신 키트 파일이 엔진 규칙 검사를 통과하고, 이 시험의 전략과 같다(키트를 고치면 시험도 같이)
    import glob
    import json
    import os
    from masslab_engine import layout_rules
    files = sorted(glob.glob(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "layoutkit", "layoutkit_*.json")))
    if files:  # 런타임 폴더 등 키트가 없는 곳에서는 건너뛴다
        kit = json.load(open(files[-1], encoding="utf-8"))
        assert {x["id"]: (x["name"], x["firm"], layout_rules(x["rules"]), x["rank"]) for x in kit["strategies"]} == \
            {k: (v["name"], v["firm"], layout_rules(v["rules"]), v["rank"]) for k, v in KIT.items()}
    # from_app 이 잘못된 키트를 거절한다
    snap = {"local": BIG, "zone": "제3종일반주거지역", "settings": {
        "bcr": 50, "far": 250, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3, "spacingRatio": 0.5, "sideGap": 8,
        "northSunlight": True, "buildingKind": "auto", "shapes": [{"shape": "slab_I", "unitsPerFloor": 4}], "unitMix": [{"area": 59, "ratio": 100}]}}
    ok = {"strategies": [{"id": "x", "name": "n", "firm": "f", "rules": {"openCenter": 0.2}, "rank": "far"}], "viewEdges": [2]}
    assert from_app({**snap, "settings": {**snap["settings"], "layoutKit": ok}})["settings"]["layout_kit"]["view_edges"] == [2]
    for bad in ({**ok, "strategies": [{**ok["strategies"][0], "rules": {"teleport": True}}]},
                {**ok, "strategies": [{**ok["strategies"][0], "rules": {"openCenter": 0.9}}]},
                {**ok, "strategies": [{**ok["strategies"][0], "rank": "best"}]}):
        try:
            from_app({**snap, "settings": {**snap["settings"], "layoutKit": bad}})
        except ValueError:
            continue
        raise AssertionError(bad)


def test_layout_kit_v2():
    """M2-49 배치 키트 2판: 통경축 여러 개·위치·짧은 방향·100m, 남동·남서(±30°), 직사각 마당, 통경축 옆 낮추기."""
    import json as _json
    from shapely import maximum_inscribed_circle
    from shapely.affinity import translate
    from shapely.geometry import LineString, Point, box
    from masslab_engine import layout_rules
    site = Polygon(BIG)
    st = {**SETTINGS, "spacing_ratio": 0.5, "bcr": 50, "far": 250}
    req = {"site": BIG, "zone": "제3종일반주거지역", "settings": st}
    out = plan({**req, "settings": {**st, "layout_kit": _kit(KIT2)}})  # 조망 변 = 북(변 2), 조망 방향 (0, 1)
    assert out["status"] == "done" and len(out["results"]) <= 10
    layouts = [_json.dumps(r["buildings"]) for r in out["results"]]
    assert len(layouts) == len(set(layouts)), "같은 배치가 두 번 나왔다"
    cx, cy = site.centroid.x, site.centroid.y

    def strip(x0, y0, ux, uy, w):  # 점 (x0, y0) 을 지나 (ux, uy) 방향인 폭 w 띠
        return LineString([(x0 - ux * 1000, y0 - uy * 1000), (x0 + ux * 1000, y0 + uy * 1000)]).buffer(w / 2, cap_style="flat")

    def clear(r, hole):
        return not any(Polygon(b["coords"]).intersection(hole).area > 0.01 for b in r["buildings"])

    base_area = site.buffer(-st["setback"], join_style="mitre")
    c = Point(maximum_inscribed_circle(base_area).coords[0])
    disc = lambda a: c.buffer(math.sqrt(a * site.area / math.pi))  # noqa: E731
    for sid in KIT2:
        rs = _strat(out, sid)
        assert 1 <= len(rs) <= 2, (sid, len(rs))
        for r in rs:
            assert r["metrics"]["strategy"]["name"] == KIT[sid]["name"] and r["metrics"]["strategy"]["firm"] == KIT[sid]["firm"]
            _assert_side_windows(r, 0.5, site)
            for b in r["buildings"]:  # 정북일조
                h = b["floors"] * 2.8
                assert 160 - Polygon(b["coords"]).bounds[3] >= (1.5 if h <= 10 else h / 2) - 1e-6, (sid, b["floors"])
            if KIT[sid]["rules"].get("angles") == "south":
                assert r["angle"] == 0, (sid, r["angle"])
    # 희림 십자 통경축: 남북 40m·동서 30m 띠 안에 동이 없고, 방향은 0·±15·±30° 중 하나
    for r in _strat(out, "heerim-south-cross"):
        assert r["angle"] in (0, 15, -15, 30, -30) and clear(r, strip(cx, cy, 0, 1, 40)) and clear(r, strip(cx, cy, 1, 0, 30))
    # 디에이: 조망 방향(남북) 52m 축 + 대지 30% 원형 광장
    for r in _strat(out, "da-axis-plaza"):
        assert clear(r, strip(cx, cy, 0, 1, 52)) and clear(r, disc(0.3))
    # 건원: 25% 원형 공원 / 조망 방향 100m 바람길
    for r in _strat(out, "kunwon-park-view"):
        assert clear(r, disc(0.25))
    for r in _strat(out, "kunwon-wind-axis"):
        assert clear(r, strip(cx, cy, 0, 1, 100))
    for r in _strat(out, "nowdongin-ring-park"):
        assert clear(r, disc(0.2))
    # 나우동인 하천 쪽 중저층: 조망 변(북) 50m 안은 0.5 × 25 = 12층까지
    north = LineString([(220, 160), (0, 160)])
    for r in _strat(out, "nowdongin-south-river"):
        assert all(b["floors"] <= 12 for b in r["buildings"] if Polygon(b["coords"]).distance(north) < 50)
    # 정림: 대지 긴 방향 = 동서(220m) → 짧은 방향 축은 남북. at ∓0.17 × 220m 만큼 옮긴 자리(x = 110 ± 37.4)에 13m·10m
    for r in _strat(out, "junglim-south-axes"):
        assert clear(r, strip(cx + 0.17 * 220, cy, 0, 1, 13)) and clear(r, strip(cx - 0.17 * 220, cy, 0, 1, 10))
        for b in r["buildings"]:
            d = Polygon(b["coords"]).distance(site.exterior)
            assert b["floors"] <= (15 if d < 30 else 19 if d < 80 else 25), (d, b["floors"])
    # 정림 직사각 마당: 대지 26%, 가로:세로 2.9:1, 긴 변이 동서
    h = math.sqrt(0.26 * site.area / 2.9)
    yard = translate(box(-2.9 * h / 2, -h / 2, 2.9 * h / 2, h / 2), c.x, c.y)
    for r in _strat(out, "junglim-big-yard"):
        assert clear(r, yard)
    # 서울 축 옆 중저층: 남북 30m 축 띠에서 20m 안 10층, 50m 안 17층까지
    ax = strip(cx, cy, 0, 1, 30).intersection(site)
    for r in _strat(out, "seoul-axis-low"):
        assert clear(r, ax)
        for b in r["buildings"]:
            d = Polygon(b["coords"]).distance(ax)
            assert b["floors"] <= (10 if d < 20 else 17 if d < 50 else 25), (d, b["floors"])
    # 조망 변 없음: 조망 방향 축은 남북으로 대신하고 메모 / 축 없이 축 옆 낮추기면 대지 둘레로 대신하고 메모
    nov = plan({**req, "settings": {**st, "layout_kit": _kit(["seoul-axis-low"], ())}})
    rs = _strat(nov, "seoul-axis-low")
    assert rs and any("통경축을 남북" in n for n in rs[0]["metrics"]["strategy_notes"]) and clear(rs[0], strip(cx, cy, 0, 1, 30))
    lone = {"strategies": [{"id": "x", "name": "n", "firm": "f", "rules": {"edgeLow": {"from": "axis", "steps": [[20, 0.4]]}}, "rank": "far"}],
            "view_edges": []}
    rs = _strat(plan({**req, "settings": {**st, "layout_kit": lone}}), "x")
    assert rs and any("통경축 없음" in n for n in rs[0]["metrics"]["strategy_notes"])
    # 규칙 검사: 1판 객체 축·수 마당은 그대로 받아 목록·{area, ratio} 로, 범위 밖 새 값은 거절
    assert layout_rules({"axis": {"width": 30, "dir": "view"}, "openCenter": 0.2}) == \
        {"axis": [{"width": 30, "dir": "view", "at": 0}], "openCenter": {"area": 0.2, "ratio": None}}
    a = {"width": 20, "dir": "ns"}
    for bad in ({"axis": {"width": 120, "dir": "ns"}}, {"axis": {"width": 20, "dir": "ns", "at": 0.6}}, {"axis": [a] * 5}, {"axis": []},
                {"axis": {"width": 20, "dir": "diag"}}, {"openCenter": {"area": 0.2, "ratio": 5}}, {"openCenter": {"area": 0.2}},
                {"edgeLow": {"from": "road", "steps": [[20, 0.5]]}}, {"angles": "south45"}):
        try:
            layout_rules(bad)
        except ValueError:
            continue
        raise AssertionError(bad)


def test_zone_use_limits():
    """M2-47: 국토계획법 시행령 별표 2~22. '추천'은 1종일반주거·녹지·관리지역에서 4층 이하(다세대)만, 공동주택 불가 지역은 확인필요.
    2026-11-14 검토 때 1종일반주거에서 22층, 자연녹지에서 12층 아파트가 나왔던 경우."""
    for zone in ("제1종일반주거지역", "자연녹지지역", "계획관리지역", "제1종전용주거지역"):
        out = plan({"site": SITE, "zone": zone, "settings": {**SETTINGS, "bcr": 20, "far": 100}})
        assert out["status"] == "done" and out["results"], (zone, out.get("reason"))
        assert all(r["floors"] <= 4 and r["building_type"] == "multi_family" for r in out["results"]), \
            (zone, [(r["building_type"], r["floors"]) for r in out["results"]])
    out = plan({"site": SITE, "zone": "일반공업지역", "settings": SETTINGS})
    assert out["status"] == "needs_check" and "공동주택" in out["reason"], out
    # 건물종류를 직접 고르면 계산한다(지구단위계획 완화 등은 앱 법규 검토가 경고)
    out = plan({"site": SITE, "zone": "제1종일반주거지역", "settings": {**SETTINGS, "kind": "apartment"}})
    assert out["status"] == "done" and max(r["floors"] for r in out["results"]) > 4
    # 제한 없는 지역은 그대로
    out = plan({"site": SITE, "zone": "제3종일반주거지역", "settings": SETTINGS})
    assert max(r["floors"] for r in out["results"]) > 4


def test_parking_rules():
    # 기대값은 규정 제27조·조례 원문 수치로 손계산(84㎡ 100세대 = 전용 8,400㎡, 59㎡ 100세대 = 5,900㎡)
    big, small = [{"area": 84, "count": 100}], [{"area": 59, "count": 100}]
    rule = lambda **k: {"a85": 75, "a_over": 65, "unit": 1, "unit_small": 0.7, "f": 1, "f_small": 1, "label": "", **k}  # noqa: E731
    assert parking("apartment", big, 0) == 112  # 특별시 8400/75
    assert parking("apartment", big, 0, rule(a85=85, a_over=70)) == 100  # 광역시: 8400/85=98.8 < 세대당 1대
    assert parking("apartment", big, 0, rule(a85=85, a_over=70, unit=1.4, unit_small=1.2)) == 140  # 수원 세대당 1.4대
    assert parking("apartment", big, 0, rule(a85=80, a_over=65, unit=1.2, unit_small=1.05)) == 120  # 경산
    assert parking("apartment", small, 0, rule(a85=95, a_over=75, f=1.2, f_small=1.5)) == 105  # 정읍: 0.7 × 1.5 × 100
    assert parking("apartment", [{"area": 120, "count": 10}], 0, rule(a85=85, a_over=70 / 1.2, unit=1.2, unit_small=1)) == 21  # 구리: 1200/70×1.2=20.6
    # 오피스텔: 주차장법 시행령 별표1 제5호 → 공동주택과 같은 규정 제27조 산정(예전 시설면적 150㎡당 1대 = 10대는 업무시설 일반 기준)
    assert parking("officetel", big, 1500) == 112
    assert parking("officetel", [{"area": 30, "count": 720}], 37260) == 504  # 2026-11-14 검토: 30㎡ 720실, 예전 249대
    snap = {"local": SITE, "zone": "제2종일반주거지역", "settings": {
        "bcr": 60, "far": 250, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3, "spacingRatio": 0.8, "sideGap": 8,
        "northSunlight": True, "buildingKind": "apartment", "shapes": [{"shape": "slab_I", "unitsPerFloor": 4}], "unitMix": [{"area": 59, "ratio": 100}]}}
    assert from_app(snap)["settings"]["parking"]["a85"] == 75  # 기준 없는 예전 실행 = 특별시
    p = {"a85": 85, "aOver": 70, "unit": 1.4, "unitSmall": 1.2, "f": 1, "fSmall": 1, "label": "수원"}
    r = plan(from_app({**snap, "parking": p}))["results"][0]
    assert r["metrics"]["parking_rule"] == "수원" and r["metrics"]["parking"] >= r["households"] * 1.2, r["metrics"]
    for bad in ({**p, "a85": 0}, {**p, "f": 5}, "x"):
        try:
            from_app({**snap, "parking": bad})
        except ValueError:
            continue
        raise AssertionError(bad)


def test_sunlight_matches_reference():
    # 빠른 구현(세로 줄마다 한 번)과 기준 구현(세대마다)이 세대별 값까지 같아야 한다
    slab = lambda x, y, f: {"coords": [[x, y], [x + 40, y], [x + 40, y + 11], [x, y + 11]], "floors": f}  # noqa: E731
    nb = [{"coords": [[-30, -40], [70, -40], [70, -25], [-30, -25]], "height": 60}, {"coords": [[90, 0], [110, 0], [110, 30]], "height": 25}]
    cases = [([slab(0, 0, 10)], ()), ([slab(0, 0, 30), slab(10, 16, 12), slab(55, 30, 20)], nb)]
    snap = {"local": SITE, "zone": "제2종일반주거지역", "settings": {
        "bcr": 60, "far": 250, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3, "spacingRatio": 0.8, "sideGap": 8,
        "northSunlight": True, "buildingKind": "auto", "shapes": [{"shape": "tower_Y", "unitsPerFloor": 3}], "unitMix": MIX}}
    for r in plan(from_app(snap))["results"][:3]:  # 실제 배치안(Y형 등 비직사각형 포함)
        cases.append((r["buildings"], nb))
    for bs, n in cases:
        for upf in (2, 4):
            assert sunlight(bs, upf, 2.8, 37.5, n) == sunlight_ref(bs, upf, 2.8, 37.5, n)


def test_open_space_moves_boundary():
    # 대지 북쪽에 붙은 공원(30m 깊이): 공동주택은 그 중심선(15m)까지 대지로 보므로 정북일조로 막히던 북쪽에 더 높이 짓는다
    snap = {"local": SITE, "zone": "제2종일반주거지역", "settings": {
        "bcr": 60, "far": 1000, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3, "spacingRatio": 0.8, "sideGap": 8,
        "northSunlight": True, "buildingKind": "apartment", "shapes": [{"shape": "slab_I", "unitsPerFloor": 4}], "unitMix": MIX}}
    park = [[0, 90], [120, 90], [120, 120], [0, 120]]
    best = lambda r: max(x["gfa_m2"] for x in r["results"])  # noqa: E731
    without = plan(from_app(snap))
    with_park = plan(from_app({**snap, "openSpaces": [park]}))
    far_away = plan(from_app({**snap, "openSpaces": [[[0, 200], [120, 200], [120, 230], [0, 230]]]}))  # 대지에 붙지 않음
    assert best(with_park) > best(without), (best(with_park), best(without))
    assert best(far_away) == best(without)
    try:
        from_app({**snap, "openSpaces": [[[0, 0], [1, 1]]]})
    except ValueError:
        pass
    else:
        raise AssertionError("두 점짜리 공지가 통과함")


def test_evaluate_layout():
    # 사용자 배치안: 대지 안 판상 2동(남북으로 30m 띄움). 뒤 동은 층수를 지나치게 높여 인동거리 위반을 만든다
    snap = {"local": SITE, "zone": "제2종일반주거지역", "settings": {
        "bcr": 60, "far": 250, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3, "spacingRatio": 0.8, "sideGap": 8,
        "northSunlight": False, "buildingKind": "apartment", "shapes": [{"shape": "slab_I", "unitsPerFloor": 4}], "unitMix": MIX}}
    a = [[20, 10], [80, 10], [80, 22], [20, 22]]
    b = [[20, 52], [80, 52], [80, 64], [20, 64]]
    ok = plan(from_app({**snap, "layout": [{"coords": a, "floors": 5}, {"coords": b, "floors": 5}]}))
    r = ok["results"][0]
    assert ok["status"] == "done" and len(ok["results"]) == 1 and r["building_count"] == 2
    assert abs(r["gfa_m2"] - 720 * 2 * 5) < 1e-6 and r["metrics"]["checks"] == [], r["metrics"]["checks"]
    assert [x["floors"] for x in r["buildings"]] == [5, 5] and r["households"] > 0 and 0 <= r["metrics"]["sun_avg_h"] <= 8
    assert r["angle"] == 0  # 동서로 긴 동 = 정남향
    # 앞뒤 간격 30m, 인동거리 0.8H: 높이 37.5m(13층)까지. 앞 동 20층 → 위반, 대지 밖으로 나간 동 → 위반
    bad = plan(from_app({**snap, "layout": [{"coords": a, "floors": 20}, {"coords": b, "floors": 5}, {"coords": [[100, 80], [130, 80], [130, 95], [100, 95]], "floors": 5}]}))
    checks = bad["results"][0]["metrics"]["checks"]
    assert any(c.startswith("1동: 인동거리") for c in checks) and any(c.startswith("3동: 대지안의 공지") for c in checks), checks
    # M2-30: AI 결과의 층수만 고칠 때는 동마다 층당 세대수·동타입을 주고, 세대수는 근사 대신 그 값으로 센다
    given = plan(from_app({**snap, "layout": [{"coords": a, "floors": 7, "units": 4, "shape": "slab_I"}, {"coords": b, "floors": 5, "units": 4, "shape": "slab_I"}]}))["results"][0]
    assert given["households"] == 4 * (7 + 5) and given["shape"] == "slab_I" and given["metrics"]["units_given"], given["households"]
    assert [x.get("shape") for x in given["buildings"]] == ["slab_I", "slab_I"] and given["metrics"]["avg_floors"] == 6
    assert r["shape"] is None and not r["metrics"]["units_given"]
    for wrong in ([], [{"coords": a, "floors": 0}], [{"coords": [[0, 0], [1, 1]], "floors": 5}],
                  [{"coords": a, "floors": 5, "units": 0}], [{"coords": a, "floors": 5, "shape": "x"}]):
        try:
            from_app({**snap, "layout": wrong})
        except ValueError:
            continue
        raise AssertionError(wrong)


def test_custom_plan():
    # 나의 동평면(40m × 15m, 층당 6세대)을 주면 결과에 그 평면으로 놓은 안이 하나 이상 들어간다
    snap = {"local": SITE, "zone": "제3종일반주거지역", "settings": {
        "bcr": 50, "far": 300, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3, "spacingRatio": 0.8, "sideGap": 8,
        "northSunlight": True, "buildingKind": "apartment", "shapes": [{"shape": "slab_I", "unitsPerFloor": 4}], "unitMix": MIX,
        "customPlan": {"coords": [[-20, -7.5], [20, -7.5], [20, 7.5], [-20, 7.5]], "unitsPerFloor": 6}}}
    rs = plan(from_app(snap))["results"]
    mine = [r for r in rs if r["shape"] == "custom"]
    assert mine and all(r["metrics"]["units_per_floor"] == 6 and abs(r["footprint_m2"] - 600 * r["building_count"]) < 1 for r in mine), mine[:1]
    assert any(r["shape"] == "slab_I" for r in rs)
    # 여러 개(M2-34): 동타입마다 안이 하나 이상, 이름이 결과에 남고, 기본 동타입 없이도 계산된다
    two = [{"coords": [[-20, -7.5], [20, -7.5], [20, 7.5], [-20, 7.5]], "unitsPerFloor": 6, "name": "A"},
           {"coords": [[-12, -12], [12, -12], [12, 12], [-12, 12]], "unitsPerFloor": 4, "name": "B"}]
    rs = plan(from_app({**snap, "settings": {**snap["settings"], "shapes": [], "customPlans": two}}))["results"]
    assert {r["shape"] for r in rs} == {"custom", "custom2"}, {r["shape"] for r in rs}
    assert {r["metrics"]["shape_name"] for r in rs} == {"A", "B"}
    for bad in ({"shapes": []}, {"customPlans": two * 4}):  # 동타입 없음, 7개 이상
        try:
            from_app({**snap, "settings": {**snap["settings"], "customPlan": None, **bad}})
        except ValueError:
            continue
        raise AssertionError(bad)
    for bad in ({"coords": [[0, 0], [1, 0], [1, 1]], "unitsPerFloor": 4}, {"coords": snap["settings"]["customPlan"]["coords"], "unitsPerFloor": 0}):
        try:
            from_app({**snap, "settings": {**snap["settings"], "customPlan": bad}})
        except ValueError:
            continue
        raise AssertionError(bad)


def test_terrain():
    # 경사대지(M2-31): 정북일조가 높이를 정하도록 용적률·건폐율을 넉넉히 둔다
    snap = {"local": SITE, "zone": "제2종일반주거지역", "settings": {
        "bcr": 100, "far": 2000, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3, "spacingRatio": 0.8, "sideGap": 8,
        "northSunlight": True, "buildingKind": "apartment", "shapes": [{"shape": "slab_I", "unitsPerFloor": 4}], "unitMix": MIX}}
    run = lambda terrain: plan(from_app({**snap, **({"terrain": terrain} if terrain else {})}))["results"]
    key = lambda rs: [(r["far"], sorted(b["floors"] for b in r["buildings"])) for r in rs]
    flat = run(None)
    # 지반고가 모두 같으면 평지와 같다
    same = run({"levels": [30, 30, 30, 30], "adj": 30})
    assert key(same) == key(flat) and same[0]["metrics"]["terrain"]["ref_north"] == 30 and same[0]["buildings"][0]["ground"] == 30
    # 인접대지가 10m 낮으면 기준면이 5m 내려가 높이를 5m 더 쳐서 더 엄격하다. 10m 높으면 정북일조는 느슨해지지만
    # 채광은 대지 지표면에서 재므로(제119조 제1항 제5호 나목 단서) 채광사선이 정하는 이 대지에서는 평지와 같다
    low, high = run({"levels": [0, 0, 0, 0], "adj": -10}), run({"levels": [0, 0, 0, 0], "adj": 10})
    top = lambda rs: max(r["far"] for r in rs)
    assert top(low) < top(flat) <= top(high), (top(low), top(flat), top(high))
    assert low[0]["metrics"]["terrain"] == {"site": 0, "adj": -10, "ref_north": -5, "ref_light": -5}
    # 대지가 인접대지보다 낮으면 채광 기준은 대지 지표면
    assert high[0]["metrics"]["terrain"]["ref_light"] == 0 and high[0]["metrics"]["terrain"]["ref_north"] == 5
    # 남북 90m 에 40m 오르는 급경사: 동 둘레 고저차가 3m 를 넘는 동을 알린다
    steep = run({"levels": [0, 0, 40, 40], "adj": None})
    assert steep and any(r["metrics"]["terrain_notes"] for r in steep), steep[0]["metrics"]
    # 꼭짓점 몇 개만 넣어도 된다(나머지는 보간). 한 곳도 없으면 평지
    assert from_app({**snap, "terrain": {"levels": [None, None, None, None], "adj": 3}})["terrain"] is None
    assert run({"levels": [5, None, None, None], "adj": None})
    for wrong in ({"levels": [0, 0, 0], "adj": None}, {"levels": [0, 0, 0, "x"], "adj": None}, {"levels": [0, 0, 0, 0], "adj": 1e6}):
        try:
            from_app({**snap, "terrain": wrong})
        except ValueError:
            continue
        raise AssertionError(wrong)
    # 배치안 검토도 같은 기준: 북쪽 경계에서 12m 떨어진 8층(22.4m) 동은 평지면 11.2m 가 필요해 통과하고,
    # 인접대지가 20m 낮으면 높이를 10m 더 쳐서 16.2m 가 필요해 위반
    a = [[20, 66], [80, 66], [80, 78], [20, 78]]
    ev = lambda terrain: plan(from_app({**snap, "layout": [{"coords": a, "floors": 8}], **({"terrain": terrain} if terrain else {})}))["results"][0]
    assert not any("정북일조" in c for c in ev(None)["metrics"]["checks"]), ev(None)["metrics"]["checks"]
    bad = ev({"levels": [0, 0, 0, 0], "adj": -20})
    assert any(c.startswith("1동: 8층이면 정북일조") for c in bad["metrics"]["checks"]), bad["metrics"]["checks"]
    assert bad["buildings"][0]["ground"] == 0 and bad["metrics"]["terrain"]["ref_north"] == -10
    # 일조: 남쪽 동이 30m 높은 땅에 서면 북쪽 동이 더 가린다
    south, north = [[0, 0], [60, 0], [60, 12], [0, 12]], [[0, 40], [60, 40], [60, 52], [0, 52]]
    s0 = sunlight([{"coords": south, "floors": 10}, {"coords": north, "floors": 10}], 4, 2.8, 37.5)
    s1 = sunlight([{"coords": south, "floors": 10, "ground": 30}, {"coords": north, "floors": 10, "ground": 0}], 4, 2.8, 37.5, base0=0)
    assert s1["sun_avg_h"] < s0["sun_avg_h"], (s0["sun_avg_h"], s1["sun_avg_h"])


def test_eventlog():
    import json
    import pathlib
    import tempfile

    import eventlog
    with tempfile.TemporaryDirectory() as d:
        eventlog.DIR = d
        eventlog.event("op", "run.finish", run="r1", dur_ms=12, ok=True, project=None, data={"status": "done"})
        eventlog.DIR = str(pathlib.Path(d) / "없는 폴더")
        eventlog.event("op", "x")  # 폴더가 없어도 예외 없이 지나가야 한다
        files = list(pathlib.Path(d).glob(f"*_{eventlog.HOST}.jsonl"))
        assert len(files) == 1, files
        row = json.loads(files[0].read_text(encoding="utf-8"))
    eventlog.DIR = None
    assert row["src"] == "worker" and row["name"] == "run.finish" and row["run"] == "r1" and row["data"]["status"] == "done"
    assert "project" not in row, "None 인 칸은 남기지 않는다"


def test_worker_finish():
    """결과 저장: 끊긴 연결은 다시 보내고, DB 가 값을 거절하면(4xx) 다시 보내지 않고 실패로 끝낸다"""
    import io
    import urllib.error

    import worker
    body = {"p_run": "r1", "p_status": "done", "p_error": None, "p_results": [{"idx": 1}]}
    calls, todo = [], []

    def fake(name, b):
        calls.append((name, b))
        ex = todo.pop(0) if todo else None
        if ex:
            raise ex
    refuse = lambda code: urllib.error.HTTPError("u", code, "x", None, io.BytesIO(b'{"message":"invalid input"}'))
    real_rpc, real_sleep = worker.rpc, worker.time.sleep
    worker.rpc, worker.time.sleep = fake, lambda s: None
    try:
        # 두 번 끊겼다가 세 번째에 저장: 같은 내용을 세 번 보낸다
        todo[:] = [TimeoutError("timed out"), ConnectionResetError("reset")]
        assert worker.finish(body) is None and [c[1] for c in calls] == [body] * 3, calls
        # 400: 한 번만 보내고, 결과 없이 실패로 닫는다. 사유를 돌려준다
        calls.clear(); todo[:] = [refuse(400)]
        why = worker.finish(body)
        assert why and "HTTP 400" in why and "invalid input" in why, why
        assert len(calls) == 2 and calls[1][1]["p_status"] == "failed" and calls[1][1]["p_results"] == [], calls
        # 503 은 서버 쪽 일시 오류: 다시 보낸다
        calls.clear(); todo[:] = [refuse(503)]
        assert worker.finish(body) is None and len(calls) == 2, calls
        # 세 번 다 끊기면 예외를 올린다(워커 루프가 '연결 오류'로 남긴다)
        calls.clear(); todo[:] = [TimeoutError("1"), TimeoutError("2"), TimeoutError("3")]
        try:
            worker.finish(body)
            raise AssertionError("세 번 다 실패했는데 예외가 없다")
        except TimeoutError:
            assert len(calls) == 3
    finally:
        worker.rpc, worker.time.sleep = real_rpc, real_sleep


if __name__ == "__main__":
    import time
    t = time.time()
    test_limits_and_geometry()
    test_commercial_skips_north_rule_and_tiny_site_needs_check()
    test_shapes_mix_kinds()
    test_narrow_road_cuts_site_and_north_road_helps()
    test_restricted_area_and_daylight_rule()
    test_sunlight_rule_by_law()
    test_per_building_floors_follow_north_rule()
    test_sunlight()
    test_from_app_rejects_bad_input()
    test_side_windows_keep_spacing_and_daylight()
    test_zone_use_limits()
    test_layout_strategies()
    test_layout_kit_v2()
    test_parking_rules()
    test_sunlight_matches_reference()
    test_open_space_moves_boundary()
    test_evaluate_layout()
    test_custom_plan()
    test_terrain()
    test_eventlog()
    test_worker_finish()
    out = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": SETTINGS})
    for r in out["results"]:
        print(r["idx"], r["shape"], r["angle"], "deg", sorted(b["floors"] for b in r["buildings"]), "F", r["building_count"], "동", r["far"], "%", r["households"], "세대", r["metrics"]["parking"], "대", r["metrics"]["sun_avg_h"], "h", r["metrics"]["sun_lt2_pct"], "%")
    print(f"ok ({time.time() - t:.1f}s)")
