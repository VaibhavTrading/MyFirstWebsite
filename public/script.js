/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

if (typeof pdfjsLib !== 'undefined' && pdfjsLib && pdfjsLib.GlobalWorkerOptions) {
    pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
}

let imageArray = []; 
let bucketPairs = []; 
let activeBucketIdx = -1; 
let activeIndex = -1; 
let activeHandle = null; 
let currentMode = 'DOC';
let docStudioActiveSubTool = 'scanner';
let cvReady = false; 
let liveTransformFrame = null; 
let transformTimer = null;
let shadowRemovalActive = false;
let docPrintState = { x: 0, y: 0, scale: 1, dragging: false, startX: 0, startY: 0, baseX: 0, baseY: 0 };
let filterMode = 'GRAYSCALE'; 
let idLeftCanvas = null; 
let idRightCanvas = null; 
let activeSlot = null; // 'left' (Slot 1 / Top) or 'right' (Slot 2 / Bottom) or null
let idSlotGeometry = { slot1: null, slot2: null }; // Cached coordinates of slots on canvas-dst
let tempCurrentCroppedCanvas = null;
function isValidCornerQuad(c) {
    if (!c || !c.tl || !c.tr || !c.br || !c.bl) return false;
    const pts = [c.tl, c.tr, c.br, c.bl];
    for (let i = 0; i < 4; i++) {
        if (!isFinite(pts[i].x) || !isFinite(pts[i].y)) return false;
    }
    const topW = Math.hypot(c.tr.x - c.tl.x, c.tr.y - c.tl.y);
    const botW = Math.hypot(c.br.x - c.bl.x, c.br.y - c.bl.y);
    const leftH = Math.hypot(c.bl.x - c.tl.x, c.bl.y - c.tl.y);
    const rightH = Math.hypot(c.br.x - c.tr.x, c.br.y - c.tr.y);
    if ((topW <= 12 && botW <= 12) || (leftH <= 12 && rightH <= 12)) return false;

    // Ensure quad is strictly convex and non-degenerate (no crossed edges / colinear points)
    let sign = 0;
    let area2 = 0;
    for (let i = 0; i < 4; i++) {
        const p0 = pts[i];
        const p1 = pts[(i + 1) % 4];
        const p2 = pts[(i + 2) % 4];
        const cross = (p1.x - p0.x) * (p2.y - p1.y) - (p1.y - p0.y) * (p2.x - p1.x);
        if (Math.abs(cross) < 1e-3) return false;
        const curSign = cross > 0 ? 1 : -1;
        if (sign === 0) sign = curSign;
        else if (sign !== curSign) return false;
        area2 += p0.x * p1.y - p1.x * p0.y;
    }
    return Math.abs(area2) * 0.5 >= 100;
}

function showStudioNotice(message, type = 'info') {
    if (typeof document === 'undefined' || !document.body) return;
    let el = document.getElementById('svt-studio-toast');
    if (!el) {
        el = document.createElement('div');
        el.id = 'svt-studio-toast';
        el.setAttribute('role', 'status');
        el.style.cssText = 'position:fixed;bottom:20px;right:20px;z-index:10050;max-width:min(380px,calc(100vw - 32px));padding:11px 16px;border-radius:10px;font-size:13px;font-weight:600;box-shadow:0 10px 28px rgba(15,23,42,0.18);transition:opacity 0.2s ease,transform 0.2s ease;pointer-events:auto;';
        document.body.appendChild(el);
    }
    if (type === 'err' || type === 'error') {
        el.style.background = '#991b1b';
        el.style.color = '#ffffff';
        el.style.border = '1px solid #fecaca';
    } else if (type === 'ok' || type === 'success') {
        el.style.background = '#065f46';
        el.style.color = '#ffffff';
        el.style.border = '1px solid #a7f3d0';
    } else {
        el.style.background = '#1e293b';
        el.style.color = '#ffffff';
        el.style.border = '1px solid #475569';
    }
    el.textContent = String(message || '');
    el.style.opacity = '1';
    el.style.transform = 'translateY(0)';
    el.style.display = 'block';
    clearTimeout(el._hideTimer);
    el._hideTimer = setTimeout(() => {
        el.style.opacity = '0';
        setTimeout(() => { if (el.style.opacity === '0') el.style.display = 'none'; }, 220);
    }, 3800);
}
window.showStudioNotice = showStudioNotice;

function promptStudioTextDialog(title, subtitle, defaultValue = '', isPassword = false) {
    return new Promise((resolve) => {
        if (typeof document === 'undefined' || !document.body) {
            resolve(null);
            return;
        }
        const existing = document.getElementById('svt-inline-prompt-modal');
        if (existing && existing.parentNode) existing.parentNode.removeChild(existing);

        const backdrop = document.createElement('div');
        backdrop.id = 'svt-inline-prompt-modal';
        backdrop.style.cssText = 'position:fixed;inset:0;z-index:10060;background:rgba(15,23,42,0.52);display:flex;align-items:center;justify-content:center;padding:16px;';

        const card = document.createElement('div');
        card.style.cssText = 'width:100%;max-width:400px;background:#ffffff;border-radius:12px;padding:18px 20px;box-shadow:0 20px 50px rgba(15,23,42,0.28);border:1px solid #e2e8f0;';

        const h = document.createElement('h3');
        h.style.cssText = 'margin:0 0 6px 0;font-size:15px;font-weight:800;color:#0f172a;';
        h.textContent = title || 'Input Required';

        const p = document.createElement('p');
        p.style.cssText = 'margin:0 0 12px 0;font-size:12.5px;color:#475569;line-height:1.45;white-space:pre-line;';
        p.textContent = subtitle || '';

        const inp = document.createElement('input');
        inp.type = isPassword ? 'password' : 'text';
        inp.value = defaultValue || '';
        inp.autocomplete = 'off';
        inp.style.cssText = 'width:100%;box-sizing:border-box;padding:9px 11px;border-radius:8px;border:1px solid #cbd5e1;font-size:13.5px;margin-bottom:14px;outline:none;';

        const actions = document.createElement('div');
        actions.style.cssText = 'display:flex;justify-content:flex-end;gap:8px;';

        const cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.textContent = 'Cancel';
        cancelBtn.style.cssText = 'padding:7px 14px;border-radius:7px;border:1px solid #cbd5e1;background:#f8fafc;color:#334155;font-size:12.5px;font-weight:600;cursor:pointer;';

        const okBtn = document.createElement('button');
        okBtn.type = 'button';
        okBtn.textContent = 'Continue';
        okBtn.style.cssText = 'padding:7px 14px;border-radius:7px;border:none;background:#4338ca;color:#ffffff;font-size:12.5px;font-weight:700;cursor:pointer;';

        let settled = false;
        const finish = (val) => {
            if (settled) return;
            settled = true;
            if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
            resolve(val);
        };

        cancelBtn.onclick = () => finish(null);
        okBtn.onclick = () => finish(inp.value);
        inp.onkeydown = (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(inp.value); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(null); }
        };
        backdrop.onclick = (e) => {
            if (e.target === backdrop) finish(null);
        };

        actions.appendChild(cancelBtn);
        actions.appendChild(okBtn);
        card.appendChild(h);
        if (subtitle) card.appendChild(p);
        card.appendChild(inp);
        card.appendChild(actions);
        backdrop.appendChild(card);
        document.body.appendChild(backdrop);
        setTimeout(() => { try { inp.focus(); inp.select(); } catch (_) {} }, 20);
    });
}
window.promptStudioTextDialog = promptStudioTextDialog;
let corners = { tl: {x:0, y:0}, tr: {x:100, y:0}, br: {x:100, y:100}, bl: {x:0, y:100} };
let zoomSrc = 1.0, panSrc = { x: 0, y: 0 };
let zoomDst = 1.0, panDst = { x: 0, y: 0 };

function updateContainerTransform(type) {
    let container = document.getElementById(type === 'src' ? 'container-src' : (currentMode === 'ID' ? 'container-id-dst' : 'container-dst'));
    let zoom = type === 'src' ? zoomSrc : zoomDst;
    let pan = type === 'src' ? panSrc : panDst;
    if (container) {
        let vp = document.getElementById(`viewport-${type}`);
        if (vp) {
            let vw = vp.clientWidth || 500;
            let vh = vp.clientHeight || 500;
            let cw = container.offsetWidth || 400;
            let ch = container.offsetHeight || 400;
            let effW = cw * zoom;
            let effH = ch * zoom;
            let maxPanX = Math.max(0, (effW + vw) / 2 - 80);
            let maxPanY = Math.max(0, (effH + vh) / 2 - 80);
            pan.x = Math.max(-maxPanX, Math.min(maxPanX, pan.x));
            pan.y = Math.max(-maxPanY, Math.min(maxPanY, pan.y));
        }
        container.style.transform = `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`;
        container.style.transformOrigin = 'center center';
    }
}

function initViewportPanAndZoom() {
    ['src', 'dst'].forEach(type => {
        let vp = document.getElementById(`viewport-${type}`);
        let container = document.getElementById(`container-${type}`);
        if (!vp || !container) return;

        let isPanning = false;
        let startX = 0, startY = 0;
        let basePanX = 0, basePanY = 0;

        vp.addEventListener('wheel', function(e) {
            if (type === 'src' && (!imageArray || imageArray.length === 0)) return;
            if (type === 'dst') {
                const cd = document.getElementById('canvas-dst');
                const cid = document.getElementById('canvas-id-dst');
                const hasDst = (currentMode === 'ID') ? (cid && cid.style.display !== 'none') : (cd && cd.style.display !== 'none');
                if (!hasDst) return;
            }
            e.preventDefault();
            const normDelta = Math.max(-180, Math.min(180, e.deltaY));
            const factor = Math.exp(-normDelta * 0.0015);
            if (type === 'src') {
                zoomSrc = Math.max(0.2, Math.min(10.0, zoomSrc * factor));
                updateContainerTransform('src');
                let badge = document.getElementById('badge-src-dim');
                if (badge) badge.innerText = `Zoom: ${Math.round(zoomSrc * 100)}%`;
            } else {
                zoomDst = Math.max(0.2, Math.min(10.0, zoomDst * factor));
                updateContainerTransform('dst');
                let badge = document.getElementById('badge-dst-dim');
                if (badge) badge.innerText = `Zoom: ${Math.round(zoomDst * 100)}%`;
            }
        }, { passive: false });

        vp.addEventListener('mousedown', function(e) {
            if (e.button !== 0 || activeHandle) return;
            if (e.target && (e.target.classList.contains('corner-handle') || (e.target.closest && e.target.closest('.corner-handle')))) return;
            if (type === 'src' && imageArray.length === 0) return;
            isPanning = true;
            startX = e.clientX;
            startY = e.clientY;
            basePanX = (type === 'src' ? panSrc.x : panDst.x);
            basePanY = (type === 'src' ? panSrc.y : panDst.y);
            vp.classList.add('panning');
            e.preventDefault();
        });

        window.addEventListener('mousemove', function(e) {
            if (!isPanning) return;
            if (typeof e.buttons === 'number' && e.buttons === 0) {
                isPanning = false;
                vp.classList.remove('panning');
                return;
            }
            let dx = e.clientX - startX;
            let dy = e.clientY - startY;
            if (type === 'src') {
                panSrc.x = basePanX + dx;
                panSrc.y = basePanY + dy;
                updateContainerTransform('src');
            } else {
                panDst.x = basePanX + dx;
                panDst.y = basePanY + dy;
                updateContainerTransform('dst');
            }
        });

        const stopPan = function() {
            if (isPanning) {
                isPanning = false;
                vp.classList.remove('panning');
            }
        };
        window.addEventListener('mouseup', stopPan);
        window.addEventListener('blur', stopPan);

        vp.addEventListener('touchstart', function(e) {
            if (activeHandle) return;
            if (e.target && (e.target.classList.contains('corner-handle') || (e.target.closest && e.target.closest('.corner-handle')))) return;
            if (e.touches.length === 1) {
                isPanning = true;
                startX = e.touches[0].clientX;
                startY = e.touches[0].clientY;
                basePanX = (type === 'src' ? panSrc.x : panDst.x);
                basePanY = (type === 'src' ? panSrc.y : panDst.y);
            }
        }, { passive: true });

        window.addEventListener('touchmove', function(e) {
            if (!isPanning || e.touches.length !== 1) return;
            let dx = e.touches[0].clientX - startX;
            let dy = e.touches[0].clientY - startY;
            if (type === 'src') {
                panSrc.x = basePanX + dx;
                panSrc.y = basePanY + dy;
                updateContainerTransform('src');
            } else {
                panDst.x = basePanX + dx;
                panDst.y = basePanY + dy;
                updateContainerTransform('dst');
            }
        }, { passive: true });

        window.addEventListener('touchend', stopPan);
        window.addEventListener('touchcancel', stopPan);
    });

    // ID Card Studio: Click on canvas-id-dst to select/highlight a specific slot
    let canvasIdDst = document.getElementById('canvas-id-dst');
    if (canvasIdDst) {
        canvasIdDst.addEventListener('click', function(e) {
            if (currentMode !== 'ID') return;
            let rect = canvasIdDst.getBoundingClientRect();
            let scaleX = canvasIdDst.width / rect.width;
            let scaleY = canvasIdDst.height / rect.height;
            let clickX = (e.clientX - rect.left) * scaleX;
            let clickY = (e.clientY - rect.top) * scaleY;

            if (idSlotGeometry.slot1 && clickY >= idSlotGeometry.slot1.y && clickY <= idSlotGeometry.slot1.y + idSlotGeometry.slot1.h) {
                activeSlot = 'left';
                drawIDPreviewComposite();
            } else if (idSlotGeometry.slot2 && clickY >= idSlotGeometry.slot2.y && clickY <= idSlotGeometry.slot2.y + idSlotGeometry.slot2.h) {
                activeSlot = 'right';
                drawIDPreviewComposite();
            }
        });
    }
}

function onDomReady(fn) {
    if (typeof document !== 'undefined' && document.readyState !== 'loading') {
        fn();
    } else if (typeof window !== 'undefined') {
        window.addEventListener('DOMContentLoaded', fn);
    }
}

onDomReady(initViewportPanAndZoom);

let cvPollTimer = null;
let cvTimedOut = false;
let cvWaitingCallbacks = [];

function isOpenCvAvailable() {
    return true;
}

function isOpenCvStudioActive() {
    if (typeof currentMode === 'undefined') return false;
    if (currentMode === 'ID') return true;
    if (currentMode === 'DOC' && (typeof docStudioActiveSubTool === 'undefined' || docStudioActiveSubTool === 'scanner')) {
        return true;
    }
    return false;
}

function showOpenCvStatusBanner() {}

function hideOpenCvStatusBanner() {
    if (typeof document === 'undefined') return;
    const banner = document.getElementById('opencv-status-banner');
    if (banner) banner.style.display = 'none';
}

function stopOpenCvPolling(clearCallbacks = true) {
    if (cvPollTimer !== null) {
        clearTimeout(cvPollTimer);
        cvPollTimer = null;
    }
    if (clearCallbacks) {
        cvWaitingCallbacks = [];
    }
}

function whenOpenCvReady(callback) {
    hideOpenCvStatusBanner();
    if (typeof callback === 'function') callback();
    return 'ready';
}

function ensureOpenCvForActiveStudio() {
    hideOpenCvStatusBanner();
}

window.retryOpenCvLoad = function () {
    hideOpenCvStatusBanner();
    if (isOpenCvStudioActive() && typeof activeIndex !== 'undefined' && activeIndex !== -1) {
        processImageTransform({ isLive: false });
    }
};

let studioSessionToken = 0;
let fullResTransformTimer = null;
let cvDownloadTimer = null;

function scheduleOpenCvWarmup() {
    hideOpenCvStatusBanner();
}

function scheduleLiveTransform(delay = 60, opts) {
    if (activeIndex === -1) return;
    const isLive = !!(opts && opts.isLive);
    clearTimeout(transformTimer);
    clearTimeout(fullResTransformTimer);
    const token = studioSessionToken;
    const mode = currentMode;
    transformTimer = setTimeout(() => {
        if (liveTransformFrame) {
            cancelAnimationFrame(liveTransformFrame);
            liveTransformFrame = null;
        }
        liveTransformFrame = requestAnimationFrame(() => {
            liveTransformFrame = null;
            if (token !== studioSessionToken || mode !== currentMode) return;
            Promise.resolve(processImageTransform({ isLive, token })).then(() => {
                if (isLive && token === studioSessionToken && mode === currentMode && !activeHandle) {
                    fullResTransformTimer = setTimeout(() => {
                        if (token !== studioSessionToken || mode !== currentMode || activeHandle) return;
                        processImageTransform({ isLive: false, token: studioSessionToken });
                    }, 180);
                }
            }).catch(() => {});
        });
    }, delay);
}

/**
 * Shared Database for ID Card Studio & Document Studio
 * Database A: Monu_DocIDStudio_DB
 * Stores both document studio and ID card studio images, settings, and slots
 * so users never have to repeatedly upload images when switching between them.
 */
if (!window.DocIDStudioDB) {
window.DocIDStudioDB = {
    dbName: 'Monu_DocIDStudio_DB',
    version: 2,
    db: null,
    async init() {
        if (this.db) return this.db;
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(this.dbName, this.version);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('projects')) {
                    db.createObjectStore('projects', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('idCardData')) {
                    db.createObjectStore('idCardData', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('documentData')) {
                    db.createObjectStore('documentData', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('sharedImages')) {
                    db.createObjectStore('sharedImages', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('settings')) {
                    db.createObjectStore('settings', { keyPath: 'key' });
                }
            };
            req.onsuccess = (e) => {
                this.db = e.target.result;
                resolve(this.db);
            };
            req.onerror = (e) => reject(e.target.error);
        });
    },
    async put(storeName, value) {
        try {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(storeName, 'readwrite');
                const store = tx.objectStore(storeName);
                store.put(value);
                tx.oncomplete = () => resolve(true);
                tx.onerror = (e) => reject(e.target.error);
            });
        } catch (err) {
            console.warn(`DocIDStudioDB put error in ${storeName}:`, err);
            return false;
        }
    },
    async get(storeName, key) {
        try {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(storeName, 'readonly');
                const store = tx.objectStore(storeName);
                const req = store.get(key);
                req.onsuccess = () => resolve(req.result ? req.result : null);
                req.onerror = (e) => reject(e.target.error);
            });
        } catch (err) {
            console.warn(`DocIDStudioDB get error in ${storeName}:`, err);
            return null;
        }
    },
    async delete(storeName, key) {
        try {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(storeName, 'readwrite');
                const store = tx.objectStore(storeName);
                store.delete(key);
                tx.oncomplete = () => resolve(true);
                tx.onerror = (e) => reject(e.target.error);
            });
        } catch (err) {
            console.warn(`DocIDStudioDB delete error in ${storeName}:`, err);
            return false;
        }
    },
    async getAll(storeName) {
        try {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction(storeName, 'readonly');
                const store = tx.objectStore(storeName);
                const req = store.getAll();
                req.onsuccess = () => resolve(req.result || []);
                req.onerror = (e) => reject(e.target.error);
            });
        } catch (err) {
            console.warn(`DocIDStudioDB getAll error in ${storeName}:`, err);
            return [];
        }
    },
    async saveState(key, data) {
        return this.put('projects', { id: key, timestamp: Date.now(), data });
    },
    async getState(key) {
        const res = await this.get('projects', key);
        return res ? res.data : null;
    }
};
}

function getStudioTabId() {
    if (window.MonuTabSession && typeof window.MonuTabSession.getTabId === 'function') {
        return window.MonuTabSession.getTabId();
    }
    try {
        let id = window.sessionStorage.getItem('svt_tab_session_id');
        if (!id) {
            id = 'tab_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
            window.sessionStorage.setItem('svt_tab_session_id', id);
        }
        return id;
    } catch (_) {
        if (!window._svtFallbackTabId) {
            window._svtFallbackTabId = 'tab_mem_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
        }
        return window._svtFallbackTabId;
    }
}

function matchesStudioTab(saved) {
    if (!saved || typeof saved !== 'object' || !saved.tabId) return false;
    return saved.tabId === getStudioTabId();
}

function canvasToBlobAsync(canvasEl, mime = 'image/jpeg', quality = 0.88) {
    return new Promise((resolve) => {
        if (!canvasEl || typeof canvasEl.toBlob !== 'function') return resolve(null);
        try {
            canvasEl.toBlob((blob) => resolve(blob || null), mime, quality);
        } catch (_) {
            resolve(null);
        }
    });
}

function serializeImageItem(imgObj) {
    if (!imgObj) return null;
    const blob = (imgObj.blob instanceof Blob) ? imgObj.blob : null;
    let dataUrl = '';
    if (!blob && imgObj.element && imgObj.element.src && !imgObj.element.src.startsWith('blob:')) {
        dataUrl = imgObj.element.src;
    }
    return {
        id: imgObj.id || (Date.now() + Math.random()),
        name: imgObj.name || 'document_page',
        blob: blob,
        dataUrl: dataUrl,
        thumbUrl: imgObj.thumbUrl || '',
        rotation: imgObj.rotation || 0,
        corners: imgObj.corners ? JSON.parse(JSON.stringify(imgObj.corners)) : null,
        contrast: imgObj.contrast !== undefined ? imgObj.contrast : 1.0,
        brightness: imgObj.brightness !== undefined ? imgObj.brightness : 0,
        saturation: imgObj.saturation !== undefined ? imgObj.saturation : 1.0,
        sharpness: imgObj.sharpness !== undefined ? imgObj.sharpness : 0,
        shadowRemoval: !!imgObj.shadowRemoval,
        filterMode: imgObj.filterMode || 'GRAYSCALE'
    };
}

function deserializeImageItem(item) {
    return new Promise((resolve) => {
        if (!item) return resolve(null);
        let objUrl = null;
        let srcUrl = '';
        if (item.blob instanceof Blob) {
            objUrl = URL.createObjectURL(item.blob);
            srcUrl = objUrl;
        } else if (item.dataUrl) {
            srcUrl = item.dataUrl;
        }
        if (!srcUrl) return resolve(null);

        let img = new Image();
        img.decoding = 'async';
        img.onload = () => {
            resolve({
                id: item.id || (Date.now() + Math.random()),
                name: item.name || 'document_page',
                element: img,
                blob: item.blob instanceof Blob ? item.blob : null,
                objectUrl: objUrl,
                thumbUrl: item.thumbUrl || '',
                rotation: item.rotation || 0,
                corners: item.corners ? JSON.parse(JSON.stringify(item.corners)) : null,
                processedCanvas: null,
                contrast: item.contrast !== undefined ? item.contrast : 1.0,
                brightness: item.brightness !== undefined ? item.brightness : 0,
                saturation: item.saturation !== undefined ? imgObjDefault(item.saturation, 1.0) : 1.0,
                sharpness: item.sharpness !== undefined ? item.sharpness : 0,
                shadowRemoval: !!item.shadowRemoval,
                filterMode: item.filterMode || 'GRAYSCALE'
            });
        };
        img.onerror = () => {
            if (objUrl) { try { URL.revokeObjectURL(objUrl); } catch (_) {} }
            console.warn('Could not deserialize image:', item.name);
            resolve(null);
        };
        img.src = srcUrl;
    });
}

function imgObjDefault(val, def) {
    return val !== undefined ? val : def;
}

function createCanvasFromSavedSource(src) {
    if (!src) return Promise.resolve(null);
    return new Promise((resolve) => {
        let objUrl = null;
        let loadUrl = '';
        if (src instanceof Blob) {
            objUrl = URL.createObjectURL(src);
            loadUrl = objUrl;
        } else if (typeof src === 'string') {
            loadUrl = src;
        }
        if (!loadUrl) return resolve(null);
        let img = new Image();
        img.onload = () => {
            let c = document.createElement('canvas');
            c.width = img.naturalWidth || img.width;
            c.height = img.naturalHeight || img.height;
            let ctx = c.getContext('2d');
            ctx.drawImage(img, 0, 0);
            if (objUrl) { try { URL.revokeObjectURL(objUrl); } catch (_) {} }
            resolve(c);
        };
        img.onerror = () => {
            if (objUrl) { try { URL.revokeObjectURL(objUrl); } catch (_) {} }
            resolve(null);
        };
        img.src = loadUrl;
    });
}

let studioDBSaveTimer = null;
function scheduleStudioDBSave(delay = 1000) {
    clearTimeout(studioDBSaveTimer);
    studioDBSaveTimer = setTimeout(() => {
        saveStudioToDB(currentMode);
    }, delay);
}

async function saveStudioToDB(modeToSave) {
    if (!dbLoaded) return;
    const targetMode = modeToSave || currentMode;
    if (targetMode !== 'DOC' && targetMode !== 'ID') return;
    saveStudioState(targetMode);
    const currentTabId = getStudioTabId();
    try {
        await window.DocIDStudioDB.init();
        const serializedImages = (imageArray || []).map(serializeImageItem).filter(Boolean);
        if (targetMode === 'DOC') {
            const docPayload = {
                id: 'session',
                tabId: currentTabId,
                images: serializedImages,
                activeIndex: activeIndex,
                corners: corners,
                filterMode: filterMode,
                shadowRemovalActive: shadowRemovalActive,
                contrast: docStudioState.contrast,
                brightness: docStudioState.brightness,
                saturation: docStudioState.saturation,
                sharpness: docStudioState.sharpness,
                rotation: docStudioState.rotation,
                zoomSrc: docStudioState.zoomSrc,
                panSrc: docStudioState.panSrc,
                zoomDst: docStudioState.zoomDst,
                panDst: docStudioState.panDst,
                updatedAt: Date.now()
            };
            await window.DocIDStudioDB.put('documentData', docPayload);
        } else if (targetMode === 'ID') {
            const getCanvasBlob = async (canvasEl, key, quality = 0.88) => {
                if (!canvasEl) return null;
                if (canvasEl[key] instanceof Blob) return canvasEl[key];
                const blob = await canvasToBlobAsync(canvasEl, 'image/jpeg', quality);
                if (blob) canvasEl[key] = blob;
                return blob;
            };
            const serializedBuckets = [];
            for (const b of (idStudioState.bucketPairs || [])) {
                const leftBlob = b.left ? (b._leftBlob || (b._leftBlob = await canvasToBlobAsync(b.left, 'image/jpeg', 0.86))) : null;
                const rightBlob = b.right ? (b._rightBlob || (b._rightBlob = await canvasToBlobAsync(b.right, 'image/jpeg', 0.86))) : null;
                serializedBuckets.push({
                    id: b.id,
                    leftBlob: leftBlob || null,
                    rightBlob: rightBlob || null
                });
            }
            const idLeftBlob = await getCanvasBlob(idStudioState.idLeftCanvas, '_cachedSlotBlob', 0.88);
            const idRightBlob = await getCanvasBlob(idStudioState.idRightCanvas, '_cachedSlotBlob', 0.88);
            const idPayload = {
                id: 'session',
                tabId: currentTabId,
                images: serializedImages,
                activeIndex: activeIndex,
                corners: corners,
                filterMode: filterMode,
                shadowRemovalActive: shadowRemovalActive,
                contrast: idStudioState.contrast,
                brightness: idStudioState.brightness,
                saturation: idStudioState.saturation,
                sharpness: idStudioState.sharpness,
                rotation: idStudioState.rotation,
                idLeftBlob: idLeftBlob || null,
                idRightBlob: idRightBlob || null,
                activeSlot: idStudioState.activeSlot,
                idSlotGeometry: idStudioState.idSlotGeometry,
                bucketPairs: serializedBuckets,
                activeBucketIdx: idStudioState.activeBucketIdx,
                idOrientation: idStudioState.idOrientation,
                checkCropMarks: idStudioState.checkCropMarks,
                zoomSrc: idStudioState.zoomSrc,
                panSrc: idStudioState.panSrc,
                zoomDst: idStudioState.zoomDst,
                panDst: idStudioState.panDst,
                updatedAt: Date.now()
            };
            await window.DocIDStudioDB.put('idCardData', idPayload);
        }
    } catch (err) {
        if (err && (err.name === 'QuotaExceededError' || err.code === 22)) {
            console.warn('saveStudioToDB quota exceeded — keeping in-memory workspace intact.');
        } else {
            console.warn('saveStudioToDB error:', err);
        }
    }
}

