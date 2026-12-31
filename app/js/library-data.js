/* Library data layer: Subject → Book → Chapter → Page.
   Books stay in users/{uid}/books (the existing shelf). Everything else is new,
   flat collections under the same user document, so the existing security rule
   match /users/{uid}/{sub=**} covers them. Page text lives in pageContent/{id}
   and is read only when a page is opened or searched. */
const LIB_COLLECTIONS = ['subjects','chapters','pages','pageContent','reading'];
const PAGE_MAX_BYTES = 800000;                       // Firestore documents are capped at 1 MiB

const LibData = (function(){
  let unsubs = [], uidOwner = null, timer = null;
  const L = {subjects:[], chapters:[], pages:[], reading:{}, loaded:{}, error:null};

  const col = n => userDocRef().collection(n);
  const byOrder = (a, b) => (a.order - b.order) || String(a.createdAt).localeCompare(String(b.createdAt));
  const str = (v, n) => String(v == null ? '' : v).slice(0, n);
  const num = v => typeof v === 'number' && isFinite(v) ? v : 0;

  const NORM = {
    subjects: (id, d) => ({id, name: str(d.name, 60) || 'Untitled', description: str(d.description, 240), color: d.color || 'teal', icon: d.icon || 'book', order: num(d.order), createdAt: d.createdAt || '', updatedAt: d.updatedAt || ''}),
    chapters: (id, d) => ({id, bookId: d.bookId || '', title: str(d.title, 120), description: str(d.description, 300), order: num(d.order), createdAt: d.createdAt || '', updatedAt: d.updatedAt || ''}),
    pages: (id, d) => ({id, bookId: d.bookId || '', chapterId: d.chapterId || '', title: str(d.title, 160), order: num(d.order), headings: Array.isArray(d.headings) ? d.headings : [], excerpt: str(d.excerpt, 240), words: num(d.words), rev: num(d.rev), createdAt: d.createdAt || '', updatedAt: d.updatedAt || ''})
  };

  function ready(){ return ['subjects','chapters','pages','reading'].every(k => L.loaded[k]); }
  function changed(){ if(window.LibUI) LibUI.onData(); }

  /* Listeners start the first time a library screen (or search) needs them, not at sign-in. */
  function attach(){
    if(!state.user || uidOwner === state.user.uid) return;
    detach(); uidOwner = state.user.uid;
    const fail = err => { reportError(err, 'library listener'); L.error = err; Object.assign(L.loaded, {subjects:true, chapters:true, pages:true, reading:true}); changed(); };
    ['subjects','chapters','pages'].forEach(name => {
      unsubs.push(col(name).onSnapshot(snap => {
        L[name] = snap.docs.map(d => NORM[name](d.id, d.data() || {})).sort(byOrder);
        L.loaded[name] = true; L.error = null; changed();
      }, fail));
    });
    unsubs.push(col('reading').onSnapshot(snap => {
      L.reading = {}; snap.docs.forEach(d => { L.reading[d.id] = d.data() || {}; });
      L.loaded.reading = true; changed();
    }, fail));
    clearTimeout(timer);
    timer = setTimeout(() => { if(!ready()){ L.error = L.error || {code:'timeout'}; Object.assign(L.loaded, {subjects:true, chapters:true, pages:true, reading:true}); changed(); } }, 12000);
  }
  function detach(){
    unsubs.forEach(u => { try{ u(); }catch(e){} }); unsubs = []; uidOwner = null; clearTimeout(timer);
    L.subjects = []; L.chapters = []; L.pages = []; L.reading = {}; L.loaded = {}; L.error = null;
  }
  function retry(){ detach(); attach(); changed(); }

  /* ---------- selectors ---------- */
  const subject = id => L.subjects.find(s => s.id === id) || null;
  const chapter = id => L.chapters.find(c => c.id === id) || null;
  const page = id => L.pages.find(p => p.id === id) || null;
  const chaptersOf = bookId => L.chapters.filter(c => c.bookId === bookId).sort(byOrder);
  const pagesOf = chapterId => L.pages.filter(p => p.chapterId === chapterId).sort(byOrder);
  const orderedPages = bookId => chaptersOf(bookId).reduce((a, c) => a.concat(pagesOf(c.id)), []);
  const booksOf = subjectId => (state.books || []).filter(b => (b.subjectId || '') === subjectId);
  function subjectIdOf(book){ return book && book.subjectId && subject(book.subjectId) ? book.subjectId : ''; }
  function progress(pages){
    const total = pages.length;
    const read = pages.filter(p => ((L.reading[p.bookId] || {}).read || {})[p.id]).length;
    return {total, read, pct: total ? Math.round(read * 100 / total) : 0};
  }
  function bookUpdatedAt(b){
    let t = b.updatedAt || b.createdAt || '';
    L.pages.forEach(p => { if(p.bookId === b.id && p.updatedAt > t) t = p.updatedAt; });
    L.chapters.forEach(c => { if(c.bookId === b.id && c.updatedAt > t) t = c.updatedAt; });
    return t;
  }
  function subjectUpdatedAt(s){ return booksOf(s.id).reduce((t, b) => { const u = bookUpdatedAt(b); return u > t ? u : t; }, s.updatedAt || s.createdAt || ''); }

  /* ---------- writes ---------- */
  function guard(what){
    if(!assertCanWrite(what)) return false;
    if(!NET.online){ toast("You're offline — this change was not saved.", {type:'error'}); return false; }
    return true;
  }
  const newId = name => col(name).doc().id;
  const nextOrder = list => list.reduce((m, x) => Math.max(m, x.order), 0) + 1000;
  async function commitOps(ops){
    for(let i = 0; i < ops.length; i += 400){
      const batch = db.batch();
      ops.slice(i, i + 400).forEach(o => o[0] === 'del' ? batch.delete(o[1]) : batch.set(o[1], o[2], {merge:true}));
      await withTimeout(batch.commit(), 20000);
    }
  }
  function stamp(data, isNew){
    const now = nowISO();
    data.updatedAt = now;
    if(isNew){ data.createdAt = now; data.schemaVersion = APP.schemaVersion; }
    return data;
  }
  async function saveSubject(id, fields){
    const isNew = !id; id = id || newId('subjects');
    const data = stamp({...fields}, isNew);
    if(isNew) data.order = nextOrder(L.subjects);
    await withTimeout(col('subjects').doc(id).set(data, {merge:true}), 15000);
    return id;
  }
  /* Books are never deleted with their subject: they move to the General shelf. */
  async function deleteSubject(id){
    const snap = await col('books').where('subjectId', '==', id).get();
    const ops = snap.docs.map(d => ['set', d.ref, {subjectId:'', updatedAt: nowISO()}]);
    ops.push(['del', col('subjects').doc(id)]);
    await commitOps(ops);
  }
  async function setBookSubject(bookId, subjectId){
    await withTimeout(col('books').doc(bookId).set({subjectId: subjectId || '', updatedAt: nowISO()}, {merge:true}), 15000);
  }
  async function saveChapter(id, bookId, fields){
    const isNew = !id; id = id || newId('chapters');
    const data = stamp({...fields, bookId}, isNew);
    if(isNew) data.order = nextOrder(chaptersOf(bookId));
    await withTimeout(col('chapters').doc(id).set(data, {merge:true}), 15000);
    return id;
  }
  async function createPage(bookId, chapterId, title){
    const id = newId('pages'), now = nowISO();
    const meta = stamp({bookId, chapterId, title: str(title, 160), order: nextOrder(pagesOf(chapterId)), headings:[], excerpt:'', words:0, rev:1}, true);
    const batch = db.batch();
    batch.set(col('pages').doc(id), meta);
    batch.set(col('pageContent').doc(id), {bookId, blocks: [{id: blockId(), type:'p', html:''}], rev:1, updatedAt: now, by:'create'});
    await withTimeout(batch.commit(), 15000);
    // The snapshot listener normally delivers this at once; add it now so the page can open immediately.
    if(!page(id)) L.pages.push(NORM.pages(id, meta));
    return id;
  }
  /* list = documents in their new order */
  async function reorder(name, list){ await commitOps(list.map((x, i) => ['set', col(name).doc(x.id), {order: (i + 1) * 1000}])); }
  async function movePage(pageId, chapterId){
    await withTimeout(col('pages').doc(pageId).set({chapterId, order: nextOrder(pagesOf(chapterId)), updatedAt: nowISO()}, {merge:true}), 15000);
  }
  async function deletePage(id){
    const p = page(id), ops = [['del', col('pages').doc(id)], ['del', col('pageContent').doc(id)]];
    await commitOps(ops);
    if(p && ((L.reading[p.bookId] || {}).read || {})[id]) markRead(p.bookId, id, false);
    clearPageDraft(id);
  }
  async function deleteChapter(id){
    const snap = await col('pages').where('chapterId', '==', id).get();
    const ops = [];
    snap.docs.forEach(d => { ops.push(['del', d.ref], ['del', col('pageContent').doc(d.id)]); clearPageDraft(d.id); });
    ops.push(['del', col('chapters').doc(id)]);
    await commitOps(ops);
  }
  async function bookContentCounts(bookId){
    const [c, p] = await Promise.all([col('chapters').where('bookId', '==', bookId).get(), col('pages').where('bookId', '==', bookId).get()]);
    return {chapters: c.docs, pages: p.docs};
  }
  async function deleteBookContents(bookId){
    const {chapters, pages} = await bookContentCounts(bookId);
    const ops = [];
    pages.forEach(d => { ops.push(['del', d.ref], ['del', col('pageContent').doc(d.id)]); clearPageDraft(d.id); });
    chapters.forEach(d => ops.push(['del', d.ref]));
    ops.push(['del', col('reading').doc(bookId)]);
    await commitOps(ops);
  }

  /* ---------- reading progress (never blocks the reader, failures are only logged) ---------- */
  function touch(bookId, pageId){
    if(!state.user || !bookId || !NET.online) return;
    const data = {lastOpenedAt: nowISO()};
    if(pageId) data.lastPageId = pageId;
    col('reading').doc(bookId).set(data, {merge:true}).catch(err => reportError(err, 'reading'));
  }
  function markRead(bookId, pageId, on){
    if(!state.user || !bookId) return;
    const val = on ? nowISO() : firebase.firestore.FieldValue.delete();
    col('reading').doc(bookId).set({read: {[pageId]: val}}, {merge:true}).catch(err => reportError(err, 'reading'));
  }

  /* ---------- page content (on demand, cached by revision for search and export) ---------- */
  const contentCache = new Map();
  async function allContent(){
    const snap = await withTimeout(col('pageContent').get(), 25000);
    snap.docs.forEach(d => contentCache.set(d.id, d.data() || {}));
    return contentCache;
  }
  function staleContent(){ return L.pages.some(p => !contentCache.has(p.id) || (contentCache.get(p.id).rev || 0) < p.rev); }
  async function loadForExport(){
    const [s, b, c, p, r] = await withTimeout(Promise.all(['subjects','books','chapters','pages','reading'].map(n => col(n).get())), 25000);
    const content = await allContent();
    const rows = snap => snap.docs.map(d => ({id: d.id, ...d.data()}));
    return {subjects: rows(s), books: rows(b), chapters: rows(c), pages: rows(p).map(x => ({...x, blocks: (content.get(x.id) || {}).blocks || []})), reading: rows(r)};
  }

  /* ---------- local drafts ---------- */
  const draftKey = id => 'journalos_pagedraft_' + (state.user ? state.user.uid : 'anon') + '_' + id;
  function readPageDraft(id){ try{ return JSON.parse(localStorage.getItem(draftKey(id))); }catch(e){ return null; } }
  function writePageDraft(id, d){ try{ localStorage.setItem(draftKey(id), JSON.stringify(d)); return true; }catch(e){ return false; } }
  function clearPageDraft(id){ try{ localStorage.removeItem(draftKey(id)); }catch(e){} }
  function clearAllDrafts(){
    try{
      const pre = 'journalos_pagedraft_' + (state.user ? state.user.uid : 'anon') + '_';
      Object.keys(localStorage).filter(k => k.startsWith(pre)).forEach(k => localStorage.removeItem(k));
    }catch(e){}
  }

  return {L, col, attach, detach, retry, ready, subject, chapter, page, chaptersOf, pagesOf, orderedPages, booksOf, subjectIdOf, progress,
    bookUpdatedAt, subjectUpdatedAt, guard, saveSubject, deleteSubject, setBookSubject, saveChapter, createPage, reorder, movePage,
    deletePage, deleteChapter, deleteBookContents, bookContentCounts, touch, markRead, allContent, staleContent, contentCache, loadForExport,
    readPageDraft, writePageDraft, clearPageDraft, clearAllDrafts};
})();

