/**
 * UIB-68 双半区整板交互式 SVG 渲染器
 * - 静态底板、孔位矩阵 (4640方孔合批单Path + 内凹阴影Path + O(1)空间哈希)、接线柱仅初始化构建一次
 * - 悬停导通支持 Focus + Context 聚光灯，7段数码管与 LED 增量脏检查
 */

import { BOARD_LAYOUT, TOP_ROWS, BOT_ROWS, colToX } from './uib68.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const SEG_NAMES = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

const WIRE_TONE_MAP = {
  '#dc2626': '#d64541', // VCC 哑光红
  '#0f172a': '#3a3f46', // GND 石墨灰
  '#1e293b': '#3a3f46',
  '#f59e0b': '#d29d26', // 时钟赭黄
  '#eab308': '#c79624',
  '#facc15': '#d4a72c',
  '#2563eb': '#3e73c4', // 稳重信号蓝
  '#0284c7': '#3381b8',
  '#38bdf8': '#3a94bc',
  '#0ea5e9': '#2e8fa3',
  '#06b6d4': '#2a93a0', // 地址/选通青绿
  '#16a34a': '#3b9860', // 数据绿
  '#22c55e': '#42a369',
  '#f97316': '#d9782e', // 控制/进位橙
  '#ea580c': '#cf6c28',
  '#a855f7': '#8762c7', // 反馈紫
  '#9333ea': '#7c58ba',
  '#ec4899': '#c4588a', // 时序反馈品红
};

const WIRE_STYLE_CACHE = new Map();
function darkenHex(hex, factor = 0.72) {
  const clean = String(hex || '').replace('#', '');
  const full = clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean;
  const n = parseInt(full, 16);
  if (!Number.isFinite(n)) return '#1f2329';
  const r = Math.max(0, Math.min(255, Math.round(((n >> 16) & 255) * factor)));
  const g = Math.max(0, Math.min(255, Math.round(((n >> 8) & 255) * factor)));
  const b = Math.max(0, Math.min(255, Math.round((n & 255) * factor)));
  return `#${((1 << 24) + (r << 16) + (g << 8) + b).toString(16).slice(1)}`;
}

function getWireStyle(rawColor) {
  const key = (rawColor || '#dc2626').toLowerCase();
  let cached = WIRE_STYLE_CACHE.get(key);
  if (cached) return cached;
  const main = WIRE_TONE_MAP[key] || rawColor || '#d64541';
  const edge = darkenHex(main, 0.7);
  cached = { main, edge };
  WIRE_STYLE_CACHE.set(key, cached);
  return cached;
}

function el(tag, attrs = {}, parent = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (parent) parent.appendChild(node);
  return node;
}

// A small monoline numeral set for the printed scale. Relative paths use
// the label centre and baseline as origin (20 units per em). Group by ink
// so a viewBox change needs no font layout for the 768 column labels.
const DIGITS = [
  'm0-13c-5.5 0-5.5 12 0 12s5.5-12 0-12z',
  'm-3-10 3.5-3v12',
  'm-3.6-10c1-5 10-3.6 7 2l-7 7h7.4',
  'm-3.6-11c2-3.8 10-2 6.5 2.5q-.9 1.2-3.6 1.2c9 0 4 10-3.2 4.4',
  'm2-1v-12l-6.5 8.5h9',
  'm3.5-13h-6.3l-.7 5.8c6.8-4.2 10.6 6.2 3.5 6.2q-2.6 0-3.8-2',
  'm3.2-11.6c-4-4-9 1.7-6.7 8a3.8 3.8 0 1 0 .1-2.7',
  'm-4-13h8l-6 12',
  'm0-7.5c-4.7 0-4.7-5.5 0-5.5s4.7 5.5 0 5.5c-5.3 0-5.3 6.5 0 6.5s5.3-6.5 0-6.5z',
  'm-3.2-2.4c4 4 9-1.7 6.7-8a3.8 3.8 0 1 0-.1 2.7',
];

class NumberStrip {
  constructor(size, ink, width, className = '') {
    this.scale = size / 20;
    this.attrs = {
      class: className, fill: 'none', stroke: ink, 'stroke-width': width,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      'pointer-events': 'none', transform: `scale(${this.scale})`,
    };
    this.parts = [];
  }

  add(x, y, number) {
    const text = String(number);
    const left = x / this.scale - (text.length - 1) * 6;
    for (let i = 0; i < text.length; i++) {
      this.parts.push(`M${(left + i * 12).toFixed(2)} ${(y / this.scale).toFixed(2)}${DIGITS[text[i]]}`);
    }
  }

  draw(parent) {
    el('path', { ...this.attrs, d: this.parts.join('') }, parent);
  }
}

export class BoardView {
  constructor(svgEl, holes, handlers) {
    this.svg = svgEl;
    const { x, y, width, height } = svgEl.viewBox.baseVal;
    this.bounds = { x, y, w: width, h: height };
    this.home = svgEl.getAttribute('viewBox');
    this.holes = holes;
    this.handlers = handlers;
    this.zoomMode = 'wide';
    this.showNetHighlight = true;
    this.showPinLabels = true;
    this.wiringLocked = false;
    this.hoveredHoleId = null;
    this.hoveredNetId = null;
    this.wireStartHoleId = null;
    this.ledEls = {};
    this.segBarEls = {};
    this.viewAnimRaf = null;

    this._layersReady = false;
    this._latestState = null;
    this._railSplitEls = [];
    this._v1Els = null;
    this._holeHitPlane = null;
    this._wiresLayer = null;
    this._compsLayer = null;
    this._stepTargetsLayer = null;
    this._reserveLayer = null;
    this._wireById = new Map();
    this._wireGeomById = new Map();
    this._pendingStepHoleIds = new Set();
    this._lastRailKey = '';
    this._lastReserveKey = '';
    this._componentNodes = new Map();
    this._wireOrder = [];
    this._netOverlays = new Map();
    this._lastStepKey = '';
    this._overlayAnalysis = null;
    this._lastPowerOn = null;
    this._visCache = null;

    this._buildSpatialIndex();

    if (this.svg && typeof this.svg.addEventListener === 'function') {
      this.svg.addEventListener('pointerdown', () => this.cancelViewTransition(), { passive: true });
      this.svg.addEventListener('wheel', () => this.cancelViewTransition(), { passive: true });
    }
  }

  _buildSpatialIndex() {
    this.holeSpatialGrid = new Map();
    const parts = [];
    const shadeParts = [];
    for (const [, hole] of this.holes.entries()) {
      if (hole.kind === 'probe') continue;
      const cx = Math.floor(hole.x / 18);
      const cy = Math.floor(hole.y / 18);
      const gk = `${cx},${cy}`;
      let bucket = this.holeSpatialGrid.get(gk);
      if (!bucket) {
        bucket = [];
        this.holeSpatialGrid.set(gk, bucket);
      }
      bucket.push(hole);
      if (hole.kind === 'post') continue;
      const hx = (hole.x - 2.9).toFixed(1);
      const hy = (hole.y - 2.9).toFixed(1);
      parts.push(`M${hx} ${hy}h5.8v5.8h-5.8Z`);
      shadeParts.push(`M${hx} ${hy}h5.8v1.1h-5.8Z`);
    }
    this._holesPathD = parts.join('');
    this._holesShadeD = shadeParts.join('');
  }

