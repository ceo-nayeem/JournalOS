/* JournalOS mood module: expressive faces, the 0–10 arc slider, the Mood
   screen and the quick mood sheet.

   Data: same users/{uid}/moodLogs documents as before
   {date, at, mood, intensity, note}. Intensity is now 0–10 (older 1–10 values
   keep their meaning) and a document may carry an optional `tags` array.
   Classic script: functions are global, state lives in the main app. */

const MOOD_WORDS = ['Faintest', 'Barely there', 'Very light', 'Light', 'Mild', 'Moderate', 'Noticeable', 'Strong', 'Very strong', 'Intense', 'Overwhelming'];
const MOOD_DRAFT = {mood: '', intensity: 5, note: '', tags: [], center: 0, saved: null};
const QUICK_DRAFT = {mood: '', intensity: 5, note: ''};
const MOOD_TAG_MAX = 5;

const clampIntensity = (v, fallback = 5) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(10, Math.max(0, n)) : fallback; };

/* ---------- faces: original line art on a soft coloured orb ---------- */
const FACE_TONES = {
  happy:    ['#FFE08A', '#F6A62F', '#6B3F0A'],
  excited:  ['#FFB57A', '#F2603A', '#5C1C0C'],
  grateful: ['#FFB1CB', '#E4578C', '#5E1636'],
  calm:     ['#9BF0D9', '#2DB394', '#0B4A3C'],
  neutral:  ['#D6DEEA', '#8793AA', '#2B3448'],
  tired:    ['#CDBBFF', '#7C5FD6', '#2A1B5C'],
  sad:      ['#A6D2FF', '#3E7CE0', '#0F2C63'],
  anxious:  ['#B4EAF4', '#3A9AB5', '#0C3E4C'],
  stressed: ['#FFBBA2', '#DF5C46', '#511A10'],
  angry:    ['#FF9D93', '#D63838', '#4C0C0C']
};
const eyes = (ink, dx = 0, dy = 0, r = 11) => [34, 66].map(x => `<circle cx="${x}" cy="46" r="${r}" fill="#fff"/><circle cx="${x + dx}" cy="${47 + dy}" r="${(r * .56).toFixed(1)}" fill="#141018"/><circle cx="${x + dx + 2.2}" cy="${44.6 + dy}" r="1.9" fill="#fff"/>`).join('');
const line = (d, ink, w = 4.6) => `<path d="${d}" fill="none" stroke="${ink}" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round"/>`;
const FACE_ART = {
  happy:    k => line('M22 30q10-9 20-4', k) + line('M58 26q10-5 20 4', k) + eyes(k) + line('M34 68q16 13 32 0', k, 5),
  excited:  k => line('M21 27q11-11 22-5', k) + line('M57 22q11-6 22 5', k) + eyes(k, 0, -1, 12) + `<path d="M31 63q19 3 38 0q-3 22-19 22T31 63z" fill="${k}"/><path d="M40 78q10-8 20 0q-4 7-10 7t-10-7z" fill="#FF8FA3"/>`,
  grateful: k => line('M24 47q10-12 20 0', k, 5) + line('M56 47q10-12 20 0', k, 5) + `<ellipse cx="23" cy="61" rx="8" ry="5" fill="#fff" opacity=".42"/><ellipse cx="77" cy="61" rx="8" ry="5" fill="#fff" opacity=".42"/>` + line('M37 65q13 14 26 0', k, 5),
  calm:     k => line('M25 45q9 8 18 0', k) + line('M57 45q9 8 18 0', k) + line('M26 32q8-4 16-2', k, 3.4) + line('M58 30q8-2 16 2', k, 3.4) + line('M39 68q11 7 22 0', k),
  neutral:  k => line('M25 31h18', k, 4) + line('M57 31h18', k, 4) + eyes(k, 0, 0, 10) + line('M37 69h26', k, 5),
  tired:    k => line('M25 33q9 2 17 5', k, 3.6) + line('M58 38q8-3 17-5', k, 3.6) + `<path d="M24 47h20a10 10 0 01-20 0z" fill="#fff"/><path d="M56 47h20a10 10 0 01-20 0z" fill="#fff"/><circle cx="34" cy="50" r="4.4" fill="#141018"/><circle cx="66" cy="50" r="4.4" fill="#141018"/>` + line('M23 46h22', k, 4) + line('M55 46h22', k, 4) + `<ellipse cx="50" cy="72" rx="7" ry="8.5" fill="${k}"/>`,
  sad:      k => line('M23 36q11-1 19-10', k) + line('M58 26q8 9 19 10', k) + eyes(k, 0, 3, 10) + line('M36 74q14-13 28 0', k, 5) + `<path d="M72 60q6 8 6 12a6 6 0 01-12 0q0-4 6-12z" fill="#fff" opacity=".85"/>`,
  anxious:  k => line('M22 33q8-10 21-8', k) + line('M57 25q13-2 21 8', k) + eyes(k, 0, -1, 11).replace(/r="6\.2"/g, 'r="4"') + line('M32 71q6-7 12 0t12 0t12 0', k, 4.2) + `<path d="M81 27q6 8 6 12a6 6 0 01-12 0q0-4 6-12z" fill="#fff" opacity=".85"/>`,
  stressed: k => line('M22 27l20 6', k) + line('M78 27l-20 6', k) + line('M26 40l14 7l-14 7', k, 5) + line('M74 40l-14 7l14 7', k, 5) + `<rect x="33" y="64" width="34" height="14" rx="7" fill="#fff" stroke="${k}" stroke-width="3.6"/>` + line('M44 65v12M56 65v12M35 71h30', k, 2.4),
  angry:    k => line('M22 30l22 11', k, 6) + line('M78 30l-22 11', k, 6) + `<circle cx="34" cy="49" r="8.5" fill="#fff"/><circle cx="66" cy="49" r="8.5" fill="#fff"/><circle cx="36" cy="50" r="4.6" fill="#141018"/><circle cx="64" cy="50" r="4.6" fill="#141018"/>` + line('M36 76q14-12 28 0', k, 5.4)
};
function moodTone(id){ return FACE_TONES[id] || FACE_TONES.neutral; }
/* A large expressive face. A personal or admin emoji override is shown on the orb instead of our art. */
function moodFace(id, cls){
  const m = moodInfo(id), t = moodTone(id);
  const custom = m.emoji && m.emoji !== defaultMoodEmoji(m.id);
  const inner = custom ? `<span class="face-emo">${escapeHtml(m.emoji)}</span>` : `<svg viewBox="0 0 100 100" aria-hidden="true" focusable="false">${(FACE_ART[id] || FACE_ART.neutral)(t[2])}</svg>`;
  return `<span class="face ${cls || ''}" style="--f1:${t[0]};--f2:${t[1]}" aria-hidden="true">${inner}</span>`;
}

