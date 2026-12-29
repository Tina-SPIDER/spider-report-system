// ============================================================
//  主管後台：員工管理 / 工單匯入 / 製程分數表 / 全員總覽
// ============================================================
window.Admin = { tab: "dashboard" };

// 各角色能進的後台分頁：主管全部；組長多了計分比例（只能存草稿）；
// 員工也能「看」指派、紀錄、異常、四個看板——但只能看，操作按鈕不會出現。
Admin.TABS = {
  "主管": null,   // null＝全部
  // 即時看板、機台使用率、站別回報要讀全廠的報工，員工只讀得到自己的 → 數字一定是錯的，不給看
  "組長": ["progress", "os", "load", "assign", "jobs", "incident", "scoreplan"],
  "員工": ["progress", "os", "load", "assign", "jobs", "incident"],
};
Admin.canTab = function (tab) {
  if (!App.ME || !(App.ME.role in Admin.TABS)) return false;
  const allow = Admin.TABS[App.ME.role];
  return !allow || allow.includes(tab);
};

Admin.render = function () {
  if (!App.ME || !(App.ME.role in Admin.TABS)) return;
  if (!Admin.canTab(Admin.tab)) Admin.tab = (Admin.TABS[App.ME.role] || ["dashboard"])[0];
  // 離開看板就停掉自動更新
  if (Admin.dashTimer) { clearInterval(Admin.dashTimer); Admin.dashTimer = null; }
  $$("#adminTabs button").forEach((b) => {
    b.classList.toggle("hide", !Admin.canTab(b.dataset.atab));
    b.onclick = () => { Admin.tab = b.dataset.atab; Admin.render(); };
    b.classList.toggle("active", b.dataset.atab === Admin.tab);
  });
  $$(".admin-pane").forEach((p) => p.classList.toggle("hide", p.id !== "pane-" + Admin.tab));

  if (Admin.tab === "dashboard") Admin.initDashboard();
  else if (Admin.tab === "machine") Admin.initMachine();
  else if (Admin.tab === "progress") Admin.initProgress();
  else if (Admin.tab === "assign") Admin.initAssign();
  else if (Admin.tab === "jobs") Admin.initJobs();
  else if (Admin.tab === "incident") Admin.loadIncidents();
  else if (Admin.tab === "todos") Admin.loadTodos();
  else if (Admin.tab === "machmgr") Admin.initMachMgr();
  else if (Admin.tab === "emp") Admin.loadEmployees();
  else if (Admin.tab === "wo") Admin.initWoImport();
  else if (Admin.tab === "rules") Admin.loadRules();
  else if (Admin.tab === "overview") Admin.loadOverview();
  else if (Admin.tab === "load") Admin.initLoad();
  else if (Admin.tab === "ship") Admin.initShip();
  else if (Admin.tab === "streport") Admin.initStReport();
  else if (Admin.tab === "os") Admin.initOs();
  else if (Admin.tab === "audit") Admin.initAudit();
  else if (Admin.tab === "ot") Admin.initOvertime();
  else if (Admin.tab === "grade") Admin.initGrade();
  else if (Admin.tab === "download") Admin.initDownload();
  else if (Admin.tab === "scoreplan") ScorePlan.render();
};

// ---------- 人員負荷 ----------
// 誰手上還有多少工作、做不做得完。
// 負荷 = 未完成指派的「剩餘顆數 × 每顆預估工時」，
// 可用 = 期間內工作天數 × 每日可用分鐘。
Admin.initLoad = function () {
  const sync = () => {
    const c = $("#ldRange").value === "custom";
    $("#ldFrom").classList.toggle("hide", !c);
    $("#ldTo").classList.toggle("hide", !c);
  };
  $("#ldRange").onchange = () => { sync(); Admin.loadLoad(); };
  $("#btnLdQuery").onclick = Admin.loadLoad;
  $("#ldPerDay").onchange = Admin.loadLoad;
  $("#ldSkipWeekend").onchange = Admin.loadLoad;
  if (!$("#ldFrom").value) {
    const n = new Date();
    $("#ldFrom").value = fmtDate(n);
    $("#ldTo").value = fmtDate(new Date(n.getFullYear(), n.getMonth(), n.getDate() + 6));
  }
  sync();
  Admin.loadLoad();
};

Admin.loadRange = function () {
  const mode = $("#ldRange").value;
  const t0 = new Date(); t0.setHours(0, 0, 0, 0);
  if (mode === "today") return { s: t0, e: t0 };
  if (mode === "custom") {
    return { s: new Date($("#ldFrom").value + "T00:00:00"), e: new Date($("#ldTo").value + "T00:00:00") };
  }
  const sun = new Date(t0); sun.setDate(sun.getDate() - sun.getDay());
  if (mode === "next") { sun.setDate(sun.getDate() + 7); }
  const sat = new Date(sun); sat.setDate(sat.getDate() + 6);
  return { s: sun, e: sat };
};

Admin.workDays = function (s, e, skipWeekend) {
  let n = 0;
  for (const d = new Date(s); d <= e; d.setDate(d.getDate() + 1)) {
    if (skipWeekend && (d.getDay() === 0 || d.getDay() === 6)) continue;
    n++;
  }
  return n;
};

Admin.loadLoad = async function () {
  const { s, e } = Admin.loadRange();
  if (!(s instanceof Date) || isNaN(s) || isNaN(e)) return;
  const perDay = Math.max(1, Number($("#ldPerDay").value) || 480);
  const days = Admin.workDays(s, e, $("#ldSkipWeekend").checked);
  const avail = perDay * days;
  const sKey = fmtDate(s), eKey = fmtDate(e);

  // 指派和進行中走資料庫函式（v149）：員工直接讀只有自己的，數字會錯。主管在函式還沒裝時照舊直接讀
  const [{ data: emps }, ld] = await Promise.all([
    sb.from("employees").select("id,name,team").eq("active", true).in("role", ["員工", "組長"]).order("name"),
    sb.rpc("load_data"),
  ]);
  let assigns, runJobs;
  if (!ld.error && ld.data) { assigns = ld.data.assigns; runJobs = ld.data.running; }
  else if (!App.isBoss()) return toast(friendlyErr(ld.error), "err");
  else [assigns, runJobs] = (await Promise.all([
    sb.from("assignments").select("employee_id,work_order_no,station,due_date"),
    sb.from("jobs").select("work_order_no,station,machine,start_at,status,employee_id").in("status", ["running", "paused"]),
  ])).map((r) => r.data);
  const staff = emps || [];
  // 期間內或沒排日期的指派都算進來（沒排日期＝隨時可能要做）
  const gone = await App.shippedSet((assigns || []).map((a) => a.work_order_no));
  const asg = (assigns || []).filter((a) => (!a.due_date || (a.due_date >= sKey && a.due_date <= eKey)) && !gone.has(a.work_order_no));
  const nos = [...new Set(asg.map((a) => a.work_order_no))];

  // 進行中的報工要全抓，不能只看「有被指派的工單」——
  // 員工自己輸入工單號開工的很常見，只看指派會漏掉
  const running = runJobs || [];
  const allNos = [...new Set(nos.concat(running.map((j) => j.work_order_no)))];

  let wos = [], routes = [], jobs = [];
  if (allNos.length) {
    let r;
    try { r = await Promise.all([
      App.fetchIn(allNos, (part) => sb.from("work_orders").select("work_order_no,sku,qty,customer,product_name,due_date").in("work_order_no", part).order("work_order_no")),
      App.fetchIn(allNos, (part) => sb.from("work_order_routes").select("work_order_no,seq,station,station_type,std_minutes").in("work_order_no", part).order("work_order_no").order("seq")),
      App.doneJobs(allNos),
    ]); } catch (err) { return toast(friendlyErr(err), "err"); }
    [wos, routes, jobs] = r;
    if (jobs.failed) return toast(t("err_network"), "err");      // 沒抓齊就不要算出錯的數字
  }
  const woMap = {}; wos.forEach((w) => (woMap[w.work_order_no] = w));
  const routeMap = {}; routes.forEach((r) => { (routeMap[r.work_order_no] = routeMap[r.work_order_no] || []).push(r); });
  const stdOf = {}; routes.forEach((r) => { stdOf[r.work_order_no + "|" + r.station] = Number(r.std_minutes) || 0; });

  // 每顆預估工時：同貨編同站的實際中位數 → ERP 工時 → 全廠同站中位數
  const bySkuSt = {}, bySt = {}, doneQty = {}, runByEmp = {};
  jobs.forEach((j) => {
    const w = woMap[j.work_order_no] || {};
    doneQty[j.work_order_no + "|" + j.station] = (doneQty[j.work_order_no + "|" + j.station] || 0) + (Number(j.qty) || 0);
    const mins = App.jobMin(j);
    if (isFinite(mins) && mins > 0) {
      const per = mins / Math.max(1, Number(j.qty) || 1);
      if (per > 0 && per <= 480) {
        if (w.sku) (bySkuSt[w.sku + "|" + j.station] = bySkuSt[w.sku + "|" + j.station] || []).push(per);
        (bySt[j.station] = bySt[j.station] || []).push(per);
      }
    }
  });
  running.forEach((j) => { (runByEmp[j.employee_id] = runByEmp[j.employee_id] || []).push(j); });
  const med = (arr) => {
    if (!arr || !arr.length) return null;
    const a = [...arr].sort((x, y) => x - y); const m = Math.floor(a.length / 2);
    return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
  };
  let noEst = 0;
  const estPer = (wo, station) => {
    const w = woMap[wo] || {};
    const v1 = w.sku ? med(bySkuSt[w.sku + "|" + station]) : null;
    if (v1) return v1;
    const v2 = stdOf[wo + "|" + station];
    if (v2 > 0) return v2;
    const v3 = med(bySt[station]);
    if (v3) return v3;
    noEst++; return 0;
  };

  // 每筆指派還剩多少工時
  const loadOf = (a) => {
    const w = woMap[a.work_order_no] || {};
    const total = Number(w.qty);
    const hasTotal = isFinite(total) && total > 0;
    const targets = a.station
      ? [a.station]
      : (routeMap[a.work_order_no] || []).filter((r) => r.station_type !== "加工戶").map((r) => r.station);
    let mins = 0, open = 0;
    const items = [];
    targets.forEach((st) => {
      const done = doneQty[a.work_order_no + "|" + st] || 0;
      const left = hasTotal ? Math.max(0, total - done) : (done > 0 ? 0 : 1);
      if (left > 0) {
        open++;
        const m = estPer(a.work_order_no, st) * left;
        mins += m;
        items.push({ wo: a.work_order_no, customer: w.customer, product_name: w.product_name,
          station: st, left, total: hasTotal ? total : null, mins: Math.round(m),
          due: w.due_date,        // 客戶交期
          plan: a.due_date });    // 主管排的製作日期
      }
    });
    return { mins, open, items };
  };

  const rows = staff.map((emp) => {
    const mine = asg.filter((a) => a.employee_id === emp.id);
    let mins = 0, cnt = 0;
    const items = [];
    mine.forEach((a) => {
      const l = loadOf(a);
      if (l.open > 0) { mins += l.mins; cnt++; items.push(...l.items); }
    });
    // 依客戶交期排序（急的在前），沒交期的排最後；同交期再看工時多寡
    items.sort((x, y) =>
      String(x.due || "9999").localeCompare(String(y.due || "9999")) || (y.mins - x.mins));
    const runs = (runByEmp[emp.id] || []).map((j) => {
      const w = woMap[j.work_order_no] || {};
      return { ...j, customer: w.customer, product_name: w.product_name, due: w.due_date };
    });
    return { ...emp, mins: Math.round(mins), cnt, items, runs };
  }).sort((a, b) => b.mins - a.mins);

  // 沒派給任何人的（有交期落在期間內）
  const assigned = new Set(asg.map((a) => a.work_order_no));
  const unNos = wos.filter((w) => !assigned.has(w.work_order_no)).map((w) => w.work_order_no);
  let unMins = 0;
  unNos.forEach((no) => { const l = loadOf({ work_order_no: no, station: "" }); unMins += l.mins; });

  $("#ldInfo").innerHTML = t("ld_info", { from: sKey, to: eKey, d: days, m: avail });
  $("#ldNote").innerHTML = t("ld_note") + (noEst ? "　" + t("ld_no_est", { n: noEst }) : "");

  if (!rows.length) { $("#ldTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }
  const head = `<tr><th>${t("name")}</th><th>${t("team")}</th>
    <th class="r">${t("status_running")}</th><th class="r">${t("ld_open")}</th>
    <th class="r">${t("ld_need")}</th><th class="r">${t("ld_avail")}</th>
    <th class="r">${t("ld_pct")}</th><th style="min-width:180px">${t("ld_bar")}</th></tr>`;
  const body = rows.map((r) => {
    const pct = avail > 0 ? r.mins / avail * 100 : 0;
    const over = Math.max(0, r.mins - avail);
    const col = pct > 100 ? "var(--err)" : pct >= 85 ? "var(--warn)" : "var(--go)";
    // 超載時：前 100% 用琥珀，超出的部分用深紅疊在後面，100% 位置畫白線
    const w1 = Math.min(100, pct);
    const w2 = pct > 100 ? Math.min(60, pct - 100) : 0;   // 超出的部分最多再畫 60%，免得撐爆版面
    const bar = `<div class="ld-bar"><div class="ld-fill" style="width:${w1}%;background:${pct > 100 ? "var(--warn)" : col}"></div>
      ${w2 ? `<div class="ld-over" style="width:${w2}%"></div>` : ""}<div class="ld-line"></div></div>`;
    const pctCell = `<strong style="color:${col}">${pct.toFixed(0)}%</strong>` +
      (over > 0 ? `<br><small style="color:var(--err)">${t("ld_over", { n: over, h: (over / 60).toFixed(1) })}</small>` : "");
    // 數字可以點開，直接看是哪幾張單——只看 125% 沒辦法決定要移走什麼
    const runBtn = r.runs.length
      ? `<button class="ld-link" data-emp="${r.id}" data-kind="run">${r.runs.length}</button>` : "";
    const openBtn = r.cnt
      ? `<button class="ld-link" data-emp="${r.id}" data-kind="open">${r.cnt}</button>` : "";
    return `<tr><td>${esc(r.name)}</td><td>${esc(r.team)}</td>
      <td class="r">${runBtn}</td><td class="r">${openBtn}</td>
      <td class="r">${r.mins || ""}</td><td class="r">${avail}</td>
      <td class="r" style="white-space:nowrap">${pctCell}</td><td>${bar}</td></tr>
      <tr class="ld-detail hide" data-for="${r.id}"><td colspan="8"><div class="ld-box"></div></td></tr>`;
  }).join("");
  const unRow = unMins > 0
    ? `<tr class="warn-row"><td colspan="4"><strong>${t("ld_unassigned")}</strong></td>
       <td class="r"><strong>${Math.round(unMins)}</strong></td><td colspan="3">${t("ld_unassigned_hint", { n: unNos.length })}</td></tr>` : "";
  $("#ldTable").innerHTML = `<table>${head}${body}${unRow}</table>`;

  // 交期：過了今天標紅、7 天內標琥珀，一眼看出哪張最急
  const today = fmtDate(new Date());
  const soon = fmtDate(new Date(Date.now() + 7 * 86400000));
  const dueCell = (d) => {
    if (!d) return `<span class="muted">—</span>`;
    if (d < today) return `<span class="badge err">${d}</span>`;
    if (d <= soon) return `<span class="badge warn">${d}</span>`;
    return d;
  };
  $$("#ldTable .ld-link").forEach((b) => {
    b.onclick = () => {
      const r = rows.find((x) => x.id === b.dataset.emp);
      const tr = document.querySelector(`#ldTable tr.ld-detail[data-for="${b.dataset.emp}"]`);
      const box = tr.querySelector(".ld-box");
      const same = tr.dataset.kind === b.dataset.kind && !tr.classList.contains("hide");
      if (same) { tr.classList.add("hide"); return; }        // 再點一次收起來
      tr.dataset.kind = b.dataset.kind;
      if (b.dataset.kind === "run") {
        box.innerHTML = `<div class="ld-t">${t("status_running")}</div>` + (r.runs.length
          ? `<table><tr><th>${t("wo_no")}</th><th>${t("customer")}</th><th>${t("product")}</th>
             <th>${t("station")}</th><th>${t("machine")}</th><th>${t("ld_due")}</th><th>${t("status")}</th></tr>` +
            r.runs.map((j) => `<tr><td>${esc(j.work_order_no)}</td><td>${esc(j.customer)}</td>
              <td>${esc(j.product_name)}</td><td>${esc(j.station)}</td><td>${esc(j.machine)}</td>
              <td>${dueCell(j.due)}</td>
              <td>${j.status === "paused" ? `<span class="badge warn">${t("status_paused")}</span>` : `<span class="badge go">${t("status_running")}</span>`}</td></tr>`).join("") +
            `</table>` : `<p class="muted">${t("no_data")}</p>`);
      } else {
        box.innerHTML = `<div class="ld-t">${t("ld_open")}</div>` + (r.items.length
          ? `<table><tr><th>${t("wo_no")}</th><th>${t("customer")}</th><th>${t("product")}</th>
             <th>${t("station")}</th><th class="r">${t("ld_left")}</th><th class="r">${t("ld_need")}</th>
             <th>${t("ld_due")}</th><th>${t("due_date")}</th></tr>` +
            r.items.map((it) => `<tr><td>${esc(it.wo)}</td><td>${esc(it.customer)}</td>
              <td>${esc(it.product_name)}</td><td>${esc(it.station)}</td>
              <td class="r">${it.left}${it.total ? ` / ${it.total}` : ""}</td>
              <td class="r">${it.mins}</td>
              <td>${dueCell(it.due)}</td><td>${it.plan || ""}</td></tr>`).join("") +
            `</table>` : `<p class="muted">${t("no_data")}</p>`);
      }
      tr.classList.remove("hide");
    };
  });
};

// ---------- 工單給分（主管）----------
// 分數綁在「貨編」上：同貨編的工單共用一個總分，之後開新單自動沿用。
// 已接真的資料庫：寫入走 set_sku_score RPC，權限檢查在資料庫端。
// ⚠️ 完全取代舊的 10 分制——沒給分的貨編報工會記「待設定」0 分，
//    補給分後在這頁按「重算待設定」補回。
Admin.initGrade = function () {
  $("#btnGdQuery").onclick = Admin.loadGrade;
  $("#gdFilter").onchange = Admin.loadGrade;
  $("#gdSearch").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); Admin.loadGrade(); } };
  // 打完字自動查（跟報工頁同一套：停 600ms 才查，不會每個字打一次資料庫）
  $("#gdSearch").oninput = () => {
    clearTimeout(Admin._gdT);
    Admin._gdT = setTimeout(() => Admin.loadGrade(), 600);
  };
  $("#btnGdRecompute").onclick = Admin.recomputeSku;
  Admin.loadGrade();
};

Admin.recomputeSku = async function () {
  const { data, error } = await sb.rpc("recompute_sku_pending");
  if (error) return toast(rpcErr(error), "err");
  toast(t("gd_recomputed", { n: data || 0 }), "ok");
};

Admin.loadGrade = async function () {
  const q = $("#gdSearch").value.trim();
  const mode = $("#gdFilter").value || "all";
  let sel = sb.from("work_orders")
    .select("work_order_no,sku,product_name,material_body,material_second,surface_treatment,customer,qty,due_date");
  if (q) {
    const safe = q.replace(/[,()*]/g, " ").trim();
    sel = sel.or(`work_order_no.ilike.%${safe}%,sku.ilike.%${safe}%,customer.ilike.%${safe}%,product_name.ilike.%${safe}%`);
  }
  const { data, error } = await sel.order("work_order_no", { ascending: false }).limit(400);
  if (error) return toast(t("err") + ": " + error.message, "err");
  let rows = data || [];

  // 同貨編的材質不一致時要警告——材質差很多，分數綁貨編就會不準
  const bySku = {};
  rows.forEach((w) => { (bySku[w.sku] = bySku[w.sku] || []).push(w); });
  const mixed = new Set();
  Object.entries(bySku).forEach(([sku, list]) => {
    const mats = new Set(list.map((x) => (x.material_body || "").trim()).filter(Boolean));
    if (mats.size > 1) mixed.add(sku);
  });

  // 從資料庫載入這批貨編的總分
  await ScorePlan.db.loadFor(Object.keys(bySku));

  if (mode === "none") rows = rows.filter((w) => !ScorePlan.db.total(w.sku));
  else if (mode === "has") rows = rows.filter((w) => ScorePlan.db.total(w.sku));
  $("#gdCount").textContent = t("jobs_total", { n: rows.length });
  Admin._gdMixed = mixed;

  const box = $("#gdTable");
  if (!rows.length) { box.innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }
  const head = `<tr><th>${t("wo_no")}</th><th>${t("sku")}</th><th>${t("product")}</th>
    <th>${t("gd_material")}</th><th>${t("customer")}</th><th class="r">${t("wo_qty")}</th>
    <th class="r">${t("gd_total")}</th><th>${t("actions")}</th></tr>`;
  const body = rows.map((w) => {
    const rec = ScorePlan.db.total(w.sku);
    const mat = [w.material_body, w.material_second, w.surface_treatment].filter(Boolean).join(" / ");
    const warn = mixed.has(w.sku) ? ` <span class="badge err" title="${t("gd_mixed_tip")}">⚠ ${t("gd_mixed")}</span>` : "";
    const info = rec ? `<div class="job-sub">${t("gd_at", { at: rec.at })}</div>` : "";
    return `<tr data-sku="${esc(w.sku)}" data-wo="${esc(w.work_order_no)}">
      <td>${esc(w.work_order_no)}</td>
      <td>${esc(w.sku)}${warn}</td>
      <td>${esc(w.product_name)}</td>
      <td class="muted" style="font-size:14px">${esc(mat) || "—"}</td>
      <td>${esc(w.customer)}</td><td class="r">${w.qty != null ? w.qty : ""}</td>
      <td class="r"><input type="number" class="cell r" min="0" step="0.5" style="max-width:90px"
        value="${rec ? rec.score : ""}" data-gd="${esc(w.sku)}">${info}</td>
      <td style="white-space:nowrap">
        <button class="btn small go" data-save="${esc(w.sku)}">${t("save")}</button>
        <button class="btn small primary" data-ratio="${esc(w.sku)}">${t("gd_ratio")}</button>
        ${rec ? `<button class="btn small danger" data-clr="${esc(w.sku)}">${t("act_delete")}</button>` : ""}
      </td></tr>`;
  }).join("");
  box.innerHTML = `<table>${head}${body}</table>`;

  $$("#gdTable button[data-save]").forEach((b) => {
    b.onclick = async () => {
      const sku = b.dataset.save;
      const tr = b.closest("tr");
      const v = tr.querySelector(`input[data-gd]`).value.trim();
      if (v === "" || !isFinite(Number(v)) || Number(v) < 0) return toast(t("gd_need_score"), "err");
      const { error } = await sb.rpc("set_sku_score", { p_sku: sku, p_score: Number(v) });
      if (error) return toast(rpcErr(error), "err");
      const n = (bySku[sku] || []).length;
      toast(t("gd_saved", { sku, n }), "ok");
      Admin.loadGrade();
    };
  });
  $$("#gdTable button[data-clr]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t("gd_clear_ask"))) return;
      const { error } = await sb.rpc("set_sku_score", { p_sku: b.dataset.clr, p_score: null });
      if (error) return toast(rpcErr(error), "err");
      toast(t("saved_del"), "ok");
      Admin.loadGrade();
    };
  });
  // 「比例」→ 直接跳到計分比例頁並打開這個貨編（不用自己去找）
  $$("#gdTable button[data-ratio]").forEach((b) => {
    b.onclick = () => {
      ScorePlan._pendingOpen = b.dataset.ratio;
      Admin.tab = "scoreplan";
      App.go("admin");
    };
  });
};

// ---------- 出貨確認 ----------
// 最後一站做滿數量只代表「可以出貨」，不代表真的出了（可能等客戶通知、等湊整批），
// 所以要主管按確認才算數。日期預設帶最後一站的完成日，可以改。
Admin.initShip = function () {
  $("#btnShQuery").onclick = Admin.loadShip;
  $("#shFilter").onchange = Admin.loadShip;
  Admin.loadShip();
};

Object.assign(window.I18N.zh, { ship_ask: "確定 {wo} 在 {d} 出貨？", ship_ask_not: "⚠ 系統看到最後一站還沒做完。\n" });
Object.assign(window.I18N.vi, { ship_ask: "Xác nhận {wo} xuất hàng ngày {d}?", ship_ask_not: "⚠ Hệ thống thấy công đoạn cuối chưa xong.\n" });

