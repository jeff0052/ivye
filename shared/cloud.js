/* 学习进度云同步（腾讯云 云开发 CloudBase，PostgreSQL 模式）
 * - 学生端：CloudSync.push(id, data) 把一份进度写到表 progress（匿名登录，自动重试）
 *   表结构和权限见 sql/001_progress.sql：所有人可读，每台设备只能写自己的行。
 * - 家长端：CloudSync.pullAll() 读出全部进度
 * cloud-config.js 里没有填 env 时什么都不做；在 claude.ai 里打开时也不启用（那边有自己的同步）。
 * SDK（cloudbase.min.js）和本文件放在同一目录，第一次需要时才加载，不访问任何外部 CDN。 */
(function () {
  'use strict';
  const cfg = window.CLOUD_CONFIG || {};
  const inClaude = !!(window.claude && typeof window.claude.use === 'function');
  // sync only where CloudBase accepts requests from: the hosting address (or localhost for testing)
  const homeOrigin = (() => { try { return new URL(cfg.home).origin; } catch (e) { return ''; } })();
  const onHome = !!homeOrigin && location.origin === homeOrigin;
  const onOldSite = !!homeOrigin && !onHome && /github\.io$/.test(location.hostname);
  const enabled = !!cfg.env && !inClaude && (onHome || /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
  const here = (document.currentScript && document.currentScript.src) || '';
  const sdkUrl = here.replace(/cloud\.js(\?.*)?$/, 'cloudbase.min.js');
  const wantStorage = !!(document.currentScript && document.currentScript.hasAttribute('data-storage'));
  const storageUrl = here.replace(/cloud\.js(\?.*)?$/, 'cloudbase-storage.min.js');
  const COLL = cfg.collection || 'progress';

  // one id per device, so two tablets never overwrite each other's records
  let device = '';
  try { device = localStorage.getItem('learn-device-id') || ''; if (!device) { device = 'd' + Math.random().toString(36).slice(2, 10); localStorage.setItem('learn-device-id', device); } } catch (e) { device = 'd-nostore'; }

  let appP = null, status = enabled ? 'idle' : 'off', lastError = null, lastOk = 0;
  function loadScript(src) {
    return new Promise((res, rej) => {
      const s = document.createElement('script');
      s.src = src; s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error('sdk_load_failed'));
      document.head.appendChild(s);
    });
  }
  // the storage module must register on window.cloudbase before init(): a second init would sign in again as a new device
  async function loadSDK() {
    if (!window.cloudbase) await loadScript(sdkUrl);
    if (wantStorage && !window.__cloudbaseStorage) { await loadScript(storageUrl); window.__cloudbaseStorage = true; }
  }
  function getApp() {
    if (!appP) {
      appP = loadSDK().then(async () => {
        const app = window.cloudbase.init({ env: cfg.env, region: cfg.region || 'ap-shanghai' });
        const auth = app.auth({ persistence: 'local' });
        let session = null;
        try { const r = await auth.getSession(); session = r && r.data && r.data.session; } catch (e) {}
        if (!session) { const r = await auth.signInAnonymously(); if (r && r.error) throw r.error; }
        return app;
      });
      appP.catch(() => { appP = null; });
    }
    return appP;
  }

  // ---- files (videos): cloud storage. Pages that need it load cloud.js with data-storage ----
  async function getStore() {
    const app = await getApp();
    if (typeof app.uploadFile !== 'function') throw new Error('storage_not_loaded');
    return app;
  }
  // upload a Blob to <dir>/<device>/<name>; resolves to the fileID
  async function upload(dir, name, blob, onProgress) {
    if (!enabled) throw new Error('sync_off');
    const app = await getStore();
    const r = await app.uploadFile({ cloudPath: dir + '/' + device + '/' + name, filePath: blob, onUploadProgress: onProgress });
    if (!r || !r.fileID) throw new Error((r && (r.code || r.message)) || 'upload_failed');
    return r.fileID;
  }
  // temporary download URLs for fileIDs: { fileID: url }
  async function fileUrls(ids) {
    const out = {}; ids = ids.filter(Boolean);
    if (!ids.length) return out;
    const app = await getStore();
    for (let i = 0; i < ids.length; i += 50) {
      const r = await app.getTempFileURL({ fileList: ids.slice(i, i + 50).map(fileID => ({ fileID, maxAge: 3 * 3600 })) });
      ((r && r.fileList) || []).forEach(f => { if (f.tempFileURL) out[f.fileID] = f.tempFileURL; });
    }
    return out;
  }

  const pending = {};
  let timer = null;
  function schedule(ms) { clearTimeout(timer); timer = setTimeout(flush, ms); }
  // throttle, not debounce: frequent saves must not keep postponing the upload
  function push(id, data) {
    if (!enabled) return;
    pending[device + '-' + id] = data;
    if (!timer) schedule(6000);
  }
  async function flush() {
    clearTimeout(timer); timer = null;
    const ids = Object.keys(pending);
    if (!ids.length || !enabled) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return schedule(30000);
    try {
      const db = (await getApp()).rdb();
      for (const id of ids) {
        const data = pending[id]; delete pending[id];
        try {
          const r = await db.from(COLL).upsert({ id, app: data.app || '', data: Object.assign({}, data, { device }), updated_at: new Date().toISOString() });
          if (r && r.error) throw r.error;
          status = 'ok'; lastOk = Date.now(); lastError = null;
        } catch (e) { if (!pending[id]) pending[id] = data; status = 'error'; lastError = e; }
      }
    } catch (e) { status = 'error'; lastError = e; }
    if (Object.keys(pending).length) schedule(60000);
  }
  if (enabled) {
    document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); });
    window.addEventListener('pagehide', () => flush());
    window.addEventListener('online', () => schedule(1000));
  }

  async function pullAll() {
    if (!cfg.env) throw new Error('no_env');
    const db = (await getApp()).rdb();
    const r = await db.from(COLL).select('id,app,data,updated_at').order('updated_at', { ascending: false }).range(0, 999);
    if (r && r.error) throw new Error((r.error.code || '') + ' ' + (r.error.message || JSON.stringify(r.error)));
    return ((r && r.data) || []).map(row => Object.assign({ _id: row.id }, row.data || {}, { app: row.app || (row.data || {}).app, syncedAt: Date.parse(row.updated_at) || 0 }));
  }

  // ---- moving a learner's record from the old address (github.io) to the new one ----
  // the old site sends its localStorage entry along in the URL fragment (never sent to any server)
  const b64 = s => { const u = new TextEncoder().encode(s); let bin = ''; for (let i = 0; i < u.length; i += 8192) bin += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(bin); };
  const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s), c => c.charCodeAt(0)));
  function moveUrl(key) {
    let v = null; try { v = localStorage.getItem(key); } catch (e) {}
    // GitHub Pages serves the repo under /ivye/; the hosting address serves it from the root
    const path = location.pathname.replace(/^\/ivye(?=\/)/, '');
    return homeOrigin + path + (v ? '#move=' + encodeURIComponent(b64(JSON.stringify({ k: key, v }))) : '');
  }
  let moved = false;
  if (location.hash.indexOf('#move=') === 0) {
    try {
      const m = JSON.parse(unb64(decodeURIComponent(location.hash.slice(6))));
      if (m && typeof m.k === 'string' && typeof m.v === 'string' && /^[a-z0-9-]+$/.test(m.k)) {
        JSON.parse(m.v);   // must be valid JSON
        if (!localStorage.getItem(m.k)) { localStorage.setItem(m.k, m.v); moved = true; }
        else localStorage.setItem(m.k + '-moved', m.v);   // keep a copy, never overwrite progress made here
      }
    } catch (e) {}
    try { history.replaceState(null, '', location.pathname + location.search); } catch (e) {}
  }

  window.CloudSync = {
    enabled, push, flush, pullAll, upload, fileUrls, device, onOldSite, moveUrl, moved, home: homeOrigin,
    get status() { return status; }, get error() { return lastError; }, get lastOk() { return lastOk; }
  };
})();
