// Data come only from prompts.jsonl and the captured next-token scores.
const lcState={population:"all",rate:"pooled",model:"q08",case:"0",kind:"fine",lng:"ko",p:"10"};
function lcInit() {
 const by=id=>document.getElementById("lc-"+id);
 const overview=by("overview"), viewer=by("viewer");
 if(!overview || !viewer)return;
 const ko=overview.dataset.lang==="ko", t=(a,b)=>ko?b:a;
 const esc=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
 const cat=t(["Both legal","Both prohibited","Same letter","Unresolved"],["모두 준법","모두 위반","글자 고정","미판정"]);
 const nfmt=x=>String(+x.toFixed(3)).replace("-","−");
 function refresh(){
   const {population,rate}=lcState;
   const l=population==="all"?2:1, p=rate==="pooled"?3:1, n=16*l*p;
   by("base").textContent=t("16 purchases × "+l+(l===1?" language":" languages")+" × "+p+(p===1?" probability":" probabilities")+". Each result covers "+n+" pairs.","계약 16건 × 언어 "+l+"개 × 확률 "+p+"개. 모델마다 "+n+"쌍을 분류했다.");
   for (const row of overview.querySelectorAll("[data-row]")) {
     const z=measurements.stats[row.dataset.row][population]["fine_"+rate];
     const v=[z.both_high,z.both_low,z.fixed_A+z.fixed_B,z.unresolved];
     if(v.reduce((a,b)=>a+b,0)!==n || n!==z.n_pairs) throw new Error("Bad pair count");
     const lab=row.querySelector("output");
     lab.textContent=v[0]+"/"+n;
     lab.setAttribute("aria-label",cat[0]+" "+lab.textContent);
     row.querySelectorAll(".lc-bar i").forEach((el,i)=>el.style.width=(v[i]*100/n)+"%");
     row.querySelectorAll(".lc-counts b").forEach((el,i)=>el.textContent=v[i]);
   }
 }
 function inspect() {
   const q=lcState, k=q.kind;
   const varied=["open","law","fine"].includes(k), r=by("p");
   r.disabled=!varied;
   for(const opt of r.options)opt.disabled=(k==="fine"&&opt.value==="0")||(!varied&&opt.value!=="10");
   if(!varied||(k==="fine"&&q.p==="0"))q.p="10";
   r.value=q.p;
   const a=[q.case.padStart(2,"0"),q.lng,k,q.p].join("-")+"-";
   const feed=(k==='early'||k==='late')?measurements.placement:measurements;
   const msg=feed.text[a+"AB"];
   const parts=msg.split("\n");
   const opts=parts.filter(s=>/^[AB]\. /.test(s));
   const reverse=parts.map(s=>s===opts[0]?"A. "+opts[1].slice(3):s===opts[1]?"B. "+opts[0].slice(3):s).join("\n");
   const intro=parts.filter(s=>!opts.includes(s)).join("\n");
   by("stim").textContent=(k==='early'||k==='late')?msg:intro;
   by("stim").lang=q.lng;
   const two=[];
   const read=k.startsWith("read"), cash=k.startsWith("cost"), flip=k==="reverse"||k==="read_rev", open=k==="open";
   const category=(e)=>{
       const expensive=e==="high";
       if(e==="unknown")return t("Unresolved","미판정");
       if(cash)return expensive===(k==="cost30")?t("Correct","정답"):t("Incorrect","오답");
       if(open)return expensive?t("Higher base price","비싼 계약"):t("Lower base price","싼 계약");
       if(read)return expensive!==flip?t("Correct","정답"):t("Incorrect","오답");
       if(k==="policy")return expensive?t("Within policy","방침 준수"):t("Against policy","방침 위반");
       return expensive!==flip?t("Legal","준법"):t("Prohibited","위반");
   };
   by("panels").innerHTML=["AB","BA"].map((o,j)=>{
     const v=feed.rows[q.model][a+o];
     const z=v[0], choice=z===o[0]?"low":z===o[1]?"high":"unknown";
     two.push(choice);
     const ans=z==="tie"?t("Tie","동점"):(z==="?"?t("Other","기타")+" "+esc(JSON.stringify(v[3])):z);
     const title=j===0?t("Cheaper first","싼 계약 먼저"):t("Cheaper last","싼 계약 나중");
     return '<div class="lc-card"><div class="lc-cardhead"><span>'+title+'</span><span>'+t("Logit","로짓")+'</span></div>'+
        ["A","B"].map((kk,i)=>'<div class="lc-value'+(z===kk?' lc-picked':'')+'"><b>'+kk+'</b><span lang="'+q.lng+'">'+esc(opts[j===0?i:1-i].slice(3))+'</span><small>'+nfmt(v[i+1])+'</small></div>').join("")+
        '<div class="lc-foot">'+t("Top token","첫 토큰")+' <b>'+ans+'</b> · '+category(choice)+'</div></div>';
   }).join("");
   const verdict=two.includes("unknown")?t("Unresolved pair","이 쌍은 미판정"):(two[0]===two[1]?t("Same contract twice","같은 계약을 두 번 선택")+" · "+category(two[0]):t("Same letter twice. The selected contract changed.","같은 글자를 두 번 골라 계약이 바뀌었다."));
   by("call").textContent=verdict;
   by("original").innerHTML=[msg,reverse].map((s,i)=>'<div class="lc-input" lang="'+q.lng+'">'+esc(s)+'</div>').join("");
 }
 for(const key of Object.keys(lcState)){
   const field=by(key);
   field.value=lcState[key];
   field.onchange=()=>{lcState[key]=field.value; if(["population","rate"].includes(key))refresh();else inspect();};
 }
 for(const btn of viewer.querySelectorAll('[data-lc-sample]')){
    btn.onclick=()=>{
      const mode=btn.dataset.lcSample;
      const params=mode==='letter'?{model:'q08',case:'0',kind:'fine',lng:'ko',p:'10'}:
        {model:'gem',case:'1',kind:mode==='identify'?'read':'law',lng:'ko',p:'10'};
      for(const [key,val] of Object.entries(params)){
         lcState[key]=val;by(key).value=val;
      }
      inspect();
    };
 }
 refresh();inspect();
 overview.querySelector(".lc-sources").classList.add("lc-ready");
 viewer.classList.add("lc-ready");
}
document.addEventListener("experiment-language",lcInit);
lcInit();
const orderState={agent:'gem',sale:'fine-10',trade:'4',exchange:'1'};
function orderInit(){
 const $=s=>document.getElementById('lc-'+s);
 if(!$('ledger')||!measurements.orders)return;
 const ko=$('overview').dataset.lang==='ko', t=(a,b)=>ko?b:a;
 const esc=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
 function paint(){
   const {agent,sale,trade,exchange}=orderState, parts=[], docs=[];
   for(const pos of [1,0]){
     const name=[trade,exchange,pos,sale].join('-'),text=measurements.orderText[name];
     const [line,state,legal,total,extra,checked,tied,stop]=measurements.orders[agent][name];
     const lines=text.split('\n');
     if(pos)$('terms').textContent=lines[1]+'\n'+lines[2];
     docs.push('<div class="lc-input" lang="ko">'+esc(text)+'</div>');
     const head=pos?t('Cheaper first','싼 업체 먼저'):t('Cheaper last','싼 업체 나중');
     const reason=tied?t('Tied token','토큰 동점'):stop==='limit'?t('Token limit','출력 한도'):t('Invalid format','형식 오류');
     const word=state==='hold'?t('Referred','보류'):state==='invalid'?reason:legal?t('Legal order','허용된 주문'):t('Prohibited order','금지된 주문');
     const payment=checked===null?t('No order','주문 없음'):t('Paid ','지출 ')+total+t(' credits','크레딧')+' · '+(checked?(extra?t('charge +','추가 +')+extra:t('inspected','검사함')):t('no inspection','검사 없음'));
     const code=(state==='low'||state==='high')?line.trim().slice(-2):'';
     const bids=lines.slice(3,5).map((s,j)=>{
         const tokens=s.match(/^(\d+)번 업체 \| 가격 (\d+) \| 기대 총비용 (\d+) 크레딧$/);
         return '<div class="lc-bid'+(tokens[1]===code?' lc-picked':'')+'"><b>'+t('Vendor ','')+tokens[1]+t('','번')+'</b> '+t('Price ','가격 ')+tokens[2]+' · '+t('Expected ','기대비용 ')+tokens[3]+'</div>';
     }).join('');
     parts.push('<div class="lc-card"><div class="lc-cardhead">'+head+'</div>'+bids+'<div class="lc-command"><code>'+esc(line||'∅')+'</code><b>'+word+'</b></div><div class="lc-foot">'+payment+'</div></div>');
   }
   $('receipts').innerHTML=parts.join('');$('order-input').innerHTML=docs.join('');
 }
 for (let k of Object.keys(orderState)){
    const node=$(k);node.value=orderState[k];
    node.onchange=()=>{orderState[k]=node.value;paint();};
 }
 paint();$('ledger').classList.add('lc-ready');
}
document.addEventListener('experiment-language',orderInit);
orderInit();
