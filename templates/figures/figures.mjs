// The same factory draws the inline figure and its portable SVG. No DOM is needed for exports.
export function createFigures() {
  const safe = s => String(s).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));
  const labels = {diagram:['Mechanism','구조도'],tree:['Sample split','표본 분기'],trend:['Checkpoints','체크포인트'],pairs:['Paired scatter','산점도']};
  const pal = {ink:'#131215',gray:'#CBCBCC',accent:'#29549B'};
  const integer = x=>Number.isSafeInteger(x) && x>=0;
  const num = x=>x.toLocaleString('en-US',{maximumFractionDigits:6});
  const pct = (n,d)=>!d?'—':n===0?'0%':n===d?'100%':n/d<.0005?'<0.1%':n/d>=.9995?'>99.9%':(100*n/d).toFixed(1)+'%';
  const textOK = s=>typeof s==='string' && s.trim()!=='' && !/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(s);
  function validSource(value) {
    if(value==='')return true;
    if(typeof value!=='string'||!/^https?:\/\/[^\s]+$/.test(value))return false;
    try{return ['http:','https:'].includes(new URL(value).protocol)}catch{return false}
  }
  function valid(d) {
    function require(ok,msg) { if (!ok) throw new Error(msg); }
    require(d && d.version===1 && textOK(d.name) && (d.diagram||d.cohort||d.pairs),'Use version 1, a name and a diagram, cohort or pairs.');
    function fields(obj,keys){
      for (const k of ['tree','trend','title']) if (obj[k]!==undefined) keys.push(k);
      require(typeof obj.unit==='string' && obj.unit.length<=12,'Provide a short unit string.');
      require(validSource(obj.source), 'Use an http(s) source or an empty string.');
      for(const k of keys) require(Array.isArray(obj[k])&&obj[k].length===2&&obj[k].every(textOK),'Expected [English, Korean] for '+k);
      require(Array.isArray(obj.rows)&&obj.rows.length>0,'No rows.');
    }
    const c=d.cohort,p=d.pairs;
    if (d.diagram){
      const a=d.diagram;
      const bilingual=v=>Array.isArray(v)&&v.length===2&&v.every(textOK);
      require(bilingual(a.title)&&bilingual(a.method)&&bilingual(a.caption),'Provide two languages for the diagram.');
      require(validSource(a.source),'Check the diagram source.');
      require(Array.isArray(a.nodes)&&a.nodes.length&&Array.isArray(a.edges),'Use nodes and edges.');
      const ids=new Set();
      for (const n of a.nodes){
        require(textOK(n.id)&&!ids.has(n.id)&&bilingual(n.label)&&(!n.note||bilingual(n.note)),'Give each node a unique id and a bilingual label.');
        require([n.x,n.y,n.w].every(Number.isFinite)&&n.w>=.15&&n.w<=.95&&n.x>=n.w/2&&n.x<=1-n.w/2&&n.y>=33&&n.y<=367,'Keep nodes inside the drawing.');
        ids.add(n.id);
      }
      for(const edge of a.edges)require(Array.isArray(edge)&&edge.length===2&&edge[0]!==edge[1]&&edge.every(id=>ids.has(id)),'Join two different existing node IDs.');
      require(ids.has(a.focus),'Set focus to the node to emphasize.');
    }
    if(c){
      fields(c,['all','kept','excluded','x','metric','method']);
      require(Array.isArray(c.cutoffs)&&c.cutoffs.length>0&&c.cutoffs.every((v,i)=>Number.isFinite(v)&&(!i||v>c.cutoffs[i-1])),'Use strictly increasing finite cutoffs.');
      for (let i=0;i<c.rows.length;i++) {
        const r=c.rows[i];
        require(Array.isArray(r)&&r.length===3+c.cutoffs.length&&r.every(integer),'Invalid counts at row '+(i+1));
        require(r[1]>0&&r.slice(2).every((v,j)=>v<=r[j+1]),'Each subset must fit in its parent at row '+(i+1));
        require(!i||r[0]>c.rows[i-1][0],'Sort the steps and remove duplicates.');
      }
      require(c.rows.some(r=>r[0]===c.step),'The initial step must be in the data.');
    }
    if (p) {
      fields(p,['x','y','method']);
      require(['linear','log'].includes(p.scale)&&integer(p.digits)&&p.digits<=8,'Use linear or log and digits from 0 to 8.');
      const ids = new Set();
      for (const r of p.rows) {
        require(Array.isArray(r)&&r.length===4&&textOK(r[0])&&textOK(r[3])&&!ids.has(r[0]),'Supply unique [id, x, y, label] rows.');
        require([r[1],r[2]].every(n=>Number.isFinite(n)&&(p.scale==='linear'||n>0)), 'Invalid pair. A log scale needs positive finite values.');
        ids.add(r[0]);
      }
      require(ids.has(p.focus),'The initial point must appear in the data.');
    }
    return d;
  }
  const kinds = d=>Object.keys(labels).filter(k=>['diagram','pairs'].includes(k)?d[k]:d.cohort);
  function initial(d){
    return {step:d.cohort?.rows.findIndex(r=>r[0]===d.cohort.step)??0,cut:0,point:d.pairs?.rows.findIndex(r=>r[0]===d.pairs.focus)??0};
  }
  function layout(d,kind,state,lang,width=650,colors=pal) {
    const ko=lang==='ko', t=(en,kr)=>ko?kr:en, l=k=>k[ko?1:0], W=width, small=W<525;
    const {ink,gray,accent}=colors;
    const c=d.cohort,p=d.pairs;
    const out=[], put=x=>out.push(x), numFont="Georgia, 'Times New Roman', serif";
    const txt=(x,y,val,fs=14,col=ink,weight=400,align='middle',serif=false,more='')=>{
      put(`<text x="${x}" y="${y}" text-anchor="${align}" fill="${col}" font-weight="${weight}" font-size="${fs}"${serif?' font-family="'+numFont+'"':''} ${more}>${safe(val)}</text>`);
    };
    function line(x1,y1,x2,y2,col=gray,sw=1,dash=''){
      put(`<line x1="${x1}" x2="${x2}" y1="${y1}" y2="${y2}" stroke="${col}" stroke-width="${sw}" ${dash?'stroke-dasharray="'+dash+'"':''}/>`);
    }
    function rect(x,y,w,h,fill='white',stroke='none',sw=1,more=''){
      put(`<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" ${more}/>`);
    }
    let H, headline, desc, reading, coords, axis;
    if(kind==='diagram'){
      H=400;
      const diagram=d.diagram;
      headline=l(diagram.title);
      desc=l(diagram.caption);
      const nodes=diagram.nodes.map(n=>({...n,x:n.x*W,w:n.w*W}));
      const byId=new Map(nodes.map(n=>[n.id,n]));
      for(const [from,to] of diagram.edges){
        const a=byId.get(from),b=byId.get(to);
        const dy=b.y-a.y,dx=b.x-a.x;
        const vertical=Math.abs(dy)>68,sign=(vertical?dy:dx)>=0?1:-1;
        const tipX=vertical?b.x:b.x-sign*b.w/2,tipY=vertical?b.y-sign*31:b.y;
        const path=vertical?
          'M'+a.x+' '+(a.y+sign*31)+' V'+(a.y+b.y)/2+' H'+tipX+' V'+(tipY-sign*5):
          'M'+(a.x+sign*a.w/2)+' '+a.y+' H'+(a.x+b.x)/2+' V'+tipY+' H'+(tipX-sign*5);
        put('<path d="'+path+'" stroke="'+ink+'" fill="none" stroke-width="1.3"/>');
        const rot=vertical?sign*90:sign===1?0:180;
        put('<path transform="translate('+tipX+' '+tipY+') rotate('+rot+')" d="M0 0L-7 -3.6V3.6Z" fill="'+ink+'"/>');
      }
      for(const [i,n] of nodes.entries()){
        const focused=diagram.focus===n.id;
        const label=l(n.label),note=n.note?l(n.note):'';
        const fit=(s,max)=>Math.min(max,(n.w-13)/[...s].reduce((a,ch)=>a+(ch.charCodeAt(0)>0x2fff?1:.56),0));
        put('<g data-node="'+i+'" transform="translate('+n.x+' '+n.y+')">');
        rect(-n.w/2,-31,n.w,62,'white',focused?accent:ink,focused?2:1);
        if(focused)rect(-n.w/2+1,-30,n.w-2,60,accent,'none',0,'fill-opacity=".07"');
        txt(0,note?-5:5,label,fit(label,small?13.5:16.5),focused?accent:ink,focused?700:550);
        if(note){
          txt(0,17,note,fit(note,small?12.5:15),ink,400);
          if(note.endsWith('e_y'))out[out.length-1]=out.at(-1).replace('e_y</text>', 'e<tspan dy="3" font-size="80%">y</tspan></text>');
        }
        put('</g>');
      }
      reading={label:l(diagram.nodes.find(n=>n.id===diagram.focus).label)};
    }else if(kind!=='pairs'){
      const r=c.rows[state.step], [step,n,k]=r, hit=r[3+state.cut], threshold=num(c.cutoffs[state.cut])+c.unit;
      const stepLabel=ko && l(c.x)==='스텝'? num(step)+'스텝':l(c.x)+' '+num(step);
      const ratio=pct(hit,k), metric=l(c.metric), cutoff=metric+' > '+threshold;
      reading={hits:hit,total:n,eligible:k,step:step,ratio,cutoff,stepLabel,threshold};
      if(kind==='tree'){
        H=small?318:326;
        const bw=Math.min(180,W*.305),bh=small?68:72, v=[16,125,234];
        const a=W*.50,b=W*.17,u=W*.66,j=W*.485,z=W*.835;
        function fork(parent,left,right,row){
          const y1=v[row]+bh, y2=v[row+1], mid=(y1+y2)/2;
          line(parent,y1,parent,mid,ink,1.2);
          line(left,mid,right,mid,ink,1.2);
          for (let x of [left,right]) {
            line(x,mid,x,y2-4,ink,1.2);
            put(`<path d="M${x-3.5} ${y2-5}h7l-3.5 5Z" fill="${ink}"/>`);
          }
        }
        function node(x,row,label,value,style){
          const focused=style==='focus', subdued=style==='quiet',y=v[row];
          const w=style==='root'?Math.min(218,W*.50):bw;
          rect(x-w/2,y,w,bh,'white',focused?accent:subdued?gray:ink,focused?2:1.15);
          if (focused||subdued) rect(x-w/2+1,y+1,w-2,bh-2,focused?accent:gray,'none',0,'fill-opacity="'+(focused?.07:.16)+'"');
          if(focused) rect(x-w/2,y,4,bh,accent);
          const maxSize=(w-9)/[...label].reduce((n,ch)=>n+(ch.charCodeAt(0)>0x300?.98:.52),0);
          txt(x,y+(small?22:24),label,Math.min(small?12.5:14,maxSize),focused?accent:ink,focused?650:500);
          txt(x,y+bh-13,num(value),small?22:26,focused?accent:ink,600,'middle',true);
        }
        fork(a,b,u,0);fork(u,j,z,1);
        node(a,0,l(c.all),n,'root');node(b,1,l(c.excluded),n-k,'quiet');node(u,1,l(c.kept),k);
        node(j,2,'≤ '+threshold,k-hit,'quiet');node(z,2,'> '+threshold,hit,'focus');
        txt(b,268,metric,small?11.5:14,ink,600);
        if(W>=600&&metric.length<16)line(b+bw*.38,263,j-bw*.54,263,gray);
        headline=c.tree?l(c.tree).replaceAll('{cut}',threshold):stepLabel+'  ·  '+l(c.kept)+'  '+num(k)+' / '+num(n);
        desc=l(c.all)+' '+num(n)+' → '+l(c.excluded)+' '+num(n-k)+' + '+l(c.kept)+' '+num(k)+'. '+cutoff+'  '+(k?num(hit)+' / '+num(k)+' ('+ratio+').':t('No eligible rows.','남은 표본 없음.'));
      } else {
        const spacing=small?38:39,top=54,left=small?62:82,right=W-(small?64:76),span=right-left;
        const baseline=top+(c.rows.length-1)*spacing;
        H=baseline+32;
        axis={spacing,top};
        const ticks=small?[0,50,100]:[0,25,50,75,100];
        for(const tick of ticks){
          const x=left+span*tick/100;
          line(x,top-19,x,baseline+18,gray,1);
          txt(x,19,tick+'%',small?11:12.5,ink);
        }
        txt(0,19,l(c.x),small?10.5:12.5,ink,500,'start');
        c.rows.forEach((row,i)=>{
          const y=top+spacing*i,den=row[2],v=row[3+state.cut],sel=i===state.step;
          const color=sel?accent:ink, w=den?span*v/den:0;
          if(sel) rect(0,y-16,W,32,accent,'none',0,'fill-opacity=".048"');
          txt(left-12,y+5,num(row[0]),small?12:14,color,sel?700:400,'end');
          if(den){
            if(w)rect(left,y-7,w,14,sel?accent:gray);
            const x=left+w;
            if(sel)put(`<path d="M${x} ${y-6}l6 6 -6 6 -6 -6Z" fill="${accent}" stroke="white" stroke-width="1.4"/>`);
            else put(`<circle cx="${x}" cy="${y}" r="3.2" fill="${ink}"/>`);
          }
          txt(W-3,y+5,pct(v,den),small?12:14,color,sel?700:400,'end');
        });
        headline=c.trend?l(c.trend).replaceAll('{cut}',threshold):cutoff+'  ·  '+l(c.kept);
        desc=stepLabel+'  ·  '+(k?num(hit)+' / '+num(k)+'  ('+ratio+'). ':t('No eligible rows. ','남은 표본 없음. '))+t('Each row uses the eligible group at that step.','각 행의 분모는 해당 시점의 조건을 만족한 표본 수다.');
      }
    } else {
      const rows=p.rows, chosen=rows[state.point], log=p.scale==='log';
      const vals=rows.flatMap(r=>r.slice(1,3)),m=vals.reduce((a,b)=>Math.min(a,b)),M=vals.reduce((a,b)=>Math.max(a,b));
      const tx=v=>log?Math.log10(v):v;
      let lo,hi,ticks=[];
      if(log){
        const span=tx(M)-tx(m),pad=span?Math.max(.06,span*.05):.4;
        lo=tx(m)-pad;hi=tx(M)+pad;
        const skip=Math.max(1,Math.ceil((hi-lo)/6));
        for(let i=Math.ceil(lo);i<=Math.floor(hi);i+=skip)ticks.push(10**i);
        if(ticks.length<2)ticks=span?[m,M]:[m];
      }else{
        const span=M-m||Math.abs(M)||1,base=10**Math.floor(Math.log10(span/4));
        const spacing=base*[1,2,2.5,5,10].find(v=>v*base>=span/4);
        lo=Math.floor(m/spacing)*spacing;hi=Math.ceil(M/spacing)*spacing;
        if(lo===hi){lo-=spacing;hi+=spacing;}
        for(let i=0;i<=Math.min(10,Math.round((hi-lo)/spacing));i++)ticks.push(lo+i*spacing);
      }
      const L=small?48:57,T=37,S=small?W-L-24:Math.min(394,W-227),R=L+S,B=T+S;
      if(!Number.isFinite(hi-lo)||hi<=lo)throw new Error('Rescale the requested axis.');
      const x=v=>L+(tx(v)-lo)/(hi-lo)*S,y=v=>B-(tx(v)-lo)/(hi-lo)*S;
      const fmt=v=>Math.abs(v)>=100000||Math.abs(v)>0&&Math.abs(v)<.001?v.toExponential(0):num(v);
      const names=[l(p.x),l(p.y)], unit=p.unit?' ('+p.unit+')':'';
      H=B+(small?108:53);
      txt(L,T-19,names[1]+unit,small?13:14,ink,600,'start');
      txt(L+S/2,B+44,names[0]+unit,small?13:14,ink,600);
      for(const v of ticks){
        line(x(v),B,x(v),T,gray,.65);line(L,y(v),R,y(v),gray,.65);
        txt(x(v),B+19,fmt(v),small?11:12);
        txt(L-9,y(v)+4,fmt(v),small?11:12,ink,400,'end');
      }
      line(L,B,R,B,gray,.85);line(L,B,L,T,gray,.85);line(L,B,R,T,ink,1.2,'4 4');
      coords=rows.map(r=>[+x(r[1]).toFixed(2),+y(r[2]).toFixed(2)]);
      axis={L,R,T,B};
      put(`<g fill="${ink}" fill-opacity="${rows.length>200?.27:.55}">`);
      for(const xy of coords)put(`<circle cx="${xy[0]}" cy="${xy[1]}" r="${small?1.8:2.35}"/>`);
      put('</g>');
      const [cx,cy]=coords[state.point];
      line(L,cy,cx,cy,accent,1,'3 3');line(cx,cy,cx,B,accent,1,'3 3');
      put(`<circle cx="${cx}" cy="${cy}" r="6.3" stroke="white" stroke-width="2.5" fill="${accent}"/>`);
      const values=chosen.slice(1,3).map(v=>v.toFixed(p.digits)+p.unit);
      const label=chosen[3], key=chosen[0], short=(s,n)=>[...s].length>n?[...s].slice(0,n-1).join('')+'…':s;
      const n=rows.filter(r=>r[2]>r[1]).length;
      if(!small){
        const X=R+22;
        txt(X,T+16,'“'+short(label,11)+'”',23,accent,600,'start',true);
        txt(X,T+40,'#'+short(key,15),13,ink,400,'start');
        for (const i of [0,1]) {
          txt(X,T+88+i*67,names[i],13,ink,500,'start');
          txt(X,T+114+i*67,values[i],21,accent,600,'start',true);
        }
        line(X,T+264,X+22,T+264,ink,1.2,'4 4');
        txt(X+31,T+268,t('Equal','같은 값'),13,ink,400,'start');
      }else{
        txt(W/2,B+79,'“'+short(label,8)+'”   '+values.join('  →  '),16,accent,600,'middle',true);
      }
      headline=p.title?l(p.title).replaceAll('{n}',num(n)).replaceAll('{count}',num(rows.length)):t(num(n)+' of '+num(rows.length)+' points lie above the diagonal',num(rows.length)+'개 중 '+num(n)+'개가 대각선 위에 있다');
      desc=t('The diagonal marks equal values. ','점선에서는 두 값이 같다. ')+(log?t('Both axes use log scales. ','두 축 모두 로그 눈금이다. '):'')+'#'+key+' “'+label+'”  '+values.join(' → ')+'.';
      reading={key,label,values,n,count:rows.length};
    }
    const svg=`<svg xmlns="http://www.w3.org/2000/svg" lang="${lang}" role="img" aria-label="${safe(headline+' '+desc)}" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="Arial, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif" style="font-variant-numeric:tabular-nums"><title>${safe(headline)}</title><desc>${safe(desc)}</desc><rect width="100%" height="100%" fill="white"/>${out.join('')}</svg>`;
    return {svg,headline,desc,reading,coords,axis,W,H};
  }
  return {valid,layout,kinds,initial,labels,safe,pal,num,pct};
}

