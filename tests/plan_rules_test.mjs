import assert from "node:assert/strict"; import "../PLAN/rules.js";
const { build, workMin, idleHours, sorted, move } = globalThis.PlanRules, at = (s) => Date.parse(s + "+08:00"), now = at("2026-12-30T10:00:00");   // 週三早上 10 點
// 時間
assert.equal(workMin(now, "2026-12-30"), 360); assert.equal(workMin(at("2026-12-30T12:30:00"), "2026-12-30"), 240); assert.equal(workMin(at("2026-12-30T19:00:00"), "2026-12-30"), 0);
assert.equal(workMin(now, "2027-01-04"), 360 + 480 * 3); assert.equal(workMin(now, "2026-12-29"), 0);
assert.equal(idleHours(at("2026-12-25T10:00:00"), at("2026-12-28T10:00:00")), 24);          // 週五到週一，週末不算
const O = [], R = [], J = [], P = {};
const o = (no, due, steps = [], jobs = [], x = {}) => { O.push({ work_order_no: no, qty: 2, due_date: due, created_at: "2026-12-01T00:00:00+08:00", ...x });
  steps.forEach((s, i) => R.push({ work_order_no: no, seq: `0${i + 1}0`, station: s[0], std_minutes: s[1], station_type: s[2] ? "加工戶" : "工作站", ...(s[2] || {}) }));
  jobs.forEach((j) => J.push({ work_order_no: no, station: j[0], qty: j[1], progress_pct: j[2], start_at: j[3] + "+08:00", end_at: j[4] === "running" ? null : j[3] + "+08:00", status: j[4] || "done", who: "甲", ...(j[5] || {}) })); };
