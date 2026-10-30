"use client";
import { supabase } from "./supabase/client";
import type { Project, ProjectType, Result, Settings, Site } from "./types";

// 화면이 쓰는 데이터 함수. 저장소는 Supabase(RLS 로 본인 것만 보임).
export const emit = () => window.dispatchEvent(new Event("masslab:change"));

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
export async function signUp(email: string, password: string) {
  const { error } = await supabase.auth.signUp({ email, password, options: { emailRedirectTo: `${location.origin}/login` } });
  if (error) throw new Error(error.message);
}
export async function requestPasswordReset(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${location.origin}/auth/reset` });
  if (error) throw new Error(error.message);
}
export async function updatePassword(password: string) {
  const { error } = await supabase.auth.updateUser({ password });
  if (error) throw new Error(error.message);
}
export async function signOut() {
  await supabase.auth.signOut({ scope: "global" }); // 모든 기기에서 로그아웃
}

// ---------- 프로젝트 ----------
const PROJECT_COLS = `id,no,type,status,name,memo,created_at,updated_at,
  sites(pnus,address,zone,ring,local,area_m2),
  design_settings(bcr,far,min_floors,max_floors,floor_height_m,site_setback_m,building_spacing,side_gap_m,north_sunlight),
  building_types(units_per_floor), unit_mixes(area_m2),
  runs(status,error,started_at,finished_at,created_at,results(*))`;

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

function toProject(p: Row): Project {
  const s = one(p.sites), d = one(p.design_settings);
  const run = [...(p.runs ?? [])].sort((a: Row, b: Row) => b.created_at.localeCompare(a.created_at))[0];
  const site: Site | null = s ? { pnu: s.pnus[0] ?? "", address: s.address, zone: s.zone, ring: s.ring, local: s.local, areaM2: Number(s.area_m2) } : null;
  const settings: Settings | null = d ? {
    bcr: Number(d.bcr), far: Number(d.far), minFloors: d.min_floors, maxFloors: d.max_floors,
    floorHeight: Number(d.floor_height_m), setback: Number(d.site_setback_m), spacingRatio: Number(d.building_spacing),
    sideGap: Number(d.side_gap_m), northSunlight: d.north_sunlight,
    unitArea: Number(one<Row>(p.unit_mixes)?.area_m2 ?? 84), unitsPerFloor: one<Row>(p.building_types)?.units_per_floor ?? 4,
  } : null;
  const results: Result[] = (run?.results ?? []).map((r: Row) => ({
    idx: r.idx, angle: r.layout.angle, floors: r.max_floors, height: Number(r.max_height_m), building_count: r.building_count,
    footprint_m2: Number(r.footprint_m2), gfa_m2: Number(r.far_gfa_m2), far: Number(r.far), bcr: Number(r.bcr),
    households: r.households ?? 0, buildings: r.layout.buildings,
  })).sort((a: Result, b: Result) => a.idx - b.idx);
  return {
    id: p.id, no: p.no, type: p.type, status: p.status, name: p.name, memo: p.memo, site, settings, results,
    statusReason: run?.error ?? undefined, createdAt: p.created_at, updatedAt: p.updated_at,
    analysisStartedAt: run?.started_at ?? undefined, analysisDoneAt: run?.finished_at ?? undefined,
  };
}

export async function listProjects() {
  const rows = must(await supabase.from("projects").select(PROJECT_COLS).is("deleted_at", null).order("created_at", { ascending: false }));
  return (rows as Row[]).map(toProject);
}
export async function getProject(id: string) {
  const row = must(await supabase.from("projects").select(PROJECT_COLS).eq("id", id).maybeSingle());
  return row ? toProject(row as Row) : null;
}
export async function createProject(type: ProjectType) {
  const row = must(await supabase.from("projects").insert({ type }).select(PROJECT_COLS).single());
  emit();
  return toProject(row as Row);
}
export async function updateProject(id: string, fields: Partial<Pick<Project, "name" | "memo">>) {
  must(await supabase.from("projects").update(fields).eq("id", id));
  emit();
}
export async function saveSite(id: string, site: Site) {
  must(await supabase.from("sites").upsert({
    project_id: id, pnus: [site.pnu], address: site.address, zone: site.zone, ring: site.ring, local: site.local, area_m2: site.areaM2,
  }, { onConflict: "project_id" }));
  must(await supabase.from("projects").update({ name: site.address }).eq("id", id).eq("name", "새 프로젝트"));
  emit();
}
export async function saveSettings(id: string, s: Settings) {
  must(await supabase.from("design_settings").upsert({
    project_id: id, bcr: s.bcr, far: s.far, min_floors: s.minFloors, max_floors: s.maxFloors, floor_height_m: s.floorHeight,
    site_setback_m: s.setback, building_spacing: s.spacingRatio, side_gap_m: s.sideGap, north_sunlight: s.northSunlight,
  }, { onConflict: "project_id" }));
  must(await supabase.from("building_types").upsert({ project_id: id, shape: "slab_I", units_per_floor: s.unitsPerFloor }, { onConflict: "project_id,shape" }));
  must(await supabase.from("unit_mixes").delete().eq("project_id", id));
  must(await supabase.from("unit_mixes").insert({ project_id: id, area_m2: s.unitArea, ratio: 100 }));
  emit();
}

// 실행 요청만 큐에 넣는다. 계산은 워커가 하고, 끝나면 실시간 알림으로 화면이 바뀐다.
export async function startRun(id: string) {
  const p = await getProject(id);
  if (!p?.site || !p.settings) throw new Error("대지와 설정을 먼저 저장하세요.");
  // 상태를 먼저 바꾼다. run 을 먼저 넣으면 워커가 끝낸 '완료'를 여기서 '분석중'으로 덮어쓸 수 있다.
  must(await supabase.from("projects").update({ status: "analyzing" }).eq("id", id));
  const { error } = await supabase.from("runs").insert({
    project_id: id, settings_snapshot: { local: p.site.local, zone: p.site.zone, settings: p.settings },
  });
  if (error) {
    if (error.code !== "23505") await supabase.from("projects").update({ status: p.status }).eq("id", id);
    emit();
    throw new Error(error.code === "23505" ? "이미 계산 중입니다." : error.message);
  }
  emit();
}
