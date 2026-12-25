// The still, the animated opening and the point inspector all read the same
// coordinates. A chart with no observations has labeled axes but no scale.
import {stageStrip} from "./stages.mjs";
const colors=["#29549b","#202124","#a54c18","#52756a","#69469a","#9a3657"];
// Keep the principal comparison blue across the cover, methods and plots.
function colorIndex(series,key) {
  const keys=Object.keys(series);
  const rank={main:0,baseline:1,control:2};
  return keys.sort((a,b)=>rank[series[a].role]-rank[series[b].role]).indexOf(key)%colors.length;
}
const formats=["","7 3","2 3","10 4 2 4","5 5","1 4"];
const text=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const num=x=>Math.round(x*100)/100;
const fmt=x=>Number(x.toPrecision(6)).toString().replace(/^-/,"−");
const range=(a,b,n)=>Array.from({length:n},(_,i)=>a+(b-a)*i/(n-1));

function ticks(a,b,n) {
  if (a===b) {
    const margin=Math.abs(a)*.1||1;
    a-=margin;b+=margin;
  }
  const rough=(b-a)/(n-1), e=10**Math.floor(Math.log10(rough));
  const inc=[1,2,2.5,5,10].find(k=>k*e>=rough)*e;
  const low=Math.floor(a/inc+1e-9),high=Math.ceil(b/inc-1e-9);
  return range(low,high,high-low+1).map(i=>+(i*inc).toPrecision(12));
}

const statusText=(state,ko)=>ko?({Running:"실행 중",Queued:"대기 중",Planned:"예정",Failed:"실패"})[state]:state;

function curves(plan,rows,id,ko) {
  const spec=plan.figures[id];
  const items=Object.entries(spec.series).map(([key,v])=>{
    const matches=rows.filter(r=>r.points?.[id]?.[key]);
    if(matches.length>1)throw new Error(`Duplicate series ${id}/${key}. Use a separate key per replicate.`);
    const label=v.label[+ko], pts=matches[0]?.points[id][key]||[];
    const index=colorIndex(spec.series,key);
    const mark=v.highlight==="first-zero"?pts.find(([,y])=>y===0):
      v.highlight==="first-change"?pts.find(([,y])=>y!==pts[0][1]):null;
    return {key,label,pts,mark,color:colors[index],pattern:formats[index]};
  });
  const state=rows.find(r=>r.status==="Running")||rows.find(r=>r.status!=="Finished");
  return {items,status:state?statusText(state.status,ko):"",title:spec.title[+ko],x:spec.x[+ko],y:spec.y[+ko]};
}

