#!/usr/bin/env node
// build-html.mjs: Jekyll을 대체하는 정적 사이트 빌더
// _posts/ 스캔 → front matter 파싱 → markdown→HTML → dist/에 출력

import { readFileSync, writeFileSync, mkdirSync, cpSync, existsSync, readdirSync, statSync, rmSync } from "node:fs";
import { resolve, dirname, basename, join, extname, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { techPage, previewTechPost, buildExperiments, readDraft } from "../templates/tech.mjs";
import matter from "gray-matter";
import { marked } from "marked";

import { site, mainLinks, articleNav } from "./site-config.mjs";
import { notebookTools } from "./notebook-tools.mjs";

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, "..");
const DIST = resolve(ROOT, "dist");
const indexPath = process.env.NOTEBOOK_INDEX_PATH?.trim();

// Build timestamp for cache busting
const BUILD_TS = Math.floor(Date.now() / 1000);

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function ensureDir(dir) {
  mkdirSync(dir, { recursive: true });
}

/** Zero-padded two digits */
function pad2(n) {
  return String(n).padStart(2, "0");
}

/** Format date as "2026년 02월 18일" */
function formatDateKR(date) {
  return `${date.getFullYear()}년 ${pad2(date.getMonth() + 1)}월 ${pad2(date.getDate())}일`;
}

/** Format date as ISO 8601 with +09:00 offset */
function dateToXmlSchema(date) {
  const y = date.getFullYear();
  const mo = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  const h = pad2(date.getHours());
  const mi = pad2(date.getMinutes());
  const s = pad2(date.getSeconds());
  return `${y}-${mo}-${d}T${h}:${mi}:${s}+09:00`;
}

/** Read a source file relative to ROOT */
function readSrc(relPath) {
  return readFileSync(resolve(ROOT, relPath), "utf-8");
}

/** Write a dist file, creating directories as needed */
function writeDist(relPath, content) {
  // Only the notebook index may include its own URL, e.g. in its canonical tag.
  if (indexPath && typeof content === "string" && relPath !== indexPath.slice(1) + "index.html" && content.includes(indexPath)) {
    throw new Error("Unexpected notebook index URL outside its index.");
  }
  const abs = resolve(DIST, relPath);
  ensureDir(dirname(abs));
  writeFileSync(abs, content, "utf-8");
}

// ---------------------------------------------------------------------------
// Layout renderer: reproduces _layouts/default.html
// ---------------------------------------------------------------------------

/**
 * @param {string} content - Inner HTML content
 * @param {object} opts
 * @param {string} [opts.title] - Page title
 * @param {boolean} [opts.compactNav] - Show only Home, Writing, and X
 * @param {boolean} [opts.hideHeader] - Hide sidebar header
 * @param {boolean} [opts.isPost] - Is a post page (loads post.css, hides header)
 * @param {boolean} [opts.loadPostCss] - Force load post.css
 * @param {boolean} [opts.unlisted] - Direct links only, including draft previews
 * @param {string} [opts.extraHead] - Extra HTML for <head>
 * @param {string} [opts.ogImage] - OG image path (absolute)
 * @param {string} [opts.ogDescription] - OG description override
 */
