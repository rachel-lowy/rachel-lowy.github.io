// Rachel Lowy — site editor. Edits content/site.json, uploads media, previews live, saves to GitHub.
(() => {
  // ---------- state ----------
  let site = null, pubs = { items: [] };
  let shas = {};                 // GitHub file versions, by path
  let library = [];              // media paths already in the repository
  const pending = {};            // path -> { blob, url } uploaded but not saved yet
  let dirty = false, current = 'profile';
  let VER = 'academic';            // which version is being edited: academic (Detailed) or simple (Easy Read)
  const VNAME = { academic: 'Detailed', simple: 'Easy Read' };
  const ALIAS = { text: 'plain', summary: 'summaryPlain' };
  const keyFor = (k, v = VER) => v === 'academic' ? k : (ALIAS[k] || k + 'Simple');
  const hasv = x => x !== undefined && x !== null && String(x).trim() !== '';
  const $ = id => document.getElementById(id);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const clone = o => JSON.parse(JSON.stringify(o));
  const store = {
    get: k => { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set: (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} },
    del: k => { try { localStorage.removeItem(k); } catch (e) {} }
  };
  const cfg = () => ({ owner: store.get('rl-gh-owner') || 'rachel-lowy', repo: store.get('rl-gh-repo') || 'rachel-lowy.github.io', branch: store.get('rl-gh-branch') || 'main', token: store.get('rl-gh-token') || '' });

  function toast(msg, ms = 3500) { const t = $('toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), ms); }
  function status() {
    const c = cfg(), n = Object.keys(pending).length;
    $('status').innerHTML = (dirty ? '<b>Unsaved changes</b>' : 'All changes saved') +
      (n ? ` · ${n} new file${n > 1 ? 's' : ''} waiting to upload` : '') +
      ` · ${c.token ? 'Connected to ' + esc(c.owner + '/' + c.repo) : 'Not connected to GitHub'}`;
  }
  function changed(rerenderPanel = false) {
    dirty = true;
    store.set('rl-draft3', JSON.stringify(site));
    status(); updateChecks();
    if (rerenderPanel) renderPanel();
    schedulePreview();
    askAboutWords();
  }
  window.addEventListener('beforeunload', e => { if (dirty || Object.keys(pending).length) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- GitHub ----------
  const b64 = str => { const bytes = new TextEncoder().encode(str); let bin = ''; bytes.forEach(b => bin += String.fromCharCode(b)); return btoa(bin); };
  const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\n/g, '')), c => c.charCodeAt(0)));
  const blobB64 = blob => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(String(r.result).split(',')[1]); r.onerror = rej; r.readAsDataURL(blob); });
  async function gh(path, opts = {}) {
    const c = cfg();
    const url = `https://api.github.com/repos/${encodeURIComponent(c.owner)}/${encodeURIComponent(c.repo)}/contents/${path.split('/').map(encodeURIComponent).join('/')}` + (opts.method ? '' : `?ref=${encodeURIComponent(c.branch)}`);
    const r = await fetch(url, { ...opts, headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) } });
    if (r.status === 404 && !opts.method) return null;
    if (!r.ok) { let m = ''; try { m = (await r.json()).message; } catch (e) {} const err = new Error(m || `GitHub said ${r.status}`); err.status = r.status; throw err; }
    return r.json();
  }
  async function ghPut(path, base64, message) {
    const c = cfg();
    const body = { message, content: base64, branch: c.branch };
    if (shas[path]) body.sha = shas[path];
    try {
      const res = await gh(path, { method: 'PUT', body: JSON.stringify(body) });
      shas[path] = res.content.sha;
    } catch (e) {
      if (e.status === 409 || e.status === 422) { // file changed on GitHub since loading: get its version and try once more
        const cur = await gh(path); if (cur) body.sha = cur.sha; else delete body.sha;
        const res = await gh(path, { method: 'PUT', body: JSON.stringify(body) });
        shas[path] = res.content.sha;
      } else throw e;
    }
  }

  async function loadFromGitHub() {
    const s = await gh('content/site.json');
    if (!s) throw new Error('content/site.json was not found in that repository. Upload the site files first.');
    shas['content/site.json'] = s.sha;
    site = JSON.parse(unb64(s.content));
    const p = await gh('data/publications.json').catch(() => null);
    if (p) { pubs = JSON.parse(unb64(p.content)); shas['data/publications.json'] = p.sha; }
    const m = await gh('media').catch(() => null), pi = await gh('project-images').catch(() => null);
    const keep = f => f.type === 'file' && !f.name.startsWith('.') && /\.(jpe?g|png|gif|webp|svg|mp4|webm|pdf)$/i.test(f.name);
    library = [...(Array.isArray(m) ? m : []), ...(Array.isArray(pi) ? pi : [])].filter(keep).map(f => { shas[f.path] = f.sha; return f.path; });
  }
  async function loadFromSite() {
    site = await fetch('content/site.json', { cache: 'no-cache' }).then(r => { if (!r.ok) throw new Error('no content'); return r.json(); });
    pubs = await fetch('data/publications.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : { items: [] }).catch(() => ({ items: [] }));
  }

  async function save() {
    const c = cfg();
    if (!c.token) { openGh(); toast('Connect to GitHub first, then save.'); return; }
    $('btnSave').disabled = true;
    try {
      const files = Object.entries(pending);
      for (let i = 0; i < files.length; i++) {
        const [path, f] = files[i];
        $('status').textContent = `Uploading ${path.split('/').pop()} (${i + 1} of ${files.length})…`;
        await ghPut(path, await blobB64(f.blob), `Add ${path.split('/').pop()} (site editor)`);
        if (!library.includes(path)) library.push(path);
        delete pending[path];
      }
      $('status').textContent = 'Saving your text and settings…';
      await ghPut('content/site.json', b64(JSON.stringify(site, null, 2) + '\n'), 'Update site content (site editor)');
      dirty = false; store.del('rl-draft3'); status();
      toast('Saved. Your live site updates in about a minute.', 6000);
    } catch (e) {
      status(); toast('Could not save: ' + e.message, 8000);
    } finally { $('btnSave').disabled = false; }
  }

  // ---------- media ----------
  const isVideo = p => /\.(mp4|webm|mov|m4v)$/i.test(p);
  const isImage = p => /\.(jpe?g|png|gif|webp|svg|avif)$/i.test(p);
  const isLink = p => /^https?:\/\//i.test(p);
  const mediaUrl = p => pending[p] ? pending[p].url : p;
  const slug = n => n.toLowerCase().replace(/\.[^.]+$/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 50) || 'file';
  function pv(p) {
    if (!p) return 'None';
    if (isLink(p)) return /youtu|vimeo/i.test(p) ? 'Video link' : 'Link';
    if (isVideo(p)) return `<video src="${esc(mediaUrl(p))}" muted preload="metadata"></video>`;
    if (isImage(p)) return `<img src="${esc(mediaUrl(p))}" alt="">`;
    return esc(p.split('.').pop().toUpperCase());
  }
  // Shrink very large photos so the site stays fast. Videos and PDFs are kept as they are.
  async function prepare(file) {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return file;
    const img = await createImageBitmap(file).catch(() => null);
    if (!img) return file;
    const max = 2000, scale = Math.min(1, max / Math.max(img.width, img.height));
    if (scale === 1 && file.size < 1.5e6) return file;
    const cv = document.createElement('canvas'); cv.width = Math.round(img.width * scale); cv.height = Math.round(img.height * scale);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    const type = file.type === 'image/png' ? 'image/png' : 'image/jpeg';
    return await new Promise(r => cv.toBlob(b => r(b || file), type, 0.85));
  }
  function pickFile(accept) {
    return new Promise(res => {
      const f = $('filePick'); f.value = ''; f.accept = accept;
      f.onchange = () => res(f.files[0] || null);
      f.click();
    });
  }
  async function upload(accept) {
    const file = await pickFile(accept);
    if (!file) return null;
    if (/^video\//.test(file.type) && file.size > 25e6) { toast('That video is over 25 MB. Upload it to YouTube or Vimeo (unlisted is fine) and paste the link instead.', 9000); return null; }
    if (file.size > 40e6) { toast('That file is over 40 MB, which is too big for the website.', 7000); return null; }
    const blob = await prepare(file);
    const ext = (file.name.match(/\.[a-z0-9]+$/i) || ['.' + (file.type.split('/')[1] || 'bin')])[0].toLowerCase().replace('.jpeg', '.jpg');
    let path = `media/${slug(file.name)}${ext}`, n = 2;
    while (library.includes(path) || pending[path]) path = `media/${slug(file.name)}-${n++}${ext}`;
    pending[path] = { blob, url: URL.createObjectURL(blob) };
    status();
    return path;
  }
  function libraryPicker(onPick, filter) {
    const all = [...new Set([...library, ...Object.keys(pending)])].filter(p => !filter || filter(p));
    const d = document.createElement('dialog');
    d.innerHTML = `<h2>Choose from your files</h2><p style="font-size:14px;color:var(--soft)">${all.length ? 'Pick a photo, video or file you uploaded before.' : 'No files yet. Use Upload to add one.'}</p>
      <div class="lib">${all.map(p => `<button type="button" data-p="${esc(p)}"><span class="pv">${pv(p)}</span><span>${esc(p.replace('media/', ''))}</span></button>`).join('')}</div>
      <div style="display:flex;justify-content:flex-end;margin-top:14px"><button type="button" data-close>Close</button></div>`;
    document.body.appendChild(d);
    d.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.p) onPick(b.dataset.p);
      d.close(); d.remove();
    });
    d.addEventListener('close', () => d.remove());
    d.showModal();
  }

  // ---------- crop a picture (saves a cropped copy; the original stays) ----------
  async function cropImage(src) {
    const url = mediaUrl(src);
    const img = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = url; });
    if (!img) { toast('That picture could not be opened for cropping. Upload it first, then crop.', 7000); return null; }
    const W = img.naturalWidth, H = img.naturalHeight;
    const d = document.createElement('dialog'); d.className = 'cropdlg';
    const shapes = [['free', 'Free', 0], ['1', 'Square', 1], ['4:3', '4:3', 4 / 3], ['3:4', '3:4', 3 / 4], ['16:9', '16:9', 16 / 9]];
    d.innerHTML = `<h2>Crop picture</h2><p class="hint" style="margin-top:0">Drag the box to move it. Drag a corner to resize. Arrow keys move it; Shift + arrow keys resize it.</p>
      <div class="cshapes" role="group" aria-label="Shape">${shapes.map(([k, l], i) => `<button type="button" class="small${i ? ' ghost' : ''}" data-s="${k}" aria-pressed="${i ? 'false' : 'true'}">${l}</button>`).join('')}</div>
      <div class="cstage"><img alt="" draggable="false"><b class="cdim"></b><b class="cdim"></b><b class="cdim"></b><b class="cdim"></b><div class="cbox" tabindex="0" role="slider" aria-label="Crop area"><i data-h="nw"></i><i data-h="ne"></i><i data-h="sw"></i><i data-h="se"></i></div></div>
      <p class="hint csize"></p>
      <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:10px"><button type="button" class="ghost" data-x="cancel">Cancel</button><button type="button" data-x="ok">Save cropped copy</button></div>`;
    document.body.appendChild(d);
    const stage = d.querySelector('.cstage'), im = stage.querySelector('img'), box = stage.querySelector('.cbox'), size = d.querySelector('.csize');
    im.src = url;
    const maxW = Math.min(640, window.innerWidth - 80), maxH = Math.min(440, window.innerHeight - 260);
    const k = Math.min(maxW / W, maxH / H, 1), sw = Math.round(W * k), sh = Math.round(H * k);
    stage.style.width = sw + 'px'; stage.style.height = sh + 'px';
    let r = { x: sw * .1, y: sh * .1, w: sw * .8, h: sh * .8 }, ratio = 0;
    const clamp = () => {
      r.w = Math.max(24, Math.min(r.w, sw)); r.h = Math.max(24, Math.min(r.h, sh));
      if (ratio) { if (r.w / r.h > ratio) r.w = r.h * ratio; else r.h = r.w / ratio; if (r.w > sw) { r.w = sw; r.h = sw / ratio; } if (r.h > sh) { r.h = sh; r.w = sh * ratio; } }
      r.x = Math.max(0, Math.min(r.x, sw - r.w)); r.y = Math.max(0, Math.min(r.y, sh - r.h));
    };
    const dims = [...stage.querySelectorAll('.cdim')];
    const draw = () => { clamp(); Object.assign(box.style, { left: r.x + 'px', top: r.y + 'px', width: r.w + 'px', height: r.h + 'px' });
      [[0, 0, sw, r.y], [0, r.y + r.h, sw, sh - r.y - r.h], [0, r.y, r.x, r.h], [r.x + r.w, r.y, sw - r.x - r.w, r.h]].forEach(([x, y, w, h], i) => Object.assign(dims[i].style, { left: x + 'px', top: y + 'px', width: Math.max(0, w) + 'px', height: Math.max(0, h) + 'px' })); size.textContent = `${Math.round(r.w / k)} × ${Math.round(r.h / k)} pixels`; box.setAttribute('aria-valuetext', size.textContent); };
    const setShape = key => {
      const sh0 = shapes.find(x => x[0] === key); ratio = sh0[2];
      d.querySelectorAll('[data-s]').forEach(b => { const on = b.dataset.s === key; b.setAttribute('aria-pressed', String(on)); b.classList.toggle('ghost', !on); });
      if (ratio) { const cx = r.x + r.w / 2, cy = r.y + r.h / 2; r.w = Math.min(sw, sh * ratio) * .9; r.h = r.w / ratio; r.x = cx - r.w / 2; r.y = cy - r.h / 2; }
      draw();
    };
    d.querySelectorAll('[data-s]').forEach(b => b.onclick = () => setShape(b.dataset.s));
    let drag = null;
    stage.addEventListener('pointerdown', e => {
      const h = e.target.dataset.h; if (!h && e.target !== box) return;
      e.preventDefault(); stage.setPointerCapture(e.pointerId);
      drag = { h: h || 'move', sx: e.clientX, sy: e.clientY, r0: { ...r } };
    });
    stage.addEventListener('pointermove', e => {
      if (!drag) return;
      const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy, o = drag.r0;
      if (drag.h === 'move') { r.x = o.x + dx; r.y = o.y + dy; draw(); return; }
      let x1 = o.x, y1 = o.y, x2 = o.x + o.w, y2 = o.y + o.h;
      if (drag.h.includes('w')) x1 = Math.min(x2 - 24, Math.max(0, o.x + dx)); else x2 = Math.max(x1 + 24, Math.min(sw, x2 + dx));
      if (drag.h.includes('n')) y1 = Math.min(y2 - 24, Math.max(0, o.y + dy)); else y2 = Math.max(y1 + 24, Math.min(sh, y2 + dy));
      let w = x2 - x1, h = y2 - y1;
      if (ratio) { if (w / h > ratio) w = h * ratio; else h = w / ratio; if (drag.h.includes('w')) x1 = x2 - w; if (drag.h.includes('n')) y1 = y2 - h; }
      r = { x: x1, y: y1, w, h }; draw();
    });
    const end = () => { drag = null; };
    stage.addEventListener('pointerup', end); stage.addEventListener('pointercancel', end);
    box.addEventListener('keydown', e => {
      const st = e.shiftKey ? 'size' : 'pos', n = 5;
      const mv = { ArrowLeft: [-n, 0], ArrowRight: [n, 0], ArrowUp: [0, -n], ArrowDown: [0, n] }[e.key];
      if (!mv) return; e.preventDefault();
      if (st === 'pos') { r.x += mv[0]; r.y += mv[1]; } else { r.w += mv[0] || (ratio ? mv[1] * ratio : 0); r.h += mv[1] || (ratio ? mv[0] / ratio : 0); }
      draw();
    });
    draw();
    return await new Promise(resolve => {
      let done = false;
      const finish = v => { if (done) return; done = true; d.close(); d.remove(); resolve(v); };
      d.querySelector('[data-x=cancel]').onclick = () => finish(null);
      d.addEventListener('close', () => finish(null));
      d.querySelector('[data-x=ok]').onclick = async () => {
        const cx = Math.round(r.x / k), cy = Math.round(r.y / k), cw = Math.round(r.w / k), ch = Math.round(r.h / k);
        const sc = Math.min(1, 2000 / Math.max(cw, ch));
        const cv = document.createElement('canvas'); cv.width = Math.round(cw * sc); cv.height = Math.round(ch * sc);
        const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height);
        g.drawImage(img, cx, cy, cw, ch, 0, 0, cv.width, cv.height);
        let blob = null;
        try { blob = await new Promise(res => cv.toBlob(res, 'image/jpeg', 0.86)); } catch (err) { blob = null; }
        if (!blob) { toast('That picture could not be cropped here. Try uploading it again first.', 7000); finish(null); return; }
        const base = slug(String(src).split('/').pop()).replace(/-crop(-\d+)?$/, '');
        let path = `media/${base}-crop.jpg`, n = 2;
        while (library.includes(path) || pending[path]) path = `media/${base}-crop-${n++}.jpg`;
        pending[path] = { blob, url: URL.createObjectURL(blob) };
        status(); toast('Cropped copy made. Save to put it on the website. The original picture is still there.', 6000);
        finish(path);
      };
      d.showModal(); box.focus();
    });
  }

  // ---------- picture descriptions (drafts you can edit) ----------
  // Tries GitHub Models with your GitHub token (needs the Models: read permission). If that doesn't work,
  // writes a draft from where the picture goes. Either way it is marked as a draft until you change it or press Keep.
  async function imageDataUrl(path) {
    const img = await new Promise(res => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = mediaUrl(path); });
    if (!img) return null;
    const k = Math.min(1, 768 / Math.max(img.naturalWidth, img.naturalHeight));
    const cv = document.createElement('canvas'); cv.width = Math.round(img.naturalWidth * k); cv.height = Math.round(img.naturalHeight * k);
    const g = cv.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(img, 0, 0, cv.width, cv.height);
    try { return cv.toDataURL('image/jpeg', 0.8); } catch (e) { return null; }
  }
  const placeOf = o => String(o.heading || o.title || o.label || o.course || o.name || ((String(o.text || '').match(/\*\*([^*]+)\*\*/) || [])[1] || '').replace(/\.$/, '') || o.when || SECTIONS[current].label || '').replace(/\*\*|\*|\[|\]\([^)]*\)/g, '').slice(0, 120);
  async function describe(path, where) {
    const c = cfg();
    if (c.token && store.get('rl-models-off') !== '1') {
      try {
        const url = await imageDataUrl(path);
        if (url) {
          const r = await fetch('https://models.github.ai/inference/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json', Accept: 'application/vnd.github+json' },
            body: JSON.stringify({ model: 'openai/gpt-4o-mini', max_tokens: 80, messages: [{ role: 'user', content: [
              { type: 'text', text: `Write alt text for this photo on a researcher's website, for people using screen readers. One plain sentence, under 20 words. Say what is in the picture. Don't start with "Image of" or "Photo of". Don't guess names. It goes with: ${where}.` },
              { type: 'image_url', image_url: { url } }] }] }) });
          if (r.ok) { const j = await r.json(); const t = (((j.choices || [])[0] || {}).message || {}).content; if (t) return { text: t.trim().replace(/^["“]|["”]$/g, ''), how: 'ai' }; }
          else if (r.status === 401 || r.status === 403) toast('GitHub said no to writing descriptions. Add the “Models: read” permission to your token (see the README). Using a simple draft for now.', 9000);
        }
      } catch (e) { /* blocked or offline: fall back */ }
    }
    return { text: `Picture for ${where}.`, how: 'simple' };
  }

  // ---------- Easy Read drafts ----------
  // When a Detailed text changes, GitHub Models (with your token) writes a new Easy Read version, marked as a draft to check.
  // If that can't run, an existing Easy Read version is marked as a draft so you know to look at it.
  async function easyDraft(obj, f) {
    const src = obj[f.k], ek = keyFor(f.k, 'simple');
    if (!hasv(src)) return;
    const c = cfg(), old = obj[ek];
    let text = null;
    if (c.token && store.get('rl-models-off') !== '1') {
      const ask = f.t === 'area'
        ? `Rewrite this text for the Easy Read version of a researcher's website. Readers include people with intellectual disabilities. Use short, everyday sentences, one sentence per line, at most 4 lines. Write in first person if the original does. No dashes, no jargon, no new facts. You may put one or two key words in **bold**. Return only the rewritten text.${hasv(old) ? `\n\nThe old Easy Read version, for its style:\n${old}` : ''}\n\nText:\n${src}`
        : `Rewrite this short heading or label for the Easy Read version of a researcher's website, in plain everyday words, at most 7 words. No dashes, no new facts. Return only the rewritten heading.${hasv(old) ? `\n\nThe old Easy Read version, for its style: ${old}` : ''}\n\nHeading: ${src}`;
      try {
        const r = await fetch('https://models.github.ai/inference/chat/completions', { method: 'POST', headers: { Authorization: `Bearer ${c.token}`, 'Content-Type': 'application/json', Accept: 'application/vnd.github+json' },
          body: JSON.stringify({ model: 'openai/gpt-4o-mini', max_tokens: 200, messages: [{ role: 'user', content: ask }] }) });
        if (r.ok) { const j = await r.json(); text = ((((j.choices || [])[0] || {}).message || {}).content || '').trim().replace(/^["“]|["”]$/g, '').replace(/\s*[—–]\s*/g, ', '); }
      } catch (e) { /* offline or blocked */ }
    }
    if (obj[f.k] !== src) return; // changed again while writing; the newer change makes its own draft
    if (hasv(text)) { obj[ek] = text; obj[ek + 'Draft'] = true; changed(); toast('Easy Read version drafted. Check it in the Easy Read view (marked “Draft”).', 6000); }
    else if (hasv(old)) { obj[ek + 'Draft'] = true; changed(); toast('Could not write the Easy Read version automatically, so it is marked as a draft for you to update.', 8000); }
  }

  // ---------- edits made by clicking in the preview ----------
  function setPath(path, value) {
    let o = site;
    for (let i = 0; i < path.length - 1; i++) { const k = path[i]; if (o[k] == null || typeof o[k] !== 'object') o[k] = typeof path[i + 1] === 'number' ? [] : {}; o = o[k]; }
    const last = path[path.length - 1];
    if (hasv(value)) o[last] = value; else delete o[last];
    if (path[0] === 'ui' && site.ui[path[1]] && !Object.keys(site.ui[path[1]]).length) delete site.ui[path[1]];
    changed(true);
  }
  window.addEventListener('message', e => {
    if (e.source !== $('pv').contentWindow || !e.data || e.data.type !== 'rl-edit' || !Array.isArray(e.data.path)) return;
    setPath(e.data.path, String(e.data.value || ''));
    toast(hasv(e.data.value) ? 'Renamed. Press Save to put it on your website.' : 'Back to the default wording. Press Save to keep it.');
  });

  // ---------- form building ----------
  // Field types: text, area, plain (plain-language area), bool, number, strings, list, object, media, story
  const HELP_FMT = 'Use **bold**, *italic*, and [link text](https://…).';
  function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
  function blank(fields) {
    const o = {};
    for (const f of fields) o[f.k] = f.t === 'select' ? (typeof f.options === 'function' ? f.options() : f.options)[0][0] : f.t === 'bool' ? false : f.t === 'number' ? 0 : f.t === 'strings' || f.t === 'list' ? [] : f.t === 'object' ? blank(f.fields) : f.t === 'story' ? null : '';
    return o;
  }
  let uid = 0;
  function draftBadge(wrap, obj, k) {
    const lab = wrap.querySelector('label'); if (lab) lab.insertAdjacentHTML('beforeend', ' <span class="dtag">Draft: please check</span>');
    const b = el(`<button type="button" class="small keep">Looks good, keep it</button>`);
    b.onclick = () => { delete obj[k + 'Draft']; changed(true); };
    wrap.appendChild(b);
  }
  function renderFields(host, obj, fields) {
    for (const f of fields) {
      if (f.show && !f.show(obj)) continue;
      if (f.only && !f.only.includes(VER)) continue;
      const id = 'f' + (++uid);
      const wrap = el(`<div class="field"></div>`);
      const help = f.help ? `<div class="help">${f.help}</div>` : '';
      if (f.t === 'bool') {
        wrap.appendChild(el(`<label class="check"><input type="checkbox" id="${id}"${obj[f.k] ? ' checked' : ''}> ${esc(f.l)}</label>`));
        wrap.querySelector('input').addEventListener('change', e => { obj[f.k] = e.target.checked; changed(!!f.rerender); });
        if (help) wrap.appendChild(el(help));
      } else if ((f.t === 'area' || !f.t) && f.v) {
        // A text with a Detailed and an Easy Read version
        const key = keyFor(f.k);
        const fallback = obj[f.k];
        const from = 'Detailed';
        const tag = `<span class="vchip v-${VER}">${VNAME[VER]}</span>`;
        const ctrl = f.t === 'area' ? `<textarea id="${id}" class="v-${VER}"></textarea>` : `<input id="${id}" type="text" class="v-${VER}">`;
        wrap.innerHTML = `<label for="${id}">${esc(f.l)} ${tag}</label>${ctrl}<div class="help">${VER === 'academic' ? (f.help || (f.t === 'area' ? HELP_FMT : '')) : `${f.t === 'area' ? 'One short sentence per line. ' : ''}Leave empty to show the ${from} text (shown faintly). ${f.t === 'area' ? 'Use **bold** for key words.' : ''}`}</div>`;
        const ta = wrap.querySelector('textarea,input');
        ta.value = obj[key] ?? '';
        if (VER !== 'academic') {
          ta.placeholder = String(fallback || '');
          if (!hasv(obj[key]) && hasv(fallback)) {
            const b = el(`<button type="button" class="small ghost copyfrom">Start from the ${from} text</button>`);
            b.onclick = () => { obj[key] = fallback; ta.value = fallback; b.remove(); changed(); ta.focus(); };
            wrap.appendChild(b);
          }
        }
        ta.addEventListener('input', () => { obj[key] = ta.value; if (obj[key + 'Draft']) { delete obj[key + 'Draft']; wrap.querySelector('.dtag')?.remove(); wrap.querySelector('.keep')?.remove(); } changed(); });
        if (VER === 'academic' && !f.noEasy) ta.addEventListener('change', () => easyDraft(obj, f));
        if (obj[key + 'Draft']) draftBadge(wrap, obj, key);
      } else if (f.t === 'area' || f.t === 'plain') {
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><textarea id="${id}" class="${f.t === 'plain' ? 'plain' : ''}"></textarea>${help || (f.t === 'plain' ? '<div class="help">Short sentences and everyday words. Shown when visitors switch on plain language.</div>' : `<div class="help">${HELP_FMT}</div>`)}`;
        const ta = wrap.querySelector('textarea'); ta.value = obj[f.k] ?? '';
        ta.addEventListener('input', () => { obj[f.k] = ta.value; changed(); });
      } else if (f.t === 'select') {
        const opts = typeof f.options === 'function' ? f.options() : f.options;
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><select id="${id}">${opts.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>${help}`;
        const sel = wrap.querySelector('select'); sel.value = obj[f.k] || opts[0][0];
        if (!obj[f.k]) obj[f.k] = sel.value;
        sel.addEventListener('change', () => { obj[f.k] = sel.value; changed(); if (f.rerender) { host.innerHTML = ''; renderFields(host, obj, fields); } });
      } else if (f.t === 'number') {
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><input id="${id}" type="number" min="0" step="1">${help}`;
        const i = wrap.querySelector('input'); i.value = obj[f.k] ?? 0;
        i.addEventListener('input', () => { obj[f.k] = parseInt(i.value) || 0; changed(); });
      } else if (f.t === 'strings') {
        wrap.innerHTML = `<span class="lbl">${esc(f.l)}</span><div class="strings"></div><button type="button" class="small">+ Add</button>${help}`;
        const box = wrap.querySelector('.strings');
        const draw = () => {
          box.innerHTML = '';
          (obj[f.k] ||= []).forEach((s, i) => {
            const row = el(`<div class="row"><input class="inp" type="text" aria-label="${esc(f.l)} ${i + 1}"><button type="button" class="small ghost" aria-label="Move up">↑</button><button type="button" class="small ghost danger" aria-label="Remove">✕</button></div>`);
            const [inp, up, rm] = row.children;
            inp.value = s; inp.addEventListener('input', () => { obj[f.k][i] = inp.value; changed(); });
            up.onclick = () => { if (i) { const a = obj[f.k]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; draw(); changed(); } };
            rm.onclick = () => { obj[f.k].splice(i, 1); draw(); changed(); };
            box.appendChild(row);
          });
        };
        draw();
        wrap.querySelector(':scope > button').onclick = () => { obj[f.k].push(''); draw(); changed(); box.lastElementChild?.querySelector('input').focus(); };
      } else if (f.t === 'list') {
        wrap.innerHTML = `${f.l ? `<span class="lbl">${esc(f.l)}</span>` : ''}${help}<div class="list"></div><button type="button" class="small">+ Add ${esc(f.item || 'item')}</button>`;
        const box = wrap.querySelector('.list');
        const draw = (openIdx = -1) => {
          box.innerHTML = '';
          (obj[f.k] ||= []).forEach((it, i) => {
            const label = (f.summary ? f.summary(it) : (it.title || it.heading || it.text || it.label || '')) || `${f.item || 'Item'} ${i + 1}`;
            const d = el(`<details class="item"${i === openIdx ? ' open' : ''}><summary><span class="t">${esc(String(label).replace(/\*|\[|\]\([^)]*\)/g, ''))}</span>
              <button type="button" class="small ghost" data-a="up" aria-label="Move up">↑</button><button type="button" class="small ghost" data-a="down" aria-label="Move down">↓</button><button type="button" class="small ghost danger" data-a="rm" aria-label="Remove">✕</button></summary><div class="body"></div></details>`);
            d.querySelector('summary').addEventListener('click', e => {
              const a = e.target.closest('button')?.dataset.a; if (!a) return;
              e.preventDefault();
              const arr = obj[f.k];
              if (a === 'up' && i > 0) { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; draw(i - 1); changed(); }
              if (a === 'down' && i < arr.length - 1) { [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; draw(i + 1); changed(); }
              if (a === 'rm' && confirm(`Remove “${String(label).slice(0, 60)}”?`)) { arr.splice(i, 1); draw(); changed(); }
            });
            let built = false;
            const build = () => { if (built) return; built = true; renderFields(d.querySelector('.body'), it, f.fields); };
            if (i === openIdx) build();
            d.addEventListener('toggle', () => { if (d.open) build(); });
            box.appendChild(d);
          });
        };
        draw();
        wrap.querySelector(':scope > button').onclick = () => { const arr = (obj[f.k] ||= []); f.addTop ? arr.unshift(blank(f.fields)) : arr.push(blank(f.fields)); draw(f.addTop ? 0 : arr.length - 1); changed(); };
      } else if (f.t === 'object') {
        wrap.innerHTML = `<span class="lbl">${esc(f.l)}</span><div class="sub"></div>`;
        renderFields(wrap.querySelector('.sub'), (obj[f.k] ||= blank(f.fields)), f.fields);
      } else if (f.t === 'story') {
        wrap.innerHTML = `<span class="lbl">${esc(f.l)}</span>${help}`;
        if (!obj[f.k]) {
          const b = el(`<button type="button" class="small">+ Add a step-by-step story to this project</button>`);
          b.onclick = () => { obj[f.k] = blankStory(); changed(true); };
          wrap.appendChild(b);
        } else {
          const sub = el(`<div class="sub"></div>`); wrap.appendChild(sub);
          renderFields(sub, obj[f.k], STORY);
          const rm = el(`<button type="button" class="small danger">Remove the story</button>`);
          rm.onclick = () => { if (confirm('Remove this project story? Its steps and text will be deleted.')) { obj[f.k] = null; changed(true); } };
          wrap.appendChild(rm);
        }
      } else if (f.t === 'media') {
        const accept = f.accept || 'image/*,video/*';
        wrap.innerHTML = `<span class="lbl">${esc(f.l)}</span><div class="media"><div class="pv"></div><div><input class="inp" type="text" id="${id}" placeholder="${f.accept === '.pdf,application/pdf' ? 'Lowy_CV.pdf' : 'Upload, choose, or paste a YouTube/Vimeo link'}" aria-label="${esc(f.l)} file or link"><div class="btns"><button type="button" class="small" data-a="up">Upload</button><button type="button" class="small" data-a="lib">Choose</button><button type="button" class="small" data-a="crop" hidden>Crop</button><button type="button" class="small" data-a="desc" hidden>Write description</button><button type="button" class="small ghost danger" data-a="clr">Clear</button></div></div></div>${help}`;
        const inp = wrap.querySelector('input'), box = wrap.querySelector('.pv');
        const cropBtn = wrap.querySelector('[data-a=crop]'), descBtn = wrap.querySelector('[data-a=desc]');
        const showCrop = v => { cropBtn.hidden = !(hasv(v) && isImage(v) && !/\.(svg|gif)$/i.test(v)); descBtn.hidden = !(f.altKey && hasv(v) && isImage(v)); };
        const draftDesc = async v => {
          descBtn.disabled = true; descBtn.textContent = 'Writing…';
          const d = await describe(v, placeOf(obj));
          descBtn.disabled = false; descBtn.textContent = 'Write description';
          obj[f.altKey] = d.text; obj[f.altKey + 'Draft'] = true; changed(true);
          toast(d.how === 'ai' ? 'Draft description written. Check it, then edit or press Keep.' : 'Wrote a simple draft description. Please rewrite it to say what is in the picture.', 6000);
        };
        descBtn.onclick = () => draftDesc(obj[f.k]);
        const set = v => { const was = obj[f.k]; obj[f.k] = v; inp.value = v; box.innerHTML = pv(v); showCrop(v); changed();
          if (f.altKey && v && v !== was && isImage(v) && (!hasv(obj[f.altKey]) || obj[f.altKey + 'Draft'])) draftDesc(v); };
        inp.value = obj[f.k] || ''; box.innerHTML = pv(obj[f.k]); showCrop(obj[f.k]);
        cropBtn.onclick = async () => { const p2 = await cropImage(obj[f.k]); if (p2) set(p2); };
        inp.addEventListener('change', () => set(inp.value.trim()));
        wrap.querySelector('[data-a=up]').onclick = async () => { const p = await upload(accept); if (p) set(p); };
        wrap.querySelector('[data-a=lib]').onclick = () => libraryPicker(set, f.accept === '.pdf,application/pdf' ? p => /\.pdf$/i.test(p) : p => !/\.pdf$/i.test(p));
        wrap.querySelector('[data-a=clr]').onclick = () => set('');
        if (f.altKey && hasv(obj[f.k]) && isImage(obj[f.k]) && !hasv(obj[f.altKey])) wrap.appendChild(el(`<div class="warn">⚠ Add a description of this picture below, so people using screen readers know what it shows.</div>`));
        if (f.picNeeded && !hasv(obj[f.k])) wrap.appendChild(el(`<div class="info">ⓘ ${esc(f.picNeeded)}</div>`));
      } else {
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><input id="${id}" type="text">${help}`;
        const i = wrap.querySelector('input'); i.value = obj[f.k] ?? '';
        i.addEventListener('input', () => { obj[f.k] = i.value; if (obj[f.k + 'Draft']) { delete obj[f.k + 'Draft']; wrap.querySelector('.dtag')?.remove(); wrap.querySelector('.keep')?.remove(); } changed(); });
        if (obj[f.k + 'Draft']) draftBadge(wrap, obj, f.k);
      }
      host.appendChild(wrap);
    }
  }

  const SECTION_OPTS = [['research', 'Accent']];
  const EMOJI_HINT = 'Paste or type any emoji. It shows in Easy Read, and wherever there is no picture yet. Type chalkboard for a drawn chalkboard. Ideas: 🎓 🧩 🧑‍🏫 📄 👋 🗣️ 🤝 💡 🔬 🎤 🏆 🤖 🥽 🧭 🛠️';
  const MEDIA = [{ k: 'src', t: 'media', l: 'Photo, video or video link', altKey: 'alt' }, { k: 'alt', v: 1, l: 'Describe the photo (for screen readers)' }];
  const blankStory = () => ({ published: false, kicker: '', summary: '', summaryPlain: '', hero: { src: '', alt: '' }, takeaway: '', takeawaySimple: '', team: '', teamSimple: '',
    steps: [['Beginning', 'Motivation', 'Why'], ['Process', 'Listening', 'We asked'], ['Process', 'Designing together', 'We made it'], ['Process', 'Using it for real', 'We tried it'], ['End', 'Takeaway', 'What we learned']]
      .map(([stage, label, labelSimple]) => ({ stage, label, labelSimple, heading: '', headingSimple: '', text: '', plain: '', emoji: '', media: { src: '', alt: '' }, quotes: [] })) });
  const STORY = [
    { k: 'published', t: 'bool', l: 'Publish this story on my website', only: ['academic'], help: 'While this is off, only you can see the story, here in the preview. The “See the process” button appears on the Projects page once it is on.' },
    { k: 'kicker', l: 'Small line above the title (e.g. Dissertation · 2024–2026)', only: ['academic'] },
    { k: 'summary', t: 'area', v: 1, l: 'Summary under the title' },
    { k: 'hero', t: 'object', l: 'Big picture at the top', fields: MEDIA },
    { k: 'steps', t: 'list', l: 'How it worked (one line per step)', item: 'step', summary: s => `${s.label || ''}: ${s.heading || ''}`, fields: [
      { k: 'label', v: 1, l: 'Short name in the timeline (2–3 words)' },
      { k: 'heading', v: 1, l: 'Heading' }, { k: 'text', t: 'area', v: 1, l: 'Text' },
      { k: 'media', t: 'object', l: 'Picture for this step', fields: MEDIA },
      { k: 'emoji', l: 'Emoji (shows until you add a picture)', help: EMOJI_HINT },
      { k: 'quotes', t: 'list', l: 'What participants said in this step', item: 'quote', summary: q => `“${q.text || ''}” ${q.who || ''}`, fields: [{ k: 'text', t: 'area', l: 'Quote' }, { k: 'who', l: 'Who said it (e.g. Student 17)' }],
        help: 'The first quote sits on the picture. In Easy Read, each quote shows in a speech bubble.' }] },
    { k: 'takeaway', t: 'area', v: 1, l: 'Takeaway line at the end' },
    { k: 'team', t: 'area', v: 1, l: 'Team' }
  ];
  // A course page: off until switched on. Steps work like project stories.
  const COURSE_PAGE = [
    { k: 'published', t: 'bool', l: 'Let people open this course for details', only: ['academic'], help: 'While this is off, the course tile doesn\'t open on your website. You can still see the details here in the preview.' },
    { k: 'semestersLabel', v: 1, l: 'Heading above the semesters', help: 'Leave empty for “Semesters taught” (Easy Read: “When I taught it”).' },
    { k: 'semesters', t: 'strings', l: 'Semesters taught', only: ['academic'] },
    { k: 'stepsLabel', v: 1, l: 'Heading above the bullet points', help: 'Leave empty for “Highlights” (Easy Read: “About the class”).' },
    { k: 'steps', t: 'list', l: 'Bullet points (one line each)', item: 'bullet point', summary: s => s.heading || s.label || '', fields: [
      { k: 'label', v: 1, l: 'Short name (2–3 words, not shown yet)' }, { k: 'heading', v: 1, l: 'The bullet point' }, { k: 'text', t: 'area', v: 1, l: 'Longer notes (kept for later, not shown yet)' },
    ] },
    { k: 'projectsLabel', v: 1, l: 'Heading above the examples', help: 'Leave empty for “Student project examples” (Easy Read: “Projects my students made”).' },
    { k: 'projects', t: 'strings', l: 'Examples (one per line)', only: ['academic'] },
    { k: 'materialsLabel', v: 1, l: 'Heading above the materials', help: 'Leave empty for “Materials” (Easy Read: “Things to read”).' },
    { k: 'materials', t: 'list', l: 'Materials (syllabus, assignments)', item: 'link', only: ['academic'], summary: m => m.label, fields: [{ k: 'label', l: 'Name' }, { k: 'url', t: 'media', l: 'File or link', accept: '.pdf,application/pdf' }] }
  ];
  const TILE_KINDS = [['projects', 'Projects page'], ['teaching', 'Teaching page'], ['cv', 'Your CV (PDF)'], ['publications', 'Publications page'], ['custom', 'Something else (type a link)']];

  const SECTIONS = {
    profile: { label: 'About you', page: 'index.html', hint: 'Your name, the top of your homepage, your photo, links and CV.', obj: () => site.profile, fields: [
      { k: 'name', l: 'Name (top left of every page)', only: ['academic'] }, { k: 'greeting', v: 1, l: 'Big greeting on the homepage' },
      { k: 'title', l: 'Line under the greeting', only: ['academic'] },
      { k: 'tagline', t: 'area', v: 1, l: 'Tagline (above your bio)', help: 'In any text box, *one star* makes italics and **two stars** make bold. Fonts are under Colors & fonts.' },
      { k: 'taglineStyle', t: 'select', l: 'Tagline style', options: [['italic', 'Italic'], ['bold', 'Bold'], ['plain', 'Plain']], only: ['academic'] },
      { k: 'headshot', t: 'media', l: 'Headshot', accept: 'image/*', altKey: 'headshotAlt' }, { k: 'headshotAlt', v: 1, l: 'Describe your headshot (for screen readers)' },
      { k: 'email', l: 'Email (shown with a Copy button)', only: ['academic'] }, { k: 'scholar', l: 'Google Scholar link', only: ['academic'] }, { k: 'linkedin', l: 'LinkedIn link', only: ['academic'] },
      { k: 'cv', t: 'media', l: 'CV (PDF)', accept: '.pdf,application/pdf', help: 'Upload a new PDF to replace your CV everywhere on the site. It opens in a new tab.' },
      { k: 'cvLabel', l: 'Name of the CV link in the menu', only: ['academic'] }] },
    labels: { label: 'Reading switch', page: 'index.html', hint: 'The names of the two versions in the switch at the top of every page. On phones the switch shows only the line icons.', obj: () => (site.labels ||= { academic: 'Detailed', simple: 'Easy Read' }), noVer: true, fields: [
      { k: 'academic', l: 'Name of the full version' }, { k: 'simple', l: 'Name of the Easy Read version' }] },
    market: { label: 'Job market box', page: 'index.html', hint: 'The box under your photo that tells visitors you are on the market.', obj: () => site.market, fields: [
      { k: 'show', t: 'bool', l: 'Show this box' },
      { k: 'emoji', l: 'Emoji before the heading (leave empty for none)', help: EMOJI_HINT },
      { k: 'title', v: 1, l: 'Heading' }, { k: 'text', t: 'area', v: 1, l: 'Sentence' }] },
    intro: { label: 'Bio', page: 'index.html', hint: 'The words beside your photo. Easy Read shows short points with an emoji instead.', obj: () => site.intro, fields: [
      { k: 'text', t: 'area', l: 'Bio paragraph', only: ['academic'] }, { k: 'more', t: 'area', l: 'Extra line (advisor, status)', only: ['academic'] },
      { k: 'heading', l: 'Heading above the points', only: ['simple'], v: 1 },
      { k: 'points', t: 'list', l: 'Points with an emoji', item: 'point', only: ['simple'], summary: p => `${p.emoji || ''} ${p.text || ''}`, fields: [{ k: 'emoji', l: 'Emoji', help: EMOJI_HINT }, { k: 'text', t: 'area', l: 'Sentences (one per line)' }] }] },
    tiles: { label: 'Homepage buttons', page: 'index.html', hint: 'The big buttons under your bio. Add a picture to each one; the emoji shows in Easy Read, and until you add a picture.', obj: () => site, fields: [
      { k: 'tiles', t: 'list', item: 'button', summary: t => `${t.emoji || ''} ${t.label || ''}`, fields: [
        { k: 'kind', t: 'select', l: 'Goes to', options: TILE_KINDS, rerender: 1, only: ['academic'] }, { k: 'url', l: 'Web address', show: o => o.kind === 'custom', only: ['academic'] },
        { k: 'label', v: 1, l: 'Name' }, { k: 'text', v: 1, l: 'Short line under the name' },
        { k: 'image', t: 'media', l: 'Picture', accept: 'image/*', altKey: 'imageAlt', only: ['academic'] }, { k: 'imageAlt', l: 'Describe the picture', only: ['academic'] },
        { k: 'emoji', l: 'Emoji', help: EMOJI_HINT }] },
      { k: 'headings', t: 'object', l: 'Heading above the buttons', fields: [{ k: 'tiles', v: 1, l: 'Heading (Easy Read shows it; leave the Detailed one empty for none)' }] }] },
    news: { label: 'News', page: 'index.html', hint: 'Newest at the top. The first 4 show, Show more opens the rest of the newest year, and older years get their own buttons. Easy Read writes the months out in full.', obj: () => site, fields: [
      { k: 'news', t: 'list', item: 'news item', addTop: true, summary: n => `${n.date || 'Date'} · ${n.text || ''}`, fields: [
        { k: 'date', l: 'Date', only: ['academic'] }, { k: 'text', t: 'area', v: 1, l: 'Text' },
        { k: 'emoji', l: 'Emoji (Easy Read)', help: EMOJI_HINT }] }] },
    projects: { label: 'Projects', page: 'projects.html', hint: 'Every project on the Projects page, in this order. Projects you led show large with pictures in the Projects menu; ones marked Collaboration show as a short list beside them. Add a story to show the step-by-step page with the timeline.', obj: () => site, fields: [
      { k: 'projectsPage', t: 'object', l: 'Projects page', fields: [{ k: 'intro', t: 'area', v: 1, l: 'Intro under the title (optional)' }, { k: 'collabLabel', v: 1, l: 'Heading above collaborations' }, { k: 'collabNote', t: 'area', v: 1, l: 'Line under that heading' }] },
      { k: 'themes', t: 'list', l: 'Settings and their colors (the colored tags)', item: 'setting', summary: t => t.label, fields: [{ k: 'label', v: 1, l: 'Name (e.g. At school)' }, { k: 'key', l: 'Short code (no spaces)', only: ['academic'] }, { k: 'color', l: 'Color (6-digit code, e.g. #1f6f8b)', only: ['academic'], help: 'Your logo colors: #1f6f8b teal · #2f6b3a green · #4a90c8 blue · #6a2c70 purple · #b4530f orange' }],
        help: 'Each project gets one setting. Its color shows on the project, in the menu, and on its papers.' },
      { k: 'projects', t: 'list', l: 'Projects', item: 'project', fields: [
        { k: 'short', v: 1, l: 'Short name (menus, timeline bar, page title)' }, { k: 'title', v: 1, l: 'Title' },
        { k: 'collab', t: 'bool', l: 'Collaboration (someone else led it): show as a small tile under Collaborations', only: ['academic'] },
        { k: 'theme', t: 'select', l: 'Setting (colored tag)', options: () => [['', 'None'], ...(site.themes || []).map(t => [t.key, t.label])], only: ['academic'] },
        { k: 'id', l: 'Web name (no spaces)', help: 'Used in the address: project.html?id=mychoice', only: ['academic'] },
        { k: 'years', l: 'Years and venue', only: ['academic'] }, { k: 'authors', l: 'Authors (your name is bolded automatically)', only: ['academic'] },
        { k: 'tags', t: 'strings', l: 'Topic tags (optional)', only: ['academic'] },
        { k: 'text', t: 'area', v: 1, l: 'Summary' },
        { k: 'image', t: 'media', l: 'Picture', accept: 'image/*', altKey: 'imageAlt' }, { k: 'imageAlt', v: 1, l: 'Describe the picture' },
        { k: 'emoji', l: 'Emoji (shows until you add a picture)', help: EMOJI_HINT },
        { k: 'paper', l: 'Paper link (leave empty for no Paper button)', only: ['academic'] },
        { k: 'related', t: 'strings', l: 'Related projects (short codes, e.g. mychoice)', only: ['academic'], help: 'Shows linked cards on this project page.' }, { k: 'relatedLabel', l: 'Heading for related projects (optional)', only: ['academic'] },
        { k: 'press', t: 'list', l: 'In the news', item: 'story', summary: x => x.title, only: ['academic'], fields: [{ k: 'title', l: 'Headline' }, { k: 'outlet', l: 'Where (e.g. Georgia Tech EXCEL)' }, { k: 'date', l: 'Date' }, { k: 'url', l: 'Link' }] },
        { k: 'role', v: 1, l: 'My role' }, { k: 'partners', v: 1, l: 'Partners' }, { k: 'methods', v: 1, l: 'Methods' },
        { k: 'story', t: 'story', l: 'Step-by-step story' }] }] },
    teaching: { label: 'Teaching', page: 'teaching.html', hint: 'The top of the Teaching page: your courses. Switch on a course page for any course to give it a “See more” link.', obj: () => site.teaching, fields: [
      { k: 'heading', v: 1, l: 'Page heading' }, { k: 'text', t: 'area', v: 1, l: 'Intro' },
      { k: 'statement', t: 'media', l: 'Teaching statement (PDF, optional)', accept: '.pdf,application/pdf', only: ['academic'], help: 'Shows a “Teaching statement (PDF)” link under the intro.' },
      { k: 'teachingLabel', v: 1, l: 'Heading above the courses' },
      { k: 'courses', t: 'list', l: 'Courses', item: 'course', summary: c => `${c.when} · ${c.course || c.text || ''}${c.page && c.page.published ? ' · page on' : ''}`, fields: [{ k: 'when', l: 'When', only: ['academic'] },
        { k: 'role', l: 'Your role (e.g. Lead Instructor)', only: ['academic'] }, { k: 'course', l: 'Course', only: ['academic'] }, { k: 'program', l: 'Program and school', only: ['academic'] },
        { k: 'text', t: 'area', v: 1, l: 'Description' }, { k: 'quote', t: 'area', l: 'A student quote (optional)', only: ['academic'] }, { k: 'quoteWho', l: 'Who said it', only: ['academic'] },
        { k: 'image', t: 'media', l: 'Small picture beside it (optional)', accept: 'image/*', altKey: 'imageAlt' }, { k: 'imageAlt', l: 'Describe the picture' },
        { k: 'syllabus', l: 'Syllabus link (optional)', only: ['academic'] }, { k: 'emoji', l: 'Emoji (Easy Read, when there is no picture)', help: EMOJI_HINT },
        { k: 'id', l: 'Short code (no spaces)', only: ['academic'] },
        { k: 'page', t: 'object', l: 'Details when the course is opened', fields: COURSE_PAGE }] },
      { k: 'ready', t: 'area', v: 1, l: 'Ready to teach' }] },
    mentoring: { label: 'Mentoring', page: 'teaching.html', hint: 'The bottom of the Teaching page. The count of students and the Co-authors filter are worked out for you.', obj: () => site.teaching, fields: [
      { k: 'mentoringLabel', v: 1, l: 'Heading' }, { k: 'mentoring', t: 'area', v: 1, l: 'A line about how you mentor' },
      { k: 'mentees', t: 'list', l: 'Students you mentored', item: 'student', only: ['academic'], summary: m => `${m.name || ''} ${m.level ? '· ' + m.level : ''}`, fields: [
        { k: 'name', l: 'Name' },
        { k: 'image', t: 'media', l: 'Photo (optional; initials show without one)', accept: 'image/*', altKey: 'imageAlt' }, { k: 'imageAlt', l: 'Describe the photo' },
        { k: 'level', t: 'select', l: 'Degree', options: [["Master's", "Master's"], ["Bachelor's", "Bachelor's"], ['PhD', 'PhD'], ['Other', 'Other']] },
        { k: 'field', l: 'Field of degree (e.g. Human-Computer Interaction)' },
        { k: 'pubName', l: 'Name as it appears in author lists (e.g. K Magiawala)', help: 'Their co-author chips are found automatically from this, and their name is underlined on the Publications page.' },
        { k: 'note', l: 'Distinction (optional, e.g. President’s Undergraduate Research Award)' },
        { k: 'now', l: 'Where they are now (optional, e.g. PhD student, University of Washington)' }] }] },
    clinical: { label: 'Clinical', page: 'clinical.html', hint: 'Your clinical work, on its own page. The menu shows it between Teaching and CV.', obj: () => site.teaching, fields: [
      { k: 'clinicalNav', v: 1, l: 'Name in the menu' }, { k: 'clinicalLabel', v: 1, l: 'Page heading' }, { k: 'clinicalIntro', t: 'area', v: 1, l: 'Intro (optional)' },
      { k: 'clinical', t: 'list', l: 'Entries, most recent first', item: 'entry', summary: c => `${c.when} · ${c.text}`, fields: [{ k: 'when', l: 'When (or a label like Earlier research)', only: ['academic'] }, { k: 'text', t: 'area', v: 1, l: 'Bold label, then one sentence' },
        { k: 'image', t: 'media', l: 'Small picture under the date (optional)', accept: 'image/*', altKey: 'imageAlt' }, { k: 'imageAlt', l: 'Describe the picture' }, { k: 'emoji', l: 'Emoji (Easy Read, when there is no picture)', help: EMOJI_HINT }] },
      { k: 'credentials', v: 1, l: 'Credentials line' }] },
    words: { label: 'Easy Read words', page: 'index.html', custom: renderWords },
    publications: { label: 'Publications', page: 'publications.html', custom: renderPubs },
    footer: { label: 'Footer', page: 'index.html', hint: 'The small line at the bottom of every page.', obj: () => site, fields: [{ k: 'footer', t: 'area', v: 1, l: 'Footer text' }] },
    checks: { label: 'Accessibility checks', page: 'index.html', custom: renderChecks },
    ui: { label: 'Labels & sections', page: 'index.html', custom: renderUI },
    theme: { label: 'Colors & fonts', page: 'index.html', custom: renderTheme },
    media: { label: 'Files', page: 'index.html', custom: renderMedia },
    code: { label: 'HTML & code', page: 'index.html', custom: renderCode }
  };

  // ---------- Easy Read words ----------
  // Words people can tap in Easy Read to see what they mean. Nothing is switched on unless Rachel switches it on.
  // Suggestions come from a list of words that are often hard, plus any very long word, found in each page's Easy Read text.
  const DRAFTS = {
    'PhD': 'A PhD is the highest degree you can get at a university.',
    'semester': 'A semester is about 4 months of school.',
    'intellectual disability': 'Intellectual disability means a person learns in a different way. Some things take longer to learn.',
    'technology': 'Technology means things like apps, phones and computers.',
    'speech therapist': 'A speech therapist helps people talk, listen and communicate.',
    'speech-language pathologist': 'A speech-language pathologist helps people talk, listen and communicate.',
    'researcher': 'A researcher studies something to learn new things about it.',
    'research': 'Research means studying something to learn new things about it.',
    'AI': 'AI is a computer program that can write, talk or answer questions.',
    'neurodivergent': 'Neurodivergent means a person’s brain works in a different way from most people.',
    'autistic': '', 'autism': '',
    'design': 'To design something means to plan how it looks and how it works.',
    'co-design': 'Co-design means making something together with the people who will use it.',
    'professor': 'A professor teaches and does research at a university.',
    'university': 'A university is a big school for adults.',
    'virtual reality': 'Virtual reality is a headset that makes you feel like you are in another place.',
    'VR': 'VR means virtual reality. It is a headset that makes you feel like you are in another place.',
    'dissertation': 'A dissertation is a long paper you write at the end of a PhD.',
    'CV': 'A CV is a list of all my work.',
    'master’s': '', 'online': '', 'robot': '', 'decision-makers': 'Decision-makers are people who get to choose.',
    'assignments': 'Assignments are work you do for a class.', 'homework': ''
  };
  const FORMS = { 'intellectual disability': 'intellectual disabilities', 'researcher': 'researchers', 'semester': 'semesters', 'assignments': 'assignment', 'professor': 'professors' };
  const PHRASES = [...Object.keys(DRAFTS), ...Object.values(FORMS).flatMap(f => f.split(','))].map(x => x.toLowerCase());
  const E = (o, k) => o ? (hasv(o[ALIAS[k] || k + 'Simple']) ? o[ALIAS[k] || k + 'Simple'] : (o[k] || '')) : '';
  function erPages() {
    // Easy Read text on each page, so suggestions can say where a word appears
    const out = [], add = (page, label, parts) => out.push({ page, label, text: parts.filter(hasv).join('\n') });
    const p = site.profile || {}, mk = site.market || {}, intro = site.intro || {};
    add('index.html', 'Homepage', [E(p, 'greeting'), E(p, 'tagline'), mk.show ? E(mk, 'title') : '', mk.show ? E(mk, 'text') : '', E(intro, 'heading'), ...(intro.points || []).map(x => x.text), ...(site.tiles || []).flatMap(t => [E(t, 'label'), E(t, 'text')]), ...(site.news || []).map(n => E(n, 'text'))]);
    add('projects.html', 'Projects', [E(site.projectsPage || {}, 'intro'), ...(site.projects || []).flatMap(x => [E(x, 'title'), E(x, 'text')])]);
    (site.projects || []).forEach(x => {
      const st = x.story;
      add('project:' + x.id, x.short || x.title, st ? [E(st, 'summary'), ...(st.steps || []).flatMap(s => [E(s, 'heading'), E(s, 'text'), ...(s.quotes || []).map(q => q.text)]), E(st, 'takeaway'), E(st, 'team')] : [E(x, 'text'), E(x, 'role'), E(x, 'partners'), E(x, 'methods')]);
    });
    const t = site.teaching || {};
    add('teaching.html', 'Teaching', [E(t, 'heading'), E(t, 'text'), ...(t.courses || []).map(c => E(c, 'text')), E(t, 'ready'), E(t, 'mentoring')]);
    add('clinical.html', 'Clinical', [E(t, 'clinicalLabel'), E(t, 'clinicalIntro'), ...(t.clinical || []).map(c => E(c, 'text')), E(t, 'credentials')]);

    return out;
  }
  const reEsc = x => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = forms => new RegExp(`(^|[^\\p{L}\\p{N}])(${forms.map(reEsc).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'iu');
  const formsOf = g => [g.word, ...String(g.forms || '').split(',')].map(x => x.trim()).filter(Boolean);
  const plainText = s => String(s || '').replace(/\*\*|\*|\[([^\]]+)\]\([^)]*\)/g, '$1');
  function whereWord(forms, pages = erPages()) { const re = wordRe(forms); return pages.filter(pg => re.test(plainText(pg.text))); }
  const COMMON_LONG = new Set(['understand', 'everything', 'themselves', 'sometimes', 'different', 'communicate', 'conversation', 'information', 'important', 'something', 'together']);
  function suggestions(pagesFilter) {
    const pages = erPages().filter(pg => !pagesFilter || pagesFilter.includes(pg.page));
    const known = new Set([...(site.glossary || []).flatMap(formsOf), ...(site.glossaryIgnore || [])].map(x => x.toLowerCase()));
    const found = new Map();
    for (const pg of pages) {
      const txt = plainText(pg.text);
      for (const w of Object.keys(DRAFTS)) {
        const forms = [w, ...(FORMS[w] ? FORMS[w].split(',') : [])];
        if (forms.some(f => known.has(f.toLowerCase()))) continue;
        if (wordRe(forms).test(txt)) { const e = found.get(w) || { word: w, def: DRAFTS[w], forms: FORMS[w] || '', pages: [] }; e.pages.push(pg.label); found.set(w, e); }
      }
      for (const m of txt.matchAll(/\b[\p{L}][\p{L}'’-]{11,}\b/gu)) {
        const w = m[0].toLowerCase();
        if (COMMON_LONG.has(w) || known.has(w) || PHRASES.some(k => k.includes(w) || w.includes(k)) || [...found.keys()].some(k => w.includes(k.toLowerCase()))) continue;
        const e = found.get(w) || { word: w, def: '', forms: '', pages: [] };
        if (!e.pages.includes(pg.label)) e.pages.push(pg.label);
        found.set(w, e);
      }
    }
    return [...found.values()];
  }
  function renderWords(host) {
    site.glossary ||= []; site.glossaryIgnore ||= [];
    const pages = erPages();
    const sug = suggestions();
    host.innerHTML = `<h2>Easy Read words</h2><p class="hint">In Easy Read, people can tap a word to see what it means. Only the words you switch on below can be tapped, and only their first use on each page. Nothing is switched on until you do it.</p>
      <h3 class="chk-h">Words to review (${sug.length})</h3><p class="hint" style="margin-top:-4px">Found in your Easy Read text. Add a word to your list to write what it means, or ignore it. Suggested explanations are drafts: check that they sound like you.</p>
      <div id="sugg">${sug.length ? '' : '<p class="hint">Nothing new to review.</p>'}</div>
      <h3 class="chk-h">Your word list (${site.glossary.length})</h3><div id="wlist">${site.glossary.length ? '' : '<p class="hint">No words yet.</p>'}</div>
      <button type="button" class="small" id="wadd">+ Add a word</button>
      ${site.glossaryIgnore.length ? `<h3 class="chk-h">Ignored (${site.glossaryIgnore.length})</h3><p class="hint">${site.glossaryIgnore.map(w => `<button type="button" class="small ghost" data-unignore="${esc(w)}" title="Stop ignoring">${esc(w)} ↺</button>`).join(' ')}</p>` : ''}`;
    const sbox = host.querySelector('#sugg');
    sug.forEach(sg => {
      const row = el(`<div class="sugg"><div><b>${esc(sg.word)}</b> <span class="d">· ${esc(sg.pages.join(', '))}</span>${sg.def ? `<div class="d">Draft: ${esc(sg.def)}</div>` : ''}</div><div class="btns"><button type="button" class="small">Add to my list</button><button type="button" class="small ghost">Ignore</button></div></div>`);
      const [add, ign] = row.querySelectorAll('button');
      add.onclick = () => { site.glossary.push({ word: sg.word, forms: sg.forms, def: sg.def, on: false, draft: !!sg.def }); changed(true); };
      ign.onclick = () => { site.glossaryIgnore.push(sg.word); changed(true); };
      sbox.appendChild(row);
    });
    const list = host.querySelector('#wlist');
    site.glossary.forEach((g, i) => {
      const where = hasv(g.word) ? whereWord(formsOf(g), pages).map(p => p.label) : [];
      const row = el(`<div class="wrow"><div class="top"><span class="w">${esc(g.word || 'New word')}</span>
        <label class="sw"><input type="checkbox"${g.on ? ' checked' : ''}> Tap to explain</label></div>
        <div class="where">${where.length ? 'Appears on: ' + esc(where.join(', ')) : 'Not on any page right now'}${g.draft ? ' · <span class="draft">Draft explanation: please check</span>' : ''}</div>
        <input class="inp" type="text" data-k="word" placeholder="Word" aria-label="Word">
        <input class="inp" type="text" data-k="forms" placeholder="Other forms, separated by commas (e.g. semesters)" aria-label="Other forms">
        <textarea data-k="def" placeholder="What it means, in one or two short sentences" aria-label="What ${esc(g.word || 'this word')} means"></textarea>
        <div style="display:flex;justify-content:flex-end;margin-top:6px"><button type="button" class="small ghost danger">Remove</button></div></div>`);
      row.querySelectorAll('[data-k]').forEach(inp => { inp.value = g[inp.dataset.k] || ''; inp.addEventListener('input', () => { g[inp.dataset.k] = inp.value; if (inp.dataset.k === 'def') g.draft = false; changed(); }); inp.addEventListener('change', () => renderPanel()); });
      row.querySelector('.sw input').onchange = e => {
        if (e.target.checked && !hasv(g.def)) { e.target.checked = false; toast('Write what the word means first.'); return; }
        g.on = e.target.checked; changed();
      };
      row.querySelector('.danger').onclick = () => { if (confirm(`Remove “${g.word}” from your word list?`)) { site.glossary.splice(i, 1); changed(true); } };
      list.appendChild(row);
    });
    host.querySelector('#wadd').onclick = () => { site.glossary.push({ word: '', forms: '', def: '', on: false }); changed(true); };
    host.querySelectorAll('[data-unignore]').forEach(b => b.onclick = () => { site.glossaryIgnore = site.glossaryIgnore.filter(w => w !== b.dataset.unignore); changed(true); });
  }
  // After an edit, ask whether to update word explanations for the pages that changed (never switches anything on).
  const SECTION_PAGES = { profile: ['index.html'], market: ['index.html'], intro: ['index.html'], tiles: ['index.html'], news: ['index.html'], projects: null, teaching: ['teaching.html'], mentoring: ['teaching.html'], clinical: ['clinical.html'], footer: ['index.html'] };
  let askTimer = null, asked = {};
  function askAboutWords() {
    clearTimeout(askTimer);
    if (!(current in SECTION_PAGES) || asked[current]) return;
    askTimer = setTimeout(() => {
      const pf = SECTION_PAGES[current] || null;
      const pages = erPages().filter(pg => !pf || pf.includes(pg.page) || (current === 'projects' && (pg.page === 'projects.html' || pg.page.startsWith('project:'))));
      const sug = suggestions(pages.map(p => p.page));
      const onWords = (site.glossary || []).filter(g => g.on && hasv(g.word) && whereWord(formsOf(g), pages).length).map(g => g.word);
      if (!sug.length && !onWords.length) return;
      asked[current] = true;
      document.querySelector('.wprompt')?.remove();
      const box = el(`<div class="wprompt" role="status"><b>You changed ${esc(SECTIONS[current].label)}. Do you want to update your Easy Read word explanations?</b>
        ${sug.length ? `Words to review: ${esc(sug.slice(0, 6).map(x => x.word).join(', '))}${sug.length > 6 ? '…' : ''}.` : ''}
        ${onWords.length ? ` Explained words on these pages: ${esc(onWords.join(', '))}. Check they still fit.` : ''}
        <div class="btns"><button type="button" class="small primary">Review words</button><button type="button" class="small">Not now</button></div></div>`);
      const [yes, no] = box.querySelectorAll('button');
      yes.onclick = () => go('words');
      no.onclick = () => box.remove();
      const host = $('panel'); host.insertBefore(box, host.querySelector('h2')?.parentElement || host.firstChild);
    }, 2500);
  }

  // ---------- Labels & sections ----------
  // Every fixed word on the site, and every part that can be taken away. Saved in site.ui[key] = { text, textSimple, hide }.
  // [key, where it shows, Detailed default, Easy Read default, can be hidden]
  const UI_GROUPS = [
    ['Menu at the top', [
      ['nav.about', 'Menu: About', 'About', 'About', 1], ['nav.projects', 'Menu: Projects', 'Projects', 'Projects', 1],
      ['nav.publications', 'Menu: Publications', 'Publications', 'Publications', 1], ['nav.teaching', 'Menu: Teaching', 'Teaching', 'Teaching', 1],
      ['nav.clinical', 'Menu: Clinical (rename it in the Clinical tab)', '', '', 1], ['nav.cv', 'Menu: CV (rename it in About you)', '', '', 1],
      ['menu.lead', 'Projects menu: heading over your projects', 'Projects', 'My projects', 0], ['menu.all', 'Link to all projects', 'See all projects', 'See all my projects', 0],
      ['menu.button', 'Phone menu button', 'Menu', 'Menu', 0], ['menu.close', 'Phone menu button when open', 'Close', 'Close', 0], ['skip', 'Hidden link for keyboard users', 'Skip to content', 'Skip to content', 0]]],
    ['Homepage', [
      ['contact.email', 'Email link', '', '', 1], ['contact.copy', 'Copy button (Easy Read)', 'Copy', 'Copy', 0], ['contact.copied', 'After copying', 'Copied', 'Copied', 0],
      ['contact.scholar', 'Google Scholar link', 'Google Scholar', 'Google Scholar', 1], ['contact.linkedin', 'LinkedIn link', 'LinkedIn', 'LinkedIn', 1],
      ['home.points', 'Points with emoji (Easy Read)', '', '', 1], ['home.tiles', 'Homepage buttons', '', '', 1], ['home.news', 'News', '', '', 1],
      ['news.more', 'News: Show more', 'Show more', 'Show more', 0], ['news.less', 'News: Show less', 'Show less', 'Show less', 0]]],
    ['Projects page', [
      ['projects.scholar', 'Link to Google Scholar', 'View publications on Google Scholar', 'All my papers on Google Scholar', 1],
      ['projects.myRole', 'Line under each title', 'My role:', 'My role:', 1], ['projects.seeProcess', 'Button that opens the steps', 'See the process', 'See the process', 0],
      ['projects.peekTitle', 'Heading over the steps', 'From beginning to end', 'From beginning to end', 0], ['projects.openFull', 'Button to the project page', 'Open the full project', 'Open the full project', 0],
      ['projects.seeStory', 'Button to the project page (Easy Read)', 'See the whole story', 'See the whole story', 0],
      ['projects.collab', 'Collaborations section', '', '', 1], ['projects.collabLink', 'Link on each collaboration', 'Project page', 'See the project', 0]]],
    ['Each project page', [
      ['project.picker', 'Small word over the project switcher', 'Project', 'My project', 0], ['project.authors', 'Author line', '', '', 1],
      ['project.paperButton', 'Paper button', 'Paper', 'Read the paper', 1],
      ['fact.role', 'Box: My role', 'My role', 'What I did', 1], ['fact.partners', 'Box: Partners', 'Partners', 'Who I worked with', 1],
      ['fact.methods', 'Box: Methods', 'Methods', 'How we did it', 1], ['fact.years', 'Box: When', 'When', 'When', 1],
      ['project.papers', 'Papers from this project', 'Papers from this project', 'Papers from this project', 1],
      ['project.related', 'Related projects (each project can also set its own)', 'Projects designed with this method', 'Projects we made in this class', 1],
      ['project.press', 'In the news', 'In the news', 'News stories', 1],
      ['project.step', 'Word before step numbers', 'Step', 'Step', 0], ['project.of', 'Easy Read: Step 1 “of” 5', 'of', 'of', 0],
      ['project.said', 'After a person’s name in a quote (Easy Read)', 'said:', 'said:', 0],
      ['project.takeaway', 'Takeaway line', '', '', 1], ['project.team', 'Team', 'Team', 'Who I worked with', 1]]],
    ['Teaching page', [
      ['teaching.statement', 'Teaching statement link', 'Teaching statement (PDF)', 'Teaching statement (PDF)', 0],
      ['teaching.courses', 'Courses section', '', '', 1], ['teaching.mentoring', 'Mentoring section', '', '', 1],
      ['course.semesters', 'Opened course: semesters (each course can set its own)', 'Semesters taught', 'When I taught it', 1],
      ['course.highlights', 'Opened course: bullet points', 'Highlights', 'About the class', 1],
      ['course.examples', 'Opened course: examples', 'Student project examples', 'Projects my students made', 1],
      ['course.materials', 'Opened course: materials', 'Materials', 'Things to read', 1],
      ['mentor.count', 'Count line (“16 students: …”)', 'students', 'students', 1], ['mentor.filters', 'Filter buttons', '', '', 1],
      ['mentor.coauthors', 'Filter: co-authors', 'Co-authors', 'Wrote a paper with me', 1], ['mentor.all', 'Filter: all', 'All', 'All', 0],
      ['mentor.chip', 'Tag on co-authors', 'Co-author', 'Wrote a paper with me', 1], ['mentor.now', 'Before where they are now', 'Now:', 'Now:', 1]]],
    ['Clinical page', [['clinical.credentials', 'Credentials line', '', '', 1]]],
    ['Publications page', [
      ['pubs.title', 'Page heading', 'Publications', 'My papers', 0], ['pubs.scholar', 'Link to Google Scholar', 'Google Scholar', 'Google Scholar', 1],
      ['pubs.updated', 'Date it was last updated', 'Last updated', 'Last updated', 1], ['pubs.pictures', 'Small pictures beside papers', '', '', 1],
      ['pubs.projectTags', 'Project tags on papers', '', '', 1], ['pubs.erProject', 'Before the project tag (Easy Read)', 'Project:', 'Project:', 0],
      ['pubs.cited', 'Citations: “Cited”', 'Cited', 'Cited', 0], ['pubs.times', 'Citations: “times”', 'times', 'times', 0],
      ['pubs.erTitle', 'Easy Read card: title', 'Title:', 'Title:', 0], ['pubs.erWho', 'Easy Read card: authors', 'Who wrote it:', 'Who wrote it:', 0],
      ['pubs.erYear', 'Easy Read card: year', 'Year:', 'Year:', 0], ['pubs.erWhere', 'Easy Read card: venue', 'Where:', 'Where:', 0],
      ['pubs.erAbout', 'Easy Read card: summary', 'What it is about:', 'What it is about:', 0]]],
    ['Every page', [['footer', 'Footer (edit its words in the Footer tab)', '', '', 1]]]
  ];
  function renderUI(host) {
    site.ui ||= {};
    if (!$('uiCss')) document.head.appendChild(Object.assign(document.createElement('style'), { id: 'uiCss', textContent: '.uigrp{border:1px solid var(--line);border-radius:8px;margin:0 0 8px;background:#fff}.uigrp>summary{cursor:pointer;padding:10px 12px;font-weight:700;font-size:14.5px}.uirows{padding:0 12px 10px}.uirow{display:grid;grid-template-columns:1fr 1fr auto;gap:4px 6px;align-items:center;padding:7px 0;border-top:1px solid var(--line)}.uiw{font-size:13px;color:var(--soft);grid-column:1/-1}.uirow .inp{min-width:0;width:100%}.uirow input.v-simple{background:#f1f6f2;border-color:#b9d1bf}.uishow{font-weight:400;font-size:13px;white-space:nowrap}' }));
    host.innerHTML = `<h2>Labels &amp; sections</h2><p class="hint">Every fixed word on the site is here. Type to rename it; leave a box empty to keep the default (shown faintly). Untick <b>Show</b> to take that part off the site. You can also click any heading or label in the preview and type over it.</p>
      <div id="uiExtra"></div>`;
    renderFields(host.querySelector('#uiExtra'), site, [{ k: 'navExtra', t: 'list', l: 'Extra links in the top menu', item: 'link', summary: x => x.label, fields: [{ k: 'label', l: 'Name' }, { k: 'labelSimple', l: 'Easy Read name (optional)' }, { k: 'url', l: 'Web address or file' }], help: 'They show after Clinical, before CV.' }]);
    for (const [g, rows] of UI_GROUPS) {
      const box = el(`<details class="uigrp"><summary>${esc(g)}</summary><div class="uirows"></div></details>`);
      const list = box.querySelector('.uirows');
      for (const [k, what, d, ds, hideable] of rows) {
        const u = site.ui[k] || {};
        const row = el(`<div class="uirow"><div class="uiw">${esc(what)}</div>
          ${d || ds ? `<input class="inp" type="text" data-f="text" placeholder="${esc(d)}" aria-label="${esc(what)}, Detailed"><input class="inp v-simple" type="text" data-f="textSimple" placeholder="${esc(ds)}" aria-label="${esc(what)}, Easy Read">` : '<span></span><span></span>'}
          ${hideable ? `<label class="check uishow"><input type="checkbox"${u.hide ? '' : ' checked'}> Show</label>` : '<span></span>'}</div>`);
        const save = () => { const o = site.ui[k] || {}; for (const key of ['text', 'textSimple']) if (!hasv(o[key])) delete o[key]; if (!o.hide) delete o.hide; if (Object.keys(o).length) site.ui[k] = o; else delete site.ui[k]; changed(); };
        row.querySelectorAll('[data-f]').forEach(i => { i.value = u[i.dataset.f] || ''; i.addEventListener('input', () => { (site.ui[k] ||= {})[i.dataset.f] = i.value; save(); }); });
        const cb = row.querySelector('.uishow input'); if (cb) cb.addEventListener('change', () => { (site.ui[k] ||= {}).hide = !cb.checked; save(); });
        list.appendChild(row);
      }
      host.appendChild(box);
    }
    host.appendChild(el(`<p class="hint" style="margin-top:12px">Column 1 is the Detailed version, column 2 (tinted) is Easy Read. An empty Easy Read box uses its own default.</p>`));
  }

  // ---------- publications panel ----------
  const PUB_CATS_DEFAULT = [['conference', 'Conference and journal papers: conference'], ['journal', 'Conference and journal papers: journal'], ['review', 'Under review'], ['other', 'Other publications']];
  const PUB_CATS = () => [['', 'Automatic (from the venue)'], ...(((site.publications || {}).sections || []).length ? site.publications.sections.flatMap(x => { const inc = String(x.includes || '').split(',').map(c => c.trim()).filter(Boolean); return inc.length ? inc.map(c => [c, `${x.label}: ${c}`]) : [[x.key, x.label]]; }) : PUB_CATS_DEFAULT)];
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function renderPubs(host) {
    const P = site.publications;
    host.innerHTML = `<h2>Publications</h2><p class="hint">Your list comes from Google Scholar every Monday, and anything you change here wins over Google Scholar. You can hide any paper, add a badge (like “Best Paper”), and add Easy Read summaries. Papers that aren't on Scholar yet go under “Not on Scholar yet.”</p>`;
    const top = el('<div></div>'); host.appendChild(top);
    renderFields(top, P, [{ k: 'intro', t: 'area', l: 'Intro on the publications page' }, { k: 'introSimple', t: 'area', l: 'Easy Read intro (one sentence per line)' }, { k: 'showCitations', t: 'bool', l: 'Show how many times each paper was cited' },
      { k: 'tagColor', l: 'Color of the project tags (6-digit code)', help: 'Purple #6a2c70 · teal #1f6f8b · blue #4a90c8 · green #2f6b3a · orange #b4530f' },
      { k: 'sections', t: 'list', l: 'Sections on the page, in order', item: 'section', summary: x => x.label, fields: [{ k: 'label', l: 'Heading' }, { k: 'labelSimple', l: 'Easy Read heading' }, { k: 'key', l: 'Short code (no spaces)' }, { k: 'includes', l: 'Also include these kinds (e.g. conference, journal)' }],
        help: 'Use the arrows to reorder. Move a paper to another section with “Change details” on the paper. Papers in a section that no longer exists show in the last one.' }]);
    host.appendChild(el(`<h2 style="font-size:16px;margin:18px 0 8px">From Google Scholar${pubs.updated ? ` · updated ${esc(new Date(pubs.updated).toLocaleDateString())}` : ''}</h2>`));
    const noteFor = (title, make) => {
      let n = (P.notes ||= []).find(n => n.match && norm(title).includes(norm(n.match)));
      if (!n && make) { n = { match: title.slice(0, 60), badge: '', plain: '', hide: false, featured: false }; P.notes.push(n); }
      return n;
    };
    for (const p of [...(pubs.items || [])].sort((a, b) => (parseInt(b.year) || 0) - (parseInt(a.year) || 0))) {
      const n = noteFor(p.title) || {};
      const card = el(`<div class="pub"><div class="tt">${esc(p.title)}</div><div class="meta">${esc(p.authors)} · ${esc(p.venue)} · ${esc(p.year)}${p.citations ? ` · cited ${esc(p.citations)}×` : ''}</div>
        <div class="row"><label class="check" style="font-weight:400"><input type="checkbox" data-k="hide"${n.hide ? ' checked' : ''}> Hide</label></div>
        <div class="field" style="margin:8px 0 0"><input class="inp" type="text" data-k="badge" placeholder="Badge (optional), e.g. Best Paper Honorable Mention" aria-label="Badge"></div>
        <details style="margin-top:8px"><summary style="cursor:pointer;font-size:13.5px;font-weight:700">Change details, section or project</summary>
          <div class="field" style="margin:8px 0 0"><label>Section</label><select data-k="category">${PUB_CATS().map(([v, l]) => `<option value="${v}">${l}</option>`).join('')}</select></div>
          <div class="field" style="margin:8px 0 0"><label>Show under project</label><select data-k="project"><option value="">None</option>${(site.projects || []).map(x => `<option value="${esc(x.id)}">${esc(x.short || x.title)}</option>`).join('')}</select></div>
          <div class="field" style="margin:8px 0 0"><label>Small picture beside the paper</label><div style="display:flex;gap:6px"><input class="inp" type="text" data-k="image" placeholder="Empty uses the project's picture" aria-label="Picture"><button type="button" data-pickimg>Choose…</button></div></div>
          <div class="field" style="margin:8px 0 0"><label>Position within its year (1 = first, to match your CV)</label><input class="inp" type="number" min="1" data-k="rank" aria-label="Position within its year"></div>
          ${['title', 'authors', 'venue', 'year', 'url'].map(k => `<div class="field" style="margin:8px 0 0"><input class="inp" type="text" data-k="${k}" placeholder="${{ title: 'Title', authors: 'Authors', venue: 'Venue', year: 'Year', url: 'Link' }[k]} (leave empty to use Google Scholar's)" aria-label="${k}"></div>`).join('')}
        </details>
        <div class="field" style="margin:8px 0 0"><textarea class="plain" data-k="plain" placeholder="Easy Read summary (optional)" aria-label="Easy Read summary" style="min-height:56px"></textarea></div></div>`);
      card.querySelector('[data-k=badge]').value = n.badge || '';
      card.querySelector('[data-pickimg]').onclick = () => libraryPicker(path => { const i = card.querySelector('[data-k=image]'); i.value = path; i.dispatchEvent(new Event('input')); }, x => /\.(png|jpe?g|webp|gif|svg)$/i.test(x));
      ['title', 'authors', 'venue', 'year', 'url', 'project', 'category', 'image', 'rank'].forEach(k => { const i = card.querySelector(`[data-k=${k}]`); if (i) i.value = n[k] || ''; });
      card.querySelector('[data-k=plain]').value = n.plain || '';
      card.querySelectorAll('[data-k]').forEach(i => i.addEventListener(i.type === 'checkbox' || i.tagName === 'SELECT' ? 'change' : 'input', () => {
        const note = noteFor(p.title, true); note[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; changed();
      }));
      host.appendChild(card);
    }
    if (!(pubs.items || []).length) host.appendChild(el(`<p class="hint">No Scholar list yet. It appears after the weekly update runs (or run it now from the Actions tab on GitHub).</p>`));
    const man = el('<div style="margin-top:18px"></div>'); host.appendChild(man);
    renderFields(man, P, [{ k: 'manual', t: 'list', l: 'Not on Scholar yet (under review, in press…)', item: 'paper', fields: [{ k: 'title', l: 'Title' }, { k: 'authors', l: 'Authors (e.g. R Lowy, J Kim)' }, { k: 'venue', l: 'Venue or status' }, { k: 'year', l: 'Year' }, { k: 'rank', l: 'Position within its year (1 = first)' }, { k: 'url', l: 'Link (optional)' },
        { k: 'image', t: 'media', l: 'Small picture (optional; empty uses the project picture)', accept: 'image/*' },
        { k: 'category', t: 'select', l: 'Section', options: PUB_CATS }, { k: 'project', t: 'select', l: 'Show under project', options: [['', 'None'], ...(site.projects || []).map(x => [x.id, x.short || x.title])] }],
      help: 'Once a paper appears on Scholar, delete it here so it isn\'t listed twice. (Matching titles are only shown once anyway.)' }]);
  }

  // ---------- theme panel ----------
  const PRESETS = {
    'Dissertation slides': { ink: '#1f2429', soft: '#5b636b', line: '#dadee2', panel: '#f2f3f4', link: '#17415f', warm: '#b4530f' },
    'Deep navy': { ink: '#18222d', soft: '#56606b', line: '#d7dde3', panel: '#eef2f5', link: '#123a63', warm: '#a8480b' },
    'Teal and clay': { ink: '#1c2626', soft: '#56625f', line: '#d9e0de', panel: '#eff3f2', link: '#145e6c', warm: '#a54a22' },
    'Plum': { ink: '#251f29', soft: '#5f5866', line: '#ddd8e0', panel: '#f3f1f4', link: '#5b2655', warm: '#a8452f' }
  };
  const COLOR_LABELS = { ink: 'Text', soft: 'Quiet text (dates, authors)', line: 'Lines', panel: 'Light gray', link: 'Links and buttons', warm: 'Orange pop (focus outline, takeaway line)' };
  const SECTION_DEFAULT = { research: '#1f6f8b', portfolio: '#2f6b3a', publications: '#6a2c70', clinic: '#4a90c8' };
  const HEAD_FONTS = ['Open Sans', 'Atkinson Hyperlegible', 'Lexend', 'Inter', 'Source Sans 3', 'Work Sans', 'IBM Plex Sans', 'Nunito Sans', 'Source Serif 4', 'Lora'];
  const QUOTE_FONTS = ['EB Garamond', 'Source Serif 4', 'Lora', 'Libre Baskerville', 'Newsreader', 'Open Sans'];
  const lum = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0; const v = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  const contrastRows = T => [['Text', T.ink, '#ffffff', 4.5], ['Quiet text', T.soft, '#ffffff', 4.5], ['Links', T.link, '#ffffff', 4.5], ['Orange pop', T.warm, '#ffffff', 4.5], ['Quiet text on light gray', T.soft, T.panel, 4.5]];
  function renderTheme(host) {
    const T = site.theme;
    T.sections ||= { ...SECTION_DEFAULT };
    host.innerHTML = `<h2>Colors and fonts</h2><p class="hint">Try anything: the preview updates as you go, and nothing changes on your live site until you press Save.</p>
      <span class="lbl" style="font-weight:700;font-size:13.5px">Palettes</span>
      <div class="swatches">${Object.entries(PRESETS).map(([n, p]) => `<button type="button" class="preset" data-p="${esc(n)}"${T.preset === n ? ' style="border-color:var(--accent);border-width:2px"' : ''}><span class="chips">${['panel', 'soft', 'link', 'ink', 'warm'].map(k => `<i style="background:${p[k]}"></i>`).join('')}</span>${esc(n)}</button>`).join('')}</div>
      <div class="colors">${Object.entries(COLOR_LABELS).map(([k, l]) => `<div><div style="font-size:12.5px;font-weight:700;margin-bottom:3px">${esc(l)}</div><div class="color"><input type="color" data-k="${k}" value="${esc(T[k])}" aria-label="${esc(l)}"><input class="inp" type="text" data-hex="${k}" value="${esc(T[k])}" aria-label="${esc(l)} hex code"></div></div>`).join('')}</div>
      <div class="contrast" id="contrast"></div>
      <span class="lbl" style="font-weight:700;font-size:13.5px;display:block;margin-bottom:6px">Accent color (timeline, step labels, tap-to-explain words)</span>
      <div class="colors" style="margin-bottom:16px">${SECTION_OPTS.map(([k, l]) => `<div><div style="font-size:12.5px;font-weight:700;margin-bottom:3px">${esc(l)}</div><div class="color"><input type="color" data-sk="${k}" value="${esc(T.sections[k] || SECTION_DEFAULT[k])}" aria-label="${esc(l)} color"><input class="inp" type="text" data-shex="${k}" value="${esc(T.sections[k] || '')}" aria-label="${esc(l)} hex code"></div></div>`).join('')}</div>
      <div class="field"><label for="hf">Heading font</label><select id="hf">${[...new Set([T.headingFont, ...HEAD_FONTS])].map(f => `<option${f === T.headingFont ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></div>
      <div class="field"><label for="bf">Body font</label><select id="bf">${[...new Set([T.bodyFont, ...HEAD_FONTS])].map(f => `<option${f === T.bodyFont ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select><div class="help">Atkinson Hyperlegible and Lexend were designed for readability.</div></div>
      <div class="field"><label for="qf">Quote font (click-through box)</label><select id="qf">${[...new Set([T.quoteFont, ...QUOTE_FONTS])].map(f => `<option${f === T.quoteFont ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></div>
      <div class="field"><label for="cf">Or type any Google Font name for headings</label><input class="inp" id="cf" type="text" placeholder="e.g. Crimson Pro"></div>`;
    const contrast = () => {
      host.querySelector('#contrast').innerHTML = '<b>Readability check</b> (WCAG AA, on white)<br>' + contrastRows(T).map(([l, a, b, need]) => { const r = ratio(a, b); return `${esc(l)}: ${r.toFixed(1)}:1 <span class="${r >= need ? 'ok' : 'bad'}">${r >= need ? 'passes' : 'too low'}</span>`; }).join('<br>');
    };
    contrast();
    const setColor = (k, v) => { T[k] = v; T.preset = 'Custom'; host.querySelector(`[data-k="${k}"]`).value = v; host.querySelector(`[data-hex="${k}"]`).value = v; contrast(); changed(); };
    host.querySelectorAll('input[data-k]').forEach(i => i.addEventListener('input', () => setColor(i.dataset.k, i.value)));
    host.querySelectorAll('[data-hex]').forEach(i => i.addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test(i.value.trim())) setColor(i.dataset.hex, i.value.trim().toLowerCase()); else { i.value = T[i.dataset.hex]; toast('Use a 6-digit color code like #b4530f.'); } }));
    const setSec = (k, v) => { T.sections[k] = v; host.querySelector(`[data-sk="${k}"]`).value = v; host.querySelector(`[data-shex="${k}"]`).value = v; changed(); };
    host.querySelectorAll('[data-sk]').forEach(i => i.addEventListener('input', () => setSec(i.dataset.sk, i.value)));
    host.querySelectorAll('[data-shex]').forEach(i => i.addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test(i.value.trim())) setSec(i.dataset.shex, i.value.trim().toLowerCase()); else { i.value = T.sections[i.dataset.shex] || ''; toast('Use a 6-digit color code like #1f6f8b.'); } }));
    host.querySelectorAll('.preset').forEach(b => b.onclick = () => { Object.assign(T, PRESETS[b.dataset.p], { preset: b.dataset.p }); changed(true); });
    host.querySelector('#hf').onchange = e => { T.headingFont = e.target.value; changed(); };
    host.querySelector('#bf').onchange = e => { T.bodyFont = e.target.value; changed(); };
    host.querySelector('#qf').onchange = e => { T.quoteFont = e.target.value; changed(); };
    host.querySelector('#cf').onchange = e => { const v = e.target.value.trim(); if (v) { T.headingFont = v; changed(); toast(`Trying “${v}”. If the preview doesn't change, check the spelling on fonts.google.com.`); } };
  }

  // ---------- accessibility checks ----------
  // Each problem: [level, section, message]. level "fix" = needed for accessibility, "tip" = suggested.
  function findIssues() {
    const out = [];
    if (!site) return out;
    const isImg = p => hasv(p) && isImage(p);
    const alt = (sec, where, src, a) => { if (isImg(src) && !hasv(a)) out.push(['fix', sec, `${where}: add a description of the picture for screen readers.`]); };
    const p = site.profile || {};
    alt('profile', 'Headshot', p.headshot, p.headshotAlt);
    if (!hasv(p.headshot)) out.push(['tip', 'profile', 'Add a headshot. It is the first thing visitors see.']);
    (site.tiles || []).forEach(t => {
      alt('tiles', `Homepage button “${t.label}”`, t.image, t.imageAlt);
      if (!hasv(t.image)) out.push(['tip', 'tiles', `Homepage button “${t.label}” has no picture yet. It shows its emoji ${t.emoji || ''} instead.`]);
      if (t.kind === 'custom' && !hasv(t.url)) out.push(['fix', 'tiles', `Homepage button “${t.label}” has no web address.`]);
    });
    (site.projects || []).forEach(pr => {
      const name = `“${pr.short || pr.title}”`;
      alt('projects', `${name} picture`, pr.image, pr.imageAlt);
      if (!hasv(pr.image)) out.push(['tip', 'projects', `${name} has no picture yet. It shows its emoji instead.`]);
      if (!hasv(pr.theme)) out.push(['tip', 'projects', `${name} has no setting, so it has no colored tag.`]);
      if (pr.story && !pr.story.published) out.push(['tip', 'projects', `${name} has a draft story that isn't published yet.`]);
      if (!hasv(pr.plain)) out.push(['tip', 'projects', `${name} has no Easy Read summary. Easy Read shows the Detailed summary.`]);
      if (!hasv(pr.id)) out.push(['fix', 'projects', `${name} needs a web name so its page has an address.`]);
      const st = pr.story;
      if (st) {
        alt('projects', `${name} top picture`, st.hero && st.hero.src, st.hero && st.hero.alt);
        (st.steps || []).forEach((s, i) => {
          alt('projects', `${name}, step ${i + 1}`, s.media && s.media.src, s.media && s.media.alt);
          if (!(s.media && hasv(s.media.src))) out.push(['tip', 'projects', `${name}, step ${i + 1} (${s.label || s.heading}) has no picture yet.`]);
          if (!hasv(s.plain)) out.push(['tip', 'projects', `${name}, step ${i + 1} has no Easy Read text.`]);
        });
      }
    });
    ((site.teaching || {}).mentees || []).forEach(m => alt('mentoring', `Photo of ${m.name}`, m.image, m.imageAlt));
    const drafts = []; (function walk(o, sec) { if (!o || typeof o !== 'object') return; for (const k in o) { if (/Draft$/.test(k) && o[k] === true) drafts.push(o[k.slice(0, -5)]); else walk(o[k], sec); } })(site);
    drafts.forEach(x => out.push(['tip', 'checks', `Draft to check: “${String(x || '').slice(0, 70)}”. Edit it or press “Looks good, keep it” where it is (Easy Read drafts show in the Easy Read view).`]));
    ((site.teaching || {}).courses || []).forEach(c => { if (c.page && !c.page.published && (c.page.steps || []).length) out.push(['tip', 'teaching', `“${c.course}” has details people can't open yet.`]); });
    (pubs.items || []).forEach(x => { const n = ((site.publications || {}).notes || []).find(n => hasv(n.match) && norm(x.title).includes(norm(n.match))) || {}; if (!n.hide && !hasv(x.authors) && !hasv(n.authors)) out.push(['tip', 'publications', `“${String(x.title).slice(0, 60)}” has no authors from Google Scholar. Add them under “Change details.”`]); });
    (site.glossary || []).forEach(g => { if (g.on && g.draft) out.push(['tip', 'words', `The explanation of “${g.word}” is still a draft. Check that it sounds like you.`]); });
    if (site.theme) contrastRows(site.theme).forEach(([l, a, b, need]) => { if (ratio(a, b) < need) out.push(['fix', 'theme', `${l} color is too light to read easily (${ratio(a, b).toFixed(1)}:1, needs ${need}:1).`]); });
    return out;
  }
  function updateChecks() {
    const n = findIssues().filter(x => x[0] === 'fix').length;
    const b = document.querySelector('#tabs [data-s=checks]');
    if (b) b.innerHTML = `Accessibility checks${n ? ` <span class="count">${n}</span>` : ' <span class="count ok0">✓</span>'}`;
  }
  function renderChecks(host) {
    const list = findIssues();
    const fix = list.filter(x => x[0] === 'fix'), tip = list.filter(x => x[0] === 'tip');
    const item = ([lvl, sec, msg]) => `<li class="${lvl}"><span>${esc(msg)}</span><button type="button" class="small" data-go="${esc(sec)}">Go there</button></li>`;
    host.innerHTML = `<h2>Accessibility checks</h2><p class="hint">This list updates as you edit. “Needs fixing” items affect people using screen readers or low vision. “Suggestions” make the site and its Easy Read version work better.</p>
      <h3 class="chk-h">Needs fixing (${fix.length})</h3>${fix.length ? `<ul class="checks">${fix.map(item).join('')}</ul>` : '<p class="hint">Nothing to fix. 🎉</p>'}
      <h3 class="chk-h">Suggestions (${tip.length})</h3>${tip.length ? `<ul class="checks">${tip.map(item).join('')}</ul>` : '<p class="hint">No suggestions.</p>'}`;
    host.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  }

  // ---------- HTML & code ----------
  const CODE_FILES = ['index.html', 'projects.html', 'project.html', 'teaching.html', 'clinical.html', 'publications.html', 'portfolio.html', 'style.css', 'site.js', 'logo.svg', 'editor.html', 'editor.js', 'README.md'];
  const code = { path: 'index.html', text: '', orig: '', loaded: false };
  async function loadCode(path) {
    code.path = path; code.loaded = false;
    try {
      if (cfg().token) { const f = await gh(path); if (!f) throw new Error('not found'); shas[path] = f.sha; code.text = code.orig = unb64(f.content); }
      else { const r = await fetch(path, { cache: 'no-cache' }); if (!r.ok) throw new Error('not found'); code.text = code.orig = await r.text(); }
      code.loaded = true;
    } catch (e) { code.text = code.orig = ''; toast('Could not open ' + path + ': ' + e.message); }
  }
  function download(name, text, type = 'text/plain') {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type }));
    a.download = name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function pageSnapshot() {
    // One self-contained HTML file of the page in the preview, in the version you are viewing.
    const doc = $('pv').contentDocument;
    if (!doc) throw new Error('preview not ready');
    const clone = doc.documentElement.cloneNode(true);
    clone.querySelectorAll('script').forEach(s => s.remove());
    const css = await fetch('style.css', { cache: 'no-cache' }).then(r => r.text()).catch(() => '');
    clone.querySelectorAll('link[rel=stylesheet][href="style.css"]').forEach(l => { const st = doc.createElement('style'); st.textContent = css; l.replaceWith(st); });
    const base = location.href.replace(/[^/]*$/, '');
    clone.querySelectorAll('[src],[href]').forEach(n => ['src', 'href'].forEach(a => { const v = n.getAttribute(a); if (v && !/^(https?:|mailto:|#|data:|blob:)/.test(v)) n.setAttribute(a, base + v); }));
    clone.querySelectorAll('img[src^="blob:"]').forEach(n => n.setAttribute('src', ''));
    const root = doc.documentElement.style.cssText;
    if (root) clone.setAttribute('style', root);
    return '<!DOCTYPE html>\n' + clone.outerHTML;
  }
  function renderCode(host) {
    host.innerHTML = `<h2>HTML &amp; code</h2><p class="hint">For direct edits to the site's files. Your words, pictures and colors are easier to change in the other tabs; changes made there are kept in <code>content/site.json</code>, which this tab doesn't touch.</p>
      <div class="field"><label for="codeFile">File</label><select id="codeFile">${CODE_FILES.map(f => `<option${f === code.path ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></div>
      <textarea id="codeText" class="code" spellcheck="false" aria-label="File contents"></textarea>
      <div class="btnrow"><button type="button" id="codeDl">Download this file</button><button type="button" id="codeRevert" class="ghost">Undo my changes</button><button type="button" id="codeSave" class="primary">Save this file to website</button></div>
      <p class="help" id="codeMsg"></p>
      <h3 class="chk-h" style="margin-top:22px">Download the page as one HTML file</h3>
      <p class="hint">Saves the page in the preview (in the version you are viewing: Detailed or Easy Read) as a single file you can open, email or archive. Pictures still load from your website.</p>
      <button type="button" id="snapDl">Download page as HTML</button>`;
    const ta = host.querySelector('#codeText'), msg = host.querySelector('#codeMsg');
    const show = () => { ta.value = code.text; msg.textContent = code.loaded ? `${code.path} · ${code.text.split('\n').length} lines${cfg().token ? '' : ' · connect to GitHub to save changes'}` : 'Loading…'; };
    ta.addEventListener('input', () => { code.text = ta.value; msg.textContent = `${code.path} · edited, not saved`; });
    ta.addEventListener('keydown', e => { if (e.key === 'Tab' && !e.shiftKey && !e.altKey) { e.preventDefault(); const a = ta.selectionStart; ta.setRangeText('  ', a, ta.selectionEnd, 'end'); code.text = ta.value; } });
    host.querySelector('#codeFile').onchange = async e => { if (code.text !== code.orig && !confirm('Discard your unsaved changes to ' + code.path + '?')) { e.target.value = code.path; return; } msg.textContent = 'Loading…'; await loadCode(e.target.value); show(); };
    host.querySelector('#codeDl').onclick = () => download(code.path.split('/').pop(), code.text);
    host.querySelector('#codeRevert').onclick = () => { code.text = code.orig; show(); };
    host.querySelector('#codeSave').onclick = async () => {
      if (!cfg().token) { openGh(); return; }
      if (code.text === code.orig) { toast('No changes to save.'); return; }
      if (!confirm(`Save your changes to ${code.path} on the live website? A mistake in this file can break the site. You can always undo it from GitHub's history.`)) return;
      try { msg.textContent = 'Saving…'; await ghPut(code.path, b64(code.text), `Edit ${code.path} (site editor, code tab)`); code.orig = code.text; show(); toast('Saved. Your live site updates in about a minute.', 6000); if (/\.(html|css|js)$/.test(code.path)) loadFrame(); }
      catch (e) { msg.textContent = 'Could not save: ' + e.message; }
    };
    host.querySelector('#snapDl').onclick = async () => { try { const page = ($('pageSel').value.replace(/^project:/, 'project-') || 'index').replace('.html', ''); download(`${page}-${VER}.html`, await pageSnapshot(), 'text/html'); } catch (e) { toast('Could not make the file: ' + e.message); } };
    if (!code.loaded) loadCode(code.path).then(show); else show();
  }

  // ---------- files panel ----------
  function renderMedia(host) {
    const all = [...new Set([...library, ...Object.keys(pending)])];
    host.innerHTML = `<h2>Your files</h2><p class="hint">Photos, videos and PDFs you've uploaded. Upload here to add to the library, then choose them in any section. Large photos are resized automatically. For videos over 25 MB, upload to YouTube or Vimeo (unlisted is fine) and paste the link instead.</p>
      <p><button type="button" id="upAny">Upload files</button></p>
      <div class="lib">${all.map(p => `<div class="pub" style="padding:6px;margin:0"><div class="lib"><span class="pv" style="grid-column:1/-1">${pv(p)}</span></div><div style="font-size:12px;margin-top:4px;word-break:break-all">${esc(p.replace('media/', ''))}${pending[p] ? ' <b style="color:var(--spark)">(not saved yet)</b>' : ''}</div></div>`).join('') || '<p class="hint">No files yet.</p>'}</div>
      ${cfg().token ? '' : '<p class="hint" style="margin-top:12px">Connect to GitHub to see files already on your site.</p>'}`;
    host.querySelector('#upAny').onclick = async () => { const p = await upload('image/*,video/*,.pdf'); if (p) { renderPanel(); toast('Added. Press Save to put it on your site.'); } };
  }

  // ---------- panels and tabs ----------
  const NO_VERSIONS = ['theme', 'media', 'code', 'checks', 'publications', 'words', 'labels', 'ui'];
  function go(sec) {
    current = sec; asked = {}; renderTabs(); renderPanel();
    const pg = SECTIONS[current].page;
    if (pg && $('pageSel').value !== pg && !['theme', 'checks', 'code', 'media', 'words', 'ui'].includes(current)) { $('pageSel').value = pg; loadFrame(); }
  }
  function renderTabs() {
    const order = ['profile', 'market', 'intro', 'tiles', 'news', 'projects', 'publications', 'teaching', 'mentoring', 'clinical', 'footer', '|', 'ui', 'words', 'checks', 'labels', 'theme', 'media', 'code'];
    $('tabs').innerHTML = order.map(k => k === '|' ? '<hr>' : `<button type="button" data-s="${k}" aria-current="${k === current}">${esc(SECTIONS[k].label)}</button>`).join('');
    $('tabs').querySelectorAll('button').forEach(b => b.onclick = () => go(b.dataset.s));
    updateChecks();
  }
  function setVer(v) {
    VER = v;
    $('modePrev').value = v;
    renderPanel(); sendPreview();
  }
  function renderPanel() {
    const s = SECTIONS[current], host = $('panel'), y = host.scrollTop;
    host.innerHTML = '';
    if (store.get('rl-draft3') && renderPanel.offerDraft) {
      const b = el(`<div class="banner">You have changes from last time that were never saved.<div class="btns"><button type="button" class="small primary">Restore them</button><button type="button" class="small">Discard</button></div></div>`);
      const [yes, no] = b.querySelectorAll('button');
      yes.onclick = () => { try { site = JSON.parse(store.get('rl-draft3')); renderPanel.offerDraft = false; changed(true); toast('Restored your unsaved changes.'); } catch (e) { toast('Could not restore.'); } };
      no.onclick = () => { store.del('rl-draft3'); renderPanel.offerDraft = false; renderPanel(); };
      host.appendChild(b);
    }
    if (!NO_VERSIONS.includes(current)) {
      const vb = el(`<div class="verbar" role="group" aria-label="Which version you are editing"><span>Editing</span>${Object.entries(VNAME).map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === VER}" class="v-${k}">${l}</button>`).join('')}</div>`);
      vb.querySelectorAll('button').forEach(b => b.onclick = () => setVer(b.dataset.v));
      host.appendChild(vb);
      if (VER !== 'academic') host.appendChild(el(`<p class="vnote v-${VER}">You're editing the <b>Easy Read</b> version. Fields marked <span class="vchip v-${VER}">Easy Read</span> only change this version; empty ones show the Detailed text. Put each sentence on its own line. Pictures and other settings are shared by both versions.</p>`));
    }
    if (s.custom) { const box = el('<div></div>'); host.appendChild(box); s.custom(box); }
    else {
      host.appendChild(el(`<div><h2>${esc(s.label)}</h2><p class="hint">${esc(s.hint || '')}</p></div>`));
      renderFields(host, s.obj(), s.fields);
    }
    host.scrollTop = y;
  }

  // ---------- preview ----------
  const ORIGIN = location.origin === 'null' ? '*' : location.origin;
  let ptimer;
  function sendPreview() {
    const w = $('pv').contentWindow; if (!w || !site) return;
    const media = {}; for (const p in pending) media[p] = pending[p].url;
    w.postMessage({ type: 'rl-preview', site: clone(site), pubs, media, mode: VER }, ORIGIN);
  }
  function schedulePreview() { clearTimeout(ptimer); ptimer = setTimeout(sendPreview, 150); }
  function loadFrame() {
    let page = $('pageSel').value;
    if (page.startsWith('project:')) page = 'project.html?id=' + encodeURIComponent(page.slice(8)) + '&preview';
    else page += '?preview';
    $('pv').src = page;
  }
  function fillPages() {
    const cur = $('pageSel').value;
    $('pageSel').innerHTML = `<option value="index.html">Homepage</option><option value="projects.html">Projects</option><option value="teaching.html">Teaching</option><option value="publications.html">Publications</option><option value="clinical.html">Clinical</option>` + (site.projects || []).filter(p => hasv(p.id)).map(p => `<option value="project:${esc(p.id)}">Project: ${esc(p.short || p.title.split(':')[0])}</option>`).join('');
    if (cur && [...$('pageSel').options].some(o => o.value === cur)) $('pageSel').value = cur;
  }
  window.addEventListener('message', e => { if (e.source === $('pv').contentWindow && e.data && e.data.type === 'rl-ready') sendPreview(); });
  $('pageSel').onchange = loadFrame;
  $('pageSel').onfocus = fillPages;
  $('modePrev').onchange = () => setVer($('modePrev').value);
  document.querySelectorAll('.seg button').forEach(b => b.onclick = () => {
    document.querySelectorAll('.seg button').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    $('frame').classList.toggle('phone', b.dataset.w === 'phone');
  });

  // ---------- connection dialog ----------
  function openGh() {
    const c = cfg();
    $('ghOwner').value = c.owner; $('ghRepo').value = c.repo; $('ghBranch').value = c.branch; $('ghToken').value = c.token; $('ghMsg').textContent = '';
    $('gh').showModal();
  }
  $('btnConnect').onclick = openGh;
  $('ghCancel').onclick = () => $('gh').close();
  $('ghForget').onclick = () => { store.del('rl-gh-token'); $('ghToken').value = ''; $('ghMsg').textContent = 'Token removed from this browser.'; status(); };
  $('ghGo').onclick = async () => {
    store.set('rl-gh-owner', $('ghOwner').value.trim() || 'rachel-lowy');
    store.set('rl-gh-repo', $('ghRepo').value.trim() || 'rachel-lowy.github.io');
    store.set('rl-gh-branch', $('ghBranch').value.trim() || 'main');
    store.set('rl-gh-token', $('ghToken').value.trim());
    $('ghMsg').textContent = 'Connecting…';
    try {
      if (dirty && !confirm('Loading from GitHub will replace the unsaved changes in the editor. Continue?')) { $('ghMsg').textContent = ''; return; }
      await loadFromGitHub();
      dirty = false; renderPanel.offerDraft = false; store.del('rl-draft3');
      $('ghMsg').textContent = 'Connected.'; $('gh').close();
      fillPages(); renderTabs(); renderPanel(); status(); loadFrame();
      toast('Connected. You are editing the latest version from GitHub.');
    } catch (e) { $('ghMsg').textContent = 'Could not connect: ' + e.message + (e.status === 401 ? ' (check the token)' : e.status === 404 ? ' (check the username and repository name, and that the token can access it)' : ''); }
  };

  $('btnSave').onclick = save;
  $('btnDownload').onclick = () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([JSON.stringify(site, null, 2)], { type: 'application/json' }));
    a.download = 'site.json'; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    toast('Downloaded site.json. Keep it as a backup.');
  };
  document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key === 's') { e.preventDefault(); save(); } });

  // ---------- start ----------
  (async () => {
    try {
      if (cfg().token) { try { await loadFromGitHub(); } catch (e) { toast('Could not load from GitHub (' + e.message + '). Showing the published version.', 7000); await loadFromSite(); } }
      else await loadFromSite();
    } catch (e) {
      $('panel').innerHTML = `<h2>Can't find the site content</h2><p class="hint">Open this editor from your website (for example rachel-lowy.com/editor.html), or connect to GitHub.</p>`;
      $('status').textContent = 'Not loaded'; return;
    }
    const draft = store.get('rl-draft3');
    renderPanel.offerDraft = !!draft && draft !== JSON.stringify(site);
    if (!renderPanel.offerDraft) store.del('rl-draft3');
    fillPages(); renderTabs(); renderPanel(); status(); loadFrame();
  })();
})();
