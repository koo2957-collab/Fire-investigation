// 5단계 사진 시가조사표 — AI 식별 결과를 시가조사표(별표8~10) 후보 행으로 바꾸는 순수 함수들.
// AI는 품명·형식·용량을 '추정'할 뿐이고, 단가는 언제나 표의 행(또는 조사자 확인가)에서 온다.
import { norm } from "./data.js";

// 항목 종류 → 시가조사표
export const TABLE_OF = { machinery: "machinery", tools: "tools", furniture: "goods", householdGoods: "goods" };
export const TABLE_FILE = { machinery: "priceMachinery", tools: "priceTools", goods: "priceGoods" };
export const TABLE_TITLE = { machinery: "별표8", tools: "별표9", goods: "별표10" };
export const tableOfPicker = (picker) => (picker?.startsWith("price:") ? picker.slice(6) : null);

// 재구입비 근거 종류(조사서에 적는다)
export const PRICE_SOURCES = ["시가조사표", "조사자 확인가", "장부", "감정서", "견적서"];

// AI에 함께 줄 품명 목록: "분류: 품명, 품명…" (표 자료일 뿐 사건 자료가 아님)
export function vocabOf(rows) {
  const by = new Map();
  for (const r of rows) {
    const k = r.cat ?? "";
    if (!by.has(k)) by.set(k, new Set());
    by.get(k).add(r.name);
  }
  return [...by].map(([k, s]) => `${k ? `${k}: ` : ""}${[...s].join(", ")}`).join("\n");
}

// ── 용량·크기 읽기 ────────────────────────────────────
const UNIT = String.raw`(ℓ|리터|L|l|인치|"|형|kg|㎏|킬로그램|킬로|㎡|m2|m²|평|kW|KW|W|톤|ton)`;
const NUM = String.raw`(\d+(?:\.\d+)?)`;
function unitOf(u) {
  const x = u.toLowerCase();
  if (["ℓ", "리터", "l"].includes(x)) return "L";
  if (["인치", '"', "형"].includes(x)) return "in";
  if (["kg", "㎏", "킬로그램", "킬로"].includes(x)) return "kg";
  if (["㎡", "m2", "m²"].includes(x)) return "m2";
  if (x === "평") return "py";
  if (["kw", "w"].includes(x)) return "W";
  return "ton";
}
const scale = (u, v) => (u.toLowerCase() === "kw" ? v * 1000 : v);

// 문자열에서 {unit, lo, hi} 범위들을 뽑는다. 예: "500 ~ 600ℓ", "911ℓ이상", "19㎡ (6평) 이하", "~ 210ℓ", "65형"
export function sizeRanges(text) {
  let s = ` ${String(text ?? "").replace(/,(?=\d{3})/g, "")} `;
  const out = [];
  const eat = (re, fn) => { s = s.replace(re, (...m) => { fn(m); return " ".repeat(m[0].length); }); };
  const bound = (u, v, mod) => {
    const unit = unitOf(u), x = scale(u, Number(v));
    out.push(/이하|미만/.test(mod) ? { unit, lo: 0, hi: x, open: mod } : { unit, lo: x, hi: Infinity, open: mod });
  };
  // 형 단위는 숫자 바로 뒤에서만(벽걸이형 같은 낱말 제외)
  const U = (pre = String.raw`\s*`) => `${pre}${UNIT}`;
  // ① 19㎡ (6평) 이하 — 괄호 속 환산값에도 같은 조건
  eat(new RegExp(`${NUM}${U()}\\s*\\(\\s*${NUM}${U()}\\s*\\)\\s*(이하|미만|이상|초과)`, "gi"), (m) => { bound(m[2], m[1], m[5]); bound(m[4], m[3], m[5]); });
  // ② 500 ~ 600ℓ, 22.8㎡~29.8㎡
  eat(new RegExp(`${NUM}(?:${U()})?\\s*[~∼～]\\s*${NUM}${U()}`, "gi"), (m) => {
    const unit = unitOf(m[4]);
    out.push({ unit, lo: scale(m[4], Number(m[1])), hi: scale(m[4], Number(m[3])) });
  });
  // ③ 911ℓ이상, 24인치 이하, 150ℓ 미만
  eat(new RegExp(`${NUM}${U()}\\s*\\)?\\s*(이하|미만|이상|초과)`, "gi"), (m) => bound(m[2], m[1], m[3]));
  // ④ ~ 210ℓ
  eat(new RegExp(`[~∼～]\\s*${NUM}${U()}`, "gi"), (m) => out.push({ unit: unitOf(m[2]), lo: 0, hi: scale(m[2], Number(m[1])) }));
  // ⑤ 단일 값: 830ℓ, 65인치, 65형, 21kg
  eat(new RegExp(`${NUM}${U("")}(?![가-힣A-Za-z])|${NUM}\\s+(ℓ|리터|인치|kg|㎏|㎡|평|kW|톤)`, "gi"), (m) => {
    const v = m[1] ?? m[3], u = m[2] ?? m[4];
    out.push({ unit: unitOf(u), lo: scale(u, Number(v)), hi: scale(u, Number(v)) });
  });
  return out;
}
const inRange = (v, r) => (r.open === "미만" ? v < r.hi : r.open === "초과" ? v > r.lo : v >= r.lo && v <= r.hi);

