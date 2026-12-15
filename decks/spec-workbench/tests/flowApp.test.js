import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { setTimeout as delay } from 'node:timers/promises';

const { document, window } = parseHTML(readFileSync(new URL('../index.html', import.meta.url), 'utf8'));
const $ = id => document.getElementById(id);
const f = {
  id: 'demo',
  title: 'Demo',
  design: 'docs/features/demo/design.html',
  status: 'confirmed',
  tickets: [],
  nodeTickets: {},
  screens: [],
};
const store = {
  sessions: {
    'review:demo': {
      slotKey: 'review:demo',
      kind: 'review',
      sessionId: 'old',
      status: 'done',
      featureId: 'demo',
    },
  },
};
const runs = [];
const listeners = new Set();
let onEvents;
let decision = '';
const legacy = 'CHANGES';
let review = 'CHANGES';
const deck = {
  context: async () => ({
    project: 'demo',
    branch: 'main',
    worktreePath: '/demo',
    theme: 'light',
    locale: 'en',
  }),
  docs: { index: async () => ({ features: [structuredClone(f)], docs: [] }) },
  files: {
    read: async path => ({
      content:
        '<!doctype html><html data-doc-status="confirmed" data-doc-type="' +
        (path === f.design ? 'design' : 'ticket') +
        '"><body>' + decision + '</body></html>',
    }),
  },
  store: {
    put: async (c, k, v) => {
      (store[c] ??= {})[k] = structuredClone(v);
    },
    get: async (c, k) => store[c]?.[k] || null,
    list: async c => Object.entries(store[c] || {}).map(([key, value]) => ({ key, value })),
  },
  agent: {
    onEvent: (id, cb) => { if (id === '*') onEvents = cb; },
    onState: cb => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    logs: async sessionId => ({ sessionId, exists: true, status: 'done' }),
    run: async req => {
      const sessionId = req.sessionId || 'session-' + runs.length;
      runs.push([req.actionId, sessionId]);
      const kind = req.actionId.split(':')[0];
      const token = req.prompt.match(/SWB-([\d-]+) PASS/)?.[1];
      const emit = state => listeners.forEach(cb => cb({ sessionId, state, runToken: req.runToken }));
      emit('running');
      await delay(5);
      if (kind === 'tickets')
        f.tickets = [
          {
            path: 'docs/features/demo/tickets/01-demo.html',
            title: 'Demo',
            status: 'planned',
            ready: true,
            blockedBy: [],
          },
        ];
      if (kind === 'implement') f.tickets[0].status = 'done';
      emit('done');
      const verdict = kind === 'verify' ? legacy : kind === 'review' ? review : 'PASS';
      return { sessionId, status: 'done', text: (kind === 'review' && review === 'CHANGES' ? reviewRow : kind === 'assess' ? assessRows() : 'Checks') + '\nSWB-' + token + ' ' + verdict };
    },
  },
};
Object.assign(globalThis, {
  document,
  window,
  deck,
  DOMParser: window.DOMParser,
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  requestAnimationFrame: cb => setTimeout(cb, 0),
});
window.deck = deck;
window.matchMedia = () => ({ matches: false, addEventListener() {} });
const waitUntil = async fn => {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await delay(10);
  }
  assert.fail(JSON.stringify([runs, $('note').textContent, $('toast').textContent]));
};

test('legacy changes are re-reviewed and assessed in fresh sessions before manual repair', async () => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  assert.equal($('flow-repair').hidden, false);
  f.status = 'draft';
  $('flow-repair').click();
  await waitUntil(() => runs.length === 1 && !$('flow-repair').disabled);
  f.status = 'confirmed';
  decision = '<section data-doc-kind="decisions"><div data-doc-node="question"></div></section>';
  $('flow-repair').click();
  await waitUntil(() => runs.length === 2 && !$('flow-repair').disabled);
  assert.ok(runs.every(([action]) => action.startsWith('verify:')));
  decision = '';
  $('flow-repair').click();
  $('flow-repair').click();
  await waitUntil(() => runs.length === 5 && !$('flow-repair').disabled);
  assert.deepEqual(runs.slice(2), [
    ['verify:review:demo', 'old'],
    ['review:demo', 'session-3'],
    ['assess:review:demo', 'session-4'],
  ]);
  assert.equal($('flow-verdict').dataset.verdict, 'changes');
  assert.equal(listeners.size, 1);
});

test('enabled transitions dispatch once, independent approval terminates the chain', async () => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const before = runs.length;
  review = 'PASS';
  $('flow-toggle').click();
  for (const step of ['tickets', 'implement']) {
    const option = document.querySelector('[data-flow-step="' + step + '"]');
    assert.equal(option.checked, false);
    option.checked = true;
    option.onchange();
  }
  document.querySelector('[data-act="tickets"]').click();
  const pending=$('workflow-track').querySelector('[aria-current]');
  assert.equal(pending.dataset.step,'tickets');
  assert.equal(pending.dataset.tone,'running');
  await waitUntil(() => $('flow-verdict').dataset.verdict === 'pass');
  assert.deepEqual(
    runs.slice(before).map(x => x[0]),
    ['tickets:demo', 'implement:demo', 'review:demo'],
  );
  assert.equal($('flow-repair').hidden, true);
  assert.equal(f.status, 'confirmed');
});

test('explicit review holds never fall back to checking an earlier report', async () => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  review = 'HOLD';
  document.querySelector('[data-act="review"]').click();
  await waitUntil(() => $('flow-verdict').dataset.verdict === 'hold');
  assert.equal($('flow-repair').hidden, true);
  assert.equal($('flow-repair').onclick, null);
});

test('an early empty result waits for the matching final review without running it twice', async t => {
  const original = { ...deck.agent };
  t.after(() => Object.assign(deck.agent, original));
  const before = runs.length;
  let token;
  let reads = 0;
  deck.agent.run = async req => {
    token = req.runToken;
    runs.push([req.actionId, 'early']);
    return { sessionId: 'early', status: 'done', text: '' };
  };
  deck.agent.logs = async sessionId => ++reads === 1 ? { sessionId, exists: true, status: 'running', events: [] } : ({
    sessionId, exists: true, status: 'done',
    events: [
      { kind: 'user', text: 'Review SWB-' + token + ' PASS' },
      { kind: 'assistant', text: 'Review details\nSWB-' + token + ' CHANGES' },
      { kind: 'result', payload: { status: 'completed' } },
    ],
  });
  document.querySelector('[data-act="review"]').click();
  await waitUntil(() => store.sessions['review:demo'].status === 'running' && reads > 0);
  assert.equal(store.sessions['review:demo'].reviewToken, token);
  await waitUntil(() => $('flow-verdict').dataset.verdict === 'changes');
  assert.equal($('flow-repair').hidden, true); // an unstructured CHANGES verdict grants no repair
  assert.deepEqual(runs.slice(before), [['review:demo', 'early']]);
});

test('refresh restores the pending review from its own final answer without dispatching', async t => {
  const before = runs.length;
  const original = deck.agent.logs;
  t.after(() => { deck.agent.logs = original; });
  const record = store.sessions['review:demo'];
  Object.assign(record, { status: 'running', reviewToken: '777', verdict: 'unknown' });
  deck.agent.logs = async sessionId => ({
    sessionId, exists: true, status: 'done',
    events: [
      { kind: 'user', text: 'Review SWB-777 PASS' },
      { kind: 'assistant', text: 'SWB-777 HOLD' },
      { kind: 'result', payload: { status: 'completed' } },
    ],
  });
  $('refresh').click();
  await waitUntil(() => $('flow-verdict').dataset.verdict === 'hold');
  assert.equal($('flow-repair').hidden, true);
  assert.equal(runs.length, before);
});

test('draft typed after sending a managed reply survives its completion', async () => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const option = document.querySelector('[data-flow-step="design"]');
  option.checked = true;
  option.onchange();
  if (!$('design-qa-note')) document.querySelector('#design-qa button').click();
  const type = value => {
    const area = $('design-qa-note');
    area.value = value;
    area.dispatchEvent(new window.Event('input'));
  };
  type('submitted');
  $('design-qa-send').click();
  await waitUntil(() => runs.at(-1)?.[0] === 'design-reply:demo');
  type('new unsent text');
  await waitUntil(() => store.qaDrafts?.['design:demo']?.note === 'new unsent text');
  assert.equal($('design-qa-note').value, 'new unsent text');
});

test('repair HOLD is visible after reload and manual re-review uses a new session once', async t => {
  const original = deck.agent.run;
  const before = runs.length;
  t.after(() => { deck.agent.run = original; });
  review = 'CHANGES';
  deck.agent.run = async req => {
    const result = await original(req);
    if (req.actionId.startsWith('repair:')) {
      result.text = 'Summary: fixes verified\nPause reason: missing sample\nSWB-' + req.runToken + ' HOLD';
    }
    return result;
  };
  document.querySelector('[data-act="review"]').click();
  await waitUntil(() => !$('flow-repair').hidden && !$('flow-repair').disabled);
  $('flow-repair').click();
  await waitUntil(() => store.sessions['review:demo'].kind === 'repair' && store.sessions['review:demo'].verdict === 'hold');
  $('reviews-tab').click();
  $('refresh').click();
  await delay(60);
  assert.match($('tab-reviews').textContent, /missing sample/);
  assert.equal(runs.length, before + 3);
  assert.deepEqual(runs.slice(before).map(r => r[0]), ['review:demo','assess:review:demo','repair:review:demo']);
  review = 'PASS';
  const button = $('tab-reviews').querySelector('[data-review-action="review"]');
  button.click();
  button.click();
  await waitUntil(() => $('flow-verdict').dataset.verdict === 'pass');
  assert.equal(runs.length, before + 4);
  assert.notEqual(runs.at(-1)[1], runs.at(-2)[1]);
  const earlier = $('tab-reviews').querySelectorAll('.rr-round')[1];
  earlier.open = true;
  earlier.dispatchEvent(new window.Event('toggle'));
  assert.match($('tab-reviews').textContent, /missing sample/);
  assert.equal(f.status, 'confirmed');
});

test('a blank repair is restored in place only from a matching completed reply, with no dispatch', async t => {
  const original = deck.agent.logs;
  t.after(() => { deck.agent.logs = original; });
  const rec = store.sessions['review:demo'];
  const before = runs.length;
  const size = rec.rounds.length;
  Object.assign(rec, {kind:'repair', status:'done', verdict:'unknown'});
  rec.rounds.push({kind:'repair', status:'done', verdict:'unknown', token:'776', text:'',
    ticketPath:'', sessionId:rec.sessionId, updatedAt:Date.now()});
  deck.agent.logs = async sessionId => ({sessionId, exists:true, status:'done', events:[
    {kind:'user', text:'One repair round only. SWB-776 PASS'},
    {kind:'assistant', text:'Summary: The list stays open\nSWB-776 PASS'},
    {kind:'result', payload:{status:'completed'}},
  ]});
  $('refresh').click();
  await waitUntil(() => store.sessions['review:demo'].verdict === 'pass');
  const rounds = store.sessions['review:demo'].rounds;
  assert.equal(rounds.length, size + 1);
  assert.match(rounds.at(-1).text, /The list stays open/);
  assert.equal(runs.length, before);
});

test('a late result for an already done review fills its blank round live without running work', async t => {
  await delay(230); // Let the previous run’s scheduled reload finish.
  const original = deck.agent.logs;
  t.after(() => { deck.agent.logs = original; });
  const before = runs.length;
  const rec = store.sessions['review:demo'];
  const prior = structuredClone(rec.rounds);
  const sessionId = 'late-review';
  Object.assign(rec, { kind: 'review', sessionId, status: 'done', verdict: 'unknown' });
  rec.rounds.push({ kind: 'review', sessionId, token: '101-202-303', ticketPath: '',
    status: 'done', verdict: 'unknown', text: '', updatedAt: Date.now() });
  const events = [{ kind: 'user', payload: { text: 'Review SWB-101-202-303 PASS' } },
    { kind: 'assistant', payload: { text: 'Checking' } }];
  let reads = 0;
  deck.agent.logs = async id => {
    if (id === sessionId) reads++;
    return { sessionId: id, exists: true, status: 'done', events: [...events] };
  };
  $('refresh').click();
  await waitUntil(() => reads && !$('refresh').classList.contains('spin'));
  assert.equal(store.sessions['review:demo'].verdict, 'unknown');
  const text = 'Summary: Retry loses the selection.\n' + 'Evidence. '.repeat(450) + '\nSWB-101-202-303 CHANGES';
  events.push({ kind: 'assistant', payload: { text } }, { kind: 'notice' },
    { kind: 'result', payload: { status: 'completed' } });
  onEvents({ sessionId, status: 'done', events: events.slice(-3) });
  await waitUntil(() => $('flow-verdict').dataset.verdict === 'changes');
  const restored = store.sessions['review:demo'];
  assert.deepEqual(restored.rounds.slice(0, -1), prior);
  assert.equal(restored.rounds.at(-1).text, text);
  assert.match($('tab-reviews').textContent, /Retry loses the selection/);
  assert.equal(runs.length, before);
});

