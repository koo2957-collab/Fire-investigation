// 현장 입력 화면 — 사건 목록 → 사건 → 항목 입력 → 합계
import { calcItem, calcCase, elapsedYears, renovationElapsed, checkLossRate, residualRate, compositeResidualRate, FINAL_RESIDUAL } from "./engine.js";
import { CATEGORIES, CAT, methodOf, fieldLabel } from "./forms.js";
import { buildReport, summaryTSV } from "./report.js";
import { table, loadCore, flattenFacility, norm } from "./data.js";
import * as store from "./store.js";
import { relay, relaySettings, saveRelaySettings } from "./api.js";
import { TRIAL_ROWS, CAUSES, appAmounts, toThousand, compareRow, compareCase, aggregate, trialCSV } from "./trial.js";
import { TABLE_FILE, TABLE_TITLE, PRICE_SOURCES, tableOfPicker, shopLinks, wonToThousand, median, resizePlan, kstStamp } from "./photo.js";
import { buildingCandidates, registerKeys, elapsedFromApproval, pricePerM2, tradeMonths, exclusiveArea, houseTypeOf, titleSummary, periodLabel } from "./lookup.js";

const $app = document.getElementById("app");
let D; // 시작할 때 읽은 기준표
const fmt = (n) => (n == null || Number.isNaN(n) ? "-" : Number(n).toLocaleString("ko-KR"));
const today = () => kstStamp(new Date()).slice(0, 10);

// ── DOM 도우미 ─────────────────────────────────────────
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs ?? {})) {
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "class") el.className = v;
    else if (k === "dataset") Object.assign(el.dataset, v);
    else if (k in el && typeof v !== "string") el[k] = v;
    else if (k === "value") el.value = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  for (const c of kids.flat(Infinity)) if (c != null && c !== false) el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  return el;
}
// replaceChildren에 null·false·배열이 섞여도 h()와 같은 규칙으로 넣는다("null" 글자가 생기지 않게)
const nativeReplace = Element.prototype.replaceChildren;
Element.prototype.replaceChildren = function (...kids) { return nativeReplace.apply(this, kids.flat(Infinity).filter((k) => k != null && k !== false)); };
const mount = (...nodes) => { $app.replaceChildren(...nodes); window.scrollTo(0, 0); };
const go = (hash) => { location.hash = hash; };
const disclaimer = () => h("p", { class: "disclaimer" },
  "참고용 계산입니다. 공식 산정은 국가화재정보시스템과 매뉴얼 원문으로 확인하세요. 기준: 2026 화재피해액 산정매뉴얼");

function topbar(title, back, right) {
  return h("header", { class: "topbar" },
    back ? h("button", { class: "back", onclick: () => go(back.hash) }, "‹ ", back.label) : h("span"),
    h("h1", {}, title),
    right ?? h("span"));
}

// ── 계산 ──────────────────────────────────────────────
const ctx = () => ({ rules: D.rules, householdGoods: D.householdGoods });

// 빈 견적칸은 빼고 계산한다(합계·조사서도 같은 값으로)
function cleanItem(raw) {
  if (!Array.isArray(raw.quotes)) return raw;
  const item = { ...raw, quotes: raw.quotes.filter((q) => q != null) };
  if (!item.quotes.length) delete item.quotes;
  return item;
}

// 항목 하나: 엔진 계산 + 화면 검사(손해율 설명 선택, 조정 사유)
function tryCalc(raw) {
  const item = cleanItem(raw);
  const m = methodOf(item);
  const lossField = m?.fields.find((f) => f.type === "loss");
  const extra = [];
  if (lossField) {
    if (!item.lossOption) return { ok: false, error: "손해율: 피해 상황을 고르세요" };
    const chk = checkLossRate(D.lossRate, lossField.table, item.lossOption, item.lossRate);
    if (!chk.ok) return { ok: false, error: chk.message };
    if (chk.adjusted && !item.lossReason?.trim()) extra.push("손해율을 조정했으면 사유를 적어 주세요");
  }
  try {
    const res = calcItem(item, ctx());
    if (item.elapsedNote) res.warnings.push(`경과연수: ${item.elapsedNote}`);
    return { ok: true, res, warnings: [...extra, ...res.warnings], needsFix: extra.length > 0 };
  } catch (e) {
    const key = /'(\w+)'/.exec(e.message)?.[1];
    return { ok: false, error: key ? `${fieldLabel(item, key)}을(를) 입력하세요` : e.message };
  }
}

function caseResult(c) {
  const valid = c.items.filter((i) => tryCalc(i).ok).map(cleanItem);
  const r = calcCase(valid, ctx());
  return { ...r, incomplete: c.items.length - valid.length };
}

// ── 사건 목록 ─────────────────────────────────────────
async function viewList() {
  const cases = await store.allCases();
  mount(
    h("header", { class: "hero" }, h("a", { class: "hero-set", href: "#/settings" }, "⚙ 설정"), h("h1", {}, "🔥 화재피해액 계산기"), h("p", {}, "현장 입력용 · 2026 산정매뉴얼 기준")),
    h("main", { class: "page" },
      h("button", { class: "btn primary big", onclick: newCase }, "+ 새 사건"),
      cases.some((c) => c.trial) ? h("a", { class: "btn", href: "#/trial" }, "🧪 시범 운영 결과") : null,
      cases.length === 0 ? h("div", { class: "empty" }, h("p", {}, "저장된 사건이 없습니다."), h("button", { type: "button", class: "linkbtn", onclick: importBackup }, "백업 가져오기")) :
        caseList(cases),
      disclaimer()));
}

// 첫 화면 사건 목록 — 평소에는 누르면 열리고, '편집'을 누르면 골라서 지운다.
// 20건씩 보이고 '더 보기'로 늘린다. 10건이 넘으면 검색 칸이 나온다. 사건을 보고 돌아와도 검색어·펼친 만큼은 남는다.
const LIST_PAGE = 20, SEARCH_FROM = 10;
const listState = { q: "", shown: LIST_PAGE };
function caseList(cases) {
  const rows = cases.map((c) => ({ c, r: caseResult(c) }));
  const picked = new Set();
  let editing = false;
  const box = h("section", { class: "cases" });
  const body = ({ c, r }) => [
    h("div", { class: "grow" },
      h("strong", {}, c.name || "(대상명 없음)"),
      h("small", {}, [c.fireDate, c.address].filter(Boolean).join(" · ") || "날짜·주소 미입력")),
    h("div", { class: "amt" }, `${fmt(r.total)}천원`, r.incomplete ? h("small", { class: "warn" }, `미완성 ${r.incomplete}`) : null)];
  const searchable = rows.length > SEARCH_FROM;
  if (!searchable) listState.q = "";
  const search = searchable ? h("input", { type: "search", class: "search", placeholder: "대상명·주소·날짜로 찾기", "aria-label": "사건 찾기", value: listState.q,
    oninput: (e) => { listState.q = e.target.value; listState.shown = LIST_PAGE; draw(); } }) : null;
  const head = h("div", { class: "cases-head" });
  const listBox = h("div", { class: "cases" });
  box.append(...[head, search, listBox].filter(Boolean));
  const draw = () => {
    const words = listState.q.toLowerCase().split(/\s+/).filter(Boolean);
    const hits = rows.filter(({ c }) => { const t = [c.name, c.address, c.fireDate].join(" ").toLowerCase(); return words.every((w) => t.includes(w)); });
    const rest = hits.length - listState.shown;
    const del = h("button", { type: "button", class: "btn danger big", onclick: () => removeCases(rows.filter((x) => picked.has(x.c.id))) });
    const count = () => { del.disabled = !picked.size; del.textContent = picked.size ? `선택한 ${picked.size}건 삭제` : "삭제할 사건을 고르세요"; };
    count();
    head.replaceChildren(h("span", {}, words.length ? `찾은 사건 ${hits.length}건 / 전체 ${rows.length}건` : `사건 ${rows.length}건`),
      h("button", { type: "button", class: "linkbtn", onclick: () => { editing = !editing; picked.clear(); draw(); } }, editing ? "완료" : "편집"));
    listBox.replaceChildren(
      ...(hits.length ? [] : [h("p", { class: "empty" }, "찾는 사건이 없습니다.")]),
      h("ul", { class: "list" }, hits.slice(0, listState.shown).map((x) => h("li", {}, !editing
        ? h("a", { href: `#/case/${x.c.id}`, class: "row" }, body(x))
        : h("button", { type: "button", class: "row", role: "checkbox", "aria-checked": String(picked.has(x.c.id)), onclick: (e) => {
            const on = !picked.has(x.c.id);
            if (on) picked.add(x.c.id); else picked.delete(x.c.id);
            e.currentTarget.setAttribute("aria-checked", String(on)); count();
          } }, h("span", { class: "tick", "aria-hidden": "true" }), body(x))))),
      ...(rest > 0 ? [h("button", { type: "button", class: "btn", onclick: () => { listState.shown += LIST_PAGE; draw(); } }, `더 보기 (남은 ${rest}건)`)] : []),
      ...(editing ? [h("div", { class: "cases-del" }, del)] : []));
  };
  draw();
  return box;
}

// 이름·금액을 보여 주고 확인받은 뒤 지운다(현장사진 포함)
async function removeCases(list) {
  if (!list.length) return;
  const names = list.slice(0, 5).map(({ c, r }) => `· ${c.name || "(대상명 없음)"} (${fmt(r.total)}천원)`);
  if (list.length > 5) names.push(`· 외 ${list.length - 5}건`);
  if (!confirm(`사건 ${list.length}건을 삭제할까요?\n\n${names.join("\n")}\n\n현장사진도 함께 지워지며 되돌릴 수 없습니다.`)) return;
  for (const { c } of list) await store.deleteCase(c.id);
  await route();
  toast(`사건 ${list.length}건을 삭제했습니다.`);
}

async function newCase() {
  listState.q = "";
  const c = { id: store.newId(), name: "", fireDate: today(), address: "", memo: "", items: [], cats: [], createdAt: new Date().toISOString() };
  await store.putCase(c);
  go(stepHash(c, "info"));
}

// ── 사건: 단계별 화면 ─────────────────────────────────
// 기본정보 → 피해대상 고르기 → 고른 대상 하나씩(건물 → 집기비품 …) → 결과.
// 아래 [이전]·[다음]으로 넘기고, 위쪽 단계 표시를 눌러 바로 갈 수도 있다.
const CAT_HELP = {
  building: "불에 타거나 그을린 건물 부분 (벽·바닥·천장·지붕 등)",
  facility: "건물에 딸린 전기·소방·냉난방·급배수·승강기 설비",
  structure: "담장·굴뚝·옹벽·포장 등 건물 밖 구조물",
  businessFacility: "가게·사무실 내부 인테리어 등 영업용 시설 (일반주택 제외)",
  machinery: "공장 기계·생산설비",
  tools: "작업용 공구·측정기구",
  furniture: "사무실·가게의 책상·의자·가전 등 집기",
  householdGoods: "가정집의 가구·가전·옷 등 살림살이",
  vehicle: "자동차·오토바이",
  otherTransport: "선박 등 자동차가 아닌 운반구",
  inventory: "판매용 상품·원재료 등 재고",
  artwork: "그림·조각 등 예술품",
  valuables: "귀금속·보석 등 귀중품",
  animalPlant: "가축·반려동물·화초 등",
  forest: "산불 등으로 탄 나무",
  other: "위 분류에 없는 물건",
};

const caseCats = (c) => CATEGORIES.filter((cat) => (c.cats ?? []).includes(cat.id) || c.items.some((i) => i.category === cat.id));
const stepHash = (c, key) => `#/case/${c.id}/s/${key}`;
const itemHash = (c, it, page) => `#/case/${c.id}/item/${it.id}${page ? "/" + page : ""}`;
const itemName = (it) => it.label || it.use || it.industry || it.kind || methodOf(it)?.name;

function caseSteps(c) {
  return [
    { key: "info", icon: "📝", label: "기본정보" },
    { key: "pick", icon: "✅", label: "피해대상" },
    ...caseCats(c).map((cat) => ({ key: cat.id, icon: cat.icon, label: cat.name, ok: c.items.some((i) => i.category === cat.id) })),
    { key: "done", icon: "🧾", label: "결과" },
  ];
}

function stepHead(no, total, title, question) {
  return h("div", { class: "stephead" }, h("small", {}, `${no} / ${total}`), h("h2", {}, title), question ? h("p", {}, question) : null);
}

// 아래 고정: 예상 금액 + 큰 버튼 하나(뒤로 가기는 위쪽 ‹)
function stepNav({ next, nextLabel = "다음", info }) {
  const act = (x) => (typeof x === "string" ? () => go(x) : x);
  return h("footer", { class: "stepnav" }, info ?? null,
    h("button", { class: "btn primary cta", onclick: act(next) }, nextLabel));
}

function viewCaseStep(c, key) {
  if (CAT[key] && !caseCats(c).some((x) => x.id === key)) { c.cats = [...(c.cats ?? []), key]; store.putCase(c); }
  const steps = caseSteps(c);
  const i = steps.findIndex((s) => s.key === key);
  if (i < 0) return location.replace(stepHash(c, "info"));
  const nxt = steps[i + 1];
  const r = caseResult(c);
  const info = h("div", { class: "navinfo" }, h("span", {}, "총 피해액"), h("strong", {}, `${fmt(r.total)}천원`),
    r.incomplete ? h("small", { class: "warn" }, `입력 중 ${r.incomplete}건 제외`) : null);
  const cat = CAT[key];
  const head = key === "info" ? stepHead(i + 1, steps.length, "언제, 어디서 난 화재인가요?", "주소를 조회하면 건축물대장 정보를 불러옵니다.")
    : key === "pick" ? stepHead(i + 1, steps.length, "무엇이 탔나요?", "해당하는 것을 모두 고르세요. 고른 것을 하나씩 차례로 묻습니다.")
    : key === "done" ? stepHead(i + 1, steps.length, "산정 결과입니다", "합계를 확인하고 조사서를 출력하세요.")
    : stepHead(i + 1, steps.length, h("span", {}, `${cat.icon} ${cat.name} `, h("span", { class: `tag ${cat.group === "부동산" ? "re" : "mv"}` }, cat.group)), CAT_HELP[cat.id]);
  const body = key === "info" ? infoStep(c) : key === "pick" ? pickStep(c) : key === "done" ? doneStep(c, r) : catStep(c, cat);
  mount(
    h("div", { class: "stickyhead" },
      qbar(c.name || "새 사건", i > 0 ? stepHash(c, steps[i - 1].key) : "#/", h("a", { class: "x", href: "#/", "aria-label": "목록으로" }, "✕")),
      progress(i + 1, steps.length)),
    h("main", { class: "page with-nav" }, head, body, disclaimer()),
    stepNav({
      next: nxt ? stepHash(c, nxt.key) : `#/case/${c.id}/report`,
      nextLabel: nxt ? `다음: ${nxt.label}` : "📄 조사서 보기",
      info,
    }));
}

