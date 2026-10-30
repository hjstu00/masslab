export type ProjectType = "AI" | "DESIGNER" | "PLANNING";
export type ProjectStatus = "draft" | "analyzing" | "done" | "needs_check" | "failed";

export type Site = {
  pnu: string;
  address: string;
  ring: [number, number][]; // 경위도 (EPSG:4326), 지도 표시용
  local: [number, number][]; // EPSG:5179 미터, 계산용
  areaM2: number;
  zone: string;
};

export type Settings = {
  bcr: number;
  far: number;
  minFloors: number;
  maxFloors: number;
  floorHeight: number;
  setback: number;
  spacingRatio: number;
  sideGap: number;
  unitArea: number;
  unitsPerFloor: number;
  northSunlight: boolean;
};

export type Building = { coords: [number, number][]; floors: number };

export type Result = {
  idx: number;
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
  site: Site | null;
  settings: Settings | null;
  results: Result[];
  statusReason?: string;
  createdAt: string;
  updatedAt: string;
  analysisStartedAt?: string;
  analysisDoneAt?: string;
};
