# Captured-group exact RGBA mismatch 공개 정적 감사

공개 checkout 조사 기준 HEAD: `2c595b3236a0f952e5376cc14e62b5ab96598c90`. 제품·진단 plugin·테스트 파일을 수정하거나 실행하지 않았다. 실제 자료·숫자·브라우저·work에는 접근하지 않았다. 총괄이 전달한 공개 callsite 모양을 source AST와 대조한 조사이며 실제 문서의 실패 원인을 추정하지 않는다.

## 1. 함수 식별: actual-region이 아니라 captured-group finish

AST로 찾은 유일한 조건 `expected.data[i] !== actual.data[i]`는 **page-support.ts:3116**, 상위 메서드는 `finish`, 상위 export 함수는 **beginCapturedGroupObservation:2731**이다. 해당 구간은 다음 공개 원문이다.

`page-support.ts:3110–3116`: ranges의 각 [start,length]에 대해 expected=read(scratch,start,length), actual=read(context,start,length), visit(length*4), 모든 RGBA byte를 정확 비교해 하나라도 다르면 fail(). fail은 :220–221에서 **PDF_PIXEL_INK_NOT_VERIFIED**를 throw한다. 런타임의 변환 후 줄 번호2425와 원본3116은 텍스트 모양·AST로 연결했으며 source-map의 숫자동일성을 주장하지 않는다.

비슷하지만 다른 API는 다음과 같다.

| API | source 위치 | 증명 대상 |
|---|---|---|
| beginActualRegionObservation | :2409, finish:2613–2624 | 지정 ROI의 실제 before/after 변화 목록. replay reference와 exact RGBA를 비교하지 않는다. source 순서·clip·contribution·ROI 밖·최종 fullRGBA를 증명하지 않는다는 주석(:2407–2408). |
| beginActualBackdropObservation | :2068, finish:2277–2293 | 실제 after와 clipped replay의 full-frame RGBA를 비교한다. 이 조건은 after.data[i] !== clipped.data[i]이다. |
| **beginCapturedGroupObservation** | :2731, finish:3093–3148 | 고정 member group을 이전 ROI backdrop 위에 replay한 결과와 실제 시점 ROI RGBA의 동등성. 이번 공개 문자열과 일치한다. |
| beginCapturedGroupWitnessObservation | :3267, finish:3907 | 최종 omission witness. 이번 expected/actual row-span 비교 메서드와 다르다. |

## 2. reference 구성과 신뢰 경계

| 항목 | 원본 위치 | 실제 전제·동작 |
|---|---|---|
| owner 캡처 intrinsics | page-support.ts:77–178, 특히 :132–170 | 같은 owner realm의 Context/Path, readFrame/getImageData, putFrame/putImageData, backdrop save/restore/clip/stroke 및 property descriptor를 보관한다. 실제 source/native authority를 숫자 state가 대신하지 않는다. |
| input/ROI preflight | :2741–2852 | own data descriptor만 읽고 owner/context/first capture를 결합한다. memberIds는 오름차순·첫 id일치·최대100k. ranges는 양수·정수·정렬·비중첩·한 행 내부·페이지 내부이어야 한다. read<=512MiB, peak<=128MiB, visits<=8M. 기본 requiredRead=12A, finalReference이면16A. |
| initial backdrop B | :2973–2995 | 첫 paint를 아직 실행하지 않은 시점에 각 ROI span을 actual context에서 읽어 row[2]에 저장한다. 전체 backdrop을 보관하는 것이 아니다. |
| supported group | :2893–2911 | method는 stroke, owned Path2D 1개, hex RGB strokeStyle, globalAlpha=1, source-over, filter none/undefined, shadowBlur/offset=0, 투명 shadowColor만 허용한다. alpha1은 AA coverage가 모두255라는 뜻이 아니다. |
| identity·실제 상태 guard | :2881–2892, :2912–2947 | capture registry/owner/context/dimensions/liveness, actual native canvas identity와 srgb/unorm8, current member CTM·dash·properties를 검사한다. current clip 자체를 getter로 복원/검사하는 API는 없으며 capture clip chain과 adapter의 원래 이벤트 포착에 의존한다. |
| read guard/opacity | :2948–2970 | read 전후 마지막 member의 실제 상태 guard. 같은 full-page 좌표의 한 행 span을 owner readFrame으로 읽고 frame shape/colorSpace/byte layout 및 각 alpha==255를 검사한다. actual와scratch 모두 이 조건을 통과해야 byte compare에 도달한다. |
| scratch 초기화 | :235–256, :3098–3108 | actual과 같은 full width/height의 새 willReadFrequently 2D surface. 저장한 **ROI B만** putImageData로 같은 절대 좌표에 복원하고, ROI 밖은 새 canvas 초기상태다. scratch의 일부ROI만 캔버스로 잘라 좌표원점을 이동하지 않는다. |
| replay 순서·state | :3036–3075, :3109 | 각 member를 순서대로 save→clip chain→각 property setter/getter exact확인→dash→paint CTM→원래 stroke(args)→guard→finally restore로 재생한다. spacing 0px setter/getter 상태 차이에는1px→0px 재현과 중간값 검사가 이미 있다(:3052–3063). clip rule/path와 각 clip CTM도 그대로 재생한다(:3042–3045). |
| CTM native recipe | :660–672, :3044, :3068; native-transform-recipe.ts:488–567 | nativeTransform token이 있으면 numeric setTransform 대용으로 축소하지 않고 reset+기록된 native 연산을 재생하며 source/target/descriptor/CTM을 검증한다. token이 없는 경로는 기존 matrix setTransform 후 exact CTM 검사다. 이 두 경로는 별도 재현 전제다. |
| exact comparison | :3112–3120 | A=sum(range.length)의 모든 RGBA byte exact 동등성. 차이를 opacity만·support만·색근사로 바꾸지 않는다. finalReference가 true일 때만 검증된 replay reference를 row[2]로 보관한다. |
| 역사적 최종 재검증 | :3154–3245 | verifyFinal은 성공한 finish 뒤에만1회 가능하다. member lifetime/owner/dimension을 유지하고 저장한 reference와 최종 actual ROI를 다시 exact비교한다(:3229–3231). finish 이후 CTM·stroke state·clip은 달라질 수 있어 historical guard를 사용한다. |
| cleanup/revoke | :2863–2880, :3123–3127, :3145–3149, :3241–3260 | 실패는 phase failed, receipt registry삭제/member/range참조제거, scratch release(가로·세로0), retained0 후 원 error 재throw. 정상 finish도 scratch를 release한다. borrowed actual canvas를0으로 만들지 않는다. busy는 finally에서해제한다. replay의 finally restore가 throw할 가능성도 원래 control flow 그대로 별도 비교해야 하며, 이번 조사로 error-preservation 로직을 바꾸지 않는다. |

