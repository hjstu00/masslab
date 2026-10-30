"use client";
import { useRouter } from "next/navigation";
import type { Project } from "@/lib/types";
import { NewProjectButton } from "./app-header";
import { DataTable, type Column } from "./ui/data-table";
import { StatusChip, TypeBadge } from "./ui/status";

type Row = { id: string; no: number; type: Project["type"]; status: Project["status"]; name: string; area: number; far: number; created: string };

const COLS: Column<Row>[] = [
  { key: "no", label: "번호", sortable: true },
  { key: "type", label: "방식", render: (r) => <TypeBadge type={r.type} /> },
  { key: "status", label: "상태", render: (r) => <StatusChip status={r.status} /> },
  { key: "name", label: "프로젝트명", sortable: true, render: (r) => <span className="line-clamp-1 max-w-[28ch] break-all">{r.name}</span> },
  { key: "area", label: "대지면적(㎡)", sortable: true, align: "right", render: (r) => (r.area ? r.area.toLocaleString("ko-KR", { maximumFractionDigits: 1 }) : "-") },
  { key: "far", label: "최고 용적률", sortable: true, align: "right", render: (r) => (r.far ? `${r.far.toFixed(2)}%` : "-") },
  { key: "created", label: "만든 날", sortable: true, render: (r) => new Date(r.created).toLocaleDateString("ko-KR") },
];

export function ProjectTable({ projects, caption }: { projects: Project[]; caption: string }) {
  const router = useRouter();
  const rows: Row[] = projects.map((p) => ({
    id: p.id, no: p.no, type: p.type, status: p.status, name: p.name,
    area: p.site?.areaM2 ?? 0, far: Math.max(0, ...p.results.map((r) => r.far)), created: p.createdAt,
  }));
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-bg">
      <DataTable caption={caption} columns={COLS} rows={rows}
        onRowClick={(r) => router.push(r.status === "draft" ? `/projects/${r.id}/setup` : `/projects/${r.id}`)}
        empty={<div className="space-y-3"><p>아직 만든 프로젝트가 없어요.</p><NewProjectButton label="첫 프로젝트 만들기" /></div>} />
    </div>
  );
}
