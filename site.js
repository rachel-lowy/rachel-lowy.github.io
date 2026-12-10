// Renders every page from content/site.json and data/publications.json.
// Pages: <body data-page="home|portfolio|project|publications">.
// Three reading modes: Academic (default), Simple and Pictures. Any text can have a Simple and a Pictures version;
// when a version is empty the site falls back (Pictures → Simple → Academic).
// The editor previews by posting content into the page (?preview).
(() => {
  const PAGE = document.body.dataset.page || 'home';
  const app = document.getElementById('app');
  const params = new URLSearchParams(location.search);
  const PREVIEW = params.has('preview');
  let mediaMap = {};
  let MODE = 'academic';
  let SITE = null, PUBS = null;

  // ---------- helpers ----------
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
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
  const has = s => s !== undefined && s !== null && String(s).trim() !== '';

  // Versions: "text" → "plain" (Simple) and "pic" (Pictures). "summary" → "summaryPlain"/"summaryPic". Others → key+"Simple"/key+"Pic".
  const ALIAS = { text: ['plain', 'pic'], summary: ['summaryPlain', 'summaryPic'] };
  const simpleKey = k => (ALIAS[k] || [k + 'Simple'])[0];
  const picKey = k => (ALIAS[k] || [null, k + 'Pic'])[1];
  function V(o, k) {
    if (!o) return '';
    if (MODE === 'pictures' && has(o[picKey(k)])) return o[picKey(k)];
    if (MODE !== 'academic' && has(o[simpleKey(k)])) return o[simpleKey(k)];
    return o[k] ?? '';
  }

  // Small line icons
  const ICON = {
    mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>',
    cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c2.5 2 9.5 2 12 0v-5"/>',
    work: '<rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M3 13h18"/>',
    download: '<path d="M12 4v12M6 11l6 6 6-6M5 20h14"/>',
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 19V5"/>',
    chat: '<path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12z"/>',
    image: '<rect x="3" y="4" width="18" height="16" rx="2"/><circle cx="9" cy="10" r="2"/><path d="m21 16-5-5-9 9"/>',
    menu: '<path d="M4 7h16M4 12h16M4 17h16"/>'
  };
  const icon = n => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
  const LOGO = '<svg class="mark" viewBox="0 0 24 24" aria-hidden="true"><rect x="0" y="0" width="8" height="4" rx="1.1" fill="#9aa3ab"/><rect x="9" y="0" width="15" height="4" rx="1.1" fill="#2f6b3a"/><rect x="0" y="5" width="12" height="4" rx="1.1" fill="#1f6f8b"/><rect x="13" y="5" width="4" height="9" rx="1.1" fill="#4a90c8"/><rect x="18" y="5" width="6" height="14" rx="1.1" fill="#6a2c70"/><rect x="0" y="10" width="12" height="4" rx="1.1" fill="#2f6b3a"/><rect x="0" y="15" width="4" height="9" rx="1.1" fill="#6a2c70"/><rect x="5" y="15" width="12" height="4" rx="1.1" fill="#1f6f8b"/><rect x="5" y="20" width="8" height="4" rx="1.1" fill="#9aa3ab"/><rect x="14" y="20" width="10" height="4" rx="1.1" fill="#4a90c8"/></svg>';

  // Each part of the work has one color: the square in the menu and the short bar under its section title.
  const SECTIONS = {
    research: { label: 'Research', href: 'index.html#research' },
    portfolio: { label: 'Portfolio', href: 'portfolio.html' },
    publications: { label: 'Publications', href: 'publications.html' },
    clinic: { label: 'Clinical &amp; teaching', href: 'index.html#clinic-classroom' }
  };
  const col = k => `--c:var(--c-${k})`;
  // Emoji shown before headings in Simple and Pictures modes
  const emo = key => {
    const e = SITE && SITE.emoji && SITE.emoji[key];
    return MODE !== 'academic' && has(e) ? `<span class="emo" aria-hidden="true">${esc(e)}</span>` : '';
  };
  const heading = (key, fallback) => V(SITE.headings || {}, key) || fallback;

  const ytId = u => (u.match(/(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/)|youtu\.be\/)([\w-]{6,})/) || [])[1];
  const vimeoId = u => (u.match(/vimeo\.com\/(?:video\/)?(\d+)/) || [])[1];
  // Image, video file, YouTube/Vimeo link, or a soft placeholder block
  function mediaEl(m, cls = 'thumb', placeholder = '') {
    m = m || {};
    const s = String(m.src || '').trim();
    if (!s) return `<div class="${cls} ph"><span>${esc(placeholder || m.caption || '')}</span></div>`;
    const yt = ytId(s), vm = vimeoId(s);
    if (yt) return `<div class="${cls} embed"><iframe src="https://www.youtube-nocookie.com/embed/${esc(yt)}" title="${esc(m.alt || m.caption || 'Video')}" allowfullscreen loading="lazy"></iframe></div>`;
    if (vm) return `<div class="${cls} embed"><iframe src="https://player.vimeo.com/video/${esc(vm)}" title="${esc(m.alt || m.caption || 'Video')}" allowfullscreen loading="lazy"></iframe></div>`;
    if (/\.(mp4|webm|mov|m4v)(\?|$)/i.test(s)) return `<video class="${cls}" src="${esc(src(s))}" controls preload="metadata" aria-label="${esc(m.alt || m.caption || 'Video')}"></video>`;
    return `<img class="${cls}" src="${esc(src(s))}" alt="${esc(m.alt || '')}" loading="lazy">`;
  }

  const FALLBACK = { head: 'system-ui,sans-serif', quote: 'Georgia,serif' };
  function applyTheme(t = {}) {
    const r = document.documentElement.style;
    const map = { ink: '--ink', soft: '--soft', line: '--line', panel: '--panel', link: '--link', warm: '--warm' };
    for (const k in map) if (has(t[k])) r.setProperty(map[k], t[k]);
    for (const k of Object.keys(SECTIONS)) if (t.sections && t.sections[k]) r.setProperty(`--c-${k}`, t.sections[k]);
    const hf = t.headingFont || 'Open Sans', bf = t.bodyFont || 'Open Sans', qf = t.quoteFont || 'EB Garamond';
    r.setProperty('--head', `"${hf}",${FALLBACK.head}`);
    r.setProperty('--body', `"${bf}",${FALLBACK.head}`);
    r.setProperty('--quote', `"${qf}",${FALLBACK.quote}`);
    const fam = [...new Set([hf, bf])].map(f => 'family=' + encodeURIComponent(f).replace(/%20/g, '+') + ':ital,wght@0,300;0,400;0,600;0,700;1,400').concat('family=' + encodeURIComponent(qf).replace(/%20/g, '+') + ':ital@0;1').join('&');
    let link = document.getElementById('gfonts');
    if (!link) { link = document.createElement('link'); link.id = 'gfonts'; link.rel = 'stylesheet'; document.head.appendChild(link); }
    const href = `https://fonts.googleapis.com/css2?${fam}&display=swap`;
    if (link.href !== href) link.href = href;
  }

  // ---------- shared chrome ----------
  const MODES = [['academic', 'Academic', 'book'], ['simple', 'Simple', 'chat'], ['pictures', 'Pictures', 'image']];
  function header(site, current) {
    const p = site.profile;
    const nav = Object.entries(SECTIONS).map(([k, s]) => `<a href="${s.href}" style="${col(k)}"${k === current ? ' aria-current="page"' : ''}>${s.label}</a>`).join('');
    const rs = `<div class="rs" role="group" aria-label="How to read this site">${MODES.map(([k, l, i]) => `<button type="button" data-mode="${k}" aria-pressed="${k === MODE}">${icon(i)}${l}</button>`).join('')}</div>`;
    return `<a class="skip" href="#main">Skip to content</a><header class="bar"><div class="wrap">
      <a class="brand" href="index.html">${LOGO}<span>${esc(p.name)}</span></a>
      ${rs}
      <button type="button" class="menu" aria-expanded="false" aria-controls="nav">${icon('menu')}Menu</button>
      <nav class="nav" id="nav" aria-label="Main">${nav}</nav>
    </div></header>`;
  }
  const footer = site => `<footer><div class="wrap">${md(V(site, 'footer'))}</div></footer>`;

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
  const pubLi = p => `<li>${p.badge ? `<span class="badge">${esc(p.badge)}</span>` : ''}<span class="t">${p.url ? `<a href="${esc(safeUrl(p.url))}">${esc(p.title)}</a>` : esc(p.title)}</span><span class="a">${boldMe(p.authors)}${p.venue ? ` · <em>${esc(p.venue)}</em>` : ''}${p.year && !String(p.venue || '').includes(p.year) ? ` · ${esc(p.year)}` : ''}</span>${MODE !== 'academic' && has(p.plain) ? `<p class="pl">${md(p.plain)}</p>` : ''}</li>`;

  // ---------- home pieces ----------
  const LINK_KINDS = { cv: 'CV', teaching: 'Teaching', research: 'Research', portfolio: 'Portfolio', publications: 'Publications', custom: '' };
  function linkUrl(site, l) {
    switch (l.kind) {
      case 'cv': return site.profile.cv;
      case 'teaching': return 'index.html#clinic-classroom';
      case 'research': return 'index.html#research';
      case 'portfolio': return 'portfolio.html';
      case 'publications': return 'publications.html';
      default: return l.url;
    }
  }
  function marketBox(site) {
    const mk = site.market;
    if (!mk || !mk.show) return '';
    const links = (mk.links || []).filter(l => has(V(l, 'label') || LINK_KINDS[l.kind]) && has(linkUrl(site, l)))
      .map(l => `<a href="${esc(safeUrl(linkUrl(site, l)))}">${esc(V(l, 'label') || LINK_KINDS[l.kind])} →</a>`).join('');
    const title = V(mk, 'title'), text = V(mk, 'text');
    return `<div class="market place-${esc(mk.place || 'beside')}">
      ${has(title) ? `<p class="mk-h">${has(mk.emoji) ? `<span class="mk-e" aria-hidden="true">${esc(mk.emoji)}</span>` : ''}<span>${md(title)}</span></p>` : ''}
      ${has(text) ? `<p class="mk-t">${md(text)}</p>` : ''}
      ${links ? `<div class="mk-l">${links}</div>` : ''}
    </div>`;
  }
  function newsBlock(site) {
    const list = site.news || [];
    if (!list.length) return '';
    const cards = list.map((n, i) => {
      const hasImg = has(n.image);
      const pic = hasImg ? mediaEl({ src: n.image, alt: n.imageAlt }, 'nimg') : (MODE === 'pictures' ? `<div class="nimg ph emo-ph" aria-hidden="true">${esc(n.emoji || (site.emoji && site.emoji.news) || '🗞️')}</div>` : '');
      return `<li class="ncard${hasImg || MODE === 'pictures' ? ' withpic' : ''}${i === 0 ? ' newest' : ''}" data-i="${i}">${pic}<div class="nt"><b>${esc(n.date)}</b><span>${md(V(n, 'text'))}</span></div></li>`;
    }).join('');
    const pager = list.length > 3 ? `<span class="npager"><span class="ncount" aria-live="polite"></span><button type="button" class="nprev" aria-label="Previous news">‹</button><button type="button" class="nnext" aria-label="More news">›</button></span>` : '';
    const all = list.length > 3 ? `<button type="button" class="nall" aria-expanded="false">All news →</button>` : '';
    return `<section class="news" aria-labelledby="news-h"><div class="wrap"><div class="ntop"><h2 id="news-h">${emo('news')}${esc(heading('news', 'News'))}</h2><span class="nctl">${all}${pager}</span></div><ul class="nlist">${cards}</ul></div></section>`;
  }
  function voicesBox(r, label) {
    const v = (r.voices || []).filter(s => has(s.text) || has(s.src));
    if (!v.length) return '';
    const slides = v.map((s, i) => `<div class="slide${i === 0 ? ' on' : ''}" ${i ? 'aria-hidden="true"' : ''}>${s.kind === 'photo' || (has(s.src) && !has(s.text))
      ? `${mediaEl(s, 'vimg', s.caption)}${has(V(s, 'caption')) ? `<span class="vcap">${esc(V(s, 'caption'))}</span>` : ''}`
      : `<q>${esc(V(s, 'text'))}</q>${has(s.who) ? `<em>– ${esc(s.who)}</em>` : ''}`}</div>`).join('');
    const ctl = v.length > 1 ? `<div class="vctl"><button type="button" class="vprev" aria-label="Previous">‹</button><span class="dots">${v.map((_, i) => `<i class="${i === 0 ? 'on' : ''}"></i>`).join('')}</span><button type="button" class="vnext" aria-label="Next">›</button></div>` : '';
    return `<div class="voices" role="group" aria-roledescription="carousel" aria-label="${esc(label || 'Voices')}"><div class="stage">${slides}</div>${ctl}<small class="vlab"><span class="vn">1</span> of ${v.length}${has(label) ? ` · ${esc(label)}` : ''}</small></div>`;
  }
  function gallery(r) {
    const g = (r.gallery || []).filter(x => has(x.src) || has(x.caption)).slice(0, 3);
    return g.length ? g : [{ src: '', caption: r.placeholder || '' }];
  }
  function researchEntry(r) {
    const g = gallery(r);
    const vb = voicesBox(r, V(r, 'voicesLabel'));
    if (MODE === 'pictures') {
      return `<article class="pentry"><h3>${esc(V(r, 'title'))}</h3><div class="pgal${vb ? ' withv' : ''}">${g.map(x => `<figure>${mediaEl(x, 'gimg', has(V(x, 'caption')) ? ' ' : x.caption)}${has(V(x, 'caption')) ? `<figcaption>${esc(V(x, 'caption'))}</figcaption>` : ''}</figure>`).join('')}${vb}</div></article>`;
    }
    const thumb = mediaEl(g[0], 'thumb', r.placeholder);
    let body;
    if (MODE === 'simple') {
      const rows = [['who', 'Who'], ['what', 'What'], ['learned', 'We learned']].filter(([k]) => has(r[k]));
      body = `<h3>${esc(V(r, 'title'))}</h3>${rows.length ? `<dl class="wwl">${rows.map(([k, l]) => `<dt>${l}</dt><dd>${md(r[k])}</dd>`).join('')}</dl>` : `<p>${md(V(r, 'text'))}</p>`}`;
    } else {
      body = `${has(r.badge) ? `<span class="badge">${esc(r.badge)}</span>` : ''}<h3>${esc(r.title)}</h3>${has(r.authors) ? `<div class="au">${boldMe(r.authors)}</div>` : ''}${has(r.venue) ? `<div class="ven">${esc(r.venue)}</div>` : ''}<p>${md(r.text)}</p>`;
    }
    const chips = (r.links || []).length ? `<div class="chips">${r.links.map(l => `<a class="chip" href="${esc(safeUrl(l.url))}">${esc(V(l, 'label'))}</a>`).join('')}</div>` : '';
    return `<article class="entry${vb ? '' : ' novoices'}">${thumb}<div class="etext">${body}${chips}</div>${vb}</article>`;
  }

  // ---------- pages ----------
  function home(site, pubs) {
    const p = site.profile, mk = site.market || {}, hl = site.highlight, t = site.teaching, intro = site.intro || {};
    const portrait = has(p.headshot) ? `<img class="portrait" src="${esc(src(p.headshot))}" alt="${esc(p.headshotAlt)}">` : `<div class="portrait ph"><span>Headshot</span></div>`;
    const links = [
      has(p.email) && `<li class="em"><a href="mailto:${esc(p.email)}">${icon('mail')}<span>${esc(p.email)}</span></a><button type="button" class="copy" data-copy="${esc(p.email)}" aria-label="Copy email address">Copy</button></li>`,
      has(p.scholar) && `<li><a href="${esc(safeUrl(p.scholar))}">${icon('cap')}Google Scholar</a></li>`,
      has(p.linkedin) && `<li><a href="${esc(safeUrl(p.linkedin))}">${icon('work')}LinkedIn</a></li>`
    ].filter(Boolean).join('');
    const cv = has(p.cv) && p.cvButton !== false ? `<a class="cvbtn" href="${esc(safeUrl(p.cv))}">${icon('download')}${esc(V(p, 'cvLabel') || 'Download CV')} <small>(PDF)</small></a>` : '';
    const box = marketBox(site);
    const under = (mk.place || 'beside') === 'under';

    let story = '';
    if (MODE === 'academic') {
      story = `<div class="bio"><p>${md(intro.text)}</p>${has(intro.more) ? `<p>${md(intro.more)}</p>` : ''}</div>`;
    } else if (MODE === 'simple') {
      const pts = (intro.points || []).filter(x => has(x.text));
      story = pts.length ? `<ul class="points">${pts.map(x => `<li><span class="pe" aria-hidden="true">${esc(x.emoji || '•')}</span><span>${md(x.text)}</span></li>`).join('')}</ul>` : `<div class="bio"><p>${md(V(intro, 'text'))}</p></div>`;
    } else {
      const tiles = (intro.tiles || []).filter(x => has(x.label));
      story = tiles.length ? `<ul class="tiles">${tiles.map(x => `<li>${has(x.image) ? mediaEl({ src: x.image, alt: x.imageAlt }, 'timg') : `<span class="timg emo-ph" aria-hidden="true">${esc(x.emoji || '⭐')}</span>`}<span class="tl">${esc(x.label)}</span></li>`).join('')}</ul>` : `<div class="bio"><p>${md(V(intro, 'text'))}</p></div>`;
    }

    const hero = `<div class="wrap hero">
      <div class="side">${portrait}${under ? box : ''}<ul class="links">${links}</ul>${cv}</div>
      <div class="main-col">
        <h1>${esc(p.name)}</h1>
        ${has(V(p, 'tagline')) ? `<p class="tagline">${md(V(p, 'tagline'))}</p>` : ''}
        ${under ? '' : box}
        ${story}
      </div>
    </div>`;

    const research = `<section id="research" class="sec" style="${col('research')}"><div class="wrap">
      <div class="sechead"><h2>${emo('research')}${esc(heading('research', 'Research'))}</h2><a href="portfolio.html">${esc(heading('researchLink', 'Portfolio with photos and process'))} →</a></div>
      ${hl && hl.show ? `<div class="result"><div class="num">${esc(hl.number)}</div><p>${md(V(hl, 'text'))}</p></div>` : ''}
      <div class="entries">${(site.research || []).map(researchEntry).join('')}</div>
      ${(site.next || []).length ? `<h3 class="nexth">${emo('next')}${esc(heading('next', "Where I'm going next"))}</h3><div class="next">${site.next.map(n => `<div class="ncard2"><h4>${esc(V(n, 'title'))}</h4><p>${md(V(n, 'text'))}</p></div>`).join('')}</div>` : ''}
    </div></section>`;

    const list = allPubs(site, pubs);
    const featured = [...list.filter(x => x.featured), ...list.filter(x => !x.featured)].slice(0, (site.publications && site.publications.homeCount) || 5);
    const pubsSec = `<section class="sec" id="publications" style="${col('publications')}"><div class="wrap narrow">
      <div class="sechead"><h2>${emo('publications')}${esc(heading('publications', 'Selected publications'))}</h2><a href="publications.html">All publications →</a></div>
      <ul class="pubs">${featured.map(pubLi).join('')}</ul>
    </div></section>`;

    const rows = arr => `<ul class="rows">${(arr || []).map(c => `<li><span class="d">${esc(c.when)}</span><span>${md(V(c, 'text'))}</span></li>`).join('')}</ul>`;
    const teach = `<section id="clinic-classroom" class="sec" style="${col('clinic')}"><div class="wrap">
      <div class="sechead"><h2>${emo('clinic')}${esc(V(t, 'heading'))}</h2></div>
      <p class="lead">${md(V(t, 'text'))}</p>
      <div class="two">
        <div><h3>Teaching</h3>${rows(t.courses)}
          ${has(t.ready) ? `<p class="small">${md(V(t, 'ready'))}</p>` : ''}
          ${has(t.mentoring) ? `<p class="small muted">${md(V(t, 'mentoring'))}</p>` : ''}</div>
        <div><h3>Clinical work</h3>${rows(t.clinical)}
          ${has(t.earlier) ? `<p class="small">${md(V(t, 'earlier'))}</p>` : ''}
          ${has(t.credentials) ? `<p class="small muted">${md(t.credentials)}</p>` : ''}</div>
      </div>
    </div></section>`;

    return header(site, '') + `<main id="main">` + hero + newsBlock(site) + research + pubsSec + teach + '</main>' + footer(site);
  }

  function portfolio(site) {
    const pf = site.portfolio;
    const head = `<div class="phead sec" style="${col('portfolio')}"><div class="wrap"><div class="sechead"><h1>${emo('portfolio')}${esc(V(pf, 'title') || 'Portfolio')}</h1></div><p class="lead">${md(V(pf, 'intro'))}</p></div></div>`;
    const projects = (pf.projects || []).map(pr => {
      const media = (pr.media || []).slice(0, 3);
      const strip = media.length ? `<div class="strip${MODE === 'pictures' ? ' big' : ''}">${media.map(m => `<figure>${mediaEl(m, 'simg', MODE === 'pictures' && has(V(m, 'caption')) ? ' ' : m.caption)}${MODE === 'pictures' && has(V(m, 'caption')) ? `<figcaption>${esc(V(m, 'caption'))}</figcaption>` : ''}</figure>`).join('')}</div>` : '';
      const side = MODE === 'pictures' ? '' : `<div class="pside">${has(pr.role) ? `<strong>My role</strong>${esc(pr.role)}` : ''}${has(pr.partners) ? `<strong>Designed with</strong>${esc(pr.partners)}` : ''}${has(pr.methods) ? `<strong>Methods</strong>${esc(pr.methods)}` : ''}</div>`;
      return `<article class="proj" id="${esc(pr.id)}">
      <div class="yr">${esc(pr.years)}</div><h2>${esc(V(pr, 'title'))}</h2>
      ${strip}
      <div class="cols${MODE === 'pictures' ? ' one' : ''}"><div><p>${md(V(pr, 'text'))}</p>${pr.story ? `<p><a href="project.html?id=${encodeURIComponent(pr.id)}">Read the full project story →</a></p>` : ''}</div>${side}</div>
    </article>`;
    }).join('');
    return header(site, 'portfolio') + `<main id="main">${head}<div class="wrap">${projects}</div></main>` + footer(site);
  }

  function project(site) {
    const id = params.get('id');
    const pr = (site.portfolio.projects || []).find(p => p.id === id && p.story) || (site.portfolio.projects || []).find(p => p.story);
    if (!pr) return header(site, 'portfolio') + `<main id="main" class="wrap"><p class="loading">That project story isn't written yet. <a href="portfolio.html">Back to portfolio</a></p></main>` + footer(site);
    const st = pr.story;
    document.title = `${pr.title.split(':')[0]} · ${site.profile.name}`;
    const head = `<div class="wrap narrow phead"><a href="portfolio.html">← Portfolio</a><h1>${esc(V(pr, 'title'))}</h1><p class="lead">${md(V(st, 'summary'))}</p></div>`;
    const body = `<div class="wrap narrow storybody" style="${col('portfolio')}">
      <figure class="hero-fig">${mediaEl(st.hero, 'simg big', st.hero && st.hero.caption)}</figure>
      ${(st.sections || []).filter(s => MODE === 'academic' || has(V(s, 'text'))).map(s => {
        const hasMedia = s.media && (has(s.media.src) || has(s.media.caption));
        return `<div class="sechead"><h2>${esc(V(s, 'heading'))}</h2></div><div class="stage2${hasMedia ? '' : ' nomedia'}">${hasMedia ? `<figure>${mediaEl(s.media, 'simg', s.media.caption)}</figure>` : ''}<div><p>${md(V(s, 'text'))}</p></div></div>`;
      }).join('')}
    </div>`;
    return header(site, 'portfolio') + `<main id="main">${head}${body}</main>` + footer(site);
  }

  function publications(site, pubs) {
    const list = allPubs(site, pubs);
    const byYear = {};
    for (const p of list) (byYear[p.year || 'Other'] ||= []).push(p);
    const years = Object.keys(byYear).sort((a, b) => (parseInt(b) || 0) - (parseInt(a) || 0));
    const when = pubs && pubs.updated ? new Date(pubs.updated).toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' }) : '';
    const head = `<div class="phead sec" style="${col('publications')}"><div class="wrap narrow"><div class="sechead"><h1>${emo('publications')}Publications</h1></div><p>${md(V(site.publications, 'intro'))}${when ? ` Last updated ${esc(when)}.` : ''}</p><p><a href="${esc(safeUrl(site.profile.scholar))}">Google Scholar profile →</a></p></div></div>`;
    const body = `<div class="wrap narrow pubpage">${years.map(y => `<h2 class="year">${esc(y)}</h2><ul class="pubs">${byYear[y].map(pubLi).join('')}</ul>`).join('')}</div>`;
    return header(site, 'publications') + `<main id="main">${head}${body}</main>` + footer(site);
  }

  // ---------- behavior ----------
  function wire() {
    document.querySelectorAll('.rs button').forEach(b => b.addEventListener('click', () => setMode(b.dataset.mode)));
    const menu = document.querySelector('.bar .menu'), nav = document.getElementById('nav');
    if (menu) menu.addEventListener('click', () => { const o = menu.getAttribute('aria-expanded') !== 'true'; menu.setAttribute('aria-expanded', String(o)); nav.classList.toggle('open', o); });
    document.querySelectorAll('[data-copy]').forEach(b => b.addEventListener('click', async () => {
      try { await navigator.clipboard.writeText(b.dataset.copy); b.textContent = 'Copied'; }
      catch (e) { const r = document.createRange(); r.selectNodeContents(b.previousElementSibling); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = 'Selected'; }
      setTimeout(() => b.textContent = 'Copy', 2000);
    }));
    // News: three at a time, arrows page through, "All news" shows everything
    document.querySelectorAll('.news').forEach(sec => {
      const cards = [...sec.querySelectorAll('.ncard')], per = 3;
      let start = 0, all = false;
      const count = sec.querySelector('.ncount'), prev = sec.querySelector('.nprev'), next = sec.querySelector('.nnext'), allB = sec.querySelector('.nall');
      const draw = () => {
        cards.forEach((c, i) => c.hidden = !all && (i < start || i >= start + per));
        if (count) count.textContent = all ? `All ${cards.length}` : `${start + 1}–${Math.min(start + per, cards.length)} of ${cards.length}`;
        if (prev) prev.disabled = all || start === 0;
        if (next) next.disabled = all || start + per >= cards.length;
        if (allB) { allB.textContent = all ? 'Show fewer' : 'All news →'; allB.setAttribute('aria-expanded', String(all)); }
      };
      if (prev) prev.onclick = () => { start = Math.max(0, start - per); draw(); };
      if (next) next.onclick = () => { start = Math.min(cards.length - 1, start + per); draw(); };
      if (allB) allB.onclick = () => { all = !all; start = 0; draw(); };
      draw();
    });
    // Click-through box: every slide sits in the same spot, so the box keeps one size
    document.querySelectorAll('.voices').forEach(v => {
      const slides = [...v.querySelectorAll('.slide')], dots = [...v.querySelectorAll('.dots i')], n = v.querySelector('.vn');
      let i = 0;
      const go = k => {
        i = (k + slides.length) % slides.length;
        slides.forEach((s, j) => { s.classList.toggle('on', j === i); s.setAttribute('aria-hidden', String(j !== i)); });
        dots.forEach((d, j) => d.classList.toggle('on', j === i));
        if (n) n.textContent = i + 1;
      };
      const p = v.querySelector('.vprev'), x = v.querySelector('.vnext');
      if (p) p.onclick = () => go(i - 1);
      if (x) x.onclick = () => go(i + 1);
    });
  }

  const KEY = 'rl-mode';
  function setMode(m, remember = true) {
    if (!MODES.some(x => x[0] === m)) m = 'academic';
    MODE = m;
    if (remember) { try { localStorage.setItem(KEY, m); } catch (e) {} }
    const y = window.scrollY;
    draw();
    window.scrollTo(0, y);
    const b = document.querySelector(`.rs button[data-mode="${m}"]`);
    if (b && remember) b.focus({ preventScroll: true });
  }
  function startMode() {
    let m = params.get('mode') || 'academic';
    if (!params.get('mode')) { try { m = localStorage.getItem(KEY) || 'academic'; } catch (e) {} }
    return MODES.some(x => x[0] === m) ? m : 'academic';
  }
  function draw() {
    applyTheme(SITE.theme);
    document.body.classList.remove('mode-academic', 'mode-simple', 'mode-pictures');
    document.body.classList.add('mode-' + MODE);
    const fn = { home, portfolio, project, publications }[PAGE] || home;
    app.innerHTML = fn(SITE, PUBS);
    wire();
  }
  function render(site, pubs, mode) {
    SITE = site; PUBS = pubs;
    MODE = mode || startMode();
    draw();
    if (location.hash && !PREVIEW) { const el = document.getElementById(location.hash.slice(1)); if (el) el.scrollIntoView(); }
  }

  if (PREVIEW) {
    // The editor sends content in; nothing is fetched.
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
