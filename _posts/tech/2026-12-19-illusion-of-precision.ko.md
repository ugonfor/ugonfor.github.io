---
layout: essay-translation
title: "정밀도라는 착각"
subtitle: "ML 시스템에서 오류가 발생하는 근본 원인 중 하나"
---

**목차**

1. [TL;DR](#tldr)
2. [문제의식](#motivation)
3. [소프트웨어 구현과 모델 설계 사이의 불일치](#mismatch)
   1. [수식이 생략한 것](#math)
   2. [유한 정밀도 연산](#finite-precision)
   3. [반올림과 덧셈 순서](#reduction-order)
4. [수치 오차가 문제가 되는 순간](#impact)
   1. [수학적 불변성이 깨질 때](#offset)
   2. [학습이 진행되면 반올림의 영향은 어떻게 달라질까?](#training)
   3. [예측은 같아도 그래디언트는 달라진다](#gradients)
   4. [교차 엔트로피를 넘어](#routing)
5. [정밀도 너머에 남은 질문들](#open-questions)

<h2 id="tldr">TL;DR</h2>

- 대부분의 신경망 수식은 모든 연산이 정확하게 수행된다고 가정한다.
- 실제로 연산은 유한한 정밀도에서 수행되지만, **어디에서 어떤 방식으로 반올림이 일어나는지는 수식에서 대부분 생략된다.**
- 이러한 차이는 ML 시스템이 암묵적으로 의존하는 수학적 성질을 깨뜨릴 수 있다.
- 그래디언트의 방향이 달라지거나, 다른 전문가가 선택되거나, 학습과 추론 사이의 불일치가 발생할 수 있다.
- 동일한 구현에서도 학습이 진행되면서 중간값의 분포가 변하면 수치 오차의 영향 역시 크게 달라질 수 있다.
- 유한한 정밀도는 하드웨어의 여러 제약 중 하나에 불과하다. 허용 가능한 오차의 기준, 체계적인 오류 검출, 시스템을 고려한 수학적 설계는 여전히 열린 연구 과제다.

<h2 id="motivation">문제의식</h2>

현대 딥러닝은 수학적 모델과 이론을 바탕으로 한다. 그런데 신경망을 수식에서 코드로 옮기는 과정에서 수학적으로 보장되던 성질이 사라지기도 한다.

1. [A Fix for Softmax and Cross-Entropy](https://arxiv.org/abs/2610.31642)는 오랫동안 쓰여 온 소프트맥스와 교차 엔트로피 구현에서 두 가지 수치적 버그를 발견했다. 정답 로짓의 그래디언트가 0으로 사라지는 경우와, 지식 증류에서 교사와 학생의 로짓이 완전히 같은데도 그래디언트가 생기는 경우다.

2. [Defeating Nondeterminism in LLM Inference](https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/)는 temperature가 0인 경우에도 배치 크기에 따라 동일한 프롬프트에 대한 LLM의 응답이 달라질 수 있음을 보여줬다.

3. 강화학습(RL)에서는 같은 토큰을 두고도 추론 엔진과 학습 엔진이 서로 다른 확률을 계산할 수 있다. 가중치를 한 번도 업데이트하지 않은 상태에서도 마찬가지다. 이런 [학습·추론 불일치(Training–Inference Mismatch, TIM)](https://fengyao.notion.site/off-policy-rl)가 생기면 학습에 쓰이는 데이터가 학습 엔진이 가정한 정책과 다른 정책에서 나온 셈이다 <span class="paper-cite">[<a href="#ref-3" title="On the Rollout-Training Mismatch in Modern RL Systems">3</a>]</span>.

세 문제에는 각각 해법이 있다. 소프트맥스 계산식을 바꾸면 작은 그래디언트를 보존할 수 있다. 배치 크기에 영향을 받지 않는 커널을 쓰면 배치 크기가 달라져도 추론 결과가 일관된다. RL에서는 Truncated Importance Sampling (TIS)로 학습·추론 불일치가 정책 그래디언트 추정에 미치는 영향을 줄일 수 있다.

그런데 소프트맥스를 고치는 법을 안다고 해서 다음에 어느 연산을 의심해야 할지 알 수 있는 건 아니다. 비슷한 문제가 다시 나타나기 전에 찾아내려면, 수식에서 당연하게 여겼던 성질이 실제 구현에서 왜 깨지는지부터 이해해야 한다.

**수학적으로 동치인 두 계산은 어디서부터 서로 다른 결과를 내기 시작할까?**

<h2 id="mismatch">소프트웨어 구현과 모델 설계 사이의 불일치</h2>

<h3 id="math">수식이 생략한 것</h3>

2 × 2 선형층 하나를 생각해 보자.

<div class="formula"><math display="block"><mi>y</mi><mo>=</mo><mi>W</mi><mi>x</mi><mo>+</mo><mi>b</mi><mo>=</mo><mrow><mo>[</mo><mtable><mtr><mtd><mn>2</mn></mtd><mtd><mn>1</mn></mtd></mtr><mtr><mtd><mn>4</mn></mtd><mtd><mn>1</mn></mtd></mtr></mtable><mo>]</mo></mrow><mrow><mo>[</mo><mtable><mtr><mtd><mn>0.1</mn></mtd></mtr><mtr><mtd><mn>0.2</mn></mtd></mtr></mtable><mo>]</mo></mrow><mo>+</mo><mrow><mo>[</mo><mtable><mtr><mtd><mn>0.1</mn></mtd></mtr><mtr><mtd><mn>0.1</mn></mtd></mtr></mtable><mo>]</mo></mrow></math></div>

먼저 두 출력을 손으로 계산해 보자.

<div class="formula"><i>y</i>₁ = 2 × 0.1 + 0.2 + 0.1 = 0.5<br>
<i>y</i>₂ = 4 × 0.1 + 0.2 + 0.1 = 0.7</div>

이제 같은 층을 PyTorch로 구현해 보자.

```python
import torch
import torch.nn.functional as F

W = torch.tensor([[2., 1.],
                  [4., 1.]])
b = torch.tensor([0.1, 0.1])
x = torch.tensor([0.1, 0.2])

y = F.linear(x, W, b)
print(y.tolist())
# [0.5, 0.7000000476837158]
```

두 번째 값이 손계산과 조금 다른 이유는 FP32의 정밀도가 유한하기 때문이다. 그런데 이 수식 어디에 FP32로 계산하라고 썼을까?

<div class="formula"><i>y = Wx + b</i></div>

**어디에도 쓰지 않았다.**

<h3 id="finite-precision">유한 정밀도 연산</h3>

딥러닝 시스템에서는 FP32와 BF16부터 여러 값이 스케일을 공유하는 FP8·FP4 형식([MXFP8, MXFP4](https://arxiv.org/abs/2310.10537), [NVFP4](https://developer.nvidia.com/blog/introducing-nvfp4-for-efficient-and-accurate-low-precision-inference/))까지 다양한 자료형을 쓴다. 선형층 하나에서도 BF16으로 입력을 받고, 곱한 값들을 FP32로 누적한 뒤, 출력을 다시 BF16으로 저장할 수 있다.

<!-- graphic: bit-fields-ko -->

<strong id="review-bf16" class="review-question">앞서 계산한 선형층의 입력과 가중치, 편향을 모두 BF16으로 바꾸면 어떻게 될까?</strong>

```python
y_bf16 = F.linear(
    x.bfloat16(),
    W.bfloat16(),
    b.bfloat16(),
)
print(y_bf16.tolist())
```

| 정밀도 | y₁ | y₂ |
|:---|---:|---:|
| 정확한 산술 | 0.5 | 0.7 |
| FP32 | 0.5 | 0.7000000476837158 |
| BF16 | 0.5 | 0.69921875 |

두 번째 출력은 0.7보다 조금 큰 값에서 조금 작은 값으로 바뀌었다. 두 계산은 첫 곱셈 전부터 달라진다. 0.1을 FP32로 저장하면 약 0.10000000149가 되고 BF16으로 저장하면 0.10009765625가 된다.

실수를 형식 <i>p</i>로 표현할 수 있는 가장 가까운 값으로 반올림하는 연산을 <i>Q<sub>p</sub></i>라고 하자. 거리가 같으면 마지막 비트가 0인 쪽을 택한다. 텐서에는 원소마다 이 연산을 적용한다.

<div class="formula"><i><span class="cast">Q<sub>p</sub></span> : ℝ → 𝔽<sub>p</sub></i></div>

입력과 가중치, 편향을 저장할 때의 반올림을 수식에 넣어 보자.

<div class="formula"><i>y = <span class="cast">Q<sub>p</sub></span>(W) <span class="cast">Q<sub>p</sub></span>(x) + <span class="cast">Q<sub>p</sub></span>(b)</i></div>

출력도 같은 형식으로 저장하면 식 전체를 한 번 더 반올림한다.

<div class="formula"><i>y = <span class="cast">Q<sub>p</sub></span>(<span class="cast">Q<sub>p</sub></span>(W) <span class="cast">Q<sub>p</sub></span>(x) + <span class="cast">Q<sub>p</sub></span>(b))</i></div>

**모든 텐서의 정밀도를 지정하면 계산 결과도 하나로 정해질까?**

<h3 id="reduction-order">반올림과 덧셈 순서</h3>

두 번째 출력으로 돌아가 보자. 위 식에서는 내적을 정확하게 계산한다고 가정했다. 덧셈을 할 때마다 반올림하면 어떻게 될까?

<div class="formula"><i>y₂ = 4 × 0.1 + 0.2 + 0.1</i></div>

세 항을 <i>u = 0.2</i>, <i>v = 4 × 0.1</i>, <i>w = 0.1</i>로 두자. 덧셈 순서를 직접 정하기 위해 세 항을 따로 더한다. 각 자료형 안에서는 괄호의 위치만 바꾼다.

```python
formats = (
    torch.float32, torch.bfloat16
)
for dtype in formats:
    u = x[1].to(dtype)
    v = 4 * x[0].to(dtype)
    w = b[1].to(dtype)
    left = (u + v) + w
    right = u + (v + w)
    print(left.item(), right.item())
```

| 덧셈 순서 | FP32 | BF16 |
|:---|---:|---:|
| (u + v) + w | 0.7000000476837158 | 0.703125 |
| u + (v + w) | 0.699999988079071 | 0.69921875 |

**입력도 정밀도도 같은데 결과가 다르다.**

BF16에서 <i>u</i>와 <i>v</i>를 먼저 더하면 부분합은 0.6015625로 반올림된다. <i>v</i>와 <i>w</i>를 먼저 더하면 0.5로 반올림된다. 마지막 덧셈은 이렇게 반올림된 값을 입력으로 받는다.

<!-- graphic: sum-order-ko -->

이 예제에서는 덧셈의 결합법칙이 성립하지 않는다 <span class="paper-cite">[<a href="#ref-6" title="What Every Computer Scientist Should Know About Floating-Point Arithmetic">6</a>]</span>.

<div class="formula"><i><span class="cast">Q<sub>p</sub></span>(<span class="cast">Q<sub>p</sub></span>(u + v) + w) ≠ <span class="cast">Q<sub>p</sub></span>(u + <span class="cast">Q<sub>p</sub></span>(v + w))</i></div>

GPU 커널에서는 스레드들이 내적 계산을 어떻게 나눠 맡느냐에 따라 먼저 더하는 항이 달라진다. 분산 학습에서는 여러 장치가 부분합을 합치는 순서가 같은 역할을 한다. 수식에서 생략한 괄호의 위치를 실행 방식이 결정하는 셈이다.

[Defeating Nondeterminism in LLM Inference](https://thinkingmachines.ai/blog/defeating-nondeterminism-in-llm-inference/)는 배치 크기에 따라 GPU 커널이 일을 나누는 방식이 달라지면서 덧셈 순서도 바뀔 수 있음을 보여준다. 이때 생기는 반올림 차이로 1위와 2위 로짓의 순서가 뒤집히면, 매번 가장 높은 점수의 토큰을 고르더라도 응답이 달라진다.

<h2 id="impact">수치 오차가 문제가 되는 순간</h2>

그래서 작은 수치 오차가 실제로 학습에 영향을 줄까?

학습 데이터 한 건부터 살펴보자. 모델 출력에서 생긴 오차가 손실과 가중치 업데이트에 쓰이는 그래디언트에 어떻게 전달되는지 따라가 보자.

<h3 id="offset">수학적 불변성이 깨질 때</h3>

**모든 로짓에 똑같이 16을 더하면 손실이 달라질까?**

<div class="noted-example">
<p>어휘가 5만 개인 가상의 모델을 생각해 보자. “The capital of France is” 다음에 올 정답 토큰 <i>Paris</i>의 점수는 0.03125, 2위인 <i>Rome</i>의 점수는 0이다. 계산을 단순하게 하려고 나머지 49,998개 토큰의 로짓은 모두 −12로 둔다.</p>
<p>이제 <em>모든</em> 로짓에 16을 더해 보자. Paris는 16.03125, Rome은 16, 나머지는 4가 된다. 어떤 두 토큰을 골라도 점수 차이가 그대로이므로 수식대로라면 손실도 같다.</p>
<details class="margin-note" id="identity">
<summary>왜 손실이 같을까?</summary>
<p>모든 로짓에 <i>c</i>를 더하면 소프트맥스의 분자와 분모에 똑같이 <i>e</i><sup>c</sup>가 곱해져 약분된다. 정답을 포함한 모든 토큰의 확률이 그대로다. 이를 <strong>평행이동 불변성</strong>이라고 한다.</p>
<div class="formula"><i>Lᵧ</i>(<i>z</i> + <i>c</i>𝟙) = <i>Lᵧ</i>(<i>z</i>)</div>
</details>
</div>

이제 모델의 마지막 선형층인 LM head가 로짓을 BF16으로 반환한다고 하자. 두 번째 줄에서는 이 값을 FP32로 변환해 손실을 계산한다.

```python
logits = lm_head(h)
loss = F.cross_entropy(logits.float(), labels)
```

원래 로짓은 모두 BF16으로 정확히 저장된다. 그런데 16 다음으로 큰 BF16 값은 16.125다. 이동한 로짓 5만 개 중 반올림으로 값이 바뀌는 건 하나뿐이다. **Paris가 16.03125에서 16으로 내려가면서 Rome과 동점이 된다.**

<!-- graphic: gap-ko -->

두 번째 줄에서 FP32로 바꿔도 두 점수는 여전히 16이다. Paris의 확률은 44.1%에서 43.3%로 떨어지고, 교차 엔트로피는 약 0.82에서 0.84로 커진다.

편향이 없는 LM head의 가중치를 <i>W</i>, 은닉 상태를 <i>h</i>라고 하자. 수식에서 빠진 연산은 <i>Wh</i>를 손실 함수에 넘기기 직전의 반올림이다.

<!-- graphic: equations-ko -->

Paris의 로짓에 대한 손실의 미분값은 <i>P</i>(Paris) − 1이다. 이 값도 약 −0.559에서 −0.567로 바뀐다.

<h3 id="training">학습이 진행되면 반올림의 영향은 어떻게 달라질까?</h3>

앞에서는 모든 로짓에 16을 더하자 Paris와 Rome이 동점이 됐다. **실제 학습에서도 로짓이 다 함께 커지면서 두 후보의 차이가 사라질까?**

학습이 진행되면서 반올림 오차가 어떻게 달라지는지 다음 프롬프트로 살펴보자.

```text
France: Paris
Italy: Rome
France: Paris
Italy: Rome
France:
```

초기화 직후부터 14만 3천 스텝까지 [Pythia-70M의 체크포인트 8개](rounding.html?lang=ko#paris-replay)에 같은 프롬프트를 입력했다. 모델은 FP32로 실행하고 LM 헤드 출력만 BF16으로 반올림했다.

<!-- graphic: vocab-ko -->

같은 프롬프트에서 1천 스텝과 14만 3천 스텝의 로짓 분포를 나란히 비교해 보자.

<!-- graphic: offset-change-ko -->

두 체크포인트 사이에서 로짓의 평균은 1,058.89만큼 증가했다. 앞서 살펴봤듯이, 정확한 산술에서는 모든 로짓에 같은 상수를 더해도 소프트맥스 확률은 변하지 않는다.

하지만 BF16에서는 평균 근처에서 표현 가능한 값 사이의 간격이 **512배** 커졌다.

결국 반올림으로 1위와 2위 토큰의 점수 차이가 사라질 수 있다.

12만 스텝에서 Paris는 Rome에 1.14점 앞섰다. 이 구간에서 BF16 간격은 4다. Paris는 668로 올라가고 Rome은 664로 내려가면서 **격차가 4점으로 벌어졌다.**

14만 3천 스텝에서는 Rome이 앞섰다. Rome의 1078.44와 Paris의 1077.78은 모두 1080으로 반올림됐다. Italy의 1076.23도 마찬가지였다. 이 구간에서 BF16 간격은 8이다. **세 토큰이 공동 1위**가 됐다.

**일반적인 텍스트에서도 이런 일이 자주 일어날까?**

<div class="noted-example">
<p><a href="rounding.html?lang=ko#q3">Pythia-70M 체크포인트 8개</a>로 <i>Tiny Shakespeare</i>의 같은 2,048개 위치에서 다음 토큰을 예측했다. 모델은 FP32로 실행하고 LM 헤드 출력만 BF16으로 반올림했다.</p>
<details class="margin-note" id="tiny-shakespeare">
<summary>Tiny Shakespeare</summary>
<p>셰익스피어 희곡의 대사를 모은 텍스트다. 이 실험에서는 마지막 10%에서 뽑은 16개 구간을 사용했다. <a href="https://github.com/karpathy/char-rnn/tree/6f9487a6fe5b420b7ca9afb0d7c078e37c1d1b4e/data/tinyshakespeare">원본 데이터</a></p>
</details>
</div>

각 위치에서 반올림 전후로 로짓에 대한 교차 엔트로피 그래디언트를 구하고 두 벡터가 이루는 각도를 쟀다. 0°라면 두 그래디언트의 방향이 같다.

<figure id="fig-drift">
<div class="paper-figure">
<!-- graphic: drift-ko -->
</div>
<figcaption>두 그래프 모두 동점이 생긴 곳을 포함한 같은 2,048개 위치를 다룬다. 각 체크포인트에서 FP32 로짓과 이를 BF16으로 반올림한 로짓을 비교했다. 두 그래디언트 모두 FP64로 계산했다. <a href="/assets/files/precision/evidence/winner-positions.csv">위치별 측정값</a></figcaption>
</figure>

6만 스텝에서는 가장 크게 돌아간 그래디언트도 회전각이 1.32°였다. 14만 3천 스텝에서는 <strong>회전각의 중앙값이 12.17°</strong>였다. 전체 2,048곳 중 1,342곳(65.5%)에서 그래디언트가 10° 넘게 돌아갔다.

이때 1,749곳에서 동점이 생겼다. <strong id="review-winner" class="review-question">반올림 후에도 같은 토큰이 단독 1위를 지킨 나머지 299곳은 어땠을까?</strong>

<h3 id="gradients">예측은 같아도 그래디언트는 달라진다</h3>

반올림 후에도 같은 토큰이 단독 1위를 지킨 [299곳 중 **184곳(61.5%)**](rounding.html?lang=ko#winner-check)에서 로짓에 대한 그래디언트의 방향이 10° 넘게 달라졌다.

앞서 본 수도 목록의 12만 스텝으로 돌아가 보자. 반올림 후에도 Paris는 1위였고, Rome과의 격차는 1.14점에서 4점으로 더 벌어졌다. 그런데 그래디언트는 **13.22°** 돌아갔다.

**무엇이 그래디언트의 방향을 바꿨을까?**

정답 토큰이 <i>y</i>일 때 교차 엔트로피를 로짓 <i>z</i>에 대해 미분하면 다음과 같다.

<div class="formula"><i>g</i> = ∇<sub><i>z</i></sub> <i>L</i><sub><i>y</i></sub> = softmax(<i>z</i>) − <i>e</i><sub><i>y</i></sub></div>

그리디 디코딩에서는 어느 토큰의 점수가 가장 높은지만 알면 된다. 반면 그래디언트는 **전체 확률 분포**에 따라 달라진다. 정답인 Paris의 성분은 <i>P</i>(Paris) − 1이고, 나머지 토큰의 성분은 각 토큰의 확률과 같다.

오답인 Rome과 France를 보자. 반올림 전에는 Rome의 확률이 France의 4.28배였다. 두 로짓이 모두 664로 반올림되자 두 확률도 같아졌다. 벡터의 길이만 바뀐다면 두 성분의 비율은 그대로여야 한다. 이 비율이 달라졌다는 건 그래디언트의 방향도 바뀌었다는 뜻이다.

<strong id="review-paris" class="review-question">그렇다면 Paris의 점수만 반올림하면 어떻게 될까?</strong>

<!-- graphic: gradient-ko -->

Paris의 로짓만 반올림하자 그래디언트의 길이는 원래의 38.6%로 줄었고 방향은 그대로였다. 오답 로짓만 반올림하자 전체를 반올림했을 때와 똑같이 **13.22°** 돌아갔다.

**왜 두 회전각이 정확히 같을까?**

<i>p</i> = softmax(<i>z</i>)라고 하자. 정답 토큰 <i>y</i>를 제외하고 나머지 확률의 합이 1이 되도록 다시 나누면 오답들 사이의 확률 분포 <i>q</i>를 얻는다. 정답에서는 <i>q</i><sub><i>y</i></sub> = 0이고, 각 오답에서는 <i>q</i><sub><i>i</i></sub> = <i>p</i><sub><i>i</i></sub> / (1 − <i>p</i><sub><i>y</i></sub>)이다. 이제 그래디언트를 두 부분으로 나눠 쓸 수 있다.

<div class="formula">∇<sub><i>z</i></sub> <i>L</i><sub><i>y</i></sub> = (1 − <i>p</i><sub><i>y</i></sub>)(<i>q</i> − <i>e</i><sub><i>y</i></sub>)</div>

앞의 1 − <i>p</i><sub><i>y</i></sub>는 벡터의 길이를 조절한다. **방향은 오답들이 그 확률을 어떤 비율로 나눠 갖는지에 따라 결정된다.** Paris의 로짓만 바꾸면 Rome과 France의 확률비는 그대로다. 다른 어떤 오답 쌍을 골라도 마찬가지다.

‘오답만’에서 Paris의 로짓은 666.509로 그대로인데도 확률은 46.12%에서 40.87%로 떨어진다. 오답 로짓이 바뀌면서 소프트맥스의 분모도 달라지기 때문이다. 여기서 Paris까지 반올림하면 그래디언트의 길이는 다시 달라져도 <i>q</i>는 그대로다. 그래서 두 경우의 회전각이 같다.

Paris가 1위인지만 확인했다면 이 회전을 놓쳤을 것이다. 여기서 잰 각도는 로짓에 대한 두 그래디언트가 이루는 각이다. 실제 파라미터 업데이트 방향에는 나머지 층과 옵티마이저도 영향을 준다.

<h3 id="routing">교차 엔트로피를 넘어</h3>

교차 엔트로피에서만 이런 일이 일어날까?

입력 토큰의 임베딩을 읽을 때부터 옵티마이저가 가중치를 갱신할 때까지, 모델이 다루는 값의 정밀도는 유한하다. **학습의 어느 단계에서든 반올림이 결과를 바꿀 수 있다.**

<figure id="fig-pipeline">
<!-- graphic: pipeline-ko -->
<figcaption>학습 단계별 수치 오차의 원인과 영향을 보여주는 대표 사례들이다. 한 층에서 반올림한 출력은 다음 층의 입력이 된다. <i>N</i>개 층을 거치며 오차가 누적될 수 있지만 매 층 커지는 것은 아니다. <a href="rounding.html?lang=ko#precision-across-a-training-step">연산별 그림과 실험 보기&nbsp;↗</a></figcaption>
</figure>

**작은 차이가 사라진다면?**

<div class="formula"><i><span class="cast">Q</span>(x + δ) = <span class="cast">Q</span>(x), &nbsp; δ ≠ 0</i></div>

- **잔차 스트림.** 큰 활성값에 작은 보정값을 더하면 반올림 후 원래 값으로 돌아갈 수 있다 <span class="paper-cite">[<a href="#ref-9" title="MAI-Thinking-1: Building a Hill-Climbing Machine">9</a>]</span>.
- **그래디언트 누적.** 누적값의 크기가 커지면 [새로 더한 값이 합에서 사라질 수 있다](rounding.html?lang=ko#small-additions) <span class="paper-cite">[<a href="#ref-10" title="The Llama 3 Herd of Models">10</a>]</span>.
- **Muon.** <span class="paper-cite">[<a href="#ref-11" title="Muon: An optimizer for hidden layers in neural networks">11</a>]</span> [2 × 2 행렬 반례](rounding.html?lang=ko#muon-iteration)에서는 Newton–Schulz의 첫 번째 반복을 BF16으로 계산하자 서로 달랐던 두 행이 같아졌다. FP32 결과와의 각도 차이는 **첫 번째 반복 후 0.55°에서 다섯 번째 반복 후 50.41°로** 커졌다.

**작은 오차가 선택을 바꾼다면?**

라우터가 토큰마다 전문가 8개를 고른다고 하자 <span class="paper-cite">[<a href="#ref-12" title="OLMoE: Open Mixture-of-Experts Language Models">12</a>]</span>. 8위와 9위의 점수가 거의 같다면 작은 오차만으로도 순위가 뒤집힐 수 있다. 오차가 처음 생긴 곳은 라우터보다 몇 단계 앞선 연산일 수도 있다.

- **RoPE.** <span class="paper-cite">[<a href="#ref-13" title="When Precision Meets Position: BFloat16 Breaks Down RoPE in Long-Context Training">13</a>]</span> 모든 위치 ID에 2,048을 더해도 토큰 사이의 거리는 그대로다. 그런데 회전 연산을 FP32로 수행한 실험에서도 [쉼표 하나를 처리하는 전문가 8개 중 하나가 바뀌었다](rounding.html?lang=ko#q9).
- **RMSNorm.** <span class="paper-cite">[<a href="#ref-14" title="gpt-oss reference implementation">14</a>]</span> 계수를 곱하기 직전에 하던 BF16 변환을 곱셈 직후로 옮기자 [30,720곳 중 249곳에서 선택된 전문가가 바뀌었다](rounding.html?lang=ko#q8).
- **MoE 라우팅.** 라우터 점수를 BF16으로 반올림하자 [198곳에서 8위와 9위가 동점이 됐다](rounding.html?lang=ko#q10). 그중 97곳에서 선택된 전문가가 바뀌었다. [Rollout Routing Replay](https://arxiv.org/abs/2510.11370)는 롤아웃 때 선택한 전문가를 기록해 학습 때도 같은 전문가에게 토큰을 보낸다 <span class="paper-cite">[<a href="#ref-15" title="Stabilizing MoE Reinforcement Learning by Aligning Training and Inference Routers">15</a>]</span>.

**같은 모델이 다른 결과를 낸다면?**

- **FlashAttention.** 타일 크기를 바꾸면 부분합을 모을 때 [덧셈 순서](#reduction-order)가 달라질 수 있다 <span class="paper-cite">[<a href="#ref-16" title="FlashAttention: Fast and Memory-Efficient Exact Attention with IO-Awareness">16</a>, <a href="#ref-17" title="Is Flash Attention Stable?">17</a>, <a href="#ref-18" title="Why Low-Precision Transformer Training Fails: An Analysis on Flash Attention">18</a>]</span>.
- **병렬화.** 그래디언트나 행렬곱의 부분 결과, 전문가별 출력을 여러 GPU에서 합칠 때 작업을 나누는 방식에 따라 합산 순서가 달라질 수 있다 <span class="paper-cite">[<a href="#ref-19" title="DeepSeek-V4: Towards Highly Efficient Million-Token Context Intelligence">19</a>, <a href="#ref-20" title="RL infrastructure at Microsoft AI">20</a>]</span>.
- **학습–추론 불일치.** 가중치가 같고 두 엔진 모두 BF16을 써도 반올림하는 위치는 다를 수 있다. [Qwen 모델 4개를 대상으로 한 RL 실험](https://arxiv.org/pdf/2610.32951#page=7)에서는 RoPE 경로의 반올림 위치만 맞춰도 기존 설정에서 나타났던 학습 붕괴를 막을 수 있었다 <span class="paper-cite">[<a href="#ref-21" title="Where Rounding Happens Matters: Rounding-Location Alignment Stabilizes LLM Reinforcement Learning">21</a>]</span>.

이러한 문제를 해결하기 위해 전용 커널을 개발하고, 일부 연산의 정밀도를 높이고, 학습 알고리즘까지 수정해 왔다.

서로 달라 보이는 이 사례들에는 공통점이 있다. **수식은 실제로 연산이 어떻게 수행되는지 충분히 담아내지 못한다.**

<h2 id="open-questions">정밀도 너머에 남은 질문들</h2>

유한한 정밀도는 수식에서 생략되는 수많은 요소 중 하나에 불과하다.

오늘날 ML 시스템은 메모리 용량과 대역폭, 연산 처리량, 통신 대역폭의 제약을 받는다. 이런 제약 안에서 모델을 학습하기 위해 근사 계산을 도입하고, 여러 장치에 연산을 나누고, 때로는 시스템의 각 구성 요소를 비동기적으로 실행한다.

이런 결정 중 상당수는 모델을 수학적으로 설계하고 한참 뒤에야 구현 단계에서 이뤄진다.

**학습 중에 관찰하는 현상 중 얼마나 많은 부분이 우리가 설계한 모델에서 비롯되고, 얼마나 많은 부분이 그 모델을 학습하기 위해 만든 시스템에서 비롯될까?**

여기서 더 살펴볼 질문이 몇 가지 있다.

- **어느 정도의 오차까지 허용할 수 있을까?** 그래디언트의 방향이 1° 달라지는 건 허용할 수 있을까? 10°라면 어떨까? 무해한 수치적 잡음과 학습 동역학을 근본적으로 바꾸는 오차를 어떻게 구분할 수 있을까? 학습이 진행되면 허용 기준도 달라져야 할까?

- **오차의 원인을 체계적으로 찾아낼 수 있을까?** 이 글에서 다룬 문제 중 상당수는 해당 구현이 널리 쓰이기 시작한 지 수년이 지나서야 발견됐다. 구현이 보존해야 할 성질을 형식적으로 명세하고, 그 성질이 성립하는 조건을 도출한 뒤, 학습 중에도 그 조건이 계속 충족되는지 확인할 수 있을까?

- **모델을 수학적으로 설계할 때 시스템의 제약을 더 잘 반영할 수 있을까?** 처음부터 수치 정밀도와 반올림 방식, 하드웨어의 제약을 고려한다면 어떨까? 이런 제약에 덜 민감한 아키텍처와 정규화 기법, 옵티마이저를 설계할 수 있을까?

우리는 설계한 모델을 최적화하기 위해 막대한 연산 자원을 투입한다. 그런데 그보다 먼저 물어야 할 근본적인 질문이 있다.

**우리는 정말 수식으로 표현한 그 모델을 학습하고 있는 걸까?**

*2부에서는 이 간극을 좁히기 위한 두 가지 접근법인 정형 검증(Formal Verification)과 시스템을 고려한 수학적 설계(System-Aware Mathematical Design)를 살펴본다.*

<h2 id="references">참고문헌</h2>

<!-- graphic: references -->

<!-- graphic: citation -->

<h2 id="appendix">부록</h2>

[실험 기록 · 정밀도에 따른 오차 측정과 재현 방법](rounding.html?lang=ko)
