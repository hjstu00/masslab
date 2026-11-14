"use client";
import { Box, Download } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { PlanThumb } from "@/components/plan-thumb";
import { MixDonut } from "@/components/result-charts";
import { Button } from "@/components/ui/button";
import { Banner } from "@/components/ui/status";
import { createPlanning, evaluateNow, getProject } from "@/lib/data";
import { ringArea } from "@/lib/geo";
import { lawChecks } from "@/lib/law";
import { downloadDxf, downloadSunUnits } from "@/lib/report";
import { KINDS, shapeName, type Project, type Result } from "@/lib/types";
import { useData } from "@/lib/use-store";

const n = (v: number, d = 2) => v.toLocaleString("ko-KR", { maximumFractionDigits: d });

// 동별 층수 조절: 층수를 고치면 연면적·용적률·세대수를 바로 미리 보여 주고, 잠시 뒤 엔진 evaluate()로 법규 위반·일조까지
// 바로 계산해 보여 준다(M2-32, 저장 안 함). '다시 평가'는 대지·조건을 복사한 PLANNING 프로젝트로 저장한다. 원래 결과는 그대로 둔다.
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
  const layout = () => r.buildings.map((b, i) => ({ coords: b.coords, floors: fl[i], ...(units && { units }), ...(b.shape && { shape: b.shape }) }));
  // 바로 계산: 층수를 바꾸고 0.7초 동안 더 바꾸지 않으면 계산한다. 앞 요청은 취소한다
  const key = fl.join(",");
  const [live, setLive] = useState<{ key: string; res?: Awaited<ReturnType<typeof evaluateNow>>; error?: string }>();
  useEffect(() => {
    if (!ok || !changed) return;
    const ac = new AbortController();
    const t = setTimeout(() => {
      evaluateNow(p, layout(), ac.signal).then((res) => setLive({ key, res }), (e) => ac.signal.aborted || setLive({ key, error: (e as Error).message }));
    }, 700);
    return () => { clearTimeout(t); ac.abort(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, ok, changed]);
  const now = live?.key === key ? live : undefined;
  async function evaluate() {
    setBusy(true);
    setMsg(undefined);
    try {
      router.push(`/projects/${await createPlanning(p, layout(), `${r.idx}안 층수 조절`)}`);
    } catch (e) {
      setMsg((e as Error).message);
      setBusy(false);
    }
  }
  return (
    <details className="rounded-lg border border-border bg-surface px-4 py-2">
      <summary className="cursor-pointer text-sm font-semibold">동별 층수 조절</summary>
      <div className="space-y-3 py-3 text-sm">
        <p className="text-xs text-muted">동 번호는 배치도의 숫자와 같습니다. 층수를 바꾸면 법규 위반·일조를 바로 계산해 보여 줍니다(저장 안 함). 남기려면 &lsquo;이 층수로 다시 평가&rsquo;로 새 검토 프로젝트를 만듭니다. 이 결과는 그대로 둡니다.</p>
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
        {ok && changed && (
          <section aria-label="바로 계산" aria-live="polite" aria-busy={!now} className="space-y-1 rounded-md border border-border p-2 text-xs">
            {!now ? <p className="text-muted">법규·일조 계산 중…</p>
              : now.error ? <p className="text-danger">{now.error}</p>
              : now.res && (
                <>
                  <p className="tabular-nums">
                    바로 계산: 용적률 {n(now.res.far)}% · {n(now.res.households, 0)}세대
                    {now.res.metrics.sun_avg_h !== undefined && ` · 평균 일조 ${n(now.res.metrics.sun_avg_h, 1)}시간 · 2시간 미만 ${n(now.res.metrics.sun_lt2_pct ?? 0, 1)}%`}
                    {now.res.metrics.view_avg !== undefined && ` · 조망 ${n(now.res.metrics.view_avg, 1)}점`}
                    {m?.sun_avg_h !== undefined && ` (원래 일조 ${n(m.sun_avg_h, 1)}시간)`}
                  </p>
                  {now.res.metrics.checks?.length ? <ul className="list-disc space-y-0.5 pl-4 text-warning">{now.res.metrics.checks.map((c) => <li key={c}>{c}</li>)}</ul>
                    : <p>정북일조·채광사선·인동거리·용적률·건폐율·최고층수 기준 위반 없음</p>}
                </>
              )}
          </section>
        )}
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
    ["건물종류·동타입", `${KINDS[r.building_type] ?? "아파트"}${r.shape ? ` · ${shapeName(r)}` : ""}`],
    ["평균 일조시간(동지)", m?.sun_avg_h !== undefined ? `${n(m.sun_avg_h, 1)}시간` : dash],
    ["일조 2시간 미만 세대", m?.sun_lt2_pct !== undefined ? `${n(m.sun_lt2_pct, 1)}%` : dash],
    ["평균 조망 점수", m?.view_avg !== undefined ? `${n(m.view_avg, 1)}점 / 100` : dash],
    ["동 방향", r.angle === 0 ? "정남향" : `정남에서 ${Math.abs(r.angle)}° ${r.angle > 0 ? "동" : "서"}쪽`],
    ...(m?.strategy ? [["배치 전략", `${m.strategy.firm} · ${m.strategy.name}`]] as [string, string][] : []),
    ...(m?.view_target_pct !== undefined ? [["조망 세대 비율", `${n(m.view_target_pct, 1)}%`]] as [string, string][] : []),
    ...(m?.terrain ? [["지반고(대지·인접)", `${n(m.terrain.site)}m · ${n(m.terrain.adj)}m`],
      ["일조 높이 기준면", `정북 ${n(m.terrain.ref_north)}m · 채광 ${n(m.terrain.ref_light)}m`]] as [string, string][] : []),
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
          {m?.strategy && (
            <section aria-labelledby="strategy" className="mt-6 space-y-2">
              <h2 id="strategy" className="text-sm font-semibold">배치 전략: {m.strategy.firm} · {m.strategy.name}</h2>
              <p className="text-xs text-muted">
                사례에서 뽑은 규칙으로 MASSLAB 이 만든 배치이며 해당 사무소의 설계가 아닙니다. 정북일조·채광사선·인동간격·용도지역 기준은 기본 계산과 같이 지켰습니다.
                {m.view_target_pct !== undefined && " 조망 세대 비율은 세대 창 벽이 조망 대상 변 바깥을 보고, 그 방향 직선이 더 높은 동에 막히지 않은 세대의 비율입니다(조망 대상까지 거리는 보지 않음)."}
              </p>
              {!!m.strategy_notes?.length && <ul className="list-disc space-y-1 pl-5 text-xs text-warning">{m.strategy_notes.map((t) => <li key={t}>{t}</li>)}</ul>}
            </section>
          )}
          {m?.terrain && (
            <section aria-labelledby="terrain" className="mt-6 space-y-2">
              <h2 id="terrain" className="text-sm font-semibold">경사대지</h2>
              <p className="text-xs text-muted">
                동마다 둘레 지표면의 가중평균을 지반고로 보고, 정북일조·채광 높이는 위 기준면에서 쟀습니다(건축법 시행령 제119조). 동별 지반고: {r.buildings.map((b, i) => `${i + 1}동 ${n(b.ground ?? 0, 1)}m`).join(" · ")}.
                일조 분석은 동 바닥을 지반고에 맞춰 올리고 내렸고, 주변 건물은 대지 지표면에 선 것으로 봤습니다. 지반고는 입력한 꼭짓점 값의 보간입니다.
              </p>
              {!!m.terrain_notes?.length && <ul className="list-disc space-y-1 pl-5 text-xs text-warning">{m.terrain_notes.map((t) => <li key={t}>{t}</li>)}</ul>}
            </section>
          )}
          {m?.checks && (
            <section aria-labelledby="checks" className="mt-6 space-y-2">
              <h2 id="checks" className="text-sm font-semibold">검토 결과 ({m.units_given ? "층수를 고친 배치안" : "불러온 배치안"})</h2>
              {m.checks.length ? <ul className="list-disc space-y-1 pl-5 text-sm text-warning">{m.checks.map((c) => <li key={c}>{c}</li>)}</ul>
                : <p className="text-sm">대지안의 공지·정북일조·채광사선·인동거리·건폐율·용적률·최고층수 기준 위반이 없습니다.</p>}
              <p className="text-xs text-muted">동마다 긴 변을 장축으로 보고 판정했습니다.{m.units_given ? " 세대수는 원래 안의 층당 세대수 × 층수입니다." : " 세대수는 동 바닥면적을 평균 세대면적(공용 포함)으로 나눈 근사값입니다."}</p>
            </section>
          )}
          <section aria-labelledby="law" className="mt-6 space-y-2">
            <h2 id="law" className="text-sm font-semibold">법규 검토 ({p.site.address.split(" ").slice(0, 2).join(" ")} · {p.site.zone} · {n(r.households, 0)}세대)</h2>
            <ul className="space-y-2" data-log-show="law"
                data-log-text={`${r.idx}안 확인필요: ${lawChecks(p, r).filter((c) => c.status === "warn").map((c) => c.title).join(", ") || "없음"}`}>
              {lawChecks(p, r).map((c) => (
                <li key={c.title} className="rounded-md border border-border p-2.5 text-sm">
                  <p><span className={`mr-2 rounded px-1.5 py-0.5 text-xs font-semibold ${c.status === "warn" ? "bg-warning/15 text-warning" : c.status === "ok" ? "bg-success/15 text-success" : "bg-surface text-muted"}`}>
                    {c.status === "warn" ? "확인필요" : c.status === "ok" ? "충족" : "안내"}</span>{c.title}</p>
                  <p className="mt-1">{c.text}</p>
                  <p className="mt-0.5 text-xs text-muted">근거: {c.basis}</p>
                </li>
              ))}
            </ul>
            <p className="text-xs text-muted">정북일조·채광사선·인동거리·주차대수는 배치 계산에 이미 넣었습니다. 위 항목은 세대수·층수·위치로 따지는 법규로, 사업계획승인 전에 조례·고시를 다시 확인하세요.</p>
          </section>
          {m && (
            <section aria-labelledby="mix" className="mt-6 space-y-3">
              <h2 id="mix" className="text-sm font-semibold">세대비율</h2>
              <MixDonut mix={m.mix} />
            </section>
          )}
          <p className="mt-3 text-xs text-muted">
            연면적은 동 바닥면적 × 층수로 계산한 근사값이고, 지하·필로티를 계산하지 않아 실용적률은 용적률과 같습니다.
            주차대수는 {m?.parking_rule ?? "규정 제27조 가목(특별시)"} 기준의 법정 최소, 공사비는 ㎡당 {m?.cost_per_m2 ?? 260}만원(상세설정의 단가)으로 계산했습니다.
            일조는 동지 진태양시 08~16시 합계와 09~15시 연속 2시간 기준이며, 대지 밖 건물은 반영하고 지형은 {m?.terrain ? "입력한 지반고로 반영했습니다. " : "반영하지 않았습니다(평지). "}
            조망 점수는 창 앞 ±60° 13방향 중 100m 안에서 더 높은 건물에 가리지 않은 방향의 비율입니다. 실사용대지면적은 4m 미만 도로의 건축선 후퇴분을 뺀 면적입니다.
          </p>
        </section>
      </div>
    </main>
  );
}
