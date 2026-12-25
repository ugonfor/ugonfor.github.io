// The static fragments and the interactive figures use the same measured rows.
const ink="#131215", blue="#29549B", gray="#CBCBCC";
const q="Qwen3.5-0.8B-Base",r="Raon-1-nano";
const shortName = name => name===q ? "Qwen Base" : "Raon-1-nano";
const labels={fp32:"FP32",ptq:"4-bit PTQ",short:"512 QAT",c4:"4K QAT",c16:"16K QAT",refresh:"16K refresh",ptq5:"5-bit PTQ"};
const num=(v,d=2,sign=false)=>(sign && v>=0?"+":"")+v.toFixed(d).replace("-","−");
const avg=a=>a.reduce((t,x)=>t+x,0)/a.length;
const gain=(a,b)=>-Math.expm1(a-b)*100;
const groups="ABCDE";
const itemKeys=(method,pick=groups)=>["ptq","ptq5","fp32"].includes(method)?[method]:[...pick].map(g=>g+"_"+method);
function series(label,method,pick=groups,window=0) {
  const b=experiment.quality[label].bins;
  const rows=itemKeys(method,pick).flatMap(k=>window ? [b[k][window-1]] : b[k]);
  return Array.from({length:32},(_,i)=>avg(rows.map(row=>row[i])));
}
const mean=(m,k)=>avg(series(m,k));
const line=(x,y,X,Y,color=gray,size=1,dash="")=>`<line x1="${x}" y1="${y}" x2="${X}" y2="${Y}" stroke="${color}" stroke-width="${size}" ${dash?'stroke-dasharray="'+dash+'"':''}/>`;
const dot=(x,y,size=4,c=blue,fill=c)=>`<circle cx="${x}" cy="${y}" r="${size}" stroke="${c}" stroke-width="1.6" fill="${fill}"/>`;
const text=(x,y,s,anchor="start",size=15,c=ink,w=450)=>`<text x="${x}" y="${y}" text-anchor="${anchor}" style="fill:${c};font-size:${size}px;font-weight:${w}">${s}</text>`;
const path=(ps,c=blue,dash="")=>`<polyline fill="none" stroke="${c}" stroke-linejoin="round" stroke-width="2.2" stroke-dasharray="${dash}" points="${ps.join(" ")}"/>`;
const svg=(phone,W,H,body,label)=>`<svg xmlns="http://www.w3.org/2000/svg" class="${phone?'sq-phone':'sq-desktop'}" role="img" aria-label="${label}" viewBox="0 0 ${W} ${H}"><title>${label}</title>${body}</svg>`;
const pair=render=>render(false)+render(true);
const table=(header,rows,em=[])=>`<div class="sq-scroll"><table class="sq-digits"><thead><tr>${header.map((x,i)=>'<th scope="col">'+x+'</th>').join('')}</tr></thead><tbody>${rows.map((row,i)=>`<tr${em.includes(i)?' class="sq-focus"':''}><td>${row.join('</td><td>')}</td></tr>`).join('')}</tbody></table></div>`;
const select=(id,title,options)=>`<label>${title}<select id="sq-${id}">${options.map(([v,s])=>`<option value="${v}">${s}</option>`).join("")}</select></label>`;
function display(n,lang,state) {
  const L=(en,ko)=>lang==="ko"?ko:en;
  const tag=k=>lang==="ko"?({ptq:"4비트 PTQ",refresh:"16K 재압축",ptq5:"5비트 PTQ"}[k]||labels[k]):labels[k];
  const control=(id,title,items)=>select(id,title,items.map(k=>[k,tag(k)]));
  let html="",controls="";
  if (n===1) {
    const ref=state.base||"short";
    const rows=[q,r].flatMap(m=>["c4","c16"].map(k=>{
      const [lo,hi]=experiment.intervals[m][k+"/"+ref];
      return {m,k,lo,hi,v:gain(mean(m,k),mean(m,ref))};
    }));
    const min=Math.min(0,...rows.map(x=>x.lo)),max=Math.max(0,...rows.map(x=>x.hi));
    const unit=(max-min)>13?5:(max-min)>6?2:(max-min)>2?1:.5;
    const a=Math.floor(min/unit)*unit,b=Math.ceil(max/unit)*unit;
    const title=L("PPL reduction vs ","PPL 감소율 · ")+tag(ref)+L(""," 대비");
    html+=`<div class="sq-summary"><b>${title}</b><span>${L("Paired 95% intervals","짝지은 95% 구간")}</span></div>`;
    html+=pair(phone=>{
      const w=phone?338:654, step=phone?51:41, left=phone?44:82, right=w-(phone?78:214), top=43;
      const pos=v=>left+(v-a)/(b-a)*(right-left);
      const y=i=>top+i*step+(i>1?39:0),end=y(3)+13;
      let z="";
      for(let i=0;i<=Math.round((b-a)/unit);i++) {
        const v=a+i*unit;
        if(phone && (b-a)/unit>5 && Math.round(v/unit)%2)continue;
        z+=line(pos(v),24,pos(v),end,v===0?ink:gray,1)+text(pos(v),end+20,num(v,unit<1?1:0)+"%","middle",phone?11:13);
      }
      for(let [i,x] of rows.entries()){
        const c=x.k==="c16"?blue:ink;
        if(i===0||i===2)z+=`<rect x="0" y="${y(i)-38}" width="${w}" height="22" fill="white"/>`+text(0,y(i)-22,shortName(x.m),"start",phone?13:15,ink,650);
        z+=text(0,y(i)+5,x.k==="c16"?"16K":"4K","start",phone?13:15,c,600);
        z+=line(pos(x.lo),y(i),pos(x.hi),y(i),c,2)+dot(pos(x.v),y(i),4,c,x.k==="c16"?c:"white");
        z+=text(phone?w-1:w-139,y(i)+5,num(x.v,2,true)+"%","end",phone?14:16,c,650);
        z+=text(w-1,y(i)+(phone?21:5),"["+num(x.lo)+", "+num(x.hi)+"]","end",phone?11:14,ink);
      }
      return svg(phone,w,end+29,z,title);
    });
    controls=control("base",L("Compare with","비교 기준"),["short","ptq","ptq5"]);
  }
  if(n===2){
    const cohort=state.cohort||groups, win=+(state.window||0),ref=state.trace||"short";
    const rows={};
    const values=[0];
    for(const m of [q,r]){
      rows[m]={};
      const refseq=series(m,ref,cohort,win);
      for(const k of ["c4","c16"]){
        const seq=series(m,k,cohort,win);
        const v=Array.from({length:16},(_,i)=>gain(avg(seq.slice(i*2,i*2+2)),avg(refseq.slice(i*2,i*2+2))));
        values.push(...v);
        rows[m][k]={v,full:gain(avg(seq),avg(refseq)),first:gain(avg(seq.slice(0,2)),avg(refseq.slice(0,2))),last:gain(avg(seq.slice(-8)),avg(refseq.slice(-8)))};
      }
    }
    const extent=Math.max(...values)-Math.min(...values);
    const unit=extent>60?20:extent>30?10:extent>15?5:extent>7?2:extent>3?1:0.5;
    const lo=Math.floor(Math.min(...values)/unit)*unit, hi=Math.ceil(Math.max(...values)/unit)*unit;
    const title=L("PPL reduction vs ","PPL 감소율 · ")+tag(ref)+L(""," 대비");
    html+=`<div class="sq-summary"><b>${title}</b><span>${L(cohort.length+(cohort.length===1?" training set":" training sets")+(win?" × 1 text":" × 8 texts"), "학습 "+cohort.length+"묶음 × 평가 "+(win?1:8)+"구간")}</span></div>`;
    html+=`<div class="sq-key"><span><i></i>4K QAT</span><span class="sq-color"><i></i>16K QAT</span><span>${L("1 point per 1,024 predictions","예측 1,024개마다 한 점")}</span></div>`;
    html+=pair(phone=>{
      const w=phone?338:654, left=phone?45:55, right=w-(phone?14:18), h=phone?127:143, dy=h+80;
      const x=i=>left+i*(right-left)/15;
      let z="";
      for(const [j,m] of [q,r].entries()){
        const row=rows[m];
        const y=v=>j*dy+36+(hi-v)/(hi-lo)*h;
        z+=text(0,16+j*dy,shortName(m),"start",phone?13:16,ink,650);
        z+=text(w-1,16+j*dy,L("16K QAT overall ","16K QAT 전체 ")+num(row.c16.full,2,true)+"%","end",phone?13:15,blue,600);
        for(let i=0;i<=Math.round((hi-lo)/unit);i++){
          const v=lo+unit*i;
          if((hi-lo)/unit>6 && Math.round(v/unit)%2)continue;
          z+=line(left-3,y(v),right+3,y(v),v===0?ink:gray,v===0?1.3:.8)+text(left-8,y(v)+4,num(v,unit<1?1:0)+"%","end",phone?11:13);
        }
        for(let i of [0,3,7,11,15])z+=text(x(i),y(lo)+20,i+1+"K","middle",phone?11:13);
        for(const k of ["c4","c16"]){
          let c=k==="c16"?blue:ink;
          z+=path(row[k].v.map((v,i)=>x(i)+","+y(v)),c,k==="c16"?"":"5 4");
          for(let [i,v] of row[k].v.entries())z+=dot(x(i),y(v),phone?2.25:3,c,k==="c16"?blue:"white");
        }
      }
      return svg(phone,w,dy*2-14,z,title);
    });
    html+=table([L("Model · QAT","모델 · QAT"),L("First 1K","첫 1K"),L("Last 4K","끝 4K"),L("All","전체")],[q,r].flatMap(m=>["c4","c16"].map(k=>[(m===q?"Qwen":"Raon")+" · "+(k==="c4"?"4K":"16K"),...["first","last","full"].map(t=>num(rows[m][k][t],2,true)+"%")])),[1,3]);
    controls=select("cohort",L("Train","학습"),[[groups,L("All 5","전체 5개")],["ABC","A–C"],...Array.from(groups,k=>[k,k])])+select("window",L("Test","평가"),[["0",L("All 8","전체 8개")],...Array.from({length:8},(_,i)=>[i+1,i+1])])+control("trace",L("Baseline","기준"),["short","ptq"])+`<button type="button" data-reset="2">${L("Reset","초기화")}</button>`;
  }
  if(n===3){
    const selected=state.tail||"both";
    const chosen=selected==="both"?[q,r]:[selected];
    const title=L("Same final 4K predictions","같은 마지막 4K 예측");
    html+=`<div class="sq-summary"><b>${title}</b><span>${L("When rounding starts","양자화 시작점")}</span></div>`;
    for(const m of chosen){
      const records=[];
      for(const k of ["ptq","short","refresh","c4","c16","ptq5"]){
        const early=avg(series(m,k).slice(-8));
        const late=avg(itemKeys(k).flatMap(t=>experiment.quality[m].late[t]));
        const extra=Math.expm1(early-late)*100;
        records.push([tag(k),num(Math.exp(late)),num(Math.exp(early)),num(extra,2,true)+"%"]);
      }
      html+=`<div class="sq-model"><b>${shortName(m)}</b></div>`;
      html+=table([L("Method","조건"),L("After 12,544","12,544 뒤"),L("After 256","256 뒤"),L("Change","변화율")],records,[4]);
    }
    html+=`<div class="sq-caption">${L("PPL · Change = PPL after the earlier switch ÷ PPL after the later switch − 1.","PPL · 변화율은 일찍 시작한 PPL을 늦게 시작한 PPL로 나눈 뒤 1을 뺀 값이다.")}</div>`;
    controls=select("tail",L("Checkpoint","체크포인트"),[["both",L("Both","두 모델")],[q,shortName(q)],[r,shortName(r)]]);
  }
  return {html,controls};
}
function initial(n,lang){
  const {html,controls}=display(n,lang,{});
  return `<div class="sq-view" data-panel="${n}"><div class="sq-plot" aria-live="polite">${html}</div>${controls?'<div class="sq-controls">'+controls+'</div>':''}</div>`;
}
if(typeof document==="undefined"){
  globalThis.renderState=initial;
  globalThis.displayState=display;
} else {
  function refresh(){
    const post=document.querySelector(".exp-edition");
    for(const panel of post.querySelectorAll(".sq-view[data-panel]")){
      const selects=[...panel.querySelectorAll("select")];
      function paint(){
        const state=Object.fromEntries(selects.map(el=>[el.id.slice(3),el.value]));
        const {html}=display(+panel.dataset.panel,post.lang,state);
        panel.querySelector(".sq-plot").innerHTML=html;
      }
      for(const el of selects)el.onchange=paint;
      const button=panel.querySelector("button[data-reset]");
      if(button)button.onclick=()=>{for(const el of selects)el.selectedIndex=0; paint();};
      paint();
      panel.setAttribute("data-ready","");
    }
  }
  document.addEventListener("experiment-language",refresh);
  refresh();
}
