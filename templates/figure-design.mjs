// The three base inks are shared by the site, downloads and figure editors.
import { readFileSync } from "node:fs";
import { buildTools } from "./figures/build.mjs";
import {buildLab,plate} from "./figures/lab/build.mjs";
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

const title = ko => ko ? "실험 글과 시각화 템플릿" : "Experiment and figure templates";
const essayURL = ko => "/tech/2026/12/19/illusion-of-precision.html" + (ko?"?lang=ko":"");
export const templateTitle = title(false);
export const labCSS = read("figures/lab/lab.css");
export const templateCSS = read("figure-guide.css")+labCSS;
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

// The local file embeds both stills, the rendering code and its inputs.
function examples(data, tools, ko, offline) {
  const t = (en, kr) => ko ? kr : en;
  const lang = t("en", "ko");
  const record = "/experiments/rounding/" + t("", "?lang=ko");
  const charts = `charts.${lang}.html`, space = `spatial.${lang}.html`;
  const {cutoffs, pairs} = tools.examples[lang];
  const {focus, exception, num, pct} = tools;
  const initial = cutoffs.at(-1);
  const [block, position] = exception[0].split(".");
  const turn = row => row.slice(1,3).map(x=>x.toFixed(3)+"°").join(" → ");
  const fig = (id, label, finding, content, caption, actions="") => `
  <figure class="sample-result" id="${id}" aria-labelledby="${id}-title">
    <div class="comparison-heading"><span>${label}</span><b id="${id}-title">${finding}</b></div>
    ${content}
    <figcaption>${caption}${offline || !actions ? "" :
      `<div class="figure-actions">${actions}</div>`}</figcaption>
  </figure>`;
  const image = kind=>plate(tools,kind,lang,offline);
  const [base,target,others] = tools.paris.rows;
  const labels = t(["FP32", "Paris only", "Others only", "All logits"],["FP32", "Paris만", "오답만", "전체"]);
  const probabilityRows = tools.paris.rows.map(({prob,odds},i)=>
    `<tr><th scope="row">${labels[i]}</th>${prob.map(p=>`<td>${(100*p).toFixed(2)}%</td>`).join("")}<td>${odds.toFixed(2)}×</td></tr>`).join("");
  const odds = `<details class="probe-details">
    <summary>${t("Why the turn at step 120,000?","120,000스텝에서 방향이 바뀐 이유")}</summary>
    <p>${t(
      "For every wrong token, its component of the cross-entropy gradient equals its probability. Rounding Paris alone changes how much probability is left for the others. Their shares of that remainder stay fixed.",
      "교차 엔트로피에서 각 오답 로짓에 대한 미분값은 그 오답의 확률이다. Paris만 반올림하면 오답들에 돌아가는 확률의 합은 달라져도 그 몫을 나누는 비율은 그대로다.")}</p>
    <table><caption>${t("Step 120,000 · 50,304 logits · FP64", "120,000스텝 · 로짓 50,304개 · FP64 계산")}</caption>
    <thead><tr><th scope="col">${t("Cast","저장 대상")}</th><th scope="col">Paris</th><th scope="col">Rome</th><th scope="col">France</th><th scope="col">${t("Ratio","확률비")}</th></tr></thead>
    <tbody>${probabilityRows}</tbody></table>
    <p>${t(
      `The ratio is P(Rome) / P(France). Rounding both logits to 664 changes it from ${base.odds.toFixed(2)} to 1. A change in length alone would preserve that ratio.`,
      `확률비는 P(Rome) / P(France)다. 두 오답 로짓이 모두 664로 반올림되면서 확률비가 ${base.odds.toFixed(2)}에서 1로 바뀐다. 길이만 달라졌다면 이 비율은 같아야 한다.`)}</p>
    <p>${t("The input was chosen to illustrate this comparison. The target token starts with a space.","이 비교를 보여 주려고 고른 입력이다. 정답 토큰 Paris 앞에는 공백이 한 칸 있다.")}</p>
    <p>${t("The horizontal plane spans the original and fully rounded descent directions. The height is the original loss evaluated at each displacement using all 50,304 logits. Both arrows start at the original point and share a length scale. The angle is measured in logit space.",
      "반올림 전후의 하강 방향으로 수평면을 잡았다. 이 평면에서 위치를 옮겨 가며 50,304개 로짓으로 원래 손실을 계산해 높이로 썼다. 두 화살표의 출발점과 길이 눈금은 같다. 각도는 로짓 공간에서 잰 값이다.")}</p>
    <pre lang="en"><code>${tools.paris.prompt}</code></pre>
    <a href="${record}#paris-replay">${t("Full prompt and controls","입력과 대조 실험")}</a> · <a href="/assets/files/precision/evidence/paris-replay.json">JSON</a>
  </details>`;
  const probe = fig("paris","01 · "+t("Isolating a cause","원인 분리"),
    t("Why does the gradient turn even when Paris stays first?", "Paris가 1위를 지켜도 그래디언트는 왜 돌아갈까?"),
    `<p class="figure-context">${t(
      'Pythia-70M reads a list of countries and capitals ending in <i lang="en">France:</i> The target is <b lang="en">Paris</b>. Choose which logits to store in BF16.',
      'Pythia-70M에 나라와 수도를 짝지은 목록을 넣었다. <i lang="en">France:</i> 다음의 정답은 <b lang="en">Paris</b>다. BF16으로 저장할 로짓을 바꿔 보자.')}</p>
    ${image("paris")}`,
    t(`At step 120,000, rounding Paris alone leaves ${(target.ratio*100).toFixed(1)}% of the original length with no change of direction. Rounding just the other logits gives the full ${others.degrees.toFixed(2)}° turn.`,
      `120,000스텝에서 Paris만 반올림하면 길이는 원래의 ${(target.ratio*100).toFixed(1)}%로 줄고 방향은 그대로다. 오답만 반올림하면 전체를 반올림했을 때와 똑같이 ${others.degrees.toFixed(2)}° 돌아간다.`),
    `${odds}<a href="${essayURL(ko)}#fig-gradient">${t("Original figure","원문의 그림")}</a>
     <a href="paris.${lang}.svg" download>${t("Four controls","네 조건 비교")} · SVG ↓</a>`);

  const order = fig("order", "04 · " + t("Operation order","연산 순서"),
    t("At which operation does the gap disappear?", "두 로짓의 차이는 어느 연산에서 사라질까?"),
    image("order"),
    t("Both paths subtract the maximum and evaluate the loss in FP32. With a gap of 1/32 and a shift of 16, the two inputs round to 16. Centering first preserves the gap.",
      "두 경로 모두 최댓값을 빼고 손실을 계산할 때는 FP32를 쓴다. 처음 차이가 1/32일 때 두 값에 16을 더하고 저장하면 둘 다 16이 된다. 최댓값을 먼저 빼면 1/32가 남는다."),
    `<a href="${charts}#diagram">${t("Edit a diagram","구조도 편집하기")}</a>
    <a href="experiment.html${t("","?lang=ko")}#q1">${t("Run the comparison","이 조건으로 쓴 실험 글")}</a>`);

  const values = fig("values", "05 · " + t("Parameter sweep","조건별 측정값"),
    t("How far can both logits move before they tie?", "두 로짓에 얼마를 더하면 동점이 될까?"),
    image("values"),
    t("Each row starts at (Δ, 0). At Δ = 1/32 the losses agree at +4 and diverge at +8. Doubling the initial gap doubles the first tested shift with a tie. Darker cells indicate greater loss, on a square-root scale.",
      "각 행은 (Δ, 0)에서 출발한다. Δ가 1/32면 +4에서 두 손실이 같고 +8에서 갈라진다. 처음 차이를 두 배로 키울 때마다 첫 동점이 관측된 이동량도 두 배가 됐다. 색의 진하기는 손실 증가량의 제곱근에 맞췄다."),
    `<a href="${record}#q1">${t("Two-logit experiment","두 로짓 실험")}</a>
     <a download href="figures.${lang}.html">${t("All six figures","그림 여섯 개")} · HTML ↓</a>`);

  const branches = cutoffs.map(plot=>{
    const {ratio,threshold,hits,eligible,total,stepLabel} = plot.large.reading;
    const result = t(`The angle exceeded ${threshold} at ${num(hits)} of ${num(eligible)} positions that kept a sole winner (${ratio}).`,
      `단독 1위를 유지한 ${num(eligible)}곳 중 ${num(hits)}곳(${ratio})에서 회전각이 <span class="angle">${threshold}를</span> 넘었다.`);
    return `<div data-split="${plot.key}"${plot===initial?"":" hidden"}>
      <p class="population">${t(
        `At ${stepLabel.toLowerCase()}, ${num(plot.all)} of ${num(total)} positions (${pct(plot.all,total)}) exceeded ${threshold}, including ${num(plot.all-hits)} new ties.`,
        `${stepLabel}에서 ${num(total)}곳 중 ${num(plot.all)}곳(${pct(plot.all,total)})의 회전각이 ${threshold}를 넘었다. 그중 ${num(plot.all-hits)}곳은 공동 1위였다.`)}</p>
      <p class="split-result">${result}</p>
    </div>`;
  }).join("");
  const choice = (id,label,values,format) => `<label class="figure-control">${label}
      <select id="${id}">${values.map(n=>`<option value="${n}"${n===values.at(-1)?" selected":""}>${format(n)}</option>`).join("")}</select></label>`;
  const controls = offline ? "" : `<div class="cohort-controls" hidden>
      ${choice("checkpoint",t("Step","스텝"),tools.steps,num)}
      ${choice("cutoff",t("Angle above","회전각 기준"),tools.cutoffs,n=>n+"°")}
    </div>`;
  const cohort = fig("cohort", "02 · "+t("Sample selection","표본과 분모"),
    t("How many turns would a tie check miss?", "동점만 세면 얼마나 많은 회전을 놓칠까?"),
    `<p class="figure-context">${t(
      "The capital list gives one example. To measure frequency, the replay uses 16 passages from Tiny Shakespeare. At each position it compares the logit gradients before and after BF16 storage.",
      "수도 목록은 한 사례다. 빈도를 알아보기 위해 이번에는 Tiny Shakespeare의 16개 구간을 썼다. 각 위치에서 BF16 저장 전후의 로짓 그래디언트가 이루는 각을 쟀다.")}</p>
    ${controls}${image("cohort")}<div aria-live="polite">${branches}</div>`,
    t("The same checkpoint supplies both gradients, evaluated in FP64. The angle is a reporting cutoff. How much rotation affects learning remains open.",
      "한 체크포인트에서 두 그래디언트를 모두 FP64로 계산했다. 여기서 각도는 집계에만 쓴다. 어느 정도의 회전이 학습에 영향을 주는지는 알 수 없다."),
    `<a data-trend href="${charts}?step=${initial.checkpoint}&amp;cut=${initial.cutoff}#trend">${t("All eight checkpoints","8개 체크포인트 비교")}</a>
     <a href="${record}#winner-check">${t("Replay","실험 기록")}</a>
     <a href="#writing">${t("Write this result","이 결과로 글 쓰기")}</a>`);

  const paired = fig("pairs","03 · "+t("Paired scatter","짝지은 산점도")+" · Pythia-70M",
    pairs.large.headline,
    `<p class="figure-context">${t(
       `Comparing steps 60,000 and 90,000 requires matching positions. Each dot marks a position where the same token won outright before and after rounding at both steps. The target <code>${focus[3]}</code> in <i>trem${focus[3]}</i> falls near both medians.`,
       `60,000스텝과 90,000스텝을 비교하려면 표본을 다시 골라야 한다. 두 시점 모두 반올림 전후에 같은 토큰이 단독 1위였던 위치를 점 하나로 그렸다. <i>trem${focus[3]}</i>의 <code>${focus[3]}</code>는 두 회전각이 각각의 중앙값에 가깝다.`)}</p>
    ${image("pairs")}`,
    t(`Both axes use log scales. Only block ${block}, position ${position} lies below the diagonal (${turn(exception)}).`,
      `두 축 모두 로그 눈금이다. 대각선 아래에는 블록 ${block}의 ${position}번 위치만 있다(${turn(exception)}).`),
    `<a href="${charts}#pairs">${t("Inspect a point","점 하나씩 살펴보기")}</a>
     <a href="${record}#fig-turns">${t("Matching rule","짝짓기 조건")}</a>`);

  const spatial = fig("surface","06 · "+t("3D surface and 2D slice","3D 곡면과 2D 단면"),
    t("Where does rounding turn a smooth loss into steps?", "매끄럽던 손실 곡면에 왜 계단이 생길까?"),
    `<p class="figure-context">${t(
      "This constructed example has three logits. The target stays at 16.25 while the two alternatives A and B vary. The height is cross-entropy in nats.",
      "세 로짓으로 만든 예시다. 정답 로짓을 16.25로 고정하고 두 오답의 로짓 A와 B를 바꿨다. 높이는 교차 엔트로피(nat)다.")}</p>
      ${image("surface")}`,
    t("The black curve follows the original loss at the selected B. Inputs that round to the same BF16 values share a step.",
      "선택한 B에서 검은 선은 원래 손실이다. BF16으로 반올림해 같은 값이 되는 입력들이 계단 하나를 이룬다."),
    `<a href="${space}?view=explore#surface">${t("Explore all geometries","다른 입체 그림 보기")}</a>
     <a href="${record}#q5">${t("Three-logit example","세 로짓 예시")}</a>`);

  return `${probe}${cohort}${offline ? "" : writing(ko,tools)}${paired}${order}${values}${spatial}`;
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
  const query = t("", "?lang=ko");
  const {num, examples} = tools;
  const plots = examples[t("en","ko")].cutoffs;
  const answers = plots.map(({large,key},i)=>{
    const {hits,eligible,threshold,stepLabel} = large.reading;
    const short=hits?t("No. Some large rotations kept the same sole winner.","놓치는 곳이 있다. 단독 1위가 그대로인 곳에서도 기준을 넘겼다."):
      t("No missed turns were observed at this cutoff.","이번 조건에서는 놓친 곳이 없었다.");
    return `<div data-split="${key}"${i===plots.length-1?"":" hidden"}>
      <b>${t(`Would a tie check catch every turn above ${threshold}?`, `동점만 확인하면 <span class="angle">${threshold}를</span> 넘는 회전을 모두 찾을 수 있을까?`)}</b>
      <p>${short}</p><p>${t(
        `At ${stepLabel.toLowerCase()}, BF16 storage turned the logit gradient by more than ${threshold} at ${num(hits)} of the ${num(eligible)} positions that kept a unique winner.`,
        `${stepLabel}에서 BF16 저장 전후에 단독 1위를 유지한 ${num(eligible)}곳 중 ${num(hits)}곳에서 로짓 그래디언트가 ${threshold} 넘게 돌아갔다.`)}</p>
    </div>`;
  }).join("");
  return `<h2 id="writing">${t("One question, two openings","같은 질문으로 두 글을 시작하는 법")}</h2>
    <p>${t("The essay starts with a prediction and shows what that prediction leaves out. In an experiment, answer the question first. Below it, show the conditions and the sample behind the answer.",
    "기술 글에서는 독자가 예상할 만한 결과와 그 예상이 놓친 것을 나란히 둔다. 실험 글에서는 먼저 짧게 답한다. 그 아래에 측정 조건과 표본을 밝힌다.")}</p>
    <div class="writing-example">
      <b>${t("Technical essay","기술 글")}</b>
      <p>${t("After rounding, Paris pulled further ahead of Rome. Its lead grew from 1.14 to 4. So why did the gradient turn by 13.22°?",
        "반올림하고 나니 Paris와 Rome의 점수 차이는 1.14에서 4로 더 벌어졌다. Paris가 여전히 1위인데 그래디언트는 왜 13.22°나 돌아갔을까?")}</p>
      <a href="essay.html${query}#operation">${t("Read the example","기술 글 예시")} →</a>
      <a href="essay-draft.html${query}#operation">${t("Writing prompt","작성 틀")} →</a>
    </div>
    <div class="writing-example" id="answer">
      <b>${t("Experiment record","실험 기록")}</b>
      ${answers}
      <a href="post.html${query}">${t("Experiment template","실험 글 양식")} →</a>
      <a href="experiment.html${query}#questions">${t("Worked experiment","실행 예시")} →</a>
      <a href="/experiments/rounding/${query}#winner-check">${t("Check the measurement","측정 근거 보기")} →</a>
    </div>
    <p>${t("The question index uses the first sentence of each answer. Link the claim in the essay to its matching test in the record. Keep both languages on the same inputs, units and selection rule.",
    "답변의 첫 문장은 질문 목록에도 그대로 실린다. 기술 글에서 결과를 언급한 자리에 해당 실험을 연결한다. 한영 원고에서 입력과 단위, 표본을 고른 조건을 맞춘다.")}</p>
    <h2 id="comparisons">${t("Choosing a figure","비교할 대상에 맞춰 그림 고르기")}</h2>
    <p>${t("Use matched points to compare two measurements of the same item. To find the operation that changed a result, follow one input down both paths. Keep the comparison visible before playback.",
    "같은 대상을 두 번 쟀다면 두 측정값을 점 하나로 짝짓는다. 어느 연산에서 결과가 달라졌는지 찾을 때는 입력 하나를 두 경로로 따라간다. 재생을 누르기 전에도 결과가 보여야 한다.")}</p>`;
}

