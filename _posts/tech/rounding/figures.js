// The two languages share all measurements, series, controls and axes.
const korean = () => document.documentElement.lang === "ko";
const labels = {
  "In range": "범위 충족", "Proved ≤ 1°": "1° 이내 보장", "Seen > 1°": "실측 > 1°",
  "Rank-preserving rotation and two-token reversal": "순위가 유지되는 회전과 두 토큰의 부호 반전",
  "SMT checks for gradient bounds": "그래디언트 상한에 대한 SMT 검증",
  "Full gradient differences in exact integer units": "정수 연산으로 구한 전체 그래디언트 차이",
  "Pre-cast bounds for LM head weights": "변환 전에 구한 LM 헤드 가중치의 상한",
  "logit direction bounds": "로짓 그래디언트 방향의 상한",
  "Median turn per token · log scale": "토큰별 회전 각도의 중앙값 · 로그 눈금",
  "Pre-cast upper bound": "변환 전에 구한 상한",
  "Observed in FP64": "FP64 실측",
  "Share of token positions at or below 1°": "회전이 1° 이내인 위치의 비율",
  "Certified ≤ 1°": "1° 이내 보장", "Observed ≤ 1°": "1° 이내 실측",
  "Bound · median": "상한 중앙값", "Turn · median": "실측 중앙값", "Turn · max": "실측 최댓값",
  "Guaranteed": "보장", "Unresolved": "미판정", "Measured > 1°": "실측 > 1°",
  "Class": "클래스", "Target": "정답", "Competitor 1": "경쟁 1", "Competitor 2": "경쟁 2",
  "First gap": "첫째 간격", "Second gap": "둘째 간격", "Stage": "단계", "Turn": "회전",
  "Forward bound": "순전파 상한", "Forward only, FP64": "순전파만 반영, FP64",
  "Before returning, FP32": "반환 직전, FP32", "After returning, BF16": "반환 직후, BF16",
  "Return cast alone": "반환 자체의 회전",
  "Block": "구간", "Head limit": "헤드 상한", "Head turn": "헤드 실측", "Full limit": "전체 상한", "Full turn": "전체 실측",
  "Checkpoint (step)": "체크포인트 (학습 스텝)",
  "Logits": "로짓", "LM head output": "LM 헤드 출력", "Stored in BF16": "BF16 저장 후",
  "Tie": "동점", "Play": "재생", "Pause": "일시정지",
  "Path": "계산 순서", "Winner": "1위 로짓", "Runner-up": "2위 로짓",
  "Cast first": "바로 BF16 변환", "Center first": "최댓값 먼저 빼기",
  "Between paths": "두 경로 간", "Mean first": "평균 먼저 빼기",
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
  "Angle to the FP32 gradient · log scale": "FP32 그래디언트와 이루는 각도 · 로그 눈금",
  "Final checkpoint": "마지막 체크포인트", "Maximum": "최댓값",
  "Raw BF16": "바로 BF16 변환", "Raw FP16": "바로 FP16 변환", "Centered BF16": "최댓값 뺀 뒤 BF16",
  "Rescored token ratios outside [0.8, 1.2]": "다시 계산한 확률비가 [0.8, 1.2]를 벗어난 비율",
  "Final rescore": "최종 재평가", "Outside": "구간 밖",
  "Loss gaps above 0.01 nat · character LM": "손실 차이가 0.01 nat를 넘은 비율 · 문자 언어 모델",
  "Same-weight replay across three seeds": "세 시드에서 가중치를 고정한 뒤 재측정",
  "Final loss": "최종 손실", "Input logits": "입력 로짓",
  "Step": "스텝", "Storage path": "저장 방식", "Mean loss (nats)": "평균 손실 (nat)",
  "Fixed checkpoint": "고정한 체크포인트", "Original": "이동 전", "Shifted": "이동 후",
  "Counterexample requested": "Z3에 존재 여부를 물은 경우",
  "unshifted tie, centered strict": "바로 변환하면 동점이지만 최댓값을 먼저 빼면 순위 유지",
  "raw order reversal": "바로 변환하면 순위 역전",
  "raw tie above 1/8": "차이가 1/8을 초과해도 바로 변환하면 동점",
  "centered order failure": "최댓값을 먼저 뺀 뒤 단독 1위가 사라짐",
  "trained pair": "학습한 문자 모델의 두 로짓이 반례 조건을 만족",
  "gap change without a tie": "동점이 생기지 않아도 두 경로의 로짓 차이가 달라짐",
  "rounding rule differs from BF16": "비트 연산 결과와 BF16 반올림 결과가 다름",
  "old 1/8 bound in larger domain": "넓힌 범위에서 1/8을 초과하는 차이가 사라짐",
  "raw tie above 8": "넓힌 범위에서 차이가 8을 초과해도 동점",
  "wide centered order failure": "넓힌 범위에서 최댓값을 먼저 빼도 단독 1위가 사라짐",
  "wide raw order reversal": "넓힌 범위에서 바로 변환하면 순위 역전",
  "wide rounding rule differs from BF16": "넓힌 범위에서 비트 연산과 BF16 반올림 결과가 다름",
  "Pythia top pair, step 143000, block 0, position 2": "Pythia 143,000스텝, 0번 구간 2번 위치의 상위 두 로짓이 반례 조건을 만족",
  "both loss changes smaller than 1/64": "두 정답 후보 모두 손실 변화가 1/64 nat 미만",
  "Two- and three-class examples": "두 클래스와 세 클래스 예시", "SMT checks": "SMT 검증",
  "logits": "로짓", "CE check": "교차 엔트로피 검증", "backward": "역전파", "rollouts": "롤아웃",
  "Character LM": "문자 언어 모델", "raw": "바로 BF16 변환", "centered": "최댓값 먼저 빼기",
  "float": "FP32", "replay": "재측정", "tie detector": "동점 검출기",
  "Independent FP64 check": "별도 FP64 검산", "offset intervention": "공통 이동 실험",
};
const local = word => korean() && typeof word === "string"
  ? labels[word] ?? word.replace(/^seed (\d+)$/i, "시드 $1") : word;