function renderLayout(content, opts = {}) {
  const { title, compactNav, hideHeader, isPost, loadPostCss, extraHead, isHomepage, ogImage, ogDescription } = opts;

  // Title logic: homepage → "SiteName | Affiliation", page → "PageTitle | SiteName", else → "SiteName"
  let titleTag = site.title;
  if (isHomepage && site.affiliation) {
    titleTag = `${site.title} | ${site.affiliation}`;
  } else if (title) {
    titleTag = `${title} | ${site.title}`;
  }

  // Post CSS (for post layout or pages with load_post_css)
  const postCss =
    isPost || loadPostCss
      ? `\n    <link rel="stylesheet" href="/assets/css/post.css?v=${BUILD_TS}">`
      : "";

  // Header section
  let headerHtml = "";
  if (!hideHeader && !isPost) {
    headerHtml = `
      <header>
        ${site.avatar ? `<a class="image avatar"><img src="${site.avatar}" alt="avatar" /></a>` : ""}

        <h1>${site.title}</h1>

        ${site.position ? `<position style="font-size:1.10rem;">${site.position}</position>\n          <br>` : ""}
        ${site.affiliation ? `<a href="${site.affiliation_link}" rel="noopener">\n            <autocolor>${site.affiliation}</autocolor>\n          </a>\n          <br>` : ""}
        ${site.email ? `<email>${site.email}</email>` : ""}
        <div class="social-icons">
          ${!compactNav && site.google_scholar ? `<a style="margin: 0 5px 0 0" href="${site.google_scholar}">\n              <i class="ai ai-google-scholar" style="font-size:1.2rem"></i>\n            </a>  ` : ""}
          ${!compactNav && site.cv_link ? `<a style="margin: 0 5px 0 0" href="${site.cv_link}">\n              <i class="ai ai-cv" style="font-size:1.3rem;"></i>\n            </a>` : ""}
          ${!compactNav && site.github_link ? `<a style="margin: 0 5px 0 0" href="${site.github_link}">\n              <i class="fab fa-github"></i>\n            </a>` : ""}
          ${!compactNav && site.linkedin ? `<a style="margin: 0 5px 0 0" href="${site.linkedin}">\n              <i class="fab fa-linkedin"></i>\n            </a>` : ""}
        </div>
      </header>`;
  }

  return `<!DOCTYPE html>
<html lang="en-US">
  <head>
    <meta charset="UTF-8">
    <meta http-equiv="X-UA-Compatible" content="IE=edge">
    <meta name="viewport" content="width=device-width, initial-scale=1">
    <title>${titleTag}</title>${opts.unlisted ? `
    <meta name="robots" content="noindex">
    <meta name="referrer" content="no-referrer">` : ""}
    <meta name="description" content="${ogDescription || site.description}">
    <meta name="keywords" content="${site.keywords}">
    <link rel="canonical" href="${opts.permalink || site.canonical}"/>

    <!-- Open Graph -->
    <meta property="og:title" content="${titleTag}">
    <meta property="og:description" content="${ogDescription || site.description}">
    <meta property="og:type" content="website">
    <meta property="og:url" content="${opts.permalink || site.canonical}">
    ${ogImage ? `<meta property="og:image" content="${site.canonical}${ogImage}">
    <meta property="og:image:width" content="${opts.ogWidth || 1024}">
    <meta property="og:image:height" content="${opts.ogHeight || 1024}">
    <meta name="twitter:image" content="${site.canonical}${ogImage}">${opts.ogAlt ? `
    <meta property="og:image:alt" content="${opts.ogAlt}">
    <meta name="twitter:image:alt" content="${opts.ogAlt}">` : ""}` : ""}
    <meta name="twitter:card" content="${ogImage ? "summary_large_image" : "summary"}">
    <meta name="twitter:title" content="${titleTag}">
    <meta name="twitter:description" content="${ogDescription || site.description}">

    <link rel="icon" media="(prefers-color-scheme:dark)" href="${site.favicon_dark || site.favicon}" type="image/png" />
    <link rel="icon" media="(prefers-color-scheme:light)" href="${site.favicon}" type="image/png" />
    <script src="/assets/js/favicon-switcher.js" type="application/javascript"></script>

    ${opts.unlisted ? "" : `<!-- 외부 아이콘 스타일 -->
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/academicons/1.8.6/css/academicons.min.css" integrity="sha256-uFVgMKfistnJAfoCUQigIl+JfUaP47GrRKjf6CTPVmw=" crossorigin="anonymous">
    <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.4.2/css/all.min.css" integrity="sha512-z3gLpd7yknf1YoNbCzqRKc4qyor8gaKU1qmn+CShxbuBusANI9QpRohGBreCFkKxLhei6S9CQXFEbbKuqLg0DA==" crossorigin="anonymous" referrerpolicy="no-referrer" />`}

    <!-- 공통 스타일시트 -->
    <link rel="stylesheet" href="/assets/css/top-menu.css?v=${BUILD_TS}">
    <link rel="stylesheet" href="/assets/css/font.css?v=${BUILD_TS}">
    <link rel="stylesheet" href="/assets/css/style-no-dark-mode.css?v=${BUILD_TS}">
    <link rel="stylesheet" href="/assets/css/custom-theme.css?v=${BUILD_TS}">

    ${extraHead || ""}${postCss}
  </head>
  ${isPost ? "" : `<nav class="top-menu" aria-label="Site navigation">
    <ul>
      ${compactNav ? "" : `<li><a href="/" class="top-name">${site.title}</a></li>`}
      ${mainLinks.map(([label, url]) => `<li><a href="${url}">${label}</a></li>`).join("\n      ")}
      ${!compactNav && site.cv_link ? `<li><a href="/${site.cv_link}">CV</a></li>` : ""}
      ${!compactNav && site.google_scholar ? `<li><a href="${site.google_scholar}">Scholar</a></li>` : ""}
      ${!compactNav && site.github_link ? `<li><a href="${site.github_link}">GitHub</a></li>` : ""}
      ${!compactNav && site.linkedin ? `<li><a href="${site.linkedin}">LinkedIn</a></li>` : ""}
    </ul>
  </nav>`}
  <body>

    <div class="wrapper">
      <!-- 공통 헤더 -->${headerHtml}

      <!-- 페이지별 콘텐츠 영역 -->
      <section>
        ${content}
      </section>

      <!-- 공통 푸터 -->
      <footer>
        <p>&copy; ${new Date().getFullYear()} ${site.title}</p>
      </footer>
    </div>

    ${opts.unlisted ? "" : `<script src="https://cdn.jsdelivr.net/npm/mermaid@10/dist/mermaid.min.js"></script>
    <script>mermaid.initialize({startOnLoad:true, theme:'neutral', securityLevel:'loose'});</script>`}
  </body>
</html>
`;
}

// ---------------------------------------------------------------------------
// Post scanning
// ---------------------------------------------------------------------------

function scanPosts() {
  const postsDir = resolve(ROOT, "_posts");
  const posts = [];

  function walk(dir) {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry);
      const st = statSync(full);
      if (st.isDirectory()) {
        walk(full);
      } else if (extname(entry) === ".md") {
        const raw = readFileSync(full, "utf-8");
        const { data, content } = matter(raw);

        // Each bilingual article has a single URL and a single list entry.
        if (["experiment-translation", "essay-translation"].includes(data.layout)) continue;

        // Parse date from front matter or filename
        let date;
        if (data.date) {
          date = new Date(data.date);
        } else {
          // Fallback: parse from filename YYYY-MM-DD-slug.md
          const match = basename(entry).match(/^(\d{4})-(\d{2})-(\d{2})/);
          if (match) {
            date = new Date(`${match[1]}-${match[2]}-${match[3]}T00:00:00+09:00`);
          } else {
            date = new Date();
          }
        }

        const updated = data.updated ? new Date(data.updated) : null;
        if (updated && (Number.isNaN(updated.getTime()) || updated < date)) {
          throw new Error(`Invalid updated date in ${relative(ROOT, full)}`);
        }

        const categories = data.categories || [];
        const tags = data.tags || [];
        const title = data.title || basename(entry, ".md");
        const listed = data.listed || false;
        const publishToNotebook = data.publishToNotebook === true;
        if (publishToNotebook && (data.listed !== false || data.layout !== "experiment" ||
            data.reproduction !== true || data.notebookFor !== undefined || data.keepDatedUrl ||
            !existsSync(full.replace(/\.md$/, ".ko.md")))) {
          throw new Error("Notebook publication requires an unlisted bilingual experiment with an archive.");
        }
        const author = data.author === "agent" ? "agent" : "human";
        const thumbnail = data.thumbnail || "";

        // URL pattern: /{cat0}/{cat1}/{YYYY}/{MM}/{DD}/{slug}.html
        // slug = filename without date prefix
        const slug = basename(entry, ".md").replace(/^\d{4}-\d{2}-\d{2}-/, "");
        const catPath = categories.join("/");
        const datePath = `${date.getFullYear()}/${pad2(date.getMonth() + 1)}/${pad2(date.getDate())}`;
        const url = catPath
          ? `/${catPath}/${datePath}/${slug}.html`
          : `/${datePath}/${slug}.html`;

        posts.push({
          title,
          date,
          updated,
          categories,
          tags,
          listed,
          publishToNotebook,
          author,
          thumbnail,
          shareImage: data.shareImage,
          url,
          slug,
          layout: data.layout,
          notebookFor: data.notebookFor,
          keepDatedUrl: data.keepDatedUrl === true,
          reproduction: data.reproduction === true,
          subtitle: data.subtitle,
          takeaway: data.takeaway,
          markdownContent: content,
          srcPath: full,
        });
      }
    }
  }

  walk(postsDir);

  // Sort by date descending (newest first), same as Jekyll
  posts.sort((a, b) => b.date - a.date);

  return posts;
}

// ---------------------------------------------------------------------------
// Post HTML generation
// ---------------------------------------------------------------------------

function renderPostPage(post, prevPost, nextPost) {
  if (post.layout === "essay") return techPage(post, renderLayout);
  const htmlContent = marked.parse(post.markdownContent);
  const thumbnailHtml = post.thumbnail
    ? `<figure class="post-thumbnail">
    <img src="${post.thumbnail}" alt="" loading="eager">
  </figure>`
    : "";

  // Categories badges
  const categoriesHtml = post.categories.length > 0
    ? post.categories.map((c) => `<span class="post-category">${c}</span>`).join("\n        ")
    : "";

  // Tags
  const tagsHtml = post.tags.length > 0
    ? `<div class="post-tags">\n      ${post.tags.map((t) => `<span class="post-tag">#${t}</span>`).join("\n      ")}\n    </div>`
    : "";

  // Prev/next nav: Jekyll's previous/next is chronologically adjacent
  // In Jekyll, "previous" = older post, "next" = newer post
  const prevNav = prevPost
    ? `<a href="${prevPost.url}" class="post-nav-card post-nav-prev">
        <span class="post-nav-label">&larr; 이전 글</span>
        <span class="post-nav-title">${prevPost.title}</span>
      </a>`
    : `<span class="post-nav-card post-nav-placeholder"></span>`;

  const nextNav = nextPost
    ? `<a href="${nextPost.url}" class="post-nav-card post-nav-next">
        <span class="post-nav-label">다음 글 &rarr;</span>
        <span class="post-nav-title">${nextPost.title}</span>
      </a>`
    : `<span class="post-nav-card post-nav-placeholder"></span>`;

  const inner = `<article class="post-article">
  ${articleNav}

  <!-- 포스트 헤더 -->
  <h1 class="post-title">${post.title}</h1>

  <div class="post-meta">
    <time datetime="${dateToXmlSchema(post.date)}">
      ${formatDateKR(post.date)}
    </time>${post.updated ? `
    <span>Updated <time datetime="${post.updated.toISOString().slice(0, 10)}">${post.updated.toISOString().slice(0, 10)}</time></span>` : ""}
    ${categoriesHtml ? `\n        ${categoriesHtml}` : ""}
  </div>

  ${tagsHtml}

  ${thumbnailHtml}

  <hr class="post-divider">

  <!-- 본문 -->
  <div class="post-content">
    ${htmlContent}
  </div>

  <hr class="post-divider">

  <!-- 이전/다음 글 네비게이션 -->
  <nav class="post-nav">
    ${prevNav}

    ${nextNav}
  </nav>
</article>`;

  const extraHead = `<script>document.documentElement.classList.add('post-page');</script>`;
  return renderLayout(inner, { title: post.title, isPost: true, permalink: new URL(post.url, site.canonical).href, extraHead, ogImage: post.thumbnail || undefined });
}

// ---------------------------------------------------------------------------
// Posts listing page
// ---------------------------------------------------------------------------

function renderPostList(posts, emptyMessage) {
  const visiblePosts = posts.filter((post) => !["Projects", "lecture"].includes(post.categories[0]));
  if (visiblePosts.length === 0) {
    return `      <p class="post-list-empty">${emptyMessage}</p>\n`;
  }

  const activityDate = (post) => post.updated || post.date;
  visiblePosts.sort((a, b) => activityDate(b) - activityDate(a));

  const rows = visiblePosts.map((p) => {
    const date = p.updated
      ? p.updated.toISOString().slice(0, 10)
      : `${p.date.getFullYear()}-${pad2(p.date.getMonth() + 1)}-${pad2(p.date.getDate())}`;
    const thumbnail = p.thumbnail
      ? `<span class="post-list-thumb" style="background-image:url('${p.thumbnail}')"></span>`
      : "";
    return `    <li class="post-list-item">
      <a href="${p.url}" class="post-list-link">
        ${thumbnail}
        <span class="post-list-link-title">${p.title}</span>
        <time class="post-list-date" datetime="${date}">${p.updated ? "Updated " : ""}${date.replaceAll("-", ".")}</time>
      </a>
    </li>`;
  });
  return `  <ul class="post-list">
${rows.join("\n")}
  </ul>
`;
}

function renderPostsListing(posts) {
  const html = `<div class="post-list-page">
  <h1 class="post-list-title">Writing</h1>
${renderPostList(posts, "아직 글이 없습니다.")}</div>`;
  const extraHead = `<script>document.documentElement.classList.add('posts-page');</script>`;
  return renderLayout(html, { title: "Writing", compactNav: true, permalink: new URL("/posts/", site.canonical).href, hideHeader: true, loadPostCss: true, extraHead });
}

// ---------------------------------------------------------------------------
// Static pages
// ---------------------------------------------------------------------------

function buildHomePage() {
  const raw = readSrc("index.md");
  const { content } = matter(raw);
  // index.md content is mostly raw HTML (inline script + landing sections)
  // Just pass it through marked (which preserves HTML blocks)
  const htmlContent = marked.parse(content);

  const extraHead = `<script>document.documentElement.classList.add('landing-page');</script>
  <link rel="stylesheet" href="/assets/css/landing.css">`;

  return renderLayout(htmlContent, { hideHeader: true, isHomepage: true, compactNav: true, permalink: new URL("/", site.canonical).href, extraHead });
}

function buildAboutRedirect() {
  // About content lives on the home page now. Keep /about as a 301-style
  // client redirect so any external links still land somewhere sane.
  return `<!DOCTYPE html>
<html lang="en">
  <head>
    <meta charset="UTF-8">
    <title>About: ${site.title}</title>
    <link rel="canonical" href="${site.canonical}/">
    <meta http-equiv="refresh" content="0; url=/">
    <meta name="robots" content="noindex">
    <script>window.location.replace('/');</script>
  </head>
  <body>
    Redirecting to <a href="/">${site.canonical}/</a>.
  </body>
</html>
`;
}

function buildAboutPage() {
  const raw = readSrc("about/index.md");
  const { content } = matter(raw);
  const htmlContent = marked.parse(content);

  const extraHead = `<script>document.documentElement.classList.add('about-page');</script>`;
  return renderLayout(htmlContent, {
    title: "About",
    hideHeader: true,
    extraHead,
    ogDescription: "Background, research interests, publications, and work history for Hyogon Ryu.",
  });
}

function buildPlaygroundPage() {
  const raw = readSrc("playground/index.md");
  const { data, content } = matter(raw);

  // Process Liquid-like template tags in the content
  let html = content;

  // Replace {{ site.playground_llm_api | jsonify }} etc.
  html = html.replace(
    /\{\{\s*site\.playground_llm_api\s*\|\s*jsonify\s*\}\}/g,
    JSON.stringify(site.playground_llm_api)
  );
  html = html.replace(
    /\{\{\s*site\.playground_turnstile_site_key\s*\|\s*jsonify\s*\}\}/g,
    JSON.stringify(site.playground_turnstile_site_key)
  );

  // Firebase config block
  const fb = site.playground_firebase;
  if (fb && fb.databaseURL) {
    html = html.replace(
      /\{\%\s*if\s+site\.playground_firebase\s+and\s+site\.playground_firebase\.databaseURL\s*!=\s*""\s*%\}([\s\S]*?)\{\%\s*endif\s*%\}/g,
      "$1"
    );
    html = html.replace(/\{\{\s*site\.playground_firebase\.apiKey\s*\|\s*jsonify\s*\}\}/g, JSON.stringify(fb.apiKey));
    html = html.replace(/\{\{\s*site\.playground_firebase\.authDomain\s*\|\s*jsonify\s*\}\}/g, JSON.stringify(fb.authDomain));
    html = html.replace(/\{\{\s*site\.playground_firebase\.databaseURL\s*\|\s*jsonify\s*\}\}/g, JSON.stringify(fb.databaseURL));
    html = html.replace(/\{\{\s*site\.playground_firebase\.projectId\s*\|\s*jsonify\s*\}\}/g, JSON.stringify(fb.projectId));
  } else {
    // Remove firebase blocks
    html = html.replace(
      /\{\%\s*if\s+site\.playground_firebase[\s\S]*?\{\%\s*endif\s*%\}/g,
      ""
    );
  }

  // Turnstile script conditional
  if (site.playground_turnstile_site_key) {
    html = html.replace(
      /\{\%\s*if\s+site\.playground_turnstile_site_key\s+and\s+site\.playground_turnstile_site_key\s*!=\s*""\s*%\}([\s\S]*?)\{\%\s*endif\s*%\}/g,
      "$1"
    );
  } else {
    html = html.replace(
      /\{\%\s*if\s+site\.playground_turnstile_site_key[\s\S]*?\{\%\s*endif\s*%\}/g,
      ""
    );
  }

  // Engine + styles are served from the @ugonfor/ai-npc-world npm package via jsDelivr.
  // Update the version when bumping ai-npc-world.
  const extraHead = `<script>document.documentElement.classList.add('playground-page');</script>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@ugonfor/ai-npc-world@0.1.1/styles/playground.css">`;

  return renderLayout(html, {
    title: "Playground",
    extraHead,
    ogImage: "/assets/images/playground-og.png",
    ogDescription: "A tiny village lives inside a developer's homepage. The residents remember you.",
  });
}

