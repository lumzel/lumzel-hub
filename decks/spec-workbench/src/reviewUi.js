import { getLocale } from './i18n.js';
import { defectHistory } from './report.js';

function node(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  return el;
}

function button(action, label, run, disabled = false) {
  const el = node('button', action === 'session' ? 'act sm' : 'act primary-soft', label);
  el.type = 'button';
  el.dataset.reviewAction = action;
  el.disabled = disabled || !run;
  el.onclick = () => { if (!el.disabled) run(); };
  return el;
}

function stateOf(entry) {
  if (!entry) return 'pending';
  if (entry.status === 'running') return 'running';
  if (entry.status === 'needs_input') return 'needs_input';
  if (!['done', 'idle'].includes(entry.status)) return 'stopped';
  return entry.verdict || 'unknown';
}

function roundsFor(entries) {
  const rounds = [];
  for (const entry of entries) {
    const previous = rounds.at(-1);
    if (entry.kind === 'repair' && previous?.[0].kind === 'review' && previous.length === 1 &&
        previous[0].sessionId === entry.sessionId && previous[0].ticketPath === entry.ticketPath) {
      previous.push(entry);
    } else rounds.push([entry]);
  }
  return rounds;
}

function badge(label, tone) {
  const el = node('span', 'rr-badge', label);
  el.dataset.tone = tone;
  return el;
}

function strings(zh) {
  return zh ? {
    assessStage: '評估', retry: '重新審查', assess: '獨立評估', assessing: '正在獨立核實', assessed: '已核實，等待修復', conflict: '無待修缺陷，請確認審查分歧',
    invalid: '評估資料不完整，請重新審查', disputed: '需要補充證據或人工決定', fixNow: '可修復', backlog: 'Backlog 候選',
    dismiss: '已排除', missing: '缺少證據', human: '待人決策', pause: '暫停並接管', attempts: '自動修復', recurrence:'同一問題曾派修',
    testCross:'交叉評審', testCompare:'意見對照', testDesign: '測試設計', testReview: '測試審查', testRevision: '修訂案例', testRecheck: '同版複審',
    testDecision: '人工決定', testRecovery:'復原結果', design: '設計', prototype:'原型', tickets: '工單', build: '實作',
    review: '審查', repair: '修正', reviewAgain: '複審', accept: '人工驗收',
    pending: '待進行', pass: '通過', changes: '需修正', hold: '暫停', stopped: '已中止',
    running: '進行中', needs_input: '等待回覆', unknown: '未判定', closed: '已結案',
    new: '新增', fixed: '已修正', open: '未解決', regression: '再次發生',
    blocker: '阻斷', major: '重大', minor: '次要',
    start: '啟動獨立複審', first: '開始審查', fix: '驗證並修正', session: '開啟會話',
    round: '第 {n} 輪', feature: '整體功能', tests: '查看測試結果', full: '查看完整報告', history: '審查紀錄',
    technical: '技術細節', before: '查看修正前的審查', action: '建議', after: '修正後',
    empty: '還沒有審查紀錄', wait: '獨立複審尚未開始', final: '審查通過，等待人工驗收',
    reviewPass: '工單審查通過', check: '請開啟會話查看詳情。', more: '顯示較早紀錄',
  } : {
    assessStage: 'Assess', retry: 'Review again', assess: 'Independent assessment', assessing: 'Checking findings independently', assessed: 'Verified · Ready for repair',
    conflict: 'No defects to fix · Confirm disagreement', invalid: 'Incomplete assessment · Run a fresh review',
    disputed: 'Human input or evidence needed', fixNow: 'Verified', backlog: 'Backlog', dismiss: 'Dismissed', missing: 'Missing evidence',
    human: 'Human input', pause: 'Pause & take over', attempts: 'Auto repairs', recurrence:'Previously sent for repair',
    testCross:'Cross-review', testCompare:'Compare', testDesign: 'Test design', testReview: 'Test review', testRevision: 'Revision', testRecheck: 'Recheck',
    testDecision: 'Decision', testRecovery:'Recovery', design: 'Design', prototype:'Prototype', tickets: 'Tickets', build: 'Build',
    review: 'Review', repair: 'Repair', reviewAgain: 'Re-review', accept: 'Acceptance',
    pending: 'Pending', pass: 'Passed', changes: 'Changes requested', hold: 'Paused', stopped: 'Stopped',
    running: 'Running', needs_input: 'Input needed', unknown: 'Unclassified', closed: 'Closed',
    new: 'New', fixed: 'Fixed', open: 'Open', regression: 'Regression',
    blocker: 'Blocker', major: 'Major', minor: 'Minor',
    start: 'Start independent review', first: 'Start review', fix: 'Verify & Repair', session: 'Open Session',
    round: 'Round {n}', feature: 'Feature', tests: 'Test results', full: 'Full report', history: 'Review history',
    technical: 'Technical details', before: 'Review before fixes', action: 'Suggested change', after: 'After the fix',
    empty: 'No reviews yet', wait: 'Independent review pending', final: 'Review passed · Awaiting acceptance',
    reviewPass: 'Ticket review passed', check: 'Open the session for details.', more: 'Show earlier rounds',
  };
}

