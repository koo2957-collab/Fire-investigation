import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { markDraft, isBlank, dropBlank, known, needBackup, changeMethod, lifeOnly, editValue, releaseRate, unknownYear, usedPrice, goodCondition, specialOrder, planMove } from "../src/flow.js";
import { CAT, CATEGORIES, methodOf, questionOf, missingField, activeItem } from "../src/forms.js";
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

test("산정방식을 바꾸면 앞 방식의 근거가 새 값에 붙지 않고, 내용연수 근거는 남는다", () => {
  const to = (it, id) => changeMethod(it, id, CAT[it.category].methods);
  const g = { category: "furniture", method: "simple", unitPrice: 180, area: 10, source: "집기 ㎡당 단가 사무실 상" };
  to(g, "individual"); assert.equal(g.source, undefined, "㎡당 단가의 근거가 재구입비에 남지 않는다");
  Object.assign(g, { price: 500, source: "별표10 책상 500천원, 내용연수 5년", priceSourceType: "시가조사표", priceDate: "2026-12-20", life: 5 });
  to(g, "simple"); assert.deepEqual([g.source, g.priceSourceType, g.lifeSource], ["집기 ㎡당 단가 사무실 상", undefined, "별표10 책상, 내용연수 5년"]);
  to(g, "individual"); assert.deepEqual([g.source, g.priceSourceType, g.priceDate, g.lifeSource], ["별표10 책상 500천원, 내용연수 5년", "시가조사표", "2026-12-20", undefined]);
  const b = { category: "building", method: "standard", unitPrice: 1520, life: 50, source: "별표4 아파트 1,520천원/㎡, 내용연수 50년" };
  to(b, "demolition"); assert.equal(b.source, "별표4 아파트 1,520천원/㎡, 내용연수 50년", "같은 신축단가를 쓰는 방식끼리는 근거도 함께");
  to(b, "repair"); assert.deepEqual([b.source, b.life, b.lifeSource], [undefined, 50, "별표4 아파트, 내용연수 50년"]);
  to(b, "standard"); assert.deepEqual([b.source, b.lifeSource], ["별표4 아파트 1,520천원/㎡, 내용연수 50년", undefined]);
});

test("빠진 칸은 묻는 순서대로 하나씩 알리고, 정해진 칸·비워도 되는 칸은 묻지 않는다", () => {
  const miss = (it) => missingField({ quotes: undefined, ...it });
  assert.deepEqual(miss({ category: "building", method: "standard" }), { k: "unitPrice", text: "신축단가를 입력하세요" });
  assert.deepEqual(miss({ category: "householdGoods", method: "simple" }), { k: "houseType", text: "주택종류를 고르세요" });
  assert.deepEqual(miss({ category: "householdGoods", method: "simple", houseType: "apt" }), { k: "state", text: "가재 상태를 고르세요" });
  assert.deepEqual(miss({ category: "machinery", method: "repair", quotes: [undefined] }), { k: "quotes", text: "수리비 견적을 입력하세요" });
  assert.equal(miss({ category: "machinery", method: "repair", quotes: [100] }).k, "elapsed", "재구입비는 비워도 된다");
  assert.equal(miss({ category: "building", method: "repair", quotes: [100], residualRateOverride: 76.89 }), undefined, "잔가율을 직접 정하면 경과·내용연수를 묻지 않는다");
  const s = { category: "structure", method: "simple", unitPrice: 110, units: 10, elapsed: 10 };
  assert.deepEqual(miss(s), { k: "lossRate", text: "손해율: 피해 상황을 고르세요" });
  assert.equal(miss({ ...s, lossRate: 40, lossOption: "B5" }), undefined, "구축물 내용연수 50년은 정해져 있다");
  assert.deepEqual(miss({ category: "householdGoods", method: "lumpSum", price: 100, lossOption: "H5" }), { k: "lossRate", text: "손해율을 입력하세요" }, "직접 넣는 손해율이 비었다");
  assert.equal(miss({ category: "vehicle", method: "market", price: 8000, qty: 1 }), undefined);
});

test("계산·조사서에 쓰는 사본: 지금 방식에 없는 값은 빼고 정해진 값은 채운다", () => {
  const it = { category: "machinery", method: "book", label: "선반", value: 100, price: 900, qty: 3, elapsed: 5, elapsedNote: "2020-01-01 ~ 2026-12-20", life: 10, lifeSource: "별표8", quotes: [1, 2], spec: "5마력", lossRate: 100 };
  assert.deepEqual(activeItem(it), { category: "machinery", method: "book", label: "선반", value: 100, spec: "5마력", lossRate: 100 });
  assert.equal(it.price, 900, "넣은 자료는 그대로 둔다");
  assert.deepEqual(activeItem({ category: "vehicle", method: "repair", quotes: [null, 200, undefined] }).quotes, [200]);
  assert.equal(activeItem({ category: "structure", method: "simple" }).life, 50);
  assert.equal(activeItem({ category: "artwork", method: "appraisal", value: 1 }).lossRate, 100);
  // 어떤 방식에서 넣은 값이든, 정해진 값만 비우면 정해진 값으로 계산된다
  assert.equal(calcItem(activeItem({ category: "structure", method: "simple", unitPrice: 110, units: 100, elapsed: 10, lossRate: 40 })).amount, 3696);
});

test("경과연수는 대상마다 매뉴얼의 기준일로 묻는다", () => {
  const q = (category, method) => { const f = methodOf({ category, method }).fields.find((x) => x.k === "elapsed"); return [questionOf(f), f.from]; };
  assert.deepEqual(q("building", "standard"), ["지은 지 몇 년 됐나요?", "사용승인일(불분명하면 실제 사용한 날)"]); // 35쪽
  assert.deepEqual(q("facility", "simple"), ["설치한 지 몇 년 됐나요?", "설치일(준공일·사용일)"]); // 50·91쪽
  assert.deepEqual(q("machinery", "replacement"), ["만든 지 몇 년 됐나요?", "제작일"]); // 55쪽
  assert.deepEqual(q("tools", "individual"), ["만든 지 몇 년 됐나요?", "제작일"]); // 59쪽
  assert.deepEqual(q("furniture", "individual"), ["산 지 몇 년 됐나요?", "구입일"]); // 63쪽
  assert.deepEqual(q("householdGoods", "individual"), ["산 지 몇 년 됐나요?", "구입일"]); // 68쪽
  for (const c of CATEGORIES) for (const m of c.methods) for (const f of m.fields) if (f.type !== "loss") assert.ok(!/undefined/.test(questionOf(f) + (f.hint ?? "")), `${c.id}:${m.id}:${f.k}`);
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
