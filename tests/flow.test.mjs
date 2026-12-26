import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markDraft, isBlank, dropBlank, known, needBackup, changeMethod, lifeOnly, editValue, releaseRate, unknownYear, usedPrice, goodCondition, specialOrder, planMove } from "../src/flow.js";
import { CAT, CATEGORIES } from "../src/forms.js";
import { calcItem } from "../src/engine.js";

test("빈 항목: 입력하지 않으면 사라지고, 입력·사진이 있으면 남는다", () => {
  const mk = (x) => Object.assign(markDraft({ id: "a", category: "building", method: "standard" }), x);
  assert.ok(isBlank(mk({})));
  assert.ok(isBlank(mk({ area: undefined, name: "", photoIds: [] })), "지운 칸은 입력이 아니다");
  assert.ok(isBlank(mk({ elapsed: 16, auto: { elapsed: { v: 16 } } })), "주소로 자동으로 채운 값은 입력이 아니다");
  assert.ok(!isBlank(mk({ elapsed: 20, auto: { elapsed: { v: 16 } } })), "고친 값은 입력이다");
  assert.ok(!isBlank(mk({ area: 0 })));
  assert.ok(!isBlank(mk({ photoIds: ["p"] })));
  assert.ok(!isBlank({ id: "old", category: "building" }), "예전 사건의 항목은 지우지 않는다");
  const c = { items: [mk({}), mk({ area: 66 }), { id: "old" }] };
  assert.equal(dropBlank(c), 1);
  assert.equal(c.items.length, 2);
});

test("이미 아는 값만 묻지 않는다", () => {
  const auto = { elapsed: { v: 16 } };
  const b1 = { category: "building", elapsed: 16, auto, life: 50, pickedLife: 50 }, b2 = { category: "building", elapsed: 16, auto };
  const f = { category: "facility", elapsed: 16, auto };
  const c = { items: [b1, b2, f] };
  assert.ok(known(c, b1, "elapsed"));
  assert.ok(!known(c, b2, "elapsed"), "두 번째 건물은 다른 건물일 수 있다");
  assert.ok(known(c, f, "elapsed"));
  assert.ok(known(c, b1, "life"));
  assert.ok(!known(c, { ...b1, life: 40 }, "life"), "고친 내용연수");
  assert.ok(!known(c, b2, "life"));
  assert.ok(!known(c, { ...b1, elapsed: 20 }, "elapsed"), "직접 고친 값");
  assert.ok(!known(c, b1, "area"));
});

test("백업 알림 시기", () => {
  const now = Date.parse("2026-12-25T00:00:00Z"), ago = (d) => new Date(now - d * 86400000).toISOString();
  const c = (made, upd = made) => [{ createdAt: ago(made), updatedAt: ago(upd) }];
  assert.ok(!needBackup([], null, null, now));
  assert.ok(!needBackup(c(3), null, null, now));
  assert.ok(needBackup(c(8), null, null, now));
  assert.ok(!needBackup(c(30, 1), ago(10), null, now));
  assert.ok(needBackup(c(30, 1), ago(15), null, now));
  assert.ok(!needBackup(c(30, 20), ago(15), null, now), "백업 뒤에 바뀐 것이 없다");
  assert.ok(!needBackup(c(30, 1), ago(15), ago(-3), now), "나중에를 누름");
  assert.ok(needBackup(c(30, 1), ago(15), ago(1), now));
});

