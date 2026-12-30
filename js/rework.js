// ============================================================
//  品質異常＝重工回報（v145）：員工按品質異常後勾是哪一站的問題 → 主管在「申訴處理」確認 → 開紅單、照重工扣點
//  資料庫還沒跑 _live_v145_rework_report.sql 時：完全不出現。
// ============================================================
(function () {
  "use strict";
  const R = (window.Rework = {});
  const TX = {
    zh: { title: "是哪一站的問題？", sub: "可以選多站", unsure: "不確定／外來原因（來料、圖面）", send: "▶ 開始重工", later: "還在處理，先不開工", sent: "已開始重工，也送給主管了", sentOnly: "已送給主管確認", nostart: "已送給主管；請到報工頁按開始", pick: "請勾選是哪一站", fail: "送出失敗，請再按一次", close: "關閉" },
    vi: { title: "Lỗi ở công đoạn nào?", sub: "có thể chọn nhiều", unsure: "Không chắc / nguyên nhân bên ngoài (vật liệu, bản vẽ)", send: "▶ Bắt đầu làm lại", later: "Đang xử lý, chưa làm", sent: "Đã bắt đầu làm lại và gửi quản lý", sentOnly: "Đã gửi quản lý xác nhận", nostart: "Đã gửi quản lý; hãy vào trang báo công bấm bắt đầu", pick: "Hãy chọn công đoạn", fail: "Gửi thất bại, hãy bấm lại", close: "Đóng" },
  };
  Object.assign(TX.zh, { still: "重工單已經開始。\n\n注意：你還在「合併報工」裡一起計時。如果要專心做重工，請到那一批按「我先離開」。", qty: "要重做幾顆？", qtyNeed: "請填要重做幾顆（1～{m}）", made: "已產生重工單 {no}", madeStart: "已開始做重工單 {no}", madeNo: "已產生重工單 {no}，請選站別、機台後按開始", go: "產生重工單並開始", cancel: "取消", tag: "🔁 重工單，原單 {o}", void: "這張重工單已作廢，請不要再做" });
  Object.assign(TX.vi, { still: "Lệnh làm lại đã bắt đầu.\n\nLưu ý: bạn vẫn đang được tính giờ trong báo công gộp. Nếu chỉ làm lệnh làm lại, hãy bấm «Tôi rời trước» ở báo công gộp đó.", qty: "Cần làm lại bao nhiêu cái?", qtyNeed: "Hãy nhập số lượng làm lại (1～{m})", made: "Đã tạo lệnh làm lại {no}", madeStart: "Đã bắt đầu lệnh làm lại {no}", madeNo: "Đã tạo lệnh làm lại {no}, hãy chọn công đoạn và máy rồi bấm bắt đầu", go: "Tạo lệnh làm lại và bắt đầu", cancel: "Hủy", tag: "🔁 Lệnh làm lại, lệnh gốc {o}", void: "Lệnh làm lại này đã bị hủy, đừng làm nữa" });
  const fill = (k, v) => Object.entries(v).reduce((s, [a, b]) => s.replace("{" + a + "}", b), tx(k));
  // 顆數欄：1～原單數量的整數才算有填
  const qtyBox = (max) => `<div style="font-weight:700;margin-top:14px">${tx("qty")}</div><input data-qty type="number" inputmode="numeric" min="1"${max ? ` max="${max}"` : ""} step="1" style="width:100%;box-sizing:border-box;font-size:22px;padding:10px;margin-top:6px">`;
  const readQty = (el, max) => { const n = Number(el.value); return el.value.trim() !== "" && Number.isInteger(n) && n >= 1 && (!max || n <= max) ? n : null; };
  const tx = (k) => (TX[window.App && App.ME && App.ME.lang === "vi" ? "vi" : "zh"])[k];
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const box = "background:#182030;color:#e8edf5;border:1px solid #2a3649;border-radius:16px;padding:18px;max-width:480px;width:100%;max-height:92vh;overflow:auto";
  const opt = "display:flex;gap:10px;align-items:flex-start;border:1px solid #2a3649;border-radius:8px;padding:10px;margin-top:6px;cursor:pointer";
  const chk = "width:20px!important;height:20px;flex:none;margin:2px 0 0";

  // 員工端：異常開始（品質異常）之後跳出
  R.ask = async function (abn) {
    if (!abn || abn.category !== "品質異常" || !abn.work_order_no) return;
    const { data: list, error } = await sb.rpc("rework_stations", { p_wo: abn.work_order_no });
    if (error) return;                                   // 資料庫還沒升級
    // 查得到工單、資料庫也有 R 單功能（v148）才問顆數
    const wo = ((await sb.from("work_orders").select("*").eq("work_order_no", abn.work_order_no).maybeSingle()) || {}).data;
    const canR = !!wo && "rework_of" in wo, max = canR ? Number(wo.qty) || 0 : 0;
    const m = document.createElement("div");
    m.id = "rwModal";
    m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:90;display:flex;align-items:center;justify-content:center;padding:14px";
    m.innerHTML = `<div style="${box}"><h3 style="margin:0">${tx("title")}</h3><div class="muted">${esc(abn.work_order_no)}　${tx("sub")}</div>
      ${(list || []).map((s) => `<label style="${opt}"><input type="checkbox" data-st="${esc(s.station)}" style="${chk}"><span><b>${esc(s.station)}</b><div class="muted" style="font-size:13px">${esc(s.people.map((p) => p.name).join("、"))}　${esc(s.day)}</div></span></label>`).join("")}
      <label style="${opt}"><input type="checkbox" data-unsure style="${chk}"><span>${tx("unsure")}</span></label>
      ${canR ? qtyBox(max) : ""}
      <div data-photo></div>
      <div data-err style="color:#ff7a87;margin-top:8px"></div>
      <button type="button" class="btn go" data-send="go" style="width:100%;margin-top:10px;font-size:19px;padding:14px">${tx("send")}</button>
      <button type="button" class="btn ghost" data-send="later" style="width:100%;margin-top:8px">${tx("later")}</button></div>`;
    document.body.appendChild(m);
    const q = (s) => m.querySelector(s);
    const shot = window.Photo ? Photo.picker(q("[data-photo]"), 3) : null;
    m.querySelectorAll("[data-send]").forEach((btn) => (btn.onclick = async () => {
      const busy = (on) => m.querySelectorAll("[data-send]").forEach((b) => (b.disabled = on));
      const sts = [...m.querySelectorAll("[data-st]:checked")].map((c) => c.dataset.st), unsure = q("[data-unsure]").checked;
      if (!sts.length && !unsure) { q("[data-err]").textContent = tx("pick"); return; }
      const args = { p_abn: abn.id, p_stations: sts, p_unsure: unsure };
      if (canR) { args.p_qty = readQty(q("[data-qty]"), max); if (!args.p_qty) { q("[data-err]").textContent = fill("qtyNeed", { m: max || "" }); return; } }
      busy(true);
      const r = await sb.rpc("rework_report", args);
      if (r.error) {                                     // 送不出去也不能把人卡住：多給一顆關閉
        busy(false); q("[data-err]").textContent = tx("fail");
        if (!q("[data-close]")) { const b = document.createElement("button"); b.type = "button"; b.className = "btn ghost"; b.dataset.close = "1"; b.style.cssText = "width:100%;margin-top:8px"; b.textContent = tx("close"); b.onclick = () => m.remove(); btn.parentNode.appendChild(b); }
        return;
      }
      if (shot && r.data) shot.send({ report_id: r.data.id, work_order_no: abn.work_order_no });
      m.remove();
      const no = r.data && r.data.rework_wo;
      if (btn.dataset.send === "later") return toast(no ? fill("made", { no }) : tx("sentOnly"), "ok");
      await (no ? R.startOrder(abn, no) : R.start(abn));
    }));
  };

  // 異常修整也要回報（v152）：勾是哪一站、寫狀況 → 主管確認後開紅單。回傳 true＝可以開工，false＝取消
  Object.assign(TX.zh, { rTitle: "重工：是哪一站的問題？", tTitle: "異常修整：是哪一站的問題？", tNote: "什麼狀況？（必填）", tNoteNeed: "請寫一下什麼狀況", tSend: "送出並開始", tSent: "已送給主管" });
  Object.assign(TX.vi, { rTitle: "Làm lại: lỗi ở công đoạn nào?", tTitle: "Sửa lỗi: lỗi ở công đoạn nào?", tNote: "Tình trạng thế nào? (bắt buộc)", tNoteNeed: "Hãy ghi tình trạng", tSend: "Gửi và bắt đầu", tSent: "Đã gửi quản lý" });
  R.touchup = async function (wo, station, kind = "touchup") {
    const { data: list, error } = await sb.rpc("rework_stations", { p_wo: wo });
    if (error) return true;                              // 資料庫還沒升級：照舊開工
    return new Promise((res) => {
      const m = document.createElement("div");
      m.id = "rwModal";
      m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:90;display:flex;align-items:center;justify-content:center;padding:14px";
      m.innerHTML = `<div style="${box}"><h3 style="margin:0">${kind === "rework" ? "🔁 " + tx("rTitle") : "🔧 " + tx("tTitle")}</h3><div class="muted">${esc(wo)}　${tx("sub")}</div>
        ${(list || []).map((s) => `<label style="${opt}"><input type="checkbox" data-st="${esc(s.station)}" style="${chk}"><span><b>${esc(s.station)}</b><div class="muted" style="font-size:13px">${esc(s.people.map((p) => p.name).join("、"))}　${esc(s.day)}</div></span></label>`).join("")}
        <label style="${opt}"><input type="checkbox" data-unsure style="${chk}"><span>${tx("unsure")}</span></label>
        <div style="font-weight:700;margin-top:14px">${tx("tNote")}</div><textarea data-note rows="3" style="width:100%;box-sizing:border-box;font-size:18px;padding:10px;margin-top:6px"></textarea>
        <div data-photo></div>
        <div data-err style="color:#ff7a87;margin-top:8px"></div>
        <button type="button" class="btn go" data-go style="width:100%;margin-top:10px;font-size:19px;padding:14px">▶ ${tx("tSend")}</button>
        <button type="button" class="btn ghost" data-x style="width:100%;margin-top:8px">${tx("cancel")}</button></div>`;
      document.body.appendChild(m);
      const q = (s) => m.querySelector(s), go = q("[data-go]"), err = q("[data-err]");
      const done = (ok) => { m.remove(); res(ok); };
      const shot = window.Photo ? Photo.picker(q("[data-photo]"), 3) : null;
      q("[data-x]").onclick = () => done(false);
      go.onclick = async () => {
        const sts = [...m.querySelectorAll("[data-st]:checked")].map((c) => c.dataset.st), unsure = q("[data-unsure]").checked, note = q("[data-note]").value.trim();
        if (!sts.length && !unsure) { err.textContent = tx("pick"); return; }
        if (!note) { err.textContent = tx("tNoteNeed"); return; }
        go.disabled = true;
        const r = await sb.rpc("touchup_report", { p_wo: wo, p_stations: sts, p_unsure: unsure, p_note: station + "：" + note, p_kind: kind });
        if (r.error && r.error.code !== "PGRST202") { go.disabled = false; err.textContent = tx("fail"); return; }
        if (!r.error) toast(tx("tSent"), "ok");
        if (!r.error && shot && r.data) shot.send({ report_id: r.data.id, work_order_no: wo });
        done(true);
      };
    });
  };

  // 有 R 單：結束異常計時 → 照自己上次做原單的工站、機台開 R 單 → 原單那筆暫停（免得兩筆同時計時）
  R.startOrder = async function (abn, no) {
    if ((await sb.rpc("abn_end", { p_id: abn.id })).error) return toast(fill("madeNo", { no }), "err");
    const { data } = await sb.from("jobs").select("station,machine").eq("employee_id", App.ME.id).eq("work_order_no", abn.work_order_no).neq("status", "void").order("start_at", { ascending: false }).limit(1);
    const last = data && data[0];
    const ok = !!last && !(await sb.rpc("start_job", { p_work_order_no: no, p_station: last.station, p_machine: last.machine || null })).error;
    if (ok) for (const id of abn.paused_jobs || []) {
      const p = await sb.rpc("pause_job", { p_job_id: id });
      if (!p.error) await sb.rpc("log_pause_reason", { p_job_id: id, p_reason: "重工" }).then(() => {}, () => {});
    }
    // 合併報工：自己一個人的那批一起停；和同事一起做的不能停（會停到別人的時間），改成提醒本人
    let still = false;
    if (ok) for (const b of abn.paused_batches || []) if ((await sb.rpc("batch_pause", { p_batch: b, p_reason: "重工" })).error) still = true;
    if (ok && (abn.away_batches || []).length) still = true;
    toast(fill(ok ? "madeStart" : "madeNo", { no }), "ok");
    if (still) alert(tx("still"));
    if (window.Floor) { Floor.abn = null; if (Floor.repaint) Floor.repaint(); if (Floor.refreshLists) await Floor.refreshLists(); }
    if (!ok) { App.go("report"); const i = $("#inWoNo"); if (i) { i.value = no; await Report.queryWo(); } }
  };

  // 做滿的站選「重工製作」：問顆數 → 產生 R 單 → 換到 R 單直接開工
  R.open = function (station, machine) {
    const cur = Report.current, max = Number(cur.qty) || 0, seq = Report.pickedSeq();
    const m = document.createElement("div");
    m.id = "rwModal";
    m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:90;display:flex;align-items:center;justify-content:center;padding:14px";
    m.innerHTML = `<div style="${box}"><h3 style="margin:0">🔁 ${esc(cur.work_order_no)}　${esc(station)}</h3>${qtyBox(max)}
      <div style="font-weight:700;margin-top:14px">${tx("tNote")}</div><textarea data-note rows="3" style="width:100%;box-sizing:border-box;font-size:18px;padding:10px;margin-top:6px"></textarea>
      <div data-photo></div>
      <div data-err style="color:#ff7a87;margin-top:8px"></div>
      <button type="button" class="btn go" data-go style="width:100%;margin-top:10px;font-size:19px;padding:14px">▶ ${tx("go")}</button>
      <button type="button" class="btn ghost" data-x style="width:100%;margin-top:8px">${tx("cancel")}</button></div>`;
    document.body.appendChild(m);
    const go = m.querySelector("[data-go]"), err = m.querySelector("[data-err]");
    const shot = window.Photo ? Photo.picker(m.querySelector("[data-photo]"), 3) : null;
    m.querySelector("[data-x]").onclick = () => m.remove();
    go.onclick = async () => {
      const n = readQty(m.querySelector("[data-qty]"), max);
      if (!n) { err.textContent = fill("qtyNeed", { m: max || "" }); return; }
      const note = m.querySelector("[data-note]").value.trim();
      if (!note) { err.textContent = tx("tNoteNeed"); return; }
      go.disabled = true;
      const args = { p_wo: cur.work_order_no, p_station: station, p_qty: n };
      let r = await sb.rpc("rework_open", Object.assign({ p_note: station + "：" + note }, args));
      if (r.error && r.error.code === "PGRST202") r = await sb.rpc("rework_open", args);   // 資料庫還沒跑 v152
      if (r.error) { go.disabled = false; err.textContent = friendlyErr(r.error); return; }
      const no = r.data.rework_wo;
      if (shot) shot.send({ report_id: r.data.id, work_order_no: cur.work_order_no });
      m.remove();
      $("#inWoNo").value = no;
      await Report.queryWo();
      if (!Report.current || Report.current.work_order_no !== no) return toast(fill("madeNo", { no }), "err");
      const sel = $("#selStation"), o = [...sel.options].find((x) => x.value === station && (!seq || x.dataset.seq === seq));
      if (o) sel.selectedIndex = o.index;
      await Report.startNow(station, machine, null);
      toast(fill("made", { no }), "ok");
    };
  };

  // 查到 R 單：品名下面標原單；作廢的直接說
  R.tag = (w) => (w && w.rework_of ? fill("tag", { o: w.rework_from || w.rework_of }) + (w.rework_state === "void" ? "　⛔ " + tx("void") : "") : "");

  // 一鍵開始重工：結束異常計時（剛才暫停的報工會自動繼續）；沒有暫停中的就照自己上次做這張單的工站、機台開一筆
  R.start = async function (abn) {
    const e1 = (await sb.rpc("abn_end", { p_id: abn.id })).error;
    if (e1) return toast(tx("nostart"), "err");
    let ok = ((abn.paused_jobs || []).length + (abn.paused_batches || []).length) > 0;
    if (!ok) {
      const { data } = await sb.from("jobs").select("station,machine").eq("employee_id", App.ME.id).eq("work_order_no", abn.work_order_no).neq("status", "void").order("start_at", { ascending: false }).limit(1);
      const last = data && data[0];
      if (last) ok = !(await sb.rpc("start_job", { p_work_order_no: abn.work_order_no, p_station: last.station, p_machine: last.machine || null })).error;
    }
    toast(tx(ok ? "sent" : "nostart"), ok ? "ok" : "err");
    if (window.Floor) { Floor.abn = null; if (Floor.repaint) Floor.repaint(); if (Floor.refreshLists) await Floor.refreshLists(); }
  };

  // 主管端：「申訴處理」最上面的重工回報
  R.manager = async function () {
    const host = document.getElementById("appealsBox");
    if (!host || !window.App || !App.can("appeal", "v")) return;
    const { data, error } = await sb.from("rework_reports").select("*, emp:employees!rework_reports_reporter_id_fkey(name,team)").is("decided_at", null).order("created_at");
    const old = document.getElementById("rwBox");
    const typed = {};                       // 處理完一張會重畫，其他張已經打的原因要留著
    if (old) { old.querySelectorAll("[data-why]").forEach((i) => { if (i.value) typed[i.closest("[data-rw]").dataset.rw] = i.value; }); old.remove(); }
    await R.doneList(host);
    if (error || !data || !data.length) return;
    const wrap = document.createElement("div");
    wrap.id = "rwBox";
    const when = (d) => { const x = new Date(d); return `${x.getMonth() + 1}/${x.getDate()} ${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`; };
    // 紅單開給誰由主管決定：列出整張工單做過的每一站（B 站發現、可能是 A 站的錯）
    const all = {}, edit = App.can("appeal");   // 只能看的人：不顯示「可以改」和按鈕說明
    await Promise.all([...new Set(data.map((r) => r.work_order_no))].map(async (wo) => { all[wo] = (await sb.rpc("rework_stations", { p_wo: wo })).data || []; }));
    wrap.innerHTML = `<h3 style="margin:0 0 8px">🔁 重工／異常修整回報（${data.length}）</h3>` + data.map((r) => {
      const tu = r.kind === "touchup";
      // 員工自己勾過站別的（異常修整、品質異常）先幫主管打勾；「做滿按重工製作」沒選過，讓主管自己勾
      const picked = new Set(!r.unsure && (tu || r.abn_id != null) ? (r.stations || []).map((s) => s.station) : []);
      const list = (all[r.work_order_no] || []).length ? all[r.work_order_no] : r.stations || [];
      return `<div class="card" style="margin-bottom:10px" data-rw="${r.id}">
        <b>${tu ? "🔧 異常修整　" : ""}${esc(r.work_order_no)}</b>　<span class="muted">回報人：${esc(r.emp ? r.emp.name : "?")}・${when(r.created_at)}</span>
        <div style="margin-top:8px;background:rgba(127,127,127,.12);border-radius:8px;padding:8px 10px">${esc(r.note || "（沒有說明）")}</div>
        <div data-photos></div>
        ${r.rework_wo ? `<div style="margin-top:8px">重工單 <b>${esc(r.rework_wo)}</b>（重做 ${esc(r.rework_qty)} 顆）已產生，現場可以先做</div>` : ""}
        <div style="font-weight:700;margin-top:10px">哪一站的錯？紅單開給誰<span class="muted" style="font-weight:400">　${r.unsure ? "回報人勾「不確定／外來原因」" : picked.size ? (edit ? "已勾回報人指的站，可以改" : "打勾的是回報人指的站（只能看）") : edit ? "請勾選" : "等主管決定（只能看）"}</span></div>
        ${list.flatMap((s) => s.people.map((p) => `<label style="${opt}"><input type="checkbox" data-emp="${esc(p.id)}" data-st="${esc(s.station)}"${picked.has(s.station) ? " checked" : ""} style="${chk}"><span><b>${esc(p.name)}</b>　${esc(s.station)}<div class="muted" style="font-size:12px">${esc(s.day)}</div></span></label>`)).join("") || '<div class="muted">這張工單沒有其他報工紀錄</div>'}
        ${edit ? `<label style="display:block;margin-top:10px"><b>其他原因：</b><input type="text" data-why maxlength="200" placeholder="不是人的問題就寫這裡，例如：原料問題（可不填）" value="${esc(typed[r.id] || "")}" style="width:100%;margin-top:4px"></label>
        <div class="muted" style="font-size:12px;margin-top:8px">確認＝開紅單給打勾的人${tu ? "，不算重工" : ""}${App.POINTS && !tu ? "，這張工單照重工規則扣點（做壞那輪 0 分、重工那輪整張單 ×0.7）" : ""}。${r.rework_wo ? "<br>不算重工＝" + esc(r.rework_wo) + " 作廢，不能再開工；已經做的報工會保留" + (App.POINTS ? "、不扣點" : "") + "。" : ""}</div>` : ""}
        <div style="display:flex;gap:10px;margin-top:8px"><button class="btn primary" data-ok="1" style="flex:1">${tu ? "確認開紅單" : "確認重工"}</button><button class="btn ghost" data-ok="0" style="flex:1">${tu ? "不開紅單（只留紀錄）" : r.rework_wo ? "不算重工（重工單作廢）" : "不算重工（只留紀錄）"}</button></div></div>`;
    }).join("");
    host.querySelectorAll("#rwBox").forEach((x) => x.remove());   // 同時刷新兩次時不要留下重複的
    host.prepend(wrap);
    if (window.Photo) data.forEach((r) => Photo.thumbs(r.id, wrap.querySelector(`[data-rw="${r.id}"] [data-photos]`)));
    wrap.querySelectorAll("[data-ok]").forEach((b) => (b.onclick = async () => {
      const card = b.closest("[data-rw]"), ok = b.dataset.ok === "1";
      const targets = [...card.querySelectorAll("[data-emp]:checked")].map((c) => ({ emp: c.dataset.emp, station: c.dataset.st }));
      if (!ok && /重工單作廢/.test(b.textContent) && !confirm("確定不算重工？這張重工單會作廢，不能再開工。")) return;
      const tu = /確認開紅單|不開紅單/.test(b.textContent), why = card.querySelector("[data-why]").value.trim();
      if (ok && !targets.length && !confirm(why ? `不開紅單，原因記為「${why}」。要繼續嗎？` : "沒有勾任何人，不會開紅單。要繼續嗎？")) return;
      if (ok && targets.length && !confirm(tu ? `開 ${targets.length} 張紅單？` : `確認算重工？開 ${targets.length} 張紅單${App.POINTS ? "，並照重工規則扣點" : ""}。`)) return;
      b.disabled = true;
      const res = await sb.rpc("rework_decide", { p_id: Number(card.dataset.rw), p_ok: ok, p_targets: targets, p_reply: why || null });
      if (res.error) { b.disabled = false; return toast("失敗：" + res.error.message, "err"); }
      toast(tu ? (ok ? "已開紅單" : "已記錄，不開紅單") : ok ? "已確認重工" : App.POINTS ? "已記錄，不扣點" : "已記錄，不算重工", "ok"); R.manager();
    }));
  };

  // 「已處理」分頁最下面：最近 30 筆處理過的重工／異常修整，看得到開給誰、原因
  R.doneList = async function (host) {
    const old = document.getElementById("rwDone"); if (old) old.remove();
    if (Appeals.tab === "pending") return;
    const { data } = await sb.from("rework_reports").select("*, emp:employees!rework_reports_reporter_id_fkey(name,team)").not("decided_at", "is", null).order("decided_at", { ascending: false }).limit(30);
    if (!data || !data.length) return;
    const ids = [...new Set(data.flatMap((r) => (r.targets || []).map((x) => x.emp)))], nm = {};
    if (ids.length) ((await sb.from("employees").select("id,name").in("id", ids)).data || []).forEach((e) => (nm[e.id] = e.name));
    const day = (d) => { const x = new Date(d); return `${x.getMonth() + 1}/${x.getDate()}`; };
    const w = document.createElement("div"); w.id = "rwDone";
    w.innerHTML = `<h3 style="margin:16px 0 8px">🔁 已處理的重工／異常修整</h3>` + data.map((r) => {
      const tu = r.kind === "touchup", who = (r.targets || []).map((x) => `${nm[x.emp] || "?"}（${x.station}）`).join("、");
      return `<div class="card" style="margin-bottom:8px"><b>${esc(r.work_order_no)}</b>　${tu ? "異常修整" : r.approved ? "算重工" : "不算重工"}<span class="muted">　回報人：${esc(r.emp ? r.emp.name : "?")}・${day(r.created_at)}　處理：${day(r.decided_at)}</span>
        <div style="margin-top:4px">${esc(r.note || "")}</div>
        <div style="margin-top:4px">紅單：${who ? esc(who) : "沒有開"}${r.reply ? `　<b>其他原因：${esc(r.reply)}</b>` : ""}</div></div>`;
    }).join("");
    host.querySelectorAll("#rwDone").forEach((x) => x.remove());
    host.append(w);
  };

  if (window.Appeals && Appeals.render) {
    const render = Appeals.render;
    Appeals.render = async function () { const r = await render.apply(this, arguments); await R.manager(); return r; };
  }
})();
