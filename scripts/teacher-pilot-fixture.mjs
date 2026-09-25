// Explicitly synthetic. This module does not connect to or mutate a database.
export const pilotCourseBasis = '가상 체험: 주요 국영수사과, 권장 수학·과학, 핵심 수학. 실제 대학 기준 아님.';
export function teacherPilotData(variant = 0) {
  const subjects = [['국어','국어',4],['수학','수학',4],['영어','영어',4],['통합사회','사회',3],['통합과학','과학',3],['미술','예술',2]];
  return {
    format: 'TRACE-review-data-v1', sourceLabel: '가상 체험 자료 — 실제 학생·학생부가 아닙니다', sourceVersion: 'teacher-review-0.1', courseBasis: pilotCourseBasis,
    grades: [1,2].flatMap(semester => subjects.map(([subject,subjectGroup,credits],i) => ({id:`g-${semester}-${i}`,grade:1,semester,subject,subjectGroup,credits,scale:i===5?'achievement':'rank5',rank:i===5?null:Math.min(5,Math.max(1,3+(i%2)+variant-(semester===2?1:0))),achievement:i===5?'A':'',rawScore:null,major:i<5,recommended:[1,4].includes(i),core:i===1,sourcePage:`가상 ${2+semester}쪽` }))),
    attendance: [{grade:1,schoolDays:190,illness:2,unexcused:0,other:0,late:1,early:0,missed:0,note:'체험을 위한 가상 연간 출결. 실제 학교 기록 아님.'}],
    activities: [
      {id:'act-autonomy-1',kind:'creative',grade:1,semester:1,area:'자율',subject:'',subjectGroup:'',credits:null,text:'[가상 예시] 교실의 에너지 사용을 조사하며 측정 기준을 토론했다. 조사 시간이 달라 비교가 어려웠고 다음 조사에서 시간대를 통일하기로 했다.',sourcePage:'가상 4쪽'},
      {id:'act-autonomy-2',kind:'creative',grade:1,semester:2,area:'자율',subject:'',subjectGroup:'',credits:null,text:'[가상 예시] 모둠별 측정값을 표로 정리하고 같은 시간대 자료를 비교했다. 측정 횟수가 적다는 한계를 기록하고 다음 학기 반복 조사를 제안했다.',sourcePage:'가상 4쪽'},
      {id:'act-club-1',kind:'creative',grade:1,semester:1,area:'동아리',subject:'',subjectGroup:'',credits:null,text:'[가상 예시] 환경 동아리에서 설문 문항을 수정하고 응답자가 질문을 다르게 이해할 가능성을 점검했다. 역할 분담 과정에서 동료 의견을 반영했다.',sourcePage:'가상 5쪽'},
      {id:'act-career-1',kind:'creative',grade:1,semester:2,area:'진로',subject:'',subjectGroup:'',credits:null,text:'[가상 예시] 데이터 분석과 환경 분야의 관계를 탐색했다. 관심 분야에 필요한 수학·과학 학습을 계획하고 해결하고 싶은 질문을 정리했다.',sourcePage:'가상 5쪽'},
      {id:'act-math-1',kind:'subject',grade:1,semester:1,area:'',subject:'수학',subjectGroup:'수학',credits:4,text:'[가상 예시] 실생활 자료를 함수로 표현하고 이상값의 영향을 설명했다. 결과의 차이를 발견했지만 원인을 확인할 추가 자료가 필요하다고 기록했다.',sourcePage:'가상 6쪽'},
      {id:'act-math-2',kind:'subject',grade:1,semester:2,area:'',subject:'수학',subjectGroup:'수학',credits:4,text:'[가상 예시] 기존 분석을 수정해 두 조건의 그래프를 비교하고 가정을 명시했다. 풀이 과정을 동료에게 설명하고 질문을 반영하여 설명을 보완했다.',sourcePage:'가상 6쪽'},
      {id:'act-science-1',kind:'subject',grade:1,semester:2,area:'',subject:'통합과학',subjectGroup:'과학',credits:3,text:'[가상 예시] 실험의 통제 조건과 반복 측정의 필요성을 설명했다. 예상과 다른 결과를 보고 오차 원인을 구분했으나 재실험으로 확인하지는 못했다.',sourcePage:'가상 7쪽'},
    ],
  };
}
export function teacherPilotBenchmarks() {
  return ['school','applicants'].flatMap(population => (population==='school'?[2026]:[2023,2024,2025]).flatMap(year => [1,2].flatMap(semester => ['all','major','recommended','core'].map((scope,i) => ({
    id:`sample-${population}-${year}-${semester}-${scope}`,population,year,university:population==='school'?'':'가상 체험대학',department:population==='school'?'':'가상 환경학과',admission:population==='school'?'':'가상 종합전형',grade:1,semester,scope,scale:'rank5',mean:Number((3.5-semester*0.2-i*0.1+(year%3)*0.1).toFixed(1)),sampleSize:population==='school'?300:100,source:'시각화 체험을 위한 합성 자료. 대교협 자료나 실제 입시 결과 아님.',definition:'가상의 학기별 이수학점 가중 평균 등급. 합격 가능성을 뜻하지 않습니다.',courseBasis:pilotCourseBasis,
  })))));
}
