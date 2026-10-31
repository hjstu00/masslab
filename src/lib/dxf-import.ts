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
