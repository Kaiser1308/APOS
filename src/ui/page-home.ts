/** Home views use the same snapshot and holder mapping as the controller. */
export const HOME = String.raw`
  var HOLDERS = [['human','Human'],['lead','Lead'],['done','Done']];
  function holderOf(g) { return g.holder || 'human'; }
  var LEGACY_NOTE = 'chỉ đọc – APOS cũ';
  function goalRows(goals) {
    if (!goals.length) return empty('No Goals match this view.');
    var box = h('div', { class: 'goal-list' });
    goals.forEach(function (g) {
      box.appendChild(h('article', { class: 'goal-row' }, [
        h('div', null, [h('strong', { class: 'mono', text: g.id }), h('p', { text: g.outcome || 'Outcome unavailable' }), small(g.mode || 'No proposal'), small(budget(g)), small('Last event ' + timestamp(g.lastEventAt)), g.legacy ? small(LEGACY_NOTE + (g.legacyOutcome ? ' · ' + g.legacyOutcome : '')) : null, g.integrityError ? notice('Log integrity: ' + g.integrityError, true) : null]),
        h('div', null, [g.status ? chip(g.status) : chip('unreadable'), small(g.holder || 'Unknown holder')]),
        h('div', { class: 'num' }, [h('span', { text: g.packages.total ? g.packages.green + ' / ' + g.packages.total : '—' }), small('packages green')]), inspect(g.id)
      ]));
    });
    return box;
  }
  function attention(view) {
    var items = state.snap.inbox, decisions = items.filter(function (it) { return it.kind !== 'notice'; }), notices = items.filter(function (it) { return it.kind === 'notice'; });
    view.appendChild(h('div', { class: 'title-row' }, [h('div', null, [heading('Needs you'), small(decisions.length + ' awaiting Human · ' + notices.length + ' status and risk notices')]), button('Find a Goal', function () { navigate('goals'); })]));
    function group(title, rows, id) {
      var box = panel(title, []); box.id = id;
      if (!rows.length) box.appendChild(empty(state.snap.incomplete ? 'No items readable here. The inbox is partial.' : 'Nothing is waiting for you.'));
      rows.forEach(function (it) {
        box.appendChild(h('article', { class: 'row' }, [h('div', null, [h('strong', { class: 'mono', text: it.goalId }), small(it.kind), readableRecord(it.detail, it.kind, it.goalId + '-' + it.kind + '-' + it.at), h('p', { class: 'muted', text: 'Mở Goal để xem yêu cầu, bằng chứng và ngữ cảnh. Lựa chọn Human thực hiện qua CLI; trang này chỉ đọc.' }), it.kind === 'awaiting-outcome' ? h('p', { class: 'pending', text: 'Human outcome decision pending. Gate green is not Human acceptance.' }) : null, small(timestamp(it.at))]), inspect(it.goalId)]));
      });
      view.appendChild(box);
    }
    group('Decisions and approvals', decisions, 'decisions');
    group('Status and risk notices', notices, 'notices');
    var running = state.snap.goals.filter(function (g) { return g.holder !== 'done'; });
    view.appendChild(panel('Current Goals', [goalRows(running.slice(0, 5)), running.length > 5 ? button('View all Goals', function () { navigate('goals'); }) : null]));
  }
  function goalGroups(box) {
    clear(box);
    var query = state.query.toLowerCase();
    var goals = state.snap.goals.filter(function (g) { return (state.holder === 'all' || holderOf(g) === state.holder) && (g.id + ' ' + (g.outcome || '')).toLowerCase().includes(query); });
    box.appendChild(small(goals.length + ' matching Goals'));
    HOLDERS.forEach(function (holder) {
      if (state.holder !== 'all' && state.holder !== holder[0]) return;
      var rows = goals.filter(function (g) { return holderOf(g) === holder[0]; });
      var sec = panel(holder[1] + ' (' + rows.length + ')', []);
      if (holder[0] === 'done' && !state.doneOpen && rows.length) sec.appendChild(button('Show archived Goals', function () { state.doneOpen = true; render(); }));
      else sec.appendChild(goalRows(rows));
      box.appendChild(sec);
    });
  }
  function goalsView(view) {
    view.appendChild(heading('Goals'));
    var results = h('div', { id: 'goal-results', 'aria-live': 'polite' });
    var search = h('input', { id: 'search', type: 'search', value: state.query, placeholder: 'Goal ID or outcome', oninput: function () { state.query = search.value; goalGroups(results); } });
    var holder = h('select', { id: 'holder', onchange: function () { state.holder = holder.value; goalGroups(results); } }, [['all','All holders']].concat(HOLDERS).map(function (item) { return h('option', { value: item[0], text: item[1] }); }));
    holder.value = state.holder;
    view.appendChild(h('div', { class: 'filters' }, [h('label', { for: 'search' }, ['Search Goals', search]), h('label', { for: 'holder' }, ['Holder', holder])]));
    view.appendChild(results); goalGroups(results);
  }
  function planView(view) {
    view.appendChild(heading('Kế hoạch'));
    view.appendChild(notice('Đây là độ bao phủ kế hoạch / nguồn, chưa xác minh yêu cầu đạt. Covered: có Goal đã đóng tiếp nhận yêu cầu; Planned: có Goal đang tiếp nhận. Mở Goal để đọc tiêu chí và bằng chứng kiểm tra.'));
    if (state.snap.incomplete) { view.appendChild(empty('Plan unavailable: some Goals could not be read.')); return; }
    var plan = state.snap.plan;
    if (!plan || !plan.requirements.length) { view.appendChild(empty('No requirements in the recorded plan.')); return; }
    var deferred = (plan.goals || []).filter(function (g) { return g.status === 'deferred' || g.sketch; });
    if (deferred.length) view.appendChild(notice('Goal phác thảo / dự kiến: ' + deferred.map(function (g) { return g.id + ' (' + g.status + (g.sketch ? ', sketch' : '') + ')'; }).join(', ')));
    plan.requirements.forEach(function (r) {
      view.appendChild(h('article', { class: 'row' }, [h('div', null, [h('strong', { class: 'mono', text: r.id }), h('span', { class: 'chip', text: 'Bao phủ: ' + r.status }), h('p', { text: r.text }), r.reason ? small(r.reason) : null, disclosure('source-' + r.id, 'Source reference', [small(r.sourcePath || 'Source path not recorded'), h('code', { text: r.sourceSha256 || 'Digest not recorded' })])]), r.goalId ? inspect(r.goalId) : small('No Goal assigned')]));
    });
  }
`;
