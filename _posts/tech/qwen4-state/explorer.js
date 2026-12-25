// Both language editions share the selected observation.
const qsState={
 trace:{step:64},
 search:{grid:'main',sample:'discovery',metric:'score',i:51,floatIndex:6},
 classifier:{reader:'focal',task:'winners',size:'1'},
 witness:{layer:'0',bit:'4',period:'1'}
};
const qMounted=new WeakMap();
const qPeriods=[1,2,4,8,16,32,64,128,256], qBits=[2,3,4,5,6,8];
function qBuild(root){
 const get=s=>root.querySelector(s), el=k=>get('[data-q="'+k+'"]');
 const id=root.dataset.panel, state=qsState[id], ko=root.lang==='ko', t=(en,kr)=>ko?kr:en;
 const plot=get('[data-plot]'),answer=get('[data-answer]');
 const node=(tag,txt='',klass='')=>{const x=document.createElement(tag);x.textContent=txt;if(klass)x.className=klass;return x};
 const text=(txt,klass)=>node('span',txt,klass), bold=txt=>node('strong',txt);
 const title=(key,choices,change)=>{
   const input=el(key);
   const refresh=()=>{
     const list=typeof choices==='function'?choices():choices;
     if(!list.some(p=>String(p[0])===String(state[key])))state[key]=String(list[0][0]);
     input.replaceChildren(...list.map(([v,name])=>new Option(name,String(v))));
     input.value=String(state[key]);
   };
   input.addEventListener('change',()=>{state[key]=input.value;if(change)change();paint()});
   bind.push(refresh);
 };
 const bind=[];
 let render=()=>{};
 function paint(){for(const fn of bind)fn();render()}
 const signed=(v,n=2)=>(v>0?'+':'')+v.toFixed(n).replace('-','−');
 const pct=v=>(Math.abs(v)<0.01 && v!==0?v.toPrecision(3):Number(v.toFixed(4)).toString())+'%';
 const tint=(v,gray=false)=>'rgba('+(gray?'19,18,21':'41,84,155')+','+(.035+.29*Math.min(Math.max(v,0),1))+')';
 const every=v=>t('every '+v, v+'토큰마다');
 const matrix=(headers,rows,values,colors,diag=false)=>{
   const dense=headers.length>=8;
   const table=node('div','','qu-data'+(dense?' qu-dense':''));
   table.style.setProperty('--n',String(headers.length));
   table.append(text(diag?t('True ↓','실제 ↓'):'','qu-corner'),...headers.map(v=>text(v,'qu-rowname')));
   rows.forEach((label,i)=>{
     table.append(text(label,'qu-rowname'));
     values[i].forEach((v,j)=>{
       const cell=text(String(v),diag&&i===j?'qu-correct':'');
       if(colors)cell.style.background=colors(i,j);
       cell.title=label+' → '+headers[j]+'  '+v;
       table.append(cell);
     });
   });
   plot.replaceChildren(table);
 };
 if(id==='trace'){
   const input=get('[data-now]'),buttons=Array.from(root.querySelectorAll('[data-move]'));
   const data=measurements.trace;
   const peak=Math.max(...data.token[0],...data.token[1]);
   const tracks=[];
   function svgPart(tag,attr){
     const n=document.createElementNS('http://www.w3.org/2000/svg',tag);
     for(const [k,v] of Object.entries(attr))n.setAttribute(k,v);
     return n;
   }
   function at(v){state.step=Math.max(1,Math.min(512,Math.round(v)));paint()}
   data.token.forEach((values,i)=>{
     const row=node('div','','qu-trace-row'),caption=node('div'),label=node('small');
     const ink=['#29549b','#131215'][i];
     row.style.setProperty('--trace',ink);
     caption.append(node('b',i===0?'INT6 · 64':'INT8 · 4'),label);
     const svg=svgPart('svg',{viewBox:'0 0 512 68',preserveAspectRatio:'none',role:'img','aria-label':t('Local error over 512 reads','512개 출력의 시점별 오차')});
     let pts=values.map((v,j)=>(j+.5)+','+(65-61*v/peak).toFixed(2)).join(' ');
     svg.append(svgPart('polygon',{points:'0,65 '+pts+' 512,65',fill:ink,'fill-opacity':'.15'}));
     svg.append(svgPart('polyline',{fill:'none',stroke:ink,'stroke-width':'1.3','vector-effect':'non-scaling-stroke',points:pts}));
     const cursor=svgPart('line',{y1:0,y2:67,stroke:'#131215','stroke-width':'1.35','vector-effect':'non-scaling-stroke'});
     const dot=svgPart('circle',{r:3,fill:'#fff',stroke:ink,'stroke-width':'1.7','vector-effect':'non-scaling-stroke'});
     svg.append(cursor,dot);
     svg.addEventListener('click',e=>{const b=svg.getBoundingClientRect();at((e.clientX-b.left)*512/b.width+.5)});
     row.append(caption,svg);plot.append(row);tracks.push({cursor,dot,label});
   });
   buttons.forEach(btn=>btn.addEventListener('click',()=>at(Number(btn.dataset.move))));
   input.addEventListener('input',()=>at(Number(input.value)));
   render=()=>{
     const n=state.step;
     input.value=String(n);get('[data-time]').textContent=String(n);
     buttons.forEach(btn=>btn.setAttribute('aria-pressed',Number(btn.dataset.move)===n?'true':'false'));
     tracks.forEach(({cursor,dot,label},i)=>{
       const v=data.token[i][n-1];
       cursor.setAttribute('x1',n-.5);cursor.setAttribute('x2',n-.5);
       dot.setAttribute('cx',n-.5);dot.setAttribute('cy',65-61*v/peak);
       label.textContent=t('At this read ','이 시점 ')+pct(v);
     });
     const a=Math.floor((n-1)/64),b=Math.floor((n-1)/4);
     answer.replaceChildren(
       bold(t('Writes before read '+n+' · INT6 '+a+' / INT8 '+b,n+'번째 출력 직전까지 저장한 횟수 · INT6 '+a+'회 / INT8 '+b+'회')),
       text(t('Cumulative error through this read','여기까지 누적된 오차')+' · INT6 '+pct(data.cumulative[0][n-1])+' / INT8 '+pct(data.cumulative[1][n-1])),
       text(t('Rounding happens after the read. A write at token 64 can first change read 65.','출력을 읽고 나서 반올림한다. 64번째 토큰에서 저장한 값의 영향은 65번째 출력부터 나타난다.'))
     );
   };
 }
 if(id==='search'){
   const domain=measurements.scan;
   const grids={main:'INT · K64',k32:'INT · K32',k16:'INT · K16',v32:'INT · V32',v64:'INT · V64',float:'FP4 · E2M1'};
   const samples={discovery:t('Discovery · 15','탐색 · 15층'),transfer:t('Held out · 15','검증 · 15층'),all:t('Both probes · 30','전체 · 두 입력'),early_rows:t('Discovery · rows','탐색층 · 임베딩'),late_sphere:t('Held out · Gaussian','검증층 · 가우스'),sphere:t('Gaussian · 30','가우스 입력 · 30층'),rows:t('Embeddings · 30','임베딩 행 · 30층'),omit:t('Last head out · 30','마지막 K 헤드 제외'),permuted:t('Permuted · 30','무작위 순서 · 30층')};
   const metrics={score:t('Order score (%)','순서 점수 (%)'),native:t('Native error (%)','원래 오차 (%)'),boot:t('Reselected (%)','재선택 비율 (%)')};
   title('grid',Object.entries(grids).filter(([k])=>domain[k]));
   title('sample',Object.entries(samples));title('metric',Object.entries(metrics));
   const pos=()=>state.grid==='float'?'floatIndex':'i';
   const loc=()=>domain[state.grid][state.sample];
   function select(i,focus){
     state[pos()]=i;render();
     if(focus)plot.querySelector('button[aria-pressed=true]').focus({preventScroll:true});
   }
   get('[data-winner]').addEventListener('click',()=>select(loc().first,false));
   function compact(v){
     if(v===0)return '0';
     if(Math.abs(v)<.01)return v<0?'−<.01':'<.01';
     if(Math.abs(v)>=100)return String(Math.round(v));
     if(Math.abs(v)>=10)return v.toFixed(1);
     return v.toFixed(2).replace('-','−');
   }
   render=()=>{
     const {n,first,rows}=loc();
     const isFloat=state.grid==='float',i=state[pos()];
     const names=isFloat?['K16','K32','V16','V32']:qBits.map(v=>String(v));
     const cols=names.length;
     const label=k=>(isFloat?'FP4 · '+names[Math.floor(k/9)]:'INT'+names[Math.floor(k/9)])+' · '+every(qPeriods[k%9]);
     const perm=state.sample==='permuted';
     const variant=perm?t('permuted','무작위'):t('shifted','이동');
     const row=rows[i];
     const which={native:1,score:3,boot:6}[state.metric];
     get('[data-dimension]').textContent=t('Steps ↓ · '+(isFloat?'groups':'bits')+' →','주기 ↓ · '+(isFloat?'그룹':'비트')+' →');
     plot.style.setProperty('--n',cols);
     plot.replaceChildren(text(t('Steps','토큰')),...names.map(n=>text(n)));
     qPeriods.forEach((p,r)=>{
       plot.append(text(String(p)));
       names.forEach((name,c)=>{
         const idx=c*9+r;
         const v=rows[idx][which],btn=node('button',compact(v));
         btn.type='button';btn.dataset.best=String(first===idx);btn.dataset.cell=String(idx);
         btn.setAttribute('aria-pressed',String(i===idx));
         btn.tabIndex=i===idx?0:-1;
         btn.title=label(idx)+' · '+metrics[state.metric]+' '+Number(v.toPrecision(5));
         btn.setAttribute('aria-label',btn.title);
         const intensity=which===3?Math.abs(v)/3:which===1?(Math.log10(Math.max(.001,v))+3)/6:v/70;
         btn.style.setProperty('--tone',tint(intensity,which===3&&v<0));
         btn.addEventListener('click',()=>select(idx,true));
         btn.addEventListener('keydown',e=>{
           const shift={ArrowUp:-1,ArrowDown:1,ArrowLeft:-9,ArrowRight:9}[e.key];
           if(!shift)return;e.preventDefault();
           const j=idx+shift;
           if(j>=0&&j<rows.length&&(Math.abs(shift)===9||Math.floor(j/9)===c))select(j,true);
         });
         plot.append(btn);
       });
     });
     get('[data-key]').textContent=t('Dot = highest order score. Dark blue = selected. Arrow keys move the selection.','점은 순서 점수 1위, 진한 파란색은 선택한 칸이다. 방향키로 이동할 수 있다.');
     const change=signed(row[3])+'% ('+signed(row[4])+' ~ '+signed(row[5])+'%)';
     answer.replaceChildren(
       bold(label(i)+' · '+t('rank '+row[0]+' of '+rows.length,rows.length+'개 중 '+row[0]+'위')),
       text(t('Order score ','순서 점수 ')+change+' · '+t('positive in '+row[7]+'/'+n+' layers',n+'개 층 중 '+row[7]+'개에서 양수')),
       text(t('Mean error','평균 오차')+' · '+t('native ','원래 ')+pct(row[1])+' → '+variant+' '+pct(row[2])),
       text(t('Top score in '+row[6].toFixed(2)+'% of layer resamples. The range covers the middle 95% of scores.','층을 다시 뽑았을 때 1위인 비율 '+row[6].toFixed(2)+'%. 괄호는 점수의 가운데 95% 구간이다.'))
     );
   };
 }
 if(id==='classifier'){
   const source=measurements.classify;
   if(!Object.keys(source).length)return ()=>{};
   if(!source[state.reader])state.reader=Object.keys(source)[0];
   const opts={
     order:t('Order scores','순서 점수'),gradient:t('Gradients','기울기'),max:t('Highest score','최대 점수'),focal:t('6 or 8 bits','6·8비트 후보'),paired:t('With matched control','비교본 추가'),fit:t('Decay fit · 3, 4, 6','감쇠 조정 · 3, 4, 6'),fitpair:t('Decay fit · 6, 8','감쇠 조정 · 6, 8')
   };
   const options={
     integer:t('FP32 vs QAT','고정밀과 QAT'),bits:t('Bits','비트 수'),period:t('Period','주기'),recipe:t('Exact setting','비트와 주기'),
     winners:t('Two leaders','두 선두 후보'),versus_noise:t('Noise vs QAT','잡음과 QAT'),three_way:t('Three histories','세 학습 방식'),plus_high:t('All with FP32','정수 후보와 고정밀')
   };
   const arms=(focal=false)=>focal?['6/32','6/64','8/32','8/64']:['3/1','3/8','3/64','4/1','4/8','4/64','6/1','6/8','6/64'];
   const pair=x=>x.slice(1).replace('p','/');
   title('reader',Object.entries(opts).filter(([k])=>source[k]));
   title('size',()=>Object.keys(source[state.reader]).map(Number).map(v=>[v,t(v+' layer'+(v===1?'':'s'),v+'개 층')]));
   title('task',()=>{
     const obj=source[state.reader][state.size];
     return [...Object.entries(options).filter(([k])=>obj[k]),...Object.keys(obj).filter(k=>/^b[0-9]p/.test(k)).map(k=>[k,'FP32 / '+pair(k)])];
   });
   const tag=(title,value)=>{
     const a=node('div');a.append(text(title),node('strong',value));return a;
   };
   render=()=>{
     const k=state.task,focus=['focal','paired','fitpair'].includes(state.reader),n=state.size;
     const v=source[state.reader][n][k];
     const noise=t('Noise','잡음');
     const labels=({
       integer:['FP32','QAT'],bits:focus?['6','8']:['3','4','6'],period:focus?['32','64']:['1','8','64'],
       recipe:arms(focus),winners:['6/32','8/64'],versus_noise:[noise,'QAT'],three_way:['FP32',noise,'QAT'],
       plus_high:['FP32',...arms(focus)]
     })[k]||['FP32',pair(k)];
     const c=v.confusion;
     const counts=c.map(row=>row.reduce((a,b)=>a+b,0));
     get('[data-metrics]').replaceChildren(
       tag(t('Balanced accuracy','균형 정확도'),(100*v.bacc).toFixed(1)+'%'),
       tag(t('Equal guess','균등 추측'),(100*v.chance).toFixed(1)+'%'),
       tag(t('Correct / total','정답 / 전체'),v.correct+' / '+v.n));
     matrix(labels,labels,c,(i,j)=>tint(c[i][j]/counts[i],i!==j),true);
     get('[data-key]').textContent=t('Columns = predicted labels. A pair such as 6/32 means six bits every 32 tokens. Each row is shaded by its own total.','열이 예측값이다. 6/32는 6비트로 32토큰마다 저장한 경우다. 색의 농도는 각 행에서 차지하는 비율을 뜻한다.');
     const split=t(30/Number(n)+' folds, each holding out '+n+' layer'+(n==='1'?'':'s'),n+'개 층씩 분리한 '+30/Number(n)+'개 검증 묶음');
     const ds=[bold(split),text(t('Balanced accuracy gives each row the same weight. All histories from the held-out layers stay together.','각 행의 정답률을 같은 비중으로 평균한다. 분리한 층의 모든 학습본은 함께 평가한다.'))];
     if(state.reader==='paired'){
       const single=source.focal['1'][k];
       ds.push(bold(t('Synthetic runs only. Single-snapshot score on these cases','합성 대조군 전용. 같은 문제에서 최종본만 본 정답 수')+' · '+single.correct+' / '+single.n));
       ds.push(text(t('This method compares coefficients to a matching high-precision fit. The public release has no such control here.','모든 조건을 맞추고 상태만 고정밀로 학습한 비교본과 계수를 대조한다. 실제 공개본에는 이 비교본이 없다.')));
     }
     if(state.reader==='fit'||state.reader==='fitpair'){
       ds.push(text(t('This test uses decay and output projection summaries from the second fitting experiment.','두 번째 대조군에서 감쇠 계수와 출력 투영의 통계량으로 판별했다.')));
       if(k==='integer'||/^b[0-9]p/.test(k)){
         const tally=v.calls.slice(-2);
         ds.push(text(t('Rounded-training calls','양자화 학습으로 분류한 수')+' · '+t('untouched ','공개본 ')+tally[0][1]+'/'+30/Number(n)+' · '+t('high precision, output scaled by 0.75 ','고정밀 학습 뒤 출력 0.75배 ')+tally[1][1]+'/'+30/Number(n)));
       }
     }else if(k==='integer'&&!focus){
       const calls=v.calls;
       ds.push(text(t('QAT calls on added controls','추가 대조군을 QAT로 판별한 수')+' · '+t('noise ','잡음 ')+calls[1][1]+'/'+30/Number(n)+' · '+t('random layout ','무작위 순서 ')+calls[12][1]+'/'+30/Number(n)+' · '+t('sorted ','정렬 ')+calls[13][1]+'/'+30/Number(n)));
     }
     answer.replaceChildren(...ds);
   };
 }
 if(id==='witness'){
   const source=measurements.witness;
   title('layer',Object.keys(source).map(k=>[k,k]));
   title('bit',qBits.map(k=>[k,'INT'+k]));
   title('period',qPeriods.map(k=>[k,t(k+' tokens',k+'토큰')]));
   render=()=>{
     const i=1+qBits.indexOf(Number(state.bit))*9+qPeriods.indexOf(Number(state.period));
     const current=source[state.layer],fp=current.cases[0],q=current.cases[i];
     const label='INT'+state.bit+' / '+state.period;
     matrix(['1','2','3','4'],['FP32',label],[fp[0],q[0]].map(row=>row.map(z=>z.toFixed(4).replace('-','−'))),
       (r,c)=>tint(Math.min(1,Math.abs([fp,q][r][0][c])),r===0));
     answer.replaceChildren(
       bold(t('Layer '+state.layer+' · value head '+current.head,state.layer+'번 층 · V 헤드 '+current.head+'번')),
       text(t('Relative output error from the first rounded training pass','첫 번째 학습에서 반올림으로 생긴 상대 제곱오차')+' '+pct(q[1])+'.'),
       text(t('BF16 coefficients that differ from the release after four Adam steps','Adam 네 번 뒤 공개본과 달라진 BF16 계수')+' · '+t('shared ','공유 배율 ')+q[2]+'/256 · '+t('separate ', '개별 배율 ')+q[3]+'/256'),
       text(t('The table shows the signed-update path. Both rows used four positive steps.','표는 부호로 갱신한 경로의 기울기다. 두 행 모두 배율을 네 번 늘렸다.'))
     );
   };
 }
 return paint;
}
function qRefresh(){
 for(const root of document.querySelectorAll('.question-paper .qu[data-panel]')){
   if(!qMounted.has(root))qMounted.set(root,qBuild(root));
   qMounted.get(root)();
 }
}
qRefresh();
document.addEventListener('experiment-language',qRefresh);
