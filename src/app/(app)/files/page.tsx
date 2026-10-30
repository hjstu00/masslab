import { Banner } from "@/components/ui/status";

export default function FilesPage() {
  return (
    <main className="mx-auto max-w-[var(--ml-content-max)] space-y-5 px-4 py-10">
      <h1 className="text-xl font-semibold">파일</h1>
      <Banner title="준비 중입니다">CAD로 만든 대지·동 평면·배치안 파일을 여기서 관리하게 됩니다.</Banner>
    </main>
  );
}
