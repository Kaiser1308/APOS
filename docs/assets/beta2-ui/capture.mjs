// Capture the actual compiled APOS UI with synthetic API records only.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
const { browserFixture } = await import(
  pathToFileURL(resolve(process.argv[2] || 'dist/ui/page-browser.test-support.js')).href
);
const fixture = JSON.parse(readFileSync(new URL('./fixture.json', import.meta.url), 'utf8'));
const browser = await browserFixture((url, res) => {
  res.setHeader('Content-Type', 'application/json');
  if (url.pathname === '/api/snapshot') res.end(JSON.stringify(fixture.snapshot));
  else if (url.pathname === '/api/goals/GOAL-DEMO') res.end(JSON.stringify(fixture.detail));
  else if (url.pathname.includes('/source/')) res.end('Synthetic brief only.');
  else if (url.pathname.includes('/gate-log/')) res.end('Synthetic example log, not actual execution.');
  else {
    res.writeHead(404);
    res.end('not found');
  }
}, '/#GOAL-DEMO');
try {
  await browser.command('Emulation.setDeviceMetricsOverride', {
    width: 1440,
    height: 1050,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await browser.command('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: 'light' }] });
  await browser.until('document.querySelector(".requirement-list") !== null');
  const capture = async name => {
    await browser.evaluate('Promise.all(document.getAnimations().map(a=>a.finished.catch(()=>{})))');
    await browser.evaluate('window.scrollTo(0,0)');
    const shot = await browser.command('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
    writeFileSync(new URL(name, import.meta.url), Buffer.from(shot.data, 'base64'));
  };
  await capture('requirements.png');
  await browser.click('Xem bằng chứng của yêu cầu');
  await browser.until('document.querySelector("#resource-title") !== null');
  await capture('evidence.png');
  console.log(
    JSON.stringify({
      width: 1440,
      height: 1050,
      overflow: await browser.evaluate('document.documentElement.scrollWidth > innerWidth'),
    }),
  );
} finally {
  await browser.close();
}
