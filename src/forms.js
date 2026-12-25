// 산정대상별 입력 화면 정의 — 매뉴얼의 산정방식 순서(장부·감정 → 재구입비 → 수리비)를 따른다.
// field: { k, label, unit, type: num|int|text|select|seg|loss|pct|quotes, picker, helper, options, def, hint, opt }
// opt: 드물게 쓰는 칸 — 따로 묻지 않고 확인 화면에 '없음'으로 보인다

const elapsed = { k: "elapsed", label: "경과연수", unit: "년", type: "num", helper: "elapsed", hint: "1년 미만은 버림" };
const life = (picker) => ({ k: "life", label: "내용연수", unit: "년", type: "int", picker });
const loss = (table) => ({ k: "lossRate", label: "손해율", type: "loss", table });
const pctLoss = (def = 100, hint) => ({ k: "lossRate", label: "손해율", unit: "%", type: "pct", def, hint });
const txt = (k, label, hint) => ({ k, label, type: "text", hint });
const spec = txt("spec", "규격·형식", "모델명·제조사·용량 등 (조사서용, 표에서 고르면 자동 입력)");
const qty = { k: "qty", label: "수량", unit: "개", type: "num", def: 1 };
const salvage = { k: "salvage", label: "환입금액", unit: "천원", type: "num", opt: true, hint: "남은 물건을 팔거나 돌려받은 돈이 있으면 피해액에서 뺍니다" };
const repairFields = (cat, extra = [], lifeField = life(cat)) => [
  { k: "quotes", label: "수리비 견적", unit: "천원", type: "quotes", hint: "2곳 이상 견적을 평균합니다" },
  { k: "replacementCost", label: "재구입(재설치)비", unit: "천원", type: "num", hint: "수리비가 이 금액의 20% 미만이면 감가하지 않음", picker: cat },
  ...extra, elapsed, lifeField,
];
const repair = (cat, extra, lifeField) => ({ id: "repair", name: "수리비", desc: "수리 가능하고 견적이 있을 때", fields: repairFields(cat, extra, lifeField) });

const STOCK_HINT = "조금 그을려도 팔 수 없으면 100%, 견본·전시·진열품은 50~80%. 남은 물건을 팔아 받은 돈은 확인 화면의 '환입금액'에 넣으세요";

