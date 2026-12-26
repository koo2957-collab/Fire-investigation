// 화재피해 조사서(재산) 만들기 — 근거: 2026 매뉴얼 부록 [별표 3], 제4장 제4절 서식 [1]~[10]
// 화면과 분리된 순수 함수. 계산이 끝난 항목(entries)과 사건 총괄(sum)을 받아 표·산출과정 데이터를 만든다.
// 금액 단위는 천원(제5장 예시와 같음). 표의 피해액은 엔진이 반올림한 값을 그대로 쓴다.
import { kstStamp } from "./photo.js";
import { FINAL_RESIDUAL, roundHalfUp, newCostName } from "./engine.js";
import { CAT, methodOf } from "./forms.js";
import { isTaxPrice, TAX_NOTE } from "./vehicle.js";
import { titleSummary, autoNotes } from "./lookup.js";

// 숫자 표기: 천 단위 쉼표, 소수는 둘째 자리까지
export const n = (v, digits) => {
  if (v == null || v === "" || Number.isNaN(Number(v))) return "";
  const x = digits != null ? roundHalfUp(Number(v), digits) : Number(v);
  return x.toLocaleString("ko-KR", { maximumFractionDigits: 2 });
};
const yr = (v) => Number(v).toLocaleString("ko-KR", { maximumFractionDigits: 4 }); // 월 단위 경과연수(예: 10.4167)
const nr = (v) => (v == null || Number.isNaN(v) ? "" : n(roundHalfUp(v))); // 정수로 반올림해 표기

// 서식의 '구분' — 주요 산정방식 이름(제4장 제4절 2. 작성)
const KIND = {
  "building:standard": "구체적", "building:demolition": "기타(철거예정)", "building:cultural": "기타(문화재)", "building:repair": "기타(수리비)",
  "facility:simple": "간이평가", "facility:actual": "구체적",
  "structure:simple": "간이평가", "structure:book": "회계장부", "structure:originalCost": "원시건축비",
  "businessFacility:simple": "간이평가",
  "machinery:replacement": "구체적", "machinery:appraisal": "감정평가서", "machinery:book": "회계장부",
  "tools:individual": "구체적", "tools:lumpSum": "기타(일괄)", "tools:book": "회계장부",
  "furniture:individual": "구체적", "furniture:simple": "간이평가", "furniture:book": "회계장부",
  "householdGoods:individual": "구체적", "householdGoods:lumpSum": "기타(일괄)", "householdGoods:simple": "간이평가",
  "vehicle:market": "구체적(시중거래)",
  "otherTransport:replacement": "구체적", "otherTransport:appraisal": "감정평가서", "otherTransport:book": "회계장부",
  "inventory:book": "회계장부", "inventory:estimate": "기타(추정)",
  "artwork:appraisal": "감정가", "artwork:restoration": "원상복구비",
  "valuables:appraisal": "감정가", "valuables:restoration": "원상복구비",
  "animalPlant:market": "시중매매가", "animalPlant:treatment": "치료비",
  "other:replacement": "구체적", "other:current": "기타(현재가)", "forest:difference": "기타(입목가 차액)",
};
export const kindOf = (it) => KIND[`${it.category}:${it.method}`] ?? (it.method === "repair" ? "수리비" : methodOf(it)?.name ?? it.method);

// 재설비비율 → 설비종류 이름(표3-6 간이평가)
export const RATIO_KIND = { 0.05: "전기설비와 위생설비", 0.1: "전기·위생·난방설비", 0.15: "전기·위생·난방·소화·승강기설비", 0.2: "전기·위생·냉난방·소화·승강기·수변전설비" };

const repairBase = (it) => {
  const q = Array.isArray(it.quotes) ? it.quotes.filter((x) => x != null) : [];
  return q.length ? q.reduce((s, x) => s + x, 0) / q.length : it.repairCost;
};
const lossShown = (it, r) => (/손해율/.test(r.formula) ? it.lossRate ?? 100 : null);
const nameOf = (it) => it.label || CAT[it.category].name;

