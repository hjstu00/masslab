"use client";
import { RotateCcw, Star } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { updateProject } from "@/lib/data";
import type { Project } from "@/lib/types";
import { NewProjectButton } from "./app-header";
import { PlanThumb } from "./plan-thumb";
import { DataTable, type Column } from "./ui/data-table";
import { StatusChip, TypeBadge } from "./ui/status";

type Row = { id: string; favorite: boolean; trash: boolean; no: number; type: Project["type"]; status: Project["status"]; name: string; area: number; far: number; created: string };

// 줄 클릭(이동)과 겹치지 않게 버튼 클릭은 줄로 올리지 않는다.
const act = (f: () => void) => (e: React.MouseEvent) => { e.stopPropagation(); f(); };

const COLS: Column<Row>[] = [
  { key: "favorite", label: "즐겨찾기", sortable: true, render: (r) => (
    <button type="button" aria-pressed={r.favorite} aria-label={`${r.no}번 즐겨찾기`} onClick={act(() => updateProject(r.id, { favorite: !r.favorite }))}
            className="grid size-8 place-items-center rounded hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent">
      <Star className={`size-4 ${r.favorite ? "fill-warning text-warning" : "text-muted"}`} aria-hidden />
    </button>
  ) },
  { key: "no", label: "번호", sortable: true },
  { key: "type", label: "방식", render: (r) => <TypeBadge type={r.type} /> },
  { key: "status", label: "상태", render: (r) => <StatusChip status={r.status} /> },
  { key: "name", label: "프로젝트명", sortable: true, render: (r) => <span className="line-clamp-1 max-w-[28ch] break-all">{r.name}</span> },
  { key: "area", label: "대지면적(㎡)", sortable: true, align: "right", render: (r) => (r.area ? r.area.toLocaleString("ko-KR", { maximumFractionDigits: 1 }) : "-") },
  { key: "far", label: "최고 용적률", sortable: true, align: "right", render: (r) => (r.far ? `${r.far.toFixed(2)}%` : "-") },
  { key: "created", label: "만든 날", sortable: true, render: (r) => new Date(r.created).toLocaleDateString("ko-KR") },
];
const TRASH_COLS: Column<Row>[] = [...COLS.slice(1), { key: "trash", label: "복원", render: (r) => (
  <button type="button" aria-label={`${r.no}번 복원`} onClick={act(() => updateProject(r.id, { deleted_at: null }))}
          className="inline-flex items-center gap-1 rounded px-2 py-1 text-sm text-accent hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent">
    <RotateCcw className="size-4" aria-hidden />복원
  </button>
) }];

export function ProjectTable({ projects, caption, trash, pageSize }: { projects: Project[]; caption: string; trash?: boolean; pageSize?: number }) {
  const router = useRouter();
  const rows: Row[] = projects.map((p) => ({
    id: p.id, favorite: p.favorite, trash: !!p.deletedAt, no: p.no, type: p.type, status: p.status, name: p.name,
    area: p.site?.areaM2 ?? 0, far: Math.max(0, ...p.results.map((r) => r.far)), created: p.createdAt,
  }));
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-bg">
      <DataTable caption={caption} columns={trash ? TRASH_COLS : COLS} rows={rows} pageSize={pageSize}
        onRowClick={(r) => router.push(r.status === "draft" ? `/projects/${r.id}/setup` : `/projects/${r.id}`)}
        empty={trash ? <p>휴지통이 비어 있습니다.</p> : <div className="space-y-3"><p>아직 만든 프로젝트가 없어요.</p><NewProjectButton label="첫 프로젝트 만들기" /></div>} />
    </div>
  );
}

const bestResult = (p: Project) => p.results.reduce<Project["results"][number] | undefined>((a, r) => (!a || r.far > a.far ? r : a), undefined);
const href = (p: Project) => (p.status === "draft" ? `/projects/${p.id}/setup` : `/projects/${p.id}`);
const Empty = () => <div className="space-y-3 rounded-lg border border-border bg-bg p-10 text-center text-sm"><p>아직 만든 프로젝트가 없어요.</p><NewProjectButton label="첫 프로젝트 만들기" /></div>;

