/* 每天练一练：爸爸、妈妈每天三个力量动作。
 * 每个动作录一段视频 → 手机上用 MediaPipe 识别关节 → analyze.js 数个数、看动作 →
 * 三个都识别出来就记当天奖励。视频压缩后传到云存储，结果同步到 progress 表（app: 'fitness'），
 * 子女在 parent/?app=fitness 查看。 */
(function () {
  'use strict';
  const KEY = 'fitness-v1';
  const RATE = 50;                      // 元 / 每天三个动作都完成
  const MAX_SEC = 120;                  // 只分析视频的前 2 分钟
  const $app = document.getElementById('app');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const dayStr = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  const today = () => dayStr(new Date());
  const hm = () => { const d = new Date(); return String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'); };
  const wk = ['日', '一', '二', '三', '四', '五', '六'];

  const PEOPLE = { dad: { name: '爸爸', avatar: '👨‍🦳' }, mom: { name: '妈妈', avatar: '👩‍🦳' } };

  // ---------- the three exercises ----------
  const EXS = [
    { id: 'sit', name: '坐姿起立', target: '10 个', short: '从椅子上站起来，再坐下',
      steps: ['坐在结实的椅子前半边，双脚平放、与肩同宽', '双手交叉放在胸前，身体稍微前倾', '用腿的力量慢慢站直，再慢慢坐下', '做 10 个，每个大约 3 秒'],
      cam: '手机放在侧面，离椅子 2–3 步远，拍到从头到脚',
      safe: '一定要用不会滑动的椅子；觉得头晕就停下' },
    { id: 'wall', name: '靠墙俯卧撑', target: '10 个', short: '双手扶墙，弯手臂、推回来',
      steps: ['面对墙站好，离墙一臂远', '双手按在墙上，和肩膀一样高、一样宽', '身体保持一条直线，弯手臂让胸口靠近墙', '再把自己推回来，做 10 个'],
      cam: '手机放在侧面，拍到全身和墙',
      safe: '鞋子要防滑；手腕或肩膀疼就停下' },
    { id: 'heel', name: '扶椅提踵', target: '12 个', short: '扶着椅背踮脚尖',
      steps: ['站在椅子后面，双手轻扶椅背', '双脚与肩同宽', '慢慢踮起脚尖，停一下', '再慢慢放下脚跟，做 12 个'],
      cam: '手机放在侧面，一定要拍到双脚',
      safe: '一定要扶稳；小腿抽筋就停下休息' }
  ];
  const EX = {}; EXS.forEach(e => { EX[e.id] = e; });

  // ---------- stick-figure drawings (start → end) ----------
  function fig(id, end) {
    const L = (pts, w = 7) => `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="currentColor" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
    const H = (x, y) => `<circle cx="${x}" cy="${y}" r="8" fill="currentColor"/>`;
    const prop = (pts) => `<polyline points="${pts.map(p => p.join(',')).join(' ')}" fill="none" stroke="var(--prop)" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>`;
    let s = '';
    if (id === 'sit') {
      s += prop([[26, 40], [26, 74], [52, 74]]) + prop([[28, 74], [28, 108]]) + prop([[50, 74], [50, 108]]);
      s += end ? L([[56, 26], [56, 62], [58, 86], [60, 108]]) + L([[56, 34], [66, 44], [58, 46]], 6) + H(56, 14)
               : L([[44, 42], [42, 70], [66, 72], [66, 108]]) + L([[44, 48], [58, 58], [50, 62]], 6) + H(46, 30);
    } else if (id === 'wall') {
      s += prop([[92, 8], [92, 110]]);
      s += end ? L([[30, 108], [76, 42]]) + L([[76, 42], [74, 60], [90, 46]], 6) + H(82, 34)
               : L([[30, 108], [68, 42]]) + L([[68, 42], [78, 44], [90, 46]], 6) + H(72, 32);
    } else {
      s += prop([[74, 40], [74, 108]]) + prop([[72, 40], [96, 40]]) + prop([[94, 40], [94, 108]]);
      const u = end ? 7 : 0;
      s += L([[46, 28 - u], [46, 64 - u], [46, 88 - u], [44 + (end ? 4 : 0), 104 - u], [58, 108]]) + L([[46, 36 - u], [62, 46 - u], [74, 42]], 6) + H(46, 16 - u);
    }
    s += `<line x1="4" y1="110" x2="116" y2="110" stroke="var(--prop)" stroke-width="3" stroke-linecap="round"/>`;
    return `<svg viewBox="0 0 120 116" role="img" aria-label="${esc(EX[id].name + (end ? '，结束姿势' : '，开始姿势'))}" style="color:var(--fig)">${s}</svg>`;
  }

  // ---------- state ----------
  let localOK = true;
  function load() {
    let s = null;
    try { s = JSON.parse(localStorage.getItem(KEY) || 'null'); } catch (e) { localOK = false; }
    s = s && typeof s === 'object' ? s : {};
    s.who = PEOPLE[s.who] ? s.who : null;
    s.p = s.p || {};
    Object.keys(PEOPLE).forEach(k => { s.p[k] = s.p[k] || { days: {}, safety: false }; s.p[k].days = s.p[k].days || {}; });
    return s;
  }
  const S = load();
  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) { localOK = false; }
    sync(S.who);
  }
  function sync(who) {
    if (!who || !window.CloudSync || !CloudSync.enabled) return;
    const P = S.p[who];
    // keep the row small: the last 120 days are plenty for the parent page and the monthly money
    const cut = new Date(); cut.setDate(cut.getDate() - 120); const c = dayStr(cut);
    const days = {}; Object.keys(P.days).filter(d => d >= c).forEach(d => { days[d] = P.days[d]; });
    CloudSync.push('fitness-' + who, { app: 'fitness', who, name: PEOPLE[who].name, avatar: PEOPLE[who].avatar, rate: RATE, days, updated: Date.now() });
  }
  const me = () => S.p[S.who];
  const dayRec = (d = today()) => me().days[d] || { ex: {} };
  const isDone = h => !!h && EXS.every(e => h.ex && h.ex[e.id] && h.ex[e.id].ok);
  function monthMoney(P, ym) { return Object.keys(P.days).filter(d => d.startsWith(ym) && isDone(P.days[d])).length * RATE; }
  function streak(P) {
    let n = 0; const d = new Date();
    if (!isDone(P.days[dayStr(d)])) d.setDate(d.getDate() - 1);
    while (isDone(P.days[dayStr(d)])) { n++; d.setDate(d.getDate() - 1); }
    return n;
  }
  function weekCount(P) {   // Monday-based week
    const d = new Date(), back = (d.getDay() + 6) % 7; let n = 0;
    for (let i = 0; i <= back; i++) { const x = new Date(); x.setDate(x.getDate() - i); if (isDone(P.days[dayStr(x)])) n++; }
    return n;
  }
  const ym = (d = new Date()) => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');

  // ---------- speech ----------
  function speak(t) {
    try {
      if (!window.speechSynthesis) return;
      speechSynthesis.cancel();
      const u = new SpeechSynthesisUtterance(t); u.lang = 'zh-CN'; u.rate = 0.9;
      const v = speechSynthesis.getVoices().find(v => /zh[-_]CN/i.test(v.lang)); if (v) u.voice = v;
      speechSynthesis.speak(u);
    } catch (e) {}
  }
  let tt = null;
  function toast(m) { const o = document.querySelector('.toast'); if (o) o.remove(); const d = document.createElement('div'); d.className = 'toast'; d.textContent = m; document.body.appendChild(d); clearTimeout(tt); tt = setTimeout(() => d.remove(), 2600); }

  // ---------- pose model (loaded once, on first need) ----------
  let lmP = null;
  function landmarker() {
    if (!lmP) {
      lmP = (async () => {
        if (!window.Vision) await new Promise((res, rej) => { const s = document.createElement('script'); s.src = 'vendor/vision_bundle.js'; s.onload = res; s.onerror = () => rej(new Error('vision_load_failed')); document.head.appendChild(s); });
        const base = new URL('vendor/', location.href).href;
        const fileset = { wasmLoaderPath: base + 'vision_wasm_internal.js', wasmBinaryPath: base + 'vision_wasm_internal.wasm' };
        const opts = d => ({ baseOptions: { modelAssetPath: base + 'pose_landmarker_lite.task', delegate: d }, runningMode: 'VIDEO', numPoses: 1 });
        try { return await Vision.PoseLandmarker.createFromOptions(fileset, opts('GPU')); }
        catch (e) { return await Vision.PoseLandmarker.createFromOptions(fileset, opts('CPU')); }
      })();
      lmP.catch(() => { lmP = null; });
    }
    return lmP;
  }

  // play the video (muted, fast) and run the pose model on the frames we get;
  // at the same time draw a small copy with the skeleton into a canvas and record it for upload
  const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28], [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32]];
  async function processVideo(file, kind, ui) {
    const lm = await landmarker();
    const v = document.createElement('video');
    v.muted = true; v.playsInline = true; v.setAttribute('playsinline', ''); v.preload = 'auto';
    const url = URL.createObjectURL(file); v.src = url;
    await new Promise((res, rej) => { v.onloadeddata = res; v.onerror = () => rej(new Error('video_unreadable')); setTimeout(() => rej(new Error('video_timeout')), 20000); });
    const vw = v.videoWidth, vh = v.videoHeight;
    if (!vw || !vh) throw new Error('video_unreadable');
    const sc = Math.min(1, 480 / Math.max(vw, vh)), cw = Math.round(vw * sc / 2) * 2, ch = Math.round(vh * sc / 2) * 2;
    const cv = ui.canvas; cv.width = cw; cv.height = ch; const ctx = cv.getContext('2d');
    const dur = Number.isFinite(v.duration) ? Math.min(v.duration, MAX_SEC) : MAX_SEC;

    // recorder for the uploaded copy (skipped where the browser can't record a canvas)
    let rec = null, chunks = [], mime = '';
    try {
      if (window.MediaRecorder && cv.captureStream) {
        mime = ['video/mp4;codecs=avc1', 'video/mp4', 'video/webm;codecs=vp8', 'video/webm'].find(t => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(t)) || '';
        rec = new MediaRecorder(cv.captureStream(15), Object.assign({ videoBitsPerSecond: 700000 }, mime ? { mimeType: mime } : {}));
        rec.ondataavailable = e => { if (e.data && e.data.size) chunks.push(e.data); };
        rec.start(1000);
      }
    } catch (e) { rec = null; }

    const frames = []; let lastT = -1, thumb = null, stop = false, slow = 0, lastTs = 0;
    v.playbackRate = 2;
    const draw = (pts) => {
      ctx.drawImage(v, 0, 0, cw, ch);
      if (!pts) return;
      ctx.lineWidth = Math.max(3, cw / 120); ctx.strokeStyle = '#ffd34d'; ctx.lineCap = 'round';
      BONES.forEach(([a, b]) => { const p = pts[a], q = pts[b]; if (p.visibility > 0.5 && q.visibility > 0.5) { ctx.beginPath(); ctx.moveTo(p.x * cw, p.y * ch); ctx.lineTo(q.x * cw, q.y * ch); ctx.stroke(); } });
      ctx.fillStyle = '#ff6a3d';
      pts.forEach((p, i) => { if (i >= 11 && p.visibility > 0.5) { ctx.beginPath(); ctx.arc(p.x * cw, p.y * ch, ctx.lineWidth * 0.9, 0, 7); ctx.fill(); } });
    };
    await new Promise((resolve) => {
      const finish = () => { if (stop) return; stop = true; try { v.pause(); } catch (e) {} resolve(); };
      v.onended = finish;
      const tick = () => {
        if (stop) return;
        const t = v.currentTime;
        if (t !== lastT) {
          // frames too far apart (slow phone): play slower so no rep slips between two looks
          if (lastT >= 0 && t - lastT > 0.45 && v.playbackRate > 0.5) v.playbackRate = Math.max(0.5, v.playbackRate / 2);
          lastT = t;
          let ts = performance.now(); if (ts <= lastTs) ts = lastTs + 1; lastTs = ts;
          let r = null; try { r = lm.detectForVideo(v, ts); } catch (e) {}
          const took = performance.now() - ts;
          if (took > 90 && ++slow > 5 && v.playbackRate > 1) v.playbackRate = 1;   // slow phone: don't skip too many frames
          const pts = r && r.landmarks && r.landmarks[0];
          frames.push({ t: t * 1000, lm: pts ? pts.map(p => ({ x: p.x * vw, y: p.y * vh, visibility: p.visibility == null ? 1 : p.visibility })) : null });
          draw(pts);
          if (!thumb && pts && t > Math.min(2, dur / 3)) { try { cv.toBlob(b => { thumb = b; }, 'image/jpeg', 0.7); } catch (e) {} }
          ui.progress(Math.min(1, t / dur));
        }
        if (t >= dur) return finish();
        requestAnimationFrame(tick);
      };
      // the first inference is slow (model warm-up): do it on the paused first frame, or the video
      // would run on for seconds and the first reps would be skipped
      try { lastTs = performance.now(); lm.detectForVideo(v, lastTs); } catch (e) {}
      v.play().then(() => requestAnimationFrame(tick)).catch(() => {
        // autoplay refused: step through by seeking instead (slower but works everywhere)
        let t = 0; const step = 1 / 8;
        const next = () => { if (stop) return; if (t > dur) return finish(); v.currentTime = t; t += step; };
        v.onseeked = () => { tick(); next(); }; next();
      });
      setTimeout(finish, (dur / 1 + 30) * 1000);   // safety net
    });
    let clip = null;
    if (rec) {
      await new Promise(res => { rec.onstop = res; try { rec.stop(); } catch (e) { res(); } setTimeout(res, 3000); });
      if (chunks.length) clip = new Blob(chunks, { type: (mime || chunks[0].type || 'video/webm').split(';')[0] });
    }
    if (!thumb) { try { thumb = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.7)); } catch (e) {} }
    URL.revokeObjectURL(url);
    return { frames, clip, thumb };
  }

  // ---------- screens ----------
  let screen = 'home', cur = null, last = null;
  function go(s, x) { screen = s; if (x !== undefined) cur = x; render(); window.scrollTo(0, 0); }

  function render() {
    if (!S.who) return whoScreen();
    if (!me().safety) return safetyScreen();
    ({ home, ex: exScreen, run: () => {}, result: resultScreen, report })[screen]();
  }

  function whoScreen() {
    $app.innerHTML = `<div class="hero"><div class="date">每天练一练 · 三个动作，强身健体</div><h1 style="font-size:34px;margin-top:6px">您好！请问您是？</h1></div>
      <div class="who">${Object.entries(PEOPLE).map(([k, p]) => `<button data-who="${k}"><span class="av">${p.avatar}</span>${p.name}<span class="go">›</span></button>`).join('')}</div>
      <p class="muted small" style="margin-top:18px">选一次就会记住。两个人用同一部手机也可以，主页底部能切换。</p>`;
    $app.querySelectorAll('[data-who]').forEach(b => { b.onclick = () => { S.who = b.dataset.who; save(); go('home'); }; });
  }

  function safetyScreen() {
    $app.innerHTML = `<div class="top"><h1>开始之前，请先看看</h1></div>
      <div class="card stack"><ul class="safe">
        <li><span class="i">🩺</span><span>有<b>高血压、心脏病、骨质疏松、关节问题</b>，或者<b>刚做过手术</b>的，先问问医生能不能做。</span></li>
        <li><span class="i">✋</span><span>做的时候如果<b>胸闷、头晕、哪里疼</b>，马上停下来休息。</span></li>
        <li><span class="i">🪑</span><span>用<b>结实、不会滑</b>的椅子，穿防滑的鞋，旁边不要有杂物。</span></li>
        <li><span class="i">🌬️</span><span>用力的时候<b>呼气</b>，不要憋气。</span></li></ul></div>
      <button class="btn" id="ok" style="margin-top:20px">我知道了</button>`;
    document.getElementById('ok').onclick = () => { speak('好的，我们开始吧'); me().safety = true; save(); go('home'); };
  }

  function saveWarning() {
    if (/MicroMessenger/i.test(navigator.userAgent)) return `<div class="warn">⚠️ 您正在微信里打开，微信可能会清掉记录、也录不了视频。请点右上角「···」→「在浏览器中打开」（苹果手机选 Safari），再「添加到主屏幕」。</div>`;
    if (!localOK) return `<div class="warn">⚠️ 这个浏览器存不了记录（可能是无痕模式）。请用手机自带的浏览器打开。</div>`;
    if (window.CloudSync && CloudSync.onOldSite) return `<div class="warn">⚠️ 这是旧地址，记录传不到孩子那里。<button class="link" id="mv">点这里换到新地址</button></div>`;
    return '';
  }
  function homeTip() {
    const isIOS = /iP(hone|ad|od)/.test(navigator.userAgent), standalone = navigator.standalone || (window.matchMedia && matchMedia('(display-mode: standalone)').matches);
    let off = false; try { off = !!localStorage.getItem(KEY + '-tip'); } catch (e) {}
    if (standalone || off || /MicroMessenger/i.test(navigator.userAgent)) return '';
    const how = isIOS ? '点 Safari 底部的「分享」按钮 →「添加到主屏幕」' : '点浏览器的菜单 →「添加到主屏幕」或「添加到桌面」';
    return `<div class="tip"><span>小提示：${how}，以后点桌面上的图标就能打开。</span><button id="tipx" aria-label="不再显示" style="color:var(--muted);font-size:24px;padding:0 6px">✕</button></div>`;
  }

  function home() {
    const P = me(), who = PEOPLE[S.who], h = dayRec(), done = isDone(h);
    const n = EXS.filter(e => h.ex[e.id] && h.ex[e.id].ok).length;
    const d = new Date();
    const C = 2 * Math.PI * 32, next = EXS.find(e => !(h.ex[e.id] && h.ex[e.id].ok));
    $app.innerHTML = `
      <div class="hero">
        <div class="row"><span class="av">${who.avatar}</span><div style="flex:1;min-width:0"><div class="date">${d.getMonth() + 1} 月 ${d.getDate()} 日 · 星期${wk[d.getDay()]}</div><h1>${who.name}</h1><div class="sub">${done ? '今天练完啦！👏' : n ? `今天还差 ${3 - n} 个动作` : '今天练一练吧'}</div></div>
          <div class="ring" aria-label="今天完成 ${n} 个，共 3 个"><svg viewBox="0 0 78 78"><circle cx="39" cy="39" r="32" fill="none" stroke="rgba(255,255,255,.55)" stroke-width="9"/>${n ? '' : '<!--'}<circle cx="39" cy="39" r="32" fill="none" stroke="${done ? 'var(--good)' : '#8a5a00'}" stroke-width="9" stroke-linecap="round" stroke-dasharray="${C * n / 3} ${C}"/>${n ? '' : '-->'}</svg><b>${n}/3</b></div></div>
        <div class="money" style="margin-top:18px"><span class="coin">¥</span><div><div class="lbl">这个月已经挣到</div><div class="yuan">¥${monthMoney(P, ym())}</div><div class="lbl">三个动作都做完，每天 +¥${RATE}</div></div></div>
      </div>
      <div class="stack">
        ${saveWarning()}
        ${done ? `<div class="banner good">🎉 今天三个动作都完成了<small>${RATE} 元已经记上，明天继续！</small></div>` : `<button class="btn" id="start">${n ? '继续' : '开始'}今天的训练</button>`}
        <div class="sec-h">今天的三个动作</div>
        ${EXS.map((e, i) => { const r = h.ex[e.id]; const ok = r && r.ok;
          return `<button class="ex ${ok ? 'done' : ''}" data-ex="${e.id}"><span class="pic"><span class="num">${ok ? '✓' : i + 1}</span>${fig(e.id, true)}</span><span class="t"><b>${e.name}</b><span>${ok ? `做了 ${r.reps} 个${r.good === r.reps ? ' · 很标准' : ''}` : '目标 ' + e.target}</span></span><span class="go" aria-hidden="true">${ok ? '✓' : '🎥'}</span></button>`; }).join('')}
        <div class="stats"><div class="stat"><b>${streak(P)}</b><span>连续天数</span></div><div class="stat"><b>${weekCount(P)}</b><span>本周练了几天</span></div></div>
        <button class="btn ghost" id="rep">📋 我的训练报告</button>
        ${homeTip()}
        <p class="foot">${syncLine()}</p>
        <p style="text-align:center"><button class="link" id="sw">不是${who.name}？换人</button></p>
      </div>`;
    const st = document.getElementById('start'); if (st && next) st.onclick = () => go('ex', next.id);
    $app.querySelectorAll('[data-ex]').forEach(b => { b.onclick = () => go('ex', b.dataset.ex); });
    document.getElementById('rep').onclick = () => go('report');
    document.getElementById('sw').onclick = () => { S.who = null; save(); render(); };
    const x = document.getElementById('tipx'); if (x) x.onclick = () => { try { localStorage.setItem(KEY + '-tip', '1'); } catch (e) {} x.parentNode.remove(); };
    const mv = document.getElementById('mv'); if (mv) mv.onclick = () => { location.href = CloudSync.moveUrl(KEY); };
    if (window.CloudSync && CloudSync.moved && !S.told) { S.told = 1; save(); setTimeout(() => toast('记录已经搬过来了 ✓'), 300); }
  }
  function syncLine() {
    if (!window.CloudSync || !CloudSync.enabled) return '记录保存在这部手机上';
    return CloudSync.status === 'error' ? '⚠️ 暂时没连上网，记录先存在手机上，联网后会自动传给孩子' : '记录会自动传给孩子 ✓';
  }

  function exScreen() {
    const e = EX[cur], r = dayRec().ex[e.id];
    $app.innerHTML = `<div class="top"><button class="back" id="bk">‹ 返回</button><h1>${e.name}</h1></div>
      <div class="stack">
        <div class="demo">${fig(e.id, false)}<span class="arrow">→</span>${fig(e.id, true)}</div>
        <div class="card stack">
          <ol class="steps">${e.steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol>
          <button class="btn ghost" id="say">🔊 读给我听</button>
        </div>
        <div class="howto"><span class="i">📱</span><span><b>怎么录：</b>${esc(e.cam)}。录好后点「使用视频」就行。</span></div>
        <p class="small muted">⚠️ ${esc(e.safe)}</p>
        ${r && r.ok ? `<div class="banner good" style="font-size:20px">今天已经完成了 ✓（${r.reps} 个）<small>想再录一次也可以</small></div>` : ''}
        <button class="btn" id="rec">🎥 开始录像</button>
        <p style="text-align:center"><button class="link" id="pk">已经录好了？从手机相册里选</button></p>
      </div>`;
    document.getElementById('bk').onclick = () => go('home');
    document.getElementById('say').onclick = () => speak(e.name + '。' + e.steps.join('。') + '。' + e.cam + '。');
    const pickFile = id => { const inp = document.getElementById(id); inp.value = ''; inp.click(); };
    document.getElementById('rec').onclick = () => { speechSynthesis && speechSynthesis.cancel && speechSynthesis.cancel(); pickFile('cam'); };
    document.getElementById('pk').onclick = () => pickFile('pick');
    landmarker().catch(() => {});   // start downloading the model while they read
  }

  async function run(id, file) {
    screen = 'run'; const e = EX[id];
    $app.innerHTML = `<div class="top"><h1>正在看您的动作…</h1></div>
      <div class="stack">
        <div class="stage"><canvas id="cv" width="320" height="240"></canvas></div>
        <div class="bar"><i id="pb"></i></div>
        <p class="small muted" id="msg" style="text-align:center">第一次要准备一下，请稍等（大约需要下载 20MB，建议连 WiFi）</p>
      </div>`;
    const pb = document.getElementById('pb'), msg = document.getElementById('msg');
    let out;
    try {
      await landmarker();
      msg.textContent = '手机正在数个数、看动作，请稍等…';
      out = await processVideo(file, id, { canvas: document.getElementById('cv'), progress: p => { pb.style.width = Math.round(p * 100) + '%'; } });
    } catch (err) {
      $app.innerHTML = `<div class="top"><h1>出了点问题</h1></div><div class="stack"><div class="warn">这段视频手机打不开或者看不了（${esc(err && err.message || err)}）。请再录一次试试；如果一直不行，换用手机自带的浏览器打开。</div><button class="btn" id="bk">返回</button></div>`;
      document.getElementById('bk').onclick = () => go('ex', id);
      return;
    }
    const a = FitAnalyze.analyze(id, out.frames);
    const P = me(), d = today();
    const h = P.days[d] = P.days[d] || { ex: {} }; h.ex = h.ex || {};
    const prev = h.ex[id];
    const rec = { ok: a.ok, reps: a.reps, good: a.good, tips: a.tips, at: hm(), sec: a.durSec || 0, tries: ((prev && prev.tries) || 0) + 1 };
    // a failed retry never takes away a finished exercise
    const keep = prev && prev.ok && !a.ok;
    if (!keep) h.ex[id] = rec; else prev.tries = rec.tries;
    const wasDone = !!h.done;
    h.done = isDone(h);
    if (h.done && !wasDone) h.doneAt = hm();
    save();
    last = { id, a, frames: out.frames, clip: out.clip, thumb: out.thumb, newlyDone: h.done && !wasDone, kept: keep, up: '' };
    go('result');
    if (a.ok && !keep) uploadLast(d);
    const words = a.ok ? `做得好！识别到 ${a.reps} 个。` + (h.done && !wasDone ? `今天三个动作都完成了，奖励 ${RATE} 元！` : '') : '这次没认出来，请按提示再录一次。';
    speak(words);
  }

  async function uploadLast(d) {
    const L = last, who = S.who;
    if (!L || !window.CloudSync || !CloudSync.enabled || (!L.clip && !L.thumb)) return;
    L.up = 'ing'; paintUp();
    try {
      const stamp = d + '-' + L.id + '-' + Date.now().toString(36);
      const ext = L.clip ? (/mp4/.test(L.clip.type) ? 'mp4' : 'webm') : '';
      const video = L.clip ? await CloudSync.upload('fitness-videos', `${who}/${stamp}.${ext}`, L.clip) : '';
      const thumb = L.thumb ? await CloudSync.upload('fitness-videos', `${who}/${stamp}.jpg`, L.thumb) : '';
      const r = S.p[who].days[d] && S.p[who].days[d].ex[L.id];
      if (r) { if (video) r.video = video; if (thumb) r.thumb = thumb; S.who === who ? save() : sync(who); }
      L.up = 'ok';
    } catch (e) { L.up = 'fail'; L.err = e && (e.message || e.code) || String(e); }
    paintUp();
  }
  function paintUp() {
    const el = document.getElementById('up'); if (!el || !last) return;
    const L = last;
    el.innerHTML = L.up === 'ing' ? `正在把视频传给孩子… ${L.pct ? L.pct + '%' : ''}` : L.up === 'ok' ? '✓ 视频已经传给孩子了' :
      L.up === 'fail' ? `视频没传上去（网络不好）。奖励照样算。<button class="link" id="retry">再传一次</button>` : '';
    const b = document.getElementById('retry'); if (b) b.onclick = () => uploadLast(today());
  }

  const REASON = {
    nobody: ['画面里没找到人', '把手机放远一点，让整个人都在画面里', '光线亮一点，不要背对窗户'],
    partial: ['身体有一部分没拍到', '手机放远一点、放低一点，从头到脚都要拍到'],
    nomove: ['没看出来在做动作', '侧着身子对着手机', '动作做大一点、慢一点'],
    few: ['个数不够']
  };
  function resultScreen() {
    const L = last; if (!L) return go('home');
    const e = EX[L.id], a = L.a;
    const nextEx = EXS.find(x => !(dayRec().ex[x.id] && dayRec().ex[x.id].ok));
    let body;
    if (a.ok) {
      const tips = a.tips.length ? a.tips.map(t => `<li>💡 ${esc(t)}</li>`).join('') : '<li class="ok">👍 动作很标准，继续保持！</li>';
      body = `<div class="card res"><div class="big">🎉</div><h2>${e.name} 完成！</h2><p class="n">识别到 <b>${a.reps}</b> 个</p><p class="small muted" style="font-weight:700">${a.good === a.reps ? '每个都很标准' : `其中 ${a.good} 个很标准`}</p></div>
        <ul class="tips">${tips}</ul>
        ${L.newlyDone ? `<div class="banner good">💰 今天三个动作都完成了！<small>奖励 ${RATE} 元已经记上</small></div>` : ''}
        <p class="up" id="up"></p>
        ${nextEx ? `<button class="btn" id="nx">下一个：${nextEx.name} ›</button>` : ''}
        <button class="btn ${nextEx ? 'ghost' : ''}" id="hm">回到主页</button>`;
    } else {
      const R = REASON[a.reason] || REASON.nomove;
      const head = a.reason === 'few' ? `只认出 ${a.reps} 个，至少要 ${FitAnalyze.MIN_REPS} 个` : R[0];
      body = `<div class="card res"><div class="big">🤔</div><h2>这次没认出来</h2><p class="n">${esc(head)}</p></div>
        <ul class="tips">${(a.reason === 'few' ? ['再录一次，做满 ' + e.target, '侧着身子对着手机，动作慢一点'] : R.slice(1)).map(t => `<li>📱 ${esc(t)}</li>`).join('')}</ul>
        ${L.kept ? '<p class="small muted" style="text-align:center">今天之前已经完成过这个动作，奖励不受影响。</p>' : ''}
        <button class="btn" id="again">🎥 再录一次</button>
        <button class="btn ghost" id="hm">回到主页</button>`;
    }
    $app.innerHTML = `<div class="top"><h1>${e.name}</h1></div><div class="stack">${body}<button class="btn ghost" id="say">🔊 读给我听</button></div>`;
    const on = (id, f) => { const b = document.getElementById(id); if (b) b.onclick = f; };
    on('nx', () => go('ex', nextEx.id)); on('hm', () => go('home')); on('again', () => go('ex', L.id));
    on('say', () => speak(a.ok ? `${e.name}完成，识别到${a.reps}个。` + (a.tips.length ? '要注意：' + a.tips.join('，') : '动作很标准') : '这次没认出来。' + (REASON[a.reason] || REASON.nomove).join('，')));
    paintUp();
  }

  function reportText() {
    const P = me(), who = PEOPLE[S.who], now = new Date(), m = ym(now);
    const days = Object.keys(P.days).filter(d => d.startsWith(m)).sort();
    const done = days.filter(d => isDone(P.days[d]));
    const sum = {}; EXS.forEach(e => { sum[e.id] = { n: 0, reps: 0, good: 0 }; });
    days.forEach(d => EXS.forEach(e => { const r = (P.days[d].ex || {})[e.id]; if (r && r.ok) { sum[e.id].n++; sum[e.id].reps += r.reps; sum[e.id].good += r.good; } }));
    const tips = {}; days.forEach(d => EXS.forEach(e => { const r = (P.days[d].ex || {})[e.id]; (r && r.ok && r.tips || []).forEach(t => { const k = e.name + '：' + t; tips[k] = (tips[k] || 0) + 1; }); }));
    const topTips = Object.entries(tips).sort((a, b) => b[1] - a[1]).slice(0, 3);
    return `【${who.name}的训练报告 · ${now.getMonth() + 1} 月】\n` +
      `本月练完 ${done.length} 天，连续 ${streak(P)} 天，本周 ${weekCount(P)} 天\n` +
      `本月奖励：¥${done.length * RATE}\n` +
      EXS.map(e => `· ${e.name}：${sum[e.id].n} 天，共 ${sum[e.id].reps} 个（标准 ${sum[e.id].good} 个）`).join('\n') +
      (topTips.length ? '\n常见问题：' + topTips.map(([k, c]) => `${k}（${c} 次）`).join('；') : '') +
      `\n今天：${isDone(P.days[today()]) ? '✓ 已完成' : '还没练完'}`;
  }
  function report() {
    const P = me(), now = new Date(), y = now.getFullYear(), mo = now.getMonth();
    const first = new Date(y, mo, 1), nd = new Date(y, mo + 1, 0).getDate(), pad = (first.getDay() + 6) % 7;
    let cells = ['一', '二', '三', '四', '五', '六', '日'].map(w => `<div class="h">${w}</div>`).join('') + '<div></div>'.repeat(pad);
    for (let i = 1; i <= nd; i++) {
      const ds = dayStr(new Date(y, mo, i)), h = P.days[ds], part = h && h.ex && Object.values(h.ex).some(r => r && r.ok);
      cells += `<div class="d ${isDone(h) ? 'ok' : part ? 'part' : ''} ${ds === today() ? 'today' : ''}">${i}</div>`;
    }
    const prev = new Date(y, mo - 1, 1);
    $app.innerHTML = `<div class="top"><button class="back" id="bk">‹ 返回</button><h1>我的训练报告</h1></div>
      <div class="stack">
        <div class="money"><span class="coin">¥</span><div><div class="lbl">${mo + 1} 月已经挣到</div><div class="yuan">¥${monthMoney(P, ym())}</div><div class="lbl">${prev.getMonth() + 1} 月：¥${monthMoney(P, ym(prev))}</div></div></div>
        <div class="card"><div class="cal">${cells}</div><p class="small muted" style="margin-top:10px">黄色实心：三个动作都完成；黄圈：做了一部分</p></div>
        <div class="card stack"><pre class="rep" id="rt">${esc(reportText())}</pre><button class="btn" id="cp">复制，发给孩子</button></div>
      </div>`;
    document.getElementById('bk').onclick = () => go('home');
    document.getElementById('cp').onclick = async () => {
      const t = reportText();
      try { await navigator.clipboard.writeText(t); toast('已复制，打开微信粘贴就行'); }
      catch (e) { const r = document.createRange(); r.selectNodeContents(document.getElementById('rt')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); toast('请长按选中的文字复制'); }
    };
  }

  // the two hidden file inputs (camera / album) both lead to the analysis of the exercise on screen
  ['cam', 'pick'].forEach(id => { const inp = document.getElementById(id); inp.onchange = () => { const f = inp.files && inp.files[0]; if (f && screen === 'ex' && EX[cur]) run(cur, f); }; });

  render();
  // register right away so the parent page lists this person even before the first workout
  setTimeout(() => { if (S.who) sync(S.who); }, 1500);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && screen === 'home') render(); });

  window.__fitness = { S, analyzeFrames: FitAnalyze.analyze, processVideo, landmarker, last: () => last };   // for tests
})();
