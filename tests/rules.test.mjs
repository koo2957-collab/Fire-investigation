// 계산 규칙 단위 테스트 — node --test tests/
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  roundHalfUp, residualRate, compositeResidualRate, elapsedYears, renovationElapsed,
  usedGoodsReplacementCost, householdSimpleBasis, checkLossRate, calcItem, calcCase, FINAL_RESIDUAL, newCostName,
} from "../src/engine.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const rules = load("rules.json"), hg = load("householdGoods.json"), lossTables = load("lossRate.json");
const ctx = { rules, householdGoods: hg };

test("반올림: 부동소수 오차 제거 후 사사오입", () => {
  assert.equal(roundHalfUp(41035 * 0.1), 4104);
  assert.equal(roundHalfUp(2227.5), 2228);
  assert.equal(roundHalfUp(16602.49), 16602);
  assert.equal(roundHalfUp(91.46666, 2), 91.47);
  assert.equal(roundHalfUp(-2.5), -3);
});

test("잔가율: 공식, % 둘째 자리 반올림, 최종잔가율 하한", () => {
  assert.equal(residualRate(0.2, 8, 75), 91.47);
  assert.equal(residualRate(0.2, 19, 57), 73.33);
  assert.equal(residualRate(0.1, 3, 6), 55);
  assert.equal(residualRate(0.2, 0, 38), 100);
  assert.equal(residualRate(0.2, 80, 50), 20);
  assert.equal(residualRate(0.1, 30, 10), 10);
  assert.throws(() => residualRate(0.2, 1, 0));
});

test("복합구조 잔가율: 표3-2 예시 76.89%, 20% 이하는 주된 건물", () => {
  assert.equal(compositeResidualRate([{ rate: 73.33, area: 200 }, { rate: 84, area: 100 }]).rate, 76.89);
  const r = compositeResidualRate([{ rate: 73.33, area: 900 }, { rate: 84, area: 100 }]);
  assert.equal(r.rate, 73.33);
  assert.match(r.rule, /주된 건물/);
});

test("경과연수: 년 미만 버림, 월 단위 선택", () => {
  assert.equal(elapsedYears("2016-07-01", "2026-06-30"), 9);
  assert.equal(elapsedYears("2016-07-01", "2026-07-01"), 10);
  assert.equal(elapsedYears("2023-07-15", "2026-12-14", { months: true }), 40 / 12);
});

test("개·보수 경과연수: 50% 미만 / 50~80% / 80% 이상", () => {
  assert.equal(renovationElapsed(3, 1, 0.4).elapsed, 3); // 제7절 다방: 40% 수리 → 최초 기준
  assert.equal(renovationElapsed(10, 4, 0.6).elapsed, 7);
  assert.equal(renovationElapsed(10, 4, 0.8).elapsed, 4);
});

test("중고품 재구입비", () => {
  assert.equal(usedGoodsReplacementCost({ newPrice: 1000, unknownYear: true, unknownYearRatio: 0.4 }).price, 400);
  assert.equal(usedGoodsReplacementCost({ newPrice: 1000, usedPrice: 1200 }).price, 1000);
  assert.equal(usedGoodsReplacementCost({ newPrice: 1000, usedPrice: 300, depreciatedNewPrice: 500 }).price, 300);
  assert.throws(() => usedGoodsReplacementCost({ newPrice: 1000, unknownYear: true, unknownYearRatio: 0.6 }));
});

test("가재도구 간이평가 구간(이상~미만)", () => {
  const b = (a) => householdSimpleBasis(hg, { houseType: "detached", state: "상", areaM2: a, persons: 2, priceManwon: 100 });
  assert.equal(b(49.5).area.value, 13270);
  assert.equal(b(49.6).area.value, 22252);
  assert.equal(b(132).area.value, 24392);
  assert.equal(b(132.2).area.value, 28696);
  assert.equal(b(300).area.value, 63130);
  assert.equal(b(50).price.value, 15022); // 100만원 이상
  assert.equal(householdSimpleBasis(hg, { houseType: "apt", state: "하", areaM2: 30, persons: 6, priceManwon: 900 }).persons.value, 22954);
});

test("수리비: 재구입비 20% 미만이면 감가 없음, 견적 평균", () => {
  const base = { category: "furniture", method: "repair", elapsed: 3, life: 6, replacementCost: 1000 };
  assert.equal(calcItem({ ...base, repairCost: 150 }, ctx).amount, 150);
  assert.equal(calcItem({ ...base, repairCost: 300 }, ctx).amount, 165); // 300 × 55%
  const q = calcItem({ ...base, quotes: [100, 200] }, ctx);
  assert.equal(q.amount, 150);
  assert.equal(q.warnings.length, 0);
  assert.ok(calcItem({ ...base, quotes: [100] }, ctx).warnings.length > 0);
});

