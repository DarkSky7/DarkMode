(() => {
  const out = { htmlClass: document.documentElement.className, filter: getComputedStyle(document.documentElement).filter, imgs: [] };
  const all = document.images;
  for (let i = 0; i < all.length; i++) {
    const im = all[i];
    const src = (im.currentSrc || im.src || '').split('/').pop();
    out.imgs.push({
      src,
      nat: im.naturalWidth + 'x' + im.naturalHeight,
      inkart: im.getAttribute('data-cr-inkart') || '',
      skip: im.getAttribute('data-cr-inkart-skip') || '',
      filter: getComputedStyle(im).filter
    });
  }
  out.inkartCount = document.querySelectorAll('img[data-cr-inkart="1"]').length;
  return out;
})()
