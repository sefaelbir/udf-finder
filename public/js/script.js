(function(){
  const list = document.querySelector('.results-list');
  const menu = document.getElementById('ctx-menu');
  let currentRow = null;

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
  }

  // Delegate Enter/Space to trigger the row's open action
  function activateRow(row){
    const path = row.getAttribute('data-path');
    if(!path) return;
    if(window.electronAPI && typeof window.electronAPI.openPath === 'function'){
      window.electronAPI.openPath(path).catch(console.warn);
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
      showMenu(e.clientX, e.clientY);
    });

    // Keyboard: Enter/Space activates, arrows, home/end, page up/down, copy shortcut
    list.addEventListener('keydown', async function(e){
      const row = e.target.closest('.result[tabindex="0"]');
      if(!row) return;
      const rlist = rows();
      const idx = rowIndex(row);
      const meta = e.ctrlKey || e.metaKey;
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
      if(meta && (e.key === 'c' || e.key === 'C')){
        e.preventDefault();
        try { await navigator.clipboard.writeText(row.getAttribute('data-path') || ''); } catch(err) { console.warn('Clipboard error', err); }
        return;
      }
      if(e.key === 'Escape'){ hideMenu(); return; }
    });

    // Click on a row focuses it (for keyboard follow-up)
    list.addEventListener('click', function(e){
      const row = e.target.closest('.result[tabindex="0"]');
      if(row) {
        row.focus();
        setActive(row);
      }
    });
  }

  // On load, focus first row if any
  const first = rows()[0];
  if(first) { first.focus(); setActive(first); }

  // Global clicks hide the menu unless clicking inside
  document.addEventListener('click', function(e){
    if(!menu.contains(e.target)) hideMenu();
  });
  window.addEventListener('blur', hideMenu);
  window.addEventListener('scroll', hideMenu, true);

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
            await navigator.clipboard.writeText(path || '');
          } catch(err) {
            console.warn('Clipboard error', err);
          }
          break;
        case 'reveal':
          // Prefer Electron API if present; fallback to optional HTTP endpoint; otherwise notify
          if(window.electronAPI && typeof window.electronAPI.revealInFolder === 'function'){
            try { await window.electronAPI.revealInFolder(path); } catch(err) { console.warn(err); }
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