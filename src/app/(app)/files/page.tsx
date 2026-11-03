"use client";
import { Download, Pencil, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { PlanThumb } from "@/components/plan-thumb";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Banner } from "@/components/ui/status";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";
import { deleteCadFiles, listCadFiles, listProjects, renameCadFile } from "@/lib/data";
import { fetchDesignKit, uploadDesignKit } from "@/lib/designkit";
import { ringArea } from "@/lib/geo";
import { downloadCadFile, downloadDxf, downloadReport, downloadSunUnits } from "@/lib/report";
import { CAD_KINDS, type CadFile, type CadKind, type Project } from "@/lib/types";
import { useData } from "@/lib/use-store";

// 결과 파일: 계산이 끝난 프로젝트마다 보고서·배치도·세대별 일조를 내려받는다(파일은 그때그때 브라우저에서 만든다).
function Row({ p }: { p: Project }) {
  const [idx, setIdx] = useState(p.results[0].idx);
  const r = p.results.find((x) => x.idx === idx)!;
  return (
    <li className="flex flex-wrap items-center gap-3 border-b border-border px-4 py-3">
      <Link href={`/projects/${p.id}`} className="min-w-0 flex-1 truncate text-sm hover:text-accent">#{p.no} {p.name}</Link>
      <Button size="sm" variant="secondary" onClick={() => downloadReport(p)}><Download className="size-4" aria-hidden />건축개요 보고서</Button>
      <select aria-label={`#${p.no} 배치안`} value={idx} onChange={(e) => setIdx(Number(e.target.value))}
              className="h-9 rounded-md border border-border-input bg-sunken px-2 text-sm">
        {p.results.map((x) => <option key={x.idx} value={x.idx}>{x.idx}안</option>)}
      </select>
      <Button size="sm" variant="secondary" onClick={() => downloadDxf(p, r)}><Download className="size-4" aria-hidden />배치도 DXF</Button>
      <Button size="sm" variant="secondary" disabled={r.metrics?.sun_avg_h === undefined} onClick={() => downloadSunUnits(p, r)}>
        <Download className="size-4" aria-hidden />세대별 일조
      </Button>
    </li>
  );
}

const n1 = (v: number) => v.toLocaleString("ko-KR", { maximumFractionDigits: 1 });
const box = (pts: [number, number][]): [number, number][] => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  return [[Math.min(...xs), Math.min(...ys)], [Math.max(...xs), Math.min(...ys)], [Math.max(...xs), Math.max(...ys)], [Math.min(...xs), Math.max(...ys)]];
};
function thumb(f: CadFile) {
  if (f.kind === "unit_plan") return { site: f.data.coords, buildings: [] };
  if (f.kind === "site") return { site: f.data.local, buildings: [] };
  return { site: box(f.data.buildings.flatMap((b) => b.coords)), buildings: f.data.buildings };
}
function info(f: CadFile) {
  if (f.kind === "unit_plan") return `${n1(ringArea(f.data.coords))}㎡ · 층당 ${f.data.unitsPerFloor}세대`;
  if (f.kind === "site") return `${n1(ringArea(f.data.local))}㎡`;
  return `${f.data.buildings.length}동 · 최고 ${Math.max(...f.data.buildings.map((b) => b.floors))}층`;
}

