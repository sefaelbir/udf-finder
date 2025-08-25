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
    // Prevent overflow off-screen
    const rect = menu.getBoundingClientRect();
    const vw = window.innerWidth, vh = window.innerHeight;
    if(rect.right > vw) menu.style.left = Math.max(8, vw - rect.width - 8) + 'px';
    if(rect.bottom > vh) menu.style.top = Math.max(8, vh - rect.height - 8) + 'px';
    closeAllCopiesDropdowns();
  }

  // Delegate Enter/Space to trigger the row's open action
  function activateRow(row){
    const path = row.getAttribute('data-path');
    if(!path) return;
    if(shell && typeof shell.openPath === 'function'){
      shell.openPath(path).catch(console.warn);
    } else {
      fetch('/open', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path }) })
        .catch(()=> alert('Açma işlemi masaüstü sürümünde etkin olacaktır.'));
    }
  }

  if(list){
    // Double click to open
    list.addEventListener('dblclick', function(e){
      const row = e.target.closest('.result[tabindex="0"]');
      if(!row) return;
      activateRow(row);
      hideMenu();
    });

    // Right-click context menu on rows
    list.addEventListener('contextmenu', function(e){
      const row = e.target.closest('.result');
      if(!row) return;
      e.preventDefault();
      currentRow = row;
      // If right-clicked on a copy item, prefer its path
      const copyEl = e.target.closest('.copy-item');
      if(copyEl && copyEl.getAttribute('data-path')){
        selectedPath = copyEl.getAttribute('data-path');
      } else {
        selectedPath = row.getAttribute('data-path') || null;
      }
      showMenu(e.clientX, e.clientY);
    });

    // Keyboard: Enter/Space activates, arrows, home/end, page up/down
    list.addEventListener('keydown', async function(e){
      const row = e.target.closest('.result[tabindex="0"]');
      if(!row) return;
      const rlist = rows();
      const idx = rowIndex(row);
      if(e.key === 'Enter' || e.key === ' '){
        e.preventDefault();
        activateRow(row);
        hideMenu();
        return;
      }
      if(e.key === 'ArrowDown'){
        e.preventDefault();
        focusRowAt(idx+1);
        return;
      }
      if(e.key === 'ArrowUp'){
        e.preventDefault();
        focusRowAt(idx-1);
        return;
      }
      if(e.key === 'Home'){
        e.preventDefault();
        focusRowAt(0);
        return;
      }
      if(e.key === 'End'){
        e.preventDefault();
        focusRowAt(rlist.length-1);
        return;
      }
      if(e.key === 'PageDown'){
        e.preventDefault();
        focusRowAt(idx+5);
        return;
      }
      if(e.key === 'PageUp'){
        e.preventDefault();
        focusRowAt(idx-5);
        return;
      }
      if(e.key === 'Escape'){
        hideMenu();
        closeAllCopiesDropdowns();
        return;
      }
    });

    // Click on a row focuses it (for keyboard follow-up)
    list.addEventListener('click', function(e){
      const row = e.target.closest('.result[tabindex="0"]');
      if(row) {
        row.focus();
        setActive(row);
      }
    });

    // Toggle copies dropdown on badge click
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

  // On load, focus first row if any
  const first = rows()[0];
  if(first) { first.focus(); setActive(first); }

  // Global clicks: external links + hide menu/dropdowns
  document.addEventListener('click', function(e){
    // Open external links in default browser (Electron) or new tab (web)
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
      return; // stop other click handlers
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

  // Handle menu item actions
  if(menu){
    menu.addEventListener('click', async function(e){
      const item = e.target.closest('.ctx-item');
      if(!item || !currentRow) return;
      const action = item.getAttribute('data-action');
      const path = currentRow.getAttribute('data-path');
      switch(action){
        case 'open':
          activateRow(currentRow);
          break;
        case 'copy-path':
          try {
            const p = selectedPath || (currentRow && currentRow.getAttribute('data-path')) || '';
            await navigator.clipboard.writeText(p);
          } catch(err) {
            console.warn('Clipboard error', err);
          }
          break;
        case 'reveal':
          if(shell && typeof shell.showItemInFolder === 'function'){
            try { shell.showItemInFolder(path); } catch(err) { console.warn(err); }
          } else {
            try {
              await fetch('/reveal', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify({ path }) });
            } catch(err) {
              alert('Klasörde göster özelliği masaüstü sürümünde etkin olacaktır.');
            }
          }
          break;
      }
      hideMenu();
    });
  }
})();

 (function(){
      const input = document.getElementById('global-search');
      const clearBtn = document.querySelector('.search-clear');
      // Ctrl/Cmd+K shortcut focuses search
      document.addEventListener('keydown', function(e){
        if((e.ctrlKey || e.metaKey) && (e.key === 'k' || e.key === 'K')){
          e.preventDefault();
          if(input){ input.focus(); input.select(); }
        }
      });
      // Clear button
      if(clearBtn && input){
        clearBtn.addEventListener('click', function(){
          input.value = '';
          input.focus();
        });
      }
      // Make the whole chip clickable
      const rootPicker = document.getElementById('root-picker');
      const openPicker = async () => {
        try {
          const { ipcRenderer } = require('electron');
          const chosen = await ipcRenderer.invoke('choose-dir');
          if (chosen) {
            const encoded = encodeURIComponent(chosen);
            window.location.href = '/scan?dir=' + encoded;
          }
        } catch (err) {
          console.error('Klasör seçimi başarısız:', err);
          alert('Klasör seçimi sırasında bir hata oluştu.');
        }
      };
      if (rootPicker) {
        rootPicker.addEventListener('click', openPicker);
        // Keyboard accessibility
        rootPicker.addEventListener('keydown', function(e){
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            openPicker();
          }
        });
      }
    })();