/** Browser state, read generations and context retention. Every request remains GET. */
export const CLIENT = String.raw`
  var state = { waits: null, waitError: null, snap: null, lastGood: null, failed: false, snapshotError: null, page: 'attention', goal: null, returnPage: 'attention', query: '', holder: 'all', doneOpen: false, tab: 'overview', detail: null, detailError: null, detailReadAt: null, story: null, storyError: null, timeline: [], nextBefore: null, historyError: null, historyLoading: false, historyHead: null, historyNotice: null, historyRefreshRequested: false, resource: null, scope: null, expanded: new Set(), listScroll: 0, resourceReturnScroll: 0 };
  var detailGeneration = 0, storyGeneration = 0, resourceGeneration = 0, snapshotGeneration = 0, historyGeneration = 0;
  var view = document.getElementById('view'), feedback = document.getElementById('feedback');
  function get(path) {
    return fetch(path, { cache: 'no-store' }).then(function (res) {
      return res.text().then(function (body) { if (!res.ok) throw new Error('HTTP ' + res.status + ': ' + body.slice(0, 300)); return body; });
    });
  }
  function getJson(path) { return get(path).then(function (body) { return JSON.parse(body); }); }
  function goalPath(id) { return '/api/goals/' + encodeURIComponent(id); }
  function dismissResource() { resourceGeneration++; state.resource = null; }
  function invalidateGoal() { state.readingNotice=null;state.historyRefreshRequested = false; detailGeneration++; storyGeneration++; historyGeneration++; dismissResource(); state.historyLoading = false; }
  function navigate(page, fromHash) {
    invalidateGoal(); state.goal = null; state.page = page;
    if (!fromHash) history.pushState(null, '', '#' + page);
    closeMenu(); render(); focusHeading();
  }
  function select(id, fromHash) {
    if (!/^GOAL-[A-Z0-9-]+$/.test(id)) return;
    if (!state.goal) { state.returnPage = state.page; state.listScroll = window.scrollY; }
    invalidateGoal(); state.goal = id; state.page = 'detail'; state.detail = null; state.waits = null; state.waitError = null; state.detailError = null; state.story = null; state.storyError = null; state.tab = 'overview'; state.scope = null; state.timeline = []; state.nextBefore = null; state.historyHead = null; state.historyNotice = null; state.historyError = null; state.expanded = new Set();
    if (!fromHash) history.pushState(null, '', '#' + id);
    closeMenu(); render(); focusHeading(); loadDetail();
  }
  function backToList() { var scroll = state.listScroll; navigate(state.returnPage); window.scrollTo(0, scroll);animateReading(); }
  function focusHeading() { var title = view.querySelector('h1'); if (title) title.focus({ preventScroll: true }); }
  function closeMenu() { document.getElementById('nav').classList.remove('open'); document.getElementById('menu').setAttribute('aria-expanded', 'false'); }
  function route() {
    var hash; try { hash = decodeURIComponent(location.hash.slice(1)); } catch (_) { hash = ''; }
    if (/^GOAL-[A-Z0-9-]+$/.test(hash)) { if (hash !== state.goal) select(hash, true); }
    else navigate(['goals','plan'].includes(hash) ? hash : 'attention', true);
  }
  function changeTab(tab) { state.readingNotice=null;dismissResource(); state.tab = tab; render(); if (tab === 'story' && !state.story) loadStory(); }
  // A refresh starts one contiguous latest-page window; never union disjoint pages.
  // While Timeline is being read it stays frozen until Latest events is requested.
  function resetHistory(page, firstRead) {
    historyGeneration++; state.historyLoading = false; state.historyError = null;
    state.timeline = page.events.slice(); state.nextBefore = page.nextBefore;
    state.historyHead = page.events.length ? page.events[0].id : null;
    state.historyRefreshRequested = false;
    state.historyNotice = firstRead ? null : 'History refreshed to the latest page. Load older events to continue.';
  }
  function loadDetail(latestHistory) {
    var id = state.goal; if (!id) return Promise.resolve();
    if (latestHistory === true) state.historyRefreshRequested = true;
    var generation = ++detailGeneration;
    getJson(goalPath(id) + '/waits').then(function (value) {
      if (generation !== detailGeneration || id !== state.goal) return;
      if (!value || value.schemaVersion !== 1 || !Number.isFinite(Date.parse(value.asOf)) || !value.goal || !Array.isArray(value.packages)) throw new Error('Invalid wait snapshot');
      state.waits = value; state.waitError = null; refreshWaitPanel();
    }).catch(function () {
      if (generation !== detailGeneration || id !== state.goal) return;
      state.waits = null; state.waitError = 'Không khả dụng'; refreshWaitPanel();
    });
    return getJson(goalPath(id)).then(function (g) {
      if (generation !== detailGeneration || id !== state.goal) return;
      var firstRead = !state.detail;
      var changed = JSON.stringify(g) !== JSON.stringify(state.detail) || state.detailError;
      var head = g.timeline.events.length ? g.timeline.events[0].id : null;
      var historyChanged = firstRead || state.historyRefreshRequested || (state.tab !== 'timeline' && head !== state.historyHead);
      state.detail = g; state.detailError = null; state.detailReadAt = new Date().toISOString();
      if (historyChanged) resetHistory(g.timeline, firstRead);
      if (changed || historyChanged) render();
      if (state.tab === 'story' && !state.story) loadStory();
    }).catch(function (error) { if (generation !== detailGeneration || id !== state.goal) return; state.detailError = error.message; render(); });
  }
  function refreshWaitPanel() {
    var region = view.querySelector('section[aria-label="Thời gian chờ đã ghi"]');
    if (region) region.replaceWith(waitPanel());
  }
  function loadStory() {
    var id = state.goal; if (!id) return Promise.resolve();
    var generation = ++storyGeneration;
    return getJson(goalPath(id) + '/story').then(function (story) {
      if (id !== state.goal || generation !== storyGeneration) return;
      var changed = JSON.stringify(story) !== JSON.stringify(state.story) || state.storyError;
      state.story = story; state.storyError = null; if (changed && state.tab === 'story') render();
    }).catch(function (error) { if (id === state.goal && generation === storyGeneration) { state.storyError = error.message; if (state.tab === 'story') render(); } });
  }
  function loadOlder() {
    var id = state.goal, before = state.nextBefore;
    if (!id || !before || state.historyLoading) return;
    var generation = ++historyGeneration;
    state.historyLoading = true; state.historyError = null; render();
    getJson(goalPath(id) + '?before=' + encodeURIComponent(before)).then(function (g) {
      if (id !== state.goal || generation !== historyGeneration) return;
      var ids = new Set(state.timeline.map(function (e) { return e.id; }));
      state.timeline = state.timeline.concat(g.timeline.events.filter(function (e) { return !ids.has(e.id); })); state.nextBefore = g.timeline.nextBefore;
    }).catch(function (error) { if (id === state.goal && generation === historyGeneration) state.historyError = error.message; }).finally(function () { if (id === state.goal && generation === historyGeneration) { state.historyLoading = false; render(); } });
  }
  function openSource(version) { if (!state.resource) state.resourceReturnScroll = window.scrollY; openResource({ kind: 'source', version: version }); }
  var readingAnimation, readingMotion=matchMedia('(prefers-reduced-motion: reduce)');
  readingMotion.addEventListener('change',function(event){if(event.matches && readingAnimation)readingAnimation.cancel();});
  function animateReading() {
    if(readingAnimation)readingAnimation.cancel();
    if(readingMotion.matches)return;
    var target=view.querySelector('.evidence-detail')||document.getElementById('resource-title')||view.querySelector('.requirement-list');
    if(target)readingAnimation=target.animate([{opacity:0.65,transform:'translateY(4px)'},{opacity:1,transform:'translateY(0)'}],{duration:160,easing:'ease-out'});
  }
  function openResource(resource) { resource.returnWidth=state.resource ? state.resource.returnWidth : innerWidth;resource.returnHeight=state.resource ? state.resource.returnHeight : innerHeight;resource.returnFocus = state.resource ? state.resource.returnFocus : document.activeElement.getAttribute('data-focus'); if(state.resource && state.resource.parentResource && !resource.parentResource){resource.parentResource=state.resource.parentResource;resource.parentFocus=state.resource.parentFocus;resource.parentScroll=state.resource.parentScroll;resource.parentWidth=state.resource.parentWidth;resource.parentHeight=state.resource.parentHeight;} resourceGeneration++; state.resource = resource; render(); document.getElementById('resource-title').focus({ preventScroll: true }); loadResource();animateReading(); }
  function loadResource() {
    var id = state.goal, resource = state.resource, generation = ++resourceGeneration;
    if (!id || !resource) return;
    if(resource.kind==='evidence'||resource.kind==='package-gates')return;
    resource.error = null; resource.text = null; render();
    var path = goalPath(id) + (resource.kind === 'log' ? '/gate-log/' + resource.sha : '/source/' + resource.version);
    get(path).then(function (text) {
      if (id !== state.goal || resource !== state.resource || generation !== resourceGeneration) return;
      resource.text = text; render();
    }).catch(function (error) {
      if (id !== state.goal || resource !== state.resource || generation !== resourceGeneration) return;
      resource.error = error.message; render();
    });
  }
  function closeResource() {
    var old=state.resource, nested=old && old.parentResource;
    var focus=old && (nested ? old.parentFocus : old.returnFocus), scroll=nested ? old.parentScroll : state.resourceReturnScroll;
    var width=old && (nested ? old.parentWidth : old.returnWidth), height=old && (nested ? old.parentHeight : old.returnHeight);
    dismissResource();if(nested)state.resource=nested;render();
    var target=Array.from(view.querySelectorAll('[data-focus]')).find(function(el){return el.dataset.focus===focus;});
    var missing=!target;
    if(missing){
      state.readingNotice='Yêu cầu hoặc vị trí vừa đọc đã thay đổi hay không còn trong bản ghi hiện tại. Bằng chứng vừa xem vẫn là ảnh chụp lúc mở; hãy chọn từ danh sách yêu cầu hiện tại.';
      render();target=view.querySelector('.requirement-list h2')||view.querySelector('h1');
      if(target)target.tabIndex=-1;
    }
    if(target)target.focus({preventScroll:true});window.scrollTo(0,scroll);
    if(target && (missing || width!==innerWidth || height!==innerHeight || (!nested && old && old.originChanged))){
      var rect=target.getBoundingClientRect();if(rect.top<8)window.scrollBy(0,Math.floor(rect.top)-8);else if(rect.bottom>innerHeight-8)window.scrollBy(0,Math.ceil(rect.bottom-innerHeight)+8);
    }
    animateReading();
  }
  function renderHeader() {
    var s = state.snap;
    document.getElementById('read').textContent = s ? 'Read ' + timestamp(s.readAt) : 'Reading controller…';
    document.getElementById('last').textContent = s ? 'Last event ' + timestamp(s.lastEventAt) : '';
    clear(feedback);
    if (state.failed) feedback.appendChild(notice('Cannot read the controller. ' + (state.lastGood ? 'Showing last-good snapshot from ' + timestamp(state.lastGood) + '.' : 'No successful snapshot yet.') + ' ' + (state.snapshotError || ''), true));
    if (s && s.incomplete && s.incomplete.length) feedback.appendChild(notice('Incomplete journal. Inbox is partial; plan unavailable. ' + s.incomplete.join('; '), true));
    if (state.failed) feedback.appendChild(retry('Retry controller', refresh));
    document.querySelector('.skip').onclick = function (e) { e.preventDefault(); view.focus(); };
  document.querySelectorAll('#nav a').forEach(function (a) { a.setAttribute('aria-current', !state.goal && a.dataset.page === state.page ? 'page' : 'false'); });
  }
  function render() {
    var active = document.activeElement, focus = active && (active.getAttribute('data-focus') || active.id), selection = active && active.tagName === 'INPUT' ? [active.selectionStart, active.selectionEnd] : null;
    var summaryKey = active && active.tagName === 'SUMMARY' ? active.parentElement.getAttribute('data-key') : null;
    if (view.dataset.goal === (state.goal || '')) view.querySelectorAll('details[data-key]').forEach(function (el) { if (el.open) state.expanded.add(el.dataset.key); else state.expanded.delete(el.dataset.key); });
    renderHeader(); clear(view); view.dataset.goal = state.goal || '';
    if (state.goal) renderDetail(view);
    else if (!state.snap) { view.appendChild(heading(state.page === 'goals' ? 'Goals' : state.page === 'plan' ? 'Kế hoạch' : 'Needs you')); view.appendChild(empty(state.failed ? 'Controller unavailable.' : 'Loading controller…')); }
    else if (state.page === 'goals') goalsView(view);
    else if (state.page === 'plan') planView(view);
    else attention(view);
    view.querySelectorAll('details[data-key]').forEach(function (el) { el.open = state.expanded.has(el.dataset.key); });
    view.appendChild(h('footer', { class: 'footer', text: 'Read-only controller records. Human decisions remain in the CLI.' }));
    var target = focus ? Array.from(view.querySelectorAll('[data-focus],input,select')).find(function (el) { return el.getAttribute('data-focus') === focus || el.id === focus; }) : null;
    if (summaryKey) { var parent = Array.from(view.querySelectorAll('details')).find(function (el) { return el.dataset.key === summaryKey; }); target = parent && parent.querySelector('summary'); }
    if (target) { target.focus({ preventScroll: true }); if (selection && selection[0] != null && target.type === 'search') target.setSelectionRange(selection[0], selection[1]); }
  }
  function loadSnapshot() {
    var generation = ++snapshotGeneration;
    return getJson('/api/snapshot').then(function (snap) {
      if (generation !== snapshotGeneration) return;
      var changed = !state.snap || state.failed || JSON.stringify([snap.goals,snap.inbox,snap.plan,snap.incomplete]) !== JSON.stringify([state.snap.goals,state.snap.inbox,state.snap.plan,state.snap.incomplete]);
      state.snap = snap; state.lastGood = snap.readAt; state.failed = false; state.snapshotError = null;
      if (changed) render(); else renderHeader();
    }).catch(function (error) { if (generation !== snapshotGeneration) return; state.failed = true; state.snapshotError = error.message; render(); });
  }
  async function refresh() {
    await loadSnapshot();
    if (state.goal && !state.failed) { await loadDetail(); if (state.tab === 'story') await loadStory(); }
  }
  async function poll() { if (!document.hidden) await refresh(); setTimeout(poll, 3000); }
  document.querySelector('.skip').onclick = function (e) { e.preventDefault(); view.focus(); };
  document.querySelectorAll('#nav a').forEach(function (a) { a.onclick = function (e) { e.preventDefault(); navigate(a.dataset.page); }; });
  document.getElementById('menu').onclick = function () { var nav = document.getElementById('nav'); var open = nav.classList.toggle('open'); this.setAttribute('aria-expanded', String(open)); };
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && document.getElementById('nav').classList.contains('open')) { closeMenu(); document.getElementById('menu').focus(); } });
  window.addEventListener('hashchange', route);
  window.addEventListener('popstate', route);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) refresh(); });
  route(); poll();
`;
