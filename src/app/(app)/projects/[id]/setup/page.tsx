"use client";
import { PenLine, Plus, X } from "lucide-react";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { AddressSearch } from "@/components/address-search";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/field";
import { Banner } from "@/components/ui/status";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import { getProject, mergeParcels, saveSettings, saveSite, startRun } from "@/lib/data";
import { CAD_CRS, ringArea, siteEdges, toLocal, toLonLat, toLonLatFrom } from "@/lib/geo";
import { largestPolygon } from "@/lib/dxf-import";
import { KINDS, SHAPES, type BuildingKind, type Settings, type Shape, type Site } from "@/lib/types";
import { defaultSettings, ordinanceLimit, ZONES } from "@/lib/zones";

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
  const [draw, setDraw] = useState<"site" | "restricted" | null>(null);
  const [allRoads, setAllRoads] = useState(6);
  const [autoRoads, setAutoRoads] = useState(false);
  const [crs, setCrs] = useState<keyof typeof CAD_CRS>("EPSG:5186");
  const [picking, setPicking] = useState(false);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    getProject(id).then((p) => {
      if (!p) return router.replace("/projects");
      setSite(p.site);
      setS(p.settings ?? (p.site ? defaultSettings(p.site.zone, p.site.address) : null));
    });
  }, [id, router]);

  async function pick([lon, lat]: [number, number]) {
    setPicking(true);
    setMsg(undefined);
    setNote(undefined);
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
        next = { ...site, pnus, address: `${base} 외 ${pnus.length - 1}필지`, local, ring: toLonLat(local), areaM2: ringArea(local), roads: local.map(() => 0),
                 keywords: [...new Set([...site.keywords, ...(j.keywords ?? [])])] };
        if (j.zone && j.zone !== site.zone) setNote(`용도지역이 다른 필지(${j.zone})가 섞였습니다. 첫 필지의 용도지역(${site.zone})으로 계산합니다.`);
      } else {
        const local = toLocal(j.ring);
        next = { pnus: [j.pnu], address: j.address, ring: j.ring, local, areaM2: ringArea(local), zone: j.zone || "제2종일반주거지역", roads: local.map(() => 0), restricted: [], neighbors: [], keywords: j.keywords ?? [], ground: [] };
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
    if (draw === "restricted") {
      if (!site) return;
      const next = { ...site, restricted: [...site.restricted, local] };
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
                         restricted: [], neighbors: [], keywords: j.keywords ?? [], ground: [] };
    setSite(next);
    setS((x) => ({ ...defaultSettings(zone, next.address), ...(x && { buildingKind: x.buildingKind, shapes: x.shapes, unitMix: x.unitMix }) }));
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

  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));
  const zoneLimit = site ? ZONES[site.zone] : undefined;
  const ord = site ? ordinanceLimit(site.address, site.zone) : null;

  // 입력칸 표시와 계산 버튼 비활성에 같은 범위를 쓴다(DB 제약·워커 검증과 같은 값).
  type NumKey = "bcr" | "far" | "minFloors" | "maxFloors" | "floorHeight" | "setback" | "spacingRatio" | "sideGap";
  const R: Record<NumKey, { label: string; unit: string; min: number; max: number; step?: number; hint?: string }> | null = s && {
    bcr: { label: "건폐율", unit: "%", min: 1, max: zoneLimit?.bcr ?? 100 },
    far: { label: "용적률", unit: "%", min: 1, max: zoneLimit?.far ?? 2000, step: 10 },
    minFloors: { label: "최저층수", unit: "층", min: 1, max: s.maxFloors },
    maxFloors: { label: "최고층수", unit: "층", min: 1, max: 80 },
    floorHeight: { label: "층고", unit: "m", min: 2.4, max: 6, step: 0.1 },
    setback: { label: "대지안의 공지", unit: "m", min: 0, max: 30, step: 0.5 },
    spacingRatio: { label: "인동거리 계수", unit: "×H", min: 0, max: 2, step: 0.1, hint: "앞뒤 동 간격 = 계수 × 높이" },
    sideGap: { label: "옆 동 간격", unit: "m", min: 0, max: 50 },
  };
  const mixTotal = s ? +s.unitMix.reduce((a, m) => a + (m.ratio || 0), 0).toFixed(2) : 0;
  const problems = !s || !R ? [] : [
    (Object.keys(R) as NumKey[]).some((k) => !inRange(s[k], R[k].min, R[k].max)) && "범위를 벗어난 값을 고쳐야 계산할 수 있습니다.",
    !s.shapes.length && "동타입을 하나 이상 고르세요.",
    s.shapes.some((t) => !inRange(t.unitsPerFloor, 2, 8)) && "층당 세대수는 2~8 이어야 합니다.",
    (s.unitMix.some((m) => !inRange(m.area, 15, 149) || !inRange(m.ratio, 0.01, 100)) ||
      new Set(s.unitMix.map((m) => m.area)).size !== s.unitMix.length) && "세대타입 면적(15~149㎡, 중복 없이)과 비율을 확인하세요.",
    mixTotal !== 100 && `세대 비율 합계가 ${mixTotal}%입니다. 100%로 맞추세요.`,
    site?.roads.some((w) => !inRange(w, 0, 100)) && "도로 폭은 0~100m 로 입력하세요.",
  ].filter((x): x is string => !!x);

  const field = (k: NumKey) => s && R && (
    <NumberField key={k} label={R[k].label} unit={R[k].unit} value={s[k]} onChange={set(k)} min={R[k].min} max={R[k].max} step={R[k].step} hint={R[k].hint} />
  );
  const setRoad = (i: number) => (w: number) => site && setSite({ ...site, roads: site.roads.map((x, j) => (j === i ? w : x)) });
  const toggleShape = (shape: Shape, on: boolean) =>
    s && set("shapes")(on ? [...s.shapes, { shape, unitsPerFloor: shape.startsWith("corridor") ? 6 : 4 }] : s.shapes.filter((t) => t.shape !== shape));
  const setMix = (i: number, k: "area" | "ratio") => (v: number) => s && set("unitMix")(s.unitMix.map((m, j) => (j === i ? { ...m, [k]: v } : m)));

  async function run() {
    if (!site || !s) return;
    setRunning(true);
    try {
      // 주변 기존 건물은 계산할 때마다 새로 받는다(일조 장애물). 못 받으면 빼고 계산한다(결과 화면에 반영 동수가 보인다).
      const nb = await fetch("/api/geo/buildings", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ring: site.ring }) })
        .then((r) => (r.ok ? r.json() : { neighbors: [], ground: [] })).catch(() => ({ neighbors: [], ground: [] }));
      await saveSite(id, { ...site, neighbors: nb.neighbors, ground: nb.ground ?? [] }); // 도로 폭도 여기서 저장한다
      await saveSettings(id, s);
      await startRun(id); // 계산은 워커가 한다. 결과 화면이 진행 상태를 보여 준다
      router.push(`/projects/${id}`);
    } catch (e) {
      setMsg((e as Error).message);
      setRunning(false);
    }
  }

  const edges = site ? siteEdges(site.local) : [];

  return (
    <main className="grid min-h-[calc(100dvh-var(--ml-header-h))] lg:grid-cols-[1fr_420px]">
      <section aria-label="대지 선택" className="relative">
        <SiteMap ring={site?.ring ?? null} roads={site?.roads} restricted={restrictedLonLat} draw={!!draw} onDraw={drawn} onPick={pick} label="지도. 클릭하면 그 위치의 필지를 대지로 고릅니다." />
        <p className="pointer-events-none absolute left-3 top-3 rounded-md bg-surface/90 px-3 py-2 text-xs text-muted shadow-card">
          {draw ? `${draw === "site" ? "사업영역" : "배치제한영역"}의 꼭짓점을 차례로 클릭하고, 마지막 점에서 더블클릭해 끝내세요.`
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
          <Button size="sm" variant={draw === "site" ? "primary" : "secondary"} aria-pressed={draw === "site"} onClick={() => setDraw(draw === "site" ? null : "site")}>
            <PenLine className="size-4" aria-hidden />사업영역 그리기
          </Button>
          <Button size="sm" variant={draw === "restricted" ? "primary" : "secondary"} aria-pressed={draw === "restricted"} disabled={!site}
                  onClick={() => setDraw(draw === "restricted" ? null : "restricted")}>
            <PenLine className="size-4" aria-hidden />배치제한영역 그리기
          </Button>
          <label className="sr-only" htmlFor="dxf-crs">DXF 좌표계</label>
          <select id="dxf-crs" value={crs} onChange={(e) => setCrs(e.target.value as keyof typeof CAD_CRS)}
                  className="h-8 rounded-md border border-border-input bg-sunken px-2 text-xs">
            {Object.entries(CAD_CRS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
          </select>
          <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border-input px-3 text-sm font-semibold focus-within:outline-2 focus-within:outline-accent hover:bg-bg-alt">
            DXF 불러오기
            <input type="file" accept=".dxf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importDxf(f); }} />
          </label>
          {!!site?.restricted.length && (
            <Button size="sm" variant="ghost" onClick={() => { const next = { ...site, restricted: [] }; setSite(next); saveSite(id, next); }}>
              배치제한영역 지우기 ({site.restricted.length})
            </Button>
          )}
        </div>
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
                      onChange={(e) => { const z = e.target.value; setSite({ ...site, zone: z }); setS((x) => ({ ...defaultSettings(z, site.address), ...(x && { buildingKind: x.buildingKind, shapes: x.shapes, unitMix: x.unitMix }) })); saveSite(id, { ...site, zone: z }); }}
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
            </dd>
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

        {s && (
          <Tabs defaultValue="basic" className="flex flex-col gap-4">
            <TabsList label="상세 설정" items={[{ value: "basic", label: "기본설정" }, { value: "limits", label: "건축개요" }, { value: "shape", label: "동타입" }, { value: "mix", label: "세대타입" }]} />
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
              <label className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={s.northSunlight} onChange={(e) => set("northSunlight")(e.target.checked)} className="size-4 accent-[var(--ml-accent)]" />
                정북 방향 일조 이격 적용 (주거지역)
              </label>
            </TabsContent>
            <TabsContent value="limits" className="grid grid-cols-2 gap-3">
              {(["bcr", "far", "minFloors", "maxFloors", "floorHeight", "setback", "spacingRatio", "sideGap"] as const).map(field)}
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
          <Button className="w-full" size="lg" disabled={!site || !s || problems.length > 0} loading={running} onClick={run}>배치안 계산</Button>
          <Button className="w-full" variant="ghost" onClick={() => router.push("/projects")}>나중에 하기</Button>
        </div>
      </aside>
    </main>
  );
}