function infoStep(c) {
  const save = () => store.putCase(c);
  return [
    h("section", { class: "card" },
      field("대상명", h("input", { value: c.name, placeholder: "예: ○○아파트 101동 1203호", oninput: (e) => { c.name = e.target.value; save(); } })),
      field("화재일", h("input", { type: "date", value: c.fireDate, onchange: (e) => { c.fireDate = e.target.value; save(); } })),
      field("주소", h("div", { class: "inrow" }, h("input", { class: "text", value: c.address, placeholder: "도로명주소", oninput: (e) => { c.address = e.target.value; save(); } }),
        h("button", { type: "button", class: "btn", onclick: () => addressSheet(c) }, "🔍 조회"))),
      field("조사자", h("input", { value: c.investigator ?? "", placeholder: "소속·계급·성명 (조사서에 표시)", oninput: (e) => { c.investigator = e.target.value; save(); } })),
      field("메모", h("textarea", { rows: 2, value: c.memo, placeholder: "선택", oninput: (e) => { c.memo = e.target.value; save(); } }))),
    siteCard(c),
  ];
}

function pickStep(c) {
  const sel = new Set(caseCats(c).map((x) => x.id));
  const tile = (cat) => {
    const n = c.items.filter((i) => i.category === cat.id).length;
    return h("button", { class: `cat${sel.has(cat.id) ? " on" : ""}`, "aria-pressed": String(sel.has(cat.id)), onclick: async () => {
      if (n) return toast(`${cat.name}에 입력한 항목이 ${n}건 있어 뺄 수 없습니다`);
      c.cats = sel.has(cat.id) ? (c.cats ?? []).filter((x) => x !== cat.id) : [...(c.cats ?? []), cat.id];
      await store.putCase(c);
      const y = window.scrollY; viewCaseStep(c, "pick"); window.scrollTo(0, y);
    } }, h("span", { class: "ico" }, cat.icon), cat.name, n ? h("small", {}, `${n}건 입력`) : null);
  };
  return [
    ...[["부동산", "부동산 — 건물·설비"], ["동산", "동산 — 물건"]].map(([g, title]) =>
      h("section", { class: "group" }, h("h3", { class: "glabel" }, title), h("div", { class: "catgrid" }, CATEGORIES.filter((x) => x.group === g).map(tile)))),
    sel.size ? null : h("p", { class: "hint center" }, "하나 이상 고르세요. 나중에 이 단계로 돌아와 더 고를 수 있습니다."),
  ];
}

function itemRow(c, it) {
  const t = tryCalc(it);
  return h("li", {}, h("a", { href: itemHash(c, it, "check"), class: "row" },
    h("div", { class: "grow" }, h("strong", {}, itemName(it), it.photoIds?.length ? h("span", { class: "pcount" }, `📷 ${it.photoIds.length}`) : null), h("small", {}, t.ok ? t.res.formula : t.error)),
    h("div", { class: "amt" }, t.ok ? fmt(t.res.amount) : h("span", { class: "badge" }, "입력 필요"),
      t.needsFix ? h("small", { class: "warn" }, "확인") : null)));
}

// 같은 대상에 항목 하나 더(집기비품·가재도구처럼 물건이 여럿일 때). 산정방식은 이어 받는다.
async function addItem(c, catId, method) {
  const cat = CAT[catId];
  const it = { id: store.newId(), category: catId, method: method ?? cat.def, label: "" };
  applyDefaults(it);
  c.items.push(it);
  await store.putCase(c);
  go(itemHash(c, it, "what"));
}

function catStep(c, cat) {
  const items = c.items.filter((i) => i.category === cat.id);
  const sub = items.reduce((s, it) => { const t = tryCalc(it); return s + (t.ok ? t.res.amount : 0); }, 0);
  return [
    items.length ? h("section", { class: "card catsum" },
      h("div", { class: "catsum-head" }, h("span", {}, `${cat.name} ${items.length}건`), h("strong", {}, `${fmt(sub)}천원`)),
      h("ul", { class: "list" }, items.map((it) => itemRow(c, it))))
      : h("div", { class: "empty-cat" }, h("span", { class: "ico" }, cat.icon), h("p", {}, `아직 입력한 ${cat.name} 피해가 없습니다.`)),
    h("button", { class: `btn big${items.length ? " add" : " primary"}`, onclick: () => addItem(c, cat.id, items.at(-1)?.method) }, items.length ? `＋ ${cat.name} 하나 더 추가` : `＋ ${cat.name} 추가`),
    items.length ? h("p", { class: "hint center" }, "물건이 여러 개면 하나씩 추가하세요. 같은 물건이 여럿이면 '수량'에 넣거나 확인 화면의 '복제'를 쓰세요.")
      : h("p", { class: "hint center" }, "피해가 없으면 아래 [다음]을 누르세요."),
  ];
}

function doneStep(c, r) {
  const excluded = new Set(D.rules.debrisRemoval.excludedCategories);
  const exAmt = Object.entries(r.byCategory).filter(([k]) => excluded.has(k)).reduce((s, [, v]) => s + v, 0);
  const row = (a, b, cls) => h("tr", { class: cls }, h("th", {}, a), h("td", {}, b));
  const groups = CATEGORIES.map((cat) => {
    const items = c.items.filter((i) => i.category === cat.id);
    if (!items.length) return null;
    return h("section", { class: "group" },
      h("h2", {}, h("a", { href: stepHash(c, cat.id) }, `${cat.icon} ${cat.name}`), h("span", { class: `tag ${cat.group === "부동산" ? "re" : "mv"}` }, cat.group)),
      h("ul", { class: "list" }, items.map((it) => itemRow(c, it))));
  });
  return [
    h("section", { class: "card total" }, h("small", {}, "총 피해액"), h("div", { class: "big-amt" }, fmt(r.total), h("span", {}, "천원")),
      h("small", {}, `부동산 ${fmt(r.realEstate)} + 동산 ${fmt(r.movable)}`)),
    r.incomplete ? h("p", { class: "warn" }, `⚠ 입력이 끝나지 않은 항목 ${r.incomplete}건은 합계에서 빠졌습니다.`) : null,
    c.items.length ? h("table", { class: "sum" },
      h("tbody", {},
        CATEGORIES.filter((cat) => r.byCategory[cat.id] != null).map((cat) => row(`${cat.name}${cat.group === "부동산" ? " (부동산)" : ""}`, fmt(r.byCategory[cat.id]))),
        row("피해액 합계", fmt(r.subtotal), "strong"),
        row("잔존물제거비 (×10%)", fmt(r.debris)),
        exAmt ? row("└ 제외 대상(예술품·귀중품)", fmt(exAmt), "muted") : null,
        row("부동산 (소계×1.1)", `${fmt(r.realEstateSubtotal)} → ${fmt(r.realEstate)}`),
        row("동산 (소계×1.1)", `${fmt(r.movableSubtotal)} → ${fmt(r.movable)}`),
        row("총 피해액", fmt(r.total), "strong")))
      : h("p", { class: "empty" }, "입력한 피해가 없습니다. [피해대상] 단계에서 고르세요."),
    r.warnings.length ? h("section", { class: "card" }, h("h2", {}, "확인 사항"), r.warnings.map((w) => h("p", { class: "warn" }, "⚠ ", w))) : null,
    groups,
    photoTotal(c) ? h("a", { class: "btn", href: `#/case/${c.id}/photos` }, `📷 현장사진 모아보기 (${photoTotal(c)}장)`) : null,
    c.items.length ? h("a", { class: "btn primary big", href: `#/case/${c.id}/report` }, "📄 화재피해 조사서 (인쇄·PDF)") : null,
    c.items.length ? h("a", { class: "btn", href: `#/case/${c.id}/trial` }, c.trial ? "🧪 국가화재정보시스템과 비교 (시범 운영 기록 있음)" : "🧪 국가화재정보시스템과 비교 (시범 운영)") : null,
    h("div", { class: "actions two" },
      h("button", { class: "btn", onclick: () => exportCases([c], `화재피해액-${c.name || "사건"}-${c.fireDate || today()}.json`) }, "이 사건 백업"),
      h("button", { class: "btn danger", onclick: async () => { if (confirm("이 사건을 삭제할까요? 되돌릴 수 없습니다.")) { await store.deleteCase(c.id); go("#/"); } } }, "사건 삭제")),
  ];
}

function field(label, control, extra) {
  return h("div", { class: "field" }, h("span", { class: "lbl" }, label), control, extra);
}

function applyDefaults(it) {
  const m = methodOf(it);
  for (const f of m.fields) if (f.def != null && it[f.k] == null) it[f.k] = f.def;
  const lf = m.fields.find((f) => f.type === "loss");
  if (it.lossTable && (!lf || lf.table !== it.lossTable)) { delete it.lossOption; delete it.lossRate; delete it.lossReason; }
  if (lf) it.lossTable = lf.table;
}

// ── 항목 입력: 한 질문씩 (보험 가입 화면처럼) ─────────
// 무엇 → 산정방식 → 칸 하나씩 → 확인. 고르는 질문은 누르면 바로 다음 질문으로 넘어간다.
// 표에서 고르면 채워지는 글자 칸(용도·구조·설비종류·업종)은 따로 묻지 않고 표 질문의 '직접 입력'에 둔다.
const AUTO_TEXT = new Set(["use", "struct", "kind", "industry"]);
const PICK_Q = {
  building: "어떤 건물인가요?", caseBuilding: "건물 신축단가를 가져올까요?", facilityUnit: "어떤 설비인가요?", structureUnit: "어떤 구축물인가요?",
  business: "어떤 업종인가요?", furnitureUnit: "어떤 업종의 집기인가요?", "price:machinery": "어떤 기계인가요?", "price:tools": "어떤 공구·기구인가요?",
  "price:goods": "어떤 물건인가요?", turnover: "재고자산회전율은 얼마인가요?", priceIndex: "물가상승률은 얼마인가요?",
};
const KEY_Q = {
  area: "탄 면적은 얼마인가요?", areaM2: "집 면적은 얼마인가요?", elapsed: "몇 년 썼나요?", life: "내용연수는 몇 년인가요?", remainingLife: "철거까지 몇 년 남았나요?",
  qty: "몇 개인가요?", persons: "몇 명이 살았나요?", houseType: "어떤 집인가요?", state: "살림살이는 어느 정도인가요?", ratio: "어떤 설비가 있나요?",
  priceManwon: "㎡당 주택가격은 얼마인가요?", spec: "규격·형식을 적어 주세요", year: "생산연도는 언제인가요?", quotes: "수리비 견적은 얼마인가요?",
  replacementCost: "새로 사거나 설치하면 얼마인가요?", units: "피해 단위는 얼마인가요?", damagedUnits: "피해 단위는 얼마인가요?", totalUnits: "전체 단위는 얼마인가요?",
};
const SEG_DESC = { state: { 상: "수량이 많고 고가품 위주", 중: "보통", 하: "수량이 적고 저가품 위주" } };
// 받침이 있으면 a, 없으면 b
const josa = (w, a, b) => { const ch = w.replace(/[^가-힣]+$/, "").slice(-1); return ch && (ch.charCodeAt(0) - 0xac00) % 28 ? a : b; };
function questionOf(f) {
  if (f.type === "loss") return "얼마나 탔나요?";
  if (f.picker && pickerMainKey(f.picker) === f.k && PICK_Q[f.picker]) return PICK_Q[f.picker];
  if (KEY_Q[f.k]) return KEY_Q[f.k];
  const w = f.label.replace(/\(.*\)$/, "");
  if (/천원|만원/.test(f.unit ?? "")) return `${w}${josa(w, "은", "는")} 얼마인가요?`;
  if (f.unit) return `${w}${josa(w, "은", "는")} 몇 ${f.unit}인가요?`;
  return `${w}${josa(w, "을", "를")} 입력하세요`;
}

function itemQuestions(it) {
  const cat = CAT[it.category], m = methodOf(it);
  return [
    { key: "what", label: "무엇", title: `어떤 ${cat.name} 피해인가요?`, hint: CAT_HELP[cat.id] },
    ...(cat.methods.length > 1 ? [{ key: "method", label: "산정방식", title: "어떻게 계산할까요?", hint: "잘 모르겠으면 '추천'을 고르세요." }] : []),
    ...m.fields.filter((f) => !AUTO_TEXT.has(f.k)).map((f) => ({ key: f.k, label: f.label, title: questionOf(f), hint: f.type === "loss" ? null : f.hint, field: f })),
    { key: "check", label: "확인", title: "입력한 내용을 확인하세요" },
  ];
}

// 확인 화면에 보일 값
function shownValue(it, f) {
  const v = it[f.k];
  if (f.type === "loss" || f.type === "pct") return it.lossRate != null ? `${it.lossRate}%` : null;
  if (f.type === "quotes") { const q = (it.quotes ?? []).filter((x) => x != null); return q.length ? `견적 ${q.length}건 평균 ${fmt(q.reduce((s, x) => s + x, 0) / q.length)}천원` : null; }
  if (v == null || v === "") return null;
  if (f.source === "facilityRatio") return `${Math.round(v * 100)}%`;
  if (f.source === "houseType") return D.householdGoods.houseType.find((x) => x.id === v)?.name ?? v;
  return typeof v === "number" ? `${fmt(v)}${f.unit ? " " + f.unit : ""}` : String(v);
}

// 위쪽: ‹ 뒤로 · 제목 · 오른쪽 버튼, 그 아래 진행 막대
function qbar(title, backHash, right) {
  return h("header", { class: "topbar" },
    h("button", { class: "back", "aria-label": "이전", onclick: () => go(backHash) }, "‹"),
    h("h1", {}, title), right ?? h("span"));
}
const progress = (n, total) => h("div", { class: "progress", role: "progressbar", "aria-valuenow": n, "aria-valuemax": total },
  h("i", { style: `width:${Math.round((n / total) * 100)}%` }));
const markOn = (el) => el.parentElement.querySelectorAll(".opt").forEach((b) => b.classList.toggle("on", b === el));

