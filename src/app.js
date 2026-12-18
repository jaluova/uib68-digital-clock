import { createReadout } from './readout.js';
import { buildAllHoles } from './uib68.js';
import {
  MODULES,
  INITIAL_COMPONENTS,
  STANDARD_WIRES,
  STEPS,
} from './steps.js';
import { analyzeCircuit, SimEngine } from './circuit.js';
import { BoardView } from './boardView.js';
import {
  LOGIC_SCOPE_LAYOUT,
  LOGIC_CHANNELS,
  renderScope,
} from './scope.js';
import {
  MODULE_OBSERVE_GUIDES,
  verifyModule,
} from './verify.js';
import { SITE_CONFIG } from './siteConfig.js';

const MAX_STEP = STEPS.length; // 30
const MAX_UNDO = 40;

const CHIP_META = {
  LM555: {
    title: 'LM555CN · 单片定时器 (8-DIP)',
    role: '非稳态多谐振荡器（1Hz 标准秒脉冲源）',
    notes: [
      'Pin 2 (TRIG) < 1/3 Vcc (1.67V) 置位输出高电平，Pin 6 (THRES) > 2/3 Vcc (3.33V) 复位输出低电平',
      'Pin 4 (/RESET) 必须接 +5V 才能振荡；Pin 7 (DISCH) 经 Rb 对电容 C 放电',
      '理论公式：f ≈ 1.44 / ((Ra + 2·Rb) · C)，1Hz 配置 Ra=1.5kΩ, Rb=2.4kΩ, C=220μF',
    ],
  },
  '74LS00': {
    title: '74LS00 · 四 2 输入与非门 (14-DIP)',
    role: '组合逻辑反相 / 译码与进位控制门电路',
    notes: [
      '内含 4 组独立 2-NAND：1Y = /(1A·1B)，两输入短接可作反相器 (NOT) 使用',
      '秒/分 Mod-60 与时 Mod-24 级联中用于生成 ~M10 / ~M24 进位与同步归零逻辑',
      'Pin 7 = GND (0V)，Pin 14 = VCC (+5V)，未用输入端勿随意悬空',
    ],
  },
  '74LS163': {
    title: '74LS163 · 4 位同步二进制计数器 (16-DIP)',
    role: '同步清零 / 同步置数 0~9·0~5·0~2 计数器',
    notes: [
      '上升沿时钟触发 (CLK Pin 2)，同步清零 /CLR (Pin 1) 与同步置数 /LOAD (Pin 9) 均需配合时钟沿生效',
      '使能端 ENP (Pin 7) 与 ENT (Pin 10) 同为高电平时允许计数；RCO = Q3·Q2·Q1·Q0·ENT',
      'Pin 8 = GND (0V)，Pin 16 = VCC (+5V)，BCD 输出顺序 Q0(14) Q1(13) Q2(12) Q3(11)',
    ],
  },
  CD4511: {
    title: 'CD4511BE · BCD 锁存 / 7段共阴译码驱动器 (16-DIP)',
    role: '将计数器 4 位 BCD 码译码并驱动共阴七段数码管',
    notes: [
      '灯测试 /LT (Pin 3)=1、消隐 /BI (Pin 4)=1、锁存 /LE (Pin 5)=0 时处于正常实时译码显示状态',
      '输入 DCBA = Q3..Q0 分别对应 Pin 6(D) Pin 2(C) Pin 1(B) Pin 7(A)',
      '输出 a~g 经 560Ω 限流排阻驱动共阴极数码管；Pin 8 = GND，Pin 16 = VCC',
    ],
  },
};

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatHHMM(h) {
  return String(Math.max(0, Math.min(23, Number(h) || 0))).padStart(2, '0');
}

function updateText(el, text) {
  if (el && el.textContent !== text) el.textContent = text;
}

const renderedMarkup = new WeakMap();
function updateMarkup(el, html) {
  if (renderedMarkup.get(el) === html) return;
  el.innerHTML = html;
  renderedMarkup.set(el, html);
}

export function cloneInitialState() {
  const components = INITIAL_COMPONENTS.map((c) => ({
    ...c,
    pinMap: c.pinMap ? { ...c.pinMap } : undefined,
    enabled: true,
    reversed: false,
  }));

  const wires = STANDARD_WIRES.map((w) => ({
    ...w,
    enabled: true,
    isCustom: false,
  }));

  return { components, wires };
}

export class App {
  constructor() {
    this.holes = buildAllHoles();
    this.sim = new SimEngine();

    const initial = cloneInitialState();
    this.components = initial.components;
    this.wires = initial.wires;

    this.mode = 'guide';
    this.currentStep = MAX_STEP;
    this.maxStep = MAX_STEP;
    this.selectedModule = 7;
    this.powerOn = true;
    this.wiringLocked = true;
    this.probeToolActive = false;
    this.wireStartHoleId = null;
    this.scopeMode = 'logic';
    this.speedMultiplier = 1;
    this.selectedPinoutChipId = 'L_B_163_HU';
    this.activeTab = 'guide';
    this.drawerOpen = false;
    this.paused = false;
    this.focusMode = false;
    this.redoStack = [];
    this.activeScopeChKey = null;
    this.verifyResult = null;
    this.customWireSeq = 1;
    this.undoStack = [];
    this.hoverHole = null;
    this.hoverInfoText = '';
    this.lastAnalysis = null;
    this._toastTimer = null;
    this._lastFrameTime = null;
    this._uiTick = 0;

    this._cacheDom();
    this.drawReadout = createReadout(document.getElementById('clock-face'));
    this._initBoardView();
    this._populateSelects();
    this._bindEvents();
    this._initAboutModal();

    // 默认上电即展示完整 24H 时钟（23:59:55 起步，5 个脉冲后观察跨日 23:59→00:00 归零）
    this.reanalyzeAndRender({ resetVerify: false });
    this.sim.setPresetTime(23, 59, 55);
    this.sim.propagateDigital(this.lastAnalysis, false, true);
    this.boardView.updateLiveVisuals(this.sim);
    this._updateAllUI();

    this.setActiveTab('guide');
    const compact = window.matchMedia('(max-height: 580px), (max-width: 760px) and (max-height: 690px)');
    this.setDrawerOpen(!compact.matches);
    compact.addEventListener('change', () => this.setDrawerOpen(!compact.matches));
    this._startLoop();
  }

  _cacheDom() {
    const q = (id) => document.getElementById(id);
    this.el = {
      btnModeGuide: q('btn-mode-guide'),
      btnModeFree: q('btn-mode-free'),
      readoutHH: q('readout-hh'),
      readoutMM: q('readout-mm'),
      readoutSS: q('readout-ss'),
      panelLedDot: q('panel-led-indicator'),
      badgeStatus: q('badge-status'),
      btnOpenAbout: q('btn-open-about'),
      aboutModal: q('about-modal'),
      aboutModalTitle: q('about-modal-title'),
      aboutModalBody: q('about-modal-body'),
      aboutDontShow: q('about-dont-show'),
      aboutDontShowLabel: q('about-dont-show-label'),
      btnConfirmAbout: q('btn-confirm-about'),
      btnCloseAbout: q('btn-close-about'),
      btnProbeTool: q('btn-probe-tool'),
      btnUndo: q('btn-undo'),
      btnLockWiring: q('btn-lock-wiring'),
      btnPower: q('btn-power'),
      btnDebugDrawer: q('btn-debug-drawer'),
      stageWrap: q('board-stage-wrap'),
      boardSvg: q('board-svg'),
      hoverInfo: q('hover-info'),
      wireToolHint: q('wire-tool-hint'),
      actionToast: q('action-toast'),
      logicProbeTip: q('logic-probe-tip'),
      hud: q('canvas-step-hud'),
      btnPause: q('btn-pause'),
      btnBrowse: q('btn-browse'),
      btnRedo: q('btn-redo'),
      btnFocus: q('btn-focus'),
      clockState: q('clock-state'),
      progressLabel: q('progress-label'),
      chipCount: q('chip-count'),
      wireCount: q('wire-count'),
      stepSelect: q('step-select'),
      hudBadge: q('hud-badge'),
      hudTitle: q('hud-title'),
      hudDesc: q('hud-desc'),
      hudStepMeta: q('hud-step-meta'),
      hudPrev: q('hud-prev'),
      hudApply: q('hud-apply'),
      hudNext: q('hud-next'),
      hudAll: q('hud-all'),
      hudResetStep: q('hud-reset-step'),
      drawer: q('debug-drawer'),
      drawerBody: document.querySelector('.drawer-body'),
      btnDrawerClose: q('btn-drawer-close'),
      tabButtons: [...document.querySelectorAll('.drawer-tab[data-tab]')],
      tabPanes: [...document.querySelectorAll('.drawer-pane[data-pane]')],
      btnScopeLogic: q('btn-scope-logic'),
      btnScopeAnalog: q('btn-scope-analog'),
      scopeSpeed: q('scope-speed'),
      btnPulseOnce: q('btn-pulse-once'),
      btnResetCounters: q('btn-reset-counters'),
      scopeCanvas: q('scope-canvas'),
      scopeMeta: q('scope-meta'),
      btnJumpCarry: q('btn-jump-carry'),
      btnJumpMidnight: q('btn-jump-midnight'),
      btnJumpZero: q('btn-jump-zero'),
      diagSummary: q('diag-summary'),
      diagChecks: q('diag-checks'),
      diagTheory: q('diag-theory'),
      guideModulePills: q('guide-module-pills'),
      guideStepsStrip: q('guide-steps-strip'),
      btnVerifyModule: q('btn-verify-module'),
      guideVerifyResult: q('guide-verify-result'),
      guideObserveCard: q('guide-observe-card'),
      guideStepDetail: q('guide-step-detail'),
      pinoutChipSelect: q('pinout-chip-select'),
      pinoutFocusBtn: q('pinout-focus-btn'),
      pinoutWidget: q('pinout-widget'),
    };
  }

