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
    'awaiting-approval': 'Chờ anh duyệt Goal và ngân sách', 'awaiting-selection': 'Chờ anh chọn Goal để thực hiện',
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
    if (Array.isArray(parsed)) return parsed.flatMap(function (v) { return recordLines(v, depth + 1); });
    return Object.keys(parsed).flatMap(function (key) { return recordLines(parsed[key], depth + 1).map(function (line) { return (Object.prototype.hasOwnProperty.call(RECORD_LABELS, key) ? RECORD_LABELS[key] : key) + ': ' + line; }); });
  }
  function summarizeRecord(value, kind) {
    var data = parsedRecord(value), rows = [], tag = kind;
    if (data && !Array.isArray(data) && typeof data === 'object') {
      tag = typeof data.why === 'string' ? data.why : typeof data.kind === 'string' ? data.kind : kind;
      Object.keys(data).forEach(function (key) { rows.push([Object.prototype.hasOwnProperty.call(RECORD_LABELS, key) ? RECORD_LABELS[key] : key, recordLines(data[key], 0)]); });
    } else rows.push(['Nội dung ghi nhận', recordLines(data, 0)]);
    return { title: Object.prototype.hasOwnProperty.call(RECORD_TITLES, tag) ? RECORD_TITLES[tag] : 'Bản ghi cần xem trong ngữ cảnh Goal', rows: rows };
  }
  function readableRecord(value, kind, key) {
    var record = summarizeRecord(value, kind);
    return h('div', { class: 'readable-record' }, [h('h3', { text: record.title }), kv(record.rows.map(function (row) { return [row[0], row[1].length === 1 ? h('p', { text: row[1][0] }) : list(row[1])]; })),
      disclosure('technical-' + key, 'Chi tiết kỹ thuật', [h('pre', { text: typeof value === 'string' ? value : JSON.stringify(value, null, 2), tabindex: '0' })])]);
  }
  var EVIDENCE_LABELS = { pass: 'Đã qua kiểm tra', fail: 'Chưa đạt kiểm tra', missing: 'Chưa đủ bằng chứng', stale: 'Bằng chứng cũ / không còn khớp', manual: 'Cần anh xác nhận', unverifiable: 'Không xác minh được', 'out-of-scope': 'Ngoài phạm vi', excluded: 'Đã loại / hoãn khỏi Goal này' };
  function requirementView(g) {
    var box = panel('Yêu cầu và bằng chứng', [h('p', { text: 'Trạng thái dựa trên toàn bộ tiêu chí và kiểm tra liên kết ở cấp Goal. Package xanh và ánh xạ kế hoạch chưa chứng minh yêu cầu đạt. Xác nhận kết quả cuối cùng của Human là bước riêng.' })]);
    (g.requirements || []).forEach(function (r) {
      var kids = [h('h3', { text: r.id + ' · ' + r.text }), chip(EVIDENCE_LABELS[r.status] || EVIDENCE_LABELS.missing), small('Goal v' + r.goalVersion + ' · ' + r.sourceSpan), small(r.source.path), h('code', { text: r.source.sha256 })];
      if (r.exclusionReason) kids.push(h('p', { text: r.exclusionReason }));
      if (r.exclusion && r.exclusion.to) kids.push(small('Hoãn tới ' + r.exclusion.to));
      r.criteria.forEach(function (c) {
        kids.push(h('h4', { text: c.id + ' · ' + c.text }), chip(EVIDENCE_LABELS[c.status] || EVIDENCE_LABELS.missing), small('Cách chứng minh: ' + c.proof));
        if (!c.checks.length) kids.push(small('Chưa có kiểm tra liên kết để xác minh.'));
        (c.packages || []).forEach(function (p) {
          kids.push(small('Gói liên kết: ' + p.id + ' · trạng thái gói ' + p.status + ' (chưa thay thế kết quả Goal)'), list(p.acceptance.map(function (a) { return a.id + ': ' + a.text + ' · checks: ' + ((a.checkIds || []).join(', ') || 'chưa ghi'); })));
          if (p.commit) kids.push(h('code', { text: p.commit }));
          kids.push(button('Xem bằng chứng gói ' + c.id + ' / ' + p.id, function () { state.scope = p.id; changeTab('gates'); }));
        });
        c.checks.forEach(function (check) {
          kids.push(h('p', { text: check.id + ' · ' + EVIDENCE_LABELS[check.status] }), h('p', { text: check.reason }));
          if (check.commit) kids.push(small('Commit · ' + check.scope), h('code', { text: check.commit }));
          if (check.commit) kids.push(button('Xem kiểm tra ' + c.id + ' / ' + check.id, function () { state.scope = check.scope; changeTab('gates'); }));
        });
      });
      if (!r.criteria.length && r.disposition !== 'excluded') kids.push(small('Chưa có tiêu chí nghiệm thu liên kết.'));
      kids.push(button('Đọc nguồn · ' + r.id, function () { openSource(r.goalVersion); }));
      box.appendChild(h('article', { class: 'event' }, kids));
    });
    if (!(g.requirements || []).length) box.appendChild(empty('Chưa có yêu cầu được ghi nhận.'));
    return box;
  }
`;