function viewItemStep(c, itemId, qKey) {
  const it = c.items.find((i) => i.id === itemId);
  if (!it) return location.replace(stepHash(c, "done"));
  const cat = CAT[it.category];
  const save = () => store.putCase(c);
  const qs = itemQuestions(it);
  const i = Math.max(0, qs.findIndex((q) => q.key === (qKey ?? "what")));
  const q = qs[i];
  const back = stepHash(c, it.category);
  // 산정방식을 바꾸면 질문 목록이 달라지므로 넘어갈 때 다시 계산한다
  const nextHash = () => { const now = itemQuestions(it); const k = now.findIndex((x) => x.key === q.key); return k >= 0 && k < now.length - 1 ? itemHash(c, it, now[k + 1].key) : back; };
  const advance = () => setTimeout(() => go(nextHash()), 160);

  const info = h("div", { class: "navinfo" });
  const drawInfo = () => {
    const t = tryCalc(it);
    info.replaceChildren(...[h("span", {}, "예상 총 피해액"), h("strong", {}, `${fmt(caseResult(c).total)}천원`),
      h("small", { class: "itemamt" }, t.ok ? `이 항목 ${fmt(t.res.amount)}천원` : "이 항목 계산 전"),
      t.ok && t.warnings.length ? h("small", { class: "warn" }, `⚠ 확인 ${t.warnings.length}`) : null].filter(Boolean));
  };
  const onChange = () => { save(); drawInfo(); };
  const again = () => { const y = window.scrollY; viewItemStep(c, itemId, q.key); window.scrollTo(0, y); };

  const body = q.key === "what" ? whatQ(c, it, save)
    : q.key === "method" ? methodQ(it, save, advance)
    : q.key === "check" ? checkPage(c, it, qs)
    : fieldQ(c, it, q.field, onChange, again, advance);
  const last = i === qs.length - 1;
  mount(
    h("div", { class: "stickyhead" },
      qbar(`${cat.icon} ${it.label || cat.name}`, i > 0 ? itemHash(c, it, qs[i - 1].key) : back, h("a", { class: "mini", href: itemHash(c, it, "all") }, "한 화면")),
      progress(i + 1, qs.length)),
    h("main", { class: "page with-nav q" }, stepHead(i + 1, qs.length, q.title, q.hint), body, last ? disclaimer() : null),
    stepNav({ next: last ? back : () => go(nextHash()), nextLabel: last ? `저장 · ${cat.name} 목록으로` : "다음", info }));
  drawInfo();
}

function whatQ(c, it, save) {
  return [
    field("설명(품명·위치)", h("input", { class: "bigin", value: it.label, placeholder: "예: 2~3층 내부, 냉장고", oninput: (e) => { it.label = e.target.value; save(); } }),
      h("small", { class: "hint" }, "조사서에 적힐 이름입니다. 비워 두어도 됩니다.")),
    photoStrip(c, it, save),
  ];
}

function methodQ(it, save, advance) {
  const cat = CAT[it.category];
  return h("div", { class: "opts" }, cat.methods.map((m) => h("button", { type: "button", class: `opt${m.id === it.method ? " on" : ""}`, onclick: (e) => {
    if (m.id !== it.method) { it.method = m.id; applyDefaults(it); save(); }
    markOn(e.currentTarget); advance();
  } }, h("strong", {}, m.name, m.id === cat.def ? h("span", { class: "rec" }, "추천") : null), h("small", {}, m.desc))));
}

function fieldQ(c, it, f, onChange, again, advance) {
  if (f.type === "loss") return lossQ(it, f, onChange, again, advance);
  if (f.type === "select" || f.type === "seg") {
    const opts = f.type === "seg" ? f.options.map((o) => ({ v: o, t: o, d: SEG_DESC[f.k]?.[o] }))
      : f.source === "facilityRatio" ? D.facilityRatio.levels.map((l) => ({ v: l.ratio, t: `${Math.round(l.ratio * 100)}%`, d: l.desc }))
      : D.householdGoods.houseType.map((x) => ({ v: x.id, t: x.name }));
    return [
      h("div", { class: "opts" }, opts.map((o) => h("button", { type: "button", class: `opt${it[f.k] === o.v ? " on" : ""}`, onclick: (e) => {
        it[f.k] = o.v; onChange(); markOn(e.currentTarget); advance();
      } }, h("strong", {}, o.t), o.d ? h("small", {}, o.d) : null))),
      f.source === "facilityRatio" ? h("small", { class: "hint" }, "기본 전기설비(전등·전열)만 있으면 산정하지 않습니다.") : null,
    ];
  }
  if (f.picker && pickerMainKey(f.picker) === f.k) return pickerQ(c, it, f, onChange, again, advance);
  const box = h("div", { class: "fields" });
  const rerender = () => box.replaceChildren(...renderFields(c, it, onChange, rerender, new Set([f.k])).filter(Boolean));
  rerender();
  return box;
}

// 표에서 고르는 질문: 표를 화면 안에 펼쳐 분류 → 행 순서로 고른다. 고르면 다음 질문으로.
function pickerQ(c, it, f, onChange, again, advance) {
  const choose = (p) => { Object.assign(it, p); onChange(); advance(); };
  const has = it[f.k] != null;
  const chooser = h("div", { class: "inpick" });
  const autoKeys = methodOf(it).fields.filter((x) => AUTO_TEXT.has(x.k)).map((x) => x.k);
  const manual = h("div", { class: "fields" });
  const drawManual = () => manual.replaceChildren(...renderFields(c, it, onChange, drawManual, new Set([f.k, ...autoKeys]), { noPicker: true }).filter(Boolean));
  drawManual();
  const tb = tableOfPicker(f.picker);
  const showChooser = () => { chooser.hidden = false; openPicker(f.picker, c, it, choose, { into: chooser }); };
  const picked = has ? h("section", { class: "card picked" },
    h("small", {}, "지금 값"), h("strong", {}, `${fmt(it[f.k])} ${f.unit ?? ""}`.trim()),
    it.source ? h("small", { class: "src" }, `📖 ${it.source}`) : null,
    h("button", { type: "button", class: "btn", onclick: (e) => { e.currentTarget.remove(); showChooser(); } }, "다시 고르기")) : null;
  if (has) chooser.hidden = true; else showChooser();
  return [
    picked, chooser,
    tb ? h("button", { type: "button", class: "btn", onclick: () => shopSheet(c, it, tb, (p) => { Object.assign(it, p); onChange(); again(); }) }, "🛒 표에 없어요 · 쇼핑 검색") : null,
    h("details", { class: "manual", open: has && !it.source ? true : null }, h("summary", {}, "✏️ 직접 입력"), manual),
  ];
}

function lossQ(it, f, onChange, again, advance) {
  const t = D.lossRate[f.table];
  const sel = t.options.find((o) => o.id === it.lossOption);
  return [
    h("p", { class: "hint" }, `${t.table} — 피해 상황에 가장 가까운 것을 고르세요.`),
    h("div", { class: "opts" }, t.options.map((o) => h("button", { type: "button", class: `opt lossopt${o.id === it.lossOption ? " on" : ""}`, onclick: (e) => {
      it.lossOption = o.id; it.lossRate = o.value; delete it.lossReason; // 누르면 그 상황의 기본 손해율로(조정은 이 화면 아래에서)
      onChange(); markOn(e.currentTarget); advance();
    } }, h("span", { class: "pct" }, o.min === o.max ? `${o.value}%` : `${o.value}%`, o.min === o.max ? null : h("small", {}, `${o.min}~${o.max}`)), h("span", {}, o.desc), o.note ? h("small", {}, o.note) : null))),
    sel && sel.min !== sel.max ? h("section", { class: "card adjust1" },
      h("small", { class: "hint" }, `고른 손해율은 ${sel.min}~${sel.max}% 사이에서 조정할 수 있습니다. 기본값과 다르면 사유를 적으세요.`),
      field("조정 손해율", h("div", { class: "inrow" }, h("input", { type: "number", min: sel.min, max: sel.max, step: 1, value: it.lossRate,
        oninput: (e) => { it.lossRate = numOf(e.target.value); onChange(); } }), h("span", { class: "unit" }, "%"))),
      field("조정 사유", h("input", { value: it.lossReason ?? "", placeholder: "기본값과 다르면 필수", oninput: (e) => { it.lossReason = e.target.value; onChange(); } }))) : null,
  ];
}

function checkPage(c, it, qs) {
  const t = tryCalc(it);
  const m = methodOf(it);
  // 채울 질문: 오류가 난 칸 → 그 질문, 표에서 채우는 글자 칸이면 표 질문
  const errField = t.ok ? null : m.fields.find((f) => t.error.includes(f.label));
  const fixKey = t.ok ? null : /^손해율/.test(t.error) ? "lossRate"
    : errField ? (AUTO_TEXT.has(errField.k) ? m.fields.find((f) => f.picker)?.k : errField.k)
    : qs.find((q) => q.field && q.field.type !== "text" && shownValue(it, q.field) == null)?.key;
  const fix = fixKey ? qs.find((q) => q.key === fixKey) : null;
  const row = (key, label, value, miss) => h("li", {}, h("a", { class: "row sumrow", href: itemHash(c, it, key) },
    h("div", { class: "grow" }, h("small", {}, label), h("strong", { class: miss ? "miss" : null }, value)), h("span", { class: "edit" }, "수정")));
  const summary = h("ul", { class: "list" },
    row("what", "무엇", it.label || "(설명 없음)"),
    qs.some((q) => q.key === "method") ? row("method", "산정방식", m.name) : null,
    qs.filter((q) => q.field).map((q) => {
      const v = shownValue(it, q.field);
      const src = q.field.picker && pickerMainKey(q.field.picker) === q.field.k ? [it.use, it.struct, it.kind, it.industry].filter(Boolean).join(" · ") : "";
      return row(q.key, q.field.label, v == null ? (q.field.type === "text" ? "(비움)" : "미입력") : src ? `${v} (${src})` : v, v == null && q.field.type !== "text");
    }));
  return [
    t.ok
      ? h("section", { class: "card rescard" }, h("small", {}, "이 항목 피해액"), h("div", { class: "big-amt" }, fmt(t.res.amount), h("span", {}, "천원")),
          h("p", { class: "formula" }, t.res.formula), t.warnings.map((w) => h("p", { class: "warn" }, "⚠ ", w)))
      : h("section", { class: "card rescard bad" }, h("p", { class: "need" }, t.error),
          fix ? h("a", { class: "btn primary", href: itemHash(c, it, fix.key) }, `'${fix.label}' 채우러 가기 ›`) : null),
    summary,
    photoStrip(c, it, () => store.putCase(c)),
    field("산출과정 메모", h("textarea", { rows: 3, value: it.note ?? "", placeholder: "예: 14층 건물로 주요재료·상태가 '중' 이하이므로 3급 적용", oninput: (e) => { it.note = e.target.value; store.putCase(c); } }),
      h("small", { class: "hint" }, "조사서의 산출과정에 그대로 들어갑니다. 단가·잔가율·손해율 근거는 자동으로 적힙니다.")),
    h("button", { class: "btn big add", onclick: () => addItem(c, it.category, it.method) }, `＋ ${CAT[it.category].name} 하나 더 추가`),
    h("div", { class: "actions two" },
      h("button", { class: "btn", onclick: async () => {
        const cp = structuredClone(it); cp.id = store.newId(); delete cp.photoIds;
        c.items.splice(c.items.indexOf(it) + 1, 0, cp); await store.putCase(c);
        toast("복제했습니다. 다른 점만 고치세요."); go(itemHash(c, cp, "what"));
      } }, "복제 (같은 것 하나 더)"),
      h("button", { class: "btn danger", onclick: async () => {
        if (!confirm("이 항목을 삭제할까요?")) return;
        c.items.splice(c.items.indexOf(it), 1); await store.putCase(c);
        await store.deletePhotos((ph) => ph.itemId === it.id, c.id); go(stepHash(c, it.category));
      } }, "삭제")),
  ];
}

// ── 항목 입력: 한 화면 보기(익숙한 사용자용) ──────────
function viewItemAll(c, itemId) {
  const it = c.items.find((i) => i.id === itemId);
  if (!it) return location.replace(stepHash(c, "done"));
  const cat = CAT[it.category];
  const save = () => store.putCase(c);
  const fieldsBox = h("div", { class: "fields" });
  const resultBox = h("section", { class: "result" });

  const refresh = () => {
    const t = tryCalc(it);
    resultBox.replaceChildren(
      t.ok
        ? h("div", {}, h("div", { class: "big-amt" }, `${fmt(t.res.amount)}`, h("span", {}, "천원")),
            h("p", { class: "formula" }, t.res.formula),
            t.warnings.map((w) => h("p", { class: "warn" }, "⚠ ", w)))
        : h("p", { class: "need" }, t.error));
  };
  const onChange = () => { save(); refresh(); };
  const rerender = () => { const y = window.scrollY; fieldsBox.replaceChildren(...renderFields(c, it, onChange, rerender).filter(Boolean)); refresh(); window.scrollTo(0, y); };

  const methods = h("div", { class: "chips" }, cat.methods.map((m) =>
    h("button", { class: `chip ${m.id === it.method ? "on" : ""}`, onclick: () => {
      it.method = m.id; applyDefaults(it); save();
      methods.querySelectorAll(".chip").forEach((b, i) => b.classList.toggle("on", cat.methods[i].id === m.id));
      desc.textContent = m.desc; rerender();
    } }, m.name)));
  const desc = h("p", { class: "desc" }, methodOf(it).desc);

  mount(
    topbar(`${cat.icon} ${cat.name}`, { hash: stepHash(c, it.category), label: cat.name }, h("a", { class: "mini", href: itemHash(c, it, "what") }, "단계별")),
    h("main", { class: "page with-result" },
      field("설명(품명·위치)", h("input", { value: it.label, placeholder: "예: 2~3층 내부, 냉장고", oninput: (e) => { it.label = e.target.value; save(); } })),
      photoStrip(c, it, save),
      h("div", { class: "lbl" }, "산정방식"), methods, desc,
      fieldsBox,
      field("산출과정 메모", h("textarea", { rows: 3, value: it.note ?? "", placeholder: "예: 14층 건물로 주요재료·상태가 '중' 이하이므로 3급 적용", oninput: (e) => { it.note = e.target.value; save(); } }),
        h("small", { class: "hint" }, "조사서의 산출과정에 그대로 들어갑니다. 단가·잔가율·손해율 근거는 자동으로 적힙니다.")),
      h("div", { class: "actions" },
        h("button", { class: "btn", onclick: async () => { const cp = structuredClone(it); cp.id = store.newId(); delete cp.photoIds; c.items.splice(c.items.indexOf(it) + 1, 0, cp); await save(); go(itemHash(c, cp, "all")); } }, "복제"),
        h("button", { class: "btn danger", onclick: async () => { if (confirm("이 항목을 삭제할까요?")) { c.items.splice(c.items.indexOf(it), 1); await save(); await store.deletePhotos((ph) => ph.itemId === it.id, c.id); go(stepHash(c, it.category)); } } }, "삭제"),
        h("button", { class: "btn primary", onclick: () => go(stepHash(c, it.category)) }, "완료")),
      disclaimer()),
    resultBox);
  rerender();
}

const numOf = (v, int) => { if (v === "" || v == null) return undefined; const n = int ? parseInt(v, 10) : parseFloat(String(v).replace(/,/g, "")); return Number.isNaN(n) ? undefined : n; };

