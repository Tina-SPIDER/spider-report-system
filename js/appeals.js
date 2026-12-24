// ============================================================
//  申訴處理（只有主管）：員工在「我的績效」送出的申訴／補正，在這裡通過或駁回
//  通過後，電腦每小時重算點數時會自動套用：
//    補正（填實際結束時間）→ 這一筆改成該時間結束，工時重算，違規自動解除（若不再違規）
//    申訴「我其實有按」    → 這一筆不算違規
//    同單連坐／其他        → 主管可另外填「補點數」，會加到那位員工那一站
//    修改（報工內容填錯）  → 通過的當下，資料庫就把數量／報廢／結束時間／備註改進那筆報工，並記下改前的值
//    作廢（報錯工單）      → 通過的當下，資料庫就把那筆報工標成「已作廢」（不計工時、點數、報表；可在報工紀錄還原）
//  資料表：appeals（supabase/_live_v103_appeals.sql）
// ============================================================
window.Appeals = { tab: "pending" };
Object.assign(window.I18N.zh, { nav_appeals: "申訴處理" });
Object.assign(window.I18N.vi, { nav_appeals: "Xử lý khiếu nại" });

Appeals.KIND = { fix: "補正：忘記按結束／暫停（員工填了實際時間）", deny: "申訴：我其實有按，不是違規", team: "申訴：同單連坐不合理", other: "其他", void: "作廢：我報錯工單，請幫我作廢", edit: "修改：報工內容填錯", add: "補登：忘記報工", red: "申請撤銷紅單（紀錄不用改）" };

