"use client";
import { Box, Download } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useState } from "react";
import { PlanThumb } from "@/components/plan-thumb";
import { MixDonut } from "@/components/result-charts";
import { Button } from "@/components/ui/button";
import { Banner } from "@/components/ui/status";
import { createPlanning, getProject } from "@/lib/data";
import { ringArea } from "@/lib/geo";
import { downloadDxf, downloadSunUnits } from "@/lib/report";
import { KINDS, SHAPE_NAMES, type Project, type Result } from "@/lib/types";
import { useData } from "@/lib/use-store";

const n = (v: number, d = 2) => v.toLocaleString("ko-KR", { maximumFractionDigits: d });

// 동별 층수 조절: 층수를 고치면 연면적·용적률·세대수를 바로 미리 보여 주고, '다시 평가'는 대지·조건을 복사한
// PLANNING 프로젝트에서 엔진 evaluate()로 일조·법규 위반까지 계산한다. 원래 결과는 그대로 둔다.
function FloorEditor({ p, r }: { p: Project; r: Result }) {
  const router = useRouter();
  const [fl, setFl] = useState(() => r.buildings.map((b) => b.floors));
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string>();
  const m = r.metrics;
  // CAD 배치안(세대수 근사)은 층당 세대수를 넘기지 않아 엔진이 다시 근사한다
  const units = m && (!m.layout_import || m.units_given) ? m.units_per_floor : undefined;
  const ok = fl.every((f) => Number.isInteger(f) && f >= 1 && f <= 80);
  const changed = fl.some((f, i) => f !== r.buildings[i].floors);
  const gfa = r.buildings.reduce((a, b, i) => a + ringArea(b.coords) * (fl[i] || 0), 0);
  const net = m?.net_site_area_m2 ?? p.site!.areaM2;
  async function evaluate() {
    setBusy(true);
    setMsg(undefined);
    try {
      const layout = r.buildings.map((b, i) => ({ coords: b.coords, floors: fl[i], ...(units && { units }), ...(b.shape && { shape: b.shape }) }));
      router.push(`/projects/${await createPlanning(p, layout, `${r.idx}안 층수 조절`)}`);
    } catch (e) {
      setMsg((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <details className="rounded-lg border border-border bg-surface px-4 py-2">
      <summary className="cursor-pointer text-sm font-semibold">동별 층수 조절</summary>
      <div className="space-y-3 py-3 text-sm">
        <p className="text-xs text-muted">동 번호는 배치도의 숫자와 같습니다. 바꾼 층수로 일조·법규 위반을 다시 계산한 새 검토 프로젝트를 만들고, 이 결과는 그대로 둡니다.</p>
        <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
          {fl.map((f, i) => (
            <label key={i} className="space-y-1">
              <span className="text-xs text-muted">{i + 1}동 층수</span>
              <input type="number" min={1} max={80} step={1} value={Number.isNaN(f) ? "" : f} onChange={(e) => setFl((x) => x.map((v, j) => (j === i ? e.target.valueAsNumber : v)))}
                     aria-invalid={!(Number.isInteger(f) && f >= 1 && f <= 80)}
                     className="h-9 w-full rounded-md border border-border-input bg-sunken px-2 tabular-nums focus:border-accent focus:outline-2 focus:outline-accent/40 aria-[invalid=true]:border-danger" />
            </label>
          ))}
        </div>
        <p aria-live="polite" className="text-xs tabular-nums">
          {ok ? `미리 계산: 용적률 ${n(gfa / net * 100)}% (한도 ${p.settings!.far}%) · 연면적 ${n(gfa, 0)}㎡${units ? ` · ${n(units * fl.reduce((a, f) => a + f, 0), 0)}세대` : ""} · 최고 ${Math.max(...fl)}층`
            : "층수는 1~80 사이 정수로 넣으세요."}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button disabled={!ok || !changed || busy} onClick={evaluate}>{busy ? "만드는 중…" : "이 층수로 다시 평가"}</Button>
          <Button variant="secondary" disabled={!changed || busy} onClick={() => setFl(r.buildings.map((b) => b.floors))}>되돌리기</Button>
        </div>
        {msg && <p role="alert" className="text-xs text-danger">{msg}</p>}
      </div>
    </details>
  );
}

export default function ResultDetailPage() {
  const { id, idx } = useParams<{ id: string; idx: string }>();
  const p = useData(() => getProject(id), [id]);
  if (p === undefined) return <main className="mx-auto h-96 max-w-[var(--ml-content-max)] animate-pulse px-4 py-10" aria-busy="true" />;
  const r = p?.results.find((x) => x.idx === Number(idx));
  if (!p || !r || !p.site || !p.settings) return <main className="mx-auto max-w-[var(--ml-content-max)] px-4 py-10"><Banner kind="warning" title="결과를 찾을 수 없습니다" /></main>;

  const m = r.metrics; // M1 결과에는 없다
  const dash = "-";
  const rows: [string, string][] = [
    ["대지면적", `${n(m?.site_area_m2 ?? p.site.areaM2)}㎡`], ["실사용대지면적", m ? `${n(m.net_site_area_m2)}㎡` : dash],
    ["용적률", `${n(r.far)}%`], ["건폐율", `${n(r.bcr)}%`],
    ["용적률산정용연면적", `${n(r.gfa_m2)}㎡`], ["건축면적", `${n(r.footprint_m2)}㎡`],
    ["총 주차대수", m ? `${n(m.parking, 0)}대` : dash], ["실용적률", `${n(r.far)}%`],
    ["건물수", `${r.building_count}동`], ["추정공사비", m ? `${n(m.cost_kkrw, 0)}천원` : dash],
    ["최고층수", `${r.floors}층`], ["최저층수", `${m?.min_floors ?? r.floors}층`],
    ["평균층수", `${m?.avg_floors ?? r.floors}층`], ["기준층고", m ? `${n(m.floor_height)}m` : p.settings.floorHeight + "m"],
    ["최고높이", `${n(r.height)}m`], ["총 세대수", `${n(r.households, 0)}${r.building_type === "officetel" ? "호" : "세대"}`],
    ["건물종류·동타입", `${KINDS[r.building_type] ?? "아파트"}${r.shape ? ` · ${SHAPE_NAMES[r.shape]}` : ""}`],
    ["평균 일조시간(동지)", m?.sun_avg_h !== undefined ? `${n(m.sun_avg_h, 1)}시간` : dash],
    ["일조 2시간 미만 세대", m?.sun_lt2_pct !== undefined ? `${n(m.sun_lt2_pct, 1)}%` : dash],
    ["평균 조망 점수", m?.view_avg !== undefined ? `${n(m.view_avg, 1)}점 / 100` : dash],
    ["동 방향", r.angle === 0 ? "정남향" : `정남에서 ${Math.abs(r.angle)}° ${r.angle > 0 ? "동" : "서"}쪽`],
  ];

  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-6 px-4 py-10">
      <nav aria-label="경로" className="text-xs text-muted">
        <Link href="/projects" className="hover:text-fg">프로젝트</Link> › <Link href={`/projects/${id}`} className="hover:text-fg">결과</Link> › {r.idx}안
      </nav>
      <nav aria-label="배치안 이동" className="flex flex-wrap gap-2">
        {p.results.map((x) => (
          <Link key={x.idx} href={`/projects/${id}/results/${x.idx}`} aria-current={x.idx === r.idx ? "page" : undefined}
                className={`rounded-md px-3 py-1.5 text-sm ${x.idx === r.idx ? "bg-accent text-on-accent" : "bg-surface text-muted hover:text-fg"}`}>{x.idx}안</Link>
        ))}
      </nav>
      <div className="grid gap-6 lg:grid-cols-[minmax(0,480px)_1fr]">
        <section className="space-y-3">
          <div className="aspect-square rounded-lg border border-border bg-sunken p-4">
            <PlanThumb site={p.site.local} buildings={r.buildings} roads={p.site.roads} restricted={p.site.restricted} open={p.site.openSpaces} label={`${r.idx}안 배치도`} numbers />
          </div>
          <Button className="w-full" onClick={() => window.open(`/viewer/${id}?r=${r.idx}`, "_blank", "noopener")}>
            <Box className="size-4" aria-hidden />3D로 보기
          </Button>
          <div className="grid grid-cols-2 gap-2">
            <Button variant="secondary" onClick={() => downloadDxf(p, r)}><Download className="size-4" aria-hidden />배치도 DXF</Button>
            <Button variant="secondary" disabled={m?.sun_avg_h === undefined} onClick={() => downloadSunUnits(p, r)}>
              <Download className="size-4" aria-hidden />세대별 일조
            </Button>
          </div>
          <FloorEditor key={r.id} p={p} r={r} />
        </section>
        <section aria-labelledby="summary">
          <h1 id="summary" className="mb-3 text-lg font-semibold">{r.idx}안 건축 개요</h1>
          <dl className="grid grid-cols-1 overflow-hidden rounded-lg border border-border sm:grid-cols-2">
            {rows.map(([k, v]) => (
              <div key={k} className="grid grid-cols-[9rem_1fr] border-b border-border text-sm">
                <dt className="bg-surface px-3 py-2.5 text-muted">{k}</dt><dd className="px-3 py-2.5 tabular-nums">{v}</dd>
              </div>
            ))}
          </dl>
          {m?.checks && (
            <section aria-labelledby="checks" className="mt-6 space-y-2">
              <h2 id="checks" className="text-sm font-semibold">검토 결과 ({m.units_given ? "층수를 고친 배치안" : "불러온 배치안"})</h2>
              {m.checks.length ? <ul className="list-disc space-y-1 pl-5 text-sm text-warning">{m.checks.map((c) => <li key={c}>{c}</li>)}</ul>
                : <p className="text-sm">대지안의 공지·정북일조·채광사선·인동거리·건폐율·용적률·최고층수 기준 위반이 없습니다.</p>}
              <p className="text-xs text-muted">동마다 긴 변을 장축으로 보고 판정했습니다.{m.units_given ? " 세대수는 원래 안의 층당 세대수 × 층수입니다." : " 세대수는 동 바닥면적을 평균 세대면적(공용 포함)으로 나눈 근사값입니다."}</p>
            </section>
          )}
          {m && (
            <section aria-labelledby="mix" className="mt-6 space-y-3">
              <h2 id="mix" className="text-sm font-semibold">세대비율</h2>
              <MixDonut mix={m.mix} />
            </section>
          )}
          <p className="mt-3 text-xs text-muted">
            연면적은 동 바닥면적 × 층수로 계산한 근사값이고, 지하·필로티를 계산하지 않아 실용적률은 용적률과 같습니다.
            주차대수는 {m?.parking_rule ?? "규정 제27조 가목(특별시)"} 기준의 법정 최소, 공사비는 ㎡당 {m?.cost_per_m2 ?? 260}만원(상세설정의 단가)으로 계산했습니다.
            일조는 동지 진태양시 08~16시 합계와 09~15시 연속 2시간 기준이며, 대지 밖 건물은 반영하고 지형은 반영하지 않았습니다.
            조망 점수는 창 앞 ±60° 13방향 중 100m 안에서 더 높은 건물에 가리지 않은 방향의 비율입니다. 실사용대지면적은 4m 미만 도로의 건축선 후퇴분을 뺀 면적입니다.
          </p>
        </section>
      </div>
    </main>
  );
}
