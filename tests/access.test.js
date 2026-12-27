const assert = require("assert");
const path = require("path");

const store = {};
global.localStorage = {
  getItem: function (key) { return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : null; },
  setItem: function (key, value) { store[key] = String(value); },
  removeItem: function (key) { delete store[key]; }
};
global.sessionStorage = {
  getItem: function () { return null; },
  setItem: function () {},
  removeItem: function () {}
};
global.location = { search: "", href: "http://127.0.0.1/exam-index.html" };
global.HSK_ACCESS_MOCK = true;

const Access = require(path.join(__dirname, "..", "assets", "access.js"));

async function run() {
  assert.strictEqual(Access.API_BASE, "https://hanzhong-edu.apps.grok.bot");
  assert.strictEqual(Access.isPaidSet(1), false);
  assert.strictEqual(Access.isPaidSet(2), true);
  assert.strictEqual(Access.coversLevel(2), false);

  const bad = await Access.redeem("NOPE");
  assert.strictEqual(bad.valid, false);
  assert.strictEqual(Access.readAccess(), null);

  const expired = await Access.redeem("MOCK-EXPIRED");
  assert.strictEqual(expired.valid, false);
  assert.strictEqual(Access.coversLevel(1), false);

  const only4 = await Access.redeem("MOCK-L4");
  assert.ok(only4.code);
  assert.deepStrictEqual(only4.levels, [4]);
  assert.strictEqual(Access.coversLevel(4), true);
  assert.strictEqual(Access.coversLevel(2), false);

  const all = await Access.redeem("MOCK-HSK");
  assert.ok(all.code);
  assert.strictEqual(Access.coversLevel(2), true);
  assert.strictEqual(Access.coversLevel(6), true);

  const rewritten = Access.rewriteExamAssets({
    audio: { tracks: [{ file: "hsk2-set02-part1.mp3", src: "hsk2-set02-part1.mp3" }] },
    sections: [{ parts: [{ items: [{ image_partial: "images/w1_51_partial.png", pictures: ["images/l1_01_A.jpg"] }] }] }]
  }, 2, 2, "written");
  assert.strictEqual(rewritten.audio.tracks[0].src, "https://yanchunnu.github.io/-/hsk2-set02-part1.mp3");
  assert.strictEqual(
    rewritten.sections[0].parts[0].items[0].image_partial,
    "https://yanchunnu.github.io/-/exams/hsk2/02/images/w1_51_partial.png"
  );
  assert.strictEqual(
    rewritten.sections[0].parts[0].items[0].pictures[0],
    "https://yanchunnu.github.io/-/exams/hsk2/02/images/l1_01_A.jpg"
  );

  const oral = Access.rewriteExamAssets({
    audio: { tracks: [{ src: "https://yanchunnu.github.io/HSK3.0huihua/level4/HSK3_L4_Test02.mp3" }] },
    sections: [{ parts: [{ items: [{ pictures: ["images/q3_panel1.jpg"] }] }] }]
  }, 4, 2, "oral");
  assert.strictEqual(oral.audio.tracks[0].src, "https://yanchunnu.github.io/HSK3.0huihua/level4/HSK3_L4_Test02.mp3");
  assert.strictEqual(
    oral.sections[0].parts[0].items[0].pictures[0],
    "https://yanchunnu.github.io/-/exams/oral/hsk4/02/images/q3_panel1.jpg"
  );

  Access.clearAccess();
  let locked = false;
  try {
    await Access.fetchExamJson(2, 2, "written");
  } catch (err) {
    locked = err.code === "LOCKED";
  }
  assert.strictEqual(locked, true);

  console.log("access.test.js passed");
}

run().catch(function (err) {
  console.error(err);
  process.exit(1);
});
