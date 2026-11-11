# MASSLAB 앱

필지를 고르면 법규 범위 안에서 공동주택 배치안 10개를 계산하고 3D로 보여 주는 웹앱.
프로젝트 전체 설명과 진행 상황은 상위 폴더의 `../HANDOFF.md`.

## 구조: 소스는 OneDrive, 실행은 기기 로컬

이 폴더(OneDrive)에는 **소스만** 둔다(코드·문서·`.env.local`·git, 약 1MB).
기기·운영체제마다 달라야 하는 것은 실행기가 기기 로컬에 만든다.

| | Windows | macOS |
|---|---|---|
| 런타임(소스 사본 + `node_modules` + `.next`) | `%LOCALAPPDATA%\masslab\runtime` | `~/.local/share/masslab/runtime` |
| 엔진 Python 가상환경 | `%LOCALAPPDATA%\masslab\venv` | `~/.local/share/masslab/venv` |

실행기 `scripts/runtime.mjs`가 실행할 때마다 소스를 런타임으로 맞추고(바뀐 파일만) 화면을 build 모드(`next build` → `next start`, 결과는 런타임의 `.next-prod`)로 띄운다(M2-43). 소스가 바뀐 뒤 처음 실행할 때만 다시 build 한다(엔진·테스트·디자인키트·scripts 는 build 와 상관없어 빼고 잰다). build 가 실패하면 개발 서버로 띄운다.
`node scripts/runtime.mjs start dev` 는 개발 서버(`next dev`)로 띄우고, 실행 중에 고친 파일도 몇 초 안에 옮겨 바로 반영한다. 자동 테스트(`test`)는 늘 자기 개발 서버를 3100 포트에 따로 띄운다(빌드 폴더 `.next-test`, M2-46). MASSLAB 을 켜 둔 채 돌려도 되고, 고친 소스를 테스트한다.
패키지는 `package-lock.json`이 바뀌었을 때만 다시 설치한다. 위치를 바꾸려면 환경변수 `MASSLAB_DATA`.

필요한 것: Node.js 24, Python 3.11 이상, Chrome(자동 테스트용), git

## 실행

상위 폴더의 **`MASSLAB 실행 (Windows).vbs`** 또는 **`MASSLAB 실행 (Mac).app`**을 더블클릭한다(둘 다 터미널 창 없음). 터미널에서 메시지를 보며 띄우려면 `cmd/` 폴더의 비상용 `MASSLAB 실행 (Windows).cmd`·`MASSLAB 실행 (Mac).command`.
웹과 계산 워커가 함께 뜨고 브라우저가 열린다. 처음 한 번은 패키지 설치 때문에 몇 분 걸린다.

