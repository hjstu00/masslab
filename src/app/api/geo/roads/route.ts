import { withLog } from "@/lib/eventlog";
import { requireUser } from "@/lib/supabase/server";
import { toLocal } from "@/lib/geo";
import { roadWidths } from "@/lib/roads";
import { getFeatures } from "@/lib/vworld";

type Pt = [number, number];

async function post(req: Request) {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const { ring } = await req.json().catch(() => ({}));
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > 2000
      || !ring.every((p: unknown) => Array.isArray(p) && p.length === 2 && p[0] > 124 && p[0] < 132 && p[1] > 33 && p[1] < 39)) {
    return Response.json({ error: "대지 좌표가 올바르지 않습니다." }, { status: 400 });
  }
  const lons = ring.map((p: Pt) => p[0]), lats = ring.map((p: Pt) => p[1]);
  const pad = 0.001; // 약 90~110m: 넓은 도로 건너편까지
  const box = [Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad];
  try {
    const parcels = [];
    for (let page = 1; page <= 3; page++) { // shortcut: 1000개 × 3쪽까지만. 아주 큰 대지는 먼 변의 도로를 놓칠 수 있다
      const got = await getFeatures("LP_PA_CBND_BUBUN", 0, 0, true, box, page);
      parcels.push(...got);
      if (got.length < 1000) break;
    }
    const roads = parcels.filter((f) => f.properties.jibun?.endsWith("도") && f.geometry).flatMap((f) => {
      const g = f.geometry!;
      const polys = (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]) as Pt[][][];
      return polys.map((poly) => toLocal(poly[0]));
    });
    return Response.json({ roads: roadWidths(toLocal(ring), roads) });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export const POST = withLog("geo/roads", post);
