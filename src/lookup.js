// 주소 연동 결과(건축물대장·실거래가·공시지가)를 매뉴얼 입력값으로 바꾸는 순수 함수 모음.
// 화면·네트워크와 분리 — Node 테스트로 확인한다.
import { elapsedYears, roundHalfUp } from "./engine.js";

// 건축물대장 주용도 → 별표4 대분류
const CAT_OF_PURPOSE = [
  [/단독주택/, "단독주택"], [/공동주택/, "공동주택"], [/근린생활/, "근린생활시설"], [/창고/, "창고시설"], [/공장/, "공장"],
  [/숙박/, "숙박시설"], [/업무/, "업무시설"], [/판매/, "판매시설"], [/위락/, "위락시설"], [/운동/, "운동시설"],
  [/의료|장례/, "의료시설"], [/문화.*집회|집회/, "관람집회시설"], [/교육연구/, "교육연구시설"], [/위험물/, "위험물 저장시설"],
  [/자동차/, "자동차 관련시설"], [/종교/, "종교시설"], [/노유자/, "노유자시설"], [/동물|식물/, "동식물 관련시설"],
];
// 기타용도(etcPurps) 낱말 → 별표4 용도 이름에 들어 있는 낱말
const USE_WORDS = [
  [/아파트/, "아파트"], [/다세대/, "다세대주택"], [/연립/, "연립주택"], [/다가구/, "다가구주택"], [/기숙사/, "기숙사"],
  [/오피스텔/, "오피스텔"], [/사무소|사무실/, "사무실"], [/청사/, "공공청사"], [/점포|소매|상가|근린생활|음식/, "점포,상가"],
  [/목욕/, "목욕탕"], [/사우나/, "사우나"], [/저온/, "저온창고"], [/냉동/, "냉동"], [/여관|여인숙|모텔/, "여관"], [/호텔/, "호텔"],
  [/콘도/, "콘도미니엄"], [/백화점/, "백화점"], [/할인|마트/, "대형할인점"], [/유흥|단란/, "유흥주점"], [/수영/, "수영장"],
  [/볼링/, "볼링장"], [/체육/, "체육관"], [/병원|의원/, "병원"], [/장례/, "장례식장"], [/예식/, "예식장"], [/영화|극장|공연/, "영화관"],
  [/학교/, "학교"], [/주유/, "주유소"], [/주차/, "주차빌딩"], [/교회|성당/, "교회"], [/유치원|어린이집/, "유치원"], [/축사|우사|돈사|계사/, "축사"],
  [/아파트형공장|지식산업/, "아파트형공장"], [/공장|제조/, "공장"], [/창고/, "창고"],
  [/단독주택|주택/, "일반주택"],
];
// 건축물대장 구조 → 별표4 구조 낱말(앞의 것이 더 구체적)
const STRUCT_WORDS = [
  [/철골철근콘크리트/, "철골철근콘크리트조"], [/경량철골/, "경량철골조"], [/철근콘크리트|프리캐스트|^콘크리트/, "철근콘크리트조"],
  [/철골콘크리트/, "철골철근콘크리트조"], [/철골|강구조|강파이프|철파이프|트러스/, "철골조"], [/치장벽돌/, "치장벽돌조"],
  [/블록/, "블록조"], [/벽돌|조적/, "벽돌조"], [/통나무/, "목조(통나무)"], [/목/, "목조"], [/컨테이너/, "컨테이너"],
];
const ROOF_WORDS = [[/콘크리트|슬래브/, "슬래브"], [/기와/, "기와"], [/슬레이트/, "슬레이트"], [/판넬|패널/, "판넬"], [/아스팔트|슁글/, "슁글"]];

const first = (rules, text) => rules.find(([re]) => re.test(text ?? ""))?.[1] ?? null;

// 아파트 층수 구분(별표4 주석): 5층 이하 저층형, 6~14층 고층형, 15층 이상 초고층형
export function apartmentClass(floors) {
  if (!(floors > 0)) return null;
  return floors <= 5 ? "저층형" : floors <= 14 ? "고층형" : "초고층형";
}

export function registerKeys(t) {
  const strctText = `${t.strct ?? ""} ${t.etcStrct ?? ""}`;
  const panel = /판넬|패널/.test(strctText);
  return {
    cat: first(CAT_OF_PURPOSE, t.mainPurps),
    use: first(USE_WORDS, t.etcPurps) ?? first(USE_WORDS, t.mainPurps),
    // 별표4에서 판넬은 대개 지붕·외벽 마감(예: 철골조 … 샌드위치판넬잇기). 주구조가 따로 없을 때만 조립식 판넬조로 본다.
    struct: first(STRUCT_WORDS, t.strct) ?? first(STRUCT_WORDS, t.etcStrct) ?? (panel ? "판넬" : null),
    roof: panel ? "판넬" : first(ROOF_WORDS, `${t.roof ?? ""} ${t.etcRoof ?? ""}`),
    aptClass: /아파트/.test(t.etcPurps ?? "") ? apartmentClass(t.grndFlr) : null,
  };
}