function chart(model,compact,cover,ko) {
  const {items,status,title,x,y}=model;
  const vals=items.flatMap(item=>item.pts);
  const w=compact?360:760,h=cover?(compact?182:399):(compact?235:360);
  const right=w-(compact?22:33);
  const top=compact?38:47, bottom=h-(compact?46:57);
  const fs=compact?11.5:14.5;
  const labels=(xx,yy,name,size=fs,align="middle",color="#52575d",bold=400)=>
    `<text x="${num(xx)}" y="${num(yy)}" font-size="${size}" text-anchor="${align}" fill="${color}" font-weight="${bold}">${text(name)}</text>`;
  const stroke=(x1,y1,x2,y2,c="#dadddf")=>`<path d="M${num(x1)},${num(y1)}L${num(x2)},${num(y2)}" stroke="${c}" fill="none"/>`;
  const domain=dim=>vals.length?ticks(Math.min(...vals.map(x=>x[dim])),Math.max(...vals.map(x=>x[dim])),compact?4:6):[];
  let xs=domain(0);
  const ys=domain(1);
  if(vals.length){
    const low=Math.min(...vals.map(p=>p[0])), high=Math.max(...vals.map(p=>p[0]));
    if(Number.isInteger(Math.log2(high-low)) && high-low>=4)xs=range(low,high,5);
  }
  const left=Math.max(compact?47:62,Math.max(...ys.map(v=>fmt(v).length),0)*fs*.59+10);
  const translate=(ticks,a,b)=>v=>a+(v-ticks[0])/(ticks.at(-1)-ticks[0])*(b-a);
  const X=translate(xs,left,right),Y=translate(ys,bottom,top);
  let base=labels(1,top-(compact?19:23),y,fs,"start");
  base+=labels((left+right)/2,h-8,x,fs+1,"middle","#26282c");
  for(const k of ys)base+=stroke(left,Y(k),right,Y(k),"#e7eaed")+labels(left-8,Y(k)+4,fmt(k),fs,"end");
  for(const k of xs)base+=stroke(X(k),bottom,X(k),bottom+4)+labels(X(k),bottom+fs+8,fmt(k));
  base+=stroke(left,top,left,bottom,"#858a8f")+stroke(left,bottom,right,bottom,"#858a8f");
  if(status)base+=labels(vals.length?right:(left+right)/2,vals.length?top-21:(top+bottom)/2,
    status,vals.length?fs:fs+3,vals.length?"end":"middle","#595e63",600);
  const paths=items.map(({pts,color,pattern,label},i)=>{
    if(!pts.length)return "";
    const d=pts.map(([a,b])=>[num(X(a)),num(Y(b))].join(",")).join("L");
    const marks=pts.length>180?[]:pts;
    const r=compact?2.6:3.4;
    return `<g aria-label="${text(label)}">
      <path d="M${d}" fill="none" stroke="${color}" stroke-linejoin="round" stroke-linecap="round" stroke-width="${compact?2:2.6}" ${pattern?'stroke-dasharray="'+pattern+'"':""}/>
      ${marks.map(([a,b])=>{
        const xx=num(X(a)), yy=num(Y(b));
        const glyph=i%2?`<rect x="${xx-r}" y="${yy-r}" width="${2*r}" height="${2*r}" transform="rotate(45 ${xx} ${yy})"`:`<circle cx="${xx}" cy="${yy}" r="${r}"`;
        return glyph+` fill="${color}" stroke="white" stroke-width=".8"><title>${text(label)} · ${fmt(a)}, ${fmt(b)}</title>${i%2?"</rect>":"</circle>"}`;
      }).join("")}</g>`;
  }).join("");
  const bands=[];
  const callouts=items.map(({mark,color})=>{
    if(!mark)return "";
    const [v,u]=mark,xx=num(X(v)), yy=num(Y(u));
    const flag=bands.every(a=>Math.abs(a-xx)>fs*(fmt(v).length+1));
    bands.push(xx);
    return `<path d="M${xx},${top}V${bottom}" stroke="${color}" stroke-dasharray="3 3" stroke-opacity=".68"/>`+
      `<circle cx="${xx}" cy="${yy}" r="${compact?4.6:6}" fill="white" stroke="${color}" stroke-width="1.8"/>`+
      `<circle cx="${xx}" cy="${yy}" r="2" fill="${color}"/>`+
      (flag?labels(xx,top-5,fmt(v),fs,"middle",color,700):"");
  }).join("");
  const alt=title+" · "+x+" / "+y+" · "+(status||items.map(r=>r.label).join(", "));
  return `<div class="q-plot ${compact?"q-small":"q-large"}">
    <svg data-left="${left}" data-right="${right}" data-bottom="${bottom}" data-top="${top}" data-xs="${xs[0]||0},${xs.at(-1)||0}" data-ys="${ys[0]||0},${ys.at(-1)||0}" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="${text(alt)}" font-family="Arial, Apple SD Gothic Neo, sans-serif">
      <rect width="100%" height="100%" fill="white"/>${base}
      <g class="q-trace">${paths}${callouts}</g><g class="q-cursor" aria-hidden="true"></g>
    </svg>
  </div>`;
}

