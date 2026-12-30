// ============================================================
//  /TV「現場狀態」頁：誰在做什麼（Tina 2026-12-15 選定：依狀態排序、整張上色）
//  資料：floor_board()＋work_orders.qty，停在這頁時每 30 秒重抓。
// ============================================================
window.NowBoard = (() => {
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const PM = '協助生產管理';
  let B = null, qty = {}, exempt = new Set();

  async function load(demo) {
    if (demo) { [B, qty] = demoData(); return; }
    const { data, error } = await sb.rpc('floor_board');
    if (error) throw error;
    const wos = [...new Set((data.running || []).map((j) => j.wo).concat((data.abn || []).filter((a) => !a.ended_at).map((a) => a.wo)).filter(Boolean))];
    const [w, e] = await Promise.all([
      wos.length ? sb.from('work_orders').select('work_order_no,qty,customer,product_name').in('work_order_no', wos) : { data: [] },
      sb.from('employees').select('id').eq('report_exempt', true),
    ]);
    const q = {}; (w.data || []).forEach((x) => (q[x.work_order_no] = x));
    exempt = new Set((e.data || []).map((x) => x.id));
    B = data; qty = q; api.lastOk = Date.now();
  }

  // 午休 12:00–13:00、晚餐 18:00–18:30：沒在做的人顯示休息，不當成暫停／未報工
  function rest(now) {
    const d = new Date(now), m = d.getHours() * 60 + d.getMinutes();
    return m >= 720 && m < 780 ? '午休' : m >= 1080 && m < 1110 ? '晚餐' : '';
  }
  const hm = (ms) => { const m = Math.max(0, Math.floor(ms / 60000)); const h = Math.floor(m / 60), r = m % 60; return h ? `${h} 小時${r ? ` ${r} 分` : ''}` : `${r} 分`; };

  function cards(now) {
    const by = {}; (B.running || []).forEach((j) => (by[j.emp] = by[j.emp] || []).push(j));
    const abn = {}; (B.abn || []).filter((a) => !a.ended_at).forEach((a) => (abn[a.emp] = a));
    const emps = (B.emps || []).slice();
    // 名單外但正在報工的（例如主管）也列出來
    Object.keys(by).concat(Object.keys(abn)).forEach((id) => {
      if (!emps.some((e) => e.id === id)) { const x = (by[id] || [])[0] || abn[id]; emps.push({ id, name: x.name, team: x.team }); }
    });
    const brk = rest(now);
    return emps.map((e, i) => {
      const js = by[e.id] || [], ab = abn[e.id];
      const run = js.filter((j) => j.status === 'running');
      let j = run[0] || js[0], cls, label, tm = '', rank;
      if (ab) {
        cls = 'abn'; rank = 0; label = `異常　${ab.category || ''}`;
        j = (ab.wo && js.find((x) => x.wo === ab.wo)) || (ab.wo ? { wo: ab.wo } : j);
        tm = `異常 ${hm(now - new Date(ab.started_at))}`;
      } else if (run.length) {
        const special = j.station === PM ? PM : j.station === '巡檢' ? '巡檢中' : '';
        cls = special ? 'pm' : 'run'; rank = 3; label = special || `加工中${run.length > 1 ? ' ×' + run.length : ''}`;
        tm = `已做 ${hm(now - new Date(j.start_at) - (Number(j.paused_minutes) || 0) * 60000)}`;
      } else if (brk) { cls = 'idle'; rank = 4; label = brk; }
      else if (j) {
        const since = now - new Date(j.paused_at || j.start_at);
        cls = 'pause'; rank = 2; label = '暫停'; tm = `已停 ${hm(since)}`; e = { ...e, since };
      } else if (exempt.has(e.id)) return null;
      else { cls = 'idle'; rank = 1; label = '未報工'; }
      if (j && (j.station === PM || j.station === '巡檢')) j = null;
      return { e, j, cls, label, tm, rank, i };
    }).filter(Boolean).sort((a, b) => a.rank - b.rank || (b.e.since || 0) - (a.e.since || 0) || a.i - b.i);
  }

  function card(c) {
    const { e, j } = c;
    let body = `<div class="nw-empty">${c.cls === 'idle' && c.label === '未報工' ? '尚未開始報工' : esc(c.label)}</div>`;
    if (j && j.wo) {
      const w = qty[j.wo] || {};
      const row = (k, v, big) => !v ? '' : `<div class="nw-r${big ? ' big' : ''}"><i>${k}</i><b>${esc(v)}</b></div>`;
      body = row('工單', j.wo, 1) + row('客戶', j.customer || w.customer) + row('品名', j.product || w.product_name)
        + row('數量', w.qty, 1) + row('站別', j.station);
    }
    return `<div class="nw-c ${c.cls}"><div class="nw-h"><span class="n">${esc(e.name)}<small>${esc(e.team || '')}</small></span><span>${esc(c.label)}</span></div>
      <div class="nw-b">${body}${c.tm ? `<div class="nw-t">${c.tm}</div>` : ''}</div></div>`;
  }

  function html(now) {
    if (!B) return '<div class="nw"><div class="nw-empty">讀取現場資料中…</div></div>';
    const list = cards(now), cols = list.length > 12 ? 5 : 4, rows = Math.max(3, Math.ceil(list.length / cols));
    return `<div class="nw rows${Math.min(rows, 5)}" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">${list.map(card).join('')}</div>`;
  }

  const style = document.createElement('style');
  style.textContent = `
    .nw{height:100%;display:grid;gap:.5em;background:var(--nw-bg,var(--bg,#c3e0d3));padding:.5em;font-size:19.5px;min-height:0}
    .nw.rows4{font-size:15.5px} .nw.rows5{font-size:12.5px}
    .nw-c{display:flex;flex-direction:column;overflow:hidden;min-height:0;background:var(--card,#fff);color:var(--text,#1b2b26);--sub:var(--muted,#556b63);--rule:var(--border,#dde5e2);--h:var(--card-inner,#dfe6e3);border:.16em solid var(--h)}
    .nw-c.run{background:var(--nw-run-bg,#e3f7ec);color:#10331f;--sub:#3d6b51;--rule:#c4e8d3;--h:var(--nw-run-h,#a8e3c1)}
    :root[data-mode="dark"] .nw-c.run{color:var(--text);--sub:var(--muted);--rule:var(--border)}
    .nw-c.pause{background:var(--nw-pause-bg,#fff6d6);color:#3d2c00;--sub:#6b5408;--rule:#f3e2a0;--h:var(--nw-pause-h,#ffd54a)}
    :root[data-mode="dark"] .nw-c.pause{color:var(--text);--sub:var(--muted);--rule:var(--border)}
    .nw-c.pm{background:var(--nw-pm-bg,#e6f0fd);color:#11294d;--sub:#3f5c85;--rule:#c8ddf7;--h:var(--nw-pm-h,#b4d2f8)}
    :root[data-mode="dark"] .nw-c.pm{color:var(--text);--sub:var(--muted);--rule:var(--border)}
    /* 異常要遠遠就看到：整張大紅、黃框閃爍 */
    .nw-c.abn{background:#d50000;color:#fff;--sub:#fff;--rule:#ff6b6b;--h:#8f0000;border:.45em solid #8f0000;animation:nwBlink 1.2s steps(1) infinite}
    @keyframes nwBlink{50%{border-color:#ffea00}}
    .nw-h{display:flex;justify-content:space-between;align-items:center;gap:.5em;padding:.2em .6em;background:var(--h);font-weight:700;font-size:1.1em;white-space:nowrap}
    .nw-h .n{font-size:1.35em}.nw-h small{font-size:.55em;margin-left:.5em;font-weight:400}
    /* 整張卡片就是燈號：綠＝工作中、黃＝暫停、紅＝異常（上面那段）、灰＝未報工／休息 */
    :root .nw .nw-c.run,:root .nw .nw-c.pm{background:#137A3A;color:#fff;--sub:#D3F5DF;--rule:rgba(255,255,255,.25);--h:#0B5527;border-color:#22C55E}
    :root .nw .nw-c.pause{background:#FACC15;color:#1F1600;--sub:#4A3800;--rule:rgba(0,0,0,.2);--h:#E0AD00;border-color:#E0AD00}
    :root .nw .nw-c.idle{background:#3A465C;color:#fff;--sub:#D5DCE8;--rule:rgba(255,255,255,.2);--h:#2A3446;border-color:#56647E}
    .nw-b{flex:1;min-height:0;padding:.2em .6em;display:flex;flex-direction:column}
    .nw-r{display:flex;flex:0 1 1.75em;align-items:center;gap:.6em;border-bottom:1px solid var(--rule);padding:.02em 0;line-height:1.27}
    .nw-r i{font-style:normal;color:var(--sub);width:3em;flex:none;font-size:.85em}
    .nw-r b{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
    .nw-r.big b{font-size:1.15em}
    .nw-t{margin-top:auto;text-align:right;font-size:1.3em;line-height:1.2;font-weight:700;font-variant-numeric:tabular-nums;white-space:nowrap}
    .nw-empty{margin:auto;font-size:1.25em}`;
  document.head.appendChild(style);

  function demoData() {
    const ago = (m) => new Date(Date.now() - m * 60000).toISOString();
    const names = ['林小明', '黃志強', '阮文雄', '陳大同', '張美玲', '李大偉', '王小華', '趙一', '錢二', '孫三', '周四'];
    const emps = names.map((name, i) => ({ id: 'n' + i, name, team: i < 6 ? 'A組' : 'B組' }));
    const run = (i, wo, station, m, extra) => ({ emp: 'n' + i, wo, station, status: 'running', start_at: ago(m), paused_minutes: 0, customer: '示範客戶' + 'ABCDE'[i % 5], product: ['導柱 SKD11 D25', '定位治具底板', 'U14管式內模(有閃)(D30.7)', '沖頭固定座'][i % 4], ...extra });
    const running = [run(0, '38656', '品包', 64), run(1, 'A4072', 'CNC銑床加工', 90, { status: 'paused', paused_at: ago(45) }), run(2, '38642', 'CNC車床加工', 12),
      run(4, '38610', '傳統車床', 40), run(5, '38623', '成型放電', 300, { status: 'paused', paused_at: ago(192) }), run(6, 'A4039', 'CNC研磨加工', 60), run(8, PM, PM, 35), run(9, '38700', '線切割', 87)];
    const q = {}; running.forEach((j, i) => (q[j.wo] = { qty: [12, 4, 20, 6, 2, 16, 0, 30][i] }));
    return [{ emps, running, abn: [{ emp: 'n4', wo: '38610', category: '品質異常', started_at: ago(23) }] }, q];
  }

  const api = { load, html, lastOk: 0 };
  return api;
})();
