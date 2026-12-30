const files=measurements.files;
const chosen=['p50','p48'];
let active=8;
function mask(file,d) {
  const a=atob(file.gray);
  let cells='';
  for(let i=0;i<144;i++) {
    const v=a.charCodeAt(144*d+i);
    if(v)cells+='<rect x="'+(i%12)+'" y="'+Math.floor(i/12)+'" width="1" height="1" fill-opacity="'+(v/255).toFixed(3)+'"/>';
  }
  return '<svg aria-hidden="true" viewBox="0 0 12 12" class="tb-mask">'+cells+'</svg>';
}
function stroke(f,d){
  if(!f.pts){
    const [h,w]=f.shape;
    return mask(f,d).replace('</svg>','<rect fill="none" stroke="currentColor" stroke-width=".16" x="'+Math.floor((12-w)/2)+'" y="'+Math.floor((12-h)/2)+'" width="'+w+'" height="'+h+'"/></svg>');
  }
  const raw=f.pts[d].map(v=>[(v%8)*6/7+3,Math.floor(v/8)*8/7+2]);
  return '<svg aria-hidden="true" viewBox="0 0 12 12"><polyline points="'+raw.map(p=>p.join(',')).join(' ')+'" fill="none" stroke="currentColor" stroke-width=".18"/>'+raw.map(([x,y])=>'<circle cx="'+x+'" cy="'+y+'" r=".29"/>').join('')+'</svg>';
}
function hits(f){return f.class_hits.reduce((a,b)=>a+b,0)}
function roundedRate(n){return (Math.round(Math.abs(n)/12)/100).toFixed(2)}
function display(){
 const root=document.querySelector('#tb-digits');if(!root)return;
 const ko=root.closest('[lang]').lang==='ko', tr=(en,kr)=>ko?kr:en;
 const unit=tr(' B','바이트');
 const names={path:tr('Strokes','획'),raster:tr('Edited','편집한 픽셀'),center:tr('Real','실제 표본')};
 root.querySelectorAll('.tb-row').forEach((row,index)=>{
  const selector=row.querySelector('select');
  selector.value=chosen[index];
  selector.onchange=()=>{chosen[index]=selector.value;display()};
  const k=chosen[index],f=files[k];
  row.querySelector('.tb-summary').textContent=roundedRate(hits(f))+'%';
  row.querySelector('.tb-good').textContent=tr('≥90% in '+f.good+'/12 runs','90% 이상 '+f.good+'/12회');
  const grid=row.querySelector('.tb-strip');
  grid.innerHTML=Array.from({length:10},(_,d)=>'<button type="button" data-d="'+d+'" aria-label="'+names[f.type]+' '+d+'" aria-pressed="'+(active===d)+'">'+mask(f,d)+'</button>').join('');
  grid.querySelectorAll('button').forEach(btn=>btn.onclick=()=>{
    active=+btn.dataset.d;display();
    row.querySelector('[data-d="'+active+'"]').focus({preventScroll:true});
  });
  for(const ext of ['bin','py']){
   const a=row.querySelector('.tb-'+ext);
   a.download=k+'.'+ext;a.href='data:application/octet-stream;base64,'+f[ext];
   a.textContent=(ext==='bin'?tr('Binary','이진 파일'):tr('Python','파이썬'))+' '+(ext==='bin'?f.bytes:f.source)+unit+' ↓';
  }
  const detail=root.querySelectorAll('.tb-detail')[index];
  detail.querySelector('.tb-views').innerHTML=stroke(f,active)+mask(f,active);
  const info=f.pts?tr(f.pts[active].length+' points','점 '+f.pts[active].length+'개'):f.shape.join(' × ')+tr(' pixels','픽셀');
  detail.querySelector('span').textContent=f.bytes+unit+' · '+info;
  detail.querySelector('small').textContent=tr('Recall for '+active+'  ',active+' 재현율  ')+(100*f.class_hits[active]/(12*measurements.counts[active])).toFixed(2)+'%';
 });
 const gap=hits(files[chosen[0]])-hits(files[chosen[1]]);
 root.querySelector('.tb-gap').textContent=(gap>0?'+':gap<0?'−':'')+roundedRate(gap)+tr(' pp','%p');
}
document.addEventListener('experiment-language',display);display();

let threshold=9000;
function showBudget(){
 const root=document.querySelector('#tb-budget');if(!root)return;
 const ko=root.closest('[lang]').lang==='ko', tr=(en,kr)=>ko?kr:en;
 const slider=root.querySelector('input');
 const value=threshold==='near'?measurements.full-1:threshold/100;
 const caption=value.toFixed(2)+'%';
 root.querySelector('output').textContent=caption;
 slider.value=Math.round(value*100);
 slider.setAttribute('aria-valuetext',caption);
 slider.oninput=()=>{threshold=Number(slider.value);showBudget()};
 root.querySelectorAll('button').forEach(button=>{
   const v=button.dataset.pct==='near'?'near':Number(button.dataset.pct);
   button.setAttribute('aria-pressed',v===threshold);
   button.onclick=()=>{threshold=v;showBudget()};
 });
 const labels={path:tr('strokes','획'),raster:tr('edited pixels','편집본'),center:tr('real sample','실제 표본')};
 const winners=[];
 const unit=tr(' B','바이트');
 root.querySelectorAll('td').forEach((cell,i)=>{
  const metric=i<2?'mean':'worst', field=i%2?'source':'bytes', ext=i%2?'py':'bin';
  const candidates=Object.keys(files).filter(k=>files[k][metric]+1e-10>=value);
  candidates.sort((a,b)=>files[a][field]-files[b][field]||files[b][metric]-files[a][metric]);
  const key=candidates[0];
  winners.push(key);
  cell.replaceChildren();
  if(key){
   const f=files[key];
   const a=document.createElement('a');
   a.href='data:application/octet-stream;base64,'+f[ext];a.download=key+'.'+ext;
   a.textContent=f[field]+unit;
   a.title=labels[f.type]+' · '+f[metric].toFixed(2)+'%';
   cell.append(a);
  }else cell.textContent='—';
 });
 const max=Math.max(...Object.values(files).map(f=>f.mean));
 const message=root.querySelector('.bt-status');
 if(!winners[0])message.textContent=tr('No tested set reached that mean. The highest was ','기준에 도달한 파일이 없다. 가장 높은 평균은 ')+max.toFixed(2)+tr('%.','%였다.');
 else {
  const a=files[winners[0]],b=files[winners[1]];
  message.textContent=tr('Mean at each minimum','최소 크기에서의 평균')+' · '+labels[a.type]+' '+roundedRate(hits(a))+'%'+(winners[0]===winners[1]?'':' / '+labels[b.type]+' '+roundedRate(hits(b))+'%');
  if(!winners[2])message.textContent+=tr(' · None passed all 12.',' · 12회 모두 통과한 파일은 없다.');
 }
}
document.addEventListener('experiment-language',showBudget);showBudget();
