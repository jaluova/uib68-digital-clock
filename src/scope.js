/**
 * 精简双模式示波器 / 5通道逻辑分析仪渲染器
 * - mode === 'logic': 555 1Hz, 秒进 3Y, 分进 4Y, 时进 M10, 23归零 ~M24
 * - mode === 'analog': LM555 Vc 充放电 + Vout 方波
 */

const FONT_MONO = '"JetBrains Mono", "SF Mono", Menlo, ui-monospace, monospace';
const FONT_SANS = '-apple-system, BlinkMacSystemFont, "PingFang SC", sans-serif';

const RGBA_CACHE = new Map();
function hexToRgba(hex, alpha) {
  const key = `${hex}|${alpha}`;
  const cached = RGBA_CACHE.get(key);
  if (cached) return cached;
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  const out = Number.isFinite(n)
    ? `rgba(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}, ${alpha})`
    : `rgba(56, 189, 248, ${alpha})`;
  RGBA_CACHE.set(key, out);
  return out;
}

export const LOGIC_SCOPE_LAYOUT = { padL: 108, padR: 12, padT: 24, padB: 22 };

export const LOGIC_CHANNELS = [
  { key: 'clk', label: '555 1Hz OUT', color: '#4c94ff', holeId: 'B-J57', zoom: '555' },
  { key: 'st3y', label: '秒进 3Y (1/60)', color: '#fb923c', holeId: 'M-B48', zoom: 'sec' },
  { key: 'mt4y', label: '分进 1Y (/60m)', color: '#c084fc', holeId: 'M-G44', zoom: 'min' },
  { key: 'hrM10', label: '时进 M10 (=9)', color: '#f472b6', holeId: 'L-B-J21', zoom: 'hour-cnt' },
  { key: 'hrM24', label: '23归零 ~M24', color: '#34d399', holeId: 'L-B-I11', zoom: 'hour-cnt' },
];

const _backdropCache = new Map();
function getStaticBackdrop(key, bw, bh, dpr, paintFn) {
  if (
    typeof document === 'undefined' ||
    typeof document.createElement !== 'function'
  ) {
    return null;
  }
  const entry = _backdropCache.get(key);
  if (entry && entry.bw === bw && entry.bh === bh) {
    return entry.canvas;
  }
  const off = document.createElement('canvas');
  const octx = off.getContext?.('2d');
  if (!octx) return null;
  off.width = bw;
  off.height = bh;
  if (typeof octx.setTransform === 'function') {
    octx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  paintFn(octx);
  if (_backdropCache.size > 6) _backdropCache.clear();
  _backdropCache.set(key, { bw, bh, canvas: off });
  return off;
}

function roundedRectPath(ctx, x, y, w, h, r) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.lineTo(x + w - rr, y);
  ctx.arcTo?.(x + w, y, x + w, y + rr, rr);
  if (!ctx.arcTo) ctx.lineTo(x + w, y + rr);
  ctx.lineTo(x + w, y + h - rr);
  ctx.arcTo?.(x + w, y + h, x + w - rr, y + h, rr);
  if (!ctx.arcTo) ctx.lineTo(x + w - rr, y + h);
  ctx.lineTo(x + rr, y + h);
  ctx.arcTo?.(x, y + h, x, y + h - rr, rr);
  if (!ctx.arcTo) ctx.lineTo(x, y + h - rr);
  ctx.lineTo(x, y + rr);
  ctx.arcTo?.(x, y, x + rr, y, rr);
  if (!ctx.arcTo) ctx.lineTo(x + rr, y);
  ctx.closePath();
}

function fillPill(ctx, x, y, w, h, r, fill, stroke = null) {
  ctx.fillStyle = fill;
  if (typeof ctx.arcTo === 'function') {
    roundedRectPath(ctx, x, y, w, h, r);
    ctx.fill();
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  } else {
    ctx.fillRect(x, y, w, h);
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = 1;
      ctx.strokeRect(x, y, w, h);
    }
  }
}

