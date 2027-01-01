#!/usr/bin/env python3
"""연남's 테니스봇 - 2단계 자동 볼 추적기 (ffmpeg + Python 표준 라이브러리)

주의:
- 아직 딥러닝(TrackNet/YOLO)이 아닌, '움직임 + 노란 공 색상' 기반 1차 자동 추적입니다.
- 실제 km/h 구속은 코트 4꼭짓점 보정(호모그래피) 후 계산할 수 있으므로,
  여기서는 화면 내 상대 이동 속도만 계산해서 보여 줍니다.
"""

from __future__ import annotations

import json
import math
import subprocess
import sys
from pathlib import Path

ANALYSIS_FPS = 20
TARGET_WIDTH = 240
CELL_SIZE = 8
MIN_SCORE_THRESHOLD = 1.6


def probe_video(video_path: Path) -> dict:
    cmd = [
        "ffprobe",
        "-v", "error",
        "-select_streams", "v:0",
        "-show_entries", "stream=width,height,duration,r_frame_rate",
        "-show_entries", "stream_side_data=rotation",
        "-of", "json",
        str(video_path),
    ]
    res = subprocess.run(cmd, capture_output=True, text=True, check=True)
    info = json.loads(res.stdout)
    stream = (info.get("streams") or [{}])[0]
    width = int(stream.get("width") or 1920)
    height = int(stream.get("height") or 1080)
    duration = float(stream.get("duration") or 0.0)

    rotation = 0
    for sd in stream.get("side_data_list") or []:
        if "rotation" in sd:
            rotation = int(round(float(sd["rotation"])))
            break

    # 90/270도 회전 영상은 ffmpeg가 자동 회전해서 가로/세로가 바뀜
    if abs(rotation) in (90, 270):
        width, height = height, width

    return {"width": width, "height": height, "duration": duration, "rotation": rotation}


def compute_scaled_size(width: int, height: int) -> tuple[int, int]:
    w = TARGET_WIDTH
    h = max(2, int(round(height * (w / width))))
    if h % 2 == 1:
        h += 1
    return w, h


