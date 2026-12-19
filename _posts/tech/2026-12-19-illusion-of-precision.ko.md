---
layout: essay-translation
title: "정밀도라는 착각"
subtitle: "LLM 학습을 수식으로 옮길 때 빠지는 것들"
---

<pre class="opening"><code>logits = lm_head(h)  <span class="cast"># BF16</span>
loss = F.cross_entropy(logits<span class="wide">.float()</span>, labels)</code></pre>

LM 헤드가 출력을 저장하기 직전, 두 로짓에 똑같이 16을 더했다. 손실이 **0.677644에서 0.693147로** 바뀌었다.

토큰은 두 개뿐이다. 정답의 점수는 1/32, 오답은 0이다. 두 점수에 같은 수를 더해도 격차는 그대로다. 그러니 교차 엔트로피도 같아야 한다. 이 성질을 <em>평행이동 불변성(translation invariance)</em>이라고 한다.

<div class="formula" id="identity"><i>Lᵧ</i>(<i>z</i> + <i>c</i>𝟙) = <i>Lᵧ</i>(<i>z</i>)</div>

<figure id="fig-round">
<div class="paper-figure">
<div class="fig-heading"><span>그림 1</span><b>둘째 줄에 도착했을 때는 이미 동점이다.</b></div>
<!-- graphic: round-ko -->
</div>
<figcaption>FP32로 바꿔 보자. 16에서는 격차가 살아남지만 2²⁰에서는 사라진다. <a href="rounding.html?lang=ko#q1">두 줄짜리 반례 재현하기</a></figcaption>
</figure>

16 다음으로 큰 BF16 수는 16.125다. 그래서 16.03125는 16으로 반올림된다. 16 두 개를 받은 <code>.float()</code>가 무슨 수로 원래 격차를 복원할까?

