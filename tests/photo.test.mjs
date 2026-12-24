// 5단계 사진 시가조사표 — 용량 읽기, 후보 고르기, 중계 서버 /identify·/shop (모의 응답)
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handle, normalizeShop } from "../relay/worker.js";
import { mockFetch } from "../relay/mock.js";
import { sizeRanges, matchPriceRows, vocabOf, resizePlan, shopQuery, shopLinks, wonToThousand, median } from "../src/photo.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}.json`, import.meta.url), "utf8")).rows;
const goods = load("priceGoods");
const top = (ai, rows = goods) => matchPriceRows(ai, rows, { limit: 3 }).map((c) => c.row.item);

test("용량·크기 읽기: 범위·이상·이하·괄호 환산·단일값", () => {
  const r = (s) => sizeRanges(s).map(({ unit, lo, hi, open }) => [unit, lo, hi, open ?? ""]);
  assert.deepEqual(r("양문형냉장고 500 ~ 600ℓ"), [["L", 500, 600, ""]]);
  assert.deepEqual(r("4도어냉장고 911ℓ이상"), [["L", 911, Infinity, "이상"]]);
  assert.deepEqual(r("김치냉장고 뚜껑식 150ℓ 미만"), [["L", 0, 150, "미만"]]);
  assert.deepEqual(r("김치냉장고 스탠드식 ~ 210ℓ"), [["L", 0, 210, ""]]);
  assert.deepEqual(r("벽걸이형 19㎡ (6평) 이하"), [["m2", 0, 19, "이하"], ["py", 0, 6, "이하"]]);
  assert.deepEqual(r("벽걸이형 22.8㎡~29.8㎡ (7~9평)"), [["m2", 22.8, 29.8, ""], ["py", 7, 9, ""]]);
  assert.deepEqual(r("LED TV - 43 ~ 50인치"), [["in", 43, 50, ""]]);
  assert.deepEqual(r("드럼세탁기 - 용량 10 ~ 11Kg"), [["kg", 10, 11, ""]]);
  assert.deepEqual(r("65형"), [["in", 65, 65, ""]]);
  assert.deepEqual(r("1.5kW"), [["W", 1500, 1500, ""]]);
  assert.deepEqual(r("벽걸이형"), [], "숫자 없는 '형'은 단위가 아님");
});

test("후보: 양문형 냉장고 830ℓ → 양문형냉장고 801~910ℓ가 맨 위", () => {
  const c = matchPriceRows({ name: "양문형 냉장고", tableNames: ["냉장고"], spec: "양문형", size: "830ℓ" }, goods);
  assert.equal(c[0].row.item, "냉장고 양문형냉장고 801 ~ 910ℓ");
  assert.ok(c[0].why.includes("830ℓ 범위"));
  assert.ok(c.every((x) => x.row.name === "냉장고"), "품명이 맞는 행만 후보");
});

test("후보: 형·식 끝말 무시(스탠드형=스탠드식), 평수·kg 범위", () => {
  assert.equal(top({ name: "김치냉장고", tableNames: ["냉장고"], spec: "스탠드형", size: "320ℓ" })[0], "냉장고 김치냉장고 스탠드식 300 ~ 339ℓ");
  assert.equal(top({ name: "벽걸이 에어컨", tableNames: ["에어컨디셔너"], spec: "벽걸이형", size: "8평" })[0], "에어컨디셔너 벽걸이형 22.8㎡~29.8㎡ (7~9평)");
  assert.equal(top({ name: "드럼세탁기", tableNames: ["세탁기"], spec: "드럼식", size: "21kg" })[0], "세탁기 드럼세탁기 - 용량 20Kg 이상");
});

