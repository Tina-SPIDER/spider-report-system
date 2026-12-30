// node tests/os_rules_test.mjs — /OS 委外看板判斷規則
import { createRequire } from "node:module";
import assert from "node:assert/strict";
const require = createRequire(import.meta.url);
const R = require("../OS/rules.js"), demo = require("../OS/demo.js");

const today = "2026-12-21";
const v = R.build(demo(today, R), today);
const find = (wo, seq = "020") => v.rows.find((r) => r.wo === wo && r.seq === seq);

assert.equal(find("90001").stage, "out");
assert.equal(find("90001").lateDays, 3);
assert.equal(find("90002").lateDays, 0, "今天要回");
assert.equal(find("90003").dueBack, "", "沒填回廠日");
assert.equal(find("90004").stage, "wait");
assert.equal(find("90004").waited, 5, "從前一站最後一次報工起算");
assert.equal(find("90005").stage, "soon");
assert.equal(find("90006"), undefined, "做到一半不列");
assert.equal(find("90007").stage, "back");
assert.equal(find("90008", "010").stage, "out");
assert.equal(find("90008", "020"), undefined, "前一家沒回廠，下一家不能算可送");
assert.equal(v.rows.some((r) => r.wo === "90009"), false, "已出貨不列");
assert.equal(v.unlogged.map((r) => r.wo).join(), "90010", "後面已在做、沒登記 → 另外列");

assert.equal(v.vendors["甲熱處理"].ontime, 68);
assert.equal(v.vendors["丁電鍍"].ontime, null, "紀錄少於 5 筆不評");

// 緩衝：交期 - 預計回廠 - 回廠後站數
assert.equal(find("90001").buf, 3 - 0 - 1);

// 完成度 100% 就算數量不足也算做完；同名站出現兩次要分開算
const two = {
  orders: [{ work_order_no: "1", qty: 100, due_date: "2026-12-30" }],
  routes: [
    { work_order_no: "1", seq: "010", station: "拋光", station_type: "工作站" },
    { work_order_no: "1", seq: "020", station: "甲", station_type: "加工戶", sent_at: "2026-12-10", back_at: "2026-12-15" },
    { work_order_no: "1", seq: "030", station: "拋光", station_type: "工作站" },
    { work_order_no: "1", seq: "040", station: "乙", station_type: "加工戶" },
  ],
  jobs: [{ work_order_no: "1", station: "拋光加工", route_seq: "010", qty: 100, end_at: "2026-12-08T09:00:00+08:00" }],
};
let t = R.build(two, today);
assert.equal(t.rows.find((r) => r.seq === "040"), undefined, "第二道拋光還沒做");
assert.equal(t.rows.find((r) => r.seq === "020").stage, "back");
two.jobs.push({ work_order_no: "1", station: "拋光", route_seq: "030", qty: 90, progress_pct: 100, end_at: "2026-12-19T09:00:00+08:00" });
t = R.build(two, today);
assert.equal(t.rows.find((r) => r.seq === "040").stage, "wait");
assert.equal(t.rows.find((r) => r.seq === "040").waited, 2);

// 預計送出日：過期＝該送未送；排在以後的用那天推算；沒排的當今天送
assert.equal(find("90013").lateDays, 2);
assert.equal(find("90013").eta, find("90004").eta, "過期或沒排，都當今天送");
assert.equal(find("90011").lateDays, 0);
assert.equal(R.diff(today, find("90011").eta), 4 + v.vendors["甲熱處理"].avgDays);

// 下一站、數量差異、回廠後剩幾天、加工類別
assert.equal(find("90007").next, "QC 檢驗"); assert.equal(find("90015").next, "拋光");
assert.equal(R.qtyCheck(find("90007")), "短少 2"); assert.equal(R.qtyCheck(find("90015")), "");
assert.equal(R.qtyCheck(find("90016")), "不良 3", "不良不能算成短少");
assert.equal(R.qtyCheck({ stage: "back", sentQty: 20, backQty: 0, ngQty: 0 }), "回廠數量沒填");
assert.equal(R.qtyCheck({ stage: "back", sentQty: null, backQty: 5 }), "", "沒登記送出數量不比");
assert.equal(R.qtyCheck({ stage: "back", sentQty: 1, backQty: 2 }), "多 1");
v.rows.forEach((r) => assert.equal(r.spare - r.left * R.DAYS_PER_STEP, r.buf));
assert.equal(find("90007").kind, "線切割"); assert.equal(v.info["甲熱處理"].kind, "熱處理");
assert.equal(R.build({ ...demo(today, R), contacts: undefined }, today).rows[0].kind, "", "還沒建聯絡資料也不會壞");
assert.equal(v.vendors["乙陽極"].promDays, 4); assert.equal(v.vendors["乙陽極"].realDays, 4.2);
console.log("OS 規則測試全部通過");
