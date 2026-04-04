/* ── Results list + context menu ── */
(function(){
  const list = document.querySelector('.results-list');
  const menu = document.getElementById('ctx-menu');
  let currentRow = null;
  let selectedPath = null;
  const electron = (()=>{ try { return require('electron'); } catch(e){ return null; } })();
  const shell = electron && electron.shell ? electron.shell : null;

  function closeAllCopiesDropdowns(){
    document.querySelectorAll('.copies-dropdown.open').forEach(el => el.classList.remove('open'));
  }

  function rows(){ return Array.from(document.querySelectorAll('.results-list .result[tabindex="0"]')); }
  function rowIndex(el){ return rows().indexOf(el); }
  function focusRowAt(i){ const r = rows(); if(!r.length) return; const clamped = Math.max(0, Math.min(i, r.length-1)); r[clamped].focus(); setActive(r[clamped]); }
  function setActive(el){ rows().forEach(x=>x.classList.toggle('is-active', x===el)); }

  function hideMenu(){
    if(menu){ menu.style.display = 'none'; menu.setAttribute('aria-hidden', 'true'); }
  }
  function showMenu(x,y){
    if(!menu) return;
    menu.style.left = x + 'px';
    menu.style.top  = y + 'px';
    menu.style.display = 'block';
    menu.setAttribute('aria-hidden', 'false');
    const rect = menu.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    if(rect.right > vw) menu.style.left = Math.max(8, vw - rect.width - 8) + 'px';
    if(rect.bottom > vh) menu.style.top = Math.max(8, vh - rect.height - 8) + 'px';
    closeAllCopiesDropdowns();
  }

  function activateRow(row){
    const p = row.getAttribute('data-path');
    if(!p) return;
    if(shell && typeof shell.openPath === 'function'){
      shell.openPath(p).catch(console.warn);
    } else {
      fetch('/open', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: p }) })
        .catch(console.warn);
    }
  }

  if(list){
    list.addEventListener('dblclick', function(e){
      const row = e.target.closest('.result[tabindex="0"]');
      if(!row) return;
      activateRow(row);
      hideMenu();
    });

    list.addEventListener('contextmenu', function(e){
      const row = e.target.closest('.result');
      if(!row) return;
      e.preventDefault();
      currentRow = row;
      const copyEl = e.target.closest('.copy-item');
      if(copyEl && copyEl.getAttribute('data-path')){
        selectedPath = copyEl.getAttribute('data-path');
      } else {
        selectedPath = row.getAttribute('data-path') || null;
      }
      showMenu(e.clientX, e.clientY);
    });

    list.addEventListener('keydown', async function(e){
      const row = e.target.closest('.result[tabindex="0"]');
      if(!row) return;
      const rlist = rows();
      const idx = rowIndex(row);
      if(e.key === 'Enter' || e.key === ' '){ e.preventDefault(); activateRow(row); hideMenu(); return; }
      if(e.key === 'ArrowDown'){ e.preventDefault(); focusRowAt(idx+1); return; }
      if(e.key === 'ArrowUp'){ e.preventDefault(); focusRowAt(idx-1); return; }
      if(e.key === 'Home'){ e.preventDefault(); focusRowAt(0); return; }
      if(e.key === 'End'){ e.preventDefault(); focusRowAt(rlist.length-1); return; }
      if(e.key === 'PageDown'){ e.preventDefault(); focusRowAt(idx+5); return; }
      if(e.key === 'PageUp'){ e.preventDefault(); focusRowAt(idx-5); return; }
      if(e.key === 'Escape'){ hideMenu(); closeAllCopiesDropdowns(); return; }
    });

    list.addEventListener('click', function(e){
      const row = e.target.closest('.result[tabindex="0"]');
      if(row) { row.focus(); setActive(row); }
    });

    list.addEventListener('click', function(e){
      const badge = e.target.closest('.badge-copies');
      if(!badge) return;
      const row = e.target.closest('.result');
      if(!row) return;
      const dropdown = row.querySelector('.copies-dropdown');
      if(!dropdown) return;
      const isOpen = dropdown.classList.contains('open');
      closeAllCopiesDropdowns();
      if(!isOpen) dropdown.classList.add('open');
    });
  }

  const first = rows()[0];
  if(first) { first.focus(); setActive(first); }

  document.addEventListener('click', function(e){
    const ext = e.target.closest && e.target.closest('.external-link, a[data-external]');
    if (ext) {
      e.preventDefault();
      const url = ext.getAttribute('data-external') || ext.getAttribute('href');
      if (url) {
        if (shell && typeof shell.openExternal === 'function') {
          shell.openExternal(url).catch(console.warn);
        } else {
          window.open(url, '_blank');
        }
      }
      return;
    }
    const clickedInsideMenu = menu && menu.contains ? menu.contains(e.target) : false;
    const clickedBadge = e.target.closest && e.target.closest('.badge-copies');
    const clickedDropdown = e.target.closest && e.target.closest('.copies-dropdown');
    if(!clickedInsideMenu) { hideMenu(); selectedPath = null; }
    if(!clickedBadge && !clickedDropdown) { closeAllCopiesDropdowns(); }
  });
  window.addEventListener('blur', hideMenu);
  window.addEventListener('scroll', hideMenu, true);
  window.addEventListener('scroll', closeAllCopiesDropdowns, true);

  if(menu){
    menu.addEventListener('click', async function(e){
      const item = e.target.closest('.ctx-item');
      if(!item || !currentRow) return;
      const action = item.getAttribute('data-action');
      const p = currentRow.getAttribute('data-path');
      switch(action){
        case 'open':
          activateRow(currentRow);
          break;
        case 'copy-path':
          try {
            const cp = selectedPath || (currentRow && currentRow.getAttribute('data-path')) || '';
            await navigator.clipboard.writeText(cp);
          } catch(err) { console.warn('Clipboard error', err); }
          break;
        case 'reveal':
          if(shell && typeof shell.showItemInFolder === 'function'){
            try { shell.showItemInFolder(p); } catch(err) { console.warn(err); }
          } else {
            fetch('/reveal', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path: p }) })
              .catch(console.warn);
          }
          break;
        case 'quick-look': {
          const qlPath = selectedPath || (currentRow && currentRow.getAttribute('data-path')) || '';
          if(!qlPath) break;
          if(electron && electron.ipcRenderer){
            electron.ipcRenderer.invoke('quick-look', qlPath).catch(console.warn);
          } else {
            window.open('/preview-window?path=' + encodeURIComponent(qlPath), '_blank', 'width=680,height=780');
          }
          break;
        }
      }
      hideMenu();
    });
  }
})();

