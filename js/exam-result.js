(function () {
  const Data = window.HskExamData;
  const Store = window.HskExamStore;
  const Score = window.HskExamScore;
  const root = document.getElementById("result-root");

  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (ch) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch];
    });
  }

  function optionText(item, letter) {
    if (!letter) return "未作答";
    const op = (item.options || []).find(function (row) { return row.letter === letter; });
    return op ? letter + " " + op.text : letter;
  }

  async function render() {
    const params = new URLSearchParams(location.search);
    const level = Number(params.get("level") || 4);
    const set = Number(params.get("set") || 1);
    const packed = await Data.loadExam(level, set);
    const exam = packed.exam;
    const saved = Store.loadResult(level, set);
    if (!saved) {
      root.innerHTML = "<div class='card result-card'><h1>没有找到成绩</h1><p>请先完成并提交试卷。</p><p><a href='exam.html?level=" + level + "&set=" + set + "'>返回考试</a></p></div>";
      return;
    }
    const grade = Score.gradeObjective(exam, saved.answers || {});
    const items = Data.flattenItems(exam);
    const byNumber = {};
    items.forEach(function (b) { byNumber[b.item.number] = b.item; });

    let html = "<div class='card result-card'>";
    html += "<h1>成绩报告</h1>";
    html += "<p>" + escapeHtml(exam.title) + "</p>";
    html += "<p>考生：" + escapeHtml(saved.name || "未填写") + (saved.practice ? "　练习模式" : "") + (saved.auto ? "　到时自动交卷" : "") + "</p>";
    html += "<div class='score-grid'>";
    html += "<div class='score-box'>听力<strong>" + grade.listeningCorrect + " / " + grade.listeningTotal + "</strong>正确率 " + grade.listeningPercent + "%　折合 " + grade.listeningScore100 + " 分</div>";
    html += "<div class='score-box'>阅读<strong>" + grade.readingCorrect + " / " + grade.readingTotal + "</strong>正确率 " + grade.readingPercent + "%　折合 " + grade.readingScore100 + " 分</div>";
    html += "<div class='score-box'>客观题合计<strong>" + grade.totalCorrect + " / " + grade.totalItems + "</strong>正确率 " + grade.totalPercent + "%　折合 " + grade.totalScore100 + " 分</div>";
    html += "<div class='score-box'>书写 / 口语<strong>自评</strong>请对照参考答案检查</div>";
    html += "</div>";
    html += "<p class='no-print'><button type='button' class='btn' id='print-btn'>打印 / 保存为 PDF</button> <a class='btn btn-ghost' href='exam.html?level=" + level + "&set=" + set + "' style='text-decoration:none;display:inline-block'>再考一次</a> <a href='exam-index.html'>返回目录</a></p>";
    html += "<h2>客观题明细（第1–64题）</h2>";
    html += "<table class='result-table'><thead><tr><th>题号</th><th>考生答案</th><th>正确答案</th><th>结果</th></tr></thead><tbody>";
    grade.rows.forEach(function (row) {
      const item = byNumber[row.number];
      html += "<tr class='" + (row.ok ? "right" : "wrong") + "'>";
      html += "<td>" + row.number + "</td>";
      html += "<td>" + escapeHtml(optionText(item, row.given)) + "</td>";
      html += "<td>" + escapeHtml(optionText(item, row.correct)) + (row.correctText ? "（" + escapeHtml(row.correctText) + "）" : "") + "</td>";
      html += "<td>" + (row.ok ? "正确" : "错误") + "</td>";
      html += "</tr>";
      if (!row.ok && row.number <= 32 && row.transcript && row.transcript.length) {
        html += "<tr class='wrong'><td></td><td colspan='3'>听力原文：<br>" + row.transcript.map(escapeHtml).join("<br>") + (item.stem ? "<br>" + escapeHtml(item.stem) : "") + "</td></tr>";
      }
    });
    html += "</tbody></table>";

    html += "<h2>书写（第65–70题）</h2>";
    for (let n = 65; n <= 70; n += 1) {
      const item = byNumber[n];
      html += "<div class='open-block'><h3>第" + n + "题</h3><div class='two-col'>";
      html += "<div><strong>考生答案</strong><p>" + escapeHtml((saved.texts && saved.texts[n]) || "未作答") + "</p></div>";
      html += "<div><strong>参考答案</strong><p>" + ((item.model_answers || []).map(escapeHtml).join("<br>")) + "</p></div>";
      html += "</div></div>";
    }

    html += "<h2>口语（第71–75题）</h2>";
    html += "<div id='speak-results'></div>";
    html += "</div>";
    root.innerHTML = html;
    document.getElementById("print-btn").onclick = function () { window.print(); };

    const speakRoot = document.getElementById("speak-results");
    for (let n = 71; n <= 75; n += 1) {
      const item = byNumber[n];
      const block = document.createElement("div");
      block.className = "open-block";
      const title = document.createElement("h3");
      title.textContent = "第" + n + "题";
      block.appendChild(title);
      const cols = document.createElement("div");
      cols.className = "two-col";
      const left = document.createElement("div");
      left.innerHTML = "<strong>考生答案</strong>";
      const text = document.createElement("p");
      text.textContent = (saved.texts && saved.texts[n]) || "（无文字）";
      left.appendChild(text);
      const blob = await Store.loadRecording(level, set, n);
      if (blob) {
        const audio = document.createElement("audio");
        audio.controls = true;
        audio.src = URL.createObjectURL(blob);
        left.appendChild(audio);
      } else {
        const none = document.createElement("p");
        none.textContent = "无录音";
        left.appendChild(none);
      }
      const right = document.createElement("div");
      right.innerHTML = "<strong>参考答案</strong><p>" + ((item.model_answers || []).map(escapeHtml).join("<br>")) + "</p>";
      cols.appendChild(left);
      cols.appendChild(right);
      block.appendChild(cols);
      speakRoot.appendChild(block);
    }
  }

  render().catch(function (err) {
    root.innerHTML = "<div class='card result-card'><p>成绩页加载失败：" + escapeHtml(err.message) + "</p></div>";
  });
})();