- Windows 창 없는 실행(M2-34): 끌 때는 **`MASSLAB 종료 (Windows).vbs`**. 이미 떠 있을 때 실행을 다시 누르면 브라우저만 연다. 실행 기록은 `%LOCALAPPDATA%\masslab\masslab.log`, 멈추면 기록을 열지 묻는다. 실행 파일은 UTF-16 으로 저장한다(VBScript 는 UTF-8 한글을 못 읽는다)
- 로그(M2-35): 실행기는 볼트의 `1. Raw/00_Claude Development/MASSLAB logs/` 에 날짜·기기별로 남긴다(`YYYY-MM-DD_<기기>_runtime.log` = 실행기·웹·워커 출력, `YYYY-MM-DD_<기기>.jsonl` = 이벤트: 워커 `worker.start`·`worker.recover`·`run.claim`·`run.finish`·`worker.conn`·`worker.error`, API `withLog`(경로·쿼리·상태·ms·실패 사유), 브라우저 `src/lib/log.ts`(화면 이동 `view.enter`, 클릭·값 변경·제출, Supabase 쓰기 `db.*`, 오류, `data-log-show` 를 단 요소와 role=alert·status 의 보이는 글). 탭마다 `sid`(자동 테스트는 `test-…`, 테스트가 세션 없이 API 를 직접 부르면 `test-api`)로 묶고 `/api/*` 요청에 `x-ml-sid` 헤더를 붙인다. `/api/log` 는 이 PC·같은 Origin 만, 64KB·200개까지). 그 기기 파일만 14일 지나면 지운다. 소스를 볼트 밖에 두면 `%LOCALAPPDATA%\masslab\logs`, `MASSLAB_LOG_DIR` 로 바꿀 수 있다. 다시 보기(M2-37): `node scripts/runtime.mjs replay` = 최근 세션 목록, `replay <세션|프로젝트|run>` = 한국어 타임라인(화면·DB·API·워커·보임, ID 는 앞 8자로도 됨), `replay-run <run>` = 그 run 의 `settings_snapshot` 으로 엔진을 다시 돌려 저장된 결과(안별 동타입·동수·세대수·층수·용적률·건폐율)와 비교(같으면 0, 다르면 1, DB 는 읽기만), 로그의 당시 엔진 해시도 함께 보여 준다. 다시 따라 하기(M2-44): `replay-ui <세션>` = 그 세션의 화면 조작(이동·클릭·값 변경·지도 클릭 경위도)을 자동 테스트 계정으로 다시 하고(`e2e/replay.spec.ts`, 평소 전체 테스트에서는 건너뜀), 화면에 보인 결과를 원래 세션과 비교(같으면 0). 사용자 프로젝트 화면에서 시작한 세션은 그 프로젝트를 테스트 계정에 복사해 쓴다(원래 것은 읽기만, 끝나면 테스트 계정과 함께 지워짐). 파일 올리기·더블클릭·끌기·3D 시점은 다시 못 한다
- 터미널에서 메시지를 보며 띄우려면 `cmd/MASSLAB 실행 (Windows).cmd`(Ctrl+C 로 종료). `node scripts/runtime.mjs stop` 은 start 가 남긴 `masslab.pid` 로 끈다

**로그인 없음(개인용):** 처음 실행할 때 실행기가 Supabase 에 소유자 계정 하나를 만들고 비밀번호를 `.env.local`(`MASSLAB_OWNER_*`)에 적는다. 앱을 열면 그 계정으로 자동 로그인된다. 대신 웹 서버(개발·build 모드 모두)는 이 PC(`127.0.0.1`)에서만 열리고, 자동 로그인 API 도 이 PC 주소로 온 요청만 받는다. 다른 PC 에서는 접속할 수 없다.
`/login`은 자동 테스트가 다른 계정으로 들어갈 때만 쓴다.

- Mac 창 없는 실행(M2-45): 끌 때는 **`MASSLAB 종료 (Mac).app`**. 실행 앱은 실행기를 떼어 띄우고(`nohup`, 로그인 셸이라 PATH 에 node 가 잡힘) 준비될 때까지만 지켜본 뒤 끝난다. 이미 떠 있으면 브라우저만 연다. 실행 기록은 `~/.local/share/masslab/masslab.log`, 준비되기 전에 멈추면 기록을 열지 묻는다. 앱 원본은 `scripts/mac/start.applescript`·`stop.applescript`이고, 고쳤거나 다른 Mac 에서 앱이 안 열리면 `bash scripts/mac/build.sh` 로 다시 만든다
- Mac 에서 `.command` 더블클릭이 안 되면(OneDrive 가 실행 권한을 지우는 경우): 터미널에서 `bash "cmd/MASSLAB 실행 (Mac).command"`
- 직접 실행: 이 폴더에서 `node scripts/runtime.mjs start` (개발할 때는 `start dev`)

## 개발용 명령 (이 폴더에서)

```
node scripts/runtime.mjs check      # 타입 검사 + lint + 엔진 검사
node scripts/runtime.mjs test       # 브라우저 자동 테스트 58개 (3100 포트의 자기 서버, Windows 약 13분·Mac 약 7분)
node scripts/runtime.mjs test-rls   # 실제 Supabase 접근 규칙·계산 큐 검사
node scripts/runtime.mjs migrate    # DB 마이그레이션 (supabase/migrations/ 에 새 파일 추가 후)
node scripts/runtime.mjs where      # 런타임·가상환경 위치
```

이 폴더에는 `node_modules`가 없으므로 `npm run ...`이나 `npx ...`는 여기서 직접 쓰지 않는다(런타임에서 실행기가 부른다).
편집기에서 타입 오류 표시가 필요하면 편집기로 런타임 폴더를 열지 말고, 위 `check`로 확인한다.
