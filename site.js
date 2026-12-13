// Renders every page from content/site.json and data/publications.json.
// Pages: <body data-page="home|projects|project|teaching|publications">.
// Two versions: Detailed (internally "academic") and Easy Read (internally "simple").
// A text's Easy Read version lives in a sibling key: text → plain, summary → summaryPlain, anything else → key + "Simple".
// When the Easy Read version is empty, the Detailed text shows.
// In Easy Read, each line of a text is its own sentence on its own line.
// Words in the glossary that are switched on can be tapped in Easy Read to show what they mean.
// The editor previews by posting content into the page (?preview).
(() => {
  const PAGE = document.body.dataset.page || 'home';
  const app = document.getElementById('app');
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.has('preview');
  let mediaMap = {};
  let MODE = 'academic';
  let SITE = null, PUBS = null;
  const ER = () => MODE === 'simple';

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const safeUrl = u => {
    u = String(u || '').trim();
    return /^(javascript|data|vbscript):/i.test(u.replace(/[\s\u0000-\u001f]/g, '')) ? '#' : u;
  };
  // Light formatting: **bold**, *italic*, [text](link)
  const md = s => esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${esc(safeUrl(u.replace(/&amp;/g, '&')))}">${t}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  const src = p => mediaMap[p] || p;
  const has = s => s !== undefined && s !== null && String(s).trim() !== '';
  const ALIAS = { text: 'plain', summary: 'summaryPlain' };
  const simpleKey = k => ALIAS[k] || k + 'Simple';
  const V = (o, k) => !o ? '' : (ER() && has(o[simpleKey(k)]) ? o[simpleKey(k)] : (o[k] ?? ''));
  // Easy Read: one sentence per line. Uses the line breaks the author typed; otherwise splits after each sentence.
  const lines = s => {
    s = String(s || '').trim();
    if (!s) return [];
    if (s.includes('\n')) return s.split(/\n+/).map(x => x.trim()).filter(Boolean);
    return s.split(/(?<=[.!?])\s+(?=[A-Z0-9“"*])/).map(x => x.trim()).filter(Boolean);
  };
  const P = s => lines(s).map(l => `<p>${md(l)}</p>`).join('');
  // Every fixed label on the site can be renamed or hidden in the editor (tab: Labels & sections).
  // Stored as site.ui[key] = { text, textSimple, hide }. Empty uses the default below.
  const uiOf = k => ((SITE && SITE.ui) || {})[k] || {};
  const T = (k, d, ds = d) => { const u = uiOf(k); return ER() ? (has(u.textSimple) ? u.textSimple : (ds !== d ? ds : (has(u.text) ? u.text : d))) : (has(u.text) ? u.text : d); };
  // In the editor's preview, headings and labels can be renamed by clicking them. Each carries where in site.json it is saved.
  const ED = (path, html) => PREVIEW ? `<span class="edl" data-edit="${esc(JSON.stringify(path))}">${html}</span>` : html;
  const VK = k => ER() ? simpleKey(k) : k;
  const TE = (k, d, ds) => ED(['ui', k, ER() ? 'textSimple' : 'text'], esc(T(k, d, ds)));
  const ON = k => !uiOf(k).hide;
  const MONTHS = { Jan: 'January', Feb: 'February', Mar: 'March', Apr: 'April', Jun: 'June', Jul: 'July', Aug: 'August', Sep: 'September', Sept: 'September', Oct: 'October', Nov: 'November', Dec: 'December' };
  const longDate = d => String(d || '').replace(/\b(Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sept?|Oct|Nov|Dec)\b\.?/g, m => MONTHS[m.replace('.', '')] || m);
  const boldMe = a => esc(a).replace(/(R\.? ?Lowy|Lowy,? R\.?|Rachel Lowy)/g, '<b>$1</b>');

  const ICON = {
    copy: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c2.5 2 9.5 2 12 0v-5"/>',
    work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    file: '<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M9 13h6M9 17h6"/>',
    down: '<path d="M6 9l6 6 6-6"/>',
    arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>'
  };
  const icon = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
  const LINES_DETAILED = '<svg class="lv" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M3 4.5h14M3 8.2h14M3 11.9h14M3 15.6h9"/></svg>';
  const LINES_EASY = '<svg class="lv" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" aria-hidden="true"><path d="M3.5 7h13M3.5 13.5h8"/></svg>';
  const LOGO = '<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><rect x="0" y="0" width="8" height="4" rx="1.1" fill="#9aa3ab"/><rect x="9" y="0" width="15" height="4" rx="1.1" fill="#2f6b3a"/><rect x="0" y="5" width="12" height="4" rx="1.1" fill="#1f6f8b"/><rect x="13" y="5" width="4" height="9" rx="1.1" fill="#4a90c8"/><rect x="18" y="5" width="6" height="14" rx="1.1" fill="#6a2c70"/><rect x="0" y="10" width="12" height="4" rx="1.1" fill="#2f6b3a"/><rect x="0" y="15" width="4" height="9" rx="1.1" fill="#6a2c70"/><rect x="5" y="15" width="12" height="4" rx="1.1" fill="#1f6f8b"/><rect x="5" y="20" width="8" height="4" rx="1.1" fill="#9aa3ab"/><rect x="14" y="20" width="10" height="4" rx="1.1" fill="#4a90c8"/></svg>';

  // Soft tints for pictures that haven't been added yet (the emoji shows instead)
  const CHALKBOARD = '<svg class="emo" viewBox="0 0 64 64" role="img" aria-label="chalkboard"><rect x="4" y="8" width="56" height="38" rx="3" fill="#b07a45"/><rect x="8" y="12" width="48" height="30" rx="1.5" fill="#2f5d46"/><path d="M14 22c4-3 8 3 12 0s8 3 12 0M14 30h18" stroke="#e9efe9" stroke-width="2" fill="none" stroke-linecap="round"/><rect x="40" y="36" width="8" height="3" rx="1" fill="#f4f1e6"/><path d="M18 46l-6 12M46 46l6 12" stroke="#8a5a2e" stroke-width="4" stroke-linecap="round"/></svg>';
  const emo = e => e === 'chalkboard' ? CHALKBOARD : esc(e || '');
  const TINTS = ['#e4eff3', '#eef1f4', '#e6f0e7', '#e6f0f8', '#f8ece2', '#eef0f2'];
  const ytId = u => (u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/) || [])[1];
  const vimeoId = u => (u.match(/vimeo\.com\/(?:video\/)?(\d+)/) || [])[1];
  // A picture box: image, video, video link, or a tinted box with an emoji
  function pic(m, emoji, i = 0, cls = '', tint = '') {
    m = m || {};
    const s = String(m.src || '').trim();
    const alt = V(m, 'alt');
    if (!s) return `<div class="pic empty ${cls}" style="--t:${tint ? `color-mix(in srgb, ${tint} 14%, white)` : TINTS[i % TINTS.length]}" aria-hidden="true"><span>${emo(emoji)}</span></div>`;
    const yt = ytId(s), vm = vimeoId(s);
    if (yt) return `<div class="pic ${cls}"><iframe src="https://www.youtube-nocookie.com/embed/${esc(yt)}" title="${esc(alt || 'Video')}" allowfullscreen loading="lazy"></iframe></div>`;
    if (vm) return `<div class="pic ${cls}"><iframe src="https://player.vimeo.com/video/${esc(vm)}" title="${esc(alt || 'Video')}" allowfullscreen loading="lazy"></iframe></div>`;
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(s)) return `<div class="pic ${cls}"><video src="${esc(src(s))}" controls preload="metadata" aria-label="${esc(alt || 'Video')}"></video></div>`;
    // If a picture can't load (e.g. a linked photo that moved), show the emoji tile instead of a broken image.
    return `<div class="pic ${cls}" style="--t:${tint ? `color-mix(in srgb, ${tint} 14%, white)` : TINTS[i % TINTS.length]}" data-emoji="${esc(emoji || '')}"><img src="${esc(src(s))}" alt="${esc(alt)}" loading="lazy" onerror="this.parentNode.classList.add('empty');this.parentNode.innerHTML='<span>'+(this.parentNode.dataset.emoji||'')+'</span>'"></div>`;
  }

  const FALLBACK = { head: 'system-ui,sans-serif', quote: 'Georgia,serif' };
  function applyTheme(t = {}) {
    const r = document.documentElement.style;
    const map = { ink: '--ink', soft: '--soft', line: '--line', panel: '--panel', link: '--link', warm: '--warm' };
    for (const k in map) if (has(t[k])) r.setProperty(map[k], t[k]);
    if (t.sections && t.sections.research) r.setProperty('--teal', t.sections.research);
    const hf = t.headingFont || 'Open Sans', bf = t.bodyFont || 'Open Sans', qf = t.quoteFont || 'EB Garamond';
    r.setProperty('--head', `"${hf}",${FALLBACK.head}`);
    r.setProperty('--body', `"${bf}",${FALLBACK.head}`);
    r.setProperty('--quote', `"${qf}",${FALLBACK.quote}`);
    const fam = [...new Set([hf, bf])].map(f => 'family=' + encodeURIComponent(f).replace(/%20/g, '+') + ':wght@400;600;700').concat('family=' + encodeURIComponent(qf).replace(/%20/g, '+') + ':ital@0;1').join('&');
    let link = document.getElementById('gfonts');
    if (!link) { link = document.createElement('link'); link.id = 'gfonts'; link.rel = 'stylesheet'; document.head.appendChild(link); }
    const href = `https://fonts.googleapis.com/css2?${fam}&display=swap`;
    if (link.href !== href) link.href = href;
  }

  // ---------- shared chrome ----------
  const projects = () => (SITE.projects || []).filter(p => has(p.id) && has(p.title));
  // A story shows on the website only once it is published. The editor preview shows drafts too.
  const storyOf = pr => pr && pr.story && (pr.story.published || PREVIEW) ? pr.story : null;
  const draftNote = pr => pr.story && !pr.story.published && PREVIEW ? `<p class="draftnote">Draft: only you can see this story. Switch on “Publish this story” in the editor when it's ready.</p>` : '';
  const projUrl = p => `project.html?id=${encodeURIComponent(p.id)}`;
  const clinNav = () => V(SITE.teaching || {}, 'clinicalNav') || 'Clinical';
  // A course's details (the drop-down) show on the website only once switched on. The editor preview shows drafts too.
  const courseOf = c => c && c.page && has(c.id) && (c.page.published || PREVIEW) ? c.page : null;
  const related = pr => { if (!ON('project.related')) return ''; const l = (pr.related || []).map(id => projects().find(x => x.id === id)).filter(Boolean); return l.length ? `<div class="papers rel"><h2>${esc(pr.relatedLabel || T('project.related', 'Projects designed with this method', 'Projects we made in this class'))}</h2><ul class="relp">${l.map(x => `<li><a href="${projUrl(x)}">${has(x.image) ? `<img src="${esc(src(x.image))}" alt="" loading="lazy" onerror="this.remove()">` : ''}<span>${esc(V(x, 'title'))}</span></a></li>`).join('')}</ul></div>` : ''; };
  const press = pr => { const l = ON('project.press') ? (pr.press || []).filter(x => has(x.url)) : []; return l.length ? `<div class="papers"><h2>${TE('project.press', 'In the news', 'News stories')}</h2><ul class="cv">${l.map(x => `<li><a href="${esc(safeUrl(x.url))}">${esc(x.title)}</a>${has(x.outlet) ? ` <em>${esc(x.outlet)}</em>` : ''}${has(x.date) ? `, ${esc(x.date)}` : ''}</li>`).join('')}</ul></div>` : ''; };
  // Each project has a setting (school, work, everyday life). Its color marks the project everywhere on the site.
  const themeOf = pr => (SITE.themes || []).find(t => t.key === (pr && pr.theme)) || null;
  const tint = pr => (themeOf(pr) || {}).color || '';
  const tag = pr => { const t = themeOf(pr); return t ? `<span class="tag" style="--c:${esc(t.color)}">${esc(V(t, 'label'))}</span>` : ''; };
  const legend = () => (SITE.themes || []).length ? `<p class="legend">${(SITE.themes || []).map(t => `<span class="tag" style="--c:${esc(t.color)}">${esc(V(t, 'label'))}</span>`).join('')}</p>` : '';
  const cvLink = (cls = '', inner) => has(SITE.profile.cv) && ON('nav.cv') ? `<a class="${cls}" href="${esc(safeUrl(SITE.profile.cv))}" target="_blank" rel="noopener">${inner || esc(V(SITE.profile, 'cvLabel') || 'CV')}<span class="sr"> (PDF, opens in a new tab)</span></a>` : '';
  function header(current) {
    const p = SITE.profile, L = SITE.labels || {};
    const name = esc(p.name || '');
    const leadP = projects().filter(x => !x.collab), collabP = projects().filter(x => x.collab);
    const yr = x => esc(String(x.years || '').split('·').pop().trim());
    const nm = x => esc(V(x, 'short') || x.title);
    const collabLab = esc(V(SITE.projectsPage || {}, 'collabLabel') || 'Collaborations');
    const leadLab = TE('menu.lead', 'Projects', 'My projects');
    const allLab = TE('menu.all', 'See all projects', 'See all my projects');
    const navA = (k, href, d, cur) => ON(k) ? `<a href="${href}"${current === cur ? ' aria-current="page"' : ''}>${d}</a>` : '';
    const extra = (SITE.navExtra || []).filter(x => has(x.label) && has(x.url)).map(x => `<a href="${esc(safeUrl(x.url))}"${/^https?:/i.test(x.url) ? ' target="_blank" rel="noopener"' : ''}>${esc(V(x, 'label'))}</a>`).join('');
    const nav = `<nav class="nav" aria-label="Main">
      ${navA('nav.about', 'index.html', TE('nav.about', 'About'), 'home')}
      ${ON('nav.projects') ? `<div class="dd"><button type="button" aria-expanded="false" aria-controls="pmenu"${current === 'projects' ? ' class="on"' : ''}>${TE('nav.projects', 'Projects')}${icon('down')}</button>
        <div class="menu pm2" id="pmenu"><div class="mcols"><div class="mlead"><div class="mlab">${leadLab}</div>
        ${leadP.map((x, i) => `<a href="${projUrl(x)}"><span class="mini">${pic({ src: x.image, alt: '' }, x.emoji, i, '', tint(x))}</span><span>${nm(x)}<small>${yr(x)}</small></span></a>`).join('')}</div>
        ${collabP.length ? `<div class="mcol"><div class="mlab">${collabLab}</div>${collabP.map(x => `<a class="txt" href="${projUrl(x)}">${nm(x)}</a>`).join('')}</div>` : ''}</div>
        <a class="all" href="projects.html">${allLab} →</a></div></div>` : ''}
      ${navA('nav.publications', 'publications.html', TE('nav.publications', 'Publications'), 'publications')}
      ${navA('nav.teaching', 'teaching.html', TE('nav.teaching', 'Teaching'), 'teaching')}
      ${navA('nav.clinical', 'clinical.html', esc(clinNav()), 'clinical')}
      ${extra}${cvLink('', esc(p.cvLabel || 'CV'))}
    </nav>`;
    const mnav = `<div class="mnav" id="mnav" hidden>${ON('nav.about') ? `<a href="index.html">${TE('nav.about', 'About')}</a>` : ''}
      ${ON('nav.projects') ? `<div class="mrow"><a href="projects.html">${TE('nav.projects', 'Projects')}</a><button type="button" class="mtog" aria-expanded="false" aria-controls="msub">${icon('down')}<span class="sr">Show each project</span></button></div>
      <div class="msub" id="msub" hidden><div class="mlead">${leadP.map((x, i) => `<a href="${projUrl(x)}"><span class="mini">${pic({ src: x.image, alt: '' }, x.emoji, i, '', tint(x))}</span><span>${nm(x)}<small>${yr(x)}</small></span></a>`).join('')}</div>${collabP.length ? `<div class="mcol"><div class="mlab">${collabLab}</div>${collabP.map(x => `<a class="txt" href="${projUrl(x)}"><span class="arr" aria-hidden="true">↳</span>${nm(x)}</a>`).join('')}</div>` : ''}</div>` : ''}
      ${ON('nav.publications') ? `<a href="publications.html">${TE('nav.publications', 'Publications')}</a>` : ''}${ON('nav.teaching') ? `<a href="teaching.html">${TE('nav.teaching', 'Teaching')}</a>` : ''}${ON('nav.clinical') ? `<a href="clinical.html">${esc(clinNav())}</a>` : ''}${extra}${cvLink('', esc(p.cvLabel || 'CV'))}</div>`;
    const seg = `<div class="seg" role="group" aria-label="Reading level">
      <button type="button" data-mode="academic" aria-pressed="${!ER()}" aria-label="${esc(L.academic || 'Detailed')}">${LINES_DETAILED}<span class="lbl">${esc(L.academic || 'Detailed')}</span></button>
      <button type="button" data-mode="simple" aria-pressed="${ER()}" aria-label="${esc(L.simple || 'Easy Read')}">${LINES_EASY}<span class="lbl">${esc(L.simple || 'Easy Read')}</span></button></div>`;
    return `<a class="skip" href="#main">${TE('skip', 'Skip to content')}</a><header class="bar"><div class="in">
      <a class="brand" href="index.html" aria-label="${name}, home">${LOGO}<span>${name}</span></a>
      ${seg}${nav}
      <button type="button" class="burger" aria-expanded="false" aria-controls="mnav">${TE('menu.button', 'Menu')}</button>
    </div>${mnav}</header>`;
  }
  const footer = () => !ON('footer') ? '' : `<footer><div class="wrap">${md(V(SITE, 'footer'))}</div></footer>`;
  const shell = (current, body) => header(current) + `<main id="main"${ER() ? ' class="er"' : ''}>${body}</main>` + footer();

  // ---------- home ----------
  // News: 4 items at first, "Show more" for the rest of the newest year (up to 10),
  // then page buttons by year. A year with only one item is joined to the next older year.
  function newsPages(news) {
    let last = 0;
    const items = news.map(n => { const y = parseInt((String(n.date || '').match(/\d{4}/) || [])[0]) || last; last = y; return { n, y }; });
    const years = [...new Set(items.map(x => x.y))];
    const groups = []; let cur = [];
    for (const y of years) { cur.push(y); if (items.filter(x => cur.includes(x.y)).length >= 2) { groups.push(cur); cur = []; } }
    if (cur.length) { if (groups.length) groups[groups.length - 1].push(...cur); else groups.push(cur); }
    return groups.map(g => ({ label: g.length > 1 ? `${Math.min(...g)}–${Math.max(...g)}` : String(g[0]), items: items.filter(x => g.includes(x.y)).map(x => x.n).slice(0, 10) }));
  }
  function newsBlock(news, item, open, close) {
    const pages = newsPages(news);
    if (!pages.length) return '';
    const first = 5;
    return `<div class="newsbox">${pages.map((pg, p) => `<div class="npage" data-p="${p}"${p ? ' hidden' : ''}>${open}${pg.items.map((n, i) => item(n, !p && i >= first)).join('')}${close}${!p && pg.items.length > first ? `<button type="button" class="morenews" aria-expanded="false">${TE('news.more', 'Show more')}</button>` : ''}</div>`).join('')}
      ${pages.length > 1 ? `<div class="npages" role="group" aria-label="News by year">${pages.map((pg, p) => `<button type="button" data-p="${p}" aria-pressed="${!p}">${esc(pg.label)}</button>`).join('')}</div>` : ''}</div>`;
  }
  function contactLinks() {
    const p = SITE.profile;
    return [
      has(p.email) && ON('contact.email') && `<li class="em"><a href="mailto:${esc(p.email)}">${icon('mail')}<span>${esc(p.email)}</span></a><button type="button" class="copy" data-copy="${esc(p.email)}" aria-label="Copy email address" title="Copy email address">${ER() ? TE('contact.copy', 'Copy') : ICON.copy}</button></li>`,
      has(p.scholar) && ON('contact.scholar') && `<li><a href="${esc(safeUrl(p.scholar))}">${icon('cap')}${TE('contact.scholar', 'Google Scholar')}</a></li>`,
      has(p.linkedin) && ON('contact.linkedin') && `<li><a href="${esc(safeUrl(p.linkedin))}">${icon('work')}${TE('contact.linkedin', 'LinkedIn')}</a></li>`
    ].filter(Boolean).join('');
  }
  const tileHref = t => t.kind === 'projects' ? 'projects.html' : t.kind === 'teaching' ? 'teaching.html' : t.kind === 'publications' ? 'publications.html' : t.kind === 'cv' ? SITE.profile.cv : t.url;
  const tileAttrs = t => (t.kind === 'cv' || /^https?:/i.test(t.url || '')) ? ' target="_blank" rel="noopener"' : '';
  function home() {
    const p = SITE.profile, mk = SITE.market || {}, intro = SITE.intro || {};
    const tiles = ON('home.tiles') ? (SITE.tiles || []).filter(t => has(t.label) && has(tileHref(t))) : [];
    const news = ON('home.news') ? SITE.news || [] : [];
    const photo = has(p.headshot) ? `<img class="hs" src="${esc(src(p.headshot))}" alt="${esc(V(p, 'headshotAlt'))}" onerror="this.remove()">` : '';
    if (ER()) {
      return shell('home', `<div class="wrap page">
        <div class="hello">${photo}<div><h1>${esc(V(p, 'greeting') || p.name)}</h1>${P(V(p, 'tagline'))}<ul class="links">${contactLinks()}</ul></div></div>
        ${mk.show ? `<div class="jobbox"><span class="e" aria-hidden="true">${esc(mk.emoji || '')}</span><div>${has(V(mk, 'title')) ? `<p><b>${md(V(mk, 'title'))}</b></p>` : ''}${P(V(mk, 'text'))}</div></div>` : ''}
        ${ON('home.points') && (intro.points || []).some(x => has(x.text)) ? `<h2>${esc(V(intro, 'heading') || 'What I do')}</h2><div class="rows">${intro.points.filter(x => has(x.text)).map(x => `<div class="row"><div class="ebox" aria-hidden="true">${esc(x.emoji || '')}</div><div>${P(x.text)}</div></div>`).join('')}</div>` : ''}
        ${tiles.length ? `<h2>${esc(V(SITE.headings || {}, 'tiles') || 'See more')}</h2><div class="go">${tiles.map(t => `<a href="${esc(safeUrl(tileHref(t)))}"${tileAttrs(t)}><span class="e" aria-hidden="true">${emo(t.emoji)}</span><span>${esc(V(t, 'label'))}${has(V(t, 'text')) ? `<small>${esc(V(t, 'text'))}</small>` : ''}</span></a>`).join('')}</div>` : ''}
        ${news.length ? `<h2>${ED(['headings', VK('news')], esc(V(SITE.headings || {}, 'news') || 'News'))}</h2>${newsBlock(news, (n, more) => `<div class="row${more ? ' more' : ''}"${more ? ' hidden' : ''}><div class="ebox sm" aria-hidden="true">${esc(n.emoji || '')}</div><div><p class="when">${esc(longDate(V(n, 'date')))}</p>${P(V(n, 'text'))}</div></div>`, '<div class="rows news">', '</div>')}` : ''}
      </div>`);
    }
    const job = mk.show ? `<div class="job">${has(mk.title) ? `<b>${has(mk.emoji) ? `<span aria-hidden="true">${esc(mk.emoji)}</span> ` : ''}${md(mk.title)}</b>` : ''}${has(mk.text) ? `<span>${md(mk.text)}</span>` : ''}</div>` : '';
    return shell('home', `<div class="wrap page">
      <div class="top"><div class="left">${photo}${job}</div>
        <div><h1>${esc(p.greeting || p.name)}</h1>${has(p.title) ? `<p class="sub">${md(p.title)}</p>` : ''}<ul class="links">${contactLinks()}</ul>
        <div class="bio">${has(p.tagline) ? `<p class="callout ${esc(p.taglineStyle || 'italic')}">${md(p.tagline)}</p>` : ''}${has(intro.text) ? `<p>${md(intro.text)}</p>` : ''}${has(intro.more) ? `<p>${md(intro.more)}</p>` : ''}</div></div></div>
      ${tiles.length ? `<div class="tiles tc">${tiles.map((t, i) => `<a class="tile" href="${esc(safeUrl(tileHref(t)))}"${tileAttrs(t)}><span class="tp">${pic({ src: t.image, alt: '' }, t.emoji, 5)}</span><span class="t"><b>${esc(t.label)} →</b>${has(t.text) ? `<small>${esc(t.text)}</small>` : ''}</span></a>`).join('')}</div>` : ''}
      ${news.length ? `<div class="hr"></div><h2>${ED(['headings', 'news'], esc((SITE.headings || {}).news || 'News'))}</h2>${newsBlock(news, (n, more) => `<li${more ? ' class="more" hidden' : ''}><span class="d">${esc(n.date)}</span><span>${md(n.text)}</span></li>`, '<ul class="news">', '</ul>')}` : ''}
    </div>`);
  }

  // ---------- projects list ----------
  const facts = pr => {
    const f = [['role', 'My role', 'What I did'], ['partners', 'Partners', 'Who I worked with'], ['methods', 'Methods', 'How we did it'], ['years', 'When', 'When']].filter(([k]) => ON('fact.' + k) && has(V(pr, k)));
    return f.length ? `<div class="facts">${f.map(([k, a, s]) => `<div class="f"><span class="k">${TE('fact.' + k, a, s)}</span>${md(V(pr, k))}</div>`).join('')}</div>` : '';
  };
  const paperBtn = (pr, cls = 'pill') => has(pr.paper) && ON('project.paperButton') ? `<a class="${cls}" href="${esc(safeUrl(pr.paper))}">${icon('file')}${TE('project.paperButton', 'Paper', 'Read the paper')}</a>` : '';
  function projectsPage() {
    const pg = SITE.projectsPage || {};
    const all = projects(), lead = all.filter(p => !p.collab), collab = ON('projects.collab') ? all.filter(p => p.collab) : [];
    const scholar = has(SITE.profile.scholar) && ON('projects.scholar') ? `<a class="scholar" href="${esc(safeUrl(SITE.profile.scholar))}">${TE('projects.scholar', 'View publications on Google Scholar', 'All my papers on Google Scholar')} →</a>` : '';
    const venueOf = pr => String(pr.years || '').split('·').slice(1).join('·').trim() || pr.years || '';
    const roleShort = pr => String(V(pr, 'role') || '').split(/[;,]/)[0].trim();
    const collabTiles = () => collab.length ? `<h2 class="tsec">${ED(['projectsPage', VK('collabLabel')], esc(V(pg, 'collabLabel') || 'Collaborations'))}</h2>${has(V(pg, 'collabNote')) ? (ER() ? P(V(pg, 'collabNote')) : `<p class="cnote">${md(pg.collabNote)}</p>`) : ''}
      <div class="tiles2">${collab.map((pr, i) => `<div class="tile2" data-open="false"><button type="button" class="t2h" aria-expanded="false" aria-controls="cb-${esc(pr.id)}">${pic({ src: pr.image, alt: '' }, pr.emoji, i, 't2im', tint(pr))}<span class="t2t"><b>${esc(V(pr, 'title'))}</b><span class="t2s">${esc([roleShort(pr), venueOf(pr)].filter(has).join(' · '))}</span></span>${icon('down')}</button>
        <div class="t2b" id="cb-${esc(pr.id)}" hidden>${ER() ? P(V(pr, 'text')) : `<p>${md(pr.text)}</p>`}${papersOf(pr).length ? `<ul class="t2pp">${papersOf(pr).map(p => `<li>${p.url ? `<a href="${esc(safeUrl(p.url))}">${esc(String(p.title).split(/[:?]/)[0].replace(/^[“"]|[”"]$/g, ''))}</a>` : esc(p.title)} <span class="v">${esc(short2(p))}</span></li>`).join('')}</ul>` : ''}<p class="t2l"><a href="${projUrl(pr)}">${TE('projects.collabLink', 'Project page', 'See the project')} →</a></p></div></div>`).join('')}</div>` : '';
    if (ER()) {
      return shell('projects', `<div class="wrap page"><div class="ptitle"><h1>${ED(['headings', VK('projects')], esc(V(SITE.headings || {}, 'projects') || 'My projects'))}</h1>${scholar}</div>${P(V(pg, 'intro'))}
        <div class="rows proj">${lead.map((pr, i) => `<div class="row big"><div class="bigpic">${pic({ src: pr.image, alt: pr.imageAlt }, pr.emoji, i, '', tint(pr))}</div><div><h2>${esc(V(pr, 'title'))}</h2>${P(V(pr, 'text'))}
          <div class="pills">${storyOf(pr) ? `<a class="pill pri" href="${projUrl(pr)}">${TE('projects.seeStory', 'See the whole story')} →</a>` : ''}${paperBtn(pr)}</div></div></div>`).join('')}</div>${collabTiles()}</div>`);
    }
    return shell('projects', `<div class="wrap page"><div class="ptitle"><h1>${ED(['headings', 'projects'], esc((SITE.headings || {}).projects || 'Projects'))}</h1>${scholar}</div>
      ${lead.map((pr, i) => {
        const st = storyOf(pr), steps = st ? (st.steps || []).filter(s => s.stage === 'Process') : [];
        const quote = st ? (st.steps || []).flatMap(s => s.quotes || []).find(q => has(q.text)) : null;
        return `<article class="prow" id="${esc(pr.id)}"><div class="g">${pic({ src: pr.image, alt: pr.imageAlt }, pr.emoji, i, 'th', tint(pr))}<div>
          <h2>${esc(pr.title)}</h2>${has(pr.role) && ON('projects.myRole') ? `<p class="myrole">${TE('projects.myRole', 'My role:')} ${esc(pr.role)}${has(pr.years) ? ` · ${esc(pr.years)}` : ''}</p>` : (has(pr.years) ? `<p class="myrole">${esc(pr.years)}</p>` : '')}
          ${has(pr.text) ? `<p class="desc">${md(pr.text)}</p>` : ''}${papersOf(pr).length ? `<ul class="ppapers">${papersOf(pr).map(paperLine).join('')}</ul>` : ''}
          <div class="pills">${st ? `<button type="button" class="pill pri peekbtn" aria-expanded="false" aria-controls="pk-${esc(pr.id)}">${TE('projects.seeProcess', 'See the process')}${icon('down')}</button>` : ''}${papersOf(pr).length ? '' : paperBtn(pr)}</div></div></div>
          ${st ? `<div class="peek" id="pk-${esc(pr.id)}" hidden><p class="plab">${TE('projects.peekTitle', 'From beginning to end')}</p><div class="flow">${steps.slice(0, 3).map((s, j) => `${j ? '<span class="ar" aria-hidden="true">→</span>' : ''}<div class="st">${pic(s.media, s.emoji, j + 1, '', tint(pr))}<div class="t"><span class="no">${TE('project.step', 'Step')} ${j + 1}</span><b>${esc(s.label || s.heading)}</b></div></div>`).join('')}</div>
            <div class="bot">${quote ? `<p class="q">“${esc(quote.text)}”${has(quote.who) ? `<cite>${esc(quote.who)}</cite>` : ''}</p>` : '<span></span>'}<a class="pill pri" href="${projUrl(pr)}">${TE('projects.openFull', 'Open the full project')} →</a></div></div>` : ''}
        </article>`;
      }).join('')}${collabTiles()}</div>`);
  }
  const short2 = p => p.category === 'review' ? 'under review' : ((String(p.venue || '').match(/\(([A-Za-z]+ '\d\d)\)/) || [])[1] || (String(p.venue || '').match(/\(([A-Z]+)\)/) || [])[1] || p.year);

  // ---------- one project ----------
  function picker(pr) {
    return `<div class="pick"><button type="button" aria-expanded="false" aria-haspopup="true"><span><small>${TE('project.picker', 'Project', 'My project')}</small>${esc(V(pr, 'short') || pr.title)}</span>${icon('down')}</button>
      <div class="pl">${projects().map(x => `<a href="${projUrl(x)}"${x.id === pr.id ? ' aria-current="page"' : ''}>${esc(V(x, 'short') || x.title)}</a>`).join('')}<a class="all" href="projects.html">${TE('menu.all', 'See all projects', 'See all my projects')} →</a></div></div>`;
  }
  const stepName = s => (ER() ? (s.labelSimple || s.label) : s.label) || s.heading || '';
  function project() {
    const list = projects();
    const pr = list.find(p => p.id === params.get('id')) || list[0];
    if (!pr) return shell('projects', `<div class="wrap page"><p>That project isn't here. <a href="projects.html">See all projects</a></p></div>`);
    document.title = `${V(pr, 'short') || pr.title} · ${SITE.profile.name}`;
    const st = storyOf(pr), steps = st ? (st.steps || []).filter(s => has(s.heading) || has(s.text)) : [];
    const n = steps.length;
    const timeline = n ? `<div class="ht" role="list" aria-label="Story steps"><span class="hf"></span>${steps.map((s, i) => `<button type="button" role="listitem" data-go="${i}"><i>${i === n - 1 && s.stage === 'End' ? '✓' : i + 1}</i><span>${ER() ? '' : `<small>${esc(s.stage || '')}</small>`}${esc(stepName(s))}</span></button>`).join('')}</div>` : '';
    const tbar = n ? `<div class="tbar"><div class="in">${picker(pr)}${timeline}</div></div>` : `<div class="tbar"><div class="in solo">${picker(pr)}</div></div>`;
    const mbar = n ? `<div class="mbar"><div class="in">${picker(pr)}<div class="mini"><div class="circ">${steps.map((s, i) => `${i ? `<i data-l="${i}"></i>` : ''}<button type="button" data-go="${i}" aria-label="${esc(stepName(s))}">${i === n - 1 && s.stage === 'End' ? '✓' : i + 1}</button>`).join('')}</div><div class="now">${esc(stepName(steps[0]))}</div></div></div></div>` : `<div class="mbar"><div class="in solo">${picker(pr)}</div></div>`;
    const end = `${ER() ? `<div>${related(pr)}${press(pr)}</div>` : ''}<div class="allp"><span></span><a href="projects.html">${TE('menu.all', 'See all projects', 'See all my projects')} →</a></div>`;
    const hero = st ? st.hero : { src: pr.image, alt: pr.imageAlt };
    const quoteBox = q => `<div class="say"><small>${esc(q.who || '')} ${TE('project.said', 'said:')}</small><p>“${esc(q.text)}”</p></div>`;

    if (ER()) {
      const body = `<div class="wrap">${mbar}${draftNote(pr)}<div class="erhead"><div><h1>${esc(V(pr, 'short') || V(pr, 'title'))}</h1>${P(st ? V(st, 'summary') : V(pr, 'text'))}<div class="pills">${paperBtn(pr)}</div></div><div class="bigpic">${pic(hero, pr.emoji, 0, '', tint(pr))}</div></div>
        ${n ? `<section class="ers">${steps.map((s, i) => `<div class="step" data-i="${i}" id="st${i}"><div class="bigpic">${pic(s.media, s.emoji, i + 1, '', tint(pr))}</div><div><p class="stepno">${TE('project.step', 'Step')} ${i + 1} ${TE('project.of', 'of')} ${n}</p><h2>${esc(V(s, 'heading'))}</h2>${P(V(s, 'text'))}${(s.quotes || []).filter(q => has(q.text)).map(quoteBox).join('')}</div></div>`).join('')}</section>` : ''}
        ${st && ON('project.takeaway') && has(V(st, 'takeaway')) ? `<div class="takeaway">${P(V(st, 'takeaway'))}</div>` : ''}
        ${st && ON('project.team') && has(V(st, 'team')) ? `<div class="team"><h2>${TE('project.team', 'Team', 'Who I worked with')}</h2>${P(V(st, 'team'))}</div>` : ''}
        ${end}</div>`;
      return shell('projects', tbar + body);
    }
    const head = `<div class="wrap shead">${draftNote(pr)}<div class="g"><div>${has(st && st.kicker) ? `<span class="kick">${esc(st.kicker)}</span>` : (has(pr.years) ? `<span class="kick">${esc(pr.years)}</span>` : '')}
      <h1>${esc(pr.short || pr.title)}</h1>${pr.short && pr.short.toLowerCase() !== pr.title.toLowerCase() ? `<p class="ptt">${esc(pr.title.startsWith(pr.short + ':') ? (t => t.charAt(0).toUpperCase() + t.slice(1))(pr.title.slice(pr.short.length + 1).trim()) : pr.title)}</p>` : ''}<p class="sum">${md(st ? st.summary : pr.text)}</p>
      ${has(pr.authors) && ON('project.authors') ? `<p class="auth">${boldMe(pr.authors)}</p>` : ''}<div class="pills">${papersOf(pr).length ? '' : paperBtn(pr)}</div></div>
      ${pic(hero, pr.emoji, 0, 'hero', tint(pr))}</div>${facts(pr)}${papersOf(pr).length && ON('project.papers') ? `<div class="papers"><h2>${TE('project.papers', 'Papers from this project')}</h2><ul class="cv">${papersOf(pr).map(cite).join('')}</ul></div>` : ''}${related(pr)}${press(pr)}</div>`;
    const quoteOver = q => q && has(q.text) ? `<div class="qo"><p>“${esc(q.text)}”</p>${has(q.who) ? `<cite>${esc(q.who)}</cite>` : ''}</div>` : '';
    const stepsHtml = n ? `<section class="wrap sc"><div class="steps">${steps.map((s, i) => {
        const qs = (s.quotes || []).filter(q => has(q.text));
        return `<div class="step" data-i="${i}" id="st${i}"><div class="card"><span class="chap">${esc(s.stage || '')}</span><h2>${esc(s.heading)}</h2><p>${md(s.text)}</p>
          ${qs.slice(1).map(q => `<p class="xq">“${esc(q.text)}”${has(q.who) ? ` <cite>${esc(q.who)}</cite>` : ''}</p>`).join('')}
          <div class="mq">${pic(s.media, s.emoji, i + 1, '', tint(pr))}${quoteOver(qs[0])}</div></div></div>`;
      }).join('')}</div>
      <div class="stage"><div class="fig" aria-hidden="true">${steps.map((s, i) => `<div data-i="${i}">${pic(s.media, s.emoji, i + 1, '', tint(pr))}${quoteOver((s.quotes || []).find(q => has(q.text)))}</div>`).join('')}</div></div></section>` : '';
    const take = st && ON('project.takeaway') && has(st.takeaway) ? `<div class="wrap"><p class="takeaway">${md(st.takeaway)}</p></div>` : '';
    const team = st && ON('project.team') && has(st.team) ? `<div class="wrap team"><h2>${TE('project.team', 'Team', 'Who I worked with')}</h2><p>${md(st.team)}</p></div>` : '';
    return shell('projects', head + tbar + mbar.replace('class="mbar"', 'class="mbar wrapx"') + stepsHtml + take + team + `<div class="wrap">${end}</div>`);
  }

  // ---------- teaching ----------
  // Teaching page: courses on top (two columns), then mentoring with a filter (co-authors, master's, bachelor's, all).
  const LEVEL = { "Master's": ["Master's", 'M.S.'], "Bachelor's": ["Bachelor's", 'B.S.'], Undergraduate: ["Bachelor's", 'B.S.'], PhD: ['PhD', 'PhD'] };
  const levelOf = m => (LEVEL[m.level] || [m.level || 'Other', m.level || ''])[0];
  const initials = n => String(n || '').split(/\s+/).filter(Boolean).map(w => w[0]).slice(0, 2).join('').toUpperCase();
  function menteeData() {
    const t = SITE.teaching || {};
    const mentees = (t.mentees || []).filter(m => has(m.name));
    const coPapers = m => has(m.pubName) ? allPubs().filter(p => norm(p.authors).includes(norm(m.pubName))) : [];
    const short = p => p.category === 'review' ? 'under review' : ((String(p.venue || '').match(/\(([A-Za-z]+ '\d\d)\)/) || [])[1] || String(p.venue || '').split(/[,(.]/)[0].trim() || p.year);
    return { t, mentees, coPapers, short };
  }
  function mentorBlock() {
    const { t, mentees, coPapers, short } = menteeData();
    if (!mentees.length) return has(V(t, 'mentoring')) ? P(V(t, 'mentoring')) : '';
    const counts = {}; mentees.forEach(m => { const l = levelOf(m); counts[l] = (counts[l] || 0) + 1; });
    const levels = Object.keys(counts);
    const plural = l => l === "Master's" ? "master's" : l === "Bachelor's" ? "bachelor's" : l;
    const sumLine = ON('mentor.count') ? `<p class="msum"><b>${mentees.length} ${TE('mentor.count', 'students')}:</b> ${levels.map(l => `${counts[l]} ${esc(plural(l))}`).join(', ')}</p>` : '';
    const anyCo = mentees.some(m => coPapers(m).length);
    const filters = [...(anyCo && ON('mentor.coauthors') ? [['co', T('mentor.coauthors', 'Co-authors', 'Wrote a paper with me')]] : []), ...levels.map(l => ['lv:' + l, l]), ['all', T('mentor.all', 'All')]];
    const row = m => {
      const ps = coPapers(m), lv = LEVEL[m.level] || [m.level, m.level];
      const ini = `<span class="mav ini" aria-hidden="true">${esc(initials(m.name))}</span>`;
      const ph = has(m.image) ? `<img class="mav" src="${esc(src(m.image))}" alt="${esc(m.imageAlt || '')}" loading="lazy" onerror="this.outerHTML='${ini.replace(/"/g, '&quot;')}'">` : ini;
      const chips = ON('mentor.chip') ? ps.map(p => `<span class="cochip">${ER() ? TE('mentor.chip', 'Co-author', 'Wrote a paper with me') : `${TE('mentor.chip', 'Co-author')}, ${esc(short(p))}`}</span>`).slice(0, ER() ? 1 : 3).join('') : '';
      const degree = [[lv[1], m.field].filter(has).join(' '), m.note].filter(has).map(x => md(x)).join(' · ');
      return `<li data-co="${ps.length ? 1 : 0}" data-lv="${esc(levelOf(m))}">${ph}<div><span class="mn">${esc(m.name)}</span>${chips}${degree ? `<span class="msub">${degree}</span>` : ''}${has(m.now) && ON('mentor.now') ? `<span class="mnow">${/^current/i.test(m.now) ? '' : `<b>${TE('mentor.now', 'Now:')}</b> `}${md(m.now)}</span>` : ''}</div></li>`;
    };
    const first = ON('mentor.filters') ? filters[0][0] : 'all';
    return `${sumLine}${has(V(t, 'mentoring')) ? P(V(t, 'mentoring')) : ''}
      <div class="mfil" role="group" aria-label="Show students"${ON('mentor.filters') ? '' : ' hidden'}>${filters.map(([k, l]) => `<button type="button" data-f="${esc(k)}" aria-pressed="${k === first}">${esc(l)}</button>`).join('')}</div>
      <ul class="mgrid" data-f="${esc(first)}">${mentees.map(row).join('')}</ul>`;
  }
  function courseTile(c, i) {
    const pg = courseOf(c), id = 'cr-' + esc(c.id || i);
    const sems = pg ? (pg.semesters || []).filter(has) : [];
    const steps = pg ? (pg.steps || []).filter(s => has(s.heading)) : [];
    const projs = pg ? (pg.projects || []).filter(has) : [];
    const mats = [...(has(c.syllabus) ? [{ label: 'Syllabus', url: c.syllabus }] : []), ...(pg ? (pg.materials || []).filter(m => has(m.url)) : [])];
    // Each heading inside an opened course can be renamed in the editor; empty uses the default.
    const GK = { semestersLabel: 'course.semesters', stepsLabel: 'course.highlights', projectsLabel: 'course.examples', materialsLabel: 'course.materials' };
    const lab = (k, d, dSimple) => ED(['teaching', 'courses', i, 'page', VK(k)], esc(has(V(pg, k)) ? V(pg, k) : T(GK[k], d, dSimple)));
    const head = `${pic({ src: c.image, alt: '' }, c.emoji, i, 't2im')}<span class="t2t"><b>${esc(c.course || '')}</b><span class="t2s">${esc([c.role, c.when].filter(has).join(' · '))}</span></span>`;
    if (!pg) return `<div class="tile2 still"><div class="t2h">${head}</div></div>`;
    return `<div class="tile2"><button type="button" class="t2h" aria-expanded="false" aria-controls="${id}">${head}${icon('down')}</button>
      <div class="t2b" id="${id}" hidden>${has(c.program) ? `<p class="t2p">${esc(c.program)}</p>` : ''}${ER() && has(V(c, 'text')) ? P(V(c, 'text')) : ''}
        ${sems.length && ON('course.semesters') ? `<p class="k">${lab('semestersLabel', 'Semesters taught', 'When I taught it')}</p><div class="semchips">${sems.map(x => `<span>${esc(x)}</span>`).join('')}</div>` : ''}
        ${steps.length && ON('course.highlights') ? `<p class="k">${lab('stepsLabel', 'Highlights', 'About the class')}</p><ul class="t2steps">${steps.map(s => `<li>${esc(V(s, 'heading'))}</li>`).join('')}</ul>` : ''}
        ${projs.length && ON('course.examples') ? `<p class="k">${lab('projectsLabel', 'Student project examples', 'Projects my students made')}</p><p class="t2x">${projs.map(md).join(' · ')}</p>` : ''}
        ${mats.length && ON('course.materials') ? `<p class="k">${lab('materialsLabel', 'Materials', 'Things to read')}</p><p class="t2x">${mats.map(m => `<a href="${esc(safeUrl(src(m.url)))}">${esc(m.label || 'Link')}</a>`).join(' · ')}</p>` : ''}</div></div>`;
  }
  function teaching() {
    const t = SITE.teaching || {};
    const tiles = `<div class="tiles2">${(t.courses || []).map(courseTile).join('')}</div>`;
    const coursesOn = ON('teaching.courses'), mentorOn = ON('teaching.mentoring');
    if (ER()) {
      return shell('teaching', `<div class="wrap page"><h1>${ED(['teaching', VK('heading')], esc(V(t, 'heading') || 'My teaching'))}</h1>${P(V(t, 'text'))}
        ${coursesOn ? `<h2 class="tsec">${ED(['teaching', VK('teachingLabel')], esc(V(t, 'teachingLabel') || 'My classes'))}</h2>${tiles}${has(V(t, 'ready')) ? P(V(t, 'ready')) : ''}` : ''}
        ${mentorOn ? `<h2 class="tsec">${ED(['teaching', VK('mentoringLabel')], esc(V(t, 'mentoringLabel') || 'Mentoring students'))}</h2>${mentorBlock()}` : ''}</div>`);
    }
    return shell('teaching', `<div class="wrap page"><h1>${ED(['teaching', 'heading'], esc(t.heading || 'Teaching'))}</h1>${has(t.text) ? `<p class="lede">${md(t.text)}</p>` : ''}${has(t.statement) ? `<p><a href="${esc(safeUrl(src(t.statement)))}" target="_blank" rel="noopener">${TE('teaching.statement', 'Teaching statement (PDF)')}</a></p>` : ''}
      ${coursesOn ? `<h2 class="tsec">${ED(['teaching', 'teachingLabel'], esc(t.teachingLabel || 'Courses'))}</h2>${tiles}${has(t.ready) ? `<p class="small">${md(t.ready)}</p>` : ''}` : ''}
      ${mentorOn ? `<h2 class="tsec">${ED(['teaching', 'mentoringLabel'], esc(t.mentoringLabel || 'Mentoring'))}</h2>${mentorBlock()}` : ''}</div>`);
  }
  // ---------- clinical (its own page) ----------
  function clinical() {
    const t = SITE.teaching || {};
    const thumb = c => has(c.image) ? `<img class="clim" src="${esc(src(c.image))}" alt="${esc(c.imageAlt || '')}" loading="lazy" onerror="${ER() ? `this.replaceWith(document.createTextNode('${esc(c.emoji || '')}'))` : 'this.remove()'}">` : '';
    if (ER()) {
      const rows = (t.clinical || []).map(c => `<div class="row"><div class="ebox sm" aria-hidden="${has(c.image) ? 'false' : 'true'}">${has(c.image) ? thumb(c) : esc(c.emoji || '')}</div><div><p class="when">${esc(c.when)}</p>${P(V(c, 'text'))}</div></div>`).join('');
      return shell('clinical', `<div class="wrap page"><h1>${ED(['teaching', VK('clinicalLabel')], esc(V(t, 'clinicalLabel') || 'Speech therapy'))}</h1>${P(V(t, 'clinicalIntro'))}<div class="rows">${rows}</div>${has(V(t, 'credentials')) && ON('clinical.credentials') ? P(V(t, 'credentials')) : ''}</div>`);
    }
    return shell('clinical', `<div class="wrap page narrow"><h1>${ED(['teaching', 'clinicalLabel'], esc(t.clinicalLabel || 'Clinic & Educational Research'))}</h1>${has(t.clinicalIntro) ? `<p class="lede">${md(t.clinicalIntro)}</p>` : ''}
      <ul class="clist">${(t.clinical || []).map(c => `<li><div><span class="d">${esc(c.when)}</span>${thumb(c)}</div><div class="tx">${md(c.text)}</div></li>`).join('')}</ul>
      ${has(t.earlier) ? `<p class="small">${md(t.earlier)}</p>` : ''}${has(t.credentials) && ON('clinical.credentials') ? `<p class="small muted">${md(t.credentials)}</p>` : ''}</div>`);
  }

  // ---------- publications ----------
  // Papers come from Google Scholar (updated weekly) plus papers added by hand. A note in the editor can
  // change any detail of a Scholar paper (title, authors, venue, year, link, section), hide it, or link it to a project.
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const DEFAULT_SECTIONS = [{ key: 'papers', label: 'Conference and journal papers', includes: 'conference, journal' }, { key: 'review', label: 'Under review' }, { key: 'other', label: 'Other publications' }];
  const secCats = x => [x.key, ...String(x.includes || '').split(',')].map(c => c.trim()).filter(Boolean);
  const pubSections = () => ((SITE.publications || {}).sections || []).length ? SITE.publications.sections : DEFAULT_SECTIONS;
  const guessCat = p => /under (review|revision)|submitted|in review/i.test(p.venue) ? 'review'
    : /journal|transactions|proceedings of the acm on human-computer interaction|psychobiology|psychiatry/i.test(p.venue) ? 'journal'
    : /conference|chi\b|assets|cscw|cscl|learning sciences|proceedings|symposium|workshop/i.test(p.venue) ? 'conference' : 'other';
  const cleanVenue = v => { let x = String(v || '').replace(/\s*…\s*/g, ' ').replace(/,?\s*\b(19|20)\d{2}\s*$/, '').replace(/\s+,/g, ',').trim(); if ((x.match(/\(/g) || []).length > (x.match(/\)/g) || []).length) x = x.slice(0, x.lastIndexOf('(')).trim(); return x.replace(/[,\s]+$/, ''); };
  const stop = t => /[.?!]$/.test(String(t).trim()) ? '' : '.';
  let PUBLIST = null;
  function allPubs() {
    if (PUBLIST) return PUBLIST;
    const notes = (SITE.publications && SITE.publications.notes) || [];
    const items = [...((SITE.publications && SITE.publications.manual) || []).map(x => ({ ...x, manual: true })), ...((PUBS && PUBS.items) || [])];
    const seen = new Set(), out = [];
    for (const it of items) {
      const k = norm(it.title).slice(0, 60);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      const n = notes.find(n => has(n.match) && norm(it.title).includes(norm(n.match))) || {};
      if (n.hide) continue;
      const p = { ...it };
      for (const f of ['title', 'authors', 'venue', 'year', 'url', 'category', 'image', 'imageAlt', 'rank']) if (has(n[f])) p[f] = n[f];
      p.venue = cleanVenue(p.venue);
      p.category = p.category || guessCat(p);
      p.badge = n.badge || ''; p.plain = n.plain || ''; p.project = n.project || it.project || '';
      out.push(p);
    }
    PUBLIST = out.sort((a, b) => ((parseInt(b.year) || 9999) - (parseInt(a.year) || 9999)) || ((parseInt(a.rank) || 999) - (parseInt(b.rank) || 999)));
    return PUBLIST;
  }
  const papersOf = pr => allPubs().filter(p => p.project === pr.id);
  // Authors: your name in bold; students you mentored underlined
  function authorsHtml(a) {
    const mentees = ((SITE.teaching && SITE.teaching.mentees) || []).map(m => m.pubName || m.name).filter(has);
    return String(a || '').split(/,\s*/).map(n => {
      const t = esc(n);
      if (/^(R\.? ?Lowy|Lowy,? R\.?|Rachel Lowy|R\.? Lowy)$/i.test(n.trim()) || /\bLowy\b/.test(n)) return `<b>${t}</b>`;
      return mentees.some(m => norm(m) && norm(n).includes(norm(m))) ? `<u>${t}</u>` : t;
    }).join(', ');
  }
  const cite = p => `<li>${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}${has(p.authors) ? `<span class="au">${authorsHtml(p.authors)}${stop(p.authors)}</span> ` : ''}${has(p.year) ? `${esc(p.year)}. ` : ''}<span class="tt">${p.url ? `<a href="${esc(safeUrl(p.url))}">${esc(p.title)}</a>` : esc(p.title)}${stop(p.title)}</span>${has(p.venue) ? ` <em>${esc(p.venue)}</em>${stop(p.venue)}` : ''}${SITE.publications && SITE.publications.showCitations && p.citations ? ` <span class="cites">${TE('pubs.cited', 'Cited')} ${esc(p.citations)} ${TE('pubs.times', 'times')}</span>` : ''}${ER() && has(p.plain) ? `<div class="pl">${P(p.plain)}</div>` : ''}</li>`;
  const paperLine = p => `<li>${p.url ? `<a href="${esc(safeUrl(p.url))}">${esc(p.title)}</a>` : esc(p.title)}${has(p.venue) ? ` <span class="v">· ${esc(p.venue)}${has(p.year) ? ', ' + esc(p.year) : ''}</span>` : ''}</li>`;
  function publications() {
    const list = allPubs();
    const mentees = ((SITE.teaching && SITE.teaching.mentees) || []).filter(m => has(m.pubName || m.name));
    const when = PUBS && PUBS.updated ? new Date(PUBS.updated).toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }) : '';
    const secs = pubSections(), keys = secs.flatMap(secCats);
    const sections = secs.map(x => [V(x, 'label'), list.filter(p => secCats(x).includes(p.category) || (!keys.includes(p.category) && x === secs[secs.length - 1]))]).filter(([, l]) => l.length);
    const thumbOf = p => { if (!ON('pubs.pictures')) return ''; const pr = projects().find(x => x.id === p.project); const im = has(p.image) ? p.image : pr && has(pr.image) ? pr.image : ''; return im ? `<img class="pthumb" src="${esc(src(im))}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:this.className+' none'}))">` : `<span class="pthumb none" aria-hidden="true"></span>`; };
    const tagColor = (SITE.publications || {}).tagColor || '#6a2c70';
    const projName = id => { const x = projects().find(p => p.id === id); if (!x || !ON('pubs.projectTags')) return ''; return `<a class="pj" style="--c:${esc(tagColor)}" href="${projUrl(x)}">${ER() ? TE('pubs.erProject', 'Project:') + ' ' : ''}${esc(V(x, 'short') || x.title)}</a>`; };
    const erCard = p => `<li class="erpub">${thumbOf(p).replace('pthumb', 'pthumb big')}<div>
      <p class="tl"><b>${TE('pubs.erTitle', 'Title:')}</b> ${p.url ? `<a href="${esc(safeUrl(p.url))}">${esc(p.title)}</a>` : esc(p.title)}</p>
      ${has(p.authors) ? `<p><b>${TE('pubs.erWho', 'Who wrote it:')}</b> ${authorsHtml(p.authors)}</p>` : ''}
      ${has(p.year) ? `<p><b>${TE('pubs.erYear', 'Year:')}</b> ${esc(p.year)}</p>` : ''}
      ${has(p.venue) ? `<p><b>${TE('pubs.erWhere', 'Where:')}</b> ${esc(p.venue)}</p>` : ''}
      ${has(p.plain) ? `<p><b>${TE('pubs.erAbout', 'What it is about:')}</b></p>${P(p.plain)}` : ''}
      ${p.project ? `<p>${projName(p.project)}</p>` : ''}</div></li>`;
    return shell('publications', `<div class="wrap page narrow"><div class="ptitle"><h1>${TE('pubs.title', 'Publications', 'My papers')}</h1>${has(SITE.profile.scholar) && ON('pubs.scholar') ? `<a class="scholar" href="${esc(safeUrl(SITE.profile.scholar))}">${TE('pubs.scholar', 'Google Scholar')} →</a>` : ''}</div>
      ${ER() ? P(V(SITE.publications || {}, 'intro')) : `<p class="lede">${md((SITE.publications || {}).intro || '')}${when && ON('pubs.updated') ? ` ${TE('pubs.updated', 'Last updated')} ${esc(when)}.` : ''}</p>`}
      ${sections.map(([h, l]) => ER() ? `<h2 class="cat">${esc(h)}</h2><ul class="erpubs">${l.map(erCard).join('')}</ul>` : `<h2 class="cat">${esc(h)}</h2><ol class="cv thumbs">${l.map(p => cite(p).replace('<li>', `<li>${thumbOf(p)}<div>`).replace(/<\/li>$/, `${p.project ? ' ' + projName(p.project) : ''}</div></li>`)).join('')}</ol>`).join('')}</div>`);
  }

  // ---------- Easy Read words: tap to see what a word means ----------
  const reEsc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  function applyGlossary() {
    if (!ER()) return;
    const root = document.getElementById('main');
    const words = (SITE.glossary || []).filter(g => g.on && has(g.word) && has(g.def));
    let k = 0;
    for (const g of words) {
      const forms = [g.word, ...String(g.forms || '').split(',')].map(s => s.trim()).filter(Boolean).sort((a, b) => b.length - a.length);
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])(${forms.map(reEsc).join('|')})(?=$|[^\\p{L}\\p{N}])`, 'iu');
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => {
        const el = n.parentElement;
        if (!el || el.closest('a,button,h1,.term,.def,.when,.stepno,.say small,.bar,nav,.tbar,.mbar,.pick,footer,script,style')) return NodeFilter.FILTER_REJECT;
        if (!el.closest('p,li')) return NodeFilter.FILTER_REJECT;
        return re.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT;
      } });
      const node = walker.nextNode();
      if (!node) continue;
      const m = re.exec(node.nodeValue);
      const start = m.index + m[1].length, word = m[2];
      const after = node.splitText(start);
      after.nodeValue = after.nodeValue.slice(word.length);
      const id = 'def' + (++k);
      const btn = document.createElement('button');
      btn.type = 'button'; btn.className = 'term'; btn.textContent = word;
      btn.setAttribute('aria-expanded', 'false'); btn.setAttribute('aria-controls', id);
      node.parentNode.insertBefore(btn, after);
      const block = btn.closest('p,li');
      const def = document.createElement('p');
      def.className = 'def'; def.id = id; def.hidden = true; def.innerHTML = md(g.def);
      block.after(def);
    }
  }

  // ---------- behavior ----------
  function wire() {
    document.querySelectorAll('.seg button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
    const burger = document.querySelector('.burger'), mnav = document.getElementById('mnav');
    const setMenu = o => { if (!burger) return; burger.setAttribute('aria-expanded', String(o)); mnav.hidden = !o; burger.textContent = o ? T('menu.close', 'Close') : T('menu.button', 'Menu'); };
    if (burger) {
      burger.onclick = e => { e.stopPropagation(); setMenu(burger.getAttribute('aria-expanded') !== 'true'); };
      document.addEventListener('click', e => { if (!mnav.hidden && !e.target.closest('.mnav,.burger')) setMenu(false); });
      document.addEventListener('keydown', e => { if (e.key === 'Escape' && !mnav.hidden) { setMenu(false); burger.focus(); } });
    }
    document.querySelectorAll('.mtog').forEach(b => b.onclick = () => { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(o)); document.getElementById(b.getAttribute('aria-controls')).hidden = !o; });
    const popups = [...document.querySelectorAll('.dd>button, .pick>button')];
    popups.forEach(b => b.addEventListener('click', e => { e.stopPropagation(); const o = b.getAttribute('aria-expanded') !== 'true'; popups.forEach(x => x.setAttribute('aria-expanded', 'false')); b.setAttribute('aria-expanded', String(o)); }));
    document.addEventListener('click', e => { if (!e.target.closest('.dd,.pick')) popups.forEach(x => x.setAttribute('aria-expanded', 'false')); });
    document.addEventListener('keydown', e => { if (e.key === 'Escape') popups.forEach(x => { if (x.getAttribute('aria-expanded') === 'true') { x.setAttribute('aria-expanded', 'false'); x.focus(); } }); });
    document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = T('contact.copied', 'Copied'); }
      catch (e) { const r = document.createRange(); r.selectNodeContents(b.previousElementSibling); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = 'Selected'; }
      setTimeout(() => { b.innerHTML = ER() ? TE('contact.copy', 'Copy') : ICON.copy; }, 2000);
    }));
    document.querySelectorAll('.morenews').forEach(b => b.onclick = () => { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(o)); b.closest('.npage').querySelectorAll('.more').forEach(x => x.hidden = !o); b.textContent = o ? T('news.less', 'Show less') : T('news.more', 'Show more'); });
    document.querySelectorAll('.npages button').forEach(b => b.onclick = () => { const box = b.closest('.newsbox'); box.querySelectorAll('.npage').forEach(x => x.hidden = x.dataset.p !== b.dataset.p); box.querySelectorAll('.npages button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); });
    document.querySelectorAll('.mfil button').forEach(b => b.onclick = () => { const g = b.closest('.mfil'); g.querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', String(x === b))); g.nextElementSibling.dataset.f = b.dataset.f; filterMentees(g.nextElementSibling); });
    document.querySelectorAll('.mgrid').forEach(filterMentees);
    document.querySelectorAll('button.t2h').forEach(b => b.onclick = () => { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', String(o)); document.getElementById(b.getAttribute('aria-controls')).hidden = !o; b.closest('.tile2').classList.toggle('open', o); });
    document.querySelectorAll('.peekbtn').forEach(b => b.onclick = () => { const p = document.getElementById(b.getAttribute('aria-controls')); const o = p.hidden; p.hidden = !o; b.setAttribute('aria-expanded', String(o)); });
    document.querySelectorAll('.term').forEach(b => b.onclick = () => { const d = document.getElementById(b.getAttribute('aria-controls')); const o = d.hidden; d.hidden = !o; b.setAttribute('aria-expanded', String(o)); });
    wireStory();
    if (PREVIEW) wireEdits();
  }
  // Preview only: click a heading or label to type over it. Enter or clicking away saves it in the editor; Esc cancels.
  function wireEdits() {
    if (!document.getElementById('edlCss')) document.head.appendChild(Object.assign(document.createElement('style'), { id: 'edlCss', textContent: '.edl{border-radius:3px;cursor:text;outline:1px dashed transparent;outline-offset:2px}.edl:hover{outline-color:#b4530f}.edl[contenteditable=true]{outline:2px solid #b4530f;background:#fff8f0;color:#1f2429}' }));
    document.querySelectorAll('.edl').forEach(s => {
      s.title = 'Click to rename';
      s.addEventListener('click', e => {
        e.preventDefault(); e.stopPropagation();
        if (s.isContentEditable) return;
        s.dataset.orig = s.textContent; s.contentEditable = 'true'; s.focus();
        const r = document.createRange(); r.selectNodeContents(s); const g = getSelection(); g.removeAllRanges(); g.addRange(r);
      });
      s.addEventListener('keydown', e => {
        e.stopPropagation();
        if (e.key === 'Enter') { e.preventDefault(); s.blur(); }
        if (e.key === 'Escape') { s.textContent = s.dataset.orig; s.blur(); }
      });
      s.addEventListener('blur', () => {
        if (!s.isContentEditable) return;
        s.contentEditable = 'false';
        const v = s.textContent.replace(/\s+/g, ' ').trim();
        if (v !== s.dataset.orig.trim()) window.parent.postMessage({ type: 'rl-edit', path: JSON.parse(s.dataset.edit), value: v }, location.origin);
      });
    });
  }
  function filterMentees(ul) { const f = ul.dataset.f || 'all'; ul.querySelectorAll('li').forEach(li => { li.hidden = !(f === 'all' || (f === 'co' ? li.dataset.co === '1' : f === 'lv:' + li.dataset.lv)); }); }
  let io = null;
  function wireStory() {
    if (io) { io.disconnect(); io = null; }
    const steps = [...document.querySelectorAll('.sc .step, .ers .step')];
    if (!steps.length) return;
    const figs = [...document.querySelectorAll('.fig>div')], btns = [...document.querySelectorAll('[data-go]')];
    const now = document.querySelector('.mbar .now'), names = [...document.querySelectorAll('.ht button span')].map(s => s.lastChild ? s.lastChild.textContent : '');
    const act = i => {
      steps.forEach(s => { s.classList.toggle('on', +s.dataset.i === i); s.classList.toggle('done', +s.dataset.i < i); });
      figs.forEach(f => f.classList.toggle('on', +f.dataset.i === i));
      btns.forEach(b => { const j = +b.dataset.go; b.classList.toggle('on', j === i); b.classList.toggle('done', j < i); if (j === i) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current'); });
      document.querySelectorAll('.circ i').forEach(l => l.classList.toggle('done', +l.dataset.l <= i));
      if (now) now.textContent = (btns.find(b => +b.dataset.go === i && b.getAttribute('aria-label')) || {}).ariaLabel || names[i] || '';
      document.querySelectorAll('.ht').forEach(t => { const bs = t.querySelectorAll('button'); if (!t.offsetParent || !bs[i]) return; t.querySelector('.hf').style.width = (bs[i].getBoundingClientRect().left - bs[0].getBoundingClientRect().left) + 'px'; });
    };
    act(0);
    io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) act(+e.target.dataset.i); }), { rootMargin: '-45% 0px -50% 0px' });
    steps.forEach(s => io.observe(s));
    btns.forEach(b => b.onclick = () => { const el = document.getElementById('st' + b.dataset.go); if (el) { el.scrollIntoView({ block: ER() ? 'start' : 'center', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); act(+b.dataset.go); } });
  }

  const KEY = 'rl-mode';
  function setMode(m, remember = true) {
    m = m === 'simple' ? 'simple' : 'academic';
    MODE = m;
    if (remember) { try { localStorage.setItem(KEY, m); } catch (e) {} }
    const y = window.scrollY;
    draw();
    window.scrollTo(0, y);
    const b = document.querySelector(`.seg button[data-mode="${m}"]`);
    if (b && remember) b.focus({ preventScroll: true });
  }
  function startMode() {
    const q = (params.get('mode') || '').toLowerCase();
    if (q) return ['simple', 'easy', 'easyread', 'pictures'].includes(q) ? 'simple' : 'academic';
    let m = 'academic';
    try { m = localStorage.getItem(KEY) || 'academic'; } catch (e) {}
    return m === 'academic' ? 'academic' : 'simple';
  }
  function draw() {
    applyTheme(SITE.theme);
    PUBLIST = null;
    document.documentElement.lang = 'en';
    document.body.classList.toggle('mode-simple', ER());
    const fn = { home, projects: projectsPage, project, teaching, publications, clinical }[PAGE] || home;
    app.innerHTML = fn();
    applyGlossary();
    wire();
  }
  function render(site, pubs, mode) {
    SITE = site; PUBS = pubs;
    MODE = mode ? (mode === 'simple' ? 'simple' : 'academic') : startMode();
    draw();
    if (location.hash && !PREVIEW) { const el = document.getElementById(location.hash.slice(1)); if (el) el.scrollIntoView(); }
  }

  if (PREVIEW) {
    window.addEventListener('message', e => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'rl-preview') return;
      mediaMap = e.data.media || {};
      const y = window.scrollY;
      render(e.data.site, e.data.pubs, e.data.mode || 'academic');
      window.scrollTo(0, y);
    });
    window.parent.postMessage({ type: 'rl-ready' }, location.origin);
    return;
  }
  Promise.all([
    fetch('content/site.json', { cache: 'no-cache' }).then(r => r.json()),
    fetch('data/publications.json', { cache: 'no-cache' }).then(r => r.ok ? r.json() : { items: [] }).catch(() => ({ items: [] }))
  ]).then(([site, pubs]) => render(site, pubs))
    .catch(() => { app.innerHTML = '<p class="loading">This page needs to be opened from a web address (your live site, or a local server). See the README.</p>'; });
})();
