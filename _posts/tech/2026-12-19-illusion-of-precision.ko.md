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
<div class="fig-heading"><span>그림 1</span><b>두 점수에 16을 더하면 BF16에는 같은 값이 두 번 저장된다.</b></div>
<!-- graphic: round-ko -->
</div>
<figcaption>FP32로 바꿔 보자. 16에서는 격차가 살아남지만 2²⁰에서는 사라진다. <a href="rounding.html?lang=ko#q1">두 줄짜리 반례 재현하기</a></figcaption>
</figure>

16 다음으로 큰 BF16 수는 16.125다. 16도 16.03125도 16으로 저장된다. <code>.float()</code>가 실행될 때는 이미 복원할 차이가 없다.

[A Fix for Softmax and Cross-Entropy](https://arxiv.org/abs/2610.31642)를 읽고 처음에는 손실 함수 안에서 반올림 오차를 찾았다. 그런데 이 예에서 손실 함수는 [동점일 때의 그래디언트를 정확히 계산했다](rounding.html?lang=ko#gradient-sum). 격차는 한 줄 앞에서 사라졌다.

<h2 id="offset">두 텐서를 같은 기호로 써 왔다</h2>

나는 두 값을 모두 *Wh*라고 써 왔다. 하나는 LM 헤드의 가중치 *W*와 은닉 상태 *h*를 곱한 값이다. 다른 하나는 손실 함수가 실제로 읽는 텐서다. 곱한 값을 저장할 때 일어나는 반올림을 <span class="cast">Q</span>라고 쓰자.

<!-- graphic: equations-ko -->

앞의 두 점수에서 최댓값을 빼 보자. 저장하기 **전에** 최댓값을 빼면 (0, −1/32)가 남는다. 저장한 **뒤에** 빼면 (0, 0)이 남는다.

평소에 쓰는 수식만 보고는 중간값을 어떤 정밀도로 계산하고 언제 반올림하는지 알 수 없다. 여기서는 내가 자료형을 직접 정했다. [AMP](https://docs.pytorch.org/docs/stable/amp.html)를 쓰면 그중 일부를 자동으로 정해 준다.

**수식에서는 사라지는 차이가 코드에서는 어디까지 전달될까? 학습 중에는 그걸 어떻게 알아챌 수 있을까?**

<h2 id="intervention">같은 글을 읽혀도 반올림할 값은 달라진다</h2>

앞에서는 격차가 사라질 걸 알고 16을 골랐다. 학습을 계속하면 모델이 스스로 그런 로짓을 내놓을까?

[Pythia-70M 체크포인트 8개](rounding.html?lang=ko#q3)에 *Tiny Shakespeare*의 같은 2,048개 위치를 입력했다. Pythia의 [원래 학습](https://github.com/EleutherAI/pythia)에는 FP16 혼합 정밀도를 썼다. 나는 각 체크포인트를 FP32로 실행하고 출력에만 BF16 변환을 추가했다.

60,000스텝과 90,000스텝 모두 1·2위 격차의 중앙값은 0.75 안팎이었다. 그사이 1위 로짓이 커지면서 그 중앙값 근처의 BF16 눈금 간격은 **1/8에서 1로** 벌어졌다. 이제 눈금 한 칸이 1·2위 격차보다 컸다.

<p id="positions">그래도 정답이 1위라면 괜찮을까? <a href="https://www.folger.edu/explore/shakespeares-works/the-tempest/read/1/2/">《템페스트》</a>의 한 구절을 보자. “That beasts shall trem” 다음에 두 체크포인트 모두 “ble”을 골랐다. 로짓을 BF16으로 저장해도 “ble”이 1위였다.</p>

각 체크포인트에서 저장 직전의 로짓과 BF16으로 저장한 로짓을 꺼냈다. 두 입력에서 교차 엔트로피의 로짓 그래디언트를 각각 FP64로 계산한 다음, 두 벡터가 이루는 각도를 쟀다.

<figure id="fig-pairs">
<div class="paper-figure" id="angles">
<div class="fig-heading"><span>그림 2</span><b>같은 단어를 완성했는데 그래디언트는 더 많이 돌아갔다.</b></div>
<!-- graphic: word-ko -->
</div>
<figcaption>각도는 한 체크포인트 안에서 두 정밀도를 비교한 값이다. 두 시점 모두 회전각이 각각의 중앙값에 가까워서 “ble”을 골랐다. <a href="rounding.html?lang=ko#winner-check">위치별로 대조한 방법</a></figcaption>
</figure>

두 시점 모두 저장 전후로 같은 토큰이 단독 1위를 지킨 **1,046곳**을 추렸다. 그중 **1,045곳**에서 회전각이 커졌다. 그러면 다음 업데이트는 더 나빠질까? [작은 모델을 직접 학습해 본 결과](rounding.html?lang=ko#q6)는 일관되지 않았다.

두 시점에는 가중치도 다르다. 공통으로 더한 값의 영향만 보려고 60,000스텝의 가중치를 고정한 채 [모든 로짓에 1,024를 더한 뒤](rounding.html?lang=ko#q4) 반올림했다. 이번에는 **모델 전체 가중치의 그래디언트**까지 따라갔다. 16개 구간에서 원래의 FP32 그래디언트와 이루는 각도의 중앙값이 0.46°에서 26.81°로 커졌다.

여기까지는 BF16으로 저장할 때 생긴 일이었다. 같은 수를 더해도 결과가 같아야 하는 연산을 다른 곳에서 찾아봤다. 이번에는 FP32로 해 봤다.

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

<p id="direction">처음의 두 토큰으로 돌아가 보자. 정답을 앞에 놓으면 정확한 로짓 그래디언트는 늘 (−1, 1) 방향이다. 동점이 돼도 그렇다. 오답을 A와 B 두 개로 늘리면 이제 두 오답 사이의 격차가 중요해진다.</p>

각 로짓을 *z*, 그 로짓에 대한 교차 엔트로피의 미분값을 *g*라고 하자. 오답 A와 B의 *g*는 각각의 소프트맥스 확률과 같다. 두 확률을 나누면 공통 분모가 사라진다.

<div class="formula"><i>g</i><sub>A</sub> / <i>g</i><sub>B</sub> = exp(<i>z</i><sub>A</sub> − <i>z</i><sub>B</sub>)</div>

남은 정답 쪽 성분은 −(*g*<sub>A</sub> + *g*<sub>B</sub>)다. 토큰이 세 개일 때는 위 비율만 알아도 방향이 정해진다. 반올림은 순서를 유지하면서도 격차를 벌릴 수 있다. [그런 사례 하나](rounding.html?lang=ko#q5)에서 **세 토큰의 순위가 모두 유지돼도 그래디언트가 2.06° 넘게 돌아간다**는 사실을 Lean으로 증명했다. 역전파에서 다시 반올림하기 전, 한 위치의 로짓 그래디언트에 대한 결과다.

<h2 id="query">어디에서 확인해야 할까?</h2>

라우터에서 궁금한 건 어느 전문가가 토큰을 받느냐다. 1위와 2위가 자리를 바꿔도 둘 다 토큰을 받는다. 8위와 9위는 마지막 한 자리를 두고 경쟁한다. 이 둘이 동점인 곳만 다시 보면 교체를 전부 잡을 수 있을까?

같은 30,720개 위치에서 두 실험을 따로 돌렸다. 이번에는 “father” 뒤의 또 다른 쉼표를 보자. 두 실험 모두 45번이 맡던 마지막 자리를 6번 전문가가 가져갔다.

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

다시 “ble”로 돌아가 보자. 회전각은 0.301°에서 2.488°로 커졌다. 로짓을 보기 전에 이 각도가 어디까지 커질 수 있는지 알 수 있었을까?

[Lean으로 증명한 상한](rounding.html?lang=ko#q5)에는 조건이 붙는다. 한 위치의 FP32 로짓이 모두 [−32, 32] 안에 있으면 BF16으로 한 번 저장할 때 로짓 그래디언트는 **2.07°** 이내로 돌아간다. 어느 정도의 각도가 학습에 영향을 주는지는 아직 모른다.

앞에서 고른 1,046곳을 다시 봤다. 회전각이 커진 곳은 1,045곳이었다. **그중 실제로 2.07°를 넘은 곳은 몇 곳일까?**

<figure id="fig-turns">
<div class="paper-figure">
<div class="fig-heading"><span>그림 5</span><b>한 점이 한 위치다. 같은 회전각을 두 기준으로 읽어 보자.</b></div>
<!-- graphic: pairs-ko -->
</div>
<figcaption>점선 위쪽은 회전각이 커진 곳이다. 가로선 위쪽은 90,000스텝에 선택한 각도를 넘은 곳이다. 두 축 모두 로그 눈금이다. <a href="rounding.html?lang=ko#paired-threshold">집계 확인하기</a></figcaption>
</figure>

60,000스텝에는 1,046곳 모두 2.07° 이내였다. 90,000스텝에는 **666곳에서 2.07°를 넘었다**. 다른 379곳은 각도가 커져도 2.07° 이내였다. 점선 아래 마름모 한 곳에서만 각도가 작아졌다.

지금까지는 동점이 나거나 1위가 바뀐 곳을 빼고 봤다. 학습 중에 이 증명을 얼마나 자주 쓸 수 있을지 알려면 그 자리들도 세야 한다. 그래서 **2,048곳 전체**로 돌아갔다.

<figure id="fig-time">
<div class="paper-figure">
<div class="fig-heading"><span>그림 6</span><b>60,000스텝에는 모든 위치에 증명을 적용할 수 있었다. 90,000스텝에는 한 곳도 없었다.</b></div>
<!-- graphic: timeline-ko -->
</div>
<figcaption>막대 하나가 체크포인트 하나다. 매번 같은 2,048곳을 확인했다. <a href="rounding.html?lang=ko#range-replay">체크포인트 8개 전체 집계</a></figcaption>
</figure>

90,000스텝에서 실제로 2.07°를 넘은 곳은 **1,282곳(62.6%)**이었다. 증명을 적용할 수 없었던 나머지 766곳은 다시 계산해 보니 2.07° 이내였다.

그래서 손실 곡선 옆에 두 비율을 함께 기록하고 싶다. 지금 들어오는 값 중 증명의 조건을 만족하는 비율은 얼마인가? 더 높은 정밀도로 다시 계산했을 때 실제로 그 각도를 넘는 비율은 얼마인가?

**증명은 한 번 해 둘 수 있다. 그 조건을 만족하는 입력이 얼마나 자주 들어오는지는 학습하는 내내 달라진다.**

처음에는 교차 엔트로피를 어떤 자료형으로 계산하는지 확인했다. 이제 <code>.float()</code>를 보면 한 줄 위로 올라가서 물어볼 것 같다.

**나는 어떤 차이가 당연히 남아 있을 거라고 생각했지?**

<p class="companion"><a href="rounding.html?lang=ko#questions">실험 11개 전체 보기 →</a> <a href="rounding.html?lang=ko#q7">강화학습의 학습·추론 불일치(TIM)</a> <a href="rounding.html?lang=ko#q11">저장할 때 사라진 AdamW 업데이트</a></p>

<!-- graphic: notes-ko -->
