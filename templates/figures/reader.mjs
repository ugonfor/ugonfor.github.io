// Both the standalone reader and ugonfor.kr use this initializer.
// All copy and values come from one data object. No fetched data or write access.
export function mountFigures(kit,input,colors,exportSVG) {
  let d=kit.valid(JSON.parse(JSON.stringify(input))), s=kit.initial(d), playing=null, selected=kit.kinds(d)[0];
  const $=(q,n=document)=>n.querySelector(q), $$=(q,n=document)=>[...n.querySelectorAll(q)];
  const {safe:e,num,pct}=kit, app=$('[data-uf-reader]');
  const query=new URLSearchParams(location.search);
  let lang=['ko','en'].includes(query.get('lang')) ? query.get('lang') : app.lang;
  if(kit.kinds(d).includes(location.hash.slice(1)))selected=location.hash.slice(1);
  const cut=d.cohort?.cutoffs.indexOf(Number(query.get('cut')));
  if(cut>=0)s.cut=cut;
  const at=query.get('step');
  const row=at===null?-1:d.cohort?.rows.findIndex(r=>r[0]===Number(at));
  if(row>=0)s.step=row;
  const active=()=>$$('.uf-figure');
  const plots=new WeakMap();
  const currentPalette=()=>$('#uf-gray')?.checked ? {ink:'#131313',gray:'#CBCBCB',accent:'#505050'} : colors;
  let currentNode=0, dragNode=null;
  function selectChartUrl(){
    const url=new URL(location.href);
    if(url.protocol!=='file:'){
      url.searchParams.set('lang',lang);
      if(d.cohort&&['tree','trend'].includes(selected)&&input.cohort?.cutoffs.includes(d.cohort.cutoffs[s.cut])){
        url.searchParams.set('cut',d.cohort.cutoffs[s.cut]);
        const step=d.cohort.rows[s.step][0];
        if(input.cohort.rows.some(r=>r[0]===step))url.searchParams.set('step',step);
        else url.searchParams.delete('step');
      }else{
        url.searchParams.delete('cut');
        url.searchParams.delete('step');
      }
    }
    url.hash=selected;
    try{history.replaceState(null,'',url)}catch(ex){if(ex.name!=='SecurityError')throw ex}
  }
  const button=(action,label,attrs='')=>`<button type="button" data-uf-act="${action}" ${attrs}>${e(label)}</button>`;
  const choice=(k,n,text,is)=>button(k,text,'data-value="'+n+'" aria-pressed="'+is+'"');
  const download=(content,type,name)=>{
    const url=URL.createObjectURL(new Blob([content],{type}));
    const a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),10000);
  };
  function resetTimer(){ if(playing!==null) clearInterval(playing);playing=null; }
  function langOf(el){return el.closest('[lang]')?.lang.startsWith('ko')?'ko':'en';}
  function sourceUrl(value,code) {
    const url=new URL(value);
    if(url.origin==='https://ugonfor.kr'&&url.pathname.startsWith('/experiments/'))url.searchParams.set('lang',code);
    return url.href;
  }
  function paint(el){
    const kind=el.dataset.ufKind, code=langOf(el),ko=code==='ko',t=(en,kr)=>ko?kr:en, l=a=>a[ko?1:0];
    const isPoint=kind==='pairs',isDiagram=kind==='diagram', obj=isPoint||isDiagram?d[kind]:d.cohort;
    const width=Math.min(650,Math.max(306,Math.floor(el.clientWidth||650)));
    const f=kit.layout(d,kind,s,code,width,currentPalette()),r=f.reading;
    const handle=el.contains(document.activeElement)?document.activeElement:null;
    const prev=handle&&[handle.dataset.ufAct,handle.dataset.value];
    let controls='',caption='',keys='',body='',columns=[],rows=[];
    let idx=isPoint?s.point:s.step;
    const range=(type,name,txt)=>`<input data-uf-act="${type}" type="range" min="0" max="${obj.rows.length-1}" value="${idx}" step="1" aria-label="${e(name)}" aria-valuetext="${e(txt)}">`;
    if(isDiagram){
      caption=f.desc;
      if(app){
        const n=obj.nodes[currentNode];
        const options=obj.nodes.map((a,i)=>'<option value="'+i+'" '+(i===currentNode?'selected':'')+'>'+e(l(a.label))+'</option>').join('');
        controls='<div class="uf-node-edit"><select id="uf-node" aria-label="'+t('Node','편집할 상자')+'">'+options+'</select>'+
          '<input id="uf-label" type="text" maxlength="64" aria-label="'+t('Node label','상자 이름')+'" value="'+e(l(n.label))+'">'+
          button('rename',t('Apply name','이름 적용'))+button('highlight',t('Emphasize','강조'))+'</div>';
      }
    }else if(isPoint){
      const decreases=obj.rows.map((row,i)=>row[2]<row[1]?i:-1).filter(i=>i>=0);
      const max=obj.rows.reduce((a,b,i,arr)=>b[2]>arr[a][2]?i:a,0);
      const start=obj.rows.findIndex(row=>row[0]===obj.focus);
      const examples=[[start,t('Example','예시')]];
      if(decreases.length){
        const index=decreases.find(i=>i!==start)??start;
        const name=decreases.length===1?t('Only decrease','유일한 감소'):t('A decrease','감소 예시');
        if(index===start)examples[0][1]=name;else examples.push([index,name]);
      }
      if(!examples.some(([i])=>i===max))examples.push([max,t('Highest y','최대 y값')]);
      keys=examples.map(([i,name])=>choice('point',i,name,s.point===i)).join('');
      controls=`<div class="uf-key">${keys}</div><div class="uf-slider">${range('point',t('Position','위치'),r.label+' '+r.key)}<output>${num(idx+1)} / ${num(obj.rows.length)}</output></div>`;
      caption=t('Point #','위치 #')+r.key+'  ·  '+t('Dashed line = equal values.','점선은 두 값이 같은 곳이다.')+(obj.scale==='log'?t(' Log scales on both axes.',' 두 축 모두 로그 눈금이다.'):'');
      columns=[t('ID','번호'),t('Label','표시'),...[obj.x,obj.y].map(key=>l(key)+(obj.unit?' ('+obj.unit+')':''))];
      rows=[obj.rows[idx]].map(v=>[v[0],v[3],v[1],v[2]]);
    }else{
      const cuts=obj.cutoffs.map((n,i)=>choice('cut',i,'> '+num(n)+obj.unit,i===s.cut)).join('');
      controls=`<div class="uf-key"><span>${e(l(obj.metric))}</span>${cuts}</div>
        <div class="uf-slider">${button('play',playing===null?t('Replay','재생'):t('Pause','정지'))}
        ${range('step',l(obj.x),r.stepLabel)}<output>${e(r.stepLabel)}</output></div>`;
      caption=r.eligible?`${r.cutoff}  ·  ${num(r.hits)} / ${num(r.eligible)}  (${r.ratio})`:t('No eligible observations.','해당하는 관측값이 없다.');
      columns=[l(obj.x),l(obj.all),l(obj.kept),'> '+r.threshold,'%'];
      rows=obj.rows.map(v=>[num(v[0]),num(v[1]),num(v[2]),num(v[s.cut+3]),pct(v[s.cut+3],v[2])]);
    }
    const open=$('details',el)?.open;
    const table=`<div class="uf-table" tabindex="0"><table><thead><tr>${columns.map(c=>'<th scope="col">'+e(c)+'</th>').join('')}</tr></thead>
      <tbody>${rows.map((row,i)=>'<tr'+(isPoint||i===s.step?' class="uf-here"':'')+'>'+row.map(v=>'<td>'+e(v)+'</td>').join('')+'</tr>').join('')}</tbody></table></div>`;
    body=`<div class="uf-head">${e(f.headline)}</div>
      <div class="uf-plot" data-uf-plot>${f.svg}</div>
      <div class="uf-reading">${e(caption)}</div>
      ${controls?'<div class="uf-tools">'+controls+'</div>':''}
      <details ${open?'open':''}><summary>${isDiagram?t('Method','측정 방법'):isPoint?t('Selected point and method','선택한 점과 측정 방법'):t('Counts and method','집계표와 측정 방법')}</summary>
        ${isDiagram?'':table}<p>${e(l(obj.method))}</p>${obj.source?'<a href="'+e(sourceUrl(obj.source,code))+'">'+t('Source data','원자료')+' ↗</a>':''}</details>`;
    // Keep a dragged or keyboard-operated slider alive even while the selected figure changes.
    const drag=handle?.tagName==='INPUT' && handle.type==='range';
    if(drag){
      const tmp=document.createElement('div');tmp.innerHTML=body;
      for (const q of ['.uf-head','.uf-plot','.uf-reading','.uf-key','details','output']){
        $(q,el).innerHTML=$(q,tmp).innerHTML;
      }
      const b=$('button[data-uf-act=play]',el);
      if(b)b.textContent=$('button[data-uf-act=play]',tmp).textContent;
      handle.value=idx;handle.setAttribute('aria-valuetext',$('input',tmp).getAttribute('aria-valuetext'));
    }else{
      el.innerHTML=body;
      if(prev&&prev[0])$$('[data-uf-act]',el).find(a=>a.dataset.ufAct===prev[0]&&a.dataset.value===prev[1])?.focus({preventScroll:true});
    }
    plots.set(el,f);
  }
  function repaint(){
    for(const el of active())paint(el);
    if(app)$('#uf-exact').textContent=lang==='ko'?'이 그림의 데이터':'Data for this figure';
  }
  function change(key,index){
    resetTimer();s[key]=index;
    if(key==='cut'||key==='step')selectChartUrl();
    repaint();
  }
  document.addEventListener('input',ev=>{
    const node=ev.target.closest('.uf-figure input[data-uf-act]');
    if(node)change(node.dataset.ufAct,+node.value);
  });
  document.addEventListener('click',ev=>{
    const node=ev.target.closest('.uf-figure button[data-uf-act]');
    if(node){
      const action=node.dataset.ufAct;
      if(action==='rename'||action==='highlight'){
        const n=d.diagram.nodes[currentNode],field=$('#uf-label');
        if(action==='rename'){
          if(!field.value.trim()){field.focus();return;}
          n.label[lang==='ko'?1:0]=field.value.trim();
        }else d.diagram.focus=n.id;
        repaint();return;
      }
      if(action==='play'){
        if(playing===null){
          s.step=0;
          if(d.cohort.rows.length>1)playing=setInterval(()=>{
            if(document.hidden || !active().length){resetTimer();repaint();return;}
            s.step++;
            if(s.step===d.cohort.rows.length-1){resetTimer();selectChartUrl();}
            repaint();
          },1400);
        }else resetTimer();
        selectChartUrl();repaint();
      }else change(action,+node.dataset.value);
      return;
    }
    const hit=ev.target.closest('[data-uf-plot]');if(!hit)return;
    const el=hit.closest('.uf-figure'),g=plots.get(el);
    const box=$('svg',hit).getBoundingClientRect();
    const x=(ev.clientX-box.x)*g.W/box.width,y=(ev.clientY-box.y)*g.H/box.height;
    if(g.coords){
      if(x<g.axis.L-12||x>g.axis.R+12||y<g.axis.T-12||y>g.axis.B+12)return;
      let min=Infinity,idx=0;
      g.coords.forEach(([cx,cy],i)=>{const diff=(cx-x)**2+(cy-y)**2;if(diff<min){min=diff;idx=i}});
      if(min<=28**2)change('point',idx);
    }else if(g.axis){
      const i=Math.round((y-g.axis.top)/g.axis.spacing);
      if(i>=0&&i<d.cohort.rows.length)change('step',i);
    }
  });
  function setUp(){resetTimer();repaint();}
  document.addEventListener('experiment-language',setUp);
  document.addEventListener('visibilitychange',()=>{if(document.hidden&&playing!==null)setUp()});
  let timer;
  // Resize the drawing alone so typing a label survives mobile keyboard changes.
  window.addEventListener('resize',()=>{
    clearTimeout(timer);
    timer=setTimeout(()=>{
      const width=Math.min(650,Math.max(306,Math.floor(main.clientWidth||650)));
      if(width===plots.get(main)?.W)return;
      const view=kit.layout(d,selected,s,lang,width,currentPalette());
      $('.uf-plot',main).innerHTML=view.svg;
      plots.set(main,view);
    },100);
  });

  const main=$('.uf-figure',app),nav=$('#uf-nav'),edit=$('#uf-edit'),message=$('#uf-message');
  const t=(en,ko)=>lang==='ko'?ko:en;
  function updateNode(i){
    const n=d.diagram.nodes[i];
    currentNode=i;
    $('#uf-node').value=String(i);$('#uf-label').value=n.label[lang==='ko'?1:0];
  }
  main.addEventListener('change',ev=>{if(ev.target.id==='uf-node')updateNode(+ev.target.value)});
  main.addEventListener('keydown',ev=>{
    if(ev.target.id==='uf-label'&&ev.key==='Enter')$('[data-uf-act=rename]',main).click();
    if(ev.target.id!=='uf-node'||!ev.altKey||!ev.key.startsWith('Arrow'))return;
    ev.preventDefault();
    const n=d.diagram.nodes[currentNode];
    relocate(n.x+({ArrowRight:.01,ArrowLeft:-.01}[ev.key]||0),n.y+({ArrowUp:-4,ArrowDown:4}[ev.key]||0));
  });
  function relocate(x,y){
    const n=d.diagram.nodes[currentNode];
    const xx=Math.max(n.w/2,Math.min(1-n.w/2,Math.round(x*1000)/1000)),yy=Math.max(33,Math.min(367,Math.round(y)));
    if(d.diagram.nodes.some(b=>b!==n&&Math.abs(xx-b.x)<(n.w+b.w)/2+.004&&Math.abs(yy-b.y)<67))return;
    n.x=xx;n.y=yy;
    const view=kit.layout(d,'diagram',s,lang,plots.get(main).W,currentPalette());
    $('.uf-plot',main).innerHTML=view.svg;plots.set(main,view);
  }
  main.addEventListener('pointerdown',ev=>{
    const el=ev.target.closest('[data-node]');if(!el||ev.button!==0)return;
    ev.preventDefault();updateNode(+el.dataset.node);
    const n=d.diagram.nodes[currentNode],box=$('svg',main).getBoundingClientRect();
    dragNode={id:ev.pointerId,x:n.x,y:n.y,left:ev.clientX,top:ev.clientY,w:box.width,h:box.height};
    main.setPointerCapture(ev.pointerId);
  });
  main.addEventListener('pointermove',ev=>{
    const a=dragNode;if(!a||a.id!==ev.pointerId||selected!=='diagram')return;
    relocate(a.x+(ev.clientX-a.left)/a.w,a.y+(ev.clientY-a.top)*400/a.h);
  });
  main.addEventListener('lostpointercapture',()=>{dragNode=null});
  function display(){
    app.lang=lang;document.documentElement.lang=lang;
    for(const el of $$('[data-en][data-ko]',app))el.textContent=el.dataset[lang];
    for(const el of $$('[data-uf-lang]'))el.setAttribute('aria-pressed',el.dataset.ufLang===lang);
    document.title=t('Chart editor','차트 편집기')+' · ugonfor.kr';
    $('#guide-link').href='https://ugonfor.kr/experiments/template/'+t('','?lang=ko');
    $('#uf-name').textContent=d.name;
    nav.setAttribute('aria-label',t('Chart type','차트 종류'));
    nav.innerHTML=kit.kinds(d).map((k,i)=>`<button type="button" data-kind="${k}" aria-pressed="${k===selected}"><span>0${i+1}</span>${e(kit.labels[k][lang==='ko'?1:0])}</button>`).join('');
    main.dataset.ufKind=selected;
    const info=d[selected]||d.cohort;
    $('#uf-method').textContent=info.method[lang==='ko'?1:0];
    $('#uf-how').textContent=({
      diagram:t('Drag a box, or select its name and press Alt + an arrow key to move it. The arrows follow. Download JSON to keep the layout.', '상자를 끌거나 목록에서 고른 뒤 Alt와 방향키를 함께 누르면 화살표도 따라온다. 전체 JSON을 내려받으면 배치를 보관할 수 있다.'),
      tree:t('Split the original group first. Only the retained branch supplies the denominator below.','어떤 표본을 남겼는지 먼저 보여 준다. 두 번째 분기의 분모는 첫 분기에서 남은 표본 수다.'),
      trend:t('Each row is a recorded checkpoint. Choose a row or replay the measurements in order. No intermediate values are inferred.','한 줄이 체크포인트 하나다. 행을 누르거나 재생하면 측정 시점만 순서대로 짚는다. 중간값은 추정하지 않는다.'),
      pairs:t('Tap a point or use the slider. Each pair has a stable ID. The dashed diagonal marks equal values.','점을 누르거나 슬라이더를 옮겨 한 위치를 따라간다. 점선은 두 값이 같아지는 곳이다.')
    })[selected];
    const source=$('#uf-source');source.hidden=!info.source;
    if(info.source)source.href=sourceUrl(info.source,lang);
    else source.removeAttribute('href');
    message.textContent='';
    setUp();
  }
  nav.addEventListener('click',event=>{
    const target=event.target.closest('button[data-kind]');if(!target)return;
    selected=target.dataset.kind;
    selectChartUrl();display();$('[aria-pressed=true]',nav).focus({preventScroll:true});
  });
  window.addEventListener('hashchange',()=>{
    const kind=location.hash.slice(1);
    if(kit.kinds(d).includes(kind)){selected=kind;display()}
  });
  for (const btn of $$('[data-uf-lang]'))btn.onclick=()=>{
    lang=btn.dataset.ufLang;
    selectChartUrl();display();
  };
  $('#uf-gray').onchange=()=>{app.classList.toggle('mono',$('#uf-gray').checked);repaint()};
  let baseDiagram=JSON.stringify(d.diagram);
  $('#uf-restore').onclick=()=>{
    if(selected==='diagram'){d.diagram=JSON.parse(baseDiagram);currentNode=0;}
    s=kit.initial(d);selectChartUrl();setUp();
  };
  $('#uf-svg').onclick=()=>download(exportSVG(kit,d,selected,s,lang,currentPalette()),'image/svg+xml;charset=utf-8',selected+'-'+lang+'.svg');
  $('#uf-png').onclick=async()=>{
    try{
      const image=new Image(),raw=exportSVG(kit,d,selected,s,lang,currentPalette()),file=selected+'-'+lang+'.png';
      image.src='data:image/svg+xml;charset=utf-8,'+encodeURIComponent(raw);await image.decode();
      const canvas=document.createElement('canvas');canvas.width=image.naturalWidth*3;canvas.height=image.naturalHeight*3;
      canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
      if(!blob)throw Error('PNG');download(blob,'image/png',file);
    }catch{message.textContent=t('PNG export failed. Try SVG.','PNG를 저장할 수 없습니다. SVG로 저장해 주세요.');}
  };
  $('#uf-json').onclick=()=>download(JSON.stringify(d,null,2),'application/json;charset=utf-8','figures.json');
  const raw=$('textarea',edit),err=$('[role=alert]',edit),file=$('#uf-file');
  $('#uf-import').onclick=()=>file.click();
  file.onchange=async()=>{
    const local=file.files[0];if(!local)return;
    try{
      // Read locally. Keep the current plot until the user applies a valid dataset.
      const parsed=JSON.parse(await local.text());
      raw.value=JSON.stringify(parsed,null,2);
      raw.scrollTop=0;err.textContent='';
    }catch{
      err.textContent=t('Cannot read this JSON file. Check the file and try again.',
        'JSON 파일을 읽을 수 없습니다. 파일 내용을 확인해 주세요.');
    }finally{file.value=''}
  };
  $('#uf-open').onclick=()=>{
    resetTimer();repaint();err.textContent='';raw.value=JSON.stringify(d,null,2);edit.showModal();raw.scrollTop=0;
  };
  $('#uf-cancel').onclick=()=>edit.close();
  $('#uf-default').onclick=()=>{raw.value=JSON.stringify(input,null,2);err.textContent='';raw.scrollTop=0};
  $('#uf-save').onclick=()=>{
    try{
      const next=kit.valid(JSON.parse(raw.value));
      const kinds=kit.kinds(next),init=kit.initial(next);
      for(const k of kinds)kit.layout(next,k,init,lang,650,colors);
      s=init;d=next;currentNode=0;baseDiagram=JSON.stringify(d.diagram);if(!kinds.includes(selected))selected=kinds[0];
      edit.close();selectChartUrl();display();
    }catch(ex){
      err.textContent=t('Check your data. ','데이터 형식을 확인해 주세요. ')+ex.message;
    }
  };
  display();
}
