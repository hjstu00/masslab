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
import { getArea, getLength } from "ol/sphere";
import { Fill, Stroke, Style, Text } from "ol/style";
import { useEffect, useRef, useState } from "react";
import { logEvent } from "@/lib/log";

const SEOUL_CITY_HALL: [number, number] = [126.9779, 37.5663];

// 지도 클릭 → onPick(경위도). 선택된 필지(ring)는 빨간 점선으로 그리고, 변마다 번호를 단다. 도로로 정한 변(roads[i] > 0)은 굵게.
// draw 가 있으면 클릭 선택 대신 다각형 그리기(더블클릭으로 끝) → onDraw(경위도 외곽선). 배치제한영역(restricted)은 회색으로 덮는다.
// 오른쪽 위 '거리 재기·면적 재기'는 지도 위에서 바로 잰다(측지 거리·면적이라 웹 메르카토르 왜곡이 없다).
// editAreas 이면 배치제한영역·인접공지영역을 끌어 옮기거나(안쪽) 꼭짓점을 고칠 수 있고(테두리), 놓을 때 onEditArea(종류, 번호, 경위도 외곽선).
export type AreaKind = "restricted" | "open";
export function SiteMap({ ring, roads, restricted, openSpaces, draw, onDraw, onPick, editAreas, onEditArea, label }: {
  ring: [number, number][] | null; roads?: number[]; restricted?: [number, number][][]; openSpaces?: [number, number][][]; draw?: boolean;
  onDraw?: (ring: [number, number][]) => void; onPick?: (lonlat: [number, number]) => void;
  editAreas?: boolean; onEditArea?: (kind: AreaKind, i: number, ring: [number, number][]) => void; label: string;
}) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const src = useRef(new VectorSource());
  const rsrc = useRef(new VectorSource()); // 배치제한영역·인접공지영역(편집 대상)
  const rlayer = useRef<VectorLayer | null>(null);
  const pickRef = useRef(onPick);
  const [measure, setMeasure] = useState<"length" | "area" | null>(null);
  const [measured, setMeasured] = useState("");
  const msrc = useRef(new VectorSource()); // 잰 선·면(마지막 하나만)
  pickRef.current = draw || editAreas || measure ? undefined : onPick;
  const editRef = useRef(onEditArea);
  editRef.current = onEditArea;
  const drawRef = useRef(onDraw);
  drawRef.current = onDraw;
  const labelRef = useRef(label); // 로그용(지도 이름)
  labelRef.current = label;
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
        new VectorLayer({ source: msrc.current, style: new Style({
          stroke: new Stroke({ color: css.getPropertyValue("--ml-accent").trim(), width: 3, lineDash: [4, 4] }),
          fill: new Fill({ color: `${css.getPropertyValue("--ml-accent").trim()}33` }) }) }),
      ],
      view: new View({ center: fromLonLat(SEOUL_CITY_HALL), zoom: 17, maxZoom: 19 }),
    });
    // 로그(M2-44): 클릭은 경위도로, 보기는 움직임이 멈춘 뒤 중심·축척으로 남긴다. 다시 따라 하기(replay-ui)가 화면 크기와 상관없이 같은 곳을 누른다
    const r7 = (v: number) => Math.round(v * 1e7) / 1e7;
    map.current.on("singleclick", (e) => {
      const [lon, lat] = toLonLat(e.coordinate);
      logEvent("action", "map.click", { data: { map: labelRef.current, lon: r7(lon), lat: r7(lat) } });
      pickRef.current?.([lon, lat]);
    });
    map.current.on("moveend", () => {
      const v = map.current!.getView(), [lon, lat] = toLonLat(v.getCenter()!);
      logEvent("view", "map.view", { data: { map: labelRef.current, lon: r7(lon), lat: r7(lat), zoom: Math.round(v.getZoom()! * 100) / 100 } });
    });
    // replay-ui 용: 경위도 → 화면 좌표, 보기 옮기기
    Object.assign(el.current!, { __ml: {
      pixel: (lon: number, lat: number) => map.current!.getPixelFromCoordinate(fromLonLat([lon, lat])),
      view: (lon: number, lat: number, zoom: number) => { map.current!.getView().setCenter(fromLonLat([lon, lat])); map.current!.getView().setZoom(zoom); },
    } });
    return () => map.current?.setTarget(undefined);
  }, []);

  useEffect(() => {
    src.current.clear();
    rsrc.current.clear();
    if (!ring) return;
    const poly = new Polygon([ring.map((p) => fromLonLat(p))]);
    src.current.addFeature(new Feature(poly));
    const css = getComputedStyle(document.documentElement);
    const [fg, bg, road, muted, green] = ["--ml-text", "--ml-bg", "--ml-accent", "--ml-text-muted", "--ml-success"].map((v) => css.getPropertyValue(v).trim());
    const area = (kind: AreaKind, color: string, alpha: string) => (r: [number, number][], i: number) => {
      const f = new Feature(new Polygon([[...r, r[0]].map((p) => fromLonLat(p))])); // 닫힌 외곽선: 편집 끝에 마지막(=첫) 점을 뺀다
      f.setProperties({ kind, i });
      f.setStyle(new Style({ stroke: new Stroke({ color, width: 2 }), fill: new Fill({ color: `${color}${alpha}` }) }));
      rsrc.current.addFeature(f);
    };
    (openSpaces ?? []).forEach(area("open", green, "59")); // 인접공지영역: 초록 35%
    (restricted ?? []).forEach(area("restricted", muted, "73")); // 배치제한영역: 회색 45%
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
  }, [ring, roads, restricted, openSpaces]);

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

  useEffect(() => { if (draw || editAreas) setMeasure(null); }, [draw, editAreas]);

  useEffect(() => {
    msrc.current.clear();
    setMeasured("");
    if (!measure || !map.current) return;
    const d = new Draw({ source: msrc.current, type: measure === "length" ? "LineString" : "Polygon" });
    const show = (g: LineString | Polygon) => setMeasured(measure === "length"
      ? `거리 ${getLength(g).toLocaleString("ko-KR", { maximumFractionDigits: 1 })} m`
      : `면적 ${getArea(g).toLocaleString("ko-KR", { maximumFractionDigits: 1 })} ㎡`);
    d.on("drawstart", (e) => {
      msrc.current.clear();
      const g = e.feature.getGeometry() as LineString | Polygon;
      g.on("change", () => show(g));
    });
    d.on("drawend", (e) => show(e.feature.getGeometry() as LineString | Polygon));
    map.current.addInteraction(d);
    return () => { map.current?.removeInteraction(d); };
  }, [measure]);

  useEffect(() => {
    if (!editAreas || !map.current) return;
    const done = (fs: Feature[]) => fs.forEach((f) => editRef.current?.(f.get("kind"), f.get("i"),
      (f.getGeometry() as Polygon).getCoordinates()[0].slice(0, -1).map((c) => toLonLat(c) as [number, number])));
    // Modify 를 나중에 넣어 먼저 받게 한다: 테두리 근처는 꼭짓점 편집, 안쪽은 Translate 가 통째로 옮긴다.
    const t = new Translate({ layers: [rlayer.current!] });
    const m = new Modify({ source: rsrc.current });
    t.on("translateend", (e) => done(e.features.getArray() as Feature[]));
    m.on("modifyend", (e) => done(e.features.getArray() as Feature[]));
    map.current.addInteraction(t);
    map.current.addInteraction(m);
    return () => { map.current?.removeInteraction(m); map.current?.removeInteraction(t); };
  }, [editAreas]);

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
      <div className="absolute right-3 top-14 flex flex-col items-end gap-1">
        <div role="group" aria-label="재기" className="inline-flex rounded-md bg-surface/90 p-1 shadow-card">
          {([["length", "거리 재기"], ["area", "면적 재기"]] as const).map(([m, t]) => (
            <button key={m} type="button" aria-pressed={measure === m} disabled={draw || editAreas} onClick={() => setMeasure(measure === m ? null : m)}
                    className={`h-7 rounded px-3 text-xs disabled:opacity-50 ${measure === m ? "bg-accent font-semibold text-on-accent" : "text-muted hover:text-fg"} focus-visible:outline-2 focus-visible:outline-accent`}>
              {t}
            </button>
          ))}
        </div>
        {measure && (
          <p role="status" aria-live="polite" className="rounded-md bg-surface/90 px-3 py-1.5 text-xs shadow-card tabular-nums">
            {measured || "점을 차례로 찍고, 마지막 점에서 더블클릭해 끝내세요."}
          </p>
        )}
      </div>
    </div>
  );
}
