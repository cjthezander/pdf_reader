// Per-page annotation overlays
// Attaches an overlay canvas to each rendered .page element and enables basic drawing tools

(function () {
    const TOOL_PEN = 'pen';
    const TOOL_ERASER = 'eraser';
    const TOOL_HIGHLIGHT = 'highlight';
    const TOOL_SELECT = 'select';
    const TOOL_HAND = 'hand';
    const TOOL_COMMENT = 'comment';

    // initialize state from UI if present
    let currentTool = (document.querySelector('.tool-btn.active') || {}).dataset?.tool || TOOL_PEN;
    let currentColor = (document.querySelector('.color-btn.active') || {}).dataset?.color || '#FFD700';
    const strokeInput = document.getElementById('strokeWidth');
    const opacityInput = document.getElementById('opacitySlider');

    // per-tool settings: width (px), opacity (0-1), and color
    const perToolSettings = {
        pen: { width: strokeInput ? parseInt(strokeInput.value, 10) || 3 : 3, opacity: opacityInput ? (parseInt(opacityInput.value, 10) || 40) / 100 : 0.8, color: currentColor },
        highlight: { width: 9, opacity: 0.25, color: currentColor },
        eraser: { width: 16, opacity: 1, color: '#000000' },
        select: { width: 1, opacity: 1, color: '#000000' },
        hand: { width: 1, opacity: 1, color: '#000000' },
        comment: { width: 6, opacity: 1, color: '#ff6b6b' }
    };

    // current effective stroke/opacity used by drawing
    let currentWidth = perToolSettings[currentTool]?.width || 3;
    let currentOpacity = perToolSettings[currentTool]?.opacity || 0.8;

    const pagesContainer = document.getElementById('pagesContainer');
    const viewerArea = document.querySelector('.viewer-area') || pagesContainer; // element with actual scroll
    const toolButtons = Array.from(document.querySelectorAll('.tool-btn'));
    const colorButtons = Array.from(document.querySelectorAll('.color-btn'));
    // strokeInput and opacityInput already declared above and used to initialize state

    // Keep annotation bitmaps per page (dataURL) so they persist in the DOM
    const annotations = new Map();
    // Keep comment markers and text per page
    const comments = new Map();

    // Modal elements for comments
    const commentModal = document.getElementById('commentModal');
    const commentText = document.getElementById('commentText');
    const saveCommentBtn = document.getElementById('saveComment');
    const cancelCommentBtn = document.getElementById('cancelComment');

    // state for pending comment placement
    let pendingComment = null; // { page, x, y }

    // Panning state
    let panning = false;
    let panStart = null;
    let panScrollStart = null;

    // Wire control UI
    toolButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            toolButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            currentTool = btn.dataset.tool || TOOL_PEN;
            // when switching tools, apply that tool's stroke/opacity to the UI controls
            applyToolSettings(currentTool);
            updateCursorForTool();
        });
    });

    function applyToolSettings(tool) {
        const s = perToolSettings[tool] || { width: 3, opacity: 0.8 };
        currentWidth = s.width;
        currentOpacity = s.opacity;
        currentColor = s.color || currentColor;
        if (strokeInput) strokeInput.value = currentWidth;
        const strokeVal = document.getElementById('strokeValue'); if (strokeVal) strokeVal.textContent = `${currentWidth}px`;
        if (opacityInput) opacityInput.value = Math.round((currentOpacity || 0) * 100);
        const opVal = document.getElementById('opacityValue'); if (opVal) opVal.textContent = `${Math.round((currentOpacity || 0) * 100)}%`;
        // update active color button to match tool color
        if (currentColor) {
            const btn = document.querySelector(`.color-btn[data-color="${currentColor}"]`);
            if (btn) {
                document.querySelectorAll('.color-btn').forEach(b => b.classList.remove('active'));
                btn.classList.add('active');
            }
        }
    }

    colorButtons.forEach(btn => {
        btn.addEventListener('click', () => {
            colorButtons.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            const chosen = btn.dataset.color || '#000000';
            // store per-tool color
            if (!perToolSettings[currentTool]) perToolSettings[currentTool] = {};
            perToolSettings[currentTool].color = chosen;
            currentColor = chosen;
        });
    });

    if (strokeInput) {
        strokeInput.addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10) || 1;
            // assign to current tool settings
            if (!perToolSettings[currentTool]) perToolSettings[currentTool] = {};
            perToolSettings[currentTool].width = v;
            currentWidth = v;
            const valDisplay = document.getElementById('strokeValue');
            if (valDisplay) valDisplay.textContent = `${currentWidth}px`;
        });
    }

    if (opacityInput) {
        opacityInput.addEventListener('input', (e) => {
            const v = parseInt(e.target.value, 10) || 0;
            const o = v / 100;
            if (!perToolSettings[currentTool]) perToolSettings[currentTool] = {};
            perToolSettings[currentTool].opacity = o;
            currentOpacity = o;
            const valDisplay = document.getElementById('opacityValue');
            if (valDisplay) valDisplay.textContent = `${v}%`;
        });
    }

    function updateCursorForTool() {
        const cursors = pagesContainer.querySelectorAll('.annotation-overlay');
        cursors.forEach(c => {
            if (currentTool === TOOL_PEN) c.style.cursor = 'crosshair';
            else if (currentTool === TOOL_HIGHLIGHT) c.style.cursor = 'crosshair';
            else if (currentTool === TOOL_ERASER) c.style.cursor = 'cell';
            else if (currentTool === TOOL_SELECT) c.style.cursor = 'default';
            else if (currentTool === TOOL_HAND) c.style.cursor = 'grab';
            else if (currentTool === TOOL_COMMENT) c.style.cursor = 'pointer';
            else c.style.cursor = 'crosshair';
        });
    }

    // Observe pages being added and attach overlays
    const observer = new MutationObserver(mutations => {
        for (const m of mutations) {
            for (const node of m.addedNodes) {
                if (node.nodeType === 1 && node.classList.contains('page')) {
                    attachOverlay(node);
                }
            }
        }
    });
    if (pagesContainer) observer.observe(pagesContainer, { childList: true });

    // Attach overlay to existing pages (if any)
    const existing = pagesContainer ? pagesContainer.querySelectorAll('.page') : [];
    existing.forEach(p => attachOverlay(p));

    function attachOverlay(pageEl) {
        // prevent double attach
        if (pageEl.querySelector('.annotation-overlay')) return;

        const canvas = document.createElement('canvas');
        canvas.className = 'annotation-overlay';
        canvas.style.position = 'absolute';
        canvas.style.left = '0';
        canvas.style.top = '0';
        canvas.style.zIndex = 10;
        canvas.style.pointerEvents = 'auto';

        // page content canvas is first child; we size overlay to match
        const contentCanvas = pageEl.querySelector('.page-canvas');
        if (!contentCanvas) return;

        // wrap page element to relative so absolute overlay positions correctly
        pageEl.style.position = 'relative';
        // size overlay
        canvas.width = contentCanvas.width || 0;
        canvas.height = contentCanvas.height || 0;
        canvas.style.width = (contentCanvas.style.width || contentCanvas.width + 'px');
        canvas.style.height = (contentCanvas.style.height || contentCanvas.height + 'px');

        pageEl.appendChild(canvas);

        const ctx = canvas.getContext('2d');
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';

        // allow clicking comment markers to view them
        canvas.addEventListener('pointerdown', (e) => {
            // if user is in comment-creation mode we handle elsewhere
            if (currentTool === TOOL_COMMENT) return;
            // only allow selecting/viewing comments when in Select tool
            if (currentTool !== TOOL_SELECT) return;
            // compute point and check for nearby comments
            const pt = getPoint(e, canvas);
            const list = comments.get(pnum) || (window._pendingCommentsRestore && window._pendingCommentsRestore[pnum]) || [];
            if (list && list.length) {
                for (const cmt of list) {
                    const dx = pt.x - cmt.x;
                    const dy = pt.y - cmt.y;
                    const dist2 = dx * dx + dy * dy;
                    const r = Math.max(6, (currentWidth || 3));
                    if (dist2 <= (r + 6) * (r + 6)) {
                        // show comment text in modal (read-only)
                        showCommentReadOnly(cmt);
                        e.stopPropagation();
                        return;
                    }
                }
            }
        });

        // restore existing annotation for this page if present
        const pnum = pageEl.dataset.pageNumber;
        if (annotations.has(pnum)) {
            const img = new Image();
            img.onload = () => ctx.drawImage(img, 0, 0);
            img.src = annotations.get(pnum);
        } else if (window._pendingAnnotationRestore && window._pendingAnnotationRestore[pnum]) {
            const img = new Image();
            img.onload = () => ctx.drawImage(img, 0, 0);
            img.src = window._pendingAnnotationRestore[pnum];
            // move into annotations map
            annotations.set(pnum, window._pendingAnnotationRestore[pnum]);
            delete window._pendingAnnotationRestore[pnum];
        }

        // draw any comment markers for this page (from internal comments map)
        if (comments.has(pnum)) {
            const list = comments.get(pnum);
            list.forEach(cmt => {
                ctx.save();
                ctx.fillStyle = '#ff6b6b';
                const r = Math.max(6, (currentWidth || 3));
                ctx.beginPath();
                ctx.arc(cmt.x, cmt.y, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.restore();
            });
        }
        // or any pending comments loaded before an overlay attached
        if (window._pendingCommentsRestore && window._pendingCommentsRestore[pnum]) {
            const list = window._pendingCommentsRestore[pnum];
            list.forEach(cmt => {
                ctx.save(); ctx.fillStyle = '#ff6b6b'; const r = Math.max(6, (currentWidth || 3)); ctx.beginPath(); ctx.arc(cmt.x, cmt.y, r, 0, Math.PI * 2); ctx.fill(); ctx.restore();
            });
            // merge into comments map
            if (!comments.has(pnum)) comments.set(pnum, []);
            comments.get(pnum).push(...window._pendingCommentsRestore[pnum]);
            delete window._pendingCommentsRestore[pnum];
        }

        // pointer drawing state
        let drawing = false;
        let last = null;

        // Pointer handlers implement different tool behaviors
        canvas.addEventListener('pointerdown', (e) => {
            e.preventDefault();
            const pt = getPoint(e, canvas);
            if (currentTool === TOOL_HAND) {
                // start panning the viewer area
                startPan(e);
                return;
            }
            if (currentTool === TOOL_COMMENT) {
                openCommentModal(pnum, pt.x, pt.y);
                return;
            }

            // Only start drawing for actual drawing tools (pen, highlight, eraser)
            if (![TOOL_PEN, TOOL_HIGHLIGHT, TOOL_ERASER].includes(currentTool)) {
                // For tools like 'select' we do not begin a stroke here
                return;
            }

            // drawing tools
            canvas.setPointerCapture(e.pointerId);
            drawing = true;
            last = pt;
        });
        canvas.addEventListener('pointermove', (e) => {
            if (!drawing) return;
            const pt = getPoint(e, canvas);
            drawLine(ctx, last, pt);
            last = pt;
        });
        function endStroke(e) {
            if (!drawing) return;
            drawing = false;
            canvas.releasePointerCapture && canvas.releasePointerCapture(e && e.pointerId);
            // save annotation bitmap for this page
            const dataUrl = canvas.toDataURL('image/png');
            annotations.set(pnum, dataUrl);
        }
        canvas.addEventListener('pointerup', endStroke);
        canvas.addEventListener('pointercancel', endStroke);
        canvas.addEventListener('pointerleave', endStroke);

        // make overlay responsive if page canvas size changes (e.g., on resize)
        const resizeObserver = new ResizeObserver(entries => {
            for (const ent of entries) {
                // match the underlying canvas pixel size
                const w = contentCanvas.width;
                const h = contentCanvas.height;
                // preserve drawing by copying to temporary canvas
                const tmp = document.createElement('canvas');
                tmp.width = canvas.width;
                tmp.height = canvas.height;
                tmp.getContext('2d').drawImage(canvas, 0, 0);

                canvas.width = w;
                canvas.height = h;
                canvas.style.width = w + 'px';
                canvas.style.height = h + 'px';

                // redraw previous content scaled to new size
                ctx.clearRect(0, 0, w, h);
                ctx.drawImage(tmp, 0, 0, w, h);
            }
        });
        resizeObserver.observe(contentCanvas);

        // update cursor style for this overlay according to current tool
        updateCursorForTool();

    }

    function getPoint(ev, canvas) {
        const rect = canvas.getBoundingClientRect();
        const x = (ev.clientX - rect.left) * (canvas.width / rect.width);
        const y = (ev.clientY - rect.top) * (canvas.height / rect.height);
        return { x, y };
    }

    // Panning helpers (select/hand tool)
    function startPan(ev) {
        // start panning using the canvas that received the pointerdown
        const targetCanvas = ev.currentTarget || ev.target;
        try { targetCanvas.setPointerCapture && targetCanvas.setPointerCapture(ev.pointerId); } catch (e) {}
        panning = true;
        panStart = { x: ev.clientX, y: ev.clientY, pointerId: ev.pointerId, canvas: targetCanvas };
        panScrollStart = { left: viewerArea.scrollLeft, top: viewerArea.scrollTop };
        // listen on the canvas for move/up so it captures correctly
        targetCanvas.addEventListener('pointermove', panMove);
        targetCanvas.addEventListener('pointerup', endPan, { once: true });
        targetCanvas.addEventListener('pointercancel', endPan, { once: true });
        viewerArea.style.cursor = 'grabbing';
    }

    function panMove(ev) {
        if (!panning) return;
        const dx = ev.clientX - panStart.x;
        const dy = ev.clientY - panStart.y;
        viewerArea.scrollLeft = panScrollStart.left - dx;
        viewerArea.scrollTop = panScrollStart.top - dy;
    }

    function endPan(ev) {
        panning = false;
        if (viewerArea) viewerArea.style.cursor = '';
        const canvas = panStart && panStart.canvas;
        if (canvas) {
            try { canvas.releasePointerCapture && canvas.releasePointerCapture(panStart.pointerId); } catch (e) {}
            canvas.removeEventListener('pointermove', panMove);
            // pointerup listener was added with { once: true } so it will auto-remove; ensure cleanup anyway
            canvas.removeEventListener('pointerup', endPan);
            canvas.removeEventListener('pointercancel', endPan);
        }
        panStart = null;
        panScrollStart = null;
    }

    // Comment modal handling
    function openCommentModal(page, x, y) {
        if (!commentModal || !commentText) return;
        pendingComment = { page: String(page), x: x, y: y };
        commentText.value = '';
        // show modal for adding comment (editable)
        if (saveCommentBtn) saveCommentBtn.style.display = '';
        if (commentText) commentText.readOnly = false;
        commentModal.classList.add('active');
        // ensure cancel's label is 'Cancel' when adding
        if (cancelCommentBtn) cancelCommentBtn.textContent = 'Cancel';
        commentText.focus();
    }

    if (saveCommentBtn) {
        saveCommentBtn.addEventListener('click', () => {
            if (!pendingComment) return;
            const text = (commentText.value || '').trim();
            const pnum = pendingComment.page;
            // draw a small marker on the overlay and store comment metadata
            const pageEl = pagesContainer.querySelector(`.page[data-page-number='${pnum}']`);
            if (pageEl) {
                const overlay = pageEl.querySelector('.annotation-overlay');
                if (overlay) {
                    const ctx = overlay.getContext('2d');
                    const r = Math.max(6, (currentWidth || 3));
                    ctx.save();
                    ctx.fillStyle = '#ff6b6b';
                    ctx.beginPath();
                    ctx.arc(pendingComment.x, pendingComment.y, r, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.restore();
                    // save overlay
                    const dataUrl = overlay.toDataURL('image/png');
                    annotations.set(pnum, dataUrl);
                }
            }

            // store comment text metadata
            if (!comments.has(pnum)) comments.set(pnum, []);
            comments.get(pnum).push({ x: pendingComment.x, y: pendingComment.y, text });

            pendingComment = null;
            commentModal.classList.remove('active');
        });
    }

    if (cancelCommentBtn) {
        cancelCommentBtn.addEventListener('click', () => {
            pendingComment = null;
            if (commentModal) commentModal.classList.remove('active');
            // restore save button and editable state
            if (saveCommentBtn) saveCommentBtn.style.display = '';
            if (commentText) commentText.readOnly = false;
            if (cancelCommentBtn) cancelCommentBtn.textContent = 'Cancel';
        });
    }

    function showCommentReadOnly(cmt) {
        if (!commentModal || !commentText) {
            alert(cmt.text || 'Comment');
            return;
        }
        // populate modal, hide save, make readonly
        commentText.value = cmt.text || '';
        commentText.readOnly = true;
        if (saveCommentBtn) saveCommentBtn.style.display = 'none';
        if (cancelCommentBtn) cancelCommentBtn.textContent = 'Close';
        commentModal.classList.add('active');
    }

    function drawLine(ctx, a, b) {
        if (!a || !b) return;
        ctx.save();
        if (currentTool === TOOL_ERASER) {
            ctx.globalCompositeOperation = 'destination-out';
            ctx.strokeStyle = 'rgba(0,0,0,1)';
            ctx.lineWidth = currentWidth * 2;
            ctx.globalAlpha = 1;
        } else if (currentTool === TOOL_HIGHLIGHT) {
            // highlight: wider stroke, lower alpha, and use multiply blend for nicer overlay
            ctx.globalCompositeOperation = 'multiply';
            ctx.strokeStyle = currentColor;
            ctx.lineWidth = Math.max(10, currentWidth * 2);
            // highlight should be visibly translucent regardless; scale opacity
            ctx.globalAlpha = Math.max(0.12, (currentOpacity || 0.4) * 0.6);
        } else {
            // pen
            ctx.globalCompositeOperation = 'source-over';
            ctx.strokeStyle = currentColor;
            ctx.lineWidth = Math.max(1, currentWidth);
            // pen uses the opacity slider directly (default ~0.4) but prefer a higher default
            ctx.globalAlpha = (typeof currentOpacity === 'number') ? currentOpacity : 1;
        }
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
        ctx.restore();
    }

    // Expose a simple API to export annotations per page (returns Map of page->dataURL)
    window._pdfAnnotations = {
        getAll: () => new Map(annotations),
        getForPage: (n) => annotations.get(String(n)),
        clearPage: (n) => { annotations.delete(String(n)); },
        setAll: (map) => {
            annotations.clear();
            for (const [k, v] of map) annotations.set(String(k), v);
        }
    };

    // Expose comments API
    window._pdfComments = {
        getAll: () => new Map(comments),
        getForPage: (n) => comments.get(String(n)) || [],
        clearPage: (n) => { comments.delete(String(n)); }
    };

    // optional setAll to support importing
    window._pdfComments.setAll = (map) => {
        comments.clear();
        for (const [k, v] of map) comments.set(String(k), v);
    };

})();
