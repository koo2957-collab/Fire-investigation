// 시험 상황 8건(tests/scenarios.mjs)을 실제 화면에서 한 질문씩 눌러 입력하고 금액을 확인한다.
// 사용: (앱 서버 실행 후) node tools/scenarios-e2e.mjs [브라우저 exe] [URL]
//   예) npm run serve  →  node tools/scenarios-e2e.mjs "C:/Program Files/Google/Chrome/Application/chrome.exe"
import { spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { SCENARIOS } from "../tests/scenarios.mjs";
import { CAT } from "../src/forms.js";

// 나눠서 동시에: 끝에 --part=1, --part=2, --part=3 (없으면 8건 전부). 입력량이 비슷하도록 나눈다.
const partArg = Number(process.argv.find((a) => a.startsWith("--part="))?.slice(7)) || 0;
const loads = [0, 0, 0], partOf = new Map();
for (const s of [...SCENARIOS].sort((a, b) => b.items.length - a.items.length)) { const i = loads.indexOf(Math.min(...loads)); loads[i] += s.items.length + 1; partOf.set(s, i + 1); }
const TARGETS = SCENARIOS.filter((s) => !partArg || partOf.get(s) === partArg);
const [browser = "C:/Program Files/Google/Chrome/Application/chrome.exe", url = "http://localhost:5173/"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
const port = 9334 + partArg * 10;
const profile = mkdtempSync(join(tmpdir(), "fd-scn-"));
const proc = spawn(browser, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=412,915", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let ws, seq = 0; const pending = new Map(); const problems = [];

async function connect() {
  let opened;
  for (let i = 0; i < 50 && !ws; i++) {
    try {
      const page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((t) => t.type === "page");
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); opened = new Promise((r) => ws.addEventListener("open", r, { once: true })); break; }
    } catch {}
    await sleep(200);
  }
  if (!ws) throw new Error("브라우저 연결 실패");
  await opened;
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    if (m.method === "Runtime.exceptionThrown") problems.push(`예외: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
  });
}
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function ev(expr) {
  const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
const HELPERS = `window.T = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  async click(t) { const b = [...document.querySelectorAll("button, a")].find((e) => e.textContent.trim().includes(t)); if (!b) throw new Error("버튼 없음: " + t); b.click(); await T.sleep(350); },
  async opt(t) { const all = [...document.querySelectorAll(".opt")]; const key = (b) => (b.querySelector("strong, .pct")?.textContent ?? b.textContent).trim();
    const b = all.find((x) => key(x) === t) ?? all.find((x) => key(x).startsWith(t)); if (!b) throw new Error("선택 카드 없음: " + t + " @ " + location.hash); b.click(); await T.sleep(450); },
  async page(k) { location.hash = location.hash.split("/").slice(0, 5).join("/") + "/" + k; await T.sleep(250); },
  async step(k) { location.hash = location.hash.split("/").slice(0, 3).join("/") + "/s/" + k; await T.sleep(350); },
  async fill(v) { const i = document.querySelector("main .fields input[inputmode], main details.manual input[inputmode]"); if (!i) throw new Error("입력칸 없음 @ " + location.hash);
    i.value = String(v); i.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(60); },
  async label(v) { const i = document.querySelector("main input.bigin"); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(60); },
  amt: () => Number((document.querySelector(".rescard .big-amt")?.firstChild?.textContent ?? "").replace(/,/g, "")) || null,
};`;

const fails = [];
const check = (name, got, want) => { const ok = got === want; if (!ok) fails.push(`${name}: 앱 ${got} ≠ 기대 ${want}`); console.log(`${ok ? "✓" : "✗"} ${name} ${got?.toLocaleString?.("ko-KR") ?? got}`); };
const num = (s) => Number(String(s).replace(/[^\d]/g, ""));

try {
  await connect();
  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 1, mobile: true });
  await send("Page.navigate", { url }); await sleep(1500);
  await ev(HELPERS);
  for (const s of TARGETS) {
    console.log(`\n■ ${s.no}. ${s.title}`);
    await ev(`location.hash = "#/"; await T.sleep(400); await T.click("새 사건"); await T.sleep(300);
      const n = document.querySelector("main input"); n.value = ${JSON.stringify(`시험 ${s.no}. ${s.title}`)}; n.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(100);`);
    for (const x of s.items) {
      const cat = CAT[x.cat];
      await ev(`await T.step(${JSON.stringify(x.cat)}); await T.click(${JSON.stringify(`${cat.name} `)} + (document.querySelector(".catsum") ? "하나 더 추가" : "추가")); await T.label(${JSON.stringify(x.label)});`);
      if (x.method && cat.methods.length > 1) await ev(`await T.page("method"); await T.opt(${JSON.stringify(x.method)});`);
      for (const [k, v] of x.ask) await ev(`await T.page(${JSON.stringify(k)}); ${v?.opt ? `await T.opt(${JSON.stringify(v.opt)});` : `await T.fill(${JSON.stringify(v)});`}`);
      if (x.loss != null) await ev(`await T.page("lossRate"); const b = [...document.querySelectorAll(".lossopt")].find((o) => o.querySelector(".pct").textContent.startsWith(${JSON.stringify(`${x.loss}%`)})); if (!b) throw new Error("손해율 카드 없음 ${x.loss}%"); b.click(); await T.sleep(450);`);
      const got = await ev(`await T.page("check"); return T.amt();`);
      check(`  ${cat.name} · ${x.label}`, got, x.expect);
    }
    const sum = await ev(`await T.step("done"); const rows = Object.fromEntries([...document.querySelectorAll("table.sum tr")].map((tr) => [tr.querySelector("th").textContent, tr.querySelector("td").textContent]));
      return { total: document.querySelector(".card.total .big-amt").firstChild.textContent, subtotal: rows["피해액 합계"], debris: rows["잔존물제거비 (×10%)"], re: rows["부동산 (소계×1.1)"], mv: rows["동산 (소계×1.1)"] };`);
    check("  피해액 합계", num(sum.subtotal), s.total.subtotal);
    check("  잔존물제거비", num(sum.debris), s.total.debris);
    check("  부동산", num(sum.re.split("→").pop()), s.total.realEstate);
    check("  동산", num(sum.mv.split("→").pop()), s.total.movable);
    check("  총 피해액", num(sum.total), s.total.total);
  }
} catch (e) {
  fails.push(`실행 오류: ${e.message}`); console.log("✗ 실행 오류:", e.message);
} finally {
  for (const p of problems) { fails.push(p); console.log("!", p); }
  console.log(fails.length ? `\n문제 ${fails.length}건\n${fails.join("\n")}` : `\n시험 상황 ${TARGETS.length}건 모두 화면에서 기대 금액과 일치`);
  try { ws?.close(); } catch {}
  proc.kill();
  process.exitCode = fails.length ? 1 : 0;
}
