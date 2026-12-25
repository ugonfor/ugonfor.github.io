import {readFileSync} from "node:fs";
import {stageStrip} from "./stages.mjs";
import {resultChart,setupPanels} from "./chart.mjs";
import {runsFor,totals} from "./record.mjs";
import {sourceURL,spec} from "./spec.mjs";

const read=name=>readFileSync(new URL(name,import.meta.url),"utf8");
export const articleStyle=read("article.css");
export const articleScript=String(stageStrip)+"\n"+read("article.js");

// Only projects with a question-first plan opt in. Legacy experiment pages
// keep their own renderer, anchors, filenames and measured figures.
export function questionEdition(post,files,ko,helpers) {
  const {sectionsFor,questionMap,includeGraphics,escape,day}=helpers;
  const {plan,data,guide,example}=files;
  const {records}=data, {sections,questions}=sectionsFor(post.markdownContent,records,ko);
  const t=(en,kr)=>ko?kr:en, lang=t("en","ko");
  const query=ko?"?lang=ko":"";
  const complete=questions.length>0 && questions.every(q=>q.state==="Answered");
  const ids=questions.flatMap(q=>q.figures);
  const main=sections.filter(s=>s.name!=="Cover" && !s.state).map(s=>s.id);
  if (main.join()!=="setup,experiments,related-work,acknowledgements" ||
      ids.length!==Object.keys(plan.figures).length || ids.some(i=>!plan.figures[i]) ||
      !questions.length || questions.some(s=>!s.figures.length)) {
    throw new Error("Check Setup, Experiments, Related work, Acknowledgements and the plan's figure IDs.");
  }
  if (post.takeaway && !complete)throw new Error("Answer every question before adding the takeaway.");
  for(const q of questions){
    q.started=q.newRuns.filter(r=>r.start && r.status!=="Planned").map(r=>new Date(r.start).toISOString()).sort()[0];
    if(q.state==="Answered" && q.tokens.find(t=>t.type!=="space" && !/^<!--/.test(t.raw.trim()))?.type!=="paragraph") {
      throw new Error("Write a short answer directly below "+q.id+".");
    }
  }
  if(post.listed){
    // Compare with the actual prompts. Mathematical intervals and inline
    // arrays in authored prose may contain arbitrary square brackets.
    const draft=read(ko?"../tech.ko.md":"../tech.md")+"\n"+read("../tech/plan.json");
    const prompts=[...draft.matchAll(/\[[A-Za-z가-힣][^"\[\]\n]+\]/g)].map(m=>m[0])
      .filter(m=>!["[tech]","[Answered]","[Testing]","[완료]","[진행 중]"].includes(m));
    prompts.push("[Quantity measured]","[측정 대상]");
    const content=[post.title,post.takeaway,post.markdownContent,JSON.stringify(plan)].join("\n");
    if(!post.takeaway || !complete || ["Experiment Template","실험 글 템플릿"].includes(post.title) || prompts.some(p=>content.includes(p))) {
      throw new Error("Resolve open questions and author prompts before publishing.");
    }
  }
  const date=post.date.toISOString().slice(0,10);
  const topics=[],seen=new Set();
  const heading=(id,name)=>{
    topics.push({id,name});
    return `<h2 id="${id}">${name}</h2>`;
  };
  const info=key=>guide?spec(key,ko):"";
  const note=(key,cn)=>`<div class="q-blank ${cn}">[${key}]</div>`;
  const cover=guide?`<figure id="overview">${note(t("A 12-second loop of the main result · 1920 × 1080","핵심 결과를 보여 주는 12초 반복 영상 · 1920 × 1080"),"q-placeholder")}</figure>`:
    resultChart(plan,records,plan.cover,ko,true);
  let body=cover+info("cover");
  for (const section of sections) {
    const {id,name,state}=section;
    if(name==="Cover")continue;
    if(id==="experiments"){
      topics.push({id:"questions",name:t("Questions","질문")});
      body+=questionMap(questions,ko);
    }
    if(id==="related-work"){
      body+=info("experiments");
      if(guide||post.takeaway)body+=heading("takeaways",t("Takeaways","핵심 결과"))+
        `<p>${escape(post.takeaway || t("[Write the final decision in the takeaway field.]","[마지막 판단을 원고 상단의 takeaway에 한 번 적는다.]"))}</p>`;
    }
    if(!state){
      body+=heading(id,escape(name))+includeGraphics(post,section.html);
      if(id==="setup")body+=info("setup");
      if(id==="related-work")body+=info("related");
      continue;
    }
    const done=state==="Answered",status=done?t("Answered","완료"):t("Testing","진행 중");
    topics.push({id,name,state,status});
    body+=`<h3 id="${id}" class="q-title"><small>${t("Question ","질문 ")}${section.n}</small>
      <span class="q-tag ${done?"done":""}">${status}</span>${escape(name)}</h3>`;
    const panels=guide?note(t("Diagram of the reference and the intervention · Baseline / Main","기준과 비교 방법을 나란히 보여 주는 도식 · Baseline / Main"),"q-setup-box"):setupPanels(plan,records,section.figures,seen,ko);
    const original=section.html;
    let count=0;
    const filled=original.replace(/<figure id="fig-(\d+)">\s*<!-- chart -->/g,(_,fid)=>{
      const chart=resultChart(plan,records,+fid,ko);
      return (count++===0?panels:"")+`<figure id="fig-${fid}" class="q-figure">${chart}`;
    });
    if(count!==section.figures.length)throw new Error("Each numbered figure needs a chart marker.");
    body+=includeGraphics(post,filled)+runsFor(section,ko,files);
  }
  body+=heading("record",t("Experiment record","실험 기록"));
  body+=questions.map(q=>runsFor(q,ko,files,true)).join("")+totals(records,ko,data.other_compute)+info("record");
  if(files.links)body+=`<p class="q-files" id="files">${files.links}</p>`;
  body+=heading("citation",t("Citation","인용"));
  const citation=`@misc{ryu${date.slice(0,4)}${post.slug.replaceAll("-","")},
  title = {${post.title}},
  author = {Ryu, Hyogon},
  year = {${date.slice(0,4)}},
  howpublished = {Blog post},
  url = {${helpers.canonical}${post.url}}
}`;
  body+=`<pre><code>${escape(citation)}</code></pre><p><a href="#top">${t("Back to top","맨 위로")} ↑</a></p>`;
  const toc=topics.map(x=>`<a href="#${x.id}"${x.state?' class="sub"':""}>${x.state?
    `<span aria-label="${x.status}">${x.state==="Answered"?"●":"○"}</span> `:""}${escape(x.name)}</a>`).join("");
  const related=guide||example;
  const local=`/experiments/template/${query}`;
  const counterpart=`/experiments/template/${guide?"experiment":"post"}.html${query}`;
  const link=related?`<a href="${counterpart}">${guide?t("See the filled example","실행 예시 보기"):t("Open the template","빈 양식 보기")} →</a>`:"";
  const download=guide?`<a download="${ko?"tech.ko.md":"tech.md"}" href="data:text/markdown;base64,${readFileSync(post.srcPath).toString("base64")}">Markdown ↓</a>`:"";
  const header=`<div class="q-head"><div class="q-crumb"><a href="${local}">${t("Templates","템플릿")}</a> › ${t("Experiments","실험 글")}</div>
    <div class="q-date">[<time datetime="${date}">${day(date,ko)}</time>]${post.listed||related?"":t(" · Draft"," · 초안")}</div>
    <h1 class="post-title">${escape(post.title)}</h1>
    ${post.takeaway?`<p class="standfirst">${escape(post.takeaway)}</p>`:""}
    ${info("page")}
    <div class="q-by">${guide?`<a href="${sourceURL}">Wenhao Chai · Experiment Template ↗</a>`:t("By Hyogon Ryu","Hyogon Ryu")}
    ${link}${download}${related?`<a href="/experiments/template/${guide?"template":"offset-study"}.zip" download>${t("Project","실험 폴더")} ↓</a>`:""}</div></div>`;
  const html=`<div class="exp-edition" lang="${lang}">${header}
    <div class="exp-layout"><aside aria-label="${t("Contents","목차")}">${toc}</aside>
    <div class="post-content">${body}</div></div></div>`;
  const structure=sections.map(s=>[s.id,s.state,s.figures]);
  const links=Array.from(body.matchAll(/<details\b|(?:id|href)="([^"]+)"/g),m=>m[0].replace(/\?lang=ko(?=#|")/,""));
  return {html,questions,shape:JSON.stringify([structure,!!post.takeaway,links])};
}