Admin.loadShip = async function () {
  const req = (Admin._shReq = (Admin._shReq || 0) + 1);
  const mode = $("#shFilter").value || "ready";
  const box = $("#shTable");

  // shipped_at 欄位還沒建的話，整頁改成提示而不是壞掉
  let probe = await sb.from("work_orders").select("shipped_at").limit(1);
  if (probe.error) {
    $("#shCount").textContent = "";
    box.innerHTML = `<p class="proto-note">${t("ship_no_col")}</p>`;
    return;
  }

  const all = [];
  let cols = "*";
  for (let i = 0; ; i += 1000) {
    const { data, error } = await sb.from("work_orders").select(cols)
      .order("work_order_no", { ascending: false }).range(i, i + 999);
    if (error) return toast(t("err") + ": " + error.message, "err");
    all.push(...(data || []));
    if ((data || []).length < 1000) break;
  }

  if (mode === "shipped") {
    const rows = all.filter((w) => w.shipped_at && !w.rework_of)
      .sort((a, b) => String(b.shipped_at).localeCompare(String(a.shipped_at)));
    return Admin.paintShip(rows, {}, true);
  }

  // 未出貨的工單，判斷「最後一站是否做滿」
  const rwOf = {};
  all.forEach((w) => { if (w.rework_of && w.rework_state !== "void") rwOf[w.work_order_no] = w.rework_of; });
  const pend = all.filter((w) => !w.shipped_at && !w.list_hidden_at && !w.rework_of);   // 收起的舊單不列在待出貨
  const nos = pend.map((w) => w.work_order_no);
  const ready = {};
  let routes, jobs;
  try {
    [routes, jobs] = await Promise.all([
      App.fetchIn(nos, (part) => sb.from("work_order_routes").select("*").in("work_order_no", part).order("work_order_no").order("seq")),
      App.fetchIn(nos.concat(Object.keys(rwOf).filter((k) => nos.includes(rwOf[k]))), (part) => sb.from("jobs").select("work_order_no,station,route_seq,qty,end_at").eq("status", "done").in("work_order_no", part).order("id")),
    ]);
  } catch (err) { return toast(friendlyErr(err), "err"); }
  if (req !== Admin._shReq) return;          // 期間又切了篩選
  const lastOf = {}, firstSeq = {};
  routes.forEach((r) => {
    const cur = lastOf[r.work_order_no], k = r.work_order_no + "|" + r.station;
    if (!cur || Number(r.seq) > Number(cur.seq)) lastOf[r.work_order_no] = r;
    if (firstSeq[k] == null || Number(r.seq) < Number(firstSeq[k])) firstSeq[k] = r.seq;
  });
  // 同一站名可能有好幾道：有記第幾道的算那一道，舊資料沒記的算第一道
  const dq = {}, da = {};
  jobs.forEach((j) => {
    const no = rwOf[j.work_order_no] || j.work_order_no;
    const seq = j.route_seq != null && j.route_seq !== "" ? j.route_seq : firstSeq[no + "|" + j.station];
    if (seq == null) return;
    const k = no + "|" + seq;
    dq[k] = (dq[k] || 0) + (Number(j.qty) || 0);
    if (!da[k] || new Date(j.end_at) > new Date(da[k])) da[k] = j.end_at;
  });
  pend.forEach((w) => {
    const last = lastOf[w.work_order_no];
    if (!last) return;
    const k = w.work_order_no + "|" + last.seq, no = w.work_order_no;
    if (last.closed_at) { ready[no] = { station: last.station, at: da[k] || last.closed_at, done: dq[k] }; return; }      // 手動關站＝做完了
    if (last.station_type === "加工戶") {                                                                                  // 最後一站是委外：看有沒有回廠
      if (last.back_at) ready[no] = { station: last.station, at: last.back_at, done: last.back_qty };
      return;
    }
    if (!(k in dq)) return;
    const total = Number(w.qty);
    if ((isFinite(total) && total > 0) ? dq[k] >= total : true) ready[no] = { station: last.station, at: da[k], done: dq[k] };
  });

  const rows = mode === "ready" ? pend.filter((w) => ready[w.work_order_no]) : pend;
  Admin.paintShip(rows, ready, false);
};

Admin.paintShip = function (rows, ready, isShipped) {
  $("#shCount").textContent = t("jobs_total", { n: rows.length });
  const box = $("#shTable");
  if (!rows.length) { box.innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }
  const today = fmtDate(new Date());
  const head = `<tr><th>${t("wo_no")}</th><th>${t("customer")}</th><th>${t("product")}</th>
    <th class="r">${t("wo_qty")}</th><th>${t("ship_due_orig")}</th><th>${t("ship_due_new")}</th><th>${t("ship_last")}</th><th>${t("ship_done_at")}</th>
    <th>${t("status")}</th><th>${t("actions")}</th></tr>`;
  const body = rows.map((w) => {
    const rd = (ready || {})[w.work_order_no];
    const doneAt = rd && rd.at ? fmtDate(rd.at) : "";
    const orig = w.due_date_original || w.due_date || "";
    const hit = w.shipped_at && orig
      ? (w.shipped_at <= orig ? ` <span class="badge go">${t("pg_ontime")}</span>` : ` <span class="badge err">${t("pg_late")}</span>`) : "";
    const changed = w.due_changed_at
      ? `<span title="${String(w.due_change_reason || "").replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}">${w.due_date}</span>` : "";
    const badge = w.shipped_at
      ? `<span class="badge go">${t("ship_done")} ${w.shipped_at}</span>${hit}`
      : rd ? `<span class="badge warn">${t("ship_ready")}</span>`
      : `<span class="badge mute">${t("ship_making")}</span>`;
    const act = w.shipped_at
      ? `<button class="btn small danger" data-unship="${esc(w.work_order_no)}">${t("ship_cancel")}</button>`
      : `<span class="row" style="gap:6px;flex-wrap:nowrap">
           <input type="date" class="cell" value="${doneAt || today}" data-shd="${esc(w.work_order_no)}" style="width:150px">
           <button class="btn small go" data-ship="${esc(w.work_order_no)}">${t("ship_confirm")}</button></span>`;
    return `<tr><td>${esc(w.work_order_no)}</td><td>${esc(w.customer)}</td><td>${esc(w.product_name)}</td>
      <td class="r">${w.qty != null ? w.qty : ""}</td><td>${orig}</td><td>${changed}</td><td>${rd ? esc(rd.station) : ""}</td><td>${doneAt}</td>
      <td>${badge}</td><td>${act}</td></tr>`;
  }).join("");
  box.innerHTML = `<table>${head}${body}</table>`;

  $$("#shTable button[data-ship]").forEach((b) => {
    b.onclick = async () => {
      const wo = b.dataset.ship;
      const d = document.querySelector(`#shTable input[data-shd="${wo}"]`).value || fmtDate(new Date());
      if (!confirm(((ready || {})[wo] ? "" : t("ship_ask_not")) + t("ship_ask", { wo, d }))) return;
      b.disabled = true;
      const { error } = await sb.rpc("set_wo_shipped", { p_wo: wo, p_date: d });
      b.disabled = false;
      if (error) return toast(friendlyErr(error), "err");
      toast(t("ship_ok", { wo, d }), "ok");
      Admin.loadShip();
    };
  });
  $$("#shTable button[data-unship]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t("ship_cancel_ask"))) return;
      const { error } = await sb.rpc("set_wo_shipped", { p_wo: b.dataset.unship, p_date: null });
      if (error) return toast(friendlyErr(error), "err");
      toast(t("saved"), "ok");
      Admin.loadShip();
    };
  });
};

// ---------- 一鍵下載全部資料 ----------
// 把每張資料表各存成一個工作表，輸出單一 Excel 檔。
// 分頁抓完整，中途失敗就中止，不產生不完整的檔案。
Admin.DL_TABLES = ["employees", "stations", "machines", "work_orders", "work_order_routes",
  "jobs", "score_log", "assignments", "todos", "incidents"];
Admin.DL_PAGE = 1000;

Admin.initDownload = function () {
  $("#btnDownloadAll").onclick = Admin.downloadAll;
  $("#dlResult").innerHTML = "";
};

Admin.downloadAll = async function () {
  const btn = $("#btnDownloadAll");
  const label = btn.textContent;
  btn.disabled = true;
  const box = $("#dlResult");
  const done = [];
  try {
    const wb = XLSX.utils.book_new();
    for (const tbl of Admin.DL_TABLES) {
      const rows = [];
      for (let off = 0; ; off += Admin.DL_PAGE) {
        const { data, error } = await sb.from(tbl).select("*").range(off, off + Admin.DL_PAGE - 1);
        if (error) throw new Error(`${tbl}: ${error.message}`);
        const page = data || [];
        rows.push(...page);
        btn.textContent = t("dl_working", { tbl, n: rows.length });
        if (page.length < Admin.DL_PAGE) break;
      }
      // 欄位取所有列的聯集，避免某些列缺欄就漏掉整欄
      const cols = [];
      rows.forEach((r) => Object.keys(r).forEach((k) => { if (!cols.includes(k)) cols.push(k); }));
      const aoa = [cols.length ? cols : ["(no data)"]];
      rows.forEach((r) => aoa.push(cols.map((c) => {
        const v = r[c];
        return (v && typeof v === "object") ? JSON.stringify(v) : (v == null ? "" : v);
      })));
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), tbl.slice(0, 31));
      done.push({ tbl, n: rows.length });
      box.innerHTML = done.map((d) => `✓ ${d.tbl} — ${d.n} ${t("sp_rows")}`).join("<br>");
    }
    const total = done.reduce((a, b) => a + b.n, 0);
    // 全部 0 筆多半是登入過期／權限問題，寧可不給檔案也不要給空檔
    if (total === 0) throw new Error(t("dl_empty"));
    const stamp = new Date().toISOString().slice(0, 10);
    XLSX.writeFile(wb, `報工系統資料_${stamp}.xlsx`);
    box.innerHTML = done.map((d) => `✓ ${d.tbl} — ${d.n} ${t("sp_rows")}`).join("<br>")
      + `<br><strong>${t("dl_done", { n: total })}</strong>`;
    toast(t("dl_done", { n: total }), "ok");
  } catch (e) {
    box.innerHTML = `<span style="color:var(--err)">${t("dl_fail")}：${spEsc(e.message || e)}</span>`;
    toast(t("dl_fail"), "err");
  } finally {
    btn.disabled = false; btn.textContent = label;
  }
};

// ---------- 即時看板 ----------
Admin.initDashboard = function () {
  Admin.loadDashboard();
  // 不自動更新（省 Supabase 流量）：打開看板抓一次，之後主管按「重新整理」才抓
  $("#btnDashRefresh").onclick = Admin.loadDashboard;
};

// ---------- 機台使用率：改成可查日期區間的報表，不再每 20 秒自動刷新
//            （查詢中被刷掉篩選條件很干擾）。實作在檔案下方 Admin.initMachine。

// 稼動/品質報表：一列 = 一個機台（或工站）在某一天
// ⚠️ 性能P% 與 OEE% 需要「每顆標準工時」，停機主因需要暫停時記錄原因，
//    這兩項目前資料庫都沒有，所以顯示「—」而不是編一個數字出來。
Admin.loadMachine = async function () {
  const by = $("#mcBy").value || "machine";
  const from = $("#mcFrom").value, to = $("#mcTo").value;
  if (!from || !to) return;
  const plan = Math.max(1, Number($("#mcPlan").value) || 480);
  const toNext = new Date(to + "T00:00:00"); toNext.setDate(toNext.getDate() + 1);

  const req = (Admin._mcReq = (Admin._mcReq || 0) + 1);
  const fromIso = new Date(from + "T00:00:00").toISOString();      // 台灣時間 0 點起
  let data, batches = {};
  try {
    data = await App.fetchAll(() => sb.from("jobs")
      .select("id,machine,station,work_order_no,work_minutes,alloc_minutes,batch_id,paused_minutes,qty,scrap_qty,start_at,status")
      .eq("status", "done").gte("start_at", fromIso).lt("start_at", toNext.toISOString())
      .order("start_at", { ascending: false }).order("id"));
    // 合併報工：機台時間看「整批」，一批只算一次（幾張單、幾個人都一樣）
    (await App.fetchIn(data.map((j) => j.batch_id).filter(Boolean), (part) => sb.from("job_batches")
      .select("id,start_at,work_minutes,paused_minutes").in("id", part).order("id"))).forEach((b) => (batches[b.id] = b));
  } catch (error) { return toast(friendlyErr(error), "err"); }
  if (req !== Admin._mcReq) return;          // 期間又按了一次查詢

  // 依「對象 + 日期」彙總
  const m = new Map(), seenBatch = new Set();
  (data || []).forEach((j) => {
    const key0 = by === "machine" ? (j.machine || t("unspecified")) : (j.station || t("unspecified"));
    const day = fmtDate(j.start_at);
    const k = key0 + "|" + day;
    if (!m.has(k)) m.set(k, { name: key0, day, run: 0, paused: 0, good: 0, bad: 0, jobs: 0 });
    const x = m.get(k), b = j.batch_id && batches[j.batch_id];
    if (!b) { x.run += App.jobMin(j); x.paused += Number(j.paused_minutes) || 0; }
    else if (!seenBatch.has(b.id)) {
      seenBatch.add(b.id);
      x.run += Number(b.work_minutes) || 0;
      x.paused += Number(b.paused_minutes) || 0;
    }
    x.good += Number(j.qty) || 0;
    x.bad += Number(j.scrap_qty) || 0;
    x.jobs++;
  });
  let rows = [...m.values()].sort((a, b) => b.day.localeCompare(a.day) || a.name.localeCompare(b.name));

  // 停機主因：從 job_pauses 統計每個(對象,日期)出現最多次的原因。
  // 那張表還沒建時整段跳過，欄位就維持「—」。
  Admin._mcReasons = {};
  const idMap = {};
  (data || []).forEach((j) => (idMap[j.id] = (by === "machine" ? (j.machine || t("unspecified")) : (j.station || t("unspecified"))) + "|" + fmtDate(j.start_at)));
  const ids = Object.keys(idMap);
  if (ids.length) {
    // 用日期抓（一次塞幾千個編號網址會太長）；多抓 3 天，涵蓋跨日才結束的
    const pEnd = new Date(toNext); pEnd.setDate(pEnd.getDate() + 3);
    const ps = await App.fetchAll(() => sb.from("job_pauses").select("id,job_id,reason")
      .gte("created_at", fromIso).lt("created_at", pEnd.toISOString()).order("id")).catch(() => null);
    if (req !== Admin._mcReq) return;
    if (ps) {
      const tally = {};
      (ps || []).forEach((p) => {
        const k = idMap[p.job_id];
        if (!k) return;
        (tally[k] = tally[k] || {})[p.reason] = ((tally[k] || {})[p.reason] || 0) + 1;
      });
      Object.entries(tally).forEach(([k, obj]) => {
        Admin._mcReasons[k] = Object.entries(obj).sort((a, b) => b[1] - a[1])[0][0];
      });
    }
  }

  // 篩選下拉（保留目前選擇）
  const names = [...new Set(rows.map((r) => r.name))].sort();
  const pick = $("#mcPick");
  const keep = pick.value;
  pick.innerHTML = `<option value="">${by === "machine" ? t("mc_all_machine") : t("mc_all_station")}</option>` +
    names.map((n) => `<option value="${esc(n)}">${esc(n)}</option>`).join("");
  if (keep && names.includes(keep)) pick.value = keep;
  if (pick.value) rows = rows.filter((r) => r.name === pick.value);

  Admin._mcRows = rows;
  Admin._mcPlan = plan;
  $("#mcCount").textContent = t("jobs_total", { n: rows.length });
  $("#mcNote").innerHTML = t("mc_note");

  const now = new Date(); const p2 = (n) => String(n).padStart(2, "0");
  $("#machineTime").textContent = `${p2(now.getHours())}:${p2(now.getMinutes())}`;
  if (!rows.length) { $("#machineTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }

  const pctCell = (v) => {
    if (v == null) return `<td class="r muted">—</td>`;
    const c = v >= 85 ? "var(--go)" : v >= 70 ? "var(--warn)" : "var(--err)";
    return `<td class="r"><strong style="color:${c}">${v.toFixed(1)}%</strong></td>`;
  };
  const head = `<tr>
    <th>${by === "machine" ? t("machine") : t("station")}</th><th>${t("date")}</th>
    <th class="r">${t("mc_plan")}</th><th class="r">${t("mc_down")}</th><th class="r">${t("mc_paused")}</th>
    <th class="r">${t("mc_run")}</th>
    <th class="r">${t("mc_good")}</th><th class="r">${t("mc_bad")}</th><th class="r">${t("mc_out")}</th>
    <th>${t("mc_reason")}</th>
    <th class="r">${t("mc_a")}</th><th class="r">${t("mc_p")}</th><th class="r">${t("mc_q")}</th><th class="r">${t("mc_oee")}</th></tr>`;
  const body = rows.map((x) => {
    const out = x.good + x.bad;
    // 停機 = 計畫 − 實際運轉。paused_minutes 只是「有按暫停」的那一部分，
    // 沒人開工單的空檔不會出現在裡面，所以兩者要分開看。
    const down = Math.max(0, plan - x.run);
    const a = Math.min(100, x.run / plan * 100);
    const q = out > 0 ? (x.good / out * 100) : null;
    const reason = (Admin._mcReasons || {})[x.name + "|" + x.day];
    return `<tr>
      <td>${esc(x.name)}</td><td>${x.day}</td>
      <td class="r">${plan}</td>
      <td class="r">${Math.round(down)}</td><td class="r muted">${Math.round(x.paused)}</td>
      <td class="r">${Math.round(x.run)}</td>
      <td class="r">${x.good}</td><td class="r">${x.bad}</td><td class="r">${out}</td>
      <td>${reason ? `<span class="badge warn">${esc(reason)}</span>` : `<span class="muted">—</span>`}</td>
      ${pctCell(a)}${pctCell(null)}${pctCell(q)}${pctCell(null)}</tr>`;
  }).join("");
  $("#machineTable").innerHTML = `<table>${head}${body}</table>`;
  App.more("#machineTable", 40);
};

Admin.initMachine = function () {
  if (!$("#mcFrom").value) {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    $("#mcFrom").value = fmtDate(first);
    $("#mcTo").value = fmtDate(now);
  }
  $("#btnMcQuery").onclick = Admin.loadMachine;
  $("#mcBy").onchange = () => { $("#mcPick").value = ""; Admin.loadMachine(); };
  $("#mcPick").onchange = Admin.loadMachine;
  $("#mcPlan").onchange = Admin.loadMachine;
  $("#btnMcExport").onclick = Admin.exportMachine;
  Admin.loadMachine();
};

Admin.exportMachine = function () {
  const rows = Admin._mcRows || [];
  if (!rows.length) return toast(t("no_data"), "err");
  const plan = Admin._mcPlan || 480;
  const by = $("#mcBy").value === "machine" ? t("machine") : t("station");
  const aoa = [[by, t("date"), t("mc_plan"), t("mc_down"), t("mc_paused"), t("mc_run"),
    t("mc_good"), t("mc_bad"), t("mc_out"), t("mc_reason"), t("mc_a"), t("mc_q")]];
  rows.forEach((x) => {
    const out = x.good + x.bad;
    aoa.push([x.name, x.day, plan, Math.round(Math.max(0, plan - x.run)), Math.round(x.paused), Math.round(x.run),
      x.good, x.bad, out, (Admin._mcReasons || {})[x.name + "|" + x.day] || "",
      Number(Math.min(100, x.run / plan * 100).toFixed(1)), out > 0 ? Number((x.good / out * 100).toFixed(1)) : ""]);
  });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(aoa), "稼動率");
  XLSX.writeFile(wb, `機台稼動率_${$("#mcFrom").value}_${$("#mcTo").value}.xlsx`);
  toast(t("export_ok", { n: rows.length }), "ok");
};

// ---------- 工單進度（獨立分頁） ----------
Admin.initProgress = function () {
  $("#btnPgQuery").onclick = Admin.loadProgress;
  $("#pgWo").onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); Admin.loadProgress(); } };
};