test('a saved blank review retries incomplete snapshots even without a live notification', async t => {
  const before = runs.length;
  const rec = store.sessions['review:demo'];
  const size = rec.rounds.length;
  rec.verdict = 'unknown';
  Object.assign(rec.rounds.at(-1), { verdict: 'unknown', text: '' });
  const { sessionId } = rec;
  let reads = 0;
  t.mock.method(deck.agent, 'logs', async id => ({
    sessionId: id, exists: id !== sessionId || ++reads > 1, status: 'done', events: id !== sessionId || reads < 3 ? [] : [
      { kind: 'user', text: 'Review SWB-101-202-303 PASS' },
      { kind: 'assistant', text: 'Summary: Late evidence\nSWB-101-202-303 CHANGES' },
      { kind: 'result', payload: { status: 'completed' } },
    ],
  }));
  const timer = setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => timer(fn, Math.min(ms, 10), ...args));
  $('refresh').click();
  await waitUntil(() => $('tab-reviews').textContent.includes('Late evidence'));
  assert.equal(store.sessions['review:demo'].verdict, 'changes');
  assert.equal(store.sessions['review:demo'].rounds.length, size);
  assert.equal(runs.length, before);
});

test('running polls do not exhaust the retries for a delayed completed exchange', async t => {
  const before = runs.length;
  const size = store.sessions['review:demo'].rounds.length;
  let token;
  let reads = 0;
  let disabledDuringGap;
  const timer = setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => timer(fn, Math.min(ms, 10), ...args));
  t.mock.method(deck.agent, 'run', async req => {
    token = req.runToken;
    runs.push([req.actionId, 'busy']);
    return { sessionId: 'busy', status: 'running', text: '' };
  });
  t.mock.method(deck.agent, 'logs', async sessionId => {
    if (sessionId !== 'busy') return { sessionId, exists: true, status: 'done' };
    reads++;
    if (reads === 5) {
      onEvents({ sessionId, status: 'done', events: [] });
      const button = $('tab-reviews').querySelector('[data-review-action="review"]');
      disabledDuringGap = button.disabled;
      button.click();
    }
    return { sessionId, exists: true, status: reads <= 4 ? 'running' : 'done', events: reads <= 7 ? [] : [
      { kind: 'user', text: 'Review SWB-' + token + ' PASS' },
      { kind: 'assistant', text: 'Summary: Complete after a gap\nSWB-' + token + ' HOLD' },
      { kind: 'result', payload: { status: 'completed' } },
    ] };
  });
  document.querySelector('[data-act="review"]').click();
  await waitUntil(() => $('flow-verdict').dataset.verdict === 'hold');
  const saved = store.sessions['review:demo'];
  assert.equal(saved.rounds.length, size + 1);
  assert.match(saved.rounds.at(-1).text, /Complete after a gap/);
  assert.equal(disabledDuringGap, true);
  assert.equal($('flow-message').textContent, '');
  assert.equal(runs.length, before + 1);
});

const reviewRow = '| M1 | major | open | Lost card | Keep card | design#cases app.js:10 |';
const assessRows = (route = 'fix', id = 'M1', key = 'cases.card-loss') =>
  '| ' + id + ' | ' + route + ' | ' + key + ' | app.js:10 on refresh | Restore card and test |\nSnapshot: ' + 'a'.repeat(64);
function harness(t, respond) {
  const calls = [];
  t.mock.method(deck.agent, 'run', async req => {
    const id = req.sessionId || 'run-' + req.runToken;
    calls.push(req);
    const kind = req.actionId.split(':')[0];
    const [body, verdict] = await respond(kind, calls, req);
    return {sessionId:id, status:'done', text:body + '\nSWB-' + req.runToken + ' ' + verdict};
  });
  t.mock.method(deck.agent, 'logs', async sessionId => ({sessionId, exists:true, status:'done'}));
  document.querySelector('[data-act="review"]').click();
  return calls;
}
const latestRow = () => store.sessions['review:demo'].rounds?.at(-1);

test('changes open an independent plan-only assessment and wait for manual repair', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const calls = harness(t, kind => kind === 'review' ? [reviewRow, 'CHANGES'] : [assessRows(), 'PASS']);
  await waitUntil(() => latestRow()?.assessment?.items?.length === 1);
  assert.deepEqual(calls.map(c => c.actionId), ['review:demo','assess:review:demo']);
  assert.equal(calls[1].sessionId, undefined);
  assert.equal(calls[1].plan, true);
  assert.match(calls[1].prompt, /Lost card/);
  assert.equal(latestRow().assessment.items[0].route, 'fix');
  assert.equal(latestRow().verdict, 'changes');
  assert.match(latestRow().text, /Lost card/);
  assert.equal(f.status, 'confirmed');
});

test('repair receives only the assessed list and a delayed idle PASS starts one fresh review', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const timer = setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn, ms, ...args) => timer(fn, Math.min(ms, 10), ...args));
  let n = 0;
  const calls = harness(t, kind => {
    if (kind === 'review') return ++n === 1 ?
      [reviewRow + '\n| M2 | minor | new | Style | Other | guidelines label |', 'CHANGES'] : ['Verified','PASS'];
    return [assessRows().replace('Snapshot:', '| M2 | backlog | list.color | preference | unrelated |\nSnapshot:'), 'PASS'];
  });
  await waitUntil(() => latestRow()?.assessment?.items?.length === 2 && !$('flow-repair').disabled);
  $('reviews-tab').click();
  assert.equal($('flow-repair').hidden,false);
  assert.ok(!$('tab-reviews').querySelector('[data-review-action=repair]'));
  assert.ok(!$('tab-reviews').querySelector('[data-review-action=review]'));
  let reads = 0;
  const run = deck.agent.run;
  t.mock.method(deck.agent, 'run', async req => {
    if (!req.actionId.startsWith('repair:')) return run(req);
    calls.push(req);
    return {sessionId:req.sessionId,status:'idle',text:''};
  });
  t.mock.method(deck.agent, 'logs', async sessionId => {
    const token = calls.at(-1).runToken;
    return {sessionId, status:'idle', exists:true, events:++reads < 3 ? [] : [
      {kind:'user',text:'SWB-' + token + ' PASS'},
      {kind:'assistant',text:'Verified M1\nSWB-' + token + ' PASS'},
      {kind:'result',payload:{status:'completed'}},
    ]};
  });
  $('flow-repair').click();
  $('flow-repair').click();
  await waitUntil(() => latestRow()?.kind === 'review' && latestRow()?.verdict === 'pass');
  assert.deepEqual(calls.map(r => r.actionId), ['review:demo','assess:review:demo','repair:review:demo','review:demo']);
  assert.match(calls[2].prompt, /M1/);
  assert.doesNotMatch(calls[2].prompt, /M2|"unrelated"/);
  assert.equal(calls[2].sessionId, 'run-' + calls[0].runToken);
  assert.equal(calls[3].sessionId,undefined);
  assert.equal(f.status,'confirmed');
});

function setAuto(enabled) {
  const box = document.querySelector('[data-flow-step="autoRepair"]');
  box.checked = enabled;
  box.onchange();
}

async function cycleHarness(t, same, intercept) {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const timer = setTimeout;
  t.mock.method(globalThis, 'setTimeout', (fn,ms,...args) => timer(fn, Math.min(ms,10), ...args));
  setAuto(true);
  $('reviews-tab').click();
  let n = 0;
  const calls = harness(t, async (kind, calls, req) => {
    await intercept?.(kind, req);
    if (kind === 'review') return [reviewRow.replace('M1','M' + ++n), 'CHANGES'];
    if (kind === 'assess') return [assessRows('fix', 'M' + n, 'card.trigger-' + (same ? 1 : n)), 'PASS'];
    return ['Fixed','PASS'];
  });
  return calls;
}

test('automatic review stops after three repairs with a final review and survives reload', async t => {
  const calls = await cycleHarness(t, false);
  await waitUntil(() => $('tab-reviews').textContent.includes('3 / 3') &&
    $('tab-reviews').textContent.includes('Repair limit reached'));
  assert.deepEqual(calls.map(c => c.actionId.split(':')[0]),
    ['review','assess','repair','review','assess','repair','review','assess','repair','review','assess']);
  $('refresh').click();
  await delay(50);
  assert.equal(calls.length,11);
  assert.equal(f.status,'confirmed');
  setAuto(false);
});

test('renumbering a recurring defect still stops repair after two attempts', async t => {
  const calls = await cycleHarness(t, true);
  await waitUntil(() => $('tab-reviews').textContent.includes('No progress'));
  assert.equal(calls.filter(r => r.actionId.startsWith('repair:')).length,2);
  assert.equal(calls.length,8);
  setAuto(false);
  assert.doesNotMatch($('tab-reviews').querySelector('h2').textContent,/Turn off auto repair/);
  assert.match($('tab-reviews').querySelector('h2').textContent,/No progress/);
  assert.equal($('flow-repair').hidden,false);
});

test('human takeover while assessing blocks the next repair and disables auto mode', async t => {
  const calls = await cycleHarness(t, false, kind => {
    if (kind === 'assess') document.querySelector('[data-review-action=pause]').click();
  });
  await waitUntil(() => latestRow()?.assessment && $('tab-reviews').textContent.includes('Paused by you'));
  assert.equal(calls.length,2);
  assert.equal(document.querySelector('[data-flow-step="autoRepair"]').checked, false);
});

test('unconfirmed repair reservation stops auto and removes the ready action', async t => {
  const put = deck.store.put;
  let rejected = false;
  t.mock.method(deck.store, 'put', async (collection,key,value) => {
    if (collection === 'sessions' && value.rounds?.at(-1)?.spent) {
      rejected = true;
      throw new Error('disk full');
    }
    return put(collection,key,value);
  });
  const calls = await cycleHarness(t,false);
  await waitUntil(() => rejected);
  assert.equal(calls.length,2);
  assert.match($('tab-reviews').textContent, /Could not confirm the saved repair request/);
  assert.equal(document.querySelector('[data-review-action=repair]'), null);
  assert.equal($('flow-repair').hidden, true);
  setAuto(false);
});

test('assessor HOLD shows reason and keeps repair blocked', async t => {
  const calls = harness(t, kind => kind === 'review' ? [reviewRow,'CHANGES'] :
    ['Pause reason: Missing original test inputs','HOLD']);
  await waitUntil(() => latestRow()?.assessment?.verdict === 'hold');
  assert.equal(calls.length,2);
  assert.match($('tab-reviews').querySelector('.rr-head').textContent, /Missing original test inputs/);
  assert.equal(document.querySelector('[data-review-action=repair]'), null);
});

test('different persisted source text cannot silently authorize a repair', async t => {
  const get = deck.store.get;
  let stale = false;
  t.mock.method(deck.store, 'get', async (collection,key) => {
    const copy = structuredClone(await get(collection,key));
    if (collection === 'sessions' && copy?.rounds?.at(-1)?.assessment) {
      copy.rounds.at(-1).text = 'Superseded';
      stale = true;
    }
    return copy;
  });
  const calls = await cycleHarness(t,false);
  await waitUntil(() => stale);
  assert.equal(calls.length,2);
  assert.match($('tab-reviews').textContent, /Could not confirm the saved repair request/);
  setAuto(false);
});

