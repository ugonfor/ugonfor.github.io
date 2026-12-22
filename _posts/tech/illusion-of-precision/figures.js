const { checkpoints } = measurements;
const fmt = n => n.toLocaleString('en-US');
const angle = n => n.toFixed(n < .001 ? 5 : 3) + '°';
const by = selector => document.querySelector(selector);

function connectTime() {
  const group = by('.timeline');
  if (!group) return;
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

document.addEventListener('experiment-language', connectTime);
connectTime();

const wideMargin = matchMedia('(min-width: 1240px)');
function positionNotes() {
  document.querySelectorAll('.essay details.margin-note').forEach(note => {
    note.open = wideMargin.matches || location.hash === '#' + note.id;
  });
}
wideMargin.addEventListener('change', positionNotes);
window.addEventListener('hashchange', positionNotes);
positionNotes();

let sumFrame, sumObserver;
function connectSums() {
  cancelAnimationFrame(sumFrame);
  sumObserver?.disconnect();
  const fig = by('#sum-order');
  if (!fig) return;
  const controls = fig.querySelector('.sum-controls');
  controls.hidden = false;
  const play = controls.querySelector('.sum-play');
  const steps = [...controls.querySelectorAll('[data-step]')];
  const speed = controls.querySelector('.sum-speed');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)');
  const tracks = [];
  const fade = (selector,at,duration) => {
    for(const node of fig.querySelectorAll(selector)) tracks.push({node,at,duration});
  };
  for(const [selector,at,duration] of [
    ['.first',200,790],['.stem',930,380],['.last',3400,850],['.end',4190,380]
  ]) {
    for(const node of fig.querySelectorAll('.flow'+selector)) tracks.push({node,at,duration,line:true});
  }
  fade('.partial',1160,430);
  fade('.partial text:last-child',1910,520);
  fade('.carry,.bypass',2450,610);
  fade('.total',4410,460);
  fade('.total text:last-child',5380,550);
  fade('.sum-comparison',6210,490);
  const stops = [1800,3350,5200,6700];
  let time = stops[3], running = false, start, rate=1;
  function draw(ms) {
    const step = stops.findIndex(end=>ms<=end);
    if (fig.dataset.stage !== String(step+1)) {
      fig.dataset.stage = step+1;
      steps.forEach((button,i)=>button.setAttribute('aria-pressed',i===step));
    }
    const reveal = (at,duration) => reduced.matches ? +(ms>=at) :
      Math.max(0,Math.min(1,(ms-at)/duration));
    for(const {node,at,duration,line} of tracks){
      const t = reveal(at,duration);
      // Smooth acceleration and deceleration at each junction.
      const progress = t*t*t*(10+t*(6*t-15));
      if(line) node.style.strokeDashoffset=1-progress;
      node.style.opacity=line ? Math.min(1,progress*8) : progress;
    }
  }
  function pause() {
    running=false;
    cancelAnimationFrame(sumFrame);
    play.textContent='▶ '+(time===6700?play.dataset.replay:play.dataset.start);
  }
  function tick(now) {
    time=Math.min(6700,time+Math.max(0,now-start)*rate);
    start=now;
    draw(time);
    if(time===6700) pause();
    else sumFrame=requestAnimationFrame(tick);
  }
  steps.forEach((button,i)=>button.onclick=()=>{sumObserver.disconnect();time=stops[i];pause();draw(time)});
  speed.onclick=()=>{rate=rate===1 ? .5 : rate===.5 ? .25 : 1;speed.textContent=rate+'×'};
  play.onclick=()=>{
    sumObserver.disconnect();
    if(running) return pause();
    if(time===6700) {time=0;draw(0);}
    running=true;
    play.textContent='Ⅱ '+play.dataset.stop;
    start=performance.now();
    sumFrame=requestAnimationFrame(tick);
  };
  sumObserver=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting && e.intersectionRatio>=.5)) play.click();
  },{threshold:.5});
  if(!reduced.matches)sumObserver.observe(fig);
  draw(time);
  play.textContent='▶ '+play.dataset.start;
}
document.addEventListener('experiment-language',connectSums);
connectSums();

// Reveal the common shift first, then the cast, then FP32 cross-entropy.
let disconnectGap;
function connectGap(){
  disconnectGap?.();
  const fig=by('#fig-round.gap-demo');
  if(!fig) return;
  const ko=fig.closest('[lang]').lang==='ko';
  const tr=(en,kr)=>ko?kr:en;
  const find=s=>fig.querySelector(s);
  const play=find('.movie-play'), speed=find('.speed-pick'), shift=find('.logit-shift');
  const formats=[...fig.querySelectorAll('.fmt-pick button')];
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const lanes=[...fig.querySelectorAll('.logit-lane')].map(el=>({
    el, numbers:el.querySelectorAll('.track-numbers span'),
    stats:el.querySelectorAll('strong'), stored:el.querySelector('.stored'),
    traces:['rome','paris'].map(name=>({
      line:el.querySelector('.'+name+'-line'),dot:el.querySelector('.'+name+'-dot')
    }))
  }));
  let dtype='BF16', rate=1, frame, running=false, t=0, previous, tie, messages, stage;
  function configure(){
    const c=Number(shift.value);
    // For these powers of two the lead is half a BF16 ulp at 8 (ties to even).
    tie=dtype==='BF16' && c>=8;
    formats.forEach(button=>button.setAttribute('aria-pressed',button.textContent===dtype));
    find('.lane-title b').textContent='+'+c;
    const right=lanes[1];
    right.el.classList.toggle('merged',tie);
    right.numbers.forEach((n,i)=>n.textContent=c+(i===1 || (i===3&&!tie)?1/32:0));
    right.stats[0].textContent=tie?tr('0 · Tie','0 · 동점'):'0.03125';
    // FP32 CE for the two stored gaps, with 49,998 other scores at -12 + c.
    right.stats[1].textContent=tie?'0.84':'0.82';
    right.traces[1].line.setAttribute('d',tie?'M180 10V85C180 129 60 123 60 165V180':'M180 10V180');
    for(const lane of lanes){
      lane.el.querySelector('.cast-gate').textContent=dtype;
      for(const trace of lane.traces){
        trace.length=trace.line.getTotalLength();
        trace.line.style.strokeDasharray=trace.length;
      }
    }
    messages=[tr('Paris leads Rome by 0.03125 on both sides.','양쪽 모두 Paris가 Rome보다 0.03125 앞선다.'),
      tie?tr('BF16 rounds '+(c+1/32)+' down to '+c+'. The two scores coincide.', 'BF16으로 반올림하면 Paris 점수가 '+(c+1/32)+'에서 '+c+'까지 내려가 Rome과 동점이 된다.'):
      tr(dtype+' preserves the gap on both sides.',dtype+'에서 양쪽 모두 점수 차이가 유지된다.'),
      tie?tr('The tie survives the cast to FP32. The loss rises from 0.82 to 0.84.','FP32로 바꿔도 동점이다. 손실은 0.82에서 0.84로 커진다.'):
      tr('Paris keeps its lead. Both losses are 0.82.','Paris가 계속 앞선다. 두 손실 모두 0.82다.')];
    stage=-1;
  }
  const duration=5200;
  function draw(){
    const progress=Math.min(1,Math.max(0,(t-450)/3500));
    const next=t<2000?0:t<4050?1:2;
    for(const lane of lanes){
      for(const trace of lane.traces){
        // Align the start and end of rounding, even on the longer curved path.
        const distance=75;
        const len=progress*170<=distance?progress*170:
          distance+(trace.length-distance)*(progress*170-distance)/95;
        const point=trace.line.getPointAtLength(len);
        trace.line.style.strokeDashoffset=trace.length-len;
        trace.dot.style.left=point.x/240*100+'%';
        trace.dot.style.top=point.y/190*100+'%';
      }
      lane.stored.style.opacity=Math.max(0,Math.min(1,(t-3650)/300));
      lane.stats.forEach(n=>n.style.opacity=Math.max(0,Math.min(1,(t-3950)/350)));
    }
    if(next!==stage){stage=next;find('output').textContent=messages[stage];}
  }
  function stop(){
    cancelAnimationFrame(frame);
    running=false;
    play.textContent=t>=duration?tr('↻ Replay','↻ 다시'):tr('▶ Play','▶ 재생');
  }
  function tick(now){
    t=Math.min(duration,t+Math.max(0,now-previous)*rate);
    previous=now;
    draw();
    if(t>=duration)stop();
    else frame=requestAnimationFrame(tick);
  }
  function run(){
    if(t>=duration)t=0;
    running=true;
    previous=performance.now();
    play.textContent=tr('Ⅱ Pause','Ⅱ 일시정지');
    frame=requestAnimationFrame(tick);
  }
  const observer=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting && e.intersectionRatio>=.55)){
      observer.disconnect();
      run();
    }
  },{threshold:.55});
  disconnectGap=()=>{observer.disconnect();stop()};
  function reset(){
    disconnectGap();
    configure();
    t=reduced.matches?duration:0;
    draw();
    if(reduced.matches)stop();
    else run();
  }
  play.onclick=()=>{observer.disconnect();running?stop():run()};
  speed.onclick=()=>{rate=rate===1 ? 0.5 : rate===0.5 ? 0.25 : 1;speed.textContent=rate+'×'};
  formats.forEach(button=>button.onclick=()=>{dtype=button.textContent;reset()});
  shift.onchange=reset;
  find('.movie-controls').hidden=false;
  configure();
  t=duration;draw();stop();
  if(!reduced.matches)observer.observe(fig);
}
document.addEventListener('experiment-language',connectGap);
connectGap();

