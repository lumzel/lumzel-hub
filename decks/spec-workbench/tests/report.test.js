import test from 'node:test';
import assert from 'node:assert/strict';
import { parseReport, reportInstruction } from '../src/report.js';

test('English summary table and checks are readable without flow or speech controls', () => {
  const body = [
    '**Summary**: One regression needs a fixture.',
    '| ID | Severity | State | Issue | Action and evidence |',
    '|---|---|---|---|---|',
    '| R-2 | Major | regression | **Lost** choice | See [test](tests/check.js). |',
    '| R-3 | minor | fixed | Escaping | Handles a \\| character. |',
    '## Tests',
    '- **3/4** passed',
    '- Fixture missing',
    '**Pause reason:** Need the fixture.',
  ].join('\n');
  const parsed = parseReport(body + '\n<!-- codex-tts-speech: hidden -->\nSWB-123-456 HOLD', 'repair');
  assert.deepEqual(parsed, {
    summary: 'One regression needs a fixture.',
    reason: 'Need the fixture.',
    tests: ['3/4 passed', 'Fixture missing'],
    findings: [
      { id: 'R-2', severity: 'major', state: 'regression', title: 'Lost choice', detail: 'See test.' },
      { id: 'R-3', severity: 'minor', state: 'fixed', title: 'Escaping', detail: 'Handles a | character.' },
    ],
    text: body,
  });
  assert.match(reportInstruction('repair', false), /Pause reason/);
  assert.doesNotMatch(reportInstruction('review', true), /SWB-|PASS|HOLD|JSON/);
});

test('earlier review headings preserve IDs, evidence and test tables', () => {
  const result = parseReport([
    '# Feature Review',
    '**審查結論：CHANGES，需修正後複審。**',
    '| Major | 1 |',
    '### Major 01｜故障導致選線消失',
    '**涉及節點** `snapshot`',
    '從子目錄啟動時無法匹配原專案。',
    '**建議修正**：保留專案身分。',
    '### m1 · Minor｜未映射節點',
    '**修正要求**：補註所屬節點。',
    '## 四、驗證證據',
    '| 檢查 | 結果 |',
    '|---|---|',
    '| JavaScript `node --test` | 58/58 通過 |',
    '## 五、人工閘門',
    'accept 維持待驗收。',
    'SWB-123 CHANGES',
  ].join('\n'), 'review');
  assert.equal(result.summary, '審查結論：CHANGES，需修正後複審。');
  assert.deepEqual(result.findings.map(f => [f.id, f.severity, f.state, f.title]), [
    ['Major 01', 'major', 'open', '故障導致選線消失'], ['m1', 'minor', 'open', '未映射節點'],
  ]);
  assert.match(result.findings[0].detail, /保留專案身分/);
  assert.deepEqual(result.tests, ['JavaScript node --test · 58/58 通過']);
  assert.equal(result.reason, '');
});

test('earlier repair tables keep verified fixes separate from unresolved evidence', () => {
  const result = parseReport([
    '## 單輪修復結果',
    '三項審查發現均已修復並完成回歸測試。**人工驗收仍保留，尚未結案。**',
    '| 發現 | 修復內容 | 驗證結果 |',
    '|---|---|---|',
    '| Major 01 | 保留專案身分 | 恢復測試通過 |',
    '| Minor 01 | `overview` 映射擴至 `BACKLOG.md:8-14` | 文件追溯檢查通過 |',
    '### 驗證證據',
    '- JavaScript **59/59 通過**。',
    '### 剩餘事項',
    '- 未找到指定歷史分支。',
    '- `accept` 等待人工驗收。',
    '未修改其他內容。',
    'SWB-123 HOLD',
  ].join('\r\n'), 'repair');
  assert.equal(result.findings.length, 2);
  assert.deepEqual(result.findings[0], {
    id: 'Major 01', title: '保留專案身分', detail: '恢復測試通過', state: 'fixed', severity: 'major',
  });
  assert.equal(result.findings[1].severity, 'minor');
  assert.deepEqual(result.tests, ['JavaScript 59/59 通過。']);
  assert.equal(result.reason, '未找到指定歷史分支。 accept 等待人工驗收。');
  assert.doesNotMatch(result.text, /SWB-/);
});

test('localized headings, missing states and code samples cannot invent fixes', () => {
  const report = parseReport([
    '## 摘要',
    '仍有兩項問題。',
    '| 編號 | 嚴重度 | 狀態 | 問題 | 處理與證據 |',
    '| A | blocker | 新增 | 啟動失敗 | 日誌缺失 |',
    '| B | minor | 待定 | 顯示問題 | 截圖待補 |',
    '| C | minor | fixed |',
    '~~~md',
    '| D | major | fixed | 這是舉例 | 範例 |',
    '暫停原因：範例',
    '~~~',
    '## 測試',
    '- 一項失敗。',
    '## 暫停原因',
    '需要日誌。',
    'SWB-789 HOLD',
    '<!-- codex-tts-speech: 語音內容 -->',
  ].join('\n'), 'review');
  assert.equal(report.summary, '仍有兩項問題。');
  assert.equal(report.reason, '需要日誌。');
  assert.deepEqual(report.findings.map(f => f.state), ['new', 'unknown']);
  assert.deepEqual(report.tests, ['一項失敗。']);
  assert.ok(report.text.includes('這是舉例'));
  assert.doesNotMatch(report.text, /SWB-|語音內容/);
  assert.match(reportInstruction('review', true), /暫停原因/);
  assert.deepEqual(parseReport(null, 'repair'), { summary: '', reason: '', text: '', tests: [], findings: [] });
});

