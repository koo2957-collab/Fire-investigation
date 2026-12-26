// 현장 입력 화면 — 사건 목록 → 사건 → 항목 입력 → 합계
import { calcItem, calcCase, elapsedYears, renovationElapsed, checkLossRate, residualRate, compositeResidualRate, FINAL_RESIDUAL, newCostName } from "./engine.js";
import { CATEGORIES, CAT, methodOf, fieldLabel, AUTO_TEXT, isPick, questionOf, missingField, activeItem } from "./forms.js";
import { buildReport, summaryTSV, RATIO_KIND, kindOf } from "./report.js";
import { table, loadCore, flattenFacility, norm } from "./data.js";
import * as store from "./store.js";
import { relay, relaySettings, connectRelay, isTransient, failAdvice } from "./api.js";
import { TABLE_FILE, TABLE_TITLE, PRICE_SOURCES, tableOfPicker, shopLinks, wonToThousand, median, resizePlan, kstStamp } from "./photo.js";
import { VEHICLE_SOURCES, VEHICLE_LINKS, flattenVehicles, searchVehicles, standardPrice, yearOf, priceLooksOff, isTaxPrice, TAX_NOTE } from "./vehicle.js";
import { markDraft, dropBlank, known, needBackup, changeMethod, lifeOnly, editValue, releaseRate, normalRate, unknownYear, usedPrice, goodCondition, specialOrder, planMove, HOME } from "./flow.js";
import { MODELS, MAKERS, yearsOf, modelsOf } from "./vehicleModels.js";
import { buildingCandidates, registerKeys, approvalDate, elapsedFromApproval, pricePerM2, tradeMonths, exclusiveArea, unitQueries, matchUnits, houseTypeOf, isMultiHome, wholeHouseArea, splitUnit, titleSummary, registerRows, periodLabel, siteTitle, syncPrefill, isAuto } from "./lookup.js";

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
// 저장하고 다른 화면으로 넘어가는 단추: 연달아 눌러도 한 번만 한다. 저장하지 못하면 다시 누를 수 있게 푼다
const once = (fn) => async (e) => {
  const b = e.currentTarget;
  if (b.disabled) return;
  b.disabled = true;
  try { await fn(); } catch (err) { b.disabled = false; toast(`저장하지 못했습니다: ${err.message}`); }
};
const disclaimer = () => h("p", { class: "disclaimer" },
  "참고용 계산입니다. 공식 산정은 국가화재정보시스템과 매뉴얼 원문으로 확인하세요. 기준: 2026 화재피해액 산정매뉴얼");

function topbar(title, back, right) {
  return h("header", { class: "topbar" },
    back ? h("button", { class: "back", onclick: () => go(back.hash) }, "‹ ", back.label) : h("span"),
    h("h1", {}, title),
    right ?? h("span"));
}

const closeX = () => h("a", { class: "x", href: "#/", "aria-label": "닫고 목록으로" }, "✕");

// ── 계산 ──────────────────────────────────────────────
const ctx = () => ({ rules: D.rules, householdGoods: D.householdGoods });

// 항목 하나: 엔진 계산 + 화면 검사(빠진 칸, 손해율 설명 선택, 조정 사유)
// 되면 { ok, item 계산에 쓴 값, res, warnings, needsFix }, 안 되면 { ok: false, key 고칠 칸, error }
function tryCalc(c, raw) {
  const item = activeItem(raw), bad = (key, error) => ({ ok: false, key, error });
  const miss = missingField(raw);
  if (miss) return bad(miss.k, miss.text);
  const lossField = methodOf(item).fields.find((f) => f.type === "loss");
  const extra = [];
  if (lossField) {
    const chk = checkLossRate(D.lossRate, lossField.table, item.lossOption, item.lossRate);
    if (!chk.ok) return bad("lossRate", chk.message);
    if (chk.adjusted && !item.lossReason?.trim()) extra.push(chk.option.value == null ? "손해율을 정한 근거를 적어 주세요" : "손해율을 조정했으면 사유를 적어 주세요");
  }
  if (item.used && item.price !== item.used.price) return bad("elapsed", "중고 시세를 적용한 뒤 값이 바뀌었습니다. '경과연수' 화면에서 [해제]를 누르고 다시 정하세요");
  const until = / ~ (\d{4}-\d\d-\d\d)/.exec(item.elapsedNote ?? "")?.[1];
  const notes = until && c.fireDate && until !== c.fireDate ? [`경과연수를 ${until}까지로 계산했습니다. 화재일(${c.fireDate})에 맞게 다시 계산하세요`] : [];
  try {
    const res = calcItem(item, ctx());
    const idx = item.method === "originalCost" ? D.structure.priceIndex.byYears[Math.floor(item.elapsed)] : null;
    if (item.method === "originalCost" && idx !== item.priceIndexPct) res.warnings.push(idx ? `경과연수 ${Math.floor(item.elapsed)}년의 물가상승률은 ${idx}%입니다(표3-4)` : "표3-4에는 1~30년만 있습니다. 물가상승률의 근거를 메모에 적으세요");
    if (item.category === "vehicle" && item.method === "market" && isTaxPrice(item)) res.warnings.push(TAX_NOTE);
    if (!res.amount && !res.warnings.length) notes.push("피해액이 0천원입니다. 넣은 값을 확인하세요");
    return { ok: true, item, res, warnings: [...extra, ...notes, ...res.warnings], needsFix: extra.length + notes.length > 0 };
  } catch (e) {
    const key = /'(\w+)'/.exec(e.message)?.[1];
    return bad(key, key ? e.message.replace(`'${key}'`, fieldLabel(item, key)) : e.message);
  }
}

// 합계와 함께, 빠진 항목 수(incomplete)와 확인할 것(checks: 어느 항목의 무엇)을 돌려준다
function caseResult(c) {
  const all = c.items.map((it) => ({ it, t: tryCalc(c, it) })), done = all.filter((x) => x.t.ok);
  return { ...calcCase(done.map((x) => x.t.item), ctx()), done, incomplete: all.length - done.length,
    checks: done.flatMap(({ it, t }) => t.warnings.map((w) => ({ it, w }))) };
}

// ── 사건 목록 ─────────────────────────────────────────
async function viewList(late) {
  const cases = await store.allCases();
  for (const c of cases) if (dropBlank(c)) await store.putCase(c);
  if (late()) return;
  mount(
    h("header", { class: "hero" }, h("a", { class: "hero-set", href: "#/settings" }, "⚙ 설정"), h("h1", {}, "🔥 화재피해액 계산기"), h("p", {}, "현장 입력용 · 2026 산정매뉴얼 기준")),
    h("main", { class: "page" },
      h("button", { class: "btn primary big", onclick: once(newCase) }, "+ 새 사건"),
      backupAlert(cases),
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
  store.keepData();
  go(stepHash(c, "info"));
}

// ── 사건: 단계별 화면 ─────────────────────────────────
// 기본정보 → 피해대상 고르기 → 고른 대상 하나씩(건물 → 집기비품 …) → 결과.
// 아래 [이전]·[다음]으로 넘기고, 위쪽 단계 표시를 눌러 바로 갈 수도 있다.
// 입력칸 예시: 항목마다 그 물건에 맞게 [설명, 산출과정 메모]
const CAT_EX = {
  building: ["2층 거실·주방, 외벽", "2층 거실 천장·벽 전소, 1층은 그을음만 있어 따로 산정"],
  facility: ["2층 전기·소방설비, 보일러", "화재 층의 전기·소방설비만 피해, 승강기는 이상 없음"],
  structure: ["뒷마당 옹벽, 정화조", "옹벽 전체 20㎡ 중 갈라진 8㎡만 산정"],
  businessFacility: ["1층 음식점 내부 인테리어", "주방 쪽 절반만 소실, 홀은 그을음 피해"],
  machinery: ["사출성형기 2호기, 컴프레서", "제조명판으로 모델·제조연도 확인"],
  tools: ["전동드릴, 용접기", "작업대 위 공구만 소실, 공구함 안은 피해 없음"],
  furniture: ["사무실 책상·의자, 복합기", "관계자 진술과 비품대장으로 수량 확인"],
  householdGoods: ["거실·안방 살림살이", "거실·주방 가재 전소, 작은방은 그을음 피해"],
  vehicle: ["지하 1층 주차 차량, 차량번호", "엔진룸에서 불이 나 실내까지 전소"],
  otherTransport: ["소형 어선, 지게차", "등록증으로 제작연도·톤수 확인"],
  inventory: ["창고 의류 완제품, 원단", "재고대장과 남은 물건을 대조해 수량 확인"],
  artwork: ["거실 벽 유화 1점, 도자기", "감정서 사본 확보, 액자 포함"],
  valuables: ["금반지, 진주 목걸이", "구입 영수증과 보증서로 확인"],
  animalPlant: ["한우 3마리, 조경수", "폐사 3마리 확인, 치료 중 1마리는 따로 입력"],
  forest: ["뒷산 소나무 약 30그루", "산주 진술과 현장 확인으로 피해 면적 산정"],
  other: ["공사장 비계, 현수막", "다른 분류에 없어 기타로 입력"],
};
const whatEx = (it) => `예: ${it.category === "householdGoods" && it.method === "individual" ? "양문형 냉장고, 65인치 TV" : CAT_EX[it.category][0]}`;
const noteEx = (it) => `예: ${CAT_EX[it.category][1]}`;
// 쇼핑 검색·시가조사표 검색 칸 예시. 별표10은 집기비품과 가재도구가 함께 쓰므로 항목을 먼저 본다.
const SHOP_EX = { machinery: "공기압축기 5마력", tools: "충전 임팩트 드릴 18V", furniture: "사무용 책상 1600", goods: "양문형 냉장고 830L" };
const TABLE_EX = { machinery: "사출성형기, CNC 선반", tools: "망치, 래칫렌치", furniture: "책상 입식, 레이저복합기", goods: "양문형냉장고 801, 에어컨 벽걸이" };
const exOf = (map, it, tb) => map[it.category] ?? map[tb] ?? map.goods;
const CAT_HELP = {
  building: "불에 타거나 그을리고 물에 젖은 건물 부분 (칸막이·담·대문·간판·차양 포함)",
  facility: "건물에 딸린 전기·소방·냉난방·급배수·승강기 설비 (전등·전열은 건물에 포함)",
  structure: "저장조·옹벽·석축·도로·철도·철탑·정원 등 건물 밖 구조물 (담은 건물)",
  businessFacility: "가게·사무실 내부 인테리어 등 영업용 시설 (일반주택 제외)",
  machinery: "공장 기계·생산설비 (병원·세탁소 등 가게에서 쓰는 기계는 집기비품)",
  tools: "작업용 공구·측정기구 (연구소·영업소의 실험·측정기구는 집기비품)",
  furniture: "사무실·가게의 책상·의자·가전, 의료·세탁 기계 등 집기",
  householdGoods: "가정집의 가구·가전·옷 등 살림살이 (영업용은 집기비품)",
  vehicle: "자동차·오토바이",
  otherTransport: "선박·지게차 등 자동차가 아닌 운반구, 시세를 알 수 없는 자동차",
  inventory: "판매용 상품·원재료 등 재고",
  artwork: "그림·조각·골동품 등 (대량 생산품은 재고자산)",
  valuables: "귀금속·보석 등 귀중품",
  animalPlant: "가축·반려동물·관상수·조경수 (화분은 집기비품·가재도구, 정원은 구축물)",
  forest: "산불 등으로 탄 나무. 산정하기 어려우면 면적 등 피해 규모만 적습니다",
  other: "다른 분류에 없는 물건",
};

const caseCats = (c) => CATEGORIES.filter((cat) => (c.cats ?? []).includes(cat.id) || c.items.some((i) => i.category === cat.id));
const stepHash = (c, key) => `#/case/${c.id}/s/${key}`;
const itemHash = (c, it, page) => `#/case/${c.id}/item/${it.id}${page ? "/" + page : ""}`;
const itemName = (it) => it.label || it.use || it.industry || it.kind || methodOf(it)?.name;
const warnList = (list) => list.map((w) => h("p", { class: "warn" }, "⚠ ", w));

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
  if (i < 0) return swap(stepHash(c, "info"));
  const nxt = steps[i + 1];
  const r = caseResult(c);
  const info = h("div", { class: "navinfo" }, h("span", {}, "총 피해액"), h("strong", {}, `${fmt(r.total)}천원`),
    r.incomplete ? h("small", { class: "warn" }, `입력 중 ${r.incomplete}건 제외`) : null);
  const cat = CAT[key];
  const head = key === "info" ? stepHead(i + 1, steps.length, "언제, 어디서 난 화재인가요?", "주소를 한 번 조회해 두면 건물·가재도구를 입력할 때 자동으로 채워집니다.")
    : key === "pick" ? stepHead(i + 1, steps.length, "무엇이 피해를 입었나요?", "해당하는 것을 모두 고르세요. 고른 것을 하나씩 차례로 묻습니다.")
    : key === "done" ? stepHead(i + 1, steps.length, "산정 결과입니다", "합계를 확인하고 조사서를 출력하세요.")
    : stepHead(i + 1, steps.length, h("span", {}, `${cat.icon} ${cat.name} `, h("span", { class: `tag ${cat.group === "부동산" ? "re" : "mv"}` }, cat.group)), CAT_HELP[cat.id]);
  const body = key === "info" ? infoStep(c) : key === "pick" ? pickStep(c) : key === "done" ? doneStep(c, r) : catStep(c, cat);
  mount(
    h("div", { class: "stickyhead" },
      qbar(c.name || "새 사건", i > 0 ? stepHash(c, steps[i - 1].key) : "#/", closeX()),
      progress(i + 1, steps.length)),
    h("main", { class: "page with-nav" }, head, body, disclaimer()),
    stepNav({
      // 아직 입력한 것이 없는 대상이면 빈 목록 대신 바로 첫 질문으로
      next: nxt && CAT[nxt.key] && !c.items.some((x) => x.category === nxt.key) ? once(() => addItem(c, nxt.key)) : nxt ? stepHash(c, nxt.key) : `#/case/${c.id}/report`,
      nextLabel: nxt ? `다음: ${nxt.label}` : "📄 조사서 보기",
      info,
    }));
}

function infoStep(c) {
  const save = () => store.putCase(c);
  let card = siteCard(c);
  return [
    h("section", { class: "card" },
      field("대상명", h("input", { value: c.name, placeholder: "예: ○○아파트 101동 1203호", oninput: (e) => { c.name = e.target.value; save(); } })),
      field("화재일", h("input", { type: "date", value: c.fireDate, onchange: (e) => {
        c.fireDate = e.target.value; syncSite(c); save();
        if (card) { const now = siteCard(c); card.replaceWith(now); card = now; }
      } })),
      field("주소", h("div", { class: "inrow" }, h("input", { class: "text", value: c.address, placeholder: "도로명주소", oninput: (e) => { c.address = e.target.value; save(); } }),
        h("button", { type: "button", class: "btn", onclick: () => addressSheet(c) }, "🔍 조회"))),
      field("조사자", h("input", { value: c.investigator ?? "", placeholder: "소속·계급·성명 (조사서에 표시)", oninput: (e) => { c.investigator = e.target.value; save(); } })),
      field("메모", h("textarea", { rows: 2, value: c.memo, placeholder: "선택", oninput: (e) => { c.memo = e.target.value; save(); } }))),
    card,
  ];
}

// 계산 초기화: 입력한 피해 항목만 비운다. 대상명·화재일·주소·메모는 그대로.
// 잘못 눌러도 되돌리도록 직전 것 하나를 사건 안에 남겨 두고, 그 현장사진은 다음에 다시 초기화할 때 지운다.
async function resetItems(c) {
  const n = c.items.length, photos = photoTotal(c);
  if (!n || !confirm(`입력한 피해 항목 ${n}건${photos ? `(현장사진 ${photos}장 포함)` : ""}을 모두 비우고 처음부터 다시 계산할까요?\n\n대상명·화재일·주소·메모는 그대로 남습니다.`)) return;
  const old = new Set((c.cleared?.items ?? []).map((it) => it.id));
  c.cleared = { items: c.items, cats: c.cats ?? [] };
  c.items = []; c.cats = [];
  await store.putCase(c);
  if (old.size) await store.deletePhotos((ph) => old.has(ph.itemId), c.id);
  const to = stepHash(c, "pick");
  if (location.hash === to) viewCaseStep(c, "pick"); else go(to);
  toast("계산을 초기화했습니다");
}
async function undoReset(c) {
  Object.assign(c, c.cleared); delete c.cleared;
  syncSite(c);
  await store.putCase(c);
  viewCaseStep(c, "pick");
  toast("초기화 전으로 되돌렸습니다");
}
const resetBtn = (c) => (c.items.length ? h("button", { type: "button", class: "btn", onclick: () => resetItems(c) }, "↺ 계산 초기화") : null);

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
    c.cleared && !c.items.length ? h("section", { class: "card note" }, h("p", {}, `초기화한 피해 항목 ${c.cleared.items.length}건이 있습니다. 새 항목을 넣기 전까지 되돌릴 수 있습니다.`),
      h("button", { type: "button", class: "btn", onclick: () => undoReset(c) }, "되돌리기")) : null,
    ...[["부동산", "부동산 — 건물·설비"], ["동산", "동산 — 물건"]].map(([g, title]) =>
      h("section", { class: "group" }, h("h3", { class: "glabel" }, title), h("div", { class: "catgrid" }, CATEGORIES.filter((x) => x.group === g).map(tile)))),
    sel.size ? null : h("p", { class: "hint center" }, "하나 이상 고르세요. 나중에 이 단계로 돌아와 더 고를 수 있습니다."),
    sel.has("facility") && !sel.has("building") ? h("p", { class: "warn" }, `⚠ ${NEED_BUILDING}`) : null,
    resetBtn(c),
  ];
}