// 재구입비 성격의 기준금액(표의 '재구입비'·'재설비비'·'가격' 칸)
function baseOf(it) {
  switch (`${it.category}:${it.method}`) {
    case "facility:simple": return it.unitPrice * it.area * it.ratio;
    case "facility:actual": case "structure:simple": return it.unitPrice * it.units;
    case "structure:book": return (it.bookValue * it.damagedUnits) / it.totalUnits;
    case "structure:originalCost": return (it.originalCost * it.priceIndexPct / 100 * it.damagedUnits) / it.totalUnits;
    case "businessFacility:simple": return it.unitPrice * it.area;
    case "furniture:simple": return it.unitPrice * it.area;
    case "inventory:estimate": return it.annualSales / it.turnover;
    case "artwork:restoration": case "valuables:restoration": case "animalPlant:treatment": return it.cost;
    case "forest:difference": return it.before;
    default:
      if (it.method === "repair" || `${it.category}:${it.method}` === "vehicle:repair") return repairBase(it);
      return it.price ?? it.value ?? null;
  }
}
const qtyOf = (it) => (it.qty != null && ["individual", "replacement", "market", "appraisal", "current"].includes(it.method) ? it.qty : null);

// ── 서식 [1]~[8] 정의 ────────────────────────────────
const goodsHead = ["구분", "품명", "규격·형식", "재구입비(천원)", "수량", "경과연수", "내용연수", "잔가율(%)", "손해율(%)", "피해액(천원)"];
function goodsRow(it, r, mixed) {
  let spec = it.spec ?? "";
  if (it.category === "furniture" && it.method === "simple") spec = `㎡당 ${n(it.unitPrice)}천원 × ${n(it.area)}㎡`;
  return [kindCell(it, mixed), nameOf(it), spec, n(roundHalfUp(baseOf(it) ?? 0, 2)), n(qtyOf(it)), n(it.elapsed), n(it.life), n(r.residualRate), n(lossShown(it, r)), n(r.amount)];
}
const kindCell = (it, mixed) => (mixed ? `${kindOf(it)} (${CAT[it.category].name})` : kindOf(it));

