// 生產排程看板計算規則：純計算，不碰畫面和資料庫。測試在 tests/plan_rules_test.mjs
(function (g) {
  const CFG = {
    notStartedDays: 7,       // 離廠內交期幾天內還沒開工要警告
    stallHours: 48,          // 幾小時沒有報工異動算停滯（週六日不算）
    custDays: 3,             // 離答應客戶交期剩幾天算最後防線
    dayMin: 480,             // 一天 8 小時：8–12、13–17
    vendorMin: 960,          // 廠商沒填工時：抓 2 個工作天
    stepMin: 30,             // 整站都查不到工時：每顆抓 30 分
    loadDays: 5,             // 負荷看未來幾個工作天
    soonDays: 3,             // 幾天內到期要變色
    warn: 85, full: 100,     // 負荷幾 % 變黃、變紅
  };
  const SAME = { "銀焊加工": "乙炔加工" };
  const canon = (s) => String(SAME[s] || s || "").replace(/(低階)?加工$/, "");
  const OFFICE = /^(開工作單|畫圖|開製程單|製作品檢單|製作程式|報價|協助|學習|開會|巡檢|其他|備料|來料)/;
  const GROUPS = [
    ["RD 圖面開單", /^(開工作單|畫圖|開製程單|製作品檢單|製作程式)/], ["CNC 車床", /^CNC車床/], ["CNC 銑床", /^CNC銑床/], ["傳統車銑", /^(傳統|大型立式)/],
    ["研磨", /研磨|磨床/], ["線切割", /^線切割/], ["放電", /放電/], ["乙炔・噴砂", /^(乙炔|噴砂)/], ["拋光", /^拋光/], ["QC 品包", /^(品包|包裝|組裝)/],
  ];
  const groupOf = (st) => (GROUPS.find(([, re]) => re.test(st)) || ["其他"])[0];

  // ---------- 時間（一律台灣時間） ----------
  const TZ = 8 * 36e5, DAY = 864e5;
  const isDate = (s) => /^\d{4}-\d\d-\d\d/.test(s || "");
  const dayNo = (s) => Date.parse(s.slice(0, 10)) / DAY;
  const days = (a, b) => Math.round(dayNo(a) - dayNo(b));                       // a − b
  const toMs = (s) => (/^\d{4}-\d\d-\d\d$/.test(s) ? Date.parse(s) - TZ + 8 * 36e5 : Date.parse(s));   // 只有日期的當早上 8 點
  const dayOf = (ms) => new Date(ms + TZ).toISOString().slice(0, 10);
  const weekday = (n) => { const w = new Date(n * DAY).getUTCDay(); return w > 0 && w < 6; };
  function workMin(from, toDay) {                                                // from（毫秒）到 toDay 下班，還有幾分鐘上班時間
    const d0 = Math.floor((from + TZ) / DAY), d1 = dayNo(toDay), t = ((from + TZ) % DAY) / 6e4;
    let m = 0;
    for (let d = d0; d <= d1; d++) if (weekday(d)) m += d > d0 ? CFG.dayMin : Math.max(0, 720 - Math.max(t, 480)) + Math.max(0, 1020 - Math.max(t, 780));
    return m;
  }
  function idleHours(from, to) {                                                 // 經過幾小時，扣掉週六日
    let h = 0;
    for (let a = from; a < to;) { const n = Math.floor((a + TZ) / DAY), e = Math.min(to, (n + 1) * DAY - TZ); if (weekday(n)) h += e - a; a = e; }
    return h / 36e5;
  }
  const median = (a) => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return !b.length ? 0 : b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
  const sum = (a, f) => a.reduce((t, x) => t + (f(x) || 0), 0);
  const byKey = (a) => a.reduce((m, x) => { (m[x.work_order_no] ||= []).push(x); return m; }, {});
  const jobMin = (j) => Number(j.alloc_minutes != null ? j.alloc_minutes : j.work_minutes) || 0;

  // ---------- 一張工單現在的狀況 ----------
  function analyze(w, routes, jobs, promise, est, now, abns = []) {
    const today = dayOf(now), qty = Number(w.qty) || 0, rs = [...routes].sort((a, b) => String(a.seq).localeCompare(String(b.seq)));
    const js = jobs.filter((j) => j.status !== "void").sort((a, b) => String(a.start_at).localeCompare(String(b.start_at)));
    const make = js.filter((j) => !OFFICE.test(j.station));                      // 現場的報工（不含畫圖、開單）
    const on = new Map(rs.map((r) => [r, []]));
    make.forEach((j) => { const same = rs.filter((r) => canon(r.station) === canon(j.station)), r = same.find((x) => j.route_seq && String(x.seq) === String(j.route_seq)) || same[0]; if (r) on.get(r).push(j); });
    const st = rs.map((r) => {
      const l = on.get(r), vendor = r.station_type === "加工戶", done = sum(l, (j) => Number(j.qty)), pct = l.filter((j) => j.progress_pct != null).map((j) => Number(j.progress_pct)).pop() || 0;
      const ratio = r.closed_at || r.back_at ? 1 : vendor && r.sent_at ? 0 : Math.min(1, Math.max(qty ? done / qty : done ? 1 : 0, pct / 100));
      return { r, vendor, l, touched: !!(l.length || r.sent_at || r.back_at || r.closed_at), ratio };
    });
    const last = st.reduce((m, s, i) => (s.touched ? i : m), -1);
    st.forEach((s, i) => { if (i < last) s.ratio = 1; });                        // 後面的站已經在做，前面沒報完的當作做完（漏報）
    const ci = st.findIndex((s) => s.ratio < 1), cur = ci < 0 ? null : st[ci];
    const started = last >= 0 || make.length > 0, finished = rs.length > 0 && !cur;
    const live = js.filter((j) => j.status === "running").pop();
    const out = !!(cur && cur.vendor && (cur.r.sent_at || (live && canon(live.station) === canon(cur.r.station)))), osLate = out && isDate(cur.r.due_back) ? Math.max(0, days(today, cur.r.due_back)) : 0;

    // 現在在哪一站、找誰
    const lastMake = make[make.length - 1], lastAny = js[js.length - 1];
    let at, who = "";
    if (finished) at = "全部做完，待出貨";
    else if (cur) { at = cur.vendor ? (out ? "在外：" : "待送：") + cur.r.station : cur.r.station; const j = cur.l[cur.l.length - 1]; who = cur.vendor ? "" : j ? j.who || "" : ""; }
    else if (lastMake) { at = lastMake.station; who = lastMake.who || ""; }
    else { at = "RD 圖面開單"; who = lastAny ? lastAny.who || "" : ""; }
    if (live && !out && !OFFICE.test(live.station)) { at = live.station; who = live.who || who; }

    // 停了多久
    const stamps = js.flatMap((j) => [j.start_at, j.end_at, j.paused_at]).concat(rs.flatMap((r) => [r.sent_at, r.back_at, r.closed_at])).filter(Boolean).map(toMs).filter((t) => t <= now);
    const lastAt = stamps.length ? Math.max(...stamps) : toMs(w.created_at || today);
    const idle = live ? 0 : idleHours(lastAt, now);

    // 剩下的標準工時
    const need = finished ? [] : st.slice(Math.max(0, ci)).filter((s) => s.ratio < 1).map((s) => {
      if (s.vendor) return { station: s.r.station, vendor: true, qty, min: s.r.sent_at && isDate(s.r.due_back) ? workMin(now, s.r.due_back) : Number(s.r.std_minutes) || est.vendor(s.r.station) };
      const left = Math.max(1, Math.ceil((qty || 1) * (1 - s.ratio) - 1e-9));
      return { station: s.r.station, vendor: false, qty: left, guess: !(Number(s.r.std_minutes) > 0), min: left * (Number(s.r.std_minutes) || est.step(s.r.station, w)) };
    });
    const orig = isDate(w.due_date) ? w.due_date.slice(0, 10) : "", due = isDate(w.plan_due) ? w.plan_due : orig, left = due ? days(due, today) : null;
    const p = promise[w.work_order_no] || {}, cust = p.now || p.first || "", custLeft = isDate(cust) ? days(cust, today) : null;
    const remain = sum(need, (n) => n.min), avail = due ? workMin(now, due) : null, noRoute = !rs.length;
    const f = {
      notStarted: !started && !finished && left != null && left <= CFG.notStartedDays,
      risk: !finished && !noRoute && left != null && left >= 0 && remain > avail,
      stall: !finished && started && ((out ? osLate > 0 : idle > CFG.stallHours)),
      lastLine: left != null && left < 0 && custLeft != null && custLeft >= 0 && custLeft <= CFG.custDays,
      custLate: custLeft != null && custLeft < 0, osLate: osLate > 0, noRoute, finished,
    };
    const drawn = js.some((j) => /^(畫圖|開製程單)/.test(j.station) && j.status === "done" && (j.progress_pct == null || Number(j.progress_pct) >= 100));
    const tags = [];
    if (f.custLate) tags.push(["r", `已過客戶交期 ${-custLeft} 天`]);
    if (isDate(w.plan_due) && w.plan_due !== orig && isDate(cust) && due > cust && !f.custLate) tags.push(["r", "晚於客戶交期"]);
    if (f.lastLine) tags.push(["r", "急單"]);
    if (noRoute && !started) tags.push([left != null && left <= CFG.notStartedDays ? "r" : "y", drawn ? "未開製程單" : "未出圖"]);
    else if (noRoute) tags.push(["y", "系統沒有製程單"]);
    if (f.notStarted) tags.push(["r", "未開工"]);
    if (f.osLate) tags.push(["r", `委外逾期 ${osLate} 天`]); else if (cur && cur.vendor && !cur.r.sent_at) tags.push(["y", "委外沒登記送出"]); else if (out && !isDate(cur.r.due_back)) tags.push(["y", "委外沒填回廠日"]);
    if (f.risk) tags.push(["r", "會遲交"]);
    if (f.stall && !f.osLate) tags.push(["y", "停滯"]);
    if (finished) tags.push(["g", "待出貨"]);

    // 狀態：phase＝做到哪個階段，tone＝要不要亮色（逾期紅、快到期黃、委外紫、其他藍）
    const paused = js.some((j) => j.status === "paused" && !OFFICE.test(j.station)), abnOpen = abns.some((a) => !a.ended_at);
    const phase = finished ? "ready" : abnOpen || paused || f.stall ? "stuck" : cur && cur.vendor ? "os" : started ? "doing" : "new";
    const label = { ready: "待出貨", stuck: abnOpen ? "異常處理中" : paused ? "暫停中" : "停滯", os: out ? "委外中" : "待送委外", doing: "製作中", new: noRoute ? "未開製程單" : "未開工" }[phase];
    const tone = left != null && left < 0 ? "late" : left != null && left <= CFG.soonDays ? "soon" : cur && cur.vendor ? "os" : "ok";
    if (abnOpen) tags.unshift(["r", "異常處理中"]); else if (paused) tags.unshift(["y", "暫停中"]);

    // 每一站的明細
    const uniq = (a) => [...new Set(a.filter(Boolean))], ends = (l) => l.flatMap((j) => [j.start_at, j.end_at]).filter(Boolean).sort();
    const steps = st.map((s, i) => {
      const t = ends(s.l), run = s.l.some((j) => j.status === "running"), per = Number(s.r.std_minutes) || 0;
      const state = s.ratio >= 1 ? "done" : s.l.some((j) => j.status === "paused") || (i === ci && abnOpen) ? "pause" : s.vendor && i === ci ? (out ? "os" : "tosend") : run || s.touched ? "doing" : "wait";
      return { seq: s.r.seq, station: s.r.station, vendor: s.vendor, state, now: i === ci, skipped: s.ratio >= 1 && !s.touched, qty: sum(s.l, (j) => Number(j.qty)), scrap: sum(s.l, (j) => Number(j.scrap_qty)),
        est: s.vendor ? per || est.vendor(s.r.station) : (qty || 1) * (per || est.step(s.r.station, w)), guess: !per, act: sum(s.l, jobMin), who: uniq(s.l.map((j) => j.who)), machine: uniq(s.l.map((j) => j.machine)),
        from: t[0] || s.r.sent_at || "", to: t[t.length - 1] || s.r.back_at || "", sent: s.r.sent_at || "", dueBack: s.r.due_back || "", back: s.r.back_at || "", run,
        left: s.ratio >= 1 ? 0 : Math.max(1, Math.ceil((qty || 1) * (1 - s.ratio) - 1e-9)), per: s.vendor ? 0 : per || est.step(s.r.station, w) };
    });
    const inRoute = new Set(st.flatMap((s) => s.l)), other = js.filter((j) => !inRoute.has(j)).map((j) => ({ station: j.station, who: j.who || "", act: jobMin(j), at: j.start_at, live: j.status === "running" }));
    const notes = [...abns.map((a) => ({ at: a.started_at, who: a.who || "", text: a.category + (a.note ? "：" + a.note : ""), min: Number(a.minutes) || 0, open: !a.ended_at })),
      ...js.filter((j) => (j.note || "").replace(/【收工】/g, "").trim()).map((j) => ({ at: j.start_at, who: j.who || "", text: `${j.station}：${j.note.replace(/【收工】/g, "").trim()}` }))].sort((a, b) => String(b.at).localeCompare(String(a.at)));
    const pct = noRoute ? null : Math.round((sum(st, (s) => s.ratio) / st.length) * 100);
    return { phase, label, tone, pct, steps, other, notes, orig, adjusted: !!(isDate(w.plan_due) && w.plan_due !== orig), start: dayOf(toMs(w.created_at || today)), sort: w.sort_order == null ? null : Number(w.sort_order),
      os: !!(cur && cur.vendor), group: finished ? "" : cur ? (cur.vendor ? "委外" : groupOf(cur.r.station)) : started ? groupOf(at) : GROUPS[0][0], stuck: phase === "stuck",
      wo: w.work_order_no, cust: w.customer || "", name: w.product_name || "", qty: w.qty, due, left, promise: cust, custLeft, at, who, idle: finished || out ? null : idle / 24, live: !!live,
      need, remain, avail, ...f, tags, level: tags.filter((t) => t[0] === "r").length * 10 + tags.filter((t) => t[0] === "y").length };
  }

  // 製程單沒填工時的，用以前實際報工估每顆幾分鐘：同樣產品做過 2 張以上看同樣產品；沒有就看同一站、數量相近的；再沒有看同一站全部
  // hist：{ jobs: [{ work_order_no, station, qty, work_minutes, alloc_minutes }], names: [{ work_order_no, product_name }] }
  const band = (q) => (q <= 1 ? 1 : q <= 3 ? 2 : q <= 7 ? 3 : 4), nameKey = (s) => String(s || "").replace(/\s/g, "").toUpperCase();
  function learn(hist) {
    const nm = Object.fromEntries((hist && hist.names || []).map((w) => [w.work_order_no, nameKey(w.product_name)])), by = {}, st = {};
    (hist && hist.jobs || []).forEach((j) => { if (!j.work_order_no || OFFICE.test(j.station)) return; const s = canon(j.station), g = by[j.work_order_no + "|" + s] ||= { wo: j.work_order_no, s, name: nm[j.work_order_no] || "", q: 0, m: 0 }; g.q += Number(j.qty) || 0; g.m += jobMin(j); });
    Object.values(by).filter((g) => g.q > 0 && g.m > 3).forEach((g) => (st[g.s] ||= []).push(g));                                   // 0～3 分的是按錯，不算
    return (station, qty, name, skip) => {
      const l = (st[canon(station)] || []).filter((g) => g.wo !== skip), k = nameKey(name), per = (a) => median(a.map((g) => g.m / g.q));
      const same = k ? l.filter((g) => g.name === k) : [], near = l.filter((g) => band(g.q) === band(Number(qty) || 1));
      return same.length >= 2 ? per(same) : near.length >= 3 ? per(near) : l.length >= 3 ? per(l) : 0;
    };
  }
  const custKey = (c) => String(c || "").replace(/[\s()（）\[\]【】]/g, "").toUpperCase();   // 跟 /QC 的敏感客戶名單同一種比對
  // data：{ orders, routes, jobs（未出貨工單的）, recent（近 28 天全廠報工，算平常產能）, promise, abns }
  function build(data, now) {
    const today = dayOf(now), R = byKey(data.routes), J = byKey(data.jobs), A = byKey((data.abns || []).filter((a) => a.work_order_no)), stepStd = {}, venStd = {};
    data.routes.forEach((r) => { if (Number(r.std_minutes) > 0) ((r.station_type === "加工戶" ? venStd : stepStd)[canon(r.station)] ||= []).push(Number(r.std_minutes)); });
    const L = learn(data.hist), est = { step: (s, w) => L(s, w.qty, w.product_name, w.work_order_no) || median(stepStd[canon(s)] || []) || CFG.stepMin, vendor: (s) => median(venStd[canon(s)] || []) || CFG.vendorMin };
    const rows = data.orders.filter((w) => !w.shipped_at && !w.list_hidden_at && !w.rework_of && !/[、,，]/.test(w.work_order_no))
      .map((w) => analyze(w, R[w.work_order_no] || [], J[w.work_order_no] || [], data.promise || {}, est, now, A[w.work_order_no] || []))
      .sort((a, b) => (a.due || "9999").localeCompare(b.due || "9999") || a.wo.localeCompare(b.wo));

    // 敏感單：客戶在 /QC 的敏感客戶名單裡（沒權限看名單時 sens 是 null，不標）
    const S = data.sens ? new Set(data.sens.map(custKey)) : null;
    rows.forEach((x) => {
      x.sens = !!(S && x.cust && S.has(custKey(x.cust))); if (x.sens) x.tags.push(["y", "敏感單"]);
      const has = (c) => (A[x.wo] || []).some((a) => a.category === c);
      x.block = !x.notStarted ? "" : x.noRoute || has("等圖面") ? "rd" : has("待料") ? "mat" : "go";      // 為什麼還沒開工：RD 沒出圖開單／有人回報待料／都齊了等現場
      // 清單最右邊只放一個結論：先看不能動的原因，再看停多久，最後才是做到哪
      const open = (A[x.wo] || []).filter((a) => !a.ended_at).pop(), day = x.idle == null ? 0 : Math.floor(x.idle);
      x.sum = open ? ["R", { 待料: "缺料", 等圖面: "缺圖" }[open.category] || open.category.split("：")[0]] : x.block === "mat" ? ["R", "缺料"] : x.finished ? ["g", "待出貨"] : x.label === "暫停中" ? ["y", "暫停"]
        : x.osLate ? ["R", "委外晚回"] : x.stall ? ["R", `卡 ${Math.max(2, day)} 天`] : x.noRoute ? ["y", x.tags.some(([, t]) => t === "未開製程單") ? "未開單" : x.label === "製作中" ? "沒製程單" : "缺圖"]
        : x.risk && !x.os ? ["r", "會晚交"] : x.os ? ["v", x.label === "委外中" ? "委外中" : "待委外"] : x.label === "製作中" ? ["b", "製作中"] : ["", "未開工"];
      x.rush = x.lastLine || x.custLate;                                                               // 急：廠交已過，客交在 3 天內或也過了
      x.stale = x.stall && x.idle != null;                                                             // 廠內同一站超過 48 小時沒報工（委外的另外看）
    });

    // 平常產能：近 28 天各站報工最多的 5 天，平均一天幾分鐘
    const perDay = {}, rdPer = {};
    data.recent.filter((j) => j.status === "done").forEach((j) => {
      const k = groupOf(j.station), d = dayOf(Date.parse(j.start_at)), m = jobMin(j);
      (perDay[k] ||= {})[d] = (perDay[k][d] || 0) + m;
      if (k === GROUPS[0][0] && j.work_order_no) rdPer[j.work_order_no] = (rdPer[j.work_order_no] || 0) + m;
    });
    const capDay = (k) => { const v = Object.values(perDay[k] || {}).sort((a, b) => b - a).slice(0, 5); return v.length ? sum(v, (x) => x) / v.length : 0; };
    const rdMin = median(Object.values(rdPer).filter((m) => m > 0));             // 一張單畫圖＋開單平常要多久
    let end = workMin(now, today) > 0 ? dayNo(today) : dayNo(today) + 1, k = 0;
    for (;; end++) if (weekday(end) && ++k === CFG.loadDays) break;
    const until = new Date(end * DAY).toISOString().slice(0, 10);
    const work = rows.flatMap((x) => (x.noRoute && !x.finished ? [{ x, group: GROUPS[0][0], qty: Number(x.qty) || 0, guess: true, now: true, min: rdMin }] : x.need.map((n, i) => ({ x, now: !i, vendor: n.vendor, group: groupOf(n.station), qty: n.qty, guess: n.guess, min: n.min })).filter((n) => !n.vendor)));
    // 現在這一站還沒做的工時（need 的第一個就是現在這站；委外、做完、沒製程單的沒有）
    work.filter((i) => i.now).forEach((i) => { i.x.hereMin = i.min; i.x.hereGuess = i.guess; });
    const names = (l) => [...new Set(l.map((i) => i.x.wo))];
    const load = GROUPS.map(([name]) => {
      const all = work.filter((i) => i.group === name), soon = all.filter((i) => i.x.due && i.x.due <= until), cap = capDay(name) * CFG.loadDays, min = sum(soon, (i) => i.min), pct = cap ? Math.round((min / cap) * 100) : null;
      return { name, pct, level: pct > CFG.full ? "full" : pct > CFG.warn ? "warn" : "", min, cap, guess: sum(soon.filter((i) => i.guess), (i) => i.min), soon: names(soon), all: names(all), allMin: sum(all, (i) => i.min), allGuess: sum(all.filter((i) => i.guess), (i) => i.min), hereMin: sum(all.filter((i) => i.now), (i) => i.min), hereGuess: sum(all.filter((i) => i.now && i.guess), (i) => i.min), here: rows.filter((x) => x.group === name).map((x) => x.wo) };
    });
    return { today, until, rows, load, sens: !!S, people: dispatch(rows, data, until, rdMin) };
  }

  // 派工：掛到每張單、每一站，並算每個人排了多少。同一站派好幾個人就平分；做完的站不算
  const DAYCAP = CFG.dayMin;
  function dispatch(rows, data, until, rdMin) {
    const by = byKey(data.asg || []), P = new Map((data.staff || []).map((p) => [p.id, { id: p.id, name: p.name, items: [] }]));
    const put = (l, it) => { const n = new Set(l.map((a) => a.employee_id)).size; l.forEach((a) => { if (!P.has(a.employee_id)) P.set(a.employee_id, { id: a.employee_id, name: a.who || "？", items: [], gone: true }); const T = P.get(a.employee_id).items, same = T.find((i) => i.x === it.x && i.station === it.station);
      if (same) { same.min += it.min / n; same.guess = same.guess || it.guess; } else T.push({ ...it, min: it.min / n, share: n, day: a.due_date || "" }); }); };   // 同一站有兩道的合在一起
    rows.forEach((x) => {
      x.asg = by[x.wo] || [];
      x.steps.forEach((s) => {
        const l = s.vendor ? [] : x.asg.filter((a) => !a.station || a.station === s.station);
        s.asg = l.filter((a, i) => l.findIndex((b) => b.employee_id === a.employee_id) === i);     // 「整張」又派其中一站，只算一次
        if (s.left && s.asg.length) put(s.asg, { x, station: s.station, min: s.left * s.per, guess: s.guess });
      });
      if (!x.steps.length && x.asg.length) put(x.asg, { x, station: x.asg[0].station || "整張單", min: rdMin, guess: true });
      const now = x.steps.find((s) => s.now);
      x.nowAsg = now ? now.asg : x.steps.length ? [] : x.asg;
      x.unset = !x.finished && !x.os && !x.nowAsg.length;                          // 現在這一站還沒派人（委外、做完的不算）
    });
    return [...P.values()].map((p) => { p.items.sort((a, b) => (a.day || "0").localeCompare(b.day || "0") || a.x.wo.localeCompare(b.x.wo)); p.min = sum(p.items.filter((i) => i.day <= until), (i) => i.min); p.cap = DAYCAP * CFG.loadDays; return p; }).filter((p) => !p.gone || p.items.length);
  }
  // 常做這一站的人：近 28 天報工次數，多的在前
  function usual(recent, station) {
    const n = {}; recent.forEach((j) => { if (j.employee_id && canon(j.station) === canon(station)) n[j.employee_id] = (n[j.employee_id] || 0) + 1; });
    return Object.entries(n).filter(([, c]) => c >= 3).sort((a, b) => b[1] - a[1]).map(([id]) => id);
  }

  // 排序（回傳新陣列）。custom：拖過的照順序，新單照交期接在後面
  const dueKey = (x) => x.due || "9999", tie = (a, b) => dueKey(a).localeCompare(dueKey(b)) || a.wo.localeCompare(b.wo);
  const SORTS = {
    custom: (a, b) => (a.sort ?? 1e9) - (b.sort ?? 1e9) || tie(a, b),
    due: tie,
    late: (a, b) => (a.left == null) - (b.left == null) || (b.left < 0) - (a.left < 0) || b.level - a.level || tie(a, b),   // 逾期的先，同樣逾期看問題多寡
    progress: (a, b) => (a.pct == null) - (b.pct == null) || a.pct - b.pct || tie(a, b),                                  // 進度少的在前
  };
  const sorted = (rows, by) => [...rows].sort(SORTS[by] || SORTS.due);
  // 把 wo 移到 ref 的前面或後面；full 是完整清單，篩選時看不到的單位置不變
  function move(full, wo, ref, after) {
    if (wo === ref || !full.includes(wo) || !full.includes(ref)) return full;
    const l = full.filter((x) => x !== wo); l.splice(l.indexOf(ref) + (after ? 1 : 0), 0, wo); return l;
  }
  const addDays = (s, n) => new Date(Date.parse(s) + n * DAY).toISOString().slice(0, 10);
  // 主管總覽：只放領先指標（還救得回來的），已經逾期的不算進來
  function lead(V) {
    const wos = (l) => l.map((x) => x.wo), n = {}, noSend = (x) => x.tags.some(([, t]) => t === "委外沒登記送出");
    const risk = V.rows.filter((x) => x.risk && !noSend(x)), maybe = V.rows.filter((x) => x.risk && noSend(x)).length;                                  // 委外沒登記送出的，分不出是真的來不及還是漏登記，歸到「委外要追」
    risk.forEach((x) => { const m = [...x.need].sort((a, b) => b.min - a.min)[0], k = m.vendor ? "委外" : groupOf(m.station); n[k] = (n[k] || 0) + 1; });   // 剩下最花時間的那一站
    const due = V.rows.filter((x) => !x.finished && x.due && x.left >= 0 && x.due <= V.until), load = V.load.filter((l) => l.pct != null).sort((a, b) => b.pct - a.pct);
    const os = V.rows.filter((x) => x.left != null && x.left >= 0 && x.left <= CFG.notStartedDays && x.os && (noSend(x) || x.osLate));
    const list = (l) => ({ n: l.length, sens: V.sens ? l.filter((x) => x.sens).length : null }), cust = V.rows.filter((x) => !x.finished && x.custLeft != null && x.custLeft >= 0 && x.custLeft <= CFG.custDays);
    const ns = V.rows.filter((x) => x.notStarted && x.left >= 0), stale = V.rows.filter((x) => x.stale), blk = (k) => ns.filter((x) => x.block === k).length;
    return { riskSens: list(risk).sens, custSens: list(cust).sens, rd: blk("rd"), mat: blk("mat"), go: blk("go"), stale: wos(stale), staleSens: list(stale).sens, staleMax: Math.floor(Math.max(0, ...stale.map((x) => x.idle))), load: load[0] ? load[0].soon : [], due: wos(due), dueRisk: due.filter((x) => x.risk && !noSend(x)).length, dueMaybe: due.filter((x) => x.risk && noSend(x)).length, maybe, risk: wos(risk), riskSoon: risk.filter((x) => x.left <= CFG.soonDays).length, stuckAt: Object.entries(n).sort((a, b) => b[1] - a[1])[0] || null,
      over: load.filter((l) => l.pct > CFG.full), top: load[0] || null, cust: wos(cust),
      notStarted: wos(ns), os: wos(os), late: V.rows.filter((x) => x.left != null && x.left < 0).length };
  }
  g.PlanRules = { learn, build, lead, days, isDate, workMin, idleHours, sorted, move, addDays, dayOf, usual, CFG };
})(typeof window === "undefined" ? globalThis : window);