  _initBoardView() {
    this.boardView = new BoardView(this.el.boardSvg, this.holes, {
      onHoverHole: (hole, extra = {}) => this._handleHoverHole(hole, extra),
      onHoverText: (text) => this._handleHoverText(text),
      onClickHole: (holeId) => this._handleClickHole(holeId),
      onToggleWire: (wireId) => this._handleToggleWire(wireId),
      onToggleComponent: (compId) => this._handleToggleComponent(compId),
      onInstallStepWire: (wireId) => this._handleInstallStepWire(wireId),
      onInstallStepComponent: (compId) => this._handleInstallStepComponent(compId),
      onFlipOrToggleCap: (compId) => this._handleFlipComponent(compId),
      onFlipOrToggleLed: (compId) => this._handleFlipComponent(compId),
      onSelectChip: (chipId) => this._handleSelectChip(chipId),
    });
  }

  _populateSelects() {
    if (this.el.pinoutChipSelect) {
      const ics = this.components.filter((c) => c.kind === 'ic');
      const groups = MODULES.map((m) => {
        const modIcs = ics.filter((c) => c.module === m.id);
        if (!modIcs.length) return '';
        const opts = modIcs
          .map(
            (c) =>
              `<option value="${escapeHtml(c.id)}">${escapeHtml(c.id)} · ${escapeHtml(c.chipType)} (${escapeHtml(c.labelTag || c.name)})</option>`
          )
          .join('');
        return `<optgroup label="${escapeHtml(m.title)}">${opts}</optgroup>`;
      }).join('');
      this.el.pinoutChipSelect.innerHTML =
        groups +
        '<optgroup label="显示器件"><option value="SEG7">共阴七段数码管 · 10引脚定义</option></optgroup>';
      this.el.pinoutChipSelect.value = this.selectedPinoutChipId;
    }

    if (this.el.guideModulePills) {
      this.el.guideModulePills.innerHTML = MODULES.map(
          (m) => `<button type="button" class="mod-pill" data-module="${m.id}" title="定位到第 ${m.range[0]} 步">
            <span class="mod-icon"><svg class="icon" aria-hidden="true"><use href="#i-check"/></svg><span>${m.id}</span></span>
            <span>${escapeHtml(m.title.split(' · ')[1])}</span>
            <small>${m.range.join(' – ')} 步</small>
            <svg class="icon" aria-hidden="true"><use href="#i-next"/></svg></button>`
      ).join('');
    }

    for (const step of STEPS) {
      this.el.stepSelect.add(new Option(`第 ${step.id} 步 · ${step.title}`, step.id));
    }
    if (this.el.guideStepsStrip) {
      this.el.guideStepsStrip.innerHTML = STEPS.map(
        (s) =>
          `<button type="button" class="step-pill" tabindex="-1" data-step="${s.id}" data-mod="${s.module}" aria-label="第 ${s.id} 步" title="第${s.id}步：${escapeHtml(s.title)}">${s.id}</button>`
      ).join('');
    }
  }

