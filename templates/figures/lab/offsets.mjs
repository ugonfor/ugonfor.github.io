// Binary strings are generated from the selected *observed* example.
// In this small grid c, c+Δ and c−(c+Δ) are all exactly representable in FP32.
export function orderPlate(p,d,s) {
  const {W,small,t,ink,blue,copper,muted,rule,grid,white,tint,seq,f,fmt,n,
    rect,line,path,trace,text,title,note,diamond,circle,arrow,group,dash,finish}=p;
  const row=d.toy[s.gap], j=s.shift, c=row.c[j], delta=row.delta;
  const a=c+delta,[stored,b]=row.stored[j], residual=stored-b;
  const frac=x=>x>0 && x<1?"1/"+(1/x):fmt(x,7);
  const bits=x=>{
    const buf=new DataView(new ArrayBuffer(4));
    buf.setFloat32(0,x);
    return buf.getUint32(0).toString(2).padStart(32,"0");
  };
  const input=bits(a), rounded=bits(stored);
  const L=small?W:432, R=small?W:426, fs=small?12:13;
  const ulp=2**(parseInt(input.slice(1,9),2)-127-7);
  const floor=Math.floor(a/ulp)*ulp, midpoint=floor+ulp*.5;
  const percent=(a-floor)/ulp, exact=percent===0, half=percent===.5;
  const pair=(a,b)=>"("+fmt(a,7)+", "+fmt(b,7)+")";
  function ribbon(){
    let body=title(0,16,t("First logit in memory","첫 번째 로짓의 비트"));
    body+=text(L-1,16,fmt(a,7)+"  →  "+fmt(stored,7),fs+1,blue,"end",700)+line([0,28],[L,28],rule);
    const w=(L-3)/32;
    const strip=(y,str,width)=>{
      let b="";
      for(let i=0;i<width;i++){
        const x=i*w+1+(i>0?1:0)+(i>=9?1:0)+(i>=16?1:0);
        const on=str[i]==="1", lost=i>=16;
        const color=lost?copper:i<9?ink:blue;
        b+=rect(x,y,w-.7,24,on?color:tint(color,.075));
        b+=text(x+(w-.7)/2,y+17,str[i],fs,on?white:tint(color,.85),"middle",on?700:400);
      }
      return b;
    };
    body+=text(0,55,"FP32",fs+1,ink,"start",600);
    body+=note(L-1,54,t("1 sign · 8 exponent · 23 fraction bits","부호 1 · 지수 8 · 가수 23"),"end");
    body+=strip(66,input,32);
    body+=line([w*16+2.5,62],[w*16+2.5,136],copper,1.2,dash("2 3"));
    const marks=[[0,1,"±"],[1,9,t("Exponent","지수")],[9,16,t("Fraction","가수")],[16,32,t("16 discarded bits","버리는 16비트")]];
    for(const [start,end,word] of marks){
      const k=start>=16?copper:start===9?blue:muted;
      body+=line([start*w+2,98],[end*w,98],k);
      body+=text((start+end)*w/2+2,114,word,fs,k,"middle");
    }
    body+=strip(139,rounded,16);
    body+=text(w*16+14,156,"BF16  ·  "+fmt(stored,7),fs+1,blue,"start",700);
    const yy=200;
    body+=line([0,yy-13],[L,yy-13],rule);
    body+=title(1,yy+10,t("Neighboring BF16 values","이웃한 BF16 값"));
    body+=note(L-1,yy+10,t("Step ","간격 ")+frac(ulp),"end");
    const y=yy+95, x1=small?58:65,x2=L-x1,X=k=>x1+k*(x2-x1);
    const q=(stored-floor)/ulp;
    body+=rect(0,y-7,L,14,tint(ink,.05));
    body+=rect(0,y-7,L/2,14,tint(blue,.14));
    body+=line([0,y],[L,y],muted);
    for(const i of [0,1]){
      const k=i===q?blue:muted;
      body+=line([X(i),y-11],[X(i),y+11],k,1.5);
      body+=i===q?diamond([X(i),y],7.5,blue):circle([X(i),y],4,white,k,1.6);
      body+=text(X(i),y+30,fmt(floor+i*ulp,9),fs,k,"middle",i===q?700:500);
    }
    body+=line([X(.5),y-33],[X(.5),y+13],muted,1,dash("2 2"));
    body+=text(X(.5),y+30,fmt(midpoint,9),fs,muted,"middle");
    body+=note(X(.5),y+49,t("Midpoint","중간값"),"middle");
    const point=[X(percent),y-32];
    body+=text(point[0],point[1]-13,fmt(a,7),fs+2,copper,"middle",700);
    body+=circle(point,4,copper);
    if(exact)body+=line(point,[point[0],y-10],copper,1.7,dash("2 2"));
    else body+=arrow([point,[X(q),y-8]],copper,1.9,8,false);
    const msg=half?t("At a midpoint, choose the even neighbor.","정중앙에서는 끝 비트가 짝수인 값을 고른다."):
      exact?t("The first logit is exactly representable.","첫 로짓은 BF16으로 정확히 표현된다."):
      t("The first logit is closer to the lower neighbor.","첫 로짓이 아래쪽 값에 더 가깝다.");
    body+=text(0,yy+183,msg,fs,ink,"start",600);
    body+=note(0,yy+206,t("Distance above the lower value","아래쪽 값에서 떨어진 거리")+"  ·  "+fmt(percent*100,5)+"%");
    return body;
  }
  function branches(){
    let b=title(1,16,t("Two orders, one input","같은 입력, 두 연산 순서"));
    b+=text(R-1,16,"Δ = "+frac(delta)+"   ·   c = "+c,fs+1,muted,"end",600)+line([0,28],[R,28],rule);
    const x=R/2;
    b+=text(x,63,pair(a,c),small?18:20,ink,"middle",600);
    const center=t("Subtract max","최댓값 빼기"),cast=t("Store in BF16","BF16 저장");
    for(const i of [0,1]){
      const k=i?blue:ink,x1=(i+.5)*R/2, width=R/2-16;
      b+=trace([[x,75],[x,88],[x1,88],[x1,102]],k,1.3);
      const actions=i?[[cast,pair(stored,c)],[center,pair(0,-residual)]]:
        [[center,pair(0,-delta)],[cast,pair(0,-delta)]];
      for(const [j,[label,pairValue]] of actions.entries()){
        const y=113+86*j, isCast=label===cast;
        b+=rect(x1-width/2,y-6,width,62,isCast?tint(blue,.07):white,`stroke="${isCast?blue:rule}" stroke-width="${isCast?1.45:1}"`);
        b+=text(x1,y+15,label,fs,isCast?blue:muted,"middle",500);
        b+=text(x1,y+41,pairValue,small?13.4:15,ink,"middle",600);
        b+=arrow([[x1,y+56],[x1,y+77]],k,1.35,6,false);
      }
      const q=i?residual:delta;
      b+=text(x1,300,t("Gap","차이")+"  "+frac(q),fs+2,k,"middle",600);
      b+=rect(x1-55,315,110,5,tint(ink,.1));
      b+=rect(x1-55,315,110*q/delta,5,k);
      if(!q)b+=diamond([x1-55,317.5],5,k);
      b+=text(x1,355,f(i?row.raw[j]:row.centered[j],6),small?21:24,k,"middle",700,`font-family="${p.serif}"`);
      b+=note(x1,376,"CE · nat","middle");
    }
    b+=line([0,391],[R,391],rule);
    const diff=row.raw[j]-row.centered[j];
    b+=text(1,413,t("Extra loss from storing first","먼저 저장했을 때 늘어난 손실"),fs+1,ink,"start",600);
    b+=text(R-1,413,(diff?"+":"")+f(diff,6),fs+2,blue,"end",700);
    return b;
  }
  let body=ribbon()+group(branches(),W-R,small?453:0);
  if(!small)body+=line([L+21,0],[L+21,418],rule);
  const desc=t(`Input ${pair(a,c)}. The gap after storing first is ${frac(residual)}. Loss is ${f(row.centered[j],6)} with centering first, ${f(row.raw[j],6)} with storage first.`,
    `입력 ${pair(a,c)}. 먼저 저장하면 차이는 ${frac(residual)}이다. 손실은 최댓값을 먼저 빼면 ${f(row.centered[j],6)}, 저장부터 하면 ${f(row.raw[j],6)}이다.`);
  return finish(small?878:427,body,desc);
}

