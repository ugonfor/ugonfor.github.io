const cs=measurements;
const csState={cap:'3',row:6,cls:1,tiny:0};
const csCandidate=['d6x4','d12x1','d3x16'];
const csCount=k=>({d6x4:40,d12x1:10,d3x16:160})[k];
const csDec=x=>(Math.round(Math.abs(x)*100+1e-7)/100).toFixed(2);
const csPct=x=>csDec(x)+'%';
const csUrl=buf=>'data:application/octet-stream;base64,'+buf;
function csView(){
 const map=document.querySelector('#cs-map'),tiny=document.querySelector('#cs-tiny');if(!map||!tiny)return;
 const ko=map.closest('[lang]').lang==='ko',tr=(en,kr)=>ko?kr:en;
 const nBytes=n=>n.toLocaleString('en-US')+tr(' B','바이트');
 const pp=x=>(x<-.000001?'−':x>.000001?'+':'')+csDec(x)+tr(' pp','%p');
 const cells=arr=>arr.map(v=>'<span>'+v+'</span>').join('');
 const cap=map.querySelector('select'),list=map.querySelector('.cs-list');
 cap.value=csState.cap;
 const arch=ko?['평균 CNN','잔차 CNN','MLP','Mixer']:['Avg CNN','Res CNN','MLP','Mixer'];
 function paint(){
  const lim=csState.cap,summary=map.querySelectorAll('.cs-metrics b');
  const score=cs.scores.four[lim].mean,own=cs.scores.four['1'].mean;
  summary[0].textContent=nBytes(cs.costs[lim].mean);summary[1].textContent=csPct(score);summary[2].textContent=pp(score-own);
  const header=ko?['교사','평균 풀링','잔차','MLP','Mixer','바이트','정확도']:['ID','Avg','Res','MLP','Mixer','Bytes','Test'];
  list.innerHTML='<div>'+cells(header)+'</div>';
  for(const [i,b]of cs.blocks.entries()){
   const current=cs.choices[b][lim],original=cs.choices[b]['1'];
   const line=document.createElement('button');line.type='button';line.dataset.row=i;
   line.setAttribute('aria-pressed',String(i===csState.row));
   const nums=[String(i+1),...current.map(k=>String(csCount(k))),cs.costs[lim].blocks[i].toLocaleString('en-US'),csPct(cs.scores.four[lim].blocks[i])];
   line.innerHTML=cells(nums);line.setAttribute('aria-label',nums.map((v,j)=>header[j]+' '+v).join(', '));
   current.forEach((k,j)=>{if(k!==original[j])line.children[j+1].className='cs-changed'});
   line.onclick=()=>{csState.row=i;paint();list.querySelector('[data-row="'+i+'"]').focus({preventScroll:true})};
   list.append(line);
  }
  const id=csState.row,b=cs.blocks[id],selected=cs.choices[b][lim],base=cs.choices[b]['1'];
  const zoom=map.querySelector('.cs-zoom');
  const links=[...new Set(selected)].map(k=>'<a download="'+b+'-'+k+'.bin" href="'+csUrl(cs.files[b][k].raw)+'">'+csCount(k)+tr(' images','장')+' ↓</a>').join('');
  let html='<div class="cs-line"><strong>'+tr('Teacher ','교사 ')+(id+1)+' · '+nBytes(cs.costs[lim].blocks[id])+'</strong><span>'+links+'</span></div>';
  html+='<div class="cs-detail"><div>'+cells(ko?['모델','장수','검증 차이','시험 차이']:['Network','Count','Δ Valid.','Δ Test'])+'</div>';
  cs.models.forEach((a,j)=>{
    const k=selected[j],ref=base[j],v=cs.votes[id][j+1];
    const delta=(v[csCandidate.indexOf(k)]-v[csCandidate.indexOf(ref)])/100;
    const change=cs.scores[a][k].blocks[id]-cs.scores[a][ref].blocks[id];
    html+='<div>'+cells([arch[j],csCount(ref)+' → '+csCount(k),pp(delta),pp(change)])+'</div>';
  });
  zoom.innerHTML=html+'</div>';
 }
 cap.onchange=()=>{csState.cap=cap.value;paint()};paint();
 const names=ko?['비행기','승용차','새','고양이','사슴','개','개구리','말','배','트럭']:['Airplane','Automobile','Bird','Cat','Deer','Dog','Frog','Horse','Ship','Truck'];
 const method=ko?['무작위','평균 근처','클래스 평균','최적화 전','합성']:['Random','Near mean','Mean','Initial','Distilled'];
 const labels=tiny.querySelector('.cs-category'),sets=tiny.querySelector('.cs-block');
 labels.replaceChildren(...names.map((v,i)=>new Option(v,i)));
 sets.replaceChildren(...cs.blocks.map((b,i)=>new Option((i+1)+' / 10',i)));
 labels.value=csState.cls;sets.value=csState.tiny;
 const films=tiny.querySelector('.cs-films');
 function show(){
   csState.cls=Number(labels.value);csState.tiny=Number(sets.value);
   const b=cs.blocks[csState.tiny],cat=csState.cls;
   films.replaceChildren();
   ['r3x1','n3x1','p3x1','i3x1','d3x1'].forEach((k,i)=>{
    const f=cs.files[b][k],rgb=atob(f.rgb),row=document.createElement('div');
    row.innerHTML='<div class="cs-img"><canvas width="12" height="12"></canvas><span>'+method[i]+'</span></div><span>'+csPct(cs.scores.four[k].blocks[csState.tiny])+'</span><b>'+csPct(cs.scores.four[k].mean)+'</b><a download="'+b+'-'+k+'.bin" href="'+csUrl(f.raw)+'">'+nBytes(42)+' ↓</a>';
    const canvas=row.querySelector('canvas');canvas.setAttribute('aria-label',names[cat]+' · '+method[i]);
    row.querySelector('a').setAttribute('aria-label',method[i]+' · '+nBytes(42));
    const ctx=canvas.getContext('2d'),data=ctx.createImageData(12,12);
    for(let j=0;j<144;j++){const a=(144*cat+j)*3;data.data.set([rgb.charCodeAt(a),rgb.charCodeAt(a+1),rgb.charCodeAt(a+2),255],j*4)}
    ctx.putImageData(data,0,0);films.append(row);
   });
 }
 labels.onchange=sets.onchange=show;show();
}
document.addEventListener('experiment-language',csView);csView();