test('enabling auto after assessment counts Verify & Repair and respects the same limit', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  $('reviews-tab').click();
  setAuto(false);
  t.after(() => setAuto(false));
  let n = 0;
  const calls = harness(t, kind => {
    if (kind === 'review') return [reviewRow.replace('M1','M' + ++n), 'CHANGES'];
    if (kind === 'assess') return [assessRows('fix','M' + n,'list.loss-' + n), 'PASS'];
    return ['Fixed','PASS'];
  });
  await waitUntil(() => calls.length === 2 && latestRow()?.assessment && !$('flow-repair').disabled);
  setAuto(true);
  $('flow-repair').click();
  await waitUntil(() => calls.length >= 5 && latestRow()?.assessment);
  assert.equal(store.sessions['review:demo'].cycle.auto, true);
  await waitUntil(() => $('tab-reviews').textContent.includes('Repair limit reached'));
  assert.equal(calls.length, 11);
  assert.match($('tab-reviews').textContent, /3 \/ 3/);
  assert.equal($('flow-repair').hidden, true);
});

test('a reused session reserves its actual turn and late status writes cannot undo completed repair', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  setAuto(false);
  let n = 0;
  let reserved;
  const calls = harness(t, (kind, calls, req) => {
    if (kind === 'review') return ++n === 1 ? [reviewRow,'CHANGES'] : ['Verified','PASS'];
    if (kind === 'assess') return [assessRows(),'PASS'];
    reserved = structuredClone(latestRow());
    for (const state of ['running','done']) {
      for (const cb of listeners) cb({state,sessionId:req.sessionId,runToken:req.runToken});
    }
    return ['Restored card','PASS'];
  });
  await waitUntil(() => calls.length === 2 && !$('flow-repair').disabled);
  const put = deck.store.put;
  t.mock.method(deck.store, 'put', async (collection,key,value) => {
    if (collection === 'sessions' && value.kind === 'repair' && value.reviewToken) await delay(60);
    return put(collection,key,value);
  });
  $('flow-repair').click();
  await waitUntil(() => calls.length === 4);
  await delay(100);
  assert.equal(reserved.repairToken,calls[2].runToken);
  assert.equal(latestRow().kind,'review');
  assert.equal(latestRow().verdict,'pass');
  const row = store.sessions['review:demo'].rounds.at(-2);
  assert.equal(row.token,calls[2].runToken);
  assert.match(row.text,/Restored card/);
  assert.equal(calls.length,4);
});

test('failed repair completion write leaves the spent request and blocks follow-up dispatch', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  $('reviews-tab').click();
  setAuto(false);
  const calls = harness(t, kind => kind === 'review' ? [reviewRow,'CHANGES'] :
    kind === 'assess' ? [assessRows(),'PASS'] : ['Fixed','PASS']);
  await waitUntil(() => calls.length === 2 && !$('flow-repair').disabled);
  let rejected = false;
  const put = deck.store.put;
  t.mock.method(deck.store, 'put', async (collection,key,value) => {
    if (collection === 'sessions' && value.kind === 'repair' && value.verdict === 'pass') {
      rejected = true;
      throw new Error('disk full');
    }
    return put(collection,key,value);
  });
  $('flow-repair').click();
  await waitUntil(() => rejected);
  await delay(30);
  assert.equal(calls.length,3);
  assert.equal(latestRow().repairToken,calls[2].runToken);
  assert.match($('tab-reviews').textContent,/could not be saved/i);
});

test('a 2.6.0 spent review recovers only its exact subsequent repair and waits for independent review', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  setAuto(false);
  $('reviews-tab').click();
  let n = 0;
  const calls = harness(t, kind => kind === 'review' ? ++n === 1 ? [reviewRow,'CHANGES'] : ['Verified','PASS'] :
    [assessRows(),'PASS']);
  await waitUntil(() => calls.length === 2 && !$('flow-repair').disabled);
  const rec = store.sessions['review:demo'];
  const row = latestRow();
  row.spent = '1-2-3';
  delete row.repairToken;
  const {repairPrompt, flowInstruction} = await import('../src/flow.js');
  const prompt = repairPrompt(f,'',false,row.assessment) + '\n\n' + flowInstruction('9-8-7',false,'repair');
  const turn = (turnId, input, output) => [
    {kind:'user',turnId,payload:{text:input}},
    {kind:'assistant',turnId,payload:{text:output}},
    {kind:'notice'},
    {kind:'result',turnId,payload:{status:'completed'}},
  ];
  let events;
  let reads = 0;
  t.mock.method(deck.agent, 'logs', async sessionId => {
    reads++;
    return {sessionId,status:'done',exists:true,events};
  });
  const review = turn('first',calls[0].prompt,row.text);
  const reply = 'Summary: Recovered fixes\nSWB-9-8-7 PASS';
  const refresh = async data => {
    events = data;
    const before = reads;
    $('refresh').click();
    await waitUntil(() => reads > before && !$('refresh').classList.contains('spin'));
  };
  for (const bad of [prompt.replace('M1','M9'),prompt.replace('demo','other'),
    prompt.replace('a'.repeat(64),'b'.repeat(64)),prompt.replaceAll('9-8-7','9-8-6')]) {
    await refresh([...review, ...turn('second',bad,reply)]);
    assert.equal(latestRow().spent,'1-2-3');
    assert.match($('tab-reviews').textContent,/could not verify/i);
  }
  await refresh([...turn('first',calls[0].prompt,'Other\nSWB-' + row.token + ' CHANGES'), ...turn('second',prompt,reply)]);
  assert.equal(latestRow().spent,'1-2-3');
  await refresh([...review,...turn('second',prompt,reply)]);
  assert.equal(latestRow().kind,'repair');
  assert.equal(latestRow().token,'9-8-7');
  assert.equal(latestRow().verdict,'pass');
  assert.equal(store.sessions['review:demo'].rounds.length,rec.rounds.length+1);
  assert.match($('tab-reviews').textContent,/Start independent review/);
  assert.equal(calls.length,2);
  const button = document.querySelector('[data-review-action=review]');
  button.click();
  button.click();
  await waitUntil(() => calls.length === 3 && latestRow()?.kind === 'review');
  assert.equal(calls[2].sessionId,undefined);
  assert.equal(calls[2].actionId,'review:demo');
});

test('timeout with no push recovers from logs without dispatch, even with auto still enabled', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  $('reviews-tab').click();
  setAuto(false);
  t.after(() => setAuto(false));
  const calls = harness(t, kind => kind === 'review' ? [reviewRow,'CHANGES'] : [assessRows(),'PASS']);
  await waitUntil(() => calls.length === 2 && !$('flow-repair').disabled);
  setAuto(true);
  const run = deck.agent.run;
  let events;
  t.mock.method(deck.agent, 'run', async req => {
    if (!req.actionId.startsWith('repair:')) return run(req);
    calls.push(req);
    const turn = (input, output) => [
      {kind:'user',text:input}, {kind:'assistant',text:output}, {kind:'result',payload:{status:'completed'}},
    ];
    events = [...turn(calls[0].prompt,latestRow().text), ...turn(req.prompt,'Summary: Late fix\nSWB-' + req.runToken + ' PASS')];
    throw new Error('timeout');
  });
  t.mock.method(deck.agent, 'logs', async sessionId => ({sessionId,status:'done',exists:true,events}));
  await delay(250);
  $('flow-repair').click();
  await waitUntil(() => latestRow().kind === 'repair' && latestRow().verdict === 'pass');
  assert.equal(calls.length,3);
  assert.match($('tab-reviews').textContent,/1 \/ 3/);
  document.querySelector('[data-review-action=review]').click();
  await waitUntil(() => calls.length >= 5 && latestRow()?.assessment);
  assert.equal(calls.length,5);
  assert.equal(store.sessions['review:demo'].cycle.auto,false);
});

test('main toolbar shows the manifest version and keeps project summaries in the design only', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  f.summary = 'Project-only onboarding text';
  t.after(() => { delete f.summary; });
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  const manifest = JSON.parse(readFileSync(new URL('../deck.json', import.meta.url)));
  assert.equal(manifest.version,'2.10.1');
  assert.deepEqual(manifest.capabilities.exec, ['rm','agy']);
  assert.equal($('topbar').querySelector('#deck-version').textContent,'v' + manifest.version);
  assert.doesNotMatch($('pane-feature').outerHTML + $('feats').outerHTML,/Project-only onboarding text/);
  assert.equal(f.summary,'Project-only onboarding text');
});

test('a final assessment with suggestions only reports disagreement instead of limit exhaustion', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  $('reviews-tab').click();
  setAuto(true);
  t.after(() => setAuto(false));
  let n = 0;
  const calls = harness(t, kind => {
    if (kind === 'review') return [reviewRow.replace('M1','M' + ++n),'CHANGES'];
    if (kind === 'assess') return [assessRows(n > 3 ? 'backlog' : 'fix','M' + n,'case.loss-' + n),'PASS'];
    return ['Verified','PASS'];
  });
  await waitUntil(() => calls.length === 11 && latestRow()?.assessment);
  assert.match($('tab-reviews').querySelector('h2').textContent,/No defects to fix/);
  assert.match($('tab-reviews').textContent,/3 \/ 3/);
  assert.doesNotMatch($('tab-reviews').textContent,/Repair limit reached/);
});

test('unavailable storage keeps the unconfirmed assessment visible after refresh without authorizing edits', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  $('reviews-tab').click();
  const prior = store.sessions['review:demo'];
  delete store.sessions['review:demo'];
  t.after(() => { store.sessions['review:demo'] = prior; setAuto(false); });
  setAuto(true);
  t.mock.method(deck.store,'put',async () => { throw new Error('disk full'); });
  const calls = harness(t, kind => kind === 'review' ? [reviewRow,'CHANGES'] : [assessRows(),'PASS']);
  await waitUntil(() => calls.length === 2 && $('tab-reviews').textContent.includes('Could not confirm'));
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  assert.match($('tab-reviews').querySelector('.rr-head').textContent,/Could not confirm/);
  assert.match($('tab-reviews').textContent,/Lost card/);
  assert.equal(calls.length,2);
  assert.equal(document.querySelector('[data-review-action=repair]'),null);
});

test('a host returning the previous repair session cannot approve its own work', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  $('reviews-tab').click();
  setAuto(false);
  const calls = harness(t, kind => kind === 'review' ? [reviewRow,'CHANGES'] : [assessRows(),'PASS']);
  await waitUntil(() => calls.length === 2 && !$('flow-repair').disabled);
  const run = deck.agent.run;
  t.mock.method(deck.agent,'run',async req => {
    if (req.actionId.startsWith('repair:')) return run(req);
    calls.push(req);
    const sessionId = calls[2].sessionId;
    for (const cb of listeners) cb({state:'running',sessionId,runToken:req.runToken});
    return {sessionId,status:'done',text:'Self checked\nSWB-' + req.runToken + ' PASS'};
  });
  $('flow-repair').click();
  await waitUntil(() => calls.length === 4);
  await delay(30);
  assert.equal(latestRow().kind,'repair');
  assert.match($('tab-reviews').textContent,/Start independent review/);
});

test('English navigation derives Han feature labels from IDs without changing source titles or review prompts', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const source = [
    { ...f,id:'board-export-history',title:'匯出紀錄',design:'docs/features/board-export-history/design.html' },
    { ...f,id:'board-v1-closeout',title:'Board 收尾',design:'docs/features/board-v1-closeout/design.html' },
    { ...f,id:'board-next',title:'Keep This UI Name',design:'docs/features/board-next/design.html' },
  ];
  t.mock.method(deck.docs,'index',async () => ({ features:structuredClone(source),docs:[] }));
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  const items = [...$('feats').querySelectorAll('.feat')];
  const choose = id => items.find(item => item.querySelector('.fid').textContent === id);
  const main = choose(source[0].id);
  assert.equal(main.querySelector('b').textContent,'Board Export History');
  assert.equal(main.title,'Board Export History');
  assert.equal(choose(source[1].id).title,'Board V1 Closeout');
  assert.equal(choose(source[2].id).title,'Keep This UI Name');
  main.click();
  assert.equal($('f-title').textContent,'Board Export History');
  assert.equal($('f-id').textContent,'board-export-history');
  $('f-more').click();
  $('ctx-menu').querySelector('.danger-item').click();
  assert.match($('confirm-body').textContent,/Board Export History/);
  $('confirm-cancel').click();
  const calls = harness(t, () => ['Ready','PASS']);
  await waitUntil(() => calls.length === 1);
  assert.match(calls[0].prompt,/board-export-history "匯出紀錄"/);
  const context = deck.context;
  t.mock.method(deck,'context',async () => ({...await context(),locale:'zh-TW'}));
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  assert.equal($('f-title').textContent,'匯出紀錄');
});