const two = [["線切割", 30], ["拋光", 30]], fresh = "2026-12-30T09:00:00", old = "2026-12-25T09:00:00";
o("A", "2027-01-06", two); o("B", "2027-01-07", two);                                         // 7 天內沒開工／8 天不算
o("C", "2026-12-31", two, [["畫圖-客戶給圖畫圖", 2, 100, fresh]]);                              // 只有畫圖＝還沒開工
o("D", "2026-12-30", [["線切割", 30], ["拋光", 151]], [["線切割", 2, 100, fresh]]);             // 剩 302 < 360 分：來得及
o("E", "2026-12-30", [["線切割", 30], ["拋光", 181]], [["線切割", 2, 100, fresh]]);             // 剩 362 > 360 分：會遲交
o("F", "2027-01-20", two, [["線切割", 2, 100, old]]);                                          // 3 個工作天沒動＝停滯
o("G", "2027-01-20", two, [["線切割", 1, 50, old], ["線切割", 0, null, old, "running"]]);       // 正在做，不算停滯
o("H", "2027-01-20", two, [["線切割", 0, null, old], ["拋光", 2, 100, old]]);                    // 後站做完，前站漏報＝全部做完
o("I", "2027-01-20", [["某廠", 960, { sent_at: "2026-12-20", due_back: "2026-12-28" }], ["品包", 5]]);
o("K", "2027-01-20", [["某廠", 960, { sent_at: "2026-12-20", due_back: "2027-01-05" }], ["品包", 5]]);
o("L", "2026-12-28", two, [["線切割", 1, 50, fresh]]); P.L = { first: "2026-12-20", now: "2027-01-02" };
o("M", "2026-12-28", two, [["線切割", 1, 50, fresh]]); P.M = { first: "2026-12-29" };
o("N", "2027-01-20", two, [["線切割", 2, 100, fresh, "void"]]);                                 // 作廢的報工不算
o("X-R1", "2026-12-30", two, [], { rework_of: "X" }); o("Y", "2026-12-30", two, [], { shipped_at: "2026-12-30" }); o("Q", "2026-12-31");
const recent = Array.from({ length: 6 }, (_, i) => ({ status: "done", station: "拋光", work_minutes: i ? 100 : 40, start_at: `2026-12-${14 + i}T09:00:00+08:00` }));
o("S1", "2026-12-20", two, [["線切割", 2, 100, fresh]], { plan_due: "2027-01-15", sort_order: 2 });   // 交期另外調整過
o("S2", "2027-01-18", two, [["線切割", 2, 100, fresh], ["拋光", 0, null, fresh, "paused", { machine: "M1", work_minutes: 25 }]], { plan_due: "2027-01-18", sort_order: 1 });
P.S1 = { first: "2027-01-10" };
o("S3", "2027-01-18", two, [["線切割", 1, 50, fresh]]);
const abns = [{ work_order_no: "S3", category: "待料", note: "缺棒材", started_at: fresh + "+08:00", ended_at: null, who: "乙" }];
const V = build({ orders: O, routes: R, jobs: J, recent, promise: P, abns }, now), row = (n) => V.rows.find((x) => x.wo === n), ids = (k) => V.rows.filter((x) => x[k]).map((x) => x.wo).sort().join("");
assert.equal(ids("notStarted"), "ACQ"); assert.equal(ids("risk"), "E"); assert.equal(ids("stall"), "FI"); assert.equal(ids("lastLine"), "L"); assert.equal(ids("custLate"), "M");
assert.equal(ids("osLate"), "I"); assert.equal(ids("finished"), "H"); assert.equal(ids("noRoute"), "Q"); assert.equal(ids("os"), "IK"); assert.equal(ids("stuck"), "FIS2S3");
assert.equal(row("F").at, "拋光"); assert.equal(row("G").idle, 0); assert.equal(row("G").who, "甲"); assert.equal(row("I").at, "在外：某廠"); assert.equal(row("Q").at, "RD 圖面開單"); assert.equal(row("N").at, "線切割");
// 調整交期：天數、顏色照新交期，原交期留著；跟原交期一樣就不算調整
assert.deepEqual([row("S1").due, row("S1").orig, row("S1").left, row("S1").tone, row("S1").adjusted], ["2027-01-15", "2026-12-20", 16, "ok", true]); assert.equal(row("S2").adjusted, false);
assert.ok(row("S1").tags.some((t) => t[1] === "晚於客戶交期"));
// 狀態與每站明細
assert.deepEqual(["A", "D", "F", "H", "K", "L", "S2", "S3"].map((n) => row(n).label), ["未開工", "製作中", "停滯", "待出貨", "委外中", "製作中", "暫停中", "異常處理中"]);
assert.deepEqual(["L", "D", "K", "A"].map((n) => row(n).tone), ["late", "soon", "os", "ok"]);
assert.deepEqual(row("S2").steps.map((s) => s.state), ["done", "pause"]); assert.deepEqual(row("S2").steps[1].machine, ["M1"]); assert.equal(row("S2").steps[1].act, 25); assert.equal(row("S2").steps[1].est, 60);
assert.equal(row("H").steps[0].skipped, false); assert.deepEqual(row("K").steps.map((s) => s.state), ["os", "wait"]); assert.equal(row("G").pct, 25); assert.equal(row("Q").pct, null); assert.equal(row("S3").notes[0].text, "待料：缺棒材"); assert.equal(row("C").other.length, 1);
// 負荷
const pol = V.load.find((l) => l.name === "拋光"); assert.equal(row("E").hereMin, 362); assert.equal(row("H").hereMin, undefined); assert.ok(V.load.every((l) => l.hereMin <= l.allMin && l.min <= l.allMin)); assert.equal(V.load.reduce((t, l) => t + l.hereMin, 0), V.rows.reduce((t, x) => t + (x.hereMin || 0), 0)); assert.equal(V.until, "2027-01-05"); assert.equal(pol.cap, 500);
assert.equal(pol.min, 60 + 302 + 362 + 60 + 60); assert.equal(pol.pct, Math.round(844 / 5)); assert.equal(pol.level, "full"); assert.equal(pol.soon.length, 5); assert.ok(pol.here.includes("D") && !pol.here.includes("A"));
// 排序與拖曳
const names = (by) => sorted(V.rows, by).map((x) => x.wo);
assert.deepEqual(names("custom").slice(0, 3), ["S2", "S1", "L"]); assert.equal(names("due")[0], "L"); assert.ok(names("late").indexOf("M") < 2 && names("late").indexOf("L") < 2); assert.equal(names("progress").at(-1), "Q");
assert.deepEqual(move(["a", "b", "c", "d"], "d", "b", false), ["a", "d", "b", "c"]); assert.deepEqual(move(["a", "b", "c", "d"], "a", "c", true), ["b", "c", "a", "d"]); assert.deepEqual(move(["a", "b"], "a", "x", true), ["a", "b"]);
// 派工：平分、做完的站不算、沒排日期算進來、5 天後的不算進負荷
const as = (wo, station, e, d) => ({ id: `${wo}${station}${e}`, work_order_no: wo, station, employee_id: e, due_date: d, who: e });
const G = build({ orders: O, routes: R, jobs: J, recent: [], promise: P, staff: [{ id: "甲", name: "甲" }, { id: "乙", name: "乙" }], asg: [as("A", "線切割", "甲", "2026-12-31"), as("A", "線切割", "乙", "2026-12-31"), as("A", "拋光", "甲", "2027-02-01"), as("D", "線切割", "甲", "2026-12-31"), as("B", null, "乙", null), as("B", "拋光", "乙", null)] }, now), g = (n) => G.people.find((p) => p.name === n), gx = (w) => G.rows.find((x) => x.wo === w);
assert.deepEqual(g("甲").items.map((i) => [i.x.wo, i.station, i.min, i.share]), [["A", "線切割", 30, 2], ["A", "拋光", 60, 1]], "D 的線切割做完了不算"); assert.equal(g("甲").min, 30, "2/1 在 5 天後"); assert.equal(g("甲").cap, 2400);
assert.equal(g("乙").min, 30 + 60 + 60, "整張單＝每站都算，重複派其中一站只算一次"); assert.equal(gx("A").unset, false); assert.equal(gx("D").unset, true, "派的是做完的站，現在這站還沒人"); assert.equal(gx("C").unset, true);
assert.deepEqual(globalThis.PlanRules.usual([..."aaab"].map((e) => ({ employee_id: e, station: "拋光加工" })), "拋光"), ["a"]);
const { lead } = globalThis.PlanRules, L = lead(V), LV = (x) => ({ need: [], tags: [], finished: false, due: "2026-12-31", left: 1, risk: false, notStarted: false, os: false, osLate: false, custLeft: null, ...x });
assert.ok(L.risk.every((w) => row(w).risk && row(w).left >= 0)); assert.equal(L.late, V.rows.filter((x) => x.left < 0).length);
const M = lead({ until: "2027-01-06", load: [{ name: "研磨", pct: 214 }, { name: "拋光", pct: 27 }, { name: "RD", pct: null }], rows: [
  LV({ wo: "廠內", risk: true, need: [{ station: "拋光", min: 10 }, { station: "平面研磨", min: 90 }] }), LV({ wo: "沒登記", risk: true, os: true, need: [{ station: "滲氮", vendor: true, min: 960 }], tags: [["y", "委外沒登記送出"]] }),
  LV({ wo: "廠商晚", os: true, osLate: true }), LV({ wo: "逾期", left: -2, due: "2026-12-28", custLeft: 1 }), LV({ wo: "做完", finished: true, custLeft: 0 }), LV({ wo: "沒開工", notStarted: true, left: 5 })] });
