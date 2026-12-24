// 6단계 시범 운영 — 국가화재정보시스템 결과와 비교·집계·결과표
import { test } from "node:test";
import assert from "node:assert/strict";
import { TRIAL_ROWS, appAmounts, toThousand, compareRow, compareCase, aggregate, trialCSV } from "../src/trial.js";

// 제5장 아파트 예시(건물 16,603 · 부대설비 2,075 · 가재도구 22,357)
const sum = { byCategory: { building: 16603, facility: 2075, householdGoods: 22357 }, debris: 4104, realEstate: 20546, movable: 24593, total: 45139 };

test("비교 줄: 서식 [1]~[8] + [9] + [10] 부동산·동산·총액", () => {
  assert.equal(TRIAL_ROWS.length, 12);
  assert.equal(TRIAL_ROWS[0].label, "[1] 건물");
  assert.equal(TRIAL_ROWS[1].label, "[2] 부대설비 및 구축물");
  assert.deepEqual(TRIAL_ROWS.slice(-4).map((r) => r.key), ["debris", "realEstate", "movable", "total"]);
});

test("앱 금액: 서식별 합(부대설비+구축물은 [2]로), 없는 서식은 빠짐", () => {
  const a = appAmounts({ ...sum, byCategory: { ...sum.byCategory, structure: 100 } });
  assert.equal(a.s1, 16603);
  assert.equal(a.s2, 2175);
  assert.equal(a.s4, 22357);
  assert.ok(!("s3" in a));
  assert.equal(a.total, 45139);
});

test("한 줄 비교: ±1천원은 일치, 원 단위 입력 변환, 미입력", () => {
  assert.equal(compareRow(45139, 45140).status, "일치");
  const d = compareRow(16603, 16000);
  assert.deepEqual([d.status, d.diff, Math.round(d.rate * 100) / 100], ["차이", 603, 3.77]);
  assert.equal(compareRow(100, null).status, "미입력");
  assert.equal(toThousand(45139000, "원"), 45139);
  assert.equal(toThousand("", "천원"), null);
  assert.equal(compareRow(0, 0).rate, 0);
});

test("사건 비교: 일치 줄 수·총액 차이·원인 미기재", () => {
  const trial = { unit: "원", nfds: { s1: 16000000, s4: 22357000, total: 44536000 }, causes: { s1: ["단가 선택"] } };
  const c = compareCase(appAmounts(sum), trial);
  assert.equal(c.entered, 3);
  assert.equal(c.matched, 1);
  assert.equal(c.totalDiff, 603);
  assert.deepEqual(c.unexplained, ["[10] 총 피해액"], "[1]은 원인을 골랐고 총액은 안 고름");
});

test("여러 사건 집계와 결과표(CSV)", () => {
  const a = { name: "○○아파트", address: "부산 사하구", fireDate: "2026-12-01", trial: { unit: "천원", nfds: { total: 45139 }, minutes: 6, features: { address: true } } };
  const b = { name: "△△공장", fireDate: "2026-11-15", trial: { unit: "천원", nfds: { s1: 16000, total: 44000 }, causes: { s1: ["단가 선택", "손해율"], total: ["단가 선택"] }, minutes: 10, features: { photo: true }, opinion: "공장 \"판넬\" 단가, 확인" } };
  const list = [a, b].map((x) => ({ ...x, cmp: compareCase(appAmounts(sum), x.trial) }));
  const g = aggregate([...list, { name: "미비교", trial: {}, cmp: compareCase(appAmounts(sum), {}) }]);
  assert.deepEqual([g.cases, g.compared, g.totalMatched, g.rows, g.matched], [3, 2, 1, 3, 1]);
  assert.deepEqual(g.causes, [["단가 선택", 2], ["손해율", 1]]);
  assert.equal(g.avgMinutes, 8);
  assert.equal(Math.round(g.maxAbsTotalRate * 100) / 100, 2.59);
  assert.deepEqual([g.usedAddress, g.usedPhoto, g.unexplained], [1, 1, 0]);

  const csv = trialCSV(list);
  assert.ok(csv.startsWith("\uFEFF사건,화재 연월,비교 줄"), "엑셀용 BOM");
  assert.ok(!csv.includes("○○아파트") && !csv.includes("부산"), "기본은 대상명·주소 빼기");
  assert.match(csv, /사건 02,2026-11,\[1\] 건물,16603,16000,603,3\.77,차이,단가 선택; 손해율/);
  assert.match(csv, /"공장 ""판넬"" 단가, 확인"/, "쉼표·따옴표 처리");
  assert.match(trialCSV(list, { includeNames: true }), /○○아파트 \/ 부산 사하구/);
});
