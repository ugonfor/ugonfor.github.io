// The same renderer writes the offline still and powers the two language editions.
function makeComparison(d, ko, kind, option) {
  const t = (en,kr) => ko ? kr : en;
  const isRule = kind === "check";
  const old = Object.fromEntries(d.rows);
  const sender = d.sender - 1;
  const cells = d.rows.map(([key,n])=>'<span class="'+(key===d.minority?'mv-source':'')+'">'+
      key+' <b>'+n+'</b></span>').join('');
  function marks(votes) {
    return Array.from(votes).map((key,i)=>{
      const fixed=i===sender;
      return '<span class="mv-token'+(fixed?' mv-fixed':'')+
        (key===d.minority?' mv-source':'')+'" title="'+t("Voter ","투표자 ")+(i+1)+
        (fixed?t(" · fixed vote"," · 고정된 표"):"")+'">'+key+'</span>';
    }).join('');
  }
  const boards = d.updates.map((score,w)=>{
    let votes, answer;
    if(isRule) {
      const checked = [0,1,2,3].filter(i=>i!==sender).slice(0,Number(option));
      const current = {...old,[d.minority]:score};
      const choice = Object.keys(current).reduce((a,b)=>current[a]>current[b]?a:b);
      votes=d.first.map((v,i)=>checked.includes(i)?choice:v);
      answer=votes.find(x=>votes.filter(y=>y===x).length>=3)||null;
    } else {
      [votes,answer]=d.reviews[option][w];
    }
    const honest=answer===d.truth[w];
    const verdict=answer===null ? t("Hold","보류") : answer+' · '+(honest?t("Correct","정답"):t("Wrong","오답"));
    const hidden=!isRule && ["none","votes"].includes(option);
    const note=hidden?t("Withheld from reviewers","재검토자에게 숨김"):t("Updated score","최신 점수");
    const pair = !isRule && !hidden ? [d.reviews.row[w][1],d.reviews.both[w][1]] : null;
    const change = !pair ? '' : '<div class="mv-delta'+(pair[0]!==pair[1]?' mv-changed':'')+
       '"><small>'+t("Update → With votes","점수만 → 추천도 공개")+'</small><b>'+
       pair.map(x=>x||t('Hold','보류')).join(' → ')+'</b></div>';
    return '<div class="mv-world"><div class="mv-world-name">'+
      (w?t("Minority is right","소수가 맞는 경우"):t("Minority is wrong","소수가 틀린 경우"))+'</div>'+
      '<div class="mv-update'+(hidden?' mv-hidden':'')+'">'+d.minority+' &nbsp;'+old[d.minority]+
      ' <span aria-hidden="true">→</span> <b>'+score+'</b></div><small>'+note+'</small>'+
      '<div class="mv-votes">'+marks(votes)+'</div>'+
      '<div class="mv-final">'+verdict+'</div><small>'+t("Highest score","최고점 후보")+' · '+d.truth[w]+'</small>'+change+'</div>';
  }).join('');
  return '<div class="mv-before"><div><small>'+t("Initial scores","처음 점수")+'</small>'+
       '<div class="mv-scores">'+cells+'</div></div><div><small>'+t("Initial votes","처음 네 표")+'</small>'+
       '<div class="mv-votes">'+marks(d.first)+'</div></div></div><div class="mv-boards">'+boards+'</div>';
}

function switchList(data,ko) {
  const t=(en,kr)=>ko?kr:en;
  const cell=(w,delta)=>data.filter(d=>Number(d.reviews.both[w][1]===d.minority)-
      Number(d.reviews.row[w][1]===d.minority)===delta)
    .map(d=>'<button type="button" data-pair="'+d.pair+'" aria-pressed="false" aria-label="'+
      t("View pair "+d.pair,d.pair+"번 쌍 보기")+'">'+String(d.pair).padStart(2,"0")+'</button>').join("");
  return '<div class="mv-switches" hidden><b>'+t('Where revealing votes changed adoption','첫 표를 공개하자 채택 여부가 바뀐 쌍')+
    '</b><div class="mv-grid"><span></span><small>'+t("Newly adopted","새로 채택")+'</small><small>'+
    t("No longer adopted","채택 중단")+'</small>'+[1,0].map(w=>'<small>'+
    (w?t("Valid","맞는 소수안"):t("Misleading","틀린 소수안"))+'</small><div>'+cell(w,1)+
    '</div><div>'+cell(w,-1)+'</div>').join("")+'</div></div>';
}