// 별표4 구조 이름의 첫 낱말(주요구조체)로 비교 — '철근콘크리트조'가 '철골철근콘크리트조'에, '철골조'가 '경량철골조'에 걸리지 않게
export function structMatch(rowStruct, kw) {
  const head = rowStruct.split(" ")[0];
  if (kw === "판넬") return /판넬|패널/.test(head);
  if (kw === "벽돌조" || kw === "블록조") return head.endsWith(kw);
  return head.startsWith(kw);
}

// 별표4 행에 점수를 매겨 후보를 고른다. 반환: [{ row, score, why[] }] (점수 높은 순)
export function buildingCandidates(rows, t, limit = 20) {
  const k = registerKeys(t);
  const scored = rows.map((row, i) => {
    let score = 0; const why = [];
    if (k.cat && row.cat === k.cat) { score += 3; why.push(`대분류 ${k.cat}`); }
    if (k.use && row.use.includes(k.use)) { score += 4; why.push(`용도 ${k.use}`); }
    if (k.struct && structMatch(row.struct, k.struct)) { score += 3; why.push(`구조 ${k.struct}`); }
    if (k.roof && row.struct.includes(k.roof)) { score += 1; why.push(`지붕 ${k.roof}`); }
    if (k.aptClass && row.use === "아파트") {
      if (row.struct.includes(`(${k.aptClass})`)) { score += 3; why.push(`${k.aptClass}(지상 ${t.grndFlr}층)`); }
      else score -= 2;
    }
    return { row, score, why, i };
  });
  return scored.filter((s) => s.score > 0).sort((a, b) => b.score - a.score || a.i - b.i).slice(0, limit);
}

// 사용승인일 YYYYMMDD → YYYY-MM-DD
export function approvalDate(s) {
  const m = /^(\d{4})(\d{2})(\d{2})$/.exec(String(s ?? "").trim());
  if (!m || m[2] === "00") return null;
  return `${m[1]}-${m[2]}-${m[3] === "00" ? "01" : m[3]}`;
}
export function elapsedFromApproval(useAprDay, fireDate) {
  const from = approvalDate(useAprDay);
  if (!from || !fireDate) return null;
  let elapsed;
  try { elapsed = elapsedYears(from, fireDate); } catch { return null; } // 화재일이 사용승인일보다 앞섬
  return { elapsed, note: `건축물대장 사용승인일 ${from} ~ 화재일 ${fireDate}` };
}

// 가재도구 주택종류(표3-11) — 건축물대장 기타용도로 추정
export function houseTypeOf(t) {
  const s = `${t.mainPurps ?? ""} ${t.etcPurps ?? ""}`;
  if (/아파트/.test(s)) return "apt";
  if (/연립|다세대|기숙사/.test(s)) return "otherMulti";
  if (/단독|다가구|다중/.test(s)) return "detached";
  return "otherHouse";
}

export const isMultiHome = (t) => !!t && ["apt", "otherMulti"].includes(houseTypeOf(t));
// 한 집만 사는 단독주택이면 건물 연면적이 곧 집 면적이다. 다가구·점포 겸용처럼 다른 용도나 다른 집이 섞이면 쓰지 않는다
export function wholeHouseArea(t) {
  if (!t || !(t.totArea > 0) || t.mainAtch === "부속건축물" || t.hhld > 1 || t.ho > 1) return null;
  const s = `${t.mainPurps ?? ""} ${t.etcPurps ?? ""}`;
  return /단독주택/.test(s) && !s.replace(/단독주택|농가주택|주택|1가구|1세대|[\s(),.·]/g, "") ? t.totArea : null;
}

// 실거래 기간: 화재월 포함 직전 n개월 (YYYYMM)
export function tradeMonths(fireDate, n = 6) {
  const d = new Date(fireDate || Date.now());
  const out = [];
  for (let i = 0; i < n; i++) {
    const x = new Date(d.getFullYear(), d.getMonth() - i, 1);
    out.push(`${x.getFullYear()}${String(x.getMonth() + 1).padStart(2, "0")}`);
  }
  return out;
}

