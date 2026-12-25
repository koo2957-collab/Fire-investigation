// 시험절차서.md 만들기 — tests/scenarios.mjs(시험 상황 8건)를 사람이 화면에서 그대로 따라 할 순서로 적는다.
// 사용: node tools/make-procedure.mjs   (시험 상황이나 질문 문구를 바꾸면 다시 실행)
// 금액·계산식은 계산 엔진에서 바로 뽑으므로 손으로 옮겨 적은 숫자가 없다.
// 질문 문구는 src/app.js의 PICK_Q·KEY_Q·questionOf와 같아야 한다(바꾸면 여기도 바꾼다).
import { readFileSync, writeFileSync } from "node:fs";
import { SCENARIOS, toItem } from "../tests/scenarios.mjs";
import { CATEGORIES, CAT } from "../src/forms.js";
import { calcCase, calcItem } from "../src/engine.js";

const load = (f) => JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url), "utf8"));
const ctx = { rules: load("rules.json"), householdGoods: load("householdGoods.json") };
const LOSS = load("lossRate.json");
const RATIO = load("facilityRatio.json");
const fmt = (n) => Number(n).toLocaleString("ko-KR");

// ── 화면 질문 문구 (src/app.js와 같게) ──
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
const pickerMainKey = (p) => (p.startsWith("price:") ? "price" : p === "businessLife" ? "life" : p === "turnover" ? "turnover" : p === "priceIndex" ? "priceIndexPct" : "unitPrice");
const josa = (w, a, b) => { const ch = w.replace(/[^가-힣]+$/, "").slice(-1); return ch && (ch.charCodeAt(0) - 0xac00) % 28 ? a : b; };
const isPick = (f) => f.picker && pickerMainKey(f.picker) === f.k;
function questionOf(f) {
  if (f.type === "loss") return "얼마나 탔나요?";
  if (isPick(f) && PICK_Q[f.picker]) return PICK_Q[f.picker];
  if (KEY_Q[f.k]) return KEY_Q[f.k];
  const w = f.label.replace(/\(.*\)$/, "");
  if (/천원|만원/.test(f.unit ?? "")) return `${w}${josa(w, "은", "는")} 얼마인가요?`;
  if (f.unit) return `${w}${josa(w, "은", "는")} 몇 ${f.unit}인가요?`;
  return `${w}${josa(w, "을", "를")} 입력하세요`;
}

// 표에서 직접 고를 수도 있는 값(선택 안내)
const TABLE_HINT = {
  "furniture/180": "표에서 고르려면: '상가·점포' → '중 180'",
  "furniture/90": "표에서 고르려면: '사무실' → '중 90'",
  "businessFacility/700": "표에서 고르려면: '나이트클럽, 디스코클럽, 극장식식당' → '하 700'",
  "businessFacility/375": "표에서 고르려면: '…PC방, 오락실, 다방' → '중 375'",
  "businessFacility/250": "표에서 고르려면: '독서실, 고시학원' → '중 250'",
};

const b = (v) => `**${typeof v === "number" ? fmt(v) : v}**`;

