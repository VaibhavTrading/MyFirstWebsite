/**
 * SMART VLE TOOL - Integrated Image Editor Studio Module
 * Fully compatible with Document Studio & ID Print Studio
 */

/**
 * Separate Database for Image Editor
 * Database B: Monu_ImagePDFEditor_DB
 */
if (!window.ImagePDFEditorDB) {
window.ImagePDFEditorDB = {
    dbName: 'Monu_ImagePDFEditor_DB',
    version: 1,
    db: null,
    async init() {
        if (this.db) return this.db;
        return new Promise((resolve, reject) => {
            const req = indexedDB.open(this.dbName, this.version);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains('editorProjects')) {
                    db.createObjectStore('editorProjects', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('editorImages')) {
                    db.createObjectStore('editorImages', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('editorPDFs')) {
                    db.createObjectStore('editorPDFs', { keyPath: 'id' });
                }
                if (!db.objectStoreNames.contains('editorSettings')) {
                    db.createObjectStore('editorSettings', { keyPath: 'key' });
                }
            };
            req.onsuccess = (e) => {
                this.db = e.target.result;
                resolve(this.db);
            };
            req.onerror = (e) => reject(e.target.error);
        });
    },
    async saveEditorData(key, data) {
        try {
            const db = await this.init();
            return new Promise((resolve) => {
                const tx = db.transaction('editorProjects', 'readwrite');
                const store = tx.objectStore('editorProjects');
                store.put({ id: key, timestamp: Date.now(), data });
                tx.oncomplete = () => resolve(true);
                tx.onerror = (e) => {
                    const err = e?.target?.error || tx.error;
                    if (err && err.name === 'QuotaExceededError') {
                        console.warn('ImagePDFEditorDB storage quota exceeded for key:', key);
                    } else {
                        console.warn('ImagePDFEditorDB Save Warning:', err);
                    }
                    resolve(false);
                };
            });
        } catch (err) {
            if (err && err.name === 'QuotaExceededError') {
                console.warn('ImagePDFEditorDB storage quota exceeded for key:', key);
            } else {
                console.warn('ImagePDFEditorDB Save Warning:', err);
            }
            return false;
        }
    },
    async getEditorData(key) {
        try {
            const db = await this.init();
            return new Promise((resolve, reject) => {
                const tx = db.transaction('editorProjects', 'readonly');
                const store = tx.objectStore('editorProjects');
                const req = store.get(key);
                req.onsuccess = () => resolve(req.result ? req.result.data : null);
                req.onerror = (e) => reject(e.target.error);
            });
        } catch (err) {
            console.warn('ImagePDFEditorDB Load Warning:', err);
            return null;
        }
    },
    async deleteEditorData(key) {
        try {
            const db = await this.init();
            return new Promise((resolve) => {
                const tx = db.transaction('editorProjects', 'readwrite');
                const store = tx.objectStore('editorProjects');
                store.delete(key);
                tx.oncomplete = () => resolve(true);
                tx.onerror = () => resolve(false);
            });
        } catch (err) {
            console.warn('ImagePDFEditorDB Delete Warning:', err);
            return false;
        }
    }
};
}

const EDITOR_SESSION_KEYS = {
    editor: 'editor_active_session',
    img2pdf: 'editor_img2pdf_session',
    pdfopt: 'editor_pdfopt_session',
    pdfwm: 'editor_pdfwm_session'
};

let _restoringEditorSession = false;
let _preserveAdjustmentsDuringRestore = false;
const _editorSaveTimers = {};
const _pdfOptSourceBlobs = new Map();

const _editorActiveObjectUrls = new Set();

const MAX_EDITOR_INPUT_DIM = 2400;
let _editorProgInterval = null;
const _editorRestoredKinds = new Set();

function trackEditorObjectUrl(url) {
    if (url && typeof url === 'string' && url.startsWith('blob:')) {
        _editorActiveObjectUrls.add(url);
    }
    return url;
}

function revokeAllEditorObjectUrls() {
    _editorActiveObjectUrls.forEach((u) => {
        try { URL.revokeObjectURL(u); } catch (_) {}
    });
    _editorActiveObjectUrls.clear();
}

function canvasToTrackedUrl(canvas, mime = 'image/png', quality = 0.94) {
    return new Promise((resolve) => {
        if (!canvas || !canvas.toBlob) {
            const d = canvas ? canvas.toDataURL(mime, quality) : '';
            resolve({ url: d, size: d ? Math.round((d.length * 3) / 4) : 0 });
            return;
        }
        canvas.toBlob((blob) => {
            if (!blob) {
                const d = canvas.toDataURL(mime, quality);
                resolve({ url: d, size: d ? Math.round((d.length * 3) / 4) : 0 });
                return;
            }
            const url = trackEditorObjectUrl(URL.createObjectURL(blob));
            resolve({ url, size: blob.size });
        }, mime, quality);
    });
}

function promptEditorDialog(title, subtitle, defaultValue = '', isPassword = false) {
    if (typeof window !== 'undefined' && typeof window.promptStudioTextDialog === 'function') {
        return window.promptStudioTextDialog(title, subtitle, defaultValue, isPassword);
    }
    return new Promise((resolve) => {
        if (typeof document === 'undefined' || !document.body) {
            resolve(null);
            return;
        }
        const backdrop = document.createElement('div');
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
        const finish = (v) => {
            if (settled) return;
            settled = true;
            if (backdrop.parentNode) backdrop.parentNode.removeChild(backdrop);
            resolve(v);
        };
        cancelBtn.onclick = () => finish(null);
        okBtn.onclick = () => finish(inp.value);
        inp.onkeydown = (e) => {
            if (e.key === 'Enter') { e.preventDefault(); finish(inp.value); }
            else if (e.key === 'Escape') { e.preventDefault(); finish(null); }
        };
        backdrop.onclick = (e) => { if (e.target === backdrop) finish(null); };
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

async function urlToBlobSafe(url) {
    if (!url || typeof url !== 'string') return null;
    try {
        if (url.startsWith('data:') || url.startsWith('blob:') || url.startsWith('http://') || url.startsWith('https://')) {
            const resp = await fetch(url);
            if (resp.ok) return await resp.blob();
            if (url.startsWith('data:')) return dataUrlToBlobSync(url);
        }
    } catch (e) {
        if (url.startsWith('data:')) {
            try { return dataUrlToBlobSync(url); } catch (_) {}
        }
        console.warn('urlToBlobSafe warning:', e);
    }
    return null;
}

function scheduleEditorSessionSave(kind, delayMs = 300) {
    if (_restoringEditorSession) return;
    if (_editorSaveTimers[kind]) {
        clearTimeout(_editorSaveTimers[kind]);
    }
    _editorSaveTimers[kind] = setTimeout(() => {
        delete _editorSaveTimers[kind];
        runEditorSessionSave(kind);
    }, delayMs);
}

function runEditorSessionSave(kind) {
    if (_restoringEditorSession) return Promise.resolve(false);
    if (kind === 'editor') return saveEditorMainSession();
    if (kind === 'img2pdf') return saveImg2PdfSession();
    if (kind === 'pdfopt') return savePdfOptSession();
    if (kind === 'pdfwm') return savePdfWatermarkSession();
    return Promise.resolve(false);
}

function flushAllEditorSessions() {
    Object.keys(_editorSaveTimers).forEach((k) => {
        clearTimeout(_editorSaveTimers[k]);
        delete _editorSaveTimers[k];
    });
    if (_restoringEditorSession) return;
    saveEditorMainSession();
    saveImg2PdfSession();
    savePdfOptSession();
    savePdfWatermarkSession();
}

window.addEventListener('pagehide', flushAllEditorSessions);
document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
        flushAllEditorSessions();
    }
});

function onEditorDomReady(fn) {
    if (typeof document !== 'undefined' && document.readyState !== 'loading') {
        fn();
    } else if (typeof window !== 'undefined') {
        window.addEventListener('DOMContentLoaded', fn);
    }
}

onEditorDomReady(() => {
    window.ImagePDFEditorDB.init().catch(err => console.warn('Editor DB init error:', err));
});

function detectInitialEditorTool() {
    try {
        if (typeof window === 'undefined' || !window.location) return 'compress';
        if (window._desiredDocSubTool === 'img2pdf' || window._desiredDocSubTool === 'pdfcompress') {
            return window._desiredDocSubTool;
        }
        const params = new URLSearchParams(window.location.search || '');
        const rawPath = params.has('p') ? params.get('p') : (window.location.pathname || '/');
        const p = String(rawPath || '/').split('?')[0].replace(/\/+$/, '') || '/';
        const t = params.get('tool') || '';
        if (p === '/image-to-pdf' || (p === '/document-studio' && t === 'img2pdf') || (p === '/image-pdf-editor' && t === 'img2pdf')) return 'img2pdf';
        if (p === '/pdf-compress' || (p === '/document-studio' && t === 'pdfcompress') || (p === '/image-pdf-editor' && t === 'pdfcompress')) return 'pdfcompress';
        if (p === '/photo-resize' || t === 'resize') return 'resize';
        if (p === '/image-crop' || t === 'crop') return 'crop';
        if (p === '/image-convert' || t === 'convert') return 'convert';
        if (p === '/image-adjust' || t === 'brightness') return 'brightness';
        if (p === '/pdf-watermark' || t === 'pdfwatermark' || t === 'watermark') return 'pdfwatermark';
    } catch (_) {}
    return 'compress';
}

let IMG = null, IMG_FILE = null, RESULT = null, FNAME = 'image', TOOL = detectInitialEditorTool(), COMPRESSED_RESULT = null;
window.TOOL = TOOL;
const DPI = 96;
let HISTORY = [], HIST_IDX = -1, liveTimer = null;
let brightnessApplied = false;

// ═══ REAL-TIME IMAGE INFO BAR ═══
function updateImageInfoBar(imgElement, dataUrl, filename, originalFile) {
    const dimEl = document.getElementById('editorInfoDim') || document.getElementById('barImgDim');
    const sizeEl = document.getElementById('editorInfoSize') || document.getElementById('barImgSize');
    const aspectEl = document.getElementById('barImgAspect');
    const formatEl = document.getElementById('barImgFormat');

    if (!imgElement || (!imgElement.naturalWidth && !imgElement.width)) {
        if (dimEl) dimEl.textContent = 'Dimensions: No Image Loaded';
        if (sizeEl) sizeEl.textContent = 'Size: —';
        if (aspectEl) aspectEl.textContent = '—';
        if (formatEl) formatEl.textContent = '—';
        return;
    }

    const w = imgElement.naturalWidth || imgElement.width || 0;
    const h = imgElement.naturalHeight || imgElement.height || 0;

    let format = 'PNG';
    if (originalFile && originalFile.type) {
        format = originalFile.type.replace('image/', '').toUpperCase();
    } else if (dataUrl) {
        if (dataUrl.startsWith('data:image/jpeg') || dataUrl.startsWith('data:image/jpg')) format = 'JPEG';
        else if (dataUrl.startsWith('data:image/webp')) format = 'WEBP';
        else if (dataUrl.startsWith('data:image/png')) format = 'PNG';
        else if (dataUrl.startsWith('data:image/svg')) format = 'SVG';
        else if (dataUrl.startsWith('data:image/bmp')) format = 'BMP';
    }

    let sizeStr = '—';
    if (originalFile && typeof originalFile.size === 'number' && originalFile.size > 0) {
        const bytes = originalFile.size;
        sizeStr = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : (bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`);
    } else if (dataUrl && dataUrl.startsWith('data:')) {
        const base64Len = (dataUrl.split(',')[1] || '').length;
        const bytes = Math.round(base64Len * 3 / 4);
        sizeStr = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : (bytes >= 1024 ? `${(bytes / 1024).toFixed(1)} KB` : `${bytes} B`);
    }

    const gcd = (a, b) => b ? gcd(b, a % b) : a;
    const divisor = (w && h) ? gcd(w, h) : 1;
    const aspectFraction = `${Math.round(w / divisor)} x ${Math.round(h / divisor)}`;
    const aspectDecimal = h > 0 ? (w / h).toFixed(2) : '1.00';
    const aspectRatioDisplay = `${w > 0 && h > 0 ? aspectFraction + ' (' + aspectDecimal + ')' : '—'}`;

    const mp = ((w * h) / 1000000).toFixed(2);

    if (dimEl) {
        if (dimEl.id === 'editorInfoDim') {
            dimEl.textContent = `Dimensions: ${w} × ${h} px`;
        } else {
            dimEl.textContent = `${w} × ${h} px`;
        }
    }
    if (sizeEl) {
        if (sizeEl.id === 'editorInfoSize') {
            sizeEl.textContent = `Size: ${sizeStr}`;
        } else {
            sizeEl.textContent = sizeStr;
        }
    }
    if (aspectEl) aspectEl.textContent = aspectRatioDisplay;
    if (formatEl) formatEl.textContent = `${format} • ${mp} MP`;
}

function formatEditorBytes(bytes) {
    if (!bytes || bytes <= 0) return '—';
    if (bytes >= 1048576) return `${(bytes / 1048576).toFixed(2)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
}

function updatePdfWorkspaceInfoBar(toolId) {
    const dimEl = document.getElementById('editorInfoDim') || document.getElementById('barImgDim');
    const sizeEl = document.getElementById('editorInfoSize') || document.getElementById('barImgSize');
    if (!dimEl && !sizeEl) return;

    if (toolId === 'img2pdf') {
        const n = img2pdfFiles.length;
        if (n === 0) {
            if (sizeEl) sizeEl.textContent = 'Size: —';
            if (dimEl) dimEl.textContent = 'Dimensions: No Images Loaded';
            return;
        }
        const idx = Math.max(0, Math.min(i2pActiveIdx, n - 1));
        const item = img2pdfFiles[idx];
        const totalBytes = img2pdfFiles.reduce((sum, f) => sum + ((f.file && f.file.size) || 0), 0);
        const itemBytes = item && item.file ? item.file.size : 0;
        const rot = item ? ((item.rotation || 0) % 360) : 0;
        let w = item ? (item.width || 0) : 0;
        let h = item ? (item.height || 0) : 0;
        if (rot === 90 || rot === 270) [w, h] = [h, w];

        if (sizeEl) {
            sizeEl.textContent = n > 1
                ? `Size: ${formatEditorBytes(itemBytes)} (Total: ${formatEditorBytes(totalBytes)})`
                : `Size: ${formatEditorBytes(itemBytes)}`;
        }
        if (dimEl) {
            dimEl.textContent = (w > 0 && h > 0)
                ? `Dimensions: ${w} × ${h} px (Page ${idx + 1}/${n})`
                : `Dimensions: Page ${idx + 1}/${n}`;
        }
        return;
    }

    if (toolId === 'pdfcompress') {
        const n = pdfOptPages.length;
        if (n === 0) {
            if (sizeEl) sizeEl.textContent = 'Size: —';
            if (dimEl) dimEl.textContent = 'Dimensions: No Files Loaded';
            return;
        }
        const idx = Math.max(0, Math.min(pdfOptActiveIdx, n - 1));
        const item = pdfOptPages[idx];
        const totalBytes = pdfOptPages.reduce((sum, p) => sum + (p.origBytes || 0), 0);
        const itemBytes = item ? (item.origBytes || 0) : 0;
        const rot = item ? ((item.rotation || 0) % 360) : 0;
        let w = item ? (item.width || 0) : 0;
        let h = item ? (item.height || 0) : 0;
        if (rot === 90 || rot === 270) [w, h] = [h, w];
        const unitLabel = item && item.type === 'pdf' ? 'pt' : 'px';

        if (sizeEl) {
            sizeEl.textContent = n > 1
                ? `Size: ${formatEditorBytes(itemBytes)} (Total: ${formatEditorBytes(totalBytes)})`
                : `Size: ${formatEditorBytes(itemBytes)}`;
        }
        if (dimEl) {
            dimEl.textContent = (w > 0 && h > 0)
                ? `Dimensions: ${w} × ${h} ${unitLabel} (Page ${idx + 1}/${n})`
                : `Dimensions: Page ${idx + 1}/${n}`;
        }
        return;
    }

    if (toolId === 'pdfwatermark') {
        if (typeof pdfWmState === 'undefined' || !pdfWmState.pdfDoc) {
            if (sizeEl) sizeEl.textContent = 'Size: —';
            if (dimEl) dimEl.textContent = 'Dimensions: No PDF Loaded';
            return;
        }
        const totalBytes = pdfWmState.file ? pdfWmState.file.size : (pdfWmState.rawPdfBytes ? pdfWmState.rawPdfBytes.byteLength : 0);
        if (sizeEl) sizeEl.textContent = `Size: ${formatEditorBytes(totalBytes)}`;
        if (dimEl) {
            const w = Math.round(pdfWmState.pageWidth || 0);
            const h = Math.round(pdfWmState.pageHeight || 0);
            const totalPages = pdfWmState.pdfDoc.numPages || 1;
            dimEl.textContent = (w > 0 && h > 0)
                ? `Dimensions: ${w} × ${h} pt (Page ${pdfWmState.currentPage}/${totalPages})`
                : `Dimensions: Page ${pdfWmState.currentPage}/${totalPages}`;
        }
    }
}
window.updatePdfWorkspaceInfoBar = updatePdfWorkspaceInfoBar;

// ═══ BRIDGE: TRANSFER BETWEEN DOCUMENT STUDIO AND EDITOR ═══
function openCurrentInEditor() {
    if (typeof activeIndex === 'undefined' || activeIndex === -1 || !imageArray[activeIndex]) {
        if (typeof switchMode === 'function') switchMode('EDITOR');
        showEditorStatus('ℹ️ Switched to Image Editor. Upload an image or use any tool below.', 'info');
        return;
    }

    let imgObj = imageArray[activeIndex];
    let sourceDataUrl = null;

    // Use cropped/processed canvas if available, otherwise rendered rotated original
    if (typeof tempCurrentCroppedCanvas !== 'undefined' && tempCurrentCroppedCanvas) {
        sourceDataUrl = tempCurrentCroppedCanvas.toDataURL('image/png');
    } else if (typeof renderRotatedOriginalToCanvas === 'function') {
        let baseCanvas = renderRotatedOriginalToCanvas(imgObj);
        sourceDataUrl = baseCanvas.toDataURL('image/png');
        if (baseCanvas) {
            baseCanvas.width = 1;
            baseCanvas.height = 1;
        }
    } else if (imgObj.element && imgObj.element.src) {
        sourceDataUrl = imgObj.element.src;
    }

    if (sourceDataUrl) {
        loadEditorFromDataUrl(sourceDataUrl, imgObj.name || 'document_page');
        if (typeof switchMode === 'function') switchMode('EDITOR');
    }
}

function loadEditorFromDataUrl(dataUrl, name, sourceLabel = 'Document Studio') {
    FNAME = (name || 'image').replace(/\.[^/.]+$/, '');
    IMG_FILE = null;
    resetCompressBaseImage();
    const img = new Image();
    img.onload = () => {
        IMG = img;
        resetCompressStatsCard();
        RESULT = null;
        HISTORY = [];
        HIST_IDX = -1;
        const origImgEl = document.getElementById('origImg');
        const livePreviewImg = document.getElementById('livePreviewImg');
        const resInfo = document.getElementById('resInfo');
        const rW = document.getElementById('rW');
        const rH = document.getElementById('rH');
        const uploadZone = document.getElementById('editorUploadZone');
        const singlePreview = document.getElementById('editorSinglePreview');
        const changeImgBtn = document.getElementById('changeImgBtn');
        const resetImgBtn = document.getElementById('resetImgBtn');
        const deleteImgBtn = document.getElementById('deleteImgBtn');

        if (origImgEl) origImgEl.src = dataUrl;
        if (livePreviewImg) {
            livePreviewImg.src = dataUrl;
            livePreviewImg.style.filter = 'none';
            livePreviewImg.style.transform = '';
        }
        if (resInfo) {
            const kb = ((dataUrl.split(',')[1]?.length || 0) * 3 / 4 / 1024).toFixed(1);
            resInfo.textContent = `${img.width}×${img.height}px | ~${kb}KB`;
        }
        if (rW) rW.placeholder = img.width;
        if (rH) rH.placeholder = img.height;
        if (uploadZone) uploadZone.style.display = 'none';
        if (singlePreview) singlePreview.style.display = 'flex';
        if (changeImgBtn) changeImgBtn.style.display = '';
        if (resetImgBtn) resetImgBtn.style.display = '';
        if (deleteImgBtn) deleteImgBtn.style.display = '';

        updateImageInfoBar(img, dataUrl, FNAME, null);
        updateEditorFilenameUI(true);
        pushHistory(dataUrl, `Imported from ${sourceLabel}`);
        showEditorStatus(`✅ Image imported from ${sourceLabel}! Choose any tool below.`, 'ok');

        // Select current tool (fallback to compress if standalone PDF/batch tool was active)
        const activeSingleTool = (TOOL && TOOL !== 'img2pdf' && TOOL !== 'pdfcompress' && TOOL !== 'pdfwatermark') ? TOOL : 'compress';
        switchTool(activeSingleTool, null);
    };
    img.src = dataUrl;
}

function dataUrlToBlobSync(dataUrl) {
    const parts = (dataUrl || '').split(',');
    const mimeMatch = parts[0] ? parts[0].match(/:(.*?);/) : null;
    const mime = mimeMatch ? mimeMatch[1] : 'image/png';
    const bstr = atob(parts[1] || '');
    let n = bstr.length;
    const u8arr = new Uint8Array(n);
    while (n--) {
        u8arr[n] = bstr.charCodeAt(n);
    }
    return new Blob([u8arr], { type: mime });
}

function blobToDataUrlAsync(blob) {
    return new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = e => resolve(e.target.result);
        reader.onerror = reject;
        reader.readAsDataURL(blob);
    });
}

async function crossItemToFile(item, index = 0) {
    const fallbackBase = `studio_image_${index + 1}`;
    let blob = item.blob || null;
    let dataUrl = item.dataUrl || null;

    if (!blob && dataUrl) {
        try {
            const resp = await fetch(dataUrl);
            if (resp.ok) blob = await resp.blob();
        } catch (_) {}
        if (!blob && dataUrl.startsWith('data:')) {
            blob = dataUrlToBlobSync(dataUrl);
        }
    }
    if (!dataUrl && blob) {
        dataUrl = await blobToDataUrlAsync(blob);
    }

    const mime = (blob && blob.type) || 'image/png';
    let ext = mime.split('/')[1] || 'png';
    if (ext === 'jpeg') ext = 'jpg';
    const rawName = (item.name || fallbackBase).replace(/\.[^/.]+$/, '');
    const file = new File([blob], `${rawName}.${ext}`, { type: mime });
    return { file, dataUrl, blob, name: `${rawName}.${ext}` };
}

async function getEditorActiveTransferPayload() {
    if (!RESULT && !IMG && !COMPRESSED_RESULT) return null;
    if (TOOL === 'crop' && typeof cropDirty !== 'undefined' && cropDirty && IMG && crop && crop.w >= 2 && crop.h >= 2) {
        doCrop(true);
    }

    // 1. Preserve exact compressed/increased KB result if currently in Compress tool
    if (TOOL === 'compress' && COMPRESSED_RESULT && COMPRESSED_RESULT.blob) {
        const blob = COMPRESSED_RESULT.blob;
        const mime = blob.type || 'image/jpeg';
        const ext = mime.includes('png') ? 'png' : (mime.includes('webp') ? 'webp' : 'jpg');
        const name = `${FNAME || 'image'}_compressed.${ext}`;
        const dataUrl = await blobToDataUrlAsync(blob);
        const file = new File([blob], name, { type: mime });
        return { file, dataUrl, blob, name };
    }

    // 2. Bake pending Adjust Color / RGB Color Balance sliders if active in Brightness tool
    if (TOOL === 'brightness' && IMG) {
        const br = document.getElementById('brSlider')?.value ?? '100';
        const ct = document.getElementById('ctSlider')?.value ?? '100';
        const sat = document.getElementById('satSlider')?.value ?? '100';
        const hue = document.getElementById('hueSlider')?.value ?? '0';
        const hasRgb = typeof hasActiveRgbBalance === 'function' && hasActiveRgbBalance();
        if (hasRgb || br !== '100' || ct !== '100' || sat !== '100' || hue !== '0') {
            const natW = IMG.naturalWidth || IMG.width;
            const natH = IMG.naturalHeight || IMG.height;
            const c = getCanvas(natW, natH);
            const ctx = c.getContext('2d', { willReadFrequently: true });
            ctx.filter = `brightness(${br}%) contrast(${ct}%) saturate(${sat}%) hue-rotate(${hue}deg)`;
            ctx.drawImage(IMG, 0, 0, natW, natH);
            ctx.filter = 'none';
            if (hasRgb && typeof applyColorBalanceToImageData === 'function') {
                const imgData = ctx.getImageData(0, 0, natW, natH);
                applyColorBalanceToImageData(imgData, rgbBalance);
                ctx.putImageData(imgData, 0, 0);
            }
            const outUrl = c.toDataURL('image/jpeg', 0.97);
            c.width = 1;
            c.height = 1;
            return await crossItemToFile({ dataUrl: outUrl, name: `${FNAME || 'image'}_color.jpg` }, 0);
        }
    }

    // 3. Default: active RESULT or loaded IMG
    const currentUrl = RESULT || (IMG ? IMG.src : null);
    if (!currentUrl) return null;
    return await crossItemToFile({
        dataUrl: currentUrl,
        name: `${FNAME || 'image'}_${TOOL || 'edited'}`
    }, 0);
}

async function syncEditorToScanner() {
    const payload = await getEditorActiveTransferPayload();
    if (!payload || !payload.dataUrl) {
        showEditorStatus('⚠️ No edited image available to send to Document Studio.', 'err');
        return;
    }
    const currentUrl = payload.dataUrl;

    const hasSpaDocStudio = !!document.getElementById('page-doc-studio') && typeof imageArray !== 'undefined';
    if (!hasSpaDocStudio) {
        try {
            if (window.ImagePDFEditorDB) {
                await window.ImagePDFEditorDB.saveEditorData('pending_doc_studio_transfer', {
                    dataUrl: currentUrl,
                    name: payload.name || `${FNAME || 'edited'}_processed.png`
                });
                sessionStorage.setItem('monu_pending_doc_transfer', '1');
            }
        } catch (err) {
            console.warn('Pending Doc Studio DB persist warning:', err);
        }
        if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
            MonuRouter.navigateTo('/document-enhance');
        } else {
            window.location.href = '/document-enhance';
        }
        return;
    }

    const img = new Image();
    img.onload = () => {
        let targetIndex = -1;
        if (typeof activeIndex !== 'undefined' && activeIndex !== -1 && imageArray[activeIndex]) {
            let activeObj = imageArray[activeIndex];
            activeObj.element = img;
            activeObj.rotation = 0;
            activeObj.corners = null;
            activeObj.cornersDisplayDim = null;
            activeObj.processedCanvas = null;
            targetIndex = activeIndex;
        } else {
            imageArray.push({
                id: Date.now() + Math.random(),
                name: payload.name || `${FNAME || 'edited'}_processed.png`,
                element: img,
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
            targetIndex = imageArray.length - 1;
            activeIndex = targetIndex;
        }

        if (typeof docStudioState !== 'undefined') {
            docStudioState.activeIndex = targetIndex;
            docStudioState.corners = null;
        }
        if (typeof corners !== 'undefined') {
            corners = null;
        }

        if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
            MonuRouter.navigateTo('/document-enhance');
        } else if (typeof switchMode === 'function') {
            switchMode('DOC');
        }
        if (typeof rebuildGalleryStrip === 'function') rebuildGalleryStrip();
        if (typeof updateButtonStates === 'function') updateButtonStates();
        if (typeof setActiveImage === 'function') setActiveImage(targetIndex);

        setTimeout(() => {
            let canvasSrc = document.getElementById('canvas-src');
            if (canvasSrc) {
                let displayW = parseFloat(canvasSrc.style.width) || canvasSrc.width;
                let displayH = parseFloat(canvasSrc.style.height) || canvasSrc.height;
                if (displayW > 10 && displayH > 10) {
                    if (typeof initPointersStandard === 'function') {
                        initPointersStandard(displayW, displayH);
                    }
                    if (typeof updatePointerDOM === 'function') {
                        updatePointerDOM();
                    }
                    if (typeof scheduleLiveTransform === 'function') {
                        scheduleLiveTransform(30);
                    }
                }
            }
        }, 80);

        showEditorStatus('✅ Image sent to Document Studio!', 'ok');
    };
    img.src = currentUrl;
}

async function sendEditorImageTo(destination) {
    if (typeof closeSendToMenu === 'function') closeSendToMenu();

    if (destination === 'doc') {
        await syncEditorToScanner();
        return;
    }

    const payload = await getEditorActiveTransferPayload();
    if (!payload || !payload.file) {
        showEditorStatus('⚠️ Upload or load an image first to send it!', 'err');
        return;
    }

    if (destination === 'passport') {
        const hasSpaPassport = !!document.getElementById('page-passport-maker') && typeof window.loadPassportFromDataUrl === 'function';
        if (hasSpaPassport) {
            window.loadPassportFromDataUrl(payload.dataUrl, 'Image Editor');
            if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
                MonuRouter.navigateTo('/passport-photo-maker');
            }
            showEditorStatus('✅ Image sent to Passport Photo Maker!', 'ok');
            return;
        }
        try {
            if (window.ImagePDFEditorDB) {
                await window.ImagePDFEditorDB.saveEditorData('pending_passport_transfer', {
                    dataUrl: payload.dataUrl,
                    name: payload.name || 'passport_photo.jpg',
                    source: 'Image Editor',
                    timestamp: Date.now()
                });
                sessionStorage.setItem('monu_pending_passport_transfer', '1');
            } else {
                sessionStorage.setItem('monu_passport_transfer_data', JSON.stringify({
                    dataUrl: payload.dataUrl,
                    source: 'Image Editor'
                }));
                sessionStorage.setItem('monu_pending_passport_transfer', '1');
            }
        } catch (err) {
            console.warn('Passport transfer persist warning:', err);
        }
        if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
            MonuRouter.navigateTo('/passport-photo-maker');
        } else {
            window.location.href = '/passport-photo-maker';
        }
        return;
    }

    if (destination === 'img2pdf' || destination === 'pdfcompress') {
        const destRoute = destination === 'img2pdf' ? '/image-to-pdf' : '/pdf-compress';
        const transferPayload = {
            source: 'Image Editor',
            targetTool: destination,
            items: [{ dataUrl: payload.dataUrl, name: payload.name || 'edited_image.jpg' }],
            timestamp: Date.now()
        };
        const hasDocPage = !!document.getElementById('page-doc-studio');
        if (hasDocPage && typeof window.switchMode === 'function') {
            if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
                MonuRouter.navigateTo(destRoute);
            } else {
                switchMode('DOC');
                if (typeof window.switchDocStudioTool === 'function') window.switchDocStudioTool(destination);
            }
            await receiveCrossStudioTransfer(transferPayload);
            return;
        }
        try {
            if (window.ImagePDFEditorDB) {
                await window.ImagePDFEditorDB.saveEditorData('pending_cross_studio_transfer', transferPayload);
                sessionStorage.setItem('monu_pending_transfer', '1');
            }
        } catch (err) {
            console.warn('Transfer persist warning:', err);
        }
        if (typeof MonuRouter !== 'undefined' && MonuRouter.navigateTo) {
            MonuRouter.navigateTo(destRoute);
        } else {
            window.location.href = destRoute;
        }
        return;
    }
}
window.sendEditorImageTo = sendEditorImageTo;

async function receiveCrossStudioTransfer(payload) {
    if (!payload || !Array.isArray(payload.items) || payload.items.length === 0) return;
    const target = payload.targetTool || 'compress';
    const sourceLabel = payload.source || 'Studio';

    if (target === 'img2pdf') {
        const files = [];
        for (let i = 0; i < payload.items.length; i++) {
            const converted = await crossItemToFile(payload.items[i], i);
            if (converted && converted.file) files.push(converted.file);
        }
        if (typeof window.switchDocStudioTool === 'function' && document.getElementById('docStudioToolSwitch')) {
            window.switchDocStudioTool('img2pdf', null, true);
        } else {
            switchTool('img2pdf', null, true);
        }
        if (files.length) {
            await addFilesToImg2Pdf(files);
            showEditorStatus(`✅ Imported ${files.length} image${files.length !== 1 ? 's' : ''} from ${sourceLabel} into Images to PDF!`, 'ok');
        }
        return;
    }

    if (target === 'pdfcompress') {
        const files = [];
        for (let i = 0; i < payload.items.length; i++) {
            const converted = await crossItemToFile(payload.items[i], i);
            if (converted && converted.file) files.push(converted.file);
        }
        if (typeof window.switchDocStudioTool === 'function' && document.getElementById('docStudioToolSwitch')) {
            window.switchDocStudioTool('pdfcompress', null, true);
        } else {
            switchTool('pdfcompress', null, true);
        }
        if (files.length) {
            await addFilesToPdfOptimizer(files);
            showEditorStatus(`✅ Imported ${files.length} page${files.length !== 1 ? 's' : ''} from ${sourceLabel} into PDF Optimizer!`, 'ok');
        }
        return;
    }

    // Default: open in main Image Editor
    const firstItem = payload.items[0];
    if (firstItem && firstItem.dataUrl) {
        TOOL = 'compress';
        window.TOOL = TOOL;
        loadEditorFromDataUrl(firstItem.dataUrl, firstItem.name || 'studio_image', sourceLabel);
    }
}
window.receiveCrossStudioTransfer = receiveCrossStudioTransfer;

