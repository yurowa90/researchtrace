# P8 sparse tile 임시 메모리 최적화: 독립 공개 위험 검토

기준 HEAD `174a5a5e67d7edac3fcc72e0485ab23c24ac777f`. 공개 sparse module·bridge caller·가상시험 소스만 읽었다. 제품/planner/진단/시험 코드를 변경하거나 실행하지 않았다. 브라우저·실자료·work·환경파일을 읽지 않았다. 아래는 generic 최적화 설계에 필요한 차단 조건이며 새 구현 승인이나 실제 문서의 원인 판정이 아니다. 전달된 예외 순서만으로 초기 handled group mismatch와 나중 sparse Raster 사이 인과를 만들지 않는다.

## 결론

현재 `sparse-pixel-provenance.push`의 `reserve(area*16)`은 **tile 하나당 새로 생기는 모든 pixel의 before/after pair를 paint 전체 임시 Map에 누적 보관하는 논리 청구**다(:292–324). 16×현재 tile area만큼 매번 reserve하며 tile가 끝날 때 release하지 않는다. 모든 tile의 합 A에 대해 16A가 같은 push의 나머지 복사/Set/영구상태와 공존한다. JS Map/배열의 실제 heap/RSS를 측정한16A라는 뜻은 아니다(:192).

저장 표현을 줄이는 generic 설계 가능성과 검증 생략은 별개다. **변경 pixel·clipped·support만 처리하거나, tile별 즉시영구반영 후 다음 tile로 넘어가거나, 두 번째 순회에서 caller bytes를 다시 읽는 방식**은 아래 원본 조건을 손상시킬 수 있다. 실제 문서가 어느 조건에 해당하는지는 모른다.

## 1. 원본 단계와 회계

모든 줄은 lib/trace/record-extract/sparse-pixel-provenance.ts 원본이다.

| 단계 | 줄 | 보존할 내용 |
|---|---|---|
| open/source/packet | :255–273 | open이며 finish중이 아니어야 한다. 복사한 source가 현재 manifest[cursor]와 exact일치, boundary/outsidePage·Array형태 확인. D는 geometry-stroke에만 허용(빈D도다른kind거부). |
| list snapshot | :236–252, :274–291 | D/support/clipped/overwrite/clear 순서로 길이 membership청구+8L저장청구 후 인덱스로 복사한다. safe integer·page bounds·엄격정렬·중복없음, clipped⊆support/overwrite⊆clipped/clear⊆clipped, clear/overwrite kind조건. 커스텀iterator를 신뢰하지 않는다. |
| tile metadata·precharge | :292–313 | 모든 tile의 정수위치·양수크기·page내부·before/after길이4area를 검사한다. area*8 read를 먼저 청구하고 area*16 임시 저장을 청구한 뒤 byte에 접근한다. |
| full pixel snapshot | :314–324, packed:84–93 | 각pixel에 tile overlap/중복을 먼저 검사한다. before RGBA4채널 후 after4채널을 각한번 packed로읽고 값0..255정수를검사한다. before는 previous latest(pixel) 또는 명시적initial과exact일치해야한다. before/after가같아도검사한다. |
| coverage/sideband/unchanged | :325–342 | 모든support에tile이있고, 모든D에tile+실제차이가있다. 모든tile의변경pixel은D가있으면D,없으면clipped에있어야한다. 전체tile를검사해unchanged를계산한다. |
| noop/contribution/alpha | :343–360 | geometry-fill의 earlier text support 교차를별도로계산. noop은전체unchanged+support==clipped+이전text와비교차일때만가능. contributes는clipped내실제차이존재. overwrite는after alpha255/clear는alpha0을직접검사한다. D가권한을대신하지않는다. |
| permanent commit | :361–449 | assessment64, origins와 latest의변경은전체tile/sideband검증뒤에시작한다. clipped∪D를정렬merge하며교집합은한번만처리. priororigin visits와 verified/disturbedAt, unchanged/nontext/opaque규칙을유지한다. |
| history·paint boundary | :450–457 | text support의 irreversible history를갱신한후 resident=startResident+permanent로임시청구만반납한다. 그후 cursor++한다. currentOriginMemberships와 cumulative memberships는별개다. |
| failure/dispose | :211–228, :458–460, :577–581 | failed는영구상태를revoke하고전체stream을poison한다. 다음push/finish재시도로복구하지않는다. disposed도revoke하며저장된result getter는이후거부한다. |

