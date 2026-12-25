// 자동차 시세 도우미 — 시가표준액 참고 금액, 검색
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flattenVehicles, searchVehicles, standardPrice, yearOf, priceLooksOff } from "../src/vehicle.js";
import { explain } from "../src/report.js";

const d = JSON.parse(readFileSync(new URL("../data/vehiclePrice.json", import.meta.url), "utf8"));
const list = flattenVehicles(d);

test("차량 검색: 연식+차명, 형식, 한글 제작사", () => {
  const m = searchVehicles(list, "2022 모닝 프레스티지");
  assert.ok(m.some((x) => x.name === "2022년형기아모닝가솔린1.0프레스티지A/T" && x.base === 11940));
  assert.equal(searchVehicles(list, "BAH42A")[0].name, "모닝");
  assert.ok(searchVehicles(list, "벤츠 E220").some((x) => x.maker === "MERCEDES-BENZ"));
  assert.ok(searchVehicles(list, "테슬라").length > 0);
  assert.equal(searchVehicles(list, "모").length, 0, "한 글자는 찾지 않음");
  assert.ok(searchVehicles(list, "포터", "화물").every((x) => x.type === "화물"));
});

test("시가표준액: 기준가격 × 잔가율, 천원 미만 버림", () => {
  const car = { type: "승용", foreign: false, base: 11940 };
  assert.deepEqual(standardPrice(d, car, { year: 2022, atYear: 2026 }), { age: 4, rate: 0.437, amount: 5217 });
  assert.equal(standardPrice(d, car, { year: 2026, atYear: 2026 }).rate, 0.826, "1년 미만");
  assert.equal(standardPrice(d, car, { year: 1990, atYear: 2026 }).rate, 0.05, "20년 넘으면 마지막 값");
  assert.equal(standardPrice(d, { ...car, foreign: true }, { year: 2022, atYear: 2026 }).rate, 0.412, "외산 승용");
  assert.equal(standardPrice(d, car, { year: 2022, atYear: 2026, business: true }).rate, 0.1, "영업용 승용");
  assert.equal(standardPrice(d, { type: "이륜", base: 3500 }, { year: 2024, atYear: 2026, business: true }).rate, 0.455, "이륜은 용도 구분 없음");
  assert.equal(standardPrice(d, car, { year: 2027, atYear: 2026 }), null, "화재 연도보다 뒤");
  assert.equal(standardPrice(d, car, { year: null, atYear: 2026 }), null);
});

test("연도 읽기·단위 실수 확인", () => {
  assert.equal(yearOf("2020년 3월"), 2020); assert.equal(yearOf(""), null);
  assert.equal(priceLooksOff(700, 5217), true, "만원으로 넣음");
  assert.equal(priceLooksOff(7000000, 5217), true, "원으로 넣음");
  assert.equal(priceLooksOff(7000, 5217), false);
});

test("조사서: 차량은 '시세 근거'로 적고 시가표준액 참고는 넣지 않음", () => {
  const it = { category: "vehicle", method: "market", price: 7000, lossRate: 100, priceSourceType: "보험개발원 차량기준가액", priceDate: "2026-12-25", vref: { amount: 5217, text: "시가표준액" } };
  const lines = explain(it, { amount: 7000, formula: "" }, {}).join("\n");
  assert.match(lines, /시세 근거: 보험개발원 차량기준가액 \(조회일 2026-12-25\)/);
  assert.doesNotMatch(lines, /재구입비 근거|시가표준액/);
});
