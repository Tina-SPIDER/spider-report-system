/* ============================================================
   每人產能看板：計算（資料來自 floor_people()）
   規則（Tina 2026-12-08）：
   - 出勤：當天有報工就算出勤
   - 加班：17:00 以後才算；晚餐 18:00-18:30 不算；最晚算到 20:30（20:45 也算 20:30）；
           以 0.5 小時為單位，不足 0.5 捨去。21:00 以後才按結束的那一筆不採計（當作忘記按結束）
   - 正常工時：當天第一筆開始 ～ 17:00，扣午休 12:00-13:00，最多 8 小時
   - 達交：ERP 交期（行事曆可調）；出貨日 ≤ 交期＝準時，過了交期還沒出貨＝遲交，還沒到期的不算
   - 良率：完成數 ÷（完成數＋報廢數）
   同一份檔案給看板用，也給 node 測試用
   ============================================================ */
(function (root) {
  const LUNCH = [720, 780], DINNER = [1080, 1110], OT_START = 1020, OT_END = 1230, LATEST = 1260;
  const TARGET = { iss: 0, red: 0, yield: 95, deliv: 80 };
  const ov = (a, b, r) => Math.max(0, Math.min(b, r[1]) - Math.max(a, r[0]));
  const floorHalf = (h) => Math.floor(h * 2 + 1e-9) / 2;

  // 當天「有效的最後結束」：21:00 以後才結束的不採計，改用 21:00 前最後一次結束
  const lastEnd = (d) => (d.l <= LATEST ? d.l : (d.l2 != null ? d.l2 : d.f));

  // 加班（小時，0.5 為單位）
  function overtime(d) {
    if (!d) return 0;
    const end = Math.min(lastEnd(d), OT_END);
    if (end <= OT_START) return 0;
    const start = Math.max(d.f, OT_START);
    if (end <= start) return 0;
    const min = end - start - ov(start, end, DINNER);
    return floorHalf(min / 60);
  }

  // 正常工時（小時）：第一筆開始 ～ 17:00（或更早結束），扣午休，最多 8 小時
  function regular(d) {
    if (!d) return 0;
    const end = Math.min(lastEnd(d), OT_START);
    if (end <= d.f) return 0;
    return Math.min(8, Math.round((end - d.f - ov(d.f, end, LUNCH)) / 60 * 10) / 10);
  }

  // 出勤分鐘（扣午休、晚餐），用來比對報工有沒有涵蓋到
  function attend(d) {
    const end = Math.min(lastEnd(d), OT_END);
    if (end <= d.f) return 0;
    return end - d.f - ov(d.f, end, LUNCH) - ov(d.f, end, DINNER);
  }
  // 沒報到工的時間（分）：出勤中有多少時間沒有任何報工在跑
  const gapMin = (d) => Math.max(0, attend(d) - Math.min(d.cov || 0, attend(d)));

  // ---------- 日期 ----------
  const ymd = (dt) => `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
  const parse = (s) => { const [y, m, d] = String(s).slice(0, 10).split('-').map(Number); return new Date(y, m - 1, d); };
  const addD = (s, n) => { const d = parse(s); d.setDate(d.getDate() + n); return ymd(d); };
  const monday = (s) => { const d = parse(s); const w = (d.getDay() + 6) % 7; d.setDate(d.getDate() - w); return ymd(d); };
  const md = (s) => { const d = parse(s); return `${d.getMonth() + 1}/${d.getDate()}`; };

  // 四個期間：今天／昨天（前一個上班日）／上週／上上週（週一～週日）
  function periods(P) {
    const t = P.today, wd = (P.workdays || []).filter((d) => d <= t);
    const prev = wd.filter((d) => d < t).pop() || addD(t, -1);
    const m0 = monday(t), w1 = addD(m0, -7), w2 = addD(m0, -14);
    const yLabel = prev === addD(t, -1) ? '昨天' : `前一工作日`;
    return [
      { key: 'today', label: '今天', sub: md(t), from: t, to: t },
      { key: 'prev', label: yLabel, sub: md(prev), from: prev, to: prev },
      { key: 'w1', label: '上週', sub: `${md(w1)}～${md(addD(w1, 6))}`, from: w1, to: addD(w1, 6) },
      { key: 'w2', label: '上上週', sub: `${md(w2)}～${md(addD(w2, 6))}`, from: w2, to: addD(w2, 6) },
    ];
  }
  const inP = (d, p) => d >= p.from && d <= p.to;

  // ---------- 一個人、一個期間 ----------
  function stats(P, person, p) {
    const wd = (P.workdays || []).filter((d) => inP(d, p) && d <= P.today);
    const days = Object.entries(person.days || {}).filter(([d]) => inP(d, p));
    const att = days.length;
    const issues = (person.iss || []).filter((x) => inP(String(x[0]).slice(0, 10), p)).length;
    // 報工時數不完整：出勤中超過 1 小時沒有報工（今天、還在做的不算）
    const gaps = days.filter(([d, v]) => d < P.today && !v.run && gapMin(v) >= 60).length;
    const reds = (person.red || []).filter((x) => inP(String(x[0]).slice(0, 10), p)).length;
    let q = 0, sc = 0, ot = 0, reg = 0;
    days.forEach(([, v]) => { q += Number(v.q || 0); sc += Number(v.sc || 0); ot += overtime(v); reg += regular(v); });
    const yieldPct = q + sc > 0 ? q / (q + sc) * 100 : null;
    let on = 0, late = 0;
    (person.wos || []).forEach(([, due, ship]) => {
      due = String(due).slice(0, 10); ship = ship ? String(ship).slice(0, 10) : null;
      if (!inP(due, p)) return;
      if (ship && ship <= due) on++;
      else if (ship || due < P.today) late++;
    });
    const deliv = on + late ? on / (on + late) * 100 : null;
    return { wd: wd.length, att, issues, gaps, miss: issues + gaps, reds, q, sc, yieldPct, on, late, deliv, ot, reg };
  }

  // ---------- 近 N 個上班日（圖表、比重、持續改善用）----------
  function recent(P, n) {
    return (P.workdays || []).filter((d) => d <= P.today).slice(-n);
  }

  function chart(P, person, n) {
    return recent(P, n).map((d) => {
      const v = (person.days || {})[d];
      return { d, reg: v ? regular(v) : 0, ot: v ? overtime(v) : 0, att: !!v };
    });
  }

  function share(P, person, n) {
    const ds = new Set(recent(P, n)), m = {};
    Object.entries(person.days || {}).forEach(([d, v]) => { if (ds.has(d)) Object.entries(v.st || {}).forEach(([k, x]) => (m[k] = (m[k] || 0) + Number(x || 0))); });
    const tot = Object.values(m).reduce((a, b) => a + b, 0);
    return Object.entries(m).map(([k, x]) => ({ k, min: x, pct: tot ? x / tot * 100 : 0 })).sort((a, b) => b.min - a.min);
  }

  // 持續改善：依個人目前的問題自動列出（近 N 個上班日）
  function improve(P, person, n) {
    const ds = recent(P, n), from = ds[0] || P.today, inR = (d) => String(d).slice(0, 10) >= from && String(d).slice(0, 10) <= P.today;
    const out = [];
    const kinds = {};
    (person.iss || []).filter((x) => inR(x[0])).forEach((x) => { const k = x[1]; (kinds[k] = kinds[k] || []).push(String(x[0]).slice(0, 10)); });
    Object.entries(kinds).sort((a, b) => b[1].length - a[1].length).forEach(([k, arr]) =>
      out.push({ lv: 2, t: `${k} ${arr.length} 次`, s: `最近一次 ${md(arr.sort().pop())}` }));
    const gapDays = Object.entries(person.days || {}).filter(([d, v]) => inR(d) && d < P.today && !v.run && gapMin(v) >= 60).sort((a, b) => b[0].localeCompare(a[0]));
    if (gapDays.length) {
      const [d, v] = gapDays[0];
      out.push({ lv: 2, t: `報工時數不完整 ${gapDays.length} 天`, s: `例：${md(d)} 出勤 ${(attend(v) / 60).toFixed(1)} 小時，有 ${(gapMin(v) / 60).toFixed(1)} 小時沒有報工` });
    }
    const late21 = Object.entries(person.days || {}).filter(([d, v]) => inR(d) && v.n21).map(([d]) => d).sort();
    if (late21.length) out.push({ lv: 2, t: `超過 21:00 才結束報工 ${late21.length} 天`, s: `最近 ${md(late21.pop())}，那天加班只算到 21:00 前最後一次結束` });
    const reds = (person.red || []).filter((x) => inR(x[0]));
    if (reds.length) { const r = reds[reds.length - 1]; out.push({ lv: 3, t: `被開紅單 ${reds.length} 張`, s: `最近：${md(r[0])} 工單 ${r[1]}「${r[2]}」` }); }
    const all = stats(P, person, { from, to: P.today });
    if (all.yieldPct != null && all.yieldPct < TARGET.yield) out.push({ lv: 2, t: `良率 ${all.yieldPct.toFixed(1)}%，低於 ${TARGET.yield}%`, s: `報廢 ${all.sc} 件／完成 ${all.q} 件` });
    if (all.deliv != null && all.deliv < TARGET.deliv) out.push({ lv: 2, t: `準時達交 ${all.deliv.toFixed(0)}%，低於 ${TARGET.deliv}%`, s: `做過的工單有 ${all.late} 張遲交` });
    const abn = (person.abn || []).filter((x) => inR(x[0]));
    if (abn.length) out.push({ lv: 1, t: `異常停工 ${abn.length} 次，共 ${(abn.reduce((a, x) => a + Number(x[2] || 0), 0) / 60).toFixed(1)} 小時`, s: '品質異常、插單、待料…（不算個人缺失，供追原因）' });
    return out;
  }

  const api = { TARGET, overtime, regular, attend, gapMin, lastEnd, periods, stats, recent, chart, share, improve, md, addD, monday };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.People = api;
})(typeof window !== 'undefined' ? window : globalThis);
