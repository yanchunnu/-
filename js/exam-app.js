(function () {
  const Data = window.HskExamData;
  const Store = window.HskExamStore;
  const Score = window.HskExamScore;

  const LEVEL_NAMES = { 1: "一级", 2: "二级", 3: "三级", 4: "四级", 5: "五级", 6: "六级" };
  const SET_NAMES = ["", "第一套", "第二套", "第三套", "第四套", "第五套", "第六套", "第七套", "第八套", "第九套", "第十套"];
  const TOTAL_MINUTES = { 1: 40, 2: 60, 3: 83, 4: 80, 5: 110, 6: 125 };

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
    rulesCount: document.getElementById("rules-count"),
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
    sectionId: "listening",
    sectionLeft: {},
    totalLeft: 0,
    audioPhase: "",
    listenPart: 1,
    lastAudioTime: 0,
    switchingTrack: false,
    segmentActive: false,
    segmentEnd: null,
    timerId: 0,
    saveId: 0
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

  function writtenCount() {
    return (state.exam && state.exam.item_count) || state.items.length || 0;
  }

  function writtenSections() {
    return ((state.exam && state.exam.sections) || []).filter(function (section) { return section.id !== "speaking"; });
  }

  function sectionById(id) {
    return writtenSections().find(function (section) { return section.id === id; }) || null;
  }

  function firstNumber(sectionId) {
    const section = sectionById(sectionId);
    if (section && section.item_range) return section.item_range[0];
    const found = state.items.find(function (bundle) { return bundle.section.id === sectionId; });
    return found ? found.item.number : 1;
  }

  function isOpenWriting(item) {
    return Score.isOpenWriting(item);
  }

  function isAnswered(number) {
    const bundle = itemBundle(number);
    if (!bundle) return false;
    const item = bundle.item;
    if (item.answer_mode === "letter_and_character") {
      return Boolean(state.answers[number]) && Boolean((state.texts[number] || "").trim());
    }
    if (item.answer_mode === "text_input" || isOpenWriting(item)) {
      return Boolean((state.texts[number] || "").trim());
    }
    return Boolean(state.answers[number]);
  }

  function sectionLocked(sectionId) {
    if (state.practice) return false;
    if (sectionId === "listening") return false;
    return !state.listeningDone;
  }

  function persist() {
    if (!state.started || state.submitted) return;
    Store.saveProgress(state.level, state.set, {
      name: state.name,
      practice: state.practice,
      answers: state.answers,
      texts: state.texts,
      current: state.current,
      started: true,
      listeningDone: state.listeningDone,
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
    state.current = saved.current || 1;
    state.listeningDone = Boolean(saved.listeningDone);
    state.sectionId = saved.sectionId === "speaking" ? (sectionById("writing") ? "writing" : "reading") : (saved.sectionId || "listening");
    if (state.current > writtenCount()) state.current = writtenCount();
    state.sectionLeft = saved.sectionLeft || defaultSectionTimes();
    state.totalLeft = saved.totalLeft || totalSeconds();
    state.audioPhase = saved.audioPhase || "";
    state.listenPart = saved.listenPart || 1;
    state.lastAudioTime = saved.lastAudioTime || 0;
    state.started = true;
  }

  function defaultSectionTimes() {
    const times = {};
    writtenSections().forEach(function (section) {
      const fallback = section.id === "listening" ? 20 * 60 : section.id === "reading" ? 30 * 60 : 25 * 60;
      times[section.id] = Data.parseMinutes(section.time, fallback);
    });
    return times;
  }

  function totalSeconds() {
    const printed = Data.parseMinutes(state.exam && state.exam.structure_page && state.exam.structure_page.total_time, 0);
    if (printed) return printed;
    if (TOTAL_MINUTES[state.level]) return TOTAL_MINUTES[state.level] * 60;
    const times = defaultSectionTimes();
    return Object.keys(times).reduce(function (sum, key) { return sum + times[key]; }, 0);
  }

  function tracks() {
    return (state.exam.audio && state.exam.audio.tracks) || [];
  }

  function trackByFilePart(part) {
    return tracks().find(function (t) { return t.file && t.file.indexOf("-part" + part + ".mp3") !== -1; }) || null;
  }

  function listeningPartNumbers() {
    const section = sectionById("listening");
    const nums = [];
    ((section && section.parts) || []).forEach(function (part) {
      const n = Number(String(part.audio_track || "").replace("part", ""));
      if (n && nums.indexOf(n) === -1) nums.push(n);
    });
    return nums;
  }

  function firstListeningNumber(partNumber) {
    const found = state.items.find(function (bundle) {
      return bundle.section.id === "listening" && bundle.item.audio && bundle.item.audio.part_track === ("part" + partNumber);
    });
    return found ? found.item.number : firstNumber("listening");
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
      updateRules();
    }
    els.level.onchange = fillSets;
    els.set.onchange = updateRules;
    fillSets();
  }

  function updateRules() {
    if (!els.rulesCount) return;
    const lv = Number(els.level.value);
    const entry = ((state.catalog && state.catalog.exams) || []).find(function (row) {
      return Number(row.level) === lv && Number(row.set) === Number(els.set.value);
    });
    const count = (entry && (entry.written_item_count || entry.item_count)) || "";
    const hasWriting = lv !== 1;
    els.rulesCount.textContent = "本试卷为笔试，共" + count + "题，不含口试。" + (hasWriting ? "" : "本级没有书写部分。");
  }

  function renderNav() {
    els.nav.innerHTML = "";
    writtenSections().forEach(function (section) {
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
            const answered = item.scope.every(function (n) { return isAnswered(n); });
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
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function pinyinHtml(pinyin) {
    if (!pinyin) return "";
    const lines = Array.isArray(pinyin) ? pinyin : [pinyin];
    return "<div class='pinyin'>" + lines.map(escapeHtml).join("<br>") + "</div>";
  }

  function imageSrc(rel) {
    return Data.imageUrl(state.entry, rel);
  }

  function currentExample(bundle) {
    const part = bundle.part;
    if (part.blocks) {
      const block = part.blocks.find(function (b) {
        return bundle.item.number >= b.item_range[0] && bundle.item.number <= b.item_range[1];
      });
      if (block && block.example && bundle.item.number === block.item_range[0]) return block.example;
    }
    if (bundle.item.type === "部件选择填空" || bundle.item.image_partial) return null;
    if (part.example && bundle.item.number === part.item_range[0]) return part.example;
    if (part.banks) {
      const bank = part.banks.find(function (b) {
        if (b.bank_id && bundle.item.bank_id) return b.bank_id === bundle.item.bank_id;
        return b.item_range && bundle.item.number >= b.item_range[0] && bundle.item.number <= b.item_range[1];
      });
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
    if (example.lines) html += "<p>" + example.lines.map(escapeHtml).join("<br>") + "</p>";
    if (example.stem_pinyin) html += pinyinHtml(example.stem_pinyin);
    if (example.stem) html += "<p>" + escapeHtml(example.stem) + "</p>";
    if (example.pinyin) html += pinyinHtml(example.pinyin);
    if (example.hint) html += "<p>提示词：<span class='hint-word'>" + escapeHtml(example.hint) + "</span></p>";
    if (example.pictures) {
      example.pictures.forEach(function (pic) {
        html += "<img class='picture' src='" + escapeHtml(imageSrc(pic)) + "' alt='例题图片'>";
      });
    }
    if (example.paragraphs) {
      example.paragraphs.forEach(function (para) {
        html += "<p>" + escapeHtml(para.letter || "") + " " + escapeHtml(para.text || para) + "</p>";
      });
    }
    if (example.options) {
      html += "<div class='example-options'>";
      example.options.forEach(function (op) {
        html += "<div>" + escapeHtml(op.letter) + " ";
        if (op.image) html += "<img class='picture picture-sm' src='" + escapeHtml(imageSrc(op.image)) + "' alt='" + escapeHtml(op.letter) + "'>";
        if (op.pinyin) html += pinyinHtml(op.pinyin);
        html += escapeHtml(op.text || "") + "</div>";
      });
      html += "</div>";
    }
    if (example.questions) {
      example.questions.forEach(function (q) {
        html += "<p>" + escapeHtml(q.stem) + "</p><p>" + q.options.map(function (op) { return op.letter + " " + escapeHtml(op.text); }).join("　") + "</p>";
      });
    }
    if (example.prompt) html += "<p>" + escapeHtml(example.prompt) + "</p>";
    if (example.answer) html += "<p>例题答案：" + escapeHtml(example.answer) + (example.answer_text ? " " + escapeHtml(example.answer_text) : "") + (example.completed_character ? " " + escapeHtml(example.completed_character) : "") + "</p>";
    if (example.correct_order) html += "<p>例题顺序：" + escapeHtml(example.correct_order.join ? example.correct_order.join("") : example.correct_order) + "</p>";
    if (example.model_answer) html += "<p>参考：" + escapeHtml(example.model_answer) + "</p>";
    html += "</div>";
    return html;
  }

  function optionInner(op) {
    let html = "<span class='letter'>" + escapeHtml(op.letter) + "</span><span class='option-body'>";
    if (op.pinyin) html += pinyinHtml(op.pinyin);
    if (op.image) html += "<img class='picture option-picture' src='" + escapeHtml(imageSrc(op.image)) + "' alt='选项" + escapeHtml(op.letter) + "'>";
    if (op.text) html += "<span>" + escapeHtml(op.text) + "</span>";
    html += "</span>";
    return html;
  }

  function renderOptions(item) {
    const wrap = document.createElement("div");
    const pictureOnly = (item.options || []).some(function (op) { return op.image; }) && (item.options || []).every(function (op) { return !op.text; });
    wrap.className = "options" + (pictureOnly ? " picture-options" : "");
    (item.options || []).forEach(function (op) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "option" + (state.answers[item.number] === op.letter ? " selected" : "");
      btn.innerHTML = optionInner(op);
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
    return (part.banks || []).find(function (b) {
      if (item.bank_id) return b.bank_id === item.bank_id;
      return b.item_range && item.number >= b.item_range[0] && item.number <= b.item_range[1];
    }) || null;
  }

  function itemsInRange(range) {
    return state.items.filter(function (b) { return b.item.number >= range[0] && b.item.number <= range[1]; });
  }

  function usedLetters(bank) {
    const used = {};
    const range = bank.item_range || [0, 0];
    itemsInRange(range).forEach(function (b) {
      const letter = state.answers[b.item.number];
      if (letter) used[letter] = b.item.number;
    });
    return used;
  }

  function chooseBankLetter(item, letter, exclusive) {
    const bank = bankFor(item) || { item_range: [item.number, item.number] };
    if (exclusive !== false) {
      const used = usedLetters(bank);
      if (used[letter] && used[letter] !== item.number) delete state.answers[used[letter]];
    }
    state.answers[item.number] = letter;
    persist();
    renderAll();
  }

  function blankMarkers(item) {
    const markers = [];
    if (item.blank) markers.push(item.blank);
    markers.push("（ ）", "（）", "（　　）", "（  ）", "＿＿", "___" + item.number + "___", "__" + item.number + "__", "（" + item.number + "）____________", "（" + item.number + "）");
    return markers;
  }

  function fillBlankHtml(text, item, replacement) {
    let html = escapeHtml(text || "");
    const markers = blankMarkers(item);
    for (let i = 0; i < markers.length; i += 1) {
      const raw = markers[i];
      const escaped = escapeHtml(raw);
      if (html.indexOf(escaped) !== -1) {
        return html.replace(escaped, "<span class='blank-slot'>" + replacement + "</span>");
      }
    }
    return html;
  }

  function chosenBankText(bank, letter) {
    if (!letter || !bank) return "";
    const op = (bank.options || []).find(function (row) { return row.letter === letter; });
    return op ? (op.text || letter) : letter;
  }

  function renderBankButtons(bank, item, picture) {
    const used = usedLetters(bank);
    const bankEl = document.createElement("div");
    bankEl.className = picture ? "bank picture-bank" : "bank";
    (bank.options || []).forEach(function (op) {
      const btn = document.createElement("button");
      btn.type = "button";
      if (picture || op.image) {
        btn.className = "picture-choice";
        btn.innerHTML = "<strong>" + escapeHtml(op.letter) + "</strong>" + (op.image ? "<img class='picture' src='" + escapeHtml(imageSrc(op.image)) + "' alt='选项" + escapeHtml(op.letter) + "'>" : "");
      } else {
        btn.innerHTML = "<strong>" + escapeHtml(op.letter) + "</strong> " + (op.pinyin ? "<span class='pinyin'>" + escapeHtml(op.pinyin) + "</span> " : "") + escapeHtml(op.text || "");
      }
      if (used[op.letter]) btn.classList.add("used");
      if (state.answers[item.number] === op.letter) btn.classList.add("selected");
      btn.onclick = function () { chooseBankLetter(item, op.letter, true); };
      bankEl.appendChild(btn);
    });
    return bankEl;
  }

  function renderSharedBank(bundle, picture) {
    const item = bundle.item;
    const bank = bankFor(item);
    const box = document.createElement("div");
    if (!bank) {
      box.appendChild(renderOptions(item));
      return box;
    }
    if (bank.pictures) {
      bank.pictures.forEach(function (pic) {
        const img = document.createElement("img");
        img.className = "picture";
        img.src = imageSrc(pic);
        img.alt = "题组图片";
        box.appendChild(img);
      });
    }
    if (bundle.section.id !== "listening" || item.stem_printed) {
      if (item.stem_pinyin) box.insertAdjacentHTML("beforeend", pinyinHtml(item.stem_pinyin));
      if (item.stem) {
        const stem = document.createElement("p");
        stem.className = "printed-stem";
        stem.textContent = item.stem;
        box.appendChild(stem);
      }
    }
    box.appendChild(renderBankButtons(bank, item, picture));
    itemsInRange(bank.item_range).forEach(function (b) {
      const row = document.createElement("div");
      row.className = "fill-item" + (b.item.number === item.number ? " current" : "");
      const chosen = state.answers[b.item.number];
      const word = chosen ? chosenBankText(bank, chosen) : "";
      const showStem = bundle.section.id !== "listening" || b.item.stem_printed;
      let stemHtml = "";
      if (showStem) {
        stemHtml = fillBlankHtml(b.item.stem || "", b.item, word ? escapeHtml(word) : "　　");
        if ((b.item.stem || "").indexOf("（") === -1 && (b.item.stem || "").indexOf("_") === -1 && (b.item.stem || "").indexOf("＿") === -1) {
          stemHtml = escapeHtml(b.item.stem || "") + " <span class='blank-slot'>" + (chosen ? escapeHtml(chosen + (word && word !== chosen ? " " + word : "")) : "　　") + "</span>";
        }
      } else {
        stemHtml = "听录音后选择。<span class='blank-slot'>" + (chosen ? escapeHtml(chosen) : "　　") + "</span>";
      }
      row.innerHTML = (showStem && b.item.stem_pinyin ? pinyinHtml(b.item.stem_pinyin) : "") + "<strong>" + b.item.number + ".</strong> " + stemHtml;
      row.onclick = function () { goTo(b.item.number); };
      box.appendChild(row);
    });
    return box;
  }

  function renderWordBank(bundle) {
    return renderSharedBank(bundle, false);
  }

  function renderSentenceBank(bundle) {
    const item = bundle.item;
    const bank = bankFor(item);
    const box = document.createElement("div");
    if (!bank) return box;
    const used = usedLetters(bank);
    let passage = escapeHtml(bank.passage || item.passage || "");
    itemsInRange(bank.item_range).forEach(function (b) {
      const chosen = state.answers[b.item.number];
      const text = chosen ? (chosenBankText(bank, chosen) || chosen) : "____________";
      const marker = "（" + b.item.number + "）____________";
      if (passage.indexOf(marker) !== -1) {
        passage = passage.replace(marker, "（" + b.item.number + "）<span class='blank-slot'>" + escapeHtml(text) + "</span>");
      }
    });
    if (bank.pictures) {
      bank.pictures.forEach(function (pic) {
        const img = document.createElement("img");
        img.className = "picture";
        img.src = imageSrc(pic);
        img.alt = "阅读图片";
        box.appendChild(img);
      });
    }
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
      btn.onclick = function () { chooseBankLetter(item, op.letter, true); };
      bankEl.appendChild(btn);
    });
    box.appendChild(bankEl);
    const hint = document.createElement("p");
    hint.className = "status-line";
    hint.textContent = bank.distractor ? ("请为第" + item.number + "空选择句子。有一个选项是多余的。") : ("请为第" + item.number + "空选择句子。每个选项只能用一次。");
    box.appendChild(hint);
    return box;
  }

  function renderCloze(bundle) {
    const item = bundle.item;
    const bank = bankFor(item);
    const box = document.createElement("div");
    const range = (bank && bank.item_range) || item.scope || [item.number, item.number];
    let passage = escapeHtml((bank && bank.passage) || item.passage || "");
    itemsInRange(range).forEach(function (b) {
      const chosen = state.answers[b.item.number];
      const op = chosen ? ((b.item.options || []).find(function (row) { return row.letter === chosen; }) || {}) : {};
      const text = chosen ? (op.text || chosen) : "____";
      ["___" + b.item.number + "___", "__" + b.item.number + "__", "（" + b.item.number + "）"].forEach(function (marker) {
        if (passage.indexOf(marker) !== -1) {
          passage = passage.split(marker).join("<span class='blank-slot'>" + escapeHtml(text) + "</span>");
        }
      });
    });
    const p = document.createElement("div");
    p.className = "passage";
    p.innerHTML = passage;
    box.appendChild(p);
    const stem = document.createElement("p");
    stem.innerHTML = "<strong>第" + item.number + "空</strong>";
    box.appendChild(stem);
    box.appendChild(renderOptions(item));
    return box;
  }

  function orderBlock(item) {
    const part = itemBundle(item.number).part;
    return (part.blocks || []).find(function (b) {
      return item.number >= b.item_range[0] && item.number <= b.item_range[1];
    }) || null;
  }

  function renderOrder(bundle) {
    const item = bundle.item;
    const block = orderBlock(item);
    const box = document.createElement("div");
    const paragraphs = (block && block.paragraphs) || [];
    paragraphs.forEach(function (para) {
      const row = document.createElement("div");
      row.className = "fill-item";
      const letter = para.letter || "";
      const text = para.text || para;
      row.innerHTML = "<strong>" + escapeHtml(letter) + "</strong> " + escapeHtml(text);
      box.appendChild(row);
    });
    const used = {};
    const range = (block && block.item_range) || [item.number, item.number];
    itemsInRange(range).forEach(function (b) {
      if (state.answers[b.item.number]) used[state.answers[b.item.number]] = b.item.number;
    });
    const bankEl = document.createElement("div");
    bankEl.className = "bank";
    (item.options || []).forEach(function (op) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.textContent = op.letter;
      if (used[op.letter]) btn.classList.add("used");
      if (state.answers[item.number] === op.letter) btn.classList.add("selected");
      btn.onclick = function () {
        if (used[op.letter] && used[op.letter] !== item.number) delete state.answers[used[op.letter]];
        state.answers[item.number] = op.letter;
        persist();
        renderAll();
      };
      bankEl.appendChild(btn);
    });
    box.appendChild(bankEl);
    itemsInRange(range).forEach(function (b) {
      const row = document.createElement("div");
      row.className = "fill-item" + (b.item.number === item.number ? " current" : "");
      const chosen = state.answers[b.item.number] || "　";
      row.innerHTML = "<strong>第" + (b.item.position || "") + "段（第" + b.item.number + "题）</strong> <span class='blank-slot'>" + escapeHtml(chosen) + "</span>";
      row.onclick = function () { goTo(b.item.number); };
      box.appendChild(row);
    });
    return box;
  }

  function renderReadingMcq(bundle) {
    const item = bundle.item;
    const box = document.createElement("div");
    if (item.pictures && item.pictures.length) {
      item.pictures.forEach(function (pic) {
        const img = document.createElement("img");
        img.className = "picture";
        img.src = imageSrc(pic);
        img.alt = "第" + item.number + "题图片";
        box.appendChild(img);
      });
    }
    if (item.passage_title) {
      const title = document.createElement("h3");
      title.className = "passage-title";
      title.textContent = item.passage_title;
      box.appendChild(title);
    }
    if (item.passage) {
      const p = document.createElement("div");
      p.className = "passage";
      p.innerHTML = (item.passage_pinyin ? pinyinHtml(item.passage_pinyin) : "") + escapeHtml(item.passage);
      box.appendChild(p);
    }
    const stem = document.createElement("p");
    stem.innerHTML = (item.stem_pinyin ? pinyinHtml(item.stem_pinyin) : "") + "<strong>" + escapeHtml(item.stem_printed_marker || "") + " " + escapeHtml(item.stem) + "</strong>";
    box.appendChild(stem);
    box.appendChild(renderOptions(item));
    return box;
  }

  function countChars(text) {
    return Array.from(String(text || "").replace(/\s/g, "")).length;
  }

  function isEssayItem(item) {
    return Boolean(item.min_chars) || item.type === "写短文" || item.type === "看图写作" || item.type === "话题作文" || item.type === "应用文写作";
  }

  function isComponentFill(item, part) {
    return item.type === "部件选择填空" || Boolean(item.image_partial);
  }

  function renderComponentFill(bundle) {
    const part = bundle.part;
    const box = document.createElement("div");
    box.className = "component-fill";
    const bank = part.bank || bundle.item.options || [];
    const bankRow = document.createElement("div");
    bankRow.className = "component-bank";
    bank.forEach(function (op) {
      const span = document.createElement("span");
      span.textContent = op.letter + " " + (op.text || "");
      bankRow.appendChild(span);
    });
    box.appendChild(bankRow);

    const example = part.example;
    if (example) {
      const row = document.createElement("div");
      row.className = "component-fill-row";
      const label = document.createElement("div");
      label.className = "component-fill-label";
      label.textContent = example.label || "例如";
      const images = document.createElement("div");
      images.className = "component-fill-images";
      if (example.image_partial) {
        const partial = document.createElement("img");
        partial.src = imageSrc(example.image_partial);
        partial.alt = "例题";
        images.appendChild(partial);
      }
      const arrow = document.createElement("span");
      arrow.className = "component-arrow";
      arrow.textContent = "⇢";
      images.appendChild(arrow);
      if (example.image_completed) {
        const done = document.createElement("img");
        done.src = imageSrc(example.image_completed);
        done.alt = "例题答案";
        images.appendChild(done);
      }
      const ans = document.createElement("div");
      ans.className = "component-answer-box";
      ans.textContent = example.answer || "";
      row.appendChild(label);
      row.appendChild(images);
      row.appendChild(ans);
      box.appendChild(row);
    }

    (part.items || []).forEach(function (item) {
      const row = document.createElement("div");
      row.className = "component-fill-row" + (item.number === state.current ? " current" : "");
      row.onclick = function () { goTo(item.number); };
      const label = document.createElement("div");
      label.className = "component-fill-label";
      label.textContent = item.number + ".";
      const images = document.createElement("div");
      images.className = "component-fill-images";
      if (item.image_partial) {
        const partial = document.createElement("img");
        partial.src = imageSrc(item.image_partial);
        partial.alt = "第" + item.number + "题";
        images.appendChild(partial);
      }
      const picks = document.createElement("div");
      picks.className = "component-letter-picks";
      (item.options || bank).forEach(function (op) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.textContent = op.letter;
        btn.title = op.letter + " " + (op.text || "");
        if (state.answers[item.number] === op.letter) btn.classList.add("selected");
        btn.onclick = function (ev) {
          ev.stopPropagation();
          state.answers[item.number] = op.letter;
          state.current = item.number;
          persist();
          renderAll();
        };
        picks.appendChild(btn);
      });
      row.appendChild(label);
      row.appendChild(images);
      row.appendChild(picks);
      box.appendChild(row);
    });
    return box;
  }

  function renderComponentWriting(bundle) {
    const item = bundle.item;
    const box = document.createElement("div");
    if (item.pinyin) box.insertAdjacentHTML("beforeend", pinyinHtml(item.pinyin));
    const layout = document.createElement("div");
    layout.className = "component-layout " + (item.layout || "left_right");
    const given = document.createElement("div");
    given.className = "component-cell given";
    given.textContent = item.given_component || "";
    const missing = document.createElement("div");
    missing.className = "component-cell missing";
    const chosen = (item.options || []).find(function (op) { return op.letter === state.answers[item.number]; });
    missing.textContent = chosen ? chosen.text : "？";
    if (item.missing_position === "left" || item.missing_position === "top") {
      layout.appendChild(missing);
      layout.appendChild(given);
    } else {
      layout.appendChild(given);
      layout.appendChild(missing);
    }
    box.appendChild(layout);
    box.appendChild(renderOptions(item));
    const label = document.createElement("p");
    label.textContent = "请写出完整的汉字：";
    box.appendChild(label);
    const input = document.createElement("input");
    input.className = "text-input";
    input.type = "text";
    input.lang = "zh-CN";
    input.autocomplete = "off";
    input.maxLength = 4;
    input.placeholder = "写出完整汉字";
    input.value = state.texts[item.number] || "";
    input.addEventListener("input", function () {
      state.texts[item.number] = input.value;
      persist();
      renderNav();
    });
    box.appendChild(input);
    return box;
  }

  function renderPinyinWord(bundle) {
    const item = bundle.item;
    const box = document.createElement("div");
    if (item.pinyin) box.insertAdjacentHTML("beforeend", pinyinHtml(item.pinyin));
    const stem = document.createElement("p");
    stem.className = "passage";
    stem.textContent = item.stem || "";
    box.appendChild(stem);
    const input = document.createElement("input");
    input.className = "text-input";
    input.type = "text";
    input.lang = "zh-CN";
    input.autocomplete = "off";
    input.placeholder = "请根据拼音写出汉字";
    input.value = state.texts[item.number] || "";
    input.addEventListener("input", function () {
      state.texts[item.number] = input.value;
      persist();
      renderNav();
    });
    box.appendChild(input);
    return box;
  }

  function renderWriting(bundle) {
    const item = bundle.item;
    const box = document.createElement("div");
    if (item.pictures && item.pictures[0]) {
      item.pictures.forEach(function (pic) {
        const img = document.createElement("img");
        img.className = "picture";
        img.src = imageSrc(pic);
        img.alt = "第" + item.number + "题图片";
        box.appendChild(img);
      });
    }
    if (item.hint) {
      const hint = document.createElement("p");
      hint.innerHTML = "提示词：<span class='hint-word'>" + escapeHtml(item.hint) + "</span>";
      box.appendChild(hint);
    }
    if (item.printed_task || item.prompt || item.stem) {
      const prompt = document.createElement("p");
      prompt.textContent = item.prompt || item.printed_task || item.stem;
      box.appendChild(prompt);
    }
    if (isEssayItem(item)) {
      const area = document.createElement("textarea");
      area.className = "essay";
      area.lang = "zh-CN";
      area.value = state.texts[item.number] || "";
      area.placeholder = "请在此输入作文";
      const counter = document.createElement("div");
      counter.className = "counter";
      const minChars = item.min_chars || 80;
      function refresh() {
        const n = countChars(area.value);
        counter.textContent = "已写 " + n + " 字（不少于 " + minChars + " 字）";
        counter.classList.toggle("short", n < minChars);
      }
      area.addEventListener("input", function () {
        state.texts[item.number] = area.value;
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

  function renderPrintedStem(item) {
    const box = document.createElement("div");
    if (item.stem_pinyin) box.insertAdjacentHTML("beforeend", pinyinHtml(item.stem_pinyin));
    if (item.stem) {
      const p = document.createElement("p");
      p.className = "printed-stem";
      p.textContent = item.stem;
      box.appendChild(p);
    }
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
    meta.innerHTML = "<span>" + section.name + " · " + part.name + "</span><span>第 " + item.number + " 题 / 共 " + writtenCount() + " 题</span>";
    els.question.appendChild(meta);

    if (section.id === "listening") {
      const banner = document.createElement("div");
      banner.className = "audio-banner";
      const left = document.createElement("span");
      left.textContent = state.practice ? "练习模式：可重听、可跳题。" : "听力音频只播放一次，题目会按录音进度自动切换。";
      banner.appendChild(left);
      if (state.practice) {
        const replay = document.createElement("button");
        replay.type = "button";
        replay.className = "btn btn-ghost";
        replay.textContent = "重播本题";
        replay.onclick = function () { playQuestionSegment(state.current); };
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

    if (!isComponentFill(item, part)) {
      const num = document.createElement("div");
      num.className = "q-number";
      num.textContent = String(item.number);
      els.question.appendChild(num);
    }

    const showStem = section.id !== "listening" || item.stem_printed;
    if (showStem && item.type !== "reading_mcq" && item.type !== "部件选择写汉字" && item.type !== "部件选择填空" && item.type !== "拼音写词语" && item.type !== "拼音写汉字" && !isOpenWriting(item) && item.type !== "选词填空" && item.type !== "选句填空" && item.type !== "段落排序" && item.type !== "picture_bank_choice" && item.type !== "response_bank_choice" && item.type !== "句子匹配") {
      els.question.appendChild(renderPrintedStem(item));
    }

    if (isComponentFill(item, part)) {
      els.question.appendChild(renderComponentFill(bundle));
    } else if (item.type === "picture_choice" || item.type === "dialogue_mcq" || item.type === "passage_mcq" || item.type === "question_response_mcq" || item.type === "sentence_question_mcq") {
      els.question.appendChild(renderOptions(item));
    } else if (item.type === "picture_bank_choice") {
      els.question.appendChild(renderSharedBank(bundle, true));
    } else if (item.type === "response_bank_choice" || item.type === "句子匹配" || item.type === "选词填空") {
      if (item.type === "选词填空" && !item.bank_id) els.question.appendChild(renderCloze(bundle));
      else els.question.appendChild(renderWordBank(bundle));
    } else if (item.type === "reading_mcq") {
      els.question.appendChild(renderReadingMcq(bundle));
    } else if (item.type === "选句填空") {
      els.question.appendChild(renderSentenceBank(bundle));
    } else if (item.type === "段落排序") {
      els.question.appendChild(renderOrder(bundle));
    } else if (item.type === "部件选择写汉字") {
      els.question.appendChild(renderComponentWriting(bundle));
    } else if (item.type === "拼音写词语" || item.type === "拼音写汉字") {
      els.question.appendChild(renderPinyinWord(bundle));
    } else {
      els.question.appendChild(renderWriting(bundle));
    }
  }

  function renderPager() {
    const prevNum = state.current - 1;
    const nextNum = state.current + 1;
    const prevOk = prevNum >= 1 && (state.practice || sectionOf(prevNum) === state.sectionId);
    const nextOk = nextNum <= writtenCount() && (state.practice || sectionOf(nextNum) === state.sectionId);
    els.prev.disabled = !prevOk;
    els.next.disabled = !nextOk;
    els.prev.style.visibility = prevOk ? "visible" : "hidden";
  }

  function renderTimers() {
    els.timer.textContent = "剩余 " + formatTime(state.totalLeft);
    els.timer.classList.toggle("warn", state.totalLeft <= 300);
    const left = state.sectionLeft[state.sectionId] || 0;
    const section = sectionById(state.sectionId);
    els.sectionTimer.textContent = ((section && section.name) || "") + " " + formatTime(left);
  }

  function renderAll() {
    renderNav();
    renderSide();
    renderQuestion();
    renderPager();
    renderTimers();
  }

  function goTo(number) {
    number = Math.max(1, Math.min(writtenCount(), number));
    const sid = sectionOf(number);
    if (!state.practice && sectionLocked(sid)) {
      alert(sectionById("writing") ? "听力结束后才能进入阅读和书写部分。" : "听力结束后才能进入阅读部分。");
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
    if (state.practice && sid === "listening") playQuestionSegment(number);
  }

  function openSheet() {
    let html = "<h2>答题卡</h2><table class='sheet-table'><thead><tr><th>题号</th><th>状态</th><th>题号</th><th>状态</th></tr></thead><tbody>";
    for (let i = 1; i <= writtenCount(); i += 2) {
      html += "<tr>";
      [i, i + 1].forEach(function (n) {
        if (n > writtenCount()) {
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
    for (let i = 1; i <= writtenCount(); i += 1) {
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
    const grade = Score.gradeObjective(state.exam, state.answers, state.texts);
    const result = {
      name: state.name,
      practice: state.practice,
      answers: state.answers,
      texts: state.texts,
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
      if (sectionById("writing")) enterSection("writing", firstNumber("writing"));
      else submitExam(true);
    } else {
      submitExam(true);
    }
  }

  function enterSection(sectionId, first) {
    state.sectionId = sectionId;
    state.current = first;
    persist();
    renderAll();
  }

  function finishListening() {
    if (state.listeningDone) return;
    state.listeningDone = true;
    state.audioPhase = "listening-done";
    audio.pause();
    enterSection("reading", firstNumber("reading"));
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
    const parts = listeningPartNumbers();
    const part = state.listenPart || parts[0] || 1;
    const track = trackByFilePart(part);
    playTrack(track, resume ? state.lastAudioTime : 0);
  }

  function listeningTrackItems(partTrack) {
    return state.items.filter(function (bundle) {
      return bundle.section.id === "listening" && bundle.item.audio && bundle.item.audio.part_track === partTrack;
    });
  }

  function questionSegment(number) {
    const bundle = itemBundle(number);
    if (!bundle || bundle.section.id !== "listening") return null;
    const info = bundle.item.audio || {};
    const partTrack = info.part_track || bundle.part.audio_track;
    if (!partTrack) return null;
    const peers = listeningTrackItems(partTrack);
    const index = peers.findIndex(function (row) { return row.item.number === number; });
    let start = info.part_track_start_sec;
    if (start == null && index > 0) {
      const prev = peers[index - 1].item.audio || {};
      start = prev.part_track_start_sec;
    }
    if (start == null) start = 0;
    let end = null;
    if (index >= 0 && index + 1 < peers.length) {
      const next = peers[index + 1].item.audio || {};
      end = next.part_track_start_sec;
      if (end == null && index + 2 < peers.length) {
        end = (peers[index + 2].item.audio || {}).part_track_start_sec;
      }
    }
    const partNumber = Number(String(partTrack).replace("part", "")) || 1;
    const track = trackByFilePart(partNumber);
    if (end == null && track && track.duration_sec) end = track.duration_sec;
    return {
      track: track,
      partNumber: partNumber,
      start: Number(start) || 0,
      end: end == null ? null : Number(end)
    };
  }

  async function playQuestionSegment(number) {
    if (!state.practice) return;
    const segment = questionSegment(number);
    if (!segment || !segment.track) return;
    state.segmentActive = true;
    state.segmentEnd = segment.end;
    state.listenPart = segment.partNumber;
    state.audioPhase = "listening";
    const src = Data.audioSrc(segment.track);
    state.switchingTrack = true;
    const currentSrc = audio.getAttribute("src") || "";
    if (currentSrc.indexOf(src) === -1 && String(audio.src).indexOf(src) === -1) {
      audio.src = src;
      await new Promise(function (resolve) {
        if (audio.readyState >= 1) resolve();
        else audio.addEventListener("loadedmetadata", resolve, { once: true });
      });
    } else if (audio.readyState < 1) {
      await new Promise(function (resolve) {
        audio.addEventListener("loadedmetadata", resolve, { once: true });
      });
    }
    try { audio.currentTime = segment.start; } catch (err) {}
    state.lastAudioTime = segment.start;
    state.switchingTrack = false;
    try {
      await audio.play();
      els.overlay.classList.add("hidden");
    } catch (err) {
      els.overlay.classList.remove("hidden");
      els.overlayBtn.onclick = function () { playQuestionSegment(number); };
    }
  }

  audio.addEventListener("timeupdate", function () {
    if (state.practice) {
      state.lastAudioTime = audio.currentTime;
      if (state.segmentActive && state.segmentEnd != null && audio.currentTime >= state.segmentEnd - 0.04) {
        audio.pause();
        try { audio.currentTime = state.segmentEnd; } catch (err) {}
        state.segmentActive = false;
        state.lastAudioTime = audio.currentTime;
      }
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
  });

  audio.addEventListener("seeking", function () {
    if (!state.practice && !state.switchingTrack && Math.abs(audio.currentTime - state.lastAudioTime) > 0.6) {
      audio.currentTime = state.lastAudioTime;
    }
  });

  audio.addEventListener("pause", function () {
    if (state.practice || state.switchingTrack || state.submitted) return;
    if (!audio.ended && state.audioPhase === "listening") {
      audio.play().catch(function () {});
    }
  });

  audio.addEventListener("ended", function () {
    if (state.audioPhase === "listening") {
      const parts = listeningPartNumbers();
      const idx = parts.indexOf(state.listenPart);
      if (idx >= 0 && idx + 1 < parts.length) {
        state.listenPart = parts[idx + 1];
        state.current = firstListeningNumber(state.listenPart);
        persist();
        playTrack(trackByFilePart(state.listenPart), 0);
        renderAll();
      } else {
        finishListening();
      }
    }
  });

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
      if (needsAccess(Number(els.level.value), Number(els.set.value))) {
        showAccessGate();
        return;
      }
      const packed = await Data.loadExam(Number(els.level.value), Number(els.set.value), state.catalog);
      const track = ((packed.exam.audio && packed.exam.audio.tracks) || []).find(function (t) {
        return t.file && t.file.indexOf("-part1.mp3") !== -1;
      });
      const sample = new Audio(Data.audioSrc(track) || "hsk4-set01-part1.mp3");
      sample.currentTime = 0;
      await sample.play();
      setTimeout(function () { sample.pause(); }, 3500);
      els.startStatus.textContent = "如果能听到提示音和试音片段，说明耳机正常。";
    } catch (err) {
      if (accessDenied(err)) {
        showAccessGate(err.code === "FORBIDDEN" ? "이용코드가 유효하지 않습니다. 다시 입력하세요." : "");
        return;
      }
      els.startStatus.textContent = "请点击后再试一次耳机测试。";
    }
  }

  function loadExamState(packed) {
    state.packed = packed;
    state.exam = packed.exam;
    state.entry = packed.entry;
    state.items = Data.flattenItems(state.exam).filter(function (b) { return b.section.id !== "speaking"; });
    state.byNumber = {};
    state.items.forEach(function (b) { state.byNumber[b.item.number] = b; });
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

  async function beginExam(fromRestore) {
    state.level = Number(els.level.value);
    state.set = Number(els.set.value);
    if (needsAccess(state.level, state.set)) {
      showAccessGate();
      return;
    }
    state.name = els.name.value.trim();
    state.practice = els.practice.checked;
    localStorage.setItem("hsk-exam-name", state.name);
    try {
      loadExamState(await Data.loadExam(state.level, state.set, state.catalog));
    } catch (err) {
      if (accessDenied(err)) {
        showAccessGate(err.code === "FORBIDDEN" ? "이용코드가 유효하지 않습니다. 다시 입력하세요." : "");
        return;
      }
      throw err;
    }
    if (!fromRestore) {
      state.answers = {};
      state.texts = {};
      state.current = 1;
      state.listeningDone = Boolean(state.practice);
      state.sectionId = "listening";
      state.sectionLeft = defaultSectionTimes();
      state.totalLeft = totalSeconds();
      state.listenPart = listeningPartNumbers()[0] || 1;
      state.lastAudioTime = 0;
    }
    state.started = true;
    showExam();
    persist();
    startTimer();
    if (state.sectionId === "listening") startListeningAudio(fromRestore);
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
    updateRules();
    const savedName = localStorage.getItem("hsk-exam-name") || "";
    els.name.value = savedName;
    if (needsAccess(level, set)) {
      showAccessGate();
      return;
    }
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
        try {
          loadExamState(await Data.loadExam(level, set, state.catalog));
        } catch (err) {
          if (accessDenied(err)) {
            showAccessGate(err.code === "FORBIDDEN" ? "이용코드가 유효하지 않습니다. 다시 입력하세요." : "");
            return;
          }
          throw err;
        }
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
    if (accessDenied(err)) {
      showAccessGate(err.code === "FORBIDDEN" ? "이용코드가 유효하지 않습니다. 다시 입력하세요." : "");
      return;
    }
    els.startStatus.textContent = "试卷加载失败：" + err.message;
  });
})();
