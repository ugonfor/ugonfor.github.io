import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { createHash } from "node:crypto";
import { marked, Renderer } from "marked";
import hljs from "highlight.js/lib/core";
import python from "highlight.js/lib/languages/python";
import matter from "gray-matter";
import { site } from "../scripts/site-config.mjs";
import { paletteCSS, templatePaletteCSS, compareCSS, comparePaths, templatePath, templateTitle, templateEdition,
  templateFiles, templateCSS, templateJS } from "./figure-design.mjs";

const read = path => readFileSync(path, "utf8");
const techCSS = read(new URL("./tech.css", import.meta.url));
const css = paletteCSS + techCSS;
const guideCSS = templatePaletteCSS + techCSS
  .replace("  --link: var(--fig-ink);\n  --link-hover: var(--fig-accent);\n", "")
  .replace("  text-decoration-color: var(--fig-axis);", "  text-decoration-color: currentColor;");
const chartCss = read(new URL("./tech-figures.css", import.meta.url));
const escape = s => String(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;")
  .replaceAll(">", "&gt;").replaceAll('"', "&quot;");
const behavior = read(new URL("./tech.js", import.meta.url));
const day = (s, ko) => new Date(s).toLocaleDateString(ko ? "ko-KR" : "en-US", {
  timeZone: "UTC", month: "short", day: "numeric", year: "numeric",
});

function experimentFiles(post) {
  const dir = join(dirname(post.srcPath), post.slug);
  const optional = file => existsSync(join(dir, file)) ? read(join(dir, file)) : "";
  const code = optional("run.py");
  const lean = optional("GradientAngle.lean");
  const results = optional("results.json");
  const data = results ? JSON.parse(results) : { records: [] };
  if (!Array.isArray(data.records)) throw new Error("Expected a records array in results.json.");
  if (data.code_sha256 && createHash("sha256").update(code).digest("hex") !== data.code_sha256) {
    throw new Error("The source has changed since the recorded run. Regenerate results.json.");
  }
  if (data.lean_sha256 && createHash("sha256").update(lean).digest("hex") !== data.lean_sha256) {
    throw new Error("The Lean proof has changed since it was checked. Recheck it and regenerate results.json.");
  }
  const download = (file, content, label) => content
    ? `<a download="${file}" href="data:application/octet-stream;base64,${Buffer.from(content).toString("base64")}">${label}</a>` : "";
  return {
    data, draw: optional("figures.js"),
    links: [
      download("run.py", code, bilingual("Code", "코드")),
      download("results.json", results, bilingual("Data", "데이터")),
      download("GradientAngle.lean", lean, bilingual("Lean proof", "Lean 증명")),
    ].filter(Boolean).join(" · "),
  };
}

const headingKeys = new Map([
  ["학습 단계별 정밀도", "Precision across a training step"],
  ["학습 중에 무엇을 기록할까?", "What I would log during training"],
  ["실험 설정", "Setup"], ["실험", "Experiments"], ["관련 연구", "Related work"],
  ["감사의 글", "Acknowledgements"], ["완료", "Answered"], ["진행 중", "Testing"],
]);
const key = name => headingKeys.get(name) || name;

function sectionsFor(markdown, runs, ko) {
  // Parse Markdown headings once. Code blocks and figure labels cannot add questions.
  const sections = [];
  let section;
  for (const token of marked.lexer(markdown)) {
    if (token.type === "heading" && token.depth <= 3) {
      const match = token.text.match(/^\[(Answered|Testing|완료|진행 중)\] (.+)$/);
      if (token.depth === 3 && !match) throw new Error("Use ### [Answered] or ### [Testing] for each question.");
      section = { name: match ? match[2] : token.text, state: key(match?.[1]), tokens: [] };
      sections.push(section);
    } else {
      if (!section) {
        section = { name: "Cover", tokens: [] };
        sections.push(section);
      }
      section.tokens.push(token);
    }
  }
  const questions = sections.filter(s => s.state);
  const used = new Set();
  const figureIds = new Set();
  for (const s of sections) {
    s.html = marked.parser(s.tokens);
    s.id = key(s.name).toLowerCase().replace(/[^a-z0-9가-힣]+/g, "-");
    if (!s.state) continue;
    s.n = questions.indexOf(s) + 1;
    s.id = "q" + s.n;
    const first = s.tokens.find(t => t.type === "paragraph")?.text || "";
    s.answer = s.state === "Testing" ? (ko ? "진행 중" : "Testing") : first.split(/(?<=[.!?])\s/)[0];
    if (!s.answer) throw new Error("An answered question needs a short answer.");
    s.figures = [...s.html.matchAll(/<figure id="fig-(\d+)"/g)].map(m => Number(m[1]));
    for (const id of s.figures) {
      if (figureIds.has(id)) throw new Error("Repeated figure number " + id);
      figureIds.add(id);
    }
    s.runs = runs.filter(r => r.figures.some(f => s.figures.includes(f)));
    s.newRuns = s.runs.filter(r => !used.has(r));
    s.runs.forEach(r => used.add(r));
    s.started = s.newRuns.map(r => r.start).sort()[0];
  }
  if (used.size !== runs.length || runs.some(r => r.figures.some(f => !figureIds.has(f)))) {
    throw new Error("Every run needs matching figure numbers.");
  }
  return { sections, questions };
}

function questionMap(questions, ko) {
  return `<h2 id="questions">${ko ? "질문" : "Questions"}</h2><ol class="exp-map">${questions.map(q =>
    `<li><div><a href="#${q.id}">${escape(q.name)}</a>${q.started ? `<time>${day(q.started, ko)}</time>` : ""}
     </div><span>${marked.parseInline(q.answer)}</span></li>`).join("")}</ol>`;
}

function record(q, ko, final = false) {
  const rows = final ? q.newRuns : [...q.newRuns, ...q.runs.filter(r => !q.newRuns.includes(r))];
  if (!rows.length && q.state === "Answered" && !q.runs.length) {
    return final ? `<p><a href="#${q.id}">${q.n}. ${escape(q.name)}</a> · ${ko ? "위 결과 참고" : "See the evidence above."}</p>` : "";
  }
  if (!rows.length && final && q.runs.length) {
    return `<details class="runs"><summary>${q.n}. ${escape(q.name)} <small>· ${ko ? "기존 데이터 사용" : "Reused data"}</small></summary>
      <a href="#${q.id}">${ko ? `질문 ${q.n}의 실험 보기` : `See the runs behind question ${q.n}`}</a> · ${ko ? "추가 실행 없음" : "No additional runs."}</details>`;
  }
  const seconds = rows.reduce((sum, r) => sum + r.seconds, 0);
  const title = final ? `${q.n}. ${escape(q.name)}` : ko ? "이 질문에 사용한 실험" : "Runs behind this question";
  const summary = rows.length
    ? ko ? `${rows.length}회 · ${seconds.toFixed(2)}초` : `${rows.length} run${rows.length === 1 ? "" : "s"} · ${seconds.toFixed(2)} s`
    : ko ? "예정" : "Planned";
  const columns = ko ? ["실험 조건", "시작 시각 (UTC)", "소요 시간(초)", "그림"] : ["Setup", "Start (UTC)", "Seconds", "Figures"];
  const table = rows.length ? `<div class="record-scroll"><table>
    <thead><tr>${columns.map(c => `<th scope="col">${c}</th>`).join("")}</tr></thead>
    <tbody>${rows.map(r => `<tr><td>${escape(r.name)}</td><td>${escape(r.start.slice(5,19).replace("T"," "))}</td>
      <td>${r.seconds.toFixed(3)}</td><td>${r.figures.map(f => `<a href="#fig-${f}">${f}</a>`).join(", ")}</td></tr>`).join("")}</tbody></table></div>`
    : ko ? "첫 실험을 마치면 여기에 기록이 표시됩니다." : "The first recorded run will appear here.";
  return `<details class="runs"><summary>${title} <small>· ${summary}</small></summary>${table}</details>`;
}

function includeGraphics(post, html) {
  return html.replace(/<!-- graphic: ([a-z0-9-]+) -->/g,
    (_, name) => read(join(dirname(post.srcPath), post.slug, name + ".html")));
}

// An experiment may add an interactive view alongside its run-based figures.
function measuredFigures(post) {
  const folder = join(dirname(post.srcPath), post.slug);
  const js = join(folder, post.layout === "essay" ? "figures.js" : "explorer.js");
  if (!existsSync(js)) return "";
  const data = JSON.stringify(JSON.parse(read(join(folder, "figures.json")))).replaceAll("<", "\\u003c");
  return `<script>((measurements) => {\n${read(js)}\n})(${data});</script>`;
}

function experimentEdition(post, files, ko) {
  const { sections, questions } = sectionsFor(post.markdownContent, files.data.records, ko);
  const isGuide = !post.listed && post.markdownContent.includes('class="guide"');
  const complete = questions.length && questions.every(q => q.state === "Answered");
  if (post.takeaway && !complete) throw new Error("Finish open questions before adding a takeaway.");
  if (post.listed && /class="(sample-|guide)/.test(post.markdownContent)) {
    throw new Error("Remove template prompts before publishing.");
  }
  const date = post.date.toISOString().slice(0,10);
  const takeaway = escape(post.takeaway || "");
  const contents = [];
  let body = "";
  for (const s of sections) {
    if (s.name === "Cover") { body += s.html; continue; }
    if (s.id === "experiments") {
      contents.push({name:ko ? "질문" : "Questions",id:"questions"});
      body += questionMap(questions, ko);
    }
    if (s.id === "related-work" && (takeaway || isGuide)) {
      const name = ko ? "핵심 결과" : "Takeaways";
      contents.push({name,id:"takeaways"});
      const note = ko ? "[모든 질문에 답한 뒤 문서 상단의 takeaway 항목에 결론을 한 번만 적습니다.]"
        : "[Leave this empty until the last question is answered. Set the takeaway once in the front matter.]";
      body += `<h2 id="takeaways">${name}</h2><p>${takeaway || note}</p>`;
    }
    contents.push(s);
    if (s.state) {
      s.status = ko ? (s.state === "Answered" ? "완료" : "진행 중") : s.state;
      body += `<h3 id="${s.id}"><small>${ko ? "질문" : "Question"} ${s.n} · ${s.status}</small>${escape(s.name)}</h3>${s.html}${record(s, ko)}`;
    } else {
      body += `<h2 id="${s.id}">${escape(s.name)}</h2>${s.html}`;
      if (s.id === "setup" && files.links) body += `<p class="exp-links"><a href="#files">${files.data.lean_sha256 ? (ko ? "코드, 데이터, 증명" : "Code, data and proof") : (ko ? "코드와 데이터" : "Code and data")}</a></p>`;
    }
  }
  body = includeGraphics(post, body.replace("<!-- compare: bf16-order -->", () => comparePaths(files.data, ko)));
  const recordTitle = ko ? "실험 기록" : "Experiment record";
  contents.push({name:recordTitle,id:"record"}, {name:ko ? "인용" : "Citation",id:"citation"});
  const toc = contents.map(s => `<a href="#${s.id}"${s.state ? ' class="sub"' : ""}>${s.state ?
    `<span aria-label="${s.status}">${s.state === "Answered" ? "●" : "○"}</span> ${s.n}. ` : ""}${escape(s.name)}</a>`).join("");
  const nav = ko ? "목차" : "Contents";
  const html = `<div class="exp-edition" lang="${ko ? "ko" : "en"}">
    <h1 class="post-title">${escape(post.title)}</h1>
    ${post.subtitle ? `<p class="exp-subtitle">${escape(post.subtitle)}</p>` : ""}
    <div class="post-meta">${ko ? "Hyogon Ryu" : "By Hyogon Ryu"} · <time datetime="${date}">${day(date, ko)}</time>${post.listed ? "" : ko ? " · 초안" : " · Draft"}</div>
    ${isGuide ? `<p class="exp-links"><a download="${ko ? "tech.ko.md" : "tech.md"}" href="data:text/markdown;base64,${Buffer.from(read(post.srcPath)).toString("base64")}">${ko ? "한국어 마크다운 템플릿 받기" : "Download the Markdown template"}</a></p>` : ""}
    ${takeaway ? `<p class="standfirst">${takeaway}</p>` : ""}
    <div class="exp-layout">
      <aside aria-label="${nav}"><strong>${nav}</strong>${toc}</aside>
      <div class="post-content">
        ${body}
        <h2 id="record">${recordTitle}</h2>
        ${questions.map(q => record(q, ko, true)).join("")}
      </div>
    </div>
  </div>`;
  // All interactive controls and links must resolve to the same experiment in either language.
  const shape = JSON.stringify([sections.map(s => [s.id, s.state, s.figures]), Boolean(takeaway), Boolean(post.subtitle),
    [...body.matchAll(/\b(?:id|value|href)="([^"]+)"|<details\b/g)].map(m => m[0].replace(/(\.html|\/)\?lang=ko(?=#|")/, "$1"))]);
  return { html, shape };
}

