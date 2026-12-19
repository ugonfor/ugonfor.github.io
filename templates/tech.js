// Keep only one edition in the live document so links, labels and figures share stable IDs.
const article = document.querySelector(".post-article");
const toolbar = article.querySelector(".exp-toolbar");
const chooser = toolbar.querySelector(".exp-language");
const source = article.querySelector("#translation-source");
const siteName = document.title.slice(article.querySelector("h1").textContent.length);
let nav;
function selectSection() {
  const current = window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 2
    ? nav.at(-1)
    : nav.filter(a => document.getElementById(a.hash.slice(1)).getBoundingClientRect().top <= 85).pop();
  for (const a of nav) a.classList.toggle("active", a === current);
}
function refreshContents() {
  nav = Array.from(article.querySelectorAll(".exp-layout aside a"));
  selectSection();
}
addEventListener("scroll", selectSection, {passive:true});
refreshContents();
if (chooser) {
  const buttons = chooser.querySelectorAll("button");
  chooser.hidden = false;
  const landmarks = () => [...article.querySelectorAll(
    ".post-title,.exp-subtitle,.standfirst,.post-content > :is(h2,h3,p,figure,ul,div[id],.paths,.formula,pre),.figure-examples > figure,.exp-map li,details > :is(summary,p,div[id],ul)"
  )];
  function switchLanguage(lang, initial = false) {
    const active = article.querySelector(".exp-edition");
    if (lang === active.lang) return;
    const next = source.content.firstElementChild;
    const landmarksBefore = landmarks();
    // Allow for a fractional pixel around the 64px scroll margin on a linked figure.
    const edge = Math.max(68, toolbar.getBoundingClientRect().bottom + 20);
    const index = initial || window.scrollY < 100 ? -1 : landmarksBefore.findLastIndex(node => {
      const box = node.getBoundingClientRect();
      return box.height && box.top <= edge;
    });
    const top = landmarksBefore[index]?.getBoundingClientRect().top;
    const details = active.querySelectorAll("details");
    next.querySelectorAll("details").forEach((item, i) => { item.open = details[i].open; });
    for (const el of active.querySelectorAll("input[id],select[id]")) {
      const target = source.content.getElementById(el.id);
      target.value = el.value;
      if (el.type === "checkbox" || el.type === "radio") target.checked = el.checked;
    }
    active.replaceWith(next);
    source.content.append(active);
    document.documentElement.lang = lang === "ko" ? "ko" : "en-US";
    document.title = next.querySelector("h1").textContent + siteName;
    document.querySelector("meta[name=description]").content = next.querySelector(".standfirst")?.textContent || next.querySelector(".exp-subtitle")?.textContent || next.querySelector("h1").textContent;
    for (const btn of buttons) btn.setAttribute("aria-pressed", String(btn.dataset.lang === lang));
    for (const label of article.querySelectorAll("[data-ko]")) label.textContent = label.dataset[lang];
    document.dispatchEvent(new Event("experiment-language"));
    const anchor = landmarks()[index];
    if (anchor && !initial) scrollBy(0, anchor.getBoundingClientRect().top - top);
    refreshContents();
    if (!initial) {
      const url = new URL(location.href);
      if (lang === "ko") url.searchParams.set("lang", "ko");
      else url.searchParams.delete("lang");
      // Some file viewers do not let a local document change its URL.
      try { history.replaceState(history.state, "", url); } catch (e) {
        if (e.name !== "SecurityError") throw e;
      }
    }
  }
  for (const button of buttons) button.onclick = () => switchLanguage(button.dataset.lang);
  if (new URLSearchParams(location.search).get("lang") === "ko") switchLanguage("ko", true);
}