let dbLoaded = false;
let _dbLoadPromise = null;
async function loadStudioFromDB() {
    if (dbLoaded) return;
    if (_dbLoadPromise) return _dbLoadPromise;
    _dbLoadPromise = (async () => {
        try {
            await window.DocIDStudioDB.init();

            const rawDocData = await window.DocIDStudioDB.get('documentData', 'session');
            const rawIdData = await window.DocIDStudioDB.get('idCardData', 'session');
            const docData = matchesStudioTab(rawDocData) ? rawDocData : null;
            const idData = matchesStudioTab(rawIdData) ? rawIdData : null;

            if (docData) {
                if (docData.contrast !== undefined) docStudioState.contrast = docData.contrast;
                if (docData.brightness !== undefined) docStudioState.brightness = docData.brightness;
                if (docData.saturation !== undefined) docStudioState.saturation = docData.saturation;
                if (docData.sharpness !== undefined) docStudioState.sharpness = docData.sharpness;
                if (docData.rotation !== undefined) docStudioState.rotation = docData.rotation;
                if (docData.filterMode) docStudioState.filterMode = docData.filterMode;
                if (docData.shadowRemovalActive !== undefined) docStudioState.shadowRemovalActive = !!docData.shadowRemovalActive;
                if (docData.zoomSrc !== undefined) docStudioState.zoomSrc = docData.zoomSrc;
                if (docData.panSrc) docStudioState.panSrc = docData.panSrc;
                if (docData.zoomDst !== undefined) docStudioState.zoomDst = docData.zoomDst;
                if (docData.panDst) docStudioState.panDst = docData.panDst;
                if (docData.corners) docStudioState.corners = docData.corners;
                if (docData.activeIndex !== undefined) docStudioState.activeIndex = docData.activeIndex;
            }

            let restoredImages = [];
            let sourceData = null;
            const docHasImages = !!(docData && Array.isArray(docData.images) && docData.images.length > 0);
            const idHasImages = !!(idData && Array.isArray(idData.images) && idData.images.length > 0);
            const docUpdated = (docData && typeof docData.updatedAt === 'number') ? docData.updatedAt : 0;
            const idUpdated = (idData && typeof idData.updatedAt === 'number') ? idData.updatedAt : 0;

            if (currentMode === 'ID') {
                if (idData && Array.isArray(idData.images)) {
                    sourceData = (!idHasImages && docHasImages && docUpdated > idUpdated) ? docData : idData;
                } else if (docHasImages) {
                    sourceData = docData;
                }
            } else {
                if (docData && Array.isArray(docData.images)) {
                    sourceData = (!docHasImages && idHasImages && idUpdated > docUpdated) ? idData : docData;
                } else if (idHasImages) {
                    sourceData = idData;
                }
            }

            if (sourceData && Array.isArray(sourceData.images)) {
                for (const item of sourceData.images) {
                    const imgObj = await deserializeImageItem(item);
                    if (imgObj) restoredImages.push(imgObj);
                    await new Promise(r => setTimeout(r, 0));
                }
            }
            if (restoredImages.length > 0) {
                imageArray = imageArray.length > 0 ? restoredImages.concat(imageArray) : restoredImages;
                activeIndex = Math.min(Math.max(0, sourceData.activeIndex !== undefined ? sourceData.activeIndex : 0), imageArray.length - 1);
                if (sourceData.corners) corners = sourceData.corners;
                if (sourceData.filterMode) filterMode = sourceData.filterMode;
                shadowRemovalActive = !!sourceData.shadowRemovalActive;
            }

            if (idData) {
                if (idData.contrast !== undefined) idStudioState.contrast = idData.contrast;
                if (idData.brightness !== undefined) idStudioState.brightness = idData.brightness;
                if (idData.saturation !== undefined) idStudioState.saturation = idData.saturation;
                if (idData.sharpness !== undefined) idStudioState.sharpness = idData.sharpness;
                if (idData.rotation !== undefined) idStudioState.rotation = idData.rotation;
                if (idData.filterMode) idStudioState.filterMode = idData.filterMode;
                if (idData.shadowRemovalActive !== undefined) idStudioState.shadowRemovalActive = !!idData.shadowRemovalActive;
                if (idData.activeSlot !== undefined) {
                    idStudioState.activeSlot = idData.activeSlot;
                    activeSlot = idData.activeSlot;
                }
                if (idData.idSlotGeometry) {
                    idStudioState.idSlotGeometry = idData.idSlotGeometry;
                    idSlotGeometry = idData.idSlotGeometry;
                }
                if (idData.idOrientation) idStudioState.idOrientation = idData.idOrientation;
                if (idData.checkCropMarks !== undefined) idStudioState.checkCropMarks = !!idData.checkCropMarks;
                if (idData.zoomSrc !== undefined) idStudioState.zoomSrc = idData.zoomSrc;
                if (idData.panSrc) idStudioState.panSrc = idData.panSrc;
                if (idData.zoomDst !== undefined) idStudioState.zoomDst = idData.zoomDst;
                if (idData.panDst) idStudioState.panDst = idData.panDst;
                const leftSrc = idData.idLeftBlob || idData.idLeftDataUrl;
                if (leftSrc) {
                    idStudioState.idLeftCanvas = await createCanvasFromSavedSource(leftSrc);
                    if (idStudioState.idLeftCanvas && idData.idLeftBlob) {
                        idStudioState.idLeftCanvas._cachedSlotBlob = idData.idLeftBlob;
                    }
                    idLeftCanvas = idStudioState.idLeftCanvas;
                }
                const rightSrc = idData.idRightBlob || idData.idRightDataUrl;
                if (rightSrc) {
                    idStudioState.idRightCanvas = await createCanvasFromSavedSource(rightSrc);
                    if (idStudioState.idRightCanvas && idData.idRightBlob) {
                        idStudioState.idRightCanvas._cachedSlotBlob = idData.idRightBlob;
                    }
                    idRightCanvas = idStudioState.idRightCanvas;
                }
                if (Array.isArray(idData.bucketPairs) && idData.bucketPairs.length > 0) {
                    const restoredBuckets = [];
                    for (const b of idData.bucketPairs) {
                        const lCanvas = await createCanvasFromSavedSource(b.leftBlob || b.leftData);
                        const rCanvas = await createCanvasFromSavedSource(b.rightBlob || b.rightData);
                        restoredBuckets.push({
                            id: b.id,
                            left: lCanvas,
                            right: rCanvas,
                            _leftBlob: b.leftBlob || null,
                            _rightBlob: b.rightBlob || null
                        });
                    }
                    idStudioState.bucketPairs = restoredBuckets;
                    bucketPairs = idStudioState.bucketPairs;
                    activeBucketIdx = idData.activeBucketIdx !== undefined ? idData.activeBucketIdx : -1;
                }
            }

            dbLoaded = true;

            try {
                if (sessionStorage.getItem('monu_pending_doc_transfer') === '1' && window.ImagePDFEditorDB) {
                    sessionStorage.removeItem('monu_pending_doc_transfer');
                    const incoming = await window.ImagePDFEditorDB.getEditorData('pending_doc_studio_transfer');
                    if (incoming && incoming.dataUrl) {
                        await window.ImagePDFEditorDB.saveEditorData('pending_doc_studio_transfer', null);
                        const importedImg = await new Promise((res, rej) => {
                            const im = new Image();
                            im.onload = () => res(im);
                            im.onerror = rej;
                            im.src = incoming.dataUrl;
                        });
                        if (activeIndex !== -1 && imageArray[activeIndex]) {
                            const activeObj = imageArray[activeIndex];
                            activeObj.element = importedImg;
                            activeObj.rotation = 0;
                            activeObj.corners = null;
                            activeObj.cornersDisplayDim = null;
                            activeObj.processedCanvas = null;
                        } else {
                            imageArray.push({
                                id: Date.now() + Math.random(),
                                name: incoming.name || 'edited_document.png',
                                element: importedImg,
                                rotation: 0,
                                corners: null,
                                cornersDisplayDim: null,
                                processedCanvas: null,
                                contrast: 1.0,
                                brightness: 0,
                                saturation: 1.0,
                                sharpness: 0,
                                shadowRemoval: false,
                                filterMode: 'GRAYSCALE'
                            });
                            activeIndex = imageArray.length - 1;
                        }
                        corners = null;
                        if (typeof docStudioState !== 'undefined') {
                            docStudioState.activeIndex = activeIndex;
                            docStudioState.corners = null;
                        }
                        saveStudioToDB('DOC');
                    }
                }
            } catch (transferErr) {
                console.warn('Pending Doc Studio transfer restore warning:', transferErr);
            }

            if (currentMode === 'DOC' && (typeof docStudioActiveSubTool === 'undefined' || docStudioActiveSubTool === 'scanner')) {
                rebuildGalleryStrip();
                updateButtonStates();
                const canvasSrc = document.getElementById('canvas-src');
                const containerSrc = document.getElementById('container-src');
                const srcEmptyMsg = document.getElementById('src-empty-msg');
                const canvasDst = document.getElementById('canvas-dst');
                const docDstEmptyMsg = document.getElementById('doc-dst-empty-msg');

                if (imageArray.length > 0 && activeIndex !== -1 && imageArray[activeIndex]) {
                    if (canvasSrc) canvasSrc.style.display = 'block';
                    if (containerSrc) containerSrc.style.display = 'inline-block';
                    if (srcEmptyMsg) srcEmptyMsg.style.display = 'none';
                    if (canvasDst) canvasDst.style.display = 'block';
                    if (docDstEmptyMsg) docDstEmptyMsg.style.display = 'none';
                    setActiveImage(activeIndex);
                }
            } else if (currentMode === 'ID') {
                const orientEl = document.getElementById('control-id-orientation');
                if (orientEl && idStudioState.idOrientation) orientEl.value = idStudioState.idOrientation;
                const cmEl = document.getElementById('check-crop-marks');
                if (cmEl) cmEl.checked = idStudioState.checkCropMarks !== false;

                rebuildGalleryStrip();
                rebuildBucketDOM();
                updateButtonStates();
                drawIDPreviewComposite();

                const canvasSrc = document.getElementById('canvas-src');
                const containerSrc = document.getElementById('container-src');
                const srcEmptyMsg = document.getElementById('src-empty-msg');

                if (imageArray.length > 0 && activeIndex !== -1 && imageArray[activeIndex]) {
                    if (canvasSrc) canvasSrc.style.display = 'block';
                    if (containerSrc) containerSrc.style.display = 'inline-block';
                    if (srcEmptyMsg) srcEmptyMsg.style.display = 'none';
                    setActiveImage(activeIndex);
                }
            }
        } catch (err) {
            console.warn('loadStudioFromDB error:', err);
        } finally {
            dbLoaded = true;
            _dbLoadPromise = null;
        }
    })();
    return _dbLoadPromise;
}

function shouldRestoreDocStudioOnStartup() {
    if (typeof window === 'undefined' || !window.location) return false;
    const p = (window.location.pathname || '/').replace(/\/+$/, '') || '/';
    const s = new URLSearchParams(window.location.search || '');
    const ws = (s.get('workspace') || '').toUpperCase();
    const tool = (s.get('tool') || '');
    if (ws === 'DOC' || ws === 'ID') return true;
    if (p === '/document-enhance' || p === '/id-card-print' || p === '/id-card-studio') return true;
    if (p === '/document-studio' && tool !== 'img2pdf' && tool !== 'pdfcompress' && tool !== 'pdfwatermark') return true;
    return false;
}

onDomReady(() => {
    if (shouldRestoreDocStudioOnStartup()) {
        setTimeout(() => {
            if (currentMode === 'DOC' || currentMode === 'ID') {
                loadStudioFromDB();
            }
        }, 60);
    }
    const cmEl = document.getElementById('check-crop-marks');
    if (cmEl) {
        cmEl.addEventListener('change', () => scheduleStudioDBSave(300));
    }
});

window.addEventListener('pagehide', () => {
    if (currentMode === 'DOC' || currentMode === 'ID') {
        saveStudioToDB(currentMode);
    }
});

document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden' && (currentMode === 'DOC' || currentMode === 'ID')) {
        saveStudioToDB(currentMode);
    }
});

// Studio State Isolation
const docStudioState = {
    activeIndex: -1,
    corners: null,
    tempCurrentCroppedCanvas: null,
    filterMode: 'GRAYSCALE',
    shadowRemovalActive: false,
    contrast: 1.6,
    brightness: -135,
    saturation: 1.0,
    sharpness: 0.0,
    rotation: 0,
    zoomSrc: 1.0,
    panSrc: { x: 0, y: 0 },
    zoomDst: 1.0,
    panDst: { x: 0, y: 0 }
};

const idStudioState = {
    activeIndex: -1,
    corners: null,
    tempCurrentCroppedCanvas: null,
    filterMode: 'GRAYSCALE',
    shadowRemovalActive: false,
    contrast: 1.6,
    brightness: -135,
    saturation: 1.0,
    sharpness: 0.0,
    rotation: 0,
    idLeftCanvas: null,
    idRightCanvas: null,
    activeSlot: null,
    idSlotGeometry: { slot1: null, slot2: null },
    bucketPairs: [],
    activeBucketIdx: -1,
    idOrientation: 'H',
    checkCropMarks: true,
    zoomSrc: 1.0,
    panSrc: { x: 0, y: 0 },
    zoomDst: 1.0,
    panDst: { x: 0, y: 0 }
};

function saveStudioState(mode) {
    saveCurrentActiveImageState();
    const sc = document.getElementById('slider-contrast');
    const sb = document.getElementById('slider-brightness');
    const ss = document.getElementById('slider-saturation');
    const sh = document.getElementById('slider-sharpness');
    const rot = document.getElementById('control-rotation');

    let canvasSrc = document.getElementById('canvas-src');
    let displayW = canvasSrc ? (parseFloat(canvasSrc.style.width) || canvasSrc.width) : 0;
    let displayH = canvasSrc ? (parseFloat(canvasSrc.style.height) || canvasSrc.height) : 0;
    let normalizedCorners = null;
    if (displayW > 0 && displayH > 0 && corners && isValidCornerQuad(corners)) {
        normalizedCorners = {
            tl: { x: corners.tl.x / displayW, y: corners.tl.y / displayH },
            tr: { x: corners.tr.x / displayW, y: corners.tr.y / displayH },
            br: { x: corners.br.x / displayW, y: corners.br.y / displayH },
            bl: { x: corners.bl.x / displayW, y: corners.bl.y / displayH }
        };
    } else if (corners && isValidCornerQuad(corners)) {
        normalizedCorners = JSON.parse(JSON.stringify(corners));
    }

    if (mode === 'DOC') {
        docStudioState.activeIndex = activeIndex;
        docStudioState.corners = normalizedCorners;
        docStudioState.tempCurrentCroppedCanvas = tempCurrentCroppedCanvas;
        docStudioState.filterMode = filterMode;
        docStudioState.shadowRemovalActive = shadowRemovalActive;
        docStudioState.contrast = sc ? parseFloat(sc.value) : 1.6;
        docStudioState.brightness = sb ? parseInt(sb.value, 10) : -135;
        docStudioState.saturation = ss ? parseFloat(ss.value) : 1.0;
        docStudioState.sharpness = sh ? parseFloat(sh.value) : 0.0;
        docStudioState.rotation = rot ? parseInt(rot.value, 10) : 0;
        docStudioState.zoomSrc = zoomSrc;
        docStudioState.panSrc = { ...panSrc };
        docStudioState.zoomDst = zoomDst;
        docStudioState.panDst = { ...panDst };
    } else if (mode === 'ID') {
        idStudioState.activeIndex = activeIndex;
        idStudioState.corners = normalizedCorners;
        idStudioState.tempCurrentCroppedCanvas = tempCurrentCroppedCanvas;
        idStudioState.filterMode = filterMode;
        idStudioState.shadowRemovalActive = shadowRemovalActive;
        idStudioState.contrast = sc ? parseFloat(sc.value) : 1.6;
        idStudioState.brightness = sb ? parseInt(sb.value, 10) : -135;
        idStudioState.saturation = ss ? parseFloat(ss.value) : 1.0;
        idStudioState.sharpness = sh ? parseFloat(sh.value) : 0.0;
        idStudioState.rotation = rot ? parseInt(rot.value, 10) : 0;
        idStudioState.idLeftCanvas = idLeftCanvas;
        idStudioState.idRightCanvas = idRightCanvas;
        idStudioState.activeSlot = activeSlot;
        idStudioState.idSlotGeometry = JSON.parse(JSON.stringify(idSlotGeometry));
        idStudioState.bucketPairs = bucketPairs;
        idStudioState.activeBucketIdx = activeBucketIdx;
        const orientEl = document.getElementById('control-id-orientation');
        if (orientEl) idStudioState.idOrientation = orientEl.value;
        const cmEl = document.getElementById('check-crop-marks');
        if (cmEl) idStudioState.checkCropMarks = cmEl.checked;
        idStudioState.zoomSrc = zoomSrc;
        idStudioState.panSrc = { ...panSrc };
        idStudioState.zoomDst = zoomDst;
        idStudioState.panDst = { ...panDst };
    }
}

function clearStudioCanvases() {
    ['canvas-src', 'canvas-dst', 'canvas-id-dst', 'canvas-hidden'].forEach(id => {
        const c = document.getElementById(id);
        if (c) {
            const ctx = c.getContext('2d');
            if (ctx) ctx.clearRect(0, 0, c.width, c.height);
            c.width = 1;
            c.height = 1;
            c.style.width = '0px';
            c.style.height = '0px';
        }
    });
    ['tl', 'tr', 'br', 'bl'].forEach(pt => {
        const el = document.getElementById('pt-' + pt);
        if (el) el.style.display = 'none';
    });
    const polygon = document.getElementById('crop-polygon');
    if (polygon) polygon.setAttribute('points', '');
}

function cleanupModuleResources(fromMode, toMode) {
    studioSessionToken++;
    if (liveTransformFrame) {
        cancelAnimationFrame(liveTransformFrame);
        liveTransformFrame = null;
    }
    if (transformTimer) {
        clearTimeout(transformTimer);
        transformTimer = null;
    }
    if (fullResTransformTimer) {
        clearTimeout(fullResTransformTimer);
        fullResTransformTimer = null;
    }
    if (toMode !== 'DOC' && toMode !== 'ID') {
        clearTimeout(cvDownloadTimer);
        stopOpenCvPolling(true);
        hideOpenCvStatusBanner();
    }

    tempCurrentCroppedCanvas = null;

    if (fromMode === 'EDITOR') {
        if (typeof HISTORY !== 'undefined' && Array.isArray(HISTORY) && HISTORY.length > 10) {
            HISTORY = HISTORY.slice(HISTORY.length - 10);
            if (typeof updateURBtns === 'function') updateURBtns();
        }
    }
}

function switchMode(mode) {
    if (currentMode === mode) {
        if ((mode === 'DOC' || mode === 'ID') && !dbLoaded) {
            loadStudioFromDB();
        }
        return;
    }

    const previousMode = currentMode;
    if (previousMode === 'DOC' || previousMode === 'ID') {
        saveStudioState(previousMode);
        if (dbLoaded) saveStudioToDB(previousMode);
    }
    cleanupModuleResources(previousMode, mode);
    currentMode = mode;
    if ((mode === 'DOC' || mode === 'ID') && !dbLoaded) {
        setTimeout(() => {
            if (currentMode === 'DOC' || currentMode === 'ID') loadStudioFromDB();
        }, 20);
    }

    const tabDoc = document.getElementById('tab-doc');
    const tabId = document.getElementById('tab-id');
    const tabEditor = document.getElementById('tab-editor');
    const enhancerWs = document.getElementById('enhancer-main-workspace');
    const editorWs = document.getElementById('editor-main-workspace');
    const docSwitchBar = document.getElementById('docStudioToolSwitch');

    if (mode === 'DOC') {
        if (tabDoc) tabDoc.className = 'mode-tab active'; 
        if (tabId) tabId.className = 'mode-tab';
        if (tabEditor) tabEditor.className = 'mode-tab';
        if (docSwitchBar) docSwitchBar.style.display = 'flex';
        if (enhancerWs) {
            enhancerWs.style.display = (docStudioActiveSubTool === 'img2pdf' || docStudioActiveSubTool === 'pdfcompress') ? 'none' : 'grid';
            enhancerWs.classList.remove('id-mode');
        }
        if (editorWs) {
            if (docStudioActiveSubTool === 'img2pdf' || docStudioActiveSubTool === 'pdfcompress') {
                editorWs.classList.add('doc-subtool-hosted');
                editorWs.setAttribute('data-active-tool', docStudioActiveSubTool);
                editorWs.style.display = 'flex';
            } else {
                editorWs.classList.remove('doc-subtool-hosted');
                editorWs.removeAttribute('data-active-tool');
                editorWs.style.display = 'none';
            }
        }

        document.getElementById('side-selector-container').style.display = 'none'; 
        document.getElementById('export-doc-section').style.display = 'block';
        document.getElementById('export-id-section').style.display = 'none'; 
        document.getElementById('btn-save-bucket').style.display = 'none';
        document.getElementById('btn-optimize-all').style.display = 'block';
        document.getElementById('id-bucket-container').style.display = 'none'; 
        document.getElementById('screen2-title').innerText = "Live Filter Output Render";
        document.getElementById('group-id-orientation').style.display = 'none';
        document.getElementById('badge-src-dim').innerText = "A4 / Source View";
        document.getElementById('badge-dst-dim').innerText = "Scanned Output View";

        // Isolation: Hide ID Card Studio container and show Document Studio container
        const containerDocDst = document.getElementById('container-dst');
        const containerIdDst = document.getElementById('container-id-dst');
        if (containerIdDst) containerIdDst.style.display = 'none';
        if (containerDocDst) containerDocDst.style.display = 'inline-block';

        // Restore Document Studio state
        if (docStudioState.activeIndex !== undefined && docStudioState.activeIndex !== -1) {
            activeIndex = docStudioState.activeIndex;
        }
        corners = (docStudioState.corners && isValidCornerQuad(docStudioState.corners)) ? JSON.parse(JSON.stringify(docStudioState.corners)) : null;
        tempCurrentCroppedCanvas = docStudioState.tempCurrentCroppedCanvas;
        filterMode = docStudioState.filterMode;
        shadowRemovalActive = docStudioState.shadowRemovalActive;
        zoomSrc = docStudioState.zoomSrc;
        panSrc = { ...docStudioState.panSrc };
        zoomDst = docStudioState.zoomDst;
        panDst = { ...docStudioState.panDst };
        updateContainerTransform('src');
        updateContainerTransform('dst');

        // Restore sliders
        const sc = document.getElementById('slider-contrast');
        const sb = document.getElementById('slider-brightness');
        const ss = document.getElementById('slider-saturation');
        const sh = document.getElementById('slider-sharpness');
        const rot = document.getElementById('control-rotation');
        if (sc) sc.value = docStudioState.contrast;
        if (sb) sb.value = docStudioState.brightness;
        if (ss) ss.value = docStudioState.saturation;
        if (sh) sh.value = docStudioState.sharpness;
        if (rot) rot.value = docStudioState.rotation;

        const btnSr = document.getElementById('btn-shadow-removal');
        if (btnSr) {
            btnSr.innerText = `Shadow: ${shadowRemovalActive ? 'ON' : 'OFF'}`;
            btnSr.classList.toggle('active', shadowRemovalActive);
        }
        setFilterMode(filterMode, { skipTransform: true });
        updateSlidersLive({ skipTransform: true });

        // Clear canvases to isolate and prevent stale preview leak
        clearStudioCanvases();

        rebuildGalleryStrip();
        updateButtonStates();

        const canvasSrc = document.getElementById('canvas-src');
        const containerSrc = document.getElementById('container-src');
        const srcEmptyMsg = document.getElementById('src-empty-msg');
        const canvasDst = document.getElementById('canvas-dst');
        const docDstEmptyMsg = document.getElementById('doc-dst-empty-msg');

        if (imageArray.length > 0 && activeIndex !== -1 && imageArray[activeIndex]) {
            if (canvasSrc) canvasSrc.style.display = 'block';
            if (containerSrc) containerSrc.style.display = 'inline-block';
            if (srcEmptyMsg) srcEmptyMsg.style.display = 'none';
            if (canvasDst) canvasDst.style.display = 'block';
            if (docDstEmptyMsg) docDstEmptyMsg.style.display = 'none';
            setActiveImage(activeIndex);
        } else {
            // Document Studio empty state: strictly clean, no card slot, no card canvas, no card preview
            activeIndex = -1;
            if (canvasSrc) canvasSrc.style.display = 'none';
            if (containerSrc) containerSrc.style.display = 'none';
            if (srcEmptyMsg) {
                srcEmptyMsg.style.display = 'flex';
                const st = document.getElementById('src-empty-title');
                const sd = document.getElementById('src-empty-desc');
                if (st) st.innerText = "No Document Loaded";
                if (sd) sd.innerText = "Click 'Click or Drop Files' in the sidebar to upload.";
            }
            if (canvasDst) {
                canvasDst.style.display = 'none';
                let ctx = canvasDst.getContext('2d');
                if (ctx) ctx.clearRect(0, 0, canvasDst.width, canvasDst.height);
                canvasDst.width = 1;
                canvasDst.height = 1;
            }
            if (docDstEmptyMsg) docDstEmptyMsg.style.display = 'flex';
            document.getElementById('badge-src-dim').innerText = "A4 / Source View";
            document.getElementById('badge-dst-dim').innerText = "Scanned Output View";
            document.getElementById('screen2-title').innerText = "Live Filter Output Render";
        }
        if (docStudioActiveSubTool === 'scanner') {
            ensureOpenCvForActiveStudio();
        } else {
            hideOpenCvStatusBanner();
        }
        if (dbLoaded) saveStudioToDB('DOC');
    } else if (mode === 'ID') {
        if (tabDoc) tabDoc.className = 'mode-tab'; 
        if (tabId) tabId.className = 'mode-tab active';
        if (tabEditor) tabEditor.className = 'mode-tab';
        if (docSwitchBar) docSwitchBar.style.display = 'none';
        if (enhancerWs) {
            enhancerWs.style.display = 'grid';
            enhancerWs.classList.add('id-mode');
        }
        if (editorWs) {
            editorWs.classList.remove('doc-subtool-hosted');
            editorWs.style.display = 'none';
        }

        document.getElementById('side-selector-container').style.display = 'grid'; 
        document.getElementById('export-doc-section').style.display = 'none';
        document.getElementById('export-id-section').style.display = 'block'; 
        document.getElementById('btn-save-bucket').style.display = 'block';
        document.getElementById('btn-optimize-all').style.display = 'none';
        document.getElementById('id-bucket-container').style.display = 'flex'; 
        document.getElementById('screen2-title').innerText = "ID Slots Preview";
        document.getElementById('group-id-orientation').style.display = 'block';
        document.getElementById('badge-src-dim').innerText = "Source Card View";
        document.getElementById('badge-dst-dim').innerText = "ISO CR80 Slot Preview";

        // Isolation: Hide Document Studio container and show ID Card Studio container
        const containerDocDst = document.getElementById('container-dst');
        const containerIdDst = document.getElementById('container-id-dst');
        if (containerDocDst) containerDocDst.style.display = 'none';
        if (containerIdDst) containerIdDst.style.display = 'inline-block';

        // Restore ID Card Studio state
        if (idStudioState.activeIndex !== undefined && idStudioState.activeIndex !== -1) {
            activeIndex = idStudioState.activeIndex;
        }
        corners = (idStudioState.corners && isValidCornerQuad(idStudioState.corners)) ? JSON.parse(JSON.stringify(idStudioState.corners)) : null;
        tempCurrentCroppedCanvas = idStudioState.tempCurrentCroppedCanvas;
        filterMode = idStudioState.filterMode;
        shadowRemovalActive = idStudioState.shadowRemovalActive;
        idLeftCanvas = idStudioState.idLeftCanvas;
        idRightCanvas = idStudioState.idRightCanvas;
        activeSlot = idStudioState.activeSlot;
        idSlotGeometry = JSON.parse(JSON.stringify(idStudioState.idSlotGeometry));
        bucketPairs = idStudioState.bucketPairs;
        activeBucketIdx = idStudioState.activeBucketIdx;
        zoomSrc = idStudioState.zoomSrc;
        panSrc = { ...idStudioState.panSrc };
        zoomDst = idStudioState.zoomDst;
        panDst = { ...idStudioState.panDst };
        updateContainerTransform('src');
        updateContainerTransform('dst');

        const sc = document.getElementById('slider-contrast');
        const sb = document.getElementById('slider-brightness');
        const ss = document.getElementById('slider-saturation');
        const sh = document.getElementById('slider-sharpness');
        const rot = document.getElementById('control-rotation');
        if (sc) sc.value = idStudioState.contrast;
        if (sb) sb.value = idStudioState.brightness;
        if (ss) ss.value = idStudioState.saturation;
        if (sh) sh.value = idStudioState.sharpness;
        if (rot) rot.value = idStudioState.rotation;

        const orientEl = document.getElementById('control-id-orientation');
        if (orientEl) orientEl.value = idStudioState.idOrientation || 'H';
        const cmEl = document.getElementById('check-crop-marks');
        if (cmEl) cmEl.checked = idStudioState.checkCropMarks !== false;

        const btnSr = document.getElementById('btn-shadow-removal');
        if (btnSr) {
            btnSr.innerText = `Shadow: ${shadowRemovalActive ? 'ON' : 'OFF'}`;
            btnSr.classList.toggle('active', shadowRemovalActive);
        }
        setFilterMode(filterMode, { skipTransform: true });
        updateSlidersLive({ skipTransform: true });

        clearStudioCanvases();
        rebuildGalleryStrip();
        rebuildBucketDOM();
        updateButtonStates();

        const canvasSrc = document.getElementById('canvas-src');
        const containerSrc = document.getElementById('container-src');
        const srcEmptyMsg = document.getElementById('src-empty-msg');

        if (!activeSlot) {
            if (!idLeftCanvas) activeSlot = 'left';
            else if (!idRightCanvas) activeSlot = 'right';
            else activeSlot = 'left';
        }

        if (imageArray.length > 0 && activeIndex !== -1 && imageArray[activeIndex]) {
            if (canvasSrc) canvasSrc.style.display = 'block';
            if (containerSrc) containerSrc.style.display = 'inline-block';
            if (srcEmptyMsg) srcEmptyMsg.style.display = 'none';
            setActiveImage(activeIndex);
        } else {
            activeIndex = -1;
            if (canvasSrc) canvasSrc.style.display = 'none';
            if (containerSrc) containerSrc.style.display = 'none';
            if (srcEmptyMsg) {
                srcEmptyMsg.style.display = 'flex';
                const st = document.getElementById('src-empty-title');
                const sd = document.getElementById('src-empty-desc');
                if (st) st.innerText = "No Card Loaded";
                if (sd) sd.innerText = "Click 'Click or Drop Files' to load an ID card image.";
            }
            drawIDPreviewComposite();
        }
        ensureOpenCvForActiveStudio();
        if (dbLoaded) saveStudioToDB('ID');
    } else if (mode === 'EDITOR') {
        if (tabDoc) tabDoc.className = 'mode-tab'; 
        if (tabId) tabId.className = 'mode-tab';
        if (tabEditor) tabEditor.className = 'mode-tab active';
        if (docSwitchBar) docSwitchBar.style.display = 'none';
        if (enhancerWs) enhancerWs.style.display = 'none';
        if (editorWs) {
            editorWs.classList.remove('doc-subtool-hosted');
            editorWs.style.display = 'flex';
        }
        if (typeof window.switchTool === 'function' && (typeof window.TOOL === 'undefined' || window.TOOL === 'img2pdf' || window.TOOL === 'pdfcompress')) {
            // Keep Image Editor on image utilities and PDF Watermark when Images to PDF / PDF Optimizer are hosted inside Document Studio
            try {
                if (typeof window.TOOL !== 'undefined' && (window.TOOL === 'img2pdf' || window.TOOL === 'pdfcompress')) {
                    window.switchTool('compress', null, true);
                }
            } catch (e) {}
        }
    }
}

