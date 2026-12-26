// 매뉴얼 공식을 앱 엔진과 따로(분수로 정확하게) 다시 계산해 결과를 맞춰 본다: node --test tests/audit.test.mjs
// 엔진 코드를 가져다 쓰지 않는다. 입력은 고정된 씨앗으로 만든 무작위 값이라 늘 같다.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { calcItem, calcCase, compositeResidualRate, residualRate } from "../src/engine.js";
import { CATEGORIES } from "../src/forms.js";

const J = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const ctx = { rules: J("rules.json"), householdGoods: J("householdGoods.json") };
const LOSS = J("lossRate.json");

// ── 정확한 분수 계산 ──
const gcd = (a, b) => { while (b) [a, b] = [b, a % b]; return a < 0n ? -a : a; };
const F = (n, d = 1n) => { const g = gcd(n, d) || 1n; return d < 0n ? [-n / g, -d / g] : [n / g, d / g]; };
const q = (v) => { if (Array.isArray(v)) return v; const s = String(v); assert.match(s, /^-?\d+(\.\d+)?$/); const [i, f = ""] = s.split("."); return F(BigInt(i + f), 10n ** BigInt(f.length)); };
const mul = (...xs) => xs.map(q).reduce((a, b) => F(a[0] * b[0], a[1] * b[1]));
const div = (a, b) => { a = q(a); b = q(b); return F(a[0] * b[1], a[1] * b[0]); };
const add = (...xs) => xs.map(q).reduce((a, b) => F(a[0] * b[1] + b[0] * a[1], a[1] * b[1]));
const sub = (a, b) => { b = q(b); return add(a, [-b[0], b[1]]); };
const lt = (a, b) => { const x = sub(a, b); return x[0] < 0n; };
const half = (v, digits = 0) => { // 사사오입(정확)
  const s = 10n ** BigInt(digits), [n, d] = q(v), neg = n < 0n, a = neg ? -n : n;
  const k = (2n * a * s + d) / (2n * d); return F(neg ? -k : k, s);
};
const num = (v) => Number(q(v)[0]) / Number(q(v)[1]);

// ── 매뉴얼 공식 ──
// 최종잔가율: 건물·부대설비·구축물·가재도구 20%(계수 0.8), 그 밖 10%(계수 0.9)
const COEF = { building: "0.8", facility: "0.8", structure: "0.8", householdGoods: "0.8", businessFacility: "0.9", machinery: "0.9", tools: "0.9", furniture: "0.9", otherTransport: "0.9", other: "0.9" };
const rateOf = (cat, e, l) => { // 잔가율(%) — 소수 셋째 자리에서 반올림
  const raw = sub(1, mul(COEF[cat], div(e, l))), floor = sub(1, COEF[cat]);
  return half(mul(lt(raw, floor) ? floor : raw, 100), 2);
};
const pct = (v) => div(v, 100);
const avg = (xs) => div(add(...xs), xs.length);
const band = (list, v, lo, hi) => list.find((x) => v >= x[lo] && (x[hi] == null || v < x[hi]));
const repairRef = (cat) => (i) => {
  const c = avg(i.quotes);
  if (i.replacementCost != null && lt(sub(c, i.sideCost ?? 0), mul(i.replacementCost, "0.2"))) return c;
  return mul(c, pct(rateOf(cat, i.elapsed, i.life)));
};
const dep = (cat, base) => (i) => mul(base(i), pct(rateOf(cat, i.elapsed, i.life)), pct(i.lossRate));
const now = (base) => (i) => mul(base(i), pct(i.lossRate));
const stock = (base) => (i) => { const v = sub(now(base)(i), i.salvage ?? 0); return v[0] < 0n ? q(0) : v; }; // 환입금액 공제
const REF = {
  "building:standard": dep("building", (i) => mul(i.unitPrice, i.area)),
  "building:demolition": (i) => mul(i.unitPrice, i.area, pct(half(mul(add("0.2", mul("0.8", div(i.remainingLife, i.life))), 100), 2)), pct(i.lossRate)),
  "building:cultural": (i) => q(i.appraisal),
  "facility:simple": dep("facility", (i) => mul(i.unitPrice, i.area, i.ratio)),
  "facility:actual": dep("facility", (i) => mul(i.unitPrice, i.units)),
  "structure:simple": dep("structure", (i) => mul(i.unitPrice, i.units)),
  "structure:book": now((i) => mul(i.bookValue, div(i.damagedUnits, i.totalUnits))),
  "structure:originalCost": dep("structure", (i) => mul(i.originalCost, pct(i.priceIndexPct), div(i.damagedUnits, i.totalUnits))),
  "businessFacility:simple": dep("businessFacility", (i) => mul(i.unitPrice, i.area)),
  "machinery:replacement": dep("machinery", (i) => mul(i.price, i.qty)),
  "otherTransport:replacement": dep("otherTransport", (i) => mul(i.price, i.qty)),
  "tools:individual": dep("tools", (i) => mul(i.price, i.qty)),
  "furniture:individual": dep("furniture", (i) => mul(i.price, i.qty)),
  "householdGoods:individual": dep("householdGoods", (i) => mul(i.price, i.qty)),
  "tools:lumpSum": (i) => mul(i.price, "0.5", pct(i.lossRate)),
  "householdGoods:lumpSum": (i) => mul(i.price, "0.5", pct(i.lossRate)),
  "furniture:simple": (i) => mul(i.unitPrice, i.area, "0.5", pct(i.lossRate)),
  "householdGoods:simple": (i) => {
    const t = ctx.householdGoods, a = band(t.area, i.areaM2, "minM2", "maxM2"), p = band(t.price, i.priceManwon, "minManwon", "maxManwon");
    const n = i.persons <= 2 ? 12268 : i.persons <= 4 ? 16196 : i.persons === 5 ? 22166 : 22954;
    return mul(add(mul(t.houseType.find((x) => x.id === i.houseType)[i.state], "0.1"), mul(a.value ?? a[i.state], "0.3"), mul(n, "0.2"), mul(p.value, "0.4")), pct(i.lossRate));
  },
  "vehicle:market": now((i) => mul(i.price, i.qty)),
  "vehicle:repair": (i) => avg(i.quotes),
  "inventory:book": stock((i) => q(i.value)),
  "inventory:estimate": stock((i) => div(i.annualSales, i.turnover)),
  "other:replacement": dep("other", (i) => mul(i.price, i.qty)),
  "artwork:restoration": (i) => q(i.cost), "valuables:restoration": (i) => q(i.cost), "animalPlant:treatment": (i) => q(i.cost),
  "artwork:appraisal": now((i) => mul(i.value, i.qty)), "valuables:appraisal": now((i) => mul(i.value, i.qty)),
  "animalPlant:market": now((i) => mul(i.price, i.qty)),
  "forest:difference": (i) => sub(i.before, i.residual),
  "other:current": now((i) => mul(i.value, i.qty)),
};
for (const c of ["machinery", "otherTransport"]) REF[`${c}:appraisal`] = now((i) => q(i.value));
for (const c of ["machinery", "otherTransport", "tools", "furniture"]) REF[`${c}:book`] = now((i) => q(i.value));
for (const c of ["building", "facility", "structure", "businessFacility", "machinery", "tools", "furniture", "householdGoods", "otherTransport"]) REF[`${c}:repair`] = repairRef(c);

