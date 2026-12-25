// 중계 서버 연결 실패를 원인별로 알려 주는지 검사
import { test } from "node:test";
import assert from "node:assert/strict";
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
globalThis.location = { origin: "https://app.example" };
let online = true;
Object.defineProperty(globalThis, "navigator", { value: { get onLine() { return online; } }, configurable: true });
const { relay, connectRelay, relaySettings, failReason, isTransient, failAdvice, DEFAULT_RELAY } = await import("../src/api.js");
const R = "https://relay.example";
async function msg(token, f, url = R) {
  const calls = [];
  globalThis.fetch = async (u, o) => { calls.push(o); return f(o); };
  try { await connectRelay({ url, token }); return ["연결됨", calls]; } catch (e) { return [e.message, calls]; }
}
const down = () => { throw new TypeError("Failed to fetch"); };
const corsBlocked = (o) => { if (o.mode === "no-cors") return {}; throw new TypeError("Failed to fetch"); };

test("연결: 접근코드에 한글이 섞이면 보내기 전에 알림", async () => {
  const [m, calls] = await msg("ㅁtest", down);
  assert.match(m, /한글/); assert.equal(calls.length, 0);
});
test("연결: 인터넷 끊김 / 서버를 못 찾음 / 받지 않음을 구별", async () => {
  online = false; assert.match((await msg("x", down))[0], /인터넷에 연결되어 있지/); online = true;
  assert.match((await msg("x", down))[0], /찾지 못했습니다.*오타/);
  const [m, calls] = await msg("x", corsBlocked);
  assert.match(m, /지금 연 주소: https:\/\/app\.example/);
  assert.equal(calls[1].headers, undefined, "확인 요청에는 접근코드를 보내지 않음");
  assert.match(failReason({ online: true, reachable: true, app: "http://localhost:5173" }), /개발용 주소/);
});
test("연결: 빈 코드·틀린 코드·앱 주소·/health", async () => {
  const no = () => new Response('{"error":"접근코드가 맞지 않습니다"}', { status: 401 });
  assert.match((await msg("", no))[0], /비어 있습니다/);
  assert.equal((await msg("wrong", no))[0], "접근코드가 맞지 않습니다");
  assert.match((await msg("x", no, "https://app.example"))[0], /앱 주소가 들어/);
  assert.match((await msg("x", no, "relay.example"))[0], /https:\/\//);
});
test("저장: 연결될 때만 저장하고, 안 되면 전 설정을 지킨다", async () => {
  const ok = (o) => (o.headers?.["X-App-Token"] === "good" ? Response.json({ ok: true, keys: { juso: true } }) : new Response('{"error":"접근코드가 맞지 않습니다"}', { status: 401 }));
  mem.clear();
  assert.equal((await msg("bad", ok))[0], "접근코드가 맞지 않습니다");
  assert.equal(mem.size, 0, "처음부터 틀리면 아무것도 저장하지 않는다");
  assert.equal((await msg(" good ", ok, R + "/health/"))[0], "연결됨");
  const saved = { url: R, token: "good", own: R, ready: true };
  assert.deepEqual(relaySettings(), saved);
  await msg("bad", ok); await msg("good", down, "https://typo.example");
  assert.match((await msg("good", () => Response.json({ hello: 1 }), "https://other.example"))[0], /중계 서버가 아닌 주소/);
  assert.deepEqual(relaySettings(), saved, "실패해도 전 설정 그대로");
  const seen = []; globalThis.fetch = async (u, o) => { seen.push(String(u), o.headers["X-App-Token"]); return Response.json({}); };
  await relay("/juso"); assert.deepEqual(seen, [R + "/juso", "good"], "평소 조회는 저장한 설정으로");
});
test("기본 중계 서버: 접근코드만 넣으면 되고, 넣기 전에는 아무 데도 보내지 않는다", async () => {
  mem.clear(); const seen = [];
  globalThis.fetch = async (u, o) => { seen.push(String(u), o.headers["X-App-Token"]); return Response.json({ ok: true, keys: {} }); };
  await assert.rejects(relay("/address", { q: "하단동" }), /접근코드를 먼저 넣으세요/);
  await assert.rejects(connectRelay({ url: "", token: " " }), /접근코드를 넣으세요/);
  assert.equal(seen.length, 0);
  await connectRelay({ url: "", token: "good" });
  assert.deepEqual(seen, [DEFAULT_RELAY + "/health", "good"]);
  assert.deepEqual(relaySettings(), { url: DEFAULT_RELAY, token: "good", own: "", ready: true });
  mem.set("fd.relayUrl", DEFAULT_RELAY); // 예전 버전에서 주소까지 넣어 둔 기기
  assert.deepEqual(relaySettings(), { url: DEFAULT_RELAY, token: "good", own: "", ready: true });
  mem.set("fd.relayUrl", DEFAULT_RELAY.replace("fire", "Fire")); // 대문자로 넣어 둔 기기
  assert.deepEqual(relaySettings(), { url: DEFAULT_RELAY, token: "good", own: "", ready: true });
  const f = (own) => failReason({ online: true, reachable: false, app: "https://app.example", own });
  assert.ok(!f(false).includes("오타") && f(true).includes("오타"), "기본 주소일 때는 주소 오타를 묻지 않는다");
  assert.ok(!f(false).includes("중계") && !failReason({ online: true, reachable: true, app: "https://app.example" }).includes("중계"));
});
test("접근코드는 앱 파일에 적혀 있지 않다", async () => {
  const src = (await import("node:fs")).readFileSync(new URL("../src/api.js", import.meta.url), "utf8");
  assert.ok(!/(token|TOKEN)["']?\s*[:=]\s*["'][^"']{4,}["']/.test(src.replace('token: "fd.relayToken"', "")));
});
test("조회 실패: 공공 서버 일시 오류만 저절로 다시 하고, 까닭마다 할 일을 알려 준다", async () => {
  const E = (message, status) => Object.assign(new Error(message), { status });
  assert.ok(isTransient(E("공공 API 응답 오류 500", 502)) && isTransient(E("공공 API 응답이 늦습니다(시간 초과)", 502)));
  assert.ok(!isTransient(E("접근코드가 맞지 않습니다", 401)) && !isTransient(E("공공 API 응답 오류 500: X — 일일 호출 한도 초과", 502)) && !isTransient(new Error("인터넷에 연결되어 있지 않습니다")));
  assert.match(failAdvice("건축물대장: 공공 API 응답 오류 500").text, /다시 조회/);
  assert.ok(failAdvice("접근코드가 맞지 않습니다").settings);
  assert.match(failAdvice("일일 호출 한도 초과").text, /내일/);
  globalThis.fetch = async () => Response.json({ error: "공공 API 응답 오류 500" }, { status: 502 });
  await assert.rejects(relay("/building"), (e) => e.status === 502 && isTransient(e));
});
