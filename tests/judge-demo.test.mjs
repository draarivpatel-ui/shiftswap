import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSampleBoard, defaultPolicy } from '../js/core.js';
import { buildJudgeScript, JUDGE_TOTAL_MS, JUDGE_TRADES } from '../js/judge.js';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function pngSize(rel) {
  const bytes = fs.readFileSync(path.join(ROOT, rel));
  assert.equal(bytes.toString('latin1', 1, 4), 'PNG', `${rel} is not a PNG`);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

test('judge demo script plays three phases in thirty seconds', () => {
  const script = buildJudgeScript();
  assert.equal(JUDGE_TOTAL_MS, 30000);
  assert.equal(script.totalMs, 30000);
  assert.equal(script.phaseMs, 10000);
  assert.equal(script.phases.length, 3);
  assert.deepEqual(script.phases.map((phase) => phase.kind), ['reject', 'pass', 'pass']);
  for (const phase of script.phases) assert.equal(phase.rules.length, 4);
});

test('judge demo script rejects the rest gap trade with the rule that failed', () => {
  const phase = buildJudgeScript().phases[0];
  assert.equal(phase.verdict, 'Rejected by R1 Rest gap');
  assert.equal(phase.mark, 'R1');
  assert.match(phase.detail, /Noor Ali has only 8 hours/);
  assert.match(phase.detail, /the rule requires 10 hours/);
  assert.deepEqual(phase.rules.map((rule) => rule.passed), [false, true, true, true]);
});

test('judge demo script passes the clean trade for both workers with measured hours', () => {
  const phase = buildJudgeScript().phases[1];
  assert.equal(phase.verdict, '4 of 4 rules pass for both workers');
  assert.equal(phase.mark, '4/4');
  assert.match(phase.detail, /Maya Chen is scheduled for 40 hours of the 40 hours weekly limit/);
  assert.match(phase.detail, /Alex Morgan is scheduled for 32 hours of the 40 hours weekly limit/);
  assert.ok(phase.rules.every((rule) => rule.passed));
});

test('judge demo script republishes the accepted trade as a new revision', () => {
  const script = buildJudgeScript();
  const phase = script.phases[2];
  assert.equal(phase.verdict, 'Republished as revision 2');
  assert.equal(phase.mark, 'Rev 2');
  assert.match(phase.detail, /Alex Morgan takes Wed Dec 9, 14:00-22:00/);
  assert.match(phase.detail, /Maya Chen takes Thu Dec 10, 06:00-14:00/);
  assert.equal(script.judged[1].accepted.board.revision, 2);
});

test('judge demo script never edits the board it judges', () => {
  const script = buildJudgeScript();
  const fresh = createSampleBoard();
  assert.equal(script.board.revision, 1);
  assert.deepEqual(script.board, fresh);
  assert.equal(JSON.stringify(buildJudgeScript()), JSON.stringify(script));
});

test('judge demo script reports resting and closing summaries from the engine', () => {
  const script = buildJudgeScript();
  assert.equal(script.resting.verdict, '4 named rules checked on every trade');
  assert.match(script.resting.detail, /^0 rule failures across 9 staff on the sample week/);
  assert.deepEqual(script.resting.rules.map((rule) => rule.code), ['R1', 'R2', 'R3', 'R4']);
  assert.ok(script.resting.rules.every((rule) => rule.passed === null));
  assert.equal(script.closing.verdict, '2 trades judged, 1 rejected, 1 accepted');
  assert.match(script.closing.detail, /Your own board was not changed/);
});

test('judge demo script follows the policy it is given instead of a fixed outcome', () => {
  const loose = buildJudgeScript({ ...defaultPolicy(), restGapHours: 8 });
  assert.equal(loose.phases[0].verdict, '4 of 4 rules pass for both workers');
  assert.equal(loose.closing.verdict, '2 trades judged, 0 rejected, 2 accepted');

  const strict = buildJudgeScript({ ...defaultPolicy(), maxWeeklyHours: 30 });
  assert.equal(strict.phases[1].verdict, 'Rejected by R2 Weekly hours');
  assert.equal(strict.phases[2].verdict, 'Nothing was republished');
  assert.match(strict.closing.detail, /No trade was accepted/);
});

test('judge demo uses the same two example trades the swap desk offers', () => {
  assert.deepEqual(JUDGE_TRADES.map((entry) => entry.key), ['fail', 'pass']);
  const app = read('js/app.js');
  assert.match(app, /import \{ buildJudgeScript, JUDGE_TRADES \} from '\.\/judge\.js';/);
  assert.match(app, /const exampleTrades = Object\.fromEntries\(JUDGE_TRADES\.map/);
});

test('index.html places one labelled judge demo button and a live proof region above the board', () => {
  const html = read('index.html');
  const button = html.match(/<button[^>]*id="judge-run"[^>]*>([\s\S]*?)<\/button>/);
  assert.ok(button);
  assert.match(button[0], /aria-controls="judge-proof"/);
  assert.match(button[0], /<span id="judge-run-label">Run 30s Judge Demo<\/span>/);
  assert.match(html, /<div class="jp-verdict" id="jp-verdict" aria-live="polite">/);
  assert.match(html, /<ol class="jp-rules" id="jp-rules"><\/ol>/);
  assert.ok(html.indexOf('id="judge-run"') < html.indexOf('<main class="workspace">'), 'the demo control must come before the board');

  const claim = html.match(/<p class="judge-problem" id="judge-claim">([^<]+)<\/p>/);
  assert.ok(claim);
  assert.equal(claim[1].split(/[.!?]/).filter((part) => part.trim()).length, 1, claim[1]);
  assert.ok(claim[1].length <= 150, `${claim[1].length} characters`);
});

test('judge demo stops as soon as the visitor drives the board themselves', () => {
  const app = read('js/app.js');
  for (const handler of ['function clearValidation() {', 'function setExample(name) {', 'function runValidation() {']) {
    const body = app.slice(app.indexOf(handler), app.indexOf(handler) + 120);
    assert.match(body, /stopJudge\(\);/, handler);
  }
  assert.match(app, /judgeRun\.addEventListener\('click', startJudge\)/);
});

test('README screenshots and the social card are real PNG files in docs', () => {
  for (const name of ['judge-demo', 'judge-proof']) {
    assert.deepEqual(pngSize(`docs/${name}.png`), [1440, 900], name);
    assert.ok(read('README.md').includes(`docs/${name}.png`), `README does not embed docs/${name}.png`);
  }
  assert.deepEqual(pngSize('docs/og-preview.png'), [1200, 630]);
});

test('social cards point at the deployed card image', () => {
  const html = read('index.html');
  assert.match(html, /<meta property="og:image" content="https:\/\/aariv\.xyz\/shiftswap\/docs\/og-preview\.png">/);
  assert.match(html, /<meta name="twitter:image" content="https:\/\/aariv\.xyz\/shiftswap\/docs\/og-preview\.png">/);
  assert.match(html, /<meta name="twitter:card" content="summary_large_image">/);
});
