"use client";
import { parkingRule } from "./parking";
import { supabase } from "./supabase/client";
import { CAD, DATA, NOTICE, type Signal } from "./use-store";
import type { CadFile, CadKind, Metrics, Project, ProjectInfo, ProjectType, Result, Settings, Site } from "./types";

// 화면이 쓰는 데이터 함수. 저장소는 Supabase(RLS 로 본인 것만 보임).
export const emit = () => window.dispatchEvent(new Event(DATA));
// 알림·자료함은 프로젝트 저장으로 바뀌지 않으므로 따로 알린다(M2-40: 쓰기마다 알림을 1.83번, 자료함을 1.29번 다시 읽었다)
const signal = (s: Signal) => window.dispatchEvent(new Event(s));

function must<T>({ data, error }: { data: T; error: { message: string } | null }): T {
  if (error) throw new Error(error.message);
  return data;
}
const one = <T,>(x: T | T[] | null | undefined): T | undefined => (Array.isArray(x) ? x[0] : (x ?? undefined));

// ---------- 인증 ----------
export async function getUser() {
  const { data } = await supabase.auth.getUser();
  return data.user ? { email: data.user.email ?? "" } : null;
}
export async function signIn(email: string, password: string) {
  const { error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) throw new Error(error.message === "Invalid login credentials" ? "이메일 또는 비밀번호가 맞지 않습니다." : error.message);
}

// ---------- 프로젝트 ----------
// 목록(LIST_COLS)은 주변 건물·지면(neighbors·ground, 최대 수천 개 도형)을 읽지 않는다. 프로젝트가 쌓이면 목록 쿼리가
// DB 시간 제한(statement timeout)에 걸려 500 이 났다(2026-11-03 전체 테스트). 대지를 저장하는 곳은 모두 getProject 로 받은 전체 자료를 쓴다.
const projectCols = (heavy: boolean) => `id,no,type,status,name,memo,info,favorite,deleted_at,created_at,updated_at,
  sites(pnus,address,zone,ring,local,area_m2,roads,restricted,open_spaces,keywords,terrain${heavy ? ",neighbors,ground" : ""}),
  design_settings(bcr,far,min_floors,max_floors,floor_height_m,site_setback_m,building_spacing,side_gap_m,cost_per_m2_manwon,custom_plan,north_sunlight,sunlight_south,building_kind,layout_kit),
  building_types(shape,units_per_floor), unit_mixes(area_m2,ratio),
  runs(status,error,started_at,finished_at,created_at,
    results(id,idx,building_type,shape,far,bcr,far_gfa_m2,footprint_m2,households,building_count,max_floors,max_height_m,layout,metrics))`;
const PROJECT_COLS = projectCols(true), LIST_COLS = projectCols(false);

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function toProject(p: Row): Project {
  const s = one(p.sites), d = one(p.design_settings);
  const run = [...(p.runs ?? [])].sort((a: Row, b: Row) => b.created_at.localeCompare(a.created_at))[0];
  const site: Site | null = s ? { pnus: s.pnus, address: s.address, zone: s.zone, ring: s.ring, local: s.local, areaM2: Number(s.area_m2),
    roads: s.roads?.length === s.local.length ? s.roads.map(Number) : s.local.map(() => 0), restricted: s.restricted ?? [], openSpaces: s.open_spaces ?? [], neighbors: s.neighbors ?? [], keywords: s.keywords ?? [], ground: s.ground ?? [], terrain: s.terrain?.levels?.length === s.local.length ? s.terrain : null } : null;
  const settings: Settings | null = d ? {
    bcr: Number(d.bcr), far: Number(d.far), minFloors: d.min_floors, maxFloors: d.max_floors,
    floorHeight: Number(d.floor_height_m), setback: Number(d.site_setback_m), spacingRatio: Number(d.building_spacing),
    sideGap: Number(d.side_gap_m), costPerM2: Number(d.cost_per_m2_manwon), customPlans: Array.isArray(d.custom_plan) ? d.custom_plan : d.custom_plan ? [d.custom_plan] : [], northSunlight: d.north_sunlight, sunlightSouth: !!d.sunlight_south, buildingKind: d.building_kind,
    layoutKit: d.layout_kit?.strategies?.length ? d.layout_kit : null,
    shapes: (p.building_types ?? []).map((t: Row) => ({ shape: t.shape, unitsPerFloor: t.units_per_floor })),
    unitMix: (p.unit_mixes ?? []).map((m: Row) => ({ area: Number(m.area_m2), ratio: Number(m.ratio) })).sort((a: { area: number }, b: { area: number }) => a.area - b.area),
  } : null;
  const results: Result[] = (run?.results ?? []).map((r: Row) => ({
    id: r.id, idx: r.idx, shape: r.shape ?? undefined, building_type: r.building_type, metrics: r.metrics?.mix ? r.metrics : undefined, angle: r.layout.angle, floors: r.max_floors, height: Number(r.max_height_m), building_count: r.building_count,
    footprint_m2: Number(r.footprint_m2), gfa_m2: Number(r.far_gfa_m2), far: Number(r.far), bcr: Number(r.bcr),
    households: r.households ?? 0, buildings: r.layout.buildings,
  })).sort((a: Result, b: Result) => a.idx - b.idx);
  return {
    id: p.id, no: p.no, type: p.type, status: p.status, name: p.name, memo: p.memo, info: p.info ?? {}, favorite: p.favorite, deletedAt: p.deleted_at ?? undefined, site, settings, results,
    statusReason: run?.error ?? undefined, createdAt: p.created_at, updatedAt: p.updated_at,
    analysisRequestedAt: run?.created_at ?? undefined, analysisStartedAt: run?.started_at ?? undefined, analysisDoneAt: run?.finished_at ?? undefined,
  };
}

