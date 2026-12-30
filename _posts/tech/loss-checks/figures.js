// Render directly from the same bytes available under Code and data.
const $ = id => document.getElementById(id);
const L = (en, ko) => document.querySelector(".exp-edition").lang === "ko" ? ko : en;
const records = new Map(experiment.records.map(r => [r.name,r.data]));
const versions = experiment.environments.map(e=>e.torch);
const get = (name, device="cpu", dtype="float32", v="2.16.0") =>
  records.get([v,device,dtype,name].join(" · "));
const ref = experiment.reference;
const fmt = x => x === 0 ? "0" : Math.abs(x) >= .001 ?
  Number(x.toPrecision(6)).toString().replace("-","−") : x.toExponential(4).replace(/-/g,"−");
const units = x => x===0 ? "0" : (x*1e8).toFixed(2).replace("-", "−");
const gapText = i => String(ref.fine[i].gap);
const table = (cols, rows, label) =>
  '<div class="record-scroll lc-table"><table class="exp-data"><caption>'+label+
  '</caption><thead><tr>'+cols.map(c=>'<th scope="col">'+c+'</th>').join("")+
  '</tr></thead><tbody>'+rows.map(row=>'<tr><th scope="row">'+row[0]+'</th>'+
    row.slice(1).map((v,i)=>'<td data-field="'+cols[i+1]+'">'+v+'</td>').join("")+'</tr>').join("")+'</tbody></table></div>';
