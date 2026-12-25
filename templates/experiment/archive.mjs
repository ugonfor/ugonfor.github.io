import { readFileSync } from "node:fs";
import { zipSync } from "fflate";

// Bundle an explicit list only. No working directory, logs or credentials.
export function projectZip(guide) {
  const input=guide?"tech":"offset-study";
  const slug=guide?"new-study":input;
  const source=(suffix)=>readFileSync(new URL("../"+input+suffix,import.meta.url));
  const parts={};
  for(const suffix of [".md",".ko.md"])parts["2026-12-25-"+slug+suffix]=source(suffix);
  for(const file of guide?["plan.json","run.py"]:["plan.json","run.py","results.json"]){
    parts[slug+"/"+file]=source("/"+file);
  }
  return zipSync(parts,{level:8,mtime:new Date(2026,11,25,0,0,0)});
}
