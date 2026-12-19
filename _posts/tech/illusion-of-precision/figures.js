// Every point compares two *within-checkpoint* turns at one matched position.
// The reference angle is a reporting cutoff. It never changes the theorem below.
const { pairs, blocks, checkpoints } = measurements;
const examples = {
  ble: pairs.findIndex(([i]) => i === 13 * 128 + 99),
  lower: pairs.findIndex(([, a, b]) => a > b),
  max: pairs.reduce((best, p, i) => p[2] > pairs[best][2] ? i : best, 0)
};
let selection = examples.ble;
let size;
const fmt = n => n.toLocaleString('en-US');
const angle = n => n.toFixed(n < .001 ? 5 : 3) + '°';
const by = selector => document.querySelector(selector);

function add(parent, name, attrs, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

function connectPairs() {
  const ko = document.documentElement.lang === 'ko';
  const plot = by('.angle-plot');
  const svg = plot.querySelector('svg');
  const buttons = by('.pair-choices').querySelectorAll('button');
  const field = by('.turn-limits');
  const accent = 'var(--fig-accent)', ink = 'var(--fig-ink)';
  const loc = (en, kr) => ko ? kr : en;
  let coordinates, marker, mapRings;
  by('.pair-interactive').hidden = false;

  function select(index) {
    selection = Math.max(0, Math.min(index, pairs.length - 1));
    const [position, early, late, winner] = pairs[selection];
    const block = Math.floor(position / 128), pos = position % 128;
    const prefix = blocks[block].slice(Math.max(0, pos - 9), pos + 1).join('').split('↵');
    const context = prefix.at(-1) || (prefix.at(-2) || '') + '↵';
    by('.paired-prefix').textContent = context.trimStart().slice(-28);
    by('.paired-target').textContent = blocks[block][pos + 1];
    by('.paired-winner').textContent = winner.trim() || '␣';
    by('.paired-coordinate').textContent = loc('Block '+block+', position '+pos, block+'번 구간, '+pos+'번 위치');
    by('.angle-early').textContent = angle(early);
    by('.angle-late').textContent = angle(late);
    plot.setAttribute('aria-valuenow',selection + 1);
    plot.setAttribute('aria-valuetext',by('.paired-token').innerText);
    for (const btn of buttons) btn.setAttribute('aria-pressed',String(examples[btn.dataset.point] === selection));
    const [x,y] = coordinates[selection];
    marker.setAttribute('transform','translate('+x+' '+y+')');
    for (const ring of mapRings) ring.setAttribute('transform','translate('+(10*pos+5)+' '+(10*block+5)+')');
  }

  function maps(limit) {
    return [...document.querySelectorAll('.pair-map')].map((map,k) => {
      const squares = ['', ''];
      let count = 0;
      for (const point of pairs) {
        const col = point[0] % 128, row = Math.floor(point[0] / 128);
        const above = Number(point[k+1] > limit);
        count += above;
        const d = above ? 9 : 5;
        squares[above] += 'M'+(col*10+5-d/2)+' '+(row*10+5-d/2)+'h'+d+'v'+d+'h-'+d+'Z';
      }
      by('[data-total="'+map.dataset.when+'"]').textContent = fmt(count);
      map.replaceChildren();
      add(map,'path',{d:squares[0],fill:ink});
      add(map,'path',{d:squares[1],fill:accent});
      const ring = add(map,'g',{fill:'none'});
      for (const [stroke,w] of [['white',4],[ink,1.7]]) {
        add(ring,'circle',{r:12,stroke,'stroke-width':w,'vector-effect':'non-scaling-stroke'});
      }
      return ring;
    });
  }

  function draw() {
    const w = plot.clientWidth;
    if (!w) return;
    const compact = w < 468, h = compact ? 326 : 378;
    const l = compact ? 44 : 54, r = w - 14, t = 36, b = h - 56;
    const limit = Number(field.querySelector(':checked').value);
    const x = v => l + (r-l)*Math.log(v/.004)/Math.log(1.5/.004);
    const y = v => b - (b-t)*Math.log(v/.19)/Math.log(16/.19);
    coordinates = pairs.map(([,a,c]) => [x(a),y(c)]);
    svg.replaceChildren();
    svg.setAttribute('viewBox','0 0 '+w+' '+h);
    const label = (x,y,text,anchor='start',role='') => add(svg,'text',{x,y,'text-anchor':anchor,class:role},text);
    const line = (x1,y1,x2,y2,stroke,style={}) => add(svg,'line',{x1,y1,x2,y2,stroke,...style});
    label(3,17,loc('Angle at step 90,000','90,000스텝의 회전각'),'start','axis-name');
    label(r,h-6,loc('Angle at step 60,000','60,000스텝의 회전각'),'end','axis-name');
    label(3,h-6,loc('Log scales','로그 눈금'),'start','tick-label');
    for (const v of [.25,.5,1,2.07,5,10]) {
      line(l,y(v),r,y(v),'var(--fig-rule)',{opacity:.62});
      label(l-5,y(v)+4,v+'°','end',v===limit?'emph':'tick-label');
    }
    line(l,t,l,b,ink);
    line(l,b,r,b,ink);
    for (const v of compact ? [.01,.05,.2,1] : [.005,.01,.02,.05,.1,.2,.5,1]) {
      line(x(v),b,x(v),b+5,ink);
      label(x(v),b+21,v+'°','middle','tick-label');
    }
    const points = add(svg,'g',{'fill-opacity':.54});
    let count=0, grewWithin=0;
    coordinates.forEach(([cx,cy],i) => {
      const over = pairs[i][2] > limit;
      if (over) count++;
      else if (pairs[i][2] > pairs[i][1]) grewWithin++;
      if (i === examples.lower) {
        add(svg,'rect',{x:cx-3.6,y:cy-3.6,width:7.2,height:7.2,transform:'rotate(45 '+cx+' '+cy+')',fill:ink});
      } else add(points,'circle',{cx,cy,r:compact?1.5:2.15,fill:over?accent:ink});
    });
    line(l,y(limit),r,y(limit),accent,{'stroke-width':1.45});
    line(x(.19),y(.19),x(1.5),y(1.5),ink,{'stroke-dasharray':'5 4','stroke-width':1.4});
    const [bx,byPos] = coordinates[examples.ble];
    line(bx,byPos,bx+(compact?24:49),t+2,ink);
    label(bx+(compact?26:52),t,'“ble”','start','key-tag');
    add(svg,'circle',{cx:bx,cy:byPos,r:3.3,stroke:'white','stroke-width':1.5,fill:ink});
    const [dx,dy] = coordinates[examples.lower];
    line(dx+6,dy-3,dx+(compact?23:40),dy-16,ink);
    label(r,dy-21,loc(compact?'1 fell':'Only decrease',compact?'감소 1곳':'유일한 감소'),'end','key-tag');
    if (limit === 2.07) {
      label(l+8,t+21,loc(fmt(count)+' above','2.07° 초과'),'start','count-tag high');
      label(l+8,t+39,loc('2.07°',fmt(count)+'곳'),'start','count-tag high');
      label(l+8,b-40,loc(fmt(grewWithin)+' grew','커졌지만'),'start','count-tag');
      label(l+8,b-22,loc('but ≤ 2.07°','2.07° 이내 '+fmt(grewWithin)+'곳'),'start','count-tag');
    }
    marker = add(svg,'g',{fill:'none'});
    for (const [stroke,width] of [['white',4.5],[ink,1.7]]) add(marker,'circle',{r:compact?6:7,stroke,'stroke-width':width});
    by('.current-limit').textContent = limit+'°';
    by('.current-count').textContent = fmt(count);
    mapRings = maps(limit);
    select(selection);
  }
  for (const btn of buttons) btn.onclick = () => select(examples[btn.dataset.point]);
  plot.onkeydown = e => {
    const next = {ArrowLeft:selection-1, ArrowRight:selection+1, ArrowDown:selection-1, ArrowUp:selection+1,
      Home:0, End:pairs.length-1, PageDown:selection-25, PageUp:selection+25}[e.key];
    if (next === undefined) return;
    e.preventDefault();
    select(next);
  };
  plot.onclick = e => {
    const box = svg.getBoundingClientRect();
    const px = e.clientX-box.left, py = e.clientY-box.top;
    let best=Infinity, pick=selection;
    coordinates.forEach(([x,y],i) => {
      const distance=(x-px)**2+(y-py)**2;
      if (distance < best) { best=distance; pick=i; }
    });
    select(pick);
  };
  field.onchange = draw;
  draw();
  let width = plot.clientWidth;
  size = new ResizeObserver(() => {
    if (width !== plot.clientWidth) { width = plot.clientWidth; draw(); }
  });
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

function connectFigures() {
  size?.disconnect();
  connectPairs();
  connectTime();
}
document.addEventListener('experiment-language',connectFigures);
connectFigures();
