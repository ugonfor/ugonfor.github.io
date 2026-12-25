---
layout: experiment-translation
title: "실험 글 템플릿"
# subtitle: "부제를 쓴다면 두 언어 모두 어떤 비교인지 적는다."
# 모든 질문에 답한 뒤 한영 원고에 각각 takeaway를 적는다.
# takeaway: "어떤 판단을 내릴 수 있는지 근거와 적용 조건을 함께 적는다."
---

<!-- 영어 원고 옆에 _posts/tech/YYYY-MM-DD-slug.ko.md로 저장한다.
     날짜, 공개 여부, 실험 데이터는 영어 원고와 공유한다.
     저장소 최상위 폴더에서 영어 원고를 지정해 두 언어를 미리 본다.
     node templates/preview.mjs _posts/tech/YYYY-MM-DD-slug.md > preview.html
     공유 전에는 작성 메모와 예시, 임시 요소를 모두 지운다. -->

<details class="guide" open>
<summary>이 초안을 쓰는 법</summary>

- 독자가 내려야 할 판단과 그 판단을 바꿀 관찰에서 시작한다. 제목에는 연산이나 측정 대상을 밝힌다. 새 기록은 진행 중인 질문 하나로 시작해도 된다.
- 로컬 초안은 영어 원고의 `listed: false`를 유지한다. `listed: true`로 바꾸면 Writing 목록에는 나오지 않지만 주소를 아는 누구나 읽을 수 있다.
- 한영 원고는 같은 근거로 쓴다. 표본, 단위, 불확실성, 그림 ID와 링크를 맞춘다. 한국어 링크는 페이지 주소와 문단 번호 사이에 `?lang=ko`를 붙인다.

</details>

[독자는 이 결과로 무엇을 결정할까? 결과를 예상하기 쉬운 입력 하나를 고른다. 실제로는 무엇이 달랐을까?]

<div class="sample-cover" style="aspect-ratio:auto">[첫 그림은 선택 사항이다. 멈춘 화면에서 기준과 달라진 결과가 함께 보이게 한다.]</div>

<details class="guide">
<summary>그림을 고르는 법</summary>

[편집할 수 있는 그림과 색상표](/experiments/template/?lang=ko)

- 그림 한 장으로 답할 질문을 하나 고른다. 같은 입력은 같은 자리에 놓고 두 경로가 갈라진 곳에 연산 이름을 쓴다. 비교할 값은 같은 눈금으로 그린다.
- 흰 바탕에 글자와 기준선은 먹색 `#131215`, 주변 데이터는 회색 `#CBCBCC`, 달라진 값은 사이트 블루 `#29549B`로 그린다. `var(--fig-ink)`, `var(--fig-gray)`, `var(--fig-accent)`를 쓴다. 두 번째 대상을 구별하기 어려울 때만 색을 하나 더 쓴다. 점 모양이나 선 종류로도 구분한다.
- 깊이에 의미가 있을 때 3D를 쓰고, 정확한 값은 2D 단면에서 읽게 한다. 첫 그림은 정지 화면을 기본으로 한다. 시간에 따라 한 대상을 추적해야 할 때만 재생 기능을 더한다. 시점과 축을 고정하고 기준을 남긴 채 멈추거나 다시 볼 수 있게 한다.
- 그림을 조작하기 전에도 결과가 보여야 한다. 입력을 바꾸는 도구와 원자료는 그림 아래에 둔다. 좁은 화면과 흑백, 내려받은 파일을 확인한다. 언어를 바꿔도 같은 표본을 가리키는지 살핀다.

</details>

## 실험 설정

[기준 방법과 실행한 코드에 링크한다. 바꾼 한 가지, 고정한 입력, 측정 지표와 단위를 적는다. 전체 표본과 선택 조건을 밝힌다. 실측인지, 기존 데이터를 재실행했는지, 모의실험인지 구분한다.]

<details>
<summary>재현 조건</summary>

[데이터 분할, 시드, 실행 환경, 장치, 모델 크기와 연산 예산을 적는다. 수치 실험에서는 연산 순서, 누산기, 반올림 방식과 형 변환을 기록한다. 원자료나 버전을 고정한 파일에 링크한다.]

</details>

## 실험

### [완료] [어떤 변화의 영향만 따로 확인했나?]

[조건과 측정값, 분모를 넣어 결과를 한 문장으로 적는다.]

[판단을 바꾸는 제약이 있으면 바로 덧붙인다.]

<div class="paths"><div><b>기준 방법</b>[기존 방법은 어떻게 동작하나?]</div><div><b>비교 방법</b>[어떤 연산이나 가정 하나를 바꿨나?]</div></div>

[두 설명을 구별하려면 어느 입력이나 행, 표시를 비교해야 하는지 짚는다.]

<figure id="fig-1">
<div class="sample-chart" style="aspect-ratio:auto">[그림 1 · 두 측정값과 단위, 비교 기준을 함께 보여 준다.]</div>
<figcaption>[관찰한 결과를 적거나 예외가 어디에 보이는지 설명한다.]</figcaption>
</figure>

[이 결과로 어디까지 알 수 있나? 아직 남은 다른 설명은 무엇이며, 어떤 비교로 구별할 수 있나?]

<details>
<summary>검산과 원자료</summary>

