# 연남's 테니스봇 사이트

## 내 맥북에서 실행

```bash
cd ~/Desktop/코딩/tennis-helper/site
node dev-server.mjs
```

브라우저에서 http://127.0.0.1:3000 열기. Node.js 20.12 이상이 필요하고, 따로 설치할 패키지는 없어.
일정·투표·양도 게시판은 배포된 사이트의 공용 저장소를 쓰기 때문에 로컬에서는 연결 오류로 표시돼.

## 사이트에 자동 반영

`자동배포.command`를 더블클릭하고 창을 켜 두면, 파일이 바뀔 때마다 https://yeonnam-tennisbot.vercel.app 에 자동으로 올라가.
문법 오류가 있으면 올리지 않고 기존 사이트를 그대로 둬.

## 실시간 접수 상태 켜기 (무료 인증키 1개)

1. https://data.seoul.go.kr 에서 회원가입 후 일반 인증키 발급
2. 로컬: `site/.env.local` 파일에 `SEOUL_OPENAPI_KEY=발급받은키` 한 줄 저장
3. 배포: Vercel → Settings → Environment Variables에 같은 이름으로 추가하고 재배포

## 예약 링크 넣기

`courts-data.js` 맨 위 `MY_LINKS`에 붙여넣으면 돼. 직접 넣은 링크가 항상 먼저 열려.

## 파일

| 파일 | 역할 |
|---|---|
| `courts-data.js` | 직접 입력 링크, 공휴일, 코트 목록, 오픈 일정 |
| `seoul-links.js` | 서울시 예약 직통 링크 209개 (2026-12-25 확인) |
| `court-logic.js` | 날짜에 맞는 링크 선택, 접수 상태 계산 |
| `app.js`, `index.html`, `style.css` | 화면 |
| `api/` | 서울시 공식 API 프록시, 클럽 공용 저장소 |
| `dev-server.mjs` | 로컬 실행용 서버 |
| `자동배포.command`, `auto-deploy.mjs` | 변경 감지 후 자동 배포 |

서울시 예약 사이트(yeyak.seoul.go.kr)는 자동 접속을 차단하므로 페이지를 직접 긁지 않고 공식 Open API만 써.