// ---------------------------------------------------------------------------
// Static file copying
// ---------------------------------------------------------------------------

function copyStaticFiles() {
  const assetPaths = [
    "assets/css/custom-theme.css",
    "assets/css/font.css",
    "assets/css/landing.css",
    "assets/css/post.css",
    "assets/css/style-no-dark-mode.css",
    "assets/css/top-menu.css",
    "assets/files/CV_HyogonRyu.pdf",
    "assets/files/how-to-use-git.pdf",
    "assets/files/precision",
    "assets/files/secure-coding-slide.v2.pdf",
    "assets/images/playground-og.png",
    "assets/images/precision-og.png",
    "assets/video/precision-640.mp4",
    "assets/video/precision-1280.mp4",
    "assets/video/precision.mp4",
    "assets/video/precision.png",
    "assets/images/research",
    "assets/img/avatar.jfif",
    "assets/img/favicon_io",
    "assets/js/favicon-switcher.js",
  ];

  for (const relPath of assetPaths) {
    const srcPath = resolve(ROOT, relPath);
    if (!existsSync(srcPath)) {
      continue;
    }

    const destPath = resolve(DIST, relPath);
    ensureDir(dirname(destPath));
    cpSync(srcPath, destPath, { recursive: true });
  }

  // Copy individual files
  for (const name of ["CNAME", "robots.txt"]) {
    const srcPath = resolve(ROOT, name);
    if (existsSync(srcPath)) {
      cpSync(srcPath, resolve(DIST, name));
    }
  }

  // Copy DGQ/ project page if it exists
  const dgqSrc = resolve(ROOT, "DGQ");
  if (existsSync(dgqSrc)) {
    cpSync(dgqSrc, resolve(DIST, "DGQ"), { recursive: true });
  }
}

