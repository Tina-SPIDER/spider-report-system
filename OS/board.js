// /OS 委外看板：讀資料、畫畫面。判斷規則在 rules.js
(() => {
  const R = window.OSRules, DEMO = new URLSearchParams(location.search).has("demo");
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const WD = "日一二三四五六";
  const md = (s) => (s ? `${Number(s.slice(5, 7))}/${Number(s.slice(8, 10))}` : "—");
  const wd = (s) => WD[new Date(s + "T00:00:00").getDay()];
  const todayStr = () => new Date().toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  const NAME = { soon: "即將完成，準備送", wait: "等待送出", out: "廠商加工中", back: "已回廠，等下一站" };
  let DATA = null, VIEW = null, today = todayStr(), stage = "all", canEdit = DEMO, editing = null, loadedAt = "";
  let picking = false, sel = new Set();                             // 一次改多張：選取中、已勾的卡片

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
  // 廠商聯絡資料：表還沒建（SQL v172）就當沒有，其他照常顯示
  async function fetchContacts() {
    const { data, error } = await sb.from("os_vendors").select("*");
    if (error && !/PGRST205|42P01/.test(error.code || "")) throw error;
    return data || [];
  }
  async function fetchData() {
    const since = R.addDays(today, -90);
    const [orders, osRoutes, history, contacts] = await Promise.all([
      every(() => sb.from("work_orders").select("work_order_no,product_name,customer,qty,due_date,shipped_at,list_hidden_at")
        .is("shipped_at", null).is("list_hidden_at", null).order("work_order_no")),
      every(() => sb.from("work_order_routes").select("work_order_no,seq").eq("station_type", "加工戶").order("work_order_no").order("seq")),
      // select * ：改回廠日的欄位還沒建也不會出錯
      every(() => sb.from("work_order_routes").select("*").eq("station_type", "加工戶").gte("back_at", since).order("work_order_no").order("seq")),
      fetchContacts(),
    ]);
    const open = new Set(orders.map((w) => w.work_order_no));
    const nos = [...new Set(osRoutes.map((r) => r.work_order_no).filter((n) => open.has(n)))];
    const routes = await chunks(nos, 100, (part) => every(() => sb.from("work_order_routes").select("*").in("work_order_no", part).order("work_order_no").order("seq")));
    // 報工紀錄：看得到全廠報工的人直接讀；生管用 os_board_jobs（同樣含完成度，結果才會跟主管一樣）
    const jobs = await chunks(nos, 50, async (part) => {
      if (seesAll) return every(() => sb.from("jobs").select("work_order_no,station,route_seq,qty,progress_pct,end_at").eq("status", "done").in("work_order_no", part).order("end_at").order("id"));
      return every(() => sb.rpc("os_board_jobs", { p_wos: part }));
    });
    return { orders: orders.filter((w) => nos.includes(w.work_order_no)), routes, jobs, history, contacts };
  }

  // ---------- 畫面 ----------
  const red = (s) => `<span class="late">${s}</span>`;
  const bufText = (r) => r.buf == null ? "沒有交期" : r.buf < 0 ? `晚 ${-r.buf} 天` : r.buf === 0 ? "剛好" : `做完多 ${r.buf} 天`;
  const bufTag = (r) => r.buf == null ? "沒有交期" : r.buf < 0 ? red(`趕不上，${bufText(r)}`) : `來得及，${bufText(r)}`;
  const level = (r) => r.lateDays > 0 || (r.buf != null && r.buf < 0) ? "bad" : (r.buf != null && r.buf <= 2) || (r.stage === "out" && !r.dueBack) ? "warn" : "";
  function status(r) {
    if (r.stage === "soon") return `廠內做到 ${r.prog}%`;
    if (r.stage === "back") return "已回廠";
    if (r.stage === "wait") return !r.plan ? "還沒排日期" : r.lateDays ? red(`該送未送 ${r.lateDays} 天`) : r.plan === today ? "今天要送" : "已排日期";
    return !r.dueBack ? "沒有回廠日" : r.lateDays > 0 ? red(`逾期 ${r.lateDays} 天`) : r.lateDays === 0 ? "今天要回" : `${-r.lateDays} 天後回廠`;
  }
  const urgent = (a, b) => Math.max(0, b.lateDays) - Math.max(0, a.lateDays) || (a.buf ?? 999) - (b.buf ?? 999) || a.wo.localeCompare(b.wo);
  const dayText = (d) => `${md(d)}（${wd(d)}）`;
  const key = (r) => esc(r.wo + "|" + r.seq);

  // 廠商簡稱：篩選按鈕放不下全名
  const short = (n) => n.replace(/[（(].*?[)）]/g, "").replace(/股份有限公司|有限公司|企業社/g, "").trim() || n;
  const spareText = (r) => r.spare == null ? "" : (r.spare < 0 ? red(`回廠時已超過 ${-r.spare} 天`) : r.spare === 0 ? red("回廠當天就到期") : `回廠後僅剩 ${r.spare} 天`) + (r.left ? `，還有 ${r.left} 站` : "") + "<br>";
  const TEL = `<svg viewBox="0 0 24 24" width="20" height="20" fill="currentColor" aria-hidden="true"><path d="M6.6 10.8a15 15 0 0 0 6.6 6.6l2.2-2.2c.3-.3.7-.4 1-.2 1.2.4 2.4.6 3.6.6.6 0 1 .4 1 1V20c0 .6-.4 1-1 1A17 17 0 0 1 3 4c0-.6.4-1 1-1h3.5c.6 0 1 .4 1 1 0 1.2.2 2.4.6 3.6.1.3 0 .7-.2 1z"/></svg>`;
  const vendorLine = (r) => `<p class="ven">${esc(r.vendor)}<button class="tel" data-tel="${esc(r.vendor)}" aria-label="${esc(r.vendor)}的聯絡方式">${TEL}</button>　<span class="qty">${qtyLine(r)}</span></p>`;
  function qtyLine(r) {
    if (r.stage === "back" && r.sentQty != null) {
      const warn = R.qtyCheck(r);
      return `送出 ${r.sentQty}／回廠 ${(Number(r.backQty) || 0) + (Number(r.ngQty) || 0)} 件${warn ? ` <span class="flag">${warn}</span>` : ""}`;
    }
    return r.stage === "out" && Number(r.backQty) > 0 ? `送出 ${r.sentQty ?? r.qty}／已回 ${r.backQty} 件` : `${r.qty} 件`;
  }

  // ---------- 篩選：加工類別、廠商 ----------
  let fKind = "", fVendor = "";
  const kindName = (r) => r.kind || "未分類";
  const hit = (r) => (!fKind || kindName(r) === fKind) && (!fVendor || r.vendor === fVendor);
  function renderFilters() {
    const all = VIEW.rows, every = all.concat(VIEW.unlogged), count = (f) => all.filter(f).length;
    const kinds = every.some((r) => r.kind) ? [...new Set(every.map(kindName))].sort((a, b) => (a === "未分類") - (b === "未分類") || a.localeCompare(b, "zh-TW")) : [];
    if (fKind && !kinds.includes(fKind)) fKind = "";
    const inKind = (r) => !fKind || kindName(r) === fKind;
    const vendors = [...new Set(every.filter(inKind).map((r) => r.vendor))].sort((a, b) => count((r) => r.vendor === b) - count((r) => r.vendor === a) || a.localeCompare(b, "zh-TW"));
    if (fVendor && !vendors.includes(fVendor)) fVendor = "";
    const chip = (attr, v, text, n, on) => `<button class="btn" ${attr}="${esc(v)}" title="${esc(v || "全部")}" aria-pressed="${on}">${esc(text)} ${n}</button>`;
    $("filters").innerHTML = `<div><b>加工類別</b>${kinds.length ? chip("data-fk", "", "全部", all.length, !fKind) + kinds.map((k) => chip("data-fk", k, k, count((r) => kindName(r) === k), fKind === k)).join("")
        : `<span class="muted">還沒設定${canEdit ? "，請按「看廠商表現」替廠商填類別" : ""}</span>`}</div>
      <div><b>廠商</b>${chip("data-fv", "", "全部", count(inKind), !fVendor)}${vendors.map((v) => chip("data-fv", v, short(v), count((r) => r.vendor === v), fVendor === v)).join("")}</div>`;
  }

  function sendCell(r) {
    if (r.sentAt) return md(r.sentAt);
    const txt = !r.plan ? "" : r.lateDays ? red(dayText(r.plan)) : dayText(r.plan);
    return txt + (canEdit && !picking ? ` <button class="btn" data-plan="${key(r)}">${r.plan ? "改" : "排日期"}</button>` : txt ? "" : "未排") +
      (r.planTimes ? `<small>改過 ${r.planTimes} 次，${esc(r.planWhy)}</small>` : "");
  }
  function backCell(r) {
    if (r.stage === "back") return md(r.backAt);
    if (r.stage !== "out") return `<span class="est">約 ${md(r.eta)}</span>`;
    if (editing === r.wo + "|" + r.seq) return `<input type="date" id="newDue" min="${today}" value="${esc(r.dueBack)}"> <button class="btn" data-save="${key(r)}">存</button> <button class="btn" data-cancel="1">取消</button>`;
    return (r.dueBack ? (r.lateDays > 0 ? red(dayText(r.dueBack)) : dayText(r.dueBack)) : "") +
      (canEdit && !picking ? ` <button class="btn" data-edit="${key(r)}">${r.dueBack ? "改" : "填日期"}</button>` : r.dueBack ? "" : "未填") +
      (r.times ? `<small>改過 ${r.times} 次</small>` : "");
  }

  // 卡片下面的大按鈕：還沒送的「登記已送出」，在廠商的「登記已回廠」
  const logBtn = (r) => !canEdit || picking || r.stage === "back" ? "" : `<button class="log" data-log="${key(r)}">${r.stage === "out" ? "登記已回廠" : "登記已送出"}</button>` +
    (r.stage === "out" ? "" : `<button class="log alt" data-both="${key(r)}">沒登記送出，但已經回廠</button>`);

  function render() {
    renderFilters();
    const rows = VIEW.rows.filter(hit).sort(urgent);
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
    sel = new Set([...sel].filter((k) => F[stage].some((r) => kindOf(r) && r.wo + "|" + r.seq === k)));   // 畫面上看不到的不留著
    const kind = pickKind(), can = (r) => kindOf(r) && (!kind || kindOf(r) === kind), on = (r) => sel.has(r.wo + "|" + r.seq);
    $("lanes").innerHTML = Object.keys(NAME).map((k) => [k, F[k].filter((r) => only.has(r))]).map(([k, a]) => `<section><h2>${NAME[k]}<b>${a.length}</b></h2>${picking && a.some(can) ? `<button class="btn all" data-all="${k}">${a.every(on) ? "這一欄全部取消" : "這一欄全選"}</button>` : ""}${a.map((r) => `<article data-key="${key(r)}" class="${level(r)} ${picking ? (can(r) ? "can" : "off") : ""} ${on(r) ? "sel" : ""}">
        <div class="top"><b>${picking && can(r) ? `<input type="checkbox" aria-label="選 ${esc(r.wo)}" ${on(r) ? "checked" : ""}>` : ""}${esc(r.wo)}</b><span>${status(r)}</span></div>
        <p>${esc(r.cust)}　${esc(r.name)}</p>${vendorLine(r)}${r.next ? `<p class="next">下一站：${esc(r.next)}</p>` : ""}
        <div class="dates"><span>${k === "out" || k === "back" ? "回廠" : "送出"}<br>${k === "out" || k === "back" ? backCell(r) : sendCell(r)}</span><span>廠內交期<br>${md(r.due)}</span><span class="full">${spareText(r)}${bufTag(r)}</span></div>${logBtn(r)}</article>`).join("") || "<p>目前沒有</p>"}</section>`).join("");

    const u = VIEW.unlogged.filter(hit);
    $("unlogged").className = u.length ? "" : "hide";
    $("unlogged").innerHTML = `<summary>有 ${u.length} 筆後面已經在做，但委外沒登記，請確認</summary><div class="scroll"><table><tr><th>工單號碼</th><th>客戶</th><th>品名</th><th>廠商</th><th>廠內交期</th>${canEdit ? "<th></th>" : ""}</tr>` +
      u.map((r) => `<tr><td><b>${esc(r.wo)}</b></td><td>${esc(r.cust)}</td><td>${esc(r.name)}</td><td>${esc(r.vendor)}</td><td>${md(r.due)}</td>${canEdit ? `<td><button class="btn" data-both="${key(r)}">補登送出和回廠</button></td>` : ""}</tr>`).join("") + `</table></div>`;

    const names = [...new Set(Object.keys(VIEW.vendors).concat(VIEW.rows.map((r) => r.vendor), VIEW.unlogged.map((r) => r.vendor), Object.keys(VIEW.info)))];
    const days = (n) => (n == null ? "—" : n + " 天"), gap = (v) => { const g = v.promDays == null ? null : Math.round((v.realDays - v.promDays) * 10) / 10; return g == null ? "—" : g > 0 ? `慢 ${g} 天` : g < 0 ? `快 ${-g} 天` : "一樣"; };
    $("vendors").innerHTML = `<tr><th>廠商</th><th>加工類別</th><th>準交率</th><th>承諾天數</th><th>實際天數</th><th>差多少</th><th>不良率</th><th>回廠筆數</th><th>聯絡人</th>${canEdit ? "<th></th>" : ""}</tr>` +
      names.map((n) => [n, VIEW.vendors[n] || { n: 0, ontime: null }, VIEW.info[n] || {}]).sort((a, b) => b[1].n - a[1].n).map(([n, v, c]) =>
        `<tr><td><b>${esc(n)}</b></td><td>${esc(c.kind || "沒填")}</td>${v.n ? `<td>${v.ontime == null ? "紀錄太少" : `<b>${v.ontime}%</b>`}</td><td>${days(v.promDays)}</td><td>${days(v.realDays)}</td><td>${gap(v)}</td><td>${v.ng == null ? "—" : v.ng + "%"}</td>` : `<td colspan="5" class="muted">近 90 天沒有回廠紀錄</td>`}<td>${v.n}</td>
          <td>${esc([c.contact, c.phone].filter(Boolean).join("　") || "沒填")}</td>${canEdit ? `<td><button class="btn" data-ven="${esc(n)}">改</button></td>` : ""}</tr>`).join("");
    $("updated").textContent = "資料更新 " + loadedAt;
    $("btnVendors").classList.remove("hide");
    $("btnPick").classList.toggle("hide", !canEdit || picking);
    $("pickBar").classList.toggle("hide", !picking);
    document.body.classList.toggle("picking", picking);
    $("pickTxt").textContent = sel.size ? `已選 ${sel.size} 張` : "點卡片來選，送出日和回廠日要分開改";
    $("pickGo").textContent = kind === "back" ? "改預計回廠日" : kind ? "改預計送出日" : "選日期";
    $("pickGo").disabled = !sel.size;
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

  // ---------- 排送出日、改回廠日（一張或多張） ----------
  let planning = null;                                              // { kind: "plan" 送出日 | "back" 回廠日, keys }
  const rowOf = (key) => VIEW.rows.find((r) => r.wo + "|" + r.seq === key);
  const kindOf = (r) => (r.stage === "soon" || r.stage === "wait" ? "plan" : r.stage === "out" ? "back" : "");
  const pickKind = () => { const r = sel.size && rowOf([...sel][0]); return r ? kindOf(r) : ""; };
  const oldDate = (r) => (planning.kind === "plan" ? r.plan : r.dueBack);
  const targets = () => planning.keys.map(rowOf).filter((r) => r && kindOf(r) === planning.kind);
  function openPlan(kind, keys) {
    planning = { kind, keys };
    const rows = targets(), r = rows[0], many = rows.length > 1, word = kind === "plan" ? "預計送出日" : "預計回廠日";
    if (!r) return;
    $("pTitle").textContent = many ? `${rows.length} 張一起改${word}` : (oldDate(r) ? "改" : "排") + word;
    $("pWho").textContent = many ? "全部改成同一天" : `${r.wo}　${r.cust}　${r.name}　→　${r.vendor}`;
    $("pLabel").textContent = kind === "plan" ? "預計哪天送" : "預計哪天回廠";
    $("pDate").min = today; $("pDate").value = !many && oldDate(r) >= today ? oldDate(r) : "";
    $("pWhyBox").classList.toggle("hide", kind !== "plan" || !rows.some((x) => x.plan));
    $("pWhy").value = ""; $("pOther").value = ""; $("pOther").classList.add("hide"); $("pErr").textContent = "";
    showImpact(); $("planDlg").showModal();
  }
  // 選日期時馬上看到會不會趕不上
  function showImpact() {
    const d = $("pDate").value, rows = targets();
    if (!rows.length || !d || d < today) { $("pImpact").innerHTML = `<span class="muted">選了日期，這裡會算來不來得及</span>`; return; }
    const etaOf = (r) => (planning.kind === "back" ? d : R.etaIfSent(d, r.stage === "soon" ? R.addDays(today, 1) : today, r.avg));
    const sun = "日六".includes(wd(d)) ? `<br>這天是星期${wd(d)}，請確認廠商有上班` : "";
    if (rows.length === 1) {
      const r = rows[0], eta = etaOf(r);
      $("pImpact").innerHTML = (planning.kind === "back" ? `${dayText(d)}回廠` : `${dayText(d)}送出 → 約 ${dayText(eta)}回廠`) +
        `<br>廠內交期 ${md(r.due)}　${bufTag({ buf: R.buffer(r, eta) })}${sun}`;
      return;
    }
    const list = rows.map((r) => ({ r, buf: R.buffer(r, etaOf(r)) })).sort((a, b) => (a.buf ?? 999) - (b.buf ?? 999)), bad = list.filter((x) => x.buf != null && x.buf < 0).length;
    $("pImpact").innerHTML = `${dayText(d)}：${bad ? red(`有 ${bad} 張會趕不上廠內交期`) : "全部都來得及"}${sun}<ul>` +
      list.map((x) => `<li>${esc(x.r.wo)}　${esc(x.r.vendor)}　${bufTag(x)}</li>`).join("") + "</ul>";
  }
  function saveDemo(r, d, why) {
    const x = DATA.routes.find((q) => q.work_order_no === r.wo && String(q.seq) === String(r.seq)), f = planning.kind === "plan" ? "plan_send" : "due_back";
    if (x[f]) { x[f + "_first"] = x[f + "_first"] || x[f]; x[f + "_changes"] = (x[f + "_changes"] || 0) + 1; if (f === "plan_send") x.plan_send_reason = why; }
    x[f] = d;
  }
  async function savePlan() {
    const d = $("pDate").value, bad = (s) => { $("pErr").textContent = s; }, all = targets();
    if (!all.length) return bad("剛剛有變動，請關掉重新選");
    if (!d) return bad("請選日期");
    if (d < today) return bad(planning.kind === "plan" ? "不能排過去的日期。如果已經送出，請按卡片上的「登記已送出」" : "不能填過去的日期。如果已經回廠，請按卡片上的「已回廠」");
    const rows = all.filter((r) => oldDate(r) !== d);                // 本來就是這天的不用再存
    if (!rows.length) return bad("日期跟原本一樣");
    const why = $("pWhy").value === "其他" ? $("pOther").value.trim() : $("pWhy").value;
    if (planning.kind === "plan" && rows.some((r) => r.plan) && !why) return bad("請選改日期的原因");
    const fail = [];
    $("pSave").disabled = $("pCancel").disabled = true;
    for (const [i, r] of rows.entries()) {
      if (rows.length > 1) bad(`存檔中 ${i + 1}／${rows.length}`);
      if (DEMO) { saveDemo(r, d, why); continue; }
      let error;
      try {
        ({ error } = planning.kind === "plan"
          ? await sb.rpc("os_set_plan", { p_wo: r.wo, p_seq: r.seq, p_plan: d, p_reason: (r.plan && why) || null })
          : await sb.rpc("os_set_due", { p_wo: r.wo, p_seq: r.seq, p_due: d }));
      } catch (e) { error = e; }
      if (error) fail.push({ r, why: error.message || "連線失敗" });
    }
    $("pSave").disabled = $("pCancel").disabled = false;
    if (fail.length) {                                               // 沒存成功的留在視窗裡，可以直接再按一次
      planning.keys = fail.map((x) => x.r.wo + "|" + x.r.seq);
      await load();
      return bad((rows.length > fail.length ? `存好 ${rows.length - fail.length} 張，` : "") + `${fail.length} 張沒存成功：` + fail.map((x) => `${x.r.wo}（${x.why}）`).join("、"));
    }
    picking = false; sel.clear(); $("planDlg").close();
    if (DEMO) { VIEW = R.build(DATA, today); render(); } else await load();
  }
  $("btnPick").onclick = () => { picking = true; editing = null; sel.clear(); render(); };
  $("pickEnd").onclick = () => { picking = false; sel.clear(); render(); };
  $("pickGo").onclick = () => openPlan(pickKind(), [...sel]);
  $("lanes").addEventListener("click", (e) => {
    if (!picking || e.target.closest("[data-tel]")) return;
    const lane = e.target.closest("[data-all]"), card = e.target.closest("article.can");
    if (lane) {
      const keys = [...lane.parentNode.querySelectorAll("article.can")].map((x) => x.dataset.key), full = keys.every((k) => sel.has(k));
      keys.forEach((k) => (full ? sel.delete(k) : sel.add(k)));
    } else if (card) { const k = card.dataset.key; if (!sel.delete(k)) sel.add(k); } else return;
    render();
    if (card) { const box = [...document.querySelectorAll("article.can")].find((x) => x.dataset.key === card.dataset.key); if (box) box.querySelector("input").focus({ preventScroll: true }); }
  });
  $("btnVendors").onclick = () => $("perfDlg").showModal();
  $("perfEnd").onclick = () => $("perfDlg").close();
  $("pDate").oninput = showImpact;
  $("pWhy").onchange = () => $("pOther").classList.toggle("hide", $("pWhy").value !== "其他");
  $("pSave").onclick = savePlan;
  $("pCancel").onclick = () => $("planDlg").close();

  // ---------- 登記已送出、已回廠（用後台「委外追蹤」同一組 os_send／os_back） ----------
  let logging = null, noteTimer = 0;                                // { key, back 要填回廠, both 送出和回廠一起補 }
  const logRow = (k) => rowOf(k) || VIEW.unlogged.find((r) => r.wo + "|" + r.seq === k);
  function openLog(k, both) {
    const r = logRow(k);
    if (!r) return;
    const back = both || r.stage === "out", all = r.sentQty ?? r.qty;
    logging = { key: k, back, both };
    $("lTitle").textContent = both ? "補登送出和回廠" : back ? "登記已回廠" : "登記已送出";
    $("lWho").textContent = `${r.wo}　${r.cust}　${r.name}　${back ? "←" : "→"}　${r.vendor}`;
    $("lDayText").textContent = back ? "哪天回廠" : "哪天送出";
    $("lDay").value = $("lDay").max = today; $("lDay").min = back && !both ? r.sentAt : "";
    $("lSentBox").classList.toggle("hide", !both); $("lSent").value = $("lSentQty").value = ""; $("lSent").max = today;
    if (both) { $("lDay").value = ""; $("lSentQty").value = all || ""; }
    $("lQtyText").textContent = back ? "良品數量（不含不良）" : "送出數量";
    $("lQty").value = all || ""; $("lNg").value = 0; $("lDue").value = r.dueBack || ""; $("lDue").min = today;
    $("lNgBox").classList.toggle("hide", !back); $("lDueBox").classList.toggle("hide", back);
    $("lErr").textContent = ""; $("lSave").textContent = both ? "確定補登" : back ? "確定已回廠" : "確定已送出";
    showLog(); $("logDlg").showModal();
  }
  const num = (id) => ($(id).value.trim() === "" ? NaN : Number($(id).value));
  // 填的時候馬上看到數量差多少、來不來得及
  function showLog() {
    const r = logging && logRow(logging.key);
    if (!r) return;
    if (logging.back) {
      const sent = logging.both ? (num("lSentQty") >= 0 ? num("lSentQty") : null) : r.sentQty;
      const warn = R.qtyCheck({ stage: "back", sentQty: sent, backQty: num("lQty") || 0, ngQty: num("lNg") || 0 });
      $("lInfo").innerHTML = (sent == null ? (logging.both ? "請填送出數量" : "送出時沒有填數量，不能比對") : `送出 ${sent} 件，${warn ? red(warn) : "數量正確"}`) +
        (/短少/.test(warn) ? "<br>如果還有一部分在廠商，請等全部回來再按" : "") +
        (logging.both ? `<br><span class="muted">日期會算進廠商的加工天數，不確定請先問廠商或看送貨單，不要用猜的</span>` : "");
    } else {
      const d = $("lDue").value;
      $("lInfo").innerHTML = d ? `廠內交期 ${md(r.due)}　${bufTag({ buf: R.buffer(r, d) })}` : `<span class="muted">還沒問到廠商可以先空著，卡片會提醒「沒有回廠日」</span>`;
    }
  }
  function note(s) {
    $("note").textContent = s; $("note").classList.remove("hide");
    clearTimeout(noteTimer); noteTimer = setTimeout(() => $("note").classList.add("hide"), 7000);
  }
  async function saveLog() {
    const { key: k, back, both } = logging, r = logRow(k), bad = (s) => { $("lErr").textContent = s; };
    if (!r || (r.stage === "out") !== (back && !both) || r.stage === "back") return bad("這張剛剛有人改過，請關掉重新看");
    const day = $("lDay").value, qty = num("lQty"), ng = back ? num("lNg") : 0, due = $("lDue").value || null;
    const sentDay = both ? $("lSent").value : r.sentAt, sentQty = num("lSentQty");
    if (both && !sentDay) return bad("請選哪天送出");
    if (!day) return bad(both ? "請選哪天回廠" : "請選日期");
    if (day > today || (both && sentDay > today)) return bad("不能填未來的日期");
    if (back && day < sentDay) return bad(`回廠日不能早於送出日 ${md(sentDay)}`);
    if (both && !(sentQty > 0)) return bad("請填正確的送出數量");
    if (!(qty >= 0) || !(ng >= 0) || !(qty + ng > 0)) return bad("請填正確的數量");
    if (!back && due && due < day) return bad("預計回廠日不能早於送出日");
    $("lSave").disabled = $("lCancel").disabled = true;
    let error = null, sentDone = false;
    if (DEMO) {
      Object.assign(DATA.routes.find((x) => x.work_order_no === r.wo && String(x.seq) === String(r.seq)),
        both ? { sent_at: sentDay, sent_qty: sentQty, back_at: day, back_qty: qty, back_ng: ng } : back ? { back_at: day, back_qty: qty, back_ng: ng } : { sent_at: day, sent_qty: qty, due_back: due });
    } else {
      try {
        // 先看一次最新狀態，免得蓋掉別人剛登記的
        const now = await sb.from("work_order_routes").select("sent_at,back_at").eq("work_order_no", r.wo).eq("seq", r.seq).maybeSingle();
        if (now.error) throw now.error;
        if (!now.data || now.data.back_at || !!now.data.sent_at !== (back && !both)) throw new Error("這張剛剛有人登記過了，請關掉後按「重新整理」");
        if (both) {                                                  // 先補送出，再登記回廠
          const first = await sb.rpc("os_send", { p_wo: r.wo, p_seq: r.seq, p_sent_at: sentDay, p_qty: sentQty, p_due_back: null });
          if (first.error) throw first.error;
          sentDone = true;
        }
        ({ error } = back
          ? await sb.rpc("os_back", { p_wo: r.wo, p_seq: r.seq, p_back_at: day, p_qty: qty, p_ng: ng })
          : await sb.rpc("os_send", { p_wo: r.wo, p_seq: r.seq, p_sent_at: day, p_qty: qty, p_due_back: due }));
      } catch (e) { error = e; }
    }
    $("lSave").disabled = $("lCancel").disabled = false;
    if (error && sentDone) {                                         // 只存到送出：卡片改到「廠商加工中」，回廠再按一次就好
      await load();
      return bad("送出已補好，回廠沒有存成功。請關掉後，到「廠商加工中」找這張按「登記已回廠」");
    }
    if (error) return bad("沒有存成功：" + (error.message || "連線失敗"));
    $("logDlg").close(); editing = null;
    if (DEMO) { VIEW = R.build(DATA, today); render(); } else await load();
    const now = rowOf(k);
    note(`${r.wo} 已${both ? "補登送出和回廠" : back ? "登記回廠" : "登記送出"}，` + (now ? `移到「${NAME[now.stage]}」` : "後面沒有等著開工的廠內站，所以不再列在看板"));
  }
  ["lSent", "lSentQty", "lDay", "lQty", "lNg", "lDue"].forEach((id) => { $(id).oninput = showLog; });
  $("lSave").onclick = saveLog;
  $("lCancel").onclick = () => $("logDlg").close();

  // ---------- 廠商聯絡方式：滑鼠移上去先看，點一下固定 ----------
  let telName = "", telPin = false, telTimer = 0;
  const telHide = () => { telName = ""; telPin = false; $("telPop").classList.add("hide"); };
  function telShow(btn, pin) {
    const n = btn.dataset.tel, c = VIEW.info[n] || {}, box = $("telPop"), at = btn.getBoundingClientRect();
    clearTimeout(telTimer); telName = n; telPin = pin;
    const dial = String(c.phone || "").split(/[#轉分]/)[0].replace(/[^\d+]/g, "");
    box.innerHTML = `<b>${esc(n)}</b>` + (c.contact || c.phone || c.note
      ? `<p>聯絡人：${esc(c.contact || "沒填")}</p><p>電話：${dial ? `<a href="tel:${dial}">${esc(c.phone)}</a>` : esc(c.phone || "沒填")}</p>${c.note ? `<p>備註：${esc(c.note)}</p>` : ""}`
      : `<p>還沒填聯絡人和電話</p>`) + (canEdit ? `<button class="btn" data-ven="${esc(n)}">${c.contact || c.phone ? "修改" : "填寫"}</button>` : "");
    box.classList.remove("hide");
    const w = box.offsetWidth, h = box.offsetHeight;
    box.style.left = Math.max(8, Math.min(at.left, document.documentElement.clientWidth - w - 8)) + "px";
    box.style.top = (at.bottom + h + 8 > innerHeight && at.top > h + 8 ? at.top - h - 4 : at.bottom + 4) + "px";
  }
  document.addEventListener("pointerover", (e) => {
    if (e.pointerType !== "mouse" || telPin || !VIEW) return;
    const t = e.target.closest("[data-tel]");
    if (t) { if (telName !== t.dataset.tel) telShow(t, false); clearTimeout(telTimer); }
    else if (e.target.closest("#telPop")) clearTimeout(telTimer);
    else if (telName) { clearTimeout(telTimer); telTimer = setTimeout(telHide, 250); }
  });
  document.addEventListener("click", (e) => {
    const t = e.target.closest("[data-tel]");
    if (t && VIEW) { if (telPin && telName === t.dataset.tel) telHide(); else telShow(t, true); }
    else if (!e.target.closest("#telPop") || e.target.closest("[data-ven]")) telHide();
  });
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") telHide(); });
  addEventListener("scroll", telHide, { passive: true });

  let vendorEdit = "";
  function openVendor(n) {
    const c = VIEW.info[n] || {};
    vendorEdit = n; $("vName").textContent = n; $("vErr").textContent = "";
    $("vKind").value = c.kind || ""; $("vContact").value = c.contact || ""; $("vPhone").value = c.phone || ""; $("vNote").value = c.note || "";
    $("vKinds").innerHTML = [...new Set(["熱處理", "線切割", "電鍍", "陽極", "焊接", "雷射切割"].concat(Object.values(VIEW.info).map((x) => x.kind).filter(Boolean)))].map((k) => `<option value="${esc(k)}">`).join("");
    $("venDlg").showModal();
  }
  $("vCancel").onclick = () => $("venDlg").close();
  $("vSave").onclick = async () => {
    const v = { kind: $("vKind").value.trim(), contact: $("vContact").value.trim(), phone: $("vPhone").value.trim(), note: $("vNote").value.trim() };
    if (DEMO) {
      DATA.contacts = DATA.contacts.filter((c) => c.name !== vendorEdit).concat({ name: vendorEdit, ...v });
      VIEW = R.build(DATA, today); render(); return $("venDlg").close();
    }
    $("vSave").disabled = true;
    let error;
    try { ({ error } = await sb.rpc("os_vendor_save", { p_name: vendorEdit, p_kind: v.kind, p_contact: v.contact, p_phone: v.phone, p_note: v.note })); } catch (x) { error = x; }
    $("vSave").disabled = false;
    if (error) { $("vErr").textContent = /os_vendor|schema cache/i.test(error.message) ? "要先在資料庫執行 _live_v172_os_vendors.sql" : error.message || "連線失敗"; return; }
    $("venDlg").close(); await load();
  };

  document.addEventListener("click", async (e) => {
    const b = e.target.closest("button");
    if (!b || !VIEW) return;
    if (b.dataset.st) { stage = stage === b.dataset.st ? "all" : b.dataset.st; editing = null; render(); }
    else if (b.dataset.fk != null) { fKind = b.dataset.fk; fVendor = ""; editing = null; render(); }
    else if (b.dataset.fv != null) { fVendor = b.dataset.fv; editing = null; render(); }
    else if (b.dataset.ven) openVendor(b.dataset.ven);
    else if (b.dataset.log) openLog(b.dataset.log, false);
    else if (b.dataset.both) openLog(b.dataset.both, true);
    else if (b.dataset.plan) openPlan("plan", [b.dataset.plan]);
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