  findHoleAtWorld(wx, wy) {
    const cx = Math.floor(wx / 18);
    const cy = Math.floor(wy / 18);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        const bucket = this.holeSpatialGrid.get(`${cx + dx},${cy + dy}`);
        if (!bucket) continue;
        for (let i = 0; i < bucket.length; i++) {
          const h = bucket[i];
          // Each hole owns half the pitch on either side, including fractional pixels on small screens.
          const radius = h.kind === 'post' ? 17 : BOARD_LAYOUT.colPitch / 2;
          if (Math.abs(wx - h.x) <= radius && Math.abs(wy - h.y) <= radius) {
            return h;
          }
        }
      }
    }
    return null;
  }

  _clientToWorld(clientX, clientY) {
    if (!this.svg) return null;
    if (typeof this.svg.getScreenCTM === 'function') {
      const ctm = this.svg.getScreenCTM();
      if (ctm && ctm.a && ctm.d) {
        return {
          x: (clientX - ctm.e) / ctm.a,
          y: (clientY - ctm.f) / ctm.d,
        };
      }
    }
    if (typeof this.svg.getBoundingClientRect === 'function') {
      const rect = this.svg.getBoundingClientRect();
      const raw = this.svg.getAttribute('viewBox') || this.home;
      const p = raw.trim().split(/\s+/).map(Number);
      if (p.length === 4 && rect.width > 0 && rect.height > 0) {
        const s = Math.min(rect.width / p[2], rect.height / p[3]);
        const ox = (rect.width - p[2] * s) / 2;
        const oy = (rect.height - p[3] * s) / 2;
        return {
          x: p[0] + (clientX - rect.left - ox) / s,
          y: p[1] + (clientY - rect.top - oy) / s,
        };
      }
    }
    return null;
  }

  cancelViewTransition() {
    if (this.viewAnimRaf && typeof cancelAnimationFrame === 'function') {
      cancelAnimationFrame(this.viewAnimRaf);
    }
    this.viewAnimRaf = null;
  }

  markView(mode) {
    if (this.zoomMode === mode && mode === 'custom') return;
    this.zoomMode = mode;
    for (const button of document.querySelectorAll('.zoom-btn[data-zoom]')) {
      const selected = button.dataset.zoom === mode;
      button.classList.toggle('active', selected);
      button.setAttribute('aria-pressed', String(selected));
    }
    document.getElementById('btn-more-zoom')?.classList.toggle('active',
      ['555', 'sec', 'min', 'disp', 'hour-cnt', 'hour-disp'].includes(mode));
  }

  setZoomMode(mode) {
    this.cancelViewTransition();
    this.markView(mode);
    const boxes = {
      wide: this.home,
      left: '14 440 1220 1200',
      right: '1214 440 1220 1200',
      bridge: '860 440 760 1160',
      'hour-cnt': '45 1170 1110 455',
      'hour-disp': '600 475 595 725',
      555: '1970 1165 455 470',
      sec: '1760 490 660 720',
      min: '1600 885 650 740',
      disp: '1235 480 650 725',
    };
    this.svg.setAttribute('viewBox', boxes[mode] || boxes.wide);
    this.svg.setAttribute('data-zoom-detail', mode === 'wide' ? 'lo' : 'hi');
  }

  getPresetBoxObj(mode) {
    const map = {
      wide: this.bounds,
      left: { x: 0, y: 440, w: 1236, h: 1200 },
      right: { x: 1210, y: 440, w: 1236, h: 1200 },
      bridge: { x: 860, y: 440, w: 760, h: 1160 },
    };
    return map[mode] || null;
  }

  getStepFocusWorldBox(stepNum, { components = [], wires = [], steps = [] } = {}) {
    const { x: left, y: top, w: BASE_W, h: BASE_H } = this.bounds;

    const collectHoles = (predicateComp, predicateWire) => {
      const pts = [];
      const pushH = (id, padTop = 0, padBot = 0) => {
        const h = this.holes.get(id);
        if (!h) return;
        pts.push({ x: h.x, y: h.y - padTop }, { x: h.x, y: h.y + padBot });
      };
      for (const c of components) {
        if (!predicateComp(c)) continue;
        if (c.pinMap) Object.values(c.pinMap).forEach((p) => pushH(p.hole, 14, 14));
        else if (c.kind === 'resistor') { pushH(c.from, 16, 16); pushH(c.to, 16, 16); }
        else if (c.kind === 'capacitor') { pushH(c.anode, c.bodyDir === 'up' ? 52 : 12, c.bodyDir === 'down' ? 52 : 12); pushH(c.cathode, 12, 12); }
        else if (c.kind === 'led') { pushH(c.anode, 18, 18); pushH(c.cathode, 18, 18); }
      }
      for (const w of wires) {
        if (!predicateWire(w)) continue;
        pushH(w.from, 12, 12);
        pushH(w.to, 12, 12);
      }
      return pts;
    };

    const isStepWire = (w, s) => !w.isCustom && !w.defaultDisabled && w.step === s;

    let pts = collectHoles(
      (c) => c.step === stepNum,
      (w) => isStepWire(w, stepNum)
    );

    if (pts.length === 0) {
      if (stepNum === 9) {
        pts = collectHoles((c) => c.step >= 5 && c.step <= 8, (w) => !w.isCustom && !w.defaultDisabled && w.step >= 5 && w.step <= 8);
      } else if (stepNum === 18) {
        return this.getPresetBoxObj('right');
      } else if (stepNum === 19) {
        return { x: 860, y: 440, w: 760, h: 1160 };
      } else if (stepNum === 25) {
        pts = collectHoles((c) => c.step >= 21 && c.step <= 24, (w) => !w.isCustom && !w.defaultDisabled && w.step >= 21 && w.step <= 24);
      } else if (stepNum === 30) {
        return this.getPresetBoxObj('wide');
      }
    }

    if (pts.length === 0) {
      const st = steps[stepNum - 1];
      return this.getPresetBoxObj(st?.zoom || 'wide') || this.bounds;
    }

    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }

    const rawW = Math.max(1, maxX - minX);
    const rawH = Math.max(1, maxY - minY);
    if (rawW > BASE_W * 0.68 && rawH > BASE_H * 0.68) {
      return this.bounds;
    }

    const padX = Math.max(90, rawW * 0.22);
    const padY = Math.max(70, rawH * 0.22);
    let w = Math.max(460, rawW + padX * 2);
    let h = Math.max(320, rawH + padY * 2);
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    w = Math.min(BASE_W, w);
    h = Math.min(BASE_H, h);
    const x = Math.max(left, Math.min(left + BASE_W - w, cx - w / 2));
    const y = Math.max(top, Math.min(top + BASE_H - h, cy - h / 2));
    return { x, y, w, h };
  }

  focusStep(stepNum, { components = [], wires = [], steps = [], safeRect = null, animated = true } = {}) {
    this.cancelViewTransition();
    const { x: left, y: top, w: BASE_W, h: BASE_H } = this.bounds;
    const worldBox = this.getStepFocusWorldBox(stepNum, { components, wires, steps });

    if (worldBox.w === BASE_W && worldBox.h === BASE_H) {
      this.setZoomMode('wide');
      return;
    }
    this.markView('step');
    let target = { ...worldBox };
    if (typeof this.svg?.getBoundingClientRect === 'function') {
      const rect = this.svg.getBoundingClientRect();
      if (rect.width > 40 && rect.height > 40) {
        const safe = safeRect || { left: 0, top: 0, width: rect.width, height: rect.height };
        const sw = Math.max(120, safe.width);
        const sh = Math.max(120, safe.height);
        const fillFactor = worldBox.w >= BASE_W * 0.95 ? 0.95 : 0.88;
        const fitScale = Math.min(rect.width / BASE_W, rect.height / BASE_H);
        let scale = Math.min((sw * fillFactor) / worldBox.w, (sh * fillFactor) / worldBox.h);
        scale = Math.max(fitScale * 0.45, Math.min(fitScale * 4.2, scale));

        const vw = rect.width / scale;
        const vh = rect.height / scale;
        const safeCx = safe.left + sw / 2;
        const safeCy = safe.top + sh / 2;
        const bcx = worldBox.x + worldBox.w / 2;
        const bcy = worldBox.y + worldBox.h / 2;
        let vx = bcx - safeCx / scale;
        let vy = bcy - safeCy / scale;

        const extraLeftWorld = Math.max(0, safe.left / scale);
        const extraRightWorld = Math.max(0, (rect.width - (safe.left + sw)) / scale);
        const extraTopWorld = Math.max(0, safe.top / scale);
        const extraBottomWorld = Math.max(0, (rect.height - (safe.top + sh)) / scale);
        const cxClamped = Math.max(left - extraLeftWorld, Math.min(left + BASE_W + extraRightWorld, vx + vw / 2));
        const cyClamped = Math.max(top - extraTopWorld, Math.min(top + BASE_H + extraBottomWorld, vy + vh / 2));
        vx = cxClamped - vw / 2;
        vy = cyClamped - vh / 2;
        target = { x: vx, y: vy, w: vw, h: vh };
      }
    }

    const applyVb = (vb) => {
      this.svg.setAttribute(
        'viewBox',
        `${vb.x.toFixed(2)} ${vb.y.toFixed(2)} ${vb.w.toFixed(2)} ${vb.h.toFixed(2)}`
      );
      this.svg.setAttribute('data-zoom-detail', vb.w < BASE_W * 0.82 ? 'hi' : 'lo');
    };

    const rawCur = this.svg.getAttribute('viewBox');
    const parts = rawCur ? rawCur.trim().split(/\s+/).map(Number) : [];
    const canAnim =
      animated && !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
      typeof requestAnimationFrame === 'function' &&
      parts.length === 4 &&
      parts.every((n) => Number.isFinite(n) && n > -5000);

    if (!canAnim) {
      applyVb(target);
      return;
    }

    const start = { x: parts[0], y: parts[1], w: parts[2], h: parts[3] };
    const startTs = performance.now();
    const duration = 230;
    const stepAnim = (now) => {
      const t = Math.min(1, (now - startTs) / duration);
      const ease = 1 - Math.pow(1 - t, 3);
      applyVb({
        x: start.x + (target.x - start.x) * ease,
        y: start.y + (target.y - start.y) * ease,
        w: start.w + (target.w - start.w) * ease,
        h: start.h + (target.h - start.h) * ease,
      });
      if (t < 1) {
        this.viewAnimRaf = requestAnimationFrame(stepAnim);
      } else {
        this.viewAnimRaf = null;
      }
    };
    this.viewAnimRaf = requestAnimationFrame(stepAnim);
  }

  _buildStaticLayersOnce() {
    if (this._layersReady) return;
    this._layersReady = true;
    this.svg.innerHTML = '';

    const boardLeftX = 14;
    const boardRightX = BOARD_LAYOUT.boardRightX;
    const boardWidth = boardRightX - boardLeftX;
    const boardTop = 288;
    const boardHeight = BOARD_LAYOUT.boardBottomY - boardTop - 20;

    // 浅色金属壳与独立的白色塑料面包板。仅底板下方的轮廓使用模糊。
    const defs = el('defs', {}, this.svg);
    const gradient = (id, colors, x2 = 0) => {
      const g = el('linearGradient', { id, x2, y2: 1 }, defs);
      colors.forEach((color, i) => el('stop', {
        offset: i / (colors.length - 1), 'stop-color': color,
      }, g));
    };
    gradient('case-metal', ['#f8fafc', '#e1e6ec', '#ced5de', '#eef1f5'], .42);
    gradient('edge-metal', ['#fafcfe', '#b4becb', '#8e99a8']);
    gradient('plastic', ['#fff', '#fcfdff', '#f8f9fc', '#eef1f5']);
    gradient('rail', ['#fff', '#f6f8fb', '#edf0f5']);
    gradient('groove', ['#aeb6c1', '#d1d7df', '#dce0e7', '#e8ebef']);
    gradient('dip', ['#495264', '#232c3c', '#161e2d']);
    gradient('contact', ['#8995a6', '#fafcff', '#a2adbb', '#e5ebf2'], .55);
    gradient('socket', ['#354051', '#192231', '#283143']);
    gradient('glass', ['#40343d', '#1a121d', '#21121b'], .25);
    const shadow = el('filter', { id: 'tray-shadow', x: '-5%', y: '-10%', width: '110%', height: '120%' }, defs);
    el('feGaussianBlur', { stdDeviation: 19 }, shadow);
    const chassis = el('g', { id: 'chassis-layer' }, this.svg);
    const frame = { x: boardLeftX, width: boardWidth, height: boardHeight, rx: 38 };
    el('rect', { ...frame, y: boardTop + 22, fill: '#203451', opacity: .21, filter: 'url(#tray-shadow)' }, chassis);
    el('rect', { ...frame, y: boardTop + 10, fill: 'url(#edge-metal)', stroke: '#909cab', 'stroke-width': 2 }, chassis);
    el('rect', { ...frame, y: boardTop, fill: 'url(#case-metal)', stroke: '#aab5c3', 'stroke-width': 2 }, chassis);
    el('rect', {
      x: boardLeftX + 4, y: boardTop + 4, width: boardWidth - 8, height: boardHeight - 8,
      rx: 34, stroke: 'white', 'stroke-width': 3, opacity: .88, fill: 'none',
    }, chassis);

    const silk = (x, y, text, size, spacing, color = '#49596f') => {
      el('text', {
        x, y, fill: color, 'text-anchor': 'middle', 'font-size': size,
        'letter-spacing': spacing, 'font-weight': 650,
      }, chassis).textContent = text;
    };

    // 端子、仪器铭牌和 2×34 接插件共用一条轴线。
    el('rect', { x: 52, y: 322, width: 334, height: 125, rx: 20, fill: '#fff', opacity: .8 }, chassis);
    el('rect', { x: 52, y: 319, width: 334, height: 125, rx: 20, fill: '#e0e5eb', stroke: '#bdc6d1', 'stroke-width': 2 }, chassis);
    el('path', { d: 'M429 333v94m3-94v94', stroke: '#c2cad5', 'stroke-width': 1.5 }, chassis);
    el('path', { d: 'M486 391h20v-35h29v48h24v-28h25', stroke: '#225dd5', 'stroke-width': 9,
      fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, chassis);
    silk(736, 401, 'UIB-68', 61, -1, '#2d3c52');
    silk(1086, 393, 'DIGITAL CLOCK', 30, 5, '#64758c');
    const socket = { x: 1544, width: 820, height: 103, rx: 15 };
    el('rect', { ...socket, y: 334, stroke: '#fff', 'stroke-width': 4, fill: '#fff' }, chassis);
    el('rect', { ...socket, y: 330, stroke: '#9ba6b5', 'stroke-width': 2, fill: 'url(#edge-metal)' }, chassis);
    el('rect', { x: 1609, y: 344, width: 690, height: 74, rx: 9, fill: 'url(#socket)', stroke: '#0c1522', 'stroke-width': 2 }, chassis);
    const slots = [], pins = [];
    for (let i = 0; i < 34; i++) {
      const x = 1624 + 20 * i;
      for (const y of [368, 393]) {
        slots.push(`M${x - 6} ${y - 6}h12v12h-12Z`);
        pins.push(`M${x - 2.5} ${y - 2.5}h5v5h-5Z`);
      }
    }
    el('path', { d: slots.join(''), fill: '#0d1420', stroke: '#515a69', 'stroke-width': .95 }, chassis);
    el('path', { d: pins.join(''), fill: '#edc27e' }, chassis);

    for (const x of [1576, 2332]) {
      el('circle', { cx: x, cy: 381, r: 14, fill: 'url(#contact)', stroke: '#7e8b9a', 'stroke-width': 1.5 }, chassis);
      el('path', { d: 'M-8 0h16M0 -8v16', transform: `translate(${x} 381) rotate(30)`, stroke: '#606a76', 'stroke-width': 3.5 }, chassis);
    }

    for (const x of [38, 1230]) {
      el('rect', { x, y: 479, width: 1190, height: 1136, rx: 9, fill: '#a3aebd', stroke: '#dce2eb', 'stroke-width': 2 }, chassis);
    }
    silk(618, 1642, 'L   /   HOURS', 16, 2);
    silk(1828, 1642, 'R   /   MIN + SEC', 16, 2);

    const railStatusGroup = el('g', { id: 'rail-status-layer' }, this.svg);
    this._railSplitEls = [];

    const railConfigs = [
      { id: 'R1', y: BOARD_LAYOUT.r1TopY, isPower: false, isR1Clk: true },
      { id: 'R2', y: BOARD_LAYOUT.r2TopY, isPower: true },
      { id: 'R3', y: BOARD_LAYOUT.r3TopY, isPower: true },
      { id: 'R4', y: BOARD_LAYOUT.r4TopY, isPower: true },
    ];
    const wideConfigs = [
      { id: 'T', topY: BOARD_LAYOUT.tTopY, botY: BOARD_LAYOUT.tBotY },
      { id: 'M', topY: BOARD_LAYOUT.mTopY, botY: BOARD_LAYOUT.mBotY },
      { id: 'B', topY: BOARD_LAYOUT.bTopY, botY: BOARD_LAYOUT.bBotY },
    ];

    const major = new NumberStrip(9.5, '#5c697c', 2.7);
    const minor = new NumberStrip(7.5, '#8995a5', 2.1, 'minor-col-lbl');
    for (const halfKey of ['L', 'R']) {
      const idPrefix = halfKey === 'L' ? 'L-' : '';
      const stripLeft = colToX(1, halfKey) - 20;
      const stripRight = colToX(64, halfKey) + 28;
      const stripWidth = stripRight - stripLeft;
      const splitX = (colToX(31, halfKey) + colToX(34, halfKey)) / 2;
      const rightLblX = colToX(64, halfKey) + 10;
      const leftLblX = stripLeft + 4;

      for (const r of railConfigs) {
        el('rect', {
          x: stripLeft,
          y: r.y - 34,
          width: stripWidth,
          height: 86,
          rx: 3,
          fill: 'url(#rail)',
          stroke: '#c9d1dd',
          'stroke-width': 1.3,
        }, chassis);
        el('line', {
          x1: stripLeft + 1,
          y1: r.y + 52,
          x2: stripRight - 1,
          y2: r.y + 52,
          stroke: '#96a1b2',
          'stroke-width': 1.4,
        }, chassis);

        el('line', {
          x1: colToX(3, halfKey) - 4,
          y1: r.y - 9,
          x2: colToX(62, halfKey) + 4,
          y2: r.y - 9,
          stroke: '#3f6fc9',
          'stroke-width': 1,
          opacity: '0.45',
        }, chassis);
        el('line', {
          x1: colToX(3, halfKey) - 4,
          y1: r.y + 27,
          x2: colToX(62, halfKey) + 4,
          y2: r.y + 27,
          stroke: r.isR1Clk ? '#0e7490' : '#d64541',
          'stroke-width': 1,
          opacity: '0.45',
        }, chassis);

        if (r.isPower) {
          el('text', { x: stripLeft - 24, y: r.y + 4, fill: '#435470', 'font-size': '8.5', 'font-weight': '700' }, chassis).textContent = `${idPrefix}${r.id}`;
          el('text', { x: colToX(62, halfKey) + 12, y: r.y + 4, fill: '#57534e', 'font-size': '8.5', 'font-weight': '800' }, chassis).textContent = '0';
          el('text', { x: colToX(62, halfKey) + 12, y: r.y + 22, fill: '#c9413d', 'font-size': '8.5', 'font-weight': '800' }, chassis).textContent = '1';

          const splitLine = el('line', {
            x1: splitX,
            y1: r.y - 16,
            x2: splitX,
            y2: r.y + 34,
            stroke: '#de4343',
            'stroke-width': 1.4,
            'stroke-dasharray': '3,2',
          }, railStatusGroup);
          this._railSplitEls.push({
            el: splitLine,
            idPrefix,
            railId: r.id,
            isR1Clk: false,
            lastStroke: '#de4343',
          });
        } else {
          el('text', { x: stripLeft - 24, y: r.y + 12, fill: '#94a3b8', 'font-size': '8.5', 'font-weight': '700' }, chassis).textContent = `${idPrefix}R1`;
          el('text', { x: colToX(62, halfKey) + 13, y: r.y + 4, fill: '#787266', 'font-size': '10', 'font-weight': '700' }, chassis).textContent = '—';
          el('text', { x: colToX(62, halfKey) + 12, y: r.y + 22, fill: '#0e7490', 'font-size': '8.5', 'font-weight': '800' }, chassis).textContent = 'CP';

          const splitLine = el('line', {
            x1: splitX,
            y1: r.y - 16,
            x2: splitX,
            y2: r.y + 34,
            stroke: '#94a3b8',
            'stroke-width': 1.4,
            'stroke-dasharray': '3,2',
          }, railStatusGroup);
          this._railSplitEls.push({
            el: splitLine,
            idPrefix,
            railId: r.id,
            isR1Clk: true,
            lastStroke: '#94a3b8',
          });
        }
      }

      for (const w of wideConfigs) {
        const wy = w.topY - 25;
        const wh = w.botY + 4 * BOARD_LAYOUT.rowPitch + 25 - wy;
        el('rect', {
          x: stripLeft,
          y: wy,
          width: stripWidth,
          height: wh,
          rx: 3,
          fill: 'url(#plastic)',
          stroke: '#c9d1dd',
          'stroke-width': 1.3,
        }, chassis);
        el('line', {
          x1: stripLeft + 1,
          y1: wy + wh,
          x2: stripRight - 1,
          y2: wy + wh,
          stroke: '#96a1b2',
          'stroke-width': 1.5,
        }, chassis);

        const ravY = w.topY + 4 * BOARD_LAYOUT.rowPitch + 12;
        const ravH = w.botY - (w.topY + 4 * BOARD_LAYOUT.rowPitch) - 24;
        el('rect', {
          x: stripLeft + 2,
          y: ravY,
          width: stripWidth - 4,
          height: ravH,
          fill: 'url(#groove)',
          stroke: '#adb7c3',
          'stroke-width': 1,
        }, chassis);

        for (let col = 1; col <= 64; col++) {
          const x = colToX(col, halfKey);
          const isMajor = col === 1 || col % 5 === 0 || col === 64;
          const run = isMajor ? major : minor;
          run.add(x, w.topY - 10, col);
          run.add(x, w.botY + 4 * BOARD_LAYOUT.rowPitch + 16, col);
        }

        TOP_ROWS.forEach((r, idx) => {
          const y = w.topY + idx * BOARD_LAYOUT.rowPitch + 3.5;
          el('text', { x: rightLblX, y, fill: '#66758a', 'font-size': '8.5', 'font-weight': '700' }, chassis).textContent = r;
          el('text', { x: leftLblX, y, fill: '#66758a', 'font-size': '8.5', 'font-weight': '700' }, chassis).textContent = r;
        });
        BOT_ROWS.forEach((r, idx) => {
          const y = w.botY + idx * BOARD_LAYOUT.rowPitch + 3.5;
          el('text', { x: rightLblX, y, fill: '#66758a', 'font-size': '8.5', 'font-weight': '700' }, chassis).textContent = r;
          el('text', { x: leftLblX, y, fill: '#66758a', 'font-size': '8.5', 'font-weight': '700' }, chassis).textContent = r;
        });
      }
    }

    major.draw(chassis);
    minor.draw(chassis);
    this._reserveLayer = el('g', { id: 'reserve-boxes-layer' }, this.svg);
    this._buildTerminalsOnce();

    const holeLayer = el('g', { id: 'holes-layer' }, this.svg);
    el('path', {
      id: 'holes-visual-path',
      d: this._holesPathD,
      fill: '#8b95a2',
      'pointer-events': 'none',
    }, holeLayer);
    el('path', {
      id: 'holes-shade-path',
      d: this._holesShadeD,
      fill: '#536072',
      'pointer-events': 'none',
    }, holeLayer);

    this._holeHitPlane = el('rect', {
      id: 'holes-hit-plane',
      x: 0,
      y: 0,
      width: 2446,
      height: 1682,
      fill: 'transparent',
    }, holeLayer);
    this._bindHoleHitPlaneEvents();

    this._wiresLayer = el('g', { id: 'wires-layer' }, this.svg);
    this._bindWiresLayerEvents();

    this._compsLayer = el('g', { id: 'components-layer' }, this.svg);
    this._bindCompsLayerEvents();

    this.netOverlayGroup = el('g', { id: 'net-overlay', 'pointer-events': 'none' }, this.svg);
    this._stepTargetsLayer = el('g', { id: 'step-targets' }, this.svg);

    this._wirePreviewLine = el('path', {
      id: 'wire-preview-line',
      d: '',
      fill: 'none',
      stroke: '#0e7490',
      'stroke-width': 3.2,
      'stroke-linecap': 'round',
      'stroke-dasharray': '7,5',
      'pointer-events': 'none',
      style: 'display:none;',
    }, this.svg);
    this._wireStartRing = el('circle', {
      id: 'wire-start-ring',
      cx: -100,
      cy: -100,
      r: 8,
      fill: 'none',
      stroke: '#0e7490',
      'stroke-width': 2.2,
      'pointer-events': 'none',
      style: 'display:none;',
    }, this.svg);
    this._wireEndRing = el('circle', {
      id: 'wire-end-ring',
      cx: -100,
      cy: -100,
      r: 8,
      fill: 'none',
      stroke: '#0e7490',
      'stroke-width': 2.2,
      'pointer-events': 'none',
      style: 'display:none;',
    }, this.svg);
  }

  _buildTerminalsOnce() {
    const gTerm = el('g', { id: 'terminals-layer' }, this.svg);
    const postGnd = this.holes.get('POST-GND');
    const postV1 = this.holes.get('POST-V1');

    const bezel = (x, y) => {
      el('circle', { cx: x, cy: y + 2, r: 28, fill: '#fafcff' }, gTerm);
      el('circle', { cx: x, cy: y, r: 27, fill: 'url(#contact)', stroke: '#8793a1', 'stroke-width': 1.5 }, gTerm);
    };
    const mkPost = (post, title, col) => {
      bezel(post.x, post.y);
      const pg = el('g', { class: 'hole-hit', 'data-hole': post.id }, gTerm);
      const ring = el('circle', { cx: post.x, cy: post.y, r: 20, fill: '#0b1220', stroke: col, 'stroke-width': 3.5 }, pg);
      const core = el('circle', { cx: post.x, cy: post.y, r: 9.5, fill: col }, pg);
      const label = el('text', { x: post.x, y: post.y - 40, 'text-anchor': 'middle', fill: '#43546b', 'font-size': '16', 'font-weight': '800' }, pg);
      label.textContent = title;
      pg.addEventListener('mouseenter', () => {
        const st = this._latestState;
        if (!st) return;
        this.hoveredHoleId = post.id;
        this.hoveredNetId = st.analysis.holeNet.get(post.id);
        this.refreshNetOverlay(st.analysis);
        this.handlers.onHoverHole(post);
      });
      pg.addEventListener('mouseleave', () => {
        const st = this._latestState;
        this.hoveredHoleId = null;
        this.hoveredNetId = null;
        if (st) this.refreshNetOverlay(st.analysis);
        this.handlers.onHoverText(null);
      });
      pg.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.handlers.onClickHole(post.id);
      });
      return { ring, core, label };
    };

    mkPost(postGnd, 'GND', '#475467');
    this._v1Els = mkPost(postV1, '+5V', '#d64541');

    for (const [colIdx, lbl] of [
      [11, 'V2'],
      [15, 'V3'],
    ]) {
      const vx = colToX(colIdx, 'L');
      const vy = postGnd.y;
      bezel(vx, vy);
      el('circle', { cx: vx, cy: vy, r: 20, fill: '#121721', stroke: '#334155', 'stroke-width': 2.8 }, gTerm);
      el('circle', { cx: vx, cy: vy, r: 8.5, fill: '#1b2230' }, gTerm);
      el('text', { x: vx, y: vy - 40, 'text-anchor': 'middle', fill: '#66758a', 'font-size': '16', 'font-weight': '700' }, gTerm).textContent = lbl;
    }
  }

  setHoverTarget(holeId, analysis = null) {
    const a = analysis || this._latestState?.analysis;
    if (!holeId || !this.holes.has(holeId)) {
      this.hoveredHoleId = null;
      this.hoveredNetId = null;
      this.svg.classList.remove('has-hole-hover');
      if (a) this.refreshNetOverlay(a);
      return;
    }
    this.hoveredHoleId = holeId;
    this.hoveredNetId = a ? a.holeNet.get(holeId) : null;
    this.svg.classList.add('has-hole-hover');
    if (a) this.refreshNetOverlay(a);
  }

  _updateWirePreview(targetHole) {
    if (!this._wirePreviewLine || !this._wireEndRing) return false;
    const st = this._latestState;
    if (!st?.wireToolActive || !this.wireStartHoleId || !targetHole || targetHole.id === this.wireStartHoleId) {
      this._wirePreviewLine.style.display = 'none';
      this._wireEndRing.style.display = 'none';
      return false;
    }
    const startHole = this.holes.get(this.wireStartHoleId);
    if (!startHole) {
      this._wirePreviewLine.style.display = 'none';
      this._wireEndRing.style.display = 'none';
      return false;
    }
    const a = st.analysis;
    const sNet = a?.holeNet?.get(startHole.id);
    const eNet = a?.holeNet?.get(targetHole.id);
    const vcc = a?.vccPostNet;
    const gnd = a?.gndPostNet;
    const wouldShort = Boolean(
      a && vcc !== undefined && gnd !== undefined && sNet !== undefined && eNet !== undefined &&
      ((sNet === vcc && eNet === gnd) || (sNet === gnd && eNet === vcc))
    );
    const col = wouldShort ? '#e5484d' : '#0e7490';
    const mx = (startHole.x + targetHole.x) / 2;
    const my = (startHole.y + targetHole.y) / 2 - Math.min(28, Math.hypot(targetHole.x - startHole.x, targetHole.y - startHole.y) * 0.14);
    this._wirePreviewLine.setAttribute('d', `M ${startHole.x} ${startHole.y} Q ${mx} ${my} ${targetHole.x} ${targetHole.y}`);
    this._wirePreviewLine.setAttribute('stroke', col);
    this._wirePreviewLine.style.display = '';
    this._wireEndRing.setAttribute('cx', targetHole.x);
    this._wireEndRing.setAttribute('cy', targetHole.y);
    this._wireEndRing.setAttribute('stroke', col);
    this._wireEndRing.style.display = '';
    return wouldShort;
  }

  _bindHoleHitPlaneEvents() {
    const plane = this._holeHitPlane;
    if (!plane || typeof plane.addEventListener !== 'function') return;

    const clearHover = () => {
      this._updateWirePreview(null);
      if (!this.hoveredHoleId) return;
      this.hoveredHoleId = null;
      this.hoveredNetId = null;
      this.svg.classList.remove('has-hole-hover');
      const st = this._latestState;
      if (st) this.refreshNetOverlay(st.analysis);
      this.handlers.onHoverText(null);
    };

    plane.addEventListener('pointermove', (ev) => {
      const st = this._latestState;
      if (!st) return;
      const wp = this._clientToWorld(ev.clientX, ev.clientY);
      if (!wp) return;
      const hole = this.findHoleAtWorld(wp.x, wp.y);
      const nextId = hole ? hole.id : null;
      if (nextId === this.hoveredHoleId) return;
      if (!hole) {
        clearHover();
        return;
      }
      this.hoveredHoleId = hole.id;
      this.hoveredNetId = st.analysis.holeNet.get(hole.id);
      this.svg.classList.add('has-hole-hover');
      this.refreshNetOverlay(st.analysis);
      const wouldShort = this._updateWirePreview(hole);
      this.handlers.onHoverHole(hole, { wouldShort });
    });

    plane.addEventListener('pointerleave', clearHover);
    plane.addEventListener('click', (ev) => {
      const wp = this._clientToWorld(ev.clientX, ev.clientY);
      if (!wp) return;
      const hole = this.findHoleAtWorld(wp.x, wp.y);
      if (!hole) return;
      ev.stopPropagation();
      this.handlers.onClickHole(hole.id);
    });
  }

  _bindCompsLayerEvents() {
    const layer = this._compsLayer;
    if (!layer || typeof layer.addEventListener !== 'function') return;
    let activePinHole = null;

    const findPinGroup = (target) => {
      if (!target || typeof target.closest !== 'function') return null;
      return target.closest('.ic-pin-hit[data-hole]');
    };

    layer.addEventListener('pointerover', (ev) => {
      const pg = findPinGroup(ev.target);
      if (!pg) return;
      const hid = pg.getAttribute('data-hole');
      if (!hid || hid === activePinHole) return;
      const hole = this.holes.get(hid);
      const st = this._latestState;
      if (!hole || !st) return;
      activePinHole = hid;
      this.hoveredHoleId = hid;
      this.hoveredNetId = st.analysis.holeNet.get(hid);
      this.svg.classList.add('has-hole-hover');
      this.refreshNetOverlay(st.analysis);
      const wouldShort = this._updateWirePreview(hole);
      this.handlers.onHoverHole(hole, { wouldShort });
    });

    layer.addEventListener('pointerout', (ev) => {
      if (!activePinHole) return;
      const rel = findPinGroup(ev.relatedTarget);
      if (rel && rel.getAttribute('data-hole') === activePinHole) return;
      activePinHole = null;
      this._updateWirePreview(null);
      const st = this._latestState;
      this.hoveredHoleId = null;
      this.hoveredNetId = null;
      this.svg.classList.remove('has-hole-hover');
      if (st) this.refreshNetOverlay(st.analysis);
      this.handlers.onHoverText(null);
    });

    layer.addEventListener('click', (ev) => {
      if (!this._latestState?.wireToolActive && !this._latestState?.probeToolActive) return;
      const pg = findPinGroup(ev.target);
      if (!pg) return;
      const hid = pg.getAttribute('data-hole');
      if (!hid) return;
      ev.stopPropagation();
      this.handlers.onClickHole(hid);
    }, true);
  }

  _bindWiresLayerEvents() {
    const layer = this._wiresLayer;
    if (!layer || typeof layer.addEventListener !== 'function') return;
    let activeWireId = null;

    const findWireGroup = (target) => {
      if (!target || typeof target.closest !== 'function') return null;
      return target.closest('.wire-group[data-wire-id]');
    };

    layer.addEventListener('pointerover', (ev) => {
      const wg = findWireGroup(ev.target);
      if (!wg) return;
      const wid = wg.getAttribute('data-wire-id');
      if (!wid || wid === activeWireId) return;
      activeWireId = wid;
      const w = this._wireById.get(wid);
      const st = this._latestState;
      if (!w || !st) return;
      this.hoveredHoleId = w.from;
      this.hoveredNetId = st.analysis.holeNet.get(w.from);
      this.refreshNetOverlay(st.analysis);
      if (st.probeToolActive) {
        this.handlers.onHoverHole(this.holes.get(w.from));
        return;
      }
      const hint = this.wiringLocked ? '' : '（点击拔除）';
      this.handlers.onHoverText(`[导线] ${w.desc || `${w.from} ↔ ${w.to}`} ${hint}`);
    });

    layer.addEventListener('pointerout', (ev) => {
      if (!activeWireId) return;
      const rel = findWireGroup(ev.relatedTarget);
      if (rel && rel.getAttribute('data-wire-id') === activeWireId) return;
      activeWireId = null;
      const st = this._latestState;
      this.hoveredHoleId = null;
      this.hoveredNetId = null;
      if (st) this.refreshNetOverlay(st.analysis);
      this.handlers.onHoverText(null);
    });

    layer.addEventListener('click', (ev) => {
      const wg = findWireGroup(ev.target);
      if (!wg) return;
      const wid = wg.getAttribute('data-wire-id');
      if (!wid) return;
      ev.stopPropagation();
      this.handlers.onToggleWire(wid);
    });
  }

  _updateRailSplitColors(analysis) {
    if (!analysis?.holeNet) return;
    let key = '';
    const updates = [];
    for (let i = 0; i < this._railSplitEls.length; i++) {
      const r = this._railSplitEls[i];
      if (r.isR1Clk) {
        const ok = analysis.holeNet.get(`${r.idPrefix}R1B-6-1`) === analysis.holeNet.get(`${r.idPrefix}R1B-5-1`);
        key += ok ? '1' : '0';
        updates.push(ok ? '#0e7490' : '#94a3b8');
      } else {
        const gndOk = analysis.holeNet.get(`${r.idPrefix}${r.railId}T-6-1`) === analysis.gndPostNet;
        const vccOk = analysis.holeNet.get(`${r.idPrefix}${r.railId}B-6-1`) === analysis.vccPostNet;
        const ok = gndOk && vccOk;
        key += ok ? '1' : '0';
        updates.push(ok ? '#16a34a' : '#ef4444');
      }
    }
    if (key === this._lastRailKey) return;
    this._lastRailKey = key;
    for (let i = 0; i < this._railSplitEls.length; i++) {
      const r = this._railSplitEls[i];
      const stroke = updates[i];
      if (r.lastStroke !== stroke) {
        r.lastStroke = stroke;
        r.el.setAttribute('stroke', stroke);
      }
    }
  }

  _updateReserveBoxes() {
    if (this._lastReserveKey === 'cleared') return;
    this._lastReserveKey = 'cleared';
    if (this._reserveLayer) this._reserveLayer.innerHTML = '';
  }

  render(state) {
    const { wires, components, analysis, mode, wireToolActive, wiringLocked } = state;
    this._latestState = state;
    this.wiringLocked = Boolean(wiringLocked);
    if (!this.svg.getAttribute('viewBox')) {
      this.setZoomMode(this.zoomMode);
    }
    this.svg.classList.toggle('is-locked', this.wiringLocked);
    this.svg.classList.toggle('is-hole-clickable', Boolean(wireToolActive || state.probeToolActive));

    this._buildStaticLayersOnce();

    this._updateRailSplitColors(analysis);
    this._updateReserveBoxes(analysis);

    const pwr = Boolean(state.powerOn);
    if (this._lastPowerOn !== pwr && this._v1Els) {
      this._lastPowerOn = pwr;
      const col = pwr ? '#d64541' : '#64748b';
      this._v1Els.ring.setAttribute('stroke', col);
      this._v1Els.core.setAttribute('fill', col);
      this._v1Els.label.textContent = pwr ? '+5V' : 'OFF';
    }

    this.renderWires(wires, state);
    this.renderComponents(components, state);

    if (mode === 'guide' && !state.probeToolActive) {
      this.renderStepTargets(state);
    } else if (this._lastStepKey !== 'off') {
      this._lastStepKey = 'off';
      this._stepTargetsLayer.innerHTML = '';
      this._pendingStepHoleIds.clear();
    }

    if (this.showNetHighlight && this.hoveredNetId && this.hoveredHoleId) {
      this.hoveredNetId = analysis.holeNet.get(this.hoveredHoleId);
    }
    this.refreshNetOverlay(analysis);

    if (wireToolActive && this.wireStartHoleId && this.holes.has(this.wireStartHoleId)) {
      const sh = this.holes.get(this.wireStartHoleId);
      this._wireStartRing.setAttribute('cx', sh.x);
      this._wireStartRing.setAttribute('cy', sh.y);
      this._wireStartRing.style.display = '';
    } else {
      this._wireStartRing.style.display = 'none';
      if (this._wirePreviewLine) this._wirePreviewLine.style.display = 'none';
      if (this._wireEndRing) this._wireEndRing.style.display = 'none';
    }
  }

  _syncRulerHighlights() {
    if (!this.svg) return;
    const cols = new Set();
    const rows = new Set();
    const stepCols = new Set();
    const stepRows = new Set();

    const addHoleTo = (hid, colSet, rowSet) => {
      const h = this.holes.get(hid);
      if (!h || h.kind === 'post' || h.kind === 'probe') return;
      const cVal = h.kind === 'strip' ? h.col : h.colApprox;
      if (h.boardHalf && cVal) colSet.add(`${h.boardHalf}-${cVal}`);
      if (h.kind === 'strip' && h.strip && h.row) {
        rowSet.add(`${h.strip}-${h.row}`);
      } else if (h.kind === 'rail' && h.rail && h.rowKey) {
        rowSet.add(`${h.rail}-${h.rowKey}`);
      }
    };

    if (this.hoveredHoleId) addHoleTo(this.hoveredHoleId, cols, rows);
    for (const hid of this._pendingStepHoleIds) addHoleTo(hid, stepCols, stepRows);

    this.svg._rulerHighlight = { cols, rows, stepCols, stepRows };
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function' && typeof CustomEvent === 'function') {
      window.dispatchEvent(new CustomEvent('uib68:ruler-sync'));
    }
  }

  refreshNetOverlay(analysis) {
    this._showNetOverlay(analysis);
    this._syncRulerHighlights();
  }

  _showNetOverlay(analysis) {
    const layer = this.netOverlayGroup;
    if (!layer) return;
    // Cache only a small working set. A new analysis may reuse the same net
    // name with entirely different holes or routing.
    if (analysis !== this._overlayAnalysis) {
      this._overlayAnalysis = analysis;
      this._netOverlays.clear();
      this._activeOverlay = null;
      if (layer.firstChild) layer.replaceChildren();
    }
    const id = this.showNetHighlight && this.hoveredNetId;
    this.svg.classList.toggle('has-net-focus', Boolean(id));
    let overlay = this._netOverlays.get(id);
    if (overlay && this._activeOverlay === overlay) return;
    if (this._activeOverlay) this._activeOverlay.setAttribute('opacity', '0');
    this._activeOverlay = null;
    if (!id) return;
    if (!overlay) {
      overlay = el('g');
      this.renderNetOverlay(analysis, id, overlay);
      if (this._netOverlays.size >= 12) {
        const oldest = this._netOverlays.keys().next().value;
        this._netOverlays.get(oldest).remove();
        this._netOverlays.delete(oldest);
      }
      this._netOverlays.set(id, overlay);
      layer.append(overlay);
    } else {
      overlay.removeAttribute('opacity');
    }
    this._activeOverlay = overlay;
  }

  renderNetOverlay(analysis, netId, g) {
    const netHoles = analysis.netHoles.get(netId) || [];

    const busGroups = new Map();
    const outlineParts = [];
    for (const hid of netHoles) {
      const h = this.holes.get(hid);
      if (!h) continue;
      if (h.kind !== 'post' && h.kind !== 'probe') {
        outlineParts.push(`M${(h.x - 3.3).toFixed(1)} ${(h.y - 3.3).toFixed(1)}h6.6v6.6h-6.6Z`);
      }
      if (!busGroups.has(h.internalBus)) busGroups.set(h.internalBus, []);
      busGroups.get(h.internalBus).push(h);
    }

    for (const list of busGroups.values()) {
      if (list.length === 1) {
        const h = list[0];
        el('circle', { cx: h.x, cy: h.y, r: 6.8, fill: 'rgba(14, 116, 144, 0.24)', stroke: '#0e7490', 'stroke-width': 1.3 }, g);
        continue;
      }
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
      for (const h of list) {
        if (h.x < minX) minX = h.x;
        if (h.x > maxX) maxX = h.x;
        if (h.y < minY) minY = h.y;
        if (h.y > maxY) maxY = h.y;
      }
      el('rect', {
        x: minX - 5.2,
        y: minY - 5.2,
        width: maxX - minX + 10.4,
        height: maxY - minY + 10.4,
        rx: 4,
        fill: 'rgba(14, 116, 144, 0.16)',
        stroke: 'rgba(14, 116, 144, 0.78)',
        'stroke-width': 1.3,
      }, g);
    }

    if (outlineParts.length > 0) {
      el('path', {
        d: outlineParts.join(''),
        fill: 'rgba(14, 116, 144, 0.2)',
        stroke: '#0e7490',
        'stroke-width': 1.35,
      }, g);
    }

    for (const item of this._wireGeomById.values()) {
      if (analysis.holeNet.get(item.w.from) !== netId) continue;
      this._appendWireLayers(g, item.d, item.a, item.b, item.style, {
        isLong: item.isLong,
        isHighlighted: true,
      });
    }
  }

  buildWirePathD(w, a, b, seamBaseX, placedH, placedV) {
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    if (w.gutter === 'top-rail') {
      const laneY = w.color === '#dc2626' ? 446 : 458;
      const laneX = w.color === '#dc2626' ? seamBaseX - 28 : seamBaseX - 36;
      return `M ${a.x} ${a.y} L ${a.x} ${laneY} L ${laneX} ${laneY} L ${laneX} ${b.y} L ${b.x} ${b.y}`;
    }
    if (w.gutter === 'seam') {
      const laneX = w.color === '#dc2626' ? seamBaseX - 26 : seamBaseX - 34;
      return `M ${a.x} ${a.y} L ${laneX} ${a.y} L ${laneX} ${b.y} L ${b.x} ${b.y}`;
    }
    if (w.arc) {
      return `M ${a.x} ${a.y} Q ${(a.x + b.x) / 2} ${(a.y + b.y) / 2 + w.arc} ${b.x} ${b.y}`;
    }
    if (Math.abs(dy) < 1 && Math.abs(dx) >= 2) {
      const minX = Math.min(a.x, b.x);
      const maxX = Math.max(a.x, b.x);
      const isMap = placedH instanceof Map;
      const bucketKey = Math.round(a.y / 2);
      let overlapCount = 0;
      if (isMap) {
        for (let k = bucketKey - 1; k <= bucketKey + 1; k++) {
          const list = placedH.get(k);
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const s = list[i];
            if (Math.abs(s.fixed - a.y) < 2.2 && Math.min(s.max, maxX) - Math.max(s.min, minX) > 2) {
              overlapCount += 1;
            }
          }
        }
      } else {
        for (let i = 0; i < placedH.length; i++) {
          const s = placedH[i];
          if (Math.abs(s.fixed - a.y) < 2.2 && Math.min(s.max, maxX) - Math.max(s.min, minX) > 2) {
            overlapCount += 1;
          }
        }
      }
      if (overlapCount > 0) {
        const tier = Math.ceil(overlapCount / 2);
        const sign = overlapCount % 2 === 1 ? -1 : 1;
        const bow = sign * (Math.min(9.5, Math.max(6.5, (maxX - minX) * 0.16)) + (tier - 1) * 4);
        return `M ${a.x} ${a.y} Q ${(a.x + b.x) / 2} ${(a.y + b.y) / 2 + bow} ${b.x} ${b.y}`;
      }
      const seg = { fixed: a.y, min: minX, max: maxX };
      if (isMap) {
        let arr = placedH.get(bucketKey);
        if (!arr) { arr = []; placedH.set(bucketKey, arr); }
        arr.push(seg);
      } else {
        placedH.push(seg);
      }
      return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
    }
    if (Math.abs(dx) < 1 && Math.abs(dy) >= 2) {
      const minY = Math.min(a.y, b.y);
      const maxY = Math.max(a.y, b.y);
      const isMap = placedV instanceof Map;
      const bucketKey = Math.round(a.x / 2);
      let overlapCount = 0;
      if (isMap) {
        for (let k = bucketKey - 1; k <= bucketKey + 1; k++) {
          const list = placedV.get(k);
          if (!list) continue;
          for (let i = 0; i < list.length; i++) {
            const s = list[i];
            if (Math.abs(s.fixed - a.x) < 2.2 && Math.min(s.max, maxY) - Math.max(s.min, minY) > 2) {
              overlapCount += 1;
            }
          }
        }
      } else {
        for (let i = 0; i < placedV.length; i++) {
          const s = placedV[i];
          if (Math.abs(s.fixed - a.x) < 2.2 && Math.min(s.max, maxY) - Math.max(s.min, minY) > 2) {
            overlapCount += 1;
          }
        }
      }
      if (overlapCount > 0) {
        const tier = Math.ceil(overlapCount / 2);
        const sign = overlapCount % 2 === 1 ? -1 : 1;
        const bow = sign * (Math.min(9.5, Math.max(6.5, (maxY - minY) * 0.14)) + (tier - 1) * 4);
        return `M ${a.x} ${a.y} Q ${(a.x + b.x) / 2 + bow} ${(a.y + b.y) / 2} ${b.x} ${b.y}`;
      }
      const seg = { fixed: a.x, min: minY, max: maxY };
      if (isMap) {
        let arr = placedV.get(bucketKey);
        if (!arr) { arr = []; placedV.set(bucketKey, arr); }
        arr.push(seg);
      } else {
        placedV.push(seg);
      }
      return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
    }
    return `M ${a.x} ${a.y} L ${b.x} ${b.y}`;
  }

  renderStepTargets(state) {
    const { currentStep, wires, components, analysis } = state;
    const pendingWires = wires.filter(
      (w) =>
        !w.isCustom &&
        !w.defaultDisabled &&
        w.step === currentStep &&
        w.enabled === false
    );
    const pendingComps = components.filter((c) => c.step === currentStep && c.enabled === false);

    const stepKey = `${currentStep}|w:${pendingWires.map((w) => w.id).join(',')}|c:${pendingComps.map((c) => `${c.id}:${c.from || c.anode || ''}`).join(',')}`;
    if (stepKey === this._lastStepKey) return;
    this._lastStepKey = stepKey;

    const g = this._stepTargetsLayer;
    g.innerHTML = '';

    const targetHoles = new Set();
    const seamBaseX = colToX(1, 'R');
    const ghostPlacedH = new Map();
    const ghostPlacedV = new Map();

    for (const w of pendingWires) {
      targetHoles.add(w.from);
      targetHoles.add(w.to);
    }
    for (const c of pendingComps) {
      if (c.pinMap) {
        Object.values(c.pinMap).forEach((p) => targetHoles.add(p.hole));
      } else if (c.kind === 'resistor') {
        targetHoles.add(c.from);
        targetHoles.add(c.to);
      } else if (c.kind === 'capacitor' || c.kind === 'led') {
        targetHoles.add(c.anode);
        targetHoles.add(c.cathode);
      }
    }

    this._pendingStepHoleIds = targetHoles;
    for (const hid of targetHoles) {
      const h = this.holes.get(hid);
      if (!h) continue;
      el('circle', {
        cx: h.x,
        cy: h.y,
        r: 7.4,
        fill: 'none',
        stroke: '#0e7490',
        'stroke-width': 2,
        'pointer-events': 'none',
        class: 'target-ring',
      }, g);
    }

    for (const w of pendingWires) {
      const a = this.holes.get(w.from);
      const b = this.holes.get(w.to);
      if (!a || !b) continue;
      const d = this.buildWirePathD(w, a, b, seamBaseX, ghostPlacedH, ghostPlacedV);
      const gg = el('g', { class: 'step-ghost step-ghost-wire', style: 'cursor:pointer;' }, g);

      el('path', {
        d,
        fill: 'none',
        stroke: 'rgba(14, 116, 144, 0.22)',
        'stroke-width': 7.2,
        'stroke-linecap': 'round',
        'pointer-events': 'none',
      }, gg);
      el('path', {
        d,
        fill: 'none',
        stroke: '#0e7490',
        'stroke-width': 3.0,
        'stroke-linecap': 'round',
        'stroke-dasharray': '6,4',
        opacity: '0.9',
        'pointer-events': 'none',
      }, gg);
      el('path', {
        d,
        fill: 'none',
        stroke: 'transparent',
        'stroke-width': 13,
      }, gg);
      el('circle', { cx: a.x, cy: a.y, r: 3.1, fill: '#f8fafc', stroke: '#0e7490', 'stroke-width': 1.3, 'pointer-events': 'none' }, gg);
      el('circle', { cx: b.x, cy: b.y, r: 3.1, fill: '#f8fafc', stroke: '#0e7490', 'stroke-width': 1.3, 'pointer-events': 'none' }, gg);

      gg.addEventListener('mouseenter', () => {
        const st = this._latestState;
        this.hoveredHoleId = w.from;
        this.hoveredNetId = (st?.analysis || analysis).holeNet.get(w.from);
        this.refreshNetOverlay(st?.analysis || analysis);
        this.handlers.onHoverText(`[第${currentStep}步待连导线] ${w.desc || `${w.from} → ${w.to}`}（点击虚影即可插上本线）`);
      });
      gg.addEventListener('mouseleave', () => {
        const st = this._latestState;
        this.hoveredHoleId = null;
        this.hoveredNetId = null;
        this.refreshNetOverlay(st?.analysis || analysis);
        this.handlers.onHoverText(null);
      });
      gg.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.handlers.onInstallStepWire?.(w.id);
      });
    }

    for (const c of pendingComps) {
      let box = null;
      let lbl = `+ ${c.label || c.shortTag || c.name}`;
      if (c.kind === 'ic' && c.pinMap) {
        const halfPins = c.pins / 2;
        const h1 = this.holes.get(c.pinMap[1].hole);
        const hHalf = this.holes.get(c.pinMap[halfPins].hole);
        const hTopL = this.holes.get(c.pinMap[c.pins].hole);
        if (h1 && hHalf && hTopL) {
          box = { x: h1.x - 8, y: hTopL.y + 2, w: hHalf.x - h1.x + 16, h: h1.y - hTopL.y - 4 };
          lbl = `+ ${c.name}`;
        }
      } else if (c.kind === 'seg7' && c.pinMap) {
        const hG = this.holes.get(c.pinMap.g.hole);
        const hB = this.holes.get(c.pinMap.b.hole);
        const hE = this.holes.get(c.pinMap.e.hole);
        if (hG && hB && hE) {
          box = { x: hG.x - 8, y: hG.y - 3, w: hB.x - hG.x + 16, h: hE.y - hG.y + 6 };
          lbl = '+ 数码管';
        }
      } else if (c.kind === 'resistor') {
        const a = this.holes.get(c.from);
        const b = this.holes.get(c.to);
        if (a && b) {
          const minX = Math.min(a.x, b.x) - 10;
          const minY = Math.min(a.y, b.y) - 10;
          box = { x: minX, y: minY, w: Math.max(24, Math.abs(b.x - a.x) + 20), h: Math.max(24, Math.abs(b.y - a.y) + 20) };
          lbl = `+ ${c.label || '电阻'}`;
        }
      } else if (c.kind === 'capacitor' || c.kind === 'led') {
        const a = this.holes.get(c.anode);
        const k = this.holes.get(c.cathode);
        if (a && k) {
          const minX = Math.min(a.x, k.x) - 14;
          const isUp = c.kind === 'capacitor' && c.bodyDir === 'up';
          const minY = isUp ? Math.min(a.y, k.y) - 44 : Math.min(a.y, k.y) - 14;
          const hVal = c.kind === 'capacitor' ? 54 : Math.max(28, Math.abs(k.y - a.y) + 28);
          box = { x: minX, y: minY, w: Math.max(32, Math.abs(k.x - a.x) + 28), h: hVal };
          lbl = `+ ${c.label || c.name || 'LED'}`;
        }
      }

      if (!box) continue;
      const cg = el('g', { class: 'step-ghost step-ghost-comp', style: 'cursor:pointer;' }, g);
      el('rect', {
        x: box.x,
        y: box.y,
        width: box.w,
        height: box.h,
        rx: 5,
        fill: 'rgba(14, 116, 144, 0.14)',
        stroke: '#0e7490',
        'stroke-width': 1.7,
        'stroke-dasharray': '5,3',
      }, cg);
      const pillW = Math.min(Math.max(44, lbl.length * 7.2 + 12), Math.max(54, box.w + 18));
      const pillX = box.x + box.w / 2 - pillW / 2;
      const pillY = box.y + box.h / 2 - 8;
      el('rect', {
        x: pillX,
        y: pillY,
        width: pillW,
        height: 16,
        rx: 3,
        fill: '#1f2329',
        'pointer-events': 'none',
      }, cg);
      el('text', {
        x: box.x + box.w / 2,
        y: box.y + box.h / 2 + 3.2,
        'text-anchor': 'middle',
        fill: '#f4f4f6',
        'font-size': '9',
        'font-weight': '650',
        'pointer-events': 'none',
      }, cg).textContent = lbl;

      cg.addEventListener('mouseenter', () => {
        this.handlers.onHoverText(`[第${currentStep}步待装元件] ${c.desc || c.name}（点击虚影即可插装到位）`);
      });
      cg.addEventListener('mouseleave', () => this.handlers.onHoverText(null));
      cg.addEventListener('click', (ev) => {
        ev.stopPropagation();
        this.handlers.onInstallStepComponent?.(c.id);
      });
    }
  }

  _appendWireLayers(parent, d, a, b, style, { isLong = false, isHighlighted = false } = {}) {
    if (isHighlighted) {
      el('path', {
        d,
        fill: 'none',
        stroke: 'rgba(14, 116, 144, 0.36)',
        'stroke-width': 7.6,
        'stroke-linecap': 'round',
        'stroke-linejoin': 'round',
        'pointer-events': 'none',
      }, parent);
    }

    if (!isHighlighted) el('path', { d, fill: 'none', stroke: 'transparent', 'stroke-width': 9 }, parent);
    el('path', {
      d,
      fill: 'none',
      stroke: 'rgba(20, 24, 30, 0.18)',
      'stroke-width': 5.8,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      transform: `translate(0, ${isLong ? 2.0 : 1.35})`,
      'pointer-events': 'none',
    }, parent);

    el('path', {
      d,
      fill: 'none',
      stroke: style.edge,
      'stroke-width': 5.0,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }, parent);

    el('path', {
      d,
      fill: 'none',
      stroke: style.main,
      'stroke-width': 4.0,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
    }, parent);

    el('path', {
      d,
      fill: 'none',
      stroke: 'rgba(255, 255, 255, 0.28)',
      'stroke-width': 0.85,
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      transform: 'translate(-0.28, -0.38)',
      'pointer-events': 'none',
    }, parent);

    el('circle', { cx: a.x, cy: a.y, r: 2.05, fill: '#d6dbe2', stroke: '#4b525e', 'stroke-width': 0.65 }, parent);
    el('circle', { cx: b.x, cy: b.y, r: 2.05, fill: '#d6dbe2', stroke: '#4b525e', 'stroke-width': 0.65 }, parent);
  }

  renderWires(wires, state) {
    const maxStep = state.maxStep || 36;
    const hlStep =
      state.mode === 'guide' && state.highlightCurrentStep && state.currentStep < maxStep
        ? state.currentStep
        : 0;

    // Preserve distance order: inserting a shorter jumper can reroute another
    // jumper. Recompute the paths only on topology changes, then reconcile
    // individual nodes by ID, including any neighbours that changed lanes.
    let changed = false;
    let count = 0;
    for (const w of wires) {
      if (w.enabled === false) continue;
      const old = this._wireOrder[count++];
      if (!old || old.id !== w.id || old.from !== w.from || old.to !== w.to ||
          old.arc !== w.arc || old.gutter !== w.gutter || old.color !== w.color) changed = true;
    }
    if (changed || count !== this._wireOrder.length) {
      this._overlayAnalysis = null;
      this._wireById.clear();
      this._wireOrder.length = 0;
      const items = [];
      for (const w of wires) {
        if (w.enabled === false) continue;
        const a = this.holes.get(w.from);
        const b = this.holes.get(w.to);
        if (!a || !b) continue;
        this._wireById.set(w.id, w);
        this._wireOrder.push({ id: w.id, from: w.from, to: w.to, color: w.color, arc: w.arc, gutter: w.gutter });
        items.push({ w, a, b, dist: Math.hypot(b.x - a.x, b.y - a.y) });
      }
      items.sort((p, q) => p.dist - q.dist);
      const layer = this._wiresLayer;
      const previous = this._wireGeomById;
      const current = new Map();
      const placedH = new Map();
      const placedV = new Map();
      const seam = colToX(1, 'R');
      for (const [id, item] of previous) {
        if (!this._wireById.has(id)) item.node.remove();
      }
      let cursor = layer.firstChild;
      for (const { w, a, b, dist } of items) {
        const d = this.buildWirePathD(w, a, b, seam, placedH, placedV);
        const style = getWireStyle(w.color);
        const isLong = dist > 260 || Boolean(w.gutter);
        let item = previous.get(w.id);
        if (!item || item.d !== d || item.style !== style || item.isLong !== isLong) {
          const node = el('g', { class: 'wire-group', 'data-wire-id': w.id });
          this._appendWireLayers(node, d, a, b, style, { isLong });
          if (item) {
            if (cursor === item.node) cursor = node;
            item.node.replaceWith(node);
          }
          item = { w, a, b, d, style, isLong, node, highlighted: false };
        }
        item.w = w;
        if (cursor !== item.node) layer.insertBefore(item.node, cursor);
        cursor = item.node.nextSibling;
        current.set(w.id, item);
      }
      this._wireGeomById = current;
    }
    for (const item of this._wireGeomById.values()) {
      const highlight = item.w.step === hlStep && !item.w.isCustom;
      if (item.highlighted === highlight) continue;
      item.highlighted = highlight;
      if (highlight) {
        const halo = el('path', {
          d: item.d, fill: 'none', stroke: 'rgba(14, 116, 144, 0.28)',
          'stroke-width': 7, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
          'pointer-events': 'none',
        });
        item.node.prepend(halo);
      } else item.node.firstChild.remove();
    }
  }

  renderComponents(components, state) {
    const g = this._compsLayer;
    const hlStep = state.mode === 'guide' && state.highlightCurrentStep &&
      state.currentStep < (state.maxStep || 36) ? state.currentStep : 0;
    // The component catalog has stable IDs and order. Keep the LED and segment
    // references alive when a different chip changes or a guide step moves.
    let cursor = g.firstChild;
    for (const c of components) {
      let entry = this._componentNodes.get(c.id);
      const highlighted = c.step === hlStep;
      const signature = [c.from, c.to, c.anode, c.cathode, c.label, c.value,
        c.reversed, highlighted, this.showPinLabels].join('|');
      if (entry && (c.enabled === false || entry.signature !== signature)) {
        if (cursor === entry.node) cursor = cursor.nextSibling;
        entry.node.remove();
        this._componentNodes.delete(c.id);
        delete this.segBarEls[c.id];
        delete this.ledEls[c.id];
        entry = null;
        this._visCache = null;
      }
      if (c.enabled === false) continue;
      if (!entry) {
        const fragment = document.createDocumentFragment();
        if (c.kind === 'ic') this.renderIC(c, fragment, state);
        else if (c.kind === 'seg7') this.render7Seg(c, fragment, state);
        else if (c.kind === 'resistor') this.renderResistor(c, fragment, state);
        else if (c.kind === 'capacitor') this.renderCapacitor(c, fragment, state);
        else if (c.kind === 'led') this.renderLED(c, fragment, state);
        const node = fragment.firstChild;
        if (!node) continue;
        g.insertBefore(node, cursor);
        entry = { node, signature };
        this._componentNodes.set(c.id, entry);
        this._visCache = null;
      }
      cursor = entry.node.nextSibling;
    }
  }

  renderIC(ic, parent, state) {
    const halfPins = ic.pins / 2;
    const hPin1 = this.holes.get(ic.pinMap[1].hole);
    const hPinLastBot = this.holes.get(ic.pinMap[halfPins].hole);
    const hPinTopLeft = this.holes.get(ic.pinMap[ic.pins].hole);
    if (!hPin1 || !hPinLastBot || !hPinTopLeft) return;

    const x1 = hPin1.x - 7;
    const x2 = hPinLastBot.x + 7;
    const yTop = hPinTopLeft.y + 4;
    const yBot = hPin1.y - 4;
    const bodyW = x2 - x1;
    const bodyH = yBot - yTop;
    const midY = (yTop + yBot) / 2;

    const cg = el('g', { class: 'comp-group' }, parent);

    const maxStep = state.maxStep || 36;
    if (
      state.mode === 'guide' &&
      state.highlightCurrentStep &&
      state.currentStep < maxStep &&
      ic.step === state.currentStep
    ) {
      el('rect', {
        x: x1 - 4,
        y: yTop - 4,
        width: bodyW + 8,
        height: bodyH + 8,
        rx: 5,
        fill: 'none',
        stroke: 'rgba(14, 116, 144, 0.82)',
        'stroke-width': 2.2,
        'pointer-events': 'none',
      }, cg);
    }

    for (let p = 1; p <= ic.pins; p++) {
      const pInfo = ic.pinMap[p];
      const hole = this.holes.get(pInfo.hole);
      const isTop = p > halfPins;
      const pinG = el('g', { class: 'ic-pin-hit', 'data-hole': hole.id }, cg);
      el('rect', { x: hole.x - 7, y: hole.y - 7, width: 14, height: 14, fill: 'transparent' }, pinG);
      el('rect', {
        x: hole.x - 2.2,
        y: isTop ? hole.y - 2 : yBot - 1,
        width: 4.4,
        height: isTop ? yTop - hole.y + 4 : hole.y - yBot + 3,
        fill: 'url(#contact)',
        stroke: '#6c737f',
        'stroke-width': 0.5,
      }, pinG);
      el('rect', {
        x: hole.x - 1.5,
        y: hole.y - 1.5,
        width: 3.0,
        height: 3.0,
        fill: '#89909c',
      }, pinG);
    }

    el('rect', { x: x1 + 1, y: yTop + 4, width: bodyW, height: bodyH, rx: 4, fill: '#142135', opacity: .22 }, cg);
    el('rect', {
      x: x1,
      y: yTop,
      width: bodyW,
      height: bodyH,
      rx: 3,
      fill: 'url(#dip)',
      stroke: '#111419',
      'stroke-width': 1.2,
    }, cg);
    el('rect', {
      x: x1 + 1,
      y: yBot - 2.2,
      width: bodyW - 2,
      height: 2,
      rx: 1,
      fill: '#14171c',
      'pointer-events': 'none',
    }, cg);
    el('line', {
      x1: x1 + 3,
      y1: yTop + 1.1,
      x2: x2 - 3,
      y2: yTop + 1.1,
      stroke: 'rgba(255, 255, 255, 0.09)',
      'stroke-width': 0.9,
      'pointer-events': 'none',
    }, cg);

    el('path', { d: `M ${x1} ${midY - 7} A 7 7 0 0 1 ${x1} ${midY + 7} Z`, fill: '#15181e', stroke: '#3a3f4a', 'stroke-width': 0.6 }, cg);
    el('circle', { cx: x1 + 7, cy: yBot - 7, r: 2.2, fill: '#14171c', stroke: 'rgba(255,255,255,0.16)', 'stroke-width': 0.5 }, cg);

    const cx = (x1 + x2) / 2 + 2;
    if (ic.labelTag) {
      el('text', {
        x: cx,
        y: midY - 1,
        'text-anchor': 'middle',
        fill: '#e6ebf3',
        'font-size': '9.6',
        'font-weight': '750',
      }, cg).textContent = ic.name;
      el('text', {
        x: cx,
        y: midY + 9.5,
        'text-anchor': 'middle',
        fill: '#67e8f9',
        'font-size': '7.4',
        'font-weight': '650',
      }, cg).textContent = ic.labelTag;
    } else {
      el('text', {
        x: cx,
        y: midY + 3.5,
        'text-anchor': 'middle',
        fill: '#e6ebf3',
        'font-size': '10',
        'font-weight': '750',
      }, cg).textContent = ic.name;
    }

    if (this.showPinLabels) {
      const pins = new NumberStrip(6.1, '#7dd3fc', 2.4, 'ic-pin-lbl');
      for (let p = 1; p <= ic.pins; p++) {
        const hole = this.holes.get(ic.pinMap[p].hole);
        pins.add(hole.x, p > halfPins ? yTop + 8.5 : yBot - 3, p);
      }
      pins.draw(cg);
    }

    cg.addEventListener('mouseenter', () => {
      this.handlers.onHoverText(`[芯片] ${ic.name} ${ic.subtitle || ''}（点击查看实时引脚）`);
    });
    cg.addEventListener('mouseleave', () => {
      this.handlers.onHoverText(null);
    });
    cg.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.handlers.onSelectChip(ic.id);
    });
  }

  render7Seg(disp, parent, state) {
    const hG = this.holes.get(disp.pinMap.g.hole);
    const hB = this.holes.get(disp.pinMap.b.hole);
    const hE = this.holes.get(disp.pinMap.e.hole);
    if (!hG || !hB || !hE) return;

    const x1 = hG.x - 8;
    const x2 = hB.x + 8;
    const yTopPin = hG.y;
    const yBotPin = hE.y;
    const bodyYTop = yTopPin - 3;
    const bodyYBot = yBotPin + 3;
    const w = x2 - x1;
    const h = bodyYBot - bodyYTop;

    const cg = el('g', { class: 'comp-group' }, parent);

    const maxStep = state.maxStep || 36;
    if (
      state.mode === 'guide' &&
      state.highlightCurrentStep &&
      state.currentStep < maxStep &&
      disp.step === state.currentStep
    ) {
      el('rect', {
        x: x1 - 4,
        y: bodyYTop - 4,
        width: w + 8,
        height: h + 8,
        rx: 6,
        fill: 'none',
        stroke: 'rgba(14, 116, 144, 0.82)',
        'stroke-width': 2.2,
        'pointer-events': 'none',
      }, cg);
    }

    for (let i = 0; i < 5; i++) {
      const hx = hG.x + i * BOARD_LAYOUT.colPitch;
      el('circle', { cx: hx, cy: yTopPin, r: 2.2, fill: 'url(#contact)' }, cg);
      el('circle', { cx: hx, cy: yBotPin, r: 2.2, fill: 'url(#contact)' }, cg);
    }

    el('rect', { x: x1 + 1, y: bodyYTop + 4, width: w, height: h, rx: 5, fill: '#142135', opacity: .23 }, cg);
    el('rect', {
      x: x1,
      y: bodyYTop,
      width: w,
      height: h,
      rx: 4,
      fill: 'url(#glass)',
      stroke: '#d6d9df',
      'stroke-width': 2.0,
    }, cg);
    el('polygon', {
      points: `${x1 + 2},${bodyYTop + 2} ${x2 - 2},${bodyYTop + 2} ${x1 + 2},${bodyYTop + h * 0.42}`,
      fill: 'rgba(255, 255, 255, 0.032)',
      'pointer-events': 'none',
    }, cg);

    const cx = (x1 + x2) / 2;
    const cy = (bodyYTop + bodyYBot) / 2;
    const t = 5.6;
    const hw = 17;
    const hh = 28;

    const skew = (x, y) => `${(x + (cy - y) * 0.08).toFixed(1)},${y.toFixed(1)}`;
    const poly = (pts) => pts.map(([px, py]) => skew(cx + px, cy + py)).join(' ');

    const segPolys = {
      a: poly([[-hw + 2, -hh], [hw - 2, -hh], [hw - 4.5, -hh + t], [-hw + 4.5, -hh + t]]),
      b: poly([[hw, -hh + 1], [hw, -1], [hw - t, -3], [hw - t, -hh + 4]]),
      c: poly([[hw, 1], [hw, hh - 1], [hw - t, hh - 4], [hw - t, 3]]),
      d: poly([[-hw + 4.5, hh - t], [hw - 4.5, hh - t], [hw - 2, hh], [-hw + 2, hh]]),
      e: poly([[-hw, 1], [-hw + t, 3], [-hw + t, hh - 4], [-hw, hh - 1]]),
      f: poly([[-hw, -hh + 1], [-hw + t, -hh + 4], [-hw + t, -3], [-hw, -1]]),
      g: poly([[-hw + 2, 0], [-hw + 5, -t / 2], [hw - 5, -t / 2], [hw - 2, 0], [hw - 5, t / 2], [-hw + 5, t / 2]]),
    };

    const segEls = {};
    for (const [seg, points] of Object.entries(segPolys)) {
      segEls[seg] = el('polygon', {
        points,
        fill: '#381e20',
        stroke: '#241213',
        'stroke-width': 0.6,
        'paint-order': 'stroke',
      }, cg);
    }
    segEls.dp = el('circle', { cx: cx + hw + 5, cy: cy + hh - 2, r: 2.4, fill: '#381e20' }, cg);

    this.segBarEls[disp.id] = segEls;

    el('text', {
      x: x1 + 5,
      y: bodyYTop + 12,
      'text-anchor': 'start',
      fill: '#9f8384',
      'font-size': '7.4',
      'font-weight': '750',
    }, cg).textContent = disp.shortTag || '';

    cg.addEventListener('mouseenter', () => {
      this.handlers.onHoverText(`[共阴数码管] ${disp.name} (${disp.startCol}~${disp.startCol + 4}列 · 上g/f/com/a/b 下e/d/com/c/dp)`);
    });
    cg.addEventListener('mouseleave', () => {
      this.handlers.onHoverText(null);
    });
    cg.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.handlers.onSelectChip('SEG7');
    });
  }

  renderResistor(r, parent, state) {
    const a = this.holes.get(r.from);
    const b = this.holes.get(r.to);
    if (!a || !b) return;

    const cg = el('g', { class: 'comp-group' }, parent);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const mx = (a.x + b.x) / 2;
    const my = (a.y + b.y) / 2;

    const maxStep = state.maxStep || 36;
    if (
      state.mode === 'guide' &&
      state.highlightCurrentStep &&
      state.currentStep < maxStep &&
      r.step === state.currentStep
    ) {
      el('circle', { cx: a.x, cy: a.y, r: 6.5, fill: 'none', stroke: 'rgba(14, 116, 144, 0.85)', 'stroke-width': 2, 'pointer-events': 'none' }, cg);
      el('circle', { cx: b.x, cy: b.y, r: 6.5, fill: 'none', stroke: 'rgba(14, 116, 144, 0.85)', 'stroke-width': 2, 'pointer-events': 'none' }, cg);
    }

    el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: 'rgba(20, 24, 30, 0.14)', 'stroke-width': 2.8, 'stroke-linecap': 'round', transform: 'translate(0, 1.2)', 'pointer-events': 'none' }, cg);
    el('line', { x1: a.x, y1: a.y, x2: b.x, y2: b.y, stroke: '#b8bec7', 'stroke-width': 2.1, 'stroke-linecap': 'round' }, cg);
    el('circle', { cx: a.x, cy: a.y, r: 2.0, fill: '#d6dbe2', stroke: '#4b525e', 'stroke-width': 0.6 }, cg);
    el('circle', { cx: b.x, cy: b.y, r: 2.0, fill: '#d6dbe2', stroke: '#4b525e', 'stroke-width': 0.6 }, cg);

    const bodyLen = Math.min(30, Math.max(20, len * 0.52));
    const hw = bodyLen / 2;
    const bg = el('g', { transform: `translate(${mx}, ${my}) rotate(${angle})` }, cg);

    const bodyCol = r.blueBody || r.value === 560 ? '#8db4db' : '#d6c39c';
    const rimCol = r.blueBody || r.value === 560 ? '#4d6f96' : '#7b6c4e';
    const dBody = `M ${-hw} -4.2 Q ${-hw * 0.52} -5.3 0 -4.2 Q ${hw * 0.52} -5.3 ${hw} -4.2 L ${hw} 4.2 Q ${hw * 0.52} 5.3 0 4.2 Q ${-hw * 0.52} 5.3 ${-hw} 4.2 Z`;
    el('path', {
      d: dBody,
      fill: bodyCol,
      stroke: rimCol,
      'stroke-width': 0.85,
      'stroke-linejoin': 'round',
    }, bg);

    [-0.29, -0.1, 0.1, 0.29].forEach((off, i) => {
      const col = (r.bands || [])[i];
      if (col) el('rect', { x: off * bodyLen - 1.15, y: -4.1, width: 2.3, height: 8.2, fill: col }, bg);
    });

    el('line', {
      x1: -hw + 1.5,
      y1: -2.0,
      x2: hw - 1.5,
      y2: -2.0,
      stroke: 'rgba(255, 255, 255, 0.34)',
      'stroke-width': 1.1,
      'stroke-linecap': 'round',
      'pointer-events': 'none',
    }, bg);

    const isSteep = Math.abs(dy) > Math.abs(dx) * 1.4;
    const lblX = mx;
    const lblY = isSteep ? my + (a.y < b.y ? 26 : -26) : my - 10;
    const txtLen = String(r.label || '').length;
    const tagW = Math.max(22, txtLen * 5.2 + 6);
    el('rect', {
      x: lblX - tagW / 2,
      y: lblY - 7.5,
      width: tagW,
      height: 10.5,
      rx: 2,
      fill: 'rgba(242, 239, 233, 0.9)',
      'pointer-events': 'none',
    }, cg);
    el('text', {
      x: lblX,
      y: lblY,
      'text-anchor': 'middle',
      fill: '#4b473f',
      'font-size': '7.8',
      'font-weight': '700',
      'pointer-events': 'none',
    }, cg).textContent = `${r.label}`;

    cg.addEventListener('mouseenter', () => {
      const st = this._latestState;
      this.hoveredHoleId = r.from;
      this.hoveredNetId = st.analysis.holeNet.get(r.from);
      this.refreshNetOverlay(st.analysis);
      const hint = this.wiringLocked ? '（已锁线保护）' : '（点击可拔除/插回）';
      this.handlers.onHoverText(`[电阻] ${r.desc} ${hint}`);
    });
    cg.addEventListener('mouseleave', () => {
      const st = this._latestState;
      this.hoveredHoleId = null;
      this.hoveredNetId = null;
      this.refreshNetOverlay(st.analysis);
      this.handlers.onHoverText(null);
    });
    cg.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.handlers.onToggleComponent(r.id);
    });
  }

  renderCapacitor(c, parent, state) {
    const negHole = this.holes.get(c.cathode);
    const posHole = this.holes.get(c.anode);
    if (!negHole || !posHole) return;

    const cg = el('g', { class: 'comp-group' }, parent);
    const mx = (negHole.x + posHole.x) / 2;
    const isUp = c.bodyDir === 'up';
    const w = 24;
    const h = 30;
    const bodyTopY = isUp ? Math.min(negHole.y, posHole.y) - h - 12 : Math.max(negHole.y, posHole.y) + 12;

    const maxStep = state.maxStep || 36;
    if (
      state.mode === 'guide' &&
      state.highlightCurrentStep &&
      state.currentStep < maxStep &&
      c.step === state.currentStep
    ) {
      el('rect', {
        x: mx - w / 2 - 4,
        y: bodyTopY - 4,
        width: w + 8,
        height: h + 8,
        rx: 6,
        fill: 'none',
        stroke: 'rgba(14, 116, 144, 0.85)',
        'stroke-width': 2.2,
        'pointer-events': 'none',
      }, cg);
    }
    const pinTargetY = isUp ? bodyTopY + h - 4 : bodyTopY + 4;
    const isNegLeft = negHole.x < posHole.x;

    el('line', { x1: negHole.x, y1: negHole.y, x2: negHole.x, y2: pinTargetY, stroke: '#b8bec7', 'stroke-width': 2.0 }, cg);
    el('line', { x1: posHole.x, y1: posHole.y, x2: posHole.x, y2: pinTargetY, stroke: '#b8bec7', 'stroke-width': 2.0 }, cg);
    el('circle', { cx: negHole.x, cy: negHole.y, r: 2.0, fill: '#d6dbe2', stroke: '#4b525e', 'stroke-width': 0.6 }, cg);
    el('circle', { cx: posHole.x, cy: posHole.y, r: 2.0, fill: '#d6dbe2', stroke: '#4b525e', 'stroke-width': 0.6 }, cg);

    const x0 = mx - w / 2;
    el('rect', { x: x0, y: bodyTopY, width: w, height: h, rx: 4, fill: '#1d273b', stroke: '#0f1623', 'stroke-width': 1.1 }, cg);
    el('circle', { cx: mx, cy: bodyTopY + 9, r: 7, fill: '#c4c8ce', stroke: '#8c929c', 'stroke-width': 0.7 }, cg);
    el('path', {
      d: `M ${mx - 2.6} ${bodyTopY + 5} L ${mx - 2.6} ${bodyTopY + 13} M ${mx + 2.4} ${bodyTopY + 5.3} L ${mx - 2.3} ${bodyTopY + 9} L ${mx + 2.4} ${bodyTopY + 12.7}`,
      fill: 'none',
      stroke: '#7e848f',
      'stroke-width': 0.75,
      'stroke-linecap': 'round',
    }, cg);

    const stripeX = isNegLeft ? x0 + 1 : x0 + w - 6.5;
    el('rect', { x: stripeX, y: bodyTopY + 1, width: 5.5, height: h - 2, rx: 1, fill: '#d1d5db' }, cg);
    el('text', { x: stripeX + 2.8, y: bodyTopY + 12, 'text-anchor': 'middle', fill: '#1f2329', 'font-size': '8.5', 'font-weight': '800' }, cg).textContent = '−';
    el('text', { x: isNegLeft ? x0 + w - 4.8 : x0 + 4.8, y: bodyTopY + 12, 'text-anchor': 'middle', fill: '#fca5a5', 'font-size': '8.5', 'font-weight': '800' }, cg).textContent = '+';
    el('text', { x: mx, y: bodyTopY + 25.5, 'text-anchor': 'middle', fill: '#e2e8f0', 'font-size': '7', 'font-weight': '700' }, cg).textContent = c.label;

    cg.addEventListener('mouseenter', () => {
      const st = this._latestState;
      this.hoveredHoleId = c.anode;
      this.hoveredNetId = st.analysis.holeNet.get(c.anode);
      this.refreshNetOverlay(st.analysis);
      const hint = this.wiringLocked ? '（已锁线保护）' : '（点击翻转正负极）';
      this.handlers.onHoverText(`[电解电容] ${c.label}：(-)在${c.cathode}，(+)在${c.anode}${hint}`);
    });
    cg.addEventListener('mouseleave', () => {
      const st = this._latestState;
      this.hoveredHoleId = null;
      this.hoveredNetId = null;
      this.refreshNetOverlay(st.analysis);
      this.handlers.onHoverText(null);
    });
    cg.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.handlers.onFlipOrToggleCap(c.id);
    });
  }

  renderLED(led, parent, state) {
    const aHole = this.holes.get(led.anode);
    const kHole = this.holes.get(led.cathode);
    if (!aHole || !kHole) return;

    const cg = el('g', { class: 'comp-group' }, parent);
    const mx = (aHole.x + kHole.x) / 2;
    const my = (aHole.y + kHole.y) / 2;

    const maxStep = state.maxStep || 36;
    if (
      state.mode === 'guide' &&
      state.highlightCurrentStep &&
      state.currentStep < maxStep &&
      led.step === state.currentStep
    ) {
      el('circle', { cx: mx, cy: my, r: 12, fill: 'none', stroke: 'rgba(14, 116, 144, 0.85)', 'stroke-width': 2.2, 'pointer-events': 'none' }, cg);
    }

    el('line', { x1: aHole.x, y1: aHole.y, x2: mx, y2: my, stroke: '#b8bec7', 'stroke-width': 2 }, cg);
    el('line', { x1: kHole.x, y1: kHole.y, x2: mx, y2: my, stroke: '#b8bec7', 'stroke-width': 2 }, cg);

    const glowEl = el('circle', { cx: mx, cy: my, r: 13.5, fill: 'rgba(255, 74, 58, 0)', 'pointer-events': 'none' }, cg);
    const domeEl = el('circle', { cx: mx, cy: my, r: 6.8, fill: '#5a2422', stroke: '#8f302c', 'stroke-width': 1.3 }, cg);
    el('circle', { cx: mx - 2.2, cy: my - 2.2, r: 1.7, fill: 'rgba(255, 255, 255, 0.45)', 'pointer-events': 'none' }, cg);
    this.ledEls[led.id] = { glowEl, domeEl };

    cg.addEventListener('mouseenter', () => {
      const st = this._latestState;
      this.hoveredHoleId = led.anode;
      this.hoveredNetId = st.analysis.holeNet.get(led.anode);
      this.refreshNetOverlay(st.analysis);
      const hint = this.wiringLocked ? '（已锁线保护）' : '（点击翻转正负极）';
      this.handlers.onHoverText(`[${led.name || 'LED'}] (+)在${led.anode}，(-)在${led.cathode}${hint}`);
    });
    cg.addEventListener('mouseleave', () => {
      const st = this._latestState;
      this.hoveredHoleId = null;
      this.hoveredNetId = null;
      this.refreshNetOverlay(st.analysis);
      this.handlers.onHoverText(null);
    });
    cg.addEventListener('click', (ev) => {
      ev.stopPropagation();
      this.handlers.onFlipOrToggleLed(led.id);
    });
  }

  updateLiveVisuals(sim) {
    if (!sim) return;
    if (!this._visCache) {
      this._visCache = {
        secLit: null,
        dispMasks: {},
      };
    }
    const cache = this._visCache;

    const secEls = this.ledEls.LED_SEC;
    if (secEls) {
      const lit = sim.ledBrightness > 0.5;
      if (cache.secLit !== lit) {
        cache.secLit = lit;
        secEls.domeEl.setAttribute('fill', lit ? '#ff4a3a' : '#5a2422');
        secEls.domeEl.setAttribute('stroke', lit ? '#fecaca' : '#8f302c');
        secEls.glowEl.setAttribute('fill', lit ? 'rgba(255, 74, 58, 0.45)' : 'rgba(255, 74, 58, 0)');
      }
    }

    for (const dispId of ['DISP_MT', 'DISP_MU', 'L_DISP_HT', 'L_DISP_HU']) {
      const bars = this.segBarEls[dispId];
      const st = sim.dispSegs[dispId];
      if (!bars || !st) continue;
      const mask =
        st.mask !== undefined
          ? st.mask
          : (st.a ? 1 : 0) |
            (st.b ? 2 : 0) |
            (st.c ? 4 : 0) |
            (st.d ? 8 : 0) |
            (st.e ? 16 : 0) |
            (st.f ? 32 : 0) |
            (st.g ? 64 : 0);
      const prevMask = cache.dispMasks[dispId];
      if (prevMask === mask) continue;
      cache.dispMasks[dispId] = mask;

      for (let i = 0; i < 7; i++) {
        const bit = 1 << i;
        if (prevMask !== undefined && ((prevMask & bit) === (mask & bit))) continue;
        const bar = bars[SEG_NAMES[i]];
        const on = (mask & bit) !== 0;
        bar.setAttribute('fill', on ? '#ff493c' : '#381e20');
        bar.setAttribute('stroke', on ? 'rgba(255, 73, 60, 0.38)' : '#241213');
        bar.setAttribute('stroke-width', on ? '2.1' : '0.6');
      }
    }
  }
}
