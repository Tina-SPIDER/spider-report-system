// 後台「委外追蹤」的修改／取消送出／取消回廠（要先在資料庫執行 _live_v142_os_fix.sql）
Admin.osFixButtons = function (r) {
  if (!["主管", "組長"].includes(App.ME && App.ME.role)) return "";
  const d = `data-wo="${String(r.work_order_no).replace(/"/g, "&quot;")}" data-seq="${String(r.seq).replace(/"/g, "&quot;")}"`;
  return ` <button class="btn small ghost" data-osfix="edit" ${d}>修改</button>
    <button class="btn small ghost" data-osfix="${r.state === "back" ? "back" : "send"}" ${d}>${r.state === "back" ? "取消回廠" : "取消送出"}</button>`;
};

Admin.bindOsFix = function () {
  $$("#osTable button[data-osfix]").forEach((b) => {
    b.onclick = () => Admin.openOsFix(b.dataset.osfix, b.dataset.wo, b.dataset.seq);
  });
};

Admin.openOsFix = function (mode, wo, seq) {
  const r = (Admin._os || []).find((x) => x.work_order_no === wo && String(x.seq) === String(seq));
  if (!r) return;
  const esc = (s) => String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
  const field = (id, label, type, v) => `<div class="grow"><label style="margin:0">${label}</label>
    <input id="${id}" type="${type}" value="${esc(v)}"${type === "number" ? ' min="0" step="0.01" inputmode="decimal"' : ""}></div>`;
  const title = { edit: "修改委外紀錄", send: "取消送出", back: "取消回廠" }[mode];
  const body = mode === "edit"
    ? `<div class="row">${field("ofSentAt", "送出日期", "date", r.sent_at)}${field("ofSentQty", "送出數量", "number", r.sent_qty)}</div>
       <div class="row">${field("ofDue", "預計回廠日", "date", r.due_back)}${r.state === "back" ? field("ofBackAt", "回廠日期", "date", r.back_at) : ""}</div>
       <div class="row">${field("ofBackQty", r.state === "back" ? "回廠數量" : "已回數量（分批）", "number", r.back_qty)}${field("ofBackNg", "不良數量", "number", r.back_ng)}</div>`
    : `<p>${mode === "send"
        ? "會清掉這一站的送出紀錄（分批回來的數量也一起清掉），回到「待送出」。"
        : "會清掉這一站的回廠紀錄，回到「在廠商」。"}</p>`;

  const box = document.createElement("div");
  box.className = "modal";
  box.id = "osFixModal";
  box.innerHTML = `<div class="modal-card"><h3>${title}</h3>
    <p class="muted" style="font-size:14px;margin:0 0 10px">${esc(wo)} · ${esc((r.w || {}).product_name)}｜${esc(r.station)}</p>
    ${body}
    <label>原因（必填）</label><input id="ofReason" type="text">
    <div style="height:14px"></div>
    <div class="row"><button id="ofClose" class="btn ghost grow">不改了</button>
    <button id="ofOk" class="btn primary grow">${mode === "edit" ? "儲存" : "確定" + title}</button></div></div>`;
  const old = $("#osFixModal");
  if (old) old.remove();
  document.body.appendChild(box);
  $("#ofClose").onclick = () => box.remove();

  $("#ofOk").onclick = async () => {
    const reason = $("#ofReason").value.trim();
    if (!reason) return toast("請填原因", "err");
    const val = (id) => ($("#" + id) && $("#" + id).value) || null;
    const num = (id) => (val(id) == null ? null : Number(val(id)));
    $("#ofOk").disabled = true;
    const res = mode === "edit"
      ? await sb.rpc("os_fix", { p_wo: wo, p_seq: seq, p_sent_at: val("ofSentAt"), p_sent_qty: num("ofSentQty"), p_due: val("ofDue"),
          p_back_at: val("ofBackAt"), p_back_qty: num("ofBackQty"), p_back_ng: num("ofBackNg"), p_reason: reason })
      : await sb.rpc("os_undo", { p_wo: wo, p_seq: seq, p_what: mode, p_reason: reason });
    if (res.error) {
      $("#ofOk").disabled = false;
      return toast(/os_fix|os_undo|schema cache/i.test(res.error.message) ? "要先在資料庫執行 _live_v142_os_fix.sql" : rpcErr(res.error), "err");
    }
    box.remove();
    toast(t("saved"), "ok");
    Admin.loadOs();
  };
};