// 제4장 서식 [2]: 부대설비는 건물에 딸린 설비라 건물 피해가 먼저 있어야 한다
const NEED_BUILDING = "부대설비는 건물 피해와 함께 넣어야 합니다. 국가화재정보시스템에도 건물 피해가 없으면 입력할 수 없습니다.";

function itemRow(c, it) {
  const t = tryCalc(c, it);
  return h("li", {}, h("a", { href: itemHash(c, it, "check"), class: "row" },
    h("div", { class: "grow" }, h("strong", {}, itemName(it), it.photoIds?.length ? h("span", { class: "pcount" }, `📷 ${it.photoIds.length}`) : null), h("small", {}, t.ok ? t.res.formula : t.error)),
    h("div", { class: "amt" }, t.ok ? fmt(t.res.amount) : h("span", { class: "badge" }, "입력 필요"),
      t.needsFix ? h("small", { class: "warn" }, "확인") : null)));
}

// 같은 것 하나 더: 값은 그대로, 사진만 빼고
async function copyItem(c, it, page) {
  const cp = { ...structuredClone(it), id: store.newId() };
  delete cp.photoIds; delete cp.draft;
  c.items.splice(c.items.indexOf(it) + 1, 0, cp);
  await store.putCase(c);
  toast("복제했습니다. 다른 점만 고치세요."); go(itemHash(c, cp, page));
}
async function removeItem(c, it) {
  if (!confirm("이 항목을 삭제할까요?")) return;
  c.items = c.items.filter((x) => x !== it);
  await store.putCase(c);
  await store.deletePhotos((ph) => ph.itemId === it.id, c.id);
  go(stepHash(c, it.category));
}

// 같은 대상에 항목 하나 더(집기비품·가재도구처럼 물건이 여럿일 때). 산정방식은 이어 받는다.
async function addItem(c, catId, method) {
  const cat = CAT[catId];
  const it = { id: store.newId(), category: catId, method: method ?? cat.def, label: "" };
  applyDefaults(it);
  c.items.push(it);
  syncSite(c, it);
  markDraft(it);
  await store.putCase(c);
  go(itemHash(c, it, "what"));
}

function catStep(c, cat) {
  const items = c.items.filter((i) => i.category === cat.id);
  const sub = items.reduce((s, it) => { const t = tryCalc(c, it); return s + (t.ok ? t.res.amount : 0); }, 0);
  // 제4장: 용도·구조·경과연수·손해율이 다르면 나눠서 산정한다
  const more = cat.group === "부동산" ? "용도·구조·경과연수·손해율이 다른 부분은 나눠서 하나씩 추가하세요."
    : items.length && methodOf(items.at(-1)).fields.some((f) => f.k === "qty") ? "다른 물건은 하나씩 추가하고, 같은 물건이 여럿이면 '수량'에 넣으세요."
    : "따로 계산할 물건이 더 있으면 하나씩 추가하세요.";
  return [
    cat.id === "facility" && !c.items.some((i) => i.category === "building") ? h("p", { class: "warn" }, `⚠ ${NEED_BUILDING}`) : null,
    items.length ? h("section", { class: "card catsum" },
      h("div", { class: "catsum-head" }, h("span", {}, `${cat.name} ${items.length}건`), h("strong", {}, `${fmt(sub)}천원`)),
      h("ul", { class: "list" }, items.map((it) => itemRow(c, it))))
      : h("div", { class: "empty-cat" }, h("span", { class: "ico" }, cat.icon), h("p", {}, `아직 입력한 ${cat.name} 피해가 없습니다.`)),
    h("button", { class: `btn big${items.length ? " add" : " primary"}`, onclick: once(() => addItem(c, cat.id, items.at(-1)?.method)) }, items.length ? `＋ ${cat.name} 하나 더 추가` : `＋ ${cat.name} 추가`),
    h("p", { class: "hint center" }, items.length ? more : "피해가 없으면 아래 [다음]을 누르세요."),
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
        row(exAmt ? "동산 (예술품·귀중품 빼고 ×1.1)" : "동산 (소계×1.1)", `${fmt(r.movableSubtotal)} → ${fmt(r.movable)}`),
        row("총 피해액", fmt(r.total), "strong")))
      : h("p", { class: "empty" }, "입력한 피해가 없습니다. [피해대상] 단계에서 고르세요."),
    r.checks.length ? h("section", { class: "card" }, h("h2", {}, "확인 사항"), r.checks.map(({ it, w }) =>
      h("p", { class: "warn" }, "⚠ ", h("a", { href: itemHash(c, it, "check") }, [CAT[it.category].name, it.label].filter(Boolean).join(" · ")), `: ${w}`))) : null,
    groups,
    c.items.length ? h("a", { class: "btn big", href: `#/case/${c.id}/entry` }, "📋 국가화재정보시스템 입력용 요약표") : null,
    photoTotal(c) ? h("a", { class: "btn", href: `#/case/${c.id}/photos` }, `📷 현장사진 모아보기 (${photoTotal(c)}장)`) : null,
    resetBtn(c),
    h("button", { type: "button", class: "linkbtn casedel", onclick: () => removeCases([{ c, r }]) }, "사건 삭제"),
  ];
}

function field(label, control, extra) {
  return h("div", { class: "field" }, h("span", { class: "lbl" }, label), control, extra);
}

function applyDefaults(it) {
  const m = methodOf(it);
  for (const f of m.fields) if (f.def != null && it[f.k] == null) it[f.k] = f.def;
  const lf = m.fields.find((f) => f.type === "loss");
  if (it.lossTable && (!lf || lf.table !== it.lossTable || (it.lossOption && !lossOpts(it, lf).some((o) => o.id === it.lossOption)))) { delete it.lossOption; delete it.lossRate; delete it.lossReason; }
  if (lf) it.lossTable = lf.table;
}

// ── 항목 입력: 한 질문씩 (보험 가입 화면처럼) ─────────
// 무엇 → 산정방식 → 칸 하나씩 → 확인. 고르는 질문은 누르면 바로 다음 질문으로 넘어간다.
// 표에서 고르면 채워지는 글자 칸(용도·구조·설비종류·업종)은 따로 묻지 않고 표 질문의 '직접 입력'에 둔다(묻는 말은 forms.js).
const SEG_DESC = { state: { 상: "수량이 많고 고가품 위주", 중: "보통", 하: "수량이 적고 저가품 위주" } };
// 차량(시중매매가): 형식·생산연도는 차를 고르면 채워지므로 따로 묻지 않는다
const CAR_TEXT = new Set(["spec", "year"]);
const isCar = (it) => it.category === "vehicle" && it.method === "market";
const carText = (it) => [it.spec, it.year && `${String(it.year).replace(/년식?$/, "")}년식`].filter(Boolean).join(" · ");
function itemQuestions(c, it) {
  const cat = CAT[it.category], m = methodOf(it);
  const car = isCar(it);
  const many = cat.id === "facility" && c.items.filter((x) => x.category === "building").length > 1; // 제4장: 어느 건물 설비인지 구분
  return [
    { key: "what", label: "무엇", title: cat.id === "vehicle" ? "사진과 설명을 남기세요" : `어떤 ${cat.name} 피해인가요?`, hint: cat.id === "vehicle" ? "비워 두면 다음에 고르는 차 이름이 들어갑니다." : many ? "건물이 여럿이니 어느 건물의 설비인지 함께 적으세요. 예: 101동 전기설비" : CAT_HELP[cat.id] },
    ...(cat.methods.length > 1 ? [{ key: "method", label: "산정방식", title: "어떻게 계산할까요?", hint: "잘 모르겠으면 '추천'을 고르세요." }] : []),
    ...(car ? [{ key: "car", label: "차량·연식", title: "어떤 차인가요?" }] : []),
    ...m.fields.filter((f) => !AUTO_TEXT.has(f.k) && !(car && CAR_TEXT.has(f.k))).map((f) => ({ key: f.k, label: f.label, title: car && f.k === "price" ? "차량 가격을 입력하세요" : questionOf(f), hint: f.type === "loss" ? null : f.hint, field: f })),
    { key: "check", label: "확인", title: "입력한 내용을 확인하세요" },
  ];
}

