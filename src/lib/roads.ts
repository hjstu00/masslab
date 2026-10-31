import { siteEdges } from "./geo";

type Pt = [number, number];

function inside([x, y]: Pt, ring: Pt[]) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
// 반직선 o + t·d 가 ring 의 변과 만나는 t 중 from 보다 큰 가장 작은 값(= 다각형을 빠져나가는 지점)
function exit(o: Pt, d: Pt, ring: Pt[], from: number) {
  let best = Infinity;
  ring.forEach((a, i) => {
    const b = ring[(i + 1) % ring.length];
    const [ex, ey] = [b[0] - a[0], b[1] - a[1]];
    const den = d[0] * ey - d[1] * ex;
    if (Math.abs(den) < 1e-12) return;
    const t = ((a[0] - o[0]) * ey - (a[1] - o[1]) * ex) / den;
    const u = ((a[0] - o[0]) * d[1] - (a[1] - o[1]) * d[0]) / den;
    if (t > from && u >= 0 && u <= 1) best = Math.min(best, t);
  });
  return best;
}

/** 대지 변마다 맞닿은 도로 폭 추정. 지적도에서 지목이 '도'인 필지를 변에서 바깥쪽 직각으로 가로지른 길이(m).
 *  변의 25·50·75% 지점에서 재어 가장 작은 값을 쓴다(교차로 쪽으로 비스듬히 빠지며 길게 재는 것을 막는다).
 *  5m 미만 변(모서리 깎임 등)은 0 으로 둔다. 과대 추정은 정북일조를 느슨하게 하므로 작게 잡는 쪽을 택했다.
 *  지적도의 도로 필지 폭이라 실제 포장 폭·도시계획도로 폭과 다를 수 있다. */
export function roadWidths(site: Pt[], roads: Pt[][]) {
  const edges = siteEdges(site);
  return site.map((a, i) => {
    const b = site[(i + 1) % site.length];
    if (edges[i].length < 5) return 0;
    const n: Pt = [edges[i].nx, edges[i].ny];
    const across = (f: number) => {
      const m: Pt = [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
      let t = 0.5, width = 0;
      for (let hop = 0; hop < 5; hop++) { // 도로가 여러 필지로 나뉘어 있으면 이어서 건넌다
        const p: Pt = [m[0] + n[0] * t, m[1] + n[1] * t];
        const road = roads.find((r) => inside(p, r));
        if (!road) break;
        const e = exit(m, n, road, t);
        if (!isFinite(e) || e > 100) break;
        width = e;
        t = e + 0.05;
      }
      return width;
    };
    return Math.round(Math.min(across(0.25), across(0.5), across(0.75)) * 2) / 2;
  });
}
