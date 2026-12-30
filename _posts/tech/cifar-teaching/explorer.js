const ct=measurements;
const ctState={label:1,method:'d',seed:0,target:30,rule:'min',key:'d6x16'};
const ctP=x=>(Math.round(x*100+1e-6)/100).toFixed(2)+'%';
const ctURL=raw=>'data:application/octet-stream;base64,'+raw;
const ctModels=['avg','res','dense','mix'];
const ctKeys=Object.keys(ct.catalogue).filter(k=>k.startsWith('d')).sort((a,b)=>ct.catalogue[a].bytes-ct.catalogue[b].bytes || ct.catalogue[b].side-ct.catalogue[a].side);
function ctShow(){
 const root=document.querySelector('#ct-gallery'),budget=document.querySelector('#ct-budget');if(!root||!budget)return;
 const ko=root.closest('[lang]').lang==='ko',tr=(en,kr)=>ko?kr:en;
 const fmt=x=>x.toLocaleString('en-US'),count=n=>n+tr(' images','장'),bytes=n=>fmt(n)+tr(' B','바이트');
 for(const k of ['label','method','seed']){
  const pick=root.querySelector('.ct-'+k);pick.value=ctState[k];
  pick.onchange=()=>{ctState[k]=k==='method'?pick.value:Number(pick.value);ctShow()};
 }
 const cls=root.querySelector('.ct-label').selectedOptions[0].textContent;
 const {label,seed,method}=ctState, block=ct.seeds[seed];
 for(const el of root.querySelectorAll('.ct-card')){
  const n=Number(el.dataset.n),s=Number(el.dataset.s),k=method+s+'x'+n;
  const file=ct.files[block][k],rgb=atob(file.rgb);
  const tiles=el.querySelector('.ct-tiles');
  tiles.setAttribute('aria-label',tr(n+' examples of '+cls,cls+' 예시 '+n+'장'));
  tiles.replaceChildren();
  for(let i=0;i<n;i++){
   const cv=document.createElement('canvas');cv.width=cv.height=12;
   const ctx=cv.getContext('2d'),im=ctx.createImageData(12,12);
   for(let j=0;j<144;j++){
    const a=((10*i+label)*144+j)*3;
    im.data.set([rgb.charCodeAt(a),rgb.charCodeAt(a+1),rgb.charCodeAt(a+2),255],j*4);
   }
   ctx.putImageData(im,0,0);tiles.append(cv);
  }
  el.querySelector('.ct-stat span').textContent=cls+tr(' recall',' 재현율');
  const nums=el.querySelectorAll('.ct-stat b');
  nums[0].textContent=ctP(ct.scores.four[k].blocks[seed]);
  nums[1].textContent=ctP(ct.byClass[k][seed][label]);
  const link=el.querySelector('.ct-dl');link.download=block+'-'+k+'.bin';link.href=ctURL(file.bytes);
  link.setAttribute('aria-label',count(n)+' · '+tr('Download 660-byte file','660바이트 받기'));
 }
 root.querySelector('.ct-foot span').textContent=tr('File set ','묶음 ')+block+tr(' · luma grid shown above',' · 위의 크기는 밝기 격자');
 root.querySelector('.ct-reader').href=ctURL(ct.reader);
 const modelNames=ko?['평균 CNN','잔차 CNN','MLP','Mixer']:['Avg CNN','Res CNN','MLP','Mixer'];
 const slider=budget.querySelector('input'),rule=budget.querySelector('select'),rows=budget.querySelector('.ct-rows');
 const metric=k=>ctState.rule==='avg'?ct.scores.four[k].mean:Math.min(...ctModels.map(a=>ct.scores[a][k].mean));
 const describe=k=>bytes(ct.catalogue[k].bytes)+' · '+count(ct.catalogue[k].ipc*10)+' · '+ct.catalogue[k].side+' × '+ct.catalogue[k].side;
 slider.value=ctState.target;rule.value=ctState.rule;
 function draw(){
  budget.querySelector('output').textContent=ctState.target+'%';
  const valid=ctKeys.filter(k=>metric(k)+1e-9>=ctState.target);
  const best=valid.sort((a,b)=>ct.catalogue[a].bytes-ct.catalogue[b].bytes || metric(b)-metric(a))[0];
  const answer=budget.querySelector('.ct-winner');
  answer.textContent=best?describe(best):tr('No measured file meets the target','목표에 도달한 파일이 없다');
  const floor=ctState.rule==='min';
  budget.querySelector('.ct-summary').textContent=tr('Of 9 tested layouts, '+valid.length+' qualify. ','아홉 가지 배치 중 '+valid.length+'개가 목표를 충족했다. ')+tr('Dashed line at ','점선은 ')+ctState.target+'%'+tr(' on a 0–45% scale.',' 지점에 있다. 막대 범위는 0~45%다.');
  rows.replaceChildren();
  const header=document.createElement('div');
  for(const word of [tr('Bytes','바이트'),tr('Grid','격자'),tr('Count','장수'),'',floor?tr('Lowest','최저'):tr('Mean','평균')]){
    const span=document.createElement('span');span.textContent=word;header.append(span);
  }
  rows.append(header);
  for(const k of ctKeys){
   const f=ct.catalogue[k],v=metric(k),button=document.createElement('button');
   button.type='button';button.dataset.file=k;
   if(valid.includes(k))button.className='ct-pass';
   button.setAttribute('aria-pressed',String(ctState.key===k));
   button.setAttribute('aria-label',describe(k)+' · '+ctP(v)+(valid.includes(k)?tr(' · passes',' · 목표 충족'):''));
   button.innerHTML='<span>'+fmt(f.bytes)+'</span><span>'+f.side+'×'+f.side+'</span><span>'+(f.ipc*10)+'</span><span class="ct-track" style="--w:'+(100*v/45)+'%;--a:'+(100*ctState.target/45)+'%"></span><span>'+ctP(v)+'</span>';
   button.onclick=()=>{ctState.key=k;draw();rows.querySelector('[data-file="'+k+'"]').focus({preventScroll:true})};
   rows.append(button);
  }
  const k=ctState.key,first=ct.seeds[0];
  const detail=budget.querySelector('.ct-inspect');
  detail.innerHTML='<div class="ct-detail"><strong>'+describe(k)+'</strong><a download="'+first+'-'+k+'.bin" href="'+ctURL(ct.files[first][k].bytes)+'">'+tr('Get file','파일 받기')+'</a></div><div class="ct-models">'+ctModels.map((a,i)=>'<span>'+modelNames[i]+'<b>'+ctP(ct.scores[a][k].mean)+'</b></span>').join('')+'</div>';
 }
 function choose(){
  ctState.target=Number(slider.value);ctState.rule=rule.value;
  const byScore=ctKeys.slice().sort((a,b)=>ct.catalogue[a].bytes-ct.catalogue[b].bytes || metric(b)-metric(a));
  ctState.key=byScore.find(k=>metric(k)+1e-9>=ctState.target)||ctKeys.slice().sort((a,b)=>metric(b)-metric(a))[0];draw();
 }
 slider.oninput=choose;rule.onchange=choose;draw();
 for(const el of budget.querySelectorAll('[data-code]'))el.href=ctURL(ct.programs[el.dataset.code]);
}
document.addEventListener('experiment-language',ctShow);ctShow();
