---
layout: essay-translation
title: "정밀도라는 착각"
subtitle: "LLM 학습을 수식으로 옮길 때 빠지는 것들"
---

<pre class="opening"><code>logits = lm_head(h)  <span class="cast"># BF16</span>
loss = F.cross_entropy(logits<span class="wide">.float()</span>, labels)</code></pre>

LM 헤드가 출력을 저장하기 직전, 두 로짓에 똑같이 16을 더했다. 손실이 **0.677644에서 0.693147로** 바뀌었다.

두 번째 숫자가 익숙했다. 소수점 아래 여섯 자리까지 반올림한 ln 2다. 두 토큰의 확률이 정확히 반반일 때 나오는 손실이다. 정답이 1/32만큼 앞서 있었는데, 어디서 동점이 됐을까?

처음 두 점수는 (1/32, 0)이었다. 두 점수에 같은 수를 더해도 차이는 그대로다. 교차 엔트로피도 같아야 한다. 이를 <em>평행이동 불변성(translation invariance)</em>이라고 한다.

<div class="formula" id="identity"><i>Lᵧ</i>(<i>z</i> + <i>c</i>𝟙) = <i>Lᵧ</i>(<i>z</i>)</div>

<figure id="fig-round">
<div class="paper-figure">
<div class="fig-heading"><span>그림 1</span><b>두 점수에 16을 더하면 BF16에는 같은 값이 두 번 저장된다.</b></div>
<!-- graphic: round-ko -->
</div>
<figcaption>LM 헤드를 FP32로 바꿔 보자. 16에서는 격차가 살아남지만 2²⁰에서는 사라진다. <a href="rounding.html?lang=ko#q1">두 줄짜리 반례 재현하기</a></figcaption>
</figure>

16 다음으로 큰 BF16 수는 16.125다. 16.03125도 16으로 저장된다. 두 번째 줄의 <code>.float()</code>는 두 개의 16을 FP32로 정확히 옮겼다.