// lumzel:spec-workbench-test-design#panel
const tracks = new WeakMap();
export function renderWorkflow({root,feature,entries,assessing,test,activity}) {
  const key = JSON.stringify([feature.id,feature.status,getLocale(),feature.tickets?.map(t=>t.status),
    entries.map(e=>[e.kind,e.ticketPath,e.status,e.verdict,e.updatedAt,!!e.assessment]),assessing,test,activity]);
  if (tracks.get(root)===key) return;
  tracks.set(root,key);
  root.replaceChildren(pipeline(feature,entries,strings(getLocale()==='zh'),assessing,test,activity));
}

function pipeline(feature, entries, labels, assessing, test, activity) {
  const path = entries.at(-1)?.ticketPath || '';
  const scoped = entries.filter(e => (e.ticketPath || '') === path);
  const lastRepair = scoped.findLastIndex(e => e.kind === 'repair');
  const review = scoped.slice(0, lastRepair < 0 ? scoped.length : lastRepair).findLast(e => e.kind === 'review');
  const recheck = lastRepair < 0 ? null : scoped.slice(lastRepair + 1).findLast(e => e.kind === 'review');
  const tickets = feature.tickets || [];
  const implemented = tickets.length && tickets.every(t => t.status === 'done');
  const checked = assessing ? {} : (recheck || review)?.assessment;
  const decision = !checked?.items?.length || checked.items.some(i => ['human','missing'].includes(i.route)) ? 'hold' : 'pass';
  const assessmentStep = checked ? [['assessStage', assessing ? 'running' : decision, checked]] : [];
  const steps = [
    ['design', ['confirmed', 'done'].includes(feature.status) ? 'pass' : 'pending'],
    ...(activity?.stage==='prototype' ? [['prototype',activity.tone]] : []),
    ...(test ? [
      ...(test.stage==='testDesign' ? [] : [['testDesign','pass']]),
      [test.stage,test.tone,test],
    ] : []),
    ...(tickets.length || activity?.stage==='tickets' ? [['tickets', 'pass']] : []),
    ...(tickets.length || !entries.length || activity?.stage==='build' ? [['build', implemented ? 'pass' : 'pending']] : []),
    ['review', stateOf(review), review],
    ...(!recheck ? assessmentStep : []),
    ...(lastRepair >= 0 || stateOf(review) !== 'pass' ? [
      ['repair', stateOf(scoped[lastRepair]), scoped[lastRepair]],
      ['reviewAgain', stateOf(recheck), recheck],
    ] : []),
    ...(recheck ? assessmentStep : []),
    ['accept', feature.status === 'done' ? 'pass' : 'pending'],
  ];
  const track = node('ol', 'rr-track');
  for (const [name, result, entry] of steps) {
    const state=activity?.stage===name ? activity.tone : result;
    const step = node('li', 'rr-stage');
    step.dataset.step = name;
    step.dataset.tone = state;
    step.title = [labels[name], labels[state], entry?.reason || entry?.summary].filter(Boolean).join(' · ');
    step.setAttribute('aria-label', step.title);
    const latest=scoped.at(-1);
    const current = test?.blocked ? test : checked && latest?.kind === 'review' ? checked : latest;
    const next = activity?.stage || (test?.blocked ? test.stage : feature.status!=='confirmed' ? 'design' :
      !latest ? implemented ? 'review' : 'build' :
      stateOf(latest)==='pass' && !assessing ? latest.kind==='repair' ? 'reviewAgain' : !path ? 'accept' : null : null);
    if (feature.status !== 'done' && (next ? name===next : entry && entry===current)) {
      step.setAttribute('aria-current','step');
    }
    const marker = node('span', 'rr-marker', state === 'pass' ? '✓' :
      ['running', 'pending'].includes(state) ? '' : '!');
    marker.setAttribute('aria-hidden', 'true');
    step.append(marker, node('span', '', labels[name]));
    track.append(step);
  }
  return track;
}

