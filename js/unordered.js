/* 无序识别 UI：模式切换、长度收集、识别/预览/转手绘 */
(function () {
  let hooks = null;
  const S = () => hooks.getState();
// ================= 无序识别（长度 → 常见房屋模板）=================
function uoMatch(...args) { return window.UOM.uoMatch(...args); }

function renderUnordered() {
  const box = document.getElementById('uoLengths');
  if (!box) return;
  box.innerHTML = S().lengths.map((v, i) => `<span>${i + 1}. ${v.toFixed(4)}</span>`).join('');
  const st = document.getElementById('uoStatus');
  if (st) st.textContent = S().lengths.length ? `共 ${S().lengths.length} 个长度` : '还没有长度';
}

function drawUoPreview() {
  const cvs = document.getElementById('uoPreview');
  if (!cvs) return;
  const g = cvs.getContext('2d');
  g.clearRect(0, 0, cvs.width, cvs.height);
  const c = S().uoCands[S().uoCandIdx];
  if (!c) return;
  const vs = c.vertices;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  vs.forEach(([x, y]) => { minx = Math.min(minx, x); maxx = Math.max(maxx, x); miny = Math.min(miny, y); maxy = Math.max(maxy, y); });
  const pad = 34;
  const s = Math.min((cvs.width - 2 * pad) / Math.max(0.1, maxx - minx),
                     (cvs.height - 2 * pad) / Math.max(0.1, maxy - miny));
  const ox = (cvs.width - (maxx - minx) * s) / 2;
  const oy = (cvs.height - (maxy - miny) * s) / 2;
  const T = ([x, y]) => ({ x: ox + (x - minx) * s, y: cvs.height - oy - (y - miny) * s });
  const pts = vs.map(T);
  g.strokeStyle = '#1565c0'; g.lineWidth = 2;
  g.beginPath();
  pts.forEach((p, i) => i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y));
  g.closePath(); g.stroke();
  g.fillStyle = '#123a63'; g.font = 'bold 12px Consolas, monospace';
  g.textAlign = 'center'; g.textBaseline = 'middle';
  pts.forEach((p, i) => {
    const q = pts[(i + 1) % pts.length];
    let ang = Math.atan2(q.y - p.y, q.x - p.x);
    if (ang > Math.PI / 2) ang -= Math.PI;
    else if (ang < -Math.PI / 2) ang += Math.PI;
    const L = c.assignment[i] ? c.assignment[i].fitted : 0;
    g.save();
    g.translate((p.x + q.x) / 2, (p.y + q.y) / 2);
    g.rotate(ang);
    g.fillText(L.toFixed(3), 0, -8);
    g.restore();
  });
}

  function uoTypeOf(c) {
    const name = String(c.template || '') + String(c.name || '');
    return (name.indexOf('T') >= 0 || name.indexOf('矩形') >= 0) ? '外凸' : '内凹';
  }

  function renderUoCands() {
    const typeSel = document.getElementById('uoType');
    const varSel = document.getElementById('uoVariant');
    if (!typeSel || !varSel) return;
    const groups = { '内凹': [], '外凸': [] };
    S().uoCands.forEach((c, i) => groups[uoTypeOf(c)].push(i));
    const types = Object.keys(groups).filter(k => groups[k].length);
    const label = k => k === '外凸' ? '外凸(T/矩形)' : '内凹(U/L/阶梯)';
    typeSel.innerHTML = types.map(k => `<option value="${k}">${label(k)}</option>`).join('');
    const cur = S().uoCands[S().uoCandIdx];
    const curType = cur ? uoTypeOf(cur) : types[0];
    if (types.length) typeSel.value = types.includes(curType) ? curType : types[0];

    function fillVariants() {
      const typ = typeSel.value;
      const list = groups[typ] || [];
      varSel.innerHTML = list.map(i => {
        const c = S().uoCands[i];
        return `<option value="${i}">${c.name}｜面积 ${c.area.toFixed(1)} m²｜残差 ${c.residual_mm.toFixed(1)} mm</option>`;
      }).join('');
      if (list.length) {
        const sel = list.includes(S().uoCandIdx) ? S().uoCandIdx : list[0];
        varSel.value = String(sel);
        S().uoCandIdx = sel;
      }
      drawUoPreview();
    }
    fillVariants();
    typeSel.onchange = fillVariants;
    varSel.onchange = () => { S().uoCandIdx = Number(varSel.value); drawUoPreview(); };
  }


function ensureA4() {
  const S = window.WS.S;
  if (S.img) return;
  const c = document.createElement('canvas');
  c.width = 1240; c.height = 1754;   // 约 A4 150dpi
  const g = c.getContext('2d');
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#d0d7e2';
  g.lineWidth = 2;
  g.strokeRect(1, 1, c.width - 2, c.height - 2);
  S.img = c;
  window.WS.fitView();
}

function buildZhShape(kind) {
  ensureA4();
  const S = hooks.getState();
  // 矩形
  const rect = [[250, 550], [1050, 550], [1050, 1150], [250, 1150]];
  // 缺角四边形：矩形右上角挖去一个正方形缺口（正方形边长 240）
  const notch = [[250, 550], [750, 550], [750, 800], [1050, 800], [1050, 1150], [250, 1150]];
  // 直角梯形：上底 720、下底 440，左侧竖直
  const trap = [[300, 550], [1050, 550], [750, 1150], [300, 1150]];
  const map = { rect, notch, trap };
  const pts = (map[kind] || rect).map(([x, y]) => ({ x, y }));
  S.segments = [];
  S.notes = [];
  S.totals = [];
  S.multi = [];
  S.selected = null;
  S.zhDrawing = false;
  for (let i = 0; i < pts.length; i++) {
    S.segments.push({ a: { ...pts[i] }, b: { ...pts[(i + 1) % pts.length] }, len: null, adj: '+0+0' });
  }
  S.selected = { kind: 'seg', idx: 0 };
  updateModeBars();
  hooks.render(); hooks.refreshList();
  const names = { rect: '矩形', notch: '缺角四边形（挖去正方形缺口）', trap: '直角梯形' };
  hooks.setStatus('宅基地（' + (names[kind] || '矩形') + '）：点选边 → 输入/测量绑定长度；要编辑点「转手绘」');
}

function rotateZhShape() {
  const S = hooks.getState();
  if (!S.segments.length) return;
  const pts = S.segments.map(s => ({ x: s.a.x, y: s.a.y }));
  const cx = pts.reduce((a, p) => a + p.x, 0) / pts.length;
  const cy = pts.reduce((a, p) => a + p.y, 0) / pts.length;
  const rot = (p) => ({ x: cx + (p.y - cy), y: cy - (p.x - cx) });
  const newPts = pts.map(rot);
  const lens = S.segments.map(s => s.len);
  const adjs = S.segments.map(s => s.adj);
  S.segments = newPts.map((p, i) => ({
    a: { ...p },
    b: { ...newPts[(i + 1) % newPts.length] },
    len: lens[i],
    adj: adjs[i],
  }));
  hooks.render(); hooks.refreshList();
  hooks.setStatus('已旋转 90°（缺口/斜边方向可调到四个角）');
}

function bindZhBar() {
  // 形状：下拉选一次，生成后自动复位（防误触重复生成）
  const shapeSel = document.getElementById('zhShapeSel');
  if (shapeSel) {
    shapeSel.onchange = () => {
      const v = shapeSel.value;
      shapeSel.value = '';   // 立即复位
      if (!v) return;
      const S0 = hooks.getState();
      if ((S0.segments || []).length) {
        const ok = window.confirm('已有图形，重新选形状会覆盖，确定吗？');
        if (!ok) return;
      }
      buildZhShape(v);
    };
  }
  const rot = document.getElementById('btnZhRot');
  if (rot) rot.onclick = rotateZhShape;
  const td = document.getElementById('btnZhToDraw');
  if (td) td.onclick = () => {
    S().zhDrawing = true;
    S().mode = 'select';
    updateModeBars();
    hooks.render(); hooks.refreshList();
    hooks.setStatus('手绘模式：可加点/连线/拖动；点「取消手绘」返回宅基地');
  };
  const selBtn = document.getElementById('btnZhSelect');
  if (selBtn) selBtn.onclick = () => {
    const S0 = hooks.getState();
    // 单按钮循环：线条 → 区块 → 文字 → 线条
    const order = ['select', 'block', 'text'];
    const next = order[(order.indexOf(S0.mode) + 1) % order.length];
    try { if (window.INT && window.INT.clearBlock) window.INT.clearBlock(); } catch (e) {}
    S0.mode = next;
    S0.selected = null;
    if (next === 'block') {
      S0.balconyFirst = null;
      S0.stairStart = null;
      S0.stairPrev = null;
      S0.anchor = null;
      S0.addFrom = null;
      S0.freeFrom = null;
    }
    S0.pending = null;
    S0.doorPending = null;
    S0.interiorStart = null;
    updatePickModeBtn();
    updateModeBars();
    hooks.render(); hooks.refreshList();
    hooks.setStatus(next === 'select'
      ? '线条：点线段查看/输入长度'
      : (next === 'block' ? '区块：点阳台或梯屋的边（整块选中后可复制到层 / 改类型）' : '文字：点四至/门牌/层高/注记'));
  };
  const sc = document.getElementById('btnSketchCancel');
  if (sc) sc.onclick = () => {
    S().zhDrawing = false;
    S().mode = 'select';
    updateModeBars();
    hooks.render(); hooks.refreshList();
    hooks.setStatus('已退出手绘，返回宅基地');
  };
}

function updatePickModeBtn() {
  const S = hooks.getState();
  const b = document.getElementById('btnZhSelect');
  if (!b) return;
  b.textContent = (S.mode === 'block') ? '区块' : (S.mode === 'text' ? '文字' : '线条');
}

function updateModeBars() {
  const app = S().app;
  const jg = app === 'jg';
  const plan = app === 'plan';
  const sketch = app === 'sketch';
  const zh = app === 'zh';
  const el = (id) => document.getElementById(id);
  const drawMode = sketch || (zh && S().zhDrawing);
  if (el('editBar')) el('editBar').style.display = drawMode ? 'flex' : 'none';
  if (el('fcBar')) el('fcBar').style.display = plan ? 'flex' : 'none';
  if (el('jgBar')) el('jgBar').style.display = jg ? 'flex' : 'none';
  if (el('sketchBar')) el('sketchBar').style.display = drawMode ? 'flex' : 'none';
  if (el('zhBar')) {
    el('zhBar').style.display = (zh && !S().zhDrawing) ? 'flex' : 'none';
    el('zhBar').dataset.mode = (S().mode === 'block') ? 'block' : (S().mode === 'text' ? 'text' : 'line');
  }
  const sketchCancel = document.getElementById('btnSketchCancel');
  if (sketchCancel) sketchCancel.style.display = (zh && S().zhDrawing) ? '' : 'none';
  const ztd = document.getElementById('btnZhToDraw');
  if (ztd) ztd.textContent = S().zhDrawing ? '取消手绘' : '转手绘';
  updatePickModeBtn();
  const syncBtn = document.getElementById('btnZhSync');
  if (syncBtn) syncBtn.style.display = (zh && S().zhDrawing) ? '' : 'none';
  const stairBtn = document.getElementById('btnZhStair');
  if (stairBtn) stairBtn.style.display = '';

  if (el('panel')) el('panel').style.display = (plan || jg || sketch || zh) ? '' : 'none';
  if (el('hint')) el('hint').style.display = (plan && !S().img) ? '' : 'none';
  if (el('thickBar')) el('thickBar').style.display = (plan || jg || sketch || zh) ? 'flex' : 'none';
  if (window.WS && window.WS.resizeCanvas) requestAnimationFrame(() => window.WS.resizeCanvas());
}

function setApp(mode) {
  S().app = mode;
  const isPlan = (mode === 'plan' || mode === 'sketch' || mode === 'zh');
  document.getElementById('panel').style.display = isPlan ? '' : 'none';
  document.getElementById('unorderedPanel').style.display = isPlan ? 'none' : 'flex';
  document.getElementById('stage').style.display = isPlan ? '' : 'none';
  const sel = document.getElementById('appModeSel');
  if (sel) sel.value = S().app;
  updateModeBars();
  if (isPlan) requestAnimationFrame(() => requestAnimationFrame(window.WS.resizeCanvas));
  else renderUnordered();
}

function uoToSketch() {
  const c = S().uoCands[S().uoCandIdx];
  if (!c) { hooks.setStatus('先点「识别」并选一个候选'); return; }
  const verts = c.vertices;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  verts.forEach(([x, y]) => {
    minx = Math.min(minx, x); maxx = Math.max(maxx, x);
    miny = Math.min(miny, y); maxy = Math.max(maxy, y);
  });
  // 切回看图模式后按画布大小缩放
  setApp('plan');
  const r = hooks.cv.getBoundingClientRect();
  const s = Math.min((r.width * 0.9) / Math.max(0.1, maxx - minx),
                     (r.height * 0.9) / Math.max(0.1, maxy - miny));
  const ox = (r.width - (maxx - minx) * s) / 2;
  const oy = (r.height - (maxy - miny) * s) / 2;
  const T = ([x, y]) => ({ x: ox + (x - minx) * s, y: r.height - oy - (y - miny) * s });
  S().img = null;
  S().crop = null;
  S().segments = [];
  S().notes = [];
  const pts = verts.map(T);
  for (let i = 0; i < pts.length; i++) {
    S().segments.push({
      a: pts[i], b: pts[(i + 1) % pts.length],
      len: c.assignment[i] ? c.assignment[i].fitted : null, adj: '',
    });
  }
  S().selected = null;
  S().lengths = [];
  S().uoCands = []; S().uoCandIdx = -1;
  renderUnordered(); renderUoCands();
  hooks.render(); hooks.refreshList();
  hooks.setStatus(`已转为手绘编辑：${S().segments.length} 段，可点选测量/加线/分割`);
}

document.getElementById('appModeSel').onchange = (e) => {
  const v = e.target.value;
  if (v === 'jg') {
    setApp('plan');
    S().app = 'jg';
    const sel = document.getElementById('appModeSel');
    if (sel) sel.value = 'jg';
    updateModeBars();
    window.WS.setStatus('竣工图识别：打开图纸 → 框选范围 → 识别（墙+柱）');
    window.WS.render();
  } else if (v === 'zh') {
    setApp('zh');
    S().app = 'zh';
    S().mode = 'select';
    S().zhDrawing = false;
    const sz = document.getElementById('appModeSel'); if (sz) sz.value = 'zh';
    updateModeBars();
    bindZhBar();
    zhOpenInit();
  } else if (v === 'unordered') {
    setApp('unordered');
  } else if (v === 'sketch') {
    ensureA4();
    setApp('sketch');
  {
    S().app = 'sketch';
    const sel = document.getElementById('appModeSel');
    if (sel) sel.value = 'sketch';
    updateModeBars();
  }
    S().app = 'sketch';
    S().mode = 'draw';
    const s2 = document.getElementById('appModeSel'); if (s2) s2.value = 'sketch';
    updateModeBars();
    window.WS.setStatus('手绘模式：点第一个点，之后连续点自动连线');
  } else {
    S().app = 'plan';
    setApp('plan');
    updateModeBars();
  }
};
document.getElementById('uoAdd').onclick = () => {
  const txt = document.getElementById('uoInput').value || '';
  const nums = txt.split(/[\s,，;；]+/).map(Number).filter(v => isFinite(v) && v > 0);
  if (!nums.length) { hooks.setStatus('没有可添加的长度'); return; }
  S().lengths.push(...nums);
  document.getElementById('uoInput').value = '';
  renderUnordered();
};
document.getElementById('uoMatch').onclick = () => {
  const minimal = document.getElementById('uoMinimal') ? document.getElementById('uoMinimal').checked : true;
    const r = uoMatch(S().lengths, 15, minimal ? 'minimal' : 'full');
  const st = document.getElementById('uoStatus');
  if (r.error) { if (st) st.textContent = r.error; hooks.setStatus(r.error); return; }
  S().uoCands = r.candidates;
  S().uoCandIdx = S().uoCands.length ? 0 : -1;
  renderUoCands(); drawUoPreview();
  const msg = S().uoCands.length
    ? `识别到 ${S().uoCands.length} 个候选，选一个后点「转手绘」`
    : `没有匹配（当前 ${S().lengths.length} 个长度）`;
  if (st) st.textContent = msg;
  hooks.setStatus(msg);
};
document.getElementById('uoToSketch').onclick = uoToSketch;
['szAdjE', 'szAdjS', 'szAdjW', 'szAdjN'].forEach(id => {
  const b = document.getElementById(id);
  if (b) b.onclick = () => {
    const on = b.dataset.on !== '1';
    b.dataset.on = on ? '1' : '0';
    b.textContent = on ? '有邻建' : '无邻建';
    b.classList.toggle('on', on);
    const k = id.slice(-1);
    const di = document.getElementById('szDoor' + k);
    if (di) di.style.display = on ? '' : 'none';
    const si = document.getElementById('szStruct' + k);
    if (si) si.style.display = on ? '' : 'none';
    const fi = document.getElementById('szFloors' + k);
    if (fi) fi.style.display = on ? '' : 'none';
  };
});
// ================= 农村宅基地：进门填写 =================
function zhOpenInit() {
  const S = hooks.getState();
  let savedNo = '';
  let savedFloors = '';
  try {
    savedNo = localStorage.getItem('zh_houseNo') || '';
    savedFloors = localStorage.getItem('zh_floors') || '';
  } catch (e) {}
  const noEl = document.getElementById('zhHouseNo');
  const flEl = document.getElementById('zhFloors');
  if (noEl) noEl.value = S.houseNo || savedNo || '';
  if (flEl) flEl.value = S.floorCount || savedFloors || '1';
  document.getElementById('zhInitModal').classList.add('open');
}
function zhConfirmInit() {
  const S = hooks.getState();
  const no = (document.getElementById('zhHouseNo').value || '').trim();
  const fl = parseInt(document.getElementById('zhFloors').value || '1', 10) || 1;
  S.houseNo = no;
  S.floorCount = Math.max(1, Math.min(30, fl));
  try {
    localStorage.setItem('zh_houseNo', no);
    localStorage.setItem('zh_floors', String(S.floorCount));
  } catch (e) {}
  document.getElementById('zhInitModal').classList.remove('open');
  S.floorIdx = 1;
  buildZhShape('rect');
  zhSetFloors(S.floorCount);
  hooks.render(); hooks.refreshList();
  hooks.setStatus('宅基地：门牌号已记录 #' + (no || '-') + '，共 ' + S.floorCount + ' 层；点「门牌」再点位置放置');
}
const _zhOk = document.getElementById('zhInitOk');
if (_zhOk) _zhOk.onclick = zhConfirmInit;
const _zhCancel = document.getElementById('zhInitCancel');
if (_zhCancel) _zhCancel.onclick = () => document.getElementById('zhInitModal').classList.remove('open');

// ================= 农村宅基地：楼层 =================
function zhSnapshot() {
  const S = hooks.getState();
  return {
    segments: S.segments, notes: S.notes, doors: S.doors, sizhi: S.sizhi, totals: S.totals,
    struct: S.curStruct || 'A',
  };
}
function zhApplySnap(st) {
  const S = hooks.getState();
  S.curStruct = st.struct || 'A';
  const _stSel = document.getElementById('zhStruct');
  if (_stSel) _stSel.value = S.curStruct;
  S.segments = st.segments || [];
  S.notes = st.notes || [];
  S.doors = st.doors || [];
  S.sizhi = st.sizhi || null;
  S.totals = st.totals || [];
  S.selected = null;
  S.multi = [];
  try { if (window.INT && window.INT.clearBlock) window.INT.clearBlock(); } catch (e) {}
  hooks.render(); hooks.refreshList();
}
function zhBBox(segs) {
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  segs.forEach(sg => [sg.a, sg.b].forEach(p => {
    minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x);
    miny = Math.min(miny, p.y); maxy = Math.max(maxy, p.y);
  }));
  return { minx, miny, maxx, maxy, cx: (minx + maxx) / 2, cy: (miny + maxy) / 2 };
}
function zhMakeUpperFloor(baseSegs) {
  const outline = baseSegs
    .filter(sg => !sg.sizhiDim && !sg.neighborWall)
    .map(sg => ({
    a: { ...sg.a }, b: { ...sg.b }, len: null, adj: sg.adj || '',
  }));
  const b = zhBBox(outline);
  // 内部长：一横一竖，默认 ++
  outline.push({ a: { x: b.minx + 40, y: b.cy }, b: { x: b.maxx - 40, y: b.cy }, len: null, adj: '++' });
  outline.push({ a: { x: b.cx, y: b.miny + 40 }, b: { x: b.cx, y: b.maxy - 40 }, len: null, adj: '++' });
  return outline;
}
function zhUpdateFloorSel() {
  const S = hooks.getState();
  const sel = document.getElementById('zhFloorSel');
  if (!sel) return;
  const opts = [];
  for (let i = 1; i <= (S.floorCount || 1); i++) opts.push('<option value="' + i + '">' + i + ' 层</option>');
  opts.push('<option value="roof">天面</option>');
  sel.innerHTML = opts.join('');
  sel.value = String(S.floorIdx || 1);
  const stSel = document.getElementById('zhStruct');
  if (stSel) {
    const k = S.floorIdx;
    const key = (typeof k === 'number' && k >= 3) ? 2 : k;
    const fl = (S.floors || {})[key];
    stSel.value = (fl && fl.struct) || S.curStruct || 'A';
  }
}
function zhSwitchFloor(target) {
  const S = hooks.getState();
  target = (String(target) === 'roof') ? 'roof' : parseInt(target, 10);
  if (String(target) === String(S.floorIdx)) return;
  S.floors = S.floors || {};
  // 保存当前层（3 层及以上与 2 层共用一份数据）
  const cur = S.floorIdx;
  const curKey = (typeof cur === 'number' && cur >= 3) ? 2 : cur;
  const snapCur = zhSnapshot();
  if (typeof cur === 'number' && cur >= 3 && S.floors[curKey]) Object.assign(S.floors[curKey], snapCur);
  else S.floors[curKey] = snapCur;
  // 写的是 2 层 → 3 层及以上跟着指向同一份
  if (String(curKey) === '2') {
    for (let i = 3; i <= (S.floorCount || 1); i++) S.floors[i] = S.floors[2];
  }

  // 3 层及以上：共用 2 层的数据（公私房楼上只测一层）
  const shareFloor2 = (typeof target === 'number' && target >= 3);
  let st = shareFloor2 ? S.floors[2] : S.floors[target];
  // 目标层不存在 或 是空层 → 从当前层复制
  const isEmpty = !st || !(st.segments && st.segments.length);
  if (isEmpty && String(target) !== '1') {
    const srcSnap = zhSnapshot();
    // 长度不继承（楼上没法实测 1 层的长度，要重新量）
    let copied = (srcSnap.segments || [])
      .filter((sg) => !sg.sizhiDim && !sg.neighborWall)
      .map((sg) => ({ ...sg, a: { ...sg.a }, b: { ...sg.b }, len: null }));
    const isRoof = String(target) === 'roof';
    if (isRoof) {
      // 天面：去掉内部线（adj 为 ++ 的），只留轮廓
      copied = copied.filter((sg) => sg.adj !== '++');
    }
    // 自动补内部一横一竖（内宽/内长），前提不是天面、且源层没有内部线
    try {
      const base = copied.filter((sg) => !sg.balcony && !sg.stair && !sg.neighborWall && !sg.sizhiDim);
      if (!isRoof && base.length >= 3) {
        const bx = zhBBox(base);
        // 内部线特征：横穿整个建筑（长度接近跨度），且不贴 bbox 边
        const inner = (sg) => {
          const mx = (sg.a.x + sg.b.x) / 2, my = (sg.a.y + sg.b.y) / 2;
          const onEdge = Math.abs(mx - bx.minx) < 2 || Math.abs(mx - bx.maxx) < 2 ||
                         Math.abs(my - bx.miny) < 2 || Math.abs(my - bx.maxy) < 2;
          if (onEdge) return false;
          const len = Math.hypot(sg.b.x - sg.a.x, sg.b.y - sg.a.y);
          const horiz = Math.abs(sg.a.y - sg.b.y) < 1;
          const span = horiz ? (bx.maxx - bx.minx) : (bx.maxy - bx.miny);
          return len > span * 0.8;   // 缺角短边不算内部线
        };
        const hasInner = copied.some(inner);
        if (!hasInner) {
          copied.push({
            a: { x: bx.minx + 40, y: bx.cy }, b: { x: bx.maxx - 40, y: bx.cy },
            len: null, adj: '++', thickCm: null,
          });
          copied.push({
            a: { x: bx.cx, y: bx.miny + 40 }, b: { x: bx.cx, y: bx.maxy - 40 },
            len: null, adj: '++', thickCm: null,
          });
        }
      }
    } catch (e) { console.warn('补内部线失败', e); }
    st = {
      segments: copied,
      notes: [], doors: [], sizhi: null, totals: [],
      struct: srcSnap.struct || 'A',
    };
    const key = shareFloor2 ? 2 : target;
    S.floors[key] = st;
    if (String(key) === '2') {
      for (let i = 3; i <= (S.floorCount || 1); i++) S.floors[i] = st;
    }
    S.floorIdx = target;
    zhApplySnap(st);
    zhUpdateFloorSel();
    updateModeBars();
    hooks.render(); hooks.refreshList();
    hooks.setStatus('已从当前层复制轮廓到 ' + (target === 'roof' ? '天面' : target + ' 层'));
    return;
  }
  if (!st) {
    if (target === 'roof') {
      // 天面 = 最高层轮廓复制（去掉内部线）
      const topKey = S.floorCount;
      const topData = S.floors[topKey] || S.floors[2] || null;
      const segs = (topData ? topData.segments : S.segments)
        .filter(sg => !(sg.adj === '++'));
      st = { segments: segs.map(sg => ({ a: { ...sg.a }, b: { ...sg.b }, len: null, adj: '+0+0' })), notes: [], doors: [], sizhi: null, totals: [], struct: 'A' };
    } else {
      st = zhSnapshot();
    }
    S.floors[target] = st;
  }
  S.floorIdx = target;
  zhApplySnap(st);
  // 回一层：恢复四至邻墙等派生线段
  if (String(target) === '1' && S.sizhi) rebuildSizhiDims();
  zhUpdateFloorSel();
  updateModeBars();
  hooks.render(); hooks.refreshList();
  hooks.setStatus(target === 'roof' ? '天面层（暂按一层图形显示）' : ('当前编辑 ' + target + ' 层'));
}