function steps(x, isFirstOfCat, prevMethod) {
  const cat = CAT[x.cat];
  const m = x.method ? cat.methods.find((mm) => mm.name === x.method) : cat.methods.find((mm) => mm.id === cat.def);
  const ask = Object.fromEntries(x.ask);
  const rows = [];
  rows.push(isFirstOfCat ? ["(앞 화면에서 [다음])", `첫 질문이 바로 나옴. 목록 화면이 보이면 [＋ ${cat.name} 추가] 누르기`] : ["(목록 화면)", `[＋ ${cat.name} 하나 더 추가] 누르기`]);
  rows.push([`어떤 ${cat.name} 피해인가요?`, `설명 칸에 '${x.label}' 입력 → [다음]`]);
  if (cat.methods.length > 1)
    rows.push(["어떻게 계산할까요?", `'${m.name}' 카드 누르기${prevMethod === m.id ? " (앞 항목 방식이 이미 골라져 있어도 한 번 누름)" : ""} → 자동으로 넘어감`]);
  for (const f of m.fields.filter((ff) => !AUTO_TEXT.has(ff.k) && !ff.opt)) {
    const q = questionOf(f), v = ask[f.k];
    if (f.type === "loss") {
      const opts = LOSS[f.table].options, o = opts.find((oo) => oo.value === x.loss);
      const dup = opts.filter((oo) => oo.value === x.loss).length > 1 ? " (같은 %의 카드가 여럿이면 맨 위 것. 어느 것이든 금액은 같음)" : "";
      rows.push([q, `${b(`${x.loss}%`)} 카드 「${o.desc}」 누르기${dup} → 확인 화면으로 넘어감`]);
    } else if (f.type === "pct") {
      rows.push([`${f.label}${josa(f.label, "은", "는")} 몇 %인가요?`, x.loss != null ? `${b(x.loss)} 입력 → [다음]` : `${f.def} 그대로 두고 [다음]`]);
    } else if (v?.opt) {
      rows.push([q, `${b(`'${v.opt}'`)} 카드 누르기 → 자동으로 넘어감`]);
    } else if (f.type === "quotes") {
      rows.push([q, `'견적 1' 칸에 ${b(v)} 입력 → [다음]`]);
    } else if (f.type === "text") {
      rows.push([q, "비워 두고 [다음]"]);
    } else if (v == null) {
      rows.push([q, f.def != null ? `${f.def} 그대로 두고 [다음]` : "비워 두고 [다음]"]);
    } else if (isPick(f)) {
      const extra = [];
      if (f.picker === "caseBuilding") extra.push(`또는 위 목록에서 이 사건 건물(${fmt(v)}천원/㎡) 줄을 누르면 단가·내용연수가 함께 채워지고, 내용연수 질문은 건너뜀`);
      const th = TABLE_HINT[`${x.cat}/${v}`]; if (th) extra.push(th);
      rows.push([q, `아래 [✏️ 직접 입력]을 펼쳐 ${f.label} 칸에 ${b(v)} 입력 → [다음]${extra.length ? `<br>　${extra.join("<br>　")}` : ""}`]);
    } else {
      rows.push([q, `${b(v)} 입력 → [다음]`]);
    }
  }
  return { rows, m };
}