const high = x => '<strong class="lc-highlight">'+x+'</strong>';
const column = n => L("Col. ","") + (n+1) + L("","번");
const band = ref.fine.map((h,i)=>h.first===1 && h.last>1?i:null).filter(i=>i!==null);
const ink="var(--fig-ink)", red="var(--fig-accent)", gray="var(--fig-gray)";
let version="2.16.0", device="cpu", current=64, moving=64;
const reduced=matchMedia("(prefers-reduced-motion: reduce)");
let running = false, clock = 0, from = 0;
function plot(id, v, dev) {
  const node = $(id);
  const data=get("order",dev,"float32",v).ce;
  const col=data.loss[64].findIndex(x=>x>0);
  const others=[0,1,2].filter(x=>x!==col);
  const a=data.loss.map(l=>l[others[0]]), b=data.loss.map(l=>l[col]);
  const width=Math.max(284,Math.floor(node.clientWidth)), tight=width<480;
  const height=tight?220:247, top=29, bottom=height-36;
  const X=i=>34+i*(width-49)/128, Y=y=>bottom-(bottom-top)*(y*1e8)/24;
  const path=values=>values.map((y,i)=>(i?"L":"M")+X(i).toFixed(2)+" "+Y(y).toFixed(2)).join("");
  const legend = [L("Reference","기준"),others.map(column).join(" · "),column(col)];
  const label=L("Loss (×10⁻⁸ nats)","손실 (×10⁻⁸ nat)");
  const gap=L("Logit gap","점수 차이");
  let svg='<svg role="img" aria-label="'+label+' · '+gap+'" viewBox="0 0 '+width+' '+height+'">'+
    '<rect x="'+X(band[0]-.5)+'" y="'+top+'" width="'+(X(band.at(-1)+.5)-X(band[0]-.5))+
    '" height="'+(bottom-top)+'" fill="var(--fig-accent-wash)"/>';
  const line=(x1,y1,x2,y2,color,dash="")=>'<line x1="'+x1+'" y1="'+y1+'" x2="'+x2+'" y2="'+y2+
    '" stroke="'+color+'" stroke-dasharray="'+dash+'"/>';
  const text=(x,y,s,anchor="middle")=>'<text x="'+x+'" y="'+y+'" text-anchor="'+anchor+'">'+s+'</text>';
  svg+=text(0,15,label,"start")+text(width-1,15,gap+" →","end");
  for (const y of [0,6,12,18,24]) svg+=line(X(0),Y(y/1e8),X(128),Y(y/1e8),gray)+text(24,Y(y/1e8)+4,y,"end");
  for (const i of [0,32,64,96,128]) svg+=text(X(i),bottom+24,gapText(i));
  const curve=(values,color,weight,dash="")=>'<path fill="none" d="'+path(values)+'" stroke="'+color+
    '" stroke-width="'+weight+'" stroke-dasharray="'+dash+'" stroke-linejoin="round"/>';
  svg+=curve(b,"var(--fig-axis)",3.5)+curve(a,red,2.5,"7 4")+curve(ref.fine.map(h=>h.loss),ink,1.8);
  svg+='<g class="cursor"><line y1="'+top+'" y2="'+bottom+'" stroke="'+ink+
    '" stroke-dasharray="2 3"/><circle class="b" r="5" stroke="'+ink+'" fill="white" stroke-width="1.5"/>'+
    '<path class="a" d="M0 -5.5L5.5 0L0 5.5L-5.5 0Z" fill="'+red+'"/><circle class="truth" r="3.5" fill="'+ink+'"/></g></svg>';
  node.innerHTML=svg+'<div class="lc-legend">'+legend.map((s,i)=>'<div><span class="series s'+i+'">'+s+
    '</span><strong></strong></div>').join("")+'</div>';
  const cursor=node.querySelector(".cursor"), numbers=node.querySelectorAll(".lc-legend strong");
  return i=>{
    cursor.setAttribute("transform","translate("+X(i)+" 0)");
    cursor.querySelector(".b").setAttribute("cy",Y(b[i]));
    cursor.querySelector(".truth").setAttribute("cy",Y(ref.fine[i].loss));
    cursor.querySelector(".a").setAttribute("transform","translate(0 "+Y(a[i])+")");
    [ref.fine[i].loss,a[i],b[i]].forEach((y,j)=>numbers[j].textContent=units(y));
  };
}
let showCover, showStatic;
function drawPositions() {
  const h=ref.fine[current], data=get("order",device,"float32",version);
  const rows = data.ce.loss[current].map((y,j)=>{
    const g=data.ce.gradients[current][j];
    return [column(j),units(y),units(g[0]),units(g[0]+g[1]+g[2])];
  });
  rows.push([L("Reference","기준"),units(h.loss),units(h.target),"0"]);
  $("positions-table").innerHTML=table([L("Target","정답"),L("Loss","손실"),L("Target grad","정답 미분값"),"Σg"],rows,
    L("Loss and derivatives","손실과 미분값")+" · ×10⁻⁸");
  $("gap-value").textContent=gapText(current);
  $("gap").setAttribute("aria-valuetext",gapText(current));
  $("gap").value=current;
  showStatic(current);
}