// 상세 보기: 한 줄에 작은 배치 그림 + 번호·방식·상태·날짜 / 이름 / 주소·용도지역·면적·발주처 / 최고 용적률 안의 규모 / 메모
export function ProjectDetails({ projects, caption }: { projects: Project[]; caption: string }) {
  if (!projects.length) return <Empty />;
  return (
    <ul aria-label={caption} className="divide-y divide-border rounded-lg border border-border bg-bg">
      {projects.map((p) => {
        const best = bestResult(p);
        const place = [p.site?.address, p.site?.zone, p.site && `${p.site.areaM2.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}㎡`, p.info?.client && `발주처 ${p.info.client}`].filter(Boolean).join(" · ");
        return (
          <li key={p.id}>
            <Link href={href(p)} className="flex gap-4 p-3 hover:bg-surface focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent">
              <div className="aspect-[4/3] w-28 shrink-0 rounded bg-sunken p-1">
                {p.site ? <PlanThumb site={p.site.local} buildings={best?.buildings ?? []} label={`${p.name} 배치 그림`} />
                  : <div className="grid size-full place-items-center text-xs text-muted">대지 없음</div>}
              </div>
              <div className="min-w-0 space-y-1 text-sm">
                <div className="flex flex-wrap items-center gap-2 text-xs"><span className="text-muted">#{p.no}</span><TypeBadge type={p.type} /><StatusChip status={p.status} />
                  {p.favorite && <Star className="size-3.5 fill-warning text-warning" aria-label="즐겨찾기" />}
                  <span className="text-muted">{new Date(p.createdAt).toLocaleDateString("ko-KR")}</span></div>
                <p className="line-clamp-1 break-all font-semibold">{p.name}</p>
                {place && <p className="line-clamp-1 text-xs text-muted">{place}</p>}
                <p className="text-xs tabular-nums">{best
                  ? `최고 용적률 ${best.far.toFixed(2)}% · ${best.households.toLocaleString("ko-KR")}세대 · ${best.building_count}개 동 · 최고 ${best.floors}층 · 배치안 ${p.results.length}개`
                  : "배치안 없음"}</p>
                {p.memo && <p className="line-clamp-1 text-xs text-muted">메모: {p.memo}</p>}
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// 카드 보기: 대지와 최고 용적률 안의 배치 그림, 번호·방식·상태·이름·대지면적·최고 용적률·만든 날
export function ProjectCards({ projects, caption }: { projects: Project[]; caption: string }) {
  if (!projects.length) return <Empty />;
  return (
    <ul aria-label={caption} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
      {projects.map((p) => {
        const best = bestResult(p);
        return (
          <li key={p.id}>
            <Link href={href(p)}
                  className="block h-full rounded-lg border border-border bg-surface hover:border-accent focus-visible:outline-2 focus-visible:outline-accent">
              <div className="aspect-[4/3] rounded-t-lg bg-sunken p-2">
                {p.site ? <PlanThumb site={p.site.local} buildings={best?.buildings ?? []} label={`${p.name} 배치 그림`} />
                  : <div className="grid size-full place-items-center text-xs text-muted">대지 없음</div>}
              </div>
              <div className="space-y-1.5 p-3 text-sm">
                <div className="flex items-center gap-2 text-xs"><span className="text-muted">#{p.no}</span><TypeBadge type={p.type} /><StatusChip status={p.status} />
                  {p.favorite && <Star className="size-3.5 fill-warning text-warning" aria-label="즐겨찾기" />}</div>
                <p className="line-clamp-2 break-all font-semibold">{p.name}</p>
                <p className="text-xs text-muted tabular-nums">
                  {p.site ? `${p.site.areaM2.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}㎡` : "-"} · 최고 용적률 {best ? `${best.far.toFixed(2)}%` : "-"} · {new Date(p.createdAt).toLocaleDateString("ko-KR")}
                </p>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
