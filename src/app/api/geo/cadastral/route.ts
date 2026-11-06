import { withLog } from "@/lib/eventlog";
import { requireUser } from "@/lib/supabase/server";
import { toLocal } from "@/lib/geo";
import { getFeatures, siteBox } from "@/lib/vworld";

type Pt = [number, number];
const PAGES = 3; // shortcut: 1,000필지씩 3쪽(3,000필지)까지. 도심에서 넘치면 바깥쪽 일부가 빠지고 truncated 로 알린다

// 연속지적도: 대지 둘레 약 200m 안의 필지 경계(EPSG:5179 미터)와 지번. 배치도 DXF 와 같은 좌표라 CAD 에서 겹쳐진다.
async function post(req: Request) {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const { ring } = await req.json().catch(() => ({}));
  const box = siteBox(ring, 0.002);
  if (!box) return Response.json({ error: "대지 좌표가 올바르지 않습니다." }, { status: 400 });
  try {
    const got = [];
    let truncated = false;
    for (let page = 1; page <= PAGES; page++) {
      const f = await getFeatures("LP_PA_CBND_BUBUN", 0, 0, true, box, page);
      got.push(...f);
      if (f.length < 1000) break;
      truncated = page === PAGES;
    }
    const parcels = got.flatMap((f) => {
      if (!f.geometry) return [];
      const g = f.geometry;
      return ((g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]) as Pt[][][])
        .map((poly) => toLocal(poly[0].slice(0, -1)).map(([x, y]) => [Math.round(x * 1000) / 1000, Math.round(y * 1000) / 1000] as Pt))
        .filter((c) => c.length >= 3)
        .map((coords) => ({ jibun: f.properties.jibun ?? "", coords }));
    });
    return Response.json({ parcels, truncated });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export const POST = withLog("geo/cadastral", post);
