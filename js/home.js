// ============================================================
//  我的看板（登入後首頁）：今天要做的事
// ============================================================
window.Home = {
  data: { running: [], wos: [], todos: [], score: 0, future: 0 },
  timer: null,
};

const homeEsc = (s) => String(s == null ? "" : s)
  .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const homeAttr = (s) => String(s == null ? "" : s).replace(/"/g, "&quot;");

// 看板＝報工頁（2026-12-27 合成一頁）。進來時整頁準備好；之後的更新走 Home.refresh，不會洗掉正在填的東西
Home.render = async function () {
  if (!App.ME) return;
  const me = App.ME.id, boss = App.can("dash", "v");
  if (Home.who !== me) {                       // 換人登入：先清掉上一個人的畫面
    Home.who = me; Home.tab = "one"; Home.allWo = Home.hlOpen = false; Home.boss = null; Home.data = { running: [], wos: [], todos: [], score: 0, future: 0 };
    Report.jobs = []; Report.oldBatch = []; Report.resumeN = 0;
    ["btNotices", "btOpen", "resumeList", "runningList", "homeWo", "homeTodo", "homeAbn"].forEach((id) => ($("#" + id).innerHTML = ""));
    Home.hlView = localStorage.getItem("hl_view") || (boss ? "team" : "me");
  }
  Home.today = fmtDate(new Date());
  $("#hbDoCard").classList.toggle("hide", !boss);
  $("#hbNowCard").classList.toggle("hide", !boss);
  $("#btnHbLive").onclick = () => { Admin.tab = "dashboard"; App.go("admin"); };
  $$(".rp-tab [data-tab]").forEach((b) => (b.onclick = () => Home.setTab(b.dataset.tab)));
  Home.setTab(Home.tab);
  Home.place();
  Report.bind();
  Report.clearLookup();
  if (window.Floor) Floor.refresh();           // 紅單／巡檢／異常（不擋住下面的內容）
  await Promise.all([Report.ensureStations(), Report.ensureMachines()]);
  const pending = Report.openPending();
  const batch = window.Batch ? Batch.render() : null;
  await Promise.all([Report.loadRunning(), Home.loadWos(), Home.loadTodos(), Home.loadScore()]);
  if (!App.ME || App.ME.id !== me) return;
  Home.paint();
  Home.renderLoadCard();                       // 負載卡、主管兩塊另外算，不擋住上面的內容
  if (boss) Home.loadBoss();
  clearInterval(Home.timer);
  if (App.activeView === "home") Home.timer = setInterval(Report.tick, 1000);
  await pending;
  await batch;
  if (Report._remind) { Report._remind = false; Report.showReminder(); }   // 登入後：還沒結束的報工提醒一次
};

// 報工動作做完：只更新清單
Home.refresh = async function () {
  Home.today = fmtDate(new Date());
  const sig = () => JSON.stringify([Home.data.wos.map((a) => [a.work_order_no, a.station, a.doneQty]), Home.data.woDone]), old = sig();
  await Home.loadWos();
  if (!App.ME || App.activeView !== "home") return;
  Home.paintWos();
  if (sig() !== old) Home.renderLoadCard();
  if (App.can("dash", "v")) Home.loadBoss();
};
Home.refreshIfActive = function () {
  if (App.activeView === "home" && App.ME) return Home.refresh();
};

// 單張／合併
Home.setTab = function (tab) {
  if (tab === "many" && !Home.hasBatch) tab = "one";
  Home.tab = tab;
  $$(".rp-tab [data-tab]").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  $("#newOne").classList.toggle("hide", tab !== "one");
  $("#newMany").classList.toggle("hide", tab !== "many");
};
Home.batchOn = function (on) {
  Home.hasBatch = on;
  $('.rp-tab [data-tab="many"]').classList.toggle("hide", !on);
  if (!on && Home.tab === "many") Home.setTab("one");
};
// 版面：員工兩欄；主管手上有工單時，「我手上的工單」排到開始報工旁邊
Home.place = function () {
  if (!App.ME) return;
  const boss = App.can("dash", "v"), g = $("#homeGrid");
  const busy = (Report.jobs || []).length || (window.Batch && (Batch.open || []).length) || Report.resumeN || (window.Floor && Floor.abn);
  g.classList.toggle("boss", boss);
  g.classList.toggle("busy", !!(boss && busy));
};
const homeTop = (sel) => { const el = $(sel); if (el && App.activeView === "home") el.scrollIntoView({ behavior: "smooth", block: "start" }); };
Home.toNew = () => homeTop("#hbNew");
Home.toRun = () => { if (window.innerWidth < 900) homeTop("#myRun"); };   // 手機：開始後直接看到計時

// 指派給我的工單。先列「今天要做的」（逾期／今天／未指定日期），之後的收在「之後還有 N 張」
Home.loadWos = async function () {
  const { data, error } = await sb.from("assignments")
    .select("work_order_no,station,due_date,assigned_by")
    .eq("employee_id", App.ME.id)
    .order("due_date", { ascending: true, nullsFirst: false });
  if (error) { Home.data.wos = []; return; }
  const all = data || [];
  const today = Home.today;

  const gone = await App.shippedSet(all.map((a) => a.work_order_no));   // 出貨的不再列
  const list = all.filter((a) => !gone.has(a.work_order_no));
  Home.data.woDone = 0;
  if (!list.length) { Home.data.wos = []; return; }

  const nos = [...new Set(list.map((a) => a.work_order_no))];
  // 這裡要抓「所有人」的完成顆數，因為一批貨可能是兩個人接力做完的
  const [{ data: wos }, done, { data: rts }] = await Promise.all([
    sb.from("work_orders").select("*").in("work_order_no", nos),
    App.doneJobs(nos),
    sb.from("work_order_routes").select("*").in("work_order_no", nos),
  ]);
  // 主管／組長（或做完的人）已經「關閉」的站：當作做完了（v123；欄位還沒建時 closed_at 不存在 → 不影響）
  const closed = new Set((rts || []).filter((r) => r.closed_at).map((r) => r.work_order_no + "|" + r.station));
  const wMap = {}; (wos || []).forEach((w) => (wMap[w.work_order_no] = w));
  const qtyMap = {};   // 工單|站 -> 已完成顆數
  (done || []).forEach((j) => {
    const k = j.work_order_no + "|" + j.station;
    qtyMap[k] = (qtyMap[k] || 0) + (Number(j.qty) || 0);
  });

  // 派工的人
  const by = {}, ids = [...new Set(list.map((a) => a.assigned_by).filter((x) => x && x !== App.ME.id))];
  if (ids.length) { const { data: es } = await sb.from("employees").select("id,name").in("id", ids); (es || []).forEach((e) => (by[e.id] = e.name)); }

  const rank = { over: 0, today: 1, none: 2, future: 3 };
  Home.data.woDone = 0;
  Home.data.wos = list.map((a) => {
    const w = wMap[a.work_order_no] || {};
    const when = !a.due_date ? "none" : a.due_date < today ? "over" : a.due_date > today ? "future" : "today";
    const total = Number(w.qty);
    const hasTotal = isFinite(total) && total > 0;
    const doneQty = a.station ? (qtyMap[a.work_order_no + "|" + a.station] || 0) : 0;
    // 只有「數量做滿」才算完成；沒有總數就一律不標完成，免得分批做的被誤判
    const full = (st) => closed.has(a.work_order_no + "|" + st) || (hasTotal ? (qtyMap[a.work_order_no + "|" + st] || 0) >= total : false);
    // 沒指定站別的：廠內每一站都做滿才算完成
    const inhouse = a.station ? [] : (rts || []).filter((r) => r.work_order_no === a.work_order_no && r.station_type !== "加工戶");
    const finished = a.station ? full(a.station) : inhouse.length > 0 && inhouse.every((r) => full(r.station));
    return { ...a, by: by[a.assigned_by] || "", customer: w.customer, product_name: w.product_name, when, finished, doneQty, total: hasTotal ? total : null };
  }).filter((a) => { if (a.finished) { Home.data.woDone++; return false; } return true; })   // 做完的不用再擋在看板上
    .sort((x, y) => rank[x.when] - rank[y.when]);
};

// 待辦 → 待辦多半不是一天能做完的，所以不用日期篩，
// 只取「未完成、優先序最高」的前 3 項放在看板上。
Home.TODO_TOP = 3;
Home.loadTodos = async function () {
  const { data, error } = await sb.from("todos")
    .select("id,content,priority,progress,due_date")
    .eq("employee_id", App.ME.id)
    .order("priority");
  if (error) { Home.data.todos = []; Home.data.todoTotal = 0; return; }
  const today = Home.today;
  const undone = (data || [])
    .filter((r) => Number(r.progress) < 100)
    .map((r) => ({
      ...r,
      when: !r.due_date ? "none" : (r.due_date < today ? "over" : (r.due_date === today ? "today" : "future")),
    }))
    .sort((a, b) =>
      (Number(a.priority) || 3) - (Number(b.priority) || 3) ||          // 1 最重要
      String(a.due_date || "9999").localeCompare(String(b.due_date || "9999")));
  Home.data.todoTotal = undone.length;
  Home.data.todos = undone.slice(0, Home.TODO_TOP);
};

// ============================================================
//  本週生產負載卡（個人／團隊切換，點大 % 展開明細）
//  算法與主管的「人員負荷」同一套：
//    已排 = 本週(或未排日期)未完成指派的剩餘顆數 × 每顆預估工時
//    可用 = 本週工作天(扣週末) × 480 分
// ============================================================
Home.HL_PER_DAY = 480;
Home.hlView = "me";
Home.hlOpen = false;

// 負載分五段文字；顏色只分藍（100% 以內）和紅（超過），黃色留給「暫停中」。用四捨五入後的整數判斷，才會跟畫面上的 % 對得起來
Home.loadLv = function (p) {
  const n = Math.round(p);
  return n > 100 ? { k: "hl_lv_over", c: "#FB7185" }
    : n === 100 ? { k: "hl_lv_full", c: "#60A5FA" }
    : n >= 76 ? { k: "hl_lv_near", c: "#60A5FA" }
    : n >= 31 ? { k: "hl_lv_ok", c: "#60A5FA" }
    : { k: "hl_lv_free", c: "#60A5FA" };
};
Home.loadPill = function (p) {
  const v = Home.loadLv(p);
  return `<span class="hl-pill" style="--lv:${v.c}">${t(v.k)}</span>`;
};

Home.loadBar = function (p, ticks, color) {
  const over = p > 100 ? Math.min(60, p - 100) : 0, k = 100 / (100 + over);   // 超過 100% 時整條等比縮，100% 的刻度往左移
  const at = [25, 50, 75, 100].map((q) => [q, q * k]);
  return `<span class="hl-bar" style="--lv:${color || Home.loadLv(p).c}"><span class="f" style="width:${Math.min(100, p) * k}%"></span>${over ? `<span class="x" style="width:${over * k}%"></span>` : ""}${ticks ? at.map(([, x]) => `<span class="k" style="left:${x === 100 ? "calc(100% - 1px)" : x + "%"}"></span>`).join("") : ""}</span>`
    + (ticks ? `<div class="hl-ticks">${at.map(([q, x]) => `<span${x === 100 ? ' class="end"' : ""} style="left:${x}%">${q}%</span>`).join("")}</div>` : "");
};

Home.renderLoadCard = async function () {
  const body = $("#hlBody");
  if (!body || !App.ME) return;
  $$("#hlSeg button").forEach((b) => {
    b.classList.toggle("on", b.dataset.v === Home.hlView);
    b.onclick = () => {
      Home.hlView = b.dataset.v;
      localStorage.setItem("hl_view", Home.hlView);
      Home.hlOpen = false;
      Home.renderLoadCard();
    };
  });
  if (Home.hlView === "team" && !App.ME.team && !App.can("dash", "v")) {
    body.innerHTML = `<p class="muted">${t("hl_no_team")}</p>`;
    return;
  }
  const req = (Home._hl = (Home._hl || 0) + 1);
  if (!body.querySelector(".hl-pct")) body.innerHTML = `<p class="muted">${t("loading")}</p>`;   // 已經有數字的就等新的算好再換，不閃

  let emps, all = false;
  if (Home.hlView === "me") emps = [{ id: App.ME.id, name: App.ME.name }];
  else {
    const { data } = !App.ME.team ? { data: [] } : await sb.from("employees")      // 主管沒有組別：下面改看全廠
      .select("id,name").eq("active", true).eq("team", App.ME.team).in("role", ["員工", "組長"]).order("name");
    emps = data || [];
    if (!emps.length && App.can("dash", "v")) {        // 主管自己那組沒有現場人員 → 看全廠
      const r2 = await sb.from("employees").select("id,name").eq("active", true).not("team", "is", null).in("role", ["員工", "組長"]).order("name");
      emps = r2.data || []; all = true;
    }
  }
  const r = await Home.calcLoad(emps.map((x) => x.id));
  if (req !== Home._hl || !App.ME) return;   // 期間換了個人／團隊或換人

  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const colOf = (p) => Home.loadLv(p).c;

  const totalMins = emps.reduce((s, e) => s + ((r.per[e.id] || {}).mins || 0), 0);
  const availAll = r.avail * (Home.hlView === "me" ? 1 : emps.length);
  const pct = availAll > 0 ? totalMins / availAll * 100 : 0;
  const over = Math.max(0, totalMins - availAll);
  const free = Math.max(0, availAll - totalMins);
  const sumLine = Home.hlView === "me"
    ? t("hl_sched", { a: Math.round(totalMins).toLocaleString(), b: availAll.toLocaleString() })
    : t(all ? "hb_all_sum" : "hl_team_sum", { a: Math.round(totalMins).toLocaleString(), b: availAll.toLocaleString(), n: emps.length });
  const subLine = over > 0
    ? `<span style="color:var(--err)">${t("ld_over", { n: Math.round(over), h: (over / 60).toFixed(1) })}</span>`
    : t("hl_free", { n: Math.round(free), h: (free / 60).toFixed(1) });

  // 明細（預設收合，點大 % 展開）
  let detail = "";
  if (Home.hlView === "me") {
    const items = ((r.per[App.ME.id] || {}).items || []).sort((a, b) => b.mins - a.mins);
    detail = items.length
      ? items.map((it) => `<div class="mrow"><span style="flex:1;font-size:15px">${esc(it.wo)} ${esc(it.customer || "")} ${esc(it.product_name || "")} · ${esc(stName(it.station))}</span><span class="mpct">${it.mins.toLocaleString()} ${t("minutes")}</span></div>`).join("")
      : `<p class="muted">${t("hl_none")}</p>`;
  } else {
    const rows = emps.map((e) => {
      const m = (r.per[e.id] || {}).mins || 0;
      return { name: e.name, mins: m, pct: r.avail > 0 ? m / r.avail * 100 : 0, me: e.id === App.ME.id };
    }).sort((a, b) => b.pct - a.pct);
    detail = rows.map((x) => `<div class="mrow"><span class="mname"${x.me ? ' style="font-weight:700"' : ""}>${esc(x.name)}</span><span class="mbar">${Home.loadBar(x.pct, 0, Math.round(x.pct) > 100 ? "" : "#7c8ba1")}</span><span class="mpct"${Math.round(x.pct) > 100 ? ` style="color:${colOf(x.pct)}"` : ""}>${x.pct.toFixed(0)}%</span></div>`).join("");
  }

  body.innerHTML = `
    <div class="hl-head">
      <span class="hl-pct"${Math.round(pct) > 100 ? ` style="color:${colOf(pct)}"` : ""}>${pct.toFixed(0)}%</span>
      <span class="muted">${sumLine}</span>
      ${Home.loadPill(pct)}
    </div>
    <div style="margin:10px 0 6px">${Home.loadBar(pct, 1)}</div>
    <div class="job-sub">${subLine}</div>
    <button type="button" class="run-more" id="hlToggle"></button>
    <div id="hlDetail" style="border-top:1px solid var(--line);padding-top:8px">
      ${detail}
      <p class="muted" style="font-size:13px;margin:8px 0 0">${t("hl_note")}</p>
    </div>`;
  const show = () => { $("#hlDetail").classList.toggle("hide", !Home.hlOpen); $("#hlToggle").textContent = t(Home.hlOpen ? "hb_less" : "hb_more") + " ›"; };
  $("#hlToggle").onclick = () => { Home.hlOpen = !Home.hlOpen; show(); };
  show();
};

// 與 Admin.loadLoad 同一套估算（同貨編同站實際中位數 → ERP 工時 → 全廠同站中位數）
Home.calcLoad = async function (empIds) {
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  const s = new Date(t0); s.setDate(s.getDate() - s.getDay());
  const e = new Date(s); e.setDate(e.getDate() + 6);
  const sKey = fmtDate(s), eKey = fmtDate(e);
  let days = 0;
  for (const d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    if (d.getDay() !== 0 && d.getDay() !== 6) days++;
  }
  const avail = days * Home.HL_PER_DAY;
  const per = {};
  if (!empIds.length) return { avail, per };

  const { data: asg } = await sb.from("assignments")
    .select("employee_id,work_order_no,station,due_date").in("employee_id", empIds);
  const gone = await App.shippedSet((asg || []).map((a) => a.work_order_no));
  const list = (asg || []).filter((a) => (!a.due_date || (a.due_date >= sKey && a.due_date <= eKey)) && !gone.has(a.work_order_no));
  const nos = [...new Set(list.map((a) => a.work_order_no))].slice(0, 500);
  if (!nos.length) return { avail, per };

  const [{ data: wos }, { data: routes }, { data: jobs }] = await Promise.all([
    sb.from("work_orders").select("work_order_no,sku,qty,customer,product_name").in("work_order_no", nos),
    sb.from("work_order_routes").select("work_order_no,station,station_type,std_minutes").in("work_order_no", nos),
    !App.seesAll() ? App.doneJobs(nos).then((data) => ({ data })) : App.fetchIn(nos, (part) => sb.from("jobs").select("work_order_no,station,qty,work_minutes,alloc_minutes,status").eq("status", "done").in("work_order_no", part).order("id")).then((data) => ({ data }), () => ({ data: [] })),
  ]);
  const woMap = {}; (wos || []).forEach((w) => (woMap[w.work_order_no] = w));
  const routeMap = {}, stdOf = {};
  (routes || []).forEach((r) => {
    (routeMap[r.work_order_no] = routeMap[r.work_order_no] || []).push(r);
    stdOf[r.work_order_no + "|" + r.station] = Number(r.std_minutes) || 0;
  });
  const bySkuSt = {}, bySt = {}, doneQty = {};
  (jobs || []).forEach((j) => {
    doneQty[j.work_order_no + "|" + j.station] = (doneQty[j.work_order_no + "|" + j.station] || 0) + (Number(j.qty) || 0);
    const mins = App.jobMin(j);
    if (isFinite(mins) && mins > 0) {
      const perP = mins / Math.max(1, Number(j.qty) || 1);
      if (perP > 0 && perP <= 480) {
        const w = woMap[j.work_order_no] || {};
        if (w.sku) (bySkuSt[w.sku + "|" + j.station] = bySkuSt[w.sku + "|" + j.station] || []).push(perP);
        (bySt[j.station] = bySt[j.station] || []).push(perP);
      }
    }
  });
  const med = (a) => {
    if (!a || !a.length) return null;
    const b = [...a].sort((x, y) => x - y); const m = Math.floor(b.length / 2);
    return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2;
  };
  const estPer = (wo, station) => {
    const w = woMap[wo] || {};
    return (w.sku && med(bySkuSt[w.sku + "|" + station]))
      || (stdOf[wo + "|" + station] > 0 ? stdOf[wo + "|" + station] : null)
      || med(bySt[station]) || 0;
  };

  list.forEach((a) => {
    const w = woMap[a.work_order_no] || {};
    const total = Number(w.qty);
    const hasTotal = isFinite(total) && total > 0;
    const targets = a.station
      ? [a.station]
      : (routeMap[a.work_order_no] || []).filter((r) => r.station_type !== "加工戶").map((r) => r.station);
    targets.forEach((st) => {
      const done = doneQty[a.work_order_no + "|" + st] || 0;
      const left = hasTotal ? Math.max(0, total - done) : (done > 0 ? 0 : 1);
      if (left <= 0) return;
      const m = Math.round(estPer(a.work_order_no, st) * left);
      const p = (per[a.employee_id] = per[a.employee_id] || { mins: 0, items: [] });
      p.mins += m;
      p.items.push({ wo: a.work_order_no, customer: w.customer, product_name: w.product_name, station: st, mins: m });
    });
  });
  return { avail, per };
};

// 月目標（⚠️ 原型：存瀏覽器 localStorage。正式版要改成 employees.month_target
// 或 score_targets(employee_id, year, month, target) 資料表）
Home.TARGET_KEY = "score_targets_mock_v1";
Home.targets = {
  all() { try { return JSON.parse(localStorage.getItem(Home.TARGET_KEY)) || {}; } catch (e) { return {}; } },
  get(id) { const v = Number(this.all()[id]); return (isFinite(v) && v > 0) ? v : null; },
  set(id, v) {
    const a = this.all();
    if (v == null || v === "" || !isFinite(Number(v)) || Number(v) <= 0) delete a[id];
    else a[id] = Number(v);
    localStorage.setItem(Home.TARGET_KEY, JSON.stringify(a));
  },
};

// 今日得分 + 本月得分
Home.loadScore = async function () {
  const now = new Date();
  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const monStart = new Date(now.getFullYear(), now.getMonth(), 1);
  const { data } = await sb.from("score_log")
    .select("score,status,created_at").eq("employee_id", App.ME.id)
    .gte("created_at", monStart.toISOString());
  const valid = (data || []).filter((r) => r.status === "有效");
  Home.data.month = valid.reduce((s, r) => s + Number(r.score || 0), 0);
  Home.data.score = valid
    .filter((r) => new Date(r.created_at) >= dayStart)
    .reduce((s, r) => s + Number(r.score || 0), 0);
};

Home.paintTarget = function () {
  const box = $("#homeTarget");
  if (!box) return;
  const got = Home.data.month || 0;
  const target = Home.targets.get(App.ME.id);
  if (!target) {
    box.innerHTML = `<p class="muted">${t("home_no_target")}</p>
      <div style="font-size:22px;font-weight:800">${t("home_month_got", { n: got.toFixed(2) })}</div>`;
    return;
  }
  const pct = Math.min(100, Math.round(got / target * 1000) / 10);
  const gap = Math.round((target - got) * 100) / 100;
  const hit = gap <= 0;
  const color = hit ? "var(--go)" : (pct >= 60 ? "var(--warn)" : "var(--err)");
  box.innerHTML = `
    <div style="display:flex;justify-content:space-between;align-items:baseline;flex-wrap:wrap;gap:6px">
      <span style="font-size:26px;font-weight:800">${got.toFixed(2)}
        <span class="muted" style="font-size:17px;font-weight:400">/ ${target}</span></span>
      <span style="font-size:20px;font-weight:800;color:${color}">${pct}%</span>
    </div>
    <div style="height:14px;background:var(--track);border-radius:999px;overflow:hidden;margin:8px 0">
      <div style="height:100%;width:${pct}%;background:${color};transition:width .4s"></div></div>
    <div class="job-sub">${hit ? t("home_target_hit") : t("home_target_gap", { n: gap.toFixed(2) })}</div>`;
};

// ---------- 畫面 ----------
Home.paint = function () {
  Home.paintTarget();
  Home.paintWos();
  Home.paintTodos();
};

// 今天要做的工單：整列都能按，按了直接帶入報工
Home.paintWos = function () {
  const box = $("#homeWo"), all = Home.data.wos, now = all.filter((a) => a.when !== "future");
  const later = all.length - now.length, list = Home.allWo ? all : now;
  if (App.can("dash", "v") && !all.length) { box.innerHTML = ""; return; }      // 主管多半沒有被派工，沒有就不佔位置
  box.innerHTML = `<label style="margin-top:18px">${t("hb_wo")}</label>` + (list.map((a) => {
    const tag = a.when === "over" ? `<span class="badge err">${t("home_overdue")} ${a.due_date}</span>`
      : `<span class="badge mute">${a.when === "today" ? t("home_today") : a.when === "future" ? a.due_date : t("home_no_date")}</span>`;
    const q = a.station && a.doneQty > 0 ? `<span class="badge mute">${a.total ? t("hb_done_of", { n: a.doneQty, t: a.total }) : t("st_done_n", { n: a.doneQty })}</span>` : "";
    const sub = [homeEsc([a.customer, a.product_name].filter(Boolean).join(" ")), a.station ? homeEsc(stName(a.station)) : "", a.by ? t("assigner") + " " + homeEsc(a.by) : ""].filter(Boolean).join(" · ");
    return `<button type="button" class="rp-as" data-wo="${homeAttr(a.work_order_no)}" data-st="${homeAttr(a.station || "")}"><span><b>${homeEsc(a.work_order_no)}</b><small>${sub}</small></span><em class="rp-tg">${tag}${q}</em><i>›</i></button>`;
  }).join("") || `<p class="hb-line">${t("home_no_wo")}</p>`)
    + (later ? `<button type="button" class="run-more" id="btnWoAll">${Home.allWo ? t("hb_only_today") : t("hb_later", { n: later })} ›</button>` : "")
    + (Home.data.woDone ? `<p class="muted" style="font-size:14px;margin:8px 0 0">${t("as_done_hidden", { n: Home.data.woDone })}</p>` : "");
  if (later) $("#btnWoAll").onclick = () => { Home.allWo = !Home.allWo; Home.paintWos(); };
  $$("#homeWo [data-wo]").forEach((b) => (b.onclick = () => Report.pick(b.dataset.wo, b.dataset.st)));
};

// ============================================================
//  主管兩塊：需要您處理的事、現場現在的狀況（都是真資料，每 3 分鐘更新）
// ============================================================
const hbMin = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)), h = Math.floor(m / 60); return h ? t("hb_hm", { h, m: m % 60 }) : t("hb_m", { m }); };
const hbMd = (d) => { const x = new Date(d); return x.getMonth() + 1 + "/" + x.getDate(); };

