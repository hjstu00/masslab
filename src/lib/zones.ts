import { spacingOrdinance, ZONE_USE } from "./law";
import ORD from "./ordinances.json";
import type { Settings } from "./types";

type Limit = { v: number; apt?: number; note?: string };
type Ordinance = { name: string; seq: string; effective: string; bcr_article?: string; far_article?: string; old?: string;
  bcr: Record<string, Limit>; far: Record<string, Limit> };

/** 주소에 맞는 지자체 도시계획 조례의 한도(서울·부산·경기 31개 시군, scripts/fetch_ordinances.py 로 원문에서 만든 표).
 *  공동주택 값이 따로 있으면 그 값을 쓴다. 표에 없는 지역·용도지역은 null(시행령 상한을 쓴다). */
export function ordinanceLimit(address: string, zone: string) {
  // 가장 긴 접두어: '인천광역시 강화군' 처럼 군 조례가 따로 있으면 광역시 조례보다 앞선다
  const key = Object.keys(ORD).filter((k) => address.startsWith(k + " ")).sort((a, b) => b.length - a.length)[0];
  if (!key) return null;
  const o = (ORD as Record<string, Ordinance>)[key];
  const b = o.bcr[zone], f = o.far[zone];
  if (!b && !f) return null;
  return {
    bcr: b ? (b.apt ?? b.v) : undefined, far: f ? (f.apt ?? f.v) : undefined,
    source: `${o.name} ${[b && o.bcr_article, f && o.far_article].filter(Boolean).join("·")} (${o.effective} 시행)`,
    notes: [o.old, b?.note && `건폐율: ${b.note}`, f?.note && `용적률: ${f.note}`].filter((x): x is string => !!x),
    url: `https://www.law.go.kr/ordinInfoP.do?ordinSeq=${o.seq}`,
  };
}

// 조례 단서에 나오는 구역 이름 중 토지이용계획(브이월드 용도지구·구역, 지구단위계획 이름)으로 알 수 있는 것.
// 서울도심처럼 도면으로만 정한 구역, 시장정비사업구역·산업단지처럼 토지이용계획 응답에 없는 구역은 판정하지 않는다.
const PROVISO_TERMS = ["지구단위계획", "자연취락지구", "취락지구", "방화지구", "성장관리계획", "택지개발", "도시개발구역", "정비구역", "고도지구", "경관지구", "역사문화환경보존지역"];

/** 이 용도지역의 조례 단서 전부. matched = 대지의 토지이용계획에 단서의 구역 이름이 있음(term).
 *  자동 판정 못 하는 단서(서울도심 등)는 matched=false 로 돌려줘 사용자가 직접 고르게 한다. 퍼센트가 하나뿐이면 pct. */
export function ordinanceProvisos(address: string, zone: string, keywords: string[]) {
  const key = Object.keys(ORD).filter((k) => address.startsWith(k + " ")).sort((a, b) => b.length - a.length)[0];
  if (!key) return [];
  const o = (ORD as Record<string, Ordinance>)[key];
  const have = keywords.map((k) => k.replace(/\s/g, ""));
  return (["bcr", "far"] as const).flatMap((kind) => {
    const note = o[kind][zone]?.note;
    if (!note) return [];
    const term = PROVISO_TERMS.find((t) => note.replace(/\s/g, "").includes(t) && have.some((k) => k.includes(t)));
    const pcts = [...note.matchAll(/([\d,]+(?:\.\d+)?)\s*퍼센트/g)].map((m) => Number(m[1].replace(/,/g, "")));
    return [{ kind, label: kind === "bcr" ? "건폐율" : "용적률", term, matched: !!term, note, pct: pcts.length === 1 ? pcts[0] : undefined }];
  });
}

// 국토계획법 시행령 제84·85조 상한(%). 실제 한도는 지자체 조례가 더 낮을 수 있어 사용자가 고칠 수 있게 둔다.
// 키는 브이월드 용도지역(LT_C_UQ111) uname 값과 같다.
export const ZONES: Record<string, { bcr: number; far: number }> = {
  제1종전용주거지역: { bcr: 50, far: 100 },
  제2종전용주거지역: { bcr: 50, far: 150 },
  제1종일반주거지역: { bcr: 60, far: 200 },
  제2종일반주거지역: { bcr: 60, far: 250 },
  제3종일반주거지역: { bcr: 50, far: 300 },
  준주거지역: { bcr: 70, far: 500 },
  중심상업지역: { bcr: 90, far: 1500 },
  일반상업지역: { bcr: 80, far: 1300 },
  근린상업지역: { bcr: 70, far: 900 },
  유통상업지역: { bcr: 80, far: 1100 },
  전용공업지역: { bcr: 70, far: 300 },
  일반공업지역: { bcr: 70, far: 350 },
  준공업지역: { bcr: 70, far: 400 },
  보전녹지지역: { bcr: 20, far: 80 },
  생산녹지지역: { bcr: 20, far: 100 },
  자연녹지지역: { bcr: 20, far: 100 },
  // 관리·농림·자연환경보전지역(M2-47, 시행령 제84조 제1항 제17~21호·제85조 제1항 제17~21호, 2026. 9. 18 시행 원문 확인)
  보전관리지역: { bcr: 20, far: 80 },
  생산관리지역: { bcr: 20, far: 80 },
  계획관리지역: { bcr: 40, far: 100 },
  농림지역: { bcr: 20, far: 80 },
  자연환경보전지역: { bcr: 20, far: 80 },
};

/** 아파트(5개 층 이상)가 안 되는 지역: 4층 이하 */
export const zoneMaxFloors = (zone: string) => (ZONE_USE[zone] && ZONE_USE[zone].housing !== "mixed" && ZONE_USE[zone].housing !== "ordinance" ? 4 : undefined);

export function defaultSettings(zone: string, address = ""): Settings {
  const z = ZONES[zone] ?? ZONES["제2종일반주거지역"];
  const o = ordinanceLimit(address, zone);
  const cap = zoneMaxFloors(zone);
  return {
    bcr: o?.bcr ?? z.bcr,
    far: o?.far ?? z.far,
    minFloors: cap ? 1 : 5,
    maxFloors: cap ?? 25,
    floorHeight: 2.8,
    setback: 3,
    // 일반·중심상업지역은 일조·인동간격 규정 적용 제외(건축법 제61조, 해설 자료 기준. 원문 확인 필요).
    // 인동간격: 원문을 확인한 건축조례가 있으면 그 값(서울 0.5H), 없으면 0.8H(마스터가이드 통상값, 법정 최소 0.5H)
    spacingRatio: zone === "일반상업지역" || zone === "중심상업지역" ? 0 : spacingOrdinance(address)?.ratio ?? 0.8,
    sideGap: 8,
    costPerM2: 260,
    northSunlight: zone.includes("주거") && !zone.startsWith("준주거"),
    buildingKind: "auto",
    shapes: [{ shape: "slab_I", unitsPerFloor: 4 }],
    sunlightSouth: false,
    customPlans: [],
    unitMix: [{ area: 59, ratio: 50 }, { area: 84, ratio: 50 }],
    layoutKit: null,
  };
}