Admin.loadDashboard = async function () {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const end = new Date(start); end.setDate(end.getDate() + 1);
  const sel = "id,employee_id,status,work_minutes,alloc_minutes,batch_id,qty,scrap_qty,start_at,paused_minutes,paused_at,work_order_no,station,machine,employees(name,team)";

  const [empRes, doneRes, actRes] = await Promise.all([
    sb.from("employees").select("*").eq("active", true).in("role", ["員工", "組長"]).not("team", "is", null),
    sb.from("jobs").select(sel).eq("status", "done").gte("start_at", start.toISOString()).lt("start_at", end.toISOString()),
    sb.from("jobs").select(sel).in("status", ["running", "paused"]),
  ]);
  if (doneRes.error) return toast(t("err") + ": " + doneRes.error.message, "err");
  // 免報工的人不列入「今日報工狀態」（他們沒報工不是異常）
  if (empRes.data) empRes.data = empRes.data.filter((e) => !e.report_exempt);

  // 取進行中工單的客戶/品名
  const woNos = [...new Set((actRes.data || []).map((j) => j.work_order_no))];
  const woMap = {};
  if (woNos.length) {
    const { data: wos } = await sb.from("work_orders").select("work_order_no,customer,product_name").in("work_order_no", woNos);
    (wos || []).forEach((w) => (woMap[w.work_order_no] = w));
  }

  const liveMin = (j) => {
    let openPause = 0;
    if (j.status === "paused" && j.paused_at) openPause = (Date.now() - new Date(j.paused_at).getTime()) / 60000;
    return Math.max(0, (Date.now() - new Date(j.start_at).getTime()) / 60000 - Number(j.paused_minutes || 0) - openPause);
  };

  // 依員工彙整
  const agg = new Map();
  const empIds = new Set();
  const get = (id, emp) => {
    if (!agg.has(id)) agg.set(id, { name: (emp || {}).name || "", team: (emp || {}).team || "", done: 0, doneMin: 0, qty: 0, scrap: 0, active: 0, activeMin: 0 });
    return agg.get(id);
  };
  (empRes.data || []).forEach((e) => { empIds.add(e.id); get(e.id, e); });
  (doneRes.data || []).forEach((j) => {
    const r = get(j.employee_id, j.employees); r.done++; r.doneMin += App.jobMin(j);
    r.qty += Number(j.qty || 0); r.scrap += Number(j.scrap_qty || 0);
  });
  const liveBatch = new Set();      // 進行中的合併報工：一批幾張單都是同一段時間，一個人只算一次
  (actRes.data || []).forEach((j) => {
    const r = get(j.employee_id, j.employees); r.active++;
    const k = j.batch_id && j.employee_id + "|" + j.batch_id;
    if (k && liveBatch.has(k)) return;
    if (k) liveBatch.add(k);
    r.activeMin += liveMin(j);
  });

  const rnd = (n) => Math.round(n);

  // 摘要
  let totMin = 0, totQty = 0, totScrap = 0, online = 0;
  agg.forEach((r) => { totMin += r.doneMin + r.activeMin; totQty += r.qty; totScrap += r.scrap; if (r.active > 0) online++; });
  const yTxt = (q, s) => { const y = App.yieldPct(q, s); return y == null ? "—" : y.toFixed(1); };
  const totYield = yTxt(totQty, totScrap);
  $("#dashSummary").innerHTML = `
    <div class="stat"><div class="num">${online}</div><div class="lbl">${t("dash_people")}</div></div>
    <div class="stat"><div class="num">${rnd(totMin)}</div><div class="lbl">${t("dash_total_min")}</div></div>
    <div class="stat"><div class="num">${totQty}</div><div class="lbl">${t("dash_total_qty")}</div></div>
    <div class="stat"><div class="num">${totYield}</div><div class="lbl">${t("yield")}</div></div>`;

  // ① 目前正在製作
  const acts = (actRes.data || []).slice().sort((a, b) => liveMin(b) - liveMin(a));
  if (acts.length === 0) { $("#dashNow").innerHTML = `<p class="muted">${t("no_running")}</p>`; }
  else {
    const head = `<tr><th>${t("dash_maker")}</th><th>${t("machine")}</th><th>${t("customer")}</th><th>${t("wo_no")}</th>
      <th>${t("product")}</th><th>${t("station")}</th><th class="r">${t("dash_duration")}</th></tr>`;
    const body = acts.map((j) => {
      const wo = woMap[j.work_order_no] || {};
      const paused = j.status === "paused";
      const mins = liveMin(j);
      const over = !paused && mins > 480;   // 逾時 8 小時
      const tag = paused ? ` <span class="badge warn">${t("status_paused")}</span>`
        : (over ? ` <span class="badge err">⚠ ${t("overtime")}</span>` : "");
      return `<tr class="${over ? "warn-row" : ""}"><td>${esc((j.employees || {}).name)}${tag}</td><td>${esc(j.machine || "-")}</td><td>${esc(wo.customer)}</td>
        <td>${esc(j.work_order_no)}</td><td>${esc(wo.product_name)}</td><td>${esc(j.station)}</td>
        <td class="r">${rnd(mins)}</td></tr>`;
    }).join("");
    $("#dashNow").innerHTML = `<table>${head}${body}</table>`;
  }

  // ② 今日報工狀態（有完成紀錄者）
  const doneRows = [...agg.values()].filter((r) => r.done > 0).sort((a, b) => b.doneMin - a.doneMin);
  if (doneRows.length === 0) { $("#dashTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; }
  else {
    const head = `<tr><th>${t("name")}</th><th>${t("team")}</th><th class="r">${t("dash_done")}</th>
      <th class="r">${t("dash_min")}</th><th class="r">${t("qty")}</th><th class="r">${t("scrap")}</th><th class="r">${t("yield")}</th></tr>`;
    const body = doneRows.map((r) => {
      const y = yTxt(r.qty, r.scrap);
      return `<tr><td>${esc(r.name)}</td><td>${esc(r.team)}</td><td class="r">${r.done}</td>
        <td class="r">${rnd(r.doneMin)}</td><td class="r">${r.qty}</td><td class="r">${r.scrap}</td><td class="r">${y}</td></tr>`;
    }).join("");
    $("#dashTable").innerHTML = `<table>${head}${body}</table>`;
  }

  // ③ 應報工 / 未報工（所有在職員工）
  const attend = [...empIds].map((id) => agg.get(id)).sort((a, b) => {
    const ra = (a.done + a.active) > 0, rb = (b.done + b.active) > 0;
    if (ra !== rb) return ra ? 1 : -1;          // 未報工排前面
    return (b.doneMin + b.activeMin) - (a.doneMin + a.activeMin);
  });
  if (attend.length === 0) { $("#dashAttend").innerHTML = `<p class="muted">${t("no_data")}</p>`; }
  else {
    const head = `<tr><th>${t("name")}</th><th>${t("team")}</th><th class="r">${t("dash_cumulative")}</th><th>${t("status")}</th></tr>`;
    const body = attend.map((r) => {
      const reported = (r.done + r.active) > 0;
      const cls = reported ? "" : "warn-row";
      const badge = reported ? `<span class="badge go">${t("reported")}</span>` : `<span class="badge err">${t("not_reported")}</span>`;
      const live = r.active > 0 ? " ●" : "";
      return `<tr class="${cls}"><td>${esc(r.name)}${live}</td><td>${esc(r.team)}</td>
        <td class="r">${rnd(r.doneMin + r.activeMin)}</td><td>${badge}</td></tr>`;
    }).join("");
    $("#dashAttend").innerHTML = `<table>${head}${body}</table>`;
  }

  const p2 = (n) => String(n).padStart(2, "0");
  $("#dashTime").textContent = `${p2(now.getHours())}:${p2(now.getMinutes())}:${p2(now.getSeconds())}`;
};

// ---------- 報工紀錄 ----------
// 稽核 → 報工紀錄：直接翻到那一天、那一筆所在的頁
Admin.openJob = async function (day, id) {
  $("#jbFrom").value = $("#jbTo").value = day;
  if ($("#jbKw")) $("#jbKw").value = "";
  Admin._kw = "";
  const { data, error } = await Admin.jobsSelect().limit(1000);
  if (error) return toast(friendlyErr(error), "err");
  const at = (data || []).findIndex((j) => j.id === id);
  if (at < 0) return toast(t("no_data"), "err");
  Admin._goPage = Math.floor(at / Admin.JOBS_PAGE_SIZE);
  Admin._flash = id;
  Admin.tab = "jobs";
  App.go("admin");
};

Admin.initJobs = function () {
  if (!$("#jbFrom").value) {
    const now = new Date();
    const first = new Date(now.getFullYear(), now.getMonth(), 1);
    const p = (n) => String(n).padStart(2, "0");
    const fmt = (d) => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
    $("#jbFrom").value = fmt(first);
    $("#jbTo").value = fmt(now);
  }
  const doQuery = async () => { Admin.jobsPage = 0; await Admin.prepJobsKw(); Admin.loadJobs(); };
  $("#btnJobsQuery").onclick = doQuery;
  $("#btnJobsExport").onclick = Admin.exportJobs;
  if ($("#jbKw")) {
    $("#jbKw").onkeydown = (e) => { if (e.key === "Enter") doQuery(); };
    $("#btnJobsClearKw").onclick = () => { $("#jbKw").value = ""; doQuery(); };
  }
  Admin.jobsPage = Admin._goPage || 0;
  Admin._goPage = 0;
  Admin._kw = "";
  Admin.loadJobs();
};

Admin.JOBS_PAGE_SIZE = 50;     // 畫面每頁筆數
Admin.JOBS_FETCH_SIZE = 1000;  // 匯出時每次抓的筆數
Admin.jobsPage = 0;

// 查詢欄位 → 時間區間；排序一律 start_at + id，
// 只用 start_at 排序不唯一（同秒開工會並列），分頁會重複或漏抓
Admin.jobsQuery = function () {
  const kw = Admin._kw || "";
  if (kw) return { kw };          // 關鍵字查詢：找某一張工單時不限日期，整個資料庫都找
  const from = $("#jbFrom").value;
  const to = $("#jbTo").value;
  if (!from || !to) return null;
  const toNext = new Date(to + "T00:00:00");
  toNext.setDate(toNext.getDate() + 1);
  return { from: new Date(from + "T00:00:00").toISOString(), toNext: toNext.toISOString() };
};

// 關鍵字查詢前的準備：姓名存在 employees，要先換成 employee_id 才能一起比對。
// 查詢按鈕按下時呼叫一次，之後翻頁、匯出都沿用這份快照。
Admin.prepJobsKw = async function () {
  const el = $("#jbKw");
  const kw = el ? el.value.trim() : "";
  Admin._kw = kw;
  Admin._kwEmpIds = [];
  if (!kw) return;
  const { data } = await sb.from("employees").select("id").ilike("name", `%${kw}%`);
  Admin._kwEmpIds = (data || []).map((e) => e.id);
};

Admin.jobsSelect = function (opts) {
  const q = Admin.jobsQuery();
  let sel = sb.from("jobs")
    .select("id,employee_id,start_at,end_at,paused_minutes,work_minutes,qty,scrap_qty,progress_pct,note,work_content,station,machine,status,void_reason,work_order_no,batch_id,employees(name,team)", opts);
  if (q.kw) {
    // or 條件字串裡的逗號／括號／星號會被當語法，先換成空白
    const k = q.kw.replace(/[,()*]/g, " ").trim();
    const ors = [`work_order_no.ilike.*${k}*`, `station.ilike.*${k}*`, `work_content.ilike.*${k}*`];
    if ((Admin._kwEmpIds || []).length) ors.push(`employee_id.in.(${Admin._kwEmpIds.join(",")})`);
    if (k) sel = sel.or(ors.join(","));
  } else {
    sel = sel.gte("start_at", q.from).lt("start_at", q.toNext);
  }
  return sel
    .order("start_at", { ascending: false })
    .order("id", { ascending: false });
};

Admin.loadJobs = async function () {
  if ($("#jbHint")) $("#jbHint").textContent = Admin._kw ? t("jb_kw_on", { k: Admin._kw }) : "";
  if (!Admin.jobsQuery()) return;
  const size = Admin.JOBS_PAGE_SIZE;
  const off = (Admin.jobsPage || 0) * size;

  const { data, error, count } = await Admin.jobsSelect({ count: "exact" }).range(off, off + size - 1);
  if (error) return toast(t("err") + ": " + error.message, "err");

  Admin._jobs = data || [];
  Admin._jobsCount = count || 0;
  const rows = Admin._jobs;
  Admin.renderJobsPager(Admin._jobsCount);
  // 員工（含組長）看自己的紀錄時，每列多一顆「申請更正」，上面一顆「申請補登」；已有待處理的申請就顯示「申請中」
  const canAsk = !Admin.canEditJobs() && !!(App.ME && App.ME.id);
  const addBtn = canAsk ? `<div style="margin-bottom:8px"><button type="button" class="btn small" id="jobAddAsk">${mt("c_add_btn")}</button></div>` : "";
  const bindAdd = () => { const b = document.getElementById("jobAddAsk"); if (b) b.onclick = () => MyStats.openCorrect(null, Admin.loadJobs); };
  if (rows.length === 0) { $("#jobsTable").innerHTML = addBtn + `<p class="muted">${t("no_data")}</p>`; bindAdd(); return; }

  const pendJobs = new Set();
  if (canAsk) {
    const ids = rows.filter((j) => j.employee_id === App.ME.id).map((j) => j.id);
    if (ids.length) {
      const { data: pa } = await sb.from("appeals").select("job_id").eq("employee_id", App.ME.id).eq("status", "待處理").in("kind", ["void", "edit"]).in("job_id", ids);
      (pa || []).forEach((a) => pendJobs.add(a.job_id));
    }
  }
  const stMap = { running: t("status_running"), paused: t("status_paused"), done: t("status_done"), void: t("status_void") };
  const head = `<tr>
    <th>${t("name")}</th><th>${t("team")}</th>
    <th>${t("wo_no")}</th><th>${t("station")}</th><th>${t("work_content")}</th>
    <th>${t("jb_start")}</th><th>${t("jb_end")}</th>
    <th>${t("jb_pz")}</th><th class="r">${t("work_min")}</th>
    <th class="r">${t("qty")}</th><th class="r">${t("scrap")}</th><th class="r">${t("yield")}</th><th class="r">${t("pg_col")}</th>
    <th>${t("note")}</th><th>${t("status")}</th>${Admin.canEditJobs() || canAsk ? `<th>${t("actions")}</th>` : ""}</tr>`;
  const body = rows.map((j) => {
    const emp = j.employees || {};
    const wm = j.work_minutes != null ? Math.round(j.work_minutes) : "";
    const pm = Number(j.paused_minutes) || 0;
    const isVoid = j.status === "void";
    const force = j.status !== "done" && !isVoid ? `<button class="btn small" data-act="force" data-id="${j.id}">${t("act_forceend")}</button>` : "";
    // 報廢比完成多：良率照算，多標一個 ⚠ 提醒可能填錯
    const yq = Number(j.qty) || 0, ys = Number(j.scrap_qty) || 0, yp = App.yieldPct(yq, ys);
    const yCell = yp == null ? "" : ys > 0
      ? `<span class="badge err"${ys > yq ? ' title="報廢比完成數量多，請確認有沒有填錯"' : ""}>${ys > yq ? "⚠ " : ""}${yp.toFixed(1)}</span>` : "100.0";
    const yr = fmtDate(new Date()).slice(0, 5), stamp = (v) => v ? `${fmtDate(v).replace(yr, "")}<br><span class="muted" style="font-size:14px">${fmtTime(v)}</span>` : "";
    return `<tr${isVoid ? ' data-void="1"' : ""}>
      <td>${esc(emp.name)}</td><td>${esc(emp.team)}</td>
      <td>${esc(j.work_order_no)}</td><td>${esc(j.station)}</td><td>${esc(j.work_content)}</td>
      <td style="white-space:nowrap">${stamp(j.start_at)}</td><td style="white-space:nowrap">${stamp(j.end_at)}</td>
      <td data-pz="${j.id}">${pm ? t("pz_sum", { n: Math.round(pm) }) : ""}</td><td class="r">${wm}</td>
      <td class="r">${j.qty != null ? j.qty : ""}</td><td class="r">${j.scrap_qty != null ? j.scrap_qty : ""}</td>
      <td class="r">${yCell}</td>
      <td class="r">${Admin.pgCell(j.progress_pct)}</td>
      <td>${esc(j.note)}</td><td${isVoid && j.void_reason ? ` title="${String(j.void_reason).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"` : ""}>${stMap[j.status] || j.status}</td>
      ${canAsk ? `<td style="white-space:nowrap">${isVoid ? `<span class="muted">${t("status_void")}</span>` : j.employee_id !== App.ME.id ? "" : pendJobs.has(j.id) ? `<span class="badge warn">${mt("c_pend")}</span>` : `<button class="btn small ghost" data-act="ask" data-id="${j.id}">${mt("c_btn")}</button>`}</td>` : ""}
      ${Admin.canEditJobs() ? `<td class="jb-act">
        ${isVoid ? `<button class="btn small" data-act="unvoid" data-id="${j.id}">${t("act_unvoid")}</button>` : `<button class="btn small ghost" data-act="edit" data-id="${j.id}">${t("act_edit")}</button>
        ${force}
        ${j.status === "done" && /^[A-Z][0-9]{4}/.test(j.machine || "") ? `<button class="btn small ghost" data-act="phase" data-id="${j.id}">各段時間</button>` : ""}
        <button class="btn small ghost" data-act="void" data-id="${j.id}">${t("act_void")}</button>`}
        <button class="btn small danger" data-act="del" data-id="${j.id}">${t("act_delete")}</button>
      </td>` : ""}</tr>`;
  }).join("");
  $("#jobsTable").innerHTML = addBtn + `<table>${head}${body}</table>`;
  bindAdd();
  App.cards("#jobsTable");
  Admin.fillPauses(rows).catch((e) => console.error(e));
  if (window.Photo) Photo.decorate(rows, $$("#jobsTable tr")).catch((e) => console.error(e));
  if (Admin._flash) {      // 從稽核按「去處理」過來：捲到那一筆並標出來
    const at = rows.findIndex((j) => j.id === Admin._flash), tr = $$("#jobsTable tr")[at + 1];
    Admin._flash = null;
    if (at >= 0 && tr) { tr.style.outline = "3px solid var(--warn)"; tr.scrollIntoView({ block: "center" }); }
  }
  // 已作廢的列：資料淡化加刪除線，「還原」按鈕維持清楚；滑鼠停在狀態上看作廢原因
  $$("#jobsTable tr[data-void] td:not(:last-child)").forEach((td) => { td.style.opacity = ".5"; td.style.textDecoration = "line-through"; });

  $$("#jobsTable button[data-act]").forEach((b) => {
    b.onclick = () => {
      if (b.dataset.act === "ask") { const j = rows.find((x) => x.id === b.dataset.id); if (j) MyStats.openCorrect(j, Admin.loadJobs); return; }
      if (b.dataset.act === "phase") return Admin.editPhase(b.dataset.id);
      Admin.jobAction(b.dataset.act, b.dataset.id);
    };
  });
};

// 報工紀錄直接看得到每次暫停：幾點停、幾點再開始、原因、停幾分。
// 查不到明細（沒有權限、舊資料）就維持只顯示總分鐘。
Object.assign(window.I18N.zh, { jb_pz: "暫停 → 再開始", pz_sum: "共 {n} 分", pz_one: "{n} 分", pz_still: "還在暫停", pz_noresume: "沒按繼續，直接結束", pz_lost: "再開始沒記到", pz_resume_h: "再開始", pz_tip: "說明" });
Object.assign(window.I18N.vi, { jb_pz: "Dừng → Tiếp tục", pz_sum: "Tổng {n} phút", pz_one: "{n} phút", pz_still: "Đang tạm dừng", pz_noresume: "Không bấm tiếp tục, kết thúc luôn", pz_lost: "Không ghi được giờ tiếp tục", pz_resume_h: "Tiếp tục", pz_tip: "Ghi chú" });
Admin.fillPauses = async function (rows) {
  const ids = rows.filter((j) => Number(j.paused_minutes) > 0 || j.status === "paused").map((j) => j.id);
  const by = {};
  await Promise.all(Array.from({ length: Math.ceil(ids.length / 100) }, async (_, i) => {
    const { data } = await sb.from("job_pauses").select("job_id,reason,created_at,resumed_at")
      .in("job_id", ids.slice(i * 100, i * 100 + 100)).order("created_at");
    (data || []).forEach((p) => (by[p.job_id] = by[p.job_id] || []).push(p));
  }));
  rows.forEach((j) => {
    const list = by[j.id], td = list && document.querySelector(`#jobsTable td[data-pz="${j.id}"]`);
    if (!td) return;
    td.classList.remove("nil");
    td.innerHTML = Admin.pauseHtml(j, list);
  });
};
// 每次暫停整理成 { a 停, to 再開始, why 原因, min 停幾分, tip 特別說明 }，畫面和 Excel 共用
Admin.pauseInfo = (j, list) => list.map((p, i) => {
  const last = i === list.length - 1;
  let to = p.resumed_at, tip = "";
  if (!to && last && j.status === "paused") tip = t("pz_still");
  else if (!to && last && j.status === "done" && j.end_at) { to = j.end_at; tip = t("pz_noresume"); }
  else if (!to) tip = t("pz_lost");
  return { a: p.created_at, to, tip, why: p.reason && p.reason !== "暫停" ? Report.whyName(p.reason) : "",
    min: to ? Math.round((new Date(to) - new Date(p.created_at)) / 60000) : null };
});
// 跟報工開始同一天只寫時間，跨天才加日期
Admin.pauseAt = (j, v) => (fmtDate(v) === fmtDate(j.start_at) ? "" : fmtDate(v).slice(5) + " ") + fmtTime(v);
Admin.pauseHtml = function (j, list) {
  const total = Number(j.paused_minutes) || 0;
  return Admin.pauseInfo(j, list).map((x) => `<div class="pz"><b>${Admin.pauseAt(j, x.a)} → ${x.to ? Admin.pauseAt(j, x.to) : "?"}</b><span>${esc([x.why, x.min == null ? "" : t("pz_one", { n: x.min })].filter(Boolean).join("　"))}</span>${x.tip ? `<em>${x.tip}</em>` : ""}</div>`).join("")
    + (list.length > 1 && total ? `<div class="pz-sum">${t("pz_sum", { n: Math.round(total) })}</div>` : "");
};
Admin.pauseText = (j, list) => Admin.pauseInfo(j, list).map((x) =>
  `${Admin.pauseAt(j, x.a)}→${x.to ? Admin.pauseAt(j, x.to) : "?"} ${[x.why, x.min == null ? "" : t("pz_one", { n: x.min }), x.tip ? `（${x.tip}）` : ""].filter(Boolean).join(" ")}`).join("；");

// 分頁列：明確顯示總筆數，不會再有「悄悄被截斷」的情形
Admin.renderJobsPager = function (total) {
  const box = $("#jobsPager");
  if (!box) return;
  const size = Admin.JOBS_PAGE_SIZE;
  const pages = Math.max(1, Math.ceil(total / size));
  const cur = Math.min(Admin.jobsPage || 0, pages - 1);
  Admin.jobsPage = cur;
  box.innerHTML = `
    <div class="row" style="align-items:center;justify-content:space-between;margin-top:10px">
      <span class="muted" style="font-size:14px">${t("jobs_total", { n: total })} · ${t("page_x", { p: cur + 1, t: pages })}</span>
      <span class="row" style="flex:none;gap:6px">
        <button class="btn small ghost" data-pg="prev"${cur <= 0 ? " disabled" : ""}>${t("prev_page")}</button>
        <button class="btn small ghost" data-pg="next"${cur >= pages - 1 ? " disabled" : ""}>${t("next_page")}</button>
      </span>
    </div>`;
  $$("#jobsPager button[data-pg]").forEach((b) => {
    b.onclick = () => {
      Admin.jobsPage += (b.dataset.pg === "next" ? 1 : -1);
      Admin.loadJobs();
      $("#jobsTable").scrollIntoView({ behavior: "smooth", block: "start" });
    };
  });
};

// 報工紀錄的編輯／強制結束／刪除只有主管能做；組長、員工進來只能看
Admin.canEditJobs = function () { return !!(App.ME && App.ME.role === "主管"); };
// 指派、異常處理：主管和組長能操作；員工只能看
Admin.canOperate = function () { return !!(App.ME && ["主管", "組長"].includes(App.ME.role)); };

Object.assign(window.I18N.zh, {
  jb_kw_ph: "搜尋工單號碼／姓名／工序站（填了就不限日期）",
  jb_kw_clear: "清除搜尋",
  jb_kw_on: "目前是關鍵字搜尋「{k}」，不受上面日期限制。清除搜尋就回到日期區間。",
});
Object.assign(window.I18N.vi, {
  jb_kw_ph: "Tìm theo số lệnh SX / tên / công đoạn (có nhập thì bỏ qua ngày)",
  jb_kw_clear: "Xóa tìm kiếm",
  jb_kw_on: "Đang tìm theo từ khóa «{k}», không giới hạn ngày. Xóa tìm kiếm để quay lại khoảng ngày.",
});

Object.assign(window.I18N.zh, { status_void: "已作廢", act_void: "作廢", act_unvoid: "還原", void_ask: "作廢「{wo} {st}」這一筆？\n紀錄會留著，但不計工時、點數和報表。\n請寫原因（選填）：", void_done: "已作廢", unvoid_done: "已還原" });
Object.assign(window.I18N.vi, { status_void: "Đã hủy", act_void: "Hủy", act_unvoid: "Khôi phục", void_ask: "Hủy bản ghi «{wo} {st}»?\nBản ghi vẫn được giữ lại nhưng không tính giờ, điểm và báo cáo.\nLý do (không bắt buộc):", void_done: "Đã hủy", unvoid_done: "Đã khôi phục" });


Admin.jobAction = async function (act, id) {
  if (!Admin.canEditJobs()) return;
  const j = (Admin._jobs || []).find((x) => x.id === id);
  if (!j) return;
  if (act === "edit") {
    $("#jeId").value = id;
    $("#jeWork").value = j.work_content || "";
    $("#jeQty").value = j.qty != null ? j.qty : "";
    $("#jeScrap").value = j.scrap_qty != null ? j.scrap_qty : "";
    $("#jeNote").value = j.note || "";
    $("#jobEditModal").classList.remove("hide");
    $("#btnJeCancel").onclick = () => $("#jobEditModal").classList.add("hide");
    $("#btnJeSave").onclick = Admin.saveJobEdit;
  } else if (act === "del") {
    if (!confirm(t("del_ask_job", { x: [(j.employees || {}).name, j.work_order_no, j.station, fmtDate(j.start_at) + " " + fmtTime(j.start_at), j.qty != null ? t("qty") + " " + j.qty : ""].filter(Boolean).join(" ") }))) return;
    const { error } = await sb.from("jobs").delete().eq("id", id);
    if (error) return toast(t("err") + ": " + error.message, "err");
    toast(t("saved_del"), "ok"); Admin.loadJobs();
  } else if (act === "void") {
    const why = prompt(t("void_ask", { wo: j.work_order_no, st: j.station }), "");
    if (why === null) return;
    const { error } = await sb.rpc("void_job", { p_job_id: id, p_reason: why });
    if (error) return toast(t("err") + ": " + error.message, "err");
    toast(t("void_done"), "ok"); Admin.loadJobs();
  } else if (act === "unvoid") {
    const { error } = await sb.rpc("unvoid_job", { p_job_id: id });
    if (error) return toast(t("err") + ": " + error.message, "err");
    toast(t("unvoid_done"), "ok"); Admin.loadJobs();
  } else if (act === "force") {
    // 以前強制結束不帶數量，做出來的紀錄 qty 是空的（現有 5 筆就這樣來的），
    // 顆數進度會算不出來，所以改成一定要問。
    const ans = prompt(t("force_qty_ask", { wo: j.work_order_no, st: j.station }));
    if (ans === null) return;
    const q = Number(String(ans).trim());
    if (!isFinite(q) || q < 0 || String(ans).trim() === "") return toast(t("qty_required"), "err");
    const { error } = await sb.rpc("end_job", { p_job_id: id, p_qty: q });
    if (error) return toast(rpcErr(error), "err");
    toast(t("ok"), "ok"); Admin.loadJobs();
  }
};

Admin.saveJobEdit = async function () {
  const id = $("#jeId").value;
  // 更正報工也不能把數量清空，否則又製造出算不出顆數的紀錄
  const qtyRaw = $("#jeQty").value.trim();
  if (qtyRaw === "" || !isFinite(Number(qtyRaw)) || Number(qtyRaw) < 0) {
    $("#jeQty").focus();
    return toast(t("qty_required"), "err");
  }
  const upd = {
    work_content: $("#jeWork").value.trim() || null,
    qty: Number(qtyRaw),
    scrap_qty: $("#jeScrap").value === "" ? null : Number($("#jeScrap").value),
    note: $("#jeNote").value.trim() || null,
  };
  // 主管更正也一樣：報廢不能大於工單數量
  const j = (Admin._jobs || []).find((x) => String(x.id) === String(id));
  if (j && upd.scrap_qty) {
    const { data: wq } = await sb.from("work_orders").select("qty").eq("work_order_no", j.work_order_no).maybeSingle();
    const total = Number(wq && wq.qty) || 0;
    if (total && upd.scrap_qty > total) {
      $("#jeScrap").focus();
      return toast(t("qg_scrap", { wo: j.work_order_no, s: upd.scrap_qty, t: total }), "err");
    }
  }
  const { error } = await sb.from("jobs").update(upd).eq("id", id);
  if (error) return toast(t("err") + ": " + error.message, "err");
  $("#jobEditModal").classList.add("hide");
  toast(t("saved"), "ok"); Admin.loadJobs();
};

// 主管修改三段時間（合併報工改的是整批）
Admin.editPhase = async function (id) {
  let cols = "setup_minutes,run_minutes,inspect_minutes,work_minutes,incoming_minutes";
  let { data: j, error } = await sb.from("jobs").select("batch_id," + cols).eq("id", id).single();
  if (error) {       // 資料庫還沒升級：沒有來料檢查欄
    cols = "setup_minutes,run_minutes,inspect_minutes,work_minutes";
    ({ data: j, error } = await sb.from("jobs").select("batch_id," + cols).eq("id", id).single());
  }
  if (error) return toast(t("err") + ": " + error.message, "err");
  const isBatch = !!j.batch_id;
  if (isBatch) {
    ({ data: j, error } = await sb.from("job_batches").select("batch_no," + cols).eq("id", j.batch_id).single());
    if (error) return toast(t("err") + ": " + error.message, "err");
  }
  const r1 = (v) => Math.round(Number(v || 0) * 10) / 10;
  const total = r1(j.work_minutes);
  // 原本沒分段的紀錄：先全部放在實機加工
  const has = j.setup_minutes != null;
  const has4 = j.incoming_minutes !== undefined;
  const v = [r1(j.setup_minutes), has ? r1(j.run_minutes) : total, r1(j.inspect_minutes), r1(j.incoming_minutes)];
  const names = ["架模校正", "實機加工", "品檢", "來料檢查"];
  const c = Batch.modal(`
    <h3>修改各段時間</h3>
    <p class="muted" style="margin:0 0 10px">工時 ${total} 分${isBatch ? `　合併報工 ${j.batch_no}：改的是整批` : ""}</p>
    ${(has4 ? [3, 0, 1, 2] : [0, 1, 2]).map((i) => `<label>${names[i]}（分）</label><input type="number" min="0" step="0.1" inputmode="decimal" data-ph="${i}" value="${v[i]}">`).join("")}
    <p class="muted" style="font-size:13px">改其他段落時，實機加工會自動補成剩下的時間。</p>
    <div class="row"><button type="button" class="btn ghost grow" data-no>取消</button><button type="button" class="btn primary grow" data-ok>儲存</button></div>`);
  const inp = [];
  c.querySelectorAll("input[data-ph]").forEach((x) => (inp[Number(x.dataset.ph)] = x));
  const rest = () => (inp[1].value = Math.max(0, r1(total - [0, 2, 3].reduce((a, i) => a + Number((inp[i] || {}).value || 0), 0))));
  [0, 2, 3].forEach((i) => inp[i] && (inp[i].oninput = rest));
  c.querySelector("[data-no]").onclick = Batch.close;
  c.querySelector("[data-ok]").onclick = async () => {
    const n = inp.map((x) => (x.value === "" ? NaN : Number(x.value)));
    if (n.some((x) => !(x >= 0))) return toast("各段時間都要填", "err");
    if (Math.abs(n.reduce((a, x) => a + x, 0) - total) > 1) return toast(`各段加起來要等於工時 ${total} 分`, "err");
    const { error: err } = await sb.rpc("job_fix_phase", { p_id: id, p_setup: n[0], p_run: n[1], p_inspect: n[2], ...(has4 ? { p_incoming: n[3] } : {}) });
    if (err) return toast(t("err") + ": " + err.message, "err");
    Batch.close();
    toast(t("saved"), "ok");
  };
};

// 匯出 Excel：抓完整區間（分頁抓完為止），不受畫面分頁影響。
// 中途失敗就中止，不產生「看起來正常但少了幾百筆」的檔案。
Admin.exportJobs = async function () {
  if (!Admin.jobsQuery()) return;
  const btn = $("#btnJobsExport");
  const label = btn.textContent;
  btn.disabled = true;

  const size = Admin.JOBS_FETCH_SIZE;
  const rows = [];
  let total = Admin._jobsCount || 0;
  try {
    for (let off = 0; ; off += size) {
      const opts = off === 0 ? { count: "exact" } : undefined;
      const { data, error, count } = await Admin.jobsSelect(opts).range(off, off + size - 1);
      if (error) throw error;
      if (off === 0 && count != null) total = count;
      const page = data || [];
      rows.push(...page);
      btn.textContent = t("exporting", { n: rows.length, t: total });
      if (page.length < size) break;
    }
  } catch (e) {
    btn.disabled = false; btn.textContent = label;
    return toast(t("export_fail") + "：" + friendlyErr(e), "err");
  }
  btn.disabled = false; btn.textContent = label;

  if (!rows.length) return toast(t("no_data"), "err");

  // 補上產品名稱：報工紀錄只存工單號，品名要回 work_orders 查（分批避免網址過長）
  const woNames = {}, woSku = {};
  const nos = [...new Set(rows.map((j) => j.work_order_no).filter(Boolean))];
  for (let i = 0; i < nos.length; i += 100) {
    const { data: wos } = await sb.from("work_orders")
      .select("work_order_no,product_name,sku").in("work_order_no", nos.slice(i, i + 100));
    (wos || []).forEach((w) => { woNames[w.work_order_no] = w.product_name || ""; woSku[w.work_order_no] = w.sku || ""; });
  }

  // 暫停明細另做一張工作表：每次暫停的原因、開始／恢復時間、停多久
  const pauses = [];
  const jobIds = rows.map((j) => j.id);
  for (let i = 0; i < jobIds.length; i += 100) {
    const { data: ps } = await sb.from("job_pauses")
      .select("job_id,reason,created_at,resumed_at")
      .in("job_id", jobIds.slice(i, i + 100)).order("created_at");
    pauses.push(...(ps || []));
  }

  // 合併報工（v114）：最後面多 3 欄。另外查，資料庫還沒升級或查不到時這 3 欄留空，原有欄位完全不受影響
  const bx = await Admin.jobsBatchInfo(jobIds);
  const ph = await Admin.jobsPhaseInfo(jobIds, bx);
  const pz = {};
  pauses.forEach((p) => (pz[p.job_id] = pz[p.job_id] || []).push(p));
  const aoa = Admin.jobsExportAoa(rows, woSku, woNames, bx, ph, pz);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, Admin.niceSheet(aoa), "報工紀錄");
  await Admin.addRedSheets(wb);
  Admin._exportFinish(wb, rows, pz);
};

// ---------- 匯出：月底統計異常用（申訴通過撤銷的紅單不算異常）----------
// 紅單撤銷＝不算；申訴還沒審＝審核中（先不算）；其他（含「改了紀錄但紅單保留」、申訴不通過）＝算
Admin.redCounts = (r) => (r.void_at ? "否" : r.appeal_at && !r.decided_at ? "審核中" : "是");
Admin.redAoa = function (tickets, emps, why) {
  const head = ["日期", "姓名", "組別", "紅單類型", "工單／日期", "工站", "原本的異常", "列入異常統計", "紅單結果", "員工申訴說明", "撤銷原因", "主管回覆", "審核人", "審核日期"];
  const detail = [head], per = {};
  const TYPES = ["報工不確實", "品檢不確實", "製作報廢", "作業缺失"];
  tickets.forEach((r) => {
    const e = emps[r.target_id] || {}, c = Admin.redCounts(r);
    const result = r.void_at ? (r.appeal_at ? "申訴通過，已撤銷" : "已撤銷") : r.appeal_at && !r.decided_at ? "申訴審核中" : r.keep ? "申訴受理，紅單保留" : r.decided_at ? "申訴不通過" : "成立";
    const said = r.appeal_at ? [r.appeal_reason ? why(r.appeal_reason) : "", r.appeal_note || ""].filter(Boolean).join("｜") : "";
    detail.push([fmtDate(r.inspected_at || r.created_at), e.name || "", e.team || "", r.kind || "品檢不確實", r.work_order_no || "", r.station || "",
      r.description || "", c, result, said, r.void_at ? r.void_reason || "" : "", r.reply || "",
      (emps[r.decided_by] || {}).name || "", r.decided_at ? fmtDate(r.decided_at) : ""]);
    const p = per[r.target_id] || (per[r.target_id] = { name: e.name || "", team: e.team || "", n: {}, total: 0, voided: 0, pending: 0 });
    if (c === "是") { const k = r.kind || "品檢不確實"; p.n[k] = (p.n[k] || 0) + 1; p.total++; }
    else if (c === "否") p.voided++; else p.pending++;
  });
  const sum = [["姓名", "組別", ...TYPES, "異常合計", "撤銷（不算）", "申訴審核中"]];
  Object.values(per).sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, "zh-Hant"))
    .forEach((p) => sum.push([p.name, p.team, ...TYPES.map((k) => p.n[k] || 0), p.total, p.voided, p.pending]));
  return { sum, detail };
};
Admin.addRedSheets = async function (wb) {
  try {
    const q = Admin.jobsQuery(), kw = String(q.kw || "").trim().toLowerCase();     // 跟報工紀錄同一套條件：有打關鍵字就不限日期
    const tickets = [];
    for (let off = 0; ; off += 1000) {
      let sel = sb.from("red_tickets").select("*");
      if (!kw) sel = sel.gte("inspected_at", q.from).lt("inspected_at", q.toNext);
      const { data, error } = await sel.order("inspected_at").order("id").range(off, off + 999);
      if (error) throw error;
      tickets.push(...(data || []));
      if ((data || []).length < 1000) break;
    }
    const { data: es, error } = await sb.from("employees").select("id,name,team");
    if (error) throw error;
    const emps = {};
    (es || []).forEach((e) => (emps[e.id] = e));
    const list = kw ? tickets.filter((r) => [(emps[r.target_id] || {}).name, r.work_order_no, r.station].some((v) => String(v || "").toLowerCase().includes(kw))) : tickets;
    if (!list.length) return;
    const x = Admin.redAoa(list, emps, (code) => t("fl_why_" + code));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(x.sum), "異常統計");
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(x.detail), "紅單與申訴");
  } catch (e) {
    toast("紅單與申訴頁沒有匯出成功：" + friendlyErr(e), "err");   // 報工紀錄照樣匯出
  }
};

