// 화재피해액 계산 엔진 — 근거: (2026) 화재조사실무Ⅲ 화재피해액 산정매뉴얼
// 화면과 분리된 순수 함수 모음. 금액 단위는 모두 천원, 비율 입력은 %(예: 손해율 40).
// 기준표(JSON)는 호출하는 쪽에서 읽어 넘긴다(브라우저: fetch, Node: fs).

// ── 반올림 ─────────────────────────────────────────────
// 부동소수 오차(예: 41035×0.1 = 4103.5000000000005)를 먼저 걷어내고 사사오입한다.
export function roundHalfUp(x, digits = 0) {
  const f = 10 ** digits;
  const y = Math.round(x * f * 1e6) / 1e6; // 소수 6자리 정리
  return (Math.sign(y) * Math.floor(Math.abs(y) + 0.5)) / f;
}

// ── 최종잔가율 ─────────────────────────────────────────
export const FINAL_RESIDUAL = {
  building: 0.2, facility: 0.2, structure: 0.2, householdGoods: 0.2,
  businessFacility: 0.1, machinery: 0.1, tools: 0.1, furniture: 0.1, otherTransport: 0.1, other: 0.1,
};
// '새것 값'의 매뉴얼 이름 — 수리비가 이 금액의 20% 미만이면 감가하지 않는다
const NEW_COST = { building: "재건축비", structure: "재건축비", facility: "재설비비", businessFacility: "재시설비" };
export const newCostName = (cat) => NEW_COST[cat] ?? "재구입비";

// 잔가율(%) = max(최종잔가율, 1-(1-최종잔가율)×경과/내용) → % 소수 둘째 자리까지 반올림(예: 91.47)
// 매뉴얼 예시는 이 반올림 값을 계산에 쓴다(점포 330㎡ → 99,128).
export function residualRate(finalRate, elapsed, life) {
  if (!(life > 0)) throw new Error("내용연수는 0보다 커야 합니다");
  if (!(elapsed >= 0)) throw new Error("경과연수는 0 이상이어야 합니다");
  const r = Math.max(finalRate, 1 - (1 - finalRate) * (elapsed / life));
  return roundHalfUp(r * 100, 2);
}

// 복합구조 잔가율(%) = Σ(잔가율×면적) ÷ 총면적 (표3-2: 76.89%)
// 다른 부분이 전체의 20% 이하이면 주된 건물(가장 넓은 부분) 잔가율을 쓴다.
export function compositeResidualRate(parts) {
  const total = parts.reduce((s, p) => s + p.area, 0);
  if (!(total > 0)) throw new Error("면적 합이 0입니다");
  const main = parts.reduce((a, b) => (b.area > a.area ? b : a));
  if ((total - main.area) / total <= 0.2) return { rate: main.rate, rule: "주된 건물 잔가율(다른 부분 20% 이하)" };
  const weighted = parts.reduce((s, p) => s + p.rate * p.area, 0);
  return { rate: roundHalfUp(weighted / total, 2), rule: "면적 가중평균" };
}

// ── 경과연수 ───────────────────────────────────────────
// 년 단위, 1년 미만 버림. months=true면 월 단위(1월 미만 버림)로 계산해 '년' 소수로 돌려준다.
export function elapsedYears(from, to, { months = false } = {}) {
  const a = new Date(from), b = new Date(to);
  if (isNaN(a) || isNaN(b)) throw new Error("날짜 형식 오류");
  if (b < a) throw new Error("사고일이 기준일보다 앞섭니다");
  let m = (b.getFullYear() - a.getFullYear()) * 12 + (b.getMonth() - a.getMonth());
  if (b.getDate() < a.getDate()) m -= 1;
  return months ? m / 12 : Math.floor(m / 12);
}

// 개·보수: 비율 <50% 최초 기준, 50~80% 평균, ≥80% 개·보수 기준
export function renovationElapsed(originalElapsed, renovationElapsed, ratio) {
  if (ratio < 0.5) return { elapsed: originalElapsed, rule: "개·보수 50% 미만: 최초 기준" };
  if (ratio < 0.8) return { elapsed: (originalElapsed + renovationElapsed) / 2, rule: "개·보수 50~80%: 평균" };
  return { elapsed: renovationElapsed, rule: "개·보수 80% 이상: 개·보수 기준" };
}