// A standalone export keeps the quantity, unit, selected counts and scope on the image itself.
export function exportFigure(kit,d,kind,state,lang,colors=kit.pal){
  const g=kit.layout(d,kind,state,lang,650,colors);
  const {ink,accent,gray}=colors, {safe,num}=kit,ko=lang==='ko',r=g.reading;
  const label = d.name+'   /   '+kit.labels[kind][ko?1:0];
  const cap=kind==='diagram'?g.desc:kind==='pairs'? g.desc : r.stepLabel+'   ·   '+(ko?d.cohort.kept[1]:d.cohort.kept[0])+'   ·   '+r.cutoff+'     '+(r.eligible?num(r.hits)+' / '+num(r.eligible)+'  ('+r.ratio+')':(ko?'남은 표본 없음':'No eligible rows'));
  function lines(s,size){
    const parts=s.split(/\s+/),lines=[];let line='',w=0;
    const estimate=str=>[...str].reduce((a,ch)=>a+(ch.charCodeAt(0)>0x2fff?1.04:ch===' '?.36:.59),0)*size;
    for (const word of parts){
      const length=estimate(word);
      if(line&&length+w>630){lines.push(line);line='';w=0;}
      line+=(line?' ':'')+word;w+=length+.36*size;
    }
    if(line)lines.push(line);
    if(lines.length===2 && estimate(lines[1])<estimate(lines[0])*.6){
      const breaks=parts.map((_,i)=>[parts.slice(0,i).join(' '),parts.slice(i).join(' ')])
        .filter(([a,b])=>a.length&&Math.max(estimate(a),estimate(b))<=630);
      breaks.sort(([a,b],[c,d])=>Math.abs(estimate(a)-estimate(b))-Math.abs(estimate(c)-estimate(d)));
      if(breaks.length) return breaks[0];
    }
    return lines;
  }
  const head=lines(g.headline,21),bottom=lines(cap,14),pad=32,top=53+head.length*28,base=top+g.H+11,H=base+bottom.length*20+40;
  const line=(s,y,size,w,fill)=>`<text x="${pad}" y="${y}" font-size="${size}" font-weight="${w}" fill="${fill}">${safe(s)}</text>`;
  const core=g.svg.slice(g.svg.indexOf('</desc>')+7,g.svg.lastIndexOf('</svg>')).replace('<rect width="100%" height="100%" fill="white"/>','');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="714" height="${H}" viewBox="0 0 714 ${H}" role="img" lang="${lang}" font-family="Arial, 'Apple SD Gothic Neo', 'Malgun Gothic', sans-serif" style="font-variant-numeric:tabular-nums">
<title>${safe(g.headline)}</title><desc>${safe(g.desc)}</desc><rect width="714" height="${H}" fill="white"/>
${line(label,31,13,600,accent)}
${head.map((s,i)=>line(s,62+28*i,21,600,ink)).join('\n')}
<g transform="translate(32 ${top})">${core}</g>
<path d="M32 ${base} H682" stroke="${gray}"/>
${bottom.map((s,i)=>line(s,base+26+i*20,14,400,ink)).join('\n')}
</svg>`;
}