Home.loadBoss = async function () {
  const req = (Home._bq = (Home._bq || 0) + 1), today = Home.today;
  const ok = (q) => Promise.resolve(q).then((r) => (r && !r.error ? r.data || [] : null), () => null);     // null＝讀不到，要講出來，不能當成沒有事
  const [ap, red, rw, inc, late, ab, jobs, emps] = await Promise.all([
    ok(sb.from("appeals").select("created_at,red_ticket_id").eq("status", "待處理").order("created_at").limit(1000)),
    ok(sb.from("red_tickets").select("id,appeal_at").not("appeal_at", "is", null).is("decided_at", null).is("void_at", null).order("appeal_at")),
    ok(sb.from("rework_reports").select("work_order_no,created_at").is("decided_at", null).order("created_at")),
    ok(sb.from("incidents").select("category,created_at").eq("status", "待處理").order("created_at")),
    ok(sb.from("work_orders").select("work_order_no,customer,product_name,due_date,list_hidden_at").is("shipped_at", null).lt("due_date", today).order("due_date").limit(1000)),
    ok(sb.from("work_abnormals").select("*").is("ended_at", null).order("started_at")),
    ok(sb.from("jobs").select("id,employee_id,status,start_at,paused_at,paused_minutes,work_order_no,station,batch_id").in("status", ["running", "paused"]).order("start_at")),
    ok(sb.from("employees").select("id,name")),
  ]);
  const why = {}, pz = (jobs || []).filter((j) => j.status === "paused").map((j) => j.id);
  if (pz.length) ((await ok(sb.from("job_pauses").select("job_id,reason,created_at").in("job_id", pz).order("created_at"))) || []).forEach((x) => (why[x.job_id] = x.reason));
  if (req !== Home._bq || !App.ME) return;
  const nm = {}; (emps || []).forEach((e) => (nm[e.id] = e.name));
  // 紅單申訴會同時記在申訴和紅單上，只算一次
  const inAp = new Set((ap || []).map((x) => x.red_ticket_id).filter(Boolean));
  Home.boss = { ap, red: red && red.filter((r) => !inAp.has(r.id)), rw, inc, late: late && late.filter((w) => !w.list_hidden_at), ab, jobs, why, nm };
  Home.paintBoss();
};

