// 4단계 주소 연동 — 중계 서버(모의 공공 API 응답)와 변환 함수 검사
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { handle, parseItemsXml, normalizeJuso, normalizeTrade } from "../relay/worker.js";
import { mockFetch } from "../relay/mock.js";
import { buildingCandidates, registerKeys, apartmentClass, elapsedFromApproval, pricePerM2, tradeMonths, exclusiveArea, houseTypeOf, structMatch, titleSummary, registerRows, syncPrefill, splitUnit, isAuto, autoNotes, unitQueries, matchUnits } from "../src/lookup.js";

const rows = JSON.parse(readFileSync(new URL("../data/buildingUnitCost.json", import.meta.url), "utf8")).rows;
const env = { DEV: true, JUSO_KEY: "k", DATA_GO_KR_KEY: "k", APP_TOKEN: "tok" };
const ORIGIN = "http://localhost:5173";
async function get(path, { e = env, origin = ORIGIN, token = "tok", f = mockFetch } = {}) {
  const r = await handle(new Request(`http://relay${path}`, { headers: { Origin: origin, ...(token ? { "X-App-Token": token } : {}) } }), e, f);
  return { status: r.status, body: await r.json(), headers: r.headers };
}

test("중계: 허용되지 않은 출처·잘못된 접근코드는 막음", async () => {
  assert.equal((await get("/health", { origin: "https://evil.example" })).status, 403);
  assert.equal((await get("/health", { token: "x" })).status, 401);
  const ok = await get("/health");
  assert.equal(ok.status, 200);
  assert.equal(ok.headers.get("access-control-allow-origin"), ORIGIN);
  const prod = await get("/health", { e: { ...env, DEV: false, ALLOWED_ORIGINS: "https://app.example" }, origin: "https://app.example" });
  assert.equal(prod.status, 200);
  assert.equal((await get("/health", { e: { ...env, DEV: false, APP_TOKEN: "" }, origin: "" })).status, 403, "출처 없음 + 접근코드 없음은 거부");
  assert.equal((await get("/health", { origin: "" })).status, 200, "PC 시험 모드는 주소창 호출 허용");
});

test("중계: 주소 검색 → 법정동코드·지번", async () => {
  const { body } = await get("/address?q=" + encodeURIComponent("사하구 예시로 1"));
  const a = body.items[0];
  assert.deepEqual([a.sigunguCd, a.bjdongCd, a.platGbCd, a.bun, a.ji, a.apt], ["26380", "10100", "0", "0100", "0002", true]);
  assert.equal((await get("/address?q=a")).status, 400, "검색어 너무 짧음");
});

test("중계: 산 지번은 건축물대장 platGbCd=1", () => {
  const a = normalizeJuso({ admCd: "2638010100", mtYn: "1", lnbrMnnm: "7", lnbrSlno: "0" });
  assert.deepEqual([a.platGbCd, a.bun, a.ji], ["1", "0007", "0000"]);
});

test("중계: 건축물대장 표제부 정규화, 전유면적", async () => {
  const { body } = await get("/building?sigunguCd=26380&bjdongCd=10100&platGbCd=0&bun=0100&ji=0002");
  assert.equal(body.titles.length, 3);
  assert.deepEqual([body.titles[0].dongNm, body.titles[0].strct, body.titles[0].grndFlr, body.titles[0].useAprDay], ["101동", "철근콘크리트구조", 15, "20100315"]);
  assert.equal((await get("/building?sigunguCd=26380&bjdongCd=1010&platGbCd=0&bun=0100&ji=0002")).status, 400, "코드 형식 검사");
  const u = await get("/units?sigunguCd=26380&bjdongCd=10100&platGbCd=0&bun=0100&ji=0002&dongNm=101동&hoNm=1203호");
  assert.equal(exclusiveArea(u.body.items), 84.97);
});

test("중계: 실거래가 XML(영문·한글 항목 이름 모두)", async () => {
  const { body } = await get("/trades?lawdCd=26380&ymd=202611,202610,202609,202608");
  assert.equal(body.items.length, 6);
  assert.ok(body.items.some((t) => t.canceled));
  const old = normalizeTrade({ 아파트: "가나", 법정동: " 예시동", 거래금액: "  50,000", 전용면적: "84.9", 년: "2020", 월: "1", 일: "2" });
  assert.deepEqual([old.aptNm, old.umdNm, old.amount, old.area], ["가나", "예시동", 50000, 84.9]);
});

