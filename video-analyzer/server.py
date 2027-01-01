#!/usr/bin/env python3
"""연남's 테니스봇 - 영상 분석 웹 앱 1단계 로컬 서버 (Python 표준 라이브러리만 사용)"""

from http import HTTPStatus
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import unquote, urlparse
import json
import re
import uuid

from analyze import analyze_video

HOST = "127.0.0.1"
PORT = 8000
MAX_UPLOAD_BYTES = 10 * 1024 * 1024 * 1024  # 10GB 안전 제한 (긴 경기 영상용)
CHUNK_SIZE = 1024 * 1024  # 1MB씩 나눠 저장

BASE_DIR = Path(__file__).resolve().parent
UPLOAD_DIR = BASE_DIR / "uploads"
TRACKS_DIR = BASE_DIR / "tracks"
META_FILE = UPLOAD_DIR / "index.json"
INDEX_HTML = BASE_DIR / "index.html"

SAFE_VIDEO_NAME = re.compile(r"^[a-f0-9]{32}\.(mp4|mov|m4v)$")
ALLOWED_EXTS = {".mp4", ".mov", ".m4v"}


def ensure_storage() -> None:
    UPLOAD_DIR.mkdir(parents=True, exist_ok=True)
    TRACKS_DIR.mkdir(parents=True, exist_ok=True)
    if not META_FILE.exists():
        META_FILE.write_text("[]", encoding="utf-8")


def load_meta() -> list[dict]:
    ensure_storage()
    try:
        data = json.loads(META_FILE.read_text(encoding="utf-8"))
        return data if isinstance(data, list) else []
    except (json.JSONDecodeError, OSError):
        return []


