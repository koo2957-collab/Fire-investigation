// 산정대상별 입력 화면 정의 — 매뉴얼의 산정방식 순서(장부·감정 → 재구입비 → 수리비)를 따른다.
// field: { k, label, unit, type: num|int|text|select|seg|loss|pct|quotes, picker, helper, options, def, hint, q, opt }
// q: 화면에 크게 묻는 말(없으면 questionOf가 정한다), blank: 모르면 비워 두어도 되는 칸
// opt: 드물게 쓰거나 값이 정해진 칸 — 따로 묻지 않고 확인 화면에서 보고 고친다. 비면 def, def도 없으면 '없음'
import { newCostName } from "./engine.js";

// 경과연수를 세기 시작하는 날은 대상마다 다르다(제2·3장, 제4장 서식 작성): [묻는 말, 기준일]
const SINCE = {
  building: ["지은 지 몇 년 됐나요?", "사용승인일(불분명하면 실제 사용한 날)"],
  facility: ["설치한 지 몇 년 됐나요?", "설치일(준공일·사용일)"],
  structure: ["지은 지 몇 년 됐나요?", "준공일이나 사용일"],
  businessFacility: ["설치한 지 몇 년 됐나요?", "설치일"],
  machinery: ["만든 지 몇 년 됐나요?", "제작일"],
  tools: ["만든 지 몇 년 됐나요?", "제작일"],
  otherTransport: ["만든 지 몇 년 됐나요?", "제작일"],
  furniture: ["산 지 몇 년 됐나요?", "구입일"],
  householdGoods: ["산 지 몇 년 됐나요?", "구입일"],
  other: ["산 지 몇 년 됐나요?", "구입일이나 제작일"],
};
const elapsed = (cat) => ({ k: "elapsed", label: "경과연수", unit: "년", type: "num", helper: "elapsed", q: SINCE[cat][0], from: SINCE[cat][1], hint: `${SINCE[cat][1]}부터 사고일까지(1년 미만 버림). 모르면 관계자 진술·자료로 정하세요` });
const life = (picker) => ({ k: "life", label: "내용연수", unit: "년", type: "int", picker });
const LIFE50 = { ...life(), def: 50, opt: true }; // 구축물은 50년으로 정해져 있다(제4장)
const area = (hint = "소실면적(바닥면적). 그을음·물 피해를 입은 곳도 넣습니다") => ({ k: "area", label: "소실면적", unit: "㎡", type: "num", hint });
const loss = (table) => ({ k: "lossRate", label: "손해율", type: "loss", table });
const pctLoss = (hint) => ({ k: "lossRate", label: "손해율", unit: "%", type: "pct", def: 100, hint });
const FULL = { ...pctLoss(), opt: true }; // 매뉴얼에 손해율이 따로 없거나 늘 100%인 방식
const txt = (k, label, hint) => ({ k, label, type: "text", hint });
const spec = txt("spec", "규격·형식", "모델명·제조사·용량 등 (조사서용, 표에서 고르면 자동 입력)");
const qty = { k: "qty", label: "수량", unit: "개", type: "num", def: 1 };
const salvage = { k: "salvage", label: "환입금액", unit: "천원", type: "num", opt: true, hint: "남은 물건을 팔거나 돌려받은 돈이 있으면 피해액에서 뺍니다" };
const NEW_Q = { building: "새로 지으면", structure: "새로 지으면", facility: "새로 설치하면", businessFacility: "새로 설치하면" };
const quotes = (cat) => ({ k: "quotes", label: "수리비 견적", unit: "천원", type: "quotes", hint: `2곳 이상 받아 평균합니다${NEW_Q[cat] ? ". 폐기물 처리비는 빼세요(잔존물제거비와 겹침)" : ""}` });
const repair = (cat, { picker, extra = [], life: lifeField = life(picker) }) => ({ id: "repair", name: "수리비", desc: "수리할 수 있고 견적이 있을 때", fields: [
  quotes(cat),
  { k: "replacementCost", label: newCostName(cat), unit: "천원", type: "num", picker, blank: true, q: `${NEW_Q[cat] ?? "새로 사면"} 얼마인가요?`, hint: "수리비가 이 금액의 20% 미만이면 감가하지 않습니다. 모르면 비워 두세요" },
  ...extra, elapsed(cat), lifeField,
] });