test("중계: 공공데이터포털 게이트웨이 오류를 알아듣게 바꿈", () => {
  const xml = "<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg><returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>";
  assert.throws(() => parseItemsXml(xml), /인증키 미등록/);
});

test("중계: 인증키가 없으면 무엇이 없는지 알려 줌", async () => {
  const r = await get("/building?sigunguCd=26380&bjdongCd=10100&platGbCd=0&bun=0100&ji=0002", { e: { ...env, DATA_GO_KR_KEY: "" } });
  assert.equal(r.status, 502);
  assert.match(r.body.error, /공공데이터포털 인증키가 없습니다/);
});

test("중계: 뺀 기능(공시지가)과 모르는 주소는 받지 않음", async () => {
  for (const path of ["/landprice?pnu=2638010100101000002", "/nothing"]) assert.equal((await get(path)).status, 404, path);
  assert.deepEqual(Object.keys((await get("/health")).body.keys), ["juso", "dataGoKr", "shop"]);
});

test("변환: 아파트 층수 구분", () => {
  assert.deepEqual([5, 6, 14, 15].map(apartmentClass), ["저층형", "고층형", "고층형", "초고층형"]);
});

test("변환: 구조 낱말 비교가 철골철근·경량철골과 섞이지 않음", () => {
  assert.equal(structMatch("철골철근콘크리트조 슬래브지붕", "철근콘크리트조"), false);
  assert.equal(structMatch("경량철골조 판넬지붕", "철골조"), false);
  assert.equal(structMatch("시멘트벽돌조 목조지붕틀", "벽돌조"), true);
  assert.equal(structMatch("조립식샌드위치판넬(1)", "판넬"), true);
});

test("변환: 15층 철근콘크리트 아파트 → 별표4 아파트 초고층형 후보가 맨 위", () => {
  const t = { mainPurps: "공동주택", etcPurps: "아파트", strct: "철근콘크리트구조", roof: "(철근)콘크리트", grndFlr: 15 };
  const c = buildingCandidates(rows, t);
  assert.equal(c[0].row.use, "아파트");
  assert.match(c[0].row.struct, /^철근콘크리트조 .*\(초고층형\)/);
  assert.ok(c.slice(0, 2).every((x) => x.row.struct.includes("초고층형")));
  assert.equal(registerKeys(t).aptClass, "초고층형");
});

test("변환: 벽돌조 단독주택·판넬 공장 후보", () => {
  const house = buildingCandidates(rows, { mainPurps: "단독주택", etcPurps: "단독주택", strct: "벽돌구조", roof: "기와" });
  assert.equal(house[0].row.use, "일반주택");
  assert.match(house[0].row.struct, /벽돌조.*기와/);
  const fac = buildingCandidates(rows, { mainPurps: "공장", etcPurps: "공장", strct: "일반철골구조", etcStrct: "샌드위치판넬", roof: "기타지붕" });
  assert.equal(fac[0].row.cat, "공장");
  assert.match(fac[0].row.struct, /판넬|패널/);
});

test("변환: 사용승인일 → 경과연수(1년 미만 버림)", () => {
  assert.deepEqual(elapsedFromApproval("20100315", "2026-12-23"), { elapsed: 16, note: "건축물대장 사용승인일 2010-03-15 ~ 화재일 2026-12-23" });
  assert.equal(elapsedFromApproval("20100315", "2026-03-14").elapsed, 15);
  assert.equal(elapsedFromApproval("", "2026-03-14"), null);
});

test("변환: ㎡당 주택가격 — 같은 단지 우선, 해제 거래 제외", async () => {
  const { body } = await get("/trades?lawdCd=26380&ymd=202611,202610,202609,202608");
  const p = pricePerM2(body.items, { aptNm: "예시아파트", umdNm: "예시동" });
  // 42,000/84.97=494.29, 41,500/84.97=488.41, 33,000/59.94=550.55 → 평균 511.08
  assert.deepEqual([p.scope, p.n, p.priceManwon, p.canceledExcluded], ["같은 단지", 3, 511, 1]);
  assert.equal(pricePerM2(body.items, { aptNm: "없는단지", umdNm: "예시동" }).scope, "같은 법정동");
  assert.equal(tradeMonths("2026-12-23", 3).join(","), "202612,202611,202610");
  assert.equal(tradeMonths("2026-01-05", 2).join(","), "202601,202512");
});

