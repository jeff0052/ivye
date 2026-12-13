/* 学习进度云同步（腾讯云 云开发 CloudBase）
 * - 学生端：CloudSync.push(docId, data) 把一份进度写到集合 progress（匿名登录，自动重试）
 * - 家长端：CloudSync.pullAll() 读出全部进度
 * cloud-config.js 里没有填 env 时什么都不做；在 claude.ai 里打开时也不启用（那边有自己的同步）。
 * SDK（cloudbase.min.js）和本文件放在同一目录，第一次需要时才加载，不访问任何外部 CDN。 */
(function () {
  'use strict';
  const cfg = window.CLOUD_CONFIG || {};
  const inClaude = !!(window.claude && typeof window.claude.use === 'function');
  const enabled = !!cfg.env && !inClaude;
  const here = (document.currentScript && document.currentScript.src) || '';
  const sdkUrl = here.replace(/cloud\.js(\?.*)?$/, 'cloudbase.min.js');
  const COLL = cfg.collection || 'progress';

  // one id per device, so two tablets never overwrite each other's records
  let device = '';
  try { device = localStorage.getItem('learn-device-id') || ''; if (!device) { device = 'd' + Math.random().toString(36).slice(2, 10); localStorage.setItem('learn-device-id', device); } } catch (e) { device = 'd-nostore'; }

  let appP = null, status = enabled ? 'idle' : 'off', lastError = null, lastOk = 0;
  function loadSDK() {
    return new Promise((res, rej) => {
      if (window.cloudbase) return res();
      const s = document.createElement('script');
      s.src = sdkUrl; s.async = true; s.onload = () => res(); s.onerror = () => rej(new Error('sdk_load_failed'));
      document.head.appendChild(s);
    });
  }
  function getApp() {
    if (!appP) {
      appP = loadSDK().then(async () => {
        const app = window.cloudbase.init({ env: cfg.env, region: cfg.region || 'ap-shanghai' });
        const auth = app.auth({ persistence: 'local' });
        let state = null; try { state = await auth.getLoginState(); } catch (e) {}
        if (!state) await auth.signInAnonymously();
        return app;
      });
      appP.catch(() => { appP = null; });
    }
    return appP;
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
      const db = (await getApp()).database();
      for (const id of ids) {
        const data = pending[id]; delete pending[id];
        try {
          await db.collection(COLL).doc(id).set(Object.assign({}, data, { device, syncedAt: Date.now() }));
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
    const db = (await getApp()).database();
    const out = [];
    for (let skip = 0; skip < 1000; skip += 100) {
      const r = await db.collection(COLL).skip(skip).limit(100).get();
      if (r && r.code) throw new Error(r.code + ' ' + (r.message || ''));
      const rows = (r && r.data) || [];
      out.push(...rows);
      if (rows.length < 100) break;
    }
    return out;
  }

  window.CloudSync = {
    enabled, push, flush, pullAll, device,
    get status() { return status; }, get error() { return lastError; }, get lastOk() { return lastOk; }
  };
})();
