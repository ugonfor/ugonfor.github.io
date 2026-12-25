// The page, downloadable files, SVGs and Canvas traces all use these three inks.
import { readFileSync } from "node:fs";
import { buildTools } from "./figures/build.mjs";
const read = name => readFileSync(new URL(name, import.meta.url), "utf8");
// Match the homepage link color, including in standalone downloads.
const siteBlue = read("../assets/css/custom-theme.css").match(/--link:\s*(#[0-9a-f]{6})\s*;/i)?.[1];
if (!siteBlue) throw new Error("Missing site link color in custom-theme.css");
const colors = [
  { key:"ink", hex:"#131215", en:"Ink", ko:"먹색", use:"Text and reference", role:"본문과 기준선" },
  { key:"gray", hex:"#CBCBCC", en:"Gray", ko:"회색", use:"Supporting data", role:"보조 데이터" },
  { key:"accent", hex:siteBlue, en:"Site Blue", ko:"사이트 블루", use:"Change or focus", role:"달라진 값과 연산" },
];
const renderPalette = (accent, note) => `/* ugonfor.kr · experiment figures on white
   ${note} */
:root {
${colors.map(c => '  --fig-' + c.key + ': ' + (c.key === 'accent' ? accent : c.hex) + ';').join('\n')}
  --fig-muted: color-mix(in srgb, var(--fig-ink) 72%, white);
  --fig-axis: color-mix(in srgb, var(--fig-ink) 45%, white);
  --fig-rule: var(--fig-gray);
  --fig-grid: color-mix(in srgb, var(--fig-ink) 11%, white);
  --fig-panel: color-mix(in srgb, var(--fig-ink) 4%, white);
  --fig-accent-wash: color-mix(in srgb, var(--fig-accent) 8%, white);
}
`;
export const paletteCSS = renderPalette(siteBlue, "Ink, ink at 22% on white, and the homepage link blue.");
export const compareCSS = read("compare.css");
export const templatePath = "/experiments/template/";
export const paletteDots = '<span class="palette-dots" aria-hidden="true">' +
  colors.map(c => `<i style="background:${c.hex}"></i>`).join("") + '</span>';

function paletteSVG(ko) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="200" viewBox="0 0 780 200" role="img" aria-labelledby="title desc">
<title id="title">ugonfor.kr · ${ko?"실험 색상표":"Experiment palette"}</title>
<desc id="desc">${colors.map(c=>(ko?c.ko:c.en)+" "+c.hex+" — "+(ko?c.role:c.use)).join(". ")}</desc>
<rect width="780" height="200" fill="white"/>
${colors.map((c,i)=>`<g transform="translate(${260*i} 0)" font-family="system-ui, sans-serif" fill="${colors[0].hex}">
<rect width="260" height="100" fill="${c.hex}"/>
<text x="18" y="135" font-size="20" font-weight="600">${ko?c.ko:c.en}</text>
<text x="239" y="135" font-family="monospace" font-size="18" text-anchor="end">${c.hex}</text>
<text x="18" y="170" font-size="17">${ko?c.role:c.use}</text>
</g>`).join("\n")}
</svg>\n`;
}

// The intermediate scores are exact for this two-token example. Losses come from the recorded run.
export function comparePaths(data, ko) {
  const row = data.records.find(r=>r.key==="toy").table.find(r=>r.delta===1/32);
  const i = row.c.indexOf(16);
  const [a,b] = row.stored[i];
  if (a!==b || b!==16) throw new Error("Check the BF16 comparison against the toy replay.");
  const center = ko ? "최댓값 빼기" : "Subtract max";
  const cast = ko ? "BF16 저장" : "Store in BF16";
  const lane = (first, last, name, loss, kind) => `
  <div class="flow-lane">
    <div class="flow-step${first[0]===cast?' flow-write':''}"><span>${first[0]}</span><b>${first[1]}</b></div>
    <div class="flow-step${last[0]===cast?' flow-write':''}"><span>${last[0]}</span><b>${last[1]}</b></div>
    <div class="flow-out ${kind}"><span>${name}</span><strong>${loss.toFixed(6)}</strong></div>
  </div>`;
  return `<div class="flow-compare">
  <div class="flow-start"><span>${ko?'입력 로짓':'Input logits'}</span> <b>(16.03125, 16)</b></div>
  <div class="flow-lanes">${lane([center,"(0, −1/32)"],[cast,"(0, −1/32)"],ko?"최댓값 먼저":"Center first",row.centered[i],"ref")}${lane([cast,`(${a}, ${b})`],[center,"(0, 0)"],ko?"저장 먼저":"Cast first",row.raw[i],"changed")}
  </div>
  <div class="flow-unit">${ko?"첫 토큰이 정답일 때의 교차 엔트로피 (nat)":"Cross-entropy in nats · first token is correct"}</div>
</div>`;
}

// A paired dot plot shares a loss axis. An open diamond around the dot shows an exact tie.
function pairedPlot(data, ko) {
  const run = data.records.find(r=>r.key==="toy").table.find(r=>r.delta===1/32);
  const shifts = [0, 4, 8, 16];
  const lo = .675, hi = .695;
  const rows = shifts.map(shift=>{
    const i = run.c.indexOf(shift);
    const a = run.centered[i], b = run.raw[i], delta=b-a;
    if (!(a>=lo && a<=b && b<=hi) || (delta===0)!==(shift<8)) {
      throw new Error("Check the paired loss axis and the first change at +8.");
    }
    return `  <div class="pair-row">
    <b>+${shift}</b>
    <div class="pair-scale" role="img" aria-label="${ko?'최댓값 먼저':'Center first'} ${a.toFixed(6)}, ${ko?'저장 먼저':'Cast first'} ${b.toFixed(6)}" style="--a:${a.toFixed(6)};--b:${b.toFixed(6)}">
      <i class="pair-link"></i><i class="point-b"></i><i class="point-a"></i>
    </div>
    <span>${delta?'+'+delta.toFixed(6):'0'}</span>
  </div>`;
  }).join("\n");
  return `<div class="paired-chart" style="--low:${lo};--high:${hi}">
  <div class="pair-key"><span class="ref"><span class="method">${ko?"최댓값 먼저":"Center first"}</span></span><span class="changed"><span class="method">${ko?"저장 먼저":"Cast first"}</span></span></div>
  <div class="pair-row pair-axis"><span>${ko?"이동량":"Shift"}</span><span>${ko?"교차 엔트로피 (nat)":"Cross-entropy (nats)"}</span><span>${ko?"차이":"Difference"}</span></div>
${rows}
  <div class="pair-row pair-ticks"><span></span><span><b>${lo}</b><b>${((lo+hi)/2).toFixed(3)}</b><b>${hi}</b></span></div>
</div>`;
}

const title = ko => ko ? "실험 그림 템플릿" : "Experiment figure templates";
export const templateTitle = title(false);
export const templateCSS = read("figure-guide.css");
export const templateJS = read("figure-guide.js");

function palette(ko) {
  return `<div id="palette">
    <div class="palette-strip">${colors.map(c=>`
      <button type="button" data-hex="${c.hex}" style="--swatch:var(--fig-${c.key})" title="${ko?'색상 코드 복사':'Copy hex code'}">
        <strong>${ko?c.ko:c.en}</strong><code>${c.hex}</code><span>${ko?c.role:c.use}</span>
      </button>`).join("")}
    </div>
    <div class="palette-actions">
      <span class="palette-status" role="status">${ko?"색을 눌러 HEX 복사":"Select a color to copy its hex code."}</span>
      <span><a href="${ko?'palette.ko.svg':'palette.svg'}" download>SVG</a> · <a href="palette.css" download>CSS</a> · <a href="ugonfor.mplstyle" download>Matplotlib</a></span>
    </div>
  </div>`;
}

// Keep the links and interactive controls out of the editable, script-free
// version. The same two SVG layouts are used online and off.
function examples(data, tools, ko, offline) {
  const t = (en, kr) => ko ? kr : en;
  const lang = t("en", "ko");
  const record = "/experiments/rounding/" + t("", "?lang=ko");
  const charts = `charts.${lang}.html`, space = `spatial.${lang}.html`;
  const {cutoffs, pairs, surface} = tools.examples[lang];
  const {replay:[step,total,kept], focus, exception, num} = tools;
  const [block, position] = exception[0].split(".");
  const turn = row => row.slice(1,3).map(x=>x.toFixed(3)+"°").join(" → ");
  const fig = (id, label, finding, content, caption, actions="") => `
  <figure class="sample-result" id="${id}" aria-labelledby="${id}-title">
    <div class="comparison-heading"><span>${label}</span><b id="${id}-title">${finding}</b></div>
    ${content}
    <figcaption>${caption}${offline || !actions ? "" :
      `<div class="figure-actions">${actions}</div>`}</figcaption>
  </figure>`;
  const image = ({file,large,small,alt}) => offline
    ? `<div class="plate-wide">${large.svg}</div><div class="plate-small">${small.svg}</div>`
    : `<picture>
      <source media="(max-width: 579px)" srcset="${file}.small.svg" width="${small.W || small.w}" height="${small.H || small.h}">
      <img loading="lazy" width="${large.W || large.w}" height="${large.H || large.h}" src="${file}.svg" alt="${alt}">
    </picture>`;
  const intro = t(
    "Both paths subtract the maximum and compute cross-entropy in FP32. The outlined step writes the logits to BF16.",
    "두 경로 모두 최댓값을 빼고 교차 엔트로피를 계산할 때는 FP32를 쓴다. 테두리가 진한 칸에서만 BF16으로 저장한다."
  );
  const order = fig("order", "01 · " + t("Operation order","연산 순서"),
    t("Where does the gap of 1/32 disappear?", "두 로짓의 차이 1/32는 어디서 사라질까?"),
    comparePaths(data, ko),
    t("Storing the logits first rounds both to 16. Subtracting the maximum first preserves the gap.",
      "먼저 저장하면 두 값이 모두 16으로 반올림된다. 최댓값을 먼저 빼면 1/32가 남는다.") + (offline ? " " + intro : ""),
    `<details><summary>${t("How to draw the two paths","두 경로를 그리는 법")}</summary>
    <p>${intro} ${t("Start at the shared input and align the outputs. Label each intermediate value so readers can locate the first lost difference.",
      "공통 입력에서 시작해 두 결과를 같은 높이에 둔다. 연산 직후의 값을 적으면 어느 단계에서 차이가 사라졌는지 짚을 수 있다.")}</p></details>
      <a href="${charts}#diagram">${t("Edit a diagram","구조도 편집하기")}</a>`);

  const values = fig("values", "02 · " + t("Paired values","짝지은 측정값"),
    t("The losses agree at +4 and diverge at +8.", "+4에서는 두 손실이 같고 +8에서는 갈라진다."),
    pairedPlot(data,ko),
    t("Each row adds the same number to both logits in (1/32, 0). The last column shows the extra loss from storing first. Overlapping markers mean equal losses.",
      "(1/32, 0)의 두 값에 같은 수를 더했다. 오른쪽은 먼저 저장했을 때 늘어난 손실이다. 원과 마름모가 겹치면 두 손실이 같다."),
    `<a href="${record}#q1">${t("Two-logit experiment","두 로짓 실험")}</a>
     <a download href="figures.${lang}.html">${t("Editable figures","그림 원본")} · HTML ↓</a>`);

  const branches = (offline ? cutoffs.slice(0,1) : cutoffs).map((plot,i)=>{
    const {ratio,threshold,hits} = plot.large.reading;
    const result = t(`The angle exceeded ${threshold} at ${num(hits)} of ${num(kept)} positions (${ratio}).`,
      `${num(kept)}곳 중 ${num(hits)}곳(${ratio})에서 회전각이 <span class="angle">${threshold}를</span> 넘었다.`);
    return `<div data-split="${plot.cutoff}"${i ? " hidden" : ""}>
      ${image(plot)}<p class="split-result">${result}</p>
    </div>`;
  }).join("");
  const controls = offline ? "" : `<label class="figure-control" hidden>${t("Count turns above","회전각 기준")}
    <select id="cutoff">${cutoffs.map(({large,cutoff})=>`<option value="${cutoff}">${large.reading.threshold}</option>`).join("")}</select></label>`;
  const cohort = fig("cohort", "03 · "+t("Sample selection","표본과 분모")+" · Pythia-70M",
    t("Can the gradient turn when the same token still wins?", "단독 1위를 유지해도 그래디언트가 돌아갈까?"),
    `<p class="figure-context">${t(
      `At step ${num(step)}, the replay covers ${num(total)} positions in 16 text blocks. Each angle compares the logit gradients before and after BF16 storage.`,
      `${num(step)}스텝 체크포인트에 16개 텍스트 블록을 다시 입력했다. ${num(total)}개 위치 각각에서 BF16 저장 전후의 로짓 그래디언트 사이 각도를 쟀다.`)}</p>
    <div aria-live="polite">${branches}</div>`,
    t(`The denominator excludes ${num(total-kept)} new ties. The cutoff determines which rotations count. How much rotation affects learning remains open.`,
      `새로 공동 1위가 생긴 ${num(total-kept)}곳은 분모에서 뺐다. 여기서 각도는 집계에만 쓴다. 어느 정도의 회전이 학습에 영향을 주는지는 알 수 없다.`),
    `${controls}<a data-trend href="${charts}#trend">${t("Compare checkpoints","체크포인트 비교")}</a>
     <a href="${record}#winner-check">${t("Replay","실험 기록")}</a>`);

  const paired = fig("pairs","04 · "+t("Paired scatter","짝지은 산점도")+" · Pythia-70M",
    pairs.large.headline,
    `<p class="figure-context">${t(
       `Comparing steps 60,000 and 90,000 requires matching positions. Each dot marks a position where the same token won outright before and after rounding at both steps. The target <code>${focus[3]}</code> in <i>trem${focus[3]}</i> falls near both medians.`,
       `60,000스텝과 90,000스텝을 비교하려면 표본을 다시 골라야 한다. 두 시점 모두 반올림 전후에 같은 토큰이 단독 1위였던 위치를 점 하나로 그렸다. <i>trem${focus[3]}</i>의 <code>${focus[3]}</code>는 두 회전각이 각각의 중앙값에 가깝다.`)}</p>
    ${image(pairs)}`,
    t(`Both axes use log scales. Only block ${block}, position ${position} lies below the diagonal (${turn(exception)}).`,
      `두 축 모두 로그 눈금이다. 대각선 아래에는 블록 ${block}의 ${position}번 위치만 있다(${turn(exception)}).`),
    `<a href="${charts}#pairs">${t("Inspect a point","점 하나씩 살펴보기")}</a>
     <a href="${record}#fig-turns">${t("Matching rule","짝짓기 조건")}</a>`);

  const spatial = fig("surface","05 · "+t("3D surface and 2D slice","3D 곡면과 2D 단면"),
    t("Where does rounding turn a smooth loss into steps?", "매끄럽던 손실 곡면에 왜 계단이 생길까?"),
    `<p class="figure-context">${t(
      "This constructed example has three logits. The target stays at 16.25 while the two alternatives A and B vary. The height is cross-entropy in nats.",
      "세 로짓으로 만든 예시다. 정답 로짓을 16.25로 고정하고 두 오답의 로짓 A와 B를 바꿨다. 높이는 교차 엔트로피(nat)다.")}</p>
      ${image(surface)}`,
    t("The slice holds B at 16.0625. The black curve follows the original loss. Inputs that round to the same BF16 values share a step.",
      "B를 16.0625로 고정한 단면에서 검은 선은 원래 손실이다. BF16으로 반올림해 같은 값이 되는 입력들이 계단 하나를 이룬다."),
    `<a href="${space}?view=explore#surface">${t("Move the slice","단면 옮겨 보기")}</a>
     <a href="${record}#q5">${t("Three-logit example","세 로짓 예시")}</a>`);

  const note = (en,kr) => offline ? `<!-- ${t(en,kr)} -->` : "";
  return `${note("Edit the operations, intermediate values and losses in each lane.",
    "각 경로의 연산, 중간값, 손실을 고친다.")}${order}
    ${note("Edit --a, --b, accessible labels, differences, axis limits and ticks together.",
    "각 행의 --a, --b, 대체 텍스트, 차이와 축 범위, 눈금을 함께 고친다.")}${values}
    ${note("Figures 3–5 contain editable SVGs for wide and narrow screens. Update both sizes.",
    "그림 3~5는 SVG로 그렸다. 넓은 화면과 좁은 화면에 쓰는 그림을 모두 고친다.")}${cohort}${paired}${spatial}`;
}

// Keep the runnable example and its download identical.
function plotScript(ko) {
  return `import json
import matplotlib.pyplot as plt

with open("charts.json", encoding="utf-8") as f:
    p = json.load(f)["pairs"]
rows = p["rows"]
x = [r[1] for r in rows]
y = [r[2] for r in rows]
point = next(r for r in rows if r[0] == p["focus"])
bounds = [min(x + y), max(x + y)]
lang = ${ko?1:0}

with plt.style.context("./ugonfor.mplstyle"):
    fig, ax = plt.subplots(layout="constrained")
    colors = plt.rcParams["axes.prop_cycle"]
    ink, blue, gray = colors.by_key()["color"]
    ax.set(xscale=p["scale"], yscale=p["scale"])
    ax.set_box_aspect(1)
    ax.plot(bounds, bounds, "--", color=ink)
    ax.scatter(x, y, s=6, color=gray)
    ax.scatter(*point[1:3], color=blue, marker="D",
               edgecolor="white", zorder=3)
    ax.annotate(point[3], point[1:3], (-90, 22),
                textcoords="offset points", color=blue,
                arrowprops=dict(arrowstyle="-", color=blue))
    ax.set_xlabel(p["x"][lang] + " (" + p["unit"] + ")")
    ax.set_ylabel(p["y"][lang] + " (" + p["unit"] + ")")
    fig.savefig("comparison.svg")
`;
}

function writing(ko, tools) {
  const t = (en, kr) => ko ? kr : en;
  const lang = t("en", "ko"), query = t("", "?lang=ko");
  const charts = `charts.${lang}.html`, space = `spatial.${lang}.html`;
  const {num, examples} = tools;
  const answers = examples[lang].cutoffs.map(({large,cutoff},i)=>{
    const {hits,eligible,threshold,stepLabel} = large.reading;
    return `<div data-split="${cutoff}"${i ? " hidden" : ""}>
      <b>${t(`Would a tie check catch every turn above ${threshold}?`, `동점만 확인하면 <span class="angle">${threshold}를</span> 넘는 회전을 모두 찾을 수 있을까?`)}</b>
      <p>${t(
        `At ${stepLabel.toLowerCase()}, BF16 storage turned the logit gradient by more than ${threshold} at ${num(hits)} of the ${num(eligible)} positions that kept a unique winner.`,
        `${stepLabel}에서 BF16 저장 전후에 단독 1위를 유지한 ${num(eligible)}곳 중 ${num(hits)}곳에서 로짓 그래디언트가 ${threshold} 넘게 돌아갔다.`)}</p>
    </div>`;
  }).join("");
  return `<h2 id="writing">${t("From figure to experiment record","그림에서 실험 글로")}</h2>
    <p>${t("A caption tells the reader what to compare. For a frequency claim, the first sentence in the record also needs the condition and the denominator. It doubles as the answer in the question index.",
    "그림 설명은 어디를 비교할지 짚는다. 발생 빈도를 묻는 실험에서는 답변 첫 문장에 조건과 분모까지 담는다. 이 문장이 질문 목록에도 그대로 실린다.")}</p>
    <div class="writing-example" id="answer">
      ${answers}
      <a href="/experiments/rounding/${query}#winner-check">${t("Check the measurement","측정 근거 보기")} →</a>
    </div>
    <p>${t("Use the same comparison in both languages. Keep the first figure readable at rest. Add playback only when the order of changes matters, with a fixed scale and a way to pause.",
    "한영 원고에서 비교할 대상과 조건을 맞춘다. 첫 그림은 멈춘 상태에서도 결과가 보여야 한다. 변화의 순서가 중요할 때만 재생 기능을 더하고, 축을 고정한 채 멈춰 볼 수 있게 한다.")}</p>
    <h2 id="downloads">${t("Reusable files","템플릿 내려받기")}</h2>
    <p>${t("The HTML files work offline. In the chart editor, replace the example data and save the JSON to keep your changes. Both tools export the current view as SVG or PNG.",
    "HTML 파일은 오프라인에서도 열린다. 차트 편집기에서 예시 데이터를 바꾼 뒤 JSON을 저장하면 수정한 내용을 보관할 수 있다. 두 도구 모두 현재 그림을 SVG나 PNG로 저장한다.")}</p>
    <details class="guide">
      <summary>${t("How to use your own data","내 실험에 맞게 고치는 법")}</summary>
      <p>${t(
        "For the first two figures, edit the HTML. Change the intermediate values in each path. Set both dots with <code>--a</code> and <code>--b</code> and update the axis, labels and differences together.",
        "첫 두 그림은 HTML에서 고친다. 각 경로의 중간값을 바꾸고, <code>--a</code>와 <code>--b</code>에 두 측정값을 넣는다. 축과 눈금, 대체 텍스트와 차이도 함께 바꾼다.")}</p>
      <p>${t(
        "In the chart editor, open <b>Edit data</b> to load your JSON. Use <code>cohort</code> for counts before and after filtering. For <code>pairs</code>, match the same IDs across both conditions. Update the bilingual labels, units, method and source with the rows.",
        "차트 편집기의 <b>데이터 편집</b>에서 JSON 파일을 연다. <code>cohort</code>에는 표본을 거르기 전후의 수를 넣는다. <code>pairs</code>에는 두 조건에서 같은 ID로 짝지은 값만 넣는다. 한영 이름, 단위, 측정 방법과 출처도 함께 고친다.")}</p>
      <p>${t(
        "The 2D and 3D viewer uses constructed inputs. Its JSON lists the matrices, the selected row and the model layers. For a precise reading, match the same point on the surface and the slice.",
        "2D·3D 뷰어의 입력은 원리를 보여 주려고 만든 예시다. JSON 파일에는 행렬, 선택한 행과 모델의 층 구성이 들어 있다. 곡면에서 고른 점의 정확한 값은 같은 점이 표시된 단면에서 읽는다.")}</p>
      <p>${t(
        "To redraw the scatter in Python, save <code>charts.json</code> and <code>ugonfor.mplstyle</code> in the working directory. Korean labels require a Korean font.",
        "파이썬에서 산점도를 그리려면 <code>charts.json</code>과 <code>ugonfor.mplstyle</code>을 작업 폴더에 저장한다. 한글을 표시하려면 시스템에 한글 글꼴이 있어야 한다.")}</p>
      <pre tabindex="0" aria-label="${t("Matplotlib example","Matplotlib 예시")}"><code>${plotScript(ko)}</code></pre>
      <a href="plot-pairs.${lang}.py" download>${t("Download Python example","파이썬 예시 받기")} ↓</a>
    </details>
    <dl class="design-files">
      <dt><a href="post.html${query}">${t("Preview draft","실험 글 미리보기")}</a></dt>
      <dd><a download href="tech.md">English · Markdown ↓</a><a download href="tech.ko.md">한국어 · Markdown ↓</a></dd>
      <dt>${t("Five figures","그림 5개 원본")}</dt>
      <dd><a download href="figures.${lang}.html">HTML ↓</a></dd>
      <dt><a href="${charts}">${t("Chart editor","차트 편집기")}</a></dt>
      <dd><a download href="${charts}" aria-label="${t('Chart editor HTML','차트 편집기 HTML')}">HTML ↓</a><a download href="charts.json" aria-label="${t('Chart data JSON','차트 데이터 JSON')}">JSON ↓</a></dd>
      <dt><a href="${space}">${t("2D·3D viewer","2D·3D 뷰어")}</a></dt>
      <dd><a download href="${space}" aria-label="${t('Spatial viewer HTML','2D·3D 뷰어 HTML')}">HTML ↓</a><a download href="spatial.json" aria-label="${t('Spatial inputs JSON','2D·3D 입력 JSON')}">JSON ↓</a></dd>
    </dl>
    <p class="design-references">${t("Visual references","그림 구성에 참고한 글")} · Wenhao Chai, <a href="https://wenhaochai.com/blogs/agentic-ppl.html">AgenticPPL</a>, <a href="https://wenhaochai.com/blogs/swe-pretrain.html">SWE-PreTrain</a> · Lilian Weng, <a href="https://lilianweng.github.io/posts/2023-06-23-agent/">LLM Powered Autonomous Agents</a>, <a href="https://lilianweng.github.io/posts/2021-07-11-diffusion-models/">What are Diffusion Models?</a></p>`;
}

function templateEdition(data, tools, ko) {
  const t = (en, kr) => ko ? kr : en;
  return `<div class="exp-edition" lang="${t('en','ko')}">
  <h1 class="post-title">${title(ko)}</h1>
  <p class="exp-subtitle">${t("Trace one input to the first difference. To show how often it happens, make the denominator visible.",
    "두 계산이 갈라지는 지점은 입력 하나를 따라가며 찾는다. 그 차이가 얼마나 흔한지 보여 줄 때는 분모까지 그린다.")}</p>
  <div class="post-content">
    ${palette(ko)}
    <div class="design-tools" id="examples">
      <nav aria-label="${t('Examples','그림 예시')}">
        <a href="#order">${t("Methods","연산 비교")}</a>
        <a href="#cohort">${t("Samples","표본 비교")}</a>
        <a href="#surface">2D·3D</a>
        <a href="#writing">${t("Writing","실험 글")}</a>
        <a href="#downloads">${t("Files ↓","파일 ↓")}</a>
      </nav>
      <label><input type="checkbox" id="monochrome"> ${t("Grayscale","흑백으로 보기")}</label>
    </div>
    ${examples(data, tools, ko, false)}
    ${writing(ko, tools)}
  </div>
</div>`;
}

function standalone(data, tools, ko) {
  return `<!doctype html>
<html lang="${ko ? "ko" : "en"}">
<meta charset="utf-8">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title(ko)}</title>
<style>
${paletteCSS}
body { max-width:650px; margin:36px auto; padding:0 18px; word-break:keep-all; overflow-wrap:anywhere; color:var(--fig-ink); background:white; font:17px/1.5 Georgia, 'Apple SD Gothic Neo', serif; }
${compareCSS}
${templateCSS}
</style>
<main class="figure-guide">
${examples(data,tools,ko,true)}
<p class="design-references"><a href="https://ugonfor.kr/experiments/rounding/${ko?'?lang=ko':''}">${ko?'실험 기록과 원자료':'Experiment and data'}</a> · <a href="https://ugonfor.kr/experiments/template/${ko?'?lang=ko':''}#downloads">${ko?'편집 도구':'Editing tools'}</a></p>
</main>
</html>\n`;
}

export function buildGuide(data) {
  const ink = Object.fromEntries(colors.map(c=>[c.key,c.hex]));
  const tools = buildTools(ink,paletteCSS);
  const files = {
    ...tools.files, "palette.css":paletteCSS, "palette.svg":paletteSVG(false), "palette.ko.svg":paletteSVG(true),
    "figures.en.html":standalone(data,tools,false), "figures.ko.html":standalone(data,tools,true),
    "plot-pairs.en.py":plotScript(false), "plot-pairs.ko.py":plotScript(true),
    "tech.md":read("tech.md"), "tech.ko.md":read("tech.ko.md")
  };
  return { files, en:templateEdition(data,tools,false), ko:templateEdition(data,tools,true) };
}
