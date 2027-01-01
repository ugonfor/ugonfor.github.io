// All 72 probabilities are analytic. The pilot counts never enter this panel.
function samplingTable(d, ko, state) {
  const t=(en,kr)=>ko?kr:en;
  const rows=d.synthetic.filter(row=>row.regime===state.budget && row.mixture===state.difficulty && row.fpr===Number(state.rate));
  if(rows.length!==6) throw Error("Unexpected probability grid");
  const signal=x=>(x>0?"+":x<0?"−":"")+Math.abs(x).toFixed(2);
  const bar=(v,cls)=>'<span class="as-value '+cls+'"><span aria-hidden="true" class="as-bar" style="width:'+(100*v)+'%"></span><b>'+(100*v).toFixed(2)+'%</b></span>';
  const label=t("Probability by candidate count","후보 수에 따른 확률");
  const header=[t("Pool","후보 수"),t("Cost","총지출"),t("Included","정답 포함"),t("Returned","최종 정답")].map(s=>'<th scope="col">'+s+'</th>').join("");
  const body=rows.map(r=>'<tr data-n="'+r.n+'"><th scope="row">'+r.n+'</th><td>'+r.spend.toLocaleString("en-US")+'</td><td>'+
      bar(r.oracle,'as-coverage')+'</td><td>'+bar(r.selected,'as-picked')+'</td></tr>').join("");
  const delta=k=>signal(100*(rows[3][k]-rows[2][k]));
  return '<table aria-label="'+label+'"><thead><tr>'+header+'</tr></thead><tbody>'+body+'</tbody></table>'+
    '<div class="as-summary"><b>'+t("4 to 8 candidates","후보 4개 → 8개")+'</b><span>'+t("Included ","정답 포함 ")+delta("oracle")+
    t(" pp","%p")+'</span><strong>'+t("Returned ","최종 정답 ")+delta("selected")+t(" pp","%p")+'</strong></div>';
}
const samplingInitial=()=>({budget:"fixed_total",difficulty:"heterogeneous",rate:"0.15"});
function samplingBox(d,ko) {
  const t=(en,kr)=>ko?kr:en;
  const initial=samplingInitial();
  const select=(field,name,values)=>'<label><span>'+name+'</span><select data-as="'+field+'">'+values.map(([key,tag])=>
    '<option value="'+key+'"'+(initial[field]===key?' selected':'')+'>'+tag+'</option>').join('')+'</select></label>';
  return '<div class="as-panel" role="group" aria-label="'+t("Synthetic model","합성 모형")+'"><strong>'+
    t("Candidate pools and final answers","후보 수에 따른 정답 포함률과 최종 정답률")+'</strong>'+
    '<noscript>'+t(" · 66 total, 4% / 60%, 15% false acceptance"," · 총 66단위, 4% / 60%, 오답 통과율 15%")+'</noscript>'+
    '<div class="as-controls" hidden>'+
    select('budget',t("Budget","예산"),[["fixed_total",t("66 total","합계 66")],["fixed_per_candidate",t("66 each","개당 66")]])+
    select('difficulty',t("Base accuracy","기준 정답률"),[["heterogeneous","4% / 60%"],["homogeneous","32% / 32%"]])+
    select('rate',t("Wrong answers accepted","오답 통과율"),[["0","0%"],["0.02","2%"],["0.15","15%"]])+
    '</div><div class="as-view" aria-live="polite" aria-atomic="true">'+samplingTable(d,ko,initial)+'</div></div>';
}
if(typeof document==="undefined") {
  module.exports={samplingBox};
} else {
  const samplingState=samplingInitial();
  function connectSampling() {
    const edition=document.querySelector(".exp-edition"),box=edition?.querySelector(".as-panel");
    if(!box)return;
    const draw=()=>{box.querySelector('.as-view').innerHTML=samplingTable(measurements,edition.lang==="ko",samplingState)};
    box.querySelector('.as-controls').hidden=false;
    for(const el of box.querySelectorAll('select[data-as]')){
      el.value=samplingState[el.dataset.as];
      el.onchange=()=>{samplingState[el.dataset.as]=el.value;draw()};
    }
    draw();
  }
  document.addEventListener('experiment-language',connectSampling);
  connectSampling();
}
