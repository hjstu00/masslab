import { requireUser } from "@/lib/supabase/server";
import { getFeatures } from "@/lib/vworld";

// 클릭한 지점의 필지 경계와 용도지역.
export async function GET(req: Request) {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const q = new URL(req.url).searchParams;
  const lon = Number(q.get("lon")), lat = Number(q.get("lat"));
  if (!(lon > 124 && lon < 132 && lat > 33 && lat < 39)) {
    return Response.json({ error: "대한민국 범위 밖의 좌표입니다." }, { status: 400 });
  }
  try {
    const [parcels, zones] = await Promise.all([
      getFeatures("LP_PA_CBND_BUBUN", lon, lat, true),
      getFeatures("LT_C_UQ111", lon, lat, false),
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
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
