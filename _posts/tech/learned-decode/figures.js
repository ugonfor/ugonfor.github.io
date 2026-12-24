// Build-time HTML and the reader use the same measured rows and functions.
const X=experiment, FX=X.frozen, LM=X.main;
const whole=n=>Number(n).toLocaleString('en-US');
const dec=(n,p=2)=>Number(n).toFixed(p);
const pct=n=>dec(n*100,1)+'%';
const html=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
const vis=s=>html(s.replaceAll(' ','·').replaceAll('\n','↵'));
const last=a=>a[a.length-1];
const shapes=s=>s[0]?s[0]+'×'+s[1]:'AR';
const state={training:LM.steps.length-1,aligned:FX.steps.length-1,
  case:0,target:'self',point:last(FX.steps),turn:2,clock:'frozen',
  runtime:'native',deploy:FX.steps.length-1,noise:'shared',served:X.stream?X.stream.cumulative.length-1:0,
  account:0,more:X.payback?X.payback.extra_per_model/X.payback.group:0};
function drawing(language){
  const ko=language==='ko';
  const t=(en,kor)=>ko?kor:en;
  const title=(text,aside='')=>'<div class="ld-title"><strong>'+text+'</strong><span>'+aside+'</span></div>';
  const note=s=>'<div class="ld-note">'+s+'</div>';
  const block=(id,contents,extra='')=>'<div class="ld '+extra+'" data-ld="'+id+'">'+contents+'</div>';
  const inner=(id,s)=>'<div data-ld-view="'+id+'">'+s+'</div>';
  const label=name=>({joint:t('Joint readout','함께 학습'),self:t('Greedy targets','모델 답'),text:t('Text targets','원문'),
      ar:t('One at a time','한 글자씩'),sample:t('Sampled targets','샘플링한 답'),
      selected:t('Selected','선택한 구조'),space:t('Spaces','공백'),carry:t('Carry','이전 예측')})[name];
  const runtime=b=>b==='native'?'C++ · Accelerate':'PyTorch · eager';
  const bar=(name,values,blue=false)=>'<div class="ld-bar'+(blue?' ld-blue':'')+'"><span>'+name+'</span><div class="ld-strip" aria-hidden="true">'+values.map(n=>'<i style="flex-grow:'+n+'"></i>').join('')+'</div><b>'+values.length+'</b></div>';
  const slider=(id,name,max,display,buttons=false)=>'<div class="ld-ctrl" data-ld-control hidden>'+
      '<label for="ld-'+id+'">'+name+'</label>'+
      (buttons?'<button type="button" data-ld-dir="-1" aria-label="'+t('Previous call','이전 호출')+'">←</button>':'')+
      '<input type="range" min="0" max="'+max+'" step="1" id="ld-'+id+'" data-ld-key="'+id+'" value="'+state[id]+'" aria-valuetext="'+display+'">'+
      (buttons?'<button type="button" data-ld-dir="1" aria-label="'+t('Next call','다음 호출')+'">→</button>':'')+
      '<output for="ld-'+id+'">'+display+'</output></div>';
  const selection=(id,name,choices)=>'<label for="ld-'+id+'">'+name+'<select id="ld-'+id+'" data-ld-key="'+id+'">'+choices.map(([value,caption])=>'<option value="'+value+'"'+(String(value)===String(state[id])?' selected':'')+'>'+caption+'</option>').join('')+'</select></label>';
  const settings=s=>'<div class="ld-settings" data-ld-control hidden>'+s+'</div>';
  const stepText=n=>ko?whole(n)+'스텝':'Step '+whole(n);

  function cover(){
    const example=X.examples[0],rows=example.traces;
    const end=rows[last(FX.steps)].self.len;
    return block('cover',title(t('One 64-character answer','똑같은 64글자'),t('Calls after prefill','첫 글자 이후 본체 호출 수'))+
      '<div class="ld-banner"><div class="ld-answer">'+html(example.answer).replaceAll('\n',' ↵ ')+'</div></div>'+
      bar('AR',Array(63).fill(1))+bar(stepText(0),rows[0].self.len)+bar(stepText(last(FX.steps)),end,true)+
      note(t('Each segment is one call. The first “t” came from prefill. Seed '+example.seed+', first test prompt.','한 칸이 한 번의 호출이다. 첫 글자 “t”는 프롬프트를 읽을 때 나왔다. 시드 '+example.seed+'의 첫 테스트 입력.')),'ld-cover');
  }
  function plot({steps,series,active,low,high,ticks,unit='',places=2,reference=null,stepLabel=stepText}){
    const x=i=>100*i/(steps.length-1), y=v=>100*(high-v)/(high-low);
    const f=v=>dec(v,places)+unit;
    const visible=series.map(([name,values,cls])=>'<span class="'+cls+'">'+name+' <b>'+f(values[active])+'</b></span>').join('');
    const alt=series.map(([name,values])=>name+' · '+values.map((v,i)=>stepLabel(steps[i])+' '+f(v)).join(', ')).join('. ');
    const grid=ticks.map(v=>'<i class="ld-grid'+(v===reference?' ld-ref':'')+'" style="top:'+y(v)+'%"><b>'+v+'</b></i>').join('');
    const dots=series.map(([,values,cls])=>values.map((v,i)=>'<i aria-hidden="true" class="ld-point '+cls+(active===i?' ld-on':'')+'" style="left:'+x(i)+'%;top:'+y(v)+'%"></i>').join('')).join('');
    const lines=series.map(([,values,cls])=>'<polyline class="'+cls+'" points="'+values.map((v,i)=>x(i)+','+y(v)).join(' ')+'"/>').join('');
    return '<div class="ld-key">'+visible+'</div><div class="ld-axis" role="img" aria-label="'+html(alt)+'">'+grid+
       '<i class="ld-guide" style="left:'+x(active)+'%"></i><svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none">'+lines+'</svg>'+dots+'</div>'+
       '<div class="ld-labels" aria-hidden="true">'+steps.map((s,i)=>'<span class="'+(active===i?'ld-on':'')+'" style="left:'+x(i)+'%">'+whole(s)+'</span>').join('')+'</div>';
  }
  function training(){
    const i=state.training,steps=LM.steps,p=LM.quality[steps[i]],list=steps.map(s=>LM.quality[s]);
    const by=m=>list.map(d=>d.methods[m].chars_per_call);
    const max=Math.max(3,Math.ceil(Math.max(...by('joint'),...by('carry'))*2)/2);
    return title(t('Next-character accuracy','다음 글자 정답률'),stepText(steps[i]))+
      plot({steps,series:[[t('Held-out text','테스트 원문'),list.map(d=>100*d.accuracy),'']],active:i,low:0,high:60,ticks:[0,20,40,60],unit:'%',places:1})+
      '<div class="ld-divider">'+title(t('Characters per call','호출당 확정 글자 수'),stepText(steps[i]))+'</div>'+
      plot({steps,series:[[label('space'),by('space'),''],[label('carry'),by('carry'),'ld-faint'],[label('joint'),by('joint'),'ld-blue']],active:i,low:1,high:max,ticks:max===3?[1,1.5,2,2.5,3]:[1,2,3,max],reference:1})+
      '<div class="ld-summary"><span>'+t('Loss','손실')+' <b>'+dec(p.bpc,3)+' bpc</b></span>'+
       '<span>'+t('First call','첫 호출')+' <b>'+dec(p.methods.joint.mean_first_commit)+t(' chars','자')+'</b></span>'+
       '<span>'+t('Distinct 4-grams','서로 다른 네 글자 묶음')+' <b>'+dec(p.distinct4,1)+' / 61</b></span></div>'+
       '<div class="ld-divider">'+note(t('First test prompt · seed 17 · '+p.example_unique4+' distinct 4-grams','첫 테스트 프롬프트 · 시드 17 · 서로 다른 네 글자 묶음 '+p.example_unique4+'개'))+
       '<div class="ld-answer">'+html(p.example).replaceAll('\n',' ↵ ')+'</div></div>';
  }
  function aligned(){
    const i=state.aligned,steps=FX.steps,p=FX.quality[steps[i]];
    const series=['text','self'].map(m=>[label(m),steps.map(s=>FX.quality[s].methods[m].chars_per_call),m==='self'?'ld-blue':'']);
    const [win,tie,loss]=p.fewer_equal_more;
    const first=[[[t('Targets','학습 대상')],['≥ 1'],['≥ 2'],['≥ 3'],['4']],
      ...['text','self'].map(m=>[[label(m)],...p.methods[m].first_prefix_counts.map(v=>[whole(v),m==='self'?'ld-strong':''])])];
    return title(t('Fixed LM · characters per call','본체 고정 · 호출당 확정 글자 수'),stepText(steps[i]))+
       plot({steps,series,active:i,low:1,high:4,ticks:[1,2,3,4]})+
       '<div class="ld-summary"><span>'+t('Greedy targets took fewer calls on','모델 답을 학습한 쪽의 호출이 줄어든 경우')+
       ' <b class="ld-blue">'+whole(win)+' / '+whole(p.n)+'</b></span>'+
       '<span>'+t('Same','동일')+' <b>'+tie+'</b></span><span>'+t('More','증가')+' <b>'+loss+'</b></span></div>'+
       '<div class="ld-divider">'+title(t('Consecutive matches on the first call','첫 호출에서 연속으로 맞힌 글자 수'),t('Out of '+whole(p.n)+' answers','전체 '+whole(p.n)+'건'))+'</div>'+
       table('7.5em repeat(4,minmax(0,1fr))',first)+
       note(t('A complete match contributes to all four columns.','4글자를 다 맞힌 답은 네 열에 모두 들어간다.'));
  }
  function line(key,cells,classes){
    return '<div class="ld-compare"><span>'+key+'</span>'+Array.from({length:5},(_,i)=>
     '<div class="ld-'+(classes[i]||'null')+'">'+(cells[i]?vis(cells[i]):'–')+'</div>').join('')+'</div>';
  }
  function trace(){
    const r=X.examples[state.case],ev=r.traces[state.point][state.target],ans=ev.actual||r.answer;
    const idx=Math.min(state.turn,ev.len.length-1);
    const left=1+ev.len.slice(0,idx).reduce((s,v)=>s+v,0),n=ev.len[idx],guess=ev.draft[idx];
    const accepted=n-1,match=ans.slice(left,left+n),bonus=accepted===guess.length;
    const oldClasses=Array.from(guess,(_,i)=>i<accepted?'good':'miss');
    const newClasses=Array.from(match,(_,i)=>i<accepted?'good':'add');
    const timeline=ev.len.map((v,i)=>'<i style="flex-grow:'+v+'" class="'+(i===idx?'ld-focus':i<idx?'ld-before':'ld-off')+'"></i>').join('');
    return title(t('Output of the frozen model','고정된 모델의 출력'),
          t('Call '+(idx+1)+' of '+ev.len.length,'본체 호출 '+(idx+1)+' / '+ev.len.length+'회'))+
      '<div class="ld-focus-line">'+html(ans.slice(0,left))+'<mark>'+html(match)+'</mark><span>'+html(ans.slice(left+n))+'</span></div>'+
      '<div class="ld-strip" aria-hidden="true">'+timeline+'</div>'+
      '<div class="ld-steps">'+line(t('Draft','제안'),guess,oldClasses)+line(t('Committed','확정'),match,newClasses)+'</div>'+
      '<div class="ld-report" aria-live="polite">'+
      t((guess.length?'Accepted '+accepted+' of '+guess.length+'. ':'One character remained. ')+
        'The verifier '+(bonus?'added':'corrected the next character to')+' <b>'+vis(match.slice(-1))+'</b>. This call wrote '+n+(n===1?' character.':' characters.'),
        (guess.length?'제안 '+guess.length+'개 중 '+accepted+'개를 채택했다. ':'한 글자만 남았다. ')+
        (bonus?'본체가 한 글자를 더 썼다':'본체가 틀린 글자를 고쳤다')+'(<b>'+vis(match.slice(-1))+'</b>). 이번 호출에서 '+n+'글자를 확정했다.')+'</div>'+
      note(t('· marks a space and ↵ a line break. Empty slots carry a dash.','· 은 공백, ↵ 는 줄바꿈이며 빈칸은 선으로 표시했다.'));
  }
  function record(){
    const choices=X.examples.map((s,i)=>[i,t('Seed ','시드 ')+s.seed+' · #'+(s.row+1)]);
    const e=X.examples[0].traces[state.point].self;
    return block('trace',settings(selection('case',t('Prompt','입력'),choices)+
        selection('target',t('Training','학습 대상'),['text','self'].map(v=>[v,label(v)]))+
        selection('point',t('Step','스텝'),FX.steps.map(v=>[v,whole(v)])))+
      inner('trace',trace())+slider('turn',t('Call','호출'),e.len.length-1,'3 / '+e.len.length,true));
  }

  function timingRow(label,value,end,blue=false){
    return '<div class="ld-timing-row'+(blue?' ld-blue':'')+'"><span>'+label+'</span><div aria-hidden="true" class="ld-track"><i style="width:'+(value/end*100)+'%"></i><em style="left:'+(100/end)+'%"></em></div><b>'+dec(value)+'×</b></div>';
  }
  const backends=['native','eager'];
  function timing(){
    const study=X[state.clock],step=study.steps[state.measure],isLM=state.clock==='main';
    if(!study.timings.native) return note(t('Timing in progress','소요 시간 측정 중'));
    const rows=backends.map(b=>study.timings[b][step].methods);
    const names=isLM?['ar','joint']:['ar','text','self'];
    const method=last(names);
    const max=Math.ceil(Math.max(1.6,...rows.flatMap(r=>names.map(m=>r[m].speed)))*4)/4;
    const path=backends.map((b,i)=>[i?'PyTorch':'C++',study.steps.map(v=>study.timings[b][v].methods[method].speed),i?'':'ld-blue']);
    const limit=Math.max(2,Math.ceil(Math.max(...path.flatMap(r=>r[1]))*2)/2);
    return title(t('Decode speed relative to AR','AR 대비 생성 속도'),stepText(step))+
      plot({steps:study.steps,series:path,active:state.measure,low:0,high:limit,ticks:[0,0.5,1,1.5,limit],unit:'×',reference:1})+
      note(t('Readout trained on ','학습 대상 · ')+label(method))+
      backends.map((b,i)=>{
        const r=rows[i],v=r[method];
        return '<div class="ld-runtime">'+title(runtime(b),'AR '+dec(r.ar.ms)+' ms')+
          names.map(m=>timingRow(label(m),r[m].speed,max,m===method)).join('')+
          '<div class="ld-summary"><span class="ld-blue">'+label(method)+' <b>'+dec(v.ms)+' ms</b></span><span>'+
          t('Including prefill','프롬프트 처리 포함')+' <b>'+dec(v.speed_total)+'×</b></span></div>'+
          note(t('One call costs '+dec(v.us_per_call/r.ar.us_per_call)+'× as much and writes '+dec(v.chars_per_call)+' characters on average.',
                 '호출 한 번에 쓰는 시간은 '+dec(v.us_per_call/r.ar.us_per_call)+'배, 확정한 글자는 평균 '+dec(v.chars_per_call)+'자다.'))+'</div>';
      }).join('');
  }
  const table=(cols,rows,extra='')=>'<div class="ld-board '+extra+'" style="grid-template-columns:'+cols+'" role="table">'+
      rows.map((r,j)=>'<div role="row" style="display:contents">'+r.map(([txt,cl=''],i)=>'<span role="'+(j===0?'columnheader':i?'cell':'rowheader')+'" class="'+(i===0?'ld-left ':'')+(j===0?'ld-col ':'')+cl+'">'+txt+'</span>').join('')+'</div>').join('')+'</div>';
  function chosen(){
    const b=state.runtime,steps=FX.steps,sel=steps[state.deploy],models=X.seeds;
    const values=[
      [[t('Step','스텝')],...models.map(m=>[t('Seed ','시드 ')+m.seed])],
      ...steps.map((s,i)=>[[whole(s),sel===s?'ld-strong':''],...models.map(m=>{
          let v=m.selection[b][i];return [shapes(v),sel===s?'ld-strong':v[0]===0?'ld-ar':''];
      })])];
    let view=title(t('Hidden units × draft length','은닉 유닛 수 × 제안 길이'),runtime(b))+
         table('4em repeat('+models.length+',minmax(0,1fr))',values,'ld-models')+
         note(t('AR bypasses the readout. Choices use development prompts only.','AR은 제안 모듈을 끈 경우다. 구조 선택에는 검증 문장만 썼다.'));
    if(!FX.timings[b]) return view;
    const m=FX.timings[b][sel].methods;
    const max=Math.ceil(Math.max(1.6,...backends.flatMap(k=>steps.map(s=>Math.max(FX.timings[k][s].methods.self.speed,FX.timings[k][s].methods.selected.speed))))*4)/4;
    return view+'<div class="ld-divider">'+title(t('Test speed relative to AR','테스트에서의 AR 대비 속도'),stepText(sel))+'</div>'+
      timingRow(t('Full 256×4','전체 256×4'),m.self.speed,max)+timingRow(label('selected'),m.selected.speed,max,true)+
      '<div class="ld-summary"><span>'+t('Full','전체')+' <b>'+dec(m.self.ms)+' ms</b></span><span class="ld-blue">'+
      label('selected')+' <b>'+dec(m.selected.ms)+' ms</b></span><span>AR <b>'+dec(m.ar.ms)+' ms</b></span></div>';
  }
  function sampling(){
    const temps=['0.0','0.5','1.0'],names=['text','self','sample'];
    const values=temps.map(u=>names.map(m=>X.sampling[u].methods[m+(state.noise==='shared'||u==='0.0'?'':'-det')].chars_per_call));
    const head=t('Characters per call','호출당 확정 글자 수');
    const grid=[[[t('Targets','학습 대상')],['T = 0'],['T = 0.5'],['T = 1']],
      ...names.map((m,i)=>[[label(m)],...values.map(v=>[dec(v[i],3),v[i]===Math.max(...v)?'ld-win':''])])];
    return title(head,t('Underlined values are highest in each column','열별 최댓값에 밑줄'))+
      table('minmax(8.4em,1.65fr) repeat(3,1fr)',grid)+
      note(t('The verifier always samples at the selected temperature. At T = 0, both rules are identical.',
             '본체에는 열에 표시한 온도를 적용했다. T = 0에서는 두 제안 방식이 같다.'));
  }
  function stream(){
    const s=X.stream,i=state.served,series=s.cumulative,current=series[i],steps=s.steps.slice(1);
    const stages=[[t('Already calibrated','보정한 환경'),series.map(r=>r.speed),'ld-blue'],
      [t('Calibration included','보정 시간 포함'),series.map(r=>r.charged),'']];
    const limit=Math.max(1.5,Math.ceil(Math.max(...series.map(r=>r.speed))*2)/2);
    const label=n=>ko?whole(n)+'개 요청':whole(n)+' requests';
    const rows=[
      [[t('After','처리량')],...X.seeds.map(m=>[t('Seed ','시드 ')+m.seed])],
      ...s.steps.map((n,j)=>[[whole(n),i+1===j?'ld-strong':''],...s.path.map(path=>[shapes(path[j]),i+1===j?'ld-strong':path[j][0]?'':'ld-ar'])])];
    return title(t('Cumulative speed relative to AR','AR 대비 누적 처리 속도'),label(current.end))+
      plot({steps,series:stages,active:i,low:0,high:limit,ticks:Array.from({length:limit*2+1},(_,i)=>i/2),unit:'×',reference:1,stepLabel:label})+
      note(t('Each point includes all requests so far. The gaps in request count vary.','각 점은 처음부터 해당 시점까지의 누적치다. 요청 수의 간격은 서로 다르다.'))+
      '<div class="ld-divider">'+title(t('Seconds per stream','모델당 누적 시간'),t('AR took ','AR ')+dec(current.ar,2)+' s')+'</div>'+
      '<div class="ld-summary">'+[[t('Generate','생성'),current.generate],[t('Update','갱신'),current.update],[t('Calibrate','보정'),current.calibration]].map(([k,v])=>'<span>'+k+' <b>'+dec(v,2)+' s</b></span>').join('')+'</div>'+
      '<div class="ld-divider">'+title(t('Shape for the next request','다음 요청에 쓸 구조'),t('Width × slots','너비 × 제안 길이'))+'</div>'+
      table('4em repeat('+X.seeds.length+',minmax(0,1fr))',rows,'ld-models')+
      note(t('Training stops after the last row. Each seed then keeps its selected shape for a separate test.','마지막 행에서 학습을 멈추고 시드별로 선택한 구조를 새 테스트에 그대로 썼다.'));
  }
  function payback(){
    const p=X.payback,paths=[p.average,...p.by_seed],q=paths[state.account],j=state.more;
    const net=v=>v.ar_seconds.map((n,i)=>n-v.learned_seconds[i]);
    const saved=net(q),all=paths.flatMap(net),count=saved.length-1;
    const min=5*Math.floor(Math.min(...all,0)/5),max=5*Math.ceil(Math.max(...all,1)/5);
    const Xcoord=i=>100*i/count,Y=v=>100*(max-v)/(max-min);
    const sec=v=>(v<0?'−':'')+dec(Math.abs(v))+' s';
    const values=Array.from({length:1+(max-min)/5},(_,i)=>min+5*i);
    const ticks=values.map(h=>'<i class="ld-grid'+(h===0?' ld-ref':'')+'" style="top:'+Y(h)+'%"><b>'+String(h).replace('-','−')+'</b></i>').join('');
    const curve=saved.map((v,i)=>dec(Xcoord(i),3)+','+dec(Y(v),3)).join(' ');
    const marker=q.sustained==null?'':'<i class="ld-point ld-cross" style="left:'+Xcoord(q.sustained/p.group)+'%;top:'+Y(0)+'%"></i>';
    const checkpoint=q.sustained==null?t('Still behind','미회수'):t('Ahead from '+whole(q.sustained)+' more requests','추가 '+whole(q.sustained)+'건부터 회수');
    const desc=t('Time saved relative to AR at start and end','시작과 끝의 AR 대비 절약 시간')+' '+sec(saved[0])+' → '+sec(last(saved))+'. '+checkpoint;
    const axis=Array.from({length:5},(_,i)=>'<span style="left:'+(25*i)+'%">'+whole(i*p.extra_per_model/4)+'</span>').join('');
    return title(t('Cumulative seconds saved','누적 절약 시간 · 초'),checkpoint)+
       '<div class="ld-axis ld-cost" role="img" aria-label="'+html(desc)+'">'+ticks+
       '<i class="ld-guide" style="left:'+Xcoord(j)+'%"></i><svg aria-hidden="true" viewBox="0 0 100 100" preserveAspectRatio="none"><polyline class="ld-blue" points="'+curve+'"/></svg>'+
       marker+'<i class="ld-point ld-blue ld-on" style="left:'+Xcoord(j)+'%;top:'+Y(saved[j])+'%"></i></div>'+
       '<div class="ld-labels" aria-hidden="true">'+axis+'</div>'+
       '<div class="ld-summary" aria-live="polite"><span>AR <b>'+sec(q.ar_seconds[j])+'</b></span><span>'+
         t('Learning + serving','학습·보정·생성')+' <b>'+sec(q.learned_seconds[j])+'</b></span>'+
         '<span class="ld-blue">'+t('Saved','절약')+' <b>'+sec(saved[j])+'</b></span></div>'+
       note(t('At 0 the first 4,096 requests and the calibration are already on the clock. The circle marks the last crossing.',
              '가로축 0에는 첫 4,096건과 보정 시간이 이미 반영돼 있다. 동그라미는 마지막으로 0을 넘어선 지점이다.'));
  }
  const charts={training,aligned,trace,timing,chosen,sampling,stream,payback};
  function parts(){
    return {cover:cover(),
      training:block('training',inner('training',training())+slider('training',t('Training step','학습 스텝'),LM.steps.length-1,whole(LM.steps[state.training]))+note(t('Checkpoints are equally spaced here. The gaps in training steps vary.','각 점은 체크포인트다. 학습 스텝의 간격은 서로 다르다.'))),
      aligned:block('aligned',inner('aligned',aligned())+slider('aligned',t('Readout step','모듈 학습 스텝'),FX.steps.length-1,whole(FX.steps[state.aligned]))),
      trace:record(),
      timing:block('timing',settings(selection('clock',t('Training','학습'),[['main',t('Trunk and readout','본체와 모듈')],['frozen',t('Readout only','모듈만 학습')]]))+
         inner('timing',timing())+slider('measure',t('Step','학습 스텝'),FX.steps.length-1,whole(FX.steps[state.measure]))),
      chosen:block('chosen',settings(selection('runtime',t('Implementation','실행 환경'),backends.map(b=>[b,runtime(b)])))+
          inner('chosen',chosen())+slider('deploy',t('Readout step','모듈 학습 스텝'),FX.steps.length-1,whole(FX.steps[state.deploy]))),
      sampling:block('sampling',settings(selection('noise',t('Draft rule','제안 방식'),[['shared',t('Same noise as verifier','본체와 같은 난수')],['det',t('Always greedy','항상 최빈 글자')]]))+
          inner('sampling',sampling())),
      ...(X.stream?{stream:block('stream',inner('stream',stream())+slider('served',t('Requests','요청 수'),X.stream.cumulative.length-1,whole(last(X.stream.steps))))}:{}),
      ...(X.payback?{payback:block('payback',settings(selection('account',t('Model','모델'),[[0,t('Average','평균')],...X.seeds.map((m,i)=>[i+1,t('Seed ','시드 ')+m.seed])]))+
         inner('payback',payback())+slider('more',t('Extra requests','추가 요청 수'),X.payback.extra_per_model/X.payback.group,whole(X.payback.extra_per_model)))}:{})};
  }
  return {charts,parts};
}
state.measure=FX.steps.length-1;
// A complete, measured view is available before JavaScript runs.
if(typeof document==='undefined'){
  for(const lang of ['en','ko']) exportParts(lang,drawing(lang).parts());
}else{
  const current=()=>document.querySelector('.experiment .exp-edition');
  function refresh(el){
    const id=el.dataset.ld,lang=current().lang;
    const view=el.querySelector('[data-ld-view]');
    if(!view) return;
    view.innerHTML=drawing(lang).charts[id]();
    el.querySelectorAll('[data-ld-control]').forEach(c=>{c.hidden=false;});
    el.querySelectorAll('[data-ld-key]').forEach(control=>{
      const name=control.dataset.ldKey;
      if(control.type==='range'){
        const isTurn=name==='turn';
        const length=isTurn?X.examples[state.case].traces[state.point][state.target].len.length:0;
        const steps=name==='more'?X.payback.average.ar_seconds.map((_,i)=>i*X.payback.group):name==='served'?X.stream.steps.slice(1):(name==='training'?LM:name==='measure'?X[state.clock]:FX).steps;
        control.max=(isTurn?length:steps.length)-1;
        state[name]=Math.min(+control.max,Math.max(0,state[name]));
        const shown=isTurn?(state.turn+1)+' / '+length:whole(steps[state[name]]);
        control.setAttribute('aria-valuetext',shown);
        control.closest('.ld-ctrl').querySelector('output').textContent=shown;
        for(const btn of el.querySelectorAll('[data-ld-dir]')) {
          btn.disabled=+btn.dataset.ldDir===-1?state.turn===0:state.turn===length-1;
        }
      }
      control.value=state[name];
    });
  }
  function updateAll(){current().querySelectorAll('[data-ld]').forEach(refresh);}
  function change(e){
    const c=e.target.closest('[data-ld-key]');
    if(!c) return;
    if(c.type==='range' && e.type!=='input') return;
    if(c.type!=='range' && e.type!=='change') return;
    const key=c.dataset.ldKey;
    state[key]=typeof state[key]==='number'?Number(c.value):c.value;
    if(key==='clock') state.measure=X[state.clock].steps.length-1;
    if(['point','target','case'].includes(key)) state.turn=0;
    refresh(c.closest('[data-ld]'));
  }
  document.addEventListener('input',change);
  document.addEventListener('change',change);
  document.addEventListener('click',e=>{
    const b=e.target.closest('[data-ld-dir]');
    if(!b || b.disabled)return;
    state.turn+=Number(b.dataset.ldDir);
    refresh(b.closest('[data-ld]'));
  });
  document.addEventListener('experiment-language',updateAll);
  updateAll();
}