// Figure 3 from the rounding record. Share its eight measurements across editions.
(() => {
const korean = () => document.documentElement.lang === "ko";
const labels = {
  "Checkpoint (step)": "체크포인트 (학습 스텝)",
  "Scale near the top logit · log axis": "최대 로짓 부근에서의 간격 · 로그 눈금",
  "Median top gap": "1·2위 차이의 중앙값",
  "BF16 spacing at median maximum": "최대 로짓의 중앙값에서 본 BF16 간격",
  "Maximum logit per token · log axis": "토큰별 최대 로짓 · 로그 눈금",
  "Median": "중앙값", "95th percentile": "95백분위수",
  "Share of token positions": "전체 토큰 위치에서 차지하는 비율",
  "Loss gap > 0.01 nat": "손실 차이 > 0.01 nat", "New tie at the top": "새로 생긴 1위 동점",
  "Value": "측정값", "Median row mean": "행별 로짓 평균의 중앙값",
  "Median top logit": "최대 로짓의 중앙값", "BF16 spacing there": "그 지점의 BF16 간격",
  "Median top-two gap": "1·2위 차이의 중앙값", "Covered by [−32, 32]": "[−32, 32] 조건 충족률",
  "New top ties": "새로 생긴 1위 동점", "New ties": "새 동점", "Winner changed": "1위 변경",
};
const local = word => korean() ? labels[word] ?? word : word;
const $ = id => document.getElementById(id);
const probes = measurements.exposure;
const steps = probes.map(d=>d.step);
const shortStep = n=>n>=1000 ? (n/1000)+'k' : String(n);
const num = n=>n.toLocaleString("en-US");
const pct=(part,whole,decimals=1)=>(100*part/whole).toFixed(decimals)+'%';
const fmt=(n,d=3)=>n.toFixed(d);
const ink='var(--fig-ink)', gray='var(--fig-muted)', grid='var(--fig-grid)';
const accent='var(--fig-accent)';
// Keep marker shape and line style tied to the series, even when its order changes.
const symbol = color => color===ink ? 0 : color===accent ? 1 : 2;
const txt=(x,y,v,anchor='start',color=gray,size=14,bold=false)=>
  `<text x="${x}" y="${y}" text-anchor="${anchor}" fill="${color}" font-size="${size}" font-weight="${bold?600:400}">${v}</text>`;
const ln=(x,y,a,b,color=grid,weight=1,dash='')=>
  `<line x1="${x}" y1="${y}" x2="${a}" y2="${b}" stroke="${color}" stroke-width="${weight}" stroke-dasharray="${dash}"/>`;
const dot=(x,y,r,fill)=>`<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`;
const width=id=>Math.max(248,$(id).clientWidth);
function svg(id,w,h,label,items){
  $(id).innerHTML=`<svg viewBox="0 0 ${w} ${h}" role="img" aria-label="${label}">${items.join('')}</svg>`;
}
function table(id,headers,rows) {
  $(id).innerHTML=`<div class="record-scroll"><table class="exp-data"><thead><tr>${headers.map(h=>'<th scope="col">'+local(h)+'</th>').join('')}</tr></thead>
    <tbody>${rows.map(row=>'<tr>'+row.map(c=>'<td>'+local(c)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
}
function legend(items) {
  return '<div class="lm-legend">'+items.map(({label,color})=>`<span style="color:${color}">${['●','◆','■'][symbol(color)]} ${label}</span>`).join('')+'</div>';
}
function trace(id,{title,labels,series,ticks,unit='',log=false,active=-1,axis='Checkpoint (step)'}) {
  title=local(title);
  axis=local(axis);
  series=series.map(s=>({...s,label:local(s.label)}));
  const w=width(id), small=w<460, h=small?227:259;
  const left=log?54:small?39:46,right=w-(small?17:24),top=12,bottom=h-48;
  const x=i=>left+i*(right-left)/(labels.length-1);
  const scale=v=>log?Math.log10(v):v;
  const y=v=>bottom-(bottom-top)*(scale(v)-scale(ticks[0]))/(scale(ticks.at(-1))-scale(ticks[0]));
  const items=[];
  for (const t of ticks) {
    items.push(ln(left,y(t),right,y(t)),txt(left-6,y(t)+4,t+unit,'end',gray,small?11:13));
  }
  labels.forEach((t,i)=>{
    const k=small?10.6:13;
    items.push(txt(x(i),bottom+18,shortStep(t),'middle',i===active?ink:gray,k,i===active));
  });
  items.push(txt((left+right)/2,h-6,axis,'middle',gray,small?12:14));
  if(active>=0) items.push(ln(x(active),top,x(active),bottom,gray,1,'3 4'));
  for (const s of series) {
    const index = symbol(s.color);
    const coords=s.data.map((v,i)=>[x(i),y(v)]);
    items.push(`<polyline points="${coords.join(' ')}" fill="none" stroke="${s.color}" stroke-width="1.9" stroke-dasharray="${['','6 3','2 3'][index]}"/>`);
    coords.forEach(([px,py],i)=>{
      const size=active===i?5:3;
      if(!index) items.push(dot(px,py,size,s.color));
      else items.push(`<rect x="${px-size}" y="${py-size}" width="${2*size}" height="${2*size}" transform="rotate(${index===1?45:0} ${px} ${py})" fill="${s.color}"/>`);
    });
  }
  const label=series.map(s=>s.label+' '+s.data.map(d=>Number(d.toPrecision(3))).join(', ')).join('. ');
  $(id).innerHTML='<b class="chart-title">'+title+'</b>'+legend(series)+`<div id="${id}-plot"></div>`;
  svg(id+'-plot',w,h,title+'. '+axis+' '+labels.join(', ')+'. '+label,items);
}
function exposure(){
  const index=Number($("checkpoint").value),d=probes[index],s=steps[index];
  $("checkpoint-label").value=num(s);
  $("checkpoint").setAttribute("aria-valuetext",num(s));
  const view=$("quantity").value;
  if(view==="scale") {
    trace("distribution",{title:"Scale near the top logit · log axis",labels:steps,active:index,log:true,ticks:[.01,.1,1,10],
      series:[{label:"Median top gap",color:ink,data:probes.map(p=>p.margin.p50)},
        {label:"BF16 spacing at median maximum",color:accent,data:probes.map(p=>2**(Math.floor(Math.log2(p.zmax.p50))-7))}]});
  } else if(view==="offset") {
    trace("distribution",{title:"Maximum logit per token · log axis",labels:steps,active:index,log:true,ticks:[1,10,100,1000,2000],
      series:[{label:"Median",color:ink,data:probes.map(p=>p.zmax.p50)},
        {label:"95th percentile",color:accent,data:probes.map(p=>p.zmax.p95)}]});
  } else trace("distribution",{title:'Share of token positions',labels:steps,active:index,ticks:[0,25,50,75,100],unit:'%',
    series:[{label:'Loss gap > 0.01 nat',color:ink,data:probes.map(p=>100*p.gt01/p.n)},
            {label:'New tie at the top',color:accent,data:probes.map(p=>100*p.ties/p.n)}]});
  const ulp=2**(Math.floor(Math.log2(d.zmax.p50))-7);
  const gap=ulp<1 ? '1/'+(1/ulp) : ulp;
  table('exposure',[korean()?num(s)+'스텝':'At step '+num(s),'Value'],[
    ['Median row mean',fmt(d.mean_offset.p50,2)],
    ['Median top logit',fmt(d.zmax.p50,2)],
    ['BF16 spacing there',gap],
    ['Median top-two gap',fmt(d.margin.p50,3)],
    ['Covered by [−32, 32]',pct(d.narrow.mean,1,0)],
    ['New top ties',num(d.ties)+' / '+num(d.n)],
    ['Loss gap > 0.01 nat',pct(d.gt01,d.n,2)],
  ]);
}

let observer;
function connectExplorer(){
  observer?.disconnect();
  const panel=by('.checkpoint-explorer');
  if(!panel)return;
  const render=()=>{if(panel.open && panel.isConnected)exposure()};
  panel.ontoggle=render;
  $('checkpoint').oninput=render;
  $('quantity').onchange=render;
  observer=new ResizeObserver(render);
  observer.observe($('distribution'));
  render();
}
document.addEventListener('experiment-language',connectExplorer);
connectExplorer();
})();

// Plot every output in token-ID order. The inset uses the same linear axes
// over a smaller region. Rank on the full FP32 vector before clipping the view.
let clearVocab;
const logitBuffers=new Map();
let tokenNames;
const tokenTable=fetch('/assets/files/precision/evidence/pythia-tokens.json')
  .then(r=>{if(!r.ok)throw Error();return r.json()})
  .then(names=>{tokenNames=names}).catch(()=>{});
function loadScores(step){
    if(!logitBuffers.has(step))logitBuffers.set(step,fetch('/assets/files/precision/evidence/paris-'+step+'.f32').then(r=>r.arrayBuffer()).then(buf=>{
      if(buf.byteLength!==50304*4)throw Error('Invalid vocabulary length');
      return new Float32Array(buf);
    }));
    return logitBuffers.get(step);
}
// Reuse the exact FP32 checkpoint used by the vocabulary replay.
let gradientProbabilities,gradientMesh,clearGradient,playedGradient=false,projection='3D';
function gradientRows(scores){
  const target=7785;
  // Preserve token identity when BF16 creates ties or changes the order.
  const ids=Array.from(scores.keys()).sort((a,b)=>scores[b]-scores[a]).slice(0,32);
  // Round FP32 to nearest BF16, breaking halfway cases toward even.
  const bits=new Uint32Array(scores.buffer,scores.byteOffset,scores.length);
  const rounded=new Float32Array(scores.length);
  const dst=new Uint32Array(rounded.buffer);
  bits.forEach((b,i)=>{dst[i]=(b+0x7fff+((b>>>16)&1))&0xffff0000});
  const gradients=[];
  const rows=['original','all','target','others'].map(mode=>{
    const useRounded=i=>mode==='all'||(mode==='target'&&i===target)||(mode==='others'&&i!==target);
    const logit=i=>useRounded(i)?rounded[i]:scores[i];
    const peak=logit(target); // Paris wins in each of the four measured cases.
    const weight=i=>Math.exp(logit(i)-peak);
    let sum=0;
    for(let i=0;i<scores.length;i++)sum+=weight(i);
    const g=Float64Array.from(scores,(_,i)=>weight(i)/sum);
    gradients.push(g);g[target]-=1;
    return ids.map(i=>weight(i)/sum);
  });
  const dot=(x,y)=>x.reduce((sum,v,i)=>sum+v*y[i],0);
  const ref=gradients[0],norm2=dot(ref,ref);
  const vectors=gradients.map(g=>{
    const x=dot(g,ref)/norm2;
    const residual=g.map((v,i)=>v-x*ref[i]);
    const y=Math.sqrt(dot(residual,residual)/norm2);
    return [x,y<1e-10?0:y];
  });
  return {ids,rows,vectors,targetScores:[scores[target],rounded[target]]};
}
// The local plane uses unit descent at the FP32 point as its x direction.
// The orthogonal component of the all-rounded descent defines positive y.
function lossView(canvas,mesh){
  const ctx=canvas.getContext('2d'),base=document.createElement('canvas');
  const blue='#29549b',gold='#ab600f';
  let yaw=.36,tilt=.68,mode,project,scale;
  const height=(x,y)=>{
    const i=Math.max(0,Math.min(58,(x+60)/10)),j=Math.max(0,Math.min(44,(y+72)/7));
    const a=Math.min(57,Math.floor(i)),b=Math.min(43,Math.floor(j));
    const row=k=>mesh[k][a]*(1-i+a)+mesh[k][a+1]*(i-a);
    return row(b)*(1-j+b)+row(b+1)*(j-b);
  };
  function build(view){
    mode=view;
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(3,devicePixelRatio||1);
    if(!w||!h)return;
    base.width=canvas.width=Math.round(w*dpr);
    base.height=canvas.height=Math.round(h*dpr);
    const c=base.getContext('2d');
    c.scale(dpr,dpr);ctx.setTransform(dpr,0,0,dpr,0,0);
    if(view==='2D'){
      scale=w/580;
      project=(x,y)=>[(x+60)*scale,(y+72)*h/308];
      return;
    }
    const raw=(x,y,z)=>{
      const a=Math.cos(yaw),b=Math.sin(yaw);
      return [a*x-b*y,(b*x+a*y)*Math.sin(tilt)-z*126*Math.cos(tilt)];
    };
    const grid=mesh.map((row,j)=>row.map((z,i)=>raw(i*10-60,j*7-72,z)));
    const all=grid.flat(),xs=all.map(p=>p[0]),ys=all.map(p=>p[1]);
    const x0=Math.min(...xs),x1=Math.max(...xs),y0=Math.min(...ys),y1=Math.max(...ys);
    scale=Math.min((w-16)/(x1-x0),(h-22)/(y1-y0));
    const screen=([x,y])=>[w/2+scale*(x-(x0+x1)/2),h/2+scale*(y-(y0+y1)/2)];
    project=(x,y)=>screen(raw(x,y,height(x,y)));
    const points=grid.map(row=>row.map(screen));
    // Paint contiguous strips back to front. The wire grid follows the measured surface.
    const path=list=>{c.beginPath();list.forEach(([x,y])=>c.lineTo(x,y))};
    const shade=c.createLinearGradient(0,0,w,h);
    shade.addColorStop(0,'#a7bfdf');shade.addColorStop(.36,'#d5e3f5');shade.addColorStop(1,'#f6f9fd');
    for(let j=0;j<44;j++){
      path(points[j].concat(points[j+1].slice().reverse()));
      c.fillStyle=c.strokeStyle=shade;c.lineWidth=1.2;c.fill();c.stroke();
    }
    function wire(list,strong){
      path(list);c.strokeStyle=strong?'#6282af':'#829fc575';c.lineWidth=strong?1:.65;c.stroke();
    }
    for(let j=0;j<=44;j+=2)wire(points[j],j===0||j===44);
    for(let i=0;i<=58;i+=2)wire(points.map(row=>row[i]),i===0||i===58);
  }
  function paint(a,b){
    if(!project)return;
    const w=canvas.clientWidth,h=canvas.clientHeight;
    ctx.clearRect(0,0,w,h);
    ctx.drawImage(base,0,0,w,h);
    const start=project(32,147);
    const unit=Math.max(.72,Math.min(1,w/500));
    function trace(points,color,width,dash=false){
      ctx.beginPath();points.forEach(([x,y])=>ctx.lineTo(x,y));
      ctx.strokeStyle=color;ctx.lineWidth=width*unit;ctx.lineJoin='round';
      ctx.setLineDash(dash?[6,4]:[]);ctx.stroke();ctx.setLineDash([]);
    }
    function arrow(x,y,color,dashed){
      const pts=Array.from({length:65},(_,i)=>project(32+380*x*i/64,147-380*y*i/64));
      const [tx,ty]=pts[64], [sx,sy]=pts[61];
      trace(pts,color,color===blue?4:3,dashed);
      ctx.save();ctx.translate(tx,ty);ctx.rotate(Math.atan2(ty-sy,tx-sx));ctx.scale(unit,unit);
      ctx.beginPath();ctx.moveTo(4,0);ctx.lineTo(-10,5);ctx.lineTo(-10,-5);ctx.closePath();
      ctx.fillStyle=color;ctx.fill();ctx.restore();
      return [tx,ty];
    }
    const mag=Math.hypot(a,b),angle=Math.atan2(b,a);
    const p=arrow(1,0,blue),q=arrow(a,b,gold,angle<.01);
    ctx.fillStyle='#131215';ctx.beginPath();ctx.arc(...start,3.5,0,2*Math.PI);ctx.fill();
    function label(str,x,y,color){
      ctx.font='600 '+(w<400?11:13)+'px system-ui';
      const size=ctx.measureText(str).width;
      x=Math.max(size/2+5,Math.min(w-size/2-5,x));y=Math.max(12,Math.min(h-12,y));
      ctx.fillStyle='rgba(255,255,255,.92)';ctx.fillRect(x-size/2-4,y-9,size+8,18);
      ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(str,x,y);
    }
    label('1×',p[0],p[1]+17,blue);
    label(mag.toFixed(3)+'×',q[0],q[1]-19,gold);
    if(mode==='2D'&&angle>.003){
      trace(Array.from({length:21},(_,i)=>project(32+100*Math.cos(i*angle/20),147-100*Math.sin(i*angle/20))),gold,1.5);
    }
    label((angle*180/Math.PI).toFixed(2)+'°',mode==='3D'?start[0]-28:start[0]+Math.min(80,w*.17),start[1]+(mode==='3D'?28:21),gold);
  }
  return {build,paint,rotate(dx,dy){
    yaw=Math.max(.08,Math.min(.85,yaw+dx*.006));
    tilt=Math.max(.48,Math.min(1.23,tilt+dy*.006));
    build('3D');
  }};
}
async function connectGradients(){
  clearGradient?.();
  const fig=by('#fig-gradient');
  if(!fig)return;
  const host=fig.querySelector('.grad-probs');
  const ko=fig.closest('[lang]').lang==='ko';
  const tr=(en,kr)=>ko?kr:en;
  let rows,ids,vectors,targetScores,mesh;
  try{
    gradientProbabilities??=loadScores(120000).then(gradientRows);
    gradientMesh??=fetch('/assets/files/precision/evidence/paris-surface.json').then(r=>r.json());
    [{rows,ids,vectors,targetScores},mesh]=await Promise.all([gradientProbabilities,gradientMesh]);
    if(!fig.isConnected)return;
  }catch{
    gradientMesh=null;gradientProbabilities=null;logitBuffers.delete(120000);
    return; // Static vector comparisons remain available offline.
  }
  const names=['Paris','Rome','France'];
  const before=rows[0];
  const ratio=p=>(p[1]/p[2]).toFixed(2).replace(/\.00$/,'')+' ∶ 1';
  const pair=(a,b)=>'<span>'+a+'</span><span>'+b+'</span>';
  function overview(after){
    const title=tr('Top 32 by FP32 probability','FP32 확률 상위 32개 토큰');
    const scale=tr('Probability · log scale','확률 · 로그 축');
    const height=p=>25*Math.log10(p/0.0001);
    const grid=['100%','10%','1%','0.1%','0.01%'].map((v,i)=>
      '<span style="top:'+i*25+'%"><small>'+v+'</small></span>').join('');
    const bars=before.map((p,i)=>{
      const bar=v=>'<i style="height:'+height(v)+'%"></i>';
      const name=tokenNames?.[ids[i]]?.trim()||'ID '+ids[i];
      const tip=name+' · '+(p*100).toFixed(3)+'% → '+(after[i]*100).toFixed(3)+'%';
      const escaped=tip.replaceAll('&','&amp;').replaceAll('"','&quot;').replaceAll('<','&lt;');
      return '<span title="'+escaped+'">'+bar(p)+bar(after[i])+'</span>';
    }).join('');
    return '<div class="gp-title"><span>'+title+'</span><span>'+scale+'</span></div>'+
      '<div class="gp-chart" role="img" aria-label="'+title+' · '+scale+'">'+grid+
      '<div class="gp-focus"></div><div class="gp-columns">'+bars+'</div></div>'+
      '<div class="gp-connector" aria-hidden="true"></div>';
  }
  function render(){
    const after=rows[1+option()];
    let html=overview(after);
    html+='<div class="gp-row gp-head"><span>'+tr('Top 3','상위 3개')+'</span><span>'+tr('Probability','확률')+'</span><span>'+tr('Gradient','그래디언트')+'</span></div>';
    names.forEach((name,i)=>{
      const p=before[i],q=after[i];
      const bar=v=>'<i style="width:'+(100*v)+'%"></i>';
      const pct=v=>(100*v).toFixed(2)+'%';
      const g=v=>(i===0?'−':'+')+(i===0?1-v:v).toFixed(4);
      html+='<div class="gp-row"><b>'+name+'</b><div class="gp-bars">'+bar(p)+bar(q)+'</div><div>'+pair(pct(p),pct(q))+'</div><div>'+pair(g(p),g(q))+'</div></div>';
    });
    html+='<div class="gp-ratio">'+tr('Rome / France · gradient ratio','Rome / France · 그래디언트 성분비')+
      '<div><b>'+ratio(before)+'</b> → <b>'+ratio(after)+'</b></div></div>';
    host.innerHTML=html;
    host.hidden=false;
  }
  const ui=fig.querySelector('.gl-live'),canvas=ui.querySelector('canvas');
  const scene=lossView(canvas,mesh);
  const replay=ui.querySelector('.gl-replay'),scrub=ui.querySelector('input');
  const views=ui.querySelectorAll('[data-projection]');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let raf,running=false,progress=1,drag,after,vector,bars,details,ratioOut;
  const option=()=>Number(fig.querySelector('input[name="grad-scope"]:checked').value);
  function paint(t){
    progress=t;
    scrub.value=Math.round(t*1000);
    // Linear interpolation of probabilities gives exactly the same
    // interpolation of the full logit gradients, since g = p - e_y.
    const p=before.map((v,i)=>v+t*(after[i]-v));
    bars.forEach((bar,i)=>{bar.style.height=25*Math.log10(p[i]/.0001)+'%'});
    details.forEach(({bar,pct,grad},i)=>{
      bar.style.width=100*p[i]+'%';
      pct.textContent=(p[i]*100).toFixed(2)+'%';
      grad.textContent=(i?'+' :'−')+(i?p[i]:1-p[i]).toFixed(4);
    });
    ratioOut.textContent=ratio(p);
    const a=1+t*(vector[0]-1),b=t*vector[1];
    scene.paint(a,b);
    ui.querySelector('.gl-angle').textContent=(Math.atan2(b,a)*180/Math.PI).toFixed(2)+'°';
  }
  const scopes=fig.querySelectorAll('input[name="grad-scope"]');
  const duration=4000,hold=2600,rewind=900;
  const ease=f=>(1-Math.cos(Math.PI*f))/2;
  let elapsed=0,tour=false;
  function stop(){
    cancelAnimationFrame(raf);running=false;
    replay.textContent=tour||progress<1?tr('Play','재생'):tr('Play all','전체 재생');
  }
  function play(){
    if(running){stop();return}
    if(!tour&&progress===1){
      tour=true;elapsed=0;
      scopes[0].checked=true;loadScope();paint(0);
    }
    running=true;replay.textContent=tr('Pause','일시정지');
    let last=performance.now();
    function tick(now){
      elapsed+=Math.min(100,Math.max(0,now-last));last=now;
      if(elapsed<duration){
        paint(ease(elapsed/duration));
      }else if(!tour||option()===scopes.length-1){
        paint(1);tour=false;stop();return;
      }else if(elapsed<duration+hold){
        if(progress!==1)paint(1);
      }else if(elapsed<duration+hold+rewind){
        // Return to the same FP32 baseline before changing the rounding scope.
        paint(1-ease((elapsed-duration-hold)/rewind));
      }else{
        scopes[option()+1].checked=true;loadScope();elapsed=0;paint(0);
      }
      raf=requestAnimationFrame(tick);
    }
    raf=requestAnimationFrame(tick);
  }
  function loadScope(){
    const [fp,bf]=targetScores;
    ui.querySelector('.gl-target').textContent=tr('Paris logit ','Paris 로짓 ')+fp.toFixed(3)+
      (option()===2?tr(' (unchanged)',' (변화 없음)'):' → '+bf);
    render();
    after=rows[option()+1];vector=vectors[option()+1];
    bars=host.querySelectorAll('.gp-columns i:last-child');
    details=Array.from(host.querySelectorAll('.gp-row:not(.gp-head)'),r=>({
      bar:r.querySelector('.gp-bars i:last-child'),
      pct:r.querySelector(':scope > div:nth-child(3) span:last-child'),
      grad:r.querySelector(':scope > div:nth-child(4) span:last-child')
    }));
    ratioOut=host.querySelector('.gp-ratio b:last-child');
  }
  function choose(animate){
    tour=false;elapsed=0;loadScope();
    paint(animate&&!reduced.matches?0:1);stop();
    if(animate){playedGradient=true;if(!reduced.matches)play()}
  }
  function selectView(mode){
    projection=mode;
    views.forEach(btn=>btn.setAttribute('aria-pressed',String(btn.dataset.projection===mode)));
    canvas.dataset.view=mode;scene.build(mode);paint(progress);
    canvas.setAttribute('aria-label',mode+' · '+tr('Cross-entropy in logit space','로짓 공간의 교차 엔트로피'));
    canvas.tabIndex=mode==='3D'?0:-1;
    ui.querySelector('small').hidden=mode!=='3D';
  }
  ui.hidden=false;fig.classList.add('gl-ready');
  choose(false);selectView(projection);
  scopes.forEach(input=>input.onclick=()=>choose(true));
  views.forEach(btn=>btn.onclick=()=>selectView(btn.dataset.projection));
  replay.onclick=()=>{playedGradient=true;play()};
  scrub.oninput=()=>{
    playedGradient=true;tour=false;paint(+scrub.value/1000);
    elapsed=Math.acos(1-2*progress)/Math.PI*duration;stop();
  };
  canvas.onpointerdown=e=>{
    if(projection!=='3D')return;
    canvas.setPointerCapture(e.pointerId);drag=[e.clientX,e.clientY];
  };
  canvas.onlostpointercapture=()=>{drag=null};
  canvas.onpointermove=e=>{
    if(!drag||projection!=='3D')return;
    scene.rotate(e.clientX-drag[0],e.clientY-drag[1]);drag=[e.clientX,e.clientY];scene.paint(1+progress*(vector[0]-1),progress*vector[1]);
  };
  canvas.onkeydown=e=>{
    if(projection!=='3D'||!e.key.startsWith('Arrow'))return;
    e.preventDefault();scene.rotate(({ArrowLeft:-10,ArrowRight:10})[e.key]||0,({ArrowUp:-10,ArrowDown:10})[e.key]||0);paint(progress);
  };
  const resize=new ResizeObserver(()=>{if(fig.isConnected){scene.build(projection);paint(progress)}});
  resize.observe(canvas);
  const observer=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.intersectionRatio>=.85)){
      observer.disconnect();
      if(!playedGradient&&!reduced.matches&&!running){playedGradient=true;play()}
    }
  },{threshold:.85});
  observer.observe(ui.querySelector('.gl-panels'));
  clearGradient=()=>{stop();resize.disconnect();observer.disconnect()};

}
document.addEventListener('experiment-language',connectGradients);
connectGradients();

function connectVocab(){
  clearVocab?.();
  const fig=by('#fig-vocab');
  if(!fig)return;
  const ko=fig.closest('[lang]').lang==='ko';
  const plot=fig.querySelector('.v-plot'),canvas=plot.querySelector('canvas');
  const ctx=canvas.getContext('2d'),out=plot.querySelector('output');
  const style=getComputedStyle(fig);
  const color=(name,fallback)=>style.getPropertyValue('--fig-'+name).trim()||fallback;
  const blue=color('accent','#29549b'),ink=color('ink','#131215'),muted=color('muted','#62666e');
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  let frame,disposed=false,playing=false,request=0,points,base,geometry,scores,rank;
  const slider=fig.querySelector('#vocab-index'),play=fig.querySelector('.v-play');
  const records=measurements.vocabulary;
  const tr=(en,kr)=>ko?kr:en;
  let current,auto=false,timer;
  const selected=()=>records[+slider.value].step;
  function drawingTools(ctx){
    const text=(s,x,y,align='left',fill=muted,size=12,weight=400)=>{
      ctx.fillStyle=fill;ctx.font=weight+' '+size+'px system-ui,sans-serif';ctx.textAlign=align;ctx.fillText(s,x,y);
    };
    const dot=(x,y,r,fill)=>{
      ctx.beginPath();ctx.arc(x,y,r,0,2*Math.PI);ctx.fillStyle=fill;ctx.fill();
    };
    const line=(x,y,x2,y2,stroke,width=1)=>{
      ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(x2,y2);ctx.strokeStyle=stroke;ctx.lineWidth=width;ctx.stroke();
    };
    return {text,dot,line};
  }
  const {text,dot,line}=drawingTools(ctx);
  let expanded=true,transition,previousView,layer,pixels,xPixels,scale,cachedPoints;
  const positions=new Map();
  // Accumulate all points into one transparent bitmap. Split each dot across
  // adjacent rows so subpixel movement stays smooth even at low pixel density.
  function raster(t){
    const data=pixels.data,stride=pixels.width*4;
    data.fill(0);
    for(let i=0;i<points.length;i++){
      const y=(transition?transition[i]+t*(points[i]-transition[i]):points[i])*scale;
      const row=Math.floor(y),offset=row*stride+xPixels[i];
      const lower=Math.round((y-row)*26),upper=26-lower;
      for(let dx=0;dx<8;dx+=4){
        const j=offset+dx;
        data[j]+=upper*(1-data[j]/255);
        data[j+stride]+=26*(1-data[j+stride]/255);
        data[j+2*stride]+=lower*(1-data[j+2*stride]/255);
      }
    }
    layer.getContext('2d').putImageData(pixels,0,0);
  }
  const toggle=plot.querySelector('.v-inspect button:last-child');
  const castButton=plot.querySelector('.v-round');
  const gold=style.getPropertyValue('--cast-gold').trim()||'#AB600F';
  let phase=0,castFrame,castTimer;
  const fpHold=550,castDuration=870,bfHold=930;
  function stopCast(){
    cancelAnimationFrame(castFrame);clearTimeout(castTimer);
  }
  function castPhase(to){
    stopCast();
    const from=phase,start=performance.now();
    function tick(now){
      const t=reduced.matches?1:Math.max(0,Math.min(1,(now-start)/castDuration));
      phase=from+(to-from)*t*t*(3-2*t);
      if(expanded)inset({current,rank,scores});
      if(t<1)castFrame=requestAnimationFrame(tick);
      else castButton.textContent=to?tr('Show FP32','FP32 보기'):tr('Round to BF16','BF16 반올림');
    }
    tick(start);
  }
  castButton.onclick=()=>{
    observer.disconnect();stopTimeline();
    expanded=true;toggle.textContent=tr('Hide zoom','확대창 숨기기');
    castPhase(phase>.5?0:1);
  };
  function build(){
    if(!scores || !canvas.clientWidth)return;
    const w=canvas.clientWidth,h=canvas.clientHeight,dpr=Math.min(devicePixelRatio||1,3);
    const L=38,R=w-17,X=i=>L+i*(R-L)/(scores.length-1);
    // Fixed piecewise-linear axis. Keep the same pixels per logit in
    // all three late clusters, and retain every outlier in the gaps.
    const bands=[[-15,484],[25,362],[115,338],[155,250],
                 [630,226],[670,138],[1040,114],[1080,26]];
    const Y=v=>{
      let k=1;
      while(k<bands.length-1 && v>bands[k][0])k++;
      const [a,y]=bands[k-1], [b,z]=bands[k];
      return y+(v-a)*(z-y)/(b-a);
    };
    const left=Math.max(L+6,R-Math.min(310,Math.max(216,w*.49)));
    const insetTop=current.step>=90000?345:9;
    const sameSize=base && base.width===Math.round(w*dpr) && geometry.w===w;
    geometry={L,R,X,Y,left,insetTop,w};
    if(!positions.has(scores))positions.set(scores,scores.map(Y));
    points=positions.get(scores);
    if(sameSize)return;
    canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);
    ctx.setTransform(dpr,0,0,dpr,0,0);
    cachedPoints=null;
    scale=Math.min(dpr,2);
    layer=document.createElement('canvas');
    layer.width=Math.round(w*scale);layer.height=Math.round(h*scale);
    pixels=layer.getContext('2d').createImageData(layer.width,layer.height);
    xPixels=Int32Array.from({length:scores.length},(_,i)=>4*Math.round(X(i)*scale-1)+3);
    text(tr('Logit','로짓'),L-6,13,'right',ink,12,600);
    // Slash marks identify the three compressed intervals.
    for(const v of [70,392.5,855]){
      const y=Y(v);
      for(const d of [-2,2])line(L-4,y+d+2,L+4,y+d-2,muted,1.2);
    }
    for(const v of [-10,0,10,20,115,125,135,145,155,630,640,650,660,670,1040,1050,1060,1070,1080]){
      line(L,Y(v),R,Y(v),v===0?'#aeb6c1':'#e6e7ea');
      text(v,L-7,Y(v)+4,'right',muted,11);
    }
    for(const i of w<430?[0,25000,50000]:[0,10000,20000,30000,40000,50000])
      text(i?i/1000+'k':0,X(i),501,'center',muted,11);
    text(tr('Vocabulary · token ID','어휘 목록 · 토큰 ID'),(L+R)/2,520,'center',muted,11);
    base=document.createElement('canvas');base.width=canvas.width;base.height=canvas.height;
    base.getContext('2d').drawImage(canvas,0,0);

  }
  function bounds({current,scores,rank}){
    const initial=current.step===0;
    // Keep both candidate IDs and both BF16 endpoints inside the inset.
    const high=Math.ceil(Math.max(scores[rank[0]],current.top[0][2]))+1;
    const low=Math.floor(Math.min(scores[rank[1]],current.top[1][2]))-1;
    return {initial,high:initial?2.65:high,low:initial?2.35:low,end:initial?scores.length-1:16000};
  }
  function focusBox(view){
    const {Y}=geometry;
    const {high,low,end}=bounds(view);
    return {end,top:Y(high)-2,height:Math.max(5,Y(low)-Y(high)+4)};
  }
  let visibleBox,progress=1,panelTop,panelCache;
  function trackBox(u){
    const {X,L,left}=geometry;
    const target=focusBox({current,scores,rank});
    const from=previousView?.box||target;
    const mix=key=>from[key]+(target[key]-from[key])*u;
    visibleBox={end:mix('end'),top:mix('top'),height:mix('height')};
    if(!expanded)return;
    const {end,top,height}=visibleBox;
    const right=X(end)+2;
    const sx=Math.min(right,left-15),sy=top;
    const ey=panelTop+106;
    ctx.save();
    ctx.strokeStyle=blue;ctx.lineWidth=1.2;
    ctx.strokeRect(L-2,top,right-L+2,height);
    // Anchor the connector to the same point on the inset throughout playback.
    ctx.beginPath();
    ctx.moveTo(sx,sy);
    ctx.bezierCurveTo(sx+(left-sx)*.45,sy,left-(left-sx)*.38,ey,left,ey);
    ctx.lineWidth=1;ctx.strokeStyle='#29549b88';ctx.stroke();
    ctx.restore();
  }
  function inset(view,amount=phase){
    const {R,left}=geometry;
    // Move one cached image so text and tick marks keep their relative positions.
    const ratio=canvas.width/geometry.w;
    if(panelCache?.record!==view.current || panelCache.width!==canvas.width){
      const bitmap=panelCache?.width===canvas.width?panelCache.bitmap:document.createElement('canvas');
      if(!panelCache || panelCache.width!==canvas.width){
        bitmap.width=Math.ceil((R-left+4)*ratio);
        bitmap.height=Math.ceil(141*ratio);
      }
      const context=bitmap.getContext('2d');
      context.setTransform(ratio,0,0,ratio,(2-left)*ratio,-162*ratio);
      context.clearRect(left-2,162,R-left+4,141);
      paintInset(view,context,true);
      panelCache={record:view.current,width:canvas.width,bitmap};
    }
    const {bitmap}=panelCache;
    ctx.drawImage(bitmap,left-2,panelTop-2,bitmap.width/ratio,bitmap.height/ratio);
    ctx.save();
    ctx.translate(0,panelTop-164);
    paintInset(view,ctx,false,amount);
    ctx.restore();
  }
  function paintInset(view,ctx,background,phase=0){
    const {text,dot,line}=drawingTools(ctx);
    const {R,left}=geometry;
    const {scores,rank,current}=view;
    const {initial,end,high,low}=bounds(view);
    const x=i=>left+43+(R-left-64)*i/end,y=v=>279-80*(v-low)/(high-low);
    const step=current.step?current.step/1000+'k':'0';
    if(background){
      ctx.fillStyle='white';
      ctx.fillRect(left,164,R-left,137);
      ctx.strokeStyle='#b9c8df';ctx.strokeRect(left,164,R-left,137);
      text(tr('Top logits','상위 로짓')+' · '+step,left+9,182,'left',ink,11,650);
      for(const v of [low,(low+high)/2,high]){
        text(Number(v.toFixed(2)),x(0)-8,y(v)+3,'right',muted,10);
      }
      for(const id of [0,initial?25000:8000,initial?50000:16000])
        text(id?id/1000+'k':id,x(id),294,'center',muted,10);
      for(let i=0;i<=end;i++)if(scores[i]>=low && !rank.includes(i))dot(x(i),y(scores[i]),1.7,'#b6bbc3');
      // The FP32 lattice is subpixel here. Step through actual positive BF16
      // values, recomputing the spacing at every power-of-two boundary.
      line(x(0)-3,y(low),x(0)-3,y(high),blue,2);
      const unit=v=>2**(Math.floor(Math.log2(v))-7);
      const targets=new Set(current.top.map(t=>t[2]));
      for(let v=Math.ceil(low/unit(low))*unit(low);v<=high;v+=unit(v)){
        const target=targets.has(v);
        line(x(end)+2,y(v),x(end)+11,y(v),gold,1.4);
        ctx.globalAlpha=target ? .75 : .16;
        line(x(0),y(v),x(end),y(v),gold,target?1.4:.8);
        ctx.globalAlpha=1;
      }
      ctx.save();ctx.setLineDash([3,3]);ctx.globalAlpha=.7;
      for(const id of rank)line(x(0),y(scores[id]),x(id),y(scores[id]),blue,1.2);
      ctx.restore();
      return;
    }
    ctx.save();
    const tie=current.ties>1;
    text(phase===0?'FP32':phase===1?(tie?tr('BF16 · Tie','BF16 · 동점'):'BF16'):'FP32 → BF16',R-9,182,'right',phase?gold:blue,11,600);
    rank.forEach((id,k)=>{
      const rounded=current.top[k][2];
      const a=x(id),b=y(scores[id]+(rounded-scores[id])*phase),side=id<rank[1-k]?-1:1;
      const tx=side<0?Math.max(x(0)+42,a-9):Math.min(R-32,a+12);
      const below=initial?side>0:k===1;
      const ty=below?Math.min(278,Math.max(y(scores[id]),y(rounded))+17):Math.max(198,Math.min(y(scores[id]),y(rounded))-15);
      dot(a,y(scores[id]),2.7,blue);
      line(a,b,tx,ty,muted);
      dot(a,b,4.6,'white');dot(a,b,3.5,blue);
      ctx.globalAlpha=phase;dot(a,b,3.5,gold);ctx.globalAlpha=1;
      const label=current.top[k][0]+' '+(phase>=.95?rounded:scores[id].toFixed(3));
      ctx.font='600 11px system-ui,sans-serif';
      const width=ctx.measureText(label).width;
      const start=Math.max(x(0),Math.min(R-width-10,side<0?tx-width:tx));
      ctx.fillStyle='rgba(255,255,255,.95)';ctx.fillRect(start-2,ty-9,width+4,14);
      text(label,start,ty+3,'left',phase>=.95?gold:blue,11,600);
    });
    ctx.restore();
  }
  function draw(t=1,hover){
    if(!geometry)return;
    const {X,Y,L,R}=geometry;
    ctx.save();ctx.resetTransform();ctx.fillStyle='white';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(base,0,0);ctx.restore();
    // Interpolate screen positions by token ID only. All ranks and labels use measured endpoints.
    const moving=transition && t<1;
    const u=t*t*(3-2*t);
    if(moving || cachedPoints!==points){
      raster(u);
      cachedPoints=moving?null:points;
    }
    ctx.drawImage(layer,0,0,geometry.w,524);
    // Keep the last measured pair in the inset until the next checkpoint arrives.
    progress=u;
    const glide=t*t*t*(10+t*(-15+6*t));
    panelTop=moving?previousView.panelTop+(geometry.insetTop-previousView.panelTop)*glide:geometry.insetTop;
    trackBox(u);
    if(expanded){
      // Keep the panel opaque. Blend only its contents as the new sample settles.
      if(moving && t>.74 && previousView.snapshot){
        inset({scores,rank,current},0);
        const v=(t-.74)/.26;
        ctx.save();
        ctx.globalAlpha=1-v*v*(3-2*v);
        ctx.drawImage(previousView.snapshot,geometry.left,panelTop,geometry.R-geometry.left,137);
        ctx.restore();
      }else inset(moving?previousView:{scores,rank,current});
    }
    ctx.save();
    ctx.globalAlpha=moving?Math.max(0,(u-.72)/.28):1;
    for(const id of rank)dot(X(id),Y(scores[id]),2.6,blue);
    const first=X(rank[0]);
    text(scores[rank[0]].toFixed(2),current.step===0?first-34:Math.max(L+32,first+9),Y(scores[rank[0]])-10,'left',blue,12,650);
    ctx.restore();
    if(hover){dot(hover[0],hover[1],5,'white');dot(hover[0],hover[1],3,ink)}
  }
  function settle(){
    cancelAnimationFrame(frame);transition=null;previousView=null;playing=false;
    if(current && geometry){
      phase=0;castButton.textContent=tr('Round to BF16','BF16 반올림');
      describe();draw();
      clearTimeout(castTimer);
      if(!reduced.matches && !disposed && expanded)castTimer=setTimeout(()=>castPhase(1),fpHold);
    }
  }
  function animate(origin){
    transition=origin;playing=true;
    const travel=Math.abs(geometry.insetTop-previousView.panelTop)/336;
    const duration=auto?1050+800*travel:420+650*travel;
    const start=performance.now();
    function tick(now){
      const t=Math.min(1,Math.max(0,(now-start)/duration));
      if(t===1){settle();schedule();return}
      draw(t);
      frame=requestAnimationFrame(tick);
    }
    tick(start);
  }
  function resetLabel(){
    inspected=null;
    out.textContent=current.top.map(([name,id])=>name+' · ID '+id).join(' / ');
  }
  let inspected=null;
  function showToken(id){
    const raw=tokenNames?.[id];
    const name=raw==null?tr('Unassigned','미할당'):JSON.stringify(raw).slice(1,-1).replace(/ /g,'␣');
    out.textContent=(tokenNames?name+' · ':'')+'ID '+id+' · '+tr('Logit ','로짓 ')+scores[id].toFixed(4);
  }
  tokenTable.then(()=>{if(!disposed && inspected!==null)showToken(inspected)});
  canvas.onpointerdown=e=>{if(e.pointerType==='touch')canvas.onpointermove(e)};
  canvas.onpointermove=e=>{
    if(playing||auto||!geometry)return;
    const r=canvas.getBoundingClientRect(),mx=e.clientX-r.left,my=e.clientY-r.top;
    if(expanded && mx>=geometry.left && my>=geometry.insetTop && my<=geometry.insetTop+137){resetLabel();draw();return}
    let distance=100,near;
    const {L,R,X}=geometry,ratio=(points.length-1)/(R-L);
    const end=Math.min(points.length,Math.ceil((mx+10-L)*ratio));
    for(let i=Math.max(0,Math.floor((mx-10-L)*ratio));i<end;i++){
      const d=(mx-X(i))**2+(my-points[i])**2;
      if(d<distance){near=[X(i),points[i],i];distance=d}
    }
    if(!near){resetLabel();draw(1);return}
    cancelAnimationFrame(frame);
    inspected=near[2];showToken(inspected);
    draw(1,near);
  };
  canvas.onpointerleave=e=>{if(!playing && e.pointerType!=='touch'){resetLabel();draw(1)}};
  function stopTimeline(scrubbing=false){
    clearTimeout(timer);auto=false;if(playing && !scrubbing)settle();
    play.textContent=+slider.value===records.length-1?tr('Replay','다시 재생'):tr('Play','재생');
  }
  function schedule(){
    clearTimeout(timer);
    if(!auto)return;
    if(+slider.value===records.length-1){stopTimeline();return}
    const next=records[+slider.value+1].step;
    loadScores(next).catch(()=>logitBuffers.delete(next));
    timer=setTimeout(()=>{slider.stepUp();update(true)},reduced.matches?1800:fpHold+castDuration+bfHold);
  }
  function startTimeline(){
    observer.disconnect();
    if(+slider.value===records.length-1)slider.value=0;
    auto=true;play.textContent=tr('Pause','일시정지');
    update();
  }
  function describe(){
    const [a,b]=current.top;
    fig.querySelector('.v-winner').textContent=a[0];
    const leader=scores[a[1]],runner=scores[b[1]];
    const gap=leader-runner;
    const step=fmt(current.step);
    fig.querySelector('.v-current').textContent=ko?step+'스텝':'Step '+step;
    slider.setAttribute('aria-valuetext',step);
    fig.querySelectorAll('.v-track span').forEach((el,i)=>el.classList.toggle('active',i===+slider.value));
    const math=fig.querySelector('.v-math b'),cast=fig.querySelector('.v-cast b');
    math.textContent=a[0]+' '+leader.toFixed(3)+' · '+b[0]+' '+runner.toFixed(3)+'  ('+tr('gap ','차이 ')+gap.toFixed(3)+')';
    fig.querySelector('.v-prompt small').textContent=current.step===0?tr('Untrained · FP32 top pick','학습 전 · FP32 1위'):tr('Next token · FP32 top pick','다음 토큰 · FP32 1위');
    cast.textContent=current.ties>1?tr(current.ties+' tied for first at '+a[2],current.ties+'개 공동 1위 (로짓 '+a[2]+')'):
      a[0]+tr(' wins',' 단독 1위')+'  ('+a[2]+' > '+b[2]+')';
    canvas.setAttribute('aria-label',step+' · '+math.textContent+' · '+cast.textContent);
    resetLabel();
  }
  // Same token order and scale on both sides. Compress only the middle interval.
  const comparison=by('#fig-offset-change canvas');
  function drawOffsets(rows){
    const w=comparison.clientWidth,h=290,dpr=Math.min(devicePixelRatio||1,3);
    if(!w)return;
    comparison.width=Math.round(w*dpr);comparison.height=Math.round(h*dpr);
    const c=comparison.getContext('2d');
    c.scale(dpr,dpr);
    const {text,line,dot}=drawingTools(c);
    const left=36,right=w-5,mid=(left+right)/2,gap=w<420?42:56;
    const y=v=>v<=15?190+(15-v)*2.5:v>=1035?30+(1080-v)*2.5:190-(v-15)*47.5/1020;
    const means=rows.map(row=>row.reduce((s,v)=>s+v,0)/row.length);
    const spacings=means.map(m=>2**(Math.floor(Math.log2(Math.abs(m)))-7));
    const tickWidth=9;
    const ends=[mid-gap,mid+gap];
    const pos=[y(means[0]),y(means[1])];
    for(const tick of [-10,0,10,1040,1050,1060,1070,1080]){
      text(tick,left-6,y(tick)+4,'right',muted,11);
      line(left,y(tick),mid-gap,y(tick),'#e6e7ea');
      line(mid+gap,y(tick),right,y(tick),'#e6e7ea');
    }
    for(const d of [-2,2])line(left-4,167+d,left+4,163+d,muted,1.2);
    text(tr('Logit','로짓'),left-5,13,'right',ink,11,600);
    rows.forEach((row,k)=>{
      const x0=k?mid+gap:left,x1=k?right:mid-gap,center=(x0+x1)/2;
      text(k?'143K':'1K',center,13,'center',ink,13,650);
      c.fillStyle=ink;c.globalAlpha=Math.min(.15,(x1-x0)/1800);
      row.forEach((v,i)=>c.fillRect(x0+(x1-x0-1)*i/(row.length-1),y(v)-.5,1,1));
      c.globalAlpha=1;
      line(x0,pos[k],x1,pos[k],blue,1.6);
      dot(ends[k],pos[k],3,blue);
      // At 1K even the widest BF16 step here projects to <0.16 px.
      // Draw the unresolved ticks as a band, and individual levels at 143K.
      const spacing=spacings[k];
      if(k===0){
        c.save();c.fillStyle=gold;c.globalAlpha=.4;
        c.fillRect(x1+1,y(12),tickWidth,y(-12)-y(12));
        c.restore();
      }else{
        for(let v=1040;v<=1080;v+=spacing){
          line(x0-1-tickWidth,y(v),x0-1,y(v),gold,1.6);
          c.save();c.globalAlpha=.45;c.setLineDash([3,3]);
          line(x0,y(v),x1,y(v),gold,1);
          c.restore();
        }
      }
      const labelY=k?174:119;
      text(tr('Mean','평균'),center,labelY-17,'center',muted,11);
      text(means[k].toFixed(2).replace('-','−'),center,labelY,'center',blue,14,650);
      text(tr('BF16 spacing','BF16 간격'),center,labelY+23,'center',gold,11,500);
      text(String(spacing),center,labelY+40,'center',gold,14,650);
      text('0',x0,270,'left',muted,11);
      text('50k',x1,270,'right',muted,11);
    });
    text(tr('Token ID','토큰 ID'),mid,285,'center',muted,11);
    const centerY=(pos[0]+pos[1])/2;
    for(const k of [0,1]){
      line(ends[k],pos[k],mid,pos[k],blue,1.3);
      line(mid,pos[k],mid,centerY+(k?-43:43),blue,1.3);
    }
    for(const dx of [-4,4])line(mid+dx,pos[1]+8,mid,pos[1]+1,blue,1.5);
    text(tr('Mean shift','평균 변화'),mid,centerY-26,'center',muted,11,500);
    text('+'+(means[1]-means[0]).toFixed(2),mid,centerY-8,'center',blue,w<420?13:16,700);
    text(tr('BF16 spacing','BF16 간격'),mid,centerY+14,'center',gold,11,500);
    text('×'+spacings[1]/spacings[0],mid,centerY+32,'center',gold,w<420?13:16,700);
  }
  let offsetResize;
  if(comparison)Promise.all([1000,143000].map(loadScores)).then(rows=>{
    if(disposed)return;
    comparison.hidden=false;
    offsetResize=new ResizeObserver(()=>drawOffsets(rows));
    offsetResize.observe(comparison);
  }).catch(()=>{comparison.parentElement.hidden=true});
  async function update(smooth=false){
    stopCast();
    const step=selected(),version=++request;
    if(playing)cancelAnimationFrame(frame);
    try{
      const next=await loadScores(step);
      if(disposed||version!==request)return;
      let origin;
      if(points && smooth && !reduced.matches){
        // Retarget rapid slider changes from the last painted frame.
        origin=playing?points.map((v,i)=>transition[i]+(v-transition[i])*progress):points;
        const snapshot=document.createElement('canvas');
        const scale=canvas.width/geometry.w;
        snapshot.width=Math.round((geometry.R-geometry.left)*scale);
        snapshot.height=Math.round(137*scale);
        snapshot.getContext('2d').drawImage(canvas,geometry.left*scale,panelTop*scale,
          snapshot.width,snapshot.height,0,0,snapshot.width,snapshot.height);
        previousView={...(previousView||{scores,rank,current}),box:visibleBox,panelTop,snapshot:expanded?snapshot:null};
      }
      scores=next;current=records[+slider.value];
      let a=0,b=1;
      if(scores[b]>scores[a])[a,b]=[b,a];
      for(let i=2;i<scores.length;i++){
        if(scores[i]>scores[a]){b=a;a=i}
        else if(scores[i]>scores[b])b=i;
      }
      rank=[a,b];
      if(rank.some((id,i)=>id!==current.top[i][1]))throw Error('Unexpected top tokens');
      plot.hidden=false;build();
      if(origin)animate(origin);
      else {settle();schedule()}
    }catch{
      logitBuffers.delete(step);
      if(version===request){stopTimeline();plot.hidden=true;fig.querySelector('.v-current').textContent=tr('Data unavailable','데이터 로드 실패')}
    }
  }
  const resize=new ResizeObserver(()=>{if(canvas.clientWidth && base && Math.round(canvas.clientWidth*Math.min(devicePixelRatio||1,3))!==base.width){build();if(!playing)draw()}});
  resize.observe(canvas);
  const observer=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.intersectionRatio>=.45))startTimeline();
  },{threshold:.45});
  fig.querySelector('.v-time').hidden=false;
  play.onclick=()=>auto?stopTimeline():startTimeline();
  slider.oninput=()=>{observer.disconnect();stopTimeline(true);update(true)};
  toggle.onclick=()=>{
    expanded=!expanded;
    toggle.textContent=expanded?tr('Hide zoom','확대창 숨기기'):tr('Show zoom','확대창 보기');
    if(!playing && geometry)draw();
  };
  clearVocab=()=>{disposed=true;offsetResize?.disconnect();stopTimeline();stopCast();observer.disconnect();resize.disconnect();cancelAnimationFrame(frame)};
  if(!reduced.matches && +slider.value===0)observer.observe(fig);
  stopTimeline();update();
}
document.addEventListener('experiment-language',connectVocab);
connectVocab();