async function checkPendingCrossStudioTransfer() {
    try {
        if (sessionStorage.getItem('monu_pending_transfer') !== '1') return;
        sessionStorage.removeItem('monu_pending_transfer');
        if (!window.ImagePDFEditorDB) return;
        await window.ImagePDFEditorDB.init();
        const payload = await window.ImagePDFEditorDB.getEditorData('pending_cross_studio_transfer');
        if (payload) {
            await window.ImagePDFEditorDB.saveEditorData('pending_cross_studio_transfer', null);
            await receiveCrossStudioTransfer(payload);
        }
    } catch (err) {
        console.warn('Pending cross-studio transfer check warning:', err);
    }
}

// ═══ GLOBAL CROSS-STUDIO "SEND TO" FLOATING POPOVER MENU ═══
let _activeSendToTrigger = null;
let _sendToOutsideHandler = null;
let _sendToKeyHandler = null;

function closeSendToMenu() {
    const existing = document.getElementById('monuSendToPopover');
    if (existing) existing.remove();
    if (_sendToOutsideHandler) {
        document.removeEventListener('mousedown', _sendToOutsideHandler, true);
        document.removeEventListener('touchstart', _sendToOutsideHandler, true);
        _sendToOutsideHandler = null;
    }
    if (_sendToKeyHandler) {
        document.removeEventListener('keydown', _sendToKeyHandler, true);
        _sendToKeyHandler = null;
    }
    if (_activeSendToTrigger) {
        _activeSendToTrigger.setAttribute('aria-expanded', 'false');
        _activeSendToTrigger = null;
    }
}
window.closeSendToMenu = closeSendToMenu;

function openSendToMenu(sourceContext, triggerBtn) {
    if (!triggerBtn) return;
    if (_activeSendToTrigger === triggerBtn && document.getElementById('monuSendToPopover')) {
        closeSendToMenu();
        return;
    }
    closeSendToMenu();

    let options = [];
    if (sourceContext === 'doc') {
        options = [
            { icon: '🎨', title: 'Image Editor', sub: 'Compress KB size, resize, crop & adjust colors', action: () => window.sendStudioTo('doc', 'editor') },
            { icon: '📸', title: 'Passport Photo Maker', sub: 'Crop passport size, remove background & print sheet', action: () => window.sendStudioTo('doc', 'passport') },
            { icon: '🖼️', title: 'Images to PDF Tool', sub: 'Send all scanned pages into PDF compiler', action: () => window.sendStudioTo('doc', 'img2pdf') },
            { icon: '🗜️', title: 'PDF Optimizer Tool', sub: 'Compress & optimize scanned pages into target KB PDF', action: () => window.sendStudioTo('doc', 'pdfcompress') }
        ];
    } else if (sourceContext === 'id') {
        options = [
            { icon: '🎨', title: 'Image Editor', sub: 'Compress KB size, resize & adjust ID card colors', action: () => window.sendStudioTo('id', 'editor') },
            { icon: '📸', title: 'Passport Photo Maker', sub: 'Crop passport size, remove background & print sheet', action: () => window.sendStudioTo('id', 'passport') },
            { icon: '🖼️', title: 'Images to PDF Tool', sub: 'Convert ID card directly into PDF', action: () => window.sendStudioTo('id', 'img2pdf') },
            { icon: '🗜️', title: 'PDF Optimizer Tool', sub: 'Optimize ID card as target-KB PDF', action: () => window.sendStudioTo('id', 'pdfcompress') }
        ];
    } else {
        options = [
            { icon: '📸', title: 'Passport Photo Maker', sub: 'Crop passport size, remove background & print sheet', action: () => window.sendEditorImageTo('passport') },
            { icon: '🖼️', title: 'Images to PDF Tool', sub: 'Send image to Document Studio → Images to PDF', action: () => window.sendEditorImageTo('img2pdf') },
            { icon: '🗜️', title: 'PDF Optimizer Tool', sub: 'Send image to Document Studio → PDF Optimizer', action: () => window.sendEditorImageTo('pdfcompress') },
            { icon: '📄', title: 'Document Studio', sub: 'Send image to scanner & edge cropper', action: () => window.sendEditorImageTo('doc') }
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
    closeBtn.onclick = closeSendToMenu;
    header.appendChild(closeBtn);
    pop.appendChild(header);

    options.forEach(opt => {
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
            opt.action();
        };
        pop.appendChild(btn);
    });

    document.body.appendChild(pop);
    _activeSendToTrigger = triggerBtn;
    triggerBtn.setAttribute('aria-expanded', 'true');

    // Viewport-safe fixed placement (never clipped by sidebar overflow)
    const tr = triggerBtn.getBoundingClientRect();
    const pr = pop.getBoundingClientRect();
    const spaceBelow = window.innerHeight - tr.bottom;
    const spaceAbove = tr.top;
    let top = (spaceBelow >= pr.height + 12 || spaceBelow >= spaceAbove)
        ? Math.min(window.innerHeight - pr.height - 12, tr.bottom + 8)
        : Math.max(12, tr.top - pr.height - 8);
    let left = tr.left + (tr.width / 2) - (pr.width / 2);
    left = Math.max(12, Math.min(left, window.innerWidth - pr.width - 12));

    pop.style.top = `${Math.round(top)}px`;
    pop.style.left = `${Math.round(left)}px`;

    _sendToOutsideHandler = (ev) => {
        if (!pop.contains(ev.target) && ev.target !== triggerBtn && !triggerBtn.contains(ev.target)) {
            closeSendToMenu();
        }
    };
    _sendToKeyHandler = (ev) => {
        if (ev.key === 'Escape') closeSendToMenu();
    };
    setTimeout(() => {
        document.addEventListener('mousedown', _sendToOutsideHandler, true);
        document.addEventListener('touchstart', _sendToOutsideHandler, true);
        document.addEventListener('keydown', _sendToKeyHandler, true);
    }, 0);
}
window.openSendToMenu = openSendToMenu;


// ═══ UNDO / REDO ═══
function pushHistory(url, label, byteSize = 0) {
    const truncated = HISTORY.slice(0, HIST_IDX + 1);
    const evicted = HISTORY.slice(HIST_IDX + 1);
    HISTORY = truncated;
    HISTORY.push({ url, label, byteSize });
    if (HISTORY.length > 8) {
        const dropped = HISTORY.shift();
        if (dropped) evicted.push(dropped);
    }
    HIST_IDX = HISTORY.length - 1;

    // Cleanly revoke any evicted blob: URLs no longer referenced
    evicted.forEach((entry) => {
        if (!entry || !entry.url || !entry.url.startsWith('blob:')) return;
        const stillUsed = HISTORY.some(h => h && h.url === entry.url) || RESULT === entry.url || (IMG && IMG.src === entry.url);
        if (!stillUsed) {
            try { URL.revokeObjectURL(entry.url); } catch (_) {}
            _editorActiveObjectUrls.delete(entry.url);
        }
    });

    updateURBtns();
}

function updateURBtns() {
    const uBtn = document.getElementById('undoBtn');
    const rBtn = document.getElementById('redoBtn');
    const uCnt = document.getElementById('undoCount');
    const rCnt = document.getElementById('redoCount');
    if (uBtn) uBtn.disabled = HIST_IDX <= 0;
    if (rBtn) rBtn.disabled = HIST_IDX >= HISTORY.length - 1;
    if (uCnt) uCnt.textContent = Math.max(0, HIST_IDX);
    if (rCnt) rCnt.textContent = Math.max(0, HISTORY.length - 1 - HIST_IDX);
}

function applyHistory(idx) {
    const s = HISTORY[idx];
    if (!s) return;
    resetCompressBaseImage();
    RESULT = s.url;
    const img = new Image();
    img.onload = () => {
        IMG = img;
        resetCompressStatsCard();
        const livePreviewImg = document.getElementById('livePreviewImg');
        const origImg = document.getElementById('origImg');
        const resInfo = document.getElementById('resInfo');
        if (livePreviewImg) {
            livePreviewImg.src = s.url;
            livePreviewImg.style.filter = 'none';
            livePreviewImg.style.transform = '';
        }
        if (origImg) origImg.src = s.url;
        if (resInfo) {
            let kbStr = '';
            if (s.byteSize && s.byteSize > 0) {
                kbStr = ` | ~${(s.byteSize / 1024).toFixed(1)}KB`;
            } else if (s.url && s.url.startsWith('data:')) {
                const kb = (((s.url.split(',')[1] || '').length * 3 / 4) / 1024).toFixed(1);
                kbStr = ` | ~${kb}KB`;
            } else if (idx === 0 && IMG_FILE && IMG_FILE.size) {
                kbStr = ` | ~${(IMG_FILE.size / 1024).toFixed(1)}KB`;
            }
            resInfo.textContent = `${img.width}×${img.height}px${kbStr}`;
        }
        updateImageInfoBar(img, s.url, FNAME, IMG_FILE);
        scheduleEditorSessionSave('editor', 450);
    };
    img.src = s.url;
    showEditorStatus(`${HIST_IDX < idx + 1 ? '↩' : '↪'}: ${s.label}`, 'info');
}

function doUndo() {
    if (HIST_IDX <= 0) return;
    HIST_IDX--;
    applyHistory(HIST_IDX);
    updateURBtns();
}

function doRedo() {
    if (HIST_IDX >= HISTORY.length - 1) return;
    HIST_IDX++;
    applyHistory(HIST_IDX);
    updateURBtns();
}

// ═══ RESET IMAGE EDITS TO ORIGINAL ═══
function resetEditorImage() {
    if (!IMG || !HISTORY.length) {
        showEditorStatus('⚠️ No image loaded to reset.', 'err');
        return;
    }
    resetCompressBaseImage();
    HIST_IDX = 0;
    const initial = HISTORY[0];
    RESULT = initial.url;
    const img = new Image();
    img.onload = () => {
        IMG = img;
        resetCompressStatsCard();
        const livePreviewImg = document.getElementById('livePreviewImg');
        const origImg = document.getElementById('origImg');
        const resInfo = document.getElementById('resInfo');
        if (livePreviewImg) {
            livePreviewImg.src = initial.url;
            livePreviewImg.style.filter = 'none';
            livePreviewImg.style.transform = '';
        }
        if (origImg) origImg.src = initial.url;
        if (resInfo) {
            resInfo.textContent = 'Adjust controls to render preview';
        }
        
        if (TOOL === 'crop') initCropDisplay();
        if (TOOL === 'rotate') {
            const rotS = document.getElementById('rotSlider');
            const rotV = document.getElementById('rotV');
            if (rotS) rotS.value = 0;
            if (rotV) rotV.textContent = '0';
        }
        if (TOOL === 'flip') liveFlipDir = 'none';
        if (TOOL === 'brightness') resetBrightness();
        
        updateImageInfoBar(img, initial.url, FNAME, IMG_FILE);
        updateURBtns();
        showEditorStatus('↺ Reset image edits back to original source.', 'ok');
        scheduleEditorSessionSave('editor', 200);
    };
    img.src = initial.url;
}

// ═══ DELETE IMAGE AND CLEAR WORKSPACE ═══
function deleteEditorImage() {
    clearTimeout(liveTimer);
    liveTimer = null;
    if (typeof latestCompressReqId !== 'undefined') latestCompressReqId++;
    if (typeof latestIncreaseReqId !== 'undefined') latestIncreaseReqId++;

    resetCompressBaseImage();
    IMG = null;
    IMG_FILE = null;
    RESULT = null;
    FNAME = 'image';
    CUSTOM_EDITOR_FNAME = '';
    HISTORY = [];
    HIST_IDX = -1;
    brightnessApplied = false;
    if (typeof cropDirty !== 'undefined') cropDirty = false;
    resetCompressStatsCard();
    revokeAllEditorObjectUrls();

    const livePreviewImg = document.getElementById('livePreviewImg');
    const origImg = document.getElementById('origImg');
    const cropImgEl = document.getElementById('cropImgEl');
    const uploadZone = document.getElementById('editorUploadZone');
    const singlePreview = document.getElementById('editorSinglePreview');
    const cropCanvasPane = document.getElementById('editorCropCanvasPane');
    const changeImgBtn = document.getElementById('changeImgBtn');
    const resetImgBtn = document.getElementById('resetImgBtn');
    const deleteImgBtn = document.getElementById('deleteImgBtn');
    const fileInput = document.getElementById('editorFileInput');
    const resInfo = document.getElementById('resInfo');
    const dlBtn = document.getElementById('btnEditorDownload');
    const sendBtn = document.getElementById('btnEditorSendTo');

    if (fileInput) fileInput.value = '';
    if (livePreviewImg) {
        livePreviewImg.removeAttribute('src');
        livePreviewImg.style.filter = 'none';
        livePreviewImg.style.transform = '';
    }
    if (origImg) origImg.removeAttribute('src');
    if (cropImgEl) cropImgEl.removeAttribute('src');
    if (resInfo) resInfo.textContent = 'Upload an image to start editing';

    if (singlePreview) singlePreview.style.display = 'none';
    if (cropCanvasPane) cropCanvasPane.style.display = 'none';
    if (uploadZone) uploadZone.style.display = 'flex';

    if (changeImgBtn) changeImgBtn.style.display = 'none';
    if (resetImgBtn) resetImgBtn.style.display = 'none';
    if (deleteImgBtn) deleteImgBtn.style.display = 'none';
    if (dlBtn) dlBtn.disabled = true;
    if (sendBtn) sendBtn.disabled = true;

    updateURBtns();
    updateEditorFilenameUI(true);
    updateImageInfoBar(null, null, '', null);
    if (window.ImagePDFEditorDB && typeof window.ImagePDFEditorDB.deleteEditorData === 'function') {
        window.ImagePDFEditorDB.deleteEditorData(EDITOR_SESSION_KEYS.editor);
    }
    showEditorStatus('🗑️ Active image deleted and workspace cleared.', 'info');
}

window.addEventListener('keydown', e => {
    if (typeof currentMode !== 'undefined' && currentMode !== 'EDITOR') return;
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        doRedo();
    }
});

// ═══ TOOL METADATA ═══
const EDITOR_TOOLS_META = {
    compress: { title: 'Compress / Increase Image', desc: 'Reduce or enlarge image file size with target KB sizing & quality control.' },
    resize: { title: 'Resize Image Dimensions', desc: 'Set custom width and height in pixels while maintaining high visual quality.' },
    crop: { title: 'Crop, Flip & Rotate Canvas', desc: 'Crop with precise units and presets, flip horizontal/vertical, or rotate by custom angle.' },
    convert: { title: 'Format Converter', desc: 'Convert seamlessly between JPG, PNG, WEBP, BMP, TIFF, and AVIF formats.' },
    brightness: { title: 'Adjust Color & RGB Balance', desc: 'Tune Brightness, Contrast, Saturation, Hue & Pro RGB Color Balance (Shadows/Midtones/Highlights).' },
    img2pdf: { title: 'Batch Images to PDF Compiler', desc: 'Compile multiple images into one multi-page PDF with reordering, sizing, and target limits.' },
    pdfcompress: { title: 'PDF Compress & Optimizer', desc: 'Unified multi-file/multi-page PDF optimization with multi-pass DPI rendering.' },
    pdfwatermark: { title: 'PDF Watermark Workbench', desc: 'Apply custom Text or Logo watermarks in single-anchor or tiled grids across PDF pages.' }
};

// ═══ SWITCH TOOL ═══
const EDITOR_CLEAN_ROUTES = {
    compress: '/image-compress',
    resize: '/photo-resize',
    crop: '/image-crop',
    convert: '/image-convert',
    brightness: '/image-adjust',
    pdfwatermark: '/pdf-watermark'
};

function switchTool(id, btn, skipRouteSync = false) {
    if (TOOL === 'crop' && id !== 'crop' && typeof cropDirty !== 'undefined' && cropDirty && IMG && crop && crop.w >= 2 && crop.h >= 2) {
        doCrop(true);
    }
    TOOL = id;
    window.TOOL = id;
    const editorWs = document.getElementById('editor-main-workspace');
    if (editorWs) {
        editorWs.setAttribute('data-active-tool', id);
        if (id === 'img2pdf' || id === 'pdfcompress') {
            editorWs.classList.add('doc-subtool-hosted');
        } else {
            editorWs.classList.remove('doc-subtool-hosted');
        }
    }
    const allTabs = document.querySelectorAll('.editor-tool-tab');
    allTabs.forEach(b => b.classList.remove('active'));
    if (btn) {
        btn.classList.add('active');
    } else {
        const found = document.querySelector(`.editor-tool-tab[data-tool="${id}"]`);
        if (found) found.classList.add('active');
    }

    const t = EDITOR_TOOLS_META[id] || {};
    const titleEl = document.getElementById('editorToolTitle');
    if (titleEl) titleEl.textContent = t.title || id;

    // Hide all tool containers in right pane
    document.querySelectorAll('[id^="c-"]').forEach(el => el.style.display = 'none');
    const p = document.getElementById('c-' + id);
    if (p) p.style.display = 'block';

    const previewPane = document.getElementById('editorPreviewPane');
    const toolPane = document.getElementById('editorToolPane');
    const singlePreview = document.getElementById('editorSinglePreview');
    const cropCanvasPane = document.getElementById('editorCropCanvasPane');
    const i2pLeftStage = document.getElementById('i2pLeftStage');
    const pdfOptLeftStage = document.getElementById('pdfOptLeftStage');
    const pdfWmLeftStage = document.getElementById('pdfWmLeftStage');
    const uploadZone = document.getElementById('editorUploadZone');
    const livePreviewImg = document.getElementById('livePreviewImg');
    const changeImgBtn = document.getElementById('changeImgBtn');
    const resetImgBtn = document.getElementById('resetImgBtn');
    const deleteImgBtn = document.getElementById('deleteImgBtn');
    const bottomActionStrip = document.querySelector('.editor-actions-strip');

    if (previewPane) previewPane.style.display = 'flex';
    if (toolPane) toolPane.style.display = 'flex';

    const standaloneTools = ['img2pdf', 'pdfcompress', 'pdfwatermark'];
    const isStandalone = standaloneTools.includes(id);
    const isCrop = id === 'crop';

    if (changeImgBtn) {
        changeImgBtn.style.display = (IMG && !isStandalone) ? '' : 'none';
    }
    if (resetImgBtn) {
        resetImgBtn.style.display = (IMG && !isStandalone) ? '' : 'none';
    }
    if (deleteImgBtn) {
        deleteImgBtn.style.display = (IMG && !isStandalone) ? '' : 'none';
    }
    const dlBtn = document.getElementById('btnEditorDownload');
    const sendBtn = document.getElementById('btnEditorSendTo');
    if (dlBtn) dlBtn.disabled = !IMG;
    if (sendBtn) sendBtn.disabled = !IMG;
    if (bottomActionStrip) {
        bottomActionStrip.style.display = isStandalone ? 'none' : '';
    }

    if (id === 'img2pdf') {
        if (i2pLeftStage) i2pLeftStage.style.display = 'flex';
        if (pdfOptLeftStage) pdfOptLeftStage.style.display = 'none';
        if (pdfWmLeftStage) pdfWmLeftStage.style.display = 'none';
        if (singlePreview) singlePreview.style.display = 'none';
        if (cropCanvasPane) cropCanvasPane.style.display = 'none';
        if (uploadZone) uploadZone.style.display = 'none';
        renderImg2PdfList();
    } else if (id === 'pdfcompress') {
        if (pdfOptLeftStage) pdfOptLeftStage.style.display = 'flex';
        if (i2pLeftStage) i2pLeftStage.style.display = 'none';
        if (pdfWmLeftStage) pdfWmLeftStage.style.display = 'none';
        if (singlePreview) singlePreview.style.display = 'none';
        if (cropCanvasPane) cropCanvasPane.style.display = 'none';
        if (uploadZone) uploadZone.style.display = 'none';
        renderPdfOptPages();
        updatePdfEstimate();
    } else if (id === 'pdfwatermark') {
        if (pdfWmLeftStage) pdfWmLeftStage.style.display = 'flex';
        if (i2pLeftStage) i2pLeftStage.style.display = 'none';
        if (pdfOptLeftStage) pdfOptLeftStage.style.display = 'none';
        if (singlePreview) singlePreview.style.display = 'none';
        if (cropCanvasPane) cropCanvasPane.style.display = 'none';
        if (uploadZone) uploadZone.style.display = 'none';
        renderPdfWatermarkStageState();
    } else {
        if (i2pLeftStage) i2pLeftStage.style.display = 'none';
        if (pdfOptLeftStage) pdfOptLeftStage.style.display = 'none';
        if (pdfWmLeftStage) pdfWmLeftStage.style.display = 'none';

        if (isCrop && IMG) {
            if (singlePreview) singlePreview.style.display = 'none';
            if (uploadZone) uploadZone.style.display = 'none';
            if (cropCanvasPane) cropCanvasPane.style.display = 'flex';
        } else {
            if (cropCanvasPane) cropCanvasPane.style.display = 'none';
            if (!IMG) {
                if (uploadZone) uploadZone.style.display = 'flex';
                if (singlePreview) singlePreview.style.display = 'none';
            } else {
                if (uploadZone) uploadZone.style.display = 'none';
                if (singlePreview) singlePreview.style.display = 'flex';
            }
        }
    }

    // Reset temporary CSS transforms on live preview unless restoring saved adjustment filters
    if (!isStandalone && livePreviewImg && !_restoringEditorSession && !_preserveAdjustmentsDuringRestore) {
        livePreviewImg.style.filter = 'none';
        livePreviewImg.style.transform = '';
    }

    if (IMG && !isStandalone) {
        updateImageInfoBar(IMG, RESULT || IMG.src, FNAME, IMG_FILE);
        updateEditorFilenameUI(false);
        if (!isCrop && livePreviewImg && !(id === 'compress' && COMPRESSED_RESULT)) {
            livePreviewImg.src = RESULT || IMG.src;
        }
        if (id === 'compress' && !COMPRESSED_RESULT) {
            resetCompressStatsCard();
            if (livePreviewImg) livePreviewImg.src = RESULT || IMG.src;
            const resInfo = document.getElementById('resInfo');
            if (resInfo) {
                resInfo.textContent = sizeMode === 'increase'
                    ? 'Adjust controls or click Execute File Size Boost'
                    : 'Adjust controls or click Compress Image';
            }
        }
        if (id === 'crop') initCropDisplay();
        if (id === 'brightness') {
            if (_restoringEditorSession || _preserveAdjustmentsDuringRestore) {
                liveBrightness();
            } else {
                resetBrightness();
            }
        }
    } else if (!isStandalone && !IMG) {
        updateImageInfoBar(null, null, '', null);
    }

    if (!skipRouteSync && !window._monuSyncingRoute && EDITOR_CLEAN_ROUTES[id]) {
        if (window.MonuRouter && typeof window.MonuRouter.syncToolRoute === 'function') {
            window.MonuRouter.syncToolRoute(EDITOR_CLEAN_ROUTES[id]);
        }
    }
    if (typeof restoreSessionForTool === 'function') {
        restoreSessionForTool(id);
    }
    if (!skipRouteSync && !_restoringEditorSession && IMG && !isStandalone) {
        scheduleEditorSessionSave('editor', 450);
    }
}

// ═══ LOAD IMAGE (EDITOR) ═══
async function normalizeEditorUploadedImage(img, file, rawObjUrl) {
    const rawW = img.naturalWidth || img.width || 1;
    const rawH = img.naturalHeight || img.height || 1;
    const maxDim = Math.max(rawW, rawH);
    if (maxDim <= MAX_EDITOR_INPUT_DIM) {
        return { img, url: rawObjUrl, file };
    }

    const finalScale = MAX_EDITOR_INPUT_DIM / maxDim;
    const targetW = Math.max(1, Math.round(rawW * finalScale));
    const targetH = Math.max(1, Math.round(rawH * finalScale));

    let srcDrawable = img;
    let resizedBm = null;
    if (file && typeof createImageBitmap === 'function') {
        try {
            resizedBm = await createImageBitmap(file, {
                imageOrientation: 'from-image',
                resizeWidth: targetW,
                resizeHeight: targetH,
                resizeQuality: 'high'
            });
            srcDrawable = resizedBm;
        } catch (_) {
            resizedBm = null;
        }
    }

    const out = document.createElement('canvas');
    out.width = targetW;
    out.height = targetH;
    const octx = out.getContext('2d');
    const isPngLike = !!(file && (/image\/(png|webp|gif|svg)/i.test(file.type || '') || /\.(png|webp|gif|svg)$/i.test(file.name || '')));
    if (!isPngLike) {
        octx.fillStyle = '#ffffff';
        octx.fillRect(0, 0, targetW, targetH);
    }
    octx.imageSmoothingEnabled = true;
    octx.imageSmoothingQuality = 'medium';
    octx.drawImage(srcDrawable, 0, 0, targetW, targetH);
    if (resizedBm && typeof resizedBm.close === 'function') {
        try { resizedBm.close(); } catch (_) {}
        resizedBm = null;
    }

    const mime = isPngLike ? 'image/png' : 'image/jpeg';
    const normBlob = await new Promise((res) => out.toBlob(res, mime, isPngLike ? undefined : 0.94));
    out.width = 1;
    out.height = 1;
    if (!normBlob) {
        return { img, url: rawObjUrl, file };
    }
    const normUrl = trackEditorObjectUrl(URL.createObjectURL(normBlob));
    const normImg = await new Promise((res, rej) => {
        const im = new Image();
        im.decoding = 'async';
        im.onload = () => res(im);
        im.onerror = rej;
        im.src = normUrl;
    });
    return { img: normImg, url: normUrl, file };
}

async function loadEditorImg(input) {
    const file = (input instanceof File || input instanceof Blob)
        ? input
        : (input && input.files && input.files[0]);
    if (!file) return;
    if (input && input.files && 'value' in input) {
        try { input.value = ''; } catch (_) {}
    }
    if (window.MonuSessionManager && window.MonuSessionManager.setProcessingLocation) {
        window.MonuSessionManager.setProcessingLocation('BROWSER');
    }
    IMG_FILE = file;
    FNAME = (file.name || 'image').replace(/\.[^/.]+$/, '');
    showEditorProgress(true);

    const applyLoadedEditorImage = (activeImg, activeUrl) => {
        resetCompressBaseImage();
        RESULT = null;
        if (typeof cropDirty !== 'undefined') cropDirty = false;
        IMG = activeImg;
        resetCompressStatsCard();
        HISTORY = [];
        HIST_IDX = -1;
        const origImg = document.getElementById('origImg');
        const livePreviewImg = document.getElementById('livePreviewImg');
        const resInfo = document.getElementById('resInfo');
        const rW = document.getElementById('rW');
        const rH = document.getElementById('rH');
        const changeImgBtn = document.getElementById('changeImgBtn');
        const resetImgBtn = document.getElementById('resetImgBtn');
        const deleteImgBtn = document.getElementById('deleteImgBtn');
        const uploadZone = document.getElementById('editorUploadZone');
        const singlePreview = document.getElementById('editorSinglePreview');

        if (origImg) origImg.src = activeUrl;
        if (livePreviewImg) {
            livePreviewImg.src = activeUrl;
            livePreviewImg.style.filter = 'none';
            livePreviewImg.style.transform = '';
        }
        if (uploadZone) uploadZone.style.display = 'none';
        if (singlePreview) singlePreview.style.display = 'flex';
        if (resInfo) resInfo.textContent = 'Adjust controls to render preview';
        finishEditorProgress();
        showEditorStatus('✅ Image loaded! Select any editing tool.', 'ok');
        pushHistory(activeUrl, 'Original', file.size || 0);
        updateImageInfoBar(activeImg, activeUrl, FNAME, file);
        updateEditorFilenameUI(true);
        if (rW) rW.placeholder = activeImg.width;
        if (rH) rH.placeholder = activeImg.height;
        if (changeImgBtn) changeImgBtn.style.display = '';
        if (resetImgBtn) resetImgBtn.style.display = '';
        if (deleteImgBtn) deleteImgBtn.style.display = '';
        const dlBtn = document.getElementById('btnEditorDownload');
        const sendBtn = document.getElementById('btnEditorSendTo');
        if (dlBtn) dlBtn.disabled = false;
        if (sendBtn) sendBtn.disabled = false;

        if (window.MonuSessionManager && window.MonuSessionManager.setProcessingLocation) {
            window.MonuSessionManager.setProcessingLocation('COMPLETED_BROWSER');
        }

        switchTool(TOOL, null, true);
        scheduleEditorSessionSave('editor', 550);
    };

    const isSvg = /svg/i.test(file.type || '') || /\.svg$/i.test(file.name || '');
    if (!isSvg && typeof window._svtNormalizeImageWorker === 'function') {
        const isPngLike = /image\/(png|webp|gif)/i.test(file.type || '') || /\.(png|webp|gif)$/i.test(file.name || '');
        const mime = isPngLike ? 'image/png' : 'image/jpeg';
        try {
            const wRes = await window._svtNormalizeImageWorker(file, MAX_EDITOR_INPUT_DIM, 150, 0.94, {
                outputMime: mime,
                skipFill: isPngLike,
                skipIfWithinLimit: true,
                skipThumb: true
            });
            if (wRes && wRes.normBlob) {
                const normUrl = trackEditorObjectUrl(URL.createObjectURL(wRes.normBlob));
                const normImg = await new Promise((res, rej) => {
                    const im = new Image();
                    im.decoding = 'async';
                    im.onload = () => res(im);
                    im.onerror = rej;
                    im.src = normUrl;
                });
                applyLoadedEditorImage(normImg, normUrl);
                return;
            }
        } catch (_) {
            // Fall through cleanly to main-thread fallback
        }
    }

    const objUrl = trackEditorObjectUrl(URL.createObjectURL(file));
    const img = new Image();
    img.decoding = 'async';
    img.onload = async () => {
        try {
            const norm = await normalizeEditorUploadedImage(img, file, objUrl);
            applyLoadedEditorImage(norm.img, norm.url);
        } catch (err) {
            finishEditorProgress();
            console.warn('loadEditorImg normalize error:', err);
            showEditorStatus('⚠️ Failed to process this image file.', 'err');
        }
    };
    img.onerror = () => {
        finishEditorProgress();
        showEditorStatus('⚠️ Failed to decode this image file. Please try another JPG, PNG, or WEBP.', 'err');
    };
    img.src = objUrl;
}

// ═══ STATUS & PROGRESS ═══
function showEditorStatus(msg, type) {
    const sb = document.getElementById('editorStatusBar');
    if (!sb) return;
    sb.textContent = msg;
    sb.className = 'status-bar ' + type;
}

function showEditorProgress(v) {
    const pw = document.getElementById('editorProgressWrap');
    const pb = document.getElementById('editorProgressBar');
    if (_editorProgInterval) {
        clearInterval(_editorProgInterval);
        _editorProgInterval = null;
    }
    if (!pw || !pb) return;
    pw.classList.toggle('show', v);
    if (v) {
        let w = 0;
        pb.style.width = '0%';
        _editorProgInterval = setInterval(() => {
            w = Math.min(w + 4, 88);
            pb.style.width = w + '%';
            if (w >= 88) {
                clearInterval(_editorProgInterval);
                _editorProgInterval = null;
            }
        }, 25);
    }
}

function finishEditorProgress() {
    if (_editorProgInterval) {
        clearInterval(_editorProgInterval);
        _editorProgInterval = null;
    }
    const pw = document.getElementById('editorProgressWrap');
    const pb = document.getElementById('editorProgressBar');
    if (!pw || !pb) return;
    pb.style.width = '100%';
    setTimeout(() => {
        pw.classList.remove('show');
        pb.style.width = '0%';
    }, 350);
}

function getCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
}

function setEditorResult(url, label, skipReTrigger = false) {
    clearTimeout(liveTimer);
    resetCompressBaseImage();
    RESULT = url;
    IMG_FILE = null;

    const livePreviewImgImmediate = document.getElementById('livePreviewImg');
    const origImgImmediate = document.getElementById('origImg');
    if (livePreviewImgImmediate) {
        livePreviewImgImmediate.src = url;
        livePreviewImgImmediate.style.filter = 'none';
        livePreviewImgImmediate.style.transform = '';
    }
    if (origImgImmediate) origImgImmediate.src = url;

    const ni = new Image();
    ni.onload = () => {
        IMG = ni;

        const livePreviewImg = document.getElementById('livePreviewImg');
        const origImg = document.getElementById('origImg');
        const cropImgEl = document.getElementById('cropImgEl');
        const resInfo = document.getElementById('resInfo');
        const rW = document.getElementById('rW');
        const rH = document.getElementById('rH');

        if (livePreviewImg && !(TOOL === 'compress' && COMPRESSED_RESULT)) {
            livePreviewImg.src = url;
            livePreviewImg.style.filter = 'none';
            livePreviewImg.style.transform = '';
        }
        if (origImg) origImg.src = url;
        if (cropImgEl) cropImgEl.src = url;
        if (rW) rW.placeholder = ni.width;
        if (rH) rH.placeholder = ni.height;

        let kb = '—';
        if (url && url.startsWith('data:')) {
            kb = (((url.split(',')[1] || '').length * 3 / 4) / 1024).toFixed(1);
        }
        if (resInfo) resInfo.textContent = `${ni.width}×${ni.height}px` + (kb !== '—' ? ` | ~${kb}KB` : '');
        updateImageInfoBar(ni, url, FNAME, null);

        if (TOOL === 'resize') {
            liveResize();
        } else if (TOOL === 'compress' && !COMPRESSED_RESULT) {
            resetCompressStatsCard();
        } else if (TOOL === 'brightness' && !skipReTrigger) {
            resetBrightness();
        }
        if (!skipReTrigger && TOOL === 'crop') {
            initCropDisplay();
        }
    };
    ni.src = url;

    let estKb = '';
    if (url && url.startsWith('data:')) {
        estKb = ` (~${(((url.split(',')[1] || '').length * 3 / 4) / 1024).toFixed(1)}KB)`;
    }
    showEditorStatus(`✅ ${label}${estKb}. Click ⬇️ Download or 📥 Send to Document Studio.`, 'ok');
    pushHistory(url, label);
    updateEditorFilenameUI();
    finishEditorProgress();
    scheduleEditorSessionSave('editor', 250);
}