def analyze_video(
    video_path: Path,
    start_sec: float = 0.0,
    duration_sec: float = 25.0,
) -> dict:
    meta = probe_video(video_path)
    total_dur = meta["duration"]
    start_sec = max(0.0, min(start_sec, max(0.0, total_dur - 0.5))) if total_dur > 0 else max(0.0, start_sec)
    duration_sec = max(1.0, min(duration_sec, 60.0))
    if total_dur > 0:
        duration_sec = min(duration_sec, max(0.5, total_dur - start_sec))

    w, h = compute_scaled_size(meta["width"], meta["height"])
    frame_bytes = w * h * 3
    grid_w = max(1, (w + CELL_SIZE - 1) // CELL_SIZE)
    grid_h = max(1, (h + CELL_SIZE - 1) // CELL_SIZE)

    cmd = [
        "ffmpeg",
        "-hide_banner",
        "-loglevel", "error",
        "-ss", f"{start_sec:.3f}",
        "-t", f"{duration_sec:.3f}",
        "-i", str(video_path),
        "-vf", f"fps={ANALYSIS_FPS},scale={w}:{h}",
        "-pix_fmt", "rgb24",
        "-f", "rawvideo",
        "pipe:1",
    ]

    proc = subprocess.Popen(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE)
    assert proc.stdout is not None

    prev_frame: bytes | None = None
    prev_point: tuple[float, float, float] | None = None  # (t, x, y)
    points: list[dict] = []
    frame_idx = 0
    max_screen_speed = 0.0

    # 가로/세로 2픽셀 간격으로 샘플링해서 속도 확보
    step = 2

    try:
        while True:
            buf = proc.stdout.read(frame_bytes)
            if len(buf) < frame_bytes:
                break

            t = round(start_sec + frame_idx / ANALYSIS_FPS, 3)

            if prev_frame is not None:
                # cell별 [점수합, 가중x합, 가중y합, 픽셀수]
                cell_scores = [0.0] * (grid_w * grid_h)
                cell_x = [0.0] * (grid_w * grid_h)
                cell_y = [0.0] * (grid_w * grid_h)
                cell_cnt = [0] * (grid_w * grid_h)

                for y in range(0, h, step):
                    row_off = y * w * 3
                    gy = y // CELL_SIZE
                    row_cell = gy * grid_w
                    for x in range(0, w, step):
                        i = row_off + x * 3
                        r = buf[i]
                        g = buf[i + 1]
                        b = buf[i + 2]

                        # 테니스공(형광 노랑/연두) 1차 필터
                        if g < 115 or r < 105 or g <= b + 28 or r <= b + 16:
                            continue

                        diff = abs(r - prev_frame[i]) + abs(g - prev_frame[i + 1]) + abs(b - prev_frame[i + 2])
                        if diff < 48:
                            continue

                        # 공처럼 밝은 연두/노랑이 강하게 움직일수록 점수 상승
                        chroma = (g - b) + 0.6 * (r - b)
                        s = (diff / 90.0) * (chroma / 100.0)
                        if s < 0.35:
                            continue

                        ci = row_cell + (x // CELL_SIZE)
                        cell_scores[ci] += s
                        cell_x[ci] += x * s
                        cell_y[ci] += y * s
                        cell_cnt[ci] += 1

                best_score = 0.0
                best_ci = -1
                for ci in range(grid_w * grid_h):
                    cnt = cell_cnt[ci]
                    if cnt == 0 or cnt > 12:
                        # 12픽셀 초과 큰 덩어리는 사람 옷/벽 반사일 가능성이 커서 제외
                        continue
                    score = cell_scores[ci]
                    # 바로 직전 공 위치 근처면 가산점 (연속 추적 안정화)
                    if prev_point is not None and (t - prev_point[0]) <= 0.25:
                        cx = (cell_x[ci] / score) / w
                        cy = (cell_y[ci] / score) / h
                        dist = math.hypot(cx - prev_point[1], cy - prev_point[2])
                        if dist < 0.14:
                            score *= 1.55
                        elif dist > 0.35:
                            score *= 0.65
                    if score > best_score:
                        best_score = score
                        best_ci = ci

                if best_ci >= 0 and best_score >= MIN_SCORE_THRESHOLD:
                    raw_score = cell_scores[best_ci]
                    nx = round((cell_x[best_ci] / raw_score) / w, 4)
                    ny = round((cell_y[best_ci] / raw_score) / h, 4)
                    speed_rel = 0.0
                    if prev_point is not None:
                        dt = t - prev_point[0]
                        if 0.02 <= dt <= 0.25:
                            speed_rel = round(math.hypot(nx - prev_point[1], ny - prev_point[2]) / dt, 3)
                            if speed_rel > 8.0:
                                # 비정상적인 튐(노이즈) 제거
                                speed_rel = 0.0
                            elif speed_rel > max_screen_speed:
                                max_screen_speed = speed_rel

                    points.append({
                        "t": t,
                        "x": nx,
                        "y": ny,
                        "speed_rel": speed_rel,
                        "conf": round(min(1.0, best_score / 8.0), 2),
                    })
                    prev_point = (t, nx, ny)

            prev_frame = buf
            frame_idx += 1
    finally:
        proc.stdout.close()
        stderr = proc.stderr.read().decode("utf-8", errors="ignore")
        ret = proc.wait()
        proc.stderr.close()

    if ret != 0 and frame_idx == 0:
        raise RuntimeError(f"ffmpeg 분석 실패: {stderr.strip()}")

    return {
        "method": "ffmpeg 움직임 + 노란 공 색상 기반 (2단계 1차 추적)",
        "note": "실제 km/h 구속·구질은 다음 AI 딥러닝(YOLO/TrackNet + 코트 보정) 단계에서 정확해집니다.",
        "fps": ANALYSIS_FPS,
        "start_sec": round(start_sec, 2),
        "duration_sec": round(duration_sec, 2),
        "video_duration": round(total_dur, 2),
        "frames_scanned": frame_idx,
        "points_count": len(points),
        "max_screen_speed": round(max_screen_speed, 2),
        "points": points,
    }


def main() -> None:
    if len(sys.argv) < 2:
        print("사용법: python3 analyze.py <영상경로> [시작초] [길이초]", file=sys.stderr)
        sys.exit(1)

    video_path = Path(sys.argv[1])
    start_sec = float(sys.argv[2]) if len(sys.argv) >= 3 else 0.0
    duration_sec = float(sys.argv[3]) if len(sys.argv) >= 4 else 25.0
    result = analyze_video(video_path, start_sec, duration_sec)
    print(json.dumps(result, ensure_ascii=False))


if __name__ == "__main__":
    main()
