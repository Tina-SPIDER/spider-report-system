// ============================================================
//  主管後台「加班時數」：每人每天＋本月合計
//  依報工時間推算（不是打卡），算法跟 /TV 看板同一套（TV/people.js）
// ============================================================
(function () {
  Object.assign(window.I18N.zh, {
    admin_ot: "加班時數", ot_this: "本月", ot_last: "上個月", ot_all: "全部組別", ot_everyone: "全部人員", ot_team: "{t}組",
    ot_note: "依報工時間推算，僅供參考，不是打卡紀錄。灰底是週末，左右滑看整個月。",
    ot_name: "姓名", ot_sum: "本月合計", ot_total: "全部加總", ot_wd: "日一二三四五六",
    ot_load: "讀取中…", ot_none: "這個月沒有報工紀錄。", ot_fail: "讀不到資料：{m}",
  });
  Object.assign(window.I18N.vi, {
    admin_ot: "Giờ tăng ca", ot_this: "Tháng này", ot_last: "Tháng trước", ot_all: "Tất cả tổ", ot_everyone: "Tất cả mọi người", ot_team: "Tổ {t}",
    ot_note: "Tính theo giờ báo công, chỉ để tham khảo, không phải dữ liệu chấm công. Ô xám là cuối tuần, vuốt ngang để xem cả tháng.",
    ot_name: "Tên", ot_sum: "Tổng tháng", ot_total: "Tổng cộng", ot_wd: "CN,T2,T3,T4,T5,T6,T7",
    ot_load: "Đang tải…", ot_none: "Tháng này chưa có báo công.", ot_fail: "Không đọc được dữ liệu: {m}",
  });

  const css = document.createElement("style");
  css.textContent = `
    .ot-filters{display:flex;flex-wrap:wrap;gap:10px;margin-bottom:10px}
    .ot-filters select{width:auto}
    .ot-wrap{overflow-x:auto}
    table.ot-tb{border-collapse:collapse;width:100%;font-variant-numeric:tabular-nums}
    .ot-tb th,.ot-tb td{min-width:2.6em;text-align:center;padding:10px 4px;border-bottom:1px solid var(--line);white-space:nowrap}
    .ot-tb th{color:var(--muted);font-size:14px}
    .ot-tb th:first-child,.ot-tb td:first-child{position:sticky;left:0;z-index:1;background:var(--card);text-align:left;padding-right:10px}
    .ot-tb th:nth-child(2),.ot-tb td:nth-child(2){padding:10px 12px;border-right:1px solid var(--line)}
    .ot-tb td:nth-child(2){font-weight:800;font-size:18px}
    .ot-tb tfoot td{font-weight:800}
    .ot-tb .we{background:rgba(148,163,184,.1)}`;
  document.head.appendChild(css);

  let data = null, seq = 0;
  const pad = (n) => String(n).padStart(2, "0");
  const num = (v) => String(Math.round(v * 10) / 10);

  Admin.initOvertime = async function () {
    const mine = ++seq;
    const mSel = $("#otMonth"), gSel = $("#otTeam"), pSel = $("#otPerson"), box = $("#otBox");
    box.innerHTML = `<p class="muted">${t("ot_load")}</p>`;
    // 90 天：上個月一定完整
    const { data: d, error } = await sb.rpc("floor_people", { p_days: 90 });
    if (mine !== seq) return;
    if (error) { box.innerHTML = `<p class="muted">${esc(t("ot_fail", { m: friendlyErr(error) }))}</p>`; return; }
    data = d;

    const [y, m] = data.today.split("-").map(Number);
    const month = (back) => { const x = new Date(y, m - 1 - back, 1); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}`; };
    const keepM = mSel.value, keepG = gSel.value;
    mSel.innerHTML = [["ot_this", 0], ["ot_last", 1]]
      .map(([k, b]) => `<option value="${month(b)}">${t(k)}（${+month(b).slice(5)}）</option>`).join("");
    const teams = [...new Set((data.people || []).map((p) => p.team).filter(Boolean))].sort();
    gSel.innerHTML = `<option value="">${t("ot_all")}</option>` +
      teams.map((g) => `<option value="${esc(g)}">${esc(t("ot_team", { t: g }))}</option>`).join("");
    if ([...mSel.options].some((o) => o.value === keepM)) mSel.value = keepM;
    if (teams.includes(keepG)) gSel.value = keepG;
    mSel.onchange = pSel.onchange = draw;
    gSel.onchange = () => { fillPeople(); draw(); };   // 換組別：名單只列那一組
    fillPeople();
    draw();
  };

  function fillPeople() {
    const pSel = $("#otPerson"), team = $("#otTeam").value, keep = pSel.value;
    const list = (data.people || []).filter((p) => !team || p.team === team).sort((a, b) => a.name.localeCompare(b.name, "zh-Hant"));
    pSel.innerHTML = `<option value="">${t("ot_everyone")}</option>` + list.map((p) => `<option value="${esc(p.id)}">${esc(p.name)}</option>`).join("");
    if (list.some((p) => String(p.id) === keep)) pSel.value = keep;
  }

  function draw() {
    const ym = $("#otMonth").value, team = $("#otTeam").value, who = $("#otPerson").value, box = $("#otBox");
    const [y, m] = ym.split("-").map(Number);
    const wd = t("ot_wd"), names = wd.includes(",") ? wd.split(",") : [...wd];
    const days = Array.from({ length: new Date(y, m, 0).getDate() }, (_, i) => {
      const date = `${ym}-${pad(i + 1)}`, w = new Date(y, m - 1, i + 1).getDay();
      return { date, n: i + 1, w, cls: w === 0 || w === 6 ? "we" : "", future: date > data.today };
    });
    const rows = (data.people || []).filter((p) => (!team || p.team === team) && (!who || String(p.id) === who)).map((p) => {
      const h = days.map((x) => (x.future ? 0 : People.overtime((p.days || {})[x.date], x.date)));
      return { p, h, sum: h.reduce((a, v) => a + v, 0), worked: days.some((x) => (p.days || {})[x.date]) };
    }).filter((r) => r.worked).sort((a, b) => b.sum - a.sum || a.p.name.localeCompare(b.p.name, "zh-Hant"));
    if (!rows.length) { box.innerHTML = `<p class="muted">${t("ot_none")}</p>`; return; }

    const cell = (v, x) => `<td class="${x.cls}">${v ? num(v) : ""}</td>`;
    box.innerHTML = `<div class="ot-wrap"><table class="ot-tb">
      <thead><tr><th>${t("ot_name")}</th><th>${t("ot_sum")}</th>${days.map((x) => `<th class="${x.cls}">${x.n}<br>${names[x.w]}</th>`).join("")}</tr></thead>
      <tbody>${rows.map((r) => `<tr><td>${esc(r.p.name)}${r.p.team ? ` <span class="muted">${esc(t("ot_team", { t: r.p.team }))}</span>` : ""}</td>
        <td>${num(r.sum)}</td>${days.map((x, i) => cell(r.h[i], x)).join("")}</tr>`).join("")}</tbody>
      ${who ? "" : `<tfoot><tr><td>${t("ot_total")}</td><td>${num(rows.reduce((a, r) => a + r.sum, 0))}</td>${
        days.map((x, i) => cell(rows.reduce((a, r) => a + r.h[i], 0), x)).join("")}</tr></tfoot>`}</table></div>`;
  }
})();