export async function listProjects(trash = false) {
  // 프로젝트마다 마지막 계산(run) 하나만: 다시 계산할 때마다 쌓인 옛 결과까지 읽지 않는다
  const q = supabase.from("projects").select(LIST_COLS).order("created_at", { referencedTable: "runs", ascending: false }).limit(1, { referencedTable: "runs" });
  const rows = must(await (trash ? q.not("deleted_at", "is", null) : q.is("deleted_at", null)).order("created_at", { ascending: false }));
  return (rows as Row[]).map(toProject);
}
export async function getProject(id: string) {
  const row = must(await supabase.from("projects").select(PROJECT_COLS).eq("id", id)
    .order("created_at", { referencedTable: "runs", ascending: false }).limit(1, { referencedTable: "runs" }).maybeSingle());
  return row ? toProject(row as Row) : null;
}
export async function createProject(type: ProjectType) {
  const row = must(await supabase.from("projects").insert({ type }).select(PROJECT_COLS).single());
  emit();
  return toProject(row as Row);
}
export async function updateProject(id: string, fields: { name?: string; memo?: string; info?: ProjectInfo; favorite?: boolean; deleted_at?: string | null }) {
  must(await supabase.from("projects").update(fields).eq("id", id));
  emit();
}
// 복사: 대지와 설정만 옮긴다(결과는 다시 계산).
export async function copyProject(p: Project) {
  const c = await createProject(p.type);
  if (p.site) await saveSite(c.id, p.site);
  if (p.settings) await saveSettings(c.id, p.settings);
  must(await supabase.from("projects").update({ name: `${p.name} 사본`.slice(0, 200), memo: p.memo, info: p.info }).eq("id", c.id));
  emit();
  return c.id;
}
// 배치안 검토(CAD 에서 불러온 배치, 또는 결과 안의 층수를 고친 배치): 대지·조건을 복사한 PLANNING 프로젝트를 만들고 그 배치를 평가한다. 원래 결과는 그대로 둔다.
export type LayoutBuilding = { coords: [number, number][]; floors: number; units?: number; shape?: string };
export async function createPlanning(p: Project, layout: LayoutBuilding[], suffix = "배치안 검토") {
  const c = await createProject("PLANNING");
  await saveSite(c.id, p.site!);
  await saveSettings(c.id, p.settings!);
  must(await supabase.from("projects").update({ name: `${p.name} ${suffix}`.slice(0, 200), info: p.info }).eq("id", c.id));
  await startRun(c.id, layout);
  return c.id;
}