// 중고품 재구입비 (기계·집기)
export function usedGoodsReplacementCost({ newPrice, usedPrice, depreciatedNewPrice, unknownYear = false, unknownYearRatio }) {
  if (unknownYear) {
    if (!(unknownYearRatio >= 0.3 && unknownYearRatio <= 0.5)) throw new Error("제작연도 불명: 신품가의 30~50% 비율을 정하세요");
    return { price: newPrice * unknownYearRatio, rule: `제작연도 불명: 신품가 × ${unknownYearRatio * 100}%`, depreciate: false };
  }
  if (usedPrice > newPrice) return { price: newPrice, rule: "중고가 > 신품가: 신품가 적용", depreciate: true };
  if (depreciatedNewPrice != null && usedPrice < depreciatedNewPrice) return { price: usedPrice, rule: "중고가 < 감가한 신품가: 중고가 적용", depreciate: false };
  return { price: newPrice, rule: "신품가 기준 감가", depreciate: true };
}

// ── 기준표 조회 도우미 ────────────────────────────────
export function householdSimpleBasis(t, { houseType, state, areaM2, persons, priceManwon }) {
  const type = t.houseType.find((h) => h.id === houseType || h.name === houseType);
  if (!type) throw new Error(`주택종류 없음: ${houseType}`);
  if (!["상", "중", "하"].includes(state)) throw new Error("상태는 상·중·하");
  const inRange = (v, lo, hi) => v >= lo && (hi == null || v < hi);
  const area = t.area.find((a) => inRange(areaM2, a.minM2, a.maxM2));
  const pers = t.persons.find((p) => persons >= p.min && (p.max == null || persons <= p.max));
  const price = t.price.find((p) => inRange(priceManwon, p.minManwon, p.maxManwon));
  if (!area || !pers || !price) throw new Error("가재도구 기준표 구간을 찾지 못했습니다");
  return {
    houseType: { label: `${type.name} ${state}`, value: type[state], weight: t.weights.houseType },
    area: { label: area.label + (area.value == null ? ` ${state}` : ""), value: area.value ?? area[state], weight: t.weights.area },
    persons: { label: pers.label, value: pers.value, weight: t.weights.persons },
    price: { label: price.label, value: price.value, weight: t.weights.price },
  };
}

// 손해율 옵션 검사: 선택한 설명의 허용 범위 안인지
export function checkLossRate(lossTables, table, optionId, value) {
  const o = lossTables[table]?.options.find((x) => x.id === optionId);
  if (!o) return { ok: false, message: `손해율 항목 없음: ${table}/${optionId}` };
  if (value < o.min || value > o.max) return { ok: false, message: `손해율 ${value}%는 허용 범위 ${o.min}~${o.max}% 밖` };
  return { ok: true, adjusted: value !== o.value, option: o };
}

// ── 항목 계산 ─────────────────────────────────────────
const pct = (v) => v / 100;
const fmt = (n) => n.toLocaleString("ko-KR", { maximumFractionDigits: 4 });

// 빠진 값, 음수, 0으로 나누기, 100%를 넘는 손해율을 막는다
const POSITIVE = new Set(["totalUnits", "turnover", "life", "replacementCost", "areaM2", "persons", "priceManwon"]);
function need(item, ...keys) {
  for (const k of keys) {
    const v = item[k];
    if (v == null || Number.isNaN(v)) throw new Error(`'${k}' 값이 필요합니다`);
    if (v < 0) throw new Error(`'${k}' 값은 0보다 작을 수 없습니다`);
    if (k === "lossRate" && v > 100) throw new Error(`'${k}' 값은 100%를 넘을 수 없습니다`);
    if (POSITIVE.has(k) && !(v > 0)) throw new Error(`'${k}' 값은 0보다 커야 합니다`);
  }
}
// 피해비율 = 피해단위 ÷ 전체단위
function share(item) {
  need(item, "damagedUnits", "totalUnits");
  if (item.damagedUnits > item.totalUnits) throw new Error("'damagedUnits' 값이 전체단위보다 큽니다");
  return item.damagedUnits / item.totalUnits;
}

function resid(item, cat) {
  if (item.residualRateOverride != null) {
    if (!item.overrideReason) throw new Error("잔가율을 직접 정하면 사유(overrideReason)가 필요합니다");
    return { rate: item.residualRateOverride, note: `잔가율 수정: ${item.overrideReason}` };
  }
  need(item, "elapsed", "life");
  return { rate: residualRate(FINAL_RESIDUAL[cat], item.elapsed, item.life), note: null };
}

