import test from "node:test";
import assert from "node:assert/strict";
import { markDraft, isBlank, dropBlank, known, needBackup } from "../src/flow.js";

test("빈 항목: 입력하지 않으면 사라지고, 입력·사진이 있으면 남는다", () => {
  const mk = (x) => Object.assign(markDraft({ id: "a", category: "building", method: "standard" }), x);
  assert.ok(isBlank(mk({})));
  assert.ok(isBlank(mk({ area: undefined, name: "", photoIds: [] })), "지운 칸은 입력이 아니다");
  assert.ok(isBlank(mk({ elapsed: 16, auto: { elapsed: { v: 16 } } })), "주소로 자동으로 채운 값은 입력이 아니다");
  assert.ok(!isBlank(mk({ elapsed: 20, auto: { elapsed: { v: 16 } } })), "고친 값은 입력이다");
  assert.ok(!isBlank(mk({ area: 0 })));
  assert.ok(!isBlank(mk({ photoIds: ["p"] })));
  assert.ok(!isBlank({ id: "old", category: "building" }), "예전 사건의 항목은 지우지 않는다");
  const c = { items: [mk({}), mk({ area: 66 }), { id: "old" }] };
  assert.equal(dropBlank(c), 1);
  assert.equal(c.items.length, 2);
});

test("이미 아는 값만 묻지 않는다", () => {
  const auto = { elapsed: { v: 16 } };
  const b1 = { category: "building", elapsed: 16, auto, life: 50, pickedLife: 50 }, b2 = { category: "building", elapsed: 16, auto };
  const f = { category: "facility", elapsed: 16, auto };
  const c = { items: [b1, b2, f] };
  assert.ok(known(c, b1, "elapsed"));
  assert.ok(!known(c, b2, "elapsed"), "두 번째 건물은 다른 건물일 수 있다");
  assert.ok(known(c, f, "elapsed"));
  assert.ok(known(c, b1, "life"));
  assert.ok(!known(c, { ...b1, life: 40 }, "life"), "고친 내용연수");
  assert.ok(!known(c, b2, "life"));
  assert.ok(!known(c, { ...b1, elapsed: 20 }, "elapsed"), "직접 고친 값");
  assert.ok(!known(c, b1, "area"));
});

test("백업 알림 시기", () => {
  const now = Date.parse("2026-12-25T00:00:00Z"), ago = (d) => new Date(now - d * 86400000).toISOString();
  const c = (made, upd = made) => [{ createdAt: ago(made), updatedAt: ago(upd) }];
  assert.ok(!needBackup([], null, null, now));
  assert.ok(!needBackup(c(3), null, null, now));
  assert.ok(needBackup(c(8), null, null, now));
  assert.ok(!needBackup(c(30, 1), ago(10), null, now));
  assert.ok(needBackup(c(30, 1), ago(15), null, now));
  assert.ok(!needBackup(c(30, 20), ago(15), null, now), "백업 뒤에 바뀐 것이 없다");
  assert.ok(!needBackup(c(30, 1), ago(15), ago(-3), now), "나중에를 누름");
  assert.ok(needBackup(c(30, 1), ago(15), ago(1), now));
});