const out = [];
const P = (...l) => out.push(...l);
P("# 화재피해액 계산 프로그램 시험절차서",
  "",
  "2026 화재피해액 산정매뉴얼 제5장의 산정 예시 8건을 프로그램 화면에 그대로 입력해 보고, 화면에 나온 금액이 매뉴얼 금액과 같은지 직접 확인하는 절차입니다.",
  "",
  "## 1. 시험 전에",
  "",
  "- **열기**: PC는 크롬에서 앱 주소, 휴대폰은 설치한 앱을 엽니다. 시험에는 인터넷도 중계 서버도 필요 없습니다(주소 조회는 쓰지 않음).",
  "- **단위**: 금액은 모두 **천원**, 면적은 ㎡입니다. 쉼표는 넣지 않아도 됩니다.",
  "- **새 사건으로**: 시험 상황 하나마다 첫 화면에서 [+ 새 사건]을 눌러 새로 시작합니다. 끝난 시험 사건은 첫 화면 목록에서 지워도 됩니다.",
  "- **화면 구성**: 맨 위 ‹ 는 이전 화면, ✕ 는 사건 목록입니다. 맨 아래 노란 버튼으로 다음 화면에 갑니다. 카드를 고르는 질문은 누르면 저절로 다음 질문으로 넘어갑니다.",
  "- **안 나오는 질문**: 표에서 골라 내용연수가 이미 정해지면 그 질문은 나오지 않습니다. 확인 화면에서 값을 보고 고칠 수 있습니다.",
  "- **입력을 잘못했을 때**: 확인 화면의 각 줄 오른쪽 [수정]을 누르면 그 질문으로 돌아갑니다.",
  "",
  "## 2. 표 읽는 법",
  "",
  "- 왼쪽은 화면 위쪽에 크게 나오는 **질문**, 오른쪽은 **할 일**입니다. 굵은 글씨가 넣거나 고를 값입니다.",
  "- \"[✏️ 직접 입력]을 펼쳐\"는 표에서 고르는 질문(신축단가·단가 등)에서 표 아래쪽 '✏️ 직접 입력'을 눌러 숫자를 바로 넣으라는 뜻입니다. 매뉴얼 예시의 숫자를 그대로 넣기 위해서입니다.",
  "- 한 항목을 다 넣으면 확인 화면에 **이 항목 피해액**이 크게 나옵니다. 표 아래 \"✅ 확인\"의 금액과 같아야 합니다. 그 밑의 계산식도 함께 보입니다.",
  "- 화면 맨 아래의 '예상 총 피해액'은 입력하는 동안 계속 바뀝니다. 최종 확인은 마지막 **결과** 화면에서 합니다.",
  "",
  "## 3. 합격 기준",
  "",
  "- 항목마다 '이 항목 피해액'이 기대 금액과 **1천원도 틀리지 않고** 같을 것.",
  "- 결과 화면의 피해액 합계, 잔존물제거비, 부동산, 동산, 총 피해액이 모두 기대 금액과 같을 것.",
  "- 매뉴얼 자체에 계산 오기가 있는 상황(2, 5, 6)은 각 상황의 '⚠ 매뉴얼 오기' 설명을 따릅니다.",
  "");

const order = (id) => CATEGORIES.findIndex((c) => c.id === id);
P("## 4. 시험 상황 한눈에", "", "| 번호 | 시험 상황 | 매뉴얼 | 항목 수 | 기대 총 피해액(천원) |", "|---|---|---|---|---|");
for (const s of SCENARIOS) P(`| ${s.no} | ${s.title.replace(/ \(.*\)$/, "")} | ${s.page} | ${s.items.length} | ${fmt(s.total.total)}${s.manual ? ` (매뉴얼 표기 ${fmt(s.manual.total)})` : ""} |`);
P("");

