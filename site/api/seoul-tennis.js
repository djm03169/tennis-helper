const SERVICE_NAME = "ListPublicReservationSport";
const SUB_CATEGORY = encodeURIComponent("테니스장");

function jsonResponse(payload, status = 200, cacheHeader = "no-store") {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheHeader
    }
  });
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

function normalizeRows(rows) {
  return rows.map((row) => ({
    svcId: row.SVCID || "",
    name: row.SVCNM || "",
    status: row.SVCSTATNM || "",
    area: row.AREANM || "",
    place: row.PLACENM || "",
    payType: row.PAYATNM || "",
    rcptStart: row.RCPTBGNDT || "",
    rcptEnd: row.RCPTENDDT || "",
    svcStart: row.SVCOPNBGNDT || "",
    svcEnd: row.SVCOPNENDDT || "",
    url: isSafeHttpUrl(row.SVCURL) ? row.SVCURL : "https://yeyak.seoul.go.kr/"
  }));
}

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const requestedMode = searchParams.get("mode");
  const envKey = (process.env.SEOUL_OPENAPI_KEY || "").trim();

  if (requestedMode !== "sample" && !envKey) {
    return jsonResponse({
      ok: true,
      configured: false,
      mode: "not_configured",
      message: "서울 열린데이터광장 무료 인증키(SEOUL_OPENAPI_KEY)가 아직 등록되지 않았어요. 아래 '샘플 5건 미리보기' 버튼으로 먼저 공식 연결을 체험해 볼 수 있어!",
      items: [],
      totalCount: 0
    });
  }

  const useSample = requestedMode === "sample" || !envKey;
  const apiKey = useSample ? "sample" : envKey;
  const endIndex = useSample ? 5 : 1000;
  const apiUrl = `http://openAPI.seoul.go.kr:8088/${encodeURIComponent(apiKey)}/json/${SERVICE_NAME}/1/${endIndex}/${SUB_CATEGORY}`;

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 9000);
    const res = await fetch(apiUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (!res.ok) {
      return jsonResponse(
        { ok: false, configured: !useSample, mode: useSample ? "sample" : "live", error: `서울시 API 응답 오류 (HTTP ${res.status})` },
        502
      );
    }

    const raw = await res.json();
    const block = raw?.[SERVICE_NAME];
    if (!block) {
      const resultMsg = raw?.RESULT?.MESSAGE || "데이터를 찾지 못했어요.";
      const resultCode = raw?.RESULT?.CODE || "";
      return jsonResponse({
        ok: true,
        configured: !useSample,
        mode: useSample ? "sample" : "live",
        message: resultCode ? `[${resultCode}] ${resultMsg}` : resultMsg,
        items: [],
        totalCount: 0
      });
    }

    const rows = Array.isArray(block.row) ? block.row : [];
    const items = normalizeRows(rows);
    const totalCount = Number(block.list_total_count || items.length);

    return jsonResponse(
      {
        ok: true,
        configured: !useSample,
        mode: useSample ? "sample" : "live",
        totalCount,
        fetchedAt: new Date().toISOString(),
        items
      },
      200,
      "public, s-maxage=60, stale-while-revalidate=120"
    );
  } catch (err) {
    return jsonResponse(
      { ok: false, configured: !useSample, mode: useSample ? "sample" : "live", error: "서울시 API에 연결하지 못했어요: " + String(err?.message || "timeout") },
      502
    );
  }
}