function bilingual(en, ko) {
  return `<span data-en="${escape(en)}" data-ko="${escape(ko)}">${escape(en)}</span>`;
}

function experimentAppendix(post, files, title, permalink) {
  const {data, links} = files;
  const date = post.date.toISOString().slice(0,10);
  const duration = data.records.reduce((sum, r) => sum + r.seconds, 0).toFixed(2);
  const citation = `@misc{ryu${date.slice(0,4)}${post.slug.replace(/[^a-z0-9]/gi, "")},
  title = {${title}},
  author = {Ryu, Hyogon},
  year = {${date.slice(0,4)}},
  howpublished = {Blog post},
  url = {${permalink}}
}`;
  const count = bilingual(`${data.records.length} runs · ${duration} s elapsed`, `총 ${data.records.length}회 · ${duration}초`);
  return `<div class="post-content exp-end">
      ${data.records.length || links ? `<p id="files" class="exp-links">${count}${links ? " · " + links : ""}</p>` : ""}
      <h2 id="citation">${bilingual("Citation", "인용")}</h2>
      ${post.listed ? "" : `<small>${bilingual("Draft citation. The permalink is reserved for publication.", "초안의 인용 정보입니다. 고유 주소는 발행 후에 사용할 수 있습니다.")}</small>`}
      <pre><code>${citation}</code></pre>
      <a href="#top">${bilingual("Back to top", "맨 위로")} ↑</a>
    </div>`;
}