// CAD 자료함: 불러온 나의 동평면·사업영역·배치안. 카드마다 이름 수정·DXF 내려받기·삭제, 여러 개 골라 내려받기·삭제, 이름 검색.
function CadLibrary({ kind }: { kind: CadKind }) {
  const files = useData(() => listCadFiles(kind), [kind]);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState<string[]>([]);
  const [editing, setEditing] = useState<string>();
  const shown = (files ?? []).filter((f) => !q || f.name.includes(q));
  const picked = shown.filter((f) => sel.includes(f.id));
  const remove = async (ids: string[]) => { await deleteCadFiles(ids); setSel((s) => s.filter((x) => !ids.includes(x))); };
  if (files === undefined) return <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />;
  if (!files.length) {
    return <Banner title={`저장한 ${CAD_KINDS[kind]}이 없습니다`}>
      {kind === "unit_plan" ? "상세설정 동타입 탭의 ‘동평면 DXF 불러오기’" : kind === "site" ? "대지 설정 화면의 ‘DXF 불러오기’" : "프로젝트 화면의 ‘배치안 DXF 검토’"}로 불러오면 여기에 저장되고, 다른 프로젝트에서 ‘자료함’으로 다시 쓸 수 있습니다.
    </Banner>;
  }
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs text-muted">
          파일명으로 찾기
          <input type="search" value={q} onChange={(e) => setQ(e.target.value)}
                 className="h-9 w-56 rounded-md border border-border-input bg-sunken px-3 text-sm text-fg focus:border-accent focus:outline-2 focus:outline-accent/40" />
        </label>
        <Button size="sm" variant="secondary" disabled={!picked.length} onClick={() => picked.forEach(downloadCadFile)}>
          <Download className="size-4" aria-hidden />선택 내려받기 ({picked.length})
        </Button>
        <ConfirmDialog title="선택한 파일 삭제" description={`${picked.length}개를 지웁니다. 지운 파일은 되돌릴 수 없습니다. 이미 불러와 쓴 프로젝트는 그대로입니다.`}
                       confirmLabel="삭제" danger onConfirm={() => remove(picked.map((f) => f.id))}
                       trigger={<Button size="sm" variant="ghost" disabled={!picked.length}><Trash2 className="size-4" aria-hidden />선택 삭제 ({picked.length})</Button>} />
      </div>
      <ul aria-label={CAD_KINDS[kind]} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {shown.map((f) => (
          <li key={f.id} className="rounded-lg border border-border bg-surface">
            <div className="flex items-center justify-between px-3 pt-2">
              <input type="checkbox" aria-label={`${f.name} 선택`} checked={sel.includes(f.id)} className="size-4 accent-[var(--ml-accent)]"
                     onChange={(e) => setSel((s) => (e.target.checked ? [...s, f.id] : s.filter((x) => x !== f.id)))} />
              <div className="flex gap-1">
                <Button size="sm" variant="ghost" aria-label={`${f.name} 내려받기`} onClick={() => downloadCadFile(f)}><Download className="size-4" aria-hidden /></Button>
                <ConfirmDialog title="파일 삭제" description={`‘${f.name}’을(를) 지웁니다. 되돌릴 수 없습니다.`} confirmLabel="삭제" danger onConfirm={() => remove([f.id])}
                               trigger={<Button size="sm" variant="ghost" aria-label={`${f.name} 삭제`}><Trash2 className="size-4" aria-hidden /></Button>} />
              </div>
            </div>
            <div className="m-3 aspect-[4/3] rounded-md bg-sunken p-2"><PlanThumb {...thumb(f)} label={`${f.name} 그림`} /></div>
            <div className="space-y-1 px-3 pb-3 text-sm">
              {editing === f.id ? (
                <input aria-label={`${f.name} 새 이름`} defaultValue={f.name} autoFocus maxLength={100}
                       onBlur={(e) => { setEditing(undefined); if (e.target.value.trim() && e.target.value !== f.name) renameCadFile(f.id, e.target.value); }}
                       onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(undefined); }}
                       className="h-8 w-full rounded border border-accent bg-sunken px-2 text-sm" />
              ) : (
                <button type="button" onClick={() => setEditing(f.id)} aria-label={`${f.name} 이름 수정`}
                        className="flex w-full items-center gap-1 text-left font-semibold hover:text-accent focus-visible:outline-2 focus-visible:outline-accent">
                  <span className="line-clamp-1 break-all">{f.name}</span><Pencil className="size-3.5 shrink-0 text-muted" aria-hidden />
                </button>
              )}
              <p className="text-xs text-muted tabular-nums">{info(f)} · {new Date(f.createdAt).toLocaleDateString("ko-KR")}</p>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 디자인키트(M2-33): 앱 폴더의 최신 키트를 보여 주고, '디자인키트 업데이트'로 새 JSON 을 올려 바꾼다(검사 통과한 것만 저장).
function DesignKitTab() {
  const kit = useData(fetchDesignKit);
  const [msg, setMsg] = useState<{ ok: boolean; text: string }>();
  const [busy, setBusy] = useState(false);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-muted">
          {kit === undefined ? "읽는 중…" : kit ? <>사용 중: <span className="font-semibold text-fg">{kit.file}</span> · 동평면 {kit.plans.length}개{kit.skipped.length ? ` · 건너뜀 ${kit.skipped.length}개` : ""}</> : "디자인키트 파일이 없습니다."}
        </p>
        <label className={`inline-flex h-8 cursor-pointer items-center rounded-md border border-border-input px-3 text-sm font-semibold focus-within:outline-2 focus-within:outline-accent hover:bg-bg-alt ${busy ? "pointer-events-none opacity-50" : ""}`}>
          디자인키트 업데이트
          <input type="file" accept=".json,application/json" className="sr-only" disabled={busy} onChange={async (e) => {
            const f = e.target.files?.[0]; e.target.value = "";
            if (!f) return;
            setBusy(true);
            try {
              const k = await uploadDesignKit(await f.text());
              setMsg({ ok: true, text: `${k.file} 로 바꿨습니다. 동평면 ${k.plans.length}개${k.skipped.length ? `, 건너뜀 ${k.skipped.length}개` : ""}.` });
            } catch (err) {
              setMsg({ ok: false, text: (err as Error).message });
            } finally {
              setBusy(false);
            }
          }} />
        </label>
      </div>
      {msg && <Banner kind={msg.ok ? "info" : "warning"} title={msg.ok ? "디자인키트를 바꿨습니다" : "디자인키트를 바꾸지 못했습니다"}>{msg.text}</Banner>}
      <p className="text-xs text-muted">상세설정 동타입 탭의 ‘디자인키트 동평면’에서 고르면 나의 동평면으로 배치해 보고, 키트의 세대 구성을 세대타입 비율로 씁니다. 층고·층수는 프로젝트 설정을 따릅니다.</p>
      {kit && (
        <ul aria-label="디자인키트 동평면" className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {kit.plans.map((p) => (
            <li key={p.key} className="rounded-lg border border-border bg-surface">
              <div className="m-3 aspect-[4/3] rounded-md bg-sunken p-2"><PlanThumb site={p.coords} buildings={[]} label={`${p.name} 그림`} /></div>
              <div className="space-y-1 px-3 pb-3 text-sm">
                <p className="line-clamp-1 break-all font-semibold">{p.name}</p>
                <p className="text-xs text-muted tabular-nums">{n1(p.area)}㎡ · 층당 {p.unitsPerFloor}세대</p>
                <p className="text-xs text-muted tabular-nums">{p.mix ? p.mix.map((m) => `${m.area}㎡ ${m.ratio}%`).join(" · ") : "세대 구성 없음(프로젝트 세대타입 사용)"}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
      {!!kit?.skipped.length && (
        <details className="rounded-md border border-border p-3 text-sm">
          <summary className="cursor-pointer font-medium">쓰지 않는 항목 {kit.skipped.length}개</summary>
          <ul className="mt-2 space-y-1 text-xs text-muted">{kit.skipped.map((x, i) => <li key={i}>{x.name}: {x.reason}</li>)}</ul>
        </details>
      )}
    </div>
  );
}

const TABS = [{ value: "results", label: "결과 파일" }, ...(Object.entries(CAD_KINDS) as [CadKind, string][]).map(([value, label]) => ({ value, label })),
  { value: "designkit", label: "디자인키트" }];

export default function FilesPage() {
  const projects = useData(listProjects);
  const done = (projects ?? []).filter((p) => p.results.length && p.site && p.settings);
  const [tab, setTab] = useState("results");
  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-5 px-4 py-10">
      <h1 className="text-xl font-semibold">파일</h1>
      <Tabs value={tab} onValueChange={setTab} className="space-y-5">
        <div className="max-w-full overflow-x-auto"><TabsList label="파일 종류" items={TABS} /></div>
        <TabsContent value="results" className="space-y-3">
          <p className="text-sm text-muted">계산을 마친 프로젝트의 결과 파일을 내려받습니다.</p>
          {projects === undefined ? <div className="h-40 animate-pulse rounded-lg bg-surface" aria-busy="true" />
            : done.length === 0 ? <Banner title="아직 결과가 있는 프로젝트가 없습니다">배치안을 계산하면 여기서 보고서와 도면을 받을 수 있습니다.</Banner>
            : <ul aria-label="결과 파일" className="rounded-lg border border-border bg-surface">{done.map((p) => <Row key={p.id} p={p} />)}</ul>}
        </TabsContent>
        {(Object.keys(CAD_KINDS) as CadKind[]).map((k) => <TabsContent key={k} value={k}>{tab === k && <CadLibrary kind={k} />}</TabsContent>)}
        <TabsContent value="designkit">{tab === "designkit" && <DesignKitTab />}</TabsContent>
      </Tabs>
    </main>
  );
}