export const SECTIONS = [
  {
    no: 1, title: "건물 피해산정", formula: "신축단가×소실면적×[1-(0.8×경과연수/내용연수)]×손해율", cats: ["building"],
    tables: [{
      head: [["구분", "용도", "구조", "소실면적(㎡)", "단가(㎡당 천원)", "경과연수", "내용연수", "잔가율(%)", "손해율(%)", "피해액(천원)"]],
      row: (it, r) => [kindOf(it), it.use || it.label || "", it.struct ?? "", n(it.area), n(it.unitPrice), n(it.elapsed), n(it.life), n(r.residualRate), n(lossShown(it, r)), n(r.amount)],
    }],
  },
  {
    no: 2, title: "부대설비 및 구축물 피해산정", formula: "단위당 표준단가×피해단위×[1-(0.8×경과연수/내용연수)]×손해율, 또는 신축단가×소실면적×설비종류별 재설비 비율×[1-(0.8×경과연수/내용연수)]×손해율", cats: ["facility", "structure"],
    tables: [{
      head: [["구분", "설비종류", "소실면적 또는 소실단위", "단가(단위당 천원)", "재설비비(천원)", "경과연수", "내용연수", "잔가율(%)", "손해율(%)", "피해액(천원)"]],
      row: (it, r, mixed) => {
        const units = it.category === "facility" && it.method === "simple" ? n(it.area)
          : it.units != null ? n(it.units) : it.damagedUnits != null ? `${n(it.damagedUnits)}/${n(it.totalUnits)}` : "";
        const kind = it.kind || (it.method === "simple" && it.category === "facility" ? RATIO_KIND[it.ratio] : "") || it.label || CAT[it.category].name;
        return [kindCell(it, mixed), kind, units, n(it.unitPrice), nr(baseOf(it)), n(it.elapsed), n(it.life), n(r.residualRate), n(lossShown(it, r)), n(r.amount)];
      },
    }],
  },
  {
    no: 3, title: "영업시설 피해산정", formula: "㎡당 표준단가×소실면적×[1-(0.9×경과연수/내용연수)]×손해율", cats: ["businessFacility"],
    tables: [{
      head: [["구분", "업종", "소실면적(㎡)", "단가(㎡당 천원)", "재시설비(천원)", "경과연수", "내용연수", "잔가율(%)", "손해율(%)", "피해액(천원)"]],
      row: (it, r) => [kindOf(it), it.industry || it.label || "", n(it.area), n(it.unitPrice), nr(baseOf(it)), n(it.elapsed), n(it.life), n(r.residualRate), n(lossShown(it, r)), n(r.amount)],
    }],
  },
  {
    no: 4, title: "가재도구 피해산정", cats: ["householdGoods"],
    tables: [
      {
        subtitle: "실질적·구체적 피해산정", formula: "재구입비×[1-(0.8×경과연수/내용연수)]×손해율",
        filter: (it) => it.method !== "simple", head: [goodsHead], row: (it, r) => goodsRow(it, r, false),
      },
      {
        subtitle: "간이평가 피해산정",
        formula: "[(주택종류별·상태별 기준액×가중치)+(주택면적별 기준액×가중치)+(거주인원별 기준액×가중치)+(주택가격(㎡당)별 기준액×가중치)]×손해율",
        filter: (it) => it.method === "simple",
        head: [
          [{ t: "구분", rs: 2 }, { t: "주택종류", cs: 2 }, { t: "주택면적", cs: 2 }, { t: "거주인원", cs: 2 }, { t: "주택가격(㎡당)", cs: 2 }, { t: "손해율(%)", rs: 2 }, { t: "피해액(천원)", rs: 2 }],
          ["기준액(천원)", "가중치", "기준액(천원)", "가중치", "기준액(천원)", "가중치", "기준액(천원)", "가중치"],
        ],
        row: (it, r) => {
          const b = r.basis ?? {};
          const p = (x) => [n(x?.value), x ? `${n(x.weight * 100)}%` : ""];
          return [kindOf(it), ...p(b.houseType), ...p(b.area), ...p(b.persons), ...p(b.price), n(lossShown(it, r)), n(r.amount)];
        },
      },
    ],
  },
  {
    no: 5, title: "집기비품, 기계장치, 공구·기구 피해산정", formula: "재구입비×[1-(0.9×경과연수/내용연수)]×손해율, 또는 ㎡당 표준단가×소실면적×[1-(0.9×경과연수/내용연수)]×손해율",
    cats: ["furniture", "machinery", "tools"],
    tables: [{ head: [goodsHead], row: (it, r, mixed) => goodsRow(it, r, mixed) }],
  },
  {
    no: 6, title: "차량 및 운반구 피해산정", formula: "시중매매가격(중고 '중' 가격)×손해율, 수리 가능하면 수리비(감가 없음)", cats: ["vehicle", "otherTransport"],
    tables: [{
      head: [["구분", "품명", "형식", "가격(천원)", "수량", "생산연도", "손해율(%)", "피해액(천원)"]],
      row: (it, r, mixed) => [kindCell(it, mixed), nameOf(it), it.spec ?? "", n(roundHalfUp(baseOf(it) ?? 0, 2)), n(qtyOf(it)), it.year ?? "", n(lossShown(it, r)), n(r.amount)],
    }],
  },
  {
    no: 7, title: "재고자산/예술품 및 귀중품/동물 및 식물의 피해산정", formula: "재고자산의 피해액=회계장부상의 구입가액×손해율, 또는 연간매출액÷재고자산회전율×손해율",
    cats: ["inventory", "artwork", "valuables", "animalPlant"],
    tables: [{
      head: [["구분", "품명", "연간매출액(천원)", "재고자산회전율", "가격(천원)", "손해율(%)", "수량", "피해액(천원)"]],
      row: (it, r, mixed) => [kindCell(it, mixed), nameOf(it), n(it.annualSales), n(it.turnover), nr(baseOf(it)), n(lossShown(it, r)), n(qtyOf(it)), n(r.amount)],
    }],
  },
  {
    no: 8, title: "기타 피해산정", formula: "재구입비×[1-(0.9×경과연수/내용연수)]×손해율 (기타 물품별 피해산정 방식을 적용)", cats: ["other", "forest"],
    tables: [{
      head: [["구분", "품명", "규격·형식", "단가(단위당 천원)", "재구입비(천원)", "수량", "경과연수", "내용연수", "잔가율(%)", "손해율(%)", "피해액(천원)"]],
      row: (it, r, mixed) => {
        const unit = it.method === "replacement" ? it.price : it.category === "forest" ? it.before : it.value;
        const total = unit != null ? unit * (qtyOf(it) ?? 1) : null;
        return [kindCell(it, mixed), nameOf(it), it.spec ?? "", n(unit), n(total), n(qtyOf(it)), n(it.elapsed), n(it.life), n(r.residualRate), n(lossShown(it, r)), n(r.amount)];
      },
    }],
  },
];
export const sectionOf = (category) => SECTIONS.find((s) => s.cats.includes(category));

