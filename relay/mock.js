// 모의 공공 API 응답 — 인증키 없이 화면·중계 서버를 점검하기 위한 가짜 자료(실제 건물이 아님).
// 응답 모양은 각 API의 형식(도로명주소 JSON, 건축HUB JSON, 실거래가 XML, 브이월드 JSON)을 따른다.

const JUSO = {
  results: {
    common: { errorCode: "0", errorMessage: "정상", totalCount: "1" },
    juso: [{
      roadAddr: "부산광역시 사하구 예시로 1 (예시동, 예시아파트)", jibunAddr: "부산광역시 사하구 예시동 100-2 예시아파트", zipNo: "49300",
      admCd: "2638010100", bdNm: "예시아파트", bdKdcd: "1", siNm: "부산광역시", sggNm: "사하구", emdNm: "예시동", mtYn: "0", lnbrMnnm: "100", lnbrSlno: "2",
    }],
  },
};

const TITLE = [
  { mgmBldrgstPk: "MOCK-1", regstrKindCdNm: "일반건축물", mainAtchGbCdNm: "주건축물", bldNm: "예시아파트", dongNm: "101동", platPlc: "부산광역시 사하구 예시동 100-2번지",
    newPlatPlc: "부산광역시 사하구 예시로 1", mainPurpsCdNm: "공동주택", etcPurps: "아파트", strctCdNm: "철근콘크리트구조", etcStrct: "철근콘크리트조",
    roofCdNm: "(철근)콘크리트", etcRoof: "평슬래브", grndFlrCnt: 15, ugrndFlrCnt: 2, totArea: 12450.6, archArea: 820.3, useAprDay: "20100315", hhldCnt: 120, hoCnt: 0 },
  { mgmBldrgstPk: "MOCK-2", regstrKindCdNm: "일반건축물", mainAtchGbCdNm: "주건축물", bldNm: "예시아파트", dongNm: "102동", platPlc: "부산광역시 사하구 예시동 100-2번지",
    newPlatPlc: "부산광역시 사하구 예시로 1", mainPurpsCdNm: "공동주택", etcPurps: "아파트", strctCdNm: "철근콘크리트구조", etcStrct: "",
    roofCdNm: "(철근)콘크리트", etcRoof: "", grndFlrCnt: 12, ugrndFlrCnt: 1, totArea: 9800.2, archArea: 760.1, useAprDay: "20100315", hhldCnt: 96, hoCnt: 0 },
  { mgmBldrgstPk: "MOCK-3", regstrKindCdNm: "일반건축물", mainAtchGbCdNm: "부속건축물", bldNm: "예시아파트", dongNm: "관리동", platPlc: "부산광역시 사하구 예시동 100-2번지",
    newPlatPlc: "부산광역시 사하구 예시로 1", mainPurpsCdNm: "제1종근린생활시설", etcPurps: "관리사무소", strctCdNm: "철근콘크리트구조", etcStrct: "",
    roofCdNm: "(철근)콘크리트", etcRoof: "", grndFlrCnt: 2, ugrndFlrCnt: 0, totArea: 310.5, archArea: 160.2, useAprDay: "20100315", hhldCnt: 0, hoCnt: 0 },
];
const UNITS = [
  { dongNm: "101동", hoNm: "1203호", flrNoNm: "12층", exposPubuseGbCdNm: "전유", mainPurpsCdNm: "공동주택", etcPurps: "아파트", area: 84.97 },
  { dongNm: "101동", hoNm: "1203호", flrNoNm: "12층", exposPubuseGbCdNm: "공용", mainPurpsCdNm: "공동주택", etcPurps: "계단실", area: 21.4 },
];
const hubJson = (items) => JSON.stringify({ response: { header: { resultCode: "00", resultMsg: "NORMAL SERVICE." }, body: { items: { item: items }, numOfRows: 100, pageNo: 1, totalCount: items.length } } });

