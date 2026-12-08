/* 工程包：ZIP 打包 / 解包（模块化）
   包结构：
     38号-12.7.zip
     ├── manifest.json     版本、创建时间、点数统计
     ├── project.json      工程元数据
     ├── floors/1.json 2.json roof.json
     ├── photos/door.jpg wall_E.jpg structure_1.jpg stair.jpg thick.jpg
     └── coords.json       （可选，坐标/平差结果）
   对外：window.PKG
*/
(function () {
  'use strict';

  const SCHEMA = 1;
  const APP = 'waice-tablet';

  function u8(str) { return new TextEncoder().encode(str); }
  function str(u) { return new TextDecoder().decode(u); }

  function todayTag() {
    const d = new Date();
    return (d.getMonth() + 1) + '.' + d.getDate();
  }

  function safeName(s) {
    return String(s || '').replace(/[\\/:*?"<>|#]/g, '').trim();
  }

  /** 生成默认包名：门牌-月.日 */
  function defaultName(meta) {
    const no = safeName(meta && meta.houseNo) || '未命名';
    return no + '-' + todayTag();
  }

  function extOf(mimeOrName) {
    const s = String(mimeOrName || '').toLowerCase();
    if (s.indexOf('png') >= 0) return 'png';
    if (s.indexOf('webp') >= 0) return 'webp';
    return 'jpg';
  }

  function photoBlobToU8(blob) {
    return new Promise((resolve, reject) => {
      const fr = new FileReader();
      fr.onload = () => resolve(new Uint8Array(fr.result));
      fr.onerror = () => reject(fr.error);
      fr.readAsArrayBuffer(blob);
    });
  }

  /** 把 store 里的工程数据打成 zip
      data: { meta, floors, photos(Blob 结构，来自 STORE.loadProject) }
  */
  async function buildZip(data, nameHint) {
    const files = {};
    const photos = data.photos || {};
    const photoIndex = { door: null, walls: [], structure: {}, stair: null, thick: null };

    async function putPhoto(key, item) {
      if (!item) return null;
      let blob = item.blob;
      if (!blob && item.url) {                    // 兼容 dataURL 结构
        blob = window.STORE.dataURLtoBlob(item.url);
      }
      if (!blob) return null;
      const ext = extOf(blob.type || 'image/jpeg');
      const path = 'photos/' + key + '.' + ext;
      const buf = await photoBlobToU8(blob);
      files[path] = [buf, { level: 0 }];   // 图片已压缩，不再压
      return { path, name: item.name || '', dir: item.dir || '' };
    }

    if (photos.door) {
      const r = await putPhoto('door', photos.door);
      if (r) photoIndex.door = r;
    }
    for (const w of (photos.walls || [])) {
      const key = 'wall_' + (w.dir || 'X');
      const r = await putPhoto(key, w);
      if (r) photoIndex.walls.push(r);
    }
    for (const k of Object.keys(photos.structure || {})) {
      const key = 'structure_' + k;
      const r = await putPhoto(key, photos.structure[k]);
      if (r) photoIndex.structure[k] = r;
    }
    if (photos.stair) {
      const r = await putPhoto('stair', photos.stair);
      if (r) photoIndex.stair = r;
    }
    if (photos.thick) {
      const r = await putPhoto('thick', photos.thick);
      if (r) photoIndex.thick = r;
    }

    const floors = data.floors || {};
    let segCount = 0;
    Object.keys(floors).forEach((k) => {
      const f = floors[k] || {};
      segCount += (f.segments || []).length;
      files['floors/' + k + '.json'] = [u8(JSON.stringify(f, null, 1)), { level: 6 }];
    });

    const project = Object.assign({}, data.meta || {}, { photoIndex });
    files['project.json'] = [u8(JSON.stringify(project, null, 1)), { level: 6 }];

    const manifest = {
      schema: SCHEMA,
      app: APP,
      name: nameHint || defaultName(data.meta),
      createdAt: Date.now(),
      floors: Object.keys(floors),
      segments: segCount,
      photos: (photoIndex.door ? 1 : 0) + photoIndex.walls.length +
              Object.keys(photoIndex.structure).length +
              (photoIndex.stair ? 1 : 0) + (photoIndex.thick ? 1 : 0),
    };
    files['manifest.json'] = [u8(JSON.stringify(manifest, null, 1)), { level: 6 }];

    const zipped = window.fflate.zipSync(files);
    return { blob: new Blob([zipped], { type: 'application/zip' }), manifest, name: manifest.name };
  }

  /** 下载 zip */
  function download(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  /** 导出工程：打包 + 下载 */
  async function exportProject(data, nameHint) {
    const { blob, name } = await buildZip(data, nameHint);
    const fname = safeName(nameHint || name) + '.zip';
    download(blob, fname);
    return fname;
  }

  /** 解析 zip 文件 -> 工程数据
      返回 { meta, floors, photos(dataURL 结构), manifest }
  */
  async function readZip(fileOrBuf) {
    let u8data;
    if (fileOrBuf instanceof ArrayBuffer) {
      u8data = new Uint8Array(fileOrBuf);
    } else if (fileOrBuf && fileOrBuf.arrayBuffer) {
      u8data = new Uint8Array(await fileOrBuf.arrayBuffer());
    } else {
      u8data = fileOrBuf;
    }
    const files = window.fflate.unzipSync(u8data);

    function textOf(path) {
      const f = files[path];
      return f ? str(f) : null;
    }
    function jsonOf(path) {
      const t = textOf(path);
      if (!t) return null;
      try { return JSON.parse(t); } catch (e) { return null; }
    }

    const manifest = jsonOf('manifest.json') || { schema: 0 };
    if (manifest.schema && manifest.schema > SCHEMA) {
      throw new Error('工程包版本过新（v' + manifest.schema + '），请升级程序');
    }
    const project = jsonOf('project.json') || {};

    const floors = {};
    Object.keys(files).forEach((p) => {
      const m = p.match(/^floors\/(.+)\.json$/);
      if (m) {
        const d = jsonOf(p);
        if (d) floors[m[1]] = d;
      }
    });

    // 照片：Uint8Array -> Blob
    function photoAt(path, name) {
      const f = files[path];
      if (!f) return null;
      const ext = (path.split('.').pop() || 'jpg').toLowerCase();
      const mime = ext === 'png' ? 'image/png' : (ext === 'webp' ? 'image/webp' : 'image/jpeg');
      return { blob: new Blob([f], { type: mime }), name: name || '' };
    }

    const idx = project.photoIndex || {};
    const photos = { door: null, walls: [], structure: {}, stair: null, thick: null };
    if (idx.door) photos.door = photoAt(idx.door.path, idx.door.name || '门牌');
    (idx.walls || []).forEach((w) => {
      const p = photoAt(w.path, w.name || '');
      if (p) { p.dir = w.dir; photos.walls.push(p); }
    });
    Object.keys(idx.structure || {}).forEach((k) => {
      const it = idx.structure[k];
      const p = photoAt(it.path, it.name || '');
      if (p) photos.structure[k] = p;
    });
    if (idx.stair) photos.stair = photoAt(idx.stair.path, idx.stair.name || '梯屋');
    if (idx.thick) photos.thick = photoAt(idx.thick.path, idx.thick.name || '墙厚');

    delete project.photoIndex;
    return { manifest, meta: project, floors, photos };
  }

  /** 去掉照片里的 Blob/dataURL，用于统计 */
  function stripPhotos(data) {
    return {
      meta: data.meta || {},
      floors: data.floors || {},
      photos: null,
    };
  }

  window.PKG = {
    SCHEMA, buildZip, exportProject, download, readZip,
    defaultName, safeName, todayTag, stripPhotos,
  };
})();
