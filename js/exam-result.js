(function () {
  const Data = window.HskExamData;
  const Store = window.HskExamStore;
  const Score = window.HskExamScore;
  const root = document.getElementById("result-root");
  const LEVEL_NAMES = { 1: "一级", 2: "二级", 3: "三级", 4: "四级", 5: "五级", 6: "六级" };
  const SET_NAMES = ["", "第一套", "第二套", "第三套", "第四套", "第五套", "第六套", "第七套", "第八套", "第九套", "第十套"];

  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function optionOf(item, letter) {
    return (item.options || []).find(function (row) { return row.letter === letter; }) || null;
  }

  function answerHtml(item, letter, text, entry) {
    if (!letter && !text) return "未作答";
    const op = optionOf(item, letter);
    let html = "";
    if (letter) html += escapeHtml(letter);
    if (op && op.image) html += " <img class='picture picture-sm' src='" + escapeHtml(Data.imageUrl(entry, op.image)) + "' alt='选项" + escapeHtml(letter) + "'>";
    if (op && op.text) html += " " + escapeHtml(op.text);
    else if (text) html += (letter ? " " : "") + escapeHtml(text);
    else if (!op && letter) html += "";
    if (text && item.answer_mode === "letter_and_character") html += "　" + escapeHtml(text);
    if (!letter && text) html = escapeHtml(text);
    return html || "未作答";
  }

  function picturesHtml(item, entry) {
    const pics = item.pictures || [];
    if (!pics.length) return "";
    return "<div class='result-pictures'>" + pics.map(function (pic) {
      return "<img class='picture' src='" + escapeHtml(Data.imageUrl(entry, pic)) + "' alt='第" + item.number + "题图片'>";
    }).join("") + "</div>";
  }

  function scoreBox(label, correct, total, percent, score) {
    return "<div class='score-box'>" + escapeHtml(label) + "<strong>" + correct + " / " + total + "</strong>正确率 " + percent + "%　折合 " + score + " 分</div>";
  }

  async function render() {
    const params = new URLSearchParams(location.search);
    const level = Number(params.get("level") || 4);
    const set = Number(params.get("set") || 1);
    let packed;
    try {
      packed = await Data.loadExam(level, set);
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
    const exam = packed.exam;
    const entry = packed.entry;
    const saved = Store.loadResult(level, set);
    if (!saved) {
      root.innerHTML = "<div class='card result-card'><h1>没有找到成绩</h1><p>请先完成并提交笔试试卷。</p><p><a href='exam.html?level=" + level + "&set=" + set + "'>返回考试</a></p></div>";
      return;
    }
    const grade = Score.gradeObjective(exam, saved.answers || {}, saved.texts || {});
    const items = Data.flattenItems(exam);
    const byNumber = {};
    items.forEach(function (b) { byNumber[b.item.number] = b.item; });
    const title = "HSK 3.0  /  " + (LEVEL_NAMES[level] || (level + "级")) + "  /  " + (SET_NAMES[set] || ("第" + set + "套"));

    let html = "<div class='card result-card'>";
    html += "<h1>笔试成绩报告</h1>";
    html += "<p>" + escapeHtml(title) + "</p>";
    html += "<p>" + escapeHtml(exam.title || "") + "</p>";
    html += "<p>考生：" + escapeHtml(saved.name || "未填写") + (saved.practice ? "　练习模式" : "") + (saved.auto ? "　到时自动交卷" : "") + "</p>";
    html += "<div class='score-grid'>";
    html += scoreBox("听力", grade.listeningCorrect, grade.listeningTotal, grade.listeningPercent, grade.listeningScore100);
    html += scoreBox("阅读", grade.readingCorrect, grade.readingTotal, grade.readingPercent, grade.readingScore100);
    if (grade.writingTotal) {
      html += scoreBox("书写客观题", grade.writingCorrect, grade.writingTotal, grade.writingPercent, grade.writingScore100);
    }
    html += scoreBox("客观题合计", grade.totalCorrect, grade.totalItems, grade.totalPercent, grade.totalScore100);
    const openItems = items.filter(function (b) { return Score.isOpenWriting(b.item); });
    if (openItems.length) {
      html += "<div class='score-box'>书写<strong>自评</strong>请对照参考答案检查</div>";
    }
    html += "</div>";
    html += "<p class='no-print'><button type='button' class='btn' id='print-btn'>打印 / 保存为 PDF</button> <a class='btn btn-ghost' href='exam.html?level=" + level + "&set=" + set + "' style='text-decoration:none;display:inline-block'>再考一次</a> <a href='exam-index.html'>返回目录</a></p>";
    html += "<h2>客观题明细（第" + (grade.rows[0] ? grade.rows[0].number : 1) + "–" + (grade.rows.length ? grade.rows[grade.rows.length - 1].number : 0) + "题）</h2>";
    html += "<table class='result-table'><thead><tr><th>题号</th><th>考生答案</th><th>正确答案</th><th>结果</th></tr></thead><tbody>";
    grade.rows.forEach(function (row) {
      const item = byNumber[row.number];
      html += "<tr class='" + (row.ok ? "right" : "wrong") + "'>";
      html += "<td>" + row.number + "</td>";
      html += "<td>" + answerHtml(item, row.answerMode === "text_input" ? "" : row.given, row.givenText, entry) + "</td>";
      html += "<td>" + answerHtml(item, row.answerMode === "text_input" ? "" : row.correct, row.correctText, entry) + "</td>";
      html += "<td>" + (row.ok ? "正确" : "错误") + "</td>";
      html += "</tr>";
      if (item.pictures && item.pictures.length) {
        html += "<tr class='" + (row.ok ? "right" : "wrong") + "'><td></td><td colspan='3'>" + picturesHtml(item, entry) + "</td></tr>";
      }
      if (item.image_completed || item.image_partial) {
        html += "<tr class='" + (row.ok ? "right" : "wrong") + "'><td></td><td colspan='3'>";
        if (item.image_partial) html += "<img class='picture' src='" + escapeHtml(Data.imageUrl(entry, item.image_partial)) + "' alt='第" + item.number + "题'> ";
        if (item.image_completed) html += "<img class='picture' src='" + escapeHtml(Data.imageUrl(entry, item.image_completed)) + "' alt='第" + item.number + "题完成'> ";
        html += "正确答案：" + escapeHtml(row.correct || "") + (item.completed_word || item.answer_text ? "　" + escapeHtml(item.completed_word || item.answer_text) : "");
        html += "</td></tr>";
      }
      if (!row.ok && row.section === "listening" && row.transcript && row.transcript.length) {
        html += "<tr class='wrong'><td></td><td colspan='3'>听力原文：<br>" + row.transcript.map(escapeHtml).join("<br>") + (item.stem ? "<br>" + escapeHtml(item.stem) : "") + "</td></tr>";
      }
    });
    html += "</tbody></table>";

    if (openItems.length) {
      html += "<h2>书写（第" + openItems[0].item.number + "–" + openItems[openItems.length - 1].item.number + "题）</h2>";
      openItems.forEach(function (bundle) {
        const item = bundle.item;
        const n = item.number;
        html += "<div class='open-block'><h3>第" + n + "题</h3>";
        html += picturesHtml(item, entry);
        if (item.hint) html += "<p>提示词：" + escapeHtml(item.hint) + "</p>";
        html += "<div class='two-col'>";
        html += "<div><strong>考生答案</strong><p>" + escapeHtml((saved.texts && saved.texts[n]) || "未作答") + "</p></div>";
        html += "<div><strong>参考答案</strong><p>" + ((item.model_answers || []).map(escapeHtml).join("<br>") || escapeHtml(item.model_answer || "")) + "</p></div>";
        html += "</div></div>";
      });
    }
    html += "</div>";
    root.innerHTML = html;
    document.getElementById("print-btn").onclick = function () { window.print(); };
  }

  render().catch(function (err) {
    root.innerHTML = "<div class='card result-card'><p>成绩页加载失败：" + escapeHtml(err.message) + "</p></div>";
  });
})();
