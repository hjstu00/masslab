"use client";
import { useState } from "react";
import { ProjectTable } from "@/components/project-table";
import { Tabs, TabsList } from "@/components/ui/tabs";
import { listProjects } from "@/lib/data";
import { useData } from "@/lib/use-store";

const TABS = [
  { value: "all", label: "전체" },
  { value: "draft", label: "작성중" },
  { value: "analyzing", label: "분석중" },
  { value: "done", label: "완료" },
];

export default function ProjectsPage() {
  const projects = useData(listProjects);
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  const shown = (projects ?? []).filter((p) => (tab === "all" || p.status === tab) && (!q || p.name.includes(q) || String(p.no) === q));

  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-5 px-4 py-10">
      <h1 className="text-xl font-semibold">프로젝트</h1>
      <div className="flex flex-wrap items-end justify-between gap-4">
        <Tabs value={tab} onValueChange={setTab}><TabsList label="상태별 보기" items={TABS} /></Tabs>
        <label className="flex flex-col gap-1 text-xs text-muted">
          이름이나 번호로 찾기
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
                 className="h-10 w-64 rounded-md border border-border-input bg-sunken px-3 text-sm text-fg focus:border-accent focus:outline-2 focus:outline-accent/40" />
        </label>
      </div>
      {projects === undefined ? <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" /> : <ProjectTable caption="프로젝트 목록" projects={shown} />}
    </main>
  );
}