// ---------------------------------------------------------------------------
// Main build
// ---------------------------------------------------------------------------

// Write the preview to stdout so drafts stay out of the deployment directory.
if (process.argv[2] === "--preview") {
  writeFileSync(1, previewTechPost(process.argv[3] || "templates/tech.md", renderLayout));
  process.exit(0);
}

console.log("\n🔨 Building site...\n");

// 1. Clean & create dist
rmSync(DIST, { recursive: true, force: true });
ensureDir(DIST);

// 2. Copy static files first
console.log("[1/5] Copying static files...");
copyStaticFiles();

// 3. Build static pages
console.log("[2/5] Building static pages...");
writeDist("index.html", buildHomePage());
writeDist("about/index.html", buildAboutPage());
writeDist("playground/index.html", buildPlaygroundPage());

// 4. Scan and build posts
console.log("[3/5] Scanning posts...");
// Only curated posts are published. Other drafts and retired logs stay in source control.
const scanned = scanPosts();
const posts = scanned.filter((post) => post.listed && !post.notebookFor);
console.log(`     Found ${posts.length} posts`);

// 5. Build individual post pages
console.log("[4/5] Building post pages...");
// Separate the notebook before generating navigation, listings or discovery metadata.
const writing = posts.filter(post => post.layout !== "experiment");
const experiments = posts.filter(post => post.layout === "experiment");
// Only an explicit opt-in can turn an unlisted draft into a finished notebook
// page. Use the renderer's published mode for run checks and a separate ZIP.
for (const post of scanned.filter(post => post.publishToNotebook)) {
  experiments.push({...post, listed: true});
}
// Explicit local builds can preview an external draft without storing it in the site repo.
if (process.argv[2] === "--local-experiment") {
  const draft = readDraft(process.argv[3]);
  if (draft.layout !== "experiment") throw new Error("Expected an experiment draft.");
  // An external revision replaces its published version only in this preview.
  const previous = experiments.findIndex(post => post.slug === draft.slug);
  if (previous === -1) experiments.push(draft);
  else experiments[previous] = draft;
}
for (const [i, post] of writing.entries()) {
  // Jekyll convention: previous = older (i+1), next = newer (i-1)
  const prevPost = writing[i + 1];
  const nextPost = writing[i - 1];

  const html = renderPostPage(post, prevPost, nextPost);
  // Remove leading slash for writeDist
  writeDist(post.url.slice(1), html);
}

