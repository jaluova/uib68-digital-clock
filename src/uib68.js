/**
 * UIB-68 双半区整板精确孔位几何与内部导通引擎
 * 物理结构（左半区 + 右半区对称双板，各 64 列 + 4 条分段窄轨 + 3 条宽条）：
 * - 左半区 ID 前缀 "L-" (如 L-T-A16, L-M-E9, L-B-F46, L-R2T-10-5)
 * - 右半区保持原始 ID (T-A1..64, M-A1..64, B-A1..64, R1..R4)
 * - R2 / R3 / R4 上行 = 0 (GND)，R2 / R3 / R4 下行 = 1 (+5V)；
 * - R1 下行 (R1B) 在整机中专用于「分钟进位 (1/3600Hz) / 跨板小时时钟总线」，右→左直驱两片时 74LS163 CP
 */

export const RAIL_GROUP_START_COLS = [3, 9, 15, 21, 27, 34, 40, 46, 52, 58];
export const TOP_ROWS = ['A', 'B', 'C', 'D', 'E'];
export const BOT_ROWS = ['F', 'G', 'H', 'I', 'J'];

export const BOARD_LAYOUT = {
  colPitch: 18,
  rowPitch: 18,
  leftBoardStartX: 62,
  rightBoardStartX: 1254,
};

// 垂直基准坐标 (SVG 单位，左右半板完全水平对齐)
BOARD_LAYOUT.r1TopY = 518;
BOARD_LAYOUT.tTopY = 600;
BOARD_LAYOUT.tBotY = BOARD_LAYOUT.tTopY + 130; // 730
BOARD_LAYOUT.r2TopY = 864;

BOARD_LAYOUT.mTopY = 946;
BOARD_LAYOUT.mBotY = BOARD_LAYOUT.mTopY + 130; // 1076
BOARD_LAYOUT.r3TopY = 1210;

BOARD_LAYOUT.bTopY = 1292;
BOARD_LAYOUT.bBotY = BOARD_LAYOUT.bTopY + 130; // 1422
BOARD_LAYOUT.r4TopY = 1556;

BOARD_LAYOUT.boardBottomY = 1674;
BOARD_LAYOUT.boardRightX = BOARD_LAYOUT.rightBoardStartX + 63 * BOARD_LAYOUT.colPitch + 46; // 2434

export function colToX(colFloat, half = 'R') {
  const base = half === 'L' ? BOARD_LAYOUT.leftBoardStartX : BOARD_LAYOUT.rightBoardStartX;
  return base + (colFloat - 1) * BOARD_LAYOUT.colPitch;
}

export function colToRailSlot(col) {
  for (let g = 1; g <= RAIL_GROUP_START_COLS.length; g++) {
    const start = RAIL_GROUP_START_COLS[g - 1];
    if (col >= start && col <= start + 4) {
      return { g, h: col - start + 1 };
    }
  }
  return null;
}

export function buildAllHoles() {
  const holes = new Map();

  // 1. 左上角供电接线柱
  holes.set('POST-GND', {
    id: 'POST-GND',
    kind: 'post',
    label: '实验台 GND (0V) 接线柱',
    x: colToX(3, 'L'),
    y: 392,
    internalBus: 'BUS:POST-GND',
  });
  holes.set('POST-V1', {
    id: 'POST-V1',
    kind: 'post',
    label: '实验台 V1 (+5V) 接线柱',
    x: colToX(7, 'L'),
    y: 392,
    internalBus: 'BUS:POST-V1',
  });

  const rails = [
    { prefix: 'R1', name: '顶部窄轨1 (T备用 / B小时CP)', yTop: BOARD_LAYOUT.r1TopY, yBot: BOARD_LAYOUT.r1TopY + BOARD_LAYOUT.rowPitch },
    { prefix: 'R2', name: '上中窄轨2 (0 GND / 1 +5V)', yTop: BOARD_LAYOUT.r2TopY, yBot: BOARD_LAYOUT.r2TopY + BOARD_LAYOUT.rowPitch },
    { prefix: 'R3', name: '中下窄轨3 (0 GND / 1 +5V)', yTop: BOARD_LAYOUT.r3TopY, yBot: BOARD_LAYOUT.r3TopY + BOARD_LAYOUT.rowPitch },
    { prefix: 'R4', name: '底部窄轨4 (0 GND / 1 +5V)', yTop: BOARD_LAYOUT.r4TopY, yBot: BOARD_LAYOUT.r4TopY + BOARD_LAYOUT.rowPitch },
  ];

  const wideDefs = [
    { prefix: 'T', name: '顶宽条 T', topY: BOARD_LAYOUT.tTopY, botY: BOARD_LAYOUT.tBotY },
    { prefix: 'M', name: '中宽条 M', topY: BOARD_LAYOUT.mTopY, botY: BOARD_LAYOUT.mBotY },
    { prefix: 'B', name: '底宽条 B', topY: BOARD_LAYOUT.bTopY, botY: BOARD_LAYOUT.bBotY },
  ];

  for (const halfKey of ['L', 'R']) {
    const idPrefix = halfKey === 'L' ? 'L-' : '';
    const halfLabel = halfKey === 'L' ? '左板' : '右板';

    // 4 条窄轨 (10 组 × 5 孔，5↔6 组间断开)
    for (const rail of rails) {
      for (const [rowKey, rowName, y] of [
        ['T', '上行', rail.yTop],
        ['B', '下行', rail.yBot],
      ]) {
        for (let g = 1; g <= 10; g++) {
          const startCol = RAIL_GROUP_START_COLS[g - 1];
          const seg = g <= 5 ? 'L' : 'R';
          const busId = `BUS:${idPrefix}${rail.prefix}-${rowKey}-${seg}`;
          for (let h = 1; h <= 5; h++) {
            const colApprox = startCol + (h - 1);
            const id = `${idPrefix}${rail.prefix}${rowKey}-${g}-${h}`;
            holes.set(id, {
              id,
              kind: 'rail',
              boardHalf: halfKey,
              rail: rail.prefix,
              rowKey,
              group: g,
              holeInGroup: h,
              colApprox,
              x: colToX(colApprox, halfKey),
              y,
              internalBus: busId,
              label: `${halfLabel} ${rail.name} · ${rowName} G${g}-${h} (${colApprox}列)`,
            });
          }
        }
      }
    }

    // 3 条宽条 (T, M, B) 各 64 列 × 10 行 (A..E / F..J)
    for (const st of wideDefs) {
      for (let col = 1; col <= 64; col++) {
        const x = colToX(col, halfKey);
        TOP_ROWS.forEach((r, idx) => {
          const id = `${idPrefix}${st.prefix}-${r}${col}`;
          holes.set(id, {
            id,
            kind: 'strip',
            boardHalf: halfKey,
            strip: st.prefix,
            row: r,
            col,
            x,
            y: st.topY + idx * BOARD_LAYOUT.rowPitch,
            internalBus: `BUS:${idPrefix}${st.prefix}-TOP-${col}`,
            label: `${halfLabel} ${st.name} ${r}${col} (上五孔连通 ${st.prefix}-A${col}~E${col})`,
          });
        });
        BOT_ROWS.forEach((r, idx) => {
          const id = `${idPrefix}${st.prefix}-${r}${col}`;
          holes.set(id, {
            id,
            kind: 'strip',
            boardHalf: halfKey,
            strip: st.prefix,
            row: r,
            col,
            x,
            y: st.botY + idx * BOARD_LAYOUT.rowPitch,
            internalBus: `BUS:${idPrefix}${st.prefix}-BOT-${col}`,
            label: `${halfLabel} ${st.name} ${r}${col} (下五孔连通 ${st.prefix}-F${col}~J${col})`,
          });
        });
      }
    }
  }

  return holes;
}

