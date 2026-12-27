(function (root) {
  function normalizeText(value) {
    return String(value == null ? "" : value)
      .replace(/[\s\u3000]+/g, "")
      .replace(/[，。！？、；：,.!?;:'"“”‘’（）()【】\[\]《》〈〉…—\-·]/g, "");
  }

  function isOpenWriting(item) {
    if (!item) return false;
    if (item.answer_mode === "letter_and_character") return false;
    if (item.answer_mode === "text_input" && item.answer) return false;
    if (item.answer_mode === "fixed_letter") return false;
    return item.answer == null || item.answer === "";
  }

  function expectedCharacter(item) {
    return item.completed_character || item.answer_text || "";
  }

  function gradeItem(item, answers, texts) {
    const givenLetter = (answers && answers[item.number]) || "";
    const givenText = (texts && texts[item.number]) || "";
    if (item.answer_mode === "letter_and_character") {
      const letterOk = givenLetter === (item.answer || "");
      const charOk = normalizeText(givenText) === normalizeText(expectedCharacter(item));
      return {
        given: givenLetter,
        givenText: givenText,
        correct: item.answer || "",
        correctText: expectedCharacter(item),
        ok: letterOk && charOk
      };
    }
    if (item.answer_mode === "text_input" && item.answer) {
      const ok = normalizeText(givenText) === normalizeText(item.answer);
      return {
        given: givenText,
        givenText: givenText,
        correct: item.answer,
        correctText: item.answer,
        ok: ok
      };
    }
    const ok = givenLetter === (item.answer || "");
    return {
      given: givenLetter,
      givenText: givenText,
      correct: item.answer || "",
      correctText: item.answer_text || "",
      ok: ok
    };
  }

  function scaled(correct, total) {
    return total ? Math.round((correct / total) * 1000) / 10 : 0;
  }

  function gradeObjective(exam, answers, texts) {
    const rows = [];
    const sectionStats = {};
    (exam.sections || []).forEach(function (section) {
      if (section.id === "speaking") return;
      sectionStats[section.id] = { id: section.id, name: section.name, correct: 0, total: 0 };
      (section.parts || []).forEach(function (part) {
        (part.items || []).forEach(function (item) {
          if (isOpenWriting(item)) return;
          const graded = gradeItem(item, answers || {}, texts || {});
          if (graded.ok) sectionStats[section.id].correct += 1;
          sectionStats[section.id].total += 1;
          rows.push({
            number: item.number,
            section: section.id,
            sectionName: section.name,
            type: item.type,
            answerMode: item.answer_mode,
            given: graded.given,
            givenText: graded.givenText,
            correct: graded.correct,
            correctText: graded.correctText,
            ok: graded.ok,
            transcript: item.transcript || [],
            stem: item.stem || "",
            pictures: item.pictures || []
          });
        });
      });
    });
    const listening = sectionStats.listening || { correct: 0, total: 0 };
    const reading = sectionStats.reading || { correct: 0, total: 0 };
    const writing = sectionStats.writing || { correct: 0, total: 0 };
    const totalCorrect = rows.filter(function (row) { return row.ok; }).length;
    const totalItems = rows.length;
    return {
      rows: rows,
      sections: sectionStats,
      listeningCorrect: listening.correct,
      listeningTotal: listening.total,
      readingCorrect: reading.correct,
      readingTotal: reading.total,
      writingCorrect: writing.correct,
      writingTotal: writing.total,
      totalCorrect: totalCorrect,
      totalItems: totalItems,
      listeningPercent: scaled(listening.correct, listening.total),
      readingPercent: scaled(reading.correct, reading.total),
      writingPercent: scaled(writing.correct, writing.total),
      totalPercent: scaled(totalCorrect, totalItems),
      listeningScore100: scaled(listening.correct, listening.total),
      readingScore100: scaled(reading.correct, reading.total),
      writingScore100: scaled(writing.correct, writing.total),
      totalScore100: scaled(totalCorrect, totalItems)
    };
  }

  const api = {
    gradeObjective: gradeObjective,
    normalizeText: normalizeText,
    isOpenWriting: isOpenWriting
  };
  root.HskExamScore = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : globalThis);
