# Reduce duplicate membership storage in sparse pixel validation

픽셀 검증기가 이미 복사·검증한 정렬 목록을 clipped/overwrite/clear Set으로 다시 보관하면서, 실제 픽셀 검증을 마친 뒤에도 임시 메모리 예산이 소진됐다. 이 중복 Set과 비용만 제거하고 private 정렬 목록의 이진 탐색을 사용한다. overwrite/clear 여부는 merge 픽셀마다 한 번 계산한다.

원문·source·byte·D·alpha 검증과 목록 청구, 메모리 한도, 상태 checkpoint, origin 및 finish lease 처리는 유지한다. 가상 geometry64 사례는 이전 cap1200 거부에서 새 exact1172 수락으로 바뀐다. 기존 exact 값과 L−1 검사는 동결03f에서 보존하고 새 구현에는 별도 엄격 경계 검사를 추가했다.

검증: 총괄 서버3519/3519·타입·전체lint·전체포맷 PASS, Google/D1 빌드·산출물 및 레거시 빌드 PASS. 공식 Opus5.5 high 범위 정적 검토 PASS. 샌드박스 밖 로컬 Chromium 관련 브라우저6/6 PASS. 전체 브라우저 검사를 대체하지 않는다.

실제 첫 PDF는 정상 로컬 재시도에서 PDF_RASTER_LIMIT으로 계속 거부된다. 다음 위치는 render bridge의 afterRGBA 읽기 예약이다. 실제25건 필드 대조·전체 브라우저·최종HEAD 원격 CI는 미완료이며 이 PR은 배포 승인을 포함하지 않는다. 병합은 기존 필수 검토와 최종 CI gate를 유지한다.
