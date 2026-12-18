// 在刚加载的本地页面运行此脚本，再执行 console.table(benchmarkWorkbench())。
// 测试会操作面板、撤销栈和仿真时间，结束后请刷新页面。比较版本时使用相同
// 窗口尺寸、浏览器和脚本。计时包含 JS 与同步布局，不代表 GPU 呈现帧率。
function benchmarkWorkbench(app = window.__app) {
  const { boardView: board, el } = app;
  const svg = board.svg;
  const ground = app.wires.find(w => w.id === 'W_POST_GND');
  const results = {};
  const layout = () => {
    svg.getBoundingClientRect();
    svg.getBBox();
  };

  // 一轮预热，再取五轮的中位数。每轮交替操作偶数次以恢复初始接线。
  function measure(key, n, op) {
    const samples = [];
    for (let round = 0; round <= 5; round++) {
      const t = performance.now();
      for (let i = 0; i < n; i++) op(i);
      const elapsed = performance.now() - t;
      if (round) samples.push(elapsed);
    }
    const ms = samples.slice().sort((a, b) => a - b)[2];
    results[key] = { n, ms, samples };
  }

  app.setMode('free');
  app.setActiveTab('diag');
  app.setTool('wire');
  measure('edit', 12, () => {
    app._handleToggleWire(ground.id);
    layout();
  });
  measure('hover', 50, i => {
    board.setHoverTarget(i % 2 ? 'POST-GND' : 'POST-V1', app.lastAnalysis);
    layout();
  });
  board.setHoverTarget(null, app.lastAnalysis);
  measure('wire', 48, i => {
    ground.enabled = Boolean(i % 2);
    board.renderWires(app.wires, board._latestState);
    layout();
  });

  app.setMode('guide');
  measure('guide', 12, i => {
    app.goToStep(1 + i * 2);
    board.cancelViewTransition();
    layout();
  });
  app.goToStep(30);
  board.cancelViewTransition();
  board.setZoomMode('wide');
  el.btnBrowse.click();
  const rulers = document.querySelector('#btn-rulers-toggle');
  rulers.click();
  const box = svg.getBoundingClientRect();
  measure('zoom', 60, i => {
    svg.dispatchEvent(new WheelEvent('wheel', {
      clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
      deltaY: i % 2 ? 30 : -30, bubbles: true, cancelable: true,
    }));
    layout();
  });
  rulers.click();
  board.setZoomMode('wide');

  // 用固定的时间戳同步驱动原有帧回调，排除显示器刷新率与后台调度差异。
  const original = window.requestAnimationFrame;
  let frame;
  let ts = 0;
  const step = () => frame(ts += 1000 / 60);
  function draw(i) {
    step();
    if (i % 10 === 9) el.scopeCanvas.getContext('2d').getImageData(0, 0, 1, 1);
  }
  try {
    app.setPaused(false);
    window.requestAnimationFrame = fn => { frame = fn; return -1; };
    app._startLoop();
    for (let i = 0; i < 1200; i++) step();
    measure('clock', 18000, step);
    app.speedMultiplier = 600;
    measure('fast', 900, step);
    app.speedMultiplier = 1;
    for (let i = 0; i < 1200; i++) step();
    app.setActiveTab('scope');
    measure('logic', 120, draw);
    app.setScopeMode('analog');
    measure('analog', 120, draw);
    app.setActiveTab('pinout');
    measure('pins', 6000, step);
  } finally {
    window.requestAnimationFrame = original;
    app._lastFrameTime = null;
  }
  return results;
}
