// Both languages read the same observations. Static HTML holds the defaults.
const rsGet = css => document.querySelector('.exp-edition '+css);
const rsAll = css => Array.from(document.querySelectorAll('.exp-edition '+css));
const rsText = (en,ko) => document.querySelector('.exp-edition').lang==='ko' ? ko : en;
function updateAssignment() {
  const input=rsGet('#rs-max');
  const {counts,accepted}=experiment.records[0].hist[Number(input.value)];
  rsGet('#rs-read').textContent=input.value;
  rsGet('#rs-accept').textContent=rsText(accepted+' of 8 groups kept','8개 중 '+accepted+'개 채택');
  rsAll('.rs-bin').forEach((bin,k)=>{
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
function updateScheduling(){ updateAssignment(); updateGate(); updateMixture(); }
for(const evt of ['input','change'])document.addEventListener(evt,e=>{
  if(e.target.id==='rs-max') updateAssignment();
  if(e.target.id==='rs-gate') updateGate();
  if(e.target.id==='rs-share') updateMixture();
});
document.addEventListener('click',e=>{
  if(e.target.closest('[data-rs-centre]')) { rsGet('#rs-share').value=50; updateMixture(); }
  if(e.target.closest('[data-rs-reset]')) { rsGet('#rs-max').value=3; updateAssignment(); }
});
document.addEventListener('experiment-language',updateScheduling);
updateScheduling();
