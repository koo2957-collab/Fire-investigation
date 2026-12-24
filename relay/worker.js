// 화재피해액 앱 중계 서버 (Cloudflare Workers)
// - 공공 API 인증키는 여기(Workers 비밀값)에만 둔다. 앱(브라우저)에는 키가 없다.
// - 정해진 공공 API 5개만 부른다(임의 주소를 대신 부르는 프록시가 아님).
// - 주소·조회 내용은 기록(log)하지 않는다.
// - AI는 쓰지 않는다(사진 등 자료를 AI 서비스로 보내지 않음).
//
// 비밀값(wrangler secret put …): JUSO_KEY(도로명주소 검색), DATA_GO_KR_KEY(공공데이터포털 '일반 인증키(Decoding)'),
//   VWORLD_KEY(브이월드), APP_TOKEN(앱 설정에 넣는 접근코드),
//   NAVER_CLIENT_ID·NAVER_CLIENT_SECRET(네이버 쇼핑 검색, 선택)
// 환경값(wrangler.toml [vars]): ALLOWED_ORIGINS(쉼표 구분, 예: https://내앱주소), VWORLD_DOMAIN(브이월드 키 발급 시 등록한 도메인)

const UPSTREAM = {
  juso: "https://business.juso.go.kr/addrlink/addrLinkApi.do",
  building: "https://apis.data.go.kr/1613000/BldRgstHubService",
  aptTrade: "https://apis.data.go.kr/1613000/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade",
  landPrice: "https://api.vworld.kr/ned/data/getIndvdLandPriceAttr",
  naverShop: "https://openapi.naver.com/v1/search/shop.json",
};
const TIMEOUT_MS = 12000;

export default {
  fetch: (request, env) => handle(request, env, globalThis.fetch.bind(globalThis)),
};

// fetchImpl을 바꿔 끼울 수 있게 해 둔다(테스트·모의 서버용)
export async function handle(request, env, fetchImpl) {
  const url = new URL(request.url);
  const origin = request.headers.get("Origin") ?? "";
  const cors = corsHeaders(origin, env);
  if (request.method === "OPTIONS") return new Response(null, { status: cors ? 204 : 403, headers: cors ?? {} });
  if (!cors) return json({ error: "허용되지 않은 출처입니다(ALLOWED_ORIGINS 확인)" }, 403, {});
  const path = url.pathname.replace(/\/+$/, "");
  if (request.method !== "GET") return json({ error: "GET만 받습니다" }, 405, cors);
  if (env.APP_TOKEN && request.headers.get("X-App-Token") !== env.APP_TOKEN) return json({ error: "접근코드가 맞지 않습니다" }, 401, cors);

  const p = url.searchParams;
  const call = (u, opts) => timed(fetchImpl, u, opts);
  const routes = {
    "/health": async () => ({ ok: true, keys: { juso: !!env.JUSO_KEY, dataGoKr: !!env.DATA_GO_KR_KEY, vworld: !!env.VWORLD_KEY, shop: !!(env.NAVER_CLIENT_ID && env.NAVER_CLIENT_SECRET) } }),
    "/shop": () => shop(p, env, call),
    "/address": () => address(p, env, call),
    "/building": () => building(p, env, call),
    "/units": () => units(p, env, call),
    "/trades": () => trades(p, env, call),
    "/landprice": () => landPrice(p, env, call),
  };
  const route = routes[path];
  if (!route) return json({ error: "없는 기능입니다" }, 404, cors);
  try {
    const data = await route();
    if (env.MOCK) data.mock = true; // 모의 데이터임을 앱에 알린다
    return json(data, 200, cors);
  } catch (e) {
    const status = e instanceof UserError ? 400 : 502;
    return json({ error: e.message }, status, cors);
  }
}

class UserError extends Error {}
const need = (cond, msg) => { if (!cond) throw new UserError(msg); };
const digits = (v, n) => typeof v === "string" && new RegExp(`^\\d{${n}}$`).test(v);
const keyOf = (env, name, label) => { const k = env[name]; if (!k) throw new Error(`중계 서버에 ${label} 인증키가 없습니다`); return k.includes("%") ? decodeURIComponent(k) : k; };

