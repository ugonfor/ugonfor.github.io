// Build the downloadable readers and the guide's stills from the same inputs.
// The renderers come from ugonfor-figures. Neither CI nor the readers need the
// local skill, a network connection, or a copy of its sample measurements.
import { readFileSync } from "node:fs";
import { createFigures, exportFigure } from "./figures.mjs";
import { mountFigures } from "./reader.mjs";
import { createSpace } from "./space.mjs";
import { mountSpace } from "./spatial-reader.mjs";
import { parisReplay, gradientPlot } from "./precision.mjs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const json = value => JSON.stringify(value).replaceAll("<", "\\u003c");
const evidence = "assets/files/precision/evidence/";

// These replay exports contain only numeric fields. The full precision angles
// live in the CSV, while the experiment's UI data supplies the token labels.
function rows(name) {
  const [header, ...lines] = read("../../" + evidence + name + ".csv").trim().split(/\r?\n/);
  const keys = header.split(",");
  return lines.map(line => {
    const cells = line.split(",");
    if (cells.length !== keys.length || cells.some(s => !s || !Number.isFinite(Number(s)))) {
      throw new Error("Unexpected replay data in " + name);
    }
    return Object.fromEntries(keys.map((key, i) => [key, Number(cells[i])]));
  });
}

function chartData() {
  const source = "https://ugonfor.kr/" + evidence;
  const labels = JSON.parse(read("../../_posts/tech/rounding/figures.json")).pairs;
  const tokens = new Map(labels.map(([index, x, y, label]) => [index, {x, y, label}]));
  const pairs = rows("paired-positions").map(({block, position, early_deg, late_deg}) => {
    const index = 128 * block + position;
    const token = tokens.get(index);
    if (!token || Math.abs(token.x - early_deg) > 1e-6 || Math.abs(token.y - late_deg) > 1e-6) {
      throw new Error("Check the paired replay at " + index);
    }
    tokens.delete(index);
    return [block + "." + position, early_deg, late_deg, token.label];
  });
  if (tokens.size) throw new Error("Unmatched token labels in the paired replay");
  const cutoffs = [1, 5, 10];
  const counts = rows("winner-summary").map(row => {
    if (row.pre_existing_ties || row.new_ties + row.unique_winner_preserved !== row.n) {
      throw new Error("Check the winner split at step " + row.step);
    }
    return [row.step, row.n, row.unique_winner_preserved, ...cutoffs.map(v => row["unique_and_gt_" + v])];
  });
  return {
    name: "Pythia-70M · BF16", version: 1,
    diagram: {
      source: "https://ugonfor.kr/experiments/rounding/#winner-check",
      title: ["What changes when the LM head stores BF16?", "LM 헤드가 BF16으로 저장하면 무엇이 달라질까?"],
      caption: ["The angle compares two logit gradients at the same checkpoint.",
        "같은 체크포인트에서 저장 전후의 로짓 그래디언트 사이 각도를 잰다."],
      method: ["Both paths start from the same FP32 logits and target y. Evaluating both gradients in FP64 isolates the effect of storing the logits in BF16.",
        "같은 FP32 로짓과 정답 y에서 시작한다. BF16 저장의 영향만 분리하기 위해 양쪽 그래디언트를 모두 FP64로 계산했다."],
      nodes: [
        { id:"z", x:.5, y:39, w:.48, label:["LM head","LM 헤드"], note:["FP32 logits z","FP32 로짓 z"] },
        { id:"base", x:.25, y:146, w:.45, label:["Keep FP32","FP32 유지"], note:["z","z"] },
        { id:"cast", x:.75, y:146, w:.45, label:["Store in BF16","BF16 저장"], note:["Q(z)","Q(z)"] },
        { id:"g", x:.25, y:253, w:.45, label:["Reference gradient","기준 그래디언트"], note:["g = softmax(z) − e_y","g = softmax(z) − e_y"] },
        { id:"q", x:.75, y:253, w:.45, label:["After rounding","반올림 후 그래디언트"], note:["ĝ = softmax(Q(z)) − e_y","ĝ = softmax(Q(z)) − e_y"] },
        { id:"angle", x:.5, y:360, w:.5, label:["Gradient rotation","그래디언트 회전각"], note:["θ = ∠(g, ĝ)","θ = ∠(g, ĝ)"] },
      ],
      focus:"cast", edges:[["z","base"],["z","cast"],["base","g"],["cast","q"],["g","angle"],["q","angle"]],
    },
    cohort: {
      source:source+"winner-summary.csv", x:["Step","스텝"], unit:"°", cutoffs, step:90000,
      all:["Test positions","전체 위치"], excluded:["New top tie","공동 1위"], kept:["Sole winner kept","단독 1위 유지"],
      metric:["Gradient angle","회전각"],
      method:["All 2,048 positions start with a unique winner. Each checkpoint excludes new ties before counting logit gradient rotations above the selected angle. The cutoff is a reporting choice. Its effect on learning is unknown.",
        "2,048곳 모두 저장 전에는 1위가 하나였다. 각 체크포인트에서 새로 동점이 된 위치를 뺀 뒤 로짓 그래디언트 회전각이 선택한 기준을 넘은 위치를 센다. 이 각도는 집계 기준이다. 어느 정도의 회전이 학습에 영향을 주는지는 알 수 없다."],
      tree:["Can the gradient turn when the same token wins outright?", "단독 1위를 유지해도 그래디언트가 돌아갈까?"],
      trend:["How often did the angle exceed {cut}?", "회전각이 {cut}를 넘은 비율은 어떻게 달라졌을까?"],
      rows:counts,
    },
    pairs: {
      title:["The turn was larger at step 90,000 in {n} of {count} positions",
        "{count}곳 중 {n}곳에서 90,000스텝의 회전각이 더 컸다"],
      source:source+"paired-positions.csv", x:["Step 60,000","60,000스텝"], y:["Step 90,000","90,000스텝"],
      unit:"°", scale:"log", digits:3, focus:"13.99",
      method:["Each point pairs the same position across two checkpoints. The same token won outright before and after the BF16 cast at both steps. Each axis measures the turn due to that cast within one step. Labels give the target token and zero-based block.position.",
        "두 시점의 같은 위치를 한 점으로 짝지었다. 두 시점 모두 BF16 저장 전후에 같은 토큰이 단독 1위였다. 각 축은 해당 스텝에서 저장 전후의 회전각이다. 정답 토큰 옆에 블록 번호와 위치를 점으로 구분해 표시했다. 둘 다 0부터 센다."],
      rows:pairs,
    },
  };
}

