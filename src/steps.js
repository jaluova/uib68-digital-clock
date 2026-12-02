/**
 * 数字电子钟 · 24H 基础版 —— 7 模块 30 步分步搭建、14 颗芯片与 289 条标准跳线
 * 拓扑特点（居中四联 HH:MM 表盘 + R1B 顶轨小时总线 + 右底 555 秒源）：
 * - 供电总线：POST-GND/V1 接入 L-R2，经左/右中段桥、中缝 6 条电源桥与右缘 61/62 列竖线打通全板 R2/R3/R4
 * - 跨板小时时钟：右中 74LS00 门1 输出 1/3600Hz 经 31 列上送顶部窄轨 R1B，跨中缝直抵左板 L-R1B 下行驱动时计数器
 * - Modules 1~4 (右板 Steps 1~18): LM555 (右底 B55~58) -> 秒 Mod-60 (右顶 T35~56 + 右中 7400 门4/3) -> 分 Mod-60 (右底 B24~44 + 7400 门2/1) -> 分显示 (中缝右侧 T10~14 / T24~28)
 * - Modules 5~7 (左板 Steps 19~30): 跨板过桥 -> 时 Mod-24 (左底 门A/B 6~22 + HT/HU 35~54) -> 时显示 (居中 T42~46 / T54~58) & 全钟联调
 */

export const MODULES = [
  { id: 1, title: '1 · LM555 秒源', range: [1, 4], color: '#f59e0b' },
  { id: 2, title: '2 · 秒 Mod-60', range: [5, 9], color: '#38bdf8' },
  { id: 3, title: '3 · 分 Mod-60', range: [10, 13], color: '#a855f7' },
  { id: 4, title: '4 · 分显示', range: [14, 18], color: '#22c55e' },
  { id: 5, title: '5 · 跨板过桥', range: [19, 20], color: '#06b6d4' },
  { id: 6, title: '6 · 时 Mod-24', range: [21, 25], color: '#ec4899' },
  { id: 7, title: '7 · 时显&联调', range: [26, 30], color: '#eab308' },
];

function make163PinMap(strip, startCol, extraLabel = '') {
  const namesTop = ['VCC', 'CO', 'Q0', 'Q1', 'Q2', 'Q3', 'CTT', '/LD']; // pins 16..9
  const namesBot = ['/CR', 'CP', 'D0', 'D1', 'D2', 'D3', 'CTP', 'GND']; // pins 1..8
  const descTop = [
    '+5V 电源正极',
    '进位输出 (1111且CTT=1时为1)',
    '输出端 Q0 (LSB)',
    '输出端 Q1',
    '输出端 Q2',
    '输出端 Q3 (MSB)',
    `工作状态控制端 CTT${extraLabel}`,
    '同步并行置数端 /LD (低有效)',
  ];
  const descBot = [
    '同步清零端 /CR (低电平有效)',
    '时钟上升沿触发输入 CP',
    '并行数据输入 D0',
    '并行数据输入 D1',
    '并行数据输入 D2',
    '并行数据输入 D3',
    `工作状态控制端 CTP${extraLabel}`,
    '电源地 GND (0V)',
  ];
  const pinMap = {};
  for (let i = 0; i < 8; i++) {
    pinMap[i + 1] = { hole: `${strip}-F${startCol + i}`, name: namesBot[i], desc: descBot[i] };
    pinMap[16 - i] = { hole: `${strip}-E${startCol + i}`, name: namesTop[i], desc: descTop[i] };
  }
  return pinMap;
}

function make4511PinMap(strip, startCol) {
  const namesTop = ['VDD', 'Yf', 'Yg', 'Ya', 'Yb', 'Yc', 'Yd', 'Ye']; // pins 16..9
  const namesBot = ['A1', 'A2', '/LT', '/BI', 'LE', 'A3', 'A0', 'VSS']; // pins 1..8
  const descTop = [
    '+5V 电源正极',
    'f 段驱动输出',
    'g 段驱动输出',
    'a 段驱动输出',
    'b 段驱动输出',
    'c 段驱动输出',
    'd 段驱动输出',
    'e 段驱动输出',
  ];
  const descBot = [
    'BCD 输入 A1 (接 Q1)',
    'BCD 输入 A2 (接 Q2)',
    '灯测试端 /LT (正常接1)',
    '消隐控制 /BI (正常接1)',
    '锁存控制 LE (正常接0)',
    'BCD 输入 A3 (MSB, 接 Q3)',
    'BCD 输入 A0 (LSB, 接 Q0)',
    '电源地 VSS (0V)',
  ];
  const pinMap = {};
  for (let i = 0; i < 8; i++) {
    pinMap[i + 1] = { hole: `${strip}-F${startCol + i}`, name: namesBot[i], desc: descBot[i] };
    pinMap[16 - i] = { hole: `${strip}-E${startCol + i}`, name: namesTop[i], desc: descTop[i] };
  }
  return pinMap;
}

function make7400PinMap(strip, startCol, gateDescs) {
  const namesTop = ['VCC', '4B', '4A', '4Y', '3B', '3A', '3Y']; // pins 14..8
  const namesBot = ['1A', '1B', '1Y', '2A', '2B', '2Y', 'GND']; // pins 1..7
  const pinMap = {};
  for (let i = 0; i < 7; i++) {
    pinMap[i + 1] = { hole: `${strip}-F${startCol + i}`, name: namesBot[i], desc: gateDescs.bot[i] };
    pinMap[14 - i] = { hole: `${strip}-E${startCol + i}`, name: namesTop[i], desc: gateDescs.top[i] };
  }
  return pinMap;
}

function make7SegPinMap(strip, startCol) {
  return {
    g: { hole: `${strip}-E${startCol}` },
    f: { hole: `${strip}-E${startCol + 1}` },
    comTop: { hole: `${strip}-E${startCol + 2}` },
    a: { hole: `${strip}-E${startCol + 3}` },
    b: { hole: `${strip}-E${startCol + 4}` },
    e: { hole: `${strip}-G${startCol}` },
    d: { hole: `${strip}-G${startCol + 1}` },
    comBot: { hole: `${strip}-G${startCol + 2}` },
    c: { hole: `${strip}-G${startCol + 3}` },
    dp: { hole: `${strip}-G${startCol + 4}` },
  };
}