function downloads(ko) {
  const t = (en, kr) => ko ? kr : en;
  const lang = t("en", "ko"), query = t("", "?lang=ko");
  const charts = `charts.${lang}.html`, space = `spatial.${lang}.html`;
  return `<h2 id="inks">${t("Figure palette","그림 색상표")}</h2>
    <p>${t("Keep the reference in ink, supporting observations in gray and the change in site blue. A copper marker locates a selected observation or an exception. Shape and line style preserve the distinction in grayscale.",
      "기준은 먹색, 주변 데이터는 회색, 달라진 값은 사이트 블루로 그린다. 선택한 위치나 예외는 구릿빛으로 표시했다. 흑백에서도 읽히도록 점 모양이나 선 종류로 한 번 더 구분한다.")}</p>
    ${palette(ko)}
    <h2 id="downloads">${t("Reusable files","템플릿 내려받기")}</h2>
    <p>${t("The figure files work offline. In the chart editor, replace the example data and save the JSON to keep your changes. Both tools export the current view as SVG or PNG.",
    "그림 HTML 파일은 오프라인에서도 열린다. 차트 편집기에서 예시 데이터를 바꾼 뒤 JSON을 저장하면 수정한 내용을 보관할 수 있다. 두 도구 모두 현재 그림을 SVG나 PNG로 저장한다.")}</p>
    <details class="guide">
      <summary>${t("How to use your own data","내 실험에 맞게 고치는 법")}</summary>
      <p>${t(
        "To reproduce the six views offline, save the HTML and open it in a browser. Each figure reads from the embedded <code>observations</code> object. The JSON includes the eight loss grids, per-position angles and tie masks, paired observations, the two-logit sweep and the three-logit example.",
        "여섯 그림을 오프라인에서 보려면 HTML을 저장해 브라우저에서 연다. 각 그림은 파일 안의 <code>observations</code>에서 값을 읽는다. JSON에는 손실 곡면 여덟 개, 위치별 각도와 동점 여부, 짝지은 측정값, 두 로짓 실험과 세 로짓 예시가 들어 있다.")}</p>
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
      <dt><a href="post.html${query}">${t("Experiment template","실험 글 양식")}</a></dt>
      <dd><a download href="template.zip">${t("Starter project","실험 폴더")} · ZIP ↓</a><a download href="tech.md">EN · MD ↓</a><a download href="tech.ko.md">한국어 · MD ↓</a></dd>
      <dt><a href="experiment.html${query}">${t("Worked experiment","실행 예시")}</a></dt>
      <dd><a download href="offset-study.zip">${t("Full project","원고·코드·측정값")} · ZIP ↓</a></dd>
      <dt><a href="essay.html${query}">${t("Worked essay","기술 글 예시")}</a></dt>
      <dd><a download href="precision-example.md">English · Markdown ↓</a><a download href="precision-example.ko.md">한국어 · Markdown ↓</a></dd>
      <dt><a href="essay-draft.html${query}">${t("Essay outline","기술 글 작성 틀")}</a></dt>
      <dd><a download href="essay.md">English · Markdown ↓</a><a download href="essay.ko.md">한국어 · Markdown ↓</a></dd>
      <dt>${t("Six figures","그림 6개 원본")}</dt>
      <dd><a download href="figures.${lang}.html">HTML ↓</a><a download href="lab-data.json">JSON ↓</a></dd>
      <dt><a href="${charts}">${t("Chart editor","차트 편집기")}</a></dt>
      <dd><a download href="${charts}" aria-label="${t('Chart editor HTML','차트 편집기 HTML')}">HTML ↓</a><a download href="charts.json" aria-label="${t('Chart data JSON','차트 데이터 JSON')}">JSON ↓</a></dd>
      <dt><a href="${space}">${t("2D·3D viewer","2D·3D 뷰어")}</a></dt>
      <dd><a download href="${space}" aria-label="${t('Spatial viewer HTML','2D·3D 뷰어 HTML')}">HTML ↓</a><a download href="spatial.json" aria-label="${t('Spatial inputs JSON','2D·3D 입력 JSON')}">JSON ↓</a></dd>
    </dl>
    <p class="design-references">${t("Visual references","그림 구성에 참고한 글")} · Wenhao Chai, <a href="https://wenhaochai.com/exps/pretrain-practice-template.html">Experiment Template</a>, <a href="https://wenhaochai.com/blogs/agentic-ppl.html">AgenticPPL</a>, <a href="https://wenhaochai.com/blogs/swe-pretrain.html">SWE-PreTrain</a> · Lilian Weng, <a href="https://lilianweng.github.io/posts/2023-06-23-agent/">LLM Powered Autonomous Agents</a>, <a href="https://lilianweng.github.io/posts/2021-07-11-diffusion-models/">What are Diffusion Models?</a></p>`;
}