// ── 무작위 입력 ──
let seed = 20261225;
const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
const dec = (a, b, d) => Number((a + rnd() * (b - a)).toFixed(rnd() < 0.5 ? 0 : d));
const pick = (xs) => xs[int(0, xs.length - 1)];
const lossOf = (table) => { const o = pick(LOSS[table].options); return int(o.min, o.max); };
const val = (f, item) => {
  switch (f.k) {
    case "lossRate": return f.type === "loss" ? lossOf(f.table) : pick([100, 100, 80, 65, 50, 33]);
    case "elapsed": return pick([int(0, 60), int(0, 60), Number((int(0, 400) / 12).toFixed(4))]);
    case "life": return pick([5, 6, 8, 9, 10, 12, 15, 30, 35, 45, 50, 55, 70, 75]);
    case "remainingLife": return int(0, item.life ?? 5);
    case "ratio": return pick([0.05, 0.1, 0.15, 0.2]);
    case "houseType": return pick(["apt", "otherMulti", "detached", "otherHouse"]);
    case "state": return pick(["상", "중", "하"]);
    case "persons": return int(1, 9);
    case "priceManwon": return pick([int(50, 1200), 100, 200, 300, 400, 500, 600, 700, 800]);
    case "areaM2": return pick([dec(20, 300, 2), 49.6, 82.6, 115.7, 132.2, 148.8, 165.3, 198.3, 231.4, 264.5]);
    case "area": case "units": return Math.max(0.5, dec(1, 900, 2));
    case "damagedUnits": return int(1, 40);
    case "totalUnits": return int(40, 200);
    case "priceIndexPct": return pick([103, 149, 252, 685]);
    case "turnover": return Math.max(0.5, dec(2, 42, 2));
    case "qty": return pick([1, 1, 2, 3, 7, 12]);
    case "quotes": return Array.from({ length: int(2, 3) }, () => int(10, 90000));
    case "sideCost": case "salvage": return pick([undefined, int(1, 9)]);
    case "residual": return int(0, 1000);
    case "before": return int(1000, 90000);
    default: return dec(1, 90000, 1);
  }
};

const METHODS = CATEGORIES.flatMap((c) => c.methods.map((m) => [c, m]));
test("모든 산정방식에 비교할 공식이 있다", () => {
  assert.deepEqual(METHODS.map(([c, m]) => `${c.id}:${m.id}`).filter((k) => !REF[k]), []);
});
for (const [c, m] of METHODS) test(`${c.name} · ${m.name}: 무작위 3,000건이 매뉴얼 공식과 1천원도 다르지 않다`, () => {
  for (let n = 0; n < 3000; n++) {
    const it = { category: c.id, method: m.id };
    for (const f of [...m.fields].sort((a, b) => (a.k === "life" ? -1 : b.k === "life" ? 1 : 0))) if (f.type !== "text") it[f.k] = val(f, it);
    if (m.id === "repair" && n % 3 === 0) it.replacementCost = num(avg(it.quotes)) * 5; // 딱 20% 경계
    if (it.replacementCost != null && !Number.isInteger(it.replacementCost)) it.replacementCost = Math.round(it.replacementCost);
    const want = num(half(REF[`${c.id}:${m.id}`](it)));
    assert.equal(calcItem(it, ctx).amount, want, JSON.stringify(it));
  }
});

