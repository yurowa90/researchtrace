# P8 sparse G0 caller 조사: tile geometry own-data 경계

기준 child HEAD `6a993409b406bf6354022d3e8fee729ddf646b09`. 공개 lib/app/scripts/tests/build의symbol/module경로검색과대상source AST를읽었다. 브라우저·실자료·work·환경파일·모델을사용하지않았고제품/테스트를수정하지않았다. 새sparse-tile-memory 시험은root가편집중일수있는workingtree snapshot이므로아래SHA와줄을기준으로읽어야한다.

## 결론

**현재공개production의 createSparsePixelProvenance 직접caller는 two-pass-pixel-bridge.ts:2308 한곳이다. 해당정상경로가push에전달하는tile의 x/y/width/height는모두bridge내부 object literal의own data property다.** getter/상속geometry/Proxy를생성하거나외부packet의geometry를그대로전달하는production구문은발견하지못했다.

이판정은정적construction/호출graph에대한것이다. 브라우저에서descriptor를실제로읽은결과나임의global/prototype 변조가없는실행환경증명이아니다. 이조사만으로공개numericAPI의임의외부caller가없다고하거나모든객체의getter/Proxy를무부작용으로검출할수있다고주장하지않는다.

## 1. production 두 가지 tile 생성 경로

파일: lib/trace/record-extract/two-pass-pixel-bridge.ts.

| 경로 | AST확인한statement | geometry의정확한구문 | own-data 근거 |
|---|---|---|---|
| source support의16×16 block | :948 `tiles.push({...})` | `x: x` (ShorthandPropertyAssignment), `y: y` (ShorthandPropertyAssignment), `width: w` (PropertyAssignment), `height: h` (PropertyAssignment) | 네필드가literal의PropertyAssignment/ShorthandPropertyAssignment다. accessor/spread/inherited lookup/Proxy생성없음. 기본적으로own enumerable/configurable/writable data다. |
| D-only 추가pixel | :1089 `pending!.tiles.push({...})` | `x: x` (ShorthandPropertyAssignment), `y: y` (ShorthandPropertyAssignment), `width: 1` (PropertyAssignment), `height: 1` (PropertyAssignment) | 네필드가literal의PropertyAssignment/ShorthandPropertyAssignment다. accessor/spread/inherited lookup/Proxy생성없음. 기본적으로own enumerable/configurable/writable data다. |

- :69–76의Tile타입도네geometry를number로선언한다. 타입만으로own성을증명하지않으며위실제literal AST가근거다.
- :922에서paint별private tiles=[]를만든다. :925–947은내부support pixel과페이지width/height에서x/y/w/h primitive를계산한다. 외부caller의geometry객체를Object.assign/spread하거나원tile를사용하지않는다.
- :1028은pending={event,paint,tiles,borrowed}로보관한다. :1033–1036은**tile.afterRGBA만**원nativeafter읽기결과로갱신한다. production내이tile의x/y/width/height를다시쓰거나getter로재정의하는구문은발견하지못했다.
- :1047–1049의covered Map은기존tile참조를그대로보관한다. :1064–1097에서D pixel이기존tile에속하면원packedB/A를검사하고,기존tile밖일때만두번째own-data literal로추가한다. byte배열은직접unpack한Uint8ClampedArray이며geometry는pixel에서계산한x/y와상수1이다.
- :1182–1192의push packet도내부literal이며tiles:pending.tiles를전달한다. 순수sparseAPI로노출된tile라벨이나renderer event의임의geometry를대입하지않는다. packet.afterRGBA의hostbyte검증과geometry own-data 여부는다른계약이다.
- :2308의생성자는width/height/manifest/limits와finishAccounting을받을뿐tile를받지않는다. 실제tile는위push경로다. :1218–1223에서borrowed를해제하고pending을분리한다.
- :2716/:2742의inspectMarker 내부변수 tiles는4숫자cell box의freeze된배열이다. 이름이같아도sparsepush의Tile[]가아니며geometry객체caller로세지않았다.

정상 경로에서new Proxy/Object.create(inherited geometry)/geometry accessor정의/Object.setPrototypeOf를사용하는construction은없었다. 다만mutableArray.prototype.push등을임의로바꾸는공격까지정적literal만으로배제하지않는다. 그경우는정상pinnedadapter경로와별도위협/검사전제로다뤄야한다.

## 2. createSparsePixelProvenance caller 전체 구분

현재repo의symbol과module경로검색에서production위1곳,다음numeric test caller들이확인됐다. 함수export정의·ReturnType·문자열sourceassertion·Vite계측대상경로는실행caller에서제외했다.

| 파일 | 직접 생성 call source줄 | 역할·geometry |
|---|---|---|
| lib/trace/record-extract/two-pass-pixel-bridge.ts | :2308 | production(위두literal) |
| tests/trace-extract-p8-backdrop-changes.test.mjs | :47 | 공개numeric synthetic API caller; 아래fixture구분 참조 |
| tests/sparse-background-noop.test.mjs | :46 | 공개numeric synthetic API caller; 아래fixture구분 참조 |
| tests/trace-extract-p8-sparse-pixel-provenance.test.mjs | :71, :186, :597, :603 | 공개numeric synthetic API caller; 아래fixture구분 참조 |
| tests/trace-extract-p8-text-overwrite.test.mjs | :37 | 공개numeric synthetic API caller; 아래fixture구분 참조 |
| tests/trace-extract-p8-sparse-finish-reservation-pretests.test.mjs | :57, :66, :74, :106, :118, :134, :145, :168, :198, :212, :254, :259, :271, :307 | 공개numeric synthetic API caller; 아래fixture구분 참조 |

