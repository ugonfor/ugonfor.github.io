// Author guidance lives only on the template. The portable manuscript
// contains the headings and insertion points a new project needs.
export const sourceURL="https://wenhaochai.com/exps/pretrain-practice-template.html";
const instructions={
  page:[
    ["Page conventions","작성 원칙"],
    ["Use a title that names the measurement. Explain each method to a reader who has never seen the run directory.",
     "제목에는 무엇을 측정하는지 쓴다. 실행 폴더를 본 적 없는 독자도 각 방법이 하는 일을 알 수 있게 설명한다."],
    ["Lead with the finding. Keep a limitation in the answer when it changes the decision. Fold seeds, uncertainty, failed attempts and secondary checks into Details.",
     "결과를 먼저 쓴다. 판단을 바꾸는 한계는 답에 남기고 시드, 편차, 실패한 시도와 부가 검증은 세부 사항에 기록한다."],
    ["Give each question its own answer and figures. The first sentence, status and first new run date populate the question list.",
     "질문마다 답과 그림을 묶는다. 첫 문장과 상태, 처음 추가된 실행의 날짜가 질문 목록에 자동으로 실린다."],
    ["Keep the same figure IDs, units, samples and links in English and Korean. Both editions use the same measurements.",
     "한영 원고의 그림 번호, 단위, 표본과 링크를 맞춘다. 두 언어에서 같은 측정 파일을 읽는다."],
    ["During a study, leave the summary empty. Show the axes and legend for pending runs. Replace each pending state with its measured series before sharing.",
     "실험 중에는 요약을 비워 둔다. 실행 전에도 축과 범례를 그려 두고, 공유하기 전에 예정과 대기 상태가 모두 측정값으로 바뀌었는지 확인한다."],
    ["When the last question is settled, write the finding once per language. It also appears under the title, in Takeaways and in the page description.",
     "마지막 질문에 답하면 결론을 언어별로 한 번씩 쓴다. 그 문장이 제목 아래와 핵심 결과, 페이지 설명에도 들어간다."],
    ["A run can support several figures. Link it under every relevant question and count it once in the record, at its first use.",
     "한 번의 실행이 여러 그림을 뒷받침할 수 있다. 해당 질문마다 실행을 연결하고 전체 기록에서는 처음 쓴 질문에 한 번만 집계한다."]
  ],
  cover:[
    ["Cover","표지"],
    ["Use one result that becomes clearer in motion. Plot the same values as the figure in the body. Keep a still for readers who reduce motion.",
     "움직임을 따라가면 더 잘 보이는 결과 하나를 고른다. 본문 그림과 같은 측정값을 쓴다. 동작 줄이기 설정에서는 완성된 그림을 보여 준다."],
    ["The 16∶9 cover has no heading or caption. A 12-second cycle reveals the measured points on fixed axes.",
     "16∶9 표지에는 제목과 캡션을 달지 않는다. 고정된 축 위에서 측정한 지점을 차례로 보여 주는 한 주기는 12초다."]
  ],
  setup:[
    ["Setup","실험 설정"],
    ["In up to five sentences, identify the baseline, the single change, the sample, scale and metric. Link the exact code and move implementation notes into Details.",
     "다섯 문장 안에 기준 방법, 바꾼 한 가지, 표본과 규모, 측정 지표를 적는다. 실제 코드에 링크하고 구현 메모는 세부 사항에 둔다."]
  ],
  experiments:[
    ["Experiments","실험"],
    ["Order questions by the observations that motivated them. Start an answered question with the answer in plain language. Leave a testing question open.",
     "앞선 관찰이 다음 질문으로 이어지는 순서로 쓴다. 완료된 질문에는 일상적인 말로 답부터 한다. 진행 중인 질문의 답은 비워 둔다."],
    ["Introduce each new setup in a diagram. Put the raw comparison first. Each later figure should settle a narrower point.",
     "새 조건은 도식에서 먼저 설명하고 측정값을 그대로 비교한 그림을 앞에 놓는다. 이후 그림은 더 좁은 질문에 하나씩 답한다."],
    ["A title names the quantity. A short caption locates the finding. Link the measurements, code and any secondary analyses below the chart.",
     "그림 제목은 측정 대상을 밝힌다. 두 줄 안에 결과와 읽는 법을 담는다. 측정값, 코드와 추가 분석은 그림 아래에서 열 수 있게 한다."]
  ],
  related:[
    ["Related work","관련 연구"],
    ["Choose the closest work, usually three to five sources. Link each paper and say what it established and how this test relates to it.",
     "가장 가까운 연구를 보통 세 편에서 다섯 편 고른다. 각 원문에 링크하고 무엇을 밝혔으며 이 실험과 어떤 관계인지 적는다."]
  ],
  record:[
    ["Experiment record","실행 기록"],
    ["Use the program output to populate the plots and rows. Each figure number jumps back to a plot. A public code revision and a run log can be linked independently.",
     "프로그램 출력으로 그림과 기록의 행을 채운다. 그림 번호를 누르면 해당 그림으로 이동한다. 공개한 코드 버전과 실행 로그는 따로 연결할 수 있다."],
    ["Group new executions under the question that first used them. Sum CPU time in seconds and accelerator time by device type and count. Do not merge different units.",
     "실행은 처음 사용한 질문 아래 묶는다. CPU는 실행별 경과 시간을 초 단위로 더하고, 가속기는 기종별로 대수와 시간을 곱한 뒤 더한다. 서로 다른 단위는 나눠 표시한다."]
  ]
};
export function spec(key,ko) {
  const [head,...items]=instructions[key];
  return `<div class="q-spec"><b>${ko?head[1]+" 안내":head[0]}</b><ol>${items.map(pair=>`<li>${pair[+ko]}</li>`).join("")}</ol></div>`;
}