// 화면·조사서에 적히는 산식 글을 그대로 계산해 본다: 한글 이름과 설명 괄호를 빼고 숫자와 기호만 남긴다
const evalText = (text) => {
  const t = text.replace(/ = [\d,]+천원$/, "").replace(/,/g, "")
    .replace(/\([^()]*[가-힣][^()]*\)/g, "").replace(/\[0\.2[^\]]*\] /, "") // 설명 괄호, 철거예정 잔가율의 풀이
    .replace(/[가-힣㎡·]+/g, " ").replace(/÷/g, "/").replace(/×/g, "*").replace(/−/g, "-").replace(/([\d.]+)%/g, "($1/100)");
  assert.match(t, /^[\d\s.()[\]*/+-]+$/, text);
  return Function(`return ${t.replace(/\[/g, "(").replace(/\]/g, ")")}`)();
};
test("산식 글을 그대로 계산하면 적힌 피해액이 나온다", () => {
  for (const [c, m] of METHODS) for (let n = 0; n < 200; n++) {
    const it = { category: c.id, method: m.id };
    for (const f of [...m.fields].sort((a, b) => (a.k === "life" ? -1 : b.k === "life" ? 1 : 0))) if (f.type !== "text") it[f.k] = val(f, it);
    const r = calcItem(it, ctx), got = Math.max(0, evalText(r.formula));
    // 산식에는 소수 넷째 자리까지만 적으므로(견적 평균 등) 그만큼은 어긋날 수 있다
    assert.ok(Math.abs(got - r.amount) <= 0.5 + 1e-6 + Math.abs(got) * 1e-6, `${r.formula} ← ${got} ${JSON.stringify(it)}`);
  }
});

test("잔가율: 경과 0~100년 × 내용연수 1~100년, 0.8·0.9 모두 셋째 자리 반올림 값과 같다", () => {
  for (let l = 1; l <= 100; l++) for (let e = 0; e <= 100; e++) {
    assert.equal(residualRate(0.2, e, l), num(rateOf("building", e, l)), `0.8 ${e}/${l}`);
    assert.equal(residualRate(0.1, e, l), num(rateOf("machinery", e, l)), `0.9 ${e}/${l}`);
  }
});

test("복합구조: 20% 이하면 주된 건물, 넘으면 면적 가중평균", () => {
  for (let n = 0; n < 5000; n++) {
    const parts = Array.from({ length: int(2, 4) }, () => ({ area: Math.max(0.1, dec(5, 900, 2)), rate: num(rateOf("building", int(0, 60), pick([30, 45, 50, 60, 75]))) }));
    if (n % 5 === 0) { const a = int(1, 99); parts.splice(0, 9, { area: a * 4, rate: 80 }, { area: a, rate: 40 }); } // 딱 20%
    const total = add(...parts.map((p) => p.area)), main = parts.reduce((a, b) => (b.area > a.area ? b : a));
    const other = div(sub(total, main.area), total);
    const want = !lt("0.2", other) ? main.rate : num(half(div(add(...parts.map((p) => mul(p.rate, p.area))), total), 2));
    assert.equal(compositeResidualRate(parts).rate, want, JSON.stringify(parts));
  }
});

test("사건 합계: 부동산×1.1 + 동산×1.1(예술품·귀중품은 그대로)", () => {
  const RE = new Set(["building", "facility", "structure", "businessFacility"]), EX = new Set(["artwork", "valuables"]);
  for (let n = 0; n < 2000; n++) {
    const items = Array.from({ length: int(1, 8) }, () => {
      const [c, m] = pick(METHODS), it = { category: c.id, method: m.id };
      for (const f of [...m.fields].sort((a, b) => (a.k === "life" ? -1 : b.k === "life" ? 1 : 0))) if (f.type !== "text") it[f.k] = val(f, it);
      return it;
    });
    const amt = items.map((it) => num(half(REF[`${it.category}:${it.method}`](it))));
    const s = (f) => items.reduce((a, it, i) => a + (f(it.category) ? amt[i] : 0), 0);
    const re = num(half(mul(s((k) => RE.has(k)), "1.1"))), mv = num(half(add(mul(s((k) => !RE.has(k) && !EX.has(k)), "1.1"), s((k) => EX.has(k)))));
    const r = calcCase(items, ctx);
    assert.deepEqual([r.subtotal, r.debris, r.realEstate, r.movable, r.total], [s(() => true), num(half(mul(s((k) => !EX.has(k)), "0.1"))), re, mv, re + mv]);
  }
});
