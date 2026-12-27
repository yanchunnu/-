(function (root) {
  const API_BASE = "https://hanzhong-edu.apps.grok.bot";
  const PURCHASE_URL = "https://hanzhong-edu.apps.grok.bot";
  const PAGES_BASE = "https://yanchunnu.github.io/-/";
  const STORAGE_KEY = "hsk-exam-access";
  const MOCK_SESSION_KEY = "hsk-exam-access-mock";
  const MOCK_CODE = "MOCK-HSK";

  function memoryStore() {
    const data = {};
    return {
      getItem: function (key) { return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null; },
      setItem: function (key, value) { data[key] = String(value); },
      removeItem: function (key) { delete data[key]; }
    };
  }

  const fallbackLocal = memoryStore();
  const fallbackSession = memoryStore();

  function localStore() {
    try { return root.localStorage || fallbackLocal; } catch (err) { return fallbackLocal; }
  }

  function sessionStore() {
    try { return root.sessionStorage || fallbackSession; } catch (err) { return fallbackSession; }
  }

  function searchParams() {
    try {
      return new URLSearchParams((root.location && root.location.search) || "");
    } catch (err) {
      return new URLSearchParams();
    }
  }

  function padSet(set) {
    return String(set).padStart(2, "0");
  }

  function isPaidSet(set) {
    return Number(set) >= 2;
  }

  function enableMockFromQuery() {
    if (searchParams().get("mock") === "1") {
      sessionStore().setItem(MOCK_SESSION_KEY, "1");
      return true;
    }
    return sessionStore().getItem(MOCK_SESSION_KEY) === "1";
  }

  function isMock() {
    if (root.HSK_ACCESS_MOCK === true) return true;
    return enableMockFromQuery();
  }

  function withMock(href) {
    if (!isMock()) return href;
    const hashIndex = href.indexOf("#");
    const hash = hashIndex >= 0 ? href.slice(hashIndex) : "";
    const base = hashIndex >= 0 ? href.slice(0, hashIndex) : href;
    if (/[?&]mock=1(?:&|$)/.test(base)) return href;
    return base + (base.indexOf("?") >= 0 ? "&" : "?") + "mock=1" + hash;
  }

  function readAccess() {
    try {
      const raw = localStore().getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return null;
      return parsed;
    } catch (err) {
      return null;
    }
  }

  function writeAccess(record) {
    const clean = {
      code: String(record.code || ""),
      levels: (record.levels || []).map(Number).filter(function (n) { return n >= 1 && n <= 6; }),
      expires_at: record.expires_at || ""
    };
    localStore().setItem(STORAGE_KEY, JSON.stringify(clean));
    return clean;
  }

  function clearAccess() {
    localStore().removeItem(STORAGE_KEY);
  }

  function isExpired(expiresAt) {
    const stamp = Date.parse(expiresAt);
    return !Number.isFinite(stamp) || stamp <= Date.now();
  }

  function coversLevel(level, access) {
    const record = access || readAccess();
    if (!record || !record.code) return false;
    if (isExpired(record.expires_at)) return false;
    return (record.levels || []).map(Number).indexOf(Number(level)) !== -1;
  }

  function examAssetBase(level, set, kind) {
    const folder = kind === "oral" ? "exams/oral/hsk" : "exams/hsk";
    return PAGES_BASE + folder + level + "/" + padSet(set) + "/";
  }

  function resolveAssetUrl(rel, base) {
    if (!rel) return rel;
    const value = String(rel);
    if (/^(https?:|blob:|data:)/i.test(value)) return value;
    if (/^[^/]+\.mp3(?:[?#].*)?$/i.test(value)) return PAGES_BASE + value.replace(/^\.\//, "");
    return base + value.replace(/^\.\//, "");
  }

  function rewriteNode(node, base) {
    if (Array.isArray(node)) {
      return node.map(function (item) { return rewriteNode(item, base); });
    }
    if (!node || typeof node !== "object") return node;
    const out = {};
    Object.keys(node).forEach(function (key) {
      const value = node[key];
      if (typeof value === "string" && (key === "image" || key.indexOf("image_") === 0 || key === "src" || key === "file")) {
        if (key === "file" && value.indexOf("/") === -1 && !/\.mp3$/i.test(value) && !/\.(png|jpe?g|gif|webp|svg)$/i.test(value)) {
          out[key] = value;
        } else if (key === "file" || key === "src") {
          out[key] = resolveAssetUrl(value, base);
        } else {
          out[key] = resolveAssetUrl(value, base);
        }
      } else if (key === "pictures" && Array.isArray(value)) {
        out[key] = value.map(function (pic) {
          return typeof pic === "string" ? resolveAssetUrl(pic, base) : rewriteNode(pic, base);
        });
      } else {
        out[key] = rewriteNode(value, base);
      }
    });
    return out;
  }

  function rewriteExamAssets(exam, level, set, kind, assetSet) {
    const base = examAssetBase(level, assetSet == null ? set : assetSet, kind);
    return rewriteNode(JSON.parse(JSON.stringify(exam)), base);
  }

  function accessError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
  }

  function mockRedeem(code) {
    const trimmed = String(code || "").trim();
    if (trimmed === MOCK_CODE || trimmed === "MOCK-ALL") {
      return {
        valid: true,
        levels: [1, 2, 3, 4, 5, 6],
        expires_at: "2099-12-31T23:59:59.000Z"
      };
    }
    const levelMatch = trimmed.match(/^MOCK-L([1-6])$/);
    if (levelMatch) {
      return {
        valid: true,
        levels: [Number(levelMatch[1])],
        expires_at: "2099-12-31T23:59:59.000Z"
      };
    }
    if (trimmed === "MOCK-EXPIRED") {
      return {
        valid: true,
        levels: [1, 2, 3, 4, 5, 6],
        expires_at: "2020-01-01T00:00:00.000Z"
      };
    }
    return { valid: false, levels: [], expires_at: "" };
  }

  async function mockExam(level, set, kind, code) {
    const redeemed = mockRedeem(code);
    if (!redeemed.valid || isExpired(redeemed.expires_at) || redeemed.levels.indexOf(Number(level)) === -1) {
      throw accessError("FORBIDDEN", "이용코드가 유효하지 않습니다.");
    }
    const path = kind === "oral"
      ? "exams/oral/hsk" + level + "/01/oral.json"
      : "exams/hsk" + level + "/01/exam.json";
    const res = await fetch(path, { cache: "no-store" });
    if (!res.ok) throw new Error("모의 시험 데이터를 불러오지 못했습니다.");
    const raw = await res.json();
    raw.set = Number(set);
    if (raw.title) raw.title = String(raw.title) + " · mock set " + padSet(set);
    return raw;
  }

  async function redeem(code) {
    const trimmed = String(code || "").trim();
    if (!trimmed) return { valid: false, levels: [], expires_at: "" };
    let payload;
    if (isMock()) {
      payload = mockRedeem(trimmed);
    } else {
      const res = await fetch(API_BASE + "/api/hsk/redeem", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: trimmed })
      });
      if (!res.ok) throw new Error("이용코드 확인에 실패했습니다.");
      payload = await res.json();
    }
    if (!payload || !payload.valid || isExpired(payload.expires_at) || !(payload.levels || []).length) {
      return { valid: false, levels: [], expires_at: payload && payload.expires_at ? payload.expires_at : "" };
    }
    return writeAccess({
      code: trimmed,
      levels: payload.levels,
      expires_at: payload.expires_at
    });
  }

  async function fetchExamJson(level, set, kind) {
    const access = readAccess();
    if (!coversLevel(level, access)) {
      throw accessError("LOCKED", "이 세트는 이용코드가 필요합니다.");
    }
    if (isMock()) {
      try {
        return await mockExam(level, set, kind, access.code);
      } catch (err) {
        if (err && err.code === "FORBIDDEN") clearAccess();
        throw err;
      }
    }
    const url = API_BASE + "/api/hsk/exam?level=" + encodeURIComponent(level)
      + "&set=" + encodeURIComponent(set)
      + "&kind=" + encodeURIComponent(kind);
    const res = await fetch(url, {
      cache: "no-store",
      headers: { "X-HSK-Code": access.code }
    });
    if (res.status === 403) {
      clearAccess();
      throw accessError("FORBIDDEN", "이용코드가 유효하지 않습니다.");
    }
    if (!res.ok) throw new Error("试卷加载失败");
    const raw = await res.json();
    return rewriteExamAssets(raw, level, set, kind);
  }

  function ensureModal() {
    let modal = document.getElementById("access-modal");
    if (modal) return modal;
    modal = document.createElement("div");
    modal.id = "access-modal";
    modal.className = "modal hidden";
    modal.innerHTML = ""
      + "<div class='modal-card access-card' role='dialog' aria-modal='true' aria-labelledby='access-title'>"
      + "<h2 id='access-title'>이용코드 입력</h2>"
      + "<p class='lead'>2–10세트는 이용코드가 필요합니다. 1세트는 무료 체험입니다.</p>"
      + "<label class='field'>이용코드"
      + "<input id='access-code-input' type='text' maxlength='80' autocomplete='off' placeholder='이용코드를 입력하세요'>"
      + "</label>"
      + "<p id='access-status' class='status-line' role='status'></p>"
      + "<p><a id='access-buy-link' href='" + PURCHASE_URL + "' target='_blank' rel='noopener'>이용권 구매하기</a></p>"
      + "<div class='dialog-actions'>"
      + "<button type='button' class='btn btn-ghost' id='access-cancel'>닫기</button>"
      + "<button type='button' class='btn' id='access-submit'>확인</button>"
      + "</div></div>";
    document.body.appendChild(modal);
    modal.addEventListener("click", function (ev) {
      if (ev.target === modal) closeModal();
    });
    document.getElementById("access-cancel").onclick = closeModal;
    document.getElementById("access-submit").onclick = submitModal;
    document.getElementById("access-code-input").addEventListener("keydown", function (ev) {
      if (ev.key === "Enter") submitModal();
    });
    return modal;
  }

  let modalSuccess = null;

  function closeModal() {
    const modal = document.getElementById("access-modal");
    if (modal) modal.classList.add("hidden");
  }

  async function submitModal() {
    const input = document.getElementById("access-code-input");
    const status = document.getElementById("access-status");
    const code = (input && input.value || "").trim();
    if (!code) {
      status.textContent = "이용코드를 입력하세요.";
      return;
    }
    status.textContent = "확인 중…";
    try {
      const result = await redeem(code);
      if (!result || !result.code) {
        status.textContent = "이용코드가 올바르지 않거나 만료되었습니다.";
        return;
      }
      status.textContent = "이용코드가 확인되었습니다.";
      closeModal();
      if (typeof modalSuccess === "function") modalSuccess(result);
    } catch (err) {
      status.textContent = "이용코드 확인에 실패했습니다. 잠시 후 다시 시도하세요.";
    }
  }

  function openModal(options) {
    const opts = options || {};
    modalSuccess = opts.onSuccess || null;
    const modal = ensureModal();
    const status = document.getElementById("access-status");
    const input = document.getElementById("access-code-input");
    status.textContent = opts.message || "";
    input.value = "";
    modal.classList.remove("hidden");
    input.focus();
  }

  function renderGate(container, options) {
    const opts = options || {};
    container.innerHTML = ""
      + "<div class='card start-card access-gate'>"
      + "<h1>이용코드가 필요합니다</h1>"
      + "<p class='lead'>이 세트는 유료입니다. 이용코드를 입력하거나 이용권을 구매하세요. 각 급수 1세트는 무료 체험입니다.</p>"
      + "<div class='actions'>"
      + "<button type='button' class='btn' id='gate-code-btn'>이용코드 입력</button>"
      + "<a class='btn btn-ghost' id='gate-buy-link' href='" + PURCHASE_URL + "' target='_blank' rel='noopener'>이용권 구매하기</a>"
      + "</div></div>";
    document.getElementById("gate-code-btn").onclick = function () {
      openModal({
        onSuccess: opts.onSuccess
      });
    };
    openModal({
      message: opts.message || "",
      onSuccess: opts.onSuccess
    });
  }

  const api = {
    API_BASE: API_BASE,
    PURCHASE_URL: PURCHASE_URL,
    PAGES_BASE: PAGES_BASE,
    STORAGE_KEY: STORAGE_KEY,
    MOCK_CODE: MOCK_CODE,
    isMock: isMock,
    isPaidSet: isPaidSet,
    withMock: withMock,
    readAccess: readAccess,
    writeAccess: writeAccess,
    clearAccess: clearAccess,
    coversLevel: coversLevel,
    examAssetBase: examAssetBase,
    resolveAssetUrl: resolveAssetUrl,
    rewriteExamAssets: rewriteExamAssets,
    redeem: redeem,
    fetchExamJson: fetchExamJson,
    openModal: openModal,
    closeModal: closeModal,
    renderGate: renderGate
  };

  root.HskAccess = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
