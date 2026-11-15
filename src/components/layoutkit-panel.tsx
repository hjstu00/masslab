"use client";
import { fetchLayoutKit, needsView, RANKS, rulesText, type KitStrategy } from "@/lib/layoutkit";
import type { LayoutKitPick } from "@/lib/types";
import { KIT, useData } from "@/lib/use-store";

const MAX_PICK = 10; // 엔진 from_app 이 받는 전략 수 한도

// 설정 '배치 전략' 탭(M2-48): 앱 폴더의 최신 배치 키트에서 전략을 여러 개 고르고, 조망이 필요한 전략이면 조망 대상 변을 고른다.
// 고른 전략은 규칙째 설정에 저장한다(키트 파일이 바뀌어도 예전 계산을 다시 낼 수 있게).
export function LayoutKitPanel({ value, edges, onChange }: {
  value: LayoutKitPick | null; edges: { length: number; dir: string }[]; onChange: (v: LayoutKitPick | null) => void;
}) {
  const kit = useData(fetchLayoutKit, [], [KIT]); // 키트 파일은 DB 저장과 상관없다
  if (kit === undefined) return <p className="text-sm text-muted" aria-busy="true">배치 키트를 읽는 중…</p>;
  if (!kit?.strategies.length) return <p className="text-sm text-muted">배치 키트 파일이 없습니다. 앱 폴더 layoutkit/ 에 layoutkit_날짜.json 을 두면 여기서 고를 수 있습니다.</p>;

  const picked = value?.strategies ?? [];
  const view = (value?.viewEdges ?? []).filter((e) => e < edges.length); // 대지를 다시 골라 변 수가 줄면 넘는 번호는 버린다
  const save = (strategies: LayoutKitPick["strategies"], viewEdges: number[]) => onChange(strategies.length ? { strategies, viewEdges } : null);
  const toggle = (k: KitStrategy, on: boolean) => {
    const rest = picked.filter((x) => x.id !== k.id);
    save(on ? [...rest, { id: k.id, name: k.name, firm: k.firm, rules: k.rules, rank: k.rank }] : rest, view);
  };
  const toggleEdge = (i: number, on: boolean) => save(picked, on ? [...new Set([...view, i])].sort((a, b) => a - b) : view.filter((e) => e !== i));
  const wantView = picked.some(needsView);
  const full = picked.length >= MAX_PICK;

  return (
    <div className="space-y-3">
      <p className="text-xs text-muted">
        설계사무소 공개 사례에서 뽑은 배치 규칙입니다. 여러 개를 고르면 전략마다 가장 좋은 안을 최대 2개씩 결과에 넣고, 남는 자리는 기본 계산 안으로 채웁니다. 고르지 않으면 기본 계산만 합니다. 한 번에 {MAX_PICK}개까지 고를 수 있습니다. ({kit.file})
      </p>
      {full && <p className="text-xs text-muted" role="status">전략을 {MAX_PICK}개 골랐습니다. 다른 전략을 고르려면 하나를 빼세요.</p>}
      <fieldset className="space-y-2">
        <legend className="sr-only">배치 전략</legend>
        {kit.strategies.map((k) => (
          <label key={k.id} className="flex gap-2 rounded-md border border-border p-2 text-sm">
            <input type="checkbox" checked={picked.some((x) => x.id === k.id)} disabled={full && !picked.some((x) => x.id === k.id)}
              onChange={(e) => toggle(k, e.target.checked)} className="mt-0.5 size-4 shrink-0 accent-[var(--ml-accent)] disabled:opacity-40" />
            <span className="min-w-0 space-y-0.5">
              <span className="block font-medium text-fg">{k.firm} · {k.name}</span>
              <span className="block text-xs text-muted">{rulesText(k.rules)} · {RANKS[k.rank]}</span>
              {k.cases[0] && <span className="block text-xs text-muted">사례: {k.cases[0]}</span>}
            </span>
          </label>
        ))}
      </fieldset>
      {wantView && (
        <fieldset className="space-y-2 rounded-md border border-border p-3">
          <legend className="px-1 text-xs font-medium text-muted">조망 대상 변</legend>
          <p className="text-xs text-muted">한강·하천·공원 쪽 대지 변을 고르세요(지도의 변 번호). 고르지 않으면 남향 기준으로 대신 계산하고 결과에 적습니다.</p>
          <div className="grid max-h-60 grid-cols-2 gap-2 overflow-y-auto pr-1">
            {edges.map((e, i) => (
              <label key={i} className="flex items-center gap-2 text-sm">
                <input type="checkbox" checked={view.includes(i)} onChange={(ev) => toggleEdge(i, ev.target.checked)} className="size-4 accent-[var(--ml-accent)]" />
                변 {i + 1} · {e.dir} · {e.length.toLocaleString("ko-KR", { maximumFractionDigits: 1 })}m
              </label>
            ))}
          </div>
        </fieldset>
      )}
    </div>
  );
}

/** 설정 요약용: 고른 전략 이름 */
export const layoutKitText = (v: LayoutKitPick | null | undefined) =>
  v?.strategies.length ? `${v.strategies.map((x) => `${x.firm} · ${x.name}`).join(", ")}${v.viewEdges.length ? ` (조망 변 ${v.viewEdges.map((e) => e + 1).join("·")})` : ""}` : "기본 계산만";
