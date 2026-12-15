import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseHTML } from 'linkedom';
import { renderReviews } from '../src/reviewUi.js';

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
const feature = { id: 'work', status: 'confirmed', tickets: [{ status: 'done' }] };
const review = { sessionId: 'one', kind: 'review', status: 'done', verdict: 'changes', summary: 'Check Git' };
const repair = {
  ...review, kind: 'repair', verdict: 'hold', summary: 'Rechecked', reason: 'Two branches unavailable',
  tests: ['59 passed'], findings: [{ id: 'M1', severity: 'major', title: 'Lost context', state: 'fixed', detail: 'Preserved the branch' }],
  text: '<script>unsafe()</script>',
};

function setup(t) {
  const previous = globalThis.document;
  globalThis.document = parseHTML(html).document;
  t.after(() => { globalThis.document = previous; });
  return document.getElementById('tab-reviews');
}

test('a held repair exposes the reason, evidence and next step without auto-dispatch', t => {
  const panel = setup(t);
  assert.equal(document.getElementById('reviews-tab').dataset.tab, 'reviews');
  const actions = [];
  renderReviews({ feature, entries: [review, repair], canReview: true,
    onReview: () => actions.push('review'), onOpen: id => actions.push(id) });
  assert.deepEqual(actions, []);
  assert.equal(panel.querySelectorAll('.rr-round').length, 1);
  assert.match(panel.textContent, /Two branches unavailable/);
  assert.match(panel.textContent, /59 passed/);
  assert.match(panel.textContent, /Preserved the branch/);
  assert.equal(panel.querySelector('script'), null);
  assert.match(panel.querySelector('pre').textContent, /<script>/);
  panel.querySelector('[data-review-action="review"]').click();
  panel.querySelector('[data-review-action="session"]').click();
  assert.deepEqual(actions, ['review', 'one']);
});

test('a live re-review distinguishes the ticket, progress and pending human acceptance', t => {
  const panel = setup(t);
  const ticketPath = 'tickets/01-overview.html';
  const entries = [{ ...review, ticketPath }, { ...repair, ticketPath, verdict: 'pass' },
    { ...review, ticketPath, sessionId: 'two', status: 'running', verdict: 'unknown' }];
  renderReviews({ feature, entries, busy: true, canReview: true, onReview: assert.fail, zh: true });
  assert.equal(panel.querySelectorAll('.rr-round').length, 2);
  assert.equal(panel.querySelector('[data-review-action="review"]').disabled, true);
  assert.match(panel.querySelector('.rr-scope').textContent, /01-overview/);
  assert.match(panel.querySelector('[aria-current="step"]').title, /複審.*進行中/);
  assert.match(panel.querySelector('.rr-stage:last-child').title, /人工驗收.*待進行/);
  assert.equal(panel.querySelectorAll('.rr-stage[data-tone="running"]').length, 1);
});

test('history is bounded, newest first and leaves an expanded report alone on unchanged refresh', t => {
  const panel = setup(t);
  const entries = Array.from({ length: 42 }, (_, n) => ({ ...review, sessionId: String(n), updatedAt: n }));
  const actions = [];
  const args = { feature, entries, canRepair: true, onRepair: () => actions.push('repair') };
  renderReviews(args);
  assert.equal(panel.querySelectorAll('.rr-round').length, 20);
  assert.match(panel.querySelector('.rr-round summary').textContent, /Round 42/);
  const latest = panel.querySelector('.rr-round');
  latest.open = false;
  panel.querySelector('.rr-more').click();
  assert.equal(panel.querySelectorAll('.rr-round').length, 40);
  renderReviews({ ...args, entries: structuredClone(entries) });
  assert.equal(panel.querySelector('.rr-round'), latest);
  assert.equal(latest.open, false);
  panel.querySelector('[data-review-action="repair"]').click();
  assert.deepEqual(actions, ['repair']);
});