**한계:** 이 함수는 group에 속하지 않는 paint가 두 member 사이 ROI를 바꾸지 않았는지 독자적으로 전체 source transcript를 검사하지 않는다. source calls/중간 event completeness/marker policy/contribution survival/full-page final은 adapter 책임이라고 :2728–2730에 명시돼 있다. 이 조건을 실제 문서가 위반했다고 추정하지 않는다. B의 ROI-only 복원·AA·clip·CTM·Path2D/native state가 정확 동등성을 만들었는지 공개 가상 control부터 확인해야 한다.

## 3. bridge의 caller와 exception 의미

- two-pass-pixel-bridge.ts:1000–1027: pass1에서 memberSet에 속한 paint만 대상. 첫 member의 before 이벤트에서 beginCapturedGroupObservation(finalReference:true), 후속 member 전에 append. read budget=group.area*16, peak=group.peak, visits=group.visitBudget이다.
- :1825/:1847–1922: source-boundary closure·neighbor/axis support closure를 통해 group membership을 구성하고 id순으로 고정한다. :1937–1941은 member clipLoss/pageBoundary/color를 검사한다. :1930–1978은 member support와 marker rect 등을 mask에 모아 한 행씩 ranges를 생성한다. :1983–2012는 group peak/visits/pool admission이다. 이 범위를 전체 source event completeness 증명으로 확대하지 않는다.
- :1198–1216: 마지막 member의 after 이벤트에서 observer.finish를 호출한다. 이때 rgbaEqual/memberCount/observedPixels의 일치를 검사한다.
- **:476–481 stopGroup:** observer를 dispose하고 undefined로 분리한다. Raster 오류만 그대로 다시 throw하고, 다른 오류는 group.reason='native-group-not-verified'로 남긴다. 따라서 **CDP에서 최초로 throw된 group exact mismatch가 곧 최종 reader 종료 원인이라는 뜻은 아니다.**
- :1455–1465: render 완료 후 아직 살아 있고 reason 없는 group만 verifyFinal→complete=true→dispose한다. :2757은 marker 조회 시 group.reason을 거부 근거로 사용할 수 있다.
- sparse push는 별도 after 경로 :1183–1193에서 수행된다. 뒤이어 관측된 sparse reserve(area*16) Raster와 이 group mismatch 사이의 직접 인과, 또는 동일 cap 소진의 연쇄를 정적 코드와 예외 순서만으로 단정할 수 없다.

## 4. 기존 공개 가상시험이 이미 요구하는 전제

실행 결과를 이번에 재검증하지 않았으며 **테스트 소스의 계약만** 읽었다.

