/** Read-only summaries; record content is data, never an instruction or HTML. */
export const READABLE = String.raw`
  var RECORD_LABELS = {
    note: 'Nội dung ghi nhận', message: 'Thông báo', question: 'Câu hỏi', kind: 'Loại bản ghi', why: 'Tình huống',
    packageId: 'Gói công việc', goalId: 'Goal', reasons: 'Lý do', reason: 'Lý do', warnings: 'Điểm cần lưu ý',
    checks: 'Kiểm tra', deliveryCommit: 'Commit được kiểm tra', commit: 'Commit', problems: 'Vấn đề',
    messageId: 'Mã câu hỏi', by: 'Người ghi nhận', status: 'Trạng thái', layers: 'Lớp kiểm tra',
    approve: 'Lệnh được ghi trong bản ghi (chỉ tham khảo)', count: 'Số lượng'
  };
  var RECORD_TITLES = {
    product: 'Cần anh quyết định về yêu cầu', 'intent-gap': 'Yêu cầu còn thiếu quyết định',
    technical: 'Vướng mắc kỹ thuật', external: 'Đang chờ bên ngoài',
    'lead-question': 'Lead có câu hỏi cần anh xem', 'package-needs-human': 'Gói công việc cần anh xem bằng chứng',
    'manual-check': 'Cần anh xác nhận kiểm tra thủ công', attention: 'Điểm cần anh lưu ý',
    'low-assurance': 'Bằng chứng kiểm tra còn hạn chế', 'tests-revision-pending': 'Thay đổi test đang chờ xem xét',
    'awaiting-approval': 'Chờ anh duyệt yêu cầu và ngân sách', 'awaiting-selection': 'Chờ anh chọn công việc để thực hiện',
    'awaiting-outcome': 'Chờ anh xác nhận kết quả cuối cùng', 'orphan-requirement': 'Yêu cầu chưa có Goal tiếp nhận',
    'hotfix-overdue': 'Hotfix quá hạn bằng chứng', 'hotfix-waiting': 'Hotfix đang chờ bằng chứng',
    'hotfix-unproven': 'Hotfix chưa đủ bằng chứng'
  };
  function parsedRecord(value) {
    if (typeof value === 'string') { try { return JSON.parse(value); } catch (_) {} }
    return value;
  }
  function recordLines(value, depth) {
    var parsed = depth < 5 ? parsedRecord(value) : value;
    if (depth >= 5 || parsed === null || typeof parsed !== 'object') return [typeof parsed === 'string' ? parsed : typeof parsed === 'object' ? JSON.stringify(parsed) : String(parsed)];
    if (Array.isArray(parsed)) return parsed.length ? parsed.flatMap(function (v) { return recordLines(v, depth + 1); }) : ['[]'];
    if (!Object.keys(parsed).length) return ['{}'];
    return Object.keys(parsed).flatMap(function (key) { return recordLines(parsed[key], depth + 1).map(function (line) { return (Object.prototype.hasOwnProperty.call(RECORD_LABELS, key) ? RECORD_LABELS[key] : key) + ': ' + line; }); });
  }
  function summarizeRecord(value, kind) {
    var data = parsedRecord(value), rows = [], tag = kind;
    if (data && !Array.isArray(data) && typeof data === 'object') {
      tag = typeof data.why === 'string' ? data.why : typeof data.kind === 'string' ? data.kind : kind;
      Object.keys(data).forEach(function (key) { rows.push([Object.prototype.hasOwnProperty.call(RECORD_LABELS, key) ? RECORD_LABELS[key] : key, recordLines(data[key], 0)]); });
    } else rows.push(['Nội dung ghi nhận', recordLines(data, 0)]);
    return { title: Object.prototype.hasOwnProperty.call(RECORD_TITLES, tag) ? RECORD_TITLES[tag] : 'Bản ghi cần xem trong ngữ cảnh công việc', rows: rows };
  }
  function readableRecord(value, kind, key, context) {
    var record = summarizeRecord(value, kind), data = parsedRecord(value);
    var tag = data && typeof data === 'object' ? data.why || data.kind || kind : kind;
    var explanations = {
      'awaiting-approval': 'Yêu cầu và ngân sách đang chờ anh xem xét; chưa bắt đầu thực hiện.',
      'awaiting-selection': 'Yêu cầu đã được duyệt, đang chờ anh chọn để bắt đầu thực hiện.',
      'awaiting-outcome': 'Đã ghi nhận kết quả kiểm tra. Kết quả cuối cùng vẫn cần anh xem và xác nhận.',
      'package-needs-human': 'Có phần việc cần anh xem xét vì kiểm tra đang chờ xác nhận hoặc chưa xác minh được.',
      'manual-check': 'Kiểm tra thủ công đang cần anh xem và xác nhận.',
      'tests-revision-pending': 'Thay đổi bộ kiểm tra đang chờ xem xét trước khi tiếp tục.'
    };
    var message = Object.prototype.hasOwnProperty.call(explanations, tag) ? explanations[tag] : '';
    if (!message && Object.prototype.hasOwnProperty.call(RECORD_TITLES, tag) && data && typeof data === 'object') {
      message = ['note','message','question','reason'].map(function (field) { return typeof data[field] === 'string' ? humanText(data[field]) : ''; }).filter(Boolean).join(' ');
      if (!message && Array.isArray(data.warnings)) message = data.warnings.map(humanText).join(' ');
    }
    if (!message) message = typeof data === 'string' && (!kind || ['report','decision','finding','review'].includes(kind)) ? humanText(data) : 'Có thông tin mới cần xem trong ngữ cảnh công việc. Mở chi tiết để đọc đầy đủ bản ghi.';
    return h('div', { class: 'readable-record' }, [h('h3', { text: record.title }), h('p', { text: message }),
      disclosure('technical-' + key, 'Chi tiết kỹ thuật', [kv(record.rows.map(function (row) { return [row[0], list(row[1])]; })), h('pre', { text: context ? JSON.stringify(context, null, 2) : typeof value === 'string' ? value : JSON.stringify(value, null, 2), tabindex: '0' })])]);
  }
  function humanText(value) {
    // Prose may itself specify code, paths, ratios or prohibitions. Hide structured fields, never rewrite source meaning.
    return typeof value === 'string' ? value : '';
  }
  var EVIDENCE_LABELS = { pass: 'Đã qua kiểm tra', fail: 'Chưa đạt kiểm tra', missing: 'Chưa đủ bằng chứng', stale: 'Bằng chứng cũ / không còn khớp', manual: 'Cần anh xác nhận', unverifiable: 'Không xác minh được', 'out-of-scope': 'Ngoài phạm vi', excluded: 'Đã loại / hoãn khỏi Goal này' };
  var EVIDENCE_REASONS = {
    pass: 'Các kiểm tra liên kết đều đã có kết quả đạt.',
    fail: 'Có kiểm tra liên kết chưa đạt. Mở kết quả để xem vấn đề được ghi nhận.',
    missing: 'Chưa có đủ kết quả kiểm tra cho yêu cầu này; chưa thể kết luận đạt hay không đạt.',
    stale: 'Bằng chứng đã ghi không còn khớp với phiên bản hoặc lần nộp hiện tại. Cần kiểm tra lại.',
    manual: 'Có kiểm tra cần anh xem xét hoặc xác nhận trước khi tiếp tục.',
    unverifiable: 'Kết quả hiện có chưa cho phép xác minh yêu cầu này.',
    'out-of-scope': 'Yêu cầu này được ghi nhận là ngoài phạm vi thực hiện.',
    excluded: 'Yêu cầu này đã được loại hoặc hoãn khỏi công việc hiện tại.'
  };
  function evidenceSummary(item, goal) {
    var status = item.status, label = EVIDENCE_LABELS[status] || EVIDENCE_LABELS.missing;
    var reason = EVIDENCE_REASONS[status] || EVIDENCE_REASONS.missing;
    if (status === 'missing' && goal.status === 'draft') { label = 'Chờ anh duyệt yêu cầu'; reason = 'Yêu cầu đang chờ duyệt; chưa có kết quả kiểm tra.'; }
    if (status === 'missing' && goal.status === 'approved') { label = 'Chờ anh chọn để thực hiện'; reason = 'Yêu cầu đã được duyệt nhưng đang chờ được chọn để bắt đầu; chưa có kết quả kiểm tra.'; }
    return [chip(label), h('p', { text: reason })];
  }
  function requirementView(g, navigation, selected) {
    var box = panel('Yêu cầu của anh', [small('Kết quả kiểm tra chưa thay thế xác nhận cuối cùng của anh.')]); box.classList.add('requirement-list');
    (g.requirements || []).forEach(function (r) {
      var key = 'requirement-' + r.id;
      var status=evidenceSummary(r,g)[0];
      var action=button('Xem bằng chứng của yêu cầu',function(){openRequirementEvidence(r,g);},{'data-focus':key+'-evidence','aria-current':selected===r.id?'true':'false','aria-label':'Xem bằng chứng của yêu cầu: '+r.text});
      var row=h('article',{class:'requirement-row'+(selected===r.id?' selected':'')},[h('h3',{text:r.text}),status,action]);
      if(selected===r.id)row.appendChild(small('Đang xem yêu cầu này'));
      if(navigation){box.appendChild(row);return;}
      var kids = evidenceSummary(r,g).slice(1);
      if (r.exclusionReason) kids.push(h('p', { text: humanText(r.exclusionReason) }));
      if(!r.criteria.length && r.disposition!=='excluded')kids.push(small('Chưa có điều kiện nghiệm thu liên kết với yêu cầu này; chưa thể tìm kiểm tra chứng minh nó.'));

      var criteria = [];
      r.criteria.forEach(function (c) {
        var content = [h('h4', { text: humanText(c.text) || 'Điều kiện đã ghi nhận' })].concat(evidenceSummary(c, g));
        var results = [];
        c.checks.forEach(function (check) {
          var recorded = check.recordedStatus === 'manual-pending' || check.recordedStatus === 'needs-human' ? 'manual' : check.recordedStatus;
          results.push(h('article', null, evidenceSummary(check, g).concat([check.freshness === 'stale' && recorded ? small('Kết quả đã ghi nhận trước đây: ' + EVIDENCE_LABELS[recorded]) : null, check.limitation ? h('p', { text: check.limitation }) : null, h('p', { text: humanText(check.reason) }), check.commit ? button('Mở bản ghi kiểm tra', function () { state.scope = check.scope; changeTab('gates'); }, { 'data-focus': key + '-' + c.id + '-' + check.id }) : null])));
        });
        if (!results.length) results.push(small('Chưa có kết quả kiểm tra được liên kết.'));
        if ((c.relatedToolChecks || []).length) results.push(disclosure(key + '-' + c.id + '-other-tools', 'Kết quả khác của cùng công cụ', [small('Các kết quả này được giữ riêng; không thay thế phép đo liên kết với điều kiện này.'), list(c.relatedToolChecks.map(function (other) { return (EVIDENCE_LABELS[other.status] || EVIDENCE_LABELS.missing) + ': ' + other.reason; }))]));
        content.push(disclosure(key + '-' + c.id + '-results', 'Xem kết quả kiểm tra', results));
        criteria.push(h('article', null, content));
      });
      if (!criteria.length) criteria.push(small('Chưa có điều kiện nghiệm thu liên kết trong bản ghi.'));
      kids.push(disclosure(key + '-criteria', 'Xem điều kiện cần đáp ứng', criteria));
      kids.push(button('Xem yêu cầu gốc', function () { openSource(r.goalVersion); }, { 'data-focus': key + '-source' }));
      var technical = [h('pre', { text: JSON.stringify(r, null, 2), tabindex: '0' })];
      r.criteria.forEach(function (c) { (c.packages || []).forEach(function (p) {
        technical.push(h('p', { text: p.id }), button('Xem kết quả gói công việc', function () { state.scope = p.id; changeTab('gates'); }, { 'data-focus': key + '-' + c.id + '-' + p.id }));
      }); });
      kids.push(disclosure(key + '-technical', 'Chi tiết kỹ thuật', technical));
      row.appendChild(disclosure(key+'-more','Điều kiện, nguồn và chi tiết',kids));box.appendChild(row);
    });
    if (!(g.requirements || []).length) box.appendChild(empty('Chưa có yêu cầu được ghi nhận.'));
    return box;
  }
`;
