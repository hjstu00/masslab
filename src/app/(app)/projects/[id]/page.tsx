"use client";
import { Box, Copy, Download, Pencil, RotateCcw, Settings2, Star, Trash2 } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { PlanThumb } from "@/components/plan-thumb";
import { ResultGraph } from "@/components/result-charts";
import { Button } from "@/components/ui/button";
import { ResultCard } from "@/components/ui/result-card";
import { Banner, StatusChip, TypeBadge } from "@/components/ui/status";
import { copyProject, getProject, startRun, updateProject } from "@/lib/data";
import { KINDS, SHAPES, type Project } from "@/lib/types";
import { xlsx } from "@/lib/xlsx";
import { useData } from "@/lib/use-store";

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");
const SORTS = { idx: "번호순", far: "용적률 높은 순", households: "세대수 많은 순" } as const;

// 건축개요 보고서: 입력 조건과 배치안별 지표를 한 시트에 담는다.
function downloadReport(p: Project) {
  const s = p.site!, st = p.settings!;
  const rows: (string | number)[][] = [
    ["MASSLAB 건축개요 보고서"], ["프로젝트", p.name], ["대지위치", s.address], ["용도지역", s.zone], ["대지면적(㎡)", s.areaM2],
    ["건폐율·용적률 한도(%)", `${st.bcr} · ${st.far}`], ["층수", `${st.minFloors}~${st.maxFloors}`], ["건물종류", KINDS[st.buildingKind]],
    ["세대타입", st.unitMix.map((m) => `${m.area}㎡ ${m.ratio}%`).join(", ")], [],
    ["안", "건물종류", "동타입", "용적률(%)", "건폐율(%)", "용적률산정용연면적(㎡)", "건축면적(㎡)", "건물수", "최고층수", "최고높이(m)",
     "총 세대수", "총 주차대수", "추정공사비(천원)", "실사용대지면적(㎡)", "평균 일조시간(동지)", "일조 2시간 미만(%)", "세대 구성"],
    ...p.results.map((r) => [r.idx, KINDS[r.building_type] ?? "아파트", r.shape ? SHAPES[r.shape] : "판상 I형", r.far, r.bcr, r.gfa_m2, r.footprint_m2,
      r.building_count, r.floors, r.height, r.households, r.metrics?.parking ?? "", r.metrics?.cost_kkrw ?? "", r.metrics?.net_site_area_m2 ?? "", r.metrics?.sun_avg_h ?? "", r.metrics?.sun_lt2_pct ?? "",
      r.metrics?.mix.map((m) => `${m.area}㎡ ${m.count}`).join(", ") ?? ""]),
    [], ["공공데이터와 일반 법규로 계산한 참고 자료입니다. 지자체 조례·지구단위계획은 반영하지 않았습니다."],
  ];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(xlsx(rows, "건축개요"));
  a.download = `MASSLAB_${p.no}_건축개요.xlsx`;
  a.click();
  URL.revokeObjectURL(a.href);
}

export default function ResultPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const p = useData(() => getProject(id), [id]);
  const [checked, setChecked] = useState<number[]>([]);
  const [sort, setSort] = useState<keyof typeof SORTS>("idx");
  const [editing, setEditing] = useState(false);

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
            <span>#{p.no}</span><TypeBadge type={p.type} /><StatusChip status={p.status} />
            <span>만든 시각 {fmt(p.createdAt)}</span><span>계산 시작 {fmt(p.analysisStartedAt)}</span><span>계산 완료 {fmt(p.analysisDoneAt)}</span>
          </div>
        </div>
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
          {p.results.length > 0 && <Button variant="secondary" size="sm" onClick={() => downloadReport(p)}><Download className="size-4" aria-hidden />건축개요 보고서</Button>}
          <Link href={`/projects/${id}/setup`}><Button variant="secondary" size="sm"><Settings2 className="size-4" aria-hidden />조건 수정</Button></Link>
          <Button size="sm" disabled={!checked.length} onClick={() => open3D(checked)}><Box className="size-4" aria-hidden />선택안 3D</Button>
        </div>
      </header>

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
              <PlanThumb site={p.site.local} buildings={[]} roads={p.site.roads} restricted={p.site.restricted} label="입력개요: 대지·인접도로·배치제한영역" />
            </div>
            <figcaption className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
              <span className="flex items-center gap-1"><span className="h-0.5 w-4 border-t-2 border-dashed border-[var(--ml-site-boundary)]" aria-hidden />대지영역</span>
              <span className="flex items-center gap-1"><span className="h-1 w-4 rounded bg-accent-strong" aria-hidden />인접도로</span>
              <span className="flex items-center gap-1"><span className="size-3 rounded-sm bg-[var(--ml-text-muted)]/40" aria-hidden />배치제한영역</span>
            </figcaption>
          </figure>
          <div>
          <h2 id="input" className="mb-3 text-sm font-semibold">입력 조건</h2>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4">
            {[
              ["대지위치", p.site.address], ["용도지역", p.site.zone],
              ["대지면적", `${p.site.areaM2.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}㎡`], ["건폐율·용적률", `${p.settings.bcr}% · ${p.settings.far}%`],
              ["층수", `${p.settings.minFloors}~${p.settings.maxFloors}층`], ["층고", `${p.settings.floorHeight}m`],
              ["건물종류", KINDS[p.settings.buildingKind]], ["인동거리", `${p.settings.spacingRatio}H`],
              ["동타입", p.settings.shapes.map((t) => `${SHAPES[t.shape]}(${t.unitsPerFloor}세대)`).join(", ")],
              ["세대타입", p.settings.unitMix.map((m) => `${m.area}㎡ ${m.ratio}%`).join(", ")],
              ["배치제한영역", p.site.restricted.length ? `${p.site.restricted.length}곳` : "없음"],
              ["인접도로", p.site.roads.some((w) => w > 0) ? p.site.roads.map((w, i) => (w > 0 ? `변${i + 1} ${w}m` : "")).filter(Boolean).join(", ") : "지정 안 함"],
            ].map(([k, v]) => (
              <div key={k} className="min-w-0"><dt className="text-xs text-muted">{k}</dt><dd className="truncate">{v}</dd></div>
            ))}
          </dl>
          </div>
        </section>
      )}

      {p.results.length > 0 && p.site && (
        <section aria-labelledby="list" className="space-y-3">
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
                r={{ idx: r.idx, buildingType: `${KINDS[r.building_type] ?? "공동주택"}${r.shape ? ` · ${SHAPES[r.shape]}` : ""}`, far: r.far,
                   units: `${r.households.toLocaleString("ko-KR")}${r.building_type === "officetel" ? "호" : "세대"}`, extra: ["동수·층수", `${r.building_count}동 · ${r.floors}층`] }} />
            ))}
          </div>
          <ResultGraph results={p.results} />
          <Banner kind="warning" title="참고용 결과입니다">공공데이터와 일반 법규로 계산했습니다. 지자체 조례, 지구단위계획은 반영하지 않았고, 주차대수는 법정 최소 근사입니다.</Banner>
        </section>
      )}
    </main>
  );
}