test('a hold with verified fixes distinguishes pending re-review from an unresolved repair', t => {
  const panel = setup(t);
  renderReviews({ feature, entries:[review, repair], canReview:true, onReview:assert.fail });
  assert.match(panel.querySelector('h2').textContent, /1\/1 fixed.*review pending/i);
  assert.match(panel.querySelector('.rr-head').textContent, /Two branches unavailable/);
});

test('shows user impact and next action before collapsed code and test details', t => {
  const panel = setup(t);
  const issue = { id:'M1', severity:'major', state:'fixed', title:'清單會意外收起', detail:'現在刷新後仍保持展開', evidence:'view.js:10' };
  const prior = { ...review, findings:[{...issue, state:'open'}, {...issue,id:'M2'}] };
  const current = { ...repair, verdict:'pass', reason:'', findings:[issue,{...issue,id:'M2'}] };
  renderReviews({feature, entries:[prior,current], zh:true, canReview:true, onReview:assert.fail});
  const card = panel.querySelector('.rr-report');
  assert.match(card.querySelector('.rr-finding').textContent, /清單會意外收起.*現在刷新後仍保持展開/);
  assert.match(card.querySelector('.rr-finding details:not([open])').textContent, /view.js:10/);
  assert.ok(card.querySelector('details:not([open]) .rr-tests'));
  assert.match(panel.querySelector('.rr-head').textContent, /本輪修好 1 項/);
  assert.match(panel.querySelector('.rr-head').textContent, /先前已修好 1 項/);
  assert.equal(panel.querySelector('.rr-counts').textContent, '共核對 2 項');
});

test('independent disposition shows waiting decisions, references and deduplicated backlog without dispatch', t => {
  const root = setup(t);
  const items = ['fix', 'human', 'backlog', 'backlog', 'dismiss'].map((route,i) =>
    ({ id:'M' + i, key:'a.' + route, route, evidence:'src/a.js:20', next:'Recheck flag', title:'issue ' + i }));
  const row = { ...review, assessment:{sessionId:'plan',items,text:'raw <script>bad()</script>'},
    findings:items.map(({id,title}) => ({id,title,state:'open'})) };
  renderReviews({ feature, entries:[row], canReview:true, canRepair:false, onReview:assert.fail, zh:false });
  assert.match(root.querySelector('.rr-head').textContent, /Human input/);
  assert.match(root.querySelector('.rr-head').textContent, /Backlog 1/);
  assert.match(root.querySelector('.rr-finding').textContent, /src\/a.js:20/);
  assert.match(root.querySelector('.rr-finding').textContent, /Recheck flag/);
  assert.equal(root.querySelectorAll('script').length,0);
  assert.equal(root.querySelector('[data-review-action=repair]'),null);
  renderReviews({feature, entries:[{...review,assessment:{items:items.slice(2)}}], zh:true});
  assert.match(root.querySelector('.rr-head').textContent, /無待修缺陷/);
});

test('assessment has its own progress step and approved work does not offer another primary review', t => {
  const root = setup(t);
  renderReviews({ feature, entries:[review], busy:true, assessing:true, zh:true });
  assert.match(root.querySelector('[aria-current=step]').title,/評估.*進行中/);
  renderReviews({ feature, entries:[{...review, verdict:'pass'}], canReview:true, onReview:assert.fail });
  assert.equal(root.querySelector('.rr-head .primary-soft'), null);
  assert.match(root.querySelector('.rr-head').textContent, /Awaiting acceptance/);
});

test('stopped auto shows takeover first and repair counts use the verified list', t => {
  const root = setup(t);
  const agreed = { ...review, findings: [{id:'M1',state:'open'},{id:'M2',state:'fixed'}],
    assessment:{items:[{id:'M1',key:'list.loss',route:'fix'}]} };
  renderReviews({feature,entries:[agreed],canReview:true,progress:{count:3,limit:3,reason:'Repair limit reached.'}});
  assert.match(root.querySelector('h2').textContent,/Repair limit reached/);
  assert.doesNotMatch(root.querySelector('h2').textContent,/Ready for repair/);
  renderReviews({feature,entries:[agreed,{...repair,verdict:'pass',reason:''}],canReview:true});
  assert.match(root.querySelector('.rr-head').textContent,/1 fixed this round/);
});