function repair(item, cat, rules, depreciate = true) {
  const quotes = Array.isArray(item.quotes) ? item.quotes : [item.repairCost]; // repairCost: 견적 하나만 받던 옛 자료
  for (const q of quotes.length ? quotes : [null]) need({ ...item, quotes: q }, "quotes"); // 견적마다 검사(평균이 0 이상이어도 음수는 안 됨)
  const cost = quotes.reduce((s, q) => s + q, 0) / quotes.length;
  const warnings = Array.isArray(item.quotes) && quotes.length < (rules?.repairCost?.minQuotes ?? 2) ? ["견적은 2곳 이상 받아 평균합니다"] : [];
  if (!depreciate) return { raw: cost, formula: `수리비 ${fmt(cost)} (감가 없음)`, warnings };
  const limit = rules?.repairCost?.noDepreciationBelowRatio ?? 0.2, name = newCostName(cat);
  if (item.replacementCost != null) need(item, "replacementCost");
  if (item.sideCost != null) need(item, "sideCost");
  if (item.sideCost > cost) throw new Error("'sideCost' 값이 수리비 견적보다 큽니다");
  // 20% 판단에서는 해체·재조립·검사·운반비를 뺀다(제3장 기계장치 수리비)
  if (item.replacementCost != null && cost - (item.sideCost ?? 0) < item.replacementCost * limit)
    return { raw: cost, formula: `수리비 ${fmt(cost)} (${item.sideCost ? `해체·운반비 등 ${fmt(item.sideCost)} 제외 시 ` : ""}${name}의 20% 미만 → 감가 없음)`, warnings };
  if (item.replacementCost == null) warnings.push(`${name}를 넣으면 '수리비 20% 미만 감가 없음'을 판단합니다`);
  const r = resid(item, cat);
  return { raw: cost * pct(r.rate), residualRate: r.rate, formula: `수리비 ${fmt(cost)} × 잔가율 ${r.rate}%`, warnings };
}

function salvage(item, out) {
  if (!item.salvage) return out;
  need(item, "salvage");
  const over = item.salvage > out.raw;
  return { ...out, raw: over ? 0 : out.raw - item.salvage, formula: `${out.formula} − 환입금액 ${fmt(item.salvage)}`,
    warnings: over ? [...out.warnings, "환입금액이 피해액보다 커서 0으로 계산했습니다. 금액을 확인하세요"] : out.warnings };
}

// 항목 하나를 계산한다. 반환: { amount(천원, 반올림), raw, residualRate, formula, warnings }
export function calcItem(item, ctx = {}) {
  const { rules, householdGoods } = ctx;
  const cat = item.category, m = item.method;
  const loss = item.lossRate;
  const qty = item.qty ?? 1;
  if (item.qty != null) need(item, "qty");
  if (loss != null) need(item, "lossRate");
  let out;

  const depreciated = (base, baseText) => {
    need(item, "lossRate");
    const r = resid(item, cat);
    return {
      raw: base * pct(r.rate) * pct(loss), residualRate: r.rate,
      formula: `${baseText} × 잔가율 ${r.rate}% × 손해율 ${loss}%`, warnings: r.note ? [r.note] : [],
    };
  };
  const lumpSum = (base, baseText) => {
    need(item, "lossRate");
    const lr = (rules?.lumpSumResidualRate?.[cat] ?? 0.5) * 100;
    return { raw: base * pct(lr) * pct(loss), residualRate: lr, formula: `${baseText} × 일괄 잔가율 ${lr}% × 손해율 ${loss}%`, warnings: [] };
  };
  const noDep = (base, baseText) => {
    const l = loss ?? 100;
    return { raw: base * pct(l), formula: `${baseText} × 손해율 ${l}%`, warnings: [] };
  };
  // 예술품·귀중품·동식물은 매뉴얼에 손해율이 없다. 따로 낮춰 잡았을 때만 산식에 적는다
  const asIs = (base, baseText) => ((loss ?? 100) === 100 ? { raw: base, formula: baseText, warnings: [] } : noDep(base, baseText));

  switch (`${cat}:${m}`) {
    // 건물
    case "building:standard":
      need(item, "unitPrice", "area");
      out = depreciated(item.unitPrice * item.area, `신축단가 ${fmt(item.unitPrice)} × 소실면적 ${fmt(item.area)}㎡`); break;
    case "building:cultural":
      need(item, "appraisal");
      out = { raw: item.appraisal, formula: `문화재 감정가 ${fmt(item.appraisal)} (감가 없음)`, warnings: [] }; break;
    case "building:demolition": {
      need(item, "unitPrice", "area", "remainingLife", "life");
      if (item.remainingLife > item.life) throw new Error("'remainingLife' 값이 내용연수보다 깁니다");
      const rate = roundHalfUp((0.2 + 0.8 * (item.remainingLife / item.life)) * 100, 2);
      const l = loss ?? 100;
      out = { raw: item.unitPrice * item.area * pct(rate) * pct(l), residualRate: rate, warnings: [],
        formula: `재건축비 ${fmt(item.unitPrice)} × ${fmt(item.area)}㎡ × [0.2+0.8×잔여 ${item.remainingLife}/${item.life}] ${rate}% × 손해율 ${l}%` };
      break;
    }
    // 부대설비
    case "facility:simple":
      need(item, "unitPrice", "area", "ratio");
      out = depreciated(item.unitPrice * item.area * item.ratio, `신축단가 ${fmt(item.unitPrice)} × ${fmt(item.area)}㎡ × 재설비비율 ${item.ratio * 100}%`); break;
    case "facility:actual":
      need(item, "unitPrice", "units");
      out = depreciated(item.unitPrice * item.units, `단위당 단가 ${fmt(item.unitPrice)} × 피해단위 ${fmt(item.units)}`); break;
    // 구축물
    case "structure:simple":
      need(item, "unitPrice", "units");
      out = depreciated(item.unitPrice * item.units, `단위당 단가 ${fmt(item.unitPrice)} × 소실단위 ${fmt(item.units)}`); break;
    case "structure:book":
      need(item, "bookValue", "lossRate"); share(item);
      out = noDep(item.bookValue * item.damagedUnits / item.totalUnits, `장부가액 ${fmt(item.bookValue)} × (${fmt(item.damagedUnits)}/${fmt(item.totalUnits)})`); break;
    case "structure:originalCost":
      need(item, "originalCost", "priceIndexPct"); share(item);
      out = depreciated(item.originalCost * pct(item.priceIndexPct) * item.damagedUnits / item.totalUnits,
        `원시건축비 ${fmt(item.originalCost)} × 물가상승률 ${item.priceIndexPct}% × (${fmt(item.damagedUnits)}/${fmt(item.totalUnits)})`); break;
    // 영업시설
    case "businessFacility:simple":
      need(item, "unitPrice", "area");
      out = depreciated(item.unitPrice * item.area, `㎡당 단가 ${fmt(item.unitPrice)} × 소실면적 ${fmt(item.area)}㎡`); break;
    // 기계·운반구·공구·집기·가재 (개별 재구입비)
    case "machinery:replacement": case "otherTransport:replacement":
    case "tools:individual": case "furniture:individual": case "householdGoods:individual": case "other:replacement":
      need(item, "price");
      out = depreciated(item.price * qty, `재구입비 ${fmt(item.price)} × ${fmt(qty)}개`); break;
    case "machinery:appraisal": case "otherTransport:appraisal":
      need(item, "value", "lossRate"); out = noDep(item.value, `감정평가액 ${fmt(item.value)}`); break;
    case "machinery:book": case "otherTransport:book": case "tools:book": case "furniture:book":
      need(item, "value", "lossRate"); out = noDep(item.value, `장부가액 ${fmt(item.value)}`); break;
    case "tools:lumpSum": case "householdGoods:lumpSum":
      need(item, "price"); out = lumpSum(item.price, `재구입비 합계 ${fmt(item.price)}`); break;
    case "furniture:simple":
      need(item, "unitPrice", "area"); out = lumpSum(item.unitPrice * item.area, `㎡당 단가 ${fmt(item.unitPrice)} × 수용면적 ${fmt(item.area)}㎡`); break;
    case "householdGoods:simple": {
      need(item, "houseType", "state", "areaM2", "persons", "priceManwon", "lossRate");
      if (!householdGoods) throw new Error("가재도구 간이평가에는 householdGoods 기준표가 필요합니다");
      const b = householdSimpleBasis(householdGoods, item);
      const parts = Object.values(b);
      const sum = parts.reduce((s, p) => s + p.value * p.weight, 0);
      out = { raw: sum * pct(loss), basis: b, warnings: [],
        formula: `[${parts.map((p) => `${fmt(p.value)}×${p.weight * 100}%`).join(" + ")}] × 손해율 ${loss}% (잔가율 없음)` };
      break;
    }
    // 차량
    case "vehicle:market":
      need(item, "price"); out = noDep(item.price * qty, `시중매매가('중') ${fmt(item.price)} × ${fmt(qty)}대`); break;
    case "vehicle:repair": out = repair(item, cat, rules, false); break;
    // 재고 — 남은 물건을 팔거나 돌려받은 돈(환입금액)은 피해액에서 뺀다(제3장·제4장)
    case "inventory:book":
      need(item, "value", "lossRate"); out = salvage(item, noDep(item.value, `장부가액 ${fmt(item.value)}`)); break;
    case "inventory:estimate":
      need(item, "annualSales", "turnover", "lossRate");
      out = salvage(item, noDep(item.annualSales / item.turnover, `연간매출액 ${fmt(item.annualSales)} ÷ 재고자산회전율 ${item.turnover}`)); break;
    // 예술품·귀중품
    case "artwork:appraisal": case "valuables:appraisal":
      need(item, "value"); out = asIs(item.value * qty, `감정가 ${fmt(item.value)} × ${fmt(qty)}개 (감가 없음)`); break;
    case "artwork:restoration": case "valuables:restoration":
      need(item, "cost"); out = { raw: item.cost, formula: `원상복구비 ${fmt(item.cost)}`, warnings: [] }; break;
    // 동식물
    case "animalPlant:market":
      need(item, "price"); out = asIs(item.price * qty, `시중매매가 ${fmt(item.price)} × ${fmt(qty)}`); break;
    case "animalPlant:treatment":
      need(item, "cost"); out = { raw: item.cost, formula: `치료비 ${fmt(item.cost)}`, warnings: [] }; break;
    // 임야
    case "forest:difference":
      need(item, "before", "residual");
      if (item.residual > item.before) throw new Error("'residual' 값이 소실 전 입목가보다 큽니다");
      out = { raw: item.before - item.residual, formula: `소실 전 입목가 ${fmt(item.before)} − 잔존가 ${fmt(item.residual)}`, warnings: [] }; break;
    // 기타
    case "other:current":
      need(item, "value"); out = noDep(item.value * qty, `피해 당시 현재가 ${fmt(item.value)} × ${fmt(qty)}`); break;
    default:
      if (m === "repair" && FINAL_RESIDUAL[cat] != null) { out = repair(item, cat, rules, true); break; }
      throw new Error(`지원하지 않는 산정방식: ${cat}/${m}`);
  }
  if (item.elapsed > 100 && out.residualRate != null && item.residualRateOverride == null) out.warnings.push(`경과연수 ${item.elapsed}년이 맞는지 확인하세요(만든 해가 아니라 지난 햇수를 넣습니다)`);
  const amount = roundHalfUp(out.raw);
  return { ...out, category: cat, method: m, label: item.label ?? "", amount, formula: `${out.formula} = ${fmt(amount)}천원` };
}

