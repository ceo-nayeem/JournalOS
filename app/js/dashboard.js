/* JournalOS dashboard. Everything here is computed from the journals and mood
   logs already loaded: nothing is estimated or invented. Section switches in
   Settings → Appearance keep working (dashSectionOn). */

function dayPart(){ const h = new Date().getHours(); return h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening'; }
const dxClock = () => new Date().toLocaleTimeString([], {hour: 'numeric', minute: '2-digit'});
setInterval(() => { const el = document.getElementById('dhClock'); if(el) el.textContent = dxClock(); }, 30000);

const dxDay = offset => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + offset); return d; };
const dxHead = (title, aside) => `<div class="dp-head"><span class="t">${title}</span>${aside || ''}</div>`;
const dxLink = (label, view) => `<button type="button" class="another" onclick="go('${view}')">${label} ${ic('right')}</button>`;

function dashHero(today){
  const u = state.user || {}, initial = (u.name || u.email || '?').trim().charAt(0).toUpperCase();
  const first = (u.name || '').trim().split(/\s+/)[0] || 'there';
  const actions = dashSectionOn('quickActions') ? `<div class="dx-actions" role="group" aria-label="Quick actions">
      <button type="button" class="btn btn-primary" onclick="go('write')">${ic('edit')}<span>Write</span></button>
      <button type="button" class="btn" onclick="openMoodSheet()">${ic('mood-happy')}<span>Check in</span></button>
      <button type="button" class="btn" onclick="go('calendar')">${ic('calendar')}<span>Calendar</span></button>
      <button type="button" class="btn" onclick="go('insights')">${ic('chart')}<span>Insights</span></button>
      <button type="button" class="btn" onclick="openAdvancedSearch()">${ic('search')}<span>Search</span></button>
    </div>` : '';
  return `<header class="dash-hero">
    <div class="dh-row">
      <div class="dh-text"><p class="dh-date">${fmtDate(today, {weekday: 'long', month: 'long', day: 'numeric'})} · <span id="dhClock">${dxClock()}</span></p>
      <h1>Good ${dayPart()}, ${escapeHtml(first)}</h1></div>
      <button type="button" class="dh-avatar" onclick="go('settings')" aria-label="Open settings">${u.photoURL ? `<img src="${escapeAttr(u.photoURL)}" alt="" referrerpolicy="no-referrer">` : `<span aria-hidden="true">${escapeHtml(initial)}</span>`}</button>
    </div>${actions}
  </header>`;
}

function dashToday(todayEntry, todayWords){
  return `<section class="tile tint dx-today s4" style="--tint:var(--c-purple)">${dxHead('Today’s journal', todayEntry ? `<span class="dm-s">${todayWords.toLocaleString()} words</span>` : '')}
  ${todayEntry ? `<h2>${escapeHtml(todayEntry.title || 'Untitled')}</h2><p class="dx-prev">${escapeHtml(entryPreview(todayEntry, 190))}</p>
    <div class="dx-foot">${moodChip(todayEntry, {intensity: true})}<button type="button" class="btn btn-primary btn-sm" onclick="go('write','${todayEntry.id}')">Continue writing</button></div>`
  : `<h2>Nothing written yet today</h2><p class="dx-prev">A few honest sentences are enough.</p>
    <div class="dx-foot"><button type="button" class="btn btn-primary btn-sm" onclick="go('write')">${ic('edit')} Write today’s journal</button></div>`}
  </section>`;
}

