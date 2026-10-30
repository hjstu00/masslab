"use client";
import { Box, Settings2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useState } from "react";
import { PlanThumb } from "@/components/plan-thumb";
import { Button } from "@/components/ui/button";
import { ResultCard } from "@/components/ui/result-card";
import { Banner, StatusChip, TypeBadge } from "@/components/ui/status";
import { getProject, startRun } from "@/lib/data";
import { useData } from "@/lib/use-store";

const fmt = (iso?: string) => (iso ? new Date(iso).toLocaleString("ko-KR") : "-");

export default function ResultPage() {
  const { id } = useParams<{ id: string }>();
  const p = useData(() => getProject(id), [id]);
  const [checked, setChecked] = useState<number[]>([]);

  if (p === undefined) return <main className="mx-auto h-96 max-w-[var(--ml-content-max)] animate-pulse px-4 py-10" aria-busy="true" />;
  if (p === null) return <main className="mx-auto max-w-[var(--ml-content-max)] px-4 py-10"><Banner kind="warning" title="프로젝트를 찾을 수 없습니다" /></main>;

  const open3D = (idx: number[]) => window.open(`/viewer/${id}?r=${idx.join(",")}`, "_blank", "noopener");

  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-6 px-4 py-10">
      <nav aria-label="경로" className="text-xs text-muted"><Link href="/projects" className="hover:text-fg">프로젝트</Link> › 결과</nav>
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="break-all text-xl font-semibold">{p.name}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-muted">
            <span>#{p.no}</span><TypeBadge type={p.type} /><StatusChip status={p.status} />
            <span>만든 시각 {fmt(p.createdAt)}</span><span>계산 시작 {fmt(p.analysisStartedAt)}</span><span>계산 완료 {fmt(p.analysisDoneAt)}</span>
          </div>
        </div>
        <div className="flex gap-2">
          <Link href={`/projects/${id}/setup`}><Button variant="secondary" size="sm"><Settings2 className="size-4" aria-hidden />조건 수정</Button></Link>
          <Button size="sm" disabled={!checked.length} onClick={() => open3D(checked)}><Box className="size-4" aria-hidden />선택안 3D</Button>
        </div>
      </header>

      {p.status === "analyzing" && <Banner kind="progress" title="배치안을 계산하고 있습니다">끝나면 이 화면이 자동으로 바뀝니다.</Banner>}
      {(p.status === "needs_check" || p.status === "failed") && (
        <Banner kind="warning" title={p.status === "failed" ? "계산에 실패했습니다" : "조건을 다시 확인해 주세요"}>
          {p.statusReason}
          <div className="mt-3"><Button size="sm" variant="secondary" onClick={() => startRun(id).catch((e) => alert((e as Error).message))}>다시 계산</Button></div>
        </Banner>
      )}
      {p.status === "draft" && <Banner title="아직 계산하지 않았습니다"><Link className="text-accent underline" href={`/projects/${id}/setup`}>대지와 조건을 정하러 가기</Link></Banner>}

      {p.site && p.settings && (
        <section aria-labelledby="input" className="rounded-lg border border-border bg-surface p-4">
          <h2 id="input" className="mb-3 text-sm font-semibold">입력 조건</h2>
          <dl className="grid grid-cols-2 gap-x-6 gap-y-1.5 text-sm sm:grid-cols-4">
            {[
              ["대지위치", p.site.address], ["용도지역", p.site.zone],
              ["대지면적", `${p.site.areaM2.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}㎡`], ["건폐율·용적률", `${p.settings.bcr}% · ${p.settings.far}%`],
              ["층수", `${p.settings.minFloors}~${p.settings.maxFloors}층`], ["층고", `${p.settings.floorHeight}m`],
              ["세대", `${p.settings.unitArea}㎡ × 층당 ${p.settings.unitsPerFloor}`], ["인동거리", `${p.settings.spacingRatio}H`],
            ].map(([k, v]) => (
              <div key={k} className="min-w-0"><dt className="text-xs text-muted">{k}</dt><dd className="truncate">{v}</dd></div>
            ))}
          </dl>
        </section>
      )}

      {p.results.length > 0 && p.site && (
        <section aria-labelledby="list" className="space-y-3">
          <h2 id="list" className="text-lg font-semibold">배치안 {p.results.length}개</h2>
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 lg:grid-cols-5">
            {p.results.map((r) => (
              <ResultCard key={r.idx} href={`/projects/${id}/results/${r.idx}`}
                thumb={<PlanThumb site={p.site!.local} buildings={r.buildings} label={`${r.idx}안 배치도: ${r.building_count}동 ${r.floors}층`} />}
                checked={checked.includes(r.idx)} disabledCheck={checked.length >= 4}
                onCheck={(v) => setChecked((c) => (v ? [...c, r.idx] : c.filter((x) => x !== r.idx)))}
                on3D={() => open3D([r.idx])}
                r={{ idx: r.idx, buildingType: "공동주택", far: r.far, units: `${r.households.toLocaleString("ko-KR")}세대`, extra: ["동수·층수", `${r.building_count}동 · ${r.floors}층`] }} />
            ))}
          </div>
          <Banner kind="warning" title="참고용 결과입니다">공공데이터와 일반 법규로 계산했습니다. 지자체 조례, 지구단위계획, 주차는 아직 반영하지 않았습니다.</Banner>
        </section>
      )}
    </main>
  );
}
