"use client";
import { PenLine, Plus, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { AddressSearch } from "@/components/address-search";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { NumberField } from "@/components/ui/field";
import { Banner } from "@/components/ui/status";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import { getProject, mergeParcels, saveCadFile, saveSettings, saveSite, saveSiteAuto, startRunWith } from "@/lib/data";
import { adjacentOpenParcels, CAD_CRS, insideRing, OPEN_SPACE_JIMOK, ringArea, siteEdges, toLocal, toLonLat, toLonLatFrom } from "@/lib/geo";
import { fetchCadastral } from "@/lib/report";
import { CadPick } from "@/components/cad-pick";
import { DesignKitPick } from "@/components/designkit-pick";
import { LayoutKitPanel, layoutKitText } from "@/components/layoutkit-panel";
import { PlanThumb } from "@/components/plan-thumb";
import { largestPolygon, unitPlanFromDxf } from "@/lib/dxf-import";
import { KINDS, MAX_CUSTOM, SHAPES, type BuildingKind, type CustomPlan, type Settings, type Shape, type Site } from "@/lib/types";
import { parkingRule } from "@/lib/parking";
import { inRedevelopmentZone, spacingOrdinance, ZONE_USE } from "@/lib/law";
import { defaultSettings, ordinanceLimit, ordinanceProvisos, ZONES } from "@/lib/zones";

const SiteMap = dynamic(() => import("@/components/site-map").then((m) => m.SiteMap), {
  ssr: false,
  loading: () => <div className="size-full min-h-[420px] animate-pulse bg-sunken" />,
});

const n1 = (v: number) => v.toLocaleString("ko-KR", { maximumFractionDigits: 1 });
const inRange = (v: number, lo: number, hi: number) => v >= lo && v <= hi;

export default function SetupPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [site, setSite] = useState<Site | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<string>();
  const [note, setNote] = useState<string>();
  const [merge, setMerge] = useState(false);
  const [draw, setDraw] = useState<"site" | "restricted" | "open" | null>(null);
  const [editR, setEditR] = useState(false); // 배치제한영역·인접공지영역 옮기기·꼭짓점 편집
  const [finding, setFinding] = useState(false);
  const [openNote, setOpenNote] = useState<string>();
  const [allRoads, setAllRoads] = useState(6);
  const [autoRoads, setAutoRoads] = useState(false);
  const [crs, setCrs] = useState<keyof typeof CAD_CRS>("EPSG:5186");
  const [picking, setPicking] = useState(false);
  const [running, setRunning] = useState(false);
  const [saveState, setSaveState] = useState<"idle" | "saving" | "saved" | "invalid" | "error">("idle");
  const lastSaved = useRef("");
  const started = useRef(false); // 계산 시작을 두 번 눌러도 한 번만 보낸다

  // 개발 모드에서는 효과가 두 번 돌아 불러오기가 두 번 나간다. 정리된 쪽의 늦은 응답이 사용자가 고친 값을 덮지 않게 버린다.
  useEffect(() => {
    let alive = true;
    getProject(id).then((p) => {
      if (!alive) return;
      if (!p) return router.replace("/projects");
      setSite(p.site);
      setS(p.settings ?? (p.site ? defaultSettings(p.site.zone, p.site.address) : null));
    });
    return () => { alive = false; };
  }, [id, router]);

  async function pick([lon, lat]: [number, number]) {
    if (started.current) return; // 계산을 시작한 뒤(확인 창 '계산 시작' 더블클릭의 두 번째 클릭 등) 대지가 바뀌면 저장이 겹친다
    setMsg(undefined);
    setNote(undefined);
    // 합필 중 대지 안을 다시 누르면 필지 API(약 1초)를 부르지 않고 바로 알린다(로그 분석 10). 필지별 외곽선이 없어 빼기는 못 한다
    if (merge && site && insideRing([lon, lat], site.ring)) return setMsg("이미 대지에 포함된 필지입니다. 필지를 빼려면 합필을 끄고 첫 필지부터 다시 고르세요.");
    setPicking(true);
    try {
      const res = await fetch(`/api/geo/parcel-at?lon=${lon}&lat=${lat}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      let next: Site;
      if (merge && site) {
        if (site.pnus.includes(j.pnu)) throw new Error("이미 대지에 포함된 필지입니다.");
        const local = await mergeParcels([site.local, toLocal(j.ring)]);
        const pnus = [...site.pnus, j.pnu];
        const base = site.address.replace(/ 외 \d+필지$/, "");
        next = { ...site, pnus, address: `${base} 외 ${pnus.length - 1}필지`, local, ring: toLonLat(local), areaM2: ringArea(local), roads: local.map(() => 0), terrain: null, // 꼭짓점이 바뀌면 지반고도 다시 넣는다
                 keywords: [...new Set([...site.keywords, ...(j.keywords ?? [])])] };
        if (j.zone && j.zone !== site.zone) setNote(`용도지역이 다른 필지(${j.zone})가 섞였습니다. 첫 필지의 용도지역(${site.zone})으로 계산합니다.`);
      } else {
        const local = toLocal(j.ring);
        next = { pnus: [j.pnu], address: j.address, ring: j.ring, local, areaM2: ringArea(local), zone: j.zone || "제2종일반주거지역", roads: local.map(() => 0), restricted: [], openSpaces: [], neighbors: [], keywords: j.keywords ?? [], ground: [] };
        setS(defaultSettings(next.zone, next.address));
      }
      setSite(next);
      await saveSite(id, next);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setPicking(false);
    }
  }

  // 직접 그린 사업영역: 필지 번호가 없다. 용도지역은 가운데 지점의 필지에서 읽고, 못 읽으면 제2종일반주거로 둔다.
  async function drawn(ring: [number, number][]) {
    setDraw(null);
    setMsg(undefined);
    const local = toLocal(ring);
    if (draw === "restricted" || draw === "open") {
      if (!site) return;
      const next = draw === "open" ? { ...site, openSpaces: [...site.openSpaces, local] } : { ...site, restricted: [...site.restricted, local] };
      setSite(next);
      return saveSite(id, next).catch((e) => setMsg((e as Error).message));
    }
    await applyRing(ring, "직접 그린 사업영역");
  }

  // 필지 번호 없는 사업영역(그리기·DXF): 용도지역·키워드·시군구는 가운데 지점의 필지에서 읽는다(조례 표를 찾으려면 시군구가 필요).
  async function applyRing(ring: [number, number][], label: string) {
    const local = toLocal(ring);
    const [lon, lat] = [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];
    const j: { zone?: string; keywords?: string[]; address?: string } = await fetch(`/api/geo/parcel-at?lon=${lon}&lat=${lat}`)
      .then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
    const zone = j.zone || "제2종일반주거지역";
    const area = j.address ? `${j.address.split(" ").slice(0, 2).join(" ")} 일대 ` : "";
    const next: Site = { pnus: [], address: `${area}${label}`, ring, local, areaM2: ringArea(local), zone, roads: local.map(() => 0),
                         restricted: [], openSpaces: [], neighbors: [], keywords: j.keywords ?? [], ground: [] };
    setSite(next);
    setS((x) => ({ ...defaultSettings(zone, next.address), ...(x && { buildingKind: x.buildingKind, shapes: x.shapes, unitMix: x.unitMix, customPlans: x.customPlans }) }));
    await saveSite(id, next).catch((e) => setMsg((e as Error).message));
  }
  // DXF 사업영역: 가장 넓은 닫힌 폴리라인을 고른 좌표계로 경위도로 바꾼다. 범위 밖이면 좌표계가 틀린 것으로 본다.
  async function importDxf(file: File) {
    setMsg(undefined);
    const poly = largestPolygon(await file.text());
    if (!poly) return setMsg("DXF 에서 닫힌 폴리라인을 찾지 못했습니다. 사업영역을 닫힌 폴리라인으로 그려 주세요.");
    if (poly.length > 2000) return setMsg("꼭짓점이 2,000개를 넘습니다. 도면에서 단순화해 주세요.");
    const ring = toLonLatFrom(crs, poly);
    if (!ring.every(([lon, lat]) => lon > 124 && lon < 132 && lat > 33 && lat < 39)) {
      return setMsg(`${CAD_CRS[crs]} 로 바꾸면 대한민국 밖입니다. 도면의 좌표계를 확인해 고르세요.`);
    }
    await applyRing(ring, "DXF 사업영역");
    saveCadFile("site", file.name.replace(/\.dxf$/i, ""), { local: toLocal(ring) }).catch(() => undefined); // 자료함에 둔다(실패해도 불러오기는 그대로)
  }

  async function detectRoads() {
    if (!site) return;
    setAutoRoads(true);
    setMsg(undefined);
    try {
      const res = await fetch("/api/geo/roads", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ring: site.ring }) });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setSite({ ...site, roads: j.roads });
      setNote(j.roads.some((w: number) => w > 0) ? "지적도의 도로 필지 폭으로 채웠습니다. 실제 도로 폭과 다를 수 있으니 확인하세요." : "맞닿은 도로 필지를 찾지 못했습니다.");
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setAutoRoads(false);
    }
  }
  const restrictedLonLat = useMemo(() => site?.restricted.map(toLonLat), [site?.restricted]);
  const openLonLat = useMemo(() => site?.openSpaces.map(toLonLat), [site?.openSpaces]);

  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));
  const zoneLimit = site ? ZONES[site.zone] : undefined;
  const ord = site ? ordinanceLimit(site.address, site.zone) : null;
  const park = site ? parkingRule(site.address) : null;
  const allProvisos = site ? ordinanceProvisos(site.address, site.zone, site.keywords) : [];
  const provisos = allProvisos.filter((p) => p.matched);
  // 자동 판정 못 하는 단서 중 값이 하나인 것: 사용자가 '해당함'으로 직접 적용한다
  const manualProvisos = allProvisos.filter((p) => !p.matched && p.pct !== undefined);

  // 입력칸 표시와 계산 버튼 비활성에 같은 범위를 쓴다(DB 제약·워커 검증과 같은 값).
  type NumKey = "bcr" | "far" | "minFloors" | "maxFloors" | "floorHeight" | "setback" | "spacingRatio" | "sideGap" | "costPerM2";
  const R: Record<NumKey, { label: string; unit: string; min: number; max: number; step?: number; hint?: string }> | null = s && {
    bcr: { label: "건폐율", unit: "%", min: 1, max: zoneLimit?.bcr ?? 100 },
    far: { label: "용적률", unit: "%", min: 1, max: zoneLimit?.far ?? 2000, step: 10 },
    minFloors: { label: "최저층수", unit: "층", min: 1, max: s.maxFloors },
    maxFloors: { label: "최고층수", unit: "층", min: 1, max: 80,
      ...(site && ZONE_USE[site.zone] ? { hint: `${site.zone}: ${ZONE_USE[site.zone].text} (국토계획법 시행령 별표 ${ZONE_USE[site.zone].table}). 추천은 이 한도 안에서만 만듭니다` } : {}) },
    floorHeight: { label: "층고", unit: "m", min: 2.4, max: 6, step: 0.1 },
    setback: { label: "대지안의 공지", unit: "m", min: 0, max: 30, step: 0.5 },
    spacingRatio: { label: "인동거리 계수", unit: "×H", min: 0, max: 2, step: 0.1, hint: `앞뒤 동 간격 = 계수 × 높이. ${site && spacingOrdinance(site.address) ? `${spacingOrdinance(site.address)!.source}: ${spacingOrdinance(site.address)!.ratio}H 이상` : "법정 0.5H 이상 범위에서 건축조례로 정함(이 지역 조례 미확인)"}` },
    sideGap: { label: "옆 동 간격", unit: "m", min: 0, max: 50, hint: "법정: 측벽끼리 4m, 창 없는 벽과 측벽 8m 이상(시행령 제86조 제3항 제2호 라·마목). L·T·Y형처럼 옆으로 창이 나는 쪽은 인동거리 계수만큼 띄웁니다" },
    costPerM2: { label: "공사비 단가", unit: "만원/㎡", min: 50, max: 2000, step: 10, hint: "추정공사비 = 연면적 × 단가" },
  };
  const mixTotal = s ? +s.unitMix.reduce((a, m) => a + (m.ratio || 0), 0).toFixed(2) : 0;
  const problems = !s || !R ? [] : [
    (Object.keys(R) as NumKey[]).some((k) => !inRange(s[k], R[k].min, R[k].max)) && "범위를 벗어난 값을 고쳐야 계산할 수 있습니다.",
    !s.shapes.length && !s.customPlans.length && "동타입을 하나 이상 고르세요.",
    s.shapes.some((t) => !inRange(t.unitsPerFloor, 2, 8)) && "층당 세대수는 2~8 이어야 합니다.",
    (s.unitMix.some((m) => !inRange(m.area, 15, 149) || !inRange(m.ratio, 0.01, 100)) ||
      new Set(s.unitMix.map((m) => m.area)).size !== s.unitMix.length) && "세대타입 면적(15~149㎡, 중복 없이)과 비율을 확인하세요.",
    mixTotal !== 100 && `세대 비율 합계가 ${mixTotal}%입니다. 100%로 맞추세요.`,
    site?.roads.some((w) => !inRange(w, 0, 100)) && "도로 폭은 0~100m 로 입력하세요.",
    site?.terrain && [...site.terrain.levels, site.terrain.adj].some((v) => v !== null && !inRange(v, -500, 9000)) && "지반고는 -500~9000m 로 입력하세요.",
  ].filter((x): x is string => !!x);

  // 자동 저장: 조건(4탭)과 도로 폭을 바꾸면 0.8초 뒤 저장한다. 범위를 벗어난 값은 DB 가 받지 않으므로 저장하지 않고 표시만 한다.
  // 처음 불러온 값은 저장하지 않는다(lastSaved 가 비어 있으면 기준만 잡는다).
  const snap = site && s ? JSON.stringify({ s, roads: site.roads, terrain: site.terrain ?? null }) : "";
  async function persist() {
    if (!site || !s || !snap || snap === lastSaved.current || problems.length) return;
    setSaveState("saving");
    try {
      await saveSettings(id, s);
      await saveSiteAuto(id, site); // 도로 폭·지반고만(snap 에 든 대지 값). 대지 전체를 쓰면 그사이 그린 영역을 덮는다(BUG-008)
      lastSaved.current = snap;
      setSaveState("saved");
    } catch {
      setSaveState("error");
    }
  }
  useEffect(() => {
    if (!snap) return;
    if (!lastSaved.current) { lastSaved.current = snap; return; }
    if (snap === lastSaved.current) return;
    if (problems.length) { setSaveState("invalid"); return; }
    const t = setTimeout(persist, 800);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap, problems.length]);
  // 저장 대기(0.8초)·저장 중에 탭을 닫거나 새로고침하면 브라우저가 묻는다(M2-38, 로그 분석 1번). 앱 안 이동은 저장이 이어지므로 막지 않는다
  const unsaved = saveState === "saving" || (!!snap && !!lastSaved.current && snap !== lastSaved.current && !problems.length);
  useEffect(() => {
    if (!unsaved) return;
    const ask = (e: BeforeUnloadEvent) => e.preventDefault();
    addEventListener("beforeunload", ask);
    return () => removeEventListener("beforeunload", ask);
  }, [unsaved]);

  const field = (k: NumKey) => s && R && (
    <NumberField key={k} label={R[k].label} unit={R[k].unit} value={s[k]} onChange={set(k)} min={R[k].min} max={R[k].max} step={R[k].step} hint={R[k].hint} />
  );
  const setRoad = (i: number) => (w: number) => site && setSite({ ...site, roads: site.roads.map((x, j) => (j === i ? w : x)) });
  // 지반고: 빈 칸은 null(다른 꼭짓점에서 보간). 모두 비우면 평지(terrain null)
  const setLevel = (i: number | "adj") => (raw: string) => {
    if (!site) return;
    const v = raw.trim() === "" ? null : Number(raw);
    const t = site.terrain ?? { levels: site.local.map(() => null), adj: null };
    const next = i === "adj" ? { ...t, adj: v } : { ...t, levels: t.levels.map((x, j) => (j === i ? v : x)) };
    setSite({ ...site, terrain: next.levels.some((x) => x !== null) || next.adj !== null ? next : null });
  };
  const toggleShape = (shape: Shape, on: boolean) =>
    s && set("shapes")(on ? [...s.shapes, { shape, unitsPerFloor: shape.startsWith("corridor") ? 6 : 4 }] : s.shapes.filter((t) => t.shape !== shape));
  // 나의 동평면은 여러 개(M2-34). 같은 이름이면 바꾸고, 아니면 뒤에 붙인다
  const addPlan = (c: CustomPlan) => {
    if (!s) return false;
    const i = s.customPlans.findIndex((x) => x.name === c.name);
    if (i < 0 && s.customPlans.length >= MAX_CUSTOM) { setMsg(`나의 동평면은 ${MAX_CUSTOM}개까지 넣을 수 있습니다. 하나를 빼고 넣으세요.`); return false; }
    set("customPlans")(i < 0 ? [...s.customPlans, c] : s.customPlans.map((x, j) => (j === i ? c : x)));
    return true;
  };
  const setMix = (i: number, k: "area" | "ratio") => (v: number) => s && set("unitMix")(s.unitMix.map((m, j) => (j === i ? { ...m, [k]: v } : m)));

  async function run() {
    if (!site || !s || started.current) return;
    started.current = true;
    setRunning(true);
    try {
      // 주변 기존 건물은 계산할 때마다 새로 받는다(일조 장애물). 못 받으면 빼고 계산한다(결과 화면에 반영 동수가 보인다).
      const nb = await fetch("/api/geo/buildings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ring: site.ring }) })
        .then((r) => (r.ok ? r.json() : { neighbors: [], ground: [] })).catch(() => ({ neighbors: [], ground: [] }));
      // 대지(도로 폭·주변 건물 포함)·설정 저장과 계산 등록을 한 번에(M2-41). 계산은 워커가 한다. 결과 화면이 진행 상태를 보여 준다
      await startRunWith(id, { ...site, neighbors: nb.neighbors, ground: nb.ground ?? [] }, s);
      router.push(`/projects/${id}`);
    } catch (e) {
      setMsg((e as Error).message);
      setRunning(false);
      started.current = false;
    }
  }

  const edges = site ? siteEdges(site.local) : [];
  // 인접공지 자동 찾기: 대지에 붙은 공원·하천·철도·유원지 필지를 인접공지영역에 더한다(이미 있는 것은 건너뜀).
  async function findOpenSpaces() {
    if (!site) return;
    setFinding(true);
    setOpenNote(undefined);
    try {
      const found = adjacentOpenParcels(site.local, (await fetchCadastral(site.ring)).parcels);
      const key = (r: [number, number][]) => r.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ");
      const have = new Set(site.openSpaces.map(key));
      const add = found.filter((p) => !have.has(key(p.coords)));
      if (add.length) {
        const next = { ...site, openSpaces: [...site.openSpaces, ...add.map((p) => p.coords)] };
        setSite(next);
        await saveSite(id, next);
      }
      setOpenNote(found.length
        ? `${found.map((p) => `${p.jibun}(${OPEN_SPACE_JIMOK[p.jibun.slice(-1)]})`).join(", ")} — ${add.length}곳을 더했습니다. 도시공원 중 일조 확보가 필요하다고 인정된 공원은 제외 대상이니 확인하세요.`
        : "대지에 붙은 공원·하천·철도용지·유원지 필지가 없습니다. 도로는 인접도로 설정으로 반영됩니다.");
    } catch (e) {
      setOpenNote((e as Error).message);
    } finally {
      setFinding(false);
    }
  }
  const setRestricted = (restricted: Site["restricted"]) => {
    if (!site) return;
    const next = { ...site, restricted };
    setSite(next);
    saveSite(id, next).catch((e) => setMsg((e as Error).message));
  };

  return (
    <main className="grid min-h-[calc(100dvh-var(--ml-header-h))] lg:grid-cols-[1fr_420px]">
      <section aria-label="대지 선택" className="relative lg:sticky lg:top-[var(--ml-header-h)] lg:h-[calc(100dvh-var(--ml-header-h))] lg:self-start">
        <SiteMap ring={site?.ring ?? null} roads={site?.roads} restricted={restrictedLonLat} openSpaces={openLonLat} draw={!!draw} onDraw={drawn} onPick={pick}
                 editAreas={editR} onEditArea={(kind, i, r) => {
                   if (!site) return;
                   if (kind === "restricted") return setRestricted(site.restricted.map((x, j) => (j === i ? toLocal(r) : x)));
                   const next = { ...site, openSpaces: site.openSpaces.map((x, j) => (j === i ? toLocal(r) : x)) };
                   setSite(next);
                   saveSite(id, next).catch((e) => setMsg((e as Error).message));
                 }} label="지도. 클릭하면 그 위치의 필지를 대지로 고릅니다." />
        <p className="pointer-events-none absolute left-3 top-3 rounded-md bg-surface/90 px-3 py-2 text-xs text-muted shadow-card">
          {draw ? `${{ site: "사업영역", restricted: "배치제한영역", open: "인접공지영역(대지에 붙은 공원·광장 등)" }[draw]}의 꼭짓점을 차례로 클릭하고, 마지막 점에서 더블클릭해 끝내세요.`
            : editR ? "회색 배치제한영역·초록 인접공지영역의 안쪽을 끌면 옮겨지고, 테두리를 끌면 꼭짓점이 바뀝니다. 놓으면 저장됩니다."
            : picking ? "필지를 찾는 중…" : merge ? "맞닿은 필지를 클릭하면 대지에 더합니다." : "지도를 확대해 대지로 쓸 필지를 클릭하세요."}
        </p>
      </section>

      <aside className="flex flex-col gap-5 border-l border-border bg-surface p-5">
        <div>
          <h1 className="text-lg font-semibold">대지와 조건</h1>
          <p className="text-xs text-muted">필지를 고르면 용도지역과 기본 한도가 채워집니다. 값은 모두 고칠 수 있습니다.</p>
        </div>
        <AddressSearch onPick={pick} />
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={merge} disabled={!site} onChange={(e) => setMerge(e.target.checked)} className="size-4 accent-[var(--ml-accent)]" />
          합필: 맞닿은 필지를 더 고르기
        </label>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant={draw === "site" ? "primary" : "secondary"} aria-pressed={draw === "site"} onClick={() => { setEditR(false); setDraw(draw === "site" ? null : "site"); }}>
            <PenLine className="size-4" aria-hidden />사업영역 그리기
          </Button>
          <Button size="sm" variant={draw === "restricted" ? "primary" : "secondary"} aria-pressed={draw === "restricted"} disabled={!site}
                  onClick={() => { setEditR(false); setDraw(draw === "restricted" ? null : "restricted"); }}>
            <PenLine className="size-4" aria-hidden />배치제한영역 그리기
          </Button>
          <Button size="sm" variant={draw === "open" ? "primary" : "secondary"} aria-pressed={draw === "open"} disabled={!site}
                  onClick={() => { setEditR(false); setDraw(draw === "open" ? null : "open"); }}>
            <PenLine className="size-4" aria-hidden />인접공지영역 그리기
          </Button>
          <Button size="sm" variant="secondary" disabled={!site || !!draw} loading={finding} onClick={findOpenSpaces}>인접공지 자동 찾기</Button>
          <label className="sr-only" htmlFor="dxf-crs">DXF 좌표계</label>
          <select id="dxf-crs" value={crs} onChange={(e) => setCrs(e.target.value as keyof typeof CAD_CRS)}
                  className="h-8 rounded-md border border-border-input bg-sunken px-2 text-xs">
            {Object.entries(CAD_CRS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border-input px-3 text-sm font-semibold focus-within:outline-2 focus-within:outline-accent hover:bg-bg-alt">
            DXF 불러오기
            <input type="file" accept=".dxf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importDxf(f); }} />
          </label>
          <CadPick kind="site" onPick={(f) => applyRing(toLonLat(f.data.local), `자료함 사업영역: ${f.name}`)} />
          {!!(site?.restricted.length || site?.openSpaces.length) && (
            <Button size="sm" variant={editR ? "primary" : "secondary"} aria-pressed={editR} onClick={() => { setDraw(null); setEditR(!editR); }}>
              {editR ? "편집 끝" : "영역 편집"}
            </Button>
          )}
          {!!site?.restricted.length && (
            <Button size="sm" variant="ghost" onClick={() => { setEditR(false); setRestricted([]); }}>
              배치제한영역 지우기 ({site.restricted.length})
            </Button>
          )}
        </div>
        {openNote && <p role="status" className="text-xs text-muted">{openNote}</p>}
        {!!site?.openSpaces.length && (
          <ul aria-label="인접공지영역 목록" className="space-y-1 text-sm">
            {site.openSpaces.map((r, i) => (
              <li key={i} className="flex items-center justify-between rounded-md bg-sunken px-3 py-1.5">
                <span>인접공지영역 {i + 1} <span className="text-muted tabular-nums">· {n1(ringArea(r))}㎡</span></span>
                <Button size="sm" variant="ghost" aria-label={`인접공지영역 ${i + 1} 삭제`}
                        onClick={() => { const next = { ...site, openSpaces: site.openSpaces.filter((_, j) => j !== i) }; setSite(next); saveSite(id, next).catch((e) => setMsg((e as Error).message)); }}>
                  <X className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
            <li className="text-xs text-muted">대지와 이웃 대지 사이의 공원·도로·광장·녹지 등. 정북일조·채광은 공지 너머(공동주택은 공지 중심선)를 인접대지경계선으로 봅니다(건축법 시행령 제86조 제6항).</li>
          </ul>
        )}
        {!!site?.restricted.length && (
          <ul aria-label="배치제한영역 목록" className="space-y-1 text-sm">
            {site.restricted.map((r, i) => (
              <li key={i} className="flex items-center justify-between rounded-md bg-sunken px-3 py-1.5">
                <span>배치제한영역 {i + 1} <span className="text-muted tabular-nums">· {n1(ringArea(r))}㎡</span></span>
                <Button size="sm" variant="ghost" aria-label={`배치제한영역 ${i + 1} 삭제`} onClick={() => setRestricted(site.restricted.filter((_, j) => j !== i))}>
                  <X className="size-4" aria-hidden />
                </Button>
              </li>
            ))}
          </ul>
        )}
        {msg && <Banner kind="warning" title="진행하지 못했습니다">{msg}</Banner>}
        {note && <Banner kind="warning" title="확인하세요">{note}</Banner>}
        {site?.keywords.some((k) => k.includes("지구단위계획")) && (
          <Banner kind="warning" title="지구단위계획구역 안의 대지입니다">
            {site.keywords.filter((k) => k.includes("지구단위계획")).join(" · ")}. 건폐율·용적률·높이는 지구단위계획 결정 내용을 따르므로(국토계획법 제52조) 결정도서를 확인해 직접 입력하세요.
          </Banner>
        )}

        {site ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-md bg-bg p-3 text-sm">
            <dt className="text-muted">주소</dt><dd className="break-all">{site.address}</dd>
            <dt className="text-muted">대지면적</dt><dd className="tabular-nums">{n1(site.areaM2)} ㎡{site.pnus.length > 1 && ` (${site.pnus.length}필지)`}</dd>
            <dt className="text-muted">용도지역</dt>
            <dd>
              <select aria-label="용도지역" value={site.zone}
                      onChange={(e) => { const z = e.target.value; setSite({ ...site, zone: z }); setS((x) => ({ ...defaultSettings(z, site.address), ...(x && { buildingKind: x.buildingKind, shapes: x.shapes, unitMix: x.unitMix, customPlans: x.customPlans }) })); saveSite(id, { ...site, zone: z }); }}
                      className="h-8 w-full rounded border border-border-input bg-sunken px-2 text-sm">
                {Object.keys(ZONES).map((z) => <option key={z}>{z}</option>)}
              </select>
            </dd>
            <dt className="text-muted">토지이용계획</dt>
            <dd className="text-xs">{site.keywords.length ? site.keywords.join(" · ") : <span className="text-muted">조회된 구역 없음</span>}</dd>
            <dt className="text-muted">한도 근거</dt>
            <dd className="text-xs">
              {ord ? (
                <>
                  <a href={ord.url} target="_blank" rel="noopener" className="text-accent underline">{ord.source}</a>
                  {` 건폐율 ${ord.bcr ?? "-"}% · 용적률 ${ord.far ?? "-"}% (공동주택 기준)`}
                  {ord.notes.map((n) => <span key={n} className="mt-1 block text-muted">{n.length > 140 ? `${n.slice(0, 140)}…` : n}</span>)}
                </>
              ) : <span className="text-muted">조례 표에 없는 지역이라 국토계획법 시행령 상한을 넣었습니다. 지자체 조례를 확인하세요.</span>}
              {manualProvisos.length > 0 && s && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-accent">자동 판정 못 한 단서 {manualProvisos.length}개 (도면 등으로 직접 확인)</summary>
                  {/* 단서 문구는 바로 위 한도 근거에 이미 있어 버튼만 둔다 */}
                  <div className="mt-1 flex flex-wrap gap-2">
                    {manualProvisos.map((p) => (
                      <Button key={p.kind} size="sm" variant="secondary" disabled={s[p.kind] === p.pct} onClick={() => set(p.kind)(p.pct!)}>
                        {s[p.kind] === p.pct ? `해당함: ${p.label} ${p.pct}% 적용됨` : `해당함: ${p.label} ${p.pct}% 적용`}
                      </Button>
                    ))}
                  </div>
                </details>
              )}
            </dd>
            {provisos.length > 0 && (
              <>
                <dt className="text-muted">단서 해당</dt>
                <dd className="space-y-2 text-xs">
                  {provisos.map((p) => (
                    <div key={p.kind} className="rounded-md border border-warning/60 p-2">
                      <p>토지이용계획에 &apos;{p.term}&apos;이(가) 있어 {p.label} 단서가 적용될 수 있습니다.</p>
                      <p className="mt-1 text-muted">{p.note.length > 160 ? `${p.note.slice(0, 160)}…` : p.note}</p>
                      {p.pct !== undefined && s && (
                        <Button size="sm" variant="secondary" className="mt-2" disabled={s[p.kind] === p.pct} onClick={() => set(p.kind)(p.pct!)}>
                          {s[p.kind] === p.pct ? `${p.label} ${p.pct}% 적용됨` : `${p.label} ${p.pct}% 적용`}
                        </Button>
                      )}
                    </div>
                  ))}
                </dd>
              </>
            )}
            {park && (
              <>
                <dt className="text-muted">주차 기준</dt>
                <dd className="text-xs">
                  {park.label}
                  {park.url && <> · <a href={park.url} target="_blank" rel="noopener" className="text-accent underline">조례 원문</a></>}
                  {park.notes.map((n) => <span key={n} className="mt-1 block text-muted">{n}</span>)}
                </dd>
              </>
            )}
          </dl>
        ) : (
          <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted">아직 고른 필지가 없습니다.</p>
        )}

        {site && (
          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              인접도로 직접설정 <span className="text-muted">({site.roads.filter((w) => w > 0).length}개 변 지정)</span>
            </summary>
            <p className="mt-2 text-xs text-muted">지도의 변 번호를 보고 도로에 접한 변에 폭을 넣으세요. 0 은 도로가 아닌 변입니다. 4m 미만 도로는 건축선을 물리고, 북쪽 도로는 정북일조 거리에 넣습니다.</p>
            <div className="mt-3 flex items-end gap-2">
              <div className="flex-1"><NumberField label="모든 변에 같은 폭" unit="m" value={allRoads} onChange={setAllRoads} min={0} max={100} /></div>
              <Button size="sm" variant="secondary" onClick={() => setSite({ ...site, roads: site.roads.map(() => allRoads) })}>동일하게 적용</Button>
            </div>
            <Button size="sm" variant="secondary" className="mt-2 w-full" loading={autoRoads} onClick={detectRoads}>지적도로 자동설정</Button>
            <div className="mt-3 grid max-h-72 grid-cols-2 gap-3 overflow-y-auto pr-1">
              {edges.map((e, i) => (
                <NumberField key={i} label={`변 ${i + 1} · ${e.dir} · ${n1(e.length)}m`} unit="m" value={site.roads[i] ?? 0} onChange={setRoad(i)} min={0} max={100} step={0.5} />
              ))}
            </div>
          </details>
        )}

        {site && (
          <details className="rounded-md border border-border p-3">
            <summary className="cursor-pointer text-sm font-medium">
              지반고(경사대지) <span className="text-muted">({site.terrain ? `꼭짓점 ${site.terrain.levels.filter((v) => v !== null).length}곳 입력` : "평지"})</span>
            </summary>
            <p className="mt-2 text-xs text-muted">
              측량도·지형도를 보고 지도의 꼭짓점 번호에 지반고(m)를 넣으세요. 빈 꼭짓점은 넣은 값으로 보간합니다. 동마다 둘레 지표면을 가중평균해
              지반고를 정하고, 정북일조·채광 높이는 대지와 인접대지 지표면의 평균 수평면에서 잽니다(채광은 대지가 더 낮으면 대지 지표면, 건축법 시행령 제119조).
              모두 비우면 평지로 계산합니다.
            </p>
            <label className="mt-3 block space-y-1">
              <span className="text-xs text-muted">인접대지 평균 지반고 (비우면 대지와 같음)</span>
              <input type="number" step={0.1} inputMode="decimal" value={site.terrain?.adj ?? ""} onChange={(e) => setLevel("adj")(e.target.value)}
                     className="h-9 w-full rounded-md border border-border-input bg-sunken px-2 text-sm tabular-nums focus:border-accent focus:outline-2 focus:outline-accent/40" />
            </label>
            <div className="mt-3 grid max-h-72 grid-cols-3 gap-2 overflow-y-auto pr-1">
              {site.local.map((_, i) => (
                <label key={i} className="space-y-1">
                  <span className="text-xs text-muted">꼭짓점 {i + 1}</span>
                  <input type="number" step={0.1} inputMode="decimal" value={site.terrain?.levels[i] ?? ""} onChange={(e) => setLevel(i)(e.target.value)}
                         className="h-9 w-full rounded-md border border-border-input bg-sunken px-2 text-sm tabular-nums focus:border-accent focus:outline-2 focus:outline-accent/40" />
                </label>
              ))}
            </div>
            {site.terrain && <Button size="sm" variant="secondary" className="mt-2" onClick={() => setSite({ ...site, terrain: null })}>모두 지우기(평지)</Button>}
          </details>
        )}

        {s && (
          <Tabs defaultValue="basic" className="flex flex-col gap-4">
            <TabsList label="상세 설정" items={[{ value: "basic", label: "기본설정" }, { value: "limits", label: "건축개요" }, { value: "shape", label: "동타입" }, { value: "mix", label: "세대타입" }, { value: "layout", label: "배치 전략" }]} />
            <TabsContent value="basic" className="space-y-3">
              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-medium text-muted">건물종류</legend>
                {(Object.keys(KINDS) as BuildingKind[]).map((k) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input type="radio" name="kind" checked={s.buildingKind === k} onChange={() => set("buildingKind")(k)} className="size-4 accent-[var(--ml-accent)]" />
                    {KINDS[k]}
                  </label>
                ))}
              </fieldset>
              <p className="text-xs text-muted">추천: 5층 이상은 아파트, 4층 이하·동당 660㎡ 이하는 다세대주택으로 봅니다(건축법 시행령 별표1).</p>
              <fieldset className="space-y-2">
                <legend className="mb-1 text-xs font-medium text-muted">일조 이격 (전용·일반주거지역)</legend>
                {([["north", "정북방향 기준"], ["south", "정남방향 기준 (정비구역·택지개발지구 등)"], ["off", "적용 안 함"]] as const).map(([k, label]) => (
                  <label key={k} className="flex items-center gap-2 text-sm">
                    <input type="radio" name="sunlight" checked={k === "off" ? !s.northSunlight : s.northSunlight && s.sunlightSouth === (k === "south")}
                           onChange={() => setS((x) => (x ? { ...x, northSunlight: k !== "off", sunlightSouth: k === "south" } : x))} className="size-4 accent-[var(--ml-accent)]" />
                    {label}
                  </label>
                ))}
              </fieldset>
              <p className="text-xs text-muted">
                높이 10m 이하 부분은 경계에서 1.5m, 10m 초과 부분은 그 높이의 1/2 이상 띄웁니다(건축법 시행령 제86조 제1항). 정비구역 등은 정남방향 인접대지경계선 기준으로 할 수 있고 높이는 허가권자가 고시합니다(건축법 제61조 제3항). 정북쪽 인접대지가 주거지역이 아니면 정북일조를 적용하지 않습니다(시행령 제86조 제2항).
                {site && inRedevelopmentZone(site.keywords) && <strong className="block text-fg">이 대지는 토지이용계획에 정비구역이 있습니다. 정남방향 기준을 쓸 수 있습니다.</strong>}
              </p>
            </TabsContent>
            <TabsContent value="limits" className="grid grid-cols-2 gap-3">
              {(["bcr", "far", "minFloors", "maxFloors", "floorHeight", "setback", "spacingRatio", "sideGap", "costPerM2"] as const).map(field)}
            </TabsContent>
            <TabsContent value="shape" className="space-y-3">
              {(Object.keys(SHAPES) as Shape[]).map((sh) => {
                const t = s.shapes.find((x) => x.shape === sh);
                return (
                  <div key={sh} className="grid grid-cols-[1fr_9rem] items-end gap-3">
                    <label className="flex h-10 items-center gap-2 text-sm">
                      <input type="checkbox" checked={!!t} onChange={(e) => toggleShape(sh, e.target.checked)} className="size-4 accent-[var(--ml-accent)]" />
                      {SHAPES[sh]}
                    </label>
                    {t && <NumberField label={`${SHAPES[sh]} 층당 세대수`} unit="세대" value={t.unitsPerFloor} min={2} max={8}
                                       onChange={(v) => set("shapes")(s.shapes.map((x) => (x.shape === sh ? { ...x, unitsPerFloor: v } : x)))} />}
                  </div>
                );
              })}
              <p className="text-xs text-muted">고른 동타입마다 따로 배치해 보고 용적률이 높은 안을 고릅니다. 평면은 단순화한 외곽선입니다.</p>
              <div className="space-y-2 rounded-md border border-border p-3">
                <p className="text-sm font-semibold">나의 동평면 <span className="font-normal text-muted">({s.customPlans.length}/{MAX_CUSTOM})</span></p>
                {s.customPlans.length ? (
                  <ul className="space-y-2" aria-label="고른 나의 동평면">
                    {s.customPlans.map((c, i) => (
                      <li key={i} className="grid grid-cols-[5rem_1fr] items-center gap-3">
                        <div className="aspect-square rounded bg-sunken p-1"><PlanThumb site={c.coords} buildings={[]} label={`나의 동평면 외곽선: ${c.name}`} /></div>
                        <div className="space-y-2">
                          <p className="text-xs text-muted">{c.name} · {n1(ringArea(c.coords))}㎡</p>
                          <div className="flex items-end gap-2">
                            <NumberField label={`나의 동평면 층당 세대수 (${c.name})`} unit="세대" value={c.unitsPerFloor} min={1} max={16}
                                         onChange={(v) => set("customPlans")(s.customPlans.map((x, j) => (j === i ? { ...x, unitsPerFloor: v } : x)))} />
                            <Button size="sm" variant="ghost" aria-label={`나의 동평면 빼기: ${c.name}`} onClick={() => set("customPlans")(s.customPlans.filter((_, j) => j !== i))}><X className="size-4" aria-hidden /></Button>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                ) : null}
                <p className="text-xs text-muted">CAD 로 그린 동 평면(닫힌 폴리라인: 가장 큰 것 = 동 외곽선, 그 안의 도형 = 세대)을 올리거나 자료함·디자인키트에서 고르면 기본 동타입과 함께 배치해 봅니다. 여러 개를 넣으면 동평면마다 따로 배치해 보고, 기본 동타입을 모두 끄면 나의 동평면만 씁니다.</p>
                <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border-input px-3 text-sm font-semibold focus-within:outline-2 focus-within:outline-accent hover:bg-bg-alt">
                  동평면 DXF 불러오기
                  <input type="file" accept=".dxf" className="sr-only" onChange={async (e) => {
                    const f = e.target.files?.[0]; e.target.value = "";
                    if (!f) return;
                    const u = unitPlanFromDxf(await f.text());
                    if (!u || u.area < 30 || u.area > 5000) return setMsg(u ? `동 외곽선 면적 ${n1(u.area)}㎡ 는 쓸 수 없습니다(30~5,000㎡).` : "동평면 DXF 에서 닫힌 도형을 찾지 못했습니다.");
                    if (!addPlan({ coords: u.coords, unitsPerFloor: u.unitsPerFloor, name: f.name.replace(/\.dxf$/i, "").slice(0, 60) })) return;
                    saveCadFile("unit_plan", f.name.replace(/\.dxf$/i, ""), { coords: u.coords, unitsPerFloor: u.unitsPerFloor }).catch(() => undefined);
                    setMsg(undefined);
                    setNote(`나의 동평면: ${n1(u.area)}㎡, 세대 도형 ${u.units}개${u.units ? "" : "(없어서 층당 4세대로 둠)"}${u.mm ? ", mm 도면으로 보고 1/1000 로 줄임" : ""}. 층당 세대수는 고칠 수 있습니다.`);
                  }} />
                </label>
                <CadPick kind="unit_plan" className="ml-2" onPick={(f) => addPlan({ coords: f.data.coords, unitsPerFloor: f.data.unitsPerFloor, name: f.name.slice(0, 60) })} />
                <DesignKitPick className="ml-2" onPick={(p) => {
                  if (!addPlan({ coords: p.coords, unitsPerFloor: p.unitsPerFloor, name: p.name })) return;
                  if (p.mix) set("unitMix")(p.mix); // 키트의 세대 구성을 세대타입 비율로 쓴다
                  setMsg(undefined);
                  setNote(`디자인키트 ‘${p.name}’: ${n1(p.area)}㎡, 층당 ${p.unitsPerFloor}세대.${p.mix ? ` 세대타입을 ${p.mix.map((m) => `${m.area}㎡ ${m.ratio}%`).join(", ")}로 바꿨습니다.` : ""}`);
                }} />
              </div>
            </TabsContent>
            <TabsContent value="layout">
              <LayoutKitPanel value={s.layoutKit} edges={edges} onChange={set("layoutKit")} />
            </TabsContent>
            <TabsContent value="mix" className="space-y-3">
              {s.unitMix.map((m, i) => (
                <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                  <NumberField label={`세대 ${i + 1} 전용면적`} unit="㎡" value={m.area} onChange={setMix(i, "area")} min={15} max={149} />
                  <NumberField label={`세대 ${i + 1} 비율`} unit="%" value={m.ratio} onChange={setMix(i, "ratio")} min={0.01} max={100} />
                  <Button size="sm" variant="ghost" aria-label={`세대 ${i + 1} 삭제`} disabled={s.unitMix.length === 1}
                          onClick={() => set("unitMix")(s.unitMix.filter((_, j) => j !== i))}><X className="size-4" aria-hidden /></Button>
                </div>
              ))}
              <div className="flex items-center justify-between">
                <Button size="sm" variant="secondary" disabled={s.unitMix.length >= 10}
                        onClick={() => set("unitMix")([...s.unitMix, { area: 74, ratio: 0 }])}><Plus className="size-4" aria-hidden />세대타입 추가</Button>
                <span className={`text-sm tabular-nums ${mixTotal === 100 ? "text-muted" : "text-danger"}`}>합계 {mixTotal}%</span>
              </div>
              <p className="text-xs text-muted">판상·타워형은 49~149㎡, 복도식은 15~45㎡ 세대가 일반적입니다.</p>
            </TabsContent>
          </Tabs>
        )}

        <div className="mt-auto space-y-2">
          {problems.map((p) => <p key={p} className="text-xs text-danger" role="alert">{p}</p>)}
          <p className="text-xs text-muted" role="status" aria-live="polite">
            {{ idle: "조건을 바꾸면 자동으로 저장합니다.", saving: "저장 중…", saved: "자동 저장됨", invalid: "범위를 벗어난 값이 있어 저장하지 않았습니다.",
               error: "저장하지 못했습니다. 연결을 확인하세요." }[saveState]}
          </p>
          {site && s && (
            <ConfirmDialog title="설정 확인" description="아래 조건으로 배치안 10개를 계산합니다." confirmLabel="계산 시작" onConfirm={run}
              trigger={<Button className="w-full" size="lg" disabled={problems.length > 0} loading={running}>배치안 계산</Button>}>
              <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-1.5 text-sm">
                {([
                  ["대지", `${site.address} · ${n1(site.areaM2)}㎡${site.pnus.length > 1 ? ` (${site.pnus.length}필지)` : ""}`],
                  ["용도지역", site.zone],
                  ["건폐율·용적률", `${s.bcr}% · ${s.far}%${ord ? ` (${ord.source})` : " (시행령 상한)"}`],
                  ["층수·층고", `${s.minFloors}~${s.maxFloors}층 · ${s.floorHeight}m`],
                  ["이격", `대지안의 공지 ${s.setback}m · 인동거리 ${s.spacingRatio}H · 옆 동 ${s.sideGap}m${s.northSunlight ? (s.sunlightSouth ? " · 정남일조" : " · 정북일조") : ""}`],
                  ["공사비 단가", `${s.costPerM2}만원/㎡`],
                  ["주차 기준", park?.label ?? ""],
                  ["건물종류", KINDS[s.buildingKind] + (s.buildingKind === "auto" ? " (판상·타워형 섞어 시도)" : "")],
                  ["동타입", [...s.shapes.map((t) => `${SHAPES[t.shape]} ${t.unitsPerFloor}세대`), ...s.customPlans.map((c) => `${c.name} ${c.unitsPerFloor}세대`)].join(", ")],
                  ["세대타입", s.unitMix.map((m) => `${m.area}㎡ ${m.ratio}%`).join(", ")],
                  ["배치 전략", layoutKitText(s.layoutKit)],
                  ["인접도로", `${site.roads.filter((w) => w > 0).length}개 변`],
                  ["배치제한영역", `${site.restricted.length}곳`],
                  ["인접공지영역", `${site.openSpaces.length}곳`],
                ] as const).map(([k, v]) => (
                  <div key={k} className="contents"><dt className="text-muted">{k}</dt><dd className="break-words">{v}</dd></div>
                ))}
              </dl>
              {site.keywords.some((k) => k.includes("지구단위계획")) && (
                <p className="mt-3 text-xs text-warning">지구단위계획구역 안의 대지입니다. 한도를 결정도서와 맞췄는지 확인하세요.</p>
              )}
            </ConfirmDialog>
          )}
          {!(site && s) && <Button className="w-full" size="lg" disabled>배치안 계산</Button>}
          <div className="grid grid-cols-2 gap-2">
            <ConfirmDialog title="조건 초기화" description="건축 조건(기본설정·건축개요·동타입·세대타입)을 이 대지의 기본값으로 되돌립니다. 대지와 도로 폭은 그대로 둡니다."
              confirmLabel="초기화" danger onConfirm={() => site && setS(defaultSettings(site.zone, site.address))}
              trigger={<Button variant="secondary" disabled={!site || !s}>조건 초기화</Button>} />
            <Button variant="ghost" onClick={async () => { await persist(); router.push("/projects"); }}>저장하고 나가기</Button>
          </div>
        </div>
      </aside>
    </main>
  );
}
