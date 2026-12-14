/** Evidence presentation. Scope, commit, log digest and Human caveats remain explicit. */
export const DETAIL = String.raw`
  function overview(g) {
    var box = h('div');
    box.appendChild(goalAttention(g));
    if(state.readingNotice)box.appendChild(notice(state.readingNotice));
    if (g.status === 'stopped') box.appendChild(notice('Stopped by the Human.'));
    if (g.legacy) box.appendChild(notice(LEGACY_NOTE + ': this archived Goal cannot run again.' + (g.legacyOutcome ? ' Recorded outcome: ' + g.legacyOutcome : '')));
    var warnings = Array.from(new Set(g.gates.flatMap(function (gate) { return gate.warnings || []; })));
    warnings.forEach(function (text) { box.appendChild(notice(humanText(text))); });
    var packages = panel('Work packages · dependencies', [g.packageList.length ? h('ul', { class: 'dependency-list', 'aria-label': 'Work package dependency graph' }, g.packageList.map(function (p) {
      return h('li', { id: 'package-' + p.id }, [h('strong', { class: 'mono', text: p.id + ' ' }), chip(p.status), h('p', { text: p.outcome }), small(p.owner + ' · red submits ' + p.attempts), small('Depends on: ' + (p.dependencies.join(', ') || 'none')), p.blocker ? notice(readable(p.blocker), true) : null, list(p.findings || []), button('Inspect gates for ' + p.id, function () { state.scope = p.id; changeTab('gates'); })]);
    })) : empty('No work packages recorded.') ]);
    var assurance = panel('Mức bảo đảm', [h('p', { text: 'Gate results bind to exact commits. Green does not prove that criteria or tests are sufficient.' })]);
    var report = g.assurance;
    if (report) {
      if (report.lowAssurance && report.lowAssurance.length) assurance.appendChild(notice('Low assurance: ' + report.lowAssurance.join(', ')));
      if (report.off.length) assurance.appendChild(notice('Not checked / disabled:\n' + report.off.join('\n')));
      var limited = report.layers.filter(function (layer) { return layer.status !== 'pass'; });
      if (limited.length) assurance.appendChild(list(limited.map(function (layer) { return layer.scope + ' · ' + layer.layer + ' · ' + layer.tool + ': ' + layer.status + (layer.note ? ' · ' + layer.note : ''); })));
      if (report.exceptions.length) { assurance.appendChild(h('h3', { text: 'Recorded exceptions' })); assurance.appendChild(list(report.exceptions.map(function (item) { return item.kind + ' · ' + item.ref + ' · ' + item.by + ': ' + item.reason; }))); }
    }
    assurance.appendChild(disclosure('assurance-complete', 'Complete assurance record', [h('pre', { class: 'assurance', tabindex: '0', 'aria-label': 'Complete assurance record', text: g.assuranceText })]));
    var secondary=h('aside',{class:'overview-secondary','aria-label':'Ngữ cảnh và hồ sơ đã ghi'});
    var workspace=h('div',{class:'requirement-overview'},[requirementView(g),secondary]);box.appendChild(workspace);
    secondary.appendChild(disclosure('execution-facts', 'Chi tiết vận hành', [h('div', { class: 'facts' }, [
      h('div', null, [small('Holder'), h('strong', { text: g.holder || 'Unknown' })]),
      h('div', null, [small('Packages green'), h('strong', { text: g.packages.green + ' / ' + g.packages.total })]),
      h('div', null, [small('Red submits · busiest package'), h('strong', { text: g.attempts + (g.appetite ? ' / ' + g.appetite.maxAttempts : '') })]),
      h('div', null, [h('small', { text:'Wall time since selection' }), h('strong', { text: g.elapsedMinutes + (g.appetite ? ' / ' + g.appetite.maxWallMinutes : '') + ' min' })])
    ])]));

    secondary.appendChild(waitPanel());

    secondary.appendChild(disclosure('request-context','Phạm vi và yêu cầu gốc',[requestContext(g)]));
    secondary.appendChild(disclosure('delivery-context','Bản nộp và kết quả đã ghi nhận',[deliveryContext(g)]));
    secondary.appendChild(disclosure('decision-context','Giới hạn và phần cần người quyết định',[decisionContext(g)]));
    secondary.appendChild(disclosure('assurance-packages', 'Xem mức bảo đảm và các phần việc', [h('div', { class: 'overview-grid' }, [assurance, packages])]));
    secondary.appendChild(disclosure('recorded-findings', 'Ghi nhận trong quá trình làm việc', [panel('Findings', g.findings.length ? g.findings.map(function (f) { return h('article', null, [chip(f.kind), h('p', { text: f.note }), small(f.by), f.commit ? h('code', { text: f.commit }) : null]); }) : [empty('No findings recorded.')])]));
    secondary.appendChild(disclosure('recorded-reviews', 'Nhận xét đã ghi', [panel('Reviews', g.reviews.length ? g.reviews.map(function (r) { return h('article', null, [chip(r.result), h('p', { text: r.subject + (r.packageId ? ' · ' + r.packageId : '') + ' · ' + r.reviewer }), h('code', { text: r.commitRef }), h('p', { text: r.note })]); }) : [empty('No reviews recorded.')])]));
    return box;
  }
  function storyView() {
    var box = h('div'), s = state.story;
    if (state.storyError) box.appendChild(notice('Story could not be refreshed. ' + state.storyError, true));
    if (!s) { box.appendChild(empty(state.storyError ? 'Story unavailable.' : 'Loading story…')); box.appendChild(retry('Retry story', loadStory)); return box; }
    box.appendChild(disclosure('human-brief', '1. Anh giao: ' + s.goal.outcome, [kv([
      ['Requirements', list(s.goal.requirements.map(function (r) { return r.id + ': ' + r.text + (r.disposition === 'excluded' ? ' (excluded: ' + (r.exclusionReason || '') + ')' : ''); }))],
      ['Acceptance', list(s.goal.acceptance.map(function (a) { return a.id + ': ' + a.text + ' [' + a.requirementIds.join(', ') + ']'; }))],
      ['Trong phạm vi', s.goal.scope.join('; ')], ['Ngoài phạm vi', s.goal.exclusions.join('; ')]
    ]), button('Source document', function () { openSource(1); }, { 'data-focus': 'brief-source-document' })]));
    var l = s.lead;
    box.appendChild(panel('2. Lead hiểu và quyết định', l ? [h('p', null, [h('strong', { text: l.modeLabel + ' ' }), chip(l.approved ? 'controller đã duyệt' : 'chờ controller duyệt')]), kv([
      ['Cách làm', l.approach], [l.mode === 'multi-wp' ? 'Vì sao chia' : 'Vì sao không chia', l.whySplit], ['Rủi ro', list(l.risks)], ['Đường dùng chung', l.sharedPaths.join(', ') || '—'], ['Cách kiểm', l.verificationStrategy], ['Ánh xạ', list(l.acceptanceMapping.map(function (m) { return m.acceptanceId + ': ' + m.verification; }))], ['Ước tính', l.estimatedCost ? l.estimatedCost.wallMinutes + ' phút' + (l.estimatedCost.spendUsd == null ? '' : ' · $' + l.estimatedCost.spendUsd) : '—']
    ])] : [empty('Lead chưa đề xuất kế hoạch.')]));
    box.appendChild(h('h2', { text: '3. Owner làm gì' }));
    box.appendChild(small('Recorded APOS entries · newest first'));
    s.owners.forEach(function (o) {
      box.appendChild(panel(o.label, [o.status ? chip(o.status) : null, small('Red submits: ' + o.attempts + ' · depends on ' + (o.dependencies.join(', ') || 'none')), o.outcome ? h('p', { text: o.outcome }) : null].concat(o.entries.length ? o.entries.slice().reverse().map(function (e) { return h('article', { class: 'event' }, [h('strong', { text: e.kind }), h('time', { text: timestamp(e.at) + (e.by ? ' · ' + e.by : '') }), readableRecord(e.record == null ? e.text : e.record, e.kind, o.id + '-' + e.at + '-' + e.type)]); }) : [empty('Chưa ghi gì vào APOS.')])));
    });
    return box;
  }
  function gatesView(g, nested) {
    var box = h('div');
    box.appendChild(h('p', { class: 'muted', text: 'Separate Goal, package and post-merge results. Each applies only to its recorded commit.' }));
    if (!nested && state.scope) box.appendChild(button('Show all gate scopes', function () { state.scope = null; render(); }));
    var scope=nested ? nested.scope : state.scope;
    var gates = g.gates.filter(function (gate) { return !scope || scope === gate.scope; });
    if (!gates.length) box.appendChild(empty('No gate has run for this scope.'));
    gates.forEach(function (gate) {
      var title = gate.scope === 'goal' ? 'Goal gate' : gate.scope === 'close' ? 'Close-stage gate' : gate.scope === 'post-merge' ? 'Post-merge gate' : 'Package gate · ' + gate.scope;
      var sec = panel(title, []);
      sec.appendChild(h('div', { class: 'gate-head' }, [chip(gate.result), small(timestamp(gate.at))]));
      sec.appendChild(kv([['Gate ID', gate.gateId], ['Delivery commit', h('code', { text: gate.commit })]]));
      (gate.warnings || []).forEach(function (w) { sec.appendChild(notice(w)); });
      gate.checks.forEach(function (c, index) {
        var key = 'check-' + gate.scope + '-' + gate.gateId + '-' + gate.commit + '-' + c.checkId + '-' + index;
        var kids = [h('p', { text: c.reason })];
        if (c.newFailures.length) kids.push(h('pre', { text: 'New failures:\n' + c.newFailures.join('\n') }));
        kids.push(h('div', { class: 'inline' }, c.logs.map(function (log) {
          return button(log.role + ' log · exit ' + (log.exitCode == null ? '—' : log.exitCode) + (log.timedOut ? ' · timed out' : ''), function () {
            state.expanded.add(key); if(!nested)state.resourceReturnScroll = window.scrollY;
            (nested ? openEvidenceChild : openResource)({ kind: 'log', sha: log.logSha256, role: log.role, exitCode: log.exitCode, timedOut: log.timedOut, commit: gate.commit, scope: gate.scope, checkId: c.checkId });
          }, { 'data-focus': 'log-' + key + '-' + log.role + '-' + log.logSha256 });
        })));
        var item = disclosure(key, c.checkId + ' · ' + c.status, kids); item.className = 'check';
        sec.appendChild(item);
      });
      box.appendChild(sec);
    });
    return box;
  }
  function timelineView() {
    var box = h('div');
    box.appendChild(h('h2', { text: 'Timeline' }));
    box.appendChild(small(state.timeline.length + ' events loaded · newest first'));
    box.appendChild(small('This reading window stays fixed. Latest events starts a new window.'));
    box.appendChild(button('Latest events', function () { loadDetail(true); }, { 'data-focus': 'history-latest' }));
    if (state.historyNotice) box.appendChild(small(state.historyNotice));
    if (state.historyError) box.appendChild(notice('Older history unavailable: ' + state.historyError, true));
    state.timeline.forEach(function (e) {
      var item = disclosure('event-' + e.id, e.type + ' · ' + timestamp(e.at), [h('pre', { text: e.data || 'No event payload.' }), small(e.id)]);
      item.className = 'event'; box.appendChild(item);
    });
    if (!state.timeline.length) box.appendChild(empty('No events recorded.'));
    if (state.nextBefore) box.appendChild(button(state.historyLoading ? 'Loading older events…' : 'Older events', loadOlder, state.historyLoading ? { disabled: '' } : null));
    return box;
  }
  function sourceControls(resource) {
    var input = h('input', { id: 'source-version', type: 'number', min: '1', max: '999999', value: resource.version });
    return h('div', { class: 'filters' }, [h('label', { for: 'source-version' }, ['Source version', input]), button('Read version', function () { var version = Number(input.value); if (Number.isInteger(version) && version > 0 && version <= 999999) openSource(version); else { input.setCustomValidity('Choose an integer from 1 to 999999.'); input.reportValidity(); } })]);
  }
  function resourceView() {
    var r = state.resource, box = h('section');
    if(r.kind==='evidence')return requirementEvidenceResource(r);
    if(r.kind==='package-gates'){box.appendChild(h('h2',{id:'resource-title',tabindex:'-1','data-focus':'resource-title',text:'Kết quả phần việc liên kết'}));box.appendChild(gatesView({gates:r.gates},r));box.appendChild(button('Quay lại bằng chứng của yêu cầu',closeResource,{'data-focus':'package-evidence-back'}));return box;}
    box.appendChild(h('h2', { id: 'resource-title', tabindex: '-1', 'data-focus': 'resource-title', text: r.kind === 'log' ? r.role + ' log' : 'Source document · version ' + r.version }));
    if (r.kind === 'log') box.appendChild(kv([['Scope / check', r.scope + ' / ' + r.checkId], ['Delivery commit', h('code', { text: r.commit })], ['Recorded SHA-256', h('code', { text: r.sha })], ['Run', 'Exit ' + (r.exitCode == null ? 'unknown' : r.exitCode) + ' · timed out: ' + r.timedOut]]));
    else box.appendChild(sourceControls(r));
    if (r.error) { box.appendChild(notice((r.kind === 'log' ? 'Log unavailable. Unverified content withheld. ' : 'Source unavailable. ') + r.error, true)); box.appendChild(retry('Retry document', function () { loadResource(); })); }
    else if (r.text == null) box.appendChild(empty('Loading document…'));
    else box.appendChild(h('pre', { text: r.text, tabindex: '0', 'aria-label': r.kind === 'log' ? 'Verified log content' : 'Source content' }));
    box.appendChild(button(r.parentResource ? (r.parentResource.kind==='package-gates' ? 'Quay lại kết quả phần việc' : 'Quay lại bằng chứng của yêu cầu') : r.kind === 'log' ? 'Back to gate checks' : 'Back to Goal', closeResource, { class: 'back' }));
    return box;
  }
  function waitPanel() {
    var waits = state.waits;
    var waitRegion = h('section', { role: 'region', 'aria-label': 'Thời gian chờ đã ghi' }, [h('h2', { text: 'Thời gian chờ đã ghi' })]);
    if (state.waitError) waitRegion.appendChild(notice('Không khả dụng', true));
    else if (!waits) waitRegion.appendChild(small('Đang tải'));
    else {
      waitRegion.appendChild(small('Kỳ: ' + (waits.selectionEventId || 'không xác định')));
      var time = h('time', { datetime: waits.asOf });
      var parts = new Intl.DateTimeFormat(undefined, { year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', timeZoneName:'shortOffset', hourCycle:'h23' }).formatToParts(new Date(waits.asOf));
      time.appendChild(h('span', { text:'Tính đến ' }));
      parts.forEach(function (part) { var names={year:'year',month:'month',day:'day',hour:'hour',minute:'minute',timeZoneName:'zone'}; time.appendChild(h('span', names[part.type] ? { 'data-asof-part':names[part.type], text:part.value } : { text:part.value })); });
      time.setAttribute('aria-label', time.textContent);
      waitRegion.appendChild(time);
      waitRegion.appendChild(small(waits.goal.recordedMinutes == null ? 'Chờ Goal không xác định' : 'Chờ Goal đã ghi: ' + waits.goal.recordedMinutes + ' phút'));
      (waits.goal.intervals || []).forEach(function(interval) { waitRegion.appendChild(small('Goal ' + interval.waitId + ': ' + interval.status)); });
      waitRegion.appendChild(small('Chỉ khoảng chờ đã ghi; phần khác không xác định.'));
      (waits.packages || []).forEach(function (item) {
        var group = h('div', { role:'group', 'aria-label':item.packageId + ' · ' + item.occurrenceId }, [small(item.packageId + ' · ' + item.occurrenceId), small(item.recordedMinutes == null ? 'không xác định' : item.recordedMinutes + ' phút')]);
        (item.intervals || []).forEach(function(interval) { group.appendChild(small(interval.status)); });
        waitRegion.appendChild(group);
      });
    }
    return waitRegion;
  }
  function renderDetail(view) {
    view.appendChild(button('Back to ' + (state.returnPage === 'goals' ? 'Goals' : state.returnPage === 'plan' ? 'Kế hoạch' : 'Needs you'), backToList, { class: 'back', 'data-focus': 'back-list' }));
    var g = state.detail;
    if (!g) { view.appendChild(heading(state.goal)); view.appendChild(empty(state.detailError ? 'Goal unavailable.' : 'Loading Goal…')); if (state.detailError) { view.appendChild(notice(state.detailError, true)); view.appendChild(retry('Retry Goal', loadDetail)); } return; }
    view.appendChild(heading(humanText(g.outcome) || 'Công việc đã ghi nhận'));
    view.appendChild(small(g.id));
    view.appendChild(h('div',{class:'detail-tools'},[disclosure('goal-identity', 'Chi tiết kỹ thuật của công việc', [h('span', { class: 'mono', text: g.id + ' ' }), chip(g.status), small((g.mode || 'No proposal') + ' · ' + (g.setupVersion ? 'setup v' + g.setupVersion : 'no setup')),small('Last event '+timestamp(g.lastEventAt))]),!state.resource ? button('Source document',function(){openSource(1);},{'data-focus':'goal-source-document'}) : null]));

    if (g.status === 'verified') view.appendChild(notice('Human outcome decision pending. Verified is not closed.'));
    if (state.detailError) { view.appendChild(notice('Goal refresh failed. Last read ' + timestamp(state.detailReadAt) + '. ' + state.detailError, true)); view.appendChild(retry('Retry Goal', loadDetail)); }
    view.appendChild(h('nav', { class: 'tabs', 'aria-label': 'Goal sections' }, [['overview','Overview'],['story','Story'],['gates','Gates & logs'],['timeline','Timeline']].map(function (tab) { return button(tab[1], function () { state.scope = null; changeTab(tab[0]); }, { 'aria-current': state.tab === tab[0] ? 'page' : 'false', 'data-focus': 'tab-' + tab[0] }); })));
    view.appendChild(state.resource ? resourceView() : state.tab === 'overview' ? overview(g) : state.tab === 'story' ? storyView() : state.tab === 'gates' ? gatesView(g) : timelineView());
  }
`;
