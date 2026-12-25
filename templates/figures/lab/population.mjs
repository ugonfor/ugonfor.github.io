// Each frame is an observation of the same 16 by 128 held-out positions.
// A ridge is a count in equal log(1+angle) bins. Its peak sets that row's
// vertical scale. Both populations use the very same scale within a row.
export function populationPlate(p,d,s) {
  const {W,small,t,ink,muted,grid,rule,blue,copper,white,n,f,num,step,deg,tint,seq,clamp,
    text,title,note,rect,line,path,trace,poly,circle,diamond,dash,group,hit,finish}=p;
  const frames=d.population, selected=frames[s.check], cut=s.cut, id=s.cell;
  const held=selected.ties[id]==="0", angle=selected.angles[id];
  const colors=[tint(ink,.1),tint(ink,.53),tint(blue,.32),blue];
  const counts=[0,0,0,0], category=(row,j)=>(row.ties[j]==="0"?2:0)+(row.angles[j]>cut?1:0);
  selected.angles.forEach((_,i)=>counts[category(selected,i)]++);
  const total=selected.angles.length, kept=counts[2]+counts[3];
  const left=small?W:412,right=small?W:454;
  const fs=small?12:13;
  function ridges(){
    const x0=small?43:48, x1=left-(small?59:63);
    const bins=66, bw=(x1-x0)/bins;
    const X=a=>x0+Math.log1p(a)/Math.log(46)*(x1-x0);
    const top=48, gap=small?33:42, bottom=top+gap*frames.length;
    let b=title(1,16,t("Rotation across training","학습 단계별 회전각 분포"));
    b+=note(left-2,16,"θ · "+t("log(1 + θ) scale","log(1 + θ) 축"),"end");
    b+=line([0,28],[left,28],rule);
    for(const tick of [0,1,2,5,10,20,45]){
      const x=X(tick);
      b+=line([x,top-3],[x,bottom],grid)+note(x,bottom+16,tick+"°","middle");
    }
    let markers="";
    frames.forEach((row,i)=>{
      const y=top+gap*i+gap-6, act=i===s.check;
      const all=Array(bins).fill(0), kept=Array(bins).fill(0);
      row.angles.forEach((theta,j)=>{
        const bin=clamp(Math.floor((X(theta)-x0)/bw),0,bins-1);
        all[bin]++;
        if(row.ties[j]==="0")kept[bin]++;
      });
      if(act)b+=rect(0,y-gap+6,left,gap+1,tint(blue,.07));
      const unit=(gap-10)/Math.max(...all);
      const staircase=series=>[[x0,y],...series.flatMap((u,k)=>[
        [x0+bw*k,y-u*unit],[x0+bw*(k+1),y-u*unit]]),[x1,y]];
      b+=line([x0,y],[x1,y],rule);
      b+=poly(staircase(all),tint(ink,.23),tint(ink,.5),.8);
      b+=poly(staircase(kept),tint(blue,.72),blue,.65);
      b+=text(x0-7,y-5,step(row.step),fs,act?blue:muted,"end",act?700:500);
      const a=row.angles[id], pt=[X(a),y-3.5], tie=row.ties[id]==="1";
      markers+=tie?diamond(pt,5.5,white,copper,2):circle(pt,4.6,copper,white,1.4);
      markers+=text(left-2,y-5,deg(a),a>0&&a<.01?fs-1:fs,act?copper:muted,"end",act?700:400);
      markers+=hit("check",0,y-gap+6,left,gap,i);
    });
    const xc=X(cut);
    b+=line([xc,top-4],[xc,bottom-5],ink,1.1,dash("3 3"));
    b+=text(xc,top-7,"> "+cut+"°",fs,ink,"middle",600);
    b+=markers;
    const foot=bottom+41;
    b+=rect(0,foot-10,11,11,tint(ink,.32))+note(16,foot,t("All","전체"));
    b+=rect(small?58:69,foot-10,11,11,blue)+note(small?74:85,foot,t("Sole winner","단독 1위"));
    const pt=small?172:201;
    b+=circle([pt,foot-4],4,copper)+diamond([pt+14,foot-4],4.5,white,copper,1.7);
    b+=note(pt+27,foot,t("Focus · sole / tied","선택 위치 · 단독 / 공동"));
    return b;
  }
  function map(){
    const x0=23, cw=(right-26)/128, y0=53, rh=small?9:10.5;
    const paths=["","","",""];
    for(let j=0;j<total;j++){
      const x=x0+(j%128)*cw,y=y0+Math.floor(j/128)*rh;
      paths[category(selected,j)]+=`M${n(x)} ${n(y)}h${n(cw-.25)}v${n(rh-1)}h-${n(cw-.25)}Z`;
    }
    let b=title(2,16,t("Where the turns occurred","회전이 일어난 위치"));
    b+=note(right-2,16,num(selected.step)+t(" steps","스텝")+" · 16 × 128","end");
    b+=line([0,28],[right,28],rule);
    for(const k of [0,32,64,96,127]){
      b+=note(x0+(k+.5)*cw,45,k,k===127?"end":"middle");
    }
    for(const k of [0,3,7,11,15]){
      b+=note(16,y0+k*rh+rh*.5+4,k,"end");
    }
    for(let k=0;k<4;k++){
      b+=path(paths[k],"none",0,colors[k],s.filter>0 && s.filter!==(k<2?2:1)?'fill-opacity=".14"':"");
    }
    const x=x0+(id%128+.5)*cw,y=y0+(Math.floor(id/128)+.5)*rh;
    b+=line([x,y0-3],[x,y0+16*rh+3],copper,1,dash("2 2"));
    b+=line([x0-2,y],[right,y],copper,.9,dash("2 2"));
    b+=circle([x,y],6.3,"none",white,4)+circle([x,y],6.3,"none",copper,2)+circle([x,y],1.5,copper);
    b+=hit("cell",x0,y0,128*cw,16*rh,"","crosshair");
    const yy=y0+16*rh+24;
    b+=note(2,yy,t("Row · block   /   Column · position","행 · 구간   /   열 · 토큰 위치"));
    b+=text(right-1,yy,"#"+Math.floor(id/128)+"."+id%128+"   "+deg(angle),fs,copper,"end",700);
    const head=yy+35,barStart=small?86:103,barEnd=right-(small?98:109);
    b+=title(2,head,t("Positions above ","기준 초과 · ")+cut+"°");
    b+=note(right-1,head,t("Count / group","초과 / 해당 표본"),"end");
    for(const [i,[label,count,hits]] of [
      [t("Sole winner","단독 1위"),kept,counts[3]],
      [t("New ties","공동 1위"),total-kept,counts[1]]
    ].entries()){
      const y=head+28+i*31, width=barEnd-barStart;
      b+=text(2,y+4,label,fs,ink,"start",s.filter===i+1?700:500);
      b+=rect(barStart,y-8,width,16,colors[i?0:2]);
      b+=rect(barStart,y-8,width*(hits/count),16,colors[i?1:3]);
      b+=text(right-1,y+4,num(hits)+" / "+num(count),fs,i?ink:blue,"end",600);
      b+=hit("filter",0,y-14,right,29,i+1);
    }
    const foot=head+94;
    b+=line([0,foot-17],[right,foot-17],rule);
    b+=note(0,foot,t("Dark cells exceed ","진한 칸은 ")+cut+"°"+t(""," 초과"));
    b+=text(right-1,foot,t("All","전체")+"   "+num(counts[1]+counts[3])+" / "+num(total),fs,ink,"end",600);
    return b;
  }
  const h=small?372:437, rightY=small?h+22:0, ruleX=left+17;
  let body=ridges()+group(map(),W-right,rightY);
  if(!small)body+=line([ruleX,0],[ruleX,h],rule);
  const bottom=small?rightY+377:h+15;
  const who=`#${Math.floor(id/128)}.${id%128}  “${d.labels[id]}”`;
  const caption=t("Target ","정답 ")+who;
  const status=held?t("Sole winner","단독 1위"):t("New tie","공동 1위");
  body+=line([0,bottom],[W,bottom],rule);
  body+=text(0,bottom+23,caption,fs+1,copper,"start",600);
  body+=text(W-1,bottom+23,status+"  ·  "+deg(angle),fs+1,ink,"end",600);
  const desc=t(`At step ${num(selected.step)}, ${num(counts[3])} of ${num(kept)} sole winners turned by more than ${cut}°. ${who} turns ${deg(angle)}.`,
    `${num(selected.step)}스텝의 단독 1위 ${num(kept)}곳 중 ${num(counts[3])}곳에서 회전각이 ${cut}°를 넘었다. ${who}의 회전각은 ${deg(angle)}다.`);
  return finish(bottom+31,body,desc);
}
