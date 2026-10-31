import { requireUser } from "@/lib/supabase/server";
import { toLocal } from "@/lib/geo";
import { getFeatures } from "@/lib/vworld";

type Pt = [number, number];
const FLOOR_M = 3.3; // shortcut: 기존 건물 높이 = 지상층수 × 3.3m. 실제 높이 자료(건축물대장)를 쓰게 되면 바꾼다

function inside([x, y]: Pt, ring: Pt[]) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

// 대지 주변(약 110m) 기존 건물: 일조 장애물과 3D 표시용. 대지 안 건물은 철거한다고 보고 뺀다.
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
    const feats = [];
    for (let page = 1; page <= 2; page++) { // shortcut: 2,000동까지. 도심 큰 대지에서 넘치면 먼 건물부터 빠질 수 있다
      const got = await getFeatures("LT_C_SPBD", 0, 0, true, box, page);
      feats.push(...got);
      if (got.length < 1000) break;
    }
    const site = toLocal(ring);
    const neighbors = feats.flatMap((f) => {
      const floors = Number(f.properties.gro_flo_co);
      if (!f.geometry || !(floors > 0)) return [];
      const g = f.geometry;
      const polys = (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]) as Pt[][][];
      return polys.map((poly) => toLocal(poly[0].slice(0, -1))).filter((c) => c.length >= 3).filter((c) => {
        const mid: Pt = [c.reduce((a, p) => a + p[0], 0) / c.length, c.reduce((a, p) => a + p[1], 0) / c.length];
        return !inside(mid, site);
      }).map((coords) => ({ coords: coords.map(([x, y]) => [Math.round(x * 100) / 100, Math.round(y * 100) / 100]), height: floors * FLOOR_M }));
    });
    return Response.json({ neighbors });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
