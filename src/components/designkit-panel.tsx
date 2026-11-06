"use client";
import { useState } from "react";
import { PlanThumb } from "@/components/plan-thumb";
import { Banner } from "@/components/ui/status";
import { fetchDesignKit, uploadDesignKit } from "@/lib/designkit";
import { KIT, useData } from "@/lib/use-store";

const n1 = (v: number) => v.toLocaleString("ko-KR", { maximumFractionDigits: 1 });

// 디자인키트(M2-33): 앱 폴더의 최신 키트를 보여 주고, '디자인키트 업데이트'로 새 JSON 을 올려 바꾼다(검사 통과한 것만 저장).
// 파일 화면 '디자인키트' 탭과 환경설정에서 함께 쓴다.
export function DesignKitPanel() {
  const kit = useData(fetchDesignKit, [], [KIT]); // 키트 파일은 DB 저장과 상관없다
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