// 三段時間：單張讀 jobs 自己的欄位；合併報工把批次的三段照這一列的分攤工時比例分。沒分段的留空
Admin.jobsPhaseInfo = async function (jobIds, bx) {
  const out = {};
  const put = (id, arr) => (out[id] = arr.map((v) => (v === "" ? "" : Math.round(v * 10) / 10)));
  const nums = (r) => [r.setup_minutes, r.run_minutes, r.inspect_minutes, r.incoming_minutes].map((v) => Number(v || 0));
  // 資料庫還沒升級就沒有 incoming_minutes，查詢退回舊欄位
  const sel = async (table, base, ids) => {
    const r = await sb.from(table).select(base + ",incoming_minutes").in("id", ids);
    return r.error ? sb.from(table).select(base).in("id", ids) : r;
  };
  try {
    for (let i = 0; i < jobIds.length; i += 100) {
      const { data, error } = await sel("jobs", "id,phase,status,setup_minutes,run_minutes,inspect_minutes", jobIds.slice(i, i + 100));
      if (error) throw error;
      (data || []).forEach((r) => { if (r.phase != null && r.status === "done") put(r.id, nums(r)); });
    }
  } catch (_) { /* 資料庫還沒升級：單張的留空 */ }
  try {
    const bids = [...new Set(Object.values(bx).map((r) => r.batch_id).filter(Boolean))], bs = {};
    for (let i = 0; i < bids.length; i += 100) {
      const { data, error } = await sel("job_batches", "id,station,machine,trip,mode,work_minutes,setup_minutes,run_minutes,inspect_minutes", bids.slice(i, i + 100));
      if (error) throw error;
      (data || []).forEach((b) => (bs[b.id] = b));
    }
    Object.values(bx).forEach((r) => {
      const b = bs[r.batch_id];
      if (!b || !(Number(b.work_minutes) > 0) || r.alloc_minutes == null || !(window.Batch && Batch.hasPhase(b))) return;
      put(r.id, nums(b).map((v) => (v * Number(r.alloc_minutes)) / Number(b.work_minutes)));
    });
  } catch (_) { /* 查不到就留空 */ }
  return out;
};

// 合併報工的 3 個欄位：回傳 { 報工id: { batch_no, proc_qty, alloc_minutes } }
Admin.jobsBatchInfo = async function (jobIds) {
  const out = {};
  try {
    for (let i = 0; i < jobIds.length; i += 100) {
      const { data, error } = await sb.from("jobs").select("id,batch_id,proc_qty,alloc_minutes").in("id", jobIds.slice(i, i + 100));
      if (error) throw error;
      (data || []).forEach((r) => (out[r.id] = r));
    }
    const bids = [...new Set(Object.values(out).map((r) => r.batch_id).filter(Boolean))], no = {};
    for (let i = 0; i < bids.length; i += 100) {
      const { data, error } = await sb.from("job_batches").select("id,batch_no").in("id", bids.slice(i, i + 100));
      if (error) throw error;
      (data || []).forEach((b) => (no[b.id] = b.batch_no));
    }
    Object.values(out).forEach((r) => (r.batch_no = no[r.batch_id] || ""));
  } catch (_) { return {}; }
  return out;
};

// 「報工紀錄」工作表的內容：原有 20 欄的名稱、順序、意義都不變，一張工單一列；最後加 6 欄
// 有給暫停明細（pz）時，「暫停(分)」右邊多一欄「暫停 → 再開始」
// Excel 欄寬照內容抓、第一列可篩選
Admin.niceSheet = function (aoa) {
  const ws = XLSX.utils.aoa_to_sheet(aoa), w = (v) => [...String(v == null ? "" : v)].reduce((n, c) => n + (c.charCodeAt(0) > 255 ? 2 : 1), 0);
  ws["!cols"] = aoa[0].map((_, i) => ({ wch: Math.min(60, Math.max(6, ...aoa.slice(0, 2000).map((r) => w(r[i])).map((n) => n + 2))) }));
  ws["!autofilter"] = { ref: ws["!ref"] };
  return ws;
};
Admin.jobsExportAoa = function (rows, woSku, woNames, bx, ph, pz) {
  const stMap = { running: t("status_running"), paused: t("status_paused"), done: t("status_done"), void: t("status_void") };
  const aoa = [[t("name"), t("team"), t("wo_no"), t("sku"), t("product"), t("station"), t("machine"), t("work_content"),
    t("jb_start_d"), t("jb_start_t"), t("jb_end_d"), t("jb_end_t"),
    t("jb_paused"), ...(pz ? [t("jb_pz")] : []), t("work_min"), t("qty"), t("scrap"), t("yield"), t("pg_col") + "(%)", t("note"), t("status"),
    "批次編號", "加工數量", "分攤工時(分)", "架模校正(分)", "實機加工(分)", "品檢(分)", "來料檢查(分)"]];
  rows.forEach((j) => {
    const x = (bx || {})[j.id] || {};
    const e = j.employees || {};
    const yq = Number(j.qty) || 0, ys = Number(j.scrap_qty) || 0;
    aoa.push([e.name || "", e.team || "", j.work_order_no, woSku[j.work_order_no] || "", woNames[j.work_order_no] || "",
      j.station, j.machine || "", j.work_content || "",
      j.start_at ? fmtDate(j.start_at) : "", j.start_at ? fmtTime(j.start_at) : "",
      j.end_at ? fmtDate(j.end_at) : "", j.end_at ? fmtTime(j.end_at) : "",
      Number(j.paused_minutes) || 0, ...(pz ? [pz[j.id] ? Admin.pauseText(j, pz[j.id]) : ""] : []),
      j.work_minutes != null ? Math.round(j.work_minutes) : "", j.qty != null ? j.qty : "",
      j.scrap_qty != null ? j.scrap_qty : "", App.yieldPct(yq, ys) ?? "",
      j.progress_pct != null ? Number(j.progress_pct) : "",
      j.note || "", stMap[j.status] || j.status,
      x.batch_no || "", x.proc_qty != null ? Number(x.proc_qty) : "", x.alloc_minutes != null ? Number(x.alloc_minutes) : "",
      ...((ph || {})[j.id] || ["", "", "", ""])]);
  });
  return aoa;
};

// 匯出的後半段：暫停明細工作表＋存檔
Admin._exportFinish = function (wb, rows, pz) {
  // 一次暫停一列；同一筆報工排在一起，後面帶報工的開始、結束方便對照
  const pa = [[t("date"), t("name"), t("team"), t("wo_no"), t("station"), "第幾次",
    t("pz_start"), t("pz_resume_h"), t("pz_min"), t("pz_reason"), t("pz_tip"), "報工開始", "報工結束", "整筆暫停(分)", t("work_min")]];
  rows.forEach((j) => {
    if (!pz[j.id]) return;
    const e = j.employees || {};
    Admin.pauseInfo(j, pz[j.id]).forEach((x, i) => pa.push([fmtDate(x.a), e.name || "", e.team || "", j.work_order_no, j.station || "", i + 1,
      fmtTime(x.a), x.to ? Admin.pauseAt({ start_at: x.a }, x.to) : "", x.min == null ? "" : x.min, x.why, x.tip,
      j.start_at ? fmtDate(j.start_at) + " " + fmtTime(j.start_at) : "", j.end_at ? fmtDate(j.end_at) + " " + fmtTime(j.end_at) : "",
      Math.round(Number(j.paused_minutes) || 0), j.work_minutes != null ? Math.round(j.work_minutes) : ""]));
  });
  if (pa.length > 1) {
    XLSX.utils.book_append_sheet(wb, Admin.niceSheet(pa), "暫停明細");
    wb.SheetNames.splice(1, 0, wb.SheetNames.pop());      // 排在「報工紀錄」後面，好找
  }

  XLSX.writeFile(wb, Admin._kw
    ? `報工紀錄_${String(Admin._kw).replace(/[\\/:*?"<>|]/g, "")}.xlsx`
    : `報工紀錄_${$("#jbFrom").value}_${$("#jbTo").value}.xlsx`);
  toast(t("export_ok", { n: rows.length }), "ok");
};

// ---------- 報工稽核（月報）：未滿N小時 / 疑似忘記按結束 / 該報工沒報工 ----------
Admin.initAudit = function () {
  if (!$("#auMonth").value) {
    const n = new Date();
    $("#auMonth").value = `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, "0")}`;
  }
  $("#btnAuQuery").onclick = Admin.loadAudit;
  $("#btnAuExport").onclick = Admin.exportAudit;
  $("#auEmp").onchange = Admin.renderAudit;
  Admin.loadAudit();
};

// 目前畫面上要顯示的稽核內容（人員下拉選了誰就只看誰）；匯出也用同一份
Admin.auditView = function () {
  const a = Admin._audit;
  if (!a) return null;
  const pick = $("#auEmp") ? $("#auEmp").value : "";
  if (!pick) return a;
  return { ...a,
    under: a.under.filter((r) => r.id === pick),
    forgot: a.forgot.filter((r) => r.id === pick),
    missing: a.missing.filter((r) => r.id === pick) };
};

Admin.loadAudit = async function () {
  const m = $("#auMonth").value;
  if (!m) return;
  const thrMin = Math.max(1, Number($("#auHours").value) || 6) * 60;
  const skipWknd = $("#auSkipSun").checked;   // 週末（六、日）不強制報工；來加班照報但不稽核
  const isWknd = (d) => d.getDay() === 0 || d.getDay() === 6;
  const from = new Date(m + "-01T00:00:00");
  const to = new Date(from.getFullYear(), from.getMonth() + 1, 1);
  const today = new Date(); today.setHours(0, 0, 0, 0);

  const { data: empsAll, error: e1 } = await sb.from("employees")
    .select("*").eq("active", true).in("role", ["員工", "組長"]).order("name");
  if (e1) return toast(t("err") + ": " + e1.message, "err");
  // 免報工的人整份稽核都不列（欄位還沒建時大家都算要報工）
  const emps = (empsAll || []).filter((e) => !e.report_exempt);

  // 該月所有報工，分頁抓完
  const jobs = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("jobs")
      .select("id,employee_id,work_order_no,station,status,start_at,end_at,work_minutes,alloc_minutes")
      .gte("start_at", from.toISOString()).lt("start_at", to.toISOString())
      .order("start_at").order("id").range(off, off + 999);
    if (error) return toast(t("err") + ": " + error.message, "err");
    jobs.push(...(data || []));
    if ((data || []).length < 1000) break;
  }

  const nameOf = {};
  (emps || []).forEach((e) => (nameOf[e.id] = e));

  // ① 每人每天已完成工時合計 → 低於門檻的列出來
  const daily = new Map();
  jobs.forEach((j) => {
    if (j.status !== "done" || j.work_minutes == null) return;
    const k = j.employee_id + "|" + fmtDate(j.start_at);
    daily.set(k, (daily.get(k) || 0) + App.jobMin(j));
  });
  const under = [];
  daily.forEach((min, k) => {
    if (min >= thrMin) return;
    const [id, day] = k.split("|");
    if (!nameOf[id]) return;
    // 週末來加班是多做的，做多做少都不列入「未滿門檻」
    if (skipWknd && isWknd(new Date(day + "T00:00:00"))) return;
    under.push({ id, name: nameOf[id].name, team: nameOf[id].team || "", day, min: Math.round(min) });
  });
  under.sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));

  // ② 疑似忘記按結束／暫停：跨日才結束、單筆超過12小時、或到現在還掛著
  const forgot = [];
  jobs.forEach((j) => {
    const info = nameOf[j.employee_id];
    if (!info) return;
    const st = new Date(j.start_at);
    if (j.status === "void") return;
    if (j.status !== "done") {
      if (fmtDate(st) < fmtDate(new Date())) {
        forgot.push({ job: j.id, id: j.employee_id, name: info.name, team: info.team || "", day: fmtDate(st), wo: j.work_order_no, station: j.station || "",
          kind: t("au_kind_open"), hrs: Math.round((Date.now() - st) / 360000) / 10 });
      }
      return;
    }
    if (!j.end_at) return;
    const en = new Date(j.end_at);
    const span = (en - st) / 3600000;
    if (fmtDate(st) !== fmtDate(en) || span > 13) {
      forgot.push({ job: j.id, id: j.employee_id, name: info.name, team: info.team || "", day: fmtDate(st), wo: j.work_order_no, station: j.station || "",
        kind: fmtDate(st) !== fmtDate(en) ? t("au_kind_overnight") : t("au_kind_long"), hrs: Math.round(span * 10) / 10 });
    }
  });
  forgot.sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));

  // ③ 應報工卻整天沒報工（連進行中都沒有）：只看已過去的工作日
  const hasAny = new Set(jobs.map((j) => j.employee_id + "|" + fmtDate(j.start_at)));
  const missing = [];
  (emps || []).forEach((e) => {
    const days = [];
    for (let d = new Date(from); d < to && d < today; d.setDate(d.getDate() + 1)) {
      if (skipWknd && isWknd(d)) continue;
      if (!hasAny.has(e.id + "|" + fmtDate(d))) days.push(fmtDate(d).slice(5));
    }
    if (days.length) missing.push({ id: e.id, name: e.name, team: e.team || "", n: days.length, days });
  });
  missing.sort((a, b) => b.n - a.n || a.name.localeCompare(b.name));

  Admin._audit = { month: m, thrH: thrMin / 60, under, forgot, missing };

  // 人員下拉（保留原本選的人）
  const sel = $("#auEmp");
  const keep = sel.value;
  sel.innerHTML = `<option value="">${t("au_all_emp")}</option>` +
    emps.map((e) => `<option value="${e.id}">${esc(e.name)}${e.team ? "（" + esc(e.team) + "）" : ""}</option>`).join("");
  if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;

  Admin.renderAudit();
};

Admin.renderAudit = function () {
  const a = Admin.auditView();
  if (!a) return;
  const none = `<p class="muted" style="margin:0">${t("au_none")}</p>`;

  const t1 = a.under.length ? `<div style="overflow-x:auto"><table>
    <tr><th>${t("date")}</th><th>${t("name")}</th><th>${t("team")}</th><th class="r">${t("au_day_min")}</th></tr>
    ${a.under.map((r) => `<tr><td>${r.day}</td><td>${esc(r.name)}</td><td>${esc(r.team)}</td>
      <td class="r"><strong class="${r.min < a.thrH * 30 ? "y-bad" : "y-warn"}">${r.min}</strong>（${Math.round(r.min / 6) / 10} ${t("au_h")}）</td></tr>`).join("")}
  </table></div>` : none;

  const t2 = a.forgot.length ? `<div style="overflow-x:auto"><table>
    <tr><th>${t("date")}</th><th>${t("name")}</th><th>${t("team")}</th><th>${t("wo_no")}</th><th>${t("station")}</th><th>${t("au_kind")}</th><th class="r">${t("au_hrs")}</th><th></th></tr>
    ${a.forgot.map((r) => `<tr><td>${r.day}</td><td>${esc(r.name)}</td><td>${esc(r.team)}</td><td>${esc(r.wo)}</td><td>${esc(r.station)}</td>
      <td>${r.kind}</td><td class="r y-bad"><strong>${r.hrs}</strong></td>
      <td><button class="btn small" data-go="${esc(r.job)}" data-day="${r.day}">${t("au_go")}</button></td></tr>`).join("")}
  </table></div>` : none;

  const t3 = a.missing.length ? `<div style="overflow-x:auto"><table>
    <tr><th>${t("name")}</th><th>${t("team")}</th><th class="r">${t("au_n_days")}</th><th>${t("au_days")}</th></tr>
    ${a.missing.map((r) => `<tr><td>${esc(r.name)}</td><td>${esc(r.team)}</td>
      <td class="r"><strong class="${r.n >= 5 ? "y-bad" : "y-warn"}">${r.n}</strong></td>
      <td style="white-space:normal">${r.days.join("、")}</td></tr>`).join("")}
  </table></div>` : none;

  $("#auResult").innerHTML = `
    <div class="card"><h3>${t("au_s1", { h: a.thrH })} <small class="muted">${a.under.length}</small></h3>${t1}</div>
    <div class="card"><h3>${t("au_s2")} <small class="muted">${a.forgot.length}</small></h3>${t2}
      <p class="muted" style="font-size:13px;margin:8px 0 0">${t("au_s2_hint")}</p></div>
    <div class="card"><h3>${t("au_s3")} <small class="muted">${a.missing.length}</small></h3>${t3}</div>`;
  $$("#auResult [data-go]").forEach((b) => (b.onclick = () => Admin.openJob(b.dataset.day, b.dataset.go)));
};