for (const s of SCENARIOS) {
  const items = s.items.map((x, i) => ({ x, i })).sort((a, c) => order(a.x.cat) - order(c.x.cat) || a.i - c.i).map((o) => o.x);
  const engineItems = items.map((x) => toItem(x, ctx.householdGoods.houseType));
  const r = calcCase(engineItems, ctx);
  const cats = [...new Set(items.map((x) => x.cat))];
  const totalSteps = 2 + cats.length + 1;
  P("---", "", `## 시험 ${s.no}. ${s.title}`, "", `**상황**: ${s.story}`, "");
  if (s.note) P(`> ⚠ **매뉴얼 오기**: ${s.note}`, "");
  P(`### 1 / ${totalSteps} 기본정보 — "언제, 어디서 난 화재인가요?"`, "",
    `- 대상명에 \`시험 ${s.no}. ${s.title.replace(/ \(.*\)$/, "")}\` 입력. 나머지 칸은 비워 둡니다.`,
    "- [다음: 피해대상]", "",
    `### 2 / ${totalSteps} 피해대상 — "무엇이 탔나요?"`, "",
    `- ${cats.map((id) => `**${CAT[id].icon} ${CAT[id].name}**`).join(", ")} 칸을 눌러 고릅니다(노랗게 표시됨). 다른 칸은 고르지 않습니다.`,
    `- [다음: ${CAT[cats[0]].name}]`, "");
  cats.forEach((id, ci) => {
    const cat = CAT[id];
    const list = items.filter((x) => x.cat === id);
    P(`### ${3 + ci} / ${totalSteps} ${cat.icon} ${cat.name} (${cat.group}) — ${list.length}건`, "");
    let prev = null;
    list.forEach((x, k) => {
      const { rows, m } = steps(x, k === 0, prev);
      prev = m.id;
      const res = calcItem(toItem(x, ctx.householdGoods.houseType), ctx);
      P(`#### ${list.length > 1 ? `${cat.name} ${k + 1}. ` : ""}${x.label}`, "", "| 화면 질문 | 할 일 |", "|---|---|");
      for (const [q, a] of rows) P(`| ${q} | ${a} |`);
      P("", `✅ **확인**: 이 항목 피해액 **${fmt(x.expect)}천원**　·　계산식 \`${res.formula}\``,
        `　→ [저장 · ${cat.name} 목록으로]　　앱 표시: ________ 천원　□ 일치`, "");
    });
    const sub = list.reduce((a, x) => a + x.expect, 0);
    P(`${cat.name} 목록 위에 **${cat.name} ${list.length}건 ${fmt(sub)}천원**이 보이면 [다음: ${ci + 1 < cats.length ? CAT[cats[ci + 1]].name : "결과"}]`, "");
  });
  P(`### ${totalSteps} / ${totalSteps} 결과 — "산정 결과입니다"`, "", "| 결과 화면의 줄 | 기대 금액(천원) | 앱 표시 | 일치 |", "|---|---|---|---|");
  for (const id of cats) P(`| ${CAT[id].name}${CAT[id].group === "부동산" ? " (부동산)" : ""} | ${fmt(r.byCategory[id])} | | □ |`);
  P(`| 피해액 합계 | **${fmt(s.total.subtotal)}** | | □ |`,
    `| 잔존물제거비 (×10%) | **${fmt(s.total.debris)}** | | □ |`,
    `| 부동산 (소계×1.1) | ${fmt(r.realEstateSubtotal)} → **${fmt(s.total.realEstate)}** | | □ |`,
    `| 동산 (소계×1.1) | ${fmt(r.movableSubtotal)} → **${fmt(s.total.movable)}** | | □ |`,
    `| **총 피해액** (맨 위 검은 카드) | **${fmt(s.total.total)}** | | □ |`, "");
  if (s.manual) P(`매뉴얼에는 총 피해액이 ${fmt(s.manual.total)}천원으로 적혀 있지만 위 '⚠ 매뉴얼 오기' 때문에 ${fmt(s.total.total)}천원이 맞습니다.`, "");
}

P("---", "", "## 5. 금액이 다를 때", "",
  "1. 그 항목의 확인 화면에서 값들을 위 표와 한 줄씩 비교합니다(특히 경과연수·내용연수·손해율 카드).",
  "2. 손해율 카드를 다시 누르면 그 카드의 기본 손해율로 돌아갑니다. '조정 손해율' 칸에 다른 숫자가 남아 있지 않은지 봅니다.",
  "3. 입력이 같은데도 금액이 다르면 화면을 캡처해 알려 주세요. 프로그램 오류로 보고 고칩니다.", "",
  "## 6. 같은 시험을 자동으로 돌리는 방법(개발용)", "",
  "이 절차서와 같은 자료(`tests/scenarios.mjs`)로 프로그램이 스스로 확인할 수도 있습니다.", "",
  "- `npm test` — 계산 엔진이 8건의 기대 금액을 내는지",
  "- `npm run serve` 후 `npm run test:scenarios` — 크롬을 띄워 이 절차서 순서대로 화면을 눌러 보고 금액을 비교", "",
  `이 문서는 \`node tools/make-procedure.mjs\`로 만들었습니다. 시험 상황을 고치면 다시 실행하세요.`, "");

writeFileSync(new URL("../시험절차서.md", import.meta.url), out.join("\n"));
console.log(`시험절차서.md — 시험 상황 ${SCENARIOS.length}건, ${out.length}줄`);
