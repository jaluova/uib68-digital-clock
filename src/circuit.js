/**
 * 数字电子钟课设·精简版 —— 真实孔位混合网表拓扑分析 + 门/芯片级数模联合仿真引擎
 * - 完整求解左/右双半板电源轨连续性、R1B 跨板小时同步脉冲总线、LM555 RC 微分振荡
 * - Delta-Cycle 波次求解全部 3×74LS00、6×74LS163 (异步秒/分 Mod-60 + 同步时 Mod-24)、
 *   4×CD4511 与 4×共阴七段数码管。
 */

import { buildElectricalNets } from './uib68.js';

// CD4511 七段译码真值表: 0..9 有效，10..15 全灭
// [a, b, c, d, e, f, g]
export const CD4511_TABLE = [
  [1, 1, 1, 1, 1, 1, 0], // 0
  [0, 1, 1, 0, 0, 0, 0], // 1
  [1, 1, 0, 1, 1, 0, 1], // 2
  [1, 1, 1, 1, 0, 0, 1], // 3
  [0, 1, 1, 0, 0, 1, 1], // 4
  [1, 0, 1, 1, 0, 1, 1], // 5
  [0, 0, 1, 1, 1, 1, 1], // 6
  [1, 1, 1, 0, 0, 0, 0], // 7
  [1, 1, 1, 1, 1, 1, 1], // 8
  [1, 1, 1, 0, 0, 1, 1], // 9
  [0, 0, 0, 0, 0, 0, 0], // 10..15 Blank
  [0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0],
  [0, 0, 0, 0, 0, 0, 0],
];

export const SEG_ORDER = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

const SEG_GLYPH_LUT = (() => {
  const lut = new Array(128).fill('?');
  lut[0] = ' ';
  for (let d = 0; d <= 9; d++) {
    const bits = CD4511_TABLE[d];
    let mask = 0;
    for (let i = 0; i < 7; i++) {
      if (bits[i]) mask |= 1 << i;
    }
    lut[mask] = String(d);
  }
  return lut;
})();

export function decode7SegGlyph(segObj) {
  if (!segObj) return ' ';
  let mask = 0;
  for (let i = 0; i < 7; i++) {
    if (segObj[SEG_ORDER[i]]) mask |= 1 << i;
  }
  return SEG_GLYPH_LUT[mask];
}

function getCompMap(components) {
  const m = {};
  for (const c of components) m[c.id] = c;
  return m;
}

const ALL_163_IDS = ['M_163_SU', 'M_163_ST', 'B_163_MU', 'B_163_MT', 'L_B_163_HU', 'L_B_163_HT'];
const ALL_7400_IDS = ['M_7400', 'L_B_7400_A', 'L_B_7400_B'];
const ALL_4511_IDS = ['M_4511_MT', 'M_4511_MU', 'L_M_4511_HT', 'L_M_4511_HU'];
const ALL_DISP_PAIRS = [
  ['DISP_MT', 'M_4511_MT', 'dispMTStatus'],
  ['DISP_MU', 'M_4511_MU', 'dispMUStatus'],
  ['L_DISP_HT', 'L_M_4511_HT', 'dispHTStatus'],
  ['L_DISP_HU', 'L_M_4511_HU', 'dispHUStatus'],
];

const NAND_PIN_GROUPS = [
  [1, 2, 3],
  [4, 5, 6],
  [9, 10, 8],
  [12, 13, 11],
];