[A Fix for Softmax and Cross-Entropy](https://arxiv.org/abs/2610.31642)를 읽고 처음에는 손실 함수 안을 들여다봤다. 논문에서 다룬 소프트맥스 붕괴가 일어나면 로짓 그래디언트의 합이 0에서 벗어날 수 있다.

[직접 더해 봤다](rounding.html?lang=ko#gradient-sum). 그래디언트는 (−0.5, 0.5), 합은 정확히 0이었다. 교차 엔트로피는 동점을 제대로 처리했다. 격차는 한 줄 위에서 사라졌다.

<h2 id="offset">두 텐서를 같은 기호로 써 왔다</h2>

나는 LM 헤드의 가중치 *W*와 은닉 상태 *h*를 곱한 값도, 손실 함수가 읽는 값도 *Wh*라고 써 왔다. 출력을 저장할 때 일어나는 반올림을 <span class="cast">Q</span>라고 쓰자.

<!-- graphic: equations-ko -->

16을 더한 두 점수에서 최댓값을 빼 보자. BF16으로 저장하기 **전에** 빼면 (0, −1/32)가 남는다. 저장한 **뒤에** 빼면 (0, 0)이다. 손실은 둘 다 FP32로 계산한다.

평소에 쓰는 수식에는 중간값을 어떤 정밀도로 계산하고 언제 반올림하는지가 빠져 있다. [AMP](https://docs.pytorch.org/docs/stable/amp.html)는 자료형을 고르는 일의 일부를 대신한다. 이 예제에서는 AMP를 껐다.

앞에서는 격차가 사라질 걸 알고 16을 골랐다. **코드를 그대로 두고 학습만 계속해도 이런 일이 생길까?**

<h2 id="intervention">같은 글을 읽혀도 반올림할 값은 달라진다</h2>

[Pythia-70M 체크포인트 8개](rounding.html?lang=ko#q3)에 *Tiny Shakespeare*의 같은 2,048개 위치를 입력했다. [원래 학습](https://github.com/EleutherAI/pythia)에는 FP16 혼합 정밀도를 썼다. 나는 각 체크포인트를 FP32로 실행하고 LM 헤드 출력에만 BF16 변환을 추가했다.

60,000스텝과 90,000스텝 모두 1·2위 격차의 중앙값은 0.75 안팎이었다. 그사이 1위 로짓이 커지면서 그 중앙값 근처의 BF16 눈금 간격은 **1/8에서 1로** 벌어졌다. 저장하면서 공동 1위가 생긴 곳이 105곳에서 717곳으로 늘었다.

<p id="positions">그럼 동점인 곳만 다시 계산하면 될까? <a href="https://www.folger.edu/explore/shakespeares-works/the-tempest/read/1/2/">《템페스트》</a>의 “That beasts shall trem” 다음에 두 체크포인트 모두 “ble”을 골랐다. 저장한 뒤에도 “ble”이 단독 1위였다.</p>

학습할 때는 다음 토큰을 맞히고도 역전파가 남는다. 각 체크포인트에서 저장 전후의 로짓으로 교차 엔트로피의 그래디언트를 각각 FP64로 구했다. 두 벡터가 이루는 각도가 반올림 때문에 방향이 바뀐 정도다.

<figure id="fig-pairs">
<div class="paper-figure" id="angles">
<div class="fig-heading"><span>그림 2</span><b>같은 단어를 완성했는데 그래디언트는 더 많이 돌아갔다.</b></div>
<!-- graphic: word-ko -->
</div>
<figcaption>두 열에서 각각 저장 전후를 비교했다. “ble”은 두 시점 모두 회전각이 표본의 중앙값에 가까웠다. <a href="rounding.html?lang=ko#winner-check">위치별로 대조한 방법</a></figcaption>
</figure>

“ble”처럼 두 시점 모두 저장 전후로 같은 토큰이 단독 1위를 지킨 **1,046곳** 중 **1,045곳**에서 회전각이 커졌다. 동점만 찾았다면 전부 지나쳤을 것이다.

두 시점에는 가중치도 다르다. 그래서 60,000스텝의 모델을 고정하고 [모든 로짓에 1,024를 더한 뒤](rounding.html?lang=ko#q4) 저장했다. 이번에는 **전체 파라미터의 그래디언트**까지 따라갔다. 16개 구간에서 원래 FP32 그래디언트와 이루는 각도의 중앙값이 0.46°에서 26.81°로 커졌다.

<h2 id="remedy">로짓이 커지지 않게 하면 될까?</h2>

Pythia의 마지막 체크포인트에서 FP32로 최댓값을 빼고 BF16으로 저장하자 [전체 파라미터 그래디언트의 회전각 중앙값](rounding.html?lang=ko#q4)이 **30.49°에서 0.10°로** 줄었다.

그런데 도입부의 첫 줄은 이미 BF16을 반환한다. 최댓값을 뺄 때쯤이면 격차가 사라졌을 수 있다. LM 헤드 안에서부터 크기를 조절할 수 있을까?

작은 문자 모델을 세 가지 초깃값으로 두 번씩 학습했다. 각 쌍에서 한쪽에만 [가중치 정규화](rounding.html?lang=ko#head-normalization)를 적용해 출력층 가중치의 길이와 방향을 따로 학습했다. BF16 저장 전후 예측 분포의 차이(KL 발산)는 평균 23% 줄었다. 같은 학습률로 2,000스텝을 돌린 뒤 검증 손실은 정규화한 쪽이 세 번 모두 더 높았다.

정규화한 모델은 자기 자신의 FP32 예측에 더 가까워졌다. 그것만으로 검증 손실이 낮아지지는 않았다. 질문을 조금 좁히면 모델을 다시 학습하지 않고도 답을 구할 수 있다. **반올림 때문에 모델이 내린 결정이 달라졌을까?**

<h2 id="inside">쉼표 하나가 다른 전문가에게 갔다</h2>

첫 실험에서는 로짓에 같은 수를 더했다. 이번에는 모든 토큰의 위치 번호에 같은 수를 더했다. 회전부터 라우터까지 FP32를 썼다.

[RoPE](https://arxiv.org/abs/2104.09864)에서는 쿼리와 키가 그만큼 함께 회전한다. 두 벡터의 내적에는 상대적인 회전 각도만 남는다. 위치를 몇 번부터 세든 결과가 같아야 한다.

[OLMoE](https://huggingface.co/allenai/OLMoE-1B-7B-0924)의 첫 블록에서 토큰 128개와 마스크, 회전 전 쿼리와 키를 고정했다. 위치 번호만 0 대신 2,048부터 매겼다.

라우터는 토큰마다 전문가 8개를 고른다. “Come<strong class="cast">,</strong>”의 쉼표를 맡을 마지막 한 자리가 1번에서 17번으로 넘어갔다.

<figure id="fig-comma">
<div class="paper-figure">
<div class="fig-heading"><span>그림 3</span><b>점수 차이가 0을 지나면 여덟 번째 전문가가 바뀐다.</b></div>
<!-- graphic: comma-ko -->
</div>
<figcaption>회전 전 입력도 FP32로 둔 <a href="rounding.html?lang=ko#q9">30,720곳 중 두 곳</a>에서 전문가가 바뀌었다. 이 쉼표를 FP64로 다시 계산하면 두 경우 모두 1번이 앞섰다.</figcaption>
</figure>

“ble”은 1위가 그대로여도 그래디언트가 달라졌다. 쉼표는 아주 작은 점수 차이로 계산을 맡을 전문가가 바뀌었다.

두 경우 모두 직접 계산해 보고 나서야 알았다. **어떤 조건을 만족하면 아직 시험해 보지 않은 입력에서도 결과가 같다고 보장할 수 있을까?**

<h2 id="verification">무엇이 같아야 할까?</h2>

[Anthropic의 Rattle로 만든 레이 트레이서](https://github.com/anthropics/rattle/blob/main/rattle/examples/ray_tracer/README.md)는 광선이 물체와 만나는 지점의 오차를 어디까지 허용할지 명세에 적어 둔다. 내 두 줄에 정형 검증을 적용하려면 나도 무엇을 지킬지 정해야 했다.

처음 쓴 명세는 “저장 전에 더 큰 점수는 저장한 뒤에도 더 크다”였다. [Z3가 찾은 반례](rounding.html?lang=ko#q2)는 첫 예제처럼 두 점수가 동점이 되는 경우였다.

<p id="direction">그런데 첫 예제는 동점이 돼도 그래디언트의 <strong>방향</strong>이 그대로다. 토큰이 둘이고 첫 번째가 정답이면 정확한 로짓 그래디언트는 늘 (−1, 1)의 양의 배수다. “ble”에서는 정반대였다.</p>

오답을 A와 B 두 개로 늘려 보자. 각 로짓 *z*에 대한 교차 엔트로피의 미분값을 *g*라고 하자. 오답의 *g*는 각 토큰의 소프트맥스 확률이므로 둘을 나누면 공통 분모가 사라진다.

<div class="formula"><i>g</i><sub>A</sub> / <i>g</i><sub>B</sub> = exp(<i>z</i><sub>A</sub> − <i>z</i><sub>B</sub>)</div>

정답 쪽 성분은 −(*g*<sub>A</sub> + *g*<sub>B</sub>)다. 후보가 셋이면 오답 둘의 점수 차이만으로 그래디언트의 방향이 정해진다.

[두 오답의 격차](rounding.html?lang=ko#q5)가 반올림으로 2⁻¹⁹에서 1/8로 벌어졌다. 이 예에서 **세 토큰의 순위가 모두 유지되면서 그래디언트가 2.06° 넘게 돌아간다**는 것을 Lean으로 증명했다. 역전파에서 다시 반올림하기 전, 한 위치의 로짓 그래디언트에 대한 결과다.

<h2 id="query">어디에서 확인해야 할까?</h2>

쉼표에서는 순위가 중요하다. 1위와 2위는 자리를 바꿔도 둘 다 토큰을 받지만 8위와 9위는 마지막 자리를 두고 경쟁한다.

[라우터 점수](rounding.html?lang=ko#q10)를 반올림하면 앞서던 쪽이 동점까지는 가도 뒤로 밀릴 수는 없다. 여기서는 8·9위의 동점만 확인해도 될까?

같은 30,720곳에서 반올림 위치를 달리한 두 실험을 했다. 이번에는 “father” 뒤의 쉼표다. 두 실험 모두 6번이 45번의 자리를 차지했다.

<figure id="fig-cutoff">
<div class="paper-figure">
<div class="fig-heading"><span>그림 4</span><b>같은 쉼표에서 같은 전문가로 바뀌었는데, 한쪽에서만 동점이 났다.</b></div>
<!-- graphic: cutoff-ko -->
</div>
<figcaption>두 그림의 세로 눈금은 같다. 각 실험의 대조군에서 출발해 같은 두 전문가의 점수를 따라갔다. 아래 검출 건수는 표본 전체에서 셌다. <a href="rounding.html?lang=ko#route-pair">이 토큰의 점수 확인하기</a></figcaption>
</figure>

라우터 점수를 반올림했을 때는 동점 198건 안에 내 CPU에서 관측한 교체 97건이 모두 들어 있었다.

이번에는 라우터 앞의 [RMSNorm](rounding.html?lang=ko#q8)에서 학습한 가중치를 곱하기 직전에 벡터를 BF16으로 한 번 더 저장했다. 같은 검사로 **교체 249건을 전부 놓쳤다**. 전문가마다 입력의 각 성분에 주는 가중치가 다르다. 점수가 나올 때는 이미 순위가 뒤집혀 격차까지 벌어질 수 있다.

그래서 각 점수가 움직일 수 있는 범위를 구했다. 선택된 8개가 받을 수 있는 최저점이 나머지 56개의 최고점보다 높으면 선택이 바뀔 수 없다. FP32 누적 오차에 대한 가정 아래 [이 검사](rounding.html?lang=ko#rms-precheck)로 전체의 57.3%에서 소프트맥스 전 상위 8개가 그대로임을 보장했다.

나머지 42.7%에서는 이 검사만으로 결론을 내릴 수 없었다. 두 경로를 직접 계산해 보니 이 중 전문가가 바뀐 곳은 <strong>1.9%</strong>였다.

<h2 id="coverage">언제까지 보장할 수 있을까?</h2>

다시 “ble”로 돌아가자. 여기서도 두 경로를 다 계산하기 전에 회전각에 상한을 둘 수 있을까?

[Lean으로 증명한 충분조건](rounding.html?lang=ko#q5)이 하나 있다. 한 위치의 FP32 로짓이 모두 [−32, 32] 안에 있으면 BF16으로 한 번 저장할 때 각 로짓의 오차는 1/16 이하다. 두 오답의 격차는 최대 1/8만큼 달라진다. 여기서 로짓 그래디언트의 회전각이 **2.07° 이하**라는 결론이 나온다.

60,000스텝에서 “ble”을 예측할 때는 이 조건이 맞았다. 90,000스텝에는 “ble”의 로짓만 해도 146.419였다. 이제 이 상한을 적용할 수 없다. 직접 재 보니 회전각은 0.301°에서 2.488°로 커졌다. 몇 도부터 학습에 영향을 주는지는 아직 모른다.

앞서 회전각이 커진 1,045곳 중 “ble”처럼 2.07°를 넘어선 곳은 몇 곳일까?

<figure id="fig-turns">
<div class="paper-figure">
<div class="fig-heading"><span>그림 5</span><b>회전각이 커진 곳과 기준을 넘은 곳을 구분해 보자.</b></div>
<!-- graphic: pairs-ko -->
</div>
<figcaption>점 하나가 한 위치다. 점선 위쪽은 회전각이 커진 곳이다. 가로선 위쪽은 90,000스텝에 선택한 각도를 넘은 곳이다. 두 축 모두 로그 눈금이다. <a href="rounding.html?lang=ko#paired-threshold">집계 확인하기</a></figcaption>
</figure>

60,000스텝에는 1,046곳 모두 2.07° 이내였다. 90,000스텝에는 **666곳**이 넘어섰다. 379곳은 각도가 커져도 그 안에 머물렀다. 점선 아래 마름모 한 곳에서만 각도가 작아졌다.

증명의 조건을 벗어난 곳만 높은 정밀도로 다시 계산해 보자. 학습이 진행되면 다시 계산할 곳이 얼마나 늘어날까? 이번에는 동점이 생기거나 1위가 바뀐 곳까지 **2,048곳 전체**를 셌다.

<figure id="fig-time">
<div class="paper-figure">
<div class="fig-heading"><span>그림 6</span><b>같은 2,048곳에서 증명의 조건을 만족하는 비율이 100%에서 0%로 떨어졌다.</b></div>
<!-- graphic: timeline-ko -->
</div>
<figcaption>막대 하나가 체크포인트 하나다. 매번 같은 2,048곳을 확인했다. <a href="rounding.html?lang=ko#range-replay">체크포인트 8개 전체 집계</a></figcaption>
</figure>

60,000스텝에는 한 곳도 다시 계산할 필요가 없다. 90,000스텝에는 전부 다시 계산하게 된다. 실제로 2.07°를 넘은 곳은 <strong>1,282곳(62.6%)</strong>이었다. 나머지 766곳은 보장 범위 밖에서도 2.07° 이내였다.

**코드도 증명도 그대로였다. 달라진 건 그 코드를 통과하는 값들이었다.**

그래서 손실 곡선 옆에 두 비율을 기록하고 싶다. 이번 스텝에서 증명의 조건을 만족하는 위치는 몇 퍼센트인가? 같은 스텝에서 무작위로 뽑은 표본을 높은 정밀도로 다시 계산했을 때 실제로 2.07°를 넘는 비율은 얼마인가?

처음에는 교차 엔트로피의 자료형을 확인했다. 이제 <code>.float()</code>를 보면 한 줄 위로 올라가서 물어볼 것 같다.

**나는 어떤 차이가 당연히 남아 있을 거라고 생각했지?**

<p class="companion"><a href="rounding.html?lang=ko#questions">실험 11개 전체 보기 →</a> <a href="rounding.html?lang=ko#q7">강화학습의 학습·추론 불일치(TIM)</a> <a href="rounding.html?lang=ko#q11">저장할 때 사라진 AdamW 업데이트</a></p>

<!-- graphic: notes-ko -->
