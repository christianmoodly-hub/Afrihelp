(function () {
  'use strict';
  var browserApi = globalThis.browser || globalThis.chrome;
  var STAGES = [['opening', 'Opening'], ['troubleshooting', 'Troubleshooting'], ['closing', 'Closing']];
  var PRODUCTS = ['AirMobile', 'LTE', 'Fibre', 'VoIP', 'Hosting', 'Billing', 'Other'];
  var GUESSES = [
    ['AirMobile', /airmobile|port-?in|mvno/i],
    ['VoIP', /voip|yealink|portsip|\bsip\b/i],
    ['Fibre', /fibre|fiber|\bont\b|vuma|openserve/i],
    ['Hosting', /cpanel|mailbox|webmail|\bdomain\b|hosting|\bspf\b/i],
    ['LTE', /\blte\b|fixed wireless|pure wireless|afrihost\.fwa/i],
    ['Billing', /debit order|invoice/i]
  ];
  var QA = [
    { id: 'q1', stage: 'opening', text: 'Open the client’s Mojo profile' },
    { id: 'q2', stage: 'opening', text: 'Validate the client and the right product' },
    { id: 'q3', stage: 'opening', text: 'Show empathy, build rapport and trust' },
    { id: 'q4', stage: 'opening', text: 'Cue the client before any delay and check in periodically' },
    { id: 'q5', stage: 'opening', text: 'Cancellation mentioned: find out why and try to retain', cancelOnly: true },
    { id: 'q6', stage: 'troubleshooting', text: 'Show product and technical accuracy' },
    { id: 'q7', stage: 'troubleshooting', text: 'Explain and break down the problem accurately' },
    { id: 'q8', stage: 'troubleshooting', text: 'Give an appropriate, relevant solution' },
    { id: 'q9', stage: 'troubleshooting', text: 'Aim for first contact resolution' },
    { id: 'q10', stage: 'troubleshooting', text: 'Anticipate and answer the client’s next questions' },
    { id: 'q11', stage: 'troubleshooting', text: 'Probe and diagnose until you are certain' },
    { id: 'q12', stage: 'closing', text: 'Offer further assistance' },
    { id: 'q13', stage: 'closing', text: 'Close with a pleasantry and salutation' }
  ];
  var MC = [
    { id: 'm1', stage: 'opening', title: 'Validate the client', text: 'Thank you for contacting us. For security, please could you confirm the full name on the account and the email address or cellphone number linked to it?' },
    { id: 'm2', stage: 'opening', title: 'Confirm the product', text: 'Thank you. Please could you confirm which product this is about ([product]) and what you are having trouble with?' },
    { id: 'm3', stage: 'opening', title: 'Empathy', text: 'I’m sorry to hear you’re having trouble with [problem]. I understand how frustrating that can be, and I’ll do my best to get this sorted for you.' },
    { id: 'm4', stage: 'opening', title: 'Hold / delay', text: 'Please bear with me for a moment while I check [what you are checking]. This should take about [time].' },
    { id: 'm5', stage: 'opening', title: 'Check-in', text: 'Thank you for your patience. I’m still busy checking [what], and I’ll update you as soon as I have an answer.' },
    { id: 'm6', stage: 'opening', title: 'Retention (cancellation mentioned)', text: 'I’m sorry to hear you’re thinking of cancelling. May I ask what led to this? I’d like to see if I can put things right for you.' },
    { id: 'm7', stage: 'troubleshooting', title: 'Probe: when it started', text: 'Please could you tell me when the problem started, and whether anything changed around that time (for example moving, a power cut or a new device)?' },
    { id: 'm8', stage: 'troubleshooting', title: 'Probe: what was tried', text: 'Please could you tell me what you have already tried so far?' },
    { id: 'm9', stage: 'troubleshooting', title: 'Ask for a step', text: 'Please could you [step], and let me know what you see?' },
    { id: 'm10', stage: 'troubleshooting', title: 'Explain the cause', text: 'From what I can see, the cause is [cause]. In simple terms, that means [plain explanation].' },
    { id: 'm11', stage: 'troubleshooting', title: 'Give the fix', text: 'To fix this, we need to [fix]. Once that is done, it should take about [time] to take effect.' },
    { id: 'm12', stage: 'troubleshooting', title: 'Anticipate next question', text: 'You may also be wondering [likely question]: [answer].' },
    { id: 'm13', stage: 'troubleshooting', title: 'Escalate', text: 'I’m going to escalate this to [team] so they can look at it more closely. I’ve included all the details so you won’t have to repeat yourself, and you can expect an update by [time].' },
    { id: 'm14', stage: 'closing', title: 'Further assistance', text: 'Is there anything else I can assist you with today?' },
    { id: 'm15', stage: 'closing', title: 'Pleasantry', text: 'Thank you for contacting Afrihost, [name]. Have a wonderful day!' },
    { id: 'm16', stage: 'closing', title: 'If it comes back', text: 'If the problem comes back, please message us on this number and mention [reference], and we’ll pick it up from there.' }
  ];

  var ui = {
    view: 'chats', q: '', pf: '', open: null, editing: null, showForm: false, mf: '', showMForm: false,
    transcript: null, suggesting: false, drafts: [], help: [], localHits: [], noRecord: false,
    generalNote: '', suggestError: '', needKey: false, apiKey: ''
  };
  var S;

  function uid() { return Math.random().toString(36).slice(2, 9); }
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function today() { return new Date().toISOString().slice(0, 10); }
  function $(selector) { return document.querySelector(selector); }
  function clone(value) { return JSON.parse(JSON.stringify(value)); }

  function freshChat(index) {
    return { label: 'Chat ' + (index + 1), product: '', stage: 'opening', checks: {}, cancel: false, notes: '', waitingSince: null };
  }
  function defaults() {
    var chats = [];
    for (var i = 0; i < 5; i++) chats.push(freshChat(i));
    return {
      v: 1,
      active: 0,
      warnMin: 3,
      chats: chats,
      qa: clone(QA),
      playbook: clone(Afrihelp.PACK || []),
      macros: clone(MC)
    };
  }

  function save() {
    browserApi.storage.local.set({ chatHelper: S });
  }

  function toast(message) {
    var node = $('#toast');
    node.textContent = message;
    node.className = 'show';
    clearTimeout(toast.h);
    toast.h = setTimeout(function () { node.className = ''; }, 1600);
  }
  function copy(text) {
    function fallback() {
      var area = document.createElement('textarea');
      area.value = text;
      document.body.appendChild(area);
      area.select();
      try { document.execCommand('copy'); } catch (error) {}
      area.remove();
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).catch(fallback);
    else fallback();
    toast('Copied');
  }
  function hl(value) { return esc(value).replace(/\[([^\]]+)\]/g, '<mark>[$1]</mark>'); }
  function score(chat) {
    var items = S.qa.filter(function (item) { return !item.cancelOnly || chat.cancel; });
    var done = items.filter(function (item) { return chat.checks[item.id]; }).length;
    return [done, items.length];
  }
  function opts(list, selected, blank) {
    return (blank ? '<option value="">' + esc(blank) + '</option>' : '') + list.map(function (item) {
      return '<option' + (item === selected ? ' selected' : '') + '>' + esc(item) + '</option>';
    }).join('');
  }
  function stageName(id) {
    for (var i = 0; i < STAGES.length; i++) if (STAGES[i][0] === id) return STAGES[i][1];
    return id;
  }
  function chatText() {
    if (!ui.transcript || !ui.transcript.messages) return '';
    return ui.transcript.messages.map(function (message) {
      return (message.from === 'you' ? 'Agent: ' : 'Client: ') + message.text;
    }).join('\n');
  }
  function guessProduct(chat) {
    var text = (chat.messages || []).map(function (message) { return message.text; }).join(' ');
    for (var i = 0; i < GUESSES.length; i++) if (GUESSES[i][1].test(text)) return GUESSES[i][0];
    return '';
  }
  function templateFrom(entry, chat) {
    if (chat.stage === 'closing') {
      return 'Is there anything else I can assist you with today?\n\nThank you for contacting Afrihost, [name]. Have a wonderful day.';
    }
    var lines = ['I’m sorry you’re having trouble with [problem]. I’ll do my best to get this sorted for you.'];
    if (chat.cancel) lines.push('I’m sorry to hear you’re thinking of cancelling. May I ask what led to this? I’d like to see if I can put things right for you.');
    if (entry.probe && entry.probe.length) lines.push(entry.probe[0]);
    if (chat.stage === 'troubleshooting' && entry.fix) lines.push(entry.fix);
    return lines.join('\n\n');
  }

  function renderNav() {
    var tabs = [['chats', 'Chats'], ['playbook', 'Playbook'], ['macros', 'Macros'], ['data', 'Data']];
    $('#nav').innerHTML = tabs.map(function (tab) {
      return '<button data-act="view" data-v="' + tab[0] + '" class="' + (ui.view === tab[0] ? 'on' : '') + '">' + tab[1] + '</button>';
    }).join('');
  }

  function transcriptInner() {
    var chat = ui.transcript;
    if (!chat) return '<p class="muted">Open a WhatsApp Web chat, then press Read chat. The wording stays on screen only. It is not saved.</p>';
    if (!chat.ok) return '<div class="empty">' + esc(chat.reason || 'Could not read the chat.') + '</div>';
    if (!chat.messages.length) return '<p class="muted">This chat has no readable messages yet. If WhatsApp has just updated, refresh the WhatsApp tab and try again.</p>';
    return chat.messages.slice(-12).map(function (message) {
      return '<p class="msg"><b>' + (message.from === 'you' ? 'You' : 'Client') + '</b> ' + esc(message.text) + '</p>';
    }).join('');
  }

  function suggestionInner() {
    if (ui.suggesting) return '<div class="card"><h2>Suggestion</h2><p class="muted">Checking your notes and the Help Centre…</p></div>';
    var parts = [];
    if (ui.suggestError) parts.push('<div class="empty">' + esc(ui.suggestError) + '</div>');
    if (ui.localHits.length) {
      parts.push('<h3>Notes matched</h3>' + ui.localHits.map(function (hit) {
        return '<p class="src">' + esc(hit.entry.product) + ' · ' + esc(hit.entry.symptom) + (hit.entry.verified ? '' : ' · needs verification') + '</p>';
      }).join(''));
    }
    if (ui.help.length) {
      parts.push('<h3>Help Centre</h3>' + ui.help.map(function (article) {
        return '<p class="src"><a href="' + esc(article.url) + '" target="_blank" rel="noopener">' + esc(article.title) + '</a></p>';
      }).join(''));
    }
    if (ui.noRecord) parts.push('<div class="empty">No record covers this. Do not send a guessed Afrihost procedure.</div>');
    if (ui.generalNote) parts.push('<p class="muted">General note, not Afrihost procedure: ' + esc(ui.generalNote) + '</p>');
    ui.drafts.forEach(function (draft, index) {
      parts.push('<div class="draft"><b>' + esc(draft.label || 'Draft') + '</b><p>' + esc(draft.text).replace(/\n/g, '<br>') + '</p>' +
        (draft.sources && draft.sources.length ? '<p class="src">' + esc(draft.sources.join(' · ')) + '</p>' : '') +
        '<button class="btn small" data-act="copydraft" data-i="' + index + '">Copy</button></div>');
    });
    if (ui.needKey) parts.push('<p class="muted">Add a Gemini API key under Data and the sidebar will draft the wording. Until then, copy a template when your notes matched.</p>');
    if (!parts.length) return '';
    return '<div class="card"><h2>Suggestion</h2><p class="muted">Copy it, then paste it into WhatsApp yourself. This sidebar never sends.</p>' + parts.join('') + '</div>';
  }

  function renderChats() {
    var chat = S.chats[S.active];
    var slots = S.chats.map(function (item, index) {
      var marks = score(item);
      return '<button class="slot' + (index === S.active ? ' on' : '') + '" data-act="pick" data-i="' + index + '"><b data-slotlabel="' + index + '">' + esc(item.label) + '</b><small>' + esc(item.product || 'no product yet') + ' · ' + stageName(item.stage) + '</small><span class="t" data-timer="' + index + '"></span><small>QA ' + marks[0] + '/' + marks[1] + '</small></button>';
    }).join('');
    var stageButtons = STAGES.map(function (stage) {
      return '<button class="stage' + (chat.stage === stage[0] ? ' on' : '') + '" data-act="stage" data-s="' + stage[0] + '">' + stage[1] + '</button>';
    }).join('');
    var groups = STAGES.map(function (stage) {
      var items = S.qa.filter(function (item) { return item.stage === stage[0] && (!item.cancelOnly || chat.cancel); });
      return '<div class="group' + (chat.stage === stage[0] ? ' current' : '') + '"><h4>' + stage[1] + '</h4>' + items.map(function (item) {
        return '<label><input type="checkbox" data-act="qa" data-id="' + item.id + '"' + (chat.checks[item.id] ? ' checked' : '') + '> ' + esc(item.text) + '</label>';
      }).join('') + '</div>';
    }).join('');
    var macros = S.macros.filter(function (macro) { return macro.stage === chat.stage; }).map(function (macro) {
      return '<div class="macro"><div class="body"><b>' + esc(macro.title) + '</b><span>' + hl(macro.text) + '</span></div><button class="btn small" data-act="copy" data-id="' + macro.id + '">Copy</button></div>';
    }).join('');
    var marks = score(chat);
    $('#app').innerHTML = '<div class="slots">' + slots + '</div>' +
      '<div class="card"><h2>This WhatsApp chat</h2><div id="transcript" class="transcript">' + transcriptInner() + '</div>' +
      '<div class="row"><button class="btn" data-act="readchat">Read chat</button><button class="btn primary" data-act="suggest">Suggest</button></div></div>' +
      '<div id="drafts">' + suggestionInner() + '</div>' +
      '<div class="card"><div class="row"><input type="text" class="wide" data-f="label" value="' + esc(chat.label) + '" placeholder="Label (for example fibre date)"><select data-f="product">' + opts(PRODUCTS, chat.product, 'Product…') + '</select><label><input type="checkbox" data-f="cancel"' + (chat.cancel ? ' checked' : '') + '> Cancellation mentioned</label></div>' +
      '<div class="row"><button class="btn primary" data-act="wait">Client replied – start timer</button><button class="btn" data-act="stopwait">I replied – stop</button><span class="t big" data-timer="' + S.active + '"></span><button class="btn danger small" data-act="clear">Clear this chat</button></div>' +
      '<div class="stages">' + stageButtons + '</div>' + groups + '<p><b>QA self-check: ' + marks[0] + ' / ' + marks[1] + '</b></p>' +
      '<label class="lbl">Notes (no personal details)</label><textarea data-f="notes" placeholder="Problem in one line, what you checked, what is left">' + esc(chat.notes) + '</textarea></div>' +
      '<div class="card"><h2>Macros for ' + stageName(chat.stage) + '</h2>' + (macros || '<p class="muted">No macros for this stage.</p>') + '</div>' +
      '<div class="card"><h2>Playbook</h2><div class="row"><button class="btn" data-act="pbfor">Open playbook' + (chat.product ? ' for ' + esc(chat.product) : '') + '</button></div></div>';
    updateTimers();
  }

  function matches(entry, query, product) {
    if (product && entry.product !== product) return false;
    if (!query) return true;
    var hay = (entry.product + ' ' + entry.symptom + ' ' + (entry.probe || []).join(' ') + ' ' + (entry.checks || []).join(' ') + ' ' + entry.fix + ' ' + entry.escalate + ' ' + entry.source).toLowerCase();
    return query.toLowerCase().split(/\s+/).filter(Boolean).every(function (word) { return hay.indexOf(word) !== -1; });
  }
  function li(items) { return (items || []).map(function (item) { return '<li>' + esc(item) + '</li>'; }).join(''); }

  function renderPlaybook() {
    var editing = ui.editing ? S.playbook.filter(function (entry) { return entry.id === ui.editing; })[0] : null;
    var formSource = editing || { product: '', symptom: '', probe: [], checks: [], fix: '', escalate: '', source: '', date: today(), verified: false };
    var form = '';
    if (ui.showForm) {
      form = '<div class="card"><h2>' + (editing ? 'Edit entry' : 'New entry') + '</h2>' +
        '<div class="row"><select id="f_product">' + opts(PRODUCTS, formSource.product) + '</select><input type="text" class="wide" id="f_symptom" placeholder="Symptom" value="' + esc(formSource.symptom) + '"></div>' +
        '<label class="lbl">Questions to ask (one per line)</label><textarea id="f_probe">' + esc((formSource.probe || []).join('\n')) + '</textarea>' +
        '<label class="lbl">Checks, in order (one per line)</label><textarea id="f_checks">' + esc((formSource.checks || []).join('\n')) + '</textarea>' +
        '<label class="lbl">Fix</label><textarea id="f_fix">' + esc(formSource.fix) + '</textarea>' +
        '<label class="lbl">Escalate when / to whom</label><textarea id="f_escalate">' + esc(formSource.escalate) + '</textarea>' +
        '<div class="row"><input type="text" class="wide" id="f_source" placeholder="Source" value="' + esc(formSource.source) + '"><input type="text" id="f_date" value="' + esc(formSource.date) + '" size="11"><label><input type="checkbox" id="f_verified"' + (formSource.verified ? ' checked' : '') + '> Verified</label></div>' +
        '<div class="row"><button class="btn primary" data-act="pbsave">Save entry</button><button class="btn" data-act="pbcancel">Cancel</button></div></div>';
    }
    $('#app').innerHTML = '<div class="card"><div class="row"><input type="text" class="wide" id="pbq" data-f="pbq" placeholder="Search the playbook" value="' + esc(ui.q) + '"><select data-f="pbf">' + opts(PRODUCTS, ui.pf, 'All products') + '</select><button class="btn primary" data-act="pbnew">New entry</button></div></div>' + form + '<div id="pbList"></div>';
    renderPbList();
  }
  function renderPbList() {
    var list = S.playbook.filter(function (entry) { return matches(entry, ui.q, ui.pf); });
    var html = '';
    if (!list.length) {
      html = '<div class="empty">No record found. Treat this as a new problem and use your own judgement. If it works, add it here afterwards.</div>';
    } else {
      html = list.map(function (entry) {
        var open = ui.open === entry.id;
        return '<div class="card entry"><h3 data-act="toggle" data-id="' + entry.id + '">' + esc(entry.symptom) + '</h3>' +
          '<span class="badge">' + esc(entry.product) + '</span><span class="badge ' + (entry.verified ? 'ok' : 'warn') + '">' + (entry.verified ? 'verified' : 'needs verification') + '</span><span class="badge">' + esc(entry.date) + '</span>' +
          (open ? '<div class="detail"><h5>Ask</h5><ul>' + li(entry.probe) + '</ul><h5>Check, in order</h5><ol>' + li(entry.checks) + '</ol><h5>Fix</h5><p>' + esc(entry.fix) + '</p><h5>Escalate</h5><p>' + esc(entry.escalate) + '</p><h5>Source</h5><p>' + esc(entry.source) + '</p>' +
            '<div class="row"><button class="btn small" data-act="pbedit" data-id="' + entry.id + '">Edit</button><button class="btn small" data-act="pbver" data-id="' + entry.id + '">' + (entry.verified ? 'Mark unverified' : 'Mark verified') + '</button><button class="btn small danger" data-act="pbdel" data-id="' + entry.id + '">Delete</button></div></div>' : '') +
          '</div>';
      }).join('');
    }
    var listNode = $('#pbList');
    if (listNode) listNode.innerHTML = html;
  }

  function renderMacros() {
    var list = S.macros.filter(function (macro) { return !ui.mf || macro.stage === ui.mf; });
    var form = '';
    if (ui.showMForm) {
      form = '<div class="card"><h2>New macro</h2><div class="row"><select id="mf_stage">' + STAGES.map(function (stage) {
        return '<option value="' + stage[0] + '">' + stage[1] + '</option>';
      }).join('') + '</select><input type="text" class="wide" id="mf_title" placeholder="Title"></div><textarea id="mf_text" placeholder="Text. Use [brackets] for parts to fill in."></textarea><div class="row"><button class="btn primary" data-act="msave">Save macro</button><button class="btn" data-act="mcancel">Cancel</button></div></div>';
    }
    $('#app').innerHTML = '<div class="card"><div class="row"><select data-f="mf"><option value="">All stages</option>' + STAGES.map(function (stage) {
      return '<option value="' + stage[0] + '"' + (ui.mf === stage[0] ? ' selected' : '') + '>' + stage[1] + '</option>';
    }).join('') + '</select><button class="btn primary" data-act="mnew">New macro</button></div><p class="muted">These are drafts. Replace the wording with your team’s approved tone.</p></div>' + form +
      '<div class="card">' + (list.map(function (macro) {
        return '<div class="macro"><div class="body"><b>' + esc(macro.title) + ' <span class="badge">' + stageName(macro.stage) + '</span></b><span>' + hl(macro.text) + '</span></div><button class="btn small" data-act="copy" data-id="' + macro.id + '">Copy</button><button class="btn small danger" data-act="mdel" data-id="' + macro.id + '">Delete</button></div>';
      }).join('') || '<p class="muted">No macros here yet.</p>') + '</div>';
  }

  function renderData() {
    $('#app').innerHTML = '<div class="card"><h2>Gemini API key</h2><p class="muted">Used only to draft a reply. The key stays in Firefox on this computer. Chat text is sent to Google with phone numbers and email addresses removed. Paste a key only if you are allowed to.</p><div class="row"><input type="password" class="wide" id="apiKey" placeholder="Gemini API key" value="' + esc(ui.apiKey) + '"><button class="btn primary" data-act="savekey">Save key</button></div></div>' +
      '<div class="card"><h2>Open it beside WhatsApp</h2><p>In Firefox, open about:debugging, choose This Firefox, then Load Temporary Add-on and pick this extension’s manifest.json. Open web.whatsapp.com and press the extension button, or Ctrl+Alt+H.</p><p class="muted">Reload the temporary add-on after Firefox restarts. A temporary add-on is removed when Firefox closes.</p></div>' +
      '<div class="card"><h2>Timer warning</h2><div class="row"><label>Warn when a client has waited more than <input type="number" min="1" max="60" data-f="warnMin" value="' + S.warnMin + '" style="width:70px"> minutes</label></div></div>' +
      '<div class="card"><h2>Backup</h2><p class="muted">Playbook, macros, and chat slots are saved in this extension. The WhatsApp transcript and the API key are not included in a backup.</p><div class="row"><button class="btn primary" data-act="export">Export backup (.json)</button><input type="file" id="imp" accept=".json"><button class="btn danger" data-act="reset">Reset to defaults</button></div></div>' +
      '<div class="card"><h2>Rules for this tool</h2><ul><li>Never type client names, numbers, emails, IDs or account details into the notes.</li><li>It suggests and reminds. You decide, and you send the messages yourself.</li><li>Every playbook entry should have a source and a date. If nothing matches, the answer is “no record”.</li></ul></div>';
  }

  function render() {
    renderNav();
    if (ui.view === 'chats') renderChats();
    else if (ui.view === 'playbook') renderPlaybook();
    else if (ui.view === 'macros') renderMacros();
    else renderData();
  }

  function updateTimers() {
    var nodes = document.querySelectorAll('[data-timer]');
    for (var i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var chat = S.chats[+node.getAttribute('data-timer')];
      if (!chat || !chat.waitingSince) {
        node.textContent = '';
        node.className = node.className.replace(' warn', '');
        continue;
      }
      var seconds = Math.floor((Date.now() - chat.waitingSince) / 1000);
      var minutes = Math.floor(seconds / 60);
      var remain = seconds % 60;
      node.textContent = '⏱ ' + (minutes < 10 ? '0' : '') + minutes + ':' + (remain < 10 ? '0' : '') + remain;
      var warn = seconds >= S.warnMin * 60;
      node.className = node.className.replace(' warn', '') + (warn ? ' warn' : '');
    }
  }
  setInterval(updateTimers, 1000);

  function applyTranscript(chat, infer) {
    ui.transcript = chat;
    var current = S.chats[S.active];
    var changed = false;
    if (infer && chat && chat.ok && current && !current.product) {
      var guessed = guessProduct(chat);
      if (guessed) {
        current.product = guessed;
        changed = true;
      }
    }
    if (infer && chat && chat.ok && current && !current.cancel) {
      var blob = (chat.messages || []).map(function (message) { return message.text; }).join(' ');
      if (/\bcancel/i.test(blob)) {
        current.cancel = true;
        changed = true;
        toast('Cancellation mentioned. The retention item is on.');
      }
    }
    if (changed) save();
    if (ui.view !== 'chats') return;
    if (changed) {
      render();
      return;
    }
    var box = document.getElementById('transcript');
    if (box) box.innerHTML = transcriptInner();
  }

  async function readChat() {
    var tabs = await browserApi.tabs.query({ url: 'https://web.whatsapp.com/*' });
    if (!tabs.length) {
      applyTranscript({ ok: false, reason: 'Open web.whatsapp.com in this Firefox window first.' });
      return;
    }
    var tab = tabs.filter(function (item) { return item.active; })[0] || tabs[0];
    try {
      var chat = await browserApi.tabs.sendMessage(tab.id, { type: 'read-chat' });
      applyTranscript(chat || { ok: false, reason: 'WhatsApp did not answer. Refresh the WhatsApp tab.' }, true);
    } catch (error) {
      applyTranscript({ ok: false, reason: 'Refresh the WhatsApp tab so the reader can attach, then press Read chat again.' });
    }
  }

  async function runSuggest() {
    var chat = S.chats[S.active];
    var text = chatText();
    if (!text && !(chat.notes || '').trim()) {
      toast('Read the chat or add a note first');
      return;
    }
    ui.suggesting = true;
    ui.suggestError = '';
    ui.drafts = [];
    ui.help = [];
    ui.noRecord = false;
    ui.generalNote = '';
    ui.needKey = false;
    var hits = Afrihelp.searchEntries(S.playbook, text + ' ' + (chat.notes || ''), chat.product);
    ui.localHits = hits.filter(function (hit) { return hit.score >= 2; }).slice(0, 4);
    if (ui.view === 'chats') {
      var slot = document.getElementById('drafts');
      if (slot) slot.innerHTML = suggestionInner();
    }
    var qa = S.qa.filter(function (item) {
      return item.stage === chat.stage && (!item.cancelOnly || chat.cancel);
    }).map(function (item) { return item.text; });
    var response;
    try {
      response = await browserApi.runtime.sendMessage({
        type: 'suggest',
        chat: text,
        notes: chat.notes || '',
        product: chat.product,
        stage: chat.stage,
        cancel: !!chat.cancel,
        qa: qa,
        notesHits: hits.slice(0, 4).map(function (hit) {
          return {
            symptom: hit.entry.symptom,
            product: hit.entry.product,
            probe: hit.entry.probe,
            checks: hit.entry.checks,
            fix: hit.entry.fix,
            escalate: hit.entry.escalate,
            source: hit.entry.source,
            verified: hit.entry.verified,
            score: hit.score
          };
        })
      });
    } catch (error) {
      response = { ok: false, error: 'The suggestion service did not answer. Reload the extension.' };
    }
    ui.suggesting = false;
    response = response || { ok: false, error: 'No response from the suggestion service.' };
    ui.help = response.help || [];
    ui.needKey = !!response.needKey;
    ui.suggestError = response.ok === false ? (response.error || 'Suggestion failed.') : (response.helpError || '');
    if (response.ok && !response.needKey) {
      ui.noRecord = !!response.noRecord;
      ui.generalNote = response.generalNote || '';
      ui.drafts = response.drafts || [];
    } else if (ui.localHits.length) {
      ui.drafts = [{
        label: 'Template from your notes',
        text: templateFrom(ui.localHits[0].entry, chat),
        sources: [ui.localHits[0].entry.source + ' — ' + ui.localHits[0].entry.symptom]
      }];
      ui.noRecord = false;
    } else {
      ui.noRecord = true;
      ui.drafts = [];
    }
    if (ui.view === 'chats') {
      var target = document.getElementById('drafts');
      if (target) target.innerHTML = suggestionInner();
      else render();
    }
  }

  document.addEventListener('click', function (event) {
    var el = event.target.closest('[data-act]');
    if (!el) return;
    var action = el.getAttribute('data-act');
    var id = el.getAttribute('data-id');
    var chat = S.chats[S.active];
    if (action === 'view') { ui.view = el.getAttribute('data-v'); render(); }
    else if (action === 'pick') { S.active = +el.getAttribute('data-i'); save(); render(); }
    else if (action === 'stage') { chat.stage = el.getAttribute('data-s'); save(); render(); }
    else if (action === 'wait') { chat.waitingSince = Date.now(); save(); render(); }
    else if (action === 'stopwait') { chat.waitingSince = null; save(); render(); }
    else if (action === 'clear') {
      if (confirm('Clear this chat?')) {
        S.chats[S.active] = freshChat(S.active);
        ui.transcript = null;
        ui.drafts = [];
        ui.help = [];
        ui.localHits = [];
        ui.noRecord = false;
        save();
        render();
      }
    } else if (action === 'copy') {
      var macro = S.macros.filter(function (item) { return item.id === id; })[0];
      if (macro) copy(macro.text);
    } else if (action === 'copydraft') {
      var draft = ui.drafts[+el.getAttribute('data-i')];
      if (draft) copy(draft.text);
    } else if (action === 'readchat') { readChat(); }
    else if (action === 'suggest') { runSuggest(); }
    else if (action === 'pbfor') { ui.view = 'playbook'; ui.pf = chat.product || ''; ui.q = ''; render(); }
    else if (action === 'toggle') { ui.open = ui.open === id ? null : id; renderPbList(); }
    else if (action === 'pbnew') { ui.editing = null; ui.showForm = true; renderPlaybook(); }
    else if (action === 'pbedit') { ui.editing = id; ui.showForm = true; renderPlaybook(); window.scrollTo(0, 0); }
    else if (action === 'pbcancel') { ui.showForm = false; ui.editing = null; renderPlaybook(); }
    else if (action === 'pbver') {
      S.playbook.forEach(function (entry) { if (entry.id === id) entry.verified = !entry.verified; });
      save();
      renderPbList();
    } else if (action === 'pbdel') {
      if (confirm('Delete this entry?')) {
        S.playbook = S.playbook.filter(function (entry) { return entry.id !== id; });
        save();
        renderPbList();
      }
    } else if (action === 'pbsave') {
      var lines = function (value) { return value.split('\n').map(function (line) { return line.trim(); }).filter(Boolean); };
      var entry = {
        id: ui.editing || uid(),
        product: $('#f_product').value,
        symptom: $('#f_symptom').value.trim(),
        probe: lines($('#f_probe').value),
        checks: lines($('#f_checks').value),
        fix: $('#f_fix').value.trim(),
        escalate: $('#f_escalate').value.trim(),
        source: $('#f_source').value.trim(),
        date: $('#f_date').value.trim() || today(),
        verified: $('#f_verified').checked
      };
      if (!entry.symptom) { toast('Add a symptom first'); return; }
      if (ui.editing) S.playbook = S.playbook.map(function (item) { return item.id === ui.editing ? entry : item; });
      else S.playbook.unshift(entry);
      ui.showForm = false;
      ui.editing = null;
      ui.open = entry.id;
      save();
      renderPlaybook();
    } else if (action === 'mnew') { ui.showMForm = true; renderMacros(); }
    else if (action === 'mcancel') { ui.showMForm = false; renderMacros(); }
    else if (action === 'msave') {
      var title = $('#mf_title').value.trim();
      var text = $('#mf_text').value.trim();
      if (!title || !text) { toast('Add a title and text'); return; }
      S.macros.push({ id: uid(), stage: $('#mf_stage').value, title: title, text: text });
      ui.showMForm = false;
      save();
      renderMacros();
    } else if (action === 'mdel') {
      if (confirm('Delete this macro?')) {
        S.macros = S.macros.filter(function (item) { return item.id !== id; });
        save();
        renderMacros();
      }
    } else if (action === 'export') {
      var blob = new Blob([JSON.stringify(S, null, 2)], { type: 'application/json' });
      var link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = 'chat-helper-backup-' + today() + '.json';
      document.body.appendChild(link);
      link.click();
      link.remove();
    } else if (action === 'reset') {
      if (confirm('Reset playbook, macros, and chat slots to the starter content?')) {
        var pack = Afrihelp.PACK;
        S = defaults();
        Afrihelp.PACK = pack;
        save();
        render();
      }
    } else if (action === 'savekey') {
      ui.apiKey = $('#apiKey').value.trim();
      browserApi.storage.local.set({ geminiApiKey: ui.apiKey });
      toast(ui.apiKey ? 'API key saved in this browser' : 'API key removed');
    }
  });

  document.addEventListener('change', function (event) {
    var target = event.target;
    var chat = S.chats[S.active];
    if (target.id === 'imp' && target.files && target.files[0]) {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var imported = JSON.parse(reader.result);
          if (imported && imported.chats && imported.playbook && imported.macros && imported.qa) {
            S = imported;
            save();
            render();
            toast('Imported');
          } else toast('That file is not a Chat Helper backup');
        } catch (error) { toast('Could not read that file'); }
      };
      reader.readAsText(target.files[0]);
      return;
    }
    var action = target.getAttribute('data-act');
    var field = target.getAttribute('data-f');
    if (action === 'qa') { chat.checks[target.getAttribute('data-id')] = target.checked; save(); render(); }
    else if (field === 'product') { chat.product = target.value; save(); render(); }
    else if (field === 'cancel') { chat.cancel = target.checked; save(); render(); }
    else if (field === 'pbf') { ui.pf = target.value; renderPbList(); }
    else if (field === 'mf') { ui.mf = target.value; renderMacros(); }
  });

  document.addEventListener('input', function (event) {
    var target = event.target;
    var field = target.getAttribute('data-f');
    var chat = S.chats[S.active];
    if (!field) return;
    if (field === 'label') {
      chat.label = target.value;
      save();
      var slot = document.querySelector('[data-slotlabel="' + S.active + '"]');
      if (slot) slot.textContent = chat.label;
    } else if (field === 'notes') { chat.notes = target.value; save(); }
    else if (field === 'pbq') { ui.q = target.value; renderPbList(); }
    else if (field === 'warnMin') {
      var minutes = parseInt(target.value, 10);
      if (minutes > 0) { S.warnMin = minutes; save(); }
    }
  });

  browserApi.runtime.onMessage.addListener(function (message) {
    if (!message || message.type !== 'chat-updated' || !S) return undefined;
    applyTranscript(message.chat);
    return undefined;
  });

  async function boot() {
    var response = await fetch(browserApi.runtime.getURL('knowledge/pack.json'));
    var pack = await response.json();
    Afrihelp.PACK = pack.entries || [];
    var stored = await browserApi.storage.local.get(['chatHelper', 'geminiApiKey']);
    ui.apiKey = stored.geminiApiKey || '';
    if (stored.chatHelper && stored.chatHelper.chats && stored.chatHelper.playbook && stored.chatHelper.macros && stored.chatHelper.qa) {
      S = stored.chatHelper;
    } else {
      S = defaults();
      save();
    }
    render();
  }

  boot().catch(function (error) {
    $('#app').textContent = error && error.message ? error.message : 'Chat Helper could not start.';
  });
})();