논리적 회계식은 P0=startResident, L=|D|+|support|+|clipped|+|overwrite|+|clear|, C=|clipped|+|overwrite|+|clear|라 두면, tile수집이끝날때 P0+8L+8|D|+16A의temporary가있다. Set생성뒤추가8C, 이후영구변경중의잠재적peak도원래reserve들이검사한다. 성공시각목록/Map/Set은보관하지않고P0+permanent만남는다. 새표현의buffer/header/overlap index/작업공간을이식에서누락하거나사라진Map청구만제거하면안된다. 기존 peak는논리모형이며최적화후RSS배수·속도배수를추정하지않는다.

## 2. 최소 반례·차단 조건

| 위험 | 독립 가상 반례와 필요한 보장 |
|---|---|
| unchanged padding 누락 | support밖 unchanged pixel의 before가이전latest와다르거나RGBA중한채널이256/NaN인padding. changed-only자료구조도모든before/after를한번검증해야한다. padding이바뀌었는데D/clipped어느쪽에도없으면거부한다. 마지막fullframe검사로이를미루면paint중간검증·origin결과가달라진다. |
| duplicate/overlap 누락 | **before==after인**두tile가같은pixel을덮는경우도원본:320에서거부한다. 변경pixelMap만으로는잡히지않는다. edge-touch는중복이아니고진짜겹침만거부해야한다. 일반API의disjoint tile순서가정렬됐다는전제는없다. bridge의16×16배치순서를새API제약으로일반화하지않는다. |
| paint atomicity | 앞tile는정상이고뒤tile에중복/잘못된byte/누락된D/peak초과를둔다. 영구origins/latest/assessment를앞tile마다갱신하면원본의검증→commit순서와firsterror가달라질수있다. 원본도commit중자원실패시rollback후다음paint재시도를허용하는것은아니다. **성공paint만cursor증가,실패전체stream폐기,부분결과발행0**이요구된다. 가상재진입으로부분상태가발행되지않는지별도전제화해야한다. |
| D의양방향완전성 | D에unchanged pixel을추가하면거부하고,D에서변경pixel하나를빼도거부한다(그pixel이clipped안이어도). D 밖alpha-clipped 변화도빼먹을수없다. clipped밖D변화는sourcealpha·clipLoss·opaque/clear권한이되지않는다. |
| clipped∩D 중복방문 | 같은pixel이둘다있으면원본merge는한번만origin순회/추가한다. 중복처리는originVisits·live memberships·disturbedAt·peak가달라지고fixedcap에서falseLIMIT을만들수있다. |
| global unchanged/noop | 앞tile는unchanged이고뒤tile가변한geometry-fill이면paint전체noop이아니다. text가한부분에서unchanged여도다른clipped pixel에차이가있으면contributes를보존한다. earlierTextSupport는clear/overwrite후에도지워지는currentOrigins가아니다. |
| latest continuity | 두paint가같은pixel을보거나D-only pixel을다음paint가볼때before는이전after여야한다. after==initial이면latest삭제가가능하지만initial로되돌아온사실을origin/오염이없다는증거로바꾸면안된다. |
| RGBA읽기횟수/순서 | push의tilebytes는ArrayLike이며Uint8ClampedArray만받는API가아니다. packed는각pixel의before4채널→after4채널각1회다. 메타데이터getter와tile iterator는원래접근도있으며전체descriptor-only라고주장할수없다. 2pass재읽기로동적getter값이바뀌면다른증거를판정하게된다. typed-array경로에도byte접근/예외/반환값동일전제가필요하며rawnativeframe을권한으로재해석하지않는다. |
| stale borrowed input | push성공후caller의tile/list/source배열을바꿔도result는바뀌지않아야한다. 임시Map을지우면서callerbuffer에대한lazy참조를남기면안된다. |
| invisible authority drift | source-copy(kind등)1회snapshot,clipped⊆support와sideband조건,source manifest순서,opaque/clear·nontext오염·private contribution을그대로유지한다. D나geometry판정으로pixel미검증을대체하지않는다. |

