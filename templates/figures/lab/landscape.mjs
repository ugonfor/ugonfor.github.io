// x points down the original loss. y is the normalized residual of the
// rounded descent after projecting onto x. Both arrows start at (0,0).
export function landscape(p,mesh,after,width,height,state,camera3D) {
  const {small,blue,white,ink,muted,note,mix,tint,seq,clamp,poly,trace,line,circle,dash,arrow,hit,text,halo,fmt,deg}=p;
  const {nx,ny,h,x0,y0,loss}=mesh;
  const east=nx-1,north=ny-1;
  const xs=i=>x0+h*i,ys=i=>y0+h*i;
  const get=(i,j)=>loss[i+j*nx];
  const zMin=Math.min(...loss), zMax=Math.max(...loss), dz=zMax-zMin;
  const flat=state.view===2;
  const floor=zMin-.23*dz;
  const bounds=[xs(0),xs(east)], range=[ys(0),ys(north)];
  const camera=camera3D(bounds,range,[floor,zMax],[10,10,width-20,height-19],
    flat?0:state.yaw,flat?90:state.pitch,3.25);
  const P=camera.project, base=(i,j)=>P(xs(i),ys(j),floor);
  const value=(x,y)=>{
    const a=clamp((x-x0)/h,0,east), b=clamp((y-y0)/h,0,north);
    const i=Math.min(east-1,Math.floor(a)), j=Math.min(north-1,Math.floor(b));
    const lerp=k=>get(i,k)*(1-a+i)+get(i+1,k)*(a-i);
    return lerp(j)*(1-b+j)+lerp(j+1)*(b-j);
  };
  const verts=seq(ny).map(j=>seq(nx).map(i=>P(xs(i),ys(j),get(i,j))));
  // A horizontal cut has at most one crossing per row. Include exact edge
  // intersections for contours that leave the plane partway through.
  function contour(level) {
    const curves=[];
    let curve=[];
    const end=()=>{if(curve.length>1)curves.push(curve);curve=[]};
    for (let j=0;j<=north;j++){
      let i=0;
      while(i<=east && get(i,j)>level)i++;
      if (i>0 && i<=east) {
        const x=xs(i-1)+h*(get(i-1,j)-level)/(get(i-1,j)-get(i,j));
        if (!curve.length && j) {
          const k=get(0,j-1)<level?0:east;
          const b=(level-get(k,j-1))/(get(k,j)-get(k,j-1));
          if (b>=0 && b<=1)curve.push([xs(k),ys(j-1)+b*h]);
        }
        curve.push([x,ys(j)]);
      } else if(curve.length) {
        const k=i===0?0:east;
        const b=(level-get(k,j-1))/(get(k,j)-get(k,j-1));
        if (b>=0 && b<=1)curve.push([xs(k),ys(j-1)+b*h]);
        end();
      }
    }
    end();return curves;
  }
  const stroke=tint(blue,.46);
  let body="",under="",over="";
  const frame=[base(0,0),base(east,0),base(east,north),base(0,north)];
  if (!flat) {
    under+=poly(frame,tint(blue,.034),tint(blue,.35),.8);
    for(const i of [0,east])for(const j of [0,north]){
      under+=line(base(i,j),verts[j][i],stroke,.8,dash("2 3"));
    }
  }
  const fronts=[];
  for(let j=0;j<north;j+=2)for(let i=0;i<east;i+=2) {
    const v=get(i+1,j+1), level=(v-zMin)/dz;
    const slope=(get(i,j+1)-get(i+2,j+1))/dz;
    const fill=tint(blue,clamp(.045+.32*level+.84*slope+.085*Math.sqrt(level),.02,.64));
    const face=[verts[j][i],verts[j][i+1],verts[j][i+2],verts[j+1][i+2],
      verts[j+2][i+2],verts[j+2][i+1],verts[j+2][i],verts[j+1][i]];
    fronts.push([camera.depth(xs(i+1),ys(j+1)),poly(face,fill,fill,.7)]);
  }
  body+=fronts.sort((a,b)=>b[0]-a[0]).map(r=>r[1]).join("");
  if(!flat) {
    for (const j of seq(ny)) if(j%2===0)body+=trace(verts[j],tint(blue,j%8===0?.61:.43),j%8===0?.84:.56);
    for (const i of seq(nx)) if(i%2===0)body+=trace(verts.map(row=>row[i]),tint(blue,i%8===0?.57:.36),i%8===0?.75:.5);
  }
  const levels=seq(17).map(i=>zMin+dz*((i+1)/18)**1.8);
  let last=-1e4;
  for(const [index,level] of levels.entries()){
    for(const points of contour(level)){
      if(flat) {
        const line2d=points.map(([x,y])=>P(x,y,level));
        body+=trace(line2d,tint(blue,.64),index%3===0?1.15:.72);
        const [x,y]=line2d.at(-1);
        if (y<height*.19 && Math.abs(x-last)>(small?44:52) && x>42 && x<width-20) {
          over+=text(x,y+17,fmt(level,2),small?11:12,blue,"middle",500,halo);last=x;
        }
      } else {
        under+=trace(points.map(([x,y])=>P(x,y,floor)),tint(blue,.5),.83);
        if(index%2===0)body+=trace(points.map(([x,y])=>P(x,y,level)),blue,.8,'stroke-opacity=".52"');
      }
    }
  }
  const edge=flat?frame:[...verts[0],...verts.map(v=>v[east]),...verts[north].slice().reverse(),...verts.map(v=>v[0]).reverse()];
  body+=poly(edge,"none",tint(blue,.8),1.15);
  const start=P(0,0,value(0,0));
  if(!flat){
    const points=[[0,0],[east,0],[east,north],[0,north]];
    const left=points.sort((a,b)=>base(...a)[0]-base(...b)[0])[0];
    const [i,j]=left, top=verts[j][i];
    const right=top[0]<44;
    const label=fmt(get(i,j),2);
    body+=text(top[0]+(right?4:-5),top[1]-7,label,small?11:12,muted,right?"start":"end",400,halo);
    under+=line(P(0,0,floor),start,muted,1,dash("2 2"))+circle(P(0,0,floor),2.5,ink);
  } else {
    body+=line(P(0,ys(0)),P(0,ys(north)),muted,.9,dash())+line(P(xs(0),0),P(xs(east),0),muted,.9,dash());
  }
  // Multiplying BOTH unit-step displacements by the same display factor
  // preserves their length ratio in the plane. The height samples the loss.
  const reference=3.85;
  const ray=(r,theta)=>{
    const a=reference*r*Math.cos(theta), b=reference*r*Math.sin(theta);
    return seq(34).map(i=>{const x=a*i/33,y=b*i/33;return P(x,y,value(x,y))});
  };
  const theta=after.degrees*Math.PI/180;
  const ref=ray(1,0), changed=ray(after.ratio,theta);
  if(flat && theta>.025) {
    const arc=seq(16).map(i=>P(.9*Math.cos(i*theta/15),.9*Math.sin(i*theta/15)));
    body+=poly([start,...arc],tint(blue,.28))+trace(arc,blue,1.4);
  }
  const size=small?3.1:3.7, head=small?10:12;
  body+=arrow(ref,ink,size,head);
  body+=arrow(changed,blue,size,head);
  if(after.ratio>=.985 && theta<.045)body+=trace(ref,ink,1.6,dash("4 4"));
  body+=circle(start,small?4.3:5.2,ink,white,1.7);
  const tag=(end,msg,c,dir)=>{
    const y=clamp(end[1]+dir*(small?18:21)+4,16,height-6);
    return text(clamp(end[0],28,width-28),y,msg,small?12:14,c,"middle",700,halo);
  };
  body+=tag(ref.at(-1),"1.000×",ink,1)+tag(changed.at(-1),after.ratio.toFixed(3)+"×",blue,-1);
  if(!flat)body+=hit("rotate",0,0,width,height,"","grab");
  return under+body+over;
}