test('renumbered defects show prior IDs, rounds and status within their own semantic key', t => {
  const root = setup(t);
  const row = (id,key,state) => ({ ...review,sessionId:id+key,
    findings:[{id,title:'Card lost',state}],assessment:{items:[{id,key,route:'fix',title:'Card lost'}]} });
  const entries = [row('M1','list.loss','new'),row('M1','other.loss','open'),row('M7','list.loss','regression')];
  renderReviews({feature,entries,zh:false});
  const history = root.querySelector('.rr-finding .rr-identity');
  assert.match(history.textContent,/Round 1.*M1.*New.*Round 3.*M7.*Regression/);
  assert.doesNotMatch(history.textContent,/Round 2|[\p{Script=Han}]/u);
  renderReviews({feature,entries,zh:true});
  assert.match(root.querySelector('.rr-identity').textContent,/第 1 輪.*新增.*第 3 輪.*再次發生/);
});

test('history remains visible in earlier reports after a pass, using the displayed round numbers', t => {
  const root = setup(t);
  const row = id => ({...review,sessionId:id,
    findings:[{id,title:'Card lost',state:'open'}],assessment:{items:[{id,key:'list.loss',route:'fix'}]}});
  renderReviews({feature,entries:[repair,row('M1'),row('M9'),{...review,verdict:'pass'}],zh:false});
  const earlier = root.querySelectorAll('.rr-round')[1];
  earlier.open = true;
  earlier.dispatchEvent(new document.defaultView.Event('toggle'));
  assert.match(earlier.querySelector('.rr-identity').textContent,/Round 2.*M1.*Round 3.*M9/);
  renderReviews({feature,entries:[row('M1')]});
  assert.equal(root.querySelector('.rr-identity'),null);
});

test('a shared stage track gives the test gate precedence over older assessments', async t => {
  const panel = setup(t);
  const { renderWorkflow } = await import('../src/reviewUi.js');
  const entries = [{ ...review, assessment:{items:[{route:'fix'}]} }];
  const root = document.getElementById('workflow-track');
  renderWorkflow({root,feature,entries,test:{stage:'testRecheck',tone:'changes',blocked:true}});
  renderReviews({feature,entries,externalTrack:true});
  assert.equal(panel.querySelector('.rr-track'), null);
  assert.equal(root.querySelectorAll('[aria-current]').length,1);
  assert.equal(root.querySelector('[aria-current]').dataset.step,'testRecheck');
  assert.equal(root.querySelector('[aria-current]').dataset.tone,'changes');
  assert.equal(root.querySelector('[data-step=build]').dataset.tone,'pass');
  renderWorkflow({root,feature,entries,test:{stage:'testReview',tone:'running',blocked:true}});
  const current=root.querySelector('[aria-current]');
  assert.equal(current.dataset.tone,'running');
  renderWorkflow({root,feature,entries,test:{stage:'testReview',tone:'running',blocked:true}});
  assert.equal(root.querySelector('[aria-current]'),current);
  renderWorkflow({root,feature,entries,test:{stage:'testReview',tone:'pass',blocked:false}});
  assert.equal(root.querySelector('[aria-current]').dataset.step,'assessStage');
});

test('a live session leads the track before its first artifact and responds to status changes',async t=>{
  setup(t);
  const {renderWorkflow}=await import('../src/reviewUi.js');
  const root=document.getElementById('workflow-track');
  const input={root,feature:{...feature,tickets:[]},entries:[review]};
  for (const stage of ['design','prototype','tickets','build']) {
    for (const tone of ['running','needs_input']) {
      renderWorkflow({...input,activity:{stage,tone}});
      const step=root.querySelector('[aria-current]');
      assert.equal(step.dataset.step,stage);
      assert.equal(step.dataset.tone,tone);
    }
  }
});
