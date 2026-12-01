/* Local desktop adapter for the bundled RietX plot. */
(() => {
  // Descending phase abundance: majority red, first minority blue, second minority green.
  const phasePalette = ['#d62728', '#1769aa', '#228833', '#a65c00', '#6953b3', '#a33a89'];
  const darkPhasePalette = ['#ff7777', '#75baff', '#7cdb89', '#f5bd70', '#b8a5fa', '#ef94d2'];
  const phaseIndices = new Map();
  const phaseFractions = new Map();
  function rankPhaseColors(rows) {
    // Use the engine's quantitative phase analysis, never raw scale factors
    // (which cannot be compared directly across different compositions).
    phaseFractions.clear();
    if (!rows?.length || rows.some(row => !Number.isFinite(row.weight_fraction))) return;
    const ranked = [...rows].sort((a, b) => b.weight_fraction - a.weight_fraction);
    phaseIndices.clear();
    ranked.forEach((row, i) => {
      phaseIndices.set(row.name, i);
      phaseFractions.set(row.name, row.weight_fraction);
    });
  }
  function phaseColor(name) {
    if (!phaseIndices.has(name)) phaseIndices.set(name, phaseIndices.size);
    const palette = document.documentElement.dataset.theme === 'dark' ? darkPhasePalette : phasePalette;
    return palette[phaseIndices.get(name) % palette.length];
  }
  function colorPhaseLabels() {
    document.querySelectorAll('nav.phases button').forEach(button => phaseColor(button.textContent.trim()));
    document.querySelectorAll('.curves button, nav.phases button, .readout .key').forEach(label => {
      const name = label.textContent.trim();
      if (label.matches('.readout .key')) {
        let percentage = label.parentElement.querySelector('.desktop-phase-percentage');
        const fraction = phaseFractions.get(name);
        if (Number.isFinite(fraction)) {
          if (!percentage) {
            percentage = document.createElement('span');
            percentage.className = 'desktop-phase-percentage';
            percentage.title = 'Refined crystalline phase weight percentage';
            label.after(percentage);
          }
          const text = `[${(fraction * 100).toFixed(2)}%]`;
          if (percentage.textContent !== text) percentage.textContent = text;
          percentage.style.color = phaseColor(name);
        } else percentage?.remove();
      }
      if (!phaseIndices.has(name)) {
        label.classList.remove('desktop-phase-label');
        label.style.removeProperty('--desktop-phase-color');
        return;
      }
      label.classList.add('desktop-phase-label');
      label.style.setProperty('--desktop-phase-color', phaseColor(name));
    });
  }
  function positionFitRange(protocol) {
    const state = protocol.__fitRange;
    if (!state || state.editor.hidden) return;
    const { button, editor } = state;
    const plot = protocol.closest('.desktop-pattern-section')?.querySelector('[aria-label="diffraction pattern"]');
    const bounds = plot?.getBoundingClientRect();
    const area = plot?._fullLayout?._size;
    const left = Math.max(8, bounds ? bounds.left + (area?.l || 0) + 4 : 8);
    const right = Math.min(innerWidth - 8, bounds ? bounds.left + (area ? area.l + area.w : bounds.width) - 4 : innerWidth - 8);
    const top = Math.max(8, bounds ? bounds.top + (area?.t || 0) + 4 : 8);
    const bottom = Math.min(innerHeight - 8, bounds ? bounds.top + (area ? area.t + area.h : bounds.height) - 4 : innerHeight - 8);
    editor.style.maxWidth = `${Math.max(0, right - left)}px`;
    editor.style.maxHeight = `${Math.max(0, bottom - top)}px`;
    const anchor = button.getBoundingClientRect();
    editor.style.left = `${Math.max(left, Math.min(anchor.left, right - editor.offsetWidth))}px`;
    editor.style.top = `${Math.max(top, Math.min(anchor.bottom + 6, bottom - editor.offsetHeight))}px`;
  }
  function configureFitRange(protocol) {
    if (protocol.__fitRange) {
      const { button, editor, inputs } = protocol.__fitRange;
      if (editor.hidden) button.title = `Fit range: ${inputs[0].value || inputs[0].placeholder || 'minimum'} – ${inputs[1].value || inputs[1].placeholder || 'maximum'}° 2θ`;
      else positionFitRange(protocol);
      return;
    }
    const labels = [...protocol.querySelectorAll(':scope > label')].slice(0, 2);
    const inputs = labels.map(label => label.querySelector('input'));
    const set = [...protocol.children].find(node => node.tagName === 'BUTTON' && node.textContent === 'Set');
    const all = [...protocol.children].find(node => node.tagName === 'BUTTON' && node.textContent === 'All');
    if (inputs.length !== 2 || inputs.some(input => !input) || !set) return;
    const button = document.createElement('button');
    button.type = 'button'; button.className = 'ghost desktop-fit-range-button'; button.textContent = 'Fit Range';
    button.setAttribute('aria-expanded', 'false');
    const editor = document.createElement('div');
    editor.className = 'desktop-fit-range-editor'; editor.hidden = true;
    editor.setAttribute('role', 'dialog'); editor.setAttribute('aria-label', 'Fit Range');
    const error = document.createElement('span'); error.className = 'desktop-fit-range-error'; error.setAttribute('role', 'alert');
    const cancel = document.createElement('button'); cancel.type = 'button'; cancel.className = 'ghost'; cancel.textContent = 'Cancel';
    protocol.prepend(button); protocol.appendChild(editor);
    const actions = document.createElement('div'); actions.className = 'desktop-fit-range-actions';
    const arm = protocol.querySelector(':scope > .arm');
    if (arm) actions.appendChild(arm);
    actions.appendChild(cancel);
    editor.append(...labels, set); if (all) editor.appendChild(all); editor.append(actions, error);
    // RietX's native binding expects strings; validate integer values before submitting.
    inputs.forEach((input, i) => { input.inputMode = 'numeric'; input.setAttribute('aria-label', i ? 'Maximum 2θ' : 'Minimum 2θ'); });
    labels[0].querySelector('span').textContent = 'From'; labels[1].querySelector('span').textContent = 'To';
    let original;
    const updateInput = (input, value) => {
      input.value = value;
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };
    const close = restore => {
      if (restore && original) inputs.forEach((input, i) => updateInput(input, original[i]));
      editor.hidden = true; button.setAttribute('aria-expanded', 'false');
      configureFitRange(protocol); button.focus();
    };
    button.onclick = () => {
      if (!editor.hidden) { close(true); return; }
      original = inputs.map(input => input.value);
      inputs.forEach((input, i) => { if (input.value !== '') updateInput(input, String(i ? Math.floor(Number(input.value)) : Math.ceil(Number(input.value)))); });
      error.textContent = ''; editor.hidden = false; button.setAttribute('aria-expanded', 'true');
      positionFitRange(protocol);
      inputs[0].focus(); inputs[0].select();
    };
    set.addEventListener('click', event => {
      const values = inputs.map(input => Number(input.value));
      if (inputs.some(input => input.value.trim() === '') || !values.every(Number.isSafeInteger) || values[0] >= values[1]) {
        event.preventDefault(); event.stopImmediatePropagation();
        error.textContent = 'Enter whole numbers, with From smaller than To.';
        return;
      }
      setTimeout(() => close(false), 0);
    }, true);
    all?.addEventListener('click', () => setTimeout(() => close(false), 0));
    // Let the native handler arm the plot, then clear the popup for dragging.
    arm?.addEventListener('click', event => {
      if (event.target.closest('button')) setTimeout(() => close(true), 0);
    });
    cancel.onclick = () => close(true);
    editor.addEventListener('keydown', event => {
      if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(true); }
      if (event.key === 'Enter' && inputs.includes(event.target)) { event.preventDefault(); event.stopPropagation(); set.click(); }
    }, true);
    protocol.__fitRange = { button, editor, inputs };
    configureFitRange(protocol);
  }
  let initializedTab = false;
  function installTabNavigation() {
    const nav = document.querySelector('nav.tabs');
    if (!nav || nav.hasAttribute('data-desktop-tab-navigation')) return;
    const primary = ['Model', 'Plan', 'Parameters', 'History', 'Report'];
    const advanced = ['Peaks', 'Text', 'Series', 'Build'];
    const native = new Map([...nav.querySelectorAll(':scope > button.tab')].map(button => [button.textContent.trim(), button]));
    if (![...primary, ...advanced].every(label => native.has(label))) return;

    const trigger = document.createElement('button');
    trigger.type = 'button';
    trigger.className = 'tab';
    trigger.textContent = 'Advanced ▾';
    trigger.dataset.desktopAdvanced = '';
    trigger.setAttribute('aria-haspopup', 'menu');
    trigger.setAttribute('aria-expanded', 'false');
    const menu = document.createElement('div');
    menu.id = 'desktop-advanced-views';
    menu.className = 'desktop-advanced-menu';
    menu.setAttribute('popover', 'auto');
    menu.setAttribute('role', 'menu');
    menu.setAttribute('aria-label', 'Advanced views');
    trigger.setAttribute('aria-controls', menu.id);

    function closeMenu() {
      menu.hidePopover();
      trigger.focus();
    }
    function viewButton(label, inMenu = false) {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'tab';
      button.textContent = label;
      button.dataset.desktopView = label;
      if (inMenu) {
        button.setAttribute('role', 'menuitemradio');
        button.tabIndex = -1;
      }
      button.addEventListener('click', () => {
        native.get(label).click();
        if (inMenu) closeMenu();
      });
      return button;
    }
    const tabs = primary.map(label => viewButton(label));
    const items = advanced.map(label => viewButton(label, true));
    menu.append(...items);
    const syncSelection = () => {
      for (const button of [...tabs, ...items]) {
        const selected = native.get(button.dataset.desktopView).classList.contains('on');
        button.classList.toggle('on', selected);
        if (menu.contains(button)) button.setAttribute('aria-checked', String(selected));
        else if (selected) button.setAttribute('aria-current', 'page');
        else button.removeAttribute('aria-current');
      }
      const selected = items.find(button => button.classList.contains('on'));
      trigger.classList.toggle('on', !!selected);
      trigger.title = selected ? `Advanced — ${selected.textContent}` : 'Advanced views';
      trigger.setAttribute('aria-label', selected ? `Advanced, ${selected.textContent} active` : 'Advanced');
    };
    function openMenu(last = false) {
      if (!menu.matches(':popover-open')) menu.showPopover({source:trigger});
      const bounds = trigger.getBoundingClientRect();
      menu.style.left = `${Math.max(4, Math.min(bounds.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 4))}px`;
      const below = bounds.bottom + 4;
      const top = below + menu.offsetHeight <= innerHeight - 4 ? below : Math.max(4, bounds.top - menu.offsetHeight - 4);
      menu.style.top = `${top}px`;
      (items.find(button => button.classList.contains('on')) ?? items[last ? items.length-1 : 0]).focus();
    }
    trigger.onclick = () => menu.matches(':popover-open') ? closeMenu() : openMenu();
    trigger.onkeydown = event => {
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      event.preventDefault();
      openMenu(event.key === 'ArrowUp');
    };
    menu.addEventListener('toggle', () => trigger.setAttribute('aria-expanded', String(menu.matches(':popover-open'))));
    menu.onkeydown = event => {
      if (event.key === 'Tab' || event.key === 'Escape') {
        if (event.key === 'Escape') event.preventDefault();
        event.stopPropagation();
        closeMenu();
        return;
      }
      const index = items.indexOf(document.activeElement);
      let next;
      if (event.key === 'Home') next = 0;
      if (event.key === 'End') next = items.length - 1;
      if (event.key === 'ArrowDown') next = (index + 1) % items.length;
      if (event.key === 'ArrowUp') next = (index + items.length - 1) % items.length;
      if (next === undefined) return;
      event.preventDefault();
      items[next].focus();
    };

    // Leave the framework-owned buttons and their IDs in place. Guide links
    // update the same native selection, which remains the source of truth.
    const observer = new MutationObserver(syncSelection);
    for (const button of native.values()) {
      button.dataset.desktopTabSource = '';
      observer.observe(button, {attributes:true, attributeFilter:['class']});
    }
    nav.dataset.desktopTabNavigation = '';
    nav.setAttribute('aria-label', 'Refinement views');
    nav.append(...tabs, trigger, menu);
    if (!initializedTab) {
      initializedTab = true;
      // RietX 1.4.0 starts on Parameters and has no saved tab preference.
      if (native.get('Parameters').classList.contains('on')) native.get('Model').click();
    }
    syncSelection();
  }
  function installToolbar() {
    const headerSelector = 'header:has(.controls):has(> .title)';
    let dispersionStatus;
    const updateDispersionIndicator = header => {
      if (!header || !dispersionStatus) return;
      let indicator = header.querySelector('[data-desktop-dispersion]');
      if (!indicator) {
        indicator = document.createElement('button');
        indicator.type = 'button';
        indicator.textContent = '!';
        indicator.dataset.desktopDispersion = '';
        indicator.setAttribute('aria-haspopup', 'dialog');
        indicator.onclick = () => {
          const {left,bottom} = indicator.getBoundingClientRect();
          window.parent.postMessage({type:'cif-open-dispersion',left,bottom}, '*');
        };
        header.querySelector(':scope > .title').after(indicator);
      }
      const label = dispersionStatus.label + (dispersionStatus.warning ? ' · Warning details available' : '');
      indicator.title = label;
      indicator.setAttribute('aria-label', label);
      indicator.toggleAttribute('data-dispersion-warning', dispersionStatus.warning);
    };
    const send = (button, type) => {
      button.disabled = true;
      window.parent.postMessage({ type }, '*');
    };
    const refresh = () => {
      installTabNavigation();
      colorPhaseLabels();
      const plot = document.querySelector('[aria-label="diffraction pattern"]');
      const section = plot?.parentElement;
      if (section) {
        section.classList.add('desktop-pattern-section');
        let panel = section.querySelector('.desktop-plot-controls');
        if (!panel) {
          panel = document.createElement('aside');
          panel.className = 'desktop-plot-controls desktop-plot-controls-collapsed';
          panel.setAttribute('aria-label', 'Plot controls');
          const header = document.createElement('div');
          header.className = 'desktop-plot-controls-header';
          header.title = 'Drag to move. Double-click to restore the default position.';
          let moving;
          header.addEventListener('pointerdown', event => {
            if (event.button !== 0 || event.target.closest('button, input, .protocol')) return;
            event.preventDefault();
            moving = { x: event.clientX, y: event.clientY, left: panel.offsetLeft, top: panel.offsetTop };
            header.setPointerCapture(event.pointerId);
          });
          header.addEventListener('pointermove', event => {
            if (!moving) return;
            const area = plot._fullLayout?._size;
            panel.__position = { x: moving.left + event.clientX - moving.x - plot.offsetLeft - (area?.l || 0),
              y: moving.top + event.clientY - moving.y - plot.offsetTop - (area?.t || 0) };
            refresh();
          });
          const stopMoving = () => { moving = null; };
          header.addEventListener('pointerup', stopMoving);
          header.addEventListener('pointercancel', stopMoving);
          header.addEventListener('lostpointercapture', stopMoving);
          header.addEventListener('dblclick', event => {
            if (event.target.closest('button, input, .protocol')) return;
            delete panel.__position; refresh();
          });
          const body = document.createElement('div');
          body.className = 'desktop-plot-controls-body';
          body.hidden = true;
          body.id = 'desktop-plot-controls-body';
          const toggle = document.createElement('button');
          toggle.type = 'button'; toggle.className = 'ghost';
          toggle.textContent = 'Show plot controls';
          toggle.setAttribute('aria-label', 'Show plot controls');
          toggle.setAttribute('aria-expanded', 'false');
          toggle.setAttribute('aria-controls', body.id);
          toggle.onclick = () => {
            const collapsed = panel.classList.toggle('desktop-plot-controls-collapsed');
            body.hidden = collapsed;
            toggle.textContent = collapsed ? 'Show plot controls' : 'Hide';
            toggle.setAttribute('aria-label', collapsed ? 'Show plot controls' : 'Hide plot controls');
            toggle.setAttribute('aria-expanded', String(!collapsed));
            refresh();
          };
          header.append(toggle);
          panel.append(header, body);
          section.appendChild(panel);
        }
        for (const selector of ['.knobs']) {
          const control = section.querySelector(`:scope > ${selector}`);
          if (control) panel.querySelector('.desktop-plot-controls-body').appendChild(control);
        }
        const toggleRow = panel.querySelector('.desktop-plot-controls-header');
        // Keep the toggle above the controls in both states, including when dragged.
        if (panel.firstElementChild !== toggleRow) panel.prepend(toggleRow);
        const area = plot._fullLayout?._size;
        let strip = section.querySelector('.desktop-plot-strip');
        if (!strip) {
          strip = document.createElement('div');
          strip.className = 'desktop-plot-strip';
          section.insertBefore(strip, plot);
        }
        const readout = section.querySelector('.readout');
        if (readout) {
          readout.classList.add('desktop-plot-readout');
          if (readout.parentElement !== strip) strip.prepend(readout);
        }
        const protocol = section.querySelector('.protocol');
        if (protocol && protocol.parentElement !== toggleRow) toggleRow.prepend(protocol);
        if (protocol) configureFitRange(protocol);
        strip.style.marginLeft = `${area?.l ?? 60}px`;
        strip.style.marginRight = `${area?.r ?? 0}px`;
        if (panel.__position && area) {
          const x = Math.max(0, Math.min(panel.__position.x, area.w - panel.offsetWidth));
          const y = Math.max(0, Math.min(panel.__position.y, area.h - panel.offsetHeight));
          panel.style.left = `${plot.offsetLeft + area.l + x}px`;
          panel.style.top = `${plot.offsetTop + area.t + y}px`;
          panel.style.right = 'auto';
        } else {
          panel.style.left = 'auto';
          panel.style.top = `${plot.offsetTop + (area?.t ?? 80)}px`;
          panel.style.right = `${section.clientWidth - plot.offsetLeft - plot.clientWidth + (area?.r ?? 0)}px`;
        }
        if (protocol) positionFitRange(protocol);
        if (!section.__desktopResize) {
          section.__desktopResize = new ResizeObserver(refresh);
          section.__desktopResize.observe(section);
        }
      }
      const header = document.querySelector(headerSelector);
      if (!header) return;
      updateDispersionIndicator(header);
      const controls = header.querySelector('.controls');
      if (!controls.querySelector('[data-desktop-run]')) {
        const run = [...controls.querySelectorAll(':scope > button')].find(button => button.textContent.trim() === 'Run');
        if (run) run.dataset.desktopRun = '';
      }
      if (!controls.querySelector('[data-desktop-export]')) {
        const button = document.createElement('button');
        button.textContent = 'Export Plot'; button.className = 'ghost';
        button.dataset.desktopExport = '';
        button.onclick = () => send(button, 'cif-export-plot');
        controls.prepend(button);
      }
      const project = header.querySelector('.project');
      if (project && !project.querySelector('[data-desktop-folder]')) {
        // Preserve Svelte's text node so project changes still update normally.
        const path = [...project.childNodes].find(n => n.nodeType === Node.TEXT_NODE && n.textContent.trim());
        if (!path) return;
        const hidden = document.createElement('span');
        hidden.hidden = true;
        project.insertBefore(hidden, path); hidden.appendChild(path);
        const button = document.createElement('button');
        button.textContent = 'Work Folder'; button.className = 'ghost';
        button.dataset.desktopFolder = '';
        const menu = document.createElement('div');
        menu.id = 'desktop-work-folder-menu';
        menu.setAttribute('popover', 'auto');
        menu.setAttribute('role', 'group');
        menu.setAttribute('aria-label', 'Work Folder actions');
        button.setAttribute('aria-controls', menu.id);
        button.setAttribute('aria-expanded', 'false');
        menu.addEventListener('toggle', () => button.setAttribute('aria-expanded', String(menu.matches(':popover-open'))));
        const folder = document.createElement('button');
        folder.textContent = 'Open Work Folder';
        folder.dataset.desktopOpenDataFolder = '';
        const openProject = document.createElement('button');
        openProject.textContent = 'Open Existing RietX Project…';
        openProject.dataset.desktopOpenProject = '';
        folder.onclick = () => {
          menu.hidePopover();
          button.focus();
          send(folder, 'cif-work-folder');
        };
        openProject.onclick = () => {
          menu.hidePopover();
          button.focus();
          header.querySelector('[data-desktop-native-open]')?.click();
        };
        menu.append(folder, openProject);
        button.onclick = () => {
          if (menu.matches(':popover-open')) { menu.hidePopover(); return; }
          const bounds = button.getBoundingClientRect();
          menu.showPopover();
          menu.style.left = `${Math.max(4, Math.min(bounds.left, innerWidth - menu.offsetWidth - 4))}px`;
          menu.style.top = `${bounds.bottom + 4}px`;
          folder.focus();
        };
        project.prepend(button, menu);
      }
      if (project?.querySelector('[data-desktop-folder]')) {
        // Keep the pinned RietX control mounted so its native picker handler stays intact.
        const nativeOpen = [...controls.querySelectorAll(':scope > button')].find(button => button.textContent.trim() === 'Open…');
        if (nativeOpen) nativeOpen.dataset.desktopNativeOpen = '';
      }
      if (project && !controls.querySelector('[data-desktop-open-listing]')) {
        const open = document.createElement('button');
        open.textContent = 'Open Listing'; open.className = 'ghost';
        open.dataset.desktopOpenListing = '';
        open.onclick = () => send(open, 'cif-open-listing');
        controls.querySelector('[data-desktop-export]').after(open);
      }
      const native = controls.previousElementSibling;
      if (native?.tagName === 'DIV' && (native.classList.contains('stats') || !native.classList.length)) {
        native.dataset.nativeFitStatistics = '';
        if (!native.querySelector('[data-desktop-statistics]')) {
          const factors = document.createElement('span');
          factors.dataset.desktopStatistics = '';
          factors.setAttribute('aria-label', 'Refinement statistics');
          native.prepend(factors);
        }
      }
      const pattern = document.querySelector('.wizard .steps li:first-child input[type="file"]');
      if (pattern && !pattern.dataset.desktopDataPicker) {
        pattern.dataset.desktopDataPicker = 'true';
        pattern.addEventListener('click', event => {
          event.preventDefault();
          event.stopImmediatePropagation();
          window.parent.postMessage({type:'cif-choose-data'}, '*');
        }, true);
      }
    };
    new MutationObserver(refresh).observe(document.body, { childList: true, subtree: true, characterData: true });
    window.addEventListener('message', event => {
      if (event.source !== window.parent) return;
      if (event.data?.type === 'cif-toolbar-ready') {
        document.querySelectorAll('[data-desktop-export],[data-desktop-open-data-folder],[data-desktop-open-listing]').forEach(button => { button.disabled = false; });
      } else if (event.data?.type === 'cif-dispersion-status' && typeof event.data.label === 'string') {
        dispersionStatus = {label:event.data.label,warning:event.data.warning===true};
        updateDispersionIndicator(document.querySelector(headerSelector));
      } else if (event.data?.type === 'cif-focus-dispersion') {
        document.querySelector('[data-desktop-dispersion]')?.focus();
      } else if (event.data?.type === 'cif-data-selected') {
        const input = document.querySelector('[data-desktop-data-picker]');
        const {name,bytes,dataFolder} = event.data.value;
        if (!input?.isConnected || !(bytes instanceof Uint8Array)) return;
        const files = new DataTransfer();
        files.items.add(new File([bytes], name));
        input.files = files.files;
        input.dispatchEvent(new Event('change', {bubbles:true}));
        const path = input.closest('.wizard')?.querySelector('input[placeholder="/path/to/my_sample.rex"]');
        const label = path?.closest('label');
        if (path && label) {
          path.value = 'managed-output.rex';
          path.dispatchEvent(new Event('input', {bubbles:true}));
          label.hidden = true;
          label.style.display = 'none';
          let note = label.parentElement.querySelector('[data-desktop-output-default]');
          if (!note) {
            note = document.createElement('p');
            note.dataset.desktopOutputDefault = '';
            label.after(note);
          }
          note.textContent = `A new project will be created in the method folder in ${dataFolder}.`;
        }
      }
    });
    refresh();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', installToolbar, { once: true });
  else installToolbar();
  const plots = new Set();
  const plotFont = 'Segoe UI, -apple-system, BlinkMacSystemFont, Helvetica Neue, Arial, sans-serif';
  let library, latest = null, running = false, revision = -1, finishedRun = null, runId = null;
  let historicalKey = null, historicalCurves = null, contextAt = 0, shownWarning = '';
  function outputNotice() {
    let notice = document.querySelector('[data-desktop-output-notice]');
    if (!notice) {
      notice = document.createElement('p');
      notice.dataset.desktopOutputNotice = '';
      notice.setAttribute('role', 'status');
      document.querySelector('header')?.after(notice);
    }
    return notice;
  }
  async function refreshContext() {
    const response = await fetch('/api/desktop/context');
    if (!response.ok) return;
    const context = await response.json();
    const factors = document.querySelector('[data-desktop-statistics]');
    if (factors) {
      const number = (key, suffix = '') => Number.isFinite(context.statistics[key])
        ? context.statistics[key].toFixed(2) + suffix : '—';
      const text = `Rwp ${number('rwp', '%')} | Rp ${number('rp', '%')} | Rexp ${number('rexp', '%')} | GoF ${number('gof')}`;
      if (factors.textContent !== text) factors.textContent = text;
      factors.title = context.historical ? 'Agreement factors for the restored native history checkpoint' : 'Agreement factors for the completed fit';
    }
    const data = document.querySelector('[data-desktop-folder]');
    if (data) data.title = context.originalDataFolder || 'Original experimental PXRD path unavailable';
    if (context.warning !== shownWarning) {
      shownWarning = context.warning;
      const notice = outputNotice();
      if (notice.textContent !== shownWarning) notice.textContent = shownWarning;
    }
    if (!context.restoredFit) {
      if (historicalCurves) {
        historicalKey = null;
        historicalCurves = null;
        for (const div of plots) if (div.isConnected) await library.__desktopRender(div, running ? latest : null);
      }
    } else if (context.restoredFit !== historicalKey && library && plots.size) {
      const snapshot = await fetch('/api/desktop/plot?max_points=6000');
      if (!snapshot.ok) return;
      const fit = await snapshot.json();
      historicalKey = context.restoredFit;
      historicalCurves = fit.curves;
      rankPhaseColors(fit.phaseQuantities?.phases);
      for (const div of plots) if (div.isConnected) await library.__desktopRender(div, historicalCurves);
    }
  }
  const colors = { observed: '#1a1a1a', calculated: '#ff7f0e', background: '#b5793a', difference: '#737373', reflections: '#1a1a1a' };
  const role = trace => trace.name === 'observed' ? 'observed' : trace.name === 'calculated' ? 'calculated'
    : trace.name === 'background' ? 'background' : trace.yaxis === 'y2' ? 'difference' : trace.yaxis === 'y3' ? 'reflections' : null;
  const isPlot = div => div?.getAttribute?.('aria-label') === 'diffraction pattern';

  function limitYRanges(data, xRange, ranges) {
    const updates = {};
    if (!xRange) return updates;
    for (const [axis, traceAxis] of [['yaxis', 'y'], ['yaxis2', 'y2']]) {
      const range = ranges[axis];
      if (!range) continue;
      let minimum = Infinity, maximum = -Infinity;
      for (const trace of data) {
        if (axis === 'yaxis' && !['observed', 'calculated'].includes(role(trace))) continue;
        if ((trace.yaxis || 'y') !== traceAxis || trace.visible === false || trace.visible === 'legendonly') continue;
        for (let i = 0; i < (trace.x?.length || 0); i++) {
          if (trace.x[i] >= xRange[0] && trace.x[i] <= xRange[1] && Number.isFinite(trace.y?.[i])) {
            minimum = Math.min(minimum, trace.y[i]);
            maximum = Math.max(maximum, trace.y[i]);
          }
        }
      }
      // Empty X windows have no data-derived floor. Keep their existing range.
      if (Number.isFinite(minimum)) {
        const lower = axis === 'yaxis' ? minimum : Math.max(range[0], minimum);
        let upper = range[1] > lower ? range[1] : lower + Math.max(range[1] - range[0], 1e-6);
        if (axis === 'yaxis') {
          const ceiling = maximum + Math.max(Math.abs(maximum) * 0.1, 1e-6);
          upper = Math.min(upper, ceiling);
        }
        if (lower !== range[0] || upper !== range[1]) {
          ranges[axis] = [lower, upper];
          updates[`${axis}.range`] = ranges[axis];
        }
      }
    }
    return updates;
  }

  function decorate(data, layout, state, curves) {
    const dark = document.documentElement.dataset.theme === 'dark';
    const foreground = dark ? '#e4e9f0' : '#202020';
    const axisColor = dark ? '#bac7d6' : '#1a1a1a';
    const background = dark ? getComputedStyle(document.body).getPropertyValue('--bg').trim() : '#ffffff';
    const plotColors = { ...colors, ...(dark ? { observed: '#e4e9f0', reflections: '#e4e9f0', difference: '#aab4c2' } : {}) };
    if (state.residualRun !== runId) {
      // A residual zoom from the previous fit must not clip the next fit.
      delete state.ranges.yaxis2;
      state.residualRun = runId;
    }
    // Range selection is a one-shot fit command, not a persistent point
    // selection. Its indices become invalid when a new fit is decimated.
    const traces = data.map(trace => ({ ...trace, selectedpoints: null, line: { ...trace.line }, marker: { ...trace.marker } }));
    const rawView = String(layout.yaxis2?.title?.text || '').includes('per group');
    const supplyLiveTraces = curves && (rawView || !state.upstreamFitted);
    if (supplyLiveTraces && !traces.some(t => role(t) === 'calculated')) {
      for (const name of ['calculated', 'background']) traces.push({ name, mode: 'lines', type: 'scattergl', line: {}, marker: {} });
      traces.push({ name: 'Δ/σ', mode: 'lines', type: 'scattergl', yaxis: 'y2', line: {}, marker: {} });
    }
    if (supplyLiveTraces && curves.ticks) {
      Object.entries(curves.ticks).forEach(([name, x], i) => {
        if (!traces.some(t => role(t) === 'reflections' && t.name === name))
          traces.push({ name, x, y: x.map(() => -(i + 0.5)), yaxis: 'y3', type: 'scattergl', mode: 'markers',
            marker: { symbol: 'line-ns-open', size: 8, line: { width: 1 } }, line: {} });
      });
    }
    const sqrt = String(layout.yaxis?.title?.text || '').includes('sqrt');
    for (const trace of traces) {
      // The mask belongs to the current payload, not the preceding fit.
      if (trace.name === 'masked' && curves?.excluded) {
        trace.x = curves.excluded.two_theta;
        trace.y = sqrt ? curves.excluded.y_obs.map(v => Math.sqrt(Math.max(0, v))) : curves.excluded.y_obs;
      }
      if (trace.name === 'masked') {
        // A held payload may still describe the previous protocol while the
        // range reset is fetching. Shade only channels still excluded now.
        const bands = (layout.shapes || []).filter(s => s.type === 'rect' && s.xref === 'x' && s.yref === 'paper');
        const indices = Array.from(trace.x || [], (x, i) => bands.some(s => x >= s.x0 && x <= s.x1) ? i : -1).filter(i => i >= 0);
        trace.y = indices.map(i => trace.y[i]);
        trace.x = indices.map(i => trace.x[i]);
      }
      const key = role(trace);
      if (!key) continue;
      const ink = key === 'reflections' ? phaseColor(trace.name) : plotColors[key];
      trace.line = { ...trace.line, color: ink, dash: 'solid' };
      trace.marker = { ...trace.marker, color: ink, line: { ...trace.marker?.line, color: ink } };
      if (curves && key === 'reflections' && curves.ticks?.[trace.name]) {
        const y = trace.y?.[0] ?? -0.5;
        trace.x = curves.ticks[trace.name]; trace.y = trace.x.map(() => y);
      }
      if (curves && key !== 'reflections') {
        let y = key === 'observed' ? curves.y_obs : key === 'calculated' ? curves.y_calc : key === 'background' ? curves.y_background
          : trace.name?.includes('Σ') ? curves.cumulative_chi2 : trace.name?.includes('σ') ? curves.delta : curves.delta_raw;
        if (y) {
          trace.x = curves.two_theta;
          trace.y = key !== 'difference' && sqrt ? y.map(v => Math.sqrt(Math.max(0, v))) : y;
        }
      }
      if ((key === 'calculated' || key === 'background') && state.offsets[key]) trace.y = trace.y.map(v => v + state.offsets[key]);
    }
    limitYRanges(traces, state.ranges.xaxis || state.xBounds || layout.xaxis?.range, state.ranges);
    const next = { ...layout, uirevision: 'desktop-refinement', dragmode: layout.dragmode === 'select' ? 'select' : 'zoom' };
    if (supplyLiveTraces) {
      next.yaxis2 = { ...next.yaxis2, title: { text: curves.weighted ? '(obs−calc)/σ' : '(obs−calc)/σ (Poisson σ)' }, domain: [0, 0.22] };
      const n = Object.keys(curves.ticks || {}).length;
      if (n) next.yaxis3 = { domain: [0.225, 0.275], anchor: 'x', range: [-n, 0], fixedrange: true };
    }
    next.selectionrevision = state.selectionRevision = (state.selectionRevision || 0) + 1;
    next.selections = [];
    next.showlegend = false;
    next.margin = { ...layout.margin, t: 12 };
    next.paper_bgcolor = background;
    next.plot_bgcolor = background;
    next.font = { ...layout.font, family: plotFont, size: 15, color: foreground };
    next.legend = { ...layout.legend, bgcolor: background, font: { ...layout.legend?.font, family: plotFont, size: 14, color: foreground } };
    for (const key of Object.keys(next).filter(k => /^[xy]axis\d*$/.test(k))) {
      next[key] = {
        ...next[key], showgrid: false, zeroline: false,
        showline: false, mirror: false, linecolor: axisColor, linewidth: 1,
        ticks: 'outside', tickcolor: axisColor, tickwidth: 1, ticklen: 4,
        tickfont: { ...next[key]?.tickfont, family: plotFont, size: 14, color: foreground },
        title: { ...next[key]?.title, font: { ...next[key]?.title?.font, family: plotFont, size: 16, color: foreground } },
      };
      if (state.ranges[key]) Object.assign(next[key], { range: state.ranges[key], autorange: false });
    }
    if (state.xBounds) {
      next.xaxis = { ...next.xaxis, minallowed: state.xBounds[0], maxallowed: state.xBounds[1],
        range: [...(state.ranges.xaxis || state.xBounds)], autorange: false };
    }
    if (next.yaxis && !state.ranges.yaxis) {
      delete next.yaxis.range;
      next.yaxis.autorange = true;
    }
    if (next.yaxis2) {
      next.yaxis2.uirevision = `desktop-residual-${runId}`;
      if (!state.ranges.yaxis2) {
        // RietX can return the previous plot's range in its next layout.
        // Without a current user zoom, always scale residuals to the new data.
        delete next.yaxis2.range;
        next.yaxis2.autorange = true;
      }
    }
    if (next.yaxis3) {
      next.yaxis3.ticks = '';
      next.yaxis3.showticklabels = false;
      next.yaxis3.minor = { ...next.yaxis3.minor, ticks: '', showgrid: false };
    }
    // One paper-coordinate frame encloses all panels without internal dividers.
    // It stays at the plot edges when the data ranges change during zoom or fitting.
    const xDomain = next.xaxis?.domain || [0, 1];
    const yDomains = Object.keys(next).filter(k => /^yaxis\d*$/.test(k))
      .map(k => next[k].domain || [0, 1]);
    next.shapes = [
      ...(layout.shapes || []).filter(shape => shape.name !== 'desktop-outer-frame'),
      { name: 'desktop-outer-frame', type: 'rect', xref: 'paper', yref: 'paper',
        x0: xDomain[0], x1: xDomain[1],
        y0: Math.min(0, ...yDomains.map(d => d[0])),
        y1: Math.max(1, ...yDomains.map(d => d[1])),
        line: { color: axisColor, width: 1 }, fillcolor: 'rgba(0,0,0,0)', layer: 'below' },
    ];
    colorPhaseLabels();
    return [traces, next];
  }

  function install(Plotly) {
    if (!Plotly?.react || Plotly.__desktopPlot) return;
    Plotly.__desktopPlot = true; library = Plotly;
    const react = Plotly.react.bind(Plotly);
    Plotly.react = async function(div, data, layout, config) {
      if (!isPlot(div)) return react(div, data, layout, config);
      if (!div.__desktop) {
        div.__desktop = { offsets: {}, ranges: {}, baseData: [], baseLayout: {}, config: {} };
        gestures(div, Plotly);
      }
      plots.add(div);
      const state = div.__desktop;
      if(data.some(t => role(t)==='calculated' || role(t)==='difference')) state.upstreamFitted=true;
      state.baseData = data; state.baseLayout = layout; state.config = config;
      const [traces, next] = decorate(data, layout, state, running ? latest : historicalCurves);
      const result = await react(div, traces, next, { ...config, scrollZoom: true, doubleClick: 'reset+autosize', displaylogo: false, displayModeBar: false });
      const observedX = traces.find(trace => role(trace) === 'observed')?.x;
      if (!state.xBounds && observedX?.length > 1) {
        // Empty/loading plots use Plotly's fallback range (-1, 6). Never
        // capture it as the data's permanent zoom boundary.
        let low = Infinity, high = -Infinity;
        for (const x of observedX) if (Number.isFinite(x)) { low = Math.min(low, x); high = Math.max(high, x); }
        if (low < high) {
          state.xBounds = [low, high];
          await Plotly.relayout(div, { 'xaxis.range': [...state.xBounds], 'xaxis.autorange': false,
            'xaxis.minallowed': state.xBounds[0], 'xaxis.maxallowed': state.xBounds[1] });
        }
      }
      // RietX installs its own listeners after awaiting react; add ours after it.
      setTimeout(() => {
        if (!div.isConnected) return;
        if (state.relayout) div.removeListener?.('plotly_relayout', state.relayout);
        state.relayout = event => {
          for (const key of ['xaxis','yaxis','yaxis2']) {
            if (event[`${key}.autorange`]) delete state.ranges[key];
            // Native RietX pins autoranged axes with range arrays after every
            // paint. Only indexed range events represent Plotly zoom gestures.
            if (Number.isFinite(event[`${key}.range[0]`]) && Number.isFinite(event[`${key}.range[1]`]))
              state.ranges[key] = [event[`${key}.range[0]`], event[`${key}.range[1]`]];
          }
          const updates = limitYRanges(div.data || [], div._fullLayout?.xaxis?.range, state.ranges);
          if (Object.keys(updates).length) void Plotly.relayout(div, updates);
        };
        div.on?.('plotly_relayout', state.relayout);
      }, 0);
      return result;
    };
    Plotly.__desktopRender = async (div, curves) => {
      const state = div.__desktop;
      const [traces, layout] = decorate(state.baseData, state.baseLayout, state, curves);
      await react(div, traces, layout, { ...state.config, scrollZoom: true, doubleClick: 'reset+autosize', displaylogo: false, displayModeBar: false });
    };
  }

  function gestures(div, Plotly) {
    let drag = null;
    const selectionStyle = document.createElement('style');
    selectionStyle.textContent = '[aria-label="diffraction pattern"] .zoombox { fill: transparent !important; }';
    div.appendChild(selectionStyle);
    // Plotly's zoom path shades outside the selection. Highlight its inner
    // rectangle instead, following the exact geometry used by Plotly's zoom.
    let highlight = null;
    new MutationObserver(() => {
      const box = div.querySelector('.zoombox');
      const path = box?.getAttribute('d') || '';
      const innerStart = path.lastIndexOf('M');
      if (!box || innerStart <= 0) {
        highlight?.remove(); highlight = null;
        return;
      }
      if (!highlight?.isConnected) {
        highlight = document.createElementNS('http://www.w3.org/2000/svg', 'path');
        highlight.setAttribute('class', 'desktop-zoom-highlight');
        highlight.setAttribute('fill', 'rgba(0,120,215,0.22)');
        highlight.setAttribute('stroke', '#0078d7');
        highlight.setAttribute('stroke-width', '1');
        highlight.setAttribute('pointer-events', 'none');
        box.parentNode.insertBefore(highlight, box);
      }
      for (const [key, value] of Object.entries({ d: path.slice(innerStart), transform: box.getAttribute('transform') || '' })) {
        if (highlight.getAttribute(key) !== value) highlight.setAttribute(key, value);
      }
    }).observe(div, { subtree: true, childList: true, attributes: true, attributeFilter: ['d', 'transform'] });
    div.addEventListener('wheel', event => {
      if (event.deltaY <= 0 || event.target.closest('.legend,.modebar')) return;
      const bounds = div.__desktop.xBounds, axis = div._fullLayout?.xaxis;
      if (!bounds || !axis?.range) return;
      const tolerance = Math.max(1, bounds[1] - bounds[0]) * 1e-8;
      if (axis.range[0] <= bounds[0] + tolerance && axis.range[1] >= bounds[1] - tolerance) {
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    }, { capture: true, passive: false });
    div.addEventListener('dblclick', event => {
      if (event.button !== 0 || event.target.closest('.legend,.modebar')) return;
      event.preventDefault(); event.stopImmediatePropagation();
      div.__desktop.ranges = {};
      void Plotly.relayout(div, { 'xaxis.autorange': true, 'yaxis.autorange': true, 'yaxis2.autorange': true });
    }, true);
    div.addEventListener('pointerdown', event => {
      if (event.button !== 0 || div.layout?.dragmode === 'select' || event.target.closest('.legend,.modebar')) return;
      const rect = div.getBoundingClientRect(), xaxis = div._fullLayout?.xaxis, yaxis = div._fullLayout?.yaxis;
      if (!xaxis || !yaxis) return;
      const px = event.clientX-rect.left-xaxis._offset, py = event.clientY-rect.top-yaxis._offset;
      if (px<0 || px>xaxis._length || py<0 || py>yaxis._length) return;
      let picked = null, distance = 7;
      for (const trace of div.data || []) {
        const key = role(trace);
        if (!['calculated','background'].includes(key) || trace.visible === 'legendonly' || trace.visible === false) continue;
        for (let i=0;i<(trace.x?.length||0);i++) {
          const dx=xaxis.d2p(trace.x[i])-px;
          if (Math.abs(dx)>7) continue;
          const d=Math.hypot(dx,yaxis.d2p(trace.y[i])-py);
          if(d<distance){distance=d;picked=key;}
        }
      }
      if (!picked) return; // Plotly handles rectangle zoom in empty space.
      event.preventDefault(); event.stopImmediatePropagation(); div.setPointerCapture(event.pointerId);
      drag={key:picked,y:event.clientY,start:div.__desktop.offsets[picked]||0,axis:yaxis,rectTop:rect.top};
    }, true);
    div.addEventListener('pointermove', event => {
      if (!drag) return;
      event.preventDefault(); event.stopImmediatePropagation();
      const axis=drag.axis;
      div.__desktop.offsets[drag.key]=drag.start+axis.p2d(event.clientY-drag.rectTop-axis._offset)-axis.p2d(drag.y-drag.rectTop-axis._offset);
      void Plotly.__desktopRender(div, running ? latest : historicalCurves);
    }, true);
    const end = event => { if(drag){event.stopImmediatePropagation();drag=null;if(div.hasPointerCapture(event.pointerId))div.releasePointerCapture(event.pointerId);} };
    div.addEventListener('pointerup',end,true);div.addEventListener('pointercancel',end,true);
    div.addEventListener('lostpointercapture',()=>{drag=null;});
  }

  let stored = window.Plotly;
  Object.defineProperty(window,'Plotly',{configurable:true,get:()=>stored,set:value=>{stored=value;install(value);}});
  if(stored)install(stored);
  async function poll() {
    try {
      if (performance.now() - contextAt > 750) {
        contextAt = performance.now();
        await refreshContext();
      }
      if(library && plots.size){
        const response=await fetch('/api/desktop/live');
        if(!response.ok)throw new Error('Live plot unavailable');
        const frame=await response.json();
        if(frame.run_id!==runId){runId=frame.run_id;revision=-1;latest=null;finishedRun=null;phaseFractions.clear();colorPhaseLabels();}
        running=frame.state!=='idle';
        if(running && frame.curves){
          latest=frame.curves;
          for(const div of plots)if(div.isConnected){
            if(div.dataset.liveRun!==String(runId)||div.dataset.liveRevision!==String(frame.revision)){
              await library.__desktopRender(div,latest);
              div.dataset.liveRevision=String(frame.revision);div.dataset.liveRun=String(runId);
            }
          }else plots.delete(div);
          revision=frame.revision;
        } else if(!running && frame.run.finished_utc && finishedRun!==runId) {
          latest=null;
          const result=await fetch('/api/result/window?max_points=6000');
          if(result.ok){
            try {
              const report = await fetch('/api/result');
              if (report.ok) rankPhaseColors((await report.json()).result?.qpa?.phases);
            } catch { /* Retain the previous colors when QPA is unavailable. */ }
            const curves=await result.json();
            for(const div of plots)if(div.isConnected){
              await library.__desktopRender(div,curves);
              div.dataset.completedRun=String(runId);
            }
            finishedRun=runId;
          }
        }
      }
    } catch(error) { console.debug('Desktop live plot:',error.message); }
    setTimeout(poll,250);
  }
  void poll();
})();