const STOCK_HINT = "조금 그을려도 팔 수 없으면 100%, 견본·전시·진열품은 50~80%. 남은 물건을 팔아 받은 돈은 확인 화면의 '환입금액'에 넣으세요";

export const CATEGORIES = [
  {
    id: "building", name: "건물", group: "부동산", icon: "🏠", def: "standard",
    methods: [
      { id: "standard", name: "신축단가", desc: "신축단가 × 소실면적 × 잔가율 × 손해율", fields: [
        { k: "unitPrice", label: "신축단가", unit: "천원/㎡", type: "num", picker: "building" },
        txt("use", "용도", "별표4에서 고르면 자동 입력"), txt("struct", "구조(급수)"),
        area(), elapsed("building"), { ...life("building"), hint: "모델하우스·가설건물은 세워 두기로 한 기간을 넣으세요" }, loss("building")] },
      { id: "demolition", name: "철거예정", desc: "잔가율 = 0.2 + 0.8 × 잔여내용연수/내용연수", fields: [
        { k: "unitPrice", label: "신축단가", unit: "천원/㎡", type: "num", picker: "building" },
        txt("use", "용도", "별표4에서 고르면 자동 입력"), txt("struct", "구조(급수)"),
        area(),
        { k: "remainingLife", label: "잔여내용연수(사고일~철거일)", unit: "년", type: "num" },
        life("building"), loss("building")] },
      { id: "cultural", name: "문화재", desc: "전문가 감정가, 감가 없음", fields: [
        { k: "appraisal", label: "감정가", unit: "천원", type: "num" }] },
      repair("building", { life: life("building") }),
    ],
  },
  {
    id: "facility", name: "부대설비", group: "부동산", icon: "🔌", def: "simple",
    methods: [
      { id: "simple", name: "간이(재설비비율)", desc: "신축단가 × 소실면적 × 재설비비율 × 잔가율 × 손해율", fields: [
        { k: "unitPrice", label: "건물 신축단가", unit: "천원/㎡", type: "num", picker: "caseBuilding" },
        area("소실면적. 피해를 입은 설비가 있는 곳의 바닥면적을 넣습니다"),
        { k: "ratio", label: "설비 구성", type: "select", source: "facilityRatio" },
        elapsed("facility"), life("caseBuilding"), loss("facility")] },
      { id: "actual", name: "실질(별표5 단가)", desc: "일부 설비만 있거나 특수설비일 때", fields: [
        { k: "unitPrice", label: "단위당 단가", unit: "천원", type: "num", picker: "facilityUnit" },
        txt("kind", "설비종류", "별표5에서 고르면 자동 입력"),
        { k: "units", label: "피해단위(면적·개소 등)", type: "num", hint: "앞에서 고른 단가의 단위(㎡·개소·대 등)로 넣으세요" },
        elapsed("facility"), life("caseBuilding"), loss("facility")] },
      repair("facility", { life: life("caseBuilding") }),
    ],
  },
  {
    id: "structure", name: "구축물", group: "부동산", icon: "🧱", def: "simple",
    methods: [
      { id: "book", name: "회계장부", desc: "장부가액 × 피해비율 × 손해율 (감가 없음)", fields: [
        { k: "bookValue", label: "장부상 구축물가액", unit: "천원", type: "num" },
        { k: "damagedUnits", label: "피해단위", type: "num" }, { k: "totalUnits", label: "전체단위", type: "num" },
        loss("building")] },
      { id: "originalCost", name: "원시건축비", desc: "원시건축비 × 물가상승률 × 피해비율 × 잔가율 × 손해율", fields: [
        { k: "originalCost", label: "원시건축비", unit: "천원", type: "num" },
        elapsed("structure"),
        { k: "priceIndexPct", label: "물가상승률(표3-4)", unit: "%", type: "num", picker: "priceIndex" },
        { k: "damagedUnits", label: "피해단위", type: "num" }, { k: "totalUnits", label: "전체단위", type: "num" },
        LIFE50, loss("building")] },
      { id: "simple", name: "간이(표3-3)", desc: "단위당 단가 × 소실단위 × 잔가율 × 손해율", fields: [
        { k: "unitPrice", label: "단위당 단가", unit: "천원", type: "num", picker: "structureUnit" },
        { k: "units", label: "소실단위(m·㎡·㎥)", type: "num", hint: "앞에서 고른 단가의 단위로 넣으세요" },
        elapsed("structure"), LIFE50, loss("building")] },
      repair("structure", { life: LIFE50 }),
    ],
  },
  {
    id: "businessFacility", name: "영업시설", group: "부동산", icon: "🏪", def: "simple",
    methods: [
      { id: "simple", name: "간이(업종별)", desc: "㎡당 단가 × 소실면적 × 잔가율 × 손해율 (일반주택 제외)", fields: [
        { k: "unitPrice", label: "㎡당 재시설비", unit: "천원/㎡", type: "num", picker: "business" },
        txt("industry", "업종", "표3-5에서 고르면 자동 입력"),
        area(), elapsed("businessFacility"), life("businessLife"), loss("businessFacility")] },
      repair("businessFacility", { life: life("businessLife") }),
    ],
  },
  {
    id: "machinery", name: "기계장치", group: "동산", icon: "⚙️", def: "replacement",
    methods: [
      { id: "appraisal", name: "감정평가서", desc: "감정 현재가액 × 손해율", fields: [{ k: "value", label: "감정 현재가액", unit: "천원", type: "num" }, loss("machinery")] },
      { id: "book", name: "회계장부", desc: "장부 현재가액 × 손해율", fields: [{ k: "value", label: "장부 현재가액", unit: "천원", type: "num" }, loss("machinery")] },
      { id: "replacement", name: "재구입비", desc: "재구입비 × 잔가율 × 손해율 (가동 중이면 잔가율 최소 10%)", fields: [
        { k: "price", label: "재구입비(1대)", unit: "천원", type: "num", picker: "price:machinery", hint: "재구입비에는 부속품 값과 운반비·설치비·시운전비도 들어갑니다" }, spec, qty, elapsed("machinery"), life("price:machinery"), loss("machinery")] },
      repair("machinery", { picker: "price:machinery", extra: [{ k: "sideCost", label: "견적에 든 해체·재조립·검사·운반비", unit: "천원", type: "num", opt: true, hint: "'재구입비의 20% 미만인지' 따질 때만 빼고 봅니다" }] }),
    ],
  },
  {
    id: "tools", name: "공구·기구", group: "동산", icon: "🔧", def: "individual",
    methods: [
      { id: "book", name: "회계장부", desc: "장부가액 × 손해율", fields: [{ k: "value", label: "장부 현재가액", unit: "천원", type: "num" }, loss("tools")] },
      { id: "individual", name: "개별", desc: "재구입비 × 잔가율 × 손해율", fields: [
        { k: "price", label: "재구입비(1개)", unit: "천원", type: "num", picker: "price:tools" }, spec, qty, elapsed("tools"), life("price:tools"), loss("tools")] },
      { id: "lumpSum", name: "일괄(잔가율 50%)", desc: "구입시기 확인이 어려울 때", fields: [
        { k: "price", label: "재구입비 합계", unit: "천원", type: "num" }, loss("tools")] },
      repair("tools", { picker: "price:tools" }),
    ],
  },
  {
    id: "furniture", name: "집기비품", group: "동산", icon: "🪑", def: "simple",
    methods: [
      { id: "book", name: "회계장부", desc: "장부가액 × 손해율", fields: [{ k: "value", label: "장부 현재가액", unit: "천원", type: "num" }, loss("furniture")] },
      { id: "individual", name: "개별(별표10)", desc: "품목이 적거나 비싼 물건이 있을 때. 재구입비 × 잔가율 × 손해율", fields: [
        { k: "price", label: "재구입비(1개)", unit: "천원", type: "num", picker: "price:goods" }, spec, qty, elapsed("furniture"), life("price:goods"), loss("furniture")] },
      { id: "simple", name: "간이(㎡당)", desc: "종류와 수량이 많을 때. ㎡당 단가 × 수용면적 × 50% × 손해율", fields: [
        { k: "unitPrice", label: "㎡당 단가", unit: "천원/㎡", type: "num", picker: "furnitureUnit" },
        { k: "area", label: "수용면적", unit: "㎡", type: "num", q: "피해를 입은 집기가 놓여 있던 면적은 얼마인가요?", hint: "건물의 소실면적이 아니라, 피해 집기가 있던 공간의 바닥면적입니다." }, loss("furniture")] },
      repair("furniture", { picker: "price:goods" }),
    ],
  },
  {
    id: "householdGoods", name: "가재도구", group: "동산", icon: "🛋️", def: "simple",
    methods: [
      { id: "simple", name: "간이평가", desc: "살림 전체를 한꺼번에. 4개 요인 기준액 × 가중치 × 손해율", fields: [
        { k: "houseType", label: "주택종류", type: "select", source: "houseType" },
        { k: "state", label: "가재 상태(수량·가격)", type: "seg", options: ["상", "중", "하"] },
        { k: "areaM2", label: "주택면적", unit: "㎡", type: "num" },
        { k: "persons", label: "거주인원", unit: "명", type: "int" },
        { k: "priceManwon", label: "㎡당 주택가격", unit: "만원", type: "num", hint: "피해주택 또는 인근 공동주택 ㎡당 평균가" },
        loss("householdGoods")] },
      { id: "individual", name: "개별(별표10)", desc: "품목이 적거나 비싼 물건이 있을 때. 재구입비 × 잔가율 × 손해율", fields: [
        { k: "price", label: "재구입비(1개)", unit: "천원", type: "num", picker: "price:goods" }, spec, qty, elapsed("householdGoods"), life("price:goods"), loss("householdGoods")] },
      { id: "lumpSum", name: "일괄(잔가율 50%)", desc: "품목별 감가 대신 일괄 50%. 신혼집처럼 새 살림이면 개별로", fields: [
        { k: "price", label: "재구입비 합계", unit: "천원", type: "num" }, loss("householdGoods")] },
      repair("householdGoods", { picker: "price:goods" }),
    ],
  },
  {
    id: "vehicle", name: "차량", group: "동산", icon: "🚗", def: "market",
    methods: [
      { id: "market", name: "시중매매가", desc: "전부 손해일 때: 중고차 시세의 '중' 가격", fields: [
        { k: "price", label: "시중매매가", unit: "천원", type: "num", helper: "vehicle", hint: "천원 단위로 넣으세요. 예: 1,250만원 → 12500" }, txt("spec", "형식", "차종·모델·연식·배기량·주행거리·제조사"), txt("year", "생산연도"), { ...qty, unit: "대" }, { ...FULL, hint: "엔진 등 주요부의 기능을 잃었으면 100%" }] },
      { id: "repair", name: "수리비", desc: "일부 손해일 때: 수리비 견적(감가 없음)", fields: [quotes()] },
    ],
  },
  {
    id: "otherTransport", name: "기타 운반구", group: "동산", icon: "🚤", def: "replacement",
    methods: [
      { id: "appraisal", name: "감정평가서", desc: "감정가 × 손해율", fields: [{ k: "value", label: "감정 현재가액", unit: "천원", type: "num" }, loss("machinery")] },
      { id: "book", name: "회계장부", desc: "장부가 × 손해율", fields: [{ k: "value", label: "장부 현재가액", unit: "천원", type: "num" }, loss("machinery")] },
      { id: "replacement", name: "재구입비", desc: "기계장치 기준, 내용연수는 별표6", fields: [
        { k: "price", label: "재구입비", unit: "천원", type: "num" }, txt("spec", "형식", "종류·모델·톤수·제조사 등. 예: 어선 2.5톤, 지게차 3톤"), txt("year", "생산연도", "예: 2018"), qty, elapsed("otherTransport"), life("businessLife"), loss("machinery")] },
      repair("otherTransport", { life: life("businessLife") }),
    ],
  },
  {
    id: "inventory", name: "재고자산", group: "동산", icon: "📦", def: "book",
    methods: [
      { id: "book", name: "회계장부", desc: "구입가액 × 손해율 (견본·전시품은 구입가의 50~80%)", fields: [
        { k: "value", label: "장부상 구입가액", unit: "천원", type: "num", hint: "사 온 값(운반비 포함)입니다. 파는 값이 아닙니다" }, pctLoss(STOCK_HINT), salvage] },
      { id: "estimate", name: "추정(매출액)", desc: "연간매출액 ÷ 재고자산회전율 × 손해율", fields: [
        { k: "annualSales", label: "연간매출액", unit: "천원", type: "num" },
        { k: "turnover", label: "재고자산회전율", unit: "회", type: "num", picker: "turnover" }, pctLoss(STOCK_HINT), salvage] },
    ],
  },
  {
    id: "artwork", name: "예술품", group: "동산", icon: "🖼️", def: "appraisal", noDebris: true,
    methods: [
      { id: "appraisal", name: "감정가", desc: "복수 전문가 감정, 감가 없음. 잔존물제거비 제외", fields: [
        { k: "value", label: "감정가", unit: "천원", type: "num" }, qty, FULL] },
      { id: "restoration", name: "원상복구비", desc: "일부 손상", fields: [{ k: "cost", label: "원상복구비", unit: "천원", type: "num" }] },
    ],
  },
  {
    id: "valuables", name: "귀중품", group: "동산", icon: "💎", def: "appraisal", noDebris: true,
    methods: [
      { id: "appraisal", name: "감정가", desc: "감가 없음. 잔존물제거비 제외", fields: [
        { k: "value", label: "감정가", unit: "천원", type: "num" }, qty, FULL] },
      { id: "restoration", name: "원상복구비", desc: "일부 손상", fields: [{ k: "cost", label: "원상복구비", unit: "천원", type: "num" }] },
    ],
  },
  {
    id: "animalPlant", name: "동물·식물", group: "동산", icon: "🐖", def: "market",
    methods: [
      { id: "market", name: "시중매매가", desc: "농협·관련 협회 가격", fields: [
        { k: "price", label: "단가", unit: "천원", type: "num" }, { ...qty, unit: "두·주" }, FULL] },
      { id: "treatment", name: "치료비", desc: "일부 피해", fields: [{ k: "cost", label: "치료비", unit: "천원", type: "num" }] },
    ],
  },
  {
    id: "forest", name: "임야 입목", group: "동산", icon: "🌲", def: "difference",
    methods: [
      { id: "difference", name: "입목가 차액", desc: "소실 전 입목가 − 잔존가", fields: [
        { k: "before", label: "소실 전 입목가", unit: "천원", type: "num" }, { k: "residual", label: "소실 입목 잔존가", unit: "천원", type: "num" }] },
    ],
  },
  {
    id: "other", name: "기타", group: "동산", icon: "📋", def: "replacement",
    methods: [
      { id: "replacement", name: "재구입비", desc: "재구입비 × 잔가율 × 손해율 (매뉴얼 제4장 서식 [8])", fields: [
        { k: "price", label: "재구입비(1개)", unit: "천원", type: "num" }, spec, qty, elapsed("other"),
        { ...life("price:goods"), hint: "비슷한 물건의 내용연수를 표에서 고르세요" }, pctLoss()] },
      { id: "current", name: "현재가", desc: "피해 당시 현재가를 알 때 (감가 없음)", fields: [
        { k: "value", label: "현재가", unit: "천원", type: "num" }, spec, qty, pctLoss()] },
    ],
  },
];