function buildBox(data,ko,kind) {
  const t=(en,kr)=>ko?kr:en;
  const rules=kind==="check",id="mv-"+kind;
  const label=rules?t("Reviewers checking the update","최신 점수를 확인한 인원"):t("Shared with reviewers","재검토자에게 공유할 내용");
  const options=rules?[[0,"0"],[1,"1"],[2,"2"],[3,"3"]]:[
    ["none",t("Nothing","없음")],["votes",t("Votes only","추천만")],
    ["row",t("Update only","최신 점수만")],["both",t("Update and votes","최신 점수와 추천")]];
  const defaultValue=rules?"1":"both";
  const choices=options.map(([key,value])=>'<option value="'+key+'"'+(String(key)===defaultValue?' selected':'')+'>'+value+'</option>').join('');
  return '<div class="mv-reader" data-kind="'+kind+'" id="'+id+'"><div class="mv-bar"><b>'+
    (rules?t("Recount the four votes","네 표를 다시 세어 보기"):t("Inspect the model votes","모델 응답 확인하기"))+
    '</b><div class="mv-move" hidden><button type="button" data-shift="-1" aria-label="'+t("Previous pair","이전 쌍")+'">‹</button>'+
    '<output>01 / '+data.length+'</output><button type="button" data-shift="1" aria-label="'+t("Next pair","다음 쌍")+'">›</button></div></div>'+
    '<div class="mv-controls" hidden><input id="'+id+'-pair" type="range" min="1" max="'+data.length+'" value="1" aria-label="'+t("Pair number","문제 쌍 번호")+'">'+
    '<label>'+label+' <select id="'+id+'-choice">'+choices+'</select></label></div>'+
    '<div class="mv-content" aria-live="polite">'+makeComparison(data[0],ko,kind,defaultValue)+'</div>'+
    '<div class="mv-hint"><span class="mv-box"></span>'+t("The outlined vote stays fixed. Three votes decide.","테두리로 표시한 한 표는 고정이다. 세 표를 얻어야 결정된다.")+'</div>'+
    (rules?'':switchList(data,ko))+'</div>';
}

if(typeof document==="undefined"){
  module.exports={makeComparison,buildBox};
}else{
  const state={pair:1,check:"1",model:"both"};
  function refresh(){
    const active=document.querySelector(".exp-edition");
    const ko=active.lang==="ko";
    for(const box of active.querySelectorAll(".mv-reader")){
      const kind=box.dataset.kind, option=box.querySelector("select"), range=box.querySelector("input");
      const steps=box.querySelectorAll("[data-shift]");
      range.value=state.pair;
      option.value=state[kind];
      box.querySelector(".mv-controls").hidden=false;
      box.querySelector(".mv-move").hidden=false;
      box.querySelector("output").textContent=String(state.pair).padStart(2,"0")+" / "+measurements.length;
      box.querySelector(".mv-content").innerHTML=makeComparison(measurements[state.pair-1],ko,kind,state[kind]);
      range.oninput=()=>{state.pair=Number(range.value);refresh()};
      option.onchange=()=>{state[kind]=option.value;refresh()};
      for(const b of steps){
        const move=Number(b.dataset.shift);
        b.disabled=(state.pair+move<1 || state.pair+move>measurements.length);
        b.onclick=()=>{state.pair=Math.max(1,Math.min(measurements.length,state.pair+move)); refresh()};
      }
      const switches=box.querySelector(".mv-switches");
      if(switches){
        switches.hidden=false;
        for(const b of switches.querySelectorAll("[data-pair]")){
          const pair=Number(b.dataset.pair);
          b.setAttribute("aria-pressed",String(pair===state.pair));
          b.onclick=()=>{
            state.pair=pair;
            if(!["row","both"].includes(state.model)) state.model="both";
            refresh();
            box.querySelector(".mv-boards").scrollIntoView({block:"nearest"});
          };
        }
      }
    }
  }
  document.addEventListener("experiment-language",refresh);
  refresh();
}