// 6. Build posts listing page
console.log("[5/5] Building posts listing...");
writeDist("posts/index.html", renderPostsListing(writing));
if (indexPath && (!/^\/[a-z0-9][a-z0-9_-]*\/$/.test(indexPath) ||
    existsSync(join(DIST, indexPath)) || indexPath === "/experiments/")) {
  throw new Error("Expected an unused top-level path for the notebook index.");
}
const tools = notebookTools(indexPath, process.env.NOTEBOOK_TOOLS_KEY);
buildExperiments(experiments, renderLayout, writeDist, indexPath, tools);

// A companion stays out of public writing, navigation, the sitemap and the
// notebook's experiment count. Its only entry point is the parent experiment.
for (const note of scanned.filter(post => post.notebookFor !== undefined)) {
  const parent = experiments.find(post => post.listed && post.slug === note.notebookFor);
  if (!parent || note.listed || note.layout !== "essay" ||
      dirname(note.srcPath) !== dirname(parent.srcPath) ||
      !existsSync(note.srcPath.replace(/\.md$/, ".ko.md"))) {
    throw new Error("Expected an unlisted bilingual note for a published experiment.");
  }
  const url = `/experiments/${parent.slug}/note/`;
  if (existsSync(join(DIST, url))) throw new Error("Duplicate notebook note.");
  // Use the final essay typography, with the experiment's privacy headers.
  const html = techPage({...note, url, listed:true},
    (content, options) => renderLayout(content, {...options, unlisted:true}));
  writeDist(url.slice(1) + "index.html", html);
}

// Only advertise public pages that the builder actually publishes.
// Keep these exclusions aligned with the existing robots.txt crawl policy.
const sitemapPaths = ["/", "/posts/", ...writing.map((post) => post.url)]
  .filter((path) => !path.startsWith("/lecture") && !path.startsWith("/assets/files"));
const sitemapURLs = [...new Set(sitemapPaths.map((path) => new URL(path, site.canonical).href))];
const sitemapEntries = sitemapURLs.map((url) => {
  const loc = url.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `  <url><loc>${loc}</loc></url>`;
});
writeDist("sitemap.xml", [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...sitemapEntries,
  '</urlset>',
  '',
].join("\n"));

// Summary
console.log(`\n✅ Build complete!`);
console.log(`   ${writing.length} posts, ${experiments.length} unlisted experiments`);
console.log(`   Static pages and experiment templates`);
console.log(`   Output: ${DIST}\n`);