export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
export const methodOf = (item) => CAT[item.category].methods.find((m) => m.id === item.method);

// ── 화면에 묻는 말 (시험절차서도 같은 것을 쓴다) ──────
// 표에서 고르면 채워지는 글자 칸(용도·구조·설비종류·업종)은 따로 묻지 않는다
export const AUTO_TEXT = new Set(["use", "struct", "kind", "industry"]);
const PICK_Q = {
  building: "어떤 건물인가요?", caseBuilding: "건물 신축단가를 가져올까요?", facilityUnit: "어떤 설비인가요?", structureUnit: "어떤 구축물인가요?",
  business: "어떤 업종인가요?", furnitureUnit: "어떤 업종의 집기인가요?", "price:machinery": "어떤 기계인가요?", "price:tools": "어떤 공구·기구인가요?",
  "price:goods": "어떤 물건인가요?", turnover: "재고자산회전율은 얼마인가요?", priceIndex: "물가상승률은 얼마인가요?",
};
const KEY_Q = {
  area: "피해를 입은 면적은 얼마인가요?", areaM2: "집 면적은 얼마인가요?", life: "내용연수는 몇 년인가요?", remainingLife: "철거까지 몇 년 남았나요?",
  qty: "몇 개인가요?", persons: "몇 명이 살았나요?", houseType: "어떤 집인가요?", state: "살림살이는 어느 정도인가요?", ratio: "어떤 설비가 있나요?",
  priceManwon: "㎡당 주택가격은 얼마인가요?", spec: "규격·형식을 적어 주세요", year: "생산연도는 언제인가요?", quotes: "수리비 견적은 얼마인가요?",
  units: "피해를 입은 양은 얼마인가요?", damagedUnits: "피해를 입은 양은 얼마인가요?", totalUnits: "전체 양은 얼마인가요?",
};
// 표를 고르면 채워지는 칸 가운데 그 질문의 답이 되는 칸
const pickerMainKey = (p) => (p.startsWith("price:") ? "price" : p === "businessLife" ? "life" : p === "turnover" ? "turnover" : p === "priceIndex" ? "priceIndexPct" : "unitPrice");
export const isPick = (f) => !!f.picker && pickerMainKey(f.picker) === f.k;
// 받침이 있으면 a, 없으면 b
const josa = (w, a, b) => { const ch = w.replace(/[^가-힣]+$/, "").slice(-1); return ch && (ch.charCodeAt(0) - 0xac00) % 28 ? a : b; };
const bare = (label) => label.replace(/\(.*\)$/, "");
export function questionOf(f) {
  if (f.type === "loss") return "얼마나 피해를 입었나요?";
  if (isPick(f) && PICK_Q[f.picker]) return PICK_Q[f.picker];
  if (f.q ?? KEY_Q[f.k]) return f.q ?? KEY_Q[f.k];
  const w = bare(f.label);
  if (/천원|만원/.test(f.unit ?? "")) return `${w}${josa(w, "은", "는")} 얼마인가요?`;
  if (f.unit) return `${w}${josa(w, "은", "는")} 몇 ${f.unit}인가요?`;
  return `${w}${josa(w, "을", "를")} 입력하세요`;
}

