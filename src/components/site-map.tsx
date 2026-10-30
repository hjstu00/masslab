"use client";
import "ol/ol.css";
import Map from "ol/Map";
import View from "ol/View";
import Feature from "ol/Feature";
import Polygon from "ol/geom/Polygon";
import TileLayer from "ol/layer/Tile";
import ImageLayer from "ol/layer/Image";
import VectorLayer from "ol/layer/Vector";
import XYZ from "ol/source/XYZ";
import ImageWMS from "ol/source/ImageWMS";
import VectorSource from "ol/source/Vector";
import { fromLonLat, toLonLat } from "ol/proj";
import { Fill, Stroke, Style } from "ol/style";
import { useEffect, useRef } from "react";

const SEOUL_CITY_HALL: [number, number] = [126.9779, 37.5663];

// 지도 클릭 → onPick(경위도). 선택된 필지(ring)는 빨간 점선으로 그린다.
export function SiteMap({ ring, onPick, label }: { ring: [number, number][] | null; onPick?: (lonlat: [number, number]) => void; label: string }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<Map | null>(null);
  const src = useRef(new VectorSource());
  const pickRef = useRef(onPick);
  pickRef.current = onPick;

  useEffect(() => {
    const css = getComputedStyle(document.documentElement);
    const site = css.getPropertyValue("--ml-site-boundary").trim();
    map.current = new Map({
      target: el.current!,
      layers: [
        new TileLayer({ source: new XYZ({ url: "/api/geo/tile/{z}/{y}/{x}", maxZoom: 19, attributions: "© 브이월드" }) }),
        new ImageLayer({ minZoom: 16, source: new ImageWMS({ url: "/api/geo/wms", params: { LAYERS: "lp_pa_cbnd_bubun" }, ratio: 1 }) }),
        new VectorLayer({
          source: src.current,
          style: new Style({ stroke: new Stroke({ color: site, width: 3, lineDash: [8, 6] }), fill: new Fill({ color: `${site}26` }) }), // 26 = 15% 불투명
        }),
      ],
      view: new View({ center: fromLonLat(SEOUL_CITY_HALL), zoom: 17, maxZoom: 19 }),
    });
    map.current.on("singleclick", (e) => pickRef.current?.(toLonLat(e.coordinate) as [number, number]));
    return () => map.current?.setTarget(undefined);
  }, []);

  useEffect(() => {
    src.current.clear();
    if (!ring) return;
    const poly = new Polygon([ring.map((p) => fromLonLat(p))]);
    src.current.addFeature(new Feature(poly));
    map.current?.getView().fit(poly.getExtent(), { padding: [80, 80, 80, 80], maxZoom: 18, duration: 200 });
  }, [ring]);

  return <div ref={el} role="application" aria-label={label} className="size-full min-h-[420px] bg-sunken" />;
}
