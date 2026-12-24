// 시험 상황(tests/scenarios.mjs)의 입력값·기대 금액이 계산 엔진과 맞는지 — 절차서에 적힌 숫자 자체를 검증한다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calcCase } from "../src/engine.js";
import { SCENARIOS, toItem as toItemWith } from "./scenarios.mjs";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const ctx = { rules: load("rules.json"), householdGoods: load("householdGoods.json") };
const toItem = (x) => toItemWith(x, ctx.householdGoods.houseType);

for (const s of SCENARIOS) {
  test(`시험 상황 ${s.no}. ${s.title}`, () => {
    const r = calcCase(s.items.map(toItem), ctx);
    assert.deepEqual(r.items.map((i) => i.amount), s.items.map((i) => i.expect), "항목별 피해액");
    for (const k of ["subtotal", "debris", "realEstate", "movable", "total"]) assert.equal(r[k], s.total[k], k);
  });
}