/* ---------- arc slider, 0–10 ---------- */
const arcX = t => 24 + 272 * t;
const arcY = t => 74 - 176 * t * (1 - t);
function arcPath(to){
  const pts = [];
  for(let i = 0; i <= 40; i++){ const t = to * i / 40; pts.push(`${arcX(t).toFixed(1)} ${arcY(t).toFixed(1)}`); }
  return 'M' + pts.join(' L');
}
function arcSliderHtml(id, value){
  const t = value / 10;
  const ticks = Array.from({length: 41}, (_, i) => { const u = i / 40, x = arcX(u), y = arcY(u) + 20; return `<line x1="${x.toFixed(1)}" y1="${y.toFixed(1)}" x2="${x.toFixed(1)}" y2="${(y + (i % 4 ? 4 : 8)).toFixed(1)}" class="${i % 4 ? '' : 'major'}"/>`; }).join('');
  return `<div class="arc" id="${id}" role="slider" tabindex="0" aria-label="Intensity" aria-valuemin="0" aria-valuemax="10" aria-valuenow="${value}" aria-valuetext="${value} of 10, ${MOOD_WORDS[value]}">
    <svg viewBox="0 0 320 110" aria-hidden="true" focusable="false">
      <path class="arc-track" d="${arcPath(1)}"/>
      <path class="arc-fill" d="${arcPath(t)}"/>
      <g class="arc-ticks">${ticks}</g>
      <circle class="arc-halo" cx="${arcX(t).toFixed(1)}" cy="${arcY(t).toFixed(1)}" r="19"/>
      <circle class="arc-thumb" cx="${arcX(t).toFixed(1)}" cy="${arcY(t).toFixed(1)}" r="13"/>
    </svg>
    <div class="arc-read"><b>${value}</b><span>/10</span><em>${MOOD_WORDS[value]}</em></div>
  </div>`;
}
/* Move the thumb without re-rendering the page, so dragging stays smooth. */
function arcPaint(el, value){
  const t = value / 10;
  el.setAttribute('aria-valuenow', value);
  el.setAttribute('aria-valuetext', `${value} of 10, ${MOOD_WORDS[value]}`);
  el.querySelector('.arc-fill').setAttribute('d', arcPath(t));
  el.querySelectorAll('circle').forEach(c => { c.setAttribute('cx', arcX(t).toFixed(1)); c.setAttribute('cy', arcY(t).toFixed(1)); });
  el.querySelector('.arc-read b').textContent = value;
  el.querySelector('.arc-read em').textContent = MOOD_WORDS[value];
}
function arcDraft(el){ return el.id === 'quickArc' ? QUICK_DRAFT : MOOD_DRAFT; }
function arcSet(el, value){
  const d = arcDraft(el);
  if(value === d.intensity) return;
  d.intensity = value; arcPaint(el, value);
  if(navigator.vibrate && matchMedia('(pointer:coarse)').matches){ try{ navigator.vibrate(4); }catch(e){} }
}
(function(){
  let active = null;
  const fromEvent = (el, ev) => {
    const r = el.querySelector('svg').getBoundingClientRect();
    const x = (ev.clientX - r.left) / r.width * 320;
    return Math.round(Math.min(1, Math.max(0, (x - 24) / 272)) * 10);
  };
  document.addEventListener('pointerdown', ev => {
    const el = ev.target.closest && ev.target.closest('.arc'); if(!el || ev.button > 0) return;
    active = el; el.focus({preventScroll: true});
    try{ el.setPointerCapture(ev.pointerId); }catch(e){}
    arcSet(el, fromEvent(el, ev)); ev.preventDefault();
  });
  document.addEventListener('pointermove', ev => { if(active) arcSet(active, fromEvent(active, ev)); }, {passive: true});
  ['pointerup', 'pointercancel'].forEach(n => document.addEventListener(n, () => { active = null; }));
  document.addEventListener('keydown', ev => {
    const el = ev.target && ev.target.classList && ev.target.classList.contains('arc') ? ev.target : null; if(!el) return;
    const v = arcDraft(el).intensity;
    const next = {ArrowRight: v + 1, ArrowUp: v + 1, ArrowLeft: v - 1, ArrowDown: v - 1, PageUp: v + 2, PageDown: v - 2, Home: 0, End: 10}[ev.key];
    if(next === undefined) return;
    ev.preventDefault(); arcSet(el, Math.min(10, Math.max(0, next)));
  });
})();

