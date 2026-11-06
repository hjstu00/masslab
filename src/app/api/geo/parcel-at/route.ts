import { withLog } from "@/lib/eventlog";
import { requireUser } from "@/lib/supabase/server";
import { getFeatures } from "@/lib/vworld";

// 클릭한 지점의 필지 경계, 용도지역, 토지이용계획 키워드(용도구역·지구단위계획구역 이름).
async function get(req: Request) {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const lon = Number(q.get("lon")), lat = Number(q.get("lat"));
  if (!(lon > 124 && lon < 132 && lat > 33 && lat < 39)) {
    return Response.json({ error: "대한민국 범위 밖의 좌표입니다." }, { status: 400 });
  }
  try {
    const [parcels, zones, areas, plans] = await Promise.all([
      getFeatures("LP_PA_CBND_BUBUN", lon, lat, true),
      getFeatures("LT_C_UQ111", lon, lat, false),
      getFeatures("LT_C_UQ141", lon, lat, false).catch(() => []), // 키워드는 없어도 필지 선택은 되게
      getFeatures("LT_C_UPISUQ161", lon, lat, false).catch(() => []),
    ]);
    const f = parcels[0];
    if (!f?.geometry) return Response.json({ error: "이 위치에서 필지를 찾지 못했습니다." }, { status: 404 });
    // shortcut: 여러 조각으로 된 필지는 첫 조각의 외곽선만 쓴다. 합필(M2) 때 조각 전체를 다룬다.
    const coords = f.geometry.coordinates as number[][][][] | number[][][];
    const outer = (f.geometry.type === "MultiPolygon" ? (coords as number[][][][])[0][0] : (coords as number[][][])[0]) as [number, number][];
    const ring = outer.slice(0, -1);
    return Response.json({
      pnu: f.properties.pnu,
      address: f.properties.addr,
      ring,
      zone: zones[0]?.properties.uname ?? "",
      keywords: [...new Set([...areas.map((f) => f.properties.uname), ...plans.map((f) => f.properties.dgm_nm)].filter(Boolean))],
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export const GET = withLog("geo/parcel-at", get);
