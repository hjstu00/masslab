"""MASSLAB 배치 엔진 (M1): 판상 I형 동을 줄 단위로 채워 배치안 최대 10개를 만든다.

입력·출력은 JSON. 좌표는 EPSG:5179(미터, y = 북쪽).
    python masslab_engine.py < input.json > output.json
"""
import json
import math
import sys

from shapely import affinity
from shapely.geometry import Polygon, box
from shapely.prepared import prep

ANGLES = [0, 15, -15, 30, -30, 45]  # 동 장축 회전각(도). 0 = 정동서 장축(정남향)
SLAB_DEPTH = 11.0  # 판상 동 깊이(m)
CORE_WIDTH = 4.5  # 2세대당 코어 1개
GROSS_FACTOR = 1.35  # 전용면적 → 공용 포함 바닥면적 근사


def slab_length(unit_area: float, units: int) -> float:
    unit_width = unit_area * GROSS_FACTOR / SLAB_DEPTH
    return units * unit_width + math.ceil(units / 2) * CORE_WIDTH


def pack(area, angle, length, pitch, gap):
    """area 안에 length×SLAB_DEPTH 직사각형을 줄 간격 pitch, 옆 간격 gap 으로 채운다."""
    if area.is_empty:
        return []
    c = area.centroid
    rot = affinity.rotate(area, -angle, origin=c)
    p = prep(rot)
    minx, miny, maxx, maxy = rot.bounds
    out = []
    y = miny
    while y + SLAB_DEPTH <= maxy:
        x = minx
        while x + length <= maxx:
            b = box(x, y, x + length, y + SLAB_DEPTH)
            if p.contains(b):
                out.append(affinity.rotate(b, angle, origin=c))
                x += length + gap
            else:
                x += 1.0
        y += pitch
    return out


def plan(req: dict) -> dict:
    s = req["settings"]
    site = Polygon(req["site"]).buffer(0)
    if site.is_empty or site.area < 50:
        return {"status": "needs_check", "reason": "대지 형상이 올바르지 않거나 너무 작습니다.", "results": []}

    site_area = site.area
    residential = "주거" in req.get("zone", "") and "준주거" not in req.get("zone", "")
    base = site.buffer(-s["setback"], join_style="mitre")
    length = slab_length(s["unit_area"], s["units_per_floor"])
    fp_one = length * SLAB_DEPTH
    max_gfa = site_area * s["far"] / 100
    max_fp = site_area * s["bcr"] / 100

    cands = []
    for floors in range(s["max_floors"], s.get("min_floors", 1) - 1, -1):
        h = floors * s["floor_height"]
        area = base
        if residential and s.get("north_sunlight", True):
            # 정북일조 근사: 각 점에서 정북으로 H/2(최소 1.5m) 안쪽까지 대지여야 한다. 시행령 제86조 원문 수치 확인 필요.
            area = area.intersection(affinity.translate(site, 0, -max(1.5, h / 2)))
        # 인동거리가 0인 지역(일반·중심상업)도 앞뒤 동이 붙지 않게 옆 동 간격만큼은 띄운다.
        pitch = SLAB_DEPTH + max(s["spacing_ratio"] * h, s["side_gap"])
        for ang in ANGLES:
            slabs = pack(area, ang, length, pitch, s["side_gap"])
            k = min(len(slabs), int(max_gfa // (fp_one * floors)), int(max_fp // fp_one))
            if k == 0:
                continue
            slabs = slabs[:k]
            fp = fp_one * k
            cands.append({
                "angle": ang,
                "floors": floors,
                "height": round(h, 2),
                "building_count": k,
                "footprint_m2": round(fp, 2),
                "gfa_m2": round(fp * floors, 2),
                "far": round(fp * floors / site_area * 100, 2),
                "bcr": round(fp / site_area * 100, 2),
                "households": k * s["units_per_floor"] * floors,
                "buildings": [{"coords": [list(map(lambda v: round(v, 3), xy)) for xy in b.exterior.coords[:-1]],
                               "floors": floors} for b in slabs],
            })

    if not cands:
        return {"status": "needs_check", "reason": "조건을 만족하는 배치가 없습니다. 이격거리·인동거리를 줄여 보세요.", "results": []}

    # 용적률 높은 순으로 고르되, 같은 회전각에서 층수가 3층 미만으로 차이 나는 안은 건너뛴다(비슷한 안 제외).
    cands.sort(key=lambda r: (-r["far"], r["building_count"]))
    picked = []
    for r in cands:
        if all(r["angle"] != q["angle"] or abs(r["floors"] - q["floors"]) >= 3 for q in picked):
            picked.append(r)
        if len(picked) == 10:
            break
    for i, r in enumerate(picked, 1):
        r["idx"] = i
    return {"status": "done", "site_area_m2": round(site_area, 2), "results": picked}


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    json.dump(plan(json.load(sys.stdin)), sys.stdout, ensure_ascii=False)