window.switchDocStudioTool = function(subTool, triggerBtn, skipRouteSync = false) {
    const normalized = (subTool === 'img2pdf' || subTool === 'pdfcompress') ? subTool : 'scanner';
    docStudioActiveSubTool = normalized;
    window._docStudioActiveSubTool = normalized;
    window._desiredDocSubTool = normalized;

    const docSwitchBar = document.getElementById('docStudioToolSwitch');
    if (docSwitchBar) {
        docSwitchBar.style.display = (currentMode === 'DOC') ? 'flex' : 'none';
        docSwitchBar.querySelectorAll('.doc-tool-tab').forEach(tab => {
            tab.classList.toggle('active', tab.getAttribute('data-doc-tool') === normalized || tab === triggerBtn);
        });
    }

    const enhancerWs = document.getElementById('enhancer-main-workspace');
    const editorWs = document.getElementById('editor-main-workspace');

    if (currentMode !== 'DOC') {
        if (normalized === 'scanner') return;
        switchMode('DOC');
    }

    if (normalized === 'scanner') {
        if (enhancerWs) {
            enhancerWs.style.display = 'grid';
            enhancerWs.classList.remove('id-mode');
        }
        if (editorWs) {
            editorWs.classList.remove('doc-subtool-hosted');
            editorWs.removeAttribute('data-active-tool');
            editorWs.style.display = 'none';
        }
        ensureOpenCvForActiveStudio();
    } else {
        stopOpenCvPolling(true);
        hideOpenCvStatusBanner();
        if (enhancerWs) enhancerWs.style.display = 'none';
        if (editorWs) {
            editorWs.classList.add('doc-subtool-hosted');
            editorWs.setAttribute('data-active-tool', normalized);
            editorWs.style.display = 'flex';
            editorWs.querySelectorAll('[id^="c-"]').forEach(el => {
                el.style.display = (el.id === 'c-' + normalized) ? 'block' : 'none';
            });
            const i2pStage = document.getElementById('i2pLeftStage');
            const pdfOptStage = document.getElementById('pdfOptLeftStage');
            const pdfWmStage = document.getElementById('pdfWmLeftStage');
            const singlePrev = document.getElementById('editorSinglePreview');
            const cropPane = document.getElementById('editorCropCanvasPane');
            const upZone = document.getElementById('editorUploadZone');
            const actStrip = editorWs.querySelector('.editor-actions-strip');
            const titleEl = document.getElementById('editorToolTitle');
            if (i2pStage) i2pStage.style.display = normalized === 'img2pdf' ? 'flex' : 'none';
            if (pdfOptStage) pdfOptStage.style.display = normalized === 'pdfcompress' ? 'flex' : 'none';
            if (pdfWmStage) pdfWmStage.style.display = 'none';
            if (singlePrev) singlePrev.style.display = 'none';
            if (cropPane) cropPane.style.display = 'none';
            if (upZone) upZone.style.display = 'none';
            if (actStrip) actStrip.style.display = 'none';
            if (titleEl) {
                titleEl.textContent = normalized === 'img2pdf'
                    ? 'Batch Images to PDF Compiler'
                    : 'Organize & Compress PDF Files';
            }
        }
        if (typeof window.switchTool === 'function') {
            window.switchTool(normalized, null, true);
        } else if (window.SmartVleLibs && typeof window.SmartVleLibs.ensureFeature === 'function') {
            window.SmartVleLibs.ensureFeature('editor').then(() => {
                if (currentMode === 'DOC' && docStudioActiveSubTool === normalized && typeof window.switchTool === 'function') {
                    window.switchTool(normalized, null, true);
                }
            }).catch(err => {
                console.warn('Doc subtool editor engine load error:', err);
            });
        }
    }

    if (!skipRouteSync && !window._monuSyncingRoute && window.MonuRouter && typeof window.MonuRouter.syncToolRoute === 'function') {
        const targetRoute = normalized === 'img2pdf' ? '/image-to-pdf' : (normalized === 'pdfcompress' ? '/pdf-compress' : '/document-enhance');
        window.MonuRouter.syncToolRoute(targetRoute);
    }
};

function syncHiddenCanvasForImage(imgObj) {
    const hiddenCanvas = document.getElementById('canvas-hidden');
    if (!hiddenCanvas || !imgObj || !imgObj.element) return hiddenCanvas;
    const rotAngle = Number(imgObj.rotation) || 0;
    if (hiddenCanvas._syncedId === imgObj.id && hiddenCanvas._syncedRot === rotAngle && hiddenCanvas.width > 0) {
        return hiddenCanvas;
    }
    let rotatedCanvas = null;
    let srcDrawable = imgObj.element;
    let origW = imgObj.element.naturalWidth || imgObj.element.width || 1;
    let origH = imgObj.element.naturalHeight || imgObj.element.height || 1;
    if (rotAngle !== 0) {
        rotatedCanvas = renderRotatedOriginalToCanvas(imgObj);
        srcDrawable = rotatedCanvas;
        origW = rotatedCanvas.width;
        origH = rotatedCanvas.height;
    }
    const cvScale = Math.min(1, MAX_CV_INPUT_DIM / Math.max(1, origW, origH));
    hiddenCanvas.width = Math.max(1, Math.round(origW * cvScale));
    hiddenCanvas.height = Math.max(1, Math.round(origH * cvScale));
    const hCtx = hiddenCanvas.getContext('2d');
    hCtx.fillStyle = '#ffffff';
    hCtx.fillRect(0, 0, hiddenCanvas.width, hiddenCanvas.height);
    hCtx.imageSmoothingEnabled = true;
    hCtx.imageSmoothingQuality = 'medium';
    hCtx.drawImage(srcDrawable, 0, 0, hiddenCanvas.width, hiddenCanvas.height);
    hiddenCanvas._syncedId = imgObj.id;
    hiddenCanvas._syncedRot = rotAngle;
    if (rotatedCanvas) {
        rotatedCanvas.width = 1;
        rotatedCanvas.height = 1;
    }
    return hiddenCanvas;
}

function getOrGenerateCroppedCanvas() {
    if (tempCurrentCroppedCanvas && !tempCurrentCroppedCanvas._isPlaceholder) {
        return tempCurrentCroppedCanvas;
    }
    if (activeIndex !== -1 && imageArray[activeIndex] && imageArray[activeIndex].processedCanvas) {
        tempCurrentCroppedCanvas = imageArray[activeIndex].processedCanvas;
        return tempCurrentCroppedCanvas;
    }

    if (activeIndex === -1 && imageArray.length > 0) {
        setActiveImage(0);
    }

    if (activeIndex !== -1 && imageArray[activeIndex]) {
        syncHiddenCanvasForImage(imageArray[activeIndex]);
        try {
            processImageTransformSync({ isLive: false });
        } catch (e) {
            console.warn("processImageTransformSync catch in getOrGenerateCroppedCanvas:", e);
        }
        if (tempCurrentCroppedCanvas && !tempCurrentCroppedCanvas._isPlaceholder) return tempCurrentCroppedCanvas;

        let imgObj = imageArray[activeIndex];
        if (imgObj && imgObj.element) {
            tempCurrentCroppedCanvas = renderRotatedOriginalToCanvas(imgObj);
            return tempCurrentCroppedCanvas;
        }
    }
    return null;
}

function assignCroppedToSide(side) {
    if (activeIndex === -1 && imageArray.length > 0) {
        setActiveImage(0);
    }
    let croppedCanvas = getOrGenerateCroppedCanvas();
    if (!croppedCanvas && imageArray.length > 0) {
        setActiveImage(activeIndex >= 0 ? activeIndex : 0);
        croppedCanvas = getOrGenerateCroppedCanvas();
    }
    if (!croppedCanvas) { 
        showStudioNotice("Please upload or select an image first!", "err"); 
        return; 
    }
    let targetHolder = document.createElement('canvas'); 
    targetHolder.width = croppedCanvas.width; 
    targetHolder.height = croppedCanvas.height;
    targetHolder.getContext('2d').drawImage(croppedCanvas, 0, 0);
    
    let btn = document.getElementById(side === 'left' ? 'btn-assign-left' : 'btn-assign-right');
    if (side === 'left') { 
        idLeftCanvas = targetHolder; 
        if (!idRightCanvas) {
            activeSlot = 'right'; // Auto-advance to Slot 2
        } else {
            activeSlot = 'left';
        }
        if (btn) {
            btn.style.borderColor = '#1fd1f9'; 
            setTimeout(() => { btn.style.borderColor = ''; }, 600); 
        }
    } else { 
        idRightCanvas = targetHolder; 
        if (!idLeftCanvas) {
            activeSlot = 'left'; // Auto-advance to Slot 1
        } else {
            activeSlot = 'right';
        }
        if (btn) {
            btn.style.borderColor = '#b621fe'; 
            setTimeout(() => { btn.style.borderColor = ''; }, 600); 
        }
    }
    let s2 = document.getElementById('screen2-title');
    if (s2) s2.innerText = "ID Slots Preview"; 
    drawIDPreviewComposite();
    saveStudioToDB('ID');
}

const MAX_STUDIO_INPUT_DIM = 1280;
const MAX_CV_INPUT_DIM = 1050;
const MAX_LIVE_PREVIEW_DIM = 440;

function makeStudioThumbDataUrl(sourceEl, maxDim = 150) {
    try {
        const w = sourceEl.naturalWidth || sourceEl.width || 1;
        const h = sourceEl.naturalHeight || sourceEl.height || 1;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const tw = Math.max(1, Math.round(w * scale));
        const th = Math.max(1, Math.round(h * scale));
        const tc = document.createElement('canvas');
        tc.width = tw;
        tc.height = th;
        const tctx = tc.getContext('2d');
        if (!tctx) return '';
        tctx.fillStyle = '#ffffff';
        tctx.fillRect(0, 0, tw, th);
        tctx.drawImage(sourceEl, 0, 0, tw, th);
        const url = tc.toDataURL('image/jpeg', 0.72);
        tc.width = 1;
        tc.height = 1;
        return url;
    } catch (_) {
        return '';
    }
}

let _studioNormWorker = null;
let _studioNormWorkerFailed = false;
let _studioNormWorkerSeq = 0;

function getStudioNormalizeWorker() {
    if (_studioNormWorkerFailed) return null;
    if (_studioNormWorker) return _studioNormWorker;
    if (typeof Worker !== 'function' || typeof OffscreenCanvas !== 'function' || typeof createImageBitmap !== 'function') {
        _studioNormWorkerFailed = true;
        return null;
    }
    try {
        const workerCode = `
            self.onmessage = async function(ev) {
                const { id, file, maxDim, thumbMax, quality, outputMime, skipFill, skipIfWithinLimit, skipThumb } = ev.data || {};
                let bm = null;
                let resized = null;
                try {
                    try {
                        bm = await createImageBitmap(file, { imageOrientation: 'from-image' });
                    } catch (_) {
                        bm = await createImageBitmap(file);
                    }
                    const rawW = bm.width || 1;
                    const rawH = bm.height || 1;
                    const maxSide = Math.max(rawW, rawH);
                    if (skipIfWithinLimit && maxSide <= maxDim) {
                        self.postMessage({ id, ok: true, skipped: true, width: rawW, height: rawH });
                        return;
                    }
                    let targetW = rawW;
                    let targetH = rawH;
                    let drawSrc = bm;
                    if (maxSide > maxDim) {
                        const s = maxDim / maxSide;
                        targetW = Math.max(1, Math.round(rawW * s));
                        targetH = Math.max(1, Math.round(rawH * s));
                        try {
                            resized = await createImageBitmap(file, {
                                imageOrientation: 'from-image',
                                resizeWidth: targetW,
                                resizeHeight: targetH,
                                resizeQuality: 'high'
                            });
                            drawSrc = resized;
                        } catch (_) {}
                    }
                    const oc = new OffscreenCanvas(targetW, targetH);
                    const ctx = oc.getContext('2d');
                    if (!skipFill) {
                        ctx.fillStyle = '#ffffff';
                        ctx.fillRect(0, 0, targetW, targetH);
                    }
                    ctx.imageSmoothingEnabled = true;
                    ctx.imageSmoothingQuality = 'medium';
                    ctx.drawImage(drawSrc, 0, 0, targetW, targetH);
                    const mime = outputMime || 'image/jpeg';
                    const convertOpts = mime === 'image/png' ? { type: mime } : { type: mime, quality: quality || 0.86 };
                    const normBlob = await oc.convertToBlob(convertOpts);

                    let thumbUrl = '';
                    if (!skipThumb) {
                        try {
                            const ts = Math.min(1, (thumbMax || 150) / Math.max(targetW, targetH));
                            const tw = Math.max(1, Math.round(targetW * ts));
                            const th = Math.max(1, Math.round(targetH * ts));
                            const tc = new OffscreenCanvas(tw, th);
                            const tctx = tc.getContext('2d');
                            tctx.fillStyle = '#ffffff';
                            tctx.fillRect(0, 0, tw, th);
                            tctx.drawImage(oc, 0, 0, tw, th);
                            const tBlob = await tc.convertToBlob({ type: 'image/jpeg', quality: 0.72 });
                            if (typeof FileReaderSync === 'function') {
                                thumbUrl = new FileReaderSync().readAsDataURL(tBlob);
                            }
                        } catch (_) {}
                    }

                    self.postMessage({ id, ok: true, normBlob, thumbUrl, width: targetW, height: targetH });
                } catch (err) {
                    self.postMessage({ id, ok: false, error: err ? String(err.message || err) : 'worker error' });
                } finally {
                    try { if (resized && typeof resized.close === 'function') resized.close(); } catch (_) {}
                    try { if (bm && typeof bm.close === 'function') bm.close(); } catch (_) {}
                }
            };
        `;
        const blobUrl = URL.createObjectURL(new Blob([workerCode], { type: 'application/javascript' }));
        _studioNormWorker = new Worker(blobUrl);
        try { URL.revokeObjectURL(blobUrl); } catch (_) {}
        _studioNormWorker.onerror = () => {
            _studioNormWorkerFailed = true;
            _studioNormWorker = null;
        };
        return _studioNormWorker;
    } catch (_) {
        _studioNormWorkerFailed = true;
        return null;
    }
}

function normalizeImageViaWorker(file, maxDim, thumbMax = 150, quality = 0.86, extraOpts = null) {
    const worker = getStudioNormalizeWorker();
    if (!worker) return Promise.resolve(null);
    return new Promise((resolve) => {
        const reqId = ++_studioNormWorkerSeq;
        const timer = setTimeout(() => {
            worker.removeEventListener('message', onMsg);
            resolve(null);
        }, 20000);
        const onMsg = (ev) => {
            const d = ev.data;
            if (!d || d.id !== reqId) return;
            clearTimeout(timer);
            worker.removeEventListener('message', onMsg);
            if (!d.ok) return resolve(null);
            if (d.skipped) return resolve({ skipped: true, width: d.width, height: d.height });
            resolve(d.normBlob ? { normBlob: d.normBlob, thumbUrl: d.thumbUrl || '', width: d.width, height: d.height } : null);
        };
        worker.addEventListener('message', onMsg);
        try {
            worker.postMessage(Object.assign({ id: reqId, file, maxDim, thumbMax, quality }, extraOpts || {}));
        } catch (_) {
            clearTimeout(timer);
            worker.removeEventListener('message', onMsg);
            resolve(null);
        }
    });
}
window._svtNormalizeImageWorker = normalizeImageViaWorker;

async function normalizeStudioImageFile(file) {
    const workerRes = await normalizeImageViaWorker(file, MAX_STUDIO_INPUT_DIM, 150, 0.86);
    if (workerRes && workerRes.normBlob) {
        const objUrl = URL.createObjectURL(workerRes.normBlob);
        try {
            const cleanImg = await new Promise((resolve, reject) => {
                const im = new Image();
                im.decoding = 'async';
                im.onload = () => resolve(im);
                im.onerror = () => reject(new Error('Failed to load worker normalized image'));
                im.src = objUrl;
            });
            return {
                element: cleanImg,
                blob: workerRes.normBlob,
                objectUrl: objUrl,
                thumbUrl: workerRes.thumbUrl || makeStudioThumbDataUrl(cleanImg, 150)
            };
        } catch (_) {
            try { URL.revokeObjectURL(objUrl); } catch (_) {}
        }
    }

    let bitmap = null;
    let objUrl = null;
    try {
        let srcDrawable = null;
        let rawW = 1;
        let rawH = 1;

        if (typeof createImageBitmap === 'function') {
            try {
                bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
                rawW = bitmap.width || 1;
                rawH = bitmap.height || 1;
                srcDrawable = bitmap;
            } catch (_) {
                try {
                    bitmap = await createImageBitmap(file);
                    rawW = bitmap.width || 1;
                    rawH = bitmap.height || 1;
                    srcDrawable = bitmap;
                } catch (_) {
                    bitmap = null;
                }
            }
        }

        if (!srcDrawable) {
            objUrl = URL.createObjectURL(file);
            const decodedImg = await new Promise((resolve, reject) => {
                const im = new Image();
                im.decoding = 'async';
                im.onload = () => resolve(im);
                im.onerror = () => reject(new Error('Failed to decode uploaded image'));
                im.src = objUrl;
            });
            rawW = decodedImg.naturalWidth || decodedImg.width || 1;
            rawH = decodedImg.naturalHeight || decodedImg.height || 1;
            srcDrawable = decodedImg;
        }

        const maxSide = Math.max(rawW, rawH);
        let targetW = rawW;
        let targetH = rawH;
        if (maxSide > MAX_STUDIO_INPUT_DIM) {
            const finalScale = MAX_STUDIO_INPUT_DIM / maxSide;
            targetW = Math.max(1, Math.round(rawW * finalScale));
            targetH = Math.max(1, Math.round(rawH * finalScale));

            // Off-thread browser-native downscaling avoids main-thread multi-step canvas stalls
            if (typeof createImageBitmap === 'function') {
                try {
                    const resizedBm = await createImageBitmap(file, {
                        imageOrientation: 'from-image',
                        resizeWidth: targetW,
                        resizeHeight: targetH,
                        resizeQuality: 'high'
                    });
                    if (bitmap && typeof bitmap.close === 'function') {
                        try { bitmap.close(); } catch (_) {}
                    }
                    bitmap = resizedBm;
                    srcDrawable = resizedBm;
                } catch (_) {
                    // Fallback cleanly to single-pass draw below using existing bitmap/image
                }
            }
        }

        const outCanvas = document.createElement('canvas');
        outCanvas.width = targetW;
        outCanvas.height = targetH;
        const octx = outCanvas.getContext('2d');
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, targetW, targetH);
        octx.imageSmoothingEnabled = true;
        octx.imageSmoothingQuality = 'medium';
        octx.drawImage(srcDrawable, 0, 0, targetW, targetH);
        if (bitmap && typeof bitmap.close === 'function') {
            try { bitmap.close(); } catch (_) {}
            bitmap = null;
        }

        await new Promise(r => setTimeout(r, 0));
        const thumbUrl = makeStudioThumbDataUrl(outCanvas, 150);
        const normBlob = await canvasToBlobAsync(outCanvas, 'image/jpeg', 0.86);
        let finalObjectUrl = null;
        let finalSrc = '';
        if (normBlob) {
            finalObjectUrl = URL.createObjectURL(normBlob);
            finalSrc = finalObjectUrl;
        } else {
            finalSrc = outCanvas.toDataURL('image/jpeg', 0.86);
        }
        outCanvas.width = 1;
        outCanvas.height = 1;

        const cleanImg = await new Promise((resolve, reject) => {
            const im = new Image();
            im.decoding = 'async';
            im.onload = () => resolve(im);
            im.onerror = () => reject(new Error('Failed to load normalized image'));
            im.src = finalSrc;
        });

        return { element: cleanImg, blob: normBlob || null, objectUrl: finalObjectUrl, thumbUrl };
    } finally {
        if (bitmap && typeof bitmap.close === 'function') {
            try { bitmap.close(); } catch (_) {}
        }
        if (objUrl) {
            URL.revokeObjectURL(objUrl);
        }
    }
}

let _studioUploadBusy = false;
async function handleStudioUploadedFiles(fileList) {
    const files = Array.from(fileList || []).filter(Boolean);
    if (!files.length) return;
    if (_studioUploadBusy) {
        showStudioNotice('Still processing previous upload… please wait a moment.', 'info');
        return;
    }
    _studioUploadBusy = true;
    dbLoaded = true;
    const prevLength = imageArray.length;
    let firstPreviewShown = false;
    try {
        for (let i = 0; i < files.length; i++) {
            const file = files[i];
            if (files.length > 1) {
                showStudioNotice(`Preparing image ${i + 1} of ${files.length}…`, 'info');
            }
            try {
                const fname = String(file.name || '');
                if (file.type === "application/pdf" || /\.pdf$/i.test(fname)) {
                    await processPdfFile(file);
                } else if (
                    (file.type && file.type.startsWith('image/')) ||
                    /\.(jpe?g|png|webp|bmp|gif|avif|tiff?|svg|heic|heif)$/i.test(fname) ||
                    (!file.type && file.size > 0)
                ) {
                    const normalized = await normalizeStudioImageFile(file);
                    if (normalized && normalized.element) {
                        imageArray.push({
                            id: Date.now() + Math.random(),
                            name: fname || `document_${imageArray.length + 1}.jpg`,
                            element: normalized.element,
                            blob: normalized.blob || null,
                            objectUrl: normalized.objectUrl || null,
                            thumbUrl: normalized.thumbUrl,
                            rotation: 0,
                            corners: null,
                            processedCanvas: null,
                            contrast: 1.0,
                            brightness: 0,
                            saturation: 1.0,
                            sharpness: 0,
                            shadowRemoval: false,
                            filterMode: 'GRAYSCALE'
                        });
                    }
                } else {
                    showStudioNotice(`Unsupported file skipped: ${fname || 'unknown'}`, 'err');
                }
            } catch (err) {
                console.warn('File upload error:', err);
                showStudioNotice(`Could not load "${file.name || 'file'}". Please try another image or PDF.`, 'err');
            }
            rebuildGalleryStrip();
            if (!firstPreviewShown && prevLength === 0 && imageArray.length > 0) {
                firstPreviewShown = true;
                setActiveImage(0);
                updateButtonStates();
            }
            await new Promise(r => setTimeout(r, 14));
        }

        rebuildGalleryStrip();
        if (imageArray.length > prevLength) {
            if (!firstPreviewShown) {
                const targetIdx = prevLength === 0 ? 0 : prevLength;
                setActiveImage(targetIdx);
            }
            showStudioNotice(`Loaded ${imageArray.length - prevLength} file(s) ready for enhancement.`, 'ok');
        }
        updateButtonStates();
        scheduleStudioDBSave(250);
    } finally {
        _studioUploadBusy = false;
    }
}
window.handleStudioUploadedFiles = handleStudioUploadedFiles;
window.handleStudioFileInputChange = async function(inputEl) {
    if (!inputEl || !inputEl.files || !inputEl.files.length) return;
    const selected = Array.from(inputEl.files);
    inputEl.value = '';
    await handleStudioUploadedFiles(selected);
};

onDomReady(() => {
    const fileInput = document.getElementById('file-input');
    if (fileInput && !fileInput.getAttribute('onchange') && fileInput.dataset.studioBound !== '1') {
        fileInput.dataset.studioBound = '1';
        fileInput.addEventListener('change', async function(e) {
            if (!e.target.files || !e.target.files.length) return;
            const selected = Array.from(e.target.files);
            e.target.value = '';
            await handleStudioUploadedFiles(selected);
        });
    }

    const dropTargets = [
        document.querySelector('#enhancer-main-workspace .upload-btn'),
        document.getElementById('viewport-src'),
        document.getElementById('src-empty-msg')
    ].filter(Boolean);
    dropTargets.forEach(zone => {
        if (zone.dataset.studioDropBound === '1') return;
        zone.dataset.studioDropBound = '1';
        zone.addEventListener('dragover', (e) => {
            e.preventDefault();
            zone.classList.add('dragover');
        });
        zone.addEventListener('dragleave', () => {
            zone.classList.remove('dragover');
        });
        zone.addEventListener('drop', async (e) => {
            e.preventDefault();
            zone.classList.remove('dragover');
            if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) {
                await handleStudioUploadedFiles(e.dataTransfer.files);
            }
        });
    });
});

async function processPdfFile(file) {
    if ((typeof window.pdfjsLib === 'undefined' || !window.pdfjsLib) && window.SmartVleLibs && typeof window.SmartVleLibs.loadPdfJs === 'function') {
        try {
            await window.SmartVleLibs.loadPdfJs();
        } catch (err) {
            showStudioNotice((err && err.message) ? err.message : 'PDF reader engine failed to load from CDN. Please check your connection and try again.', 'err');
            return false;
        }
    }
    if (typeof pdfjsLib === 'undefined' || !pdfjsLib) {
        showStudioNotice('PDF reader engine (PDF.js) is unavailable. Please check your network and retry.', 'err');
        return false;
    }
    return new Promise((resolve) => {
        let reader = new FileReader();
        reader.onload = async function(e) {
            try {
                let typedarray = new Uint8Array(e.target.result);
                let attempts = 0;
                let loadingTask = pdfjsLib.getDocument({
                    data: typedarray,
                    onPassword: (updatePassword, reason) => {
                        attempts++;
                        if (attempts > 3) {
                            updatePassword(new Error('Password attempts exceeded'));
                            return;
                        }
                        const titleText = reason === 1 ? 'Password Protected PDF' : 'Incorrect PDF Password';
                        const subText = reason === 1
                            ? `Enter the password to open "${file.name}":`
                            : `Incorrect password for "${file.name}". Try again:`;
                        promptStudioTextDialog(titleText, subText, '', true).then((pwd) => {
                            if (pwd !== null && pwd !== '') {
                                updatePassword(pwd);
                            } else {
                                updatePassword(new Error('Password entry cancelled'));
                            }
                        });
                    }
                });
                let pdf = await loadingTask.promise;
                for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
                    let page = await pdf.getPage(pageNum);
                    let baseViewport = page.getViewport({ scale: 1.0 });
                    let safePdfScale = Math.min(1.35, MAX_STUDIO_INPUT_DIM / Math.max(1, baseViewport.width, baseViewport.height));
                    let viewport = page.getViewport({ scale: Math.max(0.35, safePdfScale) });
                    let canvas = document.createElement('canvas');
                    canvas.width = Math.max(1, Math.round(viewport.width));
                    canvas.height = Math.max(1, Math.round(viewport.height));
                    let pctx = canvas.getContext('2d');
                    pctx.fillStyle = '#ffffff';
                    pctx.fillRect(0, 0, canvas.width, canvas.height);
                    await page.render({ canvasContext: pctx, viewport: viewport }).promise;
                    let thumbUrl = makeStudioThumbDataUrl(canvas, 150);
                    let pageBlob = await canvasToBlobAsync(canvas, 'image/jpeg', 0.90);
                    let pageObjUrl = pageBlob ? URL.createObjectURL(pageBlob) : null;
                    let pageSrc = pageObjUrl || canvas.toDataURL('image/jpeg', 0.90);
                    
                    let img = new Image();
                    img.decoding = 'async';
                    await new Promise((imgResolve) => {
                        img.onload = () => { 
                            imageArray.push({ 
                                id: Date.now() + Math.random(), 
                                name: `${file.name}_p${pageNum}`, 
                                element: img,
                                blob: pageBlob || null,
                                objectUrl: pageObjUrl,
                                thumbUrl,
                                rotation: 0, 
                                corners: null, 
                                processedCanvas: null,
                                contrast: 1.0,
                                brightness: 0,
                                saturation: 1.0,
                                sharpness: 0,
                                shadowRemoval: false,
                                filterMode: 'GRAYSCALE'
                            }); 
                            imgResolve(); 
                        };
                        img.onerror = () => {
                            if (pageObjUrl) { try { URL.revokeObjectURL(pageObjUrl); } catch (_) {} }
                            imgResolve();
                        };
                        img.src = pageSrc;
                    });
                    canvas.width = 1;
                    canvas.height = 1;
                    await new Promise(r => setTimeout(r, 15));
                }
            } catch (err) { 
                console.error("PDF Processing Error:", err); 
            }
            resolve();
        };
        reader.onerror = () => resolve();
        reader.readAsArrayBuffer(file);
    });
}

