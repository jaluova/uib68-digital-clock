import test from 'node:test';
import assert from 'node:assert/strict';
import { cloneInitialState } from '../src/app.js';
import { buildAllHoles } from '../src/uib68.js';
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
