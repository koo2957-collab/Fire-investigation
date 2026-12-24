// 6단계 시범 운영 — 같은 사건을 국가화재정보시스템('재산피해 임시산정') 결과와 비교하고 차이 원인을 모은다.
// 화면과 분리된 순수 함수. 금액은 모두 천원(국가화재정보시스템 값이 원이면 넣을 때 바꾼다).
import { SECTIONS } from "./report.js";

// 비교 줄: 서식 [1]~[8] + [9] 잔존물 제거비 + [10] 부동산·동산·총 피해액
export const TRIAL_ROWS = [
  ...SECTIONS.map((s) => ({ key: `s${s.no}`, label: `[${s.no}] ${s.title.replace(/ ?피해산정$/, "")}`, cats: s.cats, section: true })),
  { key: "debris", label: "[9] 잔존물 제거비" },
  { key: "realEstate", label: "[10] 부동산 피해액", summary: true },
  { key: "movable", label: "[10] 동산 피해액", summary: true },
  { key: "total", label: "[10] 총 피해액", summary: true },
];

// 차이 원인 분류 — 시범 운영 결과를 정리할 때 이 이름으로 센다
export const CAUSES = [
  "산정방식 선택", "단가 선택", "면적·수량", "경과연수", "내용연수", "잔가율", "손해율",
  "잔존물 제거비", "반올림·단위", "입력 누락·오타", "기준 해석 차이", "앱 오류 의심", "기타",
];

// 앱 계산 결과 → 비교 줄별 금액(천원)
export function appAmounts(sum) {
  const out = {};
  for (const r of TRIAL_ROWS.filter((x) => x.section)) {
    const v = r.cats.reduce((a, k) => a + (sum.byCategory?.[k] ?? 0), 0);
    if (r.cats.some((k) => k in (sum.byCategory ?? {}))) out[r.key] = v;
  }
  out.debris = sum.debris;
  out.realEstate = sum.realEstate;
  out.movable = sum.movable;
  out.total = sum.total;
  return out;
}

// 국가화재정보시스템 입력값 → 천원
export const toThousand = (v, unit) => (v == null || v === "" || Number.isNaN(Number(v)) ? null : unit === "원" ? Number(v) / 1000 : Number(v));

// 한 줄 비교. 반올림 차이(±tol 천원) 안이면 일치로 본다.
export function compareRow(app, nfds, tol = 1) {
  if (nfds == null) return { app: app ?? 0, nfds: null, diff: null, rate: null, status: "미입력" };
  const a = app ?? 0;
  const diff = Math.round((a - nfds) * 1000) / 1000;
  const rate = nfds ? (diff / nfds) * 100 : a ? null : 0;
  return { app: a, nfds, diff, rate, status: Math.abs(diff) <= tol ? "일치" : "차이" };
}

// 사건 하나 비교: 앱 금액과 국가화재정보시스템 값(trial.nfds, trial.unit)
export function compareCase(appAmt, trial = {}, { tol = 1 } = {}) {
  const rows = TRIAL_ROWS.map((r) => ({
    ...r, ...compareRow(appAmt[r.key], toThousand(trial.nfds?.[r.key], trial.unit), tol),
    causes: trial.causes?.[r.key] ?? [], note: trial.notes?.[r.key] ?? "",
  }));
  const entered = rows.filter((r) => r.status !== "미입력");
  const tot = rows.find((r) => r.key === "total");
  return {
    rows,
    entered: entered.length,
    matched: entered.filter((r) => r.status === "일치").length,
    totalDiff: tot.diff, totalRate: tot.rate,
    unexplained: entered.filter((r) => r.status === "차이" && !r.causes.length).map((r) => r.label),
  };
}

// 여러 사건 모아 보기: [{ name, cmp, trial }]
export function aggregate(list) {
  const done = list.filter((x) => x.cmp.entered > 0);
  const rows = done.flatMap((x) => x.cmp.rows.filter((r) => r.status !== "미입력"));
  const totals = done.map((x) => x.cmp).filter((c) => c.totalRate != null);
  const causeCount = {};
  for (const r of rows) for (const c of r.causes) causeCount[c] = (causeCount[c] ?? 0) + 1;
  const mins = done.map((x) => Number(x.trial?.minutes)).filter((m) => m > 0);
  const avg = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);
  return {
    cases: list.length, compared: done.length,
    rows: rows.length, matched: rows.filter((r) => r.status === "일치").length,
    totalMatched: totals.filter((c) => Math.abs(c.totalDiff) <= 1).length,
    meanAbsTotalRate: avg(totals.map((c) => Math.abs(c.totalRate))),
    maxAbsTotalRate: totals.length ? Math.max(...totals.map((c) => Math.abs(c.totalRate))) : null,
    causes: Object.entries(causeCount).sort((a, b) => b[1] - a[1]),
    unexplained: done.reduce((a, x) => a + x.cmp.unexplained.length, 0),
    avgMinutes: avg(mins), minutesN: mins.length,
    usedAddress: done.filter((x) => x.trial?.features?.address).length,
    usedPhoto: done.filter((x) => x.trial?.features?.photo).length,
  };
}

// 결과표(CSV, 엑셀에서 열림). 기본은 대상명·주소를 빼고 '사건 01'처럼 적는다.
export function trialCSV(list, { includeNames = false } = {}) {
  const head = ["사건", "화재 연월", "비교 줄", "앱(천원)", "국가화재정보시스템(천원)", "차이(천원)", "차이율(%)", "판정", "차이 원인", "원인 메모", "입력 소요(분)", "주소 조회", "사진 식별", "상태", "의견"];
  const q = (v) => {
    const s = String(v ?? "");
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const num = (v, d = 0) => (v == null ? "" : (Math.round(v * 10 ** d) / 10 ** d).toString());
  const lines = [head];
  list.forEach((x, i) => {
    const t = x.trial ?? {};
    const who = includeNames ? [x.name, x.address].filter(Boolean).join(" / ") || `사건 ${String(i + 1).padStart(2, "0")}` : `사건 ${String(i + 1).padStart(2, "0")}`;
    for (const r of x.cmp.rows) {
      if (r.status === "미입력" && !r.app) continue;
      lines.push([who, (x.fireDate ?? "").slice(0, 7), r.label, num(r.app, 3), num(r.nfds, 3), num(r.diff, 3), num(r.rate, 2), r.status,
        r.causes.join("; "), r.note, t.minutes ?? "", t.features?.address ? "예" : "", t.features?.photo ? "예" : "", t.status ?? "", t.opinion ?? ""]);
    }
  });
  return "\uFEFF" + lines.map((l) => l.map(q).join(",")).join("\r\n");
}
