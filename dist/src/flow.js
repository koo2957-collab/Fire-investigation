// 입력 흐름 — 빈 항목 정리, 이미 아는 질문 건너뛰기, 백업 알림 (화면과 분리한 순수 함수)
import { isAuto } from "./lookup.js";

// 새 항목은 처음 모습을 적어 두고(draft), 아무것도 입력하지 않은 채 나가면 지운다. 주소로 자동으로 채운 값은 입력으로 보지 않는다.
const SKIP = new Set(["id", "draft", "auto", "elapsedNote"]);
const signature = (it) => JSON.stringify(Object.entries(it).filter(([k, v]) => !SKIP.has(k) && v != null && v !== "" && !(Array.isArray(v) && !v.length) && !isAuto(it, k)).sort(([a], [b]) => (a < b ? -1 : 1)));
export const markDraft = (it) => { it.draft = signature(it); return it; };
export const isBlank = (it) => it.draft != null && it.draft === signature(it);
export function dropBlank(c) {
  const left = c.items.filter((it) => !isBlank(it));
  const gone = c.items.length - left.length;
  c.items = left;
  return gone;
}

// 주소·표에서 이미 채운 값이면 묻지 않는다(확인 화면에서 보고 고칠 수 있다).
// 두 번째 건물부터는 다른 건물일 수 있으므로 경과연수를 묻는다.
export function known(c, it, k) {
  if (k === "life") return it.life != null && it.pickedLife === it.life;
  if (!isAuto(it, k)) return false;
  return !(k === "elapsed" && it.category === "building" && c.items.find((x) => x.category === "building") !== it);
}

// 백업 알림: 마지막 백업 뒤에 바뀐 사건이 있고, 백업한 지 14일(한 번도 안 했으면 첫 사건부터 7일)이 지났을 때
const DAY = 86400000;
export function needBackup(cases, last, snooze, now = Date.now()) {
  if (!cases.length || (snooze && now < Date.parse(snooze))) return false;
  if (last) return now - Date.parse(last) > 14 * DAY && cases.some((c) => (c.updatedAt ?? "") > last);
  return cases.some((c) => c.createdAt && now - Date.parse(c.createdAt) > 7 * DAY);
}
