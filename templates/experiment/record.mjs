// Question order determines attribution. Figure IDs, never headings or
// localized labels, connect an observation to its question.
const escape = value => String(value).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll('"',"&quot;").replaceAll(">","&gt;");
const check = (test,msg) => { if (!test) throw new Error("Experiment plan: "+msg); };
const bilingual = pair => Array.isArray(pair) && pair.length===2 && pair.every(x=>typeof x==="string"&&x.trim());
const canonical = o => JSON.stringify(o,(_,v)=>v&&typeof v==="object"&&!Array.isArray(v)?
  Object.fromEntries(Object.entries(v).sort(([a],[b])=>a.localeCompare(b))):v);

export function plannedRuns(plan,data,listed) {
  check(plan.format==="ugonfor-experiments/v1" && plan.figures[plan.cover],"missing cover figure");
  const runs=new Map();
  for(const [id,spec] of Object.entries(plan.figures)){
    check(/^[1-9]\d*$/.test(id) && [spec.title,spec.x,spec.y].every(bilingual), "invalid axes for "+id);
    check(Object.keys(spec.series).length>0,"empty series list");
    for(const [key,s] of Object.entries(spec.series)){
      check(!s.highlight||["first-change","first-zero"].includes(s.highlight),"unknown highlight on "+id);
      check(!s.setup||/^[a-z0-9][a-z0-9_-]*$/.test(s.setup),"invalid setup on "+id);
      check(/^[a-z0-9][a-z0-9_-]*$/.test(key) && ["baseline","main","control"].includes(s.role)
        && bilingual(s.label) && bilingual(s.method) && (!s.stages||s.stages.every(bilingual)), "invalid series "+key);
    }
  }
  for(const spec of plan.runs) {
    check(!runs.has(spec.id) && /^[a-z0-9][a-z0-9_-]*$/.test(spec.id) && spec.name && spec.name_ko, "invalid or repeated run ID");
    check(spec.figures?.length && spec.figures.every(i=>Number.isInteger(i)&&plan.figures[i]),"missing figure for "+spec.id);
    check(!spec.group||bilingual(spec.group),"name the run group in both editions");
    check(new Set(spec.figures).size===spec.figures.length,"repeated figure for "+spec.id);
    check(!spec.points,"place measurements in the results file");
    check(!spec.status||["Planned","Running","Queued"].includes(spec.status),"use the record for completed measurements");
    runs.set(spec.id,{status:"Planned",...spec});
  }
  for(const item of data.other_compute||[]){
    const {seconds,gpus=0,device}=item;
    check(Number.isFinite(seconds)&&seconds>=0&&Number.isInteger(gpus)&&gpus>=0&&(!gpus||device&&device!=="CPU"),
      "invalid duration or device in other_compute");
  }
  const found=new Set(),curves=new Set();
  for(const row of data.records) {
    const r=runs.get(row.id);
    check(r && !found.has(row.id),"missing or duplicate run "+row.id);
    found.add(row.id);
    check(canonical(row.params||{})===canonical(r.params||{}) && canonical(row.figures)===canonical(r.figures),"stale inputs for "+row.id);
    check(["Finished","Running","Queued","Planned","Failed"].includes(row.status),"invalid run state");
    if(row.status==="Finished"){
      check(Object.keys(row.frames||{}).every(id=>row.points[id]),"trace for a missing figure");
      check(Number.isFinite(row.seconds) && row.seconds>=0 && Number.isFinite(Date.parse(row.start)),"missing timing for "+row.id);
      check(Object.keys(row.points).length===r.figures.length,"unassigned measurements");
      for(const id of r.figures) {
        check(row.points[id] && Object.keys(row.points[id]).length, "missing series in "+row.id);
        check(Object.keys(row.frames?.[id]||{}).every(k=>row.points[id][k]),"trace for an unmeasured series");
        for(const [key,pts] of Object.entries(row.points[id])){
          const k=id+"/"+key;
          check(!curves.has(k) && Object.hasOwn(plan.figures[id].series,key),"unknown or duplicate curve "+k);
          curves.add(k);
          const trace=row.frames?.[id]?.[key], count=plan.figures[id].series[key].stages?.length;
          if(trace)check(count && Array.isArray(trace) && trace.length===pts.length && trace.every(frame=>
            Array.isArray(frame)&&frame.length===count&&frame.every(pair=>Array.isArray(pair)&&pair.length===2&&pair.every(Number.isFinite))),
            "expected one measured pair per stage and x for "+k);
          check(Array.isArray(pts) && pts.length && pts.every((point,index)=>Array.isArray(point)&&point.length===2 &&
            point.every(Number.isFinite) && (!index||point[0]>pts[index-1][0])), "expected increasing [x,y] in "+k);
        }
      }
    } else check(!row.points && !row.frames,"pending runs cannot supply points");
    runs.set(row.id,{...r,...row,name:r.name,name_ko:r.name_ko});
  }
  const records=[...runs.values()];
  for (const r of records) {
    check(r.gpus==null || (Number.isInteger(r.gpus)&&r.gpus>=0 && (!r.gpus||r.device&&r.device!=="CPU")), "invalid device count");
    if(r.start)check(typeof r.start==="string"&&/(Z|[+-]\d\d:\d\d)$/.test(r.start)&&Number.isFinite(Date.parse(r.start)), "invalid run start");
    if(r.seconds!=null)check(Number.isFinite(r.seconds)&&r.seconds>=0,"invalid duration");
    for(const url of [r.code,r.log].filter(Boolean)){
      const source=new URL(url);
      check(source.protocol==="https:" && !source.username && !source.password,"use absolute public source links");
    }
  }
  if(listed) {
    check(records.every(r=>r.status==="Finished"),"finish all runs before publication");
    for(const [id,spec] of Object.entries(plan.figures))
      for(const key of Object.keys(spec.series))check(curves.has(id+"/"+key),"unmeasured "+key);
  }
  return records;
}

