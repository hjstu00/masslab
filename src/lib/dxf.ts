import type { CadFile, Result, Site } from "./types";

// 배치도 DXF(R12, ENTITIES 만). 좌표는 EPSG:5179(UTM-K) 미터 그대로라 GIS 자료와 겹쳐 볼 수 있다.
// 한글은 R12 코드페이지 문제로 깨질 수 있어 글자는 영문·숫자만 쓴다.
const f = (v: number) => v.toFixed(3);

function poly(layer: string, ring: [number, number][]) {
  return ["0", "POLYLINE", "8", layer, "66", "1", "70", "1",
    ...ring.flatMap(([x, y]) => ["0", "VERTEX", "8", layer, "10", f(x), "20", f(y)]), "0", "SEQEND", "8", layer];
}
function text(layer: string, [x, y]: [number, number], h: number, s: string) {
  return ["0", "TEXT", "8", layer, "10", f(x), "20", f(y), "40", f(h), "1", s, "72", "1", "11", f(x), "21", f(y)];
}
const mid = (ring: [number, number][]): [number, number] =>
  [ring.reduce((a, p) => a + p[0], 0) / ring.length, ring.reduce((a, p) => a + p[1], 0) / ring.length];

// 지번을 영문·숫자로: '산12-3임' → 'S12-3', '31대' → '31'(지목 글자는 뺀다)
const jibunAscii = (j: string) => (j.startsWith("산") ? "S" : "") + (j.match(/\d+(-\d+)?/)?.[0] ?? "");

// 연속지적도 DXF: 대지 둘레 필지 경계·지번과 대지 외곽선. 배치도 DXF 와 같은 EPSG:5179 좌표.
export function cadastralDxf(site: Site, parcels: { jibun: string; coords: [number, number][] }[]) {
  return ["999", "MASSLAB cadastral map, EPSG:5179 meters", "0", "SECTION", "2", "ENTITIES",
    ...parcels.flatMap((p) => [...poly("MASSLAB_CADASTRAL", p.coords), ...text("MASSLAB_JIBUN", mid(p.coords), 1.5, jibunAscii(p.jibun))]),
    ...poly("MASSLAB_SITE", site.local),
    "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
}

export function dxf(site: Site, r: Result) {
  const L = site.local;
  return ["999", "MASSLAB layout, EPSG:5179 meters", "0", "SECTION", "2", "ENTITIES",
    ...poly("MASSLAB_SITE", L),
    ...site.restricted.flatMap((x) => poly("MASSLAB_RESTRICTED", x)),
    ...site.roads.flatMap((w, i) => {
      if (!(w > 0)) return [];
      const [a, b] = [L[i], L[(i + 1) % L.length]];
      return ["0", "LINE", "8", "MASSLAB_ROAD", "10", f(a[0]), "20", f(a[1]), "11", f(b[0]), "21", f(b[1]),
        ...text("MASSLAB_ROAD", mid([a, b]), 2, `ROAD ${w}m`)];
    }),
    ...r.buildings.flatMap((b, i) => [...poly("MASSLAB_BUILDING", b.coords), ...text("MASSLAB_TEXT", mid(b.coords), 3, `${i + 1} / ${b.floors}F`)]),
    "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
}

// 자료함 파일을 DXF 로: 배치안은 동마다 '15F' 글자를 넣어 '배치안 DXF 검토'로 다시 불러올 수 있게 한다.
export function cadFileDxf(f: CadFile) {
  const body = f.kind === "unit_plan" ? [...poly("MASSLAB_PLAN", f.data.coords), ...text("MASSLAB_TEXT", mid(f.data.coords), 1, `UNITS ${f.data.unitsPerFloor}`)]
    : f.kind === "site" ? poly("MASSLAB_SITE", f.data.local)
    : f.data.buildings.flatMap((b) => [...poly("MASSLAB_BUILDING", b.coords), ...text("MASSLAB_TEXT", mid(b.coords), 3, `${b.floors}F`)]);
  const crs = f.kind === "unit_plan" ? "local meters, origin at plan centre" : "EPSG:5179 meters";
  return ["999", `MASSLAB ${f.kind}, ${crs}`, "0", "SECTION", "2", "ENTITIES", ...body, "0", "ENDSEC", "0", "EOF", ""].join("\r\n");
}
