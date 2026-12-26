// 입력 흐름 — 빈 항목 정리, 이미 아는 질문 건너뛰기, 백업 알림 (화면과 분리한 순수 함수)
import { isAuto } from "./lookup.js";
import { residualRate, FINAL_RESIDUAL, usedGoodsReplacementCost, roundHalfUp } from "./engine.js";

// 새 항목은 처음 모습을 적어 두고(draft), 아무것도 입력하지 않은 채 나가면 지운다. 주소로 자동으로 채운 값은 입력으로 보지 않는다.
const SKIP = new Set(["id", "draft", "auto", "elapsedNote", "stash"]);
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

// 산정방식을 바꾸면 이름은 같아도 뜻이 달라지는 칸(건물 신축단가 ↔ 설비 단가, 1개 값 ↔ 합계)이 있다.
// 그런 칸은 방식별로 따로 보관해 새 방식에 잘못 섞이지 않게 하고, 되돌아오면 돌려준다.
// 단가·재구입비의 근거(표 이름·조회일)도 그 금액 칸을 함께 쓰는 방식끼리만 나눠 쓴다.
const SOURCE = ["source", "priceSourceType", "priceDate"];
const priceSlot = (m) => { const f = m.fields.find((x) => x.k !== "life" && (x.picker || x.k === "price" || x.k === "replacementCost")); return f ? `${f.k}:${f.label}` : "none"; };
export function changeMethod(it, id, methods) {
  if (it.method === id) return it;
  if (it.residualRateOverride != null && !(it.category === "building" && id === "repair")) Object.assign(it, releaseRate(it));
  const swap = (keys, from, to) => {
    const mine = {};
    for (const k of keys) { if (it[k] != null) mine[k] = it[k]; delete it[k]; }
    it.stash = { ...it.stash, [from]: mine };
    Object.assign(it, it.stash[to]);
  };
  const [a, b] = [it.method, id].map((x) => priceSlot(methods.find((m) => m.id === x)));
  if (a !== b) {
    const was = lifeFrom(it);
    if (was && !it.lifeSource) it.lifeSource = was; // 단가와 함께 온 내용연수는 그대로 쓰므로 근거도 남긴다
    swap(SOURCE, a, b);
    if (it.lifeSource && it.lifeSource === lifeFrom(it)) delete it.lifeSource; // 되돌아와 단가 근거에 다시 들어 있다
  }
  const labels = {};
  for (const m of methods) for (const f of m.fields) (labels[f.k] ??= new Set()).add(f.label);
  const keys = Object.keys(labels).filter((k) => labels[k].size > 1);
  if (keys.length) swap([...keys, "kind"], it.method, id);
  it.method = id;
  return it;
}
// 단가 근거에 함께 적힌 내용연수의 근거. 지금 내용연수와 다르면 undefined
const lifeFrom = (it) => (it.life != null && it.source?.includes(`내용연수 ${it.life}년`) ? lifeOnly(it, { source: it.source.replace(EDITED, "") }).lifeSource : undefined);

// 표에서 내용연수만 고를 때: 이미 넣은 단가·가격은 건드리지 않는다. 같은 표에서 정하는 가격 칸이 비어 있을 때만 함께 채운다.
export function lifeOnly(it, p, main) {
  if (main && it[main] == null) return p;
  return { life: p.life, lifeSource: p.lifeSource ?? p.source?.replace(/ [\d,.]+천원[^,]*/, "").replace(/ 단가$/, "") };
}

// 표에서 고른 값을 손으로 고치면 근거에 남긴다 — 조사서의 '근거'가 실제 넣은 값과 어긋나지 않게. 표 값으로 되돌리면 표시도 지운다
const EDITED = / → 조사자가 고친 값\(표 값 ([\d.]+)\)$/;
export function editValue(it, k, v) {
  const sk = k === "life" ? "lifeSource" : "source";
  if (k === "life" && !it.lifeSource && lifeFrom(it)) it.lifeSource = lifeFrom(it);
  const s = it[sk];
  if (s && it[k] !== v) {
    const m = s.match(EDITED), orig = m ? Number(m[1]) : it[k], base = s.replace(EDITED, "");
    it[sk] = orig == null || v === orig ? base : `${base} → 조사자가 고친 값(표 값 ${orig})`;
  }
  it[k] = v;
}

