// This function also runs inside the single-file download. It never reads
// the network, even when exporting the current rotated view as a bitmap.
export function mountLab(d,palette) {
  const s=initialLab();
  const C=new Map(), all=selector=>Array.from(document.querySelectorAll(selector));
  const matched=new Map(d.pairs.map(([id],index)=>[id,index]));
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  const steps=d.population.map(r=>r.step);
  const stepLabels=steps.map(v=>v.toLocaleString("en-US"));
  const offsets=d.toy[0].c, gaps=d.toy.map(r=>r.delta<1?"1/"+1/r.delta:r.delta);
  const point=id=>Math.floor(id/128)+"."+id%128;
  const int=(v,n)=>clamp(Math.floor(v*n),0,n-1);
  let timer=0,paint=0;
  const mono=()=>!!document.getElementById("monochrome")?.checked;
  const submit=(host,format)=>{
    const root=host.querySelector(".uf-canvas svg").cloneNode(true);
    for(const target of root.querySelectorAll("[data-hit]"))target.remove();
    const file=`ugonfor-${host.dataset.lab}.${host.closest("[lang]").lang}.${format}`;
    const svg=new Blob([new XMLSerializer().serializeToString(root)],{type:"image/svg+xml;charset=utf-8"});
    const download=blob=>{
      const link=document.createElement("a");
      link.href=URL.createObjectURL(blob);link.download=file;
      document.body.append(link);link.click();link.remove();
      setTimeout(()=>URL.revokeObjectURL(link.href),60000);
    };
    if(format==="svg")return download(svg);
    const image=new Image();
    image.onload=()=>{
      const canvas=document.createElement("canvas"),ratio=2400/root.width.baseVal.value;
      canvas.width=2400;
      canvas.height=Math.round(root.height.baseVal.value*ratio);
      canvas.getContext("2d").drawImage(image,0,0,canvas.width,canvas.height);
      URL.revokeObjectURL(image.src);
      canvas.toBlob(blob=>{if(blob)download(blob)},"image/png");
    };
    image.onerror=()=>URL.revokeObjectURL(image.src);
    image.src=URL.createObjectURL(svg);
  };
  function controls(kind,t,external){
    const button=(cmd,name,value="")=>`<button type="button" data-cmd="${cmd}" data-value="${value}">${name}</button>`;
    const group=(cmd,names)=>`<span class="uf-group">${names.map(([v,a])=>button(cmd,a,v)).join("")}</span>`;
    const select=(cmd,name,names,msg="")=>`<label>${name}<select data-field="${cmd}">${names.map((n,i)=>`<option value="${i}">${msg}${n}</option>`).join("")}</select></label>`;
    const slide=(cmd,name,min,max,step=1)=>`<label class="uf-slide">${name}<input type="range" min="${min}" max="${max}" step="${step}" data-field="${cmd}"><output></output></label>`;
    const view=cmd=>group(cmd,[[2,"2D"],[3,"3D"]]);
    if(kind==="paris")return [
      button("play",t("▶ Replay","▶ 재생"))+select("frame",t("Step","스텝"),stepLabels)+
      group("scope",[[1,t("Paris only","Paris만")],[2,t("Others only","오답만")],[3,t("All logits","전체")]])+view("view"),
      t("Select a bar to inspect a checkpoint. Drag the surface to rotate it. Use 2D to read the angle.",
        "막대로 시점을 고르고 곡면을 끌어 돌린다. 각도는 2D에서 읽는다.")];
    if(kind==="cohort")return [
      (external?"":select("check",t("Step","스텝"),stepLabels)+select("limit",t("Above","기준"),["1°","5°","10°"]))+
      group("filter",[[0,t("All","전체")],[1,t("Sole","단독")],[2,t("Tied","공동")]])+
      slide("cell",t("Position","위치"),0,2047),
      t("Choose a ridge or a cell. Arrows move by one position or block. The peak height is scaled separately for each row.",
        "분포나 칸을 누른다. 방향키로 위치와 구간을 바꾼다. 각 행의 가장 높은 막대에 맞춰 높이를 조정했다.")];
    if(kind==="pairs")return [
      group("pair",[[1763,t("Near medians","중앙값 부근")],[1801,t("Exception","예외")]])+
      slide("index",t("Position","위치"),0,d.pairs.length-1),
      t("Select a point or refine the selection in the magnifier. The same position is marked on the map above.",
        "점이나 확대 영역을 누르면 위의 위치 지도에도 같은 지점이 표시된다.")];
    if(kind==="order"||kind==="values")return [
      select("gap",t("Gap Δ","처음 차이 Δ"),gaps)+slide("shift",t("Shift","이동량"),0,offsets.length-1)+
      button("boundary",t("First tie","첫 동점")),
      kind==="order"?t("The input also selects a cell in the sweep below. The first token is the target.",
        "아래 열지도도 같은 입력을 가리킨다. 첫 토큰이 정답이다."):
        t("Pick a cell to update the bit diagram. Each column is a measured shift. Lines join observations.",
        "칸을 고르면 위의 비트 그림이 바뀐다. 가로축은 측정한 이동량 순서다. 선은 관측값을 잇는다.")];
    return [group("terrace",[[0,t("Original","원래 값")],[1,"BF16"]])+view("projection")+
      slide("slice",t("Slice B","단면 B"),...d.spatial.window,d.spatial.window[0]/512),
      t("Drag the surface or change B. Filled endpoints belong to the step. Open endpoints are excluded.",
        "곡면을 끌어 돌리거나 B를 움직인다. 채운 점은 계단에 포함되고 빈 점은 제외된다.")];
  }
  function stop(){
    clearInterval(timer);timer=0;
    if(C.has("paris"))sync(C.get("paris"));
  }
  function start(){
    if(timer)return stop();
    s.frame=0;
    timer=setInterval(()=>{
      s.frame++;
      if(s.frame===d.frames.length-1)stop();
      update("paris");
    },1500);
    update("paris");
  }
  function sync({kind,host,t}){
    for(const el of host.querySelectorAll("[data-cmd]")){
      const k=el.dataset.cmd;
      if(k==="play"){
        el.textContent=timer?t("Ⅱ Pause","Ⅱ 정지"):t("▶ Replay","▶ 재생");
        el.setAttribute("aria-pressed",String(!!timer));
      } else if(k in s)el.setAttribute("aria-pressed",String(s[k]===Number(el.dataset.value)));
    }
    for(const el of host.querySelectorAll("[data-field]")){
      const k=el.dataset.field;
      el.value=k==="index"?matched.get(s.pair):k==="limit"?[1,5,10].indexOf(s.cut):s[k];
      if(el.type==="range"){
        const label=k==="cell"?"#"+point(s.cell):k==="index"?"#"+point(s.pair):
          k==="shift"?"+"+offsets[s.shift]:String(s.slice);
        el.nextElementSibling.textContent=label;
        el.setAttribute("aria-valuetext",label);
      }
    }
    if(kind==="cohort"){
      const field=host.querySelector("#checkpoint"),cut=host.querySelector("#cutoff");
      if(!field)for(const e of host.closest("figure").querySelectorAll("[data-split]")){
        e.hidden=e.dataset.split!==steps[s.check]+"-"+s.cut;
      }
      if(field && (+field.value!==steps[s.check] || +cut.value!==s.cut)){
        field.value=steps[s.check];cut.value=s.cut;
        document.dispatchEvent(new Event("lab-selection"));
      }
    }
  }
  function draw(model){
    const {kind,host,canvas,lang}=model;
    if(!host.isConnected)return;
    model.small=matchMedia("(max-width:759px)").matches;
    const out=renderLab(kind,d,s,lang,model.small,palette,mono());
    canvas.innerHTML=out.svg;
    const live=host.querySelector(".uf-readout");
    if(live.textContent!==out.desc)live.textContent=out.desc;
    sync(model);
  }
  function update(kind,drag=false){
    const render=()=>{
      paint=0;
      const linked=kind==="cohort"||kind==="pairs"?["cohort","pairs"]:
        kind==="values"||kind==="order"?["values","order"]:[kind];
      for(const model of C.values())if(!kind||linked.includes(model.kind))draw(model);
    };
    if(paint)cancelAnimationFrame(paint);
    if(drag)paint=requestAnimationFrame(render);
    else render();
  }
  function pick(id,fromPair=false){
    s.cell=id;
    if(fromPair||matched.has(id))s.pair=id;
  }
  const direction=(kind,yaw,pitch)=>{
    if(kind==="paris"){s.yaw=clamp(yaw,-66,38);s.pitch=clamp(pitch,17,72)}
    else {s.turn=clamp(yaw,-25,25);s.tilt=clamp(pitch,-14,24)}
  };
  function reset(kind){
    const keys={paris:["frame","scope","view","yaw","pitch"],cohort:["check","cut","cell","pair","filter"],
      pairs:["pair","cell"],order:["shift","gap"],values:["shift","gap"],surface:["terrace","projection","slice","turn","tilt"]};
    for(const key of keys[kind])s[key]=initialLab()[key];
  }
  function bind(model){
    const {host,canvas,kind}=model;
    const camera=kind==="paris"||kind==="surface";
    const angle=()=>kind==="paris"?[s.yaw,s.pitch]:[s.turn,s.tilt];
    host.onclick=e=>{
      const button=e.target.closest("button[data-cmd]");
      if(!button)return;
      const cmd=button.dataset.cmd,v=Number(button.dataset.value);
      if(cmd==="svg"||cmd==="png")return submit(host,cmd);
      if(cmd==="play")return start();
      if(kind==="paris")stop();
      if(cmd==="reset")reset(kind);
      else if(cmd==="pair")pick(v,true);
      else if(cmd==="boundary")s.shift=d.toy[s.gap].stored.findIndex(([a,b])=>a===b);
      else if(cmd in s)s[cmd]=v;
      update(kind);
    };
    const handle=e=>{
      const el=e.target, k=el.dataset.field,v=Number(el.value);
      if(kind==="paris")stop();
      if(el.id==="checkpoint")s.check=steps.indexOf(v);
      else if(el.id==="cutoff")s.cut=v;
      else if(k==="limit")s.cut=[1,5,10][v];
      else if(k==="cell")pick(v);
      else if(k==="index")pick(d.pairs[v][0],true);
      else if(k in s)s[k]=v;
      else return;
      update(kind,el.type==="range");
    };
    host.onchange=e=>{if(e.target.type!=="range")handle(e)};
    host.oninput=e=>{if(e.target.type==="range")handle(e)};
    let moving=null;
    function move(e){
      if(moving?.pointer!==e.pointerId)return;
      const {box,r,name,idx,downX,downY}=moving;
      const u=clamp((e.clientX-box.left)/box.width,0,1),v=clamp((e.clientY-box.top)/box.height,0,1);
      if(name==="rotate"){
        direction(kind,r[0]+(e.clientX-downX)*.38,r[1]-(e.clientY-downY)*.32);
      }else if(name==="cell")pick(int(v,16)*128+int(u,128));
      else if(name==="case"){s.gap=gaps.length-1-int(v,gaps.length);s.shift=int(u,offsets.length)}
      else if(name==="profile")s.shift=int(u,offsets.length);
      else if(name==="pair"){
        const [a,b,c,z]=idx.split(",").map(Number);
        const x=a+u*(b-a),y=z-v*(z-c);
        let min=Infinity,selected=s.pair;
        for(const [id,i,j] of d.pairs){
          const distance=(Math.log10(i)-x)**2+(Math.log10(j)-y)**2;
          if(distance<min){min=distance;selected=id}
        }
        pick(selected,true);
      }else if(name==="filter")s.filter=s.filter===+idx?0:+idx;
      else if(name==="follow"){s.check=+idx;pick(s.pair,true)}
      else s[name]=+idx;
      update(kind,true);
    }
    canvas.onpointerdown=e=>{
      const target=e.target.closest("[data-hit]");
      if(!target||!e.isPrimary||e.button!==0)return;
      if(kind==="paris")stop();
      const {hit:name,i:idx}=target.dataset;
      moving={pointer:e.pointerId,name,idx,r:angle(),box:target.getBoundingClientRect(),downX:e.clientX,downY:e.clientY};
      canvas.setPointerCapture(e.pointerId);
      if(e.pointerType==="mouse")canvas.focus({preventScroll:true});
      if(name!=="rotate")move(e);
    };
    canvas.onpointermove=e=>{
      if(moving && ["rotate","cell","case","profile","pair"].includes(moving.name))move(e);
    };
    canvas.onlostpointercapture=canvas.onpointercancel=()=>{moving=null};
    canvas.onkeydown=e=>{
      const dx=+(e.key==="ArrowRight")-+(e.key==="ArrowLeft"),dy=+(e.key==="ArrowUp")-+(e.key==="ArrowDown");
      if(!dx&&!dy)return;
      e.preventDefault();
      if(kind==="paris")stop();
      if(camera && (kind==="paris"?s.view:s.projection)===3){
        const [yaw,pitch]=angle();direction(kind,yaw+4*dx,pitch+4*dy);
      }else if(kind==="paris")s.frame=clamp(s.frame+dx+dy,0,steps.length-1);
      else if(kind==="surface")s.slice=clamp(s.slice+(dx+dy)*d.spatial.window[0]/512,...d.spatial.window);
      else if(kind==="cohort")pick(clamp(s.cell+dx-128*dy,0,2047));
      else if(kind==="pairs")pick(d.pairs[clamp(matched.get(s.pair)+dx+dy,0,d.pairs.length-1)][0],true);
      else {s.shift=clamp(s.shift+dx,0,offsets.length-1);s.gap=clamp(s.gap+dy,0,gaps.length-1)}
      update(kind,true);
    };
  }
  // Only crossing this CSS breakpoint changes the drawing geometry.
  // Observe the media query so the redraw cannot resize its own observer.
  matchMedia("(max-width:759px)").addEventListener("change",()=>update());
  function mount(){
    if(paint){cancelAnimationFrame(paint);paint=0}
    C.clear();
    for(const host of all(".uf-lab")){
      const kind=host.dataset.lab, lang=host.closest("[lang]").lang;
      const t=(en,ko)=>lang==="ko"?ko:en;
      const canvas=host.querySelector(".uf-canvas"),bar=host.querySelector(".uf-commands");
      const model={host,kind,canvas,lang,t};
      C.set(kind,model);
      const external=kind==="cohort"&&host.closest("figure").querySelector(".cohort-controls");
      const [commands,hint]=controls(kind,t,external);
      if(external)external.remove();
      bar.innerHTML=commands;
      if(external)bar.prepend(external);
      canvas.tabIndex=0;
      canvas.setAttribute("role","group");
      canvas.setAttribute("aria-label",hint+" "+t("Use arrow keys.","방향키로 조절할 수 있다."));
      host.querySelector(".uf-tools").innerHTML=`<div class="uf-caption"><span>${hint}</span>
        <span><button type="button" data-cmd="reset">${t("Reset","초기화")}</button>
        <button type="button" data-cmd="svg" aria-label="${t("Save current SVG","현재 그림 SVG 저장")}">SVG ↓</button>
        <button type="button" data-cmd="png" aria-label="${t("Save current PNG","현재 그림 PNG 저장")}">PNG ↓</button></span></div>
        <div class="uf-readout" aria-live="polite" aria-atomic="true"></div>`;
      draw(model);bind(model);
    }
    const field=document.getElementById("monochrome");
    if(field)field.onchange=()=>update();
  }
  document.addEventListener("experiment-language",mount);
  document.addEventListener("visibilitychange",()=>{if(document.hidden)stop()});
  window.addEventListener("pagehide",stop);
  mount();
}
