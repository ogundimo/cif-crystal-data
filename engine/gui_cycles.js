/* Parameter snapshots and native history restoration for each desktop run. */
(() => {
  const element = (tag, text, className) => {
    const node = document.createElement(tag);
    if (text != null) node.textContent = text;
    if (className) node.className = className;
    return node;
  };
  const format = value => typeof value === 'number' && Number.isFinite(value)
    ? (Math.abs(value) < 0.00005 ? 0 : value).toFixed(4) : value == null ? '—' : String(value);
  function formatParameter(row) {
    const value = format(row?.value);
    if (!Number.isFinite(row?.value) || !Number.isFinite(row?.esd) || row.esd < 0) return value;
    // Bracketed uncertainty is expressed in units of the last displayed decimal.
    const units = Math.round(row.esd * 10000);
    return `${value} [${row.esd > 0 && units === 0 ? '<1' : units}]`;
  }
  function parameterTooltip(row) {
    if (row?.value == null) return '—';
    return Number.isFinite(row.esd) && row.esd >= 0
      ? `${row.value} ± ${row.esd} (standard deviation; brackets use the last displayed decimal)`
      : `${row.value} (standard deviation unavailable)`;
  }
  function parameterLabel(path, phaseNames, atomLabels = []) {
    if (/^instrument\.zero[._]shift$/.test(path)) return 'zero.shift';
    const profile = /^instrument\.profile\.(.+)$/.exec(path);
    if (profile) return profile[1];
    const geometry = /^instrument\.geometry\.(.+)$/.exec(path);
    if (geometry) return geometry[1];
    const background = /^instrument\.background\.c(?:\.(\d+)|(\d+)|\[(\d+)\])$/.exec(path);
    if (background) return `bgr.c[${background[1] ?? background[2] ?? background[3]}]`;
    const match = /^phases\.(\d+)\.(.+)$/.exec(path);
    if (!match) return path;
    const phase = phaseNames[Number(match[1])] || `Phase ${Number(match[1]) + 1}`;
    const atom = /^atoms\.(\d+)\.(.+)$/.exec(match[2]);
    if (atom) {
      const label = atomLabels[Number(match[1])]?.[Number(atom[1])];
      if (label) return `${phase}.${label}.${atom[2]}`;
    }
    const cell = /^cell\.(a|b|c|alpha|beta|gamma)$/.exec(match[2]);
    const suffix = cell ? ({ alpha: 'α', beta: 'β', gamma: 'γ' }[cell[1]] || cell[1]) : match[2];
    return `${phase} · ${suffix}`;
  }
  let panel, select, scroller, message, warning, filter, beforeButton, afterButton;
  let payload, selected = '', signature = '', pending = false, backgroundOpen = false;
  const columnCount = width => Math.max(1, Math.min(3, Math.floor((width + 24) / 444)));
  try { selected = sessionStorage.getItem('desktop-selected-cycle') || ''; } catch { /* Storage is optional. */ }
  async function api(path, body) {
    const response = await fetch(path, body ? { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {});
    const data = await response.json();
    if (!response.ok) throw new Error(data.error?.message || 'Could not update refinement history.');
    return data;
  }
  function render() {
    if (!payload) return;
    const warningText = payload.warning || '';
    if (warning.textContent !== warningText) warning.textContent = warningText;
    const cycles = payload.cycles;
    const cycle = selected ? cycles.find(c => String(c.id) === selected) : cycles.at(-1);
    const phaseNames = cycle?.phase_names || payload.phase_names || [];
    const atomLabels = cycle?.atom_labels || payload.atom_labels || [];
    select.replaceChildren(new Option('Latest cycle', ''));
    for (const c of [...cycles].reverse()) select.add(new Option(`Cycle ${c.id} · ${c.status}`, String(c.id)));
    select.value = selected;
    beforeButton.disabled = pending || payload.running || !cycle?.before_node;
    afterButton.disabled = pending || payload.running || !cycle?.after_node;
    const before = cycle?.before || payload.current.parameters;
    const after = cycle?.after;
    const afterMap = new Map((after || []).map(row => [row.path, row]));
    const rows = [...before];
    const beforePaths = new Set(before.map(row => row.path));
    for (const row of after || []) if (!beforePaths.has(row.path)) rows.push({ path: row.path });
    const scroll = scroller.scrollTop;
    const columns = columnCount(scroller.clientWidth);
    scroller.style.setProperty('--parameter-columns', columns);
    scroller.replaceChildren();
    const bodies = Array.from({ length: columns }, () => {
      const table = element('table');
      const head = element('thead'); const header = element('tr');
      for (const title of ['Parameter', 'Before', 'After', 'Refinement']) {
        const th = element('th', title); th.scope = 'col';
        if (title === 'Before' || title === 'After') th.title = 'Value to four decimal places; brackets show standard deviation in the last decimal digit. Hover for full precision.';
        header.appendChild(th);
      }
      head.appendChild(header);
      const body = element('tbody'); table.append(head, body); scroller.appendChild(table);
      return body;
    });
    let visible = 0;
    const backgroundRows = [];
    const makeRow = row => {
      const result = afterMap.get(row.path);
      const changed = !!after && (row.value !== result?.value || row.vary !== result?.vary);
      const tr = element('tr', null, 'desktop-parameter-value' + (changed ? ' desktop-parameter-changed' : ''));
      const values = [parameterLabel(row.path, phaseNames, atomLabels), formatParameter(row), formatParameter(result),
        after ? `${row.vary ? 'Free' : 'Fix'} → ${result?.vary ? 'Free' : 'Fix'}` : row.vary ? 'Free' : 'Fix'];
      values.forEach((value, i) => {
        const cell = element('td', value);
        cell.title = String(i === 0 ? `${value} (${row.path})` : i === 1 ? parameterTooltip(row) : i === 2 ? parameterTooltip(result) : value);
        tr.appendChild(cell);
      });
      return tr;
    };
    const cellOrder = ['a', 'b', 'c', 'alpha', 'beta', 'gamma'];
    const cells = [], otherRows = [];
    const redundantCell = row => {
      if (!row) return false;
      if (row.locked) return true;
      const tie = row.tie;
      const phasePrefix = row.path.match(/^phases\.\d+\./)?.[0];
      return !!(tie && !tie.user && tie.const === 0 && tie.terms?.length === 1
        && tie.terms[0][1] === 1 && tie.terms[0][0].startsWith(`${phasePrefix}cell.`));
    };
    for (const row of rows) {
      const result = afterMap.get(row.path);
      const changed = !!after && (row.value !== result?.value || row.vary !== result?.vary);
      if (filter.checked && !changed) continue;
      if (/^instrument\.background\.c(?:\d+|\.\d+)$/.test(row.path)) backgroundRows.push(row);
      else {
        const cell = /^phases\.(\d+)\.cell\.(a|b|c|alpha|beta|gamma)$/.exec(row.path);
        if (cell) {
          if (redundantCell(row) && (!after || redundantCell(result))) continue;
          cells.push({ row, phase: Number(cell[1]), order: cellOrder.indexOf(cell[2]) });
        } else otherRows.push(row);
      }
    }
    const counts = Array(columns).fill(0);
    const appendRow = (row, column) => {
      bodies[column].appendChild(makeRow(row)); counts[column]++; visible++;
    };
    // Keep each phase's lattice at the top of its own table, in cell order.
    cells.sort((a, b) => a.phase - b.phase || a.order - b.order)
      .forEach(({ row, phase }) => appendRow(row, phase % columns));
    for (const row of otherRows) {
      const phase = /^phases\.(\d+)\./.exec(row.path);
      const column = phase ? Number(phase[1]) % columns : counts.indexOf(Math.min(...counts));
      appendRow(row, column);
    }
    if (backgroundRows.length) {
      const group = element('tr'); const cell = element('td'); cell.colSpan = 4;
      const details = element('details', null, 'desktop-background-group'); details.open = backgroundOpen;
      details.appendChild(element('summary', `Background (${backgroundRows.length})`));
      const table = element('table');
      const head = bodies[0].parentElement.querySelector('thead').cloneNode(true);
      const body = element('tbody');
      for (const row of backgroundRows) body.appendChild(makeRow(row));
      table.append(head, body); details.appendChild(table);
      details.addEventListener('toggle', () => { backgroundOpen = details.open; });
      cell.appendChild(details); group.appendChild(cell);
      bodies[counts.indexOf(Math.min(...counts))].appendChild(group); visible++;
    }
    if (!visible) {
      const row = element('tr'); const cell = element('td', after ? 'No changed parameters.' : 'Changes will appear after refinement.');
      cell.colSpan = 4; row.appendChild(cell); bodies[0].appendChild(row);
    }
    scroller.scrollTop = scroll;
    message.textContent = cycle ? `Cycle ${cycle.id} · ${cycle.status}${payload.current.head === cycle.after_node ? ' · Current result' : payload.current.head === cycle.before_node ? ' · Before-state restored' : ''}`
      : 'Current parameters · Before/after values will be recorded when you run refinement.';
  }
  async function restore(side) {
    const cycle = selected ? payload.cycles.find(c => String(c.id) === selected) : payload.cycles.at(-1);
    if (!cycle || pending || payload.running) return;
    pending = true; render();
    try {
      await api('/api/desktop/cycles/restore', { id: cycle.id, side });
      // Refresh all native controls and invalidate the previous fit curves.
      location.reload();
    } catch (error) { pending = false; render(); message.textContent = error.message; }
  }
  function mount(section) {
    panel = element('section', null, 'desktop-cycle-panel');
    panel.setAttribute('aria-label', 'Refinement parameter changes');
    const toolbar = element('div', null, 'desktop-cycle-toolbar');
    toolbar.appendChild(element('strong', 'Parameter changes'));
    select = element('select'); select.setAttribute('aria-label', 'Refinement cycle');
    select.onchange = () => { selected = select.value; try { sessionStorage.setItem('desktop-selected-cycle', selected); } catch { /* Storage is optional. */ } render(); };
    toolbar.appendChild(select);
    const label = element('label'); filter = element('input'); filter.type = 'checkbox'; filter.checked = true; filter.onchange = render;
    label.append(filter, document.createTextNode(' Changed only')); toolbar.appendChild(label);
    beforeButton = element('button', 'Restore before', 'ghost'); beforeButton.onclick = () => restore('before');
    afterButton = element('button', 'Restore after', 'ghost'); afterButton.onclick = () => restore('after');
    beforeButton.title = afterButton.title = 'Restore this parameter state. Run refinement again to calculate a new fit. Later cycles are retained.';
    toolbar.append(beforeButton, afterButton);
    message = element('span', 'Loading parameters…', 'desktop-cycle-status'); toolbar.appendChild(message);
    warning = element('span', '', 'desktop-cycle-status');
    warning.setAttribute('role', 'status');
    toolbar.appendChild(warning);
    scroller = element('div', null, 'desktop-parameter-scroll');
    panel.append(toolbar, scroller); section.prepend(panel);
    let previousColumns;
    new ResizeObserver(() => {
      const columns = columnCount(scroller.clientWidth);
      if (columns !== previousColumns) { previousColumns = columns; render(); }
    }).observe(scroller);
  }
  async function poll() {
    try {
      const section = document.querySelector('[aria-label="diffraction pattern"]')?.parentElement;
      if (section) {
        if (!panel?.isConnected) { mount(section); signature = ''; }
        const data = await api('/api/desktop/cycles');
        const next = JSON.stringify(data);
        if (next !== signature) { payload = data; signature = next; render(); }
      }
    } catch (error) { if (message) message.textContent = error.message; }
    setTimeout(poll, 1000);
  }
  void poll();
})();