function rebuildGalleryStrip() {
    let strip = document.getElementById('gallery-strip'); 
    if (!strip) return;
    strip.innerHTML = '';
    let countEl = document.getElementById('gallery-count');
    if (countEl) countEl.innerText = `${imageArray.length} IMG`;

    if (imageArray.length === 0) { 
        let emptyDiv = document.createElement('div');
        emptyDiv.style.cssText = 'color: var(--text-muted); font-size: 13px; text-align: center; padding: 20px 8px;';
        emptyDiv.innerText = 'No files loaded.';
        strip.appendChild(emptyDiv);
        return; 
    }
    imageArray.forEach((imgObj, idx) => {
        let box = document.createElement('div'); 
        box.className = `thumb-box ${idx === activeIndex ? 'active' : ''}`; 
        box.onclick = () => setActiveImage(idx);
        
        let imgEl = document.createElement('img'); 
        if (!imgObj.thumbUrl && imgObj.element) {
            imgObj.thumbUrl = makeStudioThumbDataUrl(imgObj.element, 150);
        }
        imgEl.src = imgObj.thumbUrl || (imgObj.element ? imgObj.element.src : '');
        imgEl.decoding = 'async';
        
        let deleteBtn = document.createElement('button'); 
        deleteBtn.className = 'thumb-delete'; 
        deleteBtn.innerHTML = '&times;';
        deleteBtn.onclick = (e) => { 
            e.stopPropagation(); 
            deleteImage(idx); 
        };
        
        box.appendChild(deleteBtn); 
        box.appendChild(imgEl); 
        strip.appendChild(box);
    });
}

function deleteImage(idx) {
    if (idx < 0 || idx >= imageArray.length) return;

    // Cancel any queued transform or delayed save before mutating array state
    studioSessionToken++;
    clearTimeout(transformTimer); transformTimer = null;
    clearTimeout(fullResTransformTimer); fullResTransformTimer = null;
    clearTimeout(studioDBSaveTimer); studioDBSaveTimer = null;
    if (liveTransformFrame) {
        cancelAnimationFrame(liveTransformFrame);
        liveTransformFrame = null;
    }

    if (idx !== activeIndex && activeIndex >= 0 && activeIndex < imageArray.length) {
        saveCurrentActiveImageState();
    }

    const removed = imageArray.splice(idx, 1)[0];
    if (removed) {
        if (removed.processedCanvas) {
            removed.processedCanvas.width = 1;
            removed.processedCanvas.height = 1;
            removed.processedCanvas = null;
        }
        if (removed.objectUrl) {
            try { URL.revokeObjectURL(removed.objectUrl); } catch (_) {}
            removed.objectUrl = null;
        }
        removed.blob = null;
        removed.element = null;
    }

    const fileInput = document.getElementById('file-input');
    if (fileInput) fileInput.value = '';

    if (imageArray.length === 0) {
        activeIndex = -1;
        tempCurrentCroppedCanvas = null;
        corners = null;
        if (typeof docStudioState !== 'undefined') {
            docStudioState.activeIndex = -1;
            docStudioState.corners = null;
            docStudioState.tempCurrentCroppedCanvas = null;
        }
        if (typeof idStudioState !== 'undefined') {
            idStudioState.activeIndex = -1;
            idStudioState.corners = null;
            idStudioState.tempCurrentCroppedCanvas = null;
        }

        let cSrc = document.getElementById('canvas-src');
        let cDst = document.getElementById('canvas-dst');
        let cHidden = document.getElementById('canvas-hidden');
        if (cSrc) {
            let ctx = cSrc.getContext('2d');
            if (ctx) ctx.clearRect(0, 0, cSrc.width, cSrc.height);
            cSrc.width = 1; cSrc.height = 1;
            cSrc.style.width = '0px'; cSrc.style.height = '0px';
            cSrc.style.display = 'none';
        }
        let containerSrc = document.getElementById('container-src');
        if (containerSrc) containerSrc.style.display = 'none';
        let srcEmptyMsg = document.getElementById('src-empty-msg');
        if (srcEmptyMsg) srcEmptyMsg.style.display = 'flex';

        if (currentMode === 'DOC') {
            if (cDst) {
                let ctx = cDst.getContext('2d');
                if (ctx) ctx.clearRect(0, 0, cDst.width, cDst.height);
                cDst.width = 1; cDst.height = 1;
                cDst.style.width = '0px'; cDst.style.height = '0px';
                cDst.style.display = 'none';
            }
            let docDstEmptyMsg = document.getElementById('doc-dst-empty-msg');
            if (docDstEmptyMsg) docDstEmptyMsg.style.display = 'flex';
            let badgeSrc = document.getElementById('badge-src-dim');
            if (badgeSrc) badgeSrc.innerText = "A4 / Source View";
            let badgeDst = document.getElementById('badge-dst-dim');
            if (badgeDst) badgeDst.innerText = "Scanned Output View";
        } else if (currentMode === 'ID') {
            let badgeSrc = document.getElementById('badge-src-dim');
            if (badgeSrc) badgeSrc.innerText = "Source Card View";
            drawIDPreviewComposite();
        }

        if (cHidden) {
            let ctx = cHidden.getContext('2d');
            if (ctx) ctx.clearRect(0, 0, cHidden.width, cHidden.height);
            cHidden.width = 1; cHidden.height = 1;
        }
        ['tl', 'tr', 'br', 'bl'].forEach(pt => {
            let el = document.getElementById('pt-' + pt);
            if (el) el.style.display = 'none';
        });
        let polygon = document.getElementById('crop-polygon');
        if (polygon) polygon.setAttribute('points', '');
    } else {
        let nextIdx = activeIndex;
        if (idx < activeIndex) {
            nextIdx = activeIndex - 1;
        } else if (nextIdx >= imageArray.length) {
            nextIdx = imageArray.length - 1;
        }
        if (nextIdx < 0) nextIdx = 0;
        // Reset activeIndex temporarily so setActiveImage does not overwrite target item with stale state
        activeIndex = -1;
        setActiveImage(nextIdx);
    }
    rebuildGalleryStrip();
    updateButtonStates();
    saveStudioToDB(currentMode);
}

function updateButtonStates() {
    let disabled = imageArray.length === 0;
    ['btn-optimize-all', 'btn-effect-threshold', 'btn-effect-grayscale', 'btn-effect-color', 'btn-effect-enhance', 'btn-shadow-removal', 'btn-save-img', 'btn-save-pdf', 'btn-save-bucket', 'btn-print-doc', 'btn-doc-send-to'].forEach(id => {
        let el = document.getElementById(id);
        if (el) el.disabled = disabled;
    });
}

function renderRotatedOriginalToCanvas(imgObj) {
    let tempCanvas = document.createElement('canvas'); 
    let tempCtx = tempCanvas.getContext('2d'); 
    let img = imgObj.element;
    if (imgObj.rotation === 90 || imgObj.rotation === 270) { 
        tempCanvas.width = img.height; 
        tempCanvas.height = img.width; 
    } else { 
        tempCanvas.width = img.width; 
        tempCanvas.height = img.height; 
    }
    tempCtx.fillStyle = '#ffffff';
    tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
    tempCtx.translate(tempCanvas.width / 2, tempCanvas.height / 2); 
    tempCtx.rotate((imgObj.rotation * Math.PI) / 180); 
    tempCtx.drawImage(img, -img.width / 2, -img.height / 2);
    return tempCanvas;
}

function saveCurrentActiveImageState() {
    if (activeIndex !== -1 && imageArray[activeIndex]) {
        let curr = imageArray[activeIndex];
        let sc = document.getElementById('slider-contrast');
        let sb = document.getElementById('slider-brightness');
        let ss = document.getElementById('slider-saturation');
        let sh = document.getElementById('slider-sharpness');
        if (sc) curr.contrast = parseFloat(sc.value);
        if (sb) curr.brightness = parseInt(sb.value, 10);
        if (ss) curr.saturation = parseFloat(ss.value);
        if (sh) curr.sharpness = parseFloat(sh.value);
        curr.shadowRemoval = shadowRemovalActive;
        curr.filterMode = filterMode;
        let rot = document.getElementById('control-rotation');
        if (rot) curr.rotation = parseInt(rot.value, 10);
        
        let canvasSrc = document.getElementById('canvas-src');
        if (canvasSrc && corners && isValidCornerQuad(corners)) {
            let displayW = parseFloat(canvasSrc.style.width) || canvasSrc.width;
            let displayH = parseFloat(canvasSrc.style.height) || canvasSrc.height;
            if (displayW > 10 && displayH > 10) {
                curr.corners = {
                    tl: { x: corners.tl.x / displayW, y: corners.tl.y / displayH },
                    tr: { x: corners.tr.x / displayW, y: corners.tr.y / displayH },
                    br: { x: corners.br.x / displayW, y: corners.br.y / displayH },
                    bl: { x: corners.bl.x / displayW, y: corners.bl.y / displayH }
                };
                curr.cornersDisplayDim = { w: displayW, h: displayH };
            }
        }
    }
}

function setActiveImage(idx) {
    if (idx < 0 || idx >= imageArray.length) return;
    if (activeIndex !== idx && activeIndex >= 0 && activeIndex < imageArray.length) {
        saveCurrentActiveImageState();
    }
    activeIndex = idx;
    let imgObj = imageArray[activeIndex];

    const rotAngle = Number(imgObj.rotation) || 0;
    let rotatedCanvas = null;
    let srcDrawable = imgObj.element;
    let origW = (imgObj.element && (imgObj.element.naturalWidth || imgObj.element.width)) || 1;
    let origH = (imgObj.element && (imgObj.element.naturalHeight || imgObj.element.height)) || 1;

    if (rotAngle !== 0) {
        rotatedCanvas = renderRotatedOriginalToCanvas(imgObj);
        srcDrawable = rotatedCanvas;
        origW = rotatedCanvas.width;
        origH = rotatedCanvas.height;
    }

    let canvasSrc = document.getElementById('canvas-src');
    if (canvasSrc) canvasSrc.style.display = 'block';
    let containerSrc = document.getElementById('container-src');
    if (containerSrc) containerSrc.style.display = 'inline-block';
    let srcEmptyMsg = document.getElementById('src-empty-msg');
    if (srcEmptyMsg) srcEmptyMsg.style.display = 'none';

    let viewportSrc = document.getElementById('viewport-src');
    let vpW = viewportSrc && viewportSrc.clientWidth > 100 ? viewportSrc.clientWidth : 500;
    let vpH = viewportSrc && viewportSrc.clientHeight > 100 ? viewportSrc.clientHeight : 500;
    let maxDisplayW = Math.max(200, vpW - 32);
    let maxDisplayH = Math.max(200, vpH - 32);
    let scale = Math.min(1.0, maxDisplayW / origW, maxDisplayH / origH);
    let displayW = Math.max(150, Math.round(origW * scale));
    let displayH = Math.max(150, Math.round(origH * scale));

    let previewW = Math.min(origW, Math.max(displayW, Math.round(origW * 0.70)));
    let previewH = Math.min(origH, Math.max(displayH, Math.round(origH * 0.70)));

    if (canvasSrc) {
        canvasSrc.width = previewW;
        canvasSrc.height = previewH;
        canvasSrc.style.width = displayW + 'px';
        canvasSrc.style.height = displayH + 'px';
        let ctx = canvasSrc.getContext('2d');
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'low';
        ctx.drawImage(srcDrawable, 0, 0, previewW, previewH);
    }

    if (rotatedCanvas) {
        rotatedCanvas.width = 1;
        rotatedCanvas.height = 1;
        rotatedCanvas = null;
    }

    zoomSrc = 1.0; panSrc = { x: 0, y: 0 }; updateContainerTransform('src');
    zoomDst = 1.0; panDst = { x: 0, y: 0 }; updateContainerTransform('dst');
    let badgeSrc = document.getElementById('badge-src-dim');
    if (badgeSrc) badgeSrc.innerText = `Original: ${origW}x${origH} | Preview: ${previewW}x${previewH}`;
    let badgeDst = document.getElementById('badge-dst-dim');
    if (badgeDst) badgeDst.innerText = currentMode === 'ID' ? "ISO CR80 Slot Preview" : "Output Preview (High-Res)";

    // Restore sliders, filter, and corners BEFORE generating instant output preview
    const rotEl = document.getElementById('control-rotation');
    if (rotEl) rotEl.value = imgObj.rotation !== undefined ? imgObj.rotation : 0;
    const scEl = document.getElementById('slider-contrast');
    if (scEl) scEl.value = imgObj.contrast !== undefined ? imgObj.contrast : 1.0;
    const sbEl = document.getElementById('slider-brightness');
    if (sbEl) sbEl.value = imgObj.brightness !== undefined ? imgObj.brightness : 0;
    const ssEl = document.getElementById('slider-saturation');
    if (ssEl) ssEl.value = imgObj.saturation !== undefined ? imgObj.saturation : 1.0;
    const shEl = document.getElementById('slider-sharpness');
    if (shEl) shEl.value = imgObj.sharpness !== undefined ? imgObj.sharpness : 0.0;

    shadowRemovalActive = !!imgObj.shadowRemoval;
    let btnSr = document.getElementById('btn-shadow-removal');
    if (btnSr) {
        btnSr.innerText = `Shadow: ${shadowRemovalActive ? 'ON' : 'OFF'}`;
        btnSr.classList.toggle('active', shadowRemovalActive);
    }
    setFilterMode(imgObj.filterMode || 'GRAYSCALE', { skipTransform: true });
    updateSlidersLive({ skipTransform: true });

    let hasLoadedValidCorners = false;
    if (imgObj.corners && imgObj.corners.tl && imgObj.corners.tr && imgObj.corners.br && imgObj.corners.bl) {
        let isNormalized = true;
        ['tl', 'tr', 'br', 'bl'].forEach(pt => {
            if (imgObj.corners[pt] && (imgObj.corners[pt].x > 1.0 || imgObj.corners[pt].y > 1.0)) {
                isNormalized = false;
            }
        });

        let candidateCorners;
        if (isNormalized) {
            candidateCorners = {
                tl: { x: imgObj.corners.tl.x * displayW, y: imgObj.corners.tl.y * displayH },
                tr: { x: imgObj.corners.tr.x * displayW, y: imgObj.corners.tr.y * displayH },
                br: { x: imgObj.corners.br.x * displayW, y: imgObj.corners.br.y * displayH },
                bl: { x: imgObj.corners.bl.x * displayW, y: imgObj.corners.bl.y * displayH }
            };
        } else {
            candidateCorners = JSON.parse(JSON.stringify(imgObj.corners));
            if (imgObj.cornersDisplayDim && (imgObj.cornersDisplayDim.w !== displayW || imgObj.cornersDisplayDim.h !== displayH)) {
                let ratioW = displayW / imgObj.cornersDisplayDim.w;
                let ratioH = displayH / imgObj.cornersDisplayDim.h;
                ['tl', 'tr', 'br', 'bl'].forEach(pt => {
                    candidateCorners[pt].x = Math.round(candidateCorners[pt].x * ratioW);
                    candidateCorners[pt].y = Math.round(candidateCorners[pt].y * ratioH);
                });
            }
        }
        if (isValidCornerQuad(candidateCorners)) {
            corners = candidateCorners;
            clampCornersToCanvas(displayW, displayH);
            hasLoadedValidCorners = true;
        }
    }

    if (!hasLoadedValidCorners) {
        initPointersStandard(displayW, displayH);
    }

    updatePointerDOM();

    // Instant lightweight placeholder (<2ms) until cooperative hidden-canvas + transform complete
    if (imgObj.processedCanvas) {
        tempCurrentCroppedCanvas = imgObj.processedCanvas;
    } else if (canvasSrc) {
        const fastPreview = document.createElement('canvas');
        fastPreview.width = Math.max(10, Math.min(previewW, MAX_LIVE_PREVIEW_DIM));
        fastPreview.height = Math.max(10, Math.min(previewH, Math.round(fastPreview.width * (previewH / Math.max(1, previewW)))));
        const fctx = fastPreview.getContext('2d');
        fctx.imageSmoothingEnabled = true;
        fctx.imageSmoothingQuality = 'low';
        fctx.drawImage(canvasSrc, 0, 0, fastPreview.width, fastPreview.height);
        fastPreview._isPlaceholder = true;
        tempCurrentCroppedCanvas = fastPreview;
    }

    if (currentMode === 'ID') {
        if (!activeSlot) {
            if (!idLeftCanvas) activeSlot = 'left';
            else if (!idRightCanvas) activeSlot = 'right';
            else activeSlot = 'left';
        } else if (idLeftCanvas && !idRightCanvas && activeSlot === 'left') {
            activeSlot = 'right';
        }
        let s2 = document.getElementById('screen2-title');
        if (s2) s2.innerText = "ID Slots Preview";
        drawIDPreviewComposite();
    } else {
        let canvasDst = document.getElementById('canvas-dst');
        if (canvasDst) {
            canvasDst.style.display = 'block';
            canvasDst.width = previewW;
            canvasDst.height = previewH;
            canvasDst.style.width = displayW + 'px';
            canvasDst.style.height = displayH + 'px';
            let dstCtx = canvasDst.getContext('2d');
            dstCtx.imageSmoothingEnabled = true;
            dstCtx.imageSmoothingQuality = 'low';
            if (tempCurrentCroppedCanvas) {
                dstCtx.drawImage(tempCurrentCroppedCanvas, 0, 0, previewW, previewH);
            }
        }
        let docDstEmptyMsg = document.getElementById('doc-dst-empty-msg');
        if (docDstEmptyMsg) docDstEmptyMsg.style.display = 'none';
    }

    const activeToken = ++studioSessionToken;
    const activeTargetObj = imgObj;
    setTimeout(() => {
        if (activeToken !== studioSessionToken || imageArray[activeIndex] !== activeTargetObj) return;
        rebuildGalleryStrip();
        syncHiddenCanvasForImage(activeTargetObj);
        scheduleLiveTransform(16, { isLive: false });
    }, 0);
}

function initPointersStandard(w, h) {
    let targetW = (typeof w === 'number' && w > 10) ? w : 400;
    let targetH = (typeof h === 'number' && h > 10) ? h : 400;
    corners = {
        tl: { x: 0, y: 0 }, 
        tr: { x: targetW, y: 0 }, 
        br: { x: targetW, y: targetH }, 
        bl: { x: 0, y: targetH }
    };
}

function clampCornersToCanvas(w, h, opts) {
    let pts = ['tl', 'tr', 'br', 'bl'];
    let missing = !corners || pts.some(pt => !corners[pt] || !isFinite(corners[pt].x) || !isFinite(corners[pt].y));
    if (missing || (!(opts && opts.skipValidityReset) && !isValidCornerQuad(corners))) {
        initPointersStandard(w, h);
        return;
    }
    pts.forEach(pt => {
        corners[pt].x = Math.max(0, Math.min(corners[pt].x, w));
        corners[pt].y = Math.max(0, Math.min(corners[pt].y, h));
    });
}

function updatePointerDOM(opts) {
    let canvasSrc = document.getElementById('canvas-src');
    if (!canvasSrc) return;
    let displayW = parseFloat(canvasSrc.style.width) || canvasSrc.width;
    let displayH = parseFloat(canvasSrc.style.height) || canvasSrc.height;
    if (displayW && displayH) {
        clampCornersToCanvas(displayW, displayH, opts);
    }
    if (!corners || (!(opts && opts.skipValidityReset) && !isValidCornerQuad(corners))) {
        initPointersStandard(displayW || 400, displayH || 400);
    }
    ['tl', 'tr', 'br', 'bl'].forEach(pt => {
        let el = document.getElementById('pt-' + pt);
        if (el && corners[pt]) {
            el.style.left = corners[pt].x + 'px';
            el.style.top = corners[pt].y + 'px';
            el.style.display = 'block';
            if (el.dataset.dragBound !== '1' && typeof initDragEvents === 'function') {
                initDragEvents();
            }
        }
    });
    let polygon = document.getElementById('crop-polygon');
    if (polygon && corners && corners.tl && corners.tr && corners.br && corners.bl) {
        polygon.setAttribute('points', `${corners.tl.x},${corners.tl.y} ${corners.tr.x},${corners.tr.y} ${corners.br.x},${corners.br.y} ${corners.bl.x},${corners.bl.y}`);
    }
    if (imageArray[activeIndex]) {
        if (displayW > 0 && displayH > 0 && corners && isValidCornerQuad(corners)) {
            imageArray[activeIndex].corners = {
                tl: { x: corners.tl.x / displayW, y: corners.tl.y / displayH },
                tr: { x: corners.tr.x / displayW, y: corners.tr.y / displayH },
                br: { x: corners.br.x / displayW, y: corners.br.y / displayH },
                bl: { x: corners.bl.x / displayW, y: corners.bl.y / displayH }
            };
            imageArray[activeIndex].cornersDisplayDim = { w: displayW, h: displayH };
        }
    }
}

// Dragging corner handles with precision offsets, zoom compensation & boundary sliding
let dragStartCorner = { x: 0, y: 0 };
let dragStartMouse = { x: 0, y: 0 };
let dragLastValidCorner = { x: 0, y: 0 };
let activeDragPointerId = null;

function resolveValidCornerMove(handleKey, targetX, targetY, prevCorner) {
    const testQuad = (px, py) => {
        const cand = {
            tl: corners.tl,
            tr: corners.tr,
            br: corners.br,
            bl: corners.bl
        };
        cand[handleKey] = { x: px, y: py };
        return isValidCornerQuad(cand);
    };

    if (testQuad(targetX, targetY)) {
        return { x: targetX, y: targetY };
    }
    // Slide smoothly along X or Y boundary instead of locking or resetting other corners
    if (testQuad(targetX, prevCorner.y)) {
        return { x: targetX, y: prevCorner.y };
    }
    if (testQuad(prevCorner.x, targetY)) {
        return { x: prevCorner.x, y: targetY };
    }
    // Binary search toward target along vector from prevCorner
    let lo = 0, hi = 1, bestX = prevCorner.x, bestY = prevCorner.y;
    for (let step = 0; step < 8; step++) {
        const mid = (lo + hi) * 0.5;
        const cx = prevCorner.x + (targetX - prevCorner.x) * mid;
        const cy = prevCorner.y + (targetY - prevCorner.y) * mid;
        if (testQuad(cx, cy)) {
            bestX = cx;
            bestY = cy;
            lo = mid;
        } else {
            hi = mid;
        }
    }
    return { x: bestX, y: bestY };
}

let _dragWindowEventsBound = false;
function initDragEvents() {
    const clearHandleClasses = () => {
        ['tl', 'tr', 'br', 'bl'].forEach(pt => {
            let el = document.getElementById('pt-' + pt);
            if (el) el.classList.remove('active');
        });
    };

    const getEffectiveZoom = (canvasSrc) => {
        if (canvasSrc) {
            const displayW = parseFloat(canvasSrc.style.width) || canvasSrc.width;
            const rect = canvasSrc.getBoundingClientRect();
            if (rect && rect.width > 10 && displayW > 10) {
                return rect.width / displayW;
            }
        }
        return (typeof zoomSrc === 'number' && zoomSrc > 0) ? zoomSrc : 1.0;
    };

    const end = (e) => {
        if (e && activeDragPointerId !== null && typeof e.pointerId === 'number' && e.pointerId !== activeDragPointerId) {
            return;
        }
        clearHandleClasses();
        if (activeHandle) {
            const finishedHandleEl = document.getElementById('pt-' + activeHandle);
            if (finishedHandleEl && activeDragPointerId !== null && typeof finishedHandleEl.releasePointerCapture === 'function') {
                try { finishedHandleEl.releasePointerCapture(activeDragPointerId); } catch (_) {}
            }
            activeHandle = null;
            activeDragPointerId = null;
            if (!isValidCornerQuad(corners)) {
                let canvasSrc = document.getElementById('canvas-src');
                let displayW = canvasSrc ? (parseFloat(canvasSrc.style.width) || canvasSrc.width) : 400;
                let displayH = canvasSrc ? (parseFloat(canvasSrc.style.height) || canvasSrc.height) : 400;
                initPointersStandard(displayW, displayH);
            }
            updatePointerDOM();
            if (activeIndex !== -1 && imageArray[activeIndex]) imageArray[activeIndex].processedCanvas = null;
            studioSessionToken++;
            if (activeIndex !== -1) scheduleLiveTransform(25, { isLive: false });
            scheduleStudioDBSave(1000);
        } else {
            activeDragPointerId = null;
        }
    };

    const move = (e) => {
        if (!activeHandle) return;
        if (e && typeof e.pointerId === 'number' && activeDragPointerId !== null && e.pointerId !== activeDragPointerId) return;
        if (!e.touches && e.pointerType !== 'touch' && typeof e.buttons === 'number' && e.buttons === 0) {
            end();
            return;
        }
        let canvasSrc = document.getElementById('canvas-src');
        if (!canvasSrc) return;
        let clientX = e.touches ? e.touches[0].clientX : e.clientX;
        let clientY = e.touches ? e.touches[0].clientY : e.clientY;
        if (!isFinite(clientX) || !isFinite(clientY)) return;
        let currentZoom = getEffectiveZoom(canvasSrc);
        let dx = (clientX - dragStartMouse.x) / currentZoom;
        let dy = (clientY - dragStartMouse.y) / currentZoom;

        let displayW = parseFloat(canvasSrc.style.width) || canvasSrc.width;
        let displayH = parseFloat(canvasSrc.style.height) || canvasSrc.height;
        let targetX = Math.max(0, Math.min(dragStartCorner.x + dx, displayW));
        let targetY = Math.max(0, Math.min(dragStartCorner.y + dy, displayH));

        const nextCorner = resolveValidCornerMove(activeHandle, targetX, targetY, dragLastValidCorner);
        corners[activeHandle] = nextCorner;
        dragLastValidCorner = { x: nextCorner.x, y: nextCorner.y };

        updatePointerDOM({ skipValidityReset: true });
        if (activeIndex !== -1 && imageArray[activeIndex]) imageArray[activeIndex].processedCanvas = null;
        if (tempCurrentCroppedCanvas) tempCurrentCroppedCanvas._isPlaceholder = true;
        studioSessionToken++;
        scheduleLiveTransform(55, { isLive: true });
    };

    ['pt-tl', 'pt-tr', 'pt-br', 'pt-bl'].forEach(id => {
        let el = document.getElementById(id);
        if (!el || el.dataset.dragBound === '1') return;
        el.dataset.dragBound = '1';
        const start = (e) => {
            if (typeof e.button === 'number' && e.button !== 0 && !e.touches) return;
            e.preventDefault();
            e.stopPropagation();
            clearHandleClasses();
            activeHandle = id.replace('pt-', '');
            el.classList.add('active');
            let clientX = e.touches ? e.touches[0].clientX : e.clientX;
            let clientY = e.touches ? e.touches[0].clientY : e.clientY;
            dragStartMouse = { x: clientX, y: clientY };
            dragStartCorner = { x: corners[activeHandle].x, y: corners[activeHandle].y };
            dragLastValidCorner = { x: corners[activeHandle].x, y: corners[activeHandle].y };
            if (typeof e.pointerId === 'number' && typeof el.setPointerCapture === 'function') {
                activeDragPointerId = e.pointerId;
                try { el.setPointerCapture(e.pointerId); } catch (_) {}
            } else {
                activeDragPointerId = null;
            }
        };
        if (window.PointerEvent) {
            el.addEventListener('pointerdown', start);
            el.addEventListener('pointermove', move);
            el.addEventListener('pointerup', end);
            el.addEventListener('pointercancel', end);
        } else {
            el.addEventListener('mousedown', start);
            el.addEventListener('touchstart', start, { passive: false });
        }
    });

    if (!_dragWindowEventsBound) {
        _dragWindowEventsBound = true;
        if (window.PointerEvent) {
            window.addEventListener('pointermove', move);
            window.addEventListener('pointerup', end);
            window.addEventListener('pointercancel', end);
        } else {
            window.addEventListener('mousemove', move);
            window.addEventListener('touchmove', move, { passive: false });
            window.addEventListener('mouseup', end);
            window.addEventListener('touchend', end);
            window.addEventListener('touchcancel', end);
        }
        window.addEventListener('blur', () => end());
    }
}
onDomReady(initDragEvents);

function rotateActiveImage() { 
    if(activeIndex === -1) return; 
    imageArray[activeIndex].rotation = parseInt(document.getElementById('control-rotation').value, 10); 
    imageArray[activeIndex].corners = null; 
    setActiveImage(activeIndex); 
    scheduleStudioDBSave(1000);
}

function updateSlidersLive(opts) {
    const skipTransform = !!(opts && opts.skipTransform);
    document.getElementById('val-contrast').innerText = document.getElementById('slider-contrast').value; 
    document.getElementById('val-brightness').innerText = document.getElementById('slider-brightness').value; 
    document.getElementById('val-saturation').innerText = document.getElementById('slider-saturation').value;
    let sh = document.getElementById('slider-sharpness');
    if(sh) document.getElementById('val-sharpness').innerText = sh.value;
    if (activeIndex !== -1 && imageArray[activeIndex]) {
        let curr = imageArray[activeIndex];
        curr.contrast = parseFloat(document.getElementById('slider-contrast').value);
        curr.brightness = parseInt(document.getElementById('slider-brightness').value, 10);
        curr.saturation = parseFloat(document.getElementById('slider-saturation').value);
        if (sh) curr.sharpness = parseFloat(sh.value);
    }
    if (!skipTransform) {
        if (activeIndex !== -1 && imageArray[activeIndex]) imageArray[activeIndex].processedCanvas = null;
        if (tempCurrentCroppedCanvas) tempCurrentCroppedCanvas._isPlaceholder = true;
        studioSessionToken++;
        if (activeIndex !== -1) scheduleLiveTransform(65, { isLive: true });
        scheduleStudioDBSave(1000);
    }
}

function setFilterMode(mode, opts) { 
    const skipTransform = !!(opts && opts.skipTransform);
    filterMode = mode; 
    let btnThreshold = document.getElementById('btn-effect-threshold');
    if (btnThreshold) btnThreshold.classList.toggle('active', mode === 'THRESHOLD'); 
    let btnGrayscale = document.getElementById('btn-effect-grayscale');
    if (btnGrayscale) btnGrayscale.classList.toggle('active', mode === 'GRAYSCALE'); 
    let btnColor = document.getElementById('btn-effect-color');
    if (btnColor) btnColor.classList.toggle('active', mode === 'COLOR'); 
    let btnEnhance = document.getElementById('btn-effect-enhance');
    if (btnEnhance) btnEnhance.classList.toggle('active', mode === 'ENHANCE');
    if (activeIndex !== -1 && imageArray[activeIndex]) {
        imageArray[activeIndex].filterMode = mode;
    }
    if (!skipTransform) {
        if (activeIndex !== -1 && imageArray[activeIndex]) imageArray[activeIndex].processedCanvas = null;
        if (tempCurrentCroppedCanvas) tempCurrentCroppedCanvas._isPlaceholder = true;
        studioSessionToken++;
        if (activeIndex !== -1) scheduleLiveTransform(35, { isLive: false }); 
        scheduleStudioDBSave(1000);
    }
}

