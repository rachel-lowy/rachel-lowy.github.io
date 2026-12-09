// Rachel Lowy — site editor. Edits content/site.json, uploads media, previews live, saves to GitHub.
(() => {
  // ---------- state ----------
  let site = null, pubs = { items: [] };
  let shas = {};                 // GitHub file versions, by path
  let library = [];              // media paths already in the repository
  const pending = {};            // path -> { blob, url } uploaded but not saved yet
  let dirty = false, current = 'profile';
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
    store.set('rl-draft', JSON.stringify(site));
    status();
    if (rerenderPanel) renderPanel();
    schedulePreview();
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
    const m = await gh('media').catch(() => null);
    library = Array.isArray(m) ? m.filter(f => f.type === 'file' && !f.name.startsWith('.')).map(f => { shas[f.path] = f.sha; return f.path; }) : [];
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
      dirty = false; store.del('rl-draft'); status();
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

  // ---------- form building ----------
  // Field types: text, area, plain (plain-language area), bool, number, strings, list, object, media, story
  const HELP_FMT = 'Use **bold**, *italic*, and [link text](https://…).';
  function el(html) { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; }
  function blank(fields) {
    const o = {};
    for (const f of fields) o[f.k] = f.t === 'bool' ? false : f.t === 'number' ? 0 : f.t === 'strings' || f.t === 'list' ? [] : f.t === 'object' ? blank(f.fields) : f.t === 'story' ? null : '';
    return o;
  }
  let uid = 0;
  function renderFields(host, obj, fields) {
    for (const f of fields) {
      if (f.show && !f.show(obj)) continue;
      const id = 'f' + (++uid);
      const wrap = el(`<div class="field"></div>`);
      const help = f.help ? `<div class="help">${f.help}</div>` : '';
      if (f.t === 'bool') {
        wrap.appendChild(el(`<label class="check"><input type="checkbox" id="${id}"${obj[f.k] ? ' checked' : ''}> ${esc(f.l)}</label>`));
        wrap.querySelector('input').addEventListener('change', e => { obj[f.k] = e.target.checked; changed(!!f.rerender); });
        if (help) wrap.appendChild(el(help));
      } else if (f.t === 'area' || f.t === 'plain') {
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><textarea id="${id}" class="${f.t === 'plain' ? 'plain' : ''}"></textarea>${help || (f.t === 'plain' ? '<div class="help">Short sentences and everyday words. Shown when visitors switch on plain language.</div>' : `<div class="help">${HELP_FMT}</div>`)}`;
        const ta = wrap.querySelector('textarea'); ta.value = obj[f.k] ?? '';
        ta.addEventListener('input', () => { obj[f.k] = ta.value; changed(); });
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
          const b = el(`<button type="button" class="small">+ Create a full project story page</button>`);
          b.onclick = () => { obj[f.k] = { summary: '', summaryPlain: '', hero: { src: '', alt: '', caption: '' }, sections: [{ heading: 'Why this mattered', text: '', plain: '', media: { src: '', alt: '', caption: '' } }] }; changed(true); };
          wrap.appendChild(b);
        } else {
          const sub = el(`<div class="sub"></div>`); wrap.appendChild(sub);
          renderFields(sub, obj[f.k], STORY);
          const rm = el(`<button type="button" class="small danger">Remove the story page</button>`);
          rm.onclick = () => { if (confirm('Remove this project story page? Its text will be deleted.')) { obj[f.k] = null; changed(true); } };
          wrap.appendChild(rm);
        }
      } else if (f.t === 'media') {
        const accept = f.accept || 'image/*,video/*';
        wrap.innerHTML = `<span class="lbl">${esc(f.l)}</span><div class="media"><div class="pv"></div><div><input class="inp" type="text" id="${id}" placeholder="${f.accept === '.pdf,application/pdf' ? 'Lowy_CV.pdf' : 'Upload, choose, or paste a YouTube/Vimeo link'}" aria-label="${esc(f.l)} file or link"><div class="btns"><button type="button" class="small" data-a="up">Upload</button><button type="button" class="small" data-a="lib">Choose</button><button type="button" class="small ghost danger" data-a="clr">Clear</button></div></div></div>${help}`;
        const inp = wrap.querySelector('input'), box = wrap.querySelector('.pv');
        const set = v => { obj[f.k] = v; inp.value = v; box.innerHTML = pv(v); changed(); };
        inp.value = obj[f.k] || ''; box.innerHTML = pv(obj[f.k]);
        inp.addEventListener('change', () => set(inp.value.trim()));
        wrap.querySelector('[data-a=up]').onclick = async () => { const p = await upload(accept); if (p) set(p); };
        wrap.querySelector('[data-a=lib]').onclick = () => libraryPicker(set, f.accept === '.pdf,application/pdf' ? p => /\.pdf$/i.test(p) : p => !/\.pdf$/i.test(p));
        wrap.querySelector('[data-a=clr]').onclick = () => set('');
      } else {
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><input id="${id}" type="text">${help}`;
        const i = wrap.querySelector('input'); i.value = obj[f.k] ?? '';
        i.addEventListener('input', () => { obj[f.k] = i.value; changed(); });
      }
      host.appendChild(wrap);
    }
  }

  const MEDIA = [{ k: 'src', t: 'media', l: 'Photo, video or video link' }, { k: 'alt', l: 'Describe the photo (for screen readers)' }, { k: 'caption', l: 'Caption (also shown on the placeholder)' }];
  const STORY = [
    { k: 'summary', t: 'area', l: 'Summary under the title' }, { k: 'summaryPlain', t: 'plain', l: 'Plain-language summary' },
    { k: 'hero', t: 'object', l: 'Big photo or video at the top', fields: MEDIA },
    { k: 'sections', t: 'list', l: 'Story sections', item: 'section', summary: s => s.heading, fields: [{ k: 'heading', l: 'Heading' }, { k: 'text', t: 'area', l: 'Text' }, { k: 'plain', t: 'plain', l: 'Plain-language version' }, { k: 'media', t: 'object', l: 'Photo or video (optional)', fields: MEDIA }] }
  ];

  const SECTIONS = {
    profile: { label: 'About you', page: 'index.html', hint: 'Your name, headshot, links, and CV.', obj: () => site.profile, fields: [
      { k: 'name', l: 'Name (top left of every page)' }, { k: 'greeting', l: 'Big greeting' }, { k: 'subtitle', l: 'Line under the greeting' }, { k: 'tagline', t: 'area', l: 'Italic tagline' },
      { k: 'headshot', t: 'media', l: 'Headshot', accept: 'image/*' }, { k: 'headshotAlt', l: 'Describe your headshot (for screen readers)' },
      { k: 'email', l: 'Email' }, { k: 'scholar', l: 'Google Scholar link' }, { k: 'linkedin', l: 'LinkedIn link' },
      { k: 'cv', t: 'media', l: 'CV (PDF)', accept: '.pdf,application/pdf', help: 'Upload a new PDF to replace your CV everywhere on the site.' }] },
    intro: { label: 'Welcome', page: 'index.html', hint: 'The text beside your photo.', obj: () => site.intro, fields: [
      { k: 'text', t: 'area', l: 'Main paragraph' }, { k: 'plain', t: 'plain', l: 'Plain-language version' }, { k: 'more', t: 'area', l: 'Extra line (advisor, status)' }] },
    market: { label: 'Job market', page: 'index.html', hint: 'The box that says what roles you are applying for.', obj: () => site.market, fields: [
      { k: 'show', t: 'bool', l: 'Show this box' }, { k: 'title', l: 'Heading' }, { k: 'lead', l: 'Intro line' }, { k: 'items', t: 'strings', l: 'Roles' }] },
    news: { label: 'News', page: 'index.html', hint: 'Newest at the top. New items are added at the top.', obj: () => site, fields: [
      { k: 'news', t: 'list', item: 'news item', addTop: true, summary: n => `${n.date || 'Date'} · ${n.text || ''}`, fields: [{ k: 'date', l: 'Date' }, { k: 'text', t: 'area', l: 'Text' }] }] },
    research: { label: 'Research', page: 'index.html', hint: 'Your headline result, research projects on the homepage, and where you are going next.', obj: () => site, fields: [
      { k: 'highlight', t: 'object', l: 'Headline result', fields: [{ k: 'show', t: 'bool', l: 'Show it' }, { k: 'number', l: 'Big number' }, { k: 'text', t: 'area', l: 'Text' }, { k: 'plain', t: 'plain', l: 'Plain-language version' }] },
      { k: 'research', t: 'list', l: 'Research projects', item: 'project', fields: [
        { k: 'badge', l: 'Badge (optional, e.g. Dissertation, Best Paper)' }, { k: 'title', l: 'Title' }, { k: 'authors', l: 'Authors (your name is bolded automatically)' }, { k: 'venue', l: 'Venue or years' },
        { k: 'image', t: 'media', l: 'Picture or video' }, { k: 'imageAlt', l: 'Describe the picture' }, { k: 'placeholder', l: 'Placeholder label (when there is no picture)' },
        { k: 'text', t: 'area', l: 'Summary' }, { k: 'plain', t: 'plain', l: 'Plain-language version' },
        { k: 'links', t: 'list', l: 'Buttons', item: 'button', summary: l => l.label, fields: [{ k: 'label', l: 'Button text' }, { k: 'url', l: 'Link' }] }] },
      { k: 'next', t: 'list', l: "Where I'm going next", item: 'direction', fields: [{ k: 'title', l: 'Title' }, { k: 'text', t: 'area', l: 'Text' }, { k: 'plain', t: 'plain', l: 'Plain-language version' }] }] },
    teaching: { label: 'Clinical & teaching', page: 'index.html', hint: 'The clinic-to-classroom section.', obj: () => site.teaching, fields: [
      { k: 'heading', l: 'Section heading' }, { k: 'text', t: 'area', l: 'Intro' }, { k: 'plain', t: 'plain', l: 'Plain-language version' },
      { k: 'courses', t: 'list', l: 'Teaching', item: 'course', summary: c => `${c.when} · ${c.text}`, fields: [{ k: 'when', l: 'When' }, { k: 'text', t: 'area', l: 'Description' }] },
      { k: 'ready', t: 'area', l: 'Ready to teach' }, { k: 'mentoring', t: 'area', l: 'Mentoring' },
      { k: 'clinical', t: 'list', l: 'Clinical work', item: 'role', summary: c => `${c.when} · ${c.text}`, fields: [{ k: 'when', l: 'When' }, { k: 'text', t: 'area', l: 'Description' }] },
      { k: 'earlier', t: 'area', l: 'Earlier research' }, { k: 'credentials', l: 'Credentials line' }] },
    portfolio: { label: 'Portfolio', page: 'portfolio.html', hint: 'Projects with photos and videos. Turn on a story page for a full write-up.', obj: () => site.portfolio, fields: [
      { k: 'intro', t: 'area', l: 'Page intro' }, { k: 'plain', t: 'plain', l: 'Plain-language intro' },
      { k: 'projects', t: 'list', l: 'Projects', item: 'project', fields: [
        { k: 'title', l: 'Title' }, { k: 'years', l: 'Years and venue' }, { k: 'id', l: 'Short web name (no spaces)', help: 'Used in links, e.g. project.html?id=mychoice' },
        { k: 'media', t: 'list', l: 'Photo strip (first three show)', item: 'photo or video', summary: m => m.caption || m.src, fields: MEDIA },
        { k: 'text', t: 'area', l: 'Story' }, { k: 'plain', t: 'plain', l: 'Plain-language version' },
        { k: 'role', l: 'My role' }, { k: 'partners', l: 'Designed with' }, { k: 'methods', l: 'Methods' },
        { k: 'story', t: 'story', l: 'Full project story page' }] }] },
    publications: { label: 'Publications', page: 'publications.html', custom: renderPubs },
    footer: { label: 'Footer', page: 'index.html', hint: 'The small line at the bottom of every page.', obj: () => site, fields: [{ k: 'footer', t: 'area', l: 'Footer text' }] },
    theme: { label: 'Colors & fonts', page: 'index.html', custom: renderTheme },
    media: { label: 'Files', page: 'index.html', custom: renderMedia }
  };

  // ---------- publications panel ----------
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function renderPubs(host) {
    const P = site.publications;
    host.innerHTML = `<h2>Publications</h2><p class="hint">Your list comes from Google Scholar every Monday. Here you can feature papers on the homepage, hide any, add a badge (like “Best Paper”), and add plain-language summaries. Papers that aren't on Scholar yet go under “Not on Scholar yet.”</p>`;
    const top = el('<div></div>'); host.appendChild(top);
    renderFields(top, P, [{ k: 'intro', t: 'area', l: 'Intro on the publications page' }, { k: 'homeCount', t: 'number', l: 'How many to show on the homepage' }]);
    host.appendChild(el(`<h2 style="font-size:16px;margin:18px 0 8px">From Google Scholar${pubs.updated ? ` · updated ${esc(new Date(pubs.updated).toLocaleDateString())}` : ''}</h2>`));
    const noteFor = (title, make) => {
      let n = (P.notes ||= []).find(n => n.match && norm(title).includes(norm(n.match)));
      if (!n && make) { n = { match: title.slice(0, 60), badge: '', plain: '', hide: false, featured: false }; P.notes.push(n); }
      return n;
    };
    for (const p of [...(pubs.items || [])].sort((a, b) => (parseInt(b.year) || 0) - (parseInt(a.year) || 0))) {
      const n = noteFor(p.title) || {};
      const card = el(`<div class="pub"><div class="tt">${esc(p.title)}</div><div class="meta">${esc(p.authors)} · ${esc(p.venue)} · ${esc(p.year)}${p.citations ? ` · cited ${esc(p.citations)}×` : ''}</div>
        <div class="row"><label class="check" style="font-weight:400"><input type="checkbox" data-k="featured"${n.featured ? ' checked' : ''}> Feature on homepage</label><label class="check" style="font-weight:400"><input type="checkbox" data-k="hide"${n.hide ? ' checked' : ''}> Hide</label></div>
        <div class="field" style="margin:8px 0 0"><input class="inp" type="text" data-k="badge" placeholder="Badge (optional), e.g. Best Paper Honorable Mention" aria-label="Badge"></div>
        <div class="field" style="margin:8px 0 0"><textarea class="plain" data-k="plain" placeholder="Plain-language summary (optional)" aria-label="Plain-language summary" style="min-height:56px"></textarea></div></div>`);
      card.querySelector('[data-k=badge]').value = n.badge || '';
      card.querySelector('[data-k=plain]').value = n.plain || '';
      card.querySelectorAll('[data-k]').forEach(i => i.addEventListener(i.type === 'checkbox' ? 'change' : 'input', () => {
        const note = noteFor(p.title, true); note[i.dataset.k] = i.type === 'checkbox' ? i.checked : i.value; changed();
      }));
      host.appendChild(card);
    }
    if (!(pubs.items || []).length) host.appendChild(el(`<p class="hint">No Scholar list yet. It appears after the weekly update runs (or run it now from the Actions tab on GitHub).</p>`));
    const man = el('<div style="margin-top:18px"></div>'); host.appendChild(man);
    renderFields(man, P, [{ k: 'manual', t: 'list', l: 'Not on Scholar yet (under review, in press…)', item: 'paper', fields: [{ k: 'title', l: 'Title' }, { k: 'authors', l: 'Authors' }, { k: 'venue', l: 'Venue or status' }, { k: 'year', l: 'Year' }, { k: 'url', l: 'Link (optional)' }],
      help: 'Once a paper appears on Scholar, delete it here so it isn\'t listed twice. (Matching titles are only shown once anyway.)' }]);
  }

  // ---------- theme panel ----------
  const PRESETS = {
    'Sage field notebook': { bg: '#fbfaf6', paper: '#f4f1e8', ink: '#2a2e27', soft: '#5c6258', line: '#e2ded2', accent: '#52695a', accentTint: '#dce3d8', spark: '#b5603a' },
    'Slate and linen': { bg: '#fbf9f5', paper: '#f5f1ea', ink: '#1f2328', soft: '#5a6068', line: '#e3ddd2', accent: '#36648b', accentTint: '#d8e1ea', spark: '#a4572f' },
    'Aubergine and rose': { bg: '#faf8f5', paper: '#ebe7e0', ink: '#312335', soft: '#625a66', line: '#ddd6cc', accent: '#5b2655', accentTint: '#f2d0c4', spark: '#a8452f' },
    'Deep teal and sand': { bg: '#fbf8f3', paper: '#efe8dc', ink: '#14262b', soft: '#55625f', line: '#e0d7c8', accent: '#145e6c', accentTint: '#cfe0df', spark: '#b0603d' }
  };
  const COLOR_LABELS = { bg: 'Page background', paper: 'Header and bands', ink: 'Text', soft: 'Quiet text', line: 'Lines', accent: 'Links and buttons', accentTint: 'Soft accent (placeholders)', spark: 'Highlight (job box, big number)' };
  const HEAD_FONTS = ['Source Serif 4', 'Lora', 'Libre Baskerville', 'EB Garamond', 'Merriweather', 'Playfair Display', 'DM Serif Display', 'Fraunces', 'Newsreader', 'Atkinson Hyperlegible', 'Inter', 'Lexend'];
  const BODY_FONTS = ['Atkinson Hyperlegible', 'Lexend', 'Inter', 'Source Sans 3', 'Open Sans', 'Lato', 'Nunito Sans', 'IBM Plex Sans', 'Work Sans', 'Source Serif 4', 'Lora'];
  const lum = hex => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ''); if (!m) return 0; const v = [0, 2, 4].map(i => parseInt(m[1].slice(i, i + 2), 16) / 255).map(c => c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05); };
  function renderTheme(host) {
    const T = site.theme;
    host.innerHTML = `<h2>Colors and fonts</h2><p class="hint">Try anything: the preview updates as you go, and nothing changes on your live site until you press Save. Start from a palette, then adjust.</p>
      <span class="lbl" style="font-weight:700;font-size:13.5px">Palettes</span>
      <div class="swatches">${Object.entries(PRESETS).map(([n, p]) => `<button type="button" class="preset" data-p="${esc(n)}"${T.preset === n ? ' style="border-color:var(--accent);border-width:2px"' : ''}><span class="chips">${['paper', 'accentTint', 'accent', 'ink', 'spark'].map(k => `<i style="background:${p[k]}"></i>`).join('')}</span>${esc(n)}</button>`).join('')}</div>
      <div class="colors">${Object.entries(COLOR_LABELS).map(([k, l]) => `<div><div style="font-size:12.5px;font-weight:700;margin-bottom:3px">${esc(l)}</div><div class="color"><input type="color" data-k="${k}" value="${esc(T[k])}" aria-label="${esc(l)}"><input class="inp" type="text" data-hex="${k}" value="${esc(T[k])}" aria-label="${esc(l)} hex code"></div></div>`).join('')}</div>
      <div class="contrast" id="contrast"></div>
      <div class="field"><label for="hf">Heading font</label><select id="hf">${HEAD_FONTS.map(f => `<option${f === T.headingFont ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select></div>
      <div class="field"><label for="bf">Body font</label><select id="bf">${BODY_FONTS.map(f => `<option${f === T.bodyFont ? ' selected' : ''}>${esc(f)}</option>`).join('')}</select><div class="help">Atkinson Hyperlegible and Lexend were designed for readability. Any Google Font name also works: type it below.</div></div>
      <div class="field"><label for="cf">Or type any Google Font name for headings</label><input class="inp" id="cf" type="text" placeholder="e.g. Crimson Pro"></div>`;
    const contrast = () => {
      const rows = [['Text on page', T.ink, T.bg, 4.5], ['Text on header', T.ink, T.paper, 4.5], ['Quiet text on page', T.soft, T.bg, 4.5], ['Links on page', T.accent, T.bg, 4.5], ['Links on header', T.accent, T.paper, 4.5], ['Highlight on white', T.spark, '#ffffff', 3]];
      host.querySelector('#contrast').innerHTML = '<b>Readability check</b> (WCAG AA)<br>' + rows.map(([l, a, b, need]) => { const r = ratio(a, b); return `${esc(l)}: ${r.toFixed(1)}:1 <span class="${r >= need ? 'ok' : 'bad'}">${r >= need ? 'passes' : 'too low'}</span>`; }).join('<br>');
    };
    contrast();
    const setColor = (k, v) => { T[k] = v; T.preset = 'Custom'; host.querySelector(`[data-k="${k}"]`).value = v; host.querySelector(`[data-hex="${k}"]`).value = v; contrast(); changed(); };
    host.querySelectorAll('input[type=color]').forEach(i => i.addEventListener('input', () => setColor(i.dataset.k, i.value)));
    host.querySelectorAll('[data-hex]').forEach(i => i.addEventListener('change', () => { if (/^#[0-9a-f]{6}$/i.test(i.value.trim())) setColor(i.dataset.hex, i.value.trim().toLowerCase()); else { i.value = T[i.dataset.hex]; toast('Use a 6-digit color code like #52695a.'); } }));
    host.querySelectorAll('.preset').forEach(b => b.onclick = () => { Object.assign(T, PRESETS[b.dataset.p], { preset: b.dataset.p }); changed(true); });
    host.querySelector('#hf').onchange = e => { T.headingFont = e.target.value; changed(); };
    host.querySelector('#bf').onchange = e => { T.bodyFont = e.target.value; changed(); };
    host.querySelector('#cf').onchange = e => { const v = e.target.value.trim(); if (v) { T.headingFont = v; changed(); toast(`Trying “${v}”. If the preview doesn't change, check the spelling on fonts.google.com.`); } };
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
  function renderTabs() {
    const order = ['profile', 'intro', 'market', 'news', 'research', 'teaching', 'portfolio', 'publications', 'footer', '|', 'theme', 'media'];
    $('tabs').innerHTML = order.map(k => k === '|' ? '<hr>' : `<button type="button" data-s="${k}" aria-current="${k === current}">${esc(SECTIONS[k].label)}</button>`).join('');
    $('tabs').querySelectorAll('button').forEach(b => b.onclick = () => { current = b.dataset.s; renderTabs(); renderPanel(); const pg = SECTIONS[current].page; if (pg && $('pageSel').value !== pg && !(pg === 'index.html' && current === 'theme')) { $('pageSel').value = pg; loadFrame(); } });
  }
  function renderPanel() {
    const s = SECTIONS[current], host = $('panel'), y = host.scrollTop;
    host.innerHTML = '';
    if (store.get('rl-draft') && renderPanel.offerDraft) {
      const b = el(`<div class="banner">You have changes from last time that were never saved.<div class="btns"><button type="button" class="small primary">Restore them</button><button type="button" class="small">Discard</button></div></div>`);
      const [yes, no] = b.querySelectorAll('button');
      yes.onclick = () => { try { site = JSON.parse(store.get('rl-draft')); renderPanel.offerDraft = false; changed(true); toast('Restored your unsaved changes.'); } catch (e) { toast('Could not restore.'); } };
      no.onclick = () => { store.del('rl-draft'); renderPanel.offerDraft = false; renderPanel(); };
      host.appendChild(b);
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
    w.postMessage({ type: 'rl-preview', site: clone(site), pubs, media, plain: $('plainPrev').checked }, ORIGIN);
  }
  function schedulePreview() { clearTimeout(ptimer); ptimer = setTimeout(sendPreview, 150); }
  function loadFrame() {
    let page = $('pageSel').value;
    if (page.startsWith('project:')) page = 'project.html?id=' + encodeURIComponent(page.slice(8)) + '&preview';
    else page += '?preview';
    $('pv').src = page;
  }
  function fillPages() {
    const stories = (site.portfolio.projects || []).filter(p => p.story);
    const cur = $('pageSel').value;
    $('pageSel').innerHTML = `<option value="index.html">Homepage</option><option value="portfolio.html">Portfolio</option><option value="publications.html">Publications</option>` + stories.map(p => `<option value="project:${esc(p.id)}">Story: ${esc(p.title.split(':')[0])}</option>`).join('');
    if (cur && [...$('pageSel').options].some(o => o.value === cur)) $('pageSel').value = cur;
  }
  window.addEventListener('message', e => { if (e.source === $('pv').contentWindow && e.data && e.data.type === 'rl-ready') sendPreview(); });
  $('pageSel').onchange = loadFrame;
  $('pageSel').onfocus = fillPages;
  $('plainPrev').onchange = sendPreview;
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
      dirty = false; renderPanel.offerDraft = false; store.del('rl-draft');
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
    const draft = store.get('rl-draft');
    renderPanel.offerDraft = !!draft && draft !== JSON.stringify(site);
    if (!renderPanel.offerDraft) store.del('rl-draft');
    fillPages(); renderTabs(); renderPanel(); status(); loadFrame();
  })();
})();
