"use client";
import type { Project, ProjectType, Settings, Site } from "./types";

// shortcut: 브라우저 localStorage 에 저장하는 가짜 데이터 계층. Supabase 연결(replica-backend) 때 같은 함수 이름으로 교체한다.
const KEY = "masslab.v1";
type Store = { user: { email: string } | null; projects: Project[] };

function read(): Store {
  try {
    return JSON.parse(localStorage.getItem(KEY) ?? "") as Store;
  } catch {
    return { user: null, projects: [] };
  }
}
function write(s: Store) {
  localStorage.setItem(KEY, JSON.stringify(s));
  window.dispatchEvent(new Event("masslab:change"));
}
function patch(id: string, fn: (p: Project) => Project): Project {
  const s = read();
  const i = s.projects.findIndex((p) => p.id === id);
  if (i < 0) throw new Error("프로젝트를 찾을 수 없습니다.");
  s.projects[i] = { ...fn(s.projects[i]), updatedAt: new Date().toISOString() };
  write(s);
  return s.projects[i];
}

export async function getUser() {
  return read().user;
}
export async function signIn(email: string, password: string) {
  if (!email.includes("@") || password.length < 6) throw new Error("이메일 형식과 6자 이상 비밀번호를 확인하세요.");
  write({ ...read(), user: { email } });
}
export async function signOut() {
  write({ ...read(), user: null });
}

export async function listProjects() {
  return read().projects;
}
export async function getProject(id: string) {
  return read().projects.find((p) => p.id === id) ?? null;
}
export async function createProject(type: ProjectType) {
  const s = read();
  const now = new Date().toISOString();
  const p: Project = {
    id: crypto.randomUUID(),
    no: s.projects.reduce((m, x) => Math.max(m, x.no), 0) + 1,
    type, status: "draft", name: "새 프로젝트", memo: "",
    site: null, settings: null, results: [], createdAt: now, updatedAt: now,
  };
  write({ ...s, projects: [p, ...s.projects] });
  return p;
}
export async function updateProject(id: string, fields: Partial<Pick<Project, "name" | "memo">>) {
  return patch(id, (p) => ({ ...p, ...fields }));
}
export async function saveSite(id: string, site: Site) {
  return patch(id, (p) => ({ ...p, site, name: p.name === "새 프로젝트" ? site.address : p.name }));
}
export async function saveSettings(id: string, settings: Settings) {
  return patch(id, (p) => ({ ...p, settings }));
}

export async function startRun(id: string) {
  const p = await getProject(id);
  if (!p?.site || !p.settings) throw new Error("대지와 설정을 먼저 저장하세요.");
  if (p.status === "analyzing") return p; // 중복 실행 방지
  patch(id, (x) => ({ ...x, status: "analyzing", results: [], statusReason: undefined, analysisStartedAt: new Date().toISOString() }));
  try {
    const res = await fetch("/api/run", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ local: p.site.local, zone: p.site.zone, settings: p.settings }),
    });
    const out = await res.json();
    if (!res.ok) throw new Error(out.error ?? "분석 실패");
    return patch(id, (x) => ({ ...x, status: out.status, statusReason: out.reason, results: out.results, analysisDoneAt: new Date().toISOString() }));
  } catch (e) {
    return patch(id, (x) => ({ ...x, status: "failed", statusReason: (e as Error).message }));
  }
}