Home.paintBoss = function () {
  const d = Home.boss;
  if (!d) return;
  const who = (id) => homeEsc(d.nm[id] || "?"), wait = (iso) => { const n = Math.floor((Date.now() - new Date(iso).getTime()) / 864e5); return n > 0 ? t("hb_wait", { n }) : t("hb_wait0"); };
  const few = (list, fn) => list.slice(0, 2).map(fn).join("、") + (list.length > 2 ? t("hb_etc") : "");
  const midnight = new Date(); midnight.setHours(0, 0, 0, 0);
  const old = [], seen = new Set();                    // 同一批合併報工只算一次
  (d.jobs || []).forEach((j) => { const k = j.employee_id + "|" + (j.batch_id || j.id); if (new Date(j.start_at) < midnight && !seen.has(k)) { seen.add(k); old.push(j); } });
  const open = (d.ab || []).filter((a) => !a.paused_at);
  const ROW = [
    ["ap", d.ap, "", "hb_do_ap", (l) => wait(l[0].created_at)],
    ["red", d.red, "", "hb_do_red", (l) => wait(l[0].appeal_at)],
    ["rw", d.rw, "", "hb_do_rw", (l) => few(l, (r) => homeEsc(r.work_order_no))],
    ["late", d.late, "bad", "hb_do_late", (l) => few(l, (w) => homeEsc([w.work_order_no, w.customer, w.product_name].filter(Boolean).join(" ")))],
    ["ab", d.ab && open, "bad", "hb_do_ab", (l) => few(l, (a) => `${who(a.employee_id)}：${homeEsc(Floor.catName(a.category))} ${hbMin(Date.now() - new Date(a.started_at) - Number(a.paused_minutes || 0) * 60000)}`)],
    ["inc", d.inc, "", "hb_do_inc", (l) => few(l, (r) => homeEsc(r.category || ""))],
    ["old", d.jobs && old, "bad", "hb_do_old", (l) => few(l, (j) => `${who(j.employee_id)}：${homeEsc(j.work_order_no)} ${homeEsc(stName(j.station))}（${t("hb_since", { d: hbMd(j.start_at) })}）`)],
  ];
  const need = { ap: "appeal", red: "appeal", rw: "appeal", inc: "incident" };          // 進不去的頁面就不列
  const mine = ROW.filter((r) => !need[r[0]] || App.can(need[r[0]], "v"));
  $("#hbDoCard h3").textContent = t(App.can("appeal") || App.can("incident") ? "hb_do" : "px_boss_do");
  const rows = mine.filter((r) => r[1] && r[1].length), broken = mine.some((r) => !r[1]);
  $("#hbDo").innerHTML = rows.map(([k, l, cls, title, sub]) => `<button type="button" class="hb-do" data-do="${k}"><span class="c ${cls}">${l.length}</span><span class="m"><b>${t(title)}</b><small>${sub(l)}</small></span><span class="go">${t(need[k] && !App.can(need[k]) ? "px_look" : "hb_go")} ›</span></button>`).join("")
    + (broken ? `<p class="hb-line">${t("hb_broken")}</p>` : rows.length ? "" : `<p class="hb-line">${t("hb_none")}</p>`);
  const go = { late: "ship", ab: "dashboard", inc: "incident", old: "jobs" };
  $$("#hbDo [data-do]").forEach((b) => (b.onclick = async () => {
    const k = b.dataset.do;
    if (k === "red" && !(window.Appeal1 && (await Appeal1.ready()))) return Floor.openReview();
    if (!go[k]) { Appeals.tab = "pending"; return App.go("appeals"); }
    if (k === "late") { Cal.lateOpen = true; return App.go("cal"); }
    Admin.tab = go[k]; App.go("admin");
  }));

  if (!d.jobs) { $("#hbNow").innerHTML = `<p class="hb-line">${t("hb_broken")}</p>`; return; }
  // 一個人一列：異常 > 進行中 > 暫停
  const P = {}, now = Date.now();
  d.jobs.forEach((j) => { (P[j.employee_id] = P[j.employee_id] || { js: [] }).js.push(j); });
  open.forEach((a) => { (P[a.employee_id] = P[a.employee_id] || { js: [] }).ab = a; });
  const list = Object.entries(P).map(([id, p]) => {
    const j = p.js.find((x) => x.status === "running") || p.js[0], n = new Set(p.js.map((x) => x.batch_id || x.id)).size;
    return { id, ab: p.ab, j, n, st: p.ab ? 0 : j.status === "running" ? 1 : 2 };
  }).sort((x, y) => x.st - y.st || (x.j && y.j ? new Date(x.j.start_at) - new Date(y.j.start_at) : 0));
  const cnt = [0, 1, 2].map((k) => list.filter((x) => x.st === k).length);
  const wos = new Set(d.jobs.filter((j) => j.status === "running").map((j) => j.work_order_no)).size;
  const tag = (x) => x.st === 0 ? `<span class="s ab"><i class="ico">⚠</i>${homeEsc(Floor.catName(x.ab.category))} ${hbMin(now - new Date(x.ab.started_at) - Number(x.ab.paused_minutes || 0) * 60000)}</span>`
    : x.st === 1 ? `<span class="s"><i class="ico"></i>${t("status_running")} ${hbMin(now - new Date(x.j.start_at) - Number(x.j.paused_minutes || 0) * 60000)}</span>`
    : `<span class="s off"><i class="ico p"></i>${t("hb_pz")}${d.why[x.j.id] && d.why[x.j.id] !== "暫停" ? "：" + homeEsc(Report.whyName(d.why[x.j.id])) : ""} ${x.j.paused_at ? hbMin(now - new Date(x.j.paused_at)) : ""}</span>`;
  const TOP = 8;
  $("#hbNow").innerHTML = !list.length ? `<p class="hb-line">${t("hb_nobody")}</p>` : `<div class="hb-now">
      <div><b>${cnt[1]}</b><span>${t("hb_c_run")}</span></div><div><b${cnt[0] ? ' style="color:var(--bad)"' : ""}>${cnt[0]}</b><span>${t("hb_c_ab")}</span></div>
      <div><b>${cnt[2]}</b><span>${t("hb_c_pz")}</span></div><div><b>${wos}</b><span>${t("hb_c_wo")}</span></div></div>`
    + (Home.allNow ? list : list.slice(0, TOP)).map((x) => `<div class="hb-p"><span>${who(x.id)}　<span class="muted">${x.j ? homeEsc(x.j.work_order_no) + " " + homeEsc(stName(x.j.station)) : homeEsc(x.ab.work_order_no || "")}${x.n > 1 ? " " + t("hb_plus", { n: x.n - 1 }) : ""}</span></span>${tag(x)}</div>`).join("")
    + (list.length > TOP ? `<button type="button" class="run-more" id="hbNowAll">${Home.allNow ? t("hb_fold") : t("hb_more_ppl", { n: list.length - TOP })} ›</button>` : "");
  if ($("#hbNowAll")) $("#hbNowAll").onclick = () => { Home.allNow = !Home.allNow; Home.paintBoss(); };
};
const homeBossTick = () => { if (!document.hidden && App.can("dash", "v") && App.activeView === "home" && Home.today) Home.loadBoss(); };
setInterval(homeBossTick, 180000);
document.addEventListener("visibilitychange", homeBossTick);

