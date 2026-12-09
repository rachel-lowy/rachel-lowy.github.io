// Renders every page from content/site.json and data/publications.json.
// Pages: <body data-page="home|portfolio|project|publications">. The editor previews by posting content into the page.
(() => {
  const PAGE = document.body.dataset.page || 'home';
  const app = document.getElementById('app');
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.has('preview');
  let mediaMap = {};

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  // Allow normal links; block script-style links.
  const safeUrl = u => {
    u = String(u || '').trim();
    return /^(javascript|data|vbscript):/i.test(u.replace(/[\s\u0000-\u001f]/g, '')) ? '#' : u;
  };
  // Light formatting: **bold**, *italic*, [text](link). Everything else is plain text.
  const md = s => esc(s)
    .replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, t, u) => `<a href="${esc(safeUrl(u.replace(/&amp;/g, '&')))}">${t}</a>`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*]+)\*/g, '$1<em>$2</em>');
  const src = p => mediaMap[p] || p;
  const has = s => s && String(s).trim() !== '';

  // Paragraph with optional plain-language twin
  const para = (text, plain, cls = '') => {
    if (!has(text) && !has(plain)) return '';
    const t = has(text) ? `<p class="tech${has(plain) ? ' has-pl' : ''} ${cls}">${md(text)}</p>` : '';
    const p = has(plain) ? `<p class="pl ${cls}">${md(plain)}</p>` : '';
    return t + p;
  };

  const ytId = u => (u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/) || [])[1];
  const vimeoId = u => (u.match(/vimeo\.com\/(?:video\/)?(\d+)/) || [])[1];
  // Image, video file, YouTube/Vimeo link, or a soft placeholder block
  function mediaEl(m, cls = 'thumb', placeholder = '', alt = false) {
    m = m || {};
    const s = String(m.src || '').trim();
    const label = esc(placeholder || m.caption || '');
    if (!s) return `<div class="${cls}${alt ? ' alt' : ''}">${label}</div>`;
    const yt = ytId(s), vm = vimeoId(s);
    if (yt) return `<div class="embed ${cls === 'thumb' ? '' : cls}"><iframe src="https://www.youtube-nocookie.com/embed/${esc(yt)}" title="${esc(m.alt || m.caption || 'Video')}" allowfullscreen loading="lazy"></iframe></div>`;
    if (vm) return `<div class="embed ${cls === 'thumb' ? '' : cls}"><iframe src="https://player.vimeo.com/video/${esc(vm)}" title="${esc(m.alt || m.caption || 'Video')}" allowfullscreen loading="lazy"></iframe></div>`;
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(s)) return `<video class="${cls}" src="${esc(src(s))}" controls preload="metadata" aria-label="${esc(m.alt || m.caption || 'Video')}"></video>`;
    return `<img class="${cls}" src="${esc(src(s))}" alt="${esc(m.alt || '')}" loading="lazy">`;
  }

  const FONT_STACK = { serif: 'Georgia,serif', sans: 'system-ui,sans-serif' };
  function applyTheme(t = {}) {
    const r = document.documentElement.style;
    const map = { bg: '--bg', paper: '--paper', ink: '--ink', soft: '--soft', line: '--line', accent: '--accent', accentTint: '--accent-tint', spark: '--spark' };
    for (const k in map) if (t[k]) r.setProperty(map[k], t[k]);
    const hf = t.headingFont || 'Source Serif 4', bf = t.bodyFont || 'Atkinson Hyperlegible';
    r.setProperty('--serif', `"${hf}",${FONT_STACK.serif}`);
    r.setProperty('--sans', `"${bf}",${FONT_STACK.sans}`);
    const fam = [...new Set([hf, bf])].map(f => 'family=' + encodeURIComponent(f).replace(/%20/g, '+') + ':ital,wght@0,400;0,600;0,700;1,400').join('&');
    let link = document.getElementById('gfonts');
    if (!link) { link = document.createElement('link'); link.id = 'gfonts'; link.rel = 'stylesheet'; document.head.appendChild(link); }
    const href = `https://fonts.googleapis.com/css2?${fam}&display=swap`;
    if (link.href !== href) link.href = href;
  }

  // ---------- shared chrome ----------
  function header(site, extra = '') {
    const p = site.profile;
    const nav = [
      ['home', 'index.html#research', 'Research'],
      ['portfolio', 'portfolio.html', 'Portfolio'],
      ['publications', 'publications.html', 'Publications'],
      ['home', 'index.html#clinic-classroom', 'Clinical &amp; teaching'],
      ['cv', p.cv, 'CV']
    ].map(([pg, href, label]) => `<a href="${esc(href)}"${pg === PAGE && pg !== 'home' ? ' aria-current="page"' : ''}>${label}</a>`).join('');
    return `<header class="hero"><div class="wrap top"><a class="brand" href="index.html">${esc(p.name)}</a><nav aria-label="Main">${nav}</nav></div>${extra}</header>`;
  }
  const footer = site => `<footer><div class="wrap">${md(site.footer || '')}</div></footer>`;
  const toggle = label => `<button class="plain-toggle" type="button" aria-pressed="false"><span class="sw" aria-hidden="true"></span>${esc(label)}</button>`;

  // ---------- publications ----------
  const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  function allPubs(site, pubs) {
    const notes = (site.publications && site.publications.notes) || [];
    const items = [...((site.publications && site.publications.manual) || []).map(x => ({ ...x, manual: true })), ...((pubs && pubs.items) || [])];
    const seen = new Set();
    const out = [];
    for (const it of items) {
      const k = norm(it.title).slice(0, 60);
      if (!k || seen.has(k)) continue;
      seen.add(k);
      const n = notes.find(n => has(n.match) && norm(it.title).includes(norm(n.match))) || {};
      if (n.hide) continue;
      out.push({ ...it, badge: n.badge || '', plain: n.plain || '', featured: !!n.featured });
    }
    out.sort((a, b) => (parseInt(b.year) || 0) - (parseInt(a.year) || 0));
    return out;
  }
  const boldMe = a => esc(a).replace(/(R\.? ?Lowy|Lowy,? R\.?|Rachel Lowy)/g, '<b>$1</b>');
  const pubLi = p => `<li>${p.badge ? `<span class="badge">${esc(p.badge)}</span><br>` : ''}<span class="t">${p.url ? `<a href="${esc(safeUrl(p.url))}" style="color:inherit">${esc(p.title)}</a>` : esc(p.title)}</span><br><span class="a">${boldMe(p.authors)}</span>${p.venue ? ` · <em>${esc(p.venue)}</em>` : ''}${p.year && !String(p.venue || '').includes(p.year) ? ` · ${esc(p.year)}` : ''}${has(p.plain) ? `<p class="pl" style="margin-top:8px">${md(p.plain)}</p>` : ''}</li>`;

  // ---------- pages ----------
  function home(site, pubs) {
    const p = site.profile, mk = site.market, hl = site.highlight, t = site.teaching;
    const portrait = has(p.headshot) ? `<img class="portrait" src="${esc(src(p.headshot))}" alt="${esc(p.headshotAlt)}">` : `<div class="portrait" role="img" aria-label="Headshot placeholder">Headshot</div>`;
    const intro = `<div class="wrap intro">
      <div class="bio">
        <h1>${esc(p.greeting)}</h1>
        <p class="sub">${md(p.subtitle)}</p>
        ${has(p.tagline) ? `<p class="lead">${md(p.tagline)}</p>` : ''}
        ${para(site.intro.text, site.intro.plain)}
        ${has(site.intro.more) ? `<p>${md(site.intro.more)}</p>` : ''}
        ${toggle('Read this site in plain language')}
        ${mk && mk.show ? `<div class="market"><h2>${esc(mk.title)}</h2>${has(mk.lead) ? `<p>${md(mk.lead)}</p>` : ''}<ul>${(mk.items || []).map(i => `<li>${md(i)}</li>`).join('')}</ul><p><a href="${esc(p.cv)}">CV</a> · <a href="#clinic-classroom">Teaching</a> · <a href="mailto:${esc(p.email)}">Email me</a></p></div>` : ''}
      </div>
      <div class="sid">${portrait}<ul class="links">
        ${has(p.email) ? `<li><a href="mailto:${esc(p.email)}">Email</a></li>` : ''}
        ${has(p.scholar) ? `<li><a href="${esc(safeUrl(p.scholar))}">Google Scholar</a></li>` : ''}
        ${has(p.linkedin) ? `<li><a href="${esc(safeUrl(p.linkedin))}">LinkedIn</a></li>` : ''}
        ${has(p.cv) ? `<li><a href="${esc(p.cv)}">CV</a></li>` : ''}</ul></div>
      ${(site.news || []).length ? `<div class="snews"><h2>Latest news</h2><ul class="rows">${site.news.map(n => `<li><span class="d">${esc(n.date)}</span><span>${md(n.text)}</span></li>`).join('')}</ul></div>` : ''}
    </div>`;

    const research = `<section id="research"><div class="wrap">
      <div class="sechead"><h2>Research</h2><a href="portfolio.html">Portfolio with photos and process →</a></div>
      ${hl && hl.show ? `<div class="result"><div class="num">${esc(hl.number)}</div><div>${para(hl.text, hl.plain)}</div></div>` : ''}
      <ul class="entries">${(site.research || []).map((r, i) => `<li class="entry">${mediaEl({ src: r.image || r.video, alt: r.imageAlt }, 'thumb', r.placeholder, i % 2)}<div>
        ${has(r.badge) ? `<span class="badge">${esc(r.badge)}</span>` : ''}
        <h3>${esc(r.title)}</h3>
        ${has(r.authors) ? `<div class="au">${boldMe(r.authors)}</div>` : ''}
        ${has(r.venue) ? `<div class="ven">${esc(r.venue)}</div>` : ''}
        ${para(r.text, r.plain)}
        ${(r.links || []).length ? `<div class="chips">${r.links.map(l => `<a class="chip" href="${esc(safeUrl(l.url))}">${esc(l.label)}</a>`).join('')}</div>` : ''}
      </div></li>`).join('')}</ul>
      ${(site.next || []).length ? `<h3 style="margin:40px 0 4px;font-size:22px">Where I'm going next</h3><div class="next">${site.next.map(n => `<div><h3>${esc(n.title)}</h3>${para(n.text, n.plain)}</div>`).join('')}</div>` : ''}
    </div></section>`;

    const list = allPubs(site, pubs);
    const featured = [...list.filter(x => x.featured), ...list.filter(x => !x.featured)].slice(0, site.publications.homeCount || 5);
    const pubsSec = `<section class="paper" id="publications"><div class="wrap narrow">
      <div class="sechead"><h2>Selected publications</h2><a href="publications.html">All publications →</a></div>
      <ul class="pubs">${featured.map(pubLi).join('')}</ul>
    </div></section>`;

    const teach = `<section id="clinic-classroom"><div class="wrap">
      <h2>${esc(t.heading)}</h2>
      ${para(t.text, t.plain, 'story')}
      <div class="two">
        <div><h3>Teaching</h3><ul class="rows">${(t.courses || []).map(c => `<li><span class="d">${esc(c.when)}</span><span>${md(c.text)}</span></li>`).join('')}</ul>
          ${has(t.ready) ? `<p class="small" style="margin-top:16px">${md(t.ready)}</p>` : ''}
          ${has(t.mentoring) ? `<p class="small muted">${md(t.mentoring)}</p>` : ''}</div>
        <div><h3>Clinical work</h3><ul class="rows">${(t.clinical || []).map(c => `<li><span class="d">${esc(c.when)}</span><span>${md(c.text)}</span></li>`).join('')}</ul>
          ${has(t.earlier) ? `<p class="small" style="margin-top:16px">${md(t.earlier)}</p>` : ''}
          ${has(t.credentials) ? `<p class="small muted">${md(t.credentials)}</p>` : ''}</div>
      </div>
    </div></section>`;

    return header(site, intro) + '<main>' + research + pubsSec + teach + '</main>' + footer(site);
  }

  function portfolio(site) {
    const pf = site.portfolio;
    const head = `<div class="wrap phead"><h1>Portfolio</h1>${para(pf.intro, pf.plain)}${toggle('Read in plain language')}</div>`;
    const projects = (pf.projects || []).map(pr => `<article class="proj" id="${esc(pr.id)}">
      <div class="yr">${esc(pr.years)}</div><h2>${esc(pr.title)}</h2>
      ${(pr.media || []).length ? `<div class="strip">${pr.media.slice(0, 3).map((m, i) => mediaEl(m, 'thumb', m.caption, i === 1)).join('')}</div>` : ''}
      <div class="cols"><div>${para(pr.text, pr.plain)}${pr.story ? `<p><a href="project.html?id=${encodeURIComponent(pr.id)}">Read the full project story →</a></p>` : ''}</div>
      <div class="side">${has(pr.role) ? `<strong>My role</strong>${esc(pr.role)}` : ''}${has(pr.partners) ? `<strong>Designed with</strong>${esc(pr.partners)}` : ''}${has(pr.methods) ? `<strong>Methods</strong>${esc(pr.methods)}` : ''}</div></div>
    </article>`).join('');
    return header(site, head) + `<main class="wrap">${projects}</main>` + footer(site);
  }

  function project(site) {
    const id = params.get('id');
    const pr = (site.portfolio.projects || []).find(p => p.id === id && p.story) || (site.portfolio.projects || []).find(p => p.story);
    if (!pr) return header(site) + `<main class="wrap"><p class="loading">That project story isn't written yet. <a href="portfolio.html">Back to portfolio</a></p></main>` + footer(site);
    const st = pr.story;
    document.title = `${pr.title.split(':')[0]} · ${site.profile.name}`;
    const head = `<div class="wrap phead"><a href="portfolio.html" style="color:var(--ink)">← Portfolio</a><h1 style="margin-top:10px;max-width:18em">${esc(pr.title)}</h1>${para(st.summary, st.summaryPlain)}${toggle('Read in plain language')}</div>`;
    const body = `<main class="wrap narrow storybody">
      <figure>${mediaEl(st.hero, 'thumb big', st.hero && st.hero.caption)}</figure>
      ${(st.sections || []).map((s, i) => {
        const hasMedia = s.media && (has(s.media.src) || has(s.media.caption));
        return `<h2>${esc(s.heading)}</h2><div class="stage${hasMedia ? '' : ' nomedia'}">${hasMedia ? `<figure>${mediaEl(s.media, 'thumb', s.media.caption, i % 2)}</figure>` : ''}<div>${para(s.text, s.plain)}</div></div>`;
      }).join('')}
    </main>`;
    return header(site, head) + body + footer(site);
  }

  function publications(site, pubs) {
    const list = allPubs(site, pubs);
    const byYear = {};
    for (const p of list) (byYear[p.year || 'Other'] ||= []).push(p);
    const years = Object.keys(byYear).sort((a, b) => (parseInt(b) || 0) - (parseInt(a) || 0));
    const when = pubs && pubs.updated ? new Date(pubs.updated).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
    const head = `<div class="wrap phead"><h1>Publications</h1><p>${md(site.publications.intro || '')}${when ? ` Last updated ${esc(when)}.` : ''}</p><p><a href="${esc(safeUrl(site.profile.scholar))}">Google Scholar profile →</a></p>${toggle('Read in plain language')}</div>`;
    const body = `<main class="wrap narrow" style="padding-top:24px;padding-bottom:64px">${years.map(y => `<h2 class="year">${esc(y)}</h2><ul class="pubs">${byYear[y].map(pubLi).join('')}</ul>`).join('')}</main>`;
    return header(site, head) + body + footer(site);
  }

  // ---------- plain-language toggle ----------
  function wirePlain() {
    const KEY = 'rl-plain';
    const set = on => {
      document.body.classList.toggle('plain', on);
      document.querySelectorAll('.plain-toggle').forEach(b => b.setAttribute('aria-pressed', String(on)));
      try { localStorage.setItem(KEY, on ? '1' : '0'); } catch (e) {}
    };
    let start = false;
    try { start = localStorage.getItem(KEY) === '1'; } catch (e) {}
    set(start);
    document.querySelectorAll('.plain-toggle').forEach(b => b.addEventListener('click', () => set(!document.body.classList.contains('plain'))));
  }

  function render(site, pubs) {
    applyTheme(site.theme);
    const fn = { home, portfolio, project, publications }[PAGE] || home;
    app.innerHTML = fn(site, pubs);
    wirePlain();
    if (location.hash && !PREVIEW) { const el = document.getElementById(location.hash.slice(1)); if (el) el.scrollIntoView(); }
  }

  if (PREVIEW) {
    // The editor sends content in; nothing is fetched.
    let lastScroll = 0;
    window.addEventListener('message', e => {
      if (e.origin !== location.origin || !e.data || e.data.type !== 'rl-preview') return;
      mediaMap = e.data.media || {};
      lastScroll = window.scrollY;
      render(e.data.site, e.data.pubs);
      if ('plain' in e.data) {
        document.body.classList.toggle('plain', !!e.data.plain);
        document.querySelectorAll('.plain-toggle').forEach(b => b.setAttribute('aria-pressed', String(!!e.data.plain)));
      }
      window.scrollTo(0, lastScroll);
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