function renderFields(c, it, onChange, rerender, only, { noPicker = false } = {}) {
  const m = methodOf(it);
  const patch = (p) => { Object.assign(it, p); onChange(); rerender(); };
  const override = it.residualRateOverride != null && (!only || only.has("elapsed")) ? h("div", { class: "card note" },
    h("strong", {}, `잔가율 ${it.residualRateOverride}% 직접 적용`), h("small", {}, it.overrideReason ?? ""),
    h("small", { class: "hint" }, "경과연수·내용연수 대신 이 잔가율로 계산합니다."),
    h("button", { type: "button", class: "btn small", onclick: () => patch({ residualRateOverride: undefined, overrideReason: undefined, compositeParts: undefined }) }, "해제")) : null;
  return [override, ...m.fields.filter((f) => !only || only.has(f.k)).map((f) => {
    if (f.type === "loss") return lossField(it, f, onChange, rerender);
    if (f.type === "text")
      return field(f.label, h("input", { value: it[f.k] ?? "", oninput: (e) => { it[f.k] = e.target.value || undefined; onChange(); } }),
        f.hint ? h("small", { class: "hint" }, f.hint) : null);
    if (f.type === "quotes") return quotesField(it, f, onChange, rerender);
    if (f.type === "select") {
      const opts = f.source === "facilityRatio"
        ? D.facilityRatio.levels.map((l) => ({ v: l.ratio, t: `${Math.round(l.ratio * 100)}% — ${l.desc}` }))
        : D.householdGoods.houseType.map((x) => ({ v: x.id, t: x.name }));
      const sel = h("select", { onchange: (e) => { const o = opts[e.target.selectedIndex - 1]; it[f.k] = o?.v; onChange(); } },
        h("option", { value: "" }, "선택하세요"), opts.map((o) => h("option", { selected: it[f.k] === o.v }, o.t)));
      return field(f.label, sel, f.source === "facilityRatio" ? h("small", { class: "hint" }, "기본 전기설비(전등·전열)만 있으면 산정하지 않음") : null);
    }
    if (f.type === "seg")
      return field(f.label, h("div", { class: "seg" }, f.options.map((o) =>
        h("button", { type: "button", class: it[f.k] === o ? "on" : "", onclick: () => patch({ [f.k]: o }) }, o))));
    // 숫자·문자 입력
    const isInt = f.type === "int";
    const input = h("input", {
      type: "text", inputMode: isInt ? "numeric" : "decimal", value: it[f.k] ?? "", placeholder: f.unit ?? "",
      oninput: (e) => { it[f.k] = numOf(e.target.value, isInt); if (f.k === "elapsed") delete it.elapsedNote; onChange(); },
    });
    const btns = h("div", { class: "fbtns" },
      f.picker && !noPicker ? h("button", { type: "button", class: "btn small", onclick: () => openPicker(f.picker, c, it, patch) }, "📖 표에서 고르기") : null,
      tableOfPicker(f.picker) && !noPicker ? h("button", { type: "button", class: "btn small", onclick: () => shopSheet(c, it, tableOfPicker(f.picker), patch) }, "🛒 표에 없음·쇼핑 검색") : null,
      f.helper === "elapsed" ? h("button", { type: "button", class: "btn small", onclick: () => elapsedHelper(c, it, patch) }, "날짜로 계산") : null,
      f.helper === "elapsed" && it.category === "building" && it.method === "standard"
        ? h("button", { type: "button", class: "btn small", onclick: () => compositeHelper(it, patch) }, "복합구조 잔가율") : null);
    return field(f.label, h("div", { class: "inrow" }, input, f.unit ? h("span", { class: "unit" }, f.unit) : null),
      [f.hint ? h("small", { class: "hint" }, f.hint) : null, it.source && f.picker && f.k === pickerMainKey(f.picker) ? h("small", { class: "src" }, `📖 ${it.source}`) : null, btns,
        isPriceField(it, f) ? priceSourceBox(it, onChange, rerender) : null]);
  })];
}
// 재구입비 칸(근거 종류·조회일을 적는 칸)
const isPriceField = (it, f) => /재구입/.test(f.label) && (f.k === "price" || (f.k === "replacementCost" && it.method === "repair"));

// 재구입비 근거 종류·조회일 — 조사서에 적힌다
function priceSourceBox(it, onChange, rerender) {
  return h("div", { class: "psrc" },
    h("small", { class: "hint" }, "재구입비 근거"),
    h("div", { class: "seg wrap" }, PRICE_SOURCES.map((t) => h("button", { type: "button", class: it.priceSourceType === t ? "on" : "",
      onclick: () => { it.priceSourceType = it.priceSourceType === t ? undefined : t; if (it.priceSourceType && !it.priceDate) it.priceDate = today(); onChange(); rerender(); } }, t))),
    it.priceSourceType ? h("label", { class: "inrow" }, h("small", { class: "hint" }, "조회일"),
      h("input", { type: "date", value: it.priceDate ?? "", onchange: (e) => { it.priceDate = e.target.value || undefined; onChange(); } })) : null);
}
const pickerMainKey = (p) => (p.startsWith("price:") ? "price" : p === "businessLife" ? "life" : p === "turnover" ? "turnover" : p === "priceIndex" ? "priceIndexPct" : "unitPrice");

function lossField(it, f, onChange, rerender) {
  const opts = D.lossRate[f.table].options;
  const sel = opts.find((o) => o.id === it.lossOption);
  return h("fieldset", { class: "loss" },
    h("legend", {}, `손해율 (${D.lossRate[f.table].table})`),
    opts.map((o) => h("button", { type: "button", class: `lossopt ${o.id === it.lossOption ? "on" : ""}`, onclick: () => {
      it.lossOption = o.id; it.lossRate = o.value; delete it.lossReason; onChange(); rerender();
    } }, h("span", { class: "pct" }, o.min === o.max ? `${o.value}%` : `${o.value}% (${o.min}~${o.max})`), h("span", {}, o.desc), o.note ? h("small", {}, o.note) : null)),
    sel && sel.min !== sel.max ? h("div", { class: "adjust" },
      field("조정 손해율", h("div", { class: "inrow" }, h("input", { type: "number", min: sel.min, max: sel.max, step: 1, value: it.lossRate,
        oninput: (e) => { it.lossRate = numOf(e.target.value); onChange(); } }), h("span", { class: "unit" }, "%"))),
      field("조정 사유", h("input", { value: it.lossReason ?? "", placeholder: "기본값과 다르면 필수", oninput: (e) => { it.lossReason = e.target.value; onChange(); } }))) : null);
}

function quotesField(it, f, onChange, rerender) {
  if (!Array.isArray(it.quotes)) it.quotes = it.repairCost != null ? [it.repairCost] : [];
  const list = it.quotes.length ? it.quotes : [undefined];
  const avg = it.quotes.filter((q) => q != null);
  return field(f.label, h("div", { class: "quotes" },
    list.map((q, i) => h("div", { class: "inrow" },
      h("input", { type: "text", inputMode: "decimal", value: q ?? "", placeholder: `견적 ${i + 1}`, oninput: (e) => {
        it.quotes[i] = numOf(e.target.value); onChange();
      } }), h("span", { class: "unit" }, "천원"))),
    h("button", { type: "button", class: "btn small", onclick: () => { it.quotes.push(undefined); rerender(); } }, "+ 견적 추가")),
    h("small", { class: "hint" }, avg.length ? `평균 ${fmt(avg.reduce((s, x) => s + x, 0) / avg.length)}천원 · ${f.hint}` : f.hint));
}

// ── 화재피해 조사서(재산) ──────────────────────────────
function viewReport(c) {
  const opts = { includeEmpty: false };
  const paper = h("article", { class: "paper" });
  let rep;
  const fit = () => {
    paper.style.zoom = "";
    const avail = document.documentElement.clientWidth - 16;
    if (paper.offsetWidth > avail) paper.style.zoom = String(avail / paper.offsetWidth);
  };
  const draw = () => {
    const entries = [];
    for (const it of c.items) { const t = tryCalc(it); if (t.ok) entries.push({ it: cleanItem(it), r: t.res }); }
    const sum = caseResult(c);
    rep = buildReport(c, entries, sum, D, { includeEmpty: opts.includeEmpty, incomplete: sum.incomplete });
    paper.replaceChildren(...renderReport(rep).flat(Infinity).filter(Boolean));
    fit();
  };
  mount(
    topbar("화재피해 조사서", { hash: stepHash(c, "done"), label: "결과" }),
    h("div", { class: "report-bar no-print" },
      h("button", { class: "btn primary", onclick: () => window.print() }, "인쇄 · PDF 저장"),
      h("button", { class: "btn", onclick: async () => toast((await copyText(summaryTSV(rep))) ? "요약표를 복사했습니다 (엑셀·한글 표에 붙여넣기)" : "복사하지 못했습니다") }, "요약표 복사"),
      h("label", { class: "check" }, h("input", { type: "checkbox", onchange: (e) => { opts.includeEmpty = e.target.checked; draw(); } }), " 빈 서식도 넣기"),
      h("small", { class: "hint" }, "휴대폰: 인쇄 → 프린터에서 'PDF로 저장'을 고르면 PDF 파일이 됩니다.")),
    paper);
  $app.classList.add("wide");
  draw();
  window.onresize = fit;
}

const LEFT_COLS = new Set(["품명", "구조", "설비종류", "업종", "규격·형식", "형식"]);
function renderReport(rep) {
  const cell = (tag, x) => (typeof x === "string" ? h(tag, {}, x) : h(tag, { colspan: x.cs, rowspan: x.rs }, x.t));
  const tableOf = (t) => h("table", { class: "rt" },
    h("thead", {}, t.head.map((row) => h("tr", {}, row.map((x) => cell("th", x))))),
    h("tbody", {},
      t.rows.length ? t.rows.map((r) => h("tr", {}, r.map((v, i) => h("td", { class: t.head.length === 1 && LEFT_COLS.has(t.head[0][i]) ? "left" : null }, v))))
        : h("tr", {}, Array.from({ length: t.cols }, () => h("td", {}, "\u00a0"))),
      h("tr", { class: "tot" }, h("td", { colspan: t.cols - 1 }, "합 계"), h("td", {}, t.rows.length ? fmt(t.total) : ""))));
  const today_ = today();
  return [
    h("h1", { class: "rtitle" }, rep.title),
    h("table", { class: "rinfo" }, h("tbody", {}, rep.info.map(([k, v]) => h("tr", {}, h("th", {}, k), h("td", {}, v))))),
    rep.memo ? h("p", { class: "rmemo" }, `개요: ${rep.memo}`) : null,
    rep.sections.map((s) => h("section", { class: "rsec" },
      h("h2", {}, `■ [${s.no}] ${s.title}`, s.formula ? h("small", {}, ` (${s.formula})`) : null),
      s.tables.map((t) => [t.subtitle ? h("h3", {}, t.subtitle, t.formula ? h("small", {}, ` (${t.formula})`) : null) : null, tableOf(t)]),
      h("div", { class: "rexp" }, h("strong", {}, "※ 산출과정"),
        s.explain.length ? s.explain.map((e) => h("div", { class: "ritem" }, h("p", {}, `▸ ${e.name}`), h("ul", {}, e.lines.map((l) => h("li", {}, l)))))
          : h("p", { class: "muted" }, "해당 없음")))),
    h("section", { class: "rsec" },
      h("h2", {}, "■ [9] 잔존물 제거비"),
      h("table", { class: "rt" }, h("tbody", {},
        h("tr", {}, h("th", { rowspan: 2 }, "잔존물 제거"), h("th", {}, "산정대상 피해액"), h("td", { class: "num" }, `${fmt(rep.debris.base)}천원`), h("td", { class: "left" }, rep.debris.process)),
        h("tr", {}, h("th", {}, "잔존물 제거비용 (산정대상 피해액×10%)"), h("td", { class: "num" }, `${fmt(rep.debris.amount)}천원`), h("td", { class: "left" }, `${fmt(rep.debris.base)} × 10% = ${fmt(rep.debris.amount)}천원`)))),
      rep.debris.excludedNote ? h("p", { class: "rexp" }, `※ ${rep.debris.excludedNote}`) : null),
    h("section", { class: "rsec" },
      h("h2", {}, "■ [10] 총 피해액 (피해액 + 잔존물 제거비)"),
      h("table", { class: "rt" }, h("tbody", {},
        h("tr", {}, h("th", { rowspan: 2 }, "구 분"), h("th", {}, "부동산"), h("td", { class: "num" }, `${fmt(rep.total.realEstate)}천원`), h("th", { rowspan: 2 }, "총 피해액"), h("td", { rowspan: 2, class: "num strong" }, `${fmt(rep.total.total)}천원`)),
        h("tr", {}, h("th", {}, "동 산"), h("td", { class: "num" }, `${fmt(rep.total.movable)}천원`)))),
      h("ul", { class: "rexp" }, rep.total.process.map((l) => h("li", {}, l)))),
    h("div", { class: "rfoot" },
      rep.notes.map((x) => h("p", {}, `※ ${x}`)),
      h("p", {}, "별첨 : 산정근거로 활용한 회계장부 등 관계서류"),
      h("p", { class: "sign" }, `작성일 ${today_}     작성자 ${rep.info.find(([k]) => k === "조사자")?.[1] ?? "____________"}  (서명)`),
      h("p", { class: "muted" }, "이 조사서는 화재피해액 산정 보조 프로그램으로 계산한 참고 자료입니다. 2026 화재피해액 산정매뉴얼 기준이며, 국가화재정보시스템 산정 결과와 대조하십시오.")),
    h("section", { class: "rsec page-break" },
      h("h2", {}, "■ 국가화재정보시스템 입력 참고용 요약표"),
      h("table", { class: "rt" },
        h("thead", {}, h("tr", {}, rep.summary.head.map((x) => h("th", {}, x)))),
        h("tbody", {},
          rep.summary.rows.map((r) => h("tr", {}, r.map((v, i) => h("td", { class: i === 4 || i === 2 ? "left" : null }, v)))),
          rep.summary.totals.map(([k, v]) => h("tr", { class: "tot" }, h("td", { colspan: 7 }, k), h("td", {}, fmt(v))))))),
  ];
}

function toast(msg) {
  const t = h("div", { class: "toast" }, msg);
  document.body.append(t);
  setTimeout(() => t.remove(), 2500);
}

async function copyText(s) {
  try { await navigator.clipboard.writeText(s); return true; } catch {
    const ta = h("textarea", { value: s, style: "position:fixed;opacity:0" });
    document.body.append(ta); ta.select();
    const ok = document.execCommand("copy"); ta.remove(); return ok;
  }
}

