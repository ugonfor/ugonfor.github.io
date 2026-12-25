// Each frame uses one saved FP32 forward pass. The reference and the three
// controls use binary64 for softmax, cross-entropy and vector arithmetic.
import { readFileSync } from "node:fs";

const folder = new URL("../../assets/files/precision/evidence/", import.meta.url);
const read = name => readFileSync(new URL(name, folder));
const close = (a,b) => Math.abs(a-b) < 1e-8;
const dot = (a,b) => a.reduce((sum,v,i)=>sum+v*b[i],0);
const norm = a => Math.sqrt(dot(a,a));

// The two unit axes span the FP32 and BF16 descent vectors. Changing only
// the target logit scales the descent, so both other controls lie here too.
// For every mesh vertex evaluate L(z+x*u+y*v) on the full vocabulary.
// exp(a + b) = exp(a)*exp(b) keeps the inner loop free of exponentials.
function section(z, target, u, v) {
  const nx=49, ny=37, h=1/8, x0=-1, y0=-2.25;
  const sums = new Float64Array(nx*ny);
  const ex = new Float64Array(nx);
  for (let i=0; i<z.length; i++) {
    const dx=u[i]-u[target], dy=v[i]-v[target];
    const start=z[i]-z[target]+x0*dx+y0*dy;
    const ax=Math.exp(h*dx), ay=Math.exp(h*dy);
    ex[0]=Math.exp(start);
    for (let c=1; c<nx; c++) ex[c]=ex[c-1]*ax;
    for (let row=0,b=1; row<ny; row++,b*=ay) {
      const offset=row*nx;
      for (let c=0; c<nx; c++) sums[offset+c]+=ex[c]*b;
    }
  }
  const loss=Array.from(sums,x=>+Math.log(x).toFixed(8));
  if (loss.some(x=>!Number.isFinite(x) || x<0)) throw new Error("Invalid loss surface.");
  return {nx,ny,h,x0,y0,loss};
}

export function parisReplay(bf16) {
  const data = JSON.parse(read("paris-replay.json"));
  const tokens = JSON.parse(read("pythia-tokens.json"));
  const target = data.target_id;
  const frames=data.checks.map(({step,top,casts,ties})=>{
    const logits=read(`paris-${step}.f32`);
    if (logits.length!==50304*4 || target!==7785 ||
        top.some(([,id,a,b])=>logits.readFloatLE(id*4)!==a || bf16(a)!==b)) {
      throw new Error("Verify the capital-list scores at "+step);
    }
    const raw=Float64Array.from({length:logits.length/4},(_,i)=>logits.readFloatLE(i*4));
    const rounded=raw.map(bf16);
    const ids=Array.from(raw.keys()).sort((a,b)=>raw[b]-raw[a]);
    const rank=ids.indexOf(target)+1;
    const head=ids.slice(0,64);
    const label=id=>tokens[id]?.trim()||"␣"+id;
    const leaders=head.map(id=>[id,label(id),raw[id],rounded[id]]);
    const vectors=[];
    const rows=["before","target_only","non_target_only","all"].map(key=>{
      const z=raw.map((x,i)=>{
        const subset=i===target?"target_only":"non_target_only";
        return key==="all" || key===subset ? rounded[i] : x;
      });
      let peak=-Infinity;
      for (const value of z) peak=Math.max(peak,value);
      const winners=ids.filter(id=>z[id]===peak);
      if (key==="all" && ties!==winners.length) throw new Error("Winner mismatch at "+step);
      const weights=z.map(x=>Math.exp(x-peak));
      const sum=weights.reduce((s,w)=>s+w,0);
      const g=weights.map(w=>w/sum);
      const prob=[g[target],g[12300],g[6181]];
      const values=head.map(id=>+g[id].toPrecision(10));
      const ce=peak-z[target]+Math.log(sum);
      g[target]-=1;
      const length=norm(g);
      const unit=g.map(x=>-x/length);
      const ref=vectors[0]||{unit,length};
      const distance=sign=>norm(unit.map((x,i)=>x+sign*ref.unit[i]));
      const angle=360/Math.PI*Math.atan2(distance(-1),distance(1));
      const ratio=length/ref.length;
      if (key!=="before" && (!close(casts[key].angle_deg,angle) || !close(casts[key].norm_ratio,ratio))) {
        throw new Error("Mismatch with paris-replay.json at "+step+" "+key);
      }
      vectors.push({unit,length});
      return {key,prob,values,ce,ratio,degrees:angle<1e-9?0:angle,
        odds:prob[1]/prob[2],winners:winners.map(label)};
    });
    const u=vectors[0].unit, w=vectors[3].unit;
    const cross=dot(u,w);
    const residual=w.map((x,i)=>x-cross*u[i]);
    const r=norm(residual), v=residual.map(x=>x/r);
    for (const {unit} of vectors) {
      const x=dot(unit,u), y=dot(unit,v);
      if (norm(unit.map((a,i)=>a-x*u[i]-y*v[i]))>1e-8) throw new Error("Non-coplanar directions.");
    }
    const mesh=section(raw,target,u,v);
    if (!close(mesh.loss[18*mesh.nx+8],rows[0].ce)) throw new Error("Wrong loss at the origin.");
    return {step,rank,leaders,rows,mesh};
  });
  const example=frames.find(f=>f.step===120000);
  const [before,only,others,all]=example.rows;
  if (example.leaders.slice(0,3).map(token=>token[1]).join()!=="Paris,Rome,France" ||
      example.leaders.slice(0,3).map(token=>token[2].toFixed(3)).join()!=="666.509,665.373,663.920" ||
      example.leaders.slice(0,3).map(token=>token[3]).join()!=="668,664,664" ||
      example.rows.some(r=>r.winners.join()!=="Paris") ||
      only.degrees!==0 || !close(others.degrees,all.degrees) || !close(others.odds,1) ||
      !close(only.odds,before.odds) || all.degrees.toFixed(2)!=="13.22" ||
      (only.ratio*100).toFixed(1)!=="38.6" || before.odds.toFixed(2)!=="4.28") {
    throw new Error("Review the worked essay and counterfactual examples.");
  }
  return {step:example.step,rows:example.rows,prompt:data.prompt,frames};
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