test("산정방식을 바꿔도 뜻이 다른 금액이 섞이지 않고, 되돌아오면 살아난다", () => {
  const f = { category: "facility", method: "simple", unitPrice: 1520, area: 100, ratio: 0.1, elapsed: 10, life: 50, source: "별표4" };
  const to = (it, id) => changeMethod(it, id, CAT[it.category].methods);
  to(f, "actual");
  assert.deepEqual([f.method, f.unitPrice, f.source, f.elapsed, f.life], ["actual", undefined, undefined, 10, 50], "건물 단가가 설비 단가 칸에 남지 않는다");
  Object.assign(f, { unitPrice: 9.5, kind: "P형", source: "별표5", units: 100 });
  to(f, "repair"); assert.equal(f.unitPrice, undefined);
  to(f, "simple"); assert.deepEqual([f.unitPrice, f.source, f.kind], [1520, "별표4", undefined]);
  to(f, "actual"); assert.deepEqual([f.unitPrice, f.source, f.kind], [9.5, "별표5", "P형"]);
  const t = { category: "tools", method: "individual", price: 100, qty: 8 };
  to(t, "lumpSum"); assert.equal(t.price, undefined, "1개 값이 합계 칸에 남지 않는다");
  const b = { category: "building", method: "standard", unitPrice: 1000, area: 10, residualRateOverride: 76.89, overrideReason: "복합구조" };
  to(b, "demolition"); assert.deepEqual([b.unitPrice, b.residualRateOverride], [1000, undefined]);
  to(b, "standard"); assert.equal(to({ ...b, residualRateOverride: 76.89 }, "repair").residualRateOverride, 76.89, "복합구조 잔가율은 수리비에도 쓴다");
});

test("내용연수만 고르면 이미 넣은 가격은 그대로", () => {
  const p = { price: 16320, life: 9, source: "별표8 항온항습기 공냉식 16,320천원, 내용연수 9년" };
  assert.deepEqual(lifeOnly({ price: 9000 }, p, "price"), { life: 9, lifeSource: "별표8 항온항습기 공냉식, 내용연수 9년" });
  assert.equal(lifeOnly({}, p, "price"), p, "가격이 비어 있으면 함께 채운다");
  assert.deepEqual(lifeOnly({}, { unitPrice: 1520, life: 50, source: "같은 사건의 건물 단가" }, undefined), { life: 50, lifeSource: "같은 사건의 건물" }, "설비 단가 칸에 건물 단가를 넣지 않는다");
});

test("특별한 경우의 잔가율: 중고·관리 양호·특주품", () => {
  const m = { category: "machinery", method: "replacement", price: 10000, qty: 1, elapsed: 5, life: 10, lossRate: 100 }; // 잔가율 55%
  const amt = (p) => calcItem({ ...m, ...p }).amount;
  assert.equal(amt({}), 5500);
  assert.equal(amt(unknownYear(m, 40)), 4000);
  assert.throws(() => unknownYear(m, 60));
  assert.equal(amt(usedPrice(m, 12000).patch), 5500, "중고가가 신품가보다 비싸면 신품가");
  assert.equal(amt(usedPrice(m, 6000).patch), 5500, "감가액보다 비싸면 신품가 감가");
  const low = usedPrice(m, 3000).patch;
  assert.equal(amt(low), 3000, "감가액보다 싸면 중고가");
  const now = { ...m, ...low };
  assert.equal(usedPrice(now, 2000).patch.used.newPrice, 10000, "다시 넣어도 신품가를 기억한다");
  assert.equal(calcItem({ ...now, ...releaseRate(now) }).amount, 5500, "해제하면 처음으로");
  assert.equal(releaseRate({ ...now, price: 8000 }).price, 8000, "그 뒤 고친 가격은 건드리지 않는다");
  assert.throws(() => usedPrice({ ...m, life: undefined }, 3000), /먼저/);
  assert.throws(() => goodCondition(m, 40, "개조한"), /더 높아서/);
  assert.equal(calcItem({ ...m, elapsed: 9, ...goodCondition({ ...m, elapsed: 9 }, 40, "개조한") }).amount, 4000);
  for (const bad of [30, 51]) assert.throws(() => goodCondition({ ...m, elapsed: 9 }, bad, "개조한"), /30% 초과/);
  const t = { category: "tools", method: "individual", price: 1000, elapsed: 1, life: 9, lossRate: 100 };
  assert.equal(calcItem({ ...t, ...specialOrder(t) }).amount, 100);
});

