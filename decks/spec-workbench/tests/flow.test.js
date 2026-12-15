import test from 'node:test';
import assert from 'node:assert/strict';
import { flowInstruction, flowScope, loggedOutcome, outcome, repairPrompt, reviewFor, successor } from '../src/flow.js';

const f = { id: 'feature-a', design: 'docs/features/feature-a/design.html', status: 'confirmed', tickets: [] };
const ctx = { project: 'p', worktreePath: '/p', branch: 'feature/a' };
const scope = flowScope(ctx);
const deps = { settled: async () => true, archived: () => false };
const planned = { path: '01.html', status: 'planned', ready: true };
const done = { path: '02.html', status: 'done', ready: false };
const reply = { sessionId: 'r1', status: 'done', text: 'Checks passed.\nSWB-42 PASS' };

test('only the latest completed exchange can restore a verdict', () => {
  const user = { kind: 'user', text: flowInstruction('42', true) };
  const assistant = { kind: 'assistant', text: reply.text };
  const end = { kind: 'result', payload: { status: 'completed' } };
  const logs = { exists: true, sessionId: 'r1', status: 'idle', events: [user, assistant, end] };
  assert.equal(loggedOutcome(logs, '42', 'r1'), 'pass');
  assert.equal(loggedOutcome(logs, '42', 'r2'), 'unknown');
  assert.equal(loggedOutcome(logs, '43', 'r1'), 'unknown');
  for (const change of [
    { exists: false }, { status: 'running' }, { status: 'error' },
    { events: [user, assistant] }, { events: [...logs.events, user] },
    { events: [user, assistant, { kind: 'result', payload: { status: 'failed' } }] },
    { events: [user, assistant, { kind: 'assistant', text: 'hold on' }, end] },
    { events: [user, { kind: 'tool', text: reply.text }, end] },
    { events: [user, assistant, { kind: 'error' }, end] },
    { events: [user, assistant, end, { kind: 'error' }] },
  ]) assert.equal(loggedOutcome({ ...logs, ...change }, '42', 'r1'), 'unknown');
});

test('session completion alone never approves an action, including an old failed review', () => {
  for (const text of [
    'Request changes',
    'APPROVE',
    '需要修正，暫不建議通過驗收。',
    '',
    'SWB-old PASS',
    'SWB-42 PASS\nSWB-42 CHANGES',
    'SWB-42 PASS\nlater',
    'SWB-42 PASS?',
  ]) {
    assert.equal(outcome({ ...reply, text }, '42'), 'unknown');
  }
  assert.equal(outcome(reply, '42'), 'pass');
  assert.equal(outcome({ ...reply, text: 'SWB-42 HOLD' }, '42'), 'hold');
  assert.equal(outcome({ ...reply, text: 'Request changes\nSWB-42 CHANGES' }, '42'), 'changes');
});

test('interruption, ambiguity, reuse or missing session stops dispatch', () => {
  for (const delta of [
    { sessionId: '' },
    { reused: true },
    { error: 'failure' },
    ...['running', 'error', 'stopped', 'idle', 'needs_input', 'closed'].map(status => ({ status })),
  ]) {
    assert.equal(outcome({ ...reply, ...delta }, '42'), 'unknown');
  }
});

test('no chaining in preview or when workspace is not known', () => {
  assert.equal(flowScope({ ...ctx, preview: true }), '');
  assert.equal(flowScope({ ...ctx, branch: '' }), '');
  assert.notEqual(flowScope({ ...ctx, worktreePath: '/other' }), scope);
});

test('only a confirmed, settled design can lead to a new prototype or ticket set', async () => {
  assert.equal(await successor('design', f, deps), 'tickets');
  assert.equal(await successor('design', f, { ...deps, designPrototype: true }), 'prototype');
  assert.equal(await successor('design', { ...f, prototype: 'x' }, { ...deps, designPrototype: true }), '');
  assert.equal(await successor('prototype', f, deps), '');
  assert.equal(await successor('prototype', { ...f, prototype: 'x' }, deps), 'tickets');
  for (const kind of ['design', 'prototype']) {
    const existing = { ...f, prototype: 'p', tickets: [planned] };
    assert.equal(await successor(kind, existing, deps), '');
    assert.equal(await successor(kind, { ...f, status: 'draft' }, deps), '');
    assert.equal(await successor(kind, { ...f, prototype: 'p' }, { ...deps, settled: async () => false }), '');
  }
});

