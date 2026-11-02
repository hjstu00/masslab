import "server-only";

// 브이월드 키는 서버에서만 쓴다. 키는 등록한 서비스 URL(domain)에 묶인다.
const KEY = process.env.VWORLD_API_KEY ?? "";
const DOMAIN = process.env.VWORLD_DOMAIN ?? "http://localhost:3000";

export function vworldUrl(base: string, params: Record<string, string>) {
  const u = new URL(base);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  u.searchParams.set("key", KEY);
  u.searchParams.set("domain", DOMAIN);
  return u;
}

// 대지 외곽선(경위도, 한국 범위)을 검사하고 pad(도)만큼 넓힌 BOX 를 돌려준다. 잘못되면 null.
export function siteBox(ring: unknown, pad: number) {
  if (!Array.isArray(ring) || ring.length < 3 || ring.length > 2000
      || !ring.every((p: unknown) => Array.isArray(p) && p.length === 2 && p[0] > 124 && p[0] < 132 && p[1] > 33 && p[1] < 39)) return null;
  const lons = ring.map((p: number[]) => p[0]), lats = ring.map((p: number[]) => p[1]);
  return [Math.min(...lons) - pad, Math.min(...lats) - pad, Math.max(...lons) + pad, Math.max(...lats) + pad];
}

export const wmtsUrl = (z: string, y: string, x: string) =>
  `https://api.vworld.kr/req/wmts/1.0.0/${KEY}/Base/${z}/${y}/${x}.png`;

type Feature = { properties: Record<string, string>; geometry?: { type: string; coordinates: unknown } };

export async function getFeatures(data: string, lon: number, lat: number, geometry: boolean, box?: number[], page = 1): Promise<Feature[]> {
  const res = await fetch(
    vworldUrl("https://api.vworld.kr/req/data", {
      service: "data", request: "GetFeature", data, format: "json", size: box ? "1000" : "10", page: String(page),
      geomFilter: box ? `BOX(${box.join(",")})` : `POINT(${lon} ${lat})`, geometry: String(geometry), attribute: "true", crs: "EPSG:4326",
    }),
    { cache: "no-store" },
  );
  if (!res.ok) throw new Error(`브이월드 응답 오류 ${res.status}`);
  const j = await res.json();
  const r = j.response;
  if (r.status === "NOT_FOUND") return [];
  if (r.status !== "OK") throw new Error(r.error?.text ?? "브이월드 조회 실패");
  return r.result.featureCollection.features as Feature[];
}