function prepareLogicalSize(canvas, ctx) {
  let w = canvas.width || 460;
  let h = canvas.height || 244;
  let bw = w;
  let bh = h;
  let dpr = 1;
  if (typeof canvas.getBoundingClientRect === 'function' && typeof window !== 'undefined' && typeof ctx.setTransform === 'function') {
    const rect = canvas.getBoundingClientRect();
    if (rect.width > 40 && rect.height > 40) {
      dpr = Math.min(window.devicePixelRatio || 1, 2.5);
      bw = Math.round(rect.width * dpr);
      bh = Math.round(rect.height * dpr);
      if (canvas.width !== bw || canvas.height !== bh) {
        canvas.width = bw;
        canvas.height = bh;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      w = rect.width;
      h = rect.height;
    }
  }
  return { w, h, bw, bh, dpr };
}

function drawBackground(ctx, w, h) {
  if (typeof ctx.createLinearGradient === 'function') {
    const bg = ctx.createLinearGradient(0, 0, 0, h);
    bg.addColorStop(0, '#0f1217');
    bg.addColorStop(1, '#14171d');
    ctx.fillStyle = bg;
  } else {
    ctx.fillStyle = '#11141a';
  }
  ctx.fillRect(0, 0, w, h);
}

export function renderScope(canvas, sim, analysis, scopeMode = 'logic', options = {}) {
  const ctx = canvas.getContext('2d');
  const dims = prepareLogicalSize(canvas, ctx);

  if (scopeMode === 'analog') {
    const freqTxt = analysis.theory ? `${analysis.theory.freq.toFixed(2)} Hz` : '--';
    renderAnalogScope(ctx, dims, sim, analysis, {
      mode: 'analog',
      vcKey: 'vc',
      outKey: 'vout',
      vcLabel: 'Vc(t)',
      outLabel: 'OUT',
      outColor: '#4c94ff',
      vcColor: '#fbbf24',
      metricTag: analysis.canOscillate ? `f = ${freqTxt}` : analysis.badgeText,
      threshHigh: 5 * (2 / 3),
      threshHighLabel: '2/3 Vcc (3.33V)',
      threshLow: 5 * (1 / 3),
      threshLowLabel: '1/3 Vcc (1.67V)',
    });
  } else {
    renderLogicAnalyzer(ctx, dims, sim, analysis, options?.activeChannelKey || null);
  }
}

function paintAnalogBackdrop(bctx, w, h, windowSec, cfg) {
  const padL = 34;
  const padR = 12;
  const padT = 28;
  const padB = 22;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  const vMax = 5.6;
  const vMin = -0.45;
  const vToY = (v) => padT + ((vMax - v) / (vMax - vMin)) * plotH;

  drawBackground(bctx, w, h);

  bctx.fillStyle = 'rgba(23, 26, 32, 0.92)';
  bctx.fillRect(0, 0, w, padT - 2);
  bctx.strokeStyle = 'rgba(148, 163, 184, 0.14)';
  bctx.lineWidth = 1;
  bctx.beginPath();
  bctx.moveTo(0, padT - 2);
  bctx.lineTo(w, padT - 2);
  bctx.stroke();

  bctx.fillStyle = 'rgba(10, 12, 16, 0.36)';
  bctx.fillRect(padL, padT, plotW, plotH);

  bctx.font = `500 9.5px ${FONT_MONO}`;
  for (let v = 0; v <= 5; v += 1) {
    const y = Math.round(vToY(v)) + 0.5;
    bctx.strokeStyle = v === 0 || v === 5 ? 'rgba(148, 163, 184, 0.16)' : 'rgba(148, 163, 184, 0.08)';
    bctx.lineWidth = 1;
    bctx.beginPath();
    bctx.moveTo(padL, y);
    bctx.lineTo(padL + plotW, y);
    bctx.stroke();
    bctx.fillStyle = '#64748b';
    bctx.fillText(`${v}V`, 8, y + 3.5);
  }

  for (let dt = 0; dt <= windowSec; dt += 0.5) {
    const x = Math.round(padL + (dt / windowSec) * plotW) + 0.5;
    const isMajor = Math.abs(dt - Math.round(dt)) < 0.01;
    bctx.strokeStyle = isMajor ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.06)';
    bctx.beginPath();
    bctx.moveTo(x, padT);
    bctx.lineTo(x, padT + plotH);
    bctx.stroke();
  }

  bctx.save();
  bctx.setLineDash([4, 4]);
  bctx.lineWidth = 1;
  bctx.font = `500 9.5px ${FONT_SANS}`;
  if (cfg.threshHigh !== null) {
    const yh = vToY(cfg.threshHigh);
    bctx.strokeStyle = 'rgba(250, 204, 21, 0.34)';
    bctx.beginPath();
    bctx.moveTo(padL, yh);
    bctx.lineTo(padL + plotW, yh);
    bctx.stroke();
    bctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
    bctx.fillText(cfg.threshHighLabel, padL + 6, yh - 5);
  }
  if (cfg.threshLow !== null) {
    const yl = vToY(cfg.threshLow);
    bctx.strokeStyle = 'rgba(250, 204, 21, 0.34)';
    bctx.beginPath();
    bctx.moveTo(padL, yl);
    bctx.lineTo(padL + plotW, yl);
    bctx.stroke();
    bctx.fillStyle = 'rgba(253, 224, 71, 0.72)';
    bctx.fillText(cfg.threshLowLabel, padL + 6, yl + 11);
  }
  bctx.restore();

  bctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  bctx.lineWidth = 1;
  bctx.strokeRect(padL, padT, plotW, plotH);

  bctx.fillStyle = '#64748b';
  bctx.font = `500 9.5px ${FONT_MONO}`;
  bctx.fillText(`-${windowSec.toFixed(1)}s`, padL, h - 6);
  bctx.fillText('0.5s/div', padL + plotW * 0.45, h - 6);
}

