/** Task-oriented reading of recorded relationships; no decision execution or inferred agent activity. */
export const EVIDENCE = String.raw`
  function goalAttention(g) {
    var context=g.evidenceContext, box=h('section',{class:'goal-attention','aria-label':'Trạng thái đã ghi nhận'});
    box.appendChild(h('h2',{text:context?context.review.title:'Trạng thái và bằng chứng đã ghi nhận'}));
    if(g.status==='blocked')box.appendChild(readableRecord(g.blocker,'needs-decision','blocker'));
    else if(context)box.appendChild(h('p',{text:context.review.reason}));
    if(!g.setupVersion)box.appendChild(small('Hồ sơ không gắn cấu hình kiểm tra; các bảo đảm cần cấu hình không được bật.'));
    if(g.assurance && g.assurance.exceptions.length)box.appendChild(small('Có ngoại lệ đã ghi nhận; xem giới hạn trước khi quyết định.'));
    if(g.assurance && (g.assurance.lowAssurance||[]).length)box.appendChild(small('Có lớp thiếu test nền; xem hồ sơ bảo đảm.'));
    if(g.assurance && g.assurance.layers.some(function(layer){return layer.status!=='pass';}))box.appendChild(small('Có lớp kiểm tra chưa đạt, chưa chạy hoặc chưa xác minh được; xem giới hạn đã ghi.'));
    box.appendChild(button('Xem yêu cầu và bằng chứng',function(){var title=view.querySelector('.requirement-list h2');if(title){title.tabIndex=-1;title.focus();title.scrollIntoView({block:'nearest'});}}));
    return box;
  }
  function requestContext(g) {
    var context = g.evidenceContext, box = panel('Phạm vi đã ghi nhận', []);
    if (!context) { box.appendChild(small('Chưa có thông tin phạm vi trong bản đọc này.')); return box; }
    var included=(g.requirements||[]).filter(function(r){return r.disposition!=='excluded';}), excluded=(g.requirements||[]).filter(function(r){return r.disposition==='excluded';});
    box.appendChild(included.length?list(included.map(function(r){return r.text;})):small('Chưa có yêu cầu trong phạm vi được ghi nhận.'));
    if(excluded.length)box.appendChild(small('Ngoài phạm vi hoặc đã hoãn: '+excluded.map(function(r){return r.text+(r.exclusionReason?' — '+r.exclusionReason:'');}).join('; ')));
    box.appendChild(button('Xem yêu cầu đã được kiểm tra thế nào',function(){var title=view.querySelector('.requirement-list h2');if(title){title.setAttribute('tabindex','-1');title.focus();title.scrollIntoView({block:'start'});}}));
    box.appendChild(disclosure('request-scope','Phạm vi chi tiết đã ghi',[kv([['Trong phạm vi', context.request.scope.length ? list(context.request.scope) : 'Chưa có phạm vi được ghi nhận.'], ['Ngoài phạm vi', context.request.exclusions.length ? list(context.request.exclusions) : 'Chưa có giới hạn riêng được ghi nhận.']])]));
    box.appendChild(button('Đọc nguyên văn yêu cầu gốc', function () { openSource(context.request.version); }, {'data-focus':'request-original'}));
    box.appendChild(small('Nội dung yêu cầu bên dưới được giữ nguyên theo hồ sơ; nếu tệp nguồn không còn đọc được, trang nguồn sẽ báo rõ.'));
    return box;
  }
  var DELIVERY_RELATIONS = {
    'same-commit':'Kết quả kiểm tra gắn với cùng bản nộp được ghi nhận.',
    'different-commit':'Kết quả thuộc bản khác với bản nộp đang được ghi nhận.',
    'awaiting-check':'Có lần nộp đang chờ kết quả; chưa coi kết quả cũ là của lần nộp này.',
    'no-check':'Có bản nộp được ghi nhận, nhưng chưa có kết quả kiểm tra cho phần việc này.',
    'unrecorded-submission':'Chưa có định danh bản nộp để đối chiếu với bằng chứng.'
  };
  function deliveryContext(g) {
    var context=g.evidenceContext, box=panel('Bản được gửi kiểm tra', [small('Chỉ đối chiếu những lần nộp APOS đã lưu, không phải code mới nhất trên máy hay hoạt động trực tiếp của agent.')]);
    var rows=context ? context.deliveries : [];
    if(!rows.length)box.appendChild(empty('Chưa có lần nộp nào được ghi nhận trong bản đọc này. Không suy ra đã giao code từ tên công việc.'));
    var recorded=h('div');
    rows.forEach(function (d,index) {
      var gateLabel=d.gate ? ({green:'Đã qua kiểm tra',red:'Chưa đạt kiểm tra',unverifiable:'Chưa xác minh được',pending:'Còn kiểm tra chờ xác nhận','needs-human':'Cần người xem xét'}[d.gate.result]||'Chưa xác định') : 'Chưa có gate';
      recorded.appendChild(h('article',{class:'req-delivery'},[h('h3',{text:d.title || 'Phần việc được ghi nhận'}),h('p',{text:DELIVERY_RELATIONS[d.relation] || 'Chưa đủ dữ liệu đối chiếu bản nộp.'}),small('Kết quả riêng phần việc: '+gateLabel),
        disclosure('delivery-'+index,'Chi tiết kỹ thuật của bản nộp',[h('pre',{text:JSON.stringify(d,null,2),tabindex:'0'})])]));
    });
    if(rows.length>1){box.append(small('APOS lưu bản nộp riêng theo phần việc. Các kết quả này có phạm vi riêng, không phải kết luận chung của Goal.'),disclosure('recorded-deliveries','Xem bản nộp và kết quả từng phần việc',[recorded]));}else box.appendChild(recorded);
    if(context && context.verifiedCommit)box.appendChild(h('p',{text:'APOS có ghi nhận riêng bản đã xác minh. Điều đó chưa thay thế quyết định kết quả cuối cùng của anh.'}));
    if(context && context.integrationCommit)box.appendChild(h('p',{text:'Có bản tích hợp được ghi nhận riêng; cần xem bằng chứng cấp Goal và bước kết thúc, không chỉ kết quả từng gói.'}));
    if(context && (context.verifiedCommit || context.integrationCommit))box.appendChild(disclosure('delivery-recorded-refs','Chi tiết kỹ thuật của bản xác minh và tích hợp',[h('pre',{text:JSON.stringify({verifiedCommit:context.verifiedCommit,integrationCommit:context.integrationCommit},null,2),tabindex:'0'})]));
    if(g.mode==='multi-wp' && context && !context.integrationCommit)box.appendChild(notice('Chưa có bản tích hợp được ghi nhận. Kết quả từng gói chỉ chứng minh phần việc của gói, không thay thế kiểm tra toàn Goal.'));
    return box;
  }
  function decisionContext(g) {
    var context=g.evidenceContext, box=panel('Trước khi quyết định',[]);
    if(!context){box.appendChild(small('Chưa có bản tóm tắt điều kiện quyết định; xem trạng thái và hồ sơ bảo đảm đã ghi.'));return box;}
    box.append(h('h3',{text:context.review.title}),h('p',{text:context.review.reason}),small('Vai trò theo hồ sơ: '+context.review.actor));
    if(!g.setupVersion)box.appendChild(notice('Hồ sơ này không gắn cấu hình kiểm tra; các bảo đảm cần cấu hình không được bật.'));
    if(g.assurance && (g.assurance.lowAssurance||[]).length)box.appendChild(notice('Có lớp thiếu test nền khi cấu hình được duyệt; cần xem giới hạn của bằng chứng.'));
    if(g.assurance && g.assurance.exceptions.length)box.appendChild(h('p',{text:'Có ngoại lệ được ghi nhận. Anh cần xem lý do và người ghi nhận trong hồ sơ bảo đảm.'}));
    if(g.assurance && g.assurance.layers.some(function(layer){return layer.status!=='pass';}))box.appendChild(h('p',{text:'Có lớp kiểm tra chưa đạt, chưa chạy hoặc chưa xác minh được; không coi hồ sơ đã đầy đủ từ một kết quả đạt.'}));
    if((g.requirements||[]).some(function(r){return r.disposition!=='excluded' && r.status!=='pass';}))box.appendChild(h('p',{text:'Còn yêu cầu có kết quả thiếu, cũ, chưa đạt hoặc chưa xác minh được. Xem từng điều kiện và lý do, không dùng một kết quả đạt để kết luận toàn bộ.'}));
    if(context.review.technicalIssues.length)box.appendChild(disclosure('decision-conditions','Điều kiện kỹ thuật còn thiếu',[list(context.review.technicalIssues)]));
    box.appendChild(h('p',{class:'muted',text:'Trang này chỉ đọc. Nếu cần duyệt, chọn, xác nhận kiểm tra tay hoặc ghi kết quả cuối, anh hay người được anh cho phép thực hiện qua CLI; điều kiện được kiểm lại ở đó.'}));
    box.appendChild(button('Xem giới hạn và hồ sơ bảo đảm',function(){state.expanded.add('assurance-packages');render();var d=view.querySelector('details[data-key=assurance-packages]');if(d){d.querySelector('summary').focus();d.scrollIntoView({block:'nearest'});}}));
    return box;
  }
  function openRequirementEvidence(requirement, snapshot) {
    var g=snapshot||state.detail, previous=state.resource;state.readingNotice=null;
    if(!state.resource)state.resourceReturnScroll=window.scrollY;
    var resource={kind:'evidence',requirement:requirement,gates:g.gates,context:g.evidenceContext,goalStatus:g.status,requirements:g.requirements,mode:g.mode,returnWidth:innerWidth,returnHeight:innerHeight};
    resource.originFocus=previous && previous.originFocus || 'requirement-'+requirement.id+'-evidence';
    resource.originChanged=resource.originFocus!=='requirement-'+requirement.id+'-evidence';
    openResource(resource);resource.returnFocus='requirement-'+requirement.id+'-evidence';
  }
  function openEvidenceChild(resource) {
    resource.parentResource=state.resource;resource.parentFocus=document.activeElement.getAttribute('data-focus');resource.parentScroll=window.scrollY;resource.parentWidth=innerWidth;resource.parentHeight=innerHeight;
    openResource(resource);
  }
  function requirementEvidenceResource(resource) {
    var r=resource.requirement, box=h('section');
    box.appendChild(button('Quay lại đúng yêu cầu',closeResource,{class:'back evidence-back-top','data-focus':'evidence-back-top'}));
    box.appendChild(h('h2',{id:'resource-title',tabindex:'-1','data-focus':'resource-title',text:'Từ yêu cầu đến bằng chứng APOS'}));
    box.append(h('h3',{text:r.text}),small('Bản ghi tại lúc mở. Khi quay lại yêu cầu, trang có thể đã nhận dữ liệu mới hơn.'));
    var linked=new Set(r.criteria.flatMap(function(c){return (c.packages||[]).map(function(p){return p.id;});}));
    var deliveries=resource.context ? resource.context.deliveries.filter(function(d){return linked.has(d.scope);}) : [];
    if(deliveries.length)box.appendChild(disclosure('selected-delivery-'+r.id,'Bản nộp liên quan đã ghi nhận',deliveries.map(function(d){return h('div',null,[h('h3',{text:d.title}),h('p',{text:DELIVERY_RELATIONS[d.relation]||'Chưa đủ dữ liệu đối chiếu bản nộp.'})]);})));
    else box.appendChild(small('Chưa có bản nộp được liên kết với yêu cầu này; không suy từ kết quả chung.'));
    r.criteria.forEach(function(c,ci){
      var section=panel(c.text,evidenceSummary(c,{status:resource.goalStatus}));
      if(!c.checks.length)section.appendChild(empty('Chưa có kiểm tra liên kết để đọc. Không suy ra trường hợp này đã được thử.'));
      c.checks.forEach(function(check,index){
        var item=h('article',{class:'req-delivery'},[h('h3',{text:'Kết quả kiểm tra đã ghi nhận'}),chip(EVIDENCE_LABELS[check.status]||EVIDENCE_LABELS.missing),h('p',{text:check.reason})]);
        item.appendChild(small(check.scope==='goal'?'Phạm vi: kiểm tra ở cấp Goal.':check.scope==='close'?'Phạm vi: kiểm tra bước kết thúc.':'Phạm vi: kiểm tra phần việc được ghi nhận.'));
        if(check.recordedStatus){var recorded=check.recordedStatus==='manual-pending'||check.recordedStatus==='needs-human'?'manual':check.recordedStatus;if(check.freshness==='stale' || recorded!==check.status)item.appendChild(small('Kết quả gốc đã ghi: '+(EVIDENCE_LABELS[recorded]||check.recordedStatus)));}
        if(check.limitation)item.appendChild(notice(check.limitation));
        if(check.freshness==='stale')item.appendChild(notice('Bằng chứng không còn khớp bản hiện tại; kết quả trước đây vẫn được giữ trong hồ sơ.'));
        var candidates=typeof check.gateId==='string' && check.gateId.trim() ? (resource.gates||[]).filter(function(g){return g.scope===check.scope && g.commit===check.commit && g.gateId===check.gateId && g.checks.some(function(k){return k.checkId===check.id;});}) : [];
        var gate=candidates.length===1 ? candidates[0] : null;
        // evidence() sets recordedStatus only for an actual bound CheckResult, never a missing proof placeholder.
        var matches=check.recordedStatus && gate ? gate.checks.filter(function(k){return k.checkId===check.id;}) : [];
        var original=matches.length===1 ? matches[0] : null;
        item.appendChild(small(check.recordedStatus && check.commit ? 'Bằng chứng gắn với một bản được kiểm tra đã ghi nhận; mã bản được giữ trong chi tiết kỹ thuật.' : check.commit ? 'Có định danh bản kiểm tra chung, nhưng chưa có kết quả được liên kết cho điều kiện này.' : 'Chưa có bản được kiểm tra để gắn bằng chứng này.'));
        if(original && original.logs.length)original.logs.forEach(function(log,li){item.appendChild(button('Đọc log kiểm tra'+(original.logs.length>1?(log.role==='base'?' bản nền':' bản nộp'):''),function(){openEvidenceChild({kind:'log',sha:log.logSha256,role:log.role,exitCode:log.exitCode,timedOut:log.timedOut,commit:gate.commit,scope:gate.scope,checkId:check.id});},{'data-focus':'evidence-log-'+ci+'-'+index+'-'+li}));});
        else item.appendChild(small('Không có log liên kết chính xác và duy nhất trong bản ghi này. Có thể thiếu hoặc không khớp định danh; xem lý do và giới hạn, không thay bằng log của kiểm tra khác.'));
        item.appendChild(disclosure('evidence-check-'+ci+'-'+index,'Chi tiết kỹ thuật của kiểm tra',[h('pre',{text:JSON.stringify(check,null,2),tabindex:'0'})]));section.appendChild(item);
      });
      if((c.relatedToolChecks||[]).length)section.appendChild(disclosure('evidence-other-'+ci,'Kết quả khác của cùng công cụ',[list(c.relatedToolChecks.map(function(k){return k.reason;}))]));
      (c.packages||[]).forEach(function(p,pi){section.appendChild(disclosure('evidence-package-'+ci+'-'+pi,'Bằng chứng phần việc liên kết',[small('Đây là kết quả của một gói, không thay thế bằng chứng ở cấp Goal.'),h('pre',{text:JSON.stringify(p,null,2),tabindex:'0'}),button('Xem gate của phần việc',function(){openEvidenceChild({kind:'package-gates',scope:p.id,gates:resource.gates});},{'data-focus':'evidence-package-gate-'+ci+'-'+pi})]));});
      box.appendChild(section);
    });
    if(!r.criteria.length){
      var exclusion=r.exclusion||{}, caption=r.disposition!=='excluded' ? 'Chưa có điều kiện nghiệm thu liên kết. Không thể suy từ độ bao phủ kế hoạch rằng yêu cầu đã đạt.' : exclusion.kind==='deferred' ? 'Yêu cầu được ghi nhận là hoãn sang Goal khác.' : exclusion.kind==='out-of-scope' || (!exclusion.kind && r.status==='out-of-scope') ? 'Yêu cầu được ghi nhận là ngoài phạm vi.' : 'Yêu cầu đã được loại hoặc hoãn; bản ghi chưa xác định rõ cách phân loại.';
      box.appendChild(empty(caption));
      if(r.exclusionReason)box.appendChild(h('p',{text:r.exclusionReason}));
      if(exclusion.kind==='deferred' && typeof exclusion.to==='string' && /^GOAL-[A-Z0-9-]+$/.test(exclusion.to))box.appendChild(button('Xem Goal được chuyển đến',function(){select(exclusion.to);}));
    }
    box.appendChild(button('Đọc nguồn của yêu cầu',function(){openEvidenceChild({kind:'source',version:r.goalVersion});},{'data-focus':'evidence-source'}));
    box.appendChild(button('Quay lại đúng yêu cầu',closeResource,{class:'back','data-focus':'evidence-back'}));
    var layout=h('div',{class:'evidence-workspace'});
    layout.appendChild(requirementView({requirements:resource.requirements||[r],gates:resource.gates,evidenceContext:resource.context,status:resource.goalStatus,mode:resource.mode},true,r.id));
    box.classList.add('evidence-detail');layout.appendChild(box);return layout;
  }
`;