// ── 백업(사건 JSON 내보내기·가져오기) ─────────────────
async function exportCases(cases, name) {
  const data = { app: "fire-damage-calculator", format: 1, exportedAt: new Date().toISOString(), cases };
  return saveFile(new Blob([JSON.stringify(data, null, 1)], { type: "application/json" }), name, "application/json");
}
// 내보냈으면 true, 공유창에서 취소했으면 false
async function saveFile(blob, name, type) {
  const fileName = name.replace(/[\\/:*?"<>|]/g, "_");
  // 휴대폰은 공유창(카카오톡·메일·드라이브 저장)으로, PC는 다운로드로
  if (matchMedia("(pointer: coarse)").matches && navigator.canShare) {
    const file = new File([blob], fileName, { type });
    if (navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: fileName }); return true; } catch (e) { if (e.name === "AbortError") return false; }
    }
  }
  const a = h("a", { href: URL.createObjectURL(blob), download: fileName });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  toast(`${fileName} 저장`);
  return true;
}

function importBackup() {
  const inp = h("input", { type: "file", accept: ".json,application/json", hidden: true, onchange: async () => {
    const f = inp.files[0];
    inp.remove();
    if (!f) return;
    try {
      const data = JSON.parse(await f.text());
      const list = Array.isArray(data?.cases) ? data.cases : Array.isArray(data?.items) ? [data] : null;
      if (!list) throw new Error("화재피해액 백업 파일이 아닙니다");
      const existing = new Set((await store.allCases()).map((x) => x.id));
      let count = 0;
      for (const src of list) {
        if (!src || typeof src !== "object" || !Array.isArray(src.items)) continue;
        const cs = { ...src, items: src.items.filter((i) => i && typeof i === "object" && CAT[i.category] && methodOf(i)).map((i) => ({ ...i, id: i.id || store.newId() })) };
        // 같은 사건이 이미 있으면 덮어쓰지 않고 사본으로 넣는다
        if (!cs.id || existing.has(cs.id)) { if (existing.has(cs.id)) cs.name = `${cs.name || "사건"} (가져옴)`; cs.id = store.newId(); }
        await store.putCase(cs); count++;
      }
      toast(`사건 ${count}건을 가져왔습니다`);
      listState.q = "";
      if (/^#?\/?$/.test(location.hash)) await route(); else go("#/");
    } catch (e) { alert(`가져오기 실패: ${e.message}`); }
  } });
  document.body.append(inp);
  inp.click();
}

// ── 복합구조 잔가율(표3-2): 부분별 잔가율을 면적으로 가중평균 ──
function compositeHelper(it, patch) {
  const parts = it.compositeParts?.map((p) => ({ ...p })) ?? [
    { name: it.struct ?? "", area: undefined, elapsed: it.elapsed, life: it.life },
    { name: "", area: undefined, elapsed: undefined, life: undefined }];
  const listBox = h("div", { class: "parts" });
  const out = h("div");
  const calc = () => {
    try {
      const ps = parts.map((p, i) => {
        if (!(p.area > 0) || p.elapsed == null || !(p.life > 0)) throw new Error(`부분 ${i + 1}: 면적·경과연수·내용연수를 넣으세요`);
        return { ...p, rate: residualRate(FINAL_RESIDUAL.building, p.elapsed, p.life) };
      });
      const r = compositeResidualRate(ps.map((p) => ({ area: p.area, rate: p.rate })));
      out.replaceChildren(h("p", { class: "big-amt small" }, `${r.rate}%`),
        h("small", { class: "hint" }, `${r.rule} · ${ps.map((p) => `${p.name || "부분"} ${p.rate}%`).join(", ")}`));
      return { ps, r };
    } catch (e) { out.replaceChildren(h("p", { class: "warn" }, e.message)); return null; }
  };
  const numIn = (ph, p, k) => h("input", { type: "text", inputMode: "decimal", placeholder: ph, value: p[k] ?? "", oninput: (e) => { p[k] = numOf(e.target.value); calc(); } });
  const draw = () => listBox.replaceChildren(...parts.map((p, i) => h("div", { class: "card part" },
    h("div", { class: "inrow" },
      h("input", { value: p.name ?? "", placeholder: `부분 ${i + 1} (예: 철근콘크리트조)`, oninput: (e) => { p.name = e.target.value; calc(); } }),
      parts.length > 2 ? h("button", { type: "button", class: "btn small", onclick: () => { parts.splice(i, 1); draw(); calc(); } }, "빼기") : null),
    h("div", { class: "grid3 labels" }, h("small", {}, "면적(㎡)"), h("small", {}, "경과연수(년)"), h("small", {}, "내용연수(년)")),
    h("div", { class: "grid3" }, numIn("면적 ㎡", p, "area"), numIn("경과연수", p, "elapsed"), numIn("내용연수", p, "life")))));
  draw();
  const close = sheet("복합구조 잔가율 (표3-2)",
    h("p", { class: "hint" }, "구조·경과연수가 다른 부분의 잔가율을 면적 비율로 평균합니다. 다른 부분이 전체의 20% 이하이면 주된 부분의 잔가율을 씁니다."),
    listBox,
    h("button", { type: "button", class: "btn small", onclick: () => { parts.push({ name: "" }); draw(); calc(); } }, "+ 부분 추가"),
    out,
    h("button", { class: "btn primary big", onclick: () => {
      const res = calc();
      if (!res) return;
      close();
      patch({ residualRateOverride: res.r.rate, overrideReason: `복합구조 ${res.r.rule}(표3-2)`, compositeParts: res.ps });
    } }, "적용"));
  calc();
}

// ── 시트(아래에서 올라오는 창) ─────────────────────────
const sheet = (...a) => sheetWin(...a);
function sheetWin(title, ...content) {
  const close = () => wrap.remove();
  const wrap = h("div", { class: "sheet-wrap", onclick: (e) => { if (e.target === wrap) close(); } },
    h("div", { class: "sheet" },
      h("div", { class: "sheet-head" }, h("strong", {}, title), h("button", { class: "btn small", onclick: close }, "닫기")),
      h("div", { class: "sheet-body" }, content)));
  document.body.append(wrap);
  return close;
}

function searchList({ placeholder, items, text, render, limit = 80, chips, query = "", drill = false }) {
  const body = h("div");
  let q = [], chip = null;
  let picking = drill && !!chips && !query; // 분류부터 고르는 중
  const setQ = (v) => { q = v.split(/\s+/).map(norm).filter(Boolean); };
  const input = h("input", { type: "search", class: "search", placeholder, value: query, oninput: (e) => { setQ(e.target.value); draw(); } });
  setQ(query);
  const chipBox = chips && !drill ? h("div", { class: "chips wrap" }, ["전체", ...chips].map((cName) =>
    h("button", { class: `chip ${cName === "전체" ? "on" : ""}`, onclick: (e) => {
      chip = cName === "전체" ? null : cName;
      chipBox.querySelectorAll(".chip").forEach((b) => b.classList.toggle("on", b === e.target)); draw();
    } }, cName))) : null;
  function draw() {
    if (picking && !q.length) {
      body.replaceChildren(h("div", { class: "opts grid" }, chips.map((cName) => h("button", { type: "button", class: "opt", onclick: () => { chip = cName; picking = false; draw(); } },
        h("strong", {}, cName), h("small", {}, `${items.filter((x) => x.__chip === cName).length}개`)))));
      return;
    }
    const hits = items.filter((x) => (!chip || x.__chip === chip) && (!q.length || ((t) => q.every((w) => t.includes(w)))(norm(text(x)))));
    body.replaceChildren(
      drill && chips ? h("button", { type: "button", class: "btn small backcat", onclick: () => { chip = null; picking = true; input.value = ""; setQ(""); draw(); } }, `‹ 분류 다시 고르기${chip ? ` (지금: ${chip})` : ""}`) : null,
      h("small", { class: "hint" }, `${hits.length}건${hits.length > limit ? ` 중 ${limit}건 표시 — 검색어를 더 넣으세요` : ""}`),
      h("ul", { class: "list pick" }, hits.slice(0, limit).map(render)));
  }
  draw();
  if (!drill) setTimeout(() => input.focus(), 50);
  return h("div", {}, input, chipBox, body);
}

const pickRow = (main, sub, onclick, extra) => h("li", {}, h("button", { class: "row", onclick }, h("div", { class: "grow" }, h("strong", {}, main), sub ? h("small", {}, sub) : null), extra));

async function openPicker(id, c, it, patch, { query = "", into = null } = {}) {
  let close;
  const done = (p) => { close(); patch(p); };
  // into가 있으면 아래 창 대신 그 자리에 펼친다(한 질문씩 화면)
  const sheet = into ? (title, ...content) => { into.replaceChildren(h("p", { class: "lbl" }, title), ...content); return () => {}; } : sheetWin;
  const drill = !!into;
  const label = (t) => (it.label ? {} : { label: t });

  if (id === "building") {
    const rows = (await table("buildingUnitCost")).rows;
    rows.forEach((r) => (r.__chip = r.cat));
    close = sheet("건물신축단가 (별표4)", searchList({
      placeholder: "용도·구조 검색 (예: 아파트 고층, 판넬)", items: rows, chips: [...new Set(rows.map((r) => r.cat))], drill,
      text: (r) => `${r.cat} ${r.use} ${r.struct}`,
      render: (r) => pickRow(`${r.use} · ${r.struct}`, `${r.cat} · ${fmt(r.price)}천원/㎡ · 내용연수 ${r.life}년`,
        () => done({ unitPrice: r.price, life: r.life, use: r.use, struct: r.struct, source: `별표4 ${r.use} ${r.struct} ${fmt(r.price)}천원/㎡, 내용연수 ${r.life}년` })),
    }), h("p", { class: "hint" }, "아파트: 저층형 5층 이하, 고층형 6~14층, 초고층형 15층 이상. 없는 용도·구조는 유사한 것을 고릅니다."));
  } else if (id === "caseBuilding") {
    const bs = c.items.filter((i) => i.category === "building" && i.unitPrice != null);
    close = sheet("건물 단가 가져오기",
      bs.length ? h("ul", { class: "list pick" }, bs.map((b) => pickRow(b.label || "건물", `${fmt(b.unitPrice)}천원/㎡ · 내용연수 ${b.life ?? "-"}년`,
        () => done({ unitPrice: b.unitPrice, life: b.life, source: b.source ?? "같은 사건의 건물 단가" })))) :
        h("p", { class: "empty" }, "이 사건에 건물 항목이 없습니다."),
      h("button", { class: "btn", onclick: () => { close(); openPicker("building", c, it, patch, { into }); } }, "별표4에서 직접 고르기"));
  } else if (id === "facilityUnit") {
    const list = flattenFacility(await table("facilityUnitCost"));
    list.forEach((x) => (x.__chip = x.group));
    close = sheet("부대설비 단가 (별표5)", searchList({
      placeholder: "설비·용도 검색 (예: P형 아파트, 옥내소화전)", items: list, chips: [...new Set(list.map((x) => x.group))], drill,
      text: (x) => `${x.group} ${x.label}`,
      render: (x) => h("li", { class: "multi" }, h("div", {}, h("strong", {}, x.label), h("small", {}, `${x.group} · ${x.unit}`), x.caution ? h("small", { class: "warn" }, x.caution) : null),
        h("div", { class: "seg" }, x.choices.map((ch) => h("button", { onclick: () => done({ unitPrice: ch.value, kind: x.label, source: `별표5 ${x.label} ${ch.label} ${fmt(ch.value)}천원/${x.unit}` }) }, `${ch.label} ${fmt(ch.value)}`)))),
    }), h("p", { class: "hint" }, "단가는 천원 단위. 피해단위는 단가의 단위(㎡·개소·헤드·대 등)에 맞춰 넣습니다."));
  } else if (id === "structureUnit") {
    close = sheet("구축물 표준단가 (표3-3)", h("ul", { class: "list pick" }, D.structure.unitCost.items.map((x) =>
      pickRow(`${x.name} (${x.material})`, `${x.group} · ${fmt(x.price)}천원/${x.unit}`, () => done({ unitPrice: x.price, life: 50, kind: `${x.name}(${x.material})`, source: `표3-3 ${x.name}(${x.material}) ${fmt(x.price)}천원/${x.unit}, 내용연수 50년` })))));
  } else if (id === "business") {
    close = sheet("업종별 영업시설 재시설비 (표3-5)", h("ul", { class: "list pick" }, D.businessFacility.industries.map((x) =>
      h("li", { class: "multi" }, h("div", {}, h("strong", {}, x.name), x.note ? h("small", {}, x.note) : null),
        h("div", { class: "seg" }, ["상", "중", "하"].map((g) => h("button", { onclick: () => done({ unitPrice: x[g], industry: x.name, source: `표3-5 ${x.name} '${g}' ${fmt(x[g])}천원/㎡` }) }, `${g} ${fmt(x[g])}`)))))),
      h("p", { class: "hint" }, "표에 없는 업종은 유사 업종 적용 (PC방·오락실 → 비디오방, 패스트푸드 → 레스토랑)"));
  } else if (id === "businessLife") {
    const t = D.usefulLifeBusiness;
    close = sheet("업종별 내용연수 (별표6·7)",
      h("button", { class: "btn primary", onclick: () => done({ life: t.table7.life, lifeSource: "별표7 업소 일괄 6년" }) }, `별표7 업소(룸살롱·나이트클럽·단란주점 등) → ${t.table7.life}년`),
      searchList({ placeholder: "업종 검색", items: t.industries, text: (x) => `${x.group} ${x.name} ${x.detail}`,
        render: (x) => pickRow(`${x.name} — ${x.life}년`, x.detail || x.group, () => done({ life: x.life, lifeSource: `별표6 ${x.name}` })) }),
      h("p", { class: "warn" }, "별표6은 숙박·음식점업까지만 실려 있습니다. 없는 업종은 유사 업종을 고르고 설명에 적어 두세요."));
  } else if (id === "furnitureUnit") {
    close = sheet("집기비품 ㎡당 단가", h("ul", { class: "list pick" }, D.furnitureUnitCost.categories.map((x) =>
      h("li", { class: "multi" }, h("strong", {}, x.name), h("div", { class: "seg" }, ["상", "중", "하"].map((g) =>
        h("button", { onclick: () => done({ unitPrice: x[g], source: `집기 ㎡당 단가 ${x.name} ${g}` }) }, `${g} ${fmt(x[g])}`)))))),
      h("p", { class: "hint" }, "일괄평가: 잔가율 50% 자동 적용"));
  } else if (id.startsWith("price:")) {
    const tb = id.slice(6);
    const title = { machinery: "기계 시가조사표 (별표8)", tools: "공구·기구 시가조사표 (별표9)", goods: "집기비품·가재도구 시가조사표 (별표10)" }[tb];
    const rows = (await table(TABLE_FILE[tb])).rows;
    rows.forEach((r) => (r.__chip = r.cat ?? null));
    const chips = [...new Set(rows.map((r) => r.cat).filter(Boolean))];
    close = sheet(title, searchList({
      placeholder: "품명·규격 검색 (예: 냉장고 800, 에어컨 벽걸이)", items: rows, chips: chips.length ? chips : null, query, drill,
      text: (r) => `${r.cat ?? ""} ${r.item}`,
      render: (r) => pickRow(r.item, `${r.cat ? r.cat + " · " : ""}${fmt(r.price)}천원 · 내용연수 ${r.life}년`, () => done(priceRowPatch(it, r, tb))),
    }), h("p", { class: "hint" }, "표에 없는 품목은 '🛒 쇼핑 검색'으로 조사자 확인가를 넣거나, 직접 입력하고 근거를 '조사자 확인가'로 고릅니다."));
  } else if (id === "turnover") {
    const t = await table("inventoryTurnover");
    close = sheet("재고자산회전율 (별표11, 2016년)", searchList({ placeholder: "업종 검색", items: t.rows, text: (x) => `${x.code} ${x.industry} ${x.size}`,
      render: (x) => pickRow(`${x.industry} ${x.size}`.trim(), `${x.code} · ${x.turnover}회`, () => done({ turnover: x.turnover, source: `별표11 ${x.industry} ${x.size} ${x.turnover}회`.replace(/\s+/g, " ") })) }),
      h("p", { class: "warn" }, "2016년 자료이며 일부 업종만 있습니다. 최신 한국은행 기업경영분석 값이 있으면 직접 입력하세요."));
  } else if (id === "priceIndex") {
    const y = Math.floor(it.elapsed ?? 0);
    const by = D.structure.priceIndex.byYears;
    close = sheet("경과연수별 물가상승률 (표3-4)",
      y >= 1 && by[y] ? h("button", { class: "btn primary", onclick: () => done({ priceIndexPct: by[y] }) }, `경과연수 ${y}년 → ${by[y]}% 적용`) : h("p", { class: "warn" }, "경과연수(1~30년)를 먼저 넣으세요."),
      h("ul", { class: "list pick" }, Object.entries(by).map(([k, v]) => pickRow(`${k}년 — ${v}%`, null, () => done({ priceIndexPct: v })))));
  }
}

// 경과연수 계산(사용승인일·구입일 → 사고일), 개·보수 반영
function elapsedHelper(c, it, patch) {
  const st = { from: "", to: c.fireDate || today(), months: false, reno: false, renoDate: "", ratio: 0.4 };
  const out = h("p", { class: "big-amt small" });
  const calc = () => {
    try {
      if (!st.from) throw new Error("기준일을 넣으세요");
      let e = elapsedYears(st.from, st.to, { months: st.months });
      let note = `${st.from} ~ ${st.to}${st.months ? " (월 단위)" : ""}`;
      if (st.reno) {
        if (!st.renoDate) throw new Error("개·보수일을 넣으세요");
        const r = renovationElapsed(e, elapsedYears(st.renoDate, st.to, { months: st.months }), st.ratio);
        e = r.elapsed; note += `, ${r.rule}`;
      }
      const shown = Number.isInteger(e) ? e : Math.round(e * 100) / 100;
      out.textContent = `${shown}년`;
      return { elapsed: shown, note };
    } catch (err) { out.textContent = err.message; return null; }
  };
  const upd = (k) => (e) => { st[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; if (k === "ratio") st.ratio = Number(e.target.value); renoBox.hidden = !st.reno; calc(); };
  const renoBox = h("div", { hidden: true },
    field("개·보수일", h("input", { type: "date", onchange: upd("renoDate") })),
    field("개·보수 비율(재건축·설치비 대비)", h("select", { onchange: upd("ratio") },
      h("option", { value: 0.4 }, "50% 미만 → 최초 기준"), h("option", { value: 0.6 }, "50~80% → 평균"), h("option", { value: 0.9 }, "80% 이상 → 개·보수 기준"))));
  const close = sheet("경과연수 계산",
    field(it.category === "building" || it.category === "facility" ? "사용승인일(불분명하면 실제 사용일)" : "구입·제작·설치일", h("input", { type: "date", onchange: upd("from") })),
    field("사고일", h("input", { type: "date", value: st.to, onchange: upd("to") })),
    h("label", { class: "check" }, h("input", { type: "checkbox", onchange: upd("months") }), " 월 단위로 계산(년 단위가 불합리할 때)"),
    h("label", { class: "check" }, h("input", { type: "checkbox", onchange: upd("reno") }), " 개·보수가 있었음"),
    renoBox, out,
    h("button", { class: "btn primary big", onclick: () => { const r = calc(); if (r) { close(); patch({ elapsed: r.elapsed, elapsedNote: r.note }); } } }, "적용"));
  calc();
}

// ── 주소 연동(4단계) ───────────────────────────────────
const lotOf = (j) => ({ sigunguCd: j.sigunguCd, bjdongCd: j.bjdongCd, platGbCd: j.platGbCd, bun: j.bun, ji: j.ji });

function addressSheet(c) {
  const list = h("div");
  const run = async () => {
    const q = input.value.trim();
    if (q.length < 2) return;
    list.replaceChildren(h("p", { class: "hint" }, "검색 중…"));
    try {
      const d = await relay("/address", { q });
      list.replaceChildren(
        h("small", { class: "hint" }, `${d.total}건${d.total > d.items.length ? ` 중 ${d.items.length}건 — 더 자세히 넣으세요` : ""}`),
        d.mock ? h("p", { class: "warn" }, "모의 자료입니다(실제 주소가 아님).") : null,
        h("ul", { class: "list pick" }, d.items.map((a) => pickRow(a.roadAddr || a.jibunAddr, `${a.jibunAddr}${a.apt ? " · 공동주택" : ""}`, async () => {
          close();
          c.address = a.roadAddr || a.jibunAddr;
          c.site = { juso: a, fetchedAt: new Date().toISOString(), mock: !!d.mock };
          await store.putCase(c);
          try { await fetchBuilding(c); } catch (e) { c.site.error = e.message; }
          await store.putCase(c);
          route();
        }))));
    } catch (e) { list.replaceChildren(h("p", { class: "need" }, e.message)); }
  };
  const input = h("input", { type: "search", class: "search", value: c.address || "", placeholder: "도로명·지번·건물명 (예: 사하구 낙동대로 398)", onkeydown: (e) => { if (e.key === "Enter") run(); } });
  const close = sheet("주소 조회",
    h("p", { class: "hint" }, "주소 검색어와 지번 코드가 중계 서버를 거쳐 행정안전부·국토교통부·브이월드 공공 API로 전송됩니다. 피해 내용·금액은 보내지 않습니다."),
    h("div", { class: "inrow" }, input, h("button", { class: "btn", onclick: run }, "검색")), list);
  if (!relaySettings().url) list.replaceChildren(h("p", { class: "need" }, "중계 서버가 설정되지 않았습니다."), h("a", { class: "btn", href: "#/settings" }, "설정으로"));
}

async function fetchBuilding(c) {
  const d = await relay("/building", lotOf(c.site.juso));
  c.site.titles = d.titles;
  c.site.mock = c.site.mock || !!d.mock;
  // 주건축물 중 연면적이 가장 큰 것을 먼저 고른다
  const main = d.titles.map((t, i) => [t, i]).filter(([t]) => t.mainAtch !== "부속건축물");
  c.site.titleIdx = (main.sort((a, b) => (b[0].totArea ?? 0) - (a[0].totArea ?? 0))[0] ?? [null, 0])[1];
  c.site.fetchedAt = new Date().toISOString();
  delete c.site.error;
}

function siteCard(c) {
  const s = c.site;
  if (!s) return null;
  const t = s.titles?.[s.titleIdx ?? 0];
  const e = t ? elapsedFromApproval(t.useAprDay, c.fireDate) : null;
  const status = h("div");
  const busy = async (label, fn) => {
    status.replaceChildren(h("p", { class: "hint" }, `${label} 조회 중…`));
    try { await fn(); await store.putCase(c); route(); } catch (err) { status.replaceChildren(h("p", { class: "need" }, `${label}: ${err.message}`)); }
  };
  return h("section", { class: "card site" },
    h("h2", {}, "🏢 건축물 정보", s.mock ? h("span", { class: "tag mock" }, "모의 자료") : null),
    h("small", { class: "hint" }, `${s.juso.roadAddr || s.juso.jibunAddr} · ${kstStamp(s.fetchedAt).slice(0, 10)} 조회`),
    s.error ? h("p", { class: "need" }, s.error) : null,
    s.titles && !s.titles.length ? h("p", { class: "warn" }, "이 지번에 건축물대장(표제부)이 없습니다. 미등재 건물이면 현장 조사로 입력하세요.") : null,
    s.titles?.length > 1 ? h("div", { class: "chips" }, s.titles.map((x, i) => h("button", { type: "button", class: `chip ${i === (s.titleIdx ?? 0) ? "on" : ""}`,
      onclick: async () => { s.titleIdx = i; await store.putCase(c); route(); } }, x.dongNm || x.bldNm || `건물 ${i + 1}`))) : null,
    t ? h("p", { class: "site-sum" }, titleSummary(t)) : null,
    e ? h("p", {}, `경과연수 ${e.elapsed}년 (${e.note})`) : null,
    s.unit ? h("p", {}, `전유면적 ${[s.unit.dongNm, s.unit.hoNm].filter(Boolean).join(" ")} ${fmt(s.unit.area)}㎡`) : null,
    s.price ? h("p", {}, `㎡당 주택가격 ${fmt(s.price.priceManwon)}만원 — ${s.price.scope} ${s.price.n}건 평균(${s.price.period}, 범위 ${fmt(s.price.min)}~${fmt(s.price.max)})`) : null,
    s.land ? h("p", {}, `개별공시지가 ${fmt(s.land.price)}원/㎡ (${s.land.year}년) — 참고용, 토지는 산정대상 아님`) : null,
    h("div", { class: "site-actions" },
      t ? h("button", { type: "button", class: "btn small primary", onclick: () => applyBuilding(c, t) }, "건물 항목에 적용") : null,
      s.titles?.length ? h("button", { type: "button", class: "btn small", onclick: () => unitSheet(c) }, "호 전유면적") : null,
      h("button", { type: "button", class: "btn small", onclick: () => busy("실거래가", () => fetchPrice(c)) }, "㎡당 주택가격"),
      s.price || s.unit ? h("button", { type: "button", class: "btn small primary", onclick: () => applyHousehold(c) }, "가재도구에 적용") : null,
      h("button", { type: "button", class: "btn small", onclick: () => busy("공시지가", () => fetchLand(c)) }, "공시지가(참고)"),
      h("button", { type: "button", class: "btn small", onclick: () => busy("건축물대장", () => fetchBuilding(c)) }, "다시 조회"),
      h("button", { type: "button", class: "btn small ghost danger", onclick: async () => {
        if (confirm("주소 연동 자료를 지울까요? 이미 항목에 넣은 값은 그대로 남습니다.")) { delete c.site; await store.putCase(c); route(); }
      } }, "지우기")),
    status);
}

// 같은 종류 항목이 있으면 어디에 넣을지 묻고, 없으면 새로 만든다
function chooseTarget(c, filter, title, newItem, onPick) {
  const list = c.items.filter(filter);
  const make = () => { const it = newItem(); applyDefaults(it); c.items.push(it); return it; };
  if (!list.length) return onPick(make());
  const close = sheet(title,
    h("ul", { class: "list pick" }, list.map((it) => { const t = tryCalc(it); return pickRow(it.label || it.use || methodOf(it).name, t.ok ? `${fmt(t.res.amount)}천원` : "입력 중", () => { close(); onPick(it); }); })),
    h("button", { class: "btn primary", onclick: () => { close(); onPick(make()); } }, "새 항목 만들기"));
}

async function applyBuilding(c, t) {
  const rows = (await table("buildingUnitCost")).rows;
  const cands = buildingCandidates(rows, t, 30);
  const k = registerKeys(t);
  const e = elapsedFromApproval(t.useAprDay, c.fireDate);
  const regNote = `건축물대장 ${titleSummary(t)}`;
  let close;
  const apply = (row) => {
    close();
    chooseTarget(c, (i) => i.category === "building", "어느 건물 항목에 넣을까요?",
      () => ({ id: store.newId(), category: "building", method: "standard", label: t.dongNm || "" }),
      async (it) => {
        Object.assign(it, { unitPrice: row.price, life: row.life, use: row.use, struct: row.struct, source: `별표4 ${row.use} ${row.struct} ${fmt(row.price)}천원/㎡, 내용연수 ${row.life}년` });
        if (e) Object.assign(it, { elapsed: e.elapsed, elapsedNote: e.note });
        it.refNotes = [...(it.refNotes ?? []).filter((x) => !x.startsWith("건축물대장")), regNote];
        await store.putCase(c);
        go(`#/case/${c.id}/item/${it.id}`);
      });
  };
  const row = (r, why) => pickRow(`${r.use} · ${r.struct}`, `${fmt(r.price)}천원/㎡ · 내용연수 ${r.life}년${why ? " · " + why : ""}`, () => apply(r));
  close = sheet("별표4 후보 (건축물대장 기준)",
    h("p", { class: "hint" }, titleSummary(t)),
    h("p", { class: "hint" }, `맞춘 기준: ${[k.cat, k.use, k.struct, k.roof, k.aptClass].filter(Boolean).join(" · ") || "없음"}. 급수 (1)(2)…는 마감재·상태를 보고 고르세요.`),
    e ? h("p", { class: "src" }, `경과연수 ${e.elapsed}년도 함께 들어갑니다 (${e.note})`) : h("p", { class: "warn" }, "사용승인일이 없어 경과연수는 직접 넣어야 합니다."),
    cands.length ? h("ul", { class: "list pick" }, cands.map((cd) => row(cd.row, cd.why.join(", ")))) : h("p", { class: "empty" }, "맞는 후보가 없습니다."),
    h("button", { class: "btn", onclick: () => {
      close();
      close = sheet("별표4 전체", searchList({ placeholder: "용도·구조 검색", items: rows, text: (r) => `${r.cat} ${r.use} ${r.struct}`, render: (r) => row(r) }));
    } }, "별표4 전체에서 찾기"));
}

function unitSheet(c) {
  const s = c.site;
  const t = s.titles[s.titleIdx ?? 0];
  const dong = h("input", { value: s.unit?.dongNm ?? t?.dongNm ?? "", placeholder: "예: 101동 (없으면 비움)" });
  const ho = h("input", { value: s.unit?.hoNm ?? "", placeholder: "예: 1203호" });
  const out = h("div");
  const close = sheet("전유면적 조회", h("p", { class: "hint" }, "건축물대장 전유공용면적에서 '전유' 부분만 더합니다. 가재도구 간이평가의 주택면적에 씁니다."),
    field("동", dong), field("호", ho), out,
    h("button", { class: "btn primary big", onclick: async () => {
      const dn = dong.value.trim().replace(/^(\d+)$/, "$1동"), hn = ho.value.trim().replace(/^(\d+)$/, "$1호");
      out.replaceChildren(h("p", { class: "hint" }, "조회 중…"));
      try {
        const d = await relay("/units", { ...lotOf(s.juso), dongNm: dn, hoNm: hn });
        const area = exclusiveArea(d.items);
        if (!area) throw new Error("이 동·호의 전유면적을 찾지 못했습니다. 동·호를 대장 표기대로(예: 101동, 1203호) 넣으세요.");
        s.unit = { dongNm: dn, hoNm: hn, area };
        await store.putCase(c); close(); route();
      } catch (e) { out.replaceChildren(h("p", { class: "need" }, e.message)); }
    } }, "조회"));
}

async function fetchPrice(c) {
  const j = c.site.juso, t = c.site.titles?.[c.site.titleIdx ?? 0];
  const months = tradeMonths(c.fireDate, 6);
  const d = await relay("/trades", { lawdCd: j.sigunguCd, ymd: months.join(",") }, { timeout: 60000 });
  const p = pricePerM2(d.items, { aptNm: j.bdNm || t?.bldNm, umdNm: j.emd });
  if (!p) throw new Error("조회 기간에 이 시군구의 아파트 매매 거래가 없습니다. 인근 시세를 조사해 직접 넣으세요.");
  c.site.price = { ...p, period: periodLabel(months), source: "국토교통부 아파트 매매 실거래가" };
}

async function fetchLand(c) {
  const d = await relay("/landprice", { pnu: c.site.juso.pnu });
  if (!d.items.length) throw new Error("이 필지의 공시지가 자료가 없습니다");
  c.site.land = d.items[0];
}

function applyHousehold(c) {
  const s = c.site, t = s.titles?.[s.titleIdx ?? 0];
  chooseTarget(c, (i) => i.category === "householdGoods" && i.method === "simple", "어느 가재도구(간이평가) 항목에 넣을까요?",
    () => ({ id: store.newId(), category: "householdGoods", method: "simple", label: "", houseType: t ? houseTypeOf(t) : undefined }),
    async (it) => {
      const notes = (it.refNotes ?? []).filter((x) => !/^주택가격|^주택면적/.test(x));
      if (s.price) { it.priceManwon = s.price.priceManwon; notes.push(`주택가격 ㎡당 ${fmt(s.price.priceManwon)}만원: ${s.price.source}, ${s.price.scope} ${s.price.n}건 평균(${s.price.period})`); }
      if (s.unit?.area) { it.areaM2 = s.unit.area; notes.push(`주택면적 ${fmt(s.unit.area)}㎡: 건축물대장 전유면적(${[s.unit.dongNm, s.unit.hoNm].filter(Boolean).join(" ")})`); }
      if (it.houseType == null && t) it.houseType = houseTypeOf(t);
      it.refNotes = notes;
      await store.putCase(c);
      go(`#/case/${c.id}/item/${it.id}`);
    });
}

// ── 시가조사표·현장사진·쇼핑 검색 (5단계) ─────────────
// 재구입비는 별표8~10 시가조사표 행에서 고른다. 표에 없으면 쇼핑 검색으로 조사자 확인가를 넣는다.
// 현장사진은 기록용으로 이 기기에만 저장하고 밖으로 보내지 않는다(AI 식별 없음).

// 시가조사표 행을 항목에 넣는 값
function priceRowPatch(it, r, tb, extra = {}) {
  return {
    price: r.price, life: r.life, replacementCost: it.method === "repair" ? r.price : it.replacementCost,
    spec: r.spec || it.spec, source: `${TABLE_TITLE[tb]} ${r.item} ${fmt(r.price)}천원, 내용연수 ${r.life}년`,
    lifeSource: undefined, priceSourceType: "시가조사표", priceDate: today(),
    ...(it.label ? {} : { label: r.name }), ...extra,
  };
}

let refreshStrip = null; // 지금 보이는 항목 화면의 사진 줄 다시 그리기

function photoStrip(c, it, saved) {
  const box = h("div", { class: "photos" });
  const lbl = h("span", { class: "lbl" }, "현장사진");
  const draw = async () => {
    const all = await store.casePhotos(c.id);
    const mine = (it.photoIds ?? []).map((id) => all.find((p) => p.id === id)).filter(Boolean);
    lbl.textContent = mine.length ? `현장사진 ${mine.length}장` : "현장사진";
    box.replaceChildren(
      ...mine.map((ph) => {
        const url = URL.createObjectURL(ph.blob);
        return h("button", { type: "button", class: "thumb", onclick: () => photoView(c, it, ph) },
          h("img", { src: url, alt: "현장사진", onload: () => URL.revokeObjectURL(url) }));
      }),
      h("button", { type: "button", class: "btn small", onclick: async () => { if (await addPhoto(c, it)) { saved(); draw(); } } }, "📷 사진 추가"));
  };
  refreshStrip = draw;
  draw();
  return h("div", { class: "field" }, lbl, box, h("small", { class: "hint" }, "사진은 이 기기에만 저장됩니다(백업 파일에 들어가지 않음)."));
}

function pickFile() {
  return new Promise((res) => {
    const inp = h("input", { type: "file", accept: "image/*", capture: "environment", class: "hidden-file",
      onchange: () => { res(inp.files[0] ?? null); inp.remove(); }, oncancel: () => { res(null); inp.remove(); } });
    document.body.append(inp);
    inp.click();
  });
}

// 축소(긴 변 2000px)·JPEG 다시 저장 → 촬영 위치(EXIF GPS) 등 메타데이터가 빠진다
async function prepPhoto(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const size = resizePlan(bmp.width, bmp.height);
  const cv = document.createElement("canvas");
  cv.width = size.w; cv.height = size.h;
  cv.getContext("2d").drawImage(bmp, 0, 0, size.w, size.h);
  bmp.close?.();
  const blob = await new Promise((res) => cv.toBlob(res, "image/jpeg", 0.85));
  if (!blob) throw new Error("사진을 줄이지 못했습니다");
  return { blob, ...size };
}

async function addPhoto(c, it) {
  const file = await pickFile();
  if (!file) return null;
  try {
    const { blob, w, h: ht } = await prepPhoto(file);
    const ph = { id: store.newId(), caseId: c.id, itemId: it.id, blob, w, h: ht, takenAt: new Date().toISOString() };
    await store.putPhoto(ph);
    it.photoIds = [...(it.photoIds ?? []), ph.id];
    await store.putCase(c);
    return ph;
  } catch (e) { toast(`사진을 저장하지 못했습니다: ${e.message}`); return null; }
}

const photoTotal = (c) => c.items.reduce((s, it) => s + (it.photoIds?.length ?? 0), 0);

// 현장사진 모아보기 — 사건의 사진을 항목별로 묶어 보여 준다
async function viewPhotos(c) {
  const all = new Map((await store.casePhotos(c.id)).map((p) => [p.id, p]));
  const groups = CATEGORIES.flatMap((cat) => c.items.filter((i) => i.category === cat.id && i.photoIds?.length).map((it) => {
    const mine = it.photoIds.map((id) => all.get(id)).filter(Boolean);
    const lost = it.photoIds.length - mine.length;
    return h("section", { class: "card" },
      h("a", { class: "phead", href: itemHash(c, it, "check") }, h("strong", {}, `${cat.icon} ${itemName(it)}`), h("small", {}, `${cat.name} · ${it.photoIds.length}장 ›`)),
      mine.length ? h("div", { class: "photos" }, mine.map((ph) => {
        const url = URL.createObjectURL(ph.blob);
        return h("button", { type: "button", class: "thumb big", onclick: () => photoView(c, it, ph, true) },
          h("img", { src: url, alt: `${itemName(it)} 현장사진`, onload: () => URL.revokeObjectURL(url) }));
      })) : null,
      lost ? h("p", { class: "hint" }, `${lost}장은 이 기기에 없습니다. 사진은 찍은 기기에만 저장됩니다.`) : null);
  }));
  refreshStrip = () => viewPhotos(c);
  mount(topbar("현장사진", { hash: stepHash(c, "done"), label: "결과" }),
    h("main", { class: "page" },
      groups.length ? groups : h("p", { class: "empty" }, "저장된 현장사진이 없습니다."),
      h("p", { class: "hint" }, "사진은 이 기기에만 저장되고 백업 파일에는 들어가지 않습니다. 따로 보관하려면 사진을 눌러 '저장·공유'를 쓰세요.")));
}

function photoView(c, it, ph, linkItem = false) {
  const url = URL.createObjectURL(ph.blob);
  const close = sheet("현장사진",
    h("img", { class: "photo-full", src: url, alt: "현장사진" }),
    h("small", { class: "hint" }, `${itemName(it)} · 앱에 추가한 시각 ${kstStamp(ph.takenAt)} · ${ph.w}×${ph.h}`),
    linkItem ? h("a", { class: "btn", href: itemHash(c, it, "check") }, `'${itemName(it)}' 항목으로 이동 ›`) : null,
    h("div", { class: "actions two" },
      h("button", { class: "btn", onclick: () => saveFile(ph.blob, `${c.name || "사건"}-${itemName(it)}-${kstStamp(ph.takenAt).replace(" ", "-").replace(":", "")}.jpg`, "image/jpeg") }, "저장·공유"),
      h("button", { class: "btn danger", onclick: async () => {
        if (!confirm("이 사진을 지울까요?")) return;
        await store.deletePhoto(ph.id);
        it.photoIds = (it.photoIds ?? []).filter((x) => x !== ph.id);
        await store.putCase(c);
        close(); URL.revokeObjectURL(url); refreshStrip?.();
      } }, "사진 삭제")));
}

// 표에 없는 품목 — 쇼핑 검색 → 조사자 확인가
function shopSheet(c, it, tb, patch) {
  const q = h("input", { class: "text", value: [it.label, it.spec].filter(Boolean).join(" "), placeholder: "예: 양문형 냉장고 830L", oninput: () => drawLinks() });
  const links = h("div", { class: "actions two" });
  const drawLinks = () => links.replaceChildren(...shopLinks(q.value.trim()).map((l) => h("a", { class: "btn", href: l.url, target: "_blank", rel: "noopener noreferrer" }, `${l.name} ↗`)));
  drawLinks();
  const list = h("div");
  const priceIn = h("input", { type: "text", inputMode: "decimal", placeholder: "천원" });
  const srcIn = h("input", { class: "text", placeholder: "예: 네이버 쇼핑 '○○ 830L' 3건 중앙값" });
  const lifeIn = h("input", { type: "text", inputMode: "numeric", placeholder: "년", value: it.life ?? "" });
  const out = h("div");
  const picked = new Set();
  const useSelected = (items) => {
    const sel = items.filter((_, i) => picked.has(i));
    if (!sel.length) return;
    priceIn.value = wonToThousand(median(sel.map((x) => x.price)));
    srcIn.value = `네이버 쇼핑 '${q.value.trim()}' ${sel.length}건 ${sel.length > 1 ? "중앙값" : ""}(${[...new Set(sel.map((x) => x.mall))].join(", ")})`.replace(" (", "(");
  };
  const search = async () => {
    list.replaceChildren(h("p", { class: "hint" }, "조회 중…"));
    try {
      const d = await relay("/shop", { q: q.value.trim() });
      picked.clear();
      list.replaceChildren(
        d.mock ? h("p", { class: "warn" }, "모의 자료입니다.") : null,
        h("small", { class: "hint" }, `${d.items.length}건 — 같은 물건으로 보이는 것을 골라 누르세요(여러 개면 중앙값)`),
        h("ul", { class: "list pick" }, d.items.map((x, i) => h("li", {}, h("button", { class: "row", onclick: (e) => {
          picked.has(i) ? picked.delete(i) : picked.add(i);
          e.currentTarget.classList.toggle("on", picked.has(i)); useSelected(d.items);
        } }, h("div", { class: "grow" }, h("strong", {}, x.title), h("small", {}, [x.mall, x.category].filter(Boolean).join(" · "))), h("div", { class: "amt" }, `${fmt(x.price)}원`))))));
    } catch (e) { list.replaceChildren(h("p", { class: "need" }, e.message)); }
  };
  const close = sheet("쇼핑 검색 — 조사자 확인가",
    field("검색어", q, h("small", { class: "hint" }, "품명·모델명만 쇼핑몰로 보냅니다.")),
    links,
    h("button", { class: "btn", onclick: search }, "중계 서버로 가격 목록 받기"),
    list,
    field("조사자 확인가(1개)", h("div", { class: "inrow" }, priceIn, h("span", { class: "unit" }, "천원"))),
    field("확인 출처", srcIn),
    field("내용연수", h("div", { class: "inrow" }, lifeIn, h("span", { class: "unit" }, "년")),
      h("small", { class: "hint" }, `${TABLE_TITLE[tb]}의 유사품 내용연수를 넣으세요(📖 표에서 고르기로 확인)`)),
    out,
    h("button", { class: "btn primary", onclick: () => {
      const k = numOf(priceIn.value), life = numOf(lifeIn.value, true);
      if (!(k > 0)) { out.replaceChildren(h("p", { class: "need" }, "확인가(천원)를 넣으세요")); return; }
      const src = srcIn.value.trim() || `쇼핑 검색 '${q.value.trim()}'`;
      patch({
        [it.method === "repair" ? "replacementCost" : "price"]: k,
        ...(life ? { life } : {}), lifeSource: undefined,
        source: `조사자 확인가 ${fmt(k)}천원 — ${src}`, priceSourceType: "조사자 확인가", priceDate: today(),
      });
      close(); toast("조사자 확인가를 넣었습니다");
    } }, "이 값으로 넣기"),
    h("p", { class: "disclaimer" }, "시가조사표에 없는 품목만 씁니다. 같은 물건(규격·성능)의 현재 판매가를 확인해 넣고, 출처를 남기세요."));
}

// ── 시범 운영 (6단계) ─────────────────────────────────
// 같은 사건을 국가화재정보시스템 '재산피해 임시산정'으로 산정한 값을 넣어 앱 결과와 비교하고 차이 원인을 남긴다.
const signed = (v) => (v == null ? "-" : `${v > 0 ? "+" : ""}${fmt(Math.round(v * 1000) / 1000)}`);
const pctText = (v) => (v == null ? "-" : `${v > 0 ? "+" : ""}${(Math.round(v * 100) / 100).toLocaleString("ko-KR")}%`);

function viewTrial(c) {
  c.trial ??= { unit: "천원", nfds: {}, causes: {}, notes: {}, features: {}, status: "진행 중", startedAt: new Date().toISOString() };
  const t = c.trial;
  const save = () => { t.updatedAt = new Date().toISOString(); store.putCase(c); };
  const sum = caseResult(c);
  const app = appAmounts(sum);
  let showAll = false;

  const head = h("section", { class: "card trial-head" });
  const drawHead = () => {
    const cmp = compareCase(app, t);
    head.replaceChildren(...[
      h("strong", {}, cmp.entered ? `일치 ${cmp.matched} / 비교 ${cmp.entered}줄` : "국가화재정보시스템 결과를 넣으세요"),
      cmp.totalDiff != null ? h("small", {}, `총 피해액 차이 ${signed(cmp.totalDiff)}천원 (${pctText(cmp.totalRate)})`) : null,
      cmp.unexplained.length ? h("small", { class: "warn" }, `차이 원인을 고르지 않은 줄: ${cmp.unexplained.join(", ")}`) : null,
      sum.incomplete ? h("small", { class: "warn" }, `입력이 끝나지 않은 항목 ${sum.incomplete}건은 앱 금액에서 빠져 있습니다.`) : null].filter(Boolean));
  };

  const rowEl = (r) => {
    const badge = h("span", { class: "badge" });
    const causeBox = h("div", { class: "causes" });
    const update = () => {
      const x = compareRow(app[r.key], toThousand(t.nfds[r.key], t.unit));
      badge.className = `badge ${x.status === "일치" ? "ok" : x.status === "차이" ? "bad" : ""}`;
      badge.textContent = x.status === "차이" ? `${signed(x.diff)}천원 (${pctText(x.rate)})` : x.status;
      if (x.status !== "차이") return causeBox.replaceChildren();
      const on = t.causes[r.key] ?? [];
      causeBox.replaceChildren(
        h("small", { class: "hint" }, "차이 원인(여러 개 가능)"),
        h("div", { class: "chips wrap" }, CAUSES.map((k) => h("button", { type: "button", class: `chip ${on.includes(k) ? "on" : ""}`, onclick: () => {
          const cur = t.causes[r.key] ?? [];
          t.causes[r.key] = cur.includes(k) ? cur.filter((y) => y !== k) : [...cur, k];
          if (!t.causes[r.key].length) delete t.causes[r.key];
          save(); update(); drawHead();
        } }, k))),
        h("input", { class: "text", value: t.notes[r.key] ?? "", placeholder: "원인 메모 (예: 국가화재정보시스템은 2급 단가 적용)",
          oninput: (e) => { if (e.target.value.trim()) t.notes[r.key] = e.target.value; else delete t.notes[r.key]; save(); } }));
    };
    const input = h("input", { type: "text", inputMode: "decimal", value: t.nfds[r.key] ?? "", placeholder: t.unit,
      oninput: (e) => { const v = numOf(e.target.value); if (v == null) delete t.nfds[r.key]; else t.nfds[r.key] = v; save(); update(); drawHead(); } });
    update();
    return h("div", { class: `card trow ${r.summary ? "sum" : ""}` },
      h("div", { class: "trow-head" }, h("strong", {}, r.label), badge),
      h("div", { class: "trow-vals" },
        h("div", { class: "appv" }, h("small", {}, "앱"), h("span", {}, `${fmt(app[r.key] ?? 0)}`), h("small", {}, "천원")),
        h("div", { class: "inrow" }, h("small", { class: "nf" }, "국가화재정보시스템"), input, h("span", { class: "unit" }, t.unit))),
      causeBox);
  };
  const rowsBox = h("div", { class: "trial-rows" });
  const drawRows = () => rowsBox.replaceChildren(...TRIAL_ROWS
    .filter((r) => showAll || !r.section || r.key in app || t.nfds[r.key] != null).map(rowEl));

  const unitSeg = h("div", { class: "seg" }, ["천원", "원"].map((u) => h("button", { type: "button", class: t.unit === u ? "on" : "", onclick: (e) => {
    t.unit = u; save(); unitSeg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target)); drawRows(); drawHead();
  } }, u)));
  const check = (k, label) => h("label", { class: "check" }, h("input", { type: "checkbox", checked: !!t.features[k], onchange: (e) => { t.features[k] = e.target.checked; save(); } }), ` ${label}`);
  const statusSeg = h("div", { class: "seg" }, ["진행 중", "비교 완료"].map((s) => h("button", { type: "button", class: t.status === s ? "on" : "", onclick: (e) => {
    t.status = s; if (s === "비교 완료") t.completedAt = new Date().toISOString(); save();
    statusSeg.querySelectorAll("button").forEach((b) => b.classList.toggle("on", b === e.target));
  } }, s)));

  drawHead(); drawRows();
  mount(
    topbar("시범 운영 비교", { hash: `#/case/${c.id}`, label: "사건" }),
    h("main", { class: "page" },
      h("p", { class: "hint" }, `${c.name || "(대상명 없음)"} — 같은 사건을 국가화재정보시스템 '재산피해 임시산정'으로 산정한 서식별 피해액을 옮겨 적으면 앱 결과와 비교합니다. 반올림 차이(±1천원)는 일치로 봅니다.`),
      head,
      field("국가화재정보시스템 금액 단위", unitSeg),
      rowsBox,
      h("button", { class: "btn small", onclick: (e) => { showAll = !showAll; e.target.textContent = showAll ? "앱에 없는 서식 숨기기" : "모든 서식 보기(앱에 없는 서식 포함)"; drawRows(); } }, "모든 서식 보기(앱에 없는 서식 포함)"),
      h("section", { class: "card" }, h("h2", {}, "현장 사용 기록"),
        field("현장 입력 소요", h("div", { class: "inrow" }, h("input", { type: "text", inputMode: "numeric", value: t.minutes ?? "", oninput: (e) => { t.minutes = numOf(e.target.value, true); save(); } }), h("span", { class: "unit" }, "분")),
          h("small", { class: "hint" }, "앱에 사건을 입력하는 데 걸린 시간(주소 조회·사진 촬영 포함)")),
        check("address", "주소 조회(건축물대장·실거래가)를 썼음"),
        field("의견·개선점", h("textarea", { rows: 3, value: t.opinion ?? "", placeholder: "불편했던 점, 국가화재정보시스템과 다른 판단, 추가할 기능 등", oninput: (e) => { t.opinion = e.target.value; save(); } })),
        field("상태", statusSeg)),
      h("div", { class: "actions two" },
        h("a", { class: "btn", href: `#/case/${c.id}/report` }, "📄 앱 조사서"),
        h("a", { class: "btn", href: "#/trial" }, "🧪 전체 결과")),
      disclaimer()));
}