Admin.exportAudit = function () {
  const a = Admin.auditView();   // 選了單人就只匯出那個人
  if (!a || (!a.under.length && !a.forgot.length && !a.missing.length)) return toast(t("no_data"), "err");
  const wb = XLSX.utils.book_new();
  const s1 = [[t("date"), t("name"), t("team"), t("au_day_min")]];
  a.under.forEach((r) => s1.push([r.day, r.name, r.team, r.min]));
  const s2 = [[t("date"), t("name"), t("team"), t("wo_no"), t("station"), t("au_kind"), t("au_hrs")]];
  a.forgot.forEach((r) => s2.push([r.day, r.name, r.team, r.wo, r.station, r.kind, r.hrs]));
  const s3 = [[t("name"), t("team"), t("au_n_days"), t("au_days")]];
  a.missing.forEach((r) => s3.push([r.name, r.team, r.n, r.days.join("、")]));
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s1), "未滿門檻");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s2), "疑似忘記按結束");
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(s3), "沒報工");
  XLSX.writeFile(wb, `報工稽核_${a.month}.xlsx`);
  toast(t("ok"), "ok");
};

// ============================================================
//  委外追蹤：委外站（加工戶）補上「送出 → 回廠」兩個時間點
//  廠商與站別由 ERP 加工製程單自動帶入，只有這兩個動作要人登記。
//  待送出＝前一站已做滿數量、還沒登記送出。誰送誰按，指派是選配。
// ============================================================
Admin.initOs = function () {
  Admin.osTab = Admin.osTab || "out";
  $$("#osSeg button").forEach((b) => {
    b.onclick = () => { Admin.osTab = b.dataset.v; Admin.renderOs(); };
  });
  $("#btnOsRefresh").onclick = Admin.loadOs;
  $("#btnOsCancel").onclick = () => $("#osModal").classList.add("hide");
  Admin.loadOs();
};

Admin.loadOs = async function () {
  // 只看目前還在系統裡的工單（舊單清掉後不會殘留）
  // 超過 1000 筆要分批抓完，不然新工單會漏掉
  const every = async (make) => {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await make().range(i, i + 999);
      if (error) return { data: null, error };
      out.push(...(data || []));
      if ((data || []).length < 1000) return { data: out, error: null };
    }
  };
  const [{ data: routes, error: e1 }, { data: wos }] = await Promise.all([
    every(() => sb.from("work_order_routes").select("*").eq("station_type", "加工戶").order("work_order_no").order("seq")),
    every(() => sb.from("work_orders").select("work_order_no,product_name,customer,qty,due_date").order("work_order_no")),
  ]);
  if (e1) return toast(t("err") + ": " + e1.message, "err");
  const woMap = {};
  (wos || []).forEach((w) => (woMap[w.work_order_no] = w));
  const os = (routes || []).filter((r) => woMap[r.work_order_no]);
  const nos = [...new Set(os.map((r) => r.work_order_no))];

  // 判斷「前一站做完了沒」：要該工單的全部製程 + 報工紀錄
  const allRoutes = [], jobs = [];
  for (let i = 0; i < nos.length; i += 100) {
    const part = nos.slice(i, i + 100);
    const [{ data: rs }, { data: js }] = await Promise.all([
      sb.from("work_order_routes").select("work_order_no,seq,station,station_type").in("work_order_no", part),
      App.isBoss() ? sb.from("jobs").select("work_order_no,station,qty,status").in("work_order_no", part).eq("status", "done")
        : App.doneJobs(part).then((data) => ({ data })),
    ]);
    allRoutes.push(...(rs || []));
    jobs.push(...(js || []));
  }
  const doneQty = {};
  jobs.forEach((j) => { const k = j.work_order_no + "|" + j.station; doneQty[k] = (doneQty[k] || 0) + (Number(j.qty) || 0); });

  // 登記人／指派對象的名字
  const ids = [...new Set(os.flatMap((r) => [r.sent_by, r.back_by, r.os_assigned_to]).filter(Boolean))];
  const empMap = {};
  if (ids.length) {
    const { data: es } = await sb.from("employees").select("id,name").in("id", ids);
    (es || []).forEach((e) => (empMap[e.id] = e.name));
  }

  const today = fmtDate(new Date());
  const dayDiff = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 86400000);

  Admin._os = os.map((r) => {
    const w = woMap[r.work_order_no] || {};
    const total = Number(w.qty);
    const hasTotal = isFinite(total) && total > 0;
    // 前一站＝同工單、代碼比自己小的最後一個廠內站
    const prev = allRoutes
      .filter((x) => x.work_order_no === r.work_order_no && String(x.seq) < String(r.seq) && x.station_type === "工作站")
      .sort((a, b) => String(a.seq).localeCompare(String(b.seq))).pop();
    const prevDone = prev
      ? (hasTotal ? (doneQty[r.work_order_no + "|" + prev.station] || 0) >= total
                  : (doneQty[r.work_order_no + "|" + prev.station] || 0) > 0)
      : true;                                   // 沒有前一站（委外是第一站）就視為可送
    const state = r.back_at ? "back" : (r.sent_at ? "out" : (prevDone ? "todo" : "wait"));
    const days = r.sent_at ? dayDiff(r.sent_at, r.back_at || today) : null;
    const late = !r.back_at && r.sent_at && r.due_back && today > r.due_back ? dayDiff(r.due_back, today) : 0;
    return { ...r, w, state, days, late, prevStation: prev ? prev.seq + " " + prev.station : "",
      sentName: empMap[r.sent_by] || "", backName: empMap[r.back_by] || "", assignName: empMap[r.os_assigned_to] || "" };
  });

  Admin.renderOs();
};

Admin.renderOs = function () {
  const list = Admin._os || [];
  const out = list.filter((r) => r.state === "out");
  const todo = list.filter((r) => r.state === "todo");
  const back = list.filter((r) => r.state === "back");
  const lateN = out.filter((r) => r.late > 0).length;

  $("#osKpis").innerHTML = `
    <div class="stat"><div class="v">${out.length}</div><div class="l">${t("os_k_out")}</div></div>
    <div class="stat"><div class="v" style="color:${lateN ? "var(--err)" : "inherit"}">${lateN}</div><div class="l">${t("os_k_late")}</div></div>
    <div class="stat"><div class="v" style="color:${todo.length ? "var(--warn)" : "inherit"}">${todo.length}</div><div class="l">${t("os_k_todo")}</div></div>
    <div class="stat"><div class="v">${back.length}</div><div class="l">${t("os_k_back")}</div></div>`;
  $$("#osSeg button").forEach((b) => b.classList.toggle("active", b.dataset.v === Admin.osTab));

  const box = $("#osTable");
  const rows = Admin.osTab === "todo" ? todo : (Admin.osTab === "back" ? back : out);
  if (!rows.length) { box.innerHTML = `<p class="muted">${t("os_empty")}</p>`; return; }
  const wo = (r) => `${esc(r.work_order_no)}<div class="job-sub">${esc((r.w || {}).product_name || "")}</div>`;
  const canAssign = ["主管", "組長"].includes(App.ME && App.ME.role);

  if (Admin.osTab === "todo") {
    rows.sort((a, b) => String((a.w || {}).due_date || "9999").localeCompare(String((b.w || {}).due_date || "9999")));
    box.innerHTML = `<table><tr><th>${t("wo_no")}</th><th>${t("os_seq")}</th><th>${t("os_vendor")}</th>
      <th>${t("os_prev")}</th><th class="r">${t("ld_due")}</th><th>${t("os_assigned")}</th><th></th></tr>` +
      rows.map((r) => `<tr>
        <td>${wo(r)}</td><td>${esc(r.seq)}</td><td>${esc(r.station)}</td>
        <td>${esc(r.prevStation)}</td>
        <td class="r"${(r.w || {}).due_date && (r.w || {}).due_date < fmtDate(new Date()) ? ' style="color:var(--err)"' : ""}>${(r.w || {}).due_date || "—"}</td>
        <td>${r.assignName ? esc(r.assignName) : `<span class="muted">—</span>`}</td>
        <td style="white-space:nowrap">
          <button class="btn small go" data-os="send" data-wo="${esc(r.work_order_no)}" data-seq="${esc(r.seq)}">${t("os_do_send")}</button>
          ${canAssign ? `<button class="btn small ghost" data-os="assign" data-wo="${esc(r.work_order_no)}" data-seq="${esc(r.seq)}">${t("os_do_assign")}</button>` : ""}
        </td></tr>`).join("") + `</table>`;
  } else if (Admin.osTab === "out") {
    rows.sort((a, b) => b.late - a.late || String(a.due_back || "9999").localeCompare(String(b.due_back || "9999")));
    box.innerHTML = `<table><tr><th>${t("wo_no")}</th><th>${t("os_vendor")}</th><th class="r">${t("os_sent_at")}</th>
      <th class="r">${t("os_sent_qty")}</th><th class="r">${t("os_due_back")}</th><th class="r">${t("os_days")}</th>
      <th>${t("status")}</th><th>${t("os_sent_by")}</th><th></th></tr>` +
      rows.map((r) => `<tr>
        <td>${wo(r)}</td><td>${esc(r.station)}</td><td class="r">${r.sent_at || ""}</td>
        <td class="r">${r.sent_qty != null ? r.sent_qty : ""}</td><td class="r">${r.due_back || "—"}</td>
        <td class="r"><strong${r.late > 0 ? ' class="y-bad"' : ""}>${r.days} ${t("os_day")}</strong></td>
        <td>${r.late > 0 ? `<span class="badge" style="background:rgba(248,113,113,.2);color:#fca5a5">${t("os_late", { n: r.late })}</span>`
          : `<span class="badge go">${t("pg_ontrack")}</span>`}</td>
        <td>${esc(r.sentName)}</td>
        <td><button class="btn small primary" data-os="back" data-wo="${esc(r.work_order_no)}" data-seq="${esc(r.seq)}">${t("os_do_back")}</button>${Admin.osFixButtons(r)}</td>
      </tr>`).join("") + `</table>`;
  } else {
    rows.sort((a, b) => String(b.back_at || "").localeCompare(String(a.back_at || "")));
    box.innerHTML = `<table><tr><th>${t("wo_no")}</th><th>${t("os_vendor")}</th><th class="r">${t("os_sent_at")}</th>
      <th class="r">${t("os_back_at")}</th><th class="r">${t("os_days")}</th><th class="r">${t("os_qty_pair")}</th>
      <th class="r">${t("sr_col_bad")}</th><th class="r">${t("os_vendor_yield")}</th><th>${t("os_back_by")}</th><th></th></tr>` +
      rows.map((r) => {
        const ok = Number(r.back_qty) || 0, ng = Number(r.back_ng) || 0;
        const y = (ok + ng) ? Math.round(ok / (ok + ng) * 1000) / 10 : null;
        return `<tr>
          <td>${wo(r)}</td><td>${esc(r.station)}</td><td class="r">${r.sent_at || ""}</td>
          <td class="r">${r.back_at || ""}</td><td class="r">${r.days} ${t("os_day")}</td>
          <td class="r">${r.sent_qty != null ? r.sent_qty : "—"} / ${r.back_qty != null ? r.back_qty : "—"}</td>
          <td class="r"${ng ? ' style="color:var(--err)"' : ""}>${ng}</td>
          <td class="r">${y == null ? "—" : `<strong class="${y >= 95 ? "y-ok" : (y >= 85 ? "y-warn" : "y-bad")}">${y}%</strong>`}</td>
          <td>${esc(r.backName)}</td><td style="white-space:nowrap">${Admin.osFixButtons(r)}</td></tr>`;
      }).join("") + `</table>`;
  }

  $$("#osTable button[data-os]").forEach((b) => {
    b.onclick = () => Admin.openOsModal(b.dataset.os, b.dataset.wo, b.dataset.seq);
  });
  Admin.bindOsFix();
};

Admin.openOsModal = async function (mode, wo, seq) {
  const r = (Admin._os || []).find((x) => x.work_order_no === wo && String(x.seq) === String(seq));
  if (!r) return;
  Admin._osPick = { mode, wo, seq };
  const name = (r.w || {}).product_name || "";
  const today = fmtDate(new Date());

  $("#osFieldsSend").classList.toggle("hide", mode !== "send");
  $("#osFieldsBack").classList.toggle("hide", mode !== "back");
  $("#osFieldsAssign").classList.toggle("hide", mode !== "assign");
  $("#osNote").value = "";

  if (mode === "send") {
    $("#osModalTitle").textContent = "📦 " + t("os_do_send");
    $("#osModalSub").textContent = `${wo} · ${name} → ${r.station}`;
    $("#osSentAt").value = today;
    $("#osSentQty").value = (r.w || {}).qty != null ? (r.w || {}).qty : "";
    $("#osDueBack").value = "";
  } else if (mode === "back") {
    $("#osModalTitle").textContent = "✅ " + t("os_do_back");
    $("#osModalSub").textContent = `${wo} · ${name} ← ${r.station}` +
      (r.sent_qty != null ? `（${t("os_sent_qty")} ${r.sent_qty}）` : "");
    $("#osBackAt").value = today;
    $("#osBackQty").value = r.sent_qty != null ? r.sent_qty : "";
    $("#osBackNg").value = 0;
  } else {
    $("#osModalTitle").textContent = "👤 " + t("os_do_assign");
    $("#osModalSub").textContent = `${wo} · ${name} → ${r.station}`;
    const { data: emps } = await sb.from("employees").select("id,name,team")
      .eq("active", true).in("role", ["員工", "組長"]).order("name");
    $("#osEmp").innerHTML = (emps || []).map((e) =>
      `<option value="${e.id}"${e.id === r.os_assigned_to ? " selected" : ""}>${esc(e.name)}${e.team ? "（" + esc(e.team) + "）" : ""}</option>`).join("");
  }
  $("#btnOsConfirm").onclick = Admin.confirmOs;
  $("#osModal").classList.remove("hide");
};

Admin.confirmOs = async function () {
  const p = Admin._osPick;
  if (!p) return;
  const note = $("#osNote").value.trim() || null;
  const num = (v) => (v === "" || v == null ? null : Number(v));
  let res;
  if (p.mode === "send") {
    if (!$("#osSentAt").value) return toast(t("os_need_date"), "err");
    res = await sb.rpc("os_send", { p_wo: p.wo, p_seq: p.seq, p_sent_at: $("#osSentAt").value,
      p_qty: num($("#osSentQty").value), p_due_back: $("#osDueBack").value || null, p_note: note });
  } else if (p.mode === "back") {
    if (!$("#osBackAt").value) return toast(t("os_need_date"), "err");
    res = await sb.rpc("os_back", { p_wo: p.wo, p_seq: p.seq, p_back_at: $("#osBackAt").value,
      p_qty: num($("#osBackQty").value), p_ng: num($("#osBackNg").value) || 0, p_note: note });
  } else {
    res = await sb.rpc("os_assign", { p_wo: p.wo, p_seq: p.seq, p_employee_id: $("#osEmp").value });
  }
  if (res && res.error) return toast(rpcErr(res.error), "err");
  $("#osModal").classList.add("hide");
  toast(t("saved"), "ok");
  Admin.loadOs();
};

// ---------- 每日站別回報：一天 × 一站 = 一張卡，可匯出圖片傳主管 ----------
Admin.initStReport = function () {
  if (!$("#srDate").value) $("#srDate").value = fmtDate(new Date());
  if (!$("#srDate2").value) $("#srDate2").value = $("#srDate").value;
  // 起日晚於迄日時，把迄日拉到起日
  $("#srDate").onchange = () => {
    if ($("#srDate2").value < $("#srDate").value) $("#srDate2").value = $("#srDate").value;
    Admin.loadStReport();
  };
  $("#srDate2").onchange = Admin.loadStReport;
  $("#btnSrQuery").onclick = Admin.loadStReport;
  $("#srView").onchange = Admin.buildStReport;
  $("#srStation").onchange = Admin.renderStReport;
  $("#btnSrImg").onclick = Admin.exportStImg;
  $("#btnSrXls").onclick = Admin.exportStExcel;
  $("#btnSrA4").onclick = Admin.printStA4;
  Admin.loadStReport();
};

// 合併報工每張單分到的「機台時間」：{ "批次|工單": 分鐘 }。兩個人一起做同一批，機台還是只跑一次
Admin.batchItemMin = async function (jobs) {
  const out = {};
  try {
    const rows = await App.fetchIn(jobs.map((j) => j.batch_id).filter(Boolean), (part) => sb.from("job_batch_items")
      .select("batch_id,work_order_no,alloc_minutes").in("batch_id", part).order("batch_id").order("work_order_no"));
    rows.forEach((r) => { if (r.alloc_minutes != null) out[r.batch_id + "|" + r.work_order_no] = Number(r.alloc_minutes); });
  } catch (_) { /* 讀不到就用個人的分攤工時 */ }
  return out;
};

Admin.loadStReport = async function () {
  const day = $("#srDate").value;
  let day2 = $("#srDate2").value || day;
  if (!day) return;
  if (day2 < day) day2 = day;
  const from = new Date(day + "T00:00:00");
  const next = new Date(day2 + "T00:00:00"); next.setDate(next.getDate() + 1);
  // 區間可能很多筆（例如整個月），分頁抓，一次 1000 筆
  const jobs = [];
  for (let off = 0; ; off += 1000) {
    const { data, error } = await sb.from("jobs")
      .select("work_order_no,station,machine,start_at,end_at,work_minutes,alloc_minutes,batch_id,qty,scrap_qty,progress_pct,employees(name)")
      .eq("status", "done")
      .gte("start_at", from.toISOString()).lt("start_at", next.toISOString())
      .order("start_at", { ascending: true }).order("id")
      .range(off, off + 999);
    if (error) return toast(t("err") + ": " + error.message, "err");
    jobs.push(...(data || []));
    if (!data || data.length < 1000) break;
  }

  // 品名要回 work_orders 查（分批避免網址過長）
  const nos = [...new Set(jobs.map((j) => j.work_order_no).filter(Boolean))];
  const woMap = {};
  for (let i = 0; i < nos.length; i += 100) {
    const { data: wos } = await sb.from("work_orders")
      .select("work_order_no,product_name").in("work_order_no", nos.slice(i, i + 100));
    (wos || []).forEach((w) => (woMap[w.work_order_no] = w.product_name || ""));
  }

  Admin._srJobs = jobs;
  Admin._srItemMin = await Admin.batchItemMin(jobs);
  Admin._srWoMap = woMap;
  Admin.buildStReport();
};

// 區間標籤：單日顯示「日期（星期）」，多日顯示「起 ～ 迄」
Admin.srRange = function () {
  const a = $("#srDate").value;
  const b = $("#srDate2").value || a;
  if (!b || b <= a) return { a, b: a, label: `${a}（${t("wd" + new Date(a + "T00:00:00").getDay())}）`, file: a };
  return { a, b, label: `${a} ～ ${b}`, file: `${a}_${b}` };
};

// 依指定視角把區間內報工彙總成群組（畫面與匯出共用）
Admin.srAggregate = function (mode) {
  const byMach = mode === "machine", byEmp = mode === "emp", byWo = mode === "wo";
  const jobs = Admin._srJobs || [];
  const woMap = Admin._srWoMap || {};
  const gMap = new Map(), itemMin = Admin._srItemMin || {}, seen = new Set();
  jobs.forEach((j) => {
    const key = (byWo ? j.work_order_no : byEmp ? (j.employees && j.employees.name)
      : byMach ? j.machine : j.station) || t("unspecified");
    if (!gMap.has(key)) gMap.set(key, new Map());
    const wm = gMap.get(key);
    // 機台／員工視角：同一張單的不同站要分列，所以子鍵帶站別
    const sub = (byMach || byEmp || byWo) ? j.work_order_no + "|" + (j.station || "") : j.work_order_no;
    if (!wm.has(sub)) {
      wm.set(sub, { wo: j.work_order_no, name: woMap[j.work_order_no] || "", st: j.station || "", machs: new Set(), makers: new Set(), prod: 0, mach: 0, qty: 0, scrap: 0, pct: null });
    }
    const x = wm.get(sub);
    if (j.employees && j.employees.name) x.makers.add(j.employees.name);
    if (j.machine) x.machs.add(j.machine);
    // 同一天報好幾次，完成度取最高的那個（進度只會往前）
    if (j.progress_pct != null) x.pct = Math.max(x.pct == null ? -1 : x.pct, Number(j.progress_pct));
    // 生產時間＝開始到結束（含暫停）；沒有結束時間就退回實際工時
    const wall = (j.start_at && j.end_at)
      ? Math.round((new Date(j.end_at) - new Date(j.start_at)) / 60000)
      : Math.round(Number(j.work_minutes) || 0);
    // 合併報工：整段時間只算這張單分到的部分。
    //   看員工 → 用他自己的分攤工時；看機台、站別、工單 → 一批一張單只算一次（多人同做，機台不會變兩倍）
    let mins = Number(j.work_minutes) || 0, share = 1;
    if (j.batch_id) {
      const bk = j.batch_id + "|" + j.work_order_no, whole = mins;
      if (byEmp || itemMin[bk] == null) mins = App.jobMin(j);
      else { mins = seen.has(bk) ? 0 : itemMin[bk]; seen.add(bk); }
      share = whole > 0 ? mins / whole : 0;
    }
    x.prod += Math.max(0, wall) * share;
    x.mach += mins;
    x.qty += Number(j.qty) || 0;
    x.scrap += Number(j.scrap_qty) || 0;
  });
  gMap.forEach((wm) => wm.forEach((x) => { x.prod = Math.round(x.prod); x.mach = Math.round(x.mach); }));
  return [...gMap.entries()]
    .map(([station, wm]) => ({ station, rows: [...wm.values()].sort((a, b) => b.qty - a.qty) }))
    .sort((a, b) => b.rows.reduce((s, r) => s + r.mach, 0) - a.rows.reduce((s, r) => s + r.mach, 0));
};

