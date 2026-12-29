// 화면 점검: 헤드리스 Chrome/Edge를 CDP로 조작해 제5장 아파트 예시를 입력하고 결과를 확인한다.
// 사용: (서버 실행 후) node tools/e2e.mjs <브라우저 exe 경로> <스크린샷 폴더> [URL]
import { spawn } from "node:child_process";
import { mkdirSync, writeFileSync, mkdtempSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";

// 나눠서 동시에: 끝에 --part=1 ~ --part=4 (없으면 전부 차례로). 부분끼리는 서로 기대지 않는다.
const partArg = Number(process.argv.find((a) => a.startsWith("--part="))?.slice(7)) || 0;
const run = (n) => !partArg || partArg === n;
const [browser, shotDir, url = "http://localhost:5173/"] = process.argv.slice(2).filter((a) => !a.startsWith("--"));
if (!browser || !shotDir) { console.error("사용: node tools/e2e.mjs <browser.exe> <shotDir> [url]"); process.exit(2); }
mkdirSync(shotDir, { recursive: true });
const port = 9333 + partArg * 10;
const relayPort = 8787 + partArg * 20;
const profile = mkdtempSync(join(tmpdir(), "fd-e2e-"));
const proc = spawn(browser, ["--headless=new", `--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, "--window-size=412,915", "--no-first-run", "about:blank"], { stdio: "ignore" });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// 모의 중계 서버(인증키 없이 주소 연동 화면 점검)
const relayProc = spawn(process.execPath, [fileURLToPath(new URL("./relay-dev.mjs", import.meta.url)), "--mock", "--port", String(relayPort)], { stdio: "ignore" });

let ws, seq = 0; const pending = new Map(); const problems = []; let chooser = null;

// 시험 사진(PNG 320×240 색 띠) — 현장사진 보관 점검용(내용은 상관없다)
function testPng(w = 320, hgt = 240) {
  const raw = Buffer.alloc((w * 3 + 1) * hgt);
  for (let y = 0; y < hgt; y++) for (let x = 0; x < w; x++) raw.set([x % 256, y % 256, 160], y * (w * 3 + 1) + 1 + x * 3);
  const chunk = (type, data) => { const t = Buffer.from(type); const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(Buffer.concat([t, data]))); return Buffer.concat([len, t, data, crc]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(hgt, 4); ihdr.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
}
const imgPath = join(profile, "photo.png");
writeFileSync(imgPath, testPng());
async function connect() {
  for (let i = 0; i < 50; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
      const page = list.find((t) => t.type === "page");
      if (page) { ws = new WebSocket(page.webSocketDebuggerUrl); break; }
    } catch {}
    await sleep(200);
  }
  if (!ws) throw new Error("브라우저 연결 실패");
  await new Promise((r) => ws.addEventListener("open", r, { once: true }));
  ws.addEventListener("message", (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    if (m.method === "Page.fileChooserOpened") chooser = m.params;
    if (m.method === "Runtime.exceptionThrown") problems.push(`예외: ${m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text}`);
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") problems.push(`console.error: ${m.params.args.map((a) => a.value ?? a.description).join(" ")}`);
    // 8799: 일부러 넣어 보는 틀린 중계 서버 주소 — 연결 실패가 정상
    if (m.method === "Log.entryAdded" && m.params.entry.level === "error" && !m.params.entry.url?.startsWith("http://localhost:8799/")) problems.push(`log: ${m.params.entry.text} ${m.params.entry.url ?? ""}`);
  });
}
const send = (method, params = {}) => new Promise((res, rej) => { const id = ++seq; pending.set(id, { res, rej }); ws.send(JSON.stringify({ id, method, params })); });
async function ev(expr) {
  const r = await send("Runtime.evaluate", { expression: `(async()=>{${expr}})()`, awaitPromise: true, returnByValue: true, userGesture: true });
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
  return r.result.value;
}
// 파일 창이 열리면 시험 사진을 넣는다
async function giveFile() {
  for (let i = 0; i < 30 && !chooser; i++) await sleep(100);
  if (!chooser) throw new Error("파일 창이 열리지 않음");
  await send("DOM.setFileInputFiles", { files: [imgPath], backendNodeId: chooser.backendNodeId });
  chooser = null;
  await sleep(900);
}
async function shot(name) {
  const { data } = await send("Page.captureScreenshot", { format: "png", captureBeyondViewport: false });
  writeFileSync(join(shotDir, `${name}.png`), Buffer.from(data, "base64"));
}

const HELPERS = `
window.T = {
  sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
  btn: (t, root = document) => [...root.querySelectorAll("button, a")].find((e) => e.textContent.trim().includes(t)),
  async click(t, root) { const b = T.btn(t, root); if (!b) throw new Error("버튼 없음: " + t); b.click(); await T.sleep(150); },
  field: (label) => [...document.querySelectorAll(".field")].find((f) => f.querySelector(".lbl")?.textContent.trim() === label),
  async type(label, v) { const f = T.field(label); if (!f) throw new Error("입력칸 없음: " + label); const i = f.querySelector("input"); i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(60); },
  async select(label, idx) { const s = T.field(label).querySelector("select"); s.selectedIndex = idx; s.dispatchEvent(new Event("change", { bubbles: true })); await T.sleep(60); },
  async loss(pctText) { const b = [...document.querySelectorAll(".lossopt")].find((x) => x.querySelector(".pct").textContent.startsWith(pctText)); if (!b) throw new Error("손해율 없음 " + pctText); b.click(); await T.sleep(450); },
  result: () => [".result", ".rescard", ".stepnav .navinfo"].map((q) => document.querySelector(q)?.innerText ?? "").join(" "),
  async next() { const b = document.querySelector(".stepnav .btn.primary"); if (!b) throw new Error("다음 버튼 없음"); b.click(); await T.sleep(300); },
  async finish() { for (let i = 0; i < 14 && !location.hash.includes("/s/"); i++) await T.next(); },
  base: () => location.hash.split("/").slice(0, 3).join("/"),
  async page(k) { location.hash = location.hash.split("/").slice(0, 5).join("/") + "/" + k; await T.sleep(300); },
  async step(k) { location.hash = T.base() + "/s/" + k; await T.sleep(400); },
  // 선택 카드(.opt): 굵은 글자가 같은 것, 없으면 그 글자로 시작하는 것 — 누르면 다음 질문으로 넘어간다
  async opt(t, root = document) { const all = [...root.querySelectorAll(".opt")]; const key = (b) => (b.querySelector("strong, .pct")?.textContent ?? b.textContent).trim();
    const b = all.find((x) => key(x) === t) ?? all.find((x) => key(x).startsWith(t)); if (!b) throw new Error("선택 카드 없음: " + t); b.click(); await T.sleep(450); },
  // 백업 가져오기: 파일 창 대신 내용을 바로 넣는다
  async importFile(text) { const orig = HTMLInputElement.prototype.click;
    HTMLInputElement.prototype.click = function () { if (this.type === "file") { window.__fi = this; return; } return orig.call(this); };
    try { await T.click("백업 가져오기"); } finally { HTMLInputElement.prototype.click = orig; }
    const dt = new DataTransfer(); dt.items.add(new File([text], "b.json", { type: "application/json" }));
    __fi.files = dt.files; __fi.dispatchEvent(new Event("change")); await T.sleep(900); },
  async back() { document.querySelector(".topbar .back").click(); await T.sleep(300); },
};`;

const checks = [];
const expect = (name, cond, detail) => { checks.push({ name, ok: !!cond, detail }); console.log(`${cond ? "✓" : "✗"} ${name}${cond ? "" : " — " + detail}`); };

try {
  await connect();
  await send("Runtime.enable"); await send("Log.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 412, height: 915, deviceScaleFactor: 2, mobile: true });
  await send("Page.navigate", { url });
  await sleep(1500);
  await ev(HELPERS);
  // 앱이 다 뜬 뒤에 시작한다(여러 부분을 동시에 돌리면 느릴 수 있다)
  const ready = await ev(`for (let i = 0; i < 100 && !document.querySelector(".hero h1"); i++) await T.sleep(100); await T.sleep(300); return !!document.querySelector(".hero h1");`);
  if (!ready) throw new Error("앱 첫 화면이 뜨지 않음");
  let r;
  if (run(1)) {
  await shot("01-list");
  const title = await ev(`return [document.title, document.querySelector(".hero h1").textContent, (await (await fetch("manifest.webmanifest")).json()).name].join("/");`);
  expect("제목: 탭·첫 화면·앱 이름 모두 화재피해액 계산기", title === "화재피해액 계산기/🔥 화재피해액 계산기/화재피해액 계산기", title);
  r = await ev(`const before = document.querySelector("main").innerText; await T.importFile('{"cases":[{"id":"home1","name":"빈 화면에서 가져옴","items":[]}]}');
    const after = document.querySelector("main").innerText; const st = await import("/src/store.js"); await st.deleteCase("home1");
    location.hash = "#/settings"; await T.sleep(400); const off = T.btn("백업 내보내기").disabled; location.hash = "#/"; await T.sleep(400); return { before, after, off };`);
  expect("사건 없음: 첫 화면에서 백업 가져오기 → 목록 갱신, 내보내기는 꺼짐", r.before.includes("저장된 사건이 없습니다") && !r.before.includes("백업 내보내기") && r.after.includes("빈 화면에서 가져옴") && r.off, JSON.stringify(r));

  await ev(`await T.click("새 사건"); await T.sleep(400);`);
  await ev(`await T.type("대상명", "제5장 아파트 예시");`);
  r = await ev(`return location.hash + " | " + document.querySelector(".stephead").innerText + " | " + !!document.querySelector(".progress i") + " | " + document.querySelectorAll(".stepnav .btn").length;`);
  expect("새 사건 → 1단계 '언제, 어디서'(진행 막대, 아래 버튼 하나)", r.includes("/s/info") && r.includes("언제, 어디서") && r.endsWith("true | 1"), r);
  await shot("02-case-info");

  // 피해대상 고르기: 건물·부대설비·가재도구
  await ev(`await T.next(); for (const n of ["건물", "부대설비", "가재도구"]) await T.click(n, document.querySelector("main"));`);
  r = await ev(`return document.querySelector(".stephead").innerText.replace(/\\s+/g, " ") + " | " + document.querySelectorAll(".cat.on").length + " | " + document.querySelector(".stepnav .primary").textContent;`);
  expect("피해대상 3개 고름 → 2/6 '무엇이 피해를 입었나요?' · 다음: 건물", r.startsWith("2 / 6") && r.includes("무엇이 피해를 입었나요") && r.includes("| 3 |") && r.endsWith("다음: 건물"), r);
  await shot("02-pick");
  r = await ev(`const st = await import("/src/store.js"); const id = location.hash.split("/")[2]; const n = async () => (await st.getCase(id)).items.length;
    await T.next(); const h1 = location.hash, n1 = await n(); const addr = !!T.btn("주소로 자동 채우기"); await T.back(); const h2 = location.hash, n2 = await n();
    await T.step("pick"); await T.next(); location.hash = "#/"; await T.sleep(500); const n3 = await n(); location.hash = "#/case/" + id + "/s/pick"; await T.sleep(400); return { h1, n1, addr, h2, n2, n3 };`);
  expect("다음 → 빈 목록 없이 첫 질문, 입력 없이 나가면(뒤로·첫 화면) 빈 항목이 사라짐", r.h1.endsWith("/what") && r.n1 === 1 && r.addr && r.h2.endsWith("/s/building") && r.n2 === 0 && r.n3 === 0, JSON.stringify(r));

  // 건물: 한 질문씩 — 무엇 → 산정방식 → 신축단가 → 소실면적 → 경과연수 → 내용연수 → 손해율 → 확인 (8개)
  await ev(`await T.next(); await T.sleep(300);`);
  r = await ev(`return document.querySelector(".stephead").innerText.replace(/\\s+/g, " ");`);
  expect("건물 질문 1 / 8 '어떤 건물 피해인가요?'", r.startsWith("1 / 8") && r.includes("어떤 건물 피해인가요"), r);
  await ev(`await T.type("설명(품명·위치)", "00층 000호 내부");`);
  await shot("03a-what");
  await ev(`await T.next(); await T.opt("신축단가");`);
  r = await ev(`return location.hash + " | " + document.querySelector(".stephead").innerText.replace(/\\s+/g, " ") + " | " + document.querySelectorAll(".inpick .opt").length;`);
  expect("산정방식 누르면 바로 다음: '어떤 건물인가요?' + 별표4 분류 카드", r.includes("/unitPrice") && r.includes("어떤 건물인가요") && Number(r.split(" | ").pop()) >= 10, r);
  await shot("03b-pick-cat");
  await ev(`await T.opt("공동주택", document.querySelector(".inpick"));`);
  r = await ev(`return document.querySelector(".inpick").innerText;`);
  expect("분류 '공동주택' → 아파트 행 목록", r.includes("아파트") && r.includes("분류 다시 고르기"), r.slice(0, 300));
  await shot("03c-pick-rows");
  await ev(`document.querySelector("details.manual").open = true; await T.type("신축단가", "704"); await T.next();`);
  await ev(`await T.type("소실면적", "66"); await T.next(); await T.type("경과연수", "10"); await T.next(); await T.type("내용연수", "75");`);
  await shot("03d-life");
  await ev(`await T.next(); await T.loss("40%");`);
  r = await ev(`return location.hash + " | " + T.result();`);
  expect("손해율 누르면 확인으로 넘어감 · 이 항목 16,603", r.includes("/check") && r.includes("16,603"), r);
  await shot("03e-check");
  await ev(`await T.back();`);
  r = await ev(`return location.hash;`);
  expect("위쪽 ‹ → 손해율 질문", r.endsWith("/lossRate"), r);
  await ev(`await T.page("check");`);
  r = await ev(`return document.querySelector("main").innerText.replace(/\\s+/g, " ");`);
  expect("확인: 입력값 요약(704 천원/㎡ · 66 ㎡ · 40%)", r.includes("16,603") && r.includes("704 천원/㎡") && r.includes("66 ㎡") && r.includes("40%"), r.slice(0, 500));
  await shot("03-building");

  // 별표4 화면 안 검색
  await ev(`await T.page("unitPrice"); await T.click("다시 고르기"); await T.sleep(400);
    const s = document.querySelector(".inpick .search"); s.value = "아파트 고층"; s.dispatchEvent(new Event("input",{bubbles:true})); await T.sleep(200);`);
  r = await ev(`return document.querySelector(".inpick").innerText;`);
  expect("별표4 검색: 아파트 고층형 954", r.includes("954"), r.slice(0, 300));
  await shot("04-picker-building");
  await ev(`await T.page("check"); await T.finish();`);
  r = await ev(`return location.hash + " | " + document.querySelector("main").innerText;`);
  expect("저장 → 건물 목록(1건·소계)·'하나 더 추가'", r.includes("/s/building") && r.includes("건물 1건") && r.includes("하나 더 추가"), r.slice(0, 300));

  // 부대설비 (간이): 건물 단가 가져오기 → 면적 → 설비 구성 → 연수 → 손해율
  await ev(`await T.next(); await T.sleep(300); await T.next(); await T.opt("간이(재설비비율)");
    document.querySelector(".inpick .list .row").click(); await T.sleep(400);
    await T.type("소실면적", "66"); await T.next(); document.querySelector(".opts .opt").click(); await T.sleep(400);
    await T.type("경과연수", "10"); await T.next(); await T.loss("100%");`);
  r = await ev(`return location.hash + " | " + T.result();`);
  expect("부대설비 2,075천원", r.includes("/check") && r.includes("2,075"), r);
  await shot("05-facility");

  // 가재도구 (간이): 주택종류 → 상태 → 면적 → 인원 → ㎡당 가격 → 손해율
  await ev(`await T.finish(); await T.next(); await T.sleep(300); await T.next(); await T.opt("간이평가");
    document.querySelector(".opts .opt").click(); await T.sleep(400); await T.opt("중");
    await T.type("주택면적", "66"); await T.next(); await T.type("거주인원", "3"); await T.next(); await T.type("㎡당 주택가격", "400"); await T.next(); await T.loss("100%");`);
  r = await ev(`return T.result();`);
  expect("가재도구 22,357천원 · 예상 총 피해액 45,139", r.includes("22,357") && r.includes("45,139"), r);
  await shot("06-household");

  // 결과
  await ev(`await T.finish(); await T.next();`);
  r = await ev(`return location.hash + " | " + document.querySelector("main").innerText + " | " + document.querySelectorAll("main .group").length;`);
  expect("결과 단계: 총 피해액 45,139천원", r.includes("/s/done") && r.includes("45,139"), r);
  expect("잔존물제거비 4,104", r.includes("4,104"), r);
  expect("부동산 20,546 · 동산 24,593", r.includes("20,546") && r.includes("24,593"), r);
  expect("입력한 대상 3개 묶음", r.endsWith("| 3"), r.slice(-20));
  await shot("07-done");
  await ev(`window.scrollTo(0, 99999); await T.sleep(200);`);
  await shot("08-done-bottom");

  // 새로고침해도 남아 있는지(IndexedDB)
  await send("Page.reload"); await sleep(1500); await ev(HELPERS);
  r = await ev(`return document.querySelector("main").innerText;`);
  expect("새로고침 후 저장 유지", r.includes("45,139"), r);

  // 손해율 조정 시 사유 경고
  await ev(`document.querySelector(".group .row").click(); await T.sleep(400); await T.page("lossRate");
    const i = T.field("조정 손해율").querySelector("input"); i.value = "45"; i.dispatchEvent(new Event("input",{bubbles:true})); await T.sleep(100); await T.page("check");`);
  r = await ev(`return T.result();`);
  expect("손해율 조정 시 사유 요구", r.includes("사유"), r);
  await shot("09-loss-adjust");

  // 손해율 원래대로, 조사서용 용도·구조·메모 입력
  await ev(`await T.page("lossRate"); await T.loss("40%"); await T.page("unitPrice"); await T.type("용도", "아파트"); await T.type("구조(급수)", "철근콘크리트조 슬래브지붕(고층형)(3)");
    await T.page("check"); const ta = T.field("산출과정 메모").querySelector("textarea"); ta.value = "14층 건물로 주요재료·상태 '중' 이하이므로 3급 적용"; ta.dispatchEvent(new Event("input",{bubbles:true})); await T.sleep(100);`);
  r = await ev(`return T.result();`);
  expect("손해율 40%로 되돌림", r.includes("16,603"), r);

  // 복합구조 잔가율: 복제한 항목에서 확인 후 삭제
  await ev(`window.confirm = () => true; await T.click("복제"); await T.sleep(400); await T.page("elapsed"); await T.click("복합구조 잔가율"); await T.sleep(200);
    const ins = [...document.querySelectorAll(".sheet .part")];
    const put = (el, v) => { el.value = v; el.dispatchEvent(new Event("input",{bubbles:true})); };
    const g0 = ins[0].querySelectorAll(".grid3 input"), g1 = ins[1].querySelectorAll(".grid3 input");
    put(g0[0], "100"); put(g0[1], "10"); put(g0[2], "75"); put(g1[0], "50"); put(g1[1], "20"); put(g1[2], "40"); await T.sleep(100);`);
  r = await ev(`return document.querySelector(".sheet").innerText;`);
  expect("복합구조 잔가율 79.55% (면적 가중평균)", r.includes("79.55%") && r.length > 0, r.slice(-200));
  await shot("10-composite");
  await ev(`await T.click("적용", document.querySelector(".sheet")); await T.sleep(200); await T.page("check");`);
  r = await ev(`return T.result();`);
  expect("복합 잔가율로 계산(704×66×79.55%×40% = 14,785)", r.includes("79.55%") && r.includes("14,785"), r);
  await ev(`await T.click("삭제"); await T.sleep(400);`);
  r = await ev(`return location.hash + " | " + document.querySelectorAll("main .list .row").length;`);
  expect("삭제 → 건물 단계, 항목 1개 남음", r.endsWith("/s/building | 1"), r);

  // 한 화면 보기(익숙한 사용자용)
  await ev(`document.querySelector("main .list .row").click(); await T.sleep(400); await T.click("한 번에 입력"); await T.sleep(400);`);
  r = await ev(`return location.hash + " | " + T.result();`);
  expect("한 번에 입력: 모든 칸과 결과 16,603", r.includes("/all") && r.includes("16,603"), r);
  await ev(`await T.click("완료"); await T.sleep(300);`);

  // 화재피해 조사서
  await ev(`location.hash = T.base() + "/report"; await T.sleep(700);`);
  r = await ev(`return document.querySelector(".paper").innerText;`);
  expect("조사서 [1] 건물 표: 아파트 · 고층형(3) · 89.33 · 16,603", r.includes("[1] 건물 피해산정") && r.includes("철근콘크리트조 슬래브지붕(고층형)(3)") && r.includes("89.33") && r.includes("16,603"), r.slice(0, 400));
  expect("조사서 산출과정: 잔가율 식·손해율 근거·메모", r.includes("1-(0.8×10/75) = 89.33%") && r.includes("내부마감재") && r.includes("3급 적용"), r.slice(0, 1500));
  expect("조사서 [2] 재설비비 2,323 · [4] 간이평가 기준액", r.includes("2,323") && r.includes("21,125") && r.includes("31,386"), "");
  expect("조사서 [9] 41,035 → 4,104, [10] 45,139", r.includes("건물 16,603 + 부대설비 2,075 + 가재도구 22,357 = 41,035천원") && r.includes("45,139천원"), "");
  expect("입력 참고용 요약표", r.includes("국가화재정보시스템 입력 참고용 요약표"), "");
  const zoom = await ev(`return getComputedStyle(document.querySelector(".paper")).zoom;`);
  expect("휴대폰 폭에 맞춰 축소", Number(zoom) < 1, zoom);
  await shot("11-report");
  r = await ev(`return [...document.querySelectorAll(".report-bar button, .report-bar input")].map((b) => b.textContent).join("|");`);
  expect("조사서 단추는 '인쇄 · PDF 저장' 하나", r === "인쇄 · PDF 저장", r);
  const pdf2 = await send("Page.printToPDF", { printBackground: true, preferCSSPageSize: true });
  writeFileSync(join(shotDir, "report.pdf"), Buffer.from(pdf2.data, "base64"));
  expect("PDF 생성", pdf2.data.length > 10000, pdf2.data.length);

  // 백업 가져오기(같은 id가 없으면 그대로, 있으면 사본)
  const backup = { app: "fire-damage-calculator", format: 1, cases: [{ id: "imp1", name: "가져온 사건", trial: { unit: "천원", nfds: { total: 1 } }, // 예전 비교 기록이 있는 사건도 그대로 열린다
    fireDate: "2026-12-01", items: [
    { id: "i1", category: "building", method: "standard", unitPrice: 704, area: 10, elapsed: 0, life: 50, lossTable: "building", lossOption: "B9", lossRate: 10 },
    { id: "i2", category: "nope", method: "x" }] }] };
  r = await ev(`location.hash = "#/"; await T.sleep(500); const home = document.querySelector("main").innerText;
    location.hash = "#/settings"; await T.sleep(500); const before = document.querySelector("main").innerText;
    const orig = HTMLAnchorElement.prototype.click; let file = "";
    HTMLAnchorElement.prototype.click = function () { if (this.download) { file = this.download; return; } return orig.call(this); };
    try { await T.click("백업 내보내기"); await T.sleep(300); } finally { HTMLAnchorElement.prototype.click = orig; }
    return { home, before, file, after: document.querySelector("main").innerText, day: new Date().toLocaleDateString("sv-SE") };`);
  expect("백업은 설정에만 있고, 내보내면 마지막 백업 날짜 표시", !r.home.includes("백업 내보내기") && !r.home.includes("지금 백업") && r.before.includes("마지막 백업: 없음") && r.file.startsWith("화재피해액-백업-") && r.after.includes("마지막 백업: " + r.day), JSON.stringify(r));
  await shot("12-settings-backup");
  await ev(`await T.importFile(${JSON.stringify(JSON.stringify(backup))});`);
  r = await ev(`return location.hash + document.querySelector("main").innerText;`);
  expect("백업 가져오기: 사건 추가, 총 774천원(704×1.1)", !r.startsWith("#/settings") && !r.includes("시범") && r.includes("가져온 사건") && r.includes("774천원"), r);
  await shot("12-list-imported");

  // 첫 화면 편집: 평소에는 삭제가 안 보이고, 편집에서 고른 사건만(여러 건도) 지워진다. 취소·완료하면 그대로
  await ev(`const st = await import("/src/store.js"); for (const n of ["지울 사건 A", "지울 사건 B"]) await st.putCase({ id: st.newId(), name: n, items: [], cats: [] });
    location.hash = "#/settings"; await T.sleep(400); location.hash = "#/"; await T.sleep(500);
    window.L = { names: () => [...document.querySelectorAll(".cases .list strong")].map((e) => e.textContent), del: () => document.querySelector(".cases-del .btn"),
      pick: async (n) => { [...document.querySelectorAll(".cases .row")].find((e) => e.innerText.includes(n)).click(); await T.sleep(100); } };`);
  r = await ev(`const plain = !L.del() && !document.querySelector(".cases [role=checkbox]"); await T.click("편집"); const off = L.del().disabled;
    await L.pick("지울 사건 A"); await L.pick("지울 사건 A"); const off2 = L.del().disabled; return { plain, off, off2, hash: location.hash };`);
  expect("첫 화면: 평소 삭제 표시 없음, 편집에서 고르기 전·선택 해제 시 삭제 불가", r.plain && r.off && r.off2 && r.hash === "#/", JSON.stringify(r));
  r = await ev(`for (const n of ["가져온 사건", "지울 사건 A", "지울 사건 B"]) await L.pick(n); return L.del().textContent;`);
  await shot("12a-list-edit");
  expect("편집: 선택한 3건 삭제", r === "선택한 3건 삭제", r);
  r = await ev(`const orig = window.confirm; let msg = ""; const before = L.names();
    window.confirm = (m) => { msg = m; return false; }; L.del().click(); await T.sleep(400); const kept = L.names();
    window.confirm = () => true; L.del().click(); await T.sleep(700); const after = L.names();
    window.confirm = orig; return { msg, before, kept, after, plain: !L.del(), hash: location.hash };`);
  expect("편집: 이름·금액 확인, 취소하면 유지", r.msg.includes("사건 3건") && r.msg.includes("가져온 사건 (774천원)") && r.kept.join() === r.before.join(), JSON.stringify(r));
  expect("편집: 확인하면 고른 사건만 삭제하고 평소 목록으로", r.before.length > 3 && r.after.join() === r.before.filter((x) => x !== "가져온 사건" && !x.startsWith("지울 사건")).join() && r.plain && r.hash === "#/", JSON.stringify(r));
  await shot("12b-list-deleted");

  }
  if (run(2)) {
  // ── 4단계 주소 연동 (모의 중계 서버) ──
  r = await ev(`location.hash = "#/settings"; for (let i = 0; i < 50 && !T.field("접근코드"); i++) await T.sleep(100); await T.sleep(400); const a = [T.field("접근코드").checkVisibility(), document.querySelector("main").textContent.includes("중계"), document.querySelector("main .card h2").textContent]; await T.click("저장"); await T.sleep(300); return [...a, document.querySelector(".relay-state.bad").innerText.includes("접근코드를 넣으세요"), localStorage.getItem("fd.relayToken")].join();`);
  await shot("13c-relay-code");
  expect("설정: 맨 위에 접근코드만 보이고(중계 서버 말 없음), 비우고 저장하면 경고", r === "true,false,주소 연동,true,", r);
  await ev(`location.hash = "#/settings/relay"; await T.sleep(400); await T.type("중계 서버 주소", "http://localhost:8799"); await T.click("저장"); await T.sleep(1500); window.V0 = [document.querySelector(".relay-state.bad")?.innerText.replace(/\\s+/g, " "), localStorage.getItem("fd.relayUrl"), T.field("중계 서버 주소").querySelector("input").value];`);
  await shot("13a-relay-fail");
  await ev(`await T.type("중계 서버 주소", "http://localhost:${relayPort}"); await T.click("저장"); await T.sleep(800); window.V = [document.querySelector(".toast:last-of-type")?.innerText, !!T.field("접근코드")];`);
  r = await ev(`return document.querySelector("main").innerText;`);
  const conn = await ev(`location.hash = "#/"; await T.sleep(400); location.hash = "#/settings"; await T.sleep(900); V.push(document.querySelector(".relay-state.ok") ? "다시 열어도 연결됨" : "안 보임", !!T.field("접근코드"));
    await T.click("설정 변경"); V.push([...document.querySelectorAll(".relay .lbl")].map((x) => x.textContent).join(), document.querySelector("main").textContent.includes("중계"));
    location.hash = "#/settings/relay"; await T.sleep(900); await T.click("설정 변경"); V.push(T.field("중계 서버 주소").querySelector("input").value); location.hash = "#/"; await T.sleep(300); location.hash = "#/settings"; await T.sleep(900); return V.join(" | ");`);
  expect("설정: 연결되면 알림·입력칸 접힘, 다시 열어도 연결됨, 설정 변경을 눌러도 접근코드만", conn === "✅ 연결을 확인하고 저장했습니다 | false | 다시 열어도 연결됨 | false | 접근코드 | false | http://localhost:" + relayPort, conn);
  const bad = await ev(`location.hash = "#/settings/relay"; await T.sleep(900); await T.click("설정 변경"); await T.type("중계 서버 주소", "http://localhost:8799"); await T.click("저장"); await T.sleep(1500); V0.push(document.querySelector(".relay-state.bad")?.innerText.includes("그대로 있습니다"), localStorage.getItem("fd.relayUrl")); location.hash = "#/"; await T.sleep(300); location.hash = "#/settings"; await T.sleep(900); V0.push(!!document.querySelector(".relay-state.ok")); return V0;`);
  expect("설정: 연결이 안 되면 경고하고 저장하지 않음, 전 설정 유지", bad[0]?.includes("연결되지 않아 저장하지 않았습니다") && !bad[1] && bad[2] === "http://localhost:8799" && bad[3] === true && bad[4] === `http://localhost:${relayPort}` && bad[5] === true, JSON.stringify(bad));
  expect("설정: 중계 서버 연결 확인(모의 자료 표시)", r.includes("연결됨") && r.includes("모의 자료"), r.slice(0, 300));
  await shot("13-settings");
  await ev(`location.hash = "#/"; await T.sleep(400); await T.click("새 사건"); await T.sleep(400); await T.type("대상명", "주소 연동 시험");
    const d = T.field("화재일").querySelector("input"); d.value = "2026-12-23"; d.dispatchEvent(new Event("change", { bubbles: true })); await T.sleep(100);
    await T.click("🔍 조회"); await T.sleep(200);
    const q = document.querySelector(".sheet .search"); const b = q.getBoundingClientRect(); window.V = [document.activeElement === q, b.top < 150, b.right <= innerWidth].join(); q.value = "사하구 예시로 1"; await T.click("검색", document.querySelector(".sheet")); await T.sleep(800);`);
  await shot("13b-address-search");
  expect("주소 조회 창: 검색칸이 맨 위에 있고 바로 입력 가능", (await ev(`return V;`)) === "true,true,true", await ev(`return V;`));
  r = await ev(`document.querySelector(".sheet .list .row").click(); await T.sleep(1200); const x = [document.querySelectorAll(".sheet").length, document.querySelector(".sheet-head strong")?.textContent, T.field("동").querySelector("input").value]; window.SK = x; return x.join("|");`);
  await shot("13d-ask-unit");
  expect("아파트 주소를 고르면 바로 동·호를 물음(동이 여럿이면 짐작해 채우지 않음)", r === "1|불이 난 집은 몇 동 몇 호인가요?|", r);
  await ev(`await T.click("건너뛰기"); await T.sleep(200);`);
  r = await ev(`return document.querySelector(".card.site")?.innerText ?? "(없음)";`);
  expect("주소 조회 → 건축물대장 101동·철근콘크리트·지상15층·경과 16년", r.includes("101동 · 공동주택(아파트)") && r.includes("지상 15층") && r.includes("경과연수 16년"), r);
  await shot("14-site");
  expect("주소만 골라도 ㎡당 주택가격까지 조회, '적용' 단추 없음", r.includes("511만원") && r.includes("같은 단지 3건") && !r.includes("에 적용"), r);
  await ev(`await T.step("building"); await T.click("＋ 건물 추가"); await T.sleep(400); await T.page("elapsed"); window.V = [T.field("경과연수").querySelector("input").value, document.querySelector(".src.auto")?.innerText];`);
  r = await ev(`return V.join(" | ");`);
  expect("건물 추가 → 경과연수 16 자동 입력·출처 표시", r.startsWith("16 | ") && r.includes("사용승인일"), r);
  await ev(`await T.page("unitPrice");`);
  r = await ev(`return document.querySelector(".inpick .list .row")?.innerText ?? "";`);
  expect("별표4 첫 후보: 아파트 초고층형", r.includes("아파트") && r.includes("초고층형"), r);
  await shot("15-candidates");
  await ev(`document.querySelector(".inpick .list .row").click(); await T.sleep(600); await T.page("area"); await T.type("소실면적", "66"); await T.page("lossRate"); await T.loss("40%"); await T.page("check");`);
  r = await ev(`return T.result();`);
  // 별표4 아파트 초고층형(1) 921천원/㎡, 내용연수 50, 경과 16 → 잔가율 74.4%
  expect("건물: 921 × 66 × 74.4% × 40% = 18,090", r.includes("74.4%") && r.includes("18,090"), r);
  r = await ev(`const main = document.querySelector("main").innerText.replace(/\\s+/g, " "); await T.page("what"); const head = document.querySelector(".stephead").innerText.replace(/\\s+/g, " "); const seen = []; for (let i = 0; i < 9 && !location.hash.endsWith("/check"); i++) { seen.push(location.hash.split("/").pop()); await T.next(); } return { main, head, seen };`);
  expect("건물: 경과연수·내용연수는 묻지 않아 6단계, 확인 화면에 출처 표시", r.head.startsWith("1 / 6") && !r.seen.includes("elapsed") && !r.seen.includes("life") && r.main.includes("🏢 주소 조회값") && r.main.includes("📖 표에서 가져옴"), JSON.stringify(r));
  await shot("15b-check-known");
  await ev(`await T.finish(); await T.step("info"); await T.click("동·호 넣기"); await T.sleep(200);
    const hoI = T.field("호").querySelector("input"); hoI.value = "1203"; await T.click("찾기", document.querySelector(".sheet .btn.primary").parentElement); await T.sleep(800);`);
  r = await ev(`return document.querySelector(".card.site").innerText;`);
  expect("전유면적 84.97㎡ · ㎡당 주택가격 511만원(같은 단지 3건)", r.includes("84.97㎡") && r.includes("511만원") && r.includes("같은 단지 3건"), r);
  expect("건축물 정보 카드: 공시지가·'더 보기' 없이 [조회 자료 지우기]가 바로 보임", !/공시지가|더 보기/.test(r) && r.includes("조회 자료 지우기"), r);
  await shot("16-site-full");
  await ev(`await T.step("householdGoods"); await T.click("＋ 가재도구 추가"); await T.sleep(400); window.HH = document.querySelector(".stephead").innerText.replace(/\\s+/g, " "); await T.page("state"); await T.opt("중"); await T.page("persons"); await T.type("거주인원", "3");
    await T.page("priceManwon");`); await shot("16b-auto-price"); await ev(`window.V = [T.field("㎡당 주택가격").querySelector("input").value]; await T.page("areaM2"); V.push(T.field("주택면적").querySelector("input").value);
    await T.page("houseType"); V.push(document.querySelector(".opt.on strong")?.textContent);`);
  r = await ev(`return V.join(" | ");`);
  await ev(`await T.page("lossRate"); await T.loss("100%");`);
  r += " | " + await ev(`return T.result();`);
  const kept = await ev(`const st = await import("/src/store.js"); const id = location.hash.split("/")[2];
    await T.page("priceManwon"); await T.type("㎡당 주택가격", "600"); const gone = document.querySelector(".src.auto")?.hidden;
    await T.step("info"); await T.click("다시 조회"); await T.sleep(1500);
    const hh = (await st.getCase(id)).items.find((i) => i.category === "householdGoods"); const out = [hh.priceManwon, hh.areaM2, gone].join("/");
    await T.step("householdGoods"); document.querySelector(".list .row").click(); await T.sleep(400); await T.page("priceManwon"); await T.type("㎡당 주택가격", "");
    await T.step("info"); await T.click("다시 조회"); await T.sleep(1500); const back = (await st.getCase(id)).items.find((i) => i.category === "householdGoods").priceManwon;
    await T.step("householdGoods"); document.querySelector(".list .row").click(); await T.sleep(400); return out + "/" + back;`);
  expect("직접 고친 값(600)은 다시 조회해도 그대로, 비우면 자동값(511) 복귀", kept === "600/84.97/true/511", kept);
  const hh = await ev(`return HH;`);
  expect("가재도구: 주택종류·면적·가격을 알면 6단계", hh.startsWith("1 / 6"), hh);
  expect("가재도구: 주택가격 511·면적 84.97·아파트 자동 입력", r.startsWith("511 | 84.97 | 아파트") && r.includes("천원"), r);
  await ev(`await T.finish(); location.hash = T.base() + "/report"; await T.sleep(700);`);
  r = await ev(`return document.querySelector(".paper").innerText;`);
  expect("조사서: 건축물 현황·근거(건축물대장·실거래가), 같은 대장 내용 되풀이 없음, 공시지가 없음", r.includes("건축물 현황") && r.includes("건축물대장 사용승인일") && !r.includes("근거: 건축물대장") && r.includes("근거: 주택가격 ㎡당 511만원") && !r.includes("공시지가"), r.slice(0, 600));
  await shot("17-report-site");

  // ── 5단계 시가조사표·현장사진·쇼핑 검색 (모의 쇼핑 응답, AI 없음) ──
  await send("Page.setInterceptFileChooserDialog", { enabled: true });
  await ev(`await T.step("householdGoods"); await T.click("가재도구 하나 더 추가"); await T.sleep(400);
    await T.page("method"); await T.opt("개별(별표10)");`);
  r = await ev(`return [T.btn("사진으로 찾기") ? "있음" : "없음", T.btn("쇼핑 검색") ? "있음" : "없음"].join(" | ");`);
  expect("재구입비 칸: AI 사진 식별 버튼 없음, 쇼핑 검색 버튼 있음", r === "없음 | 있음", r);
  await ev(`await T.sleep(300); const s = document.querySelector(".inpick input.search"); s.value = "양문형냉장고 801"; s.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(200);
    document.querySelector(".inpick .list .row").click(); await T.sleep(500);
    await T.page("price"); window.V = [T.field("재구입비(1개)").querySelector("input").value];
    await T.page("elapsed"); await T.type("경과연수", "3"); await T.page("life"); V.push(T.field("내용연수").querySelector("input").value);
    await T.page("price"); V.push(document.querySelector(".psrc .seg .on")?.textContent);
    await T.page("what"); await T.click("사진 추가");`);
  await giveFile();
  await ev(`await T.sleep(300); V.push(document.querySelectorAll(".photos .thumb").length);`);
  await shot("18-item-photo");
  await ev(`await T.page("lossRate"); await T.loss("100%");`);
  r = await ev(`return [...V, T.result()].join(" | ");`);
  // 2,179천원 × (1-0.8×3/6 = 60%) × 100% = 1,307.4 → 1,307
  expect("표에서 고르기 + 현장사진: 2,179천원·내용연수 6·근거 시가조사표·사진 1장 → 1,307천원", r.startsWith("2179 | 6 | 시가조사표 | 1 |") && r.includes("1,307"), r);
  await ev(`await T.click("가재도구 하나 더 추가"); await T.sleep(400);
    await T.page("method"); await T.opt("개별(별표10)"); await T.click("쇼핑 검색"); await T.sleep(300);
    const q = T.field("검색어").querySelector("input"); q.value = "양문형 냉장고 830L"; q.dispatchEvent(new Event("input", { bubbles: true }));
    await T.click("가격 목록 받기"); await T.sleep(800);
    const rows = document.querySelectorAll(".sheet .list .row"); rows[0].click(); rows[1].click(); await T.sleep(100);
    const life = [...document.querySelectorAll(".sheet .field")].find((f) => f.querySelector(".lbl")?.textContent === "내용연수").querySelector("input");
    life.value = "6"; life.dispatchEvent(new Event("input", { bubbles: true }));`);
  r = await ev(`return [T.field("조사자 확인가(1개)").querySelector("input").value, T.field("확인 출처").querySelector("input").value].join(" | ");`);
  expect("쇼핑 검색: 2건 중앙값 2,020천원·출처 네이버 쇼핑", r.startsWith("2020 | 네이버 쇼핑 '양문형 냉장고 830L' 2건"), r);
  await shot("19-shop");
  await ev(`await T.click("이 값으로 넣기"); await T.sleep(400);
    window.V = [T.field("재구입비(1개)").querySelector("input").value, document.querySelector(".psrc .seg .on")?.textContent, document.querySelector(".src")?.textContent];
    await T.page("elapsed"); await T.type("경과연수", "1"); await T.page("life"); V.push(T.field("내용연수").querySelector("input").value); await T.page("lossRate"); await T.loss("100%");`);
  r = await ev(`return [...V, T.result()].join(" | ");`);
  expect("조사자 확인가 적용: 2,020천원·근거 조사자 확인가·내용연수 6", r.startsWith("2020 | 조사자 확인가 | 📖 조사자 확인가 2,020천원 — 네이버 쇼핑") && r.includes("| 6 |"), r);
  await ev(`await T.finish(); location.hash = T.base() + "/report"; await T.sleep(700);`);
  r = await ev(`return document.querySelector(".paper").innerText;`);
  expect("조사서: 재구입비 근거 종류·조회일·현장사진 장수·조사자 확인가, AI 문구 없음", /재구입비 근거: 시가조사표 \(\d{4}-\d\d-\d\d 조회\)/.test(r) && r.includes("현장사진 1장") && r.includes("재구입비 근거: 조사자 확인가") && !/AI|사진 식별/.test(r), r.slice(r.indexOf("가재도구"), r.indexOf("가재도구") + 900));
  await shot("20-report-photo");

  // 현장사진: 결과 화면 표시 → 모아보기 → 크게 보기(한국시간·저장) → 항목으로 이동 → 확인 화면에서도 보임
  r = await ev(`await T.step("done"); const badge = document.querySelector(".pcount")?.textContent; await T.click("현장사진 모아보기"); await T.sleep(500);
    const page = document.querySelector("main").innerText, n = document.querySelectorAll(".thumb.big").length; return { badge, page, n, hash: location.hash };`);
  expect("결과 화면 📷 1 → 현장사진 모아보기에 항목별로 1장", r.badge === "📷 1" && r.hash.endsWith("/photos") && r.page.includes("냉장고") && r.n === 1, JSON.stringify(r));
  await shot("21-photos");
  r = await ev(`const st = await import("/src/store.js"); const ph = (await st.casePhotos(location.hash.split("/")[2]))[0];
    const want = new Date(Date.parse(ph.takenAt) + 9 * 3600e3).toISOString().slice(0, 16).replace("T", " ");
    document.querySelector(".thumb.big").click(); await T.sleep(400); const text = document.querySelector(".sheet").innerText;
    const orig = HTMLAnchorElement.prototype.click; let file = "";
    HTMLAnchorElement.prototype.click = function () { if (this.download) { file = this.download; return; } return orig.call(this); };
    try { await T.click("저장·공유"); await T.sleep(200); } finally { HTMLAnchorElement.prototype.click = orig; }
    return { want, text, file };`);
  expect("사진 크게 보기: 한국시간, 저장 파일 이름에 항목", r.text.includes(r.want) && r.file.includes("냉장고") && r.file.endsWith(".jpg"), JSON.stringify(r));
  await shot("22-photo-view");
  r = await ev(`await T.click("항목으로 이동"); await T.sleep(500); return { hash: location.hash, sheet: !!document.querySelector(".sheet"), n: document.querySelectorAll(".photos .thumb").length };`);
  expect("항목으로 이동 → 확인 화면에 사진 1장", r.hash.endsWith("/check") && !r.sheet && r.n === 1, JSON.stringify(r));
  await shot("22b-check-photo");
  await ev(`await T.step("done"); location.hash = T.base() + "/report"; await T.sleep(600);`);

  // 자동차: 차 → 연식 → 그해 모델 → 금액은 비어 있고 보험개발원 안내 → 조회한 가격 입력
  await ev(`window.back0 = T.base(); const st = await import("/src/store.js"); await st.putCase({ id: "car1", name: "차량 시험", fireDate: "2026-12-20", items: [], cats: ["vehicle"] });
    location.hash = "#/case/car1/s/vehicle"; await T.sleep(500); await T.click("차량 추가"); await T.sleep(300); await T.next(); await T.opt("시중매매가"); await T.sleep(1800);`);
  await shot("26-car-models");
  r = await ev(`const s = document.querySelector(".vsheet .search"); s.value = "쏘나타"; s.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(100); const n = document.querySelectorAll(".cargrid .btn").length;
    document.querySelector(".cargrid .btn").click(); await T.sleep(100); const ys = [...document.querySelectorAll(".yeargrid .btn")].map((b) => b.textContent); [...document.querySelectorAll(".yeargrid .btn")].find((b) => b.textContent === "2019").click(); await T.sleep(200);
    return { hash: location.hash.split("/").pop(), n, first: ys[0], last: ys.at(-1), opts: [...document.querySelectorAll(".vsheet .opt")].map((o) => o.innerText.replace(/\\s+/g, " ")) };`);
  expect("차량: 쏘나타 → 2019년식 → DN8과 LF만", r.hash === "car" && r.n === 1 && r.first === "2026" && r.last === "1993" && r.opts.some((x) => x.startsWith("쏘나타 DN8")) && r.opts.some((x) => x.startsWith("LF 쏘나타")) && !r.opts.some((x) => /YF|NF/.test(x)), JSON.stringify(r));
  await shot("27-car-gens");
  r = await ev(`await T.opt("쏘나타 DN8·디 엣지"); await T.sleep(300); const hash = location.hash.split("/").pop(); const price = T.field("시중매매가").querySelector("input").value; const box = document.querySelector(".vbox").innerText; const links = [...document.querySelectorAll(".vbox a")].map((a) => a.href).join(" "); const src = !!document.querySelector(".psrc");
    return { hash, price, box, links, src, title: document.querySelector(".topbar h1").textContent };`);
  expect("모델을 고르면 금액은 비어 있고 보험개발원 안내·링크, 근거는 아직 안 물음", r.hash === "price" && r.price === "" && r.box.includes("보험개발원에서 가격을 조회해서 입력하세요") && r.box.includes("세금 기준 금액 넣기") && r.links.includes("kidi.or.kr") && r.links.includes("car365.go.kr/ccpt/cmmn/menu/redirectMenu.do?menuId=M630101000") && !r.src && r.title.includes("쏘나타"), JSON.stringify(r));
  await shot("28-car-price");
  r = await ev(`const st = await import("/src/store.js"); await T.page("lossRate"); await T.type("손해율", "100"); await T.sleep(700); const empty = (await st.getCase("car1")).items[0].price; await T.page("price"); await T.click("세금 기준 금액 넣기"); await T.sleep(500); const tax = Number(T.field("시중매매가").querySelector("input").value); const old = document.querySelector(".vbox").innerText; await T.page("check"); const check = document.querySelector("main").innerText.replace(/\\s+/g, " "); location.hash = "#/case/car1/entry"; await T.sleep(400); const entry = document.querySelector("main").innerText; location.hash = "#/case/car1/report"; await T.sleep(600); return { empty, tax, old, check, entry, paper: document.querySelector(".paper").innerText };`);
  expect("단추를 눌러야만 세금 기준 금액이 들어가고 화면·요약표·조사서에 표시", r.empty == null && r.tax > 5000 && r.tax < 9000 && r.old.includes("세금 기준 금액") && [r.check, r.entry, r.paper].every((x) => x.includes("시세 확인 필요")) && r.check.includes("2019년식"), JSON.stringify(r).slice(0, 1200));
  r = await ev(`const st = await import("/src/store.js"); const id = (await st.getCase("car1")).items[0].id; location.hash = "#/case/car1/item/" + id + "/price"; await T.sleep(400);
    await T.type("시중매매가", "750"); const warn = document.querySelector(".vbox").innerText; await T.type("시중매매가", "7500"); await T.click("보험개발원 차량기준가액"); await T.sleep(200); await T.page("check"); const check = document.querySelector("main").innerText.replace(/\\s+/g, " ");
    location.hash = "#/case/car1/entry"; await T.sleep(400); const entry = document.querySelector("main").innerText.replace(/\\s+/g, " "); location.hash = "#/case/car1/report"; await T.sleep(600); return { warn, check, entry, paper: document.querySelector(".paper").innerText };`);
  expect("시세로 고치면 표시가 사라지고 근거가 남음, 단위 실수 안내", r.warn.includes("천원 단위가 맞는지") && r.check.includes("7,500") && ![r.check, r.entry, r.paper].some((x) => x.includes("시세 확인 필요")) && r.entry.includes("시세 근거 보험개발원 차량기준가액") && /시세 근거: 보험개발원 차량기준가액 \(\d{4}-\d\d-\d\d 조회\)/.test(r.paper), JSON.stringify(r).slice(0, 1500));
  // 목록에 없는 차: 자세히 찾기 + 직접 넣은 금액은 물어보고 바꿈
  r = await ev(`const st = await import("/src/store.js"); const id = (await st.getCase("car1")).items[0].id; location.hash = "#/case/car1/item/" + id + "/car"; await T.sleep(400); await T.click("다시 고르기"); await T.sleep(300); await T.click("형식 번호로 찾기"); await T.sleep(100);
    const s = document.querySelector(".vsheet .search"); s.value = "2022 모닝 프레스티지"; s.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(300); [...document.querySelectorAll(".vsheet .row")].find((x) => x.innerText.includes("2022년형기아모닝가솔린1.0프레스티지A/T")).click(); await T.sleep(200);
    const own = document.querySelector(".vsheet").innerText;
    const orig = window.confirm; let asked = ""; window.confirm = (m) => { asked = m; return false; }; await T.click("이 차로 넣기"); await T.sleep(400); window.confirm = orig; const it = (await st.getCase("car1")).items[0];
    await st.deleteCase("car1"); location.hash = back0 + "/report"; await T.sleep(600); return { own, asked, price: it.price, year: it.year, src: it.priceSourceType };`);
  expect("자세히 찾기: 세금 기준 금액 안 보임, 직접 넣은 7,500은 물어보고 유지", !r.own.includes("세금") && !r.own.includes("5,217") && r.asked.includes("7,500") && r.price === 7500 && r.year === "2022" && r.src === "보험개발원 차량기준가액", JSON.stringify(r));

  // 결과 화면 정리: 비교·사건 백업·겹치는 조사서 버튼 없음. 요약표와 ✕ 닫기
  r = await ev(`const x1 = document.querySelector(".topbar .x")?.getAttribute("href"); await T.step("done"); const main = document.querySelector("main").innerText;
    await T.click("입력용 요약표"); await T.sleep(400); const text = document.querySelector("main").innerText.replace(/\\s+/g, " "); const x2 = document.querySelector(".topbar .x")?.getAttribute("href");
    return { x1, x2, main, text, hash: location.hash, wide: document.documentElement.scrollWidth <= innerWidth };`);
  expect("결과 화면: 비교·사건 백업·겹치는 조사서 버튼 없음, 사건 삭제 있음", !/비교|백업|화재피해 조사서/.test(r.main) && r.main.includes("사건 삭제"), r.main.slice(-300));
  expect("입력용 요약표: 냉장고 입력값·근거·합계, 화면 폭 안", r.hash.endsWith("/entry") && r.text.includes("[4] 가재도구 · 냉장고") && r.text.includes("재구입비(1개) 2,179 천원") && r.text.includes("경과연수 3 년") && r.text.includes("손해율 100%") && r.text.includes("잔가율 60%") && r.text.includes("피해액 1,307천원") && r.text.includes("총 피해액") && !/undefined|null|NaN/.test(r.text) && r.wide, r.text.slice(0, 1500));
  expect("조사서·요약표 오른쪽 위 ✕ → 첫 화면 목록", r.x1 === "#/" && r.x2 === "#/", JSON.stringify([r.x1, r.x2]));
  await shot("23-entry");
  r = await ev(`const st = await import("/src/store.js"); const back = location.hash; const c = structuredClone(await st.getCase(back.split("/")[2])); c.id = "long1";
    for (const it of c.items) { it.source = "제조사 누리집과 온라인 판매가를 함께 확인하여 같은 규격의 새 제품 가격으로 정함 ".repeat(4) + "https://example.com/" + "abcdefghij".repeat(12); it.priceSourceType = "견적서와 거래명세서를 대조하여 확인한 금액 ".repeat(4); }
    await st.putCase(c); location.hash = "#/case/long1/entry"; await T.sleep(500);
    const cards = [...document.querySelectorAll(".entry")]; const out = cards.filter((s) => s.scrollWidth > s.clientWidth || s.querySelector("table").getBoundingClientRect().right > s.getBoundingClientRect().right + 1).length;
    return { n: cards.length, out, wide: document.documentElement.scrollWidth <= innerWidth, shown: document.querySelector("main").innerText.includes("abcdefghij"), back };`);
  expect("입력용 요약표: 글이 길어도 넓어지지 않고 칸 안에서 줄바꿈", r.n > 1 && r.out === 0 && r.wide && r.shown, JSON.stringify(r));
  await shot("23-entry-long");
  await ev(`const st = await import("/src/store.js"); await st.deleteCase("long1"); location.hash = ${JSON.stringify(r.back)}; await T.sleep(400);`);
  await ev(`await T.step("done"); window.scrollTo(0, 99999); await T.sleep(200);`);
  await shot("24-done-bottom");
  r = await ev(`const st = await import("/src/store.js"); await st.putCase({ id: "del1", name: "결과에서 지울 사건", items: [], cats: [] }); location.hash = "#/case/del1/s/done"; await T.sleep(500);
    const orig = window.confirm; let msg = ""; window.confirm = (m) => { msg = m; return false; }; await T.click("사건 삭제"); await T.sleep(300); const kept = !!(await st.getCase("del1"));
    window.confirm = () => true; await T.click("사건 삭제"); await T.sleep(700); window.confirm = orig; return { msg, kept, gone: !(await st.getCase("del1")), hash: location.hash };`);
  expect("결과 화면 사건 삭제: 취소하면 유지, 확인하면 삭제 후 목록", r.msg.includes("결과에서 지울 사건") && r.msg.includes("현장사진") && r.kept && r.gone && r.hash === "#/", JSON.stringify(r));

  }
  if (run(3)) {
  await ev(`localStorage.setItem("fd.relayUrl", "http://localhost:${relayPort}"); location.hash = "#/"; await T.sleep(300);`);
  await ev(`const st = await import("/src/store.js"); await st.putCase({ id: "keep1", name: "보관 시험", fireDate: "2026-12-20", cats: ["furniture"], items: [{ id: "k1", category: "furniture", method: "individual", label: "책상", price: 100, qty: 1, elapsed: 1, life: 5, lossRate: 100 }] });`);
  // 공공 서버 오류: 한 번은 저절로 다시, 그래도 안 되면 눈에 띄는 안내와 [다시 조회]
  r = await ev(`const st = await import("/src/store.js"); await st.putCase({ id: "fail1", name: "조회 실패", fireDate: "2026-12-23", items: [], cats: ["building"] });
    window.F0 = window.fetch; window.FN = { building: 0, trades: 0 }; window.FAIL = { building: 2, trades: 0 };
    window.fetch = (u, o) => { const k = String(u).includes("/building?") ? "building" : String(u).includes("/trades?") ? "trades" : null; if (k) { FN[k]++; if (FAIL[k] > 0) { FAIL[k]--; return Promise.resolve(Response.json({ error: "공공 API 응답 오류 500" }, { status: 502 })); } } return F0(u, o); };
    location.hash = "#/case/fail1/s/info"; await T.sleep(400); await T.click("🔍 조회"); await T.sleep(200); document.querySelector(".sheet .search").value = "사하구 예시로 1"; await T.click("검색", document.querySelector(".sheet")); await T.sleep(800);
    document.querySelector(".sheet .list .row").click(); await T.sleep(2600); document.querySelectorAll(".sheet-wrap").forEach((x) => x.remove()); const b = document.querySelector(".site-fail .btn.primary");
    return { n: FN.building, text: document.querySelector(".card.site").innerText, seen: b?.checkVisibility(), label: b?.textContent, wide: b?.getBoundingClientRect().width > 250, count: [...document.querySelectorAll(".card.site button")].filter((x) => x.textContent.includes("다시 조회")).length };`);
  expect("건축물대장 오류: 저절로 한 번 더, 안내와 큰 [다시 조회] 단추가 바로 보임", r.n === 2 && r.seen && r.wide && r.count === 1 && r.label === "🔄 다시 조회" && r.text.includes("건축물대장 정보를 가져오지 못했습니다") && r.text.includes("다시 조회해 보세요") && r.text.includes("511만원"), JSON.stringify(r));
  await shot("30-site-fail");
  r = await ev(`FAIL.building = 1; await T.click("다시 조회"); await T.sleep(2600); const text = document.querySelector(".card.site").innerText; const fail = !!document.querySelector(".site-fail"); const plain = T.btn("다시 조회", document.querySelector(".card.site")).checkVisibility();
    await T.click("건축물대장 보기"); await T.sleep(200); return { n: FN.building, text, fail, plain, reg: document.querySelector(".sheet .register").innerText.replace(/\\s+/g, " "), links: [...document.querySelectorAll(".sheet a")].map((a) => a.href).join(" "), fits: (() => { const sb = document.querySelector(".sheet .sheet-body"); const reg = document.querySelector(".sheet .register"); return sb.scrollWidth <= sb.clientWidth && reg.getBoundingClientRect().right <= sb.getBoundingClientRect().right + 1; })() };`);
  expect("다시 조회 → 채워지고 안내 사라짐, [다시 조회] 단추는 그대로 보임", r.n === 4 && !r.fail && r.plain && r.text.includes("경과연수 16년"), JSON.stringify(r));
  expect("건축물대장 보기: 표제부 내용과 공식 열람 사이트, 좌우로 밀지 않고 한 화면 폭에 들어감", r.fits && r.reg.includes("철근콘크리트구조") && r.reg.includes("12,450.6㎡") && r.reg.includes("2010-03-15") && r.links.includes("gov.kr") && r.links.includes("eais.go.kr"), JSON.stringify(r));
  await shot("31-register");
  r = await ev(`history.back(); await T.sleep(400); location.hash = "#/case/fail1/s/info"; await T.sleep(400); FAIL.building = 9; FAIL.trades = 9; await T.click("다시 조회", document.querySelector(".card.site")); await T.sleep(1800); const x = document.querySelector(".card.site").innerText;
    window.fetch = F0; const st = await import("/src/store.js"); await st.deleteCase("fail1"); location.hash = "#/"; await T.sleep(400); return x;`);
  expect("다시 조회가 또 실패해도 있던 자료는 그대로", r.includes("경과연수 16년") && r.includes("511만원"), r);

  // 사건이 많을 때: 20건씩 더 보기, 검색, 검색을 바꿔도 선택 유지, 고른 것만 삭제
  r = await ev(`const st = await import("/src/store.js"); window.L0 = (await st.allCases()).length;
    for (let i = 1; i <= 24; i++) await st.putCase({ id: "many" + i, name: "많은 사건 " + String(i).padStart(2, "0"), address: i % 2 ? "하단동" : "괴정동", fireDate: "2026-11-" + String(i).padStart(2, "0"), items: [], cats: [] });
    location.hash = "#/settings"; await T.sleep(300); location.hash = "#/"; await T.sleep(600); window.rowsN = () => document.querySelectorAll(".cases .list .row").length;
    window.find = async (q) => { const i = document.querySelector(".cases .search"); i.value = q; i.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(100); };
    const first = rowsN(), more = T.btn("더 보기").textContent; await T.click("더 보기"); return { L0, first, more, all: rowsN(), gone: !T.btn("더 보기") };`);
  expect("사건 목록: 20건만 보이고 더 보기로 나머지", r.first === 20 && r.more === `더 보기 (남은 ${r.L0 + 4}건)` && r.all === r.L0 + 24 && r.gone, JSON.stringify(r));
  r = await ev(`await find("하단동 11-03"); const one = document.querySelector(".cases").innerText; const n = rowsN(); await find("없는이름"); const none = document.querySelector(".cases").innerText;
    await find("괴정동"); location.hash = document.querySelector(".cases .list a").getAttribute("href"); await T.sleep(500); location.hash = "#/"; await T.sleep(500);
    return { one, n, none, kept: document.querySelector(".cases .search").value, keptN: rowsN() };`);
  expect("사건 검색: 주소+날짜, 결과 없음 안내, 돌아와도 검색 유지", r.n === 1 && r.one.includes("많은 사건 03") && r.none.includes("찾는 사건이 없습니다") && r.kept === "괴정동" && r.keptN === 12, JSON.stringify(r));
  await shot("25-list-search");
  r = await ev(`await T.click("편집"); await find("사건 05"); document.querySelector(".cases .list .row").click(); await find("사건 06"); document.querySelector(".cases .list .row").click();
    await find("사건 05"); const on = document.querySelector(".cases .list .row").getAttribute("aria-checked"); const label = document.querySelector(".cases-del .btn").textContent;
    const orig = window.confirm; let msg = ""; window.confirm = (m) => { msg = m; return true; }; document.querySelector(".cases-del .btn").click(); await T.sleep(700); window.confirm = orig;
    const st = await import("/src/store.js"); const left = (await st.allCases()).map((c) => c.id); for (const id of left.filter((x) => x.startsWith("many"))) await st.deleteCase(id);
    location.hash = "#/settings"; await T.sleep(300); location.hash = "#/"; await T.sleep(400);
    return { on, label, msg, n: left.length, gone: !left.includes("many5") && !left.includes("many6"), L0, noSearch: !document.querySelector(".cases .search"), end: rowsN() };`);
  expect("검색을 바꿔도 선택 유지, 고른 2건만 삭제, 10건 이하면 검색 칸 없음", r.on === "true" && r.label === "선택한 2건 삭제" && r.msg.includes("많은 사건 05") && r.msg.includes("많은 사건 06") && r.gone && r.n === r.L0 + 22 && r.noSearch && r.end === r.L0, JSON.stringify(r));

  // 항목 화면에서 주소 조회 → 그 항목과 다음 항목에 함께 적용
  r = await ev(`const st = await import("/src/store.js"); await st.putCase({ id: "late1", name: "나중에 주소", fireDate: "2026-12-23", items: [], cats: ["building", "facility"] });
    location.hash = "#/case/late1/s/pick"; await T.sleep(400); await T.next(); await T.type("설명(품명·위치)", "안방"); await T.click("주소로 자동 채우기"); await T.sleep(200);
    document.querySelector(".sheet .search").value = "사하구 예시로 1"; await T.click("검색", document.querySelector(".sheet")); await T.sleep(800); document.querySelector(".sheet .list .row").click(); await T.sleep(1500); await T.click("건너뛰기");
    const hash = location.hash, head = document.querySelector(".stephead").innerText.replace(/\\s+/g, " "), box = document.querySelector("main").innerText, open = !!document.querySelector(".card.site"), kept = T.field("설명(품명·위치)").querySelector("input").value; const a = (await st.getCase("late1")).items[0].elapsed;
    return { hash, head, open, kept, a, box: box.includes("주소 조회값"), first: T.field("설명(품명·위치)").getBoundingClientRect().bottom <= document.querySelector("main .manual").getBoundingClientRect().top };`);
  await shot("29-item-address");
  const late = await ev(`const st = await import("/src/store.js"); await T.step("building"); await T.next(); const f = (await st.getCase("late1")).items.find((x) => x.category === "facility"); await st.deleteCase("late1"); return f?.elapsed;`);
  expect("항목 화면에서 주소 조회: 설명 칸이 맨 위, 입력은 그대로, 경과 16년이 건물·부대설비에 함께 들어감", r.hash.endsWith("/what") && r.first && r.box && r.open && r.kept === "안방" && r.a === 16 && late === 16, JSON.stringify({ ...r, late }));

  r = await ev(`const st = await import("/src/store.js"); await st.putCase({ id: "fa1", name: "집기 면적", items: [{ id: "f1", category: "furniture", method: "simple", label: "" }], cats: ["furniture"] }); location.hash = "#/case/fa1/item/f1/area"; await T.sleep(600); return document.querySelector("main").innerText;`);
  await shot("33-furniture-area");
  await ev(`const st = await import("/src/store.js"); location.hash = "#/"; await T.sleep(400); await st.deleteCase("fa1");`);
  expect("집기비품: 소실면적이 아니라 집기가 놓여 있던 수용면적을 물음", r.includes("집기가 놓여 있던 면적은 얼마인가요?") && r.includes("수용면적") && !r.includes("피해를 입은 면적은 얼마") && r.split("바닥면적입니다").length === 2, r);

  // 뒤로가기: 첫 화면은 늘 기록의 맨 아래, 되돌아간 화면은 다시 쌓이지 않음
  r = await ev(`const st = await import("/src/store.js"); const it = (id) => ({ id, category: "furniture", method: "individual", label: "책상", price: 100, qty: 1, elapsed: 1, life: 5, lossRate: 100 });
    await st.putCase({ id: "nv1", name: "뒤로가기", fireDate: "2026-12-20", cats: ["furniture"], items: [it("n1")] }); location.hash = "#/settings"; await T.sleep(300); location.hash = "#/"; await T.sleep(400);
    const at = () => location.hash.replace("#/case/nv1", "") + ":" + history.state.trail.length, back = async () => { history.back(); await T.sleep(350); return at(); }, out = [at()];
    document.querySelector('.cases .list a[href*="nv1"]').click(); await T.sleep(500); out.push(at()); await T.step("pick"); await T.step("furniture"); out.push(at());
    document.querySelector(".catsum .list .row").click(); await T.sleep(400); await T.page("price"); await T.page("elapsed"); out.push(at()); out.push(await back());
    await T.finish(); await T.sleep(200); out.push(at()); await T.step("done"); out.push(at()); await T.step("pick"); out.push(at()); out.push(await back());
    await T.step("pick"); document.querySelector(".topbar .x").click(); await T.sleep(500); out.push(at(), !!document.querySelector(".cases"), document.querySelectorAll(".sheet-wrap").length); return out;`);
  const under = await send("Page.getNavigationHistory"), cur = under.entries[under.currentIndex], below = under.entries[under.currentIndex - 1];
  expect("뒤로가기: 길만 남고, ✕로 첫 화면에 가면 그 아래에 작업 화면이 없음", r[0] === "#/:1" && r[1] === "/s/done:2" && r.at(-3) === "#/:1" && r.at(-2) === true && cur.url.endsWith("#/") && !below?.url.includes("#"), JSON.stringify([r, cur.url, below?.url]));
  expect("뒤로가기: 항목을 마치면 질문 화면은 빠지고 앞 단계로", r.slice(2, 9).join(" ").replaceAll("/item/n1", "") === "/s/furniture:4 /elapsed:7 /price:6 /s/furniture:4 /s/done:2 /s/pick:3 /s/done:2", JSON.stringify(r));
  await ev(`const st = await import("/src/store.js"); await st.deleteCase("nv1"); location.hash = "#/settings"; await T.sleep(300); location.hash = "#/"; await T.sleep(400);`);

  // 계산 초기화: 항목만 비우고 사건 정보는 유지, 되돌리기, 두 번째 초기화 때 앞 사진 정리
  r = await ev(`const st = await import("/src/store.js"); const item = (id, p) => ({ id, category: "furniture", method: "individual", label: "책상", price: 100, qty: 1, elapsed: 1, life: 5, lossRate: 100, photoIds: [p] });
    for (const [p, i] of [["rp1", "r1"], ["rp2", "r2"]]) await st.putPhoto({ id: p, caseId: "rs1", itemId: i, blob: new Blob(["x"], { type: "image/jpeg" }), w: 1, h: 1, takenAt: "2026-12-26T00:00:00Z" });
    await st.putCase({ id: "rs1", name: "초기화 시험", address: "예시로 1", memo: "메모", fireDate: "2026-12-20", cats: ["furniture"], items: [item("r1", "rp1")] });
    const orig = window.confirm; let msg = "", yes = false; window.confirm = (m) => { msg = m; return yes; }; const get = () => st.getCase("rs1"), pics = async () => (await st.casePhotos("rs1")).map((p) => p.id).sort().join();
    location.hash = "#/case/rs1/s/done"; await T.sleep(500); await T.click("계산 초기화"); await T.sleep(300); const no = (await get()).items.length;
    yes = true; await T.click("계산 초기화"); await T.sleep(500); const a = await get(), hash = location.hash, amt = document.querySelector(".navinfo").innerText, pa = await pics();
    window.RS = { msg, no, a: [a.items.length, a.cats.length, a.name, a.address, a.memo, a.fireDate].join("|"), hash, amt, pa }; return 1;`);
  await shot("34-reset");
  r = await ev(`const st = await import("/src/store.js"); const get = () => st.getCase("rs1"); await T.click("되돌리기"); await T.sleep(400); const b = await get(); const back = [b.items.map((x) => x.id).join(), b.cats.join(), !b.cleared, !!T.btn("계산 초기화")].join("|");
    await T.click("계산 초기화"); await T.sleep(400); const c2 = await get(); c2.items = [{ ...c2.cleared.items[0], id: "r2", photoIds: ["rp2"] }]; await st.putCase(c2); location.hash = "#/"; await T.sleep(300); location.hash = "#/case/rs1/s/pick"; await T.sleep(400); const hidden = !T.btn("되돌리기");
    await T.click("계산 초기화"); await T.sleep(500); const left = (await st.casePhotos("rs1")).map((p) => p.id).join(); location.hash = "#/"; await T.sleep(300); await st.deleteCase("rs1"); delete window.confirm; return { ...RS, back, hidden, left };`);
  expect("계산 초기화: 취소하면 그대로, 확인하면 항목만 비우고 사건 정보 유지", r.no === 1 && r.msg.includes("1건(현장사진 1장 포함)") && r.a === "0|0|초기화 시험|예시로 1|메모|2026-12-20" && r.hash.endsWith("/s/pick") && /\b0천원/.test(r.amt) && r.pa === "rp1,rp2", JSON.stringify(r));
  expect("초기화 되돌리기, 새 항목을 넣으면 되돌리기 숨김, 다시 초기화하면 앞 사진만 정리", r.back === "r1|furniture|true|true" && r.hidden && r.left === "rp2", JSON.stringify(r));

  // 가재도구 집 면적: 검색어의 동·호로 바로, 단독주택은 연면적, 다가구는 직접
  r = await ev(`const st = await import("/src/store.js"); const out = {}; const F1 = window.fetch;
    const go = async (id, q) => { await st.putCase({ id, name: id, fireDate: "2026-12-23", items: [], cats: ["householdGoods"] }); location.hash = "#/case/" + id + "/s/info"; await T.sleep(500); await T.click("🔍 조회"); await T.sleep(200);
      document.querySelector(".sheet .search").value = q; await T.click("검색", document.querySelector(".sheet")); await T.sleep(800); document.querySelector(".sheet .list .row").click(); await T.sleep(2200);
      const sheets = document.querySelectorAll(".sheet").length, li = [...document.querySelectorAll(".card.site li")].find((x) => x.textContent.includes("집 면적"))?.innerText;
      await T.step("householdGoods"); await T.click("＋ 가재도구 추가"); await T.sleep(400); await T.page("areaM2"); const f = T.field("주택면적"); out[id] = { sheets, li, v: f.querySelector("input").value, text: f.innerText.replace(/\\s+/g, " ") }; };
    await go("ha1", "사하구 예시로 1 101동 1203호");
    let etc = "단독주택"; window.fetch = async (u, o) => { const r = await F1(u, o); if (!String(u).includes("/building?")) return r; const d = await r.json(); d.titles = [{ ...d.titles[0], dongNm: "", bldNm: "", mainPurps: "단독주택", etcPurps: etc, totArea: 98.5, hhld: 0, ho: 0 }]; return Response.json(d); };
    await go("ha2", "사하구 예시로 1"); etc = "다가구주택"; await go("ha3", "사하구 예시로 1"); window.fetch = F1; return out;`);
  await shot("32-area-multi");
  await ev(`const st = await import("/src/store.js"); location.hash = "#/"; await T.sleep(400); for (const id of ["ha1", "ha2", "ha3"]) await st.deleteCase(id);`);
  expect("집 면적: 검색어에 동·호를 적으면 묻지 않고 전유면적 84.97㎡", r.ha1.sheets === 0 && r.ha1.v === "84.97" && r.ha1.li.includes("84.97㎡"), JSON.stringify(r.ha1));
  expect("집 면적: 단독주택은 연면적 98.5㎡ 자동 입력·출처 표시", r.ha2.sheets === 0 && r.ha2.v === "98.5" && r.ha2.text.includes("연면적(단독주택)"), JSON.stringify(r.ha2));
  expect("집 면적: 다가구는 넣지 않고 그 집 면적만 넣으라고 안내", r.ha3.sheets === 0 && r.ha3.v === "" && r.ha3.text.includes("건물 전체는 98.5㎡") && r.ha3.text.includes("그 집이 쓰는 면적만"), JSON.stringify(r.ha3));

  // 예시 문구: 항목에 맞고, 표 검색 예시는 실제로 찾아진다
  r = await ev(`const st = await import("/src/store.js"); const out = {};
    for (const [cat, method] of [["machinery", "replacement"], ["tools", "individual"], ["furniture", "individual"], ["householdGoods", "individual"]]) {
      await st.putCase({ id: "ex1", name: "예시", items: [{ id: "e1", category: cat, method, label: "" }], cats: [cat] });
      location.hash = "#/settings"; await T.sleep(250); location.hash = "#/case/ex1/item/e1/price"; await T.sleep(700);
      const s = document.querySelector(".inpick .search"), ph = s.placeholder, hits = [];
      for (const w of ph.match(/예: (.*)\\)/)[1].split(", ")) { s.value = w; s.dispatchEvent(new Event("input", { bubbles: true })); await T.sleep(80); hits.push(document.querySelectorAll(".inpick .list .row").length); }
      await T.click("쇼핑 검색"); await T.sleep(200); out[cat] = { ph, hits, shop: T.field("검색어").querySelector("input").placeholder }; document.querySelectorAll(".sheet-wrap").forEach((x) => x.remove());
    } await st.deleteCase("ex1"); return out;`);
  expect("예시 문구: 기계·공구·집기·가재마다 다르고 표에서 찾아짐", new Set(Object.values(r).map((x) => x.ph)).size === 4 && new Set(Object.values(r).map((x) => x.shop)).size === 4 && Object.values(r).every((x) => x.hits.every((n) => n > 0)), JSON.stringify(r));
  console.log("  " + JSON.stringify(r));

  // 자판이 조합 중일 때 내린 목록에서 고르기: 화면이 검색칸 쪽으로 밀려도 누른 줄이 골라진다(실제 터치로)
  r = {};
  for (const [cat, method, page, q] of [["householdGoods", "individual", "price", "TV"], ["householdGoods", "individual", "all", "TV"], ["building", "standard", "unitPrice", "조"]]) {
    await ev(`const st = await import("/src/store.js"); await st.putCase({ id: "ime1", name: "조합", items: [{ id: "i1", category: "${cat}", method: "${method}", label: "x" }], cats: ["${cat}"] });
      location.hash = "#/settings"; await T.sleep(250); location.hash = "#/case/ime1/item/i1/${page}"; await T.sleep(500); if ("${page}" === "all") { await T.click("표에서 고르기"); await T.sleep(400); }
      for (let i = 0; i < 30 && !document.querySelector(".inpick .search, .sheet .search"); i++) await T.sleep(100); document.querySelector(".inpick .search, .sheet .search").focus();`);
    await send("Input.imeSetComposition", { text: q, selectionStart: q.length, selectionEnd: q.length }); await sleep(200);
    const p = await ev(`const b = document.querySelectorAll(".list.pick .row")[14]; b.scrollIntoView({ block: "center" }); await T.sleep(150); const k = b.getBoundingClientRect(); return { x: k.x + k.width / 2, y: k.y + k.height / 2, want: b.querySelector("strong").textContent.replace(" · ", " ") };`);
    await send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y }] }); await sleep(60);
    await send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(600);
    r[`${cat}/${page}`] = { want: p.want, got: await ev(`const st = await import("/src/store.js"); return (await st.getCase("ime1")).items[0].source ?? "";`) };
  }
  await ev(`location.hash = "#/settings"; await T.sleep(300); await (await import("/src/store.js")).deleteCase("ime1");`);
  expect("검색 중(자판 조합 중) 내린 목록에서 눌러도 그 줄이 골라짐", Object.values(r).every((x) => x.got.includes(x.want)), JSON.stringify(r));

  // 백업 알림
  r = await ev(`const L = localStorage; L.setItem("fd.lastBackup", "2026-01-02T00:00:00.000Z"); const home = async () => { location.hash = "#/settings"; await T.sleep(500); const keep = document.querySelector(".keep").textContent; location.hash = "#/"; await T.sleep(500); return [!!document.querySelector(".remind"), keep]; };
    const [on, keep] = await home(); const text = document.querySelector(".remind")?.innerText; return { on, keep, text };`);
  await shot("30-backup-remind");
  const later = await ev(`await T.click("나중에"); const now = !!document.querySelector(".remind"); location.hash = "#/settings"; await T.sleep(400); location.hash = "#/"; await T.sleep(500); return [now, !!document.querySelector(".remind")].join();`);
  expect("백업 알림: 오래되면 첫 화면에 나오고 '나중에'로 쉼, 설정에 보관 상태", r.on && r.text.includes("2026-01-02") && r.keep.length > 10 && later === "false,false", JSON.stringify({ ...r, later }));

  // 매뉴얼 전수 대조(v0.12.0)에서 고친 것 — 금액이 엉뚱하게 바뀌지 않는지
  await ev(`const st = await import("/src/store.js"); window.AU = { id: "audit1", name: "대조 점검", fireDate: "2026-12-01", address: "", memo: "", cats: [], createdAt: new Date().toISOString(), items: [
    { id: "b1", category: "building", method: "standard", label: "주택", unitPrice: 1520, area: 100, elapsed: 10, life: 50, lossTable: "building", lossOption: "B8", lossRate: 20 },
    { id: "f1", category: "facility", method: "actual", label: "화재탐지", unitPrice: 9.5, units: 100, source: "별표5 P형", elapsed: 10, lossTable: "facility", lossOption: "F0", lossRate: 100 },
    { id: "m1", category: "machinery", method: "replacement", label: "프레스", price: 9000, qty: 1, elapsed: 3, source: "조사자 확인가", lossTable: "machinery", lossOption: "M1", lossRate: 100 },
    { id: "v1", category: "inventory", method: "book", label: "의류", value: 1000, lossRate: 100 },
    { id: "o1", category: "other", method: "replacement", label: "비계", price: 1000, qty: 1, elapsed: 5, life: 10, lossRate: 100 },
    { id: "s1", category: "structure", method: "originalCost", label: "옹벽", originalCost: 10000, elapsed: 20, priceIndexPct: 143, damagedUnits: 1, totalUnits: 0, life: 50, lossTable: "building", lossOption: "B8", lossRate: 20 },
    { id: "z1", category: "businessFacility", method: "simple", label: "식당", unitPrice: 300, industry: "일반음식점, 다과점", source: "표3-5 일반음식점, 다과점 '중' 300천원/㎡", area: 50, elapsed: 3, lossTable: "businessFacility", lossOption: "S1", lossRate: 100 },
    { id: "z2", category: "businessFacility", method: "repair", label: "주점", quotes: [1000, 1200], replacementCost: 3000, elapsed: 3 } ] };
    await st.putCase(AU); window.AG = async (i) => (await st.getCase("audit1")).items.find((x) => x.id === i); window.AP = async (i, k) => { location.hash = "#/case/audit1/item/" + i + "/" + k; await T.sleep(500); };`);
  r = await ev(`await AP("f1", "life"); await T.click("표에서 내용연수 고르기"); await T.sleep(400); document.querySelector(".sheet ul.pick button").click(); await T.sleep(400); const f = await AG("f1");
    await AP("m1", "life"); const noShop = !T.btn("쇼핑 검색"); await T.click("표에서 내용연수 고르기"); await T.sleep(700); document.querySelector(".sheet ul.pick button").click(); await T.sleep(400); const m = await AG("m1");
    return { f: [f.unitPrice, f.life, f.source], m: [m.price, m.life > 0, m.source, /천원/.test(m.lifeSource)], noShop };`);
  expect("내용연수만 표에서 골라도 단가·가격은 그대로", JSON.stringify(r) === JSON.stringify({ f: [9.5, 50, "별표5 P형"], m: [9000, true, "조사자 확인가", false], noShop: true }), JSON.stringify(r));
  r = await ev(`await AP("f1", "method"); await T.opt("간이"); const a = (await AG("f1")).unitPrice ?? null, h1 = location.hash.split("/").pop(); await AP("f1", "method"); await T.opt("실질"); return [h1, a, (await AG("f1")).unitPrice].join();`);
  expect("산정방식을 바꾸면 단가 칸이 비고, 되돌리면 살아남", r === "unitPrice,,9.5", r);
  r = await ev(`await AP("m1", "elapsed"); await T.click("특별한 경우"); await T.sleep(300); const s = document.querySelector(".sheet").innerText; window.S1 = s; return s;`);
  await shot("31-special");
  const sp = await ev(`const sheet = document.querySelector(".sheet"); const ins = sheet.querySelectorAll("input"); const type = (i, v) => { i.value = v; i.dispatchEvent(new Event("input", { bubbles: true })); };
    type(ins[1], "60"); await T.click("대수리", sheet); const bad = sheet.innerText.includes("30% 초과 50% 이하로"); type(ins[0], "2000"); await T.click("비교해서 넣기", sheet); await T.sleep(400); const m = await AG("m1"); await T.next(); const h1 = location.hash.split("/").pop();
    await AP("m1", "check"); const text = document.querySelector("main").innerText, amt = document.querySelector(".rescard .big-amt").innerText; return { bad, price: m.price, rate: m.residualRateOverride, h1, amt, row: text.includes("잔가율(직접 정함)") && !/내용연수\\n/.test(text) };`);
  await shot("32-special-check");
  expect("기계 특별한 경우: 범위 밖 거절, 중고 시세 2,000 적용 → 내용연수 질문 건너뜀", r.includes("중고로 샀는데") && sp.bad && sp.price === 2000 && sp.rate === 100 && sp.h1 === "lossRate" && sp.amt.startsWith("2,000") && sp.row, JSON.stringify(sp));
  r = await ev(`await AP("m1", "elapsed"); await T.click("해제"); const m = await AG("m1"); return [m.price, m.residualRateOverride ?? null].join();`);
  expect("[해제]하면 원래 재구입비로", r === "9000,", r);
  r = await ev(`await AP("v1", "check"); const row = [...document.querySelectorAll(".sumrow")].find((x) => x.innerText.includes("환입금액")).innerText.replace(/\\s+/g, " "); await AP("v1", "lossRate"); await T.next(); const h1 = location.hash.split("/").pop(); await AP("v1", "salvage"); await T.type("환입금액", "300"); await T.next(); return [row, h1, document.querySelector(".rescard .big-amt").innerText].join(" | ");`);
  expect("재고 환입금액: 따로 묻지 않고 확인 화면에 '없음', 넣으면 공제", r.startsWith("환입금액 없음") && r.includes("| check |") && r.includes("700"), r);
  r = await ev(`await AP("o1", "check"); const o = document.querySelector(".rescard .big-amt").innerText; await AP("s1", "check"); const e = document.querySelector(".rescard").innerText; await AP("s1", "totalUnits"); await T.type("전체단위", "1"); await AP("s1", "check"); return [o, e, document.querySelector(".rescard").innerText].join(" | ").replace(/\\s+/g, " ");`);
  expect("기타 재구입비 감가(10년 중 5년 → 55%), 0으로 나누기 막음, 물가상승률 불일치 알림", r.startsWith("550") && r.includes("전체단위 값은 0보다 커야") && r.includes("20년의 물가상승률은 252%"), r);
  r = await ev(`await AP("z1", "life"); const first = document.querySelector(".inpick .mine button").innerText.replace(/\\s+/g, " "); document.querySelector(".inpick .mine button").click(); await T.sleep(500); const a = (await AG("z1")).life;
    await AP("z2", "life"); document.querySelector(".inpick .btn.primary").click(); await T.sleep(500); const z2 = await AG("z2"); await AP("z2", "check"); const amt = document.querySelector(".rescard .big-amt").innerText;
    await AP("z1", "life"); const src = document.querySelector(".picked").innerText.includes("별표6 숙박"); document.querySelector("details.manual").open = true; await T.type("내용연수", "7"); await T.sleep(300); const z = await AG("z1");
    return [first, a, z2.life, z2.lifeSource, amt, src, z.life, z.lifeSource].join(" | ");`);
  await shot("33-business-life");
  expect("영업시설 내용연수: 고른 업종 제안(9년), 수리비 방식도 표에서(6년), 손으로 고치면 근거에 표시", r.startsWith("일반음식점·다과점 — 9년") && r.includes("| 9 | 6 | 별표7 업소 일괄 6년 | 605") && r.endsWith("true | 7 | 별표6 숙박 및 음식점업 일반음식점·다과점 → 조사자가 고친 값(표 값 9)"), r);
  r = await ev(`location.hash = "#/case/audit1/report"; await T.sleep(700); return document.querySelector(".paper").innerText;`);
  expect("조사서: 환입금액 공제·기타 재구입비 행", r.includes("환입금액 300천원을 피해액에서 공제") && /비계[\s\S]*1,000[\s\S]*55/.test(r), r.slice(0, 200));
  await ev(`const st = await import("/src/store.js"); await st.deleteCase("audit1"); location.hash = "#/"; await T.sleep(300);`);

  }
  if (run(4)) {
  // ── 실수로 두 번 누르기, 창을 연 채 뒤로가기, 고쳐 넣기 (v0.13.4 전체 점검에서 고친 것) ──
  await ev(`const st = await import("/src/store.js"); window.confirm = () => true;
    window.G = { all: () => st.allCases(), get: async (id) => (await st.allCases()).find((c) => c.id === id), put: (c) => st.putCase({ address: "", memo: "", fireDate: "2026-12-20", createdAt: new Date().toISOString(), ...c }),
      to: async (h) => { location.hash = h; await T.sleep(400); }, text: (q = "main") => (document.querySelector(q)?.innerText ?? "").replace(/\\s+/g, " "),
      date: async (el, v) => { el.value = v; el.dispatchEvent(new Event("change", { bubbles: true })); await T.sleep(300); },
      twice: async (t) => { const b = T.btn(t); if (!b) throw new Error("버튼 없음: " + t); b.click(); b.click(); await T.sleep(600); } };`);
  r = await ev(`const had = (await G.all()).length; await G.twice("새 사건"); const made = (await G.all()).length - had;
    await G.put({ id: "g1", name: "두 번 누르기", cats: ["furniture", "vehicle"], items: [{ id: "a", category: "furniture", method: "book", label: "책상", value: 100, lossTable: "furniture", lossOption: "U1", lossRate: 100 }] });
    const n = async () => (await G.get("g1")).items.length;
    await G.to("#/case/g1/s/furniture"); await G.twice("하나 더 추가"); const add = await n();
    await G.to("#/case/g1/s/furniture"); await G.to("#/case/g1/item/a/check"); await G.twice("복제"); const copy = await n();
    await G.to("#/case/g1/s/furniture"); await G.twice("다음: 차량"); const next = await n(); return { made, add, copy, next };`);
  expect("두 번 눌러도 한 번만: 새 사건 1, 하나 더 추가 1→2, (빈 것 정리) 복제 1→2, 다음 2→3", JSON.stringify(r) === JSON.stringify({ made: 1, add: 2, copy: 2, next: 3 }), JSON.stringify(r));
  r = await ev(`await G.to("#/case/g1/item/a/method"); const o = document.querySelector(".opt"); o.click(); o.click(); await T.sleep(700); return location.hash.split("/").pop();`);
  expect("선택 카드를 두 번 눌러도 질문 하나만 넘어감", r === "value", r);
  r = await ev(`await G.to("#/case/g1/s/pick"); const before = G.text().includes("건 입력"); await T.click("계산 초기화"); await T.sleep(400); return [before, (await G.get("g1")).items.length, G.text().includes("건 입력"), G.text().includes("되돌리기"), location.hash].join();`);
  await shot("40-pick-reset");
  expect("피해대상 화면에서 계산 초기화 → 그 자리에서 비워지고 되돌리기가 보임", r === "true,0,false,true,#/case/g1/s/pick", r);

  await ev(`await G.put({ id: "g2", name: "창", cats: ["machinery"], items: [{ id: "m", category: "machinery", method: "replacement", label: "선반", price: 1000, qty: 1, elapsed: 1, life: 10, lossTable: "machinery", lossOption: "M1", lossRate: 100 }] });
    await G.to("#/case/g2/item/m/elapsed"); await T.click("날짜로 계산");`);
  const opened = await ev(`return document.querySelectorAll(".sheet-wrap").length;`);
  for (const type of ["keyDown", "keyUp"]) await send("Input.dispatchKeyEvent", { type, key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 }); // 휴대폰 뒤로가기와 같은 '닫기' 요청
  await sleep(300);
  r = await ev(`return [document.querySelectorAll(".sheet-wrap").length, location.hash].join();`);
  expect("창을 연 채 닫기 요청 → 창만 닫히고 화면은 그대로", opened === 1 && r === "0,#/case/g2/item/m/elapsed", `${opened} ${r}`);
  r = await ev(`await T.click("날짜로 계산"); await G.date(document.querySelector('.sheet input[type="date"]'), "2020-01-10"); await T.click("적용", document.querySelector(".sheet")); await T.sleep(300); const src = document.querySelector("main .src")?.innerText;
    await G.to("#/case/g2/s/info"); await G.date(T.field("화재일").querySelector("input"), "2026-01-05"); await G.to("#/case/g2/s/done");
    const a = [...document.querySelectorAll("main .card .warn a")].find((x) => x.textContent === "기계장치 · 선반"), w = a?.parentElement.innerText; a?.click(); await T.sleep(400); return { src, w, h: location.hash, card: G.text(".rescard") };`);
  await shot("41-date-changed");
  expect("화재일을 고치면 전에 날짜로 계산한 경과연수를 다시 보라고 알림(결과 화면에서 누르면 그 항목으로)", r.src?.includes("2020-01-10 ~ 2026-12-20") && r.w?.includes("화재일(2026-01-05)에 맞게 다시 계산하세요") && r.h === "#/case/g2/item/m/check" && r.card.includes("다시 계산하세요"), JSON.stringify(r));

  r = await ev(`await G.put({ id: "g3", name: "빠진 칸", cats: ["building"], items: [{ id: "b", category: "building", method: "standard", label: "거실" }] }); await G.to("#/case/g3/item/b/check"); const need = G.text(".rescard"); await T.click("채우러 가기"); await T.sleep(300); const h = location.hash.split("/").pop();
    document.querySelector("details.manual").open = true; await T.type("신축단가", "１,２００"); await G.to("#/case/g3/item/b/check"); return { need, h, rows: G.text("main .list"), next: G.text(".rescard") };`);
  expect("빠진 칸을 하나씩 알리고 '채우러 가기'가 그 질문을 엶, 전각 숫자·쉼표도 읽음", r.need.includes("신축단가를 입력하세요") && r.h === "unitPrice" && r.rows.includes("1,200 천원/㎡") && r.next.includes("소실면적을 입력하세요"), JSON.stringify(r));

  r = await ev(`await G.put({ id: "g4", name: "화재일", cats: ["building"], items: [], site: { juso: { roadAddr: "예시로 1", jibunAddr: "예시동 1" }, fetchedAt: "2026-12-20T00:00:00Z", titleIdx: 0, titles: [{ dongNm: "", mainPurps: "단독주택", etcPurps: "단독주택", strct: "벽돌구조", useAprDay: "20050101", totArea: 100 }], price: { priceManwon: 300, scope: "시군구 전체", n: 3, period: "2026.07~2026.12", source: "실거래가" } } });
    await G.to("#/case/g4/s/info"); const t = () => G.text(".card.site .autofill"), out = [t()]; for (const v of ["", "2001-01-01"]) { await G.date(T.field("화재일").querySelector("input"), v); out.push(t()); } return out;`);
  expect("건물 경과연수 안내: 화재일이 없으면 넣으라고, 사용승인일보다 앞서면 확인하라고", r[0].includes("경과연수 21년") && r[1].includes("화재일을 넣으면") && r[2].includes("화재일을 확인하세요"), JSON.stringify(r));

  r = await ev(`const c = await G.get("g4"); await G.put({ ...c, fireDate: "2026-12-20", site: { ...c.site, land: { price: 2350000, year: "2026" } }, items: [{ id: "b", category: "building", method: "standard", label: "거실", unitPrice: 704, area: 66, elapsed: 10, life: 75, lossTable: "building", lossOption: "B5", lossRate: 40 }] });
    await G.to("#/case/g4/report"); const paper = G.text(".paper"); await G.to("#/case/g4/s/info"); const card = G.text(".card.site"); await T.click("조회 자료 지우기"); await T.sleep(400); const c2 = await G.get("g4");
    return { paper: paper.includes("건축물 현황") && !paper.includes("공시지가"), card: !/공시지가|더 보기/.test(card), gone: !c2.site && !document.querySelector(".card.site"), kept: [c2.items[0].area, c2.items[0].elapsed].join() };`);
  expect("전에 받아 둔 공시지가는 카드·조사서에 안 나오고, [조회 자료 지우기]는 항목에 넣은 값을 남김", r.paper && r.card && r.gone && r.kept === "66,10", JSON.stringify(r));

  r = await ev(`await G.put({ id: "g5", name: "비율", cats: ["householdGoods"], items: [{ id: "h", category: "householdGoods", method: "simple", label: "살림", houseType: "apt", state: "중", areaM2: 66, persons: 3, priceManwon: 400, lossTable: "householdGoods" }] });
    const loss = () => G.to("#/case/g5/item/h/lossRate"), card = async () => { await T.next(); return G.text(".rescard"); };
    await loss(); await T.loss("직접"); const stay = location.hash.split("/").pop(), empty = await card(); await loss(); await T.type("손해율", "30"); const noWhy = await card(); await loss(); await T.type("정한 근거", "전체 40점 중 12점"); const done = await card();
    await G.to("#/case/g5/item/h/method"); await T.opt("개별"); return { stay, empty, noWhy, done, left: (await G.get("g5")).items[0].lossOption ?? null };`);
  expect("가재도구 간이평가: 손해율을 비율로 직접 넣음(근거 필수) · 다른 방식과 비교하라는 안내 · 개별로 바꾸면 비워짐", r.stay === "lossRate" && r.empty.includes("손해율을 입력하세요") && r.noWhy.includes("근거를 적어 주세요") && r.done.includes("6,707") && !r.done.includes("⚠") && r.done.includes("간이평가는 실제 피해액과 차이가 크면") && r.left === null, JSON.stringify(r));

  r = await ev(`const bad = [], tap = (h) => { const a = document.createElement("a"); a.href = h; document.body.append(a); a.click(); a.remove(); };
    for (const gap of [0, 1, 3, 10, 30]) { tap("#/"); await T.sleep(250); tap("#/settings"); if (gap) await T.sleep(gap); tap("#/case/g2/s/info"); await T.sleep(350); if (location.hash !== "#/case/g2/s/info" || !G.text(".stephead").includes("언제, 어디서")) bad.push(gap + "ms " + location.hash + " " + G.text(".topbar")); } return bad.join(" / ");`);
  expect("화면을 빠르게 옮겨도 늦게 뜬 앞 화면이 덮지 않음", r === "", r);

  }
  // 서비스워커
  const sw = await ev(`await T.sleep(500); return !!(navigator.serviceWorker && navigator.serviceWorker.controller || (await navigator.serviceWorker.getRegistration()));`);
  expect("서비스워커 등록", sw, String(sw));
} catch (e) {
  checks.push({ name: "실행", ok: false, detail: e.message }); console.log("✗ 실행 오류:", e.message);
} finally {
  for (const p of problems) console.log("!", p);
  const failed = checks.filter((c) => !c.ok).length + problems.length;
  console.log(failed ? `\n문제 ${failed}건` : "\n화면 점검 통과");
  try { ws?.close(); } catch {}
  proc.kill();
  relayProc.kill();
  process.exitCode = failed ? 1 : 0;
}