function corsHeaders(origin, env) {
  // 주소창·명령줄 호출(Origin 없음)은 PC 시험 모드이거나 접근코드가 걸려 있을 때만 받는다
  if (!origin) return env.DEV || env.APP_TOKEN ? {} : null;
  const allowed = String(env.ALLOWED_ORIGINS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const ok = allowed.includes("*") || allowed.includes(origin) || (env.DEV && /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin));
  if (!ok) return null;
  return {
    "Access-Control-Allow-Origin": origin || "*", Vary: "Origin",
    "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Allow-Headers": "X-App-Token", "Access-Control-Max-Age": "86400",
  };
}
const json = (data, status, headers) => new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" } });

async function timed(fetchImpl, u, opts = {}) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), TIMEOUT_MS);
  try {
    const r = await fetchImpl(u, { ...opts, signal: ac.signal });
    const text = await r.text();
    if (!r.ok) throw new Error(`공공 API 응답 오류 ${r.status}${gatewayError(text) ? `: ${gatewayError(text)}` : ""}`);
    return text;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("공공 API 응답이 늦습니다(시간 초과)");
    throw e;
  } finally { clearTimeout(t); }
}

// 공공데이터포털 게이트웨이 오류(XML) — 키 미등록·트래픽 초과 등
function gatewayError(text) {
  const m = /<returnAuthMsg>([^<]*)<\/returnAuthMsg>/.exec(text) ?? /<errMsg>([^<]*)<\/errMsg>/.exec(text);
  if (!m) return null;
  const code = /<returnReasonCode>([^<]*)</.exec(text)?.[1];
  const hint = { "30": "인증키 미등록(활용신청·승인 확인)", "22": "일일 호출 한도 초과", "31": "인증키 기간 만료", "20": "서비스 접근 거부", "12": "서비스 없음(주소 확인)" }[code];
  return `${m[1]}${hint ? ` — ${hint}` : ""}`;
}

// 단순 XML 파서: <item>…</item> 안의 <태그>값</태그>만 읽는다(실거래가 응답용)
export function parseItemsXml(xml) {
  const err = gatewayError(xml);
  if (err) throw new Error(err);
  const code = /<resultCode>([^<]*)<\/resultCode>/.exec(xml)?.[1];
  if (code && !/^0+$/.test(code)) throw new Error(`공공 API 오류 ${code}: ${/<resultMsg>([^<]*)</.exec(xml)?.[1] ?? ""}`);
  const items = [];
  for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const o = {};
    for (const f of m[1].matchAll(/<([A-Za-z0-9_\uAC00-\uD7A3]+)>([^<]*)<\/\1>/g)) o[f[1]] = unxml(f[2]).trim();
    items.push(o);
  }
  return { items, totalCount: Number(/<totalCount>(\d+)</.exec(xml)?.[1] ?? items.length) };
}
const unxml = (s) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
const pick = (o, ...names) => { for (const n of names) if (o[n] != null && o[n] !== "") return String(o[n]).trim(); return ""; };
const num = (s) => { const x = Number(String(s ?? "").replace(/,/g, "").trim()); return Number.isFinite(x) ? x : null; };
const pad4 = (s) => String(Number(s) || 0).padStart(4, "0");

// ── 도로명주소 검색 ──────────────────────────────────
async function address(p, env, call) {
  const q = (p.get("q") ?? "").trim();
  need(q.length >= 2 && q.length <= 80, "검색어는 2~80자로 넣으세요");
  const u = new URL(UPSTREAM.juso);
  u.search = new URLSearchParams({ confmKey: keyOf(env, "JUSO_KEY", "도로명주소"), currentPage: "1", countPerPage: "20", keyword: q, resultType: "json" });
  const d = JSON.parse(await call(u));
  const c = d?.results?.common ?? {};
  if (c.errorCode && c.errorCode !== "0") throw new UserError(`주소 검색: ${c.errorMessage ?? c.errorCode}`);
  return {
    total: Number(c.totalCount ?? 0),
    items: (d?.results?.juso ?? []).map((j) => normalizeJuso(j)),
  };
}
export function normalizeJuso(j) {
  const adm = String(j.admCd ?? "");
  const mt = String(j.mtYn ?? "0") === "1";
  return {
    roadAddr: j.roadAddr ?? "", jibunAddr: j.jibunAddr ?? "", zipNo: j.zipNo ?? "", bdNm: j.bdNm ?? "",
    apt: String(j.bdKdcd ?? "") === "1", // 공동주택 여부
    sido: j.siNm ?? "", sgg: j.sggNm ?? "", emd: j.emdNm ?? "",
    admCd: adm, sigunguCd: adm.slice(0, 5), bjdongCd: adm.slice(5, 10),
    platGbCd: mt ? "1" : "0", bun: pad4(j.lnbrMnnm), ji: pad4(j.lnbrSlno),
    pnu: adm.length === 10 ? `${adm}${mt ? "2" : "1"}${pad4(j.lnbrMnnm)}${pad4(j.lnbrSlno)}` : "",
  };
}

