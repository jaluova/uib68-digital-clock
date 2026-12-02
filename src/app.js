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
      '理论公式：f ≈ 1.44 / ((Ra + 2·Rb) · C)，1Hz 配置 Ra=2.2kΩ, Rb=2.4kΩ, C=220μF',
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
    this.activeTab = 'scope';
    this.drawerOpen = false;
    this.hudCollapsed = window.matchMedia('(max-width: 760px) and (max-height: 700px)').matches;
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
    this._initBoardView();
    this._populateSelects();
    this._bindEvents();
    this._initAboutModal();

    // 默认上电即展示完整 24H 时钟（23:59:55 起步，4秒后直观看跨日 23:59→00:00 归零）
    this.reanalyzeAndRender({ resetVerify: false });
    this.sim.setPresetTime(23, 59, 55);
    this.sim.propagateDigital(this.lastAnalysis, false, true);
    this.boardView.updateLiveVisuals(this.sim);
    this._updateAllUI();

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
      hudCollapse: q('hud-collapse'),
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
      btnStepPrev: q('btn-step-prev'),
      btnStepApply: q('btn-step-apply'),
      btnStepNext: q('btn-step-next'),
      btnInstallAll: q('btn-install-all'),
      btnResetAll: q('btn-reset-all'),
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
        (m) =>
          `<button type="button" class="mod-pill" data-module="${m.id}" title="${escapeHtml(m.subtitle || m.title)}">${escapeHtml(m.title)}</button>`
      ).join('');
    }

    if (this.el.guideStepsStrip) {
      this.el.guideStepsStrip.innerHTML = STEPS.map(
        (s) =>
          `<button type="button" class="step-pill" data-step="${s.id}" data-mod="${s.module}" title="第${s.id}步：${escapeHtml(s.title)}">${s.id}</button>`
      ).join('');
    }
  }

  _bindEvents() {
    this.el.btnModeGuide?.addEventListener('click', () => this.setMode('guide'));
    this.el.btnModeFree?.addEventListener('click', () => this.setMode('free'));

    this.el.btnProbeTool?.addEventListener('click', () => this.toggleProbeTool());
    this.el.btnUndo?.addEventListener('click', () => this.undo());
    this.el.btnPower?.addEventListener('click', () => this.togglePower());

    for (const btn of document.querySelectorAll('.js-lock-wiring')) {
      btn.addEventListener('click', () => this.toggleWiringLock());
    }
    for (const btn of document.querySelectorAll('.js-debug-toggle')) {
      btn.addEventListener('click', () => this.toggleDrawer());
    }
    this.el.btnDrawerClose?.addEventListener('click', () => this.setDrawerOpen(false));

    for (const tab of this.el.tabButtons) {
      tab.addEventListener('click', () => this.setActiveTab(tab.dataset.tab));
    }

    // Canvas HUD & Guide Step Controls
    const updateHudCollapse = () => {
      this.el.hud?.classList.toggle('is-collapsed', this.hudCollapsed);
      this.el.hudCollapse?.setAttribute('aria-expanded', String(!this.hudCollapsed));
      if (this.el.hudCollapse) {
        this.el.hudCollapse.textContent = this.hudCollapsed ? '展开步骤' : '收起步骤';
      }
    };
    updateHudCollapse();
    this.el.hudCollapse?.addEventListener('click', () => {
      this.hudCollapsed = !this.hudCollapsed;
      updateHudCollapse();
    });
    this.el.hudPrev?.addEventListener('click', () => this.goToStep(this.currentStep - 1));
    this.el.hudApply?.addEventListener('click', () => this.applyStep(this.currentStep));
    this.el.hudNext?.addEventListener('click', () => this.applyAndNextStep());
    this.el.hudAll?.addEventListener('click', () => this.installAll());
    this.el.hudResetStep?.addEventListener('click', () => this.resetToStepOne());

    this.el.btnStepPrev?.addEventListener('click', () => this.goToStep(this.currentStep - 1));
    this.el.btnStepApply?.addEventListener('click', () => this.applyStep(this.currentStep));
    this.el.btnStepNext?.addEventListener('click', () => this.applyAndNextStep());
    this.el.btnInstallAll?.addEventListener('click', () => this.installAll());
    this.el.btnResetAll?.addEventListener('click', () => this.resetToStepOne());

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
      this._jumpToPresetTime(9, 59, 56, '已置数至 09:59:56，4 秒后观察 09→10 同期进位');
    });
    this.el.btnJumpMidnight?.addEventListener('click', () => {
      this._jumpToPresetTime(23, 59, 56, '已置数至 23:59:56，4 秒后观察 23:59→00:00 跨日归零');
    });
    this.el.btnJumpZero?.addEventListener('click', () => {
      this._jumpToPresetTime(0, 0, 0, '已置数至 00:00:00');
    });

    // Logic Scope Channel Hover & Click-to-Zoom
    this.el.scopeCanvas?.addEventListener('mousemove', (ev) => {
      if (this.scopeMode !== 'logic') {
        this.activeScopeChKey = null;
        return;
      }
      const ch = this._pickScopeChannel(ev);
      this.activeScopeChKey = ch ? ch.key : null;
    });
    this.el.scopeCanvas?.addEventListener('mouseleave', () => {
      this.activeScopeChKey = null;
    });
    this.el.scopeCanvas?.addEventListener('click', (ev) => {
      if (this.scopeMode !== 'logic') return;
      const ch = this._pickScopeChannel(ev);
      if (!ch) return;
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
        const mode = btn.dataset.zoom;
        this.boardView.setZoomMode(mode);
        for (const b of document.querySelectorAll('.zoom-btn[data-zoom]')) {
          b.classList.toggle('active', b === btn);
        }
        window.dispatchEvent(new CustomEvent('uib68:ruler-sync'));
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

    // Keyboard shortcuts: Esc closes modal / cancels wire start / probe; Ctrl/Cmd+Z triggers undo
    window.addEventListener('keydown', (ev) => {
      if (ev.key === 'Escape' && this.el.aboutModal && !this.el.aboutModal.hidden) {
        this._closeAboutModal?.();
        return;
      }
      const tag = ev.target?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;
      if ((ev.metaKey || ev.ctrlKey) && ev.key.toLowerCase() === 'z') {
        ev.preventDefault();
        this.undo();
      } else if (ev.key === 'Escape') {
        if (this.wireStartHoleId) {
          this.wireStartHoleId = null;
          this.boardView.wireStartHoleId = null;
          this._renderBoard();
          this._updateWireHint();
        } else if (this.probeToolActive) {
          this.toggleProbeTool(false);
        }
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
    const enabled = announcement.enabled !== false || hasExternalInfo;
    if (!enabled) {
      if (this.el.btnOpenAbout) this.el.btnOpenAbout.hidden = true;
      return;
    }

    if (this.el.btnOpenAbout) {
      this.el.btnOpenAbout.hidden = false;
      this.el.btnOpenAbout.textContent = sponsorQrSrc ? '公告·赞赏' : '公告';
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

    const openModal = () => {
      if (this.el.aboutDontShow) {
        this.el.aboutDontShow.checked = isDismissed();
      }
      if (this.el.aboutModal) this.el.aboutModal.hidden = false;
    };

    const closeModal = () => {
      if (this.el.aboutDontShow) {
        persistDismissed(Boolean(this.el.aboutDontShow.checked));
      }
      if (this.el.aboutModal) this.el.aboutModal.hidden = true;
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
    if (toastMsg) this.showToast(toastMsg);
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

  _pushUndo(label) {
    this.undoStack.push({
      label,
      wires: this.wires.map((w) => ({ ...w })),
      components: this.components.map((c) => ({ ...c })),
      currentStep: this.currentStep,
      maxStep: this.maxStep,
      selectedModule: this.selectedModule,
    });
    if (this.undoStack.length > MAX_UNDO) {
      this.undoStack.shift();
    }
    this._updateUndoButton();
  }

  undo() {
    const snap = this.undoStack.pop();
    if (!snap) {
      this.showToast('没有可撤销的操作');
      return;
    }
    this.wires = snap.wires;
    this.components = snap.components;
    this.currentStep = snap.currentStep;
    this.maxStep = snap.maxStep;
    this.selectedModule = snap.selectedModule;
    this.wireStartHoleId = null;
    this.boardView.wireStartHoleId = null;
    this.reanalyzeAndRender();
    this._updateAllUI();
    this.showToast(`已撤销：${snap.label}`);
  }

  setMode(mode) {
    if (mode !== 'guide' && mode !== 'free') return;
    this.mode = mode;
    if (mode === 'free') {
      this.showToast('已切到自由模式，解锁改线后可自由插拔元件和导线');
    } else {
      this.showToast(`已切回分步搭建（第 ${this.currentStep}/${MAX_STEP} 步）`);
    }
    this._renderBoard();
    this._updateAllUI();
  }

  togglePower() {
    this.powerOn = !this.powerOn;
    this.reanalyzeAndRender({ resetVerify: false });
    this._updateAllUI();
    this.showToast(this.powerOn ? '+5V 直流电源已接通' : '+5V 直流电源已断开');
  }

  toggleWiringLock() {
    this.wiringLocked = !this.wiringLocked;
    this.wireStartHoleId = null;
    this.boardView.wireStartHoleId = null;
    this._renderBoard();
    this._updateToolbar();
    this._updateWireHint();
    this.showToast(
      this.wiringLocked
        ? '已锁定画布，防误触改线'
        : '已解锁改线：点两孔连线，点导线可拆除，点电容/LED 可翻极性'
    );
  }

  toggleProbeTool(forceState) {
    this.probeToolActive = forceState !== undefined ? Boolean(forceState) : !this.probeToolActive;
    if (this.probeToolActive) {
      this.wireStartHoleId = null;
      this.boardView.wireStartHoleId = null;
      this._renderBoard();
      this._updateWireHint();
      if (this.el.hoverInfo && !this.hoverHole) {
        this.el.hoverInfo.textContent = '逻辑笔已开启，悬停插孔或芯片引脚测电平';
        this.el.hoverInfo.classList.remove('is-idle');
      }
      this.showToast('逻辑笔已开启，悬停孔位或引脚看实时电平');
    } else {
      if (this.el.logicProbeTip) {
        this.el.logicProbeTip.hidden = true;
      }
      if (this.el.hoverInfo && !this.hoverHole && !this.hoverInfoText) {
        this.el.hoverInfo.textContent = '';
        this.el.hoverInfo.classList.add('is-idle');
      }
    }
    this._updateToolbar();
  }

  setDrawerOpen(open) {
    this.drawerOpen = Boolean(open);
    this.el.drawer?.classList.toggle('is-open', this.drawerOpen);
    document.body.classList.toggle('drawer-open', this.drawerOpen);
    this.el.btnDebugDrawer?.classList.toggle('active', this.drawerOpen);
    window.dispatchEvent(new CustomEvent('uib68:drawer-toggle', { detail: { open: this.drawerOpen } }));
    if (this.drawerOpen) {
      this._updateDrawerContent();
    }
  }

  toggleDrawer() {
    this.setDrawerOpen(!this.drawerOpen);
  }

  setActiveTab(tab) {
    if (!tab) return;
    this.activeTab = tab;
    if (!this.drawerOpen) this.setDrawerOpen(true);
    for (const btn of this.el.tabButtons) {
      btn.classList.toggle('active', btn.dataset.tab === tab);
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
    const target = Math.max(1, Math.min(MAX_STEP, Number(stepNum) || 1));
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
    const target = Math.max(1, Math.min(MAX_STEP, Number(stepNum) || 1));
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

  applyAndNextStep() {
    this.applyStep(this.currentStep);
    if (this.currentStep < MAX_STEP) {
      this.goToStep(this.currentStep + 1);
    } else {
      this.showToast('全部 30 步已安装完毕！');
    }
  }

  installAll() {
    this._pushUndo('一键装入全部 30 步');
    this.currentStep = MAX_STEP;
    this.maxStep = MAX_STEP;
    this.selectedModule = 7;
    this._syncPresetEnableStateToStep(MAX_STEP);
    this.reanalyzeAndRender();
    this.boardView.setZoomMode('wide');
    this._updateAllUI();
    this.showToast('已一键装入全板 14 芯片 + 289 条标准导线');
  }

  resetToStepOne() {
    this._pushUndo('清空并回到第 1 步');
    const fresh = cloneInitialState();
    this.components = fresh.components;
    this.wires = fresh.wires;
    this.currentStep = 1;
    this.maxStep = 0;
    this.selectedModule = 1;
    this._syncPresetEnableStateToStep(0);
    this.wireStartHoleId = null;
    this.boardView.wireStartHoleId = null;
    this.reanalyzeAndRender();
    this.boardView.focusStep(1, {
      components: this.components,
      wires: this.wires,
      steps: STEPS,
      animated: true,
    });
    this._updateAllUI();
    this.showToast('面包板已清空至第 1 步待装状态');
  }

  runModuleVerify() {
    const res = verifyModule(this.selectedModule, {
      wires: this.wires,
      components: this.components,
      powerOn: this.powerOn,
      analysis: this.lastAnalysis,
    });
    this.verifyResult = res;
    this._renderVerifyResult();
    if (res.passed) {
      this.showToast(`模块 ${this.selectedModule} 验收通过`);
    } else {
      this.showToast(`模块 ${this.selectedModule} 存在异常，请查看核验项`, 'warn');
    }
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
      this.showToast('画布已锁定，先点顶栏「改线已锁」解锁后再连线', 'warn');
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
    this.reanalyzeAndRender();
    this._updateAllUI();
    this.showToast(`已连线 ${fromId} ↔ ${toId}`);
  }

  _handleToggleWire(wireId) {
    if (this.wiringLocked) {
      this.showToast('画布已锁定，先点顶栏「改线已锁」解锁后再改线', 'warn');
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
      this.showToast('画布已锁定，解锁改线后才能拆装元件', 'warn');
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
      this.showToast('解锁改线后点击电解电容或 LED 可翻转正负极性', 'warn');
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
    tip.hidden = false;
    tip.className = `logic-probe-tip is-${info.cls}`;
    tip.innerHTML = `<span class="probe-hole">${escapeHtml(holeId)}</span><strong class="probe-level">${escapeHtml(info.badge)}</strong><span class="probe-desc">${escapeHtml(info.summary)}</span>`;
  }

  _positionProbeTip(clientX, clientY) {
    const tip = this.el.logicProbeTip;
    if (!tip || !this.probeToolActive || tip.hidden) return;
    const pad = 16;
    const x = Math.min(window.innerWidth - 220, clientX + pad);
    const y = Math.min(window.innerHeight - 80, clientY + pad);
    tip.style.left = `${Math.max(8, x)}px`;
    tip.style.top = `${Math.max(54, y)}px`;
  }

  reanalyzeAndRender({ resetVerify = true } = {}) {
    if (resetVerify) this.verifyResult = null;
    this.lastAnalysis = analyzeCircuit(this.holes, this.wires, this.components, this.powerOn);
    this.sim.propagateDigital(this.lastAnalysis, false, true);
    this._renderBoard();
    this.boardView.updateLiveVisuals(this.sim);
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
      wireToolActive: !this.wiringLocked && !this.probeToolActive,
      wiringLocked: this.wiringLocked,
      highlightCurrentStep: this.mode === 'guide',
    });
  }

  _startLoop() {
    const tick = (ts) => {
      if (this._lastFrameTime === null) this._lastFrameTime = ts;
      const rawDt = Math.min(0.05, Math.max(0.001, (ts - this._lastFrameTime) / 1000));
      this._lastFrameTime = ts;

      if (this.lastAnalysis) {
        let remDt = Math.min(20, rawDt * this.speedMultiplier);
        while (remDt > 0.0001) {
          const chunk = Math.min(3.5, remDt);
          this.sim.step(chunk, this.lastAnalysis);
          remDt -= chunk;
        }
        this.boardView.updateLiveVisuals(this.sim);

        this._uiTick += 1;
        this._updateReadoutAndScope();
        if (this.drawerOpen && this.activeTab === 'pinout' && this._uiTick % 8 === 0) {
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
    this._updateDrawerContent();
    this._updateUndoButton();
  }

  _updateUndoButton() {
    if (!this.el.btnUndo) return;
    this.el.btnUndo.disabled = this.undoStack.length === 0;
    const top = this.undoStack[this.undoStack.length - 1];
    this.el.btnUndo.title = top ? `撤销：${top.label} (Ctrl+Z)` : '暂无可撤销操作';
  }

  _updateToolbar() {
    this.el.btnModeGuide?.classList.toggle('active', this.mode === 'guide');
    this.el.btnModeFree?.classList.toggle('active', this.mode === 'free');
    this.el.btnProbeTool?.classList.toggle('active', this.probeToolActive);

    for (const btn of document.querySelectorAll('.js-lock-wiring')) {
      btn.classList.toggle('active', !this.wiringLocked);
      btn.textContent = this.wiringLocked ? '改线已锁' : '改线已开';
      btn.title = this.wiringLocked
        ? '点击解锁后可手动插线/拆线/翻转极性'
        : '点击锁定画布防止误修改连线';
    }

    if (this.el.btnPower) {
      this.el.btnPower.classList.toggle('is-on', this.powerOn);
      this.el.btnPower.classList.toggle('is-off', !this.powerOn);
      this.el.btnPower.textContent = this.powerOn ? '电源 ON' : '电源 OFF';
    }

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
    const showHud = this.mode === 'guide';
    this.el.hud.hidden = !showHud;
    if (!showHud) return;

    const stepObj = STEPS.find((s) => s.id === this.currentStep) || STEPS[0];
    const stepWires = this.wires.filter((w) => !w.isCustom && w.step === stepObj.id);
    const stepComps = this.components.filter((c) => c.step === stepObj.id);
    const missingW = stepWires.filter((w) => !w.enabled).length;
    const missingC = stepComps.filter((c) => !c.enabled).length;

    if (this.el.hudBadge) {
      this.el.hudBadge.textContent = `第 ${stepObj.id} / ${MAX_STEP} 步`;
    }
    if (this.el.hudTitle) {
      this.el.hudTitle.textContent = stepObj.title;
    }
    if (this.el.hudDesc) {
      this.el.hudDesc.textContent = stepObj.desc;
    }
    if (this.el.hudStepMeta) {
      if (stepWires.length === 0 && stepComps.length === 0) {
        this.el.hudStepMeta.innerHTML = `<span class="meta-pill is-done">调试/验收步骤</span>`;
      } else if (missingW === 0 && missingC === 0) {
        this.el.hudStepMeta.innerHTML = `<span class="meta-pill is-done">本步 ${stepComps.length} 器件 · ${stepWires.length} 导线已到位</span>`;
      } else {
        this.el.hudStepMeta.innerHTML = `<span class="meta-pill is-todo">待装：${missingC} 器件 · ${missingW} 导线</span>`;
      }
    }
    if (this.el.hudPrev) this.el.hudPrev.disabled = this.currentStep <= 1;
    if (this.el.hudNext) this.el.hudNext.textContent = this.currentStep < MAX_STEP ? '下一步' : '完成';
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
    const seconds = powered && a.pST && a.pSU
      ? `${this.sim.regs.M_163_ST}${this.sim.regs.M_163_SU}`
      : '--';
    updateText(this.el.readoutHH, hours);
    updateText(this.el.readoutMM, minutes);
    updateText(this.el.readoutSS, seconds);

    if (this.el.panelLedDot) {
      const secLit = powered && this.sim.ledBrightness > 0.5;
      this.el.panelLedDot.classList.toggle('lit', secLit);
    }

    if (this.el.scopeCanvas && this.drawerOpen && this.activeTab === 'scope') {
      renderScope(this.el.scopeCanvas, this.sim, a, this.scopeMode, {
        activeChannelKey: this.activeScopeChKey,
      });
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
      this.el.diagSummary.innerHTML =
        `<div class="diag-sum-badge">${escapeHtml(a.badgeText)}</div>` +
        `<div class="diag-sum-text">${escapeHtml(a.summary)}</div>`;
    }

    if (this.el.diagChecks) {
      this.el.diagChecks.innerHTML = a.checks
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
        .join('');
    }

    if (this.el.diagTheory) {
      const f = a.theory ? `${a.theory.freq.toFixed(3)} Hz` : '--';
      const th = a.theory && Number.isFinite(a.theory.tH) ? `${(a.theory.tH * 1000).toFixed(0)} ms` : '--';
      const tl = a.theory && Number.isFinite(a.theory.tL) ? `${(a.theory.tL * 1000).toFixed(0)} ms` : '--';
      const activeW = this.wires.filter((w) => w.enabled).length;
      const activeC = this.components.filter((c) => c.enabled).length;
      this.el.diagTheory.innerHTML = `
        <div class="theory-grid">
          <div><span>在位元件</span><strong>${activeC} / ${this.components.length}</strong></div>
          <div><span>有效导线</span><strong>${activeW}</strong></div>
          <div><span>555 理论频率</span><strong>${f}</strong></div>
          <div><span>高/低脉宽</span><strong>${th} / ${tl}</strong></div>
        </div>
      `;
    }
  }

  _renderGuideTab() {
    if (this.el.guideModulePills) {
      for (const btn of this.el.guideModulePills.querySelectorAll('.mod-pill')) {
        btn.classList.toggle('active', Number(btn.dataset.module) === this.selectedModule);
      }
    }

    const activeMod = MODULES.find((m) => m.id === this.selectedModule) || MODULES[0];
    if (this.el.guideStepsStrip) {
      for (const btn of this.el.guideStepsStrip.querySelectorAll('.step-pill')) {
        const sId = Number(btn.dataset.step);
        const sMod = Number(btn.dataset.mod);
        btn.classList.toggle('active', sId === this.currentStep);
        btn.classList.toggle('in-module', sMod === this.selectedModule);
        btn.classList.toggle('installed', sId <= this.maxStep);
      }
    }

    this._renderVerifyResult();
    this._renderObserveGuide(activeMod);
    this._renderStepDetail();
  }

  _renderVerifyResult() {
    if (!this.el.guideVerifyResult) return;
    if (!this.verifyResult) {
      this.el.guideVerifyResult.innerHTML =
        `<div class="verify-placeholder">点击上方「检验当前板块」检查第 ${this.selectedModule} 板块接线完整度与实时功能信号。</div>`;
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
            c.fixStep
              ? `<button type="button" class="btn-mini" data-fix-step="${c.fixStep}">定位第 ${c.fixStep} 步</button>`
              : ''
          }
        </div>`
      )
      .join('');
    this.el.guideVerifyResult.innerHTML = `
      <div class="verify-headline status-${escapeHtml(r.statusKind)}">${escapeHtml(r.headline)}</div>
      <div class="verify-rows">${rows}</div>
    `;
  }

  _renderObserveGuide(mod) {
    if (!this.el.guideObserveCard) return;
    const guide = MODULE_OBSERVE_GUIDES[mod.id];
    if (!guide) {
      this.el.guideObserveCard.innerHTML = '';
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

    this.el.guideObserveCard.innerHTML = `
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
    `;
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

    this.el.guideStepDetail.innerHTML = `
      <div class="step-detail-head">
        <span class="step-badge">第 ${stepObj.id} / ${MAX_STEP} 步</span>
        <h4>${escapeHtml(stepObj.title)}</h4>
      </div>
      <p class="step-desc">${escapeHtml(stepObj.desc)}</p>
      ${stepObj.tip ? `<div class="step-tip">提示：${escapeHtml(stepObj.tip)}</div>` : ''}
      <div class="bom-block">
        <div class="bom-title">本步器件 (${stepComps.length})</div>
        ${compListHtml}
      </div>
      <div class="bom-block">
        <div class="bom-title">本步标准跳线 (${stepWires.length})</div>
        <div class="bom-scroll">${wireListHtml}</div>
      </div>
    `;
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

if (typeof document !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    window.__app = new App();
  });
}