let CUSTOM_EDITOR_FNAME = '';

function onEditorFilenameInput(val) {
    CUSTOM_EDITOR_FNAME = (val || '').trim();
    updateEditorFilenameUI(false);
}

function resetEditorFilename() {
    CUSTOM_EDITOR_FNAME = '';
    const fnInput = document.getElementById('editorDownloadFilename');
    if (fnInput) fnInput.value = '';
    updateEditorFilenameUI(true);
}

function getEditorDownloadFilename(outputExt) {
    const defaultName = `${FNAME || 'image'}_${TOOL || 'edited'}`;
    let name = CUSTOM_EDITOR_FNAME || defaultName;
    // Sanitize invalid filename characters
    name = name.replace(/[/\\?%*:|"<>]/g, '_').trim();
    if (!name) name = defaultName;

    const extRegex = new RegExp(`\\.${outputExt}$`, 'i');
    if (!extRegex.test(name)) {
        // Strip other existing file extensions if mismatched
        name = name.replace(/\.[a-zA-Z0-9]+$/, '');
        name = `${name}.${outputExt}`;
    }
    return name;
}

function updateEditorFilenameUI(forceReset = false) {
    const fnInput = document.getElementById('editorDownloadFilename');
    const extEl = document.getElementById('editorFilenameExt');
    
    const targetUrl = RESULT || (IMG ? IMG.src : '');
    let ext = 'jpg';
    if (targetUrl.startsWith('data:image/png')) ext = 'png';
    else if (targetUrl.startsWith('data:image/webp')) ext = 'webp';
    else if (targetUrl.startsWith('blob:') && !RESULT && IMG_FILE && IMG_FILE.type) {
        if (IMG_FILE.type === 'image/png') ext = 'png';
        else if (IMG_FILE.type === 'image/webp') ext = 'webp';
    }
    
    if (extEl) extEl.textContent = `.${ext}`;
    
    if (fnInput) {
        const defaultBase = `${FNAME || 'image'}_${TOOL || 'edited'}`;
        fnInput.placeholder = defaultBase;
        if (forceReset) {
            fnInput.value = '';
            CUSTOM_EDITOR_FNAME = '';
        }
    }
}

function doEditorDownload() {
    if (!RESULT && !IMG && !COMPRESSED_RESULT) {
        showEditorStatus('⚠️ Apply a tool or load an image first.', 'err');
        return;
    }
    if (TOOL === 'crop' && typeof cropDirty !== 'undefined' && cropDirty && IMG && crop && crop.w >= 2 && crop.h >= 2) {
        doCrop(true);
    }
    const isCompressTool = TOOL === 'compress';
    let targetBlob = (isCompressTool && COMPRESSED_RESULT && COMPRESSED_RESULT.blob) ? COMPRESSED_RESULT.blob : (!RESULT && IMG_FILE instanceof Blob ? IMG_FILE : null);
    let targetUrl = (isCompressTool && COMPRESSED_RESULT && COMPRESSED_RESULT.url) ? COMPRESSED_RESULT.url : (RESULT || (IMG ? IMG.src : ''));

    let ext = 'jpg';
    if (targetBlob && targetBlob.type) {
        ext = targetBlob.type.replace('image/', '');
        if (ext === 'jpeg') ext = 'jpg';
    } else if (targetUrl.startsWith('data:image/png') || (targetUrl.startsWith('blob:') && COMPRESSED_RESULT?.format === 'image/png')) {
        ext = 'png';
    } else if (targetUrl.startsWith('data:image/webp') || (targetUrl.startsWith('blob:') && COMPRESSED_RESULT?.format === 'image/webp')) {
        ext = 'webp';
    }

    const defaultBase = `${FNAME || 'image'}_${TOOL || 'edited'}`;
    let estKb = '';
    if (targetBlob) {
        const bytes = targetBlob.size;
        estKb = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
    } else if (targetUrl.startsWith('data:')) {
        const bytes = Math.round((targetUrl.split(',')[1] || '').length * 3 / 4);
        estKb = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
    } else if (IMG_FILE && IMG_FILE.size) {
        const bytes = IMG_FILE.size;
        estKb = bytes >= 1048576 ? `${(bytes / 1048576).toFixed(2)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
    }

    let dimStr = '';
    if (isCompressTool && COMPRESSED_RESULT) {
        dimStr = `${COMPRESSED_RESULT.width} × ${COMPRESSED_RESULT.height} px`;
    } else if (IMG) {
        dimStr = `${IMG.naturalWidth || IMG.width} × ${IMG.naturalHeight || IMG.height} px`;
    }

    if (typeof triggerDownloadWithFilenameModal === 'function') {
        triggerDownloadWithFilenameModal(targetUrl, defaultBase, ext, dimStr, estKb, targetBlob);
    } else {
        const finalFilename = `${defaultBase}.${ext}`;
        const downloadUrl = targetBlob ? URL.createObjectURL(targetBlob) : targetUrl;
        const a = document.createElement('a');
        a.href = downloadUrl;
        a.download = finalFilename;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        if (targetBlob) {
            setTimeout(() => URL.revokeObjectURL(downloadUrl), 10000);
        }
    }
}

function cssLivePreview(filterStr) {
    const livePreviewImg = document.getElementById('livePreviewImg');
    if (!livePreviewImg || !IMG) return;
    livePreviewImg.style.filter = filterStr;
    livePreviewImg.style.transform = '';
}

function canvasLivePreview(fn, delay = 80) {
    if (!IMG) return;
    const captured = IMG;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(async () => {
        if (IMG !== captured && RESULT) return;
        try {
            const res = fn();
            const url = (res && typeof res.then === 'function') ? await res : res;
            const livePreviewImg = document.getElementById('livePreviewImg');
            if (url && typeof url === 'string' && (url.startsWith('data:') || url.startsWith('blob:')) && livePreviewImg) {
                livePreviewImg.src = url;
                livePreviewImg.style.filter = 'none';
                livePreviewImg.style.transform = '';
            }
        } catch (e) {
            console.warn('Live preview error:', e);
        }
    }, delay);
}

function resetToolPreview() {
    if (!IMG) return;
    clearTimeout(liveTimer);
    const livePreviewImg = document.getElementById('livePreviewImg');
    if (livePreviewImg) {
        livePreviewImg.style.filter = 'none';
        livePreviewImg.style.transform = '';
        livePreviewImg.src = IMG.src;
    }
    showEditorStatus('↺ Preview reset to current saved image.', 'info');
}

// ═══ 1. COMPRESS / INCREASE ═══
let sizeMode = 'compress';
let compressBaseImg = null; // Pristine source locked for re-compression
let latestCompressReqId = 0;
let latestIncreaseReqId = 0;

function getCompressSourceImage() {
    if (compressBaseImg && compressBaseImg.width > 0) {
        return compressBaseImg;
    }
    if (IMG) {
        compressBaseImg = IMG;
        return compressBaseImg;
    }
    return null;
}

function resetCompressBaseImage() {
    compressBaseImg = null;
    COMPRESSED_RESULT = null;
}

function resetCompressStatsCard() {
    const card = document.getElementById('compressStatsCard');
    if (!card) return;
    card.style.display = 'block';

    const badgeEl = document.getElementById('compResBadge');
    const origStats = document.getElementById('compOrigStats');
    const newStats = document.getElementById('compNewStats');
    const dimStats = document.getElementById('compDimStats');
    const savingsStats = document.getElementById('compSavingsStats');
    const targetLabel = document.getElementById('compTargetLabel');
    const targetStatus = document.getElementById('compTargetStatus');

    if (badgeEl) badgeEl.textContent = 'Standard Service';

    if (IMG) {
        const w = IMG.naturalWidth || IMG.width || 0;
        const h = IMG.naturalHeight || IMG.height || 0;
        let origBytes = 0;
        if (IMG_FILE && IMG_FILE.size) {
            origBytes = IMG_FILE.size;
        } else if (IMG.src && IMG.src.startsWith('data:')) {
            origBytes = Math.round((IMG.src.split(',')[1] || '').length * 3 / 4);
        } else if (w && h) {
            origBytes = Math.round(w * h * 3 * 0.4);
        }
        const origKB = origBytes / 1024;
        if (origStats) origStats.textContent = origKB >= 1024 ? `${(origKB / 1024).toFixed(2)} MB` : `${origKB.toFixed(1)} KB`;
        if (newStats) newStats.textContent = '—';
        if (dimStats) dimStats.textContent = `${w} × ${h} px (Original)`;
        if (savingsStats) {
            savingsStats.textContent = 'Not compressed';
            savingsStats.style.color = 'var(--text-muted)';
        }
        const rawTarget = (document.getElementById('targetKB')?.value || '').trim();
        const targetKB = rawTarget !== '' ? (parseFloat(rawTarget) || 0) : 0;
        if (targetLabel) targetLabel.textContent = targetKB > 0 ? `${targetKB} KB` : 'None';
        if (targetStatus) {
            targetStatus.textContent = 'Ready to Compress';
            targetStatus.style.background = 'rgba(31,209,249,0.12)';
            targetStatus.style.color = 'var(--text-dark)';
        }
    } else {
        if (origStats) origStats.textContent = '—';
        if (newStats) newStats.textContent = '—';
        if (dimStats) dimStats.textContent = '100% Preserved';
        if (savingsStats) {
            savingsStats.textContent = '0% smaller';
            savingsStats.style.color = '#10b981';
        }
        if (targetLabel) targetLabel.textContent = 'None';
        if (targetStatus) {
            targetStatus.textContent = 'Standard Quality';
            targetStatus.style.background = 'rgba(31,209,249,0.12)';
            targetStatus.style.color = 'var(--text-dark)';
        }
    }
}

function setSizeMode(m, btn) {
    sizeMode = m;
    latestCompressReqId++;
    latestIncreaseReqId++;
    clearTimeout(liveTimer);
    COMPRESSED_RESULT = null;
    document.querySelectorAll('#c-compress .sm-tab').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    document.getElementById('compressMode').style.display = m === 'compress' ? '' : 'none';
    document.getElementById('increaseMode').style.display = m === 'increase' ? '' : 'none';
    resetCompressStatsCard();
    const livePreviewImg = document.getElementById('livePreviewImg');
    if (livePreviewImg && IMG) {
        livePreviewImg.src = RESULT || IMG.src;
        livePreviewImg.style.filter = 'none';
        livePreviewImg.style.transform = '';
    }
    const resInfo = document.getElementById('resInfo');
    if (resInfo && IMG) {
        resInfo.textContent = m === 'increase'
            ? 'Adjust controls or click Execute File Size Boost'
            : 'Adjust controls or click Compress Image';
    }
    scheduleEditorSessionSave('editor', 250);
}

// Resolution & Quality Detector
function analyzeCompressSource(srcImg, options = {}) {
    if (window.SmartOptimizationEngine) {
        return window.SmartOptimizationEngine.analyzeImageSource(srcImg, options);
    }
    const w = srcImg.naturalWidth || srcImg.width || 0;
    const h = srcImg.naturalHeight || srcImg.height || 0;
    const mp = (w * h) / 1000000;
    let category = 'medium';
    if (mp >= 2.5 || w >= 2000 || h >= 2000) category = 'high';
    else if (mp < 0.85 || (w <= 900 && h <= 900)) category = 'low';
    let minQualityFloor = category === 'low' ? 0.82 : (category === 'medium' ? 0.70 : 0.58);
    let adaptiveQuality = category === 'low' ? 0.92 : (category === 'medium' ? 0.86 : 0.82);
    return { width: w, height: h, megapixels: mp, category, minQualityFloor, adaptiveQuality };
}

function onCompressPresetChange() {
    liveCompress();
}
window.onCompressPresetChange = onCompressPresetChange;

async function processImageCompress(srcSnap, format, sliderQuality, targetKB, reqId = 0, dpi = 300) {
    if (window.SmartOptimizationEngine && window.SmartOptimizationEngine.optimizeImage) {
        const result = await window.SmartOptimizationEngine.optimizeImage(srcSnap, {
            format,
            targetKB,
            quality: sliderQuality,
            dpi,
            shouldAbort: reqId ? () => reqId !== latestCompressReqId : undefined,
            originalBytes: (IMG_FILE && IMG_FILE.size) ? IMG_FILE.size : 0
        });

        if (!result || result.aborted || (reqId && reqId !== latestCompressReqId)) {
            return { aborted: true };
        }

        COMPRESSED_RESULT = result;

        return {
            rawResult: result,
            url: result.dataUrl || result.url,
            blob: result.blob,
            actualKB: parseFloat(result.actualKB.toFixed(1)),
            actualBytes: result.actualBytes,
            quality: result.quality !== undefined ? result.quality : sliderQuality,
            width: result.width,
            height: result.height,
            originalWidth: result.originalWidth,
            originalHeight: result.originalHeight,
            scaleUsed: result.scaleUsed !== undefined ? result.scaleUsed : 1.0,
            resolutionReduced: !!result.resolutionReduced,
            targetStatus: result.status,
            targetKB: result.targetKB,
            statusMessage: result.statusMessage,
            targetReached: result.targetReached,
            nearTarget: result.nearTarget
        };
    }

    // High-fidelity fallback
    const origW = srcSnap.naturalWidth || srcSnap.width || 1;
    const origH = srcSnap.naturalHeight || srcSnap.height || 1;
    const c = getCanvas(origW, origH);
    const ctx = c.getContext('2d');
    if (format !== 'image/png') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, origW, origH);
    }
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(srcSnap, 0, 0);
    const url = c.toDataURL(format, sliderQuality);
    const b64 = url.split(',')[1] || '';
    const actualBytes = Math.round(b64.length * 3 / 4);
    return {
        url,
        actualKB: parseFloat((actualBytes / 1024).toFixed(1)),
        actualBytes,
        quality: sliderQuality,
        width: origW,
        height: origH,
        originalWidth: origW,
        originalHeight: origH,
        scaleUsed: 1.0,
        resolutionReduced: false,
        targetStatus: targetKB > 0 ? (actualBytes <= targetKB * 1024 ? 'reached' : 'near') : 'none',
        targetKB,
        targetReached: targetKB > 0 ? actualBytes <= targetKB * 1024 : true,
        nearTarget: targetKB > 0 ? actualBytes > targetKB * 1024 : false
    };
}

function updateCompressStatsCard(srcSnap, resultUrl, resObj) {
    const card = document.getElementById('compressStatsCard');
    if (!card || !srcSnap || !resultUrl) return;

    card.style.display = 'block';

    const origW = resObj?.originalWidth || srcSnap.naturalWidth || srcSnap.width;
    const origH = resObj?.originalHeight || srcSnap.naturalHeight || srcSnap.height;
    const currentW = resObj?.width || origW;
    const currentH = resObj?.height || origH;
    
    let origBytes = resObj?.originalBytes || 0;
    if (!origBytes) {
        if (IMG_FILE && IMG_FILE.size) {
            origBytes = IMG_FILE.size;
        } else if (srcSnap.src && srcSnap.src.startsWith('data:')) {
            origBytes = Math.round((srcSnap.src.split(',')[1] || '').length * 3 / 4);
        } else {
            origBytes = Math.round(origW * origH * 3 * 0.4);
        }
    }

    const newBytes = resObj?.actualBytes || Math.round((resultUrl.split(',')[1] || '').length * 3 / 4);
    const origKB = origBytes / 1024;
    const newKB = newBytes / 1024;
    const pct = origBytes > 0 ? (((newBytes - origBytes) / origBytes) * 100) : 0;

    const badgeEl = document.getElementById('compResBadge');
    const origStats = document.getElementById('compOrigStats');
    const newStats = document.getElementById('compNewStats');
    const dimStats = document.getElementById('compDimStats');
    const savingsStats = document.getElementById('compSavingsStats');
    const targetLabel = document.getElementById('compTargetLabel');
    const targetStatus = document.getElementById('compTargetStatus');

    if (badgeEl) {
        badgeEl.textContent = 'Standard Service';
    }

    if (origStats) origStats.textContent = origKB >= 1024 ? `${(origKB / 1024).toFixed(2)} MB` : `${origKB.toFixed(1)} KB`;
    if (newStats) newStats.textContent = newKB >= 1024 ? `${(newKB / 1024).toFixed(2)} MB` : `${newKB.toFixed(1)} KB`;
    
    if (dimStats) {
        if (resObj && resObj.resolutionReduced) {
            dimStats.innerHTML = `<span style="color:#d97706; font-weight:700;">Scaled: ${currentW} × ${currentH} px (${Math.round((resObj.scaleUsed || 1) * 100)}%)</span>`;
        } else {
            dimStats.textContent = `${origW} × ${origH} px (100% Original)`;
        }
    }

    if (savingsStats) {
        if (pct < 0) {
            savingsStats.textContent = `${Math.abs(pct).toFixed(1)}% smaller`;
            savingsStats.style.color = '#10b981';
        } else {
            savingsStats.textContent = `${Math.abs(pct).toFixed(1)}% size`;
            savingsStats.style.color = 'var(--text-color)';
        }
    }

    if (targetLabel && targetStatus) {
        if (resObj && resObj.targetKB > 0) {
            targetLabel.textContent = `${resObj.targetKB} KB`;
            if (resObj.targetStatus === 'reached' || resObj.targetReached) {
                targetStatus.textContent = `🎯 TARGET REACHED (${resObj.actualKB} KB)`;
                targetStatus.style.background = '#d1fae5';
                targetStatus.style.color = '#065f46';
            } else {
                targetStatus.textContent = `TARGET NOT REACHED (${resObj.actualKB} KB)`;
                targetStatus.style.background = '#fee2e2';
                targetStatus.style.color = '#991b1b';
            }
        } else {
            targetLabel.textContent = `None`;
            targetStatus.textContent = `Standard Quality`;
            targetStatus.style.background = 'rgba(31,209,249,0.12)';
            targetStatus.style.color = 'var(--text-dark)';
        }
    }
}

function getCompressOutputFormat(selectId) {
    const el = selectId ? document.getElementById(selectId) : null;
    if (el && el.value) return el.value;
    return 'image/jpeg';
}

function getEffectiveTargetKB() {
    const rawTarget = (document.getElementById('targetKB')?.value || '').trim();
    let targetKB = rawTarget !== '' ? (parseFloat(rawTarget) || 0) : 0;
    const rawMin = (document.getElementById('minKB')?.value || '').trim();
    const minKB = rawMin !== '' ? (parseFloat(rawMin) || 0) : 0;
    const rawMax = (document.getElementById('maxKB')?.value || '').trim();
    const maxKB = rawMax !== '' ? (parseFloat(rawMax) || 0) : 0;

    if (targetKB <= 0) {
        if (maxKB > 0) targetKB = maxKB;
        else if (minKB > 0) targetKB = minKB;
    } else if (maxKB > 0 && maxKB < targetKB) {
        targetKB = maxKB;
    }
    return targetKB;
}
window.getEffectiveTargetKB = getEffectiveTargetKB;

function liveCompress(delayMs = 120) {
    scheduleEditorSessionSave('editor', 450);
    const snap = getCompressSourceImage();
    if (!snap) return;

    const reqId = ++latestCompressReqId;
    const wait = (typeof delayMs === 'number' && delayMs >= 0) ? delayMs : 120;

    canvasLivePreview(async () => {
        if (reqId !== latestCompressReqId || sizeMode !== 'compress') return null;

        const fmt = getCompressOutputFormat('compFmt');
        const targetKB = getEffectiveTargetKB();
        const sliderQual = parseInt(document.getElementById('qualSlider').value, 10) / 100;
        const compDpi = parseInt(document.getElementById('compDpi')?.value, 10) || 300;

        const res = await processImageCompress(snap, fmt, sliderQual, targetKB, reqId, compDpi);
        if (!res || res.aborted || reqId !== latestCompressReqId || sizeMode !== 'compress') {
            return null;
        }
        const url = res.url;

        updateCompressStatsCard(snap, url, res);

        const resInfo = document.getElementById('resInfo');
        if (resInfo) {
            const estKB = res.actualKB || (url.startsWith('data:') ? ((url.split(',')[1].length * 3 / 4) / 1024).toFixed(1) : '—');
            let statusNote = '';
            if (res.targetKB > 0) {
                if (res.targetStatus === 'reached' || res.targetReached) statusNote = ' [🎯 TARGET REACHED]';
                else statusNote = ' [TARGET NOT REACHED]';
            }
            const qDisp = Math.round((res.quality || sliderQual) * 100);
            resInfo.textContent = `Preview: ~${estKB}KB (${res.width}×${res.height}px, Quality: ${qDisp})${statusNote}`;
        }
        return url;
    }, wait);
}

function liveIncrease(delayMs = 120) {
    scheduleEditorSessionSave('editor', 450);
    const snap = getCompressSourceImage();
    if (!snap) return;

    const reqId = ++latestIncreaseReqId;
    const wait = (typeof delayMs === 'number' && delayMs >= 0) ? delayMs : 120;

    canvasLivePreview(async () => {
        if (reqId !== latestIncreaseReqId || sizeMode !== 'increase') return null;

        const fmt = getCompressOutputFormat('incFmt');
        const q = parseInt(document.getElementById('incQualSlider').value, 10) / 100;
        const rawTarget = (document.getElementById('targetIncKB')?.value || '').trim();
        const targetKB = rawTarget !== '' ? (parseFloat(rawTarget) || 0) : 0;
        const compDpi = parseInt(document.getElementById('compDpi')?.value, 10) || 300;

        if (window.SmartOptimizationEngine && window.SmartOptimizationEngine.increaseImage) {
            const res = await window.SmartOptimizationEngine.increaseImage(snap, {
                format: fmt,
                targetKB,
                quality: q,
                dpi: compDpi,
                shouldAbort: () => reqId !== latestIncreaseReqId
            });
            if (!res || res.aborted || reqId !== latestIncreaseReqId || sizeMode !== 'increase') {
                return null;
            }
            COMPRESSED_RESULT = res;
            const resInfo = document.getElementById('resInfo');
            if (resInfo) {
                const statusTag = (targetKB > 0 && res.targetReached) ? ' [🎯 TARGET REACHED]' : '';
                resInfo.textContent = `Preview: ~${res.actualKB}KB (${res.width}×${res.height}px)${statusTag}`;
            }
            return res.dataUrl || res.url;
        }

        const c = getCanvas(snap.width, snap.height);
        const ctx = c.getContext('2d');
        if (fmt !== 'image/png') {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, snap.width, snap.height);
        }
        ctx.drawImage(snap, 0, 0);
        const url = c.toDataURL(fmt, q);
        const resInfo = document.getElementById('resInfo');
        if (resInfo) resInfo.textContent = `Preview: ~${((url.split(',')[1].length * 3 / 4) / 1024).toFixed(1)}KB`;
        return url;
    }, wait);
}

async function doCompress() {
    const snap = getCompressSourceImage();
    if (!snap) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }

    clearTimeout(liveTimer);
    const reqId = ++latestCompressReqId;
    showEditorProgress(true);
    const fmt = getCompressOutputFormat('compFmt');
    const targetKB = getEffectiveTargetKB();
    const sliderQual = parseInt(document.getElementById('qualSlider').value, 10) / 100;
    const compDpi = parseInt(document.getElementById('compDpi').value, 10) || 300;

    const dpiValEl = document.getElementById('compDpiVal');
    if (dpiValEl) dpiValEl.textContent = `${compDpi} DPI`;

    const res = await processImageCompress(snap, fmt, sliderQual, targetKB, reqId, compDpi);
    if (!res || res.aborted || reqId !== latestCompressReqId) {
        finishEditorProgress();
        return;
    }

    const finalKB = res.actualKB || (res.url.startsWith('data:') ? ((res.url.split(',')[1].length * 3 / 4) / 1024).toFixed(1) : '—');

    updateCompressStatsCard(snap, res.url, res);

    const qDisp = Math.round((res.quality || sliderQual) * 100);
    let statusMsg = `Compressed to ~${finalKB}KB (${res.width}×${res.height}px, Quality: ${qDisp})`;
    if (res.targetKB > 0) {
        if (res.targetStatus === 'reached' || res.targetReached) {
            statusMsg = `🎯 Target Reached! Compressed to ~${finalKB}KB (${res.width}×${res.height}px, Quality: ${qDisp})`;
        } else {
            statusMsg = `Target Not Reached: ~${finalKB}KB (${res.width}×${res.height}px, Quality: ${qDisp})`;
        }
    }

    setEditorResult(res.url, statusMsg, true);
    // Preserve pristine source image & exact Blob result for subsequent adjustments & download
    compressBaseImg = snap;
    COMPRESSED_RESULT = res.rawResult || res;
}

async function doIncrease() {
    const snap = getCompressSourceImage();
    if (!snap) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }

    clearTimeout(liveTimer);
    const reqId = ++latestIncreaseReqId;
    showEditorProgress(true);
    const fmt = getCompressOutputFormat('incFmt');
    const q = parseInt(document.getElementById('incQualSlider').value, 10) / 100;
    const rawTarget = (document.getElementById('targetIncKB').value || '').trim();
    const targetKB = rawTarget !== '' ? (parseFloat(rawTarget) || 0) : 0;
    const compDpi = parseInt(document.getElementById('compDpi')?.value, 10) || 300;

    if (window.SmartOptimizationEngine && window.SmartOptimizationEngine.increaseImage) {
        try {
            const res = await window.SmartOptimizationEngine.increaseImage(snap, {
                format: fmt,
                targetKB,
                quality: q,
                dpi: compDpi,
                shouldAbort: () => reqId !== latestIncreaseReqId
            });
            if (!res || res.aborted || reqId !== latestIncreaseReqId) {
                finishEditorProgress();
                return;
            }
            const outUrl = res.dataUrl || res.url;
            setEditorResult(outUrl, res.statusMessage, true);
            compressBaseImg = snap;
            COMPRESSED_RESULT = res;
            return;
        } catch (err) {
            console.warn('Increase image engine error:', err);
        }
    }

    const c = getCanvas(snap.width, snap.height);
    const ctx = c.getContext('2d');
    if (fmt !== 'image/png') {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, snap.width, snap.height);
    }
    ctx.drawImage(snap, 0, 0);
    const url = c.toDataURL(fmt, q);
    setEditorResult(url, `Quality set to ${Math.round(q * 100)}%`, true);
    compressBaseImg = snap;
}

// ═══ 2. RESIZE (WITH UNIT CONVERSION) ═══
let currentResizeUnit = 'px';

function getResizeUnitDpi() {
    const compDpiInput = document.getElementById('compDpi');
    const compDpiVal = compDpiInput ? parseInt(compDpiInput.value, 10) : 0;
    return compDpiVal > 0 ? compDpiVal : 300;
}

function convertResizeVal(val, fromUnit, toUnit) {
    if (val === undefined || val === null || isNaN(val)) return '';
    const dpi = getResizeUnitDpi();
    let px = val;
    if (fromUnit === 'in') px = val * dpi;
    else if (fromUnit === 'cm') px = (val / 2.54) * dpi;
    else if (fromUnit === 'mm') px = (val / 25.4) * dpi;

    if (toUnit === 'px') return Math.round(px);
    if (toUnit === 'in') return +(px / dpi).toFixed(3);
    if (toUnit === 'cm') return +(px / dpi * 2.54).toFixed(3);
    if (toUnit === 'mm') return +(px / dpi * 25.4).toFixed(2);
    return Math.round(px);
}

function onResizeUnitChange(newUnit) {
    const rW = document.getElementById('rW');
    const rH = document.getElementById('rH');
    const lblW = document.getElementById('lblRW');
    const lblH = document.getElementById('lblRH');

    const unitLabels = { px: 'Pixels (px)', in: 'Inches (in)', cm: 'Centimeters (cm)', mm: 'Millimeters (mm)' };
    const labelText = unitLabels[newUnit] || 'Pixels';

    if (lblW) lblW.textContent = `Width (${labelText})`;
    if (lblH) lblH.textContent = `Height (${labelText})`;

    if (rW && rW.value !== '') {
        const numW = parseFloat(rW.value);
        if (!isNaN(numW)) rW.value = convertResizeVal(numW, currentResizeUnit, newUnit);
    }
    if (rH && rH.value !== '') {
        const numH = parseFloat(rH.value);
        if (!isNaN(numH)) rH.value = convertResizeVal(numH, currentResizeUnit, newUnit);
    }
    currentResizeUnit = newUnit;
    liveResize();
    scheduleEditorSessionSave('editor', 300);
}

function arUpdate(ch) {
    if (!IMG || !document.getElementById('keepAR').checked) return;
    const ar = IMG.width / IMG.height;
    const rW = document.getElementById('rW');
    const rH = document.getElementById('rH');
    if (ch === 'w') {
        const w = parseFloat(rW.value);
        if (!isNaN(w) && w > 0) {
            const valH = w / ar;
            rH.value = currentResizeUnit === 'px' ? Math.round(valH) : +valH.toFixed(3);
        }
    } else {
        const h = parseFloat(rH.value);
        if (!isNaN(h) && h > 0) {
            const valW = h * ar;
            rW.value = currentResizeUnit === 'px' ? Math.round(valW) : +valW.toFixed(3);
        }
    }
}

function liveResize() {
    if (!IMG) return;
    const rW = document.getElementById('rW');
    const rH = document.getElementById('rH');
    const valW = parseFloat(rW.value);
    const valH = parseFloat(rH.value);

    let pxW = !isNaN(valW) && valW > 0 ? convertResizeVal(valW, currentResizeUnit, 'px') : IMG.width;
    let pxH = !isNaN(valH) && valH > 0 ? convertResizeVal(valH, currentResizeUnit, 'px') : IMG.height;
    pxW = Math.max(1, Math.round(pxW));
    pxH = Math.max(1, Math.round(pxH));

    const resInfo = document.getElementById('resInfo');
    if (resInfo) {
        if (currentResizeUnit === 'px') {
            resInfo.textContent = `Resize Target: ${pxW}×${pxH}px`;
        } else {
            resInfo.textContent = `Resize Target: ${valW || 0}×${valH || 0}${currentResizeUnit} (${pxW}×${pxH}px)`;
        }
    }
    scheduleEditorSessionSave('editor', 350);
}

function doResize() {
    if (!IMG) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }
    showEditorProgress(true);
    const rW = document.getElementById('rW');
    const rH = document.getElementById('rH');
    const valW = parseFloat(rW.value);
    const valH = parseFloat(rH.value);

    let pxW = !isNaN(valW) && valW > 0 ? convertResizeVal(valW, currentResizeUnit, 'px') : IMG.width;
    let pxH = !isNaN(valH) && valH > 0 ? convertResizeVal(valH, currentResizeUnit, 'px') : IMG.height;
    pxW = Math.max(1, Math.round(pxW));
    pxH = Math.max(1, Math.round(pxH));

    const c = getCanvas(pxW, pxH);
    c.getContext('2d').drawImage(IMG, 0, 0, pxW, pxH);
    const desc = currentResizeUnit === 'px' ? `${pxW}×${pxH}px` : `${valW}×${valH}${currentResizeUnit} (${pxW}×${pxH}px)`;
    setEditorResult(c.toDataURL('image/jpeg', 0.97), `Resized to ${desc}`);
}

// ═══ 3. CROP (PHOTOSHOP STYLE) ═══
let cropUnit = 'px', cropAR = 0, crop = { x: 0, y: 0, w: 0, h: 0 };
let cropDragging = false, cropDragMode = null, cropDragStart = { x: 0, y: 0 }, cropStartCoords = { x: 0, y: 0, w: 0, h: 0 };
let cropInputRatio = 0;
let cropDirty = false;

function toPx(v) { return cropUnit === 'cm' ? v / 2.54 * DPI : cropUnit === 'mm' ? v / 25.4 * DPI : v; }
function fromPx(v) { return cropUnit === 'cm' ? +(v / DPI * 2.54).toFixed(3) : cropUnit === 'mm' ? +(v / DPI * 25.4).toFixed(2) : Math.round(v); }

function onCropWHInput() {
    const cropW = document.getElementById('cropW');
    const cropH = document.getElementById('cropH');
    const w = parseFloat(cropW.value), h = parseFloat(cropH.value);
    if (w > 0 && h > 0) {
        cropInputRatio = w / h;
        cropAR = cropInputRatio;
    } else {
        cropInputRatio = 0;
    }
    if (IMG && (w > 0 || h > 0)) {
        const newW = w ? Math.min(toPx(w), IMG.width) : crop.w || IMG.width / 2;
        const newH = h ? Math.min(toPx(h), IMG.height) : crop.h || IMG.height / 2;
        const cx = crop.w > 0 ? crop.x + crop.w / 2 : IMG.width / 2;
        const cy = crop.h > 0 ? crop.y + crop.h / 2 : IMG.height / 2;
        crop.w = newW;
        crop.h = newH;
        crop.x = clamp(cx - newW / 2, 0, IMG.width - newW);
        crop.y = clamp(cy - newH / 2, 0, IMG.height - newH);
        cropDirty = true;
        renderCropRect();
        updateCropSelInfo();
    }
}

function swapCropWH() {
    const cropW = document.getElementById('cropW');
    const cropH = document.getElementById('cropH');
    const w = cropW.value, h = cropH.value;
    cropW.value = h;
    cropH.value = w;
    if (cropAR > 0 && !w && !h && IMG && crop.w > 0) {
        cropAR = 1 / cropAR;
        cropInputRatio = cropAR;
        const cx = crop.x + crop.w / 2;
        const cy = crop.y + crop.h / 2;
        let nw = crop.h;
        let nh = nw / cropAR;
        if (nw > IMG.width) { nw = IMG.width; nh = nw / cropAR; }
        if (nh > IMG.height) { nh = IMG.height; nw = nh * cropAR; }
        crop.w = nw;
        crop.h = nh;
        crop.x = clamp(cx - nw / 2, 0, IMG.width - nw);
        crop.y = clamp(cy - nh / 2, 0, IMG.height - nh);
        cropDirty = true;
        renderCropRect();
        updateCropSelInfo();
        return;
    }
    onCropWHInput();
}

function clearCropWH() {
    const cropW = document.getElementById('cropW');
    const cropH = document.getElementById('cropH');
    cropW.value = '';
    cropH.value = '';
    cropInputRatio = 0;
    cropAR = 0;
    cropDirty = false;
    document.querySelectorAll('#aspectPresets .ap-btn').forEach(b => b.classList.remove('active'));
    const first = document.querySelector('#aspectPresets .ap-btn');
    if (first) first.classList.add('active');
}

function setCropUnitFromSelect(u) {
    cropUnit = u;
    renderCropRect();
    updateCropSelInfo();
}

function setAspectPreset(w, h, btn) {
    document.querySelectorAll('#aspectPresets .ap-btn').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    const cropW = document.getElementById('cropW');
    const cropH = document.getElementById('cropH');
    if (w === 0 && h === 0) {
        cropAR = 0;
        cropInputRatio = 0;
        if (cropW) cropW.value = '';
        if (cropH) cropH.value = '';
    } else {
        cropAR = w / h;
        cropInputRatio = w / h;
        if (IMG) {
            if (crop.w > 0) {
                crop.h = crop.w / cropAR;
                if (crop.y + crop.h > IMG.height) {
                    crop.h = Math.max(10, IMG.height - crop.y);
                    crop.w = crop.h * cropAR;
                }
                if (crop.x + crop.w > IMG.width) {
                    crop.w = Math.max(10, IMG.width - crop.x);
                    crop.h = crop.w / cropAR;
                }
            } else {
                const maxW = IMG.width * 0.78;
                const maxH = IMG.height * 0.78;
                let initW = maxW;
                let initH = initW / cropAR;
                if (initH > maxH) {
                    initH = maxH;
                    initW = initH * cropAR;
                }
                crop = {
                    x: Math.max(0, (IMG.width - initW) / 2),
                    y: Math.max(0, (IMG.height - initH) / 2),
                    w: initW,
                    h: initH
                };
            }
            cropDirty = true;
            renderCropRect();
            updateCropSelInfo();
        }
    }
}

function initCropDisplay() {
    if (!IMG) return;
    const el = document.getElementById('cropImgEl');
    const container = document.getElementById('cropContainer');
    const stage = document.getElementById('editorCropCanvasPane');
    const previewPane = document.getElementById('editorPreviewPane');
    if (!el || !container) return;

    const rawW = (stage && stage.clientWidth > 100) ? stage.clientWidth : ((previewPane && previewPane.clientWidth > 100) ? previewPane.clientWidth - 16 : 750);
    const rawH = (stage && stage.clientHeight > 100) ? stage.clientHeight : ((previewPane && previewPane.clientHeight > 100) ? previewPane.clientHeight - 16 : 500);
    const stageW = Math.max(160, rawW - 24);
    const stageH = Math.max(160, rawH - 24);

    const imgAR = IMG.width / IMG.height;
    const stageAR = stageW / stageH;
    let iw, ih;
    if (imgAR > stageAR) {
        iw = Math.min(IMG.width, stageW);
        ih = Math.round(iw / imgAR);
    } else {
        ih = Math.min(IMG.height, stageH);
        iw = Math.round(ih * imgAR);
    }

    if (ih > stageH) {
        ih = stageH;
        iw = Math.round(ih * imgAR);
    }
    if (iw > stageW) {
        iw = stageW;
        ih = Math.round(iw / imgAR);
    }

    el.style.width = iw + 'px';
    el.style.height = ih + 'px';
    el.style.transform = '';
    container.style.width = iw + 'px';
    container.style.height = ih + 'px';
    container.style.maxWidth = 'none';
    container.style.maxHeight = 'none';
    el.style.maxWidth = 'none';
    el.style.maxHeight = 'none';
    el.src = RESULT || IMG.src;
    crop = { x: 0, y: 0, w: 0, h: 0 };
    cropDirty = false;
    cropRotationAngle = 0;
    const rotSlider = document.getElementById('cropRotAngleSlider');
    const rotInput = document.getElementById('cropRotAngleInput');
    const rotLabel = document.getElementById('cropRotAngleVal');
    if (rotSlider) rotSlider.value = 0;
    if (rotInput) rotInput.value = 0;
    if (rotLabel) rotLabel.textContent = '0°';

    const cropRect = document.getElementById('cropRect');
    if (cropRect) cropRect.style.display = 'none';
    updateCropSelInfo();
    bindCropEvents();
}

function bindCropEvents() {
    const el = document.getElementById('cropImgEl');
    if (!el) return;
    const wrap = el.parentElement;
    if (!wrap) return;

    wrap.onmousedown = startCropDrag;
    wrap.ontouchstart = e => {
        const t = e.touches[0];
        startCropDrag({ clientX: t.clientX, clientY: t.clientY, target: e.target, shiftKey: false });
        e.preventDefault();
    };
    document.onmousemove = moveCropDrag;
    document.ontouchmove = e => {
        if (!cropDragging) return;
        const t = e.touches[0];
        moveCropDrag({ clientX: t.clientX, clientY: t.clientY, shiftKey: false });
        e.preventDefault();
    };
    document.onmouseup = document.ontouchend = () => { cropDragging = false; };
}

function imgCoords(cx, cy) {
    const el = document.getElementById('cropImgEl');
    if (!el || !IMG) return { x: 0, y: 0 };
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return { x: 0, y: 0 };
    return {
        x: clamp((cx - r.left) / r.width * IMG.width, 0, IMG.width),
        y: clamp((cy - r.top) / r.height * IMG.height, 0, IMG.height)
    };
}

function startCropDrag(e) {
    if (!IMG) return;
    const cropRect = document.getElementById('cropRect');
    const h = e.target.dataset?.h;
    const isRect = e.target === cropRect || (cropRect && cropRect.contains(e.target));
    const c = imgCoords(e.clientX, e.clientY);
    cropDragging = true;
    cropDragStart = { x: c.x, y: c.y };
    cropStartCoords = { ...crop };
    cropDragMode = h ? h : isRect ? 'move' : 'new';
    if (cropDragMode === 'new') {
        crop = { x: c.x, y: c.y, w: 0, h: 0 };
        cropDirty = false;
        if (cropRect) cropRect.style.display = 'none';
    }
}

function moveCropDrag(e) {
    if (!cropDragging || !IMG) return;
    const c = imgCoords(e.clientX, e.clientY);
    const dx = c.x - cropDragStart.x, dy = c.y - cropDragStart.y;
    const useRatio = cropAR > 0;
    const sh = e.shiftKey;

    if (cropDragMode === 'new') {
        let nx = cropDragStart.x, ny = cropDragStart.y, nw = c.x - nx, nh = c.y - ny;
        if (nw < 0) { nx += nw; nw = -nw; }
        if (nh < 0) { ny += nh; nh = -nh; }
        if (useRatio) {
            nh = nw / cropAR;
            if (ny + nh > IMG.height) {
                nh = Math.max(1, IMG.height - ny);
                nw = nh * cropAR;
            }
            if (nx + nw > IMG.width) {
                nw = Math.max(1, IMG.width - nx);
                nh = nw / cropAR;
            }
        }
        else if (sh && nw > 0 && nh > 0) { nh = nw; }
        crop = { x: clamp(nx, 0, IMG.width), y: clamp(ny, 0, IMG.height), w: nw, h: nh };
    } else if (cropDragMode === 'move') {
        crop.x = clamp(cropStartCoords.x + dx, 0, IMG.width - cropStartCoords.w);
        crop.y = clamp(cropStartCoords.y + dy, 0, IMG.height - cropStartCoords.h);
        crop.w = cropStartCoords.w;
        crop.h = cropStartCoords.h;
    } else {
        const s = cropStartCoords;
        const right0 = s.x + s.w;
        const bottom0 = s.y + s.h;
        const H = cropDragMode;
        let x = s.x, y = s.y, w = s.w, h = s.h;

        if (sh || useRatio) {
            const ratio = useRatio ? cropAR : (s.h > 0 ? s.w / s.h : 1);
            if (H === 'bm') {
                h = clamp(s.h + dy, 10, IMG.height - s.y);
                w = h * ratio;
                if (s.x + w > IMG.width) { w = IMG.width - s.x; h = w / ratio; }
            } else if (H === 'tm') {
                h = clamp(s.h - dy, 10, bottom0);
                w = h * ratio;
                if (s.x + w > IMG.width) { w = IMG.width - s.x; h = w / ratio; }
                y = bottom0 - h;
            } else if (H === 'rm') {
                w = clamp(s.w + dx, 10, IMG.width - s.x);
                h = w / ratio;
                if (s.y + h > IMG.height) { h = IMG.height - s.y; w = h * ratio; }
            } else if (H === 'lm') {
                w = clamp(s.w - dx, 10, right0);
                h = w / ratio;
                if (s.y + h > IMG.height) { h = IMG.height - s.y; w = h * ratio; }
                x = right0 - w;
            } else if (H === 'br') {
                if (Math.abs(dx) >= Math.abs(dy * ratio)) {
                    w = clamp(s.w + dx, 10, IMG.width - s.x);
                    h = w / ratio;
                } else {
                    h = clamp(s.h + dy, 10, IMG.height - s.y);
                    w = h * ratio;
                }
                if (s.x + w > IMG.width) { w = IMG.width - s.x; h = w / ratio; }
                if (s.y + h > IMG.height) { h = IMG.height - s.y; w = h * ratio; }
            } else if (H === 'tr') {
                if (Math.abs(dx) >= Math.abs(dy * ratio)) {
                    w = clamp(s.w + dx, 10, IMG.width - s.x);
                    h = w / ratio;
                } else {
                    h = clamp(s.h - dy, 10, bottom0);
                    w = h * ratio;
                }
                if (s.x + w > IMG.width) { w = IMG.width - s.x; h = w / ratio; }
                if (h > bottom0) { h = bottom0; w = h * ratio; }
                x = s.x;
                y = bottom0 - h;
            } else if (H === 'bl') {
                if (Math.abs(dx) >= Math.abs(dy * ratio)) {
                    w = clamp(s.w - dx, 10, right0);
                    h = w / ratio;
                } else {
                    h = clamp(s.h + dy, 10, IMG.height - s.y);
                    w = h * ratio;
                }
                if (w > right0) { w = right0; h = w / ratio; }
                if (s.y + h > IMG.height) { h = IMG.height - s.y; w = h * ratio; }
                x = right0 - w;
                y = s.y;
            } else if (H === 'tl') {
                if (Math.abs(dx) >= Math.abs(dy * ratio)) {
                    w = clamp(s.w - dx, 10, right0);
                    h = w / ratio;
                } else {
                    h = clamp(s.h - dy, 10, bottom0);
                    w = h * ratio;
                }
                if (w > right0) { w = right0; h = w / ratio; }
                if (h > bottom0) { h = bottom0; w = h * ratio; }
                x = right0 - w;
                y = bottom0 - h;
            }
        } else {
            if (H === 'rm' || H.includes('r')) { w = clamp(s.w + dx, 10, IMG.width - s.x); }
            if (H === 'lm' || H.includes('l')) { w = clamp(s.w - dx, 10, right0); x = right0 - w; }
            if (H === 'bm' || H.includes('b')) { h = clamp(s.h + dy, 10, IMG.height - s.y); }
            if (H === 'tm' || H.includes('t')) { h = clamp(s.h - dy, 10, bottom0); y = bottom0 - h; }
        }
        crop = { x: clamp(x, 0, IMG.width), y: clamp(y, 0, IMG.height), w, h };
    }
    if (crop.w >= 2 && crop.h >= 2) cropDirty = true;
    renderCropRect();
    updateCropSelInfo();
}

function clamp(v, mn, mx) { return Math.min(Math.max(v, mn), mx); }

function renderCropRect() {
    const el = document.getElementById('cropImgEl');
    const cropRect = document.getElementById('cropRect');
    const cropInfoBar = document.getElementById('cropInfoBar');
    if (!IMG || !el || !cropRect) return;
    const dispW = el.offsetWidth || el.getBoundingClientRect().width;
    const dispH = el.offsetHeight || el.getBoundingClientRect().height;
    if (!dispW || !dispH || crop.w < 1) return;
    const sx = dispW / IMG.width, sy = dispH / IMG.height;
    cropRect.style.display = 'block';
    cropRect.style.left = (crop.x * sx) + 'px';
    cropRect.style.top = (crop.y * sy) + 'px';
    cropRect.style.width = (crop.w * sx) + 'px';
    cropRect.style.height = (crop.h * sy) + 'px';
    if (cropInfoBar) cropInfoBar.textContent = Math.round(crop.w) + '×' + Math.round(crop.h) + 'px';
}

function updateCropSelInfo() {
    const el = document.getElementById('cropSelInfo'), txt = document.getElementById('cropSelText');
    if (!el) return;
    if (crop.w > 1 && crop.h > 1) {
        el.style.display = 'block';
        if (txt) txt.textContent = `${Math.round(crop.w)} × ${Math.round(crop.h)} px`;
    } else {
        el.style.display = 'none';
    }
}

function getTrimCanvasFn() {
    if (typeof window !== 'undefined') {
        if (typeof window.trimCanvas === 'function') return window.trimCanvas;
        if (window.trimCanvas && typeof window.trimCanvas.default === 'function') return window.trimCanvas.default;
    }
    return null;
}

function removeWhiteBorderWithInfo(croppedCanvas) {
    if (!croppedCanvas || !croppedCanvas.width || !croppedCanvas.height) {
        return { url: '', w: 0, h: 0, trimmed: false, canvas: null };
    }
    const w = croppedCanvas.width;
    const h = croppedCanvas.height;
    const ctx = croppedCanvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { url: croppedCanvas.toDataURL('image/png'), w, h, trimmed: false, canvas: croppedCanvas };

    const imgData = ctx.getImageData(0, 0, w, h);
    const data = imgData.data;

    const isBorderPixel = (idx) => {
        const a = data[idx + 3];
        if (a <= 10) return true;
        const r = data[idx], g = data[idx + 1], b = data[idx + 2];
        return r >= 242 && g >= 242 && b >= 242;
    };

    let top = 0;
    while (top < h) {
        let rowHasContent = false;
        const rowOff = top * w * 4;
        for (let x = 0; x < w; x++) {
            if (!isBorderPixel(rowOff + x * 4)) { rowHasContent = true; break; }
        }
        if (rowHasContent) break;
        top++;
    }

    if (top >= h) {
        return { url: croppedCanvas.toDataURL('image/png'), w, h, trimmed: false, canvas: croppedCanvas };
    }

    let bottom = h - 1;
    while (bottom > top) {
        let rowHasContent = false;
        const rowOff = bottom * w * 4;
        for (let x = 0; x < w; x++) {
            if (!isBorderPixel(rowOff + x * 4)) { rowHasContent = true; break; }
        }
        if (rowHasContent) break;
        bottom--;
    }

    let left = 0;
    while (left < w) {
        let colHasContent = false;
        for (let y = top; y <= bottom; y++) {
            if (!isBorderPixel((y * w + left) * 4)) { colHasContent = true; break; }
        }
        if (colHasContent) break;
        left++;
    }

    let right = w - 1;
    while (right > left) {
        let colHasContent = false;
        for (let y = top; y <= bottom; y++) {
            if (!isBorderPixel((y * w + right) * 4)) { colHasContent = true; break; }
        }
        if (colHasContent) break;
        right--;
    }

    const trimmed = (top > 0 || bottom < h - 1 || left > 0 || right < w - 1);
    if (!trimmed) {
        return { url: croppedCanvas.toDataURL('image/png'), w, h, trimmed: false, canvas: croppedCanvas };
    }

    const tw = Math.max(1, right - left + 1);
    const th = Math.max(1, bottom - top + 1);
    const outCanvas = getCanvas(tw, th);
    outCanvas.getContext('2d').drawImage(croppedCanvas, left, top, tw, th, 0, 0, tw, th);
    return { url: outCanvas.toDataURL('image/png'), w: tw, h: th, trimmed: true, canvas: outCanvas };
}

function removeWhiteBorder(croppedCanvas) {
    const res = removeWhiteBorderWithInfo(croppedCanvas);
    if (res.canvas && res.canvas !== croppedCanvas) {
        res.canvas.width = 1;
        res.canvas.height = 1;
    }
    return res.url;
}
window.removeWhiteBorder = removeWhiteBorder;

async function doCrop(silentAutoCommit = false) {
    if (!IMG) { if (!silentAutoCommit) showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }
    const x = Math.round(clamp(crop.x, 0, IMG.width)), y = Math.round(clamp(crop.y, 0, IMG.height));
    const w = Math.round(Math.min(crop.w, IMG.width - x)), h = Math.round(Math.min(crop.h, IMG.height - y));
    if (w < 2 || h < 2) { if (!silentAutoCommit) showEditorStatus('⚠️ Draw a crop rectangle on the canvas first.', 'err'); return; }
    if (!silentAutoCommit) showEditorProgress(true);
    const c = getCanvas(w, h);
    c.getContext('2d').drawImage(IMG, x, y, w, h, 0, 0, w, h);
    const autoTrimEl = document.getElementById('cropAutoTrimWhite');
    const shouldTrim = !autoTrimEl || autoTrimEl.checked;
    let outCanvas = c;
    let finalW = w;
    let finalH = h;
    if (shouldTrim) {
        const res = removeWhiteBorderWithInfo(c);
        if (res.canvas && res.canvas !== c) {
            c.width = 1; c.height = 1;
            outCanvas = res.canvas;
        }
        finalW = res.w;
        finalH = res.h;
    }
    const { url } = await canvasToTrackedUrl(outCanvas, 'image/png');
    outCanvas.width = 1; outCanvas.height = 1;
    resetCrop();
    setEditorResult(url, `Cropped ${finalW}×${finalH}px`, silentAutoCommit);
}

async function trimCurrentImageBorder() {
    if (!IMG) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }
    showEditorProgress(true);
    const origW = IMG.naturalWidth || IMG.width;
    const origH = IMG.naturalHeight || IMG.height;
    const c = getCanvas(origW, origH);
    c.getContext('2d').drawImage(IMG, 0, 0, origW, origH);
    const res = removeWhiteBorderWithInfo(c);
    if (!res.trimmed) {
        c.width = 1; c.height = 1;
        finishEditorProgress();
        showEditorStatus('ℹ️ No extra white or transparent border detected around the edges.', 'info');
        return;
    }
    const outCanvas = res.canvas || c;
    const { url } = await canvasToTrackedUrl(outCanvas, 'image/png');
    if (outCanvas !== c) { c.width = 1; c.height = 1; }
    outCanvas.width = 1; outCanvas.height = 1;
    resetCrop();
    setEditorResult(url, `Trimmed border (${res.w}×${res.h}px)`);
}
window.trimCurrentImageBorder = trimCurrentImageBorder;

function resetCrop() {
    cropDirty = false;
    if (!IMG) return;
    crop = { x: 0, y: 0, w: 0, h: 0 };
    const cropRect = document.getElementById('cropRect');
    if (cropRect) cropRect.style.display = 'none';
    updateCropSelInfo();
}

// ═══ 4. CONVERT FORMAT ═══
function liveConvert() {
    if (!IMG) return;
    const snap = IMG;
    canvasLivePreview(async () => {
        const fmt = document.getElementById('convFmt').value;
        const q = parseInt(document.getElementById('convQual').value, 10) / 100;
        const targetKB = parseFloat(document.getElementById('convTargetKB')?.value) || 0;

        if (targetKB > 0 && window.SmartOptimizationEngine && (fmt === 'image/jpeg' || fmt === 'image/webp' || fmt === 'image/avif')) {
            const res = await window.SmartOptimizationEngine.optimizeImage(snap, {
                format: fmt,
                targetKB,
                quality: q,
                isDocument: true
            });
            return res.dataUrl;
        }

        const c = getCanvas(snap.width, snap.height);
        if (fmt === 'image/png' || fmt === 'image/bmp' || fmt === 'image/tiff') {
            c.getContext('2d').clearRect(0, 0, c.width, c.height);
        }
        c.getContext('2d').drawImage(snap, 0, 0);
        return c.toDataURL(fmt, q);
    }, 100);
}

async function doConvert() {
    if (!IMG) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }
    showEditorProgress(true);
    const fmt = document.getElementById('convFmt').value;
    const q = parseInt(document.getElementById('convQual').value, 10) / 100;
    const targetKB = parseFloat(document.getElementById('convTargetKB')?.value) || 0;

    if (targetKB > 0 && window.SmartOptimizationEngine && (fmt === 'image/jpeg' || fmt === 'image/webp' || fmt === 'image/avif')) {
        const res = await window.SmartOptimizationEngine.optimizeImage(IMG, {
            format: fmt,
            targetKB,
            quality: q,
            isDocument: true
        });
        setEditorResult(res.dataUrl, `Converted to ${fmt.split('/')[1].toUpperCase()} (${res.statusMessage})`);
        return;
    }

    const c = getCanvas(IMG.width, IMG.height);
    c.getContext('2d').drawImage(IMG, 0, 0);
    setEditorResult(c.toDataURL(fmt, q), `Converted to ${fmt.split('/')[1].toUpperCase()}`);
}

// Integrated Flip & Rotation within Crop Tool (-180° to +180° Range & Steps)
let cropRotationAngle = 0;

function onCropAngleChange(val) {
    const prevAngle = cropRotationAngle;
    cropRotationAngle = Math.max(-180, Math.min(180, parseFloat(val) || 0));
    const slider = document.getElementById('cropRotAngleSlider');
    const numInput = document.getElementById('cropRotAngleInput');
    const angleLabel = document.getElementById('cropRotAngleVal');
    if (slider) slider.value = cropRotationAngle;
    if (numInput) numInput.value = cropRotationAngle;
    if (angleLabel) angleLabel.textContent = `${cropRotationAngle > 0 ? '+' : ''}${cropRotationAngle}°`;

    const cropImg = document.getElementById('cropImgEl');
    if (cropImg) {
        cropImg.style.transition = Math.abs(cropRotationAngle - prevAngle) > 180 ? 'none' : 'transform 0.1s ease-out';
        if (cropRotationAngle === 0) {
            cropImg.style.transform = '';
        } else {
            const rad = Math.abs(cropRotationAngle) * Math.PI / 180;
            const w = cropImg.clientWidth || 1;
            const h = cropImg.clientHeight || 1;
            const rotW = w * Math.abs(Math.cos(rad)) + h * Math.abs(Math.sin(rad));
            const rotH = w * Math.abs(Math.sin(rad)) + h * Math.abs(Math.cos(rad));
            const stage = document.getElementById('editorCropCanvasPane');
            const maxW = stage && stage.clientWidth > 40 ? stage.clientWidth - 24 : rotW;
            const maxH = stage && stage.clientHeight > 40 ? stage.clientHeight - 24 : rotH;
            const fitScale = Math.min(1, maxW / rotW, maxH / rotH);
            cropImg.style.transform = `rotate(${cropRotationAngle}deg)${fitScale < 0.99 ? ` scale(${fitScale.toFixed(4)})` : ''}`;
        }
    }
    scheduleEditorSessionSave('editor', 300);
}

function setCropAnglePreset(deg) {
    if (deg === 0) {
        onCropAngleChange(0);
        return;
    }
    if (cropRotationAngle === 0 || (cropRotationAngle % 90) !== 0) {
        onCropAngleChange(deg);
        return;
    }
    let next = cropRotationAngle + deg;
    while (next > 180) next -= 360;
    while (next < -180) next += 360;
    if (next === -180 && deg > 0) next = 180;
    if (next === 180 && deg < 0) next = -180;
    onCropAngleChange(next);
}

function adjustCropAngleStep(delta) {
    onCropAngleChange(cropRotationAngle + delta);
}

async function applyCropRotation() {
    if (!IMG) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }
    if (cropRotationAngle === 0) {
        showEditorStatus('ℹ️ Rotation angle is 0°. Select an angle from -180° to +180° to apply.', 'info');
        return;
    }
    showEditorProgress(true);
    const rad = cropRotationAngle * Math.PI / 180;
    const sin = Math.abs(Math.sin(rad));
    const cos = Math.abs(Math.cos(rad));
    const newW = Math.round(IMG.width * cos + IMG.height * sin);
    const newH = Math.round(IMG.width * sin + IMG.height * cos);

    const c = getCanvas(newW, newH);
    const ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(newW / 2, newH / 2);
    ctx.rotate(rad);
    ctx.drawImage(IMG, -IMG.width / 2, -IMG.height / 2);

    const appliedAngle = cropRotationAngle;
    cropRotationAngle = 0;
    onCropAngleChange(0);

    const { url } = await canvasToTrackedUrl(c, 'image/png');
    c.width = 1; c.height = 1;
    setEditorResult(url, `Rotated ${appliedAngle}°`);
}

async function cropFlip(dir) {
    if (!IMG) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }
    showEditorProgress(true);
    const c = getCanvas(IMG.width, IMG.height), ctx = c.getContext('2d');
    ctx.save();
    if (dir === 'h') { ctx.translate(IMG.width, 0); ctx.scale(-1, 1); }
    else { ctx.translate(0, IMG.height); ctx.scale(1, -1); }
    ctx.drawImage(IMG, 0, 0);
    ctx.restore();

    const { url } = await canvasToTrackedUrl(c, 'image/png');
    c.width = 1; c.height = 1;
    setEditorResult(url, dir === 'h' ? 'Flipped Horizontal' : 'Flipped Vertical');
}

async function cropRotate(deg) {
    if (!IMG) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }
    showEditorProgress(true);
    let ang = ((deg % 360) + 360) % 360;
    const sw = ang === 90 || ang === 270;
    const c = getCanvas(sw ? IMG.height : IMG.width, sw ? IMG.width : IMG.height), ctx = c.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(ang * Math.PI / 180);
    ctx.drawImage(IMG, -IMG.width / 2, -IMG.height / 2);

    cropRotationAngle = 0;
    onCropAngleChange(0);

    const { url } = await canvasToTrackedUrl(c, 'image/png');
    c.width = 1; c.height = 1;
    setEditorResult(url, `Rotated ${deg > 0 ? '+' : ''}${deg}°`);
}

// ═══ 7. BRIGHTNESS, CONTRAST, SATURATION, HUE & PRO RGB COLOR BALANCE ═══
let activeColorTone = 'midtones';
let rgbBalance = {
    shadows: { r: 0, g: 0, b: 0 },
    midtones: { r: 0, g: 0, b: 0 },
    highlights: { r: 0, g: 0, b: 0 },
    preserveLuminosity: true
};
let rgbPreviewCache = { img: null, src: '', w: 0, h: 0, canvas: null };

function formatSignedRgbVal(val) {
    const n = parseInt(val, 10) || 0;
    return n > 0 ? `+${n}` : `${n}`;
}

function hasActiveRgbBalance() {
    const t = ['shadows', 'midtones', 'highlights'];
    for (let i = 0; i < t.length; i++) {
        const z = rgbBalance[t[i]];
        if (z.r !== 0 || z.g !== 0 || z.b !== 0) return true;
    }
    return false;
}

function setColorBalanceTone(tone, btn) {
    activeColorTone = (tone === 'shadows' || tone === 'highlights') ? tone : 'midtones';
    document.querySelectorAll('#rgbToneTabs .sm-tab').forEach(b => b.classList.remove('active'));
    if (btn) {
        btn.classList.add('active');
    } else {
        const targetBtn = document.querySelector(`#rgbToneTabs .sm-tab[data-tone="${activeColorTone}"]`);
        if (targetBtn) targetBtn.classList.add('active');
    }

    const current = rgbBalance[activeColorTone];
    const rSlider = document.getElementById('rgbRSlider');
    const gSlider = document.getElementById('rgbGSlider');
    const bSlider = document.getElementById('rgbBSlider');
    const rVal = document.getElementById('rgbRVal');
    const gVal = document.getElementById('rgbGVal');
    const bVal = document.getElementById('rgbBVal');

    if (rSlider) rSlider.value = current.r;
    if (gSlider) gSlider.value = current.g;
    if (bSlider) bSlider.value = current.b;
    if (rVal) rVal.textContent = formatSignedRgbVal(current.r);
    if (gVal) gVal.textContent = formatSignedRgbVal(current.g);
    if (bVal) bVal.textContent = formatSignedRgbVal(current.b);
}

function onRgbBalanceInput() {
    const rSlider = document.getElementById('rgbRSlider');
    const gSlider = document.getElementById('rgbGSlider');
    const bSlider = document.getElementById('rgbBSlider');
    const lumChk = document.getElementById('rgbPreserveLum');

    const r = parseInt(rSlider?.value, 10) || 0;
    const g = parseInt(gSlider?.value, 10) || 0;
    const b = parseInt(bSlider?.value, 10) || 0;

    rgbBalance[activeColorTone] = { r, g, b };
    if (lumChk) rgbBalance.preserveLuminosity = !!lumChk.checked;

    const rVal = document.getElementById('rgbRVal');
    const gVal = document.getElementById('rgbGVal');
    const bVal = document.getElementById('rgbBVal');
    if (rVal) rVal.textContent = formatSignedRgbVal(r);
    if (gVal) gVal.textContent = formatSignedRgbVal(g);
    if (bVal) bVal.textContent = formatSignedRgbVal(b);

    liveBrightness();
    scheduleEditorSessionSave('editor', 350);
}

function applyColorBalanceToImageData(imageData, settings) {
    const data = imageData.data;
    const sh = settings.shadows;
    const md = settings.midtones;
    const hi = settings.highlights;
    const preserveLum = !!settings.preserveLuminosity;
    const scaleFactor = 0.0045;

    for (let i = 0; i < data.length; i += 4) {
        const origR = data[i] / 255;
        const origG = data[i + 1] / 255;
        const origB = data[i + 2] / 255;

        const lum = 0.299 * origR + 0.587 * origG + 0.114 * origB;

        // Smooth Photoshop-style tonal weights (Shadows, Midtones, Highlights)
        const wShadows = lum < 0.65 ? (1 - lum / 0.65) : 0;
        const wHighlights = lum > 0.35 ? ((lum - 0.35) / 0.65) : 0;
        const wMidtones = 4 * lum * (1 - lum);

        let r = origR + (sh.r * wShadows + md.r * wMidtones + hi.r * wHighlights) * scaleFactor;
        let g = origG + (sh.g * wShadows + md.g * wMidtones + hi.g * wHighlights) * scaleFactor;
        let b = origB + (sh.b * wShadows + md.b * wMidtones + hi.b * wHighlights) * scaleFactor;

        if (preserveLum) {
            const clampedR = r < 0 ? 0 : (r > 1 ? 1 : r);
            const clampedG = g < 0 ? 0 : (g > 1 ? 1 : g);
            const clampedB = b < 0 ? 0 : (b > 1 ? 1 : b);
            const lNew = 0.299 * clampedR + 0.587 * clampedG + 0.114 * clampedB;
            if (lNew > 0.0001) {
                const ratio = lum / lNew;
                r = clampedR * ratio;
                g = clampedG * ratio;
                b = clampedB * ratio;
            }
        }

        data[i] = r <= 0 ? 0 : (r >= 1 ? 255 : Math.round(r * 255));
        data[i + 1] = g <= 0 ? 0 : (g >= 1 ? 255 : Math.round(g * 255));
        data[i + 2] = b <= 0 ? 0 : (b >= 1 ? 255 : Math.round(b * 255));
    }
    return imageData;
}

function getRgbPreviewCanvas(srcImg) {
    const srcKey = srcImg.src || '';
    if (rgbPreviewCache.img === srcImg && rgbPreviewCache.src === srcKey && rgbPreviewCache.canvas) {
        return rgbPreviewCache.canvas;
    }
    const maxDim = 900;
    const natW = srcImg.naturalWidth || srcImg.width || 1;
    const natH = srcImg.naturalHeight || srcImg.height || 1;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const pw = Math.max(1, Math.round(natW * scale));
    const ph = Math.max(1, Math.round(natH * scale));
    const c = document.createElement('canvas');
    c.width = pw;
    c.height = ph;
    rgbPreviewCache = { img: srcImg, src: srcKey, w: pw, h: ph, canvas: c };
    return c;
}

function liveBrightness() {
    if (!IMG) return;
    scheduleEditorSessionSave('editor', 350);
    const br = document.getElementById('brSlider').value;
    const ct = document.getElementById('ctSlider').value;
    const sat = document.getElementById('satSlider').value;
    const hue = document.getElementById('hueSlider').value;
    const filterStr = `brightness(${br}%) contrast(${ct}%) saturate(${sat}%) hue-rotate(${hue}deg)`;

    if (!hasActiveRgbBalance()) {
        const livePreviewImg = document.getElementById('livePreviewImg');
        if (livePreviewImg && livePreviewImg.src !== IMG.src) {
            livePreviewImg.src = IMG.src;
        }
        cssLivePreview(filterStr);
        return;
    }

    const snap = IMG;
    canvasLivePreview(() => {
        const c = getRgbPreviewCanvas(snap);
        const ctx = c.getContext('2d', { willReadFrequently: true });
        ctx.clearRect(0, 0, c.width, c.height);
        ctx.filter = filterStr;
        ctx.drawImage(snap, 0, 0, c.width, c.height);
        ctx.filter = 'none';
        const imgData = ctx.getImageData(0, 0, c.width, c.height);
        applyColorBalanceToImageData(imgData, rgbBalance);
        ctx.putImageData(imgData, 0, 0);
        return c.toDataURL('image/jpeg', 0.9);
    }, 35);
}

function resetBrightness() {
    const brSlider = document.getElementById('brSlider');
    const ctSlider = document.getElementById('ctSlider');
    const satSlider = document.getElementById('satSlider');
    const hueSlider = document.getElementById('hueSlider');
    if (brSlider) brSlider.value = 100;
    if (ctSlider) ctSlider.value = 100;
    if (satSlider) satSlider.value = 100;
    if (hueSlider) hueSlider.value = 0;

    const brv = document.getElementById('brv');
    const ctv = document.getElementById('ctv');
    const satv = document.getElementById('satv');
    const huev = document.getElementById('huev');
    if (brv) brv.textContent = '100';
    if (ctv) ctv.textContent = '100';
    if (satv) satv.textContent = '100';
    if (huev) huev.textContent = '0';

    rgbBalance = {
        shadows: { r: 0, g: 0, b: 0 },
        midtones: { r: 0, g: 0, b: 0 },
        highlights: { r: 0, g: 0, b: 0 },
        preserveLuminosity: true
    };
    const lumChk = document.getElementById('rgbPreserveLum');
    if (lumChk) lumChk.checked = true;
    setColorBalanceTone('midtones');

    const livePreviewImg = document.getElementById('livePreviewImg');
    if (livePreviewImg) {
        livePreviewImg.style.filter = 'none';
        if (IMG && livePreviewImg.src !== IMG.src) {
            livePreviewImg.src = IMG.src;
        }
    }
}

function doBrightness() {
    if (!IMG) { showEditorStatus('⚠️ Upload or import an image first.', 'err'); return; }
    clearTimeout(liveTimer);
    showEditorProgress(true);
    const br = document.getElementById('brSlider').value;
    const ct = document.getElementById('ctSlider').value;
    const sat = document.getElementById('satSlider').value;
    const hue = document.getElementById('hueSlider').value;
    const natW = IMG.naturalWidth || IMG.width;
    const natH = IMG.naturalHeight || IMG.height;
    const c = getCanvas(natW, natH);
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.filter = `brightness(${br}%) contrast(${ct}%) saturate(${sat}%) hue-rotate(${hue}deg)`;
    ctx.drawImage(IMG, 0, 0, natW, natH);
    ctx.filter = 'none';
    if (hasActiveRgbBalance()) {
        const imgData = ctx.getImageData(0, 0, natW, natH);
        applyColorBalanceToImageData(imgData, rgbBalance);
        ctx.putImageData(imgData, 0, 0);
    }
    const outUrl = c.toDataURL('image/jpeg', 0.97);
    setEditorResult(outUrl, 'Color adjustments applied');
    resetBrightness();
}

// ═══ 9. METADATA VIEWER ═══
function showMetadata() {
    if (!IMG) return;
    const metaTable = document.getElementById('metaTable');
    if (!metaTable) return;
    let estBytes = 0;
    if (!RESULT && IMG_FILE && IMG_FILE.size) {
        estBytes = IMG_FILE.size;
    } else if (IMG.src && IMG.src.startsWith('data:')) {
        estBytes = Math.round(((IMG.src.split(',')[1] || '').length * 3) / 4);
    } else if (IMG_FILE && IMG_FILE.size) {
        estBytes = IMG_FILE.size;
    }
    const rows = [
        ['📄 Name / Label', FNAME || 'image'],
        ['🎨 Format', IMG_FILE ? IMG_FILE.type : 'image/png'],
        ['📐 Dimensions', `${IMG.width} × ${IMG.height} px`],
        ['💾 Estimated Size', estBytes > 0 ? `${(estBytes / 1024).toFixed(2)} KB` : '—'],
        ['📊 Aspect Ratio', (() => {
            const g = (a, b) => b ? g(b, a % b) : a;
            const d = g(IMG.width, IMG.height);
            return `${IMG.width / d} : ${IMG.height / d}`;
        })()],
        ['🕐 Timestamp', new Date().toLocaleString()]
    ];
    metaTable.innerHTML = '<table>' + rows.map(r => `<tr><td class="exif-key">${r[0]}</td><td class="exif-val">${r[1]}</td></tr>`).join('') + '</table>';
    metaTable.style.display = 'block';
}

// ═══ 11. IMAGE TO PDF (ENHANCED WORKSPACE & COMPILER) ═══
let img2pdfFiles = [];
let i2pDragSrc = null;
let i2pActiveIdx = 0;

function rotateImg2PdfPage(i, angleDelta) {
    if (i < 0 || i >= img2pdfFiles.length) return;
    const item = img2pdfFiles[i];
    item.rotation = ((item.rotation || 0) + angleDelta + 360) % 360;
    renderImg2PdfList();
    selectImg2PdfActive(i);
    showEditorStatus(`🔄 Image ${i + 1} rotated to ${item.rotation}°`, 'info');
    scheduleEditorSessionSave('img2pdf', 200);
}
window.rotateImg2PdfPage = rotateImg2PdfPage;

function rotateAllImg2PdfPages(angle, isReset = false) {
    if (!img2pdfFiles.length) return;
    img2pdfFiles.forEach(item => {
        if (isReset) {
            item.rotation = 0;
        } else {
            item.rotation = ((item.rotation || 0) + angle + 360) % 360;
        }
    });
    renderImg2PdfList();
    selectImg2PdfActive(i2pActiveIdx);
    showEditorStatus(isReset ? '↺ Reset rotation for all images to 0°' : `🔄 Rotated all images by ${angle}°`, 'info');
    scheduleEditorSessionSave('img2pdf', 200);
}
window.rotateAllImg2PdfPages = rotateAllImg2PdfPages;

function createImg2PdfThumbnail(file) {
    return new Promise((resolve) => {
        const tempUrl = URL.createObjectURL(file);
        const img = new Image();
        img.onload = () => {
            const maxDim = 350;
            const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(img.width * scale));
            canvas.height = Math.max(1, Math.round(img.height * scale));
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
            const thumbUrl = canvas.toDataURL('image/jpeg', 0.80);
            URL.revokeObjectURL(tempUrl);
            resolve({
                thumbUrl,
                width: img.width,
                height: img.height
            });
        };
        img.onerror = () => {
            URL.revokeObjectURL(tempUrl);
            resolve(null);
        };
        img.src = tempUrl;
    });
}

async function addFilesToImg2Pdf(files) {
    const validFiles = files.filter(f => f.type.startsWith('image/') || f.name.match(/\.(jpe?g|png|webp|bmp|svg|avif|tiff?)$/i));
    if (!validFiles.length) return;
    showEditorStatus('⏳ Processing image thumbnails…', 'info');
    let added = 0;
    for (const f of validFiles) {
        const res = await createImg2PdfThumbnail(f);
        if (res) {
            img2pdfFiles.push({
                id: 'i2p_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
                file: f,
                thumbUrl: res.thumbUrl,
                previewUrl: null,
                width: res.width,
                height: res.height,
                name: f.name,
                rotation: 0
            });
            added++;
        }
    }
    if (added > 0) {
        i2pActiveIdx = img2pdfFiles.length - 1;
        renderImg2PdfList();
        showEditorStatus(`✅ Added ${added} image(s) to sequence.`, 'ok');
        scheduleEditorSessionSave('img2pdf', 200);
    }
}

function loadImg2Pdf(input) {
    const files = Array.from(input.files || []);
    if (!files.length) return;
    addFilesToImg2Pdf(files);
    input.value = '';
}

function handleImg2PdfDrop(e) {
    const files = Array.from(e.dataTransfer.files || []);
    if (!files.length) return;
    addFilesToImg2Pdf(files);
}

function renderImg2PdfList() {
    const list = document.getElementById('img2pdfList');
    const filmstrip = document.getElementById('i2pFilmstrip');
    const dropZone = document.getElementById('i2pDropZone');
    const contentContainer = document.getElementById('i2pContentContainer');
    const activePreview = document.getElementById('i2pActivePreview');
    const activeBadge = document.getElementById('i2pActiveBadge');
    const countLabel = document.getElementById('i2pCountLabel');
    const clearBtn = document.getElementById('i2pClearBtn');
    const dragHint = document.getElementById('i2pDragHint');
    const runBtn = document.getElementById('i2pRunBtn');
    if (!list) return;

    list.innerHTML = '';
    const n = img2pdfFiles.length;
    if (n === 0) {
        if (dropZone) dropZone.style.display = 'flex';
        if (contentContainer) contentContainer.style.display = 'none';
        if (filmstrip) filmstrip.style.display = 'none';
        if (countLabel) countLabel.textContent = '📄 No images uploaded yet';
        if (clearBtn) clearBtn.style.display = 'none';
        if (dragHint) dragHint.style.display = 'none';
        if (runBtn) runBtn.disabled = true;
        updatePdfWorkspaceInfoBar('img2pdf');
        return;
    } else {
        if (dropZone) dropZone.style.display = 'none';
        if (contentContainer) contentContainer.style.display = 'flex';
        if (filmstrip) filmstrip.style.display = 'block';
        if (countLabel) countLabel.textContent = `📄 ${n} image${n !== 1 ? 's' : ''} in sequence`;
        if (clearBtn) clearBtn.style.display = '';
        if (dragHint) dragHint.style.display = n > 1 ? '' : 'none';
        if (runBtn) runBtn.disabled = false;
    }

    if (i2pActiveIdx >= n) i2pActiveIdx = Math.max(0, n - 1);
    const activeItem = img2pdfFiles[i2pActiveIdx];
    if (activePreview && activeItem) {
        if (!activeItem.previewUrl) activeItem.previewUrl = URL.createObjectURL(activeItem.file);
        activePreview.src = activeItem.previewUrl;
    }
    if (activeBadge && activeItem) {
        activeBadge.textContent = `Page ${i2pActiveIdx + 1} of ${n} • ${activeItem.name}`;
    }

    img2pdfFiles.forEach((item, i) => {
        const card = document.createElement('div');
        const isActive = i === i2pActiveIdx;
        const rot = item.rotation || 0;
        card.className = 'page-item-card' + (isActive ? ' active-page-card' : '');
        card.draggable = true;
        if (isActive) {
            card.style.outline = '2px solid var(--primary-accent)';
            card.style.background = '#f0f7ff';
        }
        card.innerHTML = `
            <div class="page-item-thumb-wrap" onclick="selectImg2PdfActive(${i})">
                <img src="${item.thumbUrl}" alt="Page ${i + 1}" class="page-item-thumb" style="transform: rotate(${rot}deg); transition: transform 0.2s ease;">
                <span class="page-item-badge">#${i + 1}${rot ? ' (' + rot + '°)' : ''}</span>
            </div>
            <div class="page-item-details">
                <div class="page-item-name" title="${item.name}" onclick="selectImg2PdfActive(${i})">${item.name}</div>
                <div class="page-item-controls">
                    <button class="page-item-btn" title="Rotate 90° Left" onclick="event.stopPropagation(); rotateImg2PdfPage(${i}, -90)">⟲</button>
                    <button class="page-item-btn" title="Rotate 90° Right" onclick="event.stopPropagation(); rotateImg2PdfPage(${i}, 90)">⟳</button>
                    <button class="page-item-btn" title="Flip 180°" onclick="event.stopPropagation(); rotateImg2PdfPage(${i}, 180)">180°</button>
                    <button class="page-item-btn remove" title="Remove Page" onclick="event.stopPropagation(); removeImg2Pdf(${i})">✕</button>
                </div>
            </div>`;

        card.addEventListener('dragstart', e => {
            i2pDragSrc = i;
            e.dataTransfer.effectAllowed = 'move';
            card.classList.add('dragging');
        });
        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            document.querySelectorAll('#img2pdfList .page-item-card').forEach(c => c.classList.remove('drag-over'));
        });
        card.addEventListener('dragover', e => {
            e.preventDefault();
            card.classList.add('drag-over');
        });
        card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
        card.addEventListener('drop', e => {
            e.preventDefault();
            card.classList.remove('drag-over');
            if (i2pDragSrc === null || i2pDragSrc === i) return;
            const moved = img2pdfFiles.splice(i2pDragSrc, 1)[0];
            img2pdfFiles.splice(i, 0, moved);
            i2pActiveIdx = i;
            i2pDragSrc = null;
            renderImg2PdfList();
            scheduleEditorSessionSave('img2pdf', 200);
        });
        list.appendChild(card);
    });
    selectImg2PdfActive(i2pActiveIdx);
}