## 3. lifecycle·첫 오류·예산 리셋의 주의

- successful push에서는temporary만반환하고 readBytes/memberships/originVisits는누적이다. origins의live membership삭제는currentOriginMemberships만줄인다(:417–430). paint마다cumulativecounter를0으로초기화하거나read를실제변경pixel만큼으로줄이면안된다. 원본8A read는검사한before/after모든byte의합이다.
- revoke(:211–219)는latest/origins/earlierTextSupport/assessments/currentOriginMemberships/resident를지우지만readBytes/memberships/originVisits/peak/cursor를0으로돌리지는않는다. 이누적debt를되돌려후속재시도credit으로쓰지않는다. failed/disposed에는정상stats getter로성공결과를발행할수없다.
- failed(error)는기본적으로Raster만새Error(LIMIT)로포장하고나머지는NOT_VERIFIED로전환한다(:222–227). finish retain callback이던error만preserveLimit옵션을쓴다(:571–574). push전체의일반error identity보존·first-error latch를현재API가제공한다고주장하면안된다. 같은code문자열과ownedresource provenance도다르다.
- push에는finish와같은전용busy flag/packed afterRead guard가없다(:255–260 vs :464–468/:506–507). getter가dispose/reenter하는전영역에서원본이이미완전원자적이라고단정할수없다. generic최적화가새callout/2pass를도입하면이위험을증폭한다. 해당설계의허용입력/재진입거부를공식선테스트로먼저결정해야하며임의로새권한/검증완료를주장하지않는다.
- 오류우선순위는원본순서표기준으로검사한다. 예: list invalid vs tilecharge, readcap vs temppeak, temppeak vs duplicatepixel, beforeinvalid vs afterinvalid,모든tile검증 vs sidebandset/commit。새표현이낮은peak에서기존resource거부입력을새로진행시키는것은목표일수있어그영역의원래LIMIT throw위치까지동일하다고할수는없다. 반면기존성공입력의의미·검증/읽기및앞선invalid전제를바꾸지말아야한다. 공식설계는어느resourceRED를추가성공으로바꾸는지와어느first-error를고정하는지분리해야한다.
- finish용동적lease는push예산을늘리는용도가아니다. :480–516의borrowed fullD·extra retain/release·afterReadguard/finishing을보존하고,목록/Map임시여유를finish회계로전용하지않는다. 성공lease는mismatch/getterthrow/dispose시정확히한번release하고,retain실패는얻지못한credit을refund하지않는다.

## 4. bridge caller와 두 ledger의 경계

- two-pass-pixel-bridge.ts:925–950은support가차지하는16×16블록을unique key로만들어paint전before를읽는다. :1033–1036은같은블록의after를읽는다. 따라서tile에는support밖unchangedpadding도있다. 이padding검사가원래push의공개거부조건이다.
- :1050–1096의actualBackdropChanges방문은기존coveredtile의B/A와native D snapshot을exact비교하거나,밖의변경pixel을새1×1tile로추가한다. D와clipped가같다고가정하거나outside-alpha tile를버리면안된다.
- :1165–1176은actualtile변경수를별도계산하고 :1182–1192에서source/support/clipped/overwrite/clear/D/tiles를sparse.push로전달한다. :1218–1223은정상경로에서borrowed메모리를반환하고pending을분리한다. 하위push가throw하면상위원래catch/finally정리로넘어가는현재흐름을보존한다.
- :2308–2340의sparse pool은bridge에서따로reserve되고limits에는localread512MiB/sparsePool/memberships8M/originVisits8M이전달된다. caller의borrowedB/A와sparse의임시packed snapshot은공존한다. **한쪽에서이미냈으니하위검증저장은공짜**라는상쇄는안된다.
- :2394–2412에서두nativepass final exact동등성뒤sparse.finish({finalRGBA})를검사한다. :2414–2421은살아있는pool상태에서owned assessment copy의비용을먼저내고복사후sparse.dispose→poolrelease한다. 순서를바꿔죽은getter에서복사하거나release후임시예산을소급증명하지않는다.

## 5. 기존 공개시험의 전제 지도와 남은 선테스트 요구

