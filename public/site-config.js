/**
 * SMART VLE TOOL - Centralized Site Config, Shared DB/Storage & On-Demand Library Loader
 * Production Domain: https://smartvletool.in
 */

(function () {
    const SITE_CONFIG = {
        PRODUCTION_DOMAIN: 'https://smartvletool.in',

        // Brand & Application Info:
        SITE_NAME: 'SMART VLE TOOL',
        WEBSITE_NAME: 'smartvletool',
        SITE_TAGLINE: 'Free Online Image Editing & Document Tools for VLEs & Students',
        SUPPORT_EMAIL: 'customer@smartvletool.in',

        getBaseUrl: function () {
            if (this.PRODUCTION_DOMAIN &&
                this.PRODUCTION_DOMAIN !== 'YOUR_DOMAIN_HERE' &&
                !this.PRODUCTION_DOMAIN.includes('YOUR_DOMAIN')) {
                return this.PRODUCTION_DOMAIN.replace(/\/+$/, '');
            }
            if (typeof window !== 'undefined' && window.location && window.location.origin) {
                return window.location.origin;
            }
            return 'https://smartvletool.in';
        },

        getCanonicalUrl: function (path) {
            const base = this.getBaseUrl();
            const cleanPath = (path || '/').startsWith('/') ? path : '/' + path;
            return base + cleanPath;
        },

        syncMetaAndSchema: function () {
            const baseUrl = this.getBaseUrl();
            if (!baseUrl) return;

            const canonicalLink = document.querySelector('link[rel="canonical"]');
            if (canonicalLink) {
                const currentHref = canonicalLink.getAttribute('href') || '';
                if (currentHref.includes('YOUR_DOMAIN') || currentHref.includes('monucomputers.com')) {
                    canonicalLink.setAttribute('href', this.getCanonicalUrl(window.location.pathname));
                }
            }

            const ogUrl = document.querySelector('meta[property="og:url"]');
            if (ogUrl) {
                const currentContent = ogUrl.getAttribute('content') || '';
                if (currentContent.includes('YOUR_DOMAIN') || currentContent.includes('monucomputers.com')) {
                    ogUrl.setAttribute('content', this.getCanonicalUrl(window.location.pathname));
                }
            }

            document.querySelectorAll('script[type="application/ld+json"]').forEach(function (script) {
                try {
                    const text = script.textContent;
                    if (text && (text.includes('monucomputers.com') || text.includes('YOUR_DOMAIN_HERE'))) {
                        script.textContent = text.replace(/https:\/\/(?:monucomputers\.com|YOUR_DOMAIN_HERE)/g, baseUrl);
                    }
                } catch (_) {}
            });
        }
    };

    window.MONU_SITE_CONFIG = SITE_CONFIG;
    window.MONU_CONFIG = SITE_CONFIG;

    // ═══ TAB-SCOPED SESSION HELPER (Prevents closed-tab/incognito stale image restore in new tabs) ═══
    if (!window.MonuTabSession) {
        const TAB_SESSION_STORAGE_KEY = 'svt_tab_session_id';
        let _cachedTabId = null;
        window.MonuTabSession = {
            storageKey: TAB_SESSION_STORAGE_KEY,
            getTabId: function () {
                if (_cachedTabId) return _cachedTabId;
                try {
                    const existing = window.sessionStorage.getItem(TAB_SESSION_STORAGE_KEY);
                    if (existing) {
                        _cachedTabId = existing;
                        return _cachedTabId;
                    }
                    const nextId = 'tab_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
                    window.sessionStorage.setItem(TAB_SESSION_STORAGE_KEY, nextId);
                    _cachedTabId = nextId;
                    return _cachedTabId;
                } catch (_) {
                    _cachedTabId = 'tab_mem_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
                    return _cachedTabId;
                }
            },
            matchesCurrentTab: function (saved) {
                if (!saved || typeof saved !== 'object' || !saved.tabId) return false;
                return saved.tabId === this.getTabId();
            }
        };
        try {
            window.MonuTabSession.getTabId();
        } catch (_) {}
    }

    // ═══ SHARED INDEXEDDB STORAGE WRAPPERS (Preserved Schemas) ═══
    if (!window.DocIDStudioDB) {
        window.DocIDStudioDB = {
            dbName: 'Monu_DocIDStudio_DB',
            version: 2,
            db: null,
            init: function () {
                if (this.db) return Promise.resolve(this.db);
                const self = this;
                return new Promise(function (resolve, reject) {
                    if (typeof indexedDB === 'undefined') {
                        return reject(new Error('IndexedDB unavailable'));
                    }
                    const req = indexedDB.open(self.dbName, self.version);
                    req.onupgradeneeded = function (e) {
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
                    req.onsuccess = function (e) {
                        self.db = e.target.result;
                        resolve(self.db);
                    };
                    req.onerror = function (e) { reject(e.target.error); };
                });
            },
            put: async function (storeName, data) {
                try {
                    const db = await this.init();
                    return new Promise(function (resolve) {
                        const tx = db.transaction(storeName, 'readwrite');
                        tx.objectStore(storeName).put(data);
                        tx.oncomplete = function () { resolve(true); };
                        tx.onerror = function (e) {
                            const err = (e && e.target && e.target.error) || tx.error;
                            console.warn('DocIDStudioDB put error in ' + storeName + ':', err);
                            resolve(false);
                        };
                    });
                } catch (err) {
                    console.warn('DocIDStudioDB put error in ' + storeName + ':', err);
                    return false;
                }
            },
            get: async function (storeName, key) {
                try {
                    const db = await this.init();
                    return new Promise(function (resolve, reject) {
                        const tx = db.transaction(storeName, 'readonly');
                        const req = tx.objectStore(storeName).get(key);
                        req.onsuccess = function () { resolve(req.result || null); };
                        req.onerror = function (e) { reject(e.target.error); };
                    });
                } catch (err) {
                    console.warn('DocIDStudioDB get error in ' + storeName + ':', err);
                    return null;
                }
            },
            delete: async function (storeName, key) {
                try {
                    const db = await this.init();
                    return new Promise(function (resolve) {
                        const tx = db.transaction(storeName, 'readwrite');
                        tx.objectStore(storeName).delete(key);
                        tx.oncomplete = function () { resolve(true); };
                        tx.onerror = function () { resolve(false); };
                    });
                } catch (err) {
                    console.warn('DocIDStudioDB delete error in ' + storeName + ':', err);
                    return false;
                }
            },
            getAll: async function (storeName) {
                try {
                    const db = await this.init();
                    return new Promise(function (resolve) {
                        const tx = db.transaction(storeName, 'readonly');
                        const req = tx.objectStore(storeName).getAll();
                        req.onsuccess = function () { resolve(req.result || []); };
                        req.onerror = function () { resolve([]); };
                    });
                } catch (err) {
                    console.warn('DocIDStudioDB getAll error in ' + storeName + ':', err);
                    return [];
                }
            }
        };
    }

    if (!window.ImagePDFEditorDB) {
        window.ImagePDFEditorDB = {
            dbName: 'Monu_ImagePDFEditor_DB',
            version: 1,
            db: null,
            init: function () {
                if (this.db) return Promise.resolve(this.db);
                const self = this;
                return new Promise(function (resolve, reject) {
                    if (typeof indexedDB === 'undefined') {
                        return reject(new Error('IndexedDB unavailable'));
                    }
                    const req = indexedDB.open(self.dbName, self.version);
                    req.onupgradeneeded = function (e) {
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
                    req.onsuccess = function (e) {
                        self.db = e.target.result;
                        resolve(self.db);
                    };
                    req.onerror = function (e) { reject(e.target.error); };
                });
            },
            saveEditorData: async function (key, data) {
                try {
                    const db = await this.init();
                    return new Promise(function (resolve) {
                        const tx = db.transaction('editorProjects', 'readwrite');
                        tx.objectStore('editorProjects').put({ id: key, timestamp: Date.now(), data: data });
                        tx.oncomplete = function () { resolve(true); };
                        tx.onerror = function (e) {
                            const err = (e && e.target && e.target.error) || tx.error;
                            console.warn('ImagePDFEditorDB Save Warning:', err);
                            resolve(false);
                        };
                    });
                } catch (err) {
                    console.warn('ImagePDFEditorDB Save Warning:', err);
                    return false;
                }
            },
            getEditorData: async function (key) {
                try {
                    const db = await this.init();
                    return new Promise(function (resolve, reject) {
                        const tx = db.transaction('editorProjects', 'readonly');
                        const req = tx.objectStore('editorProjects').get(key);
                        req.onsuccess = function () { resolve(req.result ? req.result.data : null); };
                        req.onerror = function (e) { reject(e.target.error); };
                    });
                } catch (err) {
                    console.warn('ImagePDFEditorDB Load Warning:', err);
                    return null;
                }
            },
            deleteEditorData: async function (key) {
                try {
                    const db = await this.init();
                    return new Promise(function (resolve) {
                        const tx = db.transaction('editorProjects', 'readwrite');
                        tx.objectStore('editorProjects').delete(key);
                        tx.oncomplete = function () { resolve(true); };
                        tx.onerror = function () { resolve(false); };
                    });
                } catch (err) {
                    console.warn('ImagePDFEditorDB Delete Warning:', err);
                    return false;
                }
            }
        };
    }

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
                } catch (e) {
                    console.warn('DocIDStudioDB summary read error:', e);
                }
                try {
                    if (window.ImagePDFEditorDB) {
                        const db = await window.ImagePDFEditorDB.init();
                        const tx = db.transaction('editorProjects', 'readonly');
                        const req = tx.objectStore('editorProjects').getAll();
                        const records = await new Promise(function (r) {
                            req.onsuccess = function () { r(req.result || []); };
                            req.onerror = function () { r([]); };
                        });
                        editorProjectCount = records.filter(function (rec) {
                            if (!rec || !rec.data) return false;
                            if (rec.id === 'editor_active_session') return !!(rec.data.origBlob || rec.data.currentBlob);
                            if (rec.id === 'editor_img2pdf_session') return Array.isArray(rec.data.items) && rec.data.items.length > 0;
                            if (rec.id === 'editor_pdfopt_session') return Array.isArray(rec.data.pages) && rec.data.pages.length > 0;
                            if (rec.id === 'editor_pdfwm_session') return !!(rec.data.pdfBlob);
                            if (rec.id === 'passport_active_session') return !!(rec.data.origBlob);
                            return false;
                        }).length;
                    }
                } catch (e) {
                    console.warn('ImagePDFEditorDB summary read error:', e);
                }
                return { docCount: docCount, idSetCount: idSetCount, editorProjectCount: editorProjectCount };
            },
            async getDetailedStorageSummary() {
                const base = await this.getStorageSummary();
                const prefKeys = [];
                try {
                    for (let i = 0; i < localStorage.length; i++) {
                        const k = localStorage.key(i);
                        if (k && /^(smartvle|monu|svt|passport|doc|idcard|editor)/i.test(k)) {
                            prefKeys.push(k);
                        }
                    }
                } catch (_) {}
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
                            await new Promise(function (res, rej) {
                                const tx = db.transaction('documentData', 'readwrite');
                                tx.objectStore('documentData').clear();
                                tx.oncomplete = res;
                                tx.onerror = function (e) { rej(e.target.error); };
                            });
                        }
                        if (typeof window._resetDocMemoryState === 'function') {
                            window._resetDocMemoryState();
                        }
                        cleared.push('Document Studio saved session');
                    } catch (_) {
                        failures.push('Document Studio storage');
                    }
                }

                if (cfg.idSets) {
                    try {
                        if (window.DocIDStudioDB) {
                            const db = await window.DocIDStudioDB.init();
                            await new Promise(function (res, rej) {
                                const tx = db.transaction('idCardData', 'readwrite');
                                tx.objectStore('idCardData').clear();
                                tx.oncomplete = res;
                                tx.onerror = function (e) { rej(e.target.error); };
                            });
                        }
                        if (typeof window._resetIdMemoryState === 'function') {
                            window._resetIdMemoryState();
                        }
                        cleared.push('ID Card Studio saved sets & session');
                    } catch (_) {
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
                            await new Promise(function (res, rej) {
                                const tx = db.transaction('editorProjects', 'readwrite');
                                tx.objectStore('editorProjects').clear();
                                tx.oncomplete = res;
                                tx.onerror = function (e) { rej(e.target.error); };
                            });
                        }
                        cleared.push('Image Editor & Passport Maker saved items');
                    } catch (_) {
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
                        toRemove.forEach(function (k) { localStorage.removeItem(k); });
                        const sessRemove = [];
                        for (let i = 0; i < sessionStorage.length; i++) {
                            const k = sessionStorage.key(i);
                            if (k && /^(smartvle|monu|svt)/i.test(k)) sessRemove.push(k);
                        }
                        sessRemove.forEach(function (k) { sessionStorage.removeItem(k); });
                        cleared.push('Saved preferences');
                    } catch (_) {
                        failures.push('Website preferences');
                    }
                }

                return {
                    success: failures.length === 0,
                    cleared: cleared,
                    failures: failures
                };
            },
            async clearAllData() {
                const failures = [];
                try {
                    if (window.DocIDStudioDB && window.DocIDStudioDB.db) {
                        try { window.DocIDStudioDB.db.close(); } catch (_) {}
                        window.DocIDStudioDB.db = null;
                    }
                    if (window.ImagePDFEditorDB && window.ImagePDFEditorDB.db) {
                        try { window.ImagePDFEditorDB.db.close(); } catch (_) {}
                        window.ImagePDFEditorDB.db = null;
                    }
                    const db1 = await new Promise(function (r) {
                        const req = indexedDB.deleteDatabase('Monu_DocIDStudio_DB');
                        req.onsuccess = function () { r(true); };
                        req.onerror = function () { r(false); };
                        req.onblocked = function () { r(false); };
                    });
                    const db2 = await new Promise(function (r) {
                        const req = indexedDB.deleteDatabase('Monu_ImagePDFEditor_DB');
                        req.onsuccess = function () { r(true); };
                        req.onerror = function () { r(false); };
                        req.onblocked = function () { r(false); };
                    });
                    if (!db1 || !db2) failures.push('IndexedDB cache deletion');
                } catch (e) {
                    failures.push('IndexedDB error: ' + e.message);
                }

                try {
                    localStorage.clear();
                    sessionStorage.clear();
                } catch (_) {
                    failures.push('LocalStorage/SessionStorage clear error');
                }

                try {
                    if ('caches' in window) {
                        const keys = await caches.keys();
                        await Promise.all(keys.map(function (key) { return caches.delete(key); }));
                    }
                } catch (_) {
                    failures.push('Cache Storage clear error');
                }

                try {
                    if (typeof window._resetAllDocIdMemoryState === 'function') {
                        await window._resetAllDocIdMemoryState();
                    }
                    if (typeof window.clearAllEditorSessions === 'function') {
                        await window.clearAllEditorSessions();
                    }
                    if (typeof window.clearSavedPassportSession === 'function') {
                        await window.clearSavedPassportSession();
                    } else if (typeof window.clearPassportWork === 'function') {
                        window.clearPassportWork();
                    }
                } catch (e) {
                    console.warn('UI state reset note:', e);
                }

                if (failures.length === 0) {
                    return {
                        success: true,
                        details: 'All locally stored documents, ID card sets, editor projects, LocalStorage entries, and Service Worker caches have been deleted.'
                    };
                }
                return {
                    success: false,
                    details: 'Could not completely clear: ' + failures.join(', ')
                };
            }
        };
    }

    // ═══ SHARED ON-DEMAND SCRIPT & CDN LIBRARY LOADER ═══
    const CDN_URLS = {
        OPENCV: 'https://docs.opencv.org/4.5.4/opencv.js',
        JSPDF: 'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js',
        PDFJS: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.min.js',
        PDFJS_WORKER: 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/2.16.105/pdf.worker.min.js',
        PDFLIB: 'https://cdnjs.cloudflare.com/ajax/libs/pdf-lib/1.17.1/pdf-lib.min.js',
        MEDIAPIPE_BG: '/assets/aistudio/bk_remove_js_ec9f57e0.js'
    };

    const FEATURE_SCRIPTS = {
        doc: ['/script.js?v=20261213b'],
        editor: [
            '/browser-image-compression.js',
            '/smart-optimizer.js?v=20261118d',
            '/script.js?v=20261213b',
            '/editor.js?v=20261213b'
        ],
        passport: ['/passport-maker.js?v=20261213a'],
        routeGuides: ['/route-guides.js?v=20261202a'],
        videos: ['/videos-config.js?v=20261118a', '/tutorial-videos.js?v=20261114'],
        contextMenu: ['/context-menu.js?v=20261119d']
    };

    const _inFlightScripts = new Map();
    const _loadedScripts = new Set();
    const _inFlightFeatures = new Map();

    function stripQuery(url) {
        return String(url || '').split('?')[0];
    }

    function isUrlMarkedLoaded(url) {
        const clean = stripQuery(url);
        if (_loadedScripts.has(clean)) return true;
        if (clean === stripQuery(CDN_URLS.OPENCV)) {
            return !!(window.cv && window.cv.Mat);
        }
        if (clean === stripQuery(CDN_URLS.JSPDF)) {
            return !!(window.jspdf && window.jspdf.jsPDF);
        }
        if (clean === stripQuery(CDN_URLS.PDFJS)) {
            return !!window.pdfjsLib;
        }
        if (clean === stripQuery(CDN_URLS.PDFLIB)) {
            return !!window.PDFLib;
        }
        if (clean === stripQuery(CDN_URLS.MEDIAPIPE_BG)) {
            if (window.MediaPipeTasks && window.MediaPipeTasks.ImageSegmenter) return true;
            if (typeof self !== 'undefined' && Array.isArray(self.webpackChunk_N_E)) {
                return self.webpackChunk_N_E.some(function (ch) { return ch && ch[1] && ch[1][46333]; });
            }
            return false;
        }
        if (clean === '/script.js') return typeof window.switchMode === 'function';
        if (clean === '/editor.js') return typeof window.switchTool === 'function';
        if (clean === '/passport-maker.js') return typeof window.renderPassportCanvas === 'function';
        if (clean === '/browser-image-compression.js') return typeof window.imageCompression === 'function';
        if (clean === '/smart-optimizer.js') return !!window.SmartOptimizationEngine;
        if (clean === '/route-guides.js') return !!window.SMARTVLE_ROUTE_GUIDES;
        if (clean === '/context-menu.js') return !!window.__svtContextMenuInit;
        return false;
    }

    function loadScriptOnce(url, opts) {
        const options = opts || {};
        const cleanUrl = stripQuery(url);
        const readyCheck = typeof options.readyCheck === 'function' ? options.readyCheck : null;
        const timeoutMs = Number(options.timeoutMs) > 0 ? Number(options.timeoutMs) : 20000;
        const forceRetry = !!options.forceRetry;

        if (!forceRetry && isUrlMarkedLoaded(url) && (!readyCheck || readyCheck())) {
            _loadedScripts.add(cleanUrl);
            return Promise.resolve(true);
        }

        if (!forceRetry && _inFlightScripts.has(cleanUrl)) {
            return _inFlightScripts.get(cleanUrl);
        }

        if (forceRetry) {
            _inFlightScripts.delete(cleanUrl);
            _loadedScripts.delete(cleanUrl);
            if (typeof document !== 'undefined') {
                document.querySelectorAll('script[data-svt-src="' + cleanUrl + '"]').forEach(function (node) {
                    if (node.parentNode) node.parentNode.removeChild(node);
                });
            }
        }

        const p = new Promise(function (resolve, reject) {
            if (typeof document === 'undefined' || !document.head) {
                reject(new Error('Document unavailable to load script: ' + url));
                return;
            }

            let settled = false;
            let timer = null;
            let readyPoll = null;
            const scriptEl = document.createElement('script');

            function cleanup() {
                if (timer) { clearTimeout(timer); timer = null; }
                if (readyPoll) { clearInterval(readyPoll); readyPoll = null; }
            }

            function succeed() {
                if (settled) return;
                settled = true;
                cleanup();
                _loadedScripts.add(cleanUrl);
                _inFlightScripts.delete(cleanUrl);
                resolve(true);
            }

            function fail(err) {
                if (settled) return;
                settled = true;
                cleanup();
                _inFlightScripts.delete(cleanUrl);
                if (scriptEl.parentNode) {
                    try { scriptEl.parentNode.removeChild(scriptEl); } catch (_) {}
                }
                reject(err instanceof Error ? err : new Error(String(err || 'Script load failed')));
            }

            timer = setTimeout(function () {
                fail(new Error(options.timeoutMessage || ('Timed out loading ' + cleanUrl + '. Check your network and retry.')));
            }, timeoutMs);

            scriptEl.type = 'text/javascript';
            scriptEl.async = true;
            scriptEl.setAttribute('data-svt-src', cleanUrl);
            const targetSrc = forceRetry
                ? (url + (url.indexOf('?') !== -1 ? '&' : '?') + 'retry=' + Date.now())
                : url;
            scriptEl.src = targetSrc;

            scriptEl.onload = function () {
                if (!readyCheck || readyCheck()) {
                    succeed();
                    return;
                }
                readyPoll = setInterval(function () {
                    if (readyCheck()) {
                        succeed();
                    }
                }, 80);
            };

            scriptEl.onerror = function () {
                fail(new Error(options.errorMessage || ('Failed to load library from ' + cleanUrl + '. Please check your internet connection.')));
            };

            document.head.appendChild(scriptEl);
        });

        _inFlightScripts.set(cleanUrl, p);
        return p;
    }

    const SmartVleLibs = {
        CDN_URLS: CDN_URLS,
        FEATURE_SCRIPTS: FEATURE_SCRIPTS,

        loadOpenCV: function (opts) {
            const options = Object.assign({
                timeoutMs: 25000,
                errorMessage: 'OpenCV.js failed to load from CDN.',
                timeoutMessage: 'OpenCV.js initialization timed out.',
                readyCheck: function () { return typeof window.cv !== 'undefined' && !!window.cv && !!window.cv.Mat; }
            }, opts || {});
            window._cvLoadError = false;
            return loadScriptOnce(CDN_URLS.OPENCV, options).then(function () {
                window._cvLoadError = false;
                return window.cv;
            }).catch(function (err) {
                window._cvLoadError = true;
                throw err;
            });
        },

        loadPdfJs: function (opts) {
            const options = Object.assign({
                timeoutMs: 18000,
                errorMessage: 'PDF.js library failed to load from CDN. Please check your connection and try again.',
                timeoutMessage: 'PDF.js library loading timed out. Please retry.'
            }, opts || {});
            window._pdfjsLoadError = false;
            return loadScriptOnce(CDN_URLS.PDFJS, options).then(function () {
                if (!window.pdfjsLib) {
                    throw new Error('PDF.js initialized without pdfjsLib.');
                }
                window.pdfjsLib.GlobalWorkerOptions.workerSrc = CDN_URLS.PDFJS_WORKER;
                window._pdfjsLoadError = false;
                return window.pdfjsLib;
            }).catch(function (err) {
                window._pdfjsLoadError = true;
                throw err;
            });
        },

        loadJsPDF: function (opts) {
            const options = Object.assign({
                timeoutMs: 18000,
                errorMessage: 'jsPDF library failed to load from CDN. Please check your connection and try again.',
                timeoutMessage: 'jsPDF library loading timed out. Please retry.'
            }, opts || {});
            window._jspdfLoadError = false;
            return loadScriptOnce(CDN_URLS.JSPDF, options).then(function () {
                if (!window.jspdf || !window.jspdf.jsPDF) {
                    throw new Error('jsPDF initialized without jsPDF constructor.');
                }
                window._jspdfLoadError = false;
                return window.jspdf;
            }).catch(function (err) {
                window._jspdfLoadError = true;
                throw err;
            });
        },

        loadPdfLib: function (opts) {
            const options = Object.assign({
                timeoutMs: 18000,
                errorMessage: 'PDF-Lib watermark engine failed to load from CDN. Please check your connection and try again.',
                timeoutMessage: 'PDF-Lib library loading timed out. Please retry.'
            }, opts || {});
            window._pdflibLoadError = false;
            return loadScriptOnce(CDN_URLS.PDFLIB, options).then(function () {
                if (!window.PDFLib) {
                    throw new Error('PDF-Lib initialized without PDFLib global.');
                }
                window._pdflibLoadError = false;
                return window.PDFLib;
            }).catch(function (err) {
                window._pdflibLoadError = true;
                throw err;
            });
        },

        loadPdfLibs: function (opts) {
            return Promise.all([this.loadPdfJs(opts), this.loadJsPDF(opts)]);
        },

        loadPdfWatermarkLibs: function (opts) {
            return Promise.all([this.loadPdfJs(opts), this.loadPdfLib(opts)]);
        },

        loadMediaPipeBgRemover: function (opts) {
            return loadScriptOnce(CDN_URLS.MEDIAPIPE_BG, Object.assign({
                timeoutMs: 20000,
                errorMessage: 'Background removal module failed to load. Please retry.'
            }, opts || {}));
        },

        isFeatureLoaded: function (groupName) {
            const list = FEATURE_SCRIPTS[groupName];
            if (!list || !list.length) return true;
            return list.every(isUrlMarkedLoaded);
        },

        ensureFeature: function (groupName) {
            const list = FEATURE_SCRIPTS[groupName];
            if (!list || !list.length) return Promise.resolve(true);
            if (this.isFeatureLoaded(groupName)) return Promise.resolve(true);
            if (_inFlightFeatures.has(groupName)) return _inFlightFeatures.get(groupName);

            const p = (async function () {
                if (groupName === 'editor') {
                    // Load non-dependent helpers & script.js in parallel first, then editor.js so execution order is deterministic
                    await Promise.all([
                        loadScriptOnce(list[0], { timeoutMs: 25000 }),
                        loadScriptOnce(list[1], { timeoutMs: 25000 }),
                        loadScriptOnce(list[2], { timeoutMs: 25000 })
                    ]);
                    await loadScriptOnce(list[3], { timeoutMs: 25000 });
                } else {
                    for (let i = 0; i < list.length; i++) {
                        await loadScriptOnce(list[i], { timeoutMs: 25000 });
                    }
                }
                return true;
            })().finally(function () {
                _inFlightFeatures.delete(groupName);
            });

            _inFlightFeatures.set(groupName, p);
            return p;
        },

        getRouteFeatureGroup: function (pathname, search) {
            const clean = (pathname || '/').replace(/\/+$/, '') || '/';
            const params = search ? new URLSearchParams(search) : null;
            const toolParam = params ? (params.get('tool') || '') : '';
            const wsParam = params ? (params.get('workspace') || '') : '';

            if (wsParam) {
                const up = wsParam.toUpperCase();
                if (up === 'PASSPORT') return 'passport';
                if (up === 'EDITOR') return 'editor';
                if (up === 'DOC' || up === 'ID') return 'doc';
            }

            if (clean === '/passport-photo-maker') return 'passport';
            if (clean === '/image-to-pdf' || clean === '/pdf-compress') return 'editor';
            if (clean === '/image-compress' || clean === '/photo-resize' || clean === '/image-crop' ||
                clean === '/image-convert' || clean === '/image-adjust' || clean === '/pdf-watermark' ||
                clean === '/image-pdf-editor') {
                return 'editor';
            }
            if (clean === '/document-enhance' || clean === '/id-card-print' || clean === '/id-card-studio') {
                return 'doc';
            }
            if (clean === '/document-studio') {
                if (toolParam === 'img2pdf' || toolParam === 'pdfcompress' || toolParam === 'pdfwatermark') {
                    return 'editor';
                }
                return 'doc';
            }
            return null;
        }
    };

    window.SmartVleLibs = SmartVleLibs;

    // Early background pre-fetch ONLY when landing directly on a studio tool route
    if (typeof window !== 'undefined' && typeof document !== 'undefined') {
        try {
            const params = new URLSearchParams(window.location.search || '');
            const initialPath = params.has('p') ? params.get('p') : (window.location.pathname || '/');
            const initialGroup = SmartVleLibs.getRouteFeatureGroup(initialPath, window.location.search || '');
            if (initialGroup) {
                SmartVleLibs.ensureFeature(initialGroup).catch(function (err) {
                    console.warn('Initial studio script preload error:', err);
                });
            }
        } catch (_) {}

        // Lazy-load custom context menu cleanly on idle or first right-click
        let ctxScheduled = false;
        function scheduleContextMenuLoad() {
            if (ctxScheduled || window.__svtContextMenuInit) return;
            ctxScheduled = true;
            SmartVleLibs.ensureFeature('contextMenu').catch(function () {});
        }

        document.addEventListener('contextmenu', function initialCtxTrap(e) {
            if (window.__svtContextMenuInit) return;
            const t = e.target;
            if (t && t.closest && t.closest('input, textarea, select, [contenteditable="true"]')) return;
            e.preventDefault();
            const clientX = e.clientX;
            const clientY = e.clientY;
            const target = e.target;
            SmartVleLibs.ensureFeature('contextMenu').then(function () {
                if (target && typeof MouseEvent === 'function') {
                    target.dispatchEvent(new MouseEvent('contextmenu', {
                        bubbles: true,
                        cancelable: true,
                        clientX: clientX,
                        clientY: clientY
                    }));
                }
            }).catch(function () {});
        }, { once: true });

        const runIdleCtx = function () {
            if (typeof window.requestIdleCallback === 'function') {
                window.requestIdleCallback(scheduleContextMenuLoad, { timeout: 2000 });
            } else {
                setTimeout(scheduleContextMenuLoad, 1200);
            }
        };

        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', function () {
                SITE_CONFIG.syncMetaAndSchema();
                runIdleCtx();
            });
        } else {
            SITE_CONFIG.syncMetaAndSchema();
            runIdleCtx();
        }
    }
})();
