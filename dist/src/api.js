// 중계 서버 호출 — 공공 API 인증키는 중계 서버에만 있고, 앱은 중계 서버 주소와 접근코드만 안다.
// 접근코드는 이 파일에 적지 않는다(누구나 볼 수 있는 파일). 쓰는 사람이 설정 화면에서 넣고 그 기기에만 저장된다.
// 보내는 것: 주소 검색어, 지번 코드, 동·호, 계약월, 쇼핑 검색어(품명·모델명).
// 사건 자료(주소 외 피해 내용·금액·조사자)와 사진은 보내지 않는다. AI 서비스는 쓰지 않는다.
const K = { url: "fd.relayUrl", token: "fd.relayToken" };

export const DEFAULT_RELAY = "https://fire-damage-relay.koo2957.workers.dev"; // 접근코드 없이는 조회할 수 없다
// 따로 저장한 주소가 없으면 기본 중계 서버. ready: 접근코드(또는 다른 중계 서버)를 저장해 둔 기기인가
// 예전에 주소를 직접 넣어 둔 기기: 대문자가 섞여도 같은 서버면 기본 중계 서버로 본다
const notDefault = (u) => { try { return new URL(u).origin === DEFAULT_RELAY ? "" : u; } catch { return u; } };
export function relaySettings() {
  const saved = localStorage.getItem(K.url) || "", token = localStorage.getItem(K.token) || "", own = notDefault(saved);
  return { url: own || DEFAULT_RELAY, token, own, ready: !!(saved || token) };
}
function cleanSettings({ url, token }) {
  const u = String(url ?? "").trim().replace(/\/+$/, "").replace(/\/health$/, "");
  if (u && !(/^https:\/\/[^\s]+$/.test(u) || /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/\S*)?$/.test(u)))
    throw new Error("중계 서버 주소는 https:// 로 시작해야 합니다(PC 시험용 http://localhost 만 예외)");
  return { url: notDefault(u) || DEFAULT_RELAY, token: String(token ?? "").trim(), ready: true };
}
// 넣은 값으로 먼저 연결해 보고, 되면 그때 저장한다. 안 되면 까닭을 던지고 전에 저장한 설정은 그대로 둔다
export async function connectRelay(input) {
  const s = cleanSettings(input);
  if (s.url === DEFAULT_RELAY && !s.token) throw new Error("접근코드를 넣으세요");
  const d = await relay("/health", {}, { timeout: 15000, settings: s });
  if (!d.keys) throw new Error("중계 서버가 아닌 주소입니다. 중계 서버 주소를 다시 확인하세요");
  localStorage.setItem(K.url, s.url === DEFAULT_RELAY ? "" : s.url); // 기본 주소는 적어 두지 않는다(앱에서 바꾸면 따라가도록)
  localStorage.setItem(K.token, s.token);
  return d;
}

// ── 조회 실패 안내 ──
// 다시 하면 될 수 있는 실패인가(공공 서버의 일시 오류·지연). 접근코드·인증키·한도 문제는 다시 해도 같다
const NO_RETRY = /접근코드|인증키가 없습니다|인증키 미등록|인증키 기간 만료|접근 거부|한도 초과/;
export const isTransient = (e) => (e?.status ?? 0) >= 500 && !NO_RETRY.test(e.message);
// 실패 까닭마다 무엇을 하면 되는지 한 줄로
export function failAdvice(message) {
  const m = String(message ?? "");
  if (/접근코드/.test(m)) return { text: "설정에서 접근코드를 확인하세요.", settings: true };
  if (/한도 초과/.test(m)) return { text: "오늘 조회할 수 있는 횟수를 다 썼습니다. 내일 다시 조회하거나 직접 입력하세요." };
  if (NO_RETRY.test(m)) return { text: "조회 서버 설정 문제입니다. 관리자에게 알리고, 급하면 직접 입력하세요." };
  if (/인터넷에 연결되어/.test(m)) return { text: "인터넷 연결을 확인하고 다시 조회하세요." };
  return { text: "공공 서버가 잠시 응답하지 않은 것일 수 있습니다. 다시 조회해 보세요. 급하면 직접 입력해도 됩니다." };
}

// ── 연결 실패 원인 나누기 ──
// 접근코드에 한글·전각 글자·중간 빈칸이 있으면 브라우저가 요청을 보내지도 못한다
export const badToken = (token) => /[^\x21-\x7e]/.test(token ?? "");
// reachable: 그 주소의 서버가 응답은 하는가(내용은 읽을 수 없음)
export function failReason({ online, reachable, app, own }) {
  if (!online) return "인터넷에 연결되어 있지 않습니다. 와이파이나 데이터를 켜고 다시 하세요";
  if (!reachable) return `조회 서버를 찾지 못했습니다. ${own ? "설정의 중계 서버 주소에 오타가 없는지 보세요. 주소가 맞으면 " : ""}지금 쓰는 인터넷(업무망 등)이나 보안 프로그램이 막은 것일 수 있으니 휴대폰 핫스팟으로 해 보세요`;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(app)) return `개발용 주소(${app})로 연 앱이라 조회 서버가 받지 않습니다. 정식 앱 주소로 다시 여세요`;
  return `서버가 이 앱의 연결을 받지 않았습니다. ${own ? "① 중계 서버 주소에 오타가 없는지 ② " : ""}앱을 정식 주소로 열었는지 확인하세요(지금 연 주소: ${app})`;
}
async function canReach(url) {
  const ac = new AbortController();
  const t = setTimeout(() => ac.abort(), 8000);
  // 접근코드 없이 응답이 오는지만 본다
  try { await fetch(url + "/health", { mode: "no-cors", cache: "no-store", signal: ac.signal }); return true; } catch { return false; } finally { clearTimeout(t); }
}

export async function relay(path, params = {}, { timeout = 30000, settings = relaySettings() } = {}) {
  const { url, token } = settings;
  if (!settings.ready) throw new Error("설정의 '주소 연동'에 접근코드를 먼저 넣으세요");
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
    if (!r.ok) throw Object.assign(new Error(r.status === 401 && !token ? "접근코드가 비어 있습니다. 설정에 접근코드를 넣으세요" : d.error ?? `조회 서버 오류 ${r.status}${r.status === 404 && url !== DEFAULT_RELAY ? " — 중계 서버 주소를 확인하세요" : ""}`), { status: r.status });
    return d;
  } catch (e) {
    if (e.name === "AbortError") throw new Error("응답이 늦습니다(시간 초과). 잠시 뒤 다시 하세요");
    if (e instanceof TypeError) {
      const online = navigator.onLine !== false;
      throw new Error(failReason({ online, reachable: online && (await canReach(url)), app: location.origin, own: url !== DEFAULT_RELAY }));
    }
    throw e;
  } finally { clearTimeout(t); }
}
