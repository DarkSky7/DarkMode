/* cdp-popup-check.mjs -- open the extension's own popup page and report whether
 * its script actually ran: the version label is written by the first statement,
 * so an empty label means popup.js threw on load. Also collects any page error.
 *
 *   node scripts/cdp-popup-check.mjs --port 9222 --id <extension id>
 */
const argv = process.argv.slice(2);
const opt = (n, d = null) => { const i = argv.indexOf('--' + n); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
const PORT = opt('port', '9222');
const ID = opt('id');
if (!ID) { console.error('need --id'); process.exit(2); }
const ver = await (await fetch(`http://127.0.0.1:${PORT}/json/version`)).json();
const ws = new WebSocket(ver.webSocketDebuggerUrl);
let seq = 0; const pending = new Map(); const errors = [];
const send = (method, params = {}, sessionId) => new Promise((res, rej) => {
  const id = ++seq; pending.set(id, { res, rej });
  ws.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
});
ws.addEventListener('message', (ev) => {
  const m = JSON.parse(ev.data);
  if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); m.error ? p.rej(new Error(JSON.stringify(m.error))) : p.res(m.result); }
  else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.text + ' ' + ((m.params.exceptionDetails.exception || {}).description || ''));
  else if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push('console.error: ' + m.params.args.map((a) => a.value || a.description || '').join(' '));
});
await new Promise((r, j) => { ws.addEventListener('open', r, { once: true }); ws.addEventListener('error', j, { once: true }); });
const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
await send('Runtime.enable', {}, sessionId);
await send('Page.enable', {}, sessionId);
await send('Page.navigate', { url: `chrome-extension://${ID}/popup.html` }, sessionId);
await new Promise((r) => setTimeout(r, 1800));
const ev = await send('Runtime.evaluate', {
  expression: `({ ver: (document.getElementById('ver')||{}).textContent || '',
                  host: (document.getElementById('host')||{}).textContent || '',
                  btn: (document.getElementById('btn-toggle')||{}).textContent || '',
                  hasSiteEntry: typeof siteEntry })`,
  returnByValue: true,
}, sessionId);
console.log(JSON.stringify({ popup: ev.result.value, errors }, null, 2));
await send('Target.closeTarget', { targetId });
ws.close();