// Keep validation choices fixed. A subset changes the test average and the distinct payloads it needs.
let learnerMask=15;
function compareLearners(){
  const root=document.getElementById('compare');
  if(!root)return;
  const ko=root.closest('[lang]').lang==='ko', tr=(en,kr)=>ko?kr:en;
  const pick=name=>root.querySelector('.cc-'+name);
  const controls=[...root.querySelectorAll('button[data-model]')];
  const bytes=x=>x.toLocaleString('en-US')+tr(' B','바이트');
  const diff=x=>(x<-.000001?'−':x>.000001?'+':'')+csDec(x)+tr(' pp','%p');
  const avg=values=>values.reduce((a,b)=>a+b,0)/values.length;
  const labels=ko?['42 B · 10장','660 B · 40장*','660 B · 40장','2,640 B · 160장','10,560 B · 160장','전체 5만 장']:
                  ['42 B · 10','660 B · 40*','660 B · 40','2,640 B · 160','10,560 B · 160','All 50,000'];
  function draw(){
    const ids=cs.models.map((_,i)=>i).filter(i=>learnerMask&(1<<i));
    controls.forEach((button,i)=>{
      const selected=ids.includes(i);
      button.setAttribute('aria-pressed',String(selected));
      button.disabled=selected&&ids.length===1;
    });
    // Each teacher contributes one paired score, averaged over two restarts per network.
    const scores=rule=>cs.blocks.map((b,j)=>avg(ids.map(i=>cs.scores[cs.models[i]][rule].blocks[j])));
    const shared=scores('1'),individual=scores('3');
    const delta=shared.map((x,i)=>x-individual[i]),mean=avg(delta),n=delta.length;
    // Two-sided 95% t interval for ten independent teachers, df=9.
    const margin=2.2621571628540993*Math.sqrt(delta.reduce((s,x)=>s+(x-mean)**2,0)/(n*(n-1)));
    const counts=cs.blocks.map(b=>new Set(ids.map(i=>cs.files[b][cs.choices[b]['3'][i]].raw)).size);
    const changed=cs.blocks.filter(b=>ids.some(i=>cs.choices[b]['1'][i]!==cs.choices[b]['3'][i])).length;
    const single=counts.filter(v=>v===1).length;
    pick('share').textContent=bytes(660);
    pick('own').textContent=bytes(660*avg(counts));
    pick('one').textContent=tr('Test ','시험 ')+csPct(avg(shared));
    pick('many').textContent=tr('Test ','시험 ')+csPct(avg(individual));
    pick('saving').textContent=(100*(1-1/avg(counts))).toFixed(1)+'%';
    pick('loss').textContent=tr('Accuracy ','정확도 ')+diff(mean);
    const records=pick('records');
    records.innerHTML=counts.map((v,i)=>'<div><b>'+(i+1)+'</b>'+[3,2,1].map(k=>'<i class="'+(v>=k?'present':'')+'"></i>').join('')+'<i class="shared"></i></div>').join('');
    records.setAttribute('aria-label',tr('One shared file per teacher. File counts for separate selection by teacher ','공유 시 교사마다 파일 한 개. 개별 선택 시 교사별 파일 수 ')+counts.join(', '));
    let message=tr('Both rules chose the same file for all ten teachers.','교사 10개 모두 두 방식에서 같은 파일을 골랐다.');
    if(changed){
      message=ids.length===1?
        tr('The selected network chose a different file for '+changed+' of 10 teachers. Both rules used 660 bytes.',
           '선택한 모델은 교사 10개 중 '+changed+'개에서 공유 파일과 다른 파일을 골랐다. 두 방식 모두 660바이트를 썼다.'):
        tr('Separate selection needed just one file for '+single+' of 10 teachers.',
           '교사 10개 중 '+single+'개는 각자 골라도 파일 하나면 충분했다.');
      message+=tr(' The 95% interval for shared minus separate accuracy was '+diff(mean-margin)+' to '+diff(mean+margin)+'.',
                  ' 공유에서 개별 선택을 뺀 정확도 차이의 95% 구간은 '+diff(mean-margin)+'~'+diff(mean+margin)+'였다.');
    }
    pick('readout').textContent=message;
    const rows=['d3x1','r6x4','d6x4','d6x16','d12x16','full'];
    root.querySelector('tbody').innerHTML=rows.map((key,i)=>{
      const row=cs.earlier.main[key],score=avg(ids.map(j=>row[j]));
      const values=row.slice(0,4).map((v,j)=>'<td class="'+(ids.includes(j)?'':'off')+'">'+csPct(v)+'</td>').join('');
      return '<tr class="'+(key==='d6x4'?'active':'')+'"><th scope="row">'+labels[i].replace(' · ','<span> · </span>')+'</th>'+values+'<td>'+csPct(score)+'</td></tr>';
    }).join('');
  }
  controls.forEach((button,i)=>button.onclick=()=>{
    if(learnerMask!==(1<<i)){learnerMask^=1<<i;draw()}
  });
  pick('all').onclick=()=>{learnerMask=15;draw()};
  for(const a of root.querySelectorAll('a[download]'))a.href=csUrl(cs.earlier.downloads[a.download]);
  draw();
}
document.addEventListener('experiment-language',compareLearners);
compareLearners();