async function viewTrialAll() {
  const cases = await store.allCases();
  const list = cases.filter((c) => c.trial).map((c) => ({ id: c.id, name: c.name, address: c.address, fireDate: c.fireDate, trial: c.trial, cmp: compareCase(appAmounts(caseResult(c)), c.trial) }));
  const ag = aggregate(list);
  const names = h("input", { type: "checkbox" });
  const pct = (v) => (v == null ? "-" : `${(Math.round(v * 100) / 100).toLocaleString("ko-KR")}%`);
  const stat = (k, v) => h("div", { class: "stat" }, h("small", {}, k), h("strong", {}, v));
  const maxCause = ag.causes[0]?.[1] ?? 1;
  mount(
    topbar("시범 운영 결과", { hash: "#/", label: "목록" }),
    h("main", { class: "page" },
      !list.length ? h("p", { class: "empty" }, "아직 비교한 사건이 없습니다. 사건 화면의 '🧪 국가화재정보시스템과 비교'에서 시작하세요.") : [
        h("section", { class: "card" }, h("h2", {}, "요약"),
          h("div", { class: "stats" },
            stat("비교한 사건", `${ag.compared} / ${ag.cases}건`),
            stat("총 피해액 일치(±1천원)", `${ag.totalMatched} / ${ag.compared}건`),
            stat("서식 줄 일치", `${ag.matched} / ${ag.rows}줄`),
            stat("총액 차이율 평균(절대값)", pct(ag.meanAbsTotalRate)),
            stat("총액 차이율 최대", pct(ag.maxAbsTotalRate)),
            stat("원인 미기재", `${ag.unexplained}줄`),
            stat("평균 입력 소요", ag.avgMinutes == null ? "-" : `${Math.round(ag.avgMinutes * 10) / 10}분 (${ag.minutesN}건)`),
            stat("주소 조회 사용", `${ag.usedAddress}건`))),
        h("section", { class: "card" }, h("h2", {}, "차이 원인"),
          ag.causes.length ? h("ul", { class: "bars" }, ag.causes.map(([k, v]) => h("li", {}, h("span", {}, k), h("span", { class: "bar", style: `width:${Math.max(6, (v / maxCause) * 100)}%` }), h("strong", {}, `${v}`))))
            : h("p", { class: "hint" }, "아직 고른 원인이 없습니다.")),
        h("ul", { class: "list" }, list.map((x) => h("li", {}, h("a", { href: `#/case/${x.id}/trial`, class: "row" },
          h("div", { class: "grow" }, h("strong", {}, x.name || "(대상명 없음)"),
            h("small", {}, `${x.trial.status ?? "진행 중"} · 일치 ${x.cmp.matched}/${x.cmp.entered}줄${x.cmp.unexplained.length ? ` · 원인 미기재 ${x.cmp.unexplained.length}` : ""}`)),
          h("div", { class: "amt" }, x.cmp.totalDiff == null ? h("span", { class: "badge" }, "총액 미입력")
            : h("span", { class: `badge ${Math.abs(x.cmp.totalDiff) <= 1 ? "ok" : "bad"}` }, Math.abs(x.cmp.totalDiff) <= 1 ? "총액 일치" : `${signed(x.cmp.totalDiff)}천원`)))))),
        h("section", { class: "card" }, h("h2", {}, "결과표 내보내기"),
          h("p", { class: "hint" }, "서식 줄마다 앱·국가화재정보시스템 금액, 차이, 원인, 의견을 CSV(엑셀)로 저장합니다. 기본은 대상명·주소 대신 '사건 01'로 적습니다."),
          h("label", { class: "check" }, names, " 대상명·주소 포함(내부 보관용)"),
          h("button", { class: "btn primary", onclick: () => saveFile(new Blob([trialCSV(list, { includeNames: names.checked })], { type: "text/csv" }), `시범운영-결과-${today()}.csv`, "text/csv") }, "결과표 저장(CSV)")),
      ],
      disclaimer()));
}

