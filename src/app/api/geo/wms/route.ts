import { requireUser } from "@/lib/supabase/server";
import { vworldUrl } from "@/lib/vworld";

// 지적도 오버레이. 지도 라이브러리가 보내는 값 중 필요한 것만 받아 전달한다.
export async function GET(req: Request) {
  if (!(await requireUser())) return new Response("login required", { status: 401 });
  const q = new URL(req.url).searchParams;
  const bbox = q.get("BBOX") ?? "";
  const w = Number(q.get("WIDTH")), h = Number(q.get("HEIGHT"));
  if (!/^[-\d.]+(,[-\d.]+){3}$/.test(bbox) || !(w > 0 && w <= 2048 && h > 0 && h <= 2048)) {
    return new Response("bad request", { status: 400 });
  }
  const res = await fetch(vworldUrl("https://api.vworld.kr/req/wms", {
    SERVICE: "WMS", REQUEST: "GetMap", VERSION: "1.3.0", LAYERS: "lp_pa_cbnd_bubun", STYLES: "lp_pa_cbnd_bubun_line",
    CRS: "EPSG:3857", BBOX: bbox, WIDTH: String(w), HEIGHT: String(h), FORMAT: "image/png", TRANSPARENT: "true",
  }));
  if (!res.ok) return new Response(null, { status: res.status });
  return new Response(res.body, { headers: { "content-type": "image/png", "cache-control": "public, max-age=3600" } });
}