test('independent review gets scoped retest targets without prior verdicts or report instructions', async () => {
  const { retestInstruction } = await import('../src/report.js');
  const history = [{kind:'review', text:'| A | major | new | Lost selection | secret evidence |'},
    {kind:'repair', text:'| A | major | fixed | Git | unavailable |'}];
  const prompt = retestInstruction(history, false);
  assert.match(prompt, /Lost selection/);
  assert.deepEqual(JSON.parse(prompt.split('\n').at(-1)), [['A', 'Lost selection']]);
  assert.equal(retestInstruction([], true), '');
});

test('plain findings separate user impact and next action from technical evidence', () => {
  const report = parseReport([
    '摘要：刷新後不必重新尋找剛才的工作。',
    '| 編號 | 嚴重度 | 狀態 | 你會遇到什麼 | 現在怎樣 | 技術細節 |',
    '| M1 | 重大 | 已修正 | 每次刷新都會收起清單 | 現在清單會保持展開 | view.js:20 |',
    '| M2 | minor | open | Wrong date | Show the local date | clock.js |',
  ].join('\n'), 'repair');
  assert.deepEqual(report.findings[0], { id:'M1', severity:'major', state:'fixed',
    title:'每次刷新都會收起清單', detail:'現在清單會保持展開', evidence:'view.js:20' });
  assert.equal(report.findings[1].evidence, 'clock.js');
  assert.match(reportInstruction('review', false), /plain language/i);
  assert.match(reportInstruction('repair', true), /使用者/);
});

test('assessment requires one complete decision for each live finding and excludes fixed IDs', async () => {
  const { assessmentInput, parseAssessment } = await import('../src/report.js');
  const review = '| Major 01 | major | open | Lost card | Retain card | design#attention app.js:7 |\n' +
    '| M2 | major | fixed | Old bug | Resolved | ok |';
  const active = assessmentInput(review);
  assert.deepEqual(active.map(i => i.id), ['Major 01']);
  for (const invalid of ['', review + '\n' + review, review.replace('open','??'), review.replace('major','???'),
    review.replace('design#attention app.js:7',''), review + '\n| M3 | major | open | partial |']) {
    assert.equal(assessmentInput(invalid), null);
  }
  const body = '| Major 01 | fix | attention.missing-card | app.js:7 reproduced | Test refresh |';
  const stamp = '\nSnapshot: ' + 'a'.repeat(64);
  const result = parseAssessment(body + stamp, active);
  assert.equal(result.items[0].key, 'attention.missing-card');
  for (const invalid of [body, body + '\n' + body + stamp, body.replace('Major 01','M2') + stamp,
    body.replace('fix','ok') + stamp, body.replace('Test refresh','') + stamp, body + stamp + stamp]) {
    assert.equal(parseAssessment(invalid, active), null);
  }
});

test('supplementary scope table cannot suppress a feature review or hide a malformed finding', async () => {
  const { assessmentInput } = await import('../src/report.js');
  const row = '| Major 01 | major | open | Lost card | Retain card | design#attention app.js:7 |';
  const text = [row, ...Array.from({length:13}, (_,i) => '| X' + i + ' | minor | fixed | Past | Good | ok |'),
    ...Array.from({length:6}, (_,i) => '| Y' + i + ' | major | new | Trimmed | Warn | app#list |'),
    '', '## 設計與原型對照', '', '| 審查範圍 | 結果 | 說明 |', '|---|---|---|', '| 原型 | 通過 | 有效 |'].join('\n');
  assert.equal(assessmentInput(text).length, 7);
  assert.equal(assessmentInput(text.replace(row,row+'\n| Other | medium | open |')), null);
});

test('retest targets retain original and current IDs by semantic key, never by reused numbers', async () => {
  const { retestInstruction } = await import('../src/report.js');
  const entry = (id, key, title, ticketPath='') => ({
    kind:'review',ticketPath,text:'| ' + id + ' | major | open | ' + title + ' | Restore | proof |',
    assessment:{items:[{id,key,title,route:'fix',evidence:'do not copy evidence'}]},
  });
  const history = [entry('M1','list.loss','Card lost'),entry('M1','date.utc','Wrong time'),
    entry('M8','list.loss','Another ticket','ticket.html'),entry('M7','list.loss','Card lost again')];
  const prompt = retestInstruction(history,false);
  assert.match(prompt,/list\.loss/);
  assert.match(prompt,/M1/);
  assert.match(prompt,/M7/);
  assert.doesNotMatch(prompt,/M8|do not copy evidence/);
  const cases = JSON.parse(prompt.split('\n').at(-1));
  assert.deepEqual(cases[0],['M7','Card lost again','list.loss',['M1','M7']]);
  assert.deepEqual(cases[1],['M1','Wrong time','date.utc',['M1']]);
});

// lumzel:spec-workbench-test-design#panel
test('Report instructions keep the selected language for review and repair',()=>{
  for (const kind of ['review','repair']) {
    assert.match(reportInstruction(kind,true),/繁體中文/);
    assert.match(reportInstruction(kind,false),/in English/);
    assert.doesNotMatch(reportInstruction(kind,false),/conversation language/);
  }
});