function zhSetFloors(count) {
  const S = hooks.getState();
  const n = Math.max(1, Math.min(30, parseInt(count, 10) || 1));
  S.floorCount = n;
  S.floors = S.floors || {};
  // 一层快照：以当前一层为准
  if (S.floorIdx !== 1) zhSwitchFloor(1);
  S.floors[1] = zhSnapshot();
  const f1 = S.floors[1];
  // 二层 = 一层轮廓 + 内部长
  const upper = zhMakeUpperFloor(f1.segments);
  S.floors[2] = { segments: upper, notes: [], doors: [], sizhi: null, totals: [], struct: 'A' };
  // 三层及以上共用二层数组（改二层自动同步）
  for (let i = 3; i <= n; i++) S.floors[i] = S.floors[2];
  // 天面：最高层轮廓快照（去掉内部线 adj=++）
  const topData = S.floors[n] || S.floors[2] || f1;
  S.floors['roof'] = {
    segments: (topData.segments || [])
      .filter(sg => sg.adj !== '++')
      .map(sg => ({ a: { ...sg.a }, b: { ...sg.b }, len: null, adj: '+0+0' })),
    notes: [], doors: [], sizhi: null, totals: [], struct: 'A',
  };
  zhUpdateFloorSel();
  hooks.setStatus('共 ' + n + ' 层 + 天面；二层起图形与一层一致，内部长默认 ++');
}
function zhInitFloors() {
  const S = hooks.getState();
  S.floorCount = 1;
  S.floorIdx = 1;
  S.floors = { 1: zhSnapshot() };
  S.floors['roof'] = {
    segments: S.segments.map(sg => ({ a: { ...sg.a }, b: { ...sg.b }, len: null, adj: '+0+0' })),
    notes: [], doors: [], sizhi: null, totals: [],
  };
  zhUpdateFloorSel();
}

