// Each dot is a repeated observation at exactly the same token position.
// The magnifier preserves both logarithmic scales. The time trace is wider
// in scope than the matched pair and marks any later ties explicitly.
export function pairPlate(p,d,s) {
  const {W,small,t,ink,blue,copper,grid,muted,rule,white,seq,tint,n,step,deg,num,f,fmt,
    rect,line,path,trace,poly,circle,diamond,dash,text,title,note,group,hit,finish}=p;
  const data=d.pairs, id=s.pair, [,x,y]=data.find(r=>r[0]===id);
  const label="#"+Math.floor(id/128)+"."+id%128+"  “"+d.labels[id]+"”";
  const tone=x>y?copper:blue;
  const L=small?W:452, R=small?W:409, fs=small?12:13;
  const log=Math.log10, lo=log(.004), hi=log(16), size=small?272:340, sx=small?40:47, sy=small?81:92;
  const bottom=sy+size, right=sx+size;
  const U=(v,a,b)=>size*(log(v)-lo)/(hi-lo)*a+b;
  const X=v=>U(v,1,sx), Y=v=>U(v,-1,bottom);
  const radius=.17;
  const zoom=([,a,b])=>Math.abs(log(a/x))<=radius && Math.abs(log(b/y))<=radius;
  const near=data.filter(zoom);
  const below=data.filter(([,a,b])=>b<a);
  const ticks=[.01,.03,.1,.3,1,3,10];
  function scatter(){
    let b=title(1,16,t("Paired rotations","같은 위치의 회전각"));
    b+=note(L-1,16,num(data.length)+t(" positions","곳")+"  ·  log / log","end");
    b+=line([0,28],[L,28],rule);
    const count=45, v=seq(2).map(()=>Array(count).fill(0)), scale=size/count;
    for(const row of data)for(let k=0;k<2;k++){
      const j=Math.floor((log(row[1+k])-lo)/(hi-lo)*count);
      v[k][Math.min(j,count-1)]++;
    }
    const hist=(small?32:43)/Math.max(...v.flat());
    for(let i=0;i<count;i++){
      b+=rect(sx+i*scale,sy-5-v[0][i]*hist,scale-.55,v[0][i]*hist,tint(ink,.5));
      b+=rect(right+5,bottom-(i+1)*scale,v[1][i]*hist,scale-.55,tint(blue,.69));
    }
    b+=text(0,sy-22,t("90k · °","9만 · °"),fs+1,blue,"start",600);
    for(const tick of ticks){
      b+=line([X(tick),sy],[X(tick),bottom],grid);
      b+=line([sx,Y(tick)],[right,Y(tick)],grid);
      b+=note(X(tick),bottom+17,tick,"middle")+note(sx-6,Y(tick)+4,tick,"end");
    }
    b+=line([sx,sy],[sx,bottom],rule)+line([sx,bottom],[right,bottom],rule);
    b+=poly([[sx,bottom],[sx,sy],[right,sy]],tint(blue,.043),"none",0,'fill-opacity=".65"');
    b+=line([sx,bottom],[right,sy],muted,1,dash("5 4"));
    const dots=data.map(([,a,b])=>`M${n(X(a))} ${n(Y(b))}h.01`).join("");
    b+=path(dots,blue,small?3.3:4.1,"none",'stroke-linecap="round" stroke-opacity=".28"');
    const a=X(x),c=Y(y),r=radius*size/(hi-lo);
    b+=rect(a-r,c-r,2*r,2*r,"none",`stroke="${tone}" stroke-width="1.4"`);
    b+=line([a,sy-5],[a,bottom],tone,1,dash("2 3"))+line([sx,c],[right+5,c],tone,1,dash("2 3"));
    for(const [,i,j] of below)b+=diamond([X(i),Y(j)],5.8,copper);
    b+=circle([a,c],5.2,tone,white,1.9);
    b+=text(right-9,bottom-29,t("Below diagonal","대각선 아래"),fs,muted,"end");
    b+=text(right-9,bottom-10,num(below.length)+" / "+num(data.length),fs+2,copper,"end",700);
    b+=text((sx+right)/2,bottom+40,t("60,000 steps · °","60,000스텝 · °"),fs+2,ink,"middle",600);
    b+=hit("pair",sx,sy,size,size,[lo,hi,lo,hi],"crosshair");
    return b;
  }
  function focus(){
    const a=log(x), v=log(y), size=small?157:179, top=49;
    const X=i=>4+size/2+(log(i)-a)*size/(radius*2);
    const Y=j=>top+size/2-(log(j)-v)*size/(radius*2);
    const u=size+(small?25:31);
    let b=title(0,16,t("Selection · 10.6×","선택 영역 · 10.6배"));
    b+=text(R-1,16,label,fs+1,tone,"end",700)+line([0,28],[R,28],rule);
    b+=rect(4,top,size,size,tint(blue,.025),`stroke="${rule}"`);
    for(const f of [.25,.5,.75]){
      b+=line([4+f*size,top],[4+f*size,top+size],f===.5?tone:grid,1,dash("3 3"));
      b+=line([4,top+f*size],[4+size,top+f*size],f===.5?tone:grid,1,dash("3 3"));
    }
    const min=Math.max(a,v)-radius,max=Math.min(a,v)+radius;
    if(max>min)b+=line([X(10**min),Y(10**min)],[X(10**max),Y(10**max)],muted,1,dash());
    for(const [,i,j] of near)b+=circle([X(i),Y(j)],small?2.35:2.9,tint(blue,.57),white,.55);
    b+=circle([X(x),Y(y)],6,"none",white,4)+circle([X(x),Y(y)],6,tone,white,1.3);
    b+=hit("pair",4,top,size,size,[a-radius,a+radius,v-radius,v+radius],"crosshair");
    const end=top+size;
    const info=[[t("60k","6만"),f(x,3)+"°",ink],[t("90k","9만"),f(y,3)+"°",blue],
      [t("Ratio","비율"),f(y/x,2)+"×",tone]];
    for(const [i,[key,value,c]] of info.entries()){
      const l=top+(small?21:24)+i*(small?40:46);
      b+=text(u,l,key,fs+1,muted)+text(R-1,l,value,small?18:21,c,"end",600);
      b+=line([u,l+11],[R,l+11],grid);
    }
    b+=note(u,end-4,t("In box","영역 안"))+text(R-1,end-4,num(near.length)+t(near.length===1?" point":" points","곳"),fs+1,ink,"end",600);
    return b;
  }
  function time(){
    let b=title(0,16,t("Same position over time","같은 위치의 변화"));
    const a=small?233:252;
    b+=circle([a,12],4.4,blue)+note(a+9,16,t("Sole","단독"));
    b+=diamond([a+65,12],5.6,white,copper,1.6)+note(a+76,16,t("Tie","공동"));
    b+=line([0,29],[R,29],rule);
    const base=small?157:180, left=32, gap=(R-left)/8;
    const Y=v=>base-Math.log1p(v)/Math.log(46)*(base-56);
    for(const tick of [0,1,5,15,45]){
      b+=line([left,Y(tick)],[R,Y(tick)],grid)+note(left-5,Y(tick)+4,tick+"°","end");
    }
    const series=d.population.map((row,i)=>[left+(i+.5)*gap,Y(row.angles[id])]);
    b+=rect(left+4*gap,38,2*gap,base-14,tint(blue,.065));
    b+=trace(series,tint(ink,.53),1.5);
    b+=trace(series.slice(4,6),blue,2.5);
    for(const [i,row] of d.population.entries()){
      const pt=series[i], tie=row.ties[id]==="1", pair=i===4||i===5;
      b+=tie?diamond(pt,5.4,white,copper,1.9):circle(pt,pair?5.4:4.4,pair?blue:ink,white,1.3);
      b+=text(pt[0],base+18,step(row.step),fs,pair?blue:muted,"middle",pair?700:400);
      const a=row.angles[id];
      b+=text(pt[0],pt[1]-10,a<.01?"<.01":f(a,2),small?10.6:12,tie?copper:ink,"middle",500,p.halo);
      b+=hit("follow",pt[0]-gap/2,32,gap,base-9,i);
    }
    b+=note(1,base+46,t("Log(1 + θ) scale · shaded pair","log(1 + θ) 축 · 음영은 비교한 두 시점"));
    return b;
  }
  const row=small?bottom+76:0;
  const h=small?row+228+216:494;
  let body=scatter()+group(focus(),W-R,row)+group(time(),W-R,row+(small?228:254));
  if(!small)body+=line([L+19,0],[L+19,h-12],rule);
  const desc=t(`${label} turns ${f(x,3)}° at 60,000 steps and ${f(y,3)}° at 90,000 steps. Only ${below.length} of ${num(data.length)} points falls below the diagonal.`,
    `${label}의 회전각은 60,000스텝에서 ${f(x,3)}°, 90,000스텝에서 ${f(y,3)}°다. ${num(data.length)}곳 중 ${below.length}곳만 대각선 아래에 있다.`);
  return finish(h,body,desc);
}
