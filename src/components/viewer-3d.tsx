"use client";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { Camera, Navigation } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Building, Ground, Neighbor } from "@/lib/types";

/** 분할 화면끼리 시점을 맞추는 묶음. 같은 묶음의 뷰어는 하나를 돌리면 함께 돈다. */
export type ViewLink = Set<{ apply: (pos: THREE.Vector3, target: THREE.Vector3) => void }>;
let syncing = false; // 맞추는 동안 생기는 change 이벤트가 다시 퍼지지 않게

// 대지(5179 좌표)와 동을 층 단위로 쌓아 그린다. 화면 중심은 대지 중심. +y(북) → three 의 -z.
export function Viewer3D({ site, buildings, floorHeight, label, name, link, neighbors = [], ground = [], unitsPerFloor }: {
  site: [number, number][]; buildings: Building[]; floorHeight: number; label: string; name: string; link?: ViewLink;
  neighbors?: Neighbor[]; ground?: Ground[]; unitsPerFloor?: number;
}) {
  const el = useRef<HTMLDivElement>(null);
  const north = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const nbGroup = useRef<THREE.Group | null>(null);
  const [showNb, setShowNb] = useState(true);
  const showNbRef = useRef(showNb);
  showNbRef.current = showNb;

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
    canvas.current = r.domElement;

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

    // 주변 지면: 공원(초록)·수면(파랑)·도로(회색)를 바닥에 얇게 깐다. 대지보다 살짝 아래라 겹쳐도 대지가 보인다.
    const GROUND = { park: ["--ml-success", 0.35], water: ["--ml-accent", 0.45], road: ["--ml-border", 0.7] } as const;
    for (const g of ground) {
      const [token, opacity] = GROUND[g.kind];
      const m = new THREE.Mesh(new THREE.ShapeGeometry(shape(g.coords)),
        new THREE.MeshBasicMaterial({ color: color(token), transparent: true, opacity, side: THREE.DoubleSide, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      m.position.y = 0.02;
      scene.add(m);
    }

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

    // 주변 기존 건물: 반투명 회색 덩어리(한 그룹이라 '주변 건물' 버튼으로 통째로 켜고 끈다)
    const nbMat = new THREE.MeshLambertMaterial({ color: color("--ml-mass-edge"), transparent: true, opacity: 0.35 });
    const nbs = new THREE.Group();
    for (const nb of neighbors) {
      const m = new THREE.Mesh(new THREE.ExtrudeGeometry(shape(nb.coords), { depth: nb.height, bevelEnabled: false }), nbMat);
      m.rotation.x = -Math.PI / 2;
      nbs.add(m);
    }
    nbs.visible = showNbRef.current;
    nbGroup.current = nbs;
    scene.add(nbs);
    // 코어(계단·승강기): 엔진 규칙대로 판상·L형 2세대당 1개, 복도식 6세대당 1개, 타워 가운데 1개를 지붕 위 옥탑(3m)으로 그린다.
    // 근사: 동 외곽선만 있으므로 가장 긴 변을 따라 동 깊이의 가운데에 고르게 놓는다(L형은 긴 날개에만, 타워는 외곽선 무게중심).
    const coreMat = new THREE.MeshLambertMaterial({ color: color("--ml-mass-edge") });
    const upf = unitsPerFloor ?? 4;
    for (const b of buildings) {
      const c = b.coords, n = c.length;
      const [gx, gy] = [c.reduce((s, p) => s + p[0], 0) / n, c.reduce((s, p) => s + p[1], 0) / n];
      let pts: [number, number][] = [[gx, gy]], ang = 0;
      if (!b.shape?.startsWith("tower")) {
        const i = c.reduce((bi, _, k) => (Math.hypot(c[(k + 1) % n][0] - c[k][0], c[(k + 1) % n][1] - c[k][1]) >
          Math.hypot(c[(bi + 1) % n][0] - c[bi][0], c[(bi + 1) % n][1] - c[bi][1]) ? k : bi), 0);
        const [a, e] = [c[i], c[(i + 1) % n]], len = Math.hypot(e[0] - a[0], e[1] - a[1]);
        const [ux, uy] = [(e[0] - a[0]) / len, (e[1] - a[1]) / len];
        const side = Math.sign((gx - a[0]) * -uy + (gy - a[1]) * ux) || 1; // 안쪽 법선 방향
        const half = (b.shape?.startsWith("corridor") ? 10 : 11) / 2;
        const k = Math.max(1, Math.ceil(upf / (b.shape?.startsWith("corridor") ? 6 : 2)));
        ang = Math.atan2(uy, ux);
        pts = Array.from({ length: k }, (_, j) => [a[0] + ux * len * (j + 0.5) / k - uy * side * half, a[1] + uy * len * (j + 0.5) / k + ux * side * half] as [number, number])
          .filter((q) => {
            let inside = false;
            for (let s = 0, r = n - 1; s < n; r = s++) {
              const [xi, yi] = c[s], [xj, yj] = c[r];
              if (yi > q[1] !== yj > q[1] && q[0] < ((xj - xi) * (q[1] - yi)) / (yj - yi) + xi) inside = !inside;
            }
            return inside;
          });
      }
      for (const [x, y] of pts) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(4.5, 3, 5), coreMat);
        m.position.set(x - cx, b.floors * floorHeight + 1.5, -(y - cy));
        m.rotation.y = ang;
        scene.add(m);
      }
    }

    // 동 번호: 지붕 위 글자(DXF·세대별 일조표와 같은 번호)
    buildings.forEach((b, i) => {
      const c = document.createElement("canvas");
      c.width = c.height = 64;
      const g = c.getContext("2d")!;
      g.fillStyle = css.getPropertyValue("--ml-accent").trim();
      g.beginPath(); g.arc(32, 32, 28, 0, Math.PI * 2); g.fill();
      g.fillStyle = css.getPropertyValue("--ml-on-accent").trim();
      g.font = "bold 30px sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
      g.fillText(String(i + 1), 32, 34);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), depthTest: false }));
      const [mx, my] = [b.coords.reduce((a, p) => a + p[0], 0) / b.coords.length, b.coords.reduce((a, p) => a + p[1], 0) / b.coords.length];
      sp.position.set(mx - cx, b.floors * floorHeight + span * 0.03, -(my - cy));
      sp.scale.setScalar(span * 0.05);
      scene.add(sp);
    });

    // 세대 격자: 가장 긴 변을 층당 세대수로 나눈 폭마다 벽에 세로선을 긋는다(L·T·Y형은 근사).
    if (unitsPerFloor) {
      const pts: THREE.Vector3[] = [];
      for (const b of buildings) {
        const edges = b.coords.map((a, i) => [a, b.coords[(i + 1) % b.coords.length]] as const);
        const len = ([a, c]: readonly [[number, number], [number, number]]) => Math.hypot(c[0] - a[0], c[1] - a[1]);
        const w = Math.max(...edges.map(len)) / unitsPerFloor;
        const h = b.floors * floorHeight;
        for (const e of edges) {
          const k = Math.round(len(e) / w);
          for (let j = 1; j < k; j++) {
            const [x, y] = [e[0][0] + ((e[1][0] - e[0][0]) * j) / k - cx, e[0][1] + ((e[1][1] - e[0][1]) * j) / k - cy];
            pts.push(new THREE.Vector3(x, 0, -y), new THREE.Vector3(x, h, -y));
          }
        }
      }
      scene.add(new THREE.LineSegments(new THREE.BufferGeometry().setFromPoints(pts), lineMat));
    }

    const ctl = new OrbitControls(cam, r.domElement);
    ctl.target.set(0, top / 3, 0);
    // 방위표: 카메라 방위각만큼 시계 방향으로 돌리면 화면에서 북쪽(-z)을 가리킨다. 아이콘은 원래 45° 기울어 있어 그만큼 뺀다.
    const turn = () => { if (north.current) north.current.style.transform = `rotate(${ctl.getAzimuthalAngle() - Math.PI / 4}rad)`; };
    const me = { apply: (pos: THREE.Vector3, target: THREE.Vector3) => { cam.position.copy(pos); ctl.target.copy(target); ctl.update(); } };
    link?.add(me);
    ctl.addEventListener("change", () => {
      turn();
      if (syncing || !link) return;
      syncing = true;
      for (const o of link) if (o !== me) o.apply(cam.position, ctl.target);
      syncing = false;
    });
    ctl.update();
    turn();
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
      link?.delete(me);
      ctl.dispose();
      r.dispose();
      host.removeChild(r.domElement);
    };
  }, [site, buildings, floorHeight, link, neighbors, ground, unitsPerFloor]);

  useEffect(() => { if (nbGroup.current) nbGroup.current.visible = showNb; }, [showNb]);

  const save = () => {
    const a = document.createElement("a");
    a.href = canvas.current!.toDataURL("image/png");
    a.download = `${name}.png`;
    a.click();
  };

  return (
    <div className="relative size-full">
      <div ref={el} role="img" aria-label={label} className="size-full" />
      <div className="absolute right-3 top-3 flex flex-col items-center gap-0.5 rounded-md bg-surface/90 px-2 py-1.5 text-xs font-semibold shadow-card" aria-hidden>
        <div ref={north}><Navigation className="size-4 fill-[var(--ml-site-boundary)] text-[var(--ml-site-boundary)]" /></div>N
      </div>
      <div className="absolute bottom-3 right-3 flex gap-2">
        {neighbors.length > 0 && (
          <button type="button" aria-pressed={showNb} onClick={() => setShowNb(!showNb)} aria-label={`${name} 주변 건물 보기`}
                  className={`rounded-md px-2 py-1.5 text-xs shadow-card focus-visible:outline-2 focus-visible:outline-accent ${showNb ? "bg-accent font-semibold text-on-accent" : "bg-surface/90 text-muted hover:text-fg"}`}>
            주변 건물 {neighbors.length}동
          </button>
        )}
        <button type="button" onClick={save} aria-label={`${name} 이미지 저장`}
                className="inline-flex items-center gap-1 rounded-md bg-surface/90 px-2 py-1.5 text-xs shadow-card hover:text-accent focus-visible:outline-2 focus-visible:outline-accent">
          <Camera className="size-4" aria-hidden />이미지 저장
        </button>
      </div>
    </div>
  );
}
