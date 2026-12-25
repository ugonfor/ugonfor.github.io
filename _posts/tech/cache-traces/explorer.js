// Measured views use the same small JSON for both editions.
const initialized=new WeakSet();
function mountViews(){
for (const panel of document.querySelectorAll('.ct')) {
  if(initialized.has(panel))continue;
  initialized.add(panel);
  const ko = panel.lang === 'ko', t = (en,kr) => ko ? kr : en;
  const find = s => panel.querySelector(s);
  const result = find('.ct-result');
  const make = (tag,cls,word) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (word !== undefined) el.textContent = word;
    return el;
  };
  function options(node,list,initial){
    for(const [value,title] of list){
      const opt = make('option','',title);
      opt.value=String(value);node.append(opt);
    }
    node.value=initial;
  }
  const finite = n => n.toFixed(3);
  const data=measurements;
    const stateLabels=[t('High precision','고정밀 상태'),'INT4 · g64',t('INT4 every 16','INT4 · 16토큰마다'),'FP4 · g16',t('Uniform noise','균등 잡음'),
      'INT4 · g8','INT4 · g16','INT4 · g32','INT4 · g128',t('INT4 · V axis','INT4 · V축'),'INT3 · g64','INT5 · g64',
      ...[2,4,8,32].map(i=>t('INT4 every '+i,'INT4 · '+i+'토큰마다')),
      'FP4 · g32','FP4 · g64',t('FP4 · V axis','FP4 · V축'),t('INT4 before read','읽기 전 INT4'),t('INT4 · scale gradient','INT4 · 스케일 미분')];
  let redraw;
  if (panel.classList.contains('ct-scale')){
    const head=find('[data-head]');
    options(head, Array.from({length:16},(_,i)=>[i,i+1]),15);
    let mode=1;
    const chosen=[...panel.querySelectorAll('[data-shift]')];
    for (const button of chosen) button.addEventListener('click',()=>{
      mode=Number(button.dataset.shift); redraw();
    });
    redraw=()=>{
      const h=Number(head.value), z=data.scale;
      for(const button of chosen) button.setAttribute('aria-pressed',Number(button.dataset.shift)===mode);
      const root=find('[data-strips]');root.replaceChildren();
      const ax=make('div','ct-stripe ct-axis');
      for(let i=0;i<8;i++)ax.append(make('span','',String(16*(i+1))));
      root.append(make('div','ct-caption',t('Last channel in block','구간의 마지막 채널')),ax);
      const groups=[
        ['projection',1,t('K projection · mean row norm','K 투영 · 평균 행 노름')],
        ['kernel',-1,t('Depthwise convolution · mean kernel norm','채널별 합성곱 · 평균 커널 노름')],
        ['linear',0,t('Combined · mean norm before SiLU','두 연산을 결합한 선형 필터의 평균 노름')]
      ];
      for (const [key,sign,label] of groups) {
        const row=make('div','ct-stripe');
        for (let i=0;i<8;i++){
          const scaled=mode!==0 && ((i-(mode-1)+8)%4)>=2;
          const factor=scaled?Math.pow(2,sign):1;
          const cell=make('span',factor===2?'ct-times':factor===0.5?'ct-half':'ct-plain');
          cell.append(make('b','',(factor*z[key][h][i]).toFixed(key==='projection'?2:3)),make('small','',factor===0.5?'×½':'×'+factor));
          row.append(cell);
        }
        root.append(make('div','ct-caption',label),row);
      }
      const n=z.counts[mode];
      result.replaceChildren(
        make('b','',t(n+'/30 layers rank the native grouping first','30개 층 중 '+n+'개에서 원래 경계가 1위')),
        make('span','',mode===0?t('All heads enter the score.','판정에는 모든 헤드를 쓴다.'):t('All heads tested. Maximum output change = 0.','전체 헤드 기준. 출력 변화의 최댓값은 0이다.'))
      );
    };
    head.addEventListener('change',()=>redraw());
  }
  if (panel.classList.contains('ct-matrix')){
    const layer=find('[data-layer]');
    const keys=Object.keys(data.matrices).filter(v=>v!=='fold').sort((a,b)=>a-b);
    options(layer,[['fold',t('Folded · layer 0','합성곱 · 0번 층')],...keys.map(k=>[k,t('Adapter · layer '+k,'어댑터 · '+k+'번 층')])],'fold');
    const rowNames={none:t('No updates','학습 전'),high:t('High','고정밀'),every:t('INT4 each','INT4 매번'),boundary:t('Every 16','16토큰마다'),nv:'FP4',noise:t('Noise','잡음')};
    const rows=Object.keys(rowNames),cols=['high','every','boundary','nv'];
    let active=['every','every'];
    function annotate(){
      const a=data.matrices[layer.value];
      const [row,col]=active;
      const [mid,lo,hi]=a[row][col].map(z=>100*z);
      const delta=mid-100*a.high[col][0];
      for(const btn of panel.querySelectorAll('[data-cell]')){
        btn.setAttribute('aria-pressed',btn.dataset.cell===active.join('_'));
      }
      result.replaceChildren(make('b','',rowNames[row]+' → '+rowNames[col]+' · '+finite(mid)+'%'),
        make('span','',t('95% interval ','95% 구간 ')+finite(lo)+'–'+finite(hi)+'%'+
          (row==='high'?'':(t(' · vs high-state training ',' · 고정밀 학습 대비 ')+(delta>0?'+':'')+finite(delta)+t(' pp','%p')))));
    }
    redraw=()=>{
      const root=find('[data-matrix]'),a=data.matrices[layer.value];
      root.replaceChildren();
      const grid=make('div','ct-map');
      grid.append(make('div','ct-axes',t('Train ↓   Test →','학습 ↓ 추론 →')));
      for (const col of cols) grid.append(make('div','ct-col',rowNames[col]));
      const minima=cols.map(c=>Math.min(...rows.map(r=>a[r][c][0])));
      for(const r of rows){
        grid.append(make('div','ct-row',rowNames[r]));
        for (let j=0;j<cols.length;j++){
          const c=cols[j], value=100*a[r][c][0];
          const cell=make('button',value===100*minima[j]?'ct-best':'',value.toFixed(value>=10?1:2));
          cell.type='button';cell.dataset.cell=r+'_'+c;
          cell.setAttribute('aria-label',rowNames[r]+' → '+rowNames[c]+' '+finite(value)+'%');
          cell.addEventListener('click',()=>{active=[r,c];annotate()});
          grid.append(cell);
        }
      }
      root.append(grid);annotate();
    };
    layer.addEventListener('change',()=>redraw());
  }
  if(panel.classList.contains('ct-recipe')){
    const {names,scores}=data.recipes;
    const label=names.map((name,i)=>stateLabels[i]);
    const a=find('[data-truth]'), b=find('[data-steps]'), c=find('[data-stream]');
    options(a,label.slice(0,5).map((name,i)=>[i,name]),2);
    options(c,Array.from({length:8},(_,i)=>[i,String(i+1)]),0);
    let setting='all';
    for (const selector of [a,b,c])selector.addEventListener('change',()=>redraw());
    for (const btn of panel.querySelectorAll('[data-menu]'))btn.addEventListener('click',()=>{setting=btn.dataset.menu;redraw()});
    redraw=()=>{
      for(const btn of panel.querySelectorAll('[data-menu]'))btn.setAttribute('aria-pressed',btn.dataset.menu===setting);
      const truth=Number(a.value),step=b.selectedIndex,stream=Number(c.value);
      const rank=(v,tgt)=>v.map((value,i)=>({value,i})).filter(d=>setting==='all'||(setting==='five'?d.i<5:d.i!==tgt)).sort((a,b)=>b.value-a.value);
      const ranked=rank(scores[step][truth][stream],truth);
      const box=find('[data-match]');box.replaceChildren();
      for(const [j,{i,value}] of ranked.slice(0,4).entries()){
        const r=make('div','ct-rank'+(i===truth?' ct-true':''));
        r.append(make('span','',(j+1)+'. '+label[i]+(i===truth?' ✓':'')));
        const track=make('span','ct-track'),bar=make('span','ct-bar');
        bar.style.width=Math.max(0,100*value)+'%';track.append(bar);
        r.append(track,make('b','',value.toFixed(4)));box.append(r);
      }
      const by=scores[step][truth].filter(v=>rank(v,truth)[0].i===truth).length;
      const same=scores[step][truth].filter(v=>rank(v,truth)[0].i===ranked[0].i).length;
      result.replaceChildren(make('b','',t('Selected ','선택된 후보 ')+label[ranked[0].i]),
        make('span','',setting==='missing'? t(same+' of 8 select this substitute.', '8개 중 '+same+'개가 이 대체 후보를 고른다.'):t(by+' of 8 matched the true rule.', '같은 조건 8개 중 '+by+'개를 맞혔다.')));
    };
  }
  if(panel.classList.contains('ct-confusion')){
    const isKV=panel.dataset.task==='kv';
    const variants=isKV?data.kv_choices:data.state_choices;
    const labels=isKV?[
      t('High precision','고정밀'),t('FP4 · K and V','FP4 · K와 V'),t('FP4 · K only','FP4 · K만'),t('FP4 · V only','FP4 · V만'),
      t('FP4 · shifted','FP4 · 경계 이동'),t('FP4 · pre-RoPE','FP4 · RoPE 전'),t('Affine INT4','비대칭 INT4'),t('FP4 · last 16','FP4 · 후반 16회')
    ]:stateLabels;
    const truth=find('[data-case]'),how=find('[data-how]'),depth=find('[data-depth]');
    options(truth,labels.map((n,i)=>[i,n]),isKV?'1':'2');
    for(const node of [truth,how,depth])if(node)node.addEventListener('change',()=>redraw());
    redraw=()=>{
      const key=isKV?depth.value+'_'+how.value:how.value;
      const arr=variants[key], actual=Number(truth.value), hits=arr[actual];
      const root=find('[data-choices]');root.replaceChildren();
      const header=make('div','ct-choice ct-legend');
      header.append(make('span','',t('Predicted','판정')));
      for(let i=1;i<=8;i++)header.append(make('span','',i));
      header.append(make('span','',t('n','합계')));root.append(header);
      const count=v=>hits.filter(h=>h===v).length;
      const list=labels.map((v,i)=>i).filter(i=>i!==actual&&count(i)>0)
                  .sort((a,b)=>count(b)-count(a)||a-b);
      for(const i of [actual,...list]){
        const good=i===actual;
        const row=make('div','ct-choice'+(good?' ct-correct':''));
        row.append(make('span','',labels[i]));
        hits.forEach((value,j)=>{
          const cell=make('span','ct-slot');
          if(i===value){
            const dot=make('span','ct-dot');
            dot.title=t('Text ','문장 ')+(j+1)+' · '+labels[i];
            dot.setAttribute('aria-label',dot.title);
            cell.append(dot);
          }
          row.append(cell);
        });
        row.append(make('b','',count(i)));root.append(row);
      }
      const total=arr.reduce((acc,row,i)=>acc+row.filter(x=>x===i).length,0);
      result.replaceChildren(
        make('b','',labels[actual]+' · '+count(actual)+'/8 '+t('correct','정답')),
        make('span','',t('All rules combined ','전체 조건 합계 ')+total+'/'+(8*labels.length))
      );
    };
  }
  if(panel.classList.contains('ct-grad')){
    const source=find('[data-corpus]'),kind=find('[data-kind]'),how=find('[data-projection]'),root=find('[data-gradient]');
    const menus={
      rotations:t('32 transforms','변환 32개'),levels:t('Rounding levels','반올림 단계 수'),
      sinks:t('Precise tokens','처음 보존한 토큰 수'),original:t('Initial 44 rules','처음 44개 규칙'),
      fresh:t('H and 32 new','H와 새 변환 32개'),rotations64:t('64 transforms','변환 64개'),full:t('All 76 rules','전체 76개 규칙')
    };
    options(source,Object.keys(data.gradient).map(k=>[k,k==='first'?t('First 16','처음 16구간'):t('New 64','새 64구간')]),data.gradient.new?'new':'first');
    const names={
      H2:t('Published H','실제 H'),plain:t('No transform','변환 생략'),
      H1:t('2 levels','2단계'),Htri:t('3 levels','3단계'),H3:t('8 levels','8단계'),H4:t('16 levels','16단계')
    };
    const visible=()=>{
      const prev=kind.value,keys=Object.keys(menus).slice(0,source.value==='first'?4:7);
      kind.replaceChildren();
      options(kind,keys.map(k=>[k,menus[k]]),keys.includes(prev)?prev:'rotations');
    };
    visible();
    redraw=()=>{
      const block=data.gradient[source.value], test=kind.value, feature=how.value;
      const ok=(n,i)=>({rotations:i<32,levels:['H1','Htri','H2','H3','H4'].includes(n),
        sinks:n==='H2'||n.startsWith('H2s'),original:i<44,fresh:i===0||i>=44,
        rotations64:i<32||i>=44,full:true})[test];
      const ordered=block.names.map((n,i)=>[n,block.scores[feature][i],i]).filter(([n,_,i])=>ok(n,i)).sort((a,b)=>b[1]-a[1]);
      const actual=ordered.findIndex(row=>row[0]==='H2');
      const max=Math.max(0,...ordered.map(u=>u[1])), min=Math.min(0,...ordered.map(u=>u[1]));
      const left=x=>100*(x-min)/((max-min)||1);
      root.replaceChildren();
      ordered.forEach(([n,v],i)=>{
        if(i>4 && n!=='H2')return;
        let label=(names[n]||n);
        if(n.startsWith('H2s')) label=t('Keep '+n.slice(3),n.slice(3)+'토큰 보존');
        if(n==='H2' && test==='levels')label=t('4 levels','4단계');
        if(n==='H2' && test==='sinks')label=t('Keep 4','4토큰 보존');
        const row=make('div','ct-rank'+(n==='H2'?' ct-true':'')+(i>4?' ct-append':''));
        const line=make('span','ct-track'),bar=make('span','ct-bar');
        bar.style.left=left(Math.min(0,v))+'%';bar.style.width=Math.abs(left(v)-left(0))+'%';
        line.style.setProperty('--zero',left(0)+'%');
        line.append(bar);
        row.append(make('span','',(i+1)+' · '+label),line,make('b','',v.toFixed(7)));
        root.append(row);
      });
      const value=block.frequency[test];
      const rank=(actual+1)+' / '+ordered.length;
      result.replaceChildren(make('b','',t('Documented rule · '+rank,'실제 규칙 순위 · '+rank)));
      if(feature==='cos' && Number.isFinite(value)){
        const f=(100*value).toFixed(2)+'%';
        result.append(make('span','',t('Ranked first in '+f+' of resamples','복원 추출에서 1위인 비율 '+f)));
      }
    };
    source.addEventListener('change',()=>{visible();redraw()});
    for(const n of [kind,how])n.addEventListener('change',redraw);
  }
  if(panel.classList.contains('ct-export')){
    const choose=find('[data-model]'),root=find('[data-sensitivity]');
    const names={BF16:t('Original BF16','그대로 BF16'),W4:'Q4_0',shift:t('Q4_0 · offset 16','Q4_0 · 16칸 이동'),S8:'INT8 · g32',nv:'FP4 · g16'};
    let selected='W4';
    function change(){
      for(const btn of root.querySelectorAll('button'))btn.setAttribute('aria-pressed',btn.dataset.codec===selected);
      const [delta,num,lo,hi]=data.exports[choose.value][selected];
      result.replaceChildren(
        make('b','',names[selected]+' · '+t('native wins in '+num+'/40 layers','원래 경계 우세 '+num+'/40개 층')),
        make('span','',t('95% interval ','95% 구간 ')+lo.toFixed(6)+' ～ '+hi.toFixed(6))
      );
    }
    redraw=()=>{
      const limit=.032,pos=x=>(x/limit+1)*50;
      root.replaceChildren();
      const axis=make('div','ct-coord');
      const marks=make('div','ct-ticks');
      for(const tick of ['−0.03','0','+0.03']) marks.append(make('span','',tick));
      axis.append(make('span','',t('Export','저장 방식')),marks,make('span','',t('Mean','평균')));
      root.append(axis);
      for(const [key,name] of Object.entries(names)){
        const [v,_,lo,hi]=data.exports[choose.value][key];
        const row=make('button','ct-coord');
        row.type='button';row.dataset.codec=key;
        row.addEventListener('click',()=>{selected=key;change()});
        const track=make('span','ct-line');
        const band=make('span','ct-band'),mid=make('span','ct-mark');
        band.style.left=pos(lo)+'%';band.style.width=(pos(hi)-pos(lo))+'%';
        mid.style.left=pos(v)+'%';track.append(band,mid);
        row.append(make('span','',name),track,make('span','',(v<0?'':'+')+v.toFixed(6)));
        root.append(row);
      }
      change();
    };
    choose.addEventListener('change',()=>redraw());
  }
  if (redraw) redraw();
}
}
mountViews();
document.addEventListener('experiment-language',mountViews);
