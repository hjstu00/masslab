import { requireUser } from "@/lib/supabase/server";
import { toLocal } from "@/lib/geo";
import { getFeatures } from "@/lib/vworld";

type Pt = [number, number];
const FLOOR_M = 3.3; // 높이 자료가 없는 건물: 지상층수 × 3.3m 로 추정

function inside([x, y]: Pt, ring: Pt[]) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// 대지 주변(약 110m) 기존 건물: 일조 장애물과 3D 표시용. 대지 안 건물은 철거한다고 보고 뺀다.
// 같은 범위의 지면(지적도 지목 공=공원, 천·구·유=하천·구거·유지, 도=도로)도 3D 바닥 표시용으로 함께 돌려준다.
// GIS건물통합정보(LT_C_BLDGINFO)의 높이를 먼저 쓰고(없으면 지상층수 × 3.3m), 거기 없는 건물은 도로명주소 건물(LT_C_SPBD) 층수로 채운다.
async function layer(name: string, box: number[]) {
  const out = [];
  for (let page = 1; page <= 2; page++) { // shortcut: 층마다 2,000동까지. 도심 큰 대지에서 넘치면 일부가 빠질 수 있다
    const got = await getFeatures(name, 0, 0, true, box, page);
    out.push(...got);
    if (got.length < 1000) break;
  }
  return out;
}
const rings = (g: { type: string; coordinates: unknown }) =>
  ((g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]) as Pt[][][]).map((poly) => toLocal(poly[0].slice(0, -1))).filter((c) => c.length >= 3);
const mid = (c: Pt[]): Pt => [c.reduce((a, p) => a + p[0], 0) / c.length, c.reduce((a, p) => a + p[1], 0) / c.length];
export async function POST(req: Request) {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const { ring } = await req.json().catch(() => ({}));
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > 2000
      || !ring.every((p: unknown) => Array.isArray(p) && p.length === 2 && p[0] > 124 && p[0] < 132 && p[1] > 33 && p[1] < 39)) {
    return Response.json({ error: "대지 좌표가 올바르지 않습니다." }, { status: 400 });
  }
  const lons = ring.map((p: Pt) => p[0]), lats = ring.map((p: Pt) => p[1]);
  const pad = 0.0012;
  const box = [Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad];
  try {
    const [info, addr, parcels] = await Promise.all([layer("LT_C_BLDGINFO", box), layer("LT_C_SPBD", box).catch(() => []),
      layer("LP_PA_CBND_BUBUN", box).catch(() => [])]);
    const site = toLocal(ring);
    const found: { coords: Pt[]; height: number; source: "height" | "floors" }[] = [];
    for (const f of info) {
      const h = Number(f.properties.height), fl = Number(f.properties.grnd_flr);
      if (!f.geometry || !(h > 0 || fl > 0)) continue;
      for (const c of rings(f.geometry)) found.push({ coords: c, height: h > 0 ? h : fl * FLOOR_M, source: h > 0 ? "height" : "floors" });
    }
    for (const f of addr) {
      const fl = Number(f.properties.gro_flo_co);
      if (!f.geometry || !(fl > 0)) continue;
      for (const c of rings(f.geometry)) if (!found.some((b) => inside(mid(c), b.coords))) found.push({ coords: c, height: fl * FLOOR_M, source: "floors" });
    }
    const neighbors = found.filter((b) => !inside(mid(b.coords), site)).map((b) => ({
      coords: b.coords.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), height: Math.round(b.height * 10) / 10, source: b.source,
    }));
    const KIND: Record<string, "park" | "water" | "road"> = { 공: "park", 천: "water", 구: "water", 유: "water", 도: "road" };
    const ground = parcels.flatMap((f) => {
      const kind = KIND[f.properties.jibun?.slice(-1) ?? ""];
      if (!kind || !f.geometry) return [];
      return rings(f.geometry).filter((c) => !inside(mid(c), site))
        .map((c) => ({ kind, coords: c.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]) }));
    });
    return Response.json({ neighbors, ground });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
