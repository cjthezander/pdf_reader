// Minimal PDF viewer with thumbnails and scroll-snap page navigation
// Requires PDF.js (`pdf.min.js` and worker `pdf.worker.min.js`) loaded in the page

(function () {
    const fileInput = document.getElementById('fileInput');
    const browseBtn = document.getElementById('browseBtn');
    const uploadArea = document.getElementById('uploadArea');
    const pdfContainer = document.getElementById('pdfContainer');
    const pagesContainer = document.getElementById('pagesContainer');
    const thumbsPanel = document.getElementById('thumbsPanel');
    const thumbsList = document.getElementById('thumbsList');
    const navControls = document.getElementById('navControls');
    const pageInfo = document.getElementById('pageInfo');
    const pageNumber = document.getElementById('pageNumber');
    const goPage = document.getElementById('goPage');
    const prevPageBtn = document.getElementById('prevPage');
    const nextPageBtn = document.getElementById('nextPage');
    const singleBtn = document.getElementById('singleBtn');

    let pdfDoc = null;
    let currentPage = 1;
    let numPages = 0;
    let currentScale = null; // pixels scale used for rendering
    let fitToWidth = true;
    let pdfFilename = null;
    let singlePageMode = false;

    browseBtn.addEventListener('click', () => fileInput.click());
    uploadArea.addEventListener('click', () => fileInput.click());

    fileInput.addEventListener('change', (e) => {
        const f = e.target.files && e.target.files[0];
        if (f) loadFile(f);
    });

    function loadFile(file) {
        const reader = new FileReader();
        reader.onload = function () {
            const arrayBuffer = reader.result;
            pdfFilename = file.name || 'document.pdf';
            openPdf(arrayBuffer);
        };
        reader.readAsArrayBuffer(file);
    }

    // IntersectionObserver for lazy rendering
    const ioOptions = { root: pagesContainer, rootMargin: '400px', threshold: 0.1 };
    const intersectionObserver = new IntersectionObserver(onIntersection, ioOptions);

    async function openPdf(data) {
        try {
            pdfContainer.style.display = '';
            uploadArea.style.display = 'none';

            const loadingTask = pdfjsLib.getDocument({ data });
            pdfDoc = await loadingTask.promise;
            numPages = pdfDoc.numPages;
            pageNumber.max = numPages;

            // clear previous
            pagesContainer.innerHTML = '';
            thumbsList.innerHTML = '';

            thumbsPanel.style.display = '';
            navControls.style.display = '';

            // create page placeholders
            for (let i = 1; i <= numPages; i++) {
                const wrapper = document.createElement('div');
                wrapper.className = 'page';
                wrapper.dataset.pageNumber = i;
                wrapper.style.width = '100%';

                // content canvas (render target)
                const canvas = document.createElement('canvas');
                canvas.className = 'page-canvas';
                canvas.style.display = 'block';
                wrapper.appendChild(canvas);

                // append wrapper now and observe for lazy render
                pagesContainer.appendChild(wrapper);
                intersectionObserver.observe(wrapper);

                renderThumb(i);
            }

            // default fit
            fitToWidth = true;
            // compute initial scale by reading first page metadata
            const firstPage = await pdfDoc.getPage(1);
            const vp = firstPage.getViewport({ scale: 1 });
            currentScale = computeFitScale(vp.width);

            updatePageInfo(1);

            // wait a tick then scroll to top
            setTimeout(() => scrollToPage(1, false), 50);

            // listen to scroll to update current page
            pagesContainer.addEventListener('scroll', throttle(handleScroll, 100));
            window.addEventListener('resize', throttle(handleWindowResize, 250));

        } catch (err) {
            console.error('Error loading PDF:', err);
        }
    }

    function computeFitScale(pageWidth) {
        // calculate desired scale to fit the pagesContainer width
        const padding = 48; // approximate padding used in CSS
        const containerWidth = Math.max(300, pagesContainer.clientWidth - padding);
        return (containerWidth / pageWidth) * 0.95;
    }

    async function renderPage(pageNumberToRender, force = false) {
        const pageWrapper = pagesContainer.querySelector(`.page[data-page-number='${pageNumberToRender}']`);
        if (!pageWrapper) return;
        const canvas = pageWrapper.querySelector('.page-canvas');
        if (!canvas) return;

        // if already rendered at same scale and not forced, skip
        if (canvas.dataset.rendered === 'true' && !force && canvas.dataset.scale == currentScale) return;

        const page = await pdfDoc.getPage(pageNumberToRender);
        const viewport = page.getViewport({ scale: currentScale });

        // set canvas pixel size
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        canvas.style.width = Math.round(viewport.width) + 'px';
        canvas.style.height = Math.round(viewport.height) + 'px';

        pageWrapper.style.width = Math.round(viewport.width) + 'px';

        const ctx = canvas.getContext('2d');
        ctx.save();
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const renderContext = { canvasContext: ctx, viewport };
        await page.render(renderContext).promise;
        ctx.restore();

        canvas.dataset.rendered = 'true';
        canvas.dataset.scale = currentScale;

        // if an annotation overlay exists, resize it to match
        const overlay = pageWrapper.querySelector('.annotation-overlay');
        if (overlay) {
            // copy existing content, resize, redraw scaled
            const tmp = document.createElement('canvas');
            tmp.width = overlay.width || 0;
            tmp.height = overlay.height || 0;
            tmp.getContext('2d').drawImage(overlay, 0, 0);

            overlay.width = canvas.width;
            overlay.height = canvas.height;
            overlay.style.width = canvas.style.width;
            overlay.style.height = canvas.style.height;
            const octx = overlay.getContext('2d');
            octx.clearRect(0, 0, overlay.width, overlay.height);
            // scale previous content to new size
            octx.drawImage(tmp, 0, 0, overlay.width, overlay.height);
        }
    }

    // Zoom controls
    const zoomInBtn = document.getElementById('zoomIn');
    const zoomOutBtn = document.getElementById('zoomOut');
    const fitWidthBtn = document.getElementById('fitWidth');
    const zoomLevelEl = document.getElementById('zoomLevel');

    async function setScale(newScale, rerenderVisible = true) {
        if (!pdfDoc) return;
        currentScale = Math.max(0.25, Math.min(4, newScale));
        fitToWidth = false;
        updateZoomDisplay();
        if (rerenderVisible) {
            const visible = Array.from(pagesContainer.querySelectorAll('.page')).filter(el => {
                const r = el.getBoundingClientRect();
                return r.top < window.innerHeight && r.bottom > 0;
            });
            for (const el of visible) {
                await renderPage(parseInt(el.dataset.pageNumber, 10), true);
            }
        }
    }

    function updateZoomDisplay() {
        if (!zoomLevelEl) return;
        const pct = Math.round((currentScale || 1) * 100);
        zoomLevelEl.textContent = `${pct}%`;
    }

    zoomInBtn && zoomInBtn.addEventListener('click', async () => {
        // increase by 20%
        const newScale = (currentScale || 1) * 1.2;
        await setScale(newScale, true);
    });
    zoomOutBtn && zoomOutBtn.addEventListener('click', async () => {
        const newScale = (currentScale || 1) / 1.2;
        await setScale(newScale, true);
    });
    fitWidthBtn && fitWidthBtn.addEventListener('click', async () => {
        if (!pdfDoc) return;
        fitToWidth = true;
        const p = await pdfDoc.getPage(1);
        const baseW = p.getViewport({ scale: 1 }).width;
        currentScale = computeFitScale(baseW);
        updateZoomDisplay();
        // force re-render of visible pages
        const visible = Array.from(pagesContainer.querySelectorAll('.page')).filter(el => el.getBoundingClientRect().top < window.innerHeight && el.getBoundingClientRect().bottom > 0);
        for (const el of visible) await renderPage(parseInt(el.dataset.pageNumber, 10), true);
    });

    async function renderThumb(pageNumberToRender) {
        const page = await pdfDoc.getPage(pageNumberToRender);
        const thumbScale = 0.18; // small thumbnail scale
        const viewport = page.getViewport({ scale: thumbScale });
        const canvas = document.createElement('canvas');
        canvas.className = 'thumb-canvas';
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');

        const wrapper = document.createElement('div');
        wrapper.className = 'thumb-item';
        wrapper.dataset.page = pageNumberToRender;

        const label = document.createElement('div');
        label.className = 'thumb-label';
        label.textContent = pageNumberToRender;

        wrapper.appendChild(canvas);
        wrapper.appendChild(label);
        thumbsList.appendChild(wrapper);

        wrapper.addEventListener('click', () => scrollToPage(pageNumberToRender, true));

        page.render({ canvasContext: ctx, viewport }).promise.catch(e => console.error(e));
    }

    function scrollToPage(n, smooth = true) {
        const pageEl = pagesContainer.querySelector(`.page[data-page-number='${n}']`);
        if (!pageEl) return;
        pageNumber.value = n;
        if (smooth) pageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
        else pageEl.scrollIntoView({ behavior: 'auto', block: 'start' });
        updatePageInfo(n);
    }

    function updatePageInfo(n) {
        currentPage = n;
        pageInfo.textContent = `Page ${n} of ${numPages}`;
        pageNumber.value = n;
        prevPageBtn.disabled = n <= 1;
        nextPageBtn.disabled = n >= numPages;
    }

    function handleScroll() {
        // find page whose top is closest to pagesContainer top
        const children = Array.from(pagesContainer.querySelectorAll('.page'));
        if (!children.length) return;
        const containerTop = pagesContainer.getBoundingClientRect().top;
        let bestIdx = 0;
        let bestDist = Infinity;
        children.forEach((c, idx) => {
            const r = c.getBoundingClientRect();
            const dist = Math.abs(r.top - containerTop - 8); // small offset
            if (dist < bestDist) {
                bestDist = dist; bestIdx = idx;
            }
        });
        const newPage = parseInt(children[bestIdx].dataset.pageNumber, 10);
        if (newPage !== currentPage) updatePageInfo(newPage);
    }

    function onIntersection(entries) {
        for (const ent of entries) {
            if (ent.isIntersecting) {
                const pageNum = parseInt(ent.target.dataset.pageNumber, 10);
                renderPage(pageNum);
            }
        }
    }

    function handleWindowResize() {
        if (!pdfDoc) return;
        // if fitToWidth, recompute scale and re-render visible pages
        if (fitToWidth) {
            pdfDoc.getPage(1).then(p => {
                const baseW = p.getViewport({ scale: 1 }).width;
                currentScale = computeFitScale(baseW);
                // force re-render of pages in view
                const visible = Array.from(pagesContainer.querySelectorAll('.page')).filter(el => el.getBoundingClientRect().top < window.innerHeight && el.getBoundingClientRect().bottom > 0);
                visible.forEach(el => renderPage(parseInt(el.dataset.pageNumber, 10), true));
            });
        }
    }

    pageNumber.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') goPage.click();
    });
    goPage.addEventListener('click', () => {
        const n = parseInt(pageNumber.value, 10);
        if (!isNaN(n) && n >= 1 && n <= numPages) scrollToPage(n, true);
    });

    prevPageBtn.addEventListener('click', () => {
        if (currentPage > 1) scrollToPage(currentPage - 1, true);
    });
    nextPageBtn.addEventListener('click', () => {
        if (currentPage < numPages) scrollToPage(currentPage + 1, true);
    });

    // Single page mode toggle
    function setSinglePageMode(enabled, pageNumberToShow) {
        singlePageMode = !!enabled;
        const pages = Array.from(pagesContainer.querySelectorAll('.page'));
        if (singlePageMode) {
            pages.forEach(p => {
                if (parseInt(p.dataset.pageNumber, 10) !== pageNumberToShow) p.style.display = 'none';
                else p.style.display = '';
            });
            thumbsPanel && (thumbsPanel.style.display = 'none');
        } else {
            pages.forEach(p => p.style.display = '');
            thumbsPanel && (thumbsPanel.style.display = '');
        }
        // scroll to the visible page
        if (pageNumberToShow) scrollToPage(pageNumberToShow, false);
    }

    singleBtn && singleBtn.addEventListener('click', () => {
        // toggle and show current page (or 1 if none yet)
        const pageToShow = currentPage || 1;
        setSinglePageMode(!singlePageMode, pageToShow);
    });

    // Keyboard shortcuts: S (select), H (highlight), P (pen), C (comment), E (eraser), G (hand), 1 (single page + goto 1)
    window.addEventListener('keydown', (e) => {
        // ignore when typing in inputs or modals
        const tgt = document.activeElement;
        if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.isContentEditable)) return;
        const key = e.key.toLowerCase();
        if (key === 's') triggerTool('select');
        else if (key === 'h') triggerTool('highlight');
        else if (key === 'p') triggerTool('pen');
        else if (key === 'c') triggerTool('comment');
        else if (key === 'e') triggerTool('eraser');
        else if (key === 'v') triggerTool('hand');
        else if (key === '1') {
            // go to page 1 and toggle single page
            if (numPages >= 1) {
                setSinglePageMode(!singlePageMode, 1);
            }
        }
    });

    function triggerTool(toolName) {
        const btn = document.querySelector(`.tool-btn[data-tool="${toolName}"]`);
        if (btn) btn.click();
    }

    // Wire Save and Export buttons
    const saveBtn = document.getElementById('saveBtn');
    const exportBtn = document.getElementById('exportBtn');

    if (saveBtn) {
        // Save should export annotated PDF (user requested Save to save PDF with edits)
        saveBtn.addEventListener('click', () => {
            exportAnnotatedPDF();
        });
    }

    if (exportBtn) {
        exportBtn.addEventListener('click', exportAnnotatedPDF);
    }

    // Load annotations from disk
    const loadAnnBtn = document.getElementById('loadAnnBtn');
    const annInput = document.getElementById('annInput');
    if (loadAnnBtn && annInput) {
        loadAnnBtn.addEventListener('click', () => annInput.click());
        annInput.addEventListener('change', (e) => {
            const f = e.target.files && e.target.files[0];
            if (!f) return;
            const r = new FileReader();
            r.onload = () => {
                try {
                            const obj = JSON.parse(r.result);
                            // support legacy flat format (page->dataURL) or { annotations: {}, comments: {} }
                            const annsObj = obj.annotations ? obj.annotations : obj;
                            const commObj = obj.comments ? obj.comments : {};
                            // populate annotations
                            if (window._pdfAnnotations) {
                                const amap = new Map();
                                Object.keys(annsObj || {}).forEach(k => amap.set(k, annsObj[k]));
                                // set into module store
                                if (window._pdfAnnotations.setAll) window._pdfAnnotations.setAll(amap);
                                // draw overlays now where available
                                amap.forEach((dataUrl, pnum) => {
                                    const pageEl = pagesContainer.querySelector(`.page[data-page-number='${pnum}']`);
                                    if (pageEl) {
                                        const overlay = pageEl.querySelector('.annotation-overlay');
                                        if (overlay) {
                                            const img = new Image();
                                            img.onload = () => {
                                                const ctx = overlay.getContext('2d');
                                                ctx.clearRect(0, 0, overlay.width, overlay.height);
                                                ctx.drawImage(img, 0, 0, overlay.width, overlay.height);
                                            };
                                            img.src = dataUrl;
                                        } else {
                                            if (!window._pendingAnnotationRestore) window._pendingAnnotationRestore = {};
                                            window._pendingAnnotationRestore[String(pnum)] = dataUrl;
                                        }
                                    }
                                });
                            }
                            // populate comments
                            if (window._pdfComments && commObj) {
                                const cmap = new Map();
                                Object.keys(commObj).forEach(k => cmap.set(k, commObj[k]));
                                // set comments into module store if supported
                                if (window._pdfComments && window._pdfComments.getAll) {
                                    // we cannot directly set internal map, but overlays will draw existing comments if comments map is accessible
                                    // some modules may expose setAll; try to set anyway
                                    if (window._pdfComments.setAll) window._pdfComments.setAll(cmap);
                                }
                                // draw comment markers into overlays when present
                                cmap.forEach((list, pnum) => {
                                    const pageEl = pagesContainer.querySelector(`.page[data-page-number='${pnum}']`);
                                    if (pageEl) {
                                        const overlay = pageEl.querySelector('.annotation-overlay');
                                        if (overlay) {
                                            const ctx = overlay.getContext('2d');
                                            list.forEach(cmt => {
                                                ctx.save(); ctx.fillStyle = '#ff6b6b'; ctx.beginPath(); ctx.arc(cmt.x, cmt.y, Math.max(6, 3), 0, Math.PI * 2); ctx.fill(); ctx.restore();
                                            });
                                            // persist overlay image
                                            const dataUrl = overlay.toDataURL('image/png');
                                            if (window._pdfAnnotations && window._pdfAnnotations.getAll) {
                                                const store = window._pdfAnnotations.getAll(); store.set(String(pnum), dataUrl); if (window._pdfAnnotations.setAll) window._pdfAnnotations.setAll(store);
                                            }
                                        } else {
                                            // store pending comments so annotation module can pick them up when overlay attaches
                                            if (!window._pendingCommentsRestore) window._pendingCommentsRestore = {};
                                            window._pendingCommentsRestore[String(pnum)] = list;
                                        }
                                    }
                                });
                            }
                } catch (e) {
                    console.error('invalid annotations file', e);
                }
            };
            r.readAsText(f);
        });
    }

    async function exportAnnotatedPDF() {
        if (!pdfDoc) return alert('No PDF loaded');
        const jspdfLib = window.jspdf || window;
        const jsPDF = jspdfLib && jspdfLib.jsPDF ? jspdfLib.jsPDF : jspdfLib.jsPDF || jspdfLib;
        if (!jsPDF) return alert('jsPDF library not found.');

        const pages = Array.from(pagesContainer.querySelectorAll('.page'));
        if (!pages.length) return alert('No pages to export');

        // create pdf with first page size, then add subsequent pages
        let pdf = null;
        for (let i = 0; i < pages.length; i++) {
            const p = pages[i];
            const pageCanvas = p.querySelector('canvas');
            const overlay = p.querySelector('.annotation-overlay');
            const w = pageCanvas.width;
            const h = pageCanvas.height;

            const outCanvas = document.createElement('canvas');
            outCanvas.width = w;
            outCanvas.height = h;
            const ctx = outCanvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, w, h);
            ctx.drawImage(pageCanvas, 0, 0);
            if (overlay) ctx.drawImage(overlay, 0, 0);

            const dataUrl = outCanvas.toDataURL('image/png');

            if (i === 0) {
                pdf = new jsPDF({ unit: 'px', format: [w, h] });
            } else {
                pdf.addPage([w, h], 'portrait');
            }
            pdf.setPage(i + 1);
            pdf.addImage(dataUrl, 'PNG', 0, 0, w, h);
        }

        if (pdf) {
            try {
                // set metadata
                const title = pdfFilename || 'annotated.pdf';
                pdf.setProperties && pdf.setProperties({ title, author: 'PDF Annotator' });
            } catch (e) {
                // ignore
            }
            pdf.save('annotated.pdf');
        }
    }

    // simple throttle
    function throttle(fn, wait) {
        let last = 0;
        return function (...args) {
            const now = Date.now();
            if (now - last >= wait) {
                last = now;
                fn.apply(this, args);
            }
        };
    }

})();