// ── 산출과정 서술 ─────────────────────────────────────
export function explain(it, r, D) {
  const lines = [];
  const key = `${it.category}:${it.method}`;
  const fr = FINAL_RESIDUAL[it.category];

  if (it.source) lines.push(`단가 근거: ${it.source}`);
  if (it.priceSourceType) lines.push(`${it.category === "vehicle" ? "시세 근거" : `${newCostName(it.category)} 근거 종류`}: ${it.priceSourceType}${it.priceDate ? ` (조회일 ${it.priceDate})` : ""}`);
  if (key === "vehicle:market" && isTaxPrice(it)) lines.push(`${TAX_NOTE}: ${it.vref.text}`);
  if (it.photoIds?.length) lines.push(`현장사진 ${it.photoIds.length}장(조사 기기 보관)`);
  if (it.lifeSource) lines.push(`내용연수 근거: ${it.lifeSource}`);
  if (key === "facility:simple")
    lines.push(`재설비비 = 신축단가 ${n(it.unitPrice)}천원 × 소실면적 ${n(it.area)}㎡ × 재설비비율 ${n(it.ratio * 100)}% = ${n(baseOf(it), 2)}천원`);
  if (key === "structure:originalCost")
    lines.push(`재건축비 = 원시건축비 ${n(it.originalCost)}천원 × 물가상승률 ${n(it.priceIndexPct)}% × 피해비율 ${n(it.damagedUnits)}/${n(it.totalUnits)} = ${n(baseOf(it), 2)}천원`);
  if (key === "inventory:estimate")
    lines.push(`재고자산 추정액 = 연간매출액 ${n(it.annualSales)}천원 ÷ 재고자산회전율 ${n(it.turnover)}회 = ${n(baseOf(it), 2)}천원`);
  const q = Array.isArray(it.quotes) ? it.quotes.filter((x) => x != null) : [];
  if (q.length) lines.push(`수리비 견적 ${q.length}건(${q.map((x) => n(x)).join(", ")}천원) 평균 ${n(repairBase(it), 2)}천원`);
  if (it.method === "repair" && it.replacementCost != null) lines.push(`감가 여부: ${newCostName(it.category)} ${n(it.replacementCost)}천원의 20%인 ${n(it.replacementCost * 0.2, 2)}천원과 비교`);
  if (it.method === "repair" && it.sideCost) lines.push(`견적 중 해체·재조립·검사·운반비 ${n(it.sideCost)}천원은 감가 여부(재구입비의 20%)를 따질 때 제외`);
  if (it.salvage && it.category === "inventory") lines.push(`남은 물건의 환입금액 ${n(it.salvage)}천원을 피해액에서 공제`);
  if (it.elapsedNote && it.elapsed != null) lines.push(`경과연수 ${yr(it.elapsed)}년: ${it.elapsedNote}`);
  for (const x of [...(it.refNotes ?? []), ...autoNotes(it)]) lines.push(`근거: ${x}`);

  // 잔가율
  if (it.residualRateOverride != null) {
    lines.push(`잔가율 ${n(it.residualRateOverride)}% 적용: ${it.overrideReason ?? ""}`);
    for (const p of it.compositeParts ?? [])
      lines.push(`  - ${p.name || "부분"} ${n(p.area)}㎡: 1-(0.8×${n(p.elapsed)}/${n(p.life)}) = ${n(p.rate)}%`);
  } else if (key === "building:demolition") {
    lines.push(`잔가율 = 0.2 + 0.8 × 잔여내용연수 ${n(it.remainingLife)}/내용연수 ${n(it.life)} = ${n(r.residualRate)}% (철거 예정 건물)`);
  } else if (/lumpSum/.test(it.method) || key === "furniture:simple") {
    lines.push(`잔가율: 일괄 ${n(r.residualRate)}% 적용(품목별 구입시기 확인 곤란)`);
  } else if (r.residualRate != null && fr != null && it.elapsed != null && it.life > 0) {
    const k = roundHalfUp(1 - fr, 1);
    const raw = 1 - (1 - fr) * (it.elapsed / it.life);
    lines.push(raw < fr
      ? `잔가율: 1-(${k}×${yr(it.elapsed)}/${n(it.life)}) = ${n(raw * 100, 2)}%가 최종잔가율 ${n(fr * 100)}%보다 낮아 ${n(fr * 100)}% 적용`
      : `잔가율 = 1-(${k}×${yr(it.elapsed)}/${n(it.life)}) = ${n(r.residualRate)}% (소수점 셋째 자리에서 반올림)`);
  } else if (r.residualRate == null && /수리비/.test(r.formula) && /감가 없음/.test(r.formula)) {
    // 엔진 산식에 이미 '감가 없음' 사유가 들어 있음
  }

  // 손해율
  const lt = it.lossTable && D?.lossRate?.[it.lossTable];
  const o = lt?.options.find((x) => x.id === it.lossOption);
  if (o) {
    const why = it.lossReason?.trim() || "(미기재)";
    lines.push(`손해율 ${n(it.lossRate)}%: ${o.value == null ? `${o.desc} — 근거: ${why}` : `'${o.desc}'에 해당(${lt.table})${it.lossRate !== o.value ? `. 기본 ${n(o.value)}%에서 조정 — 사유: ${why}` : ""}`}`);
  }

  // 가재도구 간이평가 기준액
  if (r.basis) {
    const b = r.basis;
    lines.push(`기준액: 주택종류별·상태별 ${b.houseType.label} ${n(b.houseType.value)}천원, 주택면적별 ${b.area.label} ${n(b.area.value)}천원, 거주인원별 ${b.persons.label} ${n(b.persons.value)}천원, 주택가격(㎡당)별 ${b.price.label} ${n(b.price.value)}천원`);
  }

  lines.push(`피해액 = ${r.formula}`);
  for (const w of r.warnings ?? []) if (!lines.some((l) => l.includes(w))) lines.push(`※ ${w}`);
  if (it.note?.trim()) lines.push(it.note.trim());
  return lines;
}

