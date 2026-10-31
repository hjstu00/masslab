import type { Settings } from "./types";

// 국토계획법 시행령 제84·85조 상한(%). 실제 한도는 지자체 조례가 더 낮을 수 있어 사용자가 고칠 수 있게 둔다.
// 키는 브이월드 용도지역(LT_C_UQ111) uname 값과 같다.
export const ZONES: Record<string, { bcr: number; far: number }> = {
  제1종전용주거지역: { bcr: 50, far: 100 },
  제2종전용주거지역: { bcr: 50, far: 150 },
  제1종일반주거지역: { bcr: 60, far: 200 },
  제2종일반주거지역: { bcr: 60, far: 250 },
  제3종일반주거지역: { bcr: 50, far: 300 },
  준주거지역: { bcr: 70, far: 500 },
  중심상업지역: { bcr: 90, far: 1500 },
  일반상업지역: { bcr: 80, far: 1300 },
  근린상업지역: { bcr: 70, far: 900 },
  유통상업지역: { bcr: 80, far: 1100 },
  전용공업지역: { bcr: 70, far: 300 },
  일반공업지역: { bcr: 70, far: 350 },
  준공업지역: { bcr: 70, far: 400 },
  보전녹지지역: { bcr: 20, far: 80 },
  생산녹지지역: { bcr: 20, far: 100 },
  자연녹지지역: { bcr: 20, far: 100 },
};

export function defaultSettings(zone: string): Settings {
  const z = ZONES[zone] ?? ZONES["제2종일반주거지역"];
  return {
    bcr: z.bcr,
    far: z.far,
    minFloors: 5,
    maxFloors: 25,
    floorHeight: 2.8,
    setback: 3,
    // 일반·중심상업지역은 일조·인동간격 규정 적용 제외(건축법 제61조, 해설 자료 기준. 원문 확인 필요).
    spacingRatio: zone === "일반상업지역" || zone === "중심상업지역" ? 0 : 0.8,
    sideGap: 8,
    northSunlight: zone.includes("주거") && !zone.startsWith("준주거"),
    buildingKind: "auto",
    shapes: [{ shape: "slab_I", unitsPerFloor: 4 }],
    unitMix: [{ area: 59, ratio: 50 }, { area: 84, ratio: 50 }],
  };
}