/* ---------- block helpers shared by the editor, search and export ---------- */
function blockId(){ return 'b' + Math.random().toString(36).slice(2, 10); }
function htmlToText(html){
  if(!html) return '';
  const t = document.createElement('template'); t.innerHTML = String(html).replace(/<br\s*\/?>/gi, '\n');
  return t.content.textContent || '';
}
function blockText(b){ return b.type === 'code' ? (b.text || '') : b.type === 'divider' ? '' : htmlToText(b.html); }
function blocksSummary(blocks){
  const headings = [], parts = [];
  (blocks || []).forEach(b => {
    const t = blockText(b).trim();
    if(t) parts.push(t);
    if(/^h[123]$/.test(b.type) && t && headings.length < 100) headings.push({id: b.id, l: +b.type[1], t: t.slice(0, 120)});
  });
  const all = parts.join(' ').replace(/\s+/g, ' ').trim();
  return {headings, excerpt: all.slice(0, 200), words: all ? all.split(' ').length : 0};
}
function blocksToMarkdown(blocks){
  let n = 0;
  return (blocks || []).map(b => {
    const pad = '  '.repeat(b.indent || 0), t = blockText(b);
    if(b.type !== 'number') n = 0;
    switch(b.type){
      case 'h1': return '# ' + t;
      case 'h2': return '## ' + t;
      case 'h3': return '### ' + t;
      case 'bullet': return pad + '- ' + t;
      case 'number': return pad + (++n) + '. ' + t;
      case 'todo': return pad + '- [' + (b.checked ? 'x' : ' ') + '] ' + t;
      case 'quote': return t.split('\n').map(l => '> ' + l).join('\n');
      case 'callout': return '> **Note:** ' + t.replace(/\n/g, '\n> ');
      case 'divider': return '---';
      case 'code': return '```' + (b.lang || '') + '\n' + t + '\n```';
      case 'link': return '[' + (t || b.url || '') + '](' + (b.url || '') + ')';
      default: return t;
    }
  }).join('\n\n');
}
