(function (root) {
  function decodeB64(value) {
    if (typeof value !== "string" || value.indexOf("b64:") !== 0) return value;
    const bin = atob(value.slice(4));
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i += 1) bytes[i] = bin.charCodeAt(i);
    return new TextDecoder("utf-8").decode(bytes);
  }

  function revealValue(value) {
    if (Array.isArray(value)) return value.map(revealValue);
    return decodeB64(value);
  }

  function revealExam(exam) {
    const copy = JSON.parse(JSON.stringify(exam));
    (copy.sections || []).forEach(function (section) {
      (section.parts || []).forEach(function (part) {
        (part.items || []).forEach(function (item) {
          item.answer = revealValue(item.answer);
          item.answer_text = revealValue(item.answer_text);
          item.completed_character = revealValue(item.completed_character);
          item.completed_word = revealValue(item.completed_word);
          item.model_answers = revealValue(item.model_answers);
          item.model_answer = revealValue(item.model_answer);
        });
      });
    });
    return copy;
  }

  function flattenItems(exam) {
    const items = [];
    (exam.sections || []).forEach(function (section) {
      (section.parts || []).forEach(function (part) {
        (part.items || []).forEach(function (item) {
          items.push({
            section: section,
            part: part,
            item: item
          });
        });
      });
    });
    items.sort(function (a, b) { return a.item.number - b.item.number; });
    return items;
  }

  function findCatalogEntry(catalog, level, set) {
    return (catalog.exams || []).find(function (row) {
      return Number(row.level) === Number(level) && Number(row.set) === Number(set);
    }) || null;
  }

  function padSet(set) {
    return String(set).padStart(2, "0");
  }

  function examPath(level, set) {
    return "exams/hsk" + level + "/" + padSet(set) + "/exam.json";
  }

  function oralPath(level, set) {
    return "exams/oral/hsk" + level + "/" + padSet(set) + "/oral.json";
  }

  function findOralCatalogEntry(catalog, level, set) {
    const rows = (catalog && (catalog.oral_exams || catalog.exams)) || [];
    return rows.find(function (row) {
      return Number(row.level) === Number(level) && Number(row.set) === Number(set);
    }) || null;
  }

  function imageUrl(entry, rel) {
    if (!rel) return "";
    if (/^https?:/i.test(rel)) return rel;
    const base = (entry && entry.image_base) || "";
    return base + rel.replace(/^\.\//, "");
  }

  function audioSrc(track) {
    if (!track) return "";
    if (track.src) return track.src;
    if (track.file) return track.file;
    return track.url_player || "";
  }

  function trackByRole(exam, role) {
    const tracks = (exam.audio && exam.audio.tracks) || [];
    return tracks.find(function (t) { return t.role === role || t.file.indexOf(role) !== -1; }) || null;
  }

  function parseMinutes(text, fallback) {
    const m = String(text || "").match(/(\d+)/);
    return m ? Number(m[1]) * 60 : fallback;
  }

  async function loadJson(url) {
    const res = await fetch(url, { cache: "no-store" });
    if (!res.ok) throw new Error("无法加载 " + url);
    return res.json();
  }

  async function loadCatalog() {
    return loadJson("exams/catalog.json");
  }

  async function loadOralCatalog() {
    return loadJson("exams/oral/catalog.json");
  }

  function accessApi() {
    return (typeof window !== "undefined" && window.HskAccess) || (typeof globalThis !== "undefined" && globalThis.HskAccess) || null;
  }

  async function loadPaidExam(level, set, kind) {
    const access = accessApi();
    if (!access) throw new Error("이용코드 모듈을 불러오지 못했습니다.");
    return access.fetchExamJson(level, set, kind);
  }

  async function loadOralExam(level, set, catalog) {
    const cat = catalog || await loadOralCatalog();
    const entry = findOralCatalogEntry(cat, level, set);
    const paid = Number(set) >= 2;
    const path = entry ? entry.path : oralPath(level, set);
    const raw = paid ? await loadPaidExam(level, set, "oral") : await loadJson(path);
    const imageBase = paid && accessApi()
      ? (accessApi().isMock()
        ? ("exams/oral/hsk" + level + "/01/")
        : accessApi().examAssetBase(level, set, "oral"))
      : ((entry && entry.image_base) || ("exams/oral/hsk" + level + "/" + padSet(set) + "/"));
    return {
      catalog: cat,
      entry: Object.assign({}, entry || {
        level: Number(level),
        set: Number(set),
        path: path,
        title: raw.title
      }, { image_base: imageBase }),
      raw: raw,
      exam: revealExam(raw)
    };
  }

  async function loadExam(level, set, catalog) {
    const cat = catalog || await loadCatalog();
    const entry = findCatalogEntry(cat, level, set);
    const paid = Number(set) >= 2;
    const path = entry ? entry.path : examPath(level, set);
    const raw = paid ? await loadPaidExam(level, set, "written") : await loadJson(path);
    const imageBase = paid && accessApi()
      ? (accessApi().isMock()
        ? ("exams/hsk" + level + "/01/")
        : accessApi().examAssetBase(level, set, "written"))
      : ((entry && entry.image_base) || ("exams/hsk" + level + "/" + padSet(set) + "/"));
    return {
      catalog: cat,
      entry: Object.assign({}, entry || {
        level: Number(level),
        set: Number(set),
        path: path,
        title: raw.title
      }, { image_base: imageBase }),
      raw: raw,
      exam: revealExam(raw)
    };
  }

  const api = {
    decodeB64: decodeB64,
    revealExam: revealExam,
    flattenItems: flattenItems,
    findCatalogEntry: findCatalogEntry,
    findOralCatalogEntry: findOralCatalogEntry,
    examPath: examPath,
    oralPath: oralPath,
    imageUrl: imageUrl,
    audioSrc: audioSrc,
    trackByRole: trackByRole,
    parseMinutes: parseMinutes,
    loadJson: loadJson,
    loadCatalog: loadCatalog,
    loadOralCatalog: loadOralCatalog,
    loadExam: loadExam,
    loadOralExam: loadOralExam
  };

  root.HskExamData = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