const _flBtn = document.getElementById('btnZhFloors');
if (_flBtn) _flBtn.onclick = () => {
  const S = hooks.getState();
  const v = prompt('总层数（含一层，1~30）', String(S.floorCount || 1));
  if (v == null) return;
  zhSetFloors(v);
};
const _flSel = document.getElementById('zhFloorSel');
if (_flSel) _flSel.onchange = () => zhSwitchFloor(_flSel.value);
const _blockCopyOk = document.getElementById('blockCopyOk');
if (_blockCopyOk) _blockCopyOk.onclick = () => zhBlockCopyApply();
const _blockCopyCancel = document.getElementById('blockCopyCancel');
if (_blockCopyCancel) _blockCopyCancel.onclick = () => document.getElementById('blockCopyModal').classList.remove('open');
const _syncBtn = document.getElementById('btnZhSync');
if (_syncBtn) _syncBtn.onclick = () => zhSyncOpen();
const _syncOk = document.getElementById('syncOk');
if (_syncOk) _syncOk.onclick = () => zhSyncApply();
const _syncCancel = document.getElementById('syncCancel');
if (_syncCancel) _syncCancel.onclick = () => zhSyncClose();
const _stSel2 = document.getElementById('zhStruct');
if (_stSel2) {
  _stSel2.onchange = () => {
    const S = hooks.getState();
    S.curStruct = _stSel2.value || 'A';
    S.floors = S.floors || {};
    const k = S.floorIdx;
    const key = (typeof k === 'number' && k >= 3) ? 2 : k;
    if (S.floors[key]) S.floors[key].struct = S.curStruct;
    hooks.setStatus('本层结构：' + S.curStruct);
  };
}
function rebuildSizhiDims() {
  const S = hooks.getState();
  S.segments = S.segments.filter(sg => !sg.sizhiDim && !sg.neighborWall);
  if (!S.sizhi) return;
  const baseSegs = S.segments.filter(sg => !sg.stair && !sg.balcony);
  if (!baseSegs.length) return;
  let minx = Infinity, miny = Infinity, maxx = -Infinity, maxy = -Infinity;
  baseSegs.forEach(sg => [sg.a, sg.b].forEach(p => {
    minx = Math.min(minx, p.x); maxx = Math.max(maxx, p.x);
    miny = Math.min(miny, p.y); maxy = Math.max(maxy, p.y);
  }));
  const cx = (minx + maxx) / 2, cy = (miny + maxy) / 2;
  const far = 250;
  const sides = ['up', 'right', 'down', 'left'];
  // 邻墙（可点选起点画梯屋，但不测长、不分割）
  sides.forEach(side => {
    const it = S.sizhi[side];
    if (!it || !it.adj || !it.adj.on) return;
    let a, b;
    if (side === 'up') { a = { x: minx, y: miny - far }; b = { x: maxx, y: miny - far }; }
    else if (side === 'down') { a = { x: minx, y: maxy + far }; b = { x: maxx, y: maxy + far }; }
    else if (side === 'left') { a = { x: minx - far, y: miny }; b = { x: minx - far, y: maxy }; }
    else { a = { x: maxx + far, y: miny }; b = { x: maxx + far, y: maxy }; }
    S.segments.push({ a, b, len: null, adj: '', neighborWall: true, neighborSide: side });
  });
  sides.forEach(side => {
    const it = S.sizhi[side];
    if (!it || !it.adj || !it.adj.on) return;
    const margin = 50;
    let a, b;
    // 相对右手侧：从屋外看向建筑时的右手端
    if (side === 'up') { const x = maxx - margin; a = { x, y: miny }; b = { x, y: miny - far }; }
    else if (side === 'down') { const x = minx + margin; a = { x, y: maxy }; b = { x, y: maxy + far }; }
    else if (side === 'left') { const y = miny + margin; a = { x: minx, y }; b = { x: minx - far, y }; }
    else { const y = maxy - margin; a = { x: maxx, y }; b = { x: maxx + far, y }; }
    S.segments.push({ a, b, len: null, adj: '', sizhiDim: side });
  });
}