def save_meta(items: list[dict]) -> None:
    ensure_storage()
    META_FILE.write_text(
        json.dumps(items, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )


def guess_content_type(filename: str) -> str:
    lower = filename.lower()
    if lower.endswith(".mov"):
        return "video/quicktime"
    return "video/mp4"


class TennisVideoHandler(BaseHTTPRequestHandler):
    server_version = "YeonnamTennisAnalyzer/1.0"

    def log_message(self, format: str, *args) -> None:
        print(f"[서버] {self.address_string()} - {format % args}")

    def send_json(self, status: int, payload: dict | list) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        path = parsed.path

        if path == "/" or path == "/index.html":
            self.serve_index()
            return

        if path == "/api/videos":
            self.send_json(HTTPStatus.OK, {"videos": load_meta()})
            return

        if path.startswith("/api/track/"):
            filename = path.removeprefix("/api/track/")
            self.serve_track(filename)
            return

        if path.startswith("/videos/"):
            filename = path.removeprefix("/videos/")
            self.serve_video(filename)
            return

        self.send_json(HTTPStatus.NOT_FOUND, {"error": "찾을 수 없는 주소입니다."})

    def do_POST(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path.startswith("/api/analyze/"):
            filename = parsed.path.removeprefix("/api/analyze/")
            self.handle_analyze(filename)
            return

        if parsed.path != "/api/upload":
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "찾을 수 없는 주소입니다."})
            return

        raw_name = unquote(self.headers.get("X-Filename", "tennis.mp4"))
        display_name = Path(raw_name).name.strip() or "tennis.mp4"
        ext = Path(display_name).suffix.lower()
        if ext not in ALLOWED_EXTS:
            self.send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "mp4, mov, m4v 영상 파일만 올릴 수 있어요."},
            )
            return

        content_length_raw = self.headers.get("Content-Length")
        if not content_length_raw or not content_length_raw.isdigit():
            self.send_json(
                HTTPStatus.LENGTH_REQUIRED,
                {"error": "파일 크기 정보가 없습니다."},
            )
            return

        total_size = int(content_length_raw)
        if total_size <= 0:
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "빈 파일입니다."})
            return
        if total_size > MAX_UPLOAD_BYTES:
            self.send_json(
                HTTPStatus.REQUEST_ENTITY_TOO_LARGE,
                {"error": "1단계 체험판은 10GB 이하 영상만 올릴 수 있어요."},
            )
            return

        ensure_storage()
        stored_name = f"{uuid.uuid4().hex}{ext}"
        dest_path = UPLOAD_DIR / stored_name

        remaining = total_size
        try:
            with dest_path.open("wb") as f:
                while remaining > 0:
                    chunk = self.rfile.read(min(CHUNK_SIZE, remaining))
                    if not chunk:
                        break
                    f.write(chunk)
                    remaining -= len(chunk)
        except OSError:
            if dest_path.exists():
                dest_path.unlink(missing_ok=True)
            self.send_json(
                HTTPStatus.INTERNAL_SERVER_ERROR,
                {"error": "파일 저장 중 오류가 났습니다."},
            )
            return

        if remaining > 0:
            dest_path.unlink(missing_ok=True)
            self.send_json(
                HTTPStatus.BAD_REQUEST,
                {"error": "업로드가 중간에 끊겼습니다. 다시 시도해 주세요."},
            )
            return

        item = {
            "id": stored_name,
            "name": display_name[:120],
            "size": total_size,
            "url": f"/videos/{stored_name}",
            "status": "1단계 껍데기 (AI 분석 연결 전)",
        }
        items = load_meta()
        items.insert(0, item)
        save_meta(items)

        self.send_json(HTTPStatus.CREATED, {"video": item})

    def serve_track(self, filename: str) -> None:
        if not SAFE_VIDEO_NAME.match(filename):
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "잘못된 영상 이름입니다."})
            return
        track_path = TRACKS_DIR / f"{filename}.json"
        if not track_path.exists():
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "아직 분석 결과가 없습니다."})
            return
        try:
            data = json.loads(track_path.read_text(encoding="utf-8"))
        except (OSError, json.JSONDecodeError):
            self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": "분석 결과를 읽지 못했습니다."})
            return
        self.send_json(HTTPStatus.OK, data)

    def handle_analyze(self, filename: str) -> None:
        if not SAFE_VIDEO_NAME.match(filename):
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "잘못된 영상 이름입니다."})
            return
        video_path = UPLOAD_DIR / filename
        if not video_path.exists() or not video_path.is_file():
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "영상을 찾을 수 없습니다."})
            return

        start_sec = 0.0
        duration_sec = 25.0
        cl_raw = self.headers.get("Content-Length")
        if cl_raw and cl_raw.isdigit() and int(cl_raw) > 0:
            try:
                body = json.loads(self.rfile.read(min(4096, int(cl_raw))).decode("utf-8"))
                start_sec = float(body.get("start_sec", 0.0))
                duration_sec = float(body.get("duration_sec", 25.0))
            except (ValueError, TypeError, json.JSONDecodeError):
                pass

        try:
            result = analyze_video(video_path, start_sec=start_sec, duration_sec=duration_sec)
        except Exception as exc:
            self.send_json(HTTPStatus.INTERNAL_SERVER_ERROR, {"error": f"자동 추적 실패: {exc}"})
            return

        ensure_storage()
        track_path = TRACKS_DIR / f"{filename}.json"
        track_path.write_text(json.dumps(result, ensure_ascii=False), encoding="utf-8")

        items = load_meta()
        for item in items:
            if item.get("id") == filename:
                item["status"] = f"2단계 자동 볼 추적 완료 ({result['points_count']}점)"
                break
        save_meta(items)

        self.send_json(HTTPStatus.OK, result)

    def serve_index(self) -> None:
        if not INDEX_HTML.exists():
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "index.html 파일이 없습니다."})
            return
        data = INDEX_HTML.read_bytes()
        self.send_response(HTTPStatus.OK)
        self.send_header("Content-Type", "text/html; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(data)

    def serve_video(self, filename: str) -> None:
        if not SAFE_VIDEO_NAME.match(filename):
            self.send_json(HTTPStatus.BAD_REQUEST, {"error": "잘못된 영상 이름입니다."})
            return

        video_path = UPLOAD_DIR / filename
        if not video_path.exists() or not video_path.is_file():
            self.send_json(HTTPStatus.NOT_FOUND, {"error": "영상을 찾을 수 없습니다."})
            return

        file_size = video_path.stat().st_size
        content_type = guess_content_type(filename)
        range_header = self.headers.get("Range")

        start = 0
        end = file_size - 1
        status = HTTPStatus.OK

        if range_header and range_header.startswith("bytes="):
            byte_range = range_header.removeprefix("bytes=").split(",")[0].strip()
            parts = byte_range.split("-")
            if len(parts) == 2:
                try:
                    if parts[0]:
                        start = int(parts[0])
                    if parts[1]:
                        end = int(parts[1])
                except ValueError:
                    self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    self.end_headers()
                    return
                if start >= file_size or start > end:
                    self.send_response(HTTPStatus.REQUESTED_RANGE_NOT_SATISFIABLE)
                    self.end_headers()
                    return
                end = min(end, file_size - 1)
                status = HTTPStatus.PARTIAL_CONTENT

        length = end - start + 1
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Accept-Ranges", "bytes")
        self.send_header("Content-Length", str(length))
        if status == HTTPStatus.PARTIAL_CONTENT:
            self.send_header("Content-Range", f"bytes {start}-{end}/{file_size}")
        self.end_headers()

        try:
            with video_path.open("rb") as f:
                f.seek(start)
                left = length
                while left > 0:
                    chunk = f.read(min(CHUNK_SIZE, left))
                    if not chunk:
                        break
                    self.wfile.write(chunk)
                    left -= len(chunk)
        except (BrokenPipeError, ConnectionResetError):
            pass


def main() -> None:
    ensure_storage()
    server = ThreadingHTTPServer((HOST, PORT), TennisVideoHandler)
    print("=" * 52)
    print("🎾 연남's 테니스봇 - 영상 분석기 1단계 서버 실행 중!")
    print(f"크롬에서 이 주소를 열어 주세요: http://{HOST}:{PORT}")
    print("끄려면 터미널에서 Ctrl + C 를 누르세요.")
    print("=" * 52)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n서버를 깔끔하게 껐습니다.")
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