// 대지 저장은 이 탭에서 하나씩 차례로 보낸다. 겹쳐 보내면 늦게 도착한 옛 값이 새 값을 덮는다(BUG-005·BUG-008)
let siteQueue: Promise<unknown> = Promise.resolve();
function inOrder<T>(f: () => Promise<T>) {
  const p = siteQueue.then(f);
  siteQueue = p.catch(() => undefined);
  return p;
}
// sites 행(열 이름). 열을 더하면 0016 start_run 함수의 열 목록에도 넣는다
const siteRow = (site: Site) => ({
  pnus: site.pnus, address: site.address, zone: site.zone, ring: site.ring, local: site.local, area_m2: site.areaM2, roads: site.roads, restricted: site.restricted, open_spaces: site.openSpaces, neighbors: site.neighbors, keywords: site.keywords, ground: site.ground, terrain: site.terrain ?? null,
});
// '새 프로젝트' 이름을 주소로 바꾸는 요청은 탭마다 프로젝트당 한 번만 보낸다(로그 분석 5: 같은 값 88번)
const named = new Set<string>();
export function saveSite(id: string, site: Site) {
  return inOrder(async () => {
    must(await supabase.from("sites").upsert({ project_id: id, ...siteRow(site) }, { onConflict: "project_id" }));
    if (site.address && !named.has(id)) {
      must(await supabase.from("projects").update({ name: site.address }).eq("id", id).eq("name", "새 프로젝트"));
      named.add(id);
    }
    emit();
  });
}
// 설정 화면 자동 저장용: 자동 저장이 맡는 도로 폭·지반고만 바꾼다. 대지 전체를 쓰면, 저장을 예약한 뒤 그린
// 배치제한영역 등을 예약 당시의 옛 값으로 덮는다(BUG-008: F05-H1 이 가끔 실패한 원인, 2026-11-06 로그로 확인)
export function saveSiteAuto(id: string, site: Pick<Site, "roads" | "terrain">) {
  return inOrder(async () => {
    must(await supabase.from("sites").update({ roads: site.roads, terrain: site.terrain ?? null }).eq("project_id", id));
    emit();
  });
}
// 설정·동타입·세대타입을 DB 함수 하나(한 트랜잭션, 0015)로 저장한다. 중간에 끊겨도 반쯤 지워진 채 남지 않는다(M2-38).
// 동타입·세대타입은 목록 전체를 바꾼다. run 트리거가 세대 비율 합계 100%를 다시 검사한다.
// design_settings 에 열을 더하면 0015 함수의 열 목록에도 넣는다.
const settingsArgs = (s: Settings) => ({
  p_settings: {
    bcr: s.bcr, far: s.far, min_floors: s.minFloors, max_floors: s.maxFloors, floor_height_m: s.floorHeight,
    site_setback_m: s.setback, building_spacing: s.spacingRatio, side_gap_m: s.sideGap, cost_per_m2_manwon: s.costPerM2, custom_plan: s.customPlans.length ? s.customPlans : null, north_sunlight: s.northSunlight, sunlight_south: s.sunlightSouth,
    building_kind: s.buildingKind, layout_kit: s.layoutKit?.strategies.length ? s.layoutKit : null,
  },
  p_shapes: s.shapes.map((t) => ({ shape: t.shape, units_per_floor: t.unitsPerFloor })),
  p_mix: s.unitMix.map((m) => ({ area_m2: m.area, ratio: m.ratio })),
});
export async function saveSettings(id: string, s: Settings) {
  must(await supabase.rpc("save_settings", { p_project: id, ...settingsArgs(s) }));
  emit();
}
// 설정 화면의 '계산 시작'(M2-41): 대지·설정 저장 + 상태 '분석중' + run 등록을 DB 함수 start_run 하나(한 트랜잭션, 0016)로.
// 계산 입력은 화면이 가진 값으로 만든다(예전에는 저장 뒤 프로젝트 전체를 다시 읽었다, 약 1초). 대지 저장 차례(inOrder)도 따른다
export function startRunWith(id: string, site: Site, s: Settings) {
  return inOrder(async () => {
    const { error } = await supabase.rpc("start_run", { p_project: id, p_site: siteRow(site), ...settingsArgs(s), p_snapshot: runSnapshot({ site, settings: s }) });
    emit();
    if (error) throw new Error(error.code === "23505" ? "이미 계산 중입니다." : error.message);
  });
}

// ---------- 알림 ----------
export type Notice = { id: string; kind: "run_done" | "run_needs_check" | "run_failed"; read: boolean; createdAt: string; projectId: string; name: string; no: number };
export async function listNotifications(): Promise<Notice[]> {
  const rows = must(await supabase.from("notifications").select("id,kind,read_at,created_at,project_id,projects(name,no)")
    .order("created_at", { ascending: false }).limit(20)) as Row[];
  return rows.map((r) => ({ id: r.id, kind: r.kind, read: !!r.read_at, createdAt: r.created_at, projectId: r.project_id,
    name: one<Row>(r.projects)?.name ?? "삭제된 프로젝트", no: one<Row>(r.projects)?.no ?? 0 }));
}
export async function markNotificationsRead() {
  must(await supabase.from("notifications").update({ read_at: new Date().toISOString() }).is("read_at", null));
  signal(NOTICE);
}