test('English ticket navigation shows the number once and uses the filename for Han titles', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const ticket = { n:'01',path:'docs/features/demo/tickets/01-live-overview.html',title:'01 即時總覽',status:'planned',blockedBy:[] };
  const other = { ...ticket,n:'02',path:'docs/features/demo/tickets/02-something.html',title:'02 Custom API label' };
  const source = { ...f,tickets:[ticket,other] };
  t.mock.method(deck.docs,'index',async () => ({features:[structuredClone(source)],docs:[]}));
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  document.querySelector('[data-tab=tickets]').click();
  const buttons = $('rows').querySelectorAll('.req-main');
  assert.match(buttons[0].querySelector('.t').textContent,/^01\s*Live Overview$/);
  assert.match(buttons[1].querySelector('.t').textContent,/^02\s*Custom API label$/);
  buttons[0].click();
  assert.match($('ticket-back').textContent,/01 Live Overview/);
  assert.equal($('ticket-frame').querySelector('iframe').title,'Live Overview');
  $('ticket-head-acts').querySelector('.more-btn').click();
  $('ctx-menu').querySelector('.danger-item').click();
  assert.match($('confirm-body').textContent,/Live Overview/);
  assert.doesNotMatch($('confirm-body').textContent,/即時總覽/);
  $('confirm-cancel').click();
  const context = deck.context;
  t.mock.method(deck,'context',async () => ({...await context(),locale:'zh-TW'}));
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  assert.match($('ticket-back').textContent,/01 即時總覽/);
  assert.match($('ticket-frame').querySelector('iframe').title,/即時總覽/);
});

test('English screen tabs use meaningful IDs and unique numbered fallbacks for Han titles', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const screens = [{id:'live-overview',title:'即時總覽'},{id:'s2',title:'檢查'},
    {id:'3',title:'查看'},{id:'details',title:'Other UI'},{id:'未知',title:'狀態'}];
  const source = { ...f,prototype:'docs/features/demo/prototype.html',screens };
  t.mock.method(deck.docs,'index',async () => ({features:[structuredClone(source)],docs:[]}));
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  document.querySelector('[data-tab=prototype]').click();
  const labels = () => [...$('screens').querySelectorAll('button')].map(btn => btn.textContent);
  assert.deepEqual(labels(),['Live Overview','Screen 2','Screen 3','Other UI','Screen 5']);
  const context = deck.context;
  t.mock.method(deck,'context',async () => ({...await context(),locale:'zh-TW'}));
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  assert.deepEqual(labels(),screens.map(screen => screen.title));
});

test('English prototype linking tooltips display node IDs as labels and preserve ticket references', async t => {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const path = 'docs/features/demo/tickets/01-next.html';
  const source = { ...f,updated:'2.6.2',prototype:'docs/features/demo/prototype.html',
    nodeTickets:{'next-action':[path]},tickets:[{path,n:'01',status:'planned',title:'Next'}] };
  t.mock.method(deck.docs,'index',async () => ({features:[structuredClone(source)],docs:[]}));
  t.mock.method(deck.files,'read',async () => ({content:'<html><body><div data-doc-node="next-action"><span data-doc-label>下一步</span></div></body></html>'}));
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  document.querySelector('[data-tab=prototype]').click();
  const messages = [];
  const frame = $('proto-frame').querySelector('iframe');
  const target = {postMessage:message => messages.push(message)};
  Object.defineProperty(frame,'contentWindow',{value:target,configurable:true});
  const event = new window.Event('message');
  Object.assign(event,{source:target,data:{type:'doc:ready'}});
  window.dispatchEvent(event);
  const trace = messages.find(message => message.type === 'doc:trace');
  assert.equal(trace.labels['next-action'],'Next Action · Ticket 01');
});

const tdPlan = {
  project:'Report viewer',change:'Refresh',evidence:'design.html#report',level:'Standard',
  risks:{impact:false,sensitive:false,external:false,sources:true,time:false,variable:false,interfaces:false},
  questions:[],cases:[{id:'TD01',rule:'Current data',action:'Refresh',expected:'New total',
    counterexample:'Never use expired total',seam:'Report API'}],
};
async function designHarness(t, id, plan = tdPlan) {
  await import('../src/app.js');
  await waitUntil(() => $('app').dataset.state === 'ready');
  const source = {...f,id,design:'docs/features/'+id+'/design.html',tickets:[],status:'confirmed'};
  const files = { [source.design]:'<html data-doc-type="design" data-doc-status="confirmed"><body><p>Report</p></body></html>' };
  const path = 'docs/features/'+id+'/test-design.json';
  const calls = [];
  t.mock.method(deck.docs,'index',async () => ({features:[structuredClone(source)],docs:[]}));
  const prev = deck.files;
  deck.files = {
    list:async () => Object.keys(files).map(path=>({name:path.split('/').pop(),path})),
    read:async path => ({content:files[path]}),
    write:async (p,text) => { assert.equal(p,path);files[path]=text; },
  };
  t.after(() => {deck.files=prev});
  t.mock.method(deck.agent,'run',async req => {
    calls.push(req);
    const body = req.actionId.startsWith('testDesignReview:') ?
      {reason:'Evidence is complete',challenge:'Offline case covered'} : plan;
    return {sessionId:'design-'+req.runToken,status:'done',text:JSON.stringify(body)+'\nSWB-'+req.runToken+' PASS'};
  });
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin') && $('f-id').textContent === id);
  assert.ok($('test-design-analyze'));
  await waitUntil(() => !$('test-design-analyze').disabled);
  return {path,files,calls,source};
}
test('Test Design opts in per feature and reads the risk floor and cases back from disk',async t => {
  const {files,path,calls}=await designHarness(t,'td-baseline');
  assert.equal(calls.length,0);
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design-status').textContent.includes('Enhanced'));
  assert.equal(calls.length,1);
  assert.equal(calls[0].plan,true);
  assert.equal(calls[0].wait,true);
  assert.match(files[path],/TD01/);
  assert.match($('test-design-body').textContent,/Never use expired total/);
  assert.equal($('test-design-review').hidden,false);
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin'));
  assert.equal(calls.length,1);
});

test('Test Design requires a separate plan-only session and keeps review objections across revisions',async t => {
  const {calls,files,path}=await designHarness(t,'td-review');
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  const run=deck.agent.run;
  const refuse = async req => {
    const out=await run(req);
    out.text=out.text.replace(' PASS',' CHANGES');
    return out;
  };
  deck.agent.run=refuse;
  $('test-design-review').click();
  await waitUntil(() => $('test-design').dataset.state === 'changes');
  assert.match($('test-design-body').textContent,/Offline case covered/);
  assert.match($('test-design-status').textContent,/Review finished.*Changes requested.*Revise test design/);
  assert.equal(calls[1].sessionId,undefined);
  assert.equal(calls[1].plan,true);
  assert.match(calls[1].prompt,/TD01/);
  deck.agent.run=run;
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  assert.match(calls[2].prompt,/Offline case covered/);
  assert.equal(JSON.parse(files[path]).versions.length,2);
  $('test-design-review').click();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  assert.match($('test-design-status').textContent,/v2/);
  assert.match($('test-design-body').textContent,/Earlier versions/);
});

test('Test Design gates direct and ticket work, rechecking evidence and ignoring progress changes',async t => {
  const {files,path,calls,source}=await designHarness(t,'td-routes');
  const action=kind=>document.querySelector('[data-act='+kind+']');
  files[source.design]=files[source.design].replace('<p>','<p class="st-planned" data-doc-status="planned" data-doc-node="x">');
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  assert.equal($('test-design-review').classList.contains('primary-soft'),true);
  assert.equal(action('tickets').disabled,true);
  assert.match(action('implement').title,/Test Design/);
  $('test-design-review').click();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  files[source.design]=files[source.design].replaceAll('planned','done')
    .replace('</body>','<section data-doc-block="tickets">Generated tickets</section></body>');
  action('tickets').click();
  await waitUntil(() => calls.length === 3);
  assert.match(calls[2].prompt,/TD01/);
  assert.match(calls[2].prompt,/test-design.json/);
  action('implement').click();
  await waitUntil(() => calls.length === 4);
  assert.match(calls[3].prompt,/Never use expired total/);
  files[source.design]=files[source.design].replace('Report','Revised');
  await waitUntil(() => !action('implement').disabled);
  action('implement').click();
  await waitUntil(() => $('test-design').dataset.state === 'stale');
  assert.equal(calls.length,4);
  files[path]=files[path].replace('New total','Old total');
  $('refresh').click();
  await waitUntil(() => $('test-design').dataset.state === 'invalid');
  assert.equal(action('tickets').disabled,true);
});

test('Test Design can retry a failed first write without starting a paid session',async t => {
  const {calls}=await designHarness(t,'td-fail-write');
  const save=deck.files.write;
  deck.files.write=async () => {throw new Error('No permission');};
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state !== 'working');
  assert.equal(calls.length,0);
  assert.equal($('test-design-analyze').disabled,false);
  deck.files.write=save;
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  assert.equal(calls.length,1);
});

test('Test Design repair uses scoped evidence and brings coverage gaps back to a new version',async t => {
  const {files,path}=await designHarness(t,'td-repair',{...tdPlan,risks:{...tdPlan.risks,sources:false}});
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  let reviews=0;
  const calls=harness(t,kind=>{
    if (kind==='review') return ++reviews===1 ? [reviewRow,'CHANGES'] : ['Rechecked total','PASS'];
    if (kind==='assess') return [assessRows(),'PASS'];
    if (kind==='testDesign') return [JSON.stringify(tdPlan),'PASS'];
    return ['Late event caused loss','PASS'];
  });
  const latest=()=>store.sessions['review:td-repair']?.rounds?.at(-1);
  await waitUntil(() => latest()?.assessment && !$('flow-repair').disabled);
  assert.match(calls[0].prompt,/TD01/);
  $('flow-repair').click();
  await waitUntil(() => latest()?.kind === 'review' && latest()?.verdict === 'pass');
  assert.match(calls[2].prompt,/TD01/);
  assert.match(calls[2].prompt,/root cause/);
  assert.match(calls[2].prompt,/coverage gap/);
  for (const req of calls.filter(c=>c.actionId.startsWith('review:'))) {
    assert.match(req.prompt,/every approved case ID/);
    assert.match(req.prompt,/original requirement/);
    assert.match(req.prompt,/expected and actual screenshots/);
    assert.match(req.prompt,/HOLD for missing required evidence/);
  }
  await waitUntil(() => !$('test-design-analyze').disabled);
  $('test-design-analyze').click();
  await waitUntil(() => JSON.parse(files[path]).versions.length === 2);
  assert.match(calls.at(-1).prompt,/Late event caused loss/);
  assert.match(calls.at(-1).prompt,/Lost card/);
  assert.doesNotMatch(calls.at(-1).prompt,/SWB-.* CHANGES/);
});

test('Test Design still permits review while paused and does not spend a repair attempt',async t => {
  await designHarness(t,'td-hold');
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  const calls=harness(t,kind=>kind==='review'?[reviewRow,'CHANGES']:[assessRows(),'PASS']);
  const latest=()=>store.sessions['review:td-hold']?.rounds?.at(-1);
  await waitUntil(() => latest()?.assessment && !$('test-design-analyze').disabled);
  assert.ok($('flow-repair').hidden || $('flow-repair').disabled);
  assert.equal(calls.length,2);
  assert.equal(latest()?.spent,undefined);
});

test('Test Design checks host hashing support before enrollment and leaves opt-out work available',async t => {
  const {calls,path,files}=await designHarness(t,'td-crypto');
  const crypto=Object.getOwnPropertyDescriptor(globalThis,'crypto');
  t.after(()=>Object.defineProperty(globalThis,'crypto',crypto));
  Object.defineProperty(globalThis,'crypto',{configurable:true,value:{}});
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin') && $('test-design').dataset.state !== 'working');
  assert.equal($('test-design-analyze').disabled,true);
  assert.match($('test-design-next').textContent,/SHA-256/);
  assert.equal(document.querySelector('[data-act=implement]').disabled,false);
  assert.equal(files[path],undefined);
  assert.equal(calls.length,0);
});