function proofTable() {
  const h=ref.fine[64], a=get("unequal");
  const matched=experiment.environments.flatMap(e=>e.devices.map(dev=>{
    const t=get("unequal", dev,"float32",e.torch);
    return t.loss.every((x,i)=>{
      const expect=ref.pairs[Math.floor(i/6)].split && t.labels[i]===t.predicted_column;
      return (x>0)===expect && (t.target[i]<0)===expect;
    });
  })).filter(Boolean).length;
  const zeros=a.loss.filter(v=>v===0).length;
  const half=records.get("Binary16 · exact rational enumeration");
  const queries=records.get("Z3 · FP32 RNE").queries;
  const example=queries.find(r=>r.query==="order_split").witness;
  $("proof-output").innerHTML=table([L("Order","순서"),L("FP32 sum","FP32 합")],
    [["(1 + u) + u",h.first],["1 + (u + u)",high(h.last)]],"u ≈ "+fmt(h.u))+
    table([L("Z3 query","Z3 질의"),L("Result","결과")],[
      [L("Can order split the two sums?","두 순서가 갈리는 입력이 있나?"),queries[0].result.toUpperCase()],
      [L("Exception inside the band?","구간 안에서 예외가 있나?"),queries[1].result.toUpperCase()],
      [L("Same split outside the band?","구간 밖에도 같은 현상이 있나?"),queries[2].result.toUpperCase()],
      [L("Failure of the unequal-tail rule?","두 오답이 다를 때 규칙이 깨지나?"),queries[3].result.toUpperCase()]
    ],L("A solver witness","솔버가 찾은 예")+" · u = "+example.u.hex)+
    '<p class="lc-foot">'+L("SAT supplies an example. UNSAT excludes it under the stated assumptions.",
    "SAT는 조건을 만족하는 예가 있다는 뜻이고, UNSAT는 주어진 전제 아래 그런 예가 없다는 뜻이다.")+'</p>'+
    table([L("Test","대조"),L("Result","결과")],[
      [L("Unequal rivals · zero / nonzero","서로 다른 오답 · 0 / 양수"),zeros+" / "+(a.loss.length-zeros)],
      [L("All predictions matched","예측이 모두 맞은 환경"),matched+" / "+experiment.environments.reduce((s,e)=>s+e.devices.length,0)],
      [L("FP16 · zeros after subtraction","FP16 · 빼서 0이 된 값"),half.zeros.subtract+" / "+half.count],
      [L("FP16 · zeros using the residual","FP16 · 나머지를 써서 0이 된 값"),half.zeros.residual+" / "+half.count]
    ],L("Transfer and enumeration","추가 입력과 전수 검사"));
}

function knownTable() {
  const gap=Number($("control-gap").value), i=ref.gaps.indexOf(gap);
  const labels={CE:"CE",log_softmax:"−log_softmax",LCE:"LCE",chunked:L("Chunked","청크 LCE"),tail:"log1p"};
  const rows=get("single").filter(z=>z.gap===gap&&z.target==="index"&&z.reduction==="mean")
      .sort((a,b)=>Object.keys(labels).indexOf(a.path)-Object.keys(labels).indexOf(b.path))
      .map(v=>[labels[v.path],fmt(v.loss),fmt(v.gradient[0]),fmt(v.grad_sum)]);
  rows.push([L("Reference","기준"),fmt(ref.ce[i][0]),fmt(ref.ce[i][1]),"0"]);
  $("known").innerHTML=table([L("Path","경로"),L("Loss","손실"),L("Target grad","정답 미분값"),"Σg"],rows,
    L("One row · unit weight","한 행 · 가중치 1"));
  const types=["float16","bfloat16","float32","float64"];
  const first=(dev,kind)=>{
    const v=get("grid",dev,kind);
    if (!v) return "—";
    const j=v.grad.findIndex(g=>g[0]===0);
    return j===-1?"—":ref.gaps[j]+(Math.abs(ref.ce[j][1])<experiment.environments.at(-1).dtype[kind].tiny?" *":"");
  };
  $("precision").innerHTML=table([L("Input","입력"),"CPU","MPS"],
    types.map((type,j)=>[["FP16","BF16","FP32","FP64"][j],first("cpu",type),first("mps",type)]),
    L("First gap with a zero target gradient","정답 미분값이 0이 된 첫 간격"))+
    '<p class="lc-foot">'+L("* Subnormal reference. Dash means unmeasured.","* 기준값이 비정규수인 경우다. 줄표는 미측정이다.")+'</p>';
}
function otherTables() {
  const shift=get("shift");
  $("shifts").innerHTML=table([L("Shift","이동"),L("Stored as","저장"),L("Gap","간격"),L("Loss","손실"),"Σg"],
    shift.controls.map(x=>[x.shift===1048576?"2²⁰":x.shift,x.store==="bfloat16"?"BF16":"FP32",
      x.gap===0?high("0"):"1/32",x.loss.toFixed(6),fmt(x.grad_sum)]),"2.16.0 · CPU · FP32 CE");
  const j=ref.gaps.indexOf(18), versionLabel=L("Version","버전");
  const both = (name,fn) => versions.map(v=>[v,...["cpu","mps"].flatMap(dev=>fn(get(name,dev,"float32",v)))]);
  const rows=both("binary",b=>[...b.loss[j].map(units),units(b.grad[j][0])]);
  const py=ref.binary[j];
  rows.push([L("Reference","기준"),...[0,1].flatMap(()=>[units(py[0]),units(py[0]),units(py[1])])]);
  $("binary").innerHTML=["CPU","MPS"].map((dev,d)=>table(
    [versionLabel,"L(+18, 1)","L(−18, 0)","g(+18, 1)"],
    rows.map(row=>[row[0],...row.slice(1+3*d,4+3*d).map(x=>x==="0"?high("0"):x)]),
    dev+" · FP32 · ×10⁻⁸")).join("");
  const err=arr=>Math.max(...arr.map((v,i)=>Math.abs(v/ref.softplus[i][0]-1)));
  $("softplus").innerHTML=table([versionLabel,"CPU","MPS",L("MPS error","MPS 오차")],
    versions.map(v=>[v,...["cpu","mps"].map(dev=>units(get("binary",dev,"float32",v).softplus[j][0])),
    fmt(err(get("softplus","mps","float32",v).loss))]),
    L("Softplus(−18) ×10⁸ · maximum relative error on [−8, 8]","Softplus(−18) ×10⁸ · [−8, 8] 최대 상대오차"))+
    '<p class="lc-foot">'+L("FP32. The last column uses the 65-point grid only.","FP32 결과다. 마지막 열만 65개 격자점의 오차다.")+'</p>';
  $("teacher").innerHTML=table([L("Classes","클래스 수"),L("Stored q","저장한 q"),"CPU","MPS"],
    [2,3,4,8,4096].map(n=>{
      const row=get("uniform").find(q=>q.classes===n);
      return [n,n===3?get("teacher")[0].target[0].toFixed(9):"1/"+row.classes,
        ...["cpu","mps"].map(dev=>n===3?fmt(get("teacher",dev)[0].grad[0]):
          fmt(get("uniform",dev).find(q=>q.classes===n).max_abs_grad))];
    }),L("2.16.0 · FP32 · gradient of a single logit","2.16.0 · FP32 · 점수 한 개의 미분값"));
}

