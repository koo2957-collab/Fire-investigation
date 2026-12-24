// 중계 서버 호출 — 공공 API 인증키는 중계 서버에만 있고, 앱은 중계 서버 주소와 접근코드만 안다.
// 보내는 것: 주소 검색어, 지번 코드, 동·호, 계약월, 쇼핑 검색어(품명·모델명).
// 사건 자료(주소 외 피해 내용·금액·조사자)와 사진은 보내지 않는다. AI 서비스는 쓰지 않는다.
const K = { url: "fd.relayUrl", token: "fd.relayToken" };

export const relaySettings = () => ({ url: localStorage.getItem(K.url) ?? "", token: localStorage.getItem(K.token) ?? "" });
export function saveRelaySettings({ url, token }) {
  const u = String(url ?? "").trim().replace(/\/+$/, "");
  if (u && !(/^https:\/\/[^\s]+$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/\S*)?$/.test(u)))
    throw new Error("중계 서버 주소는 https:// 로 시작해야 합니다(PC 시험용 http://localhost 만 예외)");
  localStorage.setItem(K.url, u);
  localStorage.setItem(K.token, String(token ?? "").trim());
}

export async function relay(path, params = {}, { timeout = 30000 } = {}) {
  const { url, token } = relaySettings();
  if (!url) throw new Error("설정에서 중계 서버 주소를 먼저 넣으세요");
  const u = new URL(url + path);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") u.searchParams.set(k, v);
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  const headers = token ? { "X-App-Token": token } : {};
  try {
    const r = await fetch(u, { headers, signal: ac.signal, cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error ?? `중계 서버 오류 ${r.status}`);
    return d;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("응답이 늦습니다(시간 초과). 잠시 뒤 다시 하세요");
    if (e instanceof TypeError) throw new Error("중계 서버에 연결하지 못했습니다(인터넷 연결·주소 확인)");
    throw e;
  } finally { clearTimeout(t); }
}
