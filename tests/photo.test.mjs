// 5단계 시가조사표·현장사진·쇼핑 검색 — 도우미 함수, 중계 서버 /shop (모의 응답), AI 식별 없음
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handle, normalizeShop } from "../relay/worker.js";
import { mockFetch } from "../relay/mock.js";
import { resizePlan, shopLinks, wonToThousand, median, tableOfPicker } from "../src/photo.js";

test("사진 크기·쇼핑 검색 도우미", () => {
  const s = resizePlan(4032, 3024);
  assert.deepEqual(s, { w: 2000, h: 1500 }, "긴 변 2000px, 비율 유지");
  assert.deepEqual(resizePlan(800, 600), { w: 800, h: 600 }, "작은 사진은 그대로");
  assert.equal(tableOfPicker("price:goods"), "goods");
  assert.equal(tableOfPicker("structure"), null);
  assert.match(shopLinks("냉장고 830")[0].url, /query=%EB%83%89/);
  assert.equal(wonToThousand(1890500), 1891);
  assert.equal(median([2150000, 1890000, 2000000]), 2000000);
  assert.equal(median([1, 2]), 2, "짝수 개는 가운데 둘의 평균(반올림)");
});

// ── 중계 서버 ─────────────────────────────────────────
const ORIGIN = "http://localhost:5173";
const env = { DEV: true, APP_TOKEN: "tok", NAVER_CLIENT_ID: "i", NAVER_CLIENT_SECRET: "s" };

test("중계 /shop: 네이버 쇼핑 결과 정리(태그 제거·최저가·https 링크만)", async () => {
  const r = await handle(new Request(`http://relay/shop?q=${encodeURIComponent("냉장고 830")}`, { headers: { Origin: ORIGIN, "X-App-Token": "tok" } }), env, mockFetch);
  const d = await r.json();
  assert.equal(r.status, 200);
  assert.equal(d.items[0].title, "예시전자 양문형 냉장고 830L");
  assert.equal(d.items[0].price, 1890000);
  assert.equal(normalizeShop({ title: "a&amp;b", lprice: "100", link: "javascript:alert(1)" }).link, "");
  const nokey = await handle(new Request("http://relay/shop?q=abc", { headers: { Origin: ORIGIN, "X-App-Token": "tok" } }), { ...env, NAVER_CLIENT_ID: "" }, mockFetch);
  assert.equal(nokey.status, 400);
});

test("중계 서버: AI 사진 식별(/identify) 없음, GET만 받음", async () => {
  const hdr = { Origin: ORIGIN, "X-App-Token": "tok" };
  assert.equal((await handle(new Request("http://relay/identify", { headers: hdr }), env, mockFetch)).status, 404);
  const post = await handle(new Request("http://relay/identify", { method: "POST", headers: { ...hdr, "Content-Type": "application/json" }, body: "{}" }), env, mockFetch);
  assert.equal(post.status, 405);
  const pre = await handle(new Request("http://relay/shop", { method: "OPTIONS", headers: { Origin: ORIGIN } }), env, mockFetch);
  assert.doesNotMatch(pre.headers.get("access-control-allow-methods"), /POST/);
  const health = await (await handle(new Request("http://relay/health", { headers: hdr }), env, mockFetch)).json();
  assert.ok(!("ai" in health.keys));
  assert.doesNotMatch(readFileSync(new URL("../relay/worker.js", import.meta.url), "utf8"), /anthropic/i);
});

test("한국시간 표시: 세계표준시 저장값 → +9시간, 날짜 넘어감", async () => {
  const { kstStamp } = await import("../src/photo.js");
  assert.equal(kstStamp("2026-12-24T23:30:00.000Z"), "2026-12-25 08:30");
  assert.equal(kstStamp("2026-12-25T15:00:00.000Z"), "2026-12-26 00:00");
  assert.equal(kstStamp(undefined), "");
});
