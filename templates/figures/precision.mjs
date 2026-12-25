// One selected prompt from The Illusion of Precision. All four rows start
// from the same FP32 forward pass, including tokens outside the top three.
import { readFileSync } from "node:fs";

const folder = new URL("../../assets/files/precision/evidence/", import.meta.url);
const read = name => readFileSync(new URL(name, folder));
const close = (a,b) => Math.abs(a-b) < 1e-8;

export function parisReplay(bf16) {
  const data = JSON.parse(read("paris-replay.json"));
  const step = 120000;
  const {top,casts} = data.checks.find(r=>r.step===step);
  const logits = read(`paris-${step}.f32`);
  const target = data.target_id;
  const [,rome,france] = top.map(token=>token[1]);
  if (logits.length!==50304*4 || target!==7785 || top[0][1]!==target ||
      top.slice(0,3).map(token=>token[0].trim()).join()!=="Paris,Rome,France" ||
      top.slice(0,3).map(token=>token[2].toFixed(3)).join()!=="666.509,665.373,663.920" ||
      top.slice(0,3).map(token=>token[3]).join()!=="668,664,664" ||
      top.some(([,id,a,b])=>logits.readFloatLE(id*4)!==a || bf16(a)!==b)) {
    throw new Error("Verify the capital-list prompt and Pythia logits.");
  }
  const raw = Float64Array.from({length:logits.length/4}, (_,i)=>logits.readFloatLE(i*4));
  const rounded = raw.map(bf16);
  let norm0, unit0;
  const rows = ["before","target_only","non_target_only","all"].map(key=>{
    const z = raw.map((v,i)=>{
      const subset = i===target ? "target_only" : "non_target_only";
      return key==="all" || key===subset ? rounded[i] : v;
    });
    if (z.some((v,i)=>i!==target && v>=z[target])) throw new Error("Paris must remain the sole winner.");
    const weights = z.map(x=>Math.exp(x-z[target]));
    const sum = weights.reduce((s,v)=>s+v,0);
    const g = weights.map(w=>w/sum);
    const prob = [g[target],g[rome],g[france]];
    g[target]-=1;
    const norm = Math.sqrt(g.reduce((s,v)=>s+v*v,0));
    const unit = g.map(v=>v/norm);
    norm0 ??= norm;
    unit0 ??= unit;
    // The half-angle formula also works for the nearly collinear pair.
    const distance = sign => Math.sqrt(unit.reduce((s,v,i)=>s+(v+sign*unit0[i])**2,0));
    const degrees = 360/Math.PI * Math.atan2(distance(-1),distance(1));
    const ratio = norm/norm0;
    if (key!=="before" && (!close(casts[key].angle_deg,degrees) || !close(casts[key].norm_ratio,ratio))) {
      throw new Error("Mismatch with paris-replay.json at "+key);
    }
    return {key,prob,ratio,degrees:degrees < 1e-9 ? 0 : degrees, odds:prob[1]/prob[2]};
  });
  const [before,only,others,all] = rows;
  if (only.degrees!==0 || !close(others.degrees,all.degrees) || !close(others.odds,1) ||
      !close(only.odds,before.odds) || all.degrees.toFixed(2)!=="13.22" ||
      (only.ratio*100).toFixed(1)!=="38.6" || before.odds.toFixed(2)!=="4.28") {
    throw new Error("Review the worked essay and counterfactual examples.");
  }
  return {step,top,rows,prompt:data.prompt};
}

// Same horizontal reference for all three interventions. Directions lie in
// the plane spanned by g and the gradient after rounding the rival logits.
export function gradientPlot(replay, lang, compact, {ink,gray,accent}) {
  const t = (en,ko) => lang==="ko" ? ko : en;
  const names = t(["None (FP32)","Paris only","Others only","All logits"],
                  ["없음 (FP32)","Paris만","오답만","전체"]);
  const W=compact?350:650, left=compact?88:148, span=compact?113:245;
  const lengthX=compact?279:536, angleX=W-7;
  const gap=compact?54:74, y0=compact?59:72, H=compact?256:346;
  const rowY=i=>y0+i*gap;
  const dim="#545357";
  const label=(x,y,value,size,fill=ink,weight=400,align="start")=>
    `<text x="${x}" y="${y}" text-anchor="${align}" font-size="${size}" fill="${fill}" font-weight="${weight}">${value}</text>`;
  const title=t("Paris stays first in every row","어느 행에서도 Paris가 단독 1위다");
  const desc=replay.rows.map(({degrees,ratio},i)=>
    `${names[i]} · ${ratio.toFixed(3)}× · ${degrees.toFixed(2)}°`).join(". ");
  const fs=compact?12:14, yy=compact?19:21;
  const headings=[
    label(5,yy,t("BF16 cast","BF16 저장"),fs,dim,600),
    label(left+span/2,yy,t("Logit gradient","로짓 그래디언트"),fs,dim,600,"middle"),
    label(lengthX,yy,t("Length","길이"),fs,dim,600,"end"),
    label(angleX,yy,t("Turn","회전각"),fs,dim,600,"end")
  ].join("");
  const arrows=replay.rows.map(({ratio,degrees},i)=>{
    const len=span*ratio, color=i===0?ink:accent;
    const y=rowY(i)+len*Math.sin(degrees*Math.PI/180)/2;
    const head=compact?8:10, rise=compact?4:5;
    const numSize=compact?14:18, baseY=rowY(i)+(compact?5:6);
    const base=i ? `<path d="M${left} ${y}h${span}" stroke="${gray}" stroke-dasharray="3 3" stroke-width="1.4"/>`:"";
    return `<g>
    ${label(5,baseY,names[i],compact?13:16,ink,i?500:600)}
    ${base}
    <g transform="translate(${left} ${y}) rotate(${-degrees})">
      <path d="M0 0H${len-head+1}" stroke="${color}" stroke-width="${compact?2:2.5}"/>
      <path d="M${len} 0l-${head} -${rise}v${rise*2}Z" fill="${color}"/>
    </g>
    <circle cx="${left}" cy="${y}" r="${compact?2.5:3}" fill="${color}"/>
    ${label(lengthX,baseY,ratio.toFixed(3)+"×",numSize,ink,500,"end")}
    ${label(angleX,baseY,degrees.toFixed(2)+"°",numSize,degrees?accent:ink,degrees?700:500,"end")}
  </g>`;
  }).join("\n");
  const svg=`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" lang="${lang}" aria-label="${title}. ${desc}" font-family="Arial, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif" style="font-variant-numeric:tabular-nums">
  <title>${title}</title><desc>${desc}</desc>
  <rect width="${W}" height="${H}" fill="white"/>
  ${headings}
  <path d="M0 ${yy+13}H${W}" stroke="${gray}"/>
  <path d="M${left} ${rowY(0)}V${H-15} M${left+span} ${rowY(0)}V${H-15}" stroke="${gray}" stroke-dasharray="2 4"/>
  ${arrows}
</svg>`;
  return {W,H,svg,desc:title+". "+desc};
}
