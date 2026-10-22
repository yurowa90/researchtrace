# P8 필수 후속 프레임 읽기의 계획 한도

기준919f2f9. 실제 대표1건은 pass1 terminal read에서 공유512MiB 중447,024bytes가 부족해 거부됐다. 별도 metadata 진단으로 정확한 읽기 시점과 요청을 확인했으며 정상 추출이나25건 원문 대조는 완료하지 않았다.

## 변경 후보

- full-support 관측 뒤에는 pass1 preamble과 terminal의 전체 프레임 읽기가 남는다. 프레임 bytes를P라 할 때 하위 support에 전달할 최대 read량은 `READ_LIMIT - reads - 2P`다.
- witness 생성 시에는 pass1 preamble을 이미 읽었다. 따라서 그 시점의 하위 witness 최대량은 `READ_LIMIT - reads - P`다.
- 계산 시점에 실제 잔여량이 필요한 최소량보다 작으면 명시적으로 LIMIT를 반환한다. 음수 budget 전달이나0으로 clamp하여 원인을 숨기지 않는다.
- floor는 실제 소비·새 credit·메모리 예약이 아니다. 원 `reads`를 미리 더하거나 나중 환급하지 않는다. 각 실제 read의 원 `charge`·native 호출·원본 guard와 공유 상한은 유지한다.
- support는 현재 종료 후 `support.stats.readBytes`로 bridge에 청구한다. 이를 callback을 통한 실시간 선청구인 것처럼 설명하지 않는다.

## 한계

이 두 지점만으로 전체 성공을 보장하지 않는다. 중간 probe·이미지·ROI 등 다른 소비자도 같은 장부를 사용하며 witness 생성 뒤의 추가 소비가 고정된 하위 한도에 자동 반영되지는 않는다. 원 global charge가 최종 안전장치다. 후기 snapshot을 재사용하거나 검증·필수 read를 삭제해 수치를 맞추지 않는다.

## 선검증과 완료 조건

1. 가상 mode2 PDF 정상 경로에서 전달 한도가 실제 잔여량에서 정확히2P/P를 뺀 값임을 관측한다. 계산·전달만으로 read 장부가 변하지 않으며 두 native 프레임·reader 결과가 유지돼야 한다.
2. 명시적인 예산 fault로 잔여량을 floor−1로 만든 경우 하위 producer/read 전 거부·정리를 확인한다. fault의 가상 소비는 정상 물리 read 증거와 구분한다. 정확 floor의 하위 한도는0이며 전체 성공을 요구하지 않는다.
3. read가 실제 발생할 때 한 번만 청구되며 이중 청구·환급·reset이 없어야 한다. 후기의 다른 합법적인 소비 때문에 부족해지면 원 charge가 거부하고 부분 성공을 반환하지 않는다.
4. 독립 선테스트 RED 확인·선커밋 후 구현하고 총괄의 native 통합과 승인된 실제 정상 경로를 재확인한다. 실제25건 필드 대조·공식 Opus 최종 검토·최종 HEAD CI 전 병합하지 않으며 배포·운영 자료 변경하지 않는다.

현재는 독립 설계 검토와 선검증 단계이며 제품에 적용하지 않았다.