// The sweep contains ten starting gaps and fourteen exact, discrete offsets.
// Cell intensity represents the measured *difference* in losses, not the gap.
export function valuesPlate(p,d,s) {
  const {W,small,t,ink,blue,copper,white,muted,grid,rule,seq,tint,clamp,n,f,fmt,
    rect,line,trace,poly,circle,diamond,dash,text,title,note,group,hit,finish}=p;
  const rows=d.toy, i=s.gap, j=s.shift, row=rows[i], shifts=row.c, a=shifts[j], m=rows.length, k=shifts.length;
  const frac=x=>x>0 && x<1?"1/"+(1/x):fmt(x,7);
  const change=(r,n)=>r.raw[n]-r.centered[n];
  const first=r=>r.stored.findIndex(([x,y])=>x===y);
  const b=first(row),xShift=shifts[b], loss=change(row,j);
  const max=Math.max(...rows.flatMap(r=>r.c.map((_,index)=>change(r,index))));
  const tone=v=>v===0?tint(ink,.056):tint(blue,.18+.82*Math.sqrt(v/max));
  const L=small?W:447,R=small?W:415, fs=small?12:13;
  function heatmap(){
    const left=small?44:54, cw=(L-left-4)/k, top=74, h=small?20:24;
    const X=j=>left+cw*(j+.5),Y=i=>top+h*(m-i-.5), bottom=top+m*h;
    let g=title(1,16,t("Extra loss from storing first","먼저 저장했을 때 늘어난 손실"));
    g+=note(L-2,16,m+" × "+k+"  ·  nat","end")+line([0,28],[L,28],rule);
    g+=note(0,53,t("Initial gap · Δ","처음 차이 · Δ"));
    g+=text(L-1,53,"Δ = "+frac(row.delta)+"   /   +"+a,fs+1,copper,"end",600);
    const steps=[];
    for(let n=0;n<m;n++){
      const r=rows[n], y=Y(n), pos=first(r);
      for(let l=0;l<k;l++){
        const x=X(l);
        g+=rect(x-cw/2,y-h/2,cw-1,h-1,tone(change(r,l)));
      }
      g+=text(left-5,y+4,frac(r.delta),fs,i===n?copper:muted,"end",i===n?700:400);
      const x=X(pos)-cw/2-.5;
      steps.push([x,y+h/2],[x,y-h/2]);
    }
    g+=trace(steps,blue,1.75);
    for(const [n,v] of shifts.entries()){
      if(n===j || (n%2===1 && Math.abs(n-j)>1) || n===0 && j!==1)g+=text(X(n),bottom+17,v,fs,j===n?copper:muted,"middle",j===n?700:400);
    }
    g+=line([left-3,Y(i)],[L-1,Y(i)],copper,.95,dash("2 2"))+line([X(j),top-4],[X(j),bottom+2],copper,.95,dash("2 2"));
    g+=rect(X(j)-cw/2,Y(i)-h/2,cw-1,h-1,"none",'stroke="white" stroke-width="4"');
    g+=rect(X(j)-cw/2,Y(i)-h/2,cw-1,h-1,"none",`stroke="${copper}" stroke-width="2"`);
    g+=hit("case",left,top,cw*k,m*h,"","crosshair");
    g+=note((L+left)/2,bottom+40,t("Common shift c","공통 이동량 c"),"middle");
    const keyY=bottom+73;
    g+=rect(0,keyY-11,13,13,tone(0))+note(20,keyY,t("No change","차이 없음"));
    const bar=small?119:154;
    g+=note(bar-6,keyY,"0+","end");
    for(const n of seq(48))g+=rect(bar+n*2,keyY-11,2.1,13,tone(max*((n+1)/48)**2));
    g+=note(bar+102,keyY,f(max,3));
    g+=trace([[1,keyY+26],[11,keyY+26],[11,keyY+18],[24,keyY+18]],blue,1.8);
    g+=note(34,keyY+26,t("First tie for each initial gap","각 행에서 동점이 시작되는 경계"));
    return g;
  }
  function profile(){
    const left=small?62:68, w=R-left-17, top=88, bottom=small?230:260;
    const margin=change(row,b)*.18;
    const lo=row.centered[0]-margin, hi=row.raw[b]+margin;
    const X=n=>left+n*w/(k-1),Y=v=>bottom-(v-lo)/(hi-lo)*(bottom-top);
    let g=title(0,16,t("Loss at Δ = ","손실 비교 · Δ = ")+frac(row.delta));
    g+=note(R-2,16,t("Cross-entropy · nat","교차 엔트로피 · nat"),"end");
    g+=line([0,28],[R,28],rule);
    const base=row.centered.map((v,n)=>[X(n),Y(v)]), cast=row.raw.map((v,n)=>[X(n),Y(v)]);
    const names=[t("Center first","최댓값 먼저"),t("Store first","저장 먼저")];
    for(const index of [0,1]){
      const x=index?R*.5:0, color=index?blue:ink;
      g+=line([x,51],[x+27,51],color,2,index?dash("3 2"):"");
      g+=index?diamond([x+14,51],6,color):circle([x+14,51],4,color);
      g+=text(x+36,55,names[index],fs,color,"start",600);
    }
    g+=poly([...base,...cast.slice().reverse()],tint(blue,.072));
    for(const n of [0,.5,1]){
      const v=row.centered[0]+n*change(row,b),y=Y(v);
      g+=line([left,y],[R-5,y],grid)+note(left-6,y+4,f(v,4),"end");
    }
    g+=line([left,top],[left,bottom],rule)+line([left,bottom],[R-4,bottom],rule);
    g+=line([X(b),top-9],[X(b),bottom],blue,1.1,dash("3 3"));
    const right=b>k*.61;
    g+=text(X(b)+(right?-6:6),top-5,t("Tie at +","동점 +")+xShift,fs,blue,right?"end":"start",600);
    g+=trace(base,ink,2.3)+trace(cast,blue,2,"stroke-dasharray=\"5 3\"");
    for(const [n,v] of shifts.entries()){
      g+=circle(base[n],4.2,ink,white,1);
      g+=diamond(cast[n],5.3,white,blue,1.75);
      if(b>n)g+=circle(base[n],2.1,ink);
      const tick=n===j || n%2===1 && Math.abs(n-j)>1 || n===0 && j!==1;
      if(tick)g+=text(X(n),bottom+18,v,fs,n===j?copper:muted,"middle",n===j?700:400);
    }
    g+=line([X(j),top],[X(j),bottom+2],copper,1.4,dash("2 3"));
    for(const pt of [base[j],cast[j]])g+=circle(pt,7.1,"none",copper,1.65);
    g+=hit("profile",X(0)-w/(k-1)/2,top-20,w*k/(k-1),bottom-top+42,"","crosshair");
    const keyY=bottom+59;
    g+=line([0,keyY-20],[R,keyY-20],rule);
    for(const [n,label] of [...names,t("Extra loss","손실 차이")].entries()){
      const x=R*n/3;
      g+=note(x,keyY,label);
      g+=text(x,keyY+26,(n===2&&loss>0?"+":"")+f([row.centered[j],row.raw[j],loss][n],6),small?16.5:20,[ink,blue,copper][n],"start",700,`font-family="${p.serif}"`);
    }
    g+=note(0,keyY+66,t("Scores in BF16","저장된 로짓"));
    g+=text(R-1,keyY+66,"("+row.stored[j].map(x=>fmt(x,7)).join(", ")+")",fs+1,ink,"end",600);
    return g;
  }
  let body=heatmap()+group(profile(),W-R,small?411:0);
  if(!small)body+=line([L+19,0],[L+19,416],rule);
  const desc=t(`With an initial gap of ${frac(row.delta)}, the first observed tie is at +${xShift}. At +${a}, storing first adds ${f(loss,6)} nats.`,
    `처음 차이가 ${frac(row.delta)}일 때 첫 동점은 +${xShift}이다. +${a}에서 먼저 저장하면 손실이 ${f(loss,6)} nat 늘어난다.`);
  return finish(small?788:426,body,desc);
}
