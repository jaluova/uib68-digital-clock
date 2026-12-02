/**
 * 分板块观察验收指南 + 网表检测器
 * 以硬件实验教学为核心：指导通过观察 LED、数码管、逻辑波形与芯片引脚现象判断电路是否正常；
 * 同时保留底层 verifyModule 辅助逐级查漏能力。
 */

import { MODULES } from './steps.js';
import { SimEngine } from './circuit.js';

export const MODULE_OBSERVE_GUIDES = {
  1: {
    subtitle: '看右底秒闪 LED 与 555 RC 充放电锯齿波',
    checks: [
      {
        title: '看右底红色 LED（及顶栏 1Hz 指示灯）',
        detail: '通电后应按约 1 秒周期规律明暗闪烁（亮约 0.6s、灭约 0.4s）。',
      },
      {
        title: '看「示波·时钟 → 555波形」',
        detail: '黄色电容电压 Vc 应在 1.67V ~ 3.33V 间反复充放电，蓝色 OUT 同步输出方波。',
      },
    ],
    faultHints: [
      'LED 完全不闪：检查右底 C 形绕线 B-D57↔B-D59↔B-F59↔B-H56，并确认 LM555 Pin 4 (/RESET) 接的是 +5V 而非 GND。',
      'LED 常亮卡死：检查 220μF 电解电容正负极是否插反（解锁后点击电容可翻转极性）。',
    ],
    actions: [
      { id: 'mod1-scope', label: '打开示波器看 555 波形' },
    ],
  },
  2: {
    subtitle: '用逻辑分析仪数脉冲，验证满 60 拍才出 1 次进位',
    checks: [
      {
        title: '5× 倍速观察「5通道逻辑」的秒进位 3Y',
        detail: '当前还没接秒数码管，可开启 5× 加速观察顶部时间戳：每走满 00→59 共 60 拍，第 2 通道「秒进 3Y(1/60)」应在 59 时拉低，并在 59→00 瞬间跳高发出 1 个进位上升沿。',
      },
      {
        title: '对照「芯片引脚」看秒个位/十位二进制',
        detail: '选中秒十位 M_163_ST 观察 Q0~Q2 变化，计数只会到 5 (0101) 就归零，不会出现 6 (0110)。',
      },
    ],
    faultHints: [
      '计数器始终卡在 0 不走：查第 6 步右顶两片秒 74LS163 的 CTP (Pin 7)、CTT (Pin 10) 与 /LD (Pin 9) 是否全部拉高 +5V。',
      '秒十位跑到 6~9（变模 10）：查第 8 步 74LS00 门3 输入是否为秒十位的 Q0 与 Q2。',
    ],
    actions: [
      { id: 'mod2-pinout', label: '查看秒十位芯片实时引脚' },
    ],
  },
  3: {
    subtitle: '验证分 Mod-60 进位沿（31/32 列 1/3600Hz），防误接成模 10',
    checks: [
      {
        title: '在 59 分跨 00 分瞬间看逻辑仪第 3 行 1Y',
        detail: '调高倍速（如 60×）观察「分进 1Y(/60m)」在 59 分保持低电平、跨零瞬间干净跳回高电平。',
      },
      {
        title: '检查右下角分芯片供电柱位',
        detail: '确认两片分 163 的电源/CTP 接入 R3B/R4B (+5V) 与 R4T (GND)，小时脉冲改走顶部 R1B 总线。',
      },
    ],
    faultHints: [
      '分完全不走：检查第 13 步 B-G33 → B-G38 是否将秒进位送入分个位 CP。',
      '跑出 60~99（模 10）：检查第 12 步 74LS00 门1 是否误接了 Q3 而非 Q2。',
    ],
    actions: [
      { id: 'mod3-pinout', label: '查看分十位芯片实时引脚' },
    ],
  },
  4: {
    subtitle: '直接看中缝右侧两只分数码管字形、限流保护与 59→00 翻页',
    checks: [
      {
        title: '观察右侧两只七段数码管笔画与刷新',
        detail: '数字应随时间均匀刷新，笔画完整无缺段；每只数码管公共端均需串接 560Ω 限流电阻（实物防烧）。',
      },
      {
        title: '实测 59 → 00 模 60 翻页',
        detail: '开 60× 倍速盯住分十/分个数码管，确认从 59 干净翻成 00（绝不能变成 60）。',
      },
    ],
    faultHints: [
      '数字锁死不变或全灭/全亮 8：检查第 14 步 CD4511 的 LE (Pin 5) 是否接地，以及 /LT (Pin 3)、/BI (Pin 4) 是否接 +5V。',
      '少某几段或亮错笔画：按缺段字母检查第 17 步 Ya~Yg 直连笔段线。',
    ],
  },
  5: {
    subtitle: '用「导通高亮」当万用表，核对中缝 6 条电源桥与 R1B 顶部时钟总线',
    checks: [
      {
        title: '追踪左半板三条窄轨供电（L-R2 / L-R3 / L-R4）',
        detail: '保持「导通」开启，把鼠标悬停右板 V1(+5V) 或 ⏚GND，确认左右板 R2/R3/R4 的两半段与右缘串联线全部同时亮起。',
      },
      {
        title: '追踪顶部 R1B 跨板小时时钟线',
        detail: '悬停右中 M-G44 (1Y) 或 R1B-5-5 时，高亮必须沿 31 列上行穿过 R1B 蓝线，一路亮到左顶 L-R1B 第 1~10 组！',
      },
    ],
    faultHints: [
      '高亮亮到一半断开：重点排查左右板第 31↔34 列之间的第 5↔6 组中段跨接线与左顶 L-R1B 过桥是否漏插。',
    ],
    actions: [
      { id: 'mod5-diag', label: '打开网表诊断确认总线状态' },
    ],
  },
  6: {
    subtitle: '观察引脚二进制与「时进 M10 / 23归零 ~M24」两道关键边沿',
    checks: [
      {
        title: '实测 09→10 同期十位进位',
        detail: '开 600× 倍速并在「芯片引脚」选中左底 HT(时十位)：09→10 过零瞬间 HT 应从 0000 变 0001（即 1），逻辑仪 M10(=9) 随之回落。',
      },
      {
        title: '实测 23→00 模 24 同步清零',
        detail: '23 点时逻辑仪「23归零 ~M24」应为低电平 0；跨过 23:59:59 时 HT 与 HU 必须同时翻回 0000 0000（不能数到 24）。',
      },
    ],
    faultHints: [
      '09 过后变 00（十位不加一）：检查第 23 步门B 门2 (M10) 及 41 列 HT Pin 10(CTT)↔Pin 7(CTP) 连线。',
      '跑出 24 点不归零：检查第 24 步 ~M24 是否同时送到 HT /CR(35列) 和 HU /LD(54列)。',
    ],
    actions: [
      { id: 'mod6-pinout', label: '打开引脚面板看时十位编码' },
    ],
  },
  7: {
    subtitle: '直接目视中缝 4 只数码管：HH:MM 同步翻页与 24 小时跨日归零',
    checks: [
      {
        title: '看四只数码管亮度、字形与 09→10 跨十',
        detail: '居中并排的 HH:MM 4 只数码管全部显示正常、无缺段；高倍速下观察全表由 09:59 同步变成 10:00。',
      },
      {
        title: '全钟 23:59:59 → 00:00:00 跨日总验证',
        detail: '跨日瞬间四只数码管必须在同一拍一齐清回 00:00。',
      },
    ],
    faultHints: [
      '左半板数码管缺段/锁死：排查第 28~29 步左双 560Ω 限流电阻、CD4511 LE 接地及对应直上段线。',
    ],
  },
};

