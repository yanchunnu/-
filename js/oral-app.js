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
    question: document.getElementById("question-panel"),
    submit: document.getElementById("submit-btn"),
    overlay: document.getElementById("audio-overlay"),
    overlayBtn: document.getElementById("audio-overlay-btn"),
    modal: document.getElementById("modal"),
    modalBody: document.getElementById("modal-body"),
    modalClose: document.getElementById("modal-close")
  };

  const audio = new Audio();
  audio.preload = "auto";
  audio.crossOrigin = "anonymous";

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
    stream: null,
    recorder: null,
    chunks: [],
    tickId: 0,
    watchId: 0,
    heardSpeech: false,
    silentMs: 0,
    audioCtx: null,
    analyser: null
  };

  function pad(n) { return String(n).padStart(2, "0"); }

  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    return pad(Math.floor(sec / 60)) + ":" + pad(sec % 60);
  }

  function chineseTitle() {
    return "HSK 3.0  /  " + (LEVEL_NAMES[state.level] || (state.level + "级")) + "  /  " + (SET_NAMES[state.set] || ("第" + state.set + "套")) + "口试";
  }

  function currentItem() {
    return state.items[state.index];
  }

  function prepSeconds(item) {
    if (state.practice) return 3;
    if (item.type === "看图说话") return 20;
    if (item.type === "回答问题") return 10;
    return 5;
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
      savedAt: Date.now()
    });
  }

  function fillSelectors() {
    const exams = (state.catalog && state.catalog.exams) || [];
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

  function renderItem() {
    const bundle = currentItem();
    if (!bundle) return;
    const item = bundle.item;
    const part = bundle.part;
    els.question.innerHTML = "";
    const meta = document.createElement("div");
    meta.className = "q-meta";
    meta.innerHTML = "<span>" + escapeHtml(part.name) + "</span><span>第 " + item.number + " 题 / 共 5 题</span>";
    els.question.appendChild(meta);
    const inst = document.createElement("div");
    inst.className = "instruction";
    inst.textContent = part.instructions || item.stem;
    els.question.appendChild(inst);
    const num = document.createElement("div");
    num.className = "q-number";
    num.textContent = String(item.number);
    els.question.appendChild(num);
    if (item.question || (item.stem && item.type === "回答问题")) {
      const stem = document.createElement("p");
      stem.textContent = item.question || item.stem;
      els.question.appendChild(stem);
    } else if (item.type !== "听后复述") {
      const stem = document.createElement("p");
      stem.textContent = item.stem;
      els.question.appendChild(stem);
    }
    if (item.pictures && item.pictures.length) {
      const panels = item.pictures.filter(function (p) { return p.indexOf("panel") !== -1; });
      const show = panels.length ? panels : item.pictures.slice(0, 1);
      const row = document.createElement("div");
      if (show.length > 1) row.className = "picture-row";
      show.forEach(function (pic, idx) {
        const img = document.createElement("img");
        img.className = "picture";
        img.src = Data.imageUrl(state.entry, pic);
        img.alt = (item.picture_labels && item.picture_labels[idx]) || ("图" + (idx + 1));
        row.appendChild(img);
      });
      els.question.appendChild(row);
    }
    const stage = document.createElement("div");
    stage.className = "oral-stage";
    const phase = document.createElement("div");
    phase.className = "phase-label";
    phase.id = "phase-label";
    const count = document.createElement("div");
    count.className = "countdown-box" + (state.phase === "answer" ? " answer" : "");
    count.id = "countdown-box";
    stage.appendChild(phase);
    stage.appendChild(count);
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
    if (state.phase === "prompt") return "正在播放提示";
    if (state.phase === "prep") return "准备时间";
    if (state.phase === "answer") return "作答时间 · 正在录音";
    if (state.phase === "saving") return "正在保存录音";
    return "准备开始";
  }

  function updateCountdownUi() {
    const phase = document.getElementById("phase-label");
    const count = document.getElementById("countdown-box");
    if (phase) phase.textContent = phaseText();
    if (count) {
      count.textContent = state.phase === "prompt" ? "…" : formatTime(state.left);
      count.classList.toggle("answer", state.phase === "answer");
    }
    els.timer.textContent = currentItem() ? ("第 " + currentItem().item.number + " 题") : "口试";
    els.sectionTimer.textContent = phaseText();
  }

  function stopTick() {
    if (state.tickId) clearInterval(state.tickId);
    state.tickId = 0;
  }

  function stopWatch() {
    if (state.watchId) clearInterval(state.watchId);
    state.watchId = 0;
  }

  function rms() {
    if (!state.analyser) return 0;
    const data = new Uint8Array(state.analyser.fftSize);
    state.analyser.getByteTimeDomainData(data);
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
    state.audioCtx = new Ctx();
    const source = state.audioCtx.createMediaElementSource(audio);
    state.analyser = state.audioCtx.createAnalyser();
    state.analyser.fftSize = 2048;
    source.connect(state.analyser);
    state.analyser.connect(state.audioCtx.destination);
    if (state.audioCtx.state === "suspended") await state.audioCtx.resume();
  }

  function trackPart3() {
    const tracks = (state.exam.audio && state.exam.audio.tracks) || [];
    return tracks.find(function (t) { return t.file && t.file.indexOf("-part3.mp3") !== -1; }) || null;
  }

  async function playFrom(startAt, endAt) {
    const track = trackPart3();
    if (!track) throw new Error("缺少口试音频");
    await ensureAudioGraph();
    audio.src = Data.audioSrc(track);
    await new Promise(function (resolve) {
      if (audio.readyState >= 1) resolve();
      else audio.addEventListener("loadedmetadata", resolve, { once: true });
    });
    audio.currentTime = startAt || 0;
    try {
      await audio.play();
      els.overlay.classList.add("hidden");
    } catch (err) {
      els.overlay.classList.remove("hidden");
      throw err;
    }
    if (endAt != null) {
      await new Promise(function (resolve) {
        const id = setInterval(function () {
          if (audio.paused || audio.currentTime >= endAt) {
            clearInterval(id);
            audio.pause();
            resolve();
          }
        }, 80);
      });
    }
  }

  function startPromptWatch() {
    stopWatch();
    state.heardSpeech = false;
    state.silentMs = 0;
    const started = Date.now();
    const item = currentItem().item;
    const cue = (item.audio && item.audio.part_track_start_sec) || 0;
    const next = state.items[state.index + 1];
    const hardEnd = next ? ((next.item.audio && next.item.audio.part_track_start_sec) || cue + 30) - 0.2 : cue + 25;
    state.watchId = setInterval(function () {
      if (state.phase !== "prompt") return;
      const level = rms();
      if (level > 0.02) {
        state.heardSpeech = true;
        state.silentMs = 0;
      } else if (state.heardSpeech) {
        state.silentMs += 100;
      }
      const elapsed = Date.now() - started;
      const longEnough = elapsed > 1200;
      if ((state.heardSpeech && state.silentMs >= 1100 && longEnough) || audio.currentTime >= hardEnd || audio.ended) {
        stopWatch();
        audio.pause();
        beginPrep();
      }
    }, 100);
  }

  async function startItem(replay) {
    const bundle = currentItem();
    if (!bundle) {
      finishOral(false);
      return;
    }
    stopTick();
    stopWatch();
    state.phase = "prompt";
    state.left = 0;
    renderItem();
    persist();
    const cue = (bundle.item.audio && bundle.item.audio.part_track_start_sec) || 0;
    try {
      await playFrom(cue);
      startPromptWatch();
    } catch (err) {
      els.overlay.classList.remove("hidden");
      els.overlayBtn.onclick = function () {
        startItem(replay);
      };
    }
  }

  function beginPrep() {
    const item = currentItem().item;
    state.phase = "prep";
    state.left = prepSeconds(item);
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
    const item = currentItem().item;
    state.phase = "answer";
    state.left = answerSeconds(item);
    updateCountdownUi();
    try {
      await startRecorder();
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
    const item = currentItem().item;
    const blob = await stopRecorder();
    if (blob && blob.size) {
      await Store.saveRecording(state.level, state.set, item.number, blob, "oral");
      state.recorded[item.number] = true;
    }
    persist();
    state.index += 1;
    if (state.index >= state.items.length) finishOral(false);
    else startItem(false);
  }

  function finishOral(manual) {
    state.finished = true;
    stopTick();
    stopWatch();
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

  async function beginOral(saved) {
    state.level = Number(els.level.value);
    state.set = Number(els.set.value);
    state.name = els.name.value.trim();
    state.practice = els.practice.checked;
    localStorage.setItem("hsk-exam-name", state.name);
    const packed = await Data.loadExam(state.level, state.set, state.catalog);
    state.exam = packed.exam;
    state.entry = packed.entry;
    state.items = Data.flattenItems(state.exam).filter(function (b) { return b.item.number >= 71; });
    if (saved) {
      state.name = saved.name || state.name;
      state.practice = Boolean(saved.practice);
      state.index = Math.min(saved.index || 0, state.items.length - 1);
      state.recorded = saved.recorded || {};
    } else {
      state.index = 0;
      state.recorded = {};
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
    if (!saved) {
      try {
        state.phase = "prompt";
        renderItem();
        await playFrom(0, (state.items[0].item.audio && state.items[0].item.audio.part_track_start_sec) || 15);
      } catch (err) {}
    }
    startItem(false);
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
    els.overlayBtn.onclick = function () { startItem(false); };
    window.addEventListener("beforeunload", persist);
  }

  async function init() {
    bind();
    const params = new URLSearchParams(location.search);
    state.catalog = await Data.loadCatalog();
    fillSelectors();
    const level = Number(params.get("level") || 4);
    const set = Number(params.get("set") || 1);
    if ([].slice.call(els.level.options).some(function (o) { return Number(o.value) === level; })) els.level.value = String(level);
    els.level.onchange();
    if ([].slice.call(els.set.options).some(function (o) { return Number(o.value) === set; })) els.set.value = String(set);
    els.name.value = localStorage.getItem("hsk-exam-name") || "";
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
    els.startStatus.textContent = "口试卷加载失败：" + err.message;
  });
})();
