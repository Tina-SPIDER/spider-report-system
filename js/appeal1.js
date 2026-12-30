// ============================================================
//  v138 員工單一申訴入口：① 哪一天 → ② 哪一筆（或紅單、或沒有紀錄）→ ③ 要怎麼處理
//  取代「我要申訴」（紅單）與「新增申訴／補正」（扣點缺失）兩個視窗。
//  修改數量、作廢、補登沿用「申請更正」的表單（MyStats.openCorrect）。
//  資料庫還沒跑 _live_v138_appeal_merge.sql 時：維持原本兩個視窗。
// ============================================================
(function () {
  "use strict";
  const A1 = (window.Appeal1 = {});
  let has = null;
  A1.ready = async () => {
    if (has !== true) has = !(await sb.from("appeals").select("red_ticket_id").limit(1)).error;
    return has;
  };

  const TX = {
    zh: {
      title: "異常／紅單申訴", s1: "① 哪一天？", s2: "② 哪一筆？", s3: "③ 要怎麼處理？", other_day: "其他日期", red_tag: "紅單", bad_tag: "缺失",
      red: "紅單：{d}", red_open: "還可以申請撤銷（{d} 前）", red_over: "已超過撤銷期限，仍可更正紀錄", red_pend: "這張紅單已經在申訴中",
      none: "那天沒有紀錄，我要補登", pick: "請選擇", which: "要改哪一筆",
      end: "忘記按結束／暫停，改成實際時間", deny: "我有按暫停／結束，不是違規", sc: "我有做自主檢，不應該算我", edit: "數量、時間或備註填錯", void: "報錯工單，作廢這筆",
      add: "那天有做事，忘記報工（補登）", leave: "當天請假／提早下班", new: "新人，還在學習", team: "同單連坐不合理", other: "其他（紀錄沒有錯，請主管看說明）",
      time: "實際結束時間", note: "說明（必填）", cancel: "取消", send: "送出給主管", next: "下一步：填內容", sent: "已送出給主管",
      e_reason: "請選要怎麼處理", e_job: "請選要改哪一筆", e_time: "請填實際結束時間", e_note: "請寫說明", e_fail: "送出失敗，請稍後再試", e_late: "紅單已超過申訴期限", e_closed: "這張紅單已經在申訴中",
      only_red: "撤銷紅單", run: "進行中", batch: "合併報工", batch_all: "這是合併報工，同一批 {n} 張會一起改時間，送一次就好：", batch_open: "這批合併報工還沒結束。請先到「合併報工」按結束、填好數量，再回來申訴改時間。", done_fix: "紀錄已更正", done_nofix: "紀錄不變", red_void: "紅單已撤銷", red_keep: "紅單保留",
    },
    vi: {
      title: "Khiếu nại bất thường / phiếu đỏ", s1: "① Ngày nào?", s2: "② Mục nào?", s3: "③ Xử lý thế nào?", other_day: "Ngày khác", red_tag: "Phiếu đỏ", bad_tag: "Thiếu sót",
      red: "Phiếu đỏ: {d}", red_open: "Còn được xin hủy (trước {d})", red_over: "Đã quá hạn xin hủy, vẫn được sửa ghi nhận", red_pend: "Phiếu đỏ này đang được khiếu nại",
      none: "Ngày đó không có ghi nhận, tôi muốn bổ sung", pick: "Chọn", which: "Sửa mục nào",
      end: "Quên bấm kết thúc / tạm dừng, sửa thành giờ thực tế", deny: "Tôi có bấm tạm dừng / kết thúc, không vi phạm", sc: "Tôi đã tự kiểm, không nên tính cho tôi", edit: "Điền sai số lượng, giờ hoặc ghi chú", void: "Báo nhầm lệnh, hủy mục này",
      add: "Hôm đó có làm, quên báo công (bổ sung)", leave: "Hôm đó nghỉ phép / về sớm", new: "Người mới, đang học", team: "Liên đới cùng lệnh không hợp lý", other: "Khác (ghi nhận không sai, xin quản lý xem giải thích)",
      time: "Giờ kết thúc thực tế", note: "Giải thích (bắt buộc)", cancel: "Hủy", send: "Gửi quản lý", next: "Tiếp: điền nội dung", sent: "Đã gửi quản lý",
      e_reason: "Hãy chọn cách xử lý", e_job: "Hãy chọn mục cần sửa", e_time: "Hãy nhập giờ kết thúc thực tế", e_note: "Hãy ghi giải thích", e_fail: "Gửi thất bại, thử lại sau", e_late: "Phiếu đỏ đã quá hạn khiếu nại", e_closed: "Phiếu đỏ này đang được khiếu nại",
      only_red: "Xin hủy phiếu đỏ", run: "đang làm", batch: "Báo công gộp", batch_all: "Đây là báo công gộp, {n} lệnh cùng lô sẽ được sửa giờ cùng lúc, chỉ cần gửi một lần:", batch_open: "Lô báo công gộp này chưa kết thúc. Hãy vào “Báo công gộp” bấm kết thúc, điền số lượng, rồi quay lại khiếu nại sửa giờ.", done_fix: "đã sửa ghi nhận", done_nofix: "ghi nhận giữ nguyên", red_void: "đã hủy phiếu đỏ", red_keep: "phiếu đỏ giữ lại",
    },
  };
  const tx = (k, p) => {
    let s = (TX[App.ME && App.ME.lang === "vi" ? "vi" : "zh"] || TX.zh)[k] || k;
    Object.entries(p || {}).forEach(([a, b]) => (s = s.replace("{" + a + "}", b)));
    return s;
  };
  // 主管審完後，員工看到的結果（沒有 v138 資料時回空字串）
  A1.result = (r) => (r.status !== "已通過" || r.fix_applied == null ? "" :
    [["team", "other"].includes(r.kind) ? "" : tx(r.fix_applied ? "done_fix" : "done_nofix"), r.red_result ? tx(r.red_result === "撤銷" ? "red_void" : "red_keep") : ""].filter(Boolean).join("・"));

  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const p2 = (n) => String(n).padStart(2, "0");
  const ymd = (d) => { const x = new Date(d); return `${x.getFullYear()}-${p2(x.getMonth() + 1)}-${p2(x.getDate())}`; };
  const clock = (d) => `${p2(new Date(d).getHours())}:${p2(new Date(d).getMinutes())}`;
  const md = (day) => `${Number(day.slice(5, 7))}/${Number(day.slice(8, 10))}`;
  const inp = "width:100%;box-sizing:border-box;padding:9px;border-radius:8px;background:#0f1722;color:#e8edf5;border:1px solid #2a3649;font-size:15px";
  const redDay = (r) => (String(r.ref || "").startsWith("day:") ? String(r.ref).split(":")[2] : ymd(r.inspected_at));

  A1.open = async function (pre) {
    pre = pre || {};
    const since = new Date(Date.now() - 45 * 864e5);
    const [jr, rr, ir, sr] = await Promise.all([
      sb.from("jobs").select("id,work_order_no,station,start_at,end_at,qty,status,batch_id").eq("employee_id", App.ME.id).neq("status", "void").gte("start_at", since.toISOString()).order("start_at").limit(400),
      sb.from("red_tickets").select("*").eq("target_id", App.ME.id).is("void_at", null).gte("created_at", since.toISOString()),
      sb.from("my_issues").select("*").eq("employee_id", App.ME.id),
      sb.from("selfcheck_rejects").select("*").eq("prev_employee_id", App.ME.id).is("voided_at", null).gte("created_at", since.toISOString()),
    ]);
    const custOf = {};   // 每一筆後面帶客戶名稱，員工比較認得出是哪一件
    const nos = [...new Set([...(jr.data || []), ...(sr.data || [])].map((j) => j.work_order_no))];
    if (nos.length) { const { data: wos } = await sb.from("work_orders").select("work_order_no,customer").in("work_order_no", nos); (wos || []).forEach((w) => (custOf[w.work_order_no] = w.customer)); }
    const cust = (no) => (custOf[no] ? "　" + esc(custOf[no]) : "");
    const jobs = jr.data || [], reds = rr.data || [], issues = (ir.data || []).filter((x) => x.kind !== "完成度未填");
    // 前站未自主檢：下一站開工時回報「沒有做」，記在前一站的人身上（有開紅單的 ref 是 self:編號）
    const scs = sr.data || [], scRed = (s) => reds.find((r) => r.ref === "self:" + s.id);
    const scName = (s) => `${s.prev_seq ? s.prev_seq + " " : ""}${s.prev_station}`;
    const canRed = (r) => r && !r.appeal_at && window.Floor && new Date(new Date().setHours(0, 0, 0, 0)) <= Floor.deadline(r);
    const days = [...new Set([...jobs.map((j) => ymd(j.start_at)), ...reds.map(redDay), ...issues.map((x) => String(x.work_date)), ...scs.map((s) => ymd(s.created_at))])].sort().reverse();

    const f = { day: "", pick: "", reason: "", job: "", note: "", time: "" };
    // 從某張紅單／某個缺失點進來：直接帶到那一天
    const preRed = pre.redId && reds.find((r) => String(r.id) === String(pre.redId));
    if (preRed) { f.day = redDay(preRed); f.pick = "red:" + preRed.id; }
    else if (pre.d) { f.day = String(pre.d).slice(0, 10); if (pre.job_id && jobs.some((j) => j.id === pre.job_id)) f.pick = pre.job_id; if (pre.chk) { f.pick = "none"; f.reason = "other"; } }

    let m = document.getElementById("a1Modal");
    if (!m) { m = document.createElement("div"); m.id = "a1Modal"; m.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.65);z-index:80;display:flex;align-items:center;justify-content:center;padding:14px"; document.body.appendChild(m); }
    if (window.Floor) Floor.close();
    const pickBtn = (on, attr, html) => `<button type="button" class="btn ghost" ${attr} style="display:block;width:100%;text-align:left;margin-top:6px;font-size:15px;${on ? "border-color:#60a5fa;background:#1e3a5f" : ""}">${html}</button>`;
    const issueOf = (j) => issues.find((x) => String(x.key || "").split("|")[1] === j.id);
    const jobLine = (j) => `<b>${esc(j.work_order_no)}</b>${cust(j.work_order_no)}　${esc(j.station || "")}　${clock(j.start_at)} → ${j.end_at ? clock(j.end_at) : tx("run")}${j.qty != null ? "　" + esc(j.qty) : ""}${j.batch_id ? ` <span class="badge">${tx("batch")}</span>` : ""}`;
    const mates = (j) => (j && j.batch_id ? jobs.filter((x) => x.batch_id === j.batch_id) : []);
    const isOpen = (j) => !!(j && j.batch_id && j.status !== "done");

    const draw = () => {
      const dayJobs = jobs.filter((j) => ymd(j.start_at) === f.day), dayReds = reds.filter((r) => redDay(r) === f.day);
      const shown = f.day && !days.slice(0, 14).includes(f.day) ? [f.day, ...days.slice(0, 14)] : days.slice(0, 14);
      let h = `<h3 style="margin:0 0 8px">${tx("title")}</h3><div style="font-weight:700">${tx("s1")}</div>
        <div style="display:flex;flex-wrap:wrap;gap:6px;margin-top:6px">${shown.map((d) => `<button type="button" class="btn small ghost" data-day="${d}" style="${f.day === d ? "border-color:#60a5fa;background:#1e3a5f" : ""}">${md(d)}${reds.some((r) => redDay(r) === d) ? " 🟥" : ""}${issues.some((x) => String(x.work_date) === d) || scs.some((s) => ymd(s.created_at) === d && !scRed(s)) ? " ⚠" : ""}</button>`).join("")}</div>
        <label style="display:block;font-size:13px;opacity:.7;margin-top:8px">${tx("other_day")}<input type="date" id="a1Day" max="${ymd(new Date())}" value="${f.day}" style="${inp}"></label>`;
      if (f.day) {
        h += `<div style="font-weight:700;margin-top:14px">${tx("s2")}</div>`;
        h += dayReds.map((r) => pickBtn(f.pick === "red:" + r.id, `data-pick="red:${r.id}"`, `🟥 ${esc(tx("red", { d: window.Floor ? Floor.desc(r) : r.description }))}<div style="font-size:12px;opacity:.7">${r.appeal_at ? tx("red_pend") : canRed(r) ? tx("red_open", { d: md(ymd(Floor.deadline(r))) }) : tx("red_over")}</div>`)).join("");
        h += scs.filter((s) => ymd(s.created_at) === f.day && !scRed(s)).map((s) => pickBtn(f.pick === "sc:" + s.id, `data-pick="sc:${esc(s.id)}"`, `⚠ ${esc(MyStats.kindName(MyStats.SC_KIND))}　<b>${esc(s.work_order_no)}</b>${cust(s.work_order_no)}　${esc(scName(s))}`)).join("");
        h += dayJobs.map((j) => pickBtn(f.pick === j.id, `data-pick="${esc(j.id)}"`, jobLine(j) + (issueOf(j) ? ` <span class="badge warn">${esc(MyStats.kindName(issueOf(j).kind))}</span>` : ""))).join("");
        h += pickBtn(f.pick === "none", 'data-pick="none"', tx("none"));
      }
      const onRed = f.pick.startsWith("red:");
      const red = onRed ? reds.find((r) => "red:" + r.id === f.pick) : dayReds.find((r) => String(r.ref || "").startsWith("day:") || r.ref === "scrap:" + f.pick);
      const job = dayJobs.find((j) => j.id === (onRed ? f.job : f.pick));
      const sc = onRed ? scs.find((s) => red && red.ref === "self:" + s.id) : f.pick.startsWith("sc:") ? scs.find((s) => "sc:" + s.id === f.pick)
        : job && scs.find((s) => s.work_order_no === job.work_order_no && s.prev_station === job.station);
      let list = [];
      if (f.pick) {
        const redKinds = canRed(red) ? ["leave", "new", "other"] : [];
        if (f.pick === "none") list = ["add", ...(redKinds.length ? redKinds : ["other"])];
        else if (sc && (onRed || f.pick.startsWith("sc:"))) list = ["sc", ...(onRed ? redKinds : [])];
        else if (onRed) list = [...(dayJobs.length ? ["end", "deny", "edit", "void"] : ["add"]), ...redKinds];
        else list = ["end", "deny", ...(sc ? ["sc"] : []), "edit", "void", "team", ...(redKinds.length ? redKinds : ["other"])];
        if (!App.POINTS) list = list.filter((k) => k !== "team");      // 點數關掉就沒有連坐
        if (!list.includes(f.reason)) f.reason = "";
        const needJob = onRed && ["end", "deny", "edit", "void"].includes(f.reason);
        const hand = ["edit", "void", "add"].includes(f.reason);        // 這三種用「申請更正」的完整表單
        h += `<div style="font-weight:700;margin-top:14px">${tx("s3")}</div>
          <select id="a1Reason" style="${inp};margin-top:6px"><option value="">${tx("pick")}</option>${list.map((k) => `<option value="${k}"${f.reason === k ? " selected" : ""}>${tx(k)}</option>`).join("")}</select>
          ${needJob ? `<label style="display:block;font-size:13px;opacity:.7;margin-top:8px">${tx("which")}<select id="a1Job" style="${inp}"><option value="">${tx("pick")}</option>${dayJobs.map((j) => `<option value="${esc(j.id)}"${f.job === j.id ? " selected" : ""}>${esc(j.work_order_no)}${cust(j.work_order_no)}　${clock(j.start_at)} → ${j.end_at ? clock(j.end_at) : tx("run")}</option>`).join("")}</select></label>` : ""}
          ${f.reason === "end" && mates(job).length ? `<div style="margin-top:8px;border-radius:8px;padding:8px 10px;font-size:14px;background:${isOpen(job) ? "rgba(220,38,38,.18)" : "rgba(96,165,250,.14)"}">${isOpen(job) ? tx("batch_open") : tx("batch_all", { n: mates(job).length }) + mates(job).map((x) => `<div><b>${esc(x.work_order_no)}</b>${cust(x.work_order_no)}</div>`).join("")}</div>` : ""}
          ${f.reason === "end" && !isOpen(job) ? `<label style="display:block;font-size:13px;opacity:.7;margin-top:8px">${tx("time")}<input type="datetime-local" id="a1Time" value="${f.time || f.day + "T17:00"}" style="${inp}"></label>` : ""}
          ${f.reason && !hand ? `<label style="display:block;font-size:13px;opacity:.7;margin-top:8px">${tx("note")}<textarea id="a1Note" style="${inp};min-height:70px;font-family:inherit">${esc(f.note)}</textarea></label>` : ""}`;
      }
      const hand = ["edit", "void", "add"].includes(f.reason);
      h += `<div id="a1Err" style="color:#ff7a87;font-size:14px;margin-top:8px"></div>
        <div style="display:flex;gap:10px;margin-top:12px"><button type="button" class="btn ghost" style="flex:1" id="a1Cancel">${tx("cancel")}</button><button type="button" class="btn primary" style="flex:1" id="a1Send">${tx(hand ? "next" : "send")}</button></div>`;
      const old = m.firstElementChild, top = old ? old.scrollTop : 0;
      m.innerHTML = `<div style="background:#182030;color:#e8edf5;border:1px solid #2a3649;border-radius:16px;padding:18px;max-width:480px;width:100%;max-height:92vh;overflow:auto">${h}</div>`;
      m.firstElementChild.scrollTop = top;

      const q = (s) => m.querySelector(s);
      const keep = () => { if (q("#a1Note")) f.note = q("#a1Note").value; if (q("#a1Time")) f.time = q("#a1Time").value; };
      m.querySelectorAll("[data-day]").forEach((b) => (b.onclick = () => { keep(); f.day = b.dataset.day; f.pick = f.reason = f.job = ""; draw(); }));
      q("#a1Day").onchange = (e) => { keep(); f.day = e.target.value; f.pick = f.reason = f.job = ""; draw(); };
      m.querySelectorAll("[data-pick]").forEach((b) => (b.onclick = () => { keep(); f.pick = b.dataset.pick; f.reason = f.job = ""; draw(); }));
      if (q("#a1Reason")) q("#a1Reason").onchange = (e) => { keep(); f.reason = e.target.value; draw(); };
      if (q("#a1Job")) q("#a1Job").onchange = (e) => { keep(); f.job = e.target.value; draw(); };
      q("#a1Cancel").onclick = () => m.remove();
      q("#a1Send").onclick = async (ev) => {
        keep();
        const fail = (k) => { q("#a1Err").textContent = tx(k); };
        if (!f.reason) return fail("e_reason");
        const isChk = !!pre.chk && f.reason === "other" && f.pick === "none" && f.day === String(pre.d).slice(0, 10);   // 從「本月點數」的檢表那一筆送出
        const isRedOnly = !isChk && (["leave", "new"].includes(f.reason) || (f.reason === "other" && canRed(red)));
        const theJob = dayJobs.find((j) => j.id === (onRed ? f.job : f.pick));
        if (["end", "deny", "edit", "void", "team"].includes(f.reason) && !theJob) return fail("e_job");
        if (f.reason === "add") { m.remove(); return MyStats.openCorrect(null, A1.after); }
        if (f.reason === "edit" || f.reason === "void") {
          m.remove();
          await MyStats.openCorrect(theJob, A1.after);
          const radio = document.querySelector(`#msCorrModal input[name="msCorrKind"][value="${f.reason}"]`);
          if (radio) radio.click();
          return;
        }
        if (f.reason === "end" && isOpen(theJob)) return fail("batch_open");
        if (f.reason === "end" && !(q("#a1Time") && q("#a1Time").value)) return fail("e_time");
        if (!f.note.trim()) return fail("e_note");
        const is = theJob && issueOf(theJob);
        const where = theJob ? `${theJob.work_order_no} ${theJob.station || ""}` : "";
        const row = {
          employee_id: App.ME.id, work_date: f.day, note: f.note.trim(),
          kind: isRedOnly ? "red" : f.reason === "end" ? "fix" : f.reason === "sc" ? "deny" : f.reason,
          item: isChk ? pre.item : `${isRedOnly ? tx("only_red") + "：" + tx(f.reason) : is ? MyStats.kindName(is.kind) : tx(f.reason)}　${md(f.day)}　${where}`.trim(),
          job_id: theJob ? theJob.id : null, work_order_no: theJob ? theJob.work_order_no : null, station: theJob ? theJob.station : null,
          actual_end: f.reason === "end" ? new Date(q("#a1Time").value).toISOString() : null,
        };
        if (isRedOnly) row.red_ticket_id = red.id;
        if (f.reason === "sc") {      // 只跟這筆自主檢缺失有關：不帶日期和報工，才不會連到同一天別的紅單
          const sr1 = scRed(sc);
          if (sr1 && sr1.appeal_at) return fail("e_closed");
          Object.assign(row, { selfcheck_id: sc.id, work_date: null, job_id: null, work_order_no: sc.work_order_no, station: scName(sc),
            item: `${MyStats.kindName(MyStats.SC_KIND)}　${md(ymd(sc.created_at))}　${sc.work_order_no} ${scName(sc)}` });
          if (canRed(sr1)) row.red_ticket_id = sr1.id;
        }
        ev.target.disabled = true;
        let dup = await App.appealDup(row);
        if (!dup && f.reason === "end" && theJob.batch_id) {      // 同一批的別張已經送過改時間
          const { data: same } = await sb.from("appeals").select("id").eq("employee_id", App.ME.id).eq("status", "待處理").eq("kind", "fix").in("job_id", mates(theJob).map((x) => x.id)).limit(1);
          dup = !!(same && same.length);
        }
        const { error } = dup ? {} : await sb.from("appeals").insert(row);
        ev.target.disabled = false;
        if (dup) return toast(t("ap_dup"), "err");
        if (error) return fail(/RED_APPEAL_LATE/.test(error.message) ? "e_late" : /RED_APPEAL_CLOSED/.test(error.message) ? "e_closed" : "e_fail");
        m.remove(); toast(tx("sent"), "ok"); A1.after();
      };
    };
    draw();
  };

  // 送出後：更新紅卡與「我的績效」
  A1.after = async () => {
    if (window.Floor && Floor.ready) { await Promise.all([Floor.loadReds(false), Floor.loadInsp()]); Floor.repaint(); }
    if (App.activeView === "score" && window.MyStats) { MyStats._apOpen = true; MyStats.render(); }
  };

  // 舊的兩個入口 → 升級後都走這一個
  const oldMine = MyStats.openAppeal;
  MyStats.openAppeal = async (pre) => ((await A1.ready()) ? A1.open(pre) : oldMine(pre));
  if (window.Floor) {
    const oldRed = Floor.openAppeal;
    Floor.openAppeal = async (id) => ((await A1.ready()) ? A1.open({ redId: id }) : oldRed(id));
  }
})();
