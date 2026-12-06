/**
 * SMART VLE TOOL - Per-Route Unique Guides, Specification Tables, Tutorials & FAQ Metadata
 * Used statically at build time (vite.config.ts) to give every canonical route genuinely unique
 * editorial content & structured JSON-LD, and dynamically in-browser when switching sub-tools.
 */
(function (root) {
    'use strict';

    function renderGuideHtml(spec) {
        const cardsHtml = spec.cards.map(function (c) {
            const cls = c.fullWidth ? 'tool-info-card full-width' : 'tool-info-card';
            return (
                '<div class="' + cls + '">' +
                    '<div class="tool-info-card-header">' +
                        '<span class="tool-info-card-icon">' + c.icon + '</span>' +
                        '<h4>' + c.title + '</h4>' +
                    '</div>' +
                    c.bodyHtml +
                '</div>'
            );
        }).join('\n');

        let tableHtml = '';
        if (spec.table) {
            const headCols = spec.table.headers.map(function (h) { return '<th>' + h + '</th>'; }).join('');
            const bodyRows = spec.table.rows.map(function (row) {
                return '<tr>' + row.map(function (cell) { return '<td>' + cell + '</td>'; }).join('') + '</tr>';
            }).join('\n');
            tableHtml =
                '<div class="tool-info-card full-width">' +
                    '<div class="tool-info-card-header">' +
                        '<span class="tool-info-card-icon">' + (spec.table.icon || '📊') + '</span>' +
                        '<h4>' + spec.table.title + '</h4>' +
                    '</div>' +
                    (spec.table.intro ? '<p>' + spec.table.intro + '</p>' : '') +
                    '<div class="svt-spec-table-wrap">' +
                        '<table class="svt-spec-table">' +
                            '<thead><tr>' + headCols + '</tr></thead>' +
                            '<tbody>' + bodyRows + '</tbody>' +
                        '</table>' +
                    '</div>' +
                '</div>';
        }

        const stepsHtml = spec.steps.map(function (st, idx) {
            return (
                '<div class="step-card">' +
                    '<div class="step-number-badge">' + (idx + 1) + '</div>' +
                    '<div class="step-content">' +
                        '<h4>' + st.title + '</h4>' +
                        '<p>' + st.desc + '</p>' +
                        (st.tip ? '<div class="step-tip">' + st.tip + '</div>' : '') +
                    '</div>' +
                '</div>'
            );
        }).join('\n');

        const faqsHtml = spec.faqs.map(function (fq, idx) {
            const isFirst = idx === 0;
            return (
                '<div class="faq-item' + (isFirst ? ' active' : '') + '">' +
                    '<button type="button" class="faq-question-btn" aria-expanded="' + (isFirst ? 'true' : 'false') + '">' +
                        '<span>' + fq.q + '</span>' +
                        '<span class="faq-toggle-icon">▼</span>' +
                    '</button>' +
                    '<div class="faq-answer-pane"><p>' + fq.a + '</p></div>' +
                '</div>'
            );
        }).join('\n');

        const relatedHtml = spec.related.map(function (rel) {
            return (
                '<div class="tool-card ' + rel.cardClass + '">' +
                    '<div class="tool-card-icon-wrap">' + rel.icon + '</div>' +
                    '<h3 class="tool-card-title">' + rel.title + '</h3>' +
                    '<p class="tool-card-desc">' + rel.desc + '</p>' +
                    '<div class="tool-card-actions">' +
                        '<a href="' + rel.href + '" class="btn-tool-open" data-link>' + rel.cta + '</a>' +
                    '</div>' +
                '</div>'
            );
        }).join('\n');

        return (
            '<!-- Section 5: Detailed Tool Guide -->\n' +
            '<section class="section-wrapper bg-light">\n' +
            '  <div class="container-wide">\n' +
            '    <div class="section-header">\n' +
            '      <span class="section-tag">' + spec.sectionTag + '</span>\n' +
            '      <h2 class="section-title">' + spec.sectionTitle + '</h2>\n' +
            '      <p class="section-subtitle">' + spec.sectionSubtitle + '</p>\n' +
            '    </div>\n' +
            '    <div class="tool-info-grid">\n' +
                   cardsHtml + '\n' + tableHtml + '\n' +
            '    </div>\n' +
            '  </div>\n' +
            '</section>\n\n' +
            '<!-- Section 6: Step-by-Step Guide (Collapsible) -->\n' +
            '<section class="section-wrapper" id="' + spec.tutorialId + '">\n' +
            '  <div class="container-narrow">\n' +
            '    <details class="tutorial-collapse-card" id="' + spec.collapseId + '">\n' +
            '      <summary class="tutorial-collapse-header">\n' +
            '        <div class="tutorial-collapse-title-group">\n' +
            '          <div class="tutorial-badge-icon">📖</div>\n' +
            '          <div>\n' +
            '            <h3 class="tutorial-collapse-heading">' + spec.tutorialHeading + '</h3>\n' +
            '            <p class="tutorial-collapse-sub">Click to expand our step-by-step workflow (the live tool workspace is ready above)</p>\n' +
            '          </div>\n' +
            '        </div>\n' +
            '        <span class="tutorial-chevron">▼</span>\n' +
            '      </summary>\n' +
            '      <div class="tutorial-collapse-content">\n' +
            '        <div class="tutorial-container">\n' + stepsHtml + '\n</div>\n' +
            '      </div>\n' +
            '    </details>\n' +
            '  </div>\n' +
            '</section>\n\n' +
            '<!-- Section 7: Tool-Specific FAQs -->\n' +
            '<section class="section-wrapper bg-light">\n' +
            '  <div class="container-narrow">\n' +
            '    <div class="section-header">\n' +
            '      <span class="section-tag">Got Questions?</span>\n' +
            '      <h2 class="section-title">' + spec.faqTitle + '</h2>\n' +
            '      <p class="section-subtitle">' + spec.faqSubtitle + '</p>\n' +
            '    </div>\n' +
            '    <div class="faq-list">\n' + faqsHtml + '\n</div>\n' +
            '  </div>\n' +
            '</section>\n\n' +
            '<!-- Section 8: Related Tools -->\n' +
            '<section class="section-wrapper">\n' +
            '  <div class="container-wide">\n' +
            '    <div class="section-header">\n' +
            '      <span class="section-tag">Continue Your Workflow</span>\n' +
            '      <h2 class="section-title">Related Browser Utilities</h2>\n' +
            '      <p class="section-subtitle">Transfer files or open complementary SMART VLE TOOL studios in one click.</p>\n' +
            '    </div>\n' +
            '    <div class="tools-grid" style="grid-template-columns: 1fr 1fr; max-width: 900px; margin: 0 auto;">\n' +
                   relatedHtml + '\n' +
            '    </div>\n' +
            '  </div>\n' +
            '</section>'
        );
    }

    const GUIDES = {
        '/document-enhance': {
            containerId: 'doc-route-editorial',
            sectionTag: 'OpenCV.js Perspective & Enhancement Engine',
            sectionTitle: 'About Document Enhancer',
            sectionSubtitle: 'How 4-corner homography perspective straightening, shadow normalization, and photocopy filters clean mobile scans inside your browser.',
            tutorialId: 'doc-tutorial',
            collapseId: 'tutorial-collapse-doc',
            tutorialHeading: 'How to Clean & Straighten a Document Photo',
            faqTitle: 'Document Enhancer FAQs',
            faqSubtitle: 'Common questions about corner cropping, shadow removal, print filters, and A4 scaling.',
            cards: [
                {
                    icon: '📐',
                    title: 'Perspective Warping vs Ordinary Cropping',
                    fullWidth: true,
                    bodyHtml: '<p>When a paper certificate, affidavit, or mark sheet is photographed at an angle with a phone camera, straight borders turn into converging trapezoids. Regular rectangular crop boxes leave dark desk edges around the page. Document Enhancer solves this using 4 independent corner anchors (Top-Left, Top-Right, Bottom-Right, Bottom-Left) mapped through an OpenCV projective homography matrix (<code>getPerspectiveTransform</code> + <code>warpPerspective</code>), flattening tilted sheets back into crisp rectangular proportions.</p>'
                },
                {
                    icon: '🌓',
                    title: 'Enhancement Modes Compared',
                    bodyHtml: '<ul>' +
                        '<li><strong>Grayscale (Default):</strong> Retains subtle shading of blue ink pens, rubber stamps, and photo seals while strengthening printed text readability.</li>' +
                        '<li><strong>B/W Threshold:</strong> Converts background paper texture into bright clean white and typed text into high-contrast black—ideal for thermal receipts and photocopier-style printouts.</li>' +
                        '<li><strong>Color:</strong> Preserves colored seals, QR codes, and colored graphs while brightening paper backgrounds.</li>' +
                        '<li><strong>Sharpen:</strong> Applies Unsharp Mask edge clarity for slightly soft mobile captures.</li>' +
                        '</ul>'
                },
                {
                    icon: '☁️',
                    title: 'Shadow Removal & Lighting Sliders',
                    bodyHtml: '<ul>' +
                        '<li><strong>Adaptive Shadow Normalization:</strong> Toggling <em>Shadow: ON</em> estimates low-frequency ambient darkness cast by a hand or phone frame and balances page brightness uniformly.</li>' +
                        '<li><strong>Manual Fine-Tuning:</strong> Contrast, Brightness, Saturation, and Sharpness sliders re-render live so faded carbon copies or dim yellow scans become cleanly legible.</li>' +
                        '<li><strong>Orientation Presets:</strong> Rotate sideways captures 90°, 180°, or 270° before aligning corner handles.</li>' +
                        '</ul>'
                },
                {
                    icon: '🖨️',
                    title: 'Calibrated A4 Sheet Print & Export',
                    bodyHtml: '<ul>' +
                        '<li><strong>Interactive A4 Print Modal:</strong> Preview your enhanced scan on a 210 × 297 mm sheet, drag to position, and adjust print scale before printing directly.</li>' +
                        '<li><strong>Batch Gallery Processing:</strong> Upload multiple pages or import a multi-page PDF; adjust each page independently and export every cleaned page sequentially into one PDF.</li>' +
                        '<li><strong>Session Persistence:</strong> Workspace progress stays saved in browser IndexedDB between accidental page refreshes.</li>' +
                        '</ul>'
                },
                {
                    icon: '💡',
                    title: 'Capture Best Practices',
                    bodyHtml: '<ul>' +
                        '<li>Place white sheets on a dark desk or wooden table so all four corners stand out sharply.</li>' +
                        '<li>Shoot near indirect window daylight instead of under a bright bulb that creates harsh phone shadows.</li>' +
                        '<li>Leave a tiny 2 mm paper margin inside corner markers if important signatures sit close to page borders.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '🎛️',
                title: 'Document Filter Mode Selection Guide',
                intro: 'Choose the right preset based on document type and submission purpose:',
                headers: ['Filter Mode', 'Best Document Types', 'Stamp / Photo Retention', 'Typical Output Size'],
                rows: [
                    ['Grayscale (Clean)', 'Forms, affidavits, land records, mark sheets', 'Preserves stamps & seals in crisp gray tones', 'Medium (Ideal for A4 Print)'],
                    ['B/W Threshold', 'Typed letters, receipts, bills, plain forms', 'Turns faint background noise pure white', 'Smallest & sharpest black text'],
                    ['Color Enhance', 'Certificates with color seals, Aadhaar letters, charts', 'Full original color fidelity preserved', 'Slightly larger than grayscale'],
                    ['Sharpen', 'Slightly soft camera shots of small text', 'Boosts letter edge crispness cleanly', 'Balanced clarity & detail']
                ]
            },
            steps: [
                { title: 'Upload Photos or Extract PDF Pages', desc: 'Click "Click or Drop Files" or drag document photos (JPG, PNG, WEBP) or PDFs onto the workspace. Every page loads into the right Gallery roll.', tip: '💡 PDF uploads automatically render each page at high scale so you can straighten skewed scans.' },
                { title: 'Drag the 4 Perspective Corner Handles', desc: 'In the left Original viewport, drag the four circular corner pins onto the true corners of your physical document. Scroll with your mouse wheel to zoom in for exact edge placement.' },
                { title: 'Adjust Rotation & Select Filter Mode', desc: 'Set 90°/180°/270° rotation if sideways, then choose B/W, Grayscale, Color, or Sharpen depending on whether the sheet contains colored seals or plain black text.' },
                { title: 'Enable Shadow Removal & Tune Contrast', desc: 'Click "Shadow: OFF" to turn Shadow Normalization ON for uneven lighting, and fine-tune Contrast, Brightness, and Sharpness sliders while watching the live output canvas.' },
                { title: 'Repeat Across Additional Pages', desc: 'Select page 2, 3, or more from the Gallery strip to frame corners per page, or use batch enhance controls when pages share uniform lighting.' },
                { title: 'Print on A4 or Export Image / PDF', desc: 'Click "Print A4 Sheet" to adjust scale on 210 × 297 mm paper, "Download Image" for JPG/PNG/WEBP output, or "Download PDF" to compile all enhanced pages together.' }
            ],
            faqs: [
                { q: 'How does 4-corner perspective correction fix tilted documents?', a: 'OpenCV.js computes a mathematical projective transformation from your four placed corner markers and warps the quadrilateral paper area into a flat rectangular image.' },
                { q: 'When should I choose B/W Threshold instead of Grayscale?', a: 'Use B/W Threshold for plain black-and-white text letters or bills where you want pure white paper backgrounds. Choose Grayscale or Color when your document includes colored photos, QR codes, or ink stamps.' },
                { q: 'Does Document Enhancer send my certificates or ID copies to a server?', a: 'No. Perspective warping, filtering, shadow removal, and PDF assembly run locally inside your browser using HTML5 Canvas, WebAssembly, and jsPDF.' },
                { q: 'How can I remove phone or hand shadows from a photographed form?', a: 'Turn on the "Shadow" toggle in the Enhancement panel. It samples surrounding paper brightness to flatten dark shadow patches without erasing ink text.' },
                { q: 'Can I clean a multi-page PDF scan in Document Enhancer?', a: 'Yes. Upload your PDF directly; each page is extracted into the Gallery strip so you can straighten corners and brighten every sheet before saving back to PDF.' },
                { q: 'How do I transfer cleaned document pages to Images to PDF or Image Editor?', a: 'Use the studio action buttons or top Document Studio sub-tabs to pass enhanced images across tools seamlessly without re-downloading.' }
            ],
            related: [
                { cardClass: 'doc-studio', icon: '📄', title: 'Images to PDF Compiler', desc: 'Arrange cleaned scans, adjust A4 margins, add page numbers, and target strict portal KB/MB file limits.', href: '/image-to-pdf', cta: 'Open Images to PDF' },
                { cardClass: 'id-card', icon: '🪪', title: 'ID Card Print Studio', desc: 'Crop front and back identity cards cleanly to ISO 85.6 × 53.98 mm proportions on a single A4 page.', href: '/id-card-print', cta: 'Open ID Card Studio' }
            ]
        },

        '/image-to-pdf': {
            containerId: 'doc-route-editorial',
            sectionTag: 'Multi-Page Compilation & Size Targeting',
            sectionTitle: 'About Images to PDF Compiler',
            sectionSubtitle: 'Combine mobile photos, certificates, and mark sheets into properly scaled, ordered multi-page PDFs with exact portal KB/MB targeting.',
            tutorialId: 'doc-tutorial',
            collapseId: 'tutorial-collapse-doc',
            tutorialHeading: 'How to Compile Images into a Sized PDF',
            faqTitle: 'Images to PDF FAQs',
            faqSubtitle: 'Answers regarding page ordering, aspect-ratio preservation, margins, page numbers, and target KB/MB compression.',
            cards: [
                {
                    icon: '📚',
                    title: 'Clean Multi-Page Assembly Without Aspect Distortion',
                    fullWidth: true,
                    bodyHtml: '<p>Government scholarship portals, admission uploads, and KYC portals reject multi-page PDFs when photos are stretched, rotated sideways, or exceed strict KB/MB upload limits. Images to PDF lets you drag-reorder thumbnails, rotate individual pages by 90°, choose between Fit Image, A4, or Letter dimensions, control margin spacing, add optional page numbers, and compile everything cleanly without stretching portrait/landscape aspect ratios.</p>'
                },
                {
                    icon: '🎯',
                    title: 'Target File Size & Text Legibility Protection',
                    bodyHtml: '<ul>' +
                        '<li><strong>Exact KB / MB Target:</strong> Enter limits such as 200 KB, 500 KB, or 2 MB and let the iterative optimizer balance JPEG quality and page DPI automatically.</li>' +
                        '<li><strong>Document &amp; Text Protection:</strong> Keeps an enforced 60% minimum visual clarity floor so small numbers, Aadhaar QR codes, and typed text remain legible instead of turning blurry.</li>' +
                        '<li><strong>Quality Presets:</strong> Pick Maximum Clarity, Balanced Web, or Small File depending on whether you need print archiving or fast portal uploads.</li>' +
                        '</ul>'
                },
                {
                    icon: '📐',
                    title: 'Page Size, Orientation & Margin Controls',
                    bodyHtml: '<ul>' +
                        '<li><strong>Fit to Image vs Standard A4/Letter:</strong> Choose Standard A4 (210 × 297 mm) for uniform printing or Match Image Size to preserve native aspect frames page-by-page.</li>' +
                        '<li><strong>Mixed Orientation Handling:</strong> Auto orientation matches portrait or landscape per image, or force uniform Portrait/Landscape across all sheets.</li>' +
                        '<li><strong>Optional Margins &amp; Numbering:</strong> Add clean 0–20 mm white margins and bottom-center page numbering automatically.</li>' +
                        '</ul>'
                },
                {
                    icon: '🔄',
                    title: 'Batch Reorder & Individual Page Rotation',
                    bodyHtml: '<ul>' +
                        '<li>Drag image cards horizontally or vertically to fix scan sequence before generating the final PDF.</li>' +
                        '<li>Rotate upside-down or landscape camera photos directly on each card thumbnail.</li>' +
                        '<li>Mix JPG, PNG (with white background flattening), WEBP, and BMP sources in one PDF queue.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '📋',
                title: 'Common Portal Multi-Page PDF Upload Reference',
                intro: 'Recommended page count and Target KB settings for reliable document legibility:',
                headers: ['Submission Category', 'Typical Limit', 'Recommended Page Size', 'Suggested Setting'],
                rows: [
                    ['Scholarship / Admission Dossier', '100 KB – 500 KB', 'A4 Portrait', 'Document Text Protection ON + Target KB'],
                    ['PAN / CSC Supporting Proof PDF', 'Up to 300 KB', 'A4 (210 × 297 mm)', 'Balanced 150 DPI + 5 mm margin'],
                    ['Property / Bank Agreement Scan', '1 MB – 5 MB', 'A4 or Match Image', 'High Quality (0.85+) + Page Numbers'],
                    ['Single Mark Sheet / Caste Certificate', '100 KB – 250 KB', 'A4 Portrait', 'Clean scan first in Document Enhancer']
                ]
            },
            steps: [
                { title: 'Add Images to the Queue', desc: 'Click the Images to PDF upload box or drag JPG, PNG, WEBP, or BMP files directly into the workspace.', tip: '💡 Need to straighten shadows first? Clean pages in Document Enhancer then compile here.' },
                { title: 'Reorder & Fix Page Rotation', desc: 'Drag thumbnail cards into the exact document sequence (Page 1, Page 2, etc.) and tap rotate icons on any sideways photo.' },
                { title: 'Pick Paper Format & Orientation', desc: 'Select Standard A4, Letter, or Fit Image Size along with Portrait, Landscape, or Auto orientation.' },
                { title: 'Set Margins & Page Numbers', desc: 'Add clean white borders (for hole-punching or clean printing) and enable optional bottom-center page numbers.' },
                { title: 'Optional Target KB / MB Limit', desc: 'Enter a Target Maximum Size if your portal imposes a strict cap, leaving Document Text Protection enabled.' },
                { title: 'Build & Download Your PDF', desc: 'Click "Create PDF", verify the output size badge, enter your preferred filename, and download immediately.' }
            ],
            faqs: [
                { q: 'Why do images never get vertically squashed or stretched here?', a: 'Each page scales proportionally inside the printable box using exact pixel-to-point ratios and rotation normalization before embedding into jsPDF.' },
                { q: 'What does Document & Text Protection do during Target KB compression?', a: 'It enforces a safe quality floor (around 60% minimum quality) before gently scaling DPI, preventing typed text, marks, and stamps from breaking into JPEG artifacts.' },
                { q: 'Can I combine transparent PNG files with white backgrounds?', a: 'Yes. Transparent PNG backgrounds are automatically composited onto pure white (#FFFFFF) paper so signatures and scans never turn black in PDF.' },
                { q: 'How many images can I combine into one PDF?', a: 'Multiple images can be compiled sequentially in one session; practical upper limits depend only on your device memory and browser tab RAM.' },
                { q: 'Does page reordering change the final PDF page sequence?', a: 'Yes. Whatever left-to-right grid order you arrange in the preview queue is the exact page sequence saved inside the exported PDF.' },
                { q: 'Are my photos uploaded to an external converter server?', a: 'No. Image decoding, canvas resizing, and jsPDF assembly happen entirely in your local browser.' }
            ],
            related: [
                { cardClass: 'doc-studio', icon: '📐', title: 'Document Enhancer', desc: 'Straighten tilted corners and remove phone shadows before compiling pages into PDF.', href: '/document-enhance', cta: 'Open Document Enhancer' },
                { cardClass: 'editor', icon: '🗜️', title: 'PDF Optimizer', desc: 'Reorder, rotate, delete, merge, or compress existing PDF files to strict KB/MB targets.', href: '/pdf-compress', cta: 'Open PDF Optimizer' }
            ]
        },

        '/pdf-compress': {
            containerId: 'doc-route-editorial',
            sectionTag: 'Page Organizer & Precision KB Optimizer',
            sectionTitle: 'About PDF Optimizer (Organize, Merge & Compress)',
            sectionSubtitle: 'Reorder, rotate, delete, merge PDFs and images, and compress or enlarge PDF file sizes directly inside your web browser.',
            tutorialId: 'doc-tutorial',
            collapseId: 'tutorial-collapse-doc',
            tutorialHeading: 'How to Organize & Compress a PDF File',
            faqTitle: 'PDF Optimizer FAQs',
            faqSubtitle: 'Detailed answers on DPI presets, Target KB optimization, PDF merging, and Increase PDF mode.',
            cards: [
                {
                    icon: '🗜️',
                    title: 'Visual Page Organizing + Smart Size Optimization Together',
                    fullWidth: true,
                    bodyHtml: '<p>Often you do not just need a smaller PDF—you need to merge two separate PDFs, remove an unwanted cover page, rotate one sideways certificate by 90°, and then bring the total file size under 200 KB or 500 KB. PDF Optimizer handles visual page organization and calibrated DPI/JPEG compression inside a single browser workflow using PDF.js rendering and jsPDF reconstruction.</p>'
                },
                {
                    icon: '📉',
                    title: 'Compress PDF Mode (72 / 150 / 300 DPI)',
                    bodyHtml: '<ul>' +
                        '<li><strong>Screen (72 DPI):</strong> Aggressive downsizing for lightweight digital previews or very tight KB caps.</li>' +
                        '<li><strong>eBook / Standard (150 DPI):</strong> Best balance between readable portal submissions and compact file weight.</li>' +
                        '<li><strong>Print (300 DPI):</strong> Crisp archival quality while still trimming bloated camera-scanner metadata.</li>' +
                        '<li><strong>Target KB / MB Input:</strong> Automatically steps through safe quality and DPI curves until your PDF fits under your portal limit.</li>' +
                        '</ul>'
                },
                {
                    icon: '📈',
                    title: 'Increase PDF Mode (Min-Size Compliance)',
                    bodyHtml: '<ul>' +
                        '<li>Some verification forms enforce a <em>minimum</em> file size (for example 100 KB–500 KB) and reject tiny compressed PDFs.</li>' +
                        '<li>Switch to <strong>Increase PDF</strong> mode (300 / 450 / 600 DPI presets) to render high-density pages cleanly until the minimum size requirement is satisfied without visual distortion.</li>' +
                        '</ul>'
                },
                {
                    icon: '🗂️',
                    title: 'Merge, Reorder, Rotate & Delete Pages',
                    bodyHtml: '<ul>' +
                        '<li>Load multiple PDF documents and extra JPG/PNG pages into one combined thumbnail strip.</li>' +
                        '<li>Drag cards to rearrange sequence, click individual rotate buttons, rotate all pages at once, or delete blank/duplicate sheets.</li>' +
                        '<li>Supports password-protected PDF unlocking when you supply the document password locally.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '⚙️',
                title: 'PDF DPI Presets & Visual Quality Trade-offs',
                intro: 'Understand what each DPI preset produces for a standard A4 page:',
                headers: ['Preset Mode', 'Resolution (DPI)', 'Best Use Case', 'Text & Scan Clarity'],
                rows: [
                    ['Screen Compress', '72 DPI', 'Tight 50 KB – 150 KB portal forms', 'Readable for large fonts; softer small text'],
                    ['eBook Standard', '150 DPI', 'Scholarships, job applications, email KYC', 'Crisp A4 text with strong file-size reduction'],
                    ['Print Quality', '300 DPI', 'Physical printouts & official archives', 'Sharp small text, signatures, and QR codes'],
                    ['Increase (450/600 DPI)', '450 – 600 DPI', 'Minimum KB/MB threshold compliance', 'Maximum edge density & larger file size']
                ]
            },
            steps: [
                { title: 'Upload One or More PDFs (and Optional Images)', desc: 'Click or drag PDF documents into PDF Optimizer. Every page renders as an interactive thumbnail card showing page number and file origin.' },
                { title: 'Organize, Rotate, or Remove Pages', desc: 'Drag cards into the desired page sequence, click rotate on sideways scans, or delete unnecessary pages before compressing.' },
                { title: 'Choose Compress or Increase Mode', desc: 'Stay on Compress PDF to shrink oversized files, or switch to Increase PDF when a form demands a larger minimum size.' },
                { title: 'Pick DPI Preset & Text Protection', desc: 'Select 72, 150, or 300 DPI and keep Document & Text Protection checked when working with dense typed certificates.' },
                { title: 'Set Optional Target KB or MB Cap', desc: 'Enter your portal limit (e.g., 250 KB or 1 MB) so the optimizer automatically targets just under the maximum upload limit.' },
                { title: 'Optimize & Save the Final PDF', desc: 'Click "Optimize PDF", review actual output size vs original size savings, and download your clean file.' }
            ],
            faqs: [
                { q: 'Does PDF Optimizer compress multi-page scanned PDFs without stretching pages?', a: 'Yes. Each page preserves its true viewport orientation and aspect ratio, including per-page rotations you apply in the thumbnail organizer.' },
                { q: 'Why does PDF compression flatten selectable text?', a: 'To guarantee consistent size reduction across bloated embedded camera streams and fonts inside arbitrary PDFs, pages are rasterized cleanly onto calibrated canvas bitmaps at your selected DPI.' },
                { q: 'Can I merge two PDFs and compress them in one step?', a: 'Yes. Upload both PDFs (and even extra JPG scans), reorder pages cleanly in the strip, and run Optimize PDF once to output one merged, compressed file.' },
                { q: 'How does Target KB know when to stop lowering quality?', a: 'With Document & Text Protection active, the optimizer maintains readable quality floors before stepping down DPI carefully toward your KB goal.' },
                { q: 'What if a PDF requires a password to open?', a: 'PDF.js prompts you locally inside the browser so you can unlock, organize, and export an unprotected copy without uploading your password anywhere.' },
                { q: 'Is there any limit on how many pages I can reorganize?', a: 'No hard artificial cap is imposed; processing speed and max page count depend on your device memory and browser performance.' }
            ],
            related: [
                { cardClass: 'editor', icon: '🛡️', title: 'PDF Watermark Studio', desc: 'Stamp "Self-Attested", "Confidential", or logo watermarks onto specific or all PDF pages.', href: '/pdf-watermark', cta: 'Open PDF Watermark' },
                { cardClass: 'doc-studio', icon: '🖼️', title: 'Images to PDF Compiler', desc: 'Compile raw photos directly into ordered A4 PDF documents.', href: '/image-to-pdf', cta: 'Open Images to PDF' }
            ]
        },

        '/image-compress': {
            containerId: 'editor-route-editorial',
            sectionTag: 'Precision KB Targeting & 300 DPI Engine',
            sectionTitle: 'About Compress / Increase Image Size in KB',
            sectionSubtitle: 'Meet strict government exam, scholarship, PAN, and job application KB limits in your browser without trial-and-error.',
            tutorialId: 'editor-tutorial',
            collapseId: 'tutorial-collapse-editor',
            tutorialHeading: 'How to Compress or Increase Image Size to Exact KB',
            faqTitle: 'Image Compression & Target KB FAQs',
            faqSubtitle: 'Understand binary-search KB compression, pixel scaling vs quality tuning, 300 DPI EXIF headers, and size increasing.',
            cards: [
                {
                    icon: '🗜️',
                    title: 'How Smart Target-KB Compression Preserves Face & Signature Detail',
                    fullWidth: true,
                    bodyHtml: '<p>Most basic compressors either guess a single fixed JPEG quality or shrink a 3000 px photo down to a blurry postage stamp. SMART VLE TOOL runs an iterative binary-search compression loop inside your browser: first preserving original resolution and tuning JPEG/WEBP quality between high clarity bands, and only stepping down dimensions proportionally when the target KB (such as 10 KB, 20 KB, or 50 KB) cannot physically fit at full resolution.</p>'
                },
                {
                    icon: '📈',
                    title: 'Increase KB Mode for Minimum Size Rules',
                    bodyHtml: '<ul>' +
                        '<li>Many portals reject crisp small portraits under 10 KB or 20 KB because of minimum-KB validation rules.</li>' +
                        '<li>Switch to <strong>Increase KB</strong> inside the Compress tab to safely scale encoding density and optional dimensions upward cleanly into your valid acceptance window (for example 25 KB – 50 KB).</li>' +
                        '</ul>'
                },
                {
                    icon: '🏷️',
                    title: 'Optional 300 DPI Print Metadata',
                    bodyHtml: '<ul>' +
                        '<li>Exam validators and photo-print labs often inspect image EXIF/JFIF physical DPI headers.</li>' +
                        '<li>Keep <strong>Embed 300 DPI</strong> active when exporting photos or signatures meant for formal recruitment portals that verify DPI tags alongside pixel dimensions.</li>' +
                        '</ul>'
                },
                {
                    icon: '🔗',
                    title: 'Direct Workflow from Crop & Resize to Compress',
                    bodyHtml: '<ul>' +
                        '<li>Non-destructive history stack lets you first Crop to 3.5:4.5, Resize to exact pixels, and then switch straight to Compress without saving intermediate files.</li>' +
                        '<li>Real-time output statistics compare Original KB vs Compressed KB and exact saving percentage before you download.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '📑',
                title: 'Indian Exam, PAN & Portal Photo / Signature Quick Reference',
                intro: 'Typical specifications requested by major application portals (always double-check your latest official notification PDF):',
                headers: ['Application Portal', 'Photo Size (KB & Pixels)', 'Signature Size (KB & Pixels)', 'Recommended Format'],
                rows: [
                    ['SSC / RRB Examinations', '20 KB – 50 KB (3.5 × 4.5 cm / ~275 × 354 px)', '10 KB – 20 KB (4.0 × 2.0 cm)', 'JPG / JPEG'],
                    ['UPSC Civil Services / NDA', '20 KB – 300 KB (350 × 350 to 1000 × 1000 px)', '20 KB – 300 KB (clear dark ink on white)', 'JPG / JPEG'],
                    ['PAN Card (NSDL / Protean)', 'Up to 50 KB (3.5 × 2.5 cm @ 200 DPI)', 'Up to 50 KB (2 × 4.5 cm @ 200 DPI)', 'JPEG @ 200 DPI'],
                    ['IBPS Banking Exams', '20 KB – 50 KB (200 × 230 px preferred)', '10 KB – 20 KB (140 × 60 px, black ink)', 'JPG / JPEG'],
                    ['NEET / NTA Exams', '10 KB – 200 KB (Passport & 4 × 6 Postcard)', '4 KB – 30 KB (white background)', 'JPG / JPEG']
                ]
            },
            steps: [
                { title: 'Upload Your Portrait or Signature Image', desc: 'Drop your JPG, PNG, or WEBP file into Image Editor or click Upload Image from the center canvas.' },
                { title: 'Pick Compress KB or Increase KB Tab', desc: 'Use Compress to shrink an oversized camera photo down to portal limits, or Increase KB if a crisp signature is below a portal’s minimum KB floor.' },
                { title: 'Enter Your Exact Target KB (e.g. 20 or 50)', desc: 'Type your target KB value or slide the manual Quality bar while watching live KB estimates update cleanly.' },
                { title: 'Enable 300 DPI if Required by Portal', desc: 'Keep the DPI setting active when portals inspect JFIF print metadata headers.' },
                { title: 'Click Run Compression & Inspect Preview', desc: 'Run the optimizer and visually inspect the side-by-side output clarity and exact final KB badge.' },
                { title: 'Download or Send to Document Studio', desc: 'Download your sized JPG immediately, or click "Send to Document Studio" to combine into a PDF.' }
            ],
            faqs: [
                { q: 'Why does the compressor keep dimensions untouched when possible?', a: 'Many recruitment portals validate minimum pixel width and height alongside KB weight. Lowering JPEG quality slightly before touching pixel size keeps you within dimension rules.' },
                { q: 'Can I compress a PNG screenshot below 50 KB?', a: 'Because PNG uses lossless compression, busy photos rarely shrink under 50 KB as PNG. Convert or compress to JPEG for dramatic KB savings, or resize pixel dimensions first.' },
                { q: 'Does embedding 300 DPI increase my file size significantly?', a: 'No. Updating JFIF/EXIF DPI metadata adds only a few dozen bytes while satisfying print and portal metadata checks.' },
                { q: 'What happens if I ask for 5 KB on a complex 4K photo?', a: 'A 4000 px portrait cannot mathematically encode cleanly into 5 KB at full width, so the engine gradually scales down pixel dimensions cleanly while keeping facial features recognizable.' },
                { q: 'How does Increase KB work without looking fake or corrupted?', a: 'It cleanly re-renders the canvas onto valid image data at higher quality encoding and calibrated scale without injecting junk bytes that portals strip or reject.' },
                { q: 'Are my photos saved on your servers after compression?', a: 'No. Every byte of canvas resampling and blob encoding occurs inside your local web browser.' }
            ],
            related: [
                { cardClass: 'editor', icon: '📐', title: 'Photo & Signature Resizer', desc: 'Resize width & height to exact px, cm, mm, or inch measurements before KB tuning.', href: '/photo-resize', cta: 'Open Photo Resizer' },
                { cardClass: 'passport', icon: '📸', title: 'Passport Photo Maker', desc: 'Swap portrait backgrounds to clean white or light blue and arrange A4 / 4×6 print sheets.', href: '/passport-photo-maker', cta: 'Open Passport Maker' }
            ]
        },

        '/photo-resize': {
            containerId: 'editor-route-editorial',
            sectionTag: 'Multi-Unit Dimensional Resizer (px, cm, mm, in)',
            sectionTitle: 'About Photo & Signature Resizer',
            sectionSubtitle: 'Resize portraits, signatures, thumb impressions, and scanned certificates accurately across Pixels, Centimeters, Millimeters, and Inches.',
            tutorialId: 'editor-tutorial',
            collapseId: 'tutorial-collapse-editor',
            tutorialHeading: 'How to Resize Photos & Signatures in PX, CM, MM or Inches',
            faqTitle: 'Photo & Signature Resizer FAQs',
            faqSubtitle: 'Common questions on converting physical cm/mm dimensions into pixel sizes, locking aspect ratios, and preventing face stretching.',
            cards: [
                {
                    icon: '📐',
                    title: 'Seamless Conversion Between Pixels & Physical Units',
                    fullWidth: true,
                    bodyHtml: '<p>Online application notifications rarely speak one consistent unit: one form demands <code>200 × 230 px</code>, another asks for <code>3.5 × 4.5 cm</code>, and passport or visa forms ask for <code>2 × 2 inches</code> or <code>35 × 45 mm</code>. Photo &amp; Signature Resizer converts seamlessly between <strong>px</strong>, <strong>cm</strong>, <strong>mm</strong>, and <strong>in</strong> inside your browser, translating physical units into sharp pixel outputs automatically.</p>'
                },
                {
                    icon: '🔒',
                    title: 'Aspect Ratio Lock to Prevent Stretched Faces',
                    bodyHtml: '<ul>' +
                        '<li><strong>Proportional Lock ON:</strong> Changing Width automatically recalculates Height cleanly so heads and signatures never look squashed or elongated.</li>' +
                        '<li><strong>Exact Portal Lock OFF:</strong> Need exact portal bounds (for example 200 × 230 px from a square shot)? First use the <a href="/image-crop" data-link>Crop tool</a> to frame the right ratio, then Resize cleanly without distortion.</li>' +
                        '</ul>'
                },
                {
                    icon: '✍️',
                    title: 'Preparing Clean Signatures & Left Thumb Scans',
                    bodyHtml: '<ul>' +
                        '<li>Resize wide signatures (e.g., 140 × 60 px or 3.5 × 1.5 cm) while keeping pen strokes dark and legible.</li>' +
                        '<li>Pair with <a href="/image-adjust" data-link>Adjust Color</a> if paper background needs extra brightness before resizing.</li>' +
                        '</ul>'
                },
                {
                    icon: '⚡',
                    title: 'Live Pixel Dimension Preview & History Undo',
                    bodyHtml: '<ul>' +
                        '<li>Real-time status bar instantly shows exact pixel output dimensions alongside live file size.</li>' +
                        '<li>Press Ctrl+Z anytime to revert resizing steps and re-export at higher dimensions.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '📏',
                title: 'Physical Size to Pixel Conversion Reference (@ 200 & 300 DPI)',
                intro: 'Quick reference for standard photo, stamp, and signature measurements:',
                headers: ['Format Type', 'Physical Size (cm / in)', 'At 200 DPI (Pixels)', 'At 300 DPI (Pixels)'],
                rows: [
                    ['Indian Passport / SSC Photo', '3.5 × 4.5 cm (35 × 45 mm)', '276 × 354 px', '413 × 531 px'],
                    ['US Visa / OCI Square Photo', '2.0 × 2.0 inch (51 × 51 mm)', '400 × 400 px', '600 × 600 px'],
                    ['PAN Card Photo (NSDL)', '2.5 × 3.5 cm (25 × 35 mm)', '197 × 276 px', '295 × 413 px'],
                    ['Standard Signature Box', '3.5 × 1.5 cm (35 × 15 mm)', '276 × 118 px', '413 × 177 px'],
                    ['Postcard Exam Photo (NTA)', '4.0 × 6.0 inch (102 × 152 mm)', '800 × 1200 px', '1200 × 1800 px']
                ]
            },
            steps: [
                { title: 'Upload Photo or Signature Scan', desc: 'Open your portrait or scanned signature image inside the Image Editor canvas.' },
                { title: 'Choose Measurement Unit (px, cm, mm, in)', desc: 'Select Pixels when a form specifies exact px, or switch to Centimeters / Millimeters / Inches for physical dimensions.' },
                { title: 'Enter Target Width & Height', desc: 'Type desired Width and Height. Leave Lock Aspect Ratio checked to maintain natural proportions, or crop first if ratios differ.' },
                { title: 'Apply Dimensions', desc: 'Click Apply Resize to render crisp high-quality canvas resampling in real time.' },
                { title: 'Optional: Check Final KB in Compress Tab', desc: 'Switch directly to Compress without re-uploading if your resized image also needs to fall below 20 KB or 50 KB.' },
                { title: 'Download Resized Image', desc: 'Save your accurately dimensioned photo or signature directly to your device.' }
            ],
            faqs: [
                { q: 'Why does changing Width automatically change Height?', a: 'When Lock Aspect Ratio is enabled, height scales proportionally with width so faces and signatures are never distorted. Crop first if you need a completely different ratio.' },
                { q: 'Should I use pixels or centimeters for online exam portals?', a: 'If the exam notification explicitly writes pixels (e.g., 200 × 230 px), select "px". If it writes cm or mm (e.g., 3.5 × 4.5 cm), select "cm" or "mm".' },
                { q: 'Does resizing an image smaller reduce its KB file size too?', a: 'Yes, reducing pixel dimensions naturally reduces file weight, though using the Compress tab afterwards gives exact KB control.' },
                { q: 'What happens if I enlarge a tiny low-resolution photo dramatically?', a: 'Enlarging a 100 px thumbnail to 1000 px fills extra pixels by smooth interpolation, which cannot invent missing facial sharpness from the original file.' },
                { q: 'Can I undo a resize if the dimensions look too small?', a: 'Yes. Use Ctrl+Z or the Undo button in the top toolbar to revert instantly to your full-resolution original.' },
                { q: 'Is any portrait uploaded externally during resizing?', a: 'No. Resampling happens entirely on your device inside HTML5 Canvas.' }
            ],
            related: [
                { cardClass: 'editor', icon: '✂️', title: 'Crop, Flip & Rotate', desc: 'Trim extra margins and set 3.5:4.5 or 1:1 aspect ratio before resizing.', href: '/image-crop', cta: 'Open Image Cropper' },
                { cardClass: 'editor', icon: '🗜️', title: 'Compress / Target KB', desc: 'Shrink your newly resized photo or signature cleanly under 20 KB or 50 KB.', href: '/image-compress', cta: 'Open KB Compressor' }
            ]
        },

        '/image-crop': {
            containerId: 'editor-route-editorial',
            sectionTag: '8-Handle Crop, Trim & Angular Leveling',
            sectionTitle: 'About Crop, Flip & Rotate Image Tool',
            sectionSubtitle: 'Crop photos with preset or exact ratios, straighten tilted signatures with -90° to +90° leveling, and flip horizontally or vertically.',
            tutorialId: 'editor-tutorial',
            collapseId: 'tutorial-collapse-editor',
            tutorialHeading: 'How to Crop, Straighten & Flip Photos Cleanly',
            faqTitle: 'Image Crop & Rotation FAQs',
            faqSubtitle: 'Questions about aspect presets, straightening crooked mobile shots, horizontal mirror flipping, and trimming blank borders.',
            cards: [
                {
                    icon: '✂️',
                    title: 'Interactive 8-Handle Cropping + Aspect Ratio Presets',
                    fullWidth: true,
                    bodyHtml: '<p>Cropping is the most important first step before resizing or compressing. If a full-body photograph is resized to 200 × 230 px without cropping first, the applicant’s face looks tiny and gets rejected by automated portal checks. The Crop workbench provides smooth corner/edge drag handles alongside instant aspect ratio presets (Freeform, 1:1 Square, 3.5:4.5 Passport, 2.5:3.5 Stamp, 4:3, and 16:9) plus exact dimension inputs.</p>'
                },
                {
                    icon: '📐',
                    title: 'Precision Angle Leveling (-90° to +90°)',
                    bodyHtml: '<ul>' +
                        '<li>Quickly fix slightly crooked smartphone shots of signatures, seals, or horizon lines using ±1° step controls and live angle sliders.</li>' +
                        '<li>Combine fine tilt leveling with 90° Clockwise / Counter-Clockwise turns for complete orientation correction.</li>' +
                        '</ul>'
                },
                {
                    icon: '🪞',
                    title: 'Horizontal & Vertical Mirror Flipping',
                    bodyHtml: '<ul>' +
                        '<li>Correct mirrored selfie camera portraits or backward printed text in one click using Horizontal Flip or Vertical Flip.</li>' +
                        '<li>Non-destructive undo stack lets you preview multiple crops safely.</li>' +
                        '</ul>'
                },
                {
                    icon: '✨',
                    title: 'Trim White Borders Cleanly',
                    bodyHtml: '<ul>' +
                        '<li>Signatures photographed on a whole A4 sheet carry excessive empty white paper around the ink.</li>' +
                        '<li>Tightly framing the signature box improves clarity when shrinking down to 10–20 KB portal limits.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '🖼️',
                title: 'Aspect Ratio Presets & Common Uses',
                intro: 'Choose a preset ratio to guarantee zero stretching when resizing next:',
                headers: ['Crop Ratio Preset', 'Standard Equivalents', 'Recommended Use Case', 'Suggested Next Step'],
                rows: [
                    ['3.5 : 4.5', '35 × 45 mm / 275 × 354 px', 'Passport, SSC, IBPS, Police & Job Portraits', 'Resize in cm/px -> Compress 20–50 KB'],
                    ['1 : 1 Square', '51 × 51 mm / 600 × 600 px', 'US Visa, OCI, Profile Avatars, UPSC', 'Resize to 600×600 px -> Compress KB'],
                    ['2.5 : 3.5', '25 × 35 mm', 'PAN Card (NSDL/UTIITSL) & Mini ID Photos', 'Resize to 2.5×3.5 cm -> Set 200 DPI'],
                    ['4 : 3 / Freeform', 'Custom proportions', 'Signatures, thumbprints, document stamps', 'Level angle -> Brighten -> Export JPG']
                ]
            },
            steps: [
                { title: 'Open Image in Crop Tab', desc: 'Upload your portrait, signature, or scan; the interactive crop box overlays the canvas immediately.' },
                { title: 'Straighten Angle & Flip First', desc: 'Use the -90° to +90° leveling slider or 90° rotate/flip buttons if the shot is tilted or mirrored.' },
                { title: 'Pick Freeform or Preset Aspect Ratio', desc: 'Select 3.5:4.5 for Indian portal photos, 1:1 for square visa shots, or Freeform for wide signatures.' },
                { title: 'Drag Handles Over Subject', desc: 'Move corners or edges so the head and shoulders (or signature stroke) fill the box comfortably with proper top headroom.' },
                { title: 'Apply Crop to Canvas', desc: 'Click Apply Crop to commit the trimmed region into your active editing session.' },
                { title: 'Proceed to Resize / Compress or Download', desc: 'Jump straight to Photo Resize or Image Compress in the same toolbar, or download cleanly.' }
            ],
            faqs: [
                { q: 'Why should I crop to 3.5:4.5 BEFORE resizing to 35×45 mm?', a: 'Cropping first locks the vertical portrait shape so that subsequent resizing never squashes or stretches facial proportions.' },
                { q: 'How do I straighten a slightly tilted signature photo?', a: 'Use the fine angle slider (-90° to +90°) and ±1° stepper buttons in the Crop panel until the baseline looks horizontal, then trim margins tightly.' },
                { q: 'Can I undo a crop if I trimmed too tightly?', a: 'Yes. Click Undo (Ctrl+Z) in the editor header to immediately restore the pre-crop photo from session history.' },
                { q: 'Does Horizontal Flip help fix mirrored front-camera selfies?', a: 'Yes. Many phone selfie cameras flip shirts or text backward; a single Horizontal Flip restores natural orientation.' },
                { q: 'What dimensions unit can I check while cropping?', a: 'You can switch Crop units between px, cm, mm, and inches to monitor exact physical proportions.' },
                { q: 'Do cropped photos upload anywhere for server processing?', a: 'No. Every crop, flip, and rotation transform executes locally on HTML5 Canvas inside your browser.' }
            ],
            related: [
                { cardClass: 'editor', icon: '📐', title: 'Photo & Signature Resizer', desc: 'Set exact pixel or millimeter dimensions right after cropping.', href: '/photo-resize', cta: 'Open Photo Resizer' },
                { cardClass: 'editor', icon: '☀️', title: 'Adjust Color & RGB Balance', desc: 'Brighten dim signatures and correct yellowish indoor casts.', href: '/image-adjust', cta: 'Open Color Adjuster' }
            ]
        },

        '/image-convert': {
            containerId: 'editor-route-editorial',
            sectionTag: 'Multi-Format Canvas Transcoding Engine',
            sectionTitle: 'About Image Format Converter',
            sectionSubtitle: 'Convert seamlessly between JPG, PNG, WEBP, BMP, TIFF, GIF, ICO, and AVIF with quality controls and automatic transparency flattening.',
            tutorialId: 'editor-tutorial',
            collapseId: 'tutorial-collapse-editor',
            tutorialHeading: 'How to Convert Image Formats Cleanly',
            faqTitle: 'Image Format Converter FAQs',
            faqSubtitle: 'Answers about PNG-to-JPG white background fill, WEBP portal compatibility, ICO favicons, and target KB limits during conversion.',
            cards: [
                {
                    icon: '🔄',
                    title: 'Safe Format Conversion for Strict Upload Portals',
                    fullWidth: true,
                    bodyHtml: '<p>Modern smartphones frequently save camera shots as HEIC or web screenshots as PNG and WEBP, yet official recruitment, banking, and government portals almost universally insist on strict <strong>.jpg / .jpeg</strong> or <strong>.png</strong> files. Converting formats by simply renaming a file extension on Windows/Android breaks portal validators because the internal binary file signature stays wrong. Image Format Converter re-encodes genuine pixel streams into standard format headers inside your browser.</p>'
                },
                {
                    icon: '⬜',
                    title: 'Automatic White Background Fill for Transparent PNGs',
                    bodyHtml: '<ul>' +
                        '<li>Converting a transparent PNG or WEBP logo directly into JPEG without compositing produces ugly black boxes where transparency used to sit.</li>' +
                        '<li>Our converter automatically paints clean solid white (<code>#FFFFFF</code>) behind transparent pixels whenever exporting to JPEG or BMP.</li>' +
                        '</ul>'
                },
                {
                    icon: '🎚️',
                    title: 'Quality Tuning + Optional Target KB Clamping',
                    bodyHtml: '<ul>' +
                        '<li>Pick target format, set custom lossy quality for JPG/WEBP/AVIF, and optionally enforce a strict Target KB cap in one single step.</li>' +
                        '<li>Verify converted file weight live before saving.</li>' +
                        '</ul>'
                },
                {
                    icon: '🧩',
                    title: 'ICO, BMP & Web Formats Supported',
                    bodyHtml: '<ul>' +
                        '<li>Generate lightweight WEBP or AVIF images for faster websites, or clean ICO icon files and lossless PNGs for design assets.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '🗂️',
                title: 'Image Format Comparison Matrix',
                intro: 'Choose the right output format for portals, printing, or web publishing:',
                headers: ['Format', 'Compression Type', 'Transparency', 'Best Use Case'],
                rows: [
                    ['JPG / JPEG', 'Lossy (Compact)', 'No (Auto White Fill)', 'Government forms, passport photos, exam uploads'],
                    ['PNG', 'Lossless', 'Yes (Alpha channel)', 'Logos, sharp diagrams, transparent signatures'],
                    ['WEBP', 'Lossy / Lossless', 'Yes', 'Modern fast websites & compact sharing'],
                    ['AVIF', 'Next-Gen Lossy', 'Yes', 'Ultra-small modern web photography'],
                    ['BMP / TIFF / ICO', 'Uncompressed / Icon', 'BMP No / ICO Yes', 'Legacy desktop software, print labs, favicons']
                ]
            },
            steps: [
                { title: 'Upload Source Image', desc: 'Select or drop any browser-readable image (PNG, WEBP, JPG, BMP, GIF, AVIF, SVG) into the editor.' },
                { title: 'Select Target Output Format', desc: 'Pick JPG, PNG, WEBP, BMP, GIF, TIFF, ICO, or AVIF from the Format dropdown.' },
                { title: 'Adjust Output Quality', desc: 'For JPG/WEBP/AVIF formats, pick visual quality (80–95% is ideal for portraits and documents).' },
                { title: 'Optional: Enter Target KB Cap', desc: 'Need PNG to JPG AND under 50 KB? Enter 50 in Target KB to combine format conversion with KB fitting.' },
                { title: 'Run Conversion & Check Stats', desc: 'Click Convert Image to re-encode pixels cleanly and check resulting format + byte size.' },
                { title: 'Download Converted File', desc: 'Click Download Image; file extensions and MIME data match genuine portal validators.' }
            ],
            faqs: [
                { q: 'Why does renaming .png or .webp to .jpg fail on government portals?', a: 'Portal validators read the magic bytes inside the file rather than just the filename. Real canvas transcoding writes genuine JPEG headers so uploads succeed.' },
                { q: 'What happens to transparent areas when converting PNG to JPG?', a: 'Because JPEG cannot store transparency, transparent areas are filled cleanly with crisp pure white rather than turning black.' },
                { q: 'Can I convert WEBP photos downloaded from websites back into JPG?', a: 'Yes. Upload the WEBP file, select JPG format, and download a standard JPEG readable by every offline printer and form portal.' },
                { q: 'Why is a PNG output larger than the same photo saved as JPG?', a: 'PNG is lossless and stores exact pixel values without perceptual compression. Use JPG for photographs and PNG for crisp line art or transparent graphics.' },
                { q: 'Does browser support affect AVIF or TIFF export?', a: 'Modern Chromium and Firefox browsers encode JPG, PNG, and WEBP natively everywhere; AVIF availability depends on your browser encoder version.' },
                { q: 'Do converted images pass through any cloud conversion API?', a: 'No. Decoding and re-encoding run strictly inside your browser canvas memory.' }
            ],
            related: [
                { cardClass: 'editor', icon: '🗜️', title: 'Image KB Compressor', desc: 'Fine-tune target KB limits and 300 DPI headers after converting to JPEG.', href: '/image-compress', cta: 'Open Image Compressor' },
                { cardClass: 'doc-studio', icon: '📄', title: 'Images to PDF', desc: 'Bundle newly converted images cleanly into a multi-page PDF.', href: '/image-to-pdf', cta: 'Open Images to PDF' }
            ]
        },

        '/image-adjust': {
            containerId: 'editor-route-editorial',
            sectionTag: 'Exposure, Contrast & RGB Channel Balancing',
            sectionTitle: 'About Adjust Color & RGB Balance Tool',
            sectionSubtitle: 'Correct underexposed portraits, remove warm indoor color casts, and sharpen contrast across Brightness, Saturation, Hue, and RGB Balance.',
            tutorialId: 'editor-tutorial',
            collapseId: 'tutorial-collapse-editor',
            tutorialHeading: 'How to Fix Photo Lighting & Color Casts',
            faqTitle: 'Color & Lighting Adjustment FAQs',
            faqSubtitle: 'Practical answers on brightening dark mobile portraits, balancing yellow bulb casts, and keeping natural skin tones.',
            cards: [
                {
                    icon: '☀️',
                    title: 'Fix Dark, Yellowish or Washed-Out Application Photos',
                    fullWidth: true,
                    bodyHtml: '<p>Passport and exam photos clicked indoors under CFL or yellow LED lights often look dim, flat, or overly orange/green. Similarly, handwritten signatures photographed in evening room light show grey paper backgrounds that fail legibility inspections. The Adjust Color workbench provides responsive Exposure/Contrast sliders alongside <strong>RGB Channel Color Balance (Cyan–Red, Magenta–Green, Yellow–Blue)</strong> with Luminance Preservation so you fix color casts cleanly without blowing out highlights.</p>'
                },
                {
                    icon: '🎨',
                    title: 'Cyan–Red, Magenta–Green & Yellow–Blue Balance',
                    bodyHtml: '<ul>' +
                        '<li><strong>Too Warm / Yellowish Indoor Shot?</strong> Shift the Yellow–Blue slider slightly toward Blue and dial down excess Red slightly.</li>' +
                        '<li><strong>Greenish Fluorescent Tint?</strong> Nudge Magenta–Green slightly toward Magenta to restore true skin tone neutrality.</li>' +
                        '<li><strong>Preserve Luminance Option:</strong> Keeps natural brightness stability while correcting white balance.</li>' +
                        '</ul>'
                },
                {
                    icon: '✍️',
                    title: 'Signature & Document Clarity Tips',
                    bodyHtml: '<ul>' +
                        '<li>For signatures on white paper: nudge Brightness up slightly (+10% to +20%), increase Contrast (+15% to +30%), and drop Saturation toward 0% for clean black ink on bright paper.</li>' +
                        '<li>Live canvas feedback prevents over-brightening faces or erasing faint pen strokes.</li>' +
                        '</ul>'
                },
                {
                    icon: '↺',
                    title: 'Non-Destructive Reset & Full Undo Stack',
                    bodyHtml: '<ul>' +
                        '<li>Reset Adjustments restores sliders cleanly back to original tones without re-uploading the image.</li>' +
                        '<li>Combine lighting tweaks seamlessly with <a href="/image-crop" data-link>Crop</a> and <a href="/image-compress" data-link>Compress KB</a>.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '🛠️',
                title: 'Quick Color & Exposure Fix Recipes',
                intro: 'Starting slider adjustments for common photo & scan problems:',
                headers: ['Photo Problem', 'Exposure / Contrast Recipe', 'Color Balance Recipe', 'Follow-Up Tool'],
                rows: [
                    ['Dim Passport Portrait', 'Brightness +10% to +18%, Contrast +8%', 'Slight Blue (+5) if shot under warm lamp', 'Passport Photo Maker'],
                    ['Grey Signature Photo', 'Brightness +15%, Contrast +25% to +35%', 'Lower Saturation toward 0%–20%', 'Crop -> Compress < 20 KB'],
                    ['Washed-Out Pale Scan', 'Brightness -5%, Contrast +20%', 'Keep RGB balanced; subtle Contrast lift', 'Document Enhancer (B/W/Gray)'],
                    ['Greenish Tube-Light Skin', 'Keep Exposure neutral', 'Magenta (-8 to -15) & slight Red (+4)', 'Format Convert -> JPG']
                ]
            },
            steps: [
                { title: 'Open Photo or Signature in Adjust Color Tab', desc: 'Upload any portrait, ID crop, or signature scan to activate live color sliders.' },
                { title: 'Balance Brightness & Contrast First', desc: 'Adjust Brightness for overall lighting and Contrast to separate subject edges cleanly from the background.' },
                { title: 'Tune Saturation & Hue', desc: 'Increase Saturation slightly for dull photos or reduce toward zero when preparing crisp black-and-white ink signatures.' },
                { title: 'Correct Color Casts with RGB Channels', desc: 'Use Cyan–Red, Magenta–Green, and Yellow–Blue sliders with Preserve Luminance enabled to neutralize artificial indoor lighting tints.' },
                { title: 'Apply Changes & Compare History', desc: 'Commit adjustments and toggle Undo/Redo (Ctrl+Z / Ctrl+Y) to verify natural skin tones vs the original shot.' },
                { title: 'Export or Chain to Compress / Resize', desc: 'Download directly or switch to Resize / Compress tabs to finish portal sizing.' }
            ],
            faqs: [
                { q: 'How can I make a dark passport photo look brighter without ruining facial details?', a: 'Increase Brightness mildly (+10% to +18%) paired with a modest Contrast boost (+5% to +12%) rather than maxing Brightness alone, which keeps eyes and hair sharp.' },
                { q: 'What does Preserve Luminance do in RGB Color Balance?', a: 'It compensates channel gains automatically so shifting tints (e.g., removing yellow cast with Blue) does not unintentionally darken or brighten the photo.' },
                { q: 'How do I turn a grey signature background into pure white?', a: 'Lower Saturation toward 0%, raise Contrast (+25% to +40%), and gently increase Brightness until paper texture disappears while ink remains solid.' },
                { q: 'Can I undo a color adjustment if it looks over-saturated?', a: 'Yes. Use "Reset Sliders" before applying, or press Ctrl+Z after applying to step back cleanly.' },
                { q: 'Should I adjust color before or after compressing to KB?', a: 'Always adjust lighting and color BEFORE compressing to strict KB limits so the final JPEG compression works on clean contrast without amplifying color noise.' },
                { q: 'Do color edits upload photos to remote servers?', a: 'No. Pixel-level luminance, contrast, and RGB channel math runs locally inside your browser.' }
            ],
            related: [
                { cardClass: 'passport', icon: '📸', title: 'Passport Photo Maker', desc: 'Remove photo backgrounds completely and place on studio white or sky blue backdrops.', href: '/passport-photo-maker', cta: 'Open Passport Maker' },
                { cardClass: 'editor', icon: '🗜️', title: 'Compress to KB', desc: 'After lighting looks clean, optimize file size accurately to 20 KB or 50 KB.', href: '/image-compress', cta: 'Open Image Compressor' }
            ]
        },

        '/pdf-watermark': {
            containerId: 'editor-route-editorial',
            sectionTag: 'Vector Text & Logo PDF Stamping Engine',
            sectionTitle: 'About PDF Watermark Tool',
            sectionSubtitle: 'Stamp self-attestation labels, confidential notices, office seals, or PNG logos onto single, custom, or all pages of any PDF inside your browser.',
            tutorialId: 'editor-tutorial',
            collapseId: 'tutorial-collapse-editor',
            tutorialHeading: 'How to Add Text or Logo Watermarks to PDF Pages',
            faqTitle: 'PDF Watermark FAQs',
            faqSubtitle: 'Questions about tiled grid vs anchor placement, transparent PNG logos, custom page ranges (1-3, 5), and security.',
            cards: [
                {
                    icon: '🛡️',
                    title: 'Protect Shared Copies with Crisp Text or PNG Logo Watermarks',
                    fullWidth: true,
                    bodyHtml: '<p>Sharing copies of identity documents, KYC packets, property drafts, study notes, or quotations carries real misuse risks when unmarked. PDF Watermark uses <strong>PDF-Lib</strong> combined with live <strong>PDF.js</strong> rendering to embed real vector Helvetica Bold text or crisp transparent PNG/JPG logo images directly into existing PDF pages—preserving original selectable text and crisp graphics without rasterizing the underlying document.</p>'
                },
                {
                    icon: '🔲',
                    title: 'Single Anchor vs Tiled Grid Coverage',
                    bodyHtml: '<ul>' +
                        '<li><strong>Single Position Anchor:</strong> Place headers, corner stamps, or center seals cleanly across 9 alignment anchors with custom angle (-180° to +180°) and opacity (5%–100%).</li>' +
                        '<li><strong>Tiled Multi-Stamp Grid:</strong> Repeat diagonal watermarks evenly (2×2, 3×3, 4×4 density) across full pages—ideal for "COPY ONLY", "FOR KYC SUBMISSION", or draft protection.</li>' +
                        '</ul>'
                },
                {
                    icon: '📑',
                    title: 'Flexible Page Scope Targeting',
                    bodyHtml: '<ul>' +
                        '<li><strong>All Pages:</strong> Protect every sheet in an ebook, agreement, or application bundle automatically.</li>' +
                        '<li><strong>First Page Only:</strong> Ideal for stamping cover sheets and title pages cleanly.</li>' +
                        '<li><strong>Custom Range Syntax:</strong> Specify exact pages such as <code>1-3, 5, 8</code> when annexures should stay unstamped.</li>' +
                        '</ul>'
                },
                {
                    icon: '🖼️',
                    title: 'Live Interactive Page Preview Before Export',
                    bodyHtml: '<ul>' +
                        '<li>Inspect exact watermark angle, font size, color swatch, and opacity on any page of your uploaded PDF before saving.</li>' +
                        '<li>Supports transparent PNG company stamps cleanly without opaque boxes.</li>' +
                        '</ul>'
                }
            ],
            table: {
                icon: '🏷️',
                title: 'Practical PDF Watermark Presets & Use Cases',
                intro: 'Recommended layout, opacity, and angle combinations for common documents:',
                headers: ['Document Scenario', 'Recommended Mode', 'Layout & Angle', 'Suggested Opacity'],
                rows: [
                    ['KYC / Identity Verification Copy', 'Text ("SUBMITTED FOR BANK KYC ONLY")', 'Tiled 3×3 Grid at +45° diagonal', '25% – 40%'],
                    ['Confidential Draft Contract', 'Text ("CONFIDENTIAL – DRAFT")', 'Single Center Anchor at +45°', '20% – 35%'],
                    ['Academy Notes / Paid Study PDF', 'Transparent PNG Logo + Institute Name', 'Tiled 3×3 or Bottom-Right Stamp', '15% – 30%'],
                    ['Invoice / Quotation Seal', 'PNG Business Stamp / Signature Seal', 'Single Bottom-Right Anchor at 0°', '80% – 100%']
                ]
            },
            steps: [
                { title: 'Upload Target PDF Document', desc: 'Click or drag your PDF file onto the PDF Watermark canvas. Page 1 renders immediately with interactive preview controls.' },
                { title: 'Choose Text or Image/Logo Watermark', desc: 'Enter custom watermark text (e.g. date + purpose) and pick font size & color, or upload a crisp PNG logo image.' },
                { title: 'Pick Single Anchor or Tiled Grid Layout', desc: 'Select 9-point Single Position or Tiled Grid (2×2 to 4×4) and adjust rotation angle.' },
                { title: 'Adjust Opacity & Auto-Fit Scaling', desc: 'Set transparency between 15% and 45% for readable diagonal watermarks that never obscure underlying text.' },
                { title: 'Select Page Scope (All, First, or Custom Range)', desc: 'Apply across every page, page 1 only, or custom ranges like "1-3, 5". Preview different pages live with Prev/Next arrows.' },
                { title: 'Stamp & Download Watermarked PDF', desc: 'Click Apply & Download PDF to embed vector marks cleanly via PDF-Lib and save locally.' }
            ],
            faqs: [
                { q: 'Does watermarking turn my selectable PDF text into blurry images?', a: 'No. PDF-Lib stamps text and logo overlays directly onto the existing PDF page vector stream, keeping original PDF text sharp and selectable.' },
                { q: 'Can I upload a PNG logo with a transparent background?', a: 'Yes. Transparent PNG images preserve their full alpha transparency over underlying text and diagrams.' },
                { q: 'How do I watermark only specific pages like pages 1, 2, 3 and 5?', a: 'Choose "Custom Range" under Page Scope and type "1-3, 5" (comma-separated pages and hyphenated ranges).' },
                { q: 'What opacity should I use so my KYC document stays readable?', a: 'An opacity between 25% and 40% in medium grey or indigo keeps "FOR KYC ONLY" notices clearly visible without blocking printed numbers.' },
                { q: 'Can I preview page 2 or page 5 before stamping the whole PDF?', a: 'Yes. Use the page navigation buttons beneath the live canvas to step through any page in the preview stage.' },
                { q: 'Are confidential PDFs uploaded to a server during watermarking?', a: 'No. PDF parsing, live rendering, and PDF-Lib stamping execute entirely in your local browser.' }
            ],
            related: [
                { cardClass: 'editor', icon: '🗜️', title: 'PDF Optimizer', desc: 'Reorder, rotate, delete, or compress PDF pages to exact KB targets.', href: '/pdf-compress', cta: 'Open PDF Optimizer' },
                { cardClass: 'doc-studio', icon: '📄', title: 'Images to PDF', desc: 'Compile separate document photos into a single PDF first before stamping.', href: '/image-to-pdf', cta: 'Open Images to PDF' }
            ]
        }
    };

    const EXTRA_SCHEMA_DATA = {
        '/': {
            name: 'SMART VLE TOOL',
            category: 'UtilitiesApplication',
            breadcrumbs: [{ name: 'Home', url: 'https://smartvletool.in/' }],
            faqs: [
                { q: 'What is SMART VLE TOOL?', a: 'SMART VLE TOOL is a free browser-based utility suite offering document enhancement, ID card printing layouts, image KB compression, dimensional resizing, passport photo preparation, and PDF tools.' },
                { q: 'Are the online tools free to use?', a: 'Yes, tools on SMART VLE TOOL are free to use with no account registration or subscriptions required.' },
                { q: 'Are my uploaded images and documents stored on a server?', a: 'No. Core image transformations, OpenCV perspective calculations, compressions, and PDF compilations run locally inside your web browser using HTML5 Canvas and WebAssembly without sending working files to an external editing server.' },
                { q: 'Can I print an enhanced document in A4 format?', a: 'Yes. Document Studio includes a built-in A4 print preview canvas with interactive scale calibration, allowing direct printing on standard 210 x 297 mm paper.' }
            ]
        },
        '/id-card-print': {
            name: 'ID Card Studio – Dual-Slot A4 Print Layout',
            category: 'UtilitiesApplication',
            breadcrumbs: [
                { name: 'Home', url: 'https://smartvletool.in/' },
                { name: 'ID Card Studio', url: 'https://smartvletool.in/id-card-print' }
            ],
            faqs: [
                { q: 'What are standard ID-1 card dimensions?', a: 'According to ISO/IEC 7810 ID-1 standards, standard identification cards measure 85.60 mm x 53.98 mm (3.370 in x 2.125 in). ID Card Studio locks proportions cleanly to this ratio.' },
                { q: 'Can I print only one side if I do not have the back?', a: 'Yes. Assign one cropped image to Slot 1 and click Print Single Card to center it neatly on an A4 sheet with cutting guidelines.' },
                { q: 'How do cutting trim marks help when printing?', a: 'Corner trim crosshairs and subtle borders mark exact scissor cutting boundaries so cut sheets fit standard ID sleeves and wallets accurately.' },
                { q: 'Are identity card photos uploaded to a server?', a: 'No. Cropping, dual-slot arrangement, and A4 sheet generation run locally inside your browser.' },
                { q: 'What printer scale setting should I choose?', a: 'Select A4 paper size and set Scale to 100% (Actual Size) with Fit to Printable Area turned off so printed cards match standard physical dimensions.' },
                { q: 'How does Saved ID Sets help print multiple customer cards cleanly?', a: 'Clicking "Save Pair to Sets" stores both Slot 1 and Slot 2 card sides together inside your browser\'s local IndexedDB bucket so you can reload, adjust trim marks, or reprint previous pairs instantly during a busy workday.' }
            ]
        },
        '/passport-photo-maker': {
            name: 'Passport Photo Maker – Background Remover & Print Sheet',
            category: 'UtilitiesApplication',
            breadcrumbs: [
                { name: 'Home', url: 'https://smartvletool.in/' },
                { name: 'Passport Photo Maker', url: 'https://smartvletool.in/passport-photo-maker' }
            ],
            faqs: [
                { q: 'What passport and visa photo sizes are supported?', a: 'Includes instant 300 DPI presets for 3.5 x 4.5 cm (India/Europe/SSC), 2 x 2 inch (US Visa/OCI), 3 x 4 cm (Stamp), 2.5 x 3.5 cm (PAN), plus custom sizes in cm, mm, inch, and px.' },
                { q: 'How does background removal work in Passport Photo Maker?', a: 'Client-side portrait segmentation separates the foreground person inside your browser so you can apply solid White, Light Slate, Sky Blue, Beige, or custom studio colors cleanly.' },
                { q: 'Can I arrange multiple passport photos onto one A4 or 4x6 print sheet?', a: 'Yes. Open Print Sheet to choose A4 (210 x 297 mm) or 4 x 6 inch photo paper, set photo count (1 to 100), customize photo spacing/borders/cut lines, and download JPG/PDF or print directly.' },
                { q: 'Can I download a passport photo under strict exam KB limits?', a: 'Yes. Use the Send To button inside Passport Photo Maker to transfer your finished cropped photo straight into Image Compressor for exact 20 KB or 50 KB sizing.' },
                { q: 'Are my portrait photos uploaded externally for background removal?', a: 'No. Portrait segmentation and sheet composition run locally inside your browser without uploading your personal photos to an editing backend.' },
                { q: 'How should I photograph a portrait for clean background removal edges?', a: 'Stand 1–2 feet in front of a plain wall facing soft daylight without harsh backlights or loose shadows across your shoulders.' }
            ]
        }
    };

    const API = {
        GUIDES: GUIDES,
        EXTRA_SCHEMA_DATA: EXTRA_SCHEMA_DATA,
        renderGuideHtml: renderGuideHtml,
        getGuide: function (slug) {
            const clean = String(slug || '').replace(/\/+$/, '') || '/';
            if (clean === '/document-studio') return GUIDES['/document-enhance'] || null;
            if (clean === '/image-pdf-editor') return GUIDES['/image-compress'] || null;
            return GUIDES[clean] || null;
        },
        getSchemaData: function (slug, title, description) {
            const clean = String(slug || '').replace(/\/+$/, '') || '/';
            const guide = this.getGuide(clean);
            const extra = EXTRA_SCHEMA_DATA[clean];
            const canonicalUrl = 'https://smartvletool.in' + (clean === '/' ? '/' : clean);

            const graph = [
                {
                    '@type': 'WebApplication',
                    name: (extra && extra.name) || title || 'SMART VLE TOOL',
                    url: canonicalUrl,
                    applicationCategory: 'UtilitiesApplication',
                    operatingSystem: 'All',
                    description: description || 'Browser-based document, image, and PDF utility tool.',
                    offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' }
                }
            ];

            let breadcrumbs = null;
            if (guide) {
                const parentName = guide.containerId === 'doc-route-editorial' ? 'Document Studio' : 'Image Editor';
                const parentUrl = guide.containerId === 'doc-route-editorial' ? 'https://smartvletool.in/document-enhance' : 'https://smartvletool.in/image-compress';
                const toolName = (title || '').split('–')[0].trim() || clean.slice(1);
                breadcrumbs = [
                    { name: 'Home', url: 'https://smartvletool.in/' },
                    { name: parentName, url: parentUrl }
                ];
                if (clean !== '/document-enhance' && clean !== '/image-compress') {
                    breadcrumbs.push({ name: toolName, url: canonicalUrl });
                }
            } else if (extra && extra.breadcrumbs) {
                breadcrumbs = extra.breadcrumbs;
            } else if (clean !== '/') {
                breadcrumbs = [
                    { name: 'Home', url: 'https://smartvletool.in/' },
                    { name: (title || '').split('–')[0].trim() || clean.slice(1), url: canonicalUrl }
                ];
            }

            if (breadcrumbs && breadcrumbs.length > 0) {
                graph.push({
                    '@type': 'BreadcrumbList',
                    itemListElement: breadcrumbs.map(function (b, i) {
                        return {
                            '@type': 'ListItem',
                            position: i + 1,
                            name: b.name,
                            item: b.url
                        };
                    })
                });
            }

            const faqs = guide ? guide.faqs : (extra ? extra.faqs : null);
            if (Array.isArray(faqs) && faqs.length > 0) {
                graph.push({
                    '@type': 'FAQPage',
                    mainEntity: faqs.map(function (f) {
                        return {
                            '@type': 'Question',
                            name: f.q,
                            acceptedAnswer: { '@type': 'Answer', text: f.a }
                        };
                    })
                });
            }

            return { '@context': 'https://schema.org', '@graph': graph };
        }
    };

    if (typeof window !== 'undefined') {
        window.SMARTVLE_ROUTE_GUIDES = API;
    }
    if (typeof module !== 'undefined' && module.exports) {
        module.exports = API;
    } else if (root && typeof root === 'object') {
        root.SMARTVLE_ROUTE_GUIDES = API;
    }
})(typeof globalThis !== 'undefined' ? globalThis : this);
