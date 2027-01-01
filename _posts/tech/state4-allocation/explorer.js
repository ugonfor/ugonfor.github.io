// Render only the aggregate data used by the statistical replay.
const stateMean=list=>list.reduce((a,b)=>a+b,0)/list.length;
const stateTotal=trial=>trial.hits.reduce((a,b)=>a+b,0);
const stateLabel=m=>m==="qwen"?"Qwen":"Raon";
const stateSign=v=>(v>0?"+":v<0?"−":"")+Math.abs(v).toFixed(2);
function statePanel(d,ko,kind,model,reference) {
  const t=(en,kr)=>ko?kr:en, group=d.models[model], rows=group.conditions;
  const name=stateLabel(model), title=t("Test windows","시험 구간");
  const loss=point=>stateMean(point.windows);
  const value=(list,f)=>stateMean(list.map(f));
  if(kind==="methods") {
    const headings=[t("Method","조건"),t("Fits","학습 횟수"),"NLL",t("Perplexity","퍼플렉서티")];
    const lines=[..."PABFGT"].map(k=>{
      const y=value(rows[k],loss);
      const count=rows[k].length>1?rows[k].length:t("Static","고정");
      return '<tr data-method="'+k+'"><th scope="row">'+k+'</th><td>'+count+'</td><td>'+y.toFixed(4)+'</td><td>'+Math.exp(y).toFixed(3)+'</td></tr>';
    }).join("");
    return '<table aria-label="'+name+' · '+title+'"><thead><tr>'+headings.map(s=>'<th scope="col">'+s+'</th>').join("")+
      '</tr></thead><tbody>'+lines+'</tbody></table><div class="sq-caption">'+
      t("Mean over 8 test windows. Perplexity is the exponential of mean NLL.","시험 구간 8개를 평균했다. 퍼플렉서티는 평균 NLL에 지수함수를 적용한 값이다.")+'</div>';
  }
  const g=rows.G, base=rows[reference], count=value(g,stateTotal), fixed=value(base,stateTotal);
  const delta=100*(count-fixed)/128, [lo,hi]=group.intervals_pp[reference];
  const content=g.map((r,i)=>{
    const c=stateTotal(r), prior=stateTotal(base[base.length===1?0:i]);
    const label=t("Fit ","학습 ")+(i+1);
    const left=Math.min(c,prior)*100/128;
    const span=Math.abs(c-prior)*100/128;
    return '<div class="sq-line" data-fit="'+(i+1)+'"><span>'+label+'</span><span class="sq-track" aria-hidden="true">'+
      '<span class="sq-link" style="left:'+left+'%;width:'+span+'%"></span><span class="sq-compare" style="left:'+prior*100/128+'%"></span>'+
      '<span class="sq-dot" style="left:'+c*100/128+'%"></span></span><b>'+prior+' → '+c+'</b></div>';
  }).join("");
  const legend='<div class="sq-legend"><span><i class="sq-base"></i>'+reference+' · '+fixed.toFixed(1)+'</span><span><i class="sq-final"></i>G · '+count.toFixed(1)+'</span>'+
      '<span>'+t("mean correct out of 128","128문제 중 평균 정답 수")+'</span></div>';
  const intro=reference==="F"?t("F and G use matched training samples.","F와 G는 같은 학습 자료끼리 짝지었다."):
    t("The same static "+reference+" score is reused in all 5 rows.","고정 조건 "+reference+"의 점수 하나를 다섯 줄에 공통으로 썼다.");
  return legend+'<div class="sq-line sq-rule" aria-hidden="true"><span></span><span><b>0</b><b>64</b><b>128</b></span><span>'+reference+' → G</span></div>'+
    content+'<div class="sq-interval"><strong>G − '+reference+' &nbsp; '+stateSign(delta)+t(" pp","%p")+'</strong>'+
    '<span>'+t("95% interval","95% 구간")+' ['+stateSign(lo)+', '+stateSign(hi)+']'+t(" pp","%p")+'</span></div>'+
    '<div class="sq-caption">'+intro+' '+t("Intervals use 50,000 paired resamples.","구간은 50,000회 짝지어 재표집해 구했다.")+'</div>';
}
function stateBox(d,ko,kind) {
  const t=(en,kr)=>ko?kr:en;
  const options=(field,label,items)=>'<div role="group" aria-label="'+label+'" class="sq-buttons">'+
    items.map(([v,s],i)=>'<button type="button" data-field="'+field+'" data-option="'+v+'" aria-pressed="'+(i===0)+'">'+s+'</button>').join('')+'</div>';
  const caption=kind==="methods"?t("Next-token prediction at 16K","16K 구간의 다음 토큰 예측"):t("Correct answers by training sample","학습 묶음별 정답 수");
  const compared=kind==="methods"?"":options("ref",t("Compare G with","G의 비교 기준"),["B","F","T"].map(k=>[k,k+" → G"]));
  return '<div class="sq-panel" role="group" data-sq="'+kind+'" aria-label="'+caption+'"><strong>'+caption+'</strong>'+
    '<div class="sq-toolbar" hidden>'+options("model",t("Model","모델"),[["qwen","Qwen"],["raon","Raon"]])+compared+'</div>'+
    '<noscript> · Qwen</noscript><div class="sq-output" aria-live="polite" aria-atomic="true">'+statePanel(d,ko,kind,"qwen","B")+'</div></div>';
}
if(typeof document==="undefined"){
  module.exports={stateBox};
}else{
  const stateChoice={model:"qwen",ref:"B"};
  function initState(){
    const edition=document.querySelector(".exp-edition");
    if(!edition)return;
    const panels=edition.querySelectorAll(".sq-panel");
    const paint=()=>{
      for(const panel of panels){
        for(const b of panel.querySelectorAll("[data-option]"))b.setAttribute("aria-pressed",String(stateChoice[b.dataset.field]===b.dataset.option));
        panel.querySelector(".sq-output").innerHTML=statePanel(measurements,edition.lang==="ko",panel.dataset.sq,stateChoice.model,stateChoice.ref);
      }
    };
    for(const panel of panels){
      panel.querySelector(".sq-toolbar").hidden=false;
      for(const b of panel.querySelectorAll("[data-option]")){
        b.onclick=()=>{stateChoice[b.dataset.field]=b.dataset.option;paint()};
      }
    }
    paint();
  }
  document.addEventListener("experiment-language",initState);
  initState();
}