test("잔존물제거비: 예술품·귀중품은 산입하지 않고 1.1도 곱하지 않음", () => {
  const r = calcCase([
    { category: "building", method: "standard", unitPrice: 1000, area: 1, elapsed: 0, life: 50, lossRate: 100 },
    { category: "artwork", method: "appraisal", value: 500 },
    { category: "furniture", method: "book", value: 200, lossRate: 100 },
  ], ctx);
  assert.equal(r.subtotal, 1700);
  assert.equal(r.debrisBase, 1200);
  assert.equal(r.debris, 120);
  assert.equal(r.realEstate, 1100);
  assert.equal(r.movable, 720); // 200×1.1 + 500
  assert.equal(r.total, 1820);
  assert.equal(r.total, r.subtotal + r.debris);
});

test("철거예정 건물·문화재", () => {
  const d = calcItem({ category: "building", method: "demolition", unitPrice: 1000, area: 10, remainingLife: 5, life: 50, lossRate: 100 }, ctx);
  assert.equal(d.residualRate, 28);
  assert.equal(d.amount, 2800);
  assert.equal(calcItem({ category: "building", method: "cultural", appraisal: 50000 }, ctx).amount, 50000);
});

test("구축물·재고 추정·잔가율 수정 사유", () => {
  // 옹벽 110천원/㎡ × 100㎡ × 잔가율 84% × 40% = 3,696
  assert.equal(calcItem({ category: "structure", method: "simple", unitPrice: 110, units: 100, elapsed: 10, life: 50, lossRate: 40 }, ctx).amount, 3696);
  // 원시건축비 50,000 × 물가상승률 143%(10년) × 전체 × 84% × 40% = 24,024
  assert.equal(calcItem({ category: "structure", method: "originalCost", originalCost: 50000, priceIndexPct: 143, damagedUnits: 1, totalUnits: 1, elapsed: 10, life: 50, lossRate: 40 }, ctx).amount, 24024);
  // 연간매출 120,000 ÷ 회전율 10.05 × 30% = 3,582
  assert.equal(calcItem({ category: "inventory", method: "estimate", annualSales: 120000, turnover: 10.05, lossRate: 30 }, ctx).amount, 3582);
  // 기계 상태 양호: 잔가율 40%로 수정(사유 필수)
  const m = calcItem({ category: "machinery", method: "replacement", price: 10000, lossRate: 50, residualRateOverride: 40, overrideReason: "정비 상태 양호" }, ctx);
  assert.equal(m.amount, 2000);
  assert.ok(m.warnings.some((w) => w.includes("정비 상태 양호")));
});

test("손해율 옵션 범위 검사", () => {
  assert.equal(checkLossRate(lossTables, "building", "B3", 60).ok, true);
  assert.equal(checkLossRate(lossTables, "building", "B3", 65).adjusted, true);
  assert.equal(checkLossRate(lossTables, "building", "B3", 70).ok, false);
  assert.equal(checkLossRate(lossTables, "businessFacility", "S2", 55).ok, false);
});

test("입력 누락과 미지원 방식은 오류", () => {
  assert.throws(() => calcItem({ category: "building", method: "standard", unitPrice: 1, area: 1, elapsed: 1, life: 10 }, ctx), /lossRate/);
  assert.throws(() => calcItem({ category: "building", method: "magic" }, ctx), /지원하지 않는/);
  assert.throws(() => calcItem({ category: "machinery", method: "replacement", price: 100, lossRate: 50, residualRateOverride: 40 }, ctx), /사유/);
});

test("잘못된 숫자는 계산하지 않는다", () => {
  const no = (it, re) => assert.throws(() => calcItem(it, {}), re, JSON.stringify(it));
  no({ category: "structure", method: "book", bookValue: 100, damagedUnits: 1, totalUnits: 0, lossRate: 100 }, /totalUnits.*0보다 커야/);
  no({ category: "structure", method: "book", bookValue: 100, damagedUnits: 30, totalUnits: 10, lossRate: 100 }, /전체단위보다/);
  no({ category: "building", method: "standard", unitPrice: 1000, area: -5, elapsed: 1, life: 50, lossRate: 100 }, /area.*작을 수/);
  no({ category: "inventory", method: "book", value: 1000, lossRate: 1000 }, /100%를 넘을/);
  no({ category: "inventory", method: "estimate", annualSales: 1000, turnover: 0, lossRate: 100 }, /turnover.*커야/);
  no({ category: "forest", method: "difference", before: 100, residual: 500 }, /residual.*보다 큽니다/);
  no({ category: "building", method: "demolition", unitPrice: 1000, area: 10, remainingLife: 60, life: 50, lossRate: 100 }, /remainingLife.*깁니다/);
  no({ category: "tools", method: "individual", price: 100, qty: -1, elapsed: 1, life: 9, lossRate: 100 }, /qty/);
  const y = calcItem({ category: "tools", method: "individual", price: 100, elapsed: 2015, life: 9, lossRate: 100 }, {});
  assert.ok(y.warnings.some((w) => w.includes("2015년이 맞는지")), "연도를 경과연수에 넣으면 알린다");
});

