/* 工程列表与切换（模块化）
   依赖：STORE（存储）、PKG（打包）、WS（状态）
   对外：window.PROJ
*/
(function () {
  'use strict';

  let currentId = null;
  let currentName = '';
  let saveTimer = null;
  let dirty = false;

  const $ = (id) => document.getElementById(id);

  function setStatus(t) {
    if (window.WS && window.WS.setStatus) window.WS.setStatus(t);
  }

  // ---------- 切换：保存当前 -> 加载目标 ----------
  async function flush() {
    if (!currentId) return;
    const data = window.STORE.snapshot();
    await window.STORE.saveProject(currentId, data);
    dirty = false;
  }

  function scheduleSave() {
    if (!currentId) return;
    dirty = true;
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      flush().catch((e) => console.warn('自动保存失败', e));
    }, 1500);
  }

  function applyProject(data) {
    const S = window.WS.S;
    const meta = data.meta || {};
    S.floors = data.floors || {};
    S.floorCount = meta.floorCount || 1;
    S.floorIdx = meta.floorIdx || 1;
    if (typeof meta.north === 'number') S.north = meta.north;
    if (meta.thick != null) S.thick = meta.thick;
    S.houseNo = meta.houseNo || '';
    S.heights = meta.heights || {};
    S.photoBind = data.photos || { door: null, walls: [], structure: {}, stair: null, thick: null };
    if (meta.app) S.app = meta.app;

    const key = String(S.floorIdx) === 'roof' ? 'roof' : (parseInt(S.floorIdx, 10) || 1);
    const st = S.floors[key] || { segments: [], notes: [], doors: [], sizhi: null, totals: [] };
    S.segments = st.segments || [];
    S.notes = st.notes || [];
    S.doors = st.doors || [];
    S.sizhi = st.sizhi || null;
    S.totals = st.totals || [];
    S.selected = null;
    S.multi = [];
    S.undo = [];

    if (window.WS && window.WS.render) window.WS.render();
    // 只在电脑宽屏下自动适配视图；平板保持 1:1，避免打乱绘制坐标
    try {
      if (window.matchMedia && window.matchMedia('(min-width: 1100px)').matches) {
        if (window.WS && window.WS.fitView) window.WS.fitView();
      }
    } catch (e) {}
    if (window.WS && window.WS.refreshList) window.WS.refreshList();
    // 刷新楼层下拉（先重建选项，再选当前层）
    try {
      if (window.UOR && window.UOR.zhUpdateFloorSel) window.UOR.zhUpdateFloorSel();
    } catch (e) {}
    const fsel = document.getElementById('zhFloorSel');
    if (fsel) fsel.value = String(S.floorIdx);
    if (window.UOR && window.UOR.updateModeBars) { try { window.UOR.updateModeBars(); } catch (e) {} }
  }

  // 清空图面（删除当前工程后调用，避免上一单的图形/四至残留）
  function clearCanvas() {
    const S = window.WS.S;
    S.floors = {};
    S.segments = []; S.notes = []; S.doors = []; S.totals = [];
    S.sizhi = null; S.multi = []; S.undo = []; S.selected = null;
    S.photoBind = { door: null, walls: [], structure: {}, stair: null, thick: null };
    S.houseNo = ''; S.heights = {};
    S.floorCount = 1; S.floorIdx = 1;
    // 清掉绘制中的临时状态（梯屋/阳台链）
    S.stairStart = null; S.stairPrev = null; S.stairGid = null;
    S.stairStartHoriz = null; S.stairUndoBase = null;
    S.balconyStart = null; S.balconyPrev = null; S.balconyGid = null;
    S.pending = null;
    if (window.WS && window.WS.render) window.WS.render();
    if (window.WS && window.WS.refreshList) window.WS.refreshList();
    try {
      if (window.UOR && window.UOR.zhUpdateFloorSel) window.UOR.zhUpdateFloorSel();
      if (window.UOR && window.UOR.updateModeBars) window.UOR.updateModeBars();
    } catch (e) {}
  }

  async function open(id) {
    const rec = await window.STORE.getProject(id);
    if (!rec) { setStatus('工程不存在'); return; }
    if (currentId && currentId !== id) await flush();
    const data = await window.STORE.loadProject(id);
    if (!data) { setStatus('工程数据缺失'); return; }
    setCurrent(id);
    currentName = rec.name;
    applyProject(data);
    updateTitle();
    setStatus('已打开：' + rec.name);
    renderList();
  }

  function setCurrent(id) {
    currentId = id;
    try { localStorage.setItem('waice_lastProject', id); } catch (e) {}
  }

  async function create(name, opts) {
    opts = opts || {};
    if (currentId) await flush();
    const rec = await window.STORE.createProject(name || ('工程' + new Date().getDate()));
    setCurrent(rec.id);
    currentName = rec.name;
    const S = window.WS.S;
    // 继承上一单的墙厚/层数，清空图形与照片
    const keepThick = S.thick;
    const keepFloors = S.floorCount || 1;
    S.floors = {};
    S.segments = []; S.notes = []; S.doors = []; S.totals = [];
    S.sizhi = null; S.multi = []; S.undo = []; S.selected = null;
    S.photoBind = { door: null, walls: [], structure: {}, stair: null, thick: null };
    S.houseNo = opts.houseNo || '';
    S.heights = {};
    S.floorCount = Math.max(1, parseInt(opts.floors, 10) || keepFloors || 1);
    S.floorIdx = 1;
    S.app = opts.mode || 'zh';
    S.curStruct = 'A';
    if (keepThick != null) S.thick = keepThick;
    // 预创建空楼层（列表完整；切层时若为空会自动从下层复制）
    S.floors = {};
    for (let i = 1; i <= S.floorCount; i++) {
      S.floors[i] = { segments: [], notes: [], doors: [], sizhi: null, totals: [], struct: 'A' };
    }
    // 3 层及以上共用 2 层的数据（同一引用）
    for (let i = 3; i <= S.floorCount; i++) S.floors[i] = S.floors[2];
    S.floors['roof'] = { segments: [], notes: [], doors: [], sizhi: null, totals: [], struct: 'A' };
    // 刷新模式工具栏（zhBar 等显隐）+ 楼层下拉
    try {
      if (window.UOR && window.UOR.updateModeBars) window.UOR.updateModeBars();
      if (window.UOR && window.UOR.zhUpdateFloorSel) window.UOR.zhUpdateFloorSel();
      const ms = document.getElementById('appModeSel');
      if (ms) ms.value = S.app || 'zh';
    } catch (e) { console.warn('刷新工具栏失败', e); }
    await window.STORE.saveProject(rec.id, window.STORE.snapshot());
    updateTitle();
    if (window.WS && window.WS.render) window.WS.render();
    if (window.WS && window.WS.refreshList) window.WS.refreshList();
    setStatus('已新建：' + rec.name);
    renderList();
    return rec;
  }

  async function rename(id, newName) {
    const rec = await window.STORE.updateProjectMeta(id, { name: newName });
    if (id === currentId) { currentName = newName; updateTitle(); }
    renderList();
    return rec;
  }

  async function remove(id) {
    const rec = await window.STORE.getProject(id);
    if (!rec) return;
    // 删除前自动导出 zip
    const data = await window.STORE.loadProject(id);
    if (data) {
      try {
        const fname = await window.PKG.exportProject(data, rec.name);
        setStatus('已导出备份：' + fname);
      } catch (e) {
        if (!confirm('备份导出失败，仍然删除？')) return;
      }
    }
    await window.STORE.deleteProject(id);
    if (id === currentId) {
      currentId = null; currentName = '';
      updateTitle();
      clearCanvas();
      const all = await window.STORE.listProjects();
      if (!all.length) { setTimeout(() => { openModal(true); }, 300); }
    }
    renderList();
    setStatus('已删除：' + rec.name);
  }

  async function exportOne(id) {
    const rec = await window.STORE.getProject(id);
    const data = await window.STORE.loadProject(id);
    if (!rec || !data) return null;
    const fname = await window.PKG.exportProject(data, rec.name);
    await window.STORE.updateProjectMeta(id, { exported: true });
    setStatus('已导出：' + fname);
    renderList();
    return fname;
  }

  async function exportSelected(ids) {
    let n = 0;
    const failed = [];
    for (let i = 0; i < ids.length; i++) {
      try {
        await exportOne(ids[i]);
        n++;
      } catch (e) {
        failed.push(ids[i]);
        console.warn('导出失败', ids[i], e);
      }
      // 多文件下载浏览器会拦，逐个间隔一下
      if (i < ids.length - 1) await new Promise((r) => setTimeout(r, 900));
    }
    setStatus('已导出 ' + n + ' 个工程' + (failed.length ? ('，失败 ' + failed.length) : ''));
    if (ids.length > 1) {
      alert('已发起导出 ' + n + ' 个工程。\n\n如果浏览器提示「要下载多个文件」，请选择「允许」。');
    }
    return n;
  }

  /** 清理：超过保留期的工程，先导出 zip 备份再删除 */
  async function cleanupOld(days) {
    const d = days || window.STORE.RETENTION_DAYS;
    const stale = await window.STORE.staleProjects(d);
    if (!stale.length) {
      alert('没有超过 ' + d + ' 天的工程，无需清理');
      return 0;
    }
    const names = stale.map((p) => '· ' + p.name).join('\n');
    if (!confirm('以下 ' + stale.length + ' 个工程超过 ' + d + ' 天：\n\n' + names +
      '\n\n将先导出 zip 备份，然后删除本地副本。继续？')) {
      return 0;
    }
    let ok = 0;
    for (const p of stale) {
      try {
        const data = await window.STORE.loadProject(p.id);
        if (data) await window.PKG.exportProject(data, p.name);
        await window.STORE.deleteProject(p.id);
        ok++;
        if (p.id === currentId) {
          currentId = null; currentName = ''; updateTitle();
          clearCanvas();
          // 删掉当前工程 → 退回启动页
          const all = await window.STORE.listProjects();
          if (!all.length) { setTimeout(() => { openModal(true); }, 300); }
        }
      } catch (e) {
        console.warn('清理失败', p.name, e);
      }
      await new Promise((r) => setTimeout(r, 700));
    }
    renderList();
    setStatus('清理完成：备份并删除 ' + ok + ' 个工程');
    alert('已清理 ' + ok + ' 个工程，zip 已下载到「下载」目录。');
    return ok;
  }

  /** 导入 zip：创建新工程并打开 */
  async function importZip(file) {
    const data = await window.PKG.readZip(file);
    const name = (data.meta && data.meta.houseNo)
      ? (data.meta.houseNo + '-' + window.PKG.todayTag())
      : (file.name || '导入工程').replace(/\.zip$/i, '');
    const rec = await window.STORE.createProject(name);
    // blender：把 Blob 照片转成 dataURL 结构
    const photos = {
      door: null, walls: [], structure: {}, stair: null, thick: null,
    };
    if (data.photos && data.photos.door) {
      photos.door = { url: await window.STORE.blobToDataURL(data.photos.door.blob), name: data.photos.door.name };
    }
    for (const w of (data.photos.walls || [])) {
      photos.walls.push({ dir: w.dir, name: w.name, url: await window.STORE.blobToDataURL(w.blob) });
    }
    for (const k of Object.keys((data.photos && data.photos.structure) || {})) {
      const it = data.photos.structure[k];
      photos.structure[k] = { name: it.name, url: await window.STORE.blobToDataURL(it.blob) };
    }
    if (data.photos && data.photos.stair) {
      photos.stair = { url: await window.STORE.blobToDataURL(data.photos.stair.blob), name: data.photos.stair.name };
    }
    if (data.photos && data.photos.thick) {
      photos.thick = { url: await window.STORE.blobToDataURL(data.photos.thick.blob), name: data.photos.thick.name };
    }
    await window.STORE.saveProject(rec.id, {
      meta: Object.assign({}, data.meta, { floorCount: data.meta.floorCount || Object.keys(data.floors || {}).length || 1 }),
      floors: data.floors,
      photos,
    });
    await open(rec.id);
    setStatus('已导入：' + rec.name);
    return rec;
  }

  function updateTitle() {
    const el = $('projTitle');
    if (el) el.textContent = currentName || '未命名';
  }

  // ---------- 列表 UI ----------
  function fmtTime(ts) {
    if (!ts) return '';
    const d = new Date(ts);
    const pad = (n) => (n < 10 ? '0' + n : '' + n);
    return (d.getMonth() + 1) + '.' + d.getDate() + ' ' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  }

  async function renderList() {
    const box = $('projList');
    if (!box) return;
    const all = await window.STORE.listProjects();
    box.innerHTML = '';
    if (!all.length) {
      box.innerHTML = '<div class="proj-empty">还没有工程，点「新建」开始</div>';
      return;
    }
    const usage = await window.STORE.usage();
    const uEl = $('projUsage');
    if (uEl) {
      if (usage.quota) {
        uEl.textContent = '已用 ' + (usage.usage / 1048576).toFixed(1) + ' MB / ' +
          (usage.quota / 1073741824).toFixed(1) + ' GB';
      } else {
        uEl.textContent = '';
      }
    }
    all.forEach((p) => {
      const row = document.createElement('div');
      row.className = 'proj-row' + (p.id === currentId ? ' cur' : '');
      const cb = document.createElement('input');
      cb.type = 'checkbox';
      cb.className = 'proj-cb';
      cb.dataset.id = p.id;
      const main = document.createElement('div');
      main.className = 'proj-main';
      main.innerHTML = '<div class="proj-name">' + escapeHtml(p.name) +
        (p.id === currentId ? ' <span class="proj-cur">当前</span>' : '') + '</div>' +
        '<div class="proj-sub">' + (p.floorCount || 1) + ' 层 · ' + fmtTime(p.updatedAt) +
        (p.exported ? ' · 已导出' : '') + '</div>';
      main.onclick = () => open(p.id);
      const ops = document.createElement('div');
      ops.className = 'proj-ops';
      const bOpen = document.createElement('button');
      bOpen.textContent = '打开';
      bOpen.onclick = (e) => { e.stopPropagation(); open(p.id); };
      const bExp = document.createElement('button');
      bExp.textContent = '导出';
      bExp.onclick = async (e) => { e.stopPropagation(); await exportOne(p.id); };
      const bRen = document.createElement('button');
      bRen.textContent = '改名';
      bRen.onclick = async (e) => {
        e.stopPropagation();
        const nn = prompt('新名称', p.name);
        if (nn && nn.trim()) await rename(p.id, nn.trim());
      };
      const bDel = document.createElement('button');
      bDel.textContent = '删除';
      bDel.className = 'danger';
      bDel.onclick = async (e) => {
        e.stopPropagation();
        if (confirm('删除「' + p.name + '」？\n会先自动导出一个 zip 备份。')) await remove(p.id);
      };
      ops.appendChild(bOpen);
      ops.appendChild(bExp);
      ops.appendChild(bRen);
      ops.appendChild(bDel);
      row.appendChild(cb);
      row.appendChild(main);
      row.appendChild(ops);
      box.appendChild(row);
    });
  }

  function escapeHtml(s) {
    return String(s || '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  }

  async function openModal(startup) {
    const m = $('projModal');
    if (m) {
      m.classList.add('open');
      if (startup) m.classList.add('startup');
      else m.classList.remove('startup');
    }
    await renderList();
  }

  function closeModal() {
    const m = $('projModal');
    if (!m) return;
    // 启动页（无工程）不允许关闭
    if (m.classList.contains('startup') && !currentId) return;
    m.classList.remove('open');
    m.classList.remove('startup');
  }

  function isStartup() {
    const m = $('projModal');
    return !!(m && m.classList.contains('startup'));
  }


  // ---------- 新建工程弹窗 ----------
  function openNewDialog() {
    const m = $('newProjModal');
    if (!m) return;
    const hn = $('npHouseNo');
    const fl = $('npFloors');
    const md = $('npMode');
    if (hn) hn.value = '';
    if (fl) fl.value = '3';
    if (md) md.value = 'zh';
    m.classList.add('open');
    setTimeout(() => { try { hn && hn.focus(); } catch (e) {} }, 80);
  }

  function closeNewDialog() {
    const m = $('newProjModal');
    if (m) m.classList.remove('open');
  }

  async function confirmNew() {
    const hn = ($('npHouseNo') && $('npHouseNo').value || '').trim();
    const fl = parseInt(($('npFloors') && $('npFloors').value) || '3', 10) || 3;
    const md = ($('npMode') && $('npMode').value) || 'zh';
    if (!hn) {
      alert('请填写门牌号');
      return;
    }
    const dd = new Date();
    const name = hn + '-' + (dd.getMonth() + 1) + '.' + dd.getDate();
    closeNewDialog();
    await create(name, { houseNo: hn, floors: fl, mode: md });
    closeModal();
    setStatus('已新建：' + name + '（' + fl + ' 层）');
  }

  // ---------- 初始化 ----------
  function init() {
    const m = $('projModal');
    if (!m) return;

    $('projNew').onclick = () => openNewDialog();

    $('projImport').onclick = () => {
      const inp = $('projImportFile');
      if (inp) inp.click();
    };
    const fInp = $('projImportFile');
    if (fInp) {
      fInp.onchange = async () => {
        const f = fInp.files && fInp.files[0];
        fInp.value = '';
        if (!f) return;
        try {
          setStatus('正在导入…');
          await importZip(f);
          closeModal();
        } catch (e) {
          alert('导入失败：' + e.message);
          setStatus('导入失败');
        }
      };
    }

    $('projExportSel').onclick = async () => {
      const ids = Array.from(document.querySelectorAll('#projList .proj-cb:checked')).map((c) => c.dataset.id);
      if (!ids.length) { alert('先勾选要导出的工程'); return; }
      await exportSelected(ids);
    };

    $('projClose').onclick = closeModal;

    const npOk = $('npOk');
    if (npOk) npOk.onclick = () => { confirmNew().catch((e) => alert('新建失败：' + e.message)); };
    const npCancel = $('npCancel');
    if (npCancel) npCancel.onclick = closeNewDialog;
    const npHouse = $('npHouseNo');
    if (npHouse) {
      npHouse.onkeydown = (e) => { if (e.key === 'Enter') npOk && npOk.click(); };
    }

    const bClean = $('projClean');
    if (bClean) bClean.onclick = () => cleanupOld();

    // 启动：有工程自动进上次；没有则显示启动页（强制建工程）
    (async () => {
      try {
        const last = localStorage.getItem('waice_lastProject');
        const all = await window.STORE.listProjects();
        if (last && all.some((p) => p.id === last)) {
          await open(last);
        } else if (all.length) {
          await open(all[0].id);
        } else {
          await openModal(true);   // 启动页
        }
      } catch (e) {
        console.warn('恢复工程失败', e);
        try { await openModal(true); } catch (e2) {}
      }
    })();
  }

  // 供外部调用
  window.PROJ = {
    init, open, create, rename, remove, exportOne, exportSelected, importZip,
    cleanupOld, renderList, openModal, closeModal, flush, scheduleSave,
    openNewDialog, closeNewDialog, confirmNew, isStartup,
    get currentId() { return currentId; },
    get currentName() { return currentName; },
    set currentId(v) { currentId = v; if (v) localStorage.setItem('waice_lastProject', v); },
  };
})();
