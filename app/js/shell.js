/* JournalOS shell behaviour.
   1. Smart chrome: the top bar and the page's toolbar slide away while you
      scroll down and return as soon as you scroll up (or reach the top).
   2. Bars that belong together are grouped into one stack that sticks under
      the top bar. Nothing here creates a nested scroll area.
   Only transforms are animated, so content never jumps. */
(function(){
  'use strict';
  const root = document.documentElement;
  const HIDE_AFTER = 28;   // px of steady downward scroll before hiding
  const SHOW_AFTER = 14;   // px of steady upward scroll before showing
  let lastY = 0, run = 0, raf = 0, quiet = 0;

  const bars = () => document.querySelectorAll('#main [data-chrome-bar], #main .pt-stack.sticky, #main .settings-nav');
  function measure(){
    bars().forEach(b => {
      const top = parseFloat(getComputedStyle(b).top) || 0;
      const stuck = window.scrollY > 8 && b.getBoundingClientRect().top <= top + 1.5;
      b.classList.toggle('is-stuck', stuck);
    });
  }
  // Never move the chrome away from something the person is using.
  function busy(){
    const a = document.activeElement;
    if(a && a.closest && a.closest('.topbar, [data-chrome-bar], .pt-stack') && a.matches('input, textarea, select')) return true;
    return !!document.querySelector('.uk-pop.show, .lp.show, .theme-pop.show, .nf-panel.show, .profile-menu.show, .sidebar.open, .modal-backdrop.show, .sheet-backdrop.show, #qaFan.show');
  }
  const show = () => { root.classList.remove('chrome-hidden'); run = 0; };
  const hide = () => { if(!busy()) root.classList.add('chrome-hidden'); };

  function onScroll(){
    if(raf) return;
    raf = requestAnimationFrame(() => {
      raf = 0;
      const max = Math.max(0, root.scrollHeight - window.innerHeight);
      const y = Math.min(Math.max(0, window.scrollY), max);   // ignore iOS rubber-banding
      const dy = y - lastY; lastY = y;
      document.body.classList.toggle('hdr-scrolled', y > 4);
      measure();
      if(performance.now() < quiet) return;                    // a screen change moved the page, not the person
      if(y < 48){ show(); return; }
      if(!dy) return;
      if((dy > 0) !== (run > 0)) run = 0;
      run += dy;
      if(run > HIDE_AFTER) hide();
      else if(run < -SHOW_AFTER) show();
    });
  }

  /* group neighbouring tab / filter bars into one sticky stack (runs before paint) */
  const SEL = '.fb-tabs, .fb';
  function stack(){
    const main = document.getElementById('main'); if(!main) return;
    const isBar = n => !!(n && n.matches && n.matches(SEL));
    let first;
    while((first = [...main.querySelectorAll(SEL)].find(el => !el.closest('.pt-stack')))){
      const s = document.createElement('div'); s.className = 'pt-stack'; first.before(s);
      for(let n = first; isBar(n); ){ const next = n.nextElementSibling; s.appendChild(n); n = next; }
    }
    main.querySelectorAll('.pt-stack').forEach((s, i) => s.classList.toggle('sticky', i === 0));
    measure();
  }

  function reset(){ quiet = performance.now() + 350; lastY = Math.max(0, window.scrollY); show(); measure(); }

  addEventListener('scroll', onScroll, {passive:true});
  addEventListener('resize', onScroll);
  document.addEventListener('focusin', e => { if(e.target.closest && e.target.closest('.topbar, [data-chrome-bar]')) show(); });
  const main = document.getElementById('main');
  if(main) new MutationObserver(stack).observe(main, {childList:true});

  window.Shell = {reset, show, measure};
})();
