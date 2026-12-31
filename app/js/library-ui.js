/* Library screens: home, subject, book (table of contents), search and the dialogs.
   All clicks go through one delegated handler (data-lib="action" data-id="…"), so
   document ids are never spliced into inline JavaScript. */
const SUBJECT_COLORS = {teal:['#1f8a86','#0f4f55'], blue:['#3b6fb6','#1e3a66'], indigo:['#5b5bd6','#2e2a72'], plum:['#8a4a9c','#47204f'],
  rose:['#c0506a','#6c2233'], amber:['#c98a2e','#7a4c10'], green:['#3f8f5f','#1c4a30'], slate:['#566274','#272e3a']};
const SUBJECT_ICONS = ['book','globe','crescent','brain','calculator','chip','megaphone','leaf','atom','briefcase','heart','palette','music','target','bulb','map'];

const LibUI = (function(){
  const D = LibData, L = LibData.L;
  const esc = s => escapeHtml(String(s == null ? '' : s)), att = esc;
  const btn = (act, id, label, icon, cls, extra) => `<button type="button" class="${cls || 'btn'}" data-lib="${act}"${id != null ? ` data-id="${att(id)}"` : ''}${extra || ''}>${icon ? ic(icon) : ''}${label ? `<span>${esc(label)}</span>` : ''}</button>`;
  const iconBtn = (act, id, label, icon, extra) => `<button type="button" class="icon-btn" data-lib="${act}" data-id="${att(id)}" aria-label="${att(label)}" title="${att(label)}"${extra || ''}>${ic(icon)}</button>`;
  const when = iso => iso ? timeAgoEn(iso) : '—';
  function timeAgoEn(iso){
    const m = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
    if(m < 1) return 'just now';
    if(m < 60) return m + ' min ago';
    if(m < 1440) return Math.round(m / 60) + ' h ago';
    if(m < 43200) return Math.round(m / 1440) + ' d ago';
    return new Date(iso).toLocaleDateString('en-US', {day:'numeric', month:'short', year:'numeric'});
  }
  const plural = (n, w) => n + ' ' + w + (n === 1 ? '' : 's');
  const bar = p => `<span class="pbar" role="progressbar" aria-label="Reading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${p}"><i style="width:${p}%"></i></span>`;
  const subjVars = s => { const c = SUBJECT_COLORS[s.color] || SUBJECT_COLORS.teal; return `--c1:${c[0]};--c2:${c[1]}`; };
  const customBooks = () => state.books || [];
  const bookTitle = id => { const b = getBook(id); return b ? b.title : 'Book'; };
  const chapterNo = c => D.chaptersOf(c.bookId).findIndex(x => x.id === c.id) + 1;
  const pathOf = (bookId, chapterId, pageTitle) => {
    const b = getBook(bookId), s = b && D.subject(b.subjectId), c = chapterId && D.chapter(chapterId);
    return [s && s.name, b && b.title, c && 'Chapter ' + pad2(chapterNo(c)), pageTitle].filter(Boolean).join(' › ');
  };

  function loadingHtml(){ return `<div class="lib-loading">${ui.skeletonLines(4)}</div>`; }
  function errorHtml(){ return `<div class="state-box is-error compact" role="alert"><div class="st-ic">${ic('warning')}</div><h3>We couldn't load your library</h3><p>${esc(friendlyError(L.error, 'Your books are safe.'))}</p>${btn('retry', null, 'Try again', 'refresh')}</div>`; }

  /* ================= HOME ================= */
  function home(){
    D.attach();
    const tab = state.libTab || 'shelf', q = (state.shelfQ || '').trim();
    const head = `<div class="page-head"><div><h1>Journal Library</h1><div class="sub">${D.ready() ? `${plural(L.subjects.length,'subject')} · ${plural(customBooks().length + 1,'book')} · ${plural(L.pages.length,'page')}` : 'Loading your library…'}</div></div>
      ${booksEnabled() ? `<div class="head-actions">${btn('newSubject', null, 'New subject', 'folder', 'btn')}${btn('newBook', null, 'New book', 'plus', 'btn btn-primary')}</div>` : ''}</div>`;
    let body;
    if(L.error) body = errorHtml();
    else if(!D.ready()) body = loadingHtml();
    else if(q) body = `<div id="libResults">${resultsHtml(q)}</div>`;
    else{
      const tabs = [['shelf','Bookshelf','books'],['subjects','Subjects','folder'],['books','All books','layers'],['recent','Recent','clock']];
      body = continueHtml() + `<div class="seg-tabs" role="tablist" aria-label="Library section">${tabs.map(([k,l,i]) => `<button type="button" role="tab" aria-selected="${tab === k}" class="${tab === k ? 'on' : ''}" data-lib="tab" data-id="${k}">${ic(i)}<span>${l}</span></button>`).join('')}</div>`
        + (tab === 'subjects' ? subjectsHtml() : tab === 'books' ? booksHtml() : tab === 'recent' ? recentHtml() : shelvesHtml());
    }
    return head + libTabs('shelf') + UK.fb.html('shelfBar') + `<div class="lib-home">${body}</div>`;
  }

  function continueHtml(){
    const list = Object.entries(L.reading).filter(([id, r]) => r.lastOpenedAt && getBook(id))
      .sort((a, b) => String(b[1].lastOpenedAt).localeCompare(String(a[1].lastOpenedAt))).slice(0, 4);
    if(!list.length) return '';
    return `<section class="lib-sec"><h2 class="sec-h">Recently opened</h2><div class="cont-row">${list.map(([id, r]) => {
      const b = getBook(id), pr = D.progress(D.orderedPages(id)), last = r.lastPageId && D.page(r.lastPageId);
      return `<button type="button" class="cont-card" data-lib="${last ? 'openPage' : 'openBook'}" data-id="${att(last ? last.id : id)}" style="${bookVars(b)}">
        <span class="mini-cover">${ic(b.emblem, '', 'book')}</span>
        <span class="cont-txt"><b>${esc(b.title)}</b><small>${last ? esc(last.title || 'Untitled page') : 'Opened ' + when(r.lastOpenedAt)}</small>${pr.total ? bar(pr.pct) : ''}</span></button>`;
    }).join('')}</div></section>`;
  }

  /* Books grouped on one shelf per subject; "General" holds the Daily Journal and books with no subject. */
  function shelfGroups(){
    const visible = shelfBooks();
    const groups = [{id:'', name:'General', books: visible.filter(b => b.builtin || !D.subjectIdOf(b))}];
    L.subjects.forEach(s => groups.push({id: s.id, name: s.name, subject: s, books: visible.filter(b => !b.builtin && D.subjectIdOf(b) === s.id)}));
    return groups.filter(g => g.books.length || g.subject);
  }
  function shelvesHtml(){
    const groups = shelfGroups();
    setTimeout(shelfLayout, 0);
    const now = Date.now(), intro = now - (window.__shelfIntro || 0) > 30000; window.__shelfIntro = now;
    return `<section class="shelf-room" aria-label="Bookshelf">${groups.map(g => `
      <div class="shelf-group">
        <div class="shelf-plate">${g.subject ? `<button type="button" data-lib="openSubject" data-id="${att(g.id)}" style="${subjVars(g.subject)}"><i></i>${esc(g.name)}${ic('right')}</button>` : `<span>${esc(g.name)}</span>`}<em>${plural(g.books.length, 'book')}</em></div>
        <div class="sh-case${intro ? ' intro' : ''}" data-shelf="${att(g.id)}"></div>
      </div>`).join('') || `<p class="shelf-none">No books match this filter.</p>`}</section>
      ${!customBooks().length && booksEnabled() ? templatesHtml() : ''}`;
  }
  function templatesHtml(){
    return `<div class="card sh-hint"><div class="sh-hint-t">Start your first book</div>
      <p>Everything you write goes into the <b>Daily Journal</b> until you make another book. Pick a starting point:</p>
      <div class="sh-tpl">${BOOK_TEMPLATES.map((t, i) => `<button type="button" class="sh-tpl-b" style="${bookVars(t)}" data-lib="template" data-id="${i}">${ic(t.emblem)}<span>${esc(t.title)}</span></button>`).join('')}</div></div>`;
  }

  function sortSelect(key, val, opts){
    return `<label class="lib-sort">${ic('sort')}<select aria-label="Sort" data-libsort="${key}">${opts.map(([v, t]) => `<option value="${v}"${v === val ? ' selected' : ''}>${t}</option>`).join('')}</select></label>`;
  }
  function subjectsHtml(){
    const sort = state.subjectSort || 'custom', q = (state.subjectQ || '').trim().toLowerCase();
    return `<div class="lib-tools"><label class="lib-mini-search">${ic('search')}<input type="search" id="subjectQ" placeholder="Search subjects" aria-label="Search subjects" value="${att(state.subjectQ || '')}"></label>
      ${sortSelect('subject', sort, [['custom','Created order'],['name','Name A–Z'],['updated','Last updated'],['books','Most books']])}</div>
      <div class="subj-grid" id="subjGrid">${subjectCards(sort, q)}</div>`;
  }
  function subjectCards(sort, q){
    const list = L.subjects.filter(s => !q || (s.name + ' ' + s.description).toLowerCase().includes(q));
    if(sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    else if(sort === 'updated') list.sort((a, b) => D.subjectUpdatedAt(b).localeCompare(D.subjectUpdatedAt(a)));
    else if(sort === 'books') list.sort((a, b) => D.booksOf(b.id).length - D.booksOf(a.id).length);
    const cards = list.map(s => `<article class="subj-card" style="${subjVars(s)}">
        <button type="button" class="subj-open" data-lib="openSubject" data-id="${att(s.id)}">
          <span class="subj-cover">${ic(s.icon, '', 'book')}</span>
          <span class="subj-name">${esc(s.name)}</span>
          <span class="subj-desc">${esc(s.description || 'No description')}</span>
          <span class="subj-meta">${plural(D.booksOf(s.id).length, 'book')} · updated ${when(D.subjectUpdatedAt(s))}</span>
        </button>${iconBtn('subjectMenu', s.id, 'Subject options', 'more', ' aria-haspopup="dialog"')}</article>`).join('');
    const add = !q && booksEnabled() ? `<button type="button" class="subj-add" data-lib="newSubject">${ic('plus')}<span>Create subject</span></button>` : '';
    return cards + add || `<p class="lib-empty">No subject matches “${esc(q)}”.</p>`;
  }

  function coverCard(b){
    const pr = D.progress(D.orderedPages(b.id)), entries = (bookBuckets()[b.id] || []).length, s = D.subject(b.subjectId);
    return `<button type="button" class="cover-card" data-lib="openBook" data-id="${att(b.id)}" style="${bookVars(b)}">
      <span class="cover st-${b.style}">${ic(b.emblem, '', 'book')}<b>${esc(b.title)}</b>${b.subtitle ? `<small>${esc(b.subtitle)}</small>` : ''}</span>
      <span class="cover-meta">${s ? esc(s.name) + ' · ' : ''}${pr.total ? plural(pr.total, 'page') : plural(entries, 'entry').replace('entrys', 'entries')}</span>
      ${pr.total ? bar(pr.pct) : ''}</button>`;
  }
  function booksHtml(){
    const sort = state.bookSort || 'updated', filter = state.bookFilter || 'all';
    let list = shelfBooks().filter(b => filter === 'all' || (filter === 'none' ? !b.builtin && !D.subjectIdOf(b) : D.subjectIdOf(b) === filter));
    if(sort === 'name') list.sort((a, b) => a.title.localeCompare(b.title));
    else if(sort === 'updated') list.sort((a, b) => D.bookUpdatedAt(b).localeCompare(D.bookUpdatedAt(a)));
    else if(sort === 'progress') list.sort((a, b) => D.progress(D.orderedPages(b.id)).pct - D.progress(D.orderedPages(a.id)).pct);
    return `<div class="lib-tools"><label class="lib-sort">${ic('filter')}<select aria-label="Filter by subject" data-libsort="filter"><option value="all">All subjects</option><option value="none"${filter === 'none' ? ' selected' : ''}>No subject</option>${L.subjects.map(s => `<option value="${att(s.id)}"${filter === s.id ? ' selected' : ''}>${esc(s.name)}</option>`).join('')}</select></label>
      ${sortSelect('book', sort, [['updated','Last updated'],['name','Name A–Z'],['progress','Reading progress']])}</div>
      <div class="cover-grid">${list.map(coverCard).join('') || '<p class="lib-empty">No books here yet.</p>'}</div>`;
  }

  function rowHtml(act, id, icon, title, sub, side){
    return `<button type="button" class="lib-row" data-lib="${act}" data-id="${att(id)}"><span class="lr-ic">${ic(icon)}</span><span class="lr-txt"><b>${esc(title)}</b><small>${esc(sub)}</small></span><em>${esc(side)}</em></button>`;
  }
  function recentHtml(){
    const pages = L.pages.slice().sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)).slice(0, 10);
    const chaps = L.chapters.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt)).slice(0, 8);
    return `<div class="recent-grid"><section class="card"><h2 class="sec-h">Recently edited pages</h2>${pages.map(p => rowHtml('openPage', p.id, 'note', p.title || 'Untitled page', pathOf(p.bookId, p.chapterId), when(p.updatedAt))).join('') || '<p class="lib-empty">Pages you write will show up here.</p>'}</section>
      <section class="card"><h2 class="sec-h">Recently created chapters</h2>${chaps.map(c => rowHtml('openChapter', c.id, 'bookmark', c.title || 'Untitled chapter', pathOf(c.bookId), when(c.createdAt))).join('') || '<p class="lib-empty">Open a book and add its first chapter.</p>'}</section></div>`;
  }

  /* ================= SUBJECT ================= */
  function subjectView(){
    D.attach();
    const back = `<div class="ob-bar">${btn('home', null, 'Library', 'left', 'btn btn-ghost btn-sm')}</div>`;
    if(L.error) return back + errorHtml();
    if(!D.ready()) return back + loadingHtml();
    const s = D.subject(state.subjectId);
    if(!s) return back + ui.empty({icon:'folder', title:'This subject is no longer here.', body:'Its books are on the General shelf.'});
    const books = D.booksOf(s.id);
    return back + `<header class="subj-hero card" style="${subjVars(s)}">
        <span class="subj-cover lg">${ic(s.icon, '', 'book')}</span>
        <div class="page-head"><div><h1>${esc(s.name)}</h1><p>${esc(s.description || 'No description yet.')}</p>
          <div class="subj-meta">${plural(books.length, 'book')} · created ${s.createdAt ? new Date(s.createdAt).toLocaleDateString('en-US', {day:'numeric', month:'short', year:'numeric'}) : '—'} · updated ${when(D.subjectUpdatedAt(s))}</div></div></div>
        <div class="head-actions">${booksEnabled() ? btn('newBook', s.id, 'New book', 'plus', 'btn btn-primary') + btn('addExisting', s.id, 'Add existing', 'books') : ''}
          ${btn('editSubject', s.id, 'Edit', 'edit')}${btn('deleteSubject', s.id, 'Delete', 'trash', 'btn btn-danger')}</div></header>
      ${books.length ? `<div class="cover-grid">${books.map(coverCard).join('')}</div>` : ui.empty({icon:'books', title:'No books in this subject yet.', body:'Create a book, or move an existing one here.'})}`;
  }

  /* ================= BOOK ================= */
  function bookView(b){
    D.attach();
    const daily = !!b.builtin, pages = D.orderedPages(b.id), chapters = D.chaptersOf(b.id);
    const entries = bookPagesFor(b).asc, pr = D.progress(pages), s = D.subject(b.subjectId);
    const tab = daily ? 'entries' : (state.bookTab || (!chapters.length && entries.length ? 'entries' : 'contents'));
    const last = (L.reading[b.id] || {}).lastPageId, start = (last && D.page(last)) || pages[0];
    return `<div class="ob" style="${bookVars(b)}">
      <div class="ob-bar">${btn('home', null, 'Library', 'left', 'btn btn-ghost btn-sm')}${s ? btn('openSubject', s.id, s.name, 'folder', 'btn btn-ghost btn-sm') : ''}</div>
      <div class="ob-spread">
        <aside class="ob-cover st-${b.style}">
          <div class="ob-emblem">${ic(b.emblem, '', 'book')}</div>
          <div class="ob-ct">
            <h2 class="ob-title">${esc(b.title)}</h2>
            ${b.subtitle ? `<p class="ob-sub">${esc(b.subtitle)}</p>` : ''}
            ${b.author ? `<p class="ob-author">${esc(b.author)}</p>` : ''}
            ${b.desc ? `<p class="ob-desc">${esc(b.desc)}</p>` : ''}
            <div class="ob-stats">${daily ? '' : `<span><b>${chapters.length}</b> chapters</span><span><b>${pages.length}</b> pages</span>`}<span><b>${entries.length}</b> journal entries</span></div>
            ${pages.length ? `<div class="ob-prog">${bar(pr.pct)}<small>${pr.read} of ${pr.total} pages read</small></div>` : ''}
            ${daily || !b.createdAt ? '' : `<small class="ob-dates">Created ${new Date(b.createdAt).toLocaleDateString('en-US', {day:'numeric', month:'short', year:'numeric'})} · updated ${when(D.bookUpdatedAt(b))}</small>`}
          </div>
          <div class="ob-actions">
            ${start ? btn('openPageRead', start.id, last ? 'Continue reading' : 'Start reading', 'book-open', 'btn btn-sm ob-write') : ''}
            ${btn('writeHere', b.id, 'Write a journal here', 'edit', 'btn btn-sm ' + (start ? 'ob-ghost' : 'ob-write'))}
            ${daily ? '' : btn('editBook', b.id, 'Edit', 'settings', 'btn btn-sm ob-ghost') + btn('deleteBook', b.id, 'Delete', 'trash', 'btn btn-sm ob-ghost')}
          </div>
        </aside>
        <div class="ob-pages">
          ${daily ? '' : `<div class="seg-tabs" role="tablist" aria-label="Book section">
            <button type="button" role="tab" aria-selected="${tab === 'contents'}" class="${tab === 'contents' ? 'on' : ''}" data-lib="bookTab" data-id="contents">${ic('list')}<span>Contents</span></button>
            <button type="button" role="tab" aria-selected="${tab === 'entries'}" class="${tab === 'entries' ? 'on' : ''}" data-lib="bookTab" data-id="entries">${ic('note')}<span>Journal entries (${entries.length})</span></button></div>`}
          ${tab === 'entries' ? `<div class="ob-search"><input type="search" id="obSearch" placeholder="Search inside this book" aria-label="Search inside this book" value="${att(state.obQ || '')}" oninput="shelfSearch(this.value)"></div><div id="obList">${obListHtml(b)}</div>` : contentsHtml(b, chapters, pages)}
        </div>
      </div></div>`;
  }
  function contentsHtml(b, chapters, pages){
    if(L.error) return errorHtml();
    if(!D.ready()) return loadingHtml();
    if(!chapters.length) return `<div class="ob-empty">${ic('book-open', 'big')}<p>This book has no chapters yet.</p>${booksEnabled() ? btn('newChapter', b.id, 'Add the first chapter', 'plus', 'btn btn-primary btn-sm') : ''}</div>`;
    const read = (L.reading[b.id] || {}).read || {}, closed = state.closedChapters || {};
    const no = {}; pages.forEach((p, i) => { no[p.id] = i + 1; });
    return `<ol class="toc-book">${chapters.map((c, i) => {
      const list = D.pagesOf(c.id), pr = D.progress(list), shut = !!closed[c.id];
      return `<li class="chap" id="chap-${att(c.id)}">
        <div class="chap-head">
          <button type="button" class="chap-toggle" data-lib="toggleChapter" data-id="${att(c.id)}" aria-expanded="${!shut}">
            <span class="chap-no">Chapter ${pad2(i + 1)}</span><span class="chap-title">${esc(c.title || 'Untitled chapter')}</span>
            ${c.description ? `<span class="chap-desc">${esc(c.description)}</span>` : ''}
            <span class="chap-meta">${plural(list.length, 'page')}${list.length ? ' · ' + pr.pct + '% read' : ''}</span>${list.length ? bar(pr.pct) : ''}</button>
          ${iconBtn('newPage', c.id, 'Add page', 'plus')}${iconBtn('chapterMenu', c.id, 'Chapter options', 'more', ' aria-haspopup="dialog"')}
        </div>
        ${shut ? '' : `<ul class="chap-pages">${list.map(p => `<li>
            <button type="button" class="pg-link" data-lib="openPage" data-id="${att(p.id)}"><span class="pg-num">${no[p.id]}</span><span class="pg-name">${esc(p.title || 'Untitled page')}<small>${esc(p.excerpt.slice(0, 90))}</small></span>${read[p.id] ? `<span class="pg-read" title="Read">${ic('check')}</span>` : ''}</button>
            ${iconBtn('pageMenu', p.id, 'Page options', 'more', ' aria-haspopup="dialog"')}</li>`).join('') || `<li class="chap-empty">${btn('newPage', c.id, 'Add the first page', 'plus', 'btn btn-ghost btn-sm')}</li>`}</ul>`}
      </li>`;
    }).join('')}</ol>
    ${booksEnabled() ? btn('newChapter', b.id, 'Add chapter', 'plus', 'btn toc-add') : ''}`;
  }

  /* ================= SEARCH ================= */
  function hit(text, q){
    const i = text.toLowerCase().indexOf(q);
    if(i < 0) return '';
    const a = Math.max(0, i - 40);
    return (a ? '…' : '') + esc(text.slice(a, i)) + '<mark>' + esc(text.slice(i, i + q.length)) + '</mark>' + esc(text.slice(i + q.length, i + q.length + 70)) + '…';
  }
  function search(raw){
    const q = String(raw || '').trim().toLowerCase(), out = [];
    if(!q) return out;
    const add = (kind, id, title, path, excerpt, block) => { if(out.length < 80) out.push({kind, id, title, path, excerpt: excerpt || '', block: block || ''}); };
    L.subjects.forEach(s => { if((s.name + ' ' + s.description).toLowerCase().includes(q)) add('subject', s.id, s.name, 'Subject', hit(s.description, q)); });
    customBooks().forEach(b => { if([b.title, b.subtitle, b.desc, b.author].join(' ').toLowerCase().includes(q)) add('book', b.id, b.title, pathOf(b.id), hit(b.desc || '', q)); });
    L.chapters.forEach(c => { if((c.title + ' ' + c.description).toLowerCase().includes(q)) add('chapter', c.id, c.title, pathOf(c.bookId, c.id), hit(c.description, q)); });
    L.pages.forEach(p => {
      const path = pathOf(p.bookId, p.chapterId, p.title || 'Untitled page');
      let found = false;
      if(p.title.toLowerCase().includes(q)){ add('page', p.id, p.title, path, esc(p.excerpt.slice(0, 110))); found = true; }
      const blocks = (D.contentCache.get(p.id) || {}).blocks || [];
      p.headings.forEach(h => { if(String(h.t).toLowerCase().includes(q)){ add('heading', p.id, h.t, path, '', h.id); found = true; } });
      if(!found){ const b = blocks.find(x => blockText(x).toLowerCase().includes(q)); if(b) add('text', p.id, p.title || 'Untitled page', path, hit(blockText(b), q), b.id); }
    });
    state.entries.forEach(e => {
      if(e.archived) return;
      const text = [e.title, e.content, e.notes].join(' ');
      if(text.toLowerCase().includes(q)) add('entry', e.id, e.title || 'Untitled', 'Journal › ' + bookTitle(bookOf(e)) + ' › ' + e.date, hit(text, q));
    });
    return out;
  }
  const KIND = {subject:['folder','Subject'], book:['book','Book'], chapter:['bookmark','Chapter'], page:['note','Page'], heading:['h2','Heading'], text:['text','In page text'], entry:['edit','Journal entry']};
  let contentLoading = null;
  function ensureContent(after){
    if(!D.ready() || !D.staleContent()) return;
    if(!contentLoading) contentLoading = D.allContent().catch(err => { reportError(err, 'library search'); }).finally(() => { contentLoading = null; });
    contentLoading.then(after);
  }
  function hitsHtml(list){
    return list.map(r => `<button type="button" class="lib-row hit" data-lib="openHit" data-id="${att(r.id)}" data-kind="${r.kind}" data-block="${att(r.block)}">
      <span class="lr-ic">${ic(KIND[r.kind][0])}</span><span class="lr-txt"><b>${esc(r.title)}</b><small>${esc(r.path)}</small>${r.excerpt ? `<span class="lr-x">${r.excerpt}</span>` : ''}</span><em>${KIND[r.kind][1]}</em></button>`).join('');
  }
  function resultsHtml(q){
    ensureContent(() => { const el = document.getElementById('libResults'); if(el && (state.shelfQ || '').trim() === q) el.innerHTML = resultsHtml(q); });
    const list = search(q), more = D.staleContent() ? '<p class="lib-empty">Searching page text…</p>' : '';
    return `<section class="card">${hitsHtml(list) || (more ? '' : `<p class="lib-empty">Nothing matched “${esc(q)}”.</p>`)}${more}</section>`;
  }
  /* The app-wide Search screen: library matches are listed under the journal results. */
  function appendToSearch(area, q){
    D.attach();
    const paint = () => {
      if(!area.isConnected || (state.searchQuery || '').trim() !== q) return;
      let box = area.querySelector('.lib-hits');
      const list = search(q).filter(r => r.kind !== 'entry');
      if(!box){ box = document.createElement('section'); box.className = 'card lib-hits'; area.prepend(box); }
      box.innerHTML = list.length ? `<h2 class="sec-h">In your library</h2>${hitsHtml(list.slice(0, 20))}` : '';
      box.hidden = !list.length;
      ensureContent(paint);
    };
    paint();
  }

  /* ================= DIALOGS ================= */
  function modal(){
    let m = document.getElementById('libModal');
    if(!m){
      m = document.createElement('div'); m.className = 'modal-backdrop'; m.id = 'libModal';
      m.innerHTML = '<div class="modal" role="dialog" aria-modal="true" aria-labelledby="libModalTitle"><form id="libForm" novalidate></form></div>';
      document.body.appendChild(m);
      m.addEventListener('mousedown', e => { if(e.target === m) closeModal(); });
      Dialogs.watch(m);
    }
    return m;
  }
  function closeModal(){ const m = document.getElementById('libModal'); if(m) m.classList.remove('show'); }
  /* fields: {key, label, type:'text'|'area'|'select'|'colors'|'icons', value, options, max, required} */
  function form(title, fields, submitLabel, onSubmit){
    const m = modal(), f = m.querySelector('#libForm'), vals = {};
    fields.forEach(x => { vals[x.key] = x.value || ''; });
    f.innerHTML = `<h3 id="libModalTitle">${esc(title)}</h3>${fields.map(x => {
      const id = 'lf_' + x.key;
      if(x.type === 'colors') return `<div class="fl">${esc(x.label)}</div><div class="sw-row" data-k="${x.key}">${Object.keys(SUBJECT_COLORS).map(c => `<button type="button" class="sw-dot" data-v="${c}" aria-label="${c}" aria-pressed="${vals[x.key] === c}" style="${subjVars({color:c})}"></button>`).join('')}</div>`;
      if(x.type === 'icons') return `<div class="fl">${esc(x.label)}</div><div class="ic-row" data-k="${x.key}">${SUBJECT_ICONS.map(n => `<button type="button" class="ic-pick" data-v="${n}" aria-label="${n}" aria-pressed="${vals[x.key] === n}">${ic(n)}</button>`).join('')}</div>`;
      if(x.type === 'select') return `<label class="fl" for="${id}">${esc(x.label)}</label><select id="${id}" name="${x.key}" class="field-in" data-native>${x.options.map(([v, t]) => `<option value="${att(v)}"${v === vals[x.key] ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
      if(x.type === 'area') return `<label class="fl" for="${id}">${esc(x.label)}</label><textarea id="${id}" name="${x.key}" class="field-in" rows="3" maxlength="${x.max || 300}">${esc(vals[x.key])}</textarea>`;
      return `<label class="fl" for="${id}">${esc(x.label)}</label><input id="${id}" name="${x.key}" class="field-in" type="text" maxlength="${x.max || 120}" value="${att(vals[x.key])}" autocomplete="off">`;
    }).join('')}<div class="row"><button type="button" class="btn" data-close>Cancel</button><button type="submit" class="btn btn-primary">${esc(submitLabel)}</button></div>`;
    f.onclick = e => {
      if(e.target.closest('[data-close]')) return closeModal();
      const b = e.target.closest('[data-v]'); if(!b) return;
      const row = b.parentElement; vals[row.dataset.k] = b.dataset.v;
      row.querySelectorAll('[data-v]').forEach(x => x.setAttribute('aria-pressed', String(x === b)));
    };
    let busy = false;
    f.onsubmit = async e => {
      e.preventDefault(); if(busy) return;
      fields.forEach(x => { const el = f.elements[x.key]; if(el) vals[x.key] = el.value.trim(); });
      const miss = fields.find(x => x.required && !vals[x.key]);
      if(miss){ toast(miss.label + ' is required.', {type:'error'}); f.elements[miss.key].focus(); return; }
      const sub = f.querySelector('[type=submit]'); busy = true; sub.disabled = true; sub.classList.add('loading');
      try{ await onSubmit(vals); closeModal(); }
      catch(err){ toastError(err, "We couldn't save that."); }
      finally{ busy = false; sub.disabled = false; sub.classList.remove('loading'); }
    };
    m.classList.add('show');
    setTimeout(() => { const first = f.querySelector('input,textarea,select'); if(first) first.focus(); }, 60);
  }
  function menu(trigger, title, items){
    const body = document.createElement('div'); body.className = 'uk-body';
    body.innerHTML = `<div class="uk-list">${items.map((it, i) => `<button type="button" class="uk-opt${it.danger ? ' danger' : ''}" data-i="${i}"${it.disabled ? ' disabled' : ''}>${ic(it.icon)}<span>${esc(it.label)}</span></button>`).join('')}</div>`;
    body.onclick = e => { const b = e.target.closest('[data-i]'); if(!b) return; UK.close(); items[+b.dataset.i].run(); };
    UK.open(trigger, title, body, 'sel lib-menu');
  }

  function subjectForm(id){
    if(!D.guard('saving a subject')) return;
    const s = id ? D.subject(id) : null;
    form(s ? 'Edit subject' : 'New subject', [
      {key:'name', label:'Subject name', value: s && s.name, max:60, required:true},
      {key:'description', label:'Description', type:'area', value: s && s.description, max:240},
      {key:'color', label:'Colour', type:'colors', value: s ? s.color : 'teal'},
      {key:'icon', label:'Icon', type:'icons', value: s ? s.icon : 'book'}
    ], s ? 'Save' : 'Create subject', async v => {
      const newId = await D.saveSubject(s && s.id, v);
      if(!s) go('subject', newId);
      toast(s ? 'Subject updated.' : 'Subject created.', {type:'success'});
    });
  }
  function deleteSubject(id){
    const s = D.subject(id); if(!s || !D.guard('deleting a subject')) return;
    const n = D.booksOf(id).length;
    confirmAction(`Delete the subject “${s.name}”?`, n ? `Its ${plural(n, 'book')} will NOT be deleted. They move to the General shelf with all their chapters, pages and journal entries.` : 'This subject has no books.', async () => {
      try{ await D.deleteSubject(id); toast('Subject deleted. Books were kept.', {type:'success'}); go('shelf'); }
      catch(err){ toastError(err, "We couldn't delete that subject."); }
    }, 'Delete subject');
  }
  function addExisting(subjectId){
    if(!D.guard('moving books')) return;
    const others = customBooks().filter(b => D.subjectIdOf(b) !== subjectId);
    if(!others.length){ toast('Every book is already in this subject.'); return; }
    form('Add a book to this subject', [{key:'book', label:'Book', type:'select', value: others[0].id, options: others.map(b => [b.id, b.title])}], 'Move here', async v => { await D.setBookSubject(v.book, subjectId); });
  }
  function chapterForm(bookId, id){
    if(!D.guard('saving a chapter')) return;
    const c = id ? D.chapter(id) : null, bid = c ? c.bookId : bookId;
    form(c ? 'Edit chapter' : 'New chapter', [
      {key:'title', label:'Chapter title', value: c && c.title, max:120, required:true},
      {key:'description', label:'Description (optional)', type:'area', value: c && c.description}
    ], c ? 'Save' : 'Add chapter', async v => { await D.saveChapter(c && c.id, bid, v); state.bookTab = 'contents'; });
  }
  async function newPage(chapterId){
    const c = D.chapter(chapterId); if(!c || !D.guard('adding a page')) return;
    try{ const id = await D.createPage(c.bookId, chapterId, ''); state.pageMode = 'edit'; go('page', id); }
    catch(err){ toastError(err, "We couldn't add that page."); }
  }
  async function move(name, list, id, dir){
    const i = list.findIndex(x => x.id === id), j = i + dir;
    if(i < 0 || j < 0 || j >= list.length || !D.guard('reordering')) return;
    const next = list.slice(); [next[i], next[j]] = [next[j], next[i]];
    try{ await D.reorder(name, next); }catch(err){ toastError(err, "We couldn't reorder that."); }
  }
  function chapterMenu(trigger, id){
    const c = D.chapter(id); if(!c) return;
    const list = D.chaptersOf(c.bookId), i = list.findIndex(x => x.id === id);
    menu(trigger, c.title || 'Chapter', [
      {label:'Add page', icon:'plus', run: () => newPage(id)},
      {label:'Rename or describe', icon:'edit', run: () => chapterForm(null, id)},
      {label:'Move up', icon:'arrow-up', disabled: i === 0, run: () => move('chapters', list, id, -1)},
      {label:'Move down', icon:'arrow-down', disabled: i === list.length - 1, run: () => move('chapters', list, id, 1)},
      {label:'Delete chapter', icon:'trash', danger:true, run: () => deleteChapter(id)}
    ]);
  }
  function deleteChapter(id){
    const c = D.chapter(id); if(!c || !D.guard('deleting a chapter')) return;
    const n = D.pagesOf(id).length;
    const run = async () => { try{ await D.deleteChapter(id); toast('Chapter deleted.', {type:'success'}); }catch(err){ toastError(err, "We couldn't delete that chapter."); } };
    if(n) typeConfirmAction(`Delete “${c.title}” and its ${plural(n, 'page')}?`, 'The pages and everything written on them are permanently deleted. Move pages to another chapter first if you want to keep them.', 'DELETE', run, 'Delete chapter');
    else confirmAction(`Delete “${c.title}”?`, 'This chapter has no pages.', run, 'Delete chapter');
  }
  function pageMenu(trigger, id){
    const p = D.page(id); if(!p) return;
    const list = D.pagesOf(p.chapterId), i = list.findIndex(x => x.id === id), others = D.chaptersOf(p.bookId).filter(c => c.id !== p.chapterId);
    menu(trigger, p.title || 'Untitled page', [
      {label:'Open', icon:'book-open', run: () => go('page', id)},
      {label:'Move up', icon:'arrow-up', disabled: i === 0, run: () => move('pages', list, id, -1)},
      {label:'Move down', icon:'arrow-down', disabled: i === list.length - 1, run: () => move('pages', list, id, 1)},
      {label:'Move to another chapter', icon:'folder', disabled: !others.length, run: () => movePageForm(id)},
      {label:'Delete page', icon:'trash', danger:true, run: () => deletePage(id)}
    ]);
  }
  function movePageForm(id){
    const p = D.page(id); if(!p || !D.guard('moving a page')) return;
    const opts = D.chaptersOf(p.bookId).filter(c => c.id !== p.chapterId).map(c => [c.id, 'Chapter ' + pad2(chapterNo(c)) + ' — ' + c.title]);
    if(!opts.length){ toast('Add another chapter first.'); return; }
    form('Move page', [{key:'chapter', label:'Chapter', type:'select', value: opts[0][0], options: opts}], 'Move', async v => { await D.movePage(id, v.chapter); });
  }
  function deletePage(id){
    const p = D.page(id); if(!p || !D.guard('deleting a page')) return;
    confirmAction(`Delete “${p.title || 'Untitled page'}”?`, 'The page and everything written on it are permanently deleted.', async () => {
      try{
        if(window.PageEditor) PageEditor.discard(id);
        await D.deletePage(id); toast('Page deleted.', {type:'success'});
        if(state.view === 'page' && state.pageId === id) go('shelf', p.bookId);
      }catch(err){ toastError(err, "We couldn't delete that page."); }
    }, 'Delete page');
  }

  /* ================= ROUTING ================= */
  function openChapter(id){
    const c = D.chapter(id); if(!c) return;
    state.bookTab = 'contents'; if(state.closedChapters) delete state.closedChapters[id];
    go('shelf', c.bookId);
    setTimeout(() => { const el = document.getElementById('chap-' + id); if(el) el.scrollIntoView({block:'center', behavior: REDUCED_MOTION.matches ? 'auto' : 'smooth'}); }, 80);
  }
  function openHit(kind, id, block){
    if(kind === 'subject') go('subject', id);
    else if(kind === 'book') go('shelf', id);
    else if(kind === 'chapter') openChapter(id);
    else if(kind === 'entry') go('write', id);
    else{ state.pageJump = {pageId: id, block, q: (state.view === 'search' ? state.searchQuery : state.shelfQ) || ''}; state.pageMode = 'read'; go('page', id); }
  }

  const ACT = {
    home: () => go('shelf'),
    tab: id => { state.libTab = id; render(); },
    bookTab: id => { state.bookTab = id; render(); },
    openSubject: id => go('subject', id),
    openBook: id => go('shelf', id),
    openPage: id => go('page', id),
    openPageRead: id => { state.pageMode = 'read'; go('page', id); },
    openChapter,
    openHit: (id, el) => openHit(el.dataset.kind, id, el.dataset.block),
    newSubject: () => subjectForm(null),
    editSubject: id => subjectForm(id),
    deleteSubject,
    subjectMenu: (id, el) => menu(el, (D.subject(id) || {}).name || 'Subject', [
      {label:'Open', icon:'folder', run: () => go('subject', id)},
      {label:'Edit', icon:'edit', run: () => subjectForm(id)},
      {label:'Delete', icon:'trash', danger:true, run: () => deleteSubject(id)}]),
    newBook: id => openBookModal(null, null, id ? {subjectId: id} : null),
    template: i => bookTemplate(+i),
    addExisting,
    editBook: id => openBookModal(id),
    deleteBook: id => deleteBook(id),
    writeHere: id => writeInBook(id),
    newChapter: id => chapterForm(id),
    newPage,
    chapterMenu: (id, el) => chapterMenu(el, id),
    pageMenu: (id, el) => pageMenu(el, id),
    toggleChapter: id => { const c = state.closedChapters || (state.closedChapters = {}); c[id] = !c[id]; render(); },
    retry: () => D.retry()
  };
  document.addEventListener('click', e => {
    const el = e.target.closest('[data-lib]'); if(!el || el.disabled) return;
    const fn = ACT[el.dataset.lib]; if(!fn) return;
    e.preventDefault(); e.stopPropagation();
    fn(el.dataset.id, el);
  }, true);
  document.addEventListener('change', e => {
    const k = e.target.dataset && e.target.dataset.libsort; if(!k) return;
    if(k === 'subject') state.subjectSort = e.target.value; else if(k === 'book') state.bookSort = e.target.value; else state.bookFilter = e.target.value;
    render();
  });
  document.addEventListener('input', e => {
    if(e.target.id !== 'subjectQ') return;
    state.subjectQ = e.target.value;                    // patch the grid only, so typing (and Bengali composition) is never interrupted
    const g = document.getElementById('subjGrid'); if(g) g.innerHTML = subjectCards(state.subjectSort || 'custom', state.subjectQ.trim().toLowerCase());
  });
  function liveSearch(v){
    const had = !!(state.shelfQ || '').trim(); state.shelfQ = v;
    const box = document.getElementById('libResults');
    if(had && box && v.trim()){ box.innerHTML = resultsHtml(v.trim()); return; }
    render();
    const n = document.getElementById('shelfQ'); if(n){ n.focus(); try{ n.setSelectionRange(v.length, v.length); }catch(e){} }
  }

  function onData(){
    if(['shelf','subject'].includes(state.view)) requestRender();
    else if(state.view === 'page' && window.PageEditor) PageEditor.onData();
  }
  return {home, subjectView, bookView, search, appendToSearch, hitsHtml, liveSearch, onData, pathOf, menu, form, closeModal, newPage, deletePage, pageMenu, movePageForm, chapterNo};
})();
window.LibUI = LibUI;
