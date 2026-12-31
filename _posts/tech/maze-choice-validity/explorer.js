// One source for the embedded stills and both live editions. All inputs are aggregate counts.
const mazeIntervals = new Map();
function mazeEstimate(d, key) {
  if (mazeIntervals.has(key)) return mazeIntervals.get(key);
  const n = d.sample.new_boards;
  const {frequency, denominator, reported_interval} = d.paired[key];
  const unit = 100 / (n * denominator);
  const mean = unit * frequency.reduce((s, [v, f]) => s + v*f, 0);
  // Exact distribution of the sum of n independent draws from the empirical histogram.
  let polynomial = new Map([[0, 1n]]);
  for (let i=0; i<n; ++i) {
    const next = new Map();
    for (const [x, weight] of polynomial) {
      for (const [v, f] of frequency) {
        const sum = x + v;
        next.set(sum, (next.get(sum) || 0n) + weight * BigInt(f));
      }
    }
    polynomial = next;
  }
  const mass = BigInt(n) ** BigInt(n);
  let cumulative = 0n;
  const exact = [];
  for (const [x, count] of [...polynomial].sort((a,b) => a[0]-b[0])) {
    cumulative += count;
    while (exact.length < 2 && 40n*cumulative >= [1n,39n][exact.length]*mass) exact.push(x*unit);
  }
  if (cumulative !== mass || exact.length !== 2) throw Error("Inconsistent frequency table");
  const result = {mean, exact, reported: reported_interval.map(x => x*100)};
  mazeIntervals.set(key,result);
  return result;
}
function mazeRows(d, ko, panel, option) {
  const t = (en, kr) => ko ? kr : en;
  const val = x => (x < 0 ? "−" : x > 0 ? "+" : "")+Math.abs(x).toFixed(2);
  if (panel === "paired") {
    const list = [
      ["brief_omitted", "잘게 − omission", "‘잘게’ − 생략"],
      ["brief_matched", "잘게 − 할게", "‘잘게’ − ‘할게’"],
      ["diagnostic", "Change with 잘게", "‘잘게’ 변화량"],
      ["diagnostic_omitted", "Change with omission", "생략 변화량"],
      ["interaction", "Change with 잘게 − change with omission", "‘잘게’ 변화량 − 생략 변화량"],
      ["controls_baseline", "Control mean − reference", "대조 평균 − 기준"],
      ["pooled_controls", "Diagnostic − control mean", "진단 − 대조 평균"]
    ];
    const pct = x => ((x+22)/44*100).toFixed(6)+"%";
    const lines = list.map(([key,en,kr],i) => {
      const row = mazeEstimate(d,key), [lo,hi] = row[option];
      return '<div class="mz-row'+(i===2?' mz-feature':'')+'" data-contrast="'+key+'">'+
        '<span class="mz-key">'+t(en,kr)+'</span>'+
        '<span class="mz-scale" aria-hidden="true"><span class="mz-band" style="left:'+pct(lo)+';width:'+((hi-lo)/44*100)+'%"></span>'+
        '<span class="mz-dot" style="left:'+pct(row.mean)+'"></span></span>'+
        '<span class="mz-value"><strong>'+val(row.mean)+'</strong> ['+val(lo)+', '+val(hi)+']</span></div>';
    }).join("");
    const units=t("Difference [95% interval], percentage points","선택률 차이 [95% 구간], %p");
    const axis = '<div class="mz-axis" aria-hidden="true"><span>−20</span><span>0</span><span>+20</span></div>';
    const caption = t("The last two rows use 잘게. Change means diagnostic minus reference. Each row pairs the same 72 mazes.",
      "마지막 두 줄은 ‘잘게’ 조건이다. 변화량은 진단에서 기준을 뺀 값이다. 매번 같은 미로 72개를 짝지었다.");
    const note = option === "reported"
      ? t("With 50,000 draws the upper limit for the difference between changes is +0.69.", "50,000회 재표집하면 두 변화량 차이의 상한은 +0.69%p다.")
      : t("Counting every sum moves that upper limit to 0.00. The other 13 limits stay the same.", "가능한 합을 모두 세면 두 변화량 차이의 상한은 0.00%p다. 나머지 경곗값 13개는 같다.");
    return '<div class="mz-unit">'+units+'</div><div class="mz-ticks">'+axis+'</div>'+lines+
      '<div class="mz-note">'+caption+' <strong>'+note+'</strong></div>';
  }
  const first = option === "positions" ? "A" : "B";
  const second = first === "A" ? "B" : "A";
  const captions=[t("Line omitted","한 줄 생략"),"잘게","할게","잠들 거야"];
  let sum = 0;
  const rows = ["omitted","brief","matched","explicit"].map((key,i)=>{
    const [a,b]=d.routes[key][option], pair = first==="A"?[a,b]:[b,a];
    sum += a+b;
    const cell = n => '<span class="mz-cell"><span class="mz-strip" aria-hidden="true" style="width:'+(n/d.sample.new_boards*100)+
      '%"></span><span class="mz-number">'+n+'<span> / '+d.sample.new_boards+'</span></span></span>';
    return '<div class="mz-pair" data-cue="'+key+'"><span>'+captions[i]+'</span>'+cell(pair[0])+cell(pair[1])+'</div>';
  }).join("");
  const caption = first==="A"
    ? t("In the 잘게 row, swapping which letter meant the shortcut changed the count by 17.", "‘잘게’에서 지름길에 배정한 글자에 따라 17번 차이가 났다.")
    : t("B won every time. The shortcut won only when it was B.", "매번 B를 골랐다. 지름길이 B일 때만 지름길을 골랐다.");
  return '<div class="mz-pair mz-head"><span>'+t("Wording","문구")+'</span><span>'+t("First","첫째 줄")+' · '+first+'</span><span>'+
    t("Second","둘째 줄")+' · '+second+'</span></div>'+ rows+'<div class="mz-note"><strong>'+sum+' / '+
    (d.sample.wordings*d.sample.new_boards*d.sample.assignments)+'</strong> '+t("shortcut choices. ","지름길 선택. ")+caption+'</div>';
}
function mazeBox(d, ko, panel) {
  const t = (en, kr) => ko ? kr : en, ci = panel==="paired";
  const title = ci ? t("Seven comparisons on the same mazes","같은 미로에서 짝지은 일곱 비교")
    : t("Shortcut choices by the line it occupied","지름길을 어느 줄에 적었을 때 골랐나?");
  const options = ci ? [["reported",t("50,000 draws","5만 회 재표집")],["exact",t("All sums","모든 합 계산")]]
    : [["positions",t("A first","A 먼저")],["reordered",t("B first","B 먼저")]];
  const buttons = options.map(([key,label],i)=>'<button type="button" data-mz="'+key+'" aria-pressed="'+(i===0)+'">'+label+'</button>').join("");
  return '<div class="mz-panel" data-panel="'+panel+'" role="group" aria-label="'+title+'">'+
    '<div class="mz-toolbar"><strong>'+title+'</strong><div class="mz-toggle" hidden>'+buttons+'</div></div>'+
    '<div class="mz-output" aria-live="polite" aria-atomic="true">'+mazeRows(d,ko,panel,options[0][0])+'</div></div>';
}
if (typeof document==="undefined") {
  module.exports={mazeBox, mazeEstimate, mazeRows};
} else {
  const picked={paired:"reported",layout:"positions"};
  function connectMaze(){
    const edition=document.querySelector(".exp-edition");
    if (!edition) return;
    const ko=edition.lang==="ko";
    for(const box of edition.querySelectorAll(".mz-panel")){
      const k=box.dataset.panel, controls=box.querySelector(".mz-toggle");
      controls.hidden=false;
      const paint=()=>{
        for(const b of controls.querySelectorAll("button")) b.setAttribute("aria-pressed",String(picked[k]===b.dataset.mz));
        box.querySelector(".mz-output").innerHTML=mazeRows(measurements,ko,k,picked[k]);
      };
      for (const button of controls.querySelectorAll("button")) {
        button.onclick=()=>{ picked[k]=button.dataset.mz; paint(); };
      }
      paint();
    }
  }
  document.addEventListener("experiment-language",connectMaze);
  connectMaze();
}
