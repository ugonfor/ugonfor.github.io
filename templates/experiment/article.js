// A local reader can pause the cover and keep that choice across languages.
// Show the final still with no script, on paper or with reduced motion.
const reduceCover=matchMedia("(prefers-reduced-motion: reduce)");
let paused=reduceCover.matches;
function coverState(){
  const cover=article.querySelector(".q-cover");
  const btn=cover?.querySelector(".q-play");
  if(!btn)return;
  cover.classList.toggle("q-playing",!reduceCover.matches||!paused);
  cover.classList.toggle("q-paused",paused);
  const ko=cover.closest("[lang]").lang==="ko";
  btn.hidden=false;
  btn.textContent=paused?"▶":"Ⅱ";
  btn.setAttribute("aria-label",paused?(ko?"표지 재생":"Play cover"):(ko?"표지 일시정지":"Pause cover"));
  btn.onclick=()=>{paused=!paused;coverState()};
}
reduceCover.addEventListener("change",e=>{paused=e.matches;coverState()});
document.addEventListener("experiment-language",coverState);
coverState();

// Use the union of observed x values. An absent run at a coordinate stays
// blank. The mobile and desktop plots share the same keyboard selection.
const selections=new Map();
function inspectFigures(){
  for(const probe of article.querySelectorAll(".q-inspect")){
    const figure=probe.closest("figure"), input=probe.querySelector("input");
    const output=probe.querySelector("output");
    const strips=[...article.querySelectorAll(`.q-stages[data-for="${figure.id}"]`)].map(host=>[host,JSON.parse(host.dataset.frames)]);
    const upper=strips.length?probe.querySelector("label").cloneNode(true):null;
    if(upper){
      const parent=strips[0][0].closest(".q-setups");
      const id=figure.id;
      const old=parent.parentNode.querySelector(`label[data-stage-for="${id}"]`);
      if(old)old.remove();
      upper.dataset.stageFor=id;
      upper.className="q-stage-filter";
      upper.querySelector("input").oninput=e=>select(+e.target.value);
      parent.before(upper);
    }
    const plots=[...figure.querySelectorAll(".q-plot svg")];
    const curves=JSON.parse(probe.dataset.values);
    const xs=[...new Set(curves.flatMap(row=>row.pts.map(p=>p[0])))].sort((a,b)=>a-b);
    const fmt=x=>Number(x.toPrecision(8)).toString().replace(/^-/,"−");
    const labels=curves.map(row=>{
      row.lookup=new Map(row.pts);
      const tag=document.createElement("span");
      tag.style.color=row.color;
      return tag;
    });
    output.replaceChildren(...labels);
    function select(index){
      const a=xs[index];
      input.value=index;
      selections.set(figure.id,index);
      probe.querySelector("b").textContent=fmt(a);
      if(upper){
        const slider=upper.querySelector("input");
        slider.value=index;
        slider.setAttribute("aria-valuetext",fmt(a));
        upper.querySelector("b").textContent=fmt(a);
      }
      const values=curves.map((row,i)=>{
        const y=row.lookup.get(a);
        labels[i].textContent=row.label+"  "+(y===undefined?"—":fmt(y));
        return y;
      });
      for(const [host,data] of strips){
        const i=data.xs.indexOf(a);
        host.innerHTML=i<0?"—":stageStrip(data,i,host.closest("[lang]").lang==="ko");
      }
      input.setAttribute("aria-valuetext",fmt(a)+" · "+labels.map(l=>l.textContent).join(", "));
      for(const chart of plots){
        const {left,right,top,bottom,xs,ys}=chart.dataset;
        const [lo,hi]=xs.split(",").map(Number),[min,max]=ys.split(",").map(Number);
        const x=+left+(right-left)*(a-lo)/(hi-lo);
        let cursor=`<path d="M${x},${top}V${bottom}" fill="none" stroke="#37393d" stroke-opacity=".75" stroke-dasharray="2 3"/>`;
        for(const [i,v] of values.entries())if(v!==undefined){
          const y=+bottom-(bottom-top)*(v-min)/(max-min);
          cursor+=`<circle cx="${x}" cy="${y}" r="${6.5+i%3*1.7}" stroke="${curves[i].color}" stroke-width="1.5" fill="none"/>`;
        }
        chart.querySelector(".q-cursor").innerHTML=cursor;
      }
    }
    for(const chart of plots){
      const [lo,hi]=chart.dataset.xs.split(",").map(Number);
      const focus=e=>{
        const bounds=chart.getBoundingClientRect();
        const x=chart.viewBox.baseVal.width*(e.clientX-bounds.left)/bounds.width;
        const v=lo+(hi-lo)*(x-chart.dataset.left)/(chart.dataset.right-chart.dataset.left);
        let a=0,b=xs.length-1;
        while(a<b){
          const m=(a+b)>>1;
          if(v<(xs[m]+xs[m+1])/2)b=m;
          else a=m+1;
        }
        if(Number(input.value)!==a)select(a);
      };
      chart.onpointerdown=focus;
      chart.onpointermove=e=>{if(e.pointerType==="mouse"||e.buttons)focus(e)};
    }
    input.oninput=()=>select(+input.value);
    probe.hidden=false;
    select(selections.get(figure.id)??Number(input.value));
  }
}
document.addEventListener("experiment-language",inspectFigures);
inspectFigures();

// Filter only the table below a question. Attribution and the overall
// record are invariant under filtering and switching editions.
const filters=new Map();
function runFilters(){
  for(const select of article.querySelectorAll(".q-filter select")){
    const key=select.dataset.question,table=select.closest("details").querySelector("table");
    select.closest("label").hidden=false;
    select.value=filters.get(key)||"";
    select.onchange=()=>{
      filters.set(key,select.value);
      for(const body of table.tBodies){
        const rows=[...body.querySelectorAll("tr[data-figures]")];
        for(const row of rows)row.hidden=!!select.value&&!row.dataset.figures.split(" ").includes(select.value);
        body.hidden=rows.every(r=>r.hidden);
      }
    };
    select.onchange();
  }
}
document.addEventListener("experiment-language",runFilters);
runFilters();
