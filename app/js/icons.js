/* JournalOS icon set — one 24×24 stroke family for every control.
   Older data stores an emoji as an "emblem"/"icon" value; those values are kept
   as they are in Firestore and mapped to an SVG here, at render time only. */
(function(){
  const P = {
    home:'M3 11.5 12 4l9 7.5M5.5 10v10h13V10',
    book:'M5 4.5A1.5 1.5 0 0 1 6.500 3H19v15H6.500A1.5 1.5 0 0 0 5 19.500zM5 19.500A1.5 1.5 0 0 0 6.500 21H19v-3',
    'book-open':'M12 6.500C10 5 7 4.500 3 4.800v13c4-.300 7 .200 9 1.700 2-1.500 5-2 9-1.700v-13c-4-.300-7 .200-9 1.700zM12 6.500v13',
    books:'M4 4h4v16H4zM9.500 4h4v16h-4zM15 5.200l3.800-1 4 15-3.800 1z',
    layers:'M12 3 3 8l9 5 9-5zM3 12.500l9 5 9-5M3 17l9 5 9-5',
    folder:'M3 7a2 2 0 0 1 2-2h4l2 2.500h8a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
    bookmark:'M6 3.500h12V21l-6-4-6 4z',
    grid:'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
    note:'M6 3h9l4 4v14H6zM14 3v5h5M9 12h7M9 16h5',
    edit:'M4 20h4L19 9l-4-4L4 16zM13.500 6.500l4 4',
    plus:'M12 5v14M5 12h14', minus:'M5 12h14',
    x:'M6 6l12 12M18 6 6 18', check:'M5 12.500l4.500 4.500L19 7.500',
    left:'M15 5l-7 7 7 7', right:'M9 5l7 7-7 7', up:'M5 15l7-7 7 7', down:'M5 9l7 7 7-7',
    'arrow-left':'M20 12H4M10 6l-6 6 6 6', 'arrow-right':'M4 12h16M14 6l6 6-6 6',
    'arrow-up':'M12 20V4M6 10l6-6 6 6', 'arrow-down':'M12 4v16M6 14l6 6 6-6',
    search:'M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM21 21l-4.500-4.500',
    filter:'M3 5h18l-7 8v6l-4-2v-4z', sort:'M7 4v16M3.500 16.500 7 20l3.500-3.500M17 20V4M13.500 7.500 17 4l3.500 3.500',
    more:'M5 12h.01M12 12h.01M19 12h.01', grip:'M9 6h.01M15 6h.01M9 12h.01M15 12h.01M9 18h.01M15 18h.01',
    trash:'M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13M10 11v5M14 11v5',
    copy:'M9 9h11v11H9zM5 15H4V4h11v1', archive:'M3 4h18v5H3zM5 9v11h14V9M10 13h4',
    restore:'M4 5v5h5M4.500 10a8 8 0 1 1 1 7', refresh:'M20 5v5h-5M4 19v-5h5M19 10a7.500 7.500 0 0 0-13-2.500M5 14a7.500 7.500 0 0 0 13 2.500',
    calendar:'M4 5h16v16H4zM4 10h16M8 3v4M16 3v4',
    list:'M9 6h11M9 12h11M9 18h11M4.500 6h.01M4.500 12h.01M4.500 18h.01',
    clock:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 7.500V12l3 2',
    flame:'M12 3c1 3.500 6 6 6 11a6 6 0 0 1-12 0c0-2.200 1-3.800 2.500-5 0 2 1 3 2 3.200C10 9 10.500 6 12 3z',
    star:'M12 3.500l2.700 5.500 6 .900-4.400 4.200 1 6L12 17.300 6.700 20.100l1-6L3.300 9.900l6-.900z',
    pin:'M9 3h6l-1 6 3 3v2H7v-2l3-3zM12 14v7',
    heart:'M12 20S4 15 4 9.500A4.300 4.300 0 0 1 12 7a4.300 4.300 0 0 1 8 2.500C20 15 12 20 12 20z',
    share:'M21 3 10 14M21 3l-7 18-4-7-7-4z',
    volume:'M4 9v6h4l5 4V5L8 9zM16.500 9a4 4 0 0 1 0 6M19 6.500a8 8 0 0 1 0 11',
    bell:'M18 9a6 6 0 1 0-12 0c0 6-2.500 7.500-2.500 7.500h17S18 15 18 9zM10 20a2.200 2.200 0 0 0 4 0',
    user:'M12 11.500a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4.500 21c.500-4 3.500-6 7.500-6s7 2 7.500 6',
    users:'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2.500 20c.400-3.600 3-5.500 6.500-5.500s6.100 1.900 6.500 5.500M16 4.500a3.500 3.500 0 0 1 0 6.400M17.500 14.800c2.300.600 3.700 2.300 4 5.200',
    settings:'M4 7h9M19 7h1M4 17h1M11 17h9M16 9.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5zM8 19.500a2.500 2.500 0 1 0 0-5 2.500 2.500 0 0 0 0 5z',
    lock:'M6 11h12v10H6zM8.500 11V7.500a3.500 3.500 0 0 1 7 0V11', shield:'M12 3l8 3v5c0 5-3.500 8.500-8 10-4.500-1.500-8-5-8-10V6z',
    moon:'M20 14A8.500 8.500 0 1 1 10 4a7 7 0 0 0 10 10z', sun:'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 2v2M12 20v2M4.900 4.900l1.400 1.400M17.700 17.700l1.400 1.400M2 12h2M20 12h2M4.900 19.100l1.400-1.400M17.700 6.300l1.400-1.400',
    monitor:'M3 4h18v12H3zM8 21h8M12 16v5', contrast:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 3v18',
    download:'M12 3v12M7 10l5 5 5-5M4 20h16', upload:'M12 16V4M7 9l5-5 5 5M4 20h16',
    logout:'M9 21H5V3h4M16 17l5-5-5-5M21 12H9',
    image:'M4 4h16v16H4zM4 16l5-5 5 5 2-2 4 4M15.500 9.500h.01',
    mic:'M12 15a3 3 0 0 0 3-3V6a3 3 0 0 0-6 0v6a3 3 0 0 0 3 3zM5.500 11a6.500 6.500 0 0 0 13 0M12 17.500V21',
    clipboard:'M9 4h6v3H9zM9 5H6v16h12V5h-3', link:'M10 14a4 4 0 0 0 6 .500l3-3a4 4 0 0 0-5.700-5.700l-1.500 1.500M14 10a4 4 0 0 0-6-.500l-3 3a4 4 0 0 0 5.700 5.700l1.500-1.500',
    external:'M14 4h6v6M20 4l-9 9M19 14v6H4V5h6',
    text:'M5 6V4h14v2M12 4v16M9 20h6', h1:'M4 5v14M12 5v14M4 12h8M17 10l3-2v11', h2:'M3 5v14M11 5v14M3 12h8M15 10c1-2.500 6-2 5 1-.800 2.500-5 5-5 8h6', h3:'M3 5v14M11 5v14M3 12h8M15 9h5l-3 4c5 0 4 7-2 5.500',
    bullet:'M9 6h11M9 12h11M9 18h11M4 6h1M4 12h1M4 18h1', numbered:'M10 6h10M10 12h10M10 18h10M4 4.500h1.500V9M4 9h3M4 15h3l-3 4h3',
    todo:'M4 5h6v6H4zM5.500 8l1.200 1.200L9 7M14 8h6M4 15h6v4H4zM14 17h6',
    quote:'M5 7h5v6c0 2.500-1.500 4-4 4.500M14 7h5v6c0 2.500-1.500 4-4 4.500',
    divider:'M3 12h18M8 7h8M8 17h8', code:'M9 8l-5 4 5 4M15 8l5 4-5 4',
    info:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 11v5M12 8h.01', warning:'M12 4 2.500 20h19zM12 10v4M12 17h.01',
    bulb:'M9 18h6M10 21h4M12 3a6 6 0 0 0-3.500 10.900c.800.600 1 1.400 1 2.100h5c0-.700.200-1.500 1-2.100A6 6 0 0 0 12 3z',
    sparkle:'M12 3l1.800 5.200L19 10l-5.200 1.800L12 17l-1.800-5.200L5 10l5.200-1.800zM19 16v4M17 18h4',
    trophy:'M8 4h8v5a4 4 0 0 1-8 0zM8 6H4.500c0 3 1.500 4.500 3.800 4.800M16 6h3.500c0 3-1.500 4.500-3.800 4.800M12 13v4M8 21h8M10 17h4v4',
    map:'M9 4 3 6.500V20l6-2.500 6 2.500 6-2.500V4l-6 2.500zM9 4v13.500M15 6.500V20',
    message:'M4 5h16v12H10l-5 4v-4H4z', mountain:'M3 20 10 7l4 7 2-3 5 9z',
    brain:'M12 5a3 3 0 0 0-6 1 3 3 0 0 0-1.500 5A3.500 3.500 0 0 0 7 17a3 3 0 0 0 5 1.500A3 3 0 0 0 17 17a3.500 3.500 0 0 0 2.500-6A3 3 0 0 0 18 6a3 3 0 0 0-6-1v13.500',
    chart:'M4 4v16h16M7.500 15l4-5 3 3 5-7', globe:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
    briefcase:'M3 8h18v12H3zM9 8V5h6v3M3 13h18', target:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM12 12h.01',
    plane:'M21 4 3 11l7 2.500L13 21zM10 13.500 21 4', leaf:'M5 19C4 10 10 4 20 4c0 10-6 16-15 15zM5 19c3-5 6-7.500 10-10',
    palette:'M12 21a9 9 0 1 1 9-9c0 2-1.500 3-3 3h-2.500c-1.500 0-2 1.500-1 2.500s.500 3.500-2.500 3.500zM7.500 11h.01M10 7.500h.01M14 7.500h.01',
    music:'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
    dumbbell:'M6 7v10M3 9v6M18 7v10M21 9v6M6 12h12', coffee:'M4 8h13v5a6 6 0 0 1-6 6h-1a6 6 0 0 1-6-6zM17 9h1.500a2.500 2.500 0 0 1 0 5H17M8 2v3M12 2v3',
    camera:'M4 7h4l2-3h4l2 3h4v13H4zM12 17a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7z',
    rain:'M7 15a4.500 4.500 0 1 1 1-8.900A5.500 5.500 0 0 1 18.500 8 3.500 3.500 0 0 1 17 15zM8 18l-1 3M12 18l-1 3M16 18l-1 3',
    atom:'M12 13.500a1.500 1.500 0 1 0 0-3 1.500 1.500 0 0 0 0 3zM12 7c5.500 0 10 2.200 10 5s-4.500 5-10 5S2 14.800 2 12s4.500-5 10-5zM7.700 9.500C10.400 4.700 14.600 2 17 3.400s2.300 6.300-.400 11.100-7 7.500-9.400 6.100S5 14.300 7.700 9.500z',
    calculator:'M5 3h14v18H5zM8 7h8M8 12h.01M12 12h.01M16 12h.01M8 16h.01M12 16h.01M16 16h.01',
    crescent:'M17 16.500A8 8 0 1 1 13 4a6.500 6.500 0 0 0 4 12.500zM18 6.500l.800 1.700 1.700.800-1.700.800-.800 1.700-.800-1.700-1.700-.800 1.700-.800z',
    chip:'M7 7h10v10H7zM10 2v3M14 2v3M10 19v3M14 19v3M2 10h3M2 14h3M19 10h3M19 14h3',
    megaphone:'M4 10v4h3l9 5V5l-9 5zM19 9.500a3.500 3.500 0 0 1 0 5M8 14l1.500 6',
    eye:'M2.500 12S6 5.500 12 5.500 21.500 12 21.500 12 18 18.500 12 18.500 2.500 12 2.500 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
    focus:'M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5', gift:'M4 11h16v10H4zM3 7h18v4H3zM12 7v14M12 7S10.500 3 8.500 3.500 8 7 12 7zm0 0s1.500-4 3.500-3.500S16 7 12 7z',
    crown:'M4 18h16M4 15 3 6l5.500 4L12 4l3.500 6L21 6l-1 9z', rocket:'M12 15l-3-3c1-5 5-9 11-9 0 6-4 10-9 11zM9 12H5l3-4h3M12 15v4l4-3v-3M6 16c-2 .500-3 3-3 5 2 0 4.500-1 5-3',
    block:'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM5.600 5.600l12.800 12.800', box:'M3 7.500 12 3l9 4.500v9L12 21l-9-4.500zM3 7.500 12 12l9-4.500M12 12v9',
    save:'M5 3h12l2 2v16H5zM8 3v5h8V3M8 21v-7h8v7', hourglass:'M6 3h12M6 21h12M7 3c0 5 5 6 5 9s-5 4-5 9M17 3c0 5-5 6-5 9s5 4 5 9',
    bold:'M7 5h6a3.500 3.500 0 0 1 0 7H7zM7 12h7a3.500 3.500 0 0 1 0 7H7z', italic:'M11 5h7M6 19h7M14.500 5l-5 14',
    underline:'M7 4v7a5 5 0 0 0 10 0V4M5 20h14', strike:'M4 12h16M16 7c-.800-2-2.500-3-4.500-3C9 4 7.500 5.500 7.500 7.500M8 17c.800 2 2.500 3 4.500 3 2.500 0 4.500-1.500 4.500-4',
    color:'M6 16l6-12 6 12M8.500 11h7M4 20h16', highlight:'M9 14 4 19h6l2-2M9 14l8-10 4 4-9 9zM14 21h7',
    indent:'M4 5h16M10 10h10M10 14h10M4 19h16M4 9.500 7 12l-3 2.500', outdent:'M4 5h16M10 10h10M10 14h10M4 19h16M7 9.500 4 12l3 2.500',
    cloud:'M7 18a4.500 4.500 0 1 1 1-8.900A5.500 5.500 0 0 1 18.500 11a3.500 3.500 0 0 1-1.500 7z', 'cloud-off':'M3 3l18 18M7 18a4.500 4.500 0 0 1-.500-9M9.500 6.500A5.500 5.500 0 0 1 18.500 11a3.500 3.500 0 0 1 1.800 6M17 18H7',
    'mood-happy':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14a5 5 0 0 0 8 0M9 9.500h.01M15 9.500h.01',
    'mood-excited':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM7.500 13.500h9a4.500 4.500 0 0 1-9 0zM8 9.500 9 8l1 1.500M14 9.500 15 8l1 1.500',
    'mood-grateful':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14.500a5 5 0 0 0 8 0M7.500 9.500q1.500-2 3 0M13.500 9.500q1.500-2 3 0',
    'mood-calm':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.500 15q3.500 1.500 7 0M7.500 9.500q1.500 1.500 3 0M13.500 9.500q1.500 1.500 3 0',
    'mood-neutral':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.500 15h7M9 9.500h.01M15 9.500h.01',
    'mood-tired':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM10 15.500h4M7.500 10h3M13.500 10h3',
    'mood-sad':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 16a5 5 0 0 1 8 0M9 9.500h.01M15 9.500h.01',
    'mood-anxious':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 15.500q1.300-1.500 2.700 0t2.700 0 2.600 0M9 9.500h.01M15 9.500h.01',
    'mood-stressed':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8.500 16a4.500 4.500 0 0 1 7 0M7.500 8l3 2M16.500 8l-3 2',
    'mood-angry':'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 16.500a5 5 0 0 1 8 0M7.500 8.500l3 1.500M16.500 8.500l-3 1.500M9.500 11.500h.01M14.500 11.500h.01',
    'mood-none':'M12 21a9 9 0 0 1 0-18M16 4.200a9 9 0 0 1 3.800 3.800M21 12a9 9 0 0 1-1.200 4.500M16 19.800a9 9 0 0 1-2 .900M9 9.500h.01M15 9.500h.01'
  };
  const E = {'📖':'book-open','📔':'book','📕':'book','📓':'note','📚':'books','📝':'note','📄':'note','📋':'list','📅':'calendar','📆':'calendar','🗓':'calendar',
    '✨':'sparkle','✦':'sparkle','🌿':'leaf','🌱':'leaf','🪴':'leaf','💼':'briefcase','💡':'bulb','🎯':'target','❤':'heart','✈':'plane','🧠':'brain','🎨':'palette',
    '🙏':'heart','🌙':'moon','🔥':'flame','🎵':'music','🏋':'dumbbell','☕':'coffee','📷':'camera','🌧':'rain','🕰':'clock','🕯':'flame','⏳':'hourglass','⏰':'clock','🔭':'globe',
    '🏆':'trophy','🏅':'trophy','🗺':'map','💬':'message','⛰':'mountain','🧑':'user','👥':'users','📍':'pin','📌':'pin','🔖':'bookmark','🔎':'search','🔍':'search',
    '✍':'edit','✏':'edit','🗄':'archive','⚙':'settings','🔒':'lock','🌓':'contrast','☀':'sun','🖥':'monitor','🔄':'refresh','🔁':'refresh','⬇':'download','⬆':'upload',
    '🚪':'logout','🛠':'shield','🛡':'shield','🙂':'mood-happy','📈':'chart','🏠':'home','⚠':'warning','⛔':'block','🎉':'sparkle','🚀':'rocket','🎁':'gift','👑':'crown',
    '✅':'check','✓':'check','🔔':'bell','🔕':'bell','📣':'megaphone','➕':'plus','🟢':'check','👁':'eye','📦':'box','💾':'save','🧪':'bulb','🖼':'image','🎙':'mic','🗑':'trash','🫥':'mood-none'};
  const strip = s => String(s == null ? '' : s).replace(/\ufe0f/g, '').trim();
  function has(n){ return Object.prototype.hasOwnProperty.call(P, n); }
  /* ic('name') or ic('🔥') → inline SVG. Unknown values fall back to `fallback`. */
  function ic(name, cls, fallback){
    let n = strip(name);
    if(!has(n)) n = E[n] || fallback || 'note';
    return '<svg class="ic-svg ic-' + n + (cls ? ' ' + cls : '') + '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><path d="' + P[n] + '"/></svg>';
  }
  /* For values a person or admin typed (notification icon, custom mood emoji): map if known, otherwise keep their text. */
  function icOrText(v, fallback){
    const s = strip(v);
    if(!s) return ic(fallback || 'bell');
    if(has(s) || E[s]) return ic(s);
    return String(v).replace(/[&<>"]/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  }
  window.ic = ic; window.icOrText = icOrText; window.ICON_NAMES = Object.keys(P);
})();
