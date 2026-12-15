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

Appeals.KIND = { fix: "補正：忘記按結束／暫停（員工填了實際時間）", deny: "申訴：我其實有按，不是違規", team: "申訴：同單連坐不合理", other: "其他", void: "作廢：我報錯工單，請幫我作廢", edit: "修改：報工內容填錯", add: "補登：忘記報工" };

Appeals.render = async function () {
  const box = document.getElementById("appealsBox");
  if (!box || !App.ME || App.ME.role !== "主管") return;
  box.innerHTML = '<p class="muted">…</p>';
  await Report.ensureMachines();
  const { data, error } = await sb.from("appeals").select("*, emp:employees!appeals_employee_id_fkey(name,team)").order("created_at", { ascending: false }).limit(200);
  if (error) { box.innerHTML = '<p class="muted">申訴功能還沒啟用（Supabase 要先跑 _live_v103_appeals.sql）。</p>'; return; }
  const all = data || [], pend = all.filter((r) => r.status === "待處理"), done = all.filter((r) => r.status !== "待處理");
  const esc = msEsc, cur = Appeals.tab === "pending" ? pend : done;
  const toLocal = (iso) => { if (!iso) return ""; const d = new Date(iso), p = (n) => String(n).padStart(2, "0"); return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate()) + "T" + p(d.getHours()) + ":" + p(d.getMinutes()); };
  const pendingV = (r) => r.status === "待處理";
  const curJob = {};
  const eIds = [...new Set(pend.filter((r) => r.job_id).map((r) => r.job_id))];
  if (eIds.length) { const { data: cj } = await sb.from("jobs").select("id,work_order_no,station,machine,status,start_at,end_at,qty,scrap_qty,note,batch_id,paused_minutes").in("id", eIds); (cj || []).forEach((x) => (curJob[x.id] = x)); }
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
    const L = { cut: ["扣休息(分)"], wo: ["工單號碼"], station: ["工站"], machine: ["機台"], start: ["開始時間", 1], end: ["結束時間", 1], qty: ["完成數量"], scrap: ["報廢數量"] };
    return `<div style="margin-top:6px;font-size:13px">${r.kind === "add" ? "已補登" : "已改成"}：${Object.keys(L).filter((k) => c[k]).map((k) => `${L[k][0]} ${r.kind === "add" ? "" : `<span class="muted">${fmtV(c[k][0], L[k][1])}</span> → `}<b>${fmtV(c[k][1], L[k][1])}</b>`).join("；")}</div>`;
  };
  const card = (r) => {
    const who = r.emp ? r.emp.name + "（" + (r.emp.team || "") + "）" : "?";
    const st = r.status === "待處理" ? ["#3a3217", "#f0b24d"] : r.status === "已通過" ? ["#12382a", "#3ccf93"] : ["#3a1e24", "#ff7a87"];
    const where = [r.work_order_no, r.station, r.work_date].filter(Boolean).map(esc).join(" · ");
    const pending = r.status === "待處理";
    const warnV = (r.kind === "void" || r.kind === "edit") && !r.job_id ? '<div style="color:#f0b24d;font-size:12px;margin-top:4px">⚠ 這筆沒有對應的報工，無法自動處理。請駁回並請員工從「報工紀錄」那一列重新送，或你到「報工紀錄」手動處理。</div>' : (r.kind === "void" && pendingV(r) ? '<div style="font-size:12px;margin-top:4px;opacity:.75">按「通過」＝立刻把這筆報工作廢（不計工時、點數，紀錄會留著，可在報工紀錄還原）。</div>' : (r.kind === "edit" && pendingV(r) ? '<div style="font-size:12px;margin-top:4px;opacity:.75">按「通過」＝立刻改進那筆報工（改前的值會記下來），工時依開始、結束時間重算。</div>' : ""));
    const warn = warnV || (r.kind === "fix" && !r.job_id ? '<div style="color:#f0b24d;font-size:12px;margin-top:4px">⚠ 這筆不是從「最近缺失」送出的，系統找不到對應的報工，無法自動改時間。通過時請在「補點數」填要補的點數，或駁回請員工從缺失那筆重送。</div>' : "");
    return `<div class="card" style="margin-bottom:10px" data-id="${r.id}">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:center"><b>${esc(who)}</b><span style="background:${st[0]};color:${st[1]};border-radius:99px;padding:2px 10px;font-size:12px">${esc(r.status)}</span></div>
      <div style="margin-top:4px"><b>${esc(r.item)}</b></div>
      <div class="muted" style="font-size:12px">${esc(r.selfcheck_id ? "申訴：我有做自主檢（前站未自主檢）— 通過後這筆缺失自動撤銷" : Appeals.KIND[r.kind] || r.kind)}　${where ? where + "　" : ""}${esc(fmtDate(r.created_at))} ${esc(fmtTime(r.created_at))}</div>
      ${r.actual_end ? `<div style="font-size:13px;margin-top:4px">員工說的實際時間：<b>${esc(toLocal(r.actual_end).replace("T", " "))}</b></div>` : ""}
      <div style="margin-top:6px;background:rgba(127,127,127,.12);border-radius:8px;padding:8px 10px;font-size:14px">${esc(r.note)}</div>${diff(r)}${warn}
      ${pending ? `<div style="display:grid;gap:8px;margin-top:10px">
        ${editable(r) ? jobForm(r, editable(r)) : r.kind === "fix" || (r.kind === "edit" && r.new_end) ? `<label style="font-size:12px" class="muted">通過時採用的實際結束時間（可以改）<input type="datetime-local" class="ap-end" value="${toLocal(r.kind === "edit" ? r.new_end : r.actual_end)}" style="width:100%;margin-top:3px"></label>` : ""}
        ${r.kind === "void" || r.kind === "edit" || r.kind === "add" || r.selfcheck_id ? "" : `<label style="font-size:12px" class="muted">另外補點數（可空，例：25）<input type="number" class="ap-adj" step="1" placeholder="0" style="width:100%;margin-top:3px"></label>`}
        <label style="font-size:12px" class="muted">處理說明（駁回一定要寫原因）<input type="text" class="ap-note" style="width:100%;margin-top:3px"></label>
        <div style="display:flex;gap:10px"><button class="btn primary ap-ok" style="flex:1">通過</button><button class="btn ghost ap-no" style="flex:1">駁回</button></div></div>`
      : `<div style="margin-top:8px;font-size:13px">${r.manager_note ? "主管說明：" + esc(r.manager_note) : ""}${Number(r.adj_points) ? "　補點數：＋" + esc(r.adj_points) : ""}${r.decided_at ? '<span class="muted">　' + esc(fmtDate(r.decided_at)) + "</span>" : ""}</div>${changed(r)}`}
    </div>`;
  };
  box.innerHTML = `<div class="ms-chips" style="margin-bottom:10px"><button class="chip ${Appeals.tab === "pending" ? "on" : ""}" data-t="pending">待處理（${pend.length}）</button><button class="chip ${Appeals.tab === "done" ? "on" : ""}" data-t="done">已處理（${done.length}）</button></div>
    <p class="muted" style="font-size:12px;margin:0 0 10px">通過後，電腦每小時重算點數時會自動套用（最慢 1 小時後員工的點數就會更新）。「作廢」類則是通過當下就生效。</p>
    ${cur.length ? cur.map(card).join("") : '<p class="muted">目前沒有' + (Appeals.tab === "pending" ? "待處理的" : "已處理的") + "申訴。</p>"}`;
  box.querySelectorAll("[data-t]").forEach((b) => { b.onclick = () => { Appeals.tab = b.dataset.t; Appeals.render(); }; });
  box.querySelectorAll(".card[data-id]").forEach((c) => {
    const decide = async (status) => {
      const note = c.querySelector(".ap-note").value.trim();
      if (status === "已駁回" && !note) { c.querySelector(".ap-note").focus(); toast("駁回請寫原因", "err"); return; }
      const adjEl = c.querySelector(".ap-adj"), adj = adjEl ? adjEl.value : "";
      const endEl = c.querySelector(".ap-end"), kind = (all.find((x) => String(x.id) === c.dataset.id) || {});
      const sendsEnd = kind.kind === "fix" || (kind.kind === "edit" && kind.new_end);
      const endV = sendsEnd && endEl && endEl.value ? new Date(endEl.value).toISOString() : null;
      const p_adj = adj === "" ? null : Number(adj);
      // 有改到紀錄（或補登）→ 走 v132 的函式；沒改 → 照舊
      const r = all.find((x) => String(x.id) === c.dataset.id), j = status === "已通過" ? editable(r) : null;
      const val = (k) => c.querySelector(".ap-" + k).value.trim();
      const asked = j && (r.kind === "add" || r.new_wo != null || r.new_station != null || r.new_machine != null || r.new_start != null);
      const diff = j && c.querySelector(".ap-wo") && (asked || val("wo") !== (j.work_order_no || "") || val("station") !== (j.station || "") || val("machine") !== (j.machine || "")
        || val("start") !== toLocal(j.start_at) || val("end") !== toLocal(j.end_at) || val("qty") !== String(j.qty ?? "") || val("scrap") !== String(j.scrap_qty ?? ""));
      const cl = c.querySelector(".ap-cut-lunch"), cd = c.querySelector(".ap-cut-dinner");
      if (status === "已通過" && cl && (cl.checked !== !!r.cut_lunch || cd.checked !== !!r.cut_dinner)) {
        const sc = await sb.rpc("set_appeal_cut", { p_id: c.dataset.id, p_lunch: cl.checked, p_dinner: cd.checked });
        if (sc.error) { toast("失敗：" + sc.error.message, "err"); return; }
      }
      let res;
      if (diff) {
        // 時間沒動就原樣送回（保留秒數）
        const time = (k, cur) => (!val(k) ? null : val(k) === toLocal(cur) ? cur : new Date(val(k)).toISOString());
        const num = (k) => (val(k) === "" ? null : Number(val(k)));
        const { data: wq } = await sb.from("work_orders").select("qty").eq("work_order_no", val("wo")).maybeSingle();
        if (!wq && val("wo") !== (j.work_order_no || "")) { toast("沒有這張工單號碼", "err"); return; }
        if (!App.qtyGuard(val("wo"), num("qty"), num("scrap"), wq && wq.qty, (m) => toast(m, "err"))) return;
        res = await sb.rpc("decide_appeal_job", { p_id: c.dataset.id, p_note: note || null, p_adj, p_start: time("start", j.start_at), p_end: time("end", j.end_at), p_qty: num("qty"), p_scrap: num("scrap"), p_wo: val("wo"), p_station: val("station"), p_machine: val("machine") });
      } else {
        res = await sb.rpc("decide_appeal", { p_id: c.dataset.id, p_status: status, p_note: note || null, p_adj, p_end: status === "已通過" ? endV : null });
      }
      const e2 = res.error;
      if (e2) { toast("失敗：" + (e2.message || e2), "err"); return; }
      toast("已" + (status === "已通過" ? "通過" : "駁回"), "ok"); Appeals.render();
    };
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
    if (no) no.onclick = () => decide("已駁回");
  });
};
