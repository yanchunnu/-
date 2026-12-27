(function () {
  const Data = window.HskExamData;
  const Store = window.HskExamStore;
  const LEVEL_NAMES = { 1: "一级", 2: "二级", 3: "三级", 4: "四级", 5: "五级", 6: "六级" };
  const SET_NAMES = ["", "第一套", "第二套", "第三套", "第四套", "第五套", "第六套", "第七套", "第八套", "第九套", "第十套"];

  const els = {
    start: document.getElementById("start-screen"),
    exam: document.getElementById("exam-screen"),
    level: document.getElementById("level"),
    set: document.getElementById("set"),
    name: document.getElementById("candidate-name"),
    practice: document.getElementById("practice-mode"),
    startBtn: document.getElementById("start-btn"),
    micBtn: document.getElementById("mic-btn"),
    startStatus: document.getElementById("start-status"),
    micLevel: document.getElementById("mic-level"),
    playback: document.getElementById("mic-playback"),
    title: document.getElementById("exam-title"),
    timer: document.getElementById("timer"),
    sectionTimer: document.getElementById("section-timer"),
    nav: document.getElementById("nav-panel"),
    question: document.getElementById("question-panel"),
    side: document.getElementById("side-panel"),
    submit: document.getElementById("submit-btn"),
    overlay: document.getElementById("audio-overlay"),
    overlayBtn: document.getElementById("audio-overlay-btn"),
    modal: document.getElementById("modal"),
    modalBody: document.getElementById("modal-body"),
    modalClose: document.getElementById("modal-close")
  };

  const audio = new Audio();
  audio.preload = "auto";

  const state = {
    catalog: null,
    exam: null,
    entry: null,
    items: [],
    level: 4,
    set: 1,
    name: "",
    practice: false,
    started: false,
    finished: false,
    index: 0,
    phase: "idle",
    left: 0,
    recorded: {},
    drafts: {},
    stream: null,
    recorder: null,
    chunks: [],
    tickId: 0,
    playWatchId: 0,
    meterId: 0,
    audioCtx: null,
    analyser: null,
    playToken: 0,
    trackUrl: "",
    trackKey: "",
    introCues: null,
    openingDone: false,
    introIndex: 0,
    openingPhase: "welcome"
  };

  function pad(n) { return String(n).padStart(2, "0"); }

  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    return pad(Math.floor(sec / 60)) + ":" + pad(sec % 60);
  }

  function chineseTitle() {
    return "HSK 3.0  /  " + (LEVEL_NAMES[state.level] || (state.level + "级")) + "  /  " + (SET_NAMES[state.set] || ("第" + state.set + "套")) + "口试";
  }

  function speakingSection() {
    return ((state.exam && state.exam.sections) || []).find(function (section) {
      return section.id === "speaking";
    }) || null;
  }

  function collectOralItems(exam) {
    const items = [];
    ((exam && exam.sections) || []).forEach(function (section) {
      if (section.id !== "speaking") return;
      (section.parts || []).forEach(function (part) {
        (part.items || []).forEach(function (item) {
          items.push({ section: section, part: part, item: item });
        });
      });
    });
    items.sort(function (a, b) {
      const ao = a.item.oral_number || a.item.number;
      const bo = b.item.oral_number || b.item.number;
      return ao - bo;
    });
    items.forEach(function (bundle, idx) {
      bundle.oralNumber = bundle.item.oral_number || (idx + 1);
    });
    return items;
  }

  function currentItem() {
    return state.items[state.index];
  }

  function oralNumber(bundle) {
    return bundle ? bundle.oralNumber : 0;
  }

  function partRangeLabel(part) {
    const peers = state.items.filter(function (b) { return b.part.id === part.id; });
    if (!peers.length) return part.name;
    const first = peers[0].oralNumber;
    const last = peers[peers.length - 1].oralNumber;
    const typeName = String(part.name || "").replace(/^第.+?部分\s*/, "");
    if (first === last) return "第" + first + "题" + (typeName ? "　" + typeName : "");
    return "第" + first + "-" + last + "题" + (typeName ? "　" + typeName : "");
  }

  function prepSeconds(bundle) {
    if (state.practice) return prepSecondsRaw(bundle) > 0 ? 3 : 0;
    return prepSecondsRaw(bundle);
  }

  function prepSecondsRaw(bundle) {
    const item = bundle.item;
    if (item.prep_seconds != null) return Number(item.prep_seconds) || 0;
    if (bundle.part && bundle.part.prep_seconds != null) return Number(bundle.part.prep_seconds) || 0;
    const type = item.type || "";
    if (type.indexOf("听后复述") !== -1 || type.indexOf("听后重复") !== -1 || type.indexOf("跟读") !== -1) return 0;
    if (type.indexOf("看图") !== -1) return state.level >= 4 ? 180 : 0;
    if (type.indexOf("回答") !== -1) return state.level >= 4 ? 210 : 180;
    return 0;
  }

  function answerSeconds(item) {
    if (state.practice) return 4;
    return item.response_seconds || (item.audio && item.audio.response_seconds) || 40;
  }

  function persist() {
    if (!state.started || state.finished) return;
    Store.saveOralProgress(state.level, state.set, {
      name: state.name,
      practice: state.practice,
      started: true,
      index: state.index,
      recorded: state.recorded,
      drafts: state.drafts,
      openingDone: state.openingDone,
      introIndex: state.introIndex,
      openingPhase: state.openingPhase,
      savedAt: Date.now()
    });
  }

  function fillSelectors() {
    const exams = (state.catalog && (state.catalog.oral_exams || state.catalog.exams)) || [];
    const levels = Array.from(new Set(exams.map(function (e) { return e.level; })));
    els.level.innerHTML = "";
    (levels.length ? levels : [4]).forEach(function (lv) {
      const opt = document.createElement("option");
      opt.value = lv;
      opt.textContent = LEVEL_NAMES[lv] || ("HSK " + lv);
      els.level.appendChild(opt);
    });
    function fillSets() {
      const lv = Number(els.level.value);
      els.set.innerHTML = "";
      exams.filter(function (e) { return Number(e.level) === lv; }).forEach(function (e) {
        const opt = document.createElement("option");
        opt.value = e.set;
        opt.textContent = e.set_name || SET_NAMES[e.set] || ("第" + e.set + "套");
        els.set.appendChild(opt);
      });
    }
    els.level.onchange = fillSets;
    fillSets();
  }

  function showStart() {
    els.start.classList.remove("hidden");
    els.exam.classList.remove("active");
  }

  function showExam() {
    els.start.classList.add("hidden");
    els.exam.classList.add("active");
    els.title.textContent = chineseTitle();
    document.title = chineseTitle();
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function renderNav() {
    if (!els.nav) return;
    els.nav.innerHTML = "";
    const title = document.createElement("div");
    title.className = "nav-part";
    title.textContent = "口语";
    els.nav.appendChild(title);
    const introBtn = document.createElement("button");
    introBtn.type = "button";
    introBtn.className = "nav-item" + (!state.openingDone ? " current" : "");
    introBtn.disabled = true;
    introBtn.innerHTML = "<span>开场</span><span class='dot" + (state.recorded["intro-serial"] ? " on" : "") + "'></span>";
    els.nav.appendChild(introBtn);
    let lastPart = "";
    state.items.forEach(function (bundle, idx) {
      if (bundle.part.id !== lastPart) {
        lastPart = bundle.part.id;
        const part = document.createElement("div");
        part.className = "nav-part";
        part.textContent = bundle.part.name;
        els.nav.appendChild(part);
      }
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "nav-item" + (state.openingDone && idx === state.index ? " current" : "") + (state.recorded[bundle.oralNumber] ? " answered" : "");
      btn.disabled = true;
      btn.innerHTML = "<span>" + bundle.oralNumber + "</span><span class='dot" + (state.recorded[bundle.oralNumber] ? " on" : "") + "'></span>";
      els.nav.appendChild(btn);
    });
  }

  function renderSide() {
    if (!els.side) return;
    const section = speakingSection();
    const notes = (section && section.instructions) || [];
    els.side.innerHTML = "<h3>考试科目</h3><p>HSK（" + escapeHtml(LEVEL_NAMES[state.level] || (state.level + "级")) + "）口语</p>" +
      "<p>姓名：" + escapeHtml(state.name || "未填写") + "</p>" +
      "<div class='rules'><h2>考试提示</h2><ul class='oral-notes'>" +
      notes.map(function (line) { return "<li>" + escapeHtml(line) + "</li>"; }).join("") +
      "</ul></div>";
  }

  function renderItem() {
    const bundle = currentItem();
    if (!bundle) return;
    const item = bundle.item;
    const part = bundle.part;
    renderNav();
    renderSide();
    els.question.innerHTML = "";
    const meta = document.createElement("div");
    meta.className = "q-meta";
    meta.innerHTML = "<span>" + escapeHtml(partRangeLabel(part)) + "</span><span>第 " + bundle.oralNumber + " 题 / 共 " + state.items.length + " 题</span>";
    els.question.appendChild(meta);
    const inst = document.createElement("div");
    inst.className = "instruction";
    inst.textContent = part.instructions || item.stem;
    els.question.appendChild(inst);
    const num = document.createElement("div");
    num.className = "q-number";
    num.textContent = String(bundle.oralNumber);
    els.question.appendChild(num);
    if (item.question || (item.stem && item.type === "回答问题")) {
      const stem = document.createElement("p");
      stem.className = "oral-question";
      stem.textContent = item.question || item.stem;
      els.question.appendChild(stem);
    } else if (item.type !== "听后复述" && item.type !== "听后重复" && item.stem) {
      const stem = document.createElement("p");
      stem.textContent = item.stem;
      els.question.appendChild(stem);
    }
    if (item.pictures && item.pictures.length) {
      const show = item.pictures;
      const row = document.createElement("div");
      if (show.length > 1) row.className = "picture-row" + (show.length > 3 ? " picture-row-many" : "");
      show.forEach(function (pic, idx) {
        const img = document.createElement("img");
        img.className = "picture";
        img.src = Data.imageUrl(state.entry, pic);
        img.alt = (item.picture_labels && item.picture_labels[idx]) || ("图" + (idx + 1));
        row.appendChild(img);
      });
      els.question.appendChild(row);
    }
    if (prepSecondsRaw(bundle) > 0) {
      const draftLabel = document.createElement("p");
      draftLabel.className = "draft-label";
      draftLabel.textContent = "草稿区（不计分）";
      const draft = document.createElement("textarea");
      draft.className = "essay oral-draft";
      draft.id = "oral-draft";
      draft.placeholder = "准备时可以在这里记下要点，不计分。";
      draft.value = state.drafts[bundle.oralNumber] || "";
      draft.oninput = function () {
        state.drafts[bundle.oralNumber] = draft.value;
        persist();
      };
      els.question.appendChild(draftLabel);
      els.question.appendChild(draft);
    }
    const stage = document.createElement("div");
    stage.className = "oral-stage";
    const phase = document.createElement("div");
    phase.className = "phase-label";
    phase.id = "phase-label";
    const count = document.createElement("div");
    count.className = "countdown-box" + (state.phase === "answer" ? " answer" : "");
    count.id = "countdown-box";
    const meter = document.createElement("div");
    meter.className = "mic-meter oral-meter" + (state.phase === "answer" ? "" : " hidden");
    meter.id = "oral-meter";
    meter.innerHTML = "<span id='oral-meter-bar'></span>";
    stage.appendChild(phase);
    stage.appendChild(count);
    stage.appendChild(meter);
    els.question.appendChild(stage);
    if (state.practice) {
      const replay = document.createElement("button");
      replay.type = "button";
      replay.className = "btn btn-ghost";
      replay.textContent = "重听提示";
      replay.onclick = function () { startItem(true); };
      els.question.appendChild(replay);
    }
    updateCountdownUi();
  }

  function phaseText() {
    if (state.phase === "intro") return "正在播放开场说明";
    if (state.phase === "welcome") return "正在播放欢迎词";
    if (state.phase === "prompt") return "正在播放提示，请仔细听";
    if (state.phase === "prep") return "准备时间";
    if (state.phase === "answer") return "作答时间 · 正在录音";
    if (state.phase === "saving") return "正在保存录音";
    return "准备开始";
  }

  function updateCountdownUi() {
    const phase = document.getElementById("phase-label");
    const count = document.getElementById("countdown-box");
    const meter = document.getElementById("oral-meter");
    if (phase) phase.textContent = phaseText();
    if (count) {
      count.textContent = (state.phase === "prompt" || state.phase === "intro" || state.phase === "welcome") ? "…" : formatTime(state.left);
      count.classList.toggle("answer", state.phase === "answer");
    }
    if (meter) meter.classList.toggle("hidden", state.phase !== "answer");
    const bundle = currentItem();
    if (!state.openingDone) els.timer.textContent = "开场";
    else els.timer.textContent = bundle ? ("第" + bundle.oralNumber + "题") : "口试";
    els.sectionTimer.textContent = phaseText();
  }

  function stopTick() {
    if (state.tickId) clearInterval(state.tickId);
    state.tickId = 0;
  }

  function stopPlayWatch() {
    if (state.playWatchId) clearInterval(state.playWatchId);
    state.playWatchId = 0;
  }

  function stopMeter() {
    if (state.meterId) clearInterval(state.meterId);
    state.meterId = 0;
  }

  function rmsFromAnalyser(analyser) {
    if (!analyser) return 0;
    const data = new Uint8Array(analyser.fftSize);
    analyser.getByteTimeDomainData(data);
    let sum = 0;
    for (let i = 0; i < data.length; i += 1) {
      const x = (data[i] - 128) / 128;
      sum += x * x;
    }
    return Math.sqrt(sum / data.length);
  }

  async function ensureAudioGraph() {
    if (state.analyser) {
      if (state.audioCtx && state.audioCtx.state === "suspended") await state.audioCtx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    state.audioCtx = new Ctx();
    const source = state.audioCtx.createMediaElementSource(audio);
    state.analyser = state.audioCtx.createAnalyser();
    state.analyser.fftSize = 2048;
    source.connect(state.analyser);
    state.analyser.connect(state.audioCtx.destination);
    if (state.audioCtx.state === "suspended") await state.audioCtx.resume();
  }

  function oralTrack() {
    const tracks = (state.exam.audio && state.exam.audio.tracks) || [];
    const section = speakingSection();
    const role = (section && section.audio_track) || "part3";
    return tracks.find(function (t) {
      return t.file && (t.file.indexOf("-" + role + ".mp3") !== -1 || t.role === "口语" || (t.covers_questions && section && t.covers_questions[0] === section.item_range[0]));
    }) || tracks.find(function (t) { return t.file && t.file.indexOf("-part3.mp3") !== -1; }) || null;
  }

  function promptWindow(bundle, index) {
    const item = bundle.item;
    const info = item.audio || {};
    const cue = Number(info.part_track_start_sec) || 0;
    let start = info.prompt_start_sec != null ? Number(info.prompt_start_sec) : cue;
    if (info.prompt_start_sec == null && index > 0 && state.items[index - 1].part.id !== bundle.part.id && bundle.part.audio_start_sec != null) {
      start = Number(bundle.part.audio_start_sec);
    }
    if (index === 0 && info.prompt_start_sec == null) start = 0;
    let end = info.prompt_end_sec != null ? Number(info.prompt_end_sec) : null;
    if (end == null) {
      const next = state.items[index + 1];
      const nextCue = next && next.item.audio && next.item.audio.part_track_start_sec;
      const resp = item.response_seconds || info.response_seconds || 0;
      if (nextCue != null && resp) end = Math.max(start + 1, Number(nextCue) - Number(resp));
      else if (nextCue != null) end = Number(nextCue) - 0.15;
      else {
        const track = oralTrack();
        end = track && track.duration_sec ? Number(track.duration_sec) : start + 30;
      }
    }
    return { start: start, end: end };
  }

  async function ensureTrackUrl() {
    const track = oralTrack();
    if (!track) throw new Error("缺少口试音频");
    const key = Data.audioSrc(track);
    if (state.trackUrl && state.trackKey === key) return state.trackUrl;
    const res = await fetch(key, { cache: "force-cache" });
    if (!res.ok) throw new Error("口试音频加载失败");
    const blob = await res.blob();
    if (state.trackUrl) URL.revokeObjectURL(state.trackUrl);
    state.trackUrl = URL.createObjectURL(blob);
    state.trackKey = key;
    return state.trackUrl;
  }

  function waitForEvent(target, name) {
    return new Promise(function (resolve, reject) {
      const onOk = function () {
        target.removeEventListener(name, onOk);
        target.removeEventListener("error", onErr);
        resolve();
      };
      const onErr = function () {
        target.removeEventListener(name, onOk);
        target.removeEventListener("error", onErr);
        reject(new Error("口试音频加载失败"));
      };
      target.addEventListener(name, onOk, { once: true });
      target.addEventListener("error", onErr, { once: true });
    });
  }

  async function seekAudio(startAt) {
    const target = Math.max(0, Number(startAt) || 0);
    if (Math.abs((audio.currentTime || 0) - target) < 0.05) return;
    audio.currentTime = target;
    if (Math.abs((audio.currentTime || 0) - target) < 0.35) return;
    await Promise.race([
      waitForEvent(audio, "seeked"),
      new Promise(function (resolve) { setTimeout(resolve, 1500); })
    ]);
    if (Math.abs((audio.currentTime || 0) - target) > 0.8) {
      audio.currentTime = target;
    }
  }

  async function playFrom(startAt, endAt) {
    await ensureAudioGraph();
    const src = await ensureTrackUrl();
    if (audio.src !== src) {
      audio.src = src;
      await waitForEvent(audio, "loadedmetadata");
    } else if (audio.readyState < 1) {
      await waitForEvent(audio, "loadedmetadata");
    }
    await seekAudio(startAt);
    try {
      await audio.play();
      els.overlay.classList.add("hidden");
    } catch (err) {
      els.overlay.classList.remove("hidden");
      throw err;
    }
    const token = state.playToken;
    await new Promise(function (resolve) {
      stopPlayWatch();
      state.playWatchId = setInterval(function () {
        if (token !== state.playToken) {
          stopPlayWatch();
          resolve();
          return;
        }
        if (audio.paused || audio.ended || (endAt != null && audio.currentTime >= endAt - 0.04)) {
          stopPlayWatch();
          audio.pause();
          resolve();
        }
      }, 80);
    });
  }

  function levelLabel() {
    return LEVEL_NAMES[state.level] || (state.level + "级");
  }

  function welcomeText() {
    return "欢迎参加HSK（" + levelLabel() + "）口语考试，请听问题并回答。";
  }

  function introCueSet() {
    const key = state.level + "-" + String(state.set).padStart(2, "0");
    return state.introCues && state.introCues.sets ? state.introCues.sets[key] : null;
  }

  function introAnswerSeconds() {
    if (state.practice) return 4;
    return (state.introCues && state.introCues.answer_seconds) || 10;
  }

  function renderOpening(kind, question) {
    renderNav();
    renderSide();
    els.question.innerHTML = "";
    const meta = document.createElement("div");
    meta.className = "q-meta";
    meta.innerHTML = "<span>开场</span><span>" + (kind === "welcome" ? "欢迎词" : "开场问题") + "</span>";
    els.question.appendChild(meta);
    const inst = document.createElement("div");
    inst.className = "instruction";
    inst.textContent = kind === "welcome" ? welcomeText() : "请听问题并回答。开场问题不计分。";
    els.question.appendChild(inst);
    const line = document.createElement("p");
    line.className = "oral-question";
    line.textContent = kind === "welcome" ? welcomeText() : ((question && question.prompt) || "");
    els.question.appendChild(line);
    const stage = document.createElement("div");
    stage.className = "oral-stage";
    const phase = document.createElement("div");
    phase.className = "phase-label";
    phase.id = "phase-label";
    const count = document.createElement("div");
    count.className = "countdown-box" + (state.phase === "answer" ? " answer" : "");
    count.id = "countdown-box";
    const meter = document.createElement("div");
    meter.className = "mic-meter oral-meter" + (state.phase === "answer" ? "" : " hidden");
    meter.id = "oral-meter";
    meter.innerHTML = "<span id='oral-meter-bar'></span>";
    stage.appendChild(phase);
    stage.appendChild(count);
    stage.appendChild(meter);
    els.question.appendChild(stage);
    updateCountdownUi();
  }

  async function playLocalFile(src) {
    await ensureAudioGraph();
    if (audio.src !== src) {
      audio.src = src;
      await waitForEvent(audio, "loadedmetadata");
    }
    await seekAudio(0);
    try {
      await audio.play();
      els.overlay.classList.add("hidden");
    } catch (err) {
      els.overlay.classList.remove("hidden");
      throw err;
    }
    const token = state.playToken;
    await new Promise(function (resolve) {
      stopPlayWatch();
      state.playWatchId = setInterval(function () {
        if (token !== state.playToken) {
          stopPlayWatch();
          resolve();
          return;
        }
        if (audio.paused || audio.ended) {
          stopPlayWatch();
          audio.pause();
          resolve();
        }
      }, 80);
    });
  }

  async function beginIntroAnswer(question) {
    state.phase = "answer";
    state.left = introAnswerSeconds();
    renderOpening("question", question);
    try {
      await startRecorder();
      startAnswerMeter();
    } catch (err) {
      els.sectionTimer.textContent = "无法录音，请检查麦克风权限。本题将继续计时。";
    }
    stopTick();
    state.tickId = setInterval(function () {
      state.left -= 1;
      updateCountdownUi();
      if (state.left <= 0) {
        stopTick();
        endIntroAnswer(question);
      }
    }, 1000);
  }

  async function endIntroAnswer(question) {
    state.phase = "saving";
    updateCountdownUi();
    stopMeter();
    const blob = await stopRecorder();
    const key = "intro-" + question.id;
    if (blob && blob.size) {
      await Store.saveRecording(state.level, state.set, key, blob, "oral");
      state.recorded[key] = true;
    }
    state.introIndex += 1;
    persist();
    runOpening();
  }

  async function runOpening() {
    const cues = introCueSet();
    if (!cues) {
      state.openingDone = true;
      startItem(false);
      return;
    }
    stopTick();
    stopPlayWatch();
    stopMeter();
    state.playToken += 1;
    try {
      if (state.openingPhase === "welcome") {
        state.phase = "welcome";
        renderOpening("welcome");
        persist();
        const welcomeSrc = new URL("audio/oral-intro/hsk" + state.level + ".mp3", location.href).href;
        await playLocalFile(welcomeSrc);
        if (state.finished) return;
        state.openingPhase = "intro";
        state.introIndex = 0;
      }
      if (state.openingPhase === "intro") {
        const questions = cues.questions || [];
        if (state.introIndex < questions.length) {
          const question = questions[state.introIndex];
          state.phase = "intro";
          renderOpening("question", question);
          persist();
          await playFrom(question.start, question.end);
          if (state.finished) return;
          await beginIntroAnswer(question);
          return;
        }
        state.openingPhase = "bridge";
      }
      if (state.openingPhase === "bridge") {
        state.phase = "intro";
        renderOpening("welcome");
        persist();
        if (cues.bridge_end > cues.bridge_start) await playFrom(cues.bridge_start, cues.bridge_end);
        if (state.finished) return;
      }
      state.openingDone = true;
      state.openingPhase = "items";
      persist();
      startItem(false);
    } catch (err) {
      els.overlay.classList.remove("hidden");
      els.overlayBtn.onclick = function () { runOpening(); };
    }
  }

  async function startItem(replay) {
    const bundle = currentItem();
    if (!bundle) {
      finishOral(false);
      return;
    }
    stopTick();
    stopPlayWatch();
    stopMeter();
    state.playToken += 1;
    state.phase = "prompt";
    state.left = 0;
    renderItem();
    persist();
    const win = promptWindow(bundle, state.index);
    try {
      await playFrom(win.start, win.end);
      if (state.finished) return;
      afterPrompt();
    } catch (err) {
      els.overlay.classList.remove("hidden");
      els.overlayBtn.onclick = function () {
        startItem(replay);
      };
    }
  }

  function afterPrompt() {
    const bundle = currentItem();
    if (!bundle) return;
    if (prepSeconds(bundle) > 0) beginPrep();
    else beginAnswer();
  }

  function beginPrep() {
    const bundle = currentItem();
    state.phase = "prep";
    state.left = prepSeconds(bundle);
    updateCountdownUi();
    stopTick();
    state.tickId = setInterval(function () {
      state.left -= 1;
      updateCountdownUi();
      if (state.left <= 0) {
        stopTick();
        beginAnswer();
      }
    }, 1000);
  }

  async function beginAnswer() {
    const bundle = currentItem();
    state.phase = "answer";
    state.left = answerSeconds(bundle.item);
    updateCountdownUi();
    try {
      await startRecorder();
      startAnswerMeter();
    } catch (err) {
      els.sectionTimer.textContent = "无法录音，请检查麦克风权限。本题将继续计时。";
    }
    stopTick();
    state.tickId = setInterval(function () {
      state.left -= 1;
      updateCountdownUi();
      if (state.left <= 0) {
        stopTick();
        endAnswer();
      }
    }, 1000);
  }

  function startAnswerMeter() {
    stopMeter();
    if (!state.stream) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = state.audioCtx || new Ctx();
    const src = ctx.createMediaStreamSource(state.stream);
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 512;
    src.connect(analyser);
    state.meterId = setInterval(function () {
      const bar = document.getElementById("oral-meter-bar");
      if (!bar) return;
      const level = Math.min(100, Math.round(rmsFromAnalyser(analyser) * 280));
      bar.style.width = level + "%";
    }, 80);
  }

  async function ensureMic() {
    if (state.stream) return state.stream;
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      throw new Error("当前浏览器不能录音");
    }
    state.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    return state.stream;
  }

  async function startRecorder() {
    const stream = await ensureMic();
    const mime = window.MediaRecorder && MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
    const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
    state.chunks = [];
    rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) state.chunks.push(ev.data); };
    state.recorder = rec;
    rec.start();
  }

  function stopRecorder() {
    return new Promise(function (resolve) {
      const rec = state.recorder;
      if (!rec || rec.state === "inactive") {
        resolve(null);
        return;
      }
      rec.onstop = function () {
        const blob = new Blob(state.chunks, { type: rec.mimeType || "audio/webm" });
        state.recorder = null;
        resolve(blob);
      };
      rec.stop();
    });
  }

  async function endAnswer() {
    state.phase = "saving";
    updateCountdownUi();
    stopMeter();
    const bundle = currentItem();
    const blob = await stopRecorder();
    if (blob && blob.size) {
      await Store.saveRecording(state.level, state.set, bundle.oralNumber, blob, "oral");
      state.recorded[bundle.oralNumber] = true;
    }
    persist();
    state.index += 1;
    if (state.index >= state.items.length) finishOral(false);
    else startItem(false);
  }

  function finishOral(manual) {
    state.finished = true;
    state.playToken += 1;
    stopTick();
    stopPlayWatch();
    stopMeter();
    audio.pause();
    if (state.recorder && state.recorder.state !== "inactive") state.recorder.stop();
    if (state.stream) state.stream.getTracks().forEach(function (t) { t.stop(); });
    Store.saveOralResult(state.level, state.set, {
      name: state.name,
      practice: state.practice,
      recorded: state.recorded,
      submittedAt: Date.now(),
      manual: Boolean(manual)
    });
    Store.clearOralProgress(state.level, state.set);
    location.href = "oral-result.html?level=" + state.level + "&set=" + state.set;
  }

  async function micTest() {
    els.startStatus.textContent = "正在请求麦克风，请对着麦克风说话…";
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      const chunks = [];
      rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) chunks.push(ev.data); };
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const src = ctx.createMediaStreamSource(stream);
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      src.connect(analyser);
      const data = new Uint8Array(analyser.fftSize);
      const meterId = setInterval(function () {
        analyser.getByteTimeDomainData(data);
        let sum = 0;
        for (let i = 0; i < data.length; i += 1) {
          const x = (data[i] - 128) / 128;
          sum += x * x;
        }
        const level = Math.min(100, Math.round(Math.sqrt(sum / data.length) * 280));
        els.micLevel.style.width = level + "%";
      }, 80);
      rec.start();
      await new Promise(function (resolve) { setTimeout(resolve, 3000); });
      rec.stop();
      await new Promise(function (resolve) { rec.onstop = resolve; });
      clearInterval(meterId);
      stream.getTracks().forEach(function (t) { t.stop(); });
      ctx.close();
      const blob = new Blob(chunks, { type: rec.mimeType || "audio/webm" });
      els.playback.src = URL.createObjectURL(blob);
      els.playback.classList.remove("hidden");
      await els.playback.play().catch(function () {});
      els.startStatus.textContent = "请听回放。如果能听到自己刚才的声音，说明麦克风正常。";
      els.micLevel.style.width = "0";
    } catch (err) {
      els.startStatus.textContent = "无法使用麦克风，请允许浏览器访问麦克风后再试。";
    }
  }

  function accessDenied(err) {
    return err && (err.code === "LOCKED" || err.code === "FORBIDDEN");
  }

  function showAccessGate(message) {
    els.start.classList.add("hidden");
    els.exam.classList.remove("active");
    let gate = document.getElementById("access-gate-root");
    if (!gate) {
      gate = document.createElement("div");
      gate.id = "access-gate-root";
      document.querySelector("main.wrap").appendChild(gate);
    }
    window.HskAccess.renderGate(gate, {
      message: message || "",
      onSuccess: function () { location.reload(); }
    });
  }

  function needsAccess(level, set) {
    return window.HskAccess && window.HskAccess.isPaidSet(set) && !window.HskAccess.coversLevel(level);
  }

  async function beginOral(saved) {
    state.level = Number(els.level.value);
    state.set = Number(els.set.value);
    if (needsAccess(state.level, state.set)) {
      showAccessGate();
      return;
    }
    state.name = els.name.value.trim();
    state.practice = els.practice.checked;
    localStorage.setItem("hsk-exam-name", state.name);
    let packed;
    try {
      packed = await Data.loadOralExam(state.level, state.set, state.catalog);
    } catch (err) {
      if (accessDenied(err)) {
        showAccessGate(err.code === "FORBIDDEN" ? "이용코드가 유효하지 않습니다. 다시 입력하세요." : "");
        return;
      }
      throw err;
    }
    state.exam = packed.exam;
    state.entry = packed.entry;
    state.items = collectOralItems(state.exam);
    state.introCues = await Data.loadJson("exams/oral/intro-cues.json");
    if (!state.items.length) throw new Error("本套试卷没有口试题");
    if (saved) {
      state.name = saved.name || state.name;
      state.practice = Boolean(saved.practice);
      state.index = Math.min(saved.index || 0, state.items.length - 1);
      state.recorded = saved.recorded || {};
      state.drafts = saved.drafts || {};
      state.openingDone = Boolean(saved.openingDone);
      state.introIndex = saved.introIndex || 0;
      state.openingPhase = saved.openingPhase || (state.openingDone ? "items" : "welcome");
    } else {
      state.index = 0;
      state.recorded = {};
      state.drafts = {};
      state.openingDone = false;
      state.introIndex = 0;
      state.openingPhase = "welcome";
      await Store.clearRecordings(state.level, state.set, "oral");
    }
    state.started = true;
    state.finished = false;
    showExam();
    persist();
    try {
      await ensureMic();
    } catch (err) {
      alert("开始口试需要麦克风权限。");
    }
    if (state.openingDone) startItem(false);
    else runOpening();
  }

  function closeModal() {
    els.modal.classList.add("hidden");
  }

  function bind() {
    els.micBtn.onclick = micTest;
    els.startBtn.onclick = function () { beginOral(null); };
    els.submit.onclick = function () {
      els.modalBody.innerHTML = "<h2>结束口试</h2><p>确定结束口试并查看结果吗？</p><div class='dialog-actions'><button type='button' class='btn btn-ghost' id='cancel-submit'>继续口试</button><button type='button' class='btn btn-orange' id='ok-submit'>确认结束</button></div>";
      els.modal.classList.remove("hidden");
      document.getElementById("cancel-submit").onclick = closeModal;
      document.getElementById("ok-submit").onclick = function () { finishOral(true); };
    };
    els.modalClose.onclick = closeModal;
    els.overlayBtn.onclick = function () {
      if (state.openingDone) startItem(false);
      else runOpening();
    };
    window.addEventListener("beforeunload", persist);
  }

  async function init() {
    bind();
    const params = new URLSearchParams(location.search);
    state.catalog = await Data.loadOralCatalog();
    fillSelectors();
    const level = Number(params.get("level") || 4);
    const set = Number(params.get("set") || 1);
    if ([].slice.call(els.level.options).some(function (o) { return Number(o.value) === level; })) els.level.value = String(level);
    els.level.onchange();
    if ([].slice.call(els.set.options).some(function (o) { return Number(o.value) === set; })) els.set.value = String(set);
    els.name.value = localStorage.getItem("hsk-exam-name") || "";
    if (needsAccess(level, set)) {
      showAccessGate();
      return;
    }
    const saved = Store.loadOralProgress(level, set);
    if (saved && saved.started) {
      const resume = await new Promise(function (resolve) {
        els.modalBody.innerHTML = "<h2>继续口试</h2><p>检测到未完成的口试进度，是否继续？</p><div class='dialog-actions'><button type='button' class='btn btn-ghost' id='resume-no'>重新开始</button><button type='button' class='btn' id='resume-yes'>继续口试</button></div>";
        els.modal.classList.remove("hidden");
        document.getElementById("resume-yes").onclick = function () { closeModal(); resolve(true); };
        document.getElementById("resume-no").onclick = function () {
          Store.clearOralProgress(level, set);
          closeModal();
          resolve(false);
        };
      });
      if (resume) {
        els.name.value = saved.name || els.name.value;
        els.practice.checked = Boolean(saved.practice);
        await beginOral(saved);
        return;
      }
    }
    showStart();
  }

  init().catch(function (err) {
    if (accessDenied(err)) {
      showAccessGate(err.code === "FORBIDDEN" ? "이용코드가 유효하지 않습니다. 다시 입력하세요." : "");
      return;
    }
    els.startStatus.textContent = "口试卷加载失败：" + err.message;
  });
})();