function dashMood(){
  const logs = todayMoodLogs(), last = logs[logs.length - 1], m = last ? moodInfo(last.mood) : null;
  return `<section class="tile tint dx-mood s2" style="--tint:${m ? moodTone(m.id)[1] : 'var(--c-blue)'}">${dxHead('Mood today', dxLink('Mood', 'mood'))}
    <div class="dx-moodnow">${moodFace(m ? m.id : 'neutral', 'face-md' + (m ? '' : ' is-idle'))}
      <div><b>${m ? escapeHtml(m.label) : 'Not logged'}</b><span>${last ? `${last.intensity}/10 at ${timeLabel(last.at)}${logs.length > 1 ? ` · ${logs.length} logs` : ''}` : 'How are you feeling?'}</span></div></div>
    <div class="dm-orbs" role="group" aria-label="Check in a mood">${MOODS.map(x => `<button type="button" class="dm-orb${last && last.mood === x.id ? ' on' : ''}" onclick="dashQuickMood('${x.id}')" title="${escapeAttr(x.label)}" aria-label="Check in ${escapeAttr(x.label)}">${moodFace(x.id, 'face-xs')}</button>`).join('')}</div>
  </section>`;
}

function dashStreak(dv, streak){
  const today = todayISO(), dow = (new Date().getDay() + 6) % 7;
  const days = Array.from({length: 7}, (_, i) => { const d = dxDay(i - dow), key = dateToISO(d); return {key, n: d.getDate(), done: dv.byDate.has(key), today: key === today, future: key > today, label: fmtDate(key, {weekday: 'short'})}; });
  const line = streak >= 2 ? 'Keep it going today.' : streak === 1 ? 'Write tomorrow to build it.' : 'Write today to start one.';
  return `<section class="tile tint dx-streak s2" style="--tint:var(--c-orange)" aria-label="Writing streak">${dxHead('Streak', `<span class="dx-flame">${ic('flame', 'fill')}</span>`)}
    <div class="dx-streakmain"><p class="dx-big"><b>${streak}</b><span>${streak === 1 ? 'day' : 'days'}</span></p><p class="dx-sub">${line}</p></div>
    <dl class="dx-facts"><div><dt>Longest</dt><dd>${dxLongestStreak(dv)}d</dd></div><div><dt>Days written</dt><dd>${dv.byDate.size.toLocaleString()}</dd></div></dl>
    <ol class="dx-week">${days.map(d => `<li class="${d.done ? 'done' : ''}${d.today ? ' today' : ''}${d.future ? ' future' : ''}" title="${d.label} ${d.n}: ${d.done ? 'written' : 'no entry'}"><span>${d.label.slice(0, 2)}</span><b>${d.n}</b><span class="sr-only">${d.done ? 'written' : 'no entry'}</span></li>`).join('')}</ol>
  </section>`;
}

/* 16 weeks of writing, one square per day. The percentage is a rolling 30 days
   so it stays meaningful in the first days of a month. */
