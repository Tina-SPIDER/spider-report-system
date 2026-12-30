// /OS 委外看板：讀資料、畫畫面。判斷規則在 rules.js
(() => {
  const R = window.OSRules, DEMO = new URLSearchParams(location.search).has("demo");
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const WD = "日一二三四五六";
  const md = (s) => (s ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}` : "—");
  const wd = (s) => WD[new Date(s + "T00:00:00").getDay()];
  const todayStr = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  const NAME = { soon: "快要送", wait: "可送未送", out: "在廠商", back: "回廠待加工" };
  let DATA = null, VIEW = null, today = todayStr(), stage = "all", canEdit = DEMO, editing = null, loadedAt = "";

  // ---------- 讀資料 ----------
  async function every(make) {
    const out = [];
    for (let i = 0; ; i += 1000) {
      const { data, error } = await make().range(i, i + 999);
      if (error) throw error;
      out.push(...(data || []));
      if ((data || []).length < 1000) return out;
    }
  }
  async function chunks(list, size, fn) {
    const out = [];
    for (let i = 0; i < list.length; i += size) out.push(...(await fn(list.slice(i, i + size))));
    return out;
  }
  async function fetchData() {
    const since = R.addDays(today, -90);
    const [orders, osRoutes, history] = await Promise.all([
      every(() => sb.from("work_orders").select("work_order_no,product_name,customer,qty,due_date,shipped_at,list_hidden_at")
        .is("shipped_at", null).is("list_hidden_at", null).order("work_order_no")),
      every(() => sb.from("work_order_routes").select("work_order_no,seq").eq("station_type", "加工戶").order("work_order_no").order("seq")),
      // select * ：改回廠日的欄位還沒建也不會出錯
      every(() => sb.from("work_order_routes").select("*").eq("station_type", "加工戶").gte("back_at", since).order("work_order_no").order("seq")),
    ]);
    const open = new Set(orders.map((w) => w.work_order_no));
    const nos = [...new Set(osRoutes.map((r) => r.work_order_no).filter((n) => open.has(n)))];
    const routes = await chunks(nos, 100, (part) => every(() => sb.from("work_order_routes").select("*").in("work_order_no", part).order("work_order_no").order("seq")));
    // 報工紀錄：看得到全廠報工的人直接讀；生管用 os_board_jobs（同樣含完成度，結果才會跟主管一樣）
    const jobs = await chunks(nos, 50, async (part) => {
      if (seesAll) return every(() => sb.from("jobs").select("work_order_no,station,route_seq,qty,progress_pct,end_at").eq("status", "done").in("work_order_no", part).order("end_at").order("id"));
      return every(() => sb.rpc("os_board_jobs", { p_wos: part }));
    });
    return { orders: orders.filter((w) => nos.includes(w.work_order_no)), routes, jobs, history };
  }

  // ---------- 畫面 ----------
  const red = (s) => `<span class="late">${s}</span>`;
  const bufText = (r) => r.buf == null ? "沒有交期" : r.buf < 0 ? `晚 ${-r.buf} 天` : r.buf === 0 ? "剛好" : `還有 ${r.buf} 天`;
  const bufTag = (r) => r.buf == null ? "沒有交期" : r.buf < 0 ? red(`趕不上，${bufText(r)}`) : `來得及，${bufText(r)}`;
  const level = (r) => r.lateDays > 0 || (r.buf != null && r.buf < 0) ? "bad" : (r.buf != null && r.buf <= 2) || (r.stage === "out" && !r.dueBack) ? "warn" : "";
  function status(r) {
    if (r.stage === "soon") return `廠內做到 ${r.prog}%`;
    if (r.stage === "back") return "已回廠";
    if (r.stage === "wait") return !r.plan ? "還沒排日期" : r.lateDays ? red(`該送未送 ${r.lateDays} 天`) : r.plan === today ? "今天要送" : "已排日期";
    return !r.dueBack ? "沒有回廠日" : r.lateDays > 0 ? red(`逾期 ${r.lateDays} 天`) : r.lateDays === 0 ? "今天要回" : "廠商加工中";
  }
  const urgent = (a, b) => Math.max(0, b.lateDays) - Math.max(0, a.lateDays) || (a.buf ?? 999) - (b.buf ?? 999) || a.wo.localeCompare(b.wo);
  const dayText = (d) => `${md(d)}（${wd(d)}）`;
  const key = (r) => esc(r.wo + "|" + r.seq);

  function sendCell(r) {
    if (r.sentAt) return md(r.sentAt);
    const txt = !r.plan ? "" : r.lateDays ? red(dayText(r.plan)) : dayText(r.plan);
    return txt + (canEdit ? ` <button class="btn" data-plan="${key(r)}">${r.plan ? "改" : "排日期"}</button>` : txt ? "" : "未排") +
      (r.planTimes ? `<small>改過 ${r.planTimes} 次，${esc(r.planWhy)}</small>` : "");
  }
  function backCell(r) {
    if (r.stage === "back") return md(r.backAt);
    if (r.stage !== "out") return `<span class="est">約 ${md(r.eta)}</span>`;
    if (editing === r.wo + "|" + r.seq) return `<input type="date" id="newDue" min="${today}" value="${esc(r.dueBack)}"> <button class="btn" data-save="${key(r)}">存</button> <button class="btn" data-cancel="1">取消</button>`;
    return (r.dueBack ? (r.lateDays > 0 ? red(dayText(r.dueBack)) : dayText(r.dueBack)) : "") +
      (canEdit ? ` <button class="btn" data-edit="${key(r)}">${r.dueBack ? "改" : "填日期"}</button>` : r.dueBack ? "" : "未填") +
      (r.times ? `<small>改過 ${r.times} 次</small>` : "");
  }

  function render() {
    const rows = VIEW.rows.slice().sort(urgent);
    const F = {
      all: rows,
      chase: rows.filter((r) => r.stage === "out" && (!r.dueBack || r.lateDays >= 0)),
      send: rows.filter((r) => r.stage === "wait" && !(r.plan > today)),   // 排在以後的不佔今天
      risk: rows.filter((r) => r.buf != null && r.buf < 0),
    };
    Object.keys(NAME).forEach((k) => { F[k] = rows.filter((r) => r.stage === k); });
    const late = (a) => a.filter((r) => r.lateDays > 0).length;
    const tight = rows.filter((r) => r.buf != null && r.buf >= 0 && r.buf <= 2).length;

    const kpi = (k, title, sub, bad) => `<button class="kpi ${bad ? "bad" : ""}" data-st="${k}" aria-pressed="${stage === k}"><span>${title}</span><b>${F[k].length}</b><em>${sub}</em></button>`;
    $("todo").innerHTML =
      kpi("chase", "要追的廠商", late(F.chase) ? `${late(F.chase)} 筆逾期沒回` : "沒有逾期", late(F.chase)) +
      kpi("send", "今天要送出", late(F.send) ? `${late(F.send)} 筆過期還沒送` : "沒有過期", late(F.send)) +
      kpi("risk", "趕不上廠內交期", tight ? `另有 ${tight} 筆剩 2 天內` : "其他都來得及", F.risk.length);

    // 四欄卡片；點上面的數字＝只留那幾張，再點一次恢復全部
    const only = new Set(F[stage]);
    $("lanes").innerHTML = Object.keys(NAME).map((k) => [k, F[k].filter((r) => only.has(r))]).map(([k, a]) => `<section><h2>${NAME[k]}<b>${a.length}</b></h2>${a.map((r) => `<article class="${level(r)}">
        <div class="top"><b>${esc(r.wo)}</b><span>${status(r)}</span></div>
        <p>${esc(r.cust)}　${esc(r.name)}</p><p>${esc(r.vendor)}　${r.qty} 件</p>
        <div class="dates"><span>${k === "out" || k === "back" ? "回廠" : "送出"}<br>${k === "out" || k === "back" ? backCell(r) : sendCell(r)}</span><span>廠內交期 ${md(r.due)}<br>${bufTag(r)}</span></div></article>`).join("") || "<p>目前沒有</p>"}</section>`).join("");

    const u = VIEW.unlogged;
    $("unlogged").className = u.length ? "" : "hide";
    $("unlogged").innerHTML = `<summary>有 ${u.length} 筆後面已經在做，但委外沒登記，請確認</summary><div class="scroll"><table><tr><th>工單號碼</th><th>客戶</th><th>品名</th><th>廠商</th><th>廠內交期</th></tr>` +
      u.map((r) => `<tr><td><b>${esc(r.wo)}</b></td><td>${esc(r.cust)}</td><td>${esc(r.name)}</td><td>${esc(r.vendor)}</td><td>${md(r.due)}</td></tr>`).join("") + `</table></div>`;

    const names = [...new Set(Object.keys(VIEW.vendors).concat(rows.map((r) => r.vendor)))];
    $("vendors").innerHTML = `<tr><th>廠商</th><th>準時率</th><th>平均晚幾天</th><th>不良率</th><th>回廠筆數</th></tr>` +
      names.map((n) => [n, VIEW.vendors[n] || { n: 0, ontime: null }]).sort((a, b) => b[1].n - a[1].n).map(([n, v]) =>
        `<tr><td>${esc(n)}</td>${v.ontime === null ? `<td colspan="3">紀錄太少，先不評</td>` : `<td>${v.ontime}%</td><td>${v.late}</td><td>${v.ng == null ? "" : v.ng + "%"}</td>`}<td>${v.n}</td></tr>`).join("");
    $("updated").textContent = "資料更新 " + loadedAt;
  }

  // ---------- 載入、登入 ----------
  const show = (id) => ["main", "loginForm", "msg"].forEach((x) => $(x).classList.toggle("hide", x !== id));
  const say = (s) => { $("msg").textContent = s; show("msg"); };
  let seesAll = false;

  async function load() {
    try {
      today = todayStr();
      DATA = DEMO ? window.OSDemo(today, R) : await fetchData();
      VIEW = R.build(DATA, today);
      loadedAt = new Date().toTimeString().slice(0, 5);
      if (!editing) render();
      show("main");
    } catch (e) {
      console.error(e);
      if (VIEW) $("updated").textContent = `連線失敗，稍後重試（上次更新 ${loadedAt}）`;
      else say("讀不到資料：" + ((e && e.message) || e));
    }
  }

  async function boot() {
    if (DEMO) { $("demoNote").classList.remove("hide"); return load(); }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return show("loginForm");
    $("btnLogout").classList.remove("hide");
    const [p, a] = await Promise.all([sb.rpc("my_perms"), sb.rpc("sees_all")]);
    if (p.error || a.error) return say("讀不到帳號權限：" + (p.error || a.error).message);
    seesAll = a.data === true;
    canEdit = p.data.os === "e";                                   // 主管，或在權限設定勾了「委外追蹤」可編輯的人（生管）
    if (!canEdit && !(seesAll && p.data.os === "v")) return say("這個帳號沒有委外看板權限。請主管在「權限設定」開放「委外追蹤」。");
    $("btnReload").classList.remove("hide");
    say("讀取資料中…");
    await load();
    setInterval(load, 5 * 60 * 1000);
  }

  // ---------- 排送出日 ----------
  let planning = null;
  const rowOf = (key) => VIEW.rows.find((r) => r.wo + "|" + r.seq === key);
  function openPlan(key) {
    const r = rowOf(key); planning = key;
    $("pTitle").textContent = r.plan ? "改預計送出日" : "排預計送出日";
    $("pWho").textContent = `${r.wo}　${r.cust}　${r.name}　→　${r.vendor}`;
    $("pDate").min = today; $("pDate").value = r.plan >= today ? r.plan : "";
    $("pWhyBox").classList.toggle("hide", !r.plan);
    $("pWhy").value = ""; $("pOther").value = ""; $("pOther").classList.add("hide"); $("pErr").textContent = "";
    showImpact(); $("planDlg").showModal();
  }
  // 選日期時馬上看到會不會趕不上
  function showImpact() {
    const r = rowOf(planning), d = $("pDate").value;
    if (!r || !d || d < today) { $("pImpact").innerHTML = `<span class="muted">選了日期，這裡會算來不來得及</span>`; return; }
    const eta = R.etaIfSent(d, r.stage === "soon" ? R.addDays(today, 1) : today, r.avg), sun = "日六".includes(wd(d));
    $("pImpact").innerHTML = `${md(d)}（${wd(d)}）送出 → 約 ${md(eta)}（${wd(eta)}）回廠<br>廠內交期 ${md(r.due)}　${bufTag({ buf: R.buffer(r, eta) })}` +
      (sun ? `<br>這天是星期${wd(d)}，請確認廠商有上班` : "");
  }
  async function savePlan() {
    const d = $("pDate").value, r = rowOf(planning), bad = (s) => { $("pErr").textContent = s; };
    if (!r) return bad("這一筆剛剛有變動，請關掉重新選");
    if (!d) return bad("請選日期");
    if (d < today) return bad("不能排過去的日期。如果已經送出，請改用「登記送出」");
    if (d === r.plan) return bad("日期跟原本一樣");
    const why = $("pWhy").value === "其他" ? $("pOther").value.trim() : $("pWhy").value;
    if (r.plan && !why) return bad("請選改日期的原因");
    if (!DEMO) {
      $("pSave").disabled = true;
      const { error } = await sb.rpc("os_set_plan", { p_wo: r.wo, p_seq: r.seq, p_plan: d, p_reason: why || null });
      $("pSave").disabled = false;
      if (error) return bad(/os_set_plan|schema cache/i.test(error.message) ? "要先在資料庫執行 _live_v169_os_plan.sql" : error.message);
      $("planDlg").close();
      return load();
    }
    const x = DATA.routes.find((q) => q.work_order_no + "|" + q.seq === planning);
    if (x.plan_send) { x.plan_send_first = x.plan_send_first || x.plan_send; x.plan_send_changes = (x.plan_send_changes || 0) + 1; x.plan_send_reason = why; }
    x.plan_send = d;
    VIEW = R.build(DATA, today); $("planDlg").close(); render();
  }
  $("pDate").oninput = showImpact;
  $("pWhy").onchange = () => $("pOther").classList.toggle("hide", $("pWhy").value !== "其他");
  $("pSave").onclick = savePlan;
  $("pCancel").onclick = () => $("planDlg").close();

  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || !VIEW) return;
    if (b.dataset.st) { stage = stage === b.dataset.st ? "all" : b.dataset.st; editing = null; render(); }
    else if (b.dataset.plan) openPlan(b.dataset.plan);
    else if (b.dataset.edit) { editing = b.dataset.edit; render(); }
    else if (b.dataset.cancel) { editing = null; render(); }
    else if (b.dataset.save) {
      const v = b.parentNode.querySelector("input").value;
      if (!v) return alert("請選日期");
      const [wo, seq] = b.dataset.save.split("|");
      if (DEMO) {
        const r = DATA.routes.find((x) => x.work_order_no === wo && String(x.seq) === seq);
        r.due_back_first = r.due_back_first || r.due_back; r.due_back_changes = (r.due_back_changes || 0) + 1; r.due_back = v;
        VIEW = R.build(DATA, today);
      } else {
        const { error } = await sb.rpc("os_set_due", { p_wo: wo, p_seq: seq, p_due: v });
        if (error) return alert(/os_set_due|schema cache/i.test(error.message) ? "改日期功能要先在資料庫執行 _live_v141_os_due.sql" : error.message);
      }
      editing = null;
      if (DEMO) render(); else await load();
    }
  });
  $("btnReload").onclick = load;
  $("btnLogout").onclick = async () => { await sb.auth.signOut(); location.reload(); };
  $("loginForm").onsubmit = async (e) => {
    e.preventDefault();
    const acc = $("inAcc").value.trim(), pw = $("inPw").value;
    if (!acc || !pw) return;
    const { error } = await sb.auth.signInWithPassword({ email: `${acc}@report.local`, password: pw });
    if (error) { $("loginMsg").textContent = "帳號或密碼錯誤"; return; }
    boot();
  };
  boot();
})();