test("변환: 주택종류·요약 문구", () => {
  assert.equal(houseTypeOf({ mainPurps: "공동주택", etcPurps: "다세대주택" }), "otherMulti");
  assert.equal(houseTypeOf({ mainPurps: "단독주택", etcPurps: "다가구주택" }), "detached");
  assert.equal(titleSummary({ dongNm: "101동", mainPurps: "공동주택", etcPurps: "아파트", strct: "철근콘크리트구조", roof: "(철근)콘크리트", grndFlr: 15, ugrndFlr: 2, totArea: 12450.6, useAprDay: "20100315" }),
    "101동 · 공동주택(아파트) · 철근콘크리트구조, (철근)콘크리트 지붕 · 지상 15층/지하 2층 · 연면적 12,450.6㎡ · 사용승인 2010-03-15");
});

const SITE = { titleIdx: 0, titles: [{ dongNm: "101동", mainPurps: "공동주택", etcPurps: "아파트", useAprDay: "20100315", grndFlr: 15 }, { dongNm: "102동", mainPurps: "공동주택", etcPurps: "아파트", useAprDay: "20160315", grndFlr: 15 }],
  unit: { dongNm: "101동", hoNm: "1203호", area: 84.97 }, price: { priceManwon: 511, scope: "같은 단지", n: 3, period: "2026.07~2026.12", source: "실거래가" } };
test("자동 입력: 건물·부대설비 경과연수, 가재도구 종류·면적·가격", () => {
  const b = syncPrefill({ category: "building", method: "standard", label: "" }, SITE, "2026-12-23", { label: true });
  assert.deepEqual([b.elapsed, b.label, isAuto(b, "elapsed")], [16, "101동", true]);
  assert.equal(syncPrefill({ category: "facility", method: "simple" }, SITE, "2026-12-23").elapsed, 16);
  const g = syncPrefill({ category: "householdGoods", method: "simple" }, SITE, "2026-12-23");
  assert.deepEqual([g.houseType, g.areaM2, g.priceManwon], ["apt", 84.97, 511]);
  assert.equal(autoNotes(g).length, 2);
  assert.equal(syncPrefill({ category: "householdGoods", method: "individual" }, SITE, "2026-12-23").auto, undefined);
  assert.equal(syncPrefill({ category: "vehicle", method: "standard" }, SITE, "2026-12-23").elapsed, undefined);
});
test("자동 입력: 한 가구 단독주택은 연면적이 집 면적, 다가구·겸용은 넣지 않음", () => {
  const area = (t) => syncPrefill({ category: "householdGoods", method: "simple" }, { titles: [{ mainPurps: "단독주택", totArea: 98.5, ...t }] }, "2026-12-23").areaM2;
  for (const etcPurps of ["", "주택", "단독주택", "단독주택(1가구)", "농가주택"]) assert.equal(area({ etcPurps }), 98.5, etcPurps);
  for (const etcPurps of ["다가구주택", "단독주택(다가구 3가구)", "단독주택(2가구)", "다중주택", "주택및점포", "주택,창고", "근린생활시설"]) assert.equal(area({ etcPurps }), undefined, etcPurps);
  assert.deepEqual([area({ hhld: 3 }), area({ ho: 2 }), area({ totArea: 0 }), area({ mainAtch: "부속건축물" }), area({ mainPurps: "공동주택", etcPurps: "아파트" })], Array(5).fill(undefined));
  const it = { category: "householdGoods", method: "simple", areaM2: 60 };
  assert.equal(syncPrefill(it, { titles: [{ mainPurps: "단독주택", totArea: 98.5 }] }, "2026-12-23").areaM2, 60, "직접 적은 값은 그대로");
});
test("주소 검색어 끝의 동·호를 떼어 냄", () => {
  const f = (s) => Object.values(splitUnit(s)).join("|");
  assert.equal(f("사하구 낙동대로 398 101동 1203호"), "사하구 낙동대로 398|101동|1203호");
  assert.equal(f("낙동대로 398 제101동 제1203호"), "낙동대로 398|101동|1203호");
  assert.equal(f("낙동대로 398 가동 201호"), "낙동대로 398|가동|201호");
  assert.equal(f("낙동대로 398 201호"), "낙동대로 398||201호");
  for (const s of ["사하구 낙동대로 398", "사하구 하단동 101-2", "명지1동", "예시아파트 101동"]) assert.equal(f(s), s + "||");
});
test("자동 입력: 동을 바꾸면 자동값만 따라가고 직접 적은 값은 그대로", () => {
  const b = syncPrefill({ category: "building", method: "standard", label: "" }, SITE, "2026-12-23", { label: true });
  const other = { ...SITE, titleIdx: 1, unit: undefined };
  syncPrefill(b, other, "2026-12-23", { label: true });
  assert.deepEqual([b.elapsed, b.label], [10, "102동"]);
  b.elapsed = 3; delete b.elapsedNote;
  syncPrefill(b, SITE, "2026-12-23", { label: true });
  assert.deepEqual([b.elapsed, b.elapsedNote, b.label], [3, undefined, "101동"]);
  assert.deepEqual(autoNotes(b), []);
  // 날짜로 계산해 우연히 같은 숫자가 나와도 직접 넣은 것으로 본다
  const same = syncPrefill({ category: "building", method: "standard" }, SITE, "2026-12-23");
  same.elapsedNote = "개·보수 반영";
  syncPrefill(same, other, "2026-12-23");
  assert.deepEqual([same.elapsed, same.elapsedNote], [16, "개·보수 반영"]);
  // 다른 동의 면적은 남기지 않는다
  const g = syncPrefill({ category: "householdGoods", method: "simple" }, SITE, "2026-12-23");
  syncPrefill(g, other, "2026-12-23");
  assert.deepEqual([g.areaM2, g.priceManwon], [undefined, 511]);
});
test("자동 입력: 화재일이 사용승인일보다 앞서면 경과연수를 넣지 않음", () => {
  assert.equal(syncPrefill({ category: "building", method: "standard" }, SITE, "2005-01-01").elapsed, undefined);
});

