let seed=7001,model=0;
function digitSvg(bytes,digit){
 const bits=Array.from(bytes,x=>parseInt(x,16).toString(2).padStart(4,'0')).join('');
 let path='';
 for(let i=0;i<144;i++)if(bits[i]==='1')path+='M'+i%12+' '+Math.floor(i/12)+'h1v1h-1z';
 return '<svg viewBox="0 0 12 12" role="img" aria-label="'+digit+'"><path d="'+path+'"/></svg>';
}
function showExample(){
 const root=document.getElementById('comparison');
 if(!root)return;
 const list=root.querySelector('#sa-seed'),which=root.querySelector('#sa-model');
 const ko=root.closest('[lang]').lang==='ko';
 list.value=seed;which.value=model;
 list.onchange=()=>{seed=Number(list.value);showExample()};
 which.onchange=()=>{model=Number(which.value);showExample()};
 const series=measurements[seed-7001];
 root.querySelectorAll('.sa-row').forEach((r,i)=>{
    const f=series[i];
    r.querySelector('a').href='data:application/octet-stream;base64,'+f.src;
    r.querySelector('b').textContent=(f.correct[model]/100).toFixed(2)+'%';
    r.querySelector('.sa-img').innerHTML=Array.from({length:10},(_,j)=>digitSvg(f.bits.slice(j*36,j*36+36),j)).join('');
 });
 const gap=(series[2].correct[model]-series[1].correct[model])/100;
 root.querySelector('#sa-gap').textContent=(gap>0?'+':'')+gap.toFixed(2).replace('-','−')+(ko?'%p':' pp');
}
document.addEventListener('experiment-language',showExample);showExample();
