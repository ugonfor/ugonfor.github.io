---
layout: experiment-translation
title: "PyTorch가 교차 엔트로피를 0으로 돌려줄 때"
subtitle: "정밀도라는 착각 ② · Apple M4 실험 기록"
takeaway: "CPU와 MPS에서 검사한 14개 조합 모두 129개 점수 차이 중 45개에서 정답 위치에 따라 손실이 0과 양수로 갈렸고, FP32 덧셈 두 번을 검증한 결과로 그 구간을 예측할 수 있었다."
---

<p class="exp-links"><a href="/experiments/loss-checks/note/?lang=ko">짧은 검증 노트</a> · <a href="#questions">질문 7개</a> · <a href="#files">코드와 데이터</a></p>

<figure id="overview">
<div class="lc-heading">정답 위치에 따라 손실이 달라지는 구간<small>2.16.0 · CPU · FP32</small></div>
<div id="moving"></div>
<div class="controls lc-controls"><button type="button" id="play">재생</button><label for="cover-gap">간격 <output id="cover-value">17</output></label><input id="cover-gap" type="range" min="0" max="128" value="64"><button id="still" type="button">17에서 멈춤</button></div>
<figcaption>음영은 같은 세 점수에서 0과 양수가 함께 나온 구간이다. 슬라이더를 움직여 각 측정값을 볼 수 있다.</figcaption>
</figure>

## 실험 설정

