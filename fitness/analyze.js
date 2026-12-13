/* 动作分析：把一段视频里每一帧的人体关键点（MediaPipe Pose 33 点）变成「做了几个、做得怎么样」。
 * 纯函数，不碰页面，浏览器里是 window.FitAnalyze，Node 里 require() 用来做单元测试。
 * 每个动作选一个随动作上下起伏的信号（膝盖角度、手肘角度、脚跟抬高），
 * 用「回差」计数：信号从低位升到高位算一个；再按每个的最高/最低点检查动作质量。 */
(function (root) {
  'use strict';
  // MediaPipe Pose landmark indices: [left, right]
  const P = { sh: [11, 12], el: [13, 14], wr: [15, 16], hip: [23, 24], knee: [25, 26], ank: [27, 28], heel: [29, 30], toe: [31, 32] };
  const VIS = 0.5;

  function angle(a, b, c) {   // angle at b, in degrees
    const v1x = a.x - b.x, v1y = a.y - b.y, v2x = c.x - b.x, v2y = c.y - b.y;
    const d = Math.hypot(v1x, v1y) * Math.hypot(v2x, v2y);
    if (!d) return NaN;
    return Math.acos(Math.max(-1, Math.min(1, (v1x * v2x + v1y * v2y) / d))) * 180 / Math.PI;
  }
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  // trunk lean: angle between hip→shoulder and straight up
  const lean = (sh, hip) => Math.abs(Math.atan2(sh.x - hip.x, hip.y - sh.y)) * 180 / Math.PI;

  function median(a) { const s = a.slice().sort((x, y) => x - y); const n = s.length; return n ? (n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2) : NaN; }
  function pct(a, p) { const s = a.filter(Number.isFinite).sort((x, y) => x - y); if (!s.length) return NaN; return s[Math.min(s.length - 1, Math.max(0, Math.round(p * (s.length - 1))))]; }
  // fill gaps (NaN) by linear interpolation, then a 5-point running median against jitter
  function clean(v) {
    const out = v.slice(); let last = -1;
    for (let i = 0; i < out.length; i++) {
      if (!Number.isFinite(out[i])) continue;
      if (last >= 0 && i - last > 1) for (let j = last + 1; j < i; j++) out[j] = out[last] + (out[i] - out[last]) * (j - last) / (i - last);
      else if (last < 0) for (let j = 0; j < i; j++) out[j] = out[i];
      last = i;
    }
    if (last < 0) return out;
    for (let j = last + 1; j < out.length; j++) out[j] = out[last];
    return out.map((_, i) => median(out.slice(Math.max(0, i - 2), i + 3)));
  }

  // frames: [{t (ms), lm: [{x,y,visibility}] in pixels | null}]
  // pick the body side the camera sees best for the joints this exercise needs
  function side(frames, joints) {
    let s = [0, 0];
    frames.forEach(f => { if (!f.lm) return; [0, 1].forEach(k => joints.forEach(j => { s[k] += (f.lm[P[j][k]] || {}).visibility || 0; })); });
    return s[1] > s[0] ? 1 : 0;
  }
  function pts(f, k, joints, both) {
    if (!f.lm) return null;
    const o = {};
    for (const j of joints) {
      const ok = q => q && !(q.visibility != null && q.visibility < VIS);
      const a = f.lm[P[j][k]], b = f.lm[P[j][1 - k]];
      // midpoint of left and right when both are seen (steadier), else the side we trust
      if (both && ok(a) && ok(b)) o[j] = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, visibility: 1 };
      else if (ok(a)) o[j] = a; else return null;
    }
    return o;
  }

  // reps by hysteresis between the signal's own low and high levels
  function reps(sig, times, minAmp) {
    const lo = pct(sig, 0.1), hi = pct(sig, 0.9), amp = hi - lo;
    if (!(amp >= minAmp)) return { lo, hi, amp, list: [] };
    const up = lo + amp * 0.6, down = lo + amp * 0.35;
    const list = []; let state = sig[0] >= up ? 'high' : 'low', start = 0, peak = -1;
    for (let i = 0; i < sig.length; i++) {
      if (state === 'low' && sig[i] >= up) { state = 'high'; peak = i; }
      else if (state === 'high') {
        if (sig[i] > sig[peak]) peak = i;
        if (sig[i] <= down) { if (peak >= 0) list.push({ from: start, peak, to: i }); state = 'low'; start = i; peak = -1; }
      }
      if (state === 'low' && sig[i] < sig[start]) start = i;
    }
    if (state === 'high' && peak >= 0) list.push({ from: start, peak, to: sig.length - 1 });   // ended at the top
    // drop flickers shorter than 0.6 s
    return { lo, hi, amp, list: list.filter(r => times[r.to] - times[r.from] >= 600 || r.to === sig.length - 1 && times[r.peak] - times[r.from] >= 300) };
  }

  const EX = {
    // 坐姿起立：膝盖角度坐着约 90°，站直约 170°
    sit: {
      joints: ['sh', 'hip', 'knee', 'ank'], minAmp: 35,
      signal: p => angle(p.hip, p.knee, p.ank),
      judge(r, s, P2) {
        const tips = [], peakKnee = s[r.peak], fromKnee = s[r.from];
        const lean0 = P2[r.peak] ? lean(P2[r.peak].sh, P2[r.peak].hip) : 0;
        if (peakKnee < 150) tips.push('没有完全站直');
        if (fromKnee > 120) tips.push('坐得不够低');
        if (lean0 > 30) tips.push('站起来后身体前倾');
        return tips;
      }
    },
    // 靠墙俯卧撑：手肘伸直约 170°，弯下去 90–120°；身体（肩-髋-踝）要直
    wall: {
      joints: ['sh', 'el', 'wr', 'hip', 'ank'], minAmp: 25,
      signal: p => 180 - angle(p.sh, p.el, p.wr),
      judge(r, s, P2) {
        const tips = [], elbow = 180 - s[r.peak];
        const body = P2[r.peak] ? angle(P2[r.peak].sh, P2[r.peak].hip, P2[r.peak].ank) : 180;
        if (elbow > 125) tips.push('手臂弯得不够');
        if (body < 150) tips.push('身体没有保持一条直线');
        return tips;
      }
    },
    // 扶椅提踵：脚跟离地时整个人升高几厘米。侧面拍时另一条腿被挡住、脚上的点很不稳，
    // 所以看肩膀和髋部的中点升高多少，用整段视频的躯干长度（肩到髋）做尺子
    heel: {
      joints: ['sh', 'hip'], both: true, minAmp: 0.035,
      signal: (p, torso) => -(p.sh.y + p.hip.y) / 2 / torso,
      judge(r, s, P2, base) {
        const tips = [];
        if (s[r.peak] - base < 0.05) tips.push('脚跟抬得不够高');
        return tips;
      }
    }
  };

  const MIN_REPS = 5;
  const NAMES = { sit: '坐姿起立', wall: '靠墙俯卧撑', heel: '扶椅提踵' };

  function analyze(kind, frames) {
    const ex = EX[kind];
    const n = frames.length, seen = frames.filter(f => f.lm).length;
    const out = { kind, frames: n, seenRate: n ? seen / n : 0, reps: 0, good: 0, ok: false, tips: [], repList: [] };
    if (!n || out.seenRate < 0.3) { out.reason = 'nobody'; return out; }
    const k = side(frames, ex.joints);
    const P2 = frames.map(f => pts(f, k, ex.joints, ex.both));
    const usable = P2.filter(Boolean).length;
    if (usable < n * 0.3) { out.reason = 'partial'; return out; }
    const times = frames.map(f => f.t);
    const torso = median(P2.filter(p => p && p.sh && p.hip).map(p => dist(p.sh, p.hip))) || 1;
    const s = clean(P2.map(p => (p ? ex.signal(p, torso) : NaN)));
    const R = reps(s, times, ex.minAmp);
    const count = {};
    R.list.forEach(r => {
      const tips = ex.judge(r, s, P2, R.lo);
      const dur = (times[r.to] - times[r.from]) / 1000;
      if (r.to !== s.length - 1 && dur < 1.2) tips.push('做得太快了');
      tips.forEach(t => { count[t] = (count[t] || 0) + 1; });
      out.repList.push({ t: Math.round(times[r.peak]), good: !tips.length, tips });
    });
    out.reps = R.list.length;
    out.good = out.repList.filter(r => r.good).length;
    out.amp = R.amp;
    out.side = k ? 'right' : 'left';
    // a tip counts when it happens on at least a third of the reps
    out.tips = Object.entries(count).filter(([, c]) => c >= Math.max(1, out.reps / 3)).sort((a, b) => b[1] - a[1]).map(([t]) => t);
    out.ok = out.reps >= MIN_REPS;
    if (!out.ok) out.reason = out.reps ? 'few' : 'nomove';
    out.durSec = Math.round((times[n - 1] - times[0]) / 1000);
    return out;
  }

  const api = { analyze, angle, reps, clean, MIN_REPS, NAMES, P };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.FitAnalyze = api;
})(typeof window !== 'undefined' ? window : this);