const SZ_SIDES = ['up', 'right', 'down', 'left'];
const SZ_IDS = { up: ['szUp', 'szAdjU', 'szDoorU', 'szHintUp'], right: ['szRight', 'szAdjR', 'szDoorR', 'szHintR'], down: ['szDown', 'szAdjD', 'szDoorD', 'szHintDown'], left: ['szLeft', 'szAdjL', 'szDoorL', 'szHintL'] };
function szCardinal() {
  const S = hooks.getState();
  const north = (typeof S.north === 'number') ? S.north : 0;
  const CARD = { '北': 0, '东': 90, '南': 180, '西': 270 };
  const names = ['北', '东', '南', '西'];
  const bear = { up: north, right: north + 90, down: north + 180, left: north + 270 };
  const out = {};
  SZ_SIDES.forEach(side => {
    const b = ((bear[side] % 360) + 360) % 360;
    let best = '北', bd = 999;
    names.forEach(n => {
      const c = CARD[n];
      let d = Math.abs(((b - c) % 360 + 360) % 360);
      d = Math.min(d, 360 - d);
      if (d < bd) { bd = d; best = n; }
    });
    out[side] = best;
  });
  return out;
}
function szSetAdj(btn, on) {
  if (!btn) return;
  btn.dataset.on = on ? '1' : '0';
  btn.textContent = on ? '有邻建' : '无邻建';
  btn.classList.toggle('on', !!on);
}
const _nbrSave = document.getElementById('nbrSave');
if (_nbrSave) _nbrSave.onclick = () => {
  const S = hooks.getState();
  if (!window.__nbrEditing) return;
  const it = S.sizhi[window.__nbrEditing.side];
  if (!it || !it.adj) return;
  it.adj.labels = it.adj.labels || [];
  it.adj.labels[window.__nbrEditing.idx] = {
    door: (document.getElementById('nbrDoor').value || '').trim(),
    struct: document.getElementById('nbrStruct').value || '',
    floors: (document.getElementById('nbrFloors').value || '').trim(),
  };
  document.getElementById('nbrModal').classList.remove('open');
  window.__nbrEditing = null;
  hooks.render(); hooks.refreshList();
  hooks.setStatus('邻墙信息已保存');
};
const _nbrDel = document.getElementById('nbrDel');
if (_nbrDel) _nbrDel.onclick = () => {
  const S = hooks.getState();
  if (!window.__nbrEditing) return;
  const it = S.sizhi[window.__nbrEditing.side];
  if (it && it.adj && it.adj.labels) it.adj.labels[window.__nbrEditing.idx] = { door: '', struct: '', floors: '' };
  document.getElementById('nbrModal').classList.remove('open');
  window.__nbrEditing = null;
  hooks.render(); hooks.refreshList();
  hooks.setStatus('已清空该处邻墙信息');
};
const _nbrClose = document.getElementById('nbrClose');
if (_nbrClose) _nbrClose.onclick = () => { document.getElementById('nbrModal').classList.remove('open'); window.__nbrEditing = null; };
const _szBtn = document.getElementById('btnZhSizhi');
if (_szBtn) _szBtn.onclick = () => {
  if (String(hooks.getState().floorIdx) !== '1') { hooks.setStatus('四至只在一层设置（当前 ' + hooks.getState().floorIdx + ' 层）'); return; }
  const S = hooks.getState();
  if (!S.segments.length) { hooks.setStatus('先建好宅基地形状'); return; }
  const cur = S.sizhi || {};
  const cards = szCardinal();
  SZ_SIDES.forEach(side => {
    const [inp, adjBtn, doorInp, hint] = SZ_IDS[side].map(id => document.getElementById(id));
    const item = cur[side] || {};
    if (inp) inp.value = item.text || '巷';
    if (hint) hint.textContent = '（' + cards[side] + '）';
    const adj = item.adj || {};
    szSetAdj(adjBtn, adj.on);
    if (doorInp) { doorInp.style.display = adj.on ? '' : 'none'; doorInp.value = adj.door || ''; }
    const K = { up: 'U', right: 'R', down: 'D', left: 'L' }[side];
    const si = document.getElementById('szStruct' + K);
    if (si) { si.style.display = adj.on ? '' : 'none'; si.value = adj.struct || ''; }
    const fi = document.getElementById('szFloors' + K);
    if (fi) { fi.style.display = adj.on ? '' : 'none'; fi.value = adj.floors || ''; }
  });
  document.getElementById('sizhiModal').classList.add('open');
};
SZ_SIDES.forEach(side => {
  const [, adjId, doorId] = SZ_IDS[side];
  const b = document.getElementById(adjId);
  if (b) b.onclick = () => {
    const on = b.dataset.on !== '1';
    szSetAdj(b, on);
    const di = document.getElementById(doorId);
    if (di) di.style.display = on ? '' : 'none';
    const K = { up: 'U', right: 'R', down: 'D', left: 'L' }[side];
    const si = document.getElementById('szStruct' + K);
    if (si) si.style.display = on ? '' : 'none';
    const fi = document.getElementById('szFloors' + K);
    if (fi) fi.style.display = on ? '' : 'none';
  };
});
const _szSave = document.getElementById('szSave');
if (_szSave) _szSave.onclick = () => {
  const S = hooks.getState();
  const next = {};
  SZ_SIDES.forEach(side => {
    const [inp, adjBtn, doorInp] = SZ_IDS[side].map(id => document.getElementById(id));
    next[side] = {
      text: (inp ? inp.value.trim() : '') || '巷',
      adj: {
      on: adjBtn && adjBtn.dataset.on === '1',
      door: doorInp ? (doorInp.value || '').trim() : '',
      struct: (document.getElementById('szStruct' + ({ up: 'U', right: 'R', down: 'D', left: 'L' }[side])) || {}).value || '',
      floors: (document.getElementById('szFloors' + ({ up: 'U', right: 'R', down: 'D', left: 'L' }[side])) || {}).value || '',
    },
    };
  });
  SZ_SIDES.forEach(side => {
    const prev = (S.sizhi && S.sizhi[side] && S.sizhi[side].adj) ? S.sizhi[side].adj.labels : null;
    const a = next[side].adj;
    a.labels = prev && prev.length ? prev : [
      { door: a.door || '', struct: a.struct || '', floors: a.floors || '' },
    ];
    if (a.labels[0]) {
      a.labels[0].door = a.door || '';
      a.labels[0].struct = a.struct || '';
      a.labels[0].floors = a.floors || '';
    }
  });
  S.sizhi = next;
  rebuildSizhiDims();
  document.getElementById('sizhiModal').classList.remove('open');
  hooks.render(); hooks.refreshList();
  hooks.setStatus('已生成四至（按图面上/右/下/左）');
};
const _szClear = document.getElementById('szClear');
if (_szClear) _szClear.onclick = () => {
  const S0 = hooks.getState();
  S0.sizhi = null;
  S0.segments = S0.segments.filter(sg => !sg.sizhiDim && !sg.neighborWall);
  document.getElementById('sizhiModal').classList.remove('open');
  hooks.render(); hooks.refreshList();
  hooks.setStatus('已清除四至');
};
const _szClose = document.getElementById('szClose');
if (_szClose) _szClose.onclick = () => document.getElementById('sizhiModal').classList.remove('open');
const _zhUndo = document.getElementById('btnZhUndo');
if (_zhUndo) _zhUndo.onclick = () => {
  if (window.INT && window.INT.undo) window.INT.undo();
};
const _stairBtn = document.getElementById('btnZhStair');
if (_stairBtn) _stairBtn.onclick = () => {
  const S = hooks.getState();
  if (!S.segments.length) { hooks.setStatus('还没有图形'); return; }
  const floor = String(S.floorIdx);
  const hasAdj = (function () {
    if (!S.sizhi) return false;
    return ['up', 'right', 'down', 'left'].some(side => S.sizhi[side] && S.sizhi[side].adj && S.sizhi[side].adj.on);
  })();
  if (floor === 'roof') {
    S.mode = 'stairhouse';
    S.stairStart = null; S.stairPrev = null;
    hooks.setStatus('梯屋：先点墙线上一点（50px 内）');
    return;
  }
  if (floor === '1') {
    if (!hasAdj) { hooks.setStatus('一层没有邻墙：先到四至里开启邻建，或切到天面画梯屋'); return; }
    S.mode = 'stairhouse';
    S.stairStart = null; S.stairPrev = null;
    hooks.setStatus('梯屋（一层邻墙）：先点邻墙或墙线上一点');
    return;
  }
  hooks.setStatus('梯屋只能在一层（邻墙）或天面使用');
};
const _balBtn = document.getElementById('btnZhBalcony');
if (_balBtn) _balBtn.onclick = () => {
  const S = hooks.getState();
  if (!S.segments.length) { hooks.setStatus('先建好宅基地轮廓'); return; }
  S.balconyStart = null;
  S.balconyPrev = null;
  S.balconyGid = null;
  S.mode = 'balcony';
  hooks.setStatus('阳台：点外墙上的起点');
};
const _doorBtn = document.getElementById('btnZhDoor');
if (_doorBtn) _doorBtn.onclick = () => {
  if (String(hooks.getState().floorIdx) !== '1') { hooks.setStatus('门牌只在一层设置（当前 ' + hooks.getState().floorIdx + ' 层）'); return; }
  const S = hooks.getState();
  if (!S.houseNo) { zhOpenInit(); return; }
  S.doorPending = String(S.houseNo);
  S.mode = 'door';
  hooks.setStatus('门牌 #' + S.houseNo + '：在图形上方点一个位置');
};
const _cmpBtn = document.getElementById('btnCompass');
if (_cmpBtn) _cmpBtn.onclick = compassOpen;
const _cmpSave = document.getElementById('compassSave');
if (_cmpSave) _cmpSave.onclick = compassSave;
const _cmpFlip = document.getElementById('compassFlip');
if (_cmpFlip) _cmpFlip.onclick = () => { window.__compassFlip = !window.__compassFlip; };
const _cmpClose = document.getElementById('compassClose');
if (_cmpClose) _cmpClose.onclick = () => document.getElementById('compassModal').classList.remove('open');
try { bindZhBar(); } catch (e) {}
function edgeMathAngle(sg) {
  const dx = sg.b.x - sg.a.x, dy = sg.b.y - sg.a.y;
  return Math.atan2(-dy, dx) * 180 / Math.PI;   // 数学角（y 向上）
}

