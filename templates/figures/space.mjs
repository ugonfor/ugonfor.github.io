// One numerical model for the static article, editable SVGs and explicit comparisons.
// Kept as a factory so a self-contained HTML file works offline, including over file://.
export function createSpace(data,colors={}) {
  const INK=colors.ink||'#131215', RULE=colors.gray||'#CBCBCC', ACCENT=colors.accent||'#29549B', W='#ffffff';
  const sans='Arial, Apple SD Gothic Neo, Malgun Gothic, Noto Sans CJK KR, sans-serif', serif='Georgia, Times New Roman, serif', mono='Menlo, Consolas, monospace';
  const toRGB=c=>c.slice(1).match(/../g).map(v=>parseInt(v,16));
  const mix=(a,b,k)=>'#'+toRGB(a).map((n,i)=>Math.round(n*(1-k)+toRGB(b)[i]*k).toString(16).padStart(2,'0')).join('');
  const tint=(c,k)=>mix(W,c,k), subdued=tint(INK,.72), axis=tint(INK,.49), light=tint(INK,.11);
  const {PI,cos,sin,hypot,abs,max,min,sqrt,floor,ceil,exp,round,atan2}=Math, deg=PI/180;
  const clamp=(n,a=0,b=1)=>min(b,max(a,n)), lerp=(x,y,t)=>x+(y-x)*t, ease=x=>clamp(x)**2*(3-2*clamp(x));
  const add=(a,b)=>a.map((v,i)=>v+b[i]), sub=(a,b)=>a.map((v,i)=>v-b[i]), scale=(a,n)=>a.map(v=>v*n);
  const blend=(a,b,t)=>a.map((x,i)=>lerp(x,b[i],t)), dot=(a,b)=>a.reduce((s,v,i)=>s+v*b[i],0);
  const unit=v=>scale(v,1/(hypot(...v)||1)), cross=(a,b)=>[a[1]*b[2]-a[2]*b[1],a[2]*b[0]-a[0]*b[2],a[0]*b[1]-a[1]*b[0]];
  const angle=(a,b)=>atan2(hypot(...cross(a,b)),dot(a,b))/deg;
  const angle2=(a,b)=>atan2(abs(a[0]*b[1]-a[1]*b[0]),dot(a,b))/deg;
  const seq=n=>Array.from({length:n},(_,i)=>i), n=x=>Math.round(x*100)/100, xy=p=>n(p[0])+','+n(p[1]);
  const safe=s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;');
  const clean=(x,p=5)=>String(+x.toFixed(p)).replace(/^-/,'−');
  const line=(a,b,c=INK,w=1,extra='')=>`<path d="M${xy(a)}L${xy(b)}" fill="none" stroke="${c}" stroke-width="${w}" ${extra}/>`;
  const path=(points,c=INK,w=1,fill='none',extra='',close=false)=>`<path d="M${points.map(xy).join('L')}${close?'Z':''}" fill="${fill}" stroke="${c}" stroke-width="${w}" stroke-linejoin="round" ${extra}/>`;
  const poly=(p,fill,c='none',w=1,extra='')=>path(p,c,w,fill,extra,true);
  const box=(x,y,w,h,fill,stroke='none',sw=1,extra='')=>`<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${extra}/>`;
  const circ=(p,r,f=INK,c='none',w=1)=>`<circle cx="${n(p[0])}" cy="${n(p[1])}" r="${n(r)}" fill="${f}" stroke="${c}" stroke-width="${w}"/>`;
  const diamond=(p,r,f=ACCENT,c=W,w=1.5)=>poly([[0,-r],[r,0],[0,r],[-r,0]].map(q=>add(p,q)),f,c,w);
  const group=(s,ext)=>`<g ${ext}>${s}</g>`, trans=(s,x,y,k=1)=>group(s,`transform="translate(${n(x)} ${n(y)}) scale(${k})"`);
  const text=(x,y,t,size=18,anchor='middle',fill=INK,weight=400,font=sans,other='')=>`<text x="${n(x)}" y="${n(y)}" text-anchor="${anchor}" fill="${fill}" font-family="${font}" font-size="${size}" font-weight="${weight}" ${other}>${safe(t)}</text>`;
  const math=(x,y,t,size=23,anchor='middle',fill=INK)=>text(x,y,t,size,anchor,fill,400,serif,'font-style="italic"');
  const small=(x,y,t,anchor='start',c=subdued,s=15)=>text(x,y,t,s,anchor,c,600,sans,'letter-spacing="1.25"');
  const dash=(len='5 5')=>`stroke-dasharray="${len}"`;
  const arrow=(a,b,c=INK,w=2,r=11,more='')=>{
    const d=unit(sub(b,a)),e=scale([-d[1],d[0]],r*.38),j=sub(b,scale(d,r));
    return line(a,sub(b,scale(d,.8*r)),c,w,more)+poly([b,add(j,e),sub(j,e)],c);
  };
  const svg=(body,width,height,title,desc='')=>`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-label="${safe(title)}"><title>${safe(title)}</title><desc>${safe(desc)}</desc>${box(0,0,width,height,W)}${body}</svg>`;
  // IEEE binary32 input, BF16 round-to-nearest, ties-to-even. NaNs and infinities rejected at load.
  const bits=new Uint32Array(1),f32=new Float32Array(bits.buffer);
  const bitsOf=x=>{f32[0]=x;return bits[0]};
  const fromBits=w=>{bits[0]=w;return f32[0]};
  const bf16=x=>{const u=bitsOf(x);return fromBits((u+0x7fff+((u>>>16)&1))&0xffff0000)};
  const ce=z=>{const a=max(...z),w=z.map(x=>exp(x-a)),sum=w.reduce((s,x)=>s+x,0),p=w.map(x=>x/sum);
    return {loss:(a-z[0])+Math.log(sum),p,g:[-p[1]-p[2],p[1],p[2]]}};
  const fpDot=(h,w)=>h.reduce((s,v,i)=>Math.fround(s+Math.fround(v*w[i])),0);
  const matrix=(x,rows,cols)=>Array.isArray(x)&&x.length===rows&&x.every(r=>Array.isArray(r)&&r.length===cols&&r.every(v=>Number.isFinite(v)&&abs(v)<=1000&&Math.fround(v)===v));
  const {hidden:H,weights:F,row:focus,column:which}=data,T=H?.length,D=H?.[0]?.length;
  if(!(T>=2&&T<=8&&D>=2&&D<=8&&matrix(H,T,D)&&matrix(F,3,D)&&data.target===0&&Number.isInteger(focus)&&focus>=0&&focus<T&&[0,1,2].includes(which)))throw Error('Use 2–8 FP32 rows and features, 3 class rows, a valid focus and target index 0.');
  const pretty=x=>witness&&x===z[1]?'16.0625 + 2⁻¹⁹':exact(x);
  const names=['y','A','B'], Z=H.map(h=>F.map(w=>fpDot(h,w))),z=Z[focus];
  if(!data.window||!Array.isArray(data.window)||data.window.length!==2)throw Error('Set a BF16 window.');
  const [lo,hi]=data.window, step=lo/128, count=round((hi-lo)/step);
  if(!(Number.isInteger(Math.log2(lo))&&lo>=.125&&lo<=64&&count>=3&&count<=16&&hi===lo+count*step&&z.every(x=>x>=lo&&x<=hi)))throw Error('Choose a positive power-of-two lower edge and 3–16 BF16 steps covering the selected logits.');
  const tick=lo/8388608, witness=z.every((x,i)=>bitsOf(x)===[0x41820000,0x41808001,0x41808000][i]);
  const sample=(offset=0)=>{
    if(![-1,0,1].includes(offset))throw Error('Shift must be −1, 0, or +1 local FP32 step.');
    const u=z.map(x=>x+offset*tick), q=u.map(bf16), a=ce(u), b=ce(q);
    return {u,q,a,b,theta:angle(a.g,b.g),proof:witness&&offset===0};
  };
  const fmt=(x,p=9)=>clean(x,p);
  const fmtTheta=x=>x===0?'0°':x<1e-7?x.toExponential(2)+'°':x.toFixed(x<.01?8:5)+'°';
  const order=v=>[0,1,2].sort((a,b)=>v[b]-v[a]).map((j,i,idx)=>(i?(v[j]===v[idx[i-1]]?' = ':' > '):'')+names[j]).join('');
  const model=data.model;
  if(model) {
    const valid=(x,a,b)=>Number.isInteger(x)&&x>=a&&x<=b;
    const textOK=(x,n)=>typeof x==='string'&&x.length>0&&x.length<=n&&!/[<>\r\n]/.test(x);
    if(!Array.isArray(model.steps)||!valid(model.steps.length,3,8)||!valid(model.selected,0,model.steps.length-1)||
      !valid(model.tokens,2,10)||!valid(model.features,2,12)||!textOK(model.ko,32)||!textOK(model.en,49)||
      model.steps.some((r,i)=>!textOK(r.en,22)||!textOK(r.ko,14)||!textOK(r.var,3)||!textOK(r.expr,35)||
        (r.skip!==undefined&&!valid(r.skip,0,i-2))))throw Error('Check the dimensions, labels and skip indices of the model.');
  }
  const initial=()=>({layer:model?.selected??0,lang:'ko',scene:'tensor',view:1,turn:0,tilt:0,col:which,offset:0,slice:z[2],terrace:true,phase:1,gray:false});
  const stats=s=>({T,D,H,F,Z,z,lo,hi,step,tick,count,witness,focus,which,...sample(s?.offset??0)});
  const local=s=>(en,ko)=>s.lang==='ko'?ko:en;
  // All coordinates are recomputed from geometry. Parallel projection keeps lengths
  // on a plane in proportion exactly when its normal faces the camera.
  function camera(yaw,pitch) {
    const y=yaw*deg,p=pitch*deg;
    const X=[cos(y),-sin(y),0],Y=[sin(y)*sin(p),cos(y)*sin(p),-cos(p)],Z=[sin(y)*cos(p),cos(y)*cos(p),sin(p)];
    return {project:v=>[dot(v,X),dot(v,Y)],depth:v=>dot(v,Z),X,Y,Z};
  }
  function fit(points,L,R,top,bot) {
    const x=points.map(p=>p[0]),y=points.map(p=>p[1]),cx=(min(...x)+max(...x))/2,cy=(min(...y)+max(...y))/2;
    const k=min((R-L)/max(1e-10,max(...x)-min(...x)),(bot-top)/max(1e-10,max(...y)-min(...y)));
    return p=>[(L+R)/2+(p[0]-cx)*k,(top+bot)/2+(p[1]-cy)*k];
  }

  // Cuboids live in (feature, depth, −row). The side facing the camera is
  // selected from the sign of the camera direction. SVG text lies on the tile.
  function cuboids(M,cx,cy,cell,cam,highlight,label,layer=1,tag=false) {
    const rows=M.length,cols=M[0].length, gutter=.08, t=.53;
    const p=(x,y,z)=>[x-cols/2,y,-z+rows/2];
    const P=v=>add([cx,cy],scale(cam.project(v),cell));
    const plane=(x,y,z)=>P(p(x,y,z));
    const tiles=[];
    for(let i=0;i<rows;i++)for(let j=0;j<cols;j++){
      const active=highlight(i,j),v=M[i][j], depth=active ? .37*layer : 0;
      const x=j+gutter/2,X=j+1-gutter/2,y=i+gutter/2,Y=i+1-gutter/2;
      const c=p(j+.5,depth,i+.5);
      const face=active?ACCENT:tint(INK,.032+.074*clamp(abs(v)/(cols<=3?20:4)));
      const stroke=active?mix(INK,ACCENT,.74):tint(INK,.58);
      const f=(a,b,d=depth)=>plane(a,d,b),a=f(x,y),b=f(X,y),d=f(x,Y),e=f(X,Y);
      const back=(u,v)=>f(u,v,depth-t);
      let body='';
      if(cam.Z[2]>1e-6)body+=poly([a,b,back(X,y),back(x,y)],active?tint(ACCENT,.57):tint(INK,.035),stroke,.95);
      if(abs(cam.Z[0])>1e-6){const u=cam.Z[0]>0?X:x;
        body+=poly([f(u,y),f(u,Y),back(u,Y),back(u,y)],active?mix(ACCENT,INK,.28):tint(INK,.28),stroke,.95);
      }
      body+=poly([a,b,e,d],face,stroke,1.05);
      const [tx,ty]=P(c),sym=label(v,i,j);
      const fs=min(.435,1.24/max(2,sym.length)),weight=active?700:400;
      const m=[cam.X[0]*cell,cam.Y[0]*cell,0,-cam.Y[2]*cell,tx,ty].map(v=>Math.round(v*10000)/10000).join(' ');
      body+=group(text(0,fs*.34,sym,fs,'middle',active?W:subdued,weight,sans),`transform="matrix(${m})"`);
      tiles.push({d:cam.depth(c),body:tag?group(body,`data-col="${j}"`):body});
    }
    return tiles.sort((a,b)=>a.d-b.d).map(t=>t.body).join('');
  }
  const exact=v=>String(v).replace(/^-/,'−');
  function tensor(s,compact) {
    const L=local(s), r=s.col, v=s.view, phase=s.phase;
    const cam=camera((32+s.turn)*v,(26+s.tilt)*v);
    const Wt=seq(D).map(d=>F.map(w=>w[d]));
    const active=names[r],a=H[focus].map((x,k)=>Math.fround(x*F[r][k])),out=z[r],q=bf16(out);
    const size=compact?min(39,214/max(D,T)):min(44,260/max(D,T));
    const axisSize=compact?23:20, k=compact?1.12:1;
    const short=v=>exact(v).length<=4?exact(v):clean(v,1)+'…';
    const term=(v,i,j)=>exact(v).length<=4?exact(v):(j===r?'w':'·');
    const logit=(v,i,j)=>i===focus?['y','A','B'][j]:'·';
    const op=(x,y,c)=>text(x,y,c,compact?40:38,'middle',subdued,400,sans);
    function obj(M,x,y,top,bottom,t,name,shape,hi,label,ph){
      return (t==='Wᵀ'?math(x-4,y+top,'W',28)+math(x+18,y+top-12,'T',16):math(x,y+top,t,28)) +
        cuboids(M,x,y,size,cam,hi,label,ph,M!==H)+
        text(x,y+bottom,name,axisSize,'middle',INK,600)+
        text(x,y+bottom+26,shape,axisSize-1,'middle',subdued,400,sans);
    }
    const u=compact?[144,179,-146,159]:[199,179,-145,164],w=compact?[458,179,-146,159]:[566,179,-145,164],o=compact?[140,564,-137,141]:[892,179,-145,164];
    let b=obj(H,...u,'H',L('Hidden states','은닉 상태'),T+' × '+D,(i,j)=>i===focus,short,ease(phase*4));
    b+=op(compact?302:401,193,'×');
    b+=obj(Wt,...w,'Wᵀ',L('LM head','LM 헤드'),D+' × 3',(i,j)=>j===r,term,ease(phase*4-1));
    b+=op(compact?268:726,compact?574:193,compact?'→':'=');
    b+=obj(Z,...o,'Z',L('Logits','로짓'),T+' × 3',(i,j)=>i===focus&&j===r,logit,ease(phase*4-2));
    const num=pretty(out),cast=exact(q);
    const useW=F[r].findIndex(x=>exact(x).length>4);
    const sum=a.map((x,i)=>i===useW?(H[focus][i]===1?'w':exact(H[focus][i])+'w'):exact(x)).join(' + ').replaceAll('+ −','− ');
    const long=F[r][useW];
    if(!compact) {
      b+=line([32,397],[1048,397],RULE);
      b+=small(36,430,L('ROW ','행 ')+(focus+1)+'   ×   '+L('COLUMN ','열 ')+active,'start',subdued,15);
      b+=text(36,467,sum,min(24,700/max(1,sum.length)),'start',INK,400,serif);
      if(long!==undefined)b+=text(36,496,'w = '+(witness&&long===1.0625+2**-19?'1.0625 + 2⁻¹⁹':exact(long)),17,'start',subdued);
      b+=op(518,467,'=');
      b+=small(704,430,'FP32','middle')+text(704,467,num,min(25,510/num.length),'middle',INK,400,sans);
      b+=arrow([862,459],[913,459],axis,1.5,11);
      b+=small(993,430,'BF16','middle',ACCENT)+text(993,467,cast,min(26,225/cast.length),'middle',ACCENT,600,sans);
    }else{
      b+=line([24,392],[576,392],RULE);
      b+=small(322,451,L('ROW ','행 ')+(focus+1)+'  ×  '+L('COLUMN ','열 ')+active,'start',subdued,17);
      b+=small(322,516,'FP32','start',subdued,18)+text(322,557,num,min(30,438/num.length),'start',INK,400,sans);
      b+=arrow([334,581],[334,622],axis,2,12);
      b+=small(322,660,'BF16','start',ACCENT,18)+text(322,701,cast,33,'start',ACCENT,600,sans);
    }
    return {b,w:compact?600:1080,h:compact?754:510};
  }

  // Coordinates on the loss surface are continuous in A and B. Each terrace
  // spans the neighborhood rounded to its center. At midpoints the live slice
  // selects the ties-to-even neighbor using the actual bit conversion.
  const stretch=u=>lo+(hi-lo)*u, fraction=x=>(x-lo)/(hi-lo);
  const loss=(x,y,q=false)=>ce(q?[bf16(z[0]),bf16(x),bf16(y)]:[z[0],x,y]).loss;
  const baseLoss=min(loss(lo,lo),loss(lo,lo,true)), topLoss=max(loss(hi,hi),loss(hi,hi,true));
  const level=x=>(x-baseLoss)/(topLoss-baseLoss);
  const cellLo=(i,K=count)=>max(0,(i-.5)/K),cellHi=(i,K=count)=>min(1,(i+.5)/K);
  function landscape(s) {
    const L=local(s),v=s.view,cam=camera((-41+s.turn)*v,90-(59-s.tilt)*v);
    const project=(x,y,h)=>cam.project([x,1-y,.64*(.1+h)]);
    const frame=[0,1].flatMap(x=>[0,1].flatMap(y=>[-.1,1].map(h=>project(x,y,h))));
    const fitted=fit(frame,85,553,35,427),P=(x,y,h)=>fitted(project(x,y,h));
    const base=(x,y)=>P(x,y,-.1);
    const f=(x,y)=>level(loss(stretch(x),stretch(y)));
    const Q=(i,j)=>level(loss(stretch(i/count),stretch(j/count),true));
    const j0=round((bf16(s.slice)-lo)/step),cut=fraction(s.slice);
    let b='',near='',overlay='',labels='';
    b+=poly([base(0,0),base(1,0),base(1,1),base(0,1)],tint(INK,.015),RULE);
    for(let i=0;i<=4;i++){
      const a=i/4;b+=line(base(a,0),base(a,1),light)+line(base(0,a),base(1,a),light);
    }
    // Pale back walls carry three true iso-loss guides.
    for(let i=0;i<=4;i++){
      const a=i/4;
      b+=path([P(0,1,a),P(1,1,a),P(1,0,a)],light,1,'none',dash('3 4'));
    }
    b+=line(base(0,1),P(0,1,1),RULE)+line(base(1,0),P(1,0,1),RULE);
    const side=(a,b,c,d,l,r)=>poly([P(a,b,r),P(c,d,r),P(c,d,l),P(a,b,l)],tint(INK,b===d ? .205 : .33),tint(INK,.5),.85);
    if(s.terrace) {
      for(let j=count;j>=0;j--) for(let i=count;i>=0;i--){
        const x=cellLo(i),X=cellHi(i),y=cellLo(j),Y=cellHi(j),h=Q(i,j),hit=j===j0;
        const l=i===0?-.1:Q(i-1,j), d=j===0?-.1:Q(i,j-1);
        if(v>.001)b+=side(x,y,x,Y,l,h)+side(x,y,X,y,d,h);
        const fill=hit?tint(ACCENT,.39+.36*h):tint(INK,.035+(.13+.38*(1-v))*h);
        b+=poly([P(x,y,h),P(X,y,h),P(X,Y,h),P(x,Y,h)],fill,hit?ACCENT:tint(INK,.54),1.02);
        if(hit)b+=line(P(x,cut,h),P(X,cut,h),ACCENT,3);
      }
    }else{
      const N=24,YS=[...new Set([...seq(N+1).map(i=>i/N),cut])].sort((a,b)=>a-b);
      for(let j=YS.length-2;j>=0;j--) for(let i=N-1;i>=0;i--){
        const x=i/N,X=(i+1)/N,y=YS[j],Y=YS[j+1],h=f(x,y);
        const p=P(x,y,h),q=P(X,y,f(X,y)),r=P(X,Y,f(X,Y)),t=P(x,Y,f(x,Y));
        if(!i)b+=poly([base(x,y),base(x,Y),t,p],tint(INK,.18),RULE,.85);
        if(!j)b+=poly([base(x,y),base(X,y),q,p],tint(INK,.1),RULE,.85);
        b+=poly([p,q,r,t],tint(INK,.012+(.145+.42*(1-v))*h),tint(INK,.36),.83);
        if(y===cut)b+=line(p,q,ACCENT,3.75);
        if(Y===cut)b+=line(t,r,ACCENT,3.75);
      }
    }
    const pp=base(0,0),pa=base(1,0),pb=base(0,1);
    const h=clamp(1-2.2*v);
    if(v>.39){
      const top=P(0,1,1),x=pb[0]-10,alpha=clamp((v-.39)/.24);
      let axisText=line([x,pb[1]],[x,top[1]],axis,1.35)+text(max(88,x-14),top[1]-19,'CE (nat)',17,'end',subdued,600);
      for(const r of [0,.5,1]){
        const yy=P(0,1,r)[1];
        axisText+=line([x-5,yy],[x,yy],axis,1.3)+text(x-11,yy+5,clean(lerp(baseLoss,topLoss,r),2),16,'end',subdued);
      }
      labels+=group(axisText,`opacity="${n(alpha)}"`);
    }else{
      let legend=text(43,117,'CE (nat)',17,'middle',subdued,600);
      for(let i=0;i<=60;i++){
        const k=1-i/60,t=s.terrace ? .035+(.13+.38*(1-v))*k : .012+(.145+.42*(1-v))*k;
        legend+=box(36,155+2.65*i,14,2.8,tint(INK,t));
      }
      legend+=text(43,145,clean(topLoss,2),16,'middle',subdued)+text(43,340,clean(baseLoss,2),16,'middle',subdued);
      labels+=group(legend,`opacity="${n(clamp((.39-v)/.3))}"`);
    }
    near+=line(pp,pa,INK,1.45)+line(pp,pb,INK,1.45);
    labels+=text(pp[0]-12*h,pp[1]+24,clean(lo,4),18,'middle',subdued);
    labels+=text(pa[0]+11*v,pa[1]+23,clean(hi,5),18,'middle',subdued);
    labels+=text(pb[0]-13-5*v,pb[1]+5+18*v,clean(hi,5),18,'end',subdued);
    const ax=blend(pp,pa,.53),ay=blend(pp,pb,.54);
    labels+=math(ax[0]+17*v,ax[1]+31,'A',24)+math(ay[0]-20-12*h,ay[1]+31*v+5*h,'B',24,'middle',ACCENT);
    const m=base(0,cut);
    near+=circ(m,4.8,ACCENT,W,1.2);
    const pt=P(fraction(z[1]),cut,s.terrace?Q(round((bf16(z[1])-lo)/step),j0):f(fraction(z[1]),cut));
    if(s.terrace)overlay+=diamond(pt,8);else overlay+=circ(pt,6,INK,W,2);
    const mode=s.terrace?L('Rounded logits','반올림한 로짓'):L('Original logits','원래 로짓');
    labels+=small(310,491,mode+'    /    '+(v>.001?'3D':'2D'), 'middle',subdued,16);
    return b+near+overlay+labels;
  }
  function section(s) {
    const L=local(s),b=s.slice,top=82,bottom=374,left=66,right=445,width=right-left;
    const real=x=>loss(stretch(x),b),quant=i=>loss(stretch(i/count),b,true);
    const mn=baseLoss,mx=topLoss,rng=mx-mn;
    const step0=10**floor(Math.log10(rng/4)),delta=[1,2,2.5,5,10].map(n=>n*step0).find(x=>x>=rng/5.5);
    const l=floor(mn*2/delta-.02)*delta/2,h=l+ceil((mx-l)/delta+.015)*delta;
    const pt=(x,v)=>[left+width*x,bottom-(bottom-top)*(v-l)/(h-l)];
    let t=text(12,36,'CE (nat)',20,'start',subdued,600)+text(right,36,'B = '+fmt(b,7),'18','end',ACCENT,600);
    for(let j=0;j<=round((h-l)/delta);j++){
      const v=l+delta*j,[x,y]=pt(0,v);
      t+=line([x,y],[right,y],light,.95)+text(x-10,y+5,clean(v,5),17,'end',subdued);
    }
    t+=path([[left,top-5],[left,bottom],[right+8,bottom]],axis,1.25);
    const digits=(hi-lo)<.04?5:3;
    for(let j=0;j<=2;j++){
      const [x,y]=pt(j/2,l);
      t+=line([x,y],[x,y+6],axis,1.2)+text(x,y+29,clean(stretch(j/2),digits),18,'middle',subdued);
    }
    t+=math(right+26,bottom+28,'A',22,'start');
    for(let j=0;j<=count;j++){
      const slice=stretch(j/count);
      t+=path(seq(49).map(i=>pt(i/48,loss(stretch(i/48),slice))),tint(INK,.19),1.05);
    }
    const draw=seq(129).map(i=>pt(i/128,real(i/128)));
    t+=path(draw,INK,s.terrace?2.35:3.3);
    for(let i=0;i<=count;i++){
      const x=cellLo(i),X=cellHi(i),val=quant(i);
      if(i)t+=line(pt(x,quant(i-1)),pt(x,val),tint(ACCENT,.55),1.35,dash('3 3'));
      t+=line(pt(x,val),pt(X,val),ACCENT,s.terrace?3.15:2);
      if(count<=10&&i)t+=circ(pt(x,val),2.8,i%2?W:ACCENT,ACCENT,1.45);
      if(count<=10&&i<count)t+=circ(pt(X,val),2.8,i%2?W:ACCENT,ACCENT,1.45);
    }
    const f=fraction(z[1]),u=pt(f,real(f)),q=pt(f,loss(z[1],b,true));
    t+=s.terrace?diamond(q,8):circ(u,6,INK,W,1.8);
    t+=line([49,456],[89,456],INK,2.5)+circ([69,456],4.5)+text(100,462,L('Original','원래 값'),19,'start');
    t+=path([[244,462],[266,462],[266,450],[287,450]],ACCENT,2.8)+diamond([266,456],6,ACCENT,ACCENT,0)+text(301,462,L('After BF16','BF16 저장 후'),19,'start',ACCENT,600);
    return t;
  }
  function surface(s,compact) {
    if(compact)return {b:trans(landscape(s),-10,0)+line([26,521],[574,521],RULE)+trans(section(s),30,544,1.13),w:600,h:1093};
    return {b:landscape(s)+trans(section(s),594,0),w:1080,h:510};
  }

  const U=scale([-2,1,1],1/sqrt(6)), V=scale([0,1,-1],1/sqrt(2)), N=scale([1,1,1],1/sqrt(3));
  const corners=[[1,0,0],[0,1,0],[0,0,1]];
  const basis=p=>[dot(p,U),-dot(p,V),dot(p,N)];
  const plane=p=>basis(p).slice(0,2);
  function simplex(s) {
    const L=local(s),v=s.view,d=sample(s.offset),cam=camera((-25+s.turn)*v,90-(68-s.tilt)*v);
    const first=p=>cam.project(basis(p)),O=[0,0,0];
    const fitted=fit([...corners,O].map(first),75,557,45,409),P=p=>fitted(first(p));
    const [y,A,B]=corners.map(P),o=P(O),p=P(d.a.p),q=P(d.b.p),c=blend(p,q,.5);
    let body='',grid='',top='',under=poly([o,y,A],tint(INK,.056))+poly([o,A,B],tint(INK,.107))+poly([o,B,y],tint(INK,.085));
    const center=scale(add(add(y,A),B),1/3),radius=max(16,hypot(...sub(p,q))*.5+10);
    for(let k=0;k<3;k++){
      const p=corners[k],a=corners[(k+1)%3],b=corners[(k+2)%3];
      const u=P(p),mid=blend(P(a),P(b),.5);
      under+=line(o,u,axis,1.5,dash('6 5'));
      for(let i=1;i<10;i++){
        const r=i/10,l=P(blend(p,a,r)),m=P(blend(p,b,r));
        grid+=line(l,m,i===5?tint(INK,.26):tint(INK,.16),i===5?1.22:1);
        const mark=blend(o,u,r),step=unit([u[1]-o[1],o[0]-u[0]]);
        under+=line(add(mark,scale(step,-2.7)),add(mark,scale(step,2.7)),axis,1);
      }
      const vec=unit(sub(u,center)),t=add(u,scale(vec,25));
      top+=circ(u,4.8,k===0?INK:W,INK,2)+math(t[0]-4,t[1]+5,'e',24)+math(t[0]+9,t[1]+11,names[k],15);
    }
    if(corners.every(v=>hypot(...sub(o,P(v)))>46))under+=circ(o,4,W,axis,1.8)+text(o[0],o[1]+23,'0',17,'middle',subdued);
    body+=group(under,`opacity="${n(v)}"`);
    body+=poly([y,A,B],tint(INK,.008),INK,1.8,'fill-opacity=".84"')+grid;
    body+=line(y,p,W,6)+line(y,q,W,6)+arrow(y,p,INK,2.8,11)+arrow(y,q,ACCENT,2.8,11);
    body+=circ(p,5,INK,W,1.7)+diamond(q,6.8,ACCENT,W,1.35)+top;
    body+=circ(c,radius,'none',axis,1.35);
    const projected=angle2(sub(p,y),sub(q,y));
    const screen=v<1e-6?L('Face-on','정면에서 본 각도'):L('Projected angle','화면에 투영된 각도');
    const result=projected<.001?'< 0.001°':projected.toFixed(3)+'°';
    body+=text(312,492,screen+'    '+result,20,'middle',subdued);
    return {body,c,radius,projected,scale:hypot(...sub(y,A))/hypot(...sub(first(corners[0]),first(corners[1])))};
  }
  // Euclidean close-up, always normal to the plane. Keep the same metric on
  // both axes. No angle is measured between the endpoints of the inset.
  function lens(s,scaleOnPage) {
    const L=local(s),d=sample(s.offset);
    const a=plane(d.a.p),b=plane(d.b.p),mid=blend(a,b,.5),origin=plane(corners[0]),gap=hypot(...sub(b,a));
    const C=[199,176],R=142,zoom=clamp(111/(gap||1e-5),100,7200);
    const P=p=>add(C,scale(sub(p,mid),zoom)),p=P(a),q=P(b),y=P(origin);
    const chord=(pt,u,r=R)=>{
      const k=dot(sub(pt,C),u),foot=sub(pt,scale(u,k)),length=sqrt(max(0,r*r-dot(sub(foot,C),sub(foot,C))));
      return [sub(foot,scale(u,length)),add(foot,scale(u,length))];
    };
    let body=circ(C,R,tint(INK,.018),RULE,1.3);
    for(const alpha of [0,60,-60]){
      const u=[cos(alpha*deg),sin(alpha*deg)],v=[-u[1],u[0]];
      for(let i=-4;i<=4;i++){
        const [a,b]=chord(add(C,scale(v,i*31)),u);
        body+=line(a,b,tint(INK,.114),1);
      }
    }
    const point=(end,ink,shape)=>{
      const dir=unit(sub(end,y)),start=chord(end,dir)[0],begin=hypot(...sub(end,y))<hypot(...sub(end,start))?y:start;
      return arrow(begin,end,ink,3.1,15,shape?dash('9 4'):'')+
        (shape?diamond(end,9,ACCENT,W,2.4):circ(end,7,INK,W,2.4));
    };
    body+=point(p,INK,false)+point(q,ACCENT,true);
    body+=circ(C,R,'none',axis,1.5);
    const highFirst=q[1]<=p[1],left=p[0]<q[0];
    function label(pt,upper,name,c) {
      const endY=upper?99:251;
      const elbow=[353,endY],ini=add(pt,[12,upper?-10:10]);
      return path([ini,elbow,[368,endY]],c,1.35)+text(380,endY+6,name,17,'start',c,600);
    }
    if(gap>.000005){
      body+=label(p,!highFirst,'FP32',INK)+label(q,highFirst,'BF16',ACCENT);
    }else{
      body+=text(372,167,'FP32',17,'start',INK,600)+text(372,199,'BF16',17,'start',ACCENT,600);
    }
    body+=text(201,358,L('Face-on detail','정면에서 본 끝점')+'   ×'+(zoom/scaleOnPage).toFixed(1),18,'middle',subdued);
    body+=line([10,389],[434,389],RULE,1);
    body+=text(16,426,L('True angle','실제 각도'),18,'start',INK,600);
    body+=text(434,432,fmtTheta(d.theta),d.theta<.001?34:42,'end',ACCENT,400,sans);
    body+=text(220,482,d.proof?'Lean     2.06° < θ ≤ 2.07°':L('Numerical evaluation','수치 계산')+'    ·    FP64',20,'middle',subdued,400,sans);
    return body;
  }
  function gradient(s,compact) {
    const a=simplex(s);
    if(compact)return {b:trans(a.body,-8,0)+line([25,519],[575,519],RULE)+trans(lens(s,a.scale/1.19),35,542,1.19),w:600,h:1146,projected:a.projected};
    const end=[615+199,176],d=unit(sub(end,a.c));
    const tie=line(add(a.c,scale(d,a.radius)),sub(end,scale(d,142)),axis,1.4,dash('5 5'));
    return {b:a.body+tie+trans(lens(s,a.scale),615,0),w:1080,h:510,projected:a.projected};
  }
  // The stack and the wiring diagram are two views of the same sequence of
  // activations. Indices, skip sources and symbolic expressions come from JSON.
  function block(s,compact) {
    const L=local(s), rows=model.steps, hit=s.layer, selected=rows[hit];
    const m=rows.length,v=s.view,rowsY=i=>42+378*i/(m-1);
    const T=model.tokens,D=model.features;
    const cam=camera((-32+s.turn)*v,90-(81-.17*s.tilt)*v);
    const pos=(x,y,z)=>cam.project([x-D/2,y-T/2,z]);
    const full=[pos(0,0,0),pos(D,T,0),pos(0,T,0),pos(D,0,0)];
    const rx=max(...full.map(u=>abs(u[0]))),ry=max(...full.map(u=>abs(u[1])));
    const az=clamp((v-.78)/.22),sep=ease((v-.18)/.82);
    const k=min(204/rx,lerp(155,156/(m-1),az)/ry);
    const X=282,fh=lerp(0,6.8,v),Y=i=>lerp(225,rowsY(i),sep);
    const start=i=>add([X,Y(i)],scale(pos(D,lerp(T/2,T,v),0),k));
    function slab(i){
      const c=rows[i],active=i===hit,skip=i===selected.skip;
      const p=(x,y,h=0)=>add([X,Y(i)+h],scale(pos(x,y,0),k));
      const a=p(0,0),b=p(D,0),d=p(D,T),e=p(0,T);
      const edge=active?ACCENT:skip?INK:tint(INK,.62);
      let bdy='';
      const side=(a,b,fill)=>poly([a,b,add(b,[0,fh]),add(a,[0,fh])],fill,edge,1.05);
      if(fh>.001)bdy+=side(a,e,active?mix(INK,ACCENT,.73):tint(INK,skip ? .67 : .27))+side(e,d,active?ACCENT:tint(INK,skip ? .56 : .17));
      bdy+=poly([a,b,d,e],active?tint(ACCENT,.2):skip?tint(INK,.135):tint(INK,.027),edge,active||skip?1.9:1.1);
      const inner=active?tint(ACCENT,.82):skip?tint(INK,.61):tint(INK,.37);
      for(let t=1;t<T;t++)bdy+=line(p(0,t),p(D,t),inner,1);
      for(let t=1;t<D;t++)bdy+=line(p(t,0),p(t,T),inner,1);
      if(active||skip)bdy+=poly([a,b,d,e],'none',edge,1.8);
      bdy+=math(43,Y(i)+7,c.var,active?27:23,'middle',edge);
      return group(bdy,`data-layer="${i}" opacity="${active?1:n(ease((v-.78)/.2))}"${v<.96&&!active?' pointer-events="none"':''}`);
    }
    let stack='',wire='',join='';
    for(let i=m-1;i>=0;i--)if(i!==hit&&v>.78)stack+=slab(i);
    stack+=slab(hit);
    if(v<.22){
      const x=X+D*k/2,y=225+T*k/2,t=1-v/.22;
      stack+=group(line([X-D*k/2,y+14],[x,y+14],axis,1.2)+text(X,y+42,D+' '+L('features','특성'),19)+
        line([x+12,225-T*k/2],[x+12,y],axis,1.2)+text(x+29,216,T,20,'start',subdued),`opacity="${n(t)}"`);
    }
    stack+=text(X,492,T+' × '+D+'    '+L('activations','활성값'),20,'middle',subdued);
    const center=234,ww=232,left=center-ww/2,right=center+ww/2,pad=20;
    for(let i=0;i<m;i++){
      const r=rows[i],y=rowsY(i),isAdd=r.skip!==undefined,active=i===hit;
      const ink=active?ACCENT:INK,outline=active?ACCENT:axis;
      if(i)wire+=arrow([center,rowsY(i-1)+pad],[center,y-pad-1],active?ACCENT:axis,active?2.2:1.5,8);
      if(isAdd){
        const branch=rows[r.skip].skip!==undefined;
        const y0=rowsY(r.skip)+(branch?189/(m-1):0),from=branch?center:right;
        const sx=410,stroke=active?ACCENT:tint(INK,.58),width=active?2.5:1.6;
        wire+=path([[from,y0],[sx,y0],[sx,y]],stroke,width);
        wire+=arrow([sx,y],[center+pad+1,y],stroke,width,10);
        wire+=circ([from,y0],3.7,stroke);
        wire+=math(sx+15,(y+y0)/2+7,rows[r.skip].var,22,'start',stroke);
      }
      let node='';
      if(isAdd){
        node+=circ([center,y],pad-1,active?ACCENT:W,outline,1.8);
        node+=line([center-9,y],[center+9,y],active?W:INK,2.1)+line([center,y-9],[center,y+9],active?W:INK,2.1);
      }else{
        node+=box(left,y-pad,ww,pad*2,active?ACCENT:W,outline,1.45,'rx="4"');
        node+=text(center,y+7,r[s.lang],min(20,(s.lang==='ko'?212:365)/r[s.lang].length),'middle',active?W:INK,active?600:400);
      }
      node+=math(65,y+7,r.var,23,'middle',ink);
      node+=line([85,y],[isAdd?center-pad-9:left-9,y],active?ACCENT:RULE,1.1,dash('3 4'));
      wire+=group(node,`data-layer="${i}"`);
    }
    wire+=text(center,492,selected.expr,min(23,682/selected.expr.length),'middle',ACCENT,400,serif);
    const p=start(hit),target=[568+42,rowsY(hit)];
    if(!compact)join=path([add(p,[5,0]),[517,p[1]],[555,target[1]],target],ACCENT,1.65,'none',dash('5 4'))+circ(p,3,ACCENT);
    if(compact)return {b:trans(stack,18,0)+line([24,518],[576,518],RULE)+trans(wire,26,538,1.12),w:600,h:1114};
    return {b:stack+join+trans(wire,568,0),w:1080,h:510};
  }

  function notes(s) {
    const L=local(s),d=sample(s.offset),col=names[s.col];
    if(s.scene==='block'){
      const r=model.steps[s.layer],src=model.steps[r.skip],prev=model.steps[s.layer-1];
      const dims=model.tokens+' × '+model.features;
      return {title:model[s.lang],
        intro:L('Each sheet is a '+dims+' activation. Trace it through one example block.',
          '각 판은 '+dims+' 크기의 활성값을 나타낸다. 잔차 연결의 두 입력은 어느 층에서 만날까?'),
        caption:src?L('The skip path carries '+src.var+' directly to the addition. '+r.expr+'.',
          '두 입력의 같은 위치에 있는 원소끼리 더한다. '+r.expr+'.'):
          L('Selected output · '+r.en+'      '+r.expr,'선택한 연산    '+r.ko+'      '+r.expr),
        short:L('A schematic block with dimension-preserving stages.','각 단계에서 출력 크기를 유지하는 예시 블록이다.')};
    }
    if(s.scene==='tensor'){
      const row=focus+1,src=pretty(z[s.col]),dst=exact(bf16(z[s.col]));
      return {
        title:L('How a row becomes a logit','한 행이 하나의 로짓이 되기까지'),
        intro:L('Follow a row of H and a column of Wᵀ to their dot product.','은닉 상태의 한 행과 가중치의 한 열을 내적하면 로짓 하나가 나온다.'),
        caption:witness?[
          L('The target logit, 16.25, is exactly representable in BF16.','정답 로짓 16.25는 BF16에서도 정확히 표현된다.'),
          L('A is one FP32 step above the midpoint of 16 and 16.125. It rounds up to 16.125.','A는 16과 16.125의 중간값보다 FP32 한 칸 크다. 그래서 16.125로 올라간다.'),
          L('B is exactly halfway between 16 and 16.125. The even neighbor is 16.','B는 16과 16.125의 정확한 중간에 있다. 가수부의 끝 비트가 0인 16을 택한다.')
        ][s.col]:L(`The dot product for ${col} in row ${row} gives ${src}. BF16 stores ${dst}.`,`${row}행의 ${col} 로짓을 BF16에 저장한 결과는 ${dst}. 저장 전 값은 ${src}.`),
        short:L('Select a column to trace a different logit.','다른 열을 고르면 내적에 쓰이는 값이 바뀐다.')
      };
    }
    if(s.scene==='surface'){
      const raw=loss(z[1],s.slice),stored=loss(z[1],s.slice,true);
      return {
        title:L('Where the loss turns into steps','손실 곡면에 계단이 생기는 곳'),
        intro:L('Fix the target logit at '+fmt(z[0])+'. Vary the competing logits A and B.','정답 로짓을 '+fmt(z[0])+'로 고정하고 두 경쟁 로짓 A와 B를 바꾼다.'),
        caption:L('At A = '+pretty(z[1])+' and B = '+fmt(s.slice)+', the loss goes from '+raw.toFixed(6)+' to '+stored.toFixed(6)+' nats.',
          'A = '+pretty(z[1])+', B = '+fmt(s.slice)+'에서 손실은 '+raw.toFixed(6)+'에서 '+stored.toFixed(6)+' nat로 바뀐다.'),
        short:L('The highlighted line cuts the surface at a fixed B.','굵은 선은 B를 고정하고 자른 단면이다.')
      };
    }
    return {
      title:d.proof?L('Same ranking, different direction','순위가 같아도 방향은 달라진다'):L('Does the gradient turn?','그래디언트는 얼마나 돌아갈까?'),
      intro:L('Each arrow runs from the target vertex to a softmax distribution.','정답 꼭짓점에서 확률 분포까지 그은 화살표가 로짓 그래디언트다.'),
      caption:s.offset?L('Shift every logit by '+(s.offset>0?'+1':'−1')+' FP32 step. After BF16 the ranking is '+order(d.q)+'. The angle is '+fmtTheta(d.theta)+'.','세 로짓을 모두 FP32 한 칸 '+(s.offset>0?'올리면':'내리면')+' BF16에서 '+order(d.q)+'. 회전각은 '+fmtTheta(d.theta)+'.'):L('Before the cast, '+order(d.u)+'. After the cast, '+order(d.q)+'. The logit gradient turns by '+fmtTheta(d.theta)+'.',
      '저장 전 순위는 '+order(d.u)+', 저장 후 순위는 '+order(d.q)+'. 로짓 그래디언트는 '+fmtTheta(d.theta)+' 회전한다.'),
      short:L('The actual angle is independent of the camera.','시점을 돌려도 두 벡터 사이의 실제 각도는 그대로다.')
    };
  }
  // Article figures present simultaneous comparisons. Every plate is complete
  // without a timer, hover state, perspective change or a second page.
  const alignedProducts=witness && D===6 && H[focus][5]===1 && F[1][5]===1.0625+tick && F[2][5]===1.0625 &&
    F[1].slice(0,5).every((x,j)=>x===F[2][j]&&String(x*H[focus][j]).length<=3) &&
    H[focus].slice(0,5).reduce((p,x,j)=>p+x*F[1][j],0)===15;
  function twoColumns(s,compact) {
    const L=local(s),w=compact?600:1080,h=compact?636:510;
    const caption=L('A is just above the midpoint. B is exactly on it and rounds to 16 under ties-to-even.',
      'A는 중간값보다 한 칸 커서 16.125로 올라간다. 정확히 중간에 있는 B는 짝수 쪽인 16으로 내려간다.');
    const title=L('One FP32 step becomes a gap of ⅛','FP32 한 칸 차이가 1/8로 벌어진다');
    const intro=L('Both logits lie close to the rounding boundary between 16 and 16.125.','두 로짓은 16과 16.125 사이의 반올림 경계 근처에 있다.');
    const c=sample(),y0=compact?134:207,dy=compact?78:102,x0=compact?85:72,dx=compact?66:64,last=x0+5*dx-30;
    const rim=compact?179:170,fs=compact?23:22;
    let b='';
    const head=(x,y,t)=>text(x,y,t,fs,'middle',subdued,600);
    if(!compact)b+=text(540,57,L('Each logit is the sum of six products. Only the last term differs.','여섯 항을 더해 로짓 하나를 만든다. A와 B에서 다른 항은 마지막 하나뿐이다.'),23,'middle',INK);
    b+=head(x0+2*dx,y0-79,L('First five products','앞의 다섯 항'))+head(last+rim/2,y0-79,L('Last term','마지막 항'));
    for(let i=1;i<=2;i++){
      const yy=y0+(i-1)*dy;
      b+=math(compact?27:20,yy+9,names[i],30,'middle',i===1?ACCENT:INK);
      for(let j=0;j<5;j++){
        const x=x0+j*dx;
        b+=box(x-29,yy-29,58,58,tint(INK,.035),RULE,1.1);
        b+=text(x,yy+8,exact(H[focus][j]*F[i][j]),24);
      }
      const xx=last+rim/2;
      b+=box(last,yy-29,rim,58,i===1?tint(ACCENT,.072):W,i===1?ACCENT:axis,i===1?1.7:1.15);
      b+=text(xx,yy+8,exact(F[2][5])+(i===1?' + δ':''),fs+1,'middle',i===1?ACCENT:INK,i===1?600:400);
    }
    const braceY=y0+dy+47;
    b+=path([[x0-29,braceY],[x0-29,braceY+11],[x0+4*dx+29,braceY+11],[x0+4*dx+29,braceY]],axis,1.4);
    b+=text(x0+2*dx,braceY+40,L('Sum = 15','합 = 15'),fs,'middle',subdued);
    const Y=compact?413:y0,rawX=compact?215:737,afterX=compact?478:988;
    if(compact)b+=line([20,327],[580,327],RULE);
    b+=head(rawX,Y-(compact?43:79),L('FP32 logit','FP32 로짓'))+head(afterX,Y-(compact?43:79),L('BF16 logit','BF16 저장'));
    for(let i=1;i<=2;i++){
      const yy=Y+(i-1)*dy,clr=i===1?ACCENT:INK;
      if(compact)b+=math(34,yy+9,names[i],30,'middle',clr);
      else b+=text(585,yy+9,'=',27,'middle',subdued);
      b+=text(rawX,yy+9,exact(c.u[2])+(i===1?' + δ':''),26,'middle',clr,i===1?600:400);
      b+=arrow([rawX+102,yy],[afterX-82,yy],axis,1.65,11);
      b+=text(afterX,yy+10,exact(c.q[i]),30,'middle',clr,600);
    }
    b+=text(afterX,Y+dy+(compact?57:85),L('Gap = 1/8','차이 = 1/8'),fs,'middle',ACCENT,600);
    b+=text(w/2,h-27,L('δ = 2⁻¹⁹, one FP32 step at 16','δ = 2⁻¹⁹  ·  16 근처에서 FP32 한 칸'),fs,'middle',subdued);
    return {b,w,h,title,intro,caption,alt:intro+' A = '+exact(c.u[1])+' → '+exact(c.q[1])+', B = '+exact(c.u[2])+' → '+exact(c.q[2])+'. '+caption};
  }
  function boundary(s,compact){
    const L=local(s),w=compact?600:1080,h=compact?679:510,mid=z[2],loQ=bf16(mid),hiQ=bf16(mid+tick);
    const title=L('The gradient turns most when ranks stay fixed','순위가 그대로인 행에서 그래디언트가 가장 크게 돌아갔다');
    const intro=L('Shift all three logits by the same amount. The gap A − B stays one FP32 step before rounding.',
      '저장 전 A와 B의 간격은 세 행 모두 FP32 한 칸이다. 저장 후에는 가운데 행에서만 차이가 남는다.');
    const caption=L('All three logits shift together. Each angle compares the logit gradient before and after BF16 storage.',
      '세 로짓에 같은 수를 더했다. 회전각은 각 행에서 BF16 저장 전후의 로짓 그래디언트를 비교한 값이다.');
    const cases=[-1,0,1].map(sample);
    let b='',x1=compact?123:177,dx=compact?73:82,x2=compact?442:591,dd=compact?102:138;
    const fs=compact?22:21;
    const heading=(x,y,v)=>text(x,y,v,fs,'middle',INK,600);
    const y=compact?168:175,gap=compact?154:96;
    b+=heading(compact?41:56,37,L('Shift',compact?'이동':'공통 이동'))+heading(x1+1.5*dx,37,L('FP32 inputs','FP32 입력'))+
      heading(x2+dd/2,37,L('BF16','BF16 저장'));
    if(!compact)b+=heading(937,37,L('Gradient angle','그래디언트 회전각'));
    for(let i=0;i<4;i++)b+=text(x1+i*dx,89,['m − δ','m','m + δ','m + 2δ'][i],compact?18:20,'middle',i===1?ACCENT:subdued,i===1?600:400,serif);
    for(let i=0;i<2;i++)b+=text(x2+i*dd,89,exact(i?hiQ:loQ),fs,'middle',subdued);
    b+=line([16,110],[w-16,110],RULE);
    const last=y+gap*2+(compact?83:32);
    b+=box(10,y+gap-(compact?42:40),w-20,compact?132:80,tint(ACCENT,.055));
    for(let j=0;j<4;j++){
      const x=x1+j*dx;
      b+=line([x,111],[x,last],j===1?ACCENT:RULE,j===1?1.5:1,j===1?dash('4 5'):dash('2 6'));
    }
    for(let j=0;j<2;j++)b+=line([x2+j*dd,111],[x2+j*dd,last],RULE,1,dash('2 6'));
    function mark(x,yy,k,c){
      if(k==='A')return circ([x,yy],18,c,c,1.6)+text(x,yy+7,k,20,'middle',W,600);
      return box(x-17.5,yy-17.5,35,35,W,c,2)+text(x,yy+7,k,20,'middle',c,600);
    }
    const xs=compact?40:56;
    for(const [index,r] of cases.entries()){
      const yy=y+index*gap,middle=index===1,clr=middle?ACCENT:INK;
      b+=text(xs,yy+9,['−δ','0','+δ'][index],25,'middle',clr,middle?600:400,sans);
      b+=line([x1-20,yy],[x1+3*dx+20,yy],RULE,1.4);
      for(const i of [2,1])b+=mark(x1+dx*(1+(r.u[i]-mid)/tick),yy,names[i],i===1?ACCENT:INK);
      b+=arrow([x1+3*dx+(compact?30:55),yy],[x2-(compact?40:67),yy],axis,1.55,10);
      b+=line([x2-20,yy],[x2+dd+20,yy],RULE,1.4);
      const qx=i=>x2+dd*(r.q[i]-loQ)/(hiQ-loQ);
      if(r.q[1]===r.q[2]){
        const x=qx(1); b+=box(x-32,yy-17,64,34,W,axis,1.3,'rx="4"')+text(x,yy+7,'A=B',20,'middle',INK,600);
      }else b+=mark(qx(2),yy,'B',INK)+mark(qx(1),yy,'A',ACCENT);
      const angle=fmtTheta(r.theta);
      if(compact){
        b+=box(91,yy+33,w-115,46,middle?tint(ACCENT,.055):W);
        b+=text(97,yy+63,L('Angle   ','회전각   ')+angle,24,'start',clr,middle?600:400);
        b+=text(576,yy+63,order(r.q),23,'end',clr,middle?600:400);
      }else b+=text(1044,yy+10,angle,28,'end',clr,middle?600:400);
    }
    b+=line([16,last+15],[w-16,last+15],RULE);
    b+=text(w/2,last+54,L('m = '+mid+'    ·    midpoint between '+loQ+' and '+hiQ,'m = '+mid+'    ·    '+loQ+'과 '+hiQ+'의 중간값'),fs,'middle',subdued);
    b+=text(w/2,last+90,L('δ = 2⁻¹⁹  ·  one FP32 step  ·  y₀ = '+z[0],'δ = 2⁻¹⁹  ·  FP32 한 칸  ·  정답 로짓 초깃값 '+z[0]),fs,'middle',subdued);
    const alt=intro+' '+cases.map((a,i)=>['−δ','0','+δ'][i]+' → '+order(a.q)+', θ = '+fmtTheta(a.theta)).join('. ')+'. '+caption;
    return {b,w,h,title,intro,caption,alt};
  }
  function article(s,compact=false){
    const state={...initial(),scene:s.scene,lang:s.lang};
    if(s.scene==='tensor'&&alignedProducts)return twoColumns(state,compact);
    if(s.scene==='gradient'&&witness)return boundary(state,compact);
    if(s.scene==='gradient'||s.scene==='tensor')state.view=0;
    const art=({tensor,surface,gradient,block})[state.scene](state,compact),m=notes(state),L=local(s);
    if(state.scene==='block'&&model.steps[state.layer].skip!==undefined){
      const op=model.steps[state.layer],skip=model.steps[op.skip],last=model.steps[state.layer-1];
      m.caption=L('The bypass brings '+skip.var+' to the same addition as '+last.var+'. Each output entry is a sum of two matching entries.',
        '우회 경로를 따라온 '+skip.var+'와 직전 출력 '+last.var+'가 더하기 기호에서 만난다. 두 행렬의 같은 위치에 있는 값을 더한다.');
    }
    if(state.scene==='surface'){
      m.intro=L('The marked slice holds B at '+fmt(z[2])+'. The target logit is '+fmt(z[0])+'.',
        '정답 로짓은 '+fmt(z[0])+'로 고정했다. 굵은 선은 B = '+fmt(z[2])+'에서 자른 단면이다.');
      m.caption=L('The original loss changes smoothly. With BF16 storage, inputs in each cell share a loss.',
        '검은 선은 원래 손실이다. BF16에 저장하면 같은 칸에 들어간 입력들은 손실도 같아진다.');
    }
    return {...art,...m};
  }

  function figure(s,compact=false) {
    const a=s.article?article(s,compact):{...({tensor,surface,gradient,block})[s.scene](s,compact),...notes(s)};
    return {...a,svg:svg(a.b,a.w,a.h,a.title,a.alt||a.intro+' '+a.caption)};
  }
  const pages=['tensor','surface','gradient',...(model?['block']:[])];
  function sheet(s,custom={}) {
    const art=figure(s),L=local(s);
    const title=custom.title||art.title,words=custom.caption||art.caption;
    const tag=L(['LM HEAD','CROSS-ENTROPY','GRADIENT','MODEL STRUCTURE'],['LM 헤드','교차 엔트로피','그래디언트','모델 구조'])[pages.indexOf(s.scene)];
    let b=small(60,42,'0'+(pages.indexOf(s.scene)+1)+'   /   '+tag,'start',ACCENT,16);
    b+=text(1140,42,'ugonfor.kr',20,'end',subdued,400,serif);
    b+=text(60,97,title,s.lang==='ko'?37:39,'start',INK,s.lang==='ko'?600:400,s.lang==='ko'?sans:serif);
    b+=line([60,123],[1140,123],RULE)+trans(art.b,60,138);
    b+=line([60,660],[1140,660],RULE)+text(60,698,words,21,'start',INK);
    return svg(b,1200,720,title,art.alt||art.intro+' '+words);
  }
  return {initial,figure,notes,stats,pages,sheet,article,svg,loss,sample,bf16,ce,fpDot,fmt,fmtTheta,order,exact,pretty,clamp,ease,
    draw:{camera,fit,line,path,poly,box,circ,diamond,group,trans,text,math,small,arrow,cuboids},
    vec:{add,sub,scale,blend,dot,unit,cross,angle,angle2},pal:{ink:INK,gray:RULE,accent:ACCENT}};
}