test('no implementation for blocked tickets, unanswered choices or an empty batch', async () => {
  const active = { ...f, tickets: [planned, done] };
  assert.equal(await successor('tickets', active, deps), 'implement');
  assert.equal(await successor('tickets', f, deps), '');
  assert.equal(await successor('tickets', active, { ...deps, settled: async p => p !== planned.path }), '');
  assert.equal(await successor('tickets', active, { ...deps, archived: () => true }), '');
  assert.equal(await successor('tickets', { ...f, tickets: [{ ...planned, ready: false }] }, deps), '');
});

test('review is terminal and requires the full non-archived batch or direct implementation', async () => {
  assert.equal(await successor('implement', f, deps), 'review');
  assert.equal(await successor('implement', { ...f, tickets: [done] }, deps), 'review');
  assert.equal(await successor('implement', { ...f, tickets: [planned, done] }, deps), '');
  assert.equal(
    await successor(
      'implement',
      { ...f, tickets: [planned, done] },
      { ...deps, archived: path => path === planned.path },
    ),
    'review',
  );
  for (const kind of ['review', 'repair', 'ticketReview', 'ticketImplement']) {
    assert.equal(await successor(kind, f, deps), '');
  }
});

test('review repair is bound to the originating feature, ticket and checkout', () => {
  const old = { sessionId: 'old', featureId: f.id, kind: 'review', status: 'done' };
  assert.equal(reviewFor(old, f, null, scope), 'legacy');
  assert.equal(reviewFor({ ...old, scope }, f, null, scope), 'unknown');
  assert.equal(reviewFor({ ...old, scope, verdict: 'hold' }, f, null, scope), 'hold');
  assert.equal(reviewFor({ ...old, scope, verdict: 'pass' }, f, null, scope), 'pass');
  for (const delta of [
    { scope: 'other' },
    { featureId: 'other' },
    { status: 'running' },
    { status: 'error' },
    { sessionId: '' },
    { kind: 'repair' },
    { ticketPath: 'wrong' },
  ]) {
    assert.equal(reviewFor({ ...old, ...delta }, f, null, scope), null);
  }
  const ticket = { ...old, scope, kind: 'ticketReview', ticketPath: planned.path, verdict: 'changes' };
  assert.equal(reviewFor(ticket, f, planned, scope), 'changes');
  assert.equal(reviewFor(ticket, f, done, scope), null);
  assert.equal(reviewFor(ticket, f, null, scope), null);
});

test('plain-text instructions delimit one round without embedding unrelated session text', () => {
  for (const zh of [true, false]) {
    const prompt = repairPrompt(f, planned.path, zh);
    assert.ok(prompt.includes(planned.path) && prompt.includes(f.design));
    assert.ok(!prompt.includes(done.path));
    for (const word of ['PASS', 'CHANGES', 'HOLD']) {
      assert.ok(flowInstruction('token', zh).includes('SWB-token ' + word));
    }
  }
});

test('explicit follow-ups accept only the bound session and their own turn marker', () => {
  const reused = { ...reply, reused: true };
  assert.equal(outcome(reused, '42', 'r1'), 'pass');
  assert.equal(outcome(reused, '42', 'wrong'), 'unknown');
  assert.equal(outcome(reused, 'other', 'r1'), 'unknown');
});

test('repair and review markers only judge the current step, never final acceptance', () => {
  for (const kind of ['repair', 'review', 'ticketReview']) {
    assert.match(flowInstruction('42', false, kind), /later human acceptance/i);
    assert.match(flowInstruction('42', true, kind), /後續人工驗收/);
  }
  assert.match(flowInstruction('42', false, 'repair'), /independent review/i);
  assert.match(flowInstruction('42', true, 'repair'), /獨立複審/);
  assert.doesNotMatch(flowInstruction('42', false, 'design'), /later human acceptance/i);
});

test('2.4 reports restore the review and repair separately without changing HOLD to approval', async () => {
  const { loggedRounds } = await import('../src/flow.js');
  const rec = { featureId: 'example', sessionId: 'r1', kind: 'repair', scope, updatedAt: 2000 };
  const turn = (prompt, token, status) => [
    { kind: 'user', text: prompt + '\nSWB-' + token + ' PASS' },
    { kind: 'assistant', text: 'Final\nSWB-' + token + ' ' + status },
    { kind: 'result', payload: { status: 'completed' } },
  ];
  const logs = { exists: true, status: 'done', sessionId: 'r1', events: [
    ...turn('Feature Review: Review Feature example "Title" (docs/features/example/design.html)', '1', 'CHANGES'),
    ...turn('One repair round only. Scope: ["example","docs/features/example/design.html",null]', '2', 'HOLD'),
  ] };
  assert.deepEqual(loggedRounds(logs, rec).map(r => [r.kind, r.verdict]), [['review', 'changes'], ['repair', 'hold']]);
  assert.deepEqual(loggedRounds(logs, { ...rec, featureId:'other' }), []);
  assert.deepEqual(loggedRounds(logs, { ...rec, sessionId:'other' }), []);
  assert.deepEqual(loggedRounds(logs, { ...rec, ticketPath:'other.html' }), []);
  assert.deepEqual(loggedRounds({ ...logs, events: logs.events.slice(0,-1) }, rec).map(r => r.kind), ['review']);
});

test('only a complete matching turn can supply the final report and its marker', () => {
  const text = 'Summary: ' + 'Findings '.repeat(500) + '\nSWB-42 CHANGES';
  const user = { kind: 'user', turnId: 'a', text: 'Review ', payload: { text: 'Review SWB-42 PASS' } };
  const assistant = { kind: 'assistant', turnId: 'a', text: text.slice(0, 4096), payload: { text } };
  const end = { kind: 'result', turnId: 'a', payload: { status: 'completed' } };
  const logs = { sessionId: 'r1', exists: true, status: 'done', events: [user, assistant, end] };
  assert.equal(loggedOutcome(logs, '42', 'r1'), 'changes');
  for (const delta of [{ turnId: 'b', text: 'SWB-42 PASS', payload: {} },
    { text: 'SWB-42 PASS' }, { text: 'SWB-42 PASS', payload: { text: 'SWB-42 PASS\nwithdrawn' } }]) {
    const events = [user, { ...assistant, ...delta }, end];
    assert.equal(loggedOutcome({ ...logs, events }, '42', 'r1'), 'unknown');
  }
});

test('builder can only receive verified fixes; incomplete decisions and conflicts block all edits', async () => {
  const { approvedFixes } = await import('../src/flow.js');
  const fix = {id:'M1', route:'fix', key:'node.card', evidence:'app.js:4', next:'Test card'};
  const row = { items:[fix, {id:'M2', route:'backlog', key:'node.a', evidence:'outside', next:'unrelated'}],
    snapshot:'a'.repeat(64) };
  for (const route of ['human', 'missing','other']) {
    assert.equal(approvedFixes({...row, items:[fix,{...fix,route}]}).length,0);
  }
  assert.equal(approvedFixes(null).length,0);
  assert.equal(approvedFixes({...row,items:[fix,{...fix,id:'M3'}]}).length,0);
  assert.deepEqual(approvedFixes(row),[fix]);
  for(const zh of [true,false]) {
    const prompt = repairPrompt(f,'',zh,row);
    assert.ok(prompt.includes('M1') && prompt.includes(row.snapshot));
    assert.ok(!prompt.includes('M2') && !prompt.includes('unrelated'));
    assert.ok(prompt.includes('.lumzel') && prompt.includes('.omx'));
  }
});