// 세대별 일조 [동, 층, 호, 합계 시간, 최장 연속 시간]. 크기가 커서 목록에서는 읽지 않고 내려받을 때만 읽는다.
export async function getSunUnits(resultId: string) {
  const row = must(await supabase.from("results").select("sun_units").eq("id", resultId).single()) as Row;
  return (row.sun_units ?? []) as number[][];
}

// 합필: 서버(PostGIS)에서 외곽선을 합친다. 떨어진 필지면 오류.
export async function mergeParcels(rings: [number, number][][]) {
  return must(await supabase.rpc("merge_parcels", { p_rings: rings })) as [number, number][];
}

// 엔진에 넘기는 계산 조건(워커의 runs.settings_snapshot 과 /api/evaluate 가 같은 모양을 쓴다)
export function runSnapshot(p: Pick<Project, "site" | "settings">, layout?: LayoutBuilding[]) {
  const s = p.site!;
  return { local: s.local, roads: s.roads, restricted: s.restricted, openSpaces: s.openSpaces, neighbors: s.neighbors, terrain: s.terrain ?? null,
    zone: s.zone, settings: p.settings, parking: parkingRule(s.address), ...(layout && { layout }) };
}
// 바로 계산(M2-32): 저장하지 않고 배치안을 평가한 결과 하나(Result 모양, idx 1)
export async function evaluateNow(p: Project, layout: LayoutBuilding[], signal?: AbortSignal) {
  const res = await fetch("/api/evaluate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(runSnapshot(p, layout)), signal });
  const j = await res.json().catch(() => ({ error: "응답을 읽지 못했습니다." }));
  if (!res.ok) throw new Error(j.error ?? "계산에 실패했습니다.");
  return j as { far: number; households: number; floors: number; gfa_m2: number; metrics: Metrics };
}

// 실행 요청만 큐에 넣는다. 계산은 워커가 하고, 끝나면 실시간 알림으로 화면이 바뀐다.
// layout 을 주면 배치를 만들지 않고 그 배치안(EPSG:5179 동 외곽선·층수)을 평가한다.
export async function startRun(id: string, layout?: LayoutBuilding[]) {
  const p = await getProject(id);
  if (!p?.site || !p.settings) throw new Error("대지와 설정을 먼저 저장하세요.");
  // 상태를 먼저 바꾼다. run 을 먼저 넣으면 워커가 끝낸 '완료'를 여기서 '분석중'으로 덮어쓸 수 있다.
  must(await supabase.from("projects").update({ status: "analyzing" }).eq("id", id));
  const { error } = await supabase.from("runs").insert({
    project_id: id, settings_snapshot: runSnapshot(p, layout),
  });
  if (error) {
    if (error.code !== "23505") await supabase.from("projects").update({ status: p.status }).eq("id", id);
    emit();
    throw new Error(error.code === "23505" ? "이미 계산 중입니다." : error.message);
  }
  emit();
}

// ---------- CAD 자료함 ----------
type Row2 = { id: string; kind: CadKind; name: string; data: unknown; created_at: string };
export async function listCadFiles(kind?: CadKind): Promise<CadFile[]> {
  const q = supabase.from("cad_files").select("id,kind,name,data,created_at").order("created_at", { ascending: false });
  const rows = must(await (kind ? q.eq("kind", kind) : q)) as Row2[];
  return rows.map((r) => ({ id: r.id, kind: r.kind, name: r.name, data: r.data, createdAt: r.created_at }) as CadFile);
}
// 불러온 DXF 를 자료함에 둔다. 실패해도 불러오기 자체는 막지 않도록 호출한 쪽에서 오류를 삼킨다.
export async function saveCadFile(kind: CadKind, name: string, data: CadFile["data"]) {
  must(await supabase.from("cad_files").insert({ kind, name: (name.trim() || CAD_DEFAULT[kind]).slice(0, 100), data }));
  signal(CAD);
}
const CAD_DEFAULT: Record<CadKind, string> = { unit_plan: "동평면", site: "사업영역", layout: "배치안" };
export async function renameCadFile(id: string, name: string) {
  must(await supabase.from("cad_files").update({ name: name.trim().slice(0, 100) }).eq("id", id));
  signal(CAD);
}
export async function deleteCadFiles(ids: string[]) {
  must(await supabase.from("cad_files").delete().in("id", ids));
  signal(CAD);
}