function toggleShadowRemoval() {
    shadowRemovalActive = !shadowRemovalActive;
    let btn = document.getElementById('btn-shadow-removal');
    if(btn) {
        btn.innerText = `Shadow: ${shadowRemovalActive ? 'ON' : 'OFF'}`;
        btn.classList.toggle('active', shadowRemovalActive);
    }
    if (activeIndex !== -1 && imageArray[activeIndex]) {
        imageArray[activeIndex].shadowRemoval = shadowRemovalActive;
        imageArray[activeIndex].processedCanvas = null;
    }
    if (tempCurrentCroppedCanvas) tempCurrentCroppedCanvas._isPlaceholder = true;
    studioSessionToken++;
    if(activeIndex !== -1) scheduleLiveTransform(35, { isLive: false });
    scheduleStudioDBSave(1000);
}

function commitTransformedCanvasToUI(outCanvas) {
    if (!outCanvas || outCanvas.width < 2 || outCanvas.height < 2) return;
    outCanvas._isPlaceholder = false;
    tempCurrentCroppedCanvas = outCanvas;
    if (activeIndex !== -1 && imageArray[activeIndex]) {
        imageArray[activeIndex].processedCanvas = outCanvas;
    }
    let canvasDst = document.getElementById('canvas-dst');

    if (currentMode === 'DOC') {
        if (canvasDst) {
            canvasDst.style.display = 'block';
            canvasDst.width = outCanvas.width;
            canvasDst.height = outCanvas.height;
            let viewportDst = document.getElementById('viewport-dst');
            let vpDstW = viewportDst && viewportDst.clientWidth > 100 ? viewportDst.clientWidth : 500;
            let vpDstH = viewportDst && viewportDst.clientHeight > 100 ? viewportDst.clientHeight : 500;
            let dstScale = Math.min(1.0, (vpDstW - 32) / outCanvas.width, (vpDstH - 32) / outCanvas.height);
            let dstDisplayW = Math.max(150, Math.round(outCanvas.width * dstScale));
            let dstDisplayH = Math.max(150, Math.round(outCanvas.height * dstScale));
            canvasDst.style.width = dstDisplayW + 'px';
            canvasDst.style.height = dstDisplayH + 'px';
            let dstCtx = canvasDst.getContext('2d');
            dstCtx.imageSmoothingEnabled = true;
            dstCtx.imageSmoothingQuality = 'medium';
            dstCtx.drawImage(outCanvas, 0, 0);
        }
        let docDstEmptyMsg = document.getElementById('doc-dst-empty-msg');
        if (docDstEmptyMsg) docDstEmptyMsg.style.display = 'none';
    } else {
        let s2 = document.getElementById('screen2-title');
        if (s2) s2.innerText = "ID Slots Preview";
        drawIDPreviewComposite();
    }

    const btnSaveImg = document.getElementById('btn-save-img');
    if (btnSaveImg) btnSaveImg.disabled = false;
    const btnPrintDoc = document.getElementById('btn-print-doc');
    if (btnPrintDoc) btnPrintDoc.disabled = false;
    const btnDocSendTo = document.getElementById('btn-doc-send-to');
    if (btnDocSendTo) btnDocSendTo.disabled = false;
}

function renderCanvasFallbackPreview(hiddenCanvas, displayW, displayH) {
    if (!hiddenCanvas || hiddenCanvas.width < 2 || hiddenCanvas.height < 2) return null;
    const scaleX = hiddenCanvas.width / displayW;
    const scaleY = hiddenCanvas.height / displayH;
    const xs = [corners.tl.x, corners.tr.x, corners.br.x, corners.bl.x].map(v => v * scaleX);
    const ys = [corners.tl.y, corners.tr.y, corners.br.y, corners.bl.y].map(v => v * scaleY);
    const minX = Math.max(0, Math.floor(Math.min(...xs)));
    const minY = Math.max(0, Math.floor(Math.min(...ys)));
    const maxX = Math.min(hiddenCanvas.width, Math.ceil(Math.max(...xs)));
    const maxY = Math.min(hiddenCanvas.height, Math.ceil(Math.max(...ys)));
    const cropW = Math.max(10, maxX - minX);
    const cropH = Math.max(10, maxY - minY);

    const previewScale = Math.min(1, MAX_LIVE_PREVIEW_DIM / Math.max(cropW, cropH));
    const outW = Math.max(10, Math.round(cropW * previewScale));
    const outH = Math.max(10, Math.round(cropH * previewScale));

    const out = document.createElement('canvas');
    out.width = outW;
    out.height = outH;
    const ctx = out.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, outW, outH);

    const alpha = parseFloat(document.getElementById('slider-contrast')?.value || '1');
    const beta = parseInt(document.getElementById('slider-brightness')?.value || '0', 10);
    const sat = parseFloat(document.getElementById('slider-saturation')?.value || '1');
    const brightnessPct = Math.max(25, Math.min(250, Math.round(100 + (beta / 255) * 100)));
    const contrastPct = Math.max(25, Math.min(300, Math.round(alpha * 100)));
    const isGray = (filterMode !== 'COLOR' && filterMode !== 'ENHANCE');
    ctx.filter = `grayscale(${isGray ? 100 : 0}%) contrast(${contrastPct}%) brightness(${brightnessPct}%) saturate(${isGray ? 0 : Math.round(sat * 100)}%)`;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(hiddenCanvas, minX, minY, cropW, cropH, 0, 0, outW, outH);
    ctx.filter = 'none';
    return out;
}

function computeQuadToUnitHomography(tl, tr, br, bl) {
    const x0 = tl.x, y0 = tl.y;
    const x1 = tr.x, y1 = tr.y;
    const x2 = br.x, y2 = br.y;
    const x3 = bl.x, y3 = bl.y;
    const dx1 = x1 - x2;
    const dx2 = x3 - x2;
    const dx3 = x0 - x1 + x2 - x3;
    const dy1 = y1 - y2;
    const dy2 = y3 - y2;
    const dy3 = y0 - y1 + y2 - y3;

    if (Math.abs(dx3) < 1e-5 && Math.abs(dy3) < 1e-5) {
        return {
            a: x1 - x0, b: x3 - x0, c: x0,
            d: y1 - y0, e: y3 - y0, f: y0,
            g: 0, h: 0
        };
    }
    const det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1e-7) return null;
    const g = (dx3 * dy2 - dx2 * dy3) / det;
    const h = (dx1 * dy3 - dx3 * dy1) / det;
    return {
        a: x1 - x0 + g * x1,
        b: x3 - x0 + h * x3,
        c: x0,
        d: y1 - y0 + g * y1,
        e: y3 - y0 + h * y3,
        f: y0,
        g,
        h
    };
}

function yieldStudioFrame() {
    return new Promise(r => setTimeout(r, 0));
}

function warpQuadCanvasPureJS(srcCanvas, srcPts, dstW, dstH, isLive = false) {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = dstW;
    outCanvas.height = dstH;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, dstW, dstH);

    // Fast GPU path when corners form an axis-aligned rectangle
    const isAxisAligned =
        Math.abs(srcPts.tl.x - srcPts.bl.x) < 1.5 &&
        Math.abs(srcPts.tr.x - srcPts.br.x) < 1.5 &&
        Math.abs(srcPts.tl.y - srcPts.tr.y) < 1.5 &&
        Math.abs(srcPts.bl.y - srcPts.br.y) < 1.5;

    if (isAxisAligned) {
        const minX = Math.max(0, Math.min(srcPts.tl.x, srcPts.tr.x, srcPts.br.x, srcPts.bl.x));
        const minY = Math.max(0, Math.min(srcPts.tl.y, srcPts.tr.y, srcPts.br.y, srcPts.bl.y));
        const maxX = Math.min(srcCanvas.width, Math.max(srcPts.tl.x, srcPts.tr.x, srcPts.br.x, srcPts.bl.x));
        const maxY = Math.min(srcCanvas.height, Math.max(srcPts.tl.y, srcPts.tr.y, srcPts.br.y, srcPts.bl.y));
        const cropW = Math.max(1, maxX - minX);
        const cropH = Math.max(1, maxY - minY);
        outCtx.imageSmoothingEnabled = true;
        outCtx.imageSmoothingQuality = isLive ? 'low' : 'medium';
        outCtx.drawImage(srcCanvas, minX, minY, cropW, cropH, 0, 0, dstW, dstH);
        return outCanvas;
    }

    const H = computeQuadToUnitHomography(srcPts.tl, srcPts.tr, srcPts.br, srcPts.bl);
    if (!H) {
        outCtx.drawImage(srcCanvas, 0, 0, dstW, dstH);
        return outCanvas;
    }

    const srcW = srcCanvas.width;
    const srcH = srcCanvas.height;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;
    const dstImgData = outCtx.createImageData(dstW, dstH);
    const dstData = dstImgData.data;
    const { a, b, c, d, e, f, g, h } = H;
    const maxSrcX = srcW - 1;
    const maxSrcY = srcH - 1;
    const invDstW = 1 / dstW;
    const invDstH = 1 / dstH;

    for (let y = 0; y < dstH; y++) {
        const v = (y + 0.5) * invDstH;
        const bu = b * v + c;
        const ev = e * v + f;
        const hv = h * v + 1;
        let rowOffset = y * dstW * 4;

        for (let x = 0; x < dstW; x++) {
            const u = (x + 0.5) * invDstW;
            const w = g * u + hv;
            const sx = (a * u + bu) / w - 0.5;
            const sy = (d * u + ev) / w - 0.5;

            if (sx >= 0 && sx <= maxSrcX && sy >= 0 && sy <= maxSrcY) {
                if (isLive) {
                    const ix = (sx + 0.5) | 0;
                    const iy = (sy + 0.5) | 0;
                    const si = ((iy > maxSrcY ? maxSrcY : iy) * srcW + (ix > maxSrcX ? maxSrcX : ix)) << 2;
                    dstData[rowOffset] = srcData[si];
                    dstData[rowOffset + 1] = srcData[si + 1];
                    dstData[rowOffset + 2] = srcData[si + 2];
                    dstData[rowOffset + 3] = 255;
                } else {
                    const x0 = sx | 0;
                    const y0 = sy | 0;
                    const x1 = x0 < maxSrcX ? x0 + 1 : maxSrcX;
                    const y1 = y0 < maxSrcY ? y0 + 1 : maxSrcY;
                    const fx = sx - x0;
                    const fy = sy - y0;
                    const ifx = 1 - fx;
                    const ify = 1 - fy;

                    const w00 = ifx * ify;
                    const w10 = fx * ify;
                    const w01 = ifx * fy;
                    const w11 = fx * fy;

                    const i00 = (y0 * srcW + x0) << 2;
                    const i10 = (y0 * srcW + x1) << 2;
                    const i01 = (y1 * srcW + x0) << 2;
                    const i11 = (y1 * srcW + x1) << 2;

                    dstData[rowOffset] = (srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11) | 0;
                    dstData[rowOffset + 1] = (srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11) | 0;
                    dstData[rowOffset + 2] = (srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11) | 0;
                    dstData[rowOffset + 3] = 255;
                }
            } else {
                dstData[rowOffset] = 255;
                dstData[rowOffset + 1] = 255;
                dstData[rowOffset + 2] = 255;
                dstData[rowOffset + 3] = 255;
            }
            rowOffset += 4;
        }
    }

    outCtx.putImageData(dstImgData, 0, 0);
    return outCanvas;
}

async function warpQuadCanvasChunked(srcCanvas, srcPts, dstW, dstH, token, isLive = false) {
    const outCanvas = document.createElement('canvas');
    outCanvas.width = dstW;
    outCanvas.height = dstH;
    const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
    outCtx.fillStyle = '#ffffff';
    outCtx.fillRect(0, 0, dstW, dstH);

    const isAxisAligned =
        Math.abs(srcPts.tl.x - srcPts.bl.x) < 1.5 &&
        Math.abs(srcPts.tr.x - srcPts.br.x) < 1.5 &&
        Math.abs(srcPts.tl.y - srcPts.tr.y) < 1.5 &&
        Math.abs(srcPts.bl.y - srcPts.br.y) < 1.5;

    if (isAxisAligned) {
        const minX = Math.max(0, Math.min(srcPts.tl.x, srcPts.tr.x, srcPts.br.x, srcPts.bl.x));
        const minY = Math.max(0, Math.min(srcPts.tl.y, srcPts.tr.y, srcPts.br.y, srcPts.bl.y));
        const maxX = Math.min(srcCanvas.width, Math.max(srcPts.tl.x, srcPts.tr.x, srcPts.br.x, srcPts.bl.x));
        const maxY = Math.min(srcCanvas.height, Math.max(srcPts.tl.y, srcPts.tr.y, srcPts.br.y, srcPts.bl.y));
        const cropW = Math.max(1, maxX - minX);
        const cropH = Math.max(1, maxY - minY);
        outCtx.imageSmoothingEnabled = true;
        outCtx.imageSmoothingQuality = isLive ? 'low' : 'medium';
        outCtx.drawImage(srcCanvas, minX, minY, cropW, cropH, 0, 0, dstW, dstH);
        return outCanvas;
    }

    const H = computeQuadToUnitHomography(srcPts.tl, srcPts.tr, srcPts.br, srcPts.bl);
    if (!H) {
        outCtx.drawImage(srcCanvas, 0, 0, dstW, dstH);
        return outCanvas;
    }

    const srcW = srcCanvas.width;
    const srcH = srcCanvas.height;
    const srcCtx = srcCanvas.getContext('2d', { willReadFrequently: true });
    const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;
    const dstImgData = outCtx.createImageData(dstW, dstH);
    const dstData = dstImgData.data;

    const { a, b, c, d, e, f, g, h } = H;
    const maxSrcX = srcW - 1;
    const maxSrcY = srcH - 1;
    const invDstW = 1 / dstW;
    const invDstH = 1 / dstH;
    let sliceStart = performance.now();

    for (let y = 0; y < dstH; y++) {
        if ((y & 31) === 0 && performance.now() - sliceStart > 12) {
            await yieldStudioFrame();
            if (token !== studioSessionToken) {
                outCanvas.width = 1; outCanvas.height = 1;
                return null;
            }
            sliceStart = performance.now();
        }
        const v = (y + 0.5) * invDstH;
        const bu = b * v + c;
        const ev = e * v + f;
        const hv = h * v + 1;
        let rowOffset = y * dstW * 4;

        for (let x = 0; x < dstW; x++) {
            const u = (x + 0.5) * invDstW;
            const w = g * u + hv;
            const sx = (a * u + bu) / w - 0.5;
            const sy = (d * u + ev) / w - 0.5;

            if (sx >= 0 && sx <= maxSrcX && sy >= 0 && sy <= maxSrcY) {
                if (isLive) {
                    const ix = (sx + 0.5) | 0;
                    const iy = (sy + 0.5) | 0;
                    const si = ((iy > maxSrcY ? maxSrcY : iy) * srcW + (ix > maxSrcX ? maxSrcX : ix)) << 2;
                    dstData[rowOffset] = srcData[si];
                    dstData[rowOffset + 1] = srcData[si + 1];
                    dstData[rowOffset + 2] = srcData[si + 2];
                    dstData[rowOffset + 3] = 255;
                } else {
                    const x0 = sx | 0;
                    const y0 = sy | 0;
                    const x1 = x0 < maxSrcX ? x0 + 1 : maxSrcX;
                    const y1 = y0 < maxSrcY ? y0 + 1 : maxSrcY;
                    const fx = sx - x0;
                    const fy = sy - y0;
                    const ifx = 1 - fx;
                    const ify = 1 - fy;

                    const w00 = ifx * ify;
                    const w10 = fx * ify;
                    const w01 = ifx * fy;
                    const w11 = fx * fy;

                    const i00 = (y0 * srcW + x0) << 2;
                    const i10 = (y0 * srcW + x1) << 2;
                    const i01 = (y1 * srcW + x0) << 2;
                    const i11 = (y1 * srcW + x1) << 2;

                    dstData[rowOffset] = (srcData[i00] * w00 + srcData[i10] * w10 + srcData[i01] * w01 + srcData[i11] * w11) | 0;
                    dstData[rowOffset + 1] = (srcData[i00 + 1] * w00 + srcData[i10 + 1] * w10 + srcData[i01 + 1] * w01 + srcData[i11 + 1] * w11) | 0;
                    dstData[rowOffset + 2] = (srcData[i00 + 2] * w00 + srcData[i10 + 2] * w10 + srcData[i01 + 2] * w01 + srcData[i11 + 2] * w11) | 0;
                    dstData[rowOffset + 3] = 255;
                }
            } else {
                dstData[rowOffset] = 255;
                dstData[rowOffset + 1] = 255;
                dstData[rowOffset + 2] = 255;
                dstData[rowOffset + 3] = 255;
            }
            rowOffset += 4;
        }
    }

    outCtx.putImageData(dstImgData, 0, 0);
    return outCanvas;
}

function estimateSmoothBgGrid(data, w, h) {
    const maxGrid = 96;
    const scale = Math.min(1, maxGrid / Math.max(w, h));
    const gw = Math.max(12, Math.round(w * scale));
    const gh = Math.max(12, Math.round(h * scale));
    const grid = new Uint8Array(gw * gh);
    const blkW = w / gw;
    const blkH = h / gh;

    for (let gy = 0; gy < gh; gy++) {
        const yStart = Math.floor(gy * blkH);
        const yEnd = Math.min(h, Math.max(yStart + 1, Math.floor((gy + 1) * blkH)));
        for (let gx = 0; gx < gw; gx++) {
            const xStart = Math.floor(gx * blkW);
            const xEnd = Math.min(w, Math.max(xStart + 1, Math.floor((gx + 1) * blkW)));
            let localMax = 0;
            const yStep = Math.max(1, ((yEnd - yStart) / 3) | 0);
            const xStep = Math.max(1, ((xEnd - xStart) / 3) | 0);
            for (let py = yStart; py < yEnd; py += yStep) {
                let row = py * w * 4;
                for (let px = xStart; px < xEnd; px += xStep) {
                    const idx = row + px * 4;
                    const lum = (77 * data[idx] + 150 * data[idx + 1] + 29 * data[idx + 2]) >> 8;
                    if (lum > localMax) localMax = lum;
                }
            }
            grid[gy * gw + gx] = localMax;
        }
    }

    // Morphological dilation + smooth box pass on tiny grid (< 10k cells, < 0.5ms)
    const dilated = new Uint8Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
        const y0 = Math.max(0, gy - 2), y1 = Math.min(gh - 1, gy + 2);
        for (let gx = 0; gx < gw; gx++) {
            const x0 = Math.max(0, gx - 2), x1 = Math.min(gw - 1, gx + 2);
            let m = 0;
            for (let yy = y0; yy <= y1; yy++) {
                for (let xx = x0; xx <= x1; xx++) {
                    const v = grid[yy * gw + xx];
                    if (v > m) m = v;
                }
            }
            dilated[gy * gw + gx] = m;
        }
    }

    const smoothed = new Uint8Array(gw * gh);
    for (let gy = 0; gy < gh; gy++) {
        const y0 = Math.max(0, gy - 2), y1 = Math.min(gh - 1, gy + 2);
        for (let gx = 0; gx < gw; gx++) {
            const x0 = Math.max(0, gx - 2), x1 = Math.min(gw - 1, gx + 2);
            let sum = 0, cnt = 0;
            for (let yy = y0; yy <= y1; yy++) {
                for (let xx = x0; xx <= x1; xx++) {
                    sum += dilated[yy * gw + xx];
                    cnt++;
                }
            }
            smoothed[gy * gw + gx] = Math.max(32, (sum / cnt) | 0);
        }
    }

    return { grid: smoothed, gw, gh };
}

function applyUnsharpMaskPureJS(data, w, h, amount, isGrayOnly = false) {
    const pxCount = w * h;
    if (isGrayOnly) {
        const blurH = new Uint8Array(pxCount);
        const blurV = new Uint8Array(pxCount);
        for (let y = 0; y < h; y++) {
            const rowPx = y * w;
            for (let x = 0; x < w; x++) {
                const xm = x > 0 ? x - 1 : 0;
                const xp = x < w - 1 ? x + 1 : w - 1;
                blurH[rowPx + x] = (data[(rowPx + xm) << 2] + (data[(rowPx + x) << 2] << 1) + data[(rowPx + xp) << 2]) >> 2;
            }
        }
        for (let y = 0; y < h; y++) {
            const ym = y > 0 ? y - 1 : 0;
            const yp = y < h - 1 ? y + 1 : h - 1;
            const rM = ym * w, rC = y * w, rP = yp * w;
            for (let x = 0; x < w; x++) {
                blurV[rC + x] = (blurH[rM + x] + (blurH[rC + x] << 1) + blurH[rP + x]) >> 2;
            }
        }
        for (let p = 0; p < pxCount; p++) {
            const i = p << 2;
            const v = data[i] + amount * (data[i] - blurV[p]);
            const clamped = v < 0 ? 0 : (v > 255 ? 255 : v | 0);
            data[i] = clamped;
            data[i + 1] = clamped;
            data[i + 2] = clamped;
        }
        return;
    }

    const len3 = pxCount * 3;
    const blurH = new Uint8Array(len3);
    const blurV = new Uint8Array(len3);

    for (let y = 0; y < h; y++) {
        const rowPx = y * w;
        for (let x = 0; x < w; x++) {
            const xm = x > 0 ? x - 1 : 0;
            const xp = x < w - 1 ? x + 1 : w - 1;
            const im = (rowPx + xm) << 2, ic = (rowPx + x) << 2, ip = (rowPx + xp) << 2;
            const o3 = (rowPx + x) * 3;
            blurH[o3] = (data[im] + (data[ic] << 1) + data[ip]) >> 2;
            blurH[o3 + 1] = (data[im + 1] + (data[ic + 1] << 1) + data[ip + 1]) >> 2;
            blurH[o3 + 2] = (data[im + 2] + (data[ic + 2] << 1) + data[ip + 2]) >> 2;
        }
    }

    for (let y = 0; y < h; y++) {
        const ym = y > 0 ? y - 1 : 0;
        const yp = y < h - 1 ? y + 1 : h - 1;
        const rM = ym * w * 3, rC = y * w * 3, rP = yp * w * 3;
        for (let x = 0; x < w; x++) {
            const ox = x * 3;
            const im = rM + ox, ic = rC + ox, ip = rP + ox;
            blurV[ic] = (blurH[im] + (blurH[ic] << 1) + blurH[ip]) >> 2;
            blurV[ic + 1] = (blurH[im + 1] + (blurH[ic + 1] << 1) + blurH[ip + 1]) >> 2;
            blurV[ic + 2] = (blurH[im + 2] + (blurH[ic + 2] << 1) + blurH[ip + 2]) >> 2;
        }
    }

    for (let p = 0; p < pxCount; p++) {
        const i4 = p << 2;
        const i3 = p * 3;
        const r = data[i4] + amount * (data[i4] - blurV[i3]);
        const g = data[i4 + 1] + amount * (data[i4 + 1] - blurV[i3 + 1]);
        const b = data[i4 + 2] + amount * (data[i4 + 2] - blurV[i3 + 2]);
        data[i4] = r < 0 ? 0 : (r > 255 ? 255 : r | 0);
        data[i4 + 1] = g < 0 ? 0 : (g > 255 ? 255 : g | 0);
        data[i4 + 2] = b < 0 ? 0 : (b > 255 ? 255 : b | 0);
    }
}

async function applyUnsharpMaskChunked(data, w, h, amount, isGrayOnly, token) {
    const pxCount = w * h;
    let sliceStart = performance.now();

    if (isGrayOnly) {
        const blurH = new Uint8Array(pxCount);
        const blurV = new Uint8Array(pxCount);
        for (let y = 0; y < h; y++) {
            if ((y & 63) === 0 && performance.now() - sliceStart > 12) {
                await yieldStudioFrame();
                if (token !== studioSessionToken) return false;
                sliceStart = performance.now();
            }
            const rowPx = y * w;
            for (let x = 0; x < w; x++) {
                const xm = x > 0 ? x - 1 : 0;
                const xp = x < w - 1 ? x + 1 : w - 1;
                blurH[rowPx + x] = (data[(rowPx + xm) << 2] + (data[(rowPx + x) << 2] << 1) + data[(rowPx + xp) << 2]) >> 2;
            }
        }
        for (let y = 0; y < h; y++) {
            if ((y & 63) === 0 && performance.now() - sliceStart > 12) {
                await yieldStudioFrame();
                if (token !== studioSessionToken) return false;
                sliceStart = performance.now();
            }
            const ym = y > 0 ? y - 1 : 0;
            const yp = y < h - 1 ? y + 1 : h - 1;
            const rM = ym * w, rC = y * w, rP = yp * w;
            for (let x = 0; x < w; x++) {
                blurV[rC + x] = (blurH[rM + x] + (blurH[rC + x] << 1) + blurH[rP + x]) >> 2;
            }
        }
        for (let y = 0; y < h; y++) {
            if ((y & 63) === 0 && performance.now() - sliceStart > 12) {
                await yieldStudioFrame();
                if (token !== studioSessionToken) return false;
                sliceStart = performance.now();
            }
            const rowPx = y * w;
            for (let x = 0; x < w; x++) {
                const p = rowPx + x;
                const i = p << 2;
                const v = data[i] + amount * (data[i] - blurV[p]);
                const clamped = v < 0 ? 0 : (v > 255 ? 255 : v | 0);
                data[i] = clamped;
                data[i + 1] = clamped;
                data[i + 2] = clamped;
            }
        }
        return true;
    }

    const len3 = pxCount * 3;
    const blurH = new Uint8Array(len3);
    const blurV = new Uint8Array(len3);

    for (let y = 0; y < h; y++) {
        if ((y & 63) === 0 && performance.now() - sliceStart > 12) {
            await yieldStudioFrame();
            if (token !== studioSessionToken) return false;
            sliceStart = performance.now();
        }
        const rowPx = y * w;
        for (let x = 0; x < w; x++) {
            const xm = x > 0 ? x - 1 : 0;
            const xp = x < w - 1 ? x + 1 : w - 1;
            const im = (rowPx + xm) << 2, ic = (rowPx + x) << 2, ip = (rowPx + xp) << 2;
            const o3 = (rowPx + x) * 3;
            blurH[o3] = (data[im] + (data[ic] << 1) + data[ip]) >> 2;
            blurH[o3 + 1] = (data[im + 1] + (data[ic + 1] << 1) + data[ip + 1]) >> 2;
            blurH[o3 + 2] = (data[im + 2] + (data[ic + 2] << 1) + data[ip + 2]) >> 2;
        }
    }

    for (let y = 0; y < h; y++) {
        if ((y & 63) === 0 && performance.now() - sliceStart > 12) {
            await yieldStudioFrame();
            if (token !== studioSessionToken) return false;
            sliceStart = performance.now();
        }
        const ym = y > 0 ? y - 1 : 0;
        const yp = y < h - 1 ? y + 1 : h - 1;
        const rM = ym * w * 3, rC = y * w * 3, rP = yp * w * 3;
        for (let x = 0; x < w; x++) {
            const ox = x * 3;
            const im = rM + ox, ic = rC + ox, ip = rP + ox;
            blurV[ic] = (blurH[im] + (blurH[ic] << 1) + blurH[ip]) >> 2;
            blurV[ic + 1] = (blurH[im + 1] + (blurH[ic + 1] << 1) + blurH[ip + 1]) >> 2;
            blurV[ic + 2] = (blurH[im + 2] + (blurH[ic + 2] << 1) + blurH[ip + 2]) >> 2;
        }
    }

    for (let y = 0; y < h; y++) {
        if ((y & 63) === 0 && performance.now() - sliceStart > 12) {
            await yieldStudioFrame();
            if (token !== studioSessionToken) return false;
            sliceStart = performance.now();
        }
        const rowPx = y * w;
        for (let x = 0; x < w; x++) {
            const p = rowPx + x;
            const i4 = p << 2;
            const i3 = p * 3;
            const r = data[i4] + amount * (data[i4] - blurV[i3]);
            const g = data[i4 + 1] + amount * (data[i4 + 1] - blurV[i3 + 1]);
            const b = data[i4 + 2] + amount * (data[i4 + 2] - blurV[i3 + 2]);
            data[i4] = r < 0 ? 0 : (r > 255 ? 255 : r | 0);
            data[i4 + 1] = g < 0 ? 0 : (g > 255 ? 255 : g | 0);
            data[i4 + 2] = b < 0 ? 0 : (b > 255 ? 255 : b | 0);
        }
    }
    return true;
}

