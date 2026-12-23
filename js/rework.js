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
    const m = document.createElement("div");
    m.id = "rwModal";
    m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:90;display:flex;align-items:center;justify-content:center;padding:14px";
    m.innerHTML = `<div style="${box}"><h3 style="margin:0">${tx("title")}</h3><div class="muted">${esc(abn.work_order_no)}　${tx("sub")}</div>
      ${(list || []).map((s) => `<label style="${opt}"><input type="checkbox" data-st="${esc(s.station)}" style="${chk}"><span><b>${esc(s.station)}</b><div class="muted" style="font-size:13px">${esc(s.people.map((p) => p.name).join("、"))}　${esc(s.day)}</div></span></label>`).join("")}
      <label style="${opt}"><input type="checkbox" data-unsure style="${chk}"><span>${tx("unsure")}</span></label>
      <div data-err style="color:#ff7a87;margin-top:8px"></div>
      <button type="button" class="btn go" data-send="go" style="width:100%;margin-top:10px;font-size:19px;padding:14px">${tx("send")}</button>
      <button type="button" class="btn ghost" data-send="later" style="width:100%;margin-top:8px">${tx("later")}</button></div>`;
    document.body.appendChild(m);
    const q = (s) => m.querySelector(s);
    m.querySelectorAll("[data-send]").forEach((btn) => (btn.onclick = async () => {
      const busy = (on) => m.querySelectorAll("[data-send]").forEach((b) => (b.disabled = on));
      const sts = [...m.querySelectorAll("[data-st]:checked")].map((c) => c.dataset.st), unsure = q("[data-unsure]").checked;
      if (!sts.length && !unsure) { q("[data-err]").textContent = tx("pick"); return; }
      busy(true);
      const r = await sb.rpc("rework_report", { p_abn: abn.id, p_stations: sts, p_unsure: unsure });
      if (r.error) {                                     // 送不出去也不能把人卡住：多給一顆關閉
        busy(false); q("[data-err]").textContent = tx("fail");
        if (!q("[data-close]")) { const b = document.createElement("button"); b.type = "button"; b.className = "btn ghost"; b.dataset.close = "1"; b.style.cssText = "width:100%;margin-top:8px"; b.textContent = tx("close"); b.onclick = () => m.remove(); btn.parentNode.appendChild(b); }
        return;
      }
      m.remove();
      if (btn.dataset.send === "later") return toast(tx("sentOnly"), "ok");
      await R.start(abn);
    }));
  };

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
    if (!host || !window.App || !App.ME || App.ME.role !== "主管") return;
    const { data, error } = await sb.from("rework_reports").select("*, emp:employees!rework_reports_reporter_id_fkey(name,team)").is("decided_at", null).order("created_at");
    const old = document.getElementById("rwBox");
    if (old) old.remove();
    if (error || !data || !data.length) return;
    const wrap = document.createElement("div");
    wrap.id = "rwBox";
    const when = (d) => { const x = new Date(d); return `${x.getMonth() + 1}/${x.getDate()} ${String(x.getHours()).padStart(2, "0")}:${String(x.getMinutes()).padStart(2, "0")}`; };
    // 勾「不確定」時沒指定站：讓主管從整張工單做過的人裡挑
    const all = {};
    await Promise.all(data.filter((r) => r.unsure).map(async (r) => { all[r.id] = (await sb.rpc("rework_stations", { p_wo: r.work_order_no })).data || []; }));
    wrap.innerHTML = `<h3 style="margin:0 0 8px">🔁 重工回報（${data.length}）</h3>` + data.map((r) => {
      const list = r.unsure ? all[r.id] : r.stations;
      return `<div class="card" style="margin-bottom:10px" data-rw="${r.id}">
        <b>${esc(r.work_order_no)}</b>　<span class="muted">回報人：${esc(r.emp ? r.emp.name : "?")}・${when(r.created_at)}</span>
        <div style="margin-top:8px;background:rgba(127,127,127,.12);border-radius:8px;padding:8px 10px">${esc(r.note || "（沒有說明）")}</div>
        <div style="font-weight:700;margin-top:10px">要開紅單給誰？<span class="muted" style="font-weight:400">${r.unsure ? "　回報人勾「不確定／外來原因」，預設不開給任何人" : "　可以取消勾選"}</span></div>
        ${list.flatMap((s) => s.people.map((p) => `<label style="${opt}"><input type="checkbox" data-emp="${esc(p.id)}" data-st="${esc(s.station)}"${r.unsure ? "" : " checked"} style="${chk}"><span><b>${esc(p.name)}</b>　${esc(s.station)}<div class="muted" style="font-size:12px">${esc(s.day)}</div></span></label>`)).join("") || '<div class="muted">這張工單沒有其他報工紀錄</div>'}
        <div class="muted" style="font-size:12px;margin-top:8px">確認＝開紅單給打勾的人，這張工單照重工規則扣點（做壞那輪 0 分、重工那輪整張單 ×0.7）。</div>
        <div style="display:flex;gap:10px;margin-top:8px"><button class="btn primary" data-ok="1" style="flex:1">確認重工</button><button class="btn ghost" data-ok="0" style="flex:1">不算重工（只留紀錄）</button></div></div>`;
    }).join("");
    host.prepend(wrap);
    wrap.querySelectorAll("[data-ok]").forEach((b) => (b.onclick = async () => {
      const card = b.closest("[data-rw]"), ok = b.dataset.ok === "1";
      const targets = [...card.querySelectorAll("[data-emp]:checked")].map((c) => ({ emp: c.dataset.emp, station: c.dataset.st }));
      if (ok && !confirm(`確認算重工？開 ${targets.length} 張紅單，並照重工規則扣點。`)) return;
      b.disabled = true;
      const res = await sb.rpc("rework_decide", { p_id: Number(card.dataset.rw), p_ok: ok, p_targets: targets });
      if (res.error) { b.disabled = false; return toast("失敗：" + res.error.message, "err"); }
      toast(ok ? "已確認重工" : "已記錄，不扣點", "ok"); R.manager();
    }));
  };

  if (window.Appeals && Appeals.render) {
    const render = Appeals.render;
    Appeals.render = async function () { const r = await render.apply(this, arguments); await R.manager(); return r; };
  }
})();