function selectImg2PdfActive(idx) {
    if (idx < 0 || idx >= img2pdfFiles.length) return;
    i2pActiveIdx = idx;

    const cards = document.querySelectorAll('#img2pdfList .page-item-card');
    cards.forEach((card, i) => {
        if (i === idx) {
            card.classList.add('active-page-card');
            card.style.outline = '2px solid var(--primary-accent)';
            card.style.background = '#f0f7ff';
        } else {
            card.classList.remove('active-page-card');
            card.style.outline = '';
            card.style.background = '';
        }
    });

    const activePreview = document.getElementById('i2pActivePreview');
    const activeBadge = document.getElementById('i2pActiveBadge');
    const item = img2pdfFiles[idx];
    const rot = item ? (item.rotation || 0) : 0;

    if (activePreview && item) {
        if (!item.previewUrl) item.previewUrl = URL.createObjectURL(item.file);
        activePreview.src = item.previewUrl;
        activePreview.style.transform = `rotate(${rot}deg)`;
        activePreview.style.transition = 'transform 0.2s ease';
    }
    if (activeBadge && item) {
        activeBadge.textContent = `Page ${idx + 1} of ${img2pdfFiles.length} • ${item.name}${rot ? ' (' + rot + '°)' : ''}`;
    }
    updatePdfWorkspaceInfoBar('img2pdf');
}
window.selectImg2PdfActive = selectImg2PdfActive;

