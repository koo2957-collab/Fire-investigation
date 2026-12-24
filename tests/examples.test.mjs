// 매뉴얼 제5장 산정 예시 8건 — node --test tests/
// 입력값은 예시에 적힌 그대로(옛 단가 포함) 사용해 '공식'을 검증한다.
// 예시의 오류는 고친 값을 기대값으로 두고, 원래 값은 manual 필드에 남긴다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calcCase } from "../src/engine.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const ctx = { rules: load("rules.json"), householdGoods: load("householdGoods.json") };

function check(name, items, expect) {
  test(name, () => {
    const r = calcCase(items, ctx);
    assert.deepEqual(r.items.map((x) => x.amount), expect.items, "항목별 피해액");
    assert.equal(r.subtotal, expect.subtotal, "잔존물 산정대상 피해액");
    assert.equal(r.debris, expect.debris, "잔존물제거비");
    assert.equal(r.realEstate, expect.realEstate, "부동산");
    assert.equal(r.movable, expect.movable, "동산");
    assert.equal(r.total, expect.total, "총피해액");
    if (expect.residual) assert.deepEqual(r.items.map((x) => x.residualRate ?? null), expect.residual, "잔가율");
  });
}

// 제1절 아파트 — 매뉴얼과 일치
check("제1절 아파트", [
  { category: "building", method: "standard", unitPrice: 704, area: 66, elapsed: 10, life: 75, lossRate: 40 },
  { category: "facility", method: "simple", unitPrice: 704, area: 66, ratio: 0.05, elapsed: 10, life: 75, lossRate: 100 },
  { category: "householdGoods", method: "simple", houseType: "apt", state: "중", areaM2: 66, persons: 3, priceManwon: 400, lossRate: 100 },
], { items: [16603, 2075, 22357], residual: [89.33, 89.33, null], subtotal: 41035, debris: 4104, realEstate: 20546, movable: 24593, total: 45139 });

// 제2절 주택 — 예시 오류 수정
//  · 주택종류: 일반주택인데 아파트 '상' 33,801 적용 → 일반주택 '상' 28,887
//  · 주택면적: 132㎡는 132.2㎡ 미만인데 '40평 이상' 28,696 적용 → 115.7~132.2㎡ 24,392
//  · 간이평가 10,953 → 10,418 / 총피해액 14,528 → 13,939
//  (기본현황은 가재 상태 '중'이나 해설은 '상'으로 적용 — 해설을 따름)
check("제2절 주택 (오류 수정)", [
  { category: "building", method: "standard", unitPrice: 618, area: 4, elapsed: 5, life: 50, lossRate: 20 },
  { category: "building", method: "standard", unitPrice: 618, area: 20, elapsed: 5, life: 50, lossRate: 10 },
  { category: "householdGoods", method: "individual", label: "냉장고", price: 1394, elapsed: 2, life: 6, lossRate: 30 },
  { category: "householdGoods", method: "individual", label: "김치냉장고", price: 1613, elapsed: 2, life: 6, lossRate: 30 },
  { category: "householdGoods", method: "simple", houseType: "detached", state: "상", areaM2: 132, persons: 5, priceManwon: 750, lossRate: 30 },
], { items: [455, 1137, 307, 355, 10418], residual: [92, 92, 73.33, 73.33, null], subtotal: 12672, debris: 1267, realEstate: 1751, movable: 12188, total: 13939,
     manual: { items: [455, 1137, 307, 355, 10953], subtotal: 13207, debris: 1321, realEstate: 1751, movable: 12777, total: 14528 } });

// 제3절 나이트클럽 — 매뉴얼과 일치
check("제3절 나이트클럽", [
  { category: "building", method: "standard", unitPrice: 708, area: 664, elapsed: 3, life: 60, lossRate: 60 },
  { category: "businessFacility", method: "simple", unitPrice: 700, area: 664, elapsed: 3, life: 6, lossRate: 60 },
  { category: "furniture", method: "simple", unitPrice: 180, area: 664, lossRate: 100 },
], { items: [270785, 153384, 59760], residual: [96, 55, 50], subtotal: 483929, debris: 48393, realEstate: 466586, movable: 65736, total: 532322 });

// 제4절 여관 — 매뉴얼과 일치
check("제4절 여관", [
  { category: "building", method: "standard", unitPrice: 834, area: 990, elapsed: 15, life: 75, lossRate: 40 },
  { category: "building", method: "standard", unitPrice: 834, area: 990, elapsed: 15, life: 75, lossRate: 20 },
  { category: "facility", method: "actual", label: "P형 자동화재탐지", unitPrice: 9, units: 1980, elapsed: 15, life: 75, lossRate: 100 },
  { category: "facility", method: "actual", label: "옥내소화전", unitPrice: 3000, units: 3, elapsed: 15, life: 75, lossRate: 10 },
  { category: "furniture", method: "simple", unitPrice: 180, area: 990, lossRate: 100 },
  { category: "furniture", method: "simple", unitPrice: 180, area: 990, lossRate: 10 },
], { items: [277422, 138711, 14969, 756, 89100, 8910], subtotal: 529868, debris: 52987, realEstate: 475044, movable: 107811, total: 582855 });

