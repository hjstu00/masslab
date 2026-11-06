import { withLog } from "@/lib/eventlog";
import { requireUser } from "@/lib/supabase/server";
import { vworldUrl } from "@/lib/vworld";

type Item = { id: string; address: { parcel?: string; road?: string; bldnm?: string }; point: { x: string; y: string } };

async function search(query: string, category: "parcel" | "road"): Promise<Item[]> {
  const res = await fetch(vworldUrl("https://api.vworld.kr/req/search", {
    service: "search", request: "search", version: "2.0", crs: "EPSG:4326", size: "10", page: "1",
    type: "address", category, format: "json", errorformat: "json", query,
  }), { cache: "no-store" });
  if (!res.ok) throw new Error(`브이월드 응답 오류 ${res.status}`);
  const r = (await res.json()).response;
  if (r.status === "NOT_FOUND") return [];
  if (r.status !== "OK") throw new Error(r.error?.text ?? "주소 검색 실패");
  return r.result.items;
}

// 지번 주소로 먼저 찾고, 없으면 도로명 주소로 찾는다.
async function get(req: Request) {
  if (!(await requireUser())) return Response.json({ error: "로그인이 필요합니다." }, { status: 401 });
  const q = (new URL(req.url).searchParams.get("q") ?? "").trim();
  if (q.length < 2 || q.length > 80) return Response.json({ error: "2~80자로 입력하세요." }, { status: 400 });
  try {
    let items = await search(q, "parcel");
    if (!items.length) items = await search(q, "road");
    // 도로명 검색은 한 필지 안의 건물마다 결과를 따로 준다(같은 id). 고르면 같은 필지이므로 하나만 남긴다.
    items = items.filter((i, k) => items.findIndex((j) => j.id === i.id) === k);
    return Response.json({
      items: items.map((i) => ({
        id: i.id,
        label: i.address.parcel || i.address.road || "",
        sub: [i.address.road, i.address.bldnm].filter(Boolean).join(" · "),
        lon: Number(i.point.x),
        lat: Number(i.point.y),
      })),
    });
  } catch (e) {
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}

export const GET = withLog("geo/search", get);
