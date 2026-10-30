"use client";
import { Box } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { PlanThumb } from "@/components/plan-thumb";
import { Button } from "@/components/ui/button";
import { Banner } from "@/components/ui/status";
import { getProject } from "@/lib/data";
import { useData } from "@/lib/use-store";

const n = (v: number, d = 2) => v.toLocaleString("ko-KR", { maximumFractionDigits: d });

export default function ResultDetailPage() {
  const { id, idx } = useParams<{ id: string; idx: string }>();
  const p = useData(() => getProject(id), [id]);
  if (p === undefined) return <main className="mx-auto h-96 max-w-[var(--ml-content-max)] animate-pulse px-4 py-10" aria-busy="true" />;
  const r = p?.results.find((x) => x.idx === Number(idx));
  if (!p || !r || !p.site || !p.settings) return <main className="mx-auto max-w-[var(--ml-content-max)] px-4 py-10"><Banner kind="warning" title="결과를 찾을 수 없습니다" /></main>;

  const rows: [string, string][] = [
    ["대지면적", `${n(p.site.areaM2)}㎡`], ["용적률", `${n(r.far)}%`],
    ["건폐율", `${n(r.bcr)}%`], ["용적률 산정 연면적", `${n(r.gfa_m2)}㎡`],
    ["건축면적", `${n(r.footprint_m2)}㎡`], ["동수", `${r.building_count}동`],
    ["층수", `${r.floors}층`], ["최고높이", `${n(r.height)}m`],
    ["세대수", `${n(r.households, 0)}세대`], ["동 방향", r.angle === 0 ? "정남향" : `정남에서 ${Math.abs(r.angle)}° ${r.angle > 0 ? "동" : "서"}쪽`],
  ];

  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-6 px-4 py-10">
      <nav aria-label="경로" className="text-xs text-muted">
        <Link href="/projects" className="hover:text-fg">프로젝트</Link> › <Link href={`/projects/${id}`} className="hover:text-fg">결과</Link> › {r.idx}안
      </nav>
      <nav aria-label="배치안 이동" className="flex flex-wrap gap-2">
        {p.results.map((x) => (
          <Link key={x.idx} href={`/projects/${id}/results/${x.idx}`} aria-current={x.idx === r.idx ? "page" : undefined}
                className={`rounded-md px-3 py-1.5 text-sm ${x.idx === r.idx ? "bg-accent text-on-accent" : "bg-surface text-muted hover:text-fg"}`}>{x.idx}안</Link>
        ))}
      </nav>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,480px)_1fr]">
        <section className="space-y-3">
          <div className="aspect-square rounded-lg border border-border bg-sunken p-4">
            <PlanThumb site={p.site.local} buildings={r.buildings} label={`${r.idx}안 배치도`} />
          </div>
          <Button className="w-full" onClick={() => window.open(`/viewer/${id}?r=${r.idx}`, "_blank", "noopener")}>
            <Box className="size-4" aria-hidden />3D로 보기
          </Button>
        </section>
        <section aria-labelledby="summary">
          <h1 id="summary" className="mb-3 text-lg font-semibold">{r.idx}안 건축 개요</h1>
          <dl className="grid grid-cols-1 overflow-hidden rounded-lg border border-border sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[9rem_1fr] border-b border-border text-sm">
                <dt className="bg-surface px-3 py-2.5 text-muted">{k}</dt><dd className="px-3 py-2.5 tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-muted">연면적은 동 바닥면적 × 층수로 계산한 근사값입니다. 주차, 공사비, 일조 분석은 다음 단계에서 추가합니다.</p>
        </section>
      </div>
    </main>
  );
}
