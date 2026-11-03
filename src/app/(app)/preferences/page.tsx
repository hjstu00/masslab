import { DesignKitPanel } from "@/components/designkit-panel";

// 환경설정(Preference): 프로젝트와 상관없이 앱 전체에 쓰는 설정. 지금은 디자인키트만.
export default function PreferencesPage() {
  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-6 px-4 py-10">
      <h1 className="text-xl font-semibold">환경설정</h1>
      <section aria-labelledby="pref-designkit" className="space-y-3 rounded-lg border border-border bg-surface p-4">
        <h2 id="pref-designkit" className="text-base font-semibold">디자인키트</h2>
        <DesignKitPanel />
      </section>
    </main>
  );
}
