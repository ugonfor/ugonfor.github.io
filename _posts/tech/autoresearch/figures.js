// Refresh the visible edition after the template transfers control values.
const $ = selector => document.querySelector('.exp-edition '+selector);
const ko = () => document.querySelector('.exp-edition').lang==='ko';
const tr = (a,b) => ko()?b:a;
const sign = x => (Math.abs(x)<.00005?'0.0000':(x>0?'+':'−')+Math.abs(x).toFixed(4));
const num = n => n.toLocaleString('en-US');
const show = (sel,s) => { const el=$(sel); if(el && el.textContent!==s)el.textContent=s; };
function updateHorizon(){
  if(!$('#lab-h'))return;
  const rows=experiment.study1.horizons.filter(d=>d.control===$('#lab-direct').value).sort((a,b)=>b.extra-a.extra);
  const joint=$('#lab-band').value==='joint';
  const selected=Number($('#lab-h').value);
  const limits=r=>joint?[r.joint_lo,r.joint_hi]:[r.lo,r.hi];
  document.querySelectorAll('.exp-edition .lab-stem').forEach((el,i)=>{
    const row=rows[i], [lo,hi]=limits(row);
    el.style.top=(100*(.03-hi)/.06)+'%';
    el.style.height=(100*(hi-lo)/.06)+'%';
    el.querySelector('i').style.top=(100*(hi-row.estimate)/(hi-lo))+'%';
    el.classList.toggle('lab-now',i===selected);
  });
  const r=rows[selected], n=20+r.extra, [lo,hi]=limits(r);
  const label=r.extra?String(r.horizon):tr('∞ · zero upfront cost per problem','∞ · 문제당 초기 비용 0');
  $('#lab-h').setAttribute('aria-valuetext',label);
  show('[data-h-label]',label);
  show('[data-budget]',tr(n+' direct trials vs. 20 after selection','직접 '+n+'회 · 방법 선택 후 20회'));
  show('[data-trials]',r.extra?tr(num(n*r.horizon)+' total','총 '+num(n*r.horizon)+'회'):tr('Limit','극한'));
  show('[data-h-delta]',sign(r.estimate)+' bpc');
  show('[data-h-ci]','95% ['+sign(lo)+', '+sign(hi)+']');
  show('[data-h-wins]',tr('Selected rule · '+r.wins+(r.wins===1?' win, ':' wins, ')+r.ties+(r.ties===1?' tie, ':' ties, ')+r.losses+(r.losses===1?' loss':' losses'),
      '선택한 방법 기준 '+r.wins+'승 '+r.ties+'무 '+r.losses+'패'));
}
function updateEpisode(){
  if(!$('#lab-e'))return;
  const e=experiment.study3.episodes[Number($('#lab-e').value)];
  const masked=e.masked_proposals.split(' ');
  let count=0;
  for(const arm of ['visible','masked']){
    const row=$('[data-ep-row="'+arm+'"]');
    const codes=e[arm+'_proposals'].split(' ');
    codes.forEach((c,i)=>{
      const el=row.children[i+1];
      el.textContent=c;
      const changed=arm==='visible' && c!==masked[i];
      el.classList.toggle('lab-changed',changed);
      if(changed)count++;
    });
    row.children[5].textContent=e[arm];
    row.children[6].textContent=e[arm+'_fresh'].toFixed(4);
  }
  const same=e.visible===e.masked;
  show('[data-ep-count]',tr('Different rounds · '+count+'/4 · '+(same?'same winner':'different winners'),
      '제안 '+count+'개 다름 · 최종 선택 '+(same?'같음':'다름')));
  show('[data-ep-diff]',sign(e.masked_fresh-e.visible_fresh)+' bpc');
}
function trainingLength(){
  if(!$('#lab-length'))return;
  const length=$('#lab-length').value;
  document.querySelectorAll('.exp-edition [data-steps]').forEach(el=>{el.hidden=el.dataset.steps!==length;});
  show('[data-focus-score]',experiment.study4.panels[length].means.qwen_top.toFixed(4));
}
function refreshLab(){updateHorizon(); updateEpisode(); trainingLength();}
function updateFrom(el){
  if(el.matches('#lab-h,#lab-direct,#lab-band'))updateHorizon();
  if(el.matches('#lab-e'))updateEpisode();
  if(el.matches('#lab-length'))trainingLength();
}
document.addEventListener('input',event=>updateFrom(event.target));
document.addEventListener('change',event=>updateFrom(event.target));
document.addEventListener('click',event=>{
  if(!event.target.closest('[data-reset-h]'))return;
  $('#lab-h').value=$('#lab-h').defaultValue;
  $('#lab-direct').value='G';
  $('#lab-band').value='single';
  updateHorizon();
});
document.addEventListener('experiment-language',refreshLab);
refreshLab();