function compassCompute() {
  const S = hooks.getState();
  const sel = S.selected && S.selected.kind === 'seg' ? S.selected.idx : 0;
  const sg = S.segments[sel];
  if (!sg) return null;
  const H = (window.COMPASS.heading + 360) % 360;

  // 图形质心（图纸坐标），用于判断参考边的“室内”一侧
  let cx = 0, cy = 0, np = 0;
  S.segments.forEach(s => { cx += s.a.x + s.b.x; cy += s.a.y + s.b.y; np += 2; });
  cx /= Math.max(1, np); cy /= Math.max(1, np);

  const mx = (sg.a.x + sg.b.x) / 2, my = (sg.a.y + sg.b.y) / 2;
  const ux = sg.b.x - sg.a.x, uy = sg.b.y - sg.a.y;
  const L = Math.hypot(ux, uy) || 1;
  // 数学坐标下的单位切向
  const mu = { x: ux / L, y: -uy / L };
  const n1 = { x: -mu.y, y: mu.x };
  const toC = { x: cx - mx, y: -(cy - my) };  // 指向质心（数学坐标）
  const n = (n1.x * toC.x + n1.y * toC.y) >= 0 ? n1 : { x: -n1.x, y: -n1.y };
  const phiN = Math.atan2(n.y, n.x) * 180 / Math.PI;   // 室内法线数学角

  // 约定：左长边贴外墙、屋外、屏幕朝上 → 实际室内法线方位 = H - 90
  // 推导：北向角 N = H - 180 + φn
  const north = ((H - 180 + phiN) % 360 + 360) % 360;
  return { H, phiN, north, sel };
}

