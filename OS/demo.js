// 示範資料（網址加 ?demo）：廠商、工單、客戶都是假的。測試程式也用這份
(function (root) {
  function demo(today, R) {
    const day = (n) => R.addDays(today, n);
    const at = (n) => day(n) + "T08:00:00+08:00";
    const orders = [], routes = [], jobs = [];
    const order = (no, qty, due, extra) => orders.push({ work_order_no: no, customer: "示範客戶" + no.slice(-1), product_name: "示範品名 " + no, qty, due_date: day(due), ...extra });
    const step = (no, seq, station, type, extra) => routes.push({ work_order_no: no, seq, station, station_type: type, ...extra });
    const job = (no, station, qty, n, extra) => jobs.push({ work_order_no: no, station, qty, end_at: at(n), ...extra });
    const simple = (no, qty, due, os, osExtra, prevQty, prevDay, next) => {
      order(no, qty, due);
      step(no, "010", "CNC車床", "工作站"); step(no, "020", os, "加工戶", osExtra); step(no, "030", next || "品包", "工作站");
      if (prevQty) job(no, "CNC車床加工", prevQty, prevDay == null ? -3 : prevDay);
    };
    simple("90001", 200, 3, "甲熱處理", { sent_at: day(-7), due_back: day(-3) }, 200, -8);   // 逾期
    simple("90002", 60, 9, "乙陽極", { sent_at: day(-3), due_back: day(0) }, 60);            // 今天要回
    simple("90003", 80, 8, "丁電鍍", { sent_at: day(-10), due_back: null }, 80);             // 沒填
    simple("90004", 40, 4, "丙線切割", {}, 40, -5);                                          // 可送未送 5 天
    simple("90011", 50, 14, "甲熱處理", { plan_send: day(4) }, 50, -1);                       // 排了未來日期，來得及
    simple("90012", 120, 9, "乙陽極", { plan_send: day(0) }, 120, -2);                       // 今天要送
    simple("90013", 30, 7, "丙線切割", { plan_send: day(-2), plan_send_first: day(-4), plan_send_changes: 1, plan_send_reason: "等廠商排爐" }, 30, -6); // 過期沒送
    simple("90014", 75, 8, "甲熱處理", { plan_send: day(3) }, 75, -1);                        // 排的日期會趕不上
    simple("90005", 100, 12, "乙陽極", {}, 85);                                              // 快要送
    simple("90006", 100, 12, "乙陽極", {}, 50);                                              // 還早，不列
    simple("90007", 90, 2, "丙線切割", { sent_at: day(-6), due_back: day(-1), back_at: day(-1), sent_qty: 90, back_qty: 88, back_ng: 0 }, 90, null, "QC 檢驗"); // 回廠短少 2
    simple("90015", 60, 9, "乙陽極", { sent_at: day(-5), due_back: day(0), back_at: day(0), sent_qty: 60, back_qty: 60, back_ng: 0 }, 60, null, "拋光"); // 回廠，數量對
    simple("90016", 45, 6, "丁電鍍", { sent_at: day(-6), due_back: day(-1), back_at: day(0), sent_qty: 45, back_qty: 42, back_ng: 3 }, 45, null, "拋光"); // 回廠，有不良
    // 連續兩站委外：第一家沒回來，第二家不能算可送
    order("90008", 30, 15);
    step("90008", "010", "甲熱處理", "加工戶", { sent_at: day(-2), due_back: day(4) });
    step("90008", "020", "丁電鍍", "加工戶");
    step("90008", "030", "品包", "工作站");
    // 已出貨：不列
    order("90009", 10, -1, { shipped_at: day(-1) }); step("90009", "010", "乙陽極", "加工戶", { sent_at: day(-9) });
    // 後面已經在做、委外沒登記
    simple("90010", 20, 6, "甲熱處理", {}, 20); job("90010", "品包", 20, -1);

    const history = [];
    [["甲熱處理", 22, 7], ["乙陽極", 25, 2], ["丙線切割", 13, 2], ["丁電鍍", 3, 1]].forEach(([station, n, lateN]) => {
      for (let i = 0; i < n; i++) history.push({ station, sent_at: day(-20), due_back: day(-16), back_at: day(i < lateN ? -14 : -16), back_qty: 100, back_ng: i ? 0 : 3 });
    });
    const contacts = [
      { name: "甲熱處理", kind: "熱處理", contact: "示範王小姐", phone: "00-0000-0001", note: "下午 4 點前打，每週二、五排爐" },
      { name: "乙陽極", kind: "陽極", contact: "示範陳先生", phone: "00-0000-0002", note: "急件要先講" },
      { name: "丙線切割", kind: "線切割", contact: "示範林先生", phone: "00-0000-0003", note: "" },
      { name: "丁電鍍", kind: "電鍍", contact: "示範張小姐", phone: "00-0000-0004", note: "週六不收貨" },
    ];
    return { orders, routes, jobs, history, contacts };
  }
  if (typeof module !== "undefined" && module.exports) module.exports = demo;
  else root.OSDemo = demo;
})(this);