const TRADES = [
  ["예시아파트", "예시동", "42,000", "84.97", "12", "2026", "11", "3", ""],
  ["예시아파트", "예시동", "41,500", "84.97", "7", "2026", "10", "21", ""],
  ["예시아파트", "예시동", "33,000", "59.94", "3", "2026", "9", "9", ""],
  ["예시아파트", "예시동", "39,000", "84.97", "15", "2026", "8", "30", "O"], // 해제된 거래
  ["다른아파트", "예시동", "25,000", "59.81", "5", "2026", "11", "14", ""],
  ["다른아파트", "옆동", "60,000", "114.9", "20", "2026", "10", "2", ""],
];
function tradesXml(ym) {
  const rows = TRADES.filter((t) => `${t[5]}${String(t[6]).padStart(2, "0")}` === ym);
  const items = rows.map((t) => `<item><aptNm>${t[0]}</aptNm><umdNm>${t[1]}</umdNm><dealAmount>${t[2]}</dealAmount><excluUseAr>${t[3]}</excluUseAr><floor>${t[4]}</floor><dealYear>${t[5]}</dealYear><dealMonth>${t[6]}</dealMonth><dealDay>${t[7]}</dealDay><buildYear>2010</buildYear><cdealType>${t[8]}</cdealType></item>`).join("");
  return `<?xml version="1.0" encoding="UTF-8"?><response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header><body><items>${items}</items><numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>${rows.length}</totalCount></body></response>`;
}
const LAND = { indvdLandPrices: { field: [
  { pnu: "2638010100101000002", stdrYear: "2026", stdrMt: "01", pblntfPclnd: "2350000", pblntfDe: "2026-04-30" },
  { pnu: "2638010100101000002", stdrYear: "2025", stdrMt: "01", pblntfPclnd: "2280000", pblntfDe: "2025-04-30" },
], totalCount: "2" } };

// 사진 인식 모의 응답 — 사진 내용과 관계없이 늘 '양문형 냉장고'로 답한다(화면 점검용)
const AI_RESULT = {
  items: [{ name: "양문형 냉장고", tableNames: ["냉장고"], spec: "양문형", size: "830ℓ", maker: "예시전자", model: "",
    evidence: "모의 응답: 문 2개, 높이 약 1.8m", confidence: "medium" }],
  note: "모의 응답입니다(실제 사진을 보지 않음).",
};
const SHOP = { items: [
  { title: "예시전자 <b>양문형 냉장고</b> 830L", lprice: "1890000", mallName: "예시몰", maker: "예시전자", brand: "예시", category1: "디지털/가전", category2: "냉장고", link: "https://example.com/1" },
  { title: "예시전자 <b>양문형 냉장고</b> 821L 메탈", lprice: "2150000", mallName: "다른몰", maker: "예시전자", brand: "예시", category1: "디지털/가전", category2: "냉장고", link: "https://example.com/2" },
] };

export async function mockFetch(input, init = {}) {
  const u = new URL(String(input));
  const ok = (body, type = "application/json") => new Response(body, { status: 200, headers: { "Content-Type": type } });
  if (u.hostname === "api.anthropic.com" && u.pathname === "/v1/messages") {
    const body = JSON.parse(init.body ?? "{}");
    return ok(JSON.stringify({
      id: "msg_mock", type: "message", role: "assistant", model: body.model, stop_reason: "end_turn", stop_sequence: null, stop_details: null,
      content: [{ type: "text", text: JSON.stringify(AI_RESULT) }], usage: { input_tokens: 1, output_tokens: 1 },
    }));
  }
  if (u.hostname === "openapi.naver.com") return ok(JSON.stringify(SHOP));
  if (u.hostname === "business.juso.go.kr") {
    const q = u.searchParams.get("keyword") ?? "";
    return ok(JSON.stringify(/예시|사하/.test(q) ? JUSO : { results: { common: { errorCode: "0", totalCount: "0" }, juso: [] } }));
  }
  if (u.pathname.endsWith("/getBrTitleInfo")) return ok(hubJson(TITLE));
  if (u.pathname.endsWith("/getBrExposPubuseAreaInfo")) {
    const ho = u.searchParams.get("hoNm"), dong = u.searchParams.get("dongNm");
    return ok(hubJson(UNITS.filter((x) => x.hoNm === ho && (!dong || x.dongNm === dong))));
  }
  if (u.pathname.endsWith("/getRTMSDataSvcAptTrade")) return ok(tradesXml(u.searchParams.get("DEAL_YMD")), "application/xml");
  if (u.hostname === "api.vworld.kr") return ok(JSON.stringify(LAND));
  return new Response("not found", { status: 404 });
}
