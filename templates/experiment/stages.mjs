// Measured values at successive operations, drawn in the moving frame of
// their mean. One common vertical scale preserves gaps and their signs.
export function stageStrip(data,index,ko) {
  const {labels,pairs,xs,color}=data, current=pairs[index];
  const fmt=v=>String(+v.toPrecision(8)).replace(/^-/,"−");
  const escape=v=>String(v).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const max=data.max;
  const W=Math.max(322,110*labels.length),H=138;
  const xsAt=labels.map((_,i)=>W*(i+.5)/labels.length);
  const ys=current.map(([a,b])=>[56-19*(a-b)/max,56+19*(a-b)/max]);
  const desc=labels.map((label,j)=>label+" ("+current[j].map(fmt).join(", ")+")").join(" → ");
  const text=(x,y,value,fill,size=13,weight=500)=>`<text x="${x}" y="${y}" font-size="${size}" fill="${fill}" font-weight="${weight}" text-anchor="middle">${escape(value)}</text>`;
  let body="";
  for(const row of [0,1]){
    const ink=row?"#5f6368":color;
    const path=xsAt.map((x,i)=>x+","+ys[i][row]).join("L");
    body+=`<path d="M${path}" stroke="${ink}" stroke-width="1.8" fill="none" ${row?'stroke-dasharray="4 3"':""}/>`;
  }
  for(const [i,x] of xsAt.entries()){
    const [a,b]=current[i], [top,bottom]=ys[i];
    body+=`<circle cx="${x}" cy="${top}" r="${a===b?6.4:4.4}" fill="${color}" stroke="#fff" stroke-width="1.4"/>`;
    body+=`<rect x="${x-3.6}" y="${bottom-3.6}" width="7.2" height="7.2" transform="rotate(45 ${x} ${bottom})" fill="white" stroke="#5f6368" stroke-width="1.4"/>`;
    const sign=a>=b?1:-1;
    body+=text(x,top-16*sign+4,fmt(a),color,13,600)+text(x,bottom+16*sign+4,fmt(b),"#41464c");
    body+=`<rect x="${x-46}" y="105" width="92" height="29" rx="4" fill="${i===labels.length-1?"#e8f0fe":"#fff"}" stroke="#676c73"/>`;
    body+=text(x,124,labels[i],"#272a2f",12.5,500);
  }
  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${escape(desc)}" font-family="Arial,Apple SD Gothic Neo,sans-serif"><title>${escape(desc)}</title>${body}</svg>
    <div class="q-gap"><span>${escape(data.x)}  ${fmt(xs[index])}</span><b>${ko?"마지막 차이":"Final gap"}  ${fmt(current.at(-1)[0]-current.at(-1)[1])}</b></div>`;
}