Appeals.render = async function () {
  const box = document.getElementById("appealsBox");
  if (!box || !App.ME || App.ME.role !== "主管") return;
  box.innerHTML = '<p class="muted">…</p>';
  await Report.ensureMachines();
  // 待處理的全部抓（再舊都要看得到），已處理的只列最近 200 筆
  const SEL = "*, emp:employees!appeals_employee_id_fkey(name,team)";
  const [pq, dq] = await Promise.all([
    sb.from("appeals").select(SEL).eq("status", "待處理").order("created_at", { ascending: false }).limit(1000),
    sb.from("appeals").select(SEL).neq("status", "待處理").order("created_at", { ascending: false }).limit(200),
  ]);
  const error = pq.error || dq.error, data = (pq.data || []).concat(dq.data || []);
  if (error && !/appeals|schema cache|42P01|PGRST205/i.test((error.message || "") + error.code)) { box.innerHTML = `<p class="muted">${friendlyErr(error)}</p>`; return; }
  if (error) { box.innerHTML = '<p class="muted">申訴功能還沒啟用（Supabase 要先跑 _live_v103_appeals.sql）。</p>'; return; }
  const all = data || [], pend = all.filter((r) => r.status === "待處理"), done = all.filter((r) => r.status !== "待處理");
  const esc = msEsc, cur = Appeals.tab === "pending" ? pend : done;
  const toLocal = (iso) => { if (!iso) return ""; const d = new Date(iso), p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()); };
  const pendingV = (r) => r.status === "待處理";
  const curJob = {};
  let jobsOk = false;   // 查得到清單才敢說「那筆報工不見了」
  const eIds = [...new Set(pend.filter((r) => r.job_id).map((r) => r.job_id))];
  if (eIds.length) { const { data: cj } = await sb.from("jobs").select("id,work_order_no,station,machine,status,start_at,end_at,qty,scrap_qty,note,batch_id,paused_minutes").in("id", eIds); jobsOk = !!cj; (cj || []).forEach((x) => (curJob[x.id] = x)); }
  const pausesOf = {};
  if (eIds.length) { const { data: ps } = await sb.from("job_pauses").select("job_id,created_at,resumed_at").in("job_id", eIds); (ps || []).forEach((x) => (pausesOf[x.job_id] = pausesOf[x.job_id] || []).push(x)); }
  const fmtV = (v, isT) => (v == null || v === "" ? "—" : isT ? esc(toLocal(v).replace("T", " ")) : esc(v));
  // 改前 → 改後：待處理用「目前值」，已處理用系統當時記下的 old_*
  const diff = (r) => {
    if (r.kind !== "edit" || (r.mgr_change && Object.keys(r.mgr_change).length)) return "";
    const form = !!editable(r);   // 有表單的待處理卡片只列備註
    const c = r.status === "待處理" ? (curJob[r.job_id] || {}) : { qty: r.old_qty, scrap_qty: r.old_scrap, end_at: r.old_end, note: r.old_note };
    const L = [];
    if (!form && r.new_qty != null) L.push(["完成數量", fmtV(c.qty), fmtV(r.new_qty)]);
    if (!form && r.new_scrap != null) L.push(["報廢數量", fmtV(c.scrap_qty), fmtV(r.new_scrap)]);
    if (!form && r.new_end != null) L.push(["結束時間", fmtV(c.end_at, 1), fmtV(r.new_end, 1)]);
    if (r.new_note != null) L.push(["備註", fmtV(c.note), fmtV(r.new_note)]);
    if (!L.length) return "";
    return `<div style="margin-top:6px;border:1px solid rgba(127,127,127,.3);border-radius:8px;padding:6px 10px;font-size:13px">${L.map((x) => `<div>${x[0]}：<span class="muted">${x[1]}</span> → <b>${x[2]}</b></div>`).join("")}</div>`;
  };
  // 主管審核時可再調整（作廢、自主檢缺失、合併報工不開放）；「補登」沒有舊紀錄
  const editable = (r) => {
    if (r.status !== "待處理" || r.kind === "void" || r.selfcheck_id) return null;
    if (r.kind === "add") return {};
    const j = curJob[r.job_id];
    return j && j.status !== "void" && !j.batch_id ? j : null;
  };
  const jobForm = (r, j) => {
    const add = r.kind === "add";
    const cur = { wo: j.work_order_no || "", station: j.station || "", machine: j.machine || "", start: toLocal(j.start_at), end: toLocal(j.end_at), qty: String(j.qty ?? ""), scrap: String(j.scrap_qty ?? "") };
    const ask = { wo: r.new_wo, station: r.new_station, machine: r.new_machine, start: r.new_start && toLocal(r.new_start), qty: r.new_qty, scrap: r.new_scrap,
      end: r.kind === "fix" ? r.actual_end && toLocal(r.actual_end) : r.new_end && toLocal(r.new_end) };
    const F = [["wo", "工單號碼", "text"], ["station", "工站", Report.stationList()], ["machine", "機台", Report.machineList().map((x) => x.code)],
      ["start", "開始時間", "datetime-local"], ["end", "結束時間", "datetime-local"], ["qty", "完成數量", "number"], ["scrap", "報廢數量", "number"]];
    return `<div style="border:1px solid rgba(127,127,127,.3);border-radius:8px;padding:8px 10px">
      <b style="font-size:13px">${add ? "要補登的內容" : "這筆報工"}（可以再調整，按「通過」才生效）</b>
      <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(245px,1fr));gap:8px;margin-top:6px">${F.map(([k, label, type]) => {
        const v = String(ask[k] ?? cur[k]), diff = !add && v !== cur[k], mark = diff ? "background:#3a3217;border-color:#fbbf24;" : "";
        const field = Array.isArray(type)
          ? `<select class="ap-${k}" style="width:100%;margin-top:3px;${mark}">${[...new Set(["", ...type, v])].map((o) => `<option value="${esc(o)}"${o === v ? " selected" : ""}>${esc(o || (k === "machine" ? "不用機台" : "—"))}</option>`).join("")}</select>`
          : `<input type="${type}" class="ap-${k}" value="${esc(v)}"${type === "number" ? ' min="0" step="1"' : ""} style="width:100%;margin-top:3px;${mark}">`;
        return `<label style="font-size:12px" class="muted">${label}${field}${diff ? `<span style="color:#fbbf24">原本：${esc(cur[k].replace("T", " ") || "—")}</span>` : ""}</label>`;
      }).join("")}</div>${"cut_lunch" in r ? `<div style="margin-top:8px">${["lunch", "dinner"].map((k) => `<label style="display:block;margin:4px 0;font-size:14px"><input type="checkbox" class="ap-cut-${k}"${r["cut_" + k] ? " checked" : ""} style="width:17px!important;height:17px;display:inline-block;margin:0 8px 0 0;vertical-align:middle">${t("cut_" + k)}<span class="muted ap-cutn-${k}"></span></label>`).join("")}<div class="ap-cutsum" style="color:#34d399;font-weight:700"></div></div>` : ""}</div>`;
  };
  // 通過後實際改了什麼（已處理的卡片）
  const changed = (r) => {
    const c = r.mgr_change;
    if (!c || !Object.keys(c).length) return "";
    const L = { cut: ["扣休息(分)"], batch: ["整批一起改(張)"], mins: ["這批工時(分)"], wo: ["工單號碼"], station: ["工站"], machine: ["機台"], start: ["開始時間", 1], end: ["結束時間", 1], qty: ["完成數量"], scrap: ["報廢數量"] };
    return `<div style="margin-top:6px;font-size:13px">${r.kind === "add" ? "已補登" : "已改成"}：${Object.keys(L).filter((k) => c[k]).map((k) => `${L[k][0]} ${r.kind === "add" ? "" : `<span class="muted">${fmtV(c[k][0], L[k][1])}</span> → `}<b>${fmtV(c[k][1], L[k][1])}</b>`).join("；")}</div>`;
  };
  // 要處理的那筆報工已經不在（刪掉或已作廢）→ 沒有東西可以通過，只能結案
  const gone = (r) => {
    if (r.status !== "待處理" || !r.job_id || r.kind === "add" || r.selfcheck_id || !jobsOk) return "";
    const j = curJob[r.job_id];
    return !j ? "這筆報工已經不在系統裡" : j.status === "void" ? "這筆報工已經作廢了" : "";
  };
  const GONE_NOTE = (why) => why + "，不需要處理";
  // 一句話：他要你做什麼
  const hm = (v) => (v ? esc(toLocal(v).slice(5).replace("-", "/").replace("T", " ")) : "");
  const wants = (r) => {
    if (r.kind === "void") return "把這筆報工作廢";
    if (r.kind === "add") return "幫他補一筆忘記報的工";
    if (r.kind === "fix") return r.actual_end ? "把結束時間改成 " + hm(r.actual_end) : "沒有填要改的時間（只寫了下面的說明）";
    if (r.kind === "edit") {
      const L = [r.new_qty != null && "完成數量改成 " + esc(r.new_qty), r.new_scrap != null && "報廢數量改成 " + esc(r.new_scrap), r.new_end && "結束時間改成 " + hm(r.new_end), r.new_note != null && "改備註"].filter(Boolean);
      return L.join("、") || "修改報工內容（看下面的說明）";
    }
    return "取消這個缺失（不用改時間）";
  };
  // 相關報工：同一張工令（有日期就只看那天），附暫停時段
  const related = {}, relPause = {};
  await Promise.all(pend.filter((r) => r.work_order_no && r.kind !== "add").map(async (r) => {
    let q = sb.from("jobs").select("id,work_order_no,station,route_seq,status,start_at,end_at,qty,scrap_qty,work_minutes,note").eq("employee_id", r.employee_id).eq("work_order_no", r.work_order_no);
    if (r.work_date) { const a = new Date(r.work_date + "T00:00:00"), b = new Date(a); b.setDate(b.getDate() + 1); q = q.gte("start_at", a.toISOString()).lt("start_at", b.toISOString()); }
    else q = q.lt("start_at", r.created_at);
    const { data: js } = await q.order("start_at", { ascending: false }).limit(20);
    const seq = (String(r.station || "").match(/^\d{3}/) || [])[0];       // 「040 拋光」→ 只看第 040 道
    let list = js || [];
    if (seq && list.some((j) => j.route_seq === seq)) list = list.filter((j) => j.route_seq === seq);
    related[r.id] = list.slice(0, 5).reverse();
    if (window.Floor && Floor.addAbn) await Floor.addAbn(related[r.id], r.employee_id);
  }));
  const relIds = [...new Set(Object.values(related).flat().map((j) => j.id))];
  if (relIds.length) { const { data: ps } = await sb.from("job_pauses").select("job_id,created_at,resumed_at,reason").in("job_id", relIds); (ps || []).forEach((x) => (relPause[x.job_id] = relPause[x.job_id] || []).push(x)); }
  const md = (d) => d.getMonth() + 1 + "/" + d.getDate(), hhmm = (d) => fmtTime(d.toISOString());
  const relHtml = (r) => {
    if (!related[r.id]) return "";
    const list = related[r.id];
    const head = r.work_date ? "他那天做這張單的紀錄" : "他沒有寫日期。送出前做這張單的紀錄（最近幾筆）";
    return `<div style="margin-top:8px"><div class="muted" style="font-size:12px">${head}</div>${list.map((j) => {
      const a = new Date(j.start_at), b = j.end_at ? new Date(j.end_at) : null;
      const pauses = (relPause[j.id] || []).sort((x, y) => (x.created_at < y.created_at ? -1 : 1)).map((x) =>
        `<div style="color:#f0b24d">⏸ ${hhmm(new Date(x.created_at))} 暫停（${esc(x.reason || "")}）${x.resumed_at ? "→ " + hhmm(new Date(x.resumed_at)) + " 繼續" : "→ 之後沒有按繼續"}</div>`).join("");
      return `<div style="border:1px solid ${j.id === r.job_id ? "#f0b24d" : "rgba(127,127,127,.3)"};border-radius:8px;padding:6px 10px;margin-top:4px;font-size:14px${j.status === "void" ? ";opacity:.55;text-decoration:line-through" : ""}">
        <div><b>${md(a)}　${hhmm(a)} → ${b ? (md(b) === md(a) ? "" : md(b) + " ") + hhmm(b) : "進行中"}</b>　${esc(j.station || "")}${j.id === r.job_id ? '　<span style="color:#f0b24d">◀ 他申請的這筆</span>' : ""}</div>
        <div class="muted">${j.status === "done" ? "算工時 " + Math.round(j.work_minutes || 0) + " 分鐘　完成 " + esc(j.qty ?? 0) + "　報廢 " + esc(j.scrap_qty ?? 0) : ""}${j.note ? "　備註：" + esc(j.note) : ""}</div>${pauses}${window.Floor && Floor.abnHtml ? Floor.abnHtml(j) : ""}</div>`;
    }).join("") || '<div style="font-size:13px;margin-top:4px">找不到任何紀錄</div>'}</div>`;
  };
  // v138 合併審核：同一天／同一筆的紅單放在同一張卡，一次審完
  const one = !!(window.Appeal1 && (await Appeal1.ready()));
  let openReds = [], legacy = [];
  const redsOf = {}, redHtml = {};
  if (one && window.Floor) {
    const { data: rt } = await sb.from("red_tickets").select("*").is("void_at", null).gte("created_at", new Date(Date.now() - 90 * 864e5).toISOString());
    openReds = rt || [];
    pend.forEach((r) => { redsOf[r.id] = openReds.filter((x) => x.target_id === r.employee_id && (x.id === r.red_ticket_id || x.ref === "day:" + r.employee_id + ":" + r.work_date
      || (r.job_id && x.ref === "scrap:" + r.job_id) || (r.selfcheck_id && x.ref === "self:" + r.selfcheck_id))); });
    const used = new Set(Object.values(redsOf).flat().map((x) => x.id));
    legacy = openReds.filter((x) => x.appeal_at && !x.decided_at && !used.has(x.id));      // 合併前就送出的紅單申訴
    // 整天型紅單的日期在 ref（day:員工:YYYY-MM-DD），其他用巡檢時間
    const redDate = (x) => { const d = new Date(String(x.ref || "").startsWith("day:") ? String(x.ref).split(":")[2] + "T00:00:00" : x.inspected_at); return `${d.getMonth() + 1}/${d.getDate()}（週${"日一二三四五六"[d.getDay()]}）`; };
    const detail = async (x) => `<div style="border-left:4px solid #dc2626;border-radius:8px;background:rgba(220,38,38,.08);padding:8px 10px;margin-top:8px">
      <b>🟥 紅單　${esc(Floor.kindName(x))}</b><div style="font-size:20px;font-weight:700;margin:4px 0">📅 問題日期：${esc(redDate(x))}</div><div style="font-size:13px">${esc(Floor.desc(x))}</div>${Floor.redDetail(x, await Floor.redJobs(x), [])}</div>`;
    await Promise.all([...openReds.filter((x) => used.has(x.id) || legacy.includes(x))].map(async (x) => (redHtml[x.id] = await detail(x))));
  }
  const nameOf = {};
  if (legacy.length) { const { data: es } = await sb.from("employees").select("id,name,team").in("id", [...new Set(legacy.map((x) => x.target_id))]); (es || []).forEach((e) => (nameOf[e.id] = e.name + "（" + (e.team || "") + "）")); }
  const legacyCard = (x) => `<div class="card" style="margin-bottom:10px" data-red="${esc(x.id)}">
    <div style="display:flex;justify-content:space-between;gap:8px"><b>${esc(nameOf[x.target_id] || "?")}</b><span class="badge warn">待處理</span></div>
    <div style="margin-top:8px;border-radius:8px;padding:8px 10px;font-size:17px;font-weight:700;background:rgba(245,158,11,.16);color:#fcd34d">他要：撤銷紅單（合併前送出的）</div>
    <div style="margin-top:6px;background:rgba(127,127,127,.12);border-radius:8px;padding:8px 10px;font-size:14px">${esc(t("fl_why_" + x.appeal_reason))}${x.appeal_note ? "｜" + esc(x.appeal_note) : ""}</div>${redHtml[x.id] || ""}
    <label style="font-size:12px;display:block;margin-top:10px" class="muted">回覆員工（駁回必填）<input type="text" class="ap-note" style="width:100%;margin-top:3px"></label>
    <div style="display:flex;gap:10px;margin-top:8px"><button class="btn primary ap-red-ok" style="flex:1">撤銷紅單</button><button class="btn ghost ap-red-no" style="flex:1">駁回</button></div></div>`;
  // 「改紀錄」有東西可改嗎
  const fixable = (r) => !gone(r) && (["void", "edit", "add", "deny"].includes(r.kind) || (r.kind === "fix" && !!r.job_id));
  const chk = (cls, label, sub, on, off) => `<label style="display:flex;gap:10px;align-items:flex-start;border:1px solid rgba(127,127,127,.3);border-radius:8px;padding:10px;cursor:pointer${off ? ";opacity:.5" : ""}">
    <input type="checkbox" class="${cls}"${on ? " checked" : ""}${off ? " disabled" : ""} style="width:20px!important;height:20px;flex:none;margin:2px 0 0"><span><b>${label}</b><div class="muted" style="font-size:12px">${sub}</div></span></label>`;
  const oneBox = (r) => {
    const has = (redsOf[r.id] || []).length;
    // 連坐／其他這類：沒有紀錄可改，但主管仍可以「同意」
    const agree = !fixable(r) && r.kind !== "red";
    return chk("ap-fix", agree ? "同意他的申訴" : "改紀錄", fixable(r) ? "他要：" + wants(r) : agree ? "紀錄不會自動改" : "紀錄沒有要改的東西", fixable(r) && !(r.kind === "fix" && !r.actual_end), !fixable(r) && !agree)
      + chk("ap-unred", "撤銷紅單", has ? "不勾＝紅單保留" : "沒有紅單", false, !has);
  };
  // v150 合併報工改結束時間：整批一起改，先讓主管看結果
  const batchFix = (r) => r.status === "待處理" && r.kind === "fix" && !!(curJob[r.job_id] || {}).batch_id;
  const batchView = async (r, c) => {
    const box = c.querySelector(".ap-batch"), end = c.querySelector(".ap-end");
    if (!box || !end || !end.value) return;
    const ask = end.value, { data: v, error } = await sb.rpc("batch_fix_preview", { p_job: r.job_id, p_end: new Date(ask).toISOString() });
    if (end.value !== ask) return;                                                   // 又改了時間，等下一次的結果
    if (error && /schema cache|PGRST202/i.test((error.message || "") + error.code)) return;   // 資料庫還沒升級
    box.hidden = false;
    box.style.borderColor = error ? "#ff7a87" : "#60a5fa";
    if (error) { box.textContent = "⚠ " + error.message; return; }
    const [b, a] = v.items, n = (x) => Math.round(Number(x) * 10) / 10;
    box.innerHTML = `<b>合併報工，${a.length} 張一起改</b><div class="muted" style="font-size:12px">時間照數量分給每張單，加起來等於實際工時；完成數量不變。</div>
      <table style="width:100%;margin-top:6px;font-size:14px"><tr><th style="text-align:left">工單</th><th style="text-align:right">原本（分）</th><th style="text-align:right">改成（分）</th></tr>
      ${a.map((x, i) => `<tr><td>${esc(x.wo)}</td><td style="text-align:right" class="muted">${n(b[i].m)}</td><td style="text-align:right"><b>${n(x.m)}</b></td></tr>`).join("")}
      <tr><td><b>合計</b></td><td style="text-align:right" class="muted">${n(v.mins[0])}</td><td style="text-align:right"><b>${n(v.mins[1])}</b></td></tr></table>`;
  };
  const card = (r) => {
    const who = r.emp ? r.emp.name + "（" + (r.emp.team || "") + "）" : "?";
    const st = r.status === "待處理" ? ["#3a3217", "#f0b24d"] : r.status === "已通過" ? ["#12382a", "#3ccf93"] : ["#3a1e24", "#ff7a87"];
    const where = [r.work_order_no, r.station, r.work_date].filter(Boolean).map(esc).join(" · ");
    const pending = r.status === "待處理";
    const warnV = (r.kind === "void" || r.kind === "edit") && !r.job_id ? '<div style="color:#f0b24d;font-size:12px;margin-top:4px">⚠ 這筆沒有對應的報工，無法自動處理。請駁回並請員工從「報工紀錄」那一列重新送，或你到「報工紀錄」手動處理。</div>' : (r.kind === "void" && pendingV(r) ? '<div style="font-size:12px;margin-top:4px;opacity:.75">按「通過」＝立刻把這筆報工作廢（不計工時，紀錄會留著，可在報工紀錄還原）。</div>' : (r.kind === "edit" && pendingV(r) ? '<div style="font-size:12px;margin-top:4px;opacity:.75">按「通過」＝立刻改進那筆報工（改前的值會記下來），工時依開始、結束時間重算。</div>' : ""));
    const dead = gone(r);
    const warn = dead ? "" : warnV || (r.kind === "fix" && !r.job_id ? '<div style="color:#f0b24d;font-size:12px;margin-top:4px">⚠ 這筆不是從「最近缺失」送出的，系統找不到對應的報工，無法自動改時間。' + (App.POINTS ? "通過時請在「補點數」填要補的點數，或駁回" : "請駁回並") + '請員工從缺失那筆重送。</div>' : "");
    return `<div class="card" style="margin-bottom:10px" data-id="${r.id}">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b>${esc(who)}</b><span style="background:${st[0]};color:${st[1]};border-radius:99px;padding:2px 10px;font-size:12px">${esc(r.status)}</span></div>
      <div style="margin-top:4px"><b>${esc(r.item)}</b></div>
      <div class="muted" style="font-size:12px">${esc(r.selfcheck_id ? "申訴：我有做自主檢（前站未自主檢）— 通過後這筆缺失自動撤銷" : Appeals.KIND[r.kind] || r.kind)}　${where ? where + "　" : ""}${esc(fmtDate(r.created_at))} ${esc(fmtTime(r.created_at))}</div>
      ${pending ? `<div style="margin-top:8px;border-radius:8px;padding:8px 10px;font-size:17px;font-weight:700;background:rgba(245,158,11,.16);color:#fcd34d">${dead ? "⚠ " + dead + "，沒有東西可以處理" : "他要：" + wants(r)}</div>` : ""}
      ${r.actual_end ? `<div style="font-size:13px;margin-top:4px">員工說的實際時間：<b>${esc(toLocal(r.actual_end).replace("T", " "))}</b></div>` : ""}
      <div style="margin-top:6px;background:rgba(127,127,127,.12);border-radius:8px;padding:8px 10px;font-size:14px">${esc(r.note)}</div>${dead ? "" : diff(r)}${warn}${pending ? (redsOf[r.id] || []).map((x) => redHtml[x.id] || "").join("") + ((redsOf[r.id] || []).some((x) => String(x.ref).startsWith("day:")) ? "" : relHtml(r)) : ""}
      ${dead ? `<div style="display:grid;gap:8px;margin-top:10px">
        <label style="font-size:12px" class="muted">結案原因（員工看得到，可以改）<input type="text" class="ap-note" value="${esc(GONE_NOTE(dead))}" style="width:100%;margin-top:3px"></label>
        <button class="btn primary ap-no">結案（不需要處理）</button></div>`
      : pending ? `<div style="display:grid;gap:8px;margin-top:10px">${batchFix(r) ? '<div class="ap-batch" style="border:1px solid #60a5fa;border-radius:8px;padding:8px 10px;font-size:14px" hidden></div>' : ""}
        ${editable(r) ? jobForm(r, editable(r)) : r.kind === "fix" || (r.kind === "edit" && r.new_end) ? `<label style="font-size:12px" class="muted">通過時採用的實際結束時間（可以改）<input type="datetime-local" class="ap-end" value="${toLocal(r.kind === "edit" ? r.new_end : r.actual_end)}" style="width:100%;margin-top:3px"></label>` : ""}
        ${!App.POINTS || r.kind === "void" || r.kind === "edit" || r.kind === "add" || r.selfcheck_id ? "" : `<label style="font-size:12px" class="muted">另外補點數（可空，例：25）<input type="number" class="ap-adj" step="1" placeholder="0" style="width:100%;margin-top:3px"></label>`}
        <label style="font-size:12px" class="muted">處理說明（駁回一定要寫原因）<input type="text" class="ap-note" style="width:100%;margin-top:3px"></label>
        ${one ? oneBox(r) + '<div class="ap-sum" style="border:1px dashed #60a5fa;border-radius:8px;padding:8px 10px;font-size:14px"></div><button class="btn primary ap-go">送出</button>'
          : '<div style="display:flex;gap:10px"><button class="btn primary ap-ok" style="flex:1">通過</button><button class="btn ghost ap-no" style="flex:1">駁回</button></div>'}</div>`
      : `<div style="margin-top:8px;font-size:13px">${window.Appeal1 && Appeal1.result(r) ? '<div style="color:#3ccf93">' + esc(Appeal1.result(r)) + "</div>" : ""}${r.manager_note ? "主管說明：" + esc(r.manager_note) : ""}${App.POINTS && Number(r.adj_points) ? "　補點數：＋" + esc(r.adj_points) : ""}${r.decided_at ? '<span class="muted">　' + esc(fmtDate(r.decided_at)) + "</span>" : ""}</div>${changed(r)}`}
    </div>`;
  };
  box.innerHTML = `<div class="ms-chips" style="margin-bottom:10px"><button class="chip ${Appeals.tab === "pending" ? "on" : ""}" data-t="pending">待處理（${pend.length + legacy.length}）</button><button class="chip ${Appeals.tab === "done" ? "on" : ""}" data-t="done">已處理（${done.length}）</button></div>
    <p class="muted" style="font-size:12px;margin:0 0 10px">${App.POINTS ? "通過後，電腦每小時重算點數時會自動套用（最慢 1 小時後員工的點數就會更新）。" : "通過後，員工的缺失最慢約 2 小時內更新。"}「作廢」類則是通過當下就生效。</p>
    ${Appeals.tab === "pending" ? legacy.map(legacyCard).join("") : ""}
    ${cur.length || (Appeals.tab === "pending" && legacy.length) ? cur.map(card).join("") : '<p class="muted">目前沒有' + (Appeals.tab === "pending" ? "待處理的" : "已處理的") + "申訴。</p>"}`;
  box.querySelectorAll("[data-t]").forEach((b) => { b.onclick = () => { Appeals.tab = b.dataset.t; Appeals.render(); }; });
  box.querySelectorAll(".card[data-red]").forEach((c) => {
    const go = async (ok) => {
      const reply = c.querySelector(".ap-note").value.trim();
      if (!ok && !reply) { c.querySelector(".ap-note").focus(); toast("駁回請寫原因", "err"); return; }
      const { error } = await sb.rpc("red_decide", { p_id: Number(c.dataset.red) || c.dataset.red, p_ok: ok, p_reply: reply || null });
      if (error) { toast("失敗：" + error.message, "err"); return; }
      toast(ok ? "紅單已撤銷" : "已駁回", "ok"); Appeals.render();
    };
    c.querySelector(".ap-red-ok").onclick = () => go(true);
    c.querySelector(".ap-red-no").onclick = () => go(false);
  });
  box.querySelectorAll(".card[data-id]").forEach((c) => {
    const decide = async (status) => {
      const note = c.querySelector(".ap-note").value.trim();
      const fixEl = c.querySelector(".ap-fix"), fix = !!(fixEl && fixEl.checked), unred = !!(c.querySelector(".ap-unred") || {}).checked;
      if (status === "已駁回" && !note) { c.querySelector(".ap-note").focus(); toast("駁回請寫原因", "err"); return; }
      const adjEl = c.querySelector(".ap-adj"), adj = adjEl ? adjEl.value : "";
      const endEl = c.querySelector(".ap-end"), kind = (all.find((x) => String(x.id) === c.dataset.id) || {});
      const sendsEnd = kind.kind === "fix" || (kind.kind === "edit" && kind.new_end);
      const endV = sendsEnd && endEl && endEl.value ? new Date(endEl.value).toISOString() : null;
      const p_adj = adj === "" ? null : Number(adj);
      // 有改到紀錄（或補登）→ 走 v132 的函式；沒改 → 照舊
      const r = all.find((x) => String(x.id) === c.dataset.id), j = status === "已通過" && (!fixEl || fix) ? editable(r) : null;
      const val = (k) => c.querySelector(".ap-" + k).value.trim();
      const asked = j && (r.kind === "add" || r.new_wo != null || r.new_station != null || r.new_machine != null || r.new_start != null);
      const diff = j && c.querySelector(".ap-wo") && (asked || val("wo") !== (j.work_order_no || "") || val("station") !== (j.station || "") || val("machine") !== (j.machine || "")
        || val("start") !== toLocal(j.start_at) || val("end") !== toLocal(j.end_at) || val("qty") !== String(j.qty ?? "") || val("scrap") !== String(j.scrap_qty ?? ""));
      const cl = c.querySelector(".ap-cut-lunch"), cd = c.querySelector(".ap-cut-dinner");
      if (status === "已通過" && (!fixEl || fix) && cl && (cl.checked !== !!r.cut_lunch || cd.checked !== !!r.cut_dinner)) {
        const sc = await sb.rpc("set_appeal_cut", { p_id: c.dataset.id, p_lunch: cl.checked, p_dinner: cd.checked });
        if (sc.error) { toast("失敗：" + sc.error.message, "err"); return; }
      }
      let res, more = null;
      if (diff) {
        // 時間沒動就原樣送回（保留秒數）
        const time = (k, cur) => (!val(k) ? null : val(k) === toLocal(cur) ? cur : new Date(val(k)).toISOString());
        const num = (k) => (val(k) === "" ? null : Number(val(k)));
        const { data: wq } = await sb.from("work_orders").select("qty").eq("work_order_no", val("wo")).maybeSingle();
        if (!wq && val("wo") !== (j.work_order_no || "")) { toast("沒有這張工單號碼", "err"); return; }
        if (!App.qtyGuard(val("wo"), num("qty"), num("scrap"), wq && wq.qty, (m) => toast(m, "err"))) return;
        more = { p_start: time("start", j.start_at), p_end: time("end", j.end_at), p_qty: num("qty"), p_scrap: num("scrap"), p_wo: val("wo"), p_station: val("station"), p_machine: val("machine") };
        if (!fixEl) res = await sb.rpc("decide_appeal_job", Object.assign({ p_id: c.dataset.id, p_note: note || null, p_adj }, more));
      } else if (!fixEl && !(one && status === "已駁回")) {
        res = await sb.rpc("decide_appeal", { p_id: c.dataset.id, p_status: status, p_note: note || null, p_adj, p_end: status === "已通過" ? endV : null });
      }
      if (fixEl || (one && status === "已駁回")) res = await sb.rpc("decide_one", Object.assign({ p_id: c.dataset.id, p_fix: fix, p_unred: unred, p_reply: note || null, p_adj, p_use_job: !!more, p_end: fix ? endV : null }, more || {}));
      const e2 = res.error;
      if (e2) { toast("失敗：" + (e2.message || e2), "err"); return; }
      toast(fixEl ? "已送出" : "已" + (status === "已通過" ? "通過" : "駁回"), "ok"); Appeals.render();
    };
    const bfix = all.find((x) => String(x.id) === c.dataset.id);
    if (bfix && batchFix(bfix) && c.querySelector(".ap-end")) { c.querySelector(".ap-end").addEventListener("change", () => batchView(bfix, c)); batchView(bfix, c); }
    // v134 扣午休／晚餐：依畫面上的開始、結束時間算可扣分鐘
    const rr = all.find((x) => String(x.id) === c.dataset.id), jj = rr && editable(rr);
    if (jj && c.querySelector(".ap-cut-lunch")) {
      const drawCut = () => {
        const ms = (k) => { const v = c.querySelector(".ap-" + k).value; return v ? new Date(v === toLocal(jj[k + "_at"]) ? jj[k + "_at"] : v).getTime() : 0; };
        const a = ms("start"), b = ms("end"), n = BreakCut(a, b, pausesOf[rr.job_id], jj.paused_minutes);
        let sum = 0;
        ["lunch", "dinner"].forEach((k) => {
          const box = c.querySelector(".ap-cut-" + k);
          box.disabled = !n[k]; if (box.checked && n[k]) sum += n[k];
          c.querySelector(".ap-cutn-" + k).textContent = n[k] ? t("cut_min", { n: n[k] }) : t("cut_na");
        });
        const work = Math.max(0, Math.round((b - a) / 60000 - (Number(jj.paused_minutes) || 0)));
        c.querySelector(".ap-cutsum").textContent = sum ? t("cut_sum", { a: work, b: sum, c: Math.max(0, work - sum) }) : "";
      };
      c.addEventListener("input", drawCut); c.addEventListener("change", drawCut); drawCut();
    }
    const ok = c.querySelector(".ap-ok"), no = c.querySelector(".ap-no");
    if (ok) ok.onclick = () => decide("已通過");
    const goBtn = c.querySelector(".ap-go");
    if (goBtn) {   // 兩個都沒勾、也沒補點數＝駁回
      const state = () => {
        const fx = c.querySelector(".ap-fix").checked, ur = c.querySelector(".ap-unred"), adjEl = c.querySelector(".ap-adj");
        return { fx: fx && fixable(all.find((x) => String(x.id) === c.dataset.id)), ur: ur.checked, red: !ur.disabled, ok: fx || ur.checked || !!(adjEl && Number(adjEl.value)) };
      };
      const draw = () => {
        const s = state();
        c.querySelector(".ap-sum").textContent = !s.ok ? "按下去：駁回，紀錄和紅單都不變（要寫原因）。" : "按下去：" + (s.fx ? "紀錄會改" : "紀錄不變") + (s.red ? "，紅單" + (s.ur ? "撤銷" : "保留") : "") + "。";
        goBtn.textContent = s.ok ? "送出" : "駁回"; goBtn.className = "btn ap-go " + (s.ok ? "primary" : "danger");
      };
      c.addEventListener("input", draw); c.addEventListener("change", draw); draw();
      goBtn.onclick = () => decide(state().ok ? "已通過" : "已駁回");
    }
    if (no) no.onclick = () => decide("已駁回");
  });
};
