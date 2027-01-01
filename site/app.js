const SITES = [
      { name: "1. 매헌시민의숲 (네이버예약)", url: "https://booking.naver.com/booking/10/bizes/210031" },
      { name: "2. 용산어린이정원", url: "https://yongsanparkstory.kr/sports_field_reserve?pg_gubun=main&no=6" },
      { name: "3. 서울시 공공서비스예약", url: "https://yeyak.seoul.go.kr/web/search/selectPageListDetailSearchImg.do?code=T100&dCode=T108" },
      { name: "4. 손기정체육공원 테니스장", url: "https://www.e-junggu.or.kr/fmcs/314" },
      { name: "5. 올림픽공원 실내 테니스장", url: "https://www.ksponco.or.kr/online/tennis/resrvtn_aplictn.do" },
      { name: "6. 서울시립대 실내", url: "https://wise.uos.ac.kr/wellness" },
      { name: "7. 신반포스포츠센터", url: "https://sinbanposc.co.kr/ko" }
    ];

    // 코트 목록·직통 링크는 courts-data.js, 링크 선택·상태 계산은 court-logic.js에 있음
    const COURTS = window.COURTS;
    const Logic = window.CourtLogic;

    const KEYS = {
      events: "yeonnam_tennis_events_v1",
      notices: "yeonnam_tennis_notices_v1",
      matches: "yeonnam_tennis_matches_v1",
      drive: "yeonnam_tennis_drive_v1",
      manualStatus: "yeonnam_tennis_manual_status_v1"
    };

    const state = {
      tier: "all",
      env: "all",
      surface: "all",
      date: Logic.ymdOf(new Date()),
      time: "all",
      live: null // 서울시 공식 API 결과 { fetchedAt, items }
    };

    function isSafeUrl(url) {
      if (!url) return false;
      try {
        const parsed = new URL(url);
        return parsed.protocol === "https:" || parsed.protocol === "http:";
      } catch (e) {
        return false;
      }
    }

    function readJson(key, fallback) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) {
        return fallback;
      }
    }

    function writeJson(key, value) {
      try {
        localStorage.setItem(key, JSON.stringify(value));
      } catch (e) {}
    }

    const clubState = {
      events: [],
      notices: [],
      driveUrl: "",
      loaded: false,
      busy: false
    };

    const seoulState = {
      items: [],
      statusFilter: "all",
      keyword: "",
      loadedOnce: false
    };

    function setSyncStatus(text, isError) {
      const el = document.getElementById("clubSyncStatus");
      if (!el) return;
      el.textContent = text;
      el.style.color = isError ? "#b42318" : "var(--court)";
    }

    async function loadClubData() {
      setSyncStatus("불러오는 중...", false);
      try {
        const res = await fetch("/api/club", { cache: "no-store" });
        const json = await res.json();
        if (!res.ok || !json.ok) throw new Error(json.error || "불러오기 실패");
        clubState.events = json.data.events || [];
        clubState.notices = json.data.notices || [];
        clubState.driveUrl = json.data.driveUrl || "";
        clubState.loaded = true;
        renderEvents();
        renderNotices();
        syncDriveUi();
        const t = json.data.updatedAt ? new Date(json.data.updatedAt).toLocaleTimeString("ko-KR") : "방금";
        setSyncStatus("공용 저장소 연결됨 (" + t + ")", false);
      } catch (err) {
        setSyncStatus("연결 오류: 새로고침해 줘", true);
      }
    }

    async function postClubAction(payload) {
      setSyncStatus("저장 중...", false);
      try {
        const res = await fetch("/api/club", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(payload)
        });
        const json = await res.json();
        if (!res.ok || !json.ok) {
          throw new Error(json.error || "저장에 실패했어.");
        }
        clubState.events = json.data.events || [];
        clubState.notices = json.data.notices || [];
        clubState.driveUrl = json.data.driveUrl || "";
        renderEvents();
        renderNotices();
        syncDriveUi();
        setSyncStatus("저장 완료! (" + new Date().toLocaleTimeString("ko-KR") + ")", false);
        return true;
      } catch (err) {
        setSyncStatus("저장 실패", true);
        alert(err.message || "공용 저장소에 저장하지 못했어.");
        return false;
      }
    }

    // ---- Tabs ----
    function setupTabs() {
      const buttons = document.querySelectorAll(".tab-btn");
      const panels = document.querySelectorAll(".tab-panel");
      buttons.forEach((btn) => {
        btn.addEventListener("click", () => {
          buttons.forEach((b) => b.classList.remove("active"));
          panels.forEach((p) => p.classList.remove("active"));
          btn.classList.add("active");
          document.getElementById("tab-" + btn.dataset.tab).classList.add("active");
          if (btn.dataset.tab === "map") renderMapList(document.getElementById("mapSearchInput").value);
          if (btn.dataset.tab === "api" && !seoulState.loadedOnce) {
            loadSeoulStatus(false);
          }
        });
      });
    }

    // ---- Weather (Open-Meteo, free & no API key) ----
    function weatherText(code) {
      if (code === 0) return "맑음";
      if (code <= 3) return "구름 조금/흐림";
      if (code === 45 || code === 48) return "안개";
      if (code >= 51 && code <= 67) return "비/이슬비";
      if (code >= 71 && code <= 77) return "눈";
      if (code >= 80 && code <= 82) return "소나기";
      if (code >= 95) return "뇌우";
      return "날씨 정보";
    }

    async function loadWeather() {
      const tempEl = document.getElementById("weatherTemp");
      const descEl = document.getElementById("weatherDesc");
      const hoursEl = document.getElementById("weatherHours");
      tempEl.textContent = "불러오는 중...";
      descEl.textContent = "서울 날씨 확인 중";
      hoursEl.textContent = "";

      const url = "https://api.open-meteo.com/v1/forecast?latitude=37.5665&longitude=126.9780&current=temperature_2m,precipitation,weather_code,wind_speed_10m&hourly=temperature_2m,precipitation_probability&timezone=Asia%2FSeoul&forecast_days=1";

      try {
        const res = await fetch(url);
        if (!res.ok) throw new Error("weather error");
        const data = await res.json();
        const cur = data.current;
        tempEl.textContent = Math.round(cur.temperature_2m) + "°C";
        descEl.textContent = weatherText(cur.weather_code) + " · 강수 " + cur.precipitation + "mm · 바람 " + cur.wind_speed_10m + "km/h";

        const nowHour = new Date().getHours();
        const times = data.hourly.time || [];
        const temps = data.hourly.temperature_2m || [];
        const probs = data.hourly.precipitation_probability || [];
        let shown = 0;
        for (let i = 0; i < times.length && shown < 4; i++) {
          const h = parseInt(times[i].slice(11, 13), 10);
          if (h >= nowHour) {
            const chip = document.createElement("div");
            chip.className = "hour-chip";
            const strong = document.createElement("strong");
            strong.textContent = h + "시";
            const info = document.createElement("span");
            info.textContent = Math.round(temps[i]) + "° / 비" + probs[i] + "%";
            chip.appendChild(strong);
            chip.appendChild(info);
            hoursEl.appendChild(chip);
            shown++;
          }
        }
      } catch (e) {
        tempEl.textContent = "연결 확인 필요";
        descEl.textContent = "인터넷이 꺼져 있으면 오른쪽 기상청 링크를 눌러 줘!";
      }
    }

    // ---- Quick Sites & Courts ----
    function renderQuickSites() {
      const container = document.getElementById("quickSites");
      SITES.forEach((site) => {
        const a = document.createElement("a");
        a.className = "site-link";
        a.href = site.url;
        a.target = "_blank";
        a.rel = "noopener noreferrer";
        const span = document.createElement("span");
        span.textContent = site.name;
        const arrow = document.createElement("span");
        arrow.textContent = "↗";
        a.appendChild(span);
        a.appendChild(arrow);
        container.appendChild(a);
      });
    }

    function surfClass(surface) {
      if (surface === "하드") return "surf-hard";
      if (surface === "인조잔디") return "surf-turf";
      if (surface === "클레이") return "surf-clay";
      if (surface === "카펫잔디") return "surf-carpet";
      return "surf-mix";
    }

    const STATUS_STYLE = { "접수중": "open", "예약마감": "closed", "오픈예정": "soon", "일시중지": "closed", "확인필요": "unknown" };
    const STATUS_TEXT = { "확인필요": "확인 필요" };

    function el(tag, className, text) {
      const node = document.createElement(tag);
      if (className) node.className = className;
      if (text !== undefined) node.textContent = text;
      return node;
    }

    function newTabLink(className, href, text) {
      const a = el("a", className, text);
      a.href = href;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      return a;
    }

    function dateLabel(ymd) {
      const parts = ymd.split("-").map(Number);
      return parts[1] + "/" + parts[2] + "(" + "일월화수목금토"[Logic.dowOf(ymd)] + ")";
    }

    // 직접 갱신한 상태는 코트 + 월 + 평일/주말 단위로 저장
    function manualKey(court) {
      return court.id + "|" + state.date.slice(0, 7) + "|" + Logic.dayTypeOf(state.date);
    }

    function setManualStatus(court, status) {
      const all = readJson(KEYS.manualStatus, {});
      if (status) all[manualKey(court)] = { status, at: new Date().toISOString() };
      else delete all[manualKey(court)];
      writeJson(KEYS.manualStatus, all);
      renderCourts();
    }

    function linkCaption(link, court) {
      const dayText = Logic.dayTypeOf(state.date) === "weekend" ? "주말·공휴일" : "평일";
      if (link.kind === "manual") return dateLabel(state.date) + " " + dayText + " 예약 (직접 입력한 링크) ↗";
      if (link.kind === "exact") {
        const first = link.services[0].label;
        return dateLabel(state.date) + " " + dayText + (first === "예약" ? "" : " " + first) + " 예약하기 ↗";
      }
      if (link.kind === "other") return "다른 기간 공고 페이지 열기 ↗";
      return court.siteLabel || "예약 사이트 열기 ↗";
    }

    function linkNotice(link) {
      const day = dateLabel(state.date);
      if (link.kind === "other") return day + " 공고 주소는 아직 몰라. 버튼은 " + link.other.period.map((d) => d.slice(2).replace(/-/g, ".")).join("~") + " 공고로 연결돼.";
      if (link.kind === "site") return day + " 직통 링크가 아직 없어. courts-data.js 맨 위에 붙여넣으면 바로 연결돼.";
      return "";
    }

    function renderCourts() {
      const list = document.getElementById("courtList");
      const expanded = new Set([...list.querySelectorAll("details[open]")].map((d) => d.dataset.key));
      list.textContent = "";

      const filtered = COURTS.filter((c) => {
        if (state.tier !== "all" && String(c.tier) !== state.tier) return false;
        if (state.env !== "all" && c.env !== state.env) return false;
        if (state.surface !== "all" && !c.surfaces.includes(state.surface)) return false;
        return true;
      }).sort((a, b) => a.tier - b.tier || Logic.distanceKm(a) - Logic.distanceKm(b));

      if (filtered.length === 0) {
        list.appendChild(el("p", "empty-msg", "선택한 조건에 맞는 코트가 없어. 필터를 '전체'로 눌러 봐!"));
        return;
      }

      const manualAll = readJson(KEYS.manualStatus, {});
      const now = new Date();

      filtered.forEach((court) => {
        const link = Logic.resolveLink(court, state.date, state.time, state.live);
        const status = Logic.getStatus(court, state.date, link, state.live, manualAll[manualKey(court)], now);

        const card = el("div", "court-item court-clickable");
        card.addEventListener("click", (e) => {
          if (e.target.closest("a, button, select, summary, details, label")) return;
          window.open(link.url, "_blank", "noopener");
        });

        const top = el("div");
        const head = el("div", "court-top");
        head.appendChild(el("p", "court-name", court.name));
        const badge = el("span", "status-badge status-" + STATUS_STYLE[status.status] + (status.guess ? " status-guess" : ""),
          (STATUS_TEXT[status.status] || status.status) + (status.guess ? " (추정)" : ""));
        head.appendChild(badge);

        const tags = el("div", "tag-row");
        tags.appendChild(el("span", "pill tier-" + court.tier, court.tier + "순위"));
        tags.appendChild(el("span", "pill " + (court.env === "실내" ? "env-in" : "env-out"), court.env));
        court.surfaces.forEach((sf) => tags.appendChild(el("span", "pill " + surfClass(sf), sf)));

        top.appendChild(head);
        top.appendChild(tags);
        top.appendChild(el("p", "status-detail", status.detail));
        top.appendChild(el("p", "court-note", court.district + " · 직선 약 " + Logic.distanceKm(court) + "km · " + court.note));
        const notice = linkNotice(link);
        if (notice) top.appendChild(el("p", "link-notice", notice));

        const bottom = el("div", "court-actions");
        const btnRow = el("div", "court-btn-row");
        const go = newTabLink("court-go", link.url, linkCaption(link, court));
        if (link.kind === "exact") go.title = link.services[0].name;
        btnRow.appendChild(go);
        btnRow.appendChild(newTabLink("btn-secondary court-map", getNaverMapUrl(court), "지도 ↗"));
        bottom.appendChild(btnRow);

        if (link.services.length > 1) {
          const box = el("details", "court-options");
          box.dataset.key = court.id;
          box.open = expanded.has(court.id);
          box.appendChild(el("summary", "", "코트·시간별 바로가기 " + link.services.length + "개"));
          const chips = el("div", "option-row");
          link.services.forEach((s) => {
            const chip = newTabLink("option-chip option-" + STATUS_STYLE[s.status], s.url, s.label);
            chip.title = s.name + " · " + s.status;
            if (s.status !== "접수중") chip.appendChild(el("small", "", " " + (STATUS_TEXT[s.status] || s.status)));
            chips.appendChild(chip);
          });
          box.appendChild(chips);
          bottom.appendChild(box);
        }

        if (status.source !== "live") {
          const label = el("label", "manual-status", "상태 직접 갱신 ");
          const select = el("select");
          const saved = manualAll[manualKey(court)];
          [["", saved ? "자동으로 되돌리기" : "선택"], ["접수중", "접수중"], ["예약마감", "예약마감"], ["오픈예정", "오픈예정"]].forEach(([value, text]) => {
            const opt = el("option", "", text);
            opt.value = value;
            select.appendChild(opt);
          });
          select.value = saved ? saved.status : "";
          select.addEventListener("change", () => setManualStatus(court, select.value));
          label.appendChild(select);
          bottom.appendChild(label);
        }

        card.appendChild(top);
        card.appendChild(bottom);
        list.appendChild(card);
      });
    }

    // ---- 예약 날짜 선택 & 공식 상태 불러오기 ----
    async function refreshCourtStatus() {
      const msg = document.getElementById("courtSyncStatus");
      const btn = document.getElementById("refreshCourtBtn");
      btn.disabled = true;
      msg.textContent = "서울시 공식 상태 확인 중...";
      try {
        const res = await fetch("/api/seoul-tennis");
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "API 오류");
        if (data.mode === "live" && data.items.length) {
          state.live = { fetchedAt: data.fetchedAt, items: data.items };
          msg.textContent = "서울시 공식 상태 연동 중 · " + new Date(data.fetchedAt).toLocaleTimeString("ko-KR") + " 확인";
        } else if (data.mode === "not_configured") {
          msg.textContent = "공식 API 인증키 등록 전 · 저장된 확인 기록과 오픈 일정으로 표시 중";
        } else {
          msg.textContent = "공식 API 응답에 코트가 없어 저장된 기록으로 표시 중";
        }
      } catch (err) {
        msg.textContent = state.live ? "새로고침 실패 · 마지막으로 받은 상태를 표시 중" : "공식 상태 연결 실패 · 저장된 확인 기록과 오픈 일정으로 표시 중";
      }
      btn.disabled = false;
      renderCourts();
    }

    function setupCourtDate() {
      const input = document.getElementById("courtDate");
      const typeEl = document.getElementById("courtDayType");
      const today = Logic.ymdOf(new Date());
      input.min = today;
      input.value = state.date;
      const syncType = () => {
        const weekend = Logic.dayTypeOf(state.date) === "weekend";
        typeEl.textContent = (Logic.isHoliday(state.date) ? "공휴일" : weekend ? "주말" : "평일") + " 링크로 연결";
      };
      input.addEventListener("change", () => {
        if (!input.value || input.value < today) input.value = today;
        state.date = input.value;
        syncType();
        renderCourts();
      });
      syncType();
      document.getElementById("refreshCourtBtn").addEventListener("click", refreshCourtStatus);
      setInterval(() => { if (!document.hidden && state.live) refreshCourtStatus(); }, 5 * 60 * 1000);
    }

    function bindFilterGroup(containerId, key, attr) {
      const container = document.getElementById(containerId);
      const btns = container.querySelectorAll(".filter-btn");
      btns.forEach((btn) => {
        btn.addEventListener("click", () => {
          btns.forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          state[key] = btn.dataset[attr];
          renderCourts();
        });
      });
    }

    // ---- Events & RSVP (Shared DB) ----
    function renderEvents() {
      const events = clubState.events;
      const container = document.getElementById("eventList");
      container.textContent = "";

      if (events.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-msg";
        empty.textContent = "아직 등록된 일정이 없어. 위에서 첫 모임 일정을 만들어 봐!";
        container.appendChild(empty);
        return;
      }

      events.forEach((ev) => {
        const card = document.createElement("div");
        card.className = "item-card";

        const head = document.createElement("div");
        head.className = "item-head";

        const left = document.createElement("div");
        const title = document.createElement("p");
        title.className = "item-title";
        title.textContent = ev.title;

        const meta = document.createElement("div");
        meta.className = "item-meta";
        const capText = ev.cap ? " · 정원 " + ev.cap + "명" : "";
        meta.textContent = ev.date + " · " + ev.time + " · " + ev.place + capText;
        left.appendChild(title);
        left.appendChild(meta);

        const delBtn = document.createElement("button");
        delBtn.className = "btn-danger";
        delBtn.type = "button";
        delBtn.textContent = "삭제";
        delBtn.addEventListener("click", async () => {
          delBtn.disabled = true;
          await postClubAction({ action: "delete_event", id: ev.id });
        });

        head.appendChild(left);
        head.appendChild(delBtn);

        const rsvps = ev.rsvps || [];
        const goList = rsvps.filter((r) => r.status === "참석");
        const maybeList = rsvps.filter((r) => r.status === "미정");
        const noList = rsvps.filter((r) => r.status === "불참");

        const countLine = document.createElement("div");
        countLine.style.fontSize = "13px";
        countLine.style.fontWeight = "700";
        countLine.style.marginTop = "8px";
        countLine.textContent = "참석 " + goList.length + "명 · 미정 " + maybeList.length + "명 · 불참 " + noList.length + "명";

        const chips = document.createElement("div");
        chips.className = "chip-list";
        rsvps.forEach((r) => {
          const c = document.createElement("span");
          c.className = "name-chip" + (r.status === "미정" ? " maybe" : r.status === "불참" ? " no" : "");
          c.textContent = r.name + " (" + r.status + ")";
          chips.appendChild(c);
        });

        const row = document.createElement("div");
        row.className = "rsvp-row";
        const nameInput = document.createElement("input");
        nameInput.type = "text";
        nameInput.placeholder = "이름 입력";
        row.appendChild(nameInput);

        ["참석", "미정", "불참"].forEach((status) => {
          const b = document.createElement("button");
          b.type = "button";
          b.className = status === "참석" ? "btn-primary" : "btn-secondary";
          b.style.padding = "7px 12px";
          b.textContent = status;
          b.addEventListener("click", async () => {
            const name = nameInput.value.trim();
            if (!name) {
              nameInput.focus();
              return;
            }
            b.disabled = true;
            await postClubAction({ action: "rsvp", eventId: ev.id, name, status });
          });
          row.appendChild(b);
        });

        card.appendChild(head);
        card.appendChild(countLine);
        card.appendChild(chips);
        card.appendChild(row);
        container.appendChild(card);
      });
    }

    function setupEventForm() {
      document.getElementById("eventForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const ok = await postClubAction({
          action: "create_event",
          title: document.getElementById("evTitle").value.trim(),
          date: document.getElementById("evDate").value,
          time: document.getElementById("evTime").value.trim(),
          place: document.getElementById("evPlace").value.trim(),
          cap: document.getElementById("evCap").value.trim()
        });
        if (ok) e.target.reset();
      });
    }

    // ---- Notices (ticketing/transfer, Shared DB) ----
    function renderNotices() {
      const notices = clubState.notices;
      const container = document.getElementById("noticeList");
      container.textContent = "";

      if (notices.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-msg";
        empty.textContent = "아직 올라온 티켓팅·양도표 메모가 없어.";
        container.appendChild(empty);
        return;
      }

      notices.forEach((n) => {
        const card = document.createElement("div");
        card.className = "item-card";

        const head = document.createElement("div");
        head.className = "item-head";

        const left = document.createElement("div");
        const pill = document.createElement("span");
        pill.className = "pill " + (n.type === "양도표" ? "surf-clay" : n.type === "취소표 제보" ? "env-in" : "tier-1");
        pill.textContent = n.type;

        const text = document.createElement("p");
        text.style.margin = "6px 0 2px";
        text.style.fontWeight = "700";
        text.textContent = n.content;

        const meta = document.createElement("div");
        meta.className = "item-meta";
        meta.textContent = (n.date ? n.date + " · " : "") + (n.author || "익명");

        left.appendChild(pill);
        left.appendChild(text);
        left.appendChild(meta);

        const delBtn = document.createElement("button");
        delBtn.className = "btn-danger";
        delBtn.type = "button";
        delBtn.textContent = "삭제";
        delBtn.addEventListener("click", async () => {
          delBtn.disabled = true;
          await postClubAction({ action: "delete_notice", id: n.id });
        });

        head.appendChild(left);
        head.appendChild(delBtn);
        card.appendChild(head);
        container.appendChild(card);
      });
    }

    function setupNoticeForm() {
      document.getElementById("noticeForm").addEventListener("submit", async (e) => {
        e.preventDefault();
        const ok = await postClubAction({
          action: "create_notice",
          type: document.getElementById("ntType").value,
          date: document.getElementById("ntDate").value,
          author: document.getElementById("ntAuthor").value.trim(),
          content: document.getElementById("ntContent").value.trim()
        });
        if (ok) e.target.reset();
      });
    }

    // ---- Match Log ----
    function renderMatches() {
      const list = readJson(KEYS.matches, []);
      const statsEl = document.getElementById("matchStats");
      const container = document.getElementById("matchList");
      statsEl.textContent = "";
      container.textContent = "";

      const wins = list.filter((m) => m.result === "승").length;
      const losses = list.filter((m) => m.result === "패").length;
      const others = list.length - wins - losses;

      ["전체 " + list.length + "경기", "승 " + wins, "패 " + losses, "연습·무 " + others].forEach((txt) => {
        const box = document.createElement("div");
        box.className = "stat-box";
        box.textContent = txt;
        statsEl.appendChild(box);
      });

      if (list.length === 0) {
        const empty = document.createElement("p");
        empty.className = "empty-msg";
        empty.textContent = "아직 기록한 전적이 없어. 첫 경기 스코어와 복기를 남겨 보자!";
        container.appendChild(empty);
        return;
      }

      list.forEach((m, idx) => {
        const card = document.createElement("div");
        card.className = "item-card";

        const head = document.createElement("div");
        head.className = "item-head";

        const left = document.createElement("div");
        const title = document.createElement("p");
        title.className = "item-title";
        title.textContent = "[" + m.result + "] " + m.score + " · " + m.court;

        const meta = document.createElement("div");
        meta.className = "item-meta";
        meta.textContent = m.date + (m.opponent ? " · " + m.opponent : "");

        left.appendChild(title);
        left.appendChild(meta);

        const delBtn = document.createElement("button");
        delBtn.className = "btn-danger";
        delBtn.type = "button";
        delBtn.textContent = "삭제";
        delBtn.addEventListener("click", () => {
          const all = readJson(KEYS.matches, []);
          all.splice(idx, 1);
          writeJson(KEYS.matches, all);
          renderMatches();
        });

        head.appendChild(left);
        head.appendChild(delBtn);
        card.appendChild(head);

        if (m.note) {
          const noteP = document.createElement("p");
          noteP.style.margin = "8px 0 0";
          noteP.style.fontSize = "13px";
          noteP.textContent = m.note;
          card.appendChild(noteP);
        }

        if (isSafeUrl(m.video)) {
          const a = document.createElement("a");
          a.className = "text-link";
          a.style.display = "inline-block";
          a.style.marginTop = "8px";
          a.style.fontSize = "13px";
          a.href = m.video;
          a.target = "_blank";
          a.rel = "noopener noreferrer";
          a.textContent = "경기 영상 보러가기 ↗";
          card.appendChild(a);
        }

        container.appendChild(card);
      });
    }

    function setupMatchForm() {
      document.getElementById("matchForm").addEventListener("submit", (e) => {
        e.preventDefault();
        const videoUrl = document.getElementById("mVideo").value.trim();
        if (videoUrl && !isSafeUrl(videoUrl)) {
          alert("영상 링크는 https:// 로 시작하는 주소만 넣어 줘!");
          return;
        }
        const list = readJson(KEYS.matches, []);
        list.unshift({
          date: document.getElementById("mDate").value,
          court: document.getElementById("mCourt").value.trim(),
          opponent: document.getElementById("mOpponent").value.trim(),
          score: document.getElementById("mScore").value.trim(),
          result: document.getElementById("mResult").value,
          video: videoUrl,
          note: document.getElementById("mNote").value.trim()
        });
        writeJson(KEYS.matches, list);
        e.target.reset();
        renderMatches();
      });
    }

    // ---- Video Drive (Shared DB) ----
    function syncDriveUi() {
      const input = document.getElementById("driveUrlInput");
      const openLink = document.getElementById("openDriveLink");
      if (!input || !openLink) return;
      const url = clubState.driveUrl || "";
      if (document.activeElement !== input) {
        input.value = url;
      }
      if (isSafeUrl(url)) {
        openLink.href = url;
        openLink.style.display = "inline-block";
      } else {
        openLink.style.display = "none";
      }
    }

    function setupDrive() {
      const input = document.getElementById("driveUrlInput");
      const saveBtn = document.getElementById("saveDriveBtn");
      const status = document.getElementById("driveStatus");

      syncDriveUi();

      saveBtn.addEventListener("click", async () => {
        const url = input.value.trim();
        if (url && !isSafeUrl(url)) {
          status.textContent = "https:// 로 시작하는 주소를 넣어 줘!";
          return;
        }
        saveBtn.disabled = true;
        const ok = await postClubAction({ action: "set_drive", driveUrl: url });
        saveBtn.disabled = false;
        if (ok) {
          status.textContent = url ? "공용 저장소에 저장했어! 모든 클럽원에게 바로 보여." : "주소를 비웠어.";
        }
      });
    }

    // ---- Seoul Open API Status Board ----
    function seoulBadgeClass(status) {
      if (status.includes("접수중") || status.includes("예약")) return "tier-1";
      if (status.includes("마감") || status.includes("종료")) return "surf-clay";
      return "tier-2";
    }

    function renderSeoulCourts() {
      const list = document.getElementById("seoulCourtList");
      list.textContent = "";
      const q = seoulState.keyword.trim().toLowerCase();

      const filtered = seoulState.items.filter((item) => {
        if (seoulState.statusFilter !== "all" && !item.status.includes(seoulState.statusFilter)) {
          return false;
        }
        if (q) {
          const hay = (item.name + " " + item.area + " " + item.place).toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      });

      if (seoulState.items.length === 0) {
        return;
      }

      if (filtered.length === 0) {
        const p = document.createElement("p");
        p.className = "empty-msg";
        p.textContent = "조건에 맞는 테니스장이 없어. 필터나 검색어를 지워 봐!";
        list.appendChild(p);
        return;
      }

      filtered.forEach((item) => {
        const card = document.createElement("div");
        card.className = "court-item";

        const top = document.createElement("div");
        const head = document.createElement("div");
        head.className = "court-top";

        const title = document.createElement("p");
        title.className = "court-name";
        title.textContent = item.name || item.place;

        const badge = document.createElement("span");
        badge.className = "pill " + seoulBadgeClass(item.status || "");
        badge.textContent = item.status || "상태 확인";

        head.appendChild(title);
        head.appendChild(badge);

        const tags = document.createElement("div");
        tags.className = "tag-row";
        if (item.area) {
          const areaPill = document.createElement("span");
          areaPill.className = "pill env-out";
          areaPill.textContent = item.area;
          tags.appendChild(areaPill);
        }
        if (item.payType) {
          const payPill = document.createElement("span");
          payPill.className = "pill surf-mix";
          payPill.textContent = item.payType;
          tags.appendChild(payPill);
        }

        const note = document.createElement("p");
        note.className = "court-note";
        note.textContent = item.place ? "장소: " + item.place : "";

        top.appendChild(head);
        top.appendChild(tags);
        if (item.place) top.appendChild(note);

        const link = document.createElement("a");
        link.className = "court-go";
        link.href = item.url;
        link.target = "_blank";
        link.rel = "noopener noreferrer";
        link.textContent = "서울시 예약 페이지 열기 ↗";

        card.appendChild(top);
        card.appendChild(link);
        list.appendChild(card);
      });
    }

    async function loadSeoulStatus(useSample) {
      seoulState.loadedOnce = true;
      const msgEl = document.getElementById("seoulStatusMsg");
      const setupBox = document.getElementById("seoulSetupBox");
      const filterBar = document.getElementById("seoulStatusFilters");
      msgEl.textContent = "서울시 공식 API에서 불러오는 중...";
      setupBox.style.display = "none";

      try {
        const endpoint = useSample ? "/api/seoul-tennis?mode=sample" : "/api/seoul-tennis";
        const res = await fetch(endpoint);
        const data = await res.json();
        if (!res.ok || !data.ok) {
          msgEl.textContent = "불러오기 실패: " + (data.error || "API 오류");
          return;
        }

        if (data.mode === "not_configured") {
          msgEl.textContent = "인증키 등록 전 (아래 샘플 버튼으로 미리보기 가능!)";
          setupBox.style.display = "block";
          filterBar.style.display = "none";
          seoulState.items = [];
          renderSeoulCourts();
          return;
        }

        seoulState.items = data.items || [];
        if (data.mode === "sample") {
          setupBox.style.display = "block";
          msgEl.textContent = "샘플 미리보기 " + seoulState.items.length + "건 표시 중 (전체 " + (data.totalCount || 0) + "건 중)";
        } else {
          msgEl.textContent = "실시간 연동 완료! 총 " + seoulState.items.length + "건";
        }
        filterBar.style.display = seoulState.items.length > 0 ? "flex" : "none";
        renderSeoulCourts();
      } catch (err) {
        msgEl.textContent = "서울시 공식 API 연결 실패 (잠시 후 다시 눌러 줘)";
      }
    }

    function setupSeoulTab() {
      document.getElementById("seoulLoadBtn").addEventListener("click", () => loadSeoulStatus(false));
      document.getElementById("seoulSampleBtn").addEventListener("click", () => loadSeoulStatus(true));

      const filterBtns = document.querySelectorAll("#seoulStatusFilters .filter-btn");
      filterBtns.forEach((btn) => {
        btn.addEventListener("click", () => {
          filterBtns.forEach((b) => b.classList.remove("active"));
          btn.classList.add("active");
          seoulState.statusFilter = btn.dataset.sstatus;
          renderSeoulCourts();
        });
      });

      document.getElementById("seoulSearchInput").addEventListener("input", (e) => {
        seoulState.keyword = e.target.value;
        renderSeoulCourts();
      });
    }

    function getNaverMapUrl(court) {
      const cleaned = court.name.replace(/\(.*?\)/g, "").trim();
      const query = court.mapQuery ? court.mapQuery : cleaned.includes("테니스") ? "서울 " + cleaned : "서울 " + cleaned + " 테니스장";
      return "https://map.naver.com/p/search/" + encodeURIComponent(query);
    }

    function renderMapList(keyword) {
      const container = document.getElementById("mapCourtList");
      container.textContent = "";
      const q = (keyword || "").trim().toLowerCase();

      const items = COURTS.filter((c) => {
        if (!q) return true;
        return c.name.toLowerCase().includes(q) || (c.district + " " + c.note).toLowerCase().includes(q);
      });

      if (items.length === 0) {
        const p = document.createElement("p");
        p.className = "empty-msg";
        p.textContent = "찾는 코트가 없어. 다른 이름으로 검색해 봐!";
        container.appendChild(p);
        return;
      }

      items.forEach((court) => {
        const card = document.createElement("div");
        card.className = "court-item";

        const top = document.createElement("div");
        const head = document.createElement("div");
        head.className = "court-top";

        const title = document.createElement("p");
        title.className = "court-name";
        title.textContent = court.name;

        const tierPill = document.createElement("span");
        tierPill.className = "pill tier-" + court.tier;
        tierPill.textContent = court.tier + "순위";

        head.appendChild(title);
        head.appendChild(tierPill);

        const tags = document.createElement("div");
        tags.className = "tag-row";
        const envPill = document.createElement("span");
        envPill.className = "pill " + (court.env === "실내" ? "env-in" : "env-out");
        envPill.textContent = court.env;
        tags.appendChild(envPill);
        court.surfaces.forEach((sf) => {
          const sfPill = document.createElement("span");
          sfPill.className = "pill " + surfClass(sf);
          sfPill.textContent = sf;
          tags.appendChild(sfPill);
        });

        const note = document.createElement("p");
        note.className = "court-note";
        note.textContent = court.district + " · " + court.note;

        top.appendChild(head);
        top.appendChild(tags);
        top.appendChild(note);

        const btnRow = document.createElement("div");
        btnRow.style.display = "flex";
        btnRow.style.gap = "8px";

        const mapGo = document.createElement("a");
        mapGo.className = "court-go";
        mapGo.style.flex = "1";
        mapGo.style.background = "#03c75a";
        mapGo.href = getNaverMapUrl(court);
        mapGo.target = "_blank";
        mapGo.rel = "noopener noreferrer";
        mapGo.textContent = "네이버 지도에서 보기 ↗";

        const rsvGo = document.createElement("a");
        rsvGo.className = "btn-secondary";
        rsvGo.style.textDecoration = "none";
        rsvGo.style.display = "inline-flex";
        rsvGo.style.alignItems = "center";
        rsvGo.href = Logic.resolveLink(court, state.date, state.time, state.live).url;
        rsvGo.target = "_blank";
        rsvGo.rel = "noopener noreferrer";
        rsvGo.textContent = "예약 ↗";

        btnRow.appendChild(mapGo);
        btnRow.appendChild(rsvGo);

        card.appendChild(top);
        card.appendChild(btnRow);
        container.appendChild(card);
      });
    }

    function setupMapTab() {
      const input = document.getElementById("mapSearchInput");
      input.addEventListener("input", () => renderMapList(input.value));
      renderMapList("");
    }

    function getHostFromUrl(url) {
      try {
        return new URL(url).hostname;
      } catch (e) {
        return "";
      }
    }

    function renderServerTimes() {
      const container = document.getElementById("serverTimeList");
      container.textContent = "";
      SITES.forEach((site) => {
        const host = getHostFromUrl(site.url);
        const card = document.createElement("div");
        card.className = "court-item";

        const top = document.createElement("div");
        const title = document.createElement("p");
        title.className = "court-name";
        title.textContent = site.name;

        const note = document.createElement("p");
        note.className = "court-note";
        note.textContent = "도메인: " + host;

        top.appendChild(title);
        top.appendChild(note);

        const btnRow = document.createElement("div");
        btnRow.style.display = "flex";
        btnRow.style.gap = "8px";

        const navGo = document.createElement("a");
        navGo.className = "court-go";
        navGo.style.flex = "1";
        navGo.style.background = "#1d4ed8";
        navGo.href = "https://time.navyism.com/?host=" + encodeURIComponent(host);
        navGo.target = "_blank";
        navGo.rel = "noopener noreferrer";
        navGo.textContent = "네이비즘 서버시간 ↗";

        const siteGo = document.createElement("a");
        siteGo.className = "btn-secondary";
        siteGo.style.textDecoration = "none";
        siteGo.style.display = "inline-flex";
        siteGo.style.alignItems = "center";
        siteGo.href = site.url;
        siteGo.target = "_blank";
        siteGo.rel = "noopener noreferrer";
        siteGo.textContent = "예약 ↗";

        btnRow.appendChild(navGo);
        btnRow.appendChild(siteGo);

        card.appendChild(top);
        card.appendChild(btnRow);
        container.appendChild(card);
      });
    }

    function playBeep() {
      try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        const ctx = new AudioCtx();
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = "sine";
        osc.frequency.value = 880;
        gain.gain.value = 0.15;
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start();
        osc.stop(ctx.currentTime + 0.35);
      } catch (e) {}
    }

    function setupClockTab() {
      renderServerTimes();
      const clockEl = document.getElementById("liveClock");
      const dateEl = document.getElementById("liveDate");
      const targetInput = document.getElementById("targetTimeInput");
      const startBtn = document.getElementById("startCountdownBtn");
      const stopBtn = document.getElementById("stopCountdownBtn");
      const cdEl = document.getElementById("countdownDisplay");

      let targetMs = null;
      let alerted = false;

      function pad(n, len) {
        return String(n).padStart(len || 2, "0");
      }

      function tick() {
        const now = new Date();
        const hh = pad(now.getHours());
        const mm = pad(now.getMinutes());
        const ss = pad(now.getSeconds());
        const ms = pad(now.getMilliseconds(), 3);
        clockEl.textContent = hh + ":" + mm + ":" + ss + "." + ms;
        dateEl.textContent = now.toLocaleDateString("ko-KR", { weekday: "long", year: "numeric", month: "long", day: "numeric" });

        if (targetMs !== null) {
          const diff = targetMs - now.getTime();
          if (diff <= 0) {
            cdEl.textContent = "🚨 오픈 시각이야!!";
            cdEl.style.color = "#b42318";
            if (!alerted) {
              alerted = true;
              playBeep();
            }
          } else {
            const totalSec = Math.floor(diff / 1000);
            const rh = pad(Math.floor(totalSec / 3600));
            const rm = pad(Math.floor((totalSec % 3600) / 60));
            const rs = pad(totalSec % 60);
            const rms = pad(Math.floor((diff % 1000) / 100), 1);
            cdEl.textContent = "남은 시간 " + rh + ":" + rm + ":" + rs + "." + rms;
            cdEl.style.color = "var(--court)";
          }
        }
      }

      startBtn.addEventListener("click", () => {
        const val = targetInput.value || "09:00:00";
        const parts = val.split(":").map((x) => parseInt(x, 10) || 0);
        const now = new Date();
        const target = new Date(now.getFullYear(), now.getMonth(), now.getDate(), parts[0], parts[1], parts[2] || 0, 0);
        if (target.getTime() <= now.getTime()) {
          target.setDate(target.getDate() + 1);
        }
        targetMs = target.getTime();
        alerted = false;
        tick();
      });

      stopBtn.addEventListener("click", () => {
        targetMs = null;
        alerted = false;
        cdEl.textContent = "대기 중";
        cdEl.style.color = "var(--court)";
      });

      tick();
      setInterval(tick, 50);
    }

    setupTabs();
    renderQuickSites();
    setupCourtDate();
    renderCourts();
    refreshCourtStatus();
    setupMapTab();
    setupClockTab();
    bindFilterGroup("tierFilters", "tier", "tier");
    bindFilterGroup("envFilters", "env", "env");
    bindFilterGroup("surfaceFilters", "surface", "surface");
    bindFilterGroup("timeFilters", "time", "time");
    setupEventForm();
    renderEvents();
    setupNoticeForm();
    renderNotices();
    setupMatchForm();
    renderMatches();
    setupDrive();
    setupSeoulTab();
    loadClubData();
    document.getElementById("refreshClubBtn").addEventListener("click", loadClubData);
    loadWeather();
    document.getElementById("refreshWeatherBtn").addEventListener("click", loadWeather);