function moveImg2Pdf(idx, dir) {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= img2pdfFiles.length) return;
    const item = img2pdfFiles.splice(idx, 1)[0];
    img2pdfFiles.splice(targetIdx, 0, item);
    i2pActiveIdx = targetIdx;
    renderImg2PdfList();
    scheduleEditorSessionSave('img2pdf', 200);
}

function removeImg2Pdf(i) {
    if (i < 0 || i >= img2pdfFiles.length) return;
    const item = img2pdfFiles[i];
    if (item && item.previewUrl) URL.revokeObjectURL(item.previewUrl);
    img2pdfFiles.splice(i, 1);
    if (i < i2pActiveIdx) {
        i2pActiveIdx--;
    } else if (i2pActiveIdx >= img2pdfFiles.length) {
        i2pActiveIdx = Math.max(0, img2pdfFiles.length - 1);
    }
    if (img2pdfFiles.length === 0) {
        const fileInput = document.getElementById('i2pFileInput');
        if (fileInput) fileInput.value = '';
        const activePreview = document.getElementById('i2pActivePreview');
        if (activePreview) activePreview.removeAttribute('src');
        const statsEl = document.getElementById('i2pStats');
        if (statsEl) statsEl.style.display = 'none';
    }
    renderImg2PdfList();
    if (img2pdfFiles.length) {
        scheduleEditorSessionSave('img2pdf', 200);
    } else if (window.ImagePDFEditorDB && typeof window.ImagePDFEditorDB.deleteEditorData === 'function') {
        window.ImagePDFEditorDB.deleteEditorData(EDITOR_SESSION_KEYS.img2pdf);
    }
}

function clearImg2Pdf() {
    img2pdfFiles.forEach(item => { if (item.previewUrl) URL.revokeObjectURL(item.previewUrl); });
    img2pdfFiles = [];
    i2pActiveIdx = 0;
    const fileInput = document.getElementById('i2pFileInput');
    if (fileInput) fileInput.value = '';
    const activePreview = document.getElementById('i2pActivePreview');
    if (activePreview) activePreview.removeAttribute('src');
    const statsEl = document.getElementById('i2pStats');
    if (statsEl) statsEl.style.display = 'none';
    renderImg2PdfList();
    if (window.ImagePDFEditorDB && typeof window.ImagePDFEditorDB.deleteEditorData === 'function') {
        window.ImagePDFEditorDB.deleteEditorData(EDITOR_SESSION_KEYS.img2pdf);
    }
    showEditorStatus('Cleared image sequence.', 'info');
}

