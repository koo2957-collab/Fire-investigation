// 중계 서버 호출 — 공공 API 인증키는 중계 서버에만 있고, 앱은 중계 서버 주소와 접근코드만 안다.
// 보내는 것: 주소 검색어, 지번 코드, 동·호, 계약월, 쇼핑 검색어(품명·모델명).
// 사건 자료(주소 외 피해 내용·금액·조사자)와 사진은 보내지 않는다. AI 서비스는 쓰지 않는다.
const K = { url: "fd.relayUrl", token: "fd.relayToken" };

export const relaySettings = () => ({ url: localStorage.getItem(K.url) ?? "", token: localStorage.getItem(K.token) ?? "" });
function cleanSettings({ url, token }) {
  const u = String(url ?? "").trim().replace(/\/+$/, "").replace(/\/health$/, "");
  if (u && !(/^https:\/\/[^\s]+$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/\S*)?$/.test(u)))
    throw new Error("중계 서버 주소는 https:// 로 시작해야 합니다(PC 시험용 http://localhost 만 예외)");
  return { url: u, token: String(token ?? "").trim() };
}
// 넣은 값으로 먼저 연결해 보고, 되면 그때 저장한다. 안 되면 까닭을 던지고 전에 저장한 설정은 그대로 둔다
export async function connectRelay(input) {
  const s = cleanSettings(input);
  if (!s.url) throw new Error("중계 서버 주소를 넣으세요");
  const d = await relay("/health", {}, { timeout: 15000, settings: s });
  if (!d.keys) throw new Error("중계 서버가 아닌 주소입니다. 중계 서버 주소를 다시 확인하세요");
  localStorage.setItem(K.url, s.url);
  localStorage.setItem(K.token, s.token);
  return d;
}

// ── 연결 실패 원인 나누기 ──
// 접근코드에 한글·전각 글자·중간 빈칸이 있으면 브라우저가 요청을 보내지도 못한다
export const badToken = (token) => /[^\x21-\x7e]/.test(token ?? "");
// reachable: 그 주소의 서버가 응답은 하는가(내용은 읽을 수 없음)
export function failReason({ online, reachable, app }) {
  if (!online) return "인터넷에 연결되어 있지 않습니다. 와이파이나 데이터를 켜고 다시 하세요";
  if (!reachable) return "중계 서버를 찾지 못했습니다. 설정의 중계 서버 주소에 오타가 없는지 보세요. 주소가 맞으면 지금 쓰는 인터넷(업무망 등)이나 보안 프로그램이 막은 것일 수 있으니 휴대폰 핫스팟으로 해 보세요";
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(app)) return `개발용 주소(${app})로 연 앱이라 중계 서버가 받지 않습니다. 정식 앱 주소로 다시 여세요`;
  return `서버가 이 앱의 연결을 받지 않았습니다. ① 중계 서버 주소에 오타가 없는지 ② 앱을 정식 주소로 열었는지 확인하세요(지금 연 주소: ${app})`;
}
async function canReach(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  // 접근코드 없이 응답이 오는지만 본다
  try { await fetch(url + "/health", { mode: "no-cors", cache: "no-store", signal: ac.signal }); return true; } catch { return false; } finally { clearTimeout(t); }
}

export async function relay(path, params = {}, { timeout = 30000, settings = relaySettings() } = {}) {
  const { url, token } = settings;
  if (!url) throw new Error("설정에서 중계 서버 주소를 먼저 넣으세요");
  if (new URL(url).origin === location.origin) throw new Error("중계 서버 칸에 앱 주소가 들어 있습니다. 중계 서버 주소로 바꾸세요");
  if (badToken(token)) throw new Error("접근코드에 한글이나 빈칸 같은 쓸 수 없는 글자가 있습니다. 영문 자판으로 다시 넣으세요");
  const u = new URL(url + path);
  for (const [k, v] of Object.entries(params)) if (v != null && v !== "") u.searchParams.set(k, v);
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), timeout);
  const headers = token ? { "X-App-Token": token } : {};
  try {
    const r = await fetch(u, { headers, signal: ac.signal, cache: "no-store" });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(r.status === 401 && !token ? "접근코드가 비어 있습니다. 설정에 접근코드를 넣으세요" : d.error ?? `중계 서버 오류 ${r.status}${r.status === 404 ? " — 중계 서버 주소를 확인하세요" : ""}`);
    return d;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("응답이 늦습니다(시간 초과). 잠시 뒤 다시 하세요");
    if (e instanceof TypeError) {
      const online = navigator.onLine !== false;
      throw new Error(failReason({ online, reachable: online && (await canReach(url)), app: location.origin }));
    }
    throw e;
  } finally { clearTimeout(t); }
}
