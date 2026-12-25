// Run with node --test scripts/experiment-template.test.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {unzipSync} from "fflate";
import {plannedRuns,totals} from "../templates/experiment/record.mjs";
import {projectZip} from "../templates/experiment/archive.mjs";
import {readDraft,techPage} from "../templates/tech.mjs";
import {buildTools} from "../templates/figures/build.mjs";

const source=name=>fileURLToPath(new URL("../templates/"+name,import.meta.url));
const read=name=>readFileSync(source(name));
const plan=JSON.parse(read("offset-study/plan.json"));
const measured=JSON.parse(read("offset-study/results.json"));
const page=(name,listed=false)=>techPage({...readDraft(source(name+".md")),listed},body=>body);

test("the guide is a draft, and the measured example is complete in both languages",()=>{
  const blank=page("tech");
  assert.match(blank,/0 \/ 3/);
  assert.doesNotMatch(blank,/class="q-inspect"/);
  assert.throws(()=>page("tech",true),/finish all runs/);
  const example=page("offset-study",true);
  const [en,ko]=example.split('<template id="translation-source">');
  for(const edition of [en,ko]){
    assert.match(edition,/4 \/ 4/);
    assert.equal((edition.match(/class="q-stages"/g)||[]).length,4);
    const record=edition.split('<h2 id="record">')[1];
    assert.equal((record.match(/data-figures=/g)||[]).length,4);
    assert.equal((record.match(/data-figures="1 2"/g)||[]).length,1);
  }
});

test("the two downloads include only the paired source, plan, runner and any observed data",()=>{
  for(const blank of [true,false]){
    const zip=unzipSync(projectZip(blank));
    const name=blank?"tech":"offset-study", slug=blank?"new-study":name;
    const files=[".md",".ko.md","/plan.json","/run.py",...(blank?[]:["/results.json"])];
    assert.equal(Object.keys(zip).length,files.length);
    for(const file of files)assert.ok(read(name+file).equals(zip[(file.startsWith(".")?"2026-12-25-":"")+slug+file]));
  }
});

test("all measured scores agree with the BF16 midpoint and loss identities",()=>{
  const runs=plannedRuns(plan,measured,true);
  for(const run of runs){
    const delta=1/run.params.denominator;
    for(const id of run.figures){
      const pts=run.points[id][run.id];
      assert.equal(pts.length,33);
      for(const [i,[x,y]] of pts.entries()){
        const [input,,end]=run.frames[id][run.id][i];
        assert.deepEqual(input,[x+delta,x]);
        const gap=run.params.center||x<256*delta?delta:0;
        assert.equal(end[0]-end[1],gap);
        const expected=id===1?Math.log(1+Math.exp(-gap)):gap;
        assert.ok(Math.abs(y-expected)<1e-14);
      }
    }
  }
});

test("missing, stale, repeated and non-finite measurements cannot be published",()=>{
  const partial={records:measured.records.slice(0,1)};
  assert.equal(plannedRuns(plan,partial,false).filter(r=>r.status==="Planned").length,3);
  assert.throws(()=>plannedRuns(plan,partial,true),/finish all runs/);
  for(const edit of [
    rows=>rows.push(rows[0]), rows=>rows[0].params.denominator++,
    rows=>rows[1].points[1].main[0][1]=NaN, rows=>rows[0].frames[1].base.pop(),
    rows=>rows[1].points[1].main[1][0]=0, rows=>rows[1].figures.pop(),
  ]){
    const data=structuredClone(measured);
    edit(data.records);
    assert.throws(()=>plannedRuns(plan,data,true),/Experiment plan/);
  }
  const cost=totals([{status:"Finished",seconds:3600,gpus:2,device:"H100"},{status:"Failed",seconds:7}],false);
  assert.match(cost,/1 \/ 2 · 2 H100·h/);
  assert.match(cost,/Other compute · 7 s/);
});

test("every replay grid agrees with the full-vocabulary loss and each pairing is unique",()=>{
  const {labData}=buildTools({ink:"#131215",gray:"#CBCBCC",accent:"#29549b"},"");
  for(const {mesh,rows} of labData.frames){
    const origin=(-mesh.y0/mesh.h)*mesh.nx-mesh.x0/mesh.h;
    assert.ok(Math.abs(mesh.loss[origin]-rows[0].ce)<1e-7);
    assert.equal(rows[1].degrees,0);
    assert.ok(Math.abs(rows[2].degrees-rows[3].degrees)<1e-8);
  }
  assert.equal(new Set(labData.pairs.map(r=>r[0])).size,1046);
  assert.equal(labData.population.length,8);
  assert.equal(labData.population[7].angles.filter((a,i)=>a>10&&labData.population[7].ties[i]==="0").length,184);
});
