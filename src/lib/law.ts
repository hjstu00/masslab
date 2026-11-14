// 위치(시·도, 용도지역, 토지이용계획)와 배치안 규모(세대수·층수)로 따지는 공동주택 법규 검토(M2-34).
// 수치는 볼트 위키 `2. Wiki/01_Program/02_MASSLAB/` 에 정리하고 법령정보 OPEN API 원문과 대조한 것만 쓴다(2026-11-04).
// 엔진이 배치에 직접 넣는 것(정북일조·채광사선·인동거리·주차)은 여기서 다시 계산하지 않는다.
import type { Project, Result } from "./types";

export type LawCheck = { title: string; status: "ok" | "warn" | "info"; text: string; basis: string };

const seoul = (address: string) => address.startsWith("서울특별시");

/** 용도지역별 공동주택 건축제한(M2-47): 국토계획법 시행령 제71조·별표 2~22(2026. 9. 18 시행, 2026-11-14 원문 확인).
 *  housing: none = 공동주택 불가, low = 아파트 불가(연립·다세대만), mixed = 주상복합만, ordinance = 조례로 금지할 수 있음.
 *  floors: 법정 층수 상한(조례로 더 낮출 수 있음). 엔진 engine/masslab_engine.py 의 ZONE_USE 와 같이 고친다. */
export type ZoneUse = { housing: "none" | "low" | "mixed" | "ordinance"; floors?: number; table: number; text: string };
export const ZONE_USE: Record<string, ZoneUse> = {
  제1종전용주거지역: { housing: "low", table: 2, text: "공동주택은 도시·군계획조례가 정하면 연립·다세대주택만 지을 수 있습니다(아파트 불가)." },
  제1종일반주거지역: { housing: "low", floors: 4, table: 4, text: "4층 이하(단지형 연립·다세대는 1층 필로티 주차 등이면 5층)만, 공동주택 중 아파트는 지을 수 없습니다." },
  중심상업지역: { housing: "mixed", table: 8, text: "공동주택은 주거 외 용도와 복합해 공동주택 부분이 연면적의 90%(조례로 더 낮게 정할 수 있음) 미만인 것, 전용 60㎡ 이하 도시형 생활주택만 지을 수 있습니다." },
  일반상업지역: { housing: "ordinance", table: 9, text: "주상복합(공동주택 부분 연면적 90% 미만)이 아닌 공동주택은 도시·군계획조례로 금지할 수 있습니다." },
  근린상업지역: { housing: "ordinance", table: 10, text: "주상복합(공동주택 부분 연면적 90% 미만)이 아닌 공동주택은 도시·군계획조례로 금지할 수 있습니다." },
  유통상업지역: { housing: "none", table: 11, text: "공동주택을 지을 수 없습니다." },
  전용공업지역: { housing: "none", table: 12, text: "공동주택은 조례로 기숙사만 지을 수 있습니다." },
  일반공업지역: { housing: "none", table: 13, text: "공동주택은 조례로 기숙사만 지을 수 있습니다." },
  준공업지역: { housing: "ordinance", table: 14, text: "공동주택(기숙사 제외)은 도시·군계획조례로 금지할 수 있습니다." },
  보전녹지지역: { housing: "none", floors: 4, table: 15, text: "4층 이하만, 공동주택은 지을 수 없습니다." },
  생산녹지지역: { housing: "low", floors: 4, table: 16, text: "4층 이하만, 공동주택은 조례가 정하면 아파트를 뺀 것만 지을 수 있습니다." },
  자연녹지지역: { housing: "low", floors: 4, table: 17, text: "4층 이하만, 공동주택은 조례가 정하면 아파트를 뺀 것만 지을 수 있습니다." },
  보전관리지역: { housing: "none", floors: 4, table: 18, text: "4층 이하만, 공동주택은 지을 수 없습니다." },
  생산관리지역: { housing: "low", floors: 4, table: 19, text: "4층 이하만, 공동주택은 조례가 정하면 아파트를 뺀 것만 지을 수 있습니다." },
  계획관리지역: { housing: "low", floors: 4, table: 20, text: "4층을 넘는 건축물과 아파트는 지을 수 없고, 다른 공동주택도 조례로 금지할 수 있습니다." },
  농림지역: { housing: "none", table: 21, text: "공동주택을 지을 수 없습니다." },
  자연환경보전지역: { housing: "none", table: 22, text: "공동주택을 지을 수 없습니다." },
};

/** 건축조례의 인동간격(채광창 벽면 직각방향, 건축물 각 부분 높이의 배수). 원문을 확인한 조례만 넣는다. */
export function spacingOrdinance(address: string): { ratio: number; source: string } | null {
  // 제35조 제4항 제1호: 0.5배 이상. 제2호: 높은 동의 주된 개구부가 낮은 동을 향하면 낮은 동 높이의 0.5배 이상
  if (seoul(address)) return { ratio: 0.5, source: "서울특별시 건축 조례 제35조 제4항(2022. 10. 17 개정)" };
  return null;
}
export const SPACING_LAW = "건축법 시행령 제86조 제3항 제2호 가목: 0.5H 이상 범위에서 건축조례로 정함";