// ── 사건 총괄 ─────────────────────────────────────────
// 잔존물제거비 = round(산입대상 합 × 10%), 부동산·동산은 각각 ×1.1 후 반올림(제4장).
// 잔존물 제외 대상(예술품·귀중품 등)은 1.1을 곱하지 않고 그대로 더한다.
export function calcCase(items, ctx = {}) {
  const { rules } = ctx;
  const realEstateCats = new Set(rules?.summary?.realEstate ?? ["building", "facility", "structure", "businessFacility"]);
  const excluded = new Set(rules?.debrisRemoval?.excludedCategories ?? ["artwork", "valuables"]);
  const rate = rules?.debrisRemoval?.rate ?? 0.1;
  const results = items.map((it) => calcItem(it, ctx));
  const sum = (f) => results.filter(f).reduce((s, r) => s + r.amount, 0);

  const subtotal = sum(() => true);
  const debrisBase = sum((r) => !excluded.has(r.category));
  const debris = roundHalfUp(debrisBase * rate);
  const reSub = sum((r) => realEstateCats.has(r.category));
  const mvIncluded = sum((r) => !realEstateCats.has(r.category) && !excluded.has(r.category));
  const mvExcluded = sum((r) => !realEstateCats.has(r.category) && excluded.has(r.category));
  const realEstate = roundHalfUp(reSub * (1 + rate));
  const movable = roundHalfUp(mvIncluded * (1 + rate) + mvExcluded);
  const byCategory = {};
  for (const r of results) byCategory[r.category] = (byCategory[r.category] ?? 0) + r.amount;
  return {
    items: results, byCategory,
    subtotal, debrisBase, debris,
    realEstateSubtotal: reSub, movableSubtotal: mvIncluded + mvExcluded,
    realEstate, movable, total: realEstate + movable,
    unit: "천원",
    warnings: results.flatMap((r) => r.warnings.map((w) => `${r.label || r.category}: ${w}`)),
  };
}
