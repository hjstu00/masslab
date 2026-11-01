"use client";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { DataTable, type Column } from "@/components/ui/data-table";
import { NumberField, TextField } from "@/components/ui/field";
import { ResultCard } from "@/components/ui/result-card";
import { Banner, StatusChip, TypeBadge, type ProjectStatus } from "@/components/ui/status";
import { Tabs, TabsContent, TabsList } from "@/components/ui/tabs";

// 디자인 시스템 확인용 페이지. 화면을 만들기 전에 모든 상태를 한곳에서 본다.

type Row = { id: string; no: number; name: string; status: ProjectStatus; area: number; far: number };
const ROWS: Row[] = [
  { id: "a", no: 3, name: "샘플 대지 A", status: "done", area: 940, far: 240.1 },
  { id: "b", no: 2, name: "샘플 대지 B", status: "analyzing", area: 12709.4, far: 0 },
  { id: "c", no: 1, name: "샘플 대지 C", status: "needs_check", area: 310.5, far: 0 },
];
const COLS: Column<Row>[] = [
  { key: "no", label: "번호", sortable: true },
  { key: "name", label: "프로젝트명", sortable: true },
  { key: "status", label: "상태", render: (r) => <StatusChip status={r.status} /> },
  { key: "area", label: "대지면적(㎡)", sortable: true, align: "right", render: (r) => r.area.toLocaleString("ko-KR") },
  { key: "far", label: "최대 용적률", sortable: true, align: "right", render: (r) => (r.far ? `${r.far}%` : "-") },
];

function Thumb({ seed }: { seed: number }) {
  return (
    <svg viewBox="0 0 120 90" className="size-full" aria-hidden>
      <polygon points="14,14 104,10 110,78 18,82" fill="none" stroke="var(--ml-site-boundary)" strokeDasharray="3 2" />
      {[0, 1, 2, 3].map((i) => (
        <rect key={i} x={24 + i * 20} y={20 + ((i + seed) % 2) * 6} width="9" height="48" rx="1" fill="var(--ml-accent)" opacity={0.85} />
      ))}
    </svg>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4 border-t border-border pt-6">
      <h2 className="text-lg font-semibold">{title}</h2>
      {children}
    </section>
  );
}