/* ---------- the Mood screen ---------- */
const moodAt = i => MOODS[((i % MOODS.length) + MOODS.length) % MOODS.length];
function moodRepaint(focusSel){
  const stage = document.getElementById('moodStage');
  if(!stage){ render(); return; }
  stage.outerHTML = moodStageHtml();
  if(focusSel){ const f = document.querySelector(focusSel); if(f) f.focus({preventScroll: true}); }
}
function moodPick(id, focusSel){
  const i = MOODS.findIndex(m => m.id === id); if(i < 0) return;
  MOOD_DRAFT.mood = id; MOOD_DRAFT.center = i; MOOD_DRAFT.saved = null;
  moodRepaint(focusSel);
}
function moodStep(dir){ moodPick(moodAt(MOOD_DRAFT.center + dir).id, dir > 0 ? '#msNext' : '#msPrev'); }
function moodTagList(){
  const seen = new Map();
  (state.moodLogs || []).forEach(l => (l.tags || []).forEach(t => seen.set(t, (seen.get(t) || 0) + 1)));
  (state.entries || []).slice(0, 80).forEach(e => (e.tags || []).forEach(t => seen.set(t, (seen.get(t) || 0) + 1)));
  return [...seen.entries()].sort((a, b) => b[1] - a[1]).map(x => x[0]).filter(t => !MOOD_DRAFT.tags.includes(t)).slice(0, 6);
}
function moodAddTag(raw){
  String(raw || '').split(',').map(t => t.trim().replace(/^#+/, '').slice(0, 24)).filter(Boolean).forEach(t => {
    if(MOOD_DRAFT.tags.length < MOOD_TAG_MAX && !MOOD_DRAFT.tags.includes(t)) MOOD_DRAFT.tags.push(t);
  });
  moodPaintTags();
}
function moodDropTag(i){ MOOD_DRAFT.tags.splice(i, 1); moodPaintTags(); }
function moodPaintTags(){
  const box = document.getElementById('msTags'); if(!box) return;
  const had = document.activeElement && document.activeElement.id === 'msTagIn';
  box.innerHTML = moodTagsInner();
  if(had){ const n = document.getElementById('msTagIn'); if(n) n.focus({preventScroll: true}); }
}
function moodTagsInner(){
  const d = MOOD_DRAFT, sugg = moodTagList();
  return `<div class="ms-tagline">${d.tags.map((t, i) => `<button type="button" class="chip-x" onclick="moodDropTag(${i})" aria-label="Remove tag ${escapeAttr(t)}"><span>#${escapeHtml(t)}</span>${ic('x')}</button>`).join('')}
    ${d.tags.length < MOOD_TAG_MAX ? `<input id="msTagIn" type="text" maxlength="60" placeholder="Add a tag" aria-label="Add a tag" autocomplete="off" enterkeyhint="done" onkeydown="if(event.key==='Enter'||event.key===','){event.preventDefault();moodAddTag(this.value)}" onblur="if(this.value.trim())moodAddTag(this.value)">` : ''}</div>
    ${sugg.length && d.tags.length < MOOD_TAG_MAX ? `<div class="ms-sugg">${sugg.map(t => `<button type="button" data-t="${escapeAttr(t)}" onclick="moodAddTag(this.dataset.t)">#${escapeHtml(t)}</button>`).join('')}</div>` : ''}`;
}
function greetingLine(){
  const h = new Date().getHours();
  return `<p class="ms-greet">${ic(h >= 6 && h < 18 ? 'sun' : 'moon')} Good ${dayPart()}</p>`;
}
function moodStageHtml(){
  const d = MOOD_DRAFT;
  if(d.saved){
    const m = moodInfo(d.saved.mood);
    return `<section class="mood-stage is-saved" id="moodStage" style="--f2:${moodTone(m.id)[1]}" aria-live="polite">
      <div class="ms-ok">${moodFace(m.id, 'face-xl')}<span class="ms-tick">${ic('check')}</span></div>
      <h2>Mood saved</h2>
      <p class="ms-hint">${escapeHtml(m.label)}, ${d.saved.intensity}/10 at ${timeLabel(d.saved.at)}</p>
      <div class="ms-after">
        <button type="button" class="btn btn-solid" onclick="moodWrite()">${ic('edit')} Write about it</button>
        <button type="button" class="btn" onclick="moodAgain()">Done</button>
      </div>
    </section>`;
  }
  const picked = hasMood(d.mood), c = moodAt(d.center), prev = moodAt(d.center - 1), next = moodAt(d.center + 1);
  return `<section class="mood-stage${picked ? ' has-mood' : ''}" id="moodStage" style="--f2:${moodTone(c.id)[1]}">
    ${greetingLine()}
    <h2>How’s your mood right now?</h2>
    <p class="ms-hint">Take a moment to notice how you feel.</p>
    <div class="ms-carousel" role="group" aria-label="Choose a mood" data-swipe="mood">
      <button type="button" class="ms-side l" tabindex="-1" onclick="moodStep(-1)" aria-label="${escapeAttr(prev.label)}">${moodFace(prev.id, 'face-side')}</button>
      <button type="button" class="ms-arrow l" id="msPrev" onclick="moodStep(-1)" aria-label="Previous mood">${ic('left')}</button>
      <button type="button" class="ms-main" id="msMain" onclick="moodPick('${c.id}','#msMain')" aria-pressed="${d.mood === c.id}" aria-label="${escapeAttr(c.label)}">${moodFace(c.id, 'face-xl')}</button>
      <button type="button" class="ms-arrow r" id="msNext" onclick="moodStep(1)" aria-label="Next mood">${ic('right')}</button>
      <button type="button" class="ms-side r" tabindex="-1" onclick="moodStep(1)" aria-label="${escapeAttr(next.label)}">${moodFace(next.id, 'face-side')}</button>
    </div>
    <p class="ms-pill" aria-live="polite">${picked ? `I feel ${escapeHtml(c.label)}` : 'Swipe or tap to choose'}</p>
    <div class="ms-all" role="radiogroup" aria-label="All moods">${MOODS.map(x => `<button type="button" role="radio" aria-checked="${d.mood === x.id}" class="ms-mini${d.mood === x.id ? ' on' : ''}" id="msm-${x.id}" onclick="moodPick('${x.id}','#msm-${x.id}')" title="${escapeAttr(x.label)}" aria-label="${escapeAttr(x.label)}">${moodFace(x.id, 'face-xs')}<span>${escapeHtml(x.label)}</span></button>`).join('')}</div>
    <p class="ms-q">How strong is it?</p>
    ${arcSliderHtml('moodArc', d.intensity)}
    <div class="ms-extra">
      <textarea id="msNote" class="field-in" rows="2" maxlength="200" placeholder="What is on your mind? (optional)" aria-label="Note" oninput="MOOD_DRAFT.note=this.value">${escapeHtml(d.note)}</textarea>
      <div class="ms-tags" id="msTags">${moodTagsInner()}</div>
    </div>
    <button type="button" class="btn btn-solid ms-done" id="msSave" ${picked ? '' : 'disabled'} onclick="moodSave()">Done</button>
  </section>`;
}
async function moodSave(){
  const d = MOOD_DRAFT;
  if(!hasMood(d.mood)) return;
  const tagIn = document.getElementById('msTagIn'); if(tagIn && tagIn.value.trim()) moodAddTag(tagIn.value);
  const btn = document.getElementById('msSave'); if(btn){ btn.disabled = true; btn.classList.add('loading'); }
  const rec = {mood: d.mood, intensity: d.intensity, at: new Date().toISOString()};
  if(await logDailyMood(d.mood, d.intensity, d.note, d.tags)){
    d.saved = rec; d.mood = ''; d.intensity = 5; d.note = ''; d.tags = [];
    moodRepaint('#moodStage .btn-solid'); toast('Mood logged.');
  }else if(btn){ btn.disabled = false; btn.classList.remove('loading'); }
}
function moodAgain(){ MOOD_DRAFT.saved = null; moodRepaint('#msMain'); }
/* Open the journal editor with the mood that was just saved. */
function moodWrite(){
  const s = MOOD_DRAFT.saved; MOOD_DRAFT.saved = null;
  if(s) window.__moodSeed = {mood: s.mood, moodIntensity: s.intensity};
  go('write');
}

function moodLogRow(l){
  const m = moodInfo(l.mood);
  return `<div class="ml-row">${moodFace(l.mood, 'face-sm')}
    <div class="ml-mid"><b>${escapeHtml(m.label)}</b><span class="ml-bar"><i style="width:${l.intensity * 10}%;background:${moodTone(l.mood)[1]}"></i></span></div>
    <span class="ml-n">${l.intensity}/10</span><span class="ml-t">${timeLabel(l.at)}</span>
    <button type="button" class="ml-x" aria-label="Remove this mood" onclick="deleteMoodLog('${l.id}')">${ic('x')}</button>
    ${l.note || (l.tags && l.tags.length) ? `<p class="ml-note">${escapeHtml(l.note)}${(l.tags || []).map(t => ` <span class="tag">#${escapeHtml(t)}</span>`).join('')}</p>` : ''}</div>`;
}
function renderMood(){
  const logs = todayMoodLogs().reverse();
  const mm = moodDayMap(), days = Array.from({length: 14}, (_, i) => { const x = new Date(); x.setDate(x.getDate() - (13 - i)); const key = dateToISO(x); return {key, v: mm.get(key), l: fmtDate(key, {weekday: 'narrow'})}; });
  const logged14 = days.filter(x => x.v).length;
  return `
  <div class="page-head"><div><h1>Mood</h1><div class="sub">Your all-day mood. The mood of a journal entry stays with that entry.</div></div>
    <div class="head-actions"><button type="button" class="btn btn-sm" onclick="openMoodInsights()">${ic('chart')} Mood insights</button></div></div>
  <div class="mood-layout">
    ${moodStageHtml()}
    <div class="mood-side">
      <section class="tile"><div class="dp-head"><span class="t">Today</span><span class="dm-s">${logs.length} log${logs.length === 1 ? '' : 's'}</span></div>
        ${!state.loaded.moodLogs ? ui.skeletonLines(2) : logs.length ? logs.map(moodLogRow).join('') : '<div class="empty">No mood logged yet today.</div>'}</section>
      <section class="tile"><div class="dp-head"><span class="t">Last 14 days</span><span class="dm-s">${logged14} of 14 days logged</span></div>
        <div class="trend14" role="img" aria-label="Mood intensity for the last 14 days">${days.map(x => { const m2 = x.v ? moodInfo(x.v.mood) : null; const tip = fmtDate(x.key, {month: 'short', day: 'numeric'}) + (m2 ? ` · ${m2.label} ${x.v.intensity}/10` : ' · not logged'); return `<div title="${escapeAttr(tip)}"><span class="e">${m2 ? moodGlyph(m2) : ''}</span><span class="b${m2 ? ' has' : ''}" style="height:${x.v ? (x.v.intensity || 0) * 8 + 8 : 4}px;${m2 ? `--bc:${moodTone(m2.id)[1]}` : ''}"></span><span class="d">${escapeHtml(x.l)}</span></div>`; }).join('')}</div></section>
    </div>
  </div>
  <section class="tile mood-heat"><div class="dp-head"><span class="t">Mood heatmap</span><span class="dm-s">Daily logs first, otherwise the mood of that day’s journal</span></div>${moodHeatmapHtml(26)}</section>`;
}
function openMoodInsights(){ state.insightsTab = 'mood'; go('insights'); }

/* swipe on the big face */
(function(){
  let x0 = null, y0 = 0;
  document.addEventListener('touchstart', ev => { if(ev.target.closest && ev.target.closest('[data-swipe="mood"]')){ x0 = ev.touches[0].clientX; y0 = ev.touches[0].clientY; } else x0 = null; }, {passive: true});
  document.addEventListener('touchend', ev => {
    if(x0 === null) return;
    const dx = ev.changedTouches[0].clientX - x0, dy = ev.changedTouches[0].clientY - y0; x0 = null;
    if(Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy) * 1.4) moodStep(dx < 0 ? 1 : -1);
  }, {passive: true});
})();