test('legacy recovery verifies distinct completed turns for the exact ticket and marker', async () => {
  const { loggedRepair } = await import('../src/flow.js');
  const assessment = { snapshot:'a'.repeat(64),items:[
    {id:'M2',key:'list.card',route:'fix',evidence:'app.js',next:'Check list',title:'Card lost'},
  ] };
  const ticketPath = 'docs/features/feature-a/tickets/01-list.html';
  const sessionId = 'example';
  const text = 'Card lost\nSWB-1-1-1 CHANGES';
  const row = {kind:'review',token:'1-1-1',text,ticketPath,sessionId,spent:'9-9-9'};
  const rec = {kind:'ticketReview',featureId:f.id,ticketPath,sessionId,scope,rounds:[row]};
  const turn = (turnId,prompt,body) => [
    {kind:'user',turnId,text:prompt},{kind:'assistant',turnId,text:body},
    {kind:'result',turnId,payload:{status:'completed'}},
  ];
  const first = turn('a','Ticket Review: Review ticket ' + ticketPath + ' ("List") of Feature feature-a "Cards" against ' + f.design + '.\nSWB-1-1-1 PASS',text);
  const second = turn('b',repairPrompt(f,ticketPath,true,assessment) + '\n' + flowInstruction('2-2-2',true,'repair'),'Checked\nSWB-2-2-2 PASS');
  const restore = events => loggedRepair({sessionId,status:'idle',exists:true,events},rec,assessment);
  assert.equal(restore([...first,...second]).verdict,'pass');
  assert.equal(restore([...first,...second.map(event => ({...event,turnId:'a'}))]),null);
  assert.equal(restore([...first,...second,{kind:'user',text:'Follow up'}]),null);
  assert.equal(restore([...first,...second.slice(0,-1)]),null);
  row.repairToken = '3-3-3';
  assert.equal(restore([...first,...second]),null);
});

const testStrategy = {
  project: 'Reports', change: 'CSV export', evidence: 'design.html#export', level: 'Light',
  risks: { impact:false, sensitive:false, external:false, sources:false, time:false, variable:false, interfaces:false },
  questions: [], cases: [{id:'TD01',rule:'Hide expired values',action:'Refresh the report',
    expected:'Active rows only',counterexample:'Expired rows never appear',seam:'Report API'}],
};

test('test design applies a risk floor and never infers low risk from missing facts', async () => {
  const { designLevel } = await import('../src/testDesign.js');
  assert.equal(designLevel(testStrategy),'Light');
  assert.equal(designLevel({...testStrategy,level:'Standard'}),'Standard');
  for (const key of Object.keys(testStrategy.risks)) {
    const risk = v => ({...testStrategy, risks:{...testStrategy.risks,[key]:v}});
    assert.equal(designLevel(risk(true)),['impact','sensitive','external'].includes(key) ? 'Critical' : 'Enhanced');
    for(const unknown of [null,undefined,'no']) assert.equal(designLevel(risk(unknown)),'Hold');
  }
  assert.equal(designLevel({...testStrategy,level:'Critical',questions:['Missing permission policy']}),'Hold');
  assert.equal(designLevel({...testStrategy,evidence:' '}),'Hold');
});

test('test design accepts a complete case only on its own terminal marker', async () => {
  const { readDesign } = await import('../src/testDesign.js');
  const send = (obj, marker='SWB-42 PASS') => readDesign(JSON.stringify(obj)+'\n'+marker,'42');
  assert.deepEqual(send(testStrategy),testStrategy);
  assert.equal(send(testStrategy,'SWB-41 PASS'),null);
  assert.equal(send(testStrategy,'SWB-42 PASS\nSWB-42 PASS'),null);
  assert.equal(send({...testStrategy,questions:['What is expired?']}),null);
  for (const cases of [[],[...testStrategy.cases,...testStrategy.cases],[{...testStrategy.cases[0],counterexample:''}]]) {
    assert.equal(send({...testStrategy,cases}),null);
  }
  const pending = {...testStrategy,questions:['Clarify impact'],cases:[],risks:{...testStrategy.risks,impact:null}};
  assert.deepEqual(send(pending,'SWB-42 HOLD'),pending);
});