[근거가 되는 실행 기록에 링크한다. 표본을 거르기 전후의 수, 짝지은 ID, 반복 횟수, 편차와 가정에 따른 변화를 적는다. 증명이라면 전제와 명제를 밝힌다. 실측에서 발견한 예외는 따로 적는다.]

</details>

<details class="guide">
<summary>예시 · 입력 하나에서 다음 질문으로</summary>

**두 값의 차이는 어디서 사라졌나?** 두 로짓에 16을 더하고 BF16으로 먼저 저장하자 1/32의 차이가 사라졌다. 최댓값을 먼저 빼면 차이가 남았다. 두 경로 모두 교차 엔트로피는 FP32로 계산했다. [연산 순서 비교](/experiments/rounding/?lang=ko#q1)

이 한 쌍은 동점이 생기는 과정을 보여 준다. 같은 텍스트를 여러 체크포인트에서 계산하면 동점은 얼마나 자주 생길까? [체크포인트별 재실행](/experiments/rounding/?lang=ko#q3)

질문 목록에는 첫 답변의 첫 문장이 실린다. 그 문장만 읽어도 결과를 알 수 있게 쓴다. 질문 순서에 따라 `#q1` 같은 주소가 생긴다. 순서를 바꾸기 전에 다른 글에서 연결한 주소를 확인한다.

</details>

<details class="guide">
<summary>예시 · 한 질문을 기술 글과 실험 기록에 담기</summary>

**동점 검사는 무엇을 놓쳤나?** Pythia-70M의 143,000스텝에서 BF16 반올림 전후로 같은 토큰이 단독 1위를 유지한 299곳 중 184곳(61.5%)에서 로짓 그래디언트가 10° 넘게 돌아갔다. [Tiny Shakespeare 재실행](/experiments/rounding/?lang=ko#winner-check)

[정밀도라는 착각](/tech/2026/12/19/illusion-of-precision.html?lang=ko#gradients)은 이 현상이 어떻게 생기는지 수도 목록으로 설명한다. [기술 글 예시](/experiments/template/essay.html?lang=ko#control)에서는 Paris만 반올림하면 무엇이 달라질지 묻는다. 수도 목록은 원인을 보여 주려고 고른 입력이다. 위의 빈도는 별도 표본에서 쟀다.

</details>

### [진행 중] [어떤 관찰이 나오면 첫 결론이 달라질까?]

[아직 확인하지 않은 대조 조건, 고정할 입력과 두 설명을 구분할 관찰을 적는다. 답은 열어 둔다.]

<figure id="fig-2">
<div class="sample-chart" style="aspect-ratio:auto">[예정 · 축과 단위, 기준을 적는다. 측정하지 않은 값은 비워 둔다.]</div>
<figcaption>[이 비교로 무엇을 확인할까?]</figcaption>
</figure>

<details class="guide">
<summary>기록을 마칠 때</summary>

판단을 바꾸는 부정적 결과도 남긴다. 한 사례와 발생 빈도, 집계 기준과 증명한 상한, 대리 지표와 실제 학습 효과를 구분한다. 처음의 판단으로 돌아가 무엇이 여전히 미지수인지 적는다. 모든 질문에 답한 뒤 언어별로 `takeaway`를 한 번씩 채운다. 이 문장이 도입부 요약과 핵심 결과에 들어간다.

</details>

## 관련 연구

- [가장 가까운 연구에 링크한다. 어떤 조건에서 어느 질문에 답했나?]
- [어떤 가정이나 비용 때문에 이 비교가 여전히 필요한가? 주장 옆에 출처를 붙인다.]

## 감사의 글

[기여한 사람, 데이터, 도구와 컴퓨팅 자원을 밝힌다.]

<p class="credit">이 글의 구성은 <a href="https://wenhaochai.com/exps/pretrain-practice-template.html">Wenhao Chai의 Experiment Template</a>과 <a href="https://openai.com/news/">OpenAI 블로그</a>를 참고했다.</p>

<details class="guide">
<summary>파일과 실행 기록, 인용</summary>

원고 옆 `slug/` 폴더에 필요한 파일을 둔다. 페이지에서 `run.py`와 `results.json`을 내려받을 수 있다. `code_sha256`은 실제로 실행한 코드와 일치해야 한다. `figures.js`는 데이터를 `experiment`로 읽는다. `figures.css`는 두 언어에 함께 적용된다.

그림 번호는 마크다운 원고에 남긴다. 언어별 HTML을 넣으려면 그림 안의 임시 요소를 지우고 `<!-- graphic: comparison-en -->` 또는 `<!-- graphic: comparison-ko -->`를 한 줄에 단독으로 쓴다. 해당 내용을 `comparison-en.html`과 `comparison-ko.html`로 저장한다.

`records`의 각 항목에 실험 조건 `name`, UTC 시작 시각 `start`, 소요 시간(초) `seconds`, 그림 번호 목록 `figures`를 적는다. 예를 들어 `[1]`은 `fig-1`에 연결된다. 한국어 이름은 `name_ko`에 적는다. 여러 질문에서 재사용한 실행은 처음 쓰인 질문에서 한 번만 집계한다. [실제 파일 보기](/experiments/rounding/?lang=ko#files)

링크와 다운로드 파일, 코드 버전, 자동 생성된 BibTeX를 확인한다. 공유 전에는 작성 메모와 예시 블록, 대괄호 안의 임시 문구를 모두 지운다.

</details>