/** 토지이용계획에 정비구역이 있으면 정북 대신 정남방향 기준을 쓸 수 있다(건축법 제61조 제3항 제4호) */
export const inRedevelopmentZone = (keywords: string[]) => keywords.some((k) => k.includes("정비구역") && !k.includes("해제"));

// 진입도로(주택건설기준 등에 관한 규정 제25조 제1·3항): [세대수 미만, 1개일 때 폭, 2개 합계]
const ROAD: [number, number, number][] = [[300, 6, 10], [500, 8, 12], [1000, 12, 16], [2000, 15, 20], [Infinity, 20, 25]];

export function lawChecks(p: Project, r: Result): LawCheck[] {
  const site = p.site!, s = p.settings!;
  const hh = r.households;
  const out: LawCheck[] = [];

  // 0. 용도지역 건축제한(M2-47). '추천'은 엔진이 이 한도 안에서만 만들고, 건물종류를 직접 고른 안은 여기서 경고한다
  const zu = ZONE_USE[site.zone];
  if (zu) {
    const housing = r.building_type !== "officetel";
    const bad = (housing && zu.housing === "none") || (r.building_type === "apartment" && zu.housing === "low") || (!!zu.floors && r.floors > zu.floors);
    out.push({ title: "용도지역 건축제한", status: bad ? "warn" : "info",
      text: `${site.zone}: ${zu.text}${bad ? ` 이 안(${r.building_type === "apartment" ? "아파트" : r.building_type === "officetel" ? "오피스텔" : "다세대주택"} ${r.floors}층)은 지구단위계획 완화 같은 근거가 없으면 지을 수 없습니다.` : ""}${zu.housing === "mixed" ? " 계산은 주거만으로 했습니다." : ""}`,
      basis: `국토의 계획 및 이용에 관한 법률 시행령 제71조·별표 ${zu.table}` });
  }
  if (r.building_type === "officetel") {
    return [...out, { title: "주택 법규", status: "info", text: "오피스텔은 주택법·주택건설기준 규정 대상이 아니어서 진입도로·주민공동시설 검토를 하지 않았습니다. 주차대수는 공동주택과 같은 규정 제27조로 계산했습니다.", basis: "건축법 시행령 별표1 업무시설, 주차장법 시행령 별표1 제5호" }];
  }

  // 1. 진입도로
  const [, need1, need2] = ROAD.find(([lt]) => hh < lt)!;
  const roads = site.roads.filter((w) => w > 0).sort((a, b) => b - a);
  const two = roads.filter((w) => w >= 4).slice(0, 2);
  const sum2 = two.length === 2 ? two[0] + two[1] : 0;
  out.push(!roads.length
    ? { title: "진입도로 폭", status: "info", text: `${hh}세대면 기간도로에 접하는 폭 또는 진입도로 폭 ${need1}m 이상(진입도로 2개면 합계 ${need2}m)이 필요합니다. 인접도로 폭을 넣으면 확인합니다.`, basis: "주택건설기준 등에 관한 규정 제25조" }
    : roads[0] >= need1
      ? { title: "진입도로 폭", status: "ok", text: `${hh}세대 → ${need1}m 이상 필요, 인접도로 최대 ${roads[0]}m.`, basis: "주택건설기준 등에 관한 규정 제25조 제1항" }
      : sum2 >= need2
        ? { title: "진입도로 폭", status: "ok", text: `${hh}세대 → 1개면 ${need1}m, 2개면 합계 ${need2}m 이상. 4m 이상 도로 2개 합계 ${sum2}m(4~6m 도로는 기간도로까지 통행거리 200m 이내여야 함).`, basis: "주택건설기준 등에 관한 규정 제25조 제3항" }
        : { title: "진입도로 폭", status: "warn", text: `${hh}세대 → ${need1}m 이상(2개면 합계 ${need2}m) 필요한데 인접도로 최대 ${roads[0]}m${two.length === 2 ? `, 2개 합계 ${sum2}m` : ""}입니다. 진입도로를 넓히거나 세대수를 줄여야 합니다.`, basis: "주택건설기준 등에 관한 규정 제25조" });

  // 2. 주민공동시설 총량·필수 시설
  if (hh >= 100) {
    const base = hh < 1000 ? hh * 2.5 : 500 + hh * 2;
    const need = seoul(site.address) ? base * 1.25 : base;
    out.push({ title: "주민공동시설 총량", status: "info",
      text: `${Math.ceil(need).toLocaleString("ko-KR")}㎡ 이상(${hh < 1000 ? "세대수 × 2.5㎡" : "500㎡ + 세대수 × 2.0㎡"}${seoul(site.address) ? " × 1.25" : ""}). 시설별 전용 사용 면적의 합, 실외 시설은 부지 면적입니다. 조례로 1/4 범위에서 늘거나 줄 수 있습니다.`,
      basis: `주택건설기준 등에 관한 규정 제55조의2 제1항${seoul(site.address) ? ", 서울특별시 주택 조례 제8조의4(1.25배, 매뉴얼 기재·조례 원문 미대조)" : ""}` });
  }
  if (hh >= 150) {
    const f = hh >= 500 ? ["경로당", "어린이놀이터", "어린이집", "주민운동시설", "작은도서관", "다함께돌봄센터"]
      : hh >= 300 ? ["경로당", "어린이놀이터", "어린이집", ...(seoul(site.address) ? ["작은도서관"] : [])] : ["경로당", "어린이놀이터"];
    out.push({ title: "필수 주민공동시설", status: "info",
      text: `${f.join(", ")}${hh >= 2000 ? ". 유치원 대지 확보(규정 제52조)" : ""}. 단지 300m 안에 공공도서관이 있으면 작은도서관을 두지 않을 수 있습니다. 실외 놀이터는 인접대지경계선·단지 안 도로·주차장에서 3m 이상.`,
      basis: `규정 제55조의2 제3·4·8항${hh >= 2000 ? "·제52조" : ""}${seoul(site.address) && hh >= 300 && hh < 500 ? ", 서울 주택 조례(300세대 작은도서관)" : ""}` });
  }

  // 3. 국민주택규모 비율(재건축)
  const mix = r.metrics?.mix;
  if (mix?.length) {
    const total = mix.reduce((a, m) => a + m.count, 0);
    const small = mix.filter((m) => m.area <= 85).reduce((a, m) => a + m.count, 0);
    const pct = total ? (small / total) * 100 : 0;
    out.push({ title: "국민주택규모(전용 85㎡ 이하) 비율", status: pct >= 60 ? "ok" : "warn",
      text: `${pct.toFixed(1)}% (${small}/${total}세대). 재건축사업이면 60% 이상이어야 합니다(과밀억제권역에서 조합원 주택 면적·일반분양 85㎡ 이하 요건을 모두 갖추면 예외). 재건축이 아니면 해당 없습니다.`,
      basis: "도시정비법 제10조, 시행령 제9조(60% 이하 범위), 국토교통부 고시 제2024-26호 제5조(60%)" });
  }

  // 4. 승강기
  const f = r.floors, h = r.height;
  if (f >= 6) {
    const items = ["계단실마다 6인승 이상 승용승강기"];
    if (f >= 22) items.push("22층 이상이면서 계단실 한 층 3세대 이상이면 계단실마다 2대");
    if (f >= 10) items.push("승용승강기를 비상용 구조로", "화물용승강기(1.35m × 1.6m 이상, 승용 겸용 가능)");
    if (h > 31) items.push("높이 31m 초과: 비상용승강기(31m 넘는 층 최대 바닥면적 1,500㎡ 이하 1대)");
    if (f >= 30 || h >= 120) items.push("고층건축물: 승용 중 1대 이상 피난용(승강장 1대당 6㎡ 이상)");
    out.push({ title: "승강기", status: "info", text: `${f}층·${h}m: ${items.join(" · ")}.`, basis: "주택건설기준 규정 제15조, 규칙 제4조, 건축법 제64조·시행령 제90·91조" });
  }

  // 5. 규모에 따라 붙는 것
  const more: string[] = [];
  if (hh >= 300) more.push("학교용지부담금 대상(공동주택 분양가격 × 4/1,000, 재건축·재개발로 세대수가 늘지 않으면 제외)");
  if (hh >= 500) more.push("단지 안 도로에 어린이 안전보호구역 1곳 이상");
  if (hh >= 1000) more.push("장수명 주택 인증 일반 등급 이상(인증 시 건폐율·용적률 115% 이내 완화 가능)");
  if (more.length) out.push({ title: "세대수에 따라 붙는 것", status: "info", text: more.join(" · ") + ".", basis: "학교용지 확보 등에 관한 특례법 제2·5조의2, 규정 제26조 제4항, 주택법 제38조·규정 제65조의2" });

  // 6. 일조 기준과 인동간격 근거(설정값이 조례·법정 최소보다 작으면 경고)
  const ord = spacingOrdinance(site.address);
  const min = ord?.ratio ?? 0.5;
  if (s.spacingRatio > 0 && s.spacingRatio < min) {
    out.push({ title: "인동간격", status: "warn", text: `설정 ${s.spacingRatio}H 가 ${ord ? "조례" : "법정"} 최소 ${min}H 보다 작습니다.`, basis: ord?.source ?? SPACING_LAW });
  }
  if (inRedevelopmentZone(site.keywords) && s.northSunlight && !s.sunlightSouth) {
    out.push({ title: "일조 기준 방향", status: "info", text: "이 대지는 정비구역입니다. 정북 대신 정남방향 인접대지경계선 기준으로 할 수 있습니다(높이는 허가권자 고시). 상세설정 기본설정에서 바꿀 수 있습니다.", basis: "건축법 제61조 제3항" });
  }
  return out;
}
