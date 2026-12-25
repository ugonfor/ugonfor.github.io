---
layout: essay-translation
title: "Paris가 여전히 1위인데 그래디언트는 왜 돌아갈까?"
subtitle: "두 오답의 확률비로 본 BF16 반올림"
---

**목차**

1. [TL;DR](#tldr)
2. [1위가 같으면 충분할까?](#motivation)
3. [Paris와 두 오답](#example)
   1. [점수 차이는 더 벌어졌다](#operation)
   2. [Paris만 반올림하면?](#control)
4. [동점 검사에서 빠진 위치들](#frequency)
5. [실제 업데이트도 돌아갈까?](#open-questions)

<h2 id="tldr">TL;DR</h2>

- 수도 목록의 다음 토큰을 예측할 때 Paris는 BF16 반올림 전후로 단독 1위였다. 그런데 로짓 그래디언트는 **13.22°** 돌아갔다.
- Paris만 반올림하면 방향은 그대로였다. 오답만 반올림해도 같은 회전이 나타났다.
- 다른 입력에서도 동점 검사로 놓친 변화가 있었다. 이 측정만으로 실제 가중치가 얼마나 다르게 갱신될지는 알 수 없다.

<h2 id="motivation">1위가 같으면 충분할까?</h2>

언어 모델의 마지막 층이 출력한 점수를 BF16으로 저장해도 될까? 가장 높은 점수의 토큰을 고르는 코드라면, 저장 전후로 같은 토큰이 단독 1위인지 확인하면 그 위치의 예측을 비교할 수 있다.

학습 코드에서는 그 점수로 교차 엔트로피도 계산한다. **다음 토큰이 같으면 손실을 줄이는 방향도 같을까?**

<h2 id="example">Paris와 두 오답</h2>

<h3 id="operation">점수 차이는 더 벌어졌다</h3>

[정밀도라는 착각](https://ugonfor.kr/tech/2026/12/19/illusion-of-precision.html?lang=ko#training)에서 사용한 수도 목록이다. Pythia-70M의 120,000스텝 체크포인트에 마지막 콜론까지 입력했다.

```text
France: Paris
Italy: Rome
France: Paris
Italy: Rome
France:
```

정답은 앞에 공백이 한 칸 있는 ` Paris`다. 모델이 각 후보에 매긴 점수를 로짓이라고 한다. 다음은 로짓 50,304개 중 FP32에서 점수가 가장 높은 세 토큰이다.

| 토큰 | FP32 | BF16 |
|:---|---:|---:|
| Paris | 666.509 | 668 |
| Rome | 665.373 | 664 |
| France | 663.920 | 664 |

Paris와 Rome의 격차는 1.14에서 4로 벌어졌다. 그 아래에서는 Rome과 France의 점수가 같아졌다. [저장 전후의 로짓으로 계산한 두 그래디언트](https://ugonfor.kr/experiments/rounding/?lang=ko#paris-replay)는 13.22°를 이뤘다.

회전은 Paris의 점수가 올라갔기 때문일까? 아니면 오답 사이의 차이가 사라졌기 때문일까?

<h3 id="control">Paris만 반올림하면?</h3>

같은 [FP32 출력](https://ugonfor.kr/assets/files/precision/evidence/paris-120000.f32)을 두 벌 복사했다. 한쪽은 Paris의 로짓만 반올림하고, 다른 쪽은 Paris만 원래 값으로 남겼다.

```python
import torch

z = torch.from_file(
    "paris-120000.f32",
    size=50304, dtype=torch.float32,
)
y = 7785
bf = z.bfloat16().float()

only_paris = z.clone()
only_paris[y] = bf[y]

only_others = bf.clone()
only_others[y] = z[y]
```

<figure id="fig-control">
<picture><source media="(max-width:759px)" srcset="https://ugonfor.kr/experiments/template/lab-paris.ko.small.svg" width="360" height="798"><img src="https://ugonfor.kr/experiments/template/lab-paris.ko.svg" width="900" height="504" alt="정답만 반올림하면 0.00°, 오답만 또는 전체를 반올림하면 13.22° 회전했다."></picture>
<figcaption>120,000스텝에서 같은 점을 출발하는 두 하강 방향을 그렸다. 반올림 전 길이를 1로 두었다. Paris만 반올림하면 길이는 원래의 38.6%로 줄고 방향은 그대로다. 오답만 반올림하면 전체를 반올림했을 때와 똑같이 13.22° 돌아간다. <a href="https://ugonfor.kr/tech/2026/12/19/illusion-of-precision.html?lang=ko#fig-gradient">원문에서 조건 바꿔 보기</a></figcaption>
</figure>

로짓을 <i>z</i>, 정답을 <i>y</i>, 각 토큰의 확률을 <i>p</i>라고 하자. 교차 엔트로피를 로짓에 대해 미분하면 정답 성분에서만 1을 뺀다.

<div class="formula"><i>p</i> = softmax(<i>z</i>)<br><i>g</i> = <i>p</i> − <i>e</i><sub>y</sub></div>

<i>e</i><sub>y</sub>는 정답 성분만 1이고 나머지는 0인 벡터다. 따라서 오답인 Rome과 France의 그래디언트 성분비는 두 토큰의 확률비와 같다. 반올림 전에는 Rome의 확률이 France의 4.28배였다. 두 점수가 모두 664가 되면 그 비율은 1이 된다. 길이만 줄였다면 이 비율이 바뀔 수 없다.

그런데 Paris의 점수를 바꿔도 모든 확률이 달라진다. 이때 방향은 왜 그대로일까?

오답에 남은 확률의 합은 1 − <i>p</i><sub>y</sub>다. 각 오답이 이 중 얼마를 가져가는지 나타내는 벡터를 <i>q</i>라고 하자. 정답 자리에는 0을 둔다.

<div class="formula"><i>g</i> = (1 − <i>p</i><sub>y</sub>)(<i>q</i> − <i>e</i><sub>y</sub>)</div>

Paris의 로짓만 바꾸면 오답들이 나눌 몫의 크기만 달라진다. 오답끼리의 확률비가 바뀌지 않으므로 <i>q</i>는 그대로다. 오답만 반올림한 뒤에 Paris까지 반올림해도 마찬가지다. **그래서 마지막 두 화살표의 길이는 달라도 회전각은 같다.**

<details>
<summary>FP64로 회전각과 길이 검산하기</summary>

<a href="https://ugonfor.kr/assets/files/precision/evidence/paris-120000.f32" download>로짓 파일</a>과 <a href="https://ugonfor.kr/experiments/template/paris-check.py" download>검산 스크립트</a>를 같은 폴더에 저장한다. PyTorch가 설치된 환경에서 그 폴더로 이동해 `python paris-check.py`를 실행한다. 스크립트에는 이 글의 코드 두 블록이 들어 있다. Paris만, 오답만, 전체 순서로 회전각과 길이 비율이 나온다.

```python
import math

def gradient(scores):
    g = scores.double().softmax(0)
    g[y] -= 1
    return g

g0 = gradient(z)
u = g0 / g0.norm()

cases = only_paris, only_others, bf
for scores in cases:
    g = gradient(scores)
    v = g / g.norm()
    angle = 2 * math.atan2(
        (u - v).norm().item(),
        (u + v).norm().item(),
    )
    ratio = g.norm() / g0.norm()
    deg = math.degrees(angle)
    print(f"{deg:.2f}° {ratio:.3f}×")
```

</details>

<h2 id="frequency">동점 검사에서 빠진 위치들</h2>

수도 목록은 이 차이를 보여 주려고 고른 입력이다. 빈도를 알아보기 위해 Tiny Shakespeare의 16개 구간에서 다음 토큰을 예측한 2,048곳을 살펴보자. 이번에는 143,000스텝 체크포인트를 썼다.

반올림으로 그래디언트가 10° 넘게 돌아간 곳은 [전체 2,048곳 중 1,342곳(65.5%)](https://ugonfor.kr/tech/2026/12/19/illusion-of-precision.html?lang=ko#fig-drift)이었다. 이 중에는 공동 1위가 생긴 곳도 있다. 동점 검사에서 아무 문제도 드러나지 않은 위치만 남기면 어떨까?

<figure id="fig-population">
<picture><source media="(max-width:759px)" srcset="https://ugonfor.kr/experiments/template/lab-cohort.ko.small.svg" width="360" height="802"><img src="https://ugonfor.kr/experiments/template/lab-cohort.ko.svg" width="900" height="483" alt="새 동점 1,749곳을 제외하면 299곳이 남는다. 그중 184곳에서 회전각이 10°를 넘었다."></picture>
<figcaption>143,000스텝에서 같은 토큰이 단독 1위를 유지한 <a href="https://ugonfor.kr/experiments/rounding/?lang=ko#winner-check">299곳 중 184곳(61.5%)</a>에서 회전각이 10°를 넘었다. 두 그래디언트는 모두 FP64로 계산했다.</figcaption>
</figure>

<h2 id="open-questions">실제 업데이트도 돌아갈까?</h2>

학습용 구현을 비교할 때는 1위가 같은 위치에서도 로짓 그래디언트의 방향을 확인할 이유가 있다. 다만 10°는 이번에 수를 세기 위해 고른 기준이다. 어느 정도의 회전까지 학습에 무해한지는 이 결과로 정할 수 없다.

여기서 측정한 것은 로짓에 대한 그래디언트다. 실제 가중치 갱신에는 앞선 층의 미분값과 옵티마이저 상태도 관여한다. 같은 배치와 같은 옵티마이저 상태에서 로짓을 저장하는 방식만 바꾸면, 두 가중치 업데이트는 어떤 각도를 이룰까?

<h2 id="references">참고문헌</h2>

- Hyogon Ryu, [정밀도라는 착각](https://ugonfor.kr/tech/2026/12/19/illusion-of-precision.html?lang=ko#gradients). 수도 목록 사례와 그래디언트의 분해를 가져왔다.

<h2 id="appendix">부록</h2>

[수도 목록 재실행 코드](https://ugonfor.kr/assets/files/precision/evidence/paris_replay.py) · [세 조건의 측정값](https://ugonfor.kr/assets/files/precision/evidence/paris-replay.json) · [체크포인트별 원자료](https://ugonfor.kr/assets/files/precision/evidence/winner-positions.csv)