function compassOpen() {
  const m = document.getElementById('compassModal');
  if (!m) return;
  const S = hooks.getState();
  const sel = S.selected && S.selected.kind === 'seg' ? S.selected.idx : 0;
  const sg = S.segments[sel];
  document.getElementById('compassRef').textContent = sg ? ('段' + (sel + 1)) : '未选（默认段1）';
  m.classList.add('open');
  if (window.COMPASS) window.COMPASS.start((st) => {
    const hd = document.getElementById('compassHeading');
    const stt = document.getElementById('compassStatus');
    hd.textContent = st.heading.toFixed(1) + '°';
    const spread = st.spread;
    stt.textContent = spread == null ? '采样中…' : (spread < 3 ? '稳定' : (spread < 8 ? '轻微抖动' : '跳动大：请 8 字校准或远离金属'));
    const r = compassCompute();
    if (r) document.getElementById('compassNorth').textContent = r.north.toFixed(1) + '°';
  });
  if (window.COMPASS && !window.COMPASS.ready) {
    document.getElementById('compassStatus').textContent = '等待传感器…（请保持平板水平）';
  }
}

function compassSave() {
  const S = hooks.getState();
  const r = compassCompute();
  if (!r) { hooks.setStatus('先选中一条参考边'); return; }
  S.north = r.north;
  document.getElementById('compassModal').classList.remove('open');
  hooks.render(); hooks.refreshList();
  hooks.setStatus('北向角已设为 ' + r.north.toFixed(1) + '°（左长边贴外墙·屋外约定）');
}

