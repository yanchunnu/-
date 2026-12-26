(function (root) {
  function gradeObjective(exam, answers) {
    const rows = [];
    let listeningCorrect = 0;
    let readingCorrect = 0;
    (exam.sections || []).forEach(function (section) {
      (section.parts || []).forEach(function (part) {
        (part.items || []).forEach(function (item) {
          if (item.number > 64) return;
          const given = (answers && answers[item.number]) || "";
          const correct = item.answer || "";
          const ok = given === correct;
          if (ok && item.number <= 32) listeningCorrect += 1;
          if (ok && item.number >= 33) readingCorrect += 1;
          rows.push({
            number: item.number,
            section: section.id,
            given: given,
            correct: correct,
            correctText: item.answer_text || "",
            ok: ok,
            transcript: item.transcript || [],
            stem: item.stem || ""
          });
        });
      });
    });
    const listeningTotal = 32;
    const readingTotal = 32;
    const totalCorrect = listeningCorrect + readingCorrect;
    function scaled(correct, total) {
      return total ? Math.round((correct / total) * 1000) / 10 : 0;
    }
    return {
      rows: rows,
      listeningCorrect: listeningCorrect,
      listeningTotal: listeningTotal,
      readingCorrect: readingCorrect,
      readingTotal: readingTotal,
      totalCorrect: totalCorrect,
      totalItems: 64,
      listeningPercent: scaled(listeningCorrect, listeningTotal),
      readingPercent: scaled(readingCorrect, readingTotal),
      totalPercent: scaled(totalCorrect, 64),
      listeningScore100: scaled(listeningCorrect, listeningTotal),
      readingScore100: scaled(readingCorrect, readingTotal),
      totalScore100: scaled(totalCorrect, 64)
    };
  }

  const api = { gradeObjective: gradeObjective };
  root.HskExamScore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