export const INITIAL_COMPONENTS = [
  // ========== 右半板：模块 1 LM555 秒源 (移至右底 B 55~58 列) ==========
  {
    id: 'IC_555',
    kind: 'ic',
    chipType: 'LM555',
    name: 'LM555',
    subtitle: '右底 · 1Hz 标准秒脉冲定时器 (B55~58)',
    pins: 8,
    strip: 'B',
    boardHalf: 'R',
    notch: 'left',
    startCol: 55,
    step: 2,
    module: 1,
    pinMap: {
      1: { hole: 'B-F55', name: 'GND', desc: '电源地 (0V)' },
      2: { hole: 'B-F56', name: 'TRIG', desc: '触发端 (< 1/3 Vcc 置位)' },
      3: { hole: 'B-F57', name: 'OUT', desc: '1Hz 脉冲输出端' },
      4: { hole: 'B-F58', name: '/RESET', desc: '复位端（工作时须接 +5V）' },
      5: { hole: 'B-E58', name: 'CTRL', desc: '控制电压（悬空）' },
      6: { hole: 'B-E57', name: 'THRES', desc: '阈值端 (> 2/3 Vcc 复位)' },
      7: { hole: 'B-E56', name: 'DISCH', desc: '集电极开路放电端' },
      8: { hole: 'B-E55', name: 'VCC', desc: '电源正极 (+5V)' },
    },
  },
  {
    id: 'R_A',
    kind: 'resistor',
    name: 'RA',
    label: '1.5kΩ',
    value: 1500,
    bands: ['#8b4513', '#16a34a', '#dc2626', '#eab308'],
    from: 'B-B53',
    to: 'B-B56',
    step: 3,
    module: 1,
    desc: '充电电阻 RA = 1.5kΩ (棕绿红金)：B-B53 (+5V) → B-B56 (DISCH)',
  },
  {
    id: 'R_B',
    kind: 'resistor',
    name: 'RB',
    label: '2.4kΩ',
    value: 2400,
    bands: ['#dc2626', '#facc15', '#dc2626', '#eab308'],
    from: 'B-C56',
    to: 'B-B57',
    step: 3,
    module: 1,
    desc: '充放电电阻 RB = 2.4kΩ (红黄红金)：B-C56 (DISCH) → B-B57 (THRES)',
  },
  {
    id: 'C_TIMING',
    kind: 'capacitor',
    name: 'C',
    label: '220μF',
    value: 0.00022,
    polarized: true,
    cathode: 'B-I55',
    anode: 'B-I56',
    step: 3,
    module: 1,
    desc: '电解电容 220μF：白条负极(-)插 B-I55，正极(+)插 B-I56',
  },
  {
    id: 'R_LED',
    kind: 'resistor',
    name: 'R_LED',
    label: '560Ω',
    value: 560,
    bands: ['#16a34a', '#2563eb', '#8b4513', '#eab308'],
    from: 'B-G57',
    to: 'B-G53',
    step: 4,
    module: 1,
    desc: '秒闪 LED 限流电阻 560Ω：B-G57 → B-G53',
  },
  {
    id: 'LED_SEC',
    kind: 'led',
    name: '秒闪 LED',
    color: 'red',
    anode: 'B-H53',
    cathode: 'R4T-9-2',
    step: 4,
    module: 1,
    desc: '红色 1Hz 指示 LED：(+) B-H53，(-) R4T-9-2 (GND)',
  },

  // ========== 右半板：模块 2 秒 Mod-60 (秒十/个位于右顶 T 35~56，74LS00 于右中 M 42~48) ==========
  {
    id: 'M_7400',
    kind: 'ic',
    chipType: '74LS00',
    name: '74LS00',
    subtitle: '右中四与非门 (门4/3服务右顶秒 · 门2/1服务右底分)',
    pins: 14,
    strip: 'M',
    boardHalf: 'R',
    notch: 'left',
    startCol: 42,
    step: 5,
    module: 2,
    pinMap: make7400PinMap('M', 42, {
      top: ['+5V 电源正极', '门4 4B (秒个 Q3)', '门4 4A (秒个 Q0)', '门4 4Y (秒十位 CP)', '门3 3B (秒十 Q0)', '门3 3A (秒十 Q2)', '门3 3Y (秒进位 1/60Hz)'],
      bot: ['门1 1A (分十 Q0)', '门1 1B (分十 Q2)', '门1 1Y (小时进位 1/3600Hz)', '门2 2A (分个 Q0)', '门2 2B (分个 Q3)', '门2 2Y (分十位 CP)', '电源地 GND (0V)'],
    }),
  },
  {
    id: 'M_163_ST',
    kind: 'ic',
    chipType: '74LS163',
    name: '74LS163',
    labelTag: '秒十位(M6)',
    subtitle: '右顶 · 秒十位 模6 计数器 (T35~42)',
    pins: 16,
    strip: 'T',
    boardHalf: 'R',
    notch: 'left',
    startCol: 35,
    step: 5,
    module: 2,
    pinMap: make163PinMap('T', 35),
  },
  {
    id: 'M_163_SU',
    kind: 'ic',
    chipType: '74LS163',
    name: '74LS163',
    labelTag: '秒个位(M10)',
    subtitle: '右顶 · 秒个位 模10 计数器 (T49~56)',
    pins: 16,
    strip: 'T',
    boardHalf: 'R',
    notch: 'left',
    startCol: 49,
    step: 5,
    module: 2,
    pinMap: make163PinMap('T', 49),
  },

  // ========== 右半板：模块 3 分 Mod-60 (右底居中 B 24~31 / 37~44) ==========
  {
    id: 'B_163_MT',
    kind: 'ic',
    chipType: '74LS163',
    name: '74LS163',
    labelTag: '分十位(M6)',
    subtitle: '右底 · 分十位 模6 计数器 (B24~31)',
    pins: 16,
    strip: 'B',
    boardHalf: 'R',
    notch: 'left',
    startCol: 24,
    step: 10,
    module: 3,
    pinMap: make163PinMap('B', 24),
  },
  {
    id: 'B_163_MU',
    kind: 'ic',
    chipType: '74LS163',
    name: '74LS163',
    labelTag: '分个位(M10)',
    subtitle: '右底 · 分个位 模10 计数器 (B37~44)',
    pins: 16,
    strip: 'B',
    boardHalf: 'R',
    notch: 'left',
    startCol: 37,
    step: 10,
    module: 3,
    pinMap: make163PinMap('B', 37),
  },

  // ========== 右半板：模块 4 分 CD4511 + 居中右侧分位数码管 ==========
  {
    id: 'M_4511_MT',
    kind: 'ic',
    chipType: 'CD4511',
    name: 'CD4511',
    labelTag: '分十位译码',
    subtitle: '右中 · 分十位 BCD→7段译码器 (M3~10)',
    pins: 16,
    strip: 'M',
    boardHalf: 'R',
    notch: 'left',
    startCol: 3,
    step: 14,
    module: 4,
    pinMap: make4511PinMap('M', 3),
  },
  {
    id: 'M_4511_MU',
    kind: 'ic',
    chipType: 'CD4511',
    name: 'CD4511',
    labelTag: '分个位译码',
    subtitle: '右中 · 分个位 BCD→7段译码器 (M16~23)',
    pins: 16,
    strip: 'M',
    boardHalf: 'R',
    notch: 'left',
    startCol: 16,
    step: 14,
    module: 4,
    pinMap: make4511PinMap('M', 16),
  },
  {
    id: 'DISP_MT',
    kind: 'seg7',
    name: '分十位数码管',
    shortTag: '分十',
    strip: 'T',
    boardHalf: 'R',
    startCol: 10,
    step: 16,
    module: 4,
    pinMap: make7SegPinMap('T', 10),
  },
  {
    id: 'DISP_MU',
    kind: 'seg7',
    name: '分个位数码管',
    shortTag: '分个',
    strip: 'T',
    boardHalf: 'R',
    startCol: 24,
    step: 16,
    module: 4,
    pinMap: make7SegPinMap('T', 24),
  },
  {
    id: 'R_SEG_MT',
    kind: 'resistor',
    name: '560Ω(分十)',
    label: '560Ω',
    value: 560,
    bands: ['#16a34a', '#2563eb', '#8b4513', '#eab308'],
    from: 'T-H12',
    to: 'R2T-2-4',
    step: 16,
    module: 4,
    desc: '分十位公共阴极限流电阻 560Ω：T-H12 (com) → R2T-2-4 (GND)',
  },
  {
    id: 'R_SEG_MU',
    kind: 'resistor',
    name: '560Ω(分个)',
    label: '560Ω',
    value: 560,
    bands: ['#16a34a', '#2563eb', '#8b4513', '#eab308'],
    from: 'T-H26',
    to: 'R2T-5-1',
    step: 16,
    module: 4,
    desc: '分个位公共阴极限流电阻 560Ω：T-H26 (com) → R2T-5-1 (GND)',
  },

  // ========== 左半板：模块 6 时同步 Mod-24 (门A/B 在左 6~22，HT/HU 居中 35~54) ==========
  {
    id: 'L_B_7400_A',
    kind: 'ic',
    chipType: '74LS00',
    name: '74LS00',
    labelTag: '门A(M24)',
    subtitle: '左底 · 74LS00_A (6~12列：门3反相 Q0·Q1，门2出 ~M24 同步清零)',
    pins: 14,
    strip: 'L-B',
    boardHalf: 'L',
    notch: 'left',
    startCol: 6,
    step: 21,
    module: 6,
    pinMap: make7400PinMap('L-B', 6, {
      top: ['+5V 电源正极', '门4 4B (空)', '门4 4A (空)', '门4 4Y (空)', '门3 3B (反相)', '门3 3A (接 4Y)', '门3 3Y (HU.Q0·Q1)'],
      bot: ['门1 1A (空)', '门1 1B (空)', '门1 1Y (空)', '门2 2A (HT.Q1)', '门2 2B (HU.Q0·Q1)', '门2 2Y (~M24→HT/CR&HU/LD)', '电源地 GND (0V)'],
    }),
  },
  {
    id: 'L_B_7400_B',
    kind: 'ic',
    chipType: '74LS00',
    name: '74LS00',
    labelTag: '门B(M10/24)',
    subtitle: '左底 · 74LS00_B (16~22列：门3/2处理模10进位，门4检测 HU.Q0·Q1)',
    pins: 14,
    strip: 'L-B',
    boardHalf: 'L',
    notch: 'left',
    startCol: 16,
    step: 21,
    module: 6,
    pinMap: make7400PinMap('L-B', 16, {
      top: ['+5V 电源正极', '门4 4B (HU.Q1)', '门4 4A (HU.Q0)', '门4 4Y (~(Q0·Q1))', '门3 3B (HU.Q3)', '门3 3A (HU.Q0)', '门3 3Y (~M10→HU/CR)'],
      bot: ['门1 1A (空)', '门1 1B (空)', '门1 1Y (空)', '门2 2A (反相)', '门2 2B (接 3Y)', '门2 2Y (M10→HT.CTP/CTT)', '电源地 GND (0V)'],
    }),
  },
  {
    id: 'L_B_163_HT',
    kind: 'ic',
    chipType: '74LS163',
    name: '74LS163',
    labelTag: '时十位(M24)',
    subtitle: '左底 · 时十位 (35~42列，同期计数，仅 HU==9 时使能)',
    pins: 16,
    strip: 'L-B',
    boardHalf: 'L',
    notch: 'left',
    startCol: 35,
    step: 21,
    module: 6,
    pinMap: make163PinMap('L-B', 35, ' (接 HU.Q0·Q3)'),
  },
  {
    id: 'L_B_163_HU',
    kind: 'ic',
    chipType: '74LS163',
    name: '74LS163',
    labelTag: '时个位(M24)',
    subtitle: '左底 · 时个位 (47~54列，D0~D3=0，23点由 /LD 同步归零)',
    pins: 16,
    strip: 'L-B',
    boardHalf: 'L',
    notch: 'left',
    startCol: 47,
    step: 21,
    module: 6,
    pinMap: make163PinMap('L-B', 47, ' (常1使能)'),
  },

  // ========== 左半板：模块 7 时 CD4511 + 居中左侧时位数码管 ==========
  {
    id: 'L_M_4511_HT',
    kind: 'ic',
    chipType: 'CD4511',
    name: 'CD4511',
    labelTag: '时十位译码',
    subtitle: '左中 · 时十位 BCD→7段译码器 (35~42列)',
    pins: 16,
    strip: 'L-M',
    boardHalf: 'L',
    notch: 'left',
    startCol: 35,
    step: 26,
    module: 7,
    pinMap: make4511PinMap('L-M', 35),
  },
  {
    id: 'L_M_4511_HU',
    kind: 'ic',
    chipType: 'CD4511',
    name: 'CD4511',
    labelTag: '时个位译码',
    subtitle: '左中 · 时个位 BCD→7段译码器 (47~54列)',
    pins: 16,
    strip: 'L-M',
    boardHalf: 'L',
    notch: 'left',
    startCol: 47,
    step: 26,
    module: 7,
    pinMap: make4511PinMap('L-M', 47),
  },
  {
    id: 'L_DISP_HT',
    kind: 'seg7',
    name: '时十位数码管',
    shortTag: '时十',
    strip: 'L-T',
    boardHalf: 'L',
    startCol: 42,
    step: 28,
    module: 7,
    pinMap: make7SegPinMap('L-T', 42),
  },
  {
    id: 'L_DISP_HU',
    kind: 'seg7',
    name: '时个位数码管',
    shortTag: '时个',
    strip: 'L-T',
    boardHalf: 'L',
    startCol: 54,
    step: 28,
    module: 7,
    pinMap: make7SegPinMap('L-T', 54),
  },
  {
    id: 'L_R_SEG_HT',
    kind: 'resistor',
    name: '560Ω(时十)',
    label: '560Ω',
    value: 560,
    bands: ['#16a34a', '#2563eb', '#8b4513', '#eab308'],
    from: 'L-T-H44',
    to: 'L-R2T-7-5',
    step: 28,
    module: 7,
    desc: '时十位公共阴极限流电阻 560Ω：L-T-H44 (com) → L-R2T-7-5 (GND)',
  },
  {
    id: 'L_R_SEG_HU',
    kind: 'resistor',
    name: '560Ω(时个)',
    label: '560Ω',
    value: 560,
    bands: ['#16a34a', '#2563eb', '#8b4513', '#eab308'],
    from: 'L-T-H56',
    to: 'L-R2T-9-5',
    step: 28,
    module: 7,
    desc: '时个位公共阴极限流电阻 560Ω：L-T-H56 (com) → L-R2T-9-5 (GND)',
  },

];