function cover() {
  $("cover-gap").value=moving;
  $("cover-gap").setAttribute("aria-valuetext",gapText(moving));
  $("cover-value").textContent=gapText(moving);
  showCover(moving);
}
function animate() {
  clearInterval(clock);
  $("play").textContent=running?L("Pause","일시정지"):L("Play","재생");
  if (!running) return;
  from=performance.now()-12000*Math.asin((moving-64)/64)/(2*Math.PI);
  clock=setInterval(()=>{
    if (document.hidden) return;
    const next=64+Math.round(64*Math.sin(2*Math.PI*(performance.now()-from)/12000));
    if(next!==moving) { moving=next; cover(); }
  },60);
}
function staticChart() {
  showStatic=plot("static-plot",version,device);
  drawPositions();
}
function redraw() {
  showCover=plot("moving","2.16.0","cpu");
  cover(); staticChart();
}
function bind() {
  $("version").innerHTML=versions.map(v=>'<option>'+v+'</option>').join("");
  $("version").value=version;
  $("device").value=device;
  $("version").onchange=e=>{version=e.target.value;staticChart();};
  $("device").onchange=e=>{device=e.target.value;staticChart();};
  $("gap").oninput=e=>{current=Number(e.target.value);drawPositions();};
  $("at17").onclick=()=>{current=64;drawPositions();};
  $("play").onclick=()=>{running=!running;animate();};
  $("cover-gap").oninput=e=>{running=false;moving=Number(e.target.value);animate();cover();};
  $("still").onclick=()=>{running=false;moving=64;animate();cover();};
  $("control-gap").onchange=knownTable;
  redraw(); animate(); proofTable(); knownTable(); otherTables();
}
bind();
document.addEventListener("experiment-language",bind);
window.addEventListener("resize",redraw);
reduced.addEventListener("change",()=>{if(reduced.matches){running=false;animate();}});
