let mtFile='p54', mtDigit=-1;
const mtFiles={
 p54:['42 B · Shared','42바이트 · 공동 선택'], p50:['39 B · Strokes','39바이트 · 획'],p48:['38 B · Strokes','38바이트 · 획'],p51:['40 B · Strokes','40바이트 · 획'],
 conv42:['42 B · CNN choice','42바이트 · CNN 선택'],mlp42:['42 B · MLP choice','42바이트 · MLP 선택'],
 r75:['75 B · Edited pixels','75바이트 · 편집한 픽셀'],c75:['75 B · Real digits','75바이트 · 실제 손글씨'],bare:['42 B · No augmentation','42바이트 · 변형 생략']
};
function mtShow(){
 const root=document.querySelector('#mt-view'); if(!root)return;
 const ko=root.closest('[lang]').lang==='ko', tr=(en,kr)=>ko?kr:en;
 const meta=measurements.files[mtFile];
 const names=ko?['최대 CNN','평균 CNN','잔차 CNN','MLP','Mixer']:['Max CNN','Avg CNN','Res CNN','MLP','Mixer'];
 const pick=root.querySelector('select'), grid=root.querySelector('.mt-digits');
 pick.replaceChildren(...Object.entries(mtFiles).map(([k,v])=>new Option(v[+ko],k)));
 pick.value=mtFile;pick.onchange=()=>{mtFile=pick.value;mtShow()};
 const dl=root.querySelector('a');dl.href='data:application/octet-stream;base64,'+meta.data;dl.download=meta.name;
 const pixels=atob(meta.pixels);
 grid.replaceChildren();
 for(let d=0;d<10;d++){
  const button=document.createElement('button'),can=document.createElement('canvas');
  button.type='button';button.setAttribute('aria-pressed',String(mtDigit===d));button.setAttribute('aria-label',tr('Digit ','숫자 ')+d);
  can.width=can.height=12;
  const ctx=can.getContext('2d'), image=ctx.createImageData(12,12);
  for(let i=0;i<144;i++){
   const v=pixels.charCodeAt(144*d+i);
   image.data.set([v,v,v,255],4*i);
  }
  ctx.putImageData(image,0,0);
  button.append(can,String(d));grid.append(button);
  button.onclick=()=>{mtDigit=mtDigit===d?-1:d;mtShow();grid.children[d].focus({preventScroll:true})};
 }
 const all=root.querySelector('.mt-all');all.setAttribute('aria-pressed',String(mtDigit===-1));all.onclick=()=>{mtDigit=-1;mtShow()};
 root.querySelector('.mt-filter strong').textContent=mtDigit<0?tr('Accuracy · 10,000 images','정확도 · 10,000장'):tr('Recall for '+mtDigit+' · '+measurements.counts[mtDigit]+' images',mtDigit+' 재현율 · '+measurements.counts[mtDigit]+'장');
 const pct=x=>(Math.round(x*100+1e-7)/100).toFixed(2);
 root.querySelector('tbody').innerHTML=measurements.models.map((a,i)=>{
  function rate(k){const hits=measurements.hits[a][k];return mtDigit<0?hits.reduce((a,b)=>a+b,0)/1200:100*hits[mtDigit]/(12*measurements.counts[mtDigit])}
  const full=rate('full'),file=rate(mtFile),gap=full-file;
  return '<tr><th scope="row">'+names[i]+'</th><td>'+pct(full)+'%</td><td>'+pct(file)+'%</td><td>'+(gap<0?'−':'')+pct(Math.abs(gap))+tr(' pp','%p')+'</td><td>'+measurements.passing[a][mtFile]+'/12</td></tr>';
 }).join('');
}
document.addEventListener('experiment-language',mtShow);mtShow();
