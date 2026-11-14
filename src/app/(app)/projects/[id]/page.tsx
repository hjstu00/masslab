"use client";
import { Box, Copy, Download, Pencil, RotateCcw, Settings2, Star, Trash2, Upload } from "lucide-react";
import { layoutKitText } from "@/components/layoutkit-panel";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { PlanThumb } from "@/components/plan-thumb";
import { ResultGraph } from "@/components/result-charts";
import { Button } from "@/components/ui/button";
import { ResultCard } from "@/components/ui/result-card";
import { Banner, StatusChip, TypeBadge } from "@/components/ui/status";
import { copyProject, createPlanning, getProject, saveCadFile, startRun, updateProject } from "@/lib/data";
import { CadPick } from "@/components/cad-pick";
import { layoutFromDxf } from "@/lib/dxf-import";
import { CAD_CRS, toLocal, toLonLatFrom } from "@/lib/geo";
import { DESIGN_STAGES, INFO_FIELDS, KINDS, type ProjectInfo, shapeName, SHAPES } from "@/lib/types";
import { downloadCadastral, downloadCadastralPng, downloadReport } from "@/lib/report";
import { useData } from "@/lib/use-store";

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");
// 계산 요청부터 끝날 때까지(워커 대기 포함)
const took = (from?: string, to?: string) => {
  if (!from || !to) return "-";
  const s = Math.max(0, Math.round((Date.parse(to) - Date.parse(from)) / 1000));
  return s < 60 ? `${s}초` : `${Math.floor(s / 60)}분 ${s % 60}초`;
};
const SORTS = { idx: "번호순", far: "용적률 높은 순", households: "세대수 많은 순" } as const;


