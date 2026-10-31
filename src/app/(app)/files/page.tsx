"use client";
import { Download } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Banner } from "@/components/ui/status";
import { listProjects } from "@/lib/data";
import { downloadDxf, downloadReport, downloadSunUnits } from "@/lib/report";
import type { Project } from "@/lib/types";
import { useData } from "@/lib/use-store";

// 결과 파일: 계산이 끝난 프로젝트마다 보고서·배치도·세대별 일조를 내려받는다(파일은 그때그때 브라우저에서 만든다).
function Row({ p }: { p: Project }) {
  const [idx, setIdx] = useState(p.results[0].idx);
  const r = p.results.find((x) => x.idx === idx)!;
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
      <Link href={`/projects/${p.id}`} className="min-w-0 flex-1 truncate text-sm hover:text-accent">#{p.no} {p.name}</Link>
      <Button size="sm" variant="secondary" onClick={() => downloadReport(p)}><Download className="size-4" aria-hidden />건축개요 보고서</Button>
      <select aria-label={`#${p.no} 배치안`} value={idx} onChange={(e) => setIdx(Number(e.target.value))}
              className="h-9 rounded-md border border-border-input bg-sunken px-2 text-sm">
        {p.results.map((x) => <option key={x.idx} value={x.idx}>{x.idx}안</option>)}
      </select>
      <Button size="sm" variant="secondary" onClick={() => downloadDxf(p, r)}><Download className="size-4" aria-hidden />배치도 DXF</Button>
      <Button size="sm" variant="secondary" disabled={r.metrics?.sun_avg_h === undefined} onClick={() => downloadSunUnits(p, r)}>
        <Download className="size-4" aria-hidden />세대별 일조
      </Button>
    </li>
  );
}

export default function FilesPage() {
  const projects = useData(listProjects);
  const done = (projects ?? []).filter((p) => p.results.length && p.site && p.settings);
  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-5 px-4 py-10">
      <h1 className="text-xl font-semibold">파일</h1>
      <p className="text-sm text-muted">계산을 마친 프로젝트의 결과 파일을 내려받습니다.</p>
      {projects === undefined ? <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />
        : done.length === 0 ? <Banner title="아직 결과가 있는 프로젝트가 없습니다">배치안을 계산하면 여기서 보고서와 도면을 받을 수 있습니다.</Banner>
        : <ul aria-label="결과 파일" className="rounded-lg border border-border bg-surface">{done.map((p) => <Row key={p.id} p={p} />)}</ul>}
    </main>
  );
}
