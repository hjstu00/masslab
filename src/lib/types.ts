import type { LayoutRank, LayoutRules } from "./layoutkit";
export type ProjectType = "AI" | "DESIGNER" | "PLANNING";
export type ProjectStatus = "draft" | "analyzing" | "done" | "needs_check" | "failed";

export type Site = {
  pnus: string[]; // 합필이면 여러 개
  address: string;
  ring: [number, number][]; // 경위도 (EPSG:4326), 지도 표시용
  local: [number, number][]; // EPSG:5179 미터, 계산용
  areaM2: number;
  zone: string;
  roads: number[]; // 변 i(local[i]→local[i+1])에 붙은 도로 폭(m). 0 = 도로 아님
  restricted: [number, number][][]; // 배치제한영역 외곽선들(EPSG:5179)
  openSpaces: [number, number][][]; // 인접공지영역(대지에 붙은 공원·광장 등, EPSG:5179). 인접대지경계선을 그 너머로 옮긴다
  neighbors: Neighbor[]; // 주변 기존 건물(계산할 때 브이월드에서 받아 둔다)
  keywords: string[]; // 토지이용계획: 용도구역·지구단위계획구역 이름
  ground: Ground[]; // 주변 지면(공원·수면·도로 필지), 3D 표시용
  terrain?: Terrain | null; // 경사대지(M2-31): 없으면 평지
};
// 꼭짓점별 지반고(m, local[i] 와 같은 순서, 빈 값 null = 다른 꼭짓점에서 보간)와 인접대지 평균 지반고(null = 대지와 같음)
export type Terrain = { levels: (number | null)[]; adj: number | null };
export type Ground = { coords: [number, number][]; kind: "park" | "water" | "road" };
export type Neighbor = { coords: [number, number][]; height: number; source?: "height" | "floors" }; // source: 실제 높이 / 층수 추정

export const SHAPES = {
  slab_I: "판상 I형", slab_L: "판상 L형", tower_T: "타워 T형", tower_Y: "타워 Y형", corridor_I: "복도식 I형", corridor_L: "복도식 L형",
} as const;
export type Shape = keyof typeof SHAPES;
export const KINDS = { auto: "추천", apartment: "아파트", multi_family: "다세대주택", officetel: "오피스텔" } as const;
export type BuildingKind = keyof typeof KINDS;

export type Settings = {
  bcr: number;
  far: number;
  minFloors: number;
  maxFloors: number;
  floorHeight: number;
  setback: number;
  spacingRatio: number;
  sideGap: number;
  costPerM2: number; // 공사비 단가(만원/㎡)
  northSunlight: boolean;
  buildingKind: BuildingKind;
  shapes: { shape: Shape; unitsPerFloor: number }[];
  sunlightSouth: boolean; // 정남방향 기준(정비구역 등, 건축법 제61조 제3항). northSunlight 가 켜져 있을 때만 쓴다
  customPlans: CustomPlan[]; // 나의 동평면(CAD·자료함·디자인키트, 최대 MAX_CUSTOM 개). 기본 동타입과 함께 하나씩 배치해 본다
  unitMix: { area: number; ratio: number }[]; // 비율 합계 100
  // 배치 키트에서 고른 전략(규칙째 저장)과 조망 대상 변 번호(M2-48). 없으면 null(기본 계산만)
  layoutKit: LayoutKitPick | null;
};
export type StoredStrategy = { id: string; name: string; firm: string; rules: LayoutRules; rank: LayoutRank };
export type LayoutKitPick = { strategies: StoredStrategy[]; viewEdges: number[] };

export type Building = { coords: [number, number][]; floors: number; shape?: Shape; ground?: number }; // ground: 경사대지의 동 지반고(m)