- tests/trace-extract-p8-backdrop-changes.test.mjs:25–41 packet rows.map은 x:p/y:0/width:1/height:1 own-data literal을만든다. extra가packet channel을override할수있지만productioncaller가아니다.
- tests/sparse-background-noop.test.mjs의fixture/open(:46)도syntheticpacket을만들며numeric최종RGBA와history를검사한다. Uint8Array를Proxy로감싼별도할당관측시험(:288)은productiongeometryProxy라는증거가아니다.
- tests/trace-extract-p8-sparse-pixel-provenance.test.mjs:61–68과:195–202는own-data 1pixel literal이다. :263이하shape/bounds음성은그own-property값만변경한다. :624이하byte/finalframe getter/Proxy는**finalRGBA/byte**범위이며geometrygetterproduction유입과구분한다.
- tests/trace-extract-p8-text-overwrite.test.mjs:45–62는공개전체frame event로부터own-data full-frame tile literal을구성한다.
- tests/trace-extract-p8-sparse-finish-reservation-pretests.test.mjs의대부분생성은finish전용emptymanifest/lease검사다. push메모리불가검사(:271–301)의tile는 x:0/y:0/width:1/height:1 own-data literal이다. accounting accessor/상속method반례는geometry상속과다르다.

### 신규 G0 시험 alias caller

tests/trace-extract-p8-sparse-tile-memory.test.mjs는NEW와OLD를동적import한함수alias로가지며directsymbolcall검색에안잡힌다. 공용exec의factory호출은현재:96다. NEW는현제품,OLD는 tests/fixtures/record-extract/sparse-provenance-before-tile-memory.ts의동결공개복사다. 동결파일의export정의는추가productioncaller가아니다.

신규시험의기본rect literal(:66)은own-data다. 별도로고의rawwidth/height accessor, Object.create상속geometry, own-data target을감싼Proxy가있다. 현재읽은시험에서inherited생성은:372, Proxy G0생성은:402다. 이들은G0의새거부/descriptor조회동작을정하는API음성시험이며정상production에서getter/prototype/Proxygeometry가이미필요하다는근거가아니다. Proxytarget이own-data일수있다는것과Proxy객체자체가없다는것도구분해야한다.

브라우저 bridge-sparse-lifetime-budget/bridge-adaptive-sparse-budget/composition-shared-budget/p8-marker-observation 시험에서module경로를찾는구문은관찰transform이다. 다른constructor진입을만들지않고productionbridgecaller를실행하는별도시험이다. 이번에브라우저를실행하지않았다.

## 3. G0 수락 경계에 대한 정적 판단

1. production자체가geometry4개를own-data로생성하므로 **그4개만own data descriptor로1회snapshot하고getter/상속geometry를거부하는G0정책은현재정상callerconstruction과상충하지않는다**는정적근거가있다. 하지만이것은G0구현/실제browser/noninterference통과판정이아니다.
2. 기존sparse.push:294–317은tile.x/y/width/height를반복[[Get]]하며geometry accessor/inheritance도구조상평가할수있었다. 이를descriptor-only로바꾸는것은일반publicnumericAPI의입력검증계약명시적강화다. '예전모든임의입력과동일'이라고표현하지않고공식선테스트에서getter0회/정확4descriptor조회와오류우선순위를먼저고정해야한다.
3. frozenown-data caller의byte읽기횟수/순서·모든pixel검증·중복tile거부·D/alpha·lifecycle은별도로보존해야한다. geometryown-data라는이유로beforeRGBA/afterRGBA를신뢰하거나TypedArray만허용하도록범위를늘리지않는다.
4. API의Proxy를완전히탐지/차단한다고주장할수없다. own-data target의Proxy는getOwnPropertyDescriptor trap을가질수있다. 'property [[Get]] 0회'와'모든trap 0회'는다르며부수효과없는Proxy불가능판정을추가하지않는다.
5. 이조사는production정상경로의정적G0적합성을확인했을뿐실제자료의resource거부원인이나성공가능성을추정하지않는다. cap/지원정책/정리/공식검토gate는변경하지않는다.

## 공개 source SHA-256

| 파일 | 조사 시 읽은 SHA-256 |
|---|---|
| lib/trace/record-extract/two-pass-pixel-bridge.ts | `2044b02a5a7bb043b65611a65dded78c6bc4f13c2411e36e16afcbee7fa6fbb5` |
| lib/trace/record-extract/sparse-pixel-provenance.ts | `704598a6f6d1bb276aeafc942398d252a51d42d0da9e7bdabd8b1e812c4d13d6` |
| tests/trace-extract-p8-backdrop-changes.test.mjs | `d4508b8c2aded07da50ed79303b2d0331a0000afbc724375a825ed7e344dbeb5` |
| tests/sparse-background-noop.test.mjs | `4d1d6178e0e58cbfbfd2d75108c35fc76870367a052eff46b7dde8bef657d7eb` |
| tests/trace-extract-p8-sparse-pixel-provenance.test.mjs | `53558037ace805410f5882ca8cefde473f38a01c6ff2c46e11ee1f2f77d5d88c` |
| tests/trace-extract-p8-text-overwrite.test.mjs | `1fde2daf3634fc4175df6a41f8ebf0acd52c54c4c49b43b77f00cc57a73c8728` |
| tests/trace-extract-p8-sparse-finish-reservation-pretests.test.mjs | `ce63d6a54aba4d727db4d95e586452b2f5fa724ac7e1fb65f2791ef820eaba92` |
| tests/trace-extract-p8-sparse-tile-memory.test.mjs | `147b997dbb74f77efe84a4da29b8206febd6490a345c82337dd4417e2bf43ace` |
