// Both languages read the same observations. Static HTML holds the defaults.
const rsGet = css => document.querySelector('.exp-edition '+css);
const rsAll = css => Array.from(document.querySelectorAll('.exp-edition '+css));
const rsText = (en,ko) => document.querySelector('.exp-edition').lang==='ko' ? ko : en;
function updateAssignment() {
  const input=rsGet('#rs-max');
  const {counts,accepted}=experiment.records[0].hist[Number(input.value)];
  rsGet('#rs-read').textContent=input.value;
  rsGet('#rs-accept').textContent=rsText(accepted+' of 8 groups kept','8개 중 '+accepted+'개 채택');
  rsAll('#fig-1 .rs-bin').forEach((bin,k)=>{
    bin.firstElementChild.textContent=counts[k];
    bin.querySelector('i').style.height=(counts[k]*100/70)+'%';
    bin.setAttribute('aria-label',rsText(k+' long groups, '+counts[k]+' assignments','긴 그룹 '+k+'개, '+counts[k]+'가지'));
  });
}
function updateGate(){
  const r=experiment.records[1].rules.find(x=>x.id===rsGet('#rs-gate').value);
  rsAll('.rs-level:not(.rs-hd)').forEach((row,i)=>{
    row.lastElementChild.textContent=r.limits[i]==null?'∞':String(Number(r.limits[i].toFixed(2)));
    row.querySelectorAll('.rs-cell').forEach((cell,j)=>{
      const kept=Boolean(r.masks[i][j]);
      cell.classList.toggle('rs-yes',kept);
      cell.textContent=kept?'✓':'×';
      cell.setAttribute('aria-label',rsText('Lag '+j+(kept?', keep':', drop'),'시차 '+j+(kept?', 채택':', 제외')));
    });
  });
  rsGet('#rs-kept').textContent=r.reported.kept+'%';
  rsGet('#rs-score').textContent=r.reported.pass1.toFixed(1)+' ± '+r.reported.ci95.toFixed(1)+'%';
}
const rsSigned=v=>(v<0?'−':'+')+Math.abs(v).toFixed(2);
function updateMixture(){
  const slider=rsGet('#rs-share');
  const f=Number(slider.value)/100;
  rsGet('#rs-share-value').textContent=slider.value+'%';
  rsGet('#rs-probe').style.left=slider.value+'%';
  const [cap,random]=['cap','random'].map(k=>{
    const {fast,slow}=experiment.records[2].panels[0].arms['lag_'+k].summary;
    const acc=(1-f)*fast[0]+f*slow[0];
    rsGet('#rs-marker-'+k).style.top=(10*(93-acc))+'%';
    rsGet('#rs-'+k).textContent=acc.toFixed(2)+'%';
    return acc;
  });
  rsGet('#rs-diff').textContent=rsSigned(random-cap)+rsText(' pp','%p');
}
function updateService(){
  const mode=rsGet('#rs-when').value;
  const q=experiment.records[3];
  for(const name of ['fifo','long','short']){
    rsGet('#rs-w-'+name).textContent=q.arms[mode+'_'+name].summary.macro[0].toFixed(2)+'%';
  }
  const [v,a,b]=q.delta[mode+'_long'].macro.ci.map(rsSigned);
  rsGet('#rs-w-gap').textContent=v+' ['+a+', '+b+']'+rsText(' pp','%p');
}
function updateIndicator(){
  const metric=rsGet('#rs-indicator').value;
  const [max,digits,unit]=({err:[20,2,'%'],lag:[12,2,''],kl:[.012,5,''],clip:[.4,3,'%']})[metric];
  rsAll('.rs-rule').forEach(row=>{
    const data=experiment.records[3].arms['lag_'+row.dataset.rsRule].summary;
    row.querySelectorAll('.rs-metric').forEach((bar,k)=>{
      const n=data[(k===0?'short_':'long_')+metric][0];
      bar.querySelector('i').style.width=(n*100/max)+'%';
      bar.querySelector('b').textContent=n.toFixed(digits)+unit;
    });
  });
  rsAll('.rs-mticks span').forEach((s,k)=>s.textContent=(max*k/2).toString());
}
function updateReadout(){
  const path=rsGet('#rs-path').value;
  const record=experiment.records[5];
  rsAll('#fig-9 [data-rs-item]').forEach(row=>{
    const metrics=record.arms[path+'_'+row.dataset.rsItem];
    row.querySelectorAll('td').forEach((td,j)=>{
      const v=metrics[['short','long','macro'][j]][0];
      td.querySelector('span').textContent=v.toFixed(2);
      td.querySelector('i').style.width=v+'%';
    });
  });
  const v=record.delta[path+'_random-'+path+'_cap'].macro;
  const [a,b]=v.joint.map(rsSigned);
  rsGet('#rs-readout-gap').textContent=rsSigned(v.ci[0])+' ['+a+', '+b+']'+rsText(' pp','%p');
}
function updateRanges(){
  const menu=rsGet('#rs-draw');
  const bound=Number(menu.dataset.bound);
  const pos=x=>50+50*x/bound;
  rsAll('#fig-10 .rs-interval').forEach(row=>{
    const key=row.id.slice('rs-path-'.length);
    const points=experiment.records[5].delta[key].macro;
    const [a,b]=points[menu.value].slice(-2);
    row.querySelector('.rs-range').textContent='['+rsSigned(a)+', '+rsSigned(b)+']';
    const mark=row.querySelector('.rs-ci');
    mark.style.left=pos(a)+'%';
    mark.style.width=(pos(b)-pos(a))+'%';
  });
}
function updateSelection(){
  const n=Number(rsGet('#rs-pick').value);
  const record=experiment.records[6].first_seed[n-3];
  rsGet('#rs-pick-read').textContent=n;
  rsAll('.rs-ribbon i').forEach((mark,k)=>mark.classList.toggle('rs-now',k===n-1));
  rsAll('.rs-choice').forEach((row,i)=>{
    row.querySelectorAll('td').forEach((cell,k)=>{
      cell.textContent=record[['ucb','strength','score'][k]][i].toFixed(3);
    });
  });
  const type=i=>i===0?rsText('2 digits','두 자리'):rsText('8 digits','여덟 자리');
  const [a,b]=record.ucb;
  rsGet('#rs-high').textContent=a===b?rsText('Tie','동점'):type(+(b>a));
  rsGet('#rs-chosen').textContent=type(record.decision);
}
function updateScheduling(){ updateAssignment(); updateGate(); updateMixture(); updateService(); updateIndicator(); updateReadout(); updateRanges(); updateSelection(); }
for(const evt of ['input','change'])document.addEventListener(evt,e=>{
  if(e.target.id==='rs-max') updateAssignment();
  if(e.target.id==='rs-gate') updateGate();
  if(e.target.id==='rs-share') updateMixture();
  if(e.target.id==='rs-when') updateService();
  if(e.target.id==='rs-indicator') updateIndicator();
  if(e.target.id==='rs-path') updateReadout();
  if(e.target.id==='rs-draw') updateRanges();
  if(e.target.id==='rs-pick') updateSelection();
});
document.addEventListener('click',e=>{
  if(e.target.closest('[data-rs-seventh]')) { rsGet('#rs-pick').value=7; updateSelection(); }
  if(e.target.closest('[data-rs-centre]')) { rsGet('#rs-share').value=50; updateMixture(); }
  if(e.target.closest('[data-rs-reset]')) { rsGet('#rs-max').value=3; updateAssignment(); }
});
document.addEventListener('experiment-language',updateScheduling);
updateScheduling();