test("후보: LED는 OLED에 걸리지 않음, 품명 목록이 비어도 이름으로 찾음", () => {
  const c = matchPriceRows({ name: "LED TV", tableNames: ["텔레비전(TV)"], spec: "LED", size: "55인치" }, goods);
  assert.ok(!c[0].row.item.includes("OLED"));
  assert.match(c[0].row.item, /LED TV - 51 ~ 59인치/);
  assert.ok(top({ name: "세탁기", tableNames: [], spec: "", size: "" }).length > 0);
  assert.deepEqual(top({ name: "우주선", tableNames: [], spec: "", size: "" }), [], "표에 없는 품목은 후보 없음");
});

test("기계·공구 표에도 같은 방식", () => {
  const m = top({ name: "항온항습기", tableNames: ["항온항습기"], spec: "수냉식", size: "" }, load("priceMachinery"));
  assert.match(m[0], /항온항습기 수냉식/);
  assert.match(top({ name: "망치", tableNames: ["망치"], spec: "", size: "" }, load("priceTools"))[0], /^망치/);
});

test("품명 목록·사진 크기·쇼핑 검색 도우미", () => {
  const v = vocabOf(goods);
  assert.match(v, /^계절용 기기: 에어컨디셔너, /);
  assert.ok(v.length < 12000, "중계 서버 상한 안");
  assert.ok(vocabOf(load("priceMachinery")).length < 12000);
  const s = resizePlan(4032, 3024);
  assert.ok(Math.max(s.w, s.h) <= 2000 && Math.ceil(s.w / 28) * Math.ceil(s.h / 28) <= 4784);
  assert.deepEqual(resizePlan(800, 600), { w: 800, h: 600 }, "작은 사진은 그대로");
  assert.equal(shopQuery({ name: "냉장고", size: "830ℓ", maker: "예시전자", model: "" }), "예시전자 냉장고 830ℓ");
  assert.equal(shopQuery({ name: "냉장고", size: "830ℓ", maker: "예시전자", model: "RF84" }), "예시전자 RF84", "모델명이 있으면 모델명으로");
  assert.match(shopLinks("냉장고 830")[0].url, /query=%EB%83%89/);
  assert.equal(wonToThousand(1890500), 1891);
  assert.equal(median([2150000, 1890000, 2000000]), 2000000);
  assert.equal(median([1, 2]), 2, "짝수 개는 가운데 둘의 평균(반올림)");
});

// ── 중계 서버 ─────────────────────────────────────────
const ORIGIN = "http://localhost:5173";
const env = { DEV: true, APP_TOKEN: "tok", ANTHROPIC_API_KEY: "k", NAVER_CLIENT_ID: "i", NAVER_CLIENT_SECRET: "s" };
const IMG = "A".repeat(400);
async function post(body, { e = env, f = mockFetch, token = "tok" } = {}) {
  const r = await handle(new Request("http://relay/identify", { method: "POST", headers: { Origin: ORIGIN, "Content-Type": "application/json", ...(token ? { "X-App-Token": token } : {}) }, body: JSON.stringify(body) }), e, f);
  return { status: r.status, body: await r.json() };
}

test("중계 /identify: Claude API 요청 모양(모델·구조화 출력·대체 모델·사진)과 결과 정리", async () => {
  let sent;
  const spy = async (u, init) => { sent = { url: String(u), init, body: JSON.parse(init.body) }; return mockFetch(u, init); };
  const { status, body } = await post({ image: IMG, mediaType: "image/jpeg", table: "goods", vocab: vocabOf(goods) }, { f: spy });
  assert.equal(status, 200);
  assert.equal(sent.url, "https://api.anthropic.com/v1/messages");
  const hdr = new Headers(sent.init.headers);
  assert.equal(hdr.get("authorization"), "Bearer k", "SDK 1.x: API 키를 Bearer로 보냄");
  assert.match(hdr.get("anthropic-beta") ?? "", /server-side-fallback-2026-07-01/);
  assert.equal(sent.body.model, "claude-opus-5-5");
  assert.equal(sent.body.fallbacks, "default");
  assert.equal(sent.body.output_config.format.type, "json_schema");
  assert.equal(sent.body.output_config.effort, "medium");
  assert.ok(!("thinking" in sent.body) && !("temperature" in sent.body));
  const content = sent.body.messages[0].content;
  assert.equal(content.find((x) => x.type === "image").source.data, IMG);
  assert.match(content[0].text, /별표10/);
  assert.ok(!JSON.stringify(sent.body).includes("1203호"), "사건 자료 없음");
  assert.equal(body.items[0].name, "양문형 냉장고");
  assert.deepEqual(body.items[0].tableNames, ["냉장고"]);
  assert.equal(body.items[0].confidence, "medium");
});