// ── 계산하기 전에 ─────────────────────────────────────
// 아직 비어 있는 첫 필수 칸(묻는 순서대로) { k, text }. 다 찼으면 undefined
export function missingField(it) {
  const f = methodOf(it).fields.find((x) => {
    if (x.opt || x.blank || x.type === "text") return false;
    if (it.residualRateOverride != null && (x.k === "elapsed" || x.k === "life")) return false; // 잔가율을 직접 정함
    if (x.type === "quotes") return it.repairCost == null && !it.quotes?.some((q) => q != null);
    return it[x.k] == null || (x.type === "loss" && !it.lossOption);
  });
  if (!f) return undefined;
  const w = bare(f.label);
  return { k: f.k, text: f.type === "loss" && !it.lossOption ? "손해율: 피해 상황을 고르세요" : `${w}${josa(w, "을", "를")} ${["select", "seg"].includes(f.type) ? "고르세요" : "입력하세요"}` };
}
// 계산·조사서에 쓸 사본: 지금 산정방식에 없는 값(방식을 바꾸기 전에 넣은 것)과 빈 견적은 빼고, 비워 둔 opt 칸은 정해진 값으로 채운다
export function activeItem(raw) {
  const it = { ...raw }, now = new Map(methodOf(raw).fields.map((f) => [f.k, f]));
  for (const m of CAT[raw.category].methods) for (const f of m.fields) if (f.type !== "text" && !now.has(f.k)) delete it[f.k];
  for (const f of now.values()) if (f.opt && it[f.k] == null) it[f.k] = f.def;
  if (Array.isArray(it.quotes)) { it.quotes = it.quotes.filter((q) => q != null); if (!it.quotes.length) delete it.quotes; }
  if (it.elapsed == null) delete it.elapsedNote;
  if (it.life == null) delete it.lifeSource;
  return it;
}

// 엔진 오류 메시지의 키를 화면 이름으로 바꾼다
export function fieldLabel(item, key) {
  const f = methodOf(item)?.fields.find((x) => x.k === key);
  return f ? f.label : key;
}