function displayCost(rows,ko) {
  const costs=new Map();
  for (const r of rows) {
    if(!Number.isFinite(r.seconds))continue;
    const unit=r.gpus?r.device+"·h":(ko?"초":"s");
    const value=r.gpus?r.gpus*r.seconds/3600:r.seconds;
    costs.set(unit,(costs.get(unit)||0)+value);
  }
  return [...costs].map(([unit,v])=>Number(v.toPrecision(4))+" "+escape(unit)).join(" + ");
}

export function runsFor(q,ko,files,summary=false) {
  const previous=q.runs.filter(r=>!q.newRuns.includes(r));
  const rows=summary?q.newRuns:[...q.newRuns,...previous];
  const t=(en,kr)=>ko?kr:en;
  const reused=summary&&!rows.length&&q.runs.length;
  const label=summary?`${q.n}. ${escape(q.name)}`:t("Runs behind this question","이 질문에 쓴 실행");
  const count=t(rows.length+(rows.length===1?" run":" runs"),rows.length+"회");
  const reuse=previous.length&&!summary?t(previous.length+" reused","재사용 "+previous.length+"회"):"";
  const title=reused?t("Reused","재사용"):[count,reuse,displayCost(rows.filter(r=>r.status==="Finished"),ko)].filter(Boolean).join(" · ");
  const status={Running:t("Running","실행 중"),Queued:t("Queued","대기 중"),Planned:t("Planned","예정"),Failed:t("Failed","실패")};
  const stamps=s=>new Date(s).toISOString().slice(5,16).replace("T"," ");
  const columns=ko?["실험 조건","장치","시간","시작 (UTC)","그림","코드","로그"]:
    ["Run","Device","Time","Start (UTC)","Figures","Code","Log"];
  const link=(href,name)=>href?`<a href="${escape(href)}" target="_blank" rel="noopener noreferrer">${name}</a>`:"—";
  const cells=r=>{
    const device=r.gpus?r.gpus+" × "+r.device:r.device||"—";
    const runtime=r.status==="Finished"?displayCost([r],ko):status[r.status];
    const source=r.code?link(r.code,t("code","코드")):files.code?`<a href="#files">run.py</a>`:"—";
    const tag=previous.includes(r)?` <small>${t("Reused","재사용")}</small>`:"";
    return [escape(ko?r.name_ko:r.name)+tag,escape(device),runtime,
      r.start?stamps(r.start):"—",r.figures.map(i=>`<a href="#fig-${i}">${i}</a>`).join(", "),source,link(r.log,t("run","기록"))];
  };
  const options=q.figures.map(id=>`<option value="${id}">${t("Figure ","그림 ")}${id}</option>`).join("");
  const filter=!summary && q.figures.length>1 ? `<label class="q-filter" hidden>${t("Show runs for","그림별 실행")}
    <select data-question="${q.id}"><option value="">${t("All figures","모든 그림")}</option>${options}</select></label>`:"";
  const groups=new Map();
  for(const r of rows){
    const spec=files.plan.runs.find(v=>v.id===r.id);
    const group=spec.group?.[+ko]||"";
    const key=group?(previous.includes(r)?"reuse/":"new/")+group:"run/"+r.id;
    if(!groups.has(key))groups.set(key,{group,runs:[]});
    groups.get(key).runs.push(r);
  }
  const contents=[...groups.values()].map(({group,runs})=>{
    const heading=group?`<tr><th colspan="7" scope="rowgroup">${escape(group)}</th></tr>`:"";
    const entries=runs.map(r=>`<tr data-figures="${r.figures.join(" ")}">${cells(r).map((v,i)=>`<td data-label="${columns[i]}">${v}</td>`).join("")}</tr>`);
    return `<tbody>${heading}${entries.join("")}</tbody>`;
  }).join("");
  const content=reused?`<a href="#${q.id}">${t("See the original runs for this question","이 질문에 쓰인 기존 실행 보기")}</a>`:
    rows.length?`${filter}<table><thead><tr>${columns.map(c=>`<th scope="col">${c}</th>`).join("")}</tr></thead>${contents}</table>`:
      t("No new runs.","추가 실행 없음");
  return `<details class="q-runs"><summary><span>${label}</span><small>${title}</small></summary>${content}</details>`;
}

export function totals(rows,ko,extra=[]) {
  const cost=displayCost(rows.filter(r=>r.status==="Finished"),ko);
  const other=displayCost([...extra,...rows.filter(r=>r.status==="Failed")],ko);
  const finished=rows.filter(r=>r.status==="Finished").length;
  return `<p class="q-total">${ko?"완료한 실행":"Completed runs"} · ${finished} / ${rows.length}${cost?" · "+cost:""}</p>`+
    (other?`<p class="q-other">${ko?"기타 연산":"Other compute"} · ${other}</p>`:"");
}
