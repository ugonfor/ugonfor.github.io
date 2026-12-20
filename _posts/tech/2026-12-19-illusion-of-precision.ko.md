---
layout: essay-translation
title: "정밀도라는 착각"
subtitle: "ML 시스템에서 오류가 발생하는 근본 원인 중 하나와 그 오류를 검출하는 방법"
---

<pre class="opening"><code>logits = lm_head(h)
loss = F.cross_entropy(logits<span class="wide">.float()</span>, labels)</code></pre>

교차 엔트로피를 FP32로 계산하면 로짓의 정밀도 문제는 해결될까?

다음 토큰 후보가 둘이고 정답이 1/32만큼 앞설 때 손실은 0.677644다. 첫 줄에서 두 로짓에 똑같이 16을 더하도록 입력을 바꾸면 손실이 **0.693147**로 달라질 수 있다.

0.693147은 소수점 아래 여섯 자리까지 반올림한 ln 2다. 두 토큰의 확률이 반반일 때 나오는 값이다. 1/32만큼의 차이는 어디서 사라졌을까?

<h2 id="offset">수식이 생략한 것</h2>

(0.03125, 0)과 (16.03125, 16)은 수학적으로 같은 확률 분포를 나타낸다. 소프트맥스의 분자와 분모에 똑같이 곱해진 <i>e</i>¹⁶이 약분되기 때문이다.

로짓 <i>z</i>에 공통으로 더한 상수 <i>c</i>는 정답 <i>y</i>에 대한 교차 엔트로피 <i>Lᵧ</i>에도 영향을 주지 않는다. 이를 <em>평행이동 불변성(translation invariance)</em>이라고 한다.

<div class="formula" id="identity"><i>Lᵧ</i>(<i>z</i> + <i>c</i>𝟙) = <i>Lᵧ</i>(<i>z</i>)</div>

소프트맥스를 구현할 때는 이 성질을 이용해 모든 로짓에서 최댓값을 뺀다. 가장 큰 지수항이 1이 돼 오버플로를 피하면서 확률은 그대로 유지할 수 있다.

그런데 최댓값을 **언제** 빼느냐에 따라 결과가 달라진다.

<figure id="fig-round">
<div class="paper-figure">
<div class="fig-heading"><span>그림 1</span><b>BF16에서는 16과 16.03125가 같은 값으로 저장된다.</b></div>
<!-- graphic: round-ko -->
</div>
<figcaption>헤드 출력을 FP32로 바꾸면 16에서는 차이가 남는다. 2²⁰에서는 FP32도 두 값을 구별하지 못한다. <a href="rounding.html?lang=ko#q1">두 줄의 코드 재현하기</a></figcaption>
</figure>

BF16에서 16 바로 다음 수는 16.125다. 16.03125는 16으로 반올림된다. LM 헤드가 BF16을 반환하면 두 번째 줄의 <code>.float()</code>는 두 개의 16을 FP32로 정확히 옮긴다.

<p id="remedy">최댓값을 <strong>저장 전에</strong> 빼면 (0, −1/32)이 남는다. <strong>저장 후에</strong> 빼면 (0, 0)이다. 양쪽 모두 교차 엔트로피는 FP32로 계산하고 <a href="https://docs.pytorch.org/docs/stable/amp.html">AMP</a>는 꺼져 있다.</p>

가중치 <i>W</i>와 은닉 벡터 <i>h</i>의 곱을 <i>Wh</i>라고만 쓰면 언제, 어느 정밀도로 반올림하는지가 빠진다. LM 헤드 출력을 저장할 때 일어나는 반올림을 <span class="cast">Q</span>라고 쓰면 차이가 드러난다.

<!-- graphic: equations-ko -->

