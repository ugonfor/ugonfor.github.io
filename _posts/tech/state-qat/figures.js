// The static fragments and the interactive figures use the same measured rows.
const ink="#131215", blue="#29549B", gray="#CBCBCC";
const q="Qwen3.5-0.8B-Base",r="Raon-1-nano",chat="Qwen3.5-0.8B";
const shortName = name => name===q ? "Qwen Base" : name===chat ? "Qwen Chat" : "Raon-1-nano";
const labels={fp32:"FP32",ptq:"4-bit PTQ",short:"512 QAT",c4:"4K QAT",c16:"16K QAT",refresh:"16K refresh",ptq5:"5-bit PTQ"};
const arms=["fp32","ptq","short","c4","c16","refresh","ptq5"];
const num=(v,d=2,sign=false)=>(sign && v>=0?"+":"")+v.toFixed(d).replace("-","−");
const avg=a=>a.reduce((t,x)=>t+x,0)/a.length;
const gain=(a,b)=>-Math.expm1(a-b)*100;
const groups="ABCDE";
const itemKeys=(method,pick=groups)=>["ptq","ptq5","fp32"].includes(method)?[method]:[...pick].map(g=>g+"_"+method);
function series(label,method,pick=groups,window=0) {
  const b=method.startsWith("warm")?experiment.warmup[label]:experiment.quality[label].bins;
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
  const tag=k=>k==="match"?L("512 · matched reads","512 · 읽은 횟수 일치"):lang==="ko"?({ptq:"4비트 PTQ",refresh:"16K 재압축",ptq5:"5비트 PTQ"}[k]||labels[k]):labels[k];
  const reference=(ref,k)=>ref==="match"?(k==="c4"?"warm16":"warm4"):ref;
  const note='<div class="sq-caption">'+L("Both baselines reset every 512. The first rounding occurs after 16 inputs for the comparison with 4K and after 4 for 16K. This matches the count of inputs reading a rounded state during training.","두 기준 모두 512마다 초기화한다. 학습 중 압축된 상태를 읽는 횟수를 맞추기 위해 4K와 비교할 때는 16번째, 16K와 비교할 때는 4번째 입력 직후 처음 반올림한다.")+'</div>';
  const control=(id,title,items)=>select(id,title,items.map(k=>[k,tag(k)]));
  let html="",controls="";
  if (n===1) {
    const ref=state.base||"short";
    const rows=[q,r].flatMap(m=>["c4","c16"].map(k=>{
      const key=reference(ref,k);
      const [lo,hi]=(ref==="match"?experiment.warmup_limits:experiment.intervals)[m][k+"/"+key];
      return {m,k,lo,hi,v:gain(mean(m,k),mean(m,key))};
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
    if(ref==="match")html+=note;
    controls=control("base",L("Compare with","비교 기준"),["short","ptq","ptq5",...(experiment.warmup?["match"]:[])]);
  }
  if(n===2){
    const cohort=state.cohort||groups, win=+(state.window||0),ref=state.trace||"short";
    const rows={};
    const values=[0];
    for(const m of [q,r]){
      rows[m]={};
      for(const k of ["c4","c16"]){
        const refseq=series(m,reference(ref,k),cohort,win);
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
    if(ref==="match")html+=note;
    controls=select("cohort",L("Train","학습"),[[groups,L("All 5","전체 5개")],["ABC","A–C"],["BCDE","B–E"],...Array.from(groups,k=>[k,k])])+select("window",L("Test","평가"),[["0",L("All 8","전체 8개")],...Array.from({length:8},(_,i)=>[i+1,i+1])])+control("trace",L("Baseline","기준"),["short","ptq",...(experiment.warmup?["match"]:[])])+`<button type="button" data-reset="2">${L("Reset","초기화")}</button>`;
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
  if(n===4){
    const period=state.period||"full",dirs=["forward","reverse"];
    const range={full:[0,32],first:[0,8],tail:[24,32]}[period];
    const periods=[["full",L("All 16K","전체 16K")],["first",L("First 4K","첫 4K")],["tail",L("Last 4K","끝 4K")]];
    const units=periods.find(([k])=>period===k)[1];
    const keys=["reset","detach","full"];
    const names=[L("Reset at 512","512마다 초기화"),L("Carry · 512 gradient","상태 유지 · 역전파 512"),L("Carry · 16K gradient","상태 유지 · 역전파 16K")];
    for(const [model,key] of [[q,"bptt"],[r,"raon_bptt"]]){
      const x=experiment[key];
      if(!x)continue;
      const cost=(dir,k)=>avg(x[dir][k].flatMap(row=>row.slice(...range)));
      const rows=keys.map((k,i)=>[names[i],...dirs.map(d=>num(Math.exp(cost(d,k)),3))]);
      for(const [a,b,label] of [["detach","reset",L("Carry gain","상태 유지 효과")],["full","detach",L("Gradient gain","역전파 연장 효과")]]){
        const pair=a+"_vs_"+b;
        rows.push([label,...dirs.map(d=>{
          const [lo,hi]=experiment.temporal_intervals[key][period][d][pair];
          return num(gain(cost(d,a),cost(d,b)),2,true)+'%<small class="sq-limits">['+num(lo)+', '+num(hi)+']</small>';
        })]);
      }
      html+='<div class="sq-model"><div class="sq-summary"><b>'+shortName(model)+' · PPL</b><span>'+units+' · '+L("One update per 16K","16K당 한 번 갱신")+'</span></div>';
      html+=table([L("State and gradient","상태와 역전파"),"A → E","E → A"],rows,[4])+'</div>';
    }
    html+='<div class="sq-caption">'+L("PPL reduction [95% interval]. Carry gain uses reset as its reference. Gradient gain compares the two runs that carry state.","효과는 PPL 감소율과 95% 구간이다. 상태 유지 효과는 512 초기화와 비교하고, 역전파 연장 효과는 상태를 유지한 두 조건을 비교한다.")+'</div>';
    controls=select("period",L("Evaluation span","채점 구간"),periods);
  }
  if(n===5){
    const direct=state.reason==="direct";
    const tests=direct ? experiment.direct : experiment.generation;
    const ranges=direct ? experiment.direct_intervals : experiment.item_intervals;
    const modes=[["generation",L("Thinking on","생각하기 켬")],["direct",L("Thinking off","생각하기 끔")]];
    const key=state.gsm||"B_c16/B_short",field=state.outcome||"correct";
    const [target,ref]=key.split("/");
    const titleFor=pair=>pair.split("/").map(k=>tag(k.replace(/^B_/,""))).join(" / ");
    const outcomes={
      correct:L("Correct","정답"),
      submitted:L("Answer submitted","정답 형식 제출"),
      aux_correct:L("Correct · relaxed","보조 채점 정답"),
      eos:L("EOS reached","자연 종료")
    };
    const baseName=tag(ref.replace(/^B_/,"")),trialName=tag(target.replace(/^B_/,""));
    html+=`<div class="sq-summary"><b>${trialName} · ${L("vs ","")}${baseName}${L(""," 대비")}</b><span>GSM8K · ${modes[direct?1:0][1]} · ${outcomes[field]}</span></div>`;
    html+=`<div class="sq-key"><span class="sq-color">＋ ${L("Only ","")}${trialName}${L("","만")}</span><span>− ${L("Only ","")}${baseName}${L("","만")}</span><span>${L("Gray · both","회색 · 양쪽 모두")}</span><span>${L("White · neither","흰색 · 양쪽 모두 실패")}</span></div>`;
    for(const model of [chat,r]){
      const data=tests[model],i=data.columns.indexOf(field==="eos"?"cap":field);
      const base=data.items[ref],trial=data.items[target];
      const [lo,hi]=ranges[model][key][field];
      const hit=row=>field==="eos"?1-row[i]:row[i];
      let wins=0,losses=0;
      const symbols=trial.map((row,j)=>{
        const change=hit(row)-hit(base[j]);
        if(change>0)wins++;
        if(change<0)losses++;
        const [css,s]=change>0?["win","+"]:change<0?["loss","−"]:hit(row)?["both",""]:["miss",""];
        return `<span class="sq-${css}" title="GSM8K #${data.question_ids[j]} · ${baseName} ${hit(base[j])} → ${trialName} ${hit(row)}">${s}</span>`;
      }).join("");
      const a=base.reduce((a,b)=>a+hit(b),0),b=a+wins-losses;
      const title=`${shortName(model)} · ${a} → ${b} / 128`;
      const uncertainty=wins+losses ? `95%　[${num(lo,1)}, ${num(hi,1)}]${L(" pp","%p")}` : L("All 128 outcomes match","128문항 모두 같은 결과");
      html+=`<div class="sq-model"><div class="sq-summary"><b>${title}</b><span><b class="sq-color">+${wins}</b>　−${losses}</span></div><div role="img" aria-label="${title} · ${outcomes[field]}" class="sq-window">${symbols}</div>
        <div class="sq-summary sq-units"><span>${L("Rate change","비율 변화")} ${num((b-a)*100/128,1,true)}${L(" pp","%p")}</span><span>${uncertainty}</span></div></div>`;
    }
    controls=select("reason",L("Mode","생성"),modes)+select("gsm",L("Trial / baseline","방법 / 기준"),Object.keys(experiment.item_intervals[chat]).map(k=>[k,titleFor(k)]))+select("outcome",L("Outcome","지표"),Object.entries(outcomes));
  }
  if(n===6){
    const raw=state.very==="ppl", track=state.sweep||"qwen-pooled", isQwen=track.startsWith("qwen"), matched=track.endsWith("-pair"), rm=track==="raon-pair";
    const sets=track==="pooled"?["test","validation"]:[track];
    const isValidation=track==="qwen-val", bothQ=track==="qwen-pooled";
    const src=rm ? Object.fromEntries(Object.keys(experiment.raon_suffix.test).map(k=>[k,["test","validation"].flatMap(p=>[avg(experiment.raon_suffix[p][k].slice(-8)),avg(experiment.raon_streams[p][k].slice(-8))])])):isQwen?Object.fromEntries(Object.keys(experiment.extended).map(k=>{
      const {test,validation}=experiment.qwen_context;
      if(matched)return [k,[avg(test[k].suffix),avg(test[k].long),avg(validation[k].suffix),avg(validation[k].long)]];
      if(bothQ)return [k,test[k].means.map((v,i)=>(v+validation[k].means[i])/2)];
      return [k,isValidation?validation[k].means:test[k].means];
    })):Object.fromEntries(Object.keys(experiment.raon_streams.test).map(k=>[
      k,[32,64,96,128].map(end=>avg(sets.flatMap(s=>experiment.raon_streams[s][k].slice(end-8,end))))
    ]));
    const sizes=rm?["T·16K","T·64K","V·16K","V·64K"]:matched?["T·16K","T·256K","V·16K","V·255K"]:isQwen?["16K","32K","64K","128K",bothQ?L("End","끝"):isValidation?"255K":"256K"]:["16K","32K","48K","64K"];
    const suffix=rm?L("same targets","같은 정답 토큰"):track==="pooled"?L("both","두 원문"):track;
    const model=isQwen?"Qwen Base · "+(matched?L("same targets","같은 정답 토큰"):bothQ?L("both","두 원문"):isValidation?"validation":"test"):"Raon · "+suffix;
    const plan=experiment.long_groups[isQwen?q:r];
    const chosen=state.training||"all";
    const keep=chosen==="after"&&plan.length>1 ? plan.slice(1) : chosen!=="all" && plan.includes(chosen) ? chosen : plan;
    const ref=["ptq","short","c4"].includes(state.very)?state.very:null;
    function trajectory(k) {
      const values=itemKeys(k,keep).map(x=>src[x]);
      return sizes.map((_,i)=>avg(values.map(v=>v[i])));
    }
    const base=ref?trajectory(ref):null;
    const keys=raw?["fp32","ptq","short","c4","c16","ptq5"]:["ptq","short","c4","c16","ptq5"];
    const data=keys.map(k=>{
      const vals=trajectory(k);
      const name=tag(k);
      return [name,...vals.map((x,i)=>raw?num(Math.exp(x)):ref?(k===ref?"0.00%":num(gain(x,base[i]),2,true)+"%"):num(Math.expm1(x-src.fp32[i])*100,1,true)+"%")];
    });
    const unit=raw?"PPL":ref?L("PPL drop vs "+tag(ref)+" (%)",tag(ref)+" 대비 PPL 감소율 (%)"):L("PPL increase over FP32 (%)","FP32 대비 PPL 증가율 (%)");
    html+=`<div class="sq-summary"><b>${model} · ${keep} · ${unit}</b><span>${L("Last 4K at each position","각 지점의 마지막 4K")}</span></div>`;
    html+=`<div class="sq-desktop">${table([matched?L("Read","입력"):L("End","위치"),...sizes],data,[keys.indexOf("c16")])}</div>`;
    const alt=raw?["fp32","ptq","short","c4","c16","ptq5"]:["ptq","short","c4","c16","ptq5"];
    const flip=sizes.map((s,i)=>[s,...alt.map(k=>data[keys.indexOf(k)][i+1].replace(/[+%]/g,""))]);
    html+=`<div class="sq-phone">${table([matched?L("Read","입력"):L("End","위치"),...alt.map(k=>({fp32:"FP32",ptq:"PTQ",short:"512",c4:"4K",c16:"16K",ptq5:"5b"}[k]))],flip,[sizes.length-1])}<div class="sq-caption">${L("PTQ at 4 bits, QAT by training length, and 5-bit PTQ (5b).","4비트 PTQ와 학습 길이별 QAT, 5비트 PTQ(5b).")}</div></div>`;
    if(matched)html+='<div class="sq-caption">'+L("T = test, V = validation. Each pair predicts the same final 4K after a fresh 16K read or the full stream. The fresh read resets the recurrent state, convolution, position and KV.","T는 시험 자료, V는 검증 자료다. 각 쌍의 16K는 위치와 모든 캐시를 초기화하고 마지막 16K만 읽은 결과다. 긴 조건과 같은 마지막 4K를 채점했다.")+'</div>';
    if(bothQ)html+='<div class="sq-caption">'+L("End pools the final 4K at 256K on test and 255K on validation. Each text contributes equally to the mean loss.","끝은 시험 자료 256K와 검증 자료 255K에서 각각 마지막 4K를 채점해 손실을 같은 비중으로 합쳤다.")+'</div>';
    if(rm)html+='<div class="sq-caption">'+L("Raon reads 256 warmup inputs before both lengths.","Raon은 각 길이에 앞서 입력 256개를 더 읽는다.")+'</div>';
    controls=select("sweep",L("Stream","원문"),[["qwen-pooled",L("Qwen Base · both","Qwen Base · 두 원문")],["qwen","Qwen Base · test"],["qwen-val","Qwen Base · validation"],["qwen-pair",L("Qwen Base · same targets","Qwen Base · 같은 정답 토큰")],["pooled",L("Raon · both","Raon · 두 원문")],["test","Raon · test"],["validation","Raon · validation"],...(experiment.raon_suffix?[["raon-pair",L("Raon · same targets","Raon · 같은 정답 토큰")]]:[])])+select("very",L("Measure","표시"),[["excess",L("Relative to FP32","FP32 대비")],["ppl","PPL"],["ptq",L("Drop vs 4-bit PTQ","4비트 PTQ 대비 감소")],["short",L("Drop vs 512","512 대비 감소")],["c4",L("Drop vs 4K QAT","4K QAT 대비 감소")]])+select("training",L("Training set","학습 묶음"),[["all",L("All","전체")],["after",L("Excluding A","A 제외")],...[...groups].map(c=>[c,c])]);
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
        if(panel.dataset.panel==="6"){
          const model=panel.querySelector("#sq-sweep").value.startsWith("qwen")?q:r;
          const plan=experiment.long_groups[model],training=panel.querySelector("#sq-training");
          for(const opt of training.options)opt.disabled=opt.value==="after"?plan.length<2:opt.value!=="all"&&!plan.includes(opt.value);
          if(training.selectedOptions[0]?.disabled)training.value="all";
        }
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
