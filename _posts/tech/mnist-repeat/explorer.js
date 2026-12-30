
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