// Draw all plots from the same frozen records as the downloadable tables.
const $ = id => document.getElementById(id);
const records = Object.fromEntries(experiment.records.map(r=>[r.key,r]));
const steps = experiment.records.filter(r=>r.key.startsWith('pythia-')).map(r=>r.step);
const at = (name,s)=>records[name+"-"+s];
const probes=steps.map(s=>at('pythia',s));
const shortStep = n=>n>=1000 ? (n/1000)+'k' : String(n);
const num = n=>n.toLocaleString("en-US");
const pct=(part,whole,decimals=1)=>(100*part/whole).toFixed(decimals)+'%';
const fmt=(n,d=3)=>n.toFixed(d);
const angle=n=>(n>=1?n.toFixed(2):n>=.01?n.toFixed(3):n.toFixed(4))+'°';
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
function demo(){
  const row=records.toy.table.find(r=>r.delta===1/32), i=Number($("translation").value);
  const c=row.c[i], t=c+row.delta,[u,v]=row.stored[i],tied=u===v;
  const w=width("demo-plot"),small=w<465, left=small?94:174,right=w-(small?45:82),top=38,low=113;
  const a=[txt(0,top+4,local(small?'Logits':'LM head output'),'start',ink,small?13:15),
    txt(0,low+4,local(small?'BF16':'Stored in BF16'),'start',ink,small?13:15),
    ln(left-18,top,right+18,top),ln(left-18,low,right+18,low),
    ln(left,top,left,low,gray,1.6),ln(right,top,tied?left:right,low,tied?accent:ink,2.2),
    txt(left,top-14,c,'middle',gray,small?13:16),txt(right,top-14,t,'middle',ink,small?13:16,true),
    dot(left,top,4.6,gray),dot(right,top,5.2,ink)];
  if(tied){
    a.push(dot(left,low,7,ink),dot(left,low,3,'white'),txt(left,low+25,u,'middle',ink,small?14:16,true),
      txt(right,low+5,local('Tie'),'middle',accent,15,true));
  }else{
    a.push(dot(left,low,4.6,gray),dot(right,low,5.2,ink),
      txt(left,low+25,v,'middle',gray,small?13:16),txt(right,low+25,u,'middle',ink,small?13:16,true));
  }
  svg("demo-plot",w,157,korean() ? `공통으로 ${c} 더하기. 로짓 ${t}, ${c}를 반올림하면 ${u}, ${v}.` : `Shift ${c}. Logits ${t} and ${c} round to ${u} and ${v}.`,a);
  $("offset").value=c;
  $("translation").setAttribute("aria-valuetext",String(c));
  $("demo-readout").innerHTML=`<div class="lm-pair"><span>${local('Cast first')} <b style="color:${tied?accent:ink}">${fmt(row.raw[i],6)}</b></span><span>${local('Center first')} <b>${fmt(row.centered[i],6)}</b></span></div><small>${korean()?"교차 엔트로피의 단위는 nat이다. 위쪽의 굵은 숫자가 정답 로짓이다.":"Cross-entropy in nats. The bold input is the target logit."}</small>`;
}
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
let timer;
function play(on) {
  clearInterval(timer);
  timer=undefined;
  $("animate").textContent=local(on?'Pause':'Play');
  if(on) timer=setInterval(()=>{
    if(document.hidden) return;
    const range=$("translation");
    range.value=(Number(range.value)+1)%7;
    demo();
  },1800);
}
reduced.addEventListener("change",()=>play(false));
function witness(){
  const which=$('proof-case').value;
  const q=records.proof.queries[{solver:0,trained:4,public:12}[which]];
  const v=n=>Number(n.toFixed(8));
  table('witness',['Path','Winner','Runner-up'],[
    ['FP32',v(q.x),v(q.y)],['Cast first',v(q.bf_x),v(q.bf_y)],['Center first',0,v(q.centered_y)]]);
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
function rotation(){
  const mode=$("gradient").value;
  const stats=steps.map(s=>at("angles",s).summary);
  const median=(k,d)=>d[k][mode].p50;
  trace("rotation",{title:'Angle to the FP32 gradient · log scale',labels:steps,log:true,ticks:[.0001,.001,.01,.1,1,10,100],unit:'°',
    series:[{label:'Cast first',color:accent,data:stats.map(d=>median('raw_ref',d))},
      {label:'Center first',color:ink,data:stats.map(d=>median('center_ref',d))}]});
  table("rotation-values",['Final checkpoint','Median','Maximum'],
    [['Cast first','raw_ref'],['Center first','center_ref'],['Between paths','shift']].map(([label,k])=>{
      const d=stats.at(-1)[k][mode];return [label,angle(d.p50),angle(d.max)];
    }));
}
function budget(){
  const mode=$("budget-view").value;
  const rows=steps.map(s=>at("turn",s)[mode]);
  if ($("budget-quantity").value==="coverage") {

    trace("budget-plot",{title:'Share of token positions at or below 1°',labels:steps,ticks:[0,25,50,75,100],unit:'%',
      series:[{label:'Observed ≤ 1°',color:ink,data:rows.map(d=>100*(d.angle.n-d.beyond_one)/d.angle.n)},
              {label:'Certified ≤ 1°',color:accent,data:rows.map(d=>100*d.certified1/d.angle.n)}]});
    table("budget-table",['Step','Guaranteed','Unresolved','Measured > 1°'],rows.map((d,i)=>
      [shortStep(steps[i]),num(d.certified1),num(d.angle.n-d.certified1),num(d.beyond_one)]));
  } else {
    trace("budget-plot",{title:'Median turn per token · log scale',labels:steps,log:true,ticks:[.0001,.001,.01,.1,1,10,100],unit:'°',
      series:[{label:'Observed in FP64',color:ink,data:rows.map(d=>d.angle.p50)},
              {label:'Pre-cast upper bound',color:accent,data:rows.map(d=>d.best.p50)}]});
    table("budget-table",["Step","Bound · median","Turn · median","Turn · max"],rows.map((d,i)=>
      [shortStep(steps[i]),fmt(Math.ceil(1000*d.best.p50)/1000,3)+'°',angle(d.angle.p50),angle(d.angle.max)]));
  }
}
function certificateTables(){
  const rec=records.flip, b=rec.boundary;
  table("boundary-table",['Class','FP32','BF16'],["Target","Competitor 1","Competitor 2"].map((label,i)=>
    [label,i===1?b.original[2]+' + 2⁻¹⁹':b.original[i],b.stored[i]]));
  table("flip-table",['Path','First gap','Second gap','dL/dw'],[['FP32','float'],['Cast first','raw'],['Center first','centered']].map(([label,k])=>{
    const s=rec[k];
    return [label,...s.stored.map(([x,y])=>x-y),(s.dw<0?'−':'+')+fmt(Math.abs(s.dw),6)];
  }));
  const ex=at("turn",10000).centered.counterexamples[0];
  table("return-table",['Stage','Turn'],[
    ['Forward bound',ex.budget],['Forward only, FP64',ex.observed],
    ['Before returning, FP32',ex.before],['After returning, BF16',ex.returned],
    ['Return cast alone',ex.return_only]
  ].map(([label,x])=>[label,fmt(x,6)+'°']));
  blocks();
}
function blocks(){
  const heads=records['head-ball'].rows, gradients=records['gradient-ball'].rows;
  const ceiling=x=>x==null?'—':fmt(Math.ceil(x*1000)/1000,3)+'°';
  table("block-table",['Block','Head limit','Head turn','Full limit','Full turn'],heads.map((d,i)=>{
    const full=gradients[i][$('block-view').value];
    return [d.block,ceiling(d.upper),angle(d.angle),ceiling(full.upper),angle(full.angle)];
  }));
}

function tim(){
  const reverse=$("rollout").value==="raw";
  const names=reverse?[['FP32','raw_to_float',accent]]:[['Raw BF16','float_to_raw',accent],['Centered BF16','float_to_centered',ink],['FP16','float_to_half',gray]];
  trace("tim-chart",{title:'Rescored token ratios outside [0.8, 1.2]',labels:steps,ticks:[0,25,50,75,100],unit:'%',
    series:names.map(([label,k,color])=>({label,color,data:steps.map(s=>{
      const v=at("tim",s)[k];return 100*(v.above+v.below)/v.tokens;
    })}))});
  table("tim-table",['Final rescore','r < 0.8','r > 1.2','Outside'],names.map(([label,k])=>{
    const m=at("tim",steps.at(-1))[k];return [label,num(m.below),num(m.above),pct(m.above+m.below,m.tokens,2)];
  }));
}
function training(){
  const traces=[0,1,2].map(i=>at('replay',i).trace);
  const ix=[0,100,300,500,750,1000,1500,2000];
  trace("training-chart",{title:'Loss gaps above 0.01 nat · character LM',labels:ix,ticks:[0,5,10,15,20],unit:'%',
    series:[{label:'Same-weight replay across three seeds',color:ink,data:ix.map(step=>
       traces.reduce((a,t)=>a+t.find(d=>d.step===step).metrics.shift.gt1e2,0)*100/(8192*3))}]});
  table('training-table',['Final loss','Cast first','Center first','FP32'],[0,1,2].map(seed=>
    ['Seed '+seed,...['raw','centered','float'].map(name=>fmt(at(name,seed).final.native,4))]));
}
function staticTables(){
  table('monitor-summary',['Path','In range','Proved ≤ 1°','Seen > 1°'],[['Cast first','raw'],['Center first','centered']].map(([label,arm])=>{
    const turns=steps.map(s=>at('turn',s)[arm]);
    const sum=f=>num(turns.reduce((count,d)=>count+f(d),0));
    return [label,sum(d=>d.angle.n),sum(d=>d.certified1),sum(d=>d.beyond_one)];
  }));
  table("toy-table",["Input logits","Cast first","Center first","FP32"],['(0.03125, 0)','(16.03125, 16)'].map((z,i)=>
    [z,...[1,2,0].map(k=>fmt(records.toy.losses[k][i],6))]));
  table("proof-table",["Counterexample requested","Z3"],records.proof.queries.map(q=>[q.test,q.status.toUpperCase()]));
  table("exposure-table",["Step","New ties","Winner changed","Δ > .001","Δ > .01"],probes.map(p=>
    [num(p.step),num(p.ties),num(p.flips),num(p.gt001),num(p.gt01)]));
  const d=probes.at(-1);
  table("loss-table",["Storage path","Mean loss (nats)"],[['FP32','ref_ce'],['Raw BF16','raw_ce'],['Center first','center_ce'],['Mean first','mean_ce'],['Raw FP16','half_ce']].map(([label,k])=>[label,fmt(d[k].mean,5)]));
  table("intervention",["Fixed checkpoint","Original","Shifted"],[60000,143000].map(s=>{
    const d=at('offset',s);
    return [shortStep(s)+' ('+(d.offset>0?'+':'−')+'1,024)', angle(at('angles',s).summary.raw_ref.all.p50),angle(d.summary.full.p50)];
  }));
  table("angle-table",['Step','Cast first','Center first','Between paths'],steps.map(s=>{
    const summ=at('angles',s).summary;
    return [num(s),...['raw_ref','center_ref','shift'].map(k=>angle(summ[k].all.p50))];
  }));
}
function draw(){demo();exposure();rotation();budget();training();tim();}
function connect(){
  $("animate").textContent=local(timer?'Pause':'Play');
  $("animate").onclick=()=>play(!timer);
  $("reset").onclick=()=>{play(false);$("translation").value=6;demo()};
  $("translation").oninput=()=>{play(false);demo()};
  $("proof-case").onchange=witness;
  $("gradient").onchange=rotation;
  $("budget-view").onchange=budget;
  $("block-view").onchange=blocks;
  $("budget-quantity").onchange=budget;
  $("rollout").onchange=tim;
  $("checkpoint").oninput=exposure;
  $("quantity").onchange=exposure;
  if(korean()) for(const cell of document.querySelectorAll(".runs tbody td:first-child")){
    cell.textContent=cell.textContent.split(" · ").map(local).join(" · ");
  }
  staticTables(); certificateTables(); witness(); draw();
}
connect();
document.addEventListener("experiment-language",connect);
addEventListener("resize",draw);
if(!reduced.matches) play(true);
