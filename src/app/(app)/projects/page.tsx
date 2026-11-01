"use client";
import { useState } from "react";
import { ProjectTable } from "@/components/project-table";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import { listProjects } from "@/lib/data";
import { useData } from "@/lib/use-store";

const TABS = [
  { value: "all", label: "전체" },
  { value: "fav", label: "즐겨찾기" },
  { value: "draft", label: "작성중" },
  { value: "analyzing", label: "분석중" },
  { value: "done", label: "완료" },
  { value: "trash", label: "휴지통" },
];

export default function ProjectsPage() {
  const live = useData(listProjects);
  const trashed = useData(() => listProjects(true));
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  const projects = tab === "trash" ? trashed : live;
  const shown = (projects ?? []).filter((p) => (tab === "all" || tab === "trash" || (tab === "fav" ? p.favorite : p.status === tab))
    && (!q || p.name.includes(q) || String(p.no) === q));

  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-5 px-4 py-10">
      <h1 className="text-xl font-semibold">프로젝트</h1>
      <Tabs value={tab} onValueChange={setTab} className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-full overflow-x-auto"><TabsList label="상태별 보기" items={TABS} /></div>
          <label className="flex flex-col gap-1 text-xs text-muted">
            이름이나 번호로 찾기
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
                   className="h-10 w-64 rounded-md border border-border-input bg-sunken px-3 text-sm text-fg focus:border-accent focus:outline-2 focus:outline-accent/40" />
          </label>
        </div>
        {/* 탭이 가리키는 내용 영역(aria-controls 대상)이 있어야 한다: BUG-001 */}
        <TabsContent value={tab}>
          {projects === undefined ? <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" /> : <ProjectTable caption="프로젝트 목록" projects={shown} trash={tab === "trash"} pageSize={20} />}
        </TabsContent>
      </Tabs>
    </main>
  );
}
