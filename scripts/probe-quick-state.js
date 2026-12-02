/* probe-quick-state.js -- read-only: what engine state is this document in? */
(() => {
  const de = document.documentElement;
  const st = getComputedStyle(de);
  const body = document.body;
  const bst = body ? getComputedStyle(body) : null;
  return {
    url: location.href.slice(0, 110),
    host: location.hostname,
    cls: (de.className || '').slice(0, 120),
    htmlFilter: st.filter,
    htmlBg: st.backgroundColor,
    colorScheme: String(st.colorScheme || ''),
    bodyBg: bst ? bst.backgroundColor : null,
    bgPhotos: document.querySelectorAll('[data-cr-bgphoto]').length,
    islands: document.querySelectorAll('[data-dm-island]').length,
    toned: document.querySelectorAll('[data-dm-tone]').length,
    imgs: document.querySelectorAll('img').length,
    dmHandle: !!window.__darkMode,
  };
})()
