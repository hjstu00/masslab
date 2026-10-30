import type { Building } from "@/lib/types";

// 대지와 동 배치를 위에서 본 그림. 북쪽이 위(EPSG:5179 의 y 를 뒤집는다).
export function PlanThumb({ site, buildings, label }: { site: [number, number][]; buildings: Building[]; label: string }) {
  const xs = site.map((p) => p[0]), ys = site.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = Math.max(maxX - minX, maxY - minY) * 0.06;
  const pts = (ring: [number, number][]) => ring.map(([x, y]) => `${x - minX + pad},${maxY - y + pad}`).join(" ");
  const w = maxX - minX + pad * 2, h = maxY - minY + pad * 2;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="size-full" role="img" aria-label={label}>
      <polygon points={pts(site)} fill="var(--ml-bg)" stroke="var(--ml-site-boundary)" strokeWidth={w / 200} strokeDasharray={`${w / 80} ${w / 120}`} />
      {buildings.map((b, i) => (
        <polygon key={i} points={pts(b.coords)} fill="var(--ml-accent)" fillOpacity={0.85} stroke="var(--ml-accent-strong)" strokeWidth={w / 400} />
      ))}
    </svg>
  );
}