function disclosure(title, content) {
  const details = node('details', 'rr-source');
  details.append(node('summary', '', title), content);
  return details;
}

function repairSummary(round, zh) {
  const [review, repair] = round || [];
  if (!review?.findings?.length || repair?.kind !== 'repair' || !repair.findings?.length) return '';
  const approved = review.assessment?.items?.filter(i => i.route === 'fix');
  if (approved?.length) {
    const fixed = new Set(repair.findings.filter(f => f.state === 'fixed').map(f => f.id));
    if (fixed.size !== repair.findings.length || !approved.every(item => fixed.has(item.id))) return '';
    return zh ? '本輪修好 ' + approved.length + ' 項。' : approved.length + ' fixed this round';
  }
  const prior = new Map(review.findings.map(f => [f.id, f.state]));
  const fixed = repair.findings.filter(f => f.state === 'fixed');
  if (prior.size !== review.findings.length || fixed.length !== repair.findings.length ||
      fixed.length !== prior.size || new Set(fixed.map(f => f.id)).size !== fixed.length ||
      fixed.some(f => !f.id || !prior.has(f.id) || prior.get(f.id) === 'unknown')) return '';
  const old = fixed.filter(f => prior.get(f.id) === 'fixed').length;
  const count = fixed.length - old;
  if (zh) return '本輪修好 ' + count + ' 項' + (old ? '，先前已修好 ' + old + ' 項，這次確認仍正常。' : '。');
  return count + ' fixed this round' + (old ? ' · ' + old + ' previously fixed and rechecked' : '');
}

// lumzel:spec-workbench-review-assessment#route
function assessmentSummary(assessment, labels) {
  if (assessment.verdict === 'hold') return { title: labels.assess + ' · ' + labels.hold, detail: assessment.reason || labels.check };
  if (!assessment?.items?.length) return { title: labels.invalid };
  const count = route => new Set(assessment.items.filter(i => i.route === route).map(i => i.key)).size;
  const title = count('human') || count('missing') ? labels.disputed :
    count('fix') ? labels.assessed : labels.conflict;
  const detail = ['fix', 'backlog', 'dismiss', 'missing', 'human'].filter(count)
    .map(k => (k === 'fix' ? labels.fixNow : labels[k]) + ' ' + count(k)).join(' · ');
  return { title, detail };
}

function report(entry, labels, onOpen, inHeader) {
  const card = node('section', 'rr-report');
  const header = node('div', 'rr-line');
  const state = stateOf(entry);
  header.append(node('strong', '', labels[entry.kind]), badge(labels[state], state));
  if (entry.sessionId && onOpen) {
    header.append(button('session', labels.session, () => onOpen(entry.sessionId)));
  }
  card.append(header);
  const assessment = entry.assessment;
  if (assessment) {
    const strip = node('div', 'rr-line');
    strip.append(node('strong', '', labels.assess));
    if (assessment.sessionId && onOpen) strip.append(button('session', labels.session, () => onOpen(assessment.sessionId)));
    card.append(strip);
    if (assessment.text) card.append(disclosure(labels.assess, node('pre', '', assessment.text)));
  }
  if (entry.summary && (!inHeader || entry.reason || state === 'pass')) card.append(node('p', 'rr-summary', entry.summary));
  if (!inHeader && entry.reason && entry.reason !== entry.summary) card.append(node('p', 'rr-reason', entry.reason));
  for (const finding of entry.findings || []) {
    const item = node('div', 'rr-finding');
    const line = node('div', 'rr-line');
    if (finding.severity && finding.state !== 'fixed') line.append(badge(labels[finding.severity] || finding.severity, finding.severity));
    if (finding.state && finding.state !== 'unknown') line.append(badge(labels[finding.state], finding.state));
    line.append(node('strong', '', finding.title));
    item.append(line);
    const result = assessment?.items?.find(i => i.id === finding.id);
    if (result) {
      const route = result.route === 'fix' ? 'fixNow' : result.route;
      line.prepend(badge(labels[route], route === 'fixNow' ? 'changes' : route === 'dismiss' ? 'fixed' : 'hold'));
      if (result.history?.length > 1) {
        const observations = result.history.map(({ round, id, state }) =>
          [labels.round.replace('{n}', round), id, labels[state] || labels.unknown].join(' · '));
        item.append(node('p', 'rr-identity rr-counts', observations.join(' → ')));
      }
      item.append(node('p', 'rr-change', result.next));
      if (result.repeated) item.append(node('p', 'rr-reason', labels.recurrence + ' · ' + result.repeated));
      item.append(disclosure(labels.assess + ' · ' + result.id, node('p', '', result.key + ' · ' + result.evidence)));
    }
    const legacy = finding.evidence === undefined;
    if (finding.detail && !legacy) {
      const label = finding.state === 'fixed' ? labels.after : labels.action;
      item.append(node('p', 'rr-change', label + ' · ' + finding.detail));
    }
    const evidence = legacy ? finding.detail : finding.evidence;
    if (evidence || finding.id) {
      const info = node('p', '', [finding.id, evidence].filter(Boolean).join(' · '));
      item.append(disclosure(labels.technical, info));
    }
    card.append(item);
  }
  if (entry.tests?.length) {
    const list = node('ul', 'rr-tests');
    for (const test of entry.tests) list.append(node('li', '', test));
    card.append(disclosure(labels.tests + ' (' + entry.tests.length + ')', list));
  }
  if (entry.text) {
    const source = node('details', 'rr-source');
    source.append(node('summary', '', labels.full), node('pre', '', entry.text));
    card.append(source);
  }
  return card;
}