export const STANDARD_WIRES = [
  // ========== Step 1: 供电引入 + 左/右中段桥 + 中缝 6 条电源桥 + 右缘 60/62 竖向串联 ==========
  { id: 'W_POST_GND', from: 'POST-GND', to: 'L-R2T-1-1', color: '#1e293b', signal: 'GND 垂直入左 R2T', step: 1, desc: '黑线：实验台 GND (3列) 直入 L-R2T-1-1 (0V)' },
  { id: 'W_POST_V1', from: 'POST-V1', to: 'L-R2B-1-5', color: '#dc2626', signal: '+5V 垂直入左 R2B', step: 1, desc: '红线：实验台 V1 (7列) 直入 L-R2B-1-5 (+5V)' },

  // 左半板中段过桥 (L-R2/R3/R4 均为 0=GND / 1=+5V)
  { id: 'W_L_BR_R2_GND', from: 'L-R2T-5-4', to: 'L-R2T-6-1', color: '#1e293b', signal: '左 R2 GND 跨接', step: 1, arc: -8, desc: '左 R2 上行中段桥接 GND (G5↔G6)' },
  { id: 'W_L_BR_R2_VCC', from: 'L-R2B-5-5', to: 'L-R2B-6-1', color: '#dc2626', signal: '左 R2 +5V 跨接', step: 1, arc: 8, desc: '左 R2 下行中段桥接 +5V (G5↔G6)' },
  { id: 'W_L_BR_R3_GND', from: 'L-R3T-5-5', to: 'L-R3T-6-1', color: '#1e293b', signal: '左 R3 GND 跨接', step: 1, arc: -8, desc: '左 R3 上行中段桥接 GND (G5↔G6)' },
  { id: 'W_L_BR_R3_VCC', from: 'L-R3B-5-5', to: 'L-R3B-6-1', color: '#dc2626', signal: '左 R3 +5V 跨接', step: 1, arc: 8, desc: '左 R3 下行中段桥接 +5V (G5↔G6)' },
  { id: 'W_L_BR_R4_GND', from: 'L-R4T-5-5', to: 'L-R4T-6-1', color: '#1e293b', signal: '左 R4 GND 跨接', step: 1, arc: -8, desc: '左 R4 上行中段桥接 GND (G5↔G6)' },
  { id: 'W_L_BR_R4_VCC', from: 'L-R4B-5-5', to: 'L-R4B-6-2', color: '#dc2626', signal: '左 R4 +5V 跨接', step: 1, arc: 8, desc: '左 R4 下行中段桥接 +5V (G5↔G6)' },

  // 中缝 6 条干净水平电源短桥 (L 62列 <-> R 3/4列)
  { id: 'W_XBR_R2_GND', from: 'L-R2T-10-5', to: 'R2T-1-1', color: '#1e293b', signal: '跨板 R2T GND', step: 1, desc: '中缝水平短桥：L-R2T-10-5 (62列) ↔ R2T-1-1 (3列)' },
  { id: 'W_XBR_R2_VCC', from: 'L-R2B-10-5', to: 'R2B-1-2', color: '#dc2626', signal: '跨板 R2B +5V', step: 1, desc: '中缝水平短桥：L-R2B-10-5 (62列) ↔ R2B-1-2 (4列)' },
  { id: 'W_XBR_R3_GND', from: 'L-R3T-10-5', to: 'R3T-1-1', color: '#1e293b', signal: '跨板 R3T GND', step: 1, desc: '中缝水平短桥：L-R3T-10-5 (62列) ↔ R3T-1-1 (3列)' },
  { id: 'W_XBR_R3_VCC', from: 'L-R3B-10-5', to: 'R3B-1-1', color: '#dc2626', signal: '跨板 R3B +5V', step: 1, desc: '中缝水平短桥：L-R3B-10-5 (62列) ↔ R3B-1-1 (3列)' },
  { id: 'W_XBR_R4_GND', from: 'L-R4T-10-5', to: 'R4T-1-1', color: '#1e293b', signal: '跨板 R4T GND', step: 1, desc: '中缝水平短桥：L-R4T-10-5 (62列) ↔ R4T-1-1 (3列)' },
  { id: 'W_XBR_R4_VCC', from: 'L-R4B-10-5', to: 'R4B-1-1', color: '#dc2626', signal: '跨板 R4B +5V', step: 1, desc: '中缝水平短桥：L-R4B-10-5 (62列) ↔ R4B-1-1 (3列)' },

  // 右半板中段过桥 + 右缘 60/61/62 列垂直串联
  { id: 'W_BR_R2_GND', from: 'R2T-5-5', to: 'R2T-6-1', color: '#1e293b', signal: '右 R2 GND 跨接', step: 1, arc: -8, desc: '右 R2 上行中段桥接 GND (G5↔G6)' },
  { id: 'W_BR_R2_VCC', from: 'R2B-5-5', to: 'R2B-6-2', color: '#dc2626', signal: '右 R2 +5V 跨接', step: 1, arc: 8, desc: '右 R2 下行中段桥接 +5V (G5↔G6)' },
  { id: 'W_BR_R3_GND', from: 'R3T-5-5', to: 'R3T-6-1', color: '#1e293b', signal: '右 R3 GND 跨接', step: 1, arc: -8, desc: '右 R3 上行中段桥接 GND (G5↔G6)' },
  { id: 'W_BR_R3_VCC', from: 'R3B-5-3', to: 'R3B-6-1', color: '#dc2626', signal: '右 R3 +5V 跨接', step: 1, arc: 8, desc: '右 R3 下行中段桥接 +5V (G5↔G6)' },
  { id: 'W_BR_R4_GND', from: 'R4T-5-4', to: 'R4T-6-1', color: '#1e293b', signal: '右 R4 GND 跨接', step: 1, arc: -8, desc: '右 R4 上行中段桥接 GND (G5↔G6)' },
  { id: 'W_BR_R4_VCC', from: 'R4B-5-5', to: 'R4B-6-1', color: '#dc2626', signal: '右 R4 +5V 跨接', step: 1, arc: 8, desc: '右 R4 下行中段桥接 +5V (G5↔G6)' },

  { id: 'W_R_CHAIN_R2_R3_GND', from: 'R2T-10-5', to: 'R3T-10-5', color: '#1e293b', signal: '右缘 R2↔R3 GND', step: 1, desc: '右缘第 62 列竖线：R2T-10-5 ↔ R3T-10-5 (GND)' },
  { id: 'W_R_CHAIN_R3_R4_GND', from: 'R3T-10-4', to: 'R4T-10-4', color: '#1e293b', signal: '右缘 R3↔R4 GND', step: 1, desc: '右缘第 61 列竖线：R3T-10-4 ↔ R4T-10-4 (GND)' },
  { id: 'W_R_CHAIN_R2_R3_VCC', from: 'R2B-10-3', to: 'R3B-10-3', color: '#dc2626', signal: '右缘 R2↔R3 +5V', step: 1, desc: '右缘第 60 列竖线：R2B-10-3 ↔ R3B-10-3 (+5V)' },
  { id: 'W_R_CHAIN_R3_R4_VCC', from: 'R3B-10-2', to: 'R4B-10-2', color: '#dc2626', signal: '右缘 R3↔R4 +5V', step: 1, desc: '右缘第 59 列竖线：R3B-10-2 ↔ R4B-10-2 (+5V)' },

  // ========== Step 2~4: LM555 (右底 B55~58) ==========
  { id: 'W_VCC_RISER', from: 'R3B-9-2', to: 'B-A53', color: '#dc2626', signal: '555 +5V 引下线', step: 2, desc: '竖线：R3B G9-2 (+5V) → B-A53' },
  { id: 'W_PIN8_VCC', from: 'B-A55', to: 'R3B-9-4', color: '#dc2626', signal: '555 Pin8 VCC', step: 2, desc: '竖线：B-A55 (Pin 8 VCC) → R3B-9-4 (+5V)' },
  { id: 'W_PIN1_GND', from: 'B-H55', to: 'R4T-9-4', color: '#1e293b', signal: '555 Pin1 GND', step: 2, desc: '竖线：B-H55 (Pin 1) → R4T-9-4 (GND)' },
  { id: 'W_PIN4_RST', from: 'B-J58', to: 'R4B-10-1', color: '#dc2626', signal: '555 Pin4 /RESET', step: 2, desc: '竖线：B-J58 (/RESET) → R4B-10-1 (+5V)' },
  { id: 'W_THRES_OUT', from: 'B-D57', to: 'B-D59', color: '#dc2626', signal: 'THRES-TRIG(上)', step: 2, desc: 'B-D57 (Pin 6) → B-D59' },
  { id: 'W_THRES_CROSS', from: 'B-E59', to: 'B-F59', color: '#dc2626', signal: 'THRES-TRIG(跨槽)', step: 2, desc: 'B-E59 → B-F59' },
  { id: 'W_TRIG_BACK', from: 'B-H59', to: 'B-H56', color: '#dc2626', signal: 'THRES-TRIG(下)', step: 2, desc: 'B-H59 → B-H56 (Pin 2 TRIG)' },

  // ========== Step 5~8: 秒 Mod-60 (右顶 T35~42 / T49~56 + 右中 74LS00 M42~48) ==========
  { id: 'W_7400_VCC', from: 'M-A42', to: 'R2B-7-3', color: '#dc2626', signal: '右 74LS00 VCC', step: 5, desc: 'M-A42 (Pin 14) → R2B +5V' },
  { id: 'W_7400_GND', from: 'M-J48', to: 'R3T-8-3', color: '#1e293b', signal: '右 74LS00 GND', step: 5, desc: 'M-J48 (Pin 7) → R3T GND' },

  { id: 'W_ST_VCC_H', from: 'T-D35', to: 'T-D34', color: '#dc2626', signal: '秒十 VCC → 34 列', step: 5, desc: 'T-D35 (Pin 16) → T-D34' },
  { id: 'W_ST_VCC_X', from: 'T-E34', to: 'T-F34', color: '#dc2626', signal: '34 列跨凹槽', step: 5, desc: 'T-E34 ↔ T-F34' },
  { id: 'W_ST_VCC', from: 'T-J34', to: 'R2B-6-1', color: '#dc2626', signal: '秒十位 VCC', step: 5, desc: 'T-J34 → R2B-6-1 (+5V)' },
  { id: 'W_ST_GND', from: 'T-J42', to: 'R2T-7-3', color: '#1e293b', signal: '秒十位 GND', step: 5, desc: '秒十位 163 Pin 8 → R2T-7-3 (GND)' },

  { id: 'W_SU_VCC_H', from: 'T-D49', to: 'T-D48', color: '#dc2626', signal: '秒个 VCC → 48 列', step: 5, desc: 'T-D49 (Pin 16) → T-D48' },
  { id: 'W_SU_VCC_X', from: 'T-E48', to: 'T-F48', color: '#dc2626', signal: '48 列跨凹槽', step: 5, desc: 'T-E48 ↔ T-F48' },
  { id: 'W_SU_VCC', from: 'T-J48', to: 'R2B-8-3', color: '#dc2626', signal: '秒个位 VCC', step: 5, desc: 'T-J48 → R2B-8-3 (+5V)' },
  { id: 'W_SU_GND', from: 'T-J56', to: 'R2T-9-5', color: '#1e293b', signal: '秒个位 GND', step: 5, desc: '秒个位 163 Pin 8 → R2T-9-5 (GND)' },

  // Step 6: 秒计数器控制端 (+5V)
  { id: 'W_ST_CTP', from: 'T-J41', to: 'R2B-7-2', color: '#dc2626', signal: '秒十位 CTP=1', step: 6, desc: '秒十位 Pin 7 (CTP) → R2B +5V' },
  { id: 'W_ST_CTT_H', from: 'T-D41', to: 'T-D43', color: '#dc2626', signal: '秒十 CTT → 43 列', step: 6, desc: 'T-D41 (CTT) → T-D43' },
  { id: 'W_ST_LD_H', from: 'T-C42', to: 'T-C43', color: '#dc2626', signal: '秒十 /LD → 43 列', step: 6, desc: 'T-C42 (/LD) 并入 43 列' },
  { id: 'W_ST_CTRL_X', from: 'T-E43', to: 'T-F43', color: '#dc2626', signal: '43 列跨凹槽', step: 6, desc: 'T-E43 ↔ T-F43' },
  { id: 'W_ST_CTRL_VCC', from: 'T-J43', to: 'R2B-7-4', color: '#dc2626', signal: '秒十 CTT,/LD = +5V', step: 6, desc: 'T-J43 → R2B-7-4 (+5V)' },

  { id: 'W_SU_CTP', from: 'T-J55', to: 'R2B-9-4', color: '#dc2626', signal: '秒个位 CTP=1', step: 6, desc: '秒个位 Pin 7 (CTP) → R2B +5V' },
  { id: 'W_SU_CTT_H', from: 'T-D55', to: 'T-D58', color: '#dc2626', signal: '秒个 CTT → 58 列', step: 6, desc: 'T-D55 (CTT) → T-D58' },
  { id: 'W_SU_LD_H', from: 'T-C56', to: 'T-C58', color: '#dc2626', signal: '秒个 /LD → 58 列', step: 6, desc: 'T-C56 (/LD) 并入 58 列' },
  { id: 'W_SU_CTRL_X', from: 'T-E58', to: 'T-F58', color: '#dc2626', signal: '58 列跨凹槽', step: 6, desc: 'T-E58 ↔ T-F58' },
  { id: 'W_SU_CTRL_VCC', from: 'T-J58', to: 'R2B-10-1', color: '#dc2626', signal: '秒个 CTT,/LD = +5V', step: 6, desc: 'T-J58 → R2B-10-1 (+5V)' },

  // Step 7: 1Hz 沿64列上传右顶 -> 秒个位 CP；门4 (12,13->11) 实现秒 Mod-10
  { id: 'W_CLK_B_OUT', from: 'B-J57', to: 'B-J64', color: '#2563eb', signal: '1Hz 引出右缘 64 列', step: 7, desc: '555 Pin 3 OUT (B-J57) → B-J64' },
  { id: 'W_CLK_B_X', from: 'B-E64', to: 'B-F64', color: '#2563eb', signal: '1Hz 跨底凹槽', step: 7, desc: 'B-E64 ↔ B-F64' },
  { id: 'W_CLK_UP_T', from: 'B-A64', to: 'T-J64', color: '#2563eb', signal: '1Hz 沿 64 列上传右顶', step: 7, desc: 'B-A64 → T-J64' },
  { id: 'W_SU_CP', from: 'T-I64', to: 'T-I50', color: '#2563eb', signal: '1Hz → 秒个位 CP', step: 7, desc: 'T-I64 → T-I50 (秒个位 Pin 2 CP)' },

  { id: 'W_SU_Q0_H', from: 'T-B51', to: 'T-B44', color: '#f97316', signal: '秒个 Q0 → 44 列', step: 7, desc: 'T-B51 (SU.Q0) → T-B44' },
  { id: 'W_SU_Q0_X', from: 'T-E44', to: 'T-F44', color: '#f97316', signal: '44 列跨顶凹槽', step: 7, desc: 'T-E44 ↔ T-F44' },
  { id: 'W_SU_Q0_DN', from: 'T-H44', to: 'M-D44', color: '#f97316', signal: '秒个 Q0 → 门4 4A', step: 7, desc: 'T-H44 → M-D44 (74LS00 Pin 12 4A)' },

  { id: 'W_SU_Q3_H', from: 'T-C54', to: 'T-C57', color: '#f97316', signal: '秒个 Q3 → 57 列', step: 7, desc: 'T-C54 (SU.Q3) → T-C57' },
  { id: 'W_SU_Q3_X', from: 'T-E57', to: 'T-F57', color: '#f97316', signal: '57 列跨顶凹槽', step: 7, desc: 'T-E57 ↔ T-F57' },
  { id: 'W_SU_Q3_DN', from: 'T-H57', to: 'M-D57', color: '#f97316', signal: '秒个 Q3 下送右中 57 列', step: 7, desc: 'T-H57 → M-D57' },
  { id: 'W_SU_Q3_IN', from: 'M-C57', to: 'M-C43', color: '#f97316', signal: '秒个 Q3 → 门4 4B', step: 7, desc: 'M-C57 → M-C43 (74LS00 Pin 13 4B)' },

  { id: 'W_SU_4Y_UP', from: 'M-D45', to: 'T-J45', color: '#2563eb', signal: '4Y 上送右顶 45 列', step: 7, desc: 'M-D45 (4Y) → T-J45' },
  { id: 'W_SU_4Y_CLR', from: 'T-I45', to: 'T-I49', color: '#f97316', signal: '4Y → 秒个位 /CR', step: 7, desc: 'T-I45 → T-I49 (秒个位 /CR)' },
  { id: 'W_SU_4Y_CARRY', from: 'T-H45', to: 'T-H36', color: '#2563eb', signal: '4Y → 秒十位 CP', step: 7, desc: 'T-H45 → T-H36 (秒十位 CP)' },

  // Step 8: 门3 (9,10->8) 实现秒十位模 6 并经 33 列下传 1/60Hz
  { id: 'W_ST_Q0_H', from: 'T-C37', to: 'T-C46', color: '#f97316', signal: '秒十 Q0 → 46 列', step: 8, desc: 'T-C37 (ST.Q0) → T-C46' },
  { id: 'W_ST_Q0_X', from: 'T-E46', to: 'T-F46', color: '#f97316', signal: '46 列跨顶凹槽', step: 8, desc: 'T-E46 ↔ T-F46' },
  { id: 'W_ST_Q0_DN', from: 'T-H46', to: 'M-D46', color: '#f97316', signal: '秒十 Q0 → 门3 3B', step: 8, desc: 'T-H46 → M-D46 (74LS00 Pin 10 3B)' },

  { id: 'W_ST_Q2_H', from: 'T-A39', to: 'T-A47', color: '#f97316', signal: '秒十 Q2 → 47 列', step: 8, desc: 'T-A39 (ST.Q2) → T-A47' },
  { id: 'W_ST_Q2_X', from: 'T-E47', to: 'T-F47', color: '#f97316', signal: '47 列跨顶凹槽', step: 8, desc: 'T-E47 ↔ T-F47' },
  { id: 'W_ST_Q2_DN', from: 'T-H47', to: 'M-D47', color: '#f97316', signal: '秒十 Q2 → 门3 3A', step: 8, desc: 'T-H47 → M-D47 (74LS00 Pin 9 3A)' },

  { id: 'W_ST_3Y_H', from: 'M-B48', to: 'M-B33', color: '#2563eb', signal: '3Y (1/60Hz) → 33 列', step: 8, desc: 'M-B48 (3Y) → M-B33' },
  { id: 'W_ST_3Y_UP', from: 'M-A33', to: 'T-I33', color: '#f97316', signal: '3Y 上送右顶 33 列', step: 8, desc: 'M-A33 → T-I33' },
  { id: 'W_ST_CLR', from: 'T-H33', to: 'T-H35', color: '#f97316', signal: '3Y → 秒十位 /CR', step: 8, desc: 'T-H33 → T-H35 (秒十位 /CR)' },
  { id: 'W_SEC_CARRY_MX', from: 'M-E33', to: 'M-F33', color: '#2563eb', signal: '1/60Hz 跨中区凹槽', step: 8, desc: 'M-E33 ↔ M-F33' },
  { id: 'W_SEC_CARRY_DN', from: 'M-J33', to: 'B-A33', color: '#2563eb', signal: '秒进位下传底区 33 列', step: 8, desc: 'M-J33 → B-A33' },
  { id: 'W_SEC_CARRY_BX', from: 'B-E33', to: 'B-F33', color: '#2563eb', signal: '33 列跨底凹槽', step: 8, desc: 'B-E33 ↔ B-F33' },

  // ========== Step 10~13: 分 Mod-60 (右底居中 B24~31 / 37~44) ==========
  { id: 'W_MT_VCC', from: 'B-A24', to: 'R3B-4-4', color: '#dc2626', signal: '分十位 VCC', step: 10, desc: 'B-A24 → R3B-4-4 (+5V)' },
  { id: 'W_MT_CTT', from: 'B-A30', to: 'R3B-5-4', color: '#dc2626', signal: '分十位 CTT=1', step: 10, desc: 'B-A30 → R3B-5-4 (+5V)' },
  { id: 'W_MT_LD', from: 'B-A31', to: 'R3B-5-5', color: '#dc2626', signal: '分十位 /LD=1', step: 10, desc: 'B-A31 → R3B-5-5 (+5V)' },
  { id: 'W_MT_CTP', from: 'B-J30', to: 'R4B-5-4', color: '#dc2626', signal: '分十位 CTP=1 (R4B)', step: 10, desc: 'B-J30 → R4B-5-4 (+5V)' },
  { id: 'W_MT_GND', from: 'B-J31', to: 'R4T-5-5', color: '#1e293b', signal: '分十位 GND', step: 10, desc: 'B-J31 → R4T-5-5 (GND)' },

  { id: 'W_MU_VCC', from: 'B-A37', to: 'R3B-6-4', color: '#dc2626', signal: '分个位 VCC', step: 10, desc: 'B-A37 → R3B-6-4 (+5V)' },
  { id: 'W_MU_CTT', from: 'B-A43', to: 'R3B-7-4', color: '#dc2626', signal: '分个位 CTT=1', step: 10, desc: 'B-A43 → R3B-7-4 (+5V)' },
  { id: 'W_MU_LD', from: 'B-A44', to: 'R3B-7-5', color: '#dc2626', signal: '分个位 /LD=1', step: 10, desc: 'B-A44 → R3B-7-5 (+5V)' },
  { id: 'W_MU_CTP', from: 'B-J43', to: 'R4B-7-4', color: '#dc2626', signal: '分个位 CTP=1 (R4B)', step: 10, desc: 'B-J43 → R4B-7-4 (+5V)' },
  { id: 'W_MU_GND', from: 'B-J44', to: 'R4T-7-5', color: '#1e293b', signal: '分个位 GND', step: 10, desc: 'B-J44 → R4T-7-5 (GND)' },

  // Step 11: 门2 (4,5->6) 实现分个位模 10 -> 分十位 CP
  { id: 'W_MU_Q0_H', from: 'B-C39', to: 'B-C45', color: '#a855f7', signal: '分个 Q0 → 45 列', step: 11, desc: 'B-C39 (MU.Q0) → B-C45' },
  { id: 'W_MU_Q0_UP', from: 'B-B45', to: 'M-I45', color: '#a855f7', signal: '分个 Q0 → 门2 2A', step: 11, desc: 'B-B45 → M-I45 (74LS00 Pin 4 2A)' },
  { id: 'W_MU_Q3_H', from: 'B-D42', to: 'B-D46', color: '#a855f7', signal: '分个 Q3 → 46 列', step: 11, desc: 'B-D42 (MU.Q3) → B-D46' },
  { id: 'W_MU_Q3_UP', from: 'B-A46', to: 'M-H46', color: '#a855f7', signal: '分个 Q3 → 门2 2B', step: 11, desc: 'B-A46 → M-H46 (74LS00 Pin 5 2B)' },
  { id: 'W_MU_2Y_DN', from: 'M-G47', to: 'B-A47', color: '#a855f7', signal: '2Y 下传底区 47 列', step: 11, desc: 'M-G47 (2Y) → B-A47' },
  { id: 'W_MU_2Y_BX', from: 'B-E47', to: 'B-F47', color: '#a855f7', signal: '47 列跨底凹槽', step: 11, desc: 'B-E47 ↔ B-F47' },
  { id: 'W_MU_CLR', from: 'B-H47', to: 'B-H37', color: '#a855f7', signal: '2Y → 分个位 /CR', step: 11, desc: 'B-H47 → B-H37 (分个位 /CR)' },
  { id: 'W_MT_CP', from: 'B-I37', to: 'B-I25', color: '#2563eb', signal: '2Y → 分十位 CP', step: 11, desc: 'B-I37 → B-I25 (分十位 CP)' },

  // Step 12: 门1 (1,2->3) 实现分十位模 6 -> 1/3600Hz 至 31/32 列
  { id: 'W_MT_Q0_H', from: 'B-C26', to: 'B-C34', color: '#a855f7', signal: '分十 Q0 → 34 列', step: 12, desc: 'B-C26 (MT.Q0) → B-C34' },
  { id: 'W_MT_Q0_UP', from: 'B-A34', to: 'M-J34', color: '#a855f7', signal: '分十 Q0 上送中区', step: 12, desc: 'B-A34 → M-J34' },
  { id: 'W_MT_Q0_IN', from: 'M-I34', to: 'M-I42', color: '#a855f7', signal: '分十 Q0 → 门1 1A', step: 12, desc: 'M-I34 → M-I42 (74LS00 Pin 1 1A)' },

  { id: 'W_MT_Q2_H', from: 'B-C28', to: 'B-C35', color: '#a855f7', signal: '分十 Q2 → 35 列', step: 12, desc: 'B-C28 (MT.Q2) → B-C35' },
  { id: 'W_MT_Q2_UP', from: 'B-B35', to: 'M-J35', color: '#a855f7', signal: '分十 Q2 上送中区', step: 12, desc: 'B-B35 → M-J35' },
  { id: 'W_MT_Q2_IN', from: 'M-H35', to: 'M-H43', color: '#a855f7', signal: '分十 Q2 → 门1 1B', step: 12, desc: 'M-H35 → M-H43 (74LS00 Pin 2 1B)' },

  { id: 'W_MT_1Y_H', from: 'M-H44', to: 'M-H32', color: '#a855f7', signal: '1Y (1/3600Hz) → 32 列', step: 12, desc: 'M-H44 (Pin 3 1Y) → M-H32' },
  { id: 'W_MT_1Y_DN', from: 'M-J32', to: 'B-A32', color: '#a855f7', signal: '1Y 下传底区 32 列', step: 12, desc: 'M-J32 → B-A32' },
  { id: 'W_MT_1Y_BX', from: 'B-E32', to: 'B-F32', color: '#a855f7', signal: '32 列跨底凹槽', step: 12, desc: 'B-E32 ↔ B-F32' },
  { id: 'W_MT_CLR', from: 'B-H32', to: 'B-H24', color: '#a855f7', signal: '1Y → 分十位 /CR', step: 12, desc: 'B-H32 → B-H24 (分十位 /CR)' },

  // Step 13: 接通秒进位 → 分个位时钟 (B-G33 → B-G38)
  { id: 'W_MIN_CP', from: 'B-G33', to: 'B-G38', color: '#2563eb', signal: '秒进位 1/60Hz → 分个位 CP', step: 13, desc: '把分个位 CP (B-G38) 接入 B-G33 (秒进位 1/60Hz)' },

  // ========== Step 14~17: 右中 CD4511 & 居中右侧分位数码管 ==========
  { id: 'W_4511_MT_VDD', from: 'M-A3', to: 'R2B-1-1', color: '#dc2626', signal: '4511(分十) VDD', step: 14, desc: 'M-A3 → R2B-1-1 (+5V)' },
  { id: 'W_4511_MT_LT_BI', from: 'M-G5', to: 'M-G6', color: '#dc2626', signal: '/LT 并 /BI', step: 14, desc: 'M-G5 ↔ M-G6' },
  { id: 'W_4511_MT_LT_VCC', from: 'M-H6', to: 'R3B-1-4', color: '#dc2626', signal: '/LT,/BI = +5V', step: 14, desc: 'M-H6 → R3B-1-4 (+5V)' },
  { id: 'W_4511_MT_LE', from: 'M-G7', to: 'M-G10', color: '#1e293b', signal: '分十 LE=VSS', step: 14, desc: 'M-G7 (LE) 并入 M-G10 (VSS GND)' },
  { id: 'W_4511_MT_GND', from: 'M-J10', to: 'R3T-2-2', color: '#1e293b', signal: '4511(分十) VSS', step: 14, desc: 'M-J10 → R3T-2-2 (GND)' },

  { id: 'W_4511_MU_VDD', from: 'M-A16', to: 'R2B-3-2', color: '#dc2626', signal: '4511(分个) VDD', step: 14, desc: 'M-A16 → R2B-3-2 (+5V)' },
  { id: 'W_4511_MU_LT_BI', from: 'M-G18', to: 'M-G19', color: '#dc2626', signal: '/LT 并 /BI', step: 14, desc: 'M-G18 ↔ M-G19' },
  { id: 'W_4511_MU_LT_VCC', from: 'M-H19', to: 'R3B-3-5', color: '#dc2626', signal: '/LT,/BI = +5V', step: 14, desc: 'M-H19 → R3B-3-5 (+5V)' },
  { id: 'W_4511_MU_LE', from: 'M-G20', to: 'M-G23', color: '#1e293b', signal: '分个 LE=VSS', step: 14, desc: 'M-G20 (LE) 并入 M-G23 (VSS GND)' },
  { id: 'W_4511_MU_GND', from: 'M-J23', to: 'R3T-4-3', color: '#1e293b', signal: '4511(分个) VSS', step: 14, desc: 'M-J23 → R3T-4-3 (GND)' },

  // Step 15: 分 BCD 总线 (分十走 B-A..D 3..29; 分个走 49..52 上中区后横入 16..22)
  { id: 'W_BCD_MT_Q0_H', from: 'B-D26', to: 'B-D9', color: '#22c55e', signal: '分十 Q0 → 9 列', step: 15, desc: 'B-D26 → B-D9' },
  { id: 'W_BCD_MT_A0', from: 'B-A9', to: 'M-J9', color: '#22c55e', signal: '分十 Q0 → A0', step: 15, desc: 'B-A9 → M-J9 (A0)' },
  { id: 'W_BCD_MT_Q1_H', from: 'B-C27', to: 'B-C3', color: '#22c55e', signal: '分十 Q1 → 3 列', step: 15, desc: 'B-C27 → B-C3' },
  { id: 'W_BCD_MT_A1', from: 'B-A3', to: 'M-J3', color: '#22c55e', signal: '分十 Q1 → A1', step: 15, desc: 'B-A3 → M-J3 (A1)' },
  { id: 'W_BCD_MT_Q2_H', from: 'B-B28', to: 'B-B4', color: '#22c55e', signal: '分十 Q2 → 4 列', step: 15, desc: 'B-B28 → B-B4' },
  { id: 'W_BCD_MT_A2', from: 'B-A4', to: 'M-J4', color: '#22c55e', signal: '分十 Q2 → A2', step: 15, desc: 'B-A4 → M-J4 (A2)' },
  { id: 'W_BCD_MT_Q3_H', from: 'B-A29', to: 'B-A8', color: '#22c55e', signal: '分十 Q3 → 8 列', step: 15, desc: 'B-A29 → B-A8' },
  { id: 'W_BCD_MT_A3', from: 'B-B8', to: 'M-J8', color: '#22c55e', signal: '分十 Q3 → A3', step: 15, desc: 'B-B8 → M-J8 (A3)' },

  { id: 'W_BCD_MU_Q0_H', from: 'B-D39', to: 'B-D49', color: '#22c55e', signal: '分个 Q0 → 49 列', step: 15, desc: 'B-D39 → B-D49' },
  { id: 'W_BCD_MU_Q0_UP', from: 'B-A49', to: 'M-I49', color: '#22c55e', signal: '49 列上送中区', step: 15, desc: 'B-A49 → M-I49' },
  { id: 'W_BCD_MU_A0', from: 'M-J49', to: 'M-J22', color: '#22c55e', signal: '分个 Q0 → A0', step: 15, desc: 'M-J49 → M-J22 (A0)' },

  { id: 'W_BCD_MU_Q1_H', from: 'B-C40', to: 'B-C50', color: '#22c55e', signal: '分个 Q1 → 50 列', step: 15, desc: 'B-C40 → B-C50' },
  { id: 'W_BCD_MU_Q1_UP', from: 'B-A50', to: 'M-J50', color: '#22c55e', signal: '50 列上送中区', step: 15, desc: 'B-A50 → M-J50' },
  { id: 'W_BCD_MU_A1', from: 'M-I50', to: 'M-I16', color: '#22c55e', signal: '分个 Q1 → A1', step: 15, desc: 'M-I50 → M-I16 (A1)' },

  { id: 'W_BCD_MU_Q2_H', from: 'B-B41', to: 'B-B51', color: '#22c55e', signal: '分个 Q2 → 51 列', step: 15, desc: 'B-B41 → B-B51' },
  { id: 'W_BCD_MU_Q2_UP', from: 'B-A51', to: 'M-I51', color: '#22c55e', signal: '51 列上送中区', step: 15, desc: 'B-A51 → M-I51' },
  { id: 'W_BCD_MU_A2', from: 'M-H51', to: 'M-H17', color: '#22c55e', signal: '分个 Q2 → A2', step: 15, desc: 'M-H51 → M-H17 (A2)' },

  { id: 'W_BCD_MU_Q3_H', from: 'B-A42', to: 'B-A52', color: '#22c55e', signal: '分个 Q3 → 52 列', step: 15, desc: 'B-A42 → B-A52' },
  { id: 'W_BCD_MU_Q3_UP', from: 'B-B52', to: 'M-H52', color: '#22c55e', signal: '52 列上送中区', step: 15, desc: 'B-B52 → M-H52' },
  { id: 'W_BCD_MU_A3', from: 'M-G52', to: 'M-G21', color: '#22c55e', signal: '分个 Q3 → A3', step: 15, desc: 'M-G52 → M-G21 (A3)' },

  // Step 17: 右 CD4511 Ya~Yg -> 分十 (10~14) / 分个 (24~28) 笔段直连（无需 R1）
  { id: 'W_SEG_MT_F_UP', from: 'M-D4', to: 'T-J4', color: '#ef4444', signal: '分十 f 上送', step: 17, desc: 'M-D4 → T-J4' },
  { id: 'W_SEG_MT_F_X', from: 'T-E4', to: 'T-F4', color: '#ef4444', signal: '分十 f 跨槽', step: 17, desc: 'T-E4 ↔ T-F4' },
  { id: 'W_SEG_MT_F_H', from: 'T-A4', to: 'T-A11', color: '#ef4444', signal: '分十 Yf → f (11)', step: 17, desc: 'T-A4 → T-A11' },
  { id: 'W_SEG_MT_G_UP', from: 'M-D5', to: 'T-J5', color: '#ef4444', signal: '分十 g 上送', step: 17, desc: 'M-D5 → T-J5' },
  { id: 'W_SEG_MT_G_X', from: 'T-E5', to: 'T-F5', color: '#ef4444', signal: '分十 g 跨槽', step: 17, desc: 'T-E5 ↔ T-F5' },
  { id: 'W_SEG_MT_G_H', from: 'T-B5', to: 'T-B10', color: '#ef4444', signal: '分十 Yg → g (10)', step: 17, desc: 'T-B5 → T-B10' },
  { id: 'W_SEG_MT_A_UP', from: 'M-D6', to: 'T-J6', color: '#ef4444', signal: '分十 a 上送', step: 17, desc: 'M-D6 → T-J6' },
  { id: 'W_SEG_MT_A_X', from: 'T-E6', to: 'T-F6', color: '#ef4444', signal: '分十 a 跨槽', step: 17, desc: 'T-E6 ↔ T-F6' },
  { id: 'W_SEG_MT_A_H', from: 'T-C6', to: 'T-C13', color: '#ef4444', signal: '分十 Ya → a (13)', step: 17, desc: 'T-C6 → T-C13' },
  { id: 'W_SEG_MT_B_UP', from: 'M-D7', to: 'T-J7', color: '#ef4444', signal: '分十 b 上送', step: 17, desc: 'M-D7 → T-J7' },
  { id: 'W_SEG_MT_B_X', from: 'T-E7', to: 'T-F7', color: '#ef4444', signal: '分十 b 跨槽', step: 17, desc: 'T-E7 ↔ T-F7' },
  { id: 'W_SEG_MT_B_H', from: 'T-D7', to: 'T-D14', color: '#ef4444', signal: '分十 Yb → b (14)', step: 17, desc: 'T-D7 → T-D14' },
  { id: 'W_SEG_MT_C_H', from: 'M-B8', to: 'M-B13', color: '#ef4444', signal: '分十 Yc → 13 列', step: 17, desc: 'M-B8 → M-B13' },
  { id: 'W_SEG_MT_C_UP', from: 'M-D13', to: 'T-J13', color: '#ef4444', signal: '分十 Yc → c (13)', step: 17, desc: 'M-D13 → T-J13' },
  { id: 'W_SEG_MT_D_H', from: 'M-C9', to: 'M-C11', color: '#ef4444', signal: '分十 Yd → 11 列', step: 17, desc: 'M-C9 → M-C11' },
  { id: 'W_SEG_MT_D_UP', from: 'M-D11', to: 'T-J11', color: '#ef4444', signal: '分十 Yd → d (11)', step: 17, desc: 'M-D11 → T-J11' },
  { id: 'W_SEG_MT_E_UP', from: 'M-D10', to: 'T-J10', color: '#ef4444', signal: '分十 Ye → e (10)', step: 17, desc: '10 列直上：M-D10 → T-J10' },

  { id: 'W_SEG_MU_F_UP', from: 'M-D17', to: 'T-J17', color: '#ef4444', signal: '分个 f 上送', step: 17, desc: 'M-D17 → T-J17' },
  { id: 'W_SEG_MU_F_X', from: 'T-E17', to: 'T-F17', color: '#ef4444', signal: '分个 f 跨槽', step: 17, desc: 'T-E17 ↔ T-F17' },
  { id: 'W_SEG_MU_F_H', from: 'T-A17', to: 'T-A25', color: '#ef4444', signal: '分个 Yf → f (25)', step: 17, desc: 'T-A17 → T-A25' },
  { id: 'W_SEG_MU_G_UP', from: 'M-D18', to: 'T-J18', color: '#ef4444', signal: '分个 g 上送', step: 17, desc: 'M-D18 → T-J18' },
  { id: 'W_SEG_MU_G_X', from: 'T-E18', to: 'T-F18', color: '#ef4444', signal: '分个 g 跨槽', step: 17, desc: 'T-E18 ↔ T-F18' },
  { id: 'W_SEG_MU_G_H', from: 'T-B18', to: 'T-B24', color: '#ef4444', signal: '分个 Yg → g (24)', step: 17, desc: 'T-B18 → T-B24' },
  { id: 'W_SEG_MU_A_UP', from: 'M-D19', to: 'T-J19', color: '#ef4444', signal: '分个 a 上送', step: 17, desc: 'M-D19 → T-J19' },
  { id: 'W_SEG_MU_A_X', from: 'T-E19', to: 'T-F19', color: '#ef4444', signal: '分个 a 跨槽', step: 17, desc: 'T-E19 ↔ T-F19' },
  { id: 'W_SEG_MU_A_H', from: 'T-C19', to: 'T-C27', color: '#ef4444', signal: '分个 Ya → a (27)', step: 17, desc: 'T-C19 → T-C27' },
  { id: 'W_SEG_MU_B_UP', from: 'M-D20', to: 'T-J20', color: '#ef4444', signal: '分个 b 上送', step: 17, desc: 'M-D20 → T-J20' },
  { id: 'W_SEG_MU_B_X', from: 'T-E20', to: 'T-F20', color: '#ef4444', signal: '分个 b 跨槽', step: 17, desc: 'T-E20 ↔ T-F20' },
  { id: 'W_SEG_MU_B_H', from: 'T-D20', to: 'T-D28', color: '#ef4444', signal: '分个 Yb → b (28)', step: 17, desc: 'T-D20 → T-D28' },
  { id: 'W_SEG_MU_C_H', from: 'M-B21', to: 'M-B27', color: '#ef4444', signal: '分个 Yc → 27 列', step: 17, desc: 'M-B21 → M-B27' },
  { id: 'W_SEG_MU_C_UP', from: 'M-D27', to: 'T-J27', color: '#ef4444', signal: '分个 Yc → c (27)', step: 17, desc: 'M-D27 → T-J27' },
  { id: 'W_SEG_MU_D_H', from: 'M-C22', to: 'M-C25', color: '#ef4444', signal: '分个 Yd → 25 列', step: 17, desc: 'M-C22 → M-C25' },
  { id: 'W_SEG_MU_D_UP', from: 'M-D25', to: 'T-J25', color: '#ef4444', signal: '分个 Yd → d (25)', step: 17, desc: 'M-D25 → T-J25' },
  { id: 'W_SEG_MU_E_H', from: 'M-D23', to: 'M-D24', color: '#ef4444', signal: '分个 Ye → 24 列', step: 17, desc: 'M-D23 → M-D24' },
  { id: 'W_SEG_MU_E_UP', from: 'M-C24', to: 'T-J24', color: '#ef4444', signal: '分个 Ye → e (24)', step: 17, desc: 'M-C24 → T-J24' },

  // ========== Step 20: 顶部 R1B 跨板小时同步时钟总线 (1/3600Hz 沿 31 列上送 R1B → 左板) ==========
  { id: 'W_HCLK_32_31', from: 'M-G32', to: 'M-G31', color: '#2563eb', signal: '分进位 1/3600Hz → 31 列', step: 20, desc: 'M-G32 → M-G31' },
  { id: 'W_HCLK_M_X', from: 'M-E31', to: 'M-F31', color: '#2563eb', signal: '31 列跨中凹槽', step: 20, desc: 'M-E31 ↔ M-F31' },
  { id: 'W_HCLK_M_TO_T', from: 'M-A31', to: 'T-J31', color: '#2563eb', signal: '31 列垂直上顶区', step: 20, desc: 'M-A31 → T-J31' },
  { id: 'W_HCLK_T_X', from: 'T-E31', to: 'T-F31', color: '#2563eb', signal: '31 列跨顶凹槽', step: 20, desc: 'T-E31 ↔ T-F31' },
  { id: 'W_HOUR_CLK_FEED', from: 'T-A31', to: 'R1B-5-4', color: '#2563eb', signal: '1/3600Hz → 顶轨 R1B', step: 20, desc: 'T-A31 垂直接入顶轨 R1B-5-4 小时时钟总线' },
  { id: 'W_BR_R1_CLK', from: 'R1B-5-5', to: 'R1B-6-1', color: '#2563eb', signal: '右 R1B 时钟桥接', step: 20, arc: 8, desc: '右 R1B 中段跨接' },
  { id: 'W_XBR_R1_CLK', from: 'L-R1B-10-5', to: 'R1B-1-1', color: '#2563eb', signal: '跨板 R1B 小时CP (右→左)', step: 20, desc: '顶部中缝短蓝线：R1B-1-1 (3列) → L-R1B-10-5 (62列)' },
  { id: 'W_L_BR_R1_CLK', from: 'L-R1B-5-5', to: 'L-R1B-6-1', color: '#2563eb', signal: '左 R1B 时钟桥接', step: 20, arc: 8, desc: '左 R1B 中段桥接 (贯通整条顶部小时时钟母线)' },

  // ========== Step 21~24: 左底“时”同步 Mod-24 (门A 6~12, 门B 16~22, HT 35~42, HU 47~54) ==========
  { id: 'W_L00A_VCC', from: 'L-B-A6', to: 'L-R3B-1-4', color: '#dc2626', signal: '左门A VCC', step: 21, desc: '74LS00_A Pin 14 (6列) → L-R3B-1-4 (+5V)' },
  { id: 'W_L00A_GND', from: 'L-B-J12', to: 'L-R4T-2-4', color: '#1e293b', signal: '左门A GND', step: 21, desc: '74LS00_A Pin 7 (12列) → L-R4T-2-4 (GND)' },
  { id: 'W_L00B_VCC', from: 'L-B-A16', to: 'L-R3B-3-2', color: '#dc2626', signal: '左门B VCC', step: 21, desc: '74LS00_B Pin 14 (16列) → L-R3B-3-2 (+5V)' },
  { id: 'W_L00B_GND', from: 'L-B-J22', to: 'L-R4T-4-2', color: '#1e293b', signal: '左门B GND', step: 21, desc: '74LS00_B Pin 7 (22列) → L-R4T-4-2 (GND)' },
  { id: 'W_HT_VCC', from: 'L-B-A35', to: 'L-R3B-6-2', color: '#dc2626', signal: '时十位 VCC', step: 21, desc: '时十位 163 Pin 16 (35列) → L-R3B-6-2 (+5V)' },
  { id: 'W_HT_GND', from: 'L-B-J42', to: 'L-R4T-7-3', color: '#1e293b', signal: '时十位 GND', step: 21, desc: '时十位 163 Pin 8 (42列) → L-R4T-7-3 (GND)' },
  { id: 'W_HU_VCC', from: 'L-B-A47', to: 'L-R3B-8-2', color: '#dc2626', signal: '时个位 VCC', step: 21, desc: '时个位 163 Pin 16 (47列) → L-R3B-8-2 (+5V)' },
  { id: 'W_HU_GND', from: 'L-B-J54', to: 'L-R4T-9-3', color: '#1e293b', signal: '时个位 GND', step: 21, desc: '时个位 163 Pin 8 (54列) → L-R4T-9-3 (GND)' },

  // L-R1B 沿左板 60 列直下贯穿至左底同步供给 HT & HU 同期 CP
  { id: 'W_HCLK_L_IN', from: 'L-R1B-10-3', to: 'L-T-A60', color: '#2563eb', signal: 'R1B 小时CP → 60 列', step: 21, desc: 'L-R1B-10-3 (60列) → L-T-A60' },
  { id: 'W_HCLK_L_TX', from: 'L-T-E60', to: 'L-T-F60', color: '#2563eb', signal: '60 列跨左顶凹槽', step: 21, desc: 'L-T-E60 ↔ L-T-F60' },
  { id: 'W_HCLK_L_TM', from: 'L-T-J60', to: 'L-M-A60', color: '#2563eb', signal: '60 列下传左中', step: 21, desc: 'L-T-J60 → L-M-A60' },
  { id: 'W_HCLK_L_MX', from: 'L-M-E60', to: 'L-M-F60', color: '#2563eb', signal: '60 列跨左中凹槽', step: 21, desc: 'L-M-E60 ↔ L-M-F60' },
  { id: 'W_HCLK_L_MB', from: 'L-M-J60', to: 'L-B-A60', color: '#2563eb', signal: '60 列下传左底', step: 21, desc: 'L-M-J60 → L-B-A60' },
  { id: 'W_HCLK_L_BX', from: 'L-B-E60', to: 'L-B-F60', color: '#2563eb', signal: '60 列跨左底凹槽', step: 21, desc: 'L-B-E60 ↔ L-B-F60' },
  { id: 'W_HU_CP', from: 'L-B-I60', to: 'L-B-I48', color: '#2563eb', signal: '同步公共 CP → 时个位', step: 21, desc: 'L-B-I60 → L-B-I48 (HU Pin 2 CP)' },
  { id: 'W_HT_CP', from: 'L-B-H48', to: 'L-B-H36', color: '#2563eb', signal: '同步公共 CP → 时十位', step: 21, desc: 'L-B-H48 → L-B-H36 (HT Pin 2 CP)' },

  // Step 22: HU 常使能 + 初值 D=0000，HT /LD=1
  { id: 'W_HU_CTT', from: 'L-B-A53', to: 'L-R3B-9-2', color: '#dc2626', signal: '时个位 CTT=1', step: 22, desc: 'L-B-A53 (CTT) → L-R3B-9-2 (+5V)' },
  { id: 'W_HU_CTP', from: 'L-B-J53', to: 'L-R4B-9-2', color: '#dc2626', signal: '时个位 CTP=1 (R4B)', step: 22, desc: 'L-B-J53 (CTP) → L-R4B-9-2 (+5V)' },
  { id: 'W_HU_D0', from: 'L-B-J49', to: 'L-R4T-8-4', color: '#1e293b', signal: '时个 D0=0', step: 22, desc: 'D0 (49列) → L-R4T-8-4 (GND)' },
  { id: 'W_HU_D1', from: 'L-B-J50', to: 'L-R4T-8-5', color: '#1e293b', signal: '时个 D1=0', step: 22, desc: 'D1 (50列) → L-R4T-8-5 (GND)' },
  { id: 'W_HU_D2', from: 'L-B-J52', to: 'L-R4T-9-1', color: '#1e293b', signal: '时个 D2=0', step: 22, desc: 'D2 (52列) → L-R4T-9-1 (GND)' },
  { id: 'W_HU_D3', from: 'L-B-H51', to: 'L-B-H52', color: '#1e293b', signal: '时个 D3=0 (并D2)', step: 22, desc: '51 列并入 52 列 GND (D0~D3=0000)' },
  { id: 'W_HT_LD', from: 'L-B-A42', to: 'L-R3B-7-3', color: '#dc2626', signal: '时十位 /LD=1', step: 22, desc: '时十位 Pin 9 /LD (42列) → L-R3B-7-3 (+5V)' },

  // Step 23: 74LS00_B 门3+门2 实现时个位 Mod-10 与 HU==9→HT 同期进位允许
  { id: 'W_HU_Q0_3A', from: 'L-B-B49', to: 'L-B-B21', color: '#ec4899', signal: '时个 Q0 → 门B 3A', step: 23, desc: 'HU.Q0 (49列) → 74LS00_B 3A (21列)' },
  { id: 'W_HU_Q3_3B', from: 'L-B-C52', to: 'L-B-C20', color: '#ec4899', signal: '时个 Q3 → 门B 3B', step: 23, desc: 'HU.Q3 (52列) → 74LS00_B 3B (20列)' },
  { id: 'W_M10_3Y_H', from: 'L-B-D22', to: 'L-B-D23', color: '#ec4899', signal: '~M10 3Y → 23 列', step: 23, desc: '门B 3Y (22列) → 23 列空道' },
  { id: 'W_M10_3Y_X', from: 'L-B-E23', to: 'L-B-F23', color: '#ec4899', signal: '23 列跨底凹槽', step: 23, desc: 'L-B-E23 ↔ L-B-F23' },
  { id: 'W_HU_CR', from: 'L-B-G23', to: 'L-B-G47', color: '#ec4899', signal: '~M10 → 时个位 /CR', step: 23, desc: '23 列 → 时个位 Pin 1 /CR (47列)' },
  { id: 'W_M10_INV_IN', from: 'L-B-H23', to: 'L-B-H20', color: '#ec4899', signal: '~M10 入门B 2B', step: 23, desc: '23 列 → 门B 2B (20列)' },
  { id: 'W_M10_2AB', from: 'L-B-I19', to: 'L-B-I20', color: '#ec4899', signal: '门B 门2 接反相器', step: 23, desc: '门B 2A (19列) ↔ 2B (20列)' },
  { id: 'W_HT_EN_BUS', from: 'L-B-J21', to: 'L-B-J41', color: '#ec4899', signal: 'M10 (HU==9) → 时十 CTP', step: 23, desc: '门B 2Y (21列) → 时十位 Pin 7 CTP (41列)' },
  { id: 'W_HT_CTT_CTP', from: 'L-B-D41', to: 'L-B-G41', color: '#ec4899', signal: '时十 CTT ↔ CTP (41列)', step: 23, desc: 'L-B-D41 (CTT) ↔ L-B-G41 (CTP) 跨槽并联同期进位' },

  // Step 24: 门B 门4 + 门A 门3/门2 实现 23→00 同期归零 (~M24)
  { id: 'W_HU_Q0_4A', from: 'L-B-C21', to: 'L-B-C18', color: '#f97316', signal: 'HU.Q0 → 门B 4A', step: 24, desc: 'L-B-C21 → L-B-C18 (门B 4A)' },
  { id: 'W_HU_Q1_4B', from: 'L-B-D50', to: 'L-B-D17', color: '#f97316', signal: 'HU.Q1 → 门B 4B', step: 24, desc: 'HU.Q1 (50列) → 门B 4B (17列)' },
  { id: 'W_M24_4Y_3B', from: 'L-B-A19', to: 'L-B-A10', color: '#f97316', signal: '~(Q0·Q1) → 门A 3B', step: 24, desc: '门B 4Y (19列) → 门A 3B (10列)' },
  { id: 'W_M24_3AB', from: 'L-B-B10', to: 'L-B-B11', color: '#f97316', signal: '门A 门3 接反相器', step: 24, desc: '门A 3B (10列) ↔ 3A (11列)' },
  { id: 'W_M24_3Y_H', from: 'L-B-D12', to: 'L-B-D13', color: '#f97316', signal: 'HU.Q0·Q1 → 13 列', step: 24, desc: '门A 3Y (12列) → 13 列空道' },
  { id: 'W_M24_3Y_X', from: 'L-B-E13', to: 'L-B-F13', color: '#f97316', signal: '13 列跨底凹槽', step: 24, desc: 'L-B-E13 ↔ L-B-F13' },
  { id: 'W_M24_3Y_2B', from: 'L-B-G13', to: 'L-B-G10', color: '#f97316', signal: 'HU.Q0·Q1 → 门A 2B', step: 24, desc: '13 列 → 门A 2B (10列)' },
  { id: 'W_HT_Q1_M24_T', from: 'L-B-C38', to: 'L-B-C34', color: '#f97316', signal: '时十 Q1 → 34 列', step: 24, desc: 'HT.Q1 (38列) → 34 列空道' },
  { id: 'W_HT_Q1_M24_X', from: 'L-B-E34', to: 'L-B-F34', color: '#f97316', signal: '34 列跨底凹槽', step: 24, desc: 'L-B-E34 ↔ L-B-F34' },
  { id: 'W_HT_Q1_M24_B', from: 'L-B-H34', to: 'L-B-H9', color: '#f97316', signal: 'HT.Q1 → 门A 2A', step: 24, desc: '34 列 → 门A 2A (9列)' },
  { id: 'W_M24_HT_CR', from: 'L-B-I11', to: 'L-B-I35', color: '#f97316', signal: '~M24 → 时十位 /CR', step: 24, desc: '门A 2Y (11列) → 时十位 Pin 1 /CR (35列)' },
  { id: 'W_M24_HU_LD_H', from: 'L-B-J11', to: 'L-B-J56', color: '#f97316', signal: '~M24 右送 56 列', step: 24, desc: '门A 2Y (11列) → 56 列空道' },
  { id: 'W_M24_HU_LD_X', from: 'L-B-E56', to: 'L-B-F56', color: '#f97316', signal: '56 列跨底凹槽', step: 24, desc: 'L-B-E56 ↔ L-B-F56' },
  { id: 'W_M24_HU_LD_V', from: 'L-B-B56', to: 'L-B-B54', color: '#f97316', signal: '~M24 → 时个位 /LD', step: 24, desc: '56 列 → 时个位 Pin 9 /LD (54列，同步归零)' },

  // ========== Step 26~29: 左中 CD4511 (35~42 / 47~54) & 居中左侧时位数码管 (42~46 / 54~58) ==========
  { id: 'W_L4511_HT_VDD', from: 'L-M-A35', to: 'L-R2B-6-2', color: '#dc2626', signal: '4511(时十) VDD', step: 26, desc: 'L-M-A35 → L-R2B-6-2 (+5V)' },
  { id: 'W_L4511_HT_LT_BI', from: 'L-M-G37', to: 'L-M-G38', color: '#dc2626', signal: '/LT 并 /BI', step: 26, desc: 'L-M-G37 ↔ L-M-G38' },
  { id: 'W_L4511_HT_LT_VCC', from: 'L-M-H37', to: 'L-R3B-6-4', color: '#dc2626', signal: '/LT,/BI = +5V', step: 26, desc: 'L-M-H37 → L-R3B-6-4 (+5V)' },
  { id: 'W_L4511_HT_LE', from: 'L-M-G39', to: 'L-M-G42', color: '#1e293b', signal: '时十 LE=VSS', step: 26, desc: 'L-M-G39 (LE) 并入 L-M-G42 (VSS GND)' },
  { id: 'W_L4511_HT_GND', from: 'L-M-J42', to: 'L-R3T-7-3', color: '#1e293b', signal: '4511(时十) VSS', step: 26, desc: 'L-M-J42 → L-R3T-7-3 (GND)' },

  { id: 'W_L4511_HU_VDD', from: 'L-M-A47', to: 'L-R2B-8-2', color: '#dc2626', signal: '4511(时个) VDD', step: 26, desc: 'L-M-A47 → L-R2B-8-2 (+5V)' },
  { id: 'W_L4511_HU_LT_BI', from: 'L-M-G49', to: 'L-M-G50', color: '#dc2626', signal: '/LT 并 /BI', step: 26, desc: 'L-M-G49 ↔ L-M-G50' },
  { id: 'W_L4511_HU_LT_VCC', from: 'L-M-J50', to: 'L-R3B-8-5', color: '#dc2626', signal: '/LT,/BI = +5V', step: 26, desc: 'L-M-J50 → L-R3B-8-5 (+5V)' },
  { id: 'W_L4511_HU_LE', from: 'L-M-G51', to: 'L-M-G54', color: '#1e293b', signal: '时个 LE=VSS', step: 26, desc: 'L-M-G51 (LE) 并入 L-M-G54 (VSS GND)' },
  { id: 'W_L4511_HU_GND', from: 'L-M-J54', to: 'L-R3T-9-3', color: '#1e293b', signal: '4511(时个) VSS', step: 26, desc: 'L-M-J54 → L-R3T-9-3 (GND)' },

  // Step 27: 时计数器 Q0~Q3 -> 左 CD4511 A0~A3 BCD 总线
  { id: 'W_BCD_HT_Q0_H', from: 'L-B-C37', to: 'L-B-C31', color: '#22c55e', signal: '时十 Q0 → 31 列', step: 27, desc: 'L-B-C37 → L-B-C31' },
  { id: 'W_BCD_HT_Q0_UP', from: 'L-B-A31', to: 'L-M-I31', color: '#22c55e', signal: '31 列上送左中', step: 27, desc: 'L-B-A31 → L-M-I31' },
  { id: 'W_BCD_HT_A0', from: 'L-M-J31', to: 'L-M-J41', color: '#22c55e', signal: '时十 Q0 → A0', step: 27, desc: 'L-M-J31 → L-M-J41 (A0)' },

  { id: 'W_BCD_HT_Q1_H', from: 'L-B-B38', to: 'L-B-B32', color: '#22c55e', signal: '时十 Q1 → 32 列', step: 27, desc: 'L-B-B38 → L-B-B32' },
  { id: 'W_BCD_HT_Q1_UP', from: 'L-B-A32', to: 'L-M-J32', color: '#22c55e', signal: '32 列上送左中', step: 27, desc: 'L-B-A32 → L-M-J32' },
  { id: 'W_BCD_HT_A1', from: 'L-M-H32', to: 'L-M-H35', color: '#22c55e', signal: '时十 Q1 → A1', step: 27, desc: 'L-M-H32 → L-M-H35 (A1)' },

  { id: 'W_BCD_HT_Q2_H', from: 'L-B-A39', to: 'L-B-A33', color: '#22c55e', signal: '时十 Q2 → 33 列', step: 27, desc: 'L-B-A39 → L-B-A33' },
  { id: 'W_BCD_HT_Q2_UP', from: 'L-B-B33', to: 'L-M-H33', color: '#22c55e', signal: '33 列上送左中', step: 27, desc: 'L-B-B33 → L-M-H33' },
  { id: 'W_BCD_HT_A2', from: 'L-M-G33', to: 'L-M-G36', color: '#22c55e', signal: '时十 Q2 → A2', step: 27, desc: 'L-M-G33 → L-M-G36 (A2)' },

  { id: 'W_BCD_HT_A3', from: 'L-B-A40', to: 'L-M-J40', color: '#22c55e', signal: '时十 Q3 → A3', step: 27, desc: '40 列直上：L-B-A40 → L-M-J40 (A3)' },

  { id: 'W_BCD_HU_Q0_H', from: 'L-B-C49', to: 'L-B-C46', color: '#22c55e', signal: '时个 Q0 → 46 列', step: 27, desc: 'L-B-C49 → L-B-C46' },
  { id: 'W_BCD_HU_Q0_UP', from: 'L-B-A46', to: 'L-M-H46', color: '#22c55e', signal: '46 列上送左中', step: 27, desc: 'L-B-A46 → L-M-H46' },
  { id: 'W_BCD_HU_A0', from: 'L-M-G46', to: 'L-M-G53', color: '#22c55e', signal: '时个 Q0 → A0', step: 27, desc: 'L-M-G46 → L-M-G53 (A0)' },

  { id: 'W_BCD_HU_Q1_H', from: 'L-B-B50', to: 'L-B-B44', color: '#22c55e', signal: '时个 Q1 → 44 列', step: 27, desc: 'L-B-B50 → L-B-B44' },
  { id: 'W_BCD_HU_Q1_UP', from: 'L-B-A44', to: 'L-M-J44', color: '#22c55e', signal: '44 列上送左中', step: 27, desc: 'L-B-A44 → L-M-J44' },
  { id: 'W_BCD_HU_A1', from: 'L-M-I44', to: 'L-M-I47', color: '#22c55e', signal: '时个 Q1 → A1', step: 27, desc: 'L-M-I44 → L-M-I47 (A1)' },

  { id: 'W_BCD_HU_Q2_H', from: 'L-B-A51', to: 'L-B-A45', color: '#22c55e', signal: '时个 Q2 → 45 列', step: 27, desc: 'L-B-A51 → L-B-A45' },
  { id: 'W_BCD_HU_Q2_UP', from: 'L-B-B45', to: 'L-M-J45', color: '#22c55e', signal: '45 列上送左中', step: 27, desc: 'L-B-B45 → L-M-J45' },
  { id: 'W_BCD_HU_A2', from: 'L-M-H45', to: 'L-M-H48', color: '#22c55e', signal: '时个 Q2 → A2', step: 27, desc: 'L-M-H45 → L-M-H48 (A2)' },

  { id: 'W_BCD_HU_A3', from: 'L-B-A52', to: 'L-M-J52', color: '#22c55e', signal: '时个 Q3 → A3', step: 27, desc: '52 列直上：L-B-A52 → L-M-J52 (A3)' },

  // Step 29: 左 CD4511 Ya~Yg -> 时十 (42~46) / 时个 (54~58) 笔段线
  { id: 'W_SEG_HT_F_UP', from: 'L-M-D36', to: 'L-T-J36', color: '#ef4444', signal: '时十 f 上送', step: 29, desc: 'L-M-D36 → L-T-J36' },
  { id: 'W_SEG_HT_F_X', from: 'L-T-E36', to: 'L-T-F36', color: '#ef4444', signal: '时十 f 跨槽', step: 29, desc: 'L-T-E36 ↔ L-T-F36' },
  { id: 'W_SEG_HT_F_H', from: 'L-T-B36', to: 'L-T-B43', color: '#ef4444', signal: '时十 Yf → f (43)', step: 29, desc: 'L-T-B36 → L-T-B43' },
  { id: 'W_SEG_HT_G_UP', from: 'L-M-D37', to: 'L-T-J37', color: '#ef4444', signal: '时十 g 上送', step: 29, desc: 'L-M-D37 → L-T-J37' },
  { id: 'W_SEG_HT_G_X', from: 'L-T-E37', to: 'L-T-F37', color: '#ef4444', signal: '时十 g 跨槽', step: 29, desc: 'L-T-E37 ↔ L-T-F37' },
  { id: 'W_SEG_HT_G_H', from: 'L-T-C37', to: 'L-T-C42', color: '#ef4444', signal: '时十 Yg → g (42)', step: 29, desc: 'L-T-C37 → L-T-C42' },
  { id: 'W_SEG_HT_A_UP', from: 'L-M-D38', to: 'L-T-J38', color: '#ef4444', signal: '时十 a 上送', step: 29, desc: 'L-M-D38 → L-T-J38' },
  { id: 'W_SEG_HT_A_X', from: 'L-T-E38', to: 'L-T-F38', color: '#ef4444', signal: '时十 a 跨槽', step: 29, desc: 'L-T-E38 ↔ L-T-F38' },
  { id: 'W_SEG_HT_A_H', from: 'L-T-D38', to: 'L-T-D45', color: '#ef4444', signal: '时十 Ya → a (45)', step: 29, desc: 'L-T-D38 → L-T-D45' },
  { id: 'W_SEG_HT_B_UP', from: 'L-M-D39', to: 'L-T-J39', color: '#ef4444', signal: '时十 b 上送', step: 29, desc: 'L-M-D39 → L-T-J39' },
  { id: 'W_SEG_HT_B_X', from: 'L-T-E39', to: 'L-T-F39', color: '#ef4444', signal: '时十 b 跨槽', step: 29, desc: 'L-T-E39 ↔ L-T-F39' },
  { id: 'W_SEG_HT_B_H', from: 'L-T-A39', to: 'L-T-A46', color: '#ef4444', signal: '时十 Yb → b (46)', step: 29, desc: 'L-T-A39 → L-T-A46' },
  { id: 'W_SEG_HT_C_H', from: 'L-M-B40', to: 'L-M-B45', color: '#ef4444', signal: '时十 Yc → 45 列', step: 29, desc: 'L-M-B40 → L-M-B45' },
  { id: 'W_SEG_HT_C_UP', from: 'L-M-D45', to: 'L-T-J45', color: '#ef4444', signal: '时十 Yc → c (45)', step: 29, desc: 'L-M-D45 → L-T-J45' },
  { id: 'W_SEG_HT_D_H', from: 'L-M-C41', to: 'L-M-C43', color: '#ef4444', signal: '时十 Yd → 43 列', step: 29, desc: 'L-M-C41 → L-M-C43' },
  { id: 'W_SEG_HT_D_UP', from: 'L-M-D43', to: 'L-T-J43', color: '#ef4444', signal: '时十 Yd → d (43)', step: 29, desc: 'L-M-D43 → L-T-J43' },
  { id: 'W_SEG_HT_E_UP', from: 'L-M-D42', to: 'L-T-J42', color: '#ef4444', signal: '时十 Ye → e (42)', step: 29, desc: '42 列直上：L-M-D42 → L-T-J42' },

  { id: 'W_SEG_HU_F_UP', from: 'L-M-D48', to: 'L-T-J48', color: '#ef4444', signal: '时个 f 上送', step: 29, desc: 'L-M-D48 → L-T-J48' },
  { id: 'W_SEG_HU_F_X', from: 'L-T-E48', to: 'L-T-F48', color: '#ef4444', signal: '时个 f 跨槽', step: 29, desc: 'L-T-E48 ↔ L-T-F48' },
  { id: 'W_SEG_HU_F_H', from: 'L-T-B48', to: 'L-T-B55', color: '#ef4444', signal: '时个 Yf → f (55)', step: 29, desc: 'L-T-B48 → L-T-B55' },
  { id: 'W_SEG_HU_G_UP', from: 'L-M-D49', to: 'L-T-J49', color: '#ef4444', signal: '时个 g 上送', step: 29, desc: 'L-M-D49 → L-T-J49' },
  { id: 'W_SEG_HU_G_X', from: 'L-T-E49', to: 'L-T-F49', color: '#ef4444', signal: '时个 g 跨槽', step: 29, desc: 'L-T-E49 ↔ L-T-F49' },
  { id: 'W_SEG_HU_G_H', from: 'L-T-C49', to: 'L-T-C54', color: '#ef4444', signal: '时个 Yg → g (54)', step: 29, desc: 'L-T-C49 → L-T-C54' },
  { id: 'W_SEG_HU_A_UP', from: 'L-M-D50', to: 'L-T-J50', color: '#ef4444', signal: '时个 a 上送', step: 29, desc: 'L-M-D50 → L-T-J50' },
  { id: 'W_SEG_HU_A_X', from: 'L-T-E50', to: 'L-T-F50', color: '#ef4444', signal: '时个 a 跨槽', step: 29, desc: 'L-T-E50 ↔ L-T-F50' },
  { id: 'W_SEG_HU_A_H', from: 'L-T-D50', to: 'L-T-D57', color: '#ef4444', signal: '时个 Ya → a (57)', step: 29, desc: 'L-T-D50 → L-T-D57' },
  { id: 'W_SEG_HU_B_UP', from: 'L-M-D51', to: 'L-T-J51', color: '#ef4444', signal: '时个 b 上送', step: 29, desc: 'L-M-D51 → L-T-J51' },
  { id: 'W_SEG_HU_B_X', from: 'L-T-E51', to: 'L-T-F51', color: '#ef4444', signal: '时个 b 跨槽', step: 29, desc: 'L-T-E51 ↔ L-T-F51' },
  { id: 'W_SEG_HU_B_H', from: 'L-T-A51', to: 'L-T-A58', color: '#ef4444', signal: '时个 Yb → b (58)', step: 29, desc: 'L-T-A51 → L-T-A58' },
  { id: 'W_SEG_HU_C_H', from: 'L-M-B52', to: 'L-M-B57', color: '#ef4444', signal: '时个 Yc → 57 列', step: 29, desc: 'L-M-B52 → L-M-B57' },
  { id: 'W_SEG_HU_C_UP', from: 'L-M-D57', to: 'L-T-J57', color: '#ef4444', signal: '时个 Yc → c (57)', step: 29, desc: 'L-M-D57 → L-T-J57' },
  { id: 'W_SEG_HU_D_H', from: 'L-M-C53', to: 'L-M-C55', color: '#ef4444', signal: '时个 Yd → 55 列', step: 29, desc: 'L-M-C53 → L-M-C55' },
  { id: 'W_SEG_HU_D_UP', from: 'L-M-D55', to: 'L-T-J55', color: '#ef4444', signal: '时个 Yd → d (55)', step: 29, desc: 'L-M-D55 → L-T-J55' },
  { id: 'W_SEG_HU_E_UP', from: 'L-M-D54', to: 'L-T-J54', color: '#ef4444', signal: '时个 Ye → e (54)', step: 29, desc: '54 列直上：L-M-D54 → L-T-J54' },

];