async function runImg2Pdf() {
    if (!img2pdfFiles.length) { showEditorStatus('⚠️ Add images first.', 'err'); return; }
    const runBtn = document.getElementById('i2pRunBtn');
    const pWrap = document.getElementById('i2pProgressWrap');
    const pBar = document.getElementById('i2pProgressBar');
    const statsEl = document.getElementById('i2pStats');

    if (runBtn) runBtn.disabled = true;
    if (pWrap) pWrap.classList.add('show');
    if (pBar) pBar.style.width = '0%';
    if (statsEl) statsEl.style.display = 'none';

    ensurePdfLibs(async (libErr) => {
        if (libErr) {
            showEditorStatus('❌ ' + libErr.message, 'err');
            if (runBtn) runBtn.disabled = false;
            if (pWrap) pWrap.classList.remove('show');
            return;
        }
        try {
            const pageSize = document.getElementById('i2pPageSize').value;
            const orient = document.getElementById('i2pOrientation').value;
            const baseQuality = parseFloat(document.getElementById('i2pQuality').value);
            const margin = parseFloat(document.getElementById('i2pMargin').value) || 0;
            const showPageNum = document.getElementById('i2pPageNum').value === 'yes';
            const targetVal = parseFloat(document.getElementById('i2pTargetVal').value);
            const targetUnit = document.getElementById('i2pTargetUnit').value;
            const targetKB = targetVal > 0 ? (targetUnit === 'MB' ? targetVal * 1024 : targetVal) : 0;
            const isDoc = document.getElementById('i2pDocProtection')?.checked !== false;

            if (pBar) pBar.style.width = '10%';
            showEditorStatus('⏳ Loading and preparing pristine images…', 'info');

            // Load pristine images
            const pages = [];
            for (let i = 0; i < img2pdfFiles.length; i++) {
                const item = img2pdfFiles[i];
                const tempUrl = URL.createObjectURL(item.file);
                const imgEl = await new Promise((res, rej) => {
                    const im = new Image();
                    im.onload = () => res(im);
                    im.onerror = rej;
                    im.src = tempUrl;
                });
                pages.push({
                    type: 'image',
                    imgElement: imgEl,
                    rotation: (item.rotation || 0) % 360,
                    sourceName: item.name,
                    origBytes: item.file.size,
                    _tempUrl: tempUrl
                });
                if (pBar) pBar.style.width = `${10 + Math.round((i / img2pdfFiles.length) * 20)}%`;
            }

            let result;
            if (window.SmartOptimizationEngine) {
                result = await window.SmartOptimizationEngine.optimizePdfSequence(pages, {
                    pageSize,
                    orientation: orient,
                    margin,
                    baseQuality,
                    showPageNum,
                    targetKB,
                    baseDpi: 150,
                    isCompress: true,
                    isDocument: isDoc
                }, (prog) => {
                    if (pBar) pBar.style.width = `${30 + Math.round((prog.percent || 0) * 0.7)}%`;
                    if (prog.status) showEditorStatus(`📄 ${prog.status}`, 'info');
                });
            } else {
                throw new Error('Optimization Engine not loaded');
            }

            // Clean up temporary image URLs
            pages.forEach(p => {
                if (p._tempUrl) URL.revokeObjectURL(p._tempUrl);
                if (p.imgElement) p.imgElement.src = '';
            });

            if (pBar) pBar.style.width = '100%';
            const blob = new Blob([result.buffer], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const defaultBase = 'smartvle_compiled_documents';
            const sizeKB = result.actualKB || (blob.size / 1024);
            const sizeStr = sizeKB >= 1024 ? `${(sizeKB / 1024).toFixed(2)} MB` : `${sizeKB.toFixed(0)} KB`;
            const dimStr = `${img2pdfFiles.length} Page${img2pdfFiles.length !== 1 ? 's' : ''}`;

            const triggerFn = window.triggerDownloadWithFilenameModal || (typeof triggerDownloadWithFilenameModal === 'function' ? triggerDownloadWithFilenameModal : null);
            if (triggerFn) {
                triggerFn(url, defaultBase, 'pdf', dimStr, sizeStr, blob);
            } else {
                const chosenName = await promptEditorDialog('Save Compiled PDF', 'Enter file name for compiled PDF:', defaultBase, false);
                if (chosenName === null) { URL.revokeObjectURL(url); return; }
                const cleanName = chosenName.trim() ? chosenName.trim().replace(/\.pdf$/i, '') : defaultBase;
                const a = document.createElement('a');
                a.href = url;
                a.download = `${cleanName}.pdf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 5000);
            }

            if (statsEl) {
                statsEl.style.display = 'block';
                const statusColor = result.targetReached ? '#10b981' : (result.bestSafeResult ? '#d97706' : '#2563eb');
                statsEl.innerHTML = `✅ <strong>PDF created!</strong> ${img2pdfFiles.length} pages | <strong>${sizeKB >= 1024 ? (sizeKB / 1024).toFixed(2) + ' MB' : sizeKB.toFixed(0) + ' KB'}</strong> | <span style="color:${statusColor}; font-weight:700;">${result.statusMessage}</span>`;
            }
            showEditorStatus(`✅ ${result.statusMessage}. Choose filename to download PDF.`, 'ok');
        } catch (err) {
            showEditorStatus('❌ Error: ' + err.message, 'err');
            console.error(err);
        }
        if (runBtn) runBtn.disabled = false;
        setTimeout(() => { if (pWrap) pWrap.classList.remove('show'); }, 800);
    });
}

// ═══ 18. PDF COMPRESS & OPTIMIZER (UNIFIED MULTI-FILE SEQUENCE) ═══
let pdfOptPages = []; // Array of { id, type: 'pdf'|'image', sourceName, origBytes, thumbUrl, pdfDoc, pdfPageNum, totalPagesInDoc, imgElement, rotation }
let pdfOptDragSrc = null;
let pdfOptActiveIdx = 0;
let PDF_MODE = 'compress';
let PDF_RESULT = null;
let PDF_TOTAL_ORIG_BYTES = 0;

function rotatePdfOptPage(i, angleDelta) {
    if (i < 0 || i >= pdfOptPages.length) return;
    const item = pdfOptPages[i];
    item.rotation = ((item.rotation || 0) + angleDelta + 360) % 360;
    renderPdfOptPages();
    selectPdfOptActive(i);
    showEditorStatus(`🔄 Page ${i + 1} rotated to ${item.rotation}°`, 'info');
    scheduleEditorSessionSave('pdfopt', 200);
}
window.rotatePdfOptPage = rotatePdfOptPage;

function rotateAllPdfOptPages(angle, isReset = false) {
    if (!pdfOptPages.length) return;
    pdfOptPages.forEach(item => {
        if (isReset) {
            item.rotation = 0;
        } else {
            item.rotation = ((item.rotation || 0) + angle + 360) % 360;
        }
    });
    renderPdfOptPages();
    selectPdfOptActive(pdfOptActiveIdx);
    showEditorStatus(isReset ? '↺ Reset rotation for all pages to 0°' : `🔄 Rotated all pages by ${angle}°`, 'info');
    scheduleEditorSessionSave('pdfopt', 200);
}
window.rotateAllPdfOptPages = rotateAllPdfOptPages;

function ensurePdfLibs(cb) {
    if (window.pdfjsLib && window.jspdf && window.jspdf.jsPDF) {
        if (window.pdfjsLib.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
        }
        cb(null);
        return;
    }
    showEditorStatus('⏳ Loading PDF processing libraries…', 'info');
    if (window.SmartVleLibs && typeof window.SmartVleLibs.loadPdfLibs === 'function') {
        window.SmartVleLibs.loadPdfLibs().then(() => cb(null)).catch((err) => {
            cb(err instanceof Error ? err : new Error('Failed to load PDF libraries. Please retry.'));
        });
        return;
    }
    const loadScript = (src) => new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('Failed to load PDF library from ' + src));
        document.head.appendChild(s);
    });
    Promise.all([
        window.pdfjsLib ? Promise.resolve() : loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js'),
        (window.jspdf && window.jspdf.jsPDF) ? Promise.resolve() : loadScript('https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js')
    ]).then(() => {
        if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
        }
        cb(null);
    }).catch((err) => cb(err));
}

function setPdfMode(mode, btn) {
    PDF_MODE = mode;
    document.querySelectorAll('#pdfModeTabs .sm-tab').forEach(b => b.classList.remove('active'));
    if (btn) btn.classList.add('active');
    document.getElementById('pdfCompressSettings').style.display = mode === 'compress' ? '' : 'none';
    document.getElementById('pdfIncreaseSettings').style.display = mode === 'increase' ? '' : 'none';
    updatePdfEstimate();
    scheduleEditorSessionSave('pdfopt', 250);
}

async function loadPDF(input) {
    const files = Array.from(input.files || []);
    if (!files.length) return;
    await addFilesToPdfOptimizer(files);
    input.value = '';
}

function loadPDFOptFiles(input) {
    return loadPDF(input);
}

function handlePdfOptDrop(e) {
    const files = Array.from(e.dataTransfer.files || []);
    if (!files.length) return;
    addFilesToPdfOptimizer(files);
}

async function loadPdfDocumentSafe(data, filename, onStatus) {
    let attempts = 0;
    try {
        const loadingTask = window.pdfjsLib.getDocument({
            data: data,
            onPassword: (updatePassword, reason) => {
                attempts++;
                if (attempts > 3) {
                    if (onStatus) onStatus(`🔒 Password limit exceeded for ${filename}`, 'err');
                    updatePassword(new Error('Password attempts exceeded'));
                    return;
                }
                const titleText = reason === 1 ? 'Password Protected PDF' : 'Incorrect PDF Password';
                const subText = reason === 1
                    ? `Enter the password for "${filename}":`
                    : `Incorrect password for "${filename}". Please retry:`;
                promptEditorDialog(titleText, subText, '', true).then((pwd) => {
                    if (pwd !== null && pwd !== '') {
                        updatePassword(pwd);
                    } else {
                        updatePassword(new Error('Password entry cancelled'));
                    }
                });
            }
        });
        return await loadingTask.promise;
    } catch (err) {
        if (err.name === 'PasswordException' || (err.message && err.message.toLowerCase().includes('password'))) {
            throw new Error(`Password protected or password incorrect for "${filename}".`);
        }
        throw err;
    }
}

async function addFilesToPdfOptimizer(files) {
    const runBtn = document.getElementById('pdfRunBtn');
    if (runBtn) runBtn.disabled = true;
    showEditorStatus('⏳ Reading & generating page thumbnails…', 'info');
    showEditorProgress(true);

    ensurePdfLibs(async (libErr) => {
        if (libErr) {
            showEditorStatus('❌ ' + libErr.message, 'err');
            if (runBtn) runBtn.disabled = pdfOptPages.length === 0;
            finishEditorProgress();
            return;
        }
        const errors = [];
        let addedCount = 0;
        try {
            for (const file of files) {
                try {
                    if (file.type === 'application/pdf' || file.name.match(/\.pdf$/i)) {
                        const rawBuf = await file.arrayBuffer();
                        const rawBytesCopy = new Uint8Array(rawBuf).slice(0);
                        const sourceKey = 'pdfsrc_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6);
                        const pdfDoc = await loadPdfDocumentSafe(rawBytesCopy.slice(0).buffer, file.name, (msg, type) => showEditorStatus(msg, type));
                        if (!pdfDoc) continue;
                        _pdfOptSourceBlobs.set(sourceKey, {
                            name: file.name,
                            blob: new Blob([rawBytesCopy], { type: 'application/pdf' })
                        });
                        const numPages = pdfDoc.numPages;
                        const bytesPerPage = Math.round(file.size / numPages);

                        for (let p = 1; p <= numPages; p++) {
                            const page = await pdfDoc.getPage(p);
                            const vp1 = page.getViewport({ scale: 1.0 });
                            const vp = page.getViewport({ scale: 0.22 });
                            const canvas = document.createElement('canvas');
                            canvas.width = vp.width;
                            canvas.height = vp.height;
                            const ctx = canvas.getContext('2d');
                            ctx.fillStyle = '#ffffff';
                            ctx.fillRect(0, 0, canvas.width, canvas.height);
                            await page.render({ canvasContext: ctx, viewport: vp }).promise;
                            const thumbUrl = canvas.toDataURL('image/jpeg', 0.85);

                            pdfOptPages.push({
                                id: 'pdf_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
                                type: 'pdf',
                                sourceKey: sourceKey,
                                sourceName: file.name,
                                origBytes: bytesPerPage,
                                width: Math.round(vp1.width),
                                height: Math.round(vp1.height),
                                thumbUrl: thumbUrl,
                                pdfDoc: pdfDoc,
                                pdfPageNum: p,
                                totalPagesInDoc: numPages,
                                rotation: 0
                            });
                            addedCount++;
                        }
                    } else if (file.type.startsWith('image/') || file.name.match(/\.(jpe?g|png|webp|bmp|svg|avif|tiff?)$/i)) {
                        const rawObjUrl = trackEditorObjectUrl(URL.createObjectURL(file));
                        const rawImg = await new Promise((res, rej) => {
                            const im = new Image();
                            im.onload = () => res(im);
                            im.onerror = rej;
                            im.src = rawObjUrl;
                        });
                        const norm = await normalizeEditorUploadedImage(rawImg, file, rawObjUrl);
                        const img = norm.img;

                        const maxDim = 180;
                        const scale = Math.min(maxDim / img.width, maxDim / img.height, 1);
                        const c = document.createElement('canvas');
                        c.width = Math.max(1, Math.round(img.width * scale));
                        c.height = Math.max(1, Math.round(img.height * scale));
                        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                        const thumbUrl = c.toDataURL('image/jpeg', 0.85);
                        c.width = 1; c.height = 1;

                        pdfOptPages.push({
                            id: 'img_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6),
                            type: 'image',
                            sourceName: file.name,
                            origBytes: file.size,
                            width: img.naturalWidth || img.width || 0,
                            height: img.naturalHeight || img.height || 0,
                            thumbUrl: thumbUrl,
                            imgElement: img,
                            rotation: 0
                        });
                        addedCount++;
                    }
                } catch (fileErr) {
                    console.warn(`Error adding file "${file.name}":`, fileErr);
                    errors.push(`${file.name}: ${fileErr.message || 'Could not load'}`);
                }
            }
            if (pdfOptPages.length > 0) {
                pdfOptActiveIdx = pdfOptPages.length - 1;
                renderPdfOptPages();
                updatePdfEstimate();
                if (addedCount > 0) scheduleEditorSessionSave('pdfopt', 250);
            }
            if (errors.length > 0) {
                showEditorStatus(`⚠️ ${errors.join(' | ')}`, 'err');
            } else if (addedCount > 0) {
                showEditorStatus(`✅ ${pdfOptPages.length} total pages in sequence ready for optimization.`, 'ok');
            }
        } catch (err) {
            console.error('Error adding files to PDF optimizer:', err);
            showEditorStatus('❌ ' + err.message, 'err');
        } finally {
            finishEditorProgress();
        }
    });
}

function renderPdfOptPages() {
    const list = document.getElementById('pdfOptPagesList');
    const container = document.getElementById('pdfOptPagesContainer');
    const dropZone = document.getElementById('pdfOptDropZone');
    const contentContainer = document.getElementById('pdfOptContentContainer');
    const activeImg = document.getElementById('pdfOptActiveImg');
    const activeBadge = document.getElementById('pdfOptActiveBadge');
    const totalPagesBadge = document.getElementById('pdfOptTotalPages');
    const countLabel = document.getElementById('pdfOptCountLabel');
    const clearBtn = document.getElementById('pdfOptClearBtn');
    const runBtn = document.getElementById('pdfRunBtn');
    const resCard = document.getElementById('pdfResultCard');
    const dlBtn = document.getElementById('pdfDownloadBtn');
    if (!list) return;

    list.innerHTML = '';
    const n = pdfOptPages.length;

    if (n === 0) {
        if (dropZone) dropZone.style.display = 'flex';
        if (contentContainer) contentContainer.style.display = 'none';
        if (container) container.style.display = 'none';
        if (countLabel) countLabel.textContent = '📄 No documents or pages uploaded';
        if (clearBtn) clearBtn.style.display = 'none';
        if (runBtn) runBtn.disabled = true;
        if (resCard) resCard.style.display = 'none';
        if (dlBtn) dlBtn.style.display = 'none';
        const estBar = document.getElementById('pdfEstimateBar');
        if (estBar) estBar.style.display = 'none';
        updatePdfWorkspaceInfoBar('pdfcompress');
        return;
    }

    if (dropZone) dropZone.style.display = 'none';
    if (contentContainer) contentContainer.style.display = 'flex';
    if (container) container.style.display = 'flex';
    if (clearBtn) clearBtn.style.display = '';
    if (runBtn) runBtn.disabled = false;

    // Calculate total original bytes
    PDF_TOTAL_ORIG_BYTES = pdfOptPages.reduce((acc, p) => acc + (p.origBytes || 0), 0);
    const totalKB = PDF_TOTAL_ORIG_BYTES / 1024;
    const totalStr = totalKB >= 1024 ? `${(totalKB / 1024).toFixed(2)} MB` : `${totalKB.toFixed(1)} KB`;

    if (countLabel) {
        countLabel.textContent = `📄 ${n} Page${n !== 1 ? 's' : ''} in Sequence (~${totalStr})`;
    }
    if (totalPagesBadge) {
        totalPagesBadge.textContent = n;
    }

    if (pdfOptActiveIdx >= n) pdfOptActiveIdx = Math.max(0, n - 1);
    const activeItem = pdfOptPages[pdfOptActiveIdx];
    if (activeImg && activeItem) {
        activeImg.src = activeItem.thumbUrl;
    }
    if (activeBadge && activeItem) {
        activeBadge.textContent = `Page ${pdfOptActiveIdx + 1} of ${n} • ${activeItem.sourceName}`;
    }

    pdfOptPages.forEach((item, i) => {
        const card = document.createElement('div');
        const isActive = i === pdfOptActiveIdx;
        const rot = item.rotation || 0;
        card.className = 'page-item-card' + (isActive ? ' active-page-card' : '');
        card.draggable = true;
        if (isActive) {
            card.style.outline = '2px solid var(--primary-accent)';
            card.style.background = '#f0f7ff';
        }

        card.innerHTML = `
            <div class="page-item-thumb-wrap" onclick="selectPdfOptActive(${i})">
                <img src="${item.thumbUrl}" alt="Page ${i + 1}" class="page-item-thumb" style="transform: rotate(${rot}deg); transition: transform 0.2s ease;">
                <span class="page-item-badge">#${i + 1}${rot ? ' (' + rot + '°)' : ''}</span>
            </div>
            <div class="page-item-details">
                <div class="page-item-name" title="${item.sourceName}" onclick="selectPdfOptActive(${i})">${item.sourceName}</div>
                <div class="page-item-controls">
                    <button class="page-item-btn" title="Rotate 90° Left" onclick="event.stopPropagation(); rotatePdfOptPage(${i}, -90)">⟲</button>
                    <button class="page-item-btn" title="Rotate 90° Right" onclick="event.stopPropagation(); rotatePdfOptPage(${i}, 90)">⟳</button>
                    <button class="page-item-btn" title="Flip 180°" onclick="event.stopPropagation(); rotatePdfOptPage(${i}, 180)">180°</button>
                    <button class="page-item-btn remove" title="Remove Page" onclick="event.stopPropagation(); removePdfOptPage(${i})">✕</button>
                </div>
            </div>`;

        card.addEventListener('dragstart', e => {
            pdfOptDragSrc = i;
            e.dataTransfer.effectAllowed = 'move';
            card.classList.add('dragging');
        });
        card.addEventListener('dragend', () => {
            card.classList.remove('dragging');
            document.querySelectorAll('#pdfOptPagesList .page-item-card').forEach(c => c.classList.remove('drag-over'));
        });
        card.addEventListener('dragover', e => {
            e.preventDefault();
            card.classList.add('drag-over');
        });
        card.addEventListener('dragleave', () => card.classList.remove('drag-over'));
        card.addEventListener('drop', e => {
            e.preventDefault();
            card.classList.remove('drag-over');
            if (pdfOptDragSrc === null || pdfOptDragSrc === i) return;
            const moved = pdfOptPages.splice(pdfOptDragSrc, 1)[0];
            pdfOptPages.splice(i, 0, moved);
            pdfOptActiveIdx = i;
            pdfOptDragSrc = null;
            renderPdfOptPages();
            updatePdfEstimate();
            scheduleEditorSessionSave('pdfopt', 200);
        });

        list.appendChild(card);
    });
    selectPdfOptActive(pdfOptActiveIdx);
}

async function selectPdfOptActive(idx) {
    if (idx < 0 || idx >= pdfOptPages.length) return;
    pdfOptActiveIdx = idx;

    const cards = document.querySelectorAll('#pdfOptPagesList .page-item-card');
    cards.forEach((card, i) => {
        if (i === idx) {
            card.classList.add('active-page-card');
            card.style.outline = '2px solid var(--primary-accent)';
            card.style.background = '#f0f7ff';
        } else {
            card.classList.remove('active-page-card');
            card.style.outline = '';
            card.style.background = '';
        }
    });

    const activeBadge = document.getElementById('pdfOptActiveBadge');
    const item = pdfOptPages[idx];

    const rot = item ? (item.rotation || 0) : 0;
    if (activeBadge && item) {
        activeBadge.textContent = `Page ${idx + 1} of ${pdfOptPages.length} • ${item.sourceName}${rot ? ' (' + rot + '°)' : ''}`;
    }

    const activeImg = document.getElementById('pdfOptActiveImg');
    if (activeImg && item) {
        activeImg.style.transform = `rotate(${rot}deg)`;
        activeImg.style.transition = 'transform 0.2s ease';
        if (item.highResUrl) {
            activeImg.src = item.highResUrl;
        } else if (item.type === 'pdf' && item.pdfDoc && item.pdfPageNum) {
            try {
                // Render high resolution (viewport scale 1.5) preview canvas
                const page = await item.pdfDoc.getPage(item.pdfPageNum);
                const viewport = page.getViewport({ scale: 1.5 });
                const canvas = document.createElement('canvas');
                canvas.width = viewport.width;
                canvas.height = viewport.height;
                const ctx = canvas.getContext('2d');
                await page.render({ canvasContext: ctx, viewport: viewport }).promise;
                item.highResUrl = canvas.toDataURL('image/jpeg', 0.90);
                activeImg.src = item.highResUrl;
            } catch (err) {
                console.warn('Failed to render high-res PDF preview:', err);
                activeImg.src = item.thumbUrl;
            }
        } else if (item.type === 'image' && item.imgElement) {
            activeImg.src = item.imgElement.src;
        } else {
            activeImg.src = item.thumbUrl;
        }
    }
    updatePdfWorkspaceInfoBar('pdfcompress');
}
window.selectPdfOptActive = selectPdfOptActive;

function movePdfOptPage(idx, dir) {
    const targetIdx = idx + dir;
    if (targetIdx < 0 || targetIdx >= pdfOptPages.length) return;
    const item = pdfOptPages.splice(idx, 1)[0];
    pdfOptPages.splice(targetIdx, 0, item);
    pdfOptActiveIdx = targetIdx;
    renderPdfOptPages();
    updatePdfEstimate();
    scheduleEditorSessionSave('pdfopt', 200);
}

function removePdfOptPage(i) {
    if (i < 0 || i >= pdfOptPages.length) return;
    pdfOptPages.splice(i, 1);
    if (i < pdfOptActiveIdx) {
        pdfOptActiveIdx--;
    } else if (pdfOptActiveIdx >= pdfOptPages.length) {
        pdfOptActiveIdx = Math.max(0, pdfOptPages.length - 1);
    }
    if (pdfOptPages.length === 0) {
        PDF_TOTAL_ORIG_BYTES = 0;
        PDF_RESULT = null;
        _pdfOptSourceBlobs.clear();
        const fileInput = document.getElementById('pdfFileInput');
        if (fileInput) fileInput.value = '';
        const activeImg = document.getElementById('pdfOptActiveImg');
        if (activeImg) activeImg.removeAttribute('src');
        const resCard = document.getElementById('pdfResultCard');
        if (resCard) resCard.style.display = 'none';
        const dlBtn = document.getElementById('pdfDownloadBtn');
        if (dlBtn) dlBtn.style.display = 'none';
        const estBar = document.getElementById('pdfEstimateBar');
        if (estBar) estBar.style.display = 'none';
    }
    renderPdfOptPages();
    updatePdfEstimate();
    if (pdfOptPages.length) {
        scheduleEditorSessionSave('pdfopt', 200);
    } else {
        if (window.ImagePDFEditorDB && typeof window.ImagePDFEditorDB.deleteEditorData === 'function') {
            window.ImagePDFEditorDB.deleteEditorData(EDITOR_SESSION_KEYS.pdfopt);
        }
    }
}

function clearPdfOptPages() {
    pdfOptPages = [];
    pdfOptActiveIdx = 0;
    PDF_TOTAL_ORIG_BYTES = 0;
    PDF_RESULT = null;
    _pdfOptSourceBlobs.clear();
    const fileInput = document.getElementById('pdfFileInput');
    if (fileInput) fileInput.value = '';
    const activeImg = document.getElementById('pdfOptActiveImg');
    if (activeImg) activeImg.removeAttribute('src');
    const resCard = document.getElementById('pdfResultCard');
    if (resCard) resCard.style.display = 'none';
    const dlBtn = document.getElementById('pdfDownloadBtn');
    if (dlBtn) dlBtn.style.display = 'none';
    const estBar = document.getElementById('pdfEstimateBar');
    if (estBar) estBar.style.display = 'none';
    renderPdfOptPages();
    if (window.ImagePDFEditorDB && typeof window.ImagePDFEditorDB.deleteEditorData === 'function') {
        window.ImagePDFEditorDB.deleteEditorData(EDITOR_SESSION_KEYS.pdfopt);
    }
    showEditorStatus('Cleared PDF sequence.', 'info');
}
const clearPDFOptPages = clearPdfOptPages;
window.clearPDFOptPages = clearPdfOptPages;

function updatePdfEstimate() {
    if (!pdfOptPages.length) return;
    const origKB = PDF_TOTAL_ORIG_BYTES / 1024 || (pdfOptPages.length * 120);
    let est;
    if (PDF_MODE === 'compress') {
        const preset = document.getElementById('pdfQualPreset').value;
        const qual = parseFloat(document.getElementById('pdfJpegQual').value);
        const dpiMap = { screen: 0.20, ebook: 0.38, printer: 0.65, custom: 0.45 };
        est = origKB * (dpiMap[preset] || 0.35) * qual * 1.3;
    } else {
        const dpi = parseInt(document.getElementById('pdfIncDpi').value, 10);
        const qual = parseFloat(document.getElementById('pdfIncJpegQual').value);
        est = origKB * (dpi / 150) * qual * 2.0;
    }
    const estStr = est >= 1024 ? `~${(est / 1024).toFixed(2)} MB` : `~${est.toFixed(0)} KB`;
    const origStr = origKB >= 1024 ? `${(origKB / 1024).toFixed(2)} MB` : `${origKB.toFixed(0)} KB`;
    
    const bar = document.getElementById('pdfEstimateBar');
    if (bar) bar.style.display = 'block';
    const change = origKB > 0 ? ((est - origKB) / origKB * 100) : 0;
    const estText = document.getElementById('pdfEstText');
    if (estText) {
        estText.innerHTML = `${change < 0 ? '🔽' : '🔼'} Est: <strong>${estStr}</strong> (orig: ${origStr}) | ${change < 0 ? 'Estimated Saving' : 'Estimated Increase'} ~<strong>${Math.abs(change).toFixed(0)}%</strong>`;
    }
}

function getTargetKB() {
    if (PDF_MODE === 'compress') {
        const val = parseFloat(document.getElementById('pdfTargetVal').value);
        const unit = document.getElementById('pdfTargetUnit').value;
        if (!val) return 0;
        return unit === 'MB' ? val * 1024 : val;
    } else {
        const val = parseFloat(document.getElementById('pdfIncTargetVal').value);
        const unit = document.getElementById('pdfIncTargetUnit').value;
        if (!val) return 0;
        return unit === 'MB' ? val * 1024 : val;
    }
}

async function runPDF() {
    if (!pdfOptPages.length) { showEditorStatus('⚠️ Add PDF or image files first.', 'err'); return; }
    document.getElementById('pdfRunBtn').disabled = true;
    document.getElementById('pdfDownloadBtn').style.display = 'none';
    document.getElementById('pdfResultCard').style.display = 'none';
    document.getElementById('pdfProcessWrap').style.display = 'block';
    document.getElementById('pdfProcBar').style.width = '0%';
    const totalPages = pdfOptPages.length;
    const isCompress = PDF_MODE === 'compress';
    const targetKB = getTargetKB();

    let dpi;
    if (isCompress) {
        const preset = document.getElementById('pdfQualPreset').value;
        const dpiMap = { screen: 72, ebook: 150, printer: 300, custom: parseInt(document.getElementById('pdfCustomDpi')?.value, 10) || 150 };
        dpi = dpiMap[preset] || 150;
    } else {
        dpi = parseInt(document.getElementById('pdfIncDpi').value, 10) || 300;
    }
    let jpegQual = parseFloat(isCompress ? document.getElementById('pdfJpegQual').value : document.getElementById('pdfIncJpegQual').value);
    const scale = dpi / 72;
    const { jsPDF } = window.jspdf;
    const origBytes = PDF_TOTAL_ORIG_BYTES || 1;

    const pageSize = document.getElementById('pdfPageSize') ? document.getElementById('pdfPageSize').value : 'fit';
    const orientOpt = document.getElementById('pdfOrientation') ? document.getElementById('pdfOrientation').value : 'auto';
    const margin = document.getElementById('pdfMargin') ? parseFloat(document.getElementById('pdfMargin').value) : 0;
    const showPageNum = document.getElementById('pdfPageNum') ? (document.getElementById('pdfPageNum').value === 'yes') : false;
    const pageDimMap = { a4: [210, 297], a3: [297, 420], letter: [216, 279], fit: null };
    const baseDim = pageDimMap[pageSize];

    const isDoc = document.getElementById('pdfDocProtection')?.checked !== false;

    try {
        document.getElementById('pdfProcLabel').textContent = isCompress ? '🗜️ Optimizing & Compiling Sequence…' : '📈 Rebuilding Sequence with Higher Fidelity…';

        let result;
        if (window.SmartOptimizationEngine) {
            result = await window.SmartOptimizationEngine.optimizePdfSequence(pdfOptPages, {
                pageSize,
                orientation: orientOpt,
                margin,
                showPageNum,
                baseDpi: dpi,
                baseQuality: jpegQual,
                targetKB,
                isCompress,
                isDocument: isDoc
            }, (prog) => {
                if (prog.percent !== undefined) {
                    document.getElementById('pdfProcBar').style.width = prog.percent + '%';
                    document.getElementById('pdfProcPct').textContent = prog.percent + '%';
                }
                if (prog.status) {
                    document.getElementById('pdfProcSub').textContent = prog.status;
                }
            });
        } else {
            throw new Error('Smart Optimization Engine not loaded');
        }

        document.getElementById('pdfProcBar').style.width = '100%';
        document.getElementById('pdfProcPct').textContent = '100%';
        PDF_RESULT = result.buffer;
        const totalBytes = PDF_RESULT.byteLength;
        const origKB = origBytes / 1024, newKB = totalBytes / 1024, change = ((newKB - origKB) / origKB * 100);
        document.getElementById('pdfResOrig').textContent = origKB >= 1024 ? `${(origKB / 1024).toFixed(2)} MB` : `${origKB.toFixed(1)} KB`;
        document.getElementById('pdfResNew').textContent = newKB >= 1024 ? `${(newKB / 1024).toFixed(2)} MB` : `${newKB.toFixed(1)} KB`;
        document.getElementById('pdfResChange').innerHTML = `<span style="color:${change < 0 ? '#10b981' : '#E02424'}">${change < 0 ? '▼' : '▲'} ${Math.abs(change).toFixed(1)}%</span>`;
        document.getElementById('pdfResultCard').style.display = 'block';
        document.getElementById('pdfDownloadBtn').style.display = '';

        let statusText = `✅ PDF processed! Total ${totalPages} pages compiled (${Math.abs(change).toFixed(1)}% change). ${result.statusMessage}`;
        showEditorStatus(statusText, 'ok');
    } catch (err) {
        showEditorStatus('❌ ' + err.message, 'err');
        console.error(err);
    }
    document.getElementById('pdfRunBtn').disabled = false;
}

function downloadPDF() {
    if (!PDF_RESULT) { showEditorStatus('⚠️ Process PDF first.', 'err'); return; }
    const blob = new Blob([PDF_RESULT], { type: 'application/pdf' });
    const url = URL.createObjectURL(blob);
    const defaultBase = 'smartvle_optimized_sequence_' + (PDF_MODE === 'compress' ? 'compressed' : 'enhanced');
    const sizeKB = blob.size / 1024;
    const sizeStr = sizeKB >= 1024 ? `${(sizeKB / 1024).toFixed(2)} MB` : `${sizeKB.toFixed(0)} KB`;
    const dimStr = `${pdfOptPages.length} Page${pdfOptPages.length !== 1 ? 's' : ''}`;

    const triggerFn = window.triggerDownloadWithFilenameModal || (typeof triggerDownloadWithFilenameModal === 'function' ? triggerDownloadWithFilenameModal : null);
    if (triggerFn) {
        triggerFn(url, defaultBase, 'pdf', dimStr, sizeStr, blob);
    } else {
        promptEditorDialog('Save Optimized PDF', 'Enter file name for optimized PDF:', defaultBase, false).then((chosenName) => {
            if (chosenName === null) { URL.revokeObjectURL(url); return; }
            const cleanName = chosenName.trim() ? chosenName.trim().replace(/\.pdf$/i, '') : defaultBase;
            const a = document.createElement('a');
            a.href = url;
            a.download = `${cleanName}.pdf`;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            setTimeout(() => URL.revokeObjectURL(url), 5000);
        });
    }
    showEditorStatus('⬇️ Choose filename to download PDF.', 'ok');
}

// ═══ 13. PDF WATERMARK WORKBENCH ENGINE (CLIENT-SIDE PDF-LIB + PDF.JS LIVE PREVIEW) ═══
const pdfWmState = {
    file: null,
    rawPdfBytes: null,
    pdfDoc: null,
    currentPage: 1,
    pageWidth: 0,
    pageHeight: 0,
    activeTab: 'text',
    layout: 'single',
    anchor: 'center',
    gridDensity: 3,
    imgFileBytes: null,
    imgFileType: null,
    imgElement: null,
    imgName: '',
    isProcessing: false,
    renderToken: 0,
    basePageCanvas: null,
    cachedPageDoc: null,
    cachedPageNum: 0,
    activeRenderTask: null
};

function ensurePdfWatermarkLibs(cb) {
    if (window.pdfjsLib && window.PDFLib) {
        if (window.pdfjsLib.GlobalWorkerOptions && !window.pdfjsLib.GlobalWorkerOptions.workerSrc) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
        }
        cb(null);
        return;
    }

    showEditorStatus('⏳ Loading PDF Watermark libraries…', 'info');
    if (window.SmartVleLibs && typeof window.SmartVleLibs.loadPdfWatermarkLibs === 'function') {
        window.SmartVleLibs.loadPdfWatermarkLibs().then(() => cb(null)).catch((err) => {
            cb(err instanceof Error ? err : new Error('Failed to load PDF Watermark libraries. Please retry.'));
        });
        return;
    }

    const loadScript = (src) => new Promise((resolve, reject) => {
        const s = document.createElement('script');
        s.src = src;
        s.onload = () => resolve();
        s.onerror = () => reject(new Error('Failed to load PDF Watermark library from ' + src));
        document.head.appendChild(s);
    });
    Promise.all([
        window.pdfjsLib ? Promise.resolve() : loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js'),
        window.PDFLib ? Promise.resolve() : loadScript('https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js')
    ]).then(() => {
        if (window.pdfjsLib && window.pdfjsLib.GlobalWorkerOptions) {
            window.pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js';
        }
        cb(null);
    }).catch((err) => cb(err));
}

function setPdfWmStatusBox(msg, type) {
    const box = document.getElementById('pdfWmStatusBox');
    if (!box) return;
    if (!msg) {
        box.style.display = 'none';
        box.textContent = '';
        box.className = 'svt-wm-status';
        return;
    }
    box.style.display = 'block';
    box.textContent = msg;
    box.className = 'svt-wm-status ' + (type === 'err' ? 'err' : (type === 'ok' ? 'ok' : 'info'));
}

function updatePdfWmModeBadge() {
    const badge = document.getElementById('pdfWmModeBadge');
    if (!badge) return;
    const angleDeg = parseInt(document.getElementById('pdfWmAngle')?.value, 10);
    const cleanAngle = Number.isFinite(angleDeg) ? angleDeg : 45;
    const angleLabel = (cleanAngle > 0 ? '+' : '') + cleanAngle + '°';
    if (pdfWmState.layout === 'tiled') {
        const density = parseInt(document.getElementById('pdfWmGridDensity')?.value, 10) || pdfWmState.gridDensity || 3;
        badge.textContent = `Tiled ${density}×${density} • ${angleLabel}`;
    } else {
        badge.textContent = `Single • ${angleLabel}`;
    }
}

function getPdfWmPositions(width, height) {
    if (pdfWmState.layout === 'tiled') {
        const density = Math.max(2, Math.min(5, parseInt(document.getElementById('pdfWmGridDensity')?.value, 10) || pdfWmState.gridDensity || 3));
        const pts = [];
        for (let r = 0; r < density; r++) {
            for (let c = 0; c < density; c++) {
                pts.push({
                    x: ((c + 0.5) / density) * width,
                    y: ((r + 0.5) / density) * height
                });
            }
        }
        return { points: pts, cols: density, rows: density };
    }
    const anchorRatios = {
        tl: [0.20, 0.16],
        tr: [0.80, 0.16],
        center: [0.50, 0.50],
        bl: [0.20, 0.84],
        br: [0.80, 0.84]
    };
    const pair = anchorRatios[pdfWmState.anchor] || anchorRatios.center;
    return {
        points: [{ x: width * pair[0], y: height * pair[1] }],
        cols: 1,
        rows: 1
    };
}

function parsePdfWmCustomPages(rawStr, totalPages) {
    const cleaned = (rawStr || '').trim();
    if (!cleaned) return [];
    const seen = new Set();
    const parts = cleaned.split(',');
    for (const part of parts) {
        const token = part.trim();
        if (!token) continue;
        const rangeMatch = token.match(/^(\d+)\s*-\s*(\d+)$/);
        if (rangeMatch) {
            let start = parseInt(rangeMatch[1], 10);
            let end = parseInt(rangeMatch[2], 10);
            if (start > end) [start, end] = [end, start];
            for (let p = start; p <= end; p++) {
                if (p >= 1 && p <= totalPages) seen.add(p - 1);
            }
        } else if (/^\d+$/.test(token)) {
            const p = parseInt(token, 10);
            if (p >= 1 && p <= totalPages) seen.add(p - 1);
        } else {
            return null;
        }
    }
    return Array.from(seen).sort((a, b) => a - b);
}

function renderPdfWatermarkStageState() {
    const dropZone = document.getElementById('pdfWmDropZone');
    const loadingBox = document.getElementById('pdfWmLoading');
    const contentBox = document.getElementById('pdfWmContentContainer');
    const processBtn = document.getElementById('pdfWmProcessBtn');
    const prevBtn = document.getElementById('pdfWmPrevPageBtn');
    const nextBtn = document.getElementById('pdfWmNextPageBtn');
    const pageBadge = document.getElementById('pdfWmPageBadge');
    const fileNameEl = document.getElementById('pdfWmFileName');
    const specsEl = document.getElementById('pdfWmDocSpecs');

    if (loadingBox) loadingBox.style.display = 'none';
    updatePdfWmModeBadge();

    if (!pdfWmState.pdfDoc) {
        if (dropZone) dropZone.style.display = 'flex';
        if (contentBox) contentBox.style.display = 'none';
        if (processBtn) processBtn.disabled = true;
        if (prevBtn) prevBtn.disabled = true;
        if (nextBtn) nextBtn.disabled = true;
        if (pageBadge) pageBadge.textContent = '1 / 1';
        if (fileNameEl) fileNameEl.textContent = '-';
        if (specsEl) specsEl.textContent = '-';
        updatePdfWorkspaceInfoBar('pdfwatermark');
        return;
    }

    if (dropZone) dropZone.style.display = 'none';
    if (contentBox) contentBox.style.display = 'flex';
    if (processBtn) processBtn.disabled = !!pdfWmState.isProcessing;

    const total = pdfWmState.pdfDoc.numPages || 1;
    if (fileNameEl) fileNameEl.textContent = pdfWmState.file ? pdfWmState.file.name : 'Document.pdf';
    if (specsEl) {
        const w = Math.round(pdfWmState.pageWidth || 0);
        const h = Math.round(pdfWmState.pageHeight || 0);
        specsEl.textContent = (w > 0 && h > 0)
            ? `${w}×${h} pt • ${total} Page${total !== 1 ? 's' : ''}`
            : `${total} Page${total !== 1 ? 's' : ''}`;
    }
    if (pageBadge) pageBadge.textContent = `${pdfWmState.currentPage} / ${total}`;
    if (prevBtn) prevBtn.disabled = pdfWmState.currentPage <= 1;
    if (nextBtn) nextBtn.disabled = pdfWmState.currentPage >= total;

    updatePdfWatermarkPreview();
    updatePdfWorkspaceInfoBar('pdfwatermark');
}

function setPdfWatermarkTab(tab, btn) {
    pdfWmState.activeTab = tab === 'image' ? 'image' : 'text';
    const textTab = document.getElementById('pdfWmTabText');
    const imgTab = document.getElementById('pdfWmTabImage');
    const textControls = document.getElementById('pdfWmTextControls');
    const imgControls = document.getElementById('pdfWmImageControls');
    const sizeWrap = document.getElementById('pdfWmSizeWrap');
    const scaleWrap = document.getElementById('pdfWmScaleWrap');
    const colorGroup = document.getElementById('pdfWmColorGroup');

    if (textTab) textTab.classList.toggle('active', pdfWmState.activeTab === 'text');
    if (imgTab) imgTab.classList.toggle('active', pdfWmState.activeTab === 'image');
    if (btn) btn.classList.add('active');

    if (textControls) textControls.style.display = pdfWmState.activeTab === 'text' ? 'block' : 'none';
    if (imgControls) imgControls.style.display = pdfWmState.activeTab === 'image' ? 'block' : 'none';
    if (sizeWrap) sizeWrap.style.display = pdfWmState.activeTab === 'text' ? '' : 'none';
    if (scaleWrap) scaleWrap.style.display = pdfWmState.activeTab === 'image' ? '' : 'none';
    if (colorGroup) colorGroup.style.display = pdfWmState.activeTab === 'text' ? '' : 'none';

    updatePdfWatermarkPreview();
}
window.setPdfWatermarkTab = setPdfWatermarkTab;

function setPdfWatermarkLayout(mode, btn) {
    pdfWmState.layout = mode === 'tiled' ? 'tiled' : 'single';
    const singleBtn = document.getElementById('pdfWmLayoutSingle');
    const tiledBtn = document.getElementById('pdfWmLayoutTiled');
    const anchorGroup = document.getElementById('pdfWmAnchorGroup');
    const gridGroup = document.getElementById('pdfWmGridGroup');

    if (singleBtn) singleBtn.classList.toggle('active', pdfWmState.layout === 'single');
    if (tiledBtn) tiledBtn.classList.toggle('active', pdfWmState.layout === 'tiled');
    if (btn) btn.classList.add('active');

    if (anchorGroup) anchorGroup.style.display = pdfWmState.layout === 'single' ? '' : 'none';
    if (gridGroup) gridGroup.style.display = pdfWmState.layout === 'tiled' ? '' : 'none';

    updatePdfWmModeBadge();
    updatePdfWatermarkPreview();
}
window.setPdfWatermarkLayout = setPdfWatermarkLayout;

function setPdfWatermarkAnchor(anchor, btn) {
    const allowed = ['tl', 'tr', 'center', 'bl', 'br'];
    pdfWmState.anchor = allowed.includes(anchor) ? anchor : 'center';
    const row = document.getElementById('pdfWmAnchorRow');
    if (row) {
        row.querySelectorAll('.svt-wm-anchor-btn').forEach(b => {
            b.classList.toggle('active', b.getAttribute('data-anchor') === pdfWmState.anchor);
        });
    }
    if (btn) btn.classList.add('active');
    updatePdfWatermarkPreview();
}
window.setPdfWatermarkAnchor = setPdfWatermarkAnchor;

function syncPdfWatermarkAngleFromSlider(val) {
    const deg = Math.max(-90, Math.min(90, parseInt(val, 10) || 0));
    const angleVal = document.getElementById('pdfWmAngleVal');
    if (angleVal) angleVal.textContent = `${deg}°`;
    const chips = document.getElementById('pdfWmAngleChips');
    if (chips) {
        chips.querySelectorAll('.svt-wm-chip').forEach(chip => {
            chip.classList.toggle('active', parseInt(chip.getAttribute('data-angle'), 10) === deg);
        });
    }
    updatePdfWmModeBadge();
    updatePdfWatermarkPreview();
}
window.syncPdfWatermarkAngleFromSlider = syncPdfWatermarkAngleFromSlider;

function setPdfWatermarkAnglePreset(deg, btn) {
    const clean = Math.max(-90, Math.min(90, parseInt(deg, 10) || 0));
    const slider = document.getElementById('pdfWmAngle');
    if (slider) slider.value = String(clean);
    const angleVal = document.getElementById('pdfWmAngleVal');
    if (angleVal) angleVal.textContent = `${clean}°`;
    const chips = document.getElementById('pdfWmAngleChips');
    if (chips) {
        chips.querySelectorAll('.svt-wm-chip').forEach(chip => {
            chip.classList.toggle('active', parseInt(chip.getAttribute('data-angle'), 10) === clean);
        });
    }
    if (btn) btn.classList.add('active');
    updatePdfWmModeBadge();
    updatePdfWatermarkPreview();
}
window.setPdfWatermarkAnglePreset = setPdfWatermarkAnglePreset;

function setPdfWatermarkColorSwatch(hex, btn) {
    const colorInput = document.getElementById('pdfWmColor');
    if (colorInput) colorInput.value = hex;
    const swatches = document.getElementById('pdfWmSwatches');
    if (swatches) {
        swatches.querySelectorAll('.svt-wm-swatch').forEach(sw => {
            sw.classList.toggle('active', (sw.getAttribute('data-color') || '').toLowerCase() === hex.toLowerCase());
        });
    }
    if (btn) btn.classList.add('active');
    updatePdfWatermarkPreview();
}
window.setPdfWatermarkColorSwatch = setPdfWatermarkColorSwatch;

function syncPdfWatermarkColorPicker(hex) {
    const swatches = document.getElementById('pdfWmSwatches');
    if (swatches) {
        swatches.querySelectorAll('.svt-wm-swatch').forEach(sw => {
            sw.classList.toggle('active', (sw.getAttribute('data-color') || '').toLowerCase() === (hex || '').toLowerCase());
        });
    }
    updatePdfWatermarkPreview();
}
window.syncPdfWatermarkColorPicker = syncPdfWatermarkColorPicker;

function togglePdfWmCustomRange() {
    const scope = document.getElementById('pdfWmPageScope')?.value || 'all';
    const wrap = document.getElementById('pdfWmCustomRangeWrap');
    if (wrap) wrap.style.display = scope === 'custom' ? 'block' : 'none';
}
window.togglePdfWmCustomRange = togglePdfWmCustomRange;

function clearPdfWatermarkLogo() {
    const imgInput = document.getElementById('pdfWmImageInput');
    const logoBar = document.getElementById('pdfWmLogoBar');
    const imgThumb = document.getElementById('pdfWmLogoPreviewImg');
    const logoName = document.getElementById('pdfWmLogoName');
    if (imgInput) imgInput.value = '';
    if (logoBar) logoBar.style.display = 'none';
    if (imgThumb) imgThumb.removeAttribute('src');
    if (logoName) logoName.textContent = 'Logo Ready';
    pdfWmState.imgFileBytes = null;
    pdfWmState.imgFileType = null;
    pdfWmState.imgElement = null;
    pdfWmState.imgName = '';
    updatePdfWatermarkPreview();
}
window.clearPdfWatermarkLogo = clearPdfWatermarkLogo;

function loadPdfWatermarkFile(inputOrFile) {
    const file = inputOrFile && inputOrFile.files ? inputOrFile.files[0] : inputOrFile;
    if (!file) return;
    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
        showEditorStatus('⚠️ Please select a valid PDF file.', 'err');
        setPdfWmStatusBox('Please select a valid PDF file.', 'err');
        return;
    }

    const dropZone = document.getElementById('pdfWmDropZone');
    const loadingBox = document.getElementById('pdfWmLoading');
    const contentBox = document.getElementById('pdfWmContentContainer');

    if (dropZone) dropZone.style.display = 'none';
    if (contentBox) contentBox.style.display = 'none';
    if (loadingBox) loadingBox.style.display = 'flex';
    setPdfWmStatusBox('', '');

    ensurePdfWatermarkLibs(async (libErr) => {
        if (libErr) {
            if (loadingBox) loadingBox.style.display = 'none';
            if (dropZone) dropZone.style.display = 'flex';
            showEditorStatus('❌ ' + libErr.message, 'err');
            setPdfWmStatusBox(libErr.message, 'err');
            return;
        }
        try {
            const arrayBuffer = await file.arrayBuffer();
            const rawBytes = new Uint8Array(arrayBuffer);
            const pdfDoc = await loadPdfDocumentSafe(rawBytes.slice(0), file.name, (msg, type) => showEditorStatus(msg, type));

            if (pdfWmState.activeRenderTask && typeof pdfWmState.activeRenderTask.cancel === 'function') {
                try { pdfWmState.activeRenderTask.cancel(); } catch (_) {}
                pdfWmState.activeRenderTask = null;
            }
            pdfWmState.file = file;
            pdfWmState.rawPdfBytes = rawBytes;
            pdfWmState.pdfDoc = pdfDoc;
            pdfWmState.currentPage = 1;
            pdfWmState.basePageCanvas = null;
            pdfWmState.cachedPageDoc = null;
            pdfWmState.cachedPageNum = 0;

            if (inputOrFile && inputOrFile.tagName === 'INPUT') {
                inputOrFile.value = '';
            }

            renderPdfWatermarkStageState();
            showEditorStatus(`✅ PDF loaded (${pdfDoc.numPages} page${pdfDoc.numPages !== 1 ? 's' : ''}). Customize watermark settings on the right.`, 'ok');
            scheduleEditorSessionSave('pdfwm', 200);
        } catch (err) {
            console.error('PDF Watermark load error:', err);
            if (loadingBox) loadingBox.style.display = 'none';
            if (pdfWmState.pdfDoc && contentBox) {
                contentBox.style.display = 'flex';
            } else if (dropZone) {
                dropZone.style.display = 'flex';
            }
            const msg = err && err.message ? err.message : 'Unable to load PDF file.';
            showEditorStatus('❌ Error loading PDF: ' + msg, 'err');
            setPdfWmStatusBox('Error loading PDF: ' + msg, 'err');
        }
    });
}
window.loadPdfWatermarkFile = loadPdfWatermarkFile;

function changePdfWatermarkPage(delta) {
    if (!pdfWmState.pdfDoc) return;
    const total = pdfWmState.pdfDoc.numPages || 1;
    const next = Math.max(1, Math.min(total, pdfWmState.currentPage + delta));
    if (next === pdfWmState.currentPage) return;
    pdfWmState.currentPage = next;
    renderPdfWatermarkStageState();
    scheduleEditorSessionSave('pdfwm', 250);
}
window.changePdfWatermarkPage = changePdfWatermarkPage;

function loadPdfWatermarkLogo(input) {
    const file = input && input.files ? input.files[0] : null;
    if (!file) return;
    if (input && input.files && 'value' in input) {
        try { input.value = ''; } catch (_) {}
    }
    if (!file.type.startsWith('image/') && !file.name.match(/\.(png|jpe?g|webp|bmp|gif|svg)$/i)) {
        showEditorStatus('⚠️ Please select a valid image file for watermark logo.', 'err');
        return;
    }

    const reader = new FileReader();
    reader.onload = async (ev) => {
        const dataUrl = ev.target.result;
        const img = new Image();
        img.onload = async () => {
            try {
                let bytes = new Uint8Array(await file.arrayBuffer());
                let mime = (file.type || '').toLowerCase();

                // Normalize formats outside PNG/JPEG (such as WEBP/BMP/SVG/GIF) to PNG for PDF-Lib
                if (mime !== 'image/png' && mime !== 'image/jpeg' && mime !== 'image/jpg') {
                    const c = document.createElement('canvas');
                    c.width = img.naturalWidth || img.width || 256;
                    c.height = img.naturalHeight || img.height || 256;
                    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
                    const pngBlob = await new Promise(res => c.toBlob(res, 'image/png'));
                    if (pngBlob) {
                        bytes = new Uint8Array(await pngBlob.arrayBuffer());
                        mime = 'image/png';
                    }
                }

                pdfWmState.imgFileBytes = bytes;
                pdfWmState.imgFileType = mime;
                pdfWmState.imgElement = img;
                pdfWmState.imgName = file.name;

                const logoBar = document.getElementById('pdfWmLogoBar');
                const thumb = document.getElementById('pdfWmLogoPreviewImg');
                const logoName = document.getElementById('pdfWmLogoName');
                if (thumb) thumb.src = dataUrl;
                if (logoName) logoName.textContent = file.name;
                if (logoBar) logoBar.style.display = 'flex';

                updatePdfWatermarkPreview();
                showEditorStatus('✅ Watermark logo loaded & preview updated.', 'ok');
                scheduleEditorSessionSave('pdfwm', 200);
            } catch (err) {
                console.error('Logo processing error:', err);
                showEditorStatus('❌ Could not load logo image.', 'err');
            }
        };
        img.onerror = () => showEditorStatus('❌ Failed to decode logo image.', 'err');
        img.src = dataUrl;
    };
    reader.readAsDataURL(file);
}
window.loadPdfWatermarkLogo = loadPdfWatermarkLogo;

function renderPdfWatermarkComposite() {
    const canvas = document.getElementById('pdfWmPreviewCanvas');
    const base = pdfWmState.basePageCanvas;
    if (!canvas || !base || !base.width || !base.height) return;
    if (canvas.width !== base.width || canvas.height !== base.height) {
        canvas.width = base.width;
        canvas.height = base.height;
    }
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(base, 0, 0, canvas.width, canvas.height);
    drawPdfWatermarkOverlay(ctx, canvas.width, canvas.height);
    updatePdfWorkspaceInfoBar('pdfwatermark');
}

async function updatePdfWatermarkPreview() {
    updatePdfWmModeBadge();
    if (!pdfWmState.pdfDoc) return;
    const canvas = document.getElementById('pdfWmPreviewCanvas');
    if (!canvas) return;

    const total = pdfWmState.pdfDoc.numPages || 1;
    const pageNum = Math.max(1, Math.min(total, pdfWmState.currentPage || 1));

    // Fast synchronous composite when the current page bitmap is already cached
    if (
        pdfWmState.basePageCanvas &&
        pdfWmState.cachedPageDoc === pdfWmState.pdfDoc &&
        pdfWmState.cachedPageNum === pageNum
    ) {
        renderPdfWatermarkComposite();
        return;
    }

    const token = ++pdfWmState.renderToken;
    if (pdfWmState.activeRenderTask && typeof pdfWmState.activeRenderTask.cancel === 'function') {
        try { pdfWmState.activeRenderTask.cancel(); } catch (_) {}
        pdfWmState.activeRenderTask = null;
    }

    try {
        const page = await pdfWmState.pdfDoc.getPage(pageNum);
        if (token !== pdfWmState.renderToken || !pdfWmState.pdfDoc) return;

        const viewport = page.getViewport({ scale: 1.0 });
        pdfWmState.pageWidth = viewport.width;
        pdfWmState.pageHeight = viewport.height;

        const specsEl = document.getElementById('pdfWmDocSpecs');
        if (specsEl) {
            specsEl.textContent = `${Math.round(viewport.width)}×${Math.round(viewport.height)} pt • ${total} Page${total !== 1 ? 's' : ''}`;
        }

        // Render PDF.js into an isolated offscreen canvas so concurrent transforms never touch #pdfWmPreviewCanvas
        const offscreen = document.createElement('canvas');
        offscreen.width = Math.max(1, Math.round(viewport.width));
        offscreen.height = Math.max(1, Math.round(viewport.height));
        const offCtx = offscreen.getContext('2d');
        offCtx.setTransform(1, 0, 0, 1, 0, 0);
        offCtx.fillStyle = '#ffffff';
        offCtx.fillRect(0, 0, offscreen.width, offscreen.height);

        const renderTask = page.render({
            canvasContext: offCtx,
            viewport: viewport
        });
        pdfWmState.activeRenderTask = renderTask;

        await renderTask.promise;
        if (pdfWmState.activeRenderTask === renderTask) {
            pdfWmState.activeRenderTask = null;
        }
        if (token !== pdfWmState.renderToken || !pdfWmState.pdfDoc) return;

        pdfWmState.basePageCanvas = offscreen;
        pdfWmState.cachedPageDoc = pdfWmState.pdfDoc;
        pdfWmState.cachedPageNum = pageNum;
        renderPdfWatermarkComposite();
    } catch (err) {
        if (err && err.name === 'RenderingCancelledException') return;
        console.error('PDF Watermark preview error:', err);
    }
}
window.updatePdfWatermarkPreview = updatePdfWatermarkPreview;

function drawPdfWatermarkOverlay(canvasCtx, width, height) {
    const isText = pdfWmState.activeTab === 'text';
    const rawOpacity = parseFloat(document.getElementById('pdfWmOpacity')?.value);
    const opacity = Math.max(0.05, Math.min(1, (Number.isFinite(rawOpacity) ? rawOpacity : 40) / 100));
    const angleRaw = parseInt(document.getElementById('pdfWmAngle')?.value, 10);
    const angleDeg = Number.isFinite(angleRaw) ? angleRaw : 45;
    // Canvas Y points down (+rad rotates CW), PDF-Lib Y points up (+deg rotates CCW)
    const canvasRad = (-angleDeg * Math.PI) / 180;
    const autoAdjust = document.getElementById('pdfWmAutoAdjust')?.checked !== false;
    const { points, cols, rows } = getPdfWmPositions(width, height);

    const text = (document.getElementById('pdfWmText')?.value || '').trim() || 'SMARTVLETOOL';
    let baseSize = parseInt(document.getElementById('pdfWmFontSize')?.value, 10) || 40;
    const color = document.getElementById('pdfWmColor')?.value || '#475569';

    if (isText) {
        canvasCtx.save();
        canvasCtx.font = `bold ${baseSize}px Helvetica, Arial, sans-serif`;
        const measured = canvasCtx.measureText(text).width;
        canvasCtx.restore();

        if (autoAdjust && measured > 0) {
            const maxAllowedWidth = (width / cols) * 0.82;
            if (measured > maxAllowedWidth) {
                baseSize = Math.max(12, Math.floor((maxAllowedWidth / measured) * baseSize));
            }
        }
    }

    let imgW = 0;
    let imgH = 0;
    if (!isText && pdfWmState.imgElement && pdfWmState.imgElement.complete) {
        const rawScale = parseFloat(document.getElementById('pdfWmImageScale')?.value);
        const imageScale = Math.max(0.05, Math.min(1, (Number.isFinite(rawScale) ? rawScale : 30) / 100));
        const naturalW = pdfWmState.imgElement.naturalWidth || pdfWmState.imgElement.width || 100;
        const naturalH = pdfWmState.imgElement.naturalHeight || pdfWmState.imgElement.height || 100;
        imgW = naturalW * imageScale;
        imgH = naturalH * imageScale;

        if (autoAdjust) {
            const maxW = (width / cols) * 0.72;
            const maxH = (height / rows) * 0.72;
            if (imgW > maxW) {
                const ratio = maxW / imgW;
                imgW = maxW;
                imgH *= ratio;
            }
            if (imgH > maxH) {
                const ratio = maxH / imgH;
                imgH = maxH;
                imgW *= ratio;
            }
        }
    }

    for (const pt of points) {
        canvasCtx.save();
        canvasCtx.globalAlpha = opacity;
        canvasCtx.translate(pt.x, pt.y);
        canvasCtx.rotate(canvasRad);

        if (isText) {
            canvasCtx.font = `bold ${baseSize}px Helvetica, Arial, sans-serif`;
            canvasCtx.fillStyle = color;
            canvasCtx.textAlign = 'center';
            canvasCtx.textBaseline = 'middle';
            canvasCtx.fillText(text, 0, 0);
        } else if (pdfWmState.imgElement && pdfWmState.imgElement.complete && imgW > 0 && imgH > 0) {
            canvasCtx.drawImage(pdfWmState.imgElement, -imgW / 2, -imgH / 2, imgW, imgH);
        }

        canvasCtx.restore();
    }
}

async function runPdfWatermark() {
    if (!pdfWmState.file || !pdfWmState.rawPdfBytes) {
        showEditorStatus('⚠️ Please upload a PDF file first.', 'err');
        setPdfWmStatusBox('Please upload a PDF file first.', 'err');
        return;
    }

    const isText = pdfWmState.activeTab === 'text';
    const textVal = (document.getElementById('pdfWmText')?.value || '').trim();
    if (isText && !textVal) {
        showEditorStatus('⚠️ Please enter watermark text.', 'err');
        setPdfWmStatusBox('Please enter watermark text.', 'err');
        return;
    }
    if (!isText && !pdfWmState.imgFileBytes) {
        showEditorStatus('⚠️ Please upload a watermark logo image.', 'err');
        setPdfWmStatusBox('Please upload a watermark logo image.', 'err');
        return;
    }

    const btn = document.getElementById('pdfWmProcessBtn');
    pdfWmState.isProcessing = true;
    if (btn) btn.disabled = true;
    showEditorProgress(true);
    setPdfWmStatusBox('⏳ Applying watermark across selected PDF pages…', 'info');
    showEditorStatus('⏳ Stamping watermark onto PDF pages…', 'info');

    ensurePdfWatermarkLibs(async (libErr) => {
        if (libErr) {
            pdfWmState.isProcessing = false;
            if (btn) btn.disabled = !pdfWmState.pdfDoc;
            finishEditorProgress();
            setPdfWmStatusBox(libErr.message, 'err');
            showEditorStatus('❌ ' + libErr.message, 'err');
            return;
        }

        try {
            const pdfDocLib = await window.PDFLib.PDFDocument.load(pdfWmState.rawPdfBytes.slice(0), { ignoreEncryption: true });
            const rawOpacity = parseFloat(document.getElementById('pdfWmOpacity')?.value);
            const opacity = Math.max(0.05, Math.min(1, (Number.isFinite(rawOpacity) ? rawOpacity : 40) / 100));
            const angleRaw = parseInt(document.getElementById('pdfWmAngle')?.value, 10);
            const angleDeg = Number.isFinite(angleRaw) ? angleRaw : 45;
            const fontSize = parseInt(document.getElementById('pdfWmFontSize')?.value, 10) || 40;
            const rawScale = parseFloat(document.getElementById('pdfWmImageScale')?.value);
            const imageScale = Math.max(0.05, Math.min(1, (Number.isFinite(rawScale) ? rawScale : 30) / 100));
            const autoAdjust = document.getElementById('pdfWmAutoAdjust')?.checked !== false;
            const pageScope = document.getElementById('pdfWmPageScope')?.value || 'all';
            const customRangeStr = document.getElementById('pdfWmCustomRange')?.value || '';

            const pages = pdfDocLib.getPages();
            let targetIndices = pages.map((_, idx) => idx);
            if (pageScope === 'first') {
                targetIndices = pages.length > 0 ? [0] : [];
            } else if (pageScope === 'custom') {
                const parsed = parsePdfWmCustomPages(customRangeStr, pages.length);
                if (!parsed || parsed.length === 0) {
                    throw new Error(`Enter valid page numbers between 1 and ${pages.length} (e.g. 1-3, 5).`);
                }
                targetIndices = parsed;
            }

            const theta = (angleDeg * Math.PI) / 180;
            const cosT = Math.cos(theta);
            const sinT = Math.sin(theta);

            let pdfFont = null;
            let embeddedImg = null;

            if (isText) {
                pdfFont = await pdfDocLib.embedFont(window.PDFLib.StandardFonts.HelveticaBold);
            } else {
                const mime = (pdfWmState.imgFileType || '').toLowerCase();
                if (mime === 'image/png' || mime.includes('png')) {
                    embeddedImg = await pdfDocLib.embedPng(pdfWmState.imgFileBytes.slice(0));
                } else {
                    embeddedImg = await pdfDocLib.embedJpg(pdfWmState.imgFileBytes.slice(0));
                }
            }

            const colorHex = document.getElementById('pdfWmColor')?.value || '#475569';
            const r = parseInt(colorHex.slice(1, 3), 16) / 255;
            const g = parseInt(colorHex.slice(3, 5), 16) / 255;
            const b = parseInt(colorHex.slice(5, 7), 16) / 255;

            for (const pageIdx of targetIndices) {
                const page = pages[pageIdx];
                if (!page) continue;
                const { width, height } = page.getSize();
                const { points, cols, rows } = getPdfWmPositions(width, height);

                if (isText) {
                    let finalFontSize = fontSize;
                    let textWidth = pdfFont.widthOfTextAtSize(textVal, finalFontSize);

                    if (autoAdjust && textWidth > 0) {
                        const maxAllowedWidth = (width / cols) * 0.82;
                        if (textWidth > maxAllowedWidth) {
                            finalFontSize = Math.max(12, Math.floor((maxAllowedWidth / textWidth) * finalFontSize));
                            textWidth = pdfFont.widthOfTextAtSize(textVal, finalFontSize);
                        }
                    }

                    const capHeight = pdfFont.heightAtSize(finalFontSize, { descender: false });
                    const halfW = textWidth / 2;
                    const halfH = capHeight / 2;

                    for (const pt of points) {
                        const centerY = height - pt.y;
                        const drawX = pt.x - halfW * cosT + halfH * sinT;
                        const drawY = centerY - halfW * sinT - halfH * cosT;

                        page.drawText(textVal, {
                            x: drawX,
                            y: drawY,
                            size: finalFontSize,
                            font: pdfFont,
                            color: window.PDFLib.rgb(r, g, b),
                            opacity: opacity,
                            rotate: window.PDFLib.degrees(angleDeg)
                        });
                    }
                } else if (embeddedImg) {
                    let imgWidth = embeddedImg.width * imageScale;
                    let imgHeight = embeddedImg.height * imageScale;

                    if (autoAdjust) {
                        const maxW = (width / cols) * 0.72;
                        const maxH = (height / rows) * 0.72;
                        if (imgWidth > maxW) {
                            const ratio = maxW / imgWidth;
                            imgWidth = maxW;
                            imgHeight *= ratio;
                        }
                        if (imgHeight > maxH) {
                            const ratio = maxH / imgHeight;
                            imgHeight = maxH;
                            imgWidth *= ratio;
                        }
                    }

                    const halfW = imgWidth / 2;
                    const halfH = imgHeight / 2;

                    for (const pt of points) {
                        const centerY = height - pt.y;
                        const drawX = pt.x - halfW * cosT + halfH * sinT;
                        const drawY = centerY - halfW * sinT - halfH * cosT;

                        page.drawImage(embeddedImg, {
                            x: drawX,
                            y: drawY,
                            width: imgWidth,
                            height: imgHeight,
                            opacity: opacity,
                            rotate: window.PDFLib.degrees(angleDeg)
                        });
                    }
                }
            }

            const outBytes = await pdfDocLib.save();
            const blob = new Blob([outBytes], { type: 'application/pdf' });
            const url = URL.createObjectURL(blob);
            const origBase = (pdfWmState.file.name || 'document.pdf').replace(/\.pdf$/i, '');
            const defaultBase = 'svt_watermarked_' + origBase;
            const sizeKB = blob.size / 1024;
            const sizeStr = sizeKB >= 1024 ? `${(sizeKB / 1024).toFixed(2)} MB` : `${Math.max(1, Math.round(sizeKB))} KB`;
            const stampedCount = targetIndices.length;
            const dimStr = `${pages.length} Page${pages.length !== 1 ? 's' : ''}`;

            const triggerFn = window.triggerDownloadWithFilenameModal || (typeof triggerDownloadWithFilenameModal === 'function' ? triggerDownloadWithFilenameModal : null);
            if (triggerFn) {
                triggerFn(url, defaultBase, 'pdf', dimStr, sizeStr, blob);
            } else {
                const a = document.createElement('a');
                a.href = url;
                a.download = `${defaultBase}.pdf`;
                document.body.appendChild(a);
                a.click();
                document.body.removeChild(a);
                setTimeout(() => URL.revokeObjectURL(url), 5000);
            }

            setPdfWmStatusBox(`✅ Watermark applied to ${stampedCount} of ${pages.length} page${pages.length !== 1 ? 's' : ''}! Ready to download.`, 'ok');
            showEditorStatus(`✅ Watermark added to ${stampedCount} PDF page${stampedCount !== 1 ? 's' : ''}!`, 'ok');
        } catch (err) {
            console.error('PDF Watermark process error:', err);
            const msg = err && err.message ? err.message : 'Failed to apply PDF watermark.';
            setPdfWmStatusBox('❌ ' + msg, 'err');
            showEditorStatus('❌ ' + msg, 'err');
        } finally {
            pdfWmState.isProcessing = false;
            if (btn) btn.disabled = !pdfWmState.pdfDoc;
            finishEditorProgress();
        }
    });
}
window.runPdfWatermark = runPdfWatermark;

function resetPdfWatermarkSettingsOnly() {
    const textInput = document.getElementById('pdfWmText');
    const fontSel = document.getElementById('pdfWmFontSize');
    const fontVal = document.getElementById('pdfWmFontSizeVal');
    const scaleSel = document.getElementById('pdfWmImageScale');
    const scaleVal = document.getElementById('pdfWmImageScaleVal');
    const gridSel = document.getElementById('pdfWmGridDensity');
    const gridVal = document.getElementById('pdfWmGridVal');
    const angleSel = document.getElementById('pdfWmAngle');
    const angleVal = document.getElementById('pdfWmAngleVal');
    const opSel = document.getElementById('pdfWmOpacity');
    const opVal = document.getElementById('pdfWmOpacityVal');
    const colorInput = document.getElementById('pdfWmColor');
    const autoCheck = document.getElementById('pdfWmAutoAdjust');
    const pageScope = document.getElementById('pdfWmPageScope');
    const customRangeWrap = document.getElementById('pdfWmCustomRangeWrap');
    const customRangeInput = document.getElementById('pdfWmCustomRange');

    if (textInput) textInput.value = 'SMARTVLETOOL';
    if (fontSel) fontSel.value = '40';
    if (fontVal) fontVal.textContent = '40 pt';
    if (scaleSel) scaleSel.value = '30';
    if (scaleVal) scaleVal.textContent = '30%';
    if (gridSel) gridSel.value = '3';
    if (gridVal) gridVal.textContent = '3 × 3';
    if (angleSel) angleSel.value = '45';
    if (angleVal) angleVal.textContent = '45°';
    if (opSel) opSel.value = '40';
    if (opVal) opVal.textContent = '40%';
    if (colorInput) colorInput.value = '#475569';
    if (autoCheck) autoCheck.checked = true;
    if (pageScope) pageScope.value = 'all';
    if (customRangeWrap) customRangeWrap.style.display = 'none';
    if (customRangeInput) customRangeInput.value = '';

    pdfWmState.gridDensity = 3;
    clearPdfWatermarkLogo();
    setPdfWatermarkColorSwatch('#475569', document.querySelector('#pdfWmSwatches .svt-wm-swatch[data-color="#475569"]'));
    setPdfWatermarkAnglePreset(45, document.querySelector('#pdfWmAngleChips .svt-wm-chip[data-angle="45"]'));
    setPdfWatermarkAnchor('center', document.querySelector('#pdfWmAnchorRow .svt-wm-anchor-btn[data-anchor="center"]'));
    setPdfWatermarkLayout('single', document.getElementById('pdfWmLayoutSingle'));
    setPdfWatermarkTab('text', document.getElementById('pdfWmTabText'));
    setPdfWmStatusBox('', '');
    updatePdfWmModeBadge();
}

function resetPdfWatermarkTool(clearPdfToo = false) {
    resetPdfWatermarkSettingsOnly();
    if (clearPdfToo) {
        if (pdfWmState.activeRenderTask && typeof pdfWmState.activeRenderTask.cancel === 'function') {
            try { pdfWmState.activeRenderTask.cancel(); } catch (_) {}
            pdfWmState.activeRenderTask = null;
        }
        pdfWmState.file = null;
        pdfWmState.rawPdfBytes = null;
        pdfWmState.pdfDoc = null;
        pdfWmState.currentPage = 1;
        pdfWmState.pageWidth = 0;
        pdfWmState.pageHeight = 0;
        pdfWmState.basePageCanvas = null;
        pdfWmState.cachedPageDoc = null;
        pdfWmState.cachedPageNum = 0;
        const fileInput = document.getElementById('pdfWmFileInput');
        if (fileInput) fileInput.value = '';

        const canvas = document.getElementById('pdfWmPreviewCanvas');
        if (canvas) {
            const ctx = canvas.getContext('2d');
            ctx.setTransform(1, 0, 0, 1, 0, 0);
            ctx.clearRect(0, 0, canvas.width, canvas.height);
        }
        renderPdfWatermarkStageState();
        if (window.ImagePDFEditorDB && typeof window.ImagePDFEditorDB.deleteEditorData === 'function') {
            window.ImagePDFEditorDB.deleteEditorData(EDITOR_SESSION_KEYS.pdfwm);
        }
        showEditorStatus('↺ PDF Watermark reset.', 'info');
    } else {
        if (pdfWmState.pdfDoc) updatePdfWatermarkPreview();
        scheduleEditorSessionSave('pdfwm', 200);
        showEditorStatus('↺ PDF Watermark settings reset to defaults.', 'info');
    }
}
window.resetPdfWatermarkTool = resetPdfWatermarkTool;

// ═══ DRAG & DROP BINDINGS ═══
onEditorDomReady(() => {
    const uz = document.getElementById('editorUploadZone');
    const fileInput = document.getElementById('editorFileInput');
    if (uz && fileInput) {
        uz.addEventListener('dragover', e => { e.preventDefault(); uz.classList.add('dragover'); });
        uz.addEventListener('dragleave', () => uz.classList.remove('dragover'));
        uz.addEventListener('drop', e => {
            e.preventDefault();
            uz.classList.remove('dragover');
            const f = e.dataTransfer.files[0];
            if (f && (f.type.startsWith('image/') || f.name.match(/\.(svg|avif|tiff?|bmp|png|jpe?g|webp)$/i))) {
                try {
                    const dt = new DataTransfer();
                    dt.items.add(f);
                    fileInput.files = dt.files;
                    loadEditorImg(fileInput);
                } catch (_) {
                    loadEditorImg(f);
                }
            }
        });
    }

    // PDF Optimizer drag & drop on drop zone
    const pdfOptDrop = document.getElementById('pdfOptDropZone');
    if (pdfOptDrop) {
        pdfOptDrop.addEventListener('dragover', e => { e.preventDefault(); pdfOptDrop.classList.add('dragover'); });
        pdfOptDrop.addEventListener('dragleave', () => pdfOptDrop.classList.remove('dragover'));
        pdfOptDrop.addEventListener('drop', e => {
            e.preventDefault();
            pdfOptDrop.classList.remove('dragover');
            handlePdfOptDrop(e);
        });
    }

    // Img to PDF drag & drop on drop zone
    const i2pDrop = document.getElementById('i2pDropZone');
    if (i2pDrop) {
        i2pDrop.addEventListener('dragover', e => { e.preventDefault(); i2pDrop.classList.add('dragover'); });
        i2pDrop.addEventListener('dragleave', () => i2pDrop.classList.remove('dragover'));
        i2pDrop.addEventListener('drop', e => {
            e.preventDefault();
            i2pDrop.classList.remove('dragover');
            handleImg2PdfDrop(e);
        });
    }

    // PDF Watermark drag & drop on drop zone and stage
    ['pdfWmDropZone', 'pdfWmLeftStage'].forEach(id => {
        const el = document.getElementById(id);
        if (!el) return;
        el.addEventListener('dragover', e => {
            e.preventDefault();
            if (id === 'pdfWmDropZone') el.classList.add('dragover');
        });
        el.addEventListener('dragleave', () => {
            if (id === 'pdfWmDropZone') el.classList.remove('dragover');
        });
        el.addEventListener('drop', e => {
            e.preventDefault();
            if (id === 'pdfWmDropZone') el.classList.remove('dragover');
            const files = e.dataTransfer && e.dataTransfer.files;
            if (files && files.length > 0) {
                loadPdfWatermarkFile(files[0]);
            }
        });
    });

    // Enable smooth mouse wheel scrolling for thumbnail lists
    ['img2pdfList', 'pdfOptPagesList'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('wheel', (e) => {
                if (el.scrollHeight > el.clientHeight) {
                    el.scrollTop += e.deltaY;
                    e.preventDefault();
                }
            }, { passive: false });
        }
    });

    // Persist form control updates across all editor / PDF modules
    [
        'qualSlider', 'targetKB', 'minKB', 'maxKB', 'compDpi', 'targetIncKB', 'incQualSlider',
        'resizeUnitSelect', 'rW', 'rH', 'keepAR',
        'cropUnitSelect', 'cropW', 'cropH',
        'convFmt', 'convQual', 'convTargetKB',
        'brSlider', 'ctSlider', 'satSlider', 'hueSlider', 'rgbRSlider', 'rgbGSlider', 'rgbBSlider', 'rgbPreserveLum'
    ].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => scheduleEditorSessionSave('editor', 350));
            el.addEventListener('change', () => scheduleEditorSessionSave('editor', 200));
        }
    });

    ['i2pPageSize', 'i2pOrientation', 'i2pMargin', 'i2pQuality', 'i2pPageNum', 'i2pTargetVal', 'i2pTargetUnit', 'i2pDocProtection'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => scheduleEditorSessionSave('img2pdf', 350));
            el.addEventListener('change', () => scheduleEditorSessionSave('img2pdf', 200));
        }
    });

    ['pdfQualPreset', 'pdfJpegQual', 'pdfTargetVal', 'pdfTargetUnit', 'pdfDocProtection', 'pdfIncDpi', 'pdfIncJpegQual', 'pdfIncTargetVal', 'pdfIncTargetUnit'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => scheduleEditorSessionSave('pdfopt', 350));
            el.addEventListener('change', () => scheduleEditorSessionSave('pdfopt', 200));
        }
    });

    ['pdfWmText', 'pdfWmGridDensity', 'pdfWmFontSize', 'pdfWmImageScale', 'pdfWmAutoAdjust', 'pdfWmAngle', 'pdfWmOpacity', 'pdfWmColor', 'pdfWmPageScope', 'pdfWmCustomRange'].forEach(id => {
        const el = document.getElementById(id);
        if (el) {
            el.addEventListener('input', () => scheduleEditorSessionSave('pdfwm', 350));
            el.addEventListener('change', () => scheduleEditorSessionSave('pdfwm', 200));
        }
    });

    // Hydrate any cross-studio transfer first, then restore ONLY the active tool's saved session lazily
    (async () => {
        await checkPendingCrossStudioTransfer();
        await restoreSessionForTool(TOOL);
    })();
});

function getEditorTabId() {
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

function matchesEditorTab(saved) {
    if (!saved || typeof saved !== 'object' || !saved.tabId) return false;
    return saved.tabId === getEditorTabId();
}

// ═══ INDEXEDDB PERSISTENT SESSION ENGINE (IMAGE EDITOR, IMG2PDF, PDF OPTIMIZER, PDF WATERMARK) ═══
async function saveEditorMainSession() {
    if (!window.ImagePDFEditorDB || _restoringEditorSession) return false;
    if (!IMG && (!HISTORY || HISTORY.length === 0)) {
        return false;
    }
    try {
        const imgSrc = IMG && IMG.src ? IMG.src : '';
        const imgBlob = IMG_FILE instanceof Blob
            ? IMG_FILE
            : (imgSrc ? await urlToBlobSafe(imgSrc) : null);
        if (!imgBlob) return false;

        const resultBlob = (RESULT && (!IMG || RESULT !== imgSrc)) ? await urlToBlobSafe(RESULT) : null;
        const savedHistory = [];
        for (const h of HISTORY.slice(-10)) {
            if (!h || !h.url) continue;
            await new Promise(r => setTimeout(r, 0));
            let b = null;
            if (h.url === imgSrc) {
                b = imgBlob;
            } else if (resultBlob && h.url === RESULT) {
                b = resultBlob;
            } else {
                b = await urlToBlobSafe(h.url);
            }
            if (b) savedHistory.push({ blob: b, label: h.label || 'Edit' });
        }

        const payload = {
            tabId: getEditorTabId(),
            fname: FNAME || 'image',
            customFname: CUSTOM_EDITOR_FNAME || '',
            fileName: IMG_FILE ? IMG_FILE.name : (FNAME || 'image') + '.png',
            fileType: imgBlob.type || 'image/png',
            fileSize: imgBlob.size || 0,
            imgBlob,
            resultBlob,
            history: savedHistory,
            histIdx: Math.min(HIST_IDX, savedHistory.length - 1),
            tool: TOOL,
            sizeMode: typeof sizeMode !== 'undefined' ? sizeMode : 'compress',
            currentResizeUnit: typeof currentResizeUnit !== 'undefined' ? currentResizeUnit : 'px',
            cropUnit: typeof cropUnit !== 'undefined' ? cropUnit : 'px',
            cropRotationAngle: typeof cropRotationAngle !== 'undefined' ? cropRotationAngle : 0,
            activeColorTone: typeof activeColorTone !== 'undefined' ? activeColorTone : 'midtones',
            rgbBalance: typeof rgbBalance !== 'undefined' ? JSON.parse(JSON.stringify(rgbBalance)) : null,
            controls: {
                qualSlider: document.getElementById('qualSlider')?.value ?? '80',
                targetKB: document.getElementById('targetKB')?.value ?? '',
                minKB: document.getElementById('minKB')?.value ?? '',
                maxKB: document.getElementById('maxKB')?.value ?? '',
                compDpi: document.getElementById('compDpi')?.value ?? '300',
                targetIncKB: document.getElementById('targetIncKB')?.value ?? '',
                incQualSlider: document.getElementById('incQualSlider')?.value ?? '95',
                resizeUnitSelect: document.getElementById('resizeUnitSelect')?.value ?? 'px',
                rW: document.getElementById('rW')?.value ?? '',
                rH: document.getElementById('rH')?.value ?? '',
                keepAR: !!document.getElementById('keepAR')?.checked,
                cropUnitSelect: document.getElementById('cropUnitSelect')?.value ?? 'px',
                cropW: document.getElementById('cropW')?.value ?? '',
                cropH: document.getElementById('cropH')?.value ?? '',
                convFmt: document.getElementById('convFmt')?.value ?? 'image/jpeg',
                convQual: document.getElementById('convQual')?.value ?? '92',
                convTargetKB: document.getElementById('convTargetKB')?.value ?? '',
                brSlider: document.getElementById('brSlider')?.value ?? '100',
                ctSlider: document.getElementById('ctSlider')?.value ?? '100',
                satSlider: document.getElementById('satSlider')?.value ?? '100',
                hueSlider: document.getElementById('hueSlider')?.value ?? '0'
            },
            timestamp: Date.now()
        };
        return await window.ImagePDFEditorDB.saveEditorData(EDITOR_SESSION_KEYS.editor, payload);
    } catch (e) {
        console.warn('saveEditorMainSession warning:', e);
        return false;
    }
}

async function restoreEditorMainSession() {
    if (!window.ImagePDFEditorDB || IMG) return false;
    if (['img2pdf', 'pdfcompress', 'pdfwatermark'].includes(TOOL)) return false;
    try {
        const saved = await window.ImagePDFEditorDB.getEditorData(EDITOR_SESSION_KEYS.editor);
        if (!saved || !saved.imgBlob || !matchesEditorTab(saved)) return false;
        if (['img2pdf', 'pdfcompress', 'pdfwatermark'].includes(TOOL)) return false;

        _restoringEditorSession = true;
        _preserveAdjustmentsDuringRestore = true;

        const imgDataUrl = await blobToDataUrlAsync(saved.imgBlob);
        const restoredHistory = [];
        if (Array.isArray(saved.history)) {
            for (const entry of saved.history) {
                if (entry && entry.blob) {
                    const u = await blobToDataUrlAsync(entry.blob);
                    restoredHistory.push({ url: u, label: entry.label || 'Edit' });
                }
            }
        }
        const resultDataUrl = saved.resultBlob ? await blobToDataUrlAsync(saved.resultBlob) : null;

        await new Promise((resolve) => {
            const img = new Image();
            img.onload = () => {
                IMG = img;
                FNAME = saved.fname || 'image';
                CUSTOM_EDITOR_FNAME = saved.customFname || '';
                try {
                    IMG_FILE = new File([saved.imgBlob], saved.fileName || `${FNAME}.png`, { type: saved.fileType || saved.imgBlob.type || 'image/png' });
                } catch (_) {
                    IMG_FILE = null;
                }
                RESULT = resultDataUrl;
                HISTORY = restoredHistory.length ? restoredHistory : [{ url: imgDataUrl, label: 'Original' }];
                HIST_IDX = (typeof saved.histIdx === 'number' && saved.histIdx >= 0 && saved.histIdx < HISTORY.length)
                    ? saved.histIdx
                    : (HISTORY.length - 1);

                const c = saved.controls || {};
                const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = v; };
                setVal('qualSlider', c.qualSlider);
                const qv = document.getElementById('qualVal');
                if (qv && c.qualSlider !== undefined) qv.textContent = c.qualSlider + '%';
                setVal('targetKB', c.targetKB);
                setVal('minKB', c.minKB);
                setVal('maxKB', c.maxKB);
                setVal('compDpi', c.compDpi);
                const dpiVal = document.getElementById('compDpiVal');
                if (dpiVal && c.compDpi !== undefined) dpiVal.textContent = (c.compDpi || 300) + ' DPI';
                setVal('targetIncKB', c.targetIncKB);
                setVal('incQualSlider', c.incQualSlider);
                const iqv = document.getElementById('incQualVal');
                if (iqv && c.incQualSlider !== undefined) iqv.textContent = c.incQualSlider + '%';

                setVal('resizeUnitSelect', c.resizeUnitSelect);
                if (c.resizeUnitSelect) currentResizeUnit = c.resizeUnitSelect;
                setVal('rW', c.rW);
                setVal('rH', c.rH);
                const keepAREl = document.getElementById('keepAR');
                if (keepAREl && c.keepAR !== undefined) keepAREl.checked = !!c.keepAR;

                setVal('cropUnitSelect', c.cropUnitSelect);
                if (saved.cropUnit) cropUnit = saved.cropUnit;
                setVal('cropW', c.cropW);
                setVal('cropH', c.cropH);
                if (typeof saved.cropRotationAngle === 'number') {
                    onCropAngleChange(saved.cropRotationAngle);
                }

                setVal('convFmt', c.convFmt);
                setVal('convQual', c.convQual);
                const cqv = document.getElementById('convQVal');
                if (cqv && c.convQual !== undefined) cqv.textContent = c.convQual + '%';
                setVal('convTargetKB', c.convTargetKB);

                setVal('brSlider', c.brSlider);
                const brv = document.getElementById('brv'); if (brv && c.brSlider !== undefined) brv.textContent = c.brSlider;
                setVal('ctSlider', c.ctSlider);
                const ctv = document.getElementById('ctv'); if (ctv && c.ctSlider !== undefined) ctv.textContent = c.ctSlider;
                setVal('satSlider', c.satSlider);
                const satv = document.getElementById('satv'); if (satv && c.satSlider !== undefined) satv.textContent = c.satSlider;
                setVal('hueSlider', c.hueSlider);
                const huev = document.getElementById('huev'); if (huev && c.hueSlider !== undefined) huev.textContent = c.hueSlider;

                if (saved.rgbBalance) {
                    rgbBalance = saved.rgbBalance;
                    const lumChk = document.getElementById('rgbPreserveLum');
                    if (lumChk) lumChk.checked = !!rgbBalance.preserveLuminosity;
                    setColorBalanceTone(saved.activeColorTone || 'midtones');
                }

                if (saved.sizeMode === 'increase' || saved.sizeMode === 'compress') {
                    sizeMode = saved.sizeMode;
                    const modeTab = document.querySelector(`#c-compress .sm-tab:${sizeMode === 'increase' ? 'last-child' : 'first-child'}`);
                    document.querySelectorAll('#c-compress .sm-tab').forEach(b => b.classList.remove('active'));
                    if (modeTab) modeTab.classList.add('active');
                    const cm = document.getElementById('compressMode');
                    const im = document.getElementById('increaseMode');
                    if (cm) cm.style.display = sizeMode === 'compress' ? '' : 'none';
                    if (im) im.style.display = sizeMode === 'increase' ? '' : 'none';
                }

                const fnInp = document.getElementById('editorDownloadFilename');
                if (fnInp && CUSTOM_EDITOR_FNAME) fnInp.value = CUSTOM_EDITOR_FNAME;

                const origImg = document.getElementById('origImg');
                const livePreviewImg = document.getElementById('livePreviewImg');
                const uploadZone = document.getElementById('editorUploadZone');
                const singlePreview = document.getElementById('editorSinglePreview');
                const changeImgBtn = document.getElementById('changeImgBtn');
                const resetImgBtn = document.getElementById('resetImgBtn');
                const deleteImgBtn = document.getElementById('deleteImgBtn');
                const rW = document.getElementById('rW');
                const rH = document.getElementById('rH');

                if (origImg) origImg.src = imgDataUrl;
                if (livePreviewImg) livePreviewImg.src = resultDataUrl || imgDataUrl;
                if (rW) rW.placeholder = img.width;
                if (rH) rH.placeholder = img.height;

                const isStandalone = ['img2pdf', 'pdfcompress', 'pdfwatermark'].includes(TOOL);
                if (!isStandalone) {
                    if (uploadZone) uploadZone.style.display = 'none';
                    if (singlePreview) singlePreview.style.display = TOOL === 'crop' ? 'none' : 'flex';
                    const cropCanvasPane = document.getElementById('editorCropCanvasPane');
                    if (cropCanvasPane) cropCanvasPane.style.display = TOOL === 'crop' ? 'flex' : 'none';
                    if (changeImgBtn) changeImgBtn.style.display = '';
                    if (resetImgBtn) resetImgBtn.style.display = '';
                    if (deleteImgBtn) deleteImgBtn.style.display = '';
                }

                updateURBtns();
                updateEditorFilenameUI(false);
                updateImageInfoBar(img, resultDataUrl || imgDataUrl, FNAME, IMG_FILE);
                if (TOOL === 'crop') initCropDisplay();
                else if (TOOL === 'brightness') liveBrightness();
                else if (TOOL === 'resize') liveResize();
                resolve();
            };
            img.onerror = resolve;
            img.src = imgDataUrl;
        });

        setTimeout(() => { _preserveAdjustmentsDuringRestore = false; }, 100);
        return true;
    } catch (e) {
        _preserveAdjustmentsDuringRestore = false;
        console.warn('restoreEditorMainSession warning:', e);
        return false;
    } finally {
        _restoringEditorSession = false;
    }
}