// ── 후보 고르기 ───────────────────────────────────────
// ai: { name, tableNames[], spec, size } → [{ row, score, why[] }] (점수 높은 순)
export function matchPriceRows(ai, rows, { limit = 8 } = {}) {
  const names = (ai.tableNames ?? []).map(norm).filter(Boolean);
  const aiName = norm(ai.name);
  const sizes = sizeRanges(ai.size).length ? sizeRanges(ai.size) : sizeRanges(`${ai.spec ?? ""} ${ai.name ?? ""}`);
  const want = sizes.find((x) => x.lo === x.hi) ?? null;
  // 낱말: '스탠드형'·'스탠드식'처럼 끝의 형·식은 떼고 비교한다
  const words = [...new Map(`${ai.name ?? ""} ${ai.spec ?? ""}`.split(/[\s,/()·]+/).map(norm)
    .map((raw) => [raw.length >= 3 ? raw.replace(/[형식]$/, "") : raw, raw]).filter(([w]) => w.length >= 2))]; // [비교할 말, 원래 말]
  const has = (t, w) => (/^[a-z0-9]+$/.test(w) ? new RegExp(`(^|[^a-z])${w}`).test(t) : t.includes(w)); // LED가 OLED에 걸리지 않게

  const out = [];
  rows.forEach((row, i) => {
    const rn = norm(row.name), t = norm(row.item);
    let score = 0;
    const why = [];
    if (names[0] === rn) { score += 10; why.push("품명 일치"); }
    else if (names.includes(rn)) { score += 8; why.push("품명 일치"); }
    else if (rn.length >= 2 && aiName.includes(rn)) { score += 5; why.push("품명 유사"); }
    if (!score) return;
    const hit = words.filter(([w]) => w !== rn && !rn.includes(w) && has(t, w));
    if (hit.length) { score += 2 * hit.length; why.push(`형식 '${hit.map(([, raw]) => raw).join(", ")}'`); }
    if (want) {
      const same = sizeRanges(row.spec).filter((r) => r.unit === want.unit);
      const label = `${want.lo}${{ L: "ℓ", in: "인치", kg: "kg", m2: "㎡", py: "평", W: "W", ton: "톤" }[want.unit]}`;
      const inside = same.filter((r) => inRange(want.lo, r));
      if (inside.some((r) => !r.open)) { score += 5; why.push(`${label} 범위`); }
      else if (inside.length) { score += 3; why.push(`${label} 범위(${inside[0].open})`); }
      else if (same.some((r) => Math.min(Math.abs(want.lo - r.lo), Math.abs(want.lo - r.hi)) <= want.lo * 0.1)) { score += 1; why.push(`${label} 근접`); }
      else if (same.length) score -= 2;
    }
    out.push({ row, score, why, i });
  });
  return out.sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit).map(({ i, ...x }) => x);
}

// ── 표에 없는 품목: 쇼핑 검색 ─────────────────────────
export const shopQuery = (ai) => [ai.maker, ai.model || ai.name, ai.model ? "" : ai.size].filter(Boolean).join(" ").replace(/\s+/g, " ").trim();
export const shopLinks = (q) => [
  { name: "네이버 쇼핑", url: `https://search.shopping.naver.com/search/all?query=${encodeURIComponent(q)}` },
  { name: "다나와", url: `https://search.danawa.com/dsearch.php?query=${encodeURIComponent(q)}` },
];
export const wonToThousand = (won) => Math.round(Number(won) / 1000);
export const median = (xs) => {
  const a = xs.filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
};

// ── 사진 크기 ─────────────────────────────────────────
// 긴 변·화소 상한 안에서 비율을 지켜 줄인다(Claude 고해상도 한도: 긴 변 2576px, 4784토큰 ≒ 28×28 칸).
export function resizePlan(w, h, { maxEdge = 2000, maxTokens = 4784 } = {}) {
  let k = Math.min(1, maxEdge / Math.max(w, h));
  const tokens = (s) => Math.ceil((w * s) / 28) * Math.ceil((h * s) / 28);
  while (tokens(k) > maxTokens) k *= 0.97;
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

export const CONFIDENCE = { high: "높음", medium: "보통", low: "낮음" };