후보의 번호만 바꾸면 [교차 엔트로피](https://docs.pytorch.org/docs/stable/generated/torch.nn.modules.loss.CrossEntropyLoss.html)는 같아야 한다. 두 오답의 점수를 같게 두고 가장 높은 점수와 정답 번호를 함께 옮겼다. PyTorch 일곱 버전을 CPU와 MPS에서 실행해 자연로그 단위의 손실과 각 점수에 대한 그래디언트를 기록했다. 기준값은 십진 100자리 정밀도로 계산했다. 별도로 FP32에서 세 항을 더하는 두 가지 순서를 검증했다.

<details>
<summary>실행 환경과 재현 방법</summary>

Apple M4 맥미니, macOS 15.6 arm64, CPU 스레드 2개를 썼다. PyTorch 2.10.0부터 2.16.0까지 각 마이너 버전의 첫 배포판을 사용했다. 2.13.0만 Python 3.11.14이고 나머지는 3.12.12다. 즉시 실행 모드에서 자동 형변환과 MPS의 CPU 대체 실행을 껐다. CPU는 FP16·BF16·FP32·FP64를, MPS는 앞의 세 가지를 실행했다. CUDA 장치가 없어 실행하지 못했다. 설치 환경도 일부 달라서 차이의 원인을 특정 버전 변경 하나로 단정할 수 없다.

모두 유한한 합성 입력이다. 핵심 FP32 사례에서는 점수를 정확히 표현할 수 있고 기준 출력은 정규수다. NaN·무한대·오버플로·비정규수 처리·융합 커널·실제 학습 중 빈도와 품질은 결론에서 제외한다. 0은 부호와 무관하게 반환값이 정확히 0인 경우다. 상대오차는 |측정값 − 기준값| / |기준값|이고 기준값이 0이면 절대오차를 쓴다. 그림에서만 자릿수를 줄였다.

아래에서 run.py와 results.json을 받는다. 재현 ZIP에는 짧은 예제와 SMT 질의 10개, 별도 검산 코드도 있다. 별도 폴더에서 torch, mpmath 1.3.0, z3-solver 5.5.0.0을 설치하고 다음 명령을 쓴다. 다른 버전의 파이썬 실행 파일은 --python 옵션으로 여러 개 추가할 수 있다. 증명만 실행할 때는 z3-solver만 필요하다. 하단의 실행 시간은 환경 설정, 불러오기, 기준값 준비와 사전 탐색을 제외했다.

    python run.py --out replay.json
    python run.py --proof --out proof.json

</details>

## 실험

### [완료] 정답 번호만 바꿔도 손실이 달라질까?

간격이 17일 때 2.16 CPU에서 첫째와 둘째 칸의 손실은 0이고 셋째 칸은 1.19209 × 10⁻⁷이었다. 세 칸의 기준값은 모두 8.27988 × 10⁻⁸이다.

<figure id="fig-1">
<div class="lc-options"><label>버전 <select id="version"></select></label><label>장치 <select id="device"><option value="cpu">CPU</option><option value="mps">MPS</option></select></label></div>
<div id="static-plot"></div>
<div class="controls lc-controls"><label for="gap">간격 <output id="gap-value">17</output></label><input type="range" min="0" max="128" value="64" id="gap"><button id="at17" type="button">↺ 17</button></div>
<div id="positions-table"></div>
<figcaption>그림 1. 곡선이 같은 두 자리를 한 선으로 묶었다. 표에서는 세 자리의 그래디언트를 각각 볼 수 있다.</figcaption>
</figure>

<details>
<summary>입력, 기준값과 최소 재현 코드</summary>

간격 d에서 정답 점수는 d/2, 두 오답은 −d/2다. t = 2 exp(−d)라 두면 기준 손실은 log1p(t), 정답 미분값은 −t/(1+t), 두 오답 미분값은 각각 그 절반에 부호를 바꾼 값이다. 입력은 모두 이진수로 정확히 표현된다. 간격 129개를 한 배치 387행으로 계산하고 역전파에 1을 넣었다. 간격 17에서는 한 행씩 다시 실행했고 모든 환경에서 배치와 손실 및 정답 미분값이 같았다.

간격 17에서 양수가 남는 자리는 CPU의 경우 셋째다. MPS의 경우 2.10~2.14에서 둘째, 2.15~2.16에서 셋째다. 각 환경에서 한 자리라도 손실이 다른 간격은 71개였다. 그중 45개에서 0과 양수가 갈렸다. 비교하기 위해 고른 입력이므로 이 비율을 학습 중 발생률로 볼 수 없다.

```python
import torch
import torch.nn.functional as F

x = ((torch.eye(3) - 0.5) * 17).requires_grad_()
y = F.cross_entropy(x, torch.arange(3), reduction="none")
y.sum().backward()
print(y.tolist(), x.grad.diag().tolist())
```

</details>

### [완료] 어디까지 증명할 수 있을까?

0보다 크고 1 이하인 FP32 값 u 중에서 2⁻²⁵ < u ≤ 2⁻²⁴일 때에만 첫 식이 1이고 둘째 식이 1보다 크다. 측정한 간격에서는 16.640625부터 17.328125까지다.

<figure id="fig-2">
<div class="paths"><div><b>1부터 더할 때</b>RN(RN(1 + u) + u)</div><div><b>두 오답부터 더할 때</b>RN(1 + RN(u + u))</div></div>
<div id="proof-output"></div>
<figcaption>그림 2. 간격 17에서 u는 exp(−17)을 FP32로 반올림한 값이다. 증명은 u를 입력으로 받은 뒤의 두 덧셈을 다룬다.</figcaption>
</figure>

<details>
<summary>솔버 질의, 서로 다른 오답과 전수 검사</summary>

RN은 가장 가까운 수로 반올림하고 정확히 중간이면 끝 비트가 짝수인 쪽을 택한다. Z3는 반례 한 개를 찾은 뒤 구간 안에서 규칙을 어기거나 구간 밖에서 같은 현상이 생길 수 없음을 확인했다. 증명의 입력은 반올림된 u다. 간격을 u로 바꿀 때 100자리 지수 함수 결과를 FP64를 거쳐 FP32로 변환했다. 지수·로그 함수, 컴파일러 최적화, 커널의 실제 덧셈 순서는 증명 범위 밖이다.

같은 간격 129개와 서로 다른 간격 28쌍에서 exp(d)를 84차 테일러 다항식과 양의 나머지 항의 등비급수 상한 사이에 가둔 뒤 역수를 취했다. 오답 지수항의 합 t에 대해 log(1+t)는 교대급수 4차와 5차 부분합으로, t/(1+t)는 단조성으로 범위를 구했다. 파이썬의 정수·유리수 연산으로 계산한 구간은 서로 다른 FP32 지수항 131개와 FP64 기준 출력 314개 모두에서 양옆 반올림 경계 안에 들어갔다.

이 157개 조건에서는 각 지수항을 독립적으로 가장 가까운 FP32 값에서 위아래 4,652칸까지 움직여도 두 덧셈 결과가 1인지 여부는 그대로다. 덧셈과 반올림이 단조로워 양 끝만 검사하면 된다. 간격 17.328125에서 두 항을 모두 4,653칸 낮추면 판정이 달라진다. 131개 인수에 별도로 호출한 torch.exp는 각 환경에서 최대 한 칸 차이였다. 교차 엔트로피 내부에서 쓰인 지수 함수까지 측정한 것은 아니다.

서로 다른 양의 FP32 항 u와 v가 각각 2⁻²⁴ 이하이면 첫 식은 1이고 둘째 식은 RN(u + v) > 2⁻²⁴일 때만 1보다 크다. 별도 입력으로 16.6875부터 18.4375까지 0.25 간격의 값에서 둘씩 뽑아 28쌍을 만들었다. (0, −a, −b)의 여섯 순열에 대해 간격 17에서 관찰한 위치로 덧셈 순서를 예측했다. 손실과 정답 미분값 모두 환경마다 0인 144개와 0이 아닌 24개를 정확히 맞혔다. 내부 구현은 출력만으로 확정할 수 없다.

이미 주어진 오답 지수항의 합 r에 대해 D = RN(1+r)라 하자. [2⁻³⁰, 2⁻²⁴]에서 RN(RN(1/D)−1)은 0이고 RN(−r/D)는 −r임을 Z3로 확인했다. 별도로 0보다 크고 1 이하인 FP16 값 15,360개를 정확한 유리수로 해석하고 매 단계 FP16으로 반올림했다. 앞 식은 4,096개에서 0이 됐고 뒤 식은 모두 음수였다. 뒤 식의 −r/(1+r) 대비 최대 상대오차는 0.09204%다. 비정규수도 보존하는 모형에서 표현 가능한 r마다 한 번씩 셌다.

</details>

### [완료] 어느 자리에 놓아도 사라질 수 있을까?

(9, −9, −9)를 넣은 FP32 교차 엔트로피에서 14개 조합 모두 손실과 정답 그래디언트가 0이었다. 이 간격에서 청크 실행이 확인된 FP32 대조군 22건도 같았다.

<figure id="fig-3">
<div class="lc-options"><label>간격 <select id="control-gap"><option>2</option><option>15</option><option selected>18</option><option>40</option></select></label><span>2.16.0 · CPU · FP32</span></div>
<div id="known"></div>
<div id="precision"></div>
<figcaption>그림 3. 간격 15에서는 0이 되기 전부터 오차가 크다. 아래 표는 검사한 간격 중 정답을 첫 칸에 둔 경우 처음 0이 나온 지점이다.</figcaption>
</figure>

<details>
<summary>실행 경로와 정밀도별 한계, 허용오차</summary>

공개 사례의 점수 차이는 15와 18이다. 18에서 기준 손실은 3.0460 × 10⁻⁸이다. 오답 그래디언트가 남아 |Σg|/Σ|g|는 1이다. 절대오차 10⁻⁷만 허용하면 0도 통과한다. 15에서 FP32 CPU의 손실은 7.15256 × 10⁻⁷로 기준값 6.11804 × 10⁻⁷보다 약 17% 크다.

선형층 가중치는 단위행렬이다. LCE에서 options=None이면 일반 경로이고 LinearCrossEntropyOptions()를 넘기면 청크 경로를 요청한다. 한 행의 정답 인덱스(mean, none)와 원핫 확률 벡터(mean)에 대해 역전파 노드와 경고를 저장했다. 2.10~2.12에는 LCE가 없었다. 2.13에서 확률 벡터는 일반 경로로 돌아가 장치별로 2건, 이후 버전은 3건씩 청크 경로가 확인됐다. 입력 그래디언트만 측정했고 큰 어휘에서의 가중치 그래디언트는 다루지 않았다.

간격은 0부터 24까지 0.5씩, 추가로 32, 36, 37, 38, 40을 사용했다. 일곱 버전에서 첫 0의 위치가 같았다. FP16에서는 간격 17의 기준 정답 그래디언트가 비정규수이고 18에서는 오답의 개별 그래디언트가 0으로 반올림된다. 이 경우 표현 한계를 따로 봐야 한다. FP32에서 정답을 기준으로 오답 지수항만 더해 log1p에 넣은 경로는 129개 세부 간격 모두 손실과 정답 미분값의 상대오차가 2 × 10⁻⁷ 미만이었다. 정답이 가장 높은 이 입력군에서만 비교했다.

</details>

### [완료] 그래디언트 합이 0이어도 놓치는 것은?

저장할 때 1/32 차이가 사라져 동점이 됐는데도 그래디언트 합은 정확히 0이었다. 간격을 보존한 평행이동은 각 환경에서 6,561개 모두 손실과 그래디언트가 같았다.

<figure id="fig-4">
<div id="shifts"></div>
<figcaption>그림 4. 16을 더한 두 행은 저장 형식만 다르다. 손실에는 모두 FP32로 전달했다.</figcaption>
</figure>

<details>
<summary>어떤 범위를 전부 검사했나?</summary>

−1부터 1까지 0.25 간격의 값 세 개를 뽑는 모든 세 점수 조합에 −4부터 4까지 정수를 더했다. 0을 포함한다. 729 × 9개 모두 FP32 스칼라 모형에서 최댓값을 뺀 결과가 같았다. 실제 커널은 729행씩 FP32 손실과 모든 미분값을 수치적으로 정확히 비교했다. BF16 저장과 큰 FP32 이동으로 간격이 바뀐 사례는 간격 보존 전제 밖이다. 실수 항등식 Σg = 0은 L(z + c·1)을 c로 미분해 얻는다. 부동소수점에서는 이동 전에도 반올림 잔차가 남을 수 있다.

</details>

### [완료] 이진 분류에서 부호와 정답을 함께 뒤집으면?

−18에 정답 0을 준 FP32 손실은 모든 환경에서 0이었다. +18에 정답 1을 준 쪽은 2.16에서 두 장치 모두 그래디언트가 돌아왔지만 반대편 손실은 여전히 0이었다.

<figure id="fig-5">
<div id="binary"></div>
<figcaption>그림 5. 손실은 같고 그래디언트는 부호만 달라야 한다. 역전파만 확인하면 남은 순전파 오차를 놓친다.</figcaption>
</figure>

<details>
<summary>이진 교차 엔트로피에서 생기는 다른 소거</summary>

[이진 손실](https://docs.pytorch.org/docs/stable/generated/torch.nn.modules.loss.BCEWithLogitsLoss.html)은 (m, 1)과 (−m, 0) 모두 log1p(exp(−m))이다. 기준 그래디언트는 각각 ∓exp(−m)/(1+exp(−m))이다. m=18에서 손실과 미분값의 크기는 약 1.523 × 10⁻⁸이다. FP32 측정값은 (1−y)x − logsigmoid(x)를 따로 계산한 결과와 일치했다. 음수 쪽을 RN(RN(m + r) − m)으로 쓰면 16 ≤ m ≤ 31, 2⁻³⁰ ≤ r < 2⁻²⁰에서 r이 사라진다. 상한을 포함하면 마지막 비트가 홀수인 반례가 생긴다. 중간 반올림을 가정한 증명이다. 기존 보고의 FP64 CPU 입력 m=40에서도 음수 쪽 손실은 모든 버전에서 0이었고 양수 쪽 그래디언트는 2.16에서 0에서 −4.24835 × 10⁻¹⁸로 바뀌었다.

</details>

### [완료] Softplus는 작은 값을 보존할까?

−18의 FP32 Softplus는 모든 CPU와 2.15.0 이후 MPS에서 양수였다. 2.14.0까지 MPS에서는 함수값이 0이어도 미분값이 양수였다.

<figure id="fig-6">
<div id="softplus"></div>
<figcaption>그림 6. 작은 함수값의 정확도와 분기 선택은 별개다. 검사한 모든 선형 분기에서 입력이 그대로 나왔고 미분값은 1이었다.</figcaption>
</figure>

<details>
<summary>허용오차와 문서의 분기 조건</summary>

β=1일 때 [문서의 수식](https://docs.pytorch.org/docs/stable/generated/torch.nn.Softplus.html)은 경곗값 이하에서 log(1+exp(x)), 초과하면 x다. 기본 경곗값 20에서 −8부터 8까지 0.25 간격 65개 함수값과 미분값을 비교했다. FP32는 상대오차 8ε ≈ 9.54 × 10⁻⁷, 절대오차 0을 탐색 기준으로 썼다. 이 기준은 실험에서 정했다. 2.10~2.14의 MPS에서는 버전마다 65개 중 15개 함수값이 기준을 넘었다. FP32 미분값은 모두 기준 이내였다. 경곗값을 2로 낮춰 2보다 큰 입력 24개를 검사하자 버전·장치·정밀도 49개 조합에서 함수값은 입력과 같았고 미분값은 1이었다. 2에서는 비선형 분기를 탔다. 이 지점에서는 코드가 택한 분기의 미분값만 비교했다.

</details>

### [완료] 교사와 학생의 점수가 같으면 그래디언트는 0일까?

FP32 점수 세 개가 같을 때 모든 CPU 실행에서 성분마다 −2.98 × 10⁻⁸이 나왔고 MPS에서는 0이었다. 균등 확률을 정확히 표현할 수 있는 대조군에서는 두 장치 모두 0이었다.

<figure id="fig-7">
<div id="teacher"></div>
<figcaption>그림 7. 저장한 정답 확률은 원래 분포와 다를 수 있다. 절대오차는 실제 저장한 확률에 대한 미분값과 비교한다.</figcaption>
</figure>

<details>
<summary>저장된 확률과 정확한 대조군</summary>

교사 확률 q는 같은 점수에 softmax를 적용해 미분 경로에서 떼어 냈다. 학생 확률 p에 대해 −Σ qᵢ log pᵢ를 점수로 미분하면 실제 저장된 가중치 기준으로 (Σq)p − q다. FP32로 저장한 1/3 세 개의 실수 합은 1 + 2⁻²⁵여서, 이 행은 확률의 합이 정확히 1이라는 전제 밖의 진단이다. 그래도 대칭이므로 가중합의 미분값은 정확히 0이다. 점수가 서로 다르면 q의 반올림만으로도 미분값이 0이 아닐 수 있다. 클래스 수가 2부터 4,096까지 2의 거듭제곱인 12가지 경우에는 모든 점수를 0으로 두고 qᵢ=1/N과 반환한 모든 미분값을 정확히 검사했다. 이 대조군은 확률의 전제를 만족한다. 기준이 0인 곳에는 상대오차를 쓰지 않았다.

</details>

## 관련 연구

- [Barron, Gnanapragasam & Tschannen, 2026](https://arxiv.org/abs/2610.31642) — 소프트맥스 붕괴와 소거를 설명한다. 두 그래디언트 검사의 출발점이다.
- [PyTorch #201986](https://github.com/pytorch/pytorch/issues/201986) — 논문의 방법을 적용하자는 제안이다. 순열 실험은 이미 알려진 붕괴의 한 결과를 검사했다.
- [PyTorch #202947](https://github.com/pytorch/pytorch/issues/202947) — 청크 선형 교차 엔트로피를 확인한 세 클래스 예제 두 개의 출처다.
- [PyTorch #195529](https://github.com/pytorch/pytorch/issues/195529) — FP64 이진 손실과 그래디언트의 대칭성이 깨진 사례를 앞서 보고했다.

## 감사의 글

Codex로 로컬 Apple M4 맥미니에서 실험을 실행하고 기록을 만들었다. PyTorch, mpmath, Z3를 사용했고 입력은 모두 직접 구성했다.

<p class="credit">이 글의 구성은 <a href="https://wenhaochai.com/exps/pretrain-practice-template.html">Wenhao Chai’s Experiment Template</a>과 <a href="https://openai.com/news/">OpenAI 블로그</a>에서 영감을 받았다.</p>
