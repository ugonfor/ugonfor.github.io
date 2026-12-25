// Shared by the server renderer, the local HTML reader, and the export path.
// Every position in a drawing is in SVG user units, including pointer targets.
export function drawing(lang, small, palette, mono=false) {
  const W=small?360:900, white="#ffffff";
  const ink=mono?"#111111":palette.ink, blue=mono?"#494949":palette.accent;
  const copper=mono?"#767676":"#a24c18";
  const rgb=c=>c.slice(1).match(/../g).map(s=>parseInt(s,16));
  const mix=(a,b,k)=>"#"+rgb(a).map((v,i)=>
    Math.round(v+(rgb(b)[i]-v)*k).toString(16).padStart(2,"0")).join("");
  const tint=(c,k)=>mix(white,c,k), muted=tint(ink,.71), grid=tint(ink,.12), rule=tint(ink,.24);
  const t=(en,ko)=>lang==="ko"?ko:en;
  const sans="Arial, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif";
  const serif="Georgia, 'Times New Roman', serif";
  const n=x=>Math.round(x*100)/100;
  const f=(x,k=2)=>x.toFixed(k).replace(/^-/,"−");
  const fmt=(x,k=3)=>String(+x.toFixed(k)).replace(/^-/,"−");
  const num=x=>x.toLocaleString("en-US");
  const deg=x=>(x===0?"0.00":x<.01?x.toFixed(4):x.toFixed(2))+"°";
  const step=x=>x===0?"0":(x/1000)+"k";
  const safe=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
  const seq=n=>Array.from({length:n},(_,i)=>i);
  const clamp=(x,a=0,b=1)=>Math.max(a,Math.min(b,x));
  const xy=p=>n(p[0])+","+n(p[1]);
  const text=(x,y,value,size=14,color=ink,align="start",weight=400,more="")=>
    `<text x="${n(x)}" y="${n(y)}" font-size="${size}" font-weight="${weight}" text-anchor="${align}" fill="${color}" ${more}>${safe(value)}</text>`;
  const title=(x,y,v)=>text(x,y,v,small?14:15,ink,"start",700);
  const note=(x,y,v,align="start",c=muted)=>text(x,y,v,small?12:13,c,align);
  const halo=`stroke="white" stroke-width="4" stroke-linejoin="round" paint-order="stroke"`;
  const rect=(x,y,w,h,c,extra="")=>`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${c}" ${extra}/>`;
  const circle=([x,y],r,c=ink,stroke=white,sw=0,extra="")=>`<circle cx="${n(x)}" cy="${n(y)}" r="${r}" fill="${c}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`;
  const path=(d,c=ink,w=1,fill="none",extra="")=>`<path d="${d}" stroke="${c}" stroke-width="${w}" fill="${fill}" stroke-linejoin="round" ${extra}/>`;
  const line=(a,b,c=ink,w=1,extra="")=>path(`M${xy(a)}L${xy(b)}`,c,w,"none",extra);
  const poly=(pts,fill,stroke="none",w=1,extra="")=>path("M"+pts.map(xy).join("L")+"Z",stroke,w,fill,extra);
  const trace=(pts,c=ink,w=1,extra="")=>path("M"+pts.map(xy).join("L"),c,w,"none",extra);
  const diamond=([x,y],r,fill=blue,stroke=white,w=1.2)=>poly([[x,y-r],[x+r,y],[x,y+r],[x-r,y]],fill,stroke,w);
  const dash=(a="4 4")=>`stroke-dasharray="${a}"`;
  const group=(s,x,y,extra="")=>`<g transform="translate(${n(x)} ${n(y)})" ${extra}>${s}</g>`;
  const hit=(name,x,y,w,h,id="",cursor="pointer")=>rect(x,y,w,h,"transparent",`data-hit="${name}" data-i="${id}" style="cursor:${cursor}"`);
  const arrow=(pts,c,w=3,r=10,outline=true)=>{
    const b=pts.at(-1), a=pts[Math.max(0,pts.length-4)];
    const theta=Math.atan2(b[1]-a[1],b[0]-a[0]), dx=Math.cos(theta),dy=Math.sin(theta);
    const end=[b[0]-dx*r,b[1]-dy*r];
    const head=[b,[end[0]+dy*r*.46,end[1]-dx*r*.46],[end[0]-dy*r*.46,end[1]+dx*r*.46]];
    const tail=pts.filter((p,i)=>i===0 || Math.hypot(p[0]-b[0],p[1]-b[1])>=r);
    tail.push([b[0]-dx*r*.82,b[1]-dy*r*.82]);
    const back=outline?trace(tail,white,w+2.6)+poly(head,white,white,2.2):"";
    return back+trace(tail,c,w)+poly(head,c,c,.65);
  };
  const svg=(H,body,desc)=>`<svg xmlns="http://www.w3.org/2000/svg" lang="${lang}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${safe(desc)}" font-family="${sans}" style="font-variant-numeric:tabular-nums lining-nums">
<title>${safe(desc)}</title>${rect(0,0,W,H,white)}${body}</svg>`;
  const finish=(height,body,desc)=>({W,H:height,desc,svg:svg(height,body,desc)});
  return {W,small,lang,t,ink,blue,white,copper,grid,muted,rule,sans,serif,mix,tint,n,f,fmt,num,deg,step,safe,seq,clamp,xy,
    text,title,note,halo,rect,circle,path,line,poly,trace,diamond,dash,group,hit,arrow,finish};
}

// Orthographic camera. x and y always have equal scale in the face-on view.
// The vertical unit is independent of the horizontal units (nats vs logits).
export function camera3D(xRange,yRange,zRange,box,yaw,pitch,zHeight) {
  const rad=Math.PI/180, a=yaw*rad, b=pitch*rad;
  const ca=Math.cos(a),sa=Math.sin(a),cb=Math.cos(b),sb=Math.sin(b);
  const X=(xRange[0]+xRange[1])/2, Y=(yRange[0]+yRange[1])/2;
  const depth=(x,y)=>(x-X)*sa+(y-Y)*ca;
  const raw=(x,y,z)=>[(x-X)*ca-(y-Y)*sa,
    -depth(x,y)*sb-(z-zRange[0])/(zRange[1]-zRange[0])*zHeight*cb];
  const corners=xRange.flatMap(x=>yRange.flatMap(y=>zRange.map(z=>raw(x,y,z))));
  const bounds=[0,1].map(i=>[Math.min(...corners.map(c=>c[i])),Math.max(...corners.map(c=>c[i]))]);
  const [[left,right],[top,bottom]]=bounds;
  const scale=Math.min(box[2]/(right-left),box[3]/(bottom-top));
  const ox=box[0]+box[2]/2-scale*(left+right)/2;
  const oy=box[1]+box[3]/2-scale*(top+bottom)/2;
  const project=(x,y,z=zRange[0])=>{
    const [u,v]=raw(x,y,z);
    return [ox+u*scale,oy+v*scale];
  };
  return {project,depth,scale};
}
