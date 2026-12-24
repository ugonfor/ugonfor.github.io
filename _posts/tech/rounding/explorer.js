// Every point compares two *within-checkpoint* turns at one matched position.
// The reference angle is a reporting cutoff. It never changes the proven bound.
const { pairs, blocks } = measurements;
const examples = {
  ble: pairs.findIndex(([i]) => i === 13 * 128 + 99),
  lower: pairs.findIndex(([, a, b]) => a > b),
  max: pairs.reduce((best, p, i) => p[2] > pairs[best][2] ? i : best, 0)
};
let selection = examples.ble;
let size;
const fmt = n => n.toLocaleString('en-US');
const angle = n => n.toFixed(n < .001 ? 5 : 3) + '°';
const by = selector => document.querySelector('#fig-turns').querySelector(selector);

function add(parent, name, attrs, text) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', name);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, value);
  if (text !== undefined) el.textContent = text;
  parent.append(el);
  return el;
}

function connectPairs() {
  size?.disconnect();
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
    return [...by('.all-pairs').querySelectorAll('.pair-map')].map((map,k) => {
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

document.addEventListener('experiment-language', connectPairs);
connectPairs();

// Each stage is an independent example. Keep the selected operation across editions.
let pipelinePhase=3,blockMax=48;
const pipelineFocus=['pre','dy','iterate','stream'];
function connectBeyond(){
  const fig=document.getElementById('fig-pipeline');
  if(!fig)return;
  const ko=fig.closest('[lang]').lang==='ko',t=(en,kr)=>ko?kr:en;
  const demo=document.getElementById('fig-block');
  const disclosure=demo.closest('details');
  if(location.hash==='#fig-block')disclosure.open=true;
  function updateBlock(max){
    blockMax=max;
    // With tensor amax fixed at 48, all four block-scale codes are exact in E4M3.
    const scale=max/6,x=1/scale;
    // For these inputs only 0, .5 and 1 are candidates. .25 ties to even zero.
    const code=x<=.25?0:x,restored=code*scale;
    demo.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(+b.textContent===max)));
    demo.querySelectorAll('.block-row b').forEach(b=>b.textContent=max);
    demo.querySelectorAll('.block-out span').forEach(s=>s.textContent=restored);
    demo.querySelector('.block-path b').textContent=scale;
    demo.querySelector('.block-path span:last-child').textContent='1 ÷ '+scale+' = '+x+' → '+code;
    demo.querySelector('.block-out').classList.toggle('kept',!!restored);
  }
  demo.querySelector('.block-path').setAttribute('aria-live','polite');
  demo.querySelectorAll('button').forEach(b=>b.onclick=()=>updateBlock(+b.textContent));
  updateBlock(blockMax);

  const record='#';
  const essay='/tech/2026/12/19/illusion-of-precision.html'+(ko?'?lang=ko':'');
  const ref=record+'q';
  const te='https://docs.nvidia.com/deeplearning/transformer-engine/examples/fp8_primer.html';
  // The first line names the case, the second gives the consequence.
  const examples={
    rotation:['RoPE',t('One comma switched experts in 30,720 positions.','30,720곳 중 쉼표 한 곳에서 전문가가 바뀌었다.'),9,'Q(Rₚ x)'],
    tiles:['FlashAttention',t('Tile size can change which partial sums combine first.','타일 크기에 따라 먼저 더하는 부분합이 달라질 수 있다.'),essay+'#reduction-order','Q(Q(a + b) + c)'],
    stream:[t('Residual stream','잔차 스트림'),t('Each small addition rounds back to 1.','더할 때마다 다시 1로 반올림된다.'),record+'small-additions','Q(1 + 1/512) = 1'],
    gain:['RMSNorm',t('Moving the cast changed 249 expert sets.','반올림 위치를 옮기자 249곳에서 전문가가 바뀌었다.'),8,'Q(u) ⊙ γ   vs.   Q(u ⊙ γ)'],
    route:[t('Expert selection','전문가 선택'),t('Rounding can tie the last two contenders.','마지막 자리를 다투는 두 점수가 동점이 될 수 있다.'),10,'Top-8(Q(s))'],
    score:[t('Policy ratio','정책 확률비'),t('Rounding the logits can shift the ratio away from 1.','로짓의 반올림만으로도 확률비가 1에서 벗어난다.'),7,'p(Q(z)) / p(z)'],
    buffer:[t('Gradient buffer','그래디언트 버퍼'),t('Four increments survive if combined first.','네 값을 먼저 합치면 누적값이 달라진다.'),record+'small-additions','Q(1 + 4/512) = 1.0078125'],
    tree:['All-Reduce',t('A different tree can change the sum.','합산 트리가 달라지면 결과도 바뀔 수 있다.'),essay+'#reduction-order','Q(a + Q(b + c))'],
    muon:['Newton–Schulz',t('Two rows coincide after one BF16 iteration.','첫 BF16 반복에서 두 행이 같아졌다.'),'#muon-iteration','X₁ (1, −1)ᵀ = 0'],
    pre:['RMSNorm',t('Rounding the sum of squares can change every normalized value.','제곱합이 반올림되면 모든 성분에 쓰이는 분모가 달라질 수 있다.')],
    clip:[t('FP8 saturation','FP8 포화'),t('With scale 1, a saturating E4M3 cast clips 512 to 448.','스케일이 1이면 E4M3 포화 변환에서 512가 448로 잘린다.'),te],
    rope:['RoPE',t('Shifting every position by 2,048 changed the route of a comma in FP32.','모든 위치를 2,048씩 옮기자 FP32에서도 쉼표의 담당 전문가가 바뀌었다.'),9],
    attention:[t('Attention tiles','어텐션 타일'),t('A different tile size can reorder the sum of weighted values.','타일 크기를 바꾸면 가중합을 구하는 순서도 달라질 수 있다.'),essay+'#reduction-order'],
    residual:[t('Residual addition','잔차 덧셈'),t('In BF16, adding 1 to 1,024 leaves 1,024.','BF16에서 1,024에 1을 더해도 1,024다.')],
    norm:[t('RMSNorm gain','RMSNorm 계수'),t('Moving one cast past the gain changed 249 of 30,720 expert sets.','계수를 곱한 뒤로 반올림을 옮기자 30,720곳 중 249곳에서 전문가가 바뀌었다.'),8],
    router:[t('Top-8 routing','상위 8개 전문가 선택'),t('BF16 tied ranks 8 and 9 at 198 positions. Expert sets changed at 97.','BF16에서 198곳의 8·9위가 동점이 됐다. 97곳에서 전문가가 바뀌었다.'),10],
    blocks:['NVFP4 / MXFP8',t('One outlier can change the scale for an entire block.','큰 값 하나가 블록 전체의 스케일을 바꿀 수 있다.'),'#fig-block'],
    policy:[t('TIM · Paris','학습과 롤아웃'),t('Same weights, yet the training-to-rollout ratio is 1.64.','두 경로 모두 Paris가 1위지만 확률비는 1.64다.'),7],
    tokenScale:[t('Activation X','입력 X'),t('An outlier affects only its token’s outer scale.','토큰마다 스케일을 따로 정해 큰 값 하나가 다른 토큰의 스케일을 바꾸지 않는다.')],
    expertScale:[t('Weight W','가중치 W'),t('Each expert sets its own scale from its largest absolute weight.','전문가마다 가중치의 절댓값 중 최댓값으로 스케일을 정한다.')],
    forwardGemm:['NVFP4',t('BF16 output cannot restore bits lost in X and W.','양자화한 두 행렬을 곱한다. Y를 BF16으로 저장해도 잃은 비트는 돌아오지 않는다.')],
    savedX:[t('Saved X','저장한 X'),t('Forward saves Xᵀ in MXFP8 for the weight gradient.','순전파 때 가중치 그래디언트에 쓸 X의 전치본도 MXFP8로 저장한다.')],
    savedW:[t('Weight transpose','가중치 전치'),t('Wᵀ goes straight from BF16 to MXFP8.','역전파에서는 BF16 가중치를 직접 전치해 MXFP8로 양자화한다.')],
    dy:[t('Two layouts','두 방향의 양자화'),t('Transposing dY changes which 32 values share a scale.','dY를 전치하면 스케일을 공유하는 32개 값의 묶음이 달라진다.'),te],
    dw:[t('Weight gradient','가중치 그래디언트'),t('Each expert sums over its own token count K.','각 전문가에 배정된 토큰 수 K만큼 합산한다.')],
    dx:[t('Input gradient','입력 그래디언트'),t('Rounding W can change dX for all M tokens.','W를 반올림하면 토큰 M개 모두의 dX가 달라질 수 있다.')],
    momentum:['Momentum',t('If the buffer is BF16, a change from 1 to 1.001 disappears.','BF16 버퍼에서는 1에서 1.001로 늘어난 값이 다시 1이 된다.')],
    cast:['BF16',t('Casting before normalization can turn two distinct entries into a tie.','정규화 전에 변환하면 서로 다른 두 성분이 같은 값이 될 수 있다.')],
    normalize:[t('Normalization','정규화'),t('Rounding the Frobenius norm changes the divisor for every entry.','프로베니우스 노름을 반올림하면 모든 성분의 공통 분모가 달라질 수 있다.')],
    gram:[t('Gram matrix','그람 행렬'),t('Each entry of A is a dot product. The reduction order matters.','A의 각 성분은 내적이다. 합을 구하는 순서에 따라 값이 달라질 수 있다.'),essay+'#reduction-order'],
    polynomial:[t('Cancellation','상쇄'),t('Opposite signs can expose rounding errors when the terms nearly cancel.','부호가 다른 두 항이 거의 상쇄되면 반올림 오차가 두드러질 수 있다.')],
    iterate:['Newton–Schulz',t('Each round uses the previous rounded matrix as its input.','한 반복에서 반올림한 행렬이 다음 반복의 입력이 된다.'),'#muon-iteration'],
    scale:[t('Rescaling','스케일 조정'),t('Rounding after rescaling can change the size of the proposed step.','스케일을 조정한 뒤 반올림하면 업데이트의 크기가 달라질 수 있다.')],
    store:[t('Weight update','가중치 갱신'),t('A small step can vanish when the new weight is stored in BF16.','새 가중치를 BF16으로 저장하면 작은 업데이트가 사라질 수 있다.')]
  };
  const root=fig.querySelector('.paper-figure');
  const phases=[t('Forward','순전파'),t('Backward','역전파'),t('Optimizer · Muon','옵티마이저 · Muon')];
  phases.unshift(t('Overview','전체'));
  const tabOrder=[3,0,1,2];
  root.innerHTML='<div class="flow-phases">'+phases.map(label=>'<button type="button">'+label+'</button>').join('')+
    '</div><div class="flow-sheet"><div class="flow-graph"></div><div class="flow-detail"></div></div>';
  const tabs=root.querySelectorAll('.flow-phases button'),graph=root.querySelector('.flow-graph'),panel=root.querySelector('.flow-detail');
  // Draw connectors in a fixed coordinate system, with native buttons over the nodes.
  function draw(phase){
    pipelinePhase=phase;
    tabs.forEach((el,i)=>el.setAttribute('aria-pressed',String(tabOrder[i]===phase)));
    let paths='',nodes='';
    const path=(d,arrow=true)=>{paths+='<path d="'+d+'"'+(arrow?' marker-end="url(#flow-tip)"':'')+'/>'};
    const line=(a,b,x=150)=>path('M'+x+' '+a+' V'+b);
    const node=(id,label,y,key=id,x=150,w=164)=>{
      const attrs=' style="top:'+y/4.94+'%;left:'+x/3+'%;width:'+w/3+'%"';
      nodes+=key?'<button type="button" data-node="'+id+'" data-case="'+key+'"'+attrs+'>'+label+'</button>':'<span'+attrs+'>'+label+'</span>';
    };
    const note=(label,y)=>node('',label,y,null,150,280);
    if(phase===3){
      note(t('Forward · one MoE block','순전파 · MoE 블록 하나'),12);
      let start=24;
      const column=(id,title,y,w=184,key=id)=>{
        line(start,y-17);
        node(id,title,y,key,150,w);
        start=y+16;
      };
      column('rotation','RoPE · Q, K',56);
      column('tiles','FlashAttention',106);
      column('stream','⊕ '+t('Residual','잔차'),156,142);
      path('M150 25 H22 V156 H77');
      column('gain','RMSNorm',206);
      column('route',t('Router → Experts','라우터 → 전문가'),256);
      path('M150 181 H22 V297 H76');
      column('skip','⊕ '+t('Residual','잔차'),297,142,'stream');
      column('score','LM head → CE',344);
      column('buffer',t('Accumulate gradients','그래디언트 누적'),394,210);
      column('tree','All-Reduce',440);
      column('muon','Muon',477,164);
    }else if(phase===0){
      note(t('Input embeddings','입력 임베딩'),12);
      line(25,42);
      node('pre','RMSNorm',59,'pre');
      line(75,88);
      node('qkv',t('Q, K, V projections','Q, K, V 투영'),105,'clip');
      line(121,134);
      node('rope','RoPE · Q, K',151);
      path('M232 105 H258 V197 H234');node('value','V',151,null,276,24);
      line(167,180);
      node('attention','Attention',197);
      line(213,226);
      node('add1','⊕  '+t('Residual','잔차'),243,'residual',150,120);
      path('M150 31 H24 V243 H88');
      line(259,272);
      node('norm','RMSNorm',289);
      line(305,318);
      node('router','MoE router',335);
      for(const x of [60,150,240]){
        path('M150 351 V360 H'+x+' V369');
        path('M'+x+' 402 V410 H150',false);
      }
      node('experts',t('<i>FFN 1</i><i>⋯</i><i>FFN k</i>','<i>전문가 1</i><i>⋯</i><i>전문가 k</i>'),386,'blocks',150,270);
      line(410,417);
      node('add2','⊕  '+t('Residual','잔차'),434,'residual',150,120);
      path('M150 265 H24 V434 H88');
      line(450,458);
      node('policy','Norm → LM head',475,'policy',150,170);
    }else if(phase===1){
      // Algebra uses Y = X Wᵀ. The stored layouts need not match the logical operands.
      note(t('MoE · Forward','MoE · 순전파'),12);
      const pair=(id,label,y,x,w=122)=>node(id,label,y,id,x,w);
      node('x','X · BF16',44,null,80,102);
      node('w','W · BF16',44,null,220,102);
      line(57,77,80);line(57,77,220);
      pair('tokenScale',t('NVFP4 / token','토큰별 NVFP4'),94,80);
      pair('expertScale',t('NVFP4 / expert','전문가별 NVFP4'),94,220);
      line(110,137,80);line(110,137,220);
      node('forwardGemm','Y = XWᵀ · NVFP4 GEMM',154,'forwardGemm',150,204);
      line(170,186);note('Y · BF16',198);
      paths+='<path d="M0 217 H300" stroke-dasharray="3 4"/>';
      note(t('Backward · MXFP8','역전파 · MXFP8'),236);
      node('grad','dY · BF16',269,null,137,80);
      line(282,306,137);
      path('M46 44 H3 V198 H11');
      path('M254 44 H294 V269 H280');
      pair('savedX','Xᵀ · MXFP8',198,69,96);
      pair('savedW','Wᵀ · MXFP8',269,234,90);
      node('dy','dY  /  dYᵀ',323,'dy',150,120);
      line(214,391,49);line(285,391,251);
      path('M118 339 V391');path('M182 339 V391');
      pair('dw','dW = dYᵀX',408,80);
      pair('dx','dX = dYW',408,220);
      for(const [x,dim,label] of [[80,'K','dW'],[220,'M','dX']]){
        node('',t(dim+'-varying',dim+' 가변'),440,null,x,120);
        node('',label+' · BF16',470,null,x,120);
      }
    }else{
      note(t('Hidden weight gradient','은닉층 가중치 그래디언트'),13);
      line(26,42);node('momentum','Momentum + Nesterov',59,'momentum',150,202);
      line(75,90);node('cast',t('Cast to BF16','BF16 변환'),107);
      line(123,138);node('normalize','X = G / (‖G‖F + ε)',155);
      // The three highlighted operations form one Newton–Schulz step.
      paths+='<rect x="30" y="186" width="223" height="169" rx="8" fill="var(--fig-accent-wash)" stroke="none"/>';
      line(171,206);node('gram','A = XXᵀ',223);
      line(239,260);node('polynomial','B = bA + cA²',277);
      line(293,314);node('iterate','X ← aX + BX',331);
      path('M232 331 H281 V223 H235');
      node('steps','×5',277,null,266,25);
      line(347,375);node('scale',t('Rescale update','스케일 조정'),392);
      line(408,434);node('store',t('Decay + update','가중치 감쇠와 갱신'),451);
    }
    graph.innerHTML='<svg viewBox="0 0 300 494" preserveAspectRatio="none" aria-hidden="true"><defs><marker id="flow-tip" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path fill="currentColor" d="M0 0L8 4L0 8Z"/></marker></defs><g fill="none" stroke="currentColor" stroke-width="1.25">'+paths+'</g></svg>'+nodes;
    const ops=Array.from(graph.querySelectorAll('button'));
    // Both residual junctions illustrate the same case.
    const keys=[...new Set(ops.map(op=>op.dataset.case))];
    panel.innerHTML='<ol>'+keys.map((key,i)=>{
      const [title,body,link,formula]=examples[key];
      const url=typeof link==='number'?ref+link:link;
      return '<li><button type="button"><b>'+(i+1)+'</b><span><strong>'+title+'</strong> '+body+(formula?'<small>'+formula+'</small>':'')+'</span></button>'+
        (url?'<a href="'+url+'" aria-label="'+title+' · '+t('Details','자세히 보기')+'">↗</a>':'')+'</li>';
    }).join('')+'</ol><div class="flow-step"><button type="button">← '+t('Previous','이전')+'</button><output></output><button type="button">'+t('Next','다음')+' →</button></div>';
    const blockLink=panel.querySelector('a[href="#fig-block"]');
    if(blockLink)blockLink.onclick=()=>{disclosure.open=true};
    const rows=Array.from(panel.querySelectorAll('li button'));
    function show(key){
      const index=keys.indexOf(key);
      pipelineFocus[phase]=key;
      ops.forEach(op=>op.setAttribute('aria-pressed',String(op.dataset.case===key)));
      rows.forEach((row,i)=>{
        row.setAttribute('aria-pressed',String(i===index));
        row.parentElement.classList.toggle('current',i===index);
      });
      panel.querySelector('output').textContent=(index+1)+' / '+keys.length;
    }
    ops.forEach(op=>{
      const key=op.dataset.case;
      const number=keys.indexOf(key)+1;
      op.insertAdjacentHTML('beforeend','<b>'+number+'</b>');
      op.onclick=()=>show(key);
    });
    rows.forEach((row,i)=>row.onclick=()=>show(keys[i]));
    panel.querySelectorAll('.flow-step button').forEach((button,i)=>{
      button.onclick=()=>show(keys[(keys.indexOf(pipelineFocus[phase])+(i?1:-1)+keys.length)%keys.length]);
    });
    show(pipelineFocus[phase]);
  }
  tabs.forEach((el,i)=>el.onclick=()=>draw(tabOrder[i]));
  draw(pipelinePhase);fig.hidden=false;
}
document.addEventListener('experiment-language',connectBeyond);
connectBeyond();
