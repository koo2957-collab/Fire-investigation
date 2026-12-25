// 자동차 시세 도우미 — 시가표준액 참고 금액, 검색
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { flattenVehicles, searchVehicles, standardPrice, yearOf, priceLooksOff } from "../src/vehicle.js";
import { explain } from "../src/report.js";
import { MODELS, yearsOf, modelsOf } from "../src/vehicleModels.js";
import { isTaxPrice } from "../src/vehicle.js";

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

const model = (n) => MODELS.find((m) => m.name === n);
test("연식별 모델: 그해 팔린 모델만, 바뀐 해에는 신형·구형 모두", () => {
  const names = (n, y) => modelsOf(list, model(n), y).map((x) => x.name);
  assert.ok(names("쏘나타", 2019).some((x) => x.includes("DN8")) && names("쏘나타", 2019).some((x) => x.startsWith("LF")));
  assert.ok(names("쏘나타", 2021).every((x) => x.includes("DN8")));
  assert.deepEqual(names("그랜저", 2013).filter((x) => !x.includes("HG")), []);
  assert.equal(names("그랜저", 1990).length, 0);
  const y = yearsOf(model("엑센트"), 2026);
  assert.ok(!y.includes(2005) && y.includes(1999) && y.includes(2010), "단종 기간은 연식에 없음");
});
test("연식별 모델: 모든 차종·연식에 고를 모델이 있고, 자료 없는 것은 최신형뿐", () => {
  const empty = new Set();
  for (const m of MODELS) for (const y of new Set([...m.gens.map((g) => g[1]), ...m.gens.map((g) => g[2] ?? 2026)])) {
    const g = modelsOf(list, m, y);
    assert.ok(g.length, `${m.name} ${y}`);
    for (const x of g) x.base == null ? empty.add(x.name) : assert.ok(x.rows.every((r) => !/택시|장애|렌터/.test(r.name)), x.name);
  }
  assert.deepEqual([...empty].sort(), ["디 올 뉴 셀토스", "디 올 뉴 아반떼 CN8", "투싼 NX5"].sort());
});
test("세금 기준 금액: 그대로 두면 표시, 고치거나 근거를 고르면 해제", () => {
  const it = { category: "vehicle", method: "market", price: 5217, vref: { amount: 5217, text: "모닝, 2022년식" } };
  assert.ok(isTaxPrice(it));
  assert.ok(!isTaxPrice({ ...it, price: 6000 }) && !isTaxPrice({ ...it, priceSourceType: "감정서" }) && !isTaxPrice({ ...it, vref: undefined }));
});
