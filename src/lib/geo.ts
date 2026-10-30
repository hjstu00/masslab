import proj4 from "proj4";

proj4.defs("EPSG:5179", "+proj=tmerc +lat_0=38 +lon_0=127.5 +k=0.9996 +x_0=1000000 +y_0=2000000 +ellps=GRS80 +units=m +no_defs");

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