/* ── i18n: update data-i18n elements dynamically ── */
function applyLocale(t) {
  document.querySelectorAll('[data-i18n]').forEach(function(el) {
    const key = el.getAttribute('data-i18n');
    if (t[key] !== undefined) el.textContent = t[key];
  });
}

/* ── Loading overlay ── */
function showScanLoading() {
  const msg = (document.body && document.body.getAttribute('data-msg-scanning')) || 'Scanning…';
  let overlay = document.getElementById('scan-loading');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'scan-loading';
    overlay.innerHTML = '<div class="scan-spinner"></div><div class="scan-msg-text">' + msg + '</div>';
    document.body.appendChild(overlay);
  }
  overlay.classList.add('is-visible');
}

/* ── Search shortcut + folder picker ── */
(function(){
  const input = document.getElementById('global-search');
  document.addEventListener('keydown', function(e){
    if((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')){
      e.preventDefault();
      if(input){ input.focus(); input.select(); }
    }
  });

  const rootPicker = document.getElementById('root-picker');
  const dirForm    = document.getElementById('dir-form');
  const dirInput   = document.getElementById('dir-input');
  const dirCancel  = document.querySelector('.dir-cancel');

  const isElectron = (function(){ try { return !!require('electron').ipcRenderer; } catch(_){ return false; } })();

  function showDirForm() {
    if (!dirForm || !rootPicker) return;
    rootPicker.style.display = 'none';
    dirForm.style.display = 'flex';
    if (dirInput) { dirInput.value = ''; dirInput.focus(); }
  }

  function hideDirForm() {
    if (!dirForm || !rootPicker) return;
    dirForm.style.display = 'none';
    rootPicker.style.display = '';
  }

  const openPicker = async () => {
    if (isElectron) {
      try {
        const { ipcRenderer } = require('electron');
        const chosen = await ipcRenderer.invoke('choose-dir');
        if (chosen) { showScanLoading(); window.location.href = '/scan?dir=' + encodeURIComponent(chosen); }
      } catch (err) {
        console.error('Folder selection failed:', err);
      }
    } else {
      showDirForm();
    }
  };

  if (rootPicker) {
    rootPicker.addEventListener('click', openPicker);
    rootPicker.addEventListener('keydown', function(e){
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openPicker(); }
    });
  }
  const dirFormEl = document.getElementById('dir-form');
  if (dirFormEl) dirFormEl.addEventListener('submit', showScanLoading);
  if (dirCancel) dirCancel.addEventListener('click', hideDirForm);
  if (dirInput) {
    dirInput.addEventListener('keydown', function(e){
      if (e.key === 'Escape') hideDirForm();
    });
  }
})();