export default function DesignPage() {
  const [far, setFar] = useState(250);
  const [badFloors, setBadFloors] = useState(120);
  const [checked, setChecked] = useState<number[]>([1]);
  const toggle = (i: number) => (v: boolean) => setChecked((c) => (v ? [...c, i] : c.filter((x) => x !== i)));

  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-10 px-4 py-10">
      <header>
        <h1 className="text-xl font-semibold">MASSLAB 디자인 시스템</h1>
        <p className="mt-1 text-sm text-muted">토큰과 기본 컴포넌트의 모든 상태를 확인하는 페이지입니다.</p>
      </header>

      <Section title="색 역할">
        <div className="grid grid-cols-4 gap-3 sm:grid-cols-8">
          {["bg", "bg-alt", "surface", "surface-sunken", "border", "border-input", "accent", "accent-strong", "danger", "success", "warning", "site-boundary"].map((k) => (
            <div key={k} className="text-xs text-muted">
              <div className="mb-1 h-10 rounded-md border border-border" style={{ background: `var(--ml-${k})` }} />
              {k}
            </div>
          ))}
        </div>
      </Section>

      <Section title="글자">
        <p className="text-display font-bold">디스플레이 36</p>
        <p className="text-xl font-semibold">태평로1가 31 프로젝트 28</p>
        <p className="text-lg font-semibold">입력 개요 20</p>
        <p className="text-base">본문 16 — 필지를 선택하면 면적이 자동으로 계산됩니다.</p>
        <p className="text-sm text-muted">보조 14 — 지도에서 계산한 값이라 실제 면적과 다를 수 있습니다.</p>
        <p className="text-xs text-muted">캡션 12</p>
      </Section>

      <Section title="버튼">
        <div className="flex flex-wrap items-center gap-3">
          <Button><Plus className="size-4" aria-hidden />새 프로젝트</Button>
          <Button variant="secondary">상세 설정</Button>
          <Button variant="ghost">나가기</Button>
          <Button variant="danger"><Trash2 className="size-4" aria-hidden />삭제</Button>
          <Button loading>분석 요청 중</Button>
          <Button disabled>설정 완료</Button>
          <Button size="sm">작게</Button>
          <Button size="lg">크게</Button>
          <Button size="icon" variant="secondary" aria-label="삭제"><Trash2 className="size-4" aria-hidden /></Button>
        </div>
      </Section>

      <Section title="입력">
        <div className="grid gap-4 sm:grid-cols-3">
          <TextField label="이메일" placeholder="name@company.com" />
          <TextField label="프로젝트명" defaultValue="태평로 검토" hint="40자 이내" />
          <TextField label="비밀번호" type="password" defaultValue="x" error="비밀번호가 맞지 않습니다" />
          <NumberField label="용적률" unit="%" value={far} onChange={setFar} min={0} max={1500} step={10} hint="초점을 둔 채 휠로 조절" />
          <NumberField label="최고층수" unit="층" value={badFloors} onChange={setBadFloors} min={1} max={80} />
          <NumberField label="층고" unit="m" value={2.8} onChange={() => {}} disabled />
        </div>
      </Section>

      <Section title="탭">
        <Tabs defaultValue="basic">
          <TabsList label="상세설정" items={[
            { value: "basic", label: "기본설정" }, { value: "outline", label: "건축개요" },
            { value: "type", label: "동타입" }, { value: "unit", label: "세대타입" }, { value: "env", label: "환경분석", disabled: true },
          ]} />
          <TabsContent value="basic" className="pt-4 text-sm text-muted">기본설정 내용</TabsContent>
          <TabsContent value="outline" className="pt-4 text-sm text-muted">건축개요 내용</TabsContent>
        </Tabs>
        <Tabs defaultValue="cad">
          <TabsList variant="segmented" label="배경 지도" items={[{ value: "cad", label: "지적도" }, { value: "map", label: "지도" }]} />
        </Tabs>
      </Section>

      <Section title="상태 표시">
        <div className="flex flex-wrap items-center gap-4">
          <TypeBadge type="AI" /><TypeBadge type="DESIGNER" />
          {(["draft", "analyzing", "done", "needs_check", "failed"] as const).map((s) => <StatusChip key={s} status={s} />)}
        </div>
        <Banner kind="progress" title="배치안을 계산하고 있습니다">끝나면 알림으로 알려 드립니다. 이 창을 닫아도 계산은 계속됩니다.</Banner>
        <Banner kind="warning" title="참고용 결과입니다">공공데이터와 일반 법규로 계산한 값이라 인허가를 보장하지 않습니다.</Banner>
        <Banner title="대지면적은 지도에서 계산한 값입니다" />
      </Section>

      <Section title="표">
        <div className="overflow-x-auto rounded-lg border border-border">
          <DataTable caption="프로젝트 목록" columns={COLS} rows={ROWS} empty="" onRowClick={() => {}} />
        </div>
        <div className="overflow-x-auto rounded-lg border border-border">
          <DataTable caption="빈 목록" columns={COLS} rows={[]} empty={
            <div className="space-y-3"><p>아직 만든 프로젝트가 없어요.</p><Button size="sm"><Plus className="size-4" aria-hidden />첫 프로젝트 만들기</Button></div>
          } />
        </div>
      </Section>

      <Section title="결과 카드">
        <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
          {[1, 2, 3, 4, 5].map((i) => (
            <ResultCard key={i} href="#" thumb={<Thumb seed={i} />} checked={checked.includes(i)} onCheck={toggle(i)} on3D={() => {}}
              disabledCheck={checked.length >= 4}
              r={{ idx: i, buildingType: i === 5 ? "오피스텔" : "아파트", far: 731.7 - i * 21.3, units: i === 5 ? "1,088호" : `${986 - i * 20}세대`, extra: [i === 5 ? ["근생면적", "6,492㎡"] : ["평균 일조", "-"]] }} />
          ))}
        </div>
      </Section>

      <Section title="다이얼로그">
        <ConfirmDialog trigger={<Button variant="danger">프로젝트 삭제</Button>} title="프로젝트를 휴지통으로 옮길까요?"
          description="휴지통에서 다시 꺼낼 수 있습니다." confirmLabel="휴지통으로" danger onConfirm={() => {}} />
      </Section>
    </main>
  );
}