Home.paintTodos = function () {
  const box = $("#homeTodo");
  const list = Home.data.todos;
  const total = Home.data.todoTotal || 0;
  const more = total > list.length
    ? `<p class="muted" style="font-size:14px;margin:10px 0 0">${t("home_todo_more", { n: total - list.length })}</p>` : "";
  if (!list.length) { box.innerHTML = `<p class="hb-line">${t("hb_no_todo")}</p>`; return; }
  box.innerHTML = list.map((r) => {
    const tag = r.when === "over"
      ? `<span class="badge err">${t("home_overdue")} ${r.due_date}</span>`
      : r.when === "today" ? `<span class="badge go">${t("home_today")}</span>`
      : r.when === "future" ? `<span class="badge mute">📅 ${r.due_date}</span>` : "";
    return `<div class="home-todo">
      <span class="home-pri" style="background:${Todo.priColor(r.priority)}">${r.priority}</span>
      <span class="home-todo-txt">${homeEsc(r.content)}</span>
      <span class="home-todo-tag">${tag}<span class="muted" style="font-size:14px">${Number(r.progress) || 0}%</span></span>
      <button class="btn small" data-done="${r.id}">${t("home_mark_done")}</button>
    </div>`;
  }).join("") + more;

  $$("#homeTodo button[data-done]").forEach((b) => {
    b.onclick = async () => {
      const { error } = await sb.from("todos").update({ progress: 100, done: true }).eq("id", b.dataset.done);
      if (error) return toast(friendlyErr(error), "err");
      toast(t("ok"), "ok");
      await Home.loadTodos();
      Home.paint();
    };
  });
};
