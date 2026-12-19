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

평소에 쓰는 수식만 보고는 중간값을 어떤 정밀도로 계산하고 언제 반올림하는지 알 수 없다. 여기서는 내가 자료형을 직접 정했다. [AMP](https://docs.pytorch.org/docs/stable/amp.html)를 쓰면 그중 일부를 자동으로 정해 준다.

<h2 id="intervention">같은 글을 읽혀도 반올림할 값은 달라진다</h2>

[Pythia-70M 체크포인트 8개](rounding.html?lang=ko#q3)에 *Tiny Shakespeare*의 같은 2,048개 위치를 입력했다. 모델은 FP32로 실행하고, 출력에만 BF16 변환을 추가했다. Pythia의 [원래 학습](https://github.com/EleutherAI/pythia)에는 FP16 혼합 정밀도를 썼다.

60,000스텝부터 143,000스텝까지 1·2위 격차의 중앙값은 거의 그대로였다. 그런데 1위 로짓이 커지면서 **그 중앙값 근처의 BF16 간격은 64배로 벌어졌다.**

<p id="positions">그래도 정답이 1위면 괜찮을까? 두 체크포인트에서 모델은 어느 정밀도로도 <a href="https://www.folger.edu/explore/shakespeares-works/the-tempest/read/1/2/">《템페스트》</a>의 이 단어를 정확히 완성했다. 반올림 전후로 로짓에 대한 손실의 그래디언트가 얼마나 돌아갔는지 쟀다.</p>

<!-- graphic: word-ko -->

<figure id="fig-pairs">
<div class="paper-figure" id="angles">
<div class="fig-heading"><span>그림 2</span><b>네 번 모두 같은 토큰이 단독 1위를 한 자리만 골랐다.</b></div>
<!-- graphic: pairs-ko -->
</div>
<figcaption>두 줄의 같은 칸은 같은 입력 위치다. 각 체크포인트에서 반올림 전후의 그래디언트를 FP64로 비교했다. <a href="rounding.html?lang=ko#winner-check">위치별로 대조한 방법</a></figcaption>
</figure>

**1,046곳 중 1,045곳**에서 같은 반올림이 90,000스텝에 더 큰 각도 변화를 일으켰다. 각도가 커지면 학습도 나빠질까? [작은 모델을 직접 학습해 본 결과](rounding.html?lang=ko#q6)는 일관되지 않았다.

[강화학습에서 토큰의 확률을 다시 계산하는 실험](rounding.html?lang=ko#q7)에서도 저장 방식만 바꾸자 첫 업데이트 전부터 같은 토큰에 다른 확률이 붙었다. 학습과 추론이 어긋나는 현상(TIM)이 생기는 한 가지 경로다.

<h2 id="inside">쉼표 하나가 다른 전문가에게 갔다</h2>

128개 토큰의 위치 번호에 일괄적으로 2,048을 더했다. 토큰도, 토큰 사이의 거리도 그대로다. 정확한 산술에서는 이렇게 위치를 옮겨도 [RoPE](https://arxiv.org/abs/2104.09864)를 적용한 어텐션 점수가 보존된다.

[OLMoE](https://huggingface.co/allenai/OLMoE-1B-7B-0924)의 첫 블록에서 라우터는 각 토큰을 보낼 전문가 8개를 고른다. “Come<strong class="cast">,</strong>”의 쉼표를 맡을 마지막 한 자리가 1번에서 17번으로 넘어갔다. 회전부터 라우터까지 줄곧 FP32를 썼다.

<figure id="fig-comma">
<div class="paper-figure">
<div class="fig-heading"><span>그림 3</span><b>점수 차이가 0을 지나면 여덟 번째 전문가가 바뀐다.</b></div>
<!-- graphic: comma-ko -->
</div>
<figcaption>FP32 입력을 쓴 <a href="rounding.html?lang=ko#q9">30,720곳 중 전문가가 바뀐 두 곳</a>에서 이 쉼표를 골랐다. FP64로 다시 계산하면 두 위치에서 모두 1번이 앞섰다.</figcaption>
</figure>

<h2 id="verification">학습 전에 어디까지 검증할 수 있을까?</h2>

[Anthropic의 Rattle](https://github.com/anthropics/rattle/tree/main/rattle/examples/ray_tracer)을 보면서 정형 검증을 어디에 쓸지 감이 잡혔다. 다음 연산에 꼭 필요한 성질을 먼저 적고, 반올림을 거쳐도 그 성질이 유지되는지 묻는 것이다.

<p id="direction">Z3로 <a href="rounding.html?lang=ko#q2">반올림하면 동점이 되는 두 점수</a>를 찾았다. 그래디언트 방향을 확인하려면 순위만으로는 부족했다. <a href="rounding.html?lang=ko#q5">토큰 세 개짜리 반례</a>에서 순위가 모두 유지되면서도 로짓 그래디언트가 2.06° 넘게 돌아간다는 사실을 Lean으로 증명했다. 한 토큰의 교차 엔트로피에서 이 각도의 상한을 구하려면 오답끼리의 점수 차이가 얼마나 달라지는지 보면 된다.</p>

<p id="query">어디서 반올림하느냐에 따라 검사 방법도 달라진다. <a href="rounding.html?lang=ko#q10">라우터 점수</a>를 반올림했을 때는 8·9위의 동점만 확인해도 관측한 교체를 전부 잡았다. 그 앞에 있는 <a href="rounding.html?lang=ko#q8">RMSNorm</a>에서 반올림 위치를 바꾸자 같은 검사로는 249건을 전부 놓쳤다.</p>

<p id="coverage">그래서 손실 곡선 옆에 <a href="rounding.html?lang=ko#what-i-would-log-during-training">두 가지를 함께 기록</a>하고 싶다. 지금 들어오는 값 중 몇 개에서 원하는 성질을 보장할 수 있나? 더 높은 정밀도로 다시 계산하면 실제로 그 성질이 깨지는 경우는 몇 개인가?</p>

처음에는 손실 함수의 자료형을 확인했다. 이제는 한 줄 위로 올라가서 물어볼 것 같다. **나는 어떤 차이가 당연히 남아 있을 거라고 생각했지?**

<p class="companion"><a href="rounding.html?lang=ko#questions">실험 11개 전체 보기 →</a> <a href="rounding.html?lang=ko#q4">모델 전체의 그래디언트</a> <a href="rounding.html?lang=ko#q11">저장할 때 사라진 AdamW 업데이트</a></p>

<!-- graphic: notes-ko -->
