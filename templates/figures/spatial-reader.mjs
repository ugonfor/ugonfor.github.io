// Accessible controls for the offline reader and any number of article embeds.
export function mountSpace(factory,data,palette) {
  const selector='.ugs[data-geometry]';
  const roots=[...document.querySelectorAll(selector),...document.querySelector('#translation-source')?.content?.querySelectorAll(selector)||[]];
  const widgets=[],counts=new Map();
  // The site's language switch moves whole editions between a template and
  // the article. Install both copies, and transfer the current selection.
  document.addEventListener('experiment-language',()=>{
    const stash=new Map();
    for(const w of widgets)if(w.visible&&!w.el.isConnected)stash.set(w.key,w.read());
    for(const w of widgets) {
      if(w.el.isConnected&&stash.has(w.key))w.apply(stash.get(w.key));
      w.visible=w.el.isConnected;
    }
  });
  for(const el of roots) {
    if(el.dataset.ready)continue;
    el.dataset.ready='1';
    const inline=el.hasAttribute('data-inline');
    const kit=factory(data,palette),mono=factory(data,{ink:'#121212',gray:'#CBCBCB',accent:'#545454'});
    const {stats,sample,clamp,initial,exact,order,fmt,pretty}=kit;
    const {H,F,z,lo,hi,step,tick,witness,focus}=stats();
    const hasProof=witness&&data.example===true,model=data.model;
    const hash=location.hash.slice(1),params=new URLSearchParams(location.search),langParam=params.get('lang');
    const scene=inline?el.dataset.geometry:hash;
    const boot={...initial(),article:inline||params.get('view')!=='explore',lang:(inline?el.lang:langParam||el.lang)==='en'?'en':'ko',scene:kit.pages.includes(scene)?scene:'tensor'};
    let s={...boot},drag=null,expanded=false;
    const L=(en,ko)=>s.lang==='ko'?ko:en;
    const escapeText=x=>String(x).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;');
    const width=()=>el.getBoundingClientRect().width;
    const layout=()=>width()<575?'small':width()<830?'middle':'full';
    const $=q=>el.querySelector(q),all=q=>[...el.querySelectorAll(q)];
    el.style.setProperty('--ink',palette.ink);el.style.setProperty('--gray',palette.gray);
    const api=()=>s.gray?mono:kit;
    const icons={
      reset:'<path d="M4 10a8.1 8.1 0 1 1 1.2 6M4 4v6h6"/>',
      gray:'<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 0 0 18z" fill="currentColor"/>',
      save:'<path d="M12 3v12m-5-5 5 5 5-5M4 16v4h16v-4"/>',
      tensor:'<path d="m12 2 9 5v10l-9 5-9-5V7zm0 20V12l9-5m-9 5L3 7m0 5 9 5 9-5M7.5 4.5l9 5v10m-9 0v-10l9-5"/>',
      surface:'<path d="M2 19h20M3 16h4v-4h5V8h5V4h4M3 14Q13 13 21 2"/>',
      block:'<path d="m2 6 10-4 10 4-10 4L2 6zm0 6 10 4 10-4M2 18l10 4 10-4"/>',
      gradient:'<path d="M2 19 11 3l11 16H2zm0 0 11-9m-3 0h3v3M2 19l14-4m-3-1 3 1-2 2"/>'
    };
    const icon=k=>`<svg viewBox="0 0 24 24" class="icon" aria-hidden="true">${icons[k]}</svg>`;
    const button=(cmd,t,on,other='')=>`<button type="button" data-do="${cmd}"${on===undefined?'':' aria-pressed="'+on+'"'} ${other}>${t}</button>`;
    const toggle=(label,options,selected)=>`<span class="switch" role="group" aria-label="${label}">${options.map(([key,name])=>button(key,name,key===selected)).join('')}</span>`;
    const tabTitles=()=>[L('LM head','행렬 곱'),L('Loss surface','손실 곡면'),L('Gradient','그래디언트'),L('Model','모델 구조')];
    const gradientLabels=()=>[L('−1','−1'),'0','+1'];
    function controls(){
      const view=toggle(L('View','시점'),[['3d','3D'],['2d','2D']],s.view>.001?'3d':'2d');
      const reset=button('reset',icon('reset')+L('Reset','초기화'));
      let specific='';
      if(s.scene==='block'){
        specific=`<label class="range"><b>${L('Stage','단계')}</b><input type="range" min="1" max="${model.steps.length}" step="1" value="${s.layer+1}" aria-label="${L('Stage','단계')}"><output>${s.layer+1} / ${model.steps.length}</output></label>`;
      }else if(s.scene==='tensor'){
        specific='<span class="inputLabel">'+L('Column of Wᵀ','Wᵀ의 열')+'</span>'+toggle(L('Output class','출력 클래스'),['y','A','B'].map((x,i)=>['col'+i,x]),'col'+s.col);
      }else if(s.scene==='surface'){
        specific=toggle(L('Surface','곡면'),[['original',L('Original','원래 값')],['stored','BF16']],s.terrace?'stored':'original')+
          `<label class="range"><b>B</b><input type="range" min="${lo}" max="${hi}" step="${step/4}" value="${s.slice}" aria-label="${L('Slice at B','B 단면')}"><output>${fmt(s.slice,7)}</output></label>`;
      }else{
        specific='<span class="inputLabel">'+L('Shift','공통 이동')+'</span>'+toggle(L('Shift by local FP32 steps','FP32 간격만큼 로짓 이동'),gradientLabels().map((x,i)=>['offset'+i,x]),'offset'+(s.offset+1))+'<span>ULP</span>';
      }
      return `<div class="items"><div class="settings">${reset}<i class="spacer"></i>${view}</div><span class="spec"></span></div><div class="items">${specific}</div>`;
    }
    function table(headers,rows,hit=-1) {
      const body=rows.map((r,j)=>'<tr'+(j===hit?' class="attention"':'')+'>'+r.map((v,i)=>!i?'<th scope="row">'+v+'</th>':'<td>'+v+'</td>').join('')+'</tr>').join('');
      return '<div class="scroll" tabindex="0"><table><thead><tr>'+headers.map(h=>'<th scope="col">'+h+'</th>').join('')+'</tr></thead><tbody>'+body+'</tbody></table></div>';
    }
    function detail(){
      const {u,q,a,b,theta,proof}=sample(s.offset),names=['y','A','B'];
      if(s.scene==='block') {
        const shape=model.tokens+' × '+model.features;
        return '<p>'+L('Each sheet shows a '+shape+' output, with a row for each token. Gray lines separate entries. The fill marks the selected operation. The diagram does not encode measured activations.',
          '각 판은 토큰당 한 행을 갖는 '+shape+' 출력이다. 회색 선은 원소의 경계, 채워진 판은 선택한 연산을 뜻한다. 실제 활성값의 크기는 표시하지 않았다.')+'</p>'+
          table([L('Stage','단계'),L('Output','출력'),L('Expression','계산'),L('Skip source','건너온 입력')],model.steps.map((r,i)=>[i+1,escapeText(r[s.lang]),escapeText(r.expr),r.skip===undefined?'—':escapeText(model.steps[r.skip].var)]),s.layer);
      }
      if(s.scene==='tensor') {
        const terms=H[focus].map((x,i)=>[i+1,exact(x),exact(F[s.col][i]),exact(Math.fround(x*F[s.col][i]))]);
        return `<b class="formula">Z = H Wᵀ</b><p>${L('Row '+(focus+1)+' of H is shared by all three logits. The selected column of Wᵀ is the only part of this product that changes.','세 로짓을 계산할 때 H의 '+(focus+1)+'행을 똑같이 사용한다. 달라지는 것은 Wᵀ에서 선택하는 열이다.')}</p>`+
          table(['k','H['+(focus+1)+', k]','Wᵀ[k, '+names[s.col]+']',L('Product','곱')],terms)+
          table([L('Logit','로짓'),'FP32','BF16'],z.map((v,i)=>[names[i],exact(v),exact(kit.bf16(v))]),s.col)+
          '<p>'+L('The example uses FP32 products and a left-to-right FP32 sum. A dot in the diagram hides a value. All numbers used in the selected product appear above.','FP32로 곱하고 왼쪽부터 FP32로 더했다. 그림에서 가운데 점은 생략된 값이다. 선택한 내적에 쓰인 수는 위 표에서 모두 확인할 수 있다.')+'</p>';
      }
      if(s.scene==='surface'){
        const A=z[1],B=s.slice;
        return '<b class="formula">L = log(1 + exp(A − y) + exp(B − y))</b><p>'+
          L('Gray curves show other B slices. The black curve evaluates the loss at the original logits. The staircase rounds all three logits to BF16 before evaluating the same loss in FP64. The original y is '+exact(z[0])+'.',
            '회색 선은 B가 다른 단면이다. 검은 선은 원래 로짓의 손실이다. 계단은 세 로짓을 BF16으로 반올림한 뒤 같은 손실을 FP64로 계산한 결과다. 원래 정답 로짓 y는 '+exact(z[0])+'이다.')+'</p>'+
          table([L('Input','입력'),'y','A','B','CE'],[[L('Original','원래 값'),z[0],A,B,kit.loss(A,B,false).toFixed(9)],['BF16',...[z[0],A,B].map(kit.bf16),kit.loss(A,B,true).toFixed(9)]],1)+
          '<p>'+L('The diamond marks the rounded value at the example A. The circle marks the original when that surface is selected. Dotted risers are guides. At exact midpoints, the even neighbor wins. Darker cells are higher in the top view.',
          '마름모는 예시의 A에서 반올림한 결과를, 원래 곡면을 선택하면 원은 원래 값을 가리킨다. 수직 점선은 눈금 안내선이다. 두 값의 정중앙에서는 가수부 끝 비트가 짝수인 쪽을 택한다. 위에서 내려다본 2D 그림에서는 짙은 칸일수록 손실이 크다.')+'</p>';
      }
      if(s.article&&witness) {
        const rows=[-1,0,1].map((n,i)=>{
          const v=sample(n);
          return [['−δ','0','+δ'][i],...v.u.map(exact),v.q.join(', '),kit.fmtTheta(v.theta)];
        });
        return '<b class="formula">g(z) = softmax(z) − e<sub>y</sub></b><p>'+L(
        'All three logits move together. The exact softmax stays fixed, but their positions relative to the BF16 grid change.',
        '세 로짓에 같은 수를 더하면 실수에서 softmax는 그대로다. BF16 반올림 경계에 대한 위치는 달라진다.')+'</p>'+
        table([L('Shift','공통 이동'),'y','A','B','BF16 (y, A, B)','θ'],rows,1)+
        '<p>'+L('Each angle compares g(z) with g(Q(z)) in that row. Only the middle row has a Lean proof of preserved ranking and 2.06° < θ ≤ 2.07°. All decimals are numerical evaluations.',
        '각 행에서 저장 전후의 g(z)와 g(Q(z))를 비교했다. Lean으로 순위 보존과 2.06° < θ ≤ 2.07°를 증명한 입력은 가운데 행뿐이다. 세 행의 소수 각도는 모두 수치 계산 결과다.')+'</p>';
      }
      const proofText=proof?L('For these specific FP32 bit patterns, Lean proves that the ranks survive and that 2.06° < θ ≤ 2.07°. The displayed decimal is a separate numerical evaluation.',
        '이 FP32 입력 세 개에 한해 Lean으로 순위 보존과 2.06° < θ ≤ 2.07°를 증명했다. 화면의 소수 각도는 별도의 수치 계산 결과다.'):
        L('This row is evaluated numerically. No Lean certificate is being applied to it.','이 행은 수치 계산으로 비교했다. 이 입력에 적용한 Lean 증명은 없다.');
      return '<b class="formula">g(z) = softmax(z) − e<sub>y</sub></b><p>'+L(
         'Each triangle vertex gives probability one to a different token. The target is y. Both arrows start there, so each runs parallel to the plane where gradient components sum to zero.',
         '삼각형의 각 꼭짓점은 한 토큰의 확률이 1인 상태다. 두 화살표는 모두 정답 y의 꼭짓점에서 시작한다. 각 그래디언트의 세 성분을 더하면 0이다.')+'</p>'+
        table([L('Token','토큰'),'z','Q(z)','g(z)','g(Q(z))'],names.map((token,i)=>[token,exact(u[i]),exact(q[i]),a.g[i].toFixed(8),b.g[i].toFixed(8)]))+
        '<p>'+L('One local FP32 step is '+(witness?'2⁻¹⁹':tick)+'. Shifting all logits together leaves the exact softmax unchanged. The markers in the face-on inset use the same scale on both axes. Its zoom follows the endpoints.',
          '이 구간에서 FP32 한 칸은 '+(witness?'2⁻¹⁹':tick)+'이다. 모든 로짓을 똑같이 옮겨도 실수에서의 softmax는 같다. 원 안의 확대도는 정면에서 두 축을 같은 비율로 늘렸다. 입력을 바꾸면 확대 배율도 바뀐다.')+'</p>'+
        '<p>'+L('The angle compares two logit gradients evaluated at different inputs. It does not differentiate through rounding. ','서로 다른 입력에서 평가한 두 로짓 그래디언트 사이의 각도다. 반올림 함수 자체를 미분한 값은 아니다. ')+proofText+'</p>';
    }

    function draw(updateDetails=true) {
      el.dataset.width=layout();el.lang=s.lang;el.style.setProperty('--accent',api().pal.accent);
      const g=api().figure(s,layout()==='small');
      const plot=$('.drawing');
      plot.innerHTML=g.svg;
      plot.dataset.view=s.article?'article':s.view>.001?'3D':'2D';
      const rotatable=!s.article&&s.view>.001;
      if(!s.article){
        $('.spec').textContent=rotatable?L('Drag to rotate','드래그해서 회전'):L('Face-on view','정면 보기');
        plot.tabIndex=rotatable?0:-1;
      }
      plot.setAttribute('aria-label',rotatable?g.title+'. '+L('Drag the 3D view or use the arrow keys.','3D 그림을 드래그하거나 방향키로 회전.'):g.title);
      $('.title').textContent=g.title;
      $('.lead').textContent=g.intro;
      $('.result').textContent=g.caption;
      if(updateDetails&&$('details').open)$('.detail').innerHTML=detail();
      const on={'2d':s.view<=.001,'3d':s.view>.001,original:!s.terrace,stored:s.terrace,gray:s.gray};
      for(let i=0;i<3;i++){on['col'+i]=s.col===i;on['offset'+i]=s.offset+1===i}
      for(const [k,val] of Object.entries(on))$('[data-do="'+k+'"]')?.setAttribute('aria-pressed',val);
      if($('.range')){
        const field=$('.range input');
        const b=s.scene==='block',value=b?s.layer+1:s.slice;
        field.value=value;
        field.setAttribute('aria-valuetext',b?model.steps[s.layer][s.lang]:fmt(s.slice,7));
        $('.range output').textContent=b?(s.layer+1)+' / '+model.steps.length:fmt(s.slice,7);
      }
      if(!inline){
        document.documentElement.lang=s.lang;
        document.title=g.title+' · ugonfor.kr';
      }
    }
    function shell() {
      if($('details'))expanded=$('details').open;
      const tag=inline?'h2':'h1',at=kit.pages.indexOf(s.scene);
      const header=inline?'':`<div class="row"><div class="tools"><a class="home" href="https://ugonfor.kr/experiments/template/${L('','?lang=ko')}#surface">ugonfor.kr</a><span class="collection">${L('Spatial figures','입체 그림')}</span></div>
        <div class="tools"><span class="languages">${button('en','English',s.lang==='en')}<i>/</i>${button('ko','한국어',s.lang==='ko')}</span>
        ${button('gray',icon('gray')+'<span>'+L('Grayscale','흑백')+'</span>',s.gray,'class="palette" aria-label="'+L('Grayscale','흑백')+'"')}</div></div>
        <nav class="menu" aria-label="${L('Figures','그림 선택')}"><div class="sceneTabs">${kit.pages.map((key,i)=>button(key,icon(key)+tabTitles()[i],key===s.scene)).join('')}</div><span class="counter">0${at+1} / 0${kit.pages.length}</span></nav>`;
      const downloads=inline?'':`<div class="download">${button('svg',icon('save')+'SVG')}${button('png',icon('save')+'PNG')}</div>`;
      const switcher=button('compare',s.article?L('Explore the inputs','직접 비교하기'):L('Back to figure','본문 그림으로'),undefined,'class="changeView"');
      const credit=hasProof&&s.scene!=='block'?L('The example matrices reproduce the three logits in the ','예시 행렬은 ')+
        '<a href="https://ugonfor.kr/experiments/rounding/?lang='+s.lang+'#q5">'+L('experiment record','실험 기록')+'</a>'+
        L('.','의 세 로짓을 재현하도록 직접 구성했다.'):'';
      const hint=s.article?'':s.scene==='block'?L('Choose a stage on the diagram. The block is a schematic example.','연산도에서 단계를 고를 수 있다. 구조를 설명하기 위해 구성한 예시다.'):s.scene==='gradient'?L('The inset is a face-on view.','확대도는 정면에서 본 모습이다.'):
        s.scene==='surface'?L('Filled points belong to a step. Open points are excluded.','채운 점은 그 계단에 포함되고 빈 점은 제외된다.'):
        L('Select the output column or tap a weight.','출력 열이나 가중치 블록을 선택할 수 있다.');
      el.innerHTML=header+`<div class="heading"><${tag} class="title"></${tag}><p class="lead"></p></div>
        ${s.article?'':'<div class="toolbar">'+controls()+'</div>'}<div class="drawing" ${s.article?'':'tabindex="0"'} role="group"></div>
        <div class="readout"><p class="result"></p></div><div class="row actions">${switcher}${downloads}</div>
        <details${expanded?' open':''}><summary>${s.scene==='block'?L('Layers and connections','층과 연결 관계'):L('How the numbers were computed','계산 과정과 입력값')}</summary><div class="detail"></div></details>
        <p class="footnote">${hint} ${credit}</p><output aria-live="polite" class="sr"></output>`;
      $('details').addEventListener('toggle',()=>{if($('details').open)$('.detail').innerHTML=detail()});
      draw();
    }
    function announce(){$('output.sr').textContent=$('.result').textContent}
    async function save(kind) {
      const name=s.scene+'-'+(s.article?'article':s.view<.001?'2d':'3d')+'-'+s.lang+(s.gray?'-mono':'');
      const source=new Blob([api().sheet(s)],{type:'image/svg+xml;charset=utf-8'});
      const write=blob=>{const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name+'.'+kind;
        document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000)};
      if(kind==='svg'){write(source);return}
      const url=URL.createObjectURL(source);
      try{
        const src=new Image();src.src=url;await src.decode();
        const canvas=document.createElement('canvas');canvas.width=3600;canvas.height=2160;
        canvas.getContext('2d').drawImage(src,0,0,canvas.width,canvas.height);
        const image=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'));
        if(!image)throw Error('Empty PNG');
        write(image);
      }catch(e){$('.result').textContent=L('Could not save a PNG here. Try SVG.','PNG를 저장할 수 없습니다. SVG로 저장해 주세요.')}
      finally{URL.revokeObjectURL(url)}
    }
    function bounds(yaw,pitch) {
      const lim={block:[-23,23,-15,20],tensor:[-23,21,-16,15],surface:[-25,25,-14,24],gradient:[-40,41,-12,35]}[s.scene];
      s.turn=clamp(yaw,lim[0],lim[1]);s.tilt=clamp(pitch,lim[2],lim[3]);
    }
    el.addEventListener('pointerdown',e=>{
      const p=e.target.closest('.drawing');
      if(s.article||!p||e.button!==0||!e.isPrimary)return;
      const key=e.target.closest('[data-col]')?.dataset.col;
      const layer=e.target.closest('[data-layer]')?.dataset.layer;
      if(s.view<.001&&key===undefined&&layer===undefined)return;
      p.setPointerCapture(e.pointerId);p.dataset.dragging='true';
      drag={x:e.clientX,y:e.clientY,yaw:s.turn,pitch:s.tilt,p,key,layer,id:e.pointerId,moved:false};
    });
    el.addEventListener('pointermove',e=>{
      if(!drag||drag.id!==e.pointerId||s.view<.001)return;
      const x=e.clientX-drag.x,y=e.clientY-drag.y;
      if(Math.hypot(x,y)<4&&!drag.moved)return;
      drag.moved=true;
      const factor=width()<600 ? .4 : .18;
      bounds(drag.yaw+x*factor,drag.pitch-y*factor);
      draw(false);
    });
    const endDrag=e=>{
      if(!drag||drag.id!==e.pointerId)return;
      drag.p.dataset.dragging='false';
      if(!drag.moved&&drag.key!==undefined&&e.type==='pointerup')s.col=Number(drag.key);
      if(!drag.moved&&drag.layer!==undefined&&e.type==='pointerup')s.layer=Number(drag.layer);
      drag=null;draw();announce();
    };
    for(const evt of ['pointerup','pointercancel','lostpointercapture'])el.addEventListener(evt,endDrag);
    el.addEventListener('keydown',e=>{
      if(s.article||s.view<.001||!e.target.closest('.drawing'))return;
      const key=e.key;
      if(!['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(key))return;
      e.preventDefault();
      bounds(s.turn+(key==='ArrowLeft'?-4:key==='ArrowRight'?4:0),s.tilt+(key==='ArrowUp'?4:key==='ArrowDown'?-4:0));
      draw();
    });
    el.addEventListener('input',e=>{
      if(!e.target.closest('.range'))return;
      if(s.scene==='block')s.layer=Number(e.target.value)-1;else s.slice=Math.fround(Number(e.target.value));draw();
    });
    el.addEventListener('change',e=>{if(e.target.closest('.range'))announce()});
    function syncUrl(){
      if(inline)return;
      const url=new URL(location.href);
      if(url.protocol!=='file:'){
        url.searchParams.set('lang',s.lang);
        if(s.article)url.searchParams.delete('view');
        else url.searchParams.set('view','explore');
      }
      url.hash=s.scene;
      try{history.replaceState(null,'',url)}catch(ex){if(ex.name!=='SecurityError')throw ex}
    }
    el.addEventListener('click',e=>{
      const cmd=e.target.closest('[data-do]')?.dataset.do;
      if(!cmd)return;
      if(cmd==='compare') {
        const article=!s.article;
        s={...initial(),scene:s.scene,lang:s.lang,gray:s.gray,article};
        syncUrl();shell();
        const target=article?$('[data-do=compare]'):$('[data-do=reset]');
        target?.focus({preventScroll:true});announce();return;
      }
      if(cmd==='3d'||cmd==='2d'){
        s.view=cmd==='3d'?1:0;s.turn=0;s.tilt=0;draw();announce();return;
      }
      if(cmd==='svg'||cmd==='png'){save(cmd);return}
      if(cmd==='ko'||cmd==='en'||cmd==='gray'){
        if(cmd==='gray')s.gray=!s.gray;
        else{
          s.lang=cmd;
          syncUrl();
        }
        shell();$('[data-do="'+cmd+'"]')?.focus({preventScroll:true});return;
      }
      if(kit.pages.includes(cmd)){
        s={...initial(),article:true,scene:cmd,lang:s.lang,gray:s.gray};
        syncUrl();
        shell();$('[data-do="'+cmd+'"]')?.focus({preventScroll:true});return;
      }
      if(cmd==='reset')s={...initial(),scene:s.scene,lang:s.lang,gray:s.gray};
      if(cmd.startsWith('col'))s.col=Number(cmd.at(-1));
      if(cmd.startsWith('offset'))s.offset=Number(cmd.at(-1))-1;
      if(cmd==='stored'||cmd==='original')s.terrace=cmd==='stored';
      draw();announce();
    });
    if(!inline)window.addEventListener('hashchange',()=>{
      const value=location.hash.slice(1);
      if(kit.pages.includes(value)&&value!==s.scene)$('[data-do="'+value+'"]').click();
    });
    shell();
    if(inline){
      const id=s.scene+'.'+el.lang,number=counts.get(id)||0;
      counts.set(id,number+1);
      widgets.push({el,key:s.scene+'.'+number,visible:el.isConnected,
        read:()=>({...s}),apply:state=>{s={...state,lang:el.lang};shell()}});
    }
    // Redraw only after the container has settled at a different breakpoint.
    const observer=new ResizeObserver(()=>{
      if(el.dataset.width!==layout())requestAnimationFrame(()=>{
        if(el.isConnected&&el.dataset.width!==layout())draw();
      });
    });
    observer.observe(el);
  }
}
