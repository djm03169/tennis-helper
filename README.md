# 연남's 테니스봇

사이트: https://yeonnam-tennisbot.vercel.app

| 폴더·파일 | 내용 |
|---|---|
| `site/` | 공개 사이트 (코트 목록, 예약 링크, 접수 상태, 클럽 일정). 자세한 설명은 [site/README.md](site/README.md) |
| `video-analyzer/` | 내 컴퓨터에서 쓰는 테니스 영상 분석기 |
| `index.html` | `site/`로 옮기기 전의 예전 한 파일짜리 버전 |

## 내 컴퓨터에서 실행

사이트 (Node.js 20.12 이상, http://127.0.0.1:3000)

```bash
cd site && node dev-server.mjs
```

영상 분석기 (Python 3, http://127.0.0.1:8000)

```bash
python3 video-analyzer/server.py
```

## 수정하는 방법

1. 새 브랜치를 만들어 수정하고 Pull Request를 올립니다.
2. 코트 추가, 예약 링크, 오픈 일정은 `site/courts-data.js`에서 고칩니다.
3. GitHub에 올린다고 사이트가 자동으로 바뀌지는 않습니다. 배포는 Vercel 권한이 있는 사람이 `site/`에서 `npx vercel --prod`로 합니다.

비밀키(`.env.local`)와 개인 영상은 저장소에 없습니다. 실시간 접수 상태를 로컬에서 보려면 각자 `SEOUL_OPENAPI_KEY`를 발급받아 `site/.env.local`에 넣으세요.