test('Test Design uses project rules and closes both automatic ticket paths on pending review',async t => {
  let designRules='Validate all totals';
  const saved=deck.params;
  deck.params={get:async () => ({values:{autoTickets:true,designRules}})};
  t.after(()=>{deck.params=saved;});
  const {calls}=await designHarness(t,'td-auto');
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  assert.match(calls[0].prompt,/Validate all totals/);
  const reply=()=>{
    document.querySelector('[data-tab=design]').click();
    if (!$('design-qa-note')) document.querySelector('#design-qa button').click();
    const area=$('design-qa-note');
    area.value='Clarification';
    area.dispatchEvent(new window.Event('input'));
    $('design-qa-send').click();
  };
  reply();
  await waitUntil(() => calls.length === 2 && !$('design-qa-send').disabled);
  assert.doesNotMatch(calls[1].prompt,/spec-workbench-to-tickets/);
  assert.match(calls[1].prompt,/Do not cut tickets/);
  const option=document.querySelector('[data-flow-step="design"]');
  option.checked=true;
  option.onchange();
  reply();
  await waitUntil(() => calls.length >= 3 && !$('design-qa-send').disabled);
  await delay(50);
  assert.equal(calls.length,3);
  assert.equal(calls[2].wait,true);
  designRules='Use a new source';
  $('refresh').click();
  await waitUntil(() => $('test-design').dataset.state === 'stale');
});

test('Test Design rejects old approvals restored over a revision and incomplete listings',async t => {
  const {files,path}=await designHarness(t,'td-rollback',{...tdPlan,risks:{...tdPlan.risks,sources:false}});
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  const v1=files[path];
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design-status').textContent.includes('v2'));
  files[path]=v1;
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin') && $('test-design').dataset.state !== 'working');
  assert.notEqual($('test-design').dataset.state,'ready');
  deck.files.list=async () => {throw new Error('permission denied');};
  $('refresh').click();
  await waitUntil(() => $('test-design').dataset.state === 'invalid');
  assert.equal(document.querySelector('[data-act=tickets]').disabled,true);
});

test('Test Design preserves a baseline across a later ticket sync but detects a changed requirement date',async () => {
  const {syncDesignTicketItem}=await import('../src/docOps.js');
  const {designBasis}=await import('../src/testDesign.js');
  const path='docs/features/invoice-cache/tickets/02-miss-load.html';
  const original=readFileSync(new URL('../sample/docs/features/invoice-cache/design.html',import.meta.url),'utf8')
    .replace('</main>','<p>Deadline 2026-11-12</p></main>');
  const synced=syncDesignTicketItem(original,path,'done','2026-11-16');
  assert.match(synced,/data-doc-created="2026-11-12"/);
  assert.match(synced,/data-doc-date="2026-11-16"/);
  assert.ok(designBasis(original)===designBasis(synced));
  assert.notEqual(designBasis(synced),designBasis(synced.replace('Deadline 2026-11-12','Deadline 2026-11-13')));
});

test('Test Design retries a saved successor after file readback or silent seal failures without unlocking work',async t => {
  const {calls,path,files}=await designHarness(t,'td-retry-seal',{...tdPlan,risks:{...tdPlan.risks,sources:false}});
  const revise=()=> $('test-design-analyze').click();
  revise();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  const read=deck.files.read;
  const write=deck.files.write;
  let unreadable=false;
  deck.files.write=async (...args)=>{await write(...args);unreadable=true;};
  deck.files.read=async p=>{
    if (unreadable && p===path) {unreadable=false;throw new Error('transient');}
    return read(p);
  };
  revise();
  await waitUntil(() => $('test-design').dataset.state !== 'working');
  assert.equal($('test-design').dataset.state,'pending');
  assert.equal(calls.length,1);
  deck.files.write=write;
  const put=deck.store.put;
  t.mock.method(deck.store,'put',async (c,k,v)=>{
    if (c==='testBaselines' && !JSON.parse(files[path]).pending) return;
    return put(c,k,v);
  });
  revise();
  await waitUntil(() => $('test-design').dataset.state !== 'working');
  assert.equal($('test-design').dataset.state,'pending');
  assert.equal(calls.length,2);
  deck.store.put=put;
  revise();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  assert.equal(JSON.parse(files[path]).versions.length,3);
});

test('Test Design isolates enrollment across worktrees with the same feature ID',async t => {
  const {path,files}=await designHarness(t,'td-other');
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  const context=deck.context;
  t.mock.method(deck,'context',async () => ({...await context(),worktreePath:'/other',branch:'alternate'}));
  delete files[path];
  $('refresh').click();
  await waitUntil(() => !$('refresh').classList.contains('spin') && $('test-design').dataset.state !== 'working');
  assert.equal($('test-design').dataset.state,'optional');
});

test('Test Design verifies live rules at dispatch even without a change notification',async t => {
  const saved=deck.params;
  let rules='Initial rule';
  deck.params={get:async () => ({values:{designRules:rules}})};
  t.after(()=>{deck.params=saved;});
  const {calls}=await designHarness(t,'td-live',{...tdPlan,risks:{...tdPlan.risks,sources:false}});
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  rules='New rule';
  const work=document.querySelector('[data-act=implement]');
  work.click();
  await waitUntil(() => calls.length > 1 || $('test-design').dataset.state === 'stale');
  assert.equal(calls.length,1);
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  assert.match(calls[1].prompt,/New rule/);
  deck.params.get=async () => {throw new Error('rules unavailable');};
  work.click();
  await waitUntil(() => $('test-design').dataset.state === 'invalid');
  assert.match($('test-design-status').textContent,/Project rules unavailable/);
  assert.match($('test-design-next').textContent,/Refresh/);
  assert.equal(calls.length,2);
});

test('Test Design rejects known review sessions and earlier failed test sessions despite a valid marker',async t => {
  store.sessions['review:td-session']={sessionId:'old-review',slotKey:'review:td-session',featureId:'td-session',kind:'review',status:'done',
    rounds:[{sessionId:'older-review',assessment:{sessionId:'old-assessment'}}]};
  const {files,path}=await designHarness(t,'td-session');
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  const run=deck.agent.run;
  for (const [sessionId,error] of [['old-review'],['older-review'],['old-assessment'],['failed','timeout'],['failed']]) {
    deck.agent.run=async req => ({...await run(req),sessionId,error});
    $('test-design-review').click();
    await waitUntil(() => $('test-design').dataset.state !== 'working');
    assert.equal($('test-design').dataset.state,'wait');
    assert.equal(JSON.parse(files[path]).versions[0].review,undefined);
    assert.equal($('test-design-recover').hidden,true);
  }
});

test('Test Design stops dispatch when project rules change during the last baseline read',async t => {
  const saved=deck.params;
  deck.params={get:async () => ({values:{designRules:'Original rule'}})};
  t.after(()=>{deck.params=saved;});
  const {calls}=await designHarness(t,'td-race',{...tdPlan,risks:{...tdPlan.risks,sources:false}});
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  let reads=0;
  deck.params.get=async () => ({values:{designRules:++reads<3?'Original rule':'Changed at dispatch'}});
  document.querySelector('[data-act=implement]').click();
  await waitUntil(() => calls.length > 1 || $('test-design').dataset.state === 'stale');
  assert.equal(calls.length,1);
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'ready');
  document.querySelector('[data-act=implement]').click();
  await waitUntil(() => calls.length === 3);
  assert.match(calls[2].prompt,/Project rules: Changed at dispatch/);
  assert.doesNotMatch(calls[2].prompt,/Original rule/);
});

test('Report language can be Traditional Chinese with English controls and intact machine keys', async t=>{
  const prev=deck.params;
  deck.params={get:async()=>({values:{reportLanguage:'zh-Hant'}})};
  t.after(()=>{deck.params=prev;});
  const {calls}=await designHarness(t,'td-language');
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  assert.match(calls[0].prompt,/繁體中文/);
  assert.match(calls[0].prompt,/"counterexample"/);
  assert.equal($('test-design-review').textContent,'Review test design');
  $('test-design-review').click();
  await waitUntil(()=>$('test-design').dataset.state==='ready');
  assert.match(calls[1].prompt,/繁體中文/);
  const manifest=JSON.parse(readFileSync(new URL('../deck.json',import.meta.url)));
  assert.deepEqual(manifest.params.find(p=>p.key==='reportLanguage').options.map(o=>o.value),['auto','en','zh-Hant']);
});

// lumzel:spec-workbench-test-design#baseline
function completedTestLog(sessionId,token,design,text) {
  return {sessionId,exists:true,status:'done',events:[
    {kind:'user',payload:{text:JSON.stringify({design})+'\nSWB-'+token+' PASS'}},
    {kind:'assistant',payload:{text}},{kind:'result',payload:{status:'completed'}}]};
}
test('Test Design recovers a pending legacy draft once without dispatch or stale inputs',async t => {
  const {digest}=await import('../src/testDesign.js');
  const {files,path,calls,source}=await designHarness(t,'td-recover');
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  const {seal:predecessor,versions}=JSON.parse(files[path]);
  const key=Object.keys(store.testBaselines).find(k=>k.endsWith(':'+source.id));
  const token='123-4-567',record={schema:1,feature:source.id,pending:token,versions,predecessor};
  const seal=await digest(record);
  const original=files[path]=JSON.stringify({...record,seal});
  store.testBaselines[key]={seal};
  const refresh=async()=>{
    $('refresh').click();
    await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state==='pending');
  };
  await refresh();
  const text=JSON.stringify({...tdPlan,evidence:'A'.repeat(2692)})+'\nSWB-'+token+' PASS';
  t.mock.method(deck.agent,'logs',async id=>{
    const log=completedTestLog(id,token,source.design,id==='wrong'?text+'X':text);
    if (id!=='foreign') log.events[0].payload.text='Read-only test analysis. Use project and feature evidence.\n'+
      JSON.stringify({design:source.design,previous:tdPlan,feedback:{reports:[]}})+
      '\nEnd with exactly one marker on its own line. Choose from SWB-'+token+' PASS / SWB-'+token+' HOLD';
    return log;
  });
  const recover=async id=>{
    $('test-design-source').value=id;
    $('test-design-recover').click();
    await waitUntil(()=>$('test-design').dataset.state!=='working');
  };
  await recover('foreign');
  assert.equal(files[path],original);
  await recover('wrong');
  assert.equal(files[path],original);
  const design=files[source.design];
  files[source.design]=design.replace('Report','Changed');
  await recover('correct');
  assert.equal(files[path],original);
  files[source.design]=design;
  await refresh();
  await recover('correct');
  assert.equal($('test-design').dataset.state,'wait');
  assert.equal(JSON.parse(files[path]).versions[1].draft.text,text);
  assert.equal($('test-design-recover').hidden,true);
  assert.match($('test-design-status').textContent,/v2.*Review required/);
  assert.equal(calls.length,1);
});

// lumzel:spec-workbench-test-design#review
test('Test Design retains review diagnostics after refresh and recovers only the completed matching review',async t=>{
  const {files,path,calls,source}=await designHarness(t,'td-resume');
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  const run=deck.agent.run;
  let result;
  deck.agent.run=async req=>{
    result=await run(req);
    return {...result,text:JSON.stringify({reason:'a'.repeat(8001),challenge:'No'})+'\nSWB-'+req.runToken+' PASS'};
  };
  $('test-design-review').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  $('refresh').click();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state==='wait');
  assert.match($('test-design-next').textContent,/reason.*8001.*8000/);
  assert.equal($('test-design-review').disabled,false);
  assert.match($('test-design-status').textContent,/Result not saved/);
  assert.equal($('test-design-recover').hidden,false);
  let mode='running';
  t.mock.method(deck.agent,'logs',async id=>{
    const log=completedTestLog(id,calls[1].runToken,source.design,result.text);
    log.events[0].payload.text=calls[1].prompt+(mode==='foreign'?' extra':'');
    if(mode==='running') log.status='running';
    if(mode==='mixed') log.events.splice(1,0,{kind:'assistant',payload:{text:result.text.replace(' PASS',' CHANGES')}});
    return log;
  });
  $('test-design-recover').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  assert.equal(JSON.parse(files[path]).versions[0].review,undefined);
  for(mode of ['foreign','mixed']){
    $('test-design-recover').click();
    await waitUntil(()=>$('test-design').dataset.state==='wait');
    assert.equal(JSON.parse(files[path]).versions[0].review,undefined);
  }
  mode='done';
  $('test-design-recover').click();
  await waitUntil(()=>$('test-design').dataset.state==='ready');
  assert.equal(JSON.parse(files[path]).versions[0].review.text,result.text);
  assert.equal(calls.length,2);
});

