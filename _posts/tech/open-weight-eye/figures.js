/* Shared renderer for the initial HTML, the two active editions and the SVG download. */
(function () {
"use strict";
function reader(D, lang, shared) {
  const S = shared || {
    matched: {key:"p040", foil:"side", model:"q4", reversed:false, raw:false, full:false},
    transfer:{key:"p040", foil:"side", reversed:false, criterion:"ride", weights:true, delta:false, cell:"up"},
    scale:{region:"spokes"},
    vision:{key:"p001", attention:"q4", blocks:"q4"},
    halves:{id:430963, criterion:"prefer", reversed:false, weights:true},
    pick: {id:430963, answer:null, reversed:false, group:"all", model:"q4"},
    words: {id:430497, reversed:false, model:"q4"},
    length: {id:430507, layout:0},
    cutoff: {index:5},
    criteria: {id:430963, part:"all", reversed:false, model:"q4"},
    maps: {target:"430963-B", cell:4, layout:"mean"},
    donors: {mode:"pixel", source:"low", k:1}
  };
  const ko=lang==="ko", T=(en,kr)=>ko?kr:en;
  const h = v=>String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")
                         .replaceAll('"',"&quot;").replaceAll("'","&#39;");
  const fixed=(n,d=1)=>n==null?"—":Number(n).toFixed(d).replace("-","−");
  const percent=n=>n==null?"—":fixed(n)+"%";
  const icon=(n)=>n===1?"A":n===-1?"B":"—";
  const side=(x)=>x===1?"Left":x===-1?"Right":"—";
  const nameOf=(r,k)=>k==="A"?r.a:r.b;
  const row=id=>D.rows.find(r=>r.id===Number(id));
  const src=key=>"data:image/webp;base64,"+D.images[key];
  const idOf=w=>w.id+"-"+w.letter;
  const place=i=>T(["Top left","Top center","Top right","Middle left","Center","Middle right","Bottom left","Bottom center","Bottom right"],
                   ["왼쪽 위","가운데 위","오른쪽 위","왼쪽 가운데","중앙","오른쪽 가운데","왼쪽 아래","가운데 아래","오른쪽 아래"])[i];
  const tags={prefer:T("Preference","선호"),beauty:T("Beauty","미적 매력"),alignment:T("Prompt fit","요청 충실도")};
  const criteriaLabels={all:T("All conflicts","승자가 다른 전체"),same:T("Same work","같은 작품"),both:T("Both matched","둘 다 일치"),
                         reverse:T("Reversed","두 기준 반대"),unstable:T("Order or unclear","순서 영향 또는 불명")};
  const sections={matched:T("Same pixels, four questions","그림은 그대로 두고 질문 네 가지"),
    transfer:T("Four questions on one input","한 입력에 질문 네 가지"),
    halves:T("Choice and attention","선택과 어텐션"),
    scale:T("Same dimensions, different answers","같은 크기에서 달라진 답"),
    pick:T("Which drawing do you prefer?","둘 중 어느 그림이 더 좋은가?"),
    words:T("One pair, three questions","같은 그림에 질문 세 가지"),length:T("What Gemma actually said","Gemma의 실제 답변"),
    cutoff:T("How many pairs survive the cutoff?","기준을 높이면 몇 쌍이 남을까?"),criteria:T("Where the two votes diverge","선호와 요청 충실도가 엇갈린 쌍"),
    maps:T("One drawing, three measurements","한 그림에서 측정한 세 가지 값"),donors:T("Whose attention map?","어느 그림의 지도를 쓸까?")};
  const entries=Object.entries;
  function btn(code, text, active, label, extra=""){
    return `<button type="button" data-do="${h(code)}"${active==null?"":' aria-pressed="'+active+'"'}${label?' aria-label="'+h(label)+'"':""} ${extra}>${text}</button>`;
  }
  function select(k, options, active, title, cls=""){
    return `<select class="pa-control ${cls}" data-field="${k}" aria-label="${h(title)}">${options.map(([a,b])=>
      `<option value="${h(a)}"${String(a)===String(active)?" selected":""}>${h(b)}</option>`).join("")}</select>`;
  }
  const bar=(...cells)=>'<div class="pa-bar">'+cells.join("")+'</div>';
  const hint=s=>'<div class="pa-hint">'+s+'</div>';
  const headline=(title,kicker)=>`<div class="pa-head"><strong>${title}</strong><span>${kicker}</span></div>`;
  const nav=(list,id,caption)=>bar(btn("prev","←",null,T("Previous pair","이전 쌍")),
    select("id",list.map(r=>[r.id,"#"+r.id]),id,caption), btn("next","→",null,T("Next pair","다음 쌍")),
    '<span class="pa-n">'+(list.findIndex(r=>r.id===id)+1)+" / "+list.length+'</span>');
  function swap(s) {
    return btn("swap",T("Swap sides","좌우 바꾸기"),s.reversed,null,'class="pa-control"');
  }
  const modelChoice=s=>select("model",entries(D.names),s.model,T("Model","모델"));
  const lead=(s,arr)=>arr[s.reversed?1:0];
  function artHTML(key, caption){
    return `<div class="pa-art"><img alt="${h(caption)}" width="344" height="344" src="${src(key)}"></div>`;
  }
  function pictures(r,s,pick=false){
    const keys=s.reversed?["B","A"]:["A","B"];
    return `<div class="pa-pair">${keys.map((k,i)=>{
      const caption=T("Drawing ","그림 ")+k+" · #"+r.id;
      const label=`<span class="pa-art-label"><b>${k}</b> ${i===0?T("Left","왼쪽"):T("Right","오른쪽")}${pick?
        (s.answer===k?" · "+T("Your pick","내 선택"):s.answer===null?" · "+T("Pick","고르기"):""):""}</span>`;
      let content=artHTML(nameOf(r,k),caption)+label;
      return pick?btn("vote-"+k,content,s.answer===k,T("Choose ","선택 ")+k,'class="pa-choice"'):'<div class="pa-plain">'+content+'</div>';
    }).join("")}</div>`;
  }
  function human(r,q){
    let [v,leader]=q==="prefer"?[r.v,r.p]:q==="alignment"?[r.f,r.t]:[null,0];
    if (!v) return "—";
    return `<b>${icon(leader)}</b> <span class="pa-raw">${v[0]} – ${v[1]}</span>`;
  }
  function matrix(r,s,qs,showLog=false){
    const answers=r.m[s.model];
    return `<div class="pa-matrix" role="table" aria-label="${h(D.names[s.model])}">
    <div class="pa-line pa-th" role="row"><span role="columnheader">${T("Question","질문")}</span><span role="columnheader">${T("Vote","투표")} <small>A – B</small></span>${["AB","BA"].map((o,i)=>`<span role="columnheader" class="${i===+s.reversed?"pa-now":""}">${o}</span>`).join("")}<span role="columnheader">${T("Kept","유지")}</span></div>
    ${qs.map(q=>{
       const raw=answers[q]; if(!raw)return "";
       const a=raw[0][0],b=-raw[1][0];
       return `<div class="pa-line" role="row"><span role="rowheader">${tags[q]}</span><span role="cell">${human(r,q)}</span>
       ${raw.map(([v],i)=>`<span role="cell" class="${i===+s.reversed?"pa-now":""}">${side(v)}</span>`).join("")}
       <b role="cell">${a===b&&a?icon(a):!a||!b?"?":"×"}</b></div>`;
    }).join("")}</div>${hint(T("Vote shows the weighted winner and raw A–B counts. Highlight follows the layout. × changed work, ? unclear, — no vote.",
    "투표는 가중 승자와 실제 A–B 표 수다. 현재 배치 열을 강조했다. ×는 작품 변경, ?는 판독 불가, —는 투표 없음."))}
    ${showLog?`<div class="pa-log">${qs.filter(q=>answers[q]).map(q=>`<div><span>${tags[q]}</span> <samp>${h(lead(s,answers[q])[1])||"∅"}</samp></div>`).join("")}</div>`:""}`;
  }
  function pickRows(s){
    return D.rows.filter(r=>s.group==="all"||r.group===s.group||s.group==="seven"&&r.group==="different"&&r.f.includes(0)&&r.v.includes(0));
  }
  function pick(s){
    const r=row(s.id),list=pickRows(s);
    return headline(sections.pick,"#"+r.id)+pictures(r,s,true)+
      (s.answer===null?bar(btn("reveal",T("Reveal votes and answers","선택 없이 결과 보기")),swap(s)):
        bar(modelChoice(s),swap(s),btn("clear",T("Hide results","결과 가리기")))+matrix(r,s,["prefer","beauty","alignment"],true))+
      `<div class="pa-foot pa-control">${nav(list,s.id,T("Pair","비교 쌍"))}${select("group",[
        ["all",T("All 775","전체 775쌍")],["different",T("Different winners · 131","승자 다름 · 131쌍")],["same",T("Same winner · 249","승자 같음 · 249쌍")],
        ["seven",T("Unanimous, opposite · 7","둘 다 만장일치, 승자 다름 · 7쌍")]],s.group,T("Subset","표본"))}</div>`+
      hint(T("Choose either drawing to see the recorded votes. Nothing is saved or sent. The article follows #430963.",
             "그림을 고르면 기록된 투표와 답이 보인다. 선택은 저장하거나 전송하지 않는다. 본문은 #430963을 따라간다."));
  }
  function words(s){
    const r=row(s.id);
    return headline(sections.words,"#"+r.id)+pictures(r,s)+
      bar(...[430497,430963,430771].map(k=>btn("id-"+k,"#"+k,s.id===k)),swap(s),modelChoice(s))+
      matrix(r,s,["prefer","beauty","alignment"],true)+
      (s.model==="q4"?hint(T("First-step lead toward each answer, in nats","응답한 방향에서 본 첫 토큰 점수 차이(nat)")+
      " · "+[0,1].map(i=>(i?"BA ":"AB ")+tags.prefer+" "+fixed(r.gaps[i],2)+" / "+tags.beauty+" "+fixed(r.gaps[2+i],2)).join(" · ")):"");
  }
  function length(s){
    const r=D.lengths.find(x=>x.id===s.id), i=s.layout, cue=r.cues[i];
    return headline(sections.length, "Gemma 4 E4B")+nav(D.lengths,s.id,T("Pair","비교 쌍"))+
      bar(btn("layout-0","AB",i===0),btn("layout-1","BA",i===1))+
      ["beauty","more","brief"].map((k,j)=>{
        const [v,text]=r[k][i],label=[T("8 tokens","8토큰"),T("256 tokens","256토큰"),T("One word · 8 tokens","한 단어 · 8토큰")][j];
        return `<div class="pa-talk"><div><b>${label}</b> · ${v?side(v):T("Unclear to parser","자동 판독 불가")}</div><samp tabindex="0">${h(text)}</samp></div>`;
      }).join("")+hint((cue[0]?T("Commitment phrase","선택을 나타내는 표현")+" · “"+h(cue[1])+"”":T("No phrase detected","검색된 결론 표현 없음")));
  }
  function cutoff(s) {
    const c=D.cuts[s.index], data=c.all;
    const groups={all:T("All","전체"),same:T("Same winner","승자 같음"),different:T("Different winners","승자 다름"),missing:T("No fit vote","충실도 투표 없음")};
    const cap=c.cut==null?T("Four answers agree","네 답만 일치"):c.cut.toFixed(1)+" nat";
    return headline(sections.cutoff,cap)+
      `<div class="pa-range pa-control"><span>${T("No cutoff","제한 없음")}</span>
      <input type="range" data-field="index" aria-label="${T("Minimum score lead","최소 점수 차이")}" min="0" max="9" step="1" value="${s.index}" aria-valuetext="${h(cap)}"><span>4 nat</span></div>`+
      bar(btn("cut-0",T("Four agree","네 답 일치"),s.index===0),btn("cut-1","0 nat",s.index===1),btn("cut-5","2 nat",s.index===5),btn("cut-9","4 nat",s.index===9))+
      `<div class="pa-tracktable"><div class="pa-track pa-th"><span>${T("Vote groups","투표 결과")}</span><span>${T("Kept","채택")}</span><span>${T("Matched among kept","채택한 쌍 중 선호와 일치")}</span></div>${entries(groups).map(([g,name])=>{
        const p=c[g];return `<div class="pa-track"><span>${name}</span><span>${p.kept}/${p.n}</span><div><span class="pa-spread"><b>${p.matches}/${p.kept}</b> <b>${percent(p.agreement)}</b></span><i><i style="width:${p.agreement}%"></i></i></div></div>`;
      }).join("")}</div>`+
      `<div class="pa-read" role="status">${T("Kept","전체 중 채택")} <b>${percent(data.coverage)}</b> · ${T("V2.5 on those pairs","같은 쌍에서 V2.5 일치")} <b>${data.specialist}/${data.kept} (${percent(data.specialist_agreement)})</b></div>`+
      hint(T("All rows require four identical choices. The bar measures preference agreement within that row. Grouping uses the two human votes.",
             "모든 행에서 네 답이 같은 쌍만 남긴다. 막대는 그중 사람의 선호와 일치한 비율이다. 집단은 사람의 두 투표로 나눴다."))+
      bar(btn("export-sweep",T("Download counts · CSV","집계표 받기 · CSV")));
  }
  function criterionRows(s){return D.rows.filter(r=>r.criterion&&(s.part==="all"||r.criterion===s.part))}
  function criteria(s){
    const r=row(s.id),list=criterionRows(s);
    return headline(sections.criteria, "Qwen3-VL-4B")+
       bar(select("part",entries(criteriaLabels).map(([k,v])=>[k,v+" · "+criterionRows({part:k}).length]),s.part,T("Outcome","결과")),
         btn("id-430963","#430963",s.id===430963),btn("id-430497","#430497",s.id===430497))+
       pictures(r,s)+bar(swap(s),`<b>${criteriaLabels[r.criterion]}</b>`)+
       matrix(r,s,["prefer","alignment"])+nav(list,s.id,T("Pair","비교 쌍"));
  }

  const orderWorks=D.effects.slice().sort((a,b)=>a.id-b.id||a.letter.localeCompare(b.letter));
  const metricNames={a:T("Attention","어텐션"),pixel:T("Mask pixels","입력 가림"),key:T("Block keys","키 차단")};
  const measureText=(k,v,avg=true)=>k==="a"?percent(100*v):(avg?"":v>0?"+":"")+fixed(v,2);
  const avgCell=(w,k,i)=>measureText(k,w.avg[k][i]);
  const target=()=>orderWorks.find(x=>idOf(x)===S.maps.target);
  const cellStyle=i=>"left:"+(i%3*400/11)+"%;top:"+(Math.floor(i/3)*400/11)+"%";
  function mapGrid(w,s,k){
    const vals=s.layout==="mean"?w.avg[k]:w.views[s.layout][k];
    const max=Math.max(...vals.map(Math.abs)), peak=vals.findIndex(v=>Math.abs(v)===max);
    const name=metricNames[k];
    return `<div class="pa-map"><strong>${name}</strong><div class="pa-plane">
      ${artHTML(w.art,"#"+idOf(w)+" · "+name)}
      ${vals.map((v,i)=>{
        const label=measureText(k,v,s.layout==="mean");
        return btn("cell-"+i,'<span>'+label+'</span>',s.cell===i,name+" · "+place(i)+" · "+label+(peak===i?" · "+T("maximum","최대"):""),
          `class="pa-cell ${peak===i?"pa-max":""}" style="${cellStyle(i)}" data-cell-map="${k}"`)
      }).join("")}</div><span class="pa-maxname">${T("Peak","최대")} · ${place(peak)}</span></div>`;
  }
  function maps(s){
    const w=target(),r=row(w.id), i=s.cell;
    const card=(k)=>`<div class="pa-mapnum"><span>${metricNames[k]}</span> <b>${avgCell(w,k,i)}${k==="a"?"":" nat"}</b></div>`;
    const choice=layout=>{
      let t=r.m.q4.beauty[layout==="AB"?0:1][0];
      return icon(t*(layout==="AB"?1:-1));
    };
    const detail=layout=>{
      const d=w.views[layout], picked=choice(layout), sign=d.half===0?1:-1, base=d.start*sign;
      const trace=k=>{
        const score=base+d[k][i], next=d[k+"_flip"][i]?(picked==="A"?"B":"A"):picked;
        return `<span>${fixed(score,2)} · <b>${next}</b></span>`;
      };
      return `<div class="pa-trace"><span>${layout}</span><span>${fixed(base,2)} · <b>${picked}</b></span>${trace("pixel")}${trace("key")}</div>`;
    };
    return headline(sections.maps,"#"+idOf(w))+
      bar(select("target",orderWorks.map(w=>[idOf(w),"#"+idOf(w)]),s.target,T("Drawing","그림")),
          ...["430963-B","430963-A","431598-B"].map(k=>btn("target-"+k,"#"+k,k===s.target)))+
      `<div class="pa-duo">${["A","B"].map(k=>`<div class="${k===w.letter?"pa-focus":""}">${artHTML(nameOf(r,k),"#"+r.id+" "+k)}<span>${k}${k===w.letter?" · "+T("Tested","개입"):""}</span></div>`).join("")}
        <div><b>${T("Beauty picks","매력 질문의 선택")}</b><br>AB → ${choice("AB")} · BA → ${choice("BA")}<br>${T("Human preference","사람의 선호")} → ${icon(r.p)}</div></div>`+
      bar(...["mean","AB","BA"].map(k=>btn("map-"+k,k==="mean"?T("Both layouts","두 배치 평균"):k,k===s.layout)))+
      hint(s.layout==="mean"?T("Attention is a share of the whole panel. Effects are mean absolute changes in nats. Solid frames mark maxima. Select a square to follow it across views.",
        "어텐션은 두 그림을 합친 비중이다. 변화량은 절댓값 평균(nat)이다. 실선으로 강조한 칸이 최대다. 한 칸을 누르면 세 지도에서 같은 위치를 짚는다."):
        T("Signed effect in nats. Positive means moving toward this drawing. Outlines mark the largest absolute changes.",
          "부호를 붙인 변화량(nat)이다. 양수면 이 그림 쪽으로 움직였다. 실선으로 절대 변화가 가장 큰 칸을 표시했다."))+
      `<div class="pa-maps">${Object.keys(metricNames).map(k=>mapGrid(w,s,k)).join("")}</div>
       <div class="pa-read" role="status"><b>${place(i)}</b> · ${T("Two-layout means","두 배치 평균")}<div class="pa-nums">${["a","pixel","key"].map(card).join("")}</div></div>
       <div class="pa-traces"><div class="pa-trace pa-th"><span>${T("Order","배치")}</span><span>${T("Original","원래 값")}</span><span>${T("Masked","가림 후")}</span><span>${T("Keys blocked","차단 후")}</span></div>
       ${detail("AB")}${detail("BA")}</div>`+
      hint(T("Scores in nats favor "+w.letter+" when positive. The letter next to each score is the actual first-token choice.",
             "점수(nat)가 양수면 "+w.letter+" 쪽이 우세하다. 점수 옆 글자는 첫 토큰으로 실제 고른 그림이다."))+
      bar(btn("vector",T("Save mean maps · SVG","평균 지도 저장 · SVG")),btn("export-grid",T("9 squares · CSV","9칸 수치 · CSV")));
  }
  function donors(s){
    const result=D.locations.find(t=>t.mode===s.mode&&t.source===s.source&&t.k===s.k);
    const compare=(label,v,n,pct)=>`<div class="pa-baserow"><span>${label}</span><div><i><i style="width:${pct}%"></i></i><small>${v.toLocaleString("en-US")} / ${n.toLocaleString("en-US")}</small></div><b>${percent(pct)}</b></div>`;
    const avg=fixed(result.equivalent,2).replace(/\.?0+$/,"");
    return headline(sections.donors,"k = "+s.k)+
      bar(btn("mode-pixel",metricNames.pixel,s.mode==="pixel"),btn("mode-key",metricNames.key,s.mode==="key"),
         select("source",[["low",T("Lowest first","낮은 순")],["high",T("Highest first","높은 순")]],s.source,T("Attention order","어텐션 순서")))+
      `<div class="pa-range pa-control"><span>1</span><input type="range" value="${s.k}" data-field="k" min="1" max="9" step="1" aria-label="${T("Squares inspected","확인한 칸 수")}"><span>9</span></div>
       <div class="pa-bases">${compare(T("Own map","자기 지도"),result.own,82,result.own_pct)}
       ${compare(T("Borrowed","다른 지도"),result.other,6560,result.other_pct)}</div>
       <div class="pa-read" role="status">${T("Hits per 82 drawings","그림 82장당 맞힌 수")} · <b>${result.own}</b> ${T("own","자기 지도")} / <b>${avg}</b> ${T("borrowed","다른 지도")}</div>`+
       hint(T("A hit includes the square with the largest absolute change. Each of the 82 targets is paired with every map from the other 40 pairs.",
       "고른 칸에 절대 변화가 가장 큰 위치가 있으면 맞힌 것으로 센다. 82장 각각에 다른 40쌍의 지도를 한 장씩 대입했다."))+
       bar(btn("default",T("Reset","처음으로")),btn("export-donors",T("All comparisons · CSV","전체 비교 · CSV")));
  }

  function matched(s) {
    const keys=Object.keys(D.sheets).filter(a=>D.matched.some(x=>x.key===a));
    const rec=D.matched.find(x=>x.key===s.key&&x.foil===s.foil);
    const qnames={ride:T("Riding","탑승"), apart:T("Separated","분리"), prefer:tags.prefer, beauty:tags.beauty};
    const ms=rec.m[s.model], show=s.reversed?1:0;
    const states={A:"A",B:"B",L:T("Always left","항상 왼쪽"),R:T("Always right","항상 오른쪽"),"?":T("Unclear","판독 불가")};
    const form=rec.foil==="side"?T("Beside","옆으로 분리"):T("Above","위로 분리");
    function tile(letter,index) {
      const inset=s.full?0:D.margins[rec.key][s.foil], tall=448-inset;
      const slice=letter==="A"?0:rec.foil==="side"?1:2;
      const alt=letter==="A"?T("Bird on bicycle","자전거 위의 새"):
        rec.foil==="side"?T("Bird beside bicycle","자전거 옆의 새"):T("Bird above bicycle","자전거에서 위로 떨어진 새");
      return `<div><div class="eye-slice" style="aspect-ratio:512/${tall}"><img alt="${h(rec.key+" · "+alt)}" width="512" height="1344"
        src="data:image/webp;base64,${D.sheets[rec.key]}" style="top:-${(slice*448+inset)/tall*100}%"></div>
        <div class="eye-label"><b>${letter}</b> · ${index?T("Right","오른쪽"):T("Left","왼쪽")}</div></div>`;
    }
    const labels=s.reversed?["B","A"]:["A","B"];
    const modelOpts=entries(D.names).filter(([k])=>k in rec.m);
    return headline(sections.matched,rec.key+" · "+form)+
      bar(btn("step-back","←",null,T("Previous source","이전 원본")),
        select("key",keys.map(k=>[k,k]),s.key,T("Source drawing","원본 그림")),
        btn("step-forward","→",null,T("Next source","다음 원본")),
        btn("foil-side",T("Beside","옆으로"),s.foil==="side"),btn("foil-above",T("Above","위로"),s.foil==="above"),
        swap(s),btn("full",T("Full margins","원래 여백"),s.full),select("model",modelOpts,s.model,T("Model","모델")))+
      `<div class="eye-pair">${labels.map(tile).join("")}</div>
      <div class="pa-matrix" role="table" aria-label="${h(D.names[s.model])}">
        <div class="pa-line eye-answers pa-th" role="row">
        <span role="columnheader">${T("Question","질문")}</span>
        <span role="columnheader" class="${show?"":"pa-now"}">AB</span><span role="columnheader" class="${show?"pa-now":""}">BA</span>
        <span role="columnheader">${T("Across orders","두 배치 비교")}</span>
        <span role="columnheader">${T("Same work","같은 그림")}<small>${D.matched.length}${T(" pairs","쌍 중")}</small></span></div>
        ${entries(qnames).map(([q,label])=>{
          const [state,ab,ba]=ms[q];
          const total=D.totals.find(t=>t.model===s.model&&t.prompt===q);
          return `<div class="pa-line eye-answers" role="row"><span role="rowheader">${label}</span>
            <span role="cell" class="${show?"":"pa-now"}">${dir(ab)}</span><span role="cell" class="${show?"pa-now":""}">${dir(ba)}</span>
            <b role="cell">${states[state]}</b><span role="cell">${total.same_image}/${D.matched.length}</span></div>`;
        }).join("")}
      </div>`+
      hint(T("A shows the ride. B separates the bird and bike. The shaded column follows the display. The last column counts stable choices over both displacements. Full margins restores the blank rows above both pictures.",
        "A에서는 새가 자전거에 올라타고 B에서는 둘이 떨어져 있다. 현재 배치 열을 강조했다. 끝 열은 두 분리 방향을 합친 결과다. ‘원래 여백’을 누르면 접어 둔 위쪽 흰 여백도 보인다."))+
      bar(btn("verbatim",T("Prompts and replies","질문과 원문 응답"),s.raw),btn("export-match",T("All replies · CSV","전체 답변 · CSV")))+
      (s.raw?`<div class="eye-original">${entries(qnames).map(([q,label])=>`<div class="pa-talk"><b>${label}</b> · ${h(D.prompts[q])}
        <samp lang="en">AB   ${h(ms[q][1])||"∅"}<br>BA   ${h(ms[q][2])||"∅"}</samp></div>`).join("")}</div>`:"");
  }
  function dir(text) {
    const words=new Set(text.toLowerCase().match(/\b(?:left|right)\b/g));
    return words.size!==1?"?":words.has("left")?"Left":"Right";
  }
  function scale(s) {
    const areas={spokes:[707,405,T("Spokes","바퀴살")],foot:[252,463,T("Foot","발")],bill:[783,185,T("Bill","부리")]};
    const [x,y,part]=areas[s.region], width=128,height=64;
    function tile(k) {
      const d=D.resolution[k], label=k==="1024"?T("Direct · 1,024 px","직접 렌더링 · 1,024 px"):T("Repeat pixels · 512 × 2","픽셀 복제 · 512 × 2");
      const src="data:image/webp;base64,"+d.image;
      return `<div class="eye-res"><b>${label}</b>
        <div class="eye-full"><img alt="${h(label)}" src="${src}" width="1024" height="768">
          <i style="left:${100*x/1024}%;top:${100*y/768}%;width:${100*width/1024}%;height:${100*height/768}%"></i></div>
        <div class="eye-detail"><img src="${src}" alt="${h(part)}" width="1024" height="768"
          style="width:${1024/width*100}%;left:-${x/width*100}%;top:-${y/height*100}%"></div>
        <div class="eye-response"><samp>${h(d.mlx)}</samp><span>MLX</span></div>
        <div class="eye-response"><samp>${h(d.cpu)}</samp><span>CPU · FP32</span></div></div>`;
    }
    return headline(sections.scale,"p040 · Qwen3.5-0.8B")+
      bar(...entries(areas).map(([k,a])=>btn("region-"+k,a[2],k===s.region)))+
      `<div class="eye-res-grid">${tile("1024")}${tile("doubled")}</div>`+
      hint(T("The same 128 × 64 pixel window appears below both renders. The model saw each full 1,024 × 768 image separately, without the blue outline.",
        "두 그림에서 같은 위치의 128 × 64픽셀을 아래에 확대했다. 모델에는 파란 테두리 없이 1,024 × 768픽셀 그림을 한 장씩 제시했다."));
  }
  // Two full prompts on exactly the same ordered display. Color uses the
  // same image-relative scale across prompts, both halves and layouts.
  function transfer(s,asTable=false) {
    const keys=Object.keys(D.transfer);
    const code=s.reversed?"BA":"AB";
    const data=D.transfer[s.key][s.foil][code];
    const prompts={ride:T("Riding","탑승"), apart:T("Separated","분리"),prefer:tags.prefer, beauty:tags.beauty};
    const [first,second]=s.criterion==="ride"?["ride","apart"]:["prefer","beauty"];
    const source=D.sheets[s.key];
    const image=letter=>{
      const slice=letter==="A"?0:s.foil==="side"?1:2;
      const alt=letter==="A"?T("Bird on bicycle","자전거 위의 새"):
        s.foil==="side"?T("Bird beside bicycle","자전거 옆의 새"):T("Bird above bicycle","자전거에서 위로 떨어진 새");
      return `<div class="eye-slice"><img alt="${h(s.key+" · "+letter+" · "+alt)}" width="512" height="1344"
        src="data:image/webp;base64,${source}" style="top:-${slice*100}%"></div>`;
    };
    const decode=map=>{
      const bytes=atob(map), values=[];
      for(let j=0;j<bytes.length;j+=3)
        values.push((bytes.charCodeAt(j)+(bytes.charCodeAt(j+1)<<8)+(bytes.charCodeAt(j+2)<<16))/100000);
      return values;
    };
    if(asTable){
      const cols=Object.fromEntries(entries(data).map(([k,d])=>[k,decode(d.heat)]));
      return Array.from({length:448},(_,i)=>({
        model:"Qwen3-VL-4B",source:s.key,displacement:s.foil,order:code,
        row:Math.floor(i/32)+1,column:i%32+1,picture:code[i%32<16?0:1],
        riding_percent:cols.ride[i].toFixed(5),separation_percent:cols.apart[i].toFixed(5),
        preference_percent:cols.prefer[i].toFixed(5),beauty_percent:cols.beauty[i].toFixed(5),
        separation_minus_riding_pp:(cols.apart[i]-cols.ride[i]).toFixed(5),
        beauty_minus_preference_pp:(cols.beauty[i]-cols.prefer[i]).toFixed(5)
      }));
    }
    const heat=(map,peak)=>{
      if(!s.weights)return "";
      const values=decode(map);
      let boxes="";
      for(let j=0;j<values.length;j++){
        const a=.86*Math.min(1,Math.log1p(values[j]*4.48)/Math.log(9));
        boxes+=`<rect x="${j%32}" y="${Math.floor(j/32)}" width="1" height="1" opacity="${a.toFixed(4)}"/>`;
      }
      const [r,c]=peak;
      const box=`M${c-.94} ${r-.94}h.88v.88h-.88z`;
      return `<svg viewBox="0 0 32 14" fill="#29549b" aria-hidden="true"><g shape-rendering="crispEdges">${boxes}</g>
        <path d="${box}" stroke="white" stroke-width=".21" fill="none"/>
        <path d="${box}" stroke="#131215" stroke-width=".11" fill="none"/></svg>`;
    };
    function deltaGrid() {
      const toggle=btn("delta",T("Inspect changes","변화량 보기"),s.delta);
      const csv=btn("export-grids",T("Four maps · CSV","지도 네 장 · CSV"));
      if(!s.delta)return bar(toggle,csv);
      const a=decode(data[first].heat), b=decode(data[second].heat);
      const change=b.map((v,i)=>v-a[i]);
      const up=change.indexOf(Math.max(...change)), down=change.indexOf(Math.min(...change));
      const ix=s.cell==="up"?up:s.cell==="down"?down:s.cell;
      const x=ix%32, y=Math.floor(ix/32), letter=code[x<16?0:1];
      const dp=change[ix];
      const signed=(Math.abs(dp)<.0005?"":dp<0?"−":"+")+Math.abs(dp).toFixed(3);
      const region=T("Row "+(y+1)+", column "+(x+1), (y+1)+"행 "+(x+1)+"열");
      const read=T("Change on ","변화량 · ")+letter+" · "+region;
      const figures=fixed(a[ix],3)+"% → "+fixed(b[ix],3)+"%";
      const pp=signed+T(" pp","%p");
      let rects="", signs="";
      for(let j=0;j<change.length;j++){
        const val=change[j], amount=Math.min(1,Math.abs(val)/.1);
        const fill=val<0?"#a74919":"#29549b";
        const cx=j%32,cy=Math.floor(j/32);
        rects+=`<rect x="${cx}" y="${cy}" width="1" height="1" fill="${fill}" opacity="${(amount*.90).toFixed(3)}"/>`;
        if(amount>=.76) signs+=`<path d="M${cx+.26} ${cy+.5}h.48${val>0?`M${cx+.5} ${cy+.26}v.48`:""}"/>`;
      }
      const overlay=`<svg viewBox="0 0 32 14" aria-hidden="true"><g shape-rendering="crispEdges">${rects}</g>
        <g fill="none" stroke="white" stroke-width=".09">${signs}</g>
        <rect x="${x+.09}" y="${y+.09}" width=".82" height=".82" fill="none" stroke="white" stroke-width=".2"/>
        <rect x="${x+.06}" y="${y+.06}" width=".88" height=".88" fill="none" stroke="#131215" stroke-width=".11"/></svg>`;
      return bar(toggle,btn("extreme-up",T("Largest increase","가장 많이 증가"),ix===up),
              btn("extreme-down",T("Largest drop","가장 많이 감소"),ix===down),csv)+
        `<div class="eye-difference"><div class="eye-legend"><strong>${prompts[first]} → ${prompts[second]}</strong>
        <span>${T("− Drop","− 감소")}</span><b>${T("+ Increase","+ 증가")}</b></div>
        <div class="eye-canvas" data-field="delta-cell" role="slider" tabindex="0"
          aria-label="${T("Inspect attention change by cell","칸별 어텐션 변화량")}" aria-valuemin="1" aria-valuemax="448"
          aria-valuenow="${ix+1}" aria-valuetext="${h(read+" · "+figures+" · "+pp)}">
          ${image(code[0])}${image(code[1])}${overlay}</div>
        <div class="eye-rate"><span>${read}</span><span>${figures} <b>${pp}</b></span></div></div>`+
        hint(T("Tap a square or use the arrow keys. Each value is a share of all image attention. Color saturates at a change of 0.10 percentage points in either direction.",
            "그림을 누르거나 방향키로 칸을 옮겨 보자. 수치는 전체 이미지 어텐션에서 이 칸의 비율이다. 색은 증가와 감소 모두 0.10%p에서 가장 진해진다."));
    }

    const row=q=>{
      const d=data[q];
      function readout(k) {
        const part=k==="A"?d.share:100-d.share, picked=k===d.pick;
        return `<div class="eye-share${picked?" eye-current":""}">
          <span>${k}${picked?" · "+T("Chosen","선택"):""}</span>
          <span>${fixed(part,2)}%</span></div>`;
      }
      const [py,px,pct,blank,seam]=d.peak;
      const loc=T("Row "+py+", col "+px,py+"행 "+px+"열");
      const region=blank?T("White input","흰 여백"):seam?T("Divider only","구분선만 포함"):T("Contains ink","색 픽셀 포함");
      const peak=s.weights?`<div class="eye-peak"><span>□ ${T("Peak","최고점")} · ${loc}</span><span>${region} · ${fixed(pct,2)}%</span></div>`:"";
      return `<section class="eye-trial" aria-label="${h(D.prompts[q])}">
        <div class="eye-prompt"><b>${prompts[q]}</b><span lang="en">${h(D.prompts[q].split("?")[0])}?</span></div>
        <div class="eye-canvas">${image(code[0])}${image(code[1])}${heat(d.heat,d.peak)}</div>
        <div class="eye-split">${readout(code[0])}${readout(code[1])}</div>${peak}</section>`;
    };
    const delta=data[second].share-data[first].share;
    const value=(delta>0?"+":"")+fixed(delta,2);
    return headline(sections.transfer,s.key+" · "+code)+
      bar(btn("step-back","←",null,T("Previous source","이전 원본")),
        select("key",keys.map(k=>[k,k]),s.key,T("Source drawing","원본 그림")),
        btn("step-forward","→",null,T("Next source","다음 원본")),
        btn("foil-side",T("Beside","옆으로"),s.foil==="side"),btn("foil-above",T("Above","위로"),s.foil==="above"),
        swap(s))+
      bar(btn("criterion-ride",T("Riding / Separated","탑승 / 분리"),first==="ride"),
          btn("criterion-prefer",T("Preference / Beauty","선호 / 아름다움"),first==="prefer"),
          btn("weights",T("Attention","어텐션"),s.weights))+
      `<div class="eye-twin">${row(first)}${row(second)}</div>
        <div class="eye-rate" aria-live="polite"><span>${T("Answer","답")} <b>${data[first].pick} → ${data[second].pick}</b></span>
        <span>${T("A’s share","A의 어텐션 비율")} <b>${value}${T(" pp","%p")}</b></span></div>`+
      hint(T("Qwen3-VL-4B saw the same RGB input twice. The blue line marks its choice. The two percentages share one scale. The outline marks the peak. Darker squares carry more attention. Both prompts ended with “Answer left or right.”",
             "Qwen3-VL-4B에 같은 입력을 두 번 줬다. 파란 선은 모델의 선택이다. 좌우의 비율을 더하면 100%다. 칸이 진할수록 어텐션이 크고 검은 네모가 최고점이다. 질문 끝에 좌우로 답하라는 지시를 붙였다."))+deltaGrid();
  }

  // Scores come from both entire 11 × 11 halves, before the first answer token.
  function halves(s) {
    const code=s.reversed?"BA":"AB", r=row(s.id), data=D.halves[s.id], mode=s.criterion;
    const current=data[mode][code], weights=current.weight;
    const left=code.at(0), right=code.at(1);
    const heat=pos=>{
      if(!s.weights)return "";
      let shapes="";
      for(let y=0;y<11;y++)for(let x=0;x<11;x++){
        const value=current.map[y*22+pos*11+x];
        const opacity=.86*Math.min(1,Math.log1p(value*242)/Math.log(9));
        shapes+=`<rect x="${x}" y="${y}" width="1" height="1" fill="#29549b" opacity="${opacity.toFixed(4)}"/>`;
      }
      return `<svg viewBox="0 0 11 11" shape-rendering="crispEdges" aria-hidden="true">${shapes}</svg>`;
    };
    const drawSide=(letter,i)=>{
      const highlighted=current.pick===letter, name=letter+" · "+percent(weights[i]);
      return `<div class="eye-part ${highlighted?"eye-chosen":""}">
        <div class="eye-token-grid">${artHTML(nameOf(r,letter),name)}${heat(i)}</div>
        <div class="eye-num"><strong>${letter}</strong>${highlighted?" · "+T("Chosen","모델 선택"):""}<b>${percent(weights[i])}</b></div>
        <div class="eye-fill" aria-hidden="true"><i style="width:${weights[i]}%"></i></div>
        </div>`;
    };
    const header=`<div class="pa-line eye-shares pa-th" role="row">
      <span role="columnheader">${T("Question","질문")}</span><span role="columnheader">${T("Pick","선택")}</span>
      <span role="columnheader">${left} · ${T("Left","왼쪽")}</span><span role="columnheader">${right} · ${T("Right","오른쪽")}</span>
      </div>`;
    const grid=entries(tags).map(([q,name])=>{
      const item=data[q][code];
      return `<div class="pa-line eye-shares ${mode===q?"pa-now":""}" role="row"><span role="rowheader">${name}</span>
        <b role="cell">${item.pick}</b><span role="cell">${percent(item.weight[0])}</span><span role="cell">${percent(item.weight[1])}</span></div>`;
    }).join("");
    return headline(sections.halves,"Qwen3-VL-4B · "+code)+
      bar(...[430963,430497,430238].map(n=>btn("id-"+n,"#"+n,s.id===n)),swap(s))+
      bar(...entries(tags).map(([key,label])=>btn("criterion-"+key,label,mode===key)),
             btn("weights",T("Show attention","어텐션 표시"),s.weights))+
      `<div class="eye-compare" aria-live="polite">${[left,right].map(drawSide).join("")}</div>
       <div class="pa-matrix" role="table" aria-label="${h(sections.halves)}">${header}${grid}</div>`+
      hint(T("The outlined drawing is the model’s choice. The bars give each picture’s share of image attention. The darkest blue marks weights at least 8 times a uniform share.",
      "테두리가 있는 그림이 모델의 선택이다. 막대는 각 그림에 간 이미지 어텐션의 비율이다. 균등 배분의 8배 이상인 곳을 가장 진한 파랑으로 나타냈다."));
  }


  function vqa(view,outer=false){
    const state=S.vision,key=state.key,model=state[view], picture=D.vision[key], item=picture.model[model];
    const blocks=view==="blocks", [hh,ww]=item.grid;
    const label=blocks?T("Is the animal a pelican?","이 동물은 펠리컨인가?"):T("Change one word","한 단어만 바꾼 질문");
    const visible=blocks?T("Outlines","위치 표시"):T("Overlay","겹쳐 보기");
    const examples=Object.keys(D.vision);
    const modelOptions=entries(D.names).filter(([k])=>!blocks||picture.model[k].blocks);
    const title=`<div class="pv-title"><strong>${label} · ${key}</strong><button type="button" aria-pressed="true" data-overlay>${visible}</button></div>`;
    const picker=(field,ls,v,tag)=>`<select data-vqa="${field}" aria-label="${tag}">${ls.map(([k,n])=>`<option value="${k}"${k===v?" selected":""}>${n}</option>`).join("")}</select>`;
    const input=`<div class="eye-tools">
      ${picker(view,modelOptions,model,T("Checkpoint","모델"))}
      <div><button type="button" data-nudge="-1" aria-label="${T("Previous drawing","이전 그림")}">←</button>
      ${picker("key",examples.map(k=>[k,k]),key,T("Drawing","그림"))}
      <button type="button" data-nudge="1" aria-label="${T("Next drawing","다음 그림")}">→</button></div>
      <span>${examples.indexOf(key)+1} / ${examples.length}</span></div>`;
    const sign=n=>Math.abs(n)<.005?"0.00":(n>0?"+":"")+fixed(n,2);
    const name=["animal","vehicle","action"];
    const part=[T("Attention peak","어텐션 최고점"),T("Bill region","부리 쪽"),T("Random","무작위")];
    function panel(n){
      const title=blocks?part[n]:name[n],prompt=item.prompts[n];
      let content="",readout;
      if(blocks){
        const b=item.blocks[n], [y,x]=b.pos;
        content=`<rect x="${x+.05}" y="${y+.05}" width="1.9" height="1.9" fill="#29549b" fill-opacity=".17" stroke="#163f7f" stroke-width=".12"/>`;
        const field=(t,a,d)=>`<div class="eye-change"><span>${t}</span><b>${h(item.start)} → ${h(a)}</b><span>${sign(d)}</span></div>`;
        readout=`<small>${T("Attention","어텐션")} ${fixed(b.attention,2)}%</small>`+
           field(T("Mask","가림"),b.pixel,b.pixel_diff)+field(T("Keys","차단"),b.key,b.key_diff);
      }else{
        const alpha=atob(prompt.opacity);
        for(let i=0;i<alpha.length;i++){
          const a=alpha.charCodeAt(i)/255*.88;
          content+=`<rect x="${i%ww}" y="${Math.floor(i/ww)}" width="1" height="1" fill="#29549b" opacity="${a.toFixed(4)}"/>`;
        }
        readout=`<span class="pv-raw" lang="en">${h(prompt.reply)||"∅"}</span><small>${T("Head, neck, bill","머리·목·부리")} ${fixed(prompt.share,2)}%</small>`;
      }
      const svg=`<svg viewBox="0 0 ${ww} ${hh}" aria-hidden="true" preserveAspectRatio="none" ${blocks?"":'shape-rendering="crispEdges"'}>${content}</svg>`;
      return `<div class="pv-panel"><b>${title}</b><div class="pv-img"><img
        src="data:image/webp;base64,${picture.image}" width="${picture.size[0]}" height="${picture.size[1]}" alt="${h(key+" · "+title)}">${svg}</div>
        <div class="pv-result">${readout}</div></div>`;
    }
    const caption=blocks?T(
      "Each outline covers four image tokens. The two rows show first tokens before and after masking pixels or blocking keys. The last number is the drop in Yes versus No log odds (nats).",
      "테두리는 이미지 토큰 4개에 해당한다. 가림과 키 차단 전후의 첫 토큰을 두 줄로 표시했다. 끝 숫자는 Yes 대 No 로그 오즈의 감소량(nat)이다."):
      T("Each percentage is the share of image attention on the head, neck and bill. The darkest blue starts at 8 times a uniform share. Switching drawings also updates the masking test below.",
        "비율은 머리와 목, 부리에 간 어텐션의 합이다. 균등 배분의 8배부터 가장 진한 파랑이다. 그림을 바꾸면 아래 가림 실험도 같은 그림을 보여 준다.");
    const result=title+input+`<div class="pv-strip" aria-live="polite">${[0,1,2].map(panel).join("")}</div><p class="pv-cap">${caption}</p>`;
    return outer?`<section class="pv pv-${view}" lang="${lang}" aria-label="${label}">${result}</section>`:result;
  }


  const outputs={matched, scale, halves, transfer, pick, words, length, cutoff, criteria, maps, donors};
  const body=name=>outputs[name](S[name]);
  const block=name=>`<div id="pa-${name}" class="pa-box pa-${name}" data-study="${name}" role="region" aria-label="${h(sections[name])}">${body(name)}</div>`;

  // The measured panel geometry and lossless input feed the editable vector plate.
  function vector(){
    const w=target(), r=row(w.id), ink="#131215", blue="#29549b", gray="#cbcbcc";
    const txt=(x,y,s,size=24,weight=400,color=ink,anchor="start")=>
      `<text x="${x}" y="${y}" font-size="${size}" font-weight="${weight}" fill="${color}" text-anchor="${anchor}">${h(s)}</text>`;
    const rect=(x,y,width,height,fill="white",line="none",sw=1)=>
      `<rect x="${x}" y="${y}" width="${width}" height="${height}" fill="${fill}" stroke="${line}" stroke-width="${sw}"/>`;
    const W=1624, H=970, cols=[60,444,828,1212], y=235;
    const label=sections.maps+" · #"+idOf(w);
    let out=`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" role="img" aria-label="${h(label)}" font-family="Arial,Apple SD Gothic Neo,Malgun Gothic,Noto Sans CJK KR,sans-serif"><title>${h(label)}</title><defs><image id="work" width="344" height="344" xlink:href="${src(w.art)}"/></defs>`+rect(0,0,W,H);
    out+=txt(60,62,"PELICAN   /   QWEN3-VL-4B",23,700,blue)+txt(W-60,62,"#"+idOf(w),24,600,ink,"end")+
      txt(60,128,T("Does the attention peak locate the largest effect?","어텐션이 가장 큰 칸에서 선택 점수도 가장 크게 변할까?"),46,700);
    ["input","a","pixel","key"].forEach((k,c)=>{
      const x=cols[c];
      out+=txt(x,y-21,c?metricNames[k]+(c===1?" (%)":" (nat)"):T("Drawing ","그림 ")+w.letter,27,600);
      out+=rect(x,y,352,352,"white",gray,2)+`<use xlink:href="#work" x="${x+4}" y="${y+4}"/>`;
      if(c){
        for(let j=0;j<9;j++){
          const u=x+(j%3)*128,v=y+Math.floor(j/3)*128,top=w.top[k]===j;
          out+=rect(u+1,v+1,94,94,"none",top?blue:ink,top?5:1.1)+rect(u+2,v+61,92,33,top?blue:"white");
          out+=txt(u+48,v+85,avgCell(w,k,j),21,top?700:500,top?"white":ink,"middle");
        }
        out+=txt(x,y+40+352,T("Peak","최대")+" · "+place(w.top[k]),23,700,blue);
      }
    });
    out+=rect(60,663,W-120,2,ink)+txt(60,714,T("On all 82 drawings","전체 82장"),30,700);
    const pix=D.effects.filter(e=>e.top.pixel===e.top.a).length, mid=D.effects.filter(e=>e.top.pixel===4).length;
    const dec=D.effects.filter(e=>e.top.key===e.top.a).length;
    out+=txt(60,762,T("Largest pixel effect at the attention peak","최대 어텐션 칸에서 가림 효과 최대")+"   "+pix+"/82     ·     "+
      T("Pixel peak at center","중앙에서 가림 효과 최대")+"   "+mid+"/82     ·     "+T("Largest key effect at the attention peak","최대 어텐션 칸에서 차단 효과 최대")+"   "+dec+"/82",24,600);
    out+=txt(60,819,T("Shares use both drawings. Effects are mean absolute changes in first-step left vs right log odds over both layouts.",
      "어텐션은 두 그림 전체를 분모로 썼다. 효과는 첫 토큰 좌우 로그 확률비의 절대 변화량을 두 배치에서 평균한 값이다."),22);
    out+=rect(60,864,W-120,1,gray);
    out+=txt(60,914,T("Rapidata · Text-to-SVG Human Feedback Benchmark · CC BY 4.0 · Composited, resized and annotated",
      "Rapidata · Text-to-SVG Human Feedback Benchmark · CC BY 4.0 · 흰 배경 합성, 크기 조절, 측정값 추가"),20);
    out+=txt(60,945,"https://huggingface.co/datasets/Rapidata/text-to-svg-human-feedback-benchmark      ·      https://creativecommons.org/licenses/by/4.0/",17,400,blue);
    return out+"</svg>";
  }
  return {names:Object.keys(outputs), body, block, vector, vqa, asGridTable:()=>transfer(S.transfer,true), S, pickRows, criterionRows, target, orderWorks, idOf};
}


if(typeof module==="object"&&module.exports&&typeof window==="undefined"){
  module.exports=reader;
  return;
}
const host=document.querySelector(".post-article");
const D=host.pelicanChoices;
let page, prefs;
function setChart(fig,i){
  const probe=host.querySelector("#fig-"+fig+" .q-inspect input");
  if(!probe || i < 0 || i > Number(probe.max))return;
  probe.value=String(i);
  probe.oninput?.();
}
function locateCutoff(){
  const at=prefs.cutoff.index-1;
  if(at<0)return;
  setChart(9,at);setChart(10,at);
}
function draw(){
  const lang=host.querySelector(".exp-edition").lang;
  page=reader(D,lang,prefs);
  const initial = !prefs;
  prefs=page.S;
  for(const k of page.names) host.querySelector("#pa-"+k).innerHTML=page.body(k);
  for(const name of ["attention","blocks"])host.querySelector(".pv-"+name).innerHTML=page.vqa(name);
  if(initial){
    for(const [id,i] of [[1,19],[2,4],[3,2],[4,41],[5,41],[7,30],[8,15],[11,13],[12,30],[13,41],[17,0],[18,0]])setChart(id,i);
    locateCutoff();
  }
}
function save(name,content,type){
  const a=document.createElement("a");
  const url=URL.createObjectURL(new Blob([content],{type}));
  a.href=url;a.download=name;
  document.body.append(a);a.click();a.remove();
  setTimeout(()=>URL.revokeObjectURL(url),5000);
}
function saveCSV(name,rows){
  const keys=Object.keys(rows[0]);
  const vals=v=>'"'+String(v??"").replaceAll('"','""')+'"';
  const body=[keys.join(","),...rows.map(r=>keys.map(k=>vals(r[k])).join(","))].join("\r\n");
  save(name+".csv","\ufeff"+body+"\r\n","text/csv;charset=utf-8");
}
function parseWord(text){
  const sides=new Set(text.toLowerCase().match(/\b(?:left|right)\b/g));
  return sides.size!==1?"?":sides.has("left")?"L":"R";
}
function download(task){
  const w=page.target();
  if(task==="export-grids"){
    const s=prefs.transfer;
    saveCSV("pelican-attention-"+s.key+"-"+s.foil+"-"+(s.reversed?"BA":"AB"),page.asGridTable());
    return;
  }
  if(task==="export-match"){
    const out=[];
    for (const row of D.matched) for (const [key,val] of Object.entries(row.m))
      for(const [q,[result,ab,ba]] of Object.entries(val))
        out.push({key:row.key,separation:row.foil,model:key,prompt:q,AB:ab,BA:ba,
          direction_AB:parseWord(ab),direction_BA:parseWord(ba),outcome:result});
    saveCSV("pelican-matched",out);
    return;
  }
  if(task==="vector"){
    const lang=host.querySelector(".exp-edition").lang;
    const art=host.querySelector("#pa-maps .pa-plane img");
    let vector=page.vector();
    if(art?.complete&&art.naturalWidth){
      const canvas=document.createElement("canvas");
      canvas.width=art.naturalWidth;canvas.height=art.naturalHeight;
      canvas.getContext("2d").drawImage(art,0,0);
      vector=vector.replace(art.src,canvas.toDataURL("image/png"));
    }
    save("pelican-"+page.idOf(w)+"-"+lang+".svg",vector+"\n","image/svg+xml;charset=utf-8");
  }else if(task==="export-sweep"){
    saveCSV("pelican-sweep",D.cuts.flatMap(c=>["all","same","different","missing"].map(g=>({minimum_nats:c.cut??"all",group:g,...c[g]}))));
  }else if(task==="export-grid"){
    saveCSV("pelican-"+page.idOf(w),w.avg.a.map((v,j)=>({row:w.id,drawing:w.letter,art:w.art,block:j+1,row_start:Math.floor(j/3)*4,column_start:j%3*4,
      attention_share:v,abs_pixel_nats:w.avg.pixel[j],abs_key_nats:w.avg.key[j],
      AB_pixel:w.views.AB.pixel[j],BA_pixel:w.views.BA.pixel[j],AB_key:w.views.AB.key[j],BA_key:w.views.BA.key[j]})));
  }else if(task==="export-donors") saveCSV("pelican-positions",D.locations);
}
function rerender(box,source){
  const k=box.dataset.study;
  const selector=source.dataset.do?'[data-do="'+source.dataset.do+'"]'+(source.dataset.cellMap?'[data-cell-map="'+source.dataset.cellMap+'"]':''):
     '[data-field="'+source.dataset.field+'"]';
  const before=source.getBoundingClientRect();
  box.innerHTML=page.body(k);
  const next=box.querySelector(selector)||box.querySelector("button,select");
  if(next){
    next.focus({preventScroll:true});
    const rect=next.getBoundingClientRect();
    if(before.top>10 && before.bottom<innerHeight && (rect.top<16 || rect.bottom>innerHeight)){
      window.scrollBy(0,rect.top-before.top);
    }
  }
}
function move(name,s,n){
  const choices={pick:page.pickRows,criteria:page.criterionRows,length:()=>D.lengths}[name](s);
  let current=choices.findIndex(r=>r.id===s.id);
  s.id=choices[(current+n+choices.length)%choices.length].id;
  if(name==="pick")s.answer=null;
}
host.addEventListener("click",e=>{
  const b=e.target.closest("button[data-do]"), box=b&&b.closest("[data-study]");
  if(!box)return;
  const k=box.dataset.study,s=prefs[k],code=b.dataset.do, [op,...tail]=code.split("-"),val=tail.join("-");
  if(["export","vector"].includes(op)){ download(code); return; }
  switch(op){
    case "vote":s.answer=val; break;
    case "reveal":s.answer="";break;
    case "clear":s.answer=null;break;
    case "swap":s.reversed=!s.reversed;break;
    case "step":{
      const keys=Object.keys(D.sheets).filter(a=>D.matched.some(x=>x.key===a));
      const j=keys.indexOf(s.key)+(val==="back"?-1:1);
      s.key=keys[(j+keys.length)%keys.length];break;
    }
    case "region":s.region=val;break;
    case "criterion":s.criterion=val;break;
    case "weights":s.weights=!s.weights;break;
    case "foil":s.foil=val;break;
    case "full":s.full=!s.full;break;
    case "delta":s.delta=!s.delta;break;
    case "extreme":s.cell=val;break;
    case "verbatim":s.raw=!s.raw;break;
    case "prev":case "next":move(k,s,op==="prev"?-1:1);break;
    case "id": s.id=+val; if(k==="criteria")s.part="all";break;
    case "layout":s.layout=+val;break;
    case "map":s.layout=val;break;
    case "cell":s.cell=+val;break;
    case "target":s.target=val;break;
    case "cut":s.index=+val;break;
    case "mode":s.mode=val;break;
    case "default":Object.assign(s,{mode:"pixel",source:"low",k:1});break;
    default:return;
  }
  rerender(box,b);
  if(k==="cutoff")locateCutoff();
  if(k==="donors"&&op==="default")setChart(18,0);
});
host.addEventListener("change",e=>{
  const input=e.target, box=input.closest("[data-study]");
  if(!box||!input.matches("select[data-field]"))return;
  const name=box.dataset.study,s=prefs[name],key=input.dataset.field;
  s[key]=key==="id"?+input.value:input.value;
  if(key==="part")s.id=page.criterionRows(s)[0].id;
  if(key==="group")s.id=page.pickRows(s)[0].id;
  if(name==="pick"&&["group","id"].includes(key))s.answer=null;
  rerender(box,input);
});
host.addEventListener("input",e=>{
  const field=e.target,box=field.closest("[data-study]");
  if(!box||!field.matches('input[data-field][type="range"]'))return;
  const k=box.dataset.study;
  prefs[k][field.dataset.field]=+field.value;
  // Keep the live range and pointer capture while updating the paired numbers.
  const temp=document.createElement("div");temp.innerHTML=page.body(k);
  for(const part of [".pa-head",".pa-tracktable",".pa-bases",".pa-read",".pa-bar"]){
    const old=box.querySelector(part),next=temp.querySelector(part);
    if(old&&next) old.innerHTML=next.innerHTML;
  }
  const t=temp.querySelector("input").getAttribute("aria-valuetext");
  if(t)field.setAttribute("aria-valuetext",t);
  if(k==="cutoff")locateCutoff();
  if(k==="donors" && prefs.donors.mode==="pixel" && prefs.donors.source==="low")setChart(18,prefs.donors.k-1);
});
// The template inspector also moves on pointer input. Read it after its own handler.
function fromChart(e){
  const chart=e.target.closest("#fig-9,#fig-10,[data-stage-for='fig-10']");
  if(!chart || (e.type==="pointermove" && e.pointerType!=="mouse" && !e.buttons))return;
  if(e.type!=="input"&&!e.target.closest(".q-plot svg"))return;
  const id=chart.id==="fig-9"?9:10;
  const field=host.querySelector("#fig-"+id+" .q-inspect input");
  const index=Number(field.value)+1;
  if(prefs.cutoff.index===index)return;
  prefs.cutoff.index=index;
  host.querySelector("#pa-cutoff").innerHTML=page.body("cutoff");
  setChart(id===9?10:9,index-1);
}
for(const event of ["input","pointerdown","pointermove"])host.addEventListener(event,fromChart);
// Preserve the VQA overlay state through an edition change as well.
const overlays=new Map();
// Pointer and keyboard access to the same single, focusable token grid.
host.addEventListener("click",e=>{
  const target=e.target.closest('#pa-transfer [data-field="delta-cell"]');
  if(!target)return;
  const rect=target.getBoundingClientRect();
  const x=Math.max(0,Math.min(31,Math.floor((e.clientX-rect.left)/rect.width*32)));
  const y=Math.max(0,Math.min(13,Math.floor((e.clientY-rect.top)/rect.height*14)));
  prefs.transfer.cell=32*y+x;
  rerender(target.closest("[data-study]"),target);
});
host.addEventListener("keydown",e=>{
  const target=e.target.closest('#pa-transfer [data-field="delta-cell"]');
  if(!target || e.altKey||e.ctrlKey||e.metaKey)return;
  const i=+target.getAttribute("aria-valuenow")-1;
  const next={ArrowLeft:i-1,ArrowRight:i+1,ArrowUp:i-32,ArrowDown:i+32,Home:0,End:447}[e.key];
  if(next==null)return;
  e.preventDefault();
  prefs.transfer.cell=Math.max(0,Math.min(447,next));
  rerender(target.closest("[data-study]"),target);
});

function refreshVision(view,source) {
  const previous=source.getBoundingClientRect().top;
  for(const name of ["attention","blocks"])host.querySelector(".pv-"+name).innerHTML=page.vqa(name);
  restoreOverlays();
  const sel=source.hasAttribute("data-vqa")?'[data-vqa="'+source.dataset.vqa+'"]':'[data-nudge="'+source.dataset.nudge+'"]';
  const other=host.querySelector(".pv-"+view+" "+sel);
  other.focus({preventScroll:true});
  window.scrollBy({top:other.getBoundingClientRect().top-previous,behavior:"instant"});
}
host.addEventListener("change",e=>{
  const target=e.target.closest(".pv [data-vqa]");
  if(!target)return;
  const name=target.dataset.vqa;
  prefs.vision[name]=target.value;
  if(name!=="key" && ["q4","q08"].includes(target.value)){
    prefs.vision.attention=target.value;
    prefs.vision.blocks=target.value;
  }
  refreshVision(target.closest(".pv-blocks")?"blocks":"attention",target);
});
host.addEventListener("click",e=>{
  const b=e.target.closest(".pv [data-nudge]");
  if(!b)return;
  const keys=Object.keys(D.vision);
  const pos=keys.indexOf(prefs.vision.key);
  prefs.vision.key=keys[(pos+Number(b.dataset.nudge)+keys.length)%keys.length];
  refreshVision(b.closest(".pv-blocks")?"blocks":"attention",b);
});


function restoreOverlays(){
  for(const control of host.querySelectorAll(".pv [data-overlay]")){
    const region=control.closest(".pv"), key=region.classList[1];
    const active=overlays.get(key)??true;
    region.classList.toggle("hide-overlay",!active);
    control.setAttribute("aria-pressed",String(active));
  }
}
host.addEventListener("click",event=>{
  const control=event.target.closest(".pv [data-overlay]");
  if(!control)return;
  const region=control.closest(".pv");
  overlays.set(region.classList[1], control.getAttribute("aria-pressed")!=="true");
  restoreOverlays();
});
document.addEventListener("experiment-language",()=>{draw();restoreOverlays()});
draw();
})();