function templateEdition(data, tools, ko) {
  const t = (en, kr) => ko ? kr : en;
  return `<div class="exp-edition" lang="${t('en','ko')}">
  <h1 class="post-title">${title(ko)}</h1>
  <p class="exp-subtitle">${t(
    `Explore six figures from <a href="${essayURL(ko)}#gradients">The Illusion of Precision</a>, then trace each answer in a worked experiment back to its code and data.`,
    `<a href="${essayURL(ko)}#gradients">정밀도라는 착각</a>의 여섯 그림을 직접 조작해 보고, 실험 글에서 각 답을 뒷받침하는 코드와 측정값을 확인할 수 있다.`)}</p>
  <div class="post-content">
    <div class="design-tools" id="examples">
      <nav aria-label="${t('Examples','그림 예시')}">
        <a href="post.html${t("","?lang=ko")}">${t("Experiment template","실험 글 양식")}</a>
        <a href="experiment.html${t("","?lang=ko")}">${t("Worked example","실행 예시")}</a>
        <a href="essay.html${t("","?lang=ko")}">${t("Essay","기술 글")}</a>
        <a href="#comparisons">${t("Figures","그림")}</a>
        <a href="#surface">2D·3D</a>
        <a href="#inks">${t("Palette","색상표")}</a>
        <a href="#downloads">${t("Files ↓","파일 ↓")}</a>
      </nav>
      <label><input type="checkbox" id="monochrome"> ${t("Grayscale","흑백으로 보기")}</label>
    </div>
    ${examples(data, tools, ko, false)}
    ${downloads(ko)}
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
<script>${tools.lab.js}</script>
</html>\n`;
}

