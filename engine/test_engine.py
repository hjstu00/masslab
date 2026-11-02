"""엔진 자체 검사: 법정 한도, 대지 안 배치, 동 간격, 정북일조 근사, 동타입·세대비율·도로가 지켜지는지."""
from shapely.geometry import Polygon

from masslab_engine import SHAPES, footprint, from_app, parking, plan, split_mix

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


def test_sunlight():
    from masslab_engine import sunlight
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
    assert parking("officetel", big, 1500) == 10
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


if __name__ == "__main__":
    import time
    t = time.time()
    test_limits_and_geometry()
    test_commercial_skips_north_rule_and_tiny_site_needs_check()
    test_shapes_mix_kinds()
    test_narrow_road_cuts_site_and_north_road_helps()
    test_restricted_area_and_daylight_rule()
    test_per_building_floors_follow_north_rule()
    test_sunlight()
    test_from_app_rejects_bad_input()
    test_parking_rules()
    out = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": SETTINGS})
    for r in out["results"]:
        print(r["idx"], r["shape"], r["angle"], "deg", sorted(b["floors"] for b in r["buildings"]), "F", r["building_count"], "동", r["far"], "%", r["households"], "세대", r["metrics"]["parking"], "대", r["metrics"]["sun_avg_h"], "h", r["metrics"]["sun_lt2_pct"], "%")
    print(f"ok ({time.time() - t:.1f}s)")
