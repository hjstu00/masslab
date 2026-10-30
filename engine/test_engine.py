"""엔진 자체 검사: 법정 한도, 대지 안 배치, 동 간격, 정북일조 근사가 지켜지는지."""
from shapely.geometry import Polygon

from masslab_engine import from_app, plan

SETTINGS = dict(bcr=60, far=250, max_floors=25, min_floors=5, floor_height=2.8, setback=3,
                spacing_ratio=0.8, side_gap=8, unit_area=84, units_per_floor=4, north_sunlight=True)
SITE = [[0, 0], [120, 0], [120, 90], [0, 90]]


def test_limits_and_geometry():
    out = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": SETTINGS})
    assert out["status"] == "done" and 1 <= len(out["results"]) <= 10
    combos = [(r["building_count"], r["floors"]) for r in out["results"]]
    assert len(combos) == len(set(combos)), f"동수·층수가 같은 안이 중복됨: {combos}"
    site = Polygon(SITE)
    inner = site.buffer(-SETTINGS["setback"] + 1e-6, join_style="mitre")
    for r in out["results"]:
        assert r["far"] <= SETTINGS["far"] + 1e-6 and r["bcr"] <= SETTINGS["bcr"] + 1e-6
        polys = [Polygon(b["coords"]) for b in r["buildings"]]
        assert all(inner.contains(p) for p in polys), "대지안의 공지 위반"
        # 정북일조 근사: 정사각 대지에서는 북쪽 경계까지 H/2 이상
        assert all(90 - p.bounds[3] >= max(1.5, r["height"] / 2) - 1e-6 for p in polys), "정북일조 위반"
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


def test_from_app_rejects_bad_input():
    good = {"local": SITE, "zone": "제2종일반주거지역", "settings": {
        "bcr": 60, "far": 250, "minFloors": 5, "maxFloors": 25, "floorHeight": 2.8, "setback": 3,
        "spacingRatio": 0.8, "sideGap": 8, "unitArea": 84, "unitsPerFloor": 4, "northSunlight": True}}
    assert from_app(good)["settings"]["max_floors"] == 25
    for bad in ({**good, "local": [[0, 0], [1, 1]]},
                {**good, "settings": {**good["settings"], "far": 99999}},
                {**good, "settings": {**good["settings"], "minFloors": 30}},
                {**good, "settings": {**good["settings"], "bcr": True}}):
        try:
            from_app(bad)
        except ValueError:
            continue
        raise AssertionError(f"통과하면 안 되는 입력: {bad}")


if __name__ == "__main__":
    test_limits_and_geometry()
    test_commercial_skips_north_rule_and_tiny_site_needs_check()
    test_from_app_rejects_bad_input()
    out = plan({"site": SITE, "zone": "제2종일반주거지역", "settings": SETTINGS})
    for r in out["results"]:
        print(r["idx"], r["angle"], "deg", r["floors"], "F", r["building_count"], "동", r["far"], "%", r["households"], "세대")
    print("ok")
