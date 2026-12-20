const { checkpoints } = measurements;
const fmt = n => n.toLocaleString('en-US');
const angle = n => n.toFixed(n < .001 ? 5 : 3) + '°';
const by = selector => document.querySelector(selector);

function connectTime() {
  const group = by('.timeline');
  const update = () => {
    const input = group.querySelector('input:checked');
    const [step, covered, over, tokenAngle] = checkpoints[+input.value];
    by('.selected-step').textContent = fmt(step);
    const token = by('.selected-ble');
    token.textContent = angle(tokenAngle);
    token.classList.toggle('hot',tokenAngle>2.07);
    const numbers = [covered, 2048-covered-over, over];
    group.querySelectorAll('.time-readout > div').forEach((row,idx) => {
      const value = numbers[idx];
      row.querySelector('b').textContent = fmt(value);
      row.querySelector('small').textContent = (value*100/2048).toFixed(value===0||value===2048?0:1)+'%';
    });
  };
  group.onchange = update;
  update();
}

document.addEventListener('experiment-language', connectTime);
connectTime();