test('Test Design discards a late review when a newer run owns the same draft',async t=>{
  const {files,path}=await designHarness(t,'td-late-review');
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  const run=deck.agent.run;
  const key=Object.keys(store.testRuns).find(k=>k.endsWith(':td-late-review'));
  deck.agent.run=async req=>{
    const response=await run(req);
    store.testRuns[key]={...store.testRuns[key],token:'newer-turn'};
    return response;
  };
  $('test-design-review').click();
  await waitUntil(()=>$('test-design').dataset.state!=='working');
  assert.equal(store.testRuns[key].token,'newer-turn');
  assert.equal(JSON.parse(files[path]).versions[0].review,undefined);
});

async function crossHarness(t,id,change) {
  const h = await designHarness(t,id,{...tdPlan,level:'Critical'});
  $('test-design-analyze').click();
  await waitUntil(() => $('test-design').dataset.state === 'wait');
  const run=deck.agent.run;
  deck.agent.run=async req=>{
    const out=await run(req);
    out.text=out.text.replace(' PASS',' CHANGES');
    return out;
  };
  $('test-design-review').click();
  await waitUntil(() => $('test-design').dataset.state === 'changes');
  deck.agent.run=run;
  const original=JSON.parse(h.files[h.path]);
  const v=original.versions[0];
  const evidence={
    schema:1,feature:id,branch:'main',stage:'test-design',version:1,basis:v.basis,seal:original.seal,
    rounds:[{version:1,session:v.review.sessionId,cases:1,verdict:'CHANGES'}],
    findings:[{id:1,issue:'Old success hides failure',cases:'TD01',proposedStage:'Before repair',acceptance:'Replay delayed failure'}],
    reviewers:[{status:'completed',model:'Reader',session:'external-'+id,blindVerdict:'PASS',finalVerdict:'PASS',
      comparison:{initial:'PASS',final:'PASS',why:'Check on implementation',items:[{id:1,class:'Implementation',reason:'<img src=x>'}]}}],
  };
  change?.(evidence);
  const side=h.path.replace('test-design.json','cross-review-v1.json');
  h.files[side]=JSON.stringify(evidence);
  async function refresh() {
    $('refresh').click();
    await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state!=='working');
  }
  await refresh();
  return {...h,original,side,refresh,evidence};
}

test('Cross-review reads scoped evidence as text and leaves CHANGES locked',async t=>{
  const h=await crossHarness(t,'cross-view');
  assert.equal($('test-cross').hidden,false);
  assert.match($('test-cross-evidence').textContent,/Old success hides failure/);
  assert.match($('test-cross-evidence').textContent,/Replay delayed failure/);
  assert.match($('test-cross-evidence').textContent,/Reader/);
  assert.equal($('test-cross-evidence').querySelector('img'),null);
  assert.equal($('test-cross-recheck').hidden,true);
  h.files[h.side]=JSON.stringify({...h.evidence,branch:'other'});
  await h.refresh();
  assert.match($('test-cross-evidence').textContent,/cannot be verified/);
  assert.ok($('test-cross-retain').disabled || $('test-cross-retain').hidden);
  assert.equal(h.calls.length,2);
  assert.deepEqual(JSON.parse(h.files[h.path]),h.original);
});

test('Cross-review saves decisions without dispatch, rechecks once and keeps required checks after reload',async t=>{
  const h=await crossHarness(t,'cross-keep');
  const version=()=>JSON.parse(h.files[h.path]).versions.at(-1);
  $('test-cross-reason').value='Need one more look';
  $('test-cross-defer').click();
  await waitUntil(()=>version().crossReview?.decisions.length===1 && !$('test-cross-retain').disabled);
  assert.equal($('test-cross-recheck').hidden,true);
  $('test-cross-reason').value='Existing case with the proposed check';
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  assert.equal(h.calls.length,2);
  assert.equal($('test-design').dataset.state,'changes');
  assert.equal(version().crossReview.decisions[0].reason,'Need one more look');
  await h.refresh();
  $('test-cross-recheck').click();
  $('test-cross-recheck').click();
  await waitUntil(()=>$('test-design').dataset.state==='ready');
  assert.equal(h.calls.length,3);
  assert.equal(h.calls[2].plan,true);
  assert.match(h.calls[2].prompt,/Replay delayed failure/);
  assert.match(h.calls[2].prompt,/Offline case covered/);
  assert.match(h.calls[2].prompt,/Existing case with the proposed check/);
  assert.deepEqual(version().review,h.original.versions[0].review);
  assert.deepEqual(version().draft,h.original.versions[0].draft);
  assert.notEqual(version().review.sessionId,version().recheck.sessionId);
  assert.equal(JSON.parse(h.files[h.path]).versions.length,1);
  await h.refresh();
  assert.equal($('test-design').dataset.state,'ready');
  assert.match($('test-cross').textContent,/PASS/);
  assert.equal($('test-cross-recheck').hidden,true);
  document.querySelector('[data-act=implement]').click();
  await waitUntil(()=>h.calls.length===4);
  assert.match(h.calls[3].prompt,/Replay delayed failure/);
});

test('Cross-review explains impact and stops on unresolved objections or incomplete rankings',async t=>{
  const h=await crossHarness(t,'cross-impact',e=>{
    e.findings[0].impact='You could miss a failed update';
    e.reviewers[0].comparison.items[0].class='Blocker';
  });
  assert.match($('test-cross-evidence').textContent,/You could miss a failed update/);
  assert.equal($('test-cross-retain').disabled,true);
  const r=h.evidence.reviewers[0];
  r.comparison.items[0].class='Implementation';
  r.finalVerdict=r.comparison.final='HOLD';
  h.files[h.side]=JSON.stringify(h.evidence);
  await h.refresh();
  assert.equal($('test-cross-retain').disabled,true);
  r.comparison.items=[];
  h.files[h.side]=JSON.stringify(h.evidence);
  await h.refresh();
  assert.match($('test-cross-evidence').textContent,/cannot be verified/);
  assert.equal(h.calls.length,2);
});

test('Cross-review declines changed evidence between launch and completed response',async t=>{
  const h=await crossHarness(t,'cross-late');
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  const run=deck.agent.run;
  deck.agent.run=async req=>{
    const result=await run(req);
    h.files[h.side]='{}';
    return result;
  };
  $('test-cross-recheck').click();
  await waitUntil(()=>h.calls.length===3 && $('test-design').dataset.state!=='working');
  assert.equal($('test-design').dataset.state,'changes');
  assert.equal(JSON.parse(h.files[h.path]).versions[0].recheck,undefined);
});

test('Cross-review recovers the same request after bad output and keeps CHANGES terminal',async t=>{
  const h=await crossHarness(t,'cross-resume');
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  const run=deck.agent.run;
  let result;
  deck.agent.run=async req=>{
    result=await run(req);
    return {...result,text:'invalid\nSWB-'+req.runToken+' CHANGES'};
  };
  $('test-cross-recheck').click();
  await waitUntil(()=>!$('test-design-recover').hidden);
  await h.refresh();
  assert.equal($('test-cross-recheck').hidden,true);
  assert.equal($('test-design-review').disabled,true);
  assert.equal($('test-design-analyze').disabled,false);
  t.mock.method(deck.agent,'logs',async id=>{
    const log=completedTestLog(id,h.calls[2].runToken,h.source.design,result.text.replace(' PASS',' CHANGES'));
    log.events[0].payload.text=h.calls[2].prompt;
    return log;
  });
  $('test-design-recover').click();
  await waitUntil(()=>JSON.parse(h.files[h.path]).versions[0].recheck && $('test-design').dataset.state==='changes');
  await h.refresh();
  assert.equal($('test-cross-recheck').hidden,true);
  assert.equal($('test-cross-retain').disabled,true);
  assert.equal($('test-design-analyze').disabled,false);
  assert.equal(h.calls.length,3);
});

test('Cross-review history preserves the decision, earlier checks and both verdicts',async t=>{
  const h=await crossHarness(t,'cross-history');
  $('test-cross-reason').value='Checks must run first';
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  $('test-cross-recheck').click();
  await waitUntil(()=>$('test-design').dataset.state==='ready');
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  assert.equal($('test-cross').hidden,true);
  const history=$('test-design-body').querySelector('details');
  history.querySelector('button').click();
  assert.match(history.textContent,/Checks must run first/);
  assert.match(history.textContent,/Replay delayed failure/);
  assert.match(history.textContent,/CHANGES/);
  assert.match(history.textContent,/Same-version review · PASS/);
  assert.equal(h.calls.length,4);
});

test('Cross-review refuses to dispatch without exclusive ownership',async t=>{
  const h=await crossHarness(t,'cross-lock');
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  t.after(()=>Object.defineProperty(globalThis,'navigator',nav));
  let attempted=false;
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{locks:{
    request:(_key,options,cb)=>{attempted=true;assert.equal(options.ifAvailable,true);return cb(null);},
  }}});
  $('test-cross-recheck').click();
  await waitUntil(()=>attempted && $('test-design').dataset.state==='changes');
  assert.equal(h.calls.length,2);
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{}});
  await h.refresh();
  assert.equal($('test-cross-recheck').disabled,true);
  assert.match($('test-cross-next').textContent,/Web Locks/);
  assert.equal(h.calls.length,2);
});

test('Cross-review uses the Deck database to claim an action when the iframe blocks Web Locks',async t=>{
  const h=await crossHarness(t,'cross-database');
  const nav=Object.getOwnPropertyDescriptor(globalThis,'navigator');
  const old=deck.db;
  t.after(()=>{Object.defineProperty(globalThis,'navigator',nav);deck.db=old;});
  Object.defineProperty(globalThis,'navigator',{configurable:true,value:{get locks(){throw new Error('unsupported origin');}}});
  let occupied=true,failed=false,blocked=0,owner=null;
  deck.db={exec:async(sql,args)=>{
    if (failed) {blocked++;throw new Error('db unavailable');}
    if (sql.startsWith('CREATE TABLE IF NOT EXISTS')) return {changes:0};
    if (sql.startsWith('INSERT OR IGNORE')) {
      if (occupied) {blocked++;return {changes:0};}
      assert.equal(owner,null);
      owner=args;
      return {changes:1};
    }
    assert.match(sql,/DELETE.*owner/i);
    assert.deepEqual(args,owner);
    owner=null;
    return {changes:1};
  }};
  $('test-cross-retain').click();
  await waitUntil(()=>blocked===1 && $('test-design').dataset.state==='changes');
  assert.deepEqual(JSON.parse(h.files[h.path]),h.original);
  occupied=false;
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  assert.equal(owner,null);
  failed=true;
  $('test-cross-recheck').click();
  await waitUntil(()=>blocked===2 && $('test-design').dataset.state==='changes');
  assert.equal(h.calls.length,2);
  failed=false;
  $('test-cross-recheck').click();
  await waitUntil(()=>$('test-design').dataset.state==='ready' && !owner);
  assert.equal(h.calls.length,3);
});

test('Cross-review never reuses a reviewer session and cannot retry the consumed request',async t=>{
  const h=await crossHarness(t,'cross-reuse');
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  const run=deck.agent.run;
  deck.agent.run=async req=>({...await run(req),sessionId:h.evidence.reviewers[0].session});
  $('test-cross-recheck').click();
  await waitUntil(()=>h.calls.length===3 && $('test-design').dataset.state==='changes');
  await h.refresh();
  assert.equal($('test-cross-recheck').hidden,true);
  assert.equal($('test-design-recover').hidden,true);
  assert.equal(JSON.parse(h.files[h.path]).versions[0].recheck,undefined);
  assert.equal(h.calls.length,3);
});

