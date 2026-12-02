/* probe-testhost.js -- write or remove ONE throwaway entry in darkHosts, merging
 * with whatever is there, so a site-identity test never touches a real site.
 *
 *   (edit HOST / MODE below, or pass via window.__dmTestHost)
 *
 * Run in the extension world. Prints the merged key count before and after so a
 * mistaken overwrite is visible instead of silent.
 */
(async () => {
  const HOST = (window.__dmTestHost || 'localtest.me');
  const MODE = (window.__dmTestMode || 'add');       // 'add' | 'remove'
  const get = (a) => new Promise((res) => a.get(null, (v) => res(v || {})));
  const sync = chrome.storage.sync;
  const before = await get(sync);
  const dark = Object.assign({}, before.darkHosts || {});
  const had = Object.keys(dark).length;
  if (MODE === 'add') dark[HOST] = true; else delete dark[HOST];
  await new Promise((res) => sync.set({ darkHosts: dark }, res));
  const after = await get(sync);
  const now = Object.assign({}, after.darkHosts || {});
  return {
    ok: MODE === 'add' ? now[HOST] === true : !(HOST in now),
    mode: MODE, host: HOST,
    keysBefore: had, keysAfter: Object.keys(now).length,
    written: now[HOST] === true,
  };
})();