function getPreparedTransformDimensions(hiddenCanvas, canvasSrc, isLive) {
    const displayW = parseFloat(canvasSrc.style.width) || canvasSrc.width;
    const displayH = parseFloat(canvasSrc.style.height) || canvasSrc.height;
    if (!isFinite(displayW) || !isFinite(displayH) || displayW < 10 || displayH < 10) return null;
    if (!corners || !isValidCornerQuad(corners)) {
        initPointersStandard(displayW, displayH);
    }

    let srcCanvas = hiddenCanvas;
    let workingCanvas = null;
    if (isLive && Math.max(hiddenCanvas.width, hiddenCanvas.height) > MAX_LIVE_PREVIEW_DIM) {
        const liveScale = MAX_LIVE_PREVIEW_DIM / Math.max(hiddenCanvas.width, hiddenCanvas.height);
        workingCanvas = document.createElement('canvas');
        workingCanvas.width = Math.max(10, Math.round(hiddenCanvas.width * liveScale));
        workingCanvas.height = Math.max(10, Math.round(hiddenCanvas.height * liveScale));
        const wCtx = workingCanvas.getContext('2d');
        wCtx.imageSmoothingEnabled = true;
        wCtx.imageSmoothingQuality = 'low';
        wCtx.drawImage(hiddenCanvas, 0, 0, workingCanvas.width, workingCanvas.height);
        srcCanvas = workingCanvas;
    }

    const scaleX = srcCanvas.width / displayW;
    const scaleY = srcCanvas.height / displayH;
    const srcPts = {
        tl: { x: corners.tl.x * scaleX, y: corners.tl.y * scaleY },
        tr: { x: corners.tr.x * scaleX, y: corners.tr.y * scaleY },
        br: { x: corners.br.x * scaleX, y: corners.br.y * scaleY },
        bl: { x: corners.bl.x * scaleX, y: corners.bl.y * scaleY }
    };

    const widthTop = Math.hypot(srcPts.tr.x - srcPts.tl.x, srcPts.tr.y - srcPts.tl.y);
    const widthBottom = Math.hypot(srcPts.br.x - srcPts.bl.x, srcPts.br.y - srcPts.bl.y);
    const heightLeft = Math.hypot(srcPts.bl.x - srcPts.tl.x, srcPts.bl.y - srcPts.tl.y);
    const heightRight = Math.hypot(srcPts.br.x - srcPts.tr.x, srcPts.br.y - srcPts.tr.y);

    let dynamicWidth = Math.round(Math.max(widthTop, widthBottom));
    let dynamicHeight = Math.round(Math.max(heightLeft, heightRight));
    if (!isFinite(dynamicWidth) || dynamicWidth < 80) dynamicWidth = 600;
    if (!isFinite(dynamicHeight) || dynamicHeight < 80) dynamicHeight = 400;

    const maxOutDim = isLive ? MAX_LIVE_PREVIEW_DIM : MAX_CV_INPUT_DIM;
    if (dynamicWidth > maxOutDim || dynamicHeight > maxOutDim) {
        const clampScale = maxOutDim / Math.max(dynamicWidth, dynamicHeight);
        dynamicWidth = Math.max(80, Math.round(dynamicWidth * clampScale));
        dynamicHeight = Math.max(80, Math.round(dynamicHeight * clampScale));
    }

    return { displayW, displayH, srcCanvas, workingCanvas, srcPts, dynamicWidth, dynamicHeight };
}

function processImageTransformSync(opts) {
    if (activeIndex === -1) return null;
    const isLive = !!(opts && opts.isLive);
    const hiddenCanvas = document.getElementById('canvas-hidden');
    const canvasSrc = document.getElementById('canvas-src');
    if (!hiddenCanvas || !canvasSrc || hiddenCanvas.width < 2 || hiddenCanvas.height < 2) return null;
    const prep = getPreparedTransformDimensions(hiddenCanvas, canvasSrc, isLive);
    if (!prep) return null;

    const { displayW, displayH, srcCanvas, workingCanvas, srcPts, dynamicWidth, dynamicHeight } = prep;
    try {
        const outCanvas = warpQuadCanvasPureJS(srcCanvas, srcPts, dynamicWidth, dynamicHeight, isLive);
        const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
        const imgData = outCtx.getImageData(0, 0, dynamicWidth, dynamicHeight);
        const data = imgData.data;
        const totalPixels = dynamicWidth * dynamicHeight;

        const alpha = parseFloat(document.getElementById('slider-contrast')?.value || '1');
        const beta = parseInt(document.getElementById('slider-brightness')?.value || '0', 10);
        const sat = parseFloat(document.getElementById('slider-saturation')?.value || '1');
        const sharpness = parseFloat(document.getElementById('slider-sharpness')?.value || '0');

        const lut = new Uint8Array(256);
        for (let v = 0; v < 256; v++) {
            const mapped = Math.round(alpha * v + beta);
            lut[v] = mapped < 0 ? 0 : (mapped > 255 ? 255 : mapped);
        }

        const bgInfo = shadowRemovalActive ? estimateSmoothBgGrid(data, dynamicWidth, dynamicHeight) : null;
        const isColorMode = (filterMode === 'COLOR' || filterMode === 'ENHANCE');

        if (isColorMode) {
            let eqLut = null;
            if (filterMode === 'ENHANCE') {
                const hist = new Int32Array(256);
                for (let i = 0; i < data.length; i += 4) {
                    hist[(77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8]++;
                }
                let cdfMin = 0, acc = 0;
                const cdf = new Int32Array(256);
                for (let k = 0; k < 256; k++) {
                    acc += hist[k]; cdf[k] = acc;
                    if (!cdfMin && hist[k] > 0) cdfMin = acc;
                }
                eqLut = new Uint8Array(256);
                const denom = Math.max(1, totalPixels - cdfMin);
                for (let k = 0; k < 256; k++) {
                    eqLut[k] = cdf[k] <= cdfMin ? 0 : Math.min(255, Math.round(((cdf[k] - cdfMin) * 255) / denom));
                }
            }

            const doSat = Math.abs(sat - 1.0) > 0.01;
            const bgGrid = bgInfo ? bgInfo.grid : null;
            const bgW = bgInfo ? bgInfo.gw : 0;
            const bgH = bgInfo ? bgInfo.gh : 0;
            for (let y = 0; y < dynamicHeight; y++) {
                let rowOff = y * dynamicWidth * 4;
                const gyRow = bgGrid ? (Math.min(bgH - 1, (y * bgH / dynamicHeight) | 0) * bgW) : 0;
                for (let x = 0; x < dynamicWidth; x++) {
                    const i = rowOff + (x << 2);
                    let r = data[i], g = data[i + 1], b = data[i + 2];
                    if (eqLut) {
                        const lum = Math.max(1, (77 * r + 150 * g + 29 * b) >> 8);
                        const ratio = eqLut[lum] / lum;
                        r = Math.min(255, (r * ratio) | 0);
                        g = Math.min(255, (g * ratio) | 0);
                        b = Math.min(255, (b * ratio) | 0);
                    }
                    if (bgGrid) {
                        const scale = 255 / bgGrid[gyRow + Math.min(bgW - 1, (x * bgW / dynamicWidth) | 0)];
                        r = Math.min(255, (r * scale) | 0);
                        g = Math.min(255, (g * scale) | 0);
                        b = Math.min(255, (b * scale) | 0);
                    }
                    if (doSat) {
                        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
                        r = luma + (r - luma) * sat;
                        g = luma + (g - luma) * sat;
                        b = luma + (b - luma) * sat;
                        r = r < 0 ? 0 : (r > 255 ? 255 : r | 0);
                        g = g < 0 ? 0 : (g > 255 ? 255 : g | 0);
                        b = b < 0 ? 0 : (b > 255 ? 255 : b | 0);
                    }
                    data[i] = lut[r]; data[i + 1] = lut[g]; data[i + 2] = lut[b]; data[i + 3] = 255;
                }
            }
        } else {
            const isThresh = (filterMode === 'THRESHOLD');
            const bgGrid = bgInfo ? bgInfo.grid : null;
            const bgW = bgInfo ? bgInfo.gw : 0;
            const bgH = bgInfo ? bgInfo.gh : 0;
            for (let y = 0; y < dynamicHeight; y++) {
                let rowOff = y * dynamicWidth * 4;
                const gyRow = bgGrid ? (Math.min(bgH - 1, (y * bgH / dynamicHeight) | 0) * bgW) : 0;
                for (let x = 0; x < dynamicWidth; x++) {
                    const i = rowOff + (x << 2);
                    let gray = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
                    if (bgGrid) {
                        gray = Math.min(255, ((gray * 255) / bgGrid[gyRow + Math.min(bgW - 1, (x * bgW / dynamicWidth) | 0)]) | 0);
                    }
                    let outVal = lut[gray];
                    if (isThresh) outVal = outVal >= 175 ? 255 : 0;
                    data[i] = outVal; data[i + 1] = outVal; data[i + 2] = outVal; data[i + 3] = 255;
                }
            }
        }

        if (!isLive && sharpness > 0.01) {
            applyUnsharpMaskPureJS(data, dynamicWidth, dynamicHeight, sharpness, !isColorMode);
        }

        outCtx.putImageData(imgData, 0, 0);
        commitTransformedCanvasToUI(outCanvas);
        return outCanvas;
    } catch (err) {
        console.warn('Studio transform fallback:', err);
        const fallbackCanvas = renderCanvasFallbackPreview(hiddenCanvas, displayW, displayH);
        if (fallbackCanvas) commitTransformedCanvasToUI(fallbackCanvas);
        return fallbackCanvas;
    } finally {
        if (workingCanvas) {
            workingCanvas.width = 1;
            workingCanvas.height = 1;
        }
    }
}

/**
 * COOPERATIVE CHUNKED DOCUMENT & ID CARD ENGINE
 * Runs 100% locally in-browser with automatic frame yielding so main thread never freezes.
 */
async function processImageTransform(opts) {
    if (activeIndex === -1) return null;
    const isLive = !!(opts && opts.isLive);
    const token = (opts && typeof opts.token === 'number') ? opts.token : studioSessionToken;
    const modeAtStart = currentMode;
    const hiddenCanvas = document.getElementById('canvas-hidden');
    const canvasSrc = document.getElementById('canvas-src');
    if (!hiddenCanvas || !canvasSrc || hiddenCanvas.width < 2 || hiddenCanvas.height < 2) return null;
    const prep = getPreparedTransformDimensions(hiddenCanvas, canvasSrc, isLive);
    if (!prep) return null;

    const { displayW, displayH, srcCanvas, workingCanvas, srcPts, dynamicWidth, dynamicHeight } = prep;
    let outCanvas = null;

    try {
        outCanvas = await warpQuadCanvasChunked(srcCanvas, srcPts, dynamicWidth, dynamicHeight, token, isLive);
        if (!outCanvas || token !== studioSessionToken || modeAtStart !== currentMode) {
            if (outCanvas) { outCanvas.width = 1; outCanvas.height = 1; }
            return null;
        }

        const outCtx = outCanvas.getContext('2d', { willReadFrequently: true });
        const imgData = outCtx.getImageData(0, 0, dynamicWidth, dynamicHeight);
        const data = imgData.data;
        const totalPixels = dynamicWidth * dynamicHeight;

        const alpha = parseFloat(document.getElementById('slider-contrast')?.value || '1');
        const beta = parseInt(document.getElementById('slider-brightness')?.value || '0', 10);
        const sat = parseFloat(document.getElementById('slider-saturation')?.value || '1');
        const sharpness = parseFloat(document.getElementById('slider-sharpness')?.value || '0');

        const lut = new Uint8Array(256);
        for (let v = 0; v < 256; v++) {
            const mapped = Math.round(alpha * v + beta);
            lut[v] = mapped < 0 ? 0 : (mapped > 255 ? 255 : mapped);
        }

        const bgInfo = shadowRemovalActive ? estimateSmoothBgGrid(data, dynamicWidth, dynamicHeight) : null;
        const isColorMode = (filterMode === 'COLOR' || filterMode === 'ENHANCE');
        let sliceStart = performance.now();

        if (isColorMode) {
            let eqLut = null;
            if (filterMode === 'ENHANCE') {
                const hist = new Int32Array(256);
                for (let i = 0; i < data.length; i += 4) {
                    hist[(77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8]++;
                }
                let cdfMin = 0, acc = 0;
                const cdf = new Int32Array(256);
                for (let k = 0; k < 256; k++) {
                    acc += hist[k]; cdf[k] = acc;
                    if (!cdfMin && hist[k] > 0) cdfMin = acc;
                }
                eqLut = new Uint8Array(256);
                const denom = Math.max(1, totalPixels - cdfMin);
                for (let k = 0; k < 256; k++) {
                    eqLut[k] = cdf[k] <= cdfMin ? 0 : Math.min(255, Math.round(((cdf[k] - cdfMin) * 255) / denom));
                }
            }

            const doSat = Math.abs(sat - 1.0) > 0.01;
            const bgGrid = bgInfo ? bgInfo.grid : null;
            const bgW = bgInfo ? bgInfo.gw : 0;
            const bgH = bgInfo ? bgInfo.gh : 0;

            for (let y = 0; y < dynamicHeight; y++) {
                if ((y & 63) === 0 && performance.now() - sliceStart > 12) {
                    await yieldStudioFrame();
                    if (token !== studioSessionToken || modeAtStart !== currentMode) {
                        outCanvas.width = 1; outCanvas.height = 1;
                        return null;
                    }
                    sliceStart = performance.now();
                }
                let rowOff = y * dynamicWidth * 4;
                const gyRow = bgGrid ? (Math.min(bgH - 1, (y * bgH / dynamicHeight) | 0) * bgW) : 0;
                for (let x = 0; x < dynamicWidth; x++) {
                    const i = rowOff + (x << 2);
                    let r = data[i], g = data[i + 1], b = data[i + 2];

                    if (eqLut) {
                        const lum = Math.max(1, (77 * r + 150 * g + 29 * b) >> 8);
                        const ratio = eqLut[lum] / lum;
                        r = Math.min(255, (r * ratio) | 0);
                        g = Math.min(255, (g * ratio) | 0);
                        b = Math.min(255, (b * ratio) | 0);
                    }
                    if (bgGrid) {
                        const scale = 255 / bgGrid[gyRow + Math.min(bgW - 1, (x * bgW / dynamicWidth) | 0)];
                        r = Math.min(255, (r * scale) | 0);
                        g = Math.min(255, (g * scale) | 0);
                        b = Math.min(255, (b * scale) | 0);
                    }
                    if (doSat) {
                        const luma = 0.299 * r + 0.587 * g + 0.114 * b;
                        r = luma + (r - luma) * sat;
                        g = luma + (g - luma) * sat;
                        b = luma + (b - luma) * sat;
                        r = r < 0 ? 0 : (r > 255 ? 255 : r | 0);
                        g = g < 0 ? 0 : (g > 255 ? 255 : g | 0);
                        b = b < 0 ? 0 : (b > 255 ? 255 : b | 0);
                    }
                    data[i] = lut[r]; data[i + 1] = lut[g]; data[i + 2] = lut[b]; data[i + 3] = 255;
                }
            }
        } else {
            const isThresh = (filterMode === 'THRESHOLD');
            const bgGrid = bgInfo ? bgInfo.grid : null;
            const bgW = bgInfo ? bgInfo.gw : 0;
            const bgH = bgInfo ? bgInfo.gh : 0;

            for (let y = 0; y < dynamicHeight; y++) {
                if ((y & 63) === 0 && performance.now() - sliceStart > 12) {
                    await yieldStudioFrame();
                    if (token !== studioSessionToken || modeAtStart !== currentMode) {
                        outCanvas.width = 1; outCanvas.height = 1;
                        return null;
                    }
                    sliceStart = performance.now();
                }
                let rowOff = y * dynamicWidth * 4;
                const gyRow = bgGrid ? (Math.min(bgH - 1, (y * bgH / dynamicHeight) | 0) * bgW) : 0;
                for (let x = 0; x < dynamicWidth; x++) {
                    const i = rowOff + (x << 2);
                    let gray = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
                    if (bgGrid) {
                        gray = Math.min(255, ((gray * 255) / bgGrid[gyRow + Math.min(bgW - 1, (x * bgW / dynamicWidth) | 0)]) | 0);
                    }
                    let outVal = lut[gray];
                    if (isThresh) outVal = outVal >= 175 ? 255 : 0;
                    data[i] = outVal; data[i + 1] = outVal; data[i + 2] = outVal; data[i + 3] = 255;
                }
            }
        }

        if (!isLive && sharpness > 0.01) {
            const ok = await applyUnsharpMaskChunked(data, dynamicWidth, dynamicHeight, sharpness, !isColorMode, token);
            if (!ok || token !== studioSessionToken || modeAtStart !== currentMode) {
                outCanvas.width = 1; outCanvas.height = 1;
                return null;
            }
        }

        if (token !== studioSessionToken || modeAtStart !== currentMode) {
            outCanvas.width = 1; outCanvas.height = 1;
            return null;
        }
        outCtx.putImageData(imgData, 0, 0);
        commitTransformedCanvasToUI(outCanvas);
        return outCanvas;
    } catch (err) {
        console.warn('Studio transform fallback:', err);
        const fallbackCanvas = renderCanvasFallbackPreview(hiddenCanvas, displayW, displayH);
        if (fallbackCanvas && token === studioSessionToken) commitTransformedCanvasToUI(fallbackCanvas);
        return fallbackCanvas;
    } finally {
        if (workingCanvas) {
            workingCanvas.width = 1;
            workingCanvas.height = 1;
        }
    }
}

function drawIDPreviewComposite() {
    if (currentMode !== 'ID') return;
    const containerIdDst = document.getElementById('container-id-dst');
    if (containerIdDst && containerIdDst.style.display === 'none') {
        containerIdDst.style.display = 'inline-block';
    }
    let canvasDst = document.getElementById('canvas-id-dst');
    if (!canvasDst) return;
    canvasDst.style.display = 'block';

    let orient = document.getElementById('control-id-orientation') ? document.getElementById('control-id-orientation').value : 'H';
    let wBox = 800;
    let hBox;
    
    if (orient === 'V') {
        // Vertical ISO CR80 aspect ratio (53.98mm width × 85.6mm height)
        hBox = Math.round(wBox * (85.6 / 53.98));
    } else {
        // Horizontal ISO CR80 aspect ratio (85.6mm width × 53.98mm height)
        hBox = Math.round(wBox * (53.98 / 85.6));
    }
    
    const headerSpace = 24;
    const gap = 16;
    const totalHeight = headerSpace + hBox + gap + headerSpace + hBox + 16;

    // Save slot geometry for click-hit detection
    idSlotGeometry.slot1 = { y: headerSpace, h: hBox, w: wBox };
    idSlotGeometry.slot2 = { y: headerSpace + hBox + gap + headerSpace, h: hBox, w: wBox };

    canvasDst.width = wBox;
    canvasDst.height = totalHeight;

    // Fit slots 1 and 2 inside canvas viewport so scrolling is not required
    let viewportDst = document.getElementById('viewport-dst');
    let vpDstW = viewportDst && viewportDst.clientWidth > 50 ? viewportDst.clientWidth : 500;
    let vpDstH = viewportDst && viewportDst.clientHeight > 50 ? viewportDst.clientHeight : 500;

    let availW = Math.max(100, vpDstW - 20);
    let availH = Math.max(100, vpDstH - 20);

    let fitScale = Math.min(availW / canvasDst.width, availH / canvasDst.height);
    let displayW = Math.max(120, Math.round(canvasDst.width * fitScale));
    let displayH = Math.max(120, Math.round(canvasDst.height * fitScale));

    canvasDst.style.width = displayW + 'px';
    canvasDst.style.height = displayH + 'px';

    updateContainerTransform('dst');

    let ctx = canvasDst.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.fillStyle = "#ffffff"; 
    ctx.fillRect(0, 0, canvasDst.width, canvasDst.height); 

    // Target slot fallback
    let currentTarget = activeSlot || (!idLeftCanvas ? 'left' : (!idRightCanvas ? 'right' : 'left'));

    // Highlight the active assign buttons in sidebar
    let btnLeft = document.getElementById('btn-assign-left');
    let btnRight = document.getElementById('btn-assign-right');
    if (btnLeft && btnRight) {
        if (currentTarget === 'left') {
            btnLeft.style.boxShadow = '0 0 0 2px #0284c7, 0 4px 12px rgba(2, 132, 199, 0.4)';
            btnRight.style.boxShadow = '';
        } else {
            btnRight.style.boxShadow = '0 0 0 2px #b621fe, 0 4px 12px rgba(182, 33, 254, 0.4)';
            btnLeft.style.boxShadow = '';
        }
    }

    // Live cropped canvas of currently active image
    let liveCanvas = tempCurrentCroppedCanvas || null;

    // Show live preview in Slot 1 if target is 'left' and liveCanvas exists
    let showLiveInSlot1 = (currentTarget === 'left' && liveCanvas !== null);
    let slot1Source = showLiveInSlot1 ? liveCanvas : idLeftCanvas;

    // Show live preview in Slot 2 if target is 'right' and liveCanvas exists
    let showLiveInSlot2 = (currentTarget === 'right' && liveCanvas !== null);
    let slot2Source = showLiveInSlot2 ? liveCanvas : idRightCanvas;

    // ─── SLOT 1 (TOP) ───
    const y1 = headerSpace;
    const isSlot1Active = (currentTarget === 'left');
    
    ctx.fillStyle = isSlot1Active ? "#0284c7" : "#0f172a"; 
    ctx.font = isSlot1Active ? "bold 13px Inter, sans-serif" : "600 13px Inter, sans-serif";
    ctx.textAlign = "left";
    let slot1Label = "Slot 1 (Front)";
    if (showLiveInSlot1) {
        slot1Label += " • LIVE PREVIEW";
    } else if (idLeftCanvas) {
        slot1Label += " • ASSIGNED ✓";
    }
    ctx.fillText(slot1Label, 8, y1 - 8);

    if (slot1Source) { 
        ctx.drawImage(slot1Source, 0, y1, wBox, hBox); 
        if (showLiveInSlot1) {
            ctx.strokeStyle = "#0284c7"; 
            ctx.lineWidth = 4; 
            ctx.strokeRect(0, y1, wBox, hBox); 
            // Draw live badge
            ctx.fillStyle = "#0284c7";
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(wBox - 116, y1 + 8, 108, 22, 6);
            else ctx.rect(wBox - 116, y1 + 8, 108, 22);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 10px Inter, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("● LIVE PREVIEW", wBox - 62, y1 + 23);
            ctx.textAlign = "left";
        } else if (idLeftCanvas) {
            ctx.strokeStyle = isSlot1Active ? "#0284c7" : "#10b981"; 
            ctx.lineWidth = 3; 
            ctx.strokeRect(0, y1, wBox, hBox); 
            // Draw green check badge
            ctx.fillStyle = "#10b981";
            ctx.beginPath();
            ctx.arc(wBox - 16, y1 + 16, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 11px Inter, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("✓", wBox - 16, y1 + 20);
            ctx.textAlign = "left";
        }
    } else { 
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(0, y1, wBox, hBox);
        ctx.strokeStyle = isSlot1Active ? "#0284c7" : "#cbd5e1"; 
        ctx.lineWidth = isSlot1Active ? 3 : 2; 
        ctx.strokeRect(0, y1, wBox, hBox); 
        ctx.textAlign = "center";
        ctx.fillStyle = "#475569";
        ctx.font = "bold 13px Inter, sans-serif";
        ctx.fillText("Slot 1 (Front) — Empty", wBox / 2, y1 + (hBox / 2) - 6);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "12px Inter, sans-serif";
        ctx.fillText("Select image & click 'Send to Slot 1'", wBox / 2, y1 + (hBox / 2) + 12);
        ctx.textAlign = "left";
    }

    // ─── SLOT 2 (BOTTOM) ───
    const y2 = y1 + hBox + gap + headerSpace;
    const isSlot2Active = (currentTarget === 'right');

    ctx.fillStyle = isSlot2Active ? "#b621fe" : "#0f172a"; 
    ctx.font = isSlot2Active ? "bold 13px Inter, sans-serif" : "600 13px Inter, sans-serif";
    ctx.textAlign = "left";
    let slot2Label = "Slot 2 (Back)";
    if (showLiveInSlot2) {
        slot2Label += " • LIVE PREVIEW";
    } else if (idRightCanvas) {
        slot2Label += " • ASSIGNED ✓";
    }
    ctx.fillText(slot2Label, 8, y2 - 8);

    if (slot2Source) { 
        ctx.drawImage(slot2Source, 0, y2, wBox, hBox); 
        if (showLiveInSlot2) {
            ctx.strokeStyle = "#b621fe"; 
            ctx.lineWidth = 4; 
            ctx.strokeRect(0, y2, wBox, hBox); 
            // Draw live badge
            ctx.fillStyle = "#b621fe";
            ctx.beginPath();
            if (ctx.roundRect) ctx.roundRect(wBox - 116, y2 + 8, 108, 22, 6);
            else ctx.rect(wBox - 116, y2 + 8, 108, 22);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 10px Inter, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("● LIVE PREVIEW", wBox - 62, y2 + 23);
            ctx.textAlign = "left";
        } else if (idRightCanvas) {
            ctx.strokeStyle = isSlot2Active ? "#b621fe" : "#10b981"; 
            ctx.lineWidth = 3; 
            ctx.strokeRect(0, y2, wBox, hBox); 
            // Draw green check badge
            ctx.fillStyle = "#10b981";
            ctx.beginPath();
            ctx.arc(wBox - 16, y2 + 16, 9, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = "#ffffff";
            ctx.font = "bold 11px Inter, sans-serif";
            ctx.textAlign = "center";
            ctx.fillText("✓", wBox - 16, y2 + 20);
            ctx.textAlign = "left";
        }
    } else { 
        ctx.fillStyle = "#f8fafc";
        ctx.fillRect(0, y2, wBox, hBox);
        ctx.strokeStyle = isSlot2Active ? "#b621fe" : "#cbd5e1"; 
        ctx.lineWidth = isSlot2Active ? 3 : 2; 
        ctx.strokeRect(0, y2, wBox, hBox); 
        ctx.textAlign = "center";
        ctx.fillStyle = "#475569";
        ctx.font = "bold 13px Inter, sans-serif";
        ctx.fillText("Slot 2 (Back) — Empty", wBox / 2, y2 + (hBox / 2) - 6);
        ctx.fillStyle = "#94a3b8";
        ctx.font = "12px Inter, sans-serif";
        ctx.fillText("Select image & click 'Send to Slot 2'", wBox / 2, y2 + (hBox / 2) + 12);
        ctx.textAlign = "left";
    }
}

function saveCurrentPairToBucket() {
    if (!idLeftCanvas && !idRightCanvas) { 
        showStudioNotice("Load content into slots first before saving!", "err"); 
        return; 
    }
    let savedLeft = null; 
    if(idLeftCanvas) { 
        savedLeft = document.createElement('canvas'); 
        savedLeft.width = idLeftCanvas.width; 
        savedLeft.height = idLeftCanvas.height; 
        savedLeft.getContext('2d').drawImage(idLeftCanvas, 0, 0); 
    }
    let savedRight = null; 
    if(idRightCanvas) { 
        savedRight = document.createElement('canvas'); 
        savedRight.width = idRightCanvas.width; 
        savedRight.height = idRightCanvas.height; 
        savedRight.getContext('2d').drawImage(idRightCanvas, 0, 0); 
    }
    bucketPairs.push({ id: Date.now() + Math.random(), left: savedLeft, right: savedRight }); 
    activeBucketIdx = bucketPairs.length - 1; 
    rebuildBucketDOM();
    saveStudioToDB('ID');
}

function rebuildBucketDOM() {
    let row = document.getElementById('bucket-item-row'); 
    row.innerHTML = '';
    let countEl = document.getElementById('bucket-count');
    if (countEl) countEl.innerText = `${bucketPairs.length} Sets`;

    if(bucketPairs.length === 0) { 
        row.innerHTML = '<span style="color: var(--text-muted); font-size: 13px;">No layout bundles saved yet.</span>'; 
        activeBucketIdx = -1; 
        return; 
    }
    bucketPairs.forEach((pair, index) => {
        let card = document.createElement('div'); 
        card.className = `bucket-pair-card ${index === activeBucketIdx ? 'selected' : ''}`; 
        card.onclick = () => loadBucketPairToWorkspace(index);
        
        let del = document.createElement('button'); 
        del.className = 'bucket-pair-delete'; 
        del.innerHTML = '&times;';
        del.onclick = (e) => { 
            e.stopPropagation(); 
            const removedPair = bucketPairs.splice(index, 1)[0];
            if (removedPair) {
                if (removedPair.left) { removedPair.left.width = 1; removedPair.left.height = 1; removedPair.left = null; }
                if (removedPair.right) { removedPair.right.width = 1; removedPair.right.height = 1; removedPair.right = null; }
            }
            if (index < activeBucketIdx) activeBucketIdx--;
            else if (activeBucketIdx >= bucketPairs.length) activeBucketIdx = bucketPairs.length - 1;
            if (activeBucketIdx !== -1) { 
                loadBucketPairToWorkspace(activeBucketIdx); 
            } else { 
                idLeftCanvas = null; 
                idRightCanvas = null; 
                tempCurrentCroppedCanvas = null; 
                drawIDPreviewComposite(); 
            } 
            rebuildBucketDOM(); 
            saveStudioToDB('ID');
        };
        
        let slotL = document.createElement('div'); 
        slotL.className = 'bucket-mini-slot'; 
        if(pair.left) { 
            let imgL = document.createElement('img'); 
            imgL.src = pair.left.toDataURL('image/jpeg', 0.4); 
            slotL.appendChild(imgL); 
        } else { 
            slotL.innerText = 'Empty'; 
        }
        
        let slotR = document.createElement('div'); 
        slotR.className = 'bucket-mini-slot'; 
        if(pair.right) { 
            let imgR = document.createElement('img'); 
            imgR.src = pair.right.toDataURL('image/jpeg', 0.4); 
            slotR.appendChild(imgR); 
        } else { 
            slotR.innerText = 'Empty'; 
        }
        
        let lbl = document.createElement('div'); 
        lbl.className = 'bucket-label'; 
        lbl.innerText = `Set #${index + 1}`; 
        
        card.appendChild(del); 
        card.appendChild(slotL); 
        card.appendChild(slotR); 
        card.appendChild(lbl); 
        row.appendChild(card);
    });
}

function loadBucketPairToWorkspace(index) {
    if(index < 0 || index >= bucketPairs.length) return;
    activeBucketIdx = index; 
    let pair = bucketPairs[index];
    
    if(pair.left) { 
        idLeftCanvas = document.createElement('canvas'); 
        idLeftCanvas.width = pair.left.width; 
        idLeftCanvas.height = pair.left.height; 
        idLeftCanvas.getContext('2d').drawImage(pair.left, 0, 0); 
    } else { 
        idLeftCanvas = null; 
    }
    
    if(pair.right) { 
        idRightCanvas = document.createElement('canvas'); 
        idRightCanvas.width = pair.right.width; 
        idRightCanvas.height = pair.right.height; 
        idRightCanvas.getContext('2d').drawImage(pair.right, 0, 0); 
    } else { 
        idRightCanvas = null; 
    }
    
    document.getElementById('screen2-title').innerText = "ID Composite Studio View Slots"; 
    rebuildBucketDOM(); 
    drawIDPreviewComposite();
}

function printScannedDocument() { 
    let activeCanvas = getOrGenerateCroppedCanvas();
    if (!activeCanvas) { 
        showStudioNotice("Please load or select an image first!", "err"); 
        return; 
    } 
    openDocPrintPreview(); 
}

function openDocPrintPreview() {
    let activeCanvas = getOrGenerateCroppedCanvas();
    if (!activeCanvas) return;
    let modal = document.getElementById('doc-print-modal'); 
    let img = document.getElementById('doc-print-img'); 
    img.src = activeCanvas.toDataURL('image/jpeg', 1.0);
    docPrintState = { x: 0, y: 0, scale: 1, dragging: false, startX: 0, startY: 0, baseX: 0, baseY: 0 }; 
    document.getElementById('doc-print-scale').value = 100; 
    document.documentElement.classList.add('print-modal-open');
    document.body.classList.add('print-modal-open');
    modal.classList.add('active'); 
    modal.setAttribute('aria-hidden', 'false'); 
    const stage = modal.querySelector('.doc-print-stage');
    if (stage) stage.scrollTop = 0;
    initDocPrintDrag();
    updateDocPrintPreview();
}

function updateDocPrintPreview() {
    let img = document.getElementById('doc-print-img'); 
    if (!img) return;
    docPrintState.scale = parseInt(document.getElementById('doc-print-scale').value, 10) / 100; 
    img.style.width = (docPrintState.scale * 100) + '%'; 
    img.style.left = docPrintState.x + 'px'; 
    img.style.top = docPrintState.y + 'px';
}

function closeDocPrintPreview() { 
    let modal = document.getElementById('doc-print-modal'); 
    if (modal) {
        modal.classList.remove('active'); 
        modal.setAttribute('aria-hidden', 'true'); 
    }
    const passportModal = document.getElementById('passport-print-modal');
    if (!passportModal || !passportModal.classList.contains('active')) {
        document.documentElement.classList.remove('print-modal-open');
        document.body.classList.remove('print-modal-open');
    }
}

async function confirmDocPrintPreview() {
    let printArea = document.getElementById('print-area'); 
    let img = document.getElementById('doc-print-img'); 
    if (!printArea || !img) return;
    printArea.innerHTML = '';
    
    let wrapper = document.createElement('div'); 
    wrapper.className = 'print-doc-stage'; 
    let printImg = document.createElement('img'); 
    printImg.src = img.src; 
    printImg.className = 'print-doc-draggable';
    printImg.style.width = (docPrintState.scale * 210) + 'mm'; 
    printImg.style.left = (docPrintState.x * 0.264583) + 'mm'; 
    printImg.style.top = (docPrintState.y * 0.264583) + 'mm';
    
    wrapper.appendChild(printImg); 
    printArea.appendChild(wrapper); 
    closeDocPrintPreview(); 

    if (printImg.decode) {
        await printImg.decode().catch(() => {});
    }
    await new Promise(resolve => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                setTimeout(resolve, 150);
            });
        });
    });

    window.print();
}