// ── 설정 ──────────────────────────────────────────────
// 설정 화면의 백업 칸 — 모든 사건 내보내기·가져오기
const LAST_BACKUP = "fd.lastBackup";
function backupCard(cases) {
  const last = h("p", { class: "hint" });
  const showLast = () => { const t = localStorage.getItem(LAST_BACKUP); last.textContent = `마지막 백업: ${t ? kstStamp(t).slice(0, 10) : "없음"}`; };
  showLast();
  return h("section", { class: "card" }, h("h2", {}, "백업"),
    h("p", { class: "hint" }, "사건은 이 기기에만 저장됩니다. 기기를 바꾸거나 브라우저 데이터를 지우기 전에 내보내 두세요. 현장사진은 백업 파일에 들어가지 않습니다."),
    last,
    h("div", { class: "actions two" },
      h("button", { class: "btn", disabled: !cases.length, onclick: async () => {
        if (await exportCases(cases, `화재피해액-백업-${today()}.json`)) { localStorage.setItem(LAST_BACKUP, new Date().toISOString()); showLast(); }
      } }, "백업 내보내기"),
      h("button", { class: "btn", onclick: importBackup }, "백업 가져오기")));
}

async function viewSettings() {
  const cases = await store.allCases();
  const cur = relaySettings();
  const url = h("input", { value: cur.url, placeholder: "https://fire-damage-relay.○○.workers.dev", inputMode: "url", autocapitalize: "off" });
  const tok = h("input", { value: cur.token, placeholder: "중계 서버에 정한 접근코드", type: "password", autocomplete: "off" });
  const out = h("div");
  const save = () => {
    try { saveRelaySettings({ url: url.value, token: tok.value }); return true; } catch (e) { out.replaceChildren(h("p", { class: "need" }, e.message)); return false; }
  };
  mount(topbar("설정", { hash: "#/", label: "목록" }),
    h("main", { class: "page" },
      backupCard(cases),
      h("section", { class: "card" }, h("h2", {}, "주소 연동 (중계 서버)"),
        h("p", { class: "hint" }, "건축물대장·실거래가·공시지가는 중계 서버를 거쳐 조회합니다. 공공 API 인증키는 중계 서버에만 두고 이 앱에는 넣지 않습니다."),
        field("중계 서버 주소", url), field("접근코드", tok),
        h("div", { class: "actions two" },
          h("button", { class: "btn primary", onclick: () => { if (save()) toast("저장했습니다"); } }, "저장"),
          h("button", { class: "btn", onclick: async () => {
            if (!save()) return;
            out.replaceChildren(h("p", { class: "hint" }, "확인 중…"));
            try {
              const d = await relay("/health");
              const yn = (b) => (b ? "있음" : "없음");
              out.replaceChildren(h("p", {}, "✅ 연결됨", d.mock ? " — 모의 자료(실제 건물 정보가 아님)" : ""),
                h("p", { class: "hint" }, `도로명주소 키 ${yn(d.keys.juso)} · 공공데이터포털 키 ${yn(d.keys.dataGoKr)} · 브이월드 키 ${yn(d.keys.vworld)} · 쇼핑 검색 키 ${yn(d.keys.shop)}`));
            } catch (e) { out.replaceChildren(h("p", { class: "need" }, e.message)); }
          } }, "연결 확인")),
        out),
      h("section", { class: "card" }, h("h2", {}, "보내는 정보"),
        h("p", { class: "hint" }, "주소 검색어, 지번 코드, 동·호, 계약월만 보냅니다. 피해 내용·금액·조사자 정보는 보내지 않으며, 사건 자료는 이 기기에만 저장됩니다."),
        h("p", { class: "hint" }, "AI 기능은 없습니다. 현장사진은 이 기기에만 저장되고 밖으로 보내지 않습니다(백업 파일에도 들어가지 않음). 쇼핑 검색은 검색어(품명·모델명)만 보냅니다.")),
      disclaimer()));
}