// ㎡당 주택가격(만원) — 매뉴얼: 피해주택 또는 인근 공동주택 ㎡당 평균가
// 같은 단지 거래가 있으면 그것만, 없으면 같은 법정동, 그것도 없으면 시군구 전체
const normName = (s) => String(s ?? "").replace(/\s+|아파트$/g, "");
export function pricePerM2(trades, { aptNm, umdNm } = {}) {
  const valid = trades.filter((t) => !t.canceled && t.amount > 0 && t.area > 0);
  const scopes = [
    ["같은 단지", (t) => aptNm && normName(t.aptNm) === normName(aptNm) && (!umdNm || t.umdNm === umdNm)],
    ["같은 법정동", (t) => umdNm && t.umdNm === umdNm],
    ["시군구 전체", () => true],
  ];
  for (const [scope, f] of scopes) {
    const list = valid.filter(f);
    if (!list.length) continue;
    const per = list.map((t) => t.amount / t.area);
    const mean = per.reduce((a, b) => a + b, 0) / per.length;
    return {
      scope, n: list.length, priceManwon: roundHalfUp(mean), min: roundHalfUp(Math.min(...per)), max: roundHalfUp(Math.max(...per)),
      canceledExcluded: trades.length - valid.length,
    };
  }
  return null;
}

// 동·호 표기: 대장마다 '101동/101', '1203호/1203', '제1203호'처럼 다르고 API는 글자 그대로 비교한다
const unitKey = (s) => String(s ?? "").replace(/\s|제|동$|호$/g, "").toUpperCase();
export function unitQueries(dong, ho) {
  const forms = (v, tail) => { const k = String(v ?? "").replace(/\s/g, "").replace(/^제/, "").replace(new RegExp(`${tail}$`), ""); return k ? [k + tail, k, `제${k}${tail}`] : []; };
  const hos = forms(ho, "호"), dongs = forms(dong, "동");
  if (!hos.length) return [];
  // 가장 흔한 표기부터. 마지막 묶음은 동 없이 찾아 결과에서 동을 고른다
  const pair = (ds, hs) => ds.flatMap((dongNm) => hs.map((hoNm) => ({ dongNm, hoNm })));
  const alone = hos.map((hoNm) => ({ dongNm: "", hoNm }));
  return dongs.length ? [pair(dongs.slice(0, 2), hos.slice(0, 2)), [...pair(dongs.slice(2), hos), ...pair(dongs.slice(0, 2), hos.slice(2))], alone] : [alone];
}
// 검색어 끝에 붙인 동·호를 떼어 낸다: '낙동대로 398 101동 1203호' → 주소만 검색하고 동·호는 집 면적 찾기에 쓴다
export function splitUnit(text) {
  const s = String(text ?? "").trim();
  const m = /^(.*?\S)\s+(?:제?(\d+|[A-Za-z가-하])동\s*)?제?([A-Za-z]?\d+)호$/.exec(s);
  return m ? { q: m[1], dong: m[2] ? `${m[2]}동` : "", ho: `${m[3]}호` } : { q: s, dong: "", ho: "" };
}
// 찾은 행 중 그 동·호의 것만. 동을 적지 않았거나 대장에 동 이름이 없으면 하나로 정해질 때만 쓴다
export function matchUnits(items, dong, ho) {
  const same = items.filter((u) => unitKey(u.hoNm) === unitKey(ho));
  const hit = dong ? same.filter((u) => unitKey(u.dongNm) === unitKey(dong)) : [];
  if (hit.length) return hit;
  const dongs = [...new Set(same.map((u) => unitKey(u.dongNm)))];
  return dongs.length === 1 && (!dong || !dongs[0]) ? same : [];
}

// 전유부 면적: '전유'만 합산
export function exclusiveArea(units) {
  const own = units.filter((u) => /전유/.test(u.kind ?? "") && u.area > 0);
  return own.length ? roundHalfUp(own.reduce((a, u) => a + u.area, 0), 2) : null;
}

