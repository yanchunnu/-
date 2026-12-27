const http = require("http");
const fs = require("fs");
const path = require("path");
const puppeteer = require("puppeteer-core");

const ROOT = path.join(__dirname, "..");
const ARTIFACTS = "/opt/cursor/artifacts";

function contentType(file) {
  if (file.endsWith(".html")) return "text/html; charset=utf-8";
  if (file.endsWith(".js")) return "text/javascript; charset=utf-8";
  if (file.endsWith(".css")) return "text/css; charset=utf-8";
  if (file.endsWith(".json")) return "application/json; charset=utf-8";
  if (file.endsWith(".png")) return "image/png";
  if (file.endsWith(".jpg") || file.endsWith(".jpeg")) return "image/jpeg";
  if (file.endsWith(".mp3")) return "audio/mpeg";
  return "application/octet-stream";
}

function startServer() {
  const server = http.createServer(function (req, res) {
    const urlPath = decodeURIComponent((req.url || "/").split("?")[0]);
    const rel = urlPath === "/" ? "/exam-index.html" : urlPath;
    const file = path.normalize(path.join(ROOT, rel));
    if (!file.startsWith(ROOT)) {
      res.writeHead(403);
      res.end();
      return;
    }
    fs.readFile(file, function (err, data) {
      if (err) {
        res.writeHead(404);
        res.end("not found");
        return;
      }
      res.writeHead(200, { "Content-Type": contentType(file) });
      res.end(data);
    });
  });
  return new Promise(function (resolve) {
    server.listen(0, "127.0.0.1", function () {
      resolve(server);
    });
  });
}

async function run() {
  fs.mkdirSync(ARTIFACTS, { recursive: true });
  const server = await startServer();
  const port = server.address().port;
  const origin = "http://127.0.0.1:" + port;
  const browser = await puppeteer.launch({
    executablePath: "/usr/local/bin/google-chrome",
    headless: "new",
    args: ["--no-sandbox", "--disable-gpu"]
  });
  const page = await browser.newPage();
  page.setViewport({ width: 1280, height: 900 });
  const failures = [];
  page.on("pageerror", function (err) { failures.push(String(err)); });

  await page.goto(origin + "/exam-index.html?mock=1", { waitUntil: "networkidle0" });
  await page.waitForSelector(".set-link");
  const lockedText = await page.$eval("#written-list", function (el) { return el.innerText; });
  if (lockedText.indexOf("무료 체험") === -1) throw new Error("set 1 is missing 무료 체험");
  if (lockedText.indexOf("잠김") === -1) throw new Error("paid sets are not locked");
  await page.screenshot({ path: path.join(ARTIFACTS, "paywall_locked_index.png"), fullPage: true });

  await page.click("#access-open-btn");
  await page.waitForSelector("#access-modal:not(.hidden)");
  const modalText = await page.$eval("#access-modal", function (el) { return el.innerText; });
  if (modalText.indexOf("이용코드 입력") === -1) throw new Error("modal title missing");
  if (modalText.indexOf("이용권 구매하기") === -1) throw new Error("purchase link missing");
  await page.screenshot({ path: path.join(ARTIFACTS, "paywall_code_modal.png") });

  await page.type("#access-code-input", "MOCK-HSK");
  await page.click("#access-submit");
  await page.waitForFunction(function () {
    return document.getElementById("written-list").innerText.indexOf("잠김") === -1;
  });

  await page.goto(origin + "/exam.html?level=2&set=2&mock=1", { waitUntil: "networkidle0" });
  await page.waitForSelector("#start-screen");
  const startVisible = await page.$eval("#start-screen", function (el) { return !el.classList.contains("hidden"); });
  if (!startVisible) throw new Error("unlocked written set did not show the start screen");
  await page.click("#practice-mode");
  await page.click("#start-btn");
  await page.waitForSelector("#exam-screen.active");
  const examTitle = await page.$eval("#exam-title", function (el) { return el.textContent; });
  if (examTitle.indexOf("第二套") === -1) throw new Error("unlocked exam title missing set 2: " + examTitle);
  await page.screenshot({ path: path.join(ARTIFACTS, "paywall_unlocked_mock_set.png") });

  await page.evaluate(function () { localStorage.removeItem("hsk-exam-access"); });
  await page.goto(origin + "/exam.html?level=2&set=2&mock=1", { waitUntil: "networkidle0" });
  await page.waitForSelector("#access-modal:not(.hidden)");
  const gated = await page.$eval("body", function (el) { return el.innerText; });
  if (gated.indexOf("이용코드가 필요합니다") === -1) throw new Error("paid exam did not show the access gate");

  await page.goto(origin + "/oral.html?level=4&set=2&mock=1", { waitUntil: "networkidle0" });
  await page.waitForSelector("#access-modal:not(.hidden)");

  await page.evaluate(function () {
    localStorage.setItem("hsk-exam-access", JSON.stringify({
      code: "MOCK-HSK",
      levels: [1, 2, 3, 4, 5, 6],
      expires_at: "2099-12-31T23:59:59.000Z"
    }));
  });
  await page.goto(origin + "/oral.html?level=4&set=2&mock=1", { waitUntil: "networkidle0" });
  await page.waitForSelector("#start-screen");
  const oralStart = await page.$eval("#start-btn", function (el) { return el.textContent; });
  if (oralStart.indexOf("开始口试") === -1) throw new Error("unlocked oral set did not load");

  const set1 = await page.goto(origin + "/exam.html?level=2&set=1", { waitUntil: "networkidle0" });
  if (!set1.ok()) throw new Error("set 1 page failed");
  await page.waitForSelector("#start-btn");

  const missingPaid = await fetch(origin + "/exams/hsk2/02/exam.json");
  if (missingPaid.status !== 404) throw new Error("paid exam.json is still public");
  const freeJson = await fetch(origin + "/exams/hsk2/01/exam.json");
  if (!freeJson.ok) throw new Error("free exam.json is missing");

  if (failures.length) throw new Error(failures.join("\n"));
  await browser.close();
  server.close();
  console.log("paywall-e2e.js passed");
}

run().catch(function (err) {
  console.error(err);
  process.exit(1);
});
