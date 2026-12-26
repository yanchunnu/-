(function () {
  const Data = window.HskExamData;
  const Store = window.HskExamStore;
  const Score = window.HskExamScore;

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
    phoneBtn: document.getElementById("headphone-btn"),
    startStatus: document.getElementById("start-status"),
    title: document.getElementById("exam-title"),
    timer: document.getElementById("timer"),
    sectionTimer: document.getElementById("section-timer"),
    nav: document.getElementById("nav-panel"),
    question: document.getElementById("question-panel"),
    side: document.getElementById("side-panel"),
    prev: document.getElementById("prev-btn"),
    next: document.getElementById("next-btn"),
    submit: document.getElementById("submit-btn"),
    sheetBtn: document.getElementById("sheet-btn"),
    navToggle: document.getElementById("nav-toggle"),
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
    packed: null,
    exam: null,
    entry: null,
    items: [],
    byNumber: {},
    level: 4,
    set: 1,
    name: "",
    practice: false,
    answers: {},
    texts: {},
    current: 1,
    started: false,
    submitted: false,
    listeningDone: false,
    speakingDone: false,
    sectionId: "listening",
    sectionLeft: {},
    totalLeft: 0,
    audioPhase: "",
    listenPart: 1,
    lastAudioTime: 0,
    switchingTrack: false,
    timerId: 0,
    saveId: 0,
    recorder: null,
    chunks: [],
    recordingFor: 0
  };

  function pad(n) { return String(n).padStart(2, "0"); }

  function formatTime(sec) {
    sec = Math.max(0, Math.floor(sec));
    const h = Math.floor(sec / 3600);
    const m = Math.floor((sec % 3600) / 60);
    const s = sec % 60;
    return (h ? pad(h) + ":" : "") + pad(m) + ":" + pad(s);
  }

  function chineseTitle() {
    return "HSK 3.0  /  " + (LEVEL_NAMES[state.level] || (state.level + "级")) + "  /  " + (SET_NAMES[state.set] || ("第" + state.set + "套"));
  }

  function itemBundle(number) {
    return state.byNumber[number];
  }

  function sectionOf(number) {
    const bundle = itemBundle(number);
    return bundle ? bundle.section.id : "listening";
  }

  function isAnswered(number) {
    if (number <= 64) return Boolean(state.answers[number]);
    if (number <= 70) return Boolean((state.texts[number] || "").trim());
    return Boolean((state.texts[number] || "").trim()) || Boolean(state.recorded && state.recorded[number]);
  }

  function sectionLocked(sectionId) {
    if (state.practice) return false;
    if (sectionId === "listening") return false;
    return !state.listeningDone;
  }

  function canOpen(number) {
    const sid = sectionOf(number);
    if (state.practice) return true;
    if (sectionLocked(sid)) return false;
    if (sid === "listening" && state.listeningDone) return true;
    if (sid === "listening" && !state.practice) return true;
    return sid === state.sectionId || state.practice;
  }

  function persist() {
    if (!state.started || state.submitted) return;
    Store.saveProgress(state.level, state.set, {
      name: state.name,
      practice: state.practice,
      answers: state.answers,
      texts: state.texts,
      recorded: state.recorded || {},
      current: state.current,
      started: true,
      listeningDone: state.listeningDone,
      speakingDone: state.speakingDone,
      sectionId: state.sectionId,
      sectionLeft: state.sectionLeft,
      totalLeft: state.totalLeft,
      audioPhase: state.audioPhase,
      listenPart: state.listenPart,
      lastAudioTime: audio.currentTime || state.lastAudioTime,
      savedAt: Date.now()
    });
  }

  function restore(saved) {
    state.name = saved.name || "";
    state.practice = Boolean(saved.practice);
    state.answers = saved.answers || {};
    state.texts = saved.texts || {};
    state.recorded = saved.recorded || {};
    state.current = saved.current || 1;
    state.listeningDone = Boolean(saved.listeningDone);
    state.speakingDone = Boolean(saved.speakingDone);
    state.sectionId = saved.sectionId || "listening";
    state.sectionLeft = saved.sectionLeft || defaultSectionTimes();
    state.totalLeft = saved.totalLeft || totalSeconds();
    state.audioPhase = saved.audioPhase || "";
    state.listenPart = saved.listenPart || 1;
    state.lastAudioTime = saved.lastAudioTime || 0;
    state.started = true;
  }

  function defaultSectionTimes() {
    const times = {};
    (state.exam.sections || []).forEach(function (section) {
      const fallback = section.id === "listening" ? 20 * 60 : section.id === "reading" ? 30 * 60 : section.id === "writing" ? 25 * 60 : 10 * 60;
      times[section.id] = Data.parseMinutes(section.time, fallback);
    });
    return times;
  }

  function totalSeconds() {
    const times = defaultSectionTimes();
    return Object.keys(times).reduce(function (sum, key) { return sum + times[key]; }, 0);
  }

  function tracks() {
    return (state.exam.audio && state.exam.audio.tracks) || [];
  }

  function trackByFilePart(part) {
    return tracks().find(function (t) { return t.file && t.file.indexOf("-part" + part + ".mp3") !== -1; }) || null;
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
    renderAll();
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

  function renderNav() {
    els.nav.innerHTML = "";
    state.exam.sections.forEach(function (section) {
      const box = document.createElement("div");
      box.className = "nav-section";
      const h = document.createElement("h3");
      h.textContent = section.name + (sectionLocked(section.id) ? "（未开始）" : "");
      box.appendChild(h);
      section.parts.forEach(function (part) {
        const p = document.createElement("div");
        p.className = "nav-part";
        p.textContent = part.name;
        box.appendChild(p);
        const list = document.createElement("div");
        list.className = "nav-list";
        const seen = {};
        part.items.forEach(function (item) {
          const group = item.scope && item.scope[0] !== item.scope[1] ? item.scope.join("-") : String(item.number);
          if (item.scope && item.scope[0] !== item.scope[1]) {
            if (seen[group]) return;
            seen[group] = true;
            const btn = document.createElement("button");
            btn.type = "button";
            btn.className = "nav-item" + (item.scope.indexOf(state.current) !== -1 || (state.current >= item.scope[0] && state.current <= item.scope[1]) ? " current" : "");
            if (sectionLocked(section.id)) btn.classList.add("locked");
            const answered = item.scope.every(function (n) {
              const it = itemBundle(n);
              return it && isAnswered(n);
            });
            if (answered) btn.classList.add("answered");
            btn.innerHTML = "<span>" + item.scope[0] + "-" + item.scope[1] + "</span><span class='dot" + (answered ? " on" : "") + "'></span>";
            btn.onclick = function () { goTo(item.scope[0]); };
            list.appendChild(btn);
            return;
          }
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "nav-item";
          if (item.number === state.current) btn.classList.add("current");
          if (isAnswered(item.number)) btn.classList.add("answered");
          if (sectionLocked(section.id)) btn.classList.add("locked");
          btn.innerHTML = "<span>" + item.number + "</span><span class='dot" + (isAnswered(item.number) ? " on" : "") + "'></span>";
          btn.onclick = function () { goTo(item.number); };
          list.appendChild(btn);
        });
        box.appendChild(list);
      });
      els.nav.appendChild(box);
    });
  }

  function renderSide() {
    els.side.innerHTML = "";
    const who = document.createElement("div");
    who.className = "who";
    who.innerHTML = "<p>考生：" + escapeHtml(state.name || "未填写") + "</p><p>" + chineseTitle() + "</p><p>" + (state.practice ? "练习模式" : "考试模式") + "</p>";
    els.side.appendChild(who);
    const actions = document.createElement("div");
    actions.className = "side-actions";
    const sheet = document.createElement("button");
    sheet.className = "btn btn-ghost";
    sheet.type = "button";
    sheet.textContent = "答题卡";
    sheet.onclick = openSheet;
    const submit = document.createElement("button");
    submit.className = "btn btn-orange";
    submit.type = "button";
    submit.textContent = "交卷";
    submit.onclick = confirmSubmit;
    actions.appendChild(sheet);
    actions.appendChild(submit);
    els.side.appendChild(actions);
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function currentExample(bundle) {
    const part = bundle.part;
    if (part.blocks) {
      const block = part.blocks.find(function (b) {
        return bundle.item.number >= b.item_range[0] && bundle.item.number <= b.item_range[1];
      });
      if (block && block.example && bundle.item.number === block.item_range[0]) return block.example;
    }
    if (part.example && bundle.item.number === part.item_range[0]) return part.example;
    if (part.banks) {
      const bank = part.banks.find(function (b) { return b.bank_id === bundle.item.bank_id; });
      if (bank && bank.example && bundle.item.number === bank.item_range[0]) return bank.example;
    }
    return null;
  }

  function renderExample(example) {
    if (!example) return "";
    let html = "<div class='example-box'><strong>例</strong>";
    if (example.transcript) html += "<p>" + example.transcript.map(escapeHtml).join("<br>") + "</p>";
    if (example.passage) html += "<p>" + escapeHtml(example.passage) + "</p>";
    if (example.printed) html += "<p>" + escapeHtml(example.printed) + "</p>";
    if (example.printed_lines) html += "<p>" + example.printed_lines.map(escapeHtml).join("<br>") + "</p>";
    if (example.stem) html += "<p>" + escapeHtml(example.stem) + "</p>";
    if (example.hint) html += "<p>提示词：<span class='hint-word'>" + escapeHtml(example.hint) + "</span></p>";
    if (example.pictures) {
      example.pictures.forEach(function (pic) {
        html += "<img class='picture' src='" + escapeHtml(Data.imageUrl(state.entry, pic)) + "' alt='例题图片'>";
      });
    }
    if (example.options) {
      html += "<p>" + example.options.map(function (op) { return op.letter + " " + escapeHtml(op.text); }).join("　") + "</p>";
    }
    if (example.questions) {
      example.questions.forEach(function (q) {
        html += "<p>" + escapeHtml(q.stem) + "</p><p>" + q.options.map(function (op) { return op.letter + " " + escapeHtml(op.text); }).join("　") + "</p>";
      });
    }
    if (example.prompt) html += "<p>" + escapeHtml(example.prompt) + "</p>";
    if (example.answer) html += "<p>例题答案：" + escapeHtml(example.answer) + (example.answer_text ? " " + escapeHtml(example.answer_text) : "") + "</p>";
    if (example.model_answer) html += "<p>参考：" + escapeHtml(example.model_answer) + "</p>";
    html += "</div>";
    return html;
  }

  function renderOptions(item) {
    const wrap = document.createElement("div");
    wrap.className = "options";
    (item.options || []).forEach(function (op) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option" + (state.answers[item.number] === op.letter ? " selected" : "");
      btn.innerHTML = "<span class='letter'>" + op.letter + "</span><span>" + escapeHtml(op.text) + "</span>";
      btn.onclick = function () {
        state.answers[item.number] = op.letter;
        persist();
        renderAll();
      };
      wrap.appendChild(btn);
    });
    return wrap;
  }

  function bankFor(item) {
    const part = itemBundle(item.number).part;
    return (part.banks || []).find(function (b) { return b.bank_id === item.bank_id; });
  }

  function usedLetters(bank) {
    const used = {};
    const partItems = state.items.filter(function (b) { return b.item.bank_id === bank.bank_id; });
    partItems.forEach(function (b) {
      const letter = state.answers[b.item.number];
      if (letter) used[letter] = b.item.number;
    });
    return used;
  }

  function chooseBankLetter(item, letter) {
    const bank = bankFor(item);
    const used = usedLetters(bank);
    if (used[letter] && used[letter] !== item.number) {
      delete state.answers[used[letter]];
    }
    state.answers[item.number] = letter;
    persist();
    renderAll();
  }

  function renderWordBank(bundle) {
    const item = bundle.item;
    const bank = bankFor(item);
    const box = document.createElement("div");
    const used = usedLetters(bank);
    const bankEl = document.createElement("div");
    bankEl.className = "bank";
    bank.options.forEach(function (op) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = op.letter + " " + op.text;
      if (used[op.letter]) btn.classList.add("used");
      if (state.answers[item.number] === op.letter) btn.classList.add("selected");
      btn.onclick = function () { chooseBankLetter(item, op.letter); };
      bankEl.appendChild(btn);
    });
    box.appendChild(bankEl);
    state.items.filter(function (b) { return b.item.bank_id === bank.bank_id; }).forEach(function (b) {
      const row = document.createElement("div");
      row.className = "fill-item" + (b.item.number === item.number ? " current" : "");
      const chosen = state.answers[b.item.number];
      const word = chosen ? ((bank.options.find(function (op) { return op.letter === chosen; }) || {}).text || chosen) : "";
      const stem = (b.item.stem || "").replace("（ ）", "<span class='blank-slot'>" + (word ? escapeHtml(word) : "　　") + "</span>");
      row.innerHTML = "<strong>" + b.item.number + ".</strong> " + stem;
      row.onclick = function () { goTo(b.item.number); };
      box.appendChild(row);
    });
    return box;
  }

  function renderSentenceBank(bundle) {
    const item = bundle.item;
    const bank = bankFor(item);
    const box = document.createElement("div");
    const used = usedLetters(bank);
    let passage = bank.passage;
    bank.item_range && null;
    (state.items.filter(function (b) { return b.item.bank_id === bank.bank_id; })).forEach(function (b) {
      const chosen = state.answers[b.item.number];
      const text = chosen ? ((bank.options.find(function (op) { return op.letter === chosen; }) || {}).text || chosen) : "____________";
      const marker = "（" + b.item.number + "）____________";
      passage = passage.replace(marker, "（" + b.item.number + "）<span class='blank-slot'>" + escapeHtml(text) + "</span>");
    });
    const p = document.createElement("div");
    p.className = "passage";
    p.innerHTML = passage;
    box.appendChild(p);
    const bankEl = document.createElement("div");
    bankEl.className = "bank";
    bank.options.forEach(function (op) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = op.letter + " " + op.text;
      if (used[op.letter]) btn.classList.add("used");
      if (state.answers[item.number] === op.letter) btn.classList.add("selected");
      btn.onclick = function () { chooseBankLetter(item, op.letter); };
      bankEl.appendChild(btn);
    });
    box.appendChild(bankEl);
    const hint = document.createElement("p");
    hint.className = "status-line";
    hint.textContent = "请为第" + item.number + "空选择句子。每个选项只能用一次。";
    box.appendChild(hint);
    return box;
  }

  function renderReadingMcq(bundle) {
    const item = bundle.item;
    const box = document.createElement("div");
    if (item.passage) {
      const p = document.createElement("div");
      p.className = "passage";
      p.textContent = item.passage;
      box.appendChild(p);
    }
    const stem = document.createElement("p");
    stem.innerHTML = "<strong>" + escapeHtml(item.stem_printed_marker || "") + " " + escapeHtml(item.stem) + "</strong>";
    box.appendChild(stem);
    box.appendChild(renderOptions(item));
    return box;
  }

  function countChars(text) {
    return Array.from(String(text || "").replace(/\s/g, "")).length;
  }

  function renderWriting(bundle) {
    const item = bundle.item;
    const box = document.createElement("div");
    if (item.pictures && item.pictures[0]) {
      const img = document.createElement("img");
      img.className = "picture";
      img.src = Data.imageUrl(state.entry, item.pictures[0]);
      img.alt = "第" + item.number + "题图片";
      box.appendChild(img);
    }
    if (item.hint) {
      const hint = document.createElement("p");
      hint.innerHTML = "提示词：<span class='hint-word'>" + escapeHtml(item.hint) + "</span>";
      box.appendChild(hint);
    }
    if (item.number === 70) {
      const prompt = document.createElement("p");
      prompt.textContent = item.prompt || item.stem;
      box.appendChild(prompt);
      const area = document.createElement("textarea");
      area.className = "essay";
      area.lang = "zh-CN";
      area.value = state.texts[70] || "";
      area.placeholder = "请在此输入短文";
      const counter = document.createElement("div");
      counter.className = "counter";
      function refresh() {
        const n = countChars(area.value);
        counter.textContent = "已写 " + n + " 字（不少于 " + (item.min_chars || 80) + " 字）";
        counter.classList.toggle("short", n < (item.min_chars || 80));
      }
      area.addEventListener("input", function () {
        state.texts[70] = area.value;
        refresh();
        persist();
        renderNav();
      });
      refresh();
      box.appendChild(area);
      box.appendChild(counter);
    } else {
      const input = document.createElement("input");
      input.className = "text-input";
      input.type = "text";
      input.lang = "zh-CN";
      input.autocomplete = "off";
      input.placeholder = "请用所给词语写一个句子";
      input.value = state.texts[item.number] || "";
      input.addEventListener("input", function () {
        state.texts[item.number] = input.value;
        persist();
        renderNav();
      });
      box.appendChild(input);
    }
    return box;
  }

  function renderSpeaking(bundle) {
    const item = bundle.item;
    const box = document.createElement("div");
    const stem = document.createElement("p");
    stem.textContent = item.question || item.stem;
    box.appendChild(stem);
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
      box.appendChild(row);
    }
    const recRow = document.createElement("div");
    recRow.className = "actions";
    const recBtn = document.createElement("button");
    recBtn.type = "button";
    recBtn.className = "btn";
    recBtn.textContent = state.recordingFor === item.number ? "停止录音" : "开始录音";
    recBtn.onclick = function () { toggleRecord(item.number); };
    recRow.appendChild(recBtn);
    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "btn btn-ghost";
    playBtn.textContent = "播放录音";
    playBtn.onclick = function () { playRecording(item.number); };
    recRow.appendChild(playBtn);
    box.appendChild(recRow);
    const note = document.createElement("p");
    note.className = "status-line";
    note.id = "speak-status";
    note.textContent = state.recorded && state.recorded[item.number] ? "已保存本地录音，不会上传。" : "可使用麦克风录音，录音只保存在本机。若无法录音，可在下方写下要点。";
    box.appendChild(note);
    const area = document.createElement("textarea");
    area.className = "essay";
    area.lang = "zh-CN";
    area.placeholder = "如无法录音，可在此写下回答要点";
    area.value = state.texts[item.number] || "";
    area.addEventListener("input", function () {
      state.texts[item.number] = area.value;
      persist();
      renderNav();
    });
    box.appendChild(area);
    return box;
  }

  function renderQuestion() {
    const bundle = itemBundle(state.current);
    const item = bundle.item;
    const section = bundle.section;
    const part = bundle.part;
    els.question.innerHTML = "";

    const meta = document.createElement("div");
    meta.className = "q-meta";
    meta.innerHTML = "<span>" + section.name + " · " + part.name + "</span><span>第 " + item.number + " 题 / 共 " + state.exam.item_count + " 题</span>";
    els.question.appendChild(meta);

    if (section.id === "listening" || section.id === "speaking") {
      const banner = document.createElement("div");
      banner.className = "audio-banner";
      const left = document.createElement("span");
      left.textContent = state.practice ? "练习模式：可重听、可跳题。" : (section.id === "listening" ? "听力音频只播放一次，题目会按录音进度自动切换。" : "请听口语提示后作答。");
      banner.appendChild(left);
      if (state.practice) {
        const replay = document.createElement("button");
        replay.type = "button";
        replay.className = "btn btn-ghost";
        replay.textContent = "重播本部分";
        replay.onclick = function () { replayCurrentAudio(); };
        banner.appendChild(replay);
      }
      els.question.appendChild(banner);
    }

    const inst = document.createElement("div");
    inst.className = "instruction";
    inst.textContent = part.instructions || (Array.isArray(section.instructions) ? section.instructions.join(" ") : "");
    els.question.appendChild(inst);

    const example = currentExample(bundle);
    if (example) {
      els.question.insertAdjacentHTML("beforeend", "<details class='example-box'><summary>查看例题</summary>" + renderExample(example).replace("<div class='example-box'>", "<div>").replace(/<\/div>$/, "</div>") + "</details>");
    }

    const num = document.createElement("div");
    num.className = "q-number";
    num.textContent = String(item.number);
    els.question.appendChild(num);

    if (item.type === "dialogue_mcq" || item.type === "passage_mcq") {
      els.question.appendChild(renderOptions(item));
    } else if (item.type === "选词填空") {
      els.question.appendChild(renderWordBank(bundle));
    } else if (item.type === "reading_mcq") {
      els.question.appendChild(renderReadingMcq(bundle));
    } else if (item.type === "选句填空") {
      els.question.appendChild(renderSentenceBank(bundle));
    } else if (item.type === "看图写句" || item.type === "写短文") {
      els.question.appendChild(renderWriting(bundle));
    } else {
      els.question.appendChild(renderSpeaking(bundle));
    }
  }

  function renderPager() {
    const prevNum = state.current - 1;
    const nextNum = state.current + 1;
    const prevOk = prevNum >= 1 && (state.practice || sectionOf(prevNum) === state.sectionId);
    const nextOk = nextNum <= state.exam.item_count && (state.practice || sectionOf(nextNum) === state.sectionId);
    els.prev.disabled = !prevOk;
    els.next.disabled = !nextOk;
    els.prev.style.visibility = prevOk ? "visible" : "hidden";
  }

  function renderTimers() {
    els.timer.textContent = "剩余 " + formatTime(state.totalLeft);
    els.timer.classList.toggle("warn", state.totalLeft <= 300);
    const left = state.sectionLeft[state.sectionId] || 0;
    els.sectionTimer.textContent = (state.exam.sections.find(function (s) { return s.id === state.sectionId; }) || {}).name + " " + formatTime(left);
  }

  function renderAll() {
    renderNav();
    renderSide();
    renderQuestion();
    renderPager();
    renderTimers();
  }

  function goTo(number) {
    number = Math.max(1, Math.min(state.exam.item_count, number));
    const sid = sectionOf(number);
    if (!state.practice && sectionLocked(sid)) {
      alert("听力结束后才能进入阅读、书写和口语部分。");
      return;
    }
    if (!state.practice && sid !== state.sectionId) {
      alert("考试模式下请在当前部分内检查题目。");
      return;
    }
    state.current = number;
    if (state.practice) state.sectionId = sid;
    persist();
    renderAll();
    els.nav.classList.remove("open");
  }

  function openSheet() {
    let html = "<h2>答题卡</h2><table class='sheet-table'><thead><tr><th>题号</th><th>状态</th><th>题号</th><th>状态</th></tr></thead><tbody>";
    for (let i = 1; i <= state.exam.item_count; i += 2) {
      html += "<tr>";
      [i, i + 1].forEach(function (n) {
        if (n > state.exam.item_count) {
          html += "<td></td><td></td>";
        } else {
          html += "<td>" + n + "</td><td><span class='dot" + (isAnswered(n) ? " on" : "") + "'></span></td>";
        }
      });
      html += "</tr>";
    }
    html += "</tbody></table>";
    els.modalBody.innerHTML = html;
    els.modal.classList.remove("hidden");
  }

  function confirmSubmit() {
    const unanswered = [];
    for (let i = 1; i <= state.exam.item_count; i += 1) {
      if (!isAnswered(i)) unanswered.push(i);
    }
    const msg = unanswered.length ? ("还有 " + unanswered.length + " 题未作答，确定交卷吗？") : "确定交卷吗？交卷后将显示成绩与参考答案。";
    els.modalBody.innerHTML = "<h2>交卷确认</h2><p>" + msg + "</p><div class='dialog-actions'><button type='button' class='btn btn-ghost' id='cancel-submit'>继续答题</button><button type='button' class='btn btn-orange' id='ok-submit'>确认交卷</button></div>";
    els.modal.classList.remove("hidden");
    document.getElementById("cancel-submit").onclick = closeModal;
    document.getElementById("ok-submit").onclick = function () { submitExam(false); };
  }

  function closeModal() {
    els.modal.classList.add("hidden");
  }

  function submitExam(auto) {
    state.submitted = true;
    audio.pause();
    stopTimer();
    const grade = Score.gradeObjective(state.exam, state.answers);
    const result = {
      name: state.name,
      practice: state.practice,
      answers: state.answers,
      texts: state.texts,
      recorded: state.recorded || {},
      submittedAt: Date.now(),
      auto: Boolean(auto),
      grade: grade
    };
    Store.saveResult(state.level, state.set, result);
    Store.clearProgress(state.level, state.set);
    location.href = "exam-result.html?level=" + state.level + "&set=" + state.set;
  }

  function stopTimer() {
    if (state.timerId) clearInterval(state.timerId);
    state.timerId = 0;
  }

  function startTimer() {
    stopTimer();
    state.timerId = setInterval(function () {
      if (state.submitted) return;
      state.totalLeft -= 1;
      state.sectionLeft[state.sectionId] = Math.max(0, (state.sectionLeft[state.sectionId] || 0) - 1);
      if (state.totalLeft <= 0) {
        submitExam(true);
        return;
      }
      if ((state.sectionLeft[state.sectionId] || 0) <= 0) {
        advanceSectionByTime();
      }
      renderTimers();
      persist();
    }, 1000);
  }

  function advanceSectionByTime() {
    if (state.sectionId === "listening") {
      finishListening();
    } else if (state.sectionId === "reading") {
      enterSection("writing", 65);
    } else if (state.sectionId === "writing") {
      enterSection("speaking", 71);
    } else {
      submitExam(true);
    }
  }

  function enterSection(sectionId, firstNumber) {
    state.sectionId = sectionId;
    state.current = firstNumber;
    persist();
    renderAll();
    if (sectionId === "speaking") startSpeakingAudio();
  }

  function finishListening() {
    if (state.listeningDone) return;
    state.listeningDone = true;
    state.audioPhase = "listening-done";
    audio.pause();
    enterSection("reading", 33);
  }

  function cueQuestionForTime(part, time) {
    const items = state.items.filter(function (b) {
      return b.item.audio && b.item.audio.part_track === ("part" + part);
    });
    let current = items.length ? items[0].item.number : 1;
    items.forEach(function (b) {
      const cue = b.item.audio.part_track_start_sec || 0;
      const groupCue = b.item.audio.group_announcement_part_start_sec;
      const start = groupCue != null && b.item.number === (b.item.scope && b.item.scope[0]) ? groupCue : cue;
      if (time + 0.05 >= start) current = b.item.number;
    });
    return current;
  }

  function speakingCueForTime(time) {
    const items = state.items.filter(function (b) { return b.section.id === "speaking"; });
    let current = 71;
    items.forEach(function (b) {
      if (time + 0.05 >= (b.item.audio.part_track_start_sec || 0)) current = b.item.number;
    });
    return current;
  }

  async function playTrack(track, startAt) {
    if (!track) return;
    state.switchingTrack = true;
    audio.src = Data.audioSrc(track);
    try {
      await audio.play().catch(function () { return null; });
    } catch (err) {}
    audio.pause();
    if (startAt) {
      try { audio.currentTime = startAt; } catch (err) {}
    } else {
      audio.currentTime = 0;
    }
    state.lastAudioTime = audio.currentTime || 0;
    state.switchingTrack = false;
    try {
      await audio.play();
      els.overlay.classList.add("hidden");
    } catch (err) {
      els.overlay.classList.remove("hidden");
    }
  }

  function startListeningAudio(resume) {
    state.audioPhase = "listening";
    const part = state.listenPart || 1;
    const track = trackByFilePart(part);
    playTrack(track, resume ? state.lastAudioTime : 0);
  }

  function startSpeakingAudio() {
    if (state.practice && state.audioPhase === "speaking") return;
    state.audioPhase = "speaking";
    playTrack(trackByFilePart(3), 0);
  }

  function replayCurrentAudio() {
    if (state.sectionId === "speaking") {
      playTrack(trackByFilePart(3), 0);
    } else {
      const part = state.current >= 15 ? 2 : 1;
      state.listenPart = part;
      playTrack(trackByFilePart(part), 0);
    }
  }

  audio.addEventListener("timeupdate", function () {
    if (state.practice) {
      state.lastAudioTime = audio.currentTime;
    } else if (!state.switchingTrack && audio.currentTime + 0.8 < state.lastAudioTime) {
      audio.currentTime = state.lastAudioTime;
    } else {
      state.lastAudioTime = audio.currentTime;
    }
    if (state.audioPhase === "listening" && !state.listeningDone) {
      const q = cueQuestionForTime(state.listenPart, audio.currentTime);
      if (q !== state.current && sectionOf(q) === "listening") {
        state.current = q;
        renderAll();
      }
    }
    if (state.audioPhase === "speaking") {
      const q = speakingCueForTime(audio.currentTime);
      if (q !== state.current && !state.practice) {
        state.current = q;
        renderAll();
      }
    }
  });

  audio.addEventListener("seeking", function () {
    if (!state.practice && !state.switchingTrack && Math.abs(audio.currentTime - state.lastAudioTime) > 0.6) {
      audio.currentTime = state.lastAudioTime;
    }
  });

  audio.addEventListener("pause", function () {
    if (state.practice || state.switchingTrack || state.submitted) return;
    if (!audio.ended && (state.audioPhase === "listening" || state.audioPhase === "speaking")) {
      audio.play().catch(function () {});
    }
  });

  audio.addEventListener("ended", function () {
    if (state.audioPhase === "listening") {
      if (state.listenPart === 1) {
        state.listenPart = 2;
        state.current = 15;
        persist();
        playTrack(trackByFilePart(2), 0);
        renderAll();
      } else {
        finishListening();
      }
    } else if (state.audioPhase === "speaking") {
      state.speakingDone = true;
      persist();
    }
  });

  async function toggleRecord(number) {
    if (state.recordingFor === number && state.recorder) {
      state.recorder.stop();
      return;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      alert("当前浏览器不能录音，请改用文字作答。");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mime = MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : "";
      const rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      state.chunks = [];
      rec.ondataavailable = function (ev) { if (ev.data && ev.data.size) state.chunks.push(ev.data); };
      rec.onstop = async function () {
        stream.getTracks().forEach(function (t) { t.stop(); });
        const blob = new Blob(state.chunks, { type: rec.mimeType || "audio/webm" });
        await Store.saveRecording(state.level, state.set, number, blob);
        state.recorded = state.recorded || {};
        state.recorded[number] = true;
        state.recordingFor = 0;
        state.recorder = null;
        persist();
        renderAll();
      };
      state.recorder = rec;
      state.recordingFor = number;
      rec.start();
      renderQuestion();
    } catch (err) {
      alert("无法使用麦克风，请检查权限，或改用文字作答。");
    }
  }

  async function playRecording(number) {
    const blob = await Store.loadRecording(state.level, state.set, number);
    if (!blob) {
      alert("还没有本题录音。");
      return;
    }
    const url = URL.createObjectURL(blob);
    const player = new Audio(url);
    player.play();
  }

  async function headphoneTest() {
    els.startStatus.textContent = "正在播放耳机测试音…";
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.05;
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start();
      setTimeout(function () { osc.stop(); ctx.close(); }, 700);
      const sample = new Audio("hsk4-set01-part1.mp3");
      sample.currentTime = 0;
      await sample.play();
      setTimeout(function () { sample.pause(); }, 3500);
      els.startStatus.textContent = "如果能听到提示音和试音片段，说明耳机正常。";
    } catch (err) {
      els.startStatus.textContent = "请点击后再试一次耳机测试。";
    }
  }

  async function beginExam(fromRestore) {
    state.level = Number(els.level.value);
    state.set = Number(els.set.value);
    state.name = els.name.value.trim();
    state.practice = els.practice.checked;
    localStorage.setItem("hsk-exam-name", state.name);
    state.packed = await Data.loadExam(state.level, state.set, state.catalog);
    state.exam = state.packed.exam;
    state.entry = state.packed.entry;
    state.items = Data.flattenItems(state.exam);
    state.byNumber = {};
    state.items.forEach(function (b) { state.byNumber[b.item.number] = b; });
    if (!fromRestore) {
      state.answers = {};
      state.texts = {};
      state.recorded = {};
      state.current = 1;
      state.listeningDone = Boolean(state.practice);
      state.speakingDone = false;
      state.sectionId = "listening";
      state.sectionLeft = defaultSectionTimes();
      state.totalLeft = totalSeconds();
      state.listenPart = 1;
      state.lastAudioTime = 0;
      await Store.clearRecordings(state.level, state.set);
    }
    state.started = true;
    showExam();
    persist();
    startTimer();
    if (state.sectionId === "listening") startListeningAudio(fromRestore);
    else if (state.sectionId === "speaking") startSpeakingAudio();
  }

  function bind() {
    els.phoneBtn.onclick = headphoneTest;
    els.startBtn.onclick = function () { beginExam(false); };
    els.prev.onclick = function () { goTo(state.current - 1); };
    els.next.onclick = function () { goTo(state.current + 1); };
    els.submit.onclick = confirmSubmit;
    els.sheetBtn.onclick = openSheet;
    els.navToggle.onclick = function () { els.nav.classList.toggle("open"); };
    els.modalClose.onclick = closeModal;
    els.modal.addEventListener("click", function (ev) { if (ev.target === els.modal) closeModal(); });
    els.overlayBtn.onclick = function () {
      audio.play().then(function () { els.overlay.classList.add("hidden"); }).catch(function () {});
    };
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
    const savedName = localStorage.getItem("hsk-exam-name") || "";
    els.name.value = savedName;
    const saved = Store.loadProgress(level, set);
    if (saved && saved.started) {
      const resume = await new Promise(function (resolve) {
        els.modalBody.innerHTML = "<h2>继续考试</h2><p>检测到未完成的考试进度，是否继续？</p><div class='dialog-actions'><button type='button' class='btn btn-ghost' id='resume-no'>重新开始</button><button type='button' class='btn' id='resume-yes'>继续考试</button></div>";
        els.modal.classList.remove("hidden");
        document.getElementById("resume-yes").onclick = function () { closeModal(); resolve(true); };
        document.getElementById("resume-no").onclick = function () {
          Store.clearProgress(level, set);
          closeModal();
          resolve(false);
        };
      });
      if (resume) {
        els.level.value = String(level);
        els.set.value = String(set);
        els.name.value = saved.name || savedName;
        els.practice.checked = Boolean(saved.practice);
        state.packed = await Data.loadExam(level, set, state.catalog);
        state.exam = state.packed.exam;
        state.entry = state.packed.entry;
        state.items = Data.flattenItems(state.exam);
        state.byNumber = {};
        state.items.forEach(function (b) { state.byNumber[b.item.number] = b; });
        restore(saved);
        state.level = level;
        state.set = set;
        showExam();
        startTimer();
        if (!state.listeningDone) {
          els.overlay.classList.remove("hidden");
          els.overlayBtn.onclick = function () {
            startListeningAudio(true);
          };
        }
        return;
      }
    }
    showStart();
  }

  init().catch(function (err) {
    els.startStatus.textContent = "试卷加载失败：" + err.message;
  });
})();