function getMissingStepItems(moduleObj, wires, components) {
  const [startStep, endStep] = moduleObj.range;
  const missingComps = components.filter(
    (c) => c.step >= startStep && c.step <= endStep && c.enabled === false
  );
  const missingWires = wires.filter(
    (w) =>
      !w.isCustom &&
      !w.defaultDisabled &&
      w.step >= startStep &&
      w.step <= endStep &&
      w.enabled === false
  );
  const stepsSet = new Set([
    ...missingComps.map((c) => c.step),
    ...missingWires.map((w) => w.step),
  ]);
  const sortedSteps = [...stepsSet].sort((a, b) => a - b);
  return {
    missingComps,
    missingWires,
    missingCount: missingComps.length + missingWires.length,
    firstMissingStep: sortedSteps[0] || null,
  };
}

function makeProbe(analysis, hh = 0, mm = 0, ss = 0) {
  const sim = new SimEngine();
  sim.setPresetTime(hh, mm, ss);
  sim.propagateDigital(analysis, false);
  return sim;
}

export function verifyModule(moduleId, state) {
  const { wires, components, powerOn, analysis } = state;
  const mod = MODULES.find((m) => m.id === moduleId) || MODULES[0];
  const [startStep, endStep] = mod.range;
  const checks = [];

  const miss = getMissingStepItems(mod, wires, components);
  checks.push({
    label: `本板块器件与标准跳线完整性 (${startStep}~${endStep}步)`,
    state: miss.missingCount === 0 ? 'pass' : 'warn',
    detail:
      miss.missingCount === 0
        ? '本板块全部元器件与导线均已插接在位'
        : `仍有 ${miss.missingComps.length} 颗元件 / ${miss.missingWires.length} 根导线待装（建议检查第 ${miss.firstMissingStep} 步）`,
    fixStep: miss.firstMissingStep,
  });

  if (!powerOn) {
    checks.push({
      label: '实验台主电源 V1 (+5V)',
      state: 'fail',
      detail: '电源当前处于 OFF 关闭状态，请先开启右上角 V1 (+5.0V ON) 再验收。',
      action: 'power-on',
    });
  } else if (analysis.vccGndShort) {
    checks.push({
      label: '电源总线安全性检测',
      state: 'fail',
      detail: '严重故障：检测到 +5V 与 GND 短路！请立即排查最近新增的跨接线。',
      fixStep: miss.firstMissingStep || endStep,
    });
  }

  if (powerOn && !analysis.vccGndShort) {
    if (moduleId === 1) {
      checks.push({
        label: '左右电源总线与中缝跨桥 (R2/R3/R4)',
        state: analysis.rightRailsOk && analysis.leftRailsOk ? 'pass' : 'fail',
        detail:
          analysis.rightRailsOk && analysis.leftRailsOk
            ? '右缘串联 + 中缝 6 条水平电源桥全通'
            : '部分电源窄轨、右缘串联或中缝短桥未导通，请核对第 1 步。',
        fixStep: 1,
      });
      checks.push({
        label: 'LM555 阻容网络与 LED 极性检查',
        state: analysis.canOscillate && analysis.ledStatus === 'ok' ? 'pass' : 'fail',
        detail: analysis.resetLow
          ? 'Pin 4 (/RESET) 错接 GND，555 被复位锁死（检查第 2 步）'
          : analysis.capReversed
          ? '220μF 电解电容正负极反接，请解锁后点击翻转极性（第 3 步）'
          : analysis.ledStatus !== 'ok'
          ? `秒闪 LED 状态异常 (${analysis.ledStatus})，检查 560Ω 与 LED 方向（第 4 步）`
          : analysis.canOscillate
          ? `RC 参数就绪：理论频率 f ≈ ${analysis.theory.freq.toFixed(2)} Hz`
          : 'LM555 供电、C 形绕线或阻容连线尚不完整（检查第 2~3 步）',
        fixStep: !analysis.hasVccRoute || analysis.resetLow ? 2 : analysis.capReversed || !analysis.raComp ? 3 : 4,
      });

      if (analysis.canOscillate) {
        const sim = makeProbe(analysis);
        let sawHi = false;
        let sawLo = false;
        for (let i = 0; i < 28; i++) {
          sim.step(0.1, analysis);
          if (sim.vOut > 3.0) sawHi = true;
          if (sim.vOut < 1.0) sawLo = true;
        }
        checks.push({
          label: '2.8s 实测起振仿真 (Vc 充放电与 LED 闪烁)',
          state: sawHi && sawLo ? 'pass' : 'fail',
          detail:
            sawHi && sawLo
              ? `实测方波高低交替正常 (Vc 在 1.67V~3.33V 间充放电，输出 ~${analysis.theory.freq.toFixed(2)}Hz)`
              : '2.8s 内未检测到 Pin 3 方波翻转，请检查 RC 定时参数',
          fixStep: 3,
        });
      }
    } else if (moduleId === 2) {
      if (!analysis.canOscillate) {
        checks.push({
          label: '前置时钟：LM555 1Hz 秒脉冲源',
          state: 'fail',
          detail: '555 秒脉冲尚未正常起振，无法驱动秒计数器（请先完成第 1~4 步）',
          fixStep: 2,
        });
      } else {
        const sim = makeProbe(analysis, 0, 0, 0);
        let matchAll = true;
        let errTxt = '';
        let carryLowAt59 = false;
        let carryHighAfterRoll = false;
        const n3Y = analysis.p7400.ok ? analysis.holeNet.get(analysis.compMap.M_7400.pinMap[8].hole) : null;

        for (let s = 1; s <= 60; s++) {
          sim.pulseOnce(analysis);
          const secVal = sim.regs.M_163_ST * 10 + sim.regs.M_163_SU;
          const expected = s === 60 ? 0 : s;
          if (secVal !== expected) {
            matchAll = false;
            errTxt = `第 ${s} 拍实测秒=${String(secVal).padStart(2, '0')}，期望=${String(expected).padStart(2, '0')}`;
            break;
          }
          if (s === 59 && n3Y) carryLowAt59 = sim.netLevels.get(n3Y) === 0;
          if (s === 60 && n3Y) carryHighAfterRoll = sim.netLevels.get(n3Y) === 1;
        }

        checks.push({
          label: '60 脉冲满周实测 (00 → 59 → 00 无错码)',
          state: matchAll ? 'pass' : 'fail',
          detail: matchAll
            ? '连续打入 60 个 1Hz 上升沿，精确走完 00 → 09 → 10 → 59 → 00 模 60 全周期！'
            : `${errTxt}（重点检查第 5~8 步 CTP/CTT、模10/模6 反馈线）`,
          fixStep: matchAll ? null : 7,
        });
        checks.push({
          label: '1/60Hz 分钟进位输出 (74LS00 门3 Pin 8 / 33列)',
          state: carryLowAt59 && carryHighAfterRoll ? 'pass' : 'fail',
          detail:
            carryLowAt59 && carryHighAfterRoll
              ? '秒走到 59 时 3Y 拉低为 0，在 59→00 瞬间准确产出上升沿进位脉冲！'
              : '未检测到 59→00 时的 3Y (Pin 8) 上升沿跳变，请核对第 8 步秒十位模 6 连线。',
          fixStep: 8,
        });
      }
    } else if (moduleId === 3) {
      const hasMinClk = analysis.minClockSource !== 'none';
      checks.push({
        label: '分计数器供电与时钟源接入',
        state: analysis.pMU.ok && analysis.pMT.ok && hasMinClk ? 'pass' : 'fail',
        detail:
          !analysis.pMU.ok || !analysis.pMT.ok
            ? '右下两片分 74LS163 缺供电或 GND（检查第 10 步）'
            : !hasMinClk
            ? '分个位 CP (B-F38) 尚未接通时钟源（检查第 13 步 B-G33→B-G38）'
            : `已接入分钟时钟 (${analysis.minClockSource === 'sec-carry' ? '秒进位 1/60Hz' : analysis.minClockSource})`,
        fixStep: !analysis.pMU.ok || !analysis.pMT.ok ? 10 : 13,
      });

      if (analysis.pMU.ok && analysis.pMT.ok && hasMinClk && analysis.canOscillate) {
        const direct1HzMin = analysis.minClockSource === 'fast-1hz';
        const sim = makeProbe(analysis, 0, 0, direct1HzMin ? 0 : 59);
        let minPass = true;
        let errDetail = '';
        for (let m = 1; m <= 60; m++) {
          if (!direct1HzMin) sim.setPresetTime(0, m - 1, 59);
          sim.propagateDigital(analysis, false);
          sim.pulseOnce(analysis);
          const got = sim.regs.B_163_MT * 10 + sim.regs.B_163_MU;
          const exp = m === 60 ? 0 : m;
          if (got !== exp) {
            minPass = false;
            if (m === 60 && got === 60) {
              errDetail = '分十位错跑成 60（模 10 错误！检查 74LS00 门1 是否误接 Q3 而非 Q2）';
            } else {
              errDetail = `期望分=${String(exp).padStart(2, '0')}，实测=${String(got).padStart(2, '0')}`;
            }
            break;
          }
        }
        const n1Y = analysis.p7400.ok ? analysis.holeNet.get(analysis.compMap.M_7400.pinMap[3].hole) : null;
        sim.setPresetTime(0, 59, direct1HzMin ? 0 : 59);
        sim.propagateDigital(analysis, false);
        const low59 = n1Y ? sim.netLevels.get(n1Y) === 0 : false;
        sim.pulseOnce(analysis);
        const hi00 = n1Y ? sim.netLevels.get(n1Y) === 1 : false;

        checks.push({
          label: '分 Mod-60 (00→59→00) 与 1/3600Hz 进位实测',
          state: minPass && low59 && hi00 ? 'pass' : 'fail',
          detail:
            minPass && low59 && hi00
              ? '分计数器精确完成 00→09→10→59→00 模 60 循环，并在 31/32 列准确输出 1/3600Hz 小时进位！'
              : errDetail || '59→00 小时进位脉冲 (1Y) 未出现上升沿，请核对第 11~12 步。',
          fixStep: minPass ? 12 : 11,
        });
      }
    } else if (moduleId === 4) {
      const dispReady =
        analysis.p4511MT.ok &&
        analysis.p4511MU.ok &&
        analysis.ctrl4511MT.ok &&
        analysis.ctrl4511MU.ok;
      checks.push({
        label: '右 CD4511 控制端 & 数码管 560Ω 限流保护',
        state:
          dispReady && analysis.dispMTStatus.comStatus === 'ok' && analysis.dispMUStatus.comStatus === 'ok'
            ? 'pass'
            : 'fail',
        detail: !dispReady
          ? '右中两片 CD4511 供电或 /LT=1, /BI=1, LE=0 控制电平缺失（检查第 14 步）'
          : analysis.dispMTStatus.comStatus !== 'ok' || analysis.dispMUStatus.comStatus !== 'ok'
          ? '警告：至少一只分数码管公共阴极缺少 560Ω 限流电阻或未接地（检查第 16 步）！'
          : '两片 CD4511 透明锁存控制与双 560Ω 限流接地完全正常',
        fixStep: !dispReady ? 14 : 16,
      });

      if (dispReady && analysis.pMU.ok && analysis.pMT.ok) {
        const samples = [0, 18, 23, 45, 59, 67];
        const sim = new SimEngine();
        const mismatches = [];
        for (const mm of samples) {
          sim.setPresetTime(0, mm, 0);
          sim.propagateDigital(analysis, false);
          const got = `${sim.dispSegs.DISP_MT.glyph}${sim.dispSegs.DISP_MU.glyph}`;
          const exp = String(mm).padStart(2, '0');
          if (got !== exp) mismatches.push(`${exp}显示"${got}"`);
        }
        checks.push({
          label: '00~59 透明 BCD 译码与 a~g 全部 14 段笔画实测',
          state: mismatches.length === 0 ? 'pass' : 'fail',
          detail:
            mismatches.length === 0
              ? '抽测 00 / 18 / 23 / 45 / 59 / 67 全部字形零缺笔、零错笔，右半板 MM:SS 显示彻底打通！'
              : `以下数字译码不符：${mismatches.join('、')}（核对第 15 步 BCD 与第 17 步 Ya~Yg 笔段线）`,
          fixStep: mismatches.length === 0 ? null : 17,
        });
      }
    } else if (moduleId === 5) {
      checks.push({
        label: '中缝 6 条水平电源短桥 (62↔3列) 与左半板供电',
        state: analysis.leftRailsOk ? 'pass' : 'fail',
        detail: analysis.leftRailsOk
          ? '左半板 L-R2 / L-R3 / L-R4 全部随中缝短桥与右缘串联同步获得 +5V / GND 供电'
          : '左半板 L-R2/R3/R4 尚未导通，检查第 1 步中缝短桥、右缘串联与左板中段第 5↔6 组过桥。',
        fixStep: 1,
      });
      const r1bRightNet = analysis.holeNet.get('R1B-5-5');
      const r1bLeft10 = analysis.holeNet.get('L-R1B-10-5');
      const r1bLeft1 = analysis.holeNet.get('L-R1B-1-1');
      const minCarryNet = analysis.p7400?.ok ? analysis.holeNet.get(analysis.compMap.M_7400.pinMap[3].hole) : null;
      const r1bConnected = Boolean(r1bRightNet && minCarryNet && r1bRightNet === minCarryNet && r1bRightNet === r1bLeft10 && r1bLeft10 === r1bLeft1);
      checks.push({
        label: 'R1B 顶部跨板小时时钟母线导通 (31列 1/3600Hz → 左板 L-R1B)',
        state: r1bConnected ? 'pass' : 'fail',
        detail: r1bConnected
          ? '分钟进位 (1/3600Hz) 已沿 31 列上送 R1B、跨中缝并穿过左 L-R1B 中段过桥！'
          : 'R1B 顶部跨板小时脉冲母线断开，请核对第 20 步 31 列上行与 R1B 跨桥。',
        fixStep: 20,
      });
    } else if (moduleId === 6) {
      const hrPwr = analysis.pHT.ok && analysis.pHU.ok && analysis.pL00A.ok && analysis.pL00B.ok;
      checks.push({
        label: '左底 4 颗芯片供电、共用 CP 与同期控制端',
        state: hrPwr && analysis.hourClockSource !== 'none' && analysis.huCtrlOk && analysis.htLdOk ? 'pass' : 'fail',
        detail: !hrPwr
          ? '左底 门A/门B/HT/HU 缺供电/地（检查第 21 步及第 1 步跨板总线）'
          : analysis.hourClockSource === 'none'
          ? 'HT/HU 共用 CP 未与 L-R1B 连通（检查第 21 步 60列下行与 36/48列）'
          : !analysis.huCtrlOk || !analysis.htLdOk
          ? 'HU CTP/CTT/D0~D3 或 HT /LD=1 配置缺失（检查第 22 步）'
          : `时计数同期总线正常 (${analysis.hourClockSource})`,
        fixStep: !hrPwr || analysis.hourClockSource === 'none' ? 21 : 22,
      });

      if (hrPwr && analysis.hourClockSource !== 'none' && analysis.canOscillate) {
        const directHour = analysis.hourClockSource === 'fast-1hz';
        const directMin = analysis.minClockSource === 'fast-1hz';
        const sim = makeProbe(analysis, 0, directHour ? 0 : 59, directHour || directMin ? 0 : 59);
        let mod24Pass = true;
        let mod24Err = '';
        for (let h = 1; h <= 24; h++) {
          if (!directHour) {
            sim.setPresetTime(Math.floor((h - 1) / 10) * 10 + ((h - 1) % 10), 59, directMin ? 0 : 59);
          }
          sim.propagateDigital(analysis, false);
          sim.pulseOnce(analysis);
          const gotH = sim.regs.L_B_163_HT * 10 + sim.regs.L_B_163_HU;
          const expH = h === 24 ? 0 : h;
          if (gotH !== expH) {
            mod24Pass = false;
            mod24Err =
              h === 10 || h === 20
                ? `${String(h - 1).padStart(2, '0')}→${expH} 十位未同期进位（实测=${String(gotH).padStart(2, '0')}，查第 23 步 M10→41列）`
                : h === 24
                ? `23 点后未归零（实测=${gotH} 点！查第 24 步 ~M24→HT /CR 与 HU /LD）`
                : `第 ${h} 小时实测=${String(gotH).padStart(2, '0')}，期望=${String(expH).padStart(2, '0')}`;
            break;
          }
        }
        checks.push({
          label: '24 小时同期 Mod-24 全周期实测 (00→09→10→19→20→23→00)',
          state: mod24Pass ? 'pass' : 'fail',
          detail: mod24Pass
            ? '连续测试 24 个小时沿：09→10 / 19→20 同期十位加一精确，23→00 准点归零不进 24！'
            : mod24Err,
          fixStep: mod24Pass ? null : mod24Err.includes('23') ? 24 : 23,
        });
      }
    } else if (moduleId === 7) {
      const lReady =
        analysis.p4511HT.ok &&
        analysis.p4511HU.ok &&
        analysis.ctrl4511HT.ok &&
        analysis.ctrl4511HU.ok;
      checks.push({
        label: '左 CD4511 控制端 & 时数码管 560Ω 限流保护',
        state:
          lReady && analysis.dispHTStatus.comStatus === 'ok' && analysis.dispHUStatus.comStatus === 'ok'
            ? 'pass'
            : 'fail',
        detail: !lReady
          ? '左中两片 CD4511 供电或控制端缺失（检查第 26 步）'
          : analysis.dispHTStatus.comStatus !== 'ok' || analysis.dispHUStatus.comStatus !== 'ok'
          ? '警告：左顶时数码管缺少 560Ω 限流电阻或未接地（检查第 28 步）！'
          : '左顶双七段与双 560Ω 限流配置完整',
        fixStep: !lReady ? 26 : 28,
      });

      if (lReady && analysis.pHT.ok && analysis.pHU.ok && analysis.canOscillate) {
        const sim = new SimEngine();
        const hrBad = [];
        for (const hh of [0, 9, 14, 17, 23, 28]) {
          sim.setPresetTime(hh, 0, 0);
          sim.propagateDigital(analysis, false);
          const got = `${sim.dispSegs.L_DISP_HT.glyph}${sim.dispSegs.L_DISP_HU.glyph}`;
          const exp = String(hh).padStart(2, '0');
          if (got !== exp) hrBad.push(`${exp}显示"${got}"`);
        }

        sim.setPresetTime(23, 59, 59);
        sim.propagateDigital(analysis, false);
        const beforeStr = `${sim.dispSegs.L_DISP_HT.glyph}${sim.dispSegs.L_DISP_HU.glyph}:${sim.dispSegs.DISP_MT.glyph}${sim.dispSegs.DISP_MU.glyph}`;
        sim.pulseOnce(analysis);
        const afterStr = `${sim.dispSegs.L_DISP_HT.glyph}${sim.dispSegs.L_DISP_HU.glyph}:${sim.dispSegs.DISP_MT.glyph}${sim.dispSegs.DISP_MU.glyph}`;
        const e2eOk = hrBad.length === 0 && beforeStr === '23:59' && afterStr === '00:00';

        checks.push({
          label: '全钟四管跨日联调 (23:59:59 → 00:00:00)',
          state: e2eOk ? 'pass' : 'fail',
          detail: e2eOk
            ? '时十/时个全段译码准确，且跨日瞬间 4 只数码管同步由 23:59 翻回 00:00！'
            : hrBad.length > 0
            ? `时数码管段码异常：${hrBad.join('、')}（核对第 27 / 29 步连线）`
            : `跨日联调实测：23:59 脉冲后数码管显示为 ${afterStr}（应为 00:00）`,
          fixStep: hrBad.length > 0 ? 29 : 24,
        });
      }
    }
  }

  const hasFail = checks.some((c) => c.state === 'fail');
  const hasWarn = checks.some((c) => c.state === 'warn');
  const passed = !hasFail && !hasWarn;
  const statusKind = hasFail ? 'fail' : hasWarn ? 'warn' : 'ok';
  const firstFix = checks.find((c) => c.state !== 'pass' && c.fixStep)?.fixStep || miss.firstMissingStep || null;

  let headline;
  if (passed) {
    headline =
      mod.id === 7
        ? `✅ ${mod.title} 实测验收通过！24 小时数字电子钟已全链路打通！`
        : `✅ ${mod.title} 实测验收通过！可点击下一步继续后续板块。`;
  } else if (hasFail) {
    headline = `❌ ${mod.title} 验收未通过：发现 ${checks.filter((c) => c.state === 'fail').length} 项电路/仿真异常`;
  } else {
    headline = `⚠️ ${mod.title} 尚有待确认项（存在缺线或异常）`;
  }

  return {
    moduleId: mod.id,
    moduleTitle: mod.title,
    passed,
    statusKind,
    headline,
    checks,
    firstFixStep: firstFix,
  };
}
