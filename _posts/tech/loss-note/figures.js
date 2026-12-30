function comparison() {
  const ko = document.querySelector(".exp-edition").lang === "ko";
  const {case17,reference} = measurements;
  const text = (a,b) => ko ? b : a;
  const number = y => y ? (y*1e8).toFixed(2) : '0';
  const scale = 14;
  const target = reference.loss * 1e8 / scale * 100;
  const bars = [2,0].map(i => {
    const row = case17[i];
    const tokens = row.row.map((x,j) => '<span class="'+ (i===j?'hit':'') +'">'+
      String(x).replace('-','−')+'</span>').join('');
    return '<div class="case"><div class="cells">'+tokens+'</div><div class="axis">' +
      '<i style="width:'+row.loss*1e8/scale*100+'%"></i></div><b>'+number(row.loss)+'</b></div>';
  }).join('');
  document.getElementById('comparison').innerHTML =
    '<div class="case-heading"><b>'+text("Scores · target in bold","점수 · 정답은 굵게")+'</b><span>'+
    text("Loss (×10⁻⁸)","손실 (×10⁻⁸)")+'</span></div><div class="case-bars" style="--ref:'+target+'%">'+
    bars+'</div><div class="case-ref">'+text("Reference","기준값")+'  '+number(reference.loss)+' × 10⁻⁸</div>';
}
comparison();
document.addEventListener("experiment-language", comparison);
