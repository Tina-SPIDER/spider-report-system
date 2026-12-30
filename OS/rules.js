// ============================================================
//  /OS 委外看板的判斷規則（純計算，不碰畫面和資料庫，tests/os_rules_test.mjs 可直接測）
//  Tina 2026-12-20 定案：
//   ・前一站是委外 → 要登記回廠，下一家才算「可送」
//   ・已出貨的工單不列
//   ・前一站完成度 100% 也算做完（不只看數量）
//   ・「已放幾天」從前一站最後一次報工結束那天起算
//   ・預計送出日 plan_send：有排就用它推算回廠日；過了還沒送＝該送未送
// ============================================================
(function (root) {
  const SOON_AT = 0.8;          // 前一站做到八成 → 快要送
  const DAYS_PER_STEP = 1;      // 回廠後每一站抓幾天
  const DEFAULT_VENDOR_DAYS = 4; // 廠商沒有紀錄時，預設幾天回來
  const MIN_SAMPLES = 5;        // 廠商紀錄少於這個筆數先不評
  const SAME = { "銀焊加工": "乙炔加工" };

  const canon = (s) => String(SAME[s] || s || "").replace(/(低階)?加工$/, "");
  const toDay = (s) => { const [y, m, d] = String(s).slice(0, 10).split("-").map(Number); return Date.UTC(y, m - 1, d) / 864e5; };
  const fromDay = (n) => new Date(n * 864e5).toISOString().slice(0, 10);
  const diff = (a, b) => toDay(b) - toDay(a);
  const addDays = (s, n) => fromDay(toDay(s) + n);
  const taipeiDay = (ts) => new Date(ts).toLocaleDateString("sv-SE", { timeZone: "Asia/Taipei" });
  const bySeq = (a, b) => String(a.seq).localeCompare(String(b.seq));

  // 廠商表現（近 90 天回廠的紀錄）。準時以「第一次答應的日期」算
  function vendorStats(history, today) {
    const m = {};
    (history || []).forEach((r) => {
      if (!r.sent_at || !r.back_at || diff(r.back_at, today) > 90) return;
      const v = (m[r.station] = m[r.station] || { n: 0, days: 0, rated: 0, prom: 0, real: 0, ontime: 0, late: 0, ok: 0, ng: 0 });
      v.n++; v.days += diff(r.sent_at, r.back_at);
      const promise = r.due_back_first || r.due_back;
      if (promise) { v.rated++; v.prom += diff(r.sent_at, promise); v.real += diff(r.sent_at, r.back_at); const l = Math.max(0, diff(promise, r.back_at)); v.late += l; if (!l) v.ontime++; }
      v.ok += Number(r.back_qty) || 0; v.ng += Number(r.back_ng) || 0;
    });
    Object.keys(m).forEach((k) => {
      const v = m[k], enough = v.rated >= MIN_SAMPLES;
      m[k] = {
        n: v.n, avgDays: Math.max(1, Math.round(v.days / v.n)),
        ontime: enough ? Math.round((v.ontime / v.rated) * 100) : null,
        // 承諾天數跟實際天數用同一批（有填預計回廠日的）來比才公平
        promDays: v.rated ? Math.round((v.prom / v.rated) * 10) / 10 : null,
        realDays: Math.round(((v.rated ? v.real / v.rated : v.days / v.n)) * 10) / 10,
        late: enough ? Math.round((v.late / v.rated) * 10) / 10 : null,
        ng: enough && v.ok + v.ng ? Math.round((v.ng / (v.ok + v.ng)) * 1000) / 10 : null,
      };
    });
    return m;
  }

  // 每一筆報工歸到哪一道製程：有序號照序號；沒有就歸到同名的第一道
  function jobsByStep(routes, jobs) {
    const map = new Map(routes.map((r) => [r, []]));
    jobs.forEach((j) => {
      const same = routes.filter((r) => canon(r.station) === canon(j.station));
      const hit = same.find((r) => j.route_seq && String(r.seq) === String(j.route_seq)) || same[0];
      if (hit) map.get(hit).push(j);
    });
    return map;
  }

  function stepProgress(route, list, total) {
    const qty = list.reduce((s, j) => s + (Number(j.qty) || 0), 0);
    const withPct = list.filter((j) => j.progress_pct != null && j.progress_pct !== "")
      .sort((a, b) => String(a.end_at || "").localeCompare(String(b.end_at || "")));
    const pct = withPct.length ? Number(withPct[withPct.length - 1].progress_pct) / 100 : 0;
    const byQty = total > 0 ? qty / total : (qty > 0 ? 1 : 0);
    const ratio = route.closed_at ? 1 : Math.max(byQty, pct);
    const ends = list.map((j) => j.end_at).filter(Boolean).sort();
    const lastDay = ends.length ? taipeiDay(ends[ends.length - 1]) : route.closed_at ? taipeiDay(route.closed_at) : "";
    return { ratio, done: ratio >= 1, lastDay };
  }

  // 哪天送 → 哪天回；沒排日期或日期已過，就當最早能送的那天送
  const etaIfSent = (plan, earliest, avg) => addDays(plan && plan > earliest ? plan : earliest, avg);
  const buffer = (r, eta) => (r.due ? diff(eta, r.due) - r.left * DAYS_PER_STEP : null);

  // 送出和回廠數量對不對得起來。回廠＝良品＋不良；沒登記送出數量的不比
  function qtyCheck(r) {
    if (r.sentQty == null || r.stage !== "back") return "";
    const back = (Number(r.backQty) || 0) + (Number(r.ngQty) || 0), short = Number(r.sentQty) - back, out = [];
    if (!back) return "回廠數量沒填";
    if (short > 0) out.push(`短少 ${short}`); else if (short < 0) out.push(`多 ${-short}`);
    if (Number(r.ngQty) > 0) out.push(`不良 ${Number(r.ngQty)}`);
    return out.join("、");
  }

  // data: { orders, routes, jobs, history, contacts }
  function build(data, today) {
    const vendors = vendorStats(data.history, today);
    const info = {};
    (data.contacts || []).forEach((c) => { info[c.name] = c; });
    const group = (list) => list.reduce((m, x) => ((m[x.work_order_no] = m[x.work_order_no] || []).push(x), m), {});
    const routesOf = group(data.routes || []), jobsOf = group(data.jobs || []);
    const rows = [], unlogged = [];

    (data.orders || []).forEach((w) => {
      if (w.shipped_at || w.list_hidden_at) return;
      const routes = (routesOf[w.work_order_no] || []).slice().sort(bySeq);
      if (!routes.some((r) => r.station_type === "加工戶")) return;
      const jobs = jobsByStep(routes, jobsOf[w.work_order_no] || []);
      const total = Number(w.qty) > 0 ? Number(w.qty) : 0;

      routes.forEach((r, i) => {
        if (r.station_type !== "加工戶") return;
        const after = routes.slice(i + 1);
        const prev = i ? routes[i - 1] : null;
        // 後面的廠內站已經有人做了
        const movedOn = after.some((x) => x.station_type === "工作站" && jobs.get(x).length);
        const avg = (vendors[r.station] || {}).avgDays || DEFAULT_VENDOR_DAYS;
        const base = {
          wo: w.work_order_no, cust: w.customer || "", name: w.product_name || "", qty: total,
          seq: r.seq, vendor: r.station, kind: (info[r.station] || {}).kind || "",
          sentQty: r.sent_qty ?? null, backQty: r.back_qty ?? null, ngQty: r.back_ng ?? null, due: w.due_date || "", left: after.filter((x) => !x.closed_at).length,
          dueBack: r.due_back || "", first: r.due_back_first || "", times: Number(r.due_back_changes) || 0,
          sentAt: r.sent_at || "", lateDays: 0, avg,
          plan: r.plan_send || "", planFirst: r.plan_send_first || "", planTimes: Number(r.plan_send_changes) || 0, planWhy: r.plan_send_reason || "",
        };
        let row = null;

        if (r.back_at) {
          if (after.length && !movedOn && !after[0].closed_at && after[0].station_type === "工作站") {
            row = { ...base, stage: "back", backAt: r.back_at, eta: today, next: after[0].station };
          }
        } else if (r.sent_at) {
          const eta = r.due_back ? (r.due_back > today ? r.due_back : today) : addDays(today, avg);
          row = { ...base, stage: "out", eta,
            lateDays: r.due_back ? diff(r.due_back, today) : 0 };
        } else if (!r.closed_at) {
          let ready = false, readyDay = "", ratio = 0;
          if (!prev) ready = true;
          else if (prev.station_type === "加工戶") { ready = !!prev.back_at || !!prev.closed_at; readyDay = prev.back_at || ""; }
          else { const p = stepProgress(prev, jobs.get(prev), total); ready = p.done; readyDay = p.lastDay; ratio = p.ratio; }

          if (movedOn) unlogged.push({ ...base, stage: "unlogged" });
          else if (ready) row = { ...base, stage: "wait", readyDay, first_step: !prev,
            waited: readyDay ? Math.max(0, diff(readyDay, today)) : null, eta: etaIfSent(r.plan_send, today, avg),
            lateDays: r.plan_send ? Math.max(0, diff(r.plan_send, today)) : 0 };
          else if (prev && prev.station_type === "工作站" && ratio >= SOON_AT) {
            row = { ...base, stage: "soon", prog: Math.round(ratio * 100), eta: etaIfSent(r.plan_send, addDays(today, 1), avg) };
          }
        }
        if (row) {
          row.buf = buffer(row, row.eta);
          row.spare = row.due ? diff(row.eta, row.due) : null;      // 回廠那天到廠內交期還剩幾天
          rows.push(row);
        }
      });
    });
    return { rows, unlogged, vendors, info };
  }

  const api = { build, buffer, qtyCheck, etaIfSent, vendorStats, canon, diff, addDays, SOON_AT, DAYS_PER_STEP, DEFAULT_VENDOR_DAYS, MIN_SAMPLES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.OSRules = api;
})(this);
