# MASSLAB 앱

필지를 고르면 법규 범위 안에서 공동주택 배치안 10개를 계산하고 3D로 보여 주는 웹앱.
프로젝트 전체 설명과 진행 상황은 상위 폴더의 `../HANDOFF.md`.

## 새 기기에서 처음 한 번

필요한 것: Node.js 24, Python 3.11 이상, Chrome(자동 테스트용), git

```
npm run setup
```

- `node_modules`가 없으면 설치한다
- 엔진용 Python 가상환경을 **기기 로컬**에 만든다. OneDrive 로 동기화하면 기기마다 경로가 달라 깨지기 때문이다
  - Windows: `%LOCALAPPDATA%\masslab\venv`
  - macOS: `~/.local/share/masslab/venv`
  - 다른 곳에 두려면 환경변수 `MASSLAB_VENV`
- `.env.local`에 필요한 키가 있는지 이름만 확인한다(값은 출력하지 않는다)

## 실행 (창 두 개)

```
npm run dev       # 웹 http://localhost:3000
npm run worker    # 계산 워커. 꺼져 있으면 계산이 '분석중'에서 멈춘다
```

## 검사

```
npm run test:engine   # 엔진 단위 검사
npm run test:rls      # 실제 Supabase 접근 규칙·계산 큐 검사 (임시 사용자 생성 후 삭제)
npm run test:e2e      # 브라우저 자동 테스트 16개 (개발 서버·워커를 알아서 띄움)
npx tsc --noEmit && npm run lint
```

## DB 변경

`supabase/migrations/`에 새 파일(`0002_...sql`)을 추가하고 `npm run migrate`. 이미 적용한 파일은 다시 실행하지 않는다.
