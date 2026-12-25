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

// A checkpoint and cutoff select the counts and the first sentence of
// the answer. The source of each count is the same held-out replay.
function showSplit() {
  const step = article.querySelector("#checkpoint");
  const field = article.querySelector("#cutoff");
  step.closest(".cohort-controls").hidden = false;
  const selected = step.value + "-" + field.value;
  for (const split of article.querySelectorAll("[data-split]")) {
    split.hidden = split.dataset.split !== selected;
  }
  const trend = article.querySelector("[data-trend]");
  const url = new URL(trend.href);
  url.searchParams.set("step", step.value);
  url.searchParams.set("cut", field.value);
  trend.href = url.href;
}
article.addEventListener("change", event => {
  if (event.target.matches("#cutoff,#checkpoint")) showSplit();
});
document.addEventListener("experiment-language", showSplit);
document.addEventListener("lab-selection", showSplit);
showSplit();