// Recount all positions as well as the unique-winner subset. The headline
// changes when we change the population, even at the same reporting cutoff.
function allPositions({rows:summary, cutoffs}) {
  const vocabulary=JSON.parse(read("../../"+evidence+"pythia-tokens.json"));
  const labels=[];
  const byStep=new Map(summary.map(([step])=>[step,{all:[],kept:[],ties:[],ids:new Set()}]));
  for (const {step,block,position,label,unique_before,unique_after,new_tie,turn_deg} of rows("winner-positions")) {
    const group = byStep.get(step), id = block*128+position;
    if (!group || group.ids.has(id) || unique_before!==1 || block<0 || block>=16 || position<0 || position>=128 ||
        ![0,1].includes(unique_after) || unique_after+new_tie!==1 || turn_deg<0 || turn_deg>180) {
      throw new Error("Check the positions at step "+step);
    }
    group.ids.add(id);
    const name=vocabulary[label].replaceAll("\n","↵").replaceAll(" ","␣").replaceAll("\t","⇥");
    if(labels[id] && labels[id]!==name)throw new Error("Target changed across checkpoints at "+id);
    labels[id]=name;
    group.all[id]=turn_deg;
    group.ties[id]=new_tie;
    if (unique_after) group.kept.push(turn_deg);
  }
  const totals = new Map();
  for (const [step,n,k,...hits] of summary) {
    const {all,kept} = byStep.get(step);
    const count = values => cutoffs.map(cut=>values.filter(deg=>deg>cut).length);
    if (byStep.get(step).ids.size!==n || all.length!==n || n!==2048 || kept.length!==k || count(kept).some((v,i)=>v!==hits[i])) {
      throw new Error("Winner counts disagree with the raw rows at "+step);
    }
    totals.set(step,count(all));
  }
  const population=[...byStep].map(([step,{all,ties}])=>({step,angles:all,ties:ties.join("")}));
  return {totals, population, labels};
}

const metadata = `<meta charset="utf-8">
<meta name="robots" content="noindex">
<meta name="referrer" content="no-referrer">
<meta name="viewport" content="width=device-width, initial-scale=1">`;

// Keep the offline files self-contained. Include the first comparison even if
// script execution is disabled by the reader's file viewer.
function chartsHTML(kit, data, colors, lang, palette) {
  const plot = kit.layout(data, "diagram", kit.initial(data), lang, 650, colors);
  const script = `(()=>{\n${createFigures}\n${exportFigure}\n${mountFigures}\nmountFigures(createFigures(),${json(data)},${json(colors)},exportFigure);\n})();`;
  return read("reader.html")
    .replace("<!-- META -->", metadata)
    .replaceAll("{{lang}}", lang)
    .replace("/*PALETTE*/", () => palette)
    .replace("/*FIGURE*/", () => read("figure.css"))
    .replace("<!-- STILL -->", () => `<div class="uf-head">${plot.headline}</div>${plot.svg}<p>${plot.desc}</p>`)
    .replace("/*INIT*/", () => script);
}

