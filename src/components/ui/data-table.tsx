"use client";
import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import { useMemo, useState } from "react";

export type Column<R> = { key: keyof R & string; label: string; sortable?: boolean; align?: "right"; render?: (r: R) => React.ReactNode };

export function DataTable<R extends { id: string }>({ columns, rows, empty, caption, onRowClick }: {
  columns: Column<R>[];
  rows: R[];
  empty: React.ReactNode;
  caption: string;
  onRowClick?: (r: R) => void;
}) {
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 } | null>(null);
  const sorted = useMemo(() => {
    if (!sort) return rows;
    return [...rows].sort((a, b) => {
      const x = a[sort.key as keyof R], y = b[sort.key as keyof R];
      return (x < y ? -1 : x > y ? 1 : 0) * sort.dir;
    });
  }, [rows, sort]);

  return (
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
        ) : sorted.map((r) => (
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
  );
}
