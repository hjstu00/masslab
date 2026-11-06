"use client";
import { fetchDesignKit, type KitPlan } from "@/lib/designkit";
import { KIT, useData } from "@/lib/use-store";

// 디자인키트에서 고르기: 앱 폴더의 최신 디자인키트 동평면. 키트가 없거나 읽지 못하면 그리지 않는다.
export function DesignKitPick({ onPick, className = "" }: { onPick: (p: KitPlan) => void; className?: string }) {
  const kit = useData(fetchDesignKit, [], [KIT]); // 키트 파일은 DB 저장과 상관없다
  if (!kit?.plans.length) return null;
  return (
    <select aria-label="디자인키트 동평면" value="" className={`h-8 rounded-md border border-border-input bg-sunken px-2 text-xs ${className}`}
            onChange={(e) => { const p = kit.plans.find((x) => x.key === e.target.value); if (p) onPick(p); }}>
      <option value="">디자인키트 동평면 ({kit.plans.length})</option>
      {kit.plans.map((p) => <option key={p.key} value={p.key}>{p.name} · {p.unitsPerFloor}세대</option>)}
    </select>
  );
}
