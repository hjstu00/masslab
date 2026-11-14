"""MASSLAB 배치 엔진 (M2): 동타입 6종을 줄 단위로 채워 배치안 최대 10개를 만든다.

입력·출력은 JSON. 좌표는 EPSG:5179(미터, y = 북쪽).
    python masslab_engine.py < input.json > output.json
"""
import json
import math
import sys

import numpy as np
import shapely
from shapely import affinity
from shapely.geometry import LineString, Polygon, box
from shapely.ops import unary_union
from shapely.prepared import prep

ANGLES = [0, 15, -15, 30, -30, 45]  # 동 장축 회전각(도). 0 = 정동서 장축(정남향)
SLAB_DEPTH = 11.0  # 판상·타워 동 깊이(m)
CORRIDOR_DEPTH = 10.0  # 복도식 동 깊이(m, 복도 포함)
CORE_WIDTH = 4.5  # 판상: 2세대당 코어 1개, 복도식: 6세대당 1개, 타워: 가운데 1개
GROSS_FACTOR = 1.35  # 전용면적 → 공용 포함 바닥면적 근사
SHAPES = ("slab_I", "slab_L", "tower_T", "tower_Y", "corridor_I", "corridor_L")
MAX_CUSTOM = 6  # 나의 동평면 최대 개수. 동타입 id 는 "custom", "custom2" … "custom6"
CUSTOM_IDS = tuple("custom" if i == 0 else f"custom{i + 1}" for i in range(MAX_CUSTOM))
KINDS = ("auto", "apartment", "multi_family", "officetel")
COST_PER_M2 = 260  # 공사비 단가 기본값(만원/㎡). 단가를 넣지 않은 예전 실행 입력에 쓴다
# 용도지역별 공동주택 건축제한(국토의 계획 및 이용에 관한 법률 시행령 제71조·별표 2~22, 2026. 9. 18 시행, 2026-11-14 원문 확인).
# "none": 공동주택 불가(기숙사·단독주택만), "low": 아파트 불가(연립·다세대만, 녹지·관리지역은 4층 이하도 함께).
# 앱 src/lib/zones.ts 의 ZONE_USE 와 같이 고친다. 상업·준공업지역의 '조례로 금지할 수 있음'·'주상복합만'은 앱 법규 검토에서 알린다.
ZONE_USE = {
    "제1종전용주거지역": "low", "제1종일반주거지역": "low", "생산녹지지역": "low", "자연녹지지역": "low",
    "생산관리지역": "low", "계획관리지역": "low",
    "유통상업지역": "none", "전용공업지역": "none", "일반공업지역": "none", "보전녹지지역": "none",
    "보전관리지역": "none", "농림지역": "none", "자연환경보전지역": "none",
}
VIEW_R = 100.0  # 조망: 이 거리 안의 건물만 시야를 가린다고 본다(m)