function roundCard(round, number, labels, onOpen, expanded, zh) {
  const latest = round.at(-1);
  const el = node('details', 'rr-round');
  const header = node('summary');
  const state = stateOf(latest);
  const scope = latest.ticketPath?.split('/').pop() || labels.feature;
  header.append(node('strong', '', labels.round.replace('{n}', number)), node('span', 'rr-scope', scope),
    badge(labels[latest.kind] + ' · ' + labels[state], state));
  if (latest.updatedAt) {
    const date = new Date(latest.updatedAt);
    header.append(node('time', '', date.toLocaleString(zh ? 'zh-TW' : 'en-GB', {
      month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false,
    })));
  }
  const findings = latest.findings || [];
  if (findings.length) {
    const repaired = findings.filter(f => f.state === 'fixed').length;
    const counts = latest.kind === 'repair'
      ? [repaired === findings.length && state === 'pass'
        ? (zh ? '共核對 ' + repaired + ' 項' : repaired + ' checked')
        : labels.fixed + ' ' + repaired + '/' + findings.length]
      : ['blocker', 'major', 'minor'].flatMap(rank => {
          const count = findings.filter(f => f.severity === rank && f.state !== 'fixed').length;
          return count ? [labels[rank] + ' ' + count] : [];
        });
    if (counts.length) header.append(node('span', 'rr-counts', counts.join(' · ')));
  }
  if (!expanded && latest.reason) header.append(node('span', 'rr-previous', latest.reason));
  el.append(header);
  const populate = () => {
    if (el.childElementCount === 1) {
      for (const entry of round.slice().reverse()) {
        const content = report(entry, labels, onOpen, expanded && entry === latest);
        el.append(entry === latest ? content : disclosure(labels.before, content));
      }
    }
  };
  if (expanded) {
    el.setAttribute('open', '');
    populate();
  }
  el.addEventListener('toggle', populate, { once: true });
  return el;
}

const views = new WeakMap();

function history(root, body, view, rounds, labels, zh) {
  const list = node('div', 'rr-list');
  const more = node('button', 'act rr-more', labels.more);
  more.type = 'button';
  body.append(node('h3', '', labels.history), list, more);
  let next = rounds.length;
  const open = id => view.onOpen?.(id);
  function appendPage() {
    const limit = Math.max(0, next - 20);
    while (next > limit) {
      const latest = next === rounds.length;
      const round = rounds[--next];
      list.append(roundCard(round, next + 1, labels, view.onOpen && open, latest, zh));
    }
    if (!next) {
      more.hidden = true;
      view.observer?.disconnect();
    }
  }
  appendPage();
  more.onclick = appendPage;
  if (next && typeof IntersectionObserver !== 'undefined') {
    view.observer = new IntersectionObserver(items => {
      if (items.some(item => item.isIntersecting)) appendPage();
    }, { root, rootMargin: '120px' });
    view.observer.observe(more);
  }
}

