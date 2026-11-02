"use client";
import { getSunUnits } from "./data";
import { cadastralDxf, dxf } from "./dxf";
import { INFO_FIELDS, KINDS, SHAPES, type Project, type Result } from "./types";
import { xlsx } from "./xlsx";

// 결과 파일 내려받기(결과 화면·파일 화면에서 같이 쓴다). 모두 브라우저에서 만든다.
function save(blob: Blob, name: string) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  URL.revokeObjectURL(a.href);
}

// 건축개요 보고서: 입력 조건과 배치안별 지표를 한 시트에 담는다.
export function downloadReport(p: Project) {
  const s = p.site!, st = p.settings!;
  const rows: (string | number)[][] = [
    ["MASSLAB 건축개요 보고서"], ["프로젝트", p.name],
    ...Object.entries(INFO_FIELDS).flatMap(([k, label]) => (p.info[k as keyof typeof INFO_FIELDS] ? [[label, p.info[k as keyof typeof INFO_FIELDS]!]] : [])), ["대지위치", s.address], ["용도지역", s.zone], ["대지면적(㎡)", s.areaM2],
    ["건폐율·용적률 한도(%)", `${st.bcr} · ${st.far}`], ["층수", `${st.minFloors}~${st.maxFloors}`], ["건물종류", KINDS[st.buildingKind]], ["공사비 단가(만원/㎡)", p.results[0]?.metrics?.cost_per_m2 ?? 260], ["주차 기준", p.results[0]?.metrics?.parking_rule ?? "규정 제27조 가목(특별시)"],
    ["세대타입", st.unitMix.map((m) => `${m.area}㎡ ${m.ratio}%`).join(", ")], [],
    ["안", "건물종류", "동타입", "용적률(%)", "건폐율(%)", "용적률산정용연면적(㎡)", "건축면적(㎡)", "건물수", "최고층수", "최고높이(m)",
     "총 세대수", "총 주차대수", "추정공사비(천원)", "실사용대지면적(㎡)", "평균 일조시간(동지)", "일조 2시간 미만(%)", "평균 조망 점수", "세대 구성"],
    ...p.results.map((r) => [r.idx, KINDS[r.building_type] ?? "아파트", r.shape ? SHAPES[r.shape] : "판상 I형", r.far, r.bcr, r.gfa_m2, r.footprint_m2,
      r.building_count, r.floors, r.height, r.households, r.metrics?.parking ?? "", r.metrics?.cost_kkrw ?? "", r.metrics?.net_site_area_m2 ?? "", r.metrics?.sun_avg_h ?? "", r.metrics?.sun_lt2_pct ?? "", r.metrics?.view_avg ?? "",
      r.metrics?.mix.map((m) => `${m.area}㎡ ${m.count}`).join(", ") ?? ""]),
    [], ["공공데이터와 일반 법규로 계산한 참고 자료입니다. 건폐율·용적률 한도는 입력값(기본값: 지자체 도시계획 조례)이며, 지구단위계획은 반영하지 않았습니다."],
  ];
  save(xlsx(rows, "건축개요"), `MASSLAB_${p.no}_건축개요.xlsx`);
}

export async function fetchCadastral(ring: [number, number][]) {
  const r = await fetch("/api/geo/cadastral", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ring }) });
  const j = await r.json();
  if (!r.ok) throw new Error(j.error ?? "지적도를 받지 못했습니다.");
  return j as { parcels: { jibun: string; coords: [number, number][] }[]; truncated: boolean };
}

// 연속지적도 DXF. 필지가 너무 많아 일부만 받았으면 truncated 를 돌려준다(화면에서 알린다).
export async function downloadCadastral(p: Project) {
  const j = await fetchCadastral(p.site!.ring);
  save(new Blob([cadastralDxf(p.site!, j.parcels)], { type: "application/dxf" }), `MASSLAB_${p.no}_연속지적도.dxf`);
  return { count: j.parcels.length, truncated: j.truncated };
}

export function downloadDxf(p: Project, r: Result) {
  save(new Blob([dxf(p.site!, r)], { type: "application/dxf" }), `MASSLAB_${p.no}_${r.idx}안_배치도.dxf`);
}

// 세대별 일조·조망: 동지 08~16시 합계, 09~15시 최장 연속 시간, 조망 점수. 동 번호는 3D·DXF 와 같다.
export async function downloadSunUnits(p: Project, r: Result) {
  const units = await getSunUnits(r.id);
  save(xlsx([
    [`${p.name} ${r.idx}안 세대별 일조·조망 (동지, 진태양시)`], [],
    ["동", "층", "호(남향 벽 왼쪽부터)", "08~16시 합계(시간)", "09~15시 최장 연속(시간)", "연속 2시간 이상", "조망 점수(0~100)"],
    ...units.map(([b, f, u, h, run, view]) => [b, f, u, h, run, run >= 2 ? "O" : "X", view ?? ""]),
    [], ["대지 밖 기존 건물은 GIS건물통합정보의 높이(없으면 지상층수 × 3.3m)로 반영했습니다. 지형은 반영하지 않았습니다."],
    ["조망 점수: 창 앞 ±60° 13방향 중 100m 안에서 창보다 높은 건물에 가리지 않은 방향의 비율."],
  ], "세대별 일조"), `MASSLAB_${p.no}_${r.idx}안_세대별일조.xlsx`);
}