test("표에서 고른 값을 손으로 고치면 근거에 남고, 되돌리면 지워진다", () => {
  const it = { life: 9, lifeSource: "별표6 숙박 및 음식점업", unitPrice: 300, source: "표3-5 일반음식점 '중' 300천원/㎡" };
  for (const v of [undefined, 3, 35, 350]) editValue(it, "unitPrice", v); // 한 글자씩 넣어도 표 값은 처음 것
  editValue(it, "life", 7);
  assert.equal(it.source, "표3-5 일반음식점 '중' 300천원/㎡ → 조사자가 고친 값(표 값 300)");
  assert.equal(it.lifeSource, "별표6 숙박 및 음식점업 → 조사자가 고친 값(표 값 9)");
  editValue(it, "unitPrice", 300); editValue(it, "life", 9);
  assert.deepEqual(it, { life: 9, lifeSource: "별표6 숙박 및 음식점업", unitPrice: 300, source: "표3-5 일반음식점 '중' 300천원/㎡" });
  const b = { unitPrice: 1520, life: 50, source: "별표4 아파트 1,520천원/㎡, 내용연수 50년" }; // 단가와 함께 온 내용연수
  editValue(b, "unitPrice", 1600); editValue(b, "life", 40);
  assert.equal(b.source, "별표4 아파트 1,520천원/㎡, 내용연수 50년 → 조사자가 고친 값(표 값 1520)");
  assert.equal(b.lifeSource, "별표4 아파트, 내용연수 50년 → 조사자가 고친 값(표 값 50)");
  const n = {}; editValue(n, "life", 9); assert.deepEqual(n, { life: 9 }, "표에서 고르지 않았으면 근거를 만들지 않는다");
});

test("내용연수: 감가하는 산정방식은 모두 표에서 고르거나 50년으로 정해져 있다", () => {
  for (const c of CATEGORIES) for (const m of c.methods) for (const f of m.fields) if (f.k === "life") assert.ok(f.picker || f.def === 50, `${c.id}:${m.id}`);
});

test("영업시설 업종별 내용연수 제안은 별표6·7, 제5장 예시와 같다", () => {
  const read = (n) => JSON.parse(readFileSync(new URL(`../data/${n}.json`, import.meta.url), "utf8"));
  const t = read("usefulLifeBusiness"), inds = read("businessFacility").industries;
  assert.deepEqual(Object.keys(t.byIndustry).filter((k) => k !== "_note").sort(), inds.map((x) => x.id).sort());
  const at = (code) => t.industries.find((x) => x.code === code).life;
  for (const [id, x] of Object.entries(t.byIndustry)) {
    if (id === "_note") continue;
    assert.ok(x.picks.length || x.none, id);
    for (const p of x.picks) assert.equal(p.life, { "별표7": t.table7.life, "별표6 숙박 및 음식점업": at("55"), "별표6 도매·소매업": at("52"), "매뉴얼 제5장 제7절 예시": { "다방": 6, "학원": 8 }[p.name] }[p.src], `${id} ${p.name}`);
  }
  assert.equal(at("51"), at("52"));
});

test("뒤로가기: 지나온 화면은 되돌아가고, 항목을 마치면 질문 화면을 뺀다", () => {
  const H = "#/", s = (k) => `#/case/a/s/${k}`, q = (k) => `#/case/a/item/x/${k}`;
  assert.deepEqual(planMove([H], s("info")), { back: 0, next: [H, s("info")] });
  assert.deepEqual(planMove([H, s("info"), s("pick"), q("what")], H), { back: 4, next: [H] }, "첫 화면은 늘 맨 아래");
  assert.deepEqual(planMove([H, s("info"), s("pick")], s("info")), { back: 2, next: [H, s("info")] });
  assert.deepEqual(planMove([H, s("pick"), q("what"), q("price")], s("building")), { back: 2, next: [H, s("pick"), s("building")] });
  assert.deepEqual(planMove([H, s("pick"), q("what")], "#/settings"), { back: 0, next: [H, s("pick"), q("what"), "#/settings"] }, "설정은 보고 돌아온다");
  assert.deepEqual(planMove([H, s("pick"), q("what")], q("price")).back, 0);
});