function toHandDraw(from) {
  const S = hooks.getState();
  S.app = 'sketch';
  S.zhDrawing = false;
  S.mode = 'select';
  ensureA4();
  const sel = document.getElementById('appModeSel');
  if (sel) sel.value = 'sketch';
  updateModeBars();
  hooks.render(); hooks.refreshList();
  hooks.setStatus(from + '已转手绘：可点选/拖动端点/加线/分割/点注/平差');
}
['btnFcToDraw', 'btnJgToDraw'].forEach(id => {
  const b = document.getElementById(id);
  if (b) b.onclick = () => toHandDraw(id === 'btnFcToDraw' ? '附图识别' : '竣工图');
});
document.getElementById('uoClear').onclick = () => {
  S().lengths = []; S().uoCands = []; S().uoCandIdx = -1;
  renderUnordered(); renderUoCands(); drawUoPreview(); hooks.setStatus('已清空无序长度');
};



  
// ================= 轮廓同步 =================
// 把当前层的墙线（不含阳台/梯屋/邻墙/四至派生线）复制到其他层
function zhSyncOpen() {
  const S = hooks.getState();
  // 同步只用于手绘修正异形轮廓；普通形状/测量不允许跨层覆盖
  if (S.app !== 'zh' || !S.zhDrawing) {
    hooks.setStatus('同步仅在宅基地「转手绘」时可用（用于修正异形轮廓）');
    return;
  }
  const n = S.floorCount || 1;
  const cur = String(S.floorIdx);
  const box = document.getElementById('syncTargets');
  const hint = document.getElementById('syncHint');
  const m = document.getElementById('syncModal');
  if (!box || !m) return;

  const items = [];
  for (let i = 1; i <= n; i++) {
    if (String(i) === cur) continue;
    items.push({ key: String(i), label: i + ' 层' });
  }
  items.push({ key: 'roof', label: '天面' });

  if (!items.length) {
    hooks.setStatus('没有可同步的目标层');
    return;
  }

  box.innerHTML = items.map((it) =>
    '<label data-k="' + it.key + '"><input type="checkbox" value="' + it.key + '" checked>' + it.label + '</label>'
  ).join('');
  Array.from(box.querySelectorAll('label')).forEach((lb) => {
    const cb = lb.querySelector('input');
    lb.classList.toggle('on', cb.checked);
    cb.onchange = () => lb.classList.toggle('on', cb.checked);
  });

  if (hint) {
    const segs = (S.segments || []).filter((sg) => !sg.balcony && !sg.stair && !sg.neighborWall && !sg.sizhiDim);
    hint.textContent = '本层 ' + segs.length + ' 条墙线将覆盖到选中层；目标层的阳台/梯屋保留不动。';
  }

  m.classList.add('open');
}

function zhSyncClose() {
  const m = document.getElementById('syncModal');
  if (m) m.classList.remove('open');
}

function zhSyncApply() {
  const S = hooks.getState();
  const box = document.getElementById('syncTargets');
  if (!box) return;
  const rawTargets = Array.from(box.querySelectorAll('input:checked')).map((c) => c.value);
  if (!rawTargets.length) { hooks.setStatus('没有选中目标层'); return; }
  // 3 层及以上与 2 层共用数据：把目标归一到 2 层并去重
  const targets = [];
  rawTargets.forEach((t) => {
    let k = t;
    if (t !== 'roof') {
      const n = parseInt(t, 10);
      if (n >= 3) k = '2';
    }
    if (!targets.includes(k)) targets.push(k);
  });

  const srcSegs = (S.segments || [])
    .filter((sg) => !sg.balcony && !sg.stair && !sg.neighborWall && !sg.sizhiDim)
    .map((sg) => ({ a: { ...sg.a }, b: { ...sg.b }, len: sg.len, adj: sg.adj, noMeasure: sg.noMeasure }));

  if (!srcSegs.length) { hooks.setStatus('本层没有可同步的墙线'); return; }

  S.floors = S.floors || {};
  let done = 0, balcWarn = 0;

  targets.forEach((key) => {
    const old = S.floors[key] || {};
    // 保留：阳台、梯屋（各层自己的）；邻墙/四至派生线只在 1 层保留
    const keep = (old.segments || []).filter((sg) => {
      if (sg.neighborWall || sg.sizhiDim) return String(key) === '1';
      return sg.balcony || sg.stair;
    });
    const merged = srcSegs.map((sg) => ({ ...sg, a: { ...sg.a }, b: { ...sg.b } })).concat(keep);
    // 2 层：同步轮廓后若没有内部尺寸线，补回内宽/内长（++，待实测）
    if (String(key) === '2' && !merged.some((sg) => sg.adj === '++')) {
      const ob = zhBBox(merged.filter((sg) => !sg.balcony && !sg.stair));
      if (isFinite(ob.minx) && ob.maxx > ob.minx && ob.maxy > ob.miny) {
        merged.push({ a: { x: ob.minx + 40, y: ob.cy }, b: { x: ob.maxx - 40, y: ob.cy }, len: null, adj: '++', thickCm: null });
        merged.push({ a: { x: ob.cx, y: ob.miny + 40 }, b: { x: ob.cx, y: ob.maxy - 40 }, len: null, adj: '++', thickCm: null });
      }
    }
    S.floors[key] = {
      segments: merged,
      notes: old.notes || [],
      doors: old.doors || [],
      // 四至只在一层（同步到一层保留其原有四至，其他层清空）
      sizhi: String(key) === '1' ? (old.sizhi || null) : null,
      totals: old.totals || [],
      struct: old.struct || 'A',
    };
    // 写的是 2 层 → 3 层及以上重新指向同一份
    if (String(key) === '2') {
      for (let i = 3; i <= (S.floorCount || 1); i++) S.floors[i] = S.floors[2];
    }
    // 检查保留下来的阳台是否还贴着墙
    const walls = srcSegs;
    keep.forEach((sg) => {
      if (!sg.balcony) return;
      [sg.a, sg.b].forEach((pt) => {
        let best = Infinity;
        walls.forEach((w) => {
          const dx = w.b.x - w.a.x, dy = w.b.y - w.a.y;
          const L2 = dx * dx + dy * dy || 1;
          let t = ((pt.x - w.a.x) * dx + (pt.y - w.a.y) * dy) / L2;
          t = Math.max(0, Math.min(1, t));
          const qx = w.a.x + dx * t, qy = w.a.y + dy * t;
          best = Math.min(best, Math.hypot(pt.x - qx, pt.y - qy));
        });
        if (best > 6) { sg.syncWarn = true; balcWarn++; }
      });
    });
    done++;
  });

  // 如果同步的是当前层之外，当前层不变；刷新显示
  zhUpdateFloorSel && zhUpdateFloorSel();
  hooks.render(); hooks.refreshList();
  zhSyncClose();

  if (balcWarn) {
    hooks.setStatus('已同步 ' + done + ' 层；有 ' + balcWarn + ' 个阳台端点可能失效，请检查');
  } else {
    hooks.setStatus('已同步到 ' + done + ' 层');
  }
}

// ================= 区块复制到层（阳台 / 梯屋）=================
let blockCopySel = null;