export type Metrics = {
  site_area_m2: number;
  net_site_area_m2: number;
  parking: number;
  cost_kkrw: number;
  cost_per_m2?: number; // 계산에 쓴 공사비 단가(만원/㎡, M2-12 부터)
  parking_rule?: string; // 주차대수 기준(지역 구분 + 조례, M2-13 부터)
  checks?: string[]; // 배치안 검토(PLANNING)의 기준 위반 목록. 빈 배열이면 위반 없음
  layout_import?: boolean; // CAD 에서 불러온 배치안(또는 층수를 고친 결과 안)을 평가한 결과
  terrain?: { site: number; adj: number; ref_north: number; ref_light: number }; // 경사대지 기준면(M2-31)
  terrain_notes?: string[]; // 둘레 고저차 3m 초과 동 안내
  units_given?: boolean; // 동마다 층당 세대수를 받아 센 결과(M2-30). 없으면 세대수는 바닥면적으로 근사
  min_floors: number;
  avg_floors: number;
  floor_height: number;
  units_per_floor: number;
  shape_name?: string; // 나의 동평면 이름(M2-34)
  mix: { area: number; count: number }[];
  sun_avg_h?: number; // 동지 08~16시 평균 일조시간(M2-5 부터)
  sun_lt2_pct?: number; // 09~15시 연속 2시간 미만 세대 비율(%)
  view_avg?: number; // 평균 조망 점수(0~100, M2-8 부터)
  strategy?: { id: string; name: string; firm: string }; // 배치 키트 전략으로 만든 안(M2-48)
  strategy_notes?: string[]; // 조망 변이 없어 대체값을 쓴 이유 등
  view_target_pct?: number; // 조망 세대 비율(%): 조망 대상 변을 고른 경우
};

export type Result = {
  id: string;
  idx: number;
  shape?: Shape;
  building_type: Exclude<BuildingKind, "auto">;
  metrics?: Metrics; // M1 결과에는 없다
  angle: number;
  floors: number;
  height: number;
  building_count: number;
  footprint_m2: number;
  gfa_m2: number;
  far: number;
  bcr: number;
  households: number;
  buildings: Building[];
};

export type Project = {
  id: string;
  no: number;
  type: ProjectType;
  status: ProjectStatus;
  name: string;
  memo: string;
  info: ProjectInfo;
  favorite: boolean;
  deletedAt?: string; // 있으면 휴지통
  site: Site | null;
  settings: Settings | null;
  results: Result[];
  statusReason?: string;
  createdAt: string;
  updatedAt: string;
  analysisRequestedAt?: string;
  analysisStartedAt?: string;
  analysisDoneAt?: string;
};

// 프로젝트 정보(결과 화면 표). 값은 모두 100자 이내 글자.
export const INFO_FIELDS = { client: "발주처", clientContact: "발주담당자", author: "작성자", authorPhone: "작성자연락처",
  stage: "건축설계단계", office: "건축설계사무소", builder: "시공사" } as const;
export const DESIGN_STAGES = ["기획설계", "계획설계", "중간설계", "실시설계"] as const;
export type ProjectInfo = Partial<Record<keyof typeof INFO_FIELDS, string>>;

export type CustomPlan = { coords: [number, number][]; unitsPerFloor: number; name: string }; // 원점 중심·장축 = x, m
// 결과에 쓰는 동타입 이름: 기본 6종 + 나의 동평면
export const SHAPE_NAMES: Record<string, string> = { ...SHAPES, custom: "나의 동평면" };
export const MAX_CUSTOM = 6; // 엔진 MAX_CUSTOM 과 같게. 동타입 id 는 custom, custom2 … custom6
/** 결과의 동타입 이름. 나의 동평면은 엔진이 metrics.shape_name 에 그 평면 이름을 남긴다(M2-34) */
export const shapeName = (r: { shape?: string; metrics?: { shape_name?: string } }) =>
  r.metrics?.shape_name ?? SHAPE_NAMES[r.shape ?? ""] ?? (r.shape?.startsWith("custom") ? "나의 동평면" : r.shape ?? "");

// CAD 자료함(파일 관리)
export const CAD_KINDS = { unit_plan: "나의 동평면", site: "나의 사업영역", layout: "내 배치안" } as const;
export type CadKind = keyof typeof CAD_KINDS;
export type CadFile =
  | { id: string; kind: "unit_plan"; name: string; createdAt: string; data: { coords: [number, number][]; unitsPerFloor: number } }
  | { id: string; kind: "site"; name: string; createdAt: string; data: { local: [number, number][] } }
  | { id: string; kind: "layout"; name: string; createdAt: string; data: { buildings: { coords: [number, number][]; floors: number }[] } };
