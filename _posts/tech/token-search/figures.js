// Only immutable, measured data from the downloadable results are read here.
(() => {
  const samples=experiment.examples;
  if (!samples?.length) return;
  const edition=()=>document.querySelector('.exp-edition');
  const select=(s)=>edition()?.querySelector(s);
  const text=(ko,en)=>edition().lang==='ko'?ko:en;
  const fmt=(n,d=1)=>n.toLocaleString('en-US',{minimumFractionDigits:d,maximumFractionDigits:d});
  const sgn=x=>(x<0?'−':x>0?'+':'')+Math.abs(x).toFixed(5);
  const names={
    U:['무작위','Uniform'],R:['고정 규칙','Fixed rule'],L1:['자세히 4개','Detailed, 4'],L2:['자세히 2+2','Detailed, 2+2'],
    L4:['자세히 1개씩','Detailed, singles'],H:['2개만 요청','Rule after 2'],G:['경신하면 재호출','On improvement'],
    S1:['짧게 4개','Short, 4'],S2:['짧게 2+2','Short, 2+2'],S4:['짧게 1개씩','Short, singles']
  };
  const name=k=>text(...names[k]);
  const elem=(tag,cls,value)=>{
    const n=document.createElement(tag);
    if(cls)n.className=cls;
    if(value!==undefined)n.textContent=value;
    return n;
  };
  function pair(parent,cls,a,b){
    const row=elem('div',cls);
    row.append(a,b);
    parent.append(row);
  }
  function drawRows(panel,items,winner) {
    const row=elem('div','ts-track');
    for (const [k,v] of items) {
      const slot=elem('div','ts-slot'+(k===winner?' ts-picked':''));
      slot.append(elem('b','',k),elem('span','ts-score',fmt(v,5)));
      row.append(slot);
    }
    panel.append(row);
  }
  function replay(step=0){
    const menu=select('#ts-episode'), shortList=select('#ts-changed').checked;
    const eligible=[];
    for(const option of menu.options) {
      const q=samples[Number(option.value)];
      option.disabled=shortList && q.L1.winner===q.S2.winner;
      option.hidden=option.disabled;
      if(!option.disabled)eligible.push(+option.value);
    }
    const here=eligible.indexOf(+menu.value);
    const index=eligible[(Math.max(0,here)+step+eligible.length)%eligible.length];
    menu.value=String(index);
    const q=samples[index];
    const panel=select('[data-ts-replay]');
    panel.replaceChildren();
    select('[data-ts-counter]').textContent=String(index+1).padStart(2,'0')+' / '+samples.length;
    const common=[...q.common].sort((a,b)=>a[1]-b[1] || a[0].localeCompare(b[0]))[0][0];
    pair(panel,'ts-spread ts-trace',elem('strong','',text('공통 후보','Common probes')),elem('span','ts-label',text('개발 점수 · bpc ↓','Development · bpc ↓')));
    drawRows(panel,q.common,common);
    for(const key of ['L1','S2']){
      const row=q[key], win=row.winner, cost=row.spend.reduce((a,b)=>a+b,0);
      const title=key==='L1'?text('한 번에 4개','All 4 at once'):text('2개씩 두 번','2, then 2');
      pair(panel,'ts-spread ts-trace',elem('strong','',title),elem('span','ts-label',cost+text(' 토큰',' tokens')));
      drawRows(panel,row.options,win);
      const time=elem('div','ts-track');
      row.spend.forEach((v,j)=>{
        const mark=elem('span','ts-portion',text('호출 ','Call ')+(j+1)+' · '+v);
        mark.style.setProperty('--n',4/row.spend.length);
        time.append(mark);
      });
      panel.append(time);
      const dev=Object.fromEntries(q.common.concat(row.options))[win];
      pair(panel,'ts-spread ts-sub',elem('span','ts-accent',text('최종 ','Selected ')+win),elem('span','',text('개발 ','Dev ')+fmt(dev,5)+text(' · 평가 ',' · Test ')+fmt(row.test,5)));
    }
  }
  function budget(){
    const b=select('#ts-budget').value;
    const pool=select('#ts-require').checked?'model':'all';
    const r=experiment.schedule_test.results[b][pool];
    const preset=experiment.calibration.schedule[b][pool];
    const panel=select('[data-ts-rule]');
    panel.replaceChildren();
    select('[data-ts-cap]').textContent=fmt(+b,0)+text(' 토큰',' tokens');
    if(!r) {
      panel.append(elem('div','ts-foot',text('이 예산에서 모델을 부르는 방식은 없다.','No model calls fit this cap.')));
      return;
    }
    panel.append(elem('div','ts-sub',text('비교 대상 ','Eligible policies · ')+preset.candidates.length+text('개','')));
    for (const which of ['lowest','frugal']){
      const v=r[which], title=which==='lowest'?text('개발 평균 최소','Lowest on development'):text('표준오차 1개 이내 최저 비용','Cheapest within 1 standard error');
      const section=elem('div','ts-route');
      pair(section,'ts-spread',elem('strong','',title),elem('span','ts-label',fmt(v.tokens)+text(' 토큰',' tokens')));
      const score=elem('span');
      score.append(elem('b','',fmt(v.bpc,5)),' bpc');
      pair(section,'ts-spread',elem('span','ts-accent',name(v.policy)),score);
      const delta=sgn(v.difference)+' · 95% ['+sgn(v.ci[0])+', '+sgn(v.ci[1])+']';
      section.append(elem('div','ts-sub',text('규칙 대비 ','Against rule ')+delta));
      panel.append(section);
    }
    const candidates=elem('details','ts-foot');
    candidates.append(elem('summary','',text('선택지와 개발 점수 보기','Available policies and development scores')));
    const heading=elem('div','ts-brow ts-cols');
    heading.append(elem('span','',text('전략','Policy')),elem('span','',text('평균 토큰','Mean tokens')),elem('span','','bpc ↓'));
    candidates.append(heading);
    for(const k of [...preset.candidates].sort((a,b)=>experiment.calibration.cross_group_bpc[a]-experiment.calibration.cross_group_bpc[b])){
      const line=elem('div','ts-brow'+(k===preset.lowest?' ts-focus':''));
      line.append(elem('span','',name(k)),elem('span','',fmt(experiment.calibration.tokens[k])),elem('span','',fmt(experiment.calibration.cross_group_bpc[k],5)));
      candidates.append(line);
    }
    candidates.addEventListener('toggle',()=>{if(candidates.isConnected) tableOpen=candidates.open});
    candidates.open=tableOpen;
    panel.append(candidates);
  }
  function recover(jump=false){
    const info=experiment.amortization;
    const key=select('#ts-reference').value;
    const baseline=info.policies[key], n=select('#ts-uses');
    const point=baseline.break_even;
    select('[data-ts-cross]').disabled=point===null;
    if(jump&&point!==null)n.value=String(point);
    if(!n.value||!n.validity.valid){
      select('[data-ts-note]').textContent=text('1부터 1,000,000 사이의 정수를 입력한다.','Enter a whole number from 1 to 1,000,000.');
      for(const key of ['avg','sum','n'])select('[data-ts-'+key+']').textContent='—';
      return;
    }
    const uses=Number(n.value);
    select('[data-ts-n]').textContent=fmt(uses,0);
    select('[data-ts-basename]').textContent=name(key);
    select('[data-ts-base]').textContent=fmt(baseline.mean);
    select('[data-ts-avg]').textContent=fmt(info.mean+info.investment/uses);
    select('[data-ts-sum]').textContent=fmt(info.mean)+' + '+fmt(info.investment,0)+' / '+fmt(uses,0);
    select('[data-ts-note]').textContent=point===null?
      text('이 방식보다 사용당 비용이 높아서 초기 토큰을 회수할 수 없다.','No break-even. The baseline costs less per use.'):
      text('초기 비용을 회수하는 사용 횟수 · ','First use with no token deficit · ')+fmt(point,0);
  }
  let tableOpen=false;
  function init(){
    edition().querySelectorAll('[data-ts-js]').forEach(el=>el.hidden=false);
    if(select('#ts-episode'))replay();
    if(select('#ts-budget'))budget();
    if(select('#ts-uses'))recover();
  }
  document.addEventListener('experiment-language',init);
  document.addEventListener('input',e=>{if(e.target.matches('#ts-uses'))recover()});
  document.addEventListener('change',e=>{
    if(e.target.matches('#ts-reference,#ts-uses'))recover();
    if (e.target.matches('#ts-changed,#ts-episode'))replay();
    if (e.target.matches('#ts-budget,#ts-require'))budget();
  });
  document.addEventListener('click',e=>{
    if(e.target.closest('[data-ts-cross]'))recover(true);
    const btn=e.target.closest('[data-ts-next]');
    if(btn)replay(+btn.dataset.tsNext);
  });
  init();
})();
