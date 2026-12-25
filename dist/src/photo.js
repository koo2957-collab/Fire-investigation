// 5단계 시가조사표·현장사진·쇼핑 검색 도우미 — 순수 함수들.
// AI 식별은 없다. 재구입비는 언제나 시가조사표 행(또는 조사자 확인가)에서 온다.

// 시가조사표 파일·이름
export const TABLE_FILE = { machinery: "priceMachinery", tools: "priceTools", goods: "priceGoods" };
export const TABLE_TITLE = { machinery: "별표8", tools: "별표9", goods: "별표10" };
export const tableOfPicker = (picker) => (picker?.startsWith("price:") ? picker.slice(6) : null);

// 재구입비 근거 종류(조사서에 적는다)
export const PRICE_SOURCES = ["시가조사표", "조사자 확인가", "장부", "감정서", "견적서"];

// ── 표에 없는 품목: 쇼핑 검색 ─────────────────────────
export const shopLinks = (q) => [
  { name: "네이버 쇼핑", url: `https://search.shopping.naver.com/search/all?query=${encodeURIComponent(q)}` },
  { name: "다나와", url: `https://search.danawa.com/dsearch.php?query=${encodeURIComponent(q)}` },
];
export const wonToThousand = (won) => Math.round(Number(won) / 1000);
export const median = (xs) => {
  const a = xs.filter((x) => Number.isFinite(x)).sort((p, q) => p - q);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : Math.round((a[m - 1] + a[m]) / 2);
};

// 저장은 세계표준시(ISO)로, 화면·조사서에는 한국시간 "2026-12-25 08:30"으로 보인다
export const kstStamp = (t) => (t ? new Date(t).toLocaleString("sv-SE", { timeZone: "Asia/Seoul" }).slice(0, 16) : "");

// ── 사진 크기 ─────────────────────────────────────────
// 기기 보관용으로 긴 변 2000px 안에서 비율을 지켜 줄인다(다시 저장하면 촬영 위치정보도 빠진다).
export function resizePlan(w, h, { maxEdge = 2000 } = {}) {
  const k = Math.min(1, maxEdge / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}
