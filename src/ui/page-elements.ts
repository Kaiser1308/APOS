/** Safe browser DOM primitives. Agent-controlled values are always text, never markup. */
export const ELEMENTS = String.raw`
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (key) {
      if (key === 'text') el.textContent = attrs[key];
      else if (key === 'class') el.className = attrs[key];
      else if (key.slice(0, 2) === 'on') el[key] = attrs[key];
      else el.setAttribute(key, attrs[key]);
    });
    (kids || []).forEach(function (kid) { if (kid != null) el.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid); });
    return el;
  }
  function clear(el) { el.replaceChildren(); }
  function button(text, action, attrs) { return h('button', Object.assign({ type: 'button', text: text, onclick: action, 'data-focus': 'button-' + text }, attrs)); }
  function chip(label) {
    var kind = ['pass','green','covered'].includes(label) ? 'good' : ['red','fail'].includes(label) ? 'bad' : ['blocked','unverifiable','manual-pending','needs-human','orphan'].includes(label) ? 'warn' : '';
    return h('span', { class: 'chip ' + kind, text: label });
  }
  function age(iso) {
    if (!iso) return '—';
    var minutes = Math.max(0, Math.floor((Date.now() - Date.parse(iso)) / 60000));
    return minutes < 1 ? 'just now' : minutes < 60 ? minutes + ' min ago' : minutes < 1440 ? Math.floor(minutes / 60) + ' h ago' : Math.floor(minutes / 1440) + ' d ago';
  }
  function timestamp(iso) { return iso ? new Date(iso).toLocaleString() + ' · ' + age(iso) : '—'; }
  function notice(text, bad) { return h('div', { class: 'notice' + (bad ? ' error' : ''), role: bad ? 'alert' : 'status', text: text }); }
  function empty(text) { return h('div', { class: 'empty', text: text }); }
  function panel(title, kids) { return h('section', { class: 'panel' }, [h('h2', { text: title })].concat(kids || [])); }
  function heading(text) { return h('h1', { text: text, tabindex: '-1' }); }
  function small(text) { return h('div', { class: 'muted small', text: text }); }
  function list(items) { return h('ul', null, items.map(function (item) { return h('li', { text: item }); })); }
  function kv(rows) {
    var box = h('dl', { class: 'kv' });
    rows.forEach(function (row) { if (row[1] != null && row[1] !== '') { box.appendChild(h('dt', { text: row[0] })); box.appendChild(h('dd', null, [typeof row[1] === 'string' ? h('span', { text: row[1] }) : row[1]])); } });
    return box;
  }
  function budget(g) {
    return g.appetite ? g.attempts + '/' + g.appetite.maxAttempts + ' red submits · busiest package; ' + g.elapsedMinutes + '/' + g.appetite.maxWallMinutes + ' min since selection; ' + (g.setupVersion ? 'setup v' + g.setupVersion : 'no setup') : 'No appetite recorded';
  }
  function disclosure(key, label, kids) { return h('details', { 'data-key': key }, [h('summary', { text: label })].concat(kids || [])); }
  function readable(value) {
    if (typeof value !== 'string') return JSON.stringify(value, null, 2);
    try { var data = JSON.parse(value); return data.warnings ? data.warnings.join('\n') : JSON.stringify(data, null, 2); } catch (_) { return value; }
  }
  function inspect(id) { return button('Inspect ' + id, function () { select(id); }, { class: 'inspect', 'data-focus': 'inspect-' + id }); }
  function retry(label, action) { return button(label || 'Retry', action, { 'data-focus': 'retry' }); }
`;