1. tests/browser/native-captured-group-pretests.test.mjs:64–94는32×24 canvas,15개 full-row ranges/480ROI pixels,2개stroke,서로다른2clip을 만든다. :99–123에서 opaque white/black B, member별 linewidth1/2와roundcap, native save/clip/stroke/restore를 사용한다. :125–155는 독립 native clipped oracle과 unclipped oracle을 비교해 clip 영향·opaque·actual change(black-nochange는명시적무변화)를 먼저증명한다.
2. :190의 createPageCapture에는 nativeTransforms:true가 없다. :208–220은 첫member capture가 실제그림을실행하지않고B를바꾸지않았음을확인한다. :236부터begin,실제stroke2회,append/finish를수행한다. 따라서 이 긍정 control의 identity CTM/기본matrix replay 전제를 nontrivial native recipe coverage로 일반화하지 않는다.
3. :506–546 premise/success는 exact native fullbaseline, rgbaEqual=true/observedPixels480/memberCount2/outsideRegion unknown, 원stroke2회,read12A,retained0,scratch0크기,receipt revoke,borrowed actual32×24보존을검사한다. '다른색'도독립positive이며source나marker권한을부여하지않는다.
4. :556–575 faults와:576이하는순서/누락/중복/foreign/stale/dispose/append또는finish state/unsupported method·composite,lowread·peak·visits,receipt reentry/dispose를성공control뒤에거부시킨다.
5. :625–636과:638이하 final-reference는ROI밖 state/paint,원B복원뒤재생,부분erase,AAredraw residual,early/duplicate/lowfinalread/reentry/dispose를구분한다. **AA residual은exact동등성을완화할근거가아니라원래거부전제**다.
6. native-region-observation-pretests.test.mjs:454–487은range/owner/state/opaque/lifecycle/visit exhaustion을별도검사한다. 이는captured-group replay동등성시험의대체가아니다. native-backdrop-state-pretests.test.mjs:320–375는active-save letter/word spacing의빈문자열/0px 상태를먼저재현하고exactstroke replay/cleanup을검사한다. 그native전제가안나오면제품RED로부르지않는다.

## 5. 최소 독립 가상 재현 방향 — 구현/실행 전 제안만

- 먼저 기존 group의 작은 독립 oracle control을 동일 browser환경에서 그대로 재검증한다. 원본source와profile/diag 후보를분리하고 native premise(실제clip영향·opaque B·exact독립native equality)실패와제품거부를구분한다.
- 그control에 **한가지변수만** 추가한다: 비균일opaque B 또는 비정수 CTM/두member서로다른CTM 또는 두clip교차/희소ROI 경계. 각case에서원래native경로와별도scratch replay oracle을먼저 exact비교한다. 전제성립후에만begin/append/finish거부를제품RED로검사한다. 전체변수Cartesian조합이나실제문서의부분복제는필요없다.
- nativeTransforms:true가있는 별도 작은 fixture는정상CTM/native tracker설치·ownedtoken생성·실제순서와capture순서일치부터증명한다. matrix동일성만으로native transcript를대체하지않으며sourcegetTransform snapshot으로신뢰경계를바꾸지않는다. token없는positive와분리보고한다.
- 의도적nonmember paint의ROI내개입은 exactmismatch가정상거부되는negative control로둔다. ROI밖개입은outsideRegion unknown이라는범위를유지한다. 이negative가실제사건의원인이라는뜻은아니다.
- byte1개차이·AA residual·transparency·wrongclip·changedCTM은기존정확조건으로거부해야한다. 허용오차·색거리·difference무시를추가하지않는다. 결과는가상자료의boolean/오류code/공개phase·호출횟수/정리숫자로만기록한다.
- 마지막으로raw scratch 생성/restore/cleanup실패와reentry를작은forwarding hook으로분리해,기존error/phase/retained/scratch해제/actual보존동등성을확인한다. 현재root가관측한실제예외순서를재현했다는주장은하지않는다.

## 공개 source SHA-256

| 공개파일 | SHA-256 |
|---|---|
| lib/trace/record-extract/page-support.ts | `6d6ff3a2ce265e6670afc1cdd1866e89ca84371f587be100848cdbae4e1566c1` |
| lib/trace/record-extract/two-pass-pixel-bridge.ts | `2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5` |
| lib/trace/record-extract/native-transform-recipe.ts | `3c2ebf29795d7ac01d63446b711f12846bb8979977947f16c6ed511bceebed02` |
| tests/browser/native-captured-group-pretests.test.mjs | `96920c8a3b06a217e38a620b69d91f76eaf8b08d615d9f4476c5ea863d2c27bd` |
| tests/browser/native-region-observation-pretests.test.mjs | `cb6faa5bf6b53feae8104fd1bf7f958186a00904d9d92e5f77493dafd00af23b` |
| tests/browser/native-backdrop-state-pretests.test.mjs | `1d04c71b4a0e6a83f52b8785d492984796fb61c3ab56378cd4dfcd9a86155bb4` |