test("중계 /identify: 입력 검사·접근코드·거절 처리", async () => {
  assert.equal((await post({ image: IMG, mediaType: "image/gif", table: "goods" })).status, 400, "형식");
  assert.equal((await post({ image: "x", mediaType: "image/jpeg", table: "goods" })).status, 400, "사진 없음");
  assert.equal((await post({ image: IMG, mediaType: "image/jpeg", table: "cars" })).status, 400, "표 종류");
  assert.equal((await post({ image: IMG, mediaType: "image/jpeg", table: "goods" }, { token: "" })).status, 401);
  const noTok = await post({ image: IMG, mediaType: "image/jpeg", table: "goods" }, { e: { ...env, DEV: false, APP_TOKEN: "", ALLOWED_ORIGINS: ORIGIN }, token: "" });
  assert.equal(noTok.status, 400, "접근코드 없는 운영 서버는 사진 인식을 열지 않음");
  assert.match(noTok.body.error, /APP_TOKEN/);
  assert.equal((await post({ image: IMG, mediaType: "image/jpeg", table: "goods" }, { e: { ...env, ANTHROPIC_API_KEY: "" } })).status, 502);
  const get = await handle(new Request("http://relay/identify", { headers: { Origin: ORIGIN, "X-App-Token": "tok" } }), env, mockFetch);
  assert.equal(get.status, 405);
  const refusal = async () => new Response(JSON.stringify({ id: "m", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: "refusal", stop_details: { type: "refusal", category: null, explanation: "" }, usage: { input_tokens: 1, output_tokens: 0 } }), { status: 200, headers: { "Content-Type": "application/json" } });
  const r = await post({ image: IMG, mediaType: "image/jpeg", table: "goods" }, { f: refusal });
  assert.equal(r.status, 400);
  assert.match(r.body.error, /거절/);
  const bad = async () => new Response(JSON.stringify({ type: "error", error: { type: "authentication_error", message: "invalid x-api-key" } }), { status: 401, headers: { "Content-Type": "application/json" } });
  assert.match((await post({ image: IMG, mediaType: "image/jpeg", table: "goods" }, { f: bad })).body.error, /인증키가 맞지 않습니다/);
});

test("중계 /shop: 네이버 쇼핑 결과 정리(태그 제거·최저가·https 링크만)", async () => {
  const r = await handle(new Request(`http://relay/shop?q=${encodeURIComponent("냉장고 830")}`, { headers: { Origin: ORIGIN, "X-App-Token": "tok" } }), env, mockFetch);
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.items[0].title, "예시전자 양문형 냉장고 830L");
  assert.equal(d.items[0].price, 1890000);
  assert.equal(normalizeShop({ title: "a&amp;b", lprice: "100", link: "javascript:alert(1)" }).link, "");
  const nokey = await handle(new Request("http://relay/shop?q=abc", { headers: { Origin: ORIGIN, "X-App-Token": "tok" } }), { ...env, NAVER_CLIENT_ID: "" }, mockFetch);
  assert.equal(nokey.status, 400);
  const pre = await handle(new Request("http://relay/identify", { method: "OPTIONS", headers: { Origin: ORIGIN } }), env, mockFetch);
  assert.match(pre.headers.get("access-control-allow-methods"), /POST/);
  assert.match(pre.headers.get("access-control-allow-headers"), /Content-Type/);
});