export default function ResultPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const p = useData(() => getProject(id), [id]);
  const [checked, setChecked] = useState<number[]>([]);
  const [sort, setSort] = useState<keyof typeof SORTS>("idx");
  const [editing, setEditing] = useState(false);
  const [cad, setCad] = useState<{ busy?: "DXF" | "PNG"; msg?: string }>({});
  const [crs, setCrs] = useState<keyof typeof CAD_CRS>("EPSG:5186");
  // 배치안 DXF: 동 외곽선·층수를 읽어 PLANNING 프로젝트로 평가한다(층수 글자가 없으면 최고층수).
  async function importLayout(file: File) {
    if (!p?.site || !p.settings) return;
    const { buildings, labelled, skipped } = layoutFromDxf(await file.text(), p.settings.maxFloors);
    if (!buildings.length) return setCad({ msg: "배치안 DXF 에서 닫힌 도형(동 외곽선)을 찾지 못했습니다." });
    try {
      const layout = buildings.map((b) => ({ coords: toLocal(toLonLatFrom(crs, b.coords)), floors: b.floors }));
      saveCadFile("layout", file.name.replace(/\.dxf$/i, ""), { buildings: layout }).catch(() => undefined); // 자료함에 둔다
      setCad({ msg: `배치안 ${buildings.length}동(층수 글자 ${labelled}동${skipped ? `, 감싸는 도형 ${skipped}개 제외` : ""})을 검토합니다.` });
      router.push(`/projects/${await createPlanning(p, layout)}`);
    } catch (e) {
      setCad({ msg: (e as Error).message });
    }
  }
  // 프로젝트 정보는 칸마다 따로 저장하므로, 화면이 새로 불러오기 전에 이어 저장해도 앞 칸 값이 지워지지 않게 마지막 저장값에 합친다.
  const info = useRef<{ id: string; v: ProjectInfo } | null>(null);
  // 저장은 차례로 보낸다: 앞 요청이 늦게 닿으면 옛 값 전체로 덮어써 뒤 칸 값이 지워진다(F21 에서 가끔 실패)
  const infoQ = useRef<Promise<unknown>>(Promise.resolve());
  const [layers, setLayers] = useState({ roads: true, restricted: true, open: true, plan: false }); // 입력개요 레이어 켜고 끄기

  if (p === undefined) return <main className="mx-auto h-96 max-w-[var(--ml-content-max)] animate-pulse px-4 py-10" aria-busy="true" />;
  if (p === null) return <main className="mx-auto max-w-[var(--ml-content-max)] px-4 py-10"><Banner kind="warning" title="프로젝트를 찾을 수 없습니다" /></main>;

  const open3D = (idx: number[]) => window.open(`/viewer/${id}?r=${idx.join(",")}`, "_blank", "noopener");
  const rename = (v: string) => { setEditing(false); if (v.trim() && v.trim() !== p.name) updateProject(id, { name: v.trim().slice(0, 200) }); };
  const shown = [...p.results].sort((a, b) => (sort === "idx" ? a.idx - b.idx : b[sort] - a[sort]));

  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-6 px-4 py-10">
      <nav aria-label="경로" className="text-xs text-muted"><Link href="/projects" className="hover:text-fg">프로젝트</Link> › 결과</nav>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {editing ? (
            <input aria-label="프로젝트 제목" defaultValue={p.name} autoFocus maxLength={200} onBlur={(e) => rename(e.target.value)}
                   onKeyDown={(e) => { if (e.key === "Enter") rename(e.currentTarget.value); if (e.key === "Escape") setEditing(false); }}
                   className="h-9 w-full min-w-[20rem] rounded-md border border-accent bg-sunken px-2 text-xl font-semibold" />
          ) : (
            <h1 className="flex items-center gap-2 break-all text-xl font-semibold">
              {p.name}
              <button type="button" aria-label="제목 수정" onClick={() => setEditing(true)} className="rounded p-1 text-muted hover:text-fg focus-visible:outline-2 focus-visible:outline-accent">
                <Pencil className="size-4" aria-hidden />
              </button>
            </h1>
          )}
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
            <span>#{p.no}</span><TypeBadge type={p.type} /><span data-log-show="status"><StatusChip status={p.status} /></span>
            <span>만든 시각 {fmt(p.createdAt)}</span><span>계산 시작 {fmt(p.analysisStartedAt)}</span><span>계산 완료 {fmt(p.analysisDoneAt)}</span><span>걸린 시간 {took(p.analysisRequestedAt, p.analysisDoneAt)}</span>
          </div>
        </div>
        <div className="space-y-2">
        {/* 1줄: 프로젝트 관리, 2줄: 내려받기·검토·조건 수정·3D */}
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" aria-pressed={p.favorite} onClick={() => updateProject(id, { favorite: !p.favorite })}>
            <Star className={`size-4 ${p.favorite ? "fill-warning text-warning" : ""}`} aria-hidden />즐겨찾기
          </Button>
          <Button variant="ghost" size="sm" onClick={async () => router.push(`/projects/${await copyProject(p)}/setup`)}><Copy className="size-4" aria-hidden />복사</Button>
          {!p.deletedAt && (
            <Button variant="ghost" size="sm" onClick={async () => { await updateProject(id, { deleted_at: new Date().toISOString() }); router.push("/projects"); }}>
              <Trash2 className="size-4" aria-hidden />휴지통으로
            </Button>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {p.results.length > 0 && <Button variant="secondary" size="sm" onClick={() => downloadReport(p)}><Download className="size-4" aria-hidden />건축개요 보고서</Button>}
          {p.site && ([["DXF", downloadCadastral], ["PNG", downloadCadastralPng]] as const).map(([kind, run]) => (
            <Button key={kind} variant="secondary" size="sm" loading={cad.busy === kind} disabled={!!cad.busy} onClick={async () => {
              setCad({ busy: kind });
              try {
                const r = await run(p);
                setCad({ msg: `연속지적도 ${kind}: 대지 둘레 약 200m, ${r.count}필지${r.truncated ? " (필지가 많아 일부만 받았습니다)" : ""}` });
              } catch (e) {
                setCad({ msg: (e as Error).message });
              }
            }}><Download className="size-4" aria-hidden />연속지적도 {kind}</Button>
          ))}
          {p.site && p.settings && (
            <span className="inline-flex items-center gap-1">
              <label className="sr-only" htmlFor="layout-crs">배치안 DXF 좌표계</label>
              <select id="layout-crs" value={crs} onChange={(e) => setCrs(e.target.value as keyof typeof CAD_CRS)}
                      className="h-8 rounded-md border border-border-input bg-sunken px-2 text-xs">
                {Object.entries(CAD_CRS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
              </select>
              <label className="inline-flex h-8 cursor-pointer items-center gap-1 rounded-md border border-border-input px-3 text-sm font-semibold focus-within:outline-2 focus-within:outline-accent hover:bg-bg-alt">
                <Upload className="size-4" aria-hidden />배치안 DXF 검토
                <input type="file" accept=".dxf" className="sr-only" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) importLayout(f); }} />
              </label>
              <CadPick kind="layout" onPick={async (f) => {
                try {
                  setCad({ msg: `자료함의 배치안 '${f.name}'(${f.data.buildings.length}동)을 검토합니다.` });
                  router.push(`/projects/${await createPlanning(p, f.data.buildings)}`);
                } catch (e) {
                  setCad({ msg: (e as Error).message });
                }
              }} />
            </span>
          )}
          <Link href={`/projects/${id}/setup`}><Button variant="secondary" size="sm"><Settings2 className="size-4" aria-hidden />조건 수정</Button></Link>
          <Button size="sm" disabled={!checked.length} onClick={() => open3D(checked)}><Box className="size-4" aria-hidden />선택안 3D</Button>
        </div>
        </div>
      </header>
      {cad.msg && <p role="status" className="-mt-2 mb-4 text-xs text-muted">{cad.msg}</p>}
      {p.type === "PLANNING" && p.results[0]?.metrics?.checks && (
        <Banner kind={p.results[0].metrics.checks.length ? "warning" : "info"}
                title={p.results[0].metrics.checks.length ? `배치안 검토: 기준 위반 ${p.results[0].metrics.checks.length}건` : "배치안 검토: 기준 위반 없음"}>
          {p.results[0].metrics.checks.length > 0 && <ul className="list-disc pl-5">{p.results[0].metrics.checks.map((c) => <li key={c}>{c}</li>)}</ul>}
        </Banner>
      )}

      {p.deletedAt && (
        <Banner kind="warning" title="휴지통에 있는 프로젝트입니다">
          <Button size="sm" variant="secondary" className="mt-2" onClick={() => updateProject(id, { deleted_at: null })}><RotateCcw className="size-4" aria-hidden />복원</Button>
        </Banner>
      )}
      <label className="block space-y-1.5">
        <span className="text-xs font-medium text-muted">메모 ({p.memo.length}/500)</span>
        <textarea key={p.memo} defaultValue={p.memo} maxLength={500} rows={2} onBlur={(e) => e.target.value !== p.memo && updateProject(id, { memo: e.target.value })}
                  className="w-full rounded-md border border-border-input bg-sunken px-3 py-2 text-sm focus:border-accent focus:outline-2 focus:outline-accent/40" />
      </label>
      <details className="rounded-md border border-border bg-surface px-4 py-2" open={Object.values(p.info).some(Boolean) || undefined}>
        <summary className="cursor-pointer text-sm font-semibold">프로젝트 정보</summary>
        <div className="grid gap-3 py-3 sm:grid-cols-2 lg:grid-cols-4">
          {(Object.entries(INFO_FIELDS) as [keyof typeof INFO_FIELDS, string][]).map(([k, label]) => {
            const save = (v: string) => {
              const cur = info.current?.id === id ? info.current.v : p.info;
              if (v.trim() === (cur[k] ?? "")) return;
              const next = { ...cur, [k]: v.trim() };
              info.current = { id, v: next };
              infoQ.current = infoQ.current.catch(() => {}).then(() => updateProject(id, { info: next }));
            };
            const cls = "h-9 w-full rounded-md border border-border-input bg-sunken px-2 text-sm focus:border-accent focus:outline-2 focus:outline-accent/40";
            return (
              <label key={k} className="space-y-1">
                <span className="text-xs text-muted">{label}</span>
                {k === "stage" ? (
                  <select value={p.info.stage ?? ""} onChange={(e) => save(e.target.value)} className={cls}>
                    <option value="">선택 안 함</option>
                    {DESIGN_STAGES.map((s) => <option key={s}>{s}</option>)}
                  </select>
                ) : (
                  <input key={p.info[k] ?? ""} defaultValue={p.info[k] ?? ""} maxLength={100} type={k === "authorPhone" ? "tel" : "text"}
                         onBlur={(e) => save(e.target.value)} className={cls} />
                )}
              </label>
            );
          })}
        </div>
      </details>

      {p.status === "analyzing" && <Banner kind="progress" title="배치안을 계산하고 있습니다">끝나면 이 화면이 자동으로 바뀝니다.</Banner>}
      {(p.status === "needs_check" || p.status === "failed") && (
        <Banner kind="warning" title={p.status === "failed" ? "계산에 실패했습니다" : "조건을 다시 확인해 주세요"}>
          {p.statusReason}
          <div className="mt-3"><Button size="sm" variant="secondary" onClick={() => startRun(id).catch((e) => alert((e as Error).message))}>다시 계산</Button></div>
        </Banner>
      )}
      {p.status === "draft" && <Banner title="아직 계산하지 않았습니다"><Link className="text-accent underline" href={`/projects/${id}/setup`}>대지와 조건을 정하러 가기</Link></Banner>}

      {p.site && p.settings && (
        <section aria-labelledby="input" className="grid gap-5 rounded-lg border border-border bg-surface p-4 md:grid-cols-[220px_1fr]">
          <figure className="space-y-2">
            <div className="aspect-square rounded-md bg-sunken p-2">
              <PlanThumb site={p.site.local} buildings={layers.plan ? (p.results[0]?.buildings ?? []) : []}
                         roads={layers.roads ? p.site.roads : undefined} restricted={layers.restricted ? p.site.restricted : undefined}
                         open={layers.open ? p.site.openSpaces : undefined} label="입력개요: 대지·인접도로·배치제한영역" />
            </div>
            {/* 범례 2열: 체크박스 칸·기호 칸(폭 고정)·이름이 줄마다 같은 자리에 오게 한다 */}
            <figcaption className="grid grid-cols-2 gap-x-2 gap-y-1.5 text-xs text-muted">
              <span className="flex items-center gap-1 whitespace-nowrap">
                <span className="size-3 shrink-0" aria-hidden />
                <span className="flex w-4 shrink-0 justify-center" aria-hidden><span className="h-0.5 w-4 border-t-2 border-dashed border-[var(--ml-site-boundary)]" /></span>대지영역
              </span>
              {([["roads", "인접도로", "h-1 w-4 rounded bg-accent-strong"], ["restricted", "배치제한영역", "size-3 rounded-sm bg-[var(--ml-text-muted)]/40"],
                 ["open", "인접공지영역", "size-3 rounded-sm bg-[var(--ml-success)]/40"],
                 ["plan", "1안 배치", "size-3 rounded-sm bg-accent"]] as const).map(([k, t, sw]) => (
                <label key={k} className="flex cursor-pointer items-center gap-1 whitespace-nowrap">
                  <input type="checkbox" checked={layers[k]} disabled={k === "plan" && !p.results.length}
                         onChange={(e) => setLayers((l) => ({ ...l, [k]: e.target.checked }))} className="m-0 size-3 shrink-0 accent-[var(--ml-accent)]" />
                  <span className="flex w-4 shrink-0 justify-center" aria-hidden><span className={sw} /></span>{t}
                </label>
              ))}
            </figcaption>
          </figure>
          <div>
          <h2 id="input" className="mb-3 text-sm font-semibold">입력 조건</h2>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4">
            {[
              ["대지위치", p.site.address], ["용도지역", p.site.zone],
              ["대지면적", `${p.site.areaM2.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}㎡`], ["건폐율·용적률", `${p.settings.bcr}% · ${p.settings.far}%`],
              ["층수", `${p.settings.minFloors}~${p.settings.maxFloors}층`], ["층고", `${p.settings.floorHeight}m`], ["공사비 단가", `${p.settings.costPerM2}만원/㎡`],
              ["건물종류", KINDS[p.settings.buildingKind]], ["인동거리", `${p.settings.spacingRatio}H`],
              ["동타입", [...p.settings.shapes.map((t) => `${SHAPES[t.shape]}(${t.unitsPerFloor}세대)`), ...p.settings.customPlans.map((c) => `${c.name}(${c.unitsPerFloor}세대)`)].join(", ")],
              ["세대타입", p.settings.unitMix.map((m) => `${m.area}㎡ ${m.ratio}%`).join(", ")],
              ["배치 전략", layoutKitText(p.settings.layoutKit)],
              ["토지이용계획", p.site.keywords.join(" · ") || "-"],
              ["주변 건물(일조)", `${p.site.neighbors.length}동 반영 (실제 높이 ${p.site.neighbors.filter((n) => n.source === "height").length}동)`],
              ["배치제한영역", p.site.restricted.length ? `${p.site.restricted.length}곳` : "없음"],
              ["인접공지영역", p.site.openSpaces.length ? `${p.site.openSpaces.length}곳` : "없음"],
              ["지반고", p.site.terrain ? `꼭짓점 ${p.site.terrain.levels.filter((v) => v !== null).length}곳${p.site.terrain.adj !== null ? ` · 인접대지 ${p.site.terrain.adj}m` : ""}` : "평지"],
              ["인접도로", p.site.roads.some((w) => w > 0) ? p.site.roads.map((w, i) => (w > 0 ? `변${i + 1} ${w}m` : "")).filter(Boolean).join(", ") : "지정 안 함"],
            ].map(([k, v]) => (
              <div key={k} className="min-w-0"><dt className="text-xs text-muted">{k}</dt><dd className="truncate">{v}</dd></div>
            ))}
          </dl>
          </div>
        </section>
      )}

      {p.results.length > 0 && p.site && (
        <section aria-labelledby="list" className="space-y-3" data-log-show="results"
                 data-log-text={`${p.results.length}개 · 1안 ${p.results[0].households}세대 용적률 ${p.results[0].far}% ${p.results[0].floors}층`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 id="list" className="text-lg font-semibold">배치안 {p.results.length}개</h2>
            <select aria-label="정렬" value={sort} onChange={(e) => setSort(e.target.value as keyof typeof SORTS)}
                    className="h-9 rounded-md border border-border-input bg-sunken px-2 text-sm">
              {Object.entries(SORTS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select>
          </div>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
            {shown.map((r) => (
              <ResultCard key={r.idx} href={`/projects/${id}/results/${r.idx}`}
                thumb={<PlanThumb site={p.site!.local} buildings={r.buildings} label={`${r.idx}안 배치도: ${r.building_count}동 ${r.floors}층`} />}
                checked={checked.includes(r.idx)} disabledCheck={checked.length >= 4}
                onCheck={(v) => setChecked((c) => (v ? [...c, r.idx] : c.filter((x) => x !== r.idx)))}
                on3D={() => open3D([r.idx])}
                r={{ idx: r.idx, buildingType: `${KINDS[r.building_type] ?? "공동주택"}${r.shape ? ` · ${shapeName(r)}` : ""}`, far: r.far,
                   units: `${r.households.toLocaleString("ko-KR")}${r.building_type === "officetel" ? "호" : "세대"}`, extra: [["동수·층수", `${r.building_count}동 · ${r.floors}층`],
                     ["평균 일조시간", r.metrics?.sun_avg_h !== undefined ? `${r.metrics.sun_avg_h.toFixed(1)}시간` : "-"],
                     ...(r.metrics?.strategy ? [["배치 전략", `${r.metrics.strategy.firm} · ${r.metrics.strategy.name}`] as [string, string]] : [])] }} />
            ))}
          </div>
          <ResultGraph results={p.results} />
          <Banner kind="warning" title="참고용 결과입니다">공공데이터와 일반 법규로 계산했습니다. 건폐율·용적률 기본값은 지자체 도시계획 조례 표(전국 160개 지역, 일부 시군 제외)에서 가져오며, 지구단위계획은 반영하지 않았습니다. 주차대수는 법정 최소 근사입니다.</Banner>
        </section>
      )}
    </main>
  );
}
