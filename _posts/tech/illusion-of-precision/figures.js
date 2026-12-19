// One pair per position, with the two within-checkpoint angles and the common winner.
// The position is a zero-based index in the 16 blocks of 128 next-token targets.
const { pairs, blocks, checkpoints } = measurements;
const examples = {
  ble: pairs.findIndex(([position]) => position === 13 * 128 + 99),
  lower: pairs.findIndex(([, a, b]) => a > b),
  max: pairs.reduce((best, point, i) => point[2] > pairs[best][2] ? i : best, 0)
};
let selection = examples.ble;
const reduce = matchMedia('(prefers-reduced-motion: reduce)');
const fmt = value => value.toLocaleString('en-US');
const angle = value => value.toFixed(value < .001 ? 5 : 3) + '°';
const by = selector => document.querySelector(selector);
const svgNS = 'http://www.w3.org/2000/svg';
const mapped = value => 12 + 207 * Math.log(16 / value) / Math.log(16 / .004);
const lines = pairs.map(([, a, b]) => [mapped(a), mapped(b)]);
let observer, size;

function add(parent, tag, attrs, text) {
  const el = document.createElementNS(svgNS, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

function connectPairs() {
  const plot = by('.angle-plot');
  const canvas = plot.querySelector('canvas');
  const axis = plot.querySelector('svg');
  const ko = document.documentElement.lang === 'ko';
  by('.pair-interactive').hidden = false;
  const buttons = by('.pair-choices').querySelectorAll('button');
  const degreeTicks = [.01, .1, 1, 10];
  // A polyline joins two observations. Its interior is not a training trajectory.
  for (const x of ['17%', '83%']) {
    add(axis, 'line', {x1:x, x2:x, y1:12, y2:219, class:'angle-spine'});
    const left = x === '17%';
    for (const value of degreeTicks) {
      const y = mapped(value);
      add(axis, 'text', {x, y:y+4, dx:left?-8:8, 'text-anchor':left?'end':'start', class:'degree-tick'}, value+'°');
    }
  }
  const shadow = add(axis, 'line', {x1:'17%', x2:'83%', pathLength:1, stroke:'white', 'stroke-width':5});
  const stroke = add(axis, 'line', {x1:'17%', x2:'83%', pathLength:1, stroke:'var(--fig-accent)', 'stroke-width':2.6});
  const points = ['17%', '83%'].map(cx => add(axis, 'circle', {cx, r:4.8, stroke:'white', 'stroke-width':1.8, fill:'var(--fig-accent)'}));
  function select(index) {
    selection = Math.max(0, Math.min(index, pairs.length-1));
    const [position, early, late, winner] = pairs[selection];
    const block = Math.floor(position/128);
    const pos = position%128;
    const prefix = blocks[block].slice(Math.max(0,pos-9),pos+1).join('').split('↵');
    const context = prefix.at(-1) || (prefix.at(-2) || '') + '↵';
    const target = blocks[block][pos+1];
    by('.paired-prefix').textContent = context.trimStart().slice(-28);
    by('.paired-target').textContent = target;
    by('.paired-winner').textContent = winner.trim() || '␣';
    by('.paired-coordinate').textContent = ko ? block+'번 구간, '+pos+'번 위치' : 'Block '+block+', position '+pos;
    by('.angle-early').textContent = angle(early);
    by('.angle-late').textContent = angle(late);
    plot.setAttribute('aria-valuenow',selection+1);
    plot.setAttribute('aria-valuetext',by('.paired-token').innerText+' · '+angle(early)+' → '+angle(late));
    for (const btn of buttons) btn.setAttribute('aria-pressed',String(examples[btn.dataset.point]===selection));
    for (let i=0; i<2; ++i) {
      const y = lines[selection][i];
      for (const el of [shadow,stroke]) el.setAttribute('y'+(i+1),y);
      points[i].setAttribute('cy',y);
    }
  }
  for (const btn of buttons) btn.onclick = () => select(examples[btn.dataset.point]);
  plot.onkeydown = event => {
    const k = event.key;
    const next = {ArrowLeft:selection-1, ArrowRight:selection+1, ArrowDown:selection-1, ArrowUp:selection+1,
      Home:0, End:pairs.length-1, PageDown:selection-25, PageUp:selection+25}[k];
    if (next === undefined) return;
    event.preventDefault();
    select(next);
  };
  plot.onclick = event => {
    const box = plot.getBoundingClientRect();
    const t = Math.max(0, Math.min(1, ((event.clientX-box.left)/box.width-.17)/.66));
    const y = (event.clientY-box.top)*234/box.height;
    let best = Infinity, idx = 0;
    lines.forEach(([a,b],i) => {
      const delta = Math.abs(y-((1-t)*a+t*b));
      if (delta < best) { best=delta; idx=i; }
    });
    select(idx);
  };
  function draw() {
    const w = canvas.clientWidth;
    if (!w) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(w*ratio);
    canvas.height = Math.round(234*ratio);
    const ctx = canvas.getContext('2d');
    ctx.scale(ratio,ratio);
    ctx.lineWidth = .8;
    ctx.strokeStyle = getComputedStyle(canvas).getPropertyValue('--fig-ink').trim();
    ctx.globalAlpha = .033;
    for (const [a,b] of lines) {
      ctx.beginPath();
      ctx.moveTo(.17*w, a);
      ctx.lineTo(.83*w, b);
      ctx.stroke();
    }
  }
  select(selection);
  draw();
  size = new ResizeObserver(draw);
  size.observe(plot);
}

function connectTime() {
  const group = by('.timeline');
  const update = () => {
    const input = group.querySelector('input:checked');
    const [step, covered, over, tokenAngle] = checkpoints[+input.value];
    by('.selected-step').textContent = fmt(step);
    const token = by('.selected-ble');
    token.textContent = angle(tokenAngle);
    token.classList.toggle('hot',tokenAngle>2.07);
    const numbers = [covered, 2048-covered-over, over];
    group.querySelectorAll('.time-readout > div').forEach((row,idx) => {
      const value = numbers[idx];
      row.querySelector('b').textContent = fmt(value);
      row.querySelector('small').textContent = (value*100/2048).toFixed(value===0||value===2048?0:1)+'%';
    });
  };
  group.onchange = update;
  update();
}

// Short, one-shot reveals. The initial HTML, reduced motion and print all show the final values.
function connectFigures() {
  observer?.disconnect();
  size?.disconnect();
  by('.angle-axis').replaceChildren();
  connectPairs();
  connectTime();
  const route = by('.route-compare');
  const again = by('.route-again');
  function replay(el) {
    if (reduce.matches) return;
    el.classList.remove('drawing');
    void el.getBoundingClientRect();
    el.classList.add('drawing');
  }
  again.hidden = false;
  again.onclick = () => replay(route);
  observer = new IntersectionObserver(entries => {
    for (const entry of entries) if (entry.isIntersecting) {
      observer.unobserve(entry.target);
      replay(entry.target);
    }
  }, {threshold:.20});
  for (const target of [by('.angle-plot'),route]) observer.observe(target);
}
document.addEventListener('experiment-language',connectFigures);
connectFigures();
