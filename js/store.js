/* 本地存储层：IndexedDB 多工程（模块化，供 projects.js / package.js 调用）
   设计：
     projects  工程清单（轻量元数据，用于列表）
     data      工程完整数据（楼层、照片 Blob）
   对外：window.STORE
*/
(function () {
  'use strict';

  const DB_NAME = 'waice_projects';
  const DB_VER = 1;
  const RETENTION_DAYS = 7;

  let db = null;

  function open() {
    if (db) return Promise.resolve(db);
    return new Promise((resolve, reject) => {
      if (!window.indexedDB) { reject(new Error('浏览器不支持 IndexedDB')); return; }
      const req = indexedDB.open(DB_NAME, DB_VER);
      req.onupgradeneeded = (e) => {
        const d = e.target.result;
        if (!d.objectStoreNames.contains('projects')) {
          const s = d.createObjectStore('projects', { keyPath: 'id' });
          s.createIndex('updatedAt', 'updatedAt');
        }
        if (!d.objectStoreNames.contains('data')) {
          d.createObjectStore('data', { keyPath: 'id' });
        }
      };
      req.onsuccess = () => { db = req.result; resolve(db); };
      req.onerror = () => reject(req.error || new Error('打开数据库失败'));
    });
  }

  function tx(stores, mode) {
    return open().then((d) => d.transaction(stores, mode));
  }

  function reqP(req) {
    return new Promise((resolve, reject) => {
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  // ---------- 照片：dataURL <-> Blob ----------
  function dataURLtoBlob(du) {
    try {
      const parts = String(du).split(',');
      if (parts.length < 2) return null;
      const mime = (parts[0].match(/:(.*?);/) || [])[1] || 'image/jpeg';
      const bin = atob(parts[1]);
      const arr = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return new Blob([arr], { type: mime });
    } catch (e) { return null; }
  }

  function blobToDataURL(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => reject(fr.error);
      fr.readAsDataURL(blob);
    });
  }

  // 把 photoBind 里的 dataURL 转成 Blob 存储
  async function packPhotos(pb) {
    const out = { door: null, walls: [], structure: {}, stair: null, thick: null };
    if (!pb) return out;
    if (pb.door && pb.door.url) {
      out.door = { name: pb.door.name || '门牌', blob: dataURLtoBlob(pb.door.url) };
    }
    (pb.walls || []).forEach((w) => {
      if (!w || !w.url) return;
      out.walls.push({ dir: w.dir, name: w.name || '', blob: dataURLtoBlob(w.url) });
    });
    Object.keys(pb.structure || {}).forEach((k) => {
      const it = pb.structure[k];
      if (it && it.url) out.structure[k] = { name: it.name || '', blob: dataURLtoBlob(it.url) };
    });
    if (pb.stair && pb.stair.url) out.stair = { name: pb.stair.name || '梯屋', blob: dataURLtoBlob(pb.stair.url) };
    if (pb.thick && pb.thick.url) out.thick = { name: pb.thick.name || '墙厚', blob: dataURLtoBlob(pb.thick.url) };
    return out;
  }

  async function unpackPhotos(p) {
    const out = { door: null, walls: [], structure: {}, stair: null, thick: null };
    if (!p) return out;
    if (p.door && p.door.blob) out.door = { url: await blobToDataURL(p.door.blob), name: p.door.name };
    for (const w of (p.walls || [])) {
      if (w && w.blob) out.walls.push({ dir: w.dir, name: w.name, url: await blobToDataURL(w.blob) });
    }
    for (const k of Object.keys(p.structure || {})) {
      const it = p.structure[k];
      if (it && it.blob) out.structure[k] = { name: it.name, url: await blobToDataURL(it.blob) };
    }
    if (p.stair && p.stair.blob) out.stair = { url: await blobToDataURL(p.stair.blob), name: p.stair.name };
    if (p.thick && p.thick.blob) out.thick = { url: await blobToDataURL(p.thick.blob), name: p.thick.name };
    return out;
  }

  // ---------- 快照：从当前 S 取数据 ----------
  function snapshot() {
    const S = window.WS.S;
    const cur = String(S.floorIdx) === 'roof' ? 'roof' : (parseInt(S.floorIdx, 10) || 1);
    const live = {
      segments: S.segments || [],
      notes: S.notes || [],
      doors: S.doors || [],
      sizhi: S.sizhi || null,
      totals: S.totals || [],
    };
    const floors = JSON.parse(JSON.stringify(S.floors || {}));
    floors[cur] = JSON.parse(JSON.stringify(live));
    return {
      meta: {
        houseNo: S.houseNo || '',
        north: (typeof S.north === 'number') ? S.north : null,
        thick: (S.thick != null) ? S.thick : null,
        floorCount: S.floorCount || 1,
        floorIdx: cur,
        app: S.app || 'zh',
        heights: JSON.parse(JSON.stringify(S.heights || {})),
        buildingName: S.buildingName || '',
        projectNo: S.projectNo || '',
      },
      floors,
      photos: S.photoBind || null,
    };
  }

  // ---------- 工程操作 ----------
  async function listProjects() {
    const t = await tx(['projects'], 'readonly');
    const all = await reqP(t.objectStore('projects').getAll());
    return (all || []).sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
  }

  async function getProject(id) {
    const t = await tx(['projects'], 'readonly');
    return reqP(t.objectStore('projects').get(id));
  }

  function newId() {
    return 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  async function createProject(name, extra) {
    const now = Date.now();
    const rec = Object.assign({
      id: newId(),
      name: name || '未命名',
      houseNo: '',
      createdAt: now,
      updatedAt: now,
      floorCount: 1,
      done: false,
      exported: false,
    }, extra || {});
    const t = await tx(['projects'], 'readwrite');
    await reqP(t.objectStore('projects').put(rec));
    return rec;
  }

  async function updateProjectMeta(id, patch) {
    const t = await tx(['projects'], 'readwrite');
    const rec = await reqP(t.objectStore('projects').get(id));
    if (!rec) return null;
    Object.assign(rec, patch || {}, { updatedAt: Date.now() });
    await reqP(t.objectStore('projects').put(rec));
    return rec;
  }

  /** 保存工程完整数据（含照片），data 来自 snapshot() */
  async function saveProject(id, data) {
    const photos = await packPhotos(data.photos);
    const payload = {
      id,
      meta: data.meta,
      floors: data.floors,
      photos,
      savedAt: Date.now(),
    };
    const t = await tx(['data'], 'readwrite');
    await reqP(t.objectStore('data').put(payload));
    await updateProjectMeta(id, {
      floorCount: data.meta.floorCount,
      houseNo: data.meta.houseNo || '',
    });
    return payload;
  }

  async function loadProject(id) {
    const t = await tx(['data'], 'readonly');
    const rec = await reqP(t.objectStore('data').get(id));
    if (!rec) return null;
    const photos = await unpackPhotos(rec.photos);
    return { meta: rec.meta, floors: rec.floors, photos };
  }

  async function deleteProject(id) {
    const t1 = await tx(['projects'], 'readwrite');
    await reqP(t1.objectStore('projects').delete(id));
    const t2 = await tx(['data'], 'readwrite');
    await reqP(t2.objectStore('data').delete(id));
  }

  /** 估算占用（字节，粗略） */
  async function usage() {
    try {
      if (navigator.storage && navigator.storage.estimate) {
        const est = await navigator.storage.estimate();
        return { usage: est.usage || 0, quota: est.quota || 0 };
      }
    } catch (e) {}
    return { usage: 0, quota: 0 };
  }

  /** 找出超过保留期的工程（按最后修改时间，供清理用） */
  async function staleProjects(days) {
    const d = days || RETENTION_DAYS;
    const cutoff = Date.now() - d * 24 * 3600 * 1000;
    const all = await listProjects();
    return all.filter((p) => (p.updatedAt || 0) < cutoff);
  }

  window.STORE = {
    open, listProjects, getProject, createProject, updateProjectMeta,
    saveProject, loadProject, deleteProject, snapshot,
    usage, staleProjects, packPhotos, unpackPhotos,
    dataURLtoBlob, blobToDataURL,
    RETENTION_DAYS,
  };
})();