function dxShare(dv, from, days){
  let n = 0; for(let i = 0; i < days; i++) if(dv.byDate.has(dateToISO(dxDay(from - i)))) n++;
  return Math.round(n / days * 100);
}
function dxLongestStreak(dv){
  let best = 0, run = 0, prev = null;
  [...dv.byDate.keys()].sort().forEach(key => {
    const d = Date.parse(key + 'T12:00:00');
    run = prev !== null && Math.round((d - prev) / 864e5) === 1 ? run + 1 : 1;
    prev = d; if(run > best) best = run;
  });
  return best;
}
function dashConsistency(dv){
  const WEEKS = 16, today = dxDay(0), dow = (today.getDay() + 6) % 7, todayKey = todayISO();
  let cells = '', months = '', lastMonth = -1;
  for(let w = 0; w < WEEKS; w++){
    const monday = dxDay(-dow - (WEEKS - 1 - w) * 7);
    const showName = monday.getMonth() !== lastMonth && (w === 0 ? monday.getDate() <= 14 : true);
    months += `<span>${showName ? monday.toLocaleDateString('en-US', {month: 'short'}) : ''}</span>`;
    lastMonth = monday.getMonth();
    for(let r = 0; r < 7; r++){
      const d = dxDay(-dow - (WEEKS - 1 - w) * 7 + r), key = dateToISO(d);
      if(key > todayKey){ cells += '<i class="future"></i>'; continue; }
      const list = dv.byDate.get(key) || [], words = list.reduce((a, e) => a + (dv.words.get(e.id) || 0), 0);
      const lv = !list.length ? 0 : words >= 200 ? 3 : words >= 50 ? 2 : 1;
      cells += `<i class="l${lv}${key === todayKey ? ' now' : ''}" title="${escapeAttr(fmtDate(key, {month: 'short', day: 'numeric'}) + (list.length ? ` · ${list.length} ${list.length === 1 ? 'entry' : 'entries'}, ${words} words` : ' · no entry'))}"></i>`;
    }
  }
  const now = dxShare(dv, 0, 30), from = dateToISO(dxDay(-59)), to = dateToISO(dxDay(-30));
  const hasPrev = dv.active.some(e => e.date >= from && e.date <= to);
  const diff = hasPrev ? now - dxShare(dv, -30, 30) : null;
  return `<section class="tile dx-consist s4">${dxHead('Consistency', '<span class="dm-s">Last 16 weeks</span>')}
    <div class="dx-pct"><p class="dx-big"><b>${now}</b><span>%</span></p><p class="dx-sub">of the last 30 days written</p>
      ${diff === null ? '' : `<span class="dx-delta ${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff === 0 ? 'Same as the 30 days before' : `${ic(diff > 0 ? 'up' : 'down')} ${Math.abs(diff)}% vs previous 30 days`}</span>`}</div>
    <div class="dx-grid-wrap" role="img" aria-label="Writing activity for the last 16 weeks. ${now}% of the last 30 days written.">
      <div class="dx-months">${months}</div>
      <div class="dx-days"><span>Mon</span><span></span><span>Wed</span><span></span><span>Fri</span><span></span><span></span></div>
      <div class="dx-cells">${cells}</div>
    </div>
    <div class="dx-legend" aria-hidden="true"><span>Less</span><i class="l0"></i><i class="l1"></i><i class="l2"></i><i class="l3"></i><span>More written</span></div>
  </section>`;
}

function dashStats(dv, todayWords, wordsDelta){
  const month = todayISO().slice(0, 7), monthCount = dv.active.filter(e => e.date.slice(0, 7) === month).length;
  const item = (view, k, v, s) => `<button type="button" class="ds" onclick="go('${view}')"><span class="k">${k}</span><span class="v">${v}</span><span class="s">${s}</span></button>`;
  return `<section class="tile dx-stats s3">${dxHead('Numbers')}<div class="dx-statgrid">
    ${item('write', 'Words today', todayWords.toLocaleString(), wordsDelta > 0 ? `${wordsDelta.toLocaleString()} more than yesterday` : wordsDelta < 0 ? `${Math.abs(wordsDelta).toLocaleString()} fewer than yesterday` : 'Same as yesterday')}
    ${item('monthly', 'This month', monthCount.toLocaleString(), monthCount === 1 ? 'entry' : 'entries')}
    ${item('timeline', 'All entries', dv.active.length.toLocaleString(), 'in your library')}
    ${item('yearly', 'All words', dv.totalWords >= 10000 ? (dv.totalWords / 1000).toFixed(1) + 'k' : dv.totalWords.toLocaleString(), 'written so far')}
  </div></section>`;
}

/* Seven days of writing and mood, compared with the seven before. */
function dashWeekly(dv){
  const mm = moodDayMap();
  const week = from => Array.from({length: 7}, (_, i) => { const key = dateToISO(dxDay(from + i)), list = dv.byDate.get(key) || []; return {key, n: list.length, words: list.reduce((a, e) => a + (dv.words.get(e.id) || 0), 0), mood: mm.get(key)}; });
  const cur = week(-6), prev = week(-13);
  const days = cur.filter(d => d.n).length, before = prev.filter(d => d.n).length, words = cur.reduce((a, d) => a + d.words, 0);
  const max = Math.max(1, ...cur.map(d => d.words));
  const count = {}; cur.forEach(d => { if(d.mood) count[d.mood.mood] = (count[d.mood.mood] || 0) + 1; });
  const moods = Object.entries(count).sort((a, b) => b[1] - a[1]);
  const note = !days ? 'No entries in the last seven days.'
    : `You wrote on ${days} of the last 7 days${days === before ? ', the same as the week before.' : days > before ? `, ${days - before} more than the week before.` : `, ${before - days} fewer than the week before.`}`;
  return `<section class="tile dx-weekly s3">${dxHead('Last 7 days', `<span class="dm-s">${words.toLocaleString()} words</span>`)}
    <div class="dx-bars" role="img" aria-label="Words written per day over the last seven days">${cur.map(d => `<div title="${escapeAttr(fmtDate(d.key, {weekday: 'short', day: 'numeric'}) + ' · ' + d.words + ' words')}"><span class="b${d.words ? ' has' : ''}" style="height:${d.words ? Math.round(12 + d.words / max * 60) : 4}px"></span><span class="d">${escapeHtml(fmtDate(d.key, {weekday: 'narrow'}))}</span></div>`).join('')}</div>
    <p class="dx-note">${note}</p>
    ${moods.length ? `<div class="dx-moods">${moods.slice(0, 4).map(([id, n]) => `<span>${moodFace(id, 'face-xs')} ${escapeHtml(moodInfo(id).label)} <b>${n}d</b></span>`).join('')}</div>` : '<p class="dx-sub">Check in a mood to see it here.</p>'}
  </section>`;
}

/* The day's prompt with Write / Listen / Share, plus a few more. */
function dashPrompt(){
  const i = promptIndex(), N = WRITING_PROMPTS.length, more = [1, 2].map(k => (i + k) % N);
  const canSpeak = 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  return `<section class="tile tint dash-reflect dx-prompt s3" style="--tint:var(--c-pink)" aria-label="Today's writing prompt">
    ${dxHead('Today’s prompt', `<button type="button" class="icon-btn drf-next" onclick="nextPrompt()" aria-label="Show another prompt" title="Another prompt">${ic('refresh')}</button>`)}
    <p class="drf-text">${escapeHtml(WRITING_PROMPTS[i])}</p>
    <div class="drf-actions">
      <button type="button" class="btn btn-primary btn-sm" onclick="startPrompt(${i})">${ic('edit')} Write</button>
      ${canSpeak ? `<button type="button" class="btn btn-sm" id="drfListen" aria-pressed="false" onclick="speakPrompt(${i})">${ic('volume')} Listen</button>` : ''}
      <button type="button" class="btn btn-sm" onclick="sharePrompt(${i})">${ic('share')} Share</button>
    </div>
    <div class="dx-more">${more.map(k => `<button type="button" class="dp-chip" onclick="startPrompt(${k})">${escapeHtml(WRITING_PROMPTS[k])}</button>`).join('')}</div>
  </section>`;
}
function dashInsight(todayEntry){
  const has = todayEntry && todayEntry.content && todayEntry.content.trim().length >= 12;
  return `<section class="tile tint dash-insight s3" style="--tint:var(--c-emerald)">${dxHead(has ? 'Today’s AI summary' : 'Mood pattern', dxLink('Insights', 'insights'))}${has
    ? `<p id="dashAiSummaryText">${escapeHtml(localDailySummary(todayEntry))}</p><div class="ai-note" id="dashAiSummaryNote">${(state.settings && state.settings.apiKey) ? 'Generating a fresh summary…' : 'Add a Gemini API key in Settings for an AI summary.'}</div>`
    : `<p>${escapeHtml(localMoodInsight())}</p>`}</section>`;
}
function dashRecent(entries){
  const list = entries.slice().sort((a, b) => (b.createdAt || b.date).localeCompare(a.createdAt || a.date)).slice(0, 5);
  if(!list.length) return '';
  const today = todayISO(), yest = dateToISO(dxDay(-1));
  return `<section class="tile dash-recent s3">${dxHead('Recent entries', dxLink('View all', 'timeline'))}${list.map(e => {
    const when = e.date === today ? 'Today' : e.date === yest ? 'Yesterday' : fmtDate(e.date, {month: 'short', day: 'numeric'});
    return `<button type="button" class="rc-row" style="--c:${hasMood(e.mood) ? moodTone(e.mood)[1] : 'var(--accent)'}" onclick="go('write','${e.id}')"><span class="rc-when">${when}</span><span class="rc-main"><b>${escapeHtml(e.title || 'Untitled')}</b><span>${escapeHtml(entryPreview(e, 90))}</span></span>${hasMood(e.mood) ? moodFace(e.mood, 'face-xs') : ''}</button>`;
  }).join('')}</section>`;
}
function dashHeatmap(){ return `<section class="tile dash-heat s3">${dxHead('Mood heatmap', dxLink('Details', 'mood'))}${moodHeatmapHtml(16)}</section>`; }
function dashHighlights(){
  const latest = type => (state.life[type] || []).slice().sort((a, b) => (b.sourceDate || '').localeCompare(a.sourceDate || ''))[0];
  const cards = [['achievements', 'trophy', 'Achievement'], ['ideas', 'bulb', 'Idea'], ['challenges', 'target', 'Experiment'], ['lessons', 'book-open', 'Lesson']]
    .map(([kind, icon, label]) => ({icon, label, item: latest(kind)})).filter(c => c.item);
  if(!cards.length) return '';
  return `<section class="tile dash-hl s6">${dxHead('Life highlights', dxLink('Life hub', 'life'))}<div class="dp-grid">${cards.map(c => `<button type="button" class="dp-chip" onclick="${c.item.sourceEntryId ? `go('write','${c.item.sourceEntryId}')` : "go('life')"}"><b>${ic(c.icon)} ${c.label}</b><br>${escapeHtml(c.item.text)}</button>`).join('')}</div></section>`;
}

function renderDashboard(){
  const today = todayISO(), dv = derived();          // memoized per snapshot
  const todayEntry = (dv.byDate.get(today) || [])[0];
  const wordsOf = list => (list || []).reduce((a, e) => a + (dv.words.get(e.id) || 0), 0);
  const todayWords = wordsOf(dv.byDate.get(today));
  const wordsDelta = todayWords - wordsOf(dv.byDate.get(dateToISO(dxDay(-1))));
  const streak = getStreak();
  const showStreak = dashSectionOn('streakStats'), showToday = dashSectionOn('todayJournal'), showOverview = dashSectionOn('dailyOverview');
  const memTile = dashSectionOn('memories') && typeof dashMemoryTile === 'function' ? dashMemoryTile() : '';
  const planTile = dashSectionOn('planTile') && typeof dashPlanTile === 'function' ? dashPlanTile() : '';
  if(!state.loaded.entries){
    return `${dashHero(today)}<div class="dx-board"><section class="tile s4">${ui.skeletonLines(4)}</section><section class="tile s2">${ui.skeletonLines(3)}</section><section class="tile s6">${ui.skeletonLines(4)}</section></div>`;
  }
  return `${dashHero(today)}
  ${gentleHtml(today)}
  <div class="dx-board">
    ${showToday ? dashToday(todayEntry, todayWords) : ''}
    ${showToday ? dashMood() : ''}
    ${showStreak ? dashStreak(dv, streak) : ''}
    ${showStreak ? dashConsistency(dv) : ''}
    ${showOverview ? dashWeekly(dv) : ''}
    ${showStreak ? dashStats(dv, todayWords, wordsDelta) : ''}
    ${showToday ? dashPrompt() : ''}
    ${dashSectionOn('aiSummary') ? dashInsight(todayEntry) : ''}
    ${dashSectionOn('recentActivity') ? dashRecent(dv.active) : ''}
    ${showOverview ? dashHeatmap() : ''}
    ${dashSectionOn('lifeHighlights') ? dashHighlights() : ''}
  </div>
  ${memTile || planTile ? `<div class="dash-grid" style="margin-top:14px;">${memTile}${planTile}</div>` : ''}`;
}
