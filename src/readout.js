// 六位读数直接使用仿真的数码管字形与秒计数器，不另设时钟。
const GLYPHS = {
  0: 'abcdef', 1: 'bc', 2: 'abdeg', 3: 'abcdg', 4: 'bcfg',
  5: 'acdfg', 6: 'acdefg', 7: 'abc', 8: 'abcdefg', 9: 'abcdfg',
  '-': 'g', '?': 'abeg',
};

export function createReadout(svg) {
  const add = (parent, tag, attrs) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    parent.append(node);
    return node;
  };
  const positions = [[4,0,0], [34,3,90], [34,30,90], [4,54,0], [4,30,90], [4,3,90], [4,27,0]];
  const digits = [0, 43, 96, 139, 192, 235].map(x => {
    const group = add(svg, 'g', { transform: 'translate(' + x + ' 0)' });
    return positions.map(([dx, dy, angle]) => add(group, 'path', {
      transform: 'translate(' + dx + ' ' + dy + ') rotate(' + angle + ')',
      d: 'M0 2.5 2.5 0H23L25.5 2.5 23 5H2.5Z',
    }));
  });
  for (const cx of [86, 182]) {
    for (const cy of [18, 40]) add(svg, 'circle', { cx, cy, r: 3, class: 'lit' });
  }
  let previous = '';
  return (text) => {
    if (text === previous) return;
    digits.forEach((bars, i) => {
      if (text[i] === previous[i]) return;
      const mask = GLYPHS[text[i]] || GLYPHS['?'];
      bars.forEach((bar, j) => bar.classList.toggle('lit', mask.includes('abcdefg'[j])));
    });
    previous = text;
  };
}
