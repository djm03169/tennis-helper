# 연남's 테니스 영상 분석기 (1단계)

Apple Silicon 맥북에서 별도 설치 없이 바로 돌아가는 **1단계 뼈대**입니다.

## 실행 방법 (딱 1줄!)
터미널을 열고 아래 명령어를 실행하세요:

```bash
python3 /Users/jaehoonkim/.gemini/antigravity/scratch/tennis-helper/video-analyzer/server.py
```

그다음 크롬 주소창에 `http://127.0.0.1:8000` 입력!

## 1단계에 들어 있는 것
- `.mp4` / `.mov` / `.m4v` 드래그 앤 드롭 업로드 (내 맥북 `uploads/` 폴더에만 저장)
- 좌상단 기본 스코어보드 UI
- 우상단 코트 미니맵 + 공 궤적 예시
- 하단 구속(km/h) · 구질 · `Good / Great / Perfect` 표시 영역 껍데기

## 다음 단계에서 참고할 GitHub 오픈소스
- 공 추적·미니맵·코트 인식: https://github.com/yastrebksv/TennisProject
- 객체 탐지 파이프라인: https://github.com/anushacodes/tennis-analysis-with-cv
- 포즈 인식·샷 분류·점수화: https://github.com/andrenatal/AI_Tennis_Coach