이번에는아래시험을실행하지않았으며소스assertion만확인했다.

| 시험 | 핵심 줄·전제 |
|---|---|
| trace-extract-p8-sparse-pixel-provenance.test.mjs | :92 dense-small reference차등,:116 source/tile/continuity,:145callerbuffer미보관,:214padding변경거부/:238unchangedpadding허용,:263overlap/누락/shape,:3628readexact/:382originvisits,:425failedpoison,:440membership분리,:458coveragebudget,:498kindgetter/:515customiterator,:551finalunchanged모든channel,:601borrowedpeak/getteronce,:619–668dispose/reentry |
| trace-extract-p8-backdrop-changes.test.mjs | :59D-onlylatest/origin과alpha분리,:93D없음old거부,:137–176Dmissing/extra/duplicate/sorted/brand,:179Dtile누락,:194빈D잘못된kind,:282intersection1회방문,:295emptyDstroke≠fillnoop,:308nextbeforecontinuity,:336finalD변경,:353/380readmembershiporiginvisits,:404/431overwriteclear로origin제거,:459낮은peak거부 |
| sparse-background-noop.test.mjs | :72–143noop/prefix/history/fullyclippedtext,:158–174text무변화와partialcontribution,:194/207/213nontext오염/partialclip,:223모든RGBApadding/:237source와tile검증,:266zerovisits/:279prefixhistory할당전청구,:311fullfinal/:326dispose |
| trace-extract-p8-sparse-finish-reservation-pretests.test.mjs | :104–162read/length우선·retain실패0byte읽기/0refund,:164–207성공leasecleanup/reentry,:209–260callbacksnapshot/descriptor-only,:262–301finishlease는push저장에못씀 |
| browser pretests(미실행) | bridge-adaptive-sparse-budget.test.mjs:284/309; bridge-sparse-lifetime-budget.test.mjs:469/487/512; sparse-finish-reservation-native-pretests.test.mjs:342/353/365. 숫자reference검사만으로nativecleanup/두ledger/fullRGBA동등성을대체하지않는다. |

새generic설계의필수독립사례: (1)매우큰tile+아주소수support와많은unchangedpadding에서충분한원본예산reference의동일결과,(2)unchanged중복tile·부분overlap·edge-touch·disjoint순서역전,(3)마지막paddingbyteinvalid/마지막beforestale/마지막D누락을앞tile정상뒤에둔failclosed,(4)D∩clipped/d-only/clear/opaque/AA/noop와원본동등성,(5)각bytegetter의읽기횟수와before→after순서/원iterator변경,(6)최적화표현에필요한논리최소peakexact/−1와readexact/−1,(7)paint실패뒤push/finish/oldgetter0publication,(8)finish원래lease/cleanup/nativebrowser확인이다. 새표현이한시tile객체에만의존하거나전체paintcoverage를잃지않는지우선증명해야한다.

공식Opus설계와그독립선테스트전에새코드/가상시험을작성하거나실제자료를재실행하지않았다. cap확대·임의retry·일부pixelskip·RGBA완화는제안하지않는다.

## 공개 source SHA-256

| 파일 | SHA-256 |
|---|---|
| lib/trace/record-extract/sparse-pixel-provenance.ts | `704598a6f6d1bb276aeafc942398d252a51d42d0da9e7bdabd8b1e812c4d13d6` |
| lib/trace/record-extract/two-pass-pixel-bridge.ts | `2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5` |
| tests/trace-extract-p8-sparse-pixel-provenance.test.mjs | `53558037ace805410f5882ca8cefde473f38a01c6ff2c46e11ee1f2f77d5d88c` |
| tests/trace-extract-p8-backdrop-changes.test.mjs | `d4508b8c2aded07da50ed79303b2d0331a0000afbc724375a825ed7e344dbeb5` |
| tests/sparse-background-noop.test.mjs | `4d1d6178e0e58cbfbfd2d75108c35fc76870367a052eff46b7dde8bef657d7eb` |
| tests/trace-extract-p8-sparse-finish-reservation-pretests.test.mjs | `ce63d6a54aba4d727db4d95e586452b2f5fa724ac7e1fb65f2791ef820eaba92` |
