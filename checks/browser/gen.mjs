// Markdown documents of a given size, shaped like lecture notes, for the checks
// and measurements that need a long document. The same size and profile always
// give the same text.
// profile 'prose': mostly text, a formula now and then. 'math': formulas in most sentences.
const WORDS = 'the estimator variance bound holds under mild conditions on kernel operator sequence converges almost surely when sample size grows and noise remains bounded by constant independent of dimension we now show that this rate cannot be improved in general without further assumptions about spectrum'.split(' ');
const TEX = ['\\frac{a}{\\sqrt{b}}', 'x_{t+1} = A x_t + \\varepsilon_t', '\\mathbb{E}_{x \\sim p}[\\log q_\\theta(x)]', '\\sum_{i=1}^n \\lambda_i^2', '\\|x\\|_2 \\leq C', '\\alpha \\in (0,1)', 'O(n^{-1/2})', '\\hat{\\theta}_n \\to \\theta^\\star'];

export function generate(targetBytes, profile = 'prose') {
  let seed = 42;
  const random = () => (seed = (seed * 1664525 + 1013904223) % 4294967296) / 4294967296;
  const pick = (list) => list[Math.floor(random() * list.length)];
  const mathEvery = profile === 'math' ? 0.12 : 0.02; // chance that a word is followed by inline math
  const sentence = () => {
    let s = '';
    const n = 8 + Math.floor(random() * 18);
    for (let i = 0; i < n; i++) {
      s += pick(WORDS) + ' ';
      if (random() < mathEvery) s += `$${pick(TEX)}$ `;
    }
    return s.trim().replace(/^./, (c) => c.toUpperCase()) + '.';
  };
  const paragraph = () => Array.from({ length: 2 + Math.floor(random() * 5) }, sentence).join(' ');
  const parts = [];
  let size = 0;
  let section = 0;
  while (size < targetBytes) {
    const roll = random();
    let part;
    if (roll < 0.06) part = `## Section ${++section}: ${pick(WORDS)} ${pick(WORDS)}`;
    else if (roll < (profile === 'math' ? 0.30 : 0.12)) part = `<!-- eq:e${parts.length} -->\n$$\n${pick(TEX)} = ${pick(TEX)}\n$$`;
    else if (roll < 0.20 + (profile === 'math' ? 0.18 : 0)) part = Array.from({ length: 3 }, () => `- ${sentence()}`).join('\n');
    else if (roll < 0.23 + (profile === 'math' ? 0.18 : 0)) part = '```python\nfor i in range(n):\n    x = step(x)\n```';
    else part = random() < 0.05 ? paragraph().replace(/(\w+ \w+ \w+)/, '{{ $1 [[check this claim]] }}') : paragraph();
    parts.push(part);
    size += part.length + 2;
  }
  return parts.join('\n\n') + '\n';
}
