"use client";
import { Box } from "lucide-react";
import { Fragment } from "react";

export type ResultSummary = {
  idx: number;
  buildingType: string;
  far: number;
  units: string;
  extra: [string, string][];
};

// 카드 본문은 링크, 체크박스와 3D 버튼은 별도로 초점을 받는다.
export function ResultCard({ r, href, thumb, checked, onCheck, on3D, disabledCheck }: {
  r: ResultSummary;
  href: string;
  thumb: React.ReactNode;
  checked: boolean;
  onCheck: (v: boolean) => void;
  on3D: () => void;
  disabledCheck?: boolean;
}) {
  return (
    <article className={`group relative overflow-hidden rounded-lg border bg-surface ${checked ? "border-accent" : "border-border hover:border-accent/60"}`}>
      <header className="flex h-11 items-center justify-between px-4">
        <a href={href} className="text-sm font-semibold text-fg after:absolute after:inset-0 focus-visible:outline-2 focus-visible:outline-accent">
          {r.idx}안
        </a>
        <input type="checkbox" checked={checked} disabled={disabledCheck && !checked} onChange={(e) => onCheck(e.target.checked)}
               aria-label={`${r.idx}안 비교에 추가`} className="relative z-10 size-4 accent-[var(--ml-accent)]" />
      </header>
      <div className="relative aspect-[4/3] bg-sunken">
        {thumb}
        <button type="button" onClick={on3D}
                className="absolute bottom-2 right-2 z-10 inline-flex h-8 items-center gap-1 rounded-md bg-accent px-2.5 text-xs font-semibold text-on-accent opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-2 focus-visible:outline-fg">
          <Box className="size-3.5" aria-hidden />3D
        </button>
      </div>
      <dl className="grid grid-cols-[1fr_auto] gap-x-2 gap-y-1 px-4 py-3 text-xs">
        <dt className="text-muted">건물종류</dt><dd className="text-right text-fg">{r.buildingType}</dd>
        <dt className="text-muted">달성용적률</dt><dd className="text-right font-semibold tabular-nums text-fg">{r.far.toFixed(2)}%</dd>
        <dt className="text-muted">세대·호수</dt><dd className="text-right tabular-nums text-fg">{r.units}</dd>
        {r.extra.map(([k, v]) => <Fragment key={k}><dt className="text-muted">{k}</dt><dd className="text-right tabular-nums text-fg">{v}</dd></Fragment>)}
      </dl>
    </article>
  );
}
