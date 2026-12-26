// 직접 따라 해 보는 시험 상황 — 매뉴얼 제5장 산정 예시 8건을 앱 화면 순서대로 적은 것.
// 시험절차서.md와 화면 자동 점검(tools/scenarios-e2e.mjs)이 이 자료를 함께 쓴다.
// 기대 금액은 tests/examples.test.mjs(엔진 검증)와 같다. 매뉴얼 예시의 오기는 고친 값을 기대값으로 두고 manual에 원래 값을 적는다.
//
// item: { cat: 대상, method: 산정방식 카드 이름(방식이 하나면 생략), label: 설명,
//         ask: [[질문 키, 값]] — 값이 { opt: "글자" }면 그 카드를 누른다, loss: 손해율 카드 %, expect: 이 항목 피해액(천원) }
import { CAT } from "../src/forms.js";
import { RATIO_KIND } from "../src/report.js";

export const SCENARIOS = [
  {
    no: 1, title: "아파트 (제5장 제1절)", page: "제5장 제1절",
    story: "아파트 66㎡ 내부 화재. 건물 내부마감재 소실, 부대설비·가재도구 전소.",
    items: [
      { cat: "building", method: "신축단가", label: "00층 000호 내부", ask: [["unitPrice", 704], ["area", 66], ["elapsed", 10], ["life", 75]], loss: 40, expect: 16603 },
      { cat: "facility", method: "간이(재설비비율)", label: "부대설비", ask: [["unitPrice", 704], ["area", 66], ["ratio", { opt: "전기설비와 위생설비" }], ["elapsed", 10], ["life", 75]], loss: 100, expect: 2075 },
      { cat: "householdGoods", method: "간이평가", label: "가재도구 일체", ask: [["houseType", { opt: "아파트" }], ["state", { opt: "중" }], ["areaM2", 66], ["persons", 3], ["priceManwon", 400]], loss: 100, expect: 22357 },
    ],
    total: { subtotal: 41035, debris: 4104, realEstate: 20546, movable: 24593, total: 45139 },
  },
  {
    no: 2, title: "단독주택 (제5장 제2절)", page: "제5장 제2절",
    story: "일반주택 화재. 건물 일부 외부마감재·그을음, 냉장고 2대 개별, 나머지 가재도구 간이평가.",
    note: "매뉴얼 예시는 일반주택인데 아파트 기준액(상 33,801)과 '40평 이상' 구간을 잘못 적용해 간이평가 10,953, 총액 14,528천원으로 적혀 있습니다. 앱은 일반주택 '상'·115.7~132.2㎡ 구간으로 고친 10,418, 총액 13,939천원이 나와야 맞습니다.",
    items: [
      { cat: "building", method: "신축단가", label: "외벽 4㎡", ask: [["unitPrice", 618], ["area", 4], ["elapsed", 5], ["life", 50]], loss: 20, expect: 455 },
      { cat: "building", method: "신축단가", label: "그을음 20㎡", ask: [["unitPrice", 618], ["area", 20], ["elapsed", 5], ["life", 50]], loss: 10, expect: 1137 },
      { cat: "householdGoods", method: "개별(별표10)", label: "냉장고", ask: [["price", 1394], ["elapsed", 2], ["life", 6]], loss: 30, expect: 307 },
      { cat: "householdGoods", method: "개별(별표10)", label: "김치냉장고", ask: [["price", 1613], ["elapsed", 2], ["life", 6]], loss: 30, expect: 355 },
      { cat: "householdGoods", method: "간이평가", label: "나머지 가재도구", ask: [["houseType", { opt: "일반주택(다가구주택 등)" }], ["state", { opt: "상" }], ["areaM2", 132], ["persons", 5], ["priceManwon", 750]], loss: 30, expect: 10418 },
    ],
    total: { subtotal: 12672, debris: 1267, realEstate: 1751, movable: 12188, total: 13939 },
    manual: { total: 14528 },
  },
  {
    no: 3, title: "나이트클럽 (제5장 제3절)", page: "제5장 제3절",
    story: "나이트클럽 664㎡. 건물·영업시설 60%, 집기 전소.",
    items: [
      { cat: "building", method: "신축단가", label: "건물", ask: [["unitPrice", 708], ["area", 664], ["elapsed", 3], ["life", 60]], loss: 60, expect: 270785 },
      { cat: "businessFacility", method: "간이(업종별)", label: "나이트클럽 영업시설", ask: [["unitPrice", 700], ["area", 664], ["elapsed", 3], ["life", 6]], loss: 60, expect: 153384 },
      { cat: "furniture", method: "간이(㎡당)", label: "집기", ask: [["unitPrice", 180], ["area", 664]], loss: 100, expect: 59760 },
    ],
    total: { subtotal: 483929, debris: 48393, realEstate: 466586, movable: 65736, total: 532322 },
  },
  {
    no: 4, title: "여관 (제5장 제4절)", page: "제5장 제4절",
    story: "여관 990㎡ 2개 층. 층마다 손해율이 다르고, 소방설비는 별표5 단가로 실질 산정.",
    items: [
      { cat: "building", method: "신축단가", label: "2층", ask: [["unitPrice", 834], ["area", 990], ["elapsed", 15], ["life", 75]], loss: 40, expect: 277422 },
      { cat: "building", method: "신축단가", label: "3층", ask: [["unitPrice", 834], ["area", 990], ["elapsed", 15], ["life", 75]], loss: 20, expect: 138711 },
      { cat: "facility", method: "실질(별표5 단가)", label: "P형 자동화재탐지", ask: [["unitPrice", 9], ["units", 1980], ["elapsed", 15], ["life", 75]], loss: 100, expect: 14969 },
      { cat: "facility", method: "실질(별표5 단가)", label: "옥내소화전", ask: [["unitPrice", 3000], ["units", 3], ["elapsed", 15], ["life", 75]], loss: 10, expect: 756 },
      { cat: "furniture", method: "간이(㎡당)", label: "2층 집기", ask: [["unitPrice", 180], ["area", 990]], loss: 100, expect: 89100 },
      { cat: "furniture", method: "간이(㎡당)", label: "3층 집기", ask: [["unitPrice", 180], ["area", 990]], loss: 10, expect: 8910 },
    ],
    total: { subtotal: 529868, debris: 52987, realEstate: 475044, movable: 107811, total: 582855 },
  },
  {
    no: 5, title: "냉동창고 (제5장 제5절)", page: "제5장 제5절",
    story: "신축 냉동창고 22,398㎡(경과 0년). 차량 3대(전손 1, 수리 2).",
    note: "매뉴얼 예시의 총피해액 10,041,847천원은 덧셈 오기입니다(10,031,527 + 10,120 = 10,041,647). 앱은 10,041,647천원이 나와야 맞습니다.",
    items: [
      { cat: "building", method: "신축단가", label: "냉동창고", ask: [["unitPrice", 783], ["area", 22398], ["elapsed", 0], ["life", 38]], loss: 40, expect: 7015054 },
      { cat: "facility", method: "간이(재설비비율)", label: "부대설비", ask: [["unitPrice", 783], ["area", 22398], ["ratio", { opt: "전기·위생·냉난방·소화·승강기·수변전설비" }], ["elapsed", 0], ["life", 38]], loss: 60, expect: 2104516 },
      { cat: "vehicle", method: "시중매매가", label: "아반떼XD", ask: [["price", 8000]], expect: 8000 },
      { cat: "vehicle", method: "수리비", label: "NF소나타", ask: [["quotes", 200]], expect: 200 },
      { cat: "vehicle", method: "수리비", label: "카렌스Ⅱ", ask: [["quotes", 1000]], expect: 1000 },
    ],
    total: { subtotal: 9128770, debris: 912877, realEstate: 10031527, movable: 10120, total: 10041647 },
    manual: { total: 10041847 },
  },
  {
    no: 6, title: "공장 (제5장 제6절)", page: "제5장 제6절",
    story: "공장 759㎡. 진공증착기 2대씩 두 묶음(손해율 50%·30%), 사무실 집기, 공구는 장부가.",
    note: "매뉴얼 본문의 '손해율 60%'는 오기이고 표·해설의 40%가 맞습니다. 집기+공구 소계 10,650은 10,605의 오기입니다(합계는 맞음).",
    items: [
      { cat: "building", method: "신축단가", label: "공장동", ask: [["unitPrice", 601], ["area", 759], ["elapsed", 19], ["life", 57]], loss: 40, expect: 133801 },
      { cat: "machinery", method: "재구입비", label: "진공증착기 A", ask: [["price", 30000], ["qty", 2], ["elapsed", 2], ["life", 10]], loss: 50, expect: 24600 },
      { cat: "machinery", method: "재구입비", label: "진공증착기 B", ask: [["price", 30000], ["qty", 2], ["elapsed", 2], ["life", 10]], loss: 30, expect: 14760 },
      { cat: "furniture", method: "간이(㎡당)", label: "사무실 집기", ask: [["unitPrice", 90], ["area", 99]], loss: 100, expect: 4455 },
      { cat: "tools", method: "회계장부", label: "공구 일체", ask: [["value", 6150]], loss: 100, expect: 6150 },
    ],
    total: { subtotal: 183766, debris: 18377, realEstate: 147181, movable: 54962, total: 202143 },
  },
  {
    no: 7, title: "점포 및 상가 (제5장 제7절)", page: "제5장 제7절",
    story: "상가 건물. 1층 그을음, 2·3층 내부 소실. 다방·학원 영업시설, 피아노 10대, 다방·사무실 집기.",
    items: [
      { cat: "building", method: "신축단가", label: "1층(그을음)", ask: [["unitPrice", 821], ["area", 165], ["elapsed", 8], ["life", 75]], loss: 10, expect: 12391 },
      { cat: "building", method: "신축단가", label: "2·3층(내부)", ask: [["unitPrice", 821], ["area", 330], ["elapsed", 8], ["life", 75]], loss: 40, expect: 99128 },
      { cat: "facility", method: "실질(별표5 단가)", label: "P형 자동화재탐지", ask: [["unitPrice", 6], ["units", 495], ["elapsed", 8], ["life", 75]], loss: 100, expect: 2717 },
      { cat: "businessFacility", method: "간이(업종별)", label: "다방", ask: [["unitPrice", 375], ["area", 165], ["elapsed", 3], ["life", 6]], loss: 60, expect: 20419 },
      { cat: "businessFacility", method: "간이(업종별)", label: "학원", ask: [["unitPrice", 250], ["area", 165], ["elapsed", 2], ["life", 8]], loss: 40, expect: 12788 },
      { cat: "furniture", method: "개별(별표10)", label: "피아노", ask: [["price", 2888], ["qty", 10], ["elapsed", 2], ["life", 10]], loss: 100, expect: 23682 },
      { cat: "furniture", method: "간이(㎡당)", label: "다방 집기", ask: [["unitPrice", 180], ["area", 165]], loss: 100, expect: 14850 },
      { cat: "furniture", method: "간이(㎡당)", label: "사무실 집기", ask: [["unitPrice", 90], ["area", 165]], loss: 30, expect: 2228 },
    ],
    total: { subtotal: 188203, debris: 18820, realEstate: 162187, movable: 44836, total: 207023 },
  },
  {
    no: 8, title: "축사 (제5장 제8절)", page: "제5장 제8절",
    story: "돈사 2동, 가스난로 15대, 돼지(성돈 150·자돈 50), 사료 5톤.",
    items: [
      { cat: "building", method: "신축단가", label: "비육돈사", ask: [["unitPrice", 380], ["area", 528], ["elapsed", 5], ["life", 30]], loss: 60, expect: 104337 },
      { cat: "building", method: "신축단가", label: "분만·자돈사", ask: [["unitPrice", 617], ["area", 528], ["elapsed", 5], ["life", 30]], loss: 60, expect: 169410 },
      { cat: "furniture", method: "개별(별표10)", label: "가스난로", ask: [["price", 225], ["qty", 15], ["elapsed", 3], ["life", 6]], loss: 100, expect: 1856 },
      { cat: "animalPlant", method: "시중매매가", label: "성돈", ask: [["price", 251], ["qty", 150]], expect: 37650 },
      { cat: "animalPlant", method: "시중매매가", label: "자돈", ask: [["price", 88], ["qty", 50]], expect: 4400 },
      { cat: "inventory", method: "회계장부", label: "사료 5톤", ask: [["value", 2800]], expect: 2800 },
    ],
    total: { subtotal: 320453, debris: 32045, realEstate: 301122, movable: 51377, total: 352499 },
  },
];


// 화면에서 고르는 값 → 엔진 값
export function toItem(x, houseTypes) {
  const cat = CAT[x.cat];
  const m = x.method ? cat.methods.find((mm) => mm.name === x.method) : cat.methods.find((mm) => mm.id === cat.def);
  if (!m) throw new Error(`${x.label}: 산정방식 '${x.method}' 없음`);
  const it = { category: x.cat, method: m.id, label: x.label };
  for (const f of m.fields) if (f.def != null) it[f.k] = f.def;
  for (const [k, v] of x.ask) {
    const f = m.fields.find((ff) => ff.k === k);
    if (!f) throw new Error(`${x.label}: 질문 '${k}'이(가) '${m.name}'에 없음`);
    if (k === "quotes") it.quotes = [v];
    else if (v?.opt && k === "ratio") it.ratio = Number(Object.keys(RATIO_KIND).find((r) => RATIO_KIND[r] === v.opt));
    else if (v?.opt && k === "houseType") it.houseType = houseTypes.find((h) => h.name === v.opt)?.id;
    else if (v?.opt) it[k] = v.opt;
    else it[k] = v;
  }
  if (x.loss != null) it.lossRate = x.loss;
  return it;
}