export function analyzeCircuit(holes, wires, components, powerOn) {
  const { holeNet, netHoles } = buildElectricalNets(holes, wires);
  const compMap = getCompMap(components);

  const vccPostNet = holeNet.get('POST-V1');
  const gndPostNet = holeNet.get('POST-GND');
  const vccGndShort = vccPostNet === gndPostNet;

  // 1. 全双板窄轨供电检查 (R2/R3/R4 均为 0=GND / 1=+5V)
  const railStatus = {
    r2LeftOk: holeNet.get('R2T-1-1') === gndPostNet && holeNet.get('R2B-1-1') === vccPostNet,
    r2RightOk: holeNet.get('R2T-6-1') === gndPostNet && holeNet.get('R2B-6-1') === vccPostNet,
    r3LeftOk: holeNet.get('R3T-1-1') === gndPostNet && holeNet.get('R3B-1-1') === vccPostNet,
    r3RightOk: holeNet.get('R3T-6-1') === gndPostNet && holeNet.get('R3B-6-1') === vccPostNet,
    r4LeftOk: holeNet.get('R4T-1-1') === gndPostNet && holeNet.get('R4B-1-1') === vccPostNet,
    r4RightOk: holeNet.get('R4T-6-1') === gndPostNet && holeNet.get('R4B-6-1') === vccPostNet,
    lr2LeftOk: holeNet.get('L-R2T-1-1') === gndPostNet && holeNet.get('L-R2B-1-1') === vccPostNet,
    lr2RightOk: holeNet.get('L-R2T-6-1') === gndPostNet && holeNet.get('L-R2B-6-1') === vccPostNet,
    lr3LeftOk: holeNet.get('L-R3T-1-1') === gndPostNet && holeNet.get('L-R3B-1-1') === vccPostNet,
    lr3RightOk: holeNet.get('L-R3T-6-1') === gndPostNet && holeNet.get('L-R3B-6-1') === vccPostNet,
    lr4LeftOk: holeNet.get('L-R4T-1-1') === gndPostNet && holeNet.get('L-R4B-1-1') === vccPostNet,
    lr4RightOk: holeNet.get('L-R4T-6-1') === gndPostNet && holeNet.get('L-R4B-6-1') === vccPostNet,
  };
  const rightRailsOk =
    railStatus.r2LeftOk &&
    railStatus.r2RightOk &&
    railStatus.r3LeftOk &&
    railStatus.r3RightOk &&
    railStatus.r4LeftOk &&
    railStatus.r4RightOk;
  const leftRailsOk =
    railStatus.lr2LeftOk &&
    railStatus.lr2RightOk &&
    railStatus.lr3LeftOk &&
    railStatus.lr3RightOk &&
    railStatus.lr4LeftOk &&
    railStatus.lr4RightOk;
  const allRailsOk = rightRailsOk && leftRailsOk;

  // 2. LM555 拓扑分析
  const ic555 = compMap.IC_555;
  const icPlaced = Boolean(ic555 && ic555.enabled !== false);
  const pinNets = {};
  if (icPlaced) {
    for (let p = 1; p <= 8; p++) pinNets[p] = holeNet.get(ic555.pinMap[p].hole);
  }

  const hasVccRoute = icPlaced && pinNets[8] === vccPostNet;
  const hasGndRoute = icPlaced && pinNets[1] === gndPostNet;
  const resetHigh = icPlaced && pinNets[4] === vccPostNet;
  const resetLow = icPlaced && pinNets[4] === gndPostNet;
  const thresTrigLinked = icPlaced && pinNets[6] === pinNets[2];

  let signalShortMsg = null;
  if (icPlaced && !vccGndShort) {
    if (pinNets[7] === vccPostNet) signalShortMsg = '555 Pin 7 (DISCH) 直接短接到了 +5V！';
    else if (pinNets[2] === vccPostNet || pinNets[6] === vccPostNet) signalShortMsg = '555 Pin 2/6 定时端短接到了 +5V！';
    else if (pinNets[2] === gndPostNet || pinNets[6] === gndPostNet) signalShortMsg = '555 Pin 2/6 定时端短接到了 GND！';
    else if (pinNets[3] === vccPostNet || pinNets[3] === gndPostNet) signalShortMsg = '555 Pin 3 (OUT) 直接短接到了电源或地！';
  }

  const enabledResistors = components.filter((c) => c.kind === 'resistor' && c.enabled !== false);
  const enabledCaps = components.filter((c) => c.kind === 'capacitor' && c.enabled !== false);

  let raComp = null;
  let rbComp = null;
  if (icPlaced && !vccGndShort) {
    for (const r of enabledResistors) {
      const na = holeNet.get(r.from);
      const nb = holeNet.get(r.to);
      if ((na === vccPostNet && nb === pinNets[7]) || (nb === vccPostNet && na === pinNets[7])) raComp = r;
      const isT = (n) => n === pinNets[6] || n === pinNets[2];
      if ((na === pinNets[7] && isT(nb)) || (nb === pinNets[7] && isT(na))) rbComp = r;
    }
  }

  let capComp = null;
  let capReversed = false;
  if (icPlaced && !vccGndShort) {
    const isT = (n) => n === pinNets[6] || n === pinNets[2];
    for (const c of enabledCaps) {
      const na = holeNet.get(c.anode);
      const nk = holeNet.get(c.cathode);
      if (isT(na) && nk === gndPostNet) {
        capComp = c;
        capReversed = false;
        break;
      }
      if (na === gndPostNet && isT(nk)) {
        capComp = c;
        capReversed = true;
        break;
      }
    }
  }

  const checkLedRoute = (led, srcNet) => {
    if (!led || led.enabled === false || !srcNet || vccGndShort) return 'open';
    const la = holeNet.get(led.anode);
    const lk = holeNet.get(led.cathode);
    for (const r of enabledResistors) {
      const ra = holeNet.get(r.from);
      const rb = holeNet.get(r.to);
      if ((ra === srcNet && rb === la && lk === gndPostNet) || (rb === srcNet && ra === la && lk === gndPostNet)) {
        return 'ok';
      }
      if ((ra === srcNet && rb === lk && la === gndPostNet) || (rb === srcNet && ra === lk && la === gndPostNet)) {
        return 'reversed';
      }
    }
    if (la === srcNet && lk === gndPostNet) return 'no-resistor';
    return 'open';
  };

  const ledStatus = icPlaced ? checkLedRoute(compMap.LED_SEC, pinNets[3]) : 'open';

  const canOscillate = Boolean(
    powerOn &&
      icPlaced &&
      !vccGndShort &&
      !signalShortMsg &&
      hasVccRoute &&
      hasGndRoute &&
      resetHigh &&
      thresTrigLinked &&
      raComp &&
      rbComp &&
      capComp &&
      !capReversed
  );

  let theory = null;
  if (raComp && rbComp && capComp) {
    const Ra = raComp.value;
    const Rb = rbComp.value;
    const C = capComp.value;
    const tH = Math.LN2 * (Ra + Rb) * C;
    const tL = Math.LN2 * Rb * C;
    const T_exact = tH + tL;
    theory = { Ra, Rb, C, tH, tL, T_exact, freq: 1 / T_exact, duty: (tH / T_exact) * 100 };
  }

  // 3. 数字芯片供电与控制脚检查
  const isPowered = (id, vPin = 16, gPin = 8) => {
    const c = compMap[id];
    if (!c || c.enabled === false) return { placed: false, vcc: false, gnd: false, ok: false };
    const vcc = holeNet.get(c.pinMap[vPin].hole) === vccPostNet;
    const gnd = holeNet.get(c.pinMap[gPin].hole) === gndPostNet;
    return { placed: true, vcc, gnd, ok: powerOn && !vccGndShort && vcc && gnd };
  };

  const p7400 = isPowered('M_7400', 14, 7);
  const pSU = isPowered('M_163_SU');
  const pST = isPowered('M_163_ST');
  const pMU = isPowered('B_163_MU');
  const pMT = isPowered('B_163_MT');
  const p4511MT = isPowered('M_4511_MT');
  const p4511MU = isPowered('M_4511_MU');

  const pL00A = isPowered('L_B_7400_A', 14, 7);
  const pL00B = isPowered('L_B_7400_B', 14, 7);
  const pHU = isPowered('L_B_163_HU');
  const pHT = isPowered('L_B_163_HT');
  const p4511HT = isPowered('L_M_4511_HT');
  const p4511HU = isPowered('L_M_4511_HU');
  const lr1BotOk = holeNet.get('L-R1B-6-1') === holeNet.get('L-R1B-5-1') && holeNet.get('R1B-5-1') === holeNet.get('L-R1B-6-1');

  const check163Enable = (id) => {
    const c = compMap[id];
    if (!c || c.enabled === false) return { ctp: false, ctt: false, ld: false, ok: false };
    const ctp = holeNet.get(c.pinMap[7].hole) === vccPostNet;
    const ctt = holeNet.get(c.pinMap[10].hole) === vccPostNet;
    const ld = holeNet.get(c.pinMap[9].hole) === vccPostNet;
    return { ctp, ctt, ld, ok: ctp && ctt && ld };
  };

  const enSU = check163Enable('M_163_SU');
  const enST = check163Enable('M_163_ST');
  const enMU = check163Enable('B_163_MU');
  const enMT = check163Enable('B_163_MT');

  const check4511Ctrl = (id) => {
    const c = compMap[id];
    if (!c || c.enabled === false) return { ltHigh: false, biHigh: false, leLow: false, ok: false };
    const ltHigh = holeNet.get(c.pinMap[3].hole) === vccPostNet;
    const biHigh = holeNet.get(c.pinMap[4].hole) === vccPostNet;
    const leLow = holeNet.get(c.pinMap[5].hole) === gndPostNet;
    return { ltHigh, biHigh, leLow, ok: ltHigh && biHigh && leLow };
  };
  const ctrl4511MT = check4511Ctrl('M_4511_MT');
  const ctrl4511MU = check4511Ctrl('M_4511_MU');
  const ctrl4511HT = check4511Ctrl('L_M_4511_HT');
  const ctrl4511HU = check4511Ctrl('L_M_4511_HU');

  const checkSegDisp = (dispId, decId) => {
    const d = compMap[dispId];
    const dec = compMap[decId];
    if (!d || d.enabled === false) return { placed: false, comStatus: 'open', segsConnected: 0, exactMatch: 0 };
    const cTopNet = holeNet.get(d.pinMap.comTop.hole);
    const cBotNet = holeNet.get(d.pinMap.comBot.hole);
    let comStatus = 'open';
    if (cTopNet === gndPostNet || cBotNet === gndPostNet) {
      comStatus = 'no-resistor';
    } else {
      for (const r of enabledResistors) {
        const na = holeNet.get(r.from);
        const nb = holeNet.get(r.to);
        const onCom = na === cTopNet || na === cBotNet || nb === cTopNet || nb === cBotNet;
        const onGnd = na === gndPostNet || nb === gndPostNet;
        if (onCom && onGnd) {
          comStatus = 'ok';
          break;
        }
      }
    }
    let segsConnected = 0;
    let exactMatch = 0;
    const decMap = { a: 13, b: 12, c: 11, d: 10, e: 9, f: 15, g: 14 };
    if (dec && dec.enabled !== false) {
      const outNets = new Set(Object.values(decMap).map((p) => holeNet.get(dec.pinMap[p].hole)));
      for (const s of SEG_ORDER) {
        const sn = holeNet.get(d.pinMap[s].hole);
        if (outNets.has(sn)) segsConnected += 1;
        if (sn === holeNet.get(dec.pinMap[decMap[s]].hole)) exactMatch += 1;
      }
    }
    return { placed: true, comStatus, segsConnected, exactMatch };
  };

  const dispMTStatus = checkSegDisp('DISP_MT', 'M_4511_MT');
  const dispMUStatus = checkSegDisp('DISP_MU', 'M_4511_MU');
  const dispHTStatus = checkSegDisp('L_DISP_HT', 'L_M_4511_HT');
  const dispHUStatus = checkSegDisp('L_DISP_HU', 'L_M_4511_HU');

  const has7400GateInputPair = (chipId, gateIn1, gateIn2, netX, netY) => {
    const c = compMap[chipId];
    if (!c || c.enabled === false) return false;
    const a = holeNet.get(c.pinMap[gateIn1].hole);
    const b = holeNet.get(c.pinMap[gateIn2].hole);
    return (a === netX && b === netY) || (a === netY && b === netX);
  };

  // 右半板 秒 / 分 Mod-60 检测 (M_7400 顶排门4/3做秒, 底排门2/1做分)
  const suMod10Ok =
    pSU.ok &&
    p7400.ok &&
    has7400GateInputPair('M_7400', 12, 13, holeNet.get(compMap.M_163_SU.pinMap[14].hole), holeNet.get(compMap.M_163_SU.pinMap[11].hole)) &&
    holeNet.get(compMap.M_163_SU.pinMap[1].hole) === holeNet.get(compMap.M_7400.pinMap[11].hole) &&
    holeNet.get(compMap.M_163_SU.pinMap[2].hole) === pinNets[3];

  const stMod6Ok =
    pST.ok &&
    p7400.ok &&
    has7400GateInputPair('M_7400', 9, 10, holeNet.get(compMap.M_163_ST.pinMap[14].hole), holeNet.get(compMap.M_163_ST.pinMap[12].hole)) &&
    holeNet.get(compMap.M_163_ST.pinMap[1].hole) === holeNet.get(compMap.M_7400.pinMap[8].hole) &&
    holeNet.get(compMap.M_163_ST.pinMap[2].hole) === holeNet.get(compMap.M_7400.pinMap[11].hole);

  const muCpNet = pMU.placed ? holeNet.get(compMap.B_163_MU.pinMap[2].hole) : null;
  let minClockSource = 'none';
  if (pMU.placed && p7400.placed && muCpNet === holeNet.get(compMap.M_7400.pinMap[8].hole)) {
    minClockSource = 'sec-carry';
  } else if (pMU.placed && icPlaced && muCpNet === pinNets[3]) {
    minClockSource = 'fast-1hz';
  }

  const muMod10Ok =
    pMU.ok &&
    p7400.ok &&
    minClockSource !== 'none' &&
    has7400GateInputPair('M_7400', 4, 5, holeNet.get(compMap.B_163_MU.pinMap[14].hole), holeNet.get(compMap.B_163_MU.pinMap[11].hole)) &&
    holeNet.get(compMap.B_163_MU.pinMap[1].hole) === holeNet.get(compMap.M_7400.pinMap[6].hole);

  const mtMod6Ok =
    pMT.ok &&
    p7400.ok &&
    has7400GateInputPair('M_7400', 1, 2, holeNet.get(compMap.B_163_MT.pinMap[14].hole), holeNet.get(compMap.B_163_MT.pinMap[12].hole)) &&
    holeNet.get(compMap.B_163_MT.pinMap[1].hole) === holeNet.get(compMap.M_7400.pinMap[3].hole) &&
    holeNet.get(compMap.B_163_MT.pinMap[2].hole) === holeNet.get(compMap.M_7400.pinMap[6].hole);

  const mtErrMod10 =
    pMT.placed &&
    p7400.placed &&
    has7400GateInputPair('M_7400', 1, 2, holeNet.get(compMap.B_163_MT.pinMap[14].hole), holeNet.get(compMap.B_163_MT.pinMap[11].hole));

  // 左半板 时同步 Mod-24 拓扑分析
  const findNandOutNet = (netX, netY) => {
    for (const id of ['L_B_7400_A', 'L_B_7400_B']) {
      const c = compMap[id];
      if (!c || c.enabled === false) continue;
      for (const [pA, pB, pY] of NAND_PIN_GROUPS) {
        const na = holeNet.get(c.pinMap[pA].hole);
        const nb = holeNet.get(c.pinMap[pB].hole);
        if ((na === netX && nb === netY) || (na === netY && nb === netX)) {
          return holeNet.get(c.pinMap[pY].hole);
        }
      }
    }
    return null;
  };
  const findInverterOutNet = (netIn) => {
    if (!netIn) return null;
    for (const id of ['L_B_7400_A', 'L_B_7400_B']) {
      const c = compMap[id];
      if (!c || c.enabled === false) continue;
      for (const [pA, pB, pY] of NAND_PIN_GROUPS) {
        const na = holeNet.get(c.pinMap[pA].hole);
        const nb = holeNet.get(c.pinMap[pB].hole);
        if (na === netIn && nb === netIn) {
          return holeNet.get(c.pinMap[pY].hole);
        }
      }
    }
    return null;
  };

  let hourClockSource = 'none';
  if (pHT.placed && pHU.placed) {
    const htCp = holeNet.get(compMap.L_B_163_HT.pinMap[2].hole);
    const huCp = holeNet.get(compMap.L_B_163_HU.pinMap[2].hole);
    if (htCp === huCp) {
      if (p7400.placed && htCp === holeNet.get(compMap.M_7400.pinMap[3].hole)) {
        hourClockSource = 'min-carry';
      } else if (icPlaced && htCp === pinNets[3]) {
        hourClockSource = 'fast-1hz';
      }
    }
  }

  let huCtrlOk = false;
  let htLdOk = false;
  let hourMod10CarryOk = false;
  let hourMod24ResetOk = false;
  let netNotM10 = null;
  let netM10 = null;
  let netNotM24 = null;

  if (pHU.placed && pHT.placed) {
    const hu = compMap.L_B_163_HU;
    const ht = compMap.L_B_163_HT;
    huCtrlOk =
      holeNet.get(hu.pinMap[7].hole) === vccPostNet &&
      holeNet.get(hu.pinMap[10].hole) === vccPostNet &&
      [3, 4, 5, 6].every((p) => holeNet.get(hu.pinMap[p].hole) === gndPostNet);
    htLdOk = holeNet.get(ht.pinMap[9].hole) === vccPostNet;

    if (pL00A.ok && pL00B.ok) {
      const huQ0 = holeNet.get(hu.pinMap[14].hole);
      const huQ1 = holeNet.get(hu.pinMap[13].hole);
      const huQ3 = holeNet.get(hu.pinMap[11].hole);
      const htQ1 = holeNet.get(ht.pinMap[13].hole);

      netNotM10 = findNandOutNet(huQ0, huQ3);
      netM10 = findInverterOutNet(netNotM10);
      hourMod10CarryOk = Boolean(
        netNotM10 &&
          netM10 &&
          holeNet.get(hu.pinMap[1].hole) === netNotM10 &&
          holeNet.get(ht.pinMap[7].hole) === netM10 &&
          holeNet.get(ht.pinMap[10].hole) === netM10
      );

      const netNotQ0Q1 = findNandOutNet(huQ0, huQ1);
      const netQ0Q1 = findInverterOutNet(netNotQ0Q1);
      netNotM24 = netQ0Q1 ? findNandOutNet(netQ0Q1, htQ1) : null;
      hourMod24ResetOk = Boolean(
        netNotM24 &&
          holeNet.get(ht.pinMap[1].hole) === netNotM24 &&
          holeNet.get(hu.pinMap[9].hole) === netNotM24
      );
    }
  }
  const hourMod24Ok = pHT.ok && pHU.ok && hourClockSource !== 'none' && huCtrlOk && htLdOk && hourMod10CarryOk && hourMod24ResetOk;

  const checkBcdBus = (cntId, decId) => {
    const cnt = compMap[cntId];
    const dec = compMap[decId];
    if (!cnt || cnt.enabled === false || !dec || dec.enabled === false) return false;
    return [[14, 7], [13, 1], [12, 2], [11, 6]].every(
      ([q, a]) => holeNet.get(cnt.pinMap[q].hole) === holeNet.get(dec.pinMap[a].hole)
    );
  };
  const bcdMtOk = checkBcdBus('B_163_MT', 'M_4511_MT');
  const bcdMuOk = checkBcdBus('B_163_MU', 'M_4511_MU');
  const bcdHtOk = checkBcdBus('L_B_163_HT', 'L_M_4511_HT');
  const bcdHuOk = checkBcdBus('L_B_163_HU', 'L_M_4511_HU');

  const rightDispOk =
    p4511MT.ok &&
    p4511MU.ok &&
    ctrl4511MT.ok &&
    ctrl4511MU.ok &&
    bcdMtOk &&
    bcdMuOk &&
    dispMTStatus.comStatus === 'ok' &&
    dispMUStatus.comStatus === 'ok' &&
    dispMTStatus.exactMatch === 7 &&
    dispMUStatus.exactMatch === 7;

  const leftDispOk =
    p4511HT.ok &&
    p4511HU.ok &&
    ctrl4511HT.ok &&
    ctrl4511HU.ok &&
    bcdHtOk &&
    bcdHuOk &&
    dispHTStatus.comStatus === 'ok' &&
    dispHUStatus.comStatus === 'ok' &&
    dispHTStatus.exactMatch === 7 &&
    dispHUStatus.exactMatch === 7;

  const rightChainOk = rightRailsOk && canOscillate && suMod10Ok && stMod6Ok && enSU.ok && enST.ok && muMod10Ok && mtMod6Ok && enMU.ok && enMT.ok && rightDispOk;
  const fullClockOk = rightChainOk && leftRailsOk && hourMod24Ok && leftDispOk;

  // 4. 分模块诊断列表
  const checks = [
    {
      label: '右半板供电与过桥 (R2/R3/R4)',
      state: rightRailsOk && !vccGndShort ? 'pass' : vccGndShort ? 'fail' : 'warn',
      detail: vccGndShort ? '+5V 与 GND 短路！' : rightRailsOk ? '右半板供电/地导通' : '右板部分窄轨未过桥/串联',
    },
    {
      label: '左半板跨板供电与 R1B 小时总线',
      state:
        leftRailsOk && !vccGndShort
          ? 'pass'
          : pHU.placed || pHT.placed || p4511HT.placed
          ? 'fail'
          : 'idle',
      detail: !leftRailsOk
        ? pHU.placed || pHT.placed
          ? '⚠️ 缺中缝跨板或左板中段过桥！'
          : '待跨板(Step 19)'
        : pHU.placed && hourClockSource === 'none'
        ? '⚠️ R1B 跨板小时脉冲总线尚未接通！'
        : '左板 R2/R3/R4 供电全通' + (lr1BotOk ? ' · R1B 时钟桥就绪' : ''),
    },
    {
      label: 'LM555 1Hz 标准秒脉冲源',
      state: canOscillate ? 'pass' : resetLow || capReversed ? 'fail' : 'warn',
      detail: canOscillate
        ? `${theory.freq.toFixed(2)} Hz (${ledStatus === 'ok' ? '秒闪LED正常' : ledStatus})`
        : resetLow
        ? 'Pin 4 错接 GND 锁死'
        : capReversed
        ? '220μF 极性反接'
        : !icPlaced
        ? '未安装'
        : '尚未起振',
    },
    {
      label: '秒 Mod-60 计数器 (右中)',
      state: suMod10Ok && stMod6Ok && enSU.ok && enST.ok ? 'pass' : pSU.placed || pST.placed ? 'warn' : 'idle',
      detail: !pSU.placed && !pST.placed
        ? '待搭建'
        : !pSU.ok || !pST.ok || !p7400.ok
        ? '芯片缺供电/地'
        : !enSU.ok || !enST.ok
        ? 'CTP/CTT 或 /LD 未全拉高'
        : !suMod10Ok || !stMod6Ok
        ? '秒 Mod-10 / Mod-6 反馈未通'
        : 'Mod-10 × Mod-6 正常运行',
    },
    {
      label: '分 Mod-60 计数器 (右下)',
      state: muMod10Ok && mtMod6Ok && enMU.ok && enMT.ok && !mtErrMod10 ? 'pass' : pMU.placed || pMT.placed ? (mtErrMod10 ? 'fail' : 'warn') : 'idle',
      detail: !pMU.placed && !pMT.placed
        ? '待搭建'
        : !pMU.ok || !pMT.ok
        ? '分芯片缺供电/地'
        : !enMU.ok || !enMT.ok
        ? 'CTP/CTT 或 /LD 未全拉高'
        : mtErrMod10
        ? '⚠️ 分十位错接成 Q0·Q3 (变 Mod-100！)'
        : minClockSource === 'none'
        ? '分个位 CP 未接入时钟'
        : !muMod10Ok || !mtMod6Ok
        ? '分 Mod-60 反馈未通'
        : minClockSource === 'fast-1hz'
        ? '1Hz 快测模式 (借秒直驱分)'
        : '正常 1/60Hz 进位驱动',
    },
    {
      label: '时同步 Mod-24 计数器 (左底)',
      state: hourMod24Ok ? 'pass' : pHT.placed || pHU.placed ? (hourClockSource === 'none' || !hourMod10CarryOk || !hourMod24ResetOk ? 'fail' : 'warn') : 'idle',
      detail: !pHT.placed && !pHU.placed
        ? '待搭建(Step 21)'
        : !pHT.ok || !pHU.ok || !pL00A.ok || !pL00B.ok
        ? '左底芯片缺供电/地 (检查跨板电源)'
        : !huCtrlOk || !htLdOk
        ? 'HU CTP/CTT/D0~D3 或 HT /LD 电平缺失'
        : hourClockSource === 'none'
        ? '⚠️ R1B 跨板小时 CP 总线未接通！'
        : !hourMod10CarryOk
        ? '⚠️ 个位模10或 HU==9→HT.CTP 同期进位断开！'
        : !hourMod24ResetOk
        ? '⚠️ 23→00 同期清零 (~M24) 反馈断开！(将跑出24点)'
        : hourClockSource === 'fast-1hz'
        ? '1Hz 快测模式 (借秒直驱时)'
        : '正常 1/3600Hz 同期模 24 就绪',
    },
    {
      label: '4路 CD4511 译码与 4只数码管',
      state:
        dispMTStatus.comStatus === 'no-resistor' ||
        dispMUStatus.comStatus === 'no-resistor' ||
        dispHTStatus.comStatus === 'no-resistor' ||
        dispHUStatus.comStatus === 'no-resistor'
          ? 'fail'
          : leftDispOk && rightDispOk
          ? 'pass'
          : p4511MT.placed || p4511HT.placed
          ? 'warn'
          : 'idle',
      detail:
        dispMTStatus.comStatus === 'no-resistor' ||
        dispMUStatus.comStatus === 'no-resistor' ||
        dispHTStatus.comStatus === 'no-resistor' ||
        dispHUStatus.comStatus === 'no-resistor'
          ? '⚠️ 有数码管公共端缺 560Ω 限流电阻！'
          : leftDispOk && rightDispOk
          ? 'HH:MM 4路 BCD 透明译码与 28 笔段正常'
          : p4511HT.placed || p4511HU.placed
          ? `段/BCD 连线待检查 (时${dispHTStatus.exactMatch}/7,${dispHUStatus.exactMatch}/7 · 分${dispMTStatus.exactMatch}/7,${dispMUStatus.exactMatch}/7)`
          : p4511MT.placed
          ? rightDispOk
            ? '右分显示正常 (左时显示待装)'
            : '右分数码管/4511 待接全'
          : '待搭建',
    },
  ];

  // 5. 顶层状态摘要
  let statusKind = 'idle';
  let badgeText = '待搭线';
  let summary = '请按分步指引搭建 24 小时数字电子钟，或一键装入全板体验 14 芯双板走时仿真。';

  if (vccGndShort) {
    statusKind = 'err';
    badgeText = '电源短路';
    summary = '严重故障：+5V 与 GND 短路！请立即排查跨接线。';
  } else if (signalShortMsg) {
    statusKind = 'err';
    badgeText = '引脚短路';
    summary = signalShortMsg;
  } else if (!powerOn) {
    statusKind = 'warn';
    badgeText = '电源关闭';
    summary = '右上角实验台电源 V1 当前为 OFF，点击开关通电即可启动双板混合仿真。';
  } else if (resetLow) {
    statusKind = 'err';
    badgeText = '555 复位锁死';
    summary = '故障定位：LM555 Pin 4 (/RESET) 错接 GND (0V)，全板停振。';
  } else if (capReversed) {
    statusKind = 'err';
    badgeText = '555 电容反接';
    summary = '故障定位：555 旁 220μF 电解电容极性反接，无法起振。';
  } else if (mtErrMod10) {
    statusKind = 'err';
    badgeText = '分十位错接成模10';
    summary = '故障定位：右中 74LS00 门1 错把 Q0·Q3 接入，分十位会跑到 60~99！应改接 Q0 与 Q2。';
  } else if (
    (dispMTStatus.placed && dispMTStatus.comStatus !== 'ok') ||
    (dispMUStatus.placed && dispMUStatus.comStatus !== 'ok') ||
    (dispHTStatus.placed && dispHTStatus.comStatus !== 'ok') ||
    (dispHUStatus.placed && dispHUStatus.comStatus !== 'ok')
  ) {
    statusKind = 'err';
    badgeText = '数码管缺 560Ω/开路';
    summary = '告警：至少有一只数码管的公共阴极 (com) 缺 560Ω 限流电阻或未接地！';
  } else if (!rightRailsOk && (pSU.placed || pST.placed || pMU.placed || pMT.placed || icPlaced)) {
    statusKind = 'err';
    badgeText = '右半板供电/过桥断开';
    summary = '故障定位：右半板窄轨中段第5↔6组过桥或右缘串联未接通，右侧部分芯片失电！';
  } else if ((pHT.placed || pHU.placed || p4511HT.placed || p4511HU.placed) && !leftRailsOk) {
    statusKind = 'err';
    badgeText = '左半板供电/跨板桥缺失';
    summary = '故障定位：左半板 L-R2/L-R3/L-R4 未经中缝桥接或缺少中段过桥，左侧芯片失电！';
  } else if (fullClockOk) {
    statusKind = 'ok';
    if (hourClockSource === 'fast-1hz') {
      badgeText = '借秒测时运行中';
      summary = '调试模式：555 1Hz 脉冲直驱时同步 Mod-24，快速验收 00→23→00！';
    } else if (minClockSource === 'fast-1hz') {
      badgeText = '借秒测分运行中';
      summary = '调试模式：1Hz 秒脉冲直驱分计数器。';
    } else {
      badgeText = '全机正常运行';
      summary = '14 颗芯片全链路正常工作：555(1Hz) → 秒/分 Mod-60 → 同步时 Mod-24 → 居中 4 只数码管 (HH:MM) 正常显示！';
    }
  } else if (
    (dispHTStatus.placed && dispHTStatus.exactMatch < 7) ||
    (dispHUStatus.placed && dispHUStatus.exactMatch < 7) ||
    (dispMTStatus.placed && dispMTStatus.exactMatch < 7) ||
    (dispMUStatus.placed && dispMUStatus.exactMatch < 7)
  ) {
    statusKind = 'warn';
    badgeText = '段线存在错接/开路';
    summary = '网表检测到某位数码管 a~g 段线与 CD4511 对应输出不匹配或开路，观察数码管可直观看见缺笔/错笔！';
  } else if (pHT.placed && pHU.placed && !hourMod24Ok) {
    statusKind = 'err';
    badgeText = hourClockSource === 'none' ? '小时时钟断开' : !hourMod10CarryOk ? '时进位M10断开' : '时23归零逻辑断开';
    summary =
      hourClockSource === 'none'
        ? '故障定位：小时 CP 未通，检查 R1B 跨板时钟总线！'
        : !hourMod10CarryOk
        ? '故障定位：时个位模10 / M10(HU==9)→时十位 CTP·CTT 连线断开！'
        : '故障定位：23 点同步归零 (~M24→HT/CR 与 HU/LD) 连线断开！';
  } else if (canOscillate && pSU.placed && pST.placed && (!suMod10Ok || !stMod6Ok || !enSU.ok || !enST.ok)) {
    statusKind = 'warn';
    badgeText = '秒 Mod-60 回路异常';
    summary = '秒计数器反馈或 CTP/CTT/LD 使能未完全接通，请检查右顶两片秒 163 与右中 74LS00 连线。';
  } else if (canOscillate && suMod10Ok && stMod6Ok && pMU.placed && (!muMod10Ok || !mtMod6Ok || !enMU.ok || !enMT.ok || minClockSource === 'none')) {
    statusKind = 'warn';
    badgeText = '分 Mod-60 回路异常';
    summary = '分计数器时钟 (B-G33→G38) 或 Mod-60 反馈回路未完全接通。';
  } else if (rightChainOk) {
    statusKind = 'ok';
    badgeText = '右半板分秒运行中';
    summary = '右半板 1Hz 时基与 MM:SS 计数显示已全通！请继续连接跨板过桥与左半板。';
  } else if (canOscillate && suMod10Ok && stMod6Ok) {
    statusKind = 'ok';
    badgeText = '秒计数运行中';
    summary = 'LM555 秒源与右中区秒 Mod-60 计数器工作正常！';
  } else if (canOscillate) {
    statusKind = 'ok';
    badgeText = '555 起振正常';
    summary = `LM555 已起振输出 ${theory.freq.toFixed(2)}Hz 标准秒脉冲，请继续搭建后级。`;
  } else if (rightRailsOk && !icPlaced) {
    statusKind = 'ok';
    badgeText = '电源总线就绪';
    summary = '电源轨已导通！点击「下一步」插入 LM555。';
  } else if (!rightRailsOk) {
    statusKind = 'warn';
    badgeText = '电源总线未全通';
    summary = '部分窄轨供电未串联或缺少中段跨接线，请检查各层红色/黑色电源总线。';
  }

  function buildCompiledNetlist(analysisObj) {
    const netIdxMap = new Map();
    const netRoots = [];
    for (const root of netHoles.keys()) {
      netIdxMap.set(root, netRoots.length);
      netRoots.push(root);
    }
    const idxOfNet = (net) => (net !== undefined ? (netIdxMap.get(net) ?? -1) : -1);
    const idxOfHole = (hid) => (hid ? idxOfNet(holeNet.get(hid)) : -1);
    const pinIdx = (comp, p) => (comp?.pinMap?.[p] ? idxOfHole(comp.pinMap[p].hole) : -1);

    const pwrMap163 = {
      M_163_SU: analysisObj.pSU,
      M_163_ST: analysisObj.pST,
      B_163_MU: analysisObj.pMU,
      B_163_MT: analysisObj.pMT,
      L_B_163_HU: analysisObj.pHU,
      L_B_163_HT: analysisObj.pHT,
    };
    const pwrMap7400 = {
      M_7400: analysisObj.p7400,
      L_B_7400_A: analysisObj.pL00A,
      L_B_7400_B: analysisObj.pL00B,
    };
    const pwrMap4511 = {
      M_4511_MT: analysisObj.p4511MT,
      M_4511_MU: analysisObj.p4511MU,
      L_M_4511_HT: analysisObj.p4511HT,
      L_M_4511_HU: analysisObj.p4511HU,
    };

    const ic163 = [];
    const ic163Unpowered = [];
    for (const id of ALL_163_IDS) {
      const c = compMap[id];
      if (!c || c.enabled === false) continue;
      const cpIdx = pinIdx(c, 2);
      if (!pwrMap163[id]?.ok) {
        ic163Unpowered.push({ id, cp: cpIdx });
        continue;
      }
      ic163.push({
        id,
        cp: cpIdx,
        nCR: pinIdx(c, 1),
        nLD: pinIdx(c, 9),
        ctp: pinIdx(c, 7),
        ctt: pinIdx(c, 10),
        co: pinIdx(c, 15),
        q0: pinIdx(c, 14),
        q1: pinIdx(c, 13),
        q2: pinIdx(c, 12),
        q3: pinIdx(c, 11),
        d0: pinIdx(c, 3),
        d1: pinIdx(c, 4),
        d2: pinIdx(c, 5),
        d3: pinIdx(c, 6),
      });
    }

    const nandGates = [];
    for (const id of ALL_7400_IDS) {
      if (!pwrMap7400[id]?.ok) continue;
      const c = compMap[id];
      if (!c) continue;
      for (const [pA, pB, pY] of NAND_PIN_GROUPS) {
        nandGates.push(pinIdx(c, pA), pinIdx(c, pB), pinIdx(c, pY));
      }
    }

    const ic4511 = [];
    const segPins = [13, 12, 11, 10, 9, 15, 14];
    for (const decId of ALL_4511_IDS) {
      if (!pwrMap4511[decId]?.ok) continue;
      const dec = compMap[decId];
      if (!dec) continue;
      ic4511.push({
        id: decId,
        nLT: pinIdx(dec, 3),
        nBI: pinIdx(dec, 4),
        le: pinIdx(dec, 5),
        a0: pinIdx(dec, 7),
        a1: pinIdx(dec, 1),
        a2: pinIdx(dec, 2),
        a3: pinIdx(dec, 6),
        segs: segPins.map((p) => pinIdx(dec, p)),
      });
    }

    const disps = ALL_DISP_PAIRS.map(([dispId, , statusKey]) => {
      const disp = compMap[dispId];
      const st = analysisObj[statusKey];
      const enabled = Boolean(disp && disp.enabled !== false && analysisObj.powerOn && !analysisObj.vccGndShort);
      const comOk = Boolean(st && (st.comStatus === 'ok' || st.comStatus === 'no-resistor'));
      const segNets = enabled && comOk ? SEG_ORDER.map((s) => idxOfHole(disp.pinMap[s].hole)) : null;
      return { dispId, enabled, comOk, segNets };
    });

    return {
      numNets: netRoots.length,
      netRoots,
      vccIdx: idxOfNet(vccPostNet),
      gndIdx: idxOfNet(gndPostNet),
      ic555OutIdx:
        analysisObj.icPlaced && analysisObj.hasVccRoute && analysisObj.hasGndRoute && analysisObj.powerOn && !analysisObj.vccGndShort
          ? pinIdx(compMap.IC_555, 3)
          : -1,
      ic163,
      ic163Unpowered,
      nandGates,
      ic4511,
      disps,
      probeIdx: {
        st3y: analysisObj.p7400?.ok ? pinIdx(compMap.M_7400, 8) : -1,
        mt4y: analysisObj.p7400?.ok ? pinIdx(compMap.M_7400, 3) : -1,
        hrM10: idxOfNet(analysisObj.netM10),
        hrM24: idxOfNet(analysisObj.netNotM24),
      },
    };
  }

  const analysisResult = {
    holeNet,
    netHoles,
    compMap,
    vccPostNet,
    gndPostNet,
    vccGndShort,
    railStatus,
    rightRailsOk,
    leftRailsOk,
    lr1BotOk,
    allRailsOk,
    icPlaced,
    pinNets,
    hasVccRoute,
    hasGndRoute,
    resetHigh,
    resetLow,
    thresTrigLinked,
    raComp,
    rbComp,
    capComp,
    capReversed,
    ledStatus,
    canOscillate,
    theory,
    p7400,
    pSU,
    pST,
    pMU,
    pMT,
    p4511MT,
    p4511MU,
    pL00A,
    pL00B,
    pHU,
    pHT,
    p4511HT,
    p4511HU,
    enSU,
    enST,
    enMU,
    enMT,
    ctrl4511MT,
    ctrl4511MU,
    ctrl4511HT,
    ctrl4511HU,
    dispMTStatus,
    dispMUStatus,
    dispHTStatus,
    dispHUStatus,
    minClockSource,
    hourClockSource,
    huCtrlOk,
    htLdOk,
    hourMod10CarryOk,
    hourMod24ResetOk,
    netNotM10,
    netM10,
    netNotM24,
    checks,
    statusKind,
    badgeText,
    summary,
    powerOn,
  };
  analysisResult.compiled = buildCompiledNetlist(analysisResult);
  return analysisResult;
}

