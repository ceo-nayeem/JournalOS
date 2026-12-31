/* Block editor and page reader.
   The model (S.blocks) is the source of truth; the DOM is only a view of it, so a
   save can finish after the person has already left the page. Order of safety:
   1) every change is written to a local draft within ~250ms,
   2) Firestore is written after 1.5s of quiet (10s at most) inside a transaction
      that refuses to overwrite a newer revision from another device or tab,
   3) "Saved" is shown only after the server has acknowledged the write. */
const PageEditor = (function(){
  const D = LibData, SESSION = Math.random().toString(36).slice(2, 12);
  const sessions = new Map();               // pageId -> session still holding unsaved work
  let S = null;                             // the page on screen
  let slash = null, bubble = null, mbar = null, spyRaf = 0, dwell = null;

  const esc = s => escapeHtml(String(s == null ? '' : s));
  const $ = id => document.getElementById(id);
  const coarse = () => window.matchMedia && matchMedia('(pointer:coarse)').matches;
  const canWrite = () => { const r = currentRestrictions(); return !r.suspended && !r.readOnly; };

  const TYPES = [
    ['p','Text','text','text paragraph অনুচ্ছেদ লেখা'], ['h1','Heading 1','h1','heading title শিরোনাম'], ['h2','Heading 2','h2','heading subheading উপশিরোনাম'],
    ['h3','Heading 3','h3','heading small'], ['bullet','Bulleted list','bullet','bullet list তালিকা'], ['number','Numbered list','numbered','number ordered ক্রমিক'],
    ['todo','Checklist','todo','todo check task কাজ'], ['quote','Quote','quote','quote উদ্ধৃতি'], ['divider','Divider','divider','divider line rule'],
    ['code','Code block','code','code snippet কোড'], ['callout','Callout','info','callout note tip নোট'], ['link','Link','link','link url web লিংক']
  ];
  const COLORS = ['red','amber','green','blue','purple'], MARKS = ['yellow','green','blue','pink'];
  const LISTY = ['bullet','number','todo'];
  const newBlock = (type, html) => {
    const b = {id: blockId(), type: type || 'p'};
    if(b.type === 'code') b.text = html || ''; else if(b.type !== 'divider') b.html = html || '';
    return b;
  };

  /* ================= SANITISER ================= */
  const safeUrl = u => {
    let v = String(u || '').trim(); if(!v) return '';
    if(!/^[a-z][a-z0-9+.-]*:/i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
    return /^(https?:|mailto:)/i.test(v) ? v : '';
  };
  function clean(node, out){
    node.childNodes.forEach(c => {
      if(c.nodeType === 3){ out.appendChild(document.createTextNode(c.nodeValue)); return; }
      if(c.nodeType !== 1) return;
      const tag = c.tagName;
      if(/^(SCRIPT|STYLE|TEMPLATE|IFRAME|OBJECT|SVG|HEAD|TITLE)$/i.test(tag)) return;
      if(tag === 'BR'){ out.appendChild(document.createElement('br')); return; }
      let host = out;
      const wrap = name => { const el = document.createElement(name); host.appendChild(el); host = el; return el; };
      const st = c.style || {};
      if(/^(B|STRONG)$/.test(tag) || /^(bold|[6-9]00)$/.test(st.fontWeight)) wrap('b');
      if(/^(I|EM)$/.test(tag) || st.fontStyle === 'italic') wrap('i');
      const deco = (st.textDecorationLine || st.textDecoration || '');
      if(tag === 'U' || /underline/.test(deco)) wrap('u');
      if(/^(S|STRIKE|DEL)$/.test(tag) || /line-through/.test(deco)) wrap('s');
      if(tag === 'A'){ const href = safeUrl(c.getAttribute('href')); if(href){ const a = wrap('a'); a.setAttribute('href', href); a.setAttribute('target', '_blank'); a.setAttribute('rel', 'noopener noreferrer'); } }
      const col = c.getAttribute('data-c'), hl = c.getAttribute('data-hl');
      if(COLORS.includes(col) || MARKS.includes(hl)){ const sp = wrap('span'); if(COLORS.includes(col)) sp.setAttribute('data-c', col); if(MARKS.includes(hl)) sp.setAttribute('data-hl', hl); }
      if(/^(DIV|P|LI|H[1-6])$/.test(tag) && out.childNodes.length && out.lastChild !== host) out.insertBefore(document.createElement('br'), host === out ? null : out.lastChild);
      clean(c, host);
    });
  }
  function sanitize(html){
    const t = document.createElement('template'); t.innerHTML = String(html || '');   // inert: nothing loads or runs
    const out = document.createElement('div'); clean(t.content, out);
    const h = out.innerHTML;
    return h === '<br>' ? '' : h;
  }
  /* Anything read from the database or a draft goes through here before it reaches the DOM. */
  function normalise(list){
    const known = new Set(TYPES.map(t => t[0])), seen = new Set();
    const out = (Array.isArray(list) ? list : []).map(x => {
      const type = known.has(x && x.type) ? x.type : 'p';
      let id = String((x && x.id) || ''); if(!/^[\w-]{1,40}$/.test(id) || seen.has(id)) id = blockId(); seen.add(id);
      const b = {id, type};
      if(type === 'code'){ b.text = String(x.text || ''); if(x.lang) b.lang = String(x.lang).slice(0, 24); }
      else if(type !== 'divider') b.html = sanitize(x && x.html != null ? x.html : esc((x && x.text) || ''));
      if(x.indent) b.indent = Math.max(0, Math.min(3, x.indent | 0));
      if(type === 'todo') b.checked = !!x.checked;
      if(type === 'callout') b.tone = ['info','tip','warn'].includes(x.tone) ? x.tone : 'info';
      if(type === 'link') b.url = safeUrl(x.url);
      return b;
    });
    if(!out.length) out.push(newBlock('p'));
    return out;
  }

  /* ================= SESSION / SAVING ================= */
  const clone = o => JSON.parse(JSON.stringify(o));
  function makeSession(meta){
    return {id: meta.id, bookId: meta.bookId, title: meta.title, blocks: [], baseRev: 0, version: 0, dirty: false, saving: false, loaded: false,
      conflict: null, gone: false, status: '', error: '', unsub: null, tDraft: 0, tSave: 0, tRetry: 0, dirtySince: 0, fails: 0, undo: [], redo: [], lastSnap: 0, lastSnapId: ''};
  }
  function saveDraftNow(s){
    clearTimeout(s.tDraft); s.tDraft = 0;
    if(s.dirty && !s.gone) D.writePageDraft(s.id, {title: s.title, blocks: s.blocks, baseRev: s.baseRev, at: nowISO()});
  }
  function setStatus(s, st, msg){
    s.status = st; s.error = msg || '';
    if(s !== S) return;
    const el = $('pvStatus'); if(!el) return;
    const M = {saved:['cloud','Saved'], saving:['refresh','Saving…'], dirty:['edit','Unsaved changes'], offline:['cloud-off','Offline — kept on this device'],
      error:['warning', msg || 'Not saved — retrying'], conflict:['warning','Two versions — choose one'], '':['cloud','']};
    const m = M[st] || M[''];
    el.className = 'pv-status is-' + (st || 'idle'); el.innerHTML = ic(m[0]) + '<span>' + esc(m[1]) + '</span>'; el.title = m[1];
  }
  function touchModel(s){
    s.version++; s.dirty = true;
    if(!s.dirtySince) s.dirtySince = Date.now();
    sessions.set(s.id, s);
    if(!s.tDraft) s.tDraft = setTimeout(() => saveDraftNow(s), 250);
    if(!s.conflict && s.status !== 'saving') setStatus(s, NET.online ? 'dirty' : 'offline');
    scheduleSave(s);
  }
  function scheduleSave(s){
    clearTimeout(s.tSave);
    const wait = Math.max(0, Math.min(1500, 10000 - (Date.now() - (s.dirtySince || Date.now()))));
    s.tSave = setTimeout(() => save(s), wait);
  }
  async function save(s){
    clearTimeout(s.tSave);
    if(!s.dirty || s.saving || s.conflict || s.gone || !s.loaded) return;
    if(!state.user || !canWrite()) return;
    saveDraftNow(s);
    if(!NET.online){ setStatus(s, 'offline'); return; }
    const blocks = clone(s.blocks), title = s.title.trim().slice(0, 160), version = s.version;
    const size = new Blob([JSON.stringify(blocks)]).size;
    if(size > PAGE_MAX_BYTES){ setStatus(s, 'error', 'Page too long to save — split it'); return; }
    s.saving = true; setStatus(s, 'saving');
    const uid = state.user.uid, cref = D.col('pageContent').doc(s.id), mref = D.col('pages').doc(s.id);
    try{
      const next = await withTimeout(db.runTransaction(async tx => {
        const cur = await tx.get(cref), meta = await tx.get(mref);
        if(!meta.exists) throw {code:'page-deleted'};
        const data = cur.exists ? cur.data() : {}, rev = data.rev || 0;
        if(rev > s.baseRev && data.by !== SESSION) throw {code:'page-conflict', remote: data, title: meta.data().title || ''};
        const now = nowISO(), sum = blocksSummary(blocks), n = rev + 1;
        tx.set(cref, {bookId: s.bookId, blocks, rev: n, updatedAt: now, by: SESSION});
        tx.set(mref, {title, headings: sum.headings, excerpt: sum.excerpt, words: sum.words, rev: n, updatedAt: now}, {merge:true});
        return n;
      }), 20000);
      if(!state.user || state.user.uid !== uid) return;
      s.baseRev = next; s.fails = 0;
      D.contentCache.set(s.id, {blocks, rev: next});
      if(s.version === version){
        s.dirty = false; s.dirtySince = 0; D.clearPageDraft(s.id); setStatus(s, 'saved');
        if(s !== S) sessions.delete(s.id);
      }else{ s.dirtySince = Date.now(); saveDraftNow(s); setStatus(s, 'dirty'); scheduleSave(s); }
    }catch(err){
      if(err && err.code === 'page-conflict'){ raiseConflict(s, err.remote, err.title); }
      else if(err && err.code === 'page-deleted'){ markGone(s); }
      else{
        reportError(err, 'page save'); s.fails++;
        const denied = err && err.code === 'permission-denied';
        setStatus(s, NET.online ? 'error' : 'offline', denied ? 'Not saved — no permission' : '');
        clearTimeout(s.tRetry);
        if(!denied) s.tRetry = setTimeout(() => save(s), Math.min(60000, 3000 * Math.pow(2, Math.min(s.fails, 5))));
      }
    }finally{ s.saving = false; }
  }
  function raiseConflict(s, remote, title){
    s.conflict = {remote: {blocks: normalise(remote.blocks), rev: remote.rev || 0, title: title || ''}};
    saveDraftNow(s); setStatus(s, 'conflict'); if(s === S) banner();
  }
  function markGone(s){
    s.gone = true; clearTimeout(s.tSave); clearTimeout(s.tRetry); setStatus(s, 'error', 'This page was deleted'); if(s === S) banner();
  }
  function discard(id){
    const s = (S && S.id === id) ? S : sessions.get(id);
    if(s){ s.gone = true; s.dirty = false; clearTimeout(s.tSave); clearTimeout(s.tDraft); clearTimeout(s.tRetry); if(s.unsub) s.unsub(); s.unsub = null; }
    sessions.delete(id); D.clearPageDraft(id);
  }
  /* Deferred one tick: the app's own 'online' listener (registered later) must flip NET.online first. */
  window.addEventListener('online', () => setTimeout(() => sessions.forEach(s => { s.fails = 0; save(s); }), 0));
  window.addEventListener('pagehide', () => sessions.forEach(saveDraftNow));
  window.addEventListener('beforeunload', e => {
    let unsaved = false; sessions.forEach(s => { saveDraftNow(s); if(s.dirty && !s.gone) unsaved = true; });
    if(unsaved){ e.preventDefault(); e.returnValue = ''; }
  });
  document.addEventListener('visibilitychange', () => { if(document.visibilityState === 'hidden') sessions.forEach(s => { saveDraftNow(s); save(s); }); });

  /* ================= LOADING ================= */
  function subscribe(s){
    if(s.unsub) return;
    s.unsub = D.col('pageContent').doc(s.id).onSnapshot({includeMetadataChanges:true}, snap => {
      if(s.gone) return;
      const data = snap.exists ? snap.data() : null;
      if(!s.loaded){
        if(!data && snap.metadata.fromCache){ if(!NET.online) offlineOpen(s); return; }
        firstLoad(s, data || {blocks: [], rev: 0}); return;
      }
      if(!data || data.by === SESSION || (data.rev || 0) <= s.baseRev) return;
      if(s.dirty){ const m = D.page(s.id); raiseConflict(s, data, m && m.title); return; }
      s.baseRev = data.rev || 0; s.blocks = normalise(data.blocks); s.undo = []; s.redo = [];
      const m = D.page(s.id); if(m) s.title = m.title;
      if(s === S){ paintAll(); toast('This page was updated on another device.'); }
    }, err => {
      reportError(err, 'page listener');
      if(!s.loaded && s === S){ const h = $('pvBlocks'); if(h) h.innerHTML = `<div class="state-box is-error compact" role="alert"><div class="st-ic">${ic('warning')}</div><h3>We couldn't load this page</h3><p>${esc(friendlyError(err, 'Your writing is safe.'))}</p><button type="button" class="btn" data-pv="reload">Try again</button></div>`; }
    });
    if(!s.loaded){ setTimeout(() => { if(!s.loaded && !s.gone && s === S && !NET.online) offlineOpen(s); }, 4000); }
  }
  function firstLoad(s, data){
    const draft = D.readPageDraft(s.id);
    s.baseRev = data.rev || 0; s.blocks = normalise(data.blocks); s.loaded = true;
    D.contentCache.set(s.id, {blocks: data.blocks || [], rev: s.baseRev});
    if(draft && Array.isArray(draft.blocks)){
      const mine = normalise(draft.blocks), title = String(draft.title || '');
      if(JSON.stringify(mine) === JSON.stringify(s.blocks) && title === s.title) D.clearPageDraft(s.id);
      else if((draft.baseRev || 0) >= s.baseRev){
        s.blocks = mine; s.title = title; touchModel(s); toast('Unsaved changes from this device were restored.', {type:'success'});
      }else{
        s.conflict = {remote: {blocks: s.blocks, rev: s.baseRev, title: s.title}};
        s.blocks = mine; s.title = title; s.dirty = true; s.version++; sessions.set(s.id, s);
      }
    }
    if(s === S){ paintAll(); setStatus(s, s.conflict ? 'conflict' : s.dirty ? 'dirty' : 'saved'); banner(); }
  }
  function offlineOpen(s){
    const draft = D.readPageDraft(s.id);
    if(draft && Array.isArray(draft.blocks)){
      s.blocks = normalise(draft.blocks); s.title = String(draft.title || ''); s.baseRev = draft.baseRev || 0;
      s.loaded = true; s.dirty = true; s.version++; sessions.set(s.id, s);
      if(s === S){ paintAll(); setStatus(s, 'offline'); }
    }else if(s === S){
      const h = $('pvBlocks'); if(h) h.innerHTML = `<div class="state-box compact"><div class="st-ic">${ic('cloud-off')}</div><h3>You're offline</h3><p>This page hasn't been saved on this device yet. It will load as soon as you reconnect.</p></div>`;
    }
  }

  /* ================= SHELL ================= */
  function view(){
    D.attach();
    const id = state.pageId;
    const back = `<div class="ob-bar"><button type="button" class="btn btn-ghost btn-sm" data-lib="home">${ic('left')}<span>Library</span></button></div>`;
    if(D.L.error) return back + ui.error({title:"We couldn't load this page", body: friendlyError(D.L.error, 'Your writing is safe.'), retry:'LibData.retry()'});
    if(!D.ready()) return back + ui.skeleton();
    const meta = D.page(id);
    if(!meta){ leave(); return back + ui.empty({icon:'note', title:'This page is no longer here.', body:'It may have been deleted on another device.'}); }
    const read = state.pageMode === 'read' || !canWrite();
    const btn = (act, icon, label, extra) => `<button type="button" class="icon-btn" data-pv="${act}" aria-label="${label}" title="${label}"${extra || ''}>${ic(icon)}</button>`;
    return `<div class="pv${read ? ' is-read' : ''}" id="pv" data-page="${escapeAttr(id)}">
      <header class="pv-bar">
        ${btn('back', 'left', 'Back to book')}
        <nav class="pv-crumb" id="pvCrumb" aria-label="Breadcrumb"></nav>
        <span class="pv-status is-idle" id="pvStatus" role="status" aria-live="polite"></span>
        <div class="pv-mode" role="group" aria-label="Mode">
          <button type="button" data-pv="edit" aria-pressed="${!read}">${ic('edit')}<span>Edit</span></button>
          <button type="button" data-pv="read" aria-pressed="${read}">${ic('book-open')}<span>Read</span></button></div>
        ${btn('toc', 'list', 'Contents', ' aria-haspopup="dialog"')}
        ${btn('focus', 'focus', 'Distraction-free')}
        ${btn('menu', 'more', 'Page options', ' aria-haspopup="dialog"')}
      </header>
      <div class="pv-prog" aria-hidden="true"><i id="pvProg"></i></div>
      <div class="pv-banner" id="pvBanner" role="alert" hidden></div>
      <div class="pv-layout">
        <article class="paper">
          <div class="paper-kicker" id="pvKicker"></div>
          <textarea class="paper-title" id="pvTitle" rows="1" maxlength="160" placeholder="Untitled page" aria-label="Page title"${read ? ' readonly' : ''}></textarea>
          <div class="paper-meta" id="pvMeta"></div>
          <div class="blocks" id="pvBlocks">${ui.skeletonLines(5)}</div>
          <button type="button" class="blk-add" data-pv="add">${ic('plus')}<span>Add block</span><em>or type / in an empty line</em></button>
          <nav class="pv-pager" id="pvPager" aria-label="Page navigation"></nav>
        </article>
        <aside class="pv-toc" aria-label="On this page"><h2>On this page</h2><div id="pvToc"></div></aside>
      </div>
      <nav class="pv-map" id="pvMap" aria-label="Document map"></nav>
    </div>`;
  }
  const isMounted = id => !!(S && S.id === id && $('pv') && $('pv').dataset.page === id);
  function mount(){
    const root = $('pv'); if(!root) return;
    const id = root.dataset.page, meta = D.page(id); if(!meta) return;
    if(S && S.id !== id) leave();
    S = sessions.get(id) || makeSession(meta); S.bookId = meta.bookId;
    D.touch(meta.bookId, id);
    bind(root);
    chrome();
    if(S.loaded){ paintAll(); setStatus(S, S.status || 'saved'); banner(); }
    subscribe(S);
    window.addEventListener('scroll', onScroll, {passive:true});
    armDwell();
  }
  function leave(){
    if(!S) return;
    const s = S; S = null;
    closeSlash(); hideBubble(); removeMobileBar(); clearTimeout(dwell);
    window.removeEventListener('scroll', onScroll);
    document.body.classList.remove('page-focus');
    if(s.unsub){ s.unsub(); s.unsub = null; }
    if(s.dirty && !s.gone){ saveDraftNow(s); save(s); } else sessions.delete(s.id);
  }
  function reset(){                                   // sign-out
    leave();
    sessions.forEach(s => { saveDraftNow(s); clearTimeout(s.tSave); clearTimeout(s.tRetry); clearTimeout(s.tDraft); s.gone = true; if(s.unsub) s.unsub(); });
    sessions.clear();
  }
  function onData(){
    if(!S || !$('pv')){ if(state.view === 'page') requestRender(); return; }
    const meta = D.page(S.id);
    if(!meta){ if(D.ready() && !S.gone) markGone(S); return; }
    if(S.loaded && !S.dirty && meta.title !== S.title && meta.rev <= S.baseRev){ S.title = meta.title; paintTitle(); }
    chrome();
  }

  /* breadcrumb, numbering, pager: cheap, and never touches what is being typed */
  function chrome(){
    if(!S) return;
    const meta = D.page(S.id); if(!meta) return;
    const book = getBook(meta.bookId), ch = D.chapter(meta.chapterId), subj = book && D.subject(book.subjectId);
    const all = D.orderedPages(meta.bookId), i = all.findIndex(p => p.id === S.id), prev = all[i - 1], next = all[i + 1];
    const read = !!((D.L.reading[meta.bookId] || {}).read || {})[S.id];
    const crumb = $('pvCrumb');
    if(crumb) crumb.innerHTML = [subj && `<button type="button" data-lib="openSubject" data-id="${escapeAttr(subj.id)}">${esc(subj.name)}</button>`,
      book && `<button type="button" data-lib="openBook" data-id="${escapeAttr(book.id)}">${esc(book.title)}</button>`,
      ch && `<button type="button" data-lib="openChapter" data-id="${escapeAttr(ch.id)}">${esc(ch.title)}</button>`].filter(Boolean).join(ic('right'));
    const k = $('pvKicker'); if(k) k.textContent = ch ? `Chapter ${pad2(LibUI.chapterNo(ch))} · ${ch.title}` : '';
    const m = $('pvMeta');
    if(m){
      const words = S.loaded ? blocksSummary(S.blocks).words : meta.words;
      m.textContent = [`Page ${i + 1} of ${all.length}`, meta.updatedAt ? 'Edited ' + new Date(meta.updatedAt).toLocaleString('en-US', {day:'numeric', month:'short', hour:'numeric', minute:'2-digit'}) : '', words + ' words', words ? Math.max(1, Math.round(words / 200)) + ' min read' : ''].filter(Boolean).join(' · ');
    }
    const pg = $('pvPager');
    if(pg) pg.innerHTML = `${prev ? `<button type="button" class="pg-nav" data-lib="openPage" data-id="${escapeAttr(prev.id)}">${ic('left')}<span><small>Previous</small><b>${esc(prev.title || 'Untitled page')}</b></span></button>` : '<span></span>'}
      <button type="button" class="btn btn-sm pg-mark-read${read ? ' on' : ''}" data-pv="markRead" aria-pressed="${read}">${ic('check')}<span>${read ? 'Read' : 'Mark as read'}</span></button>
      ${next ? `<button type="button" class="pg-nav next" data-lib="openPage" data-id="${escapeAttr(next.id)}"><span><small>Next</small><b>${esc(next.title || 'Untitled page')}</b></span>${ic('right')}</button>`
        : canWrite() ? `<button type="button" class="pg-nav next" data-pv="pageAfter"><span><small>New</small><b>Add next page</b></span>${ic('plus')}</button>` : '<span></span>'}`;
  }
  function paintTitle(){ const t = $('pvTitle'); if(t){ t.value = S.title; grow(t); } }
  function grow(t){ t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
  const reading = () => { const r = $('pv'); return !r || r.classList.contains('is-read'); };

  function blockEl(b){
    const el = document.createElement('div'), ro = reading();
    el.className = 'blk t-' + b.type + (b.checked ? ' done' : '') + (b.tone ? ' tone-' + b.tone : '');
    el.dataset.id = b.id; el.id = 'blk-' + b.id;
    if(b.indent) el.style.setProperty('--ind', b.indent);
    const ce = (ph, label) => `<div class="blk-in" contenteditable="${!ro}" data-ph="${ph}" role="${ro ? 'presentation' : 'textbox'}"${ro ? '' : ` aria-multiline="true" aria-label="${label}"`} spellcheck="true">${b.html || ''}</div>`;
    const handle = ro ? '' : `<button type="button" class="blk-handle" data-pv="handle" aria-label="Block options (drag to move)" title="Drag to move, click for options" aria-haspopup="dialog">${ic('grip')}</button>`;
    let inner = '';
    if(b.type === 'divider') inner = '<div class="blk-rule" tabindex="0" role="separator"><hr></div>';
    else if(b.type === 'code') inner = `<div class="code-wrap"><div class="code-head"><input class="code-lang" maxlength="24" placeholder="language" aria-label="Code language" value="${escapeAttr(b.lang || '')}"${ro ? ' readonly' : ''}><button type="button" class="code-copy" data-pv="copy">${ic('copy')}<span>Copy</span></button></div><textarea class="blk-in code-in" rows="1" spellcheck="false" aria-label="Code" placeholder="Code"${ro ? ' readonly' : ''}></textarea></div>`;
    else if(b.type === 'link') inner = `<div class="link-wrap"><span class="link-ic">${ic('link')}</span><div class="link-fields">${ce('Link title', 'Link title')}${ro ? `<small>${esc(b.url || '')}</small>` : `<input class="link-url" type="url" inputmode="url" placeholder="https://" aria-label="Link address" value="${escapeAttr(b.url || '')}">`}</div>${b.url ? `<a class="icon-btn link-go" href="${escapeAttr(b.url)}" target="_blank" rel="noopener noreferrer" aria-label="Open link">${ic('open')}</a>` : ''}</div>`;
    else if(b.type === 'todo') inner = `<button type="button" class="blk-check" role="checkbox" aria-checked="${!!b.checked}" aria-label="Done" data-pv="check">${ic('check')}</button>${ce('To-do', 'Checklist item')}`;
    else if(b.type === 'callout') inner = `<button type="button" class="blk-tone" data-pv="tone" aria-label="Callout style"${ro ? ' disabled' : ''}>${ic(b.tone === 'tip' ? 'bulb' : b.tone === 'warn' ? 'warning' : 'info')}</button>${ce('Callout', 'Callout')}`;
    else inner = (b.type === 'bullet' || b.type === 'number' ? '<span class="blk-mark" aria-hidden="true"></span>' : '') +
      ce(b.type === 'p' ? 'Write, or type / for blocks' : (TYPES.find(t => t[0] === b.type) || [])[1], (TYPES.find(t => t[0] === b.type) || [])[1]);
    el.innerHTML = handle + inner;
    if(b.type === 'code'){ const ta = el.querySelector('textarea'); ta.value = b.text || ''; requestAnimationFrame(() => grow(ta)); }
    return el;
  }
  function paintAll(){
    const host = $('pvBlocks'); if(!host || !S) return;
    const f = document.createDocumentFragment(); S.blocks.forEach(b => f.appendChild(blockEl(b)));
    host.textContent = ''; host.appendChild(f);
    paintTitle(); renumber(); chrome(); outline();
    if(state.pageJump && state.pageJump.pageId === S.id){
      const j = state.pageJump; state.pageJump = null;
      let target = j.block;
      if(!target && j.q){ const b = S.blocks.find(x => blockText(x).toLowerCase().includes(j.q.toLowerCase())); target = b && b.id; }
      if(target) requestAnimationFrame(() => jump(target));
    }else if(!reading() && !coarse() && S.blocks.length === 1 && !blockText(S.blocks[0]) && S.blocks[0].type === 'p'){
      const t = $('pvTitle'); if(t && !S.title) t.focus(); else focusBlock(S.blocks[0].id, 'end');
    }
  }
  function renumber(){
    const count = [0,0,0,0];
    S.blocks.forEach(b => {
      const lv = b.indent || 0;
      if(b.type === 'number'){
        count[lv]++; count.fill(0, lv + 1);
        const el = $('blk-' + b.id), m = el && el.querySelector('.blk-mark'); if(m) m.textContent = count[lv] + '.';
      }else if(b.type !== 'bullet') count.fill(0); else count.fill(0, lv);
    });
  }

  /* ================= HEADINGS: side panel, document map, scroll spy ================= */
  let outlineT = 0;
  function outline(){
    clearTimeout(outlineT);
    if(!S) return;
    const hs = blocksSummary(S.blocks).headings, toc = $('pvToc'), map = $('pvMap'), pv = $('pv');
    if(!toc || !map) return;
    pv.classList.toggle('no-heads', !hs.length);
    toc.innerHTML = tocHtml(hs);
    map.innerHTML = hs.map(h => `<button type="button" class="mk l${h.l}" data-pv="jump" data-b="${h.id}" aria-label="${escapeAttr(h.t)}"><i></i><span>${esc(h.t)}</span></button>`).join('');
    onScroll();
  }
  const tocHtml = hs => hs.length ? `<ul class="toc">${hs.map(h => `<li class="l${h.l}"><button type="button" data-pv="jump" data-b="${h.id}">${esc(h.t)}</button></li>`).join('')}</ul>` : '<p class="toc-none">Add a heading and it appears here.</p>';
  const outlineSoon = () => { clearTimeout(outlineT); outlineT = setTimeout(() => { outline(); chrome(); }, 350); };
  function jump(id){
    const el = $('blk-' + id); if(!el) return;
    el.scrollIntoView({behavior: REDUCED_MOTION.matches ? 'auto' : 'smooth', block:'start'});
    el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash');
  }
  function onScroll(){
    if(spyRaf) return;
    spyRaf = requestAnimationFrame(() => {
      spyRaf = 0; if(!S) return;
      const host = $('pvBlocks'); if(!host) return;
      const r = host.getBoundingClientRect();
      const max = document.documentElement.scrollHeight - innerHeight;
      const pct = max > 4 ? Math.min(1, Math.max(0, scrollY / max)) : 1;
      const bar = $('pvProg'); if(bar) bar.style.transform = `scaleX(${pct})`;
      let cur = '';
      for(const b of S.blocks){ if(!/^h[123]$/.test(b.type)) continue; const el = $('blk-' + b.id); if(!el) continue; if(!cur) cur = b.id; if(el.getBoundingClientRect().top < 160) cur = b.id; else break; }
      document.querySelectorAll('#pv [data-pv="jump"]').forEach(x => x.classList.toggle('on', x.dataset.b === cur));
      if(reading() && S.loaded && scrollY > 40 && r.bottom < innerHeight + 40) autoRead();
    });
  }
  function autoRead(){
    const meta = S && D.page(S.id); if(!meta || S.autoMarked || !canWrite()) return;
    if(((D.L.reading[meta.bookId] || {}).read || {})[S.id]) return;
    S.autoMarked = true; D.markRead(meta.bookId, S.id, true);
  }
  function armDwell(){                              // a short page that fits on screen counts as read after a few seconds
    clearTimeout(dwell);
    dwell = setTimeout(() => { const h = $('pvBlocks'); if(S && S.loaded && h && reading() && h.getBoundingClientRect().bottom < innerHeight && blocksSummary(S.blocks).words) autoRead(); }, 5000);
  }

  /* ================= CARET HELPERS ================= */
  const inOf = id => { const el = $('blk-' + id); return el && el.querySelector('.blk-in, .blk-rule'); };
  const isField = el => el && el.tagName === 'TEXTAREA';
  function focusBlock(id, pos){
    const el = inOf(id); if(!el) return;
    el.focus({preventScroll:false});
    if(isField(el)){ const n = pos === 'start' ? 0 : typeof pos === 'number' ? pos : el.value.length; el.setSelectionRange(n, n); return; }
    if(el.getAttribute('contenteditable') !== 'true') return;
    const r = document.createRange(), sel = getSelection();
    if(typeof pos === 'number'){
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let left = pos, n, done = false;
      while((n = w.nextNode())){ if(left <= n.length){ r.setStart(n, left); done = true; break; } left -= n.length; }
      if(!done){ r.selectNodeContents(el); r.collapse(false); }else r.collapse(true);
    }else{ r.selectNodeContents(el); r.collapse(pos === 'start'); }
    sel.removeAllRanges(); sel.addRange(r);
  }
  function caretParts(el){
    const sel = getSelection(); if(!sel.rangeCount) return null;
    const cur = sel.getRangeAt(0); if(!el.contains(cur.startContainer)) return null;
    const a = document.createRange(); a.selectNodeContents(el); a.setEnd(cur.startContainer, cur.startOffset);
    const b = document.createRange(); b.selectNodeContents(el); b.setStart(cur.endContainer, cur.endOffset);
    return {before: a, after: b, collapsed: cur.collapsed, offset: a.toString().length};
  }
  const rangeHtml = r => { const d = document.createElement('div'); d.appendChild(r.cloneContents()); return sanitize(d.innerHTML); };
  const emptyRange = r => { const d = document.createElement('div'); d.appendChild(r.cloneContents()); return !d.textContent.replace(/\u200b/g, '') && d.querySelectorAll('br').length === 0; };
  const atStart = el => { const c = caretParts(el); return !!(c && c.collapsed && !c.before.toString()); };
  const atEnd = el => { const c = caretParts(el); return !!(c && c.collapsed && !c.after.toString()); };

  /* ================= MODEL OPERATIONS ================= */
  const idx = id => S.blocks.findIndex(b => b.id === id);
  const get = id => S.blocks[idx(id)];
  function snap(kind, id){
    const key = kind + id, now = Date.now();
    if(kind === 'type' && S.lastSnapId === key && now - S.lastSnap < 900){ S.lastSnap = now; return; }
    S.lastSnap = now; S.lastSnapId = key; S.redo = [];
    S.undo.push({blocks: clone(S.blocks), title: S.title, focus: id}); if(S.undo.length > 80) S.undo.shift();
  }
  function history(dir){
    const from = dir < 0 ? S.undo : S.redo, to = dir < 0 ? S.redo : S.undo, st = from.pop(); if(!st) return;
    to.push({blocks: clone(S.blocks), title: S.title, focus: st.focus});
    S.blocks = st.blocks; S.title = st.title; S.lastSnapId = ''; touchModel(S); paintAll();
    if(st.focus && get(st.focus)) focusBlock(st.focus, 'end');
  }
  function insertAt(i, b, focus){
    S.blocks.splice(i, 0, b);
    const host = $('pvBlocks'), el = blockEl(b); host.insertBefore(el, host.children[i] || null);
    renumber(); touchModel(S); outlineSoon();
    if(focus !== false) focusBlock(b.id, 'start');
    return b;
  }
  function removeBlock(id, focusDir){
    const i = idx(id); if(i < 0) return;
    S.blocks.splice(i, 1); const el = $('blk-' + id); if(el) el.remove();
    if(!S.blocks.length) insertAt(0, newBlock('p'), false);
    renumber(); touchModel(S); outlineSoon();
    const n = S.blocks[Math.max(0, focusDir > 0 ? Math.min(i, S.blocks.length - 1) : i - 1)];
    if(n) focusBlock(n.id, focusDir > 0 ? 'start' : 'end');
  }
  function redraw(b, pos){
    const old = $('blk-' + b.id), el = blockEl(b); if(old) old.replaceWith(el);
    renumber(); outlineSoon(); if(pos !== undefined) focusBlock(b.id, pos);
  }
  function setType(id, type, pos){
    const b = get(id); if(!b) return;
    snap('struct', id);
    const text = b.type === 'code' ? (b.text || '') : null;
    if(type === 'divider'){
      if(blockText(b).trim()){ insertAt(idx(id) + 1, newBlock('divider'), false); insertAt(idx(id) + 2, newBlock('p')); return; }
      b.type = 'divider'; delete b.html; delete b.text; redraw(b); insertAt(idx(id) + 1, newBlock('p')); return;
    }
    if(type === 'code'){ b.text = text != null ? text : htmlToText(b.html); delete b.html; }
    else{ if(text != null) b.html = esc(text).replace(/\n/g, '<br>'); else b.html = b.html || ''; delete b.text; delete b.lang; }
    b.type = type;
    if(type !== 'todo') delete b.checked; else b.checked = !!b.checked;
    if(!LISTY.includes(type)) delete b.indent;
    if(type === 'callout') b.tone = b.tone || 'info'; else delete b.tone;
    if(type === 'link'){ const m = htmlToText(b.html).match(/https?:\/\/\S+/); b.url = b.url || (m ? m[0] : ''); } else delete b.url;
    touchModel(S); redraw(b, pos || 'end');
  }
  function indent(id, d){
    const b = get(id); if(!b || !LISTY.includes(b.type)) return false;
    const n = Math.max(0, Math.min(3, (b.indent || 0) + d)); if(n === (b.indent || 0)) return true;
    snap('struct', id); if(n) b.indent = n; else delete b.indent;
    const el = $('blk-' + id); el.style.setProperty('--ind', n); renumber(); touchModel(S); return true;
  }
  function moveBlock(id, to){
    const i = idx(id); to = Math.max(0, Math.min(S.blocks.length - 1, to)); if(i < 0 || i === to) return;
    snap('struct', id);
    const [b] = S.blocks.splice(i, 1); S.blocks.splice(to, 0, b);
    const host = $('pvBlocks'), el = $('blk-' + id); el.remove(); host.insertBefore(el, host.children[to] || null);
    renumber(); touchModel(S); outlineSoon();
  }
  function duplicate(id){
    const b = get(id); if(!b) return; snap('struct', id);
    insertAt(idx(id) + 1, {...clone(b), id: blockId()});
  }
  function split(id){
    const b = get(id), el = inOf(id), c = el && caretParts(el); if(!b || !c) return;
    const empty = !el.textContent.trim();
    if(empty && LISTY.includes(b.type)){ if(b.indent) indent(id, -1); else setType(id, 'p'); return; }
    if(empty && (b.type === 'quote' || b.type === 'callout')){ setType(id, 'p'); return; }
    snap('struct', id);
    if(c.collapsed && emptyRange(c.before) && !empty){ insertAt(idx(id), newBlock(LISTY.includes(b.type) ? b.type : 'p'), false); focusBlock(id, 'start'); return; }
    const head = rangeHtml(c.before), tail = rangeHtml(c.after).replace(/^<br>/, '');
    b.html = head.replace(/<br>$/, ''); el.innerHTML = b.html;
    const nb = newBlock(LISTY.includes(b.type) || (tail && /^h/.test(b.type)) ? b.type : 'p', tail);
    if(LISTY.includes(nb.type) && b.indent) nb.indent = b.indent;
    insertAt(idx(id) + 1, nb);
  }
  function backspaceAtStart(id){
    const b = get(id), i = idx(id); if(!b) return;
    if(b.indent){ indent(id, -1); return; }
    if(b.type !== 'p' && b.type !== 'code'){ setType(id, 'p', 'start'); return; }
    const prev = S.blocks[i - 1];
    if(!prev){ if(!blockText(b) && S.blocks.length > 1){ snap('struct', id); removeBlock(id, 1); } else { const t = $('pvTitle'); if(t) t.focus(); } return; }
    snap('struct', id);
    if(prev.type === 'divider'){ const keep = id; removeBlock(prev.id, -1); focusBlock(keep, 'start'); return; }
    if(!blockText(b)){ removeBlock(id, -1); return; }
    if(prev.type === 'code' || prev.type === 'link'){ focusBlock(prev.id, 'end'); return; }
    const at = htmlToText(prev.html).replace(/\n/g, '').length;
    prev.html = sanitize((prev.html || '') + (b.html || ''));
    S.blocks.splice(i, 1); $('blk-' + id).remove();
    touchModel(S); redraw(prev, at);
  }
  function neighbour(id, d){
    const n = S.blocks[idx(id) + d];
    if(n){ focusBlock(n.id, d < 0 ? 'end' : 'start'); return true; }
    if(d < 0){ const t = $('pvTitle'); if(t){ t.focus(); return true; } }
    return false;
  }
  /* markdown-style shortcuts typed at the start of a text block */
  function shortcuts(b, el){
    if(b.type !== 'p') return false;
    const t = el.textContent.replace(/\u00a0/g, ' ');
    const map = {'# ':'h1', '## ':'h2', '### ':'h3', '- ':'bullet', '* ':'bullet', '1. ':'number', '[] ':'todo', '[ ] ':'todo', '> ':'quote', '```':'code', '---':'divider'};
    const type = map[t]; if(!type) return false;
    b.html = ''; el.innerHTML = ''; setType(b.id, type, 'start'); return true;
  }

  /* ================= SLASH MENU ================= */
  function slashCheck(id, el){
    const c = caretParts(el); if(!c || !c.collapsed) return closeSlash();
    const m = c.before.toString().match(/(?:^|\s)\/([^\s/]{0,20})$/);
    if(!m) return closeSlash();
    openSlash(id, m[1].toLowerCase(), '/' + m[1]);
  }
  function openSlash(id, q, typed){
    const items = TYPES.filter(t => !q || (t[1] + ' ' + t[3]).toLowerCase().includes(q));
    if(!items.length) return closeSlash();
    if(!slash){
      slash = {el: document.createElement('div')}; slash.el.className = 'slash-menu'; slash.el.setAttribute('role', 'listbox'); slash.el.setAttribute('aria-label', 'Block types'); document.body.appendChild(slash.el);
      slash.el.addEventListener('pointerdown', e => { e.preventDefault(); const b = e.target.closest('[data-t]'); if(b) pickSlash(b.dataset.t); });
    }
    slash.id = id; slash.typed = typed; slash.items = items; slash.i = Math.min(slash.i || 0, items.length - 1);
    slash.el.innerHTML = items.map((t, i) => `<button type="button" role="option" data-t="${t[0]}" aria-selected="${i === slash.i}" class="${i === slash.i ? 'on' : ''}">${ic(t[2])}<span>${t[1]}</span></button>`).join('');
    const sel = getSelection(), r = sel.rangeCount && sel.getRangeAt(0).getBoundingClientRect(), box = (r && r.top) ? r : inOf(id).getBoundingClientRect();
    const h = slash.el.offsetHeight, vh = (window.visualViewport || {}).height || innerHeight;
    slash.el.style.left = Math.max(8, Math.min(box.left, innerWidth - slash.el.offsetWidth - 8)) + 'px';
    slash.el.style.top = (box.bottom + h + 8 > vh && box.top - h - 8 > 0 ? box.top - h - 8 : box.bottom + 8) + 'px';
    const on = slash.el.querySelector('.on'); if(on) on.scrollIntoView({block:'nearest'});
  }
  function closeSlash(){ if(slash){ slash.el.remove(); slash = null; } }
  function pickSlash(type){
    if(!slash) return;
    const id = slash.id, typed = slash.typed, el = inOf(id), b = get(id); closeSlash(); if(!b || !el) return;
    const c = caretParts(el);
    if(c){                                                    // remove the "/query" just typed
      const w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT); let n, left = c.offset;
      while((n = w.nextNode())){ if(left <= n.length) break; left -= n.length; }
      if(n && left >= typed.length) n.deleteData(left - typed.length, typed.length);
    }
    b.html = sanitize(el.innerHTML);
    if(!el.textContent.trim()) setType(id, type, 'start');
    else{ snap('struct', id); const nb = newBlock(type); if(type === 'callout') nb.tone = 'info'; insertAt(idx(id) + 1, nb, type !== 'divider'); if(type === 'divider') insertAt(idx(nb.id) + 1, newBlock('p')); touchModel(S); }
  }

  /* ================= INLINE FORMATTING ================= */
  const activeIn = () => { const sel = getSelection(); if(!sel.rangeCount) return null; const n = sel.getRangeAt(0).commonAncestorContainer; const el = (n.nodeType === 1 ? n : n.parentElement); return el && el.closest('#pvBlocks .blk-in[contenteditable="true"]'); };
  function commit(el){
    const id = el.closest('.blk').dataset.id, b = get(id); if(!b) return;
    b.html = sanitize(el.innerHTML); touchModel(S); outlineSoon();
  }
  function format(cmd, val){
    const el = activeIn(); if(!el) return;
    const id = el.closest('.blk').dataset.id;
    snap('struct', id);
    document.execCommand('styleWithCSS', false, false);
    if(cmd === 'color' || cmd === 'hl'){
      const attr = cmd === 'color' ? 'data-c' : 'data-hl', sel = getSelection(), r = sel.getRangeAt(0);
      let p = r.commonAncestorContainer; p = p.nodeType === 1 ? p : p.parentElement;
      const owner = p.closest('span[' + attr + ']');
      if(owner && el.contains(owner)){ if(val) owner.setAttribute(attr, val); else owner.removeAttribute(attr); }
      else{
        const frag = r.extractContents();
        frag.querySelectorAll('span[' + attr + ']').forEach(x => x.removeAttribute(attr));
        if(val){ const sp = document.createElement('span'); sp.setAttribute(attr, val); sp.appendChild(frag); r.insertNode(sp); r.selectNodeContents(sp); }
        else r.insertNode(frag);
        sel.removeAllRanges(); sel.addRange(r);
      }
    }else document.execCommand(cmd, false, val || null);
    commit(el);
  }
  function linkDialog(trigger){
    const el = activeIn(); if(!el) return;
    const sel = getSelection(), saved = sel.getRangeAt(0).cloneRange();
    const node = saved.commonAncestorContainer, a = (node.nodeType === 1 ? node : node.parentElement).closest('a');
    const id = el.closest('.blk').dataset.id;
    LibUI.form('Link', [{key:'url', label:'Address', value: a ? a.getAttribute('href') : '', max:500}], 'Apply', async v => {
      const b = get(id), host = inOf(id); if(!b || !host) return;
      const url = safeUrl(v.url);
      if(v.url && !url) throw new Error('Only web and email links are allowed.');
      setTimeout(() => {
        host.focus(); const s = getSelection(); s.removeAllRanges(); s.addRange(saved);
        snap('struct', id);
        if(a){ if(url) a.setAttribute('href', url); else a.replaceWith(...a.childNodes); }
        else if(url){ if(saved.collapsed) document.execCommand('insertHTML', false, `<a href="${escapeAttr(url)}">${esc(url)}</a>`); else document.execCommand('createLink', false, url); }
        commit(host);
      }, 40);
    });
  }
  const paletteHtml = () => `<div class="fmt-pal"><small>Text</small><div>${COLORS.map(c => `<button type="button" data-fmt="color" data-v="${c}" class="sw-c" data-c="${c}" aria-label="${c} text">A</button>`).join('')}<button type="button" data-fmt="color" data-v="" aria-label="Default colour">${ic('close')}</button></div>
    <small>Highlight</small><div>${MARKS.map(c => `<button type="button" data-fmt="hl" data-v="${c}" data-hl="${c}" aria-label="${c} highlight">A</button>`).join('')}<button type="button" data-fmt="hl" data-v="" aria-label="No highlight">${ic('close')}</button></div></div>`;
  const fmtButtons = () => [['bold','bold','Bold'],['italic','italic','Italic'],['underline','underline','Underline'],['strikeThrough','strike','Strikethrough'],['link','link','Link'],['palette','color','Text colour and highlight']]
    .map(([c, i, l]) => `<button type="button" data-fmt="${c}" aria-label="${l}" title="${l}">${ic(i)}</button>`).join('');
  function onFmt(e, host){
    const b = e.target.closest('[data-fmt]'); if(!b) return false;
    e.preventDefault();
    const f = b.dataset.fmt;
    if(f === 'palette'){ const p = host.querySelector('.fmt-pal'); if(p) p.hidden = !p.hidden; }
    else if(f === 'link') linkDialog(b);
    else format(f, b.dataset.v);
    return true;
  }
  function hideBubble(){ if(bubble){ bubble.remove(); bubble = null; } }
  function onSelection(){
    if(!S) return;
    const el = activeIn(), sel = getSelection();
    if(coarse() || !el || sel.isCollapsed){ if(bubble && !bubble.matches(':hover')) hideBubble(); return; }
    if(!bubble){
      bubble = document.createElement('div'); bubble.className = 'fmt-bubble'; bubble.setAttribute('role', 'toolbar'); bubble.setAttribute('aria-label', 'Formatting');
      bubble.innerHTML = `<div class="fmt-row">${fmtButtons()}</div>${paletteHtml()}`; bubble.querySelector('.fmt-pal').hidden = true;
      bubble.addEventListener('pointerdown', e => { e.preventDefault(); onFmt(e, bubble); });
      bubble.addEventListener('click', e => { if(e.detail === 0) onFmt(e, bubble); });     // keyboard activation
      document.body.appendChild(bubble);
    }
    const r = sel.getRangeAt(0).getBoundingClientRect();
    bubble.style.left = Math.max(8, Math.min(r.left + r.width / 2 - bubble.offsetWidth / 2, innerWidth - bubble.offsetWidth - 8)) + 'px';
    bubble.style.top = (r.top - bubble.offsetHeight - 8 > 60 ? r.top - bubble.offsetHeight - 8 : r.bottom + 8) + 'px';
  }
  document.addEventListener('selectionchange', onSelection);

  /* ---------- toolbar above the on-screen keyboard ---------- */
  function placeMobileBar(){
    if(!mbar) return;
    const vv = window.visualViewport;
    mbar.style.bottom = (vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0) + 'px';
  }
  function showMobileBar(){
    if(!coarse() || mbar || reading()) return;
    const b = (a, i, l) => `<button type="button" data-m="${a}" aria-label="${l}">${ic(i)}</button>`;
    mbar = document.createElement('div'); mbar.className = 'm-toolbar'; mbar.setAttribute('role', 'toolbar'); mbar.setAttribute('aria-label', 'Editor');
    mbar.innerHTML = `${paletteHtml()}<div class="m-row">${b('add','plus','Add block')}${b('turn','text','Change block type')}${fmtButtons()}${b('outdent','outdent','Outdent')}${b('indent','indent','Indent')}${b('up','arrow-up','Move block up')}${b('down','arrow-down','Move block down')}${b('dup','copy','Duplicate block')}${b('del','trash','Delete block')}${b('undo','undo','Undo')}${b('redo','redo','Redo')}${b('done','check','Done')}</div>`;
    mbar.querySelector('.fmt-pal').hidden = true;
    let sx = 0, sy = 0;
    mbar.addEventListener('pointerdown', e => { e.preventDefault(); sx = e.clientX; sy = e.clientY; });
    mbar.addEventListener('mousedown', e => e.preventDefault());
    mbar.addEventListener('pointerup', e => {
      if(Math.abs(e.clientX - sx) > 8 || Math.abs(e.clientY - sy) > 8) return;
      if(onFmt(e, mbar)) return;
      const m = e.target.closest('[data-m]'); if(!m) return;
      const blk = document.activeElement && document.activeElement.closest && document.activeElement.closest('.blk'), id = blk && blk.dataset.id;
      const a = m.dataset.m;
      if(a === 'done'){ document.activeElement.blur(); return; }
      if(a === 'undo') return history(-1);
      if(a === 'redo') return history(1);
      if(!id) return;
      if(a === 'add'){ snap('struct', id); insertAt(idx(id) + 1, newBlock('p')); }
      else if(a === 'turn') typeMenu(m, id);
      else if(a === 'indent') indent(id, 1); else if(a === 'outdent') indent(id, -1);
      else if(a === 'up' || a === 'down'){ moveBlock(id, idx(id) + (a === 'up' ? -1 : 1)); focusBlock(id, 'end'); }
      else if(a === 'dup') duplicate(id);
      else if(a === 'del'){ snap('struct', id); removeBlock(id, -1); }
    });
    document.body.appendChild(mbar); placeMobileBar();
    if(window.visualViewport){ visualViewport.addEventListener('resize', placeMobileBar); visualViewport.addEventListener('scroll', placeMobileBar); }
    document.body.classList.add('kb-open');
  }
  function removeMobileBar(){
    if(!mbar) return;
    if(window.visualViewport){ visualViewport.removeEventListener('resize', placeMobileBar); visualViewport.removeEventListener('scroll', placeMobileBar); }
    mbar.remove(); mbar = null; document.body.classList.remove('kb-open');
  }

  /* ================= MENUS ================= */
  function typeMenu(trigger, id){
    LibUI.menu(trigger, 'Turn into', TYPES.map(t => ({label: t[1], icon: t[2], run: () => { if(t[0] !== 'divider' || !blockText(get(id) || {type:'divider'}).trim()) setType(id, t[0]); else{ snap('struct', id); insertAt(idx(id) + 1, newBlock('divider'), false); } }})));
  }
  function blockMenu(trigger, id){
    const b = get(id), i = idx(id); if(!b) return;
    const items = [
      {label:'Turn into…', icon:'text', run: () => setTimeout(() => typeMenu(trigger, id), 0)},
      {label:'Add block below', icon:'plus', run: () => { snap('struct', id); insertAt(i + 1, newBlock('p')); }},
      {label:'Duplicate', icon:'copy', run: () => duplicate(id)},
      {label:'Move up', icon:'arrow-up', disabled: i === 0, run: () => moveBlock(id, i - 1)},
      {label:'Move down', icon:'arrow-down', disabled: i === S.blocks.length - 1, run: () => moveBlock(id, i + 1)}
    ];
    if(LISTY.includes(b.type)) items.push({label:'Indent', icon:'indent', run: () => indent(id, 1)}, {label:'Outdent', icon:'outdent', disabled: !b.indent, run: () => indent(id, -1)});
    items.push({label:'Delete', icon:'trash', danger:true, run: () => { snap('struct', id); removeBlock(id, -1); }});
    LibUI.menu(trigger, 'Block', items);
  }
  function pageMenu(trigger){
    const meta = D.page(S.id); if(!meta) return;
    const list = D.pagesOf(meta.chapterId), i = list.findIndex(p => p.id === meta.id);
    const swap = d => { const next = list.slice(); [next[i], next[i + d]] = [next[i + d], next[i]]; if(D.guard('reordering')) D.reorder('pages', next).catch(err => toastError(err, "We couldn't reorder that.")); };
    const items = [
      {label:'Export as Markdown', icon:'download', run: () => exportPage(meta)}
    ];
    if(canWrite()) items.unshift(
      {label:'Add page after', icon:'plus', run: () => pageAfter()},
      {label:'Duplicate page', icon:'copy', run: () => duplicatePage()},
      {label:'Move page up', icon:'arrow-up', disabled: i <= 0, run: () => swap(-1)},
      {label:'Move page down', icon:'arrow-down', disabled: i < 0 || i >= list.length - 1, run: () => swap(1)},
      {label:'Move to another chapter', icon:'folder', disabled: D.chaptersOf(meta.bookId).length < 2, run: () => LibUI.movePageForm(meta.id)},
      {label:'Undo', icon:'undo', disabled: !S.undo.length, run: () => history(-1)},
      {label:'Redo', icon:'redo', disabled: !S.redo.length, run: () => history(1)});
    if(canWrite()) items.push({label:'Delete page', icon:'trash', danger:true, run: () => LibUI.deletePage(meta.id)});
    LibUI.menu(trigger, 'Page', items);
  }
  function exportPage(meta){
    const md = '# ' + (S.title || 'Untitled page') + '\n\n' + blocksToMarkdown(S.blocks) + '\n';
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([md], {type:'text/markdown'}));
    a.download = (S.title || 'page').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 60) + '.md';
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  /* insert the new page right after this one */
  async function placeAfter(meta, newId){
    const list = D.pagesOf(meta.chapterId).filter(p => p.id !== newId), i = list.findIndex(p => p.id === meta.id);
    if(i < 0 || i === list.length - 1) return;
    list.splice(i + 1, 0, D.page(newId)); await D.reorder('pages', list);
  }
  let creating = false;
  async function pageAfter(){
    const meta = D.page(S.id); if(!meta || creating || !D.guard('adding a page')) return;
    creating = true;
    try{ const id = await D.createPage(meta.bookId, meta.chapterId, ''); await placeAfter(meta, id); state.pageMode = 'edit'; go('page', id); }
    catch(err){ toastError(err, "We couldn't add that page."); }
    finally{ creating = false; }
  }
  async function duplicatePage(){
    const meta = D.page(S.id); if(!meta || creating || !S.loaded || !D.guard('duplicating a page')) return;
    creating = true;
    const blocks = clone(S.blocks).map(b => ({...b, id: blockId()})), title = ((S.title || 'Untitled page') + ' (copy)').slice(0, 160);
    try{ const id = await writeCopy(meta, title, blocks); await placeAfter(meta, id); go('page', id); toast('Page duplicated.', {type:'success'}); }
    catch(err){ toastError(err, "We couldn't duplicate that page."); }
    finally{ creating = false; }
  }
  async function writeCopy(meta, title, blocks){
    const id = await D.createPage(meta.bookId, meta.chapterId, title), sum = blocksSummary(blocks), now = nowISO(), batch = db.batch();
    batch.set(D.col('pageContent').doc(id), {bookId: meta.bookId, blocks, rev: 2, updatedAt: now, by:'copy'});
    batch.set(D.col('pages').doc(id), {title, headings: sum.headings, excerpt: sum.excerpt, words: sum.words, rev: 2, updatedAt: now}, {merge:true});
    await withTimeout(batch.commit(), 15000);
    return id;
  }

  /* ================= CONFLICT / DELETED BANNER ================= */
  function banner(){
    const el = $('pvBanner'); if(!el || !S) return;
    if(S.gone){ el.hidden = false; el.innerHTML = `${ic('warning')}<p>This page was deleted. Your text is still on screen.</p><button type="button" class="btn btn-sm" data-pv="rescue">Save it as a new page</button>`; return; }
    if(!S.conflict){ el.hidden = true; el.textContent = ''; return; }
    el.hidden = false;
    el.innerHTML = `${ic('warning')}<p>This page was also changed somewhere else. You are looking at <b>your</b> version — nothing has been overwritten.</p>
      <button type="button" class="btn btn-sm btn-primary" data-pv="keepMine">Keep mine</button><button type="button" class="btn btn-sm" data-pv="useTheirs">Use the other version</button><button type="button" class="btn btn-sm" data-pv="saveCopy">Save mine as a copy</button>`;
  }
  function useTheirs(s){
    const r = s.conflict.remote; s.conflict = null; s.blocks = r.blocks; s.baseRev = r.rev; if(r.title !== undefined) s.title = r.title;
    s.dirty = false; s.dirtySince = 0; s.undo = []; s.redo = []; D.clearPageDraft(s.id); paintAll(); banner(); setStatus(s, 'saved');
  }
  async function rescue(deleted){
    const s = S; if(!s || creating) return;
    const meta = D.page(s.id), chapterId = meta ? meta.chapterId : (D.chaptersOf(s.bookId)[0] || {}).id;
    if(!chapterId){ toast('Add a chapter to the book first, then try again.'); return; }
    if(!D.guard('saving a copy')) return;
    creating = true;
    try{
      const id = await writeCopy({bookId: s.bookId, chapterId}, ((s.title || 'Untitled page') + ' (my copy)').slice(0, 160), clone(s.blocks));
      if(deleted){ discard(s.id); }else useTheirs(s);
      go('page', id);
    }catch(err){ toastError(err, "We couldn't save a copy."); }
    finally{ creating = false; }
  }

  /* ================= EVENTS ================= */
  function tocSheet(trigger){
    const meta = D.page(S.id), body = document.createElement('div'); body.className = 'uk-body toc-sheet';
    const hs = blocksSummary(S.blocks).headings;
    body.innerHTML = `<h4>On this page</h4>${tocHtml(hs)}<h4>In this book</h4>${D.chaptersOf(meta.bookId).map(c => `<div class="ts-ch">${esc(c.title)}</div>${D.pagesOf(c.id).map(p => `<button type="button" class="ts-pg${p.id === S.id ? ' on' : ''}" data-page-go="${escapeAttr(p.id)}">${esc(p.title || 'Untitled page')}</button>`).join('')}`).join('')}`;
    body.onclick = e => {
      const j = e.target.closest('[data-b]'), p = e.target.closest('[data-page-go]');
      if(j){ UK.close(); jump(j.dataset.b); }
      else if(p){ UK.close(); if(p.dataset.pageGo !== S.id) go('page', p.dataset.pageGo); }
    };
    UK.open(trigger, 'Contents', body, 'sel toc-pop');
  }
  function setMode(m){
    if(m === 'edit' && !canWrite()){ assertCanWrite('editing'); return; }
    state.pageMode = m;
    const root = $('pv'); root.classList.toggle('is-read', m === 'read');
    root.querySelectorAll('[data-pv="edit"],[data-pv="read"]').forEach(b => b.setAttribute('aria-pressed', String(b.dataset.pv === m)));
    $('pvTitle').readOnly = m === 'read';
    closeSlash(); hideBubble(); removeMobileBar();
    if(S.loaded) paintAll();
    armDwell();
  }
  function drag(handle, e){
    const id = handle.closest('.blk').dataset.id, host = $('pvBlocks');
    const y0 = e.clientY; let moved = false, to = idx(id), line = null;
    handle.setPointerCapture(e.pointerId);
    const move = ev => {
      if(!moved && Math.abs(ev.clientY - y0) < 6) return;
      if(!moved){ moved = true; $('blk-' + id).classList.add('dragging'); line = document.createElement('div'); line.className = 'drop-line'; document.body.appendChild(line); }
      const els = Array.from(host.children);
      let n = els.findIndex(el => { const r = el.getBoundingClientRect(); return ev.clientY < r.top + r.height / 2; });
      if(n < 0) n = els.length;
      const ref = els[n] ? els[n].getBoundingClientRect() : els[els.length - 1].getBoundingClientRect();
      line.style.top = (els[n] ? ref.top : ref.bottom) + 'px'; line.style.left = ref.left + 'px'; line.style.width = ref.width + 'px';
      to = n > idx(id) ? n - 1 : n;
      if(ev.clientY < 90) scrollBy(0, -12); else if(ev.clientY > innerHeight - 90) scrollBy(0, 12);
    };
    const up = ev => {
      handle.removeEventListener('pointermove', move); handle.removeEventListener('pointerup', up); handle.removeEventListener('pointercancel', up);
      if(line) line.remove();
      const el = $('blk-' + id); if(el) el.classList.remove('dragging');
      if(!moved){ if(ev.type === 'pointerup') blockMenu(handle, id); } else moveBlock(id, to);
    };
    handle.addEventListener('pointermove', move); handle.addEventListener('pointerup', up); handle.addEventListener('pointercancel', up);
  }
  function paste(e, id, el){
    const cd = e.clipboardData; if(!cd) return;
    const html = cd.getData('text/html'), text = cd.getData('text/plain');
    e.preventDefault();
    let parts = [];
    if(html){
      const t = document.createElement('template'); t.innerHTML = html;
      const found = t.content.querySelectorAll('h1,h2,h3,h4,p,li,blockquote,pre');
      found.forEach(n => {
        if(n.parentElement && n.parentElement.closest('li,blockquote,pre')) return;
        const tag = n.tagName;
        if(tag === 'PRE') parts.push(newBlock('code', n.textContent));
        else if(n.textContent.trim()) parts.push(newBlock(tag === 'H1' ? 'h1' : tag === 'H2' ? 'h2' : /^H/.test(tag) ? 'h3' : tag === 'LI' ? (n.parentElement && n.parentElement.tagName === 'OL' ? 'number' : 'bullet') : tag === 'BLOCKQUOTE' ? 'quote' : 'p', sanitize(n.innerHTML)));
      });
    }
    if(parts.length < 2){
      const lines = text.replace(/\r\n?/g, '\n').split('\n');
      if(lines.length < 2){ document.execCommand(html && parts.length ? 'insertHTML' : 'insertText', false, html && parts.length ? parts[0].html : text); return; }
      parts = []; let code = null;
      lines.forEach(line => {
        if(/^```/.test(line)){ if(code){ parts.push(newBlock('code', code.join('\n'))); code = null; } else code = []; return; }
        if(code){ code.push(line); return; }
        if(!line.trim()) return;
        const m = line.match(/^\s*(#{1,3}|[-*•]|\d+[.)]|>|\[[ xX]?\]|- \[[ xX]\])\s+(.*)$/);
        let type = 'p', body = line;
        if(m){ body = m[2]; const k = m[1]; type = k[0] === '#' ? 'h' + k.length : /^\d/.test(k) ? 'number' : k === '>' ? 'quote' : /\[/.test(k) ? 'todo' : 'bullet'; }
        const nb = newBlock(type, esc(body)); if(m && /\[[xX]\]/.test(m[1])) nb.checked = true; parts.push(nb);
      });
      if(code) parts.push(newBlock('code', code.join('\n')));
    }
    if(!parts.length) return;
    snap('struct', id);
    const b = get(id); let at = idx(id) + 1;
    parts.forEach(p => insertAt(at++, p, false));
    if(b && !blockText(b) && b.type === 'p') removeBlock(b.id, 1);
    focusBlock(parts[parts.length - 1].id, 'end');
  }
  function bind(root){
    const blkOf = t => { const b = t.closest && t.closest('.blk'); return b ? {id: b.dataset.id, node: b, b: get(b.dataset.id)} : null; };
    const title = root.querySelector('#pvTitle'), host = root.querySelector('#pvBlocks');
    title.addEventListener('input', () => {
      if(!S.loaded) return;
      snap('type', 'title'); if(/\n/.test(title.value)) title.value = title.value.replace(/\n/g, ' ');
      S.title = title.value; grow(title); touchModel(S);
    });
    title.addEventListener('keydown', e => { if(e.key === 'Enter' && !e.isComposing){ e.preventDefault(); if(S.blocks[0]) focusBlock(S.blocks[0].id, 'start'); } });

    root.addEventListener('click', e => {
      const a = e.target.closest('[data-pv]');
      if(!a){
        const link = e.target.closest('.blk-in a[href]');
        if(link && (reading() || e.ctrlKey || e.metaKey)){ e.preventDefault(); window.open(link.href, '_blank', 'noopener'); }
        return;
      }
      const act = a.dataset.pv, o = blkOf(a);
      if(act === 'back'){ const m = D.page(S.id); state.bookTab = 'contents'; go('shelf', m ? m.bookId : S.bookId); }
      else if(act === 'edit' || act === 'read') setMode(act);
      else if(act === 'toc') tocSheet(a);
      else if(act === 'focus'){ const on = document.body.classList.toggle('page-focus'); a.setAttribute('aria-pressed', String(on)); }
      else if(act === 'menu') pageMenu(a);
      else if(act === 'jump') jump(a.dataset.b);
      else if(act === 'reload'){ if(S.unsub){ S.unsub(); S.unsub = null; } subscribe(S); }
      else if(act === 'markRead'){ const m = D.page(S.id); if(m && D.guard('reading progress')){ S.autoMarked = true; D.markRead(m.bookId, m.id, a.getAttribute('aria-pressed') !== 'true'); } }
      else if(act === 'pageAfter') pageAfter();
      else if(act === 'keepMine'){ S.baseRev = S.conflict.remote.rev; S.conflict = null; banner(); S.status = ''; touchModel(S); save(S); }
      else if(act === 'useTheirs') useTheirs(S);
      else if(act === 'saveCopy') rescue(false);
      else if(act === 'rescue') rescue(true);
      else if(act === 'add'){
        if(!S.loaded || reading()) return;
        const last = S.blocks[S.blocks.length - 1];
        if(last && last.type === 'p' && !blockText(last)) focusBlock(last.id, 'end');
        else{ snap('struct', last.id); insertAt(S.blocks.length, newBlock('p')); }
      }
      else if(act === 'copy' && o){ const text = o.b.text || ''; (navigator.clipboard ? navigator.clipboard.writeText(text) : Promise.reject()).then(() => toast('Code copied.', {type:'success'}), () => toast('Could not copy.', {type:'error'})); }
      else if(act === 'check' && o){
        if(!canWrite() || !S.loaded) return;
        snap('struct', o.id); o.b.checked = !o.b.checked; o.node.classList.toggle('done', o.b.checked); a.setAttribute('aria-checked', String(o.b.checked)); touchModel(S);
      }
      else if(act === 'tone' && o){ snap('struct', o.id); o.b.tone = o.b.tone === 'info' ? 'tip' : o.b.tone === 'tip' ? 'warn' : 'info'; touchModel(S); redraw(o.b); }
      else if(act === 'handle' && e.detail === 0 && o) blockMenu(a, o.id);
    });

    host.addEventListener('pointerdown', e => { const h = e.target.closest('.blk-handle'); if(h && e.button === 0){ e.preventDefault(); drag(h, e); } });
    host.addEventListener('focusin', e => { if(e.target.matches('.blk-in')) showMobileBar(); });
    host.addEventListener('focusout', () => setTimeout(() => {
      const a = document.activeElement;
      if(!(a && a.closest && a.closest('#pvBlocks,.m-toolbar,.uk-pop,#libModal'))){ removeMobileBar(); closeSlash(); }
    }, 120));

    host.addEventListener('input', e => {
      const o = blkOf(e.target); if(!o || !o.b) return;
      const t = e.target;
      if(t.matches('.code-in')){ snap('type', o.id); o.b.text = t.value; grow(t); }
      else if(t.matches('.code-lang')){ o.b.lang = t.value.slice(0, 24); }
      else if(t.matches('.link-url')){ o.b.url = safeUrl(t.value); const go_ = o.node.querySelector('.link-go'); if(go_){ if(o.b.url) go_.setAttribute('href', o.b.url); else go_.removeAttribute('href'); } }
      else if(t.matches('.blk-in')){
        snap('type', o.id);
        if(t.innerHTML === '<br>') t.innerHTML = '';                 // lets the placeholder come back
        o.b.html = sanitize(t.innerHTML);
        if(!e.isComposing && shortcuts(o.b, t)) return;
        slashCheck(o.id, t);
      }
      touchModel(S);
      if(/^h[123]$/.test(o.b.type)) outlineSoon();
    });
    host.addEventListener('compositionend', e => { const o = blkOf(e.target); if(o && o.b && e.target.matches('[contenteditable]')){ o.b.html = sanitize(e.target.innerHTML); if(!shortcuts(o.b, e.target)) slashCheck(o.id, e.target); } });
    host.addEventListener('change', e => { if(e.target.matches('.link-url')){ const o = blkOf(e.target); if(o){ e.target.value = o.b.url || ''; redraw(o.b); } } });

    host.addEventListener('beforeinput', e => {
      const o = blkOf(e.target); if(!o || !o.b || !e.target.matches('[contenteditable]')) return;
      if(e.inputType === 'historyUndo'){ e.preventDefault(); history(-1); }
      else if(e.inputType === 'historyRedo'){ e.preventDefault(); history(1); }
      else if(e.inputType === 'insertParagraph'){ e.preventDefault(); if(slash) pickSlash(slash.items[slash.i][0]); else split(o.id); }
      else if(e.inputType === 'deleteContentBackward' && !e.isComposing && atStart(e.target)){ e.preventDefault(); backspaceAtStart(o.id); }
    });

    host.addEventListener('keydown', e => {
      const o = blkOf(e.target); if(!o || !o.b || e.isComposing || e.keyCode === 229) return;
      const t = e.target, mod = e.ctrlKey || e.metaKey, k = e.key.toLowerCase();
      const stop = () => { e.preventDefault(); e.stopPropagation(); };
      if(slash && !mod){
        if(e.key === 'ArrowDown' || e.key === 'ArrowUp'){ stop(); slash.i = (slash.i + (e.key === 'ArrowDown' ? 1 : -1) + slash.items.length) % slash.items.length; openSlash(slash.id, slash.typed.slice(1).toLowerCase(), slash.typed); return; }
        if(e.key === 'Enter' || e.key === 'Tab'){ stop(); pickSlash(slash.items[slash.i][0]); return; }
        if(e.key === 'Escape'){ stop(); closeSlash(); return; }
      }
      if(reading()) return;
      if(mod && k === 'z'){ stop(); history(e.shiftKey ? 1 : -1); return; }
      if(mod && k === 'y'){ stop(); history(1); return; }
      if(mod && k === 's'){ stop(); save(S); return; }
      if(mod && e.shiftKey && k === 'd'){ stop(); duplicate(o.id); return; }
      if(e.altKey && e.shiftKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')){ stop(); moveBlock(o.id, idx(o.id) + (e.key === 'ArrowUp' ? -1 : 1)); focusBlock(o.id, 'end'); return; }
      if(t.matches('.blk-rule')){
        if(e.key === 'Backspace' || e.key === 'Delete'){ stop(); snap('struct', o.id); removeBlock(o.id, -1); }
        else if(e.key === 'Enter'){ stop(); snap('struct', o.id); insertAt(idx(o.id) + 1, newBlock('p')); }
        else if(e.key === 'ArrowUp' || e.key === 'ArrowDown'){ stop(); neighbour(o.id, e.key === 'ArrowUp' ? -1 : 1); }
        return;
      }
      if(t.matches('.code-in')){
        if(mod && e.key === 'Enter'){ stop(); snap('struct', o.id); insertAt(idx(o.id) + 1, newBlock('p')); }
        else if(e.key === 'Backspace' && !t.value){ stop(); snap('struct', o.id); removeBlock(o.id, -1); }
        else if(e.key === 'Tab' && !e.shiftKey){ stop(); t.setRangeText('  ', t.selectionStart, t.selectionEnd, 'end'); o.b.text = t.value; touchModel(S); }
        else if(e.key === 'ArrowUp' && t.selectionStart === 0){ stop(); neighbour(o.id, -1); }
        else if(e.key === 'ArrowDown' && t.selectionStart === t.value.length){ stop(); neighbour(o.id, 1); }
        return;
      }
      if(!t.matches('[contenteditable]')) return;
      if(mod && k === 'k'){ stop(); linkDialog(t); return; }
      if(mod && (k === 'b' || k === 'i' || k === 'u')){ stop(); format({b:'bold', i:'italic', u:'underline'}[k]); return; }
      if(mod && e.shiftKey && k === 'x'){ stop(); format('strikeThrough'); return; }
      if(e.key === 'Enter' && e.shiftKey){ stop(); snap('struct', o.id); document.execCommand('insertLineBreak'); commit(t); return; }
      if(e.key === 'Enter' && !mod){ stop(); split(o.id); return; }
      if(e.key === 'Backspace' && atStart(t)){ stop(); backspaceAtStart(o.id); return; }
      if(e.key === 'Delete' && atEnd(t)){
        const n = S.blocks[idx(o.id) + 1]; if(!n) return;
        stop();
        if(n.type === 'divider' || !blockText(n)){ snap('struct', o.id); removeBlock(n.id, -1); }
        else if(n.type !== 'code' && n.type !== 'link'){ snap('struct', o.id); const at = t.textContent.length; o.b.html = sanitize((o.b.html || '') + n.html); S.blocks.splice(idx(n.id), 1); $('blk-' + n.id).remove(); touchModel(S); redraw(o.b, at); }
        return;
      }
      if(e.key === 'Tab'){ if(indent(o.id, e.shiftKey ? -1 : 1)) stop(); return; }
      if((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey && !mod){
        const sel = getSelection(); if(!sel.rangeCount) return;
        const r = sel.getRangeAt(0).getClientRects()[0], box = t.getBoundingClientRect(), lh = parseFloat(getComputedStyle(t).lineHeight) || 24;
        const edge = !r || (e.key === 'ArrowUp' ? r.top - box.top < lh * .7 : box.bottom - r.bottom < lh * .7);
        if(edge && neighbour(o.id, e.key === 'ArrowUp' ? -1 : 1)) stop();
        return;
      }
      if(e.key === 'ArrowLeft' && atStart(t)){ if(neighbour(o.id, -1)) stop(); }
      else if(e.key === 'ArrowRight' && atEnd(t)){ if(neighbour(o.id, 1)) stop(); }
    });

    host.addEventListener('paste', e => { const o = blkOf(e.target); if(o && o.b && e.target.matches('[contenteditable]')) paste(e, o.id, e.target); });
    host.addEventListener('drop', e => e.preventDefault());     // dropped HTML would bypass the sanitiser
  }
  document.addEventListener('keydown', e => {
    if(e.key === 'Escape' && document.body.classList.contains('page-focus') && !document.querySelector('.modal-backdrop.show')) document.body.classList.remove('page-focus');
  });

  return {view, mount, isMounted, leave, reset, onData, discard, sanitize, normalise};
})();
window.PageEditor = PageEditor;
