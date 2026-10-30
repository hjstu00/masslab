"use client";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { useEffect, useRef } from "react";
import type { Building } from "@/lib/types";

// 대지(5179 좌표)와 동을 층 단위로 쌓아 그린다. 화면 중심은 대지 중심. +y(북) → three 의 -z.
export function Viewer3D({ site, buildings, floorHeight, label }: { site: [number, number][]; buildings: Building[]; floorHeight: number; label: string }) {
  const el = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const host = el.current!;
    const css = getComputedStyle(document.documentElement);
    const color = (n: string) => new THREE.Color(css.getPropertyValue(n).trim());
    const cx = site.reduce((s, p) => s + p[0], 0) / site.length, cy = site.reduce((s, p) => s + p[1], 0) / site.length;
    const shape = (ring: [number, number][]) => new THREE.Shape(ring.map(([x, y]) => new THREE.Vector2(x - cx, y - cy)));

    const scene = new THREE.Scene();
    scene.background = color("--ml-surface-sunken");
    const span = Math.max(...site.map((p) => Math.hypot(p[0] - cx, p[1] - cy))) * 2;
    const top = Math.max(0, ...buildings.map((b) => b.floors * floorHeight));
    const cam = new THREE.PerspectiveCamera(40, host.clientWidth / host.clientHeight, 1, 5000);
    cam.position.set(span * 0.9, Math.max(span, top) * 0.9, span * 0.9);
    const r = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
    r.setPixelRatio(devicePixelRatio);
    r.setSize(host.clientWidth, host.clientHeight);
    host.appendChild(r.domElement);

    scene.add(new THREE.HemisphereLight(0xffffff, 0x334455, 1.1));
    const sun = new THREE.DirectionalLight(0xffffff, 1.2);
    sun.position.set(-span, span * 1.5, span * 0.6); // 남서쪽 위
    scene.add(sun);
    scene.add(new THREE.GridHelper(span * 4, 40, color("--ml-border"), color("--ml-bg-alt")));

    const flat = (ring: [number, number][], c: THREE.Color, y: number) => {
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape(ring)), new THREE.MeshBasicMaterial({ color: c, side: THREE.DoubleSide }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = y;
      return m;
    };
    scene.add(flat(site, color("--ml-bg-alt"), 0.05));
    const edge = new THREE.LineLoop(
      new THREE.BufferGeometry().setFromPoints(site.map(([x, y]) => new THREE.Vector3(x - cx, 0.1, -(y - cy)))),
      new THREE.LineBasicMaterial({ color: color("--ml-site-boundary") }),
    );
    scene.add(edge);

    const mat = new THREE.MeshLambertMaterial({ color: color("--ml-mass") });
    const lineMat = new THREE.LineBasicMaterial({ color: color("--ml-mass-edge") });
    for (const b of buildings) {
      const geo = new THREE.ExtrudeGeometry(shape(b.coords), { depth: floorHeight - 0.12, bevelEnabled: false });
      const edges = new THREE.EdgesGeometry(geo);
      for (let i = 0; i < b.floors; i++) {
        const m = new THREE.Mesh(geo, mat);
        m.rotation.x = -Math.PI / 2;
        m.position.y = i * floorHeight;
        scene.add(m);
        const l = new THREE.LineSegments(edges, lineMat);
        l.rotation.x = -Math.PI / 2;
        l.position.y = i * floorHeight;
        scene.add(l);
      }
    }

    const ctl = new OrbitControls(cam, r.domElement);
    ctl.target.set(0, top / 3, 0);
    ctl.update();
    let raf = 0;
    const loop = () => { raf = requestAnimationFrame(loop); r.render(scene, cam); };
    loop();
    const ro = new ResizeObserver(() => {
      cam.aspect = host.clientWidth / host.clientHeight;
      cam.updateProjectionMatrix();
      r.setSize(host.clientWidth, host.clientHeight);
    });
    ro.observe(host);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      ctl.dispose();
      r.dispose();
      host.removeChild(r.domElement);
    };
  }, [site, buildings, floorHeight]);

  return <div ref={el} role="img" aria-label={label} className="size-full" />;
}
