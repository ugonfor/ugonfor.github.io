import { existsSync, readFileSync } from "node:fs";
import { basename, dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { articleScript, articleStyle, questionEdition } from "./experiment/article.mjs";
import { plannedRuns } from "./experiment/record.mjs";
import { projectZip } from "./experiment/archive.mjs";
import { marked, Renderer } from "marked";
import hljs from "highlight.js/lib/core";
import python from "highlight.js/lib/languages/python";
import matter from "gray-matter";
import { site, articleNav } from "../scripts/site-config.mjs";
import { paletteCSS, compareCSS, comparePaths, paletteDots, templatePath, templateTitle, buildGuide,
  templateCSS, templateJS, labCSS } from "./figure-design.mjs";
import {labHost} from "./figures/lab/build.mjs";

const read = path => readFileSync(path, "utf8");
const techCSS = read(new URL("./tech.css", import.meta.url));
const css = paletteCSS + techCSS;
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
  const blueprint = optional("plan.json");
  const plan = blueprint ? JSON.parse(blueprint) : null;
  if (!plan && post.markdownContent.includes("<!-- chart -->")) {
    throw new Error("A question-based chart needs <slug>/plan.json beside the manuscripts.");
  }
  const guide = dir === fileURLToPath(new URL("./tech",import.meta.url));
  const example = dir === fileURLToPath(new URL("./offset-study",import.meta.url));
  // A draft can carry its full research archive in a stand-alone offline preview.
  const bundle = post.listed === false && post.reproduction === true
    ? readFileSync(join(dir, "reproduction.zip")) : null;
  const data = results ? JSON.parse(results) : { records: [] };
  if (!Array.isArray(data.records)) throw new Error("Expected a records array in results.json.");
  if (data.code_sha256 && createHash("sha256").update(code).digest("hex") !== data.code_sha256) {
    throw new Error("The source has changed since the recorded run. Regenerate results.json.");
  }
  if (data.lean_sha256 && createHash("sha256").update(lean).digest("hex") !== data.lean_sha256) {
    throw new Error("The Lean proof has changed since it was checked. Recheck it and regenerate results.json.");
  }
  if (plan) data.records = plannedRuns(plan,data,post.listed);
  const download = (file, content, label) => content
    ? `<a download="${file}" href="data:application/octet-stream;base64,${Buffer.from(content).toString("base64")}">${label}</a>` : "";
  return {
    data, plan, guide, example, code, draw: optional("figures.js"),
    links: [
      download("plan.json", blueprint, bilingual("Plan", "실험 설계")),
      download("run.py", code, bilingual("Code", "코드")),
      download("results.json", results, bilingual("Data", "데이터")),
      download("GradientAngle.lean", lean, bilingual("Lean proof", "Lean 증명")),
      post.archiveUrl
        ? `<a download="${post.slug}-reproduction.zip" href="${post.archiveUrl}">${bilingual("Reproduction archive", "전체 재현 자료")}</a>`
        : download(post.slug + "-reproduction.zip", bundle, bilingual("Reproduction archive", "전체 재현 자료")),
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
    s.started = s.newRuns.map(r => r.date || r.start).sort()[0];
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
    <tbody>${rows.map(r => `<tr><td>${escape(ko && r.name_ko ? r.name_ko : r.name)}</td><td>${escape(r.start.slice(5,19).replace("T"," "))}</td>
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
  if(files.plan) return questionEdition(post,files,ko,{sectionsFor,questionMap,includeGraphics,escape,day,canonical:site.canonical});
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
  return { html, shape, questions };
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
  const count = Number.isSafeInteger(data.total_fits)
    ? bilingual(`${data.records.length} phases · ${data.total_fits.toLocaleString("en-US")} fits · ${duration} s combined`,
        `${data.records.length}단계 · 학습 ${data.total_fits.toLocaleString("ko-KR")}회 · 단계별 시간 합계 ${duration}초`)
    : bilingual(`${data.records.length} runs · ${duration} s elapsed`, `총 ${data.records.length}회 · ${duration}초`);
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

// Link corresponding sections of the filled example and the blank outline.
// Keep these editing controls outside both downloadable Markdown sources.
function guideEssay(body, variant, ko) {
  const t = (en,kr) => ko ? kr : en;
  const query = t("", "?lang=ko");
  const example = variant==="precision-example";
  const other = (example?"essay-draft.html":"essay.html")+query;
  const label = example?t("Writing prompt","작성 틀"):t("Worked example","예시 글");
  const jump = example?t("View the outline","작성 틀 보기"):t("Read the example","예시 글 읽기");
  // Keep image URLs portable in the Markdown and local on the rendered page.
  const content = body
    .replace(/<picture>.*?lab-(paris|cohort)\.[\s\S]*?<\/picture>/g,(picture,kind)=>labHost(kind,picture))
    .replaceAll(site.canonical+templatePath,templatePath)
    .replaceAll(site.canonical+"/assets/files/precision/","/assets/files/precision/")
    .replace(/<(h[23]) id="([\w-]+)">([^<]+)<\/\1>/g, (_,heading,id,title)=>
      `<${heading} class="guide-section" id="${id}"><span>${title}</span><a href="${other}#${id}" aria-label="${label} · ${title}">${label} →</a></${heading}>`);
  return `<nav class="essay-files" aria-label="${t("Essay templates","기술 글 템플릿")}">
      <a href="/experiments/template/${query}">← ${t("Templates","템플릿")}</a>
      <a href="${other}">${jump}</a>
      <span>${t("Markdown","원고")} <a href="${variant}.md" download>English ↓</a> <a href="${variant}.ko.md" download>한국어 ↓</a></span>
    </nav>
    <p class="essay-source">${example
      ? t(`A worked example based on <a href="/tech/2026/12/19/illusion-of-precision.html#gradients">The Illusion of Precision</a>. Each heading links to the corresponding writing prompt.`,
        `<a href="/tech/2026/12/19/illusion-of-precision.html?lang=ko#gradients">정밀도라는 착각</a>의 한 대목으로 쓴 예시다. 각 절의 ‘작성 틀’을 누르면 그 자리에 무엇을 쓸지 볼 수 있다.`)
      : t("Start with the decision your reader faces. Each section links to the same passage in the example. Omit sections that do not serve your question.",
          "독자가 내려야 할 판단에서 시작한다. 각 절에서 같은 자리의 예시를 볼 수 있다. 질문에 필요 없는 절은 덜어낸다.")}</p>
    ${content}
    <p class="companion"><a href="${other}">${jump}</a> <a href="post.html${query}">${t("Experiment record","실험 기록 템플릿")}</a> <a href="#top">${t("Back to top","맨 위로")} ↑</a></p>`;
}

// Essays use continuous prose. All languages share the same plotted data.
function essayEdition(post, _files, ko) {
  const date = post.date.toISOString().slice(0, 10);
  const titleGraphic = join(dirname(post.srcPath), post.slug, "title.html");
  const body = includeGraphics(post, marked.parse(post.markdownContent, { renderer: new EssayRenderer() }));
  const html = `<div class="exp-edition" lang="${ko ? "ko" : "en"}">
    <h1 class="post-title">${escape(post.title)}</h1>
    ${post.subtitle ? `<p class="exp-subtitle">${escape(post.subtitle)}</p>` : ""}
    ${post.templateVariant ? "" : `<div class="post-meta">${ko ? "Hyogon Ryu" : "By Hyogon Ryu"} · <time datetime="${date}">${day(date, ko)}</time>${post.listed ? "" : ko ? " · 초안" : " · Draft"}</div>`}
    ${existsSync(titleGraphic) ? read(titleGraphic) : ""}
    <div class="post-content">${post.templateVariant ? guideEssay(body,post.templateVariant,ko) : body}</div>
  </div>`;
  // The language switch preserves the current paragraph or figure by index.
  const shape = JSON.stringify([...html.matchAll(/<(?:h[123]|p|figure|pre|ul|details)\b|\b(?:id|value|href)="[^"]+"/g)]
    .map(m => m[0].replace(/(\.html|\/)\?lang=ko(?=#|")/, "$1")));
  return { html, shape };
}

function languageToolbar(ko) {
  return `<div class="exp-toolbar">
      ${articleNav}
      ${ko ? `<div class="exp-language" hidden role="group" aria-label="Language" lang="en">
        <button type="button" data-lang="en" aria-pressed="true">English</button>
        <span aria-hidden="true">/</span>
        <button type="button" data-lang="ko" aria-pressed="false">Korean</button>
      </div>` : ""}
    </div>`;
}

function notebookToolLinks(tools, ko) {
  if (!tools.length) return "";
  const language = ko ? 1 : 0;
  const rows = tools.map(({route, label, detail, digest}) => `<li class="post-list-item">
    <a class="post-list-link" data-notebook-tool="${digest}" href="./${route}" rel="noreferrer">
      <span class="post-list-link-title">${escape(label[language])}</span>
      <span class="post-list-date">${escape(detail[language])}</span>
    </a>
  </li>`).join("");
  return `<h2>${ko ? "도구" : "Tools"}</h2><ul class="post-list">${rows}</ul>`;
}

function experimentIndex(entries, ko, tools) {
  const lang = ko ? "?lang=ko" : "";
  const group = (complete, heading, empty) => {
    const rows = entries.filter(item => item.complete === complete).map(item => {
      const { title, koTitle, url, date, answered, total } = item;
      const href = url + (koTitle ? lang : "");
      const progress = complete
        ? (ko ? `질문 ${total}개` : `${total} question${total === 1 ? "" : "s"}`)
        : (ko ? `질문 ${total}개 중 ${answered}개 완료` : `${answered} of ${total} answered`);
      return `<li class="post-list-item">
        <a class="post-list-link" href="${href}">
          <span class="post-list-link-title">${escape(ko && koTitle || title)}</span>
          <span class="post-list-date">${progress} · <time datetime="${date}">${date.replaceAll("-", ".")}</time></span>
        </a>
      </li>`;
    });
    return `<h2>${heading}</h2>${rows.length ? `<ul class="post-list">${rows.join("")}</ul>` : `<p class="post-list-empty">${empty}</p>`}`;
  };
  return `<div class="exp-edition" lang="${ko ? "ko" : "en"}">
    <h1 class="post-title">${ko ? "실험 노트" : "Experiments"}</h1>
    <p class="post-meta">${ko ? "이 목록은 주소를 아는 누구나 볼 수 있습니다." : "Unlisted · Anyone with the link can read these notes."}</p>
    ${notebookToolLinks(tools, ko)}
    ${group(false, ko ? "진행 중" : "In progress", ko ? "진행 중인 실험이 없습니다." : "No experiments in progress.")}
    ${group(true, ko ? "완료" : "Completed", ko ? "완료한 실험이 없습니다." : "No completed experiments.")}
    <h2>${ko ? "템플릿" : "Templates"}</h2>
    <ul class="post-list">
      <li class="post-list-item"><a class="post-list-link" href="${templatePath}post.html${lang}">
        <span class="post-list-link-title">${ko ? "실험 글 템플릿" : "Experiment Template"}</span>
        <span class="post-list-date">Markdown</span></a></li>
      <li class="post-list-item"><a class="post-list-link" href="${templatePath}${lang}">
        <span class="post-list-link-title">${ko ? "그림 템플릿과 색상표" : "Figures &amp; Palette"}</span>
        ${paletteDots}</a></li>
    </ul>
  </div>`;
}

// Only the index lists notes. A shared note must not link back to the index.
export function buildExperiments(posts, renderLayout, write, indexPath, tools = []) {
  const paths = new Set([templatePath]);
  const entries = posts.map(post => {
    const url = `/experiments/${post.slug}/`;
    if (paths.has(url) || !/^[a-z0-9][a-z0-9_-]*$/.test(post.slug)) {
      throw new Error("Reserved, duplicate or invalid experiment slug: " + post.slug);
    }
    paths.add(url);
    // Keep the full archive out of the network payload until the reader requests it.
    const archiveUrl = post.listed && post.reproduction ? url + post.slug + "-reproduction.zip" : null;
    if (archiveUrl) {
      const file = join(dirname(post.srcPath), post.slug, "reproduction.zip");
      write(archiveUrl.slice(1), readFileSync(file));
    }
    const { html, questions, koTitle } = renderTechPage({...post, url, archiveUrl}, renderLayout);
    write(url.slice(1) + "index.html", html);
    // Existing citations include language queries and deep links into either edition.
    if (post.keepDatedUrl) write(post.url.slice(1), techPage(post, renderLayout));
    const answered = questions.filter(q => q.state === "Answered").length;
    return { url, title:post.title, koTitle, date:(post.updated || post.date).toISOString().slice(0,10),
      answered, total:questions.length, complete:questions.length > 0 && answered === questions.length };
  });
  buildExperimentTemplate(renderLayout, write);
  // Missing configuration must never result in a discoverable default directory.
  if (!indexPath) return;
  for (const {route, html} of tools) {
    write(indexPath.slice(1) + route + "index.html", html);
  }
  entries.sort((a,b) => b.date.localeCompare(a.date));
  const body = `<article class="post-article experiment notebook" id="top">
    ${languageToolbar(true)}
    ${experimentIndex(entries, false, tools)}
    <template id="translation-source">${experimentIndex(entries, true, tools)}</template>
  </article>
  <script>(()=>{\n${behavior}\n})();</script>`;
  write(indexPath.slice(1) + "index.html", renderLayout(body, {
    title:"Experiments", isPost:true, unlisted:true, permalink:site.canonical + indexPath,
    ogDescription:"Research notes, experiment records and templates.",
    extraHead:`<script>document.documentElement.classList.add("post-page")</script>
    <style>${css}
      .notebook h2 { font-size:1.15em; margin:1.65em 0 .25em; }
      .notebook .palette-dots { display:flex; gap:5px; }
      .notebook .palette-dots i { width:12px; height:12px; border-radius:50%; }
      @media (max-width:680px) {
        .notebook .post-list-date { order:0; width:auto; }
        .notebook .post-list-link-title { min-width:fit-content; }
      }
    </style>`,
  }));
}

// A permanent resource in Experiments, separate from dated results or unpublished drafts.
export function buildExperimentTemplate(renderLayout, write) {
  const data = JSON.parse(read(new URL("../_posts/tech/rounding/results.json", import.meta.url)));
  const dir = templatePath.slice(1);
  for (const [name,page] of [["tech","post.html"],["offset-study","experiment.html"]]) {
    const draft=readDraft(fileURLToPath(new URL("./"+name+".md", import.meta.url)));
    write(dir+page, techPage({...draft,url:templatePath+page},renderLayout));
    write(dir+(name==="tech"?"template":"offset-study")+".zip",projectZip(name==="tech"));
  }
  for (const [variant, page] of [["precision-example","essay.html"], ["essay","essay-draft.html"]]) {
    const source = readDraft(fileURLToPath(new URL("./"+variant+".md", import.meta.url)));
    write(dir+page,techPage({...source,templateVariant:variant,url:templatePath+page},renderLayout));
  }
  const guide = buildGuide(data);
  for (const [name, content] of Object.entries(guide.files)) write(dir + name, content);
  const body = `<article class="post-article experiment figure-guide" id="top">
    ${languageToolbar(true)}
    ${guide.en}
    <template id="translation-source">${guide.ko}</template>
  </article>
  <script>(()=>{\n${behavior}\n${templateJS}\n})();</script>`;
  write(dir+"index.html",renderLayout(body,{
    title:templateTitle, isPost:true, unlisted:true, permalink:site.canonical+templatePath,
    ogDescription:"A worked example from The Illusion of Precision, bilingual essay and experiment templates, and six editable figures.",
    extraHead:`<script>document.documentElement.classList.add("post-page")</script>
    <script src="lab.js" defer></script>
    <style>${css}${compareCSS}${templateCSS}</style>`
  }));
}

export function techPage(post, renderLayout) {
  return renderTechPage(post, renderLayout).html;
}

function renderTechPage(post, renderLayout) {
  const essay = post.layout === "essay";
  const edition = essay ? essayEdition : experimentEdition;
  const files = essay ? {} : experimentFiles(post);
  const { draw, plan } = files;
  const en = edition(post, files, false);
  const translation = post.srcPath.replace(/\.md$/, ".ko.md");
  let ko, koTitle;
  if (existsSync(translation)) {
    const {data: meta, content} = matter(read(translation));
    if (meta.layout !== post.layout + "-translation" || !meta.title) throw new Error("Invalid translation " + translation);
    koTitle = meta.title;
    ko = edition({...post, srcPath:translation, title:meta.title, subtitle:meta.subtitle, takeaway:meta.takeaway, markdownContent:content}, files, true);
    if (ko.shape !== en.shape) throw new Error("Check sections, controls, details and links in " + translation);
  }
  const title = escape(post.title);
  const permalink = site.canonical + post.url;
  const figureCss = join(dirname(post.srcPath), post.slug, "figures.css");
  const figureStyle = (plan ? articleStyle : "") + (post.templateVariant ? read(new URL("./essay-guide.css", import.meta.url)) : "") +
    (en.html.includes('class="paper-figure"') ? chartCss : "") +
    (en.html.includes('class="flow-compare"') ? compareCSS : "") +
    (existsSync(figureCss) ? read(figureCss) : "");
  const inner = `<article class="post-article ${post.layout}${plan?" question-paper":""}" id="top">
    ${languageToolbar(ko)}
    ${draw ? "<noscript>Enable JavaScript to explore the interactive figures. You can also download the code and data from the experiment record.</noscript>" : ""}
    ${en.html}
    ${ko ? `<template id="translation-source">${ko.html}</template>` : ""}
    ${essay || plan ? "" : experimentAppendix(post, files, title, permalink)}
  </article>
  <script>(()=>{\n${behavior}${plan?"\n"+articleScript:""}\n})();</script>
  ${measuredFigures(post)}
  ${draw ? `<script>(()=>{ const src = document.querySelector('a[download="results.json"]');
    const experiment = src ? JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(src.href.split(",")[1]), c=>c.charCodeAt(0)))) : {records: []};\n${draw}\n})();</script>` : ""}`;
  const image = post.shareImage;
  const html = renderLayout(inner, { title, isPost:true, unlisted:!essay || !post.listed, permalink,
    ogImage:image?.path, ogWidth:image?.width, ogHeight:image?.height, ogAlt:escape(image?.alt || ""),
    ogDescription:escape(post.takeaway || post.subtitle || post.title),
    extraHead: `<script>document.documentElement.classList.add("post-page")</script>
    ${post.templateVariant==="precision-example"?'<script src="lab.js" defer></script>\n    ':""}<style>${css}${figureStyle}${post.templateVariant==="precision-example"?labCSS:""}</style>` });
  return { html, questions:en.questions, koTitle };
}

export function readDraft(path) {
  const { data, content } = matter(read(path));
  if (!["experiment", "essay"].includes(data.layout)) throw new Error("Preview an experiment or an essay.");
  const date = new Date(data.date);
  const slug = basename(path, ".md").replace(/^\d{4}-\d{2}-\d{2}-/, "");
  const url = data.layout === "experiment" ? `/experiments/${slug}/` : "/" + data.categories.join("/") + "/" + date.toISOString().slice(0,10).replaceAll("-", "/") + "/" + slug + ".html";
  return {...data, date, srcPath:resolve(path), markdownContent:content, listed:false, slug, url};
}

// Reuse the published layout and inline its styles for a self-contained local file.
export function previewTechPost(path, renderLayout) {
  return techPage(readDraft(path), renderLayout)
    .replace(/<link rel="stylesheet" href="\/(assets\/css\/[\w-]+\.css)[^"]*">/g,
      (_, file) => `<style>${read(new URL("../" + file, import.meta.url))}</style>`)
    .replace(/<link rel="(?:stylesheet|icon)"[^>]*>/g, "")
    .replace(/<script src="[^"]*"[^>]*><\/script>|<script>mermaid\.initialize.*?<\/script>/g,"")
    .replaceAll('href="/', 'href="' + site.canonical + '/');
}