// Keep the original samples and timestamps. Eviction normally advances one
// index, instead of shifting every retained sample on each oscillator substep.
class SampleWindow {
  constructor() {
    this.data = [];
    this.start = 0;
  }

  append(point, cutoff) {
    const data = this.data;
    data.push(point);
    while (this.start < data.length - 2 && data[this.start].t < cutoff) this.start++;
    if (this.start >= 256 && this.start * 2 >= data.length) {
      this.data = data.slice(this.start);
      this.start = 0;
    }
  }

  snapshot() {
    return this.data.slice(this.start);
  }
}

/** 双半板混合物理 + 多级异步/同步混合网表仿真器 */
export class SimEngine {
  constructor() {
    this.reset();
  }

  reset() {
    this.vc = 2.0;
    this.flipFlopHigh = false;
    this.vOut = 0;
    this.ledBrightness = 0;
    this.simTime = 0;
    this.lastRisingEdge = null;
    this.lastFallingEdge = null;
    this.measuredPeriod = null;
    this.measuredTH = null;

    this.regs = {
      M_163_SU: 0,
      M_163_ST: 0,
      B_163_MU: 0,
      B_163_MT: 0,
      L_B_163_HU: 0,
      L_B_163_HT: 0,
    };

    this.latches4511 = {
      M_4511_MT: 0,
      M_4511_MU: 0,
      L_M_4511_HT: 0,
      L_M_4511_HU: 0,
    };

    this.netLevels = new Map();
    this._levelsArr = new Int8Array(1024);
    this.prevCp = Object.fromEntries(ALL_163_IDS.map((id) => [id, null]));

    this.dispSegs = {
      DISP_MT: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, dp: 0, lit: false, glyph: ' ', mask: 0 },
      DISP_MU: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, dp: 0, lit: false, glyph: ' ', mask: 0 },
      L_DISP_HT: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, dp: 0, lit: false, glyph: ' ', mask: 0 },
      L_DISP_HU: { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, dp: 0, lit: false, glyph: ' ', mask: 0 },
    };

    this.analogWindow = new SampleWindow();
    this.logicWindow = new SampleWindow();
    this.logicChanges = new SampleWindow();
    this._settled = null;
    this._syncedCircuit = null;
    this._levelsSnapshot = new Int8Array(0);
    this.digitalRevision = (this.digitalRevision ?? -1) + 1;
    this.maxAnalogWindow = 6.5;
    this.maxLogicWindow = 16.0;
  }

  get analogHistory() { return this.analogWindow.snapshot(); }
  get logicHistory() { return this.logicWindow.snapshot(); }

  _evalCombCompiled(c, arr, analysis) {
    arr.fill(-1, 0, c.numNets);
    const { powerOn, vccGndShort } = analysis;
    const { vccIdx, gndIdx, ic555OutIdx, nandGates, ic163 } = c;

    if (powerOn && !vccGndShort) {
      if (vccIdx >= 0) arr[vccIdx] = 1;
      if (gndIdx >= 0) arr[gndIdx] = 0;
    } else if (powerOn && vccGndShort) {
      if (vccIdx >= 0) arr[vccIdx] = 0;
      if (gndIdx >= 0) arr[gndIdx] = 0;
    }

    if (ic555OutIdx >= 0) {
      arr[ic555OutIdx] = this.vOut > 2.5 ? 1 : 0;
    }

    for (let i = 0; i < ic163.length; i++) {
      const s = ic163[i];
      const val = this.regs[s.id];
      if (s.q0 >= 0) arr[s.q0] = val & 1;
      if (s.q1 >= 0) arr[s.q1] = (val >> 1) & 1;
      if (s.q2 >= 0) arr[s.q2] = (val >> 2) & 1;
      if (s.q3 >= 0) arr[s.q3] = (val >> 3) & 1;
    }

    for (let pass = 0; pass < 8; pass++) {
      let changed = false;

      for (let i = 0; i < nandGates.length; i += 3) {
        const ia = nandGates[i];
        const ib = nandGates[i + 1];
        const iy = nandGates[i + 2];
        if (iy >= 0) {
          const a = ia >= 0 && arr[ia] >= 0 ? arr[ia] : 1;
          const b = ib >= 0 && arr[ib] >= 0 ? arr[ib] : 1;
          const v = a === 1 && b === 1 ? 0 : 1;
          if (arr[iy] !== v) {
            arr[iy] = v;
            changed = true;
          }
        }
      }

      for (let i = 0; i < ic163.length; i++) {
        const s = ic163[i];
        if (s.co >= 0) {
          const val = this.regs[s.id];
          const ctt = s.ctt >= 0 && arr[s.ctt] >= 0 ? arr[s.ctt] : 1;
          const v = val === 15 && ctt === 1 ? 1 : 0;
          if (arr[s.co] !== v) {
            arr[s.co] = v;
            changed = true;
          }
        }
      }

      if (!changed) break;
    }
  }

  _syncNetLevelsMap(c, arr) {
    // The set of driven nets is fixed for a compiled circuit. Only voltages
    // on those nets can change until the next wiring/power analysis.
    const roots = c.netRoots;
    if (c !== this._syncedCircuit) {
      this.netLevels.clear();
      this._syncedCircuit = c;
      this._driven = [];
      this._levelsSnapshot = arr.slice(0, c.numNets);
      for (let i = 0; i < c.numNets; i++) {
        if (arr[i] < 0) continue;
        this._driven.push(i);
        this.netLevels.set(roots[i], arr[i]);
      }
    } else {
      for (let k = 0; k < this._driven.length; k++) {
        const i = this._driven[k];
        if (this._levelsSnapshot[i] === arr[i]) continue;
        this._levelsSnapshot[i] = arr[i];
        this.netLevels.set(roots[i], arr[i]);
      }
    }
    this.digitalRevision++;
  }

  setPresetTime(hh, mm, ss = 0) {
    this._settled = null;
    this.regs.L_B_163_HT = Math.floor(hh / 10) % 10;
    this.regs.L_B_163_HU = hh % 10;
    this.regs.B_163_MT = Math.floor(mm / 10) % 10;
    this.regs.B_163_MU = mm % 10;
    this.regs.M_163_ST = Math.floor(ss / 10) % 10;
    this.regs.M_163_SU = ss % 10;
  }

  propagateDigital(analysis, allowEdges = true, updateDisplay = true) {
    const c = analysis.compiled;
    if (this._levelsArr.length < c.numNets) {
      this._levelsArr = new Int8Array(Math.max(c.numNets, this._levelsArr.length * 2));
    }
    const arr = this._levelsArr;
    const { powerOn, vccGndShort } = analysis;
    const { ic163, ic163Unpowered, ic4511, disps } = c;

    this._evalCombCompiled(c, arr, analysis);

    // Do not skip the next delta cycle if a custom feedback circuit hit the
    // wave limit, or if a preset/rewire still needs its first edge evaluation.
    this._settled = null;
    if (allowEdges) {
      for (let i = 0; i < ic163Unpowered.length; i++) {
        this.prevCp[ic163Unpowered[i].id] = null;
      }
      for (let wave = 0; wave < 8; wave++) {
        let nextRegs = null;
        let anyTriggered = false;

        for (let i = 0; i < ic163.length; i++) {
          const s = ic163[i];
          const curCpBit = s.cp >= 0 && arr[s.cp] >= 0 ? arr[s.cp] : 0;
          const prev = this.prevCp[s.id];

          if (prev === null) {
            this.prevCp[s.id] = curCpBit;
            continue;
          }

          if (prev === 0 && curCpBit === 1) {
            if (!anyTriggered) {
              anyTriggered = true;
              nextRegs = { ...this.regs };
            }
            const nCR = s.nCR >= 0 && arr[s.nCR] >= 0 ? arr[s.nCR] : 1;
            const nLD = s.nLD >= 0 && arr[s.nLD] >= 0 ? arr[s.nLD] : 1;
            const ctp = s.ctp >= 0 && arr[s.ctp] >= 0 ? arr[s.ctp] : 1;
            const ctt = s.ctt >= 0 && arr[s.ctt] >= 0 ? arr[s.ctt] : 1;

            if (nCR === 0) {
              nextRegs[s.id] = 0;
            } else if (nLD === 0) {
              const d0 = s.d0 >= 0 && arr[s.d0] >= 0 ? arr[s.d0] : 0;
              const d1 = s.d1 >= 0 && arr[s.d1] >= 0 ? arr[s.d1] : 0;
              const d2 = s.d2 >= 0 && arr[s.d2] >= 0 ? arr[s.d2] : 0;
              const d3 = s.d3 >= 0 && arr[s.d3] >= 0 ? arr[s.d3] : 0;
              nextRegs[s.id] = (d3 << 3) | (d2 << 2) | (d1 << 1) | d0;
            } else if (ctp === 1 && ctt === 1) {
              nextRegs[s.id] = (this.regs[s.id] + 1) & 0xf;
            }
          }
          this.prevCp[s.id] = curCpBit;
        }

        if (!anyTriggered) {
          this._settled = analysis;
          this._settledOut = this.vOut;
          break;
        }
        this.regs = nextRegs;
        this._evalCombCompiled(c, arr, analysis);
      }
    } else {
      for (let i = 0; i < ic163.length; i++) {
        const s = ic163[i];
        this.prevCp[s.id] = s.cp >= 0 && arr[s.cp] >= 0 ? arr[s.cp] : 0;
      }
      for (let i = 0; i < ic163Unpowered.length; i++) {
        const s = ic163Unpowered[i];
        this.prevCp[s.id] = s.cp >= 0 && arr[s.cp] >= 0 ? arr[s.cp] : 0;
      }
    }

    if (!powerOn || vccGndShort) {
      for (const id of ALL_163_IDS) this.regs[id] = 0;
      for (const id of ALL_4511_IDS) this.latches4511[id] = 0;
    }

    // On intermediate substeps decoder outputs are not yet driven. Preserve
    // these probe values even if a user's wire joins a probe to a segment.
    this._rawProbes = this._probeBits(analysis);
    this._displayCurrent = updateDisplay;
    for (let i = 0; i < ic4511.length; i++) {
      const dec = ic4511[i];
      const le = dec.le >= 0 && arr[dec.le] >= 0 ? arr[dec.le] : 0;
      if (le === 0) {
        const a0 = dec.a0 >= 0 && arr[dec.a0] >= 0 ? arr[dec.a0] : 1;
        const a1 = dec.a1 >= 0 && arr[dec.a1] >= 0 ? arr[dec.a1] : 1;
        const a2 = dec.a2 >= 0 && arr[dec.a2] >= 0 ? arr[dec.a2] : 1;
        const a3 = dec.a3 >= 0 && arr[dec.a3] >= 0 ? arr[dec.a3] : 1;
        this.latches4511[dec.id] = (a3 << 3) | (a2 << 2) | (a1 << 1) | a0;
      }
      if (!updateDisplay) continue;

      const nLT = dec.nLT >= 0 && arr[dec.nLT] >= 0 ? arr[dec.nLT] : 1;
      const nBI = dec.nBI >= 0 && arr[dec.nBI] >= 0 ? arr[dec.nBI] : 1;
      let outBits;
      if (nLT === 0) outBits = [1, 1, 1, 1, 1, 1, 1];
      else if (nBI === 0) outBits = [0, 0, 0, 0, 0, 0, 0];
      else outBits = CD4511_TABLE[this.latches4511[dec.id] & 0xf];

      const segs = dec.segs;
      for (let s = 0; s < 7; s++) {
        if (segs[s] >= 0) arr[segs[s]] = outBits[s];
      }
    }

    if (!updateDisplay) return;

    this._syncNetLevelsMap(c, arr);

    for (let i = 0; i < disps.length; i++) {
      const d = disps[i];
      if (!d.enabled || !d.segNets) {
        this.dispSegs[d.dispId] = { a: 0, b: 0, c: 0, d: 0, e: 0, f: 0, g: 0, dp: 0, lit: false, glyph: ' ', mask: 0 };
        continue;
      }
      const sn = d.segNets;
      const a = sn[0] >= 0 && arr[sn[0]] === 1 ? 1 : 0;
      const b = sn[1] >= 0 && arr[sn[1]] === 1 ? 1 : 0;
      const cc = sn[2] >= 0 && arr[sn[2]] === 1 ? 1 : 0;
      const dd = sn[3] >= 0 && arr[sn[3]] === 1 ? 1 : 0;
      const e = sn[4] >= 0 && arr[sn[4]] === 1 ? 1 : 0;
      const f = sn[5] >= 0 && arr[sn[5]] === 1 ? 1 : 0;
      const g = sn[6] >= 0 && arr[sn[6]] === 1 ? 1 : 0;
      const mask = a | (b << 1) | (cc << 2) | (dd << 3) | (e << 4) | (f << 5) | (g << 6);
      if (this.dispSegs[d.dispId].mask === mask) continue;
      this.dispSegs[d.dispId] = {
        a,
        b,
        c: cc,
        d: dd,
        e,
        f,
        g,
        dp: 0,
        lit: mask !== 0,
        glyph: SEG_GLYPH_LUT[mask],
        mask,
      };
    }
  }

  pulseOnce(analysis) {
    if (!analysis.canOscillate) return false;
    this.simTime += 0.5;
    this.vOut = 0;
    this.vc = (1 / 3) * 5;
    this.flipFlopHigh = false;
    this.propagateDigital(analysis, true, false);

    this.simTime += 0.5;
    this.vOut = 5.0;
    this.vc = (2 / 3) * 5 * 0.6;
    this.flipFlopHigh = true;
    this.ledBrightness = analysis.ledStatus === 'ok' || analysis.ledStatus === 'no-resistor' ? 1 : 0;
    this.propagateDigital(analysis, true, true);
    this.recordSample(analysis);
    return true;
  }

  _probeBits(analysis) {
    const arr = this._levelsArr;
    const p = analysis.compiled.probeIdx;
    return (arr[p.st3y] === 1 ? 1 : 0)
      | (arr[p.mt4y] === 1 ? 2 : 0)
      | (arr[p.hrM10] === 1 ? 4 : 0)
      | (!analysis.netNotM24 || arr[p.hrM24] === 1 ? 8 : 0);
  }

  recordSample(analysis, bits = this._probeBits(analysis)) {
    const t = this.simTime;
    this.analogWindow.append({ t, vc: this.vc, vout: this.vOut }, t - this.maxAnalogWindow);
    const regs = this.regs;
    const point = {
      t,
      clk: analysis.icPlaced && this.vOut > 2.5 ? 1 : 0,
      st3y: bits & 1,
      mt4y: (bits >> 1) & 1,
      hrM10: (bits >> 2) & 1,
      hrM24: (bits >> 3) & 1,
      suQ: regs.M_163_SU,
      stQ: regs.M_163_ST,
      muQ: regs.B_163_MU,
      mtQ: regs.B_163_MT,
      huQ: regs.L_B_163_HU,
      htQ: regs.L_B_163_HT,
    };
    const data = this.logicWindow.data;
    const last = data[data.length - 1];
    const cutoff = t - this.maxLogicWindow;
    this.logicWindow.append(point, cutoff);
    if (!last || point.clk !== last.clk || point.st3y !== last.st3y ||
        point.mt4y !== last.mt4y || point.hrM10 !== last.hrM10 ||
        point.hrM24 !== last.hrM24 || point.suQ !== last.suQ ||
        point.stQ !== last.stQ || point.muQ !== last.muQ ||
        point.mtQ !== last.mtQ || point.huQ !== last.huQ || point.htQ !== last.htQ) {
      this.logicChanges.append(point, cutoff);
    }
  }

  // The scope draws horizontal runs between changes. Always keep both real
  // endpoints, including when the first sample in the window is mid-run.
  logicTrace() {
    const { data, start } = this.logicWindow;
    if (data.length - start <= 2) return data.slice(start);
    const first = data[start];
    const last = data[data.length - 1];
    const changes = this.logicChanges;
    const trace = [first];
    for (let i = changes.start; i < changes.data.length; i++) {
      const point = changes.data[i];
      if (point.t > first.t && point.t < last.t) trace.push(point);
    }
    trace.push(last);
    return trace;
  }

  step(dt, analysis) {
    const Vcc = 5.0;
    const clampedDt = Math.min(dt, 4.0);
    const subSteps = Math.max(8, Math.ceil(clampedDt / 0.04));
    const h = clampedDt / subSteps;
    const sampleStride = Math.max(1, Math.floor(subSteps / 6));

    const canOsc = analysis.canOscillate;
    let expChg = 0;
    let expDis = 0;
    if (canOsc) {
      const { Ra, Rb, C } = analysis.theory;
      expChg = Math.exp(-h / ((Ra + Rb) * C));
      expDis = Math.exp(-h / (Rb * C));
    }

    for (let i = 0; i < subSteps; i++) {
      this.simTime += h;

      if (!analysis.powerOn || !analysis.icPlaced || analysis.vccGndShort || !analysis.hasVccRoute || !analysis.hasGndRoute) {
        this.vc *= Math.exp(-h / 0.12);
        this.vOut = 0;
        this.flipFlopHigh = false;
      } else if (analysis.resetLow) {
        this.flipFlopHigh = false;
        this.vOut = 0;
        const rb = analysis.rbComp ? analysis.rbComp.value : 2400;
        const c = analysis.capComp ? analysis.capComp.value : 0.00022;
        this.vc *= Math.exp(-h / Math.max(rb * c, 0.01));
      } else if (analysis.capReversed && analysis.raComp && analysis.rbComp && analysis.capComp) {
        this.flipFlopHigh = true;
        this.vOut = Vcc;
        const vClamp = 0.85;
        this.vc = vClamp - (vClamp - this.vc) * Math.exp(-h / 0.15);
      } else if (canOsc) {
        if (this.flipFlopHigh) {
          this.vc = Vcc - (Vcc - this.vc) * expChg;
          if (this.vc >= (2 / 3) * Vcc) {
            this.vc = (2 / 3) * Vcc;
            this.flipFlopHigh = false;
            this.lastFallingEdge = this.simTime;
            if (this.lastRisingEdge !== null) this.measuredTH = this.simTime - this.lastRisingEdge;
          }
        } else {
          this.vc = this.vc * expDis;
          if (this.vc <= (1 / 3) * Vcc) {
            this.vc = (1 / 3) * Vcc;
            this.flipFlopHigh = true;
            if (this.lastRisingEdge !== null) this.measuredPeriod = this.simTime - this.lastRisingEdge;
            this.lastRisingEdge = this.simTime;
          }
        }
        this.vOut = this.flipFlopHigh ? Vcc : 0;
      } else {
        if (analysis.resetHigh && analysis.raComp && analysis.rbComp && analysis.capComp && !analysis.thresTrigLinked) {
          const capOnPin6 =
            analysis.holeNet.get(analysis.capComp.anode) === analysis.pinNets[6] ||
            analysis.holeNet.get(analysis.capComp.cathode) === analysis.pinNets[6];
          if (capOnPin6) {
            this.flipFlopHigh = true;
            this.vOut = Vcc;
            this.vc = Vcc - (Vcc - this.vc) * Math.exp(-h / ((analysis.raComp.value + analysis.rbComp.value) * analysis.capComp.value));
          } else {
            this.flipFlopHigh = true;
            this.vOut = Vcc;
            this.vc *= Math.exp(-h / 0.15);
          }
        } else {
          this.vc *= Math.exp(-h / 0.25);
          this.vOut = 0;
        }
      }

      const isLast = i === subSteps - 1;
      // Keep every analog integration step. The 555 output is the only
      // changing digital input between user edits and counter presets.
      if (this._settled !== analysis || this._settledOut !== this.vOut ||
          (isLast && !this._displayCurrent)) {
        this.propagateDigital(analysis, true, isLast);
      }

      if (i % sampleStride === 0 || isLast) {
        this.recordSample(analysis, isLast ? this._probeBits(analysis) : this._rawProbes);
      }
    }

    if (this.vOut > 2.5 && (analysis.ledStatus === 'ok' || analysis.ledStatus === 'no-resistor')) {
      this.ledBrightness = 1;
    } else {
      this.ledBrightness = 0;
    }
  }
}