/**
 * ID CARD PRINTING WITH ISO CR80 DIMENSIONS, CORNER RADIUS, AND BATCH GRID
 * Ensures images are fully decoded and painted before opening the browser print dialog.
 */
async function printIDCards(isSingle) {
    if (isSingle && !idLeftCanvas && !idRightCanvas) { 
        showStudioNotice("No card assigned inside slots!", "err"); 
        return; 
    }
    if (!isSingle && (!idLeftCanvas || !idRightCanvas)) { 
        showStudioNotice("Both left and right slots must be assigned for side-by-side printing!", "err"); 
        return; 
    }
    
    let printArea = document.getElementById('print-area'); 
    if (!printArea) {
        printArea = document.createElement('div');
        printArea.id = 'print-area';
        document.body.appendChild(printArea);
    }
    printArea.innerHTML = '';
    
    let orient = document.getElementById('control-id-orientation') ? document.getElementById('control-id-orientation').value : 'H';
    let includeCrop = document.getElementById('check-crop-marks') ? document.getElementById('check-crop-marks').checked : true;
    let cardClass = orient === 'V' ? 'print-card vertical' : 'print-card';
    if(includeCrop) cardClass += ' print-card-trimmed';

    let imgsToLoad = [];

    if (isSingle) {
        let activeCanvas = idLeftCanvas ? idLeftCanvas : idRightCanvas; 
        let img = document.createElement('img'); 
        img.className = cardClass;
        img.src = activeCanvas.toDataURL('image/png'); 
        imgsToLoad.push(img);
        
        let wrapper = document.createElement('div'); 
        wrapper.className = 'print-center' + (orient === 'V' ? ' vertical' : ''); 
        wrapper.appendChild(img); 
        printArea.appendChild(wrapper);
    } else {
        let imgL = document.createElement('img'); 
        imgL.className = cardClass;
        imgL.src = idLeftCanvas.toDataURL('image/png'); 
        imgsToLoad.push(imgL);
        
        let imgR = document.createElement('img'); 
        imgR.className = cardClass;
        imgR.src = idRightCanvas.toDataURL('image/png'); 
        imgsToLoad.push(imgR);
        
        let wrapper = document.createElement('div'); 
        wrapper.className = 'print-container' + (orient === 'V' ? ' vertical' : ''); 
        wrapper.appendChild(imgL); 
        wrapper.appendChild(imgR); 
        printArea.appendChild(wrapper);
    }

    // Await full image decoding so pixels are ready on the first print trigger
    await Promise.all(imgsToLoad.map(img => {
        if (img.decode) {
            return img.decode().catch(() => new Promise(res => {
                if (img.complete) return res();
                img.onload = res;
                img.onerror = res;
            }));
        }
        return new Promise(res => {
            if (img.complete) return res();
            img.onload = res;
            img.onerror = res;
        });
    }));

    // Double frame wait + timeout to ensure compositor commits raster before print dialog snapshots
    await new Promise(resolve => {
        requestAnimationFrame(() => {
            requestAnimationFrame(() => {
                setTimeout(resolve, 150);
            });
        });
    });

    window.print();
}

function processAllImages() {
    if (imageArray.length === 0) return; 
    saveCurrentActiveImageState();

    // Get current master adjustment settings from UI controls
    let sc = document.getElementById('slider-contrast');
    let sb = document.getElementById('slider-brightness');
    let ss = document.getElementById('slider-saturation');
    let sh = document.getElementById('slider-sharpness');
    let rot = document.getElementById('control-rotation');

    let masterContrast = sc ? parseFloat(sc.value) : 1.0;
    let masterBrightness = sb ? parseInt(sb.value, 10) : 0;
    let masterSaturation = ss ? parseFloat(ss.value) : 1.0;
    let masterSharpness = sh ? parseFloat(sh.value) : 0.0;
    let masterShadowRemoval = shadowRemovalActive;
    let masterFilterMode = filterMode || 'GRAYSCALE';
    let masterRotation = rot ? parseInt(rot.value, 10) : 0;

    // Apply adjustments to all pages
    imageArray.forEach(imgObj => {
        imgObj.contrast = masterContrast;
        imgObj.brightness = masterBrightness;
        imgObj.saturation = masterSaturation;
        imgObj.sharpness = masterSharpness;
        imgObj.shadowRemoval = masterShadowRemoval;
        imgObj.filterMode = masterFilterMode;
        imgObj.rotation = masterRotation;
    });

    let indexBackup = activeIndex !== -1 ? activeIndex : 0;
    let btnOpt = document.getElementById('btn-optimize-all');
    let originalText = btnOpt ? btnOpt.innerText : 'Batch Optimize All Pages';

    if (btnOpt) {
        btnOpt.disabled = true;
    }

    let chainProcess = async (idx) => {
        if (idx >= imageArray.length) {
            setActiveImage(indexBackup);
            if (btnOpt) {
                btnOpt.disabled = false;
                btnOpt.innerText = originalText;
            }
            showStudioNotice(`Batch optimization completed for all ${imageArray.length} page(s).`, 'ok');
            scheduleStudioDBSave(800);
            return;
        }

        if (btnOpt) {
            btnOpt.innerText = `Processing (${idx + 1}/${imageArray.length})...`;
        }

        setActiveImage(idx);
        await new Promise(r => setTimeout(r, 20));
        await processImageTransform({ isLive: false, token: studioSessionToken });
        await new Promise(r => setTimeout(r, 15));
        chainProcess(idx + 1);
    };
    chainProcess(0);
}

function initDocPrintDrag() {
    let img = document.getElementById('doc-print-img'); 
    if (!img || img.dataset.dragReady === '1') return; 
    img.dataset.dragReady = '1';
    
    const start = (e) => { 
        e.preventDefault(); 
        let p = e.touches ? e.touches[0] : e; 
        docPrintState.dragging = true; 
        docPrintState.startX = p.clientX; 
        docPrintState.startY = p.clientY; 
        docPrintState.baseX = docPrintState.x; 
        docPrintState.baseY = docPrintState.y; 
    };
    
    const move = (e) => { 
        if (!docPrintState.dragging) return; 
        let p = e.touches ? e.touches[0] : e; 
        docPrintState.x = docPrintState.baseX + (p.clientX - docPrintState.startX); 
        docPrintState.y = docPrintState.baseY + (p.clientY - docPrintState.startY); 
        updateDocPrintPreview(); 
    };
    
    const end = () => { 
        docPrintState.dragging = false; 
    };
    
    img.addEventListener('mousedown', start); 
    img.addEventListener('touchstart', start, {passive:false}); 
    window.addEventListener('mousemove', move); 
    window.addEventListener('touchmove', move, {passive:false}); 
    window.addEventListener('mouseup', end); 
    window.addEventListener('touchend', end);
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const modal = document.getElementById('doc-print-modal');
            if (modal && modal.classList.contains('active')) {
                closeDocPrintPreview();
            }
        }
    });
}

onDomReady(initDocPrintDrag);

// Universal Image Download Filename Modal state and handlers
let pendingDownloadDataUrl = null;
let pendingDownloadBlob = null;
let pendingDownloadDefaultExt = 'jpg';

function onDownloadExtChange(newExt) {
    pendingDownloadDefaultExt = (newExt || 'jpg').replace(/^\./, '').toLowerCase();
}

function triggerDownloadWithFilenameModal(dataUrl, defaultName, ext = 'jpg', dimText = '', estSizeText = '', blob = null) {
    if (!dataUrl && !blob) return;
    pendingDownloadDataUrl = dataUrl || '';
    pendingDownloadBlob = blob || null;
    pendingDownloadDefaultExt = ext.replace(/^\./, '').toLowerCase();

    let modal = document.getElementById('dl-filename-modal');
    let input = document.getElementById('dlModalFilenameInput');
    let extSelect = document.getElementById('dlModalExtSelect');
    let dimEl = document.getElementById('dlModalDim');
    let sizeEl = document.getElementById('dlModalEstSize');

    if (extSelect) {
        // Find matching option or set value
        let match = Array.from(extSelect.options).find(o => o.value === pendingDownloadDefaultExt || (pendingDownloadDefaultExt === 'jpeg' && o.value === 'jpg'));
        if (match) {
            extSelect.value = match.value;
            pendingDownloadDefaultExt = match.value;
        } else {
            extSelect.value = 'jpg';
            pendingDownloadDefaultExt = 'jpg';
        }
    }
    if (input) {
        input.value = defaultName ? defaultName.replace(/\.[a-zA-Z0-9]+$/, '') : `Image_Export_${Date.now()}`;
    }
    if (dimEl) dimEl.textContent = dimText ? `Dimensions: ${dimText}` : '';
    if (sizeEl) sizeEl.textContent = estSizeText ? `Size: ${estSizeText}` : '';

    if (modal) {
        modal.style.display = 'flex';
        modal.setAttribute('aria-hidden', 'false');
        setTimeout(() => {
            if (input) {
                input.focus();
                input.select();
            }
        }, 50);
    } else {
        // Fallback if modal DOM element not found
        let link = document.createElement('a');
        link.download = `${defaultName}.${pendingDownloadDefaultExt}`;
        if (pendingDownloadBlob) {
            const objUrl = URL.createObjectURL(pendingDownloadBlob);
            link.href = objUrl;
            link.click();
            setTimeout(() => URL.revokeObjectURL(objUrl), 5000);
        } else {
            link.href = dataUrl;
            link.click();
        }
    }
}

function closeDownloadFilenameModal() {
    let modal = document.getElementById('dl-filename-modal');
    if (modal) {
        modal.style.display = 'none';
        modal.setAttribute('aria-hidden', 'true');
    }
    pendingDownloadDataUrl = null;
    pendingDownloadBlob = null;
}

async function confirmDownloadFilenameModal() {
    if (!pendingDownloadDataUrl && !pendingDownloadBlob) {
        closeDownloadFilenameModal();
        return;
    }
    let input = document.getElementById('dlModalFilenameInput');
    let extSelect = document.getElementById('dlModalExtSelect');
    if (extSelect) {
        pendingDownloadDefaultExt = (extSelect.value || 'jpg').toLowerCase();
    }
    let rawName = input ? input.value.trim() : '';
    if (!rawName) {
        rawName = `Scan_Export_${Date.now()}`;
    }
    // Sanitize filename
    let cleanName = rawName.replace(/[/\\?%*:|"<>]/g, '_').trim();
    cleanName = cleanName.replace(/\.[a-zA-Z0-9]+$/, '');
    let finalFilename = `${cleanName}.${pendingDownloadDefaultExt}`;

    // Rule 1: Direct exact Blob download (Zero re-encoding pass!)
    if (pendingDownloadBlob) {
        const objectUrl = URL.createObjectURL(pendingDownloadBlob);
        const link = document.createElement('a');
        link.download = finalFilename;
        link.href = objectUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        setTimeout(() => URL.revokeObjectURL(objectUrl), 10000);
        closeDownloadFilenameModal();
        return;
    }

    const currentUrl = pendingDownloadDataUrl;
    const targetExt = pendingDownloadDefaultExt;

    // Rule 2: If format matches current URL, download directly without re-encoding
    let currentExt = 'jpg';
    if (currentUrl.startsWith('data:image/png')) currentExt = 'png';
    else if (currentUrl.startsWith('data:image/webp')) currentExt = 'webp';

    if (currentExt === targetExt || (currentExt === 'jpeg' && targetExt === 'jpg') || (currentExt === 'jpg' && targetExt === 'jpeg')) {
        let link = document.createElement('a');
        link.download = finalFilename;
        link.href = currentUrl;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        closeDownloadFilenameModal();
        return;
    }

    if (targetExt === 'pdf') {
        const img = new Image();
        img.onload = async () => {
            try {
                if ((!window.jspdf || !window.jspdf.jsPDF) && window.SmartVleLibs && typeof window.SmartVleLibs.loadJsPDF === 'function') {
                    await window.SmartVleLibs.loadJsPDF();
                }
                const { jsPDF } = window.jspdf || {};
                if (jsPDF) {
                    const pdfCanvas = document.createElement('canvas');
                    pdfCanvas.width = img.width;
                    pdfCanvas.height = img.height;
                    const pdfCtx = pdfCanvas.getContext('2d');
                    pdfCtx.fillStyle = '#ffffff';
                    pdfCtx.fillRect(0, 0, pdfCanvas.width, pdfCanvas.height);
                    pdfCtx.drawImage(img, 0, 0, img.width, img.height);
                    const safeJpgUrl = pdfCanvas.toDataURL('image/jpeg', 0.96);
                    pdfCanvas.width = 1;
                    pdfCanvas.height = 1;
                    const orientation = img.width > img.height ? 'landscape' : 'portrait';
                    const pdf = new jsPDF({
                        orientation: orientation,
                        unit: 'px',
                        format: [img.width, img.height]
                    });
                    pdf.addImage(safeJpgUrl, 'JPEG', 0, 0, img.width, img.height);
                    pdf.save(finalFilename);
                } else {
                    let link = document.createElement('a');
                    link.download = finalFilename;
                    link.href = currentUrl;
                    link.click();
                }
            } catch (err) {
                let link = document.createElement('a');
                link.download = finalFilename;
                link.href = currentUrl;
                link.click();
            }
            closeDownloadFilenameModal();
        };
        img.onerror = () => {
            let link = document.createElement('a');
            link.download = finalFilename;
            link.href = currentUrl;
            link.click();
            closeDownloadFilenameModal();
        };
        img.src = currentUrl;
        return;
    }

    // Format conversion using canvas
    const img = new Image();
    img.onload = () => {
        try {
            const c = document.createElement('canvas');
            c.width = img.width;
            c.height = img.height;
            const ctx = c.getContext('2d');
            if (targetExt === 'jpg' || targetExt === 'jpeg' || targetExt === 'bmp') {
                ctx.fillStyle = '#ffffff';
                ctx.fillRect(0, 0, c.width, c.height);
            }
            ctx.drawImage(img, 0, 0);

            let mime = 'image/jpeg';
            let quality = 0.95;
            if (targetExt === 'png') { mime = 'image/png'; quality = undefined; }
            else if (targetExt === 'webp') { mime = 'image/webp'; quality = 0.95; }
            else if (targetExt === 'bmp') { mime = 'image/bmp'; quality = undefined; }
            else if (targetExt === 'gif') { mime = 'image/gif'; quality = undefined; }
            else if (targetExt === 'avif') { mime = 'image/avif'; quality = 0.95; }
            else if (targetExt === 'tiff') { mime = 'image/tiff'; quality = undefined; }

            const convertedUrl = c.toDataURL(mime, quality);
            let link = document.createElement('a');
            link.download = finalFilename;
            link.href = convertedUrl;
            link.click();
        } catch (e) {
            let link = document.createElement('a');
            link.download = finalFilename;
            link.href = currentUrl;
            link.click();
        }
        closeDownloadFilenameModal();
    };
    img.onerror = () => {
        let link = document.createElement('a');
        link.download = finalFilename;
        link.href = currentUrl;
        link.click();
        closeDownloadFilenameModal();
    };
    img.src = currentUrl;
}

function saveAsImage() { 
    let activeCanvas = getOrGenerateCroppedCanvas();
    if (!activeCanvas) {
        showStudioNotice("Please load or select an image first!", "err");
        return;
    }
    let dataUrl = activeCanvas.toDataURL('image/jpeg', 0.95);
    let defaultBase = `Smart_VLE_Scan_${activeIndex + 1}`;
    let estBytes = (dataUrl.split(',')[1] || '').length * 3 / 4;
    let estSizeStr = `~${(estBytes / 1024).toFixed(1)} KB`;
    let dimStr = `${activeCanvas.width} × ${activeCanvas.height} px`;

    triggerDownloadWithFilenameModal(dataUrl, defaultBase, 'jpg', dimStr, estSizeStr);
}

function ensurePdfImageElementReady(imgEl, pageNum, timeoutMs = 15000) {
    if (!imgEl) {
        return Promise.reject(new Error(`Page ${pageNum} source image element is missing.`));
    }
    const hasDimensions = (el) => {
        const w = el.naturalWidth || el.width || 0;
        const h = el.naturalHeight || el.height || 0;
        return w > 0 && h > 0;
    };
    if (imgEl.complete === true) {
        if (hasDimensions(imgEl)) {
            return Promise.resolve(imgEl);
        }
        return Promise.reject(new Error(`Page ${pageNum} image failed to load or has invalid dimensions.`));
    }
    return new Promise((resolve, reject) => {
        let settled = false;
        const timer = setTimeout(() => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error(`Timed out waiting for Page ${pageNum} image to finish loading.`));
        }, timeoutMs);

        const cleanup = () => {
            clearTimeout(timer);
            if (typeof imgEl.removeEventListener === 'function') {
                imgEl.removeEventListener('load', onLoad);
                imgEl.removeEventListener('error', onError);
            }
        };
        const onLoad = () => {
            if (settled) return;
            settled = true;
            cleanup();
            if (hasDimensions(imgEl)) {
                resolve(imgEl);
            } else {
                reject(new Error(`Page ${pageNum} image loaded with invalid dimensions.`));
            }
        };
        const onError = () => {
            if (settled) return;
            settled = true;
            cleanup();
            reject(new Error(`Page ${pageNum} image failed to load.`));
        };

        if (typeof imgEl.addEventListener === 'function') {
            imgEl.addEventListener('load', onLoad, { once: true });
            imgEl.addEventListener('error', onError, { once: true });
        } else {
            clearTimeout(timer);
            reject(new Error(`Page ${pageNum} image is not yet loaded.`));
        }
    });
}

async function renderPdfPageSource(imgObj, pageNum) {
    if (imgObj && imgObj.processedCanvas && imgObj.processedCanvas.width > 0 && imgObj.processedCanvas.height > 0 && typeof imgObj.processedCanvas.toDataURL === 'function') {
        const w = imgObj.processedCanvas.width;
        const h = imgObj.processedCanvas.height;
        return {
            width: w,
            height: h,
            orientation: w > h ? 'l' : 'p',
            imgData: imgObj.processedCanvas.toDataURL('image/jpeg', 0.92)
        };
    }

    if (!imgObj || !imgObj.element) {
        throw new Error(`Page ${pageNum} has no renderable image source.`);
    }

    const imgEl = await ensurePdfImageElementReady(imgObj.element, pageNum);
    const srcW = imgEl.naturalWidth || imgEl.width;
    const srcH = imgEl.naturalHeight || imgEl.height;
    if (!srcW || !srcH) {
        throw new Error(`Page ${pageNum} image has invalid dimensions.`);
    }

    const rotation = ((Number(imgObj.rotation) || 0) % 360 + 360) % 360;
    const tempCanvas = document.createElement('canvas');
    const tempCtx = tempCanvas.getContext('2d');
    if (!tempCtx) {
        throw new Error(`Unable to create canvas context for Page ${pageNum}.`);
    }

    if (rotation === 90 || rotation === 270) {
        tempCanvas.width = srcH;
        tempCanvas.height = srcW;
    } else {
        tempCanvas.width = srcW;
        tempCanvas.height = srcH;
    }

    tempCtx.fillStyle = '#ffffff';
    tempCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
    tempCtx.save();
    tempCtx.translate(tempCanvas.width / 2, tempCanvas.height / 2);
    tempCtx.rotate((rotation * Math.PI) / 180);
    tempCtx.drawImage(imgEl, -srcW / 2, -srcH / 2, srcW, srcH);
    tempCtx.restore();

    const width = tempCanvas.width;
    const height = tempCanvas.height;
    const imgData = tempCanvas.toDataURL('image/jpeg', 0.92);
    tempCanvas.width = 1;
    tempCanvas.height = 1;

    return {
        width,
        height,
        orientation: width > height ? 'l' : 'p',
        imgData
    };
}