// Build the two polylines once for both fill and stroke. Keep both sides
// of every output edge. On the capacitor curve, each intervening sample
// bounds the slope of the next segment, to within 0.04 device pixels.
// A reversal always starts a new segment, even at subpixel amplitude.
function analogLines(hist, start, xOf, yOf, dpr) {
  const out = [];
  const vc = [];
  const tolerance = 0.04 / dpr;
  let low = -Infinity;
  let high = Infinity;
  let x0 = xOf(hist[start].t);
  let y0 = yOf(hist[start].vc);
  let prevX = x0;
  let prevY = y0;
  let direction = 0;
  vc.push(x0, y0);
  for (let i = start; i < hist.length; i++) {
    const pt = hist[i];
    const x = xOf(pt.t);
    if (i === start || i === hist.length - 1 ||
        pt.vout !== hist[i - 1].vout || pt.vout !== hist[i + 1].vout) {
      out.push(x, yOf(pt.vout));
    }
    if (i === start) continue;
    const y = yOf(pt.vc);
    const slope = (y - y0) / (x - x0);
    if (slope < low || slope > high || (y - prevY) * direction < 0 || x <= prevX) {
      vc.push(prevX, prevY);
      x0 = prevX;
      y0 = prevY;
      low = -Infinity;
      high = Infinity;
    }
    if (x > x0) {
      low = Math.max(low, (y - y0 - tolerance) / (x - x0));
      high = Math.min(high, (y - y0 + tolerance) / (x - x0));
    }
    if (y !== prevY) direction = y - prevY;
    prevX = x;
    prevY = y;
  }
  vc.push(prevX, prevY);
  return { out, vc };
}

function fillAndTrace(ctx, line, endX, yZero) {
  ctx.beginPath();
  ctx.moveTo(line[0], yZero);
  for (let i = 0; i < line.length; i += 2) ctx.lineTo(line[i], line[i + 1]);
  ctx.lineTo(endX, yZero);
  ctx.closePath();
  ctx.fill();
  ctx.beginPath();
  ctx.moveTo(line[0], line[1]);
  for (let i = 2; i < line.length; i += 2) ctx.lineTo(line[i], line[i + 1]);
}