// ── 시작 ──────────────────────────────────────────────
async function route() {
  const p = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  document.querySelectorAll(".sheet-wrap").forEach((s) => s.remove());
  window.onresize = null;
  refreshStrip = null;
  $app.classList.remove("wide");
  if (!p.length) return viewList();
  if (p[0] === "settings") return viewSettings();
  if (p[0] === "trial") return viewTrialAll();
  if (p[0] === "case") {
    const c = await store.getCase(p[1]);
    if (!c) return go("#/");
    if (p[2] === "s") return viewCaseStep(c, p[3]);
    if (p[2] === "item") return p[4] === "all" ? viewItemAll(c, p[3]) : viewItemStep(c, p[3], p[4]);
    if (p[2] === "summary") return location.replace(stepHash(c, "done"));
    if (p[2] === "report") return viewReport(c);
    if (p[2] === "photos") return viewPhotos(c);
    if (p[2] === "trial") return viewTrial(c);
    return location.replace(stepHash(c, c.items.length ? "done" : "info"));
  }
  go("#/");
}

async function start() {
  try {
    D = await loadCore();
  } catch (e) {
    $app.replaceChildren(h("p", { class: "need" }, `기준표를 읽지 못했습니다: ${e.message}`));
    return;
  }
  window.addEventListener("hashchange", route);
  route();
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
}
start();
