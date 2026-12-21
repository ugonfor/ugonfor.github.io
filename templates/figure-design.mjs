// The page, downloadable files, SVGs and Canvas traces all use these three inks.
import { readFileSync } from "node:fs";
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
// Existing published articles keep their original palette.
export const paletteCSS = renderPalette("#872434", `Ink, ink at 22% on white, and the digital crimson swatch from Korea University.
   https://www.korea.ac.kr/sites/ko/images/contents/symbol_7.png`);
export const templatePaletteCSS = renderPalette(siteBlue, "Ink, ink at 22% on white, and the homepage link blue.");
export const compareCSS = read("compare.css");
export const templatePath = "/experiments/template/";
export const paletteDots = '<span class="palette-dots" aria-hidden="true">' +
  colors.map(c => `<i style="background:${c.hex}"></i>`).join("") + '</span>';

function paletteSVG() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="780" height="200" viewBox="0 0 780 200" role="img" aria-labelledby="title desc">
<title id="title">ugonfor.kr · Experiment palette</title>
<desc id="desc">${colors.map(c=>c.en+" "+c.hex+" — "+c.use).join(". ")}</desc>
<rect width="780" height="200" fill="white"/>
${colors.map((c,i)=>`<g transform="translate(${260*i} 0)" font-family="system-ui, sans-serif" fill="${colors[0].hex}">
<rect width="260" height="100" fill="${c.hex}"/>
<text x="18" y="135" font-size="20" font-weight="600">${c.en}</text>
<text x="239" y="135" font-family="monospace" font-size="18" text-anchor="end">${c.hex}</text>
<text x="18" y="170" font-size="17">${c.use}</text>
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
    if (!(a>=lo && a<=b && b<=hi)) throw new Error("Update loss axis in the template.");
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
  <div class="pair-row pair-ticks"><span></span><span><b>${lo}</b><b>${(lo+hi)/2}</b><b>${hi}</b></span></div>
</div>`;
}

const url = "/tech/2026/12/19/rounding.html";
const title = ko => ko ? "실험 그림 템플릿" : "Experiment figure template";
function example(data, ko, second) {
  const name = second ? (ko?"결과 비교":"Paired values") : (ko?"연산 순서":"Operation order");
  const finding = second
    ? (ko?"두 로짓에 8이나 16을 더하면 손실이 달라진다.":"The losses diverge at shifts of 8 and 16.")
    : (ko?"BF16으로 먼저 저장하면 두 점수가 같아진다.":"The logits tie when the BF16 write comes first.");
  const caption = second
    ? (ko?"(1/32, 0)에 같은 수를 더했다. 원과 마름모가 겹치면 손실이 같다. 오른쪽은 먼저 저장했을 때 늘어난 손실이다.":"Add the same shift to both logits in (1/32, 0). The markers overlap when losses agree. The last column gives the extra loss from casting first.")
    : (ko?"테두리가 진한 칸에서 BF16으로 저장한다. 두 경로 모두 최댓값을 빼는 연산과 손실 계산에는 FP32를 쓴다.":"The highlighted step writes BF16. Both paths subtract the maximum and compute the loss in FP32.");
  return `<figure class="sample-result" id="${second?'values':'order'}">
  <div class="comparison-heading"><span>${second?'02':'01'} · ${name}</span><b>${finding}</b></div>
  ${second?pairedPlot(data,ko):comparePaths(data,ko)}
  <figcaption>${caption}</figcaption>
</figure>`;
}

const swatches = ko => `<div class="palette-strip">${colors.map(c=>`
  <button type="button" data-hex="${c.hex}" style="--swatch:var(--fig-${c.key})" aria-label="${ko?c.ko+' 색상 코드 복사':'Copy '+c.en} ${c.hex}">
    <strong>${ko?c.ko:c.en}</strong><code>${c.hex}</code><span>${ko?c.role:c.use}</span>
  </button>`).join('')}
</div>`;

export const templateTitle = title(false);
export const templateCSS = read("figure-guide.css");
export const templateJS = read("figure-guide.js");

export function templateEdition(data, ko) {
  const article = url + (ko ? "?lang=ko" : "");
  const lang = ko ? "ko" : "en";
  return `<div class="exp-edition" lang="${lang}">
  <h1 class="post-title">${title(ko)}</h1>
  <p class="exp-subtitle">${ko?"기준선은 검게, 나머지 데이터는 옅게 그린다. 독자가 따라갈 대상 하나에만 홈페이지 링크와 같은 파란색을 쓴다.":"Use black for the reference, gray for context, and the homepage link blue for the one change to follow."}</p>
  <div class="post-content">
    <div id="palette">
      ${swatches(ko)}
      <div class="palette-actions">
        <span class="palette-status" role="status">${ko?"색을 눌러 HEX 복사":"Select a color to copy its hex code."}</span>
        <span><a href="palette.svg" download>SVG</a> · <a href="palette.css" download>CSS</a></span>
      </div>
    </div>
    <div class="figure-examples">
      <div class="design-tools">
        <label><input type="checkbox" id="monochrome"> ${ko?"흑백으로 보기":"View in grayscale"}</label>
        <a href="figures.${lang}.html" download>${ko?"그림 템플릿 받기 (HTML)":"Download figures (HTML)"} ↓</a>
      </div>
      ${example(data, ko, false)}
      ${example(data, ko, true)}
    </div>
    <p class="design-source"><a href="${article}#q1">${ko?"실험 1의 코드와 원자료":"Experiment 1 · code and measurements"} →</a></p>
    <h2 id="writing">${ko?"새 실험에 쓰기":"Use this for a new experiment"}</h2>
    <p>${ko?"입력과 연산이 같으면 같은 자리에 둔다. 달라진 연산 하나에만 색을 칠한다. 결과를 그릴 때는 두 방법을 같은 축에 놓고, 원과 마름모를 써서 흑백에서도 구별한다.":"Align shared inputs and steps. Highlight the operation that moves. Plot both results on one scale and keep the circle and diamond distinct in grayscale."}</p>
    <p>${ko?"HTML 파일은 오프라인에서도 열린다. 첫 그림은 연산 이름과 중간값을, 두 번째 그림은 축과 측정값을 바꿔 쓸 수 있다. 실험 글 전체를 작성할 때는 아래 두 원고를 한 쌍으로 쓴다.":"The HTML works offline. Edit the steps and intermediate values in the first figure, then the axis and measurements in the second. The two Markdown files are companion drafts for the full write-up."}</p>
    <p class="design-links"><a download href="tech.md">English · Markdown ↓</a> <a download href="tech.ko.md">한국어 · Markdown ↓</a></p>
    <p class="design-references">${ko?"그림을 구성할 때 참고한 글":"Visual references"} · <a href="https://lilianweng.github.io/posts/2023-06-23-agent/">Lilian Weng, LLM Powered Autonomous Agents</a> · <a href="https://lilianweng.github.io/posts/2021-07-11-diffusion-models/">What are Diffusion Models?</a> · <a href="https://wenhaochai.com/blogs/swe-pretrain.html">Wenhao Chai, SWE-PreTrain</a> · <a href="https://wenhaochai.com/blogs/agentic-ppl.html">AgenticPPL</a></p>
  </div>
</div>`;
}

// Each downloaded HTML file contains editable figures and works without a server or a script.
function standalone(data, ko) {
  return `<!doctype html>
<html lang="${ko ? "ko" : "en"}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${title(ko)}</title>
<style>
${templatePaletteCSS}
body { max-width:650px; margin:36px auto; padding:0 18px; color:var(--fig-ink); background:white; font:17px/1.5 Georgia, 'Apple SD Gothic Neo', serif; }
${compareCSS}
</style>
<main>
<!-- ${ko ? '각 단계의 연산과 중간값, 마지막 측정값을 고칩니다.' : 'Edit the operation, intermediate values and final measurement in each lane.'} -->
${example(data,ko,false)}
<!-- ${ko ? '축 범위와 눈금에 맞춰 각 행의 --a와 --b, 차이, 대체 텍스트를 갱신합니다.' : 'Set the scale and ticks, then edit --a and --b in each row, the difference and its accessible label.'} -->
${example(data,ko,true)}
</main>
</html>\n`;
}
export function templateFiles(data) {
  return {
    "palette.css":templatePaletteCSS, "palette.svg":paletteSVG(),
    "figures.en.html":standalone(data,false), "figures.ko.html":standalone(data,true),
    "tech.md":read("tech.md"), "tech.ko.md":read("tech.ko.md")
  };
}