// ── 잔가율을 따로 정하는 특별한 경우 (제2장 제6절, 제3장 기계·공구·집기, 별표2 적용요령) ──
const won = (n) => n.toLocaleString("ko-KR");
const basePrice = (it) => (it.used && it.price === it.used.price ? it.used.newPrice : it.price); // 신품 재구입비
// 풀기: 중고 시세로 바꿔 둔 재구입비는 신품가로 되돌린다(그 뒤에 가격을 고쳤으면 그대로 둔다)
export const releaseRate = (it) => ({ residualRateOverride: undefined, overrideReason: undefined, compositeParts: undefined, used: undefined, price: basePrice(it) });
// 신품 기준으로 계산한 지금 잔가율(%) — 경과연수·내용연수를 아직 안 넣었으면 null
export const normalRate = (it) => (it.elapsed >= 0 && it.life > 0 ? residualRate(FINAL_RESIDUAL[it.category], it.elapsed, it.life) : null);
export function unknownYear(it, ratePct) {
  usedGoodsReplacementCost({ newPrice: 1, unknownYear: true, unknownYearRatio: ratePct / 100 }); // 30~50% 범위 검사
  return { ...releaseRate(it), residualRateOverride: ratePct, overrideReason: `중고로 구입, 제작연도를 알 수 없어 상태에 따라 신품가의 ${ratePct}%로 함` };
}
// 중고 시세를 알 때: { text 설명, patch 넣을 값 }
export function usedPrice(it, price) {
  const newPrice = basePrice(it), rate = normalRate(it);
  if (!(newPrice > 0) || rate == null) throw new Error("재구입비(신품)·경과연수·내용연수를 먼저 넣으세요");
  if (!(price > 0)) throw new Error("중고 시세를 넣으세요");
  const dep = (newPrice * rate) / 100;
  const r = usedGoodsReplacementCost({ newPrice, usedPrice: price, depreciatedNewPrice: dep });
  if (r.depreciate) return { text: price > newPrice ? "중고 시세가 신품가보다 높아 신품가로 계산합니다(그대로 두면 됩니다)." : `신품가를 감가한 ${won(roundHalfUp(dep))}천원보다 중고 시세가 낮지 않아 신품가로 계산합니다(그대로 두면 됩니다).`, patch: releaseRate(it) };
  const why = `중고 시세 ${won(price)}천원이 신품가 ${won(newPrice)}천원을 감가한 ${won(roundHalfUp(dep))}천원보다 낮아 중고 시세를 재구입비로 함(감가 없음)`;
  return { text: why, patch: { price, used: { price, newPrice }, residualRateOverride: 100, overrideReason: why, compositeParts: undefined } };
}
export function goodCondition(it, ratePct, why) {
  if (!(ratePct > 30 && ratePct <= 50)) throw new Error("30% 초과 50% 이하로 넣으세요");
  const now = normalRate(it);
  if (now != null && now >= ratePct) throw new Error(`지금 계산한 잔가율 ${now}%가 더 높아서 조정할 필요가 없습니다`);
  return { ...releaseRate(it), residualRateOverride: ratePct, overrideReason: `${why} 기계로 실태에 따라 잔가율을 ${ratePct}%로 조정(30% 초과 50% 이하)` };
}
export const specialOrder = (it) => ({ ...releaseRate(it), residualRateOverride: 10, overrideReason: "주형·금형·지형·목형·필름 등 특주품은 잔가율 10%로 봄" });

// 백업 알림: 마지막 백업 뒤에 바뀐 사건이 있고, 백업한 지 14일(한 번도 안 했으면 첫 사건부터 7일)이 지났을 때
const DAY = 86400000;
export function needBackup(cases, last, snooze, now = Date.now()) {
  if (!cases.length || (snooze && now < Date.parse(snooze))) return false;
  if (last) return now - Date.parse(last) > 14 * DAY && cases.some((c) => (c.updatedAt ?? "") > last);
  return cases.some((c) => c.createdAt && now - Date.parse(c.createdAt) > 7 * DAY);
}

// 새 화면으로 갈 때 방문 기록을 어떻게 할지. trail=첫 화면부터 지금까지의 길, 새 화면은 이미 한 칸 쌓인 상태다.
// back=되돌아갈 칸 수(0이면 그대로 둠), next=이동한 뒤의 길
export const HOME = "#/";
const isItemHash = (s) => /^#\/case\/[^/]+\/item\//.test(s);
export function planMove(trail, hash) {
  const i = trail.indexOf(hash);
  if (i >= 0) return { back: trail.length - i, next: trail.slice(0, i + 1) };
  // 항목 입력을 마치고 목록·결과로 가면 질문 화면들은 길에서 뺀다
  let j = trail.length;
  if (/^#\/case\/[^/]+\/s\//.test(hash)) while (j > 0 && isItemHash(trail[j - 1])) j--;
  return { back: trail.length - j, next: [...trail.slice(0, j), hash] };
}
