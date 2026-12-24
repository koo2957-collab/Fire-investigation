// 기준표 읽기. 작은 표는 시작할 때, 큰 표(시가조사표)는 고를 때 읽는다.
const cache = {};
export function table(name) {
  if (!cache[name]) {
    cache[name] = fetch(`data/${name}.json`).then((r) => {
      if (!r.ok) throw new Error(`기준표를 읽지 못했습니다: ${name}`);
      return r.json();
    });
  }
  return cache[name];
}

export async function loadCore() {
  const names = ["rules", "lossRate", "householdGoods", "facilityRatio", "businessFacility", "furnitureUnitCost", "structure", "usefulLifeBusiness", "meta"];
  const vals = await Promise.all(names.map(table));
  return Object.fromEntries(names.map((n, i) => [n, vals[i]]));
}

// 별표5를 고르기 쉬운 목록으로 편다: { group, label, unit, choices:[{label,value}], caution }
export function flattenFacility(d) {
  const out = [];
  const lmh = (v) => (v ? [{ label: "하", value: v[0] }, { label: "중", value: v[1] }, { label: "상", value: v[2] }] : null);
  const add = (group, label, unit, choices, caution) => choices && out.push({ group, label, unit, choices, caution });
  const e = d.electric;
  const colName = { pTypeFireDetection: "P형 화재탐지설비", broadcast: "방송설비", tvAntenna: "TV공시청설비", lightningRod: "피뢰침설비", data: "DATA설비", homeAutomation: "H/A설비" };
  for (const t of [e.fireDetectionBroadcastTV, e.lightningDataHA])
    for (const r of t.rows)
      for (const c of t.columns)
        add("전기설비", `${colName[c]} · ${r.use}`, "천원/㎡", lmh(r[c]), r.ambiguous ? "원문 칸이 불분명한 행" : null);
  for (const r of e.rTypeFireDetection.rows)
    if (r.simple2x != null)
      add("전기설비", `R형 화재탐지설비 · ${r.use}`, "천원/㎡", [
        { label: "간이형(P형×2)", value: r.simple2x }, { label: "일체복합형(×3)", value: r.integrated3x }, { label: "외국제품(×4)", value: r.foreign4x }]);
  for (const it of e.substationEtc.items) add("전기설비", `${it.group} · ${it.name}`, `천원/${it.per}`, lmh(it.values));
  for (const it of d.fireSuppression.items) add("소화설비", it.name, `천원/${it.per}`, lmh(it.values));
  for (const r of d.sanitary.rows) {
    add("위생·급배수", `${r.use} · 급탕 설치`, "천원/㎡", lmh(r.withHotWater));
    add("위생·급배수", `${r.use} · 급탕 미설치`, "천원/㎡", lmh(r.withoutHotWater));
  }
  const h = d.hvac;
  const hv = { fanCoil: "냉난방 팬코일", duct: "냉난방 닥트", ductAndFanCoil: "냉난방 닥트+팬코일", hotWaterOil: "난방 온수식(유류)", steamOil: "난방 증기식(유류)", EHP: "히트펌프 EHP(전기식)", GHP: "히트펌프 GHP(가스식)" };
  for (const t of [h.coolingHeating, h.heating, h.heatPump])
    for (const r of t.rows) for (const c of t.columns) add("냉·난방", `${hv[c]} · ${r.use}`, "천원/㎡", lmh(r[c]));
  add("냉·난방", "태양열(급탕) 및 전기난방설비", "천원/㎡", lmh(h.solarElectric.values));
  for (const r of d.transport.passengerElevator.rows) add("승강기", `승객용 ${r.speed} ${r.floors}층 ${r.capacity}`, "천원/대", lmh(r.values));
  for (const r of d.transport.other.rows) add("승강기", `${r.kind} ${r.floorsOrLength} ${r.capacity}`.replace(/\s+/g, " ").trim(), "천원/대", lmh(r.values));
  for (const r of d.other.parking.rows) add("기타 설비", `주차설비 ${r.kind} ${r.basis}`, "천원/대", lmh(r.values));
  for (const r of d.other.bowling.rows) add("기타 설비", `볼링장 시설물 ${r.name}`, "천원/레인", [{ label: "최저", value: r.range[0] }, { label: "최고", value: r.range[1] }]);
  for (const r of d.other.cleanRoom.rows) add("기타 설비", `Clean Room ${r.class}`, "단위 미표기", [{ label: "최저", value: r.range[0] }, { label: "최고", value: r.range[1] }], "원문에 단위 표기 없음 — 확인 후 사용");
  return out;
}

// 검색용: 공백·대소문자 무시
export const norm = (s) => String(s ?? "").toLowerCase().replace(/\s+/g, "");
