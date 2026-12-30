// The embedded numbers are reduced directly from per-seed predictions in audit.py.
const ci = measurements;
const ciState = { group: ci.final ? "five" : "four", tolerance: 1, key: null, model: null, cls: null, category: 1, side: "32", format: "b", reader: false };
const ciFmt = (value, digits = 2) => (value < -0.5 * 10 ** -digits ? "−" : "") +
  (Math.round(Math.abs(value) * 10 ** digits + 1e-8) / 10 ** digits).toFixed(digits);
const ciInt = n => n.toLocaleString("en-US");
const ciSpan = items => items.map(item => "<span>" + item + "</span>").join("");

function ciMount(){
  const gallery = document.querySelector("#ci-photos");
  const panel = document.querySelector("#ci-budget");
  if (!gallery || !panel) return;
  const ko = panel.closest("[lang]").lang === "ko";
  const t = (en,kr) => ko ? kr : en;
  const classes = ko ? ["비행기","승용차","새","고양이","사슴","개","개구리","말","배","트럭"]
                     : ["Airplane","Car","Bird","Cat","Deer","Dog","Frog","Horse","Ship","Truck"];
  const names = ko ? {avg:"평균 CNN",res:"잔차 CNN",dense:"MLP",mix:"Mixer",native:"32 CNN"}
                   : {avg:"Avg CNN",res:"Res CNN",dense:"MLP",mix:"Mixer",native:"32 CNN"};
  const labels = {five:t("All five networks","다섯 모델 전체"),four:t("Four at 12 × 12","12 × 12 네 모델"),
    ...names,native:t("CNN at 32 × 32","32 × 32 CNN")};
  const unit = t(" pp","%p");
  const pp = (x,d=2) => ciFmt(x,d) + unit;
  const pct = x => ciFmt(x) + "%";
  const bytes = x => ciInt(x) + t(" B","바이트");
  const count = n => ciInt(n) + t(" photos","장");
  const wlabel = info => info.width + t(" wide","칸");
  const state = ciState;
  const q = selector => panel.querySelector(selector);
  const category = gallery.querySelector(".ci-category");
  const side = gallery.querySelector(".ci-input");
  const board = gallery.querySelector(".ci-samples");
  category.replaceChildren(...classes.map((name,i) => new Option(name,i)));
  category.value=state.category;
  side.value=state.side;
  function pictures(){
    state.category=Number(category.value);
    state.side=side.value;
    const positions=ci.samples.positions, values=ci.samples.errors[state.side];
    const maximum=Math.ceil(Math.max(...Object.values(values).flat(2)));
    board.innerHTML="<div>"+ciSpan([t("Position","순번"),...positions.map(n=>ciInt(n))])+"</div>";
    for (const k of ["original","s5000","l5000","m5000"]){
      const info=ci.files[k], row=document.createElement("div");
      const title=info?wlabel(info):t("Original","원본");
      const cost=info?ciFmt(info.size/info.n,1):ciInt(3073);
      row.innerHTML="<div><b>"+title+"</b><small>"+cost+" B</small></div>";
      for (const [i,value] of values[k][state.category].entries()){
        const cell=document.createElement("div");
        cell.className="ci-error";
        cell.innerHTML="<b>"+ciFmt(value,1)+"</b><span><i></i></span>";
        cell.querySelector("i").style.width=(100*value/maximum)+"%";
        cell.title=[classes[state.category],title,"#"+positions[i],ciFmt(value,3)].join(" · ");
        row.append(cell);
      }
      board.append(row);
    }
    gallery.querySelector(".ci-scale").textContent=t(
      "Bars share a scale from 0 to "+maximum+" at this resolution.",
      "이 해상도에서 모든 막대의 눈금은 0~"+maximum+"이다.");
  }
  category.onchange=pictures;side.onchange=pictures;
  pictures();

  const group=q(".ci-group"), tol=q(".ci-tol"), enc=q(".ci-format"), source=q(".ci-reader");
  q(".ci-coding").hidden=!ci.compact;
  if(!ci.expanded)enc.querySelector('option[value="all"]')?.remove();
  enc.value=state.format;
  source.checked=state.reader;
  const dataCost=k=>state.format==="b"?ci.files[k].size:ci.compact.sizes[k];
  const readerCost=()=>state.format==="b"?ci.reader:ci.compact.reader;
  const total=k=>dataCost(k)+(state.reader?readerCost():0);
  const expanded=()=>state.format==="all";
  const active=()=>expanded()?ci.expanded:ci;
  const ordered=()=>active().keys.slice().sort((a,b)=>total(a)-total(b));
  const candidates=()=>active().profiles[state.group].results;
  const uniform=k=>ci.files[k].policy==="random" && ci.files[k].n<50000;
  const allowed=ci.final ? ["five","four",...ci.models] : ["four",...ci.models.slice(0,4)];
  group.replaceChildren(...allowed.map(id=>new Option(labels[id],id)));
  tol.replaceChildren(...[0,.25,.5,.75,1,1.5,2,3,4,5].map(x=>new Option(x+unit,x)));
  group.value=state.group;
  tol.value=state.tolerance;
  const networkKeys = () => state.group==="five" ? ci.models : state.group==="four" ? ci.models.slice(0,4) : [state.group];
  const fileDetails = k => {
    const info=ci.files[k];
    return count(info.n)+" · "+wlabel(info) + (uniform(k) ? t(" · random"," · 무작위") : "");
  };

  function rowButton(list,header,vals,attr,id,pressed,act){
    const item = document.createElement("button");
    item.type="button";
    item.dataset[attr]=id;
    item.setAttribute("aria-pressed",String(pressed));
    item.setAttribute("aria-label",vals.map((v,i)=>header[i]+" "+v).join(", "));
    item.innerHTML=ciSpan(vals);
    item.onclick=act;
    list.append(item);
    return item;
  }
  function setPressed(list,attr,selected){
    for(const el of list.querySelectorAll("button")){
      el.setAttribute("aria-pressed",String(el.dataset[attr]===String(selected)));
    }
  }
  function drawMin(metric,idx){
    const choices=candidates();
    const k=ordered().find(id=>choices[id] && choices[id][metric]<=state.tolerance);
    const block=q(".ci-minima").children[idx];
    block.children[1].textContent=k?bytes(total(k)):t("None","통과 없음");
    block.children[2].textContent=k ? count(ci.files[k].n) + " · " + pp(choices[k][metric],3)
        : t("No file measured here","후보 중 없음");
    return k;
  }

  function displayExamples(i){
    state.cls=i;
    const k=state.key,a=state.model;
    const group=ci.examples.cases[k][a][i];
    const n=ci.summary[k][a].n;
    const counts=group.counts;
    setPressed(q(".ci-bands"),"class",i);
    const area=q(".ci-pairs");
    const labels=ko?["최대 감소","중앙값","최대 증가"]:["Largest loss","Median","Largest gain"];
    const explainer=t(
       'Among the 1,000 '+classes[i].toLowerCase()+' photos, the count of correct predictions across '+n+' seeds decreased for '+counts[0]+', stayed equal for '+counts[1]+' and increased for '+counts[2]+'.',
       classes[i]+' 사진 1,000장을 각각 '+n+'번씩 분류했다. 파일로 학습한 뒤 정답 횟수가 줄어든 사진은 '+counts[0]+'장, 같은 사진은 '+counts[1]+'장, 늘어난 사진은 '+counts[2]+'장이었다.');
    area.innerHTML='<div class="ci-note">'+explainer+'</div><div class="ci-pair-grid"></div>';
    const grid=area.querySelector(".ci-pair-grid");
    for(const [j,example] of group.cases.entries()){
      const [idx,original,compressed,lost,won]=example;
      const tile=document.createElement("div");
      const label=classes[i]+" #"+idx;
      tile.innerHTML='<strong>'+labels[j]+'</strong><span>#'+ciInt(Number(idx))+'</span><b>'+original+' → '+compressed+'</b>';
      tile.title=label+t(" · Lost "," · 새로 틀림 ")+lost+t(" · Gained "," · 새로 맞힘 ")+won;
      const tracks=document.createElement("div");
      tracks.className="ci-count-track";
      tracks.setAttribute("aria-hidden","true");
      for (const points of [original,compressed]){
        const bar=document.createElement("i");
        bar.style.width=(points*100/n)+"%";
        tracks.append(bar);
      }
      tile.append(tracks);
      grid.append(tile);
    }
    const note=document.createElement("div");
    note.className="ci-note";
    note.textContent=t(
      'Correct predictions out of '+n+' runs on each photo, originals → file. Gray bars show the original-data counts. Blue bars show the counts after compression. The median is the lower middle change. Ties use the first test position, numbered from 1.',
      '정답 횟수의 변화다. 왼쪽은 원본 학습, 오른쪽은 파일 학습이다. 막대는 위가 원본 학습(회색), 아래가 파일 학습(파란색)이다. 중앙값은 가운데 두 변화 중 작은 값이다. 동점이면 1부터 센 시험 순번이 빠른 사진을 골랐다.');
    area.append(note);
  }

  function compare(preferred=null){
    const k=state.key,a=state.model;
    const g=ci.summary[k][a];
    const panelInfo=q(".ci-breakdown");
    const missing=Math.round(g.baseline_correct_lost*100);
    const gained=Math.round(g.new_correct*100);
    const matches=g.losses.filter(x=>x<=state.tolerance).length;
    const scale=Math.max(1,Math.ceil(Math.max(...g.class_drop.map(Math.abs))));
    let view='<div class="ci-single"><strong>'+ labels[a] + " · "+fileDetails(k)+'</strong></div>';
    view+='<div class="ci-note">'+t(
        'Of 10,000 test images, an average of '+ciInt(missing)+' changed from correct to wrong and '+ciInt(gained)+' from wrong to correct. The two predictions differed on '+pct(g.different)+' of images. Two separate runs on the originals differed on '+pct(g.reference_disagreement)+' on average.',
        '시험 사진 1만 장 중 평균 '+ciInt(missing)+'장은 맞혔다가 틀렸고 '+ciInt(gained)+'장은 틀렸다가 맞혔다. 예측이 달랐던 비율은 '+pct(g.different)+'였다. 원본으로만 두 번 학습해도 평균 '+pct(g.reference_disagreement)+'에서 예측이 달랐다.'
      )+'</div>';
    view+='<div class="ci-axis"><span>← '+t("Gain","상승")+' '+pp(scale,0)+'</span><span>0</span><span>'+t("Loss","하락")+' '+pp(scale,0)+' →</span></div>';
    view+='<div class="ci-bands" role="group" aria-label="'+t("Pick a class","클래스 선택")+'">';
    for(const [i,x] of g.class_drop.entries()){
      const left=50+Math.min(0,x)*50/scale;
      const width=Math.abs(x)*50/scale;
      view+='<button type="button" data-class="'+i+'"><span>'+classes[i]+'</span><span class="ci-track"><span class="'+(x<0?"ci-gain":"")+'" style="left:'+left+'%;width:'+width+'%"></span></span><span>'+pp(x)+'</span></button>';
    }
    view+='</div><div class="ci-note">'+t("Each class has 1,000 test photographs. The overall loss was within "+pp(state.tolerance,2)+" in "+matches+" of "+g.n+" paired runs.",
        "클래스별 시험 사진은 1,000장이다. 전체 정확도 하락폭이 "+pp(state.tolerance)+" 이내인 경우는 짝지은 학습 "+g.n+"번 중 "+matches+"번이었다.")+'</div>';
    view+='<div class="ci-more">'+t("Select a class to compare correct predictions on individual test items.","클래스를 누르면 각 시험 사진의 정답 횟수를 비교할 수 있다.")+'</div><div class="ci-pairs" aria-live="polite"></div>';
    panelInfo.innerHTML=view;
    for(const el of panelInfo.querySelectorAll(".ci-bands button")){
      el.onclick=()=>displayExamples(Number(el.dataset.class));
    }
    displayExamples(preferred===null?g.class_drop.indexOf(Math.max(...g.class_drop)):preferred);
  }
  function selectModel(a,preferred=null){
    state.model=a;
    setPressed(q(".ci-rows"),"model",a);
    compare(preferred);
  }
  function selectFile(k){
    state.key=k;
    setPressed(q(".ci-lines"),"file",k);
    const info=ci.files[k], stats=candidates()[k];
    const path=k+(state.format==="b"?".c10":".c10c");
    const link="<span>"+path+"</span>";
    const ratio=ciFmt(ci.original/total(k),1);
    const n=ciFmt(total(k)*8/50000,2);
    const cost=state.reader?t("Data ","파일 ")+bytes(dataCost(k))+" + "+t("source ","복원기 ")+bytes(readerCost()):
      t("With the decoder source, ","복원기 소스 포함 ")+bytes(dataCost(k)+readerCost());
    q(".ci-picked").innerHTML='<div class="ci-selected"><strong>'+fileDetails(k)+' · '+bytes(total(k))+'</strong>'+link+'</div>'+
      '<small>'+t("The raw training records are "+ratio+"× as large. This file costs "+n+" bits per original photo.",
      "원본 학습 기록의 1/"+ratio+" 크기다. 원본 5만 장을 기준으로 장당 "+n+"비트다.")+' '+cost+'.</small>';
    const rows=q(".ci-rows");
    const header=ko?["모델","원본 %","파일 %","하락 %p","상한 %p"]:["Model","Raw %","File %","Loss pp","Limit pp"];
    rows.innerHTML="<div>"+ciSpan(header)+"</div>";
    for(const a of networkKeys()){
      const d=ci.summary[k][a];
      const cells=[names[a],ciFmt(d.reference??ci.summary.full[a].accuracy),ciFmt(d.accuracy),ciFmt(d.loss,3),ciFmt(expanded()?d.combined:d.upper,3)];
      rowButton(rows,header,cells,"model",a,a===state.model,()=>{selectModel(a);q(".ci-deep").open=true;});
    }
    selectModel(stats.model);
  }
  function draw(restore){
    state.group=group.value;state.tolerance=Number(tol.value);state.format=enc.value;state.reader=source.checked;
    const results=candidates();
    const observed=drawMin("loss",0);
    const upper=drawMin("upper",1);
    const fallback=ordered().filter(k=>results[k]).reduce((k,id)=>results[k].upper<=results[id].upper?k:id);
    const selected=(restore && results[state.key])?state.key:(upper||observed||fallback);
    const old=state.model,prevClass=state.cls;
    q(".ci-scope").textContent = expanded() ?
      t("Exploratory comparison of 19 files. Each uses its own matched original-data runs. The limits allow for 19 files.",
        "탐색적 비교다. 파일마다 같은 시드로 학습한 원본을 기준으로 삼았다. 상한은 19개를 비교한 점을 반영한다.") : state.group==="five" ?
      t("The limit covers the largest mean drop across five networks, allowing for selection among 13 files.",
        "다섯 모델 중 가장 큰 평균 하락폭에 대해 파일 13개를 비교한 점까지 반영한 상한이다.") :
      t("This subset is an exploratory check. Its limits use the same adjustment across files.",
        "모델을 일부만 고른 결과는 참고용이다. 파일 수에 대한 보정은 그대로 뒀다.");
    const header=ko?["사진 수","계수 폭","바이트","하락 %p","상한 %p"," "]:["Photos","Width","Bytes","Loss pp","Limit pp"," "];
    const list=q(".ci-lines");
    list.innerHTML="<div>"+ciSpan(header)+"</div>";
    for(const k of ordered()) {
      const g=results[k],info=ci.files[k];
      if(!g) continue;
      const pass=g.upper<=state.tolerance,partial=g.loss<=state.tolerance;
      const label=uniform(k)?t("R · ","무작위 ")+info.width:info.width;
      const cells=[ciInt(info.n),label,ciInt(total(k)),ciFmt(g.loss,3),ciFmt(g.upper,3),pass?"✓":partial?"○":"–"];
      const b=rowButton(list,header,cells,"file",k,k===selected,()=>selectFile(k));
      if(pass)b.lastElementChild.classList.add("ci-pass");
      if(uniform(k))b.title=t("Uniformly sampled, width ","무작위 표본, 계수 폭 ")+info.width;
    }
    selectFile(selected);
    if(restore && networkKeys().includes(old))selectModel(old,prevClass);
  }
  group.onchange=()=>draw(false);
  tol.onchange=()=>draw(false);
  enc.onchange=()=>draw(expanded()===(enc.value==="all"));
  source.onchange=()=>draw(true);
  draw(true);
  if(ci.expanded)for(const anchor of document.querySelectorAll("a.ci-replay")){
    anchor.onclick=e=>{
      e.preventDefault();
      group.value="five";tol.value="1";enc.value="all";source.checked=false;draw(false);
      const metric=anchor.classList.contains("ci-mean")?"loss":"upper";
      const k=ordered().find(id=>candidates()[id][metric]<=1);
      if(!k)return;
      selectFile(k);
      q(".ci-deep").open=true;
      const button=q('.ci-lines [aria-pressed="true"]');
      button.focus({preventScroll:true});button.scrollIntoView({block:"center"});
    };
  }
  const frog=document.querySelector(".ci-frog");
  if(frog)frog.onclick=e=>{
    e.preventDefault();
    group.value="four";tol.value="1";enc.value="b";source.checked=false;draw(false);
    selectFile("s5000");
    selectModel("mix",6);
    q(".ci-deep").open=true;
    const focus=q('button[data-class="6"]');
    focus.focus({preventScroll:true});
    focus.scrollIntoView({block:"center"});
  };
}
document.addEventListener("experiment-language",ciMount);
ciMount();
