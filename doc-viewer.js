/**
 * Publication document viewer
 * Opens a PDF in a full-screen modal using PDF.js (renders the same on phones and desktops).
 * Usage: <button class="doc-view-btn" data-doc="path/to/file.pdf" data-title="..." data-fallback="https://...">
 */
(function () {
  'use strict';

  if (typeof pdfjsLib === 'undefined') return;

  // Worker lives next to pdf.min.js, wherever that is (works with folder or flat layouts)
  const pdfScript = Array.from(document.scripts).find(function (s) { return /pdf\.min\.js(\?|$)/.test(s.src); });
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfScript ? pdfScript.src.replace(/pdf\.min\.js(\?.*)?$/, 'pdf.worker.min.js') : 'pdf.worker.min.js';

  const modalEl = document.getElementById('docViewerModal');
  if (!modalEl) return;
  const modal = new bootstrap.Modal(modalEl);
  const pagesEl = modalEl.querySelector('.dv-pages');
  const titleEl = modalEl.querySelector('.dv-title');
  const pageNumEl = modalEl.querySelector('.dv-page-num');
  const pageCountEl = modalEl.querySelector('.dv-page-count');
  const zoomLabel = modalEl.querySelector('.dv-zoom-label');
  const downloadBtn = modalEl.querySelector('.dv-download');
  const newTabBtn = modalEl.querySelector('.dv-newtab');
  const statusEl = modalEl.querySelector('.dv-status');

  let pdfDoc = null;
  let viewOnly = false;
  let zoom = 1; // relative to "fit width"
  let renderToken = 0;
  let observer = null;

  function setStatus(html) {
    statusEl.innerHTML = html || '';
    statusEl.style.display = html ? 'flex' : 'none';
  }

  function fitWidthScale(page) {
    const width = pagesEl.clientWidth || window.innerWidth;
    const avail = Math.max(Math.min(width - 32, 1000), 200);
    return avail / page.getViewport({ scale: 1 }).width;
  }

  async function renderAll() {
    const token = ++renderToken;
    pagesEl.querySelectorAll('.dv-page').forEach(function (n) { n.remove(); });
    if (observer) observer.disconnect();
    const first = await pdfDoc.getPage(1);
    const base = fitWidthScale(first) * zoom;
    zoomLabel.textContent = Math.round(zoom * 100) + '%';
    const dpr = window.devicePixelRatio || 1;

    observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (e) {
        if (e.isIntersecting) pageNumEl.textContent = e.target.dataset.page;
      });
    }, { root: pagesEl, threshold: 0.5 });

    for (let n = 1; n <= pdfDoc.numPages; n++) {
      if (token !== renderToken) return; // a newer render started (zoom/close)
      const page = await pdfDoc.getPage(n);
      const vp = page.getViewport({ scale: base });
      const wrap = document.createElement('div');
      wrap.className = 'dv-page';
      wrap.dataset.page = n;
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(vp.width * dpr);
      canvas.height = Math.floor(vp.height * dpr);
      canvas.style.width = Math.floor(vp.width) + 'px';
      canvas.style.height = Math.floor(vp.height) + 'px';
      wrap.appendChild(canvas);
      pagesEl.appendChild(wrap);
      observer.observe(wrap);
      await page.render({
        canvasContext: canvas.getContext('2d'),
        viewport: vp,
        transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null
      }).promise;
    }
  }

  async function open(url, title, fallback, noDownload) {
    titleEl.textContent = title || 'Document';
    viewOnly = !!noDownload;
    modalEl.classList.toggle('dv-view-only', viewOnly);
    downloadBtn.href = viewOnly ? '#' : url;
    newTabBtn.href = viewOnly ? '#' : url;
    pageNumEl.textContent = '–';
    pageCountEl.textContent = '–';
    zoom = 1;
    zoomLabel.textContent = '100%';
    pdfDoc = null;
    pagesEl.querySelectorAll('.dv-page').forEach(function (n) { n.remove(); });
    downloadBtn.classList.remove('disabled');
    newTabBtn.classList.remove('disabled');
    setStatus('<div class="spinner-border" role="status"></div><span>Loading document…</span>');
    // Render only once the modal is fully visible, so page sizes are measured correctly
    const shown = new Promise(function (resolve) {
      if (modalEl.classList.contains('show')) return resolve();
      modalEl.addEventListener('shown.bs.modal', function h() { modalEl.removeEventListener('shown.bs.modal', h); resolve(); });
    });
    modal.show();
    try {
      const loaded = pdfjsLib.getDocument(url).promise;
      await shown;
      pdfDoc = await loaded;
      pageCountEl.textContent = pdfDoc.numPages;
      setStatus('');
      await renderAll();
    } catch (err) {
      downloadBtn.classList.add('disabled');
      newTabBtn.classList.add('disabled');
      setStatus('<i class="bi bi-file-earmark-lock"></i><span>The full text isn\'t available here yet.</span>' +
        (fallback ? '<a class="btn-fallback" href="' + fallback + '" target="_blank" rel="noopener">Read it on the publisher / repository site</a>' : ''));
    }
  }

  function goTo(delta) {
    const cur = parseInt(pageNumEl.textContent, 10) || 1;
    const target = pagesEl.querySelector('.dv-page[data-page="' + Math.min(Math.max(cur + delta, 1), pdfDoc ? pdfDoc.numPages : 1) + '"]');
    if (target) target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  modalEl.querySelector('.dv-prev').addEventListener('click', function () { goTo(-1); });
  modalEl.querySelector('.dv-next').addEventListener('click', function () { goTo(1); });
  modalEl.querySelector('.dv-zoom-in').addEventListener('click', function () { if (pdfDoc && zoom < 3) { zoom = +(zoom + 0.25).toFixed(2); renderAll(); } });
  modalEl.querySelector('.dv-zoom-out').addEventListener('click', function () { if (pdfDoc && zoom > 0.5) { zoom = +(zoom - 0.25).toFixed(2); renderAll(); } });
  modalEl.addEventListener('hidden.bs.modal', function () { renderToken++; if (pdfDoc) { pdfDoc.destroy(); pdfDoc = null; } });
  pagesEl.addEventListener('contextmenu', function (e) { if (viewOnly) e.preventDefault(); });
  pagesEl.addEventListener('dragstart', function (e) { if (viewOnly) e.preventDefault(); });
  document.addEventListener('keydown', function (e) {
    if (viewOnly && modalEl.classList.contains('show') && (e.ctrlKey || e.metaKey) && (e.key === 's' || e.key === 'p')) e.preventDefault();
  });
  modalEl.addEventListener('keydown', function (e) {
    if (e.key === 'ArrowRight' || e.key === 'PageDown') goTo(1);
    if (e.key === 'ArrowLeft' || e.key === 'PageUp') goTo(-1);
  });

  let resizeTimer;
  window.addEventListener('resize', function () {
    if (!pdfDoc || !modalEl.classList.contains('show')) return;
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderAll, 250);
  });

  document.querySelectorAll('.doc-view-btn').forEach(function (btn) {
    btn.addEventListener('click', function (e) {
      e.preventDefault();
      open(btn.dataset.doc, btn.dataset.title, btn.dataset.fallback, btn.dataset.noDownload === 'true');
    });
  });
})();
