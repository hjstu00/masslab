"use client";
import { listCadFiles } from "@/lib/data";
import { CAD_KINDS, type CadFile, type CadKind } from "@/lib/types";
import { AUTH, CAD, useData } from "@/lib/use-store";

// 자료함에서 고르기: 저장해 둔 나의 동평면·사업영역·배치안을 다시 쓴다. 저장한 것이 없으면 그리지 않는다.
export function CadPick<K extends CadKind>({ kind, onPick, className = "" }: { kind: K; onPick: (f: Extract<CadFile, { kind: K }>) => void; className?: string }) {
  const files = useData(() => listCadFiles(kind), [kind], [CAD, AUTH]); // 자료함은 프로젝트 저장으로 바뀌지 않는다
  if (!files?.length) return null;
  return (
    <select aria-label={`자료함의 ${CAD_KINDS[kind]}`} value="" className={`h-8 rounded-md border border-border-input bg-sunken px-2 text-xs ${className}`}
            onChange={(e) => { const f = files.find((x) => x.id === e.target.value); if (f) onPick(f as Extract<CadFile, { kind: K }>); }}>
      <option value="">자료함의 {CAD_KINDS[kind]} ({files.length})</option>
      {files.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
    </select>
  );
}