test("재고 환입금액 공제, 기타 재구입비(최종잔가율 10%), 해체·운반비를 뺀 20% 판단", () => {
  const inv = { category: "inventory", method: "book", value: 1000, lossRate: 100 };
  assert.equal(calcItem({ ...inv, salvage: 300 }, {}).amount, 700);
  const over = calcItem({ ...inv, salvage: 3000 }, {});
  assert.equal(over.amount, 0); assert.ok(over.warnings.length);
  const o = { category: "other", method: "replacement", price: 1000, qty: 2, elapsed: 5, life: 10, lossRate: 50 };
  assert.equal(calcItem(o, {}).amount, 550);
  assert.equal(calcItem({ ...o, elapsed: 30, lossRate: 100 }, {}).amount, 200);
  const r = { category: "machinery", method: "repair", quotes: [230, 230], replacementCost: 1000, elapsed: 5, life: 10 };
  assert.equal(calcItem(r, {}).amount, 127);
  assert.equal(calcItem({ ...r, sideCost: 50 }, {}).amount, 230);
});

test("수리비: 견적마다 검사하고, 새것 값의 이름은 대상에 맞춘다", () => {
  const r = { category: "machinery", method: "repair", quotes: [300, 500], replacementCost: 1000, elapsed: 5, life: 10 };
  const no = (p, re) => assert.throws(() => calcItem({ ...r, ...p }, {}), re, JSON.stringify(p));
  no({ quotes: [1000, -200] }, /quotes.*작을 수/); // 평균은 0보다 크지만 잘못 넣은 값이다
  no({ quotes: [] }, /quotes.*필요/);
  no({ replacementCost: 0 }, /replacementCost.*커야/);
  no({ replacementCost: -1 }, /replacementCost.*작을 수/);
  no({ sideCost: 900 }, /sideCost.*견적보다/);
  no({ life: 0 }, /life.*커야/);
  assert.deepEqual(["building", "structure", "facility", "businessFacility", "machinery", "householdGoods"].map(newCostName), ["재건축비", "재건축비", "재설비비", "재시설비", "재구입비", "재구입비"]);
  assert.match(calcItem({ ...r, category: "facility", quotes: [100, 100] }, {}).formula, /재설비비의 20% 미만 → 감가 없음/);
  assert.match(calcItem({ ...r, category: "building", replacementCost: undefined }, {}).warnings[0], /^재건축비를 넣으면/);
});

test("예술품·귀중품·동식물: 수량을 산식에 적고, 손해율은 따로 낮췄을 때만 적는다", () => {
  const a = (p) => calcItem({ category: "artwork", method: "appraisal", value: 5000, qty: 2, ...p }, {});
  assert.equal(a({}).formula, "감정가 5,000 × 2개 (감가 없음) = 10,000천원");
  assert.equal(a({ lossRate: 100 }).formula, a({}).formula);
  assert.equal(a({ lossRate: 40 }).formula, "감정가 5,000 × 2개 (감가 없음) × 손해율 40% = 4,000천원");
});

test("가재도구 간이평가: 면적·인원·주택가격이 0이면 계산하지 않는다", () => {
  const h = { category: "householdGoods", method: "simple", houseType: "apt", state: "중", areaM2: 66, persons: 3, priceManwon: 400, lossRate: 100 };
  assert.equal(calcItem(h, ctx).amount, 22357);
  for (const k of ["areaM2", "persons", "priceManwon"]) assert.throws(() => calcItem({ ...h, [k]: 0 }, ctx), new RegExp(`${k}.*커야`));
  assert.throws(() => calcItem({ ...h, houseType: undefined }, ctx), /houseType.*필요/);
});

test("rules.json에 적은 값과 엔진이 쓰는 값이 같다", () => {
  const { _note, ...rates } = rules.finalResidualRate;
  assert.deepEqual(rates, FINAL_RESIDUAL);
  const { below, between, atOrAbove } = rules.renovation;
  assert.deepEqual([below.ratio, between.to - 0.01, atOrAbove.ratio].map((x) => renovationElapsed(10, 4, x).elapsed), [7, 7, 4]);
  assert.equal(renovationElapsed(10, 4, below.ratio - 0.01).elapsed, 10);
  const { min, max } = rules.usedGoods.unknownYearNewPriceRatio, used = (r) => usedGoodsReplacementCost({ newPrice: 1, unknownYear: true, unknownYearRatio: r });
  used(min); used(max); assert.throws(() => used(min - 0.01)); assert.throws(() => used(max + 0.01));
  assert.equal(rules.summary.multiplier, 1 + rules.debrisRemoval.rate);
});
