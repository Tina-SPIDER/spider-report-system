// RD 看板計算規則。row＝試算表一列；sys＝系統裡同一張工單 { due, jobs:[{who,station,done,at}] }
(function (g) {
  const NONE = "未指定";
  const isDate = (s) => /^\d{4}-\d\d-\d\d$/.test(s || "");
  const days = (a, b) => Math.round((Date.parse(a) - Date.parse(b)) / 864e5);
  const done = (s) => /已/.test(s || "");                       // 跟試算表公式一樣：日期欄寫「已」就不再算欠
  // 缺的資料：by＝誰要給
  const ITEMS = [
    ["who", "負責人", "RD"], ["drawAt", "預估出圖時間", "RD"], ["shipAt", "預計出貨時間", "RD"], ["openAt", "預計開單時間", "RD"],
    ["wo", "工單號碼", "RD"], ["mark", "開單日已過，沒標「已完成」", "RD"], ["why", "紅燈沒寫卡點", "RD"],
    ["due", "客戶交期", "業務"], ["order", "訂單號碼", "業務"],
  ].map(([k, t, by]) => ({ k, t, by }));
  const DRAW = /畫圖/, OPEN = /開工作單|開製程單/, QC = /製作品檢單/;

  function build(rows, sys, today, PEOPLE) {   // PEOPLE＝固定要列出來的人（沒單也列）
    const list = rows.map((r) => {
      const owe = { draw: done(r.drawAt) ? 0 : r.draw, open: done(r.openAt) ? 0 : r.open, qc: r.qc };
      const miss = new Set(), s = sys[r.wo];
      if (!r.who) miss.add("who");
      if (owe.draw && !r.drawAt) miss.add("drawAt");
      if (!r.shipAt) miss.add("shipAt");
      if (owe.open && !r.openAt) miss.add("openAt");
      if (!r.wo) miss.add("wo");
      if (owe.open && isDate(r.openAt) && r.openAt < today) miss.add("mark");
      if (/🔴/.test(r.light) && !r.note) miss.add("why");
      if (!r.due) miss.add("due");
      if (/\(訂單\s*\)/.test(r.name)) miss.add("order");
      const jobs = (s && s.jobs) || [], did = (re) => jobs.filter((j) => j.done && re.test(j.station)).map((j) => j.at).sort().pop() || "";
      // 放幾天沒動：最後一次 RD 報工 → 沒報過就從開單那天算；沒有單號的查不到
      const since = (s && s.moved) || (isDate(r.openAt) && r.openAt <= today ? r.openAt : "") || (s && s.made) || "";
      return { ...r, since, idle: since ? Math.max(0, days(today, since)) : null, reported: !!(s && s.moved), who: r.who || NONE, name: r.name.replace(/\(訂單\s*\)/, "").trim(), owe, miss: ITEMS.filter((i) => miss.has(i.k)),
        left: isDate(r.due) ? days(r.due, today) : null,
        sysDue: s && isDate(s.due) && isDate(r.due) && s.due !== r.due ? s.due : "",
        did: { draw: owe.draw ? did(DRAW) : "", qc: owe.qc ? did(QC) : "" } };
    }).sort((a, b) => (a.left ?? 9999) - (b.left ?? 9999) || a.wo.localeCompare(b.wo));
    const who = [...PEOPLE, ...new Set(list.map((c) => c.who).filter((w) => !PEOPLE.includes(w)))];
    const sum = (l) => ({ n: l.length, draw: l.reduce((t, c) => t + c.owe.draw, 0), open: l.reduce((t, c) => t + c.owe.open, 0), qc: l.reduce((t, c) => t + c.owe.qc, 0) });
    return { list, all: sum(list), people: who.map((name) => ({ name, ...sum(list.filter((c) => c.who === name)) })),
      items: ITEMS.map((i) => { const l = list.filter((c) => c.miss.includes(i)); return { ...i, n: l.length, per: who.map((w) => l.filter((c) => c.who === w).length) }; }).filter((i) => i.n),
      dueDiff: list.filter((c) => c.sysDue), stale: list.filter((c) => c.did.draw || c.did.qc) };
  }
  g.RdRules = { build, isDate, NONE };
})(typeof window === "undefined" ? globalThis : window);
