// Keep rank and checkpoint discrete. The curved paths connect two measured
// scores; no synthetic intermediate model output is used as a measurement.
export function parisPlate(p,d,s,landscape,camera3D) {
  const {W,small,t,ink,blue,white,rule,grid,muted,serif,tint,n,num,f,fmt,deg,step,text,title,note,
    rect,line,path,circle,diamond,dash,group,hit,finish}=p;
  const frame=d.frames[s.frame], scope=s.scope;
  const {rows,leaders,mesh}=frame;
  const before=rows[0],after=rows[scope];
  const {degrees,ratio}=after;
  const level=([id,,a,b])=>scope===3 || scope===(id===7785?1:2) ? b : a;
  const label=n=>scope===1?t("Paris only","Paris만"):scope===2?t("Others only","오답만"):t("All logits","전체");
  const wide=!small,L=small?W:386,R=wide?W-L-36:W;
  const score=z=>fmt(z,3);
  const names=leaders.slice(0,3).map(a=>a[1]);
  const fs=small?12:13;
  const unpack=values=>values.map((x,i)=>({x,i}));
  function spread(values,low,high,spacing) {
    const out=[];
    let lower=low;
    const sorted=unpack(values).sort((a,b)=>a.x-b.x);
    for(const [k,{x,i}] of sorted.entries()){
      out[i]=Math.min(Math.max(x,lower),high-(sorted.length-1-k)*spacing);
      lower=out[i]+spacing;
    }
    return out;
  }
  function flow(){
    const x1=small?119:129,x2=L-(small?72:78),top=45,end=small?189:207;
    const raw=leaders.map(x=>x[2]),changed=leaders.map(level);
    const high=Math.max(...raw,...changed),low=Math.min(...raw,...changed);
    const y=z=>top+(high-z)/(high-low)*(end-top);
    const left=spread(raw.slice(0,3).map(y),top,end,22);
    const right=[...new Set(changed.slice(0,3))];
    const tail=Math.min(...changed);
    if(!right.includes(tail) && right.length<4)right.push(tail);
    const stops=spread(right.map(y),top,end,22);
    let body=title(2,16,t("Top 64 logits","상위 64개 로짓"));
    body+=note(x1,16,"FP32","start")+note(x2+3,16,t("Stored","저장 후"),"end",blue);
    body+=line([0,29],[L,29],rule);
    for(let i=63;i>=0;i--){
      const a=y(raw[i]),b=y(changed[i]),main=i<3,col=main?(i===0?ink:blue):tint(blue,.56);
      const dx=(x2-x1)*.48;
      const link=`M${x1} ${n(a)}C${n(x1+dx)} ${n(a)} ${n(x2-dx)} ${n(b)} ${x2} ${n(b)}`;
      if(main)body+=path(link,white,4.5);
      body+=path(link,col,main?2.1:.95,"none",main?"":'stroke-opacity=".53"');
      body+=circle([x1,a],main?3.9:1.6,col,white,main?1:0);
      body+=diamond([x2,b],main?4.6:2.1,col,white,main?.8:0);
      if(!main)continue;
      const yy=left[i];
      body+=text(2,yy+4,names[i],fs,col,"start",700)+text(x1-13,yy+4,score(raw[i]),fs,col,"end",500);
      body+=line([x1-9,yy],[x1-3,a],col,.85);
    }
    for(const [i,z] of right.entries()){
      const col=z===changed[0] && z!==changed[1]?ink:blue;
      body+=line([x2+4,y(z)],[x2+12,stops[i]],col,1);
      body+=text(x2+16,stops[i]+4,score(z),fs+1,col,"start",700);
    }
    return body;
  }
  function probabilities(){
    let body=title(2,16,t("Probability","토큰 확률"));
    const x=small?67:73,w=L-x-140, a=L-75,b=L-2;
    body+=note(a,16,"FP32","end")+note(b,16,t("Stored","저장 후"),"end",blue);
    const percent=v=>v<.0001?(100*v).toFixed(4)+"%":f(100*v,2)+"%";
    const vmax=Math.max(...before.values,...after.values);
    const unit=v=>w*v/vmax;
    const rows=names.map((name,i)=>[name,before.values[i],after.values[i]]);
    for(const [i,[name,x0,x1]] of rows.entries()){
      const y=41+i*30;
      body+=text(2,y+4,name,fs+1,ink,"start",600);
      body+=line([x,y-8],[x,y+8],rule);
      body+=rect(x,y-7,unit(x0),5,ink)+rect(x,y+1,unit(x1),6,blue);
      body+=text(a,y+4,percent(x0),fs,ink,"end")+text(b,y+4,percent(x1),fs,blue,"end",600);
    }
    return body;
  }
  let body=flow()+group(probabilities(),0,wide?231:213);
  const X=wide?L+36:0,Y=wide?0:353,sceneHeight=wide?289:240;
  if(wide)body+=line([L+18,0],[L+18,348],rule);
  else body+=line([0,Y-13],[W,Y-13],rule);
  body+=title(X+1,Y+16,t("Cross-entropy","교차 엔트로피")+" · nat");
  body+=text(W-3,Y+21,deg(degrees),small?19:22,blue,"end",700,`font-family="${serif}"`);
  body+=line([X,Y+29],[W,Y+29],rule);
  body+=group(landscape(p,mesh,after,R,sceneHeight,s,camera3D),X,Y+33);
  const keyY=Y+sceneHeight+53;
  for(const [i,[c,msg]] of [[ink,t("FP32 descent","FP32 하강 방향")],[blue,t("After storage","저장 후 하강 방향")]].entries()){
    const x=X+(i?.535:.085)*R;
    body+=line([x,keyY-5],[x+28,keyY-5],c,3.1)+(i?diamond([x+14,keyY-5],4.6,c):circle([x+14,keyY-5],4,c));
    body+=text(x+36,keyY,msg,fs,c,"start",600);
  }
  const bottom=keyY+20;
  body+=line([0,bottom],[W,bottom],rule);
  const timelineY=bottom+26;
  body+=title(1,timelineY,t("Turn at each checkpoint","체크포인트별 회전각"));
  const marker=frame.step===0?"0":num(frame.step);
  body+=text(W-2,timelineY,label()+"  ·  "+marker+t(" steps","스텝"),fs,blue,"end",600);
  const scale=small?50:60,base=timelineY+scale+26, col=W/8;
  for(const tick of [0,10,20]){
    const y=base-tick/20*scale;
    body+=line([1,y],[W-1,y],tick?grid:rule,1,tick?dash("3 3"):"");
    if(wide && tick)body+=note(0,y-3,tick+"°");
  }
  for(const [i,snapshot] of d.frames.entries()){
    const active=i===s.frame, x=(i+.5)*col,angle=snapshot.rows[scope].degrees;
    const y=base-angle/20*scale;
    const tone=active?blue:tint(blue,.39);
    if(active)body+=rect(x-col*.44,timelineY+6,col*.88,base-timelineY+18,tint(blue,.07));
    body+=rect(x-col*.18,y,col*.36,Math.max(.9,base-y),tone);
    body+=line([x-col*.18,y],[x+col*.18,y],active?blue:muted,1.6);
    if(active||wide || i>=5)body+=text(x,y-5,(angle>0&&angle<.01?"<.01":f(angle,2))+"°",small?11:13,active?blue:ink,"middle",active?700:500);
    body+=text(x,base+19,step(snapshot.step),small?12:14,active?blue:muted,"middle",active?700:500);
    body+=hit("frame",x-col/2,timelineY+4,col,scale+49,i);
  }
  const probability=v=>f(v*100,v<.0001?5:2)+"%";
  const result="P(Paris)  "+probability(before.prob[0])+" → "+probability(after.prob[0])+". ";
  const desc=result+t(`Step ${marker}, ${label()}. ${after.winners.join(", ")} at the top. The logit gradient turns ${deg(degrees)} and its relative length is ${f(ratio,3)}. The angle is measured in logit space.`,
    `${marker}스텝, ${label()} 반올림. 저장 후 1위는 ${after.winners.join(", ")}. 로짓 공간에서 잰 회전각은 ${deg(degrees)}, 길이는 원래의 ${f(ratio,3)}배다.`);
  return finish(base+30,body,desc);
}
