/* probe-dm-state.js -- the per-site decision for THIS page, from the content
 * script's own handle. Run in the extension world (cdp-track --probe2). */
(() => {
  const h = window.__darkMode;
  const de = document.documentElement;
  if (!h) return { world: 'no __darkMode', cls: de.className };
  return {
    world: 'content-script',
    version: h.version,
    host: h.host,
    dark: h.isDark(),
    cls: de.className,
    tone: h.tone(),
    toneIgnoreFilter: h.tone(true),
    plate: h.plate ? h.plate() : 'not exposed',
    auto: h.auto(),
    remembered: h.remembered(),
    autoApplied: h.autoApplied(),
    excluded: !!h.lightHosts()[h.host],
  };
})();
