/* JournalOS mood insights (Insights → Mood).

   Reads only what is already stored: daily check-ins (users/{uid}/moodLogs)
   and the mood on journal entries. Nothing is written, and every number and
   observation comes straight from those records. Observations appear only
   when there are enough records to support them.
   Classic script: functions are global, state lives in the main app. */

(function(){
  const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const PARTS = [['Morning', 5, 12], ['Afternoon', 12, 17], ['Evening', 17, 21], ['Night', 21, 29]];
  const DAY_MS = 864e5;

  const dayNum = iso => { const [y, m, d] = iso.split('-').map(Number); return Math.round(Date.UTC(y, m - 1, d) / DAY_MS); };
  const isNum = v => typeof v === 'number' && isFinite(v);
  const avg = list => { const v = list.map(r => r.intensity).filter(isNum); return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null; };
  const one = v => v === null ? '—' : (Math.round(v * 10) / 10).toString();
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  function tally(list){
    const c = {};
    list.forEach(r => { c[r.mood] = (c[r.mood] || 0) + 1; });
    return Object.entries(c).sort((a, b) => b[1] - a[1]);
  }

  /* ---------- data ---------- */
  function allRecords(){
    const out = [];
    (state.moodLogs || []).forEach(l => out.push({date: l.date, at: l.at, mood: l.mood, intensity: l.intensity, tags: l.tags || [], src: 'log'}));
    (state.entries || []).forEach(e => {
      if(e.archived || !hasMood(e.mood) || !e.date) return;
      out.push({date: e.date, at: '', mood: e.mood, intensity: isNum(e.moodIntensity) ? e.moodIntensity : null, tags: Array.isArray(e.tags) ? e.tags : [], src: 'entry'});
    });
    return out;
  }
  function between(recs, start, end){
    const s = start ? dateToISO(start) : '', e = dateToISO(end);
    return recs.filter(r => r.date >= s && r.date <= e);
  }

  /* Continuous buckets so that days without a mood show as gaps. */
  function buckets(periodKey, recs, start, end){
    const gran = (periodKey === '7d' || periodKey === '30d') ? 'day' : (periodKey === '3m' || periodKey === '6m') ? 'week' : 'month';
    const first = start ? dateToISO(start) : recs.reduce((m, r) => r.date < m ? r.date : m, todayISO());
    const last = dateToISO(end);
    const keyOf = iso => gran === 'day' ? iso : gran === 'week' ? isoWeekKey(iso) : iso.slice(0, 7);
    const map = new Map();
    const d = new Date(first + 'T12:00:00');
    for(let guard = 0; dateToISO(d) <= last && guard < 4000; guard++){
      const k = keyOf(dateToISO(d));
      if(!map.has(k)) map.set(k, []);
      d.setDate(d.getDate() + 1);
    }
    recs.forEach(r => { const list = map.get(keyOf(r.date)); if(list) list.push(r); });
    return {gran, list: [...map.entries()].map(([key, items]) => ({key, items}))};
  }
  const monthName = (key, style) => new Date(key + '-01T00:00:00').toLocaleDateString('en-US', {month: style || 'short', year: 'numeric'});
  const tickName = (key, gran) => gran === 'month' ? monthName(key) : fmtDate(key, {month: 'short', day: 'numeric'});
  const bucketName = (key, gran) => gran === 'week' ? 'Week of ' + tickName(key, gran) : tickName(key, gran);

  function consistency(recs, start, end){
    const dates = [...new Set(recs.map(r => r.date))].sort();
    const from = start ? dateToISO(start) : dates[0];
    const total = Math.max(1, dayNum(dateToISO(end)) - dayNum(from) + 1);
    let longest = 0, run = 0, prev = null;
    dates.forEach(d => { const n = dayNum(d); run = prev !== null && n - prev === 1 ? run + 1 : 1; prev = n; if(run > longest) longest = run; });
    const today = dayNum(todayISO());
    const current = prev !== null && today - prev <= 1 ? run : 0;
    return {days: dates.length, total, pct: Math.round(dates.length / total * 100), longest, current};
  }

  function weekdayStats(recs){
    return WEEKDAYS.map((name, i) => {
      const items = recs.filter(r => new Date(r.date + 'T12:00:00').getDay() === i);
      return {name, items, n: items.length, avg: avg(items), top: tally(items)[0]};
    });
  }
  function dayParts(recs){
    const logs = recs.filter(r => r.src === 'log' && r.at && !isNaN(new Date(r.at)));
    return {n: logs.length, parts: PARTS.map(([name, a, b]) => {
      const items = logs.filter(r => { let h = new Date(r.at).getHours(); if(h < 5) h += 24; return h >= a && h < b; });
      return {name, n: items.length, avg: avg(items), top: tally(items)[0]};
    })};
  }
  function tagStats(recs){
    const map = new Map();
    recs.forEach(r => (r.tags || []).forEach(t => {
      if(typeof t !== 'string' || !t) return;
      if(!map.has(t)) map.set(t, []);
      map.get(t).push(r);
    }));
    return [...map.entries()].map(([tag, items]) => ({tag, n: items.length, top: tally(items)[0]})).sort((a, b) => b.n - a.n);
  }

  /* ---------- grounded observations ---------- */
  function observations(periodKey, recs, everything){
    const out = [], name = m => `<b>${escapeHtml(moodInfo(m).label)}</b>`;
    const [id, n] = tally(recs)[0];
    if(recs.length >= 5 && n / recs.length >= 0.3){
      out.push(`এই সময়ে সবচেয়ে বেশি ছিল ${name(id)} — ${recs.length}টার মধ্যে ${n}টা (${Math.round(n / recs.length * 100)}%)।`);
    }
    if(periodKey !== 'all'){
      const p = previousPeriodRange(periodKey), before = between(everything, p.start, p.end);
      const now = avg(recs), was = avg(before);
      if(recs.length >= 5 && before.length >= 5 && now !== null && was !== null && Math.abs(now - was) >= 0.8){
        out.push(`গড় তীব্রতা আগের সমপরিমাণ সময়ের চেয়ে ${now > was ? 'বেশি' : 'কম'}: ${one(was)} → ${one(now)} (0–10)।`);
      }
    }
    const wd = weekdayStats(recs).filter(d => d.n >= 3 && d.avg !== null).sort((a, b) => b.avg - a.avg);
    if(wd.length >= 2 && wd[0].avg - wd[wd.length - 1].avg >= 1.5){
      out.push(`${wd[0].name}-তে গড় তীব্রতা সবচেয়ে বেশি (${one(wd[0].avg)}), ${wd[wd.length - 1].name}-তে সবচেয়ে কম (${one(wd[wd.length - 1].avg)})।`);
    }
    const part = dayParts(recs).parts.filter(x => x.n >= 4 && x.top[1] / x.n >= 0.5).sort((a, b) => b.n - a.n)[0];
    if(part) out.push(`${part.name}-এর check-in-গুলোতে সবচেয়ে বেশি দেখা যায় ${name(part.top[0])} (${part.n}টার মধ্যে ${part.top[1]}টা)।`);
    const tag = tagStats(recs).filter(x => x.n >= 4 && x.top[1] / x.n >= 0.6)[0];
    if(tag) out.push(`“${escapeHtml(tag.tag)}” tag-এর ${tag.n}টা record-এর ${tag.top[1]}টায় mood ছিল ${name(tag.top[0])}।`);
    return out.slice(0, 4);
  }

  /* ---------- views ---------- */
  const card = (title, body, cls, sub) => `<section class="card ins-card ${cls || ''}"><header class="ins-head"><h2 class="section-title">${title}</h2>${sub ? `<span class="ins-sub">${sub}</span>` : ''}</header>${body}</section>`;
  const note = text => `<p class="ins-note">${text}</p>`;
  const hint = text => `<div class="ins-empty">${ic('chart')}<p>${text}</p></div>`;

  function distribution(recs){
    const rows = tally(recs), used = new Set(rows.map(r => r[0]));
    const unused = MOODS.filter(m => !used.has(m.id)).map(m => m.label);
    return `<ul class="ins-dist">${rows.map(([id, n]) => {
      const m = moodInfo(id), pct = Math.round(n / recs.length * 100);
      return `<li style="--c:${moodTone(id)[1]}">${moodFace(id, 'face-xs')}<span class="ins-dist-l">${escapeHtml(m.label)}</span><span class="ins-bar-t"><i style="width:${Math.max(3, Math.round(n / rows[0][1] * 100))}%"></i></span><span class="ins-dist-n">${n} · ${pct}%</span></li>`;
    }).join('')}</ul>${unused.length ? note(`Not recorded: ${escapeHtml(unused.join(', '))}`) : ''}`;
  }

  function intensityChart(b){
    const pts = b.list.map((x, i) => ({i, key: x.key, v: avg(x.items), n: x.items.length}));
    if(!pts.some(p => p.v !== null)) return hint('এই সময়ে intensity-র কোনো record নেই।');
    const W = 1000, count = pts.length;
    const px = i => count === 1 ? 50 : i / (count - 1) * 100;
    const py = v => 100 - v * 10;
    let d = '', open = false;
    pts.forEach(p => {
      if(p.v === null){ open = false; return; }
      d += `${open ? 'L' : 'M'}${(px(p.i) * W / 100).toFixed(1)} ${py(p.v).toFixed(1)}`;
      open = true;
    });
    const dense = count > 45;
    const dots = pts.filter(p => p.v !== null).map(p => {
      const tip = `${bucketName(p.key, b.gran)} · ${one(p.v)}/10 · ${plural(p.n, 'record')}`, x = px(p.i);
      return `<span class="ins-pt${x > 70 ? ' r' : x < 30 ? ' l' : ''}" tabindex="0" role="img" aria-label="${escapeAttr(tip)}" data-tip="${escapeAttr(tip)}" style="left:${x.toFixed(2)}%;top:${py(p.v).toFixed(2)}%"></span>`;
    }).join('');
    const ticks = count < 3 ? pts : [pts[0], pts[Math.floor((count - 1) / 2)], pts[count - 1]];
    return `<div class="ins-chart${dense ? ' dense' : ''}">
        <div class="ins-y" aria-hidden="true"><span>10</span><span>5</span><span>0</span></div>
        <div class="ins-plot">
          <svg viewBox="0 0 ${W} 100" preserveAspectRatio="none" aria-hidden="true" focusable="false"><path class="grid" d="M0 0H${W}M0 50H${W}M0 100H${W}"/><path class="ln" d="${d}"/></svg>
          ${dots}
        </div>
      </div>
      <div class="ins-x" aria-hidden="true">${ticks.map(p => `<span>${escapeHtml(tickName(p.key, b.gran))}</span>`).join('')}</div>
      <details class="ins-table"><summary>Show as table</summary><table><thead><tr><th>${b.gran === 'day' ? 'Day' : b.gran === 'week' ? 'Week' : 'Month'}</th><th>Avg intensity</th><th>Records</th></tr></thead><tbody>
        ${pts.filter(p => p.n).map(p => `<tr><td>${escapeHtml(bucketName(p.key, b.gran))}</td><td>${one(p.v)}</td><td>${p.n}</td></tr>`).join('')}
      </tbody></table></details>`;
  }

  function ribbon(b){
    const items = b.list.filter(x => x.items.length);
    return `<ol class="ins-ribbon">${items.map(x => {
      const [id, n] = tally(x.items)[0], a = avg(x.items);
      const tip = `${bucketName(x.key, b.gran)}: ${moodInfo(id).label} (${n}/${x.items.length})${a === null ? '' : `, intensity ${one(a)}`}`;
      return `<li title="${escapeAttr(tip)}">${moodFace(id, 'face-sm')}<span>${escapeHtml(tickName(x.key, b.gran))}</span><span class="sr-only">${escapeHtml(tip)}</span></li>`;
    }).join('')}</ol>`;
  }

  function weekly(recs){
    const wd = weekdayStats(recs);
    if(recs.length < 7 || wd.filter(d => d.n).length < 3) return hint(`Weekday pattern দেখতে অন্তত ৩টা আলাদা বারের ৭টা record দরকার। এখন আছে ${recs.length}টা।`);
    const order = [1, 2, 3, 4, 5, 6, 0].map(i => wd[i]);
    return `<ol class="ins-cols">${order.map(d => {
      const tip = d.n ? `${d.name}: intensity ${one(d.avg)}, ${plural(d.n, 'record')}, mostly ${moodInfo(d.top[0]).label}` : `${d.name}: no record`;
      return `<li title="${escapeAttr(tip)}"><b>${d.n ? one(d.avg) : ''}</b><span class="ins-col"><i style="height:${d.avg === null ? 0 : Math.max(4, d.avg * 10)}%"></i></span>${d.n ? moodFace(d.top[0], 'face-xs') : '<span class="ins-none"></span>'}<small>${d.name.slice(0, 3)}</small><span class="sr-only">${escapeHtml(tip)}</span></li>`;
    }).join('')}</ol>${note('Bar = গড় intensity (0–10), মুখ = সেই বারে সবচেয়ে বেশি দেখা mood।')}`;
  }

  function monthly(recs){
    const map = new Map();
    recs.forEach(r => { const k = r.date.slice(0, 7); if(!map.has(k)) map.set(k, []); map.get(k).push(r); });
    if(map.size < 2) return hint('Monthly pattern তুলনা করতে অন্তত ২টা মাসের record দরকার।');
    return `<ul class="ins-rows">${[...map.entries()].sort((a, b) => b[0].localeCompare(a[0])).slice(0, 12).map(([k, items]) => {
      const [id] = tally(items)[0];
      return `<li>${moodFace(id, 'face-xs')}<span class="ins-rows-l"><b>${escapeHtml(monthName(k, 'long'))}</b><small>Mostly ${escapeHtml(moodInfo(id).label)}</small></span><span class="ins-rows-n">${one(avg(items))}<small>avg · ${plural(items.length, 'record')}</small></span></li>`;
    }).join('')}</ul>`;
  }

  function patterns(recs){
    const dp = dayParts(recs), tags = tagStats(recs).filter(t => t.n >= 2).slice(0, 6);
    const time = dp.n >= 4
      ? `<h3 class="ins-h3">Time of day (check-ins)</h3><ul class="ins-parts">${dp.parts.map(p => `<li>${p.n ? moodFace(p.top[0], 'face-sm') : '<span class="ins-none"></span>'}<b>${p.name}</b><small>${p.n ? `${plural(p.n, 'check-in')} · avg ${one(p.avg)}` : '—'}</small></li>`).join('')}</ul>`
      : '';
    const tag = tags.length
      ? `<h3 class="ins-h3">Tags</h3><ul class="ins-tags">${tags.map(t => `<li>${moodFace(t.top[0], 'face-xs')}<b>${escapeHtml(t.tag)}</b><small>${escapeHtml(moodInfo(t.top[0]).label)} ${t.top[1]}/${t.n}</small></li>`).join('')}</ul>`
      : '';
    return time + tag || hint('কয়েকটা check-in আর tag জমলে সময় ও বিষয় অনুযায়ী pattern এখানে দেখাবে।');
  }

  function writingCard(a){
    const words = (a.core && a.core.moodWords) || {};
    const rows = MOODS.filter(m => (words[m.id] || {}).n > 0).map(m => {
      const w = words[m.id];
      return `<div class="compare-row"><span class="lbl">${moodFace(m.id, 'face-xs')} ${m.label}</span><div class="vals"><span class="now">${Math.round(w.sum / w.n)} words</span><span class="prev">avg over ${w.n} entr${w.n === 1 ? 'y' : 'ies'}</span></div></div>`;
    }).join('');
    return card('Mood × Writing', rows ? `<div class="ins-words">${rows}</div>` + note('এগুলো তোমার নিজের ডেটা থেকে observation — কার্যকারণ (causation) নির্দেশ করে না।') : hint('Mood দিয়ে journal লিখলে এখানে তুলনা দেখাবে।'), 'ins-full');
  }

  window.renderInsightsMood = function(a){
    if(!state.loaded.moodLogs) return `<div class="card">${ui.skeletonLines(4)}</div>`;
    const everything = allRecords();
    const {start, end} = periodRange(a.periodKey);
    const recs = between(everything, start, end);
    if(!recs.length){
      return `<div class="card">${ui.empty({icon: '🫥', title: 'এই সময়ে কোনো mood record নেই', body: 'একটা mood check-in দাও, অথবা journal লেখার সময় mood বেছে নাও।', action: {label: 'Log your mood', onclick: "go('mood')"}})}</div>`;
    }
    const logs = recs.filter(r => r.src === 'log').length;
    const top = tally(recs)[0], run = consistency(recs, start, end), mean = avg(recs);
    const values = recs.map(r => r.intensity).filter(isNum);
    const b = buckets(a.periodKey, recs, start, end);
    const obs = observations(a.periodKey, recs, everything);
    const per = b.gran === 'day' ? 'day' : b.gran === 'week' ? 'week' : 'month';

    return `<div class="ins">
      <div class="ins-tiles">
        <div class="ins-tile"><small>Records</small><b>${recs.length}</b><span>${plural(logs, 'check-in')} · ${recs.length - logs} from journals</span></div>
        <div class="ins-tile ins-tile-face">${moodFace(top[0], 'face-md')}<div><small>Most frequent</small><b>${escapeHtml(moodInfo(top[0]).label)}</b><span>${top[1]} of ${recs.length}</span></div></div>
        <div class="ins-tile"><small>Average intensity</small><b>${one(mean)}<em>/10</em></b><span>${values.length ? `Lowest ${Math.min(...values)} · highest ${Math.max(...values)}` : '—'}</span></div>
        <div class="ins-tile"><small>Consistency</small><b>${run.pct}<em>%</em></b><span>${run.days} of ${plural(run.total, 'day')} · current run ${run.current}, longest ${run.longest}</span></div>
      </div>
      ${card('Observations', obs.length ? `<ul class="ins-obs">${obs.map(t => `<li>${ic('bulb')}<span>${t}</span></li>`).join('')}</ul>` : hint(recs.length >= 14 ? `${recs.length}টা record দেখা হয়েছে — এই সময়ে কোনো স্পষ্ট pattern নেই।` : `স্পষ্ট pattern বলার মতো যথেষ্ট record এখনো নেই (এখন ${recs.length}টা)। আরও কয়েক দিন mood রাখলে observations এখানে আসবে।`), 'ins-full ins-obs-card')}
      ${card('Intensity trend', intensityChart(b), 'ins-full', `Average per ${per}, 0–10`)}
      ${card('Mood trend', ribbon(b), 'ins-full', `Most frequent mood per ${per}`)}
      ${card('Mood distribution', distribution(recs), 'ins-half')}
      ${card('Weekly pattern', weekly(recs), 'ins-half', 'By weekday')}
      ${card('Monthly pattern', monthly(recs), 'ins-half')}
      ${card('Common patterns', patterns(recs), 'ins-half')}
      ${writingCard(a)}
      ${note('তীব্রতা (intensity) নিজে থেকে ভালো বা খারাপ কিছু বোঝায় না — এটা শুধু অনুভূতির প্রাবল্য।' + ((state.moodLogs || []).length >= 1500 ? ' সবচেয়ে সাম্প্রতিক 1,500টা check-in ধরা হয়েছে।' : ''))}
    </div>`;
  };
})();
