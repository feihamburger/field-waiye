/* 列表/长度修正：itemOf、墙厚修正、列表渲染（依赖注入） */
(function () {
  let hooks = null;
  const Sget = () => hooks.getState();
// ---------- 列表 ----------
function itemOf(sel) {
  if (!sel) return null;
  const S = Sget();
  if (sel.kind === 'seg') return S.segments[sel.idx];
  if (sel.kind === 'note') return S.notes[sel.idx];
  if (sel.kind === 'total') return S.totals[sel.idx];
  return null;
}

function thicknessM() {
  const v = parseFloat(hooks.$('thick').value);
  return isNaN(v) ? 0 : Math.max(0, v / 100);
}

function effLen(it) {
  if (it.len == null) return null;
  return it.len + (it.adj || '').split('+').length - 1 + 0; // placeholder, replaced below
}

function nPlus(adj) { return (adj || '').split('+').length - 1; }

function thicknessMOf(it) {
  if (it && it.thickCm != null && !isNaN(it.thickCm)) return Math.max(0, it.thickCm / 100);
  return thicknessM();
}

// 把 adj 拆成左右两半：+0+0 / +0+ / ++0 / ++
function splitAdjUI(adj) {
  const a = String(adj == null ? '' : adj);
  if (!a) return { left: '', right: '' };
  if (a.length === 4) return { left: a.slice(0, 2), right: a.slice(2) };
  if (a.length === 3) {
    if (a.charAt(1) === '0') return { left: a.slice(0, 2), right: a.slice(2) };
    return { left: a.slice(0, 1), right: a.slice(1) };
  }
  if (a.length === 2) return { left: a.slice(0, 1), right: a.slice(1) };
  return { left: a, right: '' };
}

// 找线段某一端的"正交邻线"厚度（cm）
function neighborThickCm(it, which, allSegs) {
  const pt = which === 'A' ? it.a : it.b;
  if (!pt) return null;
  const dx = it.b.x - it.a.x, dy = it.b.y - it.a.y;
  const L = Math.hypot(dx, dy) || 1;
  const ux = dx / L, uy = dy / L;
  let found = null;
  let fallback = null;
  (allSegs || []).forEach((sg) => {
    if (!sg || sg === it || !sg.a || !sg.b) return;
    if (sg.sizhiDim || sg.neighborWall) return;
    const nearA = Math.hypot(sg.a.x - pt.x, sg.a.y - pt.y) < 1.5;
    const nearB = Math.hypot(sg.b.x - pt.x, sg.b.y - pt.y) < 1.5;
    if (!nearA && !nearB) return;
    const sx = sg.b.x - sg.a.x, sy = sg.b.y - sg.a.y;
    const sl = Math.hypot(sx, sy) || 1;
    const dot = Math.abs((ux * sx + uy * sy) / sl);
    // 垂直（|cos| 接近 0）
    if (dot > 0.2) {
      // 平行/斜接：只作为兜底候选（不覆盖正交结果）
      if (fallback == null && sg.thickCm != null && !isNaN(sg.thickCm)) fallback = sg.thickCm;
      return;
    }
    if (sg.thickCm != null && !isNaN(sg.thickCm)) found = sg.thickCm;
  });
  return found != null ? found : fallback;
}

function corrected(it) {
  if (it.len == null) return null;
  const all = (typeof Sget === 'function' ? (Sget().segments || []) : []);
  const sp = splitAdjUI(it.adj);
  let add = 0;
  const selfCm = thicknessMOf(it) * 100;   // 本段兜底（cm）

  if (sp.left === '+') {
    const t = neighborThickCm(it, 'A', all);
    add += ((t != null ? t : selfCm) / 100);
  }
  if (sp.right === '+') {
    const t = neighborThickCm(it, 'B', all);
    add += ((t != null ? t : selfCm) / 100);
  }
  return it.len + add;
}

function totalOk(tt) {
  const S = Sget();
  if (tt.len == null || !tt.children) return true;
  const kids = tt.children.map(cid => S.segments.find(x => x.id === cid)).filter(Boolean);
  if (!kids.length || !kids.every(k => k.len != null)) return true;
  const sum = kids.reduce((a, k) => a + (k.len || 0), 0);
  return Math.abs(sum - tt.len) <= 0.01;
}

function refreshList() {
    const S = hooks.getState();
  try {
    if (S.selected) {
      const it = itemOf(S.selected);
      hooks.$('adj').value = it && it.adj ? it.adj : '+0+0';
    }
  } catch (e) {}
  const list = hooks.$('list');
  list.innerHTML = '';
  S.segments.forEach((sg, i) => {
    if (sg.neighborStair || sg.neighborWall) return;
    const div = document.createElement('div');
    div.className = 'row' + (S.selected && S.selected.kind === 'seg' && S.selected.idx === i ? ' sel' : '');
    const val = sg.len == null ? '?' : sg.len.toFixed(3) + ' m';
    const corr = sg.len != null && sg.adj ? ` → ${corrected(sg).toFixed(4)} m` : '';
    const ph = sg.photo ? ' 📷' : '';
    div.innerHTML = `<span>段${i + 1}<span class="tag"> ${sg.adj || ''}${ph}</span></span>
                     <span class="val">${val}${corr}</span>`;
    div.onclick = () => { S.selected = { kind: 'seg', idx: i }; window.WS.render(); refreshList(); };
    list.appendChild(div);
  });
  S.notes.forEach((nt, i) => {
    const div = document.createElement('div');
    div.className = 'row' + (S.selected && S.selected.kind === 'note' && S.selected.idx === i ? ' sel' : '');
    let txt = nt.len == null ? '?' : nt.len.toFixed(3) + ' m';
    if (nt.adj) txt = `${nt.adj[0]} ${txt} ${nt.adj[1] || ''}`;
    const ph = nt.photo ? ' 📷' : '';
    div.innerHTML = `<span>点${i + 1}<span class="tag"> ${ph}</span></span><span class="val">${txt}</span>`;
    div.onclick = () => { S.selected = { kind: 'note', idx: i }; window.WS.render(); refreshList(); };
    list.appendChild(div);
  });
  S.totals.forEach((tt, i) => {
    const div = document.createElement('div');
    div.className = 'row' + (S.selected && S.selected.kind === 'total' && S.selected.idx === i ? ' sel' : '');
    const val = (tt.len == null ? '?' : tt.len.toFixed(3) + ' m') + (totalOk(tt) ? '' : ' !');
    div.innerHTML = `<span>总长${i + 1}<span class="tag"> ${tt.adj || ''}</span></span>
                     <span class="val">${val}</span>`;
    div.onclick = () => { S.selected = { kind: 'total', idx: i }; window.WS.render(); refreshList(); };
    list.appendChild(div);
  });
  if (!S.segments.length && !S.notes.length && !S.totals.length) {
    list.innerHTML = '<div class="row">暂无数据：先「自动描线」或「手绘」</div>';
  }
  notifyInfoBar();
}

  function notifyInfoBar() {
    try { if (window.INT && window.INT.renderInfoBar) window.INT.renderInfoBar(); } catch (e) {}
  }

  window.UI = {
    init(h) { hooks = h; },
    itemOf,
    thicknessM,
    nPlus,
    corrected,
    refreshList: function () { refreshList(); notifyInfoBar(); },
  };
})();