/* ---------- quick mood sheet (same picker, compact) ---------- */
function renderQuickMoodOptions(){
  const el = document.getElementById('quickMoodGrid'); if(!el) return;
  el.innerHTML = MOODS.map(m => `<button type="button" role="radio" aria-checked="${QUICK_DRAFT.mood === m.id}" class="ms-mini${QUICK_DRAFT.mood === m.id ? ' on' : ''}" data-m="${m.id}" onclick="quickPick('${m.id}')" aria-label="${escapeAttr(m.label)}">${moodFace(m.id, 'face-sm')}<span>${escapeHtml(m.label)}</span></button>`).join('');
}
function quickPick(id){
  QUICK_DRAFT.mood = id;
  document.querySelectorAll('#quickMoodGrid .ms-mini').forEach(b => { const on = b.dataset.m === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  const save = document.getElementById('quickSave'); if(save){ save.disabled = false; save.textContent = `I feel ${moodInfo(id).label} · Done`; }
}
function openMoodSheet(preset){
  closeQuickAdd();
  Object.assign(QUICK_DRAFT, {mood: '', intensity: 5, note: ''});
  renderQuickMoodOptions();   // rebuilt each time so the person's own emoji set is current
  const arc = document.getElementById('quickArcBox'); if(arc) arc.innerHTML = arcSliderHtml('quickArc', 5);
  const note = document.getElementById('quickNote'); if(note) note.value = '';
  const save = document.getElementById('quickSave'); if(save){ save.disabled = true; save.textContent = 'Choose a mood'; }
  document.getElementById('moodSheet').classList.add('show');
  if(typeof preset === 'string' && hasMood(preset)) quickPick(preset);
}
async function quickSaveMood(){
  if(!hasMood(QUICK_DRAFT.mood)) return;
  const q = Object.assign({}, QUICK_DRAFT);
  closeMoodSheet();
  if(await logDailyMood(q.mood, q.intensity, q.note)) toast('Mood logged.');
}
async function quickLogMood(moodId){ QUICK_DRAFT.mood = moodId; await quickSaveMood(); }
function dashQuickMood(id){ openMoodSheet(id); }