test('test design keeps 2692 units of evidence with 40 cases and accepts larger complete plans', async () => {
  const { readDesign, designLevel } = await import('../src/testDesign.js');
  for (const count of [40, 160]) {
    const cases = Array.from({length:count}, (_, i) => ({
      ...testStrategy.cases[0], id:'TD'+i, rule:'條'.repeat(count === 40 ? 10 : 400),
    }));
    const plan = {...testStrategy, evidence:'依據'.repeat(1346), cases};
    const reply = JSON.stringify(plan)+'\nSWB-42 PASS';
    if (count === 160) assert.ok(reply.length > 64000);
    const parsed = readDesign(reply,'42');
    assert.ok(parsed);
    assert.equal(designLevel(parsed),'Light');
    assert.deepEqual(parsed,plan);
  }
});

test('test design explains rejected replies without accepting a partial plan or quoting its contents', async () => {
  const { readDesign, testReplyIssue } = await import('../src/testDesign.js');
  const send = (delta, verdict='PASS') => JSON.stringify({...testStrategy,...delta})+'\nSWB-42 '+verdict;
  const item = testStrategy.cases[0];
  const valid = send({evidence:'文'.repeat(16000), cases:[{...item, expected:'😀'.repeat(4000)}]});
  assert.equal(testReplyIssue(valid.padStart(256000),'42'),null);
  for (const [reply, issue] of [
    [valid.padStart(256001), {code:'size',field:'reply',actual:256001,limit:256000}],
    [send({evidence:'文'.repeat(16001)}), {code:'size',field:'evidence',actual:16001,limit:16000}],
    [send({cases:[{...item,expected:'😀'.repeat(4001)}]}), {code:'size',field:'cases[0].expected',actual:8002,limit:8000}],
    [send({cases:Array(161).fill(item)}), {code:'size',field:'cases',actual:161,limit:160}],
    [send({cases:[item,{...item,id:'td01'}]}), {code:'duplicate',field:'cases[1].id'}],
    [send({cases:[{...item,id:'ID with spaces'}]}), {code:'field',field:'cases[0].id'}],
    [send({cases:[{...item,seam:null}]}), {code:'field',field:'cases[0].seam'}],
    [send({questions:[' ' ]},'HOLD'), {code:'field',field:'questions[0]'}],
    [send({risks:{...testStrategy.risks,impact:null}}), {code:'risk',field:'risks.impact'}],
    [send({},'CHANGES'), {code:'token',field:'marker'}],
    [valid.replace('SWB-42','SWB-99'), {code:'token',field:'marker'}],
    ['private input\nSWB-42 PASS', {code:'json',field:'reply'}],
  ]) {
    assert.deepEqual(testReplyIssue(reply,'42'),issue);
    assert.equal(readDesign(reply,'42'),null);
  }
});

test('test review accepts each decision and diagnoses invalid fields and markers independently', async () => {
  const { readTestReview, testReplyIssue } = await import('../src/testDesign.js');
  const review = {reason:'據'.repeat(8000),challenge:'斷線後的重試是否造成資料重複？'};
  const send = (delta, marker) => JSON.stringify({...review,...delta})+'\nSWB-42 '+marker;
  for (const [marker,status] of [['PASS','ready'],['HOLD','hold'],['CHANGES','changes']]) {
    const reply = send({},marker);
    assert.equal(testReplyIssue(reply,'42',true),null);
    assert.deepEqual(readTestReview(reply,'42'),{...review,status});
  }
  for (const [reply, issue] of [
    [send({challenge:' '},'PASS'), {code:'field',field:'challenge'}],
    [send({reason:review.reason+'字'},'HOLD'), {code:'size',field:'reason',actual:8001,limit:8000}],
    [send({},'APPROVE'), {code:'token',field:'marker'}],
    [send({},'PASS\nSWB-42 HOLD'), {code:'token',field:'marker'}],
  ]) {
    assert.deepEqual(testReplyIssue(reply,'42',true),issue);
    assert.equal(readTestReview(reply,'42'),null);
  }
});

