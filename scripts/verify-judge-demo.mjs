// Real-browser check for the 30-second judge demo. It clicks the button with a
// real pointer event, follows the demo through every phase, and fails on a
// wrong verdict, a proof panel that leaves the fold, horizontal overflow, a
// changed board, any console error or any failed request.
//
//   npm run verify:judge
import { launch, sleep } from './browser.mjs';

const results = [];
function check(name, ok, detail = '') {
  results.push(Boolean(ok));
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
}

const state = (browser) => browser.cdp.eval(`(() => {
  const proof = document.getElementById('judge-proof').getBoundingClientRect();
  const button = document.getElementById('judge-run').getBoundingClientRect();
  const view = window.innerHeight;
  return {
    label: document.getElementById('judge-run-label').textContent,
    phase: document.getElementById('jp-phase').textContent,
    verdict: document.querySelector('#jp-verdict .jp-line').textContent,
    clock: document.getElementById('jp-clock').textContent,
    revision: window.__shiftswap.getBoard().revision,
    tags: [...document.querySelectorAll('.judge-tag')].map((tag) => tag.textContent).sort(),
    passed: document.querySelectorAll('#jp-rules .jp-rule.pass').length,
    failed: document.querySelectorAll('#jp-rules .jp-rule.fail').length,
    proofInView: proof.top >= 0 && proof.bottom <= view,
    buttonInView: button.top >= 0 && button.bottom <= view
  };
})()`);

async function main() {
  const browser = await launch();
  try {
    await browser.load('/');
    const idle = await state(browser);
    check('the first screen offers the judge demo above the board', idle.label === 'Run 30s Judge Demo' && idle.buttonInView && /4 named rules checked on every trade/.test(idle.verdict), idle.verdict);

    await browser.click('#judge-run');
    const started = await state(browser);
    check('one click starts the demo and shows a verdict at once', started.label === 'Stop demo' && started.phase === '1 of 3: A trade that breaks the rest gap', started.phase);
    check('the first verdict is the real rest gap rejection', started.verdict.startsWith('Rejected by R1 Rest gap') && started.failed === 1 && started.passed === 3, started.verdict.slice(0, 48));
    check('the proof panel sits above the fold', started.proofInView);
    check('the clock counts down from 30 seconds', started.clock === '0:30' || started.clock === '0:29', started.clock);
    check('the two shifts in the trade are tagged on the board', started.tags.join(',') === 'In return,Offered', started.tags.join(','));
    await sleep(2400);
    const later = await state(browser);
    check('the clock keeps running', /^0:2[5-8]$/.test(later.clock), later.clock);

    await browser.cdp.eval(`(() => { window.__shiftswap.judge.jump(1); return true; })()`);
    const passing = await state(browser);
    check('the second phase passes the clean trade on all four rules', passing.phase.startsWith('2 of 3') && passing.verdict.startsWith('4 of 4 rules pass for both workers') && passing.passed === 4, passing.verdict.slice(0, 48));

    await browser.cdp.eval(`(() => { window.__shiftswap.judge.jump(2); return true; })()`);
    const republished = await state(browser);
    check('the third phase republishes the accepted week', republished.phase.startsWith('3 of 3') && republished.verdict.startsWith('Republished as revision 2'), republished.verdict.slice(0, 40));

    await browser.cdp.eval(`(() => { window.__shiftswap.judge.finish(); return true; })()`);
    await sleep(250);
    const closed = await state(browser);
    check('the demo closes with a proof summary and a replay control', closed.label === 'Replay 30s Judge Demo' && closed.verdict.startsWith('2 trades judged, 1 rejected, 1 accepted') && closed.clock === '0:00', closed.verdict.slice(0, 48));
    check('the board tags are cleared after the demo', closed.tags.length === 0);
    check('the visitor board is never changed by the demo', closed.revision === 1, `revision ${closed.revision}`);

    await browser.click('#judge-run');
    await browser.click('#judge-run');
    const halted = await state(browser);
    check('a second click stops the demo and offers a fresh run', halted.label === 'Run 30s Judge Demo' && /4 named rules checked on every trade/.test(halted.verdict), halted.label);

    for (const [name, width, height, mobile] of [['desktop', 1440, 900, false], ['tablet', 820, 1180, false], ['phone', 390, 844, true]]) {
      await browser.viewport(width, height, mobile);
      await browser.load('/');
      const page = await browser.overflow();
      const view = await state(browser);
      check(`${name}: no horizontal overflow`, page.scroll <= page.width && page.wide.length === 0, `${page.scroll}/${page.width} ${page.wide.join(', ')}`);
      check(`${name}: the judge demo button is above the fold`, view.buttonInView);
      if (!mobile) check(`${name}: the proof panel is above the fold`, view.proofInView);
      await browser.click('#judge-run');
      const running = await state(browser);
      check(`${name}: the demo starts with a visible verdict`, running.label === 'Stop demo' && running.proofInView, running.verdict.slice(0, 40));
    }
  } finally {
    await browser.close();
  }
  check('zero console errors, exceptions and failed requests', browser.errors.length === 0, browser.errors.slice(0, 3).join(' | '));

  const passed = results.filter(Boolean).length;
  console.log(`\njudge demo check: ${passed}/${results.length} checks passed`);
  process.exit(passed === results.length ? 0 : 1);
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
