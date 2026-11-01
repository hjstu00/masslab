"use client";
import { useState } from "react";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import type { Result } from "@/lib/types";

const n = (v: number, d = 0) => v.toLocaleString("ko-KR", { maximumFractionDigits: d });

// 결과 그래프: 지표 하나를 골라 배치안끼리 막대로 비교한다. 값은 막대 옆 글자로도 보인다.
const METRICS: { key: string; label: string; get: (r: Result) => number | undefined; fmt: (v: number) => string }[] = [
  { key: "far", label: "용적률", get: (r) => r.far, fmt: (v) => `${n(v, 2)}%` },
  { key: "bcr", label: "건폐율", get: (r) => r.bcr, fmt: (v) => `${n(v, 2)}%` },
  { key: "hh", label: "세대수", get: (r) => r.households, fmt: (v) => `${n(v)}세대` },
  { key: "bld", label: "동수", get: (r) => r.building_count, fmt: (v) => `${n(v)}동` },
  { key: "fl", label: "최고층수", get: (r) => r.floors, fmt: (v) => `${n(v)}층` },
  { key: "park", label: "주차대수", get: (r) => r.metrics?.parking, fmt: (v) => `${n(v)}대` },
  { key: "sun", label: "평균 일조시간", get: (r) => r.metrics?.sun_avg_h, fmt: (v) => `${n(v, 1)}시간` },
  { key: "sun2", label: "일조 2시간 미만", get: (r) => r.metrics?.sun_lt2_pct, fmt: (v) => `${n(v, 1)}%` },
  { key: "view", label: "조망 점수", get: (r) => r.metrics?.view_avg, fmt: (v) => `${n(v, 1)}점` },
  { key: "cost", label: "추정공사비", get: (r) => r.metrics?.cost_kkrw, fmt: (v) => `${n(v / 100_000, 1)}억원` },
];

export function ResultGraph({ results }: { results: Result[] }) {
  const [key, setKey] = useState("far");
  const m = METRICS.find((x) => x.key === key)!;
  const max = Math.max(...results.map((r) => m.get(r) ?? 0), 1);
  return (
    <section aria-labelledby="graph" className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <h2 id="graph" className="text-sm font-semibold">결과 그래프</h2>
      <Tabs value={key} onValueChange={setKey}>
        <div className="overflow-x-auto"><TabsList label="비교 지표" variant="segmented" items={METRICS.map((x) => ({ value: x.key, label: x.label }))} /></div>
      <TabsContent value={key}>
      <ul className="space-y-1.5" aria-label={`${m.label} 비교`}>
        {results.map((r) => {
          const v = m.get(r);
          return (
            <li key={r.idx} className="grid grid-cols-[3rem_1fr_7rem] items-center gap-3 text-sm">
              <span className="text-muted">{r.idx}안</span>
              <span className="h-3 rounded-sm bg-sunken"><span className="block h-full rounded-sm bg-accent" style={{ width: `${((v ?? 0) / max) * 100}%` }} /></span>
              <span className="text-right tabular-nums">{v === undefined ? "-" : m.fmt(v)}</span>
            </li>
          );
        })}
      </ul>
      </TabsContent>
      </Tabs>
    </section>
  );
}

const COLORS = ["var(--ml-accent)", "var(--ml-success)", "var(--ml-warning)", "var(--ml-danger)", "var(--ml-accent-strong)", "var(--ml-text-muted)"];

// 세대비율 도넛. 범례에 세대수와 %를 함께 적는다.
export function MixDonut({ mix }: { mix: { area: number; count: number }[] }) {
  const total = mix.reduce((a, m) => a + m.count, 0) || 1;
  const R = 15.9155; // 둘레 100
  let off = 0;
  return (
    <figure className="flex items-center gap-5">
      <svg viewBox="0 0 42 42" className="size-32 shrink-0 -rotate-90" aria-hidden>
        <circle cx="21" cy="21" r={R} fill="none" stroke="var(--ml-surface-sunken)" strokeWidth="6" />
        {mix.map((m, i) => {
          const p = (m.count / total) * 100;
          const el = <circle key={m.area} cx="21" cy="21" r={R} fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth="6"
                             strokeDasharray={`${p} ${100 - p}`} strokeDashoffset={-off} />;
          off += p;
          return el;
        })}
      </svg>
      <figcaption>
        <ul className="space-y-1 text-sm">
          {mix.map((m, i) => (
            <li key={m.area} className="flex items-center gap-2">
              <span className="size-3 rounded-sm" style={{ background: COLORS[i % COLORS.length] }} aria-hidden />
              {m.area}㎡ · {n(m.count)}세대 ({n((m.count / total) * 100, 1)}%)
            </li>
          ))}
        </ul>
      </figcaption>
    </figure>
  );
}