// ── 건축물대장(건축HUB) ──────────────────────────────
function lotParams(p) {
  const o = { sigunguCd: p.get("sigunguCd"), bjdongCd: p.get("bjdongCd"), platGbCd: p.get("platGbCd") ?? "0", bun: p.get("bun"), ji: p.get("ji") ?? "0000" };
  need(digits(o.sigunguCd, 5) && digits(o.bjdongCd, 5) && /^[01]$/.test(o.platGbCd) && digits(o.bun, 4) && digits(o.ji, 4), "지번 코드 형식이 맞지 않습니다");
  return o;
}
async function hub(op, params, env, call, rows = 100) {
  const u = new URL(`${UPSTREAM.building}/${op}`);
  u.search = new URLSearchParams({ serviceKey: keyOf(env, "DATA_GO_KR_KEY", "공공데이터포털"), ...params, numOfRows: String(rows), pageNo: "1", _type: "json" });
  const text = await call(u);
  if (text.trimStart().startsWith("<")) { const e = gatewayError(text); throw new Error(`건축물대장: ${e ?? "XML 응답(인증키·활용신청 확인)"}`); }
  const d = JSON.parse(text);
  const h = d?.response?.header ?? {};
  if (h.resultCode && !/^0+$/.test(h.resultCode)) throw new Error(`건축물대장 오류 ${h.resultCode}: ${h.resultMsg ?? ""}`);
  const it = d?.response?.body?.items?.item;
  return Array.isArray(it) ? it : it ? [it] : [];
}
export function normalizeTitle(t) {
  return {
    pk: pick(t, "mgmBldrgstPk"), regKind: pick(t, "regstrKindCdNm"), mainAtch: pick(t, "mainAtchGbCdNm"),
    bldNm: pick(t, "bldNm"), dongNm: pick(t, "dongNm"), platPlc: pick(t, "platPlc"), newPlatPlc: pick(t, "newPlatPlc"),
    mainPurps: pick(t, "mainPurpsCdNm"), etcPurps: pick(t, "etcPurps"),
    strct: pick(t, "strctCdNm"), etcStrct: pick(t, "etcStrct"), roof: pick(t, "roofCdNm"), etcRoof: pick(t, "etcRoof"),
    grndFlr: num(t.grndFlrCnt), ugrndFlr: num(t.ugrndFlrCnt), totArea: num(t.totArea), archArea: num(t.archArea),
    useAprDay: pick(t, "useAprDay"), hhld: num(t.hhldCnt), ho: num(t.hoCnt),
  };
}
async function building(p, env, call) {
  const lot = lotParams(p);
  const titles = (await hub("getBrTitleInfo", lot, env, call)).map(normalizeTitle);
  const out = { titles };
  if (p.get("raw") === "1") out.raw = (await hub("getBrTitleInfo", lot, env, call, 1))[0] ?? null;
  return out;
}
async function units(p, env, call) {
  const lot = lotParams(p);
  const dongNm = (p.get("dongNm") ?? "").trim(), hoNm = (p.get("hoNm") ?? "").trim();
  need(hoNm.length > 0 && hoNm.length <= 20 && dongNm.length <= 20, "호(필수)·동 이름을 넣으세요");
  const rows = await hub("getBrExposPubuseAreaInfo", { ...lot, ...(dongNm ? { dongNm } : {}), hoNm }, env, call);
  return {
    items: rows.map((r) => ({
      dongNm: pick(r, "dongNm"), hoNm: pick(r, "hoNm"), flr: pick(r, "flrNoNm"), kind: pick(r, "exposPubuseGbCdNm"),
      purps: pick(r, "mainPurpsCdNm"), etcPurps: pick(r, "etcPurps"), area: num(r.area),
    })),
  };
}