hljs.registerLanguage("python", python);
class EssayRenderer extends Renderer {
  code(token) {
    if (token.lang !== "python") return super.code(token);
    const { value } = hljs.highlight(token.text, { language: "python" });
    return `<pre><code class="language-python">${value}</code></pre>\n`;
  }
}

// Essays use continuous prose. All languages share the same plotted data.
function essayEdition(post, _files, ko) {
  const date = post.date.toISOString().slice(0, 10);
  const body = includeGraphics(post, marked.parse(post.markdownContent, { renderer: new EssayRenderer() }));
  const html = `<div class="exp-edition" lang="${ko ? "ko" : "en"}">
    <h1 class="post-title">${escape(post.title)}</h1>
    ${post.subtitle ? `<p class="exp-subtitle">${escape(post.subtitle)}</p>` : ""}
    <div class="post-meta">${ko ? "Hyogon Ryu" : "By Hyogon Ryu"} · <time datetime="${date}">${day(date, ko)}</time>${post.listed ? "" : ko ? " · 초안" : " · Draft"}</div>
    <div class="post-content">${body}</div>
  </div>`;
  // The language switch preserves the current paragraph or figure by index.
  const shape = JSON.stringify([...html.matchAll(/<(?:h[123]|p|figure|pre|ul|details)\b|\b(?:id|value|href)="[^"]+"/g)]
    .map(m => m[0].replace(/(\.html|\/)\?lang=ko(?=#|")/, "$1")));
  return { html, shape };
}

function languageToolbar(ko) {
  return `<div class="exp-toolbar">
      <a class="post-back" href="/posts/">← ${bilingual("All writing", "전체 글")}</a>
      ${ko ? `<div class="exp-language" hidden role="group" aria-label="Language" lang="en">
        <button type="button" data-lang="en" aria-pressed="true">English</button>
        <span aria-hidden="true">/</span>
        <button type="button" data-lang="ko" aria-pressed="false">Korean</button>
      </div>` : ""}
    </div>`;
}

// A permanent resource in Experiments, separate from dated results or unpublished drafts.
export function buildExperimentTemplate(renderLayout, write) {
  const data = JSON.parse(read(new URL("../_posts/tech/rounding/results.json", import.meta.url)));
  const dir = templatePath.slice(1);
  for (const [name, content] of Object.entries(templateFiles(data))) write(dir + name, content);
  const body = `<article class="post-article experiment figure-guide" id="top">
    ${languageToolbar(true)}
    ${templateEdition(data,false)}
    <template id="translation-source">${templateEdition(data,true)}</template>
  </article>
  <script>(()=>{\n${behavior}\n${templateJS}\n})();</script>`;
  write(dir+"index.html",renderLayout(body,{
    title:templateTitle, isPost:true, permalink:site.canonical+templatePath,
    ogDescription:"The homepage link blue, two editable figures and bilingual Markdown templates for experiment notes.",
    extraHead:`<script>document.documentElement.classList.add("post-page")</script>
    <style>${guideCSS}${compareCSS}${templateCSS}</style>`
  }));
}

export function techPage(post, renderLayout) {
  const essay = post.layout === "essay";
  const edition = essay ? essayEdition : experimentEdition;
  const files = essay ? {} : experimentFiles(post);
  const { draw } = files;
  const en = edition(post, files, false);
  const translation = post.srcPath.replace(/\.md$/, ".ko.md");
  let ko;
  if (existsSync(translation)) {
    const {data: meta, content} = matter(read(translation));
    if (meta.layout !== post.layout + "-translation" || !meta.title) throw new Error("Invalid translation " + translation);
    ko = edition({...post, srcPath:translation, title:meta.title, subtitle:meta.subtitle, takeaway:meta.takeaway, markdownContent:content}, files, true);
    if (ko.shape !== en.shape) throw new Error("Check sections, controls, details and links in " + translation);
  }
  const title = escape(post.title);
  const permalink = site.canonical + post.url;
  const figureCss = join(dirname(post.srcPath), post.slug, "figures.css");
  const figureStyle = (en.html.includes('class="paper-figure"') ? chartCss : "") +
    (en.html.includes('class="flow-compare"') ? compareCSS : "") +
    (existsSync(figureCss) ? read(figureCss) : "");
  const inner = `<article class="post-article ${post.layout}" id="top">
    ${languageToolbar(ko)}
    ${draw ? "<noscript>Enable JavaScript to explore the interactive figures. You can also download the code and data from the experiment record.</noscript>" : ""}
    ${en.html}
    ${ko ? `<template id="translation-source">${ko.html}</template>` : ""}
    ${essay ? "" : experimentAppendix(post, files, title, permalink)}
  </article>
  <script>(()=>{\n${behavior}\n})();</script>
  ${measuredFigures(post)}
  ${draw ? `<script>(()=>{ const src = document.querySelector('a[download="results.json"]');
    const experiment = src ? JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(src.href.split(",")[1]), c=>c.charCodeAt(0)))) : {records: []};\n${draw}\n})();</script>` : ""}`;
  return renderLayout(inner, { title, isPost:true, permalink, ogDescription:escape(post.takeaway || post.subtitle || post.title),
    extraHead: `<script>document.documentElement.classList.add("post-page")</script>
    ${post.listed ? "" : '<meta name="robots" content="noindex">'}<style>${essay ? guideCSS : css}${figureStyle}</style>` });
}

// Reuse the published layout and inline its styles for a self-contained local file.
export function previewTechPost(path, renderLayout) {
  const { data, content } = matter(read(path));
  if (!["experiment", "essay"].includes(data.layout)) throw new Error("Preview an experiment or an essay.");
  const date = new Date(data.date);
  const slug = basename(path, ".md").replace(/^\d{4}-\d{2}-\d{2}-/, "");
  const url = "/" + data.categories.join("/") + "/" + date.toISOString().slice(0,10).replaceAll("-", "/") + "/" + slug + ".html";
  return techPage({...data, date, srcPath:resolve(path), markdownContent:content, listed:false, slug, url}, renderLayout)
    .replace(/<link rel="stylesheet" href="\/(assets\/css\/[\w-]+\.css)[^"]*">/g,
      (_, file) => `<style>${read(new URL("../" + file, import.meta.url))}</style>`)
    .replace(/<link rel="(?:stylesheet|icon)"[^>]*>/g, "")
    .replace(/<script src="[^"]*"[^>]*><\/script>|<script>mermaid\.initialize.*?<\/script>/g,"")
    .replaceAll('href="/', 'href="' + site.canonical + '/');
}