test('Cross-review accepts a legacy provider export but never forwards arbitrary nested properties or unlocks HOLD',async t=>{
  const h=await crossHarness(t,'cross-legacy',e=>{
    e.findings[0].extra='UNTRUSTED_PAYLOAD';
    e.provider=e.reviewers[0];
    e.provider.comparison.extra='UNTRUSTED_PAYLOAD';
    e.another={status:'paused',model:'not requested'};
    delete e.reviewers;
  });
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  const run=deck.agent.run;
  deck.agent.run=async req=>{
    const out=await run(req);
    return {...out,text:out.text.replace(' PASS',' HOLD')};
  };
  $('test-cross-recheck').click();
  await waitUntil(()=>$('test-design').dataset.state==='hold');
  await h.refresh();
  assert.doesNotMatch(h.calls[2].prompt,/UNTRUSTED_PAYLOAD/);
  assert.doesNotMatch(h.files[h.path],/UNTRUSTED_PAYLOAD/);
  assert.match($('test-cross-next').textContent,/HOLD/);
  assert.equal($('test-cross-recheck').hidden,true);
  assert.equal(document.querySelector('[data-act=implement]').disabled,true);
});

test('Cross-review records a revision task and leaves dispatch to the separate action',async t=>{
  const h=await crossHarness(t,'cross-revise');
  $('test-cross-reason').value='Add a check for delayed responses';
  $('test-cross-revise').click();
  await waitUntil(()=>JSON.parse(h.files[h.path]).versions.at(-1).crossReview && !$('test-design-analyze').disabled);
  assert.equal(h.calls.length,2);
  assert.equal($('test-cross-recheck').hidden,true);
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  assert.match(h.calls[2].prompt,/Add a check for delayed responses/);
  assert.match(h.calls[2].prompt,/Replay delayed failure/);
  assert.equal(JSON.parse(h.files[h.path]).versions.length,2);
});

test('Workflow keeps the decision and recheck dock in place above scrolled evidence',async t=>{
  const h=await crossHarness(t,'stay-anchored');
  const current=()=>$('workflow-track').querySelector('[aria-current]');
  assert.equal(current().dataset.step,'testDecision');
  const actions=$('test-actions'), panel=$('test-design-panel');
  assert.ok(!panel.contains(actions));
  assert.ok(actions.contains($('test-cross-retain')));
  $('test-design').open=true;
  panel.scrollTop=138;
  $('test-cross-evidence').querySelector('details').open=true;
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  assert.equal(current().dataset.step,'testRecheck');
  assert.equal(panel.scrollTop,138);
  assert.equal($('test-design').open,true);
  assert.equal($('test-cross-evidence').querySelector('details').open,true);
  assert.ok(actions.contains($('test-cross-recheck')));
  $('reviews-tab').click();
  assert.equal(document.querySelectorAll('.rr-track').length,1);
  assert.equal(current().dataset.step,'testRecheck');
  const run=deck.agent.run;
  deck.agent.run=async q=>({...await run(q),text:JSON.stringify({reason:'CHANGES. A stale snapshot could pass.',challenge:'Old evidence'})+'\nSWB-'+q.runToken+' CHANGES'});
  $('test-cross-recheck').click();
  assert.equal(current().dataset.tone,'running');
  await waitUntil(()=>h.calls.length===3 && $('test-design').dataset.state==='changes');
  assert.match($('test-outcome').textContent,/stale snapshot/);
  assert.equal(current().dataset.tone,'changes');
  assert.equal(current().dataset.step,'testRecheck');
  deck.agent.run=run;
  assert.equal($('test-actions').querySelector('.primary-soft:not([hidden])').id,'test-design-analyze');
  $('test-design-analyze').click();
  assert.equal(current().dataset.step,'testRevision');
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  assert.ok(actions.contains($('test-design-review')));
  assert.equal(current().dataset.step,'testReview');
});

test('Workflow blocks premature completion and conflicting actions, with diagnostic review kept distinct',async t=>{
  const h=await crossHarness(t,'protected-actions');
  $('reviews-tab').click();
  assert.equal($('act-done').disabled,true);
  assert.equal($('test-design-analyze').disabled,true);
  assert.match(document.querySelector('[data-act=review]').textContent,/Read-only/);
  assert.equal($('tab-reviews').querySelector('[data-review-action=review]'),null);
  $('test-design-analyze').onclick();
  $('test-design-review').onclick();
  $('act-done').dispatchEvent(new window.Event('click'));
  assert.equal(h.calls.length,2);
  const saved=$('test-cross-retain').onclick;
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  saved();
  await delay(10);
  assert.equal(JSON.parse(h.files[h.path]).versions[0].crossReview.decisions.length,1);
  $('test-cross-recheck').click();
  assert.equal(document.querySelector('[data-act=review]').disabled,true);
  assert.equal(document.querySelector('[data-act=prototype]').disabled,true);
  document.querySelector('[data-act=prototype]').dispatchEvent(new window.Event('click'));
  assert.match($('tab-reviews').textContent,/Feature repair is paused until Test Design passes/);
  await waitUntil(()=>$('test-design').dataset.state==='ready');
  assert.equal($('act-done').disabled,false);
});


test('Workflow allows an explicit fresh draft after a completed invalid reply',async t=>{
  const {calls}=await designHarness(t,'malformed-draft');
  const run=deck.agent.run;
  deck.agent.run=async req=>({...await run(req),text:'invalid\nSWB-'+req.runToken+' PASS'});
  $('test-design-analyze').click();
  await waitUntil(()=>!$('test-design-recover').hidden);
  assert.equal(calls.length,1);
  assert.equal($('test-design-analyze').disabled,false);
  deck.agent.run=run;
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  assert.equal(calls.length,2);
  assert.notEqual(calls[1].runToken,calls[0].runToken);
});

test('Workflow rejects a stale Revise when another tab adds cross-review evidence or records a decision',async t=>{
  const h=await crossHarness(t,'changed-elsewhere');
  const key=Object.keys(store.testBaselines).find(k=>k.endsWith(':changed-elsewhere'));
  const snapshot=h.files[h.path];
  const evidence=h.files[h.side];
  delete h.files[h.side];
  await h.refresh();
  assert.equal($('test-design-analyze').disabled,false);
  h.files[h.side]=evidence;
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state!=='working');
  assert.equal(h.calls.length,2);
  assert.equal(h.files[h.path],snapshot);
  assert.equal($('test-design-analyze').disabled,true);
  $('test-cross-retain').click();
  await waitUntil(()=>!$('test-cross-recheck').hidden);
  const retained=h.files[h.path];
  const anchor=store.testBaselines[key];
  h.files[h.path]=snapshot;
  store.testBaselines[key]={seal:h.original.seal};
  await h.refresh();
  $('test-cross-revise').click();
  await waitUntil(()=>!$('test-design-analyze').disabled);
  h.files[h.path]=retained;
  store.testBaselines[key]=anchor;
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state!=='working');
  assert.equal(h.calls.length,2);
  assert.equal(h.files[h.path],retained);
  assert.equal($('test-cross-recheck').hidden,false);
});

test('Workflow permits one feature review and locks conflicting work before Cut Tickets gets a session ID',async t=>{
  const {calls}=await designHarness(t,'cutting');
  const action=kind=>document.querySelector('[data-act='+kind+']');
  $('reviews-tab').click();
  const reviews=()=>[action('review'),$('tab-reviews').querySelector('[data-review-action=review]')].filter(b=>b && !b.hidden);
  assert.equal(reviews().length,1);
  let release;
  const wait=new Promise(resolve=>{release=resolve;});
  const run=deck.agent.run;
  deck.agent.run=async req=>{await wait;return run(req);};
  try {
    action('tickets').click();
    assert.equal($('workflow-track').querySelector('[aria-current]').dataset.step,'tickets');
    assert.ok(reviews().every(b=>b.disabled));
    for(const button of [action('implement'),action('prototype'),$('act-done')]) {
      assert.equal(button.disabled,true);
      button.dispatchEvent(new window.Event('click'));
    }
    assert.equal($('test-design-analyze').disabled,true);
  } finally {release();}
  await waitUntil(()=>calls.length>0 && !action('implement').disabled);
  assert.equal(calls.length,1);
});

async function reviewFixture(t,id,reply,plan={},challenge='') {
  const h=await designHarness(t,id,{...tdPlan,...plan,level:'Critical'});
  const prior=deck.exec,oldDB=deck.db;
  t.after(()=>{deck.exec=prior;deck.db=oldDB;});
  const commands=[];
  const buckets=['gemini-weekly','gemini-5h','3p-weekly','3p-5h'].map(id=>({id,remaining_fraction:0.7}));
  deck.db={exec:async()=>({changes:1})};
  deck.exec={run:async(program,args,opts)=>{
    assert.equal(program,'agy');
    commands.push(args);
    if(args[0]==='models')return {exitCode:0,stdout:'gemini-4-neon-high\tNeon\nclaude-opus-5-5-high\tOpus'};
    if(args[0]==='usage')return {exitCode:0,stdout:JSON.stringify({status:'SUCCESS',command:{data:{groups:[{buckets}]}}})};
    return reply(args,opts);
  }};
  deck.files.write=async(p,text)=>{h.files[p]=text;};
  const run=deck.agent.run;
  deck.agent.run=async req=>{
    const answer=await run(req);
    if(req.actionId.startsWith('testDesignReview:')) answer.text=answer.text.replace(' PASS',' CHANGES').replace('Offline case covered',challenge || 'Offline case covered');
    return answer;
  };
  const round=async()=>{
    $('test-design-analyze').click();
    await waitUntil(()=>$('test-design').dataset.state==='wait');
    $('test-design-review').click();
    await waitUntil(()=>$('test-design').dataset.state==='changes');
  };
  await round();
  return {...h,commands,buckets,round};
}
test('Cross-model settings persist per feature and stop before a short-handed review',async t=>{
  const {commands,buckets}=await reviewFixture(t,'xr-short');
  assert.equal($('test-cross-start').disabled,false);
  assert.equal($('xr-auto').checked,false);
  assert.equal($('xr-threshold').value,'2');
  assert.equal(commands.length,0);
  $('xr-count').value='2';
  $('xr-save').click();
  await waitUntil(()=>$('xr-status').textContent.includes('saved'));
  buckets[3].remaining_fraction=0;
  $('refresh').click();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state==='changes');
  assert.equal($('xr-count').value,'2');
  $('test-cross-start').click();
  await waitUntil(()=>$('xr-status').textContent.includes('quota unavailable'));
  assert.equal($('test-cross-launch').disabled,true);
  assert.deepEqual(commands.map(c=>c[0]),['models','usage']);
});

function externalReply(args) {
  const compare=args.includes('--conversation');
  const model=args[args.indexOf('--model')+1];
  const session='external-'+model;
  if(compare) assert.equal(args[args.indexOf('--conversation')+1],session);
  const output=compare ? {final:'PASS',why:'Already covered',items:[
    {id:1,class:'covered',reason:'TD01 shows expiration'},
    {id:2,class:'implementation',reason:'TD01 needs a real clock test'},
  ]} : {verdict:'PASS',reason:'Independent review',findings:[{issue:'expires',cases:'TD01',acceptance:'use a real clock'}]};
  return {exitCode:0,stdout:JSON.stringify({status:'SUCCESS',conversation_id:session,
    structured_output:output,response:'duplicate unstructured output',usage:{total_tokens:127}})};
}

test('Cross-model records blind calls before comparing one list and waits for a human on reload',async t=>{
  const {commands,files,path,calls}=await reviewFixture(t,'xr-manual',externalReply);
  const before=files[path];
  $('xr-count').value='2';
  $('xr-save').click();
  await waitUntil(()=>$('xr-status').textContent.includes('saved'));
  $('test-cross-start').click();
  await waitUntil(()=>!$('test-cross-launch').disabled);
  $('test-cross-launch').click();
  $('test-cross-launch').click();
  await waitUntil(()=>!$('test-cross-options').hidden);
  const paid=commands.filter(args=>args.includes('-p'));
  assert.equal(paid.length,4);
  assert.deepEqual(paid.map(args=>args.includes('--conversation')),[false,false,true,true]);
  const prompts=paid.map(args=>args[args.indexOf('-p')+1]);
  assert.equal(prompts[0],prompts[1]);
  assert.doesNotMatch(prompts[0],/Offline case covered|Evidence is complete/);
  assert.equal(prompts[2],prompts[3]);
  assert.match(prompts[2],/Offline case covered/);
  assert.match(prompts[2],/expires/);
  assert.equal(files[path],before);
  const side=JSON.parse(files[path.replace('test-design.json','cross-review-v1.json')]);
  assert.equal(side.reviewers.length,2);
  assert.equal(side.reviewers[1].comparison.items.length,2);
  assert.equal($('test-cross-retain').disabled,false);
  $('refresh').click();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && !$('test-cross-options').hidden);
  assert.equal(commands.filter(args=>args.includes('-p')).length,4);
  assert.equal(calls.length,2);
});