// 피해단위의 단위는 고른 단가를 따른다. 예: 근거 '… 9천원/㎡' → ㎡
const unitOf = (it, f) => f.unit ?? (f.k === "units" ? /천원\/([^\s,(]+)/.exec(it.source ?? "")?.[1] : undefined);
// 확인 화면에 보일 값
function shownValue(it, f) {
  const v = it[f.k];
  if (f.type === "loss" || f.type === "pct") return it.lossRate != null ? `${it.lossRate}%` : null;
  if (f.type === "quotes") { const q = (it.quotes ?? []).filter((x) => x != null); return q.length ? `견적 ${q.length}건 평균 ${fmt(q.reduce((s, x) => s + x, 0) / q.length)}천원` : null; }
  if (v == null || v === "") return null;
  if (f.source === "facilityRatio") return `${Math.round(v * 100)}%`;
  if (f.source === "houseType") return D.householdGoods.houseType.find((x) => x.id === v)?.name ?? v;
  return typeof v === "number" ? [fmt(v), unitOf(it, f)].filter(Boolean).join(" ") : String(v);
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

// 따로 묻지 않는 질문: 이미 아는 값, 드물게 쓰는 칸, 잔가율을 직접 정했을 때의 경과연수·내용연수
const byRate = (it, k) => it.residualRateOverride != null && (k === "elapsed" || k === "life");
const skipQ = (c, it, q) => known(c, it, q.key) || !!q.field?.opt || byRate(it, q.key);
let advancing; // 고른 표시를 잠깐 보여 준 뒤 넘어가는 중

function viewItemStep(c, itemId, qKey) {
  const it = c.items.find((i) => i.id === itemId);
  if (!it) return swap(stepHash(c, "done"));
  const cat = CAT[it.category];
  const save = () => store.putCase(c);
  const cur = qKey ?? "what";
  const all = itemQuestions(c, it);
  const qs = all.filter((q) => q.key === cur || !skipQ(c, it, q));
  const i = Math.max(0, qs.findIndex((q) => q.key === cur));
  const q = qs[i];
  const back = stepHash(c, it.category);
  // 산정방식을 바꾸면 질문 목록이 달라지므로 넘어갈 때 다시 계산한다
  const nextHash = () => { const now = itemQuestions(c, it); const k = now.findIndex((x) => x.key === q.key); const n = k < 0 ? null : now.slice(k + 1).find((x) => !skipQ(c, it, x)); return n ? itemHash(c, it, n.key) : back; };
  // 연달아 눌러도, 그사이 다른 화면으로 갔어도 한 번만 넘어간다
  const advance = () => { const from = seq; clearTimeout(advancing); advancing = setTimeout(() => { if (from === seq) go(nextHash()); }, 160); };

  const info = h("div", { class: "navinfo" });
  const drawInfo = () => {
    const t = tryCalc(c, it);
    info.replaceChildren(...[h("span", {}, "예상 총 피해액"), h("strong", {}, `${fmt(caseResult(c).total)}천원`),
      h("small", { class: "itemamt" }, t.ok ? `이 항목 ${fmt(t.res.amount)}천원` : "이 항목 계산 전"),
      t.ok && t.warnings.length ? h("small", { class: "warn" }, `⚠ 확인 ${t.warnings.length}`) : null].filter(Boolean));
  };
  const onChange = () => { save(); drawInfo(); };
  const again = () => { const y = window.scrollY; viewItemStep(c, itemId, q.key); window.scrollTo(0, y); };

  const body = q.key === "what" ? whatQ(c, it, save)
    : q.key === "method" ? methodQ(c, it, save, advance)
    : q.key === "car" ? carQ(c, it, onChange, again, advance)
    : q.key === "check" ? checkPage(c, it, all)
    : fieldQ(c, it, q.field, onChange, again, advance);
  const last = i === qs.length - 1;
  mount(
    h("div", { class: "stickyhead" },
      qbar(`${cat.icon} ${it.label || cat.name}`, i > 0 ? itemHash(c, it, qs[i - 1].key) : back, h("a", { class: "mini", href: itemHash(c, it, "all") }, "한 번에 입력")),
      progress(i + 1, qs.length)),
    h("main", { class: "page with-nav q" }, stepHead(i + 1, qs.length, q.title, q.hint), body, last ? disclaimer() : null),
    stepNav({ next: last ? back : () => go(nextHash()), nextLabel: last ? `저장 · ${cat.name} 목록으로` : "다음", info }));
  drawInfo();
}

const SITE_CATS = new Set(["building", "facility", "householdGoods"]);
let siteOpen = null; // 항목 화면에서 조회했으면 동·호를 고르도록 펼쳐 둔다
function siteBox(c, it) {
  if (!SITE_CATS.has(it.category)) return null;
  if (!c.site) return h("section", { class: "card" }, h("button", { type: "button", class: "btn", onclick: () => { siteOpen = c.id; addressSheet(c); } }, "🏢 주소로 자동 채우기"),
    h("small", { class: "hint" }, "한 번 조회하면 건물·부대설비·가재도구에 함께 적용됩니다."));
  const t = siteTitle(c.site), u = c.site.unit;
  return h("details", { class: "manual", open: siteOpen === c.id ? true : null, ontoggle: (e) => { siteOpen = e.currentTarget.open ? c.id : null; } },
    h("summary", {}, `🏢 주소 조회값: ${u ? [u.dongNm, u.hoNm].filter(Boolean).join(" ") : t?.dongNm || t?.bldNm || c.site.juso.roadAddr}`), siteCard(c));
}
function whatQ(c, it, save) {
  return [
    field("설명(품명·위치)", h("input", { class: "bigin", value: it.label, placeholder: whatEx(it), oninput: (e) => { it.label = e.target.value; save(); } }),
      h("small", { class: "hint" }, "조사서에 적힐 이름입니다. 비워 두어도 됩니다.")),
    siteBox(c, it),
    photoStrip(c, it, save),
  ];
}

function methodQ(c, it, save, advance) {
  const cat = CAT[it.category];
  return h("div", { class: "opts" }, cat.methods.map((m) => h("button", { type: "button", class: `opt${m.id === it.method ? " on" : ""}`, onclick: (e) => {
    if (m.id !== it.method) { changeMethod(it, m.id, cat.methods); applyDefaults(it); syncSite(c, it); save(); }
    markOn(e.currentTarget); advance();
  } }, h("strong", {}, m.name, m.id === cat.def ? h("span", { class: "rec" }, "추천") : null), h("small", {}, m.desc))));
}

function fieldQ(c, it, f, onChange, again, advance) {
  if (f.type === "loss") return lossQ(it, f, onChange, again, advance);
  if (f.type === "select" || f.type === "seg") {
    const opts = f.type === "seg" ? f.options.map((o) => ({ v: o, t: o, d: SEG_DESC[f.k]?.[o] }))
      : f.source === "facilityRatio" ? D.facilityRatio.levels.map((l) => ({ v: l.ratio, t: RATIO_KIND[l.ratio], d: `재설비비율 ${Math.round(l.ratio * 100)}%${l.desc ? ` · ${l.desc}` : ""}` }))
      : D.householdGoods.houseType.map((x) => ({ v: x.id, t: x.name }));
    return [
      autoHint(it, f.k),
      h("div", { class: "opts" }, opts.map((o) => h("button", { type: "button", class: `opt${it[f.k] === o.v ? " on" : ""}`, onclick: (e) => {
        it[f.k] = o.v; onChange(); markOn(e.currentTarget); advance();
      } }, h("strong", {}, o.t), o.d ? h("small", {}, o.d) : null))),
      f.source === "facilityRatio" ? h("small", { class: "hint" }, "기본 전기설비(전등·전열)만 있으면 산정하지 않습니다.") : null,
    ];
  }
  if (isPick(f)) return pickerQ(c, it, f, onChange, again, advance);
  const box = h("div", { class: "fields" });
  const rerender = () => box.replaceChildren(...renderFields(c, it, onChange, rerender, new Set([f.k])).filter(Boolean));
  rerender();
  return box;
}

// 표에서 고르는 질문: 표를 화면 안에 펼쳐 분류 → 행 순서로 고른다. 고르면 다음 질문으로.
function pickerQ(c, it, f, onChange, again, advance) {
  const choose = (p) => { Object.assign(it, p); if (p.life != null && f.k !== "life") it.pickedLife = p.life; onChange(); advance(); };
  const has = it[f.k] != null;
  const chooser = h("div", { class: "inpick" });
  const autoKeys = f.k === "life" ? [] : methodOf(it).fields.filter((x) => AUTO_TEXT.has(x.k)).map((x) => x.k);
  const manual = h("div", { class: "fields" });
  const drawManual = () => manual.replaceChildren(...renderFields(c, it, onChange, drawManual, new Set([f.k, ...autoKeys]), { noPicker: true }).filter(Boolean));
  drawManual();
  const tb = tableOfPicker(f.picker);
  const showChooser = () => { chooser.hidden = false; openPicker(f.picker, c, it, choose, { into: chooser }); };
  const picked = has ? h("section", { class: "card picked" },
    h("small", {}, "지금 값"), h("strong", {}, `${fmt(it[f.k])} ${f.unit ?? ""}`.trim()),
    it[sourceKey(f)] ? h("small", { class: "src" }, `📖 ${it[sourceKey(f)]}`) : null,
    h("button", { type: "button", class: "btn", onclick: (e) => { e.currentTarget.remove(); showChooser(); } }, "다시 고르기")) : null;
  if (has) chooser.hidden = true; else showChooser();
  return [
    picked, chooser,
    tb ? h("button", { type: "button", class: "btn", onclick: () => shopSheet(c, it, tb, (p) => { Object.assign(it, p); onChange(); again(); }) }, "🛒 표에 없어요 · 쇼핑 검색") : null,
    h("details", { class: "manual", open: has && !it[sourceKey(f)] ? true : null }, h("summary", {}, "✏️ 직접 입력"), manual),
  ];
}

// 이 산정방식에서 고를 수 있는 손해율
const lossOpts = (it, f) => D.lossRate[f.table].options.filter((o) => !o.methods || o.methods.includes(it.method));
const lossPct = (o) => (o.value == null ? "직접" : `${o.value}%`);
// 고른 손해율을 범위 안에서 고치는 칸. 표에 값이 없는 항목(가재도구 비율)은 여기에 직접 넣는다
function lossAdjust(it, sel, onChange) {
  const own = sel.value == null;
  return [
    field(own ? "손해율" : "조정 손해율", h("div", { class: "inrow" }, h("input", { type: "number", min: sel.min, max: sel.max, step: 1, value: it.lossRate ?? "",
      oninput: (e) => { it.lossRate = numOf(e.target.value); onChange(); } }), h("span", { class: "unit" }, "%"))),
    field(own ? "정한 근거" : "조정 사유", h("input", { value: it.lossReason ?? "", placeholder: own ? "예: 전체 40점 중 12점" : "기본값과 다르면 필수", oninput: (e) => { it.lossReason = e.target.value; onChange(); } })),
  ];
}
function lossQ(it, f, onChange, again, advance) {
  const t = D.lossRate[f.table], opts = lossOpts(it, f);
  const sel = opts.find((o) => o.id === it.lossOption);
  return [
    h("p", { class: "hint" }, `${t.table} — 피해 상황에 가장 가까운 것을 고르세요.`),
    h("div", { class: "opts" }, opts.map((o) => h("button", { type: "button", class: `opt lossopt${o.id === it.lossOption ? " on" : ""}`, onclick: (e) => {
      it.lossOption = o.id; it.lossRate = o.value ?? undefined; delete it.lossReason; // 누르면 그 상황의 기본 손해율로(조정은 이 화면 아래에서)
      onChange();
      if (o.value == null) { again(); const i = document.querySelector(".adjust1 input"); i.focus(); return i.scrollIntoView({ block: "center" }); } // 직접 넣는 항목은 이 화면에 머문다
      markOn(e.currentTarget); advance();
    } }, h("span", { class: "pct" }, lossPct(o), o.min === o.max ? null : h("small", {}, `${o.min}~${o.max}`)), h("span", {}, o.desc), o.note ? h("small", {}, o.note) : null))),
    sel && sel.min !== sel.max ? h("section", { class: "card adjust1" },
      h("small", { class: "hint" }, sel.value == null ? "가재도구 전체에서 몇 %인지 넣고, 그렇게 정한 근거를 적으세요." : `고른 손해율은 ${sel.min}~${sel.max}% 사이에서 조정할 수 있습니다. 기본값과 다르면 사유를 적으세요.`),
      lossAdjust(it, sel, onChange)) : null,
  ];
}

function checkPage(c, it, qs) {
  const t = tryCalc(c, it), full = activeItem(it);
  const m = methodOf(it);
  const fix = t.ok ? null : qs.find((q) => q.key === t.key);
  const row = (key, label, value, miss) => h("li", {}, h("a", { class: "row sumrow", href: itemHash(c, it, key) },
    h("div", { class: "grow" }, h("small", {}, label), h("strong", { class: miss ? "miss" : null }, value)), h("span", { class: "edit" }, "수정")));
  const summary = h("ul", { class: "list" },
    row("what", "무엇", it.label || "(설명 없음)"),
    qs.some((q) => q.key === "method") ? row("method", "산정방식", m.name) : null,
    isCar(it) ? row("car", "차량·연식", carText(it) || "미입력", !carText(it)) : null,
    qs.filter((q) => q.field).map((q) => {
      if (byRate(it, q.key)) return q.key === "elapsed" ? row("elapsed", "잔가율(직접 정함)", `${it.residualRateOverride}% — ${it.overrideReason ?? ""}`) : null;
      const v = shownValue(full, q.field);
      if (q.field.opt) return row(q.key, q.field.label, v ?? "없음");
      const free = q.field.type === "text" || q.field.blank;
      const src = isPick(q.field) && q.key !== "life" ? [it.use, it.struct, it.kind, it.industry].filter(Boolean).join(" · ") : "";
      return row(q.key, q.field.label + (isAuto(it, q.key) ? " · 🏢 주소 조회값" : known(c, it, q.key) ? it.category === "facility" && it.pickedLife ? " · 📖 단가와 함께 가져옴" : " · 📖 표에서 가져옴" : ""), v == null ? (free ? "(비움)" : "미입력") : src ? `${v} (${src})` : v, v == null && !free);
    }));
  return [
    t.ok
      ? h("section", { class: "card rescard" }, h("small", {}, "이 항목 피해액"), h("div", { class: "big-amt" }, fmt(t.res.amount), h("span", {}, "천원")),
          h("p", { class: "formula" }, t.res.formula), warnList(t.warnings),
          kindOf(it) === "간이평가" ? h("p", { class: "hint" }, "간이평가는 실제 피해액과 차이가 크면 쓸 수 없습니다. '산정방식'을 바꿔 비교해 보세요.") : null) // 제2장 제6절 1
      : h("section", { class: "card rescard bad" }, h("p", { class: "need" }, t.error),
          fix ? h("a", { class: "btn primary", href: itemHash(c, it, fix.key) }, `'${fix.label}' 채우러 가기 ›`) : null),
    qs.some((q) => q.field && known(c, it, q.key)) ? h("p", { class: "hint" }, "🏢·📖 표시는 묻지 않고 채운 값입니다. 다르면 눌러서 고치세요.") : null,
    summary,
    photoStrip(c, it, () => store.putCase(c)),
    field("산출과정 메모", h("textarea", { rows: 3, value: it.note ?? "", placeholder: noteEx(it), oninput: (e) => { it.note = e.target.value; store.putCase(c); } }),
      h("small", { class: "hint" }, "조사서의 산출과정에 그대로 들어갑니다. 단가·잔가율·손해율 근거는 자동으로 적힙니다.")),
    h("button", { class: "btn big add", onclick: once(() => addItem(c, it.category, it.method)) }, `＋ ${CAT[it.category].name} 하나 더 추가`),
    h("div", { class: "actions two" },
      h("button", { class: "btn", onclick: once(() => copyItem(c, it, "what")) }, "복제 (같은 것 하나 더)"),
      h("button", { class: "btn danger", onclick: () => removeItem(c, it) }, "삭제")),
  ];
}

// ── 항목 입력: 한 화면 보기(익숙한 사용자용) ──────────
function viewItemAll(c, itemId) {
  const it = c.items.find((i) => i.id === itemId);
  if (!it) return swap(stepHash(c, "done"));
  const cat = CAT[it.category];
  const save = () => store.putCase(c);
  const fieldsBox = h("div", { class: "fields" });
  const resultBox = h("section", { class: "result" });

  const refresh = () => {
    const t = tryCalc(c, it);
    resultBox.replaceChildren(
      t.ok
        ? h("div", {}, h("div", { class: "big-amt" }, `${fmt(t.res.amount)}`, h("span", {}, "천원")),
            h("p", { class: "formula" }, t.res.formula), warnList(t.warnings))
        : h("p", { class: "need" }, t.error));
  };
  const onChange = () => { save(); refresh(); };
  const rerender = () => { const y = window.scrollY; fieldsBox.replaceChildren(...renderFields(c, it, onChange, rerender).filter(Boolean)); refresh(); window.scrollTo(0, y); };

  const methods = h("div", { class: "chips" }, cat.methods.map((m) =>
    h("button", { class: `chip ${m.id === it.method ? "on" : ""}`, onclick: () => {
      changeMethod(it, m.id, cat.methods); applyDefaults(it); syncSite(c, it); save();
      methods.querySelectorAll(".chip").forEach((b, i) => b.classList.toggle("on", cat.methods[i].id === m.id));
      desc.textContent = m.desc; rerender();
    } }, m.name)));
  const desc = h("p", { class: "desc" }, methodOf(it).desc);

  mount(
    topbar(`${cat.icon} ${cat.name}`, { hash: stepHash(c, it.category), label: cat.name }, h("a", { class: "mini", href: itemHash(c, it, "what") }, "하나씩 입력")),
    h("main", { class: "page with-result" },
      field("설명(품명·위치)", h("input", { value: it.label, placeholder: whatEx(it), oninput: (e) => { it.label = e.target.value; save(); } })),
      photoStrip(c, it, save),
      h("div", { class: "lbl" }, "산정방식"), methods, desc,
      fieldsBox,
      field("산출과정 메모", h("textarea", { rows: 3, value: it.note ?? "", placeholder: noteEx(it), oninput: (e) => { it.note = e.target.value; save(); } }),
        h("small", { class: "hint" }, "조사서의 산출과정에 그대로 들어갑니다. 단가·잔가율·손해율 근거는 자동으로 적힙니다.")),
      h("div", { class: "actions" },
        h("button", { class: "btn", onclick: once(() => copyItem(c, it, "all")) }, "복제"),
        h("button", { class: "btn danger", onclick: () => removeItem(c, it) }, "삭제"),
        h("button", { class: "btn primary", onclick: () => go(stepHash(c, it.category)) }, "완료")),
      disclaimer()),
    resultBox);
  rerender();
}

const numOf = (v, int) => { const s = String(v ?? "").normalize("NFKC").replace(/,/g, ""), n = int ? parseInt(s, 10) : parseFloat(s); return Number.isNaN(n) ? undefined : n; };

function renderFields(c, it, onChange, rerender, only, { noPicker = false } = {}) {
  const m = methodOf(it);
  const patch = (p) => { Object.assign(it, p); onChange(); rerender(); };
  const override = it.residualRateOverride != null && (!only || only.has("elapsed")) ? h("div", { class: "card note" },
    h("strong", {}, `잔가율 ${it.residualRateOverride}% 직접 적용`), h("small", {}, it.overrideReason ?? ""),
    h("small", { class: "hint" }, "경과연수·내용연수 대신 이 잔가율로 계산합니다."),
    h("button", { type: "button", class: "btn small", onclick: () => patch(releaseRate(it)) }, "해제")) : null;
  return [override, ...m.fields.filter((f) => !only || only.has(f.k)).map((f) => {
    if (f.type === "loss") return lossField(it, f, onChange, rerender);
    if (f.type === "text")
      return field(f.label, h("input", { value: it[f.k] ?? "", oninput: (e) => { it[f.k] = e.target.value || undefined; onChange(); } }),
        f.hint ? h("small", { class: "hint" }, f.hint) : null);
    if (f.type === "quotes") return quotesField(it, f, onChange, rerender, !only);
    if (f.type === "select") {
      const opts = f.source === "facilityRatio"
        ? D.facilityRatio.levels.map((l) => ({ v: l.ratio, t: `${Math.round(l.ratio * 100)}% — ${RATIO_KIND[l.ratio]}` }))
        : D.householdGoods.houseType.map((x) => ({ v: x.id, t: x.name }));
      const sel = h("select", { onchange: (e) => { const o = opts[e.target.selectedIndex - 1]; it[f.k] = o?.v; onChange(); } },
        h("option", { value: "" }, "선택하세요"), opts.map((o) => h("option", { selected: it[f.k] === o.v }, o.t)));
      return field(f.label, sel, f.source === "facilityRatio" ? h("small", { class: "hint" }, "기본 전기설비(전등·전열)만 있으면 산정하지 않음") : autoHint(it, f.k));
    }
    if (f.type === "seg")
      return field(f.label, h("div", { class: "seg" }, f.options.map((o) =>
        h("button", { type: "button", class: it[f.k] === o ? "on" : "", onclick: () => patch({ [f.k]: o }) }, o))));
    // 숫자·문자 입력
    const isInt = f.type === "int";
    const hint = autoHint(it, f.k), unit = unitOf(it, f);
    const sk = sourceKey(f), srcText = () => (it[sk] ? `📖 ${it[sk]}` : ""), srcEl = sk ? h("small", { class: "src", hidden: !it[sk] }, srcText()) : null;
    const input = h("input", {
      type: "text", inputMode: isInt ? "numeric" : "decimal", value: it[f.k] ?? "", placeholder: unit ?? "",
      oninput: (e) => { const v = numOf(e.target.value, isInt); if (sk) { editValue(it, f.k, v); srcEl.replaceChildren(srcText()); srcEl.hidden = !it[sk]; } else it[f.k] = v; if (f.k === "elapsed") delete it.elapsedNote; if (hint) hint.hidden = !isAuto(it, f.k); onChange(); },
    });
    const btns = h("div", { class: "fbtns" },
      f.picker && !noPicker ? h("button", { type: "button", class: "btn small", onclick: () => openPicker(f.picker, c, it, f.k === "life" && f.picker !== "businessLife" ? (p) => patch(lifeOnly(it, p, mainOf(m, f))) : patch) }, f.k === "life" ? "📖 표에서 내용연수 고르기" : "📖 표에서 고르기") : null,
      f.k !== "life" && tableOfPicker(f.picker) && !noPicker ? h("button", { type: "button", class: "btn small", onclick: () => shopSheet(c, it, tableOfPicker(f.picker), patch) }, "🛒 표에 없음·쇼핑 검색") : null,
      f.helper === "elapsed" ? h("button", { type: "button", class: "btn small", onclick: () => elapsedHelper(c, it, patch) }, "날짜로 계산") : null,
      f.helper === "elapsed" && it.category === "building" && it.method === "standard"
        ? h("button", { type: "button", class: "btn small", onclick: () => compositeHelper(it, patch) }, "복합구조 잔가율") : null,
      f.helper === "elapsed" && SPECIAL[it.category] && ["replacement", "individual"].includes(it.method)
        ? h("button", { type: "button", class: "btn small", onclick: () => specialHelper(it, patch) }, SPECIAL[it.category]) : null,
      f.k === "areaM2" ? areaHelp(c, it) : null,
      f.k === "priceManwon" && c.site && !c.site.price ? h("button", { type: "button", class: "btn small", onclick: async (e) => {
        const b = e.currentTarget; b.disabled = true; b.textContent = "실거래가 조회 중…";
        try { const s = structuredClone(c.site); await fetchPrice(s, c.fireDate); await saveSite(c, (x) => { x.site = s; }); }
        catch (err) { toast(err.message); b.disabled = false; b.textContent = "🏢 실거래가로 찾기"; }
      } }, "🏢 실거래가로 찾기") : null);
    if (f.helper === "vehicle") {
      const under = h("div", { class: "vbox" });
      const draw = () => under.replaceChildren(...vehicleBox(c, it, patch, !!only), it.price != null && !isTaxPrice(it) ? priceSourceBox(it, onChange, draw) : "");
      input.addEventListener("input", draw); draw();
      return field(f.label, h("div", { class: "inrow" }, input, h("span", { class: "unit" }, f.unit)), [f.hint && !only ? h("small", { class: "hint" }, f.hint) : null, under]);
    }
    return field(f.label, h("div", { class: "inrow" }, input, unit ? h("span", { class: "unit" }, unit) : null),
      [hint, f.hint && !only ? h("small", { class: "hint" }, f.hint) : null, srcEl, btns,
        isPriceField(f) ? priceSourceBox(it, onChange, rerender) : null]);
  })];
}
// 주소 조회로 채운 칸 표시 — 고치면 사라진다
const autoHint = (it, k) => (isAuto(it, k) ? h("small", { class: "src auto" }, `🏢 주소 조회로 채운 값 — ${it.auto[k].why}. 다르면 고치세요.`)
  : k === "elapsed" && it.elapsedNote ? h("small", { class: "src" }, `📅 ${it.elapsedNote}`) : null);
// 집 면적 칸 아래: 조회한 건물에 맞는 방법 하나만 보인다
function areaHelp(c, it) {
  const t = siteTitle(c.site);
  if (!t || wholeHouseArea(t)) return null;
  if (houseTypeOf(t) === "detached") return h("small", { class: "hint" }, `${t.totArea ? `건물 전체는 ${fmt(t.totArea)}㎡입니다. ` : ""}그 집이 쓰는 면적만 넣으세요.`);
  return h("button", { type: "button", class: `btn${it.areaM2 == null && isMultiHome(t) ? " primary" : " small"}`, onclick: () => unitSheet(c, it) }, "🏢 동·호로 면적 찾기");
}
// 재구입비 칸(근거 종류·조회일을 적는 칸)
const isPriceField = (f) => f.k === "replacementCost" || (f.k === "price" && /재구입/.test(f.label));

// 자동차 금액 칸 아래: 보험개발원에서 조회해 넣으라는 안내와 바로가기. 단계별 화면이면(steps) 차 고르기는 앞 질문에 있다
function vehicleBox(c, it, patch, steps) {
  return [
    isTaxPrice(it) ? h("p", { class: "warn" }, "⚠ 세금 기준 금액입니다. 실제 시세와 다를 수 있으니 나중에 조회한 가격으로 고치세요.") : null,
    !isTaxPrice(it) && priceLooksOff(it.price, it.refPrice) ? h("p", { class: "warn" }, "⚠ 금액이 보통보다 많이 크거나 작습니다. 천원 단위가 맞는지 확인하세요.") : null,
    h("div", { class: "card note" }, h("strong", {}, "보험개발원에서 가격을 조회해서 입력하세요."),
      h("div", { class: "actions two" }, VEHICLE_LINKS.map((l) => h("a", { class: "btn", href: l.url, target: "_blank", rel: "noopener noreferrer" }, `${l.name} ↗`))),
      it.refPrice && !isTaxPrice(it) ? h("small", { class: "hint" }, "보험개발원 조회 횟수를 다 썼다면") : null,
      it.refPrice && !isTaxPrice(it) ? h("button", { type: "button", class: "btn small", onclick: () => {
        if (it.price == null || confirm(`넣어 둔 금액 ${fmt(it.price)}천원을 세금 기준 금액 ${fmt(it.refPrice)}천원으로 바꿀까요?`)) patch({ price: it.refPrice, vref: { amount: it.refPrice, text: it.refText }, priceSourceType: undefined, priceDate: undefined });
      } }, `세금 기준 금액 넣기 (${fmt(it.refPrice)}천원)`) : null),
    steps ? null : h("button", { type: "button", class: "btn small", onclick: () => { let close; close = sheetWin({ title: "차 고르기", full: true }, carPicker(c, it, (p) => { close(); patch(p); })); } }, "🚗 차 고르기"),
  ].filter(Boolean);
}

// 차량 질문: 차 → 연식 → 그 연식의 모델
function carQ(c, it, onChange, again, advance) {
  const box = h("div", { class: "vsheet" });
  const pick = () => box.replaceChildren(carPicker(c, it, (p) => { Object.assign(it, p); onChange(); advance(); }));
  if (carText(it)) box.replaceChildren(h("section", { class: "card picked" }, h("small", {}, "고른 차"), h("strong", {}, carText(it)), h("button", { type: "button", class: "btn", onclick: pick }, "다시 고르기")));
  else pick();
  const manual = h("div", { class: "fields" });
  manual.replaceChildren(...renderFields(c, it, onChange, again, CAR_TEXT).filter(Boolean));
  return [box, h("details", { class: "manual" }, h("summary", {}, "✏️ 목록에 없어요 · 직접 입력"), manual)];
}

let vehicleList; // 10만 행이라 한 번만 편다
function carPicker(c, it, onPick) {
  const box = h("div", { class: "vsheet" }, h("p", { class: "hint" }, "차량 자료를 여는 중…"));
  const atYear = yearOf(c.fireDate) ?? yearOf(today());
  const st = { q: "", maker: null, search: "", type: null };
  let d;
  const show = (...kids) => { box.replaceChildren(...kids.flat().filter(Boolean)); };
  const back = (label, fn) => h("button", { type: "button", class: "btn small backcat", onclick: fn }, `‹ ${label}`);
  // 차를 정했다: 이름·연식만 넣고 금액은 조사자가 조회해 넣는다. refPrice(세금 기준 금액)는 단위 실수를 알리고, 조회할 수 없을 때 단추를 눌러 넣는 예비 금액이다
  const take = (car, name, year) => {
    const r = car.base != null ? standardPrice(d, car, { year, atYear }) : null;
    const p = { spec: name, year: String(year), label: !it.label || it.label === it.spec || it.label === it.vref?.label ? name : it.label, vref: undefined,
      refPrice: r?.amount, refText: r ? `${name}, ${year}년식: 새 차 기준가격 ${fmt(car.base)}천원 × 잔가율 ${fmt(Math.round(r.rate * 1000) / 10)}% (자가용, ${d.year}년 표)` : undefined };
    const changed = name !== it.spec || p.year !== String(it.year);
    if (isTaxPrice(it) || (it.price != null && changed && confirm(`차를 바꿨습니다. 넣어 둔 금액 ${fmt(it.price)}천원을 지울까요?`))) Object.assign(p, { price: undefined, priceSourceType: undefined, priceDate: undefined });
    onPick(p);
  };
  const cars = () => {
    const out = h("div", { class: "cargrid" });
    const draw = () => {
      const q = norm(st.q);
      const hits = MODELS.filter((m) => (!st.maker || m.maker === st.maker) && (!q || norm(m.name + " " + m.find + " " + m.gens.map((g) => g[0]).join(" ")).includes(q)));
      out.replaceChildren(...hits.map((m) => h("button", { type: "button", class: "btn", onclick: () => years(m) }, m.name)), hits.length ? "" : h("p", { class: "empty" }, "이 목록에는 없습니다. 위의 🔍 단추로 찾아보세요."));
    };
    show(h("input", { type: "search", class: "search", value: st.q, placeholder: "차 이름 (예: 쏘나타, 포터)", "aria-label": "차 이름", oninput: (e) => { st.q = e.target.value; draw(); } }),
      h("div", { class: "chips" }, [null, ...MAKERS].map((m) => h("button", { type: "button", class: `chip${st.maker === m ? " on" : ""}`, onclick: () => { st.maker = m; cars(); } }, m ?? "전체"))),
      h("button", { type: "button", class: "btn small", onclick: () => { st.search = st.q; search(); } }, "🔍 수입차·특장차·오토바이 / 형식 번호로 찾기"), out);
    draw();
  };
  const years = (m) => show(back("차 다시 고르기", cars), h("strong", {}, m.name), h("p", { class: "lbl" }, "몇 년식인가요?"),
    h("div", { class: "yeargrid" }, yearsOf(m, atYear).map((y) => h("button", { type: "button", class: "btn", onclick: () => gens(m, y) }, String(y)))),
    h("p", { class: "hint" }, "자동차등록증의 '최초등록일'이나 '연식'을 보세요."));
  const gens = (m, y) => {
    const list = modelsOf(vehicleList, m, y);
    show(back("연식 다시 고르기", () => years(m)), h("strong", {}, `${m.name} · ${y}년식`), h("p", { class: "lbl" }, "어떤 모델인가요?"),
      h("div", { class: "opts" }, list.map((g) => h("button", { type: "button", class: "opt", onclick: () => take(g, g.name, y) }, h("strong", {}, g.name), h("small", {}, `${g.span.replace("~", "년~")}${g.span.endsWith("~") ? "" : "년"} 판매`)))),
      h("button", { type: "button", class: "btn", onclick: () => { st.search = m.name.replace(/ |\(.*|·.*/g, ""); search(y, () => gens(m, y)); } }, "세부 등급 고르기"));
  };
  const full = (x) => [x.maker, x.name, x.code ? `(형식 ${x.code})` : ""].filter(Boolean).join(" ");
  const search = (y, prev = cars) => {
    const out = h("div");
    const draw = () => { const hits = searchVehicles(vehicleList, st.search, st.type);
      out.replaceChildren(h("small", { class: "hint" }, st.search.trim().length < 2 ? "두 글자 이상 넣으세요." : `${fmt(hits.length)}건${hits.length > 50 ? " 중 50건 표시 — 등급·배기량을 더 넣으세요" : ""}`),
        h("ul", { class: "list pick" }, hits.slice(0, 50).map((x) => pickRow(x.name || x.code, `${x.type} · ${x.maker}${x.code && x.name ? ` · 형식 ${x.code}` : ""}`, () => detail(x, y ?? yearOf(x.name), () => search(y, prev)))))); };
    show(back("뒤로", prev), h("input", { type: "search", class: "search", value: st.search, placeholder: "예: 벤츠 E220 · 쏘나타 2.0 프리미엄 · 형식 번호", "aria-label": "차량 찾기", oninput: (e) => { st.search = e.target.value; draw(); } }),
      h("div", { class: "seg wrap" }, [null, "승용", "승합", "화물", "이륜"].map((t) => h("button", { type: "button", class: st.type === t ? "on" : "", onclick: () => { st.type = t; search(y, prev); } }, t ?? "전체"))),
      h("p", { class: "hint" }, "자동차등록증의 '형식'을 넣으면 가장 정확합니다."), out);
    draw();
  };
  const detail = (x, y, prev) => {
    let year = y;
    const out = h("div");
    const draw = () => out.replaceChildren(year >= 1950 && year <= atYear
      ? h("button", { type: "button", class: "btn primary big", onclick: () => take(x, full(x), year) }, "이 차로 넣기")
      : h("p", { class: "hint" }, year > atYear ? "연식이 화재 연도보다 늦습니다." : "연식 네 자리를 넣으세요. 예: 2020"));
    show(back("뒤로", prev), h("strong", {}, full(x)),
      field("연식", h("input", { type: "text", inputMode: "numeric", value: year ?? "", placeholder: "예: 2020", oninput: (e) => { year = yearOf(e.target.value); draw(); } })),
      out);
    draw();
  };
  table("vehiclePrice").then((t) => { d = t; vehicleList ??= flattenVehicles(t); cars(); }, (e) => show(h("p", { class: "need" }, e.message)));
  return box;
}

// 재구입비·시세 근거 종류·조회일 — 조사서에 적힌다
function priceSourceBox(it, onChange, rerender) {
  return h("div", { class: "psrc" },
    h("small", { class: "hint" }, it.category === "vehicle" ? "어디서 확인한 시세인가요?" : `${newCostName(it.category)} 근거`),
    h("div", { class: "seg wrap" }, (it.category === "vehicle" ? VEHICLE_SOURCES : PRICE_SOURCES).map((t) => h("button", { type: "button", class: it.priceSourceType === t ? "on" : "",
      onclick: () => { it.priceSourceType = it.priceSourceType === t ? undefined : t; if (it.priceSourceType && !it.priceDate) it.priceDate = today(); onChange(); rerender(); } }, t))),
    it.priceSourceType ? h("label", { class: "inrow" }, h("small", { class: "hint" }, "조회일"),
      h("input", { type: "date", value: it.priceDate ?? "", onchange: (e) => { it.priceDate = e.target.value || undefined; onChange(); } })) : null);
}
// 표에서 고르는 칸의 근거가 적히는 곳
const sourceKey = (f) => (f.k === "life" ? "lifeSource" : isPick(f) || (f.picker && f.k === "replacementCost") ? "source" : null);
const mainOf = (m, f) => m.fields.find((x) => x.k !== "life" && x.picker === f.picker && isPick(x))?.k;

function lossField(it, f, onChange, rerender) {
  const opts = lossOpts(it, f);
  const sel = opts.find((o) => o.id === it.lossOption);
  return h("fieldset", { class: "loss" },
    h("legend", {}, `손해율 (${D.lossRate[f.table].table})`),
    opts.map((o) => h("button", { type: "button", class: `lossopt ${o.id === it.lossOption ? "on" : ""}`, onclick: () => {
      it.lossOption = o.id; it.lossRate = o.value ?? undefined; delete it.lossReason; onChange(); rerender();
    } }, h("span", { class: "pct" }, o.min === o.max ? lossPct(o) : `${lossPct(o)} (${o.min}~${o.max})`), h("span", {}, o.desc), o.note ? h("small", {}, o.note) : null)),
    sel && sel.min !== sel.max ? h("div", { class: "adjust" }, lossAdjust(it, sel, onChange)) : null);
}

function quotesField(it, f, onChange, rerender, showHint) {
  if (!Array.isArray(it.quotes)) it.quotes = it.repairCost != null ? [it.repairCost] : [];
  const list = it.quotes.length ? it.quotes : [undefined];
  const avg = h("small", { class: "hint" });
  const draw = () => { const q = it.quotes.filter((x) => x != null); avg.textContent = [q.length ? `평균 ${fmt(q.reduce((s, x) => s + x, 0) / q.length)}천원` : null, showHint ? f.hint : null].filter(Boolean).join(" · "); };
  draw();
  return field(f.label, h("div", { class: "quotes" },
    list.map((q, i) => h("div", { class: "inrow" },
      h("input", { type: "text", inputMode: "decimal", value: q ?? "", placeholder: `견적 ${i + 1}`, oninput: (e) => {
        it.quotes[i] = numOf(e.target.value); draw(); onChange();
      } }), h("span", { class: "unit" }, "천원"))),
    h("button", { type: "button", class: "btn small", onclick: () => { it.quotes.push(undefined); rerender(); } }, "+ 견적 추가")),
    avg);
}

// ── 화재피해 조사서(재산) ──────────────────────────────
function reportOf(c) {
  const sum = caseResult(c), entries = sum.done.map(({ t }) => ({ it: t.item, r: t.res }));
  return { entries, sum, rep: buildReport(c, entries, sum, D, { incomplete: sum.incomplete }) };
}
const copySummary = async (rep) => toast((await copyText(summaryTSV(rep))) ? "요약표를 복사했습니다 (엑셀·한글 표에 붙여넣기)" : "복사하지 못했습니다");

// 국가화재정보시스템 입력용 요약표 — 사무실에서 옆에 두고 옮겨 적도록 항목마다 입력값을 한 줄씩 보여 준다
function viewEntry(c) {
  const { entries, sum, rep } = reportOf(c);
  const line = (k, v, cls) => h("tr", { class: cls }, h("th", {}, k), h("td", {}, v));
  mount(
    topbar("입력용 요약표", { hash: stepHash(c, "done"), label: "결과" }, closeX()),
    h("main", { class: "page" },
      h("p", { class: "hint" }, "사무실에서 국가화재정보시스템에 입력할 때 보고 옮겨 적으세요. 금액 단위는 천원입니다."),
      sum.incomplete ? h("p", { class: "warn" }, `⚠ 입력이 끝나지 않은 항목 ${sum.incomplete}건은 빠졌습니다.`) : null,
      entries.map(({ it }, i) => {
        const [no, cat, name, kind, , residual, , amount] = rep.summary.rows[i];
        return h("section", { class: "card entry" }, h("h2", {}, `${no} ${cat} · ${name}`),
          h("table", { class: "sum" }, h("tbody", {},
            line("산정방식", kind),
            methodOf(it).fields.map((f) => { const v = shownValue(it, f); return v == null ? null : line(f.label, v); }),
            it.source ? line("단가 근거", it.source) : null,
            it.lifeSource ? line("내용연수 근거", it.lifeSource) : null,
            isCar(it) && isTaxPrice(it) ? line("⚠ 확인", `${TAX_NOTE}. ${it.vref.text}`) : null,
            it.priceSourceType ? line(it.category === "vehicle" ? "시세 근거" : `${newCostName(it.category)} 근거`, [it.priceSourceType, it.priceDate].filter(Boolean).join(" · ")) : null,
            residual ? line("잔가율", `${residual}%`) : null,
            line("피해액", `${amount}천원`, "strong"))));
      }),
      entries.length ? h("section", { class: "card entry" }, h("h2", {}, "합계"),
        h("table", { class: "sum" }, h("tbody", {}, rep.summary.totals.map(([k, v], i, a) => line(k, `${fmt(v)}천원`, i === a.length - 1 ? "strong" : null)))))
        : h("p", { class: "empty" }, "계산이 끝난 항목이 없습니다."),
      entries.length ? h("button", { class: "btn big", onclick: () => copySummary(rep) }, "표로 복사 (엑셀·한글)") : null,
      disclaimer()));
}

function viewReport(c) {
  const paper = h("article", { class: "paper" });
  const fit = () => {
    paper.style.zoom = "";
    const avail = document.documentElement.clientWidth - 16;
    if (paper.offsetWidth > avail) paper.style.zoom = String(avail / paper.offsetWidth);
  };
  const draw = () => {
    paper.replaceChildren(...renderReport(reportOf(c).rep).flat(Infinity).filter(Boolean));
    fit();
  };
  mount(
    topbar("화재피해 조사서", { hash: stepHash(c, "done"), label: "결과" }, closeX()),
    h("div", { class: "report-bar no-print" },
      h("button", { class: "btn primary", onclick: () => window.print() }, "인쇄 · PDF 저장"),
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

// 잔가율을 따로 정하는 특별한 경우 — 중고품, 관리가 좋거나 크게 고친 기계, 특주품
const SPECIAL = { machinery: "🔁 중고·대수리 등 특별한 경우", furniture: "🔁 중고로 산 물건", tools: "🔁 금형 등 특주품" };
function specialHelper(it, patch) {
  let close;
  const done = (p) => { close(); patch(p); };
  const box = (title, hint, ...kids) => h("section", { class: "card" }, h("strong", {}, title), h("small", { class: "hint" }, hint), ...kids);
  const msg = () => h("p", { class: "need", hidden: true });
  const tell = (el, t) => { el.hidden = false; el.textContent = t; };
  const num = (unit) => { const i = h("input", { type: "text", inputMode: "decimal", placeholder: unit }); return [i, h("div", { class: "inrow" }, i, h("span", { class: "unit" }, unit))]; };
  if (it.category === "tools") {
    close = sheet("특주품", box("주형·금형·지형·목형·필름", "주문 제작한 물건이라 산 때와 쓴 정도를 알기 어려워 잔가율을 10%로 봅니다(매뉴얼 제3장).",
      h("button", { type: "button", class: "btn primary", onclick: () => done(specialOrder(it)) }, "잔가율 10%로 계산")));
    return;
  }
  const [used, usedRow] = num("천원"), usedMsg = msg();
  const parts = [
    box("중고로 샀는데 만든 해를 몰라요", "상태를 보고 새것 값의 30~50%로 계산합니다.",
      h("div", { class: "seg" }, [[30, "나쁨 30%"], [40, "보통 40%"], [50, "좋음 50%"]].map(([v, t]) => h("button", { type: "button", onclick: () => done(unknownYear(it, v)) }, t)))),
    box("중고 시세를 알아요", "새것 값을 감가한 금액보다 중고 시세가 더 낮으면 중고 시세로 계산합니다.", usedRow, usedMsg,
      h("button", { type: "button", class: "btn", onclick: () => { try { const r = usedPrice(it, numOf(used.value)); if (r.patch.residualRateOverride != null) done(r.patch); else { patch(r.patch); tell(usedMsg, r.text); } } catch (e) { tell(usedMsg, e.message); } } }, "비교해서 넣기")),
  ];
  if (it.category === "machinery") {
    const [rate, rateRow] = num("%"), rateMsg = msg(), now = normalRate(it); rate.value = 40;
    parts.push(box("관리가 좋거나 크게 고친 기계예요", `오래된 기계라도 잔가율을 30% 초과 50% 이하로 올려 잡을 수 있습니다.${now != null ? ` 지금 계산한 잔가율은 ${now}%입니다.` : ""}`, rateRow, rateMsg,
      h("div", { class: "seg wrap" }, [["관리 양호", "운전·유지관리 상태가 좋은"], ["개조", "개조한"], ["대수리", "대수리한"]].map(([t, why]) => h("button", { type: "button", onclick: () => { try { done(goodCondition(it, numOf(rate.value), why)); } catch (e) { tell(rateMsg, e.message); } } }, t)))));
  }
  close = sheet("특별한 경우", ...parts);
}

// ── 시트(아래에서 올라오는 창) ─────────────────────────
const sheet = (...a) => sheetWin(...a);
// 큰 창(전체 화면)은 제목 대신 { title, full: true }
function sheetWin(head, ...content) {
  const { title, full = false } = typeof head === "object" ? head : { title: head };
  // 휴대폰 뒤로가기·Esc는 앞 화면으로 가지 않고 이 창만 닫는다(지원하는 브라우저)
  const back = window.CloseWatcher ? new CloseWatcher() : null;
  const close = () => { wrap.remove(); back?.destroy(); };
  if (back) back.onclose = close;
  const wrap = h("div", { class: `sheet-wrap${full ? " full" : ""}`, onclick: (e) => { if (e.target === wrap) close(); } },
    h("div", { class: "sheet" },
      h("div", { class: "sheet-head" }, h("strong", {}, title), h("button", { class: "btn small", onclick: close }, "닫기")),
      h("div", { class: "sheet-body" }, content)));
  wrap.close = close;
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

async function openPicker(id, c, it, patch, { query = "", into = null, all = false } = {}) {
  let close;
  const done = (p) => { close(); patch(p); };
  // into가 있으면 아래 창 대신 그 자리에 펼친다(한 질문씩 화면)
  const sheet = into ? (title, ...content) => { into.replaceChildren(h("p", { class: "lbl" }, title), ...content); return () => {}; } : sheetWin;
  const drill = !!into;
  const label = (t) => (it.label ? {} : { label: t });

  if (id === "building") {
    const rows = (await table("buildingUnitCost")).rows;
    rows.forEach((r) => (r.__chip = r.cat));
    const pick = (r) => done({ unitPrice: r.price, life: r.life, lifeSource: undefined, use: r.use, struct: r.struct, source: `별표4 ${r.use} ${r.struct} ${fmt(r.price)}천원/㎡, 내용연수 ${r.life}년` });
    const t = all ? null : siteTitle(c.site);
    const cands = t ? buildingCandidates(rows, t, 12) : [];
    if (cands.length) {
      const k = registerKeys(t);
      close = sheet("주소의 건축물대장에 맞는 후보",
        h("p", { class: "src" }, `🏢 ${titleSummary(t)}`),
        h("p", { class: "hint" }, `맞춘 기준: ${[k.cat, k.use, k.struct, k.roof, k.aptClass].filter(Boolean).join(" · ")}. 급수 (1)(2)…는 마감재·상태를 보고 고르세요.`),
        h("ul", { class: "list pick" }, cands.map(({ row: r, why }) => pickRow(`${r.use} · ${r.struct}`, `${fmt(r.price)}천원/㎡ · 내용연수 ${r.life}년 · ${why.join(", ")}`, () => pick(r)))),
        h("button", { type: "button", class: "btn", onclick: () => { close(); openPicker("building", c, it, patch, { into, all: true }); } }, "여기 없어요 · 별표4 전체에서 찾기"));
      return;
    }
    close = sheet("건물신축단가 (별표4)", searchList({
      placeholder: "용도·구조 검색 (예: 아파트 고층, 판넬)", items: rows, chips: [...new Set(rows.map((r) => r.cat))], drill,
      text: (r) => `${r.cat} ${r.use} ${r.struct}`,
      render: (r) => pickRow(`${r.use} · ${r.struct}`, `${r.cat} · ${fmt(r.price)}천원/㎡ · 내용연수 ${r.life}년`, () => pick(r)),
    }), h("p", { class: "hint" }, "아파트: 저층형 5층 이하, 고층형 6~14층, 초고층형 15층 이상. 없는 용도·구조는 유사한 것을 고릅니다."));
  } else if (id === "caseBuilding") {
    const bs = c.items.filter((i) => i.category === "building" && i.unitPrice != null);
    close = sheet("건물 단가 가져오기",
      bs.length ? h("ul", { class: "list pick" }, bs.map((b) => pickRow(b.label || "건물", `${fmt(b.unitPrice)}천원/㎡ · 내용연수 ${b.life ?? "-"}년`,
        () => done({ unitPrice: b.unitPrice, life: b.life, lifeSource: undefined, source: b.source ?? "같은 사건의 건물 단가" })))) :
        h("p", { class: "empty" }, "이 사건에 건물 항목이 없습니다."),
      h("button", { class: "btn", onclick: () => { close(); openPicker("building", c, it, patch, { into }); } }, "별표4에서 직접 고르기"));
  } else if (id === "facilityUnit") {
    const list = flattenFacility(await table("facilityUnitCost"));
    list.forEach((x) => (x.__chip = x.group));
    close = sheet("부대설비 단가 (별표5)", searchList({
      placeholder: "설비·용도 검색 (예: P형 아파트, 옥내소화전)", items: list, chips: [...new Set(list.map((x) => x.group))], drill,
      text: (x) => `${x.group} ${x.label}`,
      render: (x) => h("li", { class: "multi" }, h("div", {}, h("strong", {}, x.label), h("small", {}, `${x.group} · ${x.unit}`), x.caution ? h("small", { class: "warn" }, x.caution) : null),
        h("div", { class: "seg" }, x.choices.map((ch) => h("button", { onclick: () => done({ unitPrice: ch.value, kind: x.label, source: `별표5 ${x.label} ${ch.label} ${fmt(ch.value)}${/^천원/.test(x.unit) ? x.unit : `천원(${x.unit})`}` }) }, `${ch.label} ${fmt(ch.value)}`)))),
    }), h("p", { class: "hint" }, "단가는 천원 단위. 피해단위는 단가의 단위(㎡·개소·헤드·대 등)에 맞춰 넣습니다."));
  } else if (id === "structureUnit") {
    close = sheet("구축물 표준단가 (표3-3)", h("ul", { class: "list pick" }, D.structure.unitCost.items.map((x) =>
      pickRow(`${x.name} (${x.material})`, `${x.group} · ${fmt(x.price)}천원/${x.unit}`, () => done({ unitPrice: x.price, life: 50, kind: `${x.name}(${x.material})`, source: `표3-3 ${x.name}(${x.material}) ${fmt(x.price)}천원/${x.unit}, 내용연수 50년` })))));
  } else if (id === "business") {
    close = sheet("업종별 영업시설 재시설비 (표3-5)", h("ul", { class: "list pick" }, D.businessFacility.industries.map((x) =>
      h("li", { class: "multi" }, h("div", {}, h("strong", {}, x.name), x.note ? h("small", {}, x.note) : null),
        h("div", { class: "seg" }, ["상", "중", "하"].map((g) => h("button", { onclick: () => done({ unitPrice: x[g], industry: x.name, source: `표3-5 ${x.name} '${g}' ${fmt(x[g])}천원/㎡` }) }, `${g} ${fmt(x[g])}`)))))),
      h("p", { class: "hint" }, "표에 없는 업종은 비슷한 업종을 고른 뒤, '업종' 칸 끝에 실제 업종을 ( )로 적으세요."));
  } else if (id === "businessLife") {
    const t = D.usefulLifeBusiness, shop = it.category === "businessFacility";
    const mine = shop ? t.byIndustry[D.businessFacility.industries.find((x) => it.industry?.startsWith(x.name))?.id] : null; // 뒤에 (실제 업종)을 붙였을 수 있다
    // 영업시설이면 가게 업종(음식·숙박, 도소매)을 먼저 보여 준다
    const front = (x) => (/^(숙박|도소매)/.test(x.group) ? 0 : 1);
    const list = shop ? [...t.industries].sort((a, b) => front(a) - front(b) || (front(a) ? 0 : b.code - a.code)) : t.industries;
    close = sheet("업종별 내용연수 (별표6·7)",
      mine?.picks.length ? [h("small", { class: "hint" }, "고른 업종에 맞는 내용연수"), h("ul", { class: "list pick mine" }, mine.picks.map((p) =>
        pickRow(`${p.name} — ${p.life}년`, p.src, () => done({ life: p.life, lifeSource: `${p.src} ${p.name}` }))))] : null,
      mine?.none ? h("p", { class: "warn" }, `${mine.none}: 매뉴얼 내용연수표에 없는 업종입니다. 아래에서 가장 비슷한 업종을 고르거나 직접 넣고, 메모에 까닭을 적으세요.`) : null,
      shop && !mine ? h("button", { class: "btn primary", onclick: () => done({ life: t.table7.life, lifeSource: "별표7 업소 일괄 6년" }) }, `별표7 업소(룸살롱·나이트클럽·단란주점 등) → ${t.table7.life}년`) : null,
      searchList({ placeholder: "업종 검색", items: list, text: (x) => `${x.group} ${x.name} ${x.detail}`,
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
      placeholder: `품명·규격 검색 (예: ${exOf(TABLE_EX, it, tb)})`, items: rows, chips: chips.length ? chips : null, query, drill,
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
      e = Math.round(e * 1e6) / 1e6; // 월 단위: 잔가율이 달라지지 않게 자르지 않는다
      out.textContent = `${Math.round(e * 100) / 100}년`;
      return { elapsed: e, note };
    } catch (err) { out.textContent = err.message; return null; }
  };
  const upd = (k) => (e) => { st[k] = e.target.type === "checkbox" ? e.target.checked : e.target.value; if (k === "ratio") st.ratio = Number(e.target.value); renoBox.hidden = !st.reno; calc(); };
  const renoBox = h("div", { hidden: true },
    field("개·보수일", h("input", { type: "date", onchange: upd("renoDate") })),
    field("개·보수 비율(재건축·설치비 대비)", h("select", { onchange: upd("ratio") },
      h("option", { value: 0.4 }, "50% 미만 → 최초 기준"), h("option", { value: 0.6 }, "50~80% → 평균"), h("option", { value: 0.9 }, "80% 이상 → 개·보수 기준"))));
  const close = sheet("경과연수 계산",
    field(methodOf(it).fields.find((f) => f.k === "elapsed").from, h("input", { type: "date", onchange: upd("from") })),
    field("사고일", h("input", { type: "date", value: st.to, onchange: upd("to") })),
    h("label", { class: "check" }, h("input", { type: "checkbox", onchange: upd("months") }), " 월 단위로 계산(년 단위가 불합리할 때)"),
    h("label", { class: "check" }, h("input", { type: "checkbox", onchange: upd("reno") }), " 개·보수가 있었음"),
    renoBox, out,
    h("button", { class: "btn primary big", onclick: () => { const r = calc(); if (r) { close(); patch({ elapsed: r.elapsed, elapsedNote: r.note }); } } }, "적용"));
  calc();
}

// ── 주소 연동(4단계) ───────────────────────────────────
// 주소는 한 번만 조회한다. 조회값은 c.site에 두고, 항목을 추가하거나 조회값이 바뀔 때 빈 칸에 자동으로 넣는다(syncPrefill).
const lotOf = (j) => ({ sigunguCd: j.sigunguCd, bjdongCd: j.bjdongCd, platGbCd: j.platGbCd, bun: j.bun, ji: j.ji });

function syncSite(c, only) {
  if (!c.site) return;
  const first = c.items.find((i) => i.category === "building");
  for (const it of only ? [only] : c.items) syncPrefill(it, c.site, c.fireDate, { label: it === first });
}
// 조회하는 동안 화면이 바뀌었을 수 있으므로 저장된 사건을 다시 읽어 고친다
async function saveSite(c, change) {
  const cur = await store.getCase(c.id);
  if (!cur) return;
  change(cur); syncSite(cur);
  await store.putCase(cur);
  if (!location.hash.startsWith(`#/case/${c.id}`)) return;
  const y = window.scrollY; await route(); window.scrollTo(0, y);
}
// 건축물대장 + ㎡당 주택가격을 한 번에. 하나가 안 되어도 나머지는 쓴다.
// 공공 서버가 잠깐 오류를 내는 일이 잦아 한 번은 저절로 다시 해 본다.
const retryOnce = async (fn) => { try { return await fn(); } catch (e) { if (!isTransient(e)) throw e; await new Promise((r) => setTimeout(r, 1000)); return fn(); } };
async function fetchSite(s, fireDate) {
  delete s.priceFail;
  const trades = retryOnce(() => loadTrades(s, fireDate, 20000)).then((d) => ({ d }), (e) => ({ e }));
  try { await retryOnce(() => fetchBuilding(s)); } catch (e) { s.error = `건축물대장: ${e.message}`; }
  const { d, e } = await trades;
  if (e) { s.priceError = e.message; s.priceFail = true; return; } // 거래가 없는 것과 달리 다시 조회하면 될 수 있다
  try { setPrice(s, d, fireDate); } catch (err) { s.priceError = err.message; }
}

function addressSheet(c) {
  const list = h("div");
  const run = async () => {
    const { q, dong, ho } = splitUnit(input.value);
    if (q.length < 2) return;
    list.replaceChildren(h("p", { class: "hint" }, "검색 중…"));
    try {
      const d = await relay("/address", { q });
      list.replaceChildren(
        h("small", { class: "hint" }, `${d.total}건${d.total > d.items.length ? ` 중 ${d.items.length}건 — 더 자세히 넣으세요` : ""}`),
        d.mock ? h("p", { class: "warn" }, "모의 자료입니다(실제 주소가 아님).") : null,
        h("ul", { class: "list pick" }, d.items.map((a) => pickRow(a.roadAddr || a.jibunAddr, `${a.jibunAddr}${a.apt ? " · 공동주택" : ""}`, async () => {
          list.replaceChildren(h("p", { class: "hint" }, "건축물대장과 실거래가를 불러오는 중…"));
          const site = { juso: a, fetchedAt: new Date().toISOString(), mock: !!d.mock };
          await fetchSite(site, c.fireDate);
          close();
          await saveSite(c, (x) => { x.address = a.roadAddr || a.jibunAddr; x.site = site; });
          document.querySelector(".card.site")?.scrollIntoView({ block: "start" }); // 동 선택을 놓치지 않게
          // 아파트·연립은 동·호를 알아야 집 면적이 나온다. 이어서 바로 묻는다
          const cur = await store.getCase(c.id);
          if (isMultiHome(siteTitle(cur?.site)) && location.hash.startsWith(`#/case/${c.id}`)) unitSheet(cur, null, { dong, ho });
        }))));
    } catch (e) { list.replaceChildren(h("p", { class: "need" }, e.message)); }
  };
  const input = h("input", { type: "search", class: "search", value: c.address || "", placeholder: "예: 사하구 낙동대로 398 101동 1203호", onkeydown: (e) => { if (e.key === "Enter") run(); } });
  const close = sheet({ title: "주소 조회", full: true },
    h("div", { class: "inrow sheet-search" }, input, h("button", { class: "btn primary", onclick: run }, "검색")), list,
    h("p", { class: "hint" }, "도로명·지번·건물명으로 찾습니다. 아파트는 동·호까지 적으면 집 면적도 함께 찾습니다."),
    h("p", { class: "hint" }, "주소 검색어와 지번 코드가 조회 서버를 거쳐 행정안전부·국토교통부·브이월드 공공 API로 전송됩니다. 피해 내용·금액은 보내지 않습니다."));
  input.focus(); input.select();
  if (!relaySettings().ready) list.replaceChildren(h("p", { class: "need" }, "주소를 조회하려면 설정에서 접근코드를 먼저 넣으세요."), h("a", { class: "btn", href: "#/settings" }, "설정으로"));
}

async function fetchBuilding(s) {
  const d = await relay("/building", lotOf(s.juso));
  const before = siteTitle(s)?.dongNm;
  s.titles = d.titles;
  s.mock = s.mock || !!d.mock;
  // 다시 조회면 고른 동을 유지하고, 처음이면 주건축물 중 연면적이 가장 큰 것을 고른다
  const same = before ? d.titles.findIndex((t) => t.dongNm === before) : -1;
  const main = d.titles.map((t, i) => [t, i]).filter(([t]) => t.mainAtch !== "부속건축물");
  s.titleIdx = same >= 0 ? same : (main.sort((a, b) => (b[0].totArea ?? 0) - (a[0].totArea ?? 0))[0] ?? [null, 0])[1];
  s.fetchedAt = new Date().toISOString();
  delete s.error;
}

// 받아 둔 건축물대장(표제부) 전체 보기 + 공식 서류 열람 사이트
function registerSheet(s) {
  const t = siteTitle(s), addr = s.juso.jibunAddr || s.juso.roadAddr;
  sheet({ title: "건축물대장", full: true },
    s.mock ? h("p", { class: "warn" }, "모의 자료입니다(실제 건물이 아님).") : null,
    h("table", { class: "sum register" }, h("tbody", {}, registerRows(t).map(([k, v]) => h("tr", {}, h("th", {}, k), h("td", {}, v))))),
    h("p", { class: "hint" }, `국토교통부 건축물대장 표제부, ${kstStamp(s.fetchedAt).slice(0, 10)} 조회. 공식 서류가 아닙니다.`),
    h("strong", {}, "공식 서류(원본)가 필요하면"),
    h("div", { class: "actions two" }, REGISTER_LINKS.map((l) => h("a", { class: "btn", href: l.url, target: "_blank", rel: "noopener noreferrer" }, `${l.name} ↗`))),
    h("button", { type: "button", class: "btn", onclick: async () => toast((await copyText(addr)) ? "주소를 복사했습니다. 사이트 검색칸에 붙여 넣으세요" : "복사하지 못했습니다") }, "주소 복사"));
}
const REGISTER_LINKS = [
  { name: "정부24", url: "https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD=15000000098" },
  { name: "세움터", url: "https://www.eais.go.kr/" },
];

function siteCard(c) {
  const s = c.site;
  if (!s) return null;
  const t = siteTitle(s);
  const e = t ? elapsedFromApproval(t.useAprDay, c.fireDate) : null;
  const type = t ? houseTypeOf(t) : "otherHouse";
  const status = h("div");
  const busy = async (label, fn) => {
    status.replaceChildren(h("p", { class: "hint" }, `${label} 조회 중…`));
    try { const x = structuredClone(s); await fn(x); await saveSite(c, (cur) => { cur.site = x; }); } catch (err) { status.replaceChildren(h("p", { class: "need" }, `${label}: ${err.message}`)); }
  };
  // 건축물대장·실거래가 다시 조회. 둘 다 안 되면 있던 자료는 그대로 둔다
  const reload = async (e) => {
    const b = e.currentTarget; b.disabled = true; b.textContent = "다시 조회 중…";
    const x = structuredClone(s), n = structuredClone(s);
    delete n.price; delete n.priceError; delete n.error;
    await fetchSite(n, c.fireDate);
    const lost = n.error && n.priceFail;
    if (!(lost && x.titles)) {
      if (!n.price && x.price) { n.price = x.price; delete n.priceError; delete n.priceFail; }
      await saveSite(c, (cur) => { cur.site = n; });
    } else { b.disabled = false; b.textContent = "🔄 다시 조회"; }
    toast(lost ? "이번에도 응답이 없습니다. 잠시 뒤 다시 조회하세요" : n.error || n.priceFail ? "일부만 가져왔습니다" : "건축물 정보를 가져왔습니다");
  };
  const failed = [s.error && "건축물대장", s.priceFail && "실거래가"].filter(Boolean);
  const advice = failed.length ? failAdvice(s.error || s.priceError) : null;
  const stale = s.price && s.price.period !== periodLabel(tradeMonths(c.fireDate, 6));
  const li = (a, b) => h("li", {}, h("strong", {}, a), " ", b);
  return h("section", { class: "card site" },
    h("h2", {}, "🏢 건축물 정보", s.mock ? h("span", { class: "tag mock" }, "모의 자료") : null),
    h("small", { class: "hint" }, `${s.juso.roadAddr || s.juso.jibunAddr} · ${kstStamp(s.fetchedAt).slice(0, 10)} 조회`),
    failed.length ? h("div", { class: "site-fail", role: "alert" },
      h("strong", {}, `⚠ ${failed.join("·")} 정보를 가져오지 못했습니다`),
      h("p", {}, advice.text),
      h("button", { type: "button", class: "btn primary big", onclick: reload }, "🔄 다시 조회"),
      advice.settings ? h("a", { class: "btn", href: "#/settings" }, "설정으로") : null,
      h("small", { class: "hint" }, s.error || `실거래가: ${s.priceError}`)) : null,
    s.titles && !s.titles.length ? h("p", { class: "warn" }, "이 지번에 건축물대장(표제부)이 없습니다. 미등재 건물이면 현장 조사로 입력하세요.") : null,
    s.titles?.length > 1 ? h("p", { class: "hint" }, "불이 난 동을 고르세요.") : null,
    s.titles?.length > 1 ? h("div", { class: "chips" }, s.titles.map((x, i) => h("button", { type: "button", class: `chip ${i === (s.titleIdx ?? 0) ? "on" : ""}`,
      onclick: () => saveSite(c, (cur) => { if (cur.site.titleIdx !== i) delete cur.site.unit; cur.site.titleIdx = i; }) }, x.dongNm || x.bldNm || `건물 ${i + 1}`))) : null,
    t ? h("p", { class: "site-sum" }, titleSummary(t)) : null,
    t ? h("button", { type: "button", class: "btn", onclick: () => registerSheet(s) }, "📄 건축물대장 보기") : null,
    !t && !s.price && s.error ? null : h("div", { class: "autofill" },
      h("p", {}, "✅ 항목을 추가하면 아래 값이 자동으로 들어갑니다"),
      h("ul", {},
        li("건물·부대설비", e ? `경과연수 ${e.elapsed}년` : !t && s.error ? "다시 조회하면 채워집니다"
          : !t || !approvalDate(t.useAprDay) ? "사용승인일을 알 수 없어 경과연수는 직접 넣어야 합니다"
          : c.fireDate ? "화재일이 사용승인일보다 앞섭니다. 위의 화재일을 확인하세요" : "위에 화재일을 넣으면 경과연수가 채워집니다"),
        li("가재도구 집 면적", s.unit ? `${fmt(s.unit.area)}㎡ (${[s.unit.dongNm, s.unit.hoNm].filter(Boolean).join(" ")} 전유면적)` : wholeHouseArea(t) ? `${fmt(wholeHouseArea(t))}㎡ (단독주택 연면적)` : isMultiHome(t) ? "동·호를 넣으면 채워집니다" : "그 집이 쓰는 면적을 직접 넣어야 합니다"),
        li("가재도구 ㎡당 주택가격", s.price ? `${fmt(s.price.priceManwon)}만원 (${s.price.scope} ${s.price.n}건 평균, ${s.price.period})` : s.priceFail ? "다시 조회하면 채워집니다" : `직접 넣어야 합니다${s.priceError ? ` — ${s.priceError}` : ""}`))),
    stale ? h("p", { class: "warn" }, "화재일이 바뀌어 실거래가 기간이 다릅니다. '다시 조회'를 눌러 주세요.") : null,
    s.land ? h("p", {}, `개별공시지가 ${fmt(s.land.price)}원/㎡ (${s.land.year}년) — 참고용, 토지는 산정대상 아님`) : null,
    s.titles?.length && type !== "detached" ? h("button", { type: "button", class: `btn${!s.unit && isMultiHome(t) ? " primary" : ""}`, onclick: () => unitSheet(c) }, s.unit ? "동·호 바꾸기" : "동·호 넣기 (집 면적 찾기)") : null,
    failed.length ? null : h("button", { type: "button", class: "btn", onclick: reload }, "🔄 다시 조회"),
    h("details", { class: "manual" }, h("summary", {}, "더 보기"), h("div", { class: "site-actions" },
      h("button", { type: "button", class: "btn small", onclick: () => busy("공시지가", fetchLand) }, "공시지가(참고)"),
      h("button", { type: "button", class: "btn small ghost danger", onclick: () => {
        if (confirm("주소 조회 자료를 지울까요? 이미 항목에 넣은 값은 그대로 남습니다.")) saveSite(c, (cur) => { delete cur.site; });
      } }, "지우기"))),
    status);
}

// 동·호 → 전유면적. 가재도구 항목에서 열었으면(it) 그 항목의 면적도 바꾼다.
// 주소 조회에 이어 열었으면(asked) 검색어에 적은 동·호로 바로 찾는다. 동이 여럿이면 짐작해 채우지 않는다.
function unitSheet(c, it, asked) {
  const s = c.site;
  const guess = asked && s.titles.length > 1 ? "" : siteTitle(s)?.dongNm;
  const fromName = (re) => re.exec(c.name ?? "")?.[0] ?? "";
  const dong = h("input", { value: asked?.dong || (s.unit?.dongNm ?? guess ?? ""), placeholder: "예: 101동 (없으면 비움)" });
  const ho = h("input", { value: asked?.ho || s.unit?.hoNm || fromName(/\d+호/), placeholder: "예: 1203호" });
  const out = h("div");
  const go = h("button", { class: "btn primary big", onclick: async () => {
      const dn = dong.value.trim().replace(/^(\d+)$/, "$1동"), hn = ho.value.trim().replace(/^(\d+)$/, "$1호");
      out.replaceChildren(h("p", { class: "hint" }, "조회 중…"));
      try {
        if (!hn) throw new Error("호를 넣으세요. 예: 1203");
        let area = null, others = [], failed = null;
        for (const set of unitQueries(dn, hn)) {
          const got = await Promise.all(set.map((q) => relay("/units", { ...lotOf(s.juso), ...q }).then((d) => d.items, (e) => { failed = e; return []; })));
          // 같은 자료가 두 표기에 겹쳐 나오면 면적이 두 배가 되므로 표기 하나씩 본다
          for (const items of got) { area ??= exclusiveArea(matchUnits(items, dn, hn)); others.push(...items.map((u) => u.dongNm).filter(Boolean)); }
          if (area) break;
        }
        if (!area) {
          others = [...new Set(others)];
          const kind = siteTitle(s)?.regKind ?? "";
          throw new Error(others.length ? `${hn}는 있지만 '${dn || "동 없음"}'이 맞지 않습니다. 대장에 있는 동: ${others.slice(0, 8).join(", ")}`
            : failed ? `조회하지 못했습니다: ${failed.message}`
            : /일반/.test(kind) ? "이 건물은 대장에 호별 면적이 없습니다(단독·다가구 등 일반건축물). 집 면적은 현장에서 확인해 가재도구 화면에 직접 넣으세요."
            : `이 주소의 대장에서 ${[dn, hn].filter(Boolean).join(" ")}를 찾지 못했습니다. 동·호를 확인하거나, 집 면적을 가재도구 화면에 직접 넣으세요.`);
        }
        close();
        await saveSite(c, (cur) => {
          if (!cur.site) return;
          cur.site.unit = { dongNm: dn, hoNm: hn, area };
          const i = (cur.site.titles ?? []).findIndex((x) => dn && x.dongNm && matchUnits([{ dongNm: x.dongNm, hoNm: hn }], dn, hn).length);
          if (i >= 0) cur.site.titleIdx = i;
          const target = it && cur.items.find((x) => x.id === it.id);
          if (target) delete target.areaM2;
        });
      } catch (e) { out.replaceChildren(h("p", { class: "need" }, e.message)); }
    } }, "찾기");
  const close = sheet(asked ? "불이 난 집은 몇 동 몇 호인가요?" : "동·호로 집 면적 찾기", h("p", { class: "hint" }, "건축물대장의 전유면적을 찾아 가재도구의 '주택면적'에 자동으로 넣습니다."),
    field("동", dong), field("호", ho), out, go,
    asked ? h("button", { type: "button", class: "btn", onclick: () => close() }, "건너뛰기") : null);
  if (asked?.ho) go.click();
}

const loadTrades = (s, fireDate, timeout = 60000) => relay("/trades", { lawdCd: s.juso.sigunguCd, ymd: tradeMonths(fireDate, 6).join(",") }, { timeout });
function setPrice(s, d, fireDate) {
  const p = pricePerM2(d.items, { aptNm: s.juso.bdNm || siteTitle(s)?.bldNm, umdNm: s.juso.emd });
  if (!p) throw new Error("조회 기간에 이 시군구의 아파트 매매 거래가 없습니다. 인근 시세를 조사해 직접 넣으세요.");
  s.price = { ...p, period: periodLabel(tradeMonths(fireDate, 6)), source: "국토교통부 아파트 매매 실거래가" };
  delete s.priceError;
}
const fetchPrice = async (s, fireDate) => setPrice(s, await loadTrades(s, fireDate), fireDate);

async function fetchLand(s) {
  const d = await relay("/landprice", { pnu: s.juso.pnu });
  if (!d.items.length) throw new Error("이 필지의 공시지가 자료가 없습니다");
  s.land = d.items[0];
}

// ── 시가조사표·현장사진·쇼핑 검색 (5단계) ─────────────
// 재구입비는 별표8~10 시가조사표 행에서 고른다. 표에 없으면 쇼핑 검색으로 조사자 확인가를 넣는다.
// 현장사진은 기록용으로 이 기기에만 저장하고 밖으로 보내지 않는다(AI 식별 없음).

// 시가조사표 행을 항목에 넣는 값
function priceRowPatch(it, r, tb, extra = {}) {
  return {
    [it.method === "repair" ? "replacementCost" : "price"]: r.price, life: r.life,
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
      // 휴대폰은 바로 찍거나, 이미 찍어 둔 사진을 여러 장 고른다
      ...(matchMedia("(pointer: coarse)").matches ? [["📷 찍기", true], ["🖼️ 사진첩에서 고르기", false]] : [["📷 사진 추가", false]])
        .map(([t, camera]) => h("button", { type: "button", class: "btn small", onclick: async () => { if (await addPhotos(c, it, camera)) { saved(); draw(); } } }, t)));
  };
  refreshStrip = draw;
  draw();
  return h("div", { class: "field" }, lbl, box, h("small", { class: "hint" }, "사진은 이 기기에만 저장됩니다(백업 파일에 들어가지 않음)."));
}

function pickFiles(camera) {
  return new Promise((res) => {
    const inp = h("input", { type: "file", accept: "image/*", ...(camera ? { capture: "environment" } : { multiple: true }), class: "hidden-file",
      onchange: () => { res([...inp.files]); inp.remove(); }, oncancel: () => { res([]); inp.remove(); } });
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

// 더한 장수를 돌려준다
async function addPhotos(c, it, camera) {
  let n = 0;
  for (const file of await pickFiles(camera)) {
    try {
      const { blob, w, h: ht } = await prepPhoto(file);
      const ph = { id: store.newId(), caseId: c.id, itemId: it.id, blob, w, h: ht, takenAt: new Date().toISOString() };
      await store.putPhoto(ph);
      it.photoIds = [...(it.photoIds ?? []), ph.id];
      await store.putCase(c);
      n++;
    } catch (e) { toast(`사진을 저장하지 못했습니다: ${e.message}`); }
  }
  return n;
}

const photoTotal = (c) => c.items.reduce((s, it) => s + (it.photoIds?.length ?? 0), 0);

// 현장사진 모아보기 — 사건의 사진을 항목별로 묶어 보여 준다
async function viewPhotos(c, late = () => false) {
  const all = new Map((await store.casePhotos(c.id)).map((p) => [p.id, p]));
  if (late()) return;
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
  mount(topbar("현장사진", { hash: stepHash(c, "done"), label: "결과" }, closeX()),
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
  const q = h("input", { class: "text", value: [it.label, it.spec].filter(Boolean).join(" "), placeholder: `예: ${exOf(SHOP_EX, it, tb)}`, oninput: () => drawLinks() });
  const links = h("div", { class: "actions two" });
  const drawLinks = () => links.replaceChildren(...shopLinks(q.value.trim()).map((l) => h("a", { class: "btn", href: l.url, target: "_blank", rel: "noopener noreferrer" }, `${l.name} ↗`)));
  drawLinks();
  const list = h("div");
  const priceIn = h("input", { type: "text", inputMode: "decimal", placeholder: "천원" });
  const srcIn = h("input", { class: "text", placeholder: `예: 네이버 쇼핑 '${exOf(SHOP_EX, it, tb)}' 3건 중앙값` });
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
    h("button", { class: "btn", onclick: search }, "가격 목록 받기"),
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

// ── 설정 ──────────────────────────────────────────────
// 설정 화면의 백업 칸 — 모든 사건 내보내기·가져오기
const LAST_BACKUP = "fd.lastBackup";
const SNOOZE = "fd.backupSnooze";
async function backupAll(cases) {
  if (!(await exportCases(cases, `화재피해액-백업-${today()}.json`))) return false;
  localStorage.setItem(LAST_BACKUP, new Date().toISOString());
  return true;
}
// 첫 화면: 백업한 지 오래됐을 때만 나온다. '나중에'를 누르면 7일 동안 쉰다.
function backupAlert(cases) {
  const last = localStorage.getItem(LAST_BACKUP);
  if (!needBackup(cases, last, localStorage.getItem(SNOOZE))) return null;
  const box = h("section", { class: "card remind" },
    h("p", {}, last ? `💾 마지막 백업이 ${kstStamp(last).slice(0, 10)}입니다.` : "💾 아직 백업한 적이 없습니다.", " 사건은 이 기기에만 있으니 파일로 내보내 두세요."),
    h("div", { class: "actions two" },
      h("button", { type: "button", class: "btn", onclick: async () => { if (await backupAll(cases)) { box.remove(); toast("백업 파일을 내보냈습니다"); } } }, "지금 백업"),
      h("button", { type: "button", class: "btn ghost", onclick: () => { localStorage.setItem(SNOOZE, new Date(Date.now() + 7 * 86400000).toISOString()); box.remove(); } }, "나중에")));
  return box;
}
function backupCard(cases) {
  const keep = h("p", { class: "hint keep" });
  store.keepData().then((ok) => { keep.textContent = ok ? "🔒 저장 공간이 모자라도 브라우저가 사건을 지우지 않도록 설정돼 있습니다."
    : ok === false ? "⚠️ 저장 공간이 모자라면 브라우저가 사건을 지울 수 있습니다. 앱을 홈 화면에 추가해서 쓰고, 백업을 자주 해 두세요."
    : "이 브라우저에서는 사건 보관 상태를 확인할 수 없습니다. 백업을 자주 해 두세요."; });
  const last = h("p", { class: "hint" });
  const showLast = () => { const t = localStorage.getItem(LAST_BACKUP); last.textContent = `마지막 백업: ${t ? kstStamp(t).slice(0, 10) : "없음"}`; };
  showLast();
  return h("section", { class: "card" }, h("h2", {}, "백업"),
    h("p", { class: "hint" }, "사건은 이 기기에만 저장됩니다. 기기를 바꾸거나 브라우저 데이터를 지우기 전에 내보내 두세요. 현장사진은 백업 파일에 들어가지 않습니다."),
    keep,
    last,
    h("div", { class: "actions two" },
      h("button", { class: "btn", disabled: !cases.length, onclick: async () => {
        if (await backupAll(cases)) showLast();
      } }, "백업 내보내기"),
      h("button", { class: "btn", onclick: importBackup }, "백업 가져오기")));
}

// 주소 연동: 연결되면 입력칸을 접고 '연결됨'만 보인다. 설정을 다시 열면 지금도 되는지 확인해서 보여 준다.
// 설정에는 접근코드만 있고 언제나 기본 중계 서버로 연결한다. 따로 만든 중계 서버는 #/settings/relay 로 열었을 때만 넣을 수 있다.
function relayCard(own) {
  const card = h("section", { class: "card relay" });
  const draw = (...kids) => card.replaceChildren(h("h2", {}, "주소 연동"), ...kids.filter(Boolean));
  const change = () => h("button", { type: "button", class: "btn small", onclick: () => form() }, "설정 변경");
  const connected = (d) => {
    const miss = [!d.keys?.juso && "도로명주소", !d.keys?.dataGoKr && "공공데이터포털"].filter(Boolean);
    draw(h("div", { class: "relay-state ok", role: "status" }, h("span", { class: "ico" }, "✅"),
      h("div", { class: "grow" }, h("strong", {}, "연결됨"), h("small", {}, d.mock ? "모의 자료(실제 건물 정보가 아님)" : "이제 주소를 조회할 수 있습니다")), change()),
    miss.length ? h("p", { class: "warn" }, `조회 서버에 ${miss.join("·")} 인증키가 없어 일부 조회가 되지 않습니다.`) : null);
  };
  const form = (error) => {
    const cur = relaySettings();
    const url = h("input", { value: cur.own, placeholder: "비워 두면 기본 중계 서버", inputMode: "url", autocapitalize: "off" });
    const tok = h("input", { value: own || !cur.own ? cur.token : "", placeholder: "받은 접근코드를 넣으세요", type: "password", autocomplete: "off" });
    const out = h("div", { role: "status" }, error ? h("p", { class: "need" }, error) : null);
    const btn = h("button", { type: "button", class: "btn primary big", onclick: async () => {
      out.replaceChildren(); btn.disabled = true; btn.textContent = "연결 확인 중…";
      try {
        connected(await connectRelay({ url: own ? url.value : "", token: tok.value })); toast("✅ 연결을 확인하고 저장했습니다");
      } catch (e) {
        out.replaceChildren(h("div", { class: "relay-state bad" }, h("span", { class: "ico" }, "⚠️"), h("div", { class: "grow" },
          h("strong", {}, "연결되지 않아 저장하지 않았습니다"), h("small", {}, e.message), cur.ready ? h("small", {}, "전에 저장한 설정은 그대로 있습니다.") : null)));
        btn.disabled = false; btn.textContent = "저장";
      }
    } }, "저장");
    draw(h("p", { class: "hint" }, "접근코드만 넣으면 주소로 건축물대장·실거래가를 조회할 수 있습니다. [저장]을 누르면 연결을 먼저 확인하고, 연결될 때만 저장합니다. 접근코드가 없어도 계산은 모두 됩니다."),
      field("접근코드", tok), out, btn,
      own ? field("중계 서버 주소", url, h("small", { class: "hint" }, "중계 서버를 따로 만든 경우에만 넣으세요. 보통은 비워 둡니다.")) : null);
  };
  if (!relaySettings().ready) form();
  else {
    let left = false; // 확인하는 사이 '설정 변경'을 눌렀으면 그 화면을 덮지 않는다
    const wait = change(); wait.addEventListener("click", () => { left = true; });
    draw(h("div", { class: "relay-state" }, h("span", { class: "ico" }, "⏳"), h("div", { class: "grow" }, h("strong", {}, "연결 확인 중…")), wait));
    relay("/health", {}, { timeout: 10000 }).then((d) => { if (!left) connected(d); }, (e) => {
      if (!left) draw(h("div", { class: "relay-state bad", role: "status" }, h("span", { class: "ico" }, "⚠️"), h("div", { class: "grow" }, h("strong", {}, "지금은 연결되지 않습니다"), h("small", {}, e.message)), change()));
    });
  }
  return card;
}

async function viewSettings(own, late) {
  const cases = await store.allCases();
  if (late()) return;
  mount(topbar("설정", { hash: "#/", label: "목록" }),
    h("main", { class: "page" },
      relayCard(own),
      backupCard(cases),
      h("section", { class: "card" }, h("h2", {}, "보내는 정보"),
        h("p", { class: "hint" }, "주소 검색어, 지번 코드, 동·호, 계약월만 보냅니다. 피해 내용·금액·조사자 정보는 보내지 않으며, 사건 자료는 이 기기에만 저장됩니다."),
        h("p", { class: "hint" }, "AI 기능은 없습니다. 현장사진은 이 기기에만 저장되고 밖으로 보내지 않습니다(백업 파일에도 들어가지 않음). 쇼핑 검색은 검색어(품명·모델명)만 보냅니다.")),
      disclaimer()));
}

// ── 화면 이동과 뒤로가기 ──────────────────────────────
// 방문 기록에는 첫 화면에서 지금 화면까지의 길만 남긴다. 이미 지나온 화면으로 가면 새로 쌓지 않고 그 자리로 되돌아가므로,
// 첫 화면은 늘 맨 아래에 있고 거기서 뒤로가기를 누르면 앱이 닫힌다. 길은 기록마다 history.state에 적어 새로고침해도 이어진다.
let trail = [HOME], landing = null;
const sameTrail = (a) => a.join("\n") === trail.join("\n");
function keepTrail(next) { trail = next; history.replaceState({ trail }, "", next.at(-1)); }
function jump(delta, next) {
  landing = next; history.go(delta);
  setTimeout(() => { if (landing === next) land(); }, 1000); // 브라우저가 옮겼다고 알려 주지 않아도 멈춰 있지 않게
}
function land() { const next = landing; landing = null; keepTrail(next); return route(); }
// 다른 화면으로 간다. 지나온 화면이면 그 자리로 되돌아간다
function go(hash) {
  if (landing || hash === trail.at(-1)) return;
  const { back, next } = planMove(trail, hash);
  if (back > 1) return jump(1 - back, next);
  if (back) keepTrail(next); else { trail = next; history.pushState({ trail }, "", hash); }
  return route();
}
// 지금 화면을 다른 화면으로 바꾼다(기록에 남기지 않음)
function swap(hash) {
  const under = trail.slice(0, -1), i = under.indexOf(hash);
  if (i >= 0) return jump(i - under.length, under.slice(0, i + 1));
  keepTrail([...under, hash]);
  return route();
}
function startTrail() {
  const at = location.hash.length > 2 ? location.hash : HOME;
  if (history.state?.trail?.at(-1) === at) trail = history.state.trail;
  else { keepTrail([HOME]); if (at !== HOME) { trail = [HOME, at]; history.pushState({ trail }, "", at); } }
  // 화면 안의 링크도 go로 간다(새 탭으로 열기는 그대로)
  document.addEventListener("click", (e) => {
    const a = e.target.closest?.('a[href^="#/"]');
    if (!a || e.defaultPrevented || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault(); go(a.getAttribute("href"));
  });
  window.addEventListener("popstate", () => { if (landing && history.state?.trail) land(); });
  // 뒤로·앞으로 가기, 주소를 직접 고쳤을 때
  window.addEventListener("hashchange", () => {
    if (landing) return;
    const known = history.state?.trail;
    if (known) { if (!sameTrail(known)) { trail = known; route(); } return; } // 뒤로·앞으로 가기
    const { back, next } = planMove(trail, location.hash.length > 2 ? location.hash : HOME);
    if (back) jump(-back, next); else { keepTrail(next); route(); }
  });
}

// ── 시작 ──────────────────────────────────────────────
let seq = 0; // 화면을 옮길 때마다 하나씩 센다. 자료를 늦게 읽은 앞 화면(late)이 새 화면을 덮지 않게 한다
async function route() {
  const mine = ++seq, late = () => mine !== seq;
  const p = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  document.querySelectorAll(".sheet-wrap").forEach((s) => s.close());
  window.onresize = null;
  refreshStrip = null;
  $app.classList.remove("wide");
  if (!p.length) return viewList(late);
  if (p[0] === "settings") return viewSettings(p[1] === "relay", late);
  if (p[0] === "case") {
    const c = await store.getCase(p[1]);
    if (late()) return;
    if (!c) return go("#/");
    if (p[2] !== "item" && dropBlank(c)) await store.putCase(c); // 입력하지 않고 나온 빈 항목
    if (p[2] === "s") return viewCaseStep(c, p[3]);
    if (p[2] === "item") return p[4] === "all" ? viewItemAll(c, p[3]) : viewItemStep(c, p[3], p[4]);
    if (p[2] === "summary") return swap(stepHash(c, "done"));
    if (p[2] === "report") return viewReport(c);
    if (p[2] === "photos") return viewPhotos(c, late);
    if (p[2] === "entry") return viewEntry(c);
    return swap(stepHash(c, c.items.length ? "done" : "info"));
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
  startTrail();
  route();
  store.allCases().then((list) => { if (list.length) store.keepData(); }).catch(() => {});
  if ("serviceWorker" in navigator && location.protocol !== "file:") navigator.serviceWorker.register("sw.js").catch(() => {});
}
start();