export const CATEGORIES = [
  {
    id: "building", name: "건물", group: "부동산", icon: "🏠", def: "standard",
    methods: [
      { id: "standard", name: "신축단가", desc: "신축단가 × 소실면적 × 잔가율 × 손해율", fields: [
        { k: "unitPrice", label: "신축단가", unit: "천원/㎡", type: "num", picker: "building" },
        txt("use", "용도", "별표4에서 고르면 자동 입력"), txt("struct", "구조(급수)"),
        { k: "area", label: "소실면적", unit: "㎡", type: "num", hint: "바닥면적 기준" },
        elapsed, { ...life("building"), hint: "모델하우스·가설건물은 세워 두기로 한 기간을 넣으세요" }, loss("building")] },
      { id: "demolition", name: "철거예정", desc: "잔가율 = 0.2 + 0.8 × 잔여내용연수/내용연수", fields: [
        { k: "unitPrice", label: "신축단가", unit: "천원/㎡", type: "num", picker: "building" },
        txt("use", "용도", "별표4에서 고르면 자동 입력"), txt("struct", "구조(급수)"),
        { k: "area", label: "소실면적", unit: "㎡", type: "num" },
        { k: "remainingLife", label: "잔여내용연수(사고일~철거일)", unit: "년", type: "num" },
        life("building"), loss("building")] },
      { id: "cultural", name: "문화재", desc: "전문가 감정가, 감가 없음", fields: [
        { k: "appraisal", label: "감정가", unit: "천원", type: "num" }] },
      repair(undefined, undefined, life("building")),
    ],
  },
  {
    id: "facility", name: "부대설비", group: "부동산", icon: "🔌", def: "simple",
    methods: [
      { id: "simple", name: "간이(재설비비율)", desc: "신축단가 × 소실면적 × 재설비비율 × 잔가율 × 손해율", fields: [
        { k: "unitPrice", label: "건물 신축단가", unit: "천원/㎡", type: "num", picker: "caseBuilding" },
        { k: "area", label: "소실면적", unit: "㎡", type: "num" },
        { k: "ratio", label: "설비 구성", type: "select", source: "facilityRatio" },
        elapsed, life("caseBuilding"), loss("facility")] },
      { id: "actual", name: "실질(별표5 단가)", desc: "일부 설비만 있거나 특수설비일 때", fields: [
        { k: "unitPrice", label: "단위당 단가", unit: "천원", type: "num", picker: "facilityUnit" },
        txt("kind", "설비종류", "별표5에서 고르면 자동 입력"),
        { k: "units", label: "피해단위(면적·개소 등)", type: "num" },
        elapsed, life("caseBuilding"), loss("facility")] },
      repair(undefined, undefined, life("caseBuilding")),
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
        elapsed,
        { k: "priceIndexPct", label: "물가상승률(표3-4)", unit: "%", type: "num", picker: "priceIndex" },
        { k: "damagedUnits", label: "피해단위", type: "num" }, { k: "totalUnits", label: "전체단위", type: "num" },
        { ...life(), def: 50 }, loss("building")] },
      { id: "simple", name: "간이(표3-3)", desc: "단위당 단가 × 소실단위 × 잔가율 × 손해율", fields: [
        { k: "unitPrice", label: "단위당 단가", unit: "천원", type: "num", picker: "structureUnit" },
        { k: "units", label: "소실단위(m·㎡·㎥)", type: "num" },
        elapsed, { ...life(), def: 50 }, loss("building")] },
      repair(undefined, undefined, { ...life(), def: 50 }),
    ],
  },
  {
    id: "businessFacility", name: "영업시설", group: "부동산", icon: "🏪", def: "simple",
    methods: [
      { id: "simple", name: "간이(업종별)", desc: "㎡당 단가 × 소실면적 × 잔가율 × 손해율 (일반주택 제외)", fields: [
        { k: "unitPrice", label: "㎡당 재시설비", unit: "천원/㎡", type: "num", picker: "business" },
        txt("industry", "업종", "표3-5에서 고르면 자동 입력"),
        { k: "area", label: "소실면적", unit: "㎡", type: "num" },
        elapsed, life("businessLife"), loss("businessFacility")] },
      repair(undefined, undefined, life("businessLife")),
    ],
  },
  {
    id: "machinery", name: "기계장치", group: "동산", icon: "⚙️", def: "replacement",
    methods: [
      { id: "appraisal", name: "감정평가서", desc: "감정 현재가액 × 손해율", fields: [{ k: "value", label: "감정 현재가액", unit: "천원", type: "num" }, loss("machinery")] },
      { id: "book", name: "회계장부", desc: "장부 현재가액 × 손해율", fields: [{ k: "value", label: "장부 현재가액", unit: "천원", type: "num" }, loss("machinery")] },
      { id: "replacement", name: "재구입비", desc: "재구입비 × 잔가율 × 손해율 (가동 중이면 잔가율 최소 10%)", fields: [
        { k: "price", label: "재구입비(1대)", unit: "천원", type: "num", picker: "price:machinery" }, spec, qty, elapsed, life("price:machinery"), loss("machinery")] },
      repair("price:machinery", [{ k: "sideCost", label: "견적에 든 해체·재조립·검사·운반비", unit: "천원", type: "num", opt: true, hint: "'재구입비의 20% 미만인지' 따질 때만 빼고 봅니다" }]),
    ],
  },
  {
    id: "tools", name: "공구·기구", group: "동산", icon: "🔧", def: "individual",
    methods: [
      { id: "book", name: "회계장부", desc: "장부가액 × 손해율", fields: [{ k: "value", label: "장부 현재가액", unit: "천원", type: "num" }, loss("tools")] },
      { id: "individual", name: "개별", desc: "재구입비 × 잔가율 × 손해율", fields: [
        { k: "price", label: "재구입비(1개)", unit: "천원", type: "num", picker: "price:tools" }, spec, qty, elapsed, life("price:tools"), loss("tools")] },
      { id: "lumpSum", name: "일괄(잔가율 50%)", desc: "구입시기 확인이 어려울 때", fields: [
        { k: "price", label: "재구입비 합계", unit: "천원", type: "num" }, loss("tools")] },
      repair("price:tools"),
    ],
  },
  {
    id: "furniture", name: "집기비품", group: "동산", icon: "🪑", def: "simple",
    methods: [
      { id: "book", name: "회계장부", desc: "장부가액 × 손해율", fields: [{ k: "value", label: "장부 현재가액", unit: "천원", type: "num" }, loss("furniture")] },
      { id: "individual", name: "개별(별표10)", desc: "재구입비 × 잔가율 × 손해율", fields: [
        { k: "price", label: "재구입비(1개)", unit: "천원", type: "num", picker: "price:goods" }, spec, qty, elapsed, life("price:goods"), loss("furniture")] },
      { id: "simple", name: "간이(㎡당)", desc: "㎡당 단가 × 수용면적 × 50% × 손해율", fields: [
        { k: "unitPrice", label: "㎡당 단가", unit: "천원/㎡", type: "num", picker: "furnitureUnit" },
        { k: "area", label: "수용면적", unit: "㎡", type: "num", q: "피해를 입은 집기가 놓여 있던 면적은 얼마인가요?", hint: "건물의 탄 면적이 아니라, 피해 집기가 있던 공간의 바닥면적입니다." }, loss("furniture")] },
      repair("price:goods"),
    ],
  },
  {
    id: "householdGoods", name: "가재도구", group: "동산", icon: "🛋️", def: "simple",
    methods: [
      { id: "simple", name: "간이평가", desc: "4개 요인 기준액 × 가중치 × 손해율 (잔가율 없음)", fields: [
        { k: "houseType", label: "주택종류", type: "select", source: "houseType" },
        { k: "state", label: "가재 상태(수량·가격)", type: "seg", options: ["상", "중", "하"] },
        { k: "areaM2", label: "주택면적", unit: "㎡", type: "num" },
        { k: "persons", label: "거주인원", unit: "명", type: "int" },
        { k: "priceManwon", label: "㎡당 주택가격", unit: "만원", type: "num", hint: "피해주택 또는 인근 공동주택 ㎡당 평균가" },
        loss("householdGoods")] },
      { id: "individual", name: "개별(별표10)", desc: "재구입비 × 잔가율 × 손해율", fields: [
        { k: "price", label: "재구입비(1개)", unit: "천원", type: "num", picker: "price:goods" }, spec, qty, elapsed, life("price:goods"), loss("householdGoods")] },
      { id: "lumpSum", name: "일괄(잔가율 50%)", desc: "품목별 감가 대신 일괄 50%", fields: [
        { k: "price", label: "재구입비 합계", unit: "천원", type: "num" }, loss("householdGoods")] },
      repair("price:goods"),
    ],
  },
  {
    id: "vehicle", name: "차량", group: "동산", icon: "🚗", def: "market",
    methods: [
      { id: "market", name: "시중매매가", desc: "'중' 가격(보험개발원 차량기준가액 등)", fields: [
        { k: "price", label: "시중매매가", unit: "천원", type: "num", helper: "vehicle", hint: "천원 단위로 넣으세요. 예: 1,250만원 → 12500" }, txt("spec", "형식", "차종·모델·연식·배기량·주행거리·제조사"), txt("year", "생산연도"), { ...qty, unit: "대" }, pctLoss(100, "엔진 등 주요부 기능 상실 시 100%")] },
      { id: "repair", name: "수리비", desc: "부분 손해: 수리비(감가 없음)", fields: [
        { k: "quotes", label: "수리비 견적", unit: "천원", type: "quotes", hint: "2곳 이상 평균" }] },
    ],
  },
  {
    id: "otherTransport", name: "기타 운반구", group: "동산", icon: "🚤", def: "replacement",
    methods: [
      { id: "appraisal", name: "감정평가서", desc: "감정가 × 손해율", fields: [{ k: "value", label: "감정 현재가액", unit: "천원", type: "num" }, loss("machinery")] },
      { id: "book", name: "회계장부", desc: "장부가 × 손해율", fields: [{ k: "value", label: "장부 현재가액", unit: "천원", type: "num" }, loss("machinery")] },
      { id: "replacement", name: "재구입비", desc: "기계장치 기준, 내용연수는 별표6", fields: [
        { k: "price", label: "재구입비", unit: "천원", type: "num" }, txt("spec", "형식", "종류·모델·톤수·제조사 등. 예: 어선 2.5톤, 지게차 3톤"), txt("year", "생산연도", "예: 2018"), qty, elapsed, life("businessLife"), loss("machinery")] },
      repair(undefined, undefined, life("businessLife")),
    ],
  },
  {
    id: "inventory", name: "재고자산", group: "동산", icon: "📦", def: "book",
    methods: [
      { id: "book", name: "회계장부", desc: "구입가액 × 손해율 (견본·전시품은 구입가의 50~80%)", fields: [
        { k: "value", label: "장부상 구입가액", unit: "천원", type: "num" }, pctLoss(100, STOCK_HINT), salvage] },
      { id: "estimate", name: "추정(매출액)", desc: "연간매출액 ÷ 재고자산회전율 × 손해율", fields: [
        { k: "annualSales", label: "연간매출액", unit: "천원", type: "num" },
        { k: "turnover", label: "재고자산회전율", unit: "회", type: "num", picker: "turnover" }, pctLoss(100, STOCK_HINT), salvage] },
    ],
  },
  {
    id: "artwork", name: "예술품", group: "동산", icon: "🖼️", def: "appraisal", noDebris: true,
    methods: [
      { id: "appraisal", name: "감정가", desc: "복수 전문가 감정, 감가 없음. 잔존물제거비 제외", fields: [
        { k: "value", label: "감정가", unit: "천원", type: "num" }, qty, pctLoss(100)] },
      { id: "restoration", name: "원상복구비", desc: "일부 손상", fields: [{ k: "cost", label: "원상복구비", unit: "천원", type: "num" }] },
    ],
  },
  {
    id: "valuables", name: "귀중품", group: "동산", icon: "💎", def: "appraisal", noDebris: true,
    methods: [
      { id: "appraisal", name: "감정가", desc: "감가 없음. 잔존물제거비 제외", fields: [
        { k: "value", label: "감정가", unit: "천원", type: "num" }, qty, pctLoss(100)] },
      { id: "restoration", name: "원상복구비", desc: "일부 손상", fields: [{ k: "cost", label: "원상복구비", unit: "천원", type: "num" }] },
    ],
  },
  {
    id: "animalPlant", name: "동물·식물", group: "동산", icon: "🐖", def: "market",
    methods: [
      { id: "market", name: "시중매매가", desc: "농협·관련 협회 가격", fields: [
        { k: "price", label: "단가", unit: "천원", type: "num" }, { ...qty, unit: "두·주" }, pctLoss(100)] },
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
        { k: "price", label: "재구입비(1개)", unit: "천원", type: "num" }, spec, qty, elapsed,
        { ...life("price:goods"), hint: "비슷한 물건의 내용연수를 표에서 고르세요" }, pctLoss(100)] },
      { id: "current", name: "현재가", desc: "피해 당시 현재가를 알 때 (감가 없음)", fields: [
        { k: "value", label: "현재가", unit: "천원", type: "num" }, spec, qty, pctLoss(100)] },
    ],
  },
];

export const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
export const methodOf = (item) => CAT[item.category].methods.find((m) => m.id === item.method);

// 엔진 오류 메시지의 키를 화면 이름으로 바꾼다
export function fieldLabel(item, key) {
  const f = methodOf(item)?.fields.find((x) => x.k === key);
  return f ? f.label : key;
}