// 畫面：依目前選的視角重建卡片與篩選下拉（切視角不用重新查資料庫）
Admin.buildStReport = function () {
  const mode = $("#srView").value;
  const byMach = mode === "machine", byEmp = mode === "emp", byWo = mode === "wo";
  Admin._srData = Admin.srAggregate(mode);

  const sel = $("#srStation");
  const keep = sel.value;
  sel.innerHTML = `<option value="">${t(byEmp ? "sr_all_e" : byWo ? "sr_all_w" : byMach ? "sr_all_m" : "sr_all", { n: Admin._srData.length })}</option>` +
    Admin._srData.map((g) => {
      const v = String(g.station).replace(/"/g, "&quot;");
      return `<option value="${v}">${esc(g.station)}</option>`;
    }).join("");
  if ([...sel.options].some((o) => o.value === keep)) sel.value = keep;
  Admin.renderStReport();
};

// 完成度顯示：100% 綠字「已完成」，其他藍色小標籤，沒填就留白
Admin.pgCell = function (pct) {
  if (pct == null) return `<span class="muted">—</span>`;
  if (Number(pct) >= 100) return `<strong class="y-ok">${t("pg_done")}</strong>`;
  return `<span class="pgtag">${pct}%</span>`;
};

Admin.renderStReport = function () {
  const rng = Admin.srRange();
  const pick = $("#srStation").value;
  const groups = (Admin._srData || []).filter((g) => !pick || g.station === pick);
  const box = $("#srCards");
  if (!groups.length) { box.innerHTML = `<div class="card"><p class="muted">${t("sr_no_data")}</p></div>`; return; }

  const yieldCell = (qty, scrap) => {
    const tot = qty + scrap;
    if (!tot) return `<span class="muted">—</span>`;
    const p = qty / tot * 100;
    const cls = p >= 95 ? "y-ok" : (p >= 85 ? "y-warn" : "y-bad");
    return `<strong class="${cls}">${(Math.round(p * 10) / 10)}%</strong>`;
  };

  box.innerHTML = groups.map((g) => {
    const sum = g.rows.reduce((a, r) => ({ prod: a.prod + r.prod, mach: a.mach + r.mach, qty: a.qty + r.qty, scrap: a.scrap + r.scrap }),
      { prod: 0, mach: 0, qty: 0, scrap: 0 });
    const maxQty = Math.max(1, ...g.rows.map((r) => r.qty));
    const mode = $("#srView").value;
    const byMach = mode === "machine", byEmp = mode === "emp", byWo = mode === "wo";
    const body = g.rows.map((r) => `<tr>
      <td>${esc(r.wo)}${byWo ? '<div class="sr-bar" style="width:${Math.max(4, Math.round(r.qty / maxQty * 100))}%"></div>' : ""}</td>
      ${byWo ? "" : `<td>${esc(r.name)}<div class="sr-bar" style="width:${Math.max(4, Math.round(r.qty / maxQty * 100))}%"></div></td>`}
      ${(byMach || byEmp || byWo) ? `<td>${esc(r.st)}</td>` : ""}
      ${byEmp ? `<td>${esc([...r.machs].join("、"))}</td>` : `<td>${esc([...r.makers].join("、"))}</td>`}
      <td class="r">${r.prod}</td><td class="r">${r.mach}</td>
      <td class="r">${r.qty}</td><td class="r">${r.scrap || 0}</td>
      <td class="r">${Admin.pgCell(r.pct)}</td>
      <td class="r">${yieldCell(r.qty, r.scrap)}</td></tr>`).join("");
    return `<div class="sr-card">
      <div class="sr-head">
        <span class="nm">${byEmp ? "👷" : byWo ? "📋" : byMach ? "🖥" : "🔧"} ${esc(g.station)}${byWo && g.rows[0] && g.rows[0].name ? "　" + esc(g.rows[0].name) : ""}</span>
        <span class="dt">${rng.label}｜${t("sr_title_line")}</span>
      </div>
      <div class="sr-sums">
        <span class="s">${t("sr_prod")}　<b>${sum.qty}</b> ${t("sr_pcs")}</span>
        <span class="s">${t("sr_bad")}　<b${sum.scrap ? ' style="color:#f87171"' : ""}>${sum.scrap}</b> ${t("sr_pcs")}</span>
        <span class="s">${t("sr_prod_time")}　<b>${sum.prod}</b> ${t("sr_min")}</span>
        <span class="s">${t("sr_mach_time")}　<b>${sum.mach}</b> ${t("sr_min")}</span>
        <span class="s">${t("sr_yield")}　${yieldCell(sum.qty, sum.scrap)}</span>
      </div>
      <div style="overflow-x:auto"><table>
        <tr><th>${t("wo_no")}</th>${byWo ? "" : `<th>${t("product")}</th>`}${(byMach || byEmp || byWo) ? `<th>${t("station")}</th>` : ""}<th>${byEmp ? t("machine") : t("sr_col_maker")}</th>
          <th class="r">${t("sr_col_prod_time")}</th><th class="r">${t("sr_col_mach_time")}</th>
          <th class="r">${t("sr_col_qty")}</th><th class="r">${t("sr_col_bad")}</th>
          <th class="r">${t("pg_col")}</th><th class="r">${t("sr_col_yield")}</th></tr>
        ${body}
      </table></div>
      <p class="sr-foot">${t("sr_foot")}</p>
    </div>`;
  }).join("");
};

// 匯出 Excel：一天一個檔，站別／機台／員工三種視角一次包進去
// （每視角兩張工作表：總表＝一組一列、明細＝完整攤平），共六張。
Admin.exportStExcel = function () {
  const day = Admin.srRange().file;
  const pct = (qty, scrap) => (qty + scrap) ? Math.round(qty / (qty + scrap) * 1000) / 10 : "";
  const wb = XLSX.utils.book_new();
  let any = false;

  [["station", "站別"], ["machine", "機台"], ["emp", "員工"], ["wo", "工單"]].forEach(([mode, tag]) => {
    const byMach = mode === "machine", byEmp = mode === "emp", byWo = mode === "wo";
    const groups = Admin.srAggregate(mode);
    if (!groups.length) return;
    any = true;
    const gLabel = byWo ? t("wo_no") : byEmp ? t("name") : byMach ? t("machine") : t("station");

    const sum1 = [[gLabel, t("sr_col_qty"), t("sr_col_bad"), t("sr_col_prod_time"), t("sr_col_mach_time"), t("sr_col_yield") + "(%)"]];
    groups.forEach((g) => {
      const s = g.rows.reduce((a, r) => ({ prod: a.prod + r.prod, mach: a.mach + r.mach, qty: a.qty + r.qty, scrap: a.scrap + r.scrap }),
        { prod: 0, mach: 0, qty: 0, scrap: 0 });
      sum1.push([g.station, s.qty, s.scrap, s.prod, s.mach, pct(s.qty, s.scrap)]);
    });

    const head2 = [gLabel, t("wo_no"), t("product")];
    if (byMach || byEmp || byWo) head2.push(t("station"));
    head2.push(byEmp ? t("machine") : t("sr_col_maker"));
    head2.push(t("sr_col_prod_time"), t("sr_col_mach_time"), t("sr_col_qty"), t("sr_col_bad"),
      t("pg_col") + "(%)", t("sr_col_yield") + "(%)");
    const det = [head2];
    groups.forEach((g) => g.rows.forEach((r) => {
      const row = [g.station, r.wo, r.name];
      if (byMach || byEmp || byWo) row.push(r.st);
      row.push(byEmp ? [...r.machs].join("、") : [...r.makers].join("、"));
      row.push(r.prod, r.mach, r.qty, r.scrap || 0, r.pct == null ? "" : Number(r.pct), pct(r.qty, r.scrap));
      det.push(row);
    }));

    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(sum1), `${tag}總表`);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(det), `${tag}明細`);
  });

  if (!any) return toast(t("no_data"), "err");

  // 每筆報工原始明細（區間匯出時才看得出每天做了什麼）
  const woMap = Admin._srWoMap || {};
  const raw = [["開始日期", "開始時間", "結束日期", "結束時間", "工單號碼", "品名", "站別", "機台", "員工", "生產時間(分)", "機台時間(分)", "產出", "不良", "完成度(%)"]];
  (Admin._srJobs || []).forEach((j) => {
    const st = j.start_at ? new Date(j.start_at) : null;
    const en = j.end_at ? new Date(j.end_at) : null;
    const wall = (st && en) ? Math.round((en - st) / 60000) : Math.round(Number(j.work_minutes) || 0);
    raw.push([st ? fmtDate(st) : "", st ? fmtTime(st) : "", en ? fmtDate(en) : "", en ? fmtTime(en) : "",
      j.work_order_no, woMap[j.work_order_no] || "", j.station || "", j.machine || "", (j.employees && j.employees.name) || "",
      Math.max(0, wall), Math.round(App.jobMin(j)), Number(j.qty) || 0, Number(j.scrap_qty) || 0,
      j.progress_pct == null ? "" : Number(j.progress_pct)]);
  });
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(raw), "報工明細");
  XLSX.writeFile(wb, `每日生產回報_${day}.xlsx`);
  toast(t("ok"), "ok");
};

// A4 列印：白底正式報表，一組一頁——跟著目前選的視角走（站別／機台／員工）
Admin.buildStA4Html = function () {
  const rng = Admin.srRange();
  const day = rng.file;
  const mode = $("#srView").value;
  const byMach = mode === "machine", byEmp = mode === "emp", byWo = mode === "wo";
  const title = byWo ? "每日工單生產回報" : byEmp ? "每日員工生產回報" : byMach ? "每日機台生產回報" : "每日站別生產回報";
  const icon = byWo ? "📋" : byEmp ? "👷" : byMach ? "🖥" : "🔧";
  const groups = Admin.srAggregate(mode);
  if (!groups.length) return null;
  const pct = (q, s) => (q + s) ? Math.round(q / (q + s) * 1000) / 10 + "%" : "—";
  const cls = (q, s) => { if (!(q + s)) return ""; const p = q / (q + s) * 100; return p >= 95 ? "g" : (p >= 85 ? "y" : "b"); };
  const now = new Date();
  const stamp = `${fmtDate(now)} ${fmtTime(now)}`;

  // 中間那欄依視角換：站別視角＝製作者；機台視角＝工序站＋製作者；員工視角＝工序站＋使用機台
  const midHead = (byMach || byEmp || byWo ? `<th>工序站</th>` : "") + `<th>${byEmp ? "使用機台" : "製作者"}</th>`;

  const pages = groups.map((g, i) => {
    const s = g.rows.reduce((a, r) => ({ prod: a.prod + r.prod, mach: a.mach + r.mach, qty: a.qty + r.qty, scrap: a.scrap + r.scrap }),
      { prod: 0, mach: 0, qty: 0, scrap: 0 });
    const body = g.rows.map((r) => `<tr><td>${esc(r.wo)}</td>${byWo ? "" : `<td>${esc(r.name)}</td>`}
      ${byMach || byEmp || byWo ? `<td>${esc(r.st)}</td>` : ""}
      <td>${esc(byEmp ? [...r.machs].join("、") : [...r.makers].join("、"))}</td>
      <td class="r">${r.prod}</td><td class="r">${r.mach}</td><td class="r">${r.qty}</td><td class="r">${r.scrap || 0}</td>
      <td class="r">${r.pct == null ? "—" : (Number(r.pct) >= 100 ? "已完成" : r.pct + "%")}</td>
      <td class="r ${cls(r.qty, r.scrap)}">${pct(r.qty, r.scrap)}</td></tr>`).join("");
    // 一組保證一頁：明細列多就自動縮小字體，不讓內容溢到第二頁
    const n = g.rows.length;
    const fit = n > 34 ? " c3" : n > 26 ? " c2" : n > 16 ? " c1" : "";
    return `<div class="page${fit}">
      <div class="hd"><h1>${title}</h1><span class="co">通產工業有限公司</span></div>
      <div class="sub"><span>日期：<b>${rng.label}</b></span><span>頁次：${i + 1} / ${groups.length}</span></div>
      <div class="machine">${icon} ${esc(g.station)}${byWo && g.rows[0] && g.rows[0].name ? "　" + esc(g.rows[0].name) : ""}</div>
      <div class="sums">
        <div class="s"><div class="v">${s.qty}</div><div class="l">產出（顆）</div></div>
        <div class="s"><div class="v ${s.scrap ? "b" : ""}">${s.scrap}</div><div class="l">不良（顆）</div></div>
        <div class="s"><div class="v">${s.prod}</div><div class="l">生產時間（分）</div></div>
        <div class="s"><div class="v">${s.mach}</div><div class="l">機台時間（分）</div></div>
        <div class="s"><div class="v ${cls(s.qty, s.scrap)}">${pct(s.qty, s.scrap)}</div><div class="l">平均良率</div></div>
      </div>
      <table>
        <tr><th>工單號碼</th>${byWo ? "" : "<th>品名</th>"}${midHead}
          <th class="r">生產時間(分)</th><th class="r">機台時間(分)</th><th class="r">產出</th><th class="r">不良</th>
          <th class="r">完成度</th><th class="r">良率</th></tr>
        ${body}
      </table>
      <div class="foot">
        <div class="defs">生產時間＝開始到結束（含暫停）；機台時間＝實際運轉（扣掉暫停）。良率＝良品 ÷（良品＋報廢）。<br>
          資料來源：生產報工系統（當日已完成之報工紀錄）｜列印時間：${stamp}</div>
        <div class="signs"><div class="sg">製表</div><div class="sg">組長</div><div class="sg">主管</div></div>
      </div>
    </div>`;
  }).join("");

  return `<!DOCTYPE html><html lang="zh-Hant"><head><meta charset="UTF-8"><title>${title} ${day}</title><style>
    :root{--ink:#111;--muted:#666;--line:#ccc}
    *{box-sizing:border-box;margin:0}
    body{background:#fff;color:var(--ink);font-family:system-ui,-apple-system,"Segoe UI","Microsoft JhengHei",sans-serif}
    .page{width:210mm;min-height:296mm;max-width:100%;margin:0 auto;background:#fff;padding:14mm 12mm;display:flex;flex-direction:column;page-break-after:always}
    .hd{display:flex;justify-content:space-between;align-items:baseline;border-bottom:3px solid var(--ink);padding-bottom:6px}
    .hd h1{font-size:21px}.hd .co{font-size:13px;color:var(--muted)}
    .sub{display:flex;justify-content:space-between;font-size:14px;color:var(--muted);margin:6px 0 12px}
    .machine{font-size:26px;font-weight:800;margin:2px 0 10px}
    .sums{display:flex;border:1.5px solid var(--ink);margin-bottom:12px}
    .sums .s{flex:1;text-align:center;padding:8px 4px;border-right:1px solid var(--line)}
    .sums .s:last-child{border-right:0}
    .sums .v{font-size:23px;font-weight:800}.sums .l{font-size:12px;color:var(--muted);margin-top:2px}
    table{width:100%;border-collapse:collapse;font-size:13.5px}
    th{background:#eef2f8;border:1px solid #bbb;padding:6px;font-size:13px;white-space:nowrap}
    td{border:1px solid #ccc;padding:6px}
    .r{text-align:right}
    .g{color:#0a7c0a;font-weight:700}.y{color:#b07800;font-weight:700}.b{color:#c02626;font-weight:700}
    .foot{margin-top:auto}
    .defs{font-size:11.5px;color:var(--muted);border-top:1px solid var(--line);padding-top:8px;margin-top:14px}
    .signs{display:flex;gap:30px;margin-top:26px;font-size:14px}
    .signs .sg{flex:1;border-top:1px solid var(--ink);padding-top:6px;text-align:center;color:var(--muted)}
    /* 明細多時的縮小版：一組永遠一頁 */
    .page{page-break-inside:avoid}
    .page.c1 table{font-size:12px}   .page.c1 td,.page.c1 th{padding:4px 5px}
    .page.c1 .signs{margin-top:16px}
    .page.c2 table{font-size:10.5px} .page.c2 td,.page.c2 th{padding:2.5px 4px}
    .page.c2 .machine{font-size:20px;margin-bottom:6px}
    .page.c2 .sums .v{font-size:18px} .page.c2 .sums .s{padding:5px 3px}
    .page.c2 .signs{margin-top:12px} .page.c2 .defs{margin-top:8px}
    .page.c3 table{font-size:9px}    .page.c3 td,.page.c3 th{padding:2px 3px}
    .page.c3 .machine{font-size:18px;margin-bottom:4px}
    .page.c3 .sums .v{font-size:16px} .page.c3 .sums .s{padding:4px 2px}
    .page.c3 .signs{margin-top:10px}  .page.c3 .defs{margin-top:6px}
    /* 列印：邊界歸零、每頁鎖死 A4 高度，頁尾簽名不會被擠到下一頁 */
    @media print{
      @page{size:A4;margin:0}
      body{margin:0}
      .page{height:296mm;overflow:hidden}
    }
  </style></head><body>${pages}</body></html>`;
};

Admin.printStA4 = function () {
  const html = Admin.buildStA4Html();
  if (!html) return toast(t("no_data"), "err");
  const w = window.open("", "_blank");
  if (!w) return toast(t("err"), "err");
  w.document.write(html);
  w.document.close();
  // 等內容排版好再叫出列印
  setTimeout(() => { w.focus(); w.print(); }, 400);
};

// 匯出圖片：html2canvas 用到才載入（jsdelivr，跟 xlsx 同一個 CDN）
Admin.exportStImg = async function () {
  const box = $("#srCards");
  if (!box || !box.querySelector(".sr-card")) return toast(t("no_data"), "err");
  if (!window.html2canvas) {
    await new Promise((res) => {
      const s = document.createElement("script");
      s.src = "https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js";
      s.onload = res; s.onerror = res;
      document.head.appendChild(s);
    });
  }
  if (!window.html2canvas) return toast(t("err"), "err");
  const canvas = await html2canvas(box, { backgroundColor: "#0b1220", scale: 2 });
  const a = document.createElement("a");
  a.download = `站別回報_${Admin.srRange().file}.png`;
  a.href = canvas.toDataURL("image/png");
  a.click();
  toast(t("ok"), "ok");
};

