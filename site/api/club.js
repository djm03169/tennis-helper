import { get, put } from "@vercel/blob";
import crypto from "node:crypto";

const BLOB_PATH = "club/data.json";
const MAX_EVENTS = 100;
const MAX_NOTICES = 100;
const MAX_RSVPS = 100;
const ALLOWED_STATUSES = new Set(["참석", "미정", "불참"]);
const ALLOWED_NOTICE_TYPES = new Set(["티켓팅 오픈", "양도표", "취소표 제보"]);

function jsonResponse(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store"
    }
  });
}

function cleanText(value, maxLen) {
  if (typeof value !== "string") return "";
  return value.trim().slice(0, maxLen);
}

function isSafeHttpUrl(url) {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "https:" || parsed.protocol === "http:";
  } catch {
    return false;
  }
}

function emptyData() {
  return {
    events: [],
    notices: [],
    driveUrl: "",
    updatedAt: null
  };
}

async function readClubData() {
  try {
    const res = await get(BLOB_PATH, {
      access: "private",
      useCache: false
    });
    if (!res || res.statusCode !== 200 || !res.stream) {
      return emptyData();
    }
    const parsed = await new Response(res.stream).json();
    return {
      events: Array.isArray(parsed?.events) ? parsed.events : [],
      notices: Array.isArray(parsed?.notices) ? parsed.notices : [],
      driveUrl: typeof parsed?.driveUrl === "string" ? parsed.driveUrl : "",
      updatedAt: parsed?.updatedAt || null
    };
  } catch (err) {
    const name = err?.name || "";
    const msg = String(err?.message || "");
    if (name === "BlobNotFoundError" || msg.includes("404") || msg.toLowerCase().includes("not found")) {
      return emptyData();
    }
    throw err;
  }
}

async function writeClubData(data) {
  data.updatedAt = new Date().toISOString();
  await put(BLOB_PATH, JSON.stringify(data), {
    access: "private",
    addRandomSuffix: false,
    allowOverwrite: true,
    contentType: "application/json; charset=utf-8"
  });
  return data;
}

export async function GET() {
  try {
    const data = await readClubData();
    return jsonResponse({ ok: true, data });
  } catch (err) {
    return jsonResponse(
      { ok: false, error: "공용 저장소를 읽지 못했어요: " + String(err?.message || "unknown error") },
      500
    );
  }
}

export async function POST(request) {
  let body;
  try {
    body = await request.json();
  } catch {
    return jsonResponse({ ok: false, error: "잘못된 요청 형식이에요." }, 400);
  }

  const action = cleanText(body?.action, 40);
  if (!action) {
    return jsonResponse({ ok: false, error: "action 값이 필요해요." }, 400);
  }

  try {
    const data = await readClubData();

    if (action === "create_event") {
      const title = cleanText(body.title, 80);
      const date = cleanText(body.date, 20);
      const time = cleanText(body.time, 40);
      const place = cleanText(body.place, 80);
      const cap = cleanText(body.cap, 10);
      if (!title || !date || !time || !place) {
        return jsonResponse({ ok: false, error: "제목, 날짜, 시간, 코트 장소를 모두 입력해 주세요." }, 400);
      }
      data.events.unshift({
        id: crypto.randomUUID(),
        title,
        date,
        time,
        place,
        cap,
        rsvps: [],
        createdAt: new Date().toISOString()
      });
      if (data.events.length > MAX_EVENTS) data.events = data.events.slice(0, MAX_EVENTS);
      const saved = await writeClubData(data);
      return jsonResponse({ ok: true, data: saved });
    }

    if (action === "delete_event") {
      const id = cleanText(body.id, 60);
      data.events = data.events.filter((ev) => ev.id !== id);
      const saved = await writeClubData(data);
      return jsonResponse({ ok: true, data: saved });
    }

    if (action === "rsvp") {
      const eventId = cleanText(body.eventId, 60);
      const name = cleanText(body.name, 24);
      const status = cleanText(body.status, 10);
      if (!eventId || !name || !ALLOWED_STATUSES.has(status)) {
        return jsonResponse({ ok: false, error: "이름과 참석 상태를 정확히 입력해 주세요." }, 400);
      }
      const target = data.events.find((ev) => ev.id === eventId);
      if (!target) {
        return jsonResponse({ ok: false, error: "일정을 찾을 수 없어요. 새로고침해 주세요." }, 404);
      }
      const rsvps = Array.isArray(target.rsvps) ? target.rsvps : [];
      target.rsvps = rsvps.filter((r) => r.name !== name);
      if (target.rsvps.length < MAX_RSVPS) {
        target.rsvps.push({ name, status });
      }
      const saved = await writeClubData(data);
      return jsonResponse({ ok: true, data: saved });
    }

    if (action === "create_notice") {
      const rawType = cleanText(body.type, 20);
      const type = ALLOWED_NOTICE_TYPES.has(rawType) ? rawType : "티켓팅 오픈";
      const date = cleanText(body.date, 20);
      const author = cleanText(body.author, 24) || "익명";
      const content = cleanText(body.content, 200);
      if (!content) {
        return jsonResponse({ ok: false, error: "내용을 입력해 주세요." }, 400);
      }
      data.notices.unshift({
        id: crypto.randomUUID(),
        type,
        date,
        author,
        content,
        createdAt: new Date().toISOString()
      });
      if (data.notices.length > MAX_NOTICES) data.notices = data.notices.slice(0, MAX_NOTICES);
      const saved = await writeClubData(data);
      return jsonResponse({ ok: true, data: saved });
    }

    if (action === "delete_notice") {
      const id = cleanText(body.id, 60);
      data.notices = data.notices.filter((n) => n.id !== id);
      const saved = await writeClubData(data);
      return jsonResponse({ ok: true, data: saved });
    }

    if (action === "set_drive") {
      const driveUrl = cleanText(body.driveUrl, 400);
      if (driveUrl && !isSafeHttpUrl(driveUrl)) {
        return jsonResponse({ ok: false, error: "https:// 로 시작하는 주소만 저장할 수 있어요." }, 400);
      }
      data.driveUrl = driveUrl;
      const saved = await writeClubData(data);
      return jsonResponse({ ok: true, data: saved });
    }

    return jsonResponse({ ok: false, error: "지원하지 않는 action이에요." }, 400);
  } catch (err) {
    return jsonResponse(
      { ok: false, error: "저장 중 오류가 났어요: " + String(err?.message || "unknown error") },
      500
    );
  }
}