let isSavingAllToPdf = false;
async function saveAllToPDF() {
    if (!Array.isArray(imageArray) || imageArray.length === 0) return;
    if (isSavingAllToPdf) return;

    const btnPdf = typeof document !== 'undefined' ? document.getElementById('btn-save-pdf') : null;
    const prevText = btnPdf ? btnPdf.innerText : '';
    isSavingAllToPdf = true;
    if (btnPdf) {
        btnPdf.disabled = true;
        btnPdf.innerText = 'Preparing PDF...';
    }

    if (typeof window === 'undefined' || !window.jspdf || !window.jspdf.jsPDF) {
        if (window.SmartVleLibs && typeof window.SmartVleLibs.loadJsPDF === 'function') {
            try {
                await window.SmartVleLibs.loadJsPDF();
            } catch (loadErr) {
                isSavingAllToPdf = false;
                if (btnPdf) {
                    btnPdf.disabled = imageArray.length === 0;
                    btnPdf.innerText = prevText || 'Download PDF';
                }
                showStudioNotice((loadErr && loadErr.message) ? loadErr.message : 'PDF generator library (jsPDF) failed to load. Please retry.', 'err');
                return;
            }
        }
    }

    if (typeof window === 'undefined' || !window.jspdf || !window.jspdf.jsPDF) {
        isSavingAllToPdf = false;
        if (btnPdf) {
            btnPdf.disabled = imageArray.length === 0;
            btnPdf.innerText = prevText || 'Download PDF';
        }
        showStudioNotice('PDF generator library (jsPDF) is not loaded yet. Please try again.', 'err');
        return;
    }

    const { jsPDF } = window.jspdf;

    let pdf = null;
    try {
        for (let idx = 0; idx < imageArray.length; idx++) {
            const pageData = await renderPdfPageSource(imageArray[idx], idx + 1);
            if (idx === 0) {
                pdf = new jsPDF(pageData.orientation, 'px', [pageData.width, pageData.height]);
            } else {
                pdf.addPage([pageData.width, pageData.height], pageData.orientation);
            }
            pdf.addImage(pageData.imgData, 'JPEG', 0, 0, pageData.width, pageData.height);
        }

        if (pdf) {
            const arrayBuf = pdf.output('arraybuffer');
            const blob = new Blob([arrayBuf], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const defaultBase = 'Smart_VLE_Documents';
            const sizeKB = blob.size / 1024;
            const sizeStr = sizeKB >= 1024 ? `${(sizeKB / 1024).toFixed(2)} MB` : `${sizeKB.toFixed(0)} KB`;
            const dimStr = `${imageArray.length} Page${imageArray.length !== 1 ? 's' : ''}`;

            if (typeof triggerDownloadWithFilenameModal === 'function') {
                triggerDownloadWithFilenameModal(url, defaultBase, 'pdf', dimStr, sizeStr, blob);
            } else {
                pdf.save(`${defaultBase}.pdf`);
            }
        }
    } catch (err) {
        console.error('saveAllToPDF failed:', err);
        showStudioNotice((err && err.message) ? `Failed to export PDF: ${err.message}` : 'Failed to export PDF. Please ensure all images are loaded and try again.', 'err');
    } finally {
        isSavingAllToPdf = false;
        if (btnPdf) {
            btnPdf.disabled = imageArray.length === 0;
            btnPdf.innerText = prevText || 'Download PDF';
        }
    }
}

window.addEventListener('resize', () => {
    if (typeof currentMode !== 'undefined' && currentMode === 'ID') {
        drawIDPreviewComposite();
    }
});

// ═══ MEMORY RESET HOOKS FOR SHARED STORAGE MANAGER ═══
window._resetDocMemoryState = function () {
    if (typeof docStudioState !== 'undefined') {
        docStudioState.activeIndex = -1;
        docStudioState.corners = null;
        docStudioState.tempCurrentCroppedCanvas = null;
    }
    if (currentMode === 'DOC' && typeof clearActiveDocOrIdWork === 'function') {
        clearActiveDocOrIdWork('DOC');
    }
};

window._resetIdMemoryState = function () {
    bucketPairs = [];
    activeBucketIdx = -1;
    idLeftCanvas = null;
    idRightCanvas = null;
    if (typeof idStudioState !== 'undefined') {
        idStudioState.activeIndex = -1;
        idStudioState.bucketPairs = [];
        idStudioState.activeBucketIdx = -1;
        idStudioState.idLeftCanvas = null;
        idStudioState.idRightCanvas = null;
    }
    if (typeof rebuildBucketDOM === 'function') rebuildBucketDOM();
    if (currentMode === 'ID' && typeof clearActiveDocOrIdWork === 'function') {
        clearActiveDocOrIdWork('ID');
    }
};

window._resetAllDocIdMemoryState = async function () {
    imageArray = [];
    activeIndex = -1;
    bucketPairs = [];
    activeBucketIdx = -1;
    idLeftCanvas = null;
    idRightCanvas = null;
    if (typeof docStudioState !== 'undefined') {
        docStudioState.activeIndex = -1;
        docStudioState.imageArray = [];
    }
    if (typeof idStudioState !== 'undefined') {
        idStudioState.activeIndex = -1;
        idStudioState.bucketPairs = [];
        idStudioState.idLeftCanvas = null;
        idStudioState.idRightCanvas = null;
    }
    if (typeof rebuildGalleryStrip === 'function') rebuildGalleryStrip();
    if (typeof rebuildBucketDOM === 'function') rebuildBucketDOM();
    if (typeof clearStudioCanvases === 'function') clearStudioCanvases();
    if (typeof updateButtonStates === 'function') updateButtonStates();
    const srcEmpty = document.getElementById('src-empty-msg');
    if (srcEmpty) srcEmpty.style.display = 'flex';
    const dstEmpty = document.getElementById('doc-dst-empty-msg');
    if (dstEmpty) dstEmpty.style.display = 'flex';
    const cSrc = document.getElementById('canvas-src');
    if (cSrc) cSrc.style.display = 'none';
    const cDst = document.getElementById('canvas-dst');
    if (cDst) cDst.style.display = 'none';
    const cIdDst = document.getElementById('canvas-id-dst');
    if (cIdDst) cIdDst.style.display = 'none';
};

// ═══ PRIVACY & LOCAL DATA CONTROL MANAGER ═══
if (!window.MonuStorageManager) {
window.MonuStorageManager = {
    async getStorageSummary() {
        let docCount = 0;
        let idSetCount = 0;
        let editorProjectCount = 0;
        try {
            if (window.DocIDStudioDB) {
                const docData = await window.DocIDStudioDB.get('documentData', 'session');
                if (docData && Array.isArray(docData.images)) docCount = docData.images.length;
                const idData = await window.DocIDStudioDB.get('idCardData', 'session');
                if (idData && Array.isArray(idData.bucketPairs)) idSetCount = idData.bucketPairs.length;
            }
        } catch(e) {
            console.warn('DocIDStudioDB summary read error:', e);
        }
        try {
            if (window.ImagePDFEditorDB) {
                const db = await window.ImagePDFEditorDB.init();
                const tx = db.transaction('editorProjects', 'readonly');
                const store = tx.objectStore('editorProjects');
                const req = store.getAll();
                const records = await new Promise(r => {
                    req.onsuccess = () => r(req.result || []);
                    req.onerror = () => r([]);
                });
                editorProjectCount = records.filter(rec => {
                    if (!rec || !rec.data) return false;
                    if (rec.id === 'editor_active_session') return !!(rec.data.origBlob || rec.data.currentBlob);
                    if (rec.id === 'editor_img2pdf_session') return Array.isArray(rec.data.items) && rec.data.items.length > 0;
                    if (rec.id === 'editor_pdfopt_session') return Array.isArray(rec.data.pages) && rec.data.pages.length > 0;
                    if (rec.id === 'editor_pdfwm_session') return !!(rec.data.pdfBlob);
                    if (rec.id === 'passport_active_session') return !!(rec.data.origBlob);
                    return false;
                }).length;
            }
        } catch(e) {
            console.warn('ImagePDFEditorDB summary read error:', e);
        }
        return { docCount, idSetCount, editorProjectCount };
    },
    async getDetailedStorageSummary() {
        const base = await this.getStorageSummary();
        let prefKeys = [];
        try {
            for (let i = 0; i < localStorage.length; i++) {
                const k = localStorage.key(i);
                if (k && (/^(smartvle|monu|svt|passport|doc|idcard|editor)/i.test(k))) {
                    prefKeys.push(k);
                }
            }
        } catch (e) {}
        return {
            docCount: base.docCount || 0,
            idSetCount: base.idSetCount || 0,
            editorProjectCount: base.editorProjectCount || 0,
            prefCount: prefKeys.length
        };
    },
    async clearSelectedData(opts) {
        const cfg = opts || {};
        const cleared = [];
        const failures = [];

        if (cfg.docSession) {
            try {
                if (window.DocIDStudioDB) {
                    const db = await window.DocIDStudioDB.init();
                    await new Promise((res, rej) => {
                        const tx = db.transaction('documentData', 'readwrite');
                        tx.objectStore('documentData').clear();
                        tx.oncomplete = res;
                        tx.onerror = (e) => rej(e.target.error);
                    });
                }
                if (typeof docStudioState !== 'undefined') {
                    docStudioState.activeIndex = -1;
                    docStudioState.corners = null;
                    docStudioState.tempCurrentCroppedCanvas = null;
                }
                if (currentMode === 'DOC' && typeof clearActiveDocOrIdWork === 'function') {
                    clearActiveDocOrIdWork('DOC');
                }
                cleared.push('Document Studio saved session');
            } catch (e) {
                failures.push('Document Studio storage');
            }
        }

        if (cfg.idSets) {
            try {
                if (window.DocIDStudioDB) {
                    const db = await window.DocIDStudioDB.init();
                    await new Promise((res, rej) => {
                        const tx = db.transaction('idCardData', 'readwrite');
                        tx.objectStore('idCardData').clear();
                        tx.oncomplete = res;
                        tx.onerror = (e) => rej(e.target.error);
                    });
                }
                bucketPairs = [];
                activeBucketIdx = -1;
                idLeftCanvas = null;
                idRightCanvas = null;
                if (typeof idStudioState !== 'undefined') {
                    idStudioState.activeIndex = -1;
                    idStudioState.bucketPairs = [];
                    idStudioState.activeBucketIdx = -1;
                    idStudioState.idLeftCanvas = null;
                    idStudioState.idRightCanvas = null;
                }
                if (typeof rebuildBucketDOM === 'function') rebuildBucketDOM();
                if (currentMode === 'ID' && typeof clearActiveDocOrIdWork === 'function') {
                    clearActiveDocOrIdWork('ID');
                }
                cleared.push('ID Card Studio saved sets & session');
            } catch (e) {
                failures.push('ID Card Studio storage');
            }
        }

        if (cfg.editorProjects) {
            try {
                if (typeof window.clearAllEditorSessions === 'function') {
                    await window.clearAllEditorSessions();
                }
                if (typeof window.clearSavedPassportSession === 'function') {
                    await window.clearSavedPassportSession();
                }
                if (window.ImagePDFEditorDB) {
                    const db = await window.ImagePDFEditorDB.init();
                    await new Promise((res, rej) => {
                        const tx = db.transaction('editorProjects', 'readwrite');
                        tx.objectStore('editorProjects').clear();
                        tx.oncomplete = res;
                        tx.onerror = (e) => rej(e.target.error);
                    });
                }
                cleared.push('Image Editor & Passport Maker saved items');
            } catch (e) {
                failures.push('Image Editor storage');
            }
        }

        if (cfg.preferences) {
            try {
                const toRemove = [];
                for (let i = 0; i < localStorage.length; i++) {
                    const k = localStorage.key(i);
                    if (k && /^(smartvle|monu|svt|passport|doc|idcard|editor)/i.test(k)) {
                        toRemove.push(k);
                    }
                }
                toRemove.forEach(k => localStorage.removeItem(k));
                const sessRemove = [];
                for (let i = 0; i < sessionStorage.length; i++) {
                    const k = sessionStorage.key(i);
                    if (k && /^(smartvle|monu|svt)/i.test(k)) sessRemove.push(k);
                }
                sessRemove.forEach(k => sessionStorage.removeItem(k));
                cleared.push('Saved preferences');
            } catch (e) {
                failures.push('Website preferences');
            }
        }

        return {
            success: failures.length === 0,
            cleared,
            failures
        };
    },
    async clearAllData() {
        const failures = [];

        // 1. Close open IndexedDB connections & delete databases
        try {
            if (window.DocIDStudioDB && window.DocIDStudioDB.db) {
                try { window.DocIDStudioDB.db.close(); } catch(e){}
                window.DocIDStudioDB.db = null;
            }
            if (window.ImagePDFEditorDB && window.ImagePDFEditorDB.db) {
                try { window.ImagePDFEditorDB.db.close(); } catch(e){}
                window.ImagePDFEditorDB.db = null;
            }

            const db1 = await new Promise(r => {
                const req = indexedDB.deleteDatabase('Monu_DocIDStudio_DB');
                req.onsuccess = () => r(true);
                req.onerror = () => r(false);
                req.onblocked = () => r(false);
            });
            const db2 = await new Promise(r => {
                const req = indexedDB.deleteDatabase('Monu_ImagePDFEditor_DB');
                req.onsuccess = () => r(true);
                req.onerror = () => r(false);
                req.onblocked = () => r(false);
            });
            if (!db1 || !db2) {
                failures.push('IndexedDB cache deletion');
            }
        } catch (e) {
            failures.push('IndexedDB error: ' + e.message);
        }

        // 2. Clear LocalStorage & SessionStorage
        try {
            localStorage.clear();
            sessionStorage.clear();
        } catch (e) {
            failures.push('LocalStorage/SessionStorage clear error');
        }

        // 3. Clear Service Worker Cache Storage
        try {
            if ('caches' in window) {
                const keys = await caches.keys();
                await Promise.all(keys.map(key => caches.delete(key)));
            }
        } catch (e) {
            failures.push('Cache Storage clear error');
        }

        // 4. Clear in-memory variables and state
        try {
            imageArray = [];
            activeIndex = -1;
            bucketPairs = [];
            activeBucketIdx = -1;
            idLeftCanvas = null;
            idRightCanvas = null;
            if (typeof docStudioState !== 'undefined') {
                docStudioState.activeIndex = -1;
                docStudioState.imageArray = [];
            }
            if (typeof idStudioState !== 'undefined') {
                idStudioState.activeIndex = -1;
                idStudioState.bucketPairs = [];
                idStudioState.idLeftCanvas = null;
                idStudioState.idRightCanvas = null;
            }

            // Reset UI components and canvases
            if (typeof rebuildGalleryStrip === 'function') rebuildGalleryStrip();
            if (typeof rebuildBucketDOM === 'function') rebuildBucketDOM();
            if (typeof clearStudioCanvases === 'function') clearStudioCanvases();
            if (typeof updateButtonStates === 'function') updateButtonStates();
            if (typeof window.clearAllEditorSessions === 'function') {
                await window.clearAllEditorSessions();
            } else if (typeof deleteEditorImage === 'function') {
                deleteEditorImage();
            }
            if (typeof window.clearSavedPassportSession === 'function') {
                await window.clearSavedPassportSession();
            } else if (typeof window.clearPassportWork === 'function') {
                window.clearPassportWork();
            }

            // Restore empty message placeholders
            const srcEmpty = document.getElementById('src-empty-msg');
            if (srcEmpty) srcEmpty.style.display = 'flex';
            const dstEmpty = document.getElementById('doc-dst-empty-msg');
            if (dstEmpty) dstEmpty.style.display = 'flex';
            const cSrc = document.getElementById('canvas-src');
            if (cSrc) cSrc.style.display = 'none';
            const cDst = document.getElementById('canvas-dst');
            if (cDst) cDst.style.display = 'none';
            const cIdDst = document.getElementById('canvas-id-dst');
            if (cIdDst) cIdDst.style.display = 'none';
        } catch (e) {
            console.warn('UI state reset note:', e);
        }

        if (failures.length === 0) {
            return {
                success: true,
                details: 'All locally stored documents, ID card sets, editor projects, LocalStorage entries, and Service Worker caches have been deleted.'
            };
        } else {
            return {
                success: false,
                details: 'Could not completely clear: ' + failures.join(', ')
            };
        }
    }
};
}

// ═══ CROSS-STUDIO "SEND TO" TRANSFER HELPERS ═══
function getDocStudioTransferItems(singleOnly = false) {
    if (!imageArray || imageArray.length === 0) return [];

    if (singleOnly) {
        const idx = (activeIndex >= 0 && activeIndex < imageArray.length) ? activeIndex : 0;
        const imgObj = imageArray[idx];
        let canvas = getOrGenerateCroppedCanvas();
        if (!canvas && imgObj) {
            canvas = imgObj.processedCanvas || renderRotatedOriginalToCanvas(imgObj);
        }
        if (!canvas) return [];
        const baseName = (imgObj && imgObj.name ? imgObj.name.replace(/\.[^/.]+$/, '') : `Doc_Scan_${idx + 1}`);
        return [{
            dataUrl: canvas.toDataURL('image/png'),
            name: `${baseName}_scan.png`
        }];
    }

    const items = [];
    for (let i = 0; i < imageArray.length; i++) {
        const imgObj = imageArray[i];
        let canvas = null;
        let isTemp = false;
        if (i === activeIndex) {
            canvas = getOrGenerateCroppedCanvas();
        }
        if (!canvas && imgObj.processedCanvas) {
            canvas = imgObj.processedCanvas;
        }
        if (!canvas && imgObj.element) {
            canvas = renderRotatedOriginalToCanvas(imgObj);
            isTemp = true;
        }
        if (canvas) {
            const baseName = (imgObj.name ? imgObj.name.replace(/\.[^/.]+$/, '') : `Doc_Scan_Page_${i + 1}`);
            items.push({
                dataUrl: canvas.toDataURL('image/png'),
                name: `${baseName}_p${i + 1}.png`
            });
            if (isTemp) {
                canvas.width = 1;
                canvas.height = 1;
            }
        }
    }
    return items;
}

function getIdCardStudioTransferItems() {
    const orientEl = document.getElementById('control-id-orientation');
    const orient = orientEl ? orientEl.value : 'H';
    const marksEl = document.getElementById('check-crop-marks');
    const includeBorder = marksEl ? marksEl.checked : true;

    const cardW = orient === 'V' ? 638 : 1011;
    const cardH = orient === 'V' ? 1011 : 638;
    const margin = 44;
    const gap = 44;

    if (idLeftCanvas && idRightCanvas) {
        const comp = document.createElement('canvas');
        comp.width = margin * 2 + cardW * 2 + gap;
        comp.height = margin * 2 + cardH;
        const ctx = comp.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, comp.width, comp.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';

        const x1 = margin;
        const x2 = margin + cardW + gap;
        const y = margin;
        ctx.drawImage(idLeftCanvas, x1, y, cardW, cardH);
        ctx.drawImage(idRightCanvas, x2, y, cardW, cardH);

        if (includeBorder) {
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = 2;
            ctx.strokeRect(x1, y, cardW, cardH);
            ctx.strokeRect(x2, y, cardW, cardH);
        }
        const dataUrl = comp.toDataURL('image/png');
        comp.width = 1;
        comp.height = 1;
        return [{ dataUrl, name: 'ID_Card_Front_Back.png' }];
    }

    if (idLeftCanvas || idRightCanvas) {
        const singleCanvas = idLeftCanvas || idRightCanvas;
        const comp = document.createElement('canvas');
        comp.width = margin * 2 + cardW;
        comp.height = margin * 2 + cardH;
        const ctx = comp.getContext('2d');
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, comp.width, comp.height);
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.drawImage(singleCanvas, margin, margin, cardW, cardH);
        if (includeBorder) {
            ctx.strokeStyle = '#1e293b';
            ctx.lineWidth = 2;
            ctx.strokeRect(margin, margin, cardW, cardH);
        }
        const dataUrl = comp.toDataURL('image/png');
        comp.width = 1;
        comp.height = 1;
        return [{ dataUrl, name: idLeftCanvas ? 'ID_Card_Front.png' : 'ID_Card_Back.png' }];
    }

    const activeCanvas = getOrGenerateCroppedCanvas();
    if (activeCanvas) {
        return [{
            dataUrl: activeCanvas.toDataURL('image/png'),
            name: 'ID_Card_Scanned.png'
        }];
    }
    return [];
}

async function sendStudioTo(studioType, destination) {
    if (typeof window.closeSendToMenu === 'function') {
        window.closeSendToMenu();
    }

    const singleOnly = (destination === 'editor' || destination === 'passport');
    const items = studioType === 'id'
        ? getIdCardStudioTransferItems()
        : getDocStudioTransferItems(singleOnly);

    if (!items || items.length === 0) {
        showStudioNotice(studioType === 'id'
            ? 'Please upload an ID card image or assign a Front/Back card slot first!'
            : 'Please upload or scan at least one document image first!', 'err');
        return;
    }

    const sourceLabel = studioType === 'id' ? 'ID Card Studio' : 'Document Studio';

    if (destination === 'passport') {
        const firstItem = items[0];
        if (!firstItem || !firstItem.dataUrl) return;
        const hasSpaPassport = !!document.getElementById('page-passport-maker') && typeof window.loadPassportFromDataUrl === 'function';
        if (hasSpaPassport) {
            window.loadPassportFromDataUrl(firstItem.dataUrl, sourceLabel);
            if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
                MonuRouter.navigateTo('/passport-photo-maker');
            }
            return;
        }
        try {
            if (window.ImagePDFEditorDB) {
                await window.ImagePDFEditorDB.saveEditorData('pending_passport_transfer', {
                    dataUrl: firstItem.dataUrl,
                    name: firstItem.name || 'passport_photo.jpg',
                    source: sourceLabel,
                    timestamp: Date.now()
                });
                sessionStorage.setItem('monu_pending_passport_transfer', '1');
            } else {
                sessionStorage.setItem('monu_passport_transfer_data', JSON.stringify({
                    dataUrl: firstItem.dataUrl,
                    source: sourceLabel
                }));
                sessionStorage.setItem('monu_pending_passport_transfer', '1');
            }
        } catch (err) {
            console.warn('Passport transfer DB persist warning:', err);
        }
        if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
            MonuRouter.navigateTo('/passport-photo-maker');
        } else {
            window.location.href = '/passport-photo-maker';
        }
        return;
    }

    const targetTool = destination === 'img2pdf'
        ? 'img2pdf'
        : (destination === 'pdfcompress' ? 'pdfcompress' : 'compress');
    const isPdfTarget = (targetTool === 'img2pdf' || targetTool === 'pdfcompress');
    const targetRoute = targetTool === 'img2pdf' ? '/image-to-pdf' : (targetTool === 'pdfcompress' ? '/pdf-compress' : '/image-compress');
    const payload = {
        source: sourceLabel,
        targetTool,
        items,
        timestamp: Date.now()
    };

    if (isPdfTarget) {
        const hasSpaDoc = !!document.getElementById('page-doc-studio') || !!document.getElementById('docStudioToolSwitch');
        if (hasSpaDoc && typeof window.receiveCrossStudioTransfer === 'function') {
            if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
                MonuRouter.navigateTo(targetRoute);
            } else if (typeof switchMode === 'function') {
                switchMode('DOC');
            }
            if (typeof window.switchDocStudioTool === 'function') {
                window.switchDocStudioTool(targetTool, null, true);
            }
            await window.receiveCrossStudioTransfer(payload);
            return;
        }
    } else {
        const hasSpaEditor = !!document.getElementById('page-editor-studio');
        if (hasSpaEditor && typeof window.receiveCrossStudioTransfer === 'function') {
            if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
                MonuRouter.navigateTo('/image-compress');
            } else if (typeof switchMode === 'function') {
                switchMode('EDITOR');
            }
            await window.receiveCrossStudioTransfer(payload);
            return;
        }
    }

    // Multi-page route transition: persist transfer safely in IndexedDB before reload
    try {
        if (window.ImagePDFEditorDB) {
            await window.ImagePDFEditorDB.saveEditorData('pending_cross_studio_transfer', payload);
            sessionStorage.setItem('monu_pending_transfer', '1');
        }
    } catch (err) {
        console.warn('Cross-studio transfer DB persist warning:', err);
    }

    if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
        MonuRouter.navigateTo(targetRoute);
    } else {
        window.location.href = targetRoute;
    }
}
window.sendStudioTo = sendStudioTo;

if (typeof window.openSendToMenu !== 'function') {
    let _docSendToTrigger = null;
    let _docSendToOutside = null;
    let _docSendToKey = null;

    const closeDocSendToMenu = function () {
        const existing = document.getElementById('monuSendToPopover');
        if (existing) existing.remove();
        if (_docSendToOutside) {
            document.removeEventListener('mousedown', _docSendToOutside, true);
            document.removeEventListener('touchstart', _docSendToOutside, true);
            _docSendToOutside = null;
        }
        if (_docSendToKey) {
            document.removeEventListener('keydown', _docSendToKey, true);
            _docSendToKey = null;
        }
        if (_docSendToTrigger) {
            _docSendToTrigger.setAttribute('aria-expanded', 'false');
            _docSendToTrigger = null;
        }
    };
    window.closeSendToMenu = closeDocSendToMenu;

    window.openSendToMenu = function (sourceContext, triggerBtn) {
        if (!triggerBtn) return;
        if (_docSendToTrigger === triggerBtn && document.getElementById('monuSendToPopover')) {
            closeDocSendToMenu();
            return;
        }
        closeDocSendToMenu();

        let options = [];
        if (sourceContext === 'id') {
            options = [
                { icon: '🎨', title: 'Image Editor', sub: 'Compress KB size, resize & adjust ID card colors', action: () => window.sendStudioTo('id', 'editor') },
                { icon: '📸', title: 'Passport Photo Maker', sub: 'Crop passport size, remove background & print sheet', action: () => window.sendStudioTo('id', 'passport') },
                { icon: '🖼️', title: 'Images to PDF Tool', sub: 'Convert ID card directly into PDF', action: () => window.sendStudioTo('id', 'img2pdf') },
                { icon: '🗜️', title: 'PDF Optimizer Tool', sub: 'Optimize ID card as target-KB PDF', action: () => window.sendStudioTo('id', 'pdfcompress') }
            ];
        } else {
            options = [
                { icon: '🎨', title: 'Image Editor', sub: 'Compress KB size, resize, crop & adjust colors', action: () => window.sendStudioTo('doc', 'editor') },
                { icon: '📸', title: 'Passport Photo Maker', sub: 'Crop passport size, remove background & print sheet', action: () => window.sendStudioTo('doc', 'passport') },
                { icon: '🖼️', title: 'Images to PDF Tool', sub: 'Send all scanned pages into PDF compiler', action: () => window.sendStudioTo('doc', 'img2pdf') },
                { icon: '🗜️', title: 'PDF Optimizer Tool', sub: 'Compress & optimize scanned pages into target KB PDF', action: () => window.sendStudioTo('doc', 'pdfcompress') }
            ];
        }

        const pop = document.createElement('div');
        pop.id = 'monuSendToPopover';
        pop.className = 'send-to-popover';
        pop.setAttribute('role', 'menu');

        const header = document.createElement('div');
        header.className = 'send-to-popover-header';
        header.innerHTML = '<span>Send Image To</span>';
        const closeBtn = document.createElement('button');
        closeBtn.type = 'button';
        closeBtn.className = 'send-to-close-btn';
        closeBtn.setAttribute('aria-label', 'Close menu');
        closeBtn.textContent = '✕';
        closeBtn.onclick = closeDocSendToMenu;
        header.appendChild(closeBtn);
        pop.appendChild(header);

        options.forEach((opt) => {
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'send-to-option';
            btn.setAttribute('role', 'menuitem');
            btn.innerHTML = `
                <span class="send-to-option-icon">${opt.icon}</span>
                <span class="send-to-option-text">
                    <span class="send-to-option-title">${opt.title}</span>
                    <span class="send-to-option-sub">${opt.sub}</span>
                </span>
                <span class="send-to-option-arrow">→</span>`;
            btn.onclick = (ev) => {
                ev.stopPropagation();
                closeDocSendToMenu();
                opt.action();
            };
            pop.appendChild(btn);
        });

        document.body.appendChild(pop);
        _docSendToTrigger = triggerBtn;
        triggerBtn.setAttribute('aria-expanded', 'true');

        const tr = triggerBtn.getBoundingClientRect();
        const pr = pop.getBoundingClientRect();
        const spaceBelow = window.innerHeight - tr.bottom;
        const spaceAbove = tr.top;
        const top = (spaceBelow >= pr.height + 12 || spaceBelow >= spaceAbove)
            ? Math.min(window.innerHeight - pr.height - 12, tr.bottom + 8)
            : Math.max(12, tr.top - pr.height - 8);
        let left = tr.left + (tr.width / 2) - (pr.width / 2);
        left = Math.max(12, Math.min(left, window.innerWidth - pr.width - 12));

        pop.style.top = `${Math.round(top)}px`;
        pop.style.left = `${Math.round(left)}px`;

        _docSendToOutside = (ev) => {
            if (!pop.contains(ev.target) && ev.target !== triggerBtn && !triggerBtn.contains(ev.target)) {
                closeDocSendToMenu();
            }
        };
        _docSendToKey = (ev) => {
            if (ev.key === 'Escape') closeDocSendToMenu();
        };
        setTimeout(() => {
            document.addEventListener('mousedown', _docSendToOutside, true);
            document.addEventListener('touchstart', _docSendToOutside, true);
            document.addEventListener('keydown', _docSendToKey, true);
        }, 0);
    };
}

// ═══ CONTEXT MENU HELPERS: DOC & ID STUDIO RESET / CLEAR ═══
window.hasDocOrIdWork = function(mode) {
    const m = mode || currentMode;
    if (m === 'DOC') {
        if (docStudioActiveSubTool === 'img2pdf' || docStudioActiveSubTool === 'pdfcompress') {
            return typeof window.hasEditorToolWork === 'function' ? window.hasEditorToolWork(docStudioActiveSubTool) : false;
        }
        return Array.isArray(imageArray) && imageArray.length > 0;
    }
    if (m === 'ID') {
        return (Array.isArray(imageArray) && imageArray.length > 0) || !!idLeftCanvas || !!idRightCanvas;
    }
    return false;
};

window.resetActiveDocOrIdTool = function(mode) {
    const m = mode || currentMode;
    if (m === 'DOC' && (docStudioActiveSubTool === 'img2pdf' || docStudioActiveSubTool === 'pdfcompress')) {
        if (typeof window.resetActiveEditorTool === 'function') {
            window.resetActiveEditorTool(docStudioActiveSubTool);
        }
        return;
    }
    // Reset current sliders, filter, shadow, rotation, zoom, pan, and quad corners
    const sc = document.getElementById('slider-contrast'); if (sc) sc.value = 1.6;
    const sb = document.getElementById('slider-brightness'); if (sb) sb.value = -135;
    const ss = document.getElementById('slider-saturation'); if (ss) ss.value = 1.0;
    const sh = document.getElementById('slider-sharpness'); if (sh) sh.value = 0.0;
    const rot = document.getElementById('control-rotation'); if (rot) rot.value = '0';

    shadowRemovalActive = false;
    const btnSr = document.getElementById('btn-shadow-removal');
    if (btnSr) {
        btnSr.innerText = 'Shadow: OFF';
        btnSr.classList.remove('active');
    }
    filterMode = 'GRAYSCALE';
    setFilterMode('GRAYSCALE');

    if (m === 'ID') {
        const orientEl = document.getElementById('control-id-orientation');
        if (orientEl) orientEl.value = 'H';
        const cmEl = document.getElementById('check-crop-marks');
        if (cmEl) cmEl.checked = true;
    }

    zoomSrc = 1.0; panSrc = { x: 0, y: 0 }; updateContainerTransform('src');
    zoomDst = 1.0; panDst = { x: 0, y: 0 }; updateContainerTransform('dst');

    if (activeIndex !== -1 && imageArray[activeIndex]) {
        const imgObj = imageArray[activeIndex];
        imgObj.rotation = 0;
        imgObj.corners = null;
        imgObj.cornersDisplayDim = null;
        imgObj.processedCanvas = null;
        imgObj.contrast = 1.6;
        imgObj.brightness = -135;
        imgObj.saturation = 1.0;
        imgObj.sharpness = 0.0;
        imgObj.shadowRemoval = false;
        imgObj.filterMode = 'GRAYSCALE';
        setActiveImage(activeIndex);
    } else {
        updateSlidersLive();
    }
    saveStudioToDB(m === 'ID' ? 'ID' : 'DOC');
};

window.clearActiveDocOrIdWork = function(mode) {
    const m = mode || currentMode;
    if (m === 'DOC' && (docStudioActiveSubTool === 'img2pdf' || docStudioActiveSubTool === 'pdfcompress')) {
        if (typeof window.clearActiveEditorWork === 'function') {
            window.clearActiveEditorWork(docStudioActiveSubTool);
        }
        return;
    }

    studioSessionToken++;
    clearTimeout(transformTimer); transformTimer = null;
    clearTimeout(fullResTransformTimer); fullResTransformTimer = null;
    clearTimeout(studioDBSaveTimer); studioDBSaveTimer = null;
    if (liveTransformFrame) {
        cancelAnimationFrame(liveTransformFrame);
        liveTransformFrame = null;
    }

    tempCurrentCroppedCanvas = null;
    if (Array.isArray(imageArray)) {
        imageArray.forEach(item => {
            if (!item) return;
            if (item.processedCanvas) {
                item.processedCanvas.width = 1;
                item.processedCanvas.height = 1;
                item.processedCanvas = null;
            }
            if (item.objectUrl) {
                try { URL.revokeObjectURL(item.objectUrl); } catch (_) {}
                item.objectUrl = null;
            }
            item.blob = null;
            item.element = null;
        });
    }
    imageArray = [];
    activeIndex = -1;
    corners = null;
    zoomSrc = 1.0; panSrc = { x: 0, y: 0 }; updateContainerTransform('src');
    zoomDst = 1.0; panDst = { x: 0, y: 0 }; updateContainerTransform('dst');

    if (typeof rebuildGalleryStrip === 'function') rebuildGalleryStrip();
    if (typeof clearStudioCanvases === 'function') clearStudioCanvases();
    if (typeof updateButtonStates === 'function') updateButtonStates();

    if (m === 'ID') {
        idLeftCanvas = null;
        idRightCanvas = null;
        activeSlot = 'left';
        idStudioState.activeIndex = -1;
        idStudioState.corners = null;
        idStudioState.tempCurrentCroppedCanvas = null;
        idStudioState.idLeftCanvas = null;
        idStudioState.idRightCanvas = null;
        drawIDPreviewComposite();
    } else {
        docStudioState.activeIndex = -1;
        docStudioState.corners = null;
        docStudioState.tempCurrentCroppedCanvas = null;
    }

    const canvasSrc = document.getElementById('canvas-src');
    const containerSrc = document.getElementById('container-src');
    const srcEmptyMsg = document.getElementById('src-empty-msg');
    const canvasDst = document.getElementById('canvas-dst');
    const docDstEmptyMsg = document.getElementById('doc-dst-empty-msg');

    if (canvasSrc) canvasSrc.style.display = 'none';
    if (containerSrc) containerSrc.style.display = 'none';
    if (srcEmptyMsg) {
        srcEmptyMsg.style.display = 'flex';
        const st = document.getElementById('src-empty-title');
        const sd = document.getElementById('src-empty-desc');
        if (st) st.innerText = m === 'ID' ? 'No Card Loaded' : 'No Document Loaded';
        if (sd) sd.innerText = m === 'ID' ? "Click 'Click or Drop Files' to load an ID card image." : "Click 'Click or Drop Files' in the sidebar to upload.";
    }
    if (m === 'DOC') {
        if (canvasDst) canvasDst.style.display = 'none';
        if (docDstEmptyMsg) docDstEmptyMsg.style.display = 'flex';
    }
    saveStudioToDB(m === 'ID' ? 'ID' : 'DOC');
};