export function resultChart(plan,rows,id,ko,cover=false) {
  const model=curves(plan,rows.filter(r=>r.figures.includes(Number(id))),id,ko);
  const hasPoints=model.items.some(r=>r.pts.length);
  const key=model.items.map(({label,color},i)=>`<span style="--q-color:${color}"><i aria-hidden="true">${i%2?"◆":"●"}</i> ${text(label)}</span>`).join("");
  const heading=cover?"":`<div class="q-metric">${text(model.title)}</div>`;
  const image=heading+`<div class="q-key">${key}</div>`+chart(model,false,cover,ko)+chart(model,true,cover,ko);
  if(cover) {
    return `<figure id="overview" class="q-cover">${image}${hasPoints?
      `<button type="button" class="q-play" hidden aria-label="${ko?"표지 일시정지":"Pause cover"}">Ⅱ</button>`:""}</figure>`;
  }
  const table=model.items.flatMap(r=>r.pts.map(([x,y])=>`<tr><td>${text(r.label)}</td><td>${fmt(x)}</td><td>${fmt(y)}</td></tr>`)).join("");
  const records=table?`<details class="q-data"><summary>${ko?"측정값":"Measurements"}</summary>
    <div tabindex="0" role="region" aria-label="${text(model.title)}"><table><thead><tr><th>${ko?"조건":"Setup"}</th><th>${text(model.x)}</th><th>${text(model.y)}</th></tr></thead>
    <tbody>${table}</tbody></table></div></details>`:"";
  let probe="";
  if(hasPoints){
    const xs=[...new Set(model.items.flatMap(r=>r.pts.map(p=>p[0])))].sort((a,b)=>a-b);
    const first=model.items.find(r=>r.mark)?.mark?.[0]??xs[0];
    const points=model.items.map(({pts,label,color})=>({label,color,pts}));
    probe=`<div class="q-inspect" data-values="${text(JSON.stringify(points))}" hidden>
      <label><span>${text(model.x)}</span><input type="range" min="0" max="${xs.length-1}" value="${xs.indexOf(first)}"><b></b></label>
      <output></output>
    </div>`;
  }
  return image+probe+records;
}

export function setupPanels(plan,rows,ids,seen,ko) {
  const role=ko?{main:"비교 방법",baseline:"기준 방법",control:"대조 조건"}:{main:"Main",baseline:"Baseline",control:"Control"};
  const panels=[];
  for(const id of ids){
    const fig=plan.figures[id];
    const traces=rows.flatMap(r=>Object.values(r.frames?.[id]||{}));
    const max=traces.reduce((m,frames)=>frames.reduce((v,stages)=>Math.max(v,...stages.map(([a,b])=>Math.abs(a-b))),m),0)||1;
    const initial=curves(plan,rows,id,ko).items.find(r=>r.mark)?.mark?.[0];
    for(const [key,item] of Object.entries(fig.series)){
      const name=item.setup||JSON.stringify(item.label);
      if(seen.has(name))continue;
      seen.add(name);
      const color=colors[colorIndex(fig.series,key)];
      const source=rows.find(r=>r.frames?.[id]?.[key]);
      let view="";
      if(source){
        const xs=source.points[id][key].map(([x])=>x),pairs=source.frames[id][key];
        const data={pairs,xs,max,x:fig.x[+ko],labels:item.stages.map(s=>s[+ko]),color};
        view=`<div class="q-stages" data-for="fig-${id}" data-frames="${text(JSON.stringify(data))}">${stageStrip(data,Math.max(0,xs.indexOf(initial)),ko)}</div>`;
      }else if(item.stages){
        const stages=item.stages.map(v=>`<span>${text(v[+ko])}</span>`).join('<i aria-hidden="true">→</i>');
        view=`<div class="q-flow">${stages}</div>`;
      }
      panels.push(`<div><small>${role[item.role]}</small><b style="--q-color:${color}">${text(item.label[+ko])}</b>
        ${view}<p>${text(item.method[+ko])}</p></div>`);
    }
  }
  return panels.length?`<div class="q-setups">${panels.join("")}</div>`:"";
}
