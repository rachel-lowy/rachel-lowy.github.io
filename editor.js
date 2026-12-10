// Rachel Lowy — site editor. Edits content/site.json, uploads media, previews live, saves to GitHub.
(() => {
  // ---------- state ----------
  let site = null, pubs = { items: [] };
  let shas = {};                 // GitHub file versions, by path
  let library = [];              // media paths already in the repository
  const pending = {};            // path -> { blob, url } uploaded but not saved yet
  let dirty = false, current = 'profile';
  let VER = 'academic';            // which version is being edited: academic, simple, pictures
  const VNAME = { academic: 'Academic', simple: 'Simple', pictures: 'Pictures' };
  const ALIAS = { text: ['plain', 'pic'], summary: ['summaryPlain', 'summaryPic'] };
  const keyFor = (k, v = VER) => v === 'academic' ? k : v === 'simple' ? (ALIAS[k] || [k + 'Simple'])[0] : (ALIAS[k] || [null, k + 'Pic'])[1];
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
    store.set('rl-draft2', JSON.stringify(site));
    status(); updateChecks();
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
      dirty = false; store.del('rl-draft2'); status();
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
    for (const f of fields) o[f.k] = f.t === 'select' ? f.options[0][0] : f.t === 'bool' ? false : f.t === 'number' ? 0 : f.t === 'strings' || f.t === 'list' ? [] : f.t === 'object' ? blank(f.fields) : f.t === 'story' ? null : '';
    return o;
  }
  let uid = 0;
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
        // A text with Academic, Simple and Pictures versions
        const key = keyFor(f.k);
        const fallback = VER === 'pictures' ? (obj[keyFor(f.k, 'simple')] || obj[f.k]) : obj[f.k];
        const from = VER === 'pictures' && hasv(obj[keyFor(f.k, 'simple')]) ? 'Simple' : 'Academic';
        const tag = `<span class="vchip v-${VER}">${VNAME[VER]}</span>`;
        const ctrl = f.t === 'area' ? `<textarea id="${id}" class="v-${VER}"></textarea>` : `<input id="${id}" type="text" class="v-${VER}">`;
        wrap.innerHTML = `<label for="${id}">${esc(f.l)} ${tag}</label>${ctrl}<div class="help">${VER === 'academic' ? (f.help || (f.t === 'area' ? HELP_FMT : '')) : `Leave empty to show the ${from} text (shown faintly). ${f.t === 'area' ? HELP_FMT : ''}`}</div>`;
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
        ta.addEventListener('input', () => { obj[key] = ta.value; changed(); });
      } else if (f.t === 'area' || f.t === 'plain') {
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><textarea id="${id}" class="${f.t === 'plain' ? 'plain' : ''}"></textarea>${help || (f.t === 'plain' ? '<div class="help">Short sentences and everyday words. Shown when visitors switch on plain language.</div>' : `<div class="help">${HELP_FMT}</div>`)}`;
        const ta = wrap.querySelector('textarea'); ta.value = obj[f.k] ?? '';
        ta.addEventListener('input', () => { obj[f.k] = ta.value; changed(); });
      } else if (f.t === 'select') {
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><select id="${id}">${f.options.map(([v, l]) => `<option value="${esc(v)}">${esc(l)}</option>`).join('')}</select>${help}`;
        const sel = wrap.querySelector('select'); sel.value = obj[f.k] || f.options[0][0];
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
          const b = el(`<button type="button" class="small">+ Create a full project story page</button>`);
          b.onclick = () => { obj[f.k] = { summary: '', summaryPlain: '', summaryPic: '', hero: { src: '', alt: '', caption: '' }, sections: [{ heading: 'Why this mattered', text: '', plain: '', pic: '', media: { src: '', alt: '', caption: '' } }] }; changed(true); };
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
        if (f.altKey && hasv(obj[f.k]) && isImage(obj[f.k]) && !hasv(obj[f.altKey])) wrap.appendChild(el(`<div class="warn">⚠ Add a description of this picture below, so people using screen readers know what it shows.</div>`));
        if (f.picNeeded && !hasv(obj[f.k])) wrap.appendChild(el(`<div class="info">ⓘ ${esc(f.picNeeded)}</div>`));
      } else {
        wrap.innerHTML = `<label for="${id}">${esc(f.l)}</label><input id="${id}" type="text">${help}`;
        const i = wrap.querySelector('input'); i.value = obj[f.k] ?? '';
        i.addEventListener('input', () => { obj[f.k] = i.value; changed(); });
      }
      host.appendChild(wrap);
    }
  }

  const SECTION_OPTS = [['research', 'Research'], ['portfolio', 'Portfolio'], ['publications', 'Publications'], ['clinic', 'Clinical & teaching']];
  const EMOJI_HINT = 'Paste or type any emoji. Ideas: 📣 🎓 🔎 💼 🚀 🌱 ✨ 👋 🧭 🗣️ 🤝 💡 🧩 🔬 📄 🩺 🗞️ 🏆 🎤';
  const MEDIA = [{ k: 'src', t: 'media', l: 'Photo, video or video link', altKey: 'alt' }, { k: 'alt', l: 'Describe the photo (for screen readers)' }, { k: 'caption', v: 1, l: 'Caption' }];
  const STORY = [
    { k: 'summary', t: 'area', v: 1, l: 'Summary under the title' },
    { k: 'hero', t: 'object', l: 'Big photo or video at the top', fields: MEDIA },
    { k: 'sections', t: 'list', l: 'Story sections', item: 'section', summary: s => s.heading, fields: [{ k: 'heading', v: 1, l: 'Heading' }, { k: 'text', t: 'area', v: 1, l: 'Text' }, { k: 'media', t: 'object', l: 'Photo or video (optional)', fields: MEDIA }] }
  ];
  const LINK_KINDS = [['cv', 'CV (your PDF)'], ['teaching', 'Teaching'], ['research', 'Research'], ['portfolio', 'Portfolio'], ['publications', 'Publications'], ['custom', 'Something else (type a link)']];

  const SECTIONS = {
    profile: { label: 'About you', page: 'index.html', hint: 'Your name, tagline, headshot, links and CV button.', obj: () => site.profile, fields: [
      { k: 'name', l: 'Name (top left of every page)' }, { k: 'tagline', t: 'area', v: 1, l: 'Tagline under your name' },
      { k: 'headshot', t: 'media', l: 'Headshot', accept: 'image/*', altKey: 'headshotAlt' }, { k: 'headshotAlt', l: 'Describe your headshot (for screen readers)' },
      { k: 'email', l: 'Email (shown with a Copy button)' }, { k: 'scholar', l: 'Google Scholar link' }, { k: 'linkedin', l: 'LinkedIn link' },
      { k: 'cv', t: 'media', l: 'CV (PDF)', accept: '.pdf,application/pdf', help: 'Upload a new PDF to replace your CV everywhere on the site.' },
      { k: 'cvButton', t: 'bool', l: 'Show the orange “Download CV” button under your links' }, { k: 'cvLabel', v: 1, l: 'Button text' }] },
    market: { label: 'Job market box', page: 'index.html', hint: 'The box that tells visitors you are on the market. You choose where it sits, its words and its links.', obj: () => site.market, fields: [
      { k: 'show', t: 'bool', l: 'Show this box' },
      { k: 'place', t: 'select', l: 'Where it sits', options: [['beside', 'Beside your photo, under your tagline'], ['under', 'Under your photo']] },
      { k: 'emoji', l: 'Emoji before the heading (leave empty for none)', help: EMOJI_HINT },
      { k: 'title', v: 1, l: 'Heading' }, { k: 'text', t: 'area', v: 1, l: 'Sentence' },
      { k: 'links', t: 'list', l: 'Links in the box (leave empty for words only)', item: 'link', summary: l => (l.label || (LINK_KINDS.find(x => x[0] === l.kind) || [, 'Link'])[1]), fields: [
        { k: 'kind', t: 'select', l: 'Link to', options: LINK_KINDS, rerender: 1 },
        { k: 'label', v: 1, l: 'Text (leave empty to use the name above)' },
        { k: 'url', l: 'Web address', show: o => o.kind === 'custom' }] }] },
    intro: { label: 'Welcome', page: 'index.html', hint: 'The words beside your photo. Simple mode can show short points with emoji; Pictures mode shows picture tiles. Switch “Editing” above to see each one.', obj: () => site.intro, fields: [
      { k: 'text', t: 'area', v: 1, l: 'Main paragraph', only: ['academic'] }, { k: 'more', t: 'area', l: 'Extra line (advisor, status)', only: ['academic'] },
      { k: 'points', t: 'list', l: 'Short points with emoji (Simple mode)', item: 'point', only: ['simple'], summary: p => `${p.emoji || ''} ${p.text || ''}`, fields: [{ k: 'emoji', l: 'Emoji', help: EMOJI_HINT }, { k: 'text', t: 'area', l: 'Point' }],
        help: 'If you remove all points, Simple mode shows the Simple version of your main paragraph instead.' },
      { k: 'text', t: 'area', v: 1, l: 'Paragraph (used if there are no points)', only: ['simple'] },
      { k: 'text', t: 'area', v: 1, l: 'Paragraph (used if there are no tiles)', only: ['pictures'] },
      { k: 'tiles', t: 'list', l: 'Picture tiles (Pictures mode)', item: 'tile', only: ['pictures'], summary: p => `${p.emoji || ''} ${p.label || ''}`, fields: [{ k: 'label', l: 'Short label (2–4 words)' }, { k: 'emoji', l: 'Emoji (shown if there is no photo)', help: EMOJI_HINT }, { k: 'image', t: 'media', l: 'Photo (optional)', accept: 'image/*', altKey: 'imageAlt' }, { k: 'imageAlt', l: 'Describe the photo' }] }] },
    news: { label: 'News', page: 'index.html', hint: 'Newest at the top; three show at a time. New items are added at the top.', obj: () => site, fields: [
      { k: 'news', t: 'list', item: 'news item', addTop: true, summary: n => `${n.date || 'Date'} · ${n.text || ''}`, fields: [
        { k: 'date', l: 'Date' }, { k: 'text', t: 'area', v: 1, l: 'Text' },
        { k: 'image', t: 'media', l: 'Picture (optional)', accept: 'image/*', altKey: 'imageAlt', picNeeded: 'Pictures mode shows the emoji below until you add a picture.' }, { k: 'imageAlt', l: 'Describe the picture' },
        { k: 'emoji', l: 'Emoji (Pictures mode, when there is no picture)', help: EMOJI_HINT }] }] },
    headings: { label: 'Headings & emoji', page: 'index.html', hint: 'Section headings, and the emoji that appear before them in Simple and Pictures modes.', obj: () => site, fields: [
      { k: 'headings', t: 'object', l: 'Headings', fields: [{ k: 'news', v: 1, l: 'News' }, { k: 'research', v: 1, l: 'Research' }, { k: 'researchLink', v: 1, l: 'Link beside the Research heading' }, { k: 'next', v: 1, l: 'Where I\'m going next' }, { k: 'publications', v: 1, l: 'Publications on the homepage' }] },
      { k: 'emoji', t: 'object', l: 'Emoji (Simple and Pictures modes only)', fields: [{ k: 'news', l: 'News' }, { k: 'research', l: 'Research' }, { k: 'next', l: 'Where I\'m going next' }, { k: 'publications', l: 'Publications' }, { k: 'clinic', l: 'Clinical & teaching' }, { k: 'portfolio', l: 'Portfolio' }] }] },
    research: { label: 'Research', page: 'index.html', hint: 'Your headline result, research projects, and where you are going next.', obj: () => site, fields: [
      { k: 'highlight', t: 'object', l: 'Headline result', fields: [{ k: 'show', t: 'bool', l: 'Show it' }, { k: 'number', l: 'Big number' }, { k: 'text', t: 'area', v: 1, l: 'Text' }] },
      { k: 'research', t: 'list', l: 'Research projects', item: 'project', fields: [
        { k: 'badge', l: 'Badge (optional, e.g. Dissertation, Best Paper)', only: ['academic'] }, { k: 'title', v: 1, l: 'Title' },
        { k: 'authors', l: 'Authors (your name is bolded automatically)', only: ['academic'] }, { k: 'venue', l: 'Venue or years', only: ['academic'] },
        { k: 'text', t: 'area', v: 1, l: 'Summary' },
        { k: 'who', t: 'area', l: 'Who (Simple mode)', only: ['simple'] }, { k: 'what', t: 'area', l: 'What (Simple mode)', only: ['simple'] }, { k: 'learned', t: 'area', l: 'We learned (Simple mode)', only: ['simple'],
          help: 'If you fill in Who, What and We learned, Simple mode shows them instead of the summary.' },
        { k: 'gallery', t: 'list', l: 'Photos and videos (up to 3)', item: 'photo or video', summary: m => m.caption || m.src, fields: MEDIA, help: 'The first one appears beside the project. In Pictures mode, all three show large with their captions.' },
        { k: 'placeholder', l: 'Placeholder label (when there is no picture)', only: ['academic'] },
        { k: 'voices', t: 'list', l: 'Click-through box: quotes or photos', item: 'slide', summary: v => v.kind === 'photo' ? `Photo: ${v.caption || v.src}` : `“${v.text || ''}”`, fields: [
          { k: 'kind', t: 'select', l: 'Type', options: [['quote', 'Quote'], ['photo', 'Photo']], rerender: 1 },
          { k: 'text', t: 'area', v: 1, l: 'Quote', show: o => o.kind !== 'photo' }, { k: 'who', l: 'Who said it', show: o => o.kind !== 'photo' },
          { k: 'src', t: 'media', l: 'Photo', accept: 'image/*', altKey: 'alt', show: o => o.kind === 'photo' }, { k: 'alt', l: 'Describe the photo', show: o => o.kind === 'photo' }, { k: 'caption', v: 1, l: 'Caption', show: o => o.kind === 'photo' }],
          help: 'The box keeps one size while visitors click through. Leave empty to hide the box.' },
        { k: 'voicesLabel', v: 1, l: 'Label under the box' },
        { k: 'links', t: 'list', l: 'Buttons', item: 'button', summary: l => l.label, fields: [{ k: 'label', v: 1, l: 'Button text' }, { k: 'url', l: 'Link' }] }] },
      { k: 'next', t: 'list', l: "Where I'm going next", item: 'direction', fields: [{ k: 'title', v: 1, l: 'Title' }, { k: 'text', t: 'area', v: 1, l: 'Text' }] }] },
    teaching: { label: 'Clinical & teaching', page: 'index.html', hint: 'The clinic-to-classroom section.', obj: () => site.teaching, fields: [
      { k: 'heading', v: 1, l: 'Section heading' }, { k: 'text', t: 'area', v: 1, l: 'Intro' },
      { k: 'courses', t: 'list', l: 'Teaching', item: 'course', summary: c => `${c.when} · ${c.text}`, fields: [{ k: 'when', l: 'When' }, { k: 'text', t: 'area', v: 1, l: 'Description' }] },
      { k: 'ready', t: 'area', v: 1, l: 'Ready to teach' }, { k: 'mentoring', t: 'area', v: 1, l: 'Mentoring' },
      { k: 'clinical', t: 'list', l: 'Clinical work', item: 'role', summary: c => `${c.when} · ${c.text}`, fields: [{ k: 'when', l: 'When' }, { k: 'text', t: 'area', v: 1, l: 'Description' }] },
      { k: 'earlier', t: 'area', v: 1, l: 'Earlier research' }, { k: 'credentials', l: 'Credentials line' }] },
    portfolio: { label: 'Portfolio', page: 'portfolio.html', hint: 'Projects with photos and videos. Turn on a story page for a full write-up.', obj: () => site.portfolio, fields: [
      { k: 'intro', t: 'area', v: 1, l: 'Page intro' },
      { k: 'projects', t: 'list', l: 'Projects', item: 'project', fields: [
        { k: 'title', v: 1, l: 'Title' }, { k: 'years', l: 'Years and venue' }, { k: 'id', l: 'Short web name (no spaces)', help: 'Used in links, e.g. project.html?id=mychoice' },
        { k: 'media', t: 'list', l: 'Photo strip (first three show)', item: 'photo or video', summary: m => m.caption || m.src, fields: MEDIA },
        { k: 'text', t: 'area', v: 1, l: 'Story' },
        { k: 'role', l: 'My role' }, { k: 'partners', l: 'Designed with' }, { k: 'methods', l: 'Methods' },
        { k: 'story', t: 'story', l: 'Full project story page' }] }] },
    publications: { label: 'Publications', page: 'publications.html', custom: renderPubs },
    footer: { label: 'Footer', page: 'index.html', hint: 'The small line at the bottom of every page.', obj: () => site, fields: [{ k: 'footer', t: 'area', v: 1, l: 'Footer text' }] },
    checks: { label: 'Accessibility checks', page: 'index.html', custom: renderChecks },
    theme: { label: 'Colors & fonts', page: 'index.html', custom: renderTheme },
    media: { label: 'Files', page: 'index.html', custom: renderMedia },
    code: { label: 'HTML & code', page: 'index.html', custom: renderCode }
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
        <div class="field" style="margin:8px 0 0"><textarea class="plain" data-k="plain" placeholder="Simple summary (optional, shown in Simple and Pictures modes)" aria-label="Simple summary" style="min-height:56px"></textarea></div></div>`);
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
    'Dissertation slides': { ink: '#1f2429', soft: '#5b636b', line: '#dadee2', panel: '#f2f3f4', link: '#17415f', warm: '#b4530f' },
    'Deep navy': { ink: '#18222d', soft: '#56606b', line: '#d7dde3', panel: '#eef2f5', link: '#123a63', warm: '#a8480b' },
    'Teal and clay': { ink: '#1c2626', soft: '#56625f', line: '#d9e0de', panel: '#eff3f2', link: '#145e6c', warm: '#a54a22' },
    'Plum': { ink: '#251f29', soft: '#5f5866', line: '#ddd8e0', panel: '#f3f1f4', link: '#5b2655', warm: '#a8452f' }
  };
  const COLOR_LABELS = { ink: 'Text', soft: 'Quiet text (dates, authors)', line: 'Lines', panel: 'Light gray (reading switch, placeholders)', link: 'Links', warm: 'Orange pop (job heading, CV button, newest news)' };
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
      <span class="lbl" style="font-weight:700;font-size:13.5px;display:block;margin-bottom:6px">Section colors (the square in the menu and the bar under each heading)</span>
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
    (site.intro && site.intro.tiles || []).forEach((t, i) => alt('intro', `Picture tile ${i + 1} (${t.label || 'no label'})`, t.image, t.imageAlt));
    (site.news || []).forEach(n => {
      alt('news', `News “${n.date}”`, n.image, n.imageAlt);
      if (!hasv(n.image)) out.push(['tip', 'news', `News “${n.date}” has no picture. Pictures mode shows ${n.emoji ? 'its emoji ' + n.emoji : 'an emoji'} instead.`]);
    });
    (site.research || []).forEach(r => {
      const name = `“${String(r.title || '').split(':')[0]}”`;
      (r.gallery || []).forEach((g, i) => alt('research', `${name}, photo ${i + 1}`, g.src, g.alt));
      (r.voices || []).forEach((v, i) => { if (v.kind === 'photo') alt('research', `${name}, click-through photo ${i + 1}`, v.src, v.alt); });
      if (!(r.gallery || []).some(g => hasv(g.src))) out.push(['tip', 'research', `${name} has no photos. Pictures mode shows a gray placeholder; add 1–3 photos.`]);
      if (!hasv(r.plain) && !hasv(r.who) && !hasv(r.what)) out.push(['tip', 'research', `${name} has no Simple version. Simple mode shows the Academic summary.`]);
    });
    (site.portfolio && site.portfolio.projects || []).forEach(pr => {
      (pr.media || []).forEach((m, i) => alt('portfolio', `Portfolio “${pr.title}”, photo ${i + 1}`, m.src, m.alt));
      if (!(pr.media || []).some(m => hasv(m.src))) out.push(['tip', 'portfolio', `Portfolio “${pr.title}” has no photos yet.`]);
      if (pr.story) { alt('portfolio', `Story “${pr.title}”, top photo`, pr.story.hero && pr.story.hero.src, pr.story.hero && pr.story.hero.alt); (pr.story.sections || []).forEach(s => alt('portfolio', `Story “${pr.title}”, “${s.heading}”`, s.media && s.media.src, s.media && s.media.alt)); }
    });
    (site.market && site.market.links || []).forEach(l => { if (l.kind === 'custom' && !hasv(l.url)) out.push(['fix', 'market', `Job market box: the link “${l.label || 'Link'}” has no web address.`]); });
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
    host.innerHTML = `<h2>Accessibility checks</h2><p class="hint">This list updates as you edit. “Needs fixing” items affect people using screen readers or low vision. “Suggestions” make Pictures and Simple modes work better.</p>
      <h3 class="chk-h">Needs fixing (${fix.length})</h3>${fix.length ? `<ul class="checks">${fix.map(item).join('')}</ul>` : '<p class="hint">Nothing to fix. 🎉</p>'}
      <h3 class="chk-h">Suggestions (${tip.length})</h3>${tip.length ? `<ul class="checks">${tip.map(item).join('')}</ul>` : '<p class="hint">No suggestions.</p>'}`;
    host.querySelectorAll('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go));
  }

  // ---------- HTML & code ----------
  const CODE_FILES = ['index.html', 'portfolio.html', 'project.html', 'publications.html', 'style.css', 'site.js', 'logo.svg', 'editor.html', 'editor.js', 'README.md'];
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
      <p class="hint">Saves the page in the preview (in the version you are viewing: Academic, Simple or Pictures) as a single file you can open, email or archive. Pictures still load from your website.</p>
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
  const NO_VERSIONS = ['theme', 'media', 'code', 'checks', 'publications'];
  function go(sec) {
    current = sec; renderTabs(); renderPanel();
    const pg = SECTIONS[current].page;
    if (pg && $('pageSel').value !== pg && !['theme', 'checks', 'code', 'media'].includes(current)) { $('pageSel').value = pg; loadFrame(); }
  }
  function renderTabs() {
    const order = ['profile', 'market', 'intro', 'news', 'research', 'teaching', 'portfolio', 'publications', 'headings', 'footer', '|', 'checks', 'theme', 'media', 'code'];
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
    if (store.get('rl-draft2') && renderPanel.offerDraft) {
      const b = el(`<div class="banner">You have changes from last time that were never saved.<div class="btns"><button type="button" class="small primary">Restore them</button><button type="button" class="small">Discard</button></div></div>`);
      const [yes, no] = b.querySelectorAll('button');
      yes.onclick = () => { try { site = JSON.parse(store.get('rl-draft2')); renderPanel.offerDraft = false; changed(true); toast('Restored your unsaved changes.'); } catch (e) { toast('Could not restore.'); } };
      no.onclick = () => { store.del('rl-draft2'); renderPanel.offerDraft = false; renderPanel(); };
      host.appendChild(b);
    }
    if (!NO_VERSIONS.includes(current)) {
      const vb = el(`<div class="verbar" role="group" aria-label="Which version you are editing"><span>Editing</span>${Object.entries(VNAME).map(([k, l]) => `<button type="button" data-v="${k}" aria-pressed="${k === VER}" class="v-${k}">${l}</button>`).join('')}</div>`);
      vb.querySelectorAll('button').forEach(b => b.onclick = () => setVer(b.dataset.v));
      host.appendChild(vb);
      if (VER !== 'academic') host.appendChild(el(`<p class="vnote v-${VER}">You're editing the <b>${VNAME[VER]}</b> version. Fields marked <span class="vchip v-${VER}">${VNAME[VER]}</span> only change this version; empty ones show the ${VER === 'pictures' ? 'Simple (or Academic)' : 'Academic'} text. Pictures and other settings are shared by all versions.</p>`));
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
    const stories = (site.portfolio.projects || []).filter(p => p.story);
    const cur = $('pageSel').value;
    $('pageSel').innerHTML = `<option value="index.html">Homepage</option><option value="portfolio.html">Portfolio</option><option value="publications.html">Publications</option>` + stories.map(p => `<option value="project:${esc(p.id)}">Story: ${esc(p.title.split(':')[0])}</option>`).join('');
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
      dirty = false; renderPanel.offerDraft = false; store.del('rl-draft2');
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
    const draft = store.get('rl-draft2');
    renderPanel.offerDraft = !!draft && draft !== JSON.stringify(site);
    if (!renderPanel.offerDraft) store.del('rl-draft2');
    fillPages(); renderTabs(); renderPanel(); status(); loadFrame();
  })();
})();