test('Cross-model auto escalation triggers once after two live returns and never when loading history',async t=>{
  const h=await reviewFixture(t,'xr-auto',externalReply);
  $('xr-auto').checked=true;
  $('xr-save').click();
  await waitUntil(()=>$('xr-status').textContent.includes('saved'));
  assert.equal(h.commands.length,0);
  await h.round();
  await waitUntil(()=>!$('test-cross-options').hidden && $('test-design').dataset.state==='changes');
  const side=h.path.replace('test-design.json','cross-review-v2-run.json');
  assert.equal(JSON.parse(h.files[side]).automatic,true);
  assert.equal(h.commands.filter(args=>args.includes('-p')).length,2);
  $('refresh').click();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && !$('test-cross-options').hidden);
  assert.equal(h.commands.filter(args=>args.includes('-p')).length,2);
});

test('Cross-model interrupted second reader preserves the first answer and closes the paid entry on reload',async t=>{
  const h=await reviewFixture(t,'xr-timeout',args=>args.includes('claude-opus-5-5-high')?{timedOut:true}:externalReply(args));
  $('xr-count').value='2';
  $('xr-save').click();
  await waitUntil(()=>$('xr-status').textContent.includes('saved'));
  $('test-cross-start').click();
  await waitUntil(()=>!$('test-cross-launch').disabled);
  $('test-cross-launch').click();
  await waitUntil(()=>$('xr-status').textContent.includes('Result unknown') && $('test-design').dataset.state==='changes');
  const journal=JSON.parse(h.files[h.path.replace('test-design.json','cross-review-v1-run.json')]);
  assert.equal(journal.rows[0].blind.answer.verdict,'PASS');
  assert.equal(journal.rows[1].status,'unknown');
  assert.equal(h.files[h.path.replace('test-design.json','cross-review-v1.json')],undefined);
  $('refresh').click();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state==='changes');
  assert.equal($('test-cross-start').disabled,true);
  assert.equal($('test-cross-options').hidden,true);
  assert.equal(h.commands.filter(c=>c.includes('-p')).length,2);
});

test('Cross-model late draft mutation blocks the follow-up request and evidence',async t=>{
  const h=await reviewFixture(t,'xr-mutation',args=>{
    h.files[h.source.design]=h.files[h.source.design].replace('Report','Adjusted');
    return externalReply(args);
  });
  $('test-cross-start').click();
  await waitUntil(()=>!$('test-cross-launch').disabled);
  $('test-cross-launch').click();
  await waitUntil(()=>$('test-design').dataset.state==='stale');
  assert.equal(h.commands.filter(a=>a.includes('-p')).length,1);
  assert.equal(h.files[h.path.replace('test-design.json','cross-review-v1.json')],undefined);
});

test('Cross-model failure on credential-like content sends no paid calls',async t=>{
  const h=await reviewFixture(t,'xr-sensitive',externalReply);
  const raw=JSON.parse(h.files[h.path]);
  const {digest}=await import('../src/testDesign.js');
  raw.versions[0].draft.text=raw.versions[0].draft.text.replace('Report viewer','password=abcdefg');
  raw.predecessor=raw.seal;
  delete raw.seal;
  raw.seal=await digest(raw);
  h.files[h.path]=JSON.stringify(raw);
  const key=Object.keys(store.testBaselines).find(key=>key.endsWith(':xr-sensitive'));
  store.testBaselines[key].seal=raw.seal;
  $('refresh').click();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state==='changes');
  $('test-cross-start').click();
  await waitUntil(()=>!$('test-cross-launch').disabled);
  $('test-cross-launch').click();
  await waitUntil(()=>$('xr-status').textContent.includes('private data'));
  assert.equal(h.commands.filter(a=>a.includes('-p')).length,0);
});

test('Cross-model changed reviewer settings stop further payment but preserve a paid answer for explicit continuation',async t=>{
  const h=await reviewFixture(t,'xr-paused',args=>{
    const key=Object.keys(store.reviewers).find(k=>k.endsWith(':xr-paused'));
    store.reviewers[key].timeout=350;
    return externalReply(args);
  });
  $('xr-save').click();
  await waitUntil(()=>$('xr-status').textContent.includes('saved'));
  $('test-cross-start').click();
  await waitUntil(()=>!$('test-cross-launch').disabled);
  $('test-cross-launch').click();
  await waitUntil(()=>$('test-design').dataset.state==='changes' && h.commands.some(c=>c.includes('-p')));
  const journal=JSON.parse(h.files[h.path.replace('test-design.json','cross-review-v1-run.json')]);
  assert.equal(journal.rows[0].blind.answer.verdict,'PASS');
  assert.equal(h.commands.filter(c=>c.includes('-p')).length,1);
  assert.match($('test-cross-start').textContent,/Resume/);
  $('test-cross-start').click();
  await waitUntil(()=>!$('test-cross-launch').disabled);
  $('test-cross-launch').click();
  await waitUntil(()=>!$('test-cross-options').hidden);
  assert.deepEqual(h.commands.filter(c=>c.includes('-p')).map(c=>c.includes('--conversation')),[false,true]);
});

for (const [id,plan,challenge] of [
  ['quoted',{project:'{"password":"private-user-value"}'}],
  ['long',{},'x'.repeat(4001)],
]) test('Cross-model checks '+id+' payload before paying',async t=>{
  const h=await reviewFixture(t,'xr-'+id,externalReply,plan,challenge);
  $('test-cross-start').click();
  await waitUntil(()=>!$('test-cross-launch').disabled);
  $('test-cross-launch').click();
  await waitUntil(()=>$('test-design').dataset.state==='changes');
  assert.equal(h.commands.filter(c=>c.includes('-p')).length,0);
});
test('Cross-model journal appearing in another tab stops an old Revise action',async t=>{
  const h=await reviewFixture(t,'xr-elsewhere',externalReply);
  const {digest}=await import('../src/testDesign.js');
  const journal={seal:JSON.parse(h.files[h.path]).seal,rows:[{model:'gemini-4-neon-high',status:'blind'}]};
  h.files[h.path.replace('test-design.json','cross-review-v1-run.json')]=JSON.stringify({...journal,hash:await digest(journal)});
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state!=='working');
  assert.equal(h.calls.length,2);
});

test('Cross-model rejects malformed journal rows without losing the current verdict',async t=>{
  const h=await reviewFixture(t,'xr-corrupt',externalReply);
  const {digest}=await import('../src/testDesign.js');
  const journal={seal:JSON.parse(h.files[h.path]).seal,rows:[null]};
  h.files[h.path.replace('test-design.json','cross-review-v1-run.json')]=JSON.stringify({...journal,hash:await digest(journal)});
  $('refresh').click();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state==='changes');
  assert.equal($('test-cross-start').disabled,true);
  assert.match($('xr-status').textContent,/incomplete/);
});

async function refocusDeck(t) {
  const now=Date.now();
  const clock=t.mock.method(Date,'now',()=>now+3000);
  window.dispatchEvent(new window.Event('focus'));
  assert.equal($('refresh').classList.contains('spin'),true);
  clock.mock.restore();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state!=='working');
}
test('Cross-model preflight survives focus refresh during lookup and after the reviewer preview',async t=>{
  const h=await reviewFixture(t,'xr-refocus',externalReply);
  let release;
  const waiting=new Promise(resolve=>{release=resolve;});
  const run=deck.exec.run;
  deck.exec.run=async(...args)=>{
    if (args[1][0]==='usage') await waiting;
    return run(...args);
  };
  $('test-cross-start').click();
  try {
    await refocusDeck(t);
    assert.match($('xr-status').textContent,/Checking/);
    assert.equal($('test-cross-start').disabled,true);
  } finally { release(); }
  await waitUntil(()=>!$('test-cross-launch').disabled);
  await refocusDeck(t);
  assert.equal($('test-cross-launch').disabled,false);
  assert.equal(h.commands.filter(args=>args.includes('-p')).length,0);
  $('test-cross-launch').click();
  await waitUntil(()=>!$('test-cross-options').hidden);
  assert.equal(h.commands.filter(args=>args.includes('-p')).length,2);
});

test('Cross-model focus refresh during a live review preserves exactly one authorized escalation',async t=>{
  const h=await reviewFixture(t,'xr-focus-auto',externalReply);
  $('xr-auto').checked=true;
  $('xr-save').click();
  await waitUntil(()=>$('xr-status').textContent.includes('saved'));
  $('test-design-analyze').click();
  await waitUntil(()=>$('test-design').dataset.state==='wait');
  const run=deck.agent.run;
  let release;
  const waiting=new Promise(resolve=>{release=resolve;});
  deck.agent.run=async req=>{const res=await run(req);await waiting;return res;};
  $('test-design-review').click();
  await waitUntil(()=>h.calls.length===4);
  const clock=t.mock.method(Date,'now',()=>Number.MAX_SAFE_INTEGER-1);
  window.dispatchEvent(new window.Event('focus'));
  clock.mock.restore();
  await waitUntil(()=>!$('refresh').classList.contains('spin'));
  release();
  await waitUntil(()=>!$('test-cross-options').hidden && $('test-design').dataset.state==='changes');
  assert.equal(h.commands.filter(args=>args.includes('-p')).length,2);
});

test('Cross-model refresh invalidates an outdated preview before any paid calls',async t=>{
  const h=await reviewFixture(t,'xr-focus-stale',externalReply);
  $('test-cross-start').click();
  await waitUntil(()=>!$('test-cross-launch').disabled);
  h.files[h.source.design]=h.files[h.source.design].replace('Report','New input');
  $('refresh').click();
  await waitUntil(()=>!$('refresh').classList.contains('spin') && $('test-design').dataset.state==='stale');
  assert.equal($('test-cross-launch').hidden,true);
  assert.equal(h.commands.filter(args=>args.includes('-p')).length,0);
});

test('Cross-model panel picks up external journal and decision evidence without focus, writes or dispatch',async t=>{
  const intervals=new Set();
  const start=globalThis.setInterval;
  t.mock.method(globalThis,'setInterval',(fn,ms,...args)=>{
    if(ms>=3000) intervals.add(fn);
    return start(fn,ms,...args);
  });
  const h=await crossHarness(t,'xr-background');
  delete h.files[h.side];
  await h.refresh();
  const {digest}=await import('../src/testDesign.js');
  const {defaultReviewers}=await import('../src/crossDispatch.js');
  const version=h.original.versions[0];
  const journal={stage:'test-design',feature:'xr-background',branch:'main',version:1,
    basis:version.basis,seal:h.original.seal,options:defaultReviewers,updatedAt:1700000000000,
    rows:[{model:'gemini-4-neon-high',status:'unknown'}]};
  const file=h.side.replace('.json','-run.json');
  h.files[file]=JSON.stringify({...journal,hash:await digest(journal)});
  const tick=async()=>{for(const fn of [...intervals]) await fn();};
  const writes=t.mock.method(deck.files,'write',async()=>{});
  document.visibilityState='hidden';
  t.after(()=>{delete document.visibilityState;});
  await tick();
  assert.doesNotMatch($('xr-status').textContent,/Result unknown/);
  document.visibilityState='visible';
  await tick();
  assert.match($('xr-status').textContent,/Result unknown/);
  assert.match($('test-design-status').textContent,/Original review.*Provider update/);
  assert.equal($('test-cross-start').disabled,true);
  h.files[h.side]=JSON.stringify(h.evidence);
  await tick();
  assert.match($('test-cross-evidence').textContent,/Old success hides failure/);
  assert.equal($('test-cross-options').hidden,false);
  assert.equal($('test-design').dataset.state,'changes');
  assert.equal(writes.mock.callCount(),0);
  assert.equal(h.calls.length,2);
});