assert.deepEqual([M.risk, M.maybe, M.stuckAt, M.os, M.cust, M.notStarted, M.late, M.over.length, M.dueRisk, M.dueMaybe, M.due.length], [["廠內"], 1, ["研磨", 1], ["沒登記", "廠商晚"], ["逾期"], ["沒開工"], 1, 1, 1, 1, 4]);
{ const day = 864e5, W = (no, c, due) => ({ work_order_no: no, customer: c, qty: 1, due_date: due, created_at: "2026-12-20T00:00:00+08:00" }), rt = (no) => ({ work_order_no: no, seq: 10, station: "拋光", station_type: "廠內", std_minutes: 30 });
  const T = (sens) => build({ orders: [W("缺圖", "甲 (台灣)", "2027-01-04"), W("缺料", "乙", "2027-01-04"), W("等現場", "丙", "2027-01-04"), W("停滯", "甲（台灣）", "2027-01-20")], routes: ["缺料", "等現場", "停滯"].map(rt),
    jobs: [{ work_order_no: "停滯", station: "拋光", status: "done", qty: 0, progress_pct: 30, start_at: "2026-12-22T09:00:00+08:00", end_at: "2026-12-22T10:00:00+08:00" }], recent: [], promise: { 缺料: { now: "2026-12-31" } }, abns: [{ work_order_no: "缺料", category: "待料", started_at: "2026-12-29T09:00:00+08:00", ended_at: "2026-12-29T10:00:00+08:00" }], sens }, now);
  const a = lead(T(["甲(台灣)", "乙"])); assert.deepEqual([a.rd, a.mat, a.go, a.stale, a.staleSens, a.custSens, a.staleMax >= 5], [1, 1, 1, ["停滯"], 1, 1, true]);
  const S2 = Object.fromEntries(T(null).rows.map((x) => [x.wo, x.sum[1]])); assert.deepEqual([S2.缺圖, S2.缺料, S2.等現場], ["缺圖", "缺料", "未開工"]); assert.match(S2.停滯, /^卡 [56] 天$/); assert.equal(row("S3").sum[1], "缺料");
  const b = T(null); assert.equal(lead(b).staleSens, null, "看不到名單就不寫"); assert.ok(!b.rows.some((x) => x.sens)); }
{ const jb = (w, q, m, st = "CNC研磨加工") => ({ work_order_no: w, station: st, qty: q, work_minutes: m }), nm = (w, n) => ({ work_order_no: w, product_name: n });
  const f = globalThis.PlanRules.learn({ names: [nm("a", "D16 內模"), nm("b", "D16內模"), nm("x", "D16內模")], jobs: [jb("a", 10, 100), jb("b", 20, 400), jb("c", 1, 300), jb("d", 1, 200), jb("e", 1, 280), jb("t", 1, 1), jb("a", 1, 999, "畫圖")] });
  assert.equal(f("CNC研磨", 10, "D16內模"), 15, "同樣產品：10 和 20 分的中間"); assert.equal(f("CNC研磨加工", 1, "沒做過"), 280, "數量相近的 3 張"); assert.equal(f("CNC研磨加工", 10, "沒做過"), 200, "全部 5 張的中位");
  assert.equal(f("拋光", 1, "x"), 0); assert.equal(f("CNC研磨加工", 10, "D16內模", "a"), 240, "不拿自己估自己"); assert.equal(globalThis.PlanRules.learn(null)("拋光", 1, ""), 0); }
console.log("生產排程看板規則：全部通過");
