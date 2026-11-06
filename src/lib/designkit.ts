// 디자인키트(we099-design-kit JSON) → 나의 동평면 후보. 서버(업데이트 검증)와 화면이 함께 쓴다.
// 쓰는 값: 외곽선·층당 세대수·unitSlots(세대 구성). 층고·층수·회전·반전·코어·면적 값은 쓰지 않는다(프로젝트 설정을 따른다).
import { alignPlan } from "./dxf-import";
import type { Settings } from "./types";

type Pt = [number, number];
export type KitPlan = { key: string; name: string; coords: Pt[]; unitsPerFloor: number; area: number; mix: Settings["unitMix"] | null };
export type DesignKit = { file: string; plans: KitPlan[]; skipped: { name: string; reason: string }[] };

const fin = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const area = (r: Pt[]) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0)) / 2;

/** unitSlots(전용면적 × 층당 세대수) → 세대타입 비율(합계 100, 소수 둘째 자리). 앱 범위(15~149㎡, 10종)를 벗어나면 null. */
export function slotsToMix(slots: unknown): Settings["unitMix"] | null {
  if (!Array.isArray(slots) || !slots.length) return null;
  const by = new Map<number, number>();
  for (const s of slots) {
    if (!fin(s?.exclusiveAreaSqm, 15, 149) || !Number.isInteger(s?.countPerFloor) || s.countPerFloor < 1) return null;
    by.set(s.exclusiveAreaSqm, (by.get(s.exclusiveAreaSqm) ?? 0) + s.countPerFloor);
  }
  if (by.size > 10) return null;
  const total = [...by.values()].reduce((a, b) => a + b, 0);
  const mix = [...by].map(([a, n]) => ({ area: a, ratio: Math.round((n / total) * 10000) / 100 }));
  mix[mix.length - 1].ratio = +(100 - mix.slice(0, -1).reduce((a, m) => a + m.ratio, 0)).toFixed(2); // 반올림 오차는 마지막에
  return mix;
}

/** 키트를 검사해 쓸 수 있는 동평면과 건너뛴 항목(이유)을 돌려준다. 키트 형식이 아니거나 쓸 것이 없으면 Error. */
export function parseDesignKit(raw: unknown): Omit<DesignKit, "file"> {
  const k = raw as { format?: unknown; prototypes?: unknown } | null;
  if (typeof k?.format !== "string" || !k.format.startsWith("we099-design-kit/") || !Array.isArray(k.prototypes) || k.prototypes.length > 500)
    throw new Error("디자인키트 파일(format: we099-design-kit)이 아닙니다.");
  const plans: KitPlan[] = [], skipped: DesignKit["skipped"] = [];
  k.prototypes.forEach((p, i) => {
    const name = String(p?.name ?? p?.id ?? `항목 ${i + 1}`).slice(0, 60);
    const pts = p?.footprint?.points, upf = p?.unitsPerTypicalFloor;
    if (!Array.isArray(pts) || pts.length < 3 || pts.length > 300 || !pts.every((q) => fin(q?.x, -1e5, 1e5) && fin(q?.y, -1e5, 1e5)))
      return skipped.push({ name, reason: "외곽선 좌표가 올바르지 않음" });
    if (!Number.isInteger(upf) || upf < 1 || upf > 16) return skipped.push({ name, reason: "세대가 없거나 층당 16세대 초과(오피스 등)" });
    const coords = alignPlan(pts.map((q: { x: number; y: number }) => [q.x, q.y] as Pt));
    const a = area(coords);
    if (a < 30 || a > 5000 || coords.some(([x, y]) => Math.abs(x) > 300 || Math.abs(y) > 300))
      return skipped.push({ name, reason: `외곽 ${Math.round(a)}㎡ (30~5,000㎡ 만 씀)` });
    plans.push({ key: `${i}:${String(p.id ?? "").slice(0, 80)}`, name, coords, unitsPerFloor: upf, area: a, mix: slotsToMix(p.unitSlots) });
  });
  if (!plans.length) throw new Error("쓸 수 있는 동평면이 없습니다(주거, 외곽 30~5,000㎡, 층당 1~16세대).");
  return { plans, skipped };
}

/** 앱 폴더 designkit/ 의 최신 키트. 없거나 읽지 못하면 null(화면은 고르기 칸을 그리지 않는다). */
export async function fetchDesignKit(): Promise<DesignKit | null> {
  const r = await fetch("/api/designkit", { cache: "no-store" });
  return r.ok ? r.json() : null;
}

/** 새 키트로 바꾼다. 실패하면 서버의 한국어 이유를 담은 Error. */
export async function uploadDesignKit(text: string): Promise<DesignKit> {
  const r = await fetch("/api/designkit", { method: "POST", body: text, headers: { "content-type": "application/json" } });
  const body = await r.json().catch(() => ({ error: "디자인키트를 올리지 못했습니다." }));
  if (!r.ok) throw new Error(body.error ?? "디자인키트를 올리지 못했습니다.");
  window.dispatchEvent(new Event("masslab:designkit")); // 고르기 칸·목록을 다시 읽게(use-store KIT)
  return body;
}
