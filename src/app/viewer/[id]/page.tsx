"use client";
import { Building2 } from "lucide-react";
import dynamic from "next/dynamic";
import { useParams, useSearchParams } from "next/navigation";
import { Suspense, useState } from "react";
import { getProject } from "@/lib/data";
import { useData } from "@/lib/use-store";

const Viewer3D = dynamic(() => import("@/components/viewer-3d").then((m) => m.Viewer3D), { ssr: false });

function Viewer() {
  const { id } = useParams<{ id: string }>();
  const first = Number(useSearchParams().get("r")?.split(",")[0] ?? 1);
  const p = useData(() => getProject(id), [id]);
  const [sel, setSel] = useState(first);
  const r = p?.results.find((x) => x.idx === sel);

  return (
    <div className="grid h-dvh grid-rows-[var(--ml-header-h)_1fr] bg-bg">
      <header className="flex items-center gap-3 border-b border-border bg-surface px-4">
        <Building2 className="size-5 text-accent" aria-hidden />
        <h1 className="truncate text-sm font-semibold">{p?.name ?? "3D 보기"}</h1>
      </header>
      <div className="grid min-h-0 grid-cols-[var(--ml-viewer-sidebar-w)_1fr]">
        <fieldset className="overflow-y-auto border-r border-border bg-bg p-2">
          <legend className="sr-only">볼 배치안</legend>
          {p?.results.map((x) => (
            <label key={x.idx} className={`flex cursor-pointer items-center gap-2 rounded px-2 py-2 text-sm ${x.idx === sel ? "bg-surface text-fg" : "text-muted hover:text-fg"}`}>
              <input type="radio" name="r" checked={x.idx === sel} onChange={() => setSel(x.idx)} className="accent-[var(--ml-accent)]" />{x.idx}안
            </label>
          ))}
        </fieldset>
        <main className="relative min-h-0 min-w-0 overflow-hidden">
          {p === undefined ? <div className="size-full animate-pulse bg-sunken" aria-busy="true" />
            : !p?.site || !p.settings || !r ? <p className="p-6 text-sm text-muted">보여 줄 결과가 없습니다.</p>
            : <>
                <Viewer3D key={r.idx} site={p.site.local} buildings={r.buildings} floorHeight={p.settings.floorHeight}
                          label={`${r.idx}안 3D: ${r.building_count}동, ${r.floors}층, 최고 ${r.height}m`} />
                <dl className="absolute left-3 top-3 grid grid-cols-[auto_auto] gap-x-4 gap-y-1 rounded-md bg-surface/90 p-3 text-xs shadow-card">
                  <dt className="col-span-2 mb-1 text-sm font-semibold text-fg">{r.idx}안</dt>
                  <dt className="text-muted">용적률</dt><dd className="text-right tabular-nums">{r.far.toFixed(2)}%</dd>
                  <dt className="text-muted">세대수</dt><dd className="text-right tabular-nums">{r.households.toLocaleString("ko-KR")}세대</dd>
                  <dt className="text-muted">동·층</dt><dd className="text-right">{r.building_count}동 · {r.floors}층</dd>
                </dl>
                <p className="absolute bottom-3 left-3 text-xs text-muted">끌어서 회전 · 휠로 확대 · 오른쪽 끌기로 이동</p>
              </>}
        </main>
      </div>
    </div>
  );
}

export default function ViewerPage() {
  return <Suspense><Viewer /></Suspense>;
}
