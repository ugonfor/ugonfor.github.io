// The repository is public. Keep viewer bundles and their navigation data
// encrypted in git. Pages itself is unlisted and accessible to link holders.
import {createCipheriv, createDecipheriv, createHash, randomBytes} from "node:crypto";
import {readFileSync, writeFileSync} from "node:fs";
import {resolve, dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {gzipSync, gunzipSync} from "node:zlib";

const bundle = new URL("../.github/notebook-tools.enc", import.meta.url);
const algorithm = "aes-256-gcm";

function readKey(hex) {
  if (!/^[a-f0-9]{64}$/i.test(hex)) throw new Error("Invalid notebook tools key.");
  return Buffer.from(hex, "hex");
}

function validate(pages) {
  const used = new Set();
  if (!Array.isArray(pages) || !pages.length) throw new Error("Empty tool bundle.");
  for (const {route, label, detail, html} of pages) {
    if (!/^(?:[a-z0-9][a-z0-9-]*\/){1,2}$/.test(route) || used.has(route))
      throw new Error("Expected unique, relative notebook routes.");
    used.add(route);
    if (![label,detail].every(pair => Array.isArray(pair) && pair.length === 2 &&
        pair.every(value => typeof value === "string" && value.length > 0 && value.length < 120)))
      throw new Error("Missing bilingual tool metadata.");
    if (!html.startsWith("<!doctype html>") ||
        !html.includes('<meta name="robots" content="noindex, nofollow, noarchive">') ||
        !html.includes('<meta name="referrer" content="no-referrer">') ||
        !html.includes("connect-src 'none'"))
      throw new Error("Missing viewer privacy settings.");
  }
  return pages;
}

export function sealTools(pages, key) {
  const payload = gzipSync(JSON.stringify(validate(pages)), {level: 7});
  const nonce = randomBytes(12);
  const cipher = createCipheriv(algorithm, readKey(key), nonce);
  const body = Buffer.concat([cipher.update(payload), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), body]);
}

export function notebookTools(indexPath, key, read = () => readFileSync(bundle)) {
  if (!indexPath || !key) return [];
  const data = read();
  const cipher = createDecipheriv(algorithm, readKey(key), data.subarray(0,12));
  cipher.setAuthTag(data.subarray(12,28));
  const payload = Buffer.concat([cipher.update(data.subarray(28)), cipher.final()]);
  const pages = validate(JSON.parse(gunzipSync(payload, {maxOutputLength:128 * 1024 * 1024})));
  return pages.map(page => ({...page, digest:createHash("sha256").update(page.html).digest("hex")}));
}

// Run locally with an external manifest. Only the authenticated ciphertext is tracked.
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const manifest = resolve(process.argv[2]);
  const pages = JSON.parse(readFileSync(manifest,"utf8")).map(({file,route,label,detail}) =>
    ({route,label,detail,html:readFileSync(resolve(dirname(manifest),file),"utf8")}));
  const key = process.env.NOTEBOOK_TOOLS_KEY;
  const sealed = sealTools(pages,key);
  const copy = notebookTools(true, key, () => sealed);
  if (copy.some((page,i) => page.html !== pages[i].html)) throw new Error("Bundle verification failed.");
  writeFileSync(bundle,sealed);
}