[A Fix for Softmax and Cross-Entropy](https://arxiv.org/abs/2610.31642)는 손실 함수 안에서 정답 확률이 1로 반올림돼 미분값이 사라지는 경우를 다룬다. 위 예제의 [그래디언트는 (−0.5, 0.5)](rounding.html?lang=ko#gradient-sum)다. 동점에 대한 정확한 답이다. 손실 함수를 아무리 정교하게 구현해도 첫 줄에서 사라진 차이를 복구할 수는 없다.

<h2 id="intervention">같은 코드가 학습 후반에 더 큰 오차를 내는 이유</h2>

실제 모델의 로짓은 얼마나 클까? [Salishev와 동료들](https://arxiv.org/pdf/2610.28958v1#page=35)이 Pythia-70M에서 측정한 로짓의 중앙값은 1,061이었다. 1·2위 차이의 중앙값은 0.73이었다. 1,061 근처에서 BF16 한 칸은 8이다.

[체크포인트 여덟 개](rounding.html?lang=ko#q3)에서 <em>Tiny Shakespeare</em>의 같은 2,048곳을 비교하면 로짓의 크기와 간격이 서로 다르게 변한다. [Pythia의 원래 학습](https://github.com/EleutherAI/pythia)에는 FP16 혼합 정밀도가 쓰였다. 여기서는 모델을 FP32로 실행하고 LM 헤드 출력만 BF16으로 반올림한다.

60,000스텝과 90,000스텝 모두 1·2위 차이의 중앙값은 0.75 안팎이었다. 그사이 1위 로짓의 중앙값은 19.5에서 151.3으로 커졌다. 그 근처에서 BF16 한 칸은 **1/8에서 1로** 넓어졌다. 반올림으로 새로 생긴 1위 동점은 105건에서 717건으로 늘었다.

동점이 난 곳만 FP32로 다시 계산하면 어떨까? 90,000스텝에서 [이 717곳을 복구하면](rounding.html?lang=ko#tie-recheck) **2,048곳 모두에서 FP32와 같은 토큰이 1위**가 된다.

역전파로 전달되는 신호도 같을까?

<p id="positions"><a href="https://www.folger.edu/explore/shakespeares-works/the-tempest/read/1/2/"><em>템페스트</em></a>의 “That beasts shall trem” 다음에 올 토큰은 <code>ble</code>이다. 두 체크포인트 모두 저장 전후에 <code>ble</code>이 단독 1위였다. 동점 검사는 여기를 건너뛴다.</p>

이 위치에서 반올림의 영향을 각도로 잴 수 있다. 저장 전후의 로짓에서 각각 FP64로 교차 엔트로피를 미분하면 그래디언트 벡터가 두 개 나온다. 두 벡터 사이의 각도는 60,000스텝에서 0.301°, 90,000스텝에서 <strong>2.488°</strong>였다.

방향이 달라진 이유는 오답에 있다. 오답 로짓에 대한 미분값 <i>g</i>는 그 토큰의 예측 확률이다. 두 미분값을 나누면 소프트맥스의 분모가 약분된다.

<div class="formula"><i>g</i><sub>est</sub> / <i>g</i><sub>el</sub> = exp(<i>z</i><sub>est</sub> − <i>z</i><sub>el</sub>)</div>

90,000스텝에서 <code>est</code>의 미분값은 <code>el</code>의 1.60배였다. 저장한 뒤에는 두 값이 같아졌다. 길이만 달라진 벡터라면 두 성분의 비율은 그대로여야 한다.

<figure id="fig-pairs">
<div class="paper-figure" id="angles">
<div class="fig-heading"><span>그림 2</span><b>정답은 1위를 지켰지만 4~8위의 로짓은 모두 138이 됐다.</b></div>
<!-- graphic: rivals-ko -->
</div>
<figcaption>막대는 각 열에서 <code>el</code>의 미분값을 1로 둔 비율이다. 동점이 된 다섯 오답을 골랐다. <a href="rounding.html?lang=ko#ble-probe">토큰별 반올림 실험</a></figcaption>
</figure>

<p id="direction">정답 <code>ble</code>만 반올림하면 그래디언트 길이가 51% 늘어도 방향은 그대로다. 정답 로짓만 바꾸면 모든 오답의 확률이 같은 비율로 변한다. 정답의 미분값은 오답 확률을 모두 더해 부호를 바꾼 값이므로 같은 비율로 변한다. 오답만 반올림하면 전체를 반올림했을 때와 똑같이 2.488° 돌아간다.</p>

두 체크포인트 모두 저장 전후에 같은 토큰이 단독 1위였던 위치는 1,046곳이다. <a id="fig-turns" href="rounding.html?lang=ko#fig-turns">그중 1,045곳</a>에서 90,000스텝의 회전각이 더 컸다.

가중치를 고정해도 이 효과는 나타난다. 60,000스텝에서 [모든 로짓에 1,024를 더한 뒤 저장하면](rounding.html?lang=ko#q4) **모델 전체 파라미터의 그래디언트**도 달라진다. 16개 구간에서 원래 FP32 그래디언트와 이루는 각도의 중앙값이 0.46°에서 26.81°로 커졌다.

<h2 id="inside">쉼표 하나가 다른 전문가에게 갔다</h2>

LM 헤드가 FP32를 반환하면 앞의 BF16 반올림은 사라진다. FP32로 계산하는 다른 연산에서는 수학적 불변성이 잘 지켜질까?

교차 엔트로피가 로짓의 차이에 의존하듯 [RoPE](https://arxiv.org/abs/2104.09864)를 적용한 쿼리와 키의 내적은 두 토큰의 상대 위치에 의존한다. 모든 위치에 같은 수를 더하면 두 벡터가 함께 회전하므로 내적은 그대로다.

[OLMoE](https://huggingface.co/allenai/OLMoE-1B-7B-0924)의 첫 블록에서 토큰 128개와 마스크, 회전 전 쿼리와 키를 고정하고 회전부터 라우터까지 FP32로 계산한다. 두 실행의 유일한 차이는 첫 토큰의 위치를 0부터 세느냐, 2,048부터 세느냐다.

라우터는 전문가 64명 중 여덟 명을 고른다. “Come<strong class="cast">,</strong>”의 쉼표에서 일곱 자리는 그대로였다. 마지막 한 자리를 두고 1번과 17번이 경쟁했다.

<figure id="fig-comma">
<div class="paper-figure">
<div class="fig-heading"><span>그림 3</span><b>두 점수 차이의 부호가 바뀌자 8번째 자리가 1번에서 17번으로 넘어갔다.</b></div>
<!-- graphic: comma-ko -->
</div>
<figcaption>FP32 입력으로 계산한 <a href="rounding.html?lang=ko#q9">30,720곳 중 두 곳</a>에서 전문가 조합이 바뀌었다. 이 쉼표를 FP64로 다시 계산하면 두 경우 모두 1번이 앞선다.</figcaption>
</figure>

<p id="query">각 점수가 최대 <i>ε</i>만큼 변하면 8위는 그만큼 내려가고 9위는 그만큼 올라올 수 있다. 두 점수 차이가 <strong>2<i>ε</i>보다 크면</strong> 여덟 명은 그대로다. 이 오차의 상한은 <a id="fig-cutoff" href="rounding.html?lang=ko#route-pair">어디에서 반올림하는지</a>에 따라 달라진다.</p>

<h2 id="verification">얼마나 정확해야 충분할까?</h2>

라우터에서는 1위와 2위가 자리를 바꿔도 둘 다 선택된다. 반면 교차 엔트로피에서는 4위와 8위 사이의 간격까지 그래디언트에 영향을 준다. 그렇다면 모든 토큰의 순위를 보존하면 방향도 보존될까?

정형 검증으로 이 질문을 다루려면 모든 입력에 대해 무엇을 보장할지부터 정해야 한다. [Anthropic의 Rattle](https://github.com/anthropics/rattle/blob/main/rattle/examples/ray_tracer/README.md)로 검증한 광선 추적기는 광선이 물체에 닿는 위치에 허용 오차를 둔다.

[Lean Verified Precision](https://srush.github.io/LeanSoftmax/)의 소프트맥스 예제는 검증 대상이 중요한 이유를 보여준다. 1에 가까운 확률을 1로 근사하면 확률 오차는 작다. 그 값에서 1을 빼서 구하는 정답의 미분값은 통째로 사라진다.

로짓 순위와 그래디언트 방향도 따로 봐야 한다. [Z3가 찾은 반례](rounding.html?lang=ko#q2)에서는 서로 다른 두 로짓이 같은 값으로 반올림된다. 그런데 토큰이 둘이고 첫 번째가 정답이면 그래디언트는 항상 (−1, 1)의 양의 배수다. 동점이 돼도 방향은 같다.

토큰이 세 개면 순위를 모두 지켜도 방향이 달라질 수 있다. 오답 B는 두 BF16 값의 정확히 중간에 있고, 오답 A는 거기서 FP32 한 칸 위에 있다.

<figure id="fig-witness">
<div class="paper-figure">
<div class="fig-heading"><span>그림 4</span><b>세 토큰의 순위가 모두 그대로인데도 그래디언트는 2.06° 넘게 돌아간다.</b></div>
<!-- graphic: witness-ko -->
</div>
<figcaption>16.0625는 16과 16.125의 중간이다. 정확히 중간에서는 마지막 비트가 0인 쪽을 택하므로 B는 아래로, A는 위로 반올림된다. <a href="rounding.html?lang=ko#q5">Lean으로 확인한 반례</a></figcaption>
</figure>

A와 B의 차이는 2⁻¹⁹에서 1/8로 벌어진다. <code>est</code>와 <code>el</code>에서처럼 이 차이가 두 미분값의 비율을 결정한다.

오답 사이의 간격이 얼마나 변하는지 제한하면 회전각에도 상한이 생긴다. [Lean으로 증명한 결과](rounding.html?lang=ko#q5)는 어휘 크기와 무관하다. **어느 두 오답을 골라도 반올림 전후에 로짓 차이가 1/8보다 많이 변하지 않으면 그래디언트는 최대 2.07° 돌아간다.** 토큰 세 개로도 이 상한에 거의 닿는다.

이 결과는 정답이 하나인 위치의 로짓 그래디언트에 적용된다. 역전파 중의 추가 반올림은 제외한다. 어느 정도의 회전부터 학습 성능에 영향을 미치는지는 아직 알 수 없다.

<h2 id="coverage">증명은 그대로인데 모델은 달라진다</h2>

한 위치의 모든 FP32 로짓이 [−32, 32] 안에 있으면 BF16으로 한 번 반올림할 때 각각 최대 1/16만큼 움직인다. 둘이 반대 방향으로 움직여도 간격은 최대 1/8만큼 변한다. 모든 오답 쌍을 비교하지 않고도 2.07°를 보장할 수 있다.

60,000스텝에서 <code>ble</code>을 예측한 자리의 모든 로짓은 범위 안에 있었다. 90,000스텝에는 <code>ble</code>의 로짓만 해도 146.419였다. 실측 각도도 2.488°로 기준을 넘었다. 범위를 벗어난 다른 위치도 마찬가지였을까?

<figure id="fig-time">
<div class="paper-figure">
<div class="fig-heading"><span>그림 5</span><b>같은 2,048곳에서 범위 검사가 보장하는 비율이 100%에서 0%로 떨어졌다.</b></div>
<!-- graphic: timeline-ko -->
</div>
<figcaption>동점이 난 곳과 예측이 바뀐 곳도 포함했다. 60k와 90k를 선택하면 <code>ble</code>의 각도도 함께 바뀐다. <a href="rounding.html?lang=ko#range-replay">여덟 체크포인트의 측정값</a></figcaption>
</figure>

90,000스텝에는 2,048곳 모두 범위를 벗어났다. 실제로 2.07°를 넘은 곳은 <strong>1,282곳(62.6%)</strong>이었다. 범위 검사만으로 재계산 대상을 정하면 이미 기준 이내였던 766곳도 다시 계산하게 된다.

반대로 1위가 동점인 717곳만 FP32로 복구하면 모든 위치에서 1위가 일치한다. 그래도 [852곳의 그래디언트는 여전히 2.07° 넘게 돌아간다](rounding.html?lang=ko#tie-recheck). <code>ble</code>이 그중 한 곳이다.

학습 중 손실과 함께 기록할 만한 수치가 두 가지 있다. 지금 들어오는 값 중 몇 퍼센트가 증명의 조건을 만족하는가? 같은 스텝에서 위치를 무작위로 뽑아 더 높은 정밀도로 다시 계산하면 몇 퍼센트가 실제로 허용 오차를 넘는가?

<pre class="opening"><code>logits = <span class="cast">lm_head(h)</span>
loss = F.cross_entropy(logits.float(), labels)</code></pre>

두 번째 줄의 <code>.float()</code>는 손실 함수가 받는 텐서의 자료형을 정한다. 그래디언트 방향을 결정하는 오답 사이의 간격은 첫 줄에서 이미 달라질 수 있다.

**첫 줄에서 반드시 보존해야 하는 차이는 무엇일까?**

<p class="companion"><a href="rounding.html?lang=ko#questions">실험 11개 모두 보기 →</a> <a href="rounding.html?lang=ko#head-normalization">LM 헤드의 가중치 정규화</a> <a href="rounding.html?lang=ko#q7">RL의 학습·추론 불일치</a> <a href="rounding.html?lang=ko#q11">사라진 AdamW 업데이트</a></p>

<!-- graphic: notes-ko -->
