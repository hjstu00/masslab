"use client";
import { FileUp, Map, PencilRuler, Sparkles } from "lucide-react";
import Link from "next/link";
import { NewProjectButton } from "@/components/app-header";
import { ProjectTable } from "@/components/project-table";
import { listProjects } from "@/lib/data";
import { useData } from "@/lib/use-store";

const KINDS = [
  { Icon: Sparkles, title: "자동 배치", body: "필지와 조건만 정하면 법규 범위 안에서 배치안 10개를 비교합니다." },
  { Icon: PencilRuler, title: "직접 설계", body: "동을 직접 놓고 건폐율·용적률·간격을 바로 검토합니다. (준비 중)" },
  { Icon: FileUp, title: "배치안 검토", body: "CAD로 그린 배치안을 올려 3D와 수치로 확인합니다. (준비 중)" },
];

export default function HomePage() {
  const projects = useData(listProjects);
  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-10 px-4 py-10">
      <section aria-labelledby="start">
        <div className="mb-4 flex items-end justify-between gap-4">
          <div>
            <h1 id="start" className="text-xl font-semibold">무엇을 검토할까요?</h1>
            <p className="mt-1 text-sm text-muted">모든 결과는 3D로 확인할 수 있습니다.</p>
          </div>
          <NewProjectButton />
        </div>
        <div className="grid gap-4 md:grid-cols-3">
          {KINDS.map(({ Icon, title, body }) => (
            <div key={title} className="rounded-lg border border-border bg-surface p-5">
              <Icon className="size-6 text-accent" aria-hidden />
              <h2 className="mt-3 font-semibold">{title}</h2>
              <p className="mt-1 text-sm text-muted">{body}</p>
            </div>
          ))}
        </div>
      </section>

      <section aria-labelledby="tools" className="grid gap-4 md:grid-cols-2">
        <h2 id="tools" className="sr-only">보조 도구</h2>
        <div className="flex items-start gap-3 rounded-lg border border-border bg-surface p-5">
          <Map className="size-5 text-muted" aria-hidden />
          <div><p className="font-semibold">지적도 내려받기</p><p className="text-sm text-muted">대지 주변 지적도를 DXF로 받습니다. (준비 중)</p></div>
        </div>
        <div className="flex items-start gap-3 rounded-lg border border-border bg-surface p-5">
          <FileUp className="size-5 text-muted" aria-hidden />
          <div>
            <p className="font-semibold">CAD 사업영역 불러오기</p>
            <p className="text-sm text-muted">새 프로젝트의 대지 설정 화면에서 &lsquo;DXF 불러오기&rsquo;로 사업영역(닫힌 폴리라인)을 읽습니다. 동 평면 불러오기는 준비 중입니다.</p>
          </div>
        </div>
      </section>

      <section aria-labelledby="recent" className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 id="recent" className="text-lg font-semibold">최근 프로젝트</h2>
          <Link href="/projects" className="text-sm text-accent hover:underline">전체 보기</Link>
        </div>
        {projects === undefined ? <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" /> : <ProjectTable caption="최근 프로젝트" projects={projects.slice(0, 5)} />}
      </section>
    </main>
  );
}
