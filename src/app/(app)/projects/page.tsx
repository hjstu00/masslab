"use client";
import { useEffect, useState } from "react";
import { ProjectCards, ProjectDetails, ProjectTable } from "@/components/project-table";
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
type View = "list" | "detail" | "card";

export default function ProjectsPage() {
  const live = useData(listProjects);
  const trashed = useData(() => listProjects(true));
  const [tab, setTab] = useState("all");
  const [q, setQ] = useState("");
  // 목록/상세/카드 보기: 이 브라우저에만 기억한다(저장소를 못 쓰면 목록)
  const [view, setView] = useState<View>("list");
  useEffect(() => { try { const v = localStorage.getItem("masslab:projects-view"); if (v === "card" || v === "detail") setView(v); } catch {} }, []);
  const pick = (v: View) => { setView(v); try { localStorage.setItem("masslab:projects-view", v); } catch {} };
  const projects = tab === "trash" ? trashed : live;
  const shown = (projects ?? []).filter((p) => (tab === "all" || tab === "trash" || (tab === "fav" ? p.favorite : p.status === tab))
    && (!q || p.name.includes(q) || String(p.no) === q));

  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-5 px-4 py-10">
      <h1 className="text-xl font-semibold">프로젝트</h1>
      <Tabs value={tab} onValueChange={setTab} className="space-y-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-full overflow-x-auto"><TabsList label="상태별 보기" items={TABS} /></div>
          <div className="flex w-full flex-wrap items-end gap-3 sm:w-auto">
          <div role="group" aria-label="보기" className="inline-flex h-10 rounded-md border border-border-input p-1">
            {([["list", "목록"], ["detail", "상세"], ["card", "카드"]] as const).map(([v, t]) => (
              <button key={v} type="button" aria-pressed={view === v} onClick={() => pick(v)}
                      className={`rounded px-3 text-sm ${view === v ? "bg-accent font-semibold text-on-accent" : "text-muted hover:text-fg"} focus-visible:outline-2 focus-visible:outline-accent`}>{t}</button>
            ))}
          </div>
          <label className="flex w-full flex-col gap-1 text-xs text-muted sm:w-auto">
            이름이나 번호로 찾기
            <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
                   className="h-10 w-full rounded-md sm:w-64 border border-border-input bg-sunken px-3 text-sm text-fg focus:border-accent focus:outline-2 focus:outline-accent/40" />
          </label>
          </div>
        </div>
        {/* 탭이 가리키는 내용 영역(aria-controls 대상)이 있어야 한다: BUG-001 */}
        <TabsContent value={tab}>
          {projects === undefined ? <div className="h-60 animate-pulse rounded-lg bg-surface" aria-busy="true" />
            : view === "card" && tab !== "trash" ? <ProjectCards caption="프로젝트 카드" projects={shown} />
            : view === "detail" && tab !== "trash" ? <ProjectDetails caption="프로젝트 상세" projects={shown} />
            : <ProjectTable caption="프로젝트 목록" projects={shown} trash={tab === "trash"} pageSize={20} />}
        </TabsContent>
      </Tabs>
    </main>
  );
}