// ── 아파트 매매 실거래가 ─────────────────────────────
// 응답 항목 이름이 개편 전(한글)·후(영문) 두 가지라 둘 다 읽는다.
export function normalizeTrade(o) {
  return {
    aptNm: pick(o, "aptNm", "아파트"), umdNm: pick(o, "umdNm", "법정동"), jibun: pick(o, "jibun", "지번"),
    amount: num(pick(o, "dealAmount", "거래금액")), area: num(pick(o, "excluUseAr", "전용면적")), floor: num(pick(o, "floor", "층")),
    y: num(pick(o, "dealYear", "년")), m: num(pick(o, "dealMonth", "월")), d: num(pick(o, "dealDay", "일")),
    buildYear: num(pick(o, "buildYear", "건축년도")), canceled: /^O$/i.test(pick(o, "cdealType", "해제여부")),
  };
}
async function trades(p, env, call) {
  const lawd = p.get("lawdCd"), ymd = p.get("ymd");
  need(digits(lawd, 5), "지역코드(시군구 5자리)가 필요합니다");
  need(/^\d{6}(,\d{6}){0,11}$/.test(ymd ?? ""), "계약월(YYYYMM, 쉼표로 최대 12개)이 필요합니다");
  const key = keyOf(env, "DATA_GO_KR_KEY", "공공데이터포털");
  const months = ymd.split(",");
  const all = [];
  for (const m of months) {
    const u = new URL(UPSTREAM.aptTrade);
    u.search = new URLSearchParams({ serviceKey: key, LAWD_CD: lawd, DEAL_YMD: m, pageNo: "1", numOfRows: "1000" });
    const { items } = parseItemsXml(await call(u));
    for (const it of items) all.push(normalizeTrade(it));
  }
  const out = { months, items: all };
  if (p.get("raw") === "1") {
    const u = new URL(UPSTREAM.aptTrade);
    u.search = new URLSearchParams({ serviceKey: key, LAWD_CD: lawd, DEAL_YMD: months[0], pageNo: "1", numOfRows: "1" });
    out.raw = parseItemsXml(await call(u)).items[0] ?? null;
  }
  return out;
}

// ── 개별공시지가(브이월드) — 참고용 ──────────────────
async function landPrice(p, env, call) {
  const pnu = p.get("pnu");
  need(digits(pnu, 19), "필지고유번호(PNU 19자리)가 필요합니다");
  const u = new URL(UPSTREAM.landPrice);
  u.search = new URLSearchParams({ key: keyOf(env, "VWORLD_KEY", "브이월드"), pnu, format: "json", numOfRows: "10", pageNo: "1", ...(env.VWORLD_DOMAIN ? { domain: env.VWORLD_DOMAIN } : {}) });
  const d = JSON.parse(await call(u));
  const f = d?.indvdLandPrices?.field ?? [];
  const list = (Array.isArray(f) ? f : [f]).map((x) => ({ year: pick(x, "stdrYear"), month: pick(x, "stdrMt"), price: num(x.pblntfPclnd), date: pick(x, "pblntfDe") }))
    .filter((x) => x.price != null).sort((a, b) => b.year.localeCompare(a.year));
  if (!list.length && d?.indvdLandPrices?.resultCode) throw new Error(`공시지가: ${d.indvdLandPrices.resultMsg ?? d.indvdLandPrices.resultCode}`);
  return { pnu, items: list };
}

// ── 네이버 쇼핑 검색 — 표에 없는 품목의 조사자 확인가 참고 ──
async function shop(p, env, call) {
  const q = (p.get("q") ?? "").trim();
  need(q.length >= 2 && q.length <= 60, "검색어는 2~60자로 넣으세요");
  if (!env.NAVER_CLIENT_ID || !env.NAVER_CLIENT_SECRET) throw new UserError("중계 서버에 네이버 쇼핑 검색 키가 없습니다. 링크로 직접 조회하세요");
  const u = new URL(UPSTREAM.naverShop);
  u.search = new URLSearchParams({ query: q, display: "20", sort: "sim" });
  const d = JSON.parse(await call(u, { headers: { "X-Naver-Client-Id": env.NAVER_CLIENT_ID, "X-Naver-Client-Secret": env.NAVER_CLIENT_SECRET } }));
  return { q, items: (d.items ?? []).map(normalizeShop).filter((x) => x.price > 0) };
}
export function normalizeShop(x) {
  const plain = (s) => unxml(String(s ?? "").replace(/<[^>]+>/g, "")).trim();
  return {
    title: plain(x.title), price: num(x.lprice) ?? 0, mall: plain(x.mallName), maker: plain(x.maker), brand: plain(x.brand),
    category: [x.category1, x.category2, x.category3, x.category4].map(plain).filter(Boolean).join(" > "),
    link: /^https:\/\//.test(x.link ?? "") ? x.link : "",
  };
}
