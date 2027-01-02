/* JournalOS Library bar: one header + one toolbar shared by every Library view
   (List, Grid, Calendar, Shelf). Search, filter and sort behave the same
   everywhere. It only reads and writes state.filters / state.libSort /
   state.shelf*, which already existed, so no data changes. */
(function(){
  'use strict';

  const VIEWS = [['list','List','list'],['grid','Grid','grid'],['calendar','Calendar','calendar'],['shelf','Shelf','books']];
  const LAYOUT_KEY = 'journalos.libraryLayout';
  const SHOW = [['all','All books'],['filled','With entries'],['empty','Empty books']];
  const SHELF_SORT = [['default','Shelf order'],['name','Name A–Z'],['entries','Most entries'],['recent','Recently written']];
  const DATE_PRESETS = [['','Any time'],['today','Today'],['7d','7 days'],['30d','30 days'],['month','This month'],['year','This year']];
  const esc = s => escapeHtml(String(s == null ? '' : s));
  const att = s => escapeAttr(String(s == null ? '' : s));
  const narrow = () => matchMedia('(max-width:700px)').matches;

  function layout(){
    if(!state.libLayout){
      let v = null; try{ v = localStorage.getItem(LAYOUT_KEY); }catch(e){}
      state.libLayout = v === 'grid' ? 'grid' : 'list';
    }
    return state.libLayout;
  }
  const current = () => state.view === 'timeline' ? layout() : state.view;
  const isShelf = () => state.view === 'shelf';
  const query = () => isShelf() ? (state.shelfQ || '') : (state.filters.q || '');

  function setView(v){
    close();
    if(v === 'list' || v === 'grid'){
      state.libLayout = v; try{ localStorage.setItem(LAYOUT_KEY, v); }catch(e){}
      if(state.view !== 'timeline') go('timeline'); else render();
    }else if(state.view !== v) go(v);
  }

  /* ---------- header ---------- */
  function countLabel(){
    const all = (state.entries || []).filter(e => !e.archived).length;
    if(!state.loaded.entries) return 'Loading your journals…';
    if(!isLibraryFiltered(state.filters)) return `${all} ${all === 1 ? 'entry' : 'entries'}`;
    const n = results(state.filters).length;
    return `${n} of ${all} entries`;
  }
  function header(opts){
    const o = opts || {};
    const actions = o.actions != null ? o.actions
      : `<button type="button" class="btn btn-primary lh-new" onclick="go('write')">${ic('plus')}<span>New entry</span></button>`;
    return `<header class="lh"><div class="lh-t"><h1>Journal Library</h1><p class="lh-count" id="lhCount">${esc(o.sub != null ? o.sub : countLabel())}</p></div>${actions ? `<div class="lh-actions">${actions}</div>` : ''}</header>`;
  }

  /* ---------- toolbar ---------- */
  function badgeCount(){
    if(isShelf()) return (state.shelfShow || 'all') !== 'all' ? 1 : 0;
    return countLibraryFilters(state.filters);
  }
  function sortLabel(){
    const list = isShelf() ? SHELF_SORT : LIB_SORTS, k = isShelf() ? (state.shelfSort || 'default') : libSortKey();
    return (list.find(s => s[0] === k) || list[0])[1];
  }
  const sortIsDefault = () => isShelf() ? (state.shelfSort || 'default') === 'default' : libSortKey() === 'newest';

  function chips(){
    const out = [], f = state.filters, add = (key, label) => out.push(`<button type="button" class="chip-x" data-lbar="unset" data-k="${key}" aria-label="Remove filter: ${att(label)}"><span>${esc(label)}</span>${ic('x')}</button>`);
    if(isShelf()){
      if((state.shelfShow || 'all') !== 'all') add('shelfShow', SHOW.find(s => s[0] === state.shelfShow)[1]);
    }else{
      if(f.mood) add('mood', f.mood === '__none' ? 'No mood' : moodInfo(f.mood).label);
      if(f.tag) add('tag', '#' + f.tag);
      if(f.book){ const b = getBook(f.book); add('book', b ? b.title : 'Book'); }
      if(f.dateFrom || f.dateTo) add('date', (f.dateFrom ? fmtDate(f.dateFrom, {day:'numeric', month:'short'}) : 'Start') + ' – ' + (f.dateTo ? fmtDate(f.dateTo, {day:'numeric', month:'short'}) : 'Today'));
      if(f.archived !== 'active') add('archived', f.archived === 'archived' ? 'Archived' : 'Active + archived');
      if(f.favOnly) add('favOnly', 'Favorites');
      if(f.importantOnly) add('importantOnly', 'Important');
      if(f.notesOnly) add('notesOnly', 'Has notes');
    }
    if(out.length > 1) out.push('<button type="button" class="chip-clear" data-lbar="clear">Clear all</button>');
    /* On phones the search box folds away after typing; the words stay visible here. */
    const q = query();
    if(q && !state.libSearchOpen && narrow()) out.unshift(`<button type="button" class="chip-x" data-lbar="closeSearch" aria-label="Clear search: ${att(q)}"><span>“${esc(q)}”</span>${ic('x')}</button>`);
    return out.join('');
  }

  function toolbar(){
    const cur = current(), q = query(), searching = !!(state.libSearchOpen || (q && !narrow())), n = badgeCount();
    const seg = `<div class="seg" role="tablist" aria-label="Library view">${VIEWS.map(([v,l,i]) =>
      `<button type="button" role="tab" aria-selected="${v === cur}" class="seg-b${v === cur ? ' on' : ''}" data-lbar="view" data-v="${v}" title="${l} view">${ic(i)}<span>${l}</span></button>`).join('')}</div>`;
    const ph = isShelf() ? 'Search subjects, books, pages' : 'Search titles, text, tags';
    return `<div class="lbar${searching ? ' is-searching' : ''}" id="lbar" data-chrome-bar>
      <div class="lbar-row">
        ${seg}
        <div class="lbar-search" role="search">${ic('search')}<input type="search" id="lbarQ" value="${att(q)}" placeholder="${ph}" aria-label="${ph}" autocomplete="off" enterkeyhint="search"><button type="button" class="tool sm" data-lbar="closeSearch" aria-label="Close search">${ic('x')}</button></div>
        <div class="lbar-tools">
          <button type="button" class="tool tool-search${q && !searching ? ' on' : ''}" data-lbar="search" aria-label="Search" aria-expanded="${searching}" title="Search">${ic('search')}</button>
          <button type="button" class="tool${n ? ' on' : ''}" data-lbar="filter" aria-haspopup="dialog" aria-label="Filter${n ? ', ' + n + ' active' : ''}" title="Filter">${ic('filter')}${n ? `<b class="tool-n">${n}</b>` : ''}</button>
          <button type="button" class="tool${sortIsDefault() ? '' : ' on'}" data-lbar="sort" aria-haspopup="dialog" aria-label="Sort: ${att(sortLabel())}" title="Sort: ${att(sortLabel())}">${ic('sort')}</button>
        </div>
      </div>
      <div class="lbar-chips" id="lbarChips">${chips()}</div>
    </div>`;
  }

  /* ---------- results (List and Grid) ---------- */
  function results(f){
    return libSortList(libSearch(applyFilters(state.entries, f), f.q), libSortKey()).slice();
  }
  function gridHtml(list){
    return `<div class="egrid">${list.map(e => {
      const m = hasMood(e.mood) ? moodInfo(e.mood) : null;
      return `<button type="button" class="ecard" style="--c:${m ? moodDotColor(e.mood) : 'var(--accent)'}" onclick="go('write','${att(e.id)}')">
        <span class="ec-top"><span class="ec-date">${esc(fmtDate(e.date, {day:'numeric', month:'short', year: e.date.slice(0,4) === todayISO().slice(0,4) ? undefined : 'numeric'}))}</span>
        <span class="ec-flags">${e.important ? ic('pin') : ''}${e.favorite ? ic('star','fill') : ''}${e.archived ? ic('archive') : ''}</span></span>
        <span class="ec-title">${esc(e.title || 'Untitled')}</span>
        <span class="ec-prev">${esc(entryPreview(e, 180))}</span>
        <span class="ec-meta">${m ? moodChip(e, {intensity:true}) : ''}${(e.tags || []).slice(0,2).map(t => `<span class="tag">#${esc(t)}</span>`).join('')}</span>
      </button>`;
    }).join('')}</div>`;
  }
  function resultsHtml(){
    if(!state.loaded.entries) return `<div class="lib-loading">${ui.skeletonLines(6)}</div>`;
    const f = state.filters, list = results(f), lim = state.libLimit || PAGE_SIZE;
    if(!list.length){
      return isLibraryFiltered(f)
        ? ui.empty({icon:'🔎', title:'Nothing matched', body:'Try another word, or remove a filter.', action:{label:'Clear search and filters', onclick:'clearLibraryFilters()'}})
        : ui.empty({icon:'✍️', title:'Your story starts here.', body:'Write your first journal — JournalOS will remember, organize and reflect on it.', action:{label:'Write your first journal', onclick:"go('write')"}});
    }
    const shown = list.slice(0, lim);
    const body = layout() === 'grid' ? gridHtml(shown)
      : `<div class="elist">${renderLibraryGroups(shown, !['newest','oldest'].includes(libSortKey()))}</div>`;
    return body + ui.loadMore(PAGE_SIZE, list.length - shown.length, 'showMoreLibrary()');
  }

  function listView(){
    return `${header()}${toolbar()}<div class="lib-results" id="libResultsList">${resultsHtml()}</div>`;
  }

  /* Update only what changed while typing, so the keyboard never closes and
     Bengali composition is not interrupted. */
  function refreshChrome(){
    const c = document.getElementById('lbarChips'); if(c) c.innerHTML = chips();
    const n = document.getElementById('lhCount'); if(n && !isShelf()) n.textContent = countLabel();
  }
  function refresh(){
    if(state.view === 'timeline'){
      const box = document.getElementById('libResultsList');
      const bar = document.getElementById('lbar');
      if(box && bar){
        box.innerHTML = resultsHtml(); refreshChrome();
        const tmp = document.createElement('div'); tmp.innerHTML = toolbar();
        const tools = bar.querySelector('.lbar-tools'), nt = tmp.querySelector('.lbar-tools'); if(tools && nt) tools.innerHTML = nt.innerHTML;
        return;
      }
    }
    render();
  }
  function renderKeepingInput(){
    const el = document.getElementById('lbarQ'), had = el && document.activeElement === el, pos = had ? el.selectionStart : 0;
    render();
    if(had){ const n = document.getElementById('lbarQ'); if(n){ n.focus({preventScroll:true}); try{ n.setSelectionRange(pos, pos); }catch(e){} } }
  }

  let qTimer = null;
  function onQuery(v){
    clearTimeout(qTimer);
    qTimer = setTimeout(() => {
      if(isShelf()){ LibUI.liveSearch(v); return; }
      state.filters.q = v; state.libLimit = PAGE_SIZE;
      if(state.view === 'timeline') refresh(); else renderKeepingInput();
    }, 200);
  }
  function openSearch(){
    state.libSearchOpen = true;
    const bar = document.getElementById('lbar'); if(bar) bar.classList.add('is-searching');
    const b = bar && bar.querySelector('[data-lbar="search"]'); if(b) b.setAttribute('aria-expanded', 'true');
    const chipsEl = document.getElementById('lbarChips'); if(chipsEl) chipsEl.innerHTML = chips();
    const el = document.getElementById('lbarQ'); if(el){ if(!el.value) el.value = query(); el.focus(); }
  }
  function foldSearch(){
    const bar = document.getElementById('lbar'); if(!bar || !narrow() || !query()) return;
    const el = document.getElementById('lbarQ'); if(el && document.activeElement === el) return;
    state.libSearchOpen = false; bar.classList.remove('is-searching');
    const b = bar.querySelector('[data-lbar="search"]'); if(b){ b.setAttribute('aria-expanded', 'false'); b.classList.add('on'); }
    const chipsEl = document.getElementById('lbarChips'); if(chipsEl) chipsEl.innerHTML = chips();
  }
  document.addEventListener('focusin', ev => { if(ev.target.id === 'lbarQ') state.libSearchOpen = true; });
  document.addEventListener('focusout', ev => { if(ev.target.id === 'lbarQ') setTimeout(foldSearch, 150); });
  document.addEventListener('keydown', ev => { if(ev.key === 'Enter' && ev.target.id === 'lbarQ' && narrow()) ev.target.blur(); });
  function closeSearch(){
    state.libSearchOpen = false; clearTimeout(qTimer);
    const had = !!query();
    const el = document.getElementById('lbarQ'); if(el) el.value = '';
    const bar = document.getElementById('lbar'); if(bar) bar.classList.remove('is-searching');
    if(had){
      if(isShelf()){ state.shelfQ = ''; render(); }
      else{ state.filters.q = ''; state.libLimit = PAGE_SIZE; refresh(); }
    }
    const t = document.querySelector('#lbar [data-lbar="search"]'); if(t){ t.setAttribute('aria-expanded', 'false'); t.classList.remove('on'); t.focus(); }
    const chipsEl = document.getElementById('lbarChips'); if(chipsEl) chipsEl.innerHTML = chips();
  }

  /* ---------- panels (filter + sort) ---------- */
  let panel = null, scrim = null, trigger = null, draft = null, kind = '';

  function ensurePanel(){
    if(panel) return;
    scrim = document.createElement('div'); scrim.className = 'lp-scrim'; scrim.addEventListener('click', () => close(true));
    panel = document.createElement('div'); panel.className = 'lp glass-float'; panel.setAttribute('role', 'dialog'); panel.tabIndex = -1;
    panel.addEventListener('click', onPanelClick); panel.addEventListener('change', onPanelChange);
    document.body.append(scrim, panel);
  }
  function place(){
    if(!panel || !panel.classList.contains('show')) return;
    if(narrow()){ panel.style.top = panel.style.left = panel.style.right = ''; return; }
    const t = document.querySelector('#lbar [data-lbar="' + kind + '"]') || trigger; if(!t) return;
    const r = t.getBoundingClientRect(), w = panel.offsetWidth;
    const top = Math.max(8, Math.min(r.bottom + 8, innerHeight - 240));
    panel.style.top = top + 'px'; panel.style.left = Math.max(8, Math.min(r.right - w, innerWidth - w - 8)) + 'px';
    panel.style.maxHeight = Math.max(220, innerHeight - top - 12) + 'px';
  }
  function open(k, t){
    ensurePanel();
    if(panel.classList.contains('show') && kind === k){ close(true); return; }
    kind = k; trigger = t; draft = k === 'filter' ? Object.assign({}, state.filters, {shelfShow: state.shelfShow || 'all'}) : null;
    panel.className = 'lp glass-float lp-' + k; panel.style.maxHeight = '';
    panel.setAttribute('aria-label', k === 'filter' ? 'Filter' : 'Sort');
    paint();
    scrim.classList.add('show'); panel.classList.add('show'); place();
    const first = panel.querySelector('[aria-checked="true"],[aria-pressed="true"],button:not(.lp-x)'); (first || panel).focus({preventScroll:true});
  }
  function close(refocus){
    if(!panel || !panel.classList.contains('show')) return;
    panel.classList.remove('show'); scrim.classList.remove('show');
    if(refocus){ const t = document.querySelector('#lbar [data-lbar="' + kind + '"]') || trigger; if(t && t.isConnected) t.focus({preventScroll:true}); }
    draft = null;
  }
  const isOpen = () => !!(panel && panel.classList.contains('show'));

  const head = t => `<div class="lp-h"><b>${t}</b><button type="button" class="tool sm lp-x" data-p="x" aria-label="Close">${ic('x')}</button></div>`;
  const radio = (on, v, label) => `<button type="button" role="radio" aria-checked="${on}" class="lp-opt${on ? ' on' : ''}" data-p="pick" data-v="${att(v)}"><span>${esc(label)}</span>${on ? ic('check') : ''}</button>`;
  const pill = (on, k, v, html) => `<button type="button" aria-pressed="${on}" class="lp-chip${on ? ' on' : ''}" data-p="set" data-k="${k}" data-v="${att(v)}">${html}</button>`;
  const section = (title, body) => `<section class="lp-sec"><h4>${title}</h4>${body}</section>`;
  const toggle = (k, label) => `<button type="button" role="switch" aria-checked="${!!draft[k]}" class="lp-sw" data-p="toggle" data-k="${k}"><span>${label}</span><i></i></button>`;

  function presetRange(p){
    if(!p) return ['', ''];
    const t = new Date(), f = new Date(t);
    if(p === '7d') f.setDate(t.getDate() - 6); else if(p === '30d') f.setDate(t.getDate() - 29);
    else if(p === 'month') f.setDate(1); else if(p === 'year'){ f.setMonth(0); f.setDate(1); }
    return [dateToISO(f), dateToISO(t)];
  }

  function draftCount(){
    if(isShelf()) return null;
    return libSearch(applyFilters(state.entries, draft), draft.q).length;
  }

  function filterHtml(){
    if(isShelf()){
      return head('Filter books') + `<div class="lp-body">${section('Show', `<div class="lp-list" role="radiogroup">${SHOW.map(([v,l]) => radio(draft.shelfShow === v, v, l)).join('')}</div>`)}</div>`
        + `<div class="lp-f"><button type="button" class="btn btn-ghost" data-p="reset">Clear all</button><button type="button" class="btn btn-primary" data-p="apply">Apply</button></div>`;
    }
    const tags = [...new Set(state.entries.flatMap(e => e.tags || []))].sort((a, b) => a.localeCompare(b));
    const books = booksEnabled() || (state.books || []).length ? allBooks() : [];
    const moods = MOODS.map(m => [m.id, moodGlyph(m), m.label]).concat([['__none', moodGlyph(MOOD_NONE), 'No mood']]);
    const preset = DATE_PRESETS.find(([p]) => { const r = presetRange(p); return r[0] === draft.dateFrom && r[1] === draft.dateTo; });
    const n = draftCount();
    return head('Filter') + `<div class="lp-body">
      ${section('Mood', `<div class="lp-moods">${moods.map(([v,g,l]) => `<button type="button" aria-pressed="${draft.mood === v}" class="lp-mood${draft.mood === v ? ' on' : ''}" data-p="set" data-k="mood" data-v="${v}">${g}<span>${esc(l)}</span></button>`).join('')}</div>`)}
      ${tags.length ? section('Tags', `<div class="lp-chips lp-scroll">${tags.map(t => pill(draft.tag === t, 'tag', t, '#' + esc(t))).join('')}</div>`) : ''}
      ${books.length ? section('Books', `<div class="lp-chips lp-scroll">${books.map(b => pill(draft.book === b.id, 'book', b.id, esc(b.title))).join('')}</div>`) : ''}
      ${section('Date range', `<div class="lp-chips">${DATE_PRESETS.map(([p,l]) => `<button type="button" aria-pressed="${!!preset && preset[0] === p}" class="lp-chip${preset && preset[0] === p ? ' on' : ''}" data-p="preset" data-v="${p}">${l}</button>`).join('')}</div>
        <div class="lp-dates"><label>From<input type="date" data-native data-k="dateFrom" value="${att(draft.dateFrom)}"></label><label>To<input type="date" data-native data-k="dateTo" value="${att(draft.dateTo)}"></label></div>`)}
      ${section('Status', `<div class="lp-chips">${[['active','Active'],['archived','Archived'],['all','All']].map(([v,l]) => `<button type="button" aria-pressed="${draft.archived === v}" class="lp-chip${draft.archived === v ? ' on' : ''}" data-p="status" data-v="${v}">${l}</button>`).join('')}</div>`)}
      ${section('More', toggle('favOnly','Favorites only') + toggle('importantOnly','Important only') + toggle('notesOnly','Has notes'))}
    </div>
    <div class="lp-f"><button type="button" class="btn btn-ghost" data-p="reset">Clear all</button><button type="button" class="btn btn-primary" data-p="apply">Show ${n} ${n === 1 ? 'entry' : 'entries'}</button></div>`;
  }
  function sortHtml(){
    const list = isShelf() ? SHELF_SORT : LIB_SORTS, cur = isShelf() ? (state.shelfSort || 'default') : libSortKey();
    return head('Sort by') + `<div class="lp-body"><div class="lp-list" role="radiogroup">${list.map(([v,l]) => radio(v === cur, v, l)).join('')}</div></div>`;
  }
  function paint(){
    const body = panel.querySelector('.lp-body'), y = body ? body.scrollTop : 0;
    const active = panel.contains(document.activeElement) ? document.activeElement : null;
    const key = active && active.dataset ? [active.dataset.p, active.dataset.k, active.dataset.v] : null;
    panel.innerHTML = kind === 'filter' ? filterHtml() : sortHtml();
    const nb = panel.querySelector('.lp-body'); if(nb) nb.scrollTop = y;
    if(key){ const f = [...panel.querySelectorAll('[data-p]')].find(b => b.dataset.p === key[0] && b.dataset.k === key[1] && b.dataset.v === key[2]); if(f) f.focus({preventScroll:true}); }
  }
  function onPanelClick(ev){
    const b = ev.target.closest('[data-p]'); if(!b) return;
    ev.stopPropagation();
    const p = b.dataset.p, k = b.dataset.k, v = b.dataset.v;
    if(p === 'x'){ close(true); return; }
    if(p === 'pick'){
      if(kind === 'sort'){
        close(true);
        if(isShelf()){ state.shelfSort = v; render(); }
        else if(state.view === 'timeline'){ state.libSort = v; try{ localStorage.setItem(LIB_SORT_KEY, v); }catch(e){} state.libLimit = PAGE_SIZE; refresh(); }
        else libSort(v);
        return;
      }
      draft.shelfShow = v;
    }
    else if(p === 'set') draft[k] = draft[k] === v ? '' : v;
    else if(p === 'toggle') draft[k] = !draft[k];
    else if(p === 'status') draft.archived = v;
    else if(p === 'preset'){ const r = presetRange(v); draft.dateFrom = r[0]; draft.dateTo = r[1]; }
    else if(p === 'reset') Object.assign(draft, {mood:'', tag:'', book:'', favOnly:false, importantOnly:false, notesOnly:false, dateFrom:'', dateTo:'', archived:'active', shelfShow:'all'});
    else if(p === 'apply'){ apply(); return; }
    paint();
  }
  function onPanelChange(ev){
    const el = ev.target; if(!el.dataset || !el.dataset.k || !draft) return;
    draft[el.dataset.k] = el.value;
    if(draft.dateFrom && draft.dateTo && draft.dateFrom > draft.dateTo){ const a = draft.dateFrom; draft.dateFrom = draft.dateTo; draft.dateTo = a; }
    paint();
  }
  function apply(){
    const d = draft; close(true);
    if(isShelf()){ state.shelfShow = d.shelfShow; render(); return; }
    const dateChanged = d.dateFrom !== state.filters.dateFrom || d.dateTo !== state.filters.dateTo;
    delete d.shelfShow;
    d.q = state.filters.q;
    state.filters = d; state.libLimit = PAGE_SIZE;
    if(state.view === 'calendar' && dateChanged && (d.dateTo || d.dateFrom)){
      const x = new Date((d.dateTo || d.dateFrom) + 'T00:00:00'); state.calMonth = new Date(x.getFullYear(), x.getMonth(), 1);
    }
    refresh();
  }
  function unset(k){
    if(k === 'shelfShow'){ state.shelfShow = 'all'; render(); return; }
    const f = state.filters;
    if(k === 'date'){ f.dateFrom = ''; f.dateTo = ''; }
    else if(k === 'archived') f.archived = 'active';
    else if(k === 'favOnly' || k === 'importantOnly' || k === 'notesOnly') f[k] = false;
    else f[k] = '';
    state.libLimit = PAGE_SIZE; refresh();
  }

  /* ---------- events (delegated, survive re-renders) ---------- */
  document.addEventListener('click', ev => {
    const b = ev.target.closest && ev.target.closest('[data-lbar]'); if(!b) return;
    const a = b.dataset.lbar;
    if(a === 'view') setView(b.dataset.v);
    else if(a === 'search') openSearch();
    else if(a === 'closeSearch') closeSearch();
    else if(a === 'filter' || a === 'sort') open(a, b);
    else if(a === 'unset') unset(b.dataset.k);
    else if(a === 'clear'){ if(isShelf()){ state.shelfShow = 'all'; render(); } else{ const q = state.filters.q; clearLibraryFilters(); state.filters.q = q; refresh(); } }
  });
  document.addEventListener('input', ev => { const el = ev.target; if(el.id === 'lbarQ' && !ev.isComposing) onQuery(el.value); });
  document.addEventListener('compositionend', ev => { if(ev.target.id === 'lbarQ') onQuery(ev.target.value); });
  document.addEventListener('keydown', ev => {
    if(ev.key === 'Escape'){
      if(isOpen()){ ev.preventDefault(); ev.stopPropagation(); close(true); }
      else if(ev.target && ev.target.id === 'lbarQ'){ ev.preventDefault(); closeSearch(); }
      return;
    }
    if(ev.key === 'Tab' && isOpen()){
      const f = [...panel.querySelectorAll('button:not([disabled]),input')]; if(!f.length) return;
      const first = f[0], last = f[f.length - 1];
      if(ev.shiftKey && document.activeElement === first){ ev.preventDefault(); last.focus(); }
      else if(!ev.shiftKey && document.activeElement === last){ ev.preventDefault(); first.focus(); }
    }
  }, true);
  addEventListener('resize', place);

  window.LibBar = {header, toolbar, listView, resultsHtml, setView, close, isOpen, layout, refresh};
})();