async function saveImg2PdfSession() {
    if (!window.ImagePDFEditorDB || _restoringEditorSession) return false;
    if (!img2pdfFiles.length) return false;
    try {
        const items = [];
        for (const item of img2pdfFiles) {
            if (!item || !item.file) continue;
            items.push({
                id: item.id,
                name: item.name,
                width: item.width,
                height: item.height,
                rotation: item.rotation || 0,
                thumbUrl: item.thumbUrl,
                blob: item.file
            });
        }
        if (!items.length) return false;
        return await window.ImagePDFEditorDB.saveEditorData(EDITOR_SESSION_KEYS.img2pdf, {
            tabId: getEditorTabId(),
            items,
            activeIdx: i2pActiveIdx,
            controls: {
                pageSize: document.getElementById('i2pPageSize')?.value ?? 'a4',
                orientation: document.getElementById('i2pOrientation')?.value ?? 'auto',
                margin: document.getElementById('i2pMargin')?.value ?? '0',
                quality: document.getElementById('i2pQuality')?.value ?? '0.92',
                pageNum: document.getElementById('i2pPageNum')?.value ?? 'no',
                targetVal: document.getElementById('i2pTargetVal')?.value ?? '',
                targetUnit: document.getElementById('i2pTargetUnit')?.value ?? 'KB',
                docProtection: document.getElementById('i2pDocProtection')?.checked !== false
            },
            timestamp: Date.now()
        });
    } catch (e) {
        console.warn('saveImg2PdfSession warning:', e);
        return false;
    }
}