[A Fix for Softmax and Cross-Entropy](https://arxiv.org/abs/2610.31642)를 읽고 처음에는 손실 함수 안에서 반올림 오차를 찾았다. 그런데 이 예에서 손실 함수는 [동점일 때의 그래디언트를 정확히 계산했다](rounding.html?lang=ko#gradient-sum). 격차는 한 줄 앞에서 사라졌다.

<h2 id="offset">두 텐서를 같은 기호로 써 왔다</h2>

수식에서는 *Wh*를 그대로 손실 함수에 넘긴다. 코드에서는 그 결과를 한 번 저장한다. 이때 일어나는 반올림 하나만 <span class="cast">Q</span>로 표시해 보자.

<!-- graphic: equations-ko -->

앞의 두 점수에서 최댓값을 빼 보자. 저장하기 **전에** 최댓값을 빼면 (0, −1/32)가 남는다. 저장한 **뒤에** 빼면 (0, 0)이 남는다.

평소에 쓰는 수식만 보고는 중간값을 어떤 정밀도로 계산하고 언제 반올림하는지 알 수 없다. 여기서는 내가 자료형을 직접 정했다. [AMP](https://docs.pytorch.org/docs/stable/amp.html)를 쓰면 그중 일부를 자동으로 정해 준다.

**수식에서는 사라지는 차이가 코드에서는 어디까지 전달될까?**

<h2 id="intervention">같은 글을 읽혀도 반올림할 값은 달라진다</h2>

앞에서는 격차가 사라질 걸 알고 16을 골랐다. 학습을 계속하면 모델이 스스로 그런 로짓을 내놓을까?

[Pythia-70M 체크포인트 8개](rounding.html?lang=ko#q3)에 *Tiny Shakespeare*의 같은 2,048개 위치를 입력했다. Pythia의 [원래 학습](https://github.com/EleutherAI/pythia)에는 FP16 혼합 정밀도를 썼다. 나는 각 체크포인트를 FP32로 실행하고 출력에만 BF16 변환을 추가했다.

60,000스텝과 90,000스텝 모두 1·2위 격차의 중앙값은 0.75 안팎이었다. 그사이 1위 로짓이 커지면서 그 중앙값 근처의 BF16 눈금 간격은 **1/8에서 1로** 벌어졌다. 이제 눈금 한 칸이 1·2위 격차보다 컸다.

<p id="positions">그래도 정답이 1위면 괜찮을까? 두 체크포인트에서 모델은 어느 정밀도로도 <a href="https://www.folger.edu/explore/shakespeares-works/the-tempest/read/1/2/">《템페스트》</a>의 이 단어를 정확히 완성했다. 반올림 전후로 로짓에 대한 교차 엔트로피의 그래디언트가 얼마나 돌아갔는지 쟀다.</p>

<figure id="fig-pairs">
<div class="paper-figure" id="angles">
<div class="fig-heading"><span>그림 2</span><b>네 번 모두 같은 토큰이 단독 1위를 한 자리마다 선을 하나씩 그렸다.</b></div>
<!-- graphic: word-ko -->
<details class="all-pairs">
<summary>각도 기준을 바꿔 2,048개 위치 전체 보기</summary>
<!-- graphic: pairs-ko -->
</details>
</div>
<figcaption>각 시점에서 반올림 전후의 로짓 그래디언트를 FP64로 비교했다. 색칠한 토큰은 정답이고, 그 아래는 모델이 예측한 토큰이다. <a href="rounding.html?lang=ko#winner-check">위치별로 대조한 방법</a></figcaption>
</figure>

**1,046곳 중 1,045곳**에서 90,000스텝에 그래디언트가 더 많이 돌아갔다. 그러면 학습도 나빠질까? [작은 모델을 직접 학습해 본 결과](rounding.html?lang=ko#q6)는 일관되지 않았다.

그런데 두 시점에는 가중치도 다르다. 그래서 60,000스텝의 가중치를 고정하고 처음처럼 [모든 로짓에 똑같이 1,024를 더한 뒤](rounding.html?lang=ko#q4) 반올림했다. 이번에는 **모델 전체 가중치의 그래디언트**를 원래의 FP32 그래디언트와 비교했다. 16개 구간에서 측정한 각도의 중앙값이 0.46°에서 26.81°로 커졌다.

모든 값에 같은 수를 더해도 결과가 같아야 하는 연산이 또 어디 있을까? 이번에는 손실 함수보다 한참 앞에서, FP32로 해 봤다.

<h2 id="inside">쉼표 하나가 다른 전문가에게 갔다</h2>

교차 엔트로피는 점수의 차이에 따라 달라진다. [RoPE](https://arxiv.org/abs/2104.09864)에서는 두 토큰의 위치를 나란히 옮기면 쿼리와 키가 함께 회전한다. 두 벡터의 내적에 영향을 주는 건 상대적인 회전 각도다. 수식에서는 두 경우 모두 같은 수를 더한 효과가 사라진다.

그래서 128개 토큰의 위치 번호를 0 대신 2,048부터 매겼다. 토큰과 마스크, 회전 전 쿼리와 키는 그대로 뒀다.

[OLMoE](https://huggingface.co/allenai/OLMoE-1B-7B-0924)의 첫 블록에서 라우터는 각 토큰을 보낼 전문가 8개를 고른다. “Come<strong class="cast">,</strong>”의 쉼표를 맡을 마지막 한 자리가 1번에서 17번으로 넘어갔다. 회전부터 라우터까지 줄곧 FP32를 썼다.

<figure id="fig-comma">
<div class="paper-figure">
<div class="fig-heading"><span>그림 3</span><b>점수 차이가 0을 지나면 여덟 번째 전문가가 바뀐다.</b></div>
<!-- graphic: comma-ko -->
</div>
<figcaption>FP32 입력을 쓴 <a href="rounding.html?lang=ko#q9">30,720곳 중 전문가가 바뀐 두 곳</a>에서 이 쉼표를 골랐다. FP64로 다시 계산하면 두 위치에서 모두 1번이 앞섰다.</figcaption>
</figure>

쉼표를 계속 옮겨 가며 전문가가 몇 번 바뀌는지 셀 수는 있다. 아직 시도하지 않은 위치에 대해서는 무슨 말을 할 수 있을까? **어떤 조건이라면 결과가 그대로일 거라고 미리 보장할 수 있을까?**

<h2 id="verification">무엇이 같아야 할까?</h2>

[Anthropic의 Rattle로 만든 레이 트레이서](https://github.com/anthropics/rattle/tree/main/rattle/examples/ray_tracer)는 기하학적 오차를 어디까지 허용할지 명세에 적어 둔다. 내 두 줄에 정형 검증을 적용하려면 나도 먼저 무엇을 지키고 싶은지 정해야 했다.

처음 떠올린 건 1위 토큰이었다. [Z3로 서로 다른 두 점수가 반올림하면 동점이 되는 반례](rounding.html?lang=ko#q2)를 찾았다. 그런데 아까 본 “ble”은 줄곧 1위였다. 순위를 확인하는 것만으로 그래디언트에 대해 뭘 알 수 있을까?

<p id="direction">처음 두 토큰으로 돌아가 보자. 정답을 앞에 놓으면 정확한 그래디언트는 늘 (−1, 1) 방향이다. 동점이 돼도 방향은 그대로다. 반면 <em>오답이 둘</em>이면 순위가 그대로여도 두 오답 사이의 격차는 달라질 수 있다.</p>

[토큰 세 개짜리 반례](rounding.html?lang=ko#q5)에서 **순위가 모두 유지되면서도 그래디언트가 2.06° 넘게 돌아간다**는 사실을 Lean으로 증명했다. 오답끼리의 격차가 얼마나 변할 수 있는지 알면 회전각의 상한까지 구할 수 있다. 역전파에서 다시 반올림하기 전, 한 토큰의 로짓 그래디언트에 대한 보장이다.

<h2 id="query">어디에서 확인해야 할까?</h2>

라우터에서는 순위가 중요하다. 8위와 9위의 동점만 확인해도 전문가 8개의 조합이 바뀌는 경우를 잡을 수 있을까?

같은 30,720개 위치에서 두 실험을 따로 돌렸다. 이번에 눈에 띈 건 “father” 뒤의 또 다른 쉼표였다. 두 실험 모두 45번 대신 6번 전문가를 골랐다.

<figure id="fig-cutoff">
<div class="paper-figure">
<div class="fig-heading"><span>그림 4</span><b>같은 쉼표에서 같은 전문가로 바뀌었는데, 한쪽에서만 동점이 났다.</b></div>
<!-- graphic: cutoff-ko -->
</div>
<figcaption>두 그림의 세로 눈금은 같다. 각 실험의 대조군에서 출발해 같은 두 전문가의 점수를 따라갔다. 아래 검출 건수는 표본 전체에서 셌다. <a href="rounding.html?lang=ko#route-pair">이 토큰의 점수 확인하기</a></figcaption>
</figure>

[라우터 점수](rounding.html?lang=ko#q10)를 반올림하면 앞서던 쪽이 동점까지는 가도 뒤로 밀리지는 않는다. 내 CPU에서는 8·9위가 동점이 된 198곳에 교체 97건이 전부 들어 있었다.

한 단계 앞에 있는 [RMSNorm](rounding.html?lang=ko#q8)에서 학습한 가중치를 곱하기 전에 벡터를 BF16으로 한 번 더 저장했다. 전문가마다 벡터의 각 성분에 주는 가중치가 다르다. 이제는 순서가 뒤집힌 뒤에도 점수 차이가 남을 수 있다. 같은 검사로 교체 249건을 전부 놓쳤다.

이번에는 각 점수가 움직일 수 있는 범위를 구했다. 뽑힌 8개의 최저점이 나머지 56개의 최고점보다 높으면 자리가 바뀔 수 없다. FP32 누적 오차에 대한 가정 아래 [이 검사](rounding.html?lang=ko#rms-precheck)로 전체 위치의 57.3%에서 소프트맥스 전 상위 8개가 유지된다고 미리 보장할 수 있었다.

<h2 id="coverage">언제까지 보장할 수 있을까?</h2>

다시 “ble”로 돌아가 보자. FP32 로짓이 일정 범위 안에 있으면 BF16으로 한 번 반올림해도 그래디언트는 [2.07° 이내로 돌아간다](rounding.html?lang=ko#q5). 이 숫자는 Lean으로 증명한 상한이다. 어느 정도의 각도가 학습에 영향을 주는지는 아직 모른다.

60,000스텝에서는 2,048곳 모두 증명의 조건을 만족했다. 90,000스텝에서는 **단 한 곳도 만족하지 않았다.**

<figure id="fig-time">
<div class="paper-figure">
<div class="fig-heading"><span>그림 5</span><b>90,000스텝에 보장 범위는 0%였다. 실제로 2.07°를 넘은 위치는 62.6%였다.</b></div>
<!-- graphic: timeline-ko -->
</div>
<figcaption>90,000스텝에 “ble”의 그래디언트는 2.488° 돌아갔다. 이 검사로 보장하지 못한 위치 중 766곳은 여전히 2.07° 이내였다. <a href="rounding.html?lang=ko#range-replay">체크포인트 8개 전체 집계</a></figcaption>
</figure>

그래서 손실 곡선 옆에 두 비율을 함께 기록하고 싶다. 지금 들어오는 값 중 몇 퍼센트에서 원하는 성질을 보장할 수 있나? 더 높은 정밀도로 다시 계산하면 몇 퍼센트에서 실제로 그 성질이 깨지나?

**증명은 한 번 해 둘 수 있다. 그 조건을 만족하는 입력이 얼마나 자주 들어오는지는 학습하는 내내 달라진다.**

처음에는 교차 엔트로피를 어떤 자료형으로 계산하는지 확인했다. 이제 <code>.float()</code>를 보면 한 줄 위로 올라가서 물어볼 것 같다.

**나는 어떤 차이가 당연히 남아 있을 거라고 생각했지?**

<p class="companion"><a href="rounding.html?lang=ko#questions">실험 11개 전체 보기 →</a> <a href="rounding.html?lang=ko#q7">강화학습의 학습·추론 불일치(TIM)</a> <a href="rounding.html?lang=ko#q11">저장할 때 사라진 AdamW 업데이트</a></p>

<!-- graphic: notes-ko -->
