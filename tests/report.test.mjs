// 화재피해 조사서(재산) 생성 — 제5장 제1절 아파트 예시의 표·합산과 같은지 확인
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calcItem, calcCase } from "../src/engine.js";
import { buildReport, summaryTSV, SECTIONS } from "../src/report.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const D = { rules: load("rules.json"), householdGoods: load("householdGoods.json"), lossRate: load("lossRate.json") };
const ctx = { rules: D.rules, householdGoods: D.householdGoods };

function make(c) {
  const entries = c.items.map((it) => ({ it, r: calcItem(it, ctx) }));
  return buildReport(c, entries, calcCase(c.items, ctx), D);
}

const apt = {
  name: "제5장 아파트", fireDate: "2026-12-23", address: "", items: [
    { category: "building", method: "standard", label: "00층 000호", use: "아파트", struct: "철근콘크리트조 슬래브지붕(고층형)(3)",
      unitPrice: 704, area: 66, elapsed: 10, life: 75, lossTable: "building", lossOption: "B5", lossRate: 40 },
    { category: "facility", method: "simple", unitPrice: 704, area: 66, ratio: 0.05, elapsed: 10, life: 75, lossTable: "facility", lossOption: "F0", lossRate: 100 },
    { category: "householdGoods", method: "simple", houseType: "apt", state: "중", areaM2: 66, persons: 3, priceManwon: 400, lossTable: "householdGoods", lossOption: "H1", lossRate: 100 },
  ],
};

test("서식 번호 [1]~[8]이 모두 정의됨", () => {
  assert.deepEqual(SECTIONS.map((s) => s.no), [1, 2, 3, 4, 5, 6, 7, 8]);
});

test("제1절 아파트 — 건물 표 한 줄이 예시와 같음", () => {
  const rep = make(apt);
  const b = rep.sections.find((s) => s.no === 1);
  assert.deepEqual(b.tables[0].rows[0], ["구체적", "아파트", "철근콘크리트조 슬래브지붕(고층형)(3)", "66", "704", "10", "75", "89.33", "40", "16,603"]);
  assert.equal(b.total, 16603);
  assert.ok(b.explain[0].lines.some((l) => l.includes("1-(0.8×10/75) = 89.33%")));
});

test("제1절 아파트 — 부대설비 재설비비 2,323천원, 피해액 2,075", () => {
  const rep = make(apt);
  const f = rep.sections.find((s) => s.no === 2);
  assert.deepEqual(f.tables[0].rows[0], ["간이평가", "전기설비와 위생설비", "66", "704", "2,323", "10", "75", "89.33", "100", "2,075"]);
  assert.ok(f.explain[0].lines.some((l) => l.includes("2,323.2천원")));
});

test("제1절 아파트 — 가재도구 간이평가 기준액·가중치", () => {
  const rep = make(apt);
  const g = rep.sections.find((s) => s.no === 4);
  assert.equal(g.tables.length, 1, "간이평가 표만 나옴");
  assert.equal(g.tables[0].cols, 11);
  assert.deepEqual(g.tables[0].rows[0], ["간이평가", "21,125", "10%", "14,835", "30%", "16,196", "20%", "31,386", "40%", "100", "22,357"]);
});

test("제1절 아파트 — 잔존물 41,035 → 4,104, 총 45,139", () => {
  const rep = make(apt);
  assert.equal(rep.debris.base, 41035);
  assert.equal(rep.debris.amount, 4104);
  assert.equal(rep.debris.process, "건물 16,603 + 부대설비 2,075 + 가재도구 22,357 = 41,035천원");
  assert.deepEqual([rep.total.realEstate, rep.total.movable, rep.total.total], [20546, 24593, 45139]);
  assert.ok(rep.total.process[0].includes("18,678 × 1.1 = 20,546"));
});

test("빈 서식 포함 옵션: [1]~[8] 모두 나옴", () => {
  const c = { name: "빈 사건", items: [] };
  const rep = buildReport(c, [], calcCase([], ctx), D, { includeEmpty: true });
  assert.deepEqual(rep.sections.map((s) => s.no), [1, 2, 3, 4, 5, 6, 7, 8]);
  assert.equal(rep.sections.find((s) => s.no === 4).tables.length, 2);
});

test("예술품은 잔존물 산정대상에서 빠지고 동산에 그대로 더함", () => {
  const c = { name: "혼합", items: [
    { category: "furniture", method: "individual", label: "프로젝터", price: 1000, qty: 1, elapsed: 2, life: 5, lossTable: "furniture", lossOption: "U1", lossRate: 100 },
    { category: "artwork", method: "appraisal", label: "서화", value: 5000, qty: 1, lossRate: 100 },
  ] };
  const rep = make(c);
  assert.ok(rep.debris.excludedNote.includes("예술품 5,000"));
  assert.equal(rep.sections.find((s) => s.no === 7).tables[0].rows[0][0], "감정가");
  assert.ok(rep.total.process[1].includes("제외 대상 5,000"));
  const tsv = summaryTSV(rep);
  assert.equal(tsv.split("\n")[0].split("\t").length, 8);
});

test("손해율 조정 사유가 산출과정에 들어감", () => {
  const c = { name: "조정", items: [{ ...apt.items[0], lossRate: 45, lossOption: "B5", lossReason: "천장 일부 철골 노출" }] };
  const rep = make(c);
  const lines = rep.sections[0].explain[0].lines.join("\n");
  assert.ok(lines.includes("기본 40%에서 조정 — 사유: 천장 일부 철골 노출"), lines);
});

test("모든 피해대상·산정방식에서 조사서가 만들어지고 NaN·undefined가 없음", async () => {
  const { CATEGORIES } = await import("../src/forms.js");
  const sample = { unitPrice: 500, area: 20, ratio: 0.1, units: 10, elapsed: 5, life: 40, remainingLife: 10, appraisal: 3000,
    bookValue: 2000, damagedUnits: 3, totalUnits: 10, originalCost: 4000, priceIndexPct: 120, price: 800, qty: 2, value: 1500,
    quotes: [300, 340], replacementCost: 900, houseType: "apt", state: "중", areaM2: 66, persons: 3, priceManwon: 400,
    annualSales: 120000, turnover: 8, cost: 250, before: 5000, residual: 1200, spec: "규격", year: "2020", use: "용도", struct: "구조" };
  const items = [];
  for (const cat of CATEGORIES) for (const m of cat.methods) {
    const lf = m.fields.find((f) => f.type === "loss");
    const it = { category: cat.id, method: m.id, label: `${cat.name}-${m.name}`, ...sample };
    if (lf) { const o = D.lossRate[lf.table].options[0]; Object.assign(it, { lossTable: lf.table, lossOption: o.id, lossRate: o.value }); }
    else it.lossRate = 100;
    items.push(it);
  }
  const rep = make({ name: "전체", items });
  assert.equal(rep.sections.reduce((a, s) => a + s.tables.reduce((b, t) => b + t.rows.length, 0), 0), items.length, "모든 항목이 표에 들어감");
  const text = JSON.stringify(rep);
  assert.ok(!/NaN|undefined|null/.test(text), text.match(/.{60}(NaN|undefined|null).{20}/)?.[0]);
  assert.equal(rep.summary.rows.length, items.length);
});
