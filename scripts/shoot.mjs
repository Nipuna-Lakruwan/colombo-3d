// Drives a real Chrome for screenshots and frame timing. Needs Node 20 or newer:
//   node --experimental-websocket scripts/shoot.mjs <base-url> <out-dir> <jobs.json>
// Each job: { name, query, width, height, scale, mobile, js, wait, measure, offline }
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const [base, out, jobsFile] = process.argv.slice(2);
const chrome = process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const profile = await mkdtemp(join(tmpdir(), 'shoot-'));
await mkdir(out, { recursive: true });
const proc = spawn(chrome, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--hide-scrollbars', '--use-angle=metal', 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
const wsUrl = await new Promise((ok, no) => {
  let s = '';
  proc.stderr.on('data', (d) => { s += d; const m = /ws:\/\/\S+/.exec(s); if (m) ok(m[0]); });
  setTimeout(() => no(new Error('Chrome did not start')), 15000);
});
const ws = new WebSocket(wsUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const waiting = new Map(), logs = [];
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id) { const [ok, no] = waiting.get(m.id); waiting.delete(m.id); m.error ? no(new Error(m.error.message)) : ok(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') logs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') logs.push(m.params.args.map((a) => a.value ?? a.description).join(' '));
};
const send = (method, params = {}, sessionId) => new Promise((ok, no) => { waiting.set(++id, [ok, no]); ws.send(JSON.stringify({ id, method, params, sessionId })); });
// An uncaught promise in a command would otherwise wait forever.
setTimeout(() => { console.error("gave up after 100 s"); proc.kill(); process.exit(1); }, 100_000).unref();
// Do not leave Chrome behind if this script is stopped early.
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => { proc.kill(); process.exit(1); });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

process.exitCode = 1;
try {
  for (const j of JSON.parse(await readFile(jobsFile, 'utf8'))) {
    const { browserContextId } = await send('Target.createBrowserContext');
    const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const s = (m, p) => send(m, p, sessionId);
    const run = async (expression) => {
      const r = await s('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description);
      return r.result.value;
    };
    await s('Runtime.enable'); await s('Page.enable'); await s('Network.enable');
    await s('Emulation.setDeviceMetricsOverride', { width: j.width ?? 1440, height: j.height ?? 900, deviceScaleFactor: j.scale ?? 1, mobile: !!j.mobile });
    if (j.offline) await s('Network.setBlockedURLs', { urls: ['*forecast.json*'] });
    await s('Page.navigate', { url: base + (j.query ?? '') });
    for (let i = 0; i < 80 && !(await run("document.getElementById('loading')?.classList.contains('done')")); i++) await sleep(150);
    let line = j.name;
    if (j.js) { const said = await run(`(async()=>{${j.js}})()`); if (said !== undefined) line += ' ' + JSON.stringify(said); }
    await sleep(j.wait ?? 1200);
    if (j.measure) {
      await run('__city.stats.ms.length=0');
      await sleep(j.measure);
      line += ' ' + await run(`(()=>{const m=[...__city.stats.ms].sort((a,b)=>a-b),q=(p)=>m[Math.floor(m.length*p)]?.toFixed(1);const i=__city.renderer.info.render;
        return JSON.stringify({fps:+(1000/(m.reduce((a,b)=>a+b)/m.length)).toFixed(1),p50:q(.5),p95:q(.95),p99:q(.99),frames:m.length,ratio:__city.renderer.getPixelRatio(),tris:i.triangles,calls:i.calls})})()`);
    }
    const { data } = await s('Page.captureScreenshot', { format: 'jpeg', quality: 82 });
    await writeFile(join(out, `${j.name}.jpg`), Buffer.from(data, 'base64'));
    if (logs.length) line += ` ERRORS: ${logs.splice(0).join(' | ')}`;
    console.log(line);
    await send('Target.disposeBrowserContext', { browserContextId });
  }
  process.exitCode = 0;
} catch (e) {
  console.error(e);
} finally {
  proc.kill();
  await sleep(400);
  await rm(profile, { recursive: true, force: true, maxRetries: 3 }).catch(() => {});
  // The socket would otherwise keep Node running.
  process.exit(process.exitCode ?? 0);
}
