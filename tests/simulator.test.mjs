import test from 'node:test';
import assert from 'node:assert/strict';
import { cloneInitialState } from '../src/app.js';
import { buildAllHoles, buildElectricalNets } from '../src/uib68.js';
import { MODULES, STEPS } from '../src/steps.js';
import { analyzeCircuit, SimEngine } from '../src/circuit.js';
import { verifyModule } from '../src/verify.js';

const holes = buildAllHoles();

test('逐步装入标准电路，检查短路和各模块验收', () => {
  const { components, wires } = cloneInitialState();
  assert.equal(STEPS.length, 30);
  assert.equal(wires.length, 289);
  assert.equal(components.filter(c => c.kind === 'ic').length, 14);
  let verified = 0;
  for (const { id } of STEPS) {
    for (const item of [...components, ...wires]) item.enabled = item.step <= id;
    const analysis = analyzeCircuit(holes, wires, components, true);
    assert.equal(analysis.vccGndShort, false, '第 ' + id + ' 步');
    const mod = MODULES.find(m => m.range[1] === id);
    if (!mod) continue;
    const result = verifyModule(mod.id, { wires, components, powerOn: true, analysis });
    assert.ok(result.passed, result.headline);
    verified++;
  }
  assert.equal(verified, 7);
});

test('整天 86400 个秒脉冲，逐秒检查计数，每分钟检查数码管显示', () => {
  const { components, wires } = cloneInitialState();
  const analysis = analyzeCircuit(holes, wires, components, true);
  const sim = new SimEngine();
  sim.setPresetTime(0, 0, 0);
  sim.propagateDigital(analysis, false, true);
  const pad = n => String(n).padStart(2, '0');
  for (let n = 1; n <= 86400; n++) {
    assert.ok(sim.pulseOnce(analysis));
    const h = Math.floor(n / 3600) % 24;
    const m = Math.floor(n / 60) % 60;
    const regs = sim.regs;
    assert.equal(regs.L_B_163_HT * 10 + regs.L_B_163_HU, h);
    assert.equal(regs.B_163_MT * 10 + regs.B_163_MU, m);
    assert.equal(regs.M_163_ST * 10 + regs.M_163_SU, n % 60);
    if (n % 60 === 0) {
      const digits = ['L_DISP_HT', 'L_DISP_HU', 'DISP_MT', 'DISP_MU'];
      assert.equal(digits.map(k => sim.dispSegs[k].glyph).join(''), pad(h) + pad(m));
    }
  }
});

test('断电和电源短接均不能通过验收或驱动秒脉冲', () => {
  for (const powerOn of [false, true]) {
    const { components, wires } = cloneInitialState();
    if (powerOn) wires.push({ id: 'short', from: 'L-R2T-1-1', to: 'L-R2B-1-5', enabled: true });
    const analysis = analyzeCircuit(holes, wires, components, powerOn);
    assert.equal(analysis.vccGndShort, powerOn);
    assert.equal(new SimEngine().pulseOnce(analysis), false);
    assert.equal(verifyModule(7, { wires, components, powerOn, analysis }).passed, false);
  }
});

test('重复接线、断线和更改铜片时，旧网表保持独立', () => {
  const board = new Map([['a', { internalBus: 1 }], ['b', { internalBus: 1 }],
    ['c', { internalBus: 2 }], ['d', { internalBus: 2 }]]);
  const jumper = { from: 'd', to: 'b', enabled: true };
  const joined = buildElectricalNets(board, [jumper]);
  jumper.enabled = false;
  const split = buildElectricalNets(board, [jumper]);
  assert.deepEqual(joined.netHoles.get('c'), ['a', 'b', 'c', 'd']);
  assert.deepEqual(split.netHoles.get('a'), ['a', 'b']);
  assert.equal(joined.uf.find('b'), 'c');
  assert.equal(split.uf.find('b'), 'a');
  split.uf.union('b', 'd');
  assert.equal(split.uf.find('c'), 'a');
  assert.equal(buildElectricalNets(board, [jumper]).uf.find('c'), 'c');
  board.get('b').internalBus = 2;
  assert.deepEqual(buildElectricalNets(board, []).netHoles.get('b'), ['b', 'c', 'd']);
});

test('连续走时跨日，滑动窗口保留原始采样和所有逻辑跳变', () => {
  const { wires, components } = cloneInitialState();
  const analysis = analyzeCircuit(holes, wires, components, true);
  const sim = new SimEngine();
  sim.setPresetTime(23, 59, 56);
  sim.propagateDigital(analysis, false);
  let sawMidnight = false;
  for (let i = 0; i < 2400; i++) {
    sim.step(1 / 60, analysis);
    if (Object.values(sim.regs).every(value => value === 0)) sawMidnight = true;
  }
  assert.ok(sawMidnight);
  const logic = sim.logicHistory;
  const analog = sim.analogHistory;
  for (const [data, duration] of [[logic, sim.maxLogicWindow], [analog, sim.maxAnalogWindow]]) {
    assert.ok(Math.abs(data.length - 480 * duration) <= 1);
    assert.equal(data.at(-1).t, sim.simTime);
    assert.ok(data[0].t >= sim.simTime - duration);
  }
  assert.deepEqual(logic.slice(-analog.length).map(p => p.t), analog.map(p => p.t));
  const keys = Object.keys(logic[0]).filter(k => k !== 't');
  const expected = logic.filter((point, i) => i === 0 || i === logic.length - 1 ||
    keys.some(k => point[k] !== logic[i - 1][k]));
  assert.deepEqual(sim.logicTrace(), expected);

  // A long jump evicts the old samples even if the signal stays constant.
  sim.step(3.5, analysis);
  for (let i = 0; i < 20; i++) sim.pulseOnce(analysis);
  assert.deepEqual(sim.logicTrace(), sim.logicHistory);
  sim.reset();
  assert.deepEqual(sim.logicTrace(), []);
  assert.deepEqual(sim.analogHistory, []);
});

test('稳定电平下置数、断电和重新接线立即更新显示及探针', () => {
  const { wires, components } = cloneInitialState();
  const sim = new SimEngine();
  const full = analyzeCircuit(holes, wires, components, true);
  sim.step(0.01, full);
  sim.setPresetTime(12, 34, 56);
  sim.step(0.001, full);
  const digits = ['L_DISP_HT', 'L_DISP_HU', 'DISP_MT', 'DISP_MU'];
  const readout = () => digits.map(k => sim.dispSegs[k].glyph).join('');
  assert.equal(readout(), '1234');
  const off = analyzeCircuit(holes, wires, components, false);
  sim.step(0.001, off);
  assert.ok(digits.every(k => !sim.dispSegs[k].lit));
  assert.equal(sim.pulseOnce(off), false);
  const wire = wires.find(w => w.id === 'W_POST_GND');
  wire.enabled = false;
  const disconnected = analyzeCircuit(holes, wires, components, true);
  sim.step(0.001, disconnected);
  assert.equal(sim.pulseOnce(disconnected), false);
  sim.step(0.001, full);
  assert.equal(sim.netLevels.get(full.vccPostNet), 1);
  assert.equal(sim.netLevels.get(full.gndPostNet), 0);
  assert.equal(readout(), '0000');
});
