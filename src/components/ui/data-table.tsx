"use client";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useEffect, useMemo, useState } from "react";

export type Column<R> = { key: keyof R & string; label: string; sortable?: boolean; align?: "right"; render?: (r: R) => React.ReactNode };

// pageSize 를 주면 정렬한 뒤 그 수만큼 나눠 보여 주고 아래에 쪽 이동을 단다(정렬은 전체 행 기준).
export function DataTable<R extends { id: string }>({ columns, rows, empty, caption, onRowClick, pageSize }: {
  columns: Column<R>[];
  rows: R[];
  empty: React.ReactNode;
  caption: string;
  onRowClick?: (r: R) => void;
  pageSize?: number;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const [page, setPage] = useState(0);
  const ids = rows.map((r) => r.id).join(",");
  useEffect(() => setPage(0), [ids]); // 보이는 행 목록(탭·검색)이 바뀌면 첫 쪽으로. 즐겨찾기 같은 값 변경으로는 안 돌아간다
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const x = a[sort.key as keyof R], y = b[sort.key as keyof R];
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, sort]);
  const pages = pageSize ? Math.max(1, Math.ceil(sorted.length / pageSize)) : 1;
  const cur = Math.min(page, pages - 1);
  const shown = pageSize ? sorted.slice(cur * pageSize, (cur + 1) * pageSize) : sorted;
  const pageBtn = "h-8 min-w-8 rounded px-2 text-sm hover:bg-surface focus-visible:outline-2 focus-visible:outline-accent disabled:text-disabled";

  return (
    <>
    <table className="w-full border-collapse text-sm">
      <caption className="sr-only">{caption}</caption>
      <thead>
        <tr className="border-b border-border">
          {columns.map((c) => {
            const dir = sort?.key === c.key ? sort.dir : 0;
            const Icon = dir === 1 ? ArrowUp : dir === -1 ? ArrowDown : ArrowUpDown;
            return (
              <th key={c.key} scope="col" aria-sort={dir === 1 ? "ascending" : dir === -1 ? "descending" : undefined}
                  className={`h-11 px-3 text-xs font-medium text-muted ${c.align === "right" ? "text-right" : "text-left"}`}>
                {c.sortable ? (
                  <button type="button" className="inline-flex items-center gap-1 hover:text-fg focus-visible:outline-2 focus-visible:outline-accent"
                          onClick={() => setSort(dir === 1 ? { key: c.key, dir: -1 } : dir === -1 ? null : { key: c.key, dir: 1 })}>
                    {c.label}<Icon className="size-3" aria-hidden />
                  </button>
                ) : c.label}
              </th>
            );
          })}
        </tr>
      </thead>
      <tbody>
        {sorted.length === 0 ? (
          <tr><td colSpan={columns.length} className="py-12 text-center text-muted">{empty}</td></tr>
        ) : shown.map((r) => (
          <tr key={r.id} onClick={onRowClick && (() => onRowClick(r))}
              className={`h-12 border-b border-border ${onRowClick ? "cursor-pointer hover:bg-bg-alt" : ""}`}>
            {columns.map((c) => (
              <td key={c.key} className={`px-3 text-fg ${c.align === "right" ? "text-right tabular-nums" : ""}`}>
                {c.render ? c.render(r) : String(r[c.key] ?? "")}
              </td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
    {pages > 1 && (
      <nav aria-label="쪽 이동" className="flex items-center justify-center gap-1 border-t border-border py-2">
        <button type="button" className={pageBtn} disabled={cur === 0} onClick={() => setPage(cur - 1)} aria-label="이전 쪽">‹</button>
        {Array.from({ length: pages }, (_, i) => (
          <button key={i} type="button" onClick={() => setPage(i)} aria-current={i === cur ? "page" : undefined}
                  className={`${pageBtn} ${i === cur ? "bg-accent text-on-accent hover:bg-accent" : "text-muted"}`}>{i + 1}</button>
        ))}
        <button type="button" className={pageBtn} disabled={cur === pages - 1} onClick={() => setPage(cur + 1)} aria-label="다음 쪽">›</button>
      </nav>
    )}
    </>
  );
}