// ---------- 員工待辦（主管檢視） ----------
Admin.loadTodos = async function () {
  const { data, error } = await sb.from("todos")
    .select("content,priority,progress,due_date,created_at,employees(name,team)")
    .order("created_at", { ascending: false }).limit(500);
  if (error) return toast(t("err") + ": " + error.message, "err");
  const rows = data || [];
  if (rows.length === 0) { $("#todosTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }
  const priColor = (n) => ({ 1: "#dc2626", 2: "#ea580c", 3: "#d97706", 4: "#0891b2", 5: "#94a3b8" }[n] || "#94a3b8");
  const head = `<tr><th>${t("date")}</th><th>${t("name")}</th><th>${t("team")}</th><th>${t("priority")}</th><th>${t("nav_todo")}</th><th>${t("todo_due")}</th><th class="r">${t("progress_col")}</th></tr>`;
  const body = rows.map((r) => {
    const e = r.employees || {}; const pg = Number(r.progress) || 0;
    return `<tr><td>${fmtDate(r.created_at)}</td><td>${esc(e.name)}</td><td>${esc(e.team)}</td>
      <td><span class="badge" style="background:${priColor(r.priority)}">${r.priority}</span></td>
      <td style="${pg >= 100 ? "text-decoration:line-through;opacity:.5" : ""}">${esc(r.content)}</td>
      <td>${r.due_date || "-"}</td><td class="r">${pg}%</td></tr>`;
  }).join("");
  $("#todosTable").innerHTML = `<table>${head}${body}</table>`;
};

// ---------- 機台管理 ----------
Admin.initMachMgr = function () {
  $("#btnMachAdd").onclick = Admin.addMachines;
  Admin.loadMachMgr();
};

Admin.addMachines = async function () {
  const raw = $("#machInput").value.trim();
  if (!raw) return;
  const names = [...new Set(raw.split(/\r?\n/).map((s) => s.trim()).filter(Boolean))];
  if (names.length === 0) return;
  const rows = names.map((n) => ({ code: n, name: n, active: true }));
  const { error } = await sb.from("machines").upsert(rows, { onConflict: "code", ignoreDuplicates: true });
  if (error) return toast(t("err") + ": " + error.message, "err");
  toast(`${t("add")} ✓ ${names.length}`, "ok");
  $("#machInput").value = "";
  Report.machines = [];           // 讓報工頁下次重抓
  Admin.loadMachMgr();
};

Admin.loadMachMgr = async function () {
  const { data, error } = await sb.from("machines").select("code,name,active").order("code");
  if (error) return toast(t("err") + ": " + error.message, "err");
  const rows = data || [];
  if (rows.length === 0) { $("#machMgrTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }
  const head = `<tr><th>${t("machine")}</th><th style="text-align:center">${t("active")}</th><th>${t("actions")}</th></tr>`;
  const body = rows.map((m) => `
    <tr data-code="${String(m.code).replace(/"/g, "&quot;")}">
      <td>${esc(m.name)}</td>
      <td style="text-align:center"><input type="checkbox" data-act ${m.active ? "checked" : ""}></td>
      <td><button class="btn small danger" data-del>${t("act_delete")}</button></td>
    </tr>`).join("");
  $("#machMgrTable").innerHTML = `<table>${head}${body}</table>`;
  $$("#machMgrTable [data-act]").forEach((c) => {
    c.onchange = async () => {
      const code = c.closest("tr").dataset.code;
      const { error } = await sb.from("machines").update({ active: c.checked }).eq("code", code);
      if (error) toast(t("err") + ": " + error.message, "err"); else { toast(t("saved"), "ok"); Report.machines = []; }
    };
  });
  $$("#machMgrTable [data-del]").forEach((b) => {
    b.onclick = async () => {
      const code = b.closest("tr").dataset.code;
      if (!confirm(t("del_ask_mach", { x: code }))) return;
      const { error } = await sb.from("machines").delete().eq("code", code);
      if (error) return toast(t("err") + ": " + error.message, "err");
      toast(t("saved_del"), "ok"); Report.machines = []; Admin.loadMachMgr();
    };
  });
};

// ---------- 前站未自主檢缺失：主管可撤銷（按錯或其實有做） ----------
//   撤銷後：缺失清單不再算，紅單由資料庫觸發器一起撤銷。下面的異常回報文字紀錄保留。
Admin.loadSelfcheck = async function () {
  const table = $("#incTable");
  if (!table) return;
  let box = document.getElementById("scVoidBox");
  if (!box) { box = document.createElement("div"); box.id = "scVoidBox"; table.parentNode.insertBefore(box, table); }
  box.innerHTML = "";
  if (!App.ME || App.ME.role !== "主管") return;
  const since = new Date(Date.now() - 31 * 864e5).toISOString();
  const { data, error } = await sb.from("selfcheck_rejects")
    .select("id,work_order_no,station,prev_station,prev_employee_id,reported_by,created_at")
    .is("voided_at", null).gte("created_at", since).order("created_at", { ascending: false }).limit(100);
  if (error || !(data || []).length) return;
  const em = await sb.from("employees").select("id,name");
  const name = {}; (em.data || []).forEach((e) => (name[e.id] = e.name));
  box.innerHTML = `<h4 style="margin:4px 0 6px">前站未自主檢缺失（近 31 天，${data.length} 筆）</h4>
    <div style="overflow-x:auto;margin-bottom:16px"><table>
    <tr><th>${t("date")}</th><th>被記缺失的人</th><th>工單</th><th>沒自主檢的站</th><th>回報人</th><th>${t("actions")}</th></tr>
    ${data.map((r) => `<tr><td>${fmtDate(r.created_at)}</td><td>${esc(name[r.prev_employee_id] || "（廠商）")}</td><td>${esc(r.work_order_no)}</td>
      <td>${esc(r.prev_station)}</td><td>${esc(name[r.reported_by] || "")}<div class="muted" style="font-size:12px">開始「${esc(r.station)}」時</div></td>
      <td><button class="btn small danger" data-scvoid="${r.id}">撤銷缺失</button></td></tr>`).join("")}
    </table></div>`;
  $$("#scVoidBox [data-scvoid]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm("確定撤銷這筆缺失？\n撤銷後不再算缺失，相關紅單也會一起撤銷，無法復原。")) return;
      b.disabled = true;
      const { error: err } = await sb.rpc("selfcheck_void", { p_id: b.dataset.scvoid });
      if (err) { b.disabled = false; return toast(t("err") + ": " + err.message, "err"); }
      toast("已撤銷缺失", "ok"); Admin.loadSelfcheck();
    };
  });
};

// ---------- 異常回報（主管檢視） ----------
Admin.loadIncidents = async function () {
  Admin.loadSelfcheck();
  const { data, error } = await sb.from("incidents")
    .select("id,category,content,status,created_at,employees(name,team)")
    .order("created_at", { ascending: false }).limit(500);
  if (error) return toast(t("err") + ": " + error.message, "err");
  const rows = data || [];
  if (rows.length === 0) { $("#incTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }
  const op = Admin.canOperate();   // 員工只能看，不出現操作欄
  const head = `<tr><th>${t("date")}</th><th>${t("name")}</th><th>${t("inc_category")}</th>
    <th>${t("inc_content")}</th><th>${t("status")}</th>${op ? `<th>${t("actions")}</th>` : ""}</tr>`;
  const body = rows.map((r) => {
    const e = r.employees || {};
    const done = r.status === "已處理";
    return `<tr><td>${fmtDate(r.created_at)}</td><td>${esc(e.name)}</td><td>${esc(r.category)}</td>
      <td style="white-space:pre-wrap">${esc(r.content)}</td>
      <td>${done ? `<span class="badge go">${t("inc_st_done")}</span>` : `<span class="badge warn">${t("inc_st_wait")}</span>`}</td>
      ${op ? `<td style="white-space:nowrap">
        <button class="btn small ${done ? "ghost" : "primary"}" data-toggle="${r.id}" data-st="${done ? "待處理" : "已處理"}">${done ? "待處理" : "標記已處理"}</button>
        <button class="btn small danger" data-del="${r.id}">${t("act_delete")}</button>
      </td>` : ""}</tr>`;
  }).join("");
  $("#incTable").innerHTML = `<table>${head}${body}</table>`;
  $$("#incTable button[data-toggle]").forEach((b) => {
    b.onclick = async () => {
      const { error } = await sb.from("incidents").update({ status: b.dataset.st }).eq("id", b.dataset.toggle);
      if (error) return toast(t("err") + ": " + error.message, "err");
      Admin.loadIncidents();
    };
  });
  $$("#incTable button[data-del]").forEach((b) => {
    b.onclick = async () => {
      const x = rows.find((r) => String(r.id) === b.dataset.del) || {};
      if (!confirm(t("del_ask", { x: ((x.employees || {}).name || "") + " " + (x.category || "") + "：" + String(x.content || "").slice(0, 30) }))) return;
      const { error } = await sb.from("incidents").delete().eq("id", b.dataset.del);
      if (error) return toast(t("err") + ": " + error.message, "err");
      toast(t("saved_del"), "ok"); Admin.loadIncidents();
    };
  });
};

// ---------- 工單指派 ----------
Admin.initAssign = async function () {
  // 員工只能看已指派清單，上面的「派工」表單整塊藏起來
  const form = $("#asFormCard");
  if (form) form.classList.toggle("hide", !Admin.canOperate());
  const emps = await sb.from("employees").select("id,name,team").eq("active", true).in("role", ["員工", "組長"]).order("name");
  $("#asEmp").innerHTML = (emps.data || []).map((e) => `<option value="${e.id}">${esc(e.name)}${e.team ? " (" + esc(e.team) + ")" : ""}</option>`).join("");
  $("#asStation").innerHTML = `<option value="">${t("any_station")}</option>`;
  // 輸入工單號後，站別下拉只列該工單的製程站
  $("#asWo").onchange = Admin.loadAssignStations;
  $("#btnAssign").onclick = Admin.doAssign;
  $("#asFilter").onchange = Admin.loadAssignList;
  Admin.loadAssignList();
};

// 輸入工單號後列出製程站，並帶出每站的預估工時。
// 工時有兩個來源，優先用實際的：
//   ① 同貨編同站過去報工的「實際工時中位數（每顆）」— 剔除單顆超過 8 小時的忘記結束紀錄
//   ② ERP 的製程時間T（work_order_routes.std_minutes）— 實際只有約 4% 有值
Admin.assignBadge = function (p) {
  // 有指定站別看顆數，沒指定看「做完幾站」——兩者單位不同，要標清楚
  const u = p.unit === "station" ? t("as_u_station") : t("as_u_qty");
  const qty = p.total ? ` <small class="muted">${p.done}/${p.total} ${u}</small>`
    : (p.done ? ` <small class="muted">${p.done} ${u}</small>` : "");
  if (p.state === "done") return `<span class="badge go">${t("as_st_done")}</span>${qty}`;
  if (p.state === "doing") return `<span class="badge warn">${t("as_st_doing")}</span>${qty}`;
  return `<span class="badge mute">${t("as_st_none")}</span>${qty}`;
};

Admin.loadAssignStations = async function () {
  const wo = $("#asWo").value.trim();
  const sel = $("#asStation");
  sel.innerHTML = `<option value="">${t("any_station")}</option>`;
  $("#asEst").innerHTML = "";
  if (!wo) return;

  const [{ data: routes }, { data: w }] = await Promise.all([
    sb.from("work_order_routes").select("seq,station,station_type,std_minutes").eq("work_order_no", wo).order("seq"),
    sb.from("work_orders").select("*").eq("work_order_no", wo).maybeSingle(),
  ]);
  const rs = routes || [];
  if (!rs.length) { $("#asEst").innerHTML = `<p class="muted" style="font-size:14px">${t("wo_not_found")}</p>`; return; }

  // 同貨編過去的實際工時
  const act = {};
  if (w && w.sku) {
    const { data: sameSku } = await sb.from("work_orders").select("work_order_no").eq("sku", w.sku).limit(500);
    const nos = (sameSku || []).map((x) => x.work_order_no);
    if (nos.length) {
      const jobs = await App.fetchIn(nos, (part) => sb.from("jobs")
        .select("station,work_minutes,alloc_minutes,qty,status").eq("status", "done").in("work_order_no", part).order("id")).catch(() => []);
      const bag = {};
      (jobs || []).forEach((j) => {
        const mins = App.jobMin(j);
        if (!isFinite(mins) || mins <= 0) return;
        const per = mins / Math.max(1, Number(j.qty) || 1);
        if (per <= 0 || per > 480) return;              // 剔除忘記按結束的離群值
        (bag[j.station] = bag[j.station] || []).push(per);
      });
      Object.entries(bag).forEach(([st, arr]) => {
        const a = [...arr].sort((x, y) => x - y);
        const m = Math.floor(a.length / 2);
        const med = a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;   // 偶數筆要取兩個中間值的平均
        act[st] = { med: Math.round(med * 10) / 10, n: a.length };
      });
    }
  }

  const qty = Number(w && w.qty);
  const hasQty = isFinite(qty) && qty > 0;
  const estOf = (r) => {
    const a = act[r.station];
    if (a) return { per: a.med, src: "actual", n: a.n };
    const s = Number(r.std_minutes);
    if (isFinite(s) && s > 0) return { per: s, src: "erp", n: 0 };
    return null;
  };

  rs.forEach((r) => {
    const e = estOf(r);
    const o = document.createElement("option");
    o.value = r.station;
    o.textContent = `${r.seq} ${r.station}` + (e ? ` · ${t("as_est")} ${e.per} ${t("minutes")}` : "");
    sel.appendChild(o);
  });

  // 下方列出全部站別的預估，方便主管抓整體節奏
  const head = `<tr><th>${t("sp_seq")}</th><th>${t("station")}</th><th class="r">${t("as_est_per")}</th>
    ${hasQty ? `<th class="r">${t("as_est_total")}</th>` : ""}<th>${t("as_est_src")}</th></tr>`;
  let sum = 0;
  const body = rs.map((r) => {
    const e = estOf(r);
    if (e) sum += e.per * (hasQty ? qty : 1);
    const src = !e ? `<span class="muted">—</span>`
      : e.src === "actual" ? `<span class="badge go">${t("as_src_actual", { n: e.n })}</span>`
      : `<span class="badge mute">${t("as_src_erp")}</span>`;
    return `<tr${r.station_type === "加工戶" ? ' style="opacity:.55"' : ""}>
      <td>${r.seq}</td><td>${esc(r.station)}</td>
      <td class="r">${e ? e.per : "—"}</td>
      ${hasQty ? `<td class="r">${e ? Math.round(e.per * qty) : "—"}</td>` : ""}
      <td>${src}</td></tr>`;
  }).join("");
  const foot = sum > 0
    ? `<p class="muted" style="font-size:14px;margin:8px 0 0">${t("as_est_sum", { n: Math.round(sum), q: hasQty ? qty : 1 })}</p>` : "";
  $("#asEst").innerHTML = `<table>${head}${body}</table>${foot}
    <p class="muted" style="font-size:13px;margin:6px 0 0">${t("as_est_note")}</p>`;
};

Admin.doAssign = async function () {
  const emp = $("#asEmp").value, wo = $("#asWo").value.trim();
  const station = $("#asStation").value || null;
  const due = $("#asDate").value || null;
  if (!emp || !wo) return toast(t("err"), "err");
  const { error } = await sb.from("assignments").upsert(
    { work_order_no: wo, employee_id: emp, station: station, due_date: due, assigned_by: App.ME.id }, { onConflict: "work_order_no,employee_id" });
  if (error) return toast(t("err") + ": " + error.message, "err");
  toast(t("ok"), "ok"); $("#asWo").value = ""; $("#asDate").value = ""; Admin.loadAssignList();
};

Admin.loadAssignList = async function () {
  const { data, error } = await sb.from("assignments")
    .select("id,work_order_no,employee_id,station,due_date,assigned_by,created_at,employees(name,team)").order("created_at", { ascending: false });
  if (error) return toast(t("err") + ": " + error.message, "err");
  let rows = data || [];
  if (rows.length === 0) { $("#assignCount").textContent = ""; $("#assignTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }
  // 客戶/品名 + 指派人名稱
  const nos = [...new Set(rows.map((r) => r.work_order_no))];
  const woMap = {};
  if (nos.length) { const { data: wos } = await sb.from("work_orders").select("work_order_no,customer,product_name,qty").in("work_order_no", nos); (wos || []).forEach((w) => (woMap[w.work_order_no] = w)); }
  const ids = [...new Set(rows.map((r) => r.assigned_by).filter(Boolean))];
  const empMap = {};
  if (ids.length) { const { data: es } = await sb.from("employees").select("id,name").in("id", ids); (es || []).forEach((e) => (empMap[e.id] = e.name)); }

  // 站別下拉要列該工單的製程站，所以一次把這批工單的路線抓回來
  const routeMap = {};
  if (nos.length) {
    const { data: rts } = await sb.from("work_order_routes").select("work_order_no,seq,station,station_type").in("work_order_no", nos).order("seq");
    (rts || []).forEach((r) => { (routeMap[r.work_order_no] = routeMap[r.work_order_no] || []).push(r); });
  }

  // 指派做到哪了：用報工紀錄自動判斷，員工不用另外按「完成」。
  //   已完成 = 該站做滿工單數量   進行中 = 有人在做或已完成部分顆數   未開始 = 完全沒紀錄
  // 不刪除已完成的指派，只是預設不顯示——刪掉就查不到「當初派給誰」。
  const doneQty = {}, running = {};      // 依「員工|工單|站」
  const woDone = {}, woRun = {};         // 依「工單|站」，不分人
  if (nos.length) {
    const { data: js } = await sb.from("jobs")
      .select("work_order_no,station,qty,status,employee_id").in("work_order_no", nos);
    (js || []).forEach((j) => {
      const st = j.station || "";
      const k = j.employee_id + "|" + j.work_order_no + "|" + st;
      const wk = j.work_order_no + "|" + st;
      if (j.status === "void") return;
      if (j.status === "done") {
        doneQty[k] = (doneQty[k] || 0) + (Number(j.qty) || 0);
        woDone[wk] = (woDone[wk] || 0) + (Number(j.qty) || 0);
      } else { running[k] = true; woRun[wk] = true; }
    });
    if (!App.isBoss()) {                       // 整張單的進度要算所有人的，不能只算自己的
      Object.keys(woDone).forEach((k) => delete woDone[k]);
      (await App.doneJobs(nos)).forEach((j) => { const wk = j.work_order_no + "|" + (j.station || ""); woDone[wk] = (woDone[wk] || 0) + (Number(j.qty) || 0); });
    }
  }
  const stateOf = (a) => {
    const w = woMap[a.work_order_no] || {};
    const total = Number(w.qty);
    const hasTotal = isFinite(total) && total > 0;

    // 有指定站別 → 看這個人在這一站做了幾顆
    if (a.station) {
      const k = a.employee_id + "|" + a.work_order_no + "|" + a.station;
      const done = doneQty[k] || 0;
      let state = "none";
      if (hasTotal ? done >= total : done > 0) state = "done";
      else if (running[k] || done > 0) state = "doing";
      return { state, done, total: hasTotal ? total : null, unit: "qty" };
    }

    // 沒指定站別 → 語意是「整張單交給你」，所以看這張工單的廠內站是不是都做完了。
    // 不能把各站的顆數相加——那是同一批貨經過不同站，加起來沒有意義。
    const inhouse = (routeMap[a.work_order_no] || []).filter((r) => r.station_type !== "加工戶");
    if (!inhouse.length) return { state: "none", done: 0, total: null, unit: "qty" };
    let okStations = 0, anyProgress = false;
    inhouse.forEach((r) => {
      const wk = a.work_order_no + "|" + r.station;
      const d = woDone[wk] || 0;
      if (hasTotal ? d >= total : d > 0) okStations++;
      if (d > 0 || woRun[wk]) anyProgress = true;
    });
    const state = okStations >= inhouse.length ? "done" : (anyProgress ? "doing" : "none");
    return { state, done: okStations, total: inhouse.length, unit: "station" };
  };
  rows = rows.map((a) => ({ ...a, _p: stateOf(a) }));

  const mode = ($("#asFilter") && $("#asFilter").value) || "open";
  if (mode === "open") rows = rows.filter((a) => a._p.state !== "done");
  else if (mode === "done") rows = rows.filter((a) => a._p.state === "done");
  $("#assignCount").textContent = t("jobs_total", { n: rows.length });
  if (!rows.length) { $("#assignTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }

  const op = Admin.canOperate();   // 員工唯讀：站別、日期顯示文字，不給改，也沒有刪除鈕
  const head = `<tr><th>${t("name")}</th><th>${t("team")}</th><th>${t("wo_no")}</th><th>${t("customer")}</th><th>${t("product")}</th><th>${t("station")}</th><th>${t("due_date")}</th><th>${t("status")}</th><th>${t("assigner")}</th>${op ? `<th>${t("actions")}</th>` : ""}</tr>`;
  const body = rows.map((a) => {
    const e = a.employees || {}; const w = woMap[a.work_order_no] || {};
    if (!op) {
      return `<tr data-aid="${a.id}"><td>${esc(e.name)}</td><td>${esc(e.team)}</td><td>${esc(a.work_order_no)}</td>
      <td>${esc(w.customer)}</td><td>${esc(w.product_name)}</td>
      <td>${esc(a.station || t("any_station"))}</td>
      <td>${a.due_date || ""}</td>
      <td style="white-space:nowrap">${Admin.assignBadge(a._p)}</td>
      <td>${esc(empMap[a.assigned_by])}</td></tr>`;
    }
    // 站別、製作日期改成可直接編輯（改了就存）
    const opts = [`<option value=""${a.station ? "" : " selected"}>${t("any_station")}</option>`]
      .concat((routeMap[a.work_order_no] || []).map((r) => {
        const v = String(r.station).replace(/"/g, "&quot;");
        return `<option value="${v}"${r.station === a.station ? " selected" : ""}>${r.seq} ${esc(r.station)}</option>`;
      }));
    // 指派時該工單還沒匯入路線的話，至少把原本的站別留住，不要被下拉洗掉
    if (a.station && !(routeMap[a.work_order_no] || []).some((r) => r.station === a.station)) {
      const v = String(a.station).replace(/"/g, "&quot;");
      opts.push(`<option value="${v}" selected>${esc(a.station)}</option>`);
    }
    return `<tr data-aid="${a.id}"><td>${esc(e.name)}</td><td>${esc(e.team)}</td><td>${esc(a.work_order_no)}</td>
      <td>${esc(w.customer)}</td><td>${esc(w.product_name)}</td>
      <td><select class="cell" data-af="station" style="min-width:130px">${opts.join("")}</select></td>
      <td><input type="date" class="cell" data-af="due_date" value="${a.due_date || ""}" style="min-width:140px"></td>
      <td style="white-space:nowrap">${Admin.assignBadge(a._p)}</td>
      <td>${esc(empMap[a.assigned_by])}</td>
      <td><button class="btn small danger" data-del="${a.id}">${t("act_delete")}</button></td></tr>`;
  }).join("");
  $("#assignTable").innerHTML = `<table>${head}${body}</table>`;
  App.cards("#assignTable");

  // 改站別 / 改日期 → 立即儲存
  $$("#assignTable [data-af]").forEach((inp) => {
    inp.onchange = async () => {
      const id = inp.closest("tr").dataset.aid;
      const f = inp.dataset.af;
      const { error } = await sb.from("assignments").update({ [f]: inp.value || null }).eq("id", id);
      if (error) return toast(t("err") + ": " + error.message, "err");
      toast(t("saved"), "ok");
    };
  });
  $$("#assignTable button[data-del]").forEach((b) => {
    b.onclick = async () => {
      if (!confirm(t("del_ask", { x: [...b.closest("tr").cells].slice(0, 3).map((c) => c.textContent.trim()).filter(Boolean).join(" ") }))) return;
      const { error } = await sb.from("assignments").delete().eq("id", b.dataset.del);
      if (error) return toast(t("err") + ": " + error.message, "err");
      toast(t("saved_del"), "ok"); Admin.loadAssignList();
    };
  });
};

// ---------- 工單進度（看板內） ----------
Admin.loadProgress = async function () {
  const q = $("#pgWo").value.trim();
  if (!q) return toast(t("query_wo_first"), "err");
  if ($("#pgIncCard")) $("#pgIncCard").classList.add("hide");   // 多筆清單時先收起異常區
  const safe = q.replace(/[,()*]/g, " ").trim();

  // 用 工單號/客戶/品名 模糊搜尋
  const { data, error } = await sb.from("work_orders")
    .select("work_order_no,customer,product_name")
    .or(`work_order_no.ilike.%${safe}%,customer.ilike.%${safe}%,product_name.ilike.%${safe}%`)
    .limit(300);
  if (error) return toast(t("err") + ": " + error.message, "err");
  const list = data || [];
  if (list.length === 0) { $("#pgInfo").innerHTML = ""; $("#pgTable").innerHTML = `<p class="muted">${t("wo_not_found")}</p>`; return; }
  if (list.length === 1) { Admin.showProgressDetail(list[0].work_order_no); return; }

  // 多筆 → 清單讓使用者點選
  $("#pgInfo").innerHTML = `<p class="muted">${t("found_n", { n: list.length })}</p>`;
  const head = `<tr><th>${t("wo_no")}</th><th>${t("customer")}</th><th>${t("product")}</th><th></th></tr>`;
  const body = list.map((w) =>
    `<tr><td>${esc(w.work_order_no)}</td><td>${esc(w.customer)}</td><td>${esc(w.product_name)}</td>
     <td><button class="btn small ghost" data-view="${String(w.work_order_no).replace(/"/g, "&quot;")}">${t("act_view")}</button></td></tr>`
  ).join("");
  $("#pgTable").innerHTML = `<table>${head}${body}</table>`;
  $$("#pgTable button[data-view]").forEach((b) => { b.onclick = () => Admin.showProgressDetail(b.dataset.view); });
};

Admin.showProgressDetail = async function (wo) {
  const [woRes, routeRes, jobRes] = await Promise.all([
    sb.from("work_orders").select("*").eq("work_order_no", wo).maybeSingle(),
    sb.from("work_order_routes").select("*").eq("work_order_no", wo).order("seq"),
    App.doneJobs([wo]).then((data) => ({ data })),
  ]);
  if (!woRes.data) { $("#pgInfo").innerHTML = ""; $("#pgTable").innerHTML = `<p class="muted">${t("wo_not_found")}</p>`; return; }
  const routes = routeRes.data || [];
  const jobs = jobRes.data || [];

  // 分批報工同一站會有多筆，要「加總顆數」而不是有紀錄就算完成。
  // 同一站名可能有好幾道（010／030 都是 CNC車床加工），所以彙總的鍵是「道次」不是站名：
  //   有 route_seq 的報工 → 歸給那一道；舊資料沒有 → 歸給該站名的第一道。
  const total = Number(woRes.data.qty);
  const hasTotal = isFinite(total) && total > 0;
  const firstSeqOf = {};
  routes.forEach((r) => { if (!(r.station in firstSeqOf)) firstSeqOf[r.station] = String(r.seq); });
  const byRoute = {};
  jobs.forEach((j) => {
    const key = (j.route_seq != null && j.route_seq !== "") ? String(j.route_seq) : firstSeqOf[j.station];
    if (key == null) return;
    if (!byRoute[key]) byRoute[key] = { qty: 0, mins: 0, last: null, names: new Set() };
    const s = byRoute[key];
    s.qty += Number(j.qty) || 0;
    s.mins += App.jobMin(j);      // 該道累計實際工時（分批做的會加總）
    if (!s.last || new Date(j.end_at) > new Date(s.last.end_at)) s.last = j;
    if (j.employees && j.employees.name) s.names.add(j.employees.name);
  });
  const closedSeq = new Set(routes.filter((r) => r.closed_at).map((r) => String(r.seq)));   // v123 手動關閉的站
  const stDone = (seq) => {
    if (closedSeq.has(String(seq))) return "done";
    const s = byRoute[String(seq)];
    if (!s) return "none";
    if (!hasTotal) return "done";                 // 沒總數可比，維持舊behaviour
    return s.qty >= total ? "done" : "partial";
  };

  const inhouse = routes.filter((r) => r.station_type === "工作站");
  const doneCount = inhouse.filter((r) => stDone(r.seq) === "done").length;
  const pct = inhouse.length ? Math.round(doneCount / inhouse.length * 100) : 0;

  // 交期狀態：已出貨看出貨日 vs 交期，沒出貨看今天 vs 交期
  const w = woRes.data;
  const due = w.due_date_original || w.due_date || null;
  const today = fmtDate(new Date());
  let stCls = "mute", stTxt = t("pg_nodue");
  if (due) {
    if (w.shipped_at) {
      if (w.shipped_at <= due) { stCls = "ok"; stTxt = t("pg_ontime"); }
      else { stCls = "late"; stTxt = t("pg_late"); }
    } else if (today > due) { stCls = "late"; stTxt = t("pg_late"); }
    else { stCls = "track"; stTxt = t("pg_ontrack"); }
  }
  $("#pgInfo").innerHTML = `<div class="pg-head">
    <div class="wo-info" style="margin:0">
      <span class="k">${t("customer")}</span><span>${esc(w.customer)}</span>
      <span class="k">${t("product")}</span><span>${esc(w.product_name)}</span>
      ${hasTotal ? `<span class="k">${t("wo_qty")}</span><span><strong>${total}</strong></span>` : ""}
      <span class="k">${t("ld_due")}</span><span><strong>${due || "—"}</strong>${w.due_changed_at ? `　<small class="muted">${t("ship_due_new")} ${w.due_date}</small>` : ""}${w.shipped_at ? `　<small class="muted">${t("ship_done")} ${w.shipped_at}</small>` : ""}</span>
      <span class="k">${t("progress_pct")}</span><span><strong>${doneCount}/${inhouse.length}（${pct}%）</strong></span>
    </div>
    <div class="pg-status ${stCls}">${stTxt}</div>
  </div>`;

  // 關閉單站（v123）：欄位存在才顯示；主管、組長可以關／重新打開
  const canClose = !!(window.Floor && Floor.ready && routes.length && ("closed_at" in routes[0]) && Admin.canOperate());
  const head = `<tr><th>#</th><th>${t("station")}</th><th>${t("status")}</th><th class="r">${t("st_qty_col")}</th>
    <th>${t("maker_done")}</th><th class="r">${t("pg_mins")}</th><th>${t("done_time")}</th>${canClose ? "<th></th>" : ""}</tr>`;
  const body = routes.map((r) => {
    const outsourced = r.station_type !== "工作站";
    const s = byRoute[String(r.seq)];
    const state = stDone(r.seq);
    let badge, cls = "";
    if (outsourced) {
      // 委外站改看送出／回廠：在外幾天、逾期就標紅，回來了就綠
      const today = fmtDate(new Date());
      const dd = (a, b) => Math.round((new Date(b + "T00:00:00") - new Date(a + "T00:00:00")) / 86400000);
      if (r.back_at) badge = `<span class="badge go">${t("os_st_back")} ${r.back_at}</span>`;
      else if (r.sent_at) {
        const late = r.due_back && today > r.due_back ? dd(r.due_back, today) : 0;
        badge = `<span class="badge ${late ? "" : "warn"}"${late ? ' style="background:rgba(248,113,113,.2);color:#fca5a5"' : ""}>` +
          `${t("os_st_out", { n: dd(r.sent_at, today) })}${late ? " · " + t("os_late", { n: late }) : ""}</span>`;
        if (late) cls = "warn-row";
      } else badge = `<span class="badge mute">${t("outsourced")}</span>`;
    }
    else if (r.closed_at) badge = `<span class="badge mute">${t("fl_closed")}</span>`;
    else if (state === "done") badge = `<span class="badge go">${t("progress_done")}</span>`;
    else if (state === "partial") { badge = `<span class="badge warn">${t("progress_partial")}</span>`; cls = "warn-row"; }
    else { badge = `<span class="badge mute">${t("progress_undone")}</span>`; cls = "warn-row"; }
    const qtyCell = s ? (hasTotal ? `${s.qty} / ${total}` : String(s.qty)) : (hasTotal ? `0 / ${total}` : "");
    const who = s ? [...s.names].join("、") : "";
    const last = s && s.last && s.last.end_at ? fmtDate(s.last.end_at) + " " + fmtTime(s.last.end_at) : "";
    // 實際工時：該站所有已完成報工的加總；有顆數時順帶算每顆平均
    const mins = s && s.mins > 0 ? Math.round(s.mins) : null;
    const per = mins && s.qty > 0 ? Math.round(s.mins / s.qty * 10) / 10 : null;
    const minCell = mins
      ? `${mins}${per ? ` <small class="muted">(${per}/${t("as_u_qty")})</small>` : ""}`
      : `<span class="muted">—</span>`;
    const wq = String(wo).replace(/"/g, "&quot;"), sq = String(r.seq).replace(/"/g, "&quot;"), stq = String(r.station).replace(/"/g, "&quot;");
    const closeCell = !canClose ? "" : `<td>${outsourced ? "" : r.closed_at
      ? (App.ME.role === "主管" ? `<button class="btn small ghost" data-route="reopen" data-wo="${wq}" data-seq="${sq}">${t("fl_reopen")}</button>` : "")
      : `<button class="btn small ghost" data-route="close" data-wo="${wq}" data-seq="${sq}" data-st="${stq}">🔒</button>`}</td>`;
    return `<tr class="${cls}"><td>${r.seq}</td><td>${esc(r.station)}</td><td>${badge}</td>
      <td class="r">${qtyCell}</td><td>${esc(who)}</td><td class="r" style="white-space:nowrap">${minCell}</td><td>${last}</td>${closeCell}</tr>`;
  }).join("");
  $("#pgTable").innerHTML = `<table>${head}${body}</table>`;
  if (canClose) Floor.bindRoute($("#pgTable"), () => Admin.showProgressDetail(wo));
  Admin.loadWoIncidents(wo);
};

// 這張工單相關的異常回報。
// incidents 表沒有工單欄位，所以用「內容有提到這個工單號」來對——
// 員工回報時內文寫了 37960 就抓得到；沒寫工單號的異常對不到，這是已知限制。
Admin.loadWoIncidents = async function (wo) {
  const card = $("#pgIncCard"), box = $("#pgIncidents");
  if (!card) return;
  card.classList.remove("hide");
  const safe = String(wo).replace(/[,()*%]/g, "");
  const { data, error } = await sb.from("incidents")
    .select("category,content,status,created_at,employees(name,team)")
    .ilike("content", `%${safe}%`)
    .order("created_at", { ascending: false }).limit(50);
  if (error) { box.innerHTML = `<p class="muted">${friendlyErr(error)}</p>`; return; }
  const rows = data || [];
  if (!rows.length) {
    box.innerHTML = `<p class="muted">${t("pg_no_inc")}</p>
      <p class="muted" style="font-size:13px">${t("pg_inc_note", { wo: esc(wo) })}</p>`;
    return;
  }
  box.innerHTML = rows.map((r) => {
    const e = r.employees || {};
    const done = r.status === "已處理";
    return `<div class="job-card" style="border-left-color:${done ? "var(--muted)" : "var(--warn)"}">
      <div class="job-head"><strong>${esc(r.category)}</strong>
        ${done ? `<span class="badge mute">${t("inc_done")}</span>` : `<span class="badge warn">${t("inc_open")}</span>`}</div>
      <div class="job-sub" style="white-space:pre-wrap;color:var(--txt)">${esc(r.content)}</div>
      <div class="job-sub">${esc(e.name)}${e.team ? `（${esc(e.team)}）` : ""} · ${fmtDate(r.created_at)} ${fmtTime(r.created_at)}</div>
    </div>`;
  }).join("") + `<p class="muted" style="font-size:13px;margin:8px 0 0">${t("pg_inc_note", { wo: esc(wo) })}</p>`;
};

// ---------- 員工管理 ----------
Object.assign(window.I18N.zh, { emp_off_self: "不能停用自己的帳號", emp_off_ask: "停用「{n}」？\n\n停用後不能登入，正在用的畫面也會被登出；以前的報工紀錄都會保留。之後可以再打勾恢復。" });
Object.assign(window.I18N.vi, { emp_off_self: "Không thể ngừng tài khoản của chính mình", emp_off_ask: "Ngừng tài khoản «{n}»?\n\nSau khi ngừng sẽ không đăng nhập được, màn hình đang dùng cũng bị đăng xuất; dữ liệu cũ vẫn giữ. Có thể đánh dấu lại để khôi phục." });
Admin.loadEmployees = async function () {
  const { data, error } = await sb.from("employees").select("*").order("created_at");
  if (error) return toast(t("err") + ": " + error.message, "err");
  const rows = data || [];
  const head = `<tr><th>${t("emp_account")}</th><th>${t("name")}</th><th>${t("team")}</th>
    <th>${t("role")}</th><th>${t("lang")}</th><th class="r pts">${t("home_target")}</th>
    <th title="${t("emp_exempt_tip")}">${t("emp_exempt")}</th>
    <th>${t("active")}</th><th>${t("actions")}</th></tr>`;
  const body = rows.map((e) => `
    <tr data-id="${e.id}">
      <td>${esc(e.account)}</td>
      <td><input class="cell" data-f="name" value="${esc(e.name)}"></td>
      <td><input class="cell" data-f="team" value="${esc(e.team)}"></td>
      <td><select class="cell" data-f="role">
        <option value="員工" ${e.role === "員工" ? "selected" : ""}>${t("employee")}</option>
        ${e.role === "組長" ? `<option value="組長" selected>${t("leader")}</option>` : ""}
        <option value="主管" ${e.role === "主管" ? "selected" : ""}>${t("manager")}</option>
      </select></td>
      <td><select class="cell" data-f="lang">
        <option value="zh" ${e.lang === "zh" ? "selected" : ""}>中文</option>
        <option value="vi" ${e.lang === "vi" ? "selected" : ""}>Tiếng Việt</option>
      </select></td>
      <td class="r pts"><input type="number" class="cell r" style="max-width:80px" min="0" step="1"
        data-target="${e.id}" value="${Home.targets.get(e.id) != null ? Home.targets.get(e.id) : ""}"
        title="${t("home_target_tip")}"></td>
      <td style="text-align:center"><input type="checkbox" data-f="report_exempt" ${e.report_exempt ? "checked" : ""} title="${t("emp_exempt_tip")}"></td>
      <td style="text-align:center"><input type="checkbox" data-f="active" ${e.active ? "checked" : ""}></td>
      <td><button class="btn small ghost" data-pw="${e.id}">${t("reset_pw")}</button></td>
    </tr>`).join("");
  $("#empTable").innerHTML = `<table>${head}${body}</table>`;

  $$("#empTable button[data-pw]").forEach((b) => {
    b.onclick = async () => {
      const pw = prompt(t("enter_new_pw"));
      if (!pw) return;
      if (pw.length < 6) return toast(t("err") + " (≥6)", "err");
      const { error } = await sb.rpc("admin_reset_password", { p_employee_id: b.dataset.pw, p_new_password: pw });
      if (error) return toast(t("err") + ": " + error.message, "err");
      toast(t("pw_reset_ok"), "ok");
    };
  });

  // 本月目標（原型：存 localStorage，不寫資料庫）
  $$("#empTable input[data-target]").forEach((inp) => {
    inp.onchange = () => {
      Home.targets.set(inp.dataset.target, inp.value);
      toast(t("saved") + "（" + t("proto") + "）", "ok");
    };
  });

  // 自動儲存（改值即更新）
  $$("#empTable [data-f]").forEach((inp) => {
    inp.onchange = async () => {
      const tr = inp.closest("tr");
      const id = tr.dataset.id;
      const f = inp.dataset.f;
      const val = inp.type === "checkbox" ? inp.checked : inp.value;
      if (f === "active" && !val) {
        if (id === App.ME.id) { inp.checked = true; return toast(t("emp_off_self"), "err"); }
        if (!confirm(t("emp_off_ask", { n: tr.querySelector('[data-f="name"]').value }))) { inp.checked = true; return; }
      }
      const { error } = await sb.from("employees").update({ [f]: val }).eq("id", id);
      if (error) { toast(friendlyErr(error), "err"); Admin.loadEmployees(); }
      else toast(t("saved"), "ok");
    };
  });

  // 新增員工
  $("#btnAddEmp").onclick = Admin.addEmployee;
};

Admin.addEmployee = async function () {
  const account = $("#neAccount").value.trim();
  const password = $("#nePassword").value;
  const name = $("#neName").value.trim();
  const team = $("#neTeam").value.trim() || null;
  const role = $("#neRole").value;
  const lang = $("#neLang").value;
  if (!account || !password || !name) return toast(t("err"), "err");

  const { data: { session } } = await sb.auth.getSession();
  const res = await fetch(window.FN_CREATE_EMPLOYEE, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Authorization": "Bearer " + session.access_token,
      "apikey": window.SUPABASE_ANON_KEY,
    },
    body: JSON.stringify({ account, password, name, team, role, lang }),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok || out.error) return toast(t("err") + ": " + (out.error || res.status), "err");
  toast(t("created"), "ok");
  $("#neAccount").value = $("#nePassword").value = $("#neName").value = $("#neTeam").value = "";
  Admin.loadEmployees();
};

// ---------- 工單匯入 ----------
Admin.initWoImport = function () {
  $("#woImportHint").textContent = t("import_hint");
  $("#btnWoImport").onclick = Admin.doWoImport;
  $("#btnWoFile").onclick = Admin.doWoFile;
  $("#btnErpImport").onclick = Admin.doErpImport;
};

Object.assign(window.I18N.zh, {
  imp_miss: "❌ 這個檔少了這些欄位：{c}。沒有匯入任何資料，請確認 ERP 匯出的格式。", imp_empty: "❌ 檔案裡沒有工單，沒有匯入任何資料",
  imp_read: "讀到工單 {n} 張（新增 {a}、更新 {u}），製程 {r} 筆。還沒寫入，請看過再按確認。",
  imp_opt: "檔案沒有這些欄位，系統保留原本的資料：{c}", imp_qty: "⚠ {n} 張工單的數量會改變：{l}", imp_noqty: "⚠ {n} 張沒有數量、{m} 張沒有交期（系統裡原本有的會保留）",
  imp_dup: "⚠ {n} 筆工單號＋代碼重複、內容卻不同，只採用第一筆：{l}", imp_stale: "⚠ {n} 個製程站在系統裡有、這個檔沒有（不會刪除，請確認 ERP 是不是拿掉了）：{l}",
  imp_ok: "確認匯入", imp_no: "取消", imp_cancel: "已取消，沒有寫入", imp_half: "❌ 寫到一半失敗：{e}。請用同一個檔再匯入一次，會自動補齊。",
  imp_wo_ask: "讀到 {n} 筆（新增 {a}、更新 {u}）。空白的格子不會蓋掉原本的資料。確定匯入？", imp_no_col: "❌ 第一列找不到「工單號碼」欄，沒有匯入",
});
Object.assign(window.I18N.vi, {
  imp_miss: "❌ Tệp thiếu các cột: {c}. Chưa nhập dữ liệu nào, hãy kiểm tra tệp ERP.", imp_empty: "❌ Tệp không có lệnh SX, chưa nhập gì",
  imp_read: "Đọc được {n} lệnh (mới {a}, cập nhật {u}), {r} công đoạn. Chưa ghi, hãy xem rồi bấm xác nhận.",
  imp_opt: "Tệp không có các cột này, giữ dữ liệu cũ: {c}", imp_qty: "⚠ {n} lệnh sẽ đổi số lượng: {l}", imp_noqty: "⚠ {n} lệnh không có số lượng, {m} lệnh không có hạn giao (giữ dữ liệu cũ nếu có)",
  imp_dup: "⚠ {n} dòng trùng số lệnh + mã nhưng khác nội dung, chỉ lấy dòng đầu: {l}", imp_stale: "⚠ {n} công đoạn có trong hệ thống nhưng không có trong tệp (không xóa): {l}",
  imp_ok: "Xác nhận nhập", imp_no: "Hủy", imp_cancel: "Đã hủy, chưa ghi gì", imp_half: "❌ Ghi dở dang: {e}. Hãy nhập lại cùng tệp này, hệ thống sẽ tự bổ sung.",
  imp_wo_ask: "Đọc được {n} dòng (mới {a}, cập nhật {u}). Ô trống không ghi đè dữ liệu cũ. Xác nhận nhập?", imp_no_col: "❌ Dòng đầu không có cột số lệnh SX, chưa nhập",
});

// 檔案裡空白的格子，用系統原本的值補回去，不要洗掉
Admin.keepOld = function (rows, oldOf, cols) {
  rows.forEach((r) => { const o = oldOf(r); if (o) cols.forEach((c) => { if (c in r && r[c] == null && o[c] != null) r[c] = o[c]; }); });
};

// 每日匯入 ERP「加工製程明細表」(.xls)：先讀檔、列出會改什麼，按「確認匯入」才寫入工單 + 製程路線 + 站名
Admin.doErpImport = function () {
  const f = $("#erpFile").files[0];
  if (!f) return toast(t("err"), "err");
  const btn = $("#btnErpImport");
  if (btn.disabled) return;
  btn.disabled = true;
  $("#erpResult").textContent = t("erp_importing");
  const reader = new FileReader();
  reader.onerror = () => { btn.disabled = false; $("#erpResult").textContent = t("err"); };
  reader.onload = async (e) => {
    let writing = false;
    try {
      const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array", cellDates: true });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
      const norm = (s) => String(s).replace(/\s/g, "").trim();

      // 找表頭列
      let hr = -1;
      for (let i = 0; i < Math.min(25, aoa.length); i++) {
        if (aoa[i].map(norm).some((c) => c.includes("工單號碼"))) { hr = i; break; }
      }
      if (hr < 0) { $("#erpResult").textContent = t("erp_no_header"); return; }

      const header = aoa[hr].map(norm);
      const find = (...kws) => header.findIndex((h) => kws.every((k) => h.includes(k)));
      const I = {
        wo: find("工單號碼"), sku: find("產品編號"), name: find("產品名稱"),
        spec: find("產品規格"), cust: find("客戶名稱"),
        mat1: find("材質", "本體"), mat2: find("第二添加"), surf: find("表面處理"),
        seq: find("代碼"), stName: find("站名"), stType: find("站別"), drawing: find("圖檔檔名", "T"),
        qty: find("生產數量D"), due: find("預計完成日期D"), std: find("製程時間T"),
      };
      // 必要欄位少一個就整份不匯入（以前會用空白把舊資料蓋掉）
      const NEED = { sku: "產品編號", name: "產品名稱", cust: "客戶名稱", seq: "代碼", stName: "站名", stType: "站別", qty: "生產數量D", due: "預計完成日期D" };
      const miss = Object.keys(NEED).filter((k) => I[k] < 0).map((k) => NEED[k]);
      if (miss.length) { $("#erpResult").textContent = t("imp_miss", { c: miss.join("、") }); return; }
      const OPT = { spec: "產品規格", mat1: "材質本體", mat2: "第二添加", surf: "表面處理", drawing: "圖檔檔名", std: "製程時間T" };
      const noOpt = Object.keys(OPT).filter((k) => I[k] < 0);
      const dups = [];
      const get = (row, i) => (i >= 0 && row[i] != null ? String(row[i]).trim() : "");
      // ERP 的製程時間T 有 94% 是 0，那是「沒填」不是「0 分鐘」，一律當 null
      const getNum = (row, i) => { const n = Number(get(row, i)); return (isFinite(n) && n > 0) ? n : null; };
      // 欄位還沒建的話就不要送，否則整批匯入會被 PostgREST 擋掉
      const withQty = await App.checkWoQty();

      const woMap = new Map();
      const seen = new Map();
      const routes = [];
      const stations = new Set();

      for (let r = hr + 1; r < aoa.length; r++) {
        const row = aoa[r];
        const wo = get(row, I.wo);
        if (!wo) continue;
        if (!woMap.has(wo)) {
          const rec = {
            work_order_no: wo, sku: get(row, I.sku) || null, product_name: get(row, I.name) || null,
            spec: get(row, I.spec) || null, customer: get(row, I.cust) || null,
            material_body: get(row, I.mat1) || null, material_second: get(row, I.mat2) || null,
            surface_treatment: get(row, I.surf) || null,
          };
          Object.entries({ spec: "spec", mat1: "material_body", mat2: "material_second", surf: "surface_treatment" })
            .forEach(([k, c]) => { if (I[k] < 0) delete rec[c]; });      // 檔案沒這一欄就不要送，免得蓋掉
          if (withQty) {
            const q = Number(get(row, I.qty));
            rec.qty = (isFinite(q) && q > 0) ? q : null;
            rec.due_date = excelDate(I.due >= 0 ? row[I.due] : null);   // 預計完成日 = 客戶交期
          }
          woMap.set(wo, rec);
        }
        const seq = get(row, I.seq), st = get(row, I.stName);
        if (seq && st) {
          const key = wo + "|" + seq;
          if (!seen.has(key)) {
            seen.set(key, st);
            const rt = { work_order_no: wo, seq, station: st, station_type: get(row, I.stType) || null, drawing_file: get(row, I.drawing) || null };
            if (I.drawing < 0) delete rt.drawing_file;
            if (withQty && I.std >= 0) rt.std_minutes = getNum(row, I.std);   // 製程時間T = 該站預估工時
            routes.push(rt);
          } else if (seen.get(key) !== st) dups.push(wo + " " + seq);
          stations.add(st);
        }
      }

      if (!woMap.size) { $("#erpResult").textContent = t("imp_empty"); return; }
      // 先跟系統現有的比對，列給主管看
      const nos = [...woMap.keys()];
      const [oldW, oldR] = await Promise.all([
        App.fetchIn(nos, (part) => sb.from("work_orders").select("*").in("work_order_no", part).order("work_order_no")),
        App.fetchIn(nos, (part) => sb.from("work_order_routes").select("*").in("work_order_no", part).order("work_order_no").order("seq")),
      ]);
      const wOf = {}, rOf = {};
      oldW.forEach((w) => (wOf[w.work_order_no] = w));
      oldR.forEach((r) => (rOf[r.work_order_no + "|" + r.seq] = r));
      const few = (l) => l.slice(0, 8).join("、") + (l.length > 8 ? "…" : "");
      const recs = [...woMap.values()];
      const noQty = withQty ? recs.filter((r) => r.qty == null).length : 0, noDue = withQty ? recs.filter((r) => !r.due_date).length : 0;
      const chg = recs.filter((r) => r.qty != null && wOf[r.work_order_no] && wOf[r.work_order_no].qty != null && Number(wOf[r.work_order_no].qty) !== r.qty)
        .map((r) => `${r.work_order_no}（${wOf[r.work_order_no].qty}→${r.qty}）`);
      const stale = oldR.filter((r) => !seen.has(r.work_order_no + "|" + r.seq)).map((r) => `${r.work_order_no} ${r.seq} ${r.station}`);
      Admin.keepOld(recs, (r) => wOf[r.work_order_no], ["sku", "product_name", "spec", "customer", "material_body", "qty", "due_date"]);
      Admin.keepOld(routes, (r) => rOf[r.work_order_no + "|" + r.seq], ["station_type", "drawing_file", "std_minutes"]);
      const upd = nos.filter((n) => wOf[n]).length;
      const lines = [`<b>${t("imp_read", { n: nos.length, a: nos.length - upd, u: upd, r: routes.length })}</b>`,
        noOpt.length && t("imp_opt", { c: noOpt.map((k) => OPT[k]).join("、") }),
        chg.length && t("imp_qty", { n: chg.length, l: spEsc(few(chg)) }),
        (noQty || noDue) && t("imp_noqty", { n: noQty, m: noDue }),
        dups.length && t("imp_dup", { n: dups.length, l: spEsc(few(dups)) }),
        stale.length && t("imp_stale", { n: stale.length, l: spEsc(few(stale)) })].filter(Boolean);
      const go = await new Promise((res) => {
        $("#erpResult").innerHTML = lines.map((x) => `<div style="margin-bottom:6px">${x}</div>`).join("")
          + `<div class="row"><button type="button" class="btn ghost" data-no>${t("imp_no")}</button><button type="button" class="btn primary" data-ok>${t("imp_ok")}</button></div>`;
        $("#erpResult [data-no]").onclick = () => res(false);
        $("#erpResult [data-ok]").onclick = () => res(true);
      });
      if (!go) { $("#erpResult").textContent = t("imp_cancel"); return; }
      $("#erpResult").textContent = t("erp_importing");
      writing = true;

      // 1) 站名（不覆蓋既有權重）
      const stationRows = [...stations].map((n) => ({ code: n, name_zh: n, name_vi: n, sort_order: 999 }));
      if (stationRows.length) {
        const r1 = await sb.from("stations").upsert(stationRows, { onConflict: "code", ignoreDuplicates: true });
        if (r1.error) throw r1.error;
      }
      // 2) 工單
      const woRows = [...woMap.values()];
      for (let i = 0; i < woRows.length; i += 500) {
        const r2 = await sb.from("work_orders").upsert(woRows.slice(i, i + 500), { onConflict: "work_order_no" });
        if (r2.error) throw r2.error;
      }
      // 3) 製程路線
      for (let i = 0; i < routes.length; i += 500) {
        const r3 = await sb.from("work_order_routes").upsert(routes.slice(i, i + 500), { onConflict: "work_order_no,seq" });
        if (r3.error) throw r3.error;
      }

      $("#erpResult").textContent = t("erp_done", { wo: woRows.length, r: routes.length, s: stationRows.length });
      toast(t("ok"), "ok");
    } catch (err) {
      $("#erpResult").textContent = writing ? t("imp_half", { e: err.message || err }) : t("err") + ": " + (err.message || err);
      toast(t("err"), "err");
    } finally { btn.disabled = false; }
  };
  reader.readAsArrayBuffer(f);
};

// 共用：把整理好的 rows 寫入資料庫
Admin.upsertWorkOrders = async function (rows) {
  if (!rows || rows.length === 0) { toast(t("err") + ": 0", "err"); return false; }
  const uniq = new Map();                      // 同一張單出現兩次：以後面那列為準
  rows.forEach((r) => uniq.set(r.work_order_no, r));
  rows = [...uniq.values()];
  try {
    const old = {};
    (await App.fetchIn(rows.map((r) => r.work_order_no), (part) => sb.from("work_orders").select("*").in("work_order_no", part).order("work_order_no")))
      .forEach((w) => (old[w.work_order_no] = w));
    Admin.keepOld(rows, (r) => old[r.work_order_no], ["sku", "product_name", "spec", "customer"]);
    const u = rows.filter((r) => old[r.work_order_no]).length;
    if (!confirm(t("imp_wo_ask", { n: rows.length, a: rows.length - u, u }))) { toast(t("imp_cancel")); return false; }
    for (let i = 0; i < rows.length; i += 500) {
      const { error } = await sb.from("work_orders").upsert(rows.slice(i, i + 500), { onConflict: "work_order_no" });
      if (error) throw error;
    }
  } catch (error) { toast(t("err") + ": " + (error.message || error), "err"); return false; }
  toast(`${t("import")} ✓ ${rows.length}`, "ok");
  return true;
};

// 從 Excel 檔讀取並匯入
Admin.doWoFile = function () {
  const f = $("#woFile").files[0];
  if (!f) return toast(t("err"), "err");
  const reader = new FileReader();
  reader.onload = (e) => {
    try {
      const wb = XLSX.read(new Uint8Array(e.target.result), { type: "array" });
      const ws = wb.Sheets[wb.SheetNames[0]];
      const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, defval: "" });
      if (!aoa.length) return toast(t("no_data"), "err");

      // 嘗試辨識標題列，建立欄位對應
      const pats = {
        work_order_no: /工單|單號|work\s*order|lệnh/i,
        sku: /貨編|料號|品號|mã/i,
        product_name: /品名|名稱|tên/i,
        spec: /規格|quy/i,
        customer: /客戶|khách/i,
      };
      const header = aoa[0].map((x) => String(x).trim());
      const looksHeader = header.some((h) => /工單|單號|貨編|品名|規格|客戶|lệnh|mã|tên/i.test(h));
      let map = { work_order_no: 0, sku: 1, product_name: 2, spec: 3, customer: 4 };
      let startRow = 0;
      if (looksHeader) {
        map = {};
        for (const key in pats) {
          map[key] = header.findIndex((h) => pats[key].test(h));
        }
        startRow = 1;
        if (map.work_order_no < 0) { $("#woFilePreview").textContent = t("imp_no_col"); return; }
      }
      const pick = (arr, i) => (i != null && i >= 0 && arr[i] != null ? String(arr[i]).trim() : "");

      const rows = [];
      for (let r = startRow; r < aoa.length; r++) {
        const a = aoa[r];
        const no = pick(a, map.work_order_no);
        if (!no) continue;
        rows.push({
          work_order_no: no,
          sku: pick(a, map.sku) || null,
          product_name: pick(a, map.product_name) || null,
          spec: pick(a, map.spec) || null,
          customer: pick(a, map.customer) || null,
        });
      }
      $("#woFilePreview").textContent = t("wo_file_preview", { n: rows.length });
      Admin.upsertWorkOrders(rows);
    } catch (err) {
      toast(t("err") + ": " + err.message, "err");
    }
  };
  reader.readAsArrayBuffer(f);
};

Admin.doWoImport = async function () {
  const raw = $("#woImportText").value.trim();
  if (!raw) return;
  const rows = [];
  raw.split(/\r?\n/).forEach((line) => {
    if (!line.trim()) return;
    // 支援逗號或 Tab 分隔（可直接從 Excel 複製貼上）
    const c = line.split(/[,\t]/).map((x) => x.trim());
    if (!c[0]) return;
    // 跳過標題列（第一格出現「工單」字樣）
    if (/工單|工單號|work\s*order/i.test(c[0])) return;
    rows.push({
      work_order_no: c[0], sku: c[1] || null, product_name: c[2] || null,
      spec: c[3] || null, customer: c[4] || null,
    });
  });
  if (await Admin.upsertWorkOrders(rows)) $("#woImportText").value = "";
};

// ---------- 站別權重 ----------
Admin.loadRules = async function () {
  const { data, error } = await sb.from("stations").select("code,name_zh,weight").order("name_zh");
  if (error) return toast(t("err") + ": " + error.message, "err");
  const rows = data || [];
  const head = `<tr><th>${t("station")}</th><th class="r">${t("weight")}</th></tr>`;
  const body = rows.map((r) => `
    <tr data-code="${String(r.code).replace(/"/g, "&quot;")}">
      <td>${r.name_zh}</td>
      <td class="r"><input class="cell ratio" data-f="weight" type="number" step="0.5" min="0"
        value="${r.weight != null ? r.weight : 1}"></td>
    </tr>`).join("");
  $("#rulesTable").innerHTML = `<table>${head}${body}</table>`;

  $$("#rulesTable [data-f='weight']").forEach((inp) => {
    inp.onchange = async () => {
      const code = inp.closest("tr").dataset.code;
      const val = inp.value === "" ? 1 : Number(inp.value);
      const { error } = await sb.from("stations").update({ weight: val }).eq("code", code);
      if (error) toast(t("err") + ": " + error.message, "err");
      else toast(t("saved"), "ok");
    };
  });

  $("#btnRecompute").onclick = Admin.recompute;
};

Admin.recompute = async function () {
  const { data, error } = await sb.rpc("recompute_pending");
  if (error) return toast(t("err") + ": " + error.message, "err");
  toast(t("recomputed_n", { n: data }), "ok");
};

// ---------- 全員總覽 ----------
Admin.loadOverview = async function () {
  const now = new Date();
  const y = now.getFullYear(), m = now.getMonth() + 1;
  $("#ovMonthLabel").textContent = `${y}/${String(m).padStart(2, "0")}`;
  const { data, error } = await sb.rpc("member_scoreboard", { p_year: y, p_month: m });
  if (error) return toast(t("err") + ": " + error.message, "err");
  const rows = data || [];
  if (rows.length === 0) { $("#ovTable").innerHTML = `<p class="muted">${t("no_data")}</p>`; return; }
  const head = `<tr><th>#</th><th>${t("name")}</th><th>${t("team")}</th><th class="r">${t("month_score")}</th></tr>`;
  const body = rows.map((r, i) =>
    `<tr><td>${i + 1}</td><td>${esc(r.name)}</td><td>${esc(r.team)}</td><td class="r">${Number(r.total).toFixed(2)}</td></tr>`
  ).join("");
  $("#ovTable").innerHTML = `<table>${head}${body}</table>`;
};
