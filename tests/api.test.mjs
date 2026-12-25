// 중계 서버 연결 실패를 원인별로 알려 주는지 검사
import { test } from "node:test";
import assert from "node:assert/strict";
const mem = new Map();
globalThis.localStorage = { getItem: (k) => mem.get(k) ?? null, setItem: (k, v) => mem.set(k, v) };
globalThis.location = { origin: "https://app.example" };
let online = true;
Object.defineProperty(globalThis, "navigator", { value: { get onLine() { return online; } }, configurable: true });
const { relay, saveRelaySettings, relaySettings, failReason } = await import("../src/api.js");
const R = "https://relay.example";
async function msg(token, f, url = R) {
  saveRelaySettings({ url, token }); const calls = [];
  globalThis.fetch = async (u, o) => { calls.push(o); return f(o); };
  try { await relay("/health"); return ["연결됨", calls]; } catch (e) { return [e.message, calls]; }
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
  saveRelaySettings({ url: R + "/health/", token: "" }); assert.equal(relaySettings().url, R);
});
