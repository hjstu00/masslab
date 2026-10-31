import proj4 from "proj4";

proj4.defs("EPSG:5179", "+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs");
// CAD 도면에서 흔한 GRS80 평면직각좌표(서부·중부·동부·동해 원점, 2010년 이후 가산값 600,000m). DXF 사업영역 불러오기용.
for (const [code, lon] of [[5185, 125], [5186, 127], [5187, 129], [5188, 131]]) {
  proj4.defs(`EPSG:${code}`, `+proj=tmerc +lat_0=38 +lon_0=${lon} +k=1 +x_0=200000 +y_0=600000 +ellps=GRS80 +units=m +no_defs`);
}
export const CAD_CRS = { "EPSG:5186": "중부원점(GRS80)", "EPSG:5185": "서부원점(GRS80)", "EPSG:5187": "동부원점(GRS80)",
  "EPSG:5188": "동해원점(GRS80)", "EPSG:5179": "UTM-K (MASSLAB 배치도)" } as const;
export const toLonLatFrom = (crs: keyof typeof CAD_CRS, ring: [number, number][]) =>
  ring.map((p) => proj4(crs, "EPSG:4326", p) as [number, number]);

export const toLocal = (ring: [number, number][]) =>
  ring.map((p) => proj4("EPSG:4326", "EPSG:5179", p) as [number, number]);

export function ringArea(ring: [number, number][]) {
  let s = 0;
  ring.forEach(([x, y], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    s += x * y2 - x2 * y;
  });
  return Math.abs(s) / 2;
}

export const toLonLat = (local: [number, number][]) =>
  local.map((p) => proj4("EPSG:5179", "EPSG:4326", p) as [number, number]);

const DIRS = ["동", "북동", "북", "북서", "서", "남서", "남", "남동"];

/** 대지 변마다 길이와 바깥쪽 방위. 변 i = local[i] → local[i+1]. */
export function siteEdges(local: [number, number][]) {
  let s = 0;
  local.forEach(([x, y], i) => { const [x2, y2] = local[(i + 1) % local.length]; s += x * y2 - x2 * y; });
  return local.map(([x, y], i) => {
    const [x2, y2] = local[(i + 1) % local.length];
    const [dx, dy] = [x2 - x, y2 - y];
    const [nx, ny] = s > 0 ? [dy, -dx] : [-dy, dx]; // 반시계 방향이면 오른쪽이 바깥
    const deg = (Math.atan2(ny, nx) * 180) / Math.PI;
    const len = Math.hypot(dx, dy) || 1;
    return { length: Math.hypot(dx, dy), dir: DIRS[((Math.round(deg / 45) % 8) + 8) % 8], nx: nx / len, ny: ny / len }; // n = 바깥쪽 단위 법선
  });
}
