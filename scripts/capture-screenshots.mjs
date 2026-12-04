// Captures every screenshot from the real running app in headless Chrome and
// fails on any console error or failed request.
//
//   npm run shots
//
// Writes the three board shots in assets/screenshots/, the README shots
// docs/judge-demo.png and docs/judge-proof.png, and the 1200x630 social card
// docs/og-preview.png, which embeds a real capture of the judge demo strip.
// The facts on the card come from judge.js.
import fs from 'node:fs';
import path from 'node:path';
import { launch, sleep } from './browser.mjs';
import { buildJudgeScript } from '../js/judge.js';

const boardShots = [
  ['01-week-board.png', '/'],
  ['02-rule-failure.png', '/?shot=fail'],
  ['03-republished-board.png', '/?shot=accepted']
];

function cardHtml(root, strip, script) {
  const icon = fs.readFileSync(path.join(root, 'assets', 'icon.svg'), 'utf8');
  const font = (name) => fs.readFileSync(path.join(root, 'assets', 'fonts', name)).toString('base64');
  const sans400 = font('ibm-plex-sans-400.woff2');
  const sans600 = font('ibm-plex-sans-600.woff2');
  const sans700 = font('ibm-plex-sans-700.woff2');
  const mono = font('ibm-plex-mono-500.woff2');
  const rules = script.phases[0].rules;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><style>
  @font-face { font-family: "Plex"; src: url("data:font/woff2;base64,${sans400}") format("woff2"); font-weight: 400; }
  @font-face { font-family: "Plex"; src: url("data:font/woff2;base64,${sans600}") format("woff2"); font-weight: 600; }
  @font-face { font-family: "Plex"; src: url("data:font/woff2;base64,${sans700}") format("woff2"); font-weight: 700; }
  @font-face { font-family: "Plex Mono"; src: url("data:font/woff2;base64,${mono}") format("woff2"); font-weight: 500; }
  * { box-sizing: border-box; }
  html, body { margin: 0; width: 1200px; height: 630px; overflow: hidden; }
  body {
    display: grid; grid-template-rows: auto auto minmax(0, 1fr) auto; gap: 18px;
    padding: 40px 52px 36px;
    background: #f2eee4; color: #17231f;
    font: 16px/1.45 "Plex", "Helvetica Neue", Arial, sans-serif;
  }
  .mark { display: flex; align-items: center; gap: 12px; font-size: 24px; font-weight: 700; letter-spacing: -0.018em; }
  .mark svg { width: 28px; height: 28px; }
  h1 { margin: 0; max-width: 58ch; font-size: 36px; font-weight: 700; line-height: 1.14; letter-spacing: -0.018em; text-wrap: balance; }
  .strip {
    align-self: center; justify-self: stretch; min-width: 0;
    border: 1px solid #a99f8d; border-radius: 12px; overflow: hidden; background: #fffdf7;
    box-shadow: 0 16px 34px -18px rgba(35, 31, 22, 0.5);
  }
  .strip img { display: block; width: 100%; max-width: 100%; height: auto; }
  .row { display: flex; align-items: center; gap: 12px 30px; flex-wrap: wrap; }
  .btn { display: inline-flex; align-items: center; gap: 9px; padding: 10px 18px; border: 1px solid #084e41; border-radius: 9px; background: #0b6654; color: #fff; font-size: 17px; font-weight: 600; }
  .btn svg { width: 16px; height: 16px; }
  .facts { display: flex; gap: 30px; font-size: 16px; color: #52615b; white-space: nowrap; }
  .facts strong { color: #17231f; font-weight: 700; }
  </style></head><body>
  <div class="mark">${icon}ShiftSwap</div>
  <h1>A shift swap on a paper rota can break rest, hours, role or overlap rules. ShiftSwap names the exact rule.</h1>
  <div class="strip"><img src="data:image/png;base64,${strip}" alt="ShiftSwap judge demo rejecting a trade that breaks the rest gap"></div>
  <div class="row"><span class="btn"><svg viewBox="0 0 20 20"><path d="M6.5 4.5v11l9-5.5z" fill="currentColor"/></svg>Run 30s Judge Demo</span><span class="facts"><span><strong>${rules.length} rules</strong> on every trade</span><span><strong>${rules.map((rule) => rule.code).join(' ')}</strong> checked for both workers</span><span>${script.closing.verdict}</span></span></div>
  </body></html>`;
}

async function main() {
  const script = buildJudgeScript();
  const browser = await launch();
  const shotsDir = path.join(browser.root, 'assets', 'screenshots');
  const docsDir = path.join(browser.root, 'docs');
  fs.mkdirSync(shotsDir, { recursive: true });
  fs.mkdirSync(docsDir, { recursive: true });
  const { cdp } = browser;
  const save = (file, data) => {
    fs.writeFileSync(file, Buffer.from(data, 'base64'));
    console.log(`wrote ${file}`);
  };
  try {
    for (const [file, urlPath] of boardShots) {
      await browser.load(urlPath);
      save(path.join(shotsDir, file), await browser.screenshot());
    }

    await browser.load('/');

    await browser.click('#judge-run');
    await sleep(3600);
    console.log(`judge demo: ${await cdp.eval(`document.getElementById('jp-verdict').textContent`)}`);
    save(path.join(docsDir, 'judge-demo.png'), await browser.screenshot());
    const rect = await cdp.eval(`(() => { const r = document.querySelector('.judge').getBoundingClientRect(); return { x: r.left, y: r.top, width: r.width, height: r.height }; })()`);
    const strip = await browser.screenshot({ clip: { ...rect, scale: 2 } });

    await cdp.eval(`(() => { window.__shiftswap.judge.finish(); return true; })()`);
    await sleep(250);
    save(path.join(docsDir, 'judge-proof.png'), await browser.screenshot());

    await browser.viewport(1200, 630);
    // A fresh document, so the card layout is isolated from the app page.
    await cdp.send('Page.navigate', { url: 'about:blank' });
    await sleep(200);
    const { frameTree } = await cdp.send('Page.getFrameTree');
    await cdp.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html: cardHtml(browser.root, strip, script) });
    for (let attempt = 0; attempt < 50; attempt += 1) {
      if (await cdp.eval(`document.fonts.status === 'loaded' && [...document.images].every((img) => img.complete)`)) break;
      await sleep(100);
    }
    save(path.join(docsDir, 'og-preview.png'), await browser.screenshot());
    const size = await cdp.eval(`[document.documentElement.scrollWidth, document.documentElement.scrollHeight]`);
    if (size[0] !== 1200 || size[1] !== 630) throw new Error(`social card is ${size.join('x')}, expected 1200x630`);
  } finally {
    await browser.close();
  }
  if (browser.errors.length) {
    console.error(`console or network errors:\n  ${browser.errors.join('\n  ')}`);
    process.exit(1);
  }
  console.log('no console errors, no failed requests');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