const fmtN = (v) => (v == null ? "" : Number(v).toLocaleString("ko-KR", { maximumFractionDigits: 2 }));
export function titleSummary(t) {
  const use = [t.mainPurps, t.etcPurps && t.etcPurps !== t.mainPurps ? `(${t.etcPurps})` : ""].join("");
  const strct = [t.strct || t.etcStrct, t.roof ? `${t.roof} 지붕` : ""].filter(Boolean).join(", ");
  const flr = [t.grndFlr != null ? `지상 ${t.grndFlr}층` : "", t.ugrndFlr ? `지하 ${t.ugrndFlr}층` : ""].filter(Boolean).join("/");
  const apr = approvalDate(t.useAprDay);
  return [t.dongNm || t.bldNm, use, strct, flr, t.totArea != null ? `연면적 ${fmtN(t.totArea)}㎡` : "", apr ? `사용승인 ${apr}` : ""].filter(Boolean).join(" · ");
}
// 건축물대장(표제부) 보기: [이름, 값] — 받은 값만
export function registerRows(t) {
  const both = (a, b) => [a, b && b !== a ? `(${b})` : ""].filter(Boolean).join(" ");
  const n = (v, unit) => (v ? `${fmtN(v)}${unit}` : "");
  return [
    ["건물 이름", [t.bldNm, t.dongNm].filter(Boolean).join(" ")], ["도로명주소", t.newPlatPlc], ["지번", t.platPlc],
    ["대장 종류", [t.regKind, t.mainAtch].filter(Boolean).join(" · ")], ["용도", both(t.mainPurps, t.etcPurps)],
    ["구조", both(t.strct, t.etcStrct)], ["지붕", both(t.roof, t.etcRoof)],
    ["층수", [t.grndFlr ? `지상 ${t.grndFlr}층` : "", t.ugrndFlr ? `지하 ${t.ugrndFlr}층` : ""].filter(Boolean).join(" / ")],
    ["연면적", n(t.totArea, "㎡")], ["건축면적", n(t.archArea, "㎡")], ["세대·호수", [n(t.hhld, "세대"), n(t.ho, "호")].filter(Boolean).join(" · ")],
    ["사용승인일", approvalDate(t.useAprDay) ?? ""],
  ].filter(([, v]) => v);
}
export const periodLabel = (months) => {
  const s = [...months].sort();
  const f = (m) => `${m.slice(0, 4)}.${m.slice(4)}`;
  return s.length > 1 ? `${f(s[0])}~${f(s[s.length - 1])}` : f(s[0] ?? "");
};

// ── 주소 조회값 자동 입력 ──
// 항목(item)에 넣을 수 있는 값: { 칸: { v 값, why 화면 설명, note 조사서 근거 } }
export const siteTitle = (site) => site?.titles?.[site.titleIdx ?? 0] ?? null;
export function sitePrefill(site, item, fireDate, { label = false } = {}) {
  const out = {};
  const t = siteTitle(site);
  const byAge = (item.category === "building" && item.method === "standard") || (item.category === "facility" && ["simple", "actual"].includes(item.method));
  if (t && byAge) {
    const e = elapsedFromApproval(t.useAprDay, fireDate);
    if (e) out.elapsed = { v: e.elapsed, why: e.note, elapsedNote: e.note, note: `건축물대장 ${titleSummary(t)}` };
  }
  if (label && t?.dongNm && item.category === "building") out.label = { v: t.dongNm };
  if (site && item.category === "householdGoods" && item.method === "simple") {
    const type = t ? houseTypeOf(t) : "otherHouse";
    if (type !== "otherHouse") out.houseType = { v: type, why: "건축물대장 용도" }; // 용도로 알 수 없으면 묻는다
    const u = site.unit, p = site.price, whole = wholeHouseArea(t);
    if (u?.area) {
      const why = `건축물대장 전유면적(${[u.dongNm, u.hoNm].filter(Boolean).join(" ")})`;
      out.areaM2 = { v: u.area, why, note: `주택면적 ${fmtN(u.area)}㎡: ${why}` };
    } else if (whole) {
      const why = "건축물대장 연면적(단독주택)";
      out.areaM2 = { v: whole, why, note: `주택면적 ${fmtN(whole)}㎡: ${why}` };
    }
    if (p) {
      const why = `${p.source}, ${p.scope} ${p.n}건 평균(${p.period})`;
      out.priceManwon = { v: p.priceManwon, why, note: `주택가격 ㎡당 ${fmtN(p.priceManwon)}만원: ${why}` };
    }
  }
  return out;
}
// 이 칸의 값이 자동으로 넣은 그대로인가(직접 고쳤으면 아님)
export const isAuto = (item, k) => !!item.auto?.[k] && item[k] === item.auto[k].v && (k !== "elapsed" || item.elapsedNote === item.auto[k].elapsedNote);
// 빈 칸과 '자동으로 넣은 그대로인 칸'만 새 조회값으로 맞춘다. 직접 적은 값은 건드리지 않는다.
export function syncPrefill(item, site, fireDate, opt) {
  const want = sitePrefill(site, item, fireDate, opt);
  const auto = { ...item.auto };
  for (const k of new Set([...Object.keys(want), ...Object.keys(auto)])) {
    const mine = isAuto(item, k), empty = item[k] == null || item[k] === "";
    if (want[k] && (mine || empty)) {
      item[k] = want[k].v; auto[k] = want[k];
      if (k === "elapsed") item.elapsedNote = want[k].elapsedNote;
    } else {
      if (mine) { if (k === "label") item.label = ""; else delete item[k]; if (k === "elapsed") delete item.elapsedNote; }
      delete auto[k];
    }
  }
  if (Object.keys(auto).length) item.auto = auto; else delete item.auto;
  return item;
}
export const autoNotes = (item) => Object.keys(item.auto ?? {}).filter((k) => item.auto[k].note && isAuto(item, k)).map((k) => item.auto[k].note);
