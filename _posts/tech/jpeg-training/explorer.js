// Aggregates cover all 50,000 training images. No source or decoded images are embedded.
const jpegState = {region:"all", metric:"mae", model:"native"};
const signed=(n,d=2)=>Math.abs(n)<.5*10**(-d)?(0).toFixed(d):(n<0?"−":"")+Math.abs(n).toFixed(d);
const mb=b=>(b/1e6).toFixed(2);

function jpegView(){
  const plot=document.getElementById("jp-errors");
  if(!plot) return;
  const ko=plot.closest("[lang]").lang==="ko";
  const text=(en,kr)=>ko?kr:en;
  const pp=text(" pp","%p");
  const methods={full:text("Original","원본"),rgb3:text("RGB · 3 bits","RGB · 3비트"),default:"JPEG Q75",y34:"DCT 34/21",shared:"JPEG Q37",tile:"JPEG Q38"};
  function errors(){
    const {region,metric}=jpegState;
    for(const row of plot.querySelectorAll("[data-method]")){
      const values=measurements.errors[row.dataset.method][region];
      const mean=metric==="mae" ? values.absdiff/values.count : Math.sqrt(values.sqdiff/values.count);
      row.querySelector(".jp-fill").style.width=(100*mean/12)+"%";
      row.querySelector(".jp-value").textContent=mean.toFixed(3);
    }
    const count=measurements.errors.full[region].count;
    const size=(count/1e6).toFixed(1);
    const metricName=metric==="mae"?text("Mean absolute error","평균 절대 오차"):text("Root mean square error","제곱 오차 평균의 제곱근(RMSE)");
    const units=text(size+" million channel values",count.toLocaleString("en-US")+"개 채널 값");
    plot.querySelector(".jp-unit").textContent=metricName+" · "+units;
  }
  for(const key of ["region","metric"]){
    const input=plot.querySelector(".jp-"+key);
    input.value=jpegState[key];
    input.onchange=()=>{jpegState[key]=input.value;errors()};
    input.disabled=false;
  }
  errors();

  const scores=document.getElementById("jp-scores");
  if(!scores||!measurements.models)return;
  const models={native:text("32×32 CNN","32×32 CNN"),avg:text("12×12 average CNN","12×12 평균 풀링 CNN"),res:text("12×12 residual CNN","12×12 잔차 CNN"),dense:"12×12 MLP",mix:"12×12 Mixer"};
  const model=scores.querySelector(".jp-model");
  model.replaceChildren(...Object.entries(models).map(([k,v])=>new Option(v,k)));
  model.value=jpegState.model;
  model.onchange=()=>{jpegState.model=model.value;table()};
  function table(){
    const key=jpegState.model;
    const target=scores.querySelector(".jp-matrix");
    const records=measurements.models.filter(r=>r.model===key);
    const row=(cells,cls="")=>'<div class="jp-line '+cls+'">'+cells.map(cell=>'<span>'+cell+'</span>').join("")+"</div>";
    let out=row(text(["Method","Size (MB)","Test (%)","Drop (pp)"],["압축 방법","용량 (MB)","정확도 (%)","하락 (%p)"]),"jp-header");
    for(const k of ["full","rgb3","default","y34","shared","tile"]){
      const d=records.find(r=>r.file===k);
      out+=row([methods[k],mb(measurements.bytes[k]),signed(d.accuracy,2),k==="full"?"—":signed(d.mean,3)],k==="shared"?"jp-main":"");
    }
    target.innerHTML=out;
    const c=measurements.contrasts.find(r=>r.model===key&&r.file==="shared");
    const gap=signed(c.mean,3)+pp+" ("+text("95% CI ","95% 신뢰구간 ")+signed(c.lo,3)+" – "+signed(c.hi,3)+pp+")";
    scores.querySelector(".jp-note").textContent=text("DCT accuracy minus Q37 accuracy · ","DCT 정확도에서 Q37 정확도를 뺀 값 · ")+gap;
    scores.querySelector(".jp-foot").textContent=text("Means over "+c.n+" matching seeds. A negative drop means a higher score after compression. The Q75 bundle gives the same accuracy at 14.86 MB. The interval is descriptive and unadjusted for multiple comparisons.","같은 시드 "+c.n+"쌍의 평균이다. 하락폭이 음수이면 압축 후 점수가 더 높았다. Q75는 헤더를 공유해도 정확도가 같고 용량은 14.86MB가 된다. 신뢰구간은 두 파일을 직접 비교한 값으로, 다중 비교 보정을 하지 않았다.");
    const actions=scores.querySelector(".jp-action");
    actions.replaceChildren();
    for(const [file,content] of Object.entries(measurements.csv)){
      const a=document.createElement("a");
      a.href="data:text/csv;base64,"+content;
      a.download=file+".csv";
      a.textContent=({files:text("File sizes","파일별 결과"),models:text("All models","전체 모델"),against_y34:text("Against DCT","DCT와 차이"),paired:text("Per seed","시드별 결과")})[file]+" CSV ↓";
      actions.append(a);
    }
  }
  table();
}
document.addEventListener("experiment-language",jpegView);
jpegView();
