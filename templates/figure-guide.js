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