// ── 조사서 전체 ───────────────────────────────────────
// entries: [{ it, r }] (계산이 끝난 항목), sum: calcCase 결과, D: 기준표, opts.includeEmpty: 빈 서식도 넣기
export function buildReport(c, entries, sum, D, { includeEmpty = false, incomplete = 0 } = {}) {
  const excluded = new Set(D?.rules?.debrisRemoval?.excludedCategories ?? ["artwork", "valuables"]);
  const realEstateCats = new Set(D?.rules?.summary?.realEstate ?? ["building", "facility", "structure", "businessFacility"]);

  const sections = [];
  for (const s of SECTIONS) {
    const mine = entries.filter((e) => s.cats.includes(e.it.category));
    if (!mine.length && !includeEmpty) continue;
    const mixed = new Set(mine.map((e) => e.it.category)).size > 1;
    const tables = [];
    for (const t of s.tables) {
      const rowsOf = mine.filter((e) => !t.filter || t.filter(e.it));
      if (!rowsOf.length && mine.length && s.tables.length > 1) continue; // 같은 서식의 다른 표만 쓴 경우
      const cols = t.head[t.head.length - 1].length + (t.head.length > 1 ? t.head[0].filter((x) => x.rs).length : 0);
      tables.push({
        subtitle: t.subtitle, formula: t.formula, head: t.head, cols,
        rows: rowsOf.map((e) => t.row(e.it, e.r, mixed)),
        total: rowsOf.reduce((a, e) => a + e.r.amount, 0),
      });
    }
    sections.push({
      no: s.no, title: s.title, formula: s.formula, tables,
      explain: mine.map((e) => ({ name: `${nameOf(e.it)} (${kindOf(e.it)})`, lines: explain(e.it, e.r, D) })),
      total: mine.reduce((a, e) => a + e.r.amount, 0),
    });
  }

  // [9] 잔존물 제거비 — 산정대상 피해액 합산과정
  const byCat = {};
  for (const e of entries) byCat[e.it.category] = (byCat[e.it.category] ?? 0) + e.r.amount;
  const inc = Object.entries(byCat).filter(([k]) => !excluded.has(k));
  const exc = Object.entries(byCat).filter(([k]) => excluded.has(k));
  const label = ([k, v]) => `${CAT[k].name} ${n(v)}`;
  const debrisProcess = inc.length ? `${inc.map(label).join(" + ")} = ${n(sum.debrisBase)}천원` : "산정대상 피해액 없음";
  const debris = {
    base: sum.debrisBase, amount: sum.debris, process: debrisProcess,
    excludedNote: exc.length ? `${exc.map(label).join(", ")}천원은 잔존물 제거비 산정대상에서 제외(2026 매뉴얼: 예술품·귀중품 등)` : null,
  };

  // [10] 총 피해액
  const reCats = Object.entries(byCat).filter(([k]) => realEstateCats.has(k));
  const mvInc = Object.entries(byCat).filter(([k]) => !realEstateCats.has(k) && !excluded.has(k));
  const mvExcSum = exc.filter(([k]) => !realEstateCats.has(k)).reduce((a, [, v]) => a + v, 0);
  const mvIncSum = mvInc.reduce((a, [, v]) => a + v, 0);
  const total = {
    realEstate: sum.realEstate, movable: sum.movable, total: sum.total,
    process: [
      reCats.length ? `부동산 = (${reCats.map(label).join(" + ")}) × 1.1 = ${n(sum.realEstateSubtotal)} × 1.1 = ${n(sum.realEstate)}천원 (피해액 + 잔존물 제거비)` : "부동산 피해 없음",
      mvInc.length || mvExcSum ? `동산 = ${mvInc.length ? `(${mvInc.map(label).join(" + ")}) × 1.1 = ${n(mvIncSum)} × 1.1` : ""}${mvExcSum ? `${mvInc.length ? " + " : ""}제외 대상 ${n(mvExcSum)}` : ""} = ${n(sum.movable)}천원` : "동산 피해 없음",
      `총 피해액 = 부동산 ${n(sum.realEstate)} + 동산 ${n(sum.movable)} = ${n(sum.total)}천원`,
    ],
  };

  // 국가화재정보시스템 입력 참고용 요약표
  const summaryHead = ["서식", "피해대상", "품명·설명", "구분(산정방식)", "산출식", "잔가율(%)", "손해율(%)", "피해액(천원)"];
  const summaryRows = entries.map((e) => {
    const s = sectionOf(e.it.category);
    return [`[${s.no}]`, CAT[e.it.category].name, nameOf(e.it), kindOf(e.it), e.r.formula.replace(/ = [\d,.-]+천원$/, ""), n(e.r.residualRate), n(lossShown(e.it, e.r)), n(e.r.amount)];
  });

  return {
    title: "화재피해 조사서(재산)",
    info: [
      ["대상명", c.name || ""], ["화재일", c.fireDate || ""], ["소재지", c.address || ""],
      ...(c.investigator ? [["조사자", c.investigator]] : []),
      ...siteInfo(c.site),
    ],
    memo: c.memo || "",
    sections, debris, total,
    summary: { head: summaryHead, rows: summaryRows, totals: [["피해액 합계", sum.subtotal], ["잔존물 제거비", sum.debris], ["부동산", sum.realEstate], ["동산", sum.movable], ["총 피해액", sum.total]] },
    notes: [
      "모든 피해액은 천원 단위로 소수점 첫째 자리에서 반올림함.",
      ...(incomplete ? [`입력이 끝나지 않은 항목 ${incomplete}건은 이 조사서에서 빠졌음.`] : []),
    ],
  };
}

// 요약표를 탭 구분 텍스트로(엑셀·한글 표에 붙여넣기용)
export function summaryTSV(rep) {
  const esc = (s) => String(s ?? "").replace(/[\t\n]/g, " ");
  return [rep.summary.head, ...rep.summary.rows, ...rep.summary.totals.map(([k, v]) => ["", "", "", "", k, "", "", n(v)])]
    .map((r) => r.map(esc).join("\t")).join("\n");
}

// 주소 연동으로 받은 건축물 현황·공시지가(참고)
function siteInfo(site) {
  if (!site) return [];
  const out = [];
  const t = site.titles?.[site.titleIdx ?? 0];
  if (t) out.push(["건축물 현황", `${titleSummary(t)} (건축물대장, ${kstStamp(site.fetchedAt).slice(0, 10)} 조회)`]);
  if (site.unit?.area) out.push(["전유면적", `${site.unit.dongNm ?? ""} ${site.unit.hoNm} ${n(site.unit.area)}㎡`.trim()]);
  if (site.land?.price) out.push(["개별공시지가(참고)", `${n(site.land.price)}원/㎡ (${site.land.year}년) — 토지는 피해액 산정대상이 아님`]);
  return out;
}