export function renderReviews({ externalTrack = false, feature, entries = [], busy, onReview, onOpen, onRepair,
  canReview, canRepair, canAssess, onAssess, onPause, progress, blocked, assessing, zh = getLocale() === 'zh' }) {
  const root = document.getElementById('tab-reviews');
  const previous = views.get(root);
  const key = JSON.stringify([externalTrack, feature.id, feature.status, feature.tickets?.map(t => t.status),
    busy, canReview, canRepair, canAssess, progress, blocked, assessing, !!onPause, !!onOpen, !!onReview, !!onRepair, zh,
    entries.map(e => [e.sessionId, e.ticketPath, e.kind, e.status, e.verdict, e.updatedAt]), entries.at(-1)]);
  const handlers = { onReview, onRepair, onOpen, onPause, onAssess };
  if (previous?.key === key) {
    Object.assign(previous, handlers);
    return;
  }
  previous?.observer?.disconnect();
  const view = { ...handlers, key };
  views.set(root, view);
  const labels = strings(zh);
  const rounds = roundsFor(entries);
  const scopes = new Map();
  rounds.forEach(([row], index) => {
    if (!row.assessment?.items) return;
    const path = row.ticketPath || '';
    if (!scopes.has(path)) scopes.set(path, []);
    scopes.get(path).push({ ...row, number: index + 1 });
  });
  for (const [path, rows] of scopes) {
    const identities = defectHistory(rows, path);
    for (const row of rows) {
      const items = row.assessment.items.map(item => ({ ...item, history: identities.get(item.key) }));
      rounds[row.number - 1][0] = { ...row, assessment: { ...row.assessment, items } };
    }
  }
  const latest = entries.at(-1);
  const state = stateOf(latest);
  const isRepair = latest?.kind === 'repair';
  const active = state === 'running' || state === 'needs_input';
  const closed = feature.status === 'done';
  const head = node('section', 'rr-head');
  const line = node('div', 'rr-line');
  const count = latest?.findings?.length;
  const fixed = isRepair && state === 'hold' && count && latest.findings.every(f => f.state === 'fixed');
  const summary = latest?.assessment && assessmentSummary(latest.assessment, labels);
  const title = closed ? labels.closed : !latest ? labels.empty :
    assessing ? labels.assessing : blocked ? labels.hold : progress?.reason || (summary ? summary.title :
    fixed ? (zh ? `已修正 ${count}/${count}，待複審` : `${count}/${count} fixed · Review pending`) :
    state === 'pass' ? (isRepair ? labels.wait : latest.ticketPath ? labels.reviewPass : labels.final) :
    labels[latest.kind] + ' · ' + labels[state]);
  const status = node('h2', '', title);
  status.setAttribute('role', 'status');
  line.append(status);
  if (!closed && canRepair) line.append(button('repair', labels.fix, onRepair && (() => view.onRepair()), busy || active));
  else if (!closed && canAssess) line.append(button('assess', labels.assess, () => view.onAssess(), busy || active));
  else if (!closed && canReview) {
    const resume = isRepair && state === 'pass';
    const action = button('review', !latest ? labels.first : resume ? labels.start : labels.retry,
      onReview && (() => view.onReview()), busy || active);
    if (latest && !resume) action.className = 'act sm';
    line.append(action);
  }
  if (!closed && onPause) line.append(button('pause', labels.pause, () => view.onPause()));
  head.append(line);
  if (blocked) head.append(node('p', 'rr-reason', blocked));
  if (summary?.detail) head.append(node('p', '', summary.detail));
  if (progress) {
    head.append(node('p', 'rr-counts', labels.attempts + '  ' + progress.count + ' / ' + progress.limit));
    if (progress.reason && progress.reason !== title) head.append(node('p', 'rr-reason', progress.reason));
  }
  if (!closed && isRepair && !active && state === 'pass') {
    const summary = repairSummary(rounds.at(-1), zh);
    if (summary) head.append(node('p', '', summary));
  }
  if (!closed && !active && latest && state !== 'pass') {
    head.append(node('p', '', latest.reason || latest.summary || labels.check));
  }
  const body = node('div', 'rr-wrap');
  if (!externalTrack) body.append(pipeline(feature, entries, labels, assessing));
  body.append(head);
  if (rounds.length) history(root, body, view, rounds, labels, zh);
  root.replaceChildren(body);
}