function renderAnalogScope(ctx, dims, sim, analysis, cfg) {
  const { w, h, bw, bh, dpr } = dims;
  const padL = 34;
  const padR = 12;
  const padT = 28;
  const padB = 22;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  const vMax = 5.6;
  const vMin = -0.45;
  const vToY = (v) => padT + ((vMax - v) / (vMax - vMin)) * plotH;
  const windowSec = sim.maxAnalogWindow;

  const canBlit = typeof ctx.drawImage === 'function';
  const cachedBg = canBlit
    ? getStaticBackdrop(`${cfg.mode}|${w}|${h}|${dpr}`, bw, bh, dpr, (octx) => paintAnalogBackdrop(octx, w, h, windowSec, cfg))
    : null;
  if (cachedBg) ctx.drawImage(cachedBg, 0, 0, w, h);
  else paintAnalogBackdrop(ctx, w, h, windowSec, cfg);

  const curVc = sim.vc;
  const curOut = sim.vOut;

  ctx.font = `600 10px ${FONT_MONO}`;
  fillPill(ctx, 10, 5, 6, 14, 2, cfg.vcColor);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(`${cfg.vcLabel} ${curVc.toFixed(2)}V`, 21, 15.5);

  const outX = w < 355 ? 101 : 128;
  fillPill(ctx, outX, 5, 6, 14, 2, cfg.outColor);
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText(`${cfg.outLabel} ${curOut > 2.5 ? 'HI' : 'LO'}`, outX + 11, 15.5);

  const tagText = cfg.metricTag;
  const tagW = Math.min(w - outX - 81, Math.max(66, tagText.length * 7.2 + 16));
  const badState = !analysis.canOscillate && analysis.powerOn;
  fillPill(
    ctx,
    w - tagW - 10,
    4,
    tagW,
    18,
    9,
    badState ? 'rgba(239, 68, 68, 0.18)' : 'rgba(56, 189, 248, 0.14)',
    badState ? 'rgba(248, 113, 113, 0.4)' : 'rgba(56, 189, 248, 0.35)'
  );
  ctx.fillStyle = badState ? '#fca5a5' : '#7dd3fc';
  ctx.font = `600 10px ${FONT_MONO}`;
  ctx.fillText(tagText, w - tagW - 2, 16, tagW - 16);

  const tEnd = sim.simTime;
  const tStart = tEnd - windowSec;
  const { data: hist, start } = sim.analogWindow ?? { data: sim.analogHistory, start: 0 };

  if (hist.length - start >= 2) {
    const tScale = plotW / windowSec;
    const tToX = (t) => padL + (t - tStart) * tScale;
    const yZero = vToY(0);

    const lines = analogLines(hist, start, t => Math.max(padL, tToX(t)), vToY, dpr);
    ctx.fillStyle = hexToRgba(cfg.outColor, 0.09);
    fillAndTrace(ctx, lines.out, padL + plotW, yZero);
    ctx.strokeStyle = cfg.outColor;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    if (typeof ctx.createLinearGradient === 'function') {
      const areaGrad = ctx.createLinearGradient(0, padT, 0, padT + plotH);
      areaGrad.addColorStop(0, hexToRgba(cfg.vcColor, 0.24));
      areaGrad.addColorStop(1, hexToRgba(cfg.vcColor, 0.01));
      ctx.fillStyle = areaGrad;
    } else {
      ctx.fillStyle = hexToRgba(cfg.vcColor, 0.1);
    }
    fillAndTrace(ctx, lines.vc, padL + plotW, yZero);
    ctx.strokeStyle = hexToRgba(cfg.vcColor, 0.22);
    ctx.lineWidth = 5.0;
    ctx.stroke();
    ctx.strokeStyle = cfg.vcColor;
    ctx.lineWidth = 2.1;
    ctx.stroke();

    const lastPt = hist[hist.length - 1];
    const endX = Math.min(padL + plotW, Math.max(padL, tToX(lastPt.t)));
    ctx.fillStyle = cfg.vcColor;
    ctx.beginPath();
    ctx.arc(endX, vToY(lastPt[cfg.vcKey] ?? 0), 3.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = cfg.outColor;
    ctx.beginPath();
    ctx.arc(endX, vToY(lastPt[cfg.outKey] ?? 0), 2.8, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.font = `500 9.5px ${FONT_MONO}`;
  ctx.fillStyle = '#94a3b8';
  ctx.fillText(`t = ${tEnd.toFixed(1)}s`, w - 84, h - 6, 76);
}

function paintLogicBackdrop(bctx, w, h, windowSec) {
  const { padL, padR, padT, padB } = LOGIC_SCOPE_LAYOUT;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  const rowH = plotH / LOGIC_CHANNELS.length;

  drawBackground(bctx, w, h);

  bctx.fillStyle = 'rgba(21, 24, 30, 0.78)';
  bctx.fillRect(0, padT, padL, plotH);

  bctx.fillStyle = 'rgba(23, 26, 32, 0.94)';
  bctx.fillRect(0, 0, w, padT);
  bctx.font = `600 9.5px ${FONT_MONO}`;
  bctx.fillStyle = '#64748b';
  bctx.fillText('CHANNELS', 10, 15.5);

  for (let dt = 0; dt <= windowSec; dt += 1) {
    const x = Math.round(padL + (dt / windowSec) * plotW) + 0.5;
    const isMajor = dt % 2 === 0;
    bctx.strokeStyle = isMajor ? 'rgba(148, 163, 184, 0.14)' : 'rgba(148, 163, 184, 0.055)';
    bctx.lineWidth = 1;
    bctx.beginPath();
    bctx.moveTo(x, padT);
    bctx.lineTo(x, padT + plotH);
    bctx.stroke();
  }

  bctx.font = `600 9.5px ${FONT_MONO}`;
  for (let idx = 0; idx < LOGIC_CHANNELS.length; idx++) {
    const ch = LOGIC_CHANNELS[idx];
    const baseTop = padT + idx * rowH;

    if (idx % 2 === 1) {
      bctx.fillStyle = 'rgba(255, 255, 255, 0.02)';
      bctx.fillRect(padL, baseTop, plotW, rowH);
    }

    bctx.strokeStyle = 'rgba(148, 163, 184, 0.08)';
    bctx.lineWidth = 1;
    bctx.beginPath();
    bctx.moveTo(0, baseTop + rowH);
    bctx.lineTo(padL + plotW, baseTop + rowH);
    bctx.stroke();

    fillPill(bctx, 7, baseTop + rowH * 0.26, 3, rowH * 0.48, 1.5, ch.color);
    bctx.fillStyle = '#cbd5e1';
    bctx.fillText(ch.label, 14, baseTop + rowH / 2 + 3.2);
  }

  bctx.strokeStyle = 'rgba(148, 163, 184, 0.22)';
  bctx.lineWidth = 1;
  bctx.beginPath();
  bctx.moveTo(padL, padT);
  bctx.lineTo(padL, padT + plotH);
  bctx.stroke();
  bctx.strokeRect(padL, padT, plotW, plotH);

  bctx.fillStyle = '#64748b';
  bctx.font = `500 9.5px ${FONT_MONO}`;
  bctx.fillText(`-${windowSec.toFixed(0)}s`, padL, h - 6);
  if (w >= 410) {
    bctx.fillText('2s/div', padL + plotW * 0.4, h - 6);
  }
}

function traceLogicSignal(ctx, firstX, lastX, edges, yHi, yLo, firstBit, fill) {
  let y = firstBit ? yHi : yLo;
  ctx.beginPath();
  if (fill) {
    ctx.moveTo(firstX, yLo);
    ctx.lineTo(firstX, y);
  } else {
    ctx.moveTo(firstX, y);
  }
  for (const x of edges) {
    ctx.lineTo(x, y);
    y = y === yHi ? yLo : yHi;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(lastX, y);
}

function renderLogicAnalyzer(ctx, dims, sim, analysis, activeChannelKey = null) {
  const { w, h, bw, bh, dpr } = dims;
  const { padL, padR, padT, padB } = LOGIC_SCOPE_LAYOUT;
  const plotW = Math.max(40, w - padL - padR);
  const plotH = Math.max(40, h - padT - padB);
  const rowH = plotH / LOGIC_CHANNELS.length;
  const windowSec = sim.maxLogicWindow;
  const tEnd = sim.simTime;
  const tStart = tEnd - windowSec;
  const tScale = plotW / windowSec;
  const tToX = (t) => padL + (t - tStart) * tScale;

  const canBlit = typeof ctx.drawImage === 'function';
  const cachedBg = canBlit
    ? getStaticBackdrop(`logic|${w}|${h}|${dpr}`, bw, bh, dpr, (octx) => paintLogicBackdrop(octx, w, h, windowSec))
    : null;
  if (cachedBg) ctx.drawImage(cachedBg, 0, 0, w, h);
  else paintLogicBackdrop(ctx, w, h, windowSec);

  const hist = sim.logicTrace?.() ?? sim.logicHistory;
  const lastSample = hist.length > 0 ? hist[hist.length - 1] : null;
  const firstX = lastSample ? Math.max(padL, tToX(hist[0].t)) : padL;
  const lastX = lastSample ? Math.max(padL, tToX(lastSample.t)) : padL;

  let lastLabelX = -100;
  let lastVal = '';
  let previousCounters = null;
  ctx.font = `600 9px ${FONT_MONO}`;
  for (let i = 0; i < hist.length; i++) {
    const pt = hist[i];
    if (
      previousCounters &&
      pt.htQ === previousCounters.htQ && pt.huQ === previousCounters.huQ &&
      pt.mtQ === previousCounters.mtQ && pt.muQ === previousCounters.muQ &&
      pt.stQ === previousCounters.stQ && pt.suQ === previousCounters.suQ
    ) continue;
    previousCounters = pt;
    const lbl = `${pt.htQ}${pt.huQ}:${pt.mtQ}${pt.muQ}:${pt.stQ}${pt.suQ}`;
    if (lbl !== lastVal) {
      const x = tToX(pt.t);
      if (x >= padL && x <= w - padR - 46 && x - lastLabelX >= 52) {
        fillPill(ctx, x + 2, 4, 48, 16, 4, 'rgba(30, 41, 59, 0.92)', 'rgba(56, 189, 248, 0.25)');
        ctx.fillStyle = '#cbd5e1';
        ctx.fillText(lbl, x + 6, 15);
        lastLabelX = x;
      }
      lastVal = lbl;
    }
  }

  for (let idx = 0; idx < LOGIC_CHANNELS.length; idx++) {
    const ch = LOGIC_CHANNELS[idx];
    const key = ch.key;
    const baseTop = padT + idx * rowH;
    const isRowActive = activeChannelKey === key;
    if (isRowActive) {
      ctx.fillStyle = hexToRgba(ch.color, 0.1);
      ctx.fillRect(2, baseTop + 1, padL + plotW - 2, Math.max(4, rowH - 2));
      ctx.fillStyle = ch.color;
      ctx.fillRect(0, baseTop + 2, 3, Math.max(4, rowH - 4));
    }
    const margin = Math.max(4, rowH * 0.22);
    const yHi = baseTop + margin;
    const yLo = baseTop + rowH - margin;
    const curBit = lastSample ? (lastSample[key] ? 1 : 0) : 0;

    ctx.fillStyle = curBit ? ch.color : 'rgba(100, 116, 139, 0.35)';
    ctx.beginPath();
    ctx.arc(padL - 8, baseTop + rowH / 2, 2.3, 0, Math.PI * 2);
    ctx.fill();

    if (hist.length >= 2) {
      // A constant logic level only needs the endpoints of its horizontal segment.
      const edges = [];
      const firstBit = Boolean(hist[0][key]);
      let prevBit = firstBit;
      for (let i = 1; i < hist.length; i++) {
        const pt = hist[i];
        const bit = Boolean(pt[key]);
        if (bit !== prevBit) {
          edges.push(Math.max(padL, tToX(pt.t)));
          prevBit = bit;
        }
      }

      ctx.fillStyle = hexToRgba(ch.color, 0.11);
      traceLogicSignal(ctx, firstX, lastX, edges, yHi, yLo, firstBit, true);
      ctx.lineTo(padL + plotW, yLo);
      ctx.closePath();
      ctx.fill();

      traceLogicSignal(ctx, firstX, lastX, edges, yHi, yLo, firstBit, false);
      ctx.strokeStyle = hexToRgba(ch.color, 0.24);
      ctx.lineWidth = 3.8;
      ctx.stroke();
      ctx.strokeStyle = ch.color;
      ctx.lineWidth = 1.7;
      ctx.stroke();

      const endY = curBit ? yHi : yLo;
      ctx.fillStyle = ch.color;
      ctx.beginPath();
      ctx.arc(padL + plotW - 1, endY, 2.4, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const modeLabel =
    analysis.hourClockSource === 'fast-1hz'
      ? '1Hz→时 模24快测'
      : analysis.minClockSource === 'fast-1hz'
      ? '1Hz→分 快测窗'
      : '实时 HH:MM:SS 时序';
  ctx.font = `500 9.5px ${FONT_MONO}`;
  ctx.fillStyle = '#94a3b8';
  ctx.save();
  ctx.textAlign = 'right';
  ctx.fillText(modeLabel, w - padR, h - 6, w - padL - 55);
  ctx.restore();
}
