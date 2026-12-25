import {drawing,camera3D} from "./drawing.mjs";
import {landscape} from "./landscape.mjs";
import {parisPlate} from "./paris.mjs";
import {populationPlate} from "./population.mjs";
import {pairPlate} from "./pairs.mjs";
import {valuesPlate,orderPlate} from "./offsets.mjs";
import {createSpace} from "../space.mjs";
import {mountLab} from "./reader.mjs";

// All six server-rendered stills use the same functions, data and camera
// defaults as the interactive edition and its offline export.
function initialLab() {
  return {frame:6,scope:3,view:3,yaw:-28,pitch:34,check:7,cut:10,cell:1763,filter:0,
    pair:1763,gap:2,shift:6,terrace:1,projection:3,slice:16.0625,turn:0,tilt:0};
}

function renderLab(kind,d,s,lang,small,palette,mono=false) {
  const p=drawing(lang,small,palette,mono);
  if(kind==="paris")return parisPlate(p,d,s,landscape,camera3D);
  if(kind==="cohort")return populationPlate(p,d,s);
  if(kind==="pairs")return pairPlate(p,d,s);
  if(kind==="order")return orderPlate(p,d,s);
  if(kind==="values")return valuesPlate(p,d,s);
  if(kind!=="surface")throw new Error("Unknown figure "+kind);
  const space=createSpace(d.spatial,{ink:p.ink,accent:p.blue,gray:palette.gray});
  const state={...space.initial(),scene:"surface",lang,article:false,turn:s.turn,tilt:s.tilt,
    terrace:!!s.terrace,slice:s.slice,view:s.projection===3?1:0};
  const out=space.figure(state,small);
  const {z}=space.stats(),a=z[1],b=s.slice;
  const drag=s.projection===3?p.hit("rotate",0,0,small?600:580,510,"","grab"):"";
  const before=space.loss(a,b,false),after=space.loss(a,b,true);
  const desc=p.t(`At A = 16.0625 + 2⁻¹⁹ and B = ${b}, the loss changes from ${p.f(before,6)} to ${p.f(after,6)} nats after BF16 storage.`,
    `A = 16.0625 + 2⁻¹⁹, B = ${b}에서 BF16 저장 전후의 손실은 ${p.f(before,6)} → ${p.f(after,6)} nat이다.`);
  const svg=space.svg(out.b+drag,out.w,out.h,out.title,desc);
  return {W:out.w,H:out.h,svg,desc};
}

export function buildLab(tools,toy,palette) {
  const data={...tools.labData,toy};
  // The two-logit panels label exactly these input conditions and use the
  // first tie as a marker. Check all 140 rows before publishing the overlay.
  if(toy.length!==10 || toy.some((r,i)=>r.delta!==2**(i-7)||r.c.length!==14 ||
      r.c.some((c,j)=>{
        const [a,b]=r.stored[j];
        return c!==(j?2**(j-2):0) || b!==c || ![0,r.delta].includes(a-b) ||
          (a===b)!==(c>=256*r.delta) || r.centered[j]!==r.ref[j] ||
          Math.abs(Math.log1p(Math.exp(b-a))-r.raw[j])>1e-6;
      })))throw new Error("Check the two-token observations and tie boundary.");
  const json=JSON.stringify(data).replaceAll("<","\\u003c");
  const source=[drawing,camera3D,landscape,parisPlate,populationPlate,pairPlate,orderPlate,valuesPlate,
    createSpace,initialLab,renderLab,mountLab].map(String).join("\n");
  const js=`(()=>{\n${source}\nconst observations=${json};\nmountLab(observations,${JSON.stringify(palette)});\n})();\n`;
  tools.files["lab.js"]=js;
  tools.files["lab-data.json"]=json+"\n";
  const views={};
  const state=initialLab();
  for(const lang of ["ko","en"]){
    views[lang]={};
    for(const kind of ["paris","cohort","pairs","order","values","surface"]){
      const file="lab-"+kind+"."+lang;
      const draw=small=>renderLab(kind,data,state,lang,small,palette);
      const large=draw(false),small=draw(true);
      for(const [suffix,out] of [["",large],[".small",small]]){
        if(/(?:NaN|Infinity|undefined)/.test(out.svg))throw new Error("Check "+file+suffix);
        tools.files[file+suffix+".svg"]=out.svg+"\n";
      }
      views[lang][kind]={file,large,small};
    }
  }
  return {views,js};
}

export function labHost(kind,content) {
  return `<div class="uf-lab" data-lab="${kind}">
    <div class="uf-commands"></div>
    <div class="uf-canvas">${content}</div>
    <div class="uf-tools"></div>
  </div>`;
}

export function plate(tools,kind,lang,offline) {
  const {large,small,file}=tools.lab.views[lang][kind];
  const image=offline?
    `<div class="plate-wide">${large.svg}</div><div class="plate-small">${small.svg}</div>`:
    `<picture><source media="(max-width:759px)" srcset="${file}.small.svg" width="${small.W}" height="${small.H}">
       <img loading="${kind==="paris"?"eager":"lazy"}" src="${file}.svg" width="${large.W}" height="${large.H}" alt="${drawing(lang,false,{ink:"#131215",accent:"#29549b"}).safe(large.desc)}"></picture>`;
  return labHost(kind,image);
}