async function restoreImg2PdfSession() {
    if (!window.ImagePDFEditorDB || img2pdfFiles.length > 0) return false;
    try {
        const saved = await window.ImagePDFEditorDB.getEditorData(EDITOR_SESSION_KEYS.img2pdf);
        if (!saved || !Array.isArray(saved.items) || !saved.items.length || !matchesEditorTab(saved)) return false;
        _restoringEditorSession = true;

        const restored = [];
        for (const item of saved.items) {
            if (!item || !item.blob) continue;
            let f;
            try {
                f = new File([item.blob], item.name || 'image.png', { type: item.blob.type || 'image/png' });
            } catch (_) {
                f = item.blob;
            }
            restored.push({
                id: item.id || ('i2p_' + Date.now() + '_' + Math.random().toString(36).substr(2, 6)),
                file: f,
                thumbUrl: item.thumbUrl,
                previewUrl: null,
                width: item.width || 0,
                height: item.height || 0,
                name: item.name || 'image.png',
                rotation: item.rotation || 0
            });
        }
        if (!restored.length) return false;

        img2pdfFiles = restored;
        i2pActiveIdx = Math.max(0, Math.min(saved.activeIdx || 0, img2pdfFiles.length - 1));
        const c = saved.controls || {};
        const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = v; };
        setVal('i2pPageSize', c.pageSize);
        setVal('i2pOrientation', c.orientation);
        setVal('i2pMargin', c.margin);
        setVal('i2pQuality', c.quality);
        setVal('i2pPageNum', c.pageNum);
        setVal('i2pTargetVal', c.targetVal);
        setVal('i2pTargetUnit', c.targetUnit);
        const dp = document.getElementById('i2pDocProtection');
        if (dp && c.docProtection !== undefined) dp.checked = !!c.docProtection;

        renderImg2PdfList();
        return true;
    } catch (e) {
        console.warn('restoreImg2PdfSession warning:', e);
        return false;
    } finally {
        _restoringEditorSession = false;
    }
}

async function savePdfOptSession() {
    if (!window.ImagePDFEditorDB || _restoringEditorSession) return false;
    if (!pdfOptPages.length) return false;
    try {
        const sourceFiles = {};
        const pages = [];
        for (const p of pdfOptPages) {
            if (p.type === 'pdf') {
                if (p.sourceKey && _pdfOptSourceBlobs.has(p.sourceKey) && !sourceFiles[p.sourceKey]) {
                    sourceFiles[p.sourceKey] = _pdfOptSourceBlobs.get(p.sourceKey);
                }
                pages.push({
                    id: p.id,
                    type: 'pdf',
                    sourceKey: p.sourceKey,
                    sourceName: p.sourceName,
                    origBytes: p.origBytes,
                    width: p.width,
                    height: p.height,
                    thumbUrl: p.thumbUrl,
                    pdfPageNum: p.pdfPageNum,
                    totalPagesInDoc: p.totalPagesInDoc,
                    rotation: p.rotation || 0
                });
            } else {
                const imgBlob = p.imgElement && p.imgElement.src ? await urlToBlobSafe(p.imgElement.src) : null;
                pages.push({
                    id: p.id,
                    type: 'image',
                    sourceName: p.sourceName,
                    origBytes: p.origBytes,
                    width: p.width,
                    height: p.height,
                    thumbUrl: p.thumbUrl,
                    imgBlob,
                    rotation: p.rotation || 0
                });
            }
        }
        return await window.ImagePDFEditorDB.saveEditorData(EDITOR_SESSION_KEYS.pdfopt, {
            tabId: getEditorTabId(),
            sourceFiles,
            pages,
            activeIdx: pdfOptActiveIdx,
            pdfMode: PDF_MODE,
            controls: {
                qualPreset: document.getElementById('pdfQualPreset')?.value ?? 'ebook',
                jpegQual: document.getElementById('pdfJpegQual')?.value ?? '0.75',
                targetVal: document.getElementById('pdfTargetVal')?.value ?? '',
                targetUnit: document.getElementById('pdfTargetUnit')?.value ?? 'KB',
                docProtection: document.getElementById('pdfDocProtection')?.checked !== false,
                incDpi: document.getElementById('pdfIncDpi')?.value ?? '300',
                incJpegQual: document.getElementById('pdfIncJpegQual')?.value ?? '1.0',
                incTargetVal: document.getElementById('pdfIncTargetVal')?.value ?? '',
                incTargetUnit: document.getElementById('pdfIncTargetUnit')?.value ?? 'KB'
            },
            timestamp: Date.now()
        });
    } catch (e) {
        console.warn('savePdfOptSession warning:', e);
        return false;
    }
}

async function restorePdfOptSession() {
    if (!window.ImagePDFEditorDB || pdfOptPages.length > 0) return false;
    try {
        const saved = await window.ImagePDFEditorDB.getEditorData(EDITOR_SESSION_KEYS.pdfopt);
        if (!saved || !Array.isArray(saved.pages) || !saved.pages.length || !matchesEditorTab(saved)) return false;

        await new Promise((resolve) => {
            ensurePdfLibs(async (libErr) => {
                if (libErr) { resolve(); return; }
                _restoringEditorSession = true;
                try {
                    const loadedDocs = new Map();
                    if (saved.sourceFiles) {
                        for (const [key, entry] of Object.entries(saved.sourceFiles)) {
                            if (entry && entry.blob) {
                                _pdfOptSourceBlobs.set(key, entry);
                                try {
                                    const buf = await entry.blob.arrayBuffer();
                                    const doc = await loadPdfDocumentSafe(buf, entry.name || 'document.pdf');
                                    loadedDocs.set(key, doc);
                                } catch (pdfErr) {
                                    console.warn('restorePdfOptSession PDF load error:', pdfErr);
                                }
                            }
                        }
                    }

                    const restored = [];
                    for (const p of saved.pages) {
                        if (p.type === 'pdf') {
                            const pdfDoc = loadedDocs.get(p.sourceKey);
                            if (!pdfDoc) continue;
                            restored.push({
                                id: p.id,
                                type: 'pdf',
                                sourceKey: p.sourceKey,
                                sourceName: p.sourceName,
                                origBytes: p.origBytes,
                                width: p.width,
                                height: p.height,
                                thumbUrl: p.thumbUrl,
                                pdfDoc,
                                pdfPageNum: p.pdfPageNum,
                                totalPagesInDoc: p.totalPagesInDoc,
                                rotation: p.rotation || 0
                            });
                        } else if (p.imgBlob) {
                            const u = await blobToDataUrlAsync(p.imgBlob);
                            const img = await new Promise((res) => {
                                const im = new Image();
                                im.onload = () => res(im);
                                im.onerror = () => res(null);
                                im.src = u;
                            });
                            if (!img) continue;
                            restored.push({
                                id: p.id,
                                type: 'image',
                                sourceName: p.sourceName,
                                origBytes: p.origBytes,
                                width: p.width,
                                height: p.height,
                                thumbUrl: p.thumbUrl || u,
                                imgElement: img,
                                rotation: p.rotation || 0
                            });
                        }
                    }

                    if (restored.length) {
                        pdfOptPages = restored;
                        pdfOptActiveIdx = Math.max(0, Math.min(saved.activeIdx || 0, pdfOptPages.length - 1));
                        const c = saved.controls || {};
                        const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = v; };
                        setVal('pdfQualPreset', c.qualPreset);
                        setVal('pdfJpegQual', c.jpegQual);
                        setVal('pdfTargetVal', c.targetVal);
                        setVal('pdfTargetUnit', c.targetUnit);
                        const dp = document.getElementById('pdfDocProtection');
                        if (dp && c.docProtection !== undefined) dp.checked = !!c.docProtection;
                        setVal('pdfIncDpi', c.incDpi);
                        setVal('pdfIncJpegQual', c.incJpegQual);
                        setVal('pdfIncTargetVal', c.incTargetVal);
                        setVal('pdfIncTargetUnit', c.incTargetUnit);

                        if (saved.pdfMode === 'increase' || saved.pdfMode === 'compress') {
                            PDF_MODE = saved.pdfMode;
                            const tabBtn = document.querySelector(`#pdfModeTabs .sm-tab:${PDF_MODE === 'increase' ? 'last-child' : 'first-child'}`);
                            document.querySelectorAll('#pdfModeTabs .sm-tab').forEach(b => b.classList.remove('active'));
                            if (tabBtn) tabBtn.classList.add('active');
                            const cs = document.getElementById('pdfCompressSettings');
                            const is = document.getElementById('pdfIncreaseSettings');
                            if (cs) cs.style.display = PDF_MODE === 'compress' ? '' : 'none';
                            if (is) is.style.display = PDF_MODE === 'increase' ? '' : 'none';
                        }

                        renderPdfOptPages();
                        updatePdfEstimate();
                    }
                } finally {
                    _restoringEditorSession = false;
                    resolve();
                }
            });
        });
        return true;
    } catch (e) {
        _restoringEditorSession = false;
        console.warn('restorePdfOptSession warning:', e);
        return false;
    }
}

async function savePdfWatermarkSession() {
    if (!window.ImagePDFEditorDB || _restoringEditorSession) return false;
    if (!pdfWmState.rawPdfBytes && !pdfWmState.imgFileBytes) return false;
    try {
        const pdfBlob = pdfWmState.rawPdfBytes
            ? new Blob([pdfWmState.rawPdfBytes], { type: 'application/pdf' })
            : null;
        const logoBlob = pdfWmState.imgFileBytes
            ? new Blob([pdfWmState.imgFileBytes], { type: pdfWmState.imgFileType || 'image/png' })
            : null;

        return await window.ImagePDFEditorDB.saveEditorData(EDITOR_SESSION_KEYS.pdfwm, {
            tabId: getEditorTabId(),
            pdfBlob,
            pdfName: pdfWmState.file ? pdfWmState.file.name : 'Document.pdf',
            currentPage: pdfWmState.currentPage || 1,
            activeTab: pdfWmState.activeTab || 'text',
            layout: pdfWmState.layout || 'single',
            anchor: pdfWmState.anchor || 'center',
            gridDensity: parseInt(document.getElementById('pdfWmGridDensity')?.value, 10) || pdfWmState.gridDensity || 3,
            logoBlob,
            logoType: pdfWmState.imgFileType || null,
            logoName: pdfWmState.imgName || '',
            controls: {
                text: document.getElementById('pdfWmText')?.value ?? 'SMARTVLETOOL',
                fontSize: document.getElementById('pdfWmFontSize')?.value ?? '40',
                imageScale: document.getElementById('pdfWmImageScale')?.value ?? '30',
                autoAdjust: document.getElementById('pdfWmAutoAdjust')?.checked !== false,
                angle: document.getElementById('pdfWmAngle')?.value ?? '45',
                opacity: document.getElementById('pdfWmOpacity')?.value ?? '40',
                color: document.getElementById('pdfWmColor')?.value ?? '#475569',
                pageScope: document.getElementById('pdfWmPageScope')?.value ?? 'all',
                customRange: document.getElementById('pdfWmCustomRange')?.value ?? ''
            },
            timestamp: Date.now()
        });
    } catch (e) {
        console.warn('savePdfWatermarkSession warning:', e);
        return false;
    }
}

async function restorePdfWatermarkSession() {
    if (!window.ImagePDFEditorDB || pdfWmState.rawPdfBytes) return false;
    try {
        const saved = await window.ImagePDFEditorDB.getEditorData(EDITOR_SESSION_KEYS.pdfwm);
        if (!saved || (!saved.pdfBlob && !saved.logoBlob) || !matchesEditorTab(saved)) return false;

        await new Promise((resolve) => {
            ensurePdfWatermarkLibs(async (libErr) => {
                if (libErr) { resolve(); return; }
                _restoringEditorSession = true;
                try {
                    const c = saved.controls || {};
                    const setVal = (id, v) => { const el = document.getElementById(id); if (el && v !== undefined) el.value = v; };
                    setVal('pdfWmText', c.text);
                    setVal('pdfWmFontSize', c.fontSize);
                    const fsv = document.getElementById('pdfWmFontSizeVal'); if (fsv && c.fontSize !== undefined) fsv.textContent = c.fontSize + ' pt';
                    setVal('pdfWmImageScale', c.imageScale);
                    const isv = document.getElementById('pdfWmImageScaleVal'); if (isv && c.imageScale !== undefined) isv.textContent = c.imageScale + '%';
                    setVal('pdfWmGridDensity', String(saved.gridDensity || 3));
                    const gdv = document.getElementById('pdfWmGridVal'); if (gdv) gdv.textContent = `${saved.gridDensity || 3} × ${saved.gridDensity || 3}`;
                    const autoEl = document.getElementById('pdfWmAutoAdjust');
                    if (autoEl && c.autoAdjust !== undefined) autoEl.checked = !!c.autoAdjust;
                    setVal('pdfWmAngle', c.angle);
                    setPdfWatermarkAnglePreset(c.angle ?? 45);
                    setVal('pdfWmOpacity', c.opacity);
                    const opv = document.getElementById('pdfWmOpacityVal'); if (opv && c.opacity !== undefined) opv.textContent = c.opacity + '%';
                    if (c.color) setPdfWatermarkColorSwatch(c.color);
                    setVal('pdfWmPageScope', c.pageScope);
                    setVal('pdfWmCustomRange', c.customRange);
                    togglePdfWmCustomRange();

                    if (saved.logoBlob) {
                        const logoBytes = new Uint8Array(await saved.logoBlob.arrayBuffer());
                        const logoUrl = await blobToDataUrlAsync(saved.logoBlob);
                        const logoImg = await new Promise((res) => {
                            const im = new Image();
                            im.onload = () => res(im);
                            im.onerror = () => res(null);
                            im.src = logoUrl;
                        });
                        if (logoImg) {
                            pdfWmState.imgFileBytes = logoBytes;
                            pdfWmState.imgFileType = saved.logoType || saved.logoBlob.type || 'image/png';
                            pdfWmState.imgElement = logoImg;
                            pdfWmState.imgName = saved.logoName || 'logo.png';
                            const logoBar = document.getElementById('pdfWmLogoBar');
                            const thumb = document.getElementById('pdfWmLogoPreviewImg');
                            const logoNameEl = document.getElementById('pdfWmLogoName');
                            if (thumb) thumb.src = logoUrl;
                            if (logoNameEl) logoNameEl.textContent = pdfWmState.imgName;
                            if (logoBar) logoBar.style.display = 'flex';
                        }
                    }

                    setPdfWatermarkAnchor(saved.anchor || 'center');
                    setPdfWatermarkLayout(saved.layout || 'single');
                    setPdfWatermarkTab(saved.activeTab || 'text');

                    if (saved.pdfBlob) {
                        const rawBytes = new Uint8Array(await saved.pdfBlob.arrayBuffer());
                        const pdfDoc = await loadPdfDocumentSafe(rawBytes.slice(0), saved.pdfName || 'Document.pdf');
                        let restoredFile;
                        try {
                            restoredFile = new File([saved.pdfBlob], saved.pdfName || 'Document.pdf', { type: 'application/pdf' });
                        } catch (_) {
                            restoredFile = { name: saved.pdfName || 'Document.pdf', size: saved.pdfBlob.size, type: 'application/pdf' };
                        }
                        pdfWmState.file = restoredFile;
                        pdfWmState.rawPdfBytes = rawBytes;
                        pdfWmState.pdfDoc = pdfDoc;
                        pdfWmState.currentPage = Math.max(1, Math.min(pdfDoc.numPages || 1, saved.currentPage || 1));
                        pdfWmState.basePageCanvas = null;
                        pdfWmState.cachedPageDoc = null;
                        pdfWmState.cachedPageNum = 0;
                        renderPdfWatermarkStageState();
                    }
                } catch (e) {
                    console.warn('restorePdfWatermarkSession error:', e);
                } finally {
                    _restoringEditorSession = false;
                    resolve();
                }
            });
        });
        return true;
    } catch (e) {
        _restoringEditorSession = false;
        console.warn('restorePdfWatermarkSession outer error:', e);
        return false;
    }
}

function getSessionKindForTool(toolId) {
    if (toolId === 'img2pdf') return 'img2pdf';
    if (toolId === 'pdfcompress') return 'pdfopt';
    if (toolId === 'pdfwatermark') return 'pdfwm';
    return 'editor';
}

async function restoreSessionForTool(toolId) {
    if (!window.ImagePDFEditorDB) return;
    const kind = getSessionKindForTool(toolId);
    if (_editorRestoredKinds.has(kind)) return;
    _editorRestoredKinds.add(kind);
    if (kind === 'img2pdf') {
        await restoreImg2PdfSession();
    } else if (kind === 'pdfopt') {
        await restorePdfOptSession();
    } else if (kind === 'pdfwm') {
        await restorePdfWatermarkSession();
    } else {
        await restoreEditorMainSession();
    }
}
window.restoreSessionForTool = restoreSessionForTool;

async function restoreAllEditorSessions() {
    if (!window.ImagePDFEditorDB) return;
    await restoreSessionForTool(TOOL);
}

window.clearAllEditorSessions = async function() {
    deleteEditorImage();
    clearImg2Pdf();
    clearPdfOptPages();
    resetPdfWatermarkTool(true);
    if (window.ImagePDFEditorDB && typeof window.ImagePDFEditorDB.deleteEditorData === 'function') {
        await Promise.all(Object.values(EDITOR_SESSION_KEYS).map(k => window.ImagePDFEditorDB.deleteEditorData(k)));
    }
};

// ═══ CONTEXT MENU HELPERS: RESET & CLEAR FOR EDITOR / PDF TOOLS ═══
window.hasEditorToolWork = function(scopeTool) {
    const t = scopeTool || TOOL;
    if (t === 'img2pdf') return img2pdfFiles.length > 0;
    if (t === 'pdfcompress') return pdfOptPages.length > 0 || !!PDF_RESULT;
    if (t === 'pdfwatermark') return !!pdfWmState.pdfDoc || !!pdfWmState.imgFileBytes;
    return !!IMG;
};

window.resetActiveEditorTool = function(scopeTool) {
    const t = scopeTool || TOOL;
    if (t === 'img2pdf') {
        img2pdfFiles.forEach(item => { item.rotation = 0; });
        const ps = document.getElementById('i2pPageSize'); if (ps) ps.value = 'a4';
        const or = document.getElementById('i2pOrientation'); if (or) or.value = 'auto';
        const mg = document.getElementById('i2pMargin'); if (mg) mg.value = '0';
        const q = document.getElementById('i2pQuality'); if (q) q.value = '0.92';
        const pn = document.getElementById('i2pPageNum'); if (pn) pn.value = 'no';
        const tv = document.getElementById('i2pTargetVal'); if (tv) tv.value = '';
        const tu = document.getElementById('i2pTargetUnit'); if (tu) tu.value = 'KB';
        const dp = document.getElementById('i2pDocProtection'); if (dp) dp.checked = true;
        const st = document.getElementById('i2pStats'); if (st) st.style.display = 'none';
        renderImg2PdfList();
        scheduleEditorSessionSave('img2pdf', 200);
        showEditorStatus('↺ Images to PDF settings & rotations reset to defaults.', 'info');
        return;
    }
    if (t === 'pdfcompress') {
        pdfOptPages.forEach(item => { item.rotation = 0; });
        PDF_RESULT = null;
        const qp = document.getElementById('pdfQualPreset'); if (qp) qp.value = 'ebook';
        const jq = document.getElementById('pdfJpegQual'); if (jq) jq.value = '0.75';
        const tv = document.getElementById('pdfTargetVal'); if (tv) tv.value = '';
        const tu = document.getElementById('pdfTargetUnit'); if (tu) tu.value = 'KB';
        const idpi = document.getElementById('pdfIncDpi'); if (idpi) idpi.value = '300';
        const ij = document.getElementById('pdfIncJpegQual'); if (ij) ij.value = '1.0';
        const itv = document.getElementById('pdfIncTargetVal'); if (itv) itv.value = '';
        const itu = document.getElementById('pdfIncTargetUnit'); if (itu) itu.value = 'KB';
        const dp = document.getElementById('pdfDocProtection'); if (dp) dp.checked = true;
        const rc = document.getElementById('pdfResultCard'); if (rc) rc.style.display = 'none';
        const pw = document.getElementById('pdfProcessWrap'); if (pw) pw.style.display = 'none';
        renderPdfOptPages();
        updatePdfEstimate();
        scheduleEditorSessionSave('pdfopt', 200);
        showEditorStatus('↺ PDF Optimizer settings & rotations reset to defaults.', 'info');
        return;
    }
    if (t === 'pdfwatermark') {
        resetPdfWatermarkTool(false);
        return;
    }
    if (IMG) {
        resetEditorImage();
    } else {
        const tkb = document.getElementById('targetKB'); if (tkb) tkb.value = '';
        const qs = document.getElementById('qualSlider'); if (qs) { qs.value = 80; const qv = document.getElementById('qualVal'); if (qv) qv.textContent = '80%'; }
        const itkb = document.getElementById('targetIncKB'); if (itkb) itkb.value = '';
        showEditorStatus('↺ Image Editor controls reset to initial state.', 'info');
    }
};

window.clearActiveEditorWork = function(scopeTool) {
    const t = scopeTool || TOOL;
    if (t === 'img2pdf') {
        clearImg2Pdf();
        return;
    }
    if (t === 'pdfcompress') {
        clearPdfOptPages();
        return;
    }
    if (t === 'pdfwatermark') {
        resetPdfWatermarkTool(true);
        return;
    }
    if (IMG) {
        deleteEditorImage();
    } else {
        updateImageInfoBar(null, null, '', null);
    }
};