// 目标层墙线在点 pt 处断开（复制阳台/梯屋到目标层时接上端点）
function splitFloorWallAt(segments, pt) {
  const tol = 8;
  for (let i = 0; i < segments.length; i++) {
    const sg = segments[i];
    if (sg.balcony || sg.stair || sg.neighborWall || sg.sizhiDim || sg.noMeasure) continue;
    if (sg.adj === '++') continue;
    const ax = sg.a.x, ay = sg.a.y, bx = sg.b.x, by = sg.b.y;
    const dx = bx - ax, dy = by - ay;
    const L2 = dx * dx + dy * dy || 1;
    let tt = ((pt.x - ax) * dx + (pt.y - ay) * dy) / L2;
    if (tt <= 0.02 || tt >= 0.98) continue;
    const q = { x: ax + dx * tt, y: ay + dy * tt };
    if (Math.hypot(pt.x - q.x, pt.y - q.y) > tol) continue;
    const dadj = sg.adj || '+0+0';
    segments.splice(i, 1,
      { a: { ...sg.a }, b: { ...q }, len: null, adj: dadj },
      { a: { ...q }, b: { ...sg.b }, len: null, adj: dadj });
    return true;
  }
  return false;
}

function blockCopyTargets() {
  const S = hooks.getState();
  const cur = String(S.floorIdx);
  const n = S.floorCount || 1;
  const items = [];
  for (let i = 1; i <= n; i++) {
    const key = String(i);
    const disabled = (key === cur);
    items.push({
      key: key,
      label: i + ' 层' + (disabled ? '（本层）' : ''),
      disabled: disabled,
    });
  }
  if (cur !== 'roof') {
    items.push({ key: 'roof', label: '天面', disabled: false });
  }
  return items;
}

function zhBlockCopyOpen() {
  const S = hooks.getState();
  const sel = S.blockSel;
  if (!sel) { hooks.setStatus('先在区块模式选中阳台或梯屋'); return; }
  blockCopySel = { type: sel.type, id: sel.id };
  let typeName = sel.type === 'balcony' ? '阳台' : '梯屋';
  if (sel.type === 'balcony') {
    const g0 = (S.segments || []).find((x) => x.balcony && (x.balconyId || 'g') === sel.id);
    if (g0 && g0.balconyKind) typeName = g0.balconyKind;
  }
  const items = blockCopyTargets();
  const box = document.getElementById('blockCopyTargets');
  const m = document.getElementById('blockCopyModal');
  if (!box || !m) return;
  if (!items.length) { hooks.setStatus('没有可复制到的目标层'); return; }
  box.innerHTML = items.map((it) =>
    '<label data-k="' + it.key + '"' + (it.disabled ? ' class="off"' : '') + '>' +
    '<input type="checkbox" value="' + it.key + '"' +
    (it.disabled ? ' disabled' : ' checked') + '>' + it.label + '</label>'
  ).join('');
  Array.from(box.querySelectorAll('label')).forEach((lb) => {
    const cb = lb.querySelector('input');
    if (!cb.disabled) lb.classList.toggle('on', cb.checked);
    cb.onchange = () => lb.classList.toggle('on', cb.checked);
  });
  const title = document.getElementById('blockCopyTitle');
  if (title) title.textContent = '把' + typeName + '复制到';
  const hint = document.getElementById('blockCopyHint');
  if (hint) hint.textContent = '整组折线一起复制（带长度）；目标层已有的' + typeName + '会被覆盖。3 层及以上与 2 层共用数据，复制到 2 层即同时生效。';
  m.classList.add('open');
}

function zhBlockCopyApply() {
  const S = hooks.getState();
  if (!blockCopySel) { hooks.setStatus('先选中区块'); return; }
  const box = document.getElementById('blockCopyTargets');
  if (!box) return;
  const raw = Array.from(box.querySelectorAll('input:checked')).map((c) => c.value);
  if (!raw.length) { hooks.setStatus('没有选中目标层'); return; }
  const curKey = String(S.floorIdx) === 'roof' ? 'roof' : String(parseInt(S.floorIdx, 10) >= 3 ? 2 : parseInt(S.floorIdx, 10));
  const targets = [];
  raw.forEach((t) => {
    let k = t;
    if (t !== 'roof') {
      const n = parseInt(t, 10);
      if (n >= 3) k = '2';
    }
    // 本层 / 与 2 层共用的目标层（当前就在 2 层或 3+ 层时）跳过
    if (String(k) !== curKey && !targets.includes(k)) targets.push(k);
  });
  if (!targets.length) {
    const shares = raw.some((t) => t !== 'roof' && parseInt(t, 10) >= 3);
    hooks.setStatus(shares ? '3 层及以上与 2 层共用数据，已同步，无需复制' : '没有可复制到的目标层');
    return;
  }
  const type = blockCopySel.type;
  const srcId = blockCopySel.id;
  const srcSegs = (S.segments || []).filter((sg) =>
    type === 'balcony' ? (sg.balcony && (sg.balconyId || 'g') === srcId) : (sg.stair && sg.stairId === srcId));
  if (!srcSegs.length) { hooks.setStatus('源区块已不存在'); return; }
  let typeName = type === 'balcony' ? '阳台' : '梯屋';
  if (type === 'balcony' && srcSegs[0].balconyKind) typeName = srcSegs[0].balconyKind;

  let done = 0, skipped = [];
  targets.forEach((key) => {
    const old = S.floors[key] || { segments: [], notes: [], doors: [], sizhi: null, totals: [], struct: 'A' };
    old.segments = old.segments || [];
    const base = old.segments.filter((sg) => !sg.balcony && !sg.stair && !sg.sizhiDim && !sg.neighborWall && sg.adj !== '++');
    if (base.length < 3) { skipped.push(key === 'roof' ? '天面' : key + ' 层'); return; }

    // 目标层外形先按源端点断墙，保证接上
    srcSegs.forEach((sg) => {
      splitFloorWallAt(old.segments, sg.a);
      splitFloorWallAt(old.segments, sg.b);
    });
    // 覆盖：先删掉目标层同类块
    if (type === 'balcony') {
      old.segments = old.segments.filter((sg) => !sg.balcony);
    } else {
      old.segments = old.segments.filter((sg) => !(sg.stair && !sg.neighborStair));
    }
    // 生成新 id，拷贝折线
    const newId = (type === 'balcony' ? 'balc' : 'st') + Date.now() + Math.floor(Math.random() * 1000);
    srcSegs.forEach((sg) => {
      const c = { ...sg, a: { ...sg.a }, b: { ...sg.b } };
      delete c.draft;
      if (type === 'balcony') c.balconyId = newId; else c.stairId = newId;
      old.segments.push(c);
    });
    S.floors[key] = old;
    if (String(key) === '2') {
      for (let i = 3; i <= (S.floorCount || 1); i++) S.floors[i] = S.floors[2];
    }
    done++;
  });

  document.getElementById('blockCopyModal').classList.remove('open');
  blockCopySel = null;
  zhUpdateFloorSel();
  hooks.render(); hooks.refreshList();
  let msg = '已把' + typeName + '复制到 ' + done + ' 层';
  if (skipped.length) msg += '；跳过（无轮廓）：' + skipped.join('、');
  hooks.setStatus(msg);
}

window.UOR = {
    init(h) { hooks = h; },
    renderUnordered,
    uoMatch,
    setApp,
    updateModeBars,
    zhSetFloors: (n) => zhSetFloors(n),
    updatePickModeBtn,
    zhSyncOpen, zhSyncClose, zhSyncApply,
    zhBlockCopyOpen, zhBlockCopyApply,
    zhUpdateFloorSel,
    rebuildSizhiDims: () => rebuildSizhiDims(),
    zhSwitchFloor: (k) => zhSwitchFloor(k),
    drawUoPreview,
  };
})();
