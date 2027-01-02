function cgViews(m,ko){
  const t=(en,kr)=>ko?kr:en;
  const blue="#29549B",ink="#131215",gray="#CBCBCC";
  const f=(n,d=5)=>Number(n).toFixed(d).replace("-","−");
  const xy=n=>+n.toFixed(2);
  const rect=(x,y,w,h,c,r=0,opts="")=>`<rect x="${xy(x)}" y="${xy(y)}" width="${xy(w)}" height="${xy(h)}" rx="${r}" fill="${c}" ${opts}/>`;
  const line=(x,y,u,v,c=gray,w=1,opts="")=>`<line x1="${xy(x)}" y1="${xy(y)}" x2="${xy(u)}" y2="${xy(v)}" stroke="${c}" stroke-width="${w}" ${opts}/>`;
  const txt=(x,y,str,size=12,align="middle",c=ink,bold=400)=>`<text x="${xy(x)}" y="${xy(y)}" font-size="${size}" text-anchor="${align}" fill="${c}" font-weight="${bold}">${str}</text>`;
  const circle=(x,y,r,c,opts="")=>`<circle cx="${xy(x)}" cy="${xy(y)}" r="${r}" fill="${c}" ${opts}/>`;
  const svg=(w,h,desc,marks,extra="")=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" role="img" aria-label="${desc}" font-family="Arial, Apple SD Gothic Neo, sans-serif" ${extra}><title>${desc}</title>${rect(0,0,w,h,"#fff")}${marks}</svg>`;
  const buttons=(key,options,chosen)=>options.map(([a,b])=>`<button type="button" data-cg-${key}="${a}" aria-pressed="${a===chosen}">${b}</button>`).join("");
  const M=m.case;
  const dif=i=>[(M.errors[i][0]-M.errors[i][2])*1000,(M.errors[i][1]-M.errors[i][3])*1000];
  const x0=x=>33+(x+1)*43.25,y0=y=>30+(12-y)*10.5;
  function scatter(id){
    let draw=rect(x0(0),y0(0),x0(6)-x0(0),y0(-4)-y0(0),blue,0,'opacity=".055"');
    for(let j=-4;j<=12;j+=4)draw+=line(33,y0(j),x0(6),y0(j),j===0?ink:gray,j===0?1.05:.65)+txt(24,y0(j)+4,j,11.7,"end");
    for(let j=-1;j<=6;j++)draw+=line(x0(j),y0(12),x0(j),y0(-4),j===0?ink:gray,j===0?1.05:.4)+txt(x0(j),216,j,11.7);
    draw+=txt(5,15,t("Gap error saved · 10⁻³ t₀","간격 오차 감소량 · 10⁻³ t₀"),12.5,"start",ink,600);
    draw+=txt(183,235,t("Band error saved · 10⁻³ t₀","대역 오차 감소량 · 10⁻³ t₀"),12, "middle",ink,600);
    let count=0;
    for(let i=0;i<256;i++){
      const [x,y]=dif(i);
      const hit=x>0&&y<0;
      if(hit) count++;
      draw+=hit?rect(x0(x)-1.7,y0(y)-1.7,3.4,3.4,blue,0,'fill-opacity=".77"'):circle(x0(x),y0(y),1.8,ink,'fill-opacity=".43"');
    }
    const [x,y]=dif(id);
    draw+=txt(329,190,t(count+" cases",count+"개"),11.7,"end",blue,600);
    draw+=circle(x0(x),y0(y),5.4,"white",`stroke="${ink}" stroke-width="1.6"`)+circle(x0(x),y0(y),2.4,blue);
    return svg(354,241,t("Each mark is one of 256 chains. Squares improve the band and worsen the gap.","점 하나가 256개 중 사슬 하나다. 네모는 대역 오차만 줄고 간격 오차는 커진 경우다."),draw,'data-cg-scatter=""');
  }
  function orbitals(id){
    const x=j=>47+54*j;
    let a=txt(6,15,t("Trial amplitudes before orthogonalization","직교화 전 궤도 진폭"),12.5,"start",ink,600);
    for(let j=0;j<5;j++) a+=line(x(j),49,x(j+1),49,ink,3.3*M.bonds[id][j]);
    for(let j=0;j<6;j++)a+=circle(x(j),49,10,"white",`stroke="${ink}" stroke-width="1.2"`)+txt(x(j),53,j+1,11.5);
    for(let i=0;i<3;i++){
      const y=89+i*48;
      a+=txt(5,y+6,["A","B","C"][i],12,"start",ink,600);
      a+=rect(x(2*i)-25,y-18,104,38,ink,3,'opacity=".05"');
      for(let j=0;j<6;j++){
        const w=M.coeff[id][i][j],core=Math.floor(j/2)===i,c=core?ink:blue;
        if(w>0) a+=txt(x(j),y+1,f(w,3),12,"middle",c,600)+rect(x(j)-20,y+8,40,2,gray)+rect(x(j)-20,y+7,40*w,4,c);
        else a+=txt(x(j),y+6,"·",17,"middle",gray);
      }
    }
    a+=txt(176,229,t("Blue extends the original pair by one site.","파란색은 옆 자리로 뻗은 진폭이다."),12,"middle",blue,500);
    return svg(354,241,t("Three trial orbitals on six sites","여섯 자리에 걸친 궤도 세 개")+" · #"+id,a);
  }
  function sample(id){
    const vals=M.errors[id];
    return `<div class="cg-double"><div>${orbitals(id)}</div><div>${scatter(id)}</div></div>
      <div class="cg-read" aria-live="polite"><strong>#${id}</strong>
      <span>${t("Band MAE","대역 오차")} <b>${f(vals[0])}</b> → <b class="cg-blue">${f(vals[2])}</b></span>
      <span>${t("Gap error","간격 오차")} <b>${f(vals[1])}</b> → <b class="cg-blue">${f(vals[3])}</b></span></div>`;
  }
  function energies(id){
    const names=[t("Exact","정밀"),t("Two levels","두 준위"),t("Learned","학습 규칙")];
    const rows=["ref","two","rule"].map(key=>M.e[key][id]);
    const terms=["E₀","E₁","E₂","E₁ − E₀"];
    const val=(a,i)=>i<3?a[i]:a[1]-a[0];
    return `<table><thead><tr><th scope="col">t₀</th>${names.map(name=>`<th scope="col">${name}</th>`).join("")}</tr></thead>
      <tbody>${terms.map((term,i)=>`<tr><th scope="row">${term}</th>${rows.map(a=>`<td>${f(val(a,i),5)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
  }
  function examples(){
    return `<div class="cg-lab" id="cg-examples"><div class="cg-heading">${t("One chain among 256","사슬 256개 중 하나")}</div>
    <div class="cg-ctrl" hidden>${buttons("case",[[M.median,t("Median","#"+M.median+" 중앙 사례")+(ko?"":" #"+M.median)],[M.failure,t("Largest gap loss","#"+M.failure+" 간격 악화 최대")+(ko?"":" #"+M.failure)]],M.median)}
    <label>${t("Chain ID","사슬 번호")}<input type="range" id="cg-id" min="0" max="255" value="${M.median}"></label></div>
    <div data-cg-sample>${sample(M.median)}</div>
    <div class="cg-note">${t("Two levels → learned rule, in t₀. A square means the band improved while the gap got worse.","두 준위 → 학습 규칙 순서이며 단위는 t₀다. 네모는 대역 오차가 줄고 간격 오차가 커진 사슬이다.")}</div>
    <details class="cg-spectrum-table"><summary>${t("Compare the three energies and the first gap","에너지 세 개와 첫 간격 비교")}</summary>
    <div class="cg-table" data-cg-energies>${energies(M.median)}</div>
    <div class="cg-note">${t("Rounded to five decimal places after computing errors. The input file contains only the six site energies and five links. Run predict(**case) on this JSON object.","오차를 계산한 뒤 소수점 아래 다섯 자리로 반올림했다. 입력 파일에는 자리 에너지 여섯 개와 결합 세기 다섯 개만 담았다. JSON 객체를 읽어 predict(**case)로 실행할 수 있다.")}</div></details>
    <button type="button" hidden class="cg-download" data-cg-input>${t("Save chain input as JSON","사슬 입력 JSON 저장")}</button>
    <button type="button" hidden class="cg-download" data-cg-save>${t("Save scatter plot as SVG","산점도 SVG 저장")}</button></div>`;
  }
  function dos(){
    const rows=[['ref',t("Full chain","전체 사슬")],['mean',t("Mean only","평균만")],['learned',t("Local noise","국소 잡음")]];
    const X=x=>89+(x+2.1)*147;
    let a="";
    for(const v of [-2,-1.5,-1,-.5]){
      a+=line(X(v),5,X(v),109)+txt(X(v),127,String(v).replace('-','−'),11.8);
    }
    rows.forEach(([key,name],i)=>{
      const y=22+34*i, color=i===2?blue:ink;
      a+=txt(2,y+4,name,12,"start",color,550);
      const values=m.noise[key];
      for(const v of values)a+=line(X(v),y-10,X(v),y+10,color,i===1?1.65:1.15,'stroke-opacity=".48"');
    });
    a+=txt(216,147,t("Energy · t₀","에너지 · t₀"),12);
    return `<div class="cg-lab" id="cg-ensemble"><div class="cg-heading">${t("39 realizations of chain #0","사슬 #0에 변동을 39번 더한 결과")}</div>${svg(365,153,t("Each row contains the three lowest levels from 39 draws. Repeating one matrix leaves three lines.","각 줄은 39번 뽑은 하위 준위 3개씩이다. 평균 행렬만 쓰면 선 3개가 남는다."),a)}</div>`;
  }

  const names={
    fixed:t('Fixed pair','고정 쌍'),local:t('Local','국소'),cheb:t('One pass','필터 1회'),two:t('Two levels','두 준위'),
    rule:t('Learned rule','학습 규칙'),cheb2:t('Two passes','필터 2회'),exact:t('Exact','정밀')
  };
  function costRows(n){
    const table=Object.entries(m.timing[n]),maxE=Math.max(...table.map(x=>x[1][1])),maxT=Math.max(...table.map(x=>x[1][0]));
    let a=`<div class="cg-tr cg-th"><span>${t("Method","방법")}</span><span>${t("Time · μs","시간 · μs")}</span><span>${t("MAE · t₀","오차 · t₀")}</span></div>`;
    for(const [key,[time,err]] of table){
      const best=!table.some(([k,[t,y]])=>k!==key&&t<=time&&y<=err&&(t<time||y<err));
      const bar=(height,x)=>`<div><span>${x}</span><div class="cg-track"><i style="width:${f(100*height,4)}%"></i></div></div>`;
      a+=`<div class="cg-tr ${key==='rule'?'cg-blue':''}"><span>${best?'◆ ':' ' }${names[key]}</span>${bar(time/maxT,f(time,time>100?1:3))}${bar(err/maxE,f(err,6))}</div>`;
    }
    return a;
  }
  function costs(){
    return `<div class="cg-lab" id="cg-cost"><div class="cg-heading">${t("Time and error on the same inputs","같은 사슬에서 잰 시간과 오차")}</div>
    <div hidden class="cg-ctrl"><label>${t("Sites","자리 수")} <select id="cg-n">${Object.keys(m.timing).map(n=>`<option value="${n}" ${n==="1536"?"selected":""}>${n}</option>`).join('')}</select></label></div>
    <div class="cg-note" id="cg-size">N = 1536 · K = 768</div>
    <div data-cg-costs>${costRows(1536)}</div>
    <div class="cg-note">◆ ${t("For a marked method, no other method shown improves one column without losing on the other. Shorter bars are better. Each column spans its own maximum at the chosen size.","표시한 방법보다 한 열에서 더 나은 방법은 다른 열에서 손해를 본다. 막대는 짧을수록 좋다. 열마다 선택한 크기에서의 최댓값을 기준으로 그렸다.")}</div></div>`;
  }
  function threshold(eps){
    let a='';
    const X=x=>39+(x-.015)*33500;
    const Y=f=>128-108*f;
    const values=m.test.rule.slice().sort((a,b)=>a-b);
    const counts=['rule','two'].map(k=>m.test[k].filter(x=>x<=eps).length);
    for(const p of [0,.5,1])a+=line(X(.015),Y(p),X(.024),Y(p))+txt(33,Y(p)+4,Math.round(p*100)+'%',11,'end');
    for(const x of [.015,.018,.021,.024])a+=txt(X(x),145,f(x,3),11.6);
    let d=`M39,128`;
    values.forEach((v,i)=>{d+=`H${xy(X(v))}V${xy(Y((i+1)/512))}`});
    a+=`<path d="${d}H340.5" stroke="${blue}" stroke-width="2" fill="none"/>`;
    a+=line(X(eps),17,X(eps),128,ink,1.1,'stroke-dasharray="4 3"')+circle(X(eps),Y(counts[0]/512),4,ink,'stroke="white"');
    a+=txt(189,166,t("Allowed band MAE · t₀","허용 대역 오차 · t₀"),12);
    return `<div class="cg-read" aria-live="polite"><strong>≤ ${f(eps,4)} t₀</strong>
    <span class="cg-blue">${names.rule} <b>${counts[0]}/512</b></span>
    <span>${names.two} <b>${counts[1]}/512</b></span></div>
    ${svg(366,171,t("Cumulative share of 512 long chains passing the learned rule's error threshold","긴 사슬 512개에서 학습 규칙의 오차가 기준 이하인 누적 비율"),a)}`;
  }
  function precision(){
    return `<div class="cg-lab" id="cg-precision"><div class="cg-heading">${t("How many of 512 new chains pass?","새 사슬 512개 중 몇 개가 통과할까?")}</div>
    <div class="cg-note">N = 1536 · K = 768</div>
    <div data-cg-tolerance>${threshold(.02)}</div>
    <div class="cg-ctrl" hidden><label>${t("Tolerance","허용 오차")}<input type="range" id="cg-tol" min="150" max="240" value="200"></label>
    <button type="button" data-cg-reset>${t("Reset","초기화")}</button></div></div>`;
  }
  function beams(level){
    const sample=m.placement[level];
    const X=i=>12+14.6*i;
    let a='';
    for(let parity=0;parity<2;parity++){
      const y=45+76*parity,c=parity?blue:ink;
      a+=txt(5,y-26,parity?t("Shifted","한 칸 이동"):t("Original","원래 배치"),12.7,"start",c,600);
      if(sample.choice===parity)a+=txt(117,y-26,t("Selected","선택"),11.7,"start",c,600);
      a+=txt(355,y-26,`${f(sample.err[parity],5)} t₀`,12.7,"end",c,600);
      for(let j=0;j<23;j++)a+=line(X(j),y,X(j+1),y,ink,xy(sample.hops[j]*3.1));
      for(let j=parity;j<23;j+=2)a+=rect(X(j)-6.6,y-10,27.8,20,'none',5,`stroke="${c}" stroke-width="1.2"`);
      if(parity)a+=rect(X(sample.end)-6.6,y-10,13.2,20,'none',5,`stroke="${blue}" stroke-width="1.2"`);
      for(let j=0;j<24;j++)a+=circle(X(j),y,3.8,(parity&&j===23-sample.end)?'white':c,`stroke="${c}" stroke-width="1.2"`);
    }
    return svg(361,142,t("Same 24 sites with original and shifted pair boundaries","같은 자리 24개에서 쌍의 경계를 옮긴 비교"),a);
  }
  function parity(){
    return `<div class="cg-lab" id="cg-placement"><div class="cg-heading">${t("One chain, two alignments","사슬 하나에 배치 두 가지")}</div>
      <div class="cg-note">${t("Follow-up family #0","후속 사슬 #0")} · λ = <b data-cg-lambda>1</b></div>
      <div data-cg-links>${beams(8)}</div><div class="cg-ctrl" hidden><label>λ<input id="cg-ratio" type="range" min="0" max="8" value="8"></label>${buttons("level",[[0,"0"],[2,"0.25"],[8,"1"]],8)}</div>
      <div class="cg-note">${t("Thicker bonds couple more strongly. Each outline seeds one orbital. The open endpoint has no orbital of its own. Numbers are band MAE.","굵은 선일수록 결합이 강하다. 테두리 하나에서 궤도 하나를 만든다. 빈 원은 자체 궤도가 없는 끝자리다. 오른쪽은 대역 오차다.")}</div></div>`;
  }
  function nearest(sx,sy){
    let best=Infinity,idx=0;
    for(let i=0;i<256;i++){
      const [a,b]=dif(i),r=(x0(a)-sx)**2+(y0(b)-sy)**2;
      if(r<best){best=r;idx=i;}
    }
    return idx;
  }
  return {examples,dos,costs,precision,parity,sample,energies,costRows,threshold,beams,nearest};
}

function bindCG(){
  const host=document.querySelector('.exp-edition');
  if(!host?.querySelector('#cg-examples'))return;
  const ko=host.lang==="ko";
  const vis=cgViews(measurements,ko);
  const get=selector=>host.querySelector(selector);
  const all=selector=>[...host.querySelectorAll(selector)];
  for(const ctrl of all('.cg-ctrl,.cg-download'))ctrl.hidden=false;
  const slider=get('#cg-id');
  const choose=val=>{
    slider.value=val;
    get('[data-cg-sample]').innerHTML=vis.sample(val);
    get('[data-cg-energies]').innerHTML=vis.energies(val);
    for(const b of all('[data-cg-case]'))b.setAttribute('aria-pressed',+b.dataset.cgCase===val);
  };
  slider.oninput=()=>choose(+slider.value);
  for(const b of all('[data-cg-case]'))b.onclick=()=>choose(+b.dataset.cgCase);
  get('[data-cg-sample]').onclick=ev=>{
    const chart=ev.target.closest('svg[data-cg-scatter]');
    if(!chart)return;
    const p=new DOMPoint(ev.clientX,ev.clientY).matrixTransform(chart.getScreenCTM().inverse());
    choose(vis.nearest(p.x,p.y));
  };
  choose(+slider.value);
  function save(file,name){
    const href=URL.createObjectURL(file);
    const link=document.createElement('a');
    link.href=href;
    link.download=name;
    link.click();
    setTimeout(()=>URL.revokeObjectURL(href),3000);
  };
  get('[data-cg-input]').onclick=()=>{
    const {v,bonds}=measurements.case;
    const content=JSON.stringify({v:v[slider.value],t:bonds[slider.value]},null,2);
    save(new Blob([content],{type:'application/json'}),'chain-'+slider.value+'.json');
  };
  get('[data-cg-save]').onclick=()=>{
    const img=get('[data-cg-scatter]');
    const file=new Blob([new XMLSerializer().serializeToString(img)],{type:'image/svg+xml;charset=utf-8'});
    save(file,'cg-spectrum-'+host.lang+'-'+slider.value+'.svg');
  };
  const n=get('#cg-n');
  n.onchange=()=>{
    get('[data-cg-costs]').innerHTML=vis.costRows(n.value);
    get('#cg-size').textContent='N = '+n.value+' · K = '+(+n.value/2);
  };
  n.onchange();
  const tol=get('#cg-tol');
  tol.oninput=()=>{
    const val=(+tol.value)/10000;
    tol.setAttribute('aria-valuetext',val.toFixed(4)+' t₀');
    get('[data-cg-tolerance]').innerHTML=vis.threshold(val);
  };
  tol.oninput();
  get('[data-cg-reset]').onclick=()=>{tol.value=200;tol.oninput()};
  const ratio=get('#cg-ratio');
  ratio.oninput=()=>{
    const idx=+ratio.value;
    ratio.setAttribute('aria-valuetext','λ = '+idx/8);
    get('[data-cg-lambda]').textContent=idx/8;
    get('[data-cg-links]').innerHTML=vis.beams(idx);
    for(const b of all('[data-cg-level]'))b.setAttribute('aria-pressed',+b.dataset.cgLevel===idx);
  };
  for(const b of all('[data-cg-level]'))b.onclick=()=>{ratio.value=b.dataset.cgLevel;ratio.oninput()};
  ratio.oninput();
}
document.addEventListener('experiment-language',bindCG);
bindCG();