export function buildGuide(data) {
  const ink = Object.fromEntries(colors.map(c=>[c.key,c.hex]));
  const tools = buildTools(ink,paletteCSS);
  tools.lab=buildLab(tools,data.records.find(r=>r.key==="toy").table,ink);
  const files = {
    ...tools.files, "palette.css":paletteCSS, "palette.svg":paletteSVG(false), "palette.ko.svg":paletteSVG(true),
    "figures.en.html":standalone(data,tools,false), "figures.ko.html":standalone(data,tools,true),
    "plot-pairs.en.py":plotScript(false), "plot-pairs.ko.py":plotScript(true),
    "tech.md":read("tech.md"), "tech.ko.md":read("tech.ko.md"),
    "essay.md":read("essay.md"), "essay.ko.md":read("essay.ko.md"),
    "precision-example.md":read("precision-example.md"),
    "precision-example.ko.md":read("precision-example.ko.md")
  };
  // The downloadable check is the exact code printed in both editions.
  const check = name => [...files[name].matchAll(/```python\n([\s\S]*?)\n```/g)].map(block=>block[1]).join("\n\n");
  const script = check("precision-example.md");
  if (!script || script!==check("precision-example.ko.md")) throw new Error("Align the Paris controls in both essays.");
  files["paris-check.py"] = script+"\n";
  return { files, en:templateEdition(data,tools,false), ko:templateEdition(data,tools,true) };
}