test("동·호: 대장 표기가 달라도 찾고, 다른 동의 면적은 쓰지 않음", () => {
  const find = (rows, dong, ho) => { // 글자 그대로 비교하는 공공 API 흉내
    for (const set of unitQueries(dong, ho)) for (const q of set) {
      const a = exclusiveArea(matchUnits(rows.filter((r) => r.hoNm === q.hoNm && (!q.dongNm || r.dongNm === q.dongNm)), dong, ho));
      if (a) return a;
    }
    return null;
  };
  const row = (dongNm, hoNm, area, kind = "전유") => ({ dongNm, hoNm, area, kind });
  for (const [d, h] of [["101동", "1203호"], ["101", "1203"], ["101동", "1203"], ["101", "1203호"], ["제101동", "제1203호"]])
    for (const [qd, qh] of [["101동", "1203호"], ["101", "1203"]])
      assert.equal(find([row("102동", h, 59), row(d, h, 84.97), row(d, h, 21, "공용")], qd, qh), 84.97, `대장 ${d} ${h} ← 입력 ${qd} ${qh}`);
  assert.equal(find([row("", "302호", 49.5)], "", "302"), 49.5, "동이 없는 빌라");
  assert.equal(find([row("", "302", 49.5)], "가동", "302호"), 49.5, "대장에 동 이름이 비어 있음");
  assert.equal(find([row("102동", "1203호", 59)], "101동", "1203호"), null, "다른 동");
  assert.equal(find([row("101동", "1203호", 84), row("102동", "1203호", 59)], "", "1203"), null, "동을 안 적었는데 여러 동");
});
test("건축물대장 보기: 받은 값만, 같은 말은 한 번", () => {
  const rows = Object.fromEntries(registerRows({ dongNm: "101동", mainPurps: "공동주택", etcPurps: "아파트", strct: "벽돌구조", etcStrct: "벽돌구조", grndFlr: 15, ugrndFlr: 0, totArea: 12450.6, archArea: null, useAprDay: "20100315", hhld: 120, ho: 0 }));
  assert.deepEqual(rows, { "건물 이름": "101동", 용도: "공동주택 (아파트)", 구조: "벽돌구조", 층수: "지상 15층", 연면적: "12,450.6㎡", "세대·호수": "120세대", 사용승인일: "2010-03-15" });
});