export const STEPS = [
  // Module 1..4 (右半板 1..18 步)
  {
    id: 1, module: 1, zoom: 'wide',
    title: '铺设中缝 6 条电源短桥、中段过桥与右缘 60/62 列垂直串联',
    desc: '将 ⏚(3列) 与 V1(7列) 引入 L-R2，打通左/右板 R2/R3/R4 中段第 5↔6 组过桥并用 6 根短桥直跨中缝 62↔3 列，再沿右板最外缘 59~62 列串联打通 R2↔R3↔R4 电源/地轨。',
    tip: '全板 R2/R3/R4 上行均作为 0(GND)、下行均作为 1(+5V)，顶部 R1B 专留给跨板小时同步时钟总线。',
  },
  {
    id: 2, module: 1, zoom: '555',
    title: '右底 B55~58 插入 LM555 并连接供电、/RESET 与右 C 形绕线',
    desc: '在右底宽条 B 55~58 列跨槽插入 LM555（缺口朝左），接入 R3B (+5V)、R4T (GND) 与 R4B (/RESET=+5V)，并在 59 列用 C 形绕线短接 Pin 6 与 Pin 2。',
    tip: '不从芯片顶部飞线；Pin 4 必须接 +5V 才允许振荡。',
  },
  {
    id: 3, module: 1, zoom: '555',
    title: '安装 555 定时网 RA (1.5k)、RB (2.4k) 与 220μF',
    desc: '插入 RA (B-B53↔B56)、RB (B-C56↔B57) 与极性电解电容 220μF（负极 B-I55，正极 B-I56）。',
    tip: '周期 T ≈ 0.7(RA+2RB)C ≈ 0.97s，实测频率约 1.04Hz。',
  },
  {
    id: 4, module: 1, zoom: '555',
    title: '安装 560Ω + 秒闪 LED，验收 1Hz 起振',
    desc: '在 Pin 3 (OUT) 接入 560Ω (B-G57↔G53) 与红色 LED (B-H53→R4T-9-2)，确认秒闪 LED 正常闪烁。',
    tip: '逐级调试第 1 步：秒信号稳定后，再搭建右顶秒计数器。',
  },
  {
    id: 5, module: 2, zoom: 'sec',
    title: '右顶插入两片秒 74LS163 (T35~42 / T49~56) 与右中 74LS00 (M42~48)',
    desc: '在右顶宽条插入秒十位与秒个位 74LS163，在右中插入公用四与非门 74LS00，并全部接入 R2/R3 供电与地。',
    tip: '74LS00 顶排门 4/3 向上就近服务秒计数，底排门 2/1 向下就近服务分计数，上下不交叉。',
  },
  {
    id: 6, module: 2, zoom: 'sec',
    title: '将右顶两片秒计数器 CTP、CTT、/LD 全部拉高 (+5V)',
    desc: '分别经 41/43 列（秒十位）与 55/58 列（秒个位）把 CTP (Pin 7)、CTT (Pin 10) 与 /LD (Pin 9) 接入 R2B (+5V)。',
    tip: '两片均工作在正常同步加计数模式。',
  },
  {
    id: 7, module: 2, zoom: 'sec',
    title: '1Hz 沿 64 列上传秒个位 CP，并用 74LS00 门4 构成模 10',
    desc: '把右底 555 1Hz OUT 引至 64 列垂直上传右顶入秒个位 CP (50列)；取 SU.Q0 (经44列) 与 SU.Q3 (经57列) 入门4 (4A/4B)，4Y (45列) 同时送往秒个位 /CR 与秒十位 CP。',
    tip: '74LS163 同步清零使得 9→0 跳变沿精确上升触发十位 +1。',
  },
  {
    id: 8, module: 2, zoom: 'sec',
    title: '用 74LS00 门3 实现秒十位模 6，并经 33 列下传 1/60Hz 进位',
    desc: '取秒十位 Q0 (经46列) 与 Q2 (经47列) 入门3 (3B/3A)，3Y (48→33列) 回送秒十位 /CR 构成模 6，并沿 33 列垂直下传至右底 B 区。',
    tip: '至此完成 1/60Hz 秒分频。',
  },
  {
    id: 9, module: 2, zoom: 'sec',
    title: '阶段检查：秒 Mod-60 (00 → 59 → 00)',
    desc: '可在右侧逻辑分析仪开启 5×/20× 倍速检查秒计数器精确走时与 33 列 1/60Hz 进位边沿。',
    tip: '本步为观察验收，确认后点击下一步继续搭分计数器。',
  },
  {
    id: 10, module: 3, zoom: 'min',
    title: '右底居中插入两片分 74LS163 (B24~31 / B37~44) 并接通供电',
    desc: '在右底 24~31、37~44 列插入分十位与分个位 74LS163，分别就近接入 R3B/R4B (+5V) 与 R4T (GND) 并拉高 CTP/CTT//LD。',
    tip: '由于 R4B 改为 +5V 电源轨，分计数器 CTP 可直接向下插接 R4B。',
  },
  {
    id: 11, module: 3, zoom: 'min',
    title: '用 74LS00 门2 构成“分个位模 10”并向分十位进位',
    desc: '将分个位 Q0 (经45列) 与 Q3 (经46列) 上送至中区门2 (2A/2B)，2Y 经 47 列下传控制分个位 /CR (37列) 与分十位 CP (25列)。',
    tip: '45/46/47 三列紧邻对齐 74LS00 门2 引脚。',
  },
  {
    id: 12, module: 3, zoom: 'min',
    title: '用 74LS00 门1 构成“分十位模 6”并在 32 列输出 1/3600Hz 进位',
    desc: '将分十位 Q0 (经34列) 与 Q2 (经35列) 送入门1 (1A/1B)，1Y 经 32 列下传回送分十位 /CR (24列) 并备好 1/3600Hz 小时脉冲。',
    tip: '当分走到 59 时 1Y=0，59→00 上升沿将通知小时计数 +1。',
  },
  {
    id: 13, module: 3, zoom: 'min',
    title: '接通秒进位 → 分个位时钟跳线 (B-G33 → B-G38)',
    desc: '把分个位 CP (B-G38) 直接接入 B-G33 (1/60Hz 秒进位)，完成秒→分异步级联。',
    tip: '确认秒走到 59→00 时，分个位随之同步进 1。',
  },
  {
    id: 14, module: 4, zoom: 'disp',
    title: '右中左侧插入两片 CD4511 (M3~10 / M16~23) 并接通供电与控制端',
    desc: '配置两片 CD4511 的 VDD=+5V、VSS=GND、/LT=1、/BI=1，并将 LE 并入 VSS (GND) 保持实时透明译码。',
    tip: '两片译码器移至靠近中缝的 3~23 列，为居中表盘做准备。',
  },
  {
    id: 15, module: 4, zoom: 'disp',
    title: '连接分计数器 Q0~Q3 → 右 CD4511 A0~A3 BCD 总线',
    desc: '分十位经底部 B-A..D 横线沿 3/4/8/9 列直上 4511；分个位经右底 49~52 列上传中区横接至 16~22 列。',
    tip: '注意 A0~A3 与 Q0~Q3 一一对齐。',
  },
  {
    id: 16, module: 4, zoom: 'disp',
    title: '右顶靠中缝插入分数码管 (T10~14 / T24~28) 与 560Ω 限流电阻',
    desc: '在中缝右侧 10~14、24~28 列插入共阴数码管，公共阴极经 560Ω 电阻接入 R2T (GND)。',
    tip: '切勿省去 560Ω 限流电阻。',
  },
  {
    id: 17, module: 4, zoom: 'disp',
    title: '连接右 CD4511 Ya~Yg → 分十/分个笔段直连线',
    desc: '每只 CD4511 的 f/g/a/b 从左侧 4 列跨顶槽直达，c/d/e 从中区右侧换位后垂直上行，完全不占用顶轨 R1。',
    tip: '至此右半板分秒计时与显示已就绪，顶轨 R1 保持净空留给小时时钟总线。',
  },
  {
    id: 18, module: 4, zoom: 'right',
    title: '阶段检查：分秒 00:00 → 59:59 走时',
    desc: '可在示波面板切到 60× 倍速观察分十/分个数码管从 00→59→00 翻页是否准确，确认无误后继续搭建左半板！',
    tip: '接下来 Step 19 正式跨越中缝，通过顶部 R1B 扩展到左半板小时模块。',
  },

  // ==================== Module 5: 跨板过桥 (Steps 19~20) ====================
  {
    id: 19, module: 5, zoom: 'bridge',
    title: '左板准备：核对中缝 6 条电源短桥与 R2/R3/R4 电平',
    desc: '左右半板 R2/R3/R4 已在第 1 步通过右缘串联与中缝 62↔3 列水平短桥打通；下一步经顶部 R1B 把 1/3600Hz 分钟进位送到左板。',
    tip: '中缝保持干净水平短桥，顶部 R1B 仅走小时脉冲不混电源。',
  },
  {
    id: 20, module: 5, zoom: 'bridge',
    title: '打通顶轨 R1B 跨板小时时钟总线 (31列 1/3600Hz → 左板 L-R1B)',
    desc: '将右中 32 列分进位转入 31 列垂直上送至顶轨 R1B-5-4，打通右 R1B、顶部中缝跨桥与左 L-R1B 第 5↔6 组过桥。',
    tip: '与底部 R4 不同，本版把跨板小时同步时钟总线走在了最顶层 R1B 上。',
  },

  // ==================== Module 6: 左底“时”同步 Mod-24 计数器 (Steps 21~25) ====================
  {
    id: 21, module: 6, zoom: 'hour-cnt',
    title: '左底插入门A/门B (6~22列) 与 HT/HU (35~54列) 并沿 60 列引入 R1B 同期 CP',
    desc: '左外侧放 74LS00_A (6~12列) 与 74LS00_B (16~22列)，靠中缝侧放 HT (35~42列) 与 HU (47~54列)；将 L-R1B 时钟沿 60 列直下左底同时接入 HU CP (48列) 和 HT CP (36列)！',
    tip: '与右半板左右对称倒置：逻辑门放在左侧，计数器紧贴中缝，两片共用 R1B 下传的同期时钟。',
  },
  {
    id: 22, module: 6, zoom: 'hour-cnt',
    title: '配置时个位 HU 常使能 (CTP/CTT=1)、置数初值 D=0000，时十位 /LD=1',
    desc: 'HU 的 CTT (53列) 接 L-R3B (+5V)、CTP (53列) 就近下接 L-R4B (+5V)，并行输入 D0~D3 (49~52列) 全接 GND；HT 的 /LD (42列) 接 +5V。',
    tip: '51 列处于第 8↔9 组断开缝隙上，通过 L-B-H51→H52 短桥并入 52 列一起接地！',
  },
  {
    id: 23, module: 6, zoom: 'hour-cnt',
    title: '用 74LS00_B 门3+门2 实现“时个位 Mod-10 与十位同期进位允许”',
    desc: '门B 门3 输入接 HU.Q0 (49→21) 与 HU.Q3 (52→20)，输出 3Y (~M10) 经 23 列接 HU /CR (47列)；同时经门B 门2 反相成正逻辑 M10，送到 41 列同时拉高 HT 的 CTP 和 CTT！',
    tip: '仅在 09→10 与 19→20 时钟沿，HT 的 CTP=CTT=1 才会与 HU 清零同一拍同步加 1。',
  },
  {
    id: 24, module: 6, zoom: 'hour-cnt',
    title: '用 门B 门4 + 门A 门3/门2 实现“23 → 00”同期归零逻辑',
    desc: '门B 门4 检测 HU.Q0·HU.Q1，经门A 门3 反相后与 HT.Q1 (38→34→9列) 相与非：23 点时 2Y (11列)=0 同时拉低 HT /CR (35列) 与 HU /LD (56→54列，装入 D=0000) 同期归零！',
    tip: '同时使用 HU /LD(归零) 与 /CR(进位)，精确实现 23→00 而非 24。',
  },
  {
    id: 25, module: 6, zoom: 'hour-cnt',
    title: '阶段检查：小时同步 Mod-24 (00 → 23 → 00)',
    desc: '切到 600× 倍速并打开示波面板，观察 09→10 同期进位与 23→00 精确归零（不跑出 24 点）！',
    tip: '若 09→00 十位不进位，查 41 列 D41↔G41；若跑出 24 点，查 ~M24 回零线。',
  },

  // ==================== Module 7: 左中双 CD4511 + 居中左侧小时数码管 + 全钟联调 (Steps 26~30) ====================
  {
    id: 26, module: 7, zoom: 'hour-disp',
    title: '左中靠右插入两片 CD4511 (35~42 / 47~54) 并接通供电与控制端',
    desc: '在左中 35~42 列与 47~54 列（正对下方 HT/HU）插入两片 CD4511，接通 VDD、/LT=/BI=+5V，并将 LE 并入 VSS GND。',
    tip: '左半板左侧 6~25 列保持留白，方便后续自由扩展其它数字电路实验。',
  },
  {
    id: 27, module: 7, zoom: 'hour-disp',
    title: '连接时计数器 Q0~Q3 → 左 CD4511 A0~A3 BCD 总线',
    desc: '时十位经 31/32/33 列及直上 40 列送入 4511；时个位经 46/44/45 列及直上 52 列直送右片 4511！',
    tip: 'Q3 位均从计数芯片同一列直上 4511 A3，走线整齐清晰。',
  },
  {
    id: 28, module: 7, zoom: 'hour-disp',
    title: '左顶靠中缝插入小时数码管 (T42~46 / T54~58) 与 560Ω 电阻',
    desc: '在左顶 42~46 列、54~58 列插上共阴极数码管（与右板 10~14 / 24~28 组成居中 HH:MM 四联表盘），公共端经 560Ω 接入 L-R2T GND。',
    tip: '切勿漏接 560Ω 限流保护电阻。',
  },
  {
    id: 29, module: 7, zoom: 'hour-disp',
    title: '连接左 CD4511 Ya~Yg → 时十位 & 时个位七段数码管 (a~g)',
    desc: '两位数码管分别通过 36~39 / 48~51 列跨顶槽走 f/g/a/b，c/d/e 经右端换位后垂直上行直达数码管底部引脚！',
    tip: '全板居中的 4 只 HH:MM 数码管已全部接通显示。',
  },
  {
    id: 30, module: 7, zoom: 'wide',
    title: '全板联调：24 小时走时与跨日检查',
    desc: '14 颗芯片、4 只数码管和 289 条跳线已全部就位。可以在右侧面板跳到 09:59:56 或 23:59:56，切高倍速看进位和跨日归零。',
    tip: '全板 30 步已搭完，也可以点顶栏「改线已锁」解锁后自己拔线做排错实验。',
  },

];
