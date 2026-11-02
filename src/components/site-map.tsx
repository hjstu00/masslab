"use client";
import "ol/ol.css";
import Map from "ol/Map";
import View from "ol/View";
import Feature from "ol/Feature";
import LineString from "ol/geom/LineString";
import Polygon from "ol/geom/Polygon";
import TileLayer from "ol/layer/Tile";
import ImageLayer from "ol/layer/Image";
import VectorLayer from "ol/layer/Vector";
import XYZ from "ol/source/XYZ";
import ImageWMS from "ol/source/ImageWMS";
import VectorSource from "ol/source/Vector";
import Draw from "ol/interaction/Draw";
import Modify from "ol/interaction/Modify";
import Translate from "ol/interaction/Translate";
import { fromLonLat, toLonLat } from "ol/proj";
import { Fill, Stroke, Style, Text } from "ol/style";
import { useEffect, useRef, useState } from "react";

const SEOUL_CITY_HALL: [number, number] = [126.9779, 37.5663];

// 지도 클릭 → onPick(경위도). 선택된 필지(ring)는 빨간 점선으로 그리고, 변마다 번호를 단다. 도로로 정한 변(roads[i] > 0)은 굵게.
// draw 가 있으면 클릭 선택 대신 다각형 그리기(더블클릭으로 끝) → onDraw(경위도 외곽선). 배치제한영역(restricted)은 회색으로 덮는다.
// editRestricted 이면 배치제한영역을 끌어 옮기거나(안쪽) 꼭짓점을 고칠 수 있고(테두리), 놓을 때 onEditRestricted(번호, 경위도 외곽선).
export function SiteMap({ ring, roads, restricted, draw, onDraw, onPick, editRestricted, onEditRestricted, label }: {
  ring: [number, number][] | null; roads?: number[]; restricted?: [number, number][][]; draw?: boolean;
  onDraw?: (ring: [number, number][]) => void; onPick?: (lonlat: [number, number]) => void;
  editRestricted?: boolean; onEditRestricted?: (i: number, ring: [number, number][]) => void; label: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const src = useRef(new VectorSource());
  const rsrc = useRef(new VectorSource()); // 배치제한영역만(편집 대상)
  const rlayer = useRef<VectorLayer | null>(null);
  const pickRef = useRef(onPick);
  pickRef.current = draw || editRestricted ? undefined : onPick;
  const editRef = useRef(onEditRestricted);
  editRef.current = onEditRestricted;
  const drawRef = useRef(onDraw);
  drawRef.current = onDraw;
  const base = useRef<TileLayer | null>(null);
  const [view, setView] = useState<"map" | "cadastral">("map"); // 지적도: 배경지도를 끄고 필지 경계만 본다

  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const site = css.getPropertyValue("--ml-site-boundary").trim();
    map.current = new Map({
      target: el.current!,
      layers: [
        (base.current = new TileLayer({ source: new XYZ({ url: "/api/geo/tile/{z}/{y}/{x}", maxZoom: 19, attributions: "© 브이월드" }) })),
        new ImageLayer({ minZoom: 16, source: new ImageWMS({ url: "/api/geo/wms", params: { LAYERS: "lp_pa_cbnd_bubun" }, ratio: 1 }) }),
        new VectorLayer({
          source: src.current,
          style: new Style({ stroke: new Stroke({ color: site, width: 3, lineDash: [8, 6] }), fill: new Fill({ color: `${site}26` }) }), // 26 = 15% 불투명
        }),
        (rlayer.current = new VectorLayer({ source: rsrc.current })),
      ],
      view: new View({ center: fromLonLat(SEOUL_CITY_HALL), zoom: 17, maxZoom: 19 }),
    });
    map.current.on("singleclick", (e) => pickRef.current?.(toLonLat(e.coordinate) as [number, number]));
    return () => map.current?.setTarget(undefined);
  }, []);

  useEffect(() => {
    src.current.clear();
    rsrc.current.clear();
    if (!ring) return;
    const poly = new Polygon([ring.map((p) => fromLonLat(p))]);
    src.current.addFeature(new Feature(poly));
    const css = getComputedStyle(document.documentElement);
    const [fg, bg, road, muted] = ["--ml-text", "--ml-bg", "--ml-accent", "--ml-text-muted"].map((v) => css.getPropertyValue(v).trim());
    (restricted ?? []).forEach((r, i) => {
      const f = new Feature(new Polygon([[...r, r[0]].map((p) => fromLonLat(p))])); // 닫힌 외곽선: 편집 끝에 마지막(=첫) 점을 뺀다
      f.set("ri", i);
      f.setStyle(new Style({ stroke: new Stroke({ color: muted, width: 2 }), fill: new Fill({ color: `${muted}73` }) })); // 73 = 45% 불투명
      rsrc.current.addFeature(f);
    });
    ring.forEach((p, i) => {
      const f = new Feature(new LineString([fromLonLat(p), fromLonLat(ring[(i + 1) % ring.length])]));
      const isRoad = (roads?.[i] ?? 0) > 0;
      f.setStyle(new Style({
        stroke: isRoad ? new Stroke({ color: road, width: 6 }) : undefined,
        text: new Text({ text: String(i + 1), placement: "point", font: "600 12px sans-serif",
          fill: new Fill({ color: fg }), stroke: new Stroke({ color: bg, width: 3 }) }),
      }));
      src.current.addFeature(f);
    });
  }, [ring, roads, restricted]);

  useEffect(() => {
    if (!draw || !map.current) return;
    const d = new Draw({ source: new VectorSource(), type: "Polygon" });
    d.on("drawend", (e) => {
      const coords = (e.feature.getGeometry() as Polygon).getCoordinates()[0].slice(0, -1);
      drawRef.current?.(coords.map((c) => toLonLat(c) as [number, number]));
    });
    map.current.addInteraction(d);
    return () => { map.current?.removeInteraction(d); };
  }, [draw]);

  useEffect(() => {
    if (!editRestricted || !map.current) return;
    const done = (fs: Feature[]) => fs.forEach((f) => editRef.current?.(f.get("ri"),
      (f.getGeometry() as Polygon).getCoordinates()[0].slice(0, -1).map((c) => toLonLat(c) as [number, number])));
    // Modify 를 나중에 넣어 먼저 받게 한다: 테두리 근처는 꼭짓점 편집, 안쪽은 Translate 가 통째로 옮긴다.
    const t = new Translate({ layers: [rlayer.current!] });
    const m = new Modify({ source: rsrc.current });
    t.on("translateend", (e) => done(e.features.getArray() as Feature[]));
    m.on("modifyend", (e) => done(e.features.getArray() as Feature[]));
    map.current.addInteraction(t);
    map.current.addInteraction(m);
    return () => { map.current?.removeInteraction(m); map.current?.removeInteraction(t); };
  }, [editRestricted]);

  useEffect(() => {
    if (!ring) return;
    const poly = new Polygon([ring.map((p) => fromLonLat(p))]);
    map.current?.getView().fit(poly.getExtent(), { padding: [80, 80, 80, 80], maxZoom: 18, duration: 200 });
  }, [ring]);

  useEffect(() => { base.current?.setVisible(view === "map"); }, [view]);

  return (
    <div className="relative size-full min-h-[420px]">
      <div ref={el} role="application" aria-label={label} className="size-full min-h-[420px] bg-sunken" />
      <div role="group" aria-label="지도 종류" className="absolute right-3 top-3 inline-flex rounded-md bg-surface/90 p-1 shadow-card">
        {([["map", "지도"], ["cadastral", "지적도"]] as const).map(([v, t]) => (
          <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}
                  className={`h-7 rounded px-3 text-xs ${view === v ? "bg-accent font-semibold text-on-accent" : "text-muted hover:text-fg"} focus-visible:outline-2 focus-visible:outline-accent`}>
            {t}
          </button>
        ))}
      </div>
    </div>
  );
}