function spatialHTML(space, data, colors, lang) {
  const first = space.figure({...space.initial(), scene:"tensor", lang, article:true});
  return `<!doctype html>
<html lang="${lang}"><head>
${metadata}
<title>${lang === "ko" ? "2D·3D 실험 그림" : "2D and 3D experiment figures"} · ugonfor.kr</title>
<style>html{background:white;color-scheme:light}body{margin:0;padding:clamp(16px,2.8vw,38px) clamp(16px,5.55vw,90px) 60px}
${read("spatial.css")}</style></head>
<body><main class="ugs" lang="${lang}" data-geometry="tensor" style="--ink:${colors.ink};--gray:${colors.gray};--accent:${colors.accent}">
<h1>${first.title}</h1><p>${first.intro}</p>${first.svg}<p>${first.caption}</p>
</main>
<script>(()=>{\n${createSpace}\n${mountSpace}\nmountSpace(createSpace,${json(data)},${json(colors)});\n})();</script></body></html>\n`;
}

export function buildTools(colors, palette) {
  const kit = createFigures();
  const data = kit.valid(chartData());
  const spatial = JSON.parse(read("spatial.json"));
  const space = createSpace(spatial, colors);
  const initial = kit.initial(data);
  const paris = parisReplay(space.bf16);
  const {totals,population,labels}=allPositions(data.cohort);
  const steps = population.map(r=>r.step);
  const pairs=data.pairs.rows.map(([key,x,y])=>{
    const [block,j]=key.split(".").map(Number), id=128*block+j;
    for(const [i,a] of [[4,x],[5,y]]){
      if(population[i].ties[id]!=="0" || Math.abs(population[i].angles[id]-a)>1e-6)throw new Error("Unmatched rotation at "+key);
    }
    return [id,x,y];
  });
  if(steps.join()!==paris.frames.map(f=>f.step).join() || pairs.length!==1046 ||
    pairs.some(([,x,y])=>Math.min(x,y)<.004 || Math.max(x,y)>16) ||
    population.some(r=>r.angles.some(v=>v>45)))throw new Error("Review checkpoint and plot domains.");
  const labData={population,labels,pairs,frames:paris.frames,spatial};
  const {cutoffs} = data.cohort;
  // The worked Markdown uses this selection for its second figure.
  const sample = data.cohort.rows.find(row=>row[0]===143000);
  const ten = cutoffs.indexOf(10);
  if (!sample || ten<0 || sample[1]!==2048 || sample[2]!==299 ||
      sample[3+ten]!==184 || totals.get(143000)[ten]!==1342) {
    throw new Error("Review the population and counts in both essay examples.");
  }
  const replay = data.cohort.rows[initial.step];
  const focus = data.pairs.rows[initial.point];
  const exceptions = data.pairs.rows.filter(row => row[2] < row[1]);
  // Editorial examples refer to this constructed row and this replay. Fail
  // visibly if selecting a different dataset would invalidate the captions.
  if (!space.stats().witness || replay[0] !== 90000 || focus[3] !== "ble" || exceptions.length !== 1) {
    throw new Error("Review the worked examples in the experiment template.");
  }
  const style = read("ugonfor.mplstyle").replaceAll("29549B", colors.accent.slice(1).toUpperCase());
  const files = {
    "ugonfor.mplstyle":style,
    "charts.json":JSON.stringify(data, null, 2)+"\n",
    "spatial.json":read("spatial.json"),
  };
  const examples = {};
  for (const lang of ["en", "ko"]) {
    files[`charts.${lang}.html`] = chartsHTML(kit, data, colors, lang, palette);
    files[`spatial.${lang}.html`] = spatialHTML(space, spatial, colors, lang);
    // The narrow drawings move annotations under the plot instead of shrinking type.
    const example = examples[lang] = {};
    function picture(id, large, small) {
      const file = id+"."+lang;
      files[file+".svg"] = large.svg+"\n";
      files[file+".small.svg"] = small.svg+"\n";
      return { file, large, small, alt:kit.safe(large.desc || large.intro+" "+large.caption) };
    }
    const plot = compact => gradientPlot(paris, lang, compact, colors);
    example.paris = picture("paris", plot(false), plot(true));
    example.cutoffs = steps.flatMap(checkpoint => {
      const step = data.cohort.rows.findIndex(r=>r[0]===checkpoint);
      const name = checkpoint===90000 ? "tree-" : "tree-"+checkpoint+"-";
      return cutoffs.map((cutoff, cut) => {
        const tree = width => kit.layout(data, "tree", {...initial,step,cut}, lang, width, colors);
        const all = totals.get(checkpoint)[cut];
        const large=tree(650);
        // Preserve the existing downloadable SVG URLs. The linked view
        // recomputes all eight checkpoints at the selected threshold.
        const view=[90000,120000,143000].includes(checkpoint)?picture(name+cutoff,large,tree(340)):{large};
        return {checkpoint, cutoff, all, key:checkpoint+"-"+cutoff, ...view};
      });
    });
    const scatter = width => kit.layout(data, "pairs", initial, lang, width, colors);
    example.pairs = picture("pairs", scatter(650), scatter(340));
    const surface = compact => space.figure({...space.initial(), scene:"surface", lang, article:true}, compact);
    example.surface = picture("surface", surface(false), surface(true));
  }
  return {files, labData, examples, steps, cutoffs, paris, focus, exception:exceptions[0], num:kit.num, pct:kit.pct};
}