// 제5절 냉동창고 — 총피해액 오기 수정: 10,031,527 + 10,120 = 10,041,647 (매뉴얼 10,041,847)
//  (면적 22,398㎡ = 지하1층 22,338㎡ + 지상1층 60㎡ — 오류 아님)
check("제5절 냉동창고 (총계 오기 수정)", [
  { category: "building", method: "standard", unitPrice: 783, area: 22398, elapsed: 0, life: 38, lossRate: 40 },
  { category: "facility", method: "simple", unitPrice: 783, area: 22398, ratio: 0.2, elapsed: 0, life: 38, lossRate: 60 },
  { category: "vehicle", method: "market", label: "아반떼XD", price: 8000, lossRate: 100 },
  { category: "vehicle", method: "repair", label: "NF소나타", repairCost: 200 },
  { category: "vehicle", method: "repair", label: "카렌스Ⅱ", repairCost: 1000 },
], { items: [7015054, 2104516, 8000, 200, 1000], subtotal: 9128770, debris: 912877, realEstate: 10031527, movable: 10120, total: 10041647,
     manual: { total: 10041847 } });

// 제6절 공장 — 손해율은 표·해설의 40%(본문 '손해율 60%'는 오기).
//  집기+공구 소계 표기 10,650은 4,455+6,150=10,605의 오기(합계 49,965는 맞음)
check("제6절 공장", [
  { category: "building", method: "standard", unitPrice: 601, area: 759, elapsed: 19, life: 57, lossRate: 40 },
  { category: "machinery", method: "replacement", label: "진공증착기", price: 30000, qty: 2, elapsed: 2, life: 10, lossRate: 50 },
  { category: "machinery", method: "replacement", label: "진공증착기", price: 30000, qty: 2, elapsed: 2, life: 10, lossRate: 30 },
  { category: "furniture", method: "simple", unitPrice: 90, area: 99, lossRate: 100 },
  { category: "tools", method: "book", value: 6150, lossRate: 100 },
], { items: [133801, 24600, 14760, 4455, 6150], residual: [73.33, 82, 82, 50, null], subtotal: 183766, debris: 18377, realEstate: 147181, movable: 54962, total: 202143 });

// 제7절 점포 및 상가 — 매뉴얼과 일치 (잔가율 91.47% 반올림값 사용 시 99,128)
check("제7절 점포 및 상가", [
  { category: "building", method: "standard", unitPrice: 821, area: 165, elapsed: 8, life: 75, lossRate: 10 },
  { category: "building", method: "standard", unitPrice: 821, area: 330, elapsed: 8, life: 75, lossRate: 40 },
  { category: "facility", method: "actual", label: "P형 자동화재탐지", unitPrice: 6, units: 495, elapsed: 8, life: 75, lossRate: 100 },
  { category: "businessFacility", method: "simple", label: "다방", unitPrice: 375, area: 165, elapsed: 3, life: 6, lossRate: 60 },
  { category: "businessFacility", method: "simple", label: "학원", unitPrice: 250, area: 165, elapsed: 2, life: 8, lossRate: 40 },
  { category: "furniture", method: "individual", label: "피아노", price: 2888, qty: 10, elapsed: 2, life: 10, lossRate: 100 },
  { category: "furniture", method: "simple", label: "다방", unitPrice: 180, area: 165, lossRate: 100 },
  { category: "furniture", method: "simple", label: "사무실", unitPrice: 90, area: 165, lossRate: 30 },
], { items: [12391, 99128, 2717, 20419, 12788, 23682, 14850, 2228], residual: [91.47, 91.47, 91.47, 55, 77.5, 82, 50, 50],
     subtotal: 188203, debris: 18820, realEstate: 162187, movable: 44836, total: 207023 });

// 제8절 축사 — 매뉴얼과 일치
check("제8절 축사", [
  { category: "building", method: "standard", label: "비육돈사", unitPrice: 380, area: 528, elapsed: 5, life: 30, lossRate: 60 },
  { category: "building", method: "standard", label: "분만·자돈사", unitPrice: 617, area: 528, elapsed: 5, life: 30, lossRate: 60 },
  { category: "furniture", method: "individual", label: "가스난로", price: 225, qty: 15, elapsed: 3, life: 6, lossRate: 100 },
  { category: "animalPlant", method: "market", label: "성돈", price: 251, qty: 150, lossRate: 100 },
  { category: "animalPlant", method: "market", label: "자돈", price: 88, qty: 50, lossRate: 100 },
  { category: "inventory", method: "book", label: "사료 5톤", value: 2800, lossRate: 100 },
], { items: [104337, 169410, 1856, 37650, 4400, 2800], residual: [86.67, 86.67, 55, null, null, null],
     subtotal: 320453, debris: 32045, realEstate: 301122, movable: 51377, total: 352499 });
