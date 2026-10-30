"use client";
import dynamic from "next/dynamic";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { AddressSearch } from "@/components/address-search";
import { Button } from "@/components/ui/button";
import { NumberField } from "@/components/ui/field";
import { Banner } from "@/components/ui/status";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import { getProject, saveSettings, saveSite, startRun } from "@/lib/data";
import { ringArea, toLocal } from "@/lib/geo";
import type { Settings, Site } from "@/lib/types";
import { defaultSettings, ZONES } from "@/lib/zones";

const SiteMap = dynamic(() => import("@/components/site-map").then((m) => m.SiteMap), {
  ssr: false,
  loading: () => <div className="size-full min-h-[420px] animate-pulse bg-sunken" />,
});

export default function SetupPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [site, setSite] = useState<Site | null>(null);
  const [s, setS] = useState<Settings | null>(null);
  const [msg, setMsg] = useState<string>();
  const [picking, setPicking] = useState(false);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    getProject(id).then((p) => {
      if (!p) return router.replace("/projects");
      setSite(p.site);
      setS(p.settings ?? (p.site ? defaultSettings(p.site.zone) : null));
    });
  }, [id, router]);

  async function pick([lon, lat]: [number, number]) {
    setPicking(true);
    setMsg(undefined);
    try {
      const res = await fetch(`/api/geo/parcel-at?lon=${lon}&lat=${lat}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      const local = toLocal(j.ring);
      const next: Site = { pnu: j.pnu, address: j.address, ring: j.ring, local, areaM2: ringArea(local), zone: j.zone || "제2종일반주거지역" };
      setSite(next);
      setS(defaultSettings(next.zone));
      await saveSite(id, next);
    } catch (e) {
      setMsg((e as Error).message);
    } finally {
      setPicking(false);
    }
  }

  const set = <K extends keyof Settings>(k: K) => (v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));
  const zoneLimit = site ? ZONES[site.zone] : undefined;

  // 입력칸 표시와 계산 버튼 비활성에 같은 범위를 쓴다(DB 제약·워커 검증과 같은 값).
  type NumKey = Exclude<keyof Settings, "northSunlight">;
  const R: Record<NumKey, { label: string; unit: string; min: number; max: number; step?: number; hint?: string }> | null = s && {
    bcr: { label: "건폐율", unit: "%", min: 1, max: zoneLimit?.bcr ?? 100 },
    far: { label: "용적률", unit: "%", min: 1, max: zoneLimit?.far ?? 2000, step: 10 },
    minFloors: { label: "최저층수", unit: "층", min: 1, max: s.maxFloors },
    maxFloors: { label: "최고층수", unit: "층", min: 1, max: 80 },
    floorHeight: { label: "층고", unit: "m", min: 2.4, max: 6, step: 0.1 },
    setback: { label: "대지안의 공지", unit: "m", min: 0, max: 30, step: 0.5 },
    unitArea: { label: "세대 전용면적", unit: "㎡", min: 15, max: 149 },
    unitsPerFloor: { label: "층당 세대수", unit: "세대", min: 2, max: 8 },
    spacingRatio: { label: "인동거리 계수", unit: "×H", min: 0, max: 2, step: 0.1, hint: "앞뒤 동 간격 = 계수 × 높이" },
    sideGap: { label: "옆 동 간격", unit: "m", min: 0, max: 50 },
  };
  const invalid = !!(s && R && (Object.keys(R) as NumKey[]).some((k) => !(s[k] >= R[k].min && s[k] <= R[k].max)));
  const field = (k: NumKey) => s && R && (
    <NumberField key={k} label={R[k].label} unit={R[k].unit} value={s[k]} onChange={set(k)} min={R[k].min} max={R[k].max} step={R[k].step} hint={R[k].hint} />
  );

  async function run() {
    if (!site || !s) return;
    setRunning(true);
    try {
      await saveSettings(id, s);
      await startRun(id); // 계산은 워커가 한다. 결과 화면이 진행 상태를 보여 준다
      router.push(`/projects/${id}`);
    } catch (e) {
      setMsg((e as Error).message);
      setRunning(false);
    }
  }

  return (
    <main className="grid min-h-[calc(100dvh-var(--ml-header-h))] lg:grid-cols-[1fr_380px]">
      <section aria-label="대지 선택" className="relative">
        <SiteMap ring={site?.ring ?? null} onPick={pick} label="지도. 클릭하면 그 위치의 필지를 대지로 고릅니다." />
        <p className="pointer-events-none absolute left-3 top-3 rounded-md bg-surface/90 px-3 py-2 text-xs text-muted shadow-card">
          {picking ? "필지를 찾는 중…" : "지도를 확대해 대지로 쓸 필지를 클릭하세요."}
        </p>
      </section>

      <aside className="flex flex-col gap-5 border-l border-border bg-surface p-5">
        <div>
          <h1 className="text-lg font-semibold">대지와 조건</h1>
          <p className="text-xs text-muted">필지를 고르면 용도지역과 기본 한도가 채워집니다. 값은 모두 고칠 수 있습니다.</p>
        </div>
        <AddressSearch onPick={pick} />
        {msg && <Banner kind="warning" title="진행하지 못했습니다">{msg}</Banner>}

        {site ? (
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-md bg-bg p-3 text-sm">
            <dt className="text-muted">주소</dt><dd className="break-all">{site.address}</dd>
            <dt className="text-muted">대지면적</dt><dd className="tabular-nums">{site.areaM2.toLocaleString("ko-KR", { maximumFractionDigits: 1 })} ㎡</dd>
            <dt className="text-muted">용도지역</dt>
            <dd>
              <select aria-label="용도지역" value={site.zone}
                      onChange={(e) => { const z = e.target.value; setSite({ ...site, zone: z }); setS(defaultSettings(z)); saveSite(id, { ...site, zone: z }); }}
                      className="h-8 w-full rounded border border-border-input bg-sunken px-2 text-sm">
                {Object.keys(ZONES).map((z) => <option key={z}>{z}</option>)}
              </select>
            </dd>
          </dl>
        ) : (
          <p className="rounded-md border border-dashed border-border p-4 text-sm text-muted">아직 고른 필지가 없습니다.</p>
        )}

        {s && (
          <Tabs defaultValue="limits" className="flex flex-col gap-4">
            <TabsList label="상세 조건" items={[{ value: "limits", label: "건축 한도" }, { value: "layout", label: "동·세대" }]} />
            <TabsContent value="limits" className="grid grid-cols-2 gap-3">
              {(["bcr", "far", "minFloors", "maxFloors", "floorHeight", "setback"] as const).map(field)}
              <label className="col-span-2 flex items-center gap-2 text-sm">
                <input type="checkbox" checked={s.northSunlight} onChange={(e) => set("northSunlight")(e.target.checked)} className="size-4 accent-[var(--ml-accent)]" />
                정북 방향 일조 이격 적용 (주거지역)
              </label>
            </TabsContent>
            <TabsContent value="layout" className="grid grid-cols-2 gap-3">
              {(["unitArea", "unitsPerFloor", "spacingRatio", "sideGap"] as const).map(field)}
              <p className="col-span-2 text-xs text-muted">이번 단계에서는 판상 일자형 동만 배치합니다.</p>
            </TabsContent>
          </Tabs>
        )}

        <div className="mt-auto space-y-2">
          {invalid && <p className="text-xs text-danger" role="alert">범위를 벗어난 값을 고쳐야 계산할 수 있습니다.</p>}
          <Button className="w-full" size="lg" disabled={!site || !s || invalid} loading={running} onClick={run}>배치안 계산</Button>
          <Button className="w-full" variant="ghost" onClick={() => router.push("/projects")}>나중에 하기</Button>
        </div>
      </aside>
    </main>
  );
}