def footprint(shape: str, unit_area: float, n: int) -> Polygon:
    """동 하나의 평면 외곽(원점 근처, 장축 = x). n = 층당 세대수."""
    corridor = shape.startswith("corridor")
    d = CORRIDOR_DEPTH if corridor else SLAB_DEPTH
    w = unit_area * GROSS_FACTOR / d  # 세대 하나의 폭

    def bar(units):  # 일자형 한 줄 길이
        return units * w + math.ceil(units / (6 if corridor else 2)) * CORE_WIDTH

    if shape in ("slab_I", "corridor_I"):
        return box(0, 0, bar(n), d)
    if shape in ("slab_L", "corridor_L"):
        a = math.ceil(n / 2)
        return unary_union([box(0, 0, bar(a) + d, d), box(0, 0, d, d + bar(n - a))])
    if shape == "tower_T":
        b = max(1, n // 3)
        lh, ls = (n - b) * w + CORE_WIDTH, b * w
        return unary_union([box(-lh / 2, 0, lh / 2, d), box(-d / 2, -ls, d / 2, 0)])
    # tower_Y: 가운데 코어에서 120°씩 벌어진 날개 셋
    arms = [n // 3 + (1 if i < n % 3 else 0) for i in range(3)]
    return unary_union([affinity.rotate(box(-d / 4, -d / 2, max(k, 1) * w + CORE_WIDTH / 2, d / 2), 90 + 120 * i, origin=(0, 0))
                        for i, k in enumerate(arms)])


def pack(area, angle, tmpl, pitch, gap):
    """area 안에 tmpl 을 외접 사각형 기준 줄 간격 pitch, 옆 간격 gap 으로 채운다.
    한 줄의 후보 위치(1m 간격)를 한꺼번에 검사한다. 줄에 하나라도 놓으면 다음 줄은 pitch 위, 못 놓으면 1m 위(좁은 띠도 채우도록)."""
    if area.is_empty:
        return []
    c = area.centroid
    rot = affinity.rotate(area, -angle, origin=c)
    shapely.prepare(rot)
    tx, ty, tx2, ty2 = tmpl.bounds
    length, depth = tx2 - tx, ty2 - ty
    ring = np.asarray(tmpl.exterior.coords) - (tx, ty)
    minx, miny, maxx, maxy = rot.bounds
    xs = np.arange(minx, maxx - length + 1e-9, 1.0)
    out = []
    y = miny
    while y + depth <= maxy and len(xs):
        cand = shapely.polygons(ring[None] + np.stack([xs, np.full_like(xs, y)], 1)[:, None])
        nxt, placed = -math.inf, False
        for i in np.flatnonzero(shapely.contains(rot, cand)):
            if xs[i] >= nxt:
                out.append(affinity.rotate(cand[i], angle, origin=c))
                nxt, placed = xs[i] + length + gap, True
        y += pitch if placed else 1.0
    return out


SIDE_R = 500.0  # 옆 창 벽 앞을 볼 거리(m)


def side_windows(p: Polygon, ang: float, depth: float = SLAB_DEPTH) -> list:
    """창이 나는 벽 중 동 장축의 앞뒤가 아닌 벽: [(a, c, nx, ny)] (바깥 법선 nx, ny).
    L형의 꺾인 날개, T형 아래 날개, Y형 날개처럼 옆을 향한 세대 창이 여기에 든다(M2-47).
    앞뒤 벽은 정북일조·채광사선·인동간격 계산이 이미 장축 기준으로 본다.
    shortcut: 동 깊이(depth)보다 긴 벽은 세대 창이 난다고 보고, 그 이하(일자형 끝의 측벽)는 창이 없다고 본다.
    평면 도면이 없어 실제 창 위치는 모른다. T형 아래 날개가 한 세대(폭이 깊이보다 짧음)이면 창 없는 벽으로 본다."""
    r = math.radians(ang)
    px, py = -math.sin(r), math.cos(r)
    ring = list(p.exterior.coords)[:-1]
    ccw = p.exterior.is_ccw
    out = []
    for k, a in enumerate(ring):
        c = ring[(k + 1) % len(ring)]
        dx, dy = c[0] - a[0], c[1] - a[1]
        ln = math.hypot(dx, dy)
        if ln <= depth + 0.1:
            continue
        nx, ny = (dy / ln, -dx / ln) if ccw else (-dy / ln, dx / ln)
        if abs(nx * px + ny * py) > 0.95:
            continue
        out.append((a, c, nx, ny))
    return out


def _strip(a, c, nx, ny, r=SIDE_R, trim=0.01):
    """벽(a→c)을 바깥 법선으로 r 만큼 민 띠. 벽 양 끝을 trim 씩 줄인다: 띠 옆변이 다른 동의 변과 한 줄에 놓이면(같은 격자 배치)
    겹침 폭이 0 인데도 부동소수 오차로 얇은 조각이 생겨 '마주 봄'으로 잘못 잡히기 때문."""
    ln = math.dist(a, c)
    ux, uy = (c[0] - a[0]) / ln, (c[1] - a[1]) / ln
    a, c = (a[0] + ux * trim, a[1] + uy * trim), (c[0] - ux * trim, c[1] - uy * trim)
    return Polygon([a, c, (c[0] + nx * r, c[1] + ny * r), (a[0] + nx * r, a[1] + ny * r)])


def window_gaps(polys: list, angs: list, depth: float = SLAB_DEPTH) -> list:
    """옆 창 벽마다 그 벽에서 직각방향(바깥 법선)으로 마주 보는 다른 동까지의 거리: [(i, j, 거리)].
    벽을 법선 방향으로 민 띠에 걸리는 동의 부분까지 잰다(시행령 제86조 제3항 제2호 가목의 '직각방향')."""
    if len(polys) < 2:
        return []
    tree = shapely.STRtree(np.array(polys, dtype=object))
    out = []
    for i, (p, ang) in enumerate(zip(polys, angs)):
        for a, c, nx, ny in side_windows(p, ang, depth):
            strip, wall = _strip(a, c, nx, ny), LineString([a, c])
            for j in tree.query(strip, predicate="intersects"):
                if j == i:
                    continue
                part = strip.intersection(polys[j])
                if part.area >= 0.01:  # 꼭짓점·변만 닿는 것(면적 0)은 마주 보는 것으로 보지 않는다. 조금이라도 앞에 걸치면 본다
                    out.append((i, int(j), wall.distance(part)))
    return out


def window_edge(p: Polygon, ang: float, ext, depth: float = SLAB_DEPTH) -> float:
    """옆 창 벽에서 직각방향으로 인접대지경계선(ext 밖)까지의 가장 짧은 거리. 옆 창 벽이 없으면 inf."""
    best = math.inf
    for a, c, nx, ny in side_windows(p, ang, depth):
        out = _strip(a, c, nx, ny).difference(ext)
        if not out.is_empty:
            best = min(best, LineString([a, c]).distance(out))
    return best


def row_gap(tmpl: Polygon, depth: float, need: float, side_gap: float) -> float:
    """pack 의 옆 동 간격: 같은 줄에 나란히 놓인 같은 동끼리 옆 창 벽 앞 거리가 need(인동거리) 이상이 되는 가장 작은 간격.
    옆 창 벽이 없으면(일자형) side_gap 그대로. 0.5m 단위로 올린다."""
    walls = side_windows(tmpl, 0, depth)
    if need <= 0 or not walls:
        return side_gap
    length = tmpl.bounds[2] - tmpl.bounds[0]

    def short(g):
        for off in (length + g, -(length + g)):
            q = affinity.translate(tmpl, off, 0)
            for a, c, nx, ny in walls:
                part = _strip(a, c, nx, ny).intersection(q)
                if part.area >= 0.01 and LineString([a, c]).distance(part) < need - 1e-6:
                    return True
        return False

    lo, hi = side_gap, side_gap + need + length
    if not short(lo):
        return lo
    for _ in range(30):
        mid = (lo + hi) / 2
        if short(mid):
            lo = mid
        else:
            hi = mid
    return math.ceil(hi * 2) / 2


def split_mix(total: int, mix: list) -> list:
    """세대수를 비율대로 나눈다(최대 나머지 방식). 합계가 total 과 같다."""
    raw = [total * m["ratio"] / 100 for m in mix]
    cnt = [math.floor(v) for v in raw]
    for i in sorted(range(len(mix)), key=lambda i: raw[i] - cnt[i], reverse=True)[:total - sum(cnt)]:
        cnt[i] += 1
    return [{"area": m["area"], "count": c} for m, c in zip(mix, cnt)]


# 주택건설기준 등에 관한 규정 제27조제1항제1호 가목(특별시). 앱이 주소로 고른 기준(지역 구분 + 지자체 조례)을 보내지 않은 예전 실행에 쓴다.
SPECIAL_CITY = {"a85": 75, "a_over": 65, "unit": 1, "unit_small": 0.7, "f": 1, "f_small": 1, "label": "규정 제27조 가목(특별시)"}


def parking(kind: str, mix: list, gfa: float, rule: dict = SPECIAL_CITY) -> int:
    """법정 최소 주차대수.
    공동주택: 전용면적 합계를 면적당 대수(85㎡ 이하 a85, 초과 a_over ㎡당 1대)로 나눈 값과
    세대당 최소(60㎡ 초과 unit, 이하 unit_small) 중 큰 값. 조례의 설치기준 강화 배율(f, f_small)을 곱한다.
    오피스텔도 같다(M2-47): 주차장법 시행령 별표1 제5호가 '업무시설 중 오피스텔'을 공동주택과 함께 규정 제27조 제1항으로 산정하게 하고,
    전용면적은 공동주택 방식으로 잰다. 업무시설 일반의 시설면적 150㎡당 1대(제2호)에서는 오피스텔이 빠져 있다. gfa 는 쓰지 않는다."""
    f = lambda m: rule["f_small"] if m["area"] <= 60 else rule["f"]  # noqa: E731
    by_area = sum(m["count"] * m["area"] / (rule["a85"] if m["area"] <= 85 else rule["a_over"]) * f(m) for m in mix)
    by_unit = sum(m["count"] * (rule["unit_small"] if m["area"] <= 60 else rule["unit"]) * f(m) for m in mix)
    return math.ceil(max(by_area, by_unit) - 1e-9)  # 1.2 × 5 = 6.000000001 같은 오차로 한 대 늘지 않게


def sunlight(buildings: list, upf: int, floor_height: float, lat: float, neighbors: list = (), base0: float = 0.0) -> dict:
    """동지 일조(진태양시 08~16시, 10분 간격). 세대마다 동의 가장 남쪽을 향한 벽에 창 하나를 두고,
    다른 동과 주변 기존 건물(neighbors: [{coords, height}])에 가리는지 본다. 자기 동이 만드는 그림자는 보지 않는다(L·T·Y형은 근사).
    지형은 동마다 ground(지반고)가 있으면 바닥을 ground - base0 만큼 올리고 내리는 것만 본다(지면 자체가 가리는 것은 보지 않는다).
    조망: 창에서 바깥 법선 ±60° 를 10° 간격 13방향으로 수평으로 보아, 100m 안에 창보다 높은 건물이 가로막지 않은 방향의 비율(0~100).
    반환: 평균 일조시간(08~16시 합계), 09~15시 연속 2시간 미만 세대 비율(%), 평균 조망 점수,
          세대별 [동, 층, 호, 합계 시간, 최장 연속 시간, 조망 점수].
    같은 동·같은 호의 세대(세로 한 줄)는 창의 평면 위치가 같으므로, 줄마다 '가리는 벽 높이의 최댓값'을 한 번 구하고
    층마다 창 높이와 비교한다(세대마다 벽 전체와 교차를 구하던 것과 결과가 같다, test_engine 의 기준 구현과 비교)."""
    cols, own, nrm = [], [], []
    ea, eb, eh, eid = [], [], [], []
    for j, nb in enumerate(neighbors):  # 주변 건물: 장애물만. id 는 음수라 어느 세대의 '자기 동'과도 같지 않다
        ring = nb["coords"]
        for k, a in enumerate(ring):
            ea.append(a), eb.append(ring[(k + 1) % len(ring)]), eh.append(nb["height"]), eid.append(-1 - j)
    units, ucol, z = [], [], []
    for i, b in enumerate(buildings):
        ring = b["coords"]
        # 경사대지: 동 바닥 = 동 지반고 - 대지 지표면(base0). 주변 건물은 대지 지표면에 선 것으로 본다(그쪽 지반고는 모름)
        z0 = b.get("ground", base0) - base0
        poly = Polygon(ring)
        ccw = poly.exterior.is_ccw
        best = None
        for j, a in enumerate(ring):
            c = ring[(j + 1) % len(ring)]
            dx, dy = c[0] - a[0], c[1] - a[1]
            ln = math.hypot(dx, dy)
            ea.append(a), eb.append(c), eh.append(z0 + b["floors"] * floor_height), eid.append(i)
            if ln < 3:
                continue
            nx, ny = (dy / ln, -dx / ln) if ccw else (-dy / ln, dx / ln)  # 바깥쪽 법선
            if best is None or ny < best[3]:
                best = (a, (dx, dy), nx, ny)
        a, (dx, dy), nx, ny = best
        for k in range(upf):
            f = (k + 0.5) / upf
            cols.append((a[0] + dx * f + nx * 0.1, a[1] + dy * f + ny * 0.1)), own.append(i), nrm.append((nx, ny))
            for fl in range(b["floors"]):
                ucol.append(len(cols) - 1), z.append(z0 + (fl + 0.5) * floor_height), units.append((i + 1, fl + 1, k + 1))
    P, OWN, NRM = np.array(cols), np.array(own), np.array(nrm)
    UC, Z = np.array(ucol), np.array(z)
    A, B, H, ID = np.array(ea), np.array(eb), np.array(eh), np.array(eid)
    E = B - A
    AP = A[None] - P[:, None]  # (줄, 벽, 2)
    other = OWN[:, None] != ID[None]
    phi, dec = math.radians(lat), math.radians(-23.44)
    times = np.arange(8 + 1 / 12, 16, 1 / 6)  # 10분 구간의 가운데
    lit = np.zeros((len(times), len(Z)), bool)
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
        with np.errstate(divide="ignore", invalid="ignore"):
            sd = (AP[..., 0] * E[:, 1] - AP[..., 1] * E[:, 0]) / den
            u = (AP[..., 0] * d[1] - AP[..., 1] * d[0]) / den
            # 창 높이 Z 가 이 값보다 낮으면 그 벽에 가린다(Z + sd·tanθ < H)
            top = np.where(ok & (sd > 0) & (u >= 0) & (u <= 1) & other, H[None] - sd * tan_e, -np.inf).max(1)
        lit[ti] = faces[UC] & (Z >= top[UC])
    hours = lit.sum(0) / 6
    view = np.zeros(len(Z))
    base = np.arctan2(NRM[:, 1], NRM[:, 0])
    for deg in range(-60, 61, 10):
        a = base + math.radians(deg)
        dx, dy = np.cos(a)[:, None], np.sin(a)[:, None]  # 줄마다 방향이 다르다(줄, 1)
        den = dx * E[None, :, 1] - dy * E[None, :, 0]
        with np.errstate(divide="ignore", invalid="ignore"):
            sd = (AP[..., 0] * E[None, :, 1] - AP[..., 1] * E[None, :, 0]) / den
            u = (AP[..., 0] * dy - AP[..., 1] * dx) / den
            top = np.where((np.abs(den) > 1e-12) & (sd > 0) & (sd < VIEW_R) & (u >= 0) & (u <= 1) & other, H[None], -np.inf).max(1)
        view += ~(top[UC] > Z)
    view = view / 13 * 100
    win = lit[(times > 9) & (times < 15)]  # 09~15시
    run = best_run = np.zeros(len(Z), int)
    for row in win:
        run = np.where(row, run + 1, 0)
        best_run = np.maximum(best_run, run)
    return {"sun_avg_h": round(float(hours.mean()), 2), "sun_lt2_pct": round(float((best_run < 12).mean() * 100), 1),
            "view_avg": round(float(view.mean()), 1),
            "sun_units": [[*u, round(float(h), 2), round(float(r) / 6, 2), round(float(v), 1)] for u, h, r, v in zip(units, hours, best_run, view)]}


def num(v, lo, hi):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v) and lo <= v <= hi


LIMITS = {  # 앱 Settings(camelCase) → 엔진 키, 허용 범위
    "bcr": ("bcr", 1, 100), "far": ("far", 1, 2000), "minFloors": ("min_floors", 1, 80), "maxFloors": ("max_floors", 1, 80),
    "floorHeight": ("floor_height", 2.4, 6), "setback": ("setback", 0, 30), "spacingRatio": ("spacing_ratio", 0, 2),
    "sideGap": ("side_gap", 0, 50),
}


def from_app(snapshot: dict) -> dict:
    """사용자가 보낸 실행 입력을 검증해 엔진 입력으로 바꾼다. 잘못되면 ValueError."""
    local = snapshot.get("local")
    if not isinstance(local, list) or not 3 <= len(local) <= 2000 or not all(
            isinstance(p, list) and len(p) == 2 and all(num(v, -1e8, 1e8) for v in p) for p in local):
        raise ValueError("대지 좌표가 올바르지 않습니다.")
    neighbors = snapshot.get("neighbors") or []
    if not isinstance(neighbors, list) or len(neighbors) > 2000 or not all(
            isinstance(n, dict) and num(n.get("height"), 0, 600) and isinstance(n.get("coords"), list) and 3 <= len(n["coords"]) <= 500
            and all(isinstance(p, list) and len(p) == 2 and all(num(v, -1e8, 1e8) for v in p) for p in n["coords"]) for n in neighbors):
        raise ValueError("주변 건물 자료가 올바르지 않습니다.")
    restricted = snapshot.get("restricted") or []
    if not isinstance(restricted, list) or len(restricted) > 20 or not all(
            isinstance(r, list) and 3 <= len(r) <= 500 and all(isinstance(p, list) and len(p) == 2 and all(num(v, -1e8, 1e8) for v in p) for p in r)
            for r in restricted):
        raise ValueError("배치제한영역이 올바르지 않습니다.")
    layout = snapshot.get("layout")
    if layout is not None and (not isinstance(layout, list) or not 1 <= len(layout) <= 200 or not all(
            isinstance(b, dict) and num(b.get("floors"), 1, 80) and isinstance(b.get("coords"), list) and 3 <= len(b["coords"]) <= 500
            and all(isinstance(p, list) and len(p) == 2 and all(num(v, -1e8, 1e8) for v in p) for p in b["coords"])
            # 결과 안의 층수만 고쳐 다시 평가할 때(M2-30)는 동마다 층당 세대수·동타입을 함께 준다
            and (b.get("units") is None or num(b["units"], 1, 16)) and (b.get("shape") is None or b["shape"] in (*SHAPES, *CUSTOM_IDS))
            for b in layout)):
        raise ValueError("배치안(동 외곽선·층수)이 올바르지 않습니다.")
    open_spaces = snapshot.get("openSpaces") or []
    if not isinstance(open_spaces, list) or len(open_spaces) > 20 or not all(
            isinstance(r, list) and 3 <= len(r) <= 500 and all(isinstance(p, list) and len(p) == 2 and all(num(v, -1e8, 1e8) for v in p) for p in r)
            for r in open_spaces):
        raise ValueError("인접공지영역이 올바르지 않습니다.")
    roads = snapshot.get("roads") or []
    if not isinstance(roads, list) or (roads and len(roads) != len(local)) or not all(num(v, 0, 100) for v in roads):
        raise ValueError("인접도로 폭이 올바르지 않습니다.")
    # 경사대지(M2-31): 대지 꼭짓점별 지반고(m, 빈 값 null)와 인접대지 평균 지반고. 한 곳도 없으면 평지로 본다
    terrain = snapshot.get("terrain")
    if terrain is not None:
        lv, adj = (terrain.get("levels"), terrain.get("adj")) if isinstance(terrain, dict) else (None, None)
        if not isinstance(lv, list) or len(lv) != len(local) or not all(v is None or num(v, -500, 9000) for v in lv) \
                or not (adj is None or num(adj, -500, 9000)):
            raise ValueError("지반고(꼭짓점별 -500~9000m)가 올바르지 않습니다.")
        terrain = {"levels": lv, "adj": adj} if any(v is not None for v in lv) else None
    app = snapshot.get("settings") or {}
    s = {}
    for k, (name, lo, hi) in LIMITS.items():
        if not num(app.get(k), lo, hi):
            raise ValueError(f"{k} 값이 허용 범위({lo}~{hi})를 벗어났습니다.")
        s[name] = app[k]
    for k in ("min_floors", "max_floors"):
        s[k] = int(s[k])
    if s["min_floors"] > s["max_floors"]:
        raise ValueError("최저층수가 최고층수보다 큽니다.")
    cost = app.get("costPerM2", COST_PER_M2)
    if not num(cost, 50, 2000):
        raise ValueError("costPerM2 값이 허용 범위(50~2000)를 벗어났습니다.")
    s["cost_per_m2"] = cost
    s["north_sunlight"] = bool(app.get("northSunlight"))
    # 정비구역·택지개발지구 등은 정북 대신 정남방향 인접대지경계선 기준으로 할 수 있다(건축법 제61조 제3항, M2-34)
    s["sunlight_south"] = bool(app.get("sunlightSouth"))
    if app.get("buildingKind") not in KINDS:
        raise ValueError("건물종류가 올바르지 않습니다.")
    s["kind"] = app["buildingKind"]
    shapes = app.get("shapes")
    # 나의 동평면(M2-25)은 여러 개(M2-34). 예전 프로젝트는 하나(객체)로 저장돼 있다
    cps = app.get("customPlans", app.get("customPlan"))
    cps = [] if cps is None else [cps] if isinstance(cps, dict) else cps
    if not isinstance(cps, list) or len(cps) > MAX_CUSTOM:
        raise ValueError(f"나의 동평면은 {MAX_CUSTOM}개까지 고를 수 있습니다.")
    if not isinstance(shapes, list) or not (0 if cps else 1) <= len(shapes) <= len(SHAPES) or not all(
            isinstance(t, dict) and t.get("shape") in SHAPES and num(t.get("unitsPerFloor"), 2, 8) for t in shapes) \
            or len({t["shape"] for t in shapes}) != len(shapes):
        raise ValueError("동타입을 하나 이상, 층당 세대수 2~8로 고르세요.")
    s["shapes"] = [{"shape": t["shape"], "units_per_floor": int(t["unitsPerFloor"])} for t in shapes]
    mix = app.get("unitMix")
    if not isinstance(mix, list) or not 1 <= len(mix) <= 10 or not all(
            isinstance(m, dict) and num(m.get("area"), 15, 149) and num(m.get("ratio"), 0.01, 100) for m in mix) \
            or len({m["area"] for m in mix}) != len(mix) or abs(sum(m["ratio"] for m in mix) - 100) > 0.01:
        raise ValueError("세대타입 면적(15~149㎡)과 비율(합계 100%)을 확인하세요.")
    s["mix"] = [{"area": m["area"], "ratio": m["ratio"]} for m in mix]
    s["custom"] = []  # 나의 동평면: 앱이 원점 중심·장축 = x 로 맞춰 보낸 외곽선(m)과 층당 세대수
    for i, cp in enumerate(cps):
        ring = cp.get("coords") if isinstance(cp, dict) else None
        if not isinstance(ring, list) or not 3 <= len(ring) <= 300 or not all(
                isinstance(p, list) and len(p) == 2 and all(num(v, -300, 300) for v in p) for p in ring) \
                or not num(cp.get("unitsPerFloor"), 1, 16) or not 30 <= Polygon(ring).buffer(0).area <= 5000:
            raise ValueError("나의 동평면(외곽선 30~5,000㎡, 층당 세대수 1~16)을 확인하세요.")
        s["custom"].append({"shape": CUSTOM_IDS[i], "coords": ring, "units_per_floor": int(cp["unitsPerFloor"]),
                            "name": str(cp.get("name") or "나의 동평면")[:60]})
    p = snapshot.get("parking")
    if p is None:
        s["parking"] = SPECIAL_CITY
    elif not isinstance(p, dict) or not all(num(p.get(k), lo, hi) for k, lo, hi in (
            ("a85", 30, 200), ("aOver", 30, 200), ("unit", 0.1, 3), ("unitSmall", 0.1, 3), ("f", 1, 2), ("fSmall", 1, 2))):
        raise ValueError("주차 기준이 올바르지 않습니다.")
    else:
        s["parking"] = {"a85": p["a85"], "a_over": p["aOver"], "unit": p["unit"], "unit_small": p["unitSmall"], "f": p["f"], "f_small": p["fSmall"],
                        "label": str(p.get("label", ""))[:200]}
    return {"site": local, "roads": roads, "restricted": restricted, "open_spaces": open_spaces, "neighbors": neighbors,
            "layout": [{"coords": b["coords"], "floors": int(b["floors"]), **({"units": int(b["units"])} if b.get("units") is not None else {}),
                        **({"shape": b["shape"]} if b.get("shape") else {})} for b in layout] if layout else None, "zone": str(snapshot.get("zone", ""))[:40], "settings": s,
            "terrain": terrain}


def kind_for(want: str, floors: int, gfa_one: float):
    """건물종류 판정(건축법 시행령 별표1): 아파트 = 주택 5개 층 이상, 다세대 = 4개 층 이하·동당 660㎡ 이하.
    맞지 않으면 None(그 안은 버린다)."""
    multi_ok = floors <= 4 and gfa_one <= 660
    if want == "auto":
        return "apartment" if floors >= 5 else "multi_family" if multi_ok else None
    if want == "apartment":
        return want if floors >= 5 else None
    if want == "multi_family":
        return want if multi_ok else None
    return want  # 오피스텔: 층수 제한 없음


def plan(req: dict) -> dict:
    s = req["settings"]
    ring = req["site"]
    site = Polygon(ring).buffer(0)
    if site.is_empty or site.area < 50:
        return {"status": "needs_check", "reason": "대지 형상이 올바르지 않거나 너무 작습니다.", "results": []}

    # 인접도로: 변 i = ring[i] → ring[i+1]. 폭 4m 미만이면 건축선을 도로 중심에서 2m 까지 물린다(건축법 제46조).
    edges = [(LineString([ring[i], ring[(i + 1) % len(ring)]]), w) for i, w in enumerate(req.get("roads") or []) if w > 0]
    for line, w in edges:
        if w < 4:
            site = site.difference(line.buffer((4 - w) / 2, cap_style="flat"))
    gross_area = Polygon(ring).buffer(0).area
    site_area = site.area  # 실사용 대지면적(건축선 후퇴 부분 제외). 건폐·용적은 이 면적 기준

    residential = "주거" in req.get("zone", "") and "준주거" not in req.get("zone", "")
    avg_area = sum(m["area"] * m["ratio"] for m in s["mix"]) / 100
    base = site.buffer(-s["setback"], join_style="mitre")
    if req.get("restricted"):
        base = base.difference(unary_union([Polygon(r).buffer(0) for r in req["restricted"]]))
    # 정북일조·채광사선은 도로·공원 등 공지 건너편(공동주택은 공지 양쪽 경계선의 중심선)까지를 대지로 본다
    # (건축법 시행령 제86조 제6항, 2026. 10. 6 시행 원문 확인).
    ext_half = unary_union([site] + [line.buffer(w / 2, cap_style="flat") for line, w in edges])
    ext_full = unary_union([site] + [line.buffer(w, cap_style="flat") for line, w in edges])
    for o in (Polygon(r).buffer(0) for r in req.get("open_spaces") or []):
        if o.is_empty or o.distance(site) > 1:
            continue  # 대지에 붙지 않은 공지는 경계선을 옮기지 않는다
        # shortcut: 임의 모양 공지의 '중심선'은 대지에서 (공지의 가장 먼 점까지 거리)/2 안쪽으로 근사. 띠 모양 공지에서 정확하고, 굽은 공지는 실제와 다를 수 있다
        depth = max(site.distance(shapely.Point(c)) for c in o.exterior.coords)
        ext_half = ext_half.union(o.intersection(site.buffer(depth / 2)))
        ext_full = ext_full.union(o)
    zone = req.get("zone", "")
    # 채광사선: 공동주택은 창 있는 벽면에서 직각으로 인접대지경계선까지 높이의 1/2(근린상업·준주거 1/4) 이상 떨어져야 한다.
    # 일반·중심상업지역은 제외(시행령 제86조 제3항, 원문 확인 필요). 창은 장축 앞뒤 벽에만 있다고 본다.
    light_div = None if zone in ("일반상업지역", "중심상업지역") else 4 if zone in ("근린상업지역", "준주거지역") else 2
    max_gfa = site_area * s["far"] / 100
    max_fp = site_area * s["bcr"] / 100

    # 경사대지(M2-31, 건축법 시행령 제119조, 2026. 10. 6 시행 원문 확인):
    # 제2항: 건축물 높이의 지표면 = 건물 둘레가 접하는 지표면 높이를 수평거리로 가중평균한 수평면(고저차 3m 초과면 3m 이내마다 따로 정함)
    # 제1항 제5호 나목: 정북일조·채광(법 제61조) 높이는 대지와 인접대지 지표면의 평균 수평면에서 잰다.
    #   다만 채광(제61조 제2항)은 대지가 인접대지보다 낮으면 대지 지표면에서 잰다.
    terrain = req.get("terrain")
    if terrain:
        known = [(xy, z) for xy, z in zip(ring, terrain["levels"]) if z is not None]
        KP, KZ = np.array([p for p, _ in known], float), np.array([z for _, z in known], float)

        def ground_along(coords):
            """닫힌 외곽선을 1m 간격으로 따라가며 지반고(입력한 꼭짓점 값의 역거리 제곱 보간). 반환: (평균, 고저차)
            shortcut: 꼭짓점 몇 개의 보간이라 대지 안의 굴곡은 모른다. 지형 자료(DEM)를 받게 되면 바꾼다."""
            line = LineString(list(coords) + [coords[0]])
            n = max(8, int(line.length))
            P = np.array([line.interpolate(i / n, normalized=True).coords[0] for i in range(n)])
            d2 = ((P[:, None] - KP[None]) ** 2).sum(-1)
            w = 1 / np.maximum(d2, 1e-6)
            z = (w * KZ).sum(1) / w.sum(1)
            return float(z.mean()), float(z.max() - z.min())

        site_g, _ = ground_along(ring)
        adj_g = site_g if terrain["adj"] is None else terrain["adj"]
        ref_n = (site_g + adj_g) / 2
        ref_l = site_g if site_g < adj_g else ref_n
    site_dz = (site_g - ref_n, site_g - ref_l) if terrain else (0.0, 0.0)

    def level(coords):
        """동의 지반고와 정북일조·채광 높이에 더할 값(m): (지반고, 북 기준 차, 채광 기준 차, 둘레 고저차). 평지면 모두 0."""
        if not terrain:
            return 0.0, 0.0, 0.0, 0.0
        g, spread = ground_along(coords)
        return g, g - ref_n, g - ref_l, spread

    def buildable(f: int, ang: int, kind: str, dn: float = 0.0, dl: float = 0.0):
        """f층 동이 놓일 수 있는 영역: 대지안의 공지·배치제한 + 정북일조 + 채광사선.
        dn·dl: 경사대지에서 동 지반고와 정북일조·채광 기준면의 차(m). 0.5m 단위로 묶어 영역을 다시 쓴다."""
        hn = f * s["floor_height"] + round(dn * 2) / 2  # 차만 0.5m 로 묶는다: 지반고가 모두 같으면 평지와 결과가 같다
        hl = f * s["floor_height"] + round(dl * 2) / 2
        key = (hn, hl, ang, kind == "officetel")
        if key not in cache:
            area = base
            ext = ext_full if kind == "officetel" else ext_half
            if residential and s["north_sunlight"]:
                # 정북일조: 높이 10m 이하 부분 1.5m, 10m 초과 부분 그 높이의 1/2 이상 띄운다(시행령 제86조 제1항, 서울 건축조례 제35조 제1항,
                # 2026-11-04 원문 확인). 수직 매스라 최상단 높이 hn 이 정한다. 정남 기준이면 남쪽 경계에서 같은 거리를 띄운다.
                d = 1.5 if hn <= 10 else hn / 2
                area = area.intersection(affinity.translate(ext, 0, d if s.get("sunlight_south") else -d))
            if light_div and kind != "officetel" and hl > 0:
                d, r = hl / light_div, math.radians(ang)
                nx, ny = -math.sin(r) * d, math.cos(r) * d  # 장축에 직각
                area = area.intersection(affinity.translate(ext, nx, ny)).intersection(affinity.translate(ext, -nx, -ny))
            cache[key] = (area, prep(area))
        return cache[key]

    def terrain_metrics(lv):
        """결과에 남길 경사대지 정보: 기준면과, 둘레 고저차가 3m 를 넘는 동(제119조 제2항은 3m 이내마다 지표면을 따로 정한다)."""
        if not terrain:
            return {}
        return {"terrain": {"site": round(site_g, 2), "adj": round(adj_g, 2), "ref_north": round(ref_n, 2), "ref_light": round(ref_l, 2)},
                "terrain_notes": [f"{i}동: 둘레 고저차 {l[3]:.1f}m(3m 초과). 법은 3m 이내마다 지표면을 따로 정하나, 여기서는 둘레 전체 가중평균으로 근사"
                                  for i, l in enumerate(lv, 1) if l[3] > 3]}

    def spacing_caps(slabs, ang):
        """동마다 앞뒤(장축에 직각)로 마주 보는 동과의 간격이 허용하는 최고 층수(인동거리 = 계수 × 높이).
        동을 장축에 직각으로 ±1km 민 띠(꼭짓점들의 볼록 껍질)에 걸리는 동 중 가장 가까운 동까지의 거리로 정한다.
        큰 대지에서 동이 많아도 빠르도록 모든 동을 한 번에 공간 색인으로 찾는다."""
        if s["spacing_ratio"] == 0:
            return [10 ** 6] * len(slabs)
        r = math.radians(ang)
        off = np.array([-math.sin(r) * 1000, math.cos(r) * 1000])
        arr = np.array(slabs, dtype=object)
        sweeps = shapely.convex_hull(shapely.multipoints(
            [np.vstack([c, c + off, c - off]) for c in (np.asarray(b.exterior.coords) for b in slabs)]))
        i, j = shapely.STRtree(arr).query(sweeps, predicate="intersects")
        i, j = i[i != j], j[i != j]
        gap = np.full(len(slabs), np.inf)
        np.minimum.at(gap, i, shapely.distance(arr[i], arr[j]))
        return [int(g / (s["spacing_ratio"] * s["floor_height"]) + 1e-9) if np.isfinite(g) else 10 ** 6 for g in gap]

    def window_caps(polys, angs, depth, lv, kind):
        """옆 창 벽(L·T·Y 날개 등)이 허용하는 동마다의 최고 층수(M2-47).
        인동간격: 옆 창 벽에서 직각방향으로 마주 보는 동까지 거리 ≥ 계수 × 두 동 중 높은 쪽 높이(법제처 해석례 19-0609: 양쪽 높이 기준)
        → 두 동 모두 거리 ÷ (계수 × 층고) 층 이하. 채광사선: 옆 창 벽에서 인접대지경계선까지 거리 × (2 또는 4) ≥ 높이."""
        caps = [10 ** 6] * len(polys)
        if s["spacing_ratio"] > 0:
            for i, j, d in window_gaps(polys, angs, depth):
                c = int(d / (s["spacing_ratio"] * s["floor_height"]) + 1e-9)
                caps[i], caps[j] = min(caps[i], c), min(caps[j], c)
        if light_div and kind != "officetel":
            for i, (p, ang, l) in enumerate(zip(polys, angs, lv)):
                d = window_edge(p, ang, ext_half, depth)
                if math.isfinite(d):
                    caps[i] = min(caps[i], max(0, int((d * light_div - round(l[2] * 2) / 2) / s["floor_height"] + 1e-9)))
        return caps

    cache = {}
    if req.get("layout"):
        return evaluate(req["layout"], s, site, gross_area, site_area, base, avg_area, max_gfa, buildable, spacing_caps, req.get("neighbors") or [],
                        level, terrain_metrics, site_g if terrain else 0.0, window_caps)
    # 용도지역 건축제한(M2-47): '추천'은 법이 허용하는 것만 만든다. 건물종류를 직접 고르면 계산하고 앱 법규 검토가 경고한다
    # (지구단위계획구역은 건축제한을 완화할 수 있어서 막지 않는다).
    use = ZONE_USE.get(zone)
    if use and s["kind"] == "auto":
        if use == "none":
            return {"status": "needs_check", "results": [],
                    "reason": f"{zone}에는 공동주택(아파트·연립·다세대)을 지을 수 없습니다(국토계획법 시행령 제71조·별표). 건물종류를 직접 고르면 계산은 합니다."}
        # 아파트 = 주택으로 쓰는 층 5개 이상(건축법 시행령 별표1) → 아파트가 안 되면 4층 이하. 녹지·관리지역도 4층 이하.
        # 다세대는 동당 660㎡ 이하라 층을 낮춰야 들어가는 동이 많아 1층부터 본다(660㎡ 넘는 연립주택은 아직 결과 종류에 없다)
        s = {**s, "max_floors": min(s["max_floors"], 4), "min_floors": 1}
    cands = []
    # '추천'(건물종류 auto)이면 고르지 않은 판상·타워형도 층당 4세대로 함께 시도해 안을 다양하게 한다(원본도 다른 형태를 섞는다).
    # 복도식은 소형 세대용이라 사용자가 고른 경우에만 쓴다.
    picked_shapes = {t["shape"] for t in s["shapes"]}
    extra = [{"shape": sh, "units_per_floor": 4} for sh in ("slab_I", "slab_L", "tower_T", "tower_Y")
             if s["kind"] == "auto" and sh not in picked_shapes]
    for t in s["shapes"] + extra + s.get("custom", []):
        upf = t["units_per_floor"]
        tmpl = Polygon(t["coords"]).buffer(0) if "coords" in t else footprint(t["shape"], avg_area, upf)
        fp_one = tmpl.area
        depth = tmpl.bounds[3] - tmpl.bounds[1]
        wdepth = CORRIDOR_DEPTH if t["shape"].startswith("corridor") else SLAB_DEPTH  # 이보다 긴 옆 벽은 창이 난다고 본다
        for floors in range(s["max_floors"], s["min_floors"] - 1, -1):
            kind = kind_for(s["kind"], floors, fp_one * floors)
            if not kind:
                continue
            # 다세대주택은 4층·동당 660㎡ 를 넘을 수 없으므로 층을 올릴 때도 이 안에서만 올린다.
            top = min(4, int(660 // fp_one)) if kind == "multi_family" else s["max_floors"]
            # 인동거리가 0인 지역(일반·중심상업)도 앞뒤 동이 붙지 않게 옆 동 간격만큼은 띄운다.
            pitch = depth + max(s["spacing_ratio"] * floors * s["floor_height"], s["side_gap"])
            # 옆 창 벽이 있는 동타입은 같은 줄 옆 동과의 간격도 인동거리만큼 띄운다(M2-47)
            gap = row_gap(tmpl, wdepth, s["spacing_ratio"] * floors * s["floor_height"], s["side_gap"])
            for ang in ANGLES:
                # 경사대지면 대지 평균 지반고 기준으로 놓아 보고(동마다는 아래 tcap 에서 다시 본다)
                slabs = pack(buildable(floors, ang, kind, *site_dz)[0], ang, tmpl, pitch, gap)
                k = min(len(slabs), int(max_gfa // (fp_one * floors)), int(max_fp // fp_one))
                if k == 0:
                    continue
                slabs = slabs[:k]
                # 동별 층수: 그 자리에서 정북일조·채광사선·인동거리가 허용하는 만큼(최고층수·용적률 한도 안에서) 한 층씩 고르게 올린다.
                # 같은 층수 안도 함께 후보로 둔다(올린 안만 두면 대부분 최고층수로 몰려 안이 다양하지 않다).
                if terrain:
                    # 경사대지: 동마다 지반고가 달라 정북일조·채광 한도가 다르다. 위에서부터 그 자리에 맞는 층수를 찾고,
                    # 시작 층수를 넘으면 낮추며, 최저층수(아파트는 5층) 아래로 내려가야 하는 동은 뺀다.
                    lv = [level(b.exterior.coords[:-1]) for b in slabs]
                    tcap = [next((f for f in range(top, 0, -1) if buildable(f, ang, kind, l[1], l[2])[1].contains(b)), 0) for b, l in zip(slabs, lv)]
                    lo = max(s["min_floors"], 5 if kind == "apartment" else 1)
                    keep = [i for i in range(k) if tcap[i] >= lo]
                    slabs, lv, tcap, k = [slabs[i] for i in keep], [lv[i] for i in keep], [tcap[i] for i in keep], len(keep)
                    if k == 0:
                        continue
                    start = [min(floors, c) for c in tcap]
                    caps = [min(sc, c) for c, sc in zip(tcap, spacing_caps(slabs, ang))]
                else:
                    lv = [(0.0, 0.0, 0.0, 0.0)] * k
                    start = [floors] * k
                    caps = [min(sc, max(f for f in range(floors, top + 1) if buildable(f, ang, kind)[1].contains(b)))
                            for b, sc in zip(slabs, spacing_caps(slabs, ang))]
                # 옆 창 벽 방향의 인동간격·채광사선(M2-47): 다른 줄의 동·대지 경계를 향한 옆 창 때문에 층을 낮추고,
                # 최저층수(아파트는 5층) 아래로 내려가야 하는 동은 뺀다
                wc = window_caps(slabs, [ang] * k, wdepth, lv, kind)
                if min(wc) < 10 ** 6:
                    caps = [min(c, w) for c, w in zip(caps, wc)]
                    lo = max(s["min_floors"], 5 if kind == "apartment" else 1)
                    keep = [i for i in range(k) if caps[i] >= lo]
                    slabs, lv, caps, k = [slabs[i] for i in keep], [lv[i] for i in keep], [caps[i] for i in keep], len(keep)
                    start = [min(start[i], c) for i, c in zip(keep, caps)]
                    if k == 0:
                        continue
                raised, gfa = list(start), fp_one * sum(start)
                grew = True
                while grew:
                    grew = False
                    for i in range(k):
                        if raised[i] < caps[i] and gfa + fp_one <= max_gfa:
                            raised[i] += 1
                            gfa += fp_one
                            grew = True
                for fl in {tuple(start), tuple(raised)}:
                    gfa = fp_one * sum(fl)
                    fp = fp_one * k
                    households = upf * sum(fl)
                    mix = split_mix(households, s["mix"])
                    cands.append({
                        "shape": t["shape"],
                        "building_type": kind,
                        "angle": ang,
                        "floors": max(fl),
                        "height": round(max(fl) * s["floor_height"], 2),
                        "building_count": k,
                        "footprint_m2": round(fp, 2),
                        "gfa_m2": round(gfa, 2),
                        "far": round(gfa / site_area * 100, 2),
                        "bcr": round(fp / site_area * 100, 2),
                        "households": households,
                        "metrics": {
                            "site_area_m2": round(gross_area, 2),
                            "net_site_area_m2": round(site_area, 2),
                            "parking": parking(kind, mix, gfa, s.get("parking", SPECIAL_CITY)),
                            "parking_rule": s.get("parking", SPECIAL_CITY)["label"],
                            "cost_kkrw": round(gfa * s.get("cost_per_m2", COST_PER_M2) * 10),
                            "cost_per_m2": s.get("cost_per_m2", COST_PER_M2),
                            "min_floors": min(fl),
                            "avg_floors": round(sum(fl) / k, 1),
                            "floor_height": s["floor_height"],
                            "units_per_floor": upf,
                            **({"shape_name": t["name"]} if "name" in t else {}),
                            "mix": mix,
                            **terrain_metrics(lv),
                        },
                        "buildings": [{"coords": [list(map(lambda v: round(v, 3), xy)) for xy in b.exterior.coords[:-1]],
                                       "floors": f, "shape": t["shape"], **({"ground": round(l[0], 2)} if terrain else {})}
                                      for b, f, l in zip(slabs, fl, lv)],
                    })

    if not cands:
        return {"status": "needs_check", "reason": "조건을 만족하는 배치가 없습니다. 이격거리·인동거리·건물종류를 바꿔 보세요.", "results": []}

    # 동타입·동수·층수 조합마다 용적률이 가장 높은 방향 하나만 남긴다. 방향만 다른 같은 안이 여러 개 나오지 않게 한다.
    best = {}
    for r in cands:
        k = (r["shape"], r["building_count"], r["floors"])
        if k not in best or r["far"] > best[k]["far"]:
            best[k] = r
    ranked = sorted(best.values(), key=lambda r: (-r["far"], r["building_count"]))
    # 고른 동타입마다 가장 좋은 안 하나는 꼭 넣고, 나머지는 용적률 순으로 채운다.
    picked = list({r["shape"]: r for r in reversed(ranked)}.values())[:10]
    picked += [r for r in ranked if r not in picked][:10 - len(picked)]
    picked.sort(key=lambda r: (-r["far"], r["building_count"]))
    # 위도: EPSG:5179 의 y 로 근사(원점 위도 38°, 1° ≈ 110.95km). 한반도 밖 시험 좌표는 범위로 묶는다.
    lat = min(39.0, max(33.0, 38 + (site.centroid.y - 2_000_000) / 110_950))
    for i, r in enumerate(picked, 1):
        r["idx"] = i
        r["metrics"].update(sunlight(r["buildings"], r["metrics"]["units_per_floor"], s["floor_height"], lat, req.get("neighbors") or [], site_g if terrain else 0.0))
    return {"status": "done", "site_area_m2": round(site_area, 2), "results": picked}


def long_axis(p: Polygon) -> int:
    """동의 장축 방향(도, 0~179). 최소 외접 사각형의 긴 변으로 본다."""
    c = list(p.minimum_rotated_rectangle.exterior.coords)
    e = max(((c[i], c[i + 1]) for i in range(2)), key=lambda ab: math.dist(*ab))
    return int(round(math.degrees(math.atan2(e[1][1] - e[0][1], e[1][0] - e[0][0])))) % 180


def evaluate(layout, s, site, gross_area, site_area, base, avg_area, max_gfa, buildable, spacing_caps, neighbors,
             level=lambda c: (0.0, 0.0, 0.0, 0.0), terrain_metrics=lambda lv: {}, base0=0.0, window_caps=None) -> dict:
    """사용자 배치안(CAD 에서 불러온 동 외곽선·층수)을 배치를 바꾸지 않고 평가한다.
    동마다 대지안의 공지·배치제한영역, 정북일조·채광사선(장축 기준), 인동거리를 보고, 전체로 용적률·건폐율·최고층수 한도를 본다.
    동마다 층당 세대수(units)를 주면 그 값을 쓴다(AI 결과의 층수만 고친 경우).
    shortcut: units 가 없으면 세대수는 동 바닥면적 ÷ (평균 전용면적 × 공용 포함 계수)로 근사한다."""
    polys = [Polygon(b["coords"]).buffer(0) for b in layout]
    fl = [b["floors"] for b in layout]
    upfs = [b.get("units") or max(1, round(p.area / (avg_area * GROSS_FACTOR))) for b, p in zip(layout, polys)]
    fp = sum(p.area for p in polys)
    gfa = sum(p.area * f for p, f in zip(polys, fl))
    kind = kind_for(s["kind"], max(fl), max(p.area * f for p, f in zip(polys, fl))) or "apartment"
    checks = []
    lv = [level(p.exterior.coords[:-1]) for p in polys]  # 경사대지: 동 지반고와 기준면 차(평지면 0)
    for i, (p, f, l) in enumerate(zip(polys, fl, lv), 1):
        ang = long_axis(p)
        if not base.buffer(0.01).contains(p):
            checks.append(f"{i}동: 대지안의 공지({s['setback']}m)·배치제한영역 밖으로 나감")
        elif not buildable(f, ang, kind, l[1], l[2])[0].buffer(0.01).contains(p):
            checks.append(f"{i}동: {f}층이면 {'정남' if s.get('sunlight_south') else '정북'}일조·채광사선 기준을 넘음")
        cap = spacing_caps(polys, ang)[i - 1]
        if f > cap:
            checks.append(f"{i}동: 인동거리 기준으로는 {cap}층까지")
    if window_caps:
        # 옆 창 벽(동 깊이 11m 보다 긴 옆 벽에 창이 난다고 본다, M2-47)
        for i, (f, c) in enumerate(zip(fl, window_caps(polys, [long_axis(p) for p in polys], SLAB_DEPTH, lv, kind)), 1):
            if f > c:
                checks.append(f"{i}동: 옆으로 난 창(긴 옆 벽) 방향 인동간격·채광사선 기준으로는 {c}층까지")
    far, bcr = gfa / site_area * 100, fp / site_area * 100
    if far > s["far"] + 1e-6:
        checks.append(f"용적률 {far:.1f}%가 한도 {s['far']}%를 넘음")
    if bcr > s["bcr"] + 1e-6:
        checks.append(f"건폐율 {bcr:.1f}%가 한도 {s['bcr']}%를 넘음")
    if max(fl) > s["max_floors"]:
        checks.append(f"최고 {max(fl)}층이 설정한 최고층수 {s['max_floors']}층을 넘음")
    households = sum(u * f for u, f in zip(upfs, fl))
    mix = split_mix(households, s["mix"])
    upf = max(1, round(sum(upfs) / len(upfs)))
    angs = [(long_axis(p) + 90) % 180 - 90 for p in polys]  # 화면의 '동 방향'과 같은 -90~89°(양수 = 동쪽)
    r = {"idx": 1, "shape": None, "building_type": kind, "angle": max(set(angs), key=angs.count), "floors": max(fl), "height": round(max(fl) * s["floor_height"], 2),
         "building_count": len(polys), "footprint_m2": round(fp, 2), "gfa_m2": round(gfa, 2), "far": round(far, 2), "bcr": round(bcr, 2),
         "households": households,
         "metrics": {"site_area_m2": round(gross_area, 2), "net_site_area_m2": round(site_area, 2),
                     "parking": parking(kind, mix, gfa, s.get("parking", SPECIAL_CITY)), "parking_rule": s.get("parking", SPECIAL_CITY)["label"],
                     "cost_kkrw": round(gfa * s.get("cost_per_m2", COST_PER_M2) * 10), "cost_per_m2": s.get("cost_per_m2", COST_PER_M2),
                     "min_floors": min(fl), "avg_floors": round(sum(fl) / len(fl), 1), "floor_height": s["floor_height"],
                     "units_per_floor": upf, "mix": mix, "checks": checks, "layout_import": True,
                     "units_given": all(b.get("units") for b in layout), **terrain_metrics(lv)},
         "buildings": [{"coords": [[round(x, 3), round(y, 3)] for x, y in p.exterior.coords[:-1]], "floors": f, **({"shape": b["shape"]} if b.get("shape") else {}),
                        **({"ground": round(l[0], 2)} if terrain_metrics(lv) else {})}
                       for b, p, f, l in zip(layout, polys, fl, lv)]}
    shapes = {b.get("shape") for b in layout}
    if len(shapes) == 1 and None not in shapes:
        r["shape"] = shapes.pop()
        r["metrics"].update({"shape_name": c["name"] for c in s.get("custom", []) if c["shape"] == r["shape"]})
    lat = min(39.0, max(33.0, 38 + (site.centroid.y - 2_000_000) / 110_950))
    r["metrics"].update(sunlight(r["buildings"], upf, s["floor_height"], lat, neighbors, base0))
    return {"status": "done", "site_area_m2": round(site_area, 2), "results": [r]}


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stdin.reconfigure(encoding="utf-8")
    req = json.load(sys.stdin)
    if "--app" in sys.argv:  # 앱 snapshot(카멜 표기)을 받아 검증부터: /api/evaluate 의 바로 계산(M2-32)
        try:
            req = from_app(req)
        except ValueError as e:
            json.dump({"error": str(e)}, sys.stdout, ensure_ascii=False)
            sys.exit(2)
    json.dump(plan(req), sys.stdout, ensure_ascii=False)
