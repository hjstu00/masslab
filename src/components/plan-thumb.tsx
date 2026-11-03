import type { Building } from "@/lib/types";

// 대지와 동 배치를 위에서 본 그림. 북쪽이 위(EPSG:5179 의 y 를 뒤집는다).
// roads·restricted·open 을 주면 도로에 접한 변(굵은 파랑)·배치제한영역(회색)·인접공지영역(초록)도 그린다.
// numbers 를 주면 동 가운데에 동 번호(1부터, 3D·층수 조절과 같은 순서)를 적는다.
export function PlanThumb({ site, buildings, label, roads, restricted, open, numbers }: {
  site: [number, number][]; buildings: Building[]; label: string; roads?: number[]; restricted?: [number, number][][]; open?: [number, number][][]; numbers?: boolean;
}) {
  const all = [...site, ...(open ?? []).flat()]; // 대지 밖 공지도 보이게 범위를 넓힌다
  const xs = all.map((p) => p[0]), ys = all.map((p) => p[1]);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const pad = Math.max(maxX - minX, maxY - minY) * 0.06;
  const pt = ([x, y]: [number, number]) => `${x - minX + pad},${maxY - y + pad}`;
  const pts = (ring: [number, number][]) => ring.map(pt).join(" ");
  const w = maxX - minX + pad * 2, h = maxY - minY + pad * 2;
  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="size-full" role="img" aria-label={label}>
      <polygon points={pts(site)} fill="var(--ml-bg)" stroke="var(--ml-site-boundary)" strokeWidth={w / 200} strokeDasharray={`${w / 80} ${w / 120}`} />
      {open?.map((r, i) => <polygon key={`o${i}`} points={pts(r)} fill="var(--ml-success)" fillOpacity={0.3} stroke="var(--ml-success)" strokeWidth={w / 400} />)}
      {restricted?.map((r, i) => <polygon key={i} points={pts(r)} fill="var(--ml-text-muted)" fillOpacity={0.35} stroke="var(--ml-text-muted)" strokeWidth={w / 400} />)}
      {roads?.map((rw, i) => rw > 0 && (
        <polyline key={i} points={`${pt(site[i])} ${pt(site[(i + 1) % site.length])}`} stroke="var(--ml-accent-strong)" strokeWidth={w / 90} strokeLinecap="round" />
      ))}
      {buildings.map((b, i) => (
        <polygon key={i} points={pts(b.coords)} fill="var(--ml-accent)" fillOpacity={0.85} stroke="var(--ml-accent-strong)" strokeWidth={w / 400} />
      ))}
      {numbers && buildings.map((b, i) => {
        const cx = b.coords.reduce((a, p) => a + p[0], 0) / b.coords.length, cy = b.coords.reduce((a, p) => a + p[1], 0) / b.coords.length;
        const [x, y] = pt([cx, cy]).split(",").map(Number);
        return <text key={`n${i}`} x={x} y={y} textAnchor="middle" dominantBaseline="central" fontSize={w / 28} fontWeight={700} fill="var(--ml-text)"
                     stroke="var(--ml-bg)" strokeWidth={w / 300} paintOrder="stroke">{i + 1}</text>;
      })}
    </svg>
  );
}
