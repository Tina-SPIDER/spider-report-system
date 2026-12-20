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
  let DATA = null, VIEW = null, today = todayStr(), stage = "out", editing = null, loadedAt = "";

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
  async function fetchData(isManager) {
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
    // 報工紀錄：主管讀得到全部；組長用 wo_done_jobs（那裡沒有完成度，只看數量）
    const jobs = await chunks(nos, 50, async (part) => {
      if (isManager) return every(() => sb.from("jobs").select("work_order_no,station,route_seq,qty,progress_pct,end_at").eq("status", "done").in("work_order_no", part).order("end_at").order("id"));
      return every(() => sb.rpc("wo_done_jobs", { p_wos: part }));
    });
    return { orders: orders.filter((w) => nos.includes(w.work_order_no)), routes, jobs, history };
  }

  // ---------- 畫面 ----------
  const tag = (c, s, extra = "") => `<span class="tag ${c} ${extra}">${s}</span>`;
  const bufTag = (r) => r.buf == null ? tag("n", "沒有交期") : r.buf < 0 ? tag("r", `趕不上，差 ${-r.buf} 天`)
    : r.buf <= 2 ? tag("y", r.buf ? `很緊，剩 ${r.buf} 天` : "很緊，剛好") : tag("g", `來得及，多 ${r.buf} 天`);
  const tight = (r) => r.buf != null && r.buf <= 2;
  function status(r) {
    const s = (c, x) => tag(c, x, "status");
    if (r.stage === "soon") return s("b", `廠內加工中 ${r.prog}%`);
    if (r.stage === "wait") return s("y", r.waited ? `等送出 ${r.waited} 天` : "可以送了");
    if (r.stage === "back") return s("g", "已回廠");
    if (!r.dueBack) return s("n", "沒填回廠日");
    return r.lateDays > 0 ? s("r", `逾期 ${r.lateDays} 天`) : r.lateDays === 0 ? s("y", "今天要回") : s("b", "廠商加工中");
  }
  const urgent = (a, b) => Math.max(0, b.lateDays) - Math.max(0, a.lateDays) || (a.buf ?? 999) - (b.buf ?? 999) || a.wo.localeCompare(b.wo);
  const who = (r) => `<span class="who">${esc(r.wo)}　${esc(r.cust)}　${esc(r.name)}</span>`;

  function extraCell(r) {
    if (stage === "soon") return `${r.prog}%<small>可以先跟廠商約時間</small>`;
    if (stage === "wait") return r.first_step ? `第一站就是委外<small>請確認料到了沒</small>`
      : r.readyDay ? `${md(r.readyDay)}<small class="${r.waited >= 3 ? "r-t" : ""}">已放 ${r.waited} 天</small>` : "—";
    if (stage === "back") return md(r.backAt);
    const key = r.wo + "|" + r.seq;
    if (editing === key) return `<input type="date" id="newDue" min="${today}" value="${esc(r.dueBack)}"> <button class="btn" data-save="${esc(key)}">存</button> <button class="btn" data-cancel="1">取消</button>`;
    const txt = r.dueBack ? `<span class="${r.lateDays > 0 ? "r-t" : ""}">${md(r.dueBack)}（${wd(r.dueBack)}）</span>` : `<span class="y-t">沒填</span>`;
    const part = Number(r.backQty) > 0 ? `・已回 ${r.backQty}/${r.sentQty}` : "";
    return `${txt} <button class="btn" data-edit="${esc(key)}">改日期</button><small>${r.times ? `原本答應 ${md(r.first)}・改過 ${r.times} 次` : `${md(r.sentAt)} 送出`}${part}</small>`;
  }

  function render() {
    const rows = VIEW.rows;
    const li = (a, f) => a.length ? `<ul>${a.slice(0, 5).map((r) => `<li>${who(r)}${f(r)}</li>`).join("")}${a.length > 5 ? `<li>另有 ${a.length - 5} 筆，看下面明細</li>` : ""}</ul>` : `<p class="muted">沒有</p>`;
    const chase = rows.filter((r) => r.stage === "out" && (!r.dueBack || r.lateDays >= 0)).sort(urgent);
    const send = rows.filter((r) => r.stage === "wait").sort(urgent);
    const risk = rows.filter((r) => tight(r) && r.stage !== "wait").sort(urgent);
    const box = (cls, title, a, f) => `<div class="box ${a.length ? cls : ""}"><h3>${title}<b>${a.length}</b></h3>${li(a, f)}</div>`;
    $("todo").innerHTML =
      box("r", "打電話追廠商", chase, (r) => `${esc(r.vendor)}　${!r.dueBack ? "沒有回廠日" : r.lateDays ? "逾期 " + r.lateDays + " 天" : "今天要回"}`) +
      box("y", "今天安排送出", send, (r) => `${esc(r.vendor)}　${r.waited ? "已放 " + r.waited + " 天" : "可以送了"}`) +
      box("", "快趕不上，先協調", risk, (r) => `${NAME[r.stage]}　${bufTag(r)}`);

    $("flow").innerHTML = Object.keys(NAME).map((k) => {
      const a = rows.filter((r) => r.stage === k), bad = a.filter(tight).length;
      return `<button class="st ${k === stage ? "on" : ""}" data-st="${k}"><span>${NAME[k]}</span><b>${a.length}</b> 筆
        <em>${a.reduce((s, r) => s + r.qty, 0)} 件</em><em class="${bad ? "warn" : ""}">${bad ? bad + " 筆緊或趕不上" : "都來得及"}</em></button>`;
    }).join("");

    const list = rows.filter((r) => r.stage === stage).sort(urgent);
    const head = { soon: "前一站進度", wait: "前一站做完", out: "預計回廠", back: "回廠日" }[stage];
    $("listTitle").textContent = `${NAME[stage]}明細（最急的在最上面）`;
    $("list").innerHTML = list.length ? `<tr><th>目前狀態</th><th>工單號碼</th><th>客戶</th><th>品名</th><th>廠商</th><th>數量</th><th>${head}</th><th>回廠後還有</th><th>廠內交期</th><th>趕得上廠內交期嗎</th></tr>` +
      list.map((r) => `<tr><td>${status(r)}</td><td><b>${esc(r.wo)}</b></td><td>${esc(r.cust)}</td><td>${esc(r.name)}</td><td>${esc(r.vendor)}</td>
        <td>${r.qty || "—"}</td><td>${extraCell(r)}</td><td>${r.left} 站</td><td>${md(r.due)}</td><td>${bufTag(r)}</td></tr>`).join("")
      : `<tr><td class="muted">這一段目前沒有</td></tr>`;

    const u = VIEW.unlogged;
    $("unlogged").className = u.length ? "" : "hide";
    $("unlogged").innerHTML = `<summary>另有 ${u.length} 筆「後面已經在做、但委外沒登記」<small>沒有算在上面，請確認是否漏登記</small></summary>
      <div class="scroll"><table><tr><th>工單號碼</th><th>客戶</th><th>品名</th><th>廠商</th><th>廠內交期</th></tr>` +
      u.map((r) => `<tr><td><b>${esc(r.wo)}</b></td><td>${esc(r.cust)}</td><td>${esc(r.name)}</td><td>${esc(r.vendor)}</td><td>${md(r.due)}</td></tr>`).join("") + `</table></div>`;

    const week = [...Array(7)].map((_, i) => {
      const day = R.addDays(today, i), a = rows.filter((r) => r.stage === "out" && r.dueBack && r.eta === day);
      return { day, n: a.length, q: a.reduce((s, r) => s + r.qty, 0) };
    });
    const max = Math.max(1, ...week.map((w) => w.q));
    $("week").innerHTML = week.map((w) => `<div><b>${w.n ? w.n + " 筆" : ""}</b>${w.q || ""}<i style="height:${Math.round((w.q / max) * 80)}px"></i>${md(w.day)}<br>${wd(w.day)}</div>`).join("");

    const names = [...new Set(Object.keys(VIEW.vendors).concat(rows.map((r) => r.vendor)))];
    $("vendors").innerHTML = `<tr><th>廠商</th><th>準時率</th><th>平均晚</th><th>不良率</th><th>回廠筆數</th></tr>` +
      names.map((n) => [n, VIEW.vendors[n] || { n: 0, ontime: null }]).sort((a, b) => b[1].n - a[1].n).map(([n, v]) =>
        `<tr><td>${esc(n)}</td>${v.ontime === null ? `<td colspan="3" class="muted">紀錄太少，先不評</td>`
          : `<td class="${v.ontime < 80 ? "r-t" : "g-t"}">${v.ontime}%</td><td>${v.late} 天</td><td>${v.ng == null ? "—" : v.ng + "%"}</td>`}<td>${v.n}</td></tr>`).join("");
    $("updated").textContent = "資料更新 " + loadedAt;
  }

  // ---------- 載入、登入 ----------
  const show = (id) => ["main", "loginForm", "msg"].forEach((x) => $(x).classList.toggle("hide", x !== id));
  const say = (s) => { $("msg").textContent = s; show("msg"); };
  let isManager = false;

  async function load() {
    try {
      today = todayStr();
      DATA = DEMO ? window.OSDemo(today, R) : await fetchData(isManager);
      VIEW = R.build(DATA, today);
      loadedAt = new Date().toTimeString().slice(0, 5);
      if (!editing) render();
      show("main");
    } catch (e) {
      console.error(e);
      if (VIEW) $("updated").textContent = `⚠ 連線失敗，稍後重試（上次更新 ${loadedAt}）`;
      else say("讀不到資料：" + ((e && e.message) || e));
    }
  }

  async function boot() {
    if (DEMO) { $("demoNote").classList.remove("hide"); return load(); }
    const { data: { session } } = await sb.auth.getSession();
    if (!session) return show("loginForm");
    $("btnLogout").classList.remove("hide");
    const { data: me, error } = await sb.from("employees").select("role").eq("id", session.user.id).single();
    if (error) return say("讀不到帳號資料：" + error.message);
    if (!["主管", "組長"].includes(me.role)) return say("這個帳號沒有委外看板權限，請用主管或組長帳號登入。");
    isManager = me.role === "主管";
    $("btnReload").classList.remove("hide");
    say("讀取資料中…");
    await load();
    setInterval(load, 5 * 60 * 1000);
  }

  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || !VIEW) return;
    if (b.dataset.st) { stage = b.dataset.st; editing = null; render(); }
    else if (b.dataset.edit) { editing = b.dataset.edit; render(); }
    else if (b.dataset.cancel) { editing = null; render(); }
    else if (b.dataset.save) {
      const v = $("newDue").value;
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
