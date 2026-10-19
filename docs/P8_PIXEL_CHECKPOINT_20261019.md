# P8 픽셀 관측 체크포인트

2026-10-19. 병합·배포하지 않았다. 공식 Opus 최종 검토와 최종 HEAD CI는 미통과 상태다.

## 이번 보완과 실제 검사

- 공유 retained lease와 stroke 버퍼를 할당 전에 예산에 반영했다. 공유 예산 실패를 감지하면 같은 예산의 이전 페이지 버퍼도 해제한다. 외부 dispose 즉시 callback 정리는 아니며 다음 접근 때 감지한다. 실제 로컬 Chromium retained/getter4개 통과.
- 기대 셀은 source layout에서, 실제 셀은 glyph 관측에서 별도로 판정한다. v1/v2는 선행조건 실패여서 기능 RED로 계산하지 않는다. v3의 모든 선행조건 통과 후 잘못된 허용을 재현했고 bde717a 선 테스트 뒤551df3b로 수정했다. 실제 Chromium2개 통과.
- 같은 색 opaque 글자 덮어쓰기는 dense/sparse 두 계산기에서 수동 기대값4개 중3개가 실패했다(1480f3a). 실제 native PDF도551df3b에서 control 통과/overlap 최종 판정 실패를 확인했다. 공개 선 테스트3b24c8c 후 최소 수정으로 실제 Chromium2개 통과. 비opaque 공유 계약은 변경하지 않았다. Astra 범위 제한 후속 검토에서 새 차단 사항 없음.
- 현재 수정 포함 전체 Node3,099/3,099, 타입 검사, lint, Google 학교 빌드와 산출물 검사 통과. 실제 브라우저는 샌드박스 밖 로컬 Playwright에서 실행했다. 전체 E2E 통과를 뜻하지 않는다.

## 미해결과 원문 대조 상태

공개 정상 parser9개는 직전551df3b에서6PASS/3FAIL이었다. 정상 base/wide 차단과 protected-cover 도달 실패가 남고 noop-gap도 기존 실패다. 인접 glyph 공유1픽셀의 실제 회색245→195 변화가 관측됐다. source slot 공통 경계와 접하지만 이것만으로 면제하지 않는다. 제한적인 합성 증거 후보는 P8_ADJACENT_TEXT_COMPOSITION_PLAN.md에 있으며 구현하지 않았다.

실제25건/269쪽의 과거 두 pass 렌더 관측과 해시 확인은 정상 성적·출결·세특 추출 대조가 아니다. 정상 reader1건은 안전 차단으로 필드0이었다. 이번 보완에서는 원문을 재처리하지 않았으며25건 항목별 원문 대조 완료로 기록하지 않는다. 실제 자료는 총괄의 비공개 로컬 범위에만 두고 외부 AI·커밋·공개 로그에 전송하지 않았다.

## 다음 순서

1. 인접 글자 합성의 제한 계약을 독립 선 테스트로 검증한다. 가림·clip·잘못된 셀 소유권 거부를 유지한다.
2. 공개 정상/거부 parser 회귀를 해결한 뒤 실제1건, 이어25건의 성적·출결·세특/sourceRef/학생 귀속을 대조한다.
3. 공식 Opus 최종 검토, 차단 사항 보완, 최종 HEAD 필수 CI를 확인한다. 그 전에는 병합하지 않으며 배포하지 않는다.

원격 afe3807 CI39196605654는 lint 실패였고 해당 미사용 변수는392f90b에서 제거했다. 이 로컬 수정이 원격 CI 성공을 증명하지 않는다.

## 인접 글자 보완의 후속 체크포인트

source slot 보존224bdda는 총괄 Node 관련63/63 통과, Astra 범위 제한 정적 후속에서 차단 없음이다. 현재 observer/bridge 소비에는 연결하지 않았으므로 정상 문서 허용의 증거가 아니다.

기여 helper 선 테스트는 첫 실행15개 중14개가 native 전제 통과 후 API 부재로 실패했고,1개는 후발 반올림 전제가 성립하지 않았다. 해당 사례는 실제 CA 색으로 B를 그려 기여가 없는 별도 사례로 명확히 바꿨다. source-alpha1 AA·투명 C0·실제 ROI 읽기 예산을 추가한18개는 frozen551df3b의 별도 가상 검증 worktree에서 전부 native 전제를 통과하고 신규 API 부재로 실패했다(881c377). 후발 black/black 반올림 소실은 확인됐다고 주장하지 않는다.

source slot 최초 선 테스트의 zero-width nonblank 성공 기대는 기존 거부 정책과 충돌했으므로 거부를 유지하도록 정정했다. 정정 후12개 중2개 기존 거부가 통과하고10개 slot API 부재를 확인한 뒤 구현했다.

비공개25건 입력은 해시·크기25/25 일치 및 기준269쪽을 재확인했다. 원문을 변경하거나 외부로 보내지 않았으며, 이 입력 동일성 확인도 필드 대조 완료를 의미하지 않는다.

기여 helper4599817은 총괄 실제 로컬 Chromium18/18 및 기존 page-support33/33, 전체 Node3,111/3,111·타입/lint·학교 빌드/산출물 검사를 통과했다. ROI 읽기 감시는 owner가 native intrinsic을 보관하기 전에 forward-only hook을 설치하도록 시험을 정정했고 실제 읽기 크기·전체 D canvas 크기를 계속 검사한다.

Astra 구현 후속1에서 실제 B와 재생 B 사이 font 환경 고정 미보증을 지적했다. helper는 source font binding을 제공하지 않으며 이 미해결 사항은 주석에도 명시했다. 현재 parser 허용 경로에는 연결하지 않았다. 기존 source observer의 private FontFace binding/안정성 검증과 결합하고, slot·전체 paint 이력 거부를 실제 통합 회귀로 확인하기 전에는 이 숫자 결과를 contribution certificate로 사용하지 않는다. 이는 해결된 사항으로 기록하지 않는다.
