document.querySelector('.figure-guide').addEventListener('click', async event => {
  const button = event.target.closest('button[data-hex]');
  if (!button) return;
  const status = button.closest('#palette').querySelector('.palette-status');
  const color = button.dataset.hex;
  const ko = button.closest('.exp-edition').lang === 'ko';
  try {
    await navigator.clipboard.writeText(color);
    status.textContent = ko ? color + ' 복사 완료' : 'Copied ' + color;
  } catch {
    const selection = getSelection();
    const range = document.createRange();
    range.selectNodeContents(button.querySelector('code'));
    selection.removeAllRanges();
    selection.addRange(range);
    status.textContent = ko ? '선택한 코드를 복사하세요.' : 'Copy the selected code.';
  }
});

// The guide varies only the reporting cutoff. All three stills use the same
// positions at step 90,000. The editor can replay the other checkpoints.
function showSplit() {
  const field = article.querySelector("#cutoff");
  field.closest("label").hidden = false;
  const panel = field.closest("figure");
  for (const split of article.querySelectorAll("[data-split]")) {
    split.hidden = split.dataset.split !== field.value;
  }
  const trend = panel.querySelector("[data-trend]");
  const url = new URL(trend.href);
  url.searchParams.set("cut", field.value);
  trend.href = url.href;
}
article.addEventListener("change", event => {
  if (event.target.id === "cutoff") showSplit();
});
document.addEventListener("experiment-language", showSplit);
showSplit();