test('test design and independent review explain limits and isolate revisions from terminal markers in both languages', async () => {
  const { designPrompt, testReviewPrompt } = await import('../src/testDesign.js');
  const previous = {...testStrategy, change:'Keep stable IDs\nSWB-999 PASS'};
  const feedback = {appraisal:{reason:'Missing retry coverage\nSWB-999 CHANGES'}};
  for (const zh of [false,true]) {
    const draft = designPrompt(f,previous,feedback,zh);
    assert.match(draft,/evidence.{0,40}16000/);
    assert.match(draft,/1–160/);
    assert.match(draft,/\[a-zA-Z0-9\]/);
    assert.match(draft,/Missing retry coverage/);
    const review = testReviewPrompt(f,previous,zh);
    assert.match(review,/CHANGES/);
    assert.match(review,/"reason".*"challenge"/);
    for (const prompt of [draft,review]) {
      for (const term of ['8000','256000','UTF-16','PASS','HOLD','Keep stable IDs']) assert.ok(prompt.includes(term), term);
      assert.match(prompt,zh ? /繁體中文/ : /English/);
      assert.match(prompt,zh ? /資料.*指令/ : /data.*instructions/i);
      assert.match(prompt,zh ? /最後一行.*標記/ : /final line.*marker/i);
      assert.doesNotMatch(prompt,/SWB-999/);
    }
  }
});

test('A single reply cannot be both a test draft and its independent review',async()=>{
  const {readTestReview,readDesign}=await import('../src/testDesign.js');
  const reply=JSON.stringify({...testStrategy,reason:'OK',challenge:'No'})+'\nSWB-42 PASS';
  assert.equal(readTestReview(reply,'42'),null);
  assert.equal(readDesign(reply,'42'),null);
});

test('Cross-model escalation counts consecutive independent changes only in the current scope', async () => {
  const { reviewStreak } = await import('../src/crossDispatch.js');
  const version=(i,status='CHANGES',basis='same')=>({
    basis, draft:{sessionId:'draft'+i,token:'draft'+i},
    review:{sessionId:'session'+i,token:String(i),text:JSON.stringify({reason:'reason',challenge:'challenge'})+'\nSWB-'+i+' '+status},
  });
  const count=(...versions)=>reviewStreak({basis:'same',record:{versions}}).length;
  assert.equal(count(version(1),version(2)),2);
  assert.equal(count(version(1),version(1)),1);
  assert.equal(count(version(1),version(2,'HOLD'),version(3)),1);
  assert.equal(count(version(1,'PASS'),version(2)),1);
  assert.equal(count(version(1,'CHANGES','old'),version(2)),1);
  assert.equal(count({...version(1),recheck:version(3).review},version(2)),2);
  assert.equal(count({...version(1),recheck:version(3,'PASS').review},version(2)),1);
});

test('Cross-model preflight skips empty quota, never silently lowers count or authorizes another model', async () => {
  const { selectReviewers } = await import('../src/crossDispatch.js');
  const models='gemini-4-neon-high\tNeon\nclaude-opus-5-5-high\tOpus';
  const buckets=['gemini-weekly','gemini-5h','3p-weekly','3p-5h'].map(id=>({id,remaining_fraction:0.85}));
  const usage={status:'SUCCESS',command:{data:{groups:[{buckets}]}}};
  const options={priority:'neon,opus',count:1};
  assert.deepEqual(selectReviewers(options,models,usage).selected,['gemini-4-neon-high']);
  buckets[0].remaining_fraction=0;
  assert.deepEqual(selectReviewers(options,models,usage).selected,['claude-opus-5-5-high']);
  assert.equal(selectReviewers({...options,count:2},models,usage).missing,1);
  assert.equal(selectReviewers({...options,priority:'neon'},models,usage).missing,1);
  buckets[3].disabled=true;
  assert.equal(selectReviewers(options,models,usage).missing,1);
  assert.equal(selectReviewers(options,models,{}).missing,1);
});
