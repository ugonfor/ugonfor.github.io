// No network calls. All example IDs, source files, and transforms live in figures.json.
const M=measurements, by=id=>document.getElementById(id);
const raw=s=>Uint8Array.from(atob(s),x=>x.charCodeAt(0));
const digitBits=h=>Array.from(h,c=>Number.parseInt(c,16).toString(2).padStart(4,"0")).join("");
const pack=(a)=>Array.from({length:10},(_,k)=>a.slice(k*144,k*144+144).split("").map(Number));
const flag=(n,lang)=>n.toLocaleString(lang?"ko-KR":"en-US");
const delta=n=>(n>0?"+":"")+n.toFixed(1).replace("-","−");
const ico=(array,cl,name)=>{
 let p="";
 array.forEach((v,i)=>{if(v)p+="M"+(i%12)+" "+Math.floor(i/12)+"h1v1h-1z";});
 return '<svg class="mb-icon '+cl+'" role="img" aria-label="'+name+'" viewBox="0 0 12 12"><path d="'+p+'"/></svg>';
};
let seed=1103, round=7, digit=8;
function study(){
 const k=document.querySelector('.exp-edition').lang==='ko';
 const t=(en,kr)=>k?kr:en;
 const choice=by("mb-seed"), input=by("mb-round");
 if(!choice)return;
 choice.value=seed;input.value=round;
 choice.onchange=()=>{seed=+choice.value;study()};
 input.oninput=()=>{round=+input.value;redraw()};
 const src=M.sources[seed], start=pack(digitBits(src.bits[0])),end=pack(digitBits(src.bits.at(-1)));
 by("mb-before").innerHTML=start.map((a,i)=>ico(a,"base",i)).join("");
 function redraw(){
   const a=pack(digitBits(src.bits[round]));
   by("mb-stage").textContent=M.steps[round];
   input.setAttribute("aria-valuetext",String(M.steps[round]));
   by("mb-after").innerHTML=a.map((v,i)=>ico(v,"main",i)).join("");
   by("mb-change").textContent=t("Changed pixels ","달라진 픽셀 ")+src.changes[round]+" / 1,440";
 }
 redraw();
 by("mb-save-representative").href="data:application/octet-stream;base64,"+src.base;
 by("mb-save-distilled").href="data:application/octet-stream;base64,"+src.code;
 const a=by("mb-recall");
 a.innerHTML='<div class="mb-line-title">'+t("Change in recall by digit (pp)","숫자별 정답률 변화 (%p)")+'</div><div class="mb-matrix"></div><div class="mb-inside" aria-live="polite"></div>';
 const keys=a.querySelector('.mb-matrix');
 function refresh(){
   const u=src.before[digit],v=src.after[digit],n=src.n[digit];
   const labels=[t("Before","편집 전"),t("After","편집 후")];
   keys.querySelectorAll("button").forEach((el,i)=>el.setAttribute("aria-pressed",String(i===digit)));
   a.querySelector('.mb-inside').innerHTML='<div class="mb-five">'+ico(start[digit],"base",labels[0])+'→'+ico(end[digit],"main",labels[1])+'</div><span>'+
    t("Correct for digit ","숫자 ")+digit+t(" out of "," 정답 수 · ")+flag(n,k)+t(" images","장 중")+'<br><b>'+flag(u,k)+' → '+flag(v,k)+'</b> ('+(v>u?"+":"")+flag(v-u,k)+')</span>';
 }
 for(let j=0;j<10;j++){
   const diff=(src.after[j]-src.before[j])*100/src.n[j];
   const b=document.createElement('button');b.type="button";
   b.innerHTML='<b>'+j+'</b><span>'+delta(diff)+'</span>';
   b.title=j+" · "+delta(diff)+t(" pp","%p");b.onclick=()=>{digit=j;refresh()};keys.append(b);
 }
 refresh();
}
function buildBank(){
 // Same 12x12 grid, bilinear extension, Gaussian blur and L2 normalization as predict.py.
 const params=new Float64Array(raw(M.transforms).buffer),planes=pack(digitBits(M.sources[1103].bits.at(-1)));
 const bank=new Float32Array(10*1024*144),single=new Float32Array(144);
 for(let c=0;c<10;c++){
    const P=planes[c];
    const at=(i,j)=>i>=0 && i<12 && j>=0 && j<12?P[i*12+j]:0;
    for(let s=0;s<1024;s++){
      const [a,b,d,e,f,g]=params.subarray(s*6,s*6+6);
      let h=0;
      for(let i=0;i<12;i++)for(let j=0;j<12;j++){
        const u=i-5.5,v=j-5.5;
        const y=5.5+u*(1+.18*a)+.25*b*v+.75*d;
        const x=5.5+v*(1+.22*e)+(.36*g-.25*b)*u+.75*f;
        const l=Math.floor(y),r=Math.floor(x),m=y-l,n=x-r;
        single[h++]=(1-m)*((1-n)*at(l,r)+n*at(l,r+1))+m*((1-n)*at(l+1,r)+n*at(l+1,r+1));
      }
      const vals=blur12(single);
      let norm=0;
      for(let i=0;i<144;i++)norm+=vals[i]*vals[i];
      norm=Math.sqrt(norm);
      const pos=(c*1024+s)*144;
      for(let i=0;i<144;i++)bank[pos+i]=vals[i]/norm;
    }
 }
 return bank;
}
const kernel=Array.from({length:5},(_,i)=>Math.exp(-((i-2)**2)/(2*.6*.6)));
const total=kernel.reduce((a,b)=>a+b,0);
for(let i=0;i<5;i++)kernel[i]/=total;
function blur12(a){
 const U=new Float32Array(144),V=new Float32Array(144);
 const idx=i=>i<0?-1-i:i>11?23-i:i;
 for(let i=0;i<12;i++)for(let j=0;j<12;j++){
    let x=0;for(let k=0;k<5;k++)x+=kernel[k]*a[idx(i+k-2)*12+j];
    U[i*12+j]=x;
 }
 for(let i=0;i<12;i++)for(let j=0;j<12;j++){
    let x=0;for(let k=0;k<5;k++)x+=kernel[k]*U[i*12+idx(j+k-2)];
    V[i*12+j]=x;
 }
 return V;
}
let bank=null;
function infer(u){
 bank??=buildBank();
 const x=new Float32Array(144);
 for(let i=0;i<12;i++)for(let j=0;j<12;j++){
    const p=(2+i*2)*28+2+2*j;
    x[i*12+j]=(u[p]+u[p+1]+u[p+28]+u[p+29])*.25;
 }
 const z=blur12(x),classes=[];
 for(let c=0;c<10;c++){
   const top=[];
   for(let s=0;s<1024;s++){
     const pos=144*(c*1024+s);let score=0;
     for(let k=0;k<144;k++)score+=z[k]*bank[pos+k];
     if(top.length<4||score>top[3].score){
       top.push({pos,score});
       top.sort((a,b)=>b.score-a.score);
       if(top.length>4)top.pop();
     }
   }
   classes.push({c,top,score:top.reduce((s,r)=>s+r.score,0)});
 }
 return classes.sort((a,b)=>b.score-a.score);
}
// Decode the same 349 bytes as tiny.py. The model needs no example templates.
function compactModel(){
 const byte=raw(M.tiny),h=new DataView(byte.buffer);
 if(byte.byteLength!==349)throw new Error("Unexpected CNN size");
 function half(i){
   const v=h.getUint16(2*i,true), sign=v&32768?-1:1,exp=(v>>10)&31,part=v&1023;
   if(exp===31)throw new Error("Invalid channel");
   return sign*(exp?1+part/1024:part/1024)*2**((exp||1)-15);
 }
 let base=0;
 const rows=[];
 for(let c=0;c<22;c++){
   const n=c<4?9:c<12?36:72,w=new Float32Array(n),s=half(2*c);
   for(let i=0;i<n;i++,base++)w[i]=s*(2*((byte[88+(base>>2)]>>(6-2*(base%4)))&3)-3);
   rows.push({w,b:half(2*c+1)});
 }
 return rows;
}
const compact=compactModel();
function tinyLabel(u){
 let z=new Float32Array(144);
 for(let i=0;i<12;i++)for(let j=0;j<12;j++){
    const p=28*(2+2*i)+2+2*j;
    z[i*12+j]=(u[p]+u[p+1]+u[p+28]+u[p+29])/1020;
 }
 for(const [n,a,o,first] of [[12,1,4,0],[6,4,8,4]]){
   const r=n/2,out=new Float32Array(r*r*o);
   for(let c=0;c<o;c++){
     const {w,b}=compact[first+c];
     for(let y=0;y<n;y++)for(let x=0;x<n;x++){
       let h=b;
       for(let p=0;p<a;p++)for(let j=0;j<3;j++)for(let i=0;i<3;i++){
          const v=y+j-1,t=x+i-1;
          if(v>=0&&v<n&&t>=0&&t<n)h+=z[(p*n+v)*n+t]*w[p*9+j*3+i];
       }
       const index=c*r*r+(y>>1)*r+(x>>1);
       if(h>out[index])out[index]=h;
     }
   }
   z=out;
 }
 let best=-Infinity,label=-1;
 for(let digit=0;digit<10;digit++){
    const {w,b}=compact[12+digit];
    let h=b;
    for(let i=0;i<72;i++)h+=w[i]*z[i];
    if(h>best){label=digit;best=h}
 }
 return label;
}
let exampleDigit=8,errors=false,drawing=false,pen=null,inputBytes=null,original=null,savedLines=null;
function demonstrate(){
 if(!by("mb-pad"))return;
 const ko=document.querySelector('.exp-edition').lang==="ko",t=(a,b)=>ko?b:a;
 const pad=by("mb-pad"),ctx=pad.getContext("2d",{willReadFrequently:true});
 const col="#131215";
 by("mb-predict").href="data:application/octet-stream;base64,"+M.predict;
 by("mb-binary").href="data:application/octet-stream;base64,"+M.tiny;
 by("mb-reader").href="data:application/octet-stream;base64,"+M.reader;
 function show(){
   const ex=inputBytes;
   const exists=ex && ex.some(x=>x);
   const area=by("mb-matches");area.replaceChildren();
   by("mb-report").textContent="";
   by("mb-source").textContent=original?"MNIST  ·  #"+flag(original.index,ko):t("Your handwriting","직접 쓴 숫자");
   by("mb-truth").textContent=original?t("Label ","정답 ")+original.label:"";
   by("mb-change-case").textContent=errors?t("First example","첫 예시 보기"):t("Show a miss","실패 사례 보기");
   document.querySelectorAll("#mb-test-buttons button").forEach(b=>b.setAttribute('aria-pressed',String(!!original&&+b.dataset.digit===exampleDigit)));
   if(!exists){
      by("mb-label").textContent="–";
      by("mb-small").textContent="–";
      by("mb-scores").textContent=t("Draw a digit to see the closest templates.","숫자를 쓰면 닮은 모양 네 개가 나타납니다.");
      return;
   }
   const [best,next]=infer(ex),small=tinyLabel(ex);
   by("mb-small").textContent=small;
   if(original && original.guess!==best.c) {
     by("mb-report").textContent=t("Browser result differs from Python. Saved prediction ","파이썬의 저장 결과와 다릅니다. 원래 예측 ")+original.guess;
   }
   by("mb-label").textContent=best.c;
   for(const match of best.top){
     const view=document.createElement("canvas");view.width=view.height=12;
     const a=view.getContext('2d'),vals=bank.subarray(match.pos,match.pos+144),mm=Math.max(...vals);
     a.fillStyle="#fff";a.fillRect(0,0,12,12);
     a.fillStyle="#29549b";
     for(let i=0;i<144;i++){a.globalAlpha=vals[i]/mm;a.fillRect(i%12,Math.floor(i/12),1,1)}
     area.append(view);
   }
   by("mb-scores").textContent=t("Four closest templates for ","예측 숫자 ")+best.c+t(". Runner-up ","의 최근접 예시 4개 · 2순위 ")+next.c;
   if(original && best.c===original.guess)by("mb-report").textContent=t("Stored result · template matching ","저장된 예측 · 직접 비교 ")+original.guess+" / 20,072 B CNN "+original.cnn;
   if(original && original.tiny!==small)by("mb-report").textContent+=t(" · 349 B result differs from file "," · 349바이트 저장값과 다름 ")+original.tiny;
 }
 function clean(){
    ctx.fillStyle="white";ctx.fillRect(0,0,280,280);
 }
 function image(a){
    clean();ctx.fillStyle=col;
    for(let i=0;i<784;i++){
       ctx.globalAlpha=a[i]/255;ctx.fillRect(i%28*10,Math.floor(i/28)*10,10,10);
    }
    ctx.globalAlpha=1;
 }
 function loadExample(){
    original=M.examples[(errors?10:0)+exampleDigit];inputBytes=raw(original.img);savedLines=null;
    image(inputBytes);show();
 }
 function putDrawing(){
    savedLines=ctx.getImageData(0,0,280,280);
    const a=savedLines.data;
    let x1=280,y1=280,x2=-1,y2=-1;
    for(let i=0;i<280*280;i++)if(a[i*4]<220){
       x1=Math.min(i%280,x1);y1=Math.min(Math.floor(i/280),y1);
       x2=Math.max(i%280,x2);y2=Math.max(Math.floor(i/280),y2);
    }
    if(x2<0)return;
    const z=document.createElement("canvas");z.width=z.height=28;
    const q=z.getContext('2d');
    q.imageSmoothingEnabled=true;q.imageSmoothingQuality="high";q.fillStyle="white";q.fillRect(0,0,28,28);
    const W=x2-x1+1,H=y2-y1+1,k=20/Math.max(W,H);
    q.drawImage(pad,x1,y1,W,H,(28-W*k)/2,(28-H*k)/2,W*k,H*k);
    const v=q.getImageData(0,0,28,28).data;
    let sx=0,sy=0,n=0;
    const pixels=new Uint8Array(784);
    for(let i=0;i<784;i++){const b=pixels[i]=Math.round((255-v[i*4])*255/236);sx+=i%28*b;sy+=Math.floor(i/28)*b;n+=b}
    if(!n)return;
    const dx=Math.round(13.5-sx/n),dy=Math.round(13.5-sy/n);
    inputBytes=new Uint8Array(784);
    for(let i=0;i<784;i++){const x=i%28+dx,y=Math.floor(i/28)+dy;if(x>=0&&x<28&&y>=0&&y<28)inputBytes[y*28+x]=pixels[i]}
    show();
 }
 function locate(e){
   const b=pad.getBoundingClientRect();
   return [(e.clientX-b.left)*280/b.width,(e.clientY-b.top)*280/b.height];
 }
 pad.onpointerdown=e=>{
    if(!e.isPrimary||e.button!==0)return;
    if(original)clean();
    original=null;pen=locate(e);drawing=true;pad.setPointerCapture(e.pointerId);
    ctx.lineWidth=26;ctx.lineJoin=ctx.lineCap="round";ctx.fillStyle=ctx.strokeStyle=col;
    ctx.beginPath();ctx.arc(pen[0],pen[1],13,0,Math.PI*2);ctx.fill();
 };
 pad.onpointermove=e=>{
    if(!drawing||!e.isPrimary)return;
    const p=locate(e);ctx.beginPath();ctx.moveTo(...pen);ctx.lineTo(...p);ctx.stroke();pen=p;
 };
 pad.onpointerup=pad.onpointercancel=e=>{
    if(!drawing)return;drawing=false;putDrawing();
 };
 by("mb-clear").onclick=()=>{clean();original=null;inputBytes=new Uint8Array(784);savedLines=null;show()};
 by("mb-change-case").onclick=()=>{errors=!errors;loadExample()};
 for(const b of document.querySelectorAll("#mb-test-buttons button"))b.onclick=()=>{exampleDigit=+b.dataset.digit;loadExample()};
 if(original || inputBytes===null)loadExample();
 else {clean();if(savedLines)ctx.putImageData(savedLines,0,0);show()}
}
function mountDemo(){study();demonstrate()}
document.addEventListener("experiment-language",mountDemo);
mountDemo();
/* Paired seed detail */
(()=>{
 let active=0;
 const info=measurements.pairs;
 function mount(){
   const root=document.getElementById('pair-compare');
   if(!root||!info)return;
   const ko=root.closest('[lang]').lang==='ko';
   const anchor=root.querySelector('a[download]');anchor.href=anchor.dataset.src64;
   const input=root.querySelector('input');
   const label=root.querySelector('#pair-choice');
   const out=root.querySelector('#pair-numbers');
   input.value=active;
   const svgs=Array.from(root.querySelectorAll('svg'));
   const delta=v=>(v>0?'+':'')+v.toFixed(2).replace('-','−')+(ko?'%p':' pp');
   function show(index){
     input.value=active=index; label.textContent=info.keys[index];
     input.setAttribute('aria-valuetext',info.keys[index]);
     out.innerHTML=info.rows[index].map(([d,f],i)=>'<div><b>'+[349,610][i]+' B</b><span>'+d.toFixed(2)+'% − '+f.toFixed(2)+'%</span><strong>'+delta(d-f)+'</strong></div>').join('');
     svgs.forEach(svg=>{
       const compact=svg.viewBox.baseVal.width<500;
       const x0=compact?36:49,x1=compact?349:744,step=(x1-x0)/32;
       let rect=svg.querySelector('.pair-active');
       if(!rect){
          rect=document.createElementNS(svg.namespaceURI,'rect');rect.setAttribute('class','pair-active');
          rect.setAttribute('fill','#29549b');rect.setAttribute('fill-opacity','0.11');
          rect.setAttribute('y',compact?73:93);rect.setAttribute('height',compact?172:253);
          rect.setAttribute('width',step);
          svg.insertBefore(rect,svg.querySelector('rect').nextSibling);
       }
       rect.setAttribute('x',x0+step*index);
       svg.onclick=e=>{
         const p=svg.createSVGPoint();p.x=e.clientX;p.y=e.clientY;
         const v=p.matrixTransform(svg.getScreenCTM().inverse());
         if(v.x>=x0&&v.x<x1&&v.y>=(compact?73:93)&&v.y<=(compact?245:346))show(Math.floor((v.x-x0)/step));
       };
     });
   }
   input.oninput=()=>show(+input.value);show(active);
 }
 document.addEventListener('experiment-language',mount);
 mount();
})();