/* ── Theme + Settings modal ── */
(function(){
  let ipcRenderer = null;
  try { ipcRenderer = require('electron').ipcRenderer; } catch(_) {}

  function setNativeThemeSource(v){
    if (!ipcRenderer || !ipcRenderer.invoke) return;
    ipcRenderer.invoke('set-theme-source', v).catch(()=>{});
  }

  function applyTheme(value, opts){
    const v = (value === 'light' || value === 'dark' || value === 'system') ? value : 'system';
    document.documentElement.setAttribute('data-theme', v);
    if (opts && opts.save) {
      try { localStorage.setItem('themeSource', v); } catch(_) {}
    }
    if (opts && opts.native) setNativeThemeSource(v);
  }

  /* ── Initial theme from localStorage or server-rendered data-theme ── */
  const saved = (function(){ try { return localStorage.getItem('themeSource'); } catch(_) { return null; } })();
  if (saved === 'light' || saved === 'dark' || saved === 'system') {
    applyTheme(saved, {});
  }

  /* ── Modal ── */
  const modal   = document.getElementById('settings-modal');
  const openBtn = document.getElementById('settings-btn');
  const closeBtn = document.getElementById('modal-close');

  function openModal(){
    if(!modal) return;
    modal.setAttribute('aria-hidden', 'false');
    // Reflect current theme in buttons
    const cur = (function(){ try { return localStorage.getItem('themeSource') || 'system'; } catch(_){ return 'system'; } })();
    modal.querySelectorAll('.setting-opt[data-theme]').forEach(btn => {
      btn.classList.toggle('is-active', btn.getAttribute('data-theme') === cur);
    });
  }

  function closeModal(){
    if(!modal) return;
    modal.setAttribute('aria-hidden', 'true');
  }

  if(openBtn) openBtn.addEventListener('click', openModal);
  if(closeBtn) closeBtn.addEventListener('click', closeModal);
  if(modal){
    modal.addEventListener('click', function(e){
      if(e.target === modal) closeModal();
    });
  }

  document.addEventListener('keydown', function(e){
    if(e.key === 'Escape' && modal && modal.getAttribute('aria-hidden') === 'false') closeModal();
  });

  /* ── Theme option buttons ── */
  if(modal){
    modal.addEventListener('click', function(e){
      const btn = e.target.closest('.setting-opt[data-theme]');
      if(!btn) return;
      const theme = btn.getAttribute('data-theme');
      applyTheme(theme, { save: true, native: true });
      // Save to server config too
      fetch('/settings', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ theme }) }).catch(()=>{});
      // Update active state
      modal.querySelectorAll('.setting-opt[data-theme]').forEach(b => b.classList.toggle('is-active', b === btn));
    });

    /* ── Language option buttons ── */
    modal.addEventListener('click', function(e){
      const btn = e.target.closest('.lang-opt[data-lang]');
      if(!btn) return;
      const lang = btn.getAttribute('data-lang');
      fetch('/settings', { method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ lang }) })
        .then(function(){ return fetch('/api/locale?lang=' + encodeURIComponent(lang)); })
        .then(function(r){ return r.json(); })
        .then(function(newT){
          document.documentElement.setAttribute('lang', lang);
          modal.querySelectorAll('.lang-opt[data-lang]').forEach(function(b){
            b.classList.toggle('is-active', b.getAttribute('data-lang') === lang);
          });
          applyLocale(newT);
        })
        .catch(console.warn);
    });
  }

  document.addEventListener('DOMContentLoaded', function(){
    if(saved === 'light' || saved === 'dark' || saved === 'system'){
      setNativeThemeSource(saved);
    } else {
      setNativeThemeSource('system');
    }
  });
})();

/* ── Pagination ── */
(function(){
  const PAGE_SIZE = 50;
  const list = document.querySelector('.results-list[data-show-more]');
  if (!list) return;
  const allResults = Array.from(list.querySelectorAll('.result[tabindex="0"]'));
  if (allResults.length <= PAGE_SIZE) return;

  const label = list.getAttribute('data-show-more') || 'Show more';
  let shown = PAGE_SIZE;

  allResults.forEach(function(r, i){ if (i >= PAGE_SIZE) r.classList.add('result--hidden'); });

  const wrap = document.createElement('div');
  wrap.className = 'show-more-wrap';
  const btn = document.createElement('button');
  btn.className = 'show-more-btn';
  btn.type = 'button';

  function update(){ btn.textContent = label + ' (' + (allResults.length - shown) + ')'; }
  update();

  btn.addEventListener('click', function(){
    const next = Math.min(shown + PAGE_SIZE, allResults.length);
    for (let i = shown; i < next; i++) allResults[i].classList.remove('result--hidden');
    shown = next;
    if (shown >= allResults.length) wrap.remove(); else update();
  });

  wrap.appendChild(btn);
  list.after(wrap);
})();
