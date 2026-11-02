// 공동주택 주차대수 기준: 주택건설기준 등에 관한 규정 제27조제1항제1호(2026. 9. 8 시행) + 그것을 강화한 지자체 조례.
// a85·aOver: 전용 85㎡ 이하·초과 주택의 '전용면적 합계 몇 ㎡당 1대', unit·unitSmall: 세대당 최소 대수(60㎡ 초과·이하),
// f·fSmall: 설치기준 강화 배율(60㎡ 초과·이하). 엔진이 같은 키로 계산한다(masslab_engine.parking).
export type ParkingRule = { a85: number; aOver: number; unit: number; unitSmall: number; f: number; fSmall: number; label: string; source?: string; url?: string; notes: string[] };

const TIERS = {
  가: { a85: 75, aOver: 65, label: "규정 제27조 가목(특별시)" },
  나: { a85: 85, aOver: 70, label: "규정 제27조 나목(광역시·특별자치시·수도권 시)" },
  다: { a85: 95, aOver: 75, label: "규정 제27조 다목(그 밖의 시·수도권 군)" },
  라: { a85: 110, aOver: 85, label: "규정 제27조 라목(그 밖의 지역)" },
} as const;

type Ord = Partial<Pick<ParkingRule, "a85" | "aOver" | "unit" | "unitSmall" | "f" | "fSmall">> & { source: string; seq: string; note?: string; apply?: false };

// 법령정보 OPEN API 로 원문을 읽어 확인한 조례만 넣는다(2026-11-02). 일반 공동주택(제1호) 기준만. 도시형 생활주택 조항은 다루지 않는다.
const ORD: Record<string, Ord> = {
  "경상북도 경산시": { a85: 80, aOver: 65, unit: 1.2, unitSmall: 1.05, source: "경산시 주택 조례 제3조 (2025. 11. 14 시행)", seq: "2086549" },
  "경기도 구리시": { aOver: 70 / 1.2, unit: 1.2, unitSmall: 1, source: "구리시 주택 조례 제53조 (2025. 4. 29 시행)", seq: "2032515" },
  "경기도 수원시": { unit: 1.4, unitSmall: 1.2, source: "수원시 주택 조례 제5조의2 (2026. 4. 28 시행)", seq: "2126287" },
  "경기도 안성시": { unit: 1.2, unitSmall: 1, source: "안성시 주택 조례 제3조 (2026. 4. 10 시행)", seq: "2121077" },
  "경기도 이천시": { unit: 1.4, unitSmall: 1.2, source: "이천시 주택 조례 제66조 (2026. 2. 27 시행)", seq: "2113191" },
  "전북특별자치도 정읍시": { f: 1.2, fSmall: 1.5, source: "정읍시 주택 조례 제26조 (2024. 11. 1 시행)", seq: "1981083" },
  "전남광주통합특별시 광양시": { unit: 1, unitSmall: 1, source: "광양시 주차장 조례 제11조 (2024. 11. 1 시행)", seq: "1988175",
    note: "연면적 200㎡ 이상·4세대 이상이면 세대당 1대와 규정 기준 중 많은 대수" },
  "경기도 남양주시": { apply: false, source: "남양주시 주택 조례 제4조 (2025. 12. 29 시행)", seq: "2099097",
    note: "공공주택지구 안이면 60㎡ 이하 세대당 1.05대, 60~85㎡ 1.2대, 85㎡ 초과 70㎡당 1.2대. 지구 여부를 판정하지 않아 반영하지 않았습니다." },
  "전남광주통합특별시 영광군": { apply: false, source: "영광군 주차장 설치 및 관리운영 조례 제12조의2 (2026. 8. 10 시행)", seq: "2160207",
    note: "기준이 별표 2에 있어 확인하지 못했습니다. 반영하지 않았습니다." },
};

// 주소 앞부분으로 지역 구분. 수도권 = 서울·인천·경기(수도권정비계획법 제2조).
function tier(address: string): { t: keyof typeof TIERS; note?: string } {
  const [sido, sgg = ""] = address.split(" ");
  if (sido === "서울특별시") return { t: "가" };
  if (sido.endsWith("광역시") || sido === "세종특별자치시") return { t: "나" };
  if (sido === "경기도") return { t: sgg.endsWith("군") ? "다" : "나" };
  if (sido === "전남광주통합특별시") {
    // 가정: 통합특별시가 표의 어느 구분에 드는지 원문으로 확인하지 못해, 통합 전 구분(광주광역시 자치구 = 광역시)을 쓴다.
    return { t: sgg.endsWith("구") ? "나" : sgg.endsWith("군") ? "라" : "다", note: "전남광주통합특별시의 규정 제27조 지역 구분은 확인 필요(통합 전 구분으로 계산)" };
  }
  return { t: sgg.endsWith("군") ? "라" : "다" };
}

export function parkingRule(address: string): ParkingRule {
  const { t, note } = tier(address);
  const base = TIERS[t];
  const key = Object.keys(ORD).find((k) => address.startsWith(k + " "));
  const o = key ? ORD[key] : undefined;
  const use = o && o.apply !== false ? o : undefined;
  return {
    a85: use?.a85 ?? base.a85, aOver: use?.aOver ?? base.aOver,
    unit: use?.unit ?? 1, unitSmall: use?.unitSmall ?? 0.7, f: use?.f ?? 1, fSmall: use?.fSmall ?? 1,
    label: use ? `${base.label} + ${use.source}` : base.label,
    source: o?.source, url: o && `https://www.law.go.kr/ordinInfoP.do?ordinSeq=${o.seq}`,
    notes: [note, o?.note && `${o.source}: ${o.note}`].filter((x): x is string => !!x),
  };
}
