(function () {
  const Data = window.HskExamData;
  const Store = window.HskExamStore;
  const root = document.getElementById("result-root");

  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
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

  async function loadClip(level, set, bundle) {
    const oral = await Store.loadRecording(level, set, bundle.oralNumber, "oral");
    if (oral) return oral;
    return Store.loadRecording(level, set, bundle.item.number, "oral");
  }

  async function render() {
    const params = new URLSearchParams(location.search);
    const level = Number(params.get("level") || 4);
    const set = Number(params.get("set") || 1);
    let packed;
    try {
      packed = await Data.loadOralExam(level, set);
    } catch (err) {
      if (err && (err.code === "LOCKED" || err.code === "FORBIDDEN") && window.HskAccess) {
        root.innerHTML = "<div id='access-gate-root'></div>";
        window.HskAccess.renderGate(document.getElementById("access-gate-root"), {
          message: err.code === "FORBIDDEN" ? "이용코드가 유효하지 않습니다. 다시 입력하세요." : "",
          onSuccess: function () { location.reload(); }
        });
        return;
      }
      throw err;
    }
    const saved = Store.loadOralResult(level, set);
    if (!saved) {
      root.innerHTML = "<div class='card result-card'><h1>没有找到口试结果</h1><p>请先完成口试。</p><p><a href='oral.html?level=" + level + "&set=" + set + "'>返回口试</a></p></div>";
      return;
    }
    const items = collectOralItems(packed.exam);
    let html = "<div class='card result-card'>";
    html += "<h1>口试结果</h1>";
    html += "<p>HSK 3.0  /  " + escapeHtml((packed.entry && packed.entry.level_name) || "四级") + "  /  " + escapeHtml((packed.entry && packed.entry.set_name) || "第一套") + "口试</p>";
    html += "<p>考生：" + escapeHtml(saved.name || "未填写") + (saved.practice ? "　练习模式" : "") + "</p>";
    html += "<p>口试不自动评分。请播放自己的录音，并对照参考答案自查。录音可下载保存。</p>";
    html += "<p class='no-print'><a class='btn btn-ghost' href='oral.html?level=" + level + "&set=" + set + "' style='text-decoration:none;display:inline-block'>再考一次</a> <a href='exam-index.html'>返回目录</a></p>";
    html += "<div id='oral-results'></div></div>";
    root.innerHTML = html;
    const box = document.getElementById("oral-results");
    const introQuestions = [
      { key: "intro-name", title: "你好！你叫什么名字？" },
      { key: "intro-nationality", title: "你是哪国人？" },
      { key: "intro-serial", title: "你的序号是多少？" }
    ];
    const introHead = document.createElement("h2");
    introHead.textContent = "开场问题";
    box.appendChild(introHead);
    const introNote = document.createElement("p");
    introNote.textContent = "开场问题不计分，可回听自己的回答。";
    box.appendChild(introNote);
    for (let q = 0; q < introQuestions.length; q += 1) {
      const question = introQuestions[q];
      const block = document.createElement("div");
      block.className = "open-block";
      const title = document.createElement("h3");
      title.textContent = question.title;
      block.appendChild(title);
      const blob = await Store.loadRecording(level, set, question.key, "oral");
      if (blob) {
        const url = URL.createObjectURL(blob);
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = url;
        block.appendChild(audio);
      } else {
        const none = document.createElement("p");
        none.textContent = "无录音";
        block.appendChild(none);
      }
      box.appendChild(block);
    }
    for (let i = 0; i < items.length; i += 1) {
      const bundle = items[i];
      const item = bundle.item;
      const block = document.createElement("div");
      block.className = "open-block";
      const title = document.createElement("h3");
      title.textContent = "第" + bundle.oralNumber + "题　" + (item.question || item.stem || "");
      block.appendChild(title);
      const cols = document.createElement("div");
      cols.className = "two-col";
      const left = document.createElement("div");
      left.innerHTML = "<strong>考生录音</strong>";
      const blob = await loadClip(level, set, bundle);
      if (blob) {
        const url = URL.createObjectURL(blob);
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = url;
        left.appendChild(audio);
        const down = document.createElement("p");
        const link = document.createElement("a");
        link.href = url;
        link.download = "口试-第" + bundle.oralNumber + "题.webm";
        link.textContent = "下载本题录音";
        down.appendChild(link);
        left.appendChild(down);
      } else {
        const none = document.createElement("p");
        none.textContent = "无录音";
        left.appendChild(none);
      }
      const right = document.createElement("div");
      let rightHtml = "";
      if (item.transcript && item.transcript.length) {
        rightHtml += "<strong>听力原文</strong><p>" + item.transcript.map(escapeHtml).join("<br>") + "</p>";
      }
      rightHtml += "<strong>参考答案</strong><p>" + ((item.model_answers || []).map(escapeHtml).join("<br>")) + "</p>";
      right.innerHTML = rightHtml;
      cols.appendChild(left);
      cols.appendChild(right);
      block.appendChild(cols);
      box.appendChild(block);
    }
  }

  render().catch(function (err) {
    root.innerHTML = "<div class='card result-card'><p>口试结果页加载失败：" + escapeHtml(err.message) + "</p></div>";
  });
})();
