// DXF 에서 닫힌 폴리라인(LWPOLYLINE, POLYLINE+VERTEX)을 모두 읽는다. 원·호·블록 안 도형 해석은 하지 않는다.
type Pt = [number, number];

const area = (r: Pt[]) => Math.abs(r.reduce((s, [x, y], i) => { const [x2, y2] = r[(i + 1) % r.length]; return s + x * y2 - x2 * y; }, 0)) / 2;

export function dxfPolygons(text: string): Pt[][] {
  const lines = text.split(/\r?\n/);
  const out: Pt[][] = [];
  let ent = "", poly: Pt[] | null = null, closed = false, x: number | null = null;
  const finish = () => {
    if (poly && poly.length > 3 && poly[0][0] === poly.at(-1)![0] && poly[0][1] === poly.at(-1)![1]) { poly.pop(); closed = true; }
    if (poly && closed && poly.length >= 3) out.push(poly);
    poly = null;
  };
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim()), v = lines[i + 1].trim();
    if (code === 0) {
      if (v === "VERTEX") { ent = v; continue; }           // POLYLINE 의 꼭짓점: 같은 도형을 이어 간다
      if (v === "SEQEND") { finish(); ent = v; continue; }
      if (ent === "LWPOLYLINE") finish();
      ent = v;
      if (v === "LWPOLYLINE" || v === "POLYLINE") { poly = []; closed = false; }
      continue;
    }
    if (!poly) continue;
    if (code === 70 && (ent === "LWPOLYLINE" || ent === "POLYLINE")) closed = (Number(v) & 1) === 1;
    if (code === 10 && (ent === "LWPOLYLINE" || ent === "VERTEX")) x = Number(v); // POLYLINE 머리의 10/20 은 자리표시라 건너뛴다
    if (code === 20 && x !== null && (ent === "LWPOLYLINE" || ent === "VERTEX")) { poly.push([x, Number(v)]); x = null; }
  }
  if (ent === "LWPOLYLINE") finish();
  return out;
}

/** 가장 넓은 닫힌 도형 = 사업영역으로 본다. */
export function largestPolygon(text: string) {
  const polys = dxfPolygons(text);
  return polys.length ? polys.reduce((a, b) => (area(b) > area(a) ? b : a)) : null;
}

/** TEXT·MTEXT 의 글자와 삽입점. MTEXT 서식 코드(\P 등)는 거칠게 지운다. */
export function dxfTexts(text: string) {
  const lines = text.split(/\r?\n/);
  const out: { x: number; y: number; s: string }[] = [];
  let cur: { x?: number; y?: number; s?: string } | null = null;
  const flush = () => { if (cur && cur.x !== undefined && cur.y !== undefined && cur.s) out.push({ x: cur.x, y: cur.y, s: cur.s }); cur = null; };
  for (let i = 0; i + 1 < lines.length; i += 2) {
    const code = Number(lines[i].trim()), v = lines[i + 1].trim();
    if (code === 0) { flush(); if (v === "TEXT" || v === "MTEXT") cur = {}; continue; }
    if (!cur) continue;
    if (code === 10) cur.x = Number(v);
    if (code === 20) cur.y = Number(v);
    if (code === 1) cur.s = v.replace(/\[A-Za-z][^;]*;|\P|[{}]/g, " ").trim();
  }
  flush();
  return out;
}

const centroid = (r: Pt[]): Pt => [r.reduce((s, p) => s + p[0], 0) / r.length, r.reduce((s, p) => s + p[1], 0) / r.length];
const inside = ([x, y]: Pt, r: Pt[]) => {
  let c = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, yi] = r[i], [xj, yj] = r[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
};

/** 배치안 DXF: 닫힌 도형 하나 = 동 하나. 다른 도형을 감싸는 도형(대지 외곽선 등)은 뺀다.
 *  동 안의 '15F'·'15층' 글자를 층수로 쓰고, 없으면 defaultFloors. 좌표는 DXF 좌표계 그대로(호출한 쪽에서 바꾼다). */
export function layoutFromDxf(text: string, defaultFloors: number) {
  const polys = dxfPolygons(text);
  const shapes = polys.filter((p) => !polys.some((q) => q !== p && inside(centroid(q), p)));
  const texts = dxfTexts(text).flatMap((t) => { const m = t.s.match(/(\d{1,2})\s*(F|층)/i); return m ? [{ x: t.x, y: t.y, floors: Number(m[1]) }] : []; });
  let labelled = 0;
  const buildings = shapes.map((coords) => {
    const t = texts.find((q) => inside([q.x, q.y], coords));
    if (t) labelled++;
    return { coords, floors: Math.min(80, Math.max(1, t?.floors ?? defaultFloors)) };
  });
  return { buildings, labelled, skipped: polys.length - shapes.length };
}

/** 나의 동평면 DXF: 가장 넓은 닫힌 도형 = 동 외곽선, 그 안의 닫힌 도형 수 = 층당 세대수(없으면 4).
 *  엔진의 동타입처럼 원점 중심·장축 = x 로 돌려 맞춘다. 면적이 10만 넘으면 mm 도면으로 보고 1/1000 로 줄인다. */
export function unitPlanFromDxf(text: string) {
  const polys = dxfPolygons(text);
  if (!polys.length) return null;
  const outline = polys.reduce((a, b) => (area(b) > area(a) ? b : a));
  const units = polys.filter((p) => p !== outline && inside(centroid(p), outline)).length;
  const k = area(outline) > 100_000 ? 0.001 : 1;
  const coords = alignPlan(outline, k);
  return { coords, unitsPerFloor: Math.min(16, Math.max(1, units || 4)), area: area(coords), mm: k !== 1, units };
}

/** 동 외곽선을 엔진의 동타입처럼 원점 중심·장축 = x 로 돌려 맞추고 k 배 한다(소수 둘째 자리). 디자인키트도 같은 규칙을 쓴다. */
export function alignPlan(outline: Pt[], k = 1): Pt[] {
  let best = { a: 0, w: 0, h: 0, cx: 0, cy: 0, box: Infinity };
  for (let d = 0; d < 180; d++) { // 외접 사각형이 가장 작은 방향 = 장축
    const r = (d * Math.PI) / 180, [c, s] = [Math.cos(r), Math.sin(r)];
    const xs = outline.map(([x, y]) => x * c + y * s), ys = outline.map(([x, y]) => -x * s + y * c);
    const [w, h] = [Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)];
    if (w * h < best.box - 1e-9 && w >= h) best = { a: r, w, h, cx: (Math.max(...xs) + Math.min(...xs)) / 2, cy: (Math.max(...ys) + Math.min(...ys)) / 2, box: w * h };
  }
  const [c, s] = [Math.cos(best.a), Math.sin(best.a)];
  return outline.map(([x, y]) => [Math.round((x * c + y * s - best.cx) * k * 100) / 100, Math.round((-x * s + y * c - best.cy) * k * 100) / 100] as Pt);
}