export class UnionFind {
  constructor() {
    this.parent = new Map();
    this.rank = new Map();
  }
  find(x) {
    let p = this.parent.get(x);
    if (p === undefined) {
      this.parent.set(x, x);
      this.rank.set(x, 0);
      return x;
    }
    while (p !== x) {
      const gp = this.parent.get(p);
      if (gp !== p) this.parent.set(x, gp);
      x = p;
      p = gp;
    }
    return x;
  }
  union(a, b) {
    let ra = this.find(a);
    let rb = this.find(b);
    if (ra === rb) return;
    const rankA = this.rank.get(ra) || 0;
    const rankB = this.rank.get(rb) || 0;
    if (rankA < rankB) {
      this.parent.set(ra, rb);
    } else if (rankA > rankB) {
      this.parent.set(rb, ra);
    } else {
      this.parent.set(rb, ra);
      this.rank.set(ra, rankA + 1);
    }
  }
}

// A bus is already electrically continuous before any jumpers are installed.
// Keep its first hole and original union rank so the public net names do not
// change. The fixed board can reuse this index across edits and undo/redo.
const boardBuses = new WeakMap();

function sameLayout(layout, holes) {
  if (!layout || layout.ids.length !== holes.size) return false;
  let i = 0;
  for (const [id, hole] of holes) {
    if (id !== layout.ids[i] || hole.internalBus !== layout.buses[i]) return false;
    i++;
  }
  return true;
}

function indexBuses(holes) {
  const cached = boardBuses.get(holes);
  if (sameLayout(cached, holes)) return cached;
  const buses = [];
  const first = new Map();
  const ids = [];
  const busOf = new Map();
  const rank = new Map();
  for (const [id, hole] of holes) {
    const key = hole.internalBus;
    if (!first.has(key)) {
      first.set(key, id);
      rank.set(id, 0);
    } else {
      rank.set(first.get(key), 1);
    }
    ids.push(id);
    buses.push(key);
    busOf.set(id, first.get(key));
  }
  const layout = { ids, buses, busOf, rank };
  boardBuses.set(holes, layout);
  return layout;
}

/** 求解全板真实电气连通网络 (Union-Find) */
export function buildElectricalNets(holes, wires) {
  const { ids, busOf, rank } = indexBuses(holes);
  const uf = new UnionFind();
  uf.rank = new Map(rank);
  for (const id of rank.keys()) uf.parent.set(id, id);
  for (const w of wires) {
    if (w.enabled === false) continue;
    const a = busOf.get(w.from);
    const b = busOf.get(w.to);
    if (a !== undefined && b !== undefined) uf.union(a, b);
  }

  const roots = new Map();
  for (const id of rank.keys()) roots.set(id, uf.find(id));
  const holeNet = new Map();
  const netHoles = new Map();
  for (const id of ids) {
    const root = roots.get(busOf.get(id));
    holeNet.set(id, root);
    let group = netHoles.get(root);
    if (!group) {
      group = [];
      netHoles.set(root, group);
    }
    group.push(id);
  }

  // Analysis only uses the two maps. Expand the full disjoint set on demand
  // for callers that also need to query or join individual holes.
  let expanded;
  return {
    holeNet,
    netHoles,
    get uf() {
      if (!expanded) {
        expanded = new UnionFind();
        for (const id of ids) {
          expanded.parent.set(id, roots.get(busOf.get(id)));
          expanded.rank.set(id, uf.rank.get(id) ?? 0);
        }
      }
      return expanded;
    },
  };
}
