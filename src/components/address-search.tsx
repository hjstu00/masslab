"use client";
import { Search } from "lucide-react";
import { useState } from "react";
import { Button } from "./ui/button";

type Hit = { id: string; label: string; sub: string; lon: number; lat: number };

// 주소로 필지 찾기. 지도를 못 쓰는 키보드·스크린리더 사용자의 대체 경로이기도 하다.
export function AddressSearch({ onPick }: { onPick: (lonlat: [number, number]) => void }) {
  const [q, setQ] = useState("");
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [err, setErr] = useState<string>();
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErr(undefined);
    try {
      const res = await fetch(`/api/geo/search?q=${encodeURIComponent(q)}`);
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      setHits(j.items);
    } catch (ex) {
      setErr((ex as Error).message);
      setHits(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2">
      <form role="search" onSubmit={submit} className="flex gap-2">
        <label className="sr-only" htmlFor="addr">주소 검색</label>
        <input id="addr" value={q} onChange={(e) => setQ(e.target.value)} placeholder="지번 또는 도로명 주소 (예: 태평로1가 31)"
               className="h-10 min-w-0 flex-1 rounded-md border border-border-input bg-sunken px-3 text-sm text-fg placeholder:text-muted focus:border-accent focus:outline-2 focus:outline-accent/40" />
        <Button type="submit" variant="secondary" loading={busy} aria-label="검색"><Search className="size-4" aria-hidden /></Button>
      </form>
      {err && <p className="text-xs text-danger" role="alert">{err}</p>}
      {hits && (
        <ul aria-label="검색 결과" className="max-h-48 overflow-y-auto rounded-md border border-border bg-bg">
          {hits.length === 0 && <li className="p-3 text-sm text-muted">찾는 주소가 없습니다.</li>}
          {hits.map((h) => (
            <li key={h.id}>
              <button type="button" onClick={() => { onPick([h.lon, h.lat]); setHits(null); }}
                      className="w-full px-3 py-2 text-left text-sm hover:bg-surface focus-visible:bg-surface focus-visible:outline-2 focus-visible:outline-accent">
                <span className="block text-fg">{h.label}</span>
                {h.sub && <span className="block text-xs text-muted">{h.sub}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
