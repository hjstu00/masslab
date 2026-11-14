// 배치 키트(M2-48): 설계사무소 배치 대안을 규칙으로 담은 JSON(앱 폴더 layoutkit/layoutkit_*.json). 서버(읽기 검증)와 화면이 함께 쓴다.
// 규칙 범위는 엔진 engine/masslab_engine.py 의 layout_rules 와 같다(같이 고친다).
export type LayoutRules = {
  angles?: "south" | "south15" | "view" | "all"; fewest?: boolean; viewFirst?: boolean; openCenter?: number;
  axis?: { width: number; dir: "ns" | "ew" | "view" }; edgeLow?: { from: "all" | "view"; steps: [number, number][] };
  bcrCap?: number; spacingScale?: number;
};
export type LayoutRank = "far" | "view" | "open" | "count";
export type KitStrategy = { id: string; name: string; firm: string; cases: string[]; summary: string; rules: LayoutRules; rank: LayoutRank };
export type LayoutKit = { file: string; date?: string; note?: string; strategies: KitStrategy[] };

const fin = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;
const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
export const RANKS: Record<LayoutRank, string> = { far: "용적률 순", view: "조망 세대 비율 순", open: "건폐율 낮은 순", count: "동 수 적은 순" };

function rules(r: unknown, where: string): LayoutRules {
  if (!r || typeof r !== "object" || Array.isArray(r)) throw new Error(`${where}: 규칙(rules)이 없습니다.`);
  const out: LayoutRules = {};
  for (const [k, v] of Object.entries(r as Record<string, unknown>)) {
    const bad = () => new Error(`${where}: 규칙 ${k} 의 값이 올바르지 않습니다.`);
    if (k === "angles") { if (!["south", "south15", "view", "all"].includes(v as string)) throw bad(); out.angles = v as LayoutRules["angles"]; }
    else if (k === "fewest" || k === "viewFirst") { if (typeof v !== "boolean") throw bad(); out[k] = v; }
    else if (k === "openCenter") { if (!fin(v, 0.05, 0.4)) throw bad(); out.openCenter = v; }
    else if (k === "bcrCap") { if (!fin(v, 10, 60)) throw bad(); out.bcrCap = v; }
    else if (k === "spacingScale") { if (!fin(v, 1, 2)) throw bad(); out.spacingScale = v; }
    else if (k === "axis") {
      const a = v as { width?: unknown; dir?: unknown } | null;
      if (!a || typeof a !== "object" || Object.keys(a).some((x) => x !== "width" && x !== "dir") || !fin(a.width, 10, 60) || !["ns", "ew", "view"].includes(a.dir as string)) throw bad();
      out.axis = { width: a.width as number, dir: a.dir as "ns" | "ew" | "view" };
    } else if (k === "edgeLow") {
      const e = v as { from?: unknown; steps?: unknown } | null;
      if (!e || typeof e !== "object" || Object.keys(e).some((x) => x !== "from" && x !== "steps") || !["all", "view"].includes(e.from as string)
        || !Array.isArray(e.steps) || e.steps.length < 1 || e.steps.length > 4
        || !e.steps.every((x) => Array.isArray(x) && x.length === 2 && fin(x[0], 1, 300) && fin(x[1], 0.1, 1))) throw bad();
      out.edgeLow = { from: e.from as "all" | "view", steps: (e.steps as [number, number][]).map(([d, r]) => [d, r] as [number, number]).sort((a, b) => a[0] - b[0]) };
    } else throw new Error(`${where}: 모르는 규칙 ${k} 입니다.`);
  }
  return out;
}

/** 키트를 검사해 전략 목록을 돌려준다. 형식이 아니거나 규칙이 틀리면 한국어 Error. */
export function parseLayoutKit(raw: unknown): Omit<LayoutKit, "file"> {
  const k = raw as { format?: unknown; date?: unknown; note?: unknown; strategies?: unknown } | null;
  if (typeof k?.format !== "string" || !k.format.startsWith("masslab-layout-kit/") || !Array.isArray(k.strategies) || k.strategies.length > 50)
    throw new Error("배치 키트 파일(format: masslab-layout-kit)이 아닙니다.");
  const ids = new Set<string>();
  const strategies = k.strategies.map((s, i): KitStrategy => {
    const id = str(s?.id, 60), where = `전략 ${id || i + 1}`;
    if (!id || ids.has(id)) throw new Error(`${where}: id 가 없거나 겹칩니다.`);
    ids.add(id);
    if (!(s?.rank in RANKS)) throw new Error(`${where}: rank 는 far·view·open·count 중 하나입니다.`);
    return { id, name: str(s.name, 60) || id, firm: str(s.firm, 30), cases: Array.isArray(s.cases) ? s.cases.map((c: unknown) => str(c, 200)).filter(Boolean).slice(0, 6) : [],
      summary: str(s.summary, 300), rules: rules(s.rules, where), rank: s.rank as LayoutRank };
  });
  if (!strategies.length) throw new Error("배치 키트에 전략이 없습니다.");
  return { date: str(k.date, 20) || undefined, note: str(k.note, 500) || undefined, strategies };
}

/** 앱 폴더 layoutkit/ 의 최신 키트. 없거나 읽지 못하면 null(설정 탭은 안내만 보인다). */
export async function fetchLayoutKit(): Promise<LayoutKit | null> {
  const r = await fetch("/api/layoutkit", { cache: "no-store" });
  return r.ok ? r.json() : null;
}

/** 조망 대상 변이 있어야 제대로 계산되는 전략인지 */
export const needsView = (s: Pick<KitStrategy, "rules" | "rank">) =>
  s.rank === "view" || !!s.rules.viewFirst || s.rules.angles === "view" || s.rules.axis?.dir === "view" || s.rules.edgeLow?.from === "view";

/** 규칙 한 줄 요약(화면 표시용) */
export function rulesText(r: LayoutRules): string {
  const t: string[] = [];
  if (r.fewest) t.push("동 수 최소");
  if (r.viewFirst) t.push("조망 변 쪽부터");
  if (r.angles === "south") t.push("정남향");
  else if (r.angles === "south15") t.push("남향 ±15°");
  else if (r.angles === "view") t.push("조망 변과 나란히");
  if (r.openCenter) t.push(`중앙 마당 ${Math.round(r.openCenter * 100)}%`);
  if (r.axis) t.push(`통경축 ${r.axis.width}m(${r.axis.dir === "view" ? "조망 방향" : r.axis.dir === "ns" ? "남북" : "동서"})`);
  if (r.edgeLow) t.push(`${r.edgeLow.from === "view" ? "조망 변" : "경계"} ${r.edgeLow.steps.map(([d, x]) => `${d}m 안 ${Math.round(x * 100)}%`).join("·")}`);
  if (r.bcrCap) t.push(`건폐율 ${r.bcrCap}% 이하`);
  if (r.spacingScale && r.spacingScale !== 1) t.push(`인동거리 ×${r.spacingScale}`);
  return t.join(" · ");
}
