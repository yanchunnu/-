# HSK 3.0 模拟考试数据

新增一套试卷时，只需增加数据，不必改考试页面：

1. 建立目录 `exams/hsk{level}/{set}/`，例如 `exams/hsk4/02/`。
2. 放入 `exam.json`（字段与本仓库 `exams/hsk4/01/exam.json` 相同）。
3. 图片放在同一目录的 `images/` 下，`exam.json` 里用相对路径 `images/...`。
4. 在 `exams/catalog.json` 的 `exams` 数组中追加一项，写明 `level`、`set`、`path`、`image_base`。

笔试页：`exam.html?level=1&set=1` 至 `exam.html?level=6&set=10`  
口试页：`oral.html?level=3&set=1` 至 `oral.html?level=6&set=10`（会话口试，题号从 1 开始）  
口试数据：`exams/oral/hsk{level}/{set}/oral.json`  
目录页：`exam-index.html`

客观题答案（`answer` / `answer_text` / `completed_character`）以及书写的 `model_answers` 使用 `b64:` 前缀的 Base64（UTF-8）保存。页面在交卷前不会显示这些内容。例题答案可以保持明文，因为试卷上本来就会印出例题。

笔试音频继续使用站点根目录已有的 MP3，不要把这些 MP3 复制进 `exams/`。口试音频使用会话站点上的 MP3 地址，写在各套 `oral.json` 中。

各等级第 1 套的 `exam.json` / `oral.json` 仍放在本仓库，供免费体验直接加载。第 2–10 套的题目 JSON 不放在公开目录中，由利用码接口提供；图片目录仍保留在 `exams/hsk{level}/{set}/images/` 与 `exams/oral/hsk{level}/{set}/images/`。