  _bindEvents() {
    this.el.btnModeGuide?.addEventListener('click', () => this.setMode('guide'));
    this.el.btnModeFree?.addEventListener('click', () => this.setMode('free'));

    this.el.btnBrowse.addEventListener('click', () => this.setTool('browse'));
    this.el.btnProbeTool.addEventListener('click', () => this.setTool(this.probeToolActive ? 'browse' : 'probe'));
    this.el.btnLockWiring.addEventListener('click', () => this.setTool(this.wiringLocked ? 'wire' : 'browse'));
    this.el.btnRedo.addEventListener('click', () => this.redo());
    this.el.btnPause.addEventListener('click', () => this.setPaused(!this.paused));
    this.el.btnFocus.addEventListener('click', () => this.setFocusMode(true));
    document.getElementById('exit-focus').addEventListener('click', () => this.setFocusMode(false));
    this.el.badgeStatus.addEventListener('click', () => this.setActiveTab('diag'));
    this.el.btnUndo?.addEventListener('click', () => this.undo());
    this.el.btnPower?.addEventListener('click', () => this.togglePower());

    for (const btn of document.querySelectorAll('.js-debug-toggle')) {
      btn.addEventListener('click', () => this.toggleDrawer());
    }
    this.el.btnDrawerClose?.addEventListener('click', () => this.setDrawerOpen(false));

    for (const tab of this.el.tabButtons) {
      tab.addEventListener('click', () => this.setActiveTab(tab.dataset.tab));
    }

    this.el.drawer.querySelector('.drawer-tabs').addEventListener('keydown', (ev) => {
      const tabs = this.el.tabButtons;
      const i = tabs.indexOf(ev.target);
      if (i < 0 || !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(ev.key)) return;
      ev.preventDefault();
      const index = ev.key === 'Home' ? 0 : ev.key === 'End' ? tabs.length - 1
        : (i + (ev.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
      this.setActiveTab(tabs[index].dataset.tab);
      tabs[index].focus();
    });

    this.el.stepSelect.addEventListener('change', () => this.goToStep(this.el.stepSelect.value));
    this.el.hudPrev?.addEventListener('click', () => this.goToStep(this.currentStep - 1));
    this.el.hudApply?.addEventListener('click', () => this.applyStep(this.currentStep));
    this.el.hudNext?.addEventListener('click', () => this.applyAndNextStep());
    this.el.hudAll?.addEventListener('click', () => this.installAll());
    this.el.hudResetStep?.addEventListener('click', () => this.resetToStepOne());

    this.el.guideModulePills?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.mod-pill[data-module]');
      if (!btn) return;
      const modId = Number(btn.dataset.module);
      const mod = MODULES.find((m) => m.id === modId);
      if (!mod) return;
      this.selectedModule = modId;
      this.verifyResult = null;
      this.goToStep(mod.range[0]);
    });

    this.el.guideStepsStrip?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('.step-pill[data-step]');
      if (!btn) return;
      this.goToStep(Number(btn.dataset.step));
    });

    this.el.btnVerifyModule?.addEventListener('click', () => this.runModuleVerify());

    this.el.guideObserveCard?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-observe-action]');
      if (!btn) return;
      this._handleObserveAction(btn.dataset.observeAction);
    });

    this.el.guideVerifyResult?.addEventListener('click', (ev) => {
      const btn = ev.target.closest('[data-fix-step]');
      if (!btn) return;
      const stepNum = Number(btn.dataset.fixStep);
      if (Number.isFinite(stepNum) && stepNum >= 1) {
        this.goToStep(stepNum);
      }
    });

    this.el.guideStepDetail?.addEventListener('click', (ev) => {
      const wireBtn = ev.target.closest('[data-install-wire]');
      if (wireBtn) {
        this._handleInstallStepWire(wireBtn.dataset.installWire);
        return;
      }
      const compBtn = ev.target.closest('[data-install-comp]');
      if (compBtn) {
        this._handleInstallStepComponent(compBtn.dataset.installComp);
      }
    });

    // Scope & Clock Match Controls
    this.el.btnScopeLogic?.addEventListener('click', () => this.setScopeMode('logic'));
    this.el.btnScopeAnalog?.addEventListener('click', () => this.setScopeMode('analog'));
    this.el.scopeSpeed?.addEventListener('change', () => {
      const v = Number(this.el.scopeSpeed.value);
      this.speedMultiplier = Number.isFinite(v) && v > 0 ? v : 1;
      this.showToast(`走时倍速切换为 ${this.speedMultiplier}x`);
    });
    this.el.btnPulseOnce?.addEventListener('click', () => {
      if (!this.lastAnalysis) return;
      const stepped = this.sim.pulseOnce(this.lastAnalysis);
      if (stepped) this.setPaused(true);
      this.boardView.updateLiveVisuals(this.sim);
      this._updateReadoutAndScope();
      if (!stepped) {
        this.showToast('当前电路无法驱动秒脉冲（检查电源或 555 接线）', 'warn');
      }
    });
    this.el.btnResetCounters?.addEventListener('click', () => {
      this._jumpToPresetTime(0, 0, 0, '计数器已同步清零至 00:00:00');
    });

    this.el.btnJumpCarry?.addEventListener('click', () => {
      this._jumpToPresetTime(9, 59, 56, '已置数至 09:59:56，4 个秒脉冲后观察 09→10 同期进位');
    });
    this.el.btnJumpMidnight?.addEventListener('click', () => {
      this._jumpToPresetTime(23, 59, 56, '已置数至 23:59:56，4 个秒脉冲后观察 23:59→00:00 跨日归零');
    });
    this.el.btnJumpZero?.addEventListener('click', () => {
      this._jumpToPresetTime(0, 0, 0, '已置数至 00:00:00');
    });

    // A paused scope still reacts to hover, resize and single steps.
    if (this.el.scopeCanvas) {
      new ResizeObserver(() => { this._scopeDirty = true; }).observe(this.el.scopeCanvas);
    }
    // Logic Scope Channel Hover & Click-to-Zoom
    this.el.scopeCanvas?.addEventListener('mousemove', (ev) => {
      if (this.scopeMode !== 'logic') {
        this.activeScopeChKey = null;
        return;
      }
      const ch = this._pickScopeChannel(ev);
      const key = ch ? ch.key : null;
      if (this.activeScopeChKey !== key) this._scopeDirty = true;
      this.activeScopeChKey = key;
    });
    this.el.scopeCanvas?.addEventListener('mouseleave', () => {
      if (this.activeScopeChKey !== null) this._scopeDirty = true;
      this.activeScopeChKey = null;
    });
    this.el.scopeCanvas?.addEventListener('click', (ev) => {
      if (this.scopeMode !== 'logic') return;
      const ch = this._pickScopeChannel(ev);
      if (!ch) return;
      if (window.matchMedia('(max-height: 540px)').matches) this.setDrawerOpen(false);
      this.boardView.setZoomMode(ch.zoom);
      this.boardView.setHoverTarget(ch.holeId, this.lastAnalysis);
      this.showToast(`已定位示波通道「${ch.label}」测点 ${ch.holeId}`);
    });

    // Pinout Tab
    this.el.pinoutChipSelect?.addEventListener('change', () => {
      this.selectedPinoutChipId = this.el.pinoutChipSelect.value;
      this._renderPinoutWidget();
    });
    this.el.pinoutFocusBtn?.addEventListener('click', () => {
      if (window.matchMedia('(max-height: 540px)').matches) this.setDrawerOpen(false);
      if (this.selectedPinoutChipId === 'SEG7') {
        this.boardView.setZoomMode('disp');
        this.showToast('已定位至数码管显示区域');
        return;
      }
      const comp = this.components.find((c) => c.id === this.selectedPinoutChipId);
      if (!comp) return;
      if (comp.step) {
        this.boardView.focusStep(comp.step, {
          components: this.components,
          wires: this.wires,
          steps: STEPS,
          animated: true,
        });
        this.showToast(`已定位 ${comp.id}（第 ${comp.step} 步）`);
      }
    });

    // Zoom Buttons sync with BoardView
    for (const btn of document.querySelectorAll('.zoom-btn[data-zoom]')) {
      btn.addEventListener('click', () => {
        this.boardView.setZoomMode(btn.dataset.zoom);
      });
    }

    // Logic Probe pointer tracking
    this.el.stageWrap?.addEventListener('pointermove', (ev) => {
      if (!this.probeToolActive) return;
      this._positionProbeTip(ev.clientX, ev.clientY);
    });
    this.el.stageWrap?.addEventListener('pointerleave', () => {
      if (this.el.logicProbeTip) this.el.logicProbeTip.hidden = true;
    });

    window.addEventListener('keydown', (ev) => {
      if (ev.defaultPrevented || ev.isComposing) return;
      const key = ev.key.toLowerCase();
      if (!this.el.aboutModal.hidden) {
        if (key === 'escape') this._closeAboutModal();
        return;
      }
      if (ev.target?.matches?.('input, select, textarea, [contenteditable]') || ev.altKey) return;
      if (ev.metaKey || ev.ctrlKey) {
        if (key !== 'z' && key !== 'y') return;
        ev.preventDefault();
        if (key === 'y' || ev.shiftKey) this.redo();
        else this.undo();
        return;
      }
      if (ev.repeat) return;
      if (key === 'escape') {
        const pop = document.getElementById('zoom-more-pop');
        if (!pop.hidden) document.getElementById('btn-more-zoom').click();
        else if (this.focusMode) this.setFocusMode(false);
        else if (this.wireStartHoleId) this.setTool('wire');
        else if (this.probeToolActive || !this.wiringLocked) this.setTool('browse');
        else if (this.drawerOpen) this.setDrawerOpen(false);
      } else if (key === 'f') this.setFocusMode(!this.focusMode);
      else if (key === ' ') {
        if (ev.target?.closest?.('button, a, summary')) return;
        ev.preventDefault();
        this.setPaused(!this.paused);
      } else if (!this.focusMode) {
        if (key === 'v') this.setTool('browse');
        if (key === 'p') this.el.btnProbeTool.click();
        if (key === 'w') this.el.btnLockWiring.click();
        if (key === 'd') this.toggleDrawer();
        if (key === 'r') document.getElementById('btn-rulers-toggle').click();
        if (key === '0') this.boardView.setZoomMode('wide');
      }
    });
  }

  _initAboutModal() {
    const githubUrl = String(SITE_CONFIG.githubUrl || '').trim();
    const safeGithubUrl = /^https?:\/\//i.test(githubUrl) ? githubUrl : '';
    const githubHint = String(
      SITE_CONFIG.githubHint || '完整源码、30 步接线和本地运行说明，欢迎 Star 或提 Issue'
    ).trim();
    const sponsorQrSrc = String(SITE_CONFIG.sponsorQrSrc || '').trim();
    const sponsorCaption = String(SITE_CONFIG.sponsorCaption || '微信赞赏码 · 随缘请杯咖啡').trim();
    const sponsorSub = String(SITE_CONFIG.sponsorSub || '纯自愿，所有功能完全免费').trim();
    const announcement = SITE_CONFIG.announcement || {};
    const hasExternalInfo = Boolean(safeGithubUrl || sponsorQrSrc);
    const github = document.getElementById('github');
    github.hidden = !safeGithubUrl;
    github.href = safeGithubUrl;
    const enabled = announcement.enabled !== false || hasExternalInfo;
    if (!enabled) {
      if (this.el.btnOpenAbout) this.el.btnOpenAbout.hidden = true;
      return;
    }

    if (this.el.btnOpenAbout) {
      this.el.btnOpenAbout.hidden = false;
      this.el.aboutDontShow.closest('label').hidden = announcement.autoOpen === false;
    }
    if (this.el.aboutModalTitle && SITE_CONFIG.sponsorTitle) {
      this.el.aboutModalTitle.textContent = SITE_CONFIG.sponsorTitle;
    }
    if (this.el.aboutDontShowLabel && announcement.dismissLabel) {
      this.el.aboutDontShowLabel.textContent = announcement.dismissLabel;
    }
    if (this.el.btnConfirmAbout && announcement.confirmLabel) {
      this.el.btnConfirmAbout.textContent = announcement.confirmLabel;
    }

    if (this.el.aboutModalBody) {
      const paragraphs = Array.isArray(announcement.paragraphs)
        ? announcement.paragraphs.map((item) => String(item || '').trim()).filter(Boolean)
        : [];
      let proseHtml = '';
      if (paragraphs.length) {
        proseHtml = `<div class="about-note-prose">${paragraphs
          .map((item) => `<p class="about-note-p">${escapeHtml(item)}</p>`)
          .join('')}</div>`;
      } else {
        const highlights = Array.isArray(announcement.highlights)
          ? announcement.highlights.map((item) => String(item || '').trim()).filter(Boolean)
          : [];
        const fallbackLead = String(SITE_CONFIG.sponsorDesc || '').trim();
        proseHtml = `<div class="about-note-prose">${
          fallbackLead ? `<p class="about-note-p">${escapeHtml(fallbackLead)}</p>` : ''
        }${
          highlights.length
            ? `<ul class="about-notice-list">${highlights
                .map((item) => `<li>${escapeHtml(item)}</li>`)
                .join('')}</ul>`
            : ''
        }</div>`;
      }

      const safeUrl = safeGithubUrl ? escapeHtml(safeGithubUrl) : '';
      const displayUrl = safeGithubUrl ? escapeHtml(safeGithubUrl.replace(/^https?:\/\//i, '')) : '';
      const githubHtml = safeUrl
        ? `
        <div class="about-github-row">
          <div class="about-github-main">
            <span class="about-github-icon" aria-hidden="true">
              <svg viewBox="0 0 16 16"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8"></path></svg>
            </span>
            <div class="about-github-text">
              <strong>GitHub 源码</strong>
              <p class="about-github-hint">${escapeHtml(githubHint)}</p>
              <span class="about-github-url">${displayUrl}</span>
            </div>
          </div>
          <a class="about-github-cta" href="${safeUrl}" target="_blank" rel="noopener noreferrer">打开仓库 ↗</a>
        </div>`
        : '';

      const qrHtml = sponsorQrSrc
        ? `
        <div class="about-qr-box">
          <img src="${escapeHtml(sponsorQrSrc)}" alt="微信赞赏码" />
          <span class="about-qr-caption">${escapeHtml(sponsorCaption)}</span>
          <small class="about-qr-sub">${escapeHtml(sponsorSub)}</small>
        </div>`
        : '';

      const linksSectionHtml = hasExternalInfo
        ? `<div class="about-links-section">${githubHtml}${qrHtml}</div>`
        : '';

      const pendingNote = String(announcement.pendingLinksNote || '').trim();
      const pendingHtml =
        !hasExternalInfo && pendingNote
          ? `<p class="about-pending-note">${escapeHtml(pendingNote)}</p>`
          : '';

      this.el.aboutModalBody.innerHTML = proseHtml + linksSectionHtml + pendingHtml;
    }

    const NOTICE_STORAGE_KEY = 'uib68_oss_notice_dismissed_version';
    const noticeVersion = String(announcement.version || 'v1');

    const isDismissed = () => {
      try {
        return window.localStorage?.getItem(NOTICE_STORAGE_KEY) === noticeVersion;
      } catch {
        return false;
      }
    };

    const persistDismissed = (checked) => {
      try {
        if (!window.localStorage) return;
        if (checked) window.localStorage.setItem(NOTICE_STORAGE_KEY, noticeVersion);
        else window.localStorage.removeItem(NOTICE_STORAGE_KEY);
      } catch {
        // 忽略无痕模式等存储受限情况
      }
    };

    const shell = document.querySelector('.app-shell');
    let previousFocus;
    const openModal = () => {
      previousFocus = document.activeElement;
      shell.inert = true;
      if (this.el.aboutDontShow) {
        this.el.aboutDontShow.checked = isDismissed();
      }
      this.el.aboutModal.hidden = false;
      this.el.btnCloseAbout.focus();
    };

    const closeModal = () => {
      if (this.el.aboutDontShow) {
        persistDismissed(Boolean(this.el.aboutDontShow.checked));
      }
      this.el.aboutModal.hidden = true;
      shell.inert = false;
      previousFocus?.focus();
    };

    this._closeAboutModal = closeModal;
    this.el.btnOpenAbout?.addEventListener('click', openModal);
    this.el.btnCloseAbout?.addEventListener('click', closeModal);
    this.el.btnConfirmAbout?.addEventListener('click', closeModal);
    this.el.aboutModal?.addEventListener('click', (ev) => {
      if (ev.target?.hasAttribute('data-about-close')) closeModal();
    });

    const forceNotice = new URLSearchParams(window.location.search).get('notice') === '1';
    const shouldAutoOpen = forceNotice || (announcement.autoOpen !== false && !isDismissed());
    if (shouldAutoOpen) {
      openModal();
    }
  }

  _jumpToPresetTime(hh, mm, ss, toastMsg) {
    this.sim.setPresetTime(hh, mm, ss);
    this.sim.propagateDigital(this.lastAnalysis, false, true);
    this.boardView.updateLiveVisuals(this.sim);
    this._updateReadoutAndScope();
    if (toastMsg) this.showToast(this.paused ? '已置数，点「单步」逐拍观察，或继续走时' : toastMsg);
  }

  _pickScopeChannel(ev) {
    const canvas = this.el.scopeCanvas;
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.height) return null;
    const y = ev.clientY - rect.top;
    const { padT, padB } = LOGIC_SCOPE_LAYOUT;
    const plotH = Math.max(40, rect.height - padT - padB);
    if (y < padT || y > padT + plotH) return null;
    const idx = Math.min(
      LOGIC_CHANNELS.length - 1,
      Math.max(0, Math.floor(((y - padT) / plotH) * LOGIC_CHANNELS.length))
    );
    return LOGIC_CHANNELS[idx] || null;
  }

  _snapshot(label) {
    return {
      label,
      wires: this.wires.map((w) => ({ ...w })),
      components: this.components.map((c) => ({ ...c })),
      currentStep: this.currentStep,
      maxStep: this.maxStep,
      selectedModule: this.selectedModule,
    };
  }

  _pushUndo(label) {
    this.undoStack.push(this._snapshot(label));
    if (this.undoStack.length > MAX_UNDO) this.undoStack.shift();
    this.redoStack.length = 0;
    this._updateUndoButton();
  }

  _restoreHistory(from, to, verb) {
    const snap = from.pop();
    if (!snap) return;
    to.push(this._snapshot(snap.label));
    const { label, ...state } = snap;
    Object.assign(this, state);
    this.wireStartHoleId = this.boardView.wireStartHoleId = null;
    this.reanalyzeAndRender();
    this._updateAllUI();
    this.showToast(`已${verb}：${label}`);
  }

  undo() {
    this._restoreHistory(this.undoStack, this.redoStack, '撤销');
  }

  redo() {
    this._restoreHistory(this.redoStack, this.undoStack, '重做');
  }

  setMode(mode) {
    if (mode !== 'guide' && mode !== 'free') return;
    this.mode = mode;
    this.setTool('browse');
    this.setActiveTab(mode === 'guide' ? 'guide' : 'scope');
    this._updateAllUI();
  }

  togglePower() {
    this.powerOn = !this.powerOn;
    this.reanalyzeAndRender();
    this._updateAllUI();
    this.showToast(this.powerOn ? '+5V 直流电源已接通' : '+5V 直流电源已断开');
  }

  setTool(tool) {
    // Only one tool may handle a board click. Always drop unfinished wires.
    this.wiringLocked = tool !== 'wire';
    this.probeToolActive = tool === 'probe';
    this.wireStartHoleId = this.boardView.wireStartHoleId = null;
    this.el.logicProbeTip.hidden = true;
    this.boardView.setHoverTarget(null, this.lastAnalysis);
    this._handleHoverText(null);
    this._renderBoard();
    this._updateToolbar();
    this._updateWireHint();
  }

  setPaused(paused) {
    this.paused = paused;
    this._lastFrameTime = null;
    this.el.btnPause.querySelector('use').setAttribute('href', paused ? '#i-play' : '#i-pause');
    this.el.btnPause.querySelector('span').textContent = paused ? '继续' : '暂停';
    this.el.btnPause.title = paused ? '继续走时（空格）' : '暂停走时（空格）';
    this.el.btnPause.classList.toggle('primary', paused);
    this._updateToolbar();
  }

  setFocusMode(on) {
    if (this.focusMode === on) return;
    this.focusMode = on;
    document.body.classList.toggle('focus-mode', on);
    if (on) {
      this.setTool('browse');
      document.getElementById('exit-focus').focus({ preventScroll: true });
    } else {
      this.el.btnFocus.focus({ preventScroll: true });
      this._updateDrawerContent();
    }
  }

  setDrawerOpen(open) {
    this.drawerOpen = Boolean(open);
    this.el.drawer?.classList.toggle('is-open', this.drawerOpen);
    document.body.classList.toggle('drawer-open', this.drawerOpen);
    this.el.btnDebugDrawer?.classList.toggle('active', this.drawerOpen);
    this.el.btnDebugDrawer.setAttribute('aria-expanded', String(this.drawerOpen));
    if (!open && this.el.drawer.contains(document.activeElement)) this.el.btnDebugDrawer.focus();
    if (this.drawerOpen) {
      this._updateDrawerContent();
    }
  }

  toggleDrawer() {
    this.setDrawerOpen(!this.drawerOpen);
  }

  setActiveTab(tab) {
    if (!tab) return;
    if (this.focusMode) this.setFocusMode(false);
    if (tab === 'guide' && this.mode !== 'guide') {
      this.mode = 'guide';
      this.setTool('browse');
    }
    this.el.drawerBody.scrollTop = 0;
    this.activeTab = tab;
    if (!this.drawerOpen) this.setDrawerOpen(true);
    for (const btn of this.el.tabButtons) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
      btn.setAttribute('aria-selected', String(btn.dataset.tab === tab));
      btn.tabIndex = btn.dataset.tab === tab ? 0 : -1;
    }
    for (const pane of this.el.tabPanes) {
      pane.classList.toggle('active', pane.dataset.pane === tab);
    }
    this._updateDrawerContent();
  }

  setScopeMode(mode) {
    if (mode !== 'logic' && mode !== 'analog') return;
    this.scopeMode = mode;
    this.el.btnScopeLogic?.classList.toggle('active', mode === 'logic');
    this.el.btnScopeAnalog?.classList.toggle('active', mode === 'analog');
    this._updateReadoutAndScope();
  }

  _syncPresetEnableStateToStep(limitStep) {
    for (const c of this.components) {
      c.enabled = c.step <= limitStep;
    }
    for (const w of this.wires) {
      if (w.isCustom) continue;
      w.enabled = w.step <= limitStep;
    }
  }

  goToStep(stepNum) {
    const target = Math.max(1, Math.min(MAX_STEP, Math.trunc(Number(stepNum)) || 1));
    this.el.drawerBody.scrollTop = 0;
    this.currentStep = target;
    const stepMeta = STEPS.find((s) => s.id === target);
    if (stepMeta) {
      this.selectedModule = stepMeta.module;
      this.verifyResult = null;
    }
    this.boardView.focusStep(target, {
      components: this.components,
      wires: this.wires,
      steps: STEPS,
      animated: true,
    });
    this._renderBoard();
    this._updateAllUI();
  }

  applyStep(stepNum) {
    const target = Math.max(1, Math.min(MAX_STEP, Math.trunc(Number(stepNum)) || 1));
    if (!this._missingThrough(target)) return;
    this._pushUndo(`装入第 ${target} 步`);
    this.currentStep = target;
    if (target > this.maxStep) this.maxStep = target;
    for (const c of this.components) {
      if (c.step <= target) c.enabled = true;
    }
    for (const w of this.wires) {
      if (!w.isCustom && w.step <= target) w.enabled = true;
    }
    const stepMeta = STEPS.find((s) => s.id === target);
    if (stepMeta) this.selectedModule = stepMeta.module;
    this.reanalyzeAndRender();
    this.boardView.focusStep(target, {
      components: this.components,
      wires: this.wires,
      steps: STEPS,
      animated: true,
    });
    this._updateAllUI();
    this.showToast(`已装入第 ${target} 步（含前置步骤）`);
  }

  _missingThrough(step) {
    return this.components.some(c => c.step <= step && !c.enabled)
      || this.wires.some(w => !w.isCustom && w.step <= step && !w.enabled);
  }

  applyAndNextStep() {
    if (this._missingThrough(this.currentStep)) this.applyStep(this.currentStep);
    this.maxStep = Math.max(this.maxStep, this.currentStep);
    if (this.currentStep < MAX_STEP) this.goToStep(this.currentStep + 1);
    else this.runModuleVerify(true);
  }

  installAll() {
    if (this._missingThrough(MAX_STEP)) this._pushUndo('一键装入全部 30 步');
    this.currentStep = MAX_STEP;
    this.maxStep = MAX_STEP;
    this.selectedModule = 7;
    this.wireStartHoleId = this.boardView.wireStartHoleId = null;
    this._syncPresetEnableStateToStep(MAX_STEP);
    this.reanalyzeAndRender();
    this.boardView.setZoomMode('wide');
    this._updateAllUI();
    this.showToast('标准电路已装入，保留手动接线');
  }

  resetToStepOne() {
    this.setTool('browse');
    this.el.drawerBody.scrollTop = 0;
    this._pushUndo('清空并回到第 1 步');
    const fresh = cloneInitialState();
    this.components = fresh.components;
    this.wires = fresh.wires;
    this.currentStep = 1;
    this.maxStep = 0;
    this.selectedModule = 1;
    this._syncPresetEnableStateToStep(0);
    this.reanalyzeAndRender();
    this.boardView.focusStep(1, {
      components: this.components,
      wires: this.wires,
      steps: STEPS,
      animated: true,
    });
    this._updateAllUI();
    this.showToast('回到第 1 步，可点「撤销」恢复原接线');
  }

  runModuleVerify(wholeBoard = false) {
    const state = {
      wires: this.wires,
      components: this.components,
      powerOn: this.powerOn,
      analysis: this.lastAnalysis,
    };
    const modules = wholeBoard ? MODULES : [MODULES[this.selectedModule - 1]];
    const results = modules.map(mod => verifyModule(mod.id, state));
    const failed = results.filter(result => !result.passed);
    const label = wholeBoard ? '全板 7 个模块' : `模块 ${this.selectedModule}`;
    this.verifyResult = wholeBoard ? {
      passed: failed.length === 0,
      statusKind: failed.length ? 'fail' : 'ok',
      headline: failed.length ? `${failed.length} 个模块未通过，请检查下列项目` : '全板 7 个模块均已通过验收',
      checks: results.map(result => {
        const problem = result.checks.find(check => check.state !== 'pass');
        return {
          label: result.moduleTitle,
          state: problem?.state || 'pass',
          detail: problem?.detail || `${result.checks.length} 项检查通过`,
          fixStep: result.firstFixStep,
        };
      }),
    } : results[0];
    this._renderVerifyResult();
    this.el.guideVerifyResult.scrollIntoView({ block: 'nearest' });
    if (failed.length) this.showToast('验收发现异常，点击定位查看接线', 'warn');
    else this.showToast(`${label}验收通过`);
  }

  _handleObserveAction(actionId) {
    if (actionId === 'mod1-scope') {
      this.setScopeMode('analog');
      this.setActiveTab('scope');
      this.boardView.setZoomMode('555');
    } else if (actionId === 'mod2-pinout') {
      this.selectedPinoutChipId = 'M_163_ST';
      if (this.el.pinoutChipSelect) this.el.pinoutChipSelect.value = 'M_163_ST';
      this.setActiveTab('pinout');
      this.boardView.setZoomMode('sec');
    } else if (actionId === 'mod3-pinout') {
      this.selectedPinoutChipId = 'B_163_MT';
      if (this.el.pinoutChipSelect) this.el.pinoutChipSelect.value = 'B_163_MT';
      this.setActiveTab('pinout');
      this.boardView.setZoomMode('min');
    } else if (actionId === 'mod5-diag') {
      this.setActiveTab('diag');
      this.boardView.setZoomMode('bridge');
    } else if (actionId === 'mod6-pinout') {
      this.selectedPinoutChipId = 'L_B_7400_A';
      if (this.el.pinoutChipSelect) this.el.pinoutChipSelect.value = 'L_B_7400_A';
      this.setActiveTab('pinout');
      this.boardView.setZoomMode('hour-cnt');
    }
  }

  _handleHoverHole(hole, extra = {}) {
    this.hoverHole = hole;
    if (!hole) {
      this._handleHoverText(null);
      return;
    }
    const levelInfo = this._describeHoleSignal(hole.id);
    const shortWarn = extra.wouldShort ? ' · 会造成 VCC/GND 短路' : '';
    const text = `[${hole.id}] ${levelInfo.summary}${shortWarn}`;
    if (this.el.hoverInfo) {
      this.el.hoverInfo.textContent = text;
      this.el.hoverInfo.classList.remove('is-idle');
    }
    if (this.probeToolActive) {
      this._updateProbeTip(hole.id, levelInfo);
    }
  }

  _handleHoverText(text) {
    this.hoverInfoText = text || '';
    if (!text) {
      this.hoverHole = null;
      if (this.el.hoverInfo) {
        if (this.probeToolActive) {
          this.el.hoverInfo.textContent = '逻辑笔已开启，悬停插孔或芯片引脚测电平';
          this.el.hoverInfo.classList.remove('is-idle');
        } else {
          this.el.hoverInfo.textContent = '';
          this.el.hoverInfo.classList.add('is-idle');
        }
      }
      if (this.el.logicProbeTip && this.probeToolActive) {
        this.el.logicProbeTip.hidden = true;
      }
      return;
    }
    if (this.el.hoverInfo) {
      this.el.hoverInfo.textContent = text;
      this.el.hoverInfo.classList.remove('is-idle');
    }
  }

  _handleClickHole(holeId) {
    if (this.probeToolActive) {
      const sig = this._describeHoleSignal(holeId);
      this.showToast(`探针 ${holeId}：${sig.badge} · ${sig.summary}`);
      return;
    }
    if (this.wiringLocked) {
      this.showToast('使用「接线」连接两孔，或用「逻辑笔」测量电平');
      return;
    }
    if (!this.wireStartHoleId) {
      this.wireStartHoleId = holeId;
      this.boardView.wireStartHoleId = holeId;
      this._renderBoard();
      this._updateWireHint();
      return;
    }
    if (this.wireStartHoleId === holeId) {
      this.wireStartHoleId = null;
      this.boardView.wireStartHoleId = null;
      this._renderBoard();
      this._updateWireHint();
      return;
    }

    const fromId = this.wireStartHoleId;
    const toId = holeId;
    this.wireStartHoleId = null;
    this.boardView.wireStartHoleId = null;

    // 查重
    const dup = this.wires.find(
      (w) =>
        w.enabled &&
        ((w.from === fromId && w.to === toId) || (w.from === toId && w.to === fromId))
    );
    if (dup) {
      this._renderBoard();
      this._updateWireHint();
      this.showToast(`${fromId} 与 ${toId} 之间已有有效连线`);
      return;
    }

    const newWire = {
      id: `W_USER_${this.customWireSeq++}`,
      from: fromId,
      to: toId,
      color: '#0e7490',
      signal: '手动连线',
      step: this.currentStep,
      desc: `用户手工连线 ${fromId} → ${toId}`,
      enabled: true,
      isCustom: true,
    };

    // 短路拦截检测
    const candidateWires = [...this.wires, newWire];
    const testAnalysis = analyzeCircuit(this.holes, candidateWires, this.components, this.powerOn);
    if (!this.lastAnalysis?.vccGndShort && testAnalysis.vccGndShort) {
      this._renderBoard();
      this._updateWireHint();
      this.showToast('这条线会把 +5V 和 GND 直接短接，已拦截', 'warn');
      return;
    }

    this._pushUndo(`手动插线 ${fromId} → ${toId}`);
    this.wires = candidateWires;
    this.reanalyzeAndRender({ analysis: testAnalysis });
    this._updateAllUI();
    this.showToast(`已连线 ${fromId} ↔ ${toId}`);
  }

  _handleToggleWire(wireId) {
    if (this.probeToolActive) {
      const wire = this.wires.find(w => w.id === wireId);
      if (wire) this._handleClickHole(wire.from);
      return;
    }
    if (this.wiringLocked) {
      this.showToast('使用「接线」工具可以拔除导线');
      return;
    }
    const wire = this.wires.find((w) => w.id === wireId);
    if (!wire) return;

    this._pushUndo(wire.isCustom ? `拆除自定义线 ${wire.from}↔${wire.to}` : `断开 ${wire.id}`);
    if (wire.isCustom) {
      this.wires = this.wires.filter((w) => w.id !== wireId);
      this.showToast(`已移除手动连线 ${wire.from} ↔ ${wire.to}`);
    } else {
      wire.enabled = !wire.enabled;
      this.showToast(wire.enabled ? `已接回 ${wire.id}` : `已断开 ${wire.id}（可按 Ctrl+Z 撤销）`);
    }
    this.reanalyzeAndRender();
    this._updateAllUI();
  }

  _handleToggleComponent(compId) {
    if (this.wiringLocked) {
      this.showToast('切换到「接线」工具后可拆装元件');
      return;
    }
    const comp = this.components.find((c) => c.id === compId);
    if (!comp) return;
    this._pushUndo(`切换元件 ${comp.id}`);
    comp.enabled = !comp.enabled;
    this.reanalyzeAndRender();
    this._updateAllUI();
    this.showToast(comp.enabled ? `已插上 ${comp.id}` : `已拔出 ${comp.id}`);
  }

  _handleFlipComponent(compId) {
    if (this.wiringLocked) {
      this.showToast('切换到「接线」后可翻转电容或 LED 极性', 'warn');
      return;
    }
    const comp = this.components.find((c) => c.id === compId);
    if (!comp) return;
    this._pushUndo(`翻转 ${comp.id} 极性`);
    comp.reversed = !comp.reversed;
    this.reanalyzeAndRender();
    this._updateAllUI();
    this.showToast(
      comp.reversed
        ? `⚠️ ${comp.name || comp.id} 已反接（可再次点击或 Ctrl+Z 恢复）`
        : `${comp.name || comp.id} 已恢复正确极性`
    );
  }

  _handleInstallStepWire(wireId) {
    const wire = this.wires.find((w) => w.id === wireId);
    if (!wire || wire.enabled) return;
    this._pushUndo(`安装步骤导线 ${wire.id}`);
    wire.enabled = true;
    if (wire.step > this.maxStep) this.maxStep = wire.step;
    this.reanalyzeAndRender();
    this._updateAllUI();
    this.showToast(`已插上 ${wire.signal || wire.id}`);
  }

  _handleInstallStepComponent(compId) {
    const comp = this.components.find((c) => c.id === compId);
    if (!comp || comp.enabled) return;
    this._pushUndo(`安装器件 ${comp.id}`);
    comp.enabled = true;
    if (comp.step > this.maxStep) this.maxStep = comp.step;
    this.reanalyzeAndRender();
    this._updateAllUI();
    this.showToast(`已插装 ${comp.name} (${comp.id})`);
  }

  _handleSelectChip(chipId) {
    this.selectedPinoutChipId = chipId;
    if (this.el.pinoutChipSelect) {
      this.el.pinoutChipSelect.value = chipId;
    }
    this.setActiveTab('pinout');
  }

  _describeHoleSignal(holeId, includeSummary = true) {
    const a = this.lastAnalysis;
    if (!a) return { badge: 'Z', cls: 'z', summary: '未分析' };
    const net = a.holeNet.get(holeId);
    if (!net) return { badge: 'Z', cls: 'z', summary: '空插孔' };

    if (!this.powerOn) {
      return { badge: 'OFF', cls: 'z', summary: `网络 ${net}（总电源关闭）` };
    }
    if (a.vccGndShort && (net === a.vccPostNet || net === a.gndPostNet)) {
      return { badge: 'SHORT', cls: 'err', summary: '+5V 与 GND 短路！' };
    }
    if (net === a.vccPostNet) {
      return { badge: '+5V (H)', cls: 'hi', summary: '电源正极 +5V 总线' };
    }
    if (net === a.gndPostNet) {
      return { badge: '0V (L)', cls: 'lo', summary: '电源地 GND (0V) 总线' };
    }

    const lvl = this.sim.netLevels?.get(net);
    let badge = 'Z 悬空';
    let cls = 'z';
    if (lvl === 1) {
      badge = 'HIGH (1)';
      cls = 'hi';
    } else if (lvl === 0) {
      badge = 'LOW (0)';
      cls = 'lo';
    }

    if (!includeSummary) return { badge, cls };

    // 附加连在此孔的器件引脚或导线的说明
    const refs = [];
    for (const c of this.components) {
      if (!c.enabled) continue;
      if (c.pinMap) {
        for (const [pinNo, info] of Object.entries(c.pinMap)) {
          if (info.hole === holeId) refs.push(`${c.id} Pin${pinNo}(${info.name})`);
        }
      } else if (c.from === holeId || c.to === holeId) {
        refs.push(`${c.id}(${c.label || c.name})`);
      } else if (c.anode === holeId) {
        refs.push(`${c.id}(+)`);
      } else if (c.cathode === holeId) {
        refs.push(`${c.id}(-)`);
      }
    }
    const hint = refs.length ? refs.join(' / ') : `铜片网 ${net}`;
    return { badge, cls, summary: hint };
  }

  _updateProbeTip(holeId, info) {
    const tip = this.el.logicProbeTip;
    if (!tip) return;
    this._probeRevision = this.sim.digitalRevision;
    tip.hidden = false;
    tip.className = `logic-probe-tip is-${info.cls}`;
    updateMarkup(tip, `<span class="probe-hole">${escapeHtml(holeId)}</span><strong class="probe-level">${escapeHtml(info.badge)}</strong><span class="probe-desc">${escapeHtml(info.summary)}</span>`);
  }

  _positionProbeTip(clientX, clientY) {
    const tip = this.el.logicProbeTip;
    if (!tip || !this.probeToolActive || tip.hidden) return;
    const pad = 16;
    const x = Math.min(window.innerWidth - tip.offsetWidth - 8, clientX + pad);
    const y = Math.min(window.innerHeight - tip.offsetHeight - 8, clientY + pad);
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(54, y)}px`;
  }

  reanalyzeAndRender({ resetVerify = true, analysis } = {}) {
    if (resetVerify) this.verifyResult = null;
    this.lastAnalysis = analysis ?? analyzeCircuit(this.holes, this.wires, this.components, this.powerOn);
    this.sim.propagateDigital(this.lastAnalysis, false, true);
    this._renderBoard();
  }

  _renderBoard() {
    this.boardView.render({
      wires: this.wires,
      components: this.components,
      analysis: this.lastAnalysis,
      currentStep: this.currentStep,
      maxStep: this.maxStep,
      mode: this.mode,
      powerOn: this.powerOn,
      wireToolActive: !this.wiringLocked,
      probeToolActive: this.probeToolActive,
      wiringLocked: this.wiringLocked,
      highlightCurrentStep: this.mode === 'guide',
    });
    this.boardView.updateLiveVisuals(this.sim);
  }

  _startLoop() {
    const tick = (ts) => {
      if (this._lastFrameTime === null) this._lastFrameTime = ts;
      const rawDt = Math.min(0.05, Math.max(0.001, (ts - this._lastFrameTime) / 1000));
      this._lastFrameTime = ts;

      if (this.lastAnalysis) {
        let remDt = this.paused ? 0 : Math.min(20, rawDt * this.speedMultiplier);
        while (remDt > 0.0001) {
          const chunk = Math.min(3.5, remDt);
          this.sim.step(chunk, this.lastAnalysis);
          remDt -= chunk;
        }
        // Digital readouts only change on edges or an explicit edit. An open
        // scope still needs to scroll continuously between edges.
        const revision = this.sim.digitalRevision;
        const changed = revision !== this._lastDrawnRevision;
        if (changed) {
          this._lastDrawnRevision = revision;
          this.boardView.updateLiveVisuals(this.sim);
        }
        this._uiTick += 1;
        if (changed || (this.drawerOpen && !this.focusMode && this.activeTab === 'scope' &&
            (!this.paused || this._scopeDirty))) {
          this._updateReadoutAndScope();
        }
        if (this.probeToolActive && this.hoverHole && !this.el.logicProbeTip.hidden &&
            this._uiTick % 3 === 0 && this._probeRevision !== revision) {
          this._updateProbeTip(this.hoverHole.id, this._describeHoleSignal(this.hoverHole.id));
        }
        if (this.drawerOpen && !this.focusMode && this.activeTab === 'pinout' &&
            this._uiTick % 8 === 0 && this._pinRevision !== revision) {
          this._pinRevision = revision;
          this._renderPinoutWidget();
        }
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  _updateAllUI() {
    this._updateToolbar();
    this._updateWireHint();
    this._updateHud();
    this._updateReadoutAndScope();
    if (this.activeTab !== 'scope') this._updateDrawerContent();
    this._updateUndoButton();
  }

  _updateUndoButton() {
    if (!this.el.btnUndo) return;
    this.el.btnUndo.disabled = this.undoStack.length === 0;
    this.el.btnRedo.disabled = this.redoStack.length === 0;
    const top = this.undoStack[this.undoStack.length - 1];
    this.el.btnUndo.title = top ? `撤销：${top.label} (Ctrl+Z)` : '暂无可撤销操作';
  }

  _updateToolbar() {
    const { btnModeGuide, btnModeFree, btnBrowse, btnLockWiring, btnProbeTool, btnPower } = this.el;
    for (const [btn, active] of [
      [btnModeGuide, this.mode === 'guide'], [btnModeFree, this.mode === 'free'],
      [btnBrowse, this.wiringLocked && !this.probeToolActive], [btnLockWiring, !this.wiringLocked],
      [btnProbeTool, this.probeToolActive],
    ]) {
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', String(active));
    }
    btnPower.classList.toggle('is-on', this.powerOn);
    btnPower.setAttribute('aria-pressed', String(this.powerOn));
    btnPower.querySelector('span').textContent = this.powerOn ? '已通电' : '已断电';
    this.el.clockState.textContent = !this.powerOn ? '电源关闭' : this.paused ? '已暂停' : '实时读数';
    this.el.chipCount.textContent = this.components.filter(c => c.kind === 'ic' && c.enabled).length + ' 颗芯片';
    this.el.wireCount.textContent = this.wires.filter(w => w.enabled).length + ' 条导线';
    this.el.hoverInfo.dataset.hint = this.probeToolActive ? '点击导线、插孔或芯片引脚测量电平'
      : !this.wiringLocked ? '点两孔连线 · 点导线拔除 · Esc 取消'
      : '滚轮缩放 · 拖动平移 · 点击芯片查看引脚';

    if (this.el.badgeStatus && this.lastAnalysis) {
      const a = this.lastAnalysis;
      this.el.badgeStatus.textContent = a.badgeText;
      this.el.badgeStatus.className = `status-badge status-${a.statusKind}`;
      this.el.badgeStatus.title = a.summary || '';
    }
  }

  _updateWireHint() {
    if (!this.el.wireToolHint) return;
    if (!this.wiringLocked && !this.probeToolActive && this.wireStartHoleId) {
      this.el.wireToolHint.hidden = false;
      this.el.wireToolHint.textContent = `连线起点：${this.wireStartHoleId} → 请点击目标插孔完成连线（Esc 取消）`;
    } else {
      this.el.wireToolHint.hidden = true;
    }
  }

  _updateHud() {
    if (!this.el.hud) return;
    const step = STEPS[this.currentStep - 1];
    const missing = this._missingThrough(this.currentStep);
    const last = this.currentStep === MAX_STEP;
    const { hudBadge, hudTitle, hudDesc, hudStepMeta, hudPrev, hudApply, hudNext } = this.el;
    this.el.stepSelect.value = String(step.id);
    hudBadge.textContent = `第 ${this.currentStep} 步`;
    hudTitle.textContent = step.title;
    hudDesc.textContent = step.desc;
    hudStepMeta.textContent = missing ? '待装入' : '已装入';
    hudStepMeta.classList.toggle('pending', missing);
    hudPrev.disabled = this.currentStep === 1;
    hudApply.hidden = !missing;
    hudNext.textContent = last ? (missing ? '装入并验收' : '全板验收') : (missing ? '装入并继续' : '下一步');
    this.el.hudAll.disabled = last && !missing;
  }

  _updateReadoutAndScope() {
    const a = this.lastAnalysis;
    if (!a) return;

    const dispFmt = (id) => {
      const seg = this.sim.dispSegs?.[id];
      return seg && seg.lit ? seg.glyph || '?' : '-';
    };

    const powered = this.powerOn && !a.vccGndShort;
    const hours = powered ? `${dispFmt('L_DISP_HT')}${dispFmt('L_DISP_HU')}` : '--';
    const minutes = powered ? `${dispFmt('DISP_MT')}${dispFmt('DISP_MU')}` : '--';
    const seconds = powered && a.pST.ok && a.pSU.ok
      ? `${this.sim.regs.M_163_ST}${this.sim.regs.M_163_SU}`
      : '--';
    updateText(this.el.readoutHH, hours);
    updateText(this.el.readoutMM, minutes);
    updateText(this.el.readoutSS, seconds);
    this.drawReadout(hours + minutes + seconds);

    if (this.el.panelLedDot) {
      const secLit = powered && this.sim.ledBrightness > 0.5;
      this.el.panelLedDot.classList.toggle('lit', secLit);
    }

    if (this.el.scopeCanvas && this.drawerOpen && !this.focusMode && this.activeTab === 'scope') {
      renderScope(this.el.scopeCanvas, this.sim, a, this.scopeMode, {
        activeChannelKey: this.activeScopeChKey,
      });
      this._scopeDirty = false;
      this._updateScopeMeta();
    }
  }

  _updateScopeMeta() {
    if (!this.el.scopeMeta || !this.lastAnalysis) return;
    const a = this.lastAnalysis;
    if (this.scopeMode === 'analog') {
      const f = a.theory ? `${a.theory.freq.toFixed(3)} Hz` : '--';
      const duty = a.theory ? `${a.theory.duty.toFixed(1)}%` : '--';
      updateMarkup(this.el.scopeMeta,
        `<span>电容 Vc：<strong>${this.sim.vc.toFixed(2)} V</strong></span>` +
        `<span>理论频率：<strong>${f}</strong></span>` +
        `<span>占空比：<strong>${duty}</strong></span>`);
    } else {
      const clkLvl = this.sim.vOut > 2.5 ? '1' : '0';
      const hh = `${this.sim.regs.L_B_163_HT}${this.sim.regs.L_B_163_HU}`;
      const mm = `${this.sim.regs.B_163_MT}${this.sim.regs.B_163_MU}`;
      const ss = `${this.sim.regs.M_163_ST}${this.sim.regs.M_163_SU}`;
      updateMarkup(this.el.scopeMeta,
        `<span>点波形行可定位板面测点</span>` +
        `<span>OUT: <strong>${clkLvl}</strong> · 读数: <strong>${hh}:${mm}:${ss}</strong></span>`);
    }
  }

  _updateDrawerContent() {
    if (!this.drawerOpen) return;
    if (this.activeTab === 'scope') {
      this._updateReadoutAndScope();
    } else if (this.activeTab === 'diag') {
      this._renderDiagTab();
    } else if (this.activeTab === 'guide') {
      this._renderGuideTab();
    } else if (this.activeTab === 'pinout') {
      this._renderPinoutWidget();
    }
  }

  _renderDiagTab() {
    const a = this.lastAnalysis;
    if (!a) return;

    if (this.el.diagSummary) {
      this.el.diagSummary.className = `diag-summary status-${a.statusKind}`;
      updateMarkup(this.el.diagSummary,
        `<div class="diag-sum-badge">${escapeHtml(a.badgeText)}</div>` +
        `<div class="diag-sum-text">${escapeHtml(a.summary)}</div>`);
    }

    if (this.el.diagChecks) {
      updateMarkup(this.el.diagChecks, a.checks
        .map(
          (ch) => `
          <div class="diag-card state-${escapeHtml(ch.state)}">
            <div class="diag-card-head">
              <span class="diag-state-dot"></span>
              <strong>${escapeHtml(ch.label)}</strong>
            </div>
            <div class="diag-card-detail">${escapeHtml(ch.detail)}</div>
          </div>`
        )
        .join(''));
    }

    if (this.el.diagTheory) {
      const f = a.theory ? `${a.theory.freq.toFixed(3)} Hz` : '--';
      const th = a.theory && Number.isFinite(a.theory.tH) ? `${(a.theory.tH * 1000).toFixed(0)} ms` : '--';
      const tl = a.theory && Number.isFinite(a.theory.tL) ? `${(a.theory.tL * 1000).toFixed(0)} ms` : '--';
      const activeW = this.wires.filter((w) => w.enabled).length;
      const activeC = this.components.filter((c) => c.enabled).length;
      updateMarkup(this.el.diagTheory, `
        <div class="theory-grid">
          <div><span>在位元件</span><strong>${activeC} / ${this.components.length}</strong></div>
          <div><span>有效导线</span><strong>${activeW}</strong></div>
          <div><span>555 理论频率</span><strong>${f}</strong></div>
          <div><span>高/低脉宽</span><strong>${th} / ${tl}</strong></div>
        </div>
      `);
    }
  }

  _renderGuideTab() {
    const missing = new Set([...this.components, ...this.wires]
      .filter(item => !item.isCustom && !item.enabled).map(item => item.step));
    const installed = STEPS.map(s => !missing.has(s.id) &&
      (s.id <= this.maxStep || (s.id <= this.currentStep && !this._missingThrough(s.id))));
    const count = installed.filter(Boolean).length;
    updateMarkup(this.el.progressLabel, `<strong>${count}</strong> / ${MAX_STEP} 步`);
    for (const btn of this.el.guideModulePills.children) {
      const mod = MODULES[Number(btn.dataset.module) - 1];
      const active = mod.id === this.selectedModule;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-current', String(active));
      btn.classList.toggle('done', installed.slice(mod.range[0] - 1, mod.range[1]).every(Boolean));
    }
    for (const btn of this.el.guideStepsStrip.children) {
      const id = Number(btn.dataset.step);
      const active = id === this.currentStep;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-current', active ? 'step' : 'false');
      btn.classList.toggle('installed', installed[id - 1]);
    }
    const activeMod = MODULES[this.selectedModule - 1];

    this._renderVerifyResult();
    this._renderObserveGuide(activeMod);
    this._renderStepDetail();
  }

  _renderVerifyResult() {
    if (!this.el.guideVerifyResult) return;
    if (!this.verifyResult) {
      updateMarkup(this.el.guideVerifyResult, '');
      return;
    }
    const r = this.verifyResult;
    const rows = r.checks
      .map(
        (c) => `
        <div class="verify-row state-${escapeHtml(c.state)}">
          <div class="verify-row-main">
            <strong>${escapeHtml(c.label)}</strong>
            <p>${escapeHtml(c.detail)}</p>
          </div>
          ${
            c.fixStep && c.state !== 'pass'
              ? `<button type="button" class="btn-mini" data-fix-step="${c.fixStep}">定位第 ${c.fixStep} 步</button>`
              : ''
          }
        </div>`
      )
      .join('');
    updateMarkup(this.el.guideVerifyResult, `
      <div class="verify-headline status-${escapeHtml(r.statusKind)}">${escapeHtml(r.headline)}</div>
      <div class="verify-rows">${rows}</div>
    `);
  }

  _renderObserveGuide(mod) {
    if (!this.el.guideObserveCard) return;
    const guide = MODULE_OBSERVE_GUIDES[mod.id];
    if (!guide) {
      updateMarkup(this.el.guideObserveCard, '');
      return;
    }
    const checksHtml = (guide.checks || [])
      .map((c) => `<li><strong>${escapeHtml(c.title)}：</strong>${escapeHtml(c.detail)}</li>`)
      .join('');
    const faultsHtml = (guide.faultHints || [])
      .map((f) => `<li>${escapeHtml(f)}</li>`)
      .join('');
    const actionsHtml = (guide.actions || [])
      .map(
        (act) =>
          `<button type="button" class="btn-mini btn-accent" data-observe-action="${escapeHtml(act.id)}">${escapeHtml(act.label)}</button>`
      )
      .join('');

    updateMarkup(this.el.guideObserveCard, `
      <div class="observe-head">
        <span>板块现象与排错指南</span>
        <strong>${escapeHtml(guide.subtitle)}</strong>
      </div>
      <ul class="guide-list">${checksHtml}</ul>
      <details class="fault-hints-box">
        <summary>常见故障排查建议</summary>
        <ul class="guide-list">${faultsHtml}</ul>
      </details>
      ${actionsHtml ? `<div class="observe-actions">${actionsHtml}</div>` : ''}
    `);
  }

  _renderStepDetail() {
    if (!this.el.guideStepDetail) return;
    const stepObj = STEPS.find((s) => s.id === this.currentStep) || STEPS[0];
    const stepComps = this.components.filter((c) => c.step === stepObj.id);
    const stepWires = this.wires.filter((w) => !w.isCustom && w.step === stepObj.id);

    const compListHtml = stepComps.length
      ? stepComps
          .map(
            (c) => `
            <div class="bom-item ${c.enabled ? 'is-ok' : 'is-todo'}">
              <span>${escapeHtml(c.id)} · ${escapeHtml(c.name || c.label || '')}</span>
              ${
                c.enabled
                  ? '<em class="bom-tag done">已就位</em>'
                  : `<button type="button" class="btn-mini" data-install-comp="${escapeHtml(c.id)}">安装</button>`
              }
            </div>`
          )
          .join('')
      : '<div class="bom-empty">本步无新增元件</div>';

    const wireListHtml = stepWires.length
      ? stepWires
          .map(
            (w) => `
            <div class="bom-item ${w.enabled ? 'is-ok' : 'is-todo'}">
              <span title="${escapeHtml(w.desc || '')}"><code>${escapeHtml(w.from)}→${escapeHtml(w.to)}</code> ${escapeHtml(w.signal || '')}</span>
              ${
                w.enabled
                  ? '<em class="bom-tag done">已连</em>'
                  : `<button type="button" class="btn-mini" data-install-wire="${escapeHtml(w.id)}">连线</button>`
              }
            </div>`
          )
          .join('')
      : '<div class="bom-empty">本步为现象调试与整板验收步骤</div>';

    updateMarkup(this.el.guideStepDetail, `
      ${stepObj.tip ? `<div class="step-tip">提示：${escapeHtml(stepObj.tip)}</div>` : ''}
      <div class="bom-block">
        <div class="bom-title">本步器件 (${stepComps.length})</div>
        ${compListHtml}
      </div>
      <div class="bom-block">
        <div class="bom-title">本步标准跳线 (${stepWires.length})</div>
        <div class="bom-scroll">${wireListHtml}</div>
      </div>
    `);
  }

  _renderPinoutWidget() {
    if (!this.el.pinoutWidget) return;

    if (this.selectedPinoutChipId === 'SEG7') {
      updateMarkup(this.el.pinoutWidget, `
        <div class="pinout-card">
          <h4>共阴极七段数码管 · 10 引脚定义</h4>
          <p class="pinout-role">采用共阴极接法（第 3 / 8 脚 COM 共同接地 GND），段码高电平点亮。</p>
          <div class="seg7-pin-grid">
            <div><strong>上排左→右（F 行）</strong>：10: g · 9: f · 8: COM(GND) · 7: a · 6: b</div>
            <div><strong>下排左→右（E 行）</strong>：1: e · 2: d · 3: COM(GND) · 4: c · 5: dp(小数点)</div>
          </div>
          <p class="pinout-hint">板面对应：十位 MIN/HR 经 560Ω 排阻由各路 CD4511 驱动；点击画布任意 74LS/CD4511/LM555 可查芯片实时电平。</p>
        </div>`);
      return;
    }

    const ic = this.components.find((c) => c.id === this.selectedPinoutChipId);
    if (!ic || !ic.pinMap) return;

    const meta = CHIP_META[ic.chipType] || {
      title: `${ic.chipType} (${ic.pins}-DIP)`,
      role: ic.subtitle || '',
      notes: [],
    };
    const half = ic.pins / 2;
    const svgW = half * 46 + 44;
    const svgH = 166;
    const bodyX = 18;
    const bodyY = 50;
    const bodyW = svgW - 36;
    const bodyH = 66;

    const pinSig = (holeId) => {
      const s = this._describeHoleSignal(holeId, false);
      if (s.cls === 'hi') return { tag: 'H', col: '#16a34a' };
      if (s.cls === 'lo') return { tag: 'L', col: '#2563eb' };
      if (s.cls === 'err') return { tag: '!', col: '#dc2626' };
      return { tag: 'Z', col: '#64748b' };
    };

    const pinElems = [];
    const tableRows = [];

    for (let i = 1; i <= ic.pins; i += 1) {
      const info = ic.pinMap[String(i)];
      if (!info) continue;
      const isBottom = i <= half;
      const colIdx = isBottom ? i - 1 : ic.pins - i;
      const px = bodyX + 26 + colIdx * 46;
      const sig = ic.enabled ? pinSig(info.hole) : { tag: 'OFF', col: '#94a3b8' };

      const py = isBottom ? bodyY + bodyH + 10 : bodyY - 10;
      const labelY = isBottom ? bodyY + bodyH + 28 : bodyY - 22;
      const nameY = isBottom ? bodyY + bodyH - 10 : bodyY + 18;

      pinElems.push(`
        <g class="pinout-pin">
          <rect x="${px - 10}" y="${isBottom ? bodyY + bodyH : bodyY - 12}" width="20" height="12" rx="2" fill="${sig.col}" opacity="0.22" stroke="${sig.col}" stroke-width="1.2" />
          <text x="${px}" y="${py + (isBottom ? 4 : -2)}" text-anchor="middle" font-size="10" font-weight="700" fill="${sig.col}">${escapeHtml(sig.tag)}</text>
          <text x="${px}" y="${nameY}" text-anchor="middle" font-size="9.5" font-weight="600" fill="#f8fafc">${escapeHtml(info.name)}</text>
          <text x="${px}" y="${labelY}" text-anchor="middle" font-size="10" fill="#64748b">${i}</text>
        </g>`);

      tableRows.push(`
        <tr>
          <td><strong>#${i}</strong></td>
          <td><code>${escapeHtml(info.name)}</code></td>
          <td><code>${escapeHtml(info.hole)}</code></td>
          <td><span class="pin-lvl-pill" style="--lvl:${sig.col}">${escapeHtml(sig.tag)}</span></td>
          <td>${escapeHtml(info.desc || '')}</td>
        </tr>`);
    }

    const svgHtml = `
      <svg class="pinout-svg" viewBox="0 0 ${svgW} ${svgH}" role="img" aria-label="${escapeHtml(ic.id)} 引脚图">
        <rect x="${bodyX}" y="${bodyY}" width="${bodyW}" height="${bodyH}" rx="7" fill="#1e293b" stroke="#334155" stroke-width="1.5" />
        <path d="M ${bodyX} ${bodyY + 23} A 10 10 0 0 1 ${bodyX} ${bodyY + 43}" fill="none" stroke="#94a3b8" stroke-width="2" />
        <text x="${bodyX + bodyW / 2}" y="${bodyY + bodyH / 2 + 4}" text-anchor="middle" font-size="12" font-weight="700" fill="#e2e8f0">${escapeHtml(ic.id)} (${escapeHtml(ic.chipType)})</text>
        ${pinElems.join('')}
      </svg>`;

    const notesHtml = meta.notes
      .map((n) => `<li>${escapeHtml(n)}</li>`)
      .join('');

    updateMarkup(this.el.pinoutWidget, `
      <div class="pinout-card">
        <div class="pinout-title-row">
          <h4>${escapeHtml(meta.title)}</h4>
          <span class="pinout-status ${ic.enabled ? 'is-on' : 'is-off'}">${ic.enabled ? `第 ${ic.step} 步 · 在位` : `第 ${ic.step} 步 · 未安装`}</span>
        </div>
        <p class="pinout-role">${escapeHtml(ic.subtitle || meta.role)}</p>
        <div class="pinout-svg-wrap">${svgHtml}</div>
        <ul class="pinout-notes">${notesHtml}</ul>
        <div class="pinout-table-wrap">
          <table class="pinout-table">
            <thead><tr><th>脚</th><th>符号</th><th>孔位</th><th>电平</th><th>说明</th></tr></thead>
            <tbody>${tableRows.join('')}</tbody>
          </table>
        </div>
      </div>`);
  }

  showToast(message, kind = 'info') {
    const el = this.el.actionToast;
    if (!el) return;
    el.textContent = message;
    el.className = `action-toast is-visible is-${kind}`;
    if (this._toastTimer) clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => {
      el.classList.remove('is-visible');
    }, 2800);
  }
}
