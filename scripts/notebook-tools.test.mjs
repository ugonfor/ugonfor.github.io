import {test} from "node:test";
import assert from "node:assert/strict";
import {randomBytes,createHash} from "node:crypto";
import {notebookTools,sealTools} from "./notebook-tools.mjs";

const key = randomBytes(32).toString("hex");
const html = `<!doctype html><meta name="robots" content="noindex, nofollow, noarchive">
  <meta name="referrer" content="no-referrer"><meta http-equiv="Content-Security-Policy" content="connect-src 'none'">`;
const page = {route:"sample/",label:["Example","예시"],detail:["Test","시험"],html};

test("missing configuration never reads or publishes the notebook tools",()=>{
  const fail = () => assert.fail("Bundle should not be read");
  assert.deepEqual(notebookTools(undefined,key,fail),[]);
  assert.deepEqual(notebookTools("/example/",undefined,fail),[]);
});

test("only the configured bundle is published with intact page bytes",()=>{
  const data = sealTools([page],key);
  const open = () => notebookTools("/example/",key,()=>data);
  assert.deepEqual(open(),[{...page,digest:createHash("sha256").update(html).digest("hex")}]);
  data[data.length-1] ^= 1;
  assert.throws(open);
});

test("reject public, duplicate and escaping routes or missing privacy settings",()=>{
  for (const route of ["/public/","../","sample/../../","//example.com/","a/b/c/"]) {
    assert.throws(()=>sealTools([{...page,route}],key));
  }
  assert.throws(()=>sealTools([page,page],key));
  assert.throws(()=>sealTools([{...page,html:html.replace("noindex","index")}],key));
});
