(function () {
  'use strict';
  var SCORECARD_KEEP_ALIVE = '2m';
  var DEFAULT_SETTINGS = { model: 'llama3.2', scorecardModel: '', scorecardPolarity: 'double', theme: '', num_ctx: 4096, temperature: 0.3, keep_alive: '30m', num_predict: 140, num_thread: '', includeMojoNotes: true, simpleView: true, moreToolsOpen: false };
  var settings = { model: DEFAULT_SETTINGS.model, scorecardModel: '', scorecardPolarity: 'double', theme: '', num_ctx: DEFAULT_SETTINGS.num_ctx, temperature: DEFAULT_SETTINGS.temperature, keep_alive: DEFAULT_SETTINGS.keep_alive, num_predict: DEFAULT_SETTINGS.num_predict, num_thread: '', includeMojoNotes: true, simpleView: true, moreToolsOpen: false };
  var sessionSalt = '';
  var mojoLinks = {};
  var mojoSnapshot = {};
  var mojoLinkNote = '';
  var procedurePins = {};
  var lastMojoClientKey = '';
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
    { id: 'q14', stage: 'troubleshooting', text: 'If the client just signed up, verify payment details', signupOnly: true },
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
    { id: 'm4', stage: 'opening', title: 'Please hold', text: 'Please bear with me for a moment while I check this.' },
    { id: 'm5', stage: 'opening', title: 'Check-in', text: 'Thank you for your patience. I’m still busy checking [what], and I’ll update you as soon as I have an answer.' },
    { id: 'm17', stage: 'opening', title: 'Are you still there?', text: 'Are you still there?' },
    { id: 'm18', stage: 'opening', title: 'Thank you for your patience, still checking', text: 'Thank you for your patience, still checking.' },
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
    transcript: null, suggesting: false, suggestStatus: '', drafts: [], help: [], localHits: [], noRecord: false,
    previewSources: null, writingSince: null, firstTokenSeconds: null, lowConfidence: false,
    modelNote: '', suggestError: '', mojoSummary: '', connection: null, debug: null,
    assessing: false, assessStatus: '', assessError: '', assessResult: null, assessAgentCount: 0,
    replyIntent: null, intentNote: '', stageRelock: { stage: '', replyAgainCount: 0, hint: false },
    pendingReplyAgain: false
  };
  var QUICK_MACROS = [
    { id: 'hold', label: 'Please hold', text: 'Please bear with me for a moment while I check this.' },
    { id: 'still', label: 'Are you still there?', text: 'Are you still there?' },
    { id: 'patience', label: 'Thank you for your patience, still checking', text: 'Thank you for your patience, still checking.' }
  ];
  var STAGE_LABELS = {
    greeting: 'Greeting', opening: 'Opening', 'no-id': 'No ID', 'id-received': 'ID received',
    takeover: 'Takeover', verified: 'Verified', solving: 'Solving', closing: 'Closing', signoff: 'Sign off'
  };
  var S;
  var contexts = [];
  var suggestToken = 0;
  var suggestTimers = {};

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
    return {
      label: 'Chat ' + (index + 1), product: '', checks: {}, assessOverrides: {}, cancel: false, signup: false,
      status: '', instruction: '', verified: false, closing: false, closingAtClientCount: null,
      intentOverride: null, waitingSince: null
    };
  }
  function migrateChat(chat, index) {
    var next = freshChat(index);
    if (!chat) return next;
    next.label = chat.label || next.label;
    next.product = chat.product || '';
    next.checks = chat.checks || {};
    next.assessOverrides = chat.assessOverrides || {};
    next.cancel = !!chat.cancel;
    next.signup = !!chat.signup;
    next.status = chat.status == null ? (chat.notes || '') : chat.status;
    next.instruction = chat.instruction || '';
    next.verified = !!chat.verified;
    next.closing = chat.closing === 'signoff' ? 'signoff' : ((chat.closing || chat.stage === 'closing') ? 'ask' : false);
    next.closingAtClientCount = chat.closingAtClientCount == null ? null : chat.closingAtClientCount;
    next.intentOverride = Afrihelp.normaliseIntentOverride ? Afrihelp.normaliseIntentOverride(chat.intentOverride) : null;
    next.waitingSince = chat.waitingSince || null;
    return next;
  }

  function setClosing(chat, mode) {
    if (!chat) return;
    chat.closing = mode || false;
    if (mode === 'ask' || mode === 'signoff') {
      chat.closingAtClientCount = Afrihelp.clientMessageCount((ui.transcript && ui.transcript.messages) || []);
    } else {
      chat.closingAtClientCount = null;
    }
  }

  function clearClosing(chat) {
    if (!chat) return;
    chat.closing = false;
    chat.closingAtClientCount = null;
  }

  function setIntentOverride(chat, intent) {
    if (!chat) return;
    chat.intentOverride = {
      atClientCount: Afrihelp.clientMessageCount((ui.transcript && ui.transcript.messages) || []),
      intent: intent
    };
  }

  function clearIntentOverride(chat) {
    if (!chat) return;
    chat.intentOverride = null;
  }

  function resetChatBoundary(chat) {
    if (!chat) return;
    chat.verified = false;
    clearClosing(chat);
    clearIntentOverride(chat);
    chat.status = '';
    chat.instruction = '';
    chat.product = '';
    chat.checks = {};
    chat.assessOverrides = {};
    clearProcedure(activeChatId());
    chat.cancel = false;
    chat.signup = false;
    chat.waitingSince = null;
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
      macros: clone(MC)
    };
  }

  function ensureSessionSalt() {
    if (sessionSalt) return sessionSalt;
    var bytes = new Uint8Array(16);
    if (crypto && crypto.getRandomValues) crypto.getRandomValues(bytes);
    else for (var i = 0; i < bytes.length; i++) bytes[i] = Math.floor(Math.random() * 256);
    sessionSalt = Array.prototype.map.call(bytes, function (b) {
      var h = b.toString(16);
      return h.length === 1 ? '0' + h : h;
    }).join('');
    return sessionSalt;
  }

  function clearMojoState() {
    mojoLinks = {};
    mojoSnapshot = {};
    mojoLinkNote = '';
    lastMojoClientKey = '';
    ui.mojoSummary = '';
  }

  function activeChatId() {
    return (ui.transcript && ui.transcript.chatId) || (contexts[S.active] && contexts[S.active].chatId) || '';
  }

  function linkedForActive() {
    var chatId = activeChatId();
    return chatId ? mojoLinks[chatId] || null : null;
  }

  function save() {
    chrome.storage.local.set({ chatHelper: S });
  }

  function normaliseSettings(raw) {
    raw = raw || {};
    var model = String(raw.model || '').trim() || DEFAULT_SETTINGS.model;
    var scorecardModel = String(raw.scorecardModel || '').trim();
    var scorecardPolarity = raw.scorecardPolarity === 'single' ? 'single' : 'double';
    var theme = raw.theme === 'dark' || raw.theme === 'light' ? raw.theme : '';
    var numCtx = parseInt(raw.num_ctx, 10);
    if (!isFinite(numCtx)) numCtx = DEFAULT_SETTINGS.num_ctx;
    if (numCtx < 512) numCtx = 512;
    if (numCtx > 32768) numCtx = 32768;
    var temperature = raw.temperature === '' || raw.temperature == null ? DEFAULT_SETTINGS.temperature : Number(raw.temperature);
    if (!isFinite(temperature)) temperature = DEFAULT_SETTINGS.temperature;
    if (temperature < 0) temperature = 0;
    if (temperature > 2) temperature = 2;
    var keepAlive = String(raw.keep_alive || '').trim() || DEFAULT_SETTINGS.keep_alive;
    var numPredict = raw.num_predict === '' || raw.num_predict == null ? DEFAULT_SETTINGS.num_predict : parseInt(raw.num_predict, 10);
    if (!isFinite(numPredict) || numPredict <= 0) numPredict = DEFAULT_SETTINGS.num_predict;
    if (numPredict > 2048) numPredict = 2048;
    var numThread = raw.num_thread === '' || raw.num_thread == null ? '' : parseInt(raw.num_thread, 10);
    if (numThread !== '' && (!isFinite(numThread) || numThread <= 0)) numThread = '';
    if (numThread !== '' && numThread > 64) numThread = 64;
    var includeMojoNotes = raw.includeMojoNotes !== false && raw.includeMojoNotes !== 'false' && raw.includeMojoNotes !== 0;
    var simpleView = raw.simpleView !== false && raw.simpleView !== 'false' && raw.simpleView !== 0;
    var moreToolsOpen = raw.moreToolsOpen === true || raw.moreToolsOpen === 'true' || raw.moreToolsOpen === 1;
    return {
      model: model,
      scorecardModel: scorecardModel,
      scorecardPolarity: scorecardPolarity,
      theme: theme,
      num_ctx: numCtx,
      temperature: temperature,
      keep_alive: keepAlive,
      num_predict: numPredict,
      num_thread: numThread,
      includeMojoNotes: includeMojoNotes,
      simpleView: simpleView,
      moreToolsOpen: moreToolsOpen
    };
  }

  function readSettingsForm() {
    var modelField = document.getElementById('ollamaModel');
    var scorecardField = document.getElementById('scorecardModel');
    var polarityField = document.getElementById('scorecardPolarity');
    var ctxField = document.getElementById('ollamaCtx');
    var tempField = document.getElementById('ollamaTemp');
    var keepField = document.getElementById('ollamaKeep');
    var predictField = document.getElementById('ollamaPredict');
    var threadField = document.getElementById('ollamaThread');
    var notesField = document.getElementById('includeMojoNotes');
    var simpleField = document.getElementById('simpleView');
    return normaliseSettings({
      model: modelField ? modelField.value : settings.model,
      scorecardModel: scorecardField ? scorecardField.value : settings.scorecardModel,
      scorecardPolarity: polarityField ? polarityField.value : settings.scorecardPolarity,
      theme: settings.theme,
      num_ctx: ctxField ? ctxField.value : settings.num_ctx,
      temperature: tempField ? tempField.value : settings.temperature,
      keep_alive: keepField ? keepField.value : settings.keep_alive,
      num_predict: predictField ? predictField.value : settings.num_predict,
      num_thread: threadField ? threadField.value : settings.num_thread,
      includeMojoNotes: notesField ? !!notesField.checked : !!settings.includeMojoNotes,
      simpleView: simpleField ? !!simpleField.checked : settings.simpleView !== false,
      moreToolsOpen: settings.moreToolsOpen
    });
  }

  function persistSettings() {
    chrome.storage.local.set({ afrihelpSettings: settings });
    chrome.storage.local.remove('ollamaModel');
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
    var items = scorecardItemList(chat);
    var done = items.filter(function (item) {
      var current = effectiveAssessItem(chat, item.id);
      if (item.judge === 'manual') return !!(chat.assessOverrides && chat.assessOverrides[item.id]);
      if (item.judge === 'code') return !!(current && current.verdict === 'met');
      return !!(chat.assessOverrides && chat.assessOverrides[item.id] === true);
    }).length;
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
      var who = 'Client';
      if (message.from === 'you') who = 'Agent';
      else if (message.from === 'bot') who = 'Afrihost AI';
      return who + ': ' + message.text;
    }).join('\n');
  }

  function botBaselineKey(chatId) {
    return 'botBaseline:' + String(chatId || '');
  }

  async function readBaselineStore() {
    var data = await chrome.storage.local.get(Afrihelp.BASELINE_STORE_KEY);
    var store = Afrihelp.pruneBaselines(data[Afrihelp.BASELINE_STORE_KEY] || {}, Date.now());
    return store;
  }

  async function writeBaselineStore(store) {
    var payload = {};
    payload[Afrihelp.BASELINE_STORE_KEY] = Afrihelp.pruneBaselines(store, Date.now());
    await chrome.storage.local.set(payload);
  }

  async function withBotBaseline(chat) {
    if (!chat || !chat.ok) return chat;
    if (chat.reader !== 'afrihost-dashboard') {
      chat.botBaseline = chat.botBaseline || 0;
      chat.baselinePending = false;
      return chat;
    }
    var reader = Afrihelp.readers && Afrihelp.readers.afrihostDashboard;
    if (!reader || !reader.applyBotBaseline) return chat;
    var chatId = String(chat.chatId || '');
    var outgoing = reader.countOutgoing(chat.messages);
    if (!chatId) {
      var unnamed = Afrihelp.baselineDecision({ outgoingCount: outgoing, screening: chat.screening });
      if (unnamed.pending) {
        chat.baselinePending = true;
        chat.botBaseline = null;
        chat.baselinePreselect = unnamed.preselect;
        return chat;
      }
      reader.applyBotBaseline(chat, 0);
      chat.baselinePending = false;
      return chat;
    }
    var store = await readBaselineStore();
    var stored = Afrihelp.storedBaseline(store, chatId, Date.now());
    if (!stored) {
      var legacy = await chrome.storage.session.get(botBaselineKey(chatId));
      if (Object.prototype.hasOwnProperty.call(legacy, botBaselineKey(chatId))) {
        stored = { n: Number(legacy[botBaselineKey(chatId)]) || 0, seenAt: Date.now() };
      }
    }
    var decision = Afrihelp.baselineDecision({
      stored: stored,
      outgoingCount: outgoing,
      screening: chat.screening
    });
    if (decision.pending) {
      chat.baselinePending = true;
      chat.botBaseline = null;
      chat.baselinePreselect = decision.preselect;
      ui.baselinePick = ui.baselinePickChat === chatId ? ui.baselinePick : false;
      return chat;
    }
    store = Afrihelp.touchBaseline(store, chatId, decision.baseline, Date.now());
    await writeBaselineStore(store);
    reader.applyBotBaseline(chat, decision.baseline);
    chat.baselinePending = false;
    chat.baselinePreselect = '';
    return chat;
  }

  async function setBotBaseline(baseline) {
    var chat = ui.transcript;
    if (!chat || !chat.ok || chat.reader !== 'afrihost-dashboard') return;
    var reader = Afrihelp.readers && Afrihelp.readers.afrihostDashboard;
    if (!reader) return;
    baseline = Math.max(0, Number(baseline) || 0);
    var chatId = String(chat.chatId || '');
    if (chatId) {
      var store = await readBaselineStore();
      store = Afrihelp.touchBaseline(store, chatId, baseline, Date.now());
      await writeBaselineStore(store);
    }
    reader.applyBotBaseline(chat, baseline);
    chat.baselinePending = false;
    chat.baselinePreselect = '';
    ui.baselinePick = false;
    ui.transcript = chat;
    saveContext();
    render();
    if (chat.ok) runSuggest();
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

  function systemTheme() {
    try {
      if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch (error) {}
    return 'light';
  }

  function activeTheme() {
    return settings.theme === 'dark' || settings.theme === 'light' ? settings.theme : systemTheme();
  }

  function applyTheme() {
    var theme = activeTheme();
    document.documentElement.setAttribute('data-theme', theme);
    var button = document.getElementById('themeToggle');
    if (button) button.textContent = theme === 'dark' ? 'Light theme' : 'Dark theme';
  }

  function renderNav() {
    var tabs = [['chats', 'Chats'], ['macros', 'Macros'], ['data', 'Data']];
    $('#nav').innerHTML = tabs.map(function (tab) {
      return '<button data-act="view" data-v="' + tab[0] + '" class="' + (ui.view === tab[0] ? 'on' : '') + '">' + tab[1] + '</button>';
    }).join('');
  }

  function transcriptInner() {
    var chat = ui.transcript;
    if (!chat) return '<p class="muted">Open a WhatsApp chat. A new client message drafts a reply here. It stays in this sidebar until you clear the slot.</p>';
    if (!chat.ok) return '<div class="empty">' + esc(chat.reason || 'Could not read the chat.') + '</div>';
    if (!chat.messages.length) return '<p class="muted">This chat has no readable messages yet. If WhatsApp has just updated, refresh the WhatsApp tab and try again.</p>';
    return chat.messages.map(function (message) {
      var item = Afrihelp.annotateMessage(message);
      if (!item) return '';
      var who = 'Client';
      if (item.system) who = 'System';
      else if (item.from === 'you') who = 'You';
      else if (item.from === 'bot') who = 'Afrihost AI';
      var time = item.time ? ' <span class="muted">' + esc(item.time) + '</span>' : '';
      return '<p class="msg"><b>' + who + '</b>' + time + ' ' + esc(Afrihelp.redact(item.text)) + '</p>';
    }).join('');
  }

  function lateJoinHtml() {
    var chat = ui.transcript;
    if (!chat || !chat.ok || !chat.baselinePending) return '';
    var reader = Afrihelp.readers && Afrihelp.readers.afrihostDashboard;
    var outgoing = reader ? reader.countOutgoing(chat.messages) : 0;
    var suggested = chat.baselinePreselect === 'all-ai' ? ' suggested' : '';
    var html = '<div class="card late-join" id="lateJoin"><p><b>I joined late. How many of the messages so far were yours?</b></p>' +
      '<div class="row">' +
      '<button type="button" class="btn" data-act="late-mine">All of them are mine</button>' +
      '<button type="button" class="btn' + suggested + '" data-act="late-ai">None are mine, the AI wrote them</button>' +
      '<button type="button" class="btn" data-act="late-pick">I\'ll pick</button>' +
      '</div>' +
      '<p class="muted">Until you answer, outgoing messages are labelled Agent, and the scorecard stays off.</p>';
    if (ui.baselinePick) {
      html += '<p class="muted">Mark where the AI intake ends.</p><div class="row">' +
        '<button type="button" class="btn small" data-act="bot-mine">These are mine</button> ' +
        '<button type="button" class="btn small" data-act="bot-all-ai">Mark all so far as AI intake</button></div>';
      var seen = 0;
      (chat.messages || []).forEach(function (message) {
        if (!message || (message.from !== 'you' && message.from !== 'bot' && message.from !== 'agent')) return;
        seen += 1;
        html += '<p class="muted">Outgoing ' + seen + ': ' + esc(Afrihelp.redact(String(message.text || '').slice(0, 80))) +
          ' <button type="button" class="btn small" data-act="late-mark" data-n="' + seen + '">AI intake ends here</button></p>';
      });
      if (!outgoing) html += '<p class="muted">No outgoing messages to mark.</p>';
    }
    return html + '</div>';
  }

  function procedureHtml() {
    var pin = ui.procedure;
    if (!pin || !pin.pinned) return '';
    var placeText = pin.stepKnown
      ? ('part ' + esc(String(pin.part || 1)) + ', step ' + esc(String(pin.step || 1)) + ' of ' + esc(String(pin.partTotal || pin.total || 0)))
      : 'step unknown';
    var html = '<p class="muted" id="procedurePin">Following: ' + esc(pin.title || '') +
      ' · ' + placeText +
      ' · <button type="button" class="btn small" data-act="procedure-prev" aria-label="Previous step">◀</button>' +
      '<button type="button" class="btn small" data-act="procedure-next" aria-label="Next step">▶</button>' +
      ' · <button type="button" class="btn small" data-act="procedure-change">Change</button>' +
      ' · <button type="button" class="btn small" data-act="procedure-unpin">Unpin</button></p>';
    if (pin.newTopic) {
      html += '<p class="muted" id="procedureNewTopic">This looks like a new topic. Unpin? ' +
        '<button type="button" class="btn small" data-act="procedure-unpin">Unpin</button> ' +
        '<button type="button" class="btn small" data-act="procedure-keep">Keep following</button></p>';
    }
    if (ui.procedureChange) {
      html += '<div class="procedure-change">';
      (pin.candidates || []).forEach(function (item, index) {
        html += '<p><button type="button" class="btn small" data-act="procedure-pick" data-i="' + index + '">' +
          esc(item.title || 'Untitled') + '</button></p>';
      });
      if (!(pin.candidates || []).length) html += '<p class="muted">No other sources to follow.</p>';
      html += '</div>';
    }
    return html;
  }

  function clearProcedure(chatId) {
    var id = String(chatId || '');
    if (id && procedurePins[id]) delete procedurePins[id];
    if (!id || id === activeChatId()) {
      ui.procedure = null;
      ui.procedureChange = false;
    }
  }

  function dashboardMetaInner() {
    var chat = ui.transcript;
    if (!chat || !chat.ok || chat.reader !== 'afrihost-dashboard') return '';
    var parts = [];
    var baseline = Number(chat.botBaseline) || 0;
    if (!chat.baselinePending && (baseline > 0 || chat.screening)) {
      parts.push(
        '<p class="muted">Treating ' + baseline + ' outgoing message' + (baseline === 1 ? '' : 's') +
        ' as the Afrihost AI intake. ' +
        '<button type="button" class="btn small" data-act="bot-mine">These are mine</button> ' +
        '<button type="button" class="btn small" data-act="bot-all-ai">Mark all so far as AI intake</button></p>'
      );
    }
    if (chat.screening && chat.screening.chip) {
      parts.push('<p class="muted">AI screening: ' + esc(Afrihelp.redact(chat.screening.chip)) + '</p>');
    }
    return parts.join('');
  }

  function stageLabel(id) {
    return STAGE_LABELS[id] || id;
  }

  function scorecardItemList(chat) {
    var meta = Afrihelp.SCORECARD_ITEMS || {};
    var ids = Afrihelp.SCORECARD_ALL_IDS || Object.keys(meta);
    var retentionNa = false;
    if (ui.assessResult && ui.assessResult.items) {
      ui.assessResult.items.forEach(function (item) {
        if (item.id === 'retention' && item.verdict === 'na') retentionNa = true;
      });
    }
    return ids.map(function (id) {
      var item = meta[id] || { group: 'opening', label: id, judge: 'model' };
      if (id === 'retention' && ((chat && !chat.cancel) || retentionNa)) {
        return { id: id, stage: item.group, text: item.label, judge: item.judge, cancelOnly: true };
      }
      return { id: id, stage: item.group, text: item.label, judge: item.judge };
    }).filter(function (item) {
      if (item.cancelOnly && (!(chat && chat.cancel) || retentionNa)) return false;
      return true;
    });
  }

  function assessItemById(id) {
    var items = (ui.assessResult && ui.assessResult.items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].id === id) return items[i];
    }
    return null;
  }

  function effectiveAssessItem(chat, id) {
    var assessed = assessItemById(id);
    var overrides = (chat && chat.assessOverrides) || {};
    if (Object.prototype.hasOwnProperty.call(overrides, id)) {
      var flag = overrides[id];
      return {
        id: id,
        verdict: flag === true || flag === 'met' ? 'met' : (flag === 'na' ? 'na' : 'missing'),
        evidence: assessed && assessed.evidence || '',
        snippet: assessed && assessed.snippet || '',
        windowNote: assessed && assessed.windowNote || '',
        considered: assessed && assessed.considered || '',
        overridden: true,
        note: 'Overridden by agent'
      };
    }
    return assessed;
  }

  function nextMissing(chat) {
    var items = scorecardItemList(chat);
    for (var i = 0; i < items.length; i++) {
      var current = effectiveAssessItem(chat, items[i].id);
      if (items[i].judge === 'manual') {
        if (!(chat.assessOverrides && chat.assessOverrides[items[i].id])) return items[i];
        continue;
      }
      if (!current || current.verdict === 'missing' || current.verdict === 'unsure' || current.verdict === 'manual') return items[i];
    }
    return null;
  }

  function verdictLabel(item, judge) {
    if (!item) return 'Not checked yet';
    if (item.verdict === 'na') return 'N/A';
    if (item.verdict === 'manual') return 'You tick';
    if (judge === 'model' && !item.overridden) {
      if (item.verdict === 'met') return 'Looks met';
      if (item.verdict === 'missing') return 'Looks missing';
      return 'Not sure';
    }
    if (item.verdict === 'met') return 'Met';
    if (item.verdict === 'missing') return 'Missing';
    return 'Not sure, check it yourself';
  }

  function scorecardHtml(chat) {
    var groups = [['opening', 'Opening'], ['troubleshooting', 'Troubleshooting'], ['closing', 'Closing']];
    var next = nextMissing(chat);
    var html = '<div class="card"><h2>Scorecard</h2>' +
      (ui.assessing ? '<p class="muted">' + esc(ui.assessStatus || 'Checking scorecard…') + '</p>' : '') +
      (ui.assessError ? '<div class="empty">' + esc(ui.assessError) + '</div>' : '') +
      (next ? '<p class="badge warn">Next: ' + esc(stageName(next.stage)) + ' — ' + esc(next.text) + '</p>' : (ui.assessResult ? '<p class="badge ok">Scorecard complete</p>' : '<p class="muted">Press Check scorecard when you think the chat is done.</p>'));
    groups.forEach(function (group) {
      var items = scorecardItemList(chat).filter(function (item) { return item.stage === group[0]; });
      if (!items.length) return;
      html += '<div class="group"><h4>' + group[1] + '</h4>' + items.map(function (item) {
        var current = effectiveAssessItem(chat, item.id);
        var checked = !!(chat.assessOverrides && chat.assessOverrides[item.id] === true);
        if (item.judge === 'manual') checked = !!(chat.assessOverrides && chat.assessOverrides[item.id]);
        else if (item.judge === 'code' && current && current.verdict === 'met' && !(chat.assessOverrides && chat.assessOverrides[item.id] === false)) checked = true;
        else if (current && current.overridden) checked = current.verdict === 'met';
        var detail = verdictLabel(current, item.judge);
        if (current && current.windowNote) detail += ' · ' + current.windowNote;
        if (current && current.considered && item.judge === 'model') {
          detail += ' · ' + current.considered;
        } else if (current && current.snippet && (item.judge !== 'model' || current.verdict === 'met')) {
          detail += ' · "' + current.snippet + '"';
        }
        if (current && current.note && current.verdict !== 'met' && current.note !== current.windowNote) {
          detail += ' · ' + current.note;
        }
        var style = item.judge === 'model' && !(current && current.overridden) ? 'muted' : '';
        return '<label class="' + style + '"><input type="checkbox" data-act="qa" data-id="' + item.id + '"' + (checked ? ' checked' : '') + '> ' +
          esc(item.text) + ' <span class="muted">(' + esc(detail) + ')</span></label>';
      }).join('') + '</div>';
    });
    return html + '</div>';
  }

  function assessResultHtml(chat) {
    if (ui.assessing) {
      return '<div class="card" id="assessBox"><h2>Scorecard</h2><p class="muted" id="assessStatus">' + esc(ui.assessStatus || 'Checking scorecard…') + '</p><p><button class="btn small" data-act="cancel-scorecard">Cancel</button></p></div>';
    }
    if (ui.assessError) {
      return '<div class="card" id="assessBox"><h2>Scorecard</h2><div class="empty">' + esc(ui.assessError) + '</div></div>';
    }
    if (!ui.assessResult) return '';
    var summary = ui.assessResult.summary || Afrihelp.summarizeScorecard(ui.assessResult.items || []);
    var line = Afrihelp.suggestionSummaryLine
      ? Afrihelp.suggestionSummaryLine(Afrihelp.suggestionSummary(ui.assessResult.baseItems || ui.assessResult.items || [], (chat && chat.assessOverrides) || {}))
      : (ui.assessResult.summaryLine || Afrihelp.simpleSummaryLine(summary));
    var seen = ui.assessResult.seenLine || '';
    var advice = (summary.missing || []).map(function (item) {
      return '<li>' + esc(item.label) + ': ' + esc(item.advice || Afrihelp.SCORECARD_ADVICE[item.id] || '') + '</li>';
    }).join('');
    return '<div class="card" id="assessBox"><h2>Scorecard</h2><p>' + esc(line) + '</p>' +
      (seen ? '<p class="muted">' + esc(seen) + '</p>' : '') +
      (advice ? '<ul class="muted">' + advice + '</ul>' : '') + '</div>';
  }

  function checkScorecardButton(chat) {
    var active = !!(chat && (chat.closing === 'ask' || chat.closing === 'signoff' || ui.assessResult || ui.assessing));
    var blocked = !!(ui.transcript && ui.transcript.baselinePending);
    return '<button class="btn' + (active ? ' primary' : '') + '" data-act="check-scorecard"' + ((ui.assessing || blocked) ? ' disabled' : '') + '>Check scorecard</button>';
  }

  function checkinVisible() {
    return true;
  }

  function closingFlags(chat) {
    var mode = chat && chat.closing;
    var raw = { closing: mode === true || mode === 'ask', signoff: mode === 'signoff' };
    var effective = Afrihelp.effectiveClosingFlags({
      closing: raw.closing,
      signoff: raw.signoff,
      closingAtClientCount: chat && chat.closingAtClientCount,
      messages: (ui.transcript && ui.transcript.messages) || []
    });
    return {
      closing: effective.closing,
      signoff: effective.signoff,
      expired: effective.expired,
      sticky: effective.sticky
    };
  }

  function decisionFor(chat) {
    var flags = closingFlags(chat);
    return Afrihelp.analyse({
      messages: (ui.transcript && ui.transcript.messages) || [],
      verified: !!(chat && chat.verified),
      closing: flags.closing,
      signoff: flags.signoff
    });
  }

  function displayStageLabel(response, chat) {
    if (response && response.stageNote) return response.stageNote;
    var stage = (response && response.stage) || decisionFor(chat).stage;
    return stageLabel(stage);
  }

  function writingSeconds() {
    if (!ui.writingSince) return 0;
    return Math.floor((Date.now() - ui.writingSince) / 1000);
  }

  function sourceLinkHtml(source) {
    var title = source.title || 'Untitled';
    if (!source.url) return esc(title);
    return '<a href="' + esc(source.url) + '" target="_blank" rel="noopener noreferrer">' + esc(title) + '</a>';
  }

  function sourcePreviewHtml() {
    if (!ui.previewSources) return '';
    if (!ui.previewSources.length) return '<p class="src"><span class="badge warn">No source found</span></p>';
    var low = ui.previewSources.some(function (source) { return source.lowConfidence; }) || !!ui.lowConfidence;
    return (low ? '<p class="src"><span class="badge warn">Low-confidence source</span></p>' : '') +
      '<p class="src muted">Open for yourself:</p>' +
      ui.previewSources.map(function (source) {
        var excerpt = Afrihelp.redact(String(source.excerpt || '')).slice(0, 300);
        return '<p class="src"><b>' + sourceLinkHtml(source) + '</b></p>' + (excerpt ? '<p class="src">' + esc(excerpt) + '</p>' : '');
      }).join('');
  }

  function simpleSourcesHtml() {
    var sources = (ui.debug && ui.debug.sources) || ui.previewSources || [];
    if (!sources.length && ui.help && ui.help.length) {
      sources = ui.help.map(function (article) { return { title: article.title, url: article.url }; });
    }
    if (!sources.length) {
      if (ui.lowConfidence) return '<p class="src"><span class="badge warn">Low-confidence source</span></p>';
      return '';
    }
    var lines = '<p class="src muted">Open for yourself:</p>' + sources.map(function (source) {
      return '<p class="src">' + sourceLinkHtml(source) + '</p>';
    }).join('');
    if (ui.lowConfidence) lines = '<p class="src"><span class="badge warn">Low-confidence source</span></p>' + lines;
    return lines;
  }

  function mojoStatusHtml() {
    var link = linkedForActive();
    var line = Afrihelp.mojoStatusLine
      ? Afrihelp.mojoStatusLine(link, mojoSnapshot)
      : 'Mojo: not linked to this chat. Open the Contact tab or press "Use this Mojo page for this chat".';
    var button = '';
    if (!link) {
      button = ' <button class="btn small" data-act="linkmojo">Use this Mojo page for this chat</button>';
    }
    if (mojoLinkNote) line += ' ' + mojoLinkNote;
    return '<p class="muted" id="mojoLinkStatus">' + esc(line) + button + '</p>';
  }

  function statusLineInner() {
    var chat = ui.transcript;
    var bits = [];
    if (!chat) bits.push('No chat read yet');
    else if (!chat.ok) bits.push(chat.reason || 'Could not read the chat');
    else {
      var count = (chat.messages || []).length;
      bits.push('Chat read · ' + count + ' message' + (count === 1 ? '' : 's'));
      if (chat.botBaseline > 0) bits.push('AI intake ' + chat.botBaseline);
      if (chat.screening && chat.screening.chip) bits.push('AI screening: ' + Afrihelp.redact(chat.screening.chip));
    }
    var decision = decisionFor(S.chats[S.active]);
    bits.push(stageLabel(decision.stage));
    return '<p class="muted" id="statusLine">' + esc(bits.join(' · ')) + '</p>' + mojoStatusHtml();
  }

  function intentOverrideHtml() {
    if (!ui.replyIntent && !ui.intentNote) return '';
    var label = ui.intentNote || (ui.replyIntent ? 'Client seems to be: ' + Afrihelp.intentLabel(ui.replyIntent) : '');
    var hint = ui.stageRelock && ui.stageRelock.hint
      ? '<p class="muted" id="wrongStageHint">Wrong stage? Press Still solving</p>'
      : '';
    return '<p class="muted" id="intentNote">' + esc(label) + '</p>' + hint +
      '<div class="row">' +
      '<button class="btn small" data-act="intent-override" data-mode="solving">Still solving</button>' +
      '<button class="btn small" data-act="intent-override" data-mode="ask">Ask anything else</button>' +
      '<button class="btn small" data-act="intent-override" data-mode="signoff">Sign off</button>' +
      '</div>';
  }

  function suggestionInner() {
    var streaming = ui.suggesting && ui.drafts.length;
    var simple = settings.simpleView !== false;
    var parts = [];
    var chat = S.chats[S.active];
    if (simple) {
      if (ui.suggesting && ui.writingSince) parts.push('<p class="muted" id="writingClock">Writing the draft… ' + writingSeconds() + ' s</p>');
      if (ui.suggesting && !streaming) {
        if (!ui.writingSince) parts.push('<p class="muted">' + esc(ui.suggestStatus || 'Llama is reading this chat…') + '</p>');
        return '<div class="card"><h2>Suggested reply</h2>' + parts.join('') +
          '<div class="row"><button class="btn primary" data-act="suggest">Reply again</button>' + checkScorecardButton(chat) + '</div></div>' +
          assessResultHtml(chat);
      }
      if (ui.assessing) parts.push('<p class="muted">' + esc(ui.assessStatus || 'Checking scorecard…') + '</p>');
      if (ui.suggestError) parts.push('<div class="empty">' + esc(ui.suggestError) + '</div>');
      parts.push(intentOverrideHtml());
      ui.drafts.forEach(function (draft, index) {
        parts.push('<div class="draft"><p>' + esc(draft.text).replace(/\n/g, '<br>') + '</p>' +
          '<div class="row"><button class="btn primary" data-act="copydraft" data-i="' + index + '">Copy</button>' +
          '<button class="btn" data-act="suggest">Reply again</button></div></div>');
      });
      parts.push(simpleSourcesHtml());
      parts.push('<div class="row">' + checkScorecardButton(chat) + '</div>');
      if (!ui.drafts.length && !ui.suggestError) {
        return '<div class="card"><h2>Suggested reply</h2><p class="muted">Open a chat. A new client message drafts a reply here.</p>' +
          '<div class="row"><button class="btn" data-act="readchat">Read chat</button><button class="btn primary" data-act="suggest">Reply again</button>' +
          checkScorecardButton(chat) + '</div></div>' + assessResultHtml(chat);
      }
      return '<div class="card"><h2>Suggested reply</h2>' + parts.join('') + '</div>' + assessResultHtml(chat);
    }
    var preview = sourcePreviewHtml();
    if (preview) parts.push(preview);
    if (ui.suggesting && ui.writingSince) parts.push('<p class="muted" id="writingClock">Writing the draft… ' + writingSeconds() + ' s</p>');
    if (ui.suggesting && !streaming) {
      if (!ui.writingSince) parts.push('<p class="muted">' + esc(ui.suggestStatus || 'Llama is reading this chat…') + '</p>');
      return '<div class="card"><h2>Reply</h2>' + parts.join('') + '</div>' + assessResultHtml(chat);
    }
    if (ui.suggestError) parts.push('<div class="empty">' + esc(ui.suggestError) + '</div>');
    if (!ui.previewSources) {
      var helpArticles = ui.help.filter(function (article) { return article.url.indexOf('help.afrihost.com') !== -1; });
      var sitePages = ui.help.filter(function (article) { return article.url.indexOf('www.afrihost.com') !== -1; });
      if (helpArticles.length) {
        parts.push('<h3>Help Centre</h3>' + helpArticles.map(function (article) {
          return '<p class="src"><a href="' + esc(article.url) + '" target="_blank" rel="noopener">' + esc(article.title) + '</a></p>';
        }).join(''));
      }
      if (sitePages.length) {
        parts.push('<h3>Afrihost website</h3>' + sitePages.map(function (article) {
          return '<p class="src"><a href="' + esc(article.url) + '" target="_blank" rel="noopener">' + esc(article.title) + '</a></p>';
        }).join(''));
      }
    }
    if (ui.modelNote) parts.push('<p class="muted">' + esc(ui.modelNote) + '</p>');
    if (ui.mojoSummary) parts.push('<p class="muted">' + esc(ui.mojoSummary) + '</p>');
    parts.push(intentOverrideHtml());
    ui.drafts.forEach(function (draft, index) {
      var badge = draft.instant ? ' <span class="badge ok">Instant</span>' : '';
      parts.push('<div class="draft"><b>' + esc(draft.label || 'Draft') + badge + '</b><p>' + esc(draft.text).replace(/\n/g, '<br>') + '</p>' +
        (draft.sources && draft.sources.length ? '<p class="src">' + esc(draft.sources.join(' · ')) + '</p>' : '') +
        '<button class="btn small" data-act="copydraft" data-i="' + index + '">Copy</button></div>');
    });
    parts.push('<div class="row">' + checkScorecardButton(chat) + '</div>');
    if (ui.debug) parts.push(debugHtml(ui.debug));
    if (!parts.length) return '';
    var intro = (ui.suggesting && ui.writingSince)
      ? ''
      : '<p class="muted">Copy it, then paste it into WhatsApp. Nothing is sent for you.</p>';
    return '<div class="card"><h2>Reply</h2>' + intro + parts.join('') + '</div>' + assessResultHtml(chat);
  }

  function debugHtml(debug) {
    var timings = debug.timings || {};
    var threshold = debug.threshold == null ? Afrihelp.RELEVANCE_THRESHOLD : debug.threshold;
    var topScore = debug.topScore == null || debug.topScore === '' ? 'n/a' : debug.topScore;
    var sources = (debug.sources || []).map(function (source) {
      var score = source.score == null || source.score === '' ? 'n/a' : source.score;
      var link = source.url ? '<a href="' + esc(source.url) + '" target="_blank" rel="noopener">' + esc(source.title || source.url) + '</a>' : esc(source.title || 'Untitled');
      return '<p class="src">' + link + ' · score ' + esc(score) + '</p>';
    }).join('') || '<p class="src">No sources</p>';
    var firstToken = timings.first_token_seconds == null ? 'n/a' : timings.first_token_seconds + 's';
    var timingText = 'prompt ' + (timings.prompt_tokens_per_s || 0) + ' tokens/s' +
      ' · eval ' + (timings.eval_tokens_per_s || 0) + ' tokens/s' +
      ' · total ' + (timings.total_seconds || 0) + 's' +
      ' · first token ' + firstToken;
    return '<details class="debug"><summary>Debug</summary>' +
      '<p class="stage-line">Stage: <b>' + esc(stageLabel(debug.stage)) + '</b></p>' +
      '<p class="src">Drafting model ' + esc(settings.model) + ' · Scorecard model ' + esc(scorecardModelName()) + '</p>' +
      '<p class="src">Relevance score ' + esc(topScore) + ' · threshold ' + esc(threshold) +
        (debug.lowConfidence ? ' · <span class="badge warn">Low-confidence source</span>' : '') + '</p>' +
      sources +
      '<p class="src">' + esc(timingText) + '</p>' +
      '<pre>' + esc((debug.system || '') + '\n\n' + (debug.prompt || '')) + '</pre>' +
      '<button class="btn small" data-act="copydebug">Copy debug report</button></details>';
  }

  function debugReport() {
    var debug = ui.debug;
    if (!debug) return '';
    var timings = debug.timings || {};
    var lines = [
      'Drafting model: ' + (settings.model || ''),
      'Scorecard model: ' + scorecardModelName(),
      'Stage: ' + (debug.stage || ''),
      'Relevance score: ' + (debug.topScore == null || debug.topScore === '' ? 'n/a' : debug.topScore),
      'Relevance threshold: ' + (debug.threshold == null ? Afrihelp.RELEVANCE_THRESHOLD : debug.threshold),
      'Low-confidence source: ' + (debug.lowConfidence ? 'yes' : 'no'),
      'prompt_eval_count: ' + (timings.prompt_eval_count || 0),
      'prompt_eval_duration: ' + (timings.prompt_eval_duration || 0),
      'eval_count: ' + (timings.eval_count || 0),
      'eval_duration: ' + (timings.eval_duration || 0),
      'prompt tokens/s: ' + (timings.prompt_tokens_per_s || 0),
      'eval tokens/s: ' + (timings.eval_tokens_per_s || 0),
      'total seconds: ' + (timings.total_seconds || 0),
      'first token seconds: ' + (timings.first_token_seconds == null ? 'n/a' : timings.first_token_seconds),
      'Sources:'
    ];
    (debug.sources || []).forEach(function (source) {
      var score = source.score == null || source.score === '' ? 'n/a' : source.score;
      lines.push('- ' + (source.title || '') + ' | ' + (source.url || '') + ' | ' + score);
    });
    if (!debug.sources || !debug.sources.length) lines.push('(none)');
    var link = linkedForActive();
    lines.push('Mojo linked: ' + (link ? ('yes via ' + (link.via || 'agent')) : 'no'));
    if (debug.filterFallback) lines.push('Help-avoidance filter: fell back to checking template');
    if (debug.replyIntent) lines.push('Reply intent: ' + debug.replyIntent);
    if (debug.intentSkipped) lines.push('Reply intent: skipped');
    if (debug.intentFallback) lines.push('Reply intent: fell back to new_question');
    lines.push('repeat_guard: ' + (debug.repeat_guard || 'off'));
    if (debug.productFix) lines.push('Product package wording: corrected');
    Object.keys(mojoSnapshot || {}).forEach(function (kind) {
      var item = mojoSnapshot[kind];
      if (!item) return;
      lines.push('Mojo snapshot ' + kind + ': age=' + Afrihelp.mojoAgeLabel(Date.now() - item.at) + ' chars=' + String(item.text || '').length);
    });
    var transcript = ui.transcript;
    if (transcript && transcript.ok) {
      var screening = transcript.screening;
      if (screening) {
        lines.push('AI screening chip: ' + (screening.chip || ''));
        lines.push('AI screening summary: ' + (screening.summary || ''));
        lines.push('AI screening identified: ' + (screening.identified === false ? 'false' : 'null'));
      }
      lines.push('Bot baseline: ' + (transcript.baselinePending ? 'unanswered' : (transcript.botBaseline == null ? 0 : transcript.botBaseline)));
      var botCount = 0;
      var agentCount = 0;
      var clientCount = 0;
      (transcript.messages || []).forEach(function (message) {
        if (!message) return;
        if (message.from === 'bot') botCount += 1;
        else if (message.from === 'you') agentCount += 1;
        else if (message.from === 'client') clientCount += 1;
      });
      lines.push('Message counts: bot=' + botCount + ' agent=' + agentCount + ' client=' + clientCount);
    }
    lines.push('', 'System prompt:', debug.system || '', '', 'User prompt:', debug.prompt || '');
    return Afrihelp.redact(lines.join('\n'));
  }

  function moreToolsInner(chat, stageText, slots, checks) {
    return '<div class="slots">' + slots + '</div>' +
      '<div class="card"><div id="transcript" class="transcript">' + transcriptInner() + '</div>' +
      '<div id="dashboardMeta">' + dashboardMetaInner() + '</div>' +
      '<div class="row"><button class="btn" data-act="readchat">Read chat</button><button class="btn primary" data-act="suggest">Reply again</button><button class="btn danger small" data-act="clear">Clear this chat</button></div></div>' +
      '<div class="card"><p class="stage-line">Stage: <b>' + esc(stageText) + '</b></p>' +
      '<div class="row"><input type="text" class="wide" data-f="label" value="' + esc(chat.label) + '" placeholder="Label (for example fibre)"><select data-f="product">' + opts(PRODUCTS, chat.product, 'Product…') + '</select></div>' +
      '<div class="row"><label><input type="checkbox" data-f="verified"' + (chat.verified ? ' checked' : '') + '> Account verified</label>' +
      checkScorecardButton(chat) + '</div>' +
      '<div class="row" id="checkins"><span class="muted">Check-in</span>' + checks + '</div>' +
      '<label class="lbl">Status notes</label><textarea data-f="status" placeholder="Facts you already handled. No personal details.">' + esc(chat.status || '') + '</textarea>' +
      '<label class="lbl">Next-reply instruction (optional)</label><textarea data-f="instruction" placeholder="Optional. What this one reply should do.">' + esc(chat.instruction || '') + '</textarea></div>' +
      scorecardHtml(chat) +
      '<div class="card"><div class="row"><button class="btn" data-act="view" data-v="macros">Macros</button>' +
      (ui.debug ? '<button class="btn small" data-act="copydebug">Copy debug report</button>' : '') +
      '</div>' + (ui.debug ? debugHtml(ui.debug) : '') + '</div>';
  }

  function renderChats() {
    var chat = S.chats[S.active];
    var decision = decisionFor(chat);
    var stageText = (ui.debug && ui.debug.stage
      ? stageLabel(ui.debug.stage)
      : stageLabel(decision.stage)) + (decision.thirdParty ? ' · account holder' : '');
    var slots = S.chats.map(function (item, index) {
      return '<button class="slot' + (index === S.active ? ' on' : '') + '" data-act="pick" data-i="' + index + '"><b data-slotlabel="' + index + '">' + esc(item.label) + '</b><small>' + esc(item.product || 'no product yet') + '</small></button>';
    }).join('');
    var checks = QUICK_MACROS.map(function (macro) {
      return '<button class="btn small" data-act="copycheckin" data-id="' + macro.id + '">' + esc(macro.label) + '</button>';
    }).join('');
    if (settings.simpleView !== false) {
      $('#app').innerHTML = lateJoinHtml() + procedureHtml() +
        '<div class="card">' + statusLineInner() +
        '<div class="row"><button class="btn" data-act="readchat">Read chat</button></div></div>' +
        '<div id="drafts">' + suggestionInner() + '</div>' +
        '<details class="card" id="moreTools"' + (settings.moreToolsOpen ? ' open' : '') + '>' +
        '<summary>More tools</summary>' +
        moreToolsInner(chat, stageText, slots, checks) +
        '</details>';
    } else {
      $('#app').innerHTML = lateJoinHtml() + procedureHtml() + '<div class="slots">' + slots + '</div>' +
        '<div class="card"><div id="transcript" class="transcript">' + transcriptInner() + '</div>' +
        '<div id="dashboardMeta">' + dashboardMetaInner() + '</div>' +
        mojoStatusHtml() +
        '<div class="row"><button class="btn" data-act="readchat">Read chat</button><button class="btn primary" data-act="suggest">Reply again</button><button class="btn danger small" data-act="clear">Clear this chat</button></div></div>' +
        '<div id="drafts">' + suggestionInner() + '</div>' +
        '<div class="card"><p class="stage-line">Stage: <b>' + esc(stageText) + '</b></p>' +
        '<div class="row"><input type="text" class="wide" data-f="label" value="' + esc(chat.label) + '" placeholder="Label (for example fibre)"><select data-f="product">' + opts(PRODUCTS, chat.product, 'Product…') + '</select></div>' +
        '<div class="row"><label><input type="checkbox" data-f="verified"' + (chat.verified ? ' checked' : '') + '> Account verified</label>' +
        checkScorecardButton(chat) + '</div>' +
        '<div class="row" id="checkins"><span class="muted">Check-in</span>' + checks + '</div>' +
        '<label class="lbl">Status notes</label><textarea data-f="status" placeholder="Facts you already handled. No personal details.">' + esc(chat.status || '') + '</textarea>' +
        '<label class="lbl">Next-reply instruction (optional)</label><textarea data-f="instruction" placeholder="Optional. What this one reply should do.">' + esc(chat.instruction || '') + '</textarea></div>' +
        scorecardHtml(chat);
    }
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
          '<span class="badge">' + esc(entry.product) + '</span><span class="badge ' + (entry.verified ? 'ok' : 'warn') + '">' + (entry.verified ? 'verified' : 'trainer notes (unverified)') + '</span><span class="badge">' + esc(entry.date) + '</span>' +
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

  function modelPickerHtml() {
    var report = ui.connection;
    var localModels = (report && (report.localModels || report.models)) || [];
    var cloudModels = (report && report.cloudModels) || [];
    if (!localModels.length && !cloudModels.length) {
      return '<p class="muted">Run Connection check to list local models installed on this PC.</p>';
    }
    var options = '<option value="">— pick a local model —</option>';
    localModels.forEach(function (name) {
      var selected = name === settings.model || name === settings.model + ':latest' ? ' selected' : '';
      options += '<option value="' + esc(name) + '"' + selected + '>' + esc(name) + '</option>';
    });
    if (cloudModels.length) {
      options += '<optgroup label="Cloud (blocked)">';
      cloudModels.forEach(function (name) {
        options += '<option value="" disabled>' + esc(name) + ' — runs in the cloud</option>';
      });
      options += '</optgroup>';
    }
    return '<label class="lbl">Installed local models</label><select class="wide" id="ollamaModelPick">' + options + '</select>';
  }

  function scorecardModelName() {
    return String(settings.scorecardModel || '').trim() || settings.model;
  }

  function sameModelName(left, right) {
    var a = String(left || '').trim();
    var b = String(right || '').trim();
    if (!a || !b) return false;
    return a === b || a === b + ':latest' || b === a + ':latest';
  }

  function scorecardPickerHtml() {
    var report = ui.connection;
    var localModels = (report && (report.localModels || report.models)) || [];
    var chosen = scorecardModelName();
    var options = '<option value="">Same as the drafting model</option>';
    localModels.forEach(function (name) {
      var selected = settings.scorecardModel && (name === settings.scorecardModel || name === settings.scorecardModel + ':latest') ? ' selected' : '';
      options += '<option value="' + esc(name) + '"' + selected + '>' + esc(name) + '</option>';
    });
    return '<label class="lbl">Scorecard model</label><select class="wide" id="scorecardModelPick">' + options + '</select>' +
      '<input type="text" class="wide" id="scorecardModel" value="' + esc(settings.scorecardModel || '') + '" placeholder="Same as drafting model">' +
      '<p class="muted">Leave blank to use ' + esc(chosen) + '. Cloud models are refused. A different scorecard model is unloaded after the run.</p>' +
      '<label class="lbl">Scorecard questions</label><select class="wide" id="scorecardPolarity">' +
      '<option value="double"' + (settings.scorecardPolarity !== 'single' ? ' selected' : '') + '>Ask each item twice</option>' +
      '<option value="single"' + (settings.scorecardPolarity === 'single' ? ' selected' : '') + '>Ask each item once</option>' +
      '</select>';
  }

  function connectionHtml() {
    var report = ui.connection;
    if (!report) return '';
    if (report.pending) return '<p class="muted">' + esc(report.message) + '</p>';
    if (!report.ok) return '<div class="status-bad">' + esc(report.message) + '</div>';
    var kind = report.selectedKind || (report.modelFound ? 'local' : 'not-installed');
    var modelLine;
    if (kind === 'local') {
      modelLine = '<p>Selected model <b>' + esc(report.selected) + '</b> is local.</p>';
    } else if (kind === 'cloud') {
      modelLine = '<p class="warnline">Selected model <b>' + esc(report.selected) + '</b> is cloud (blocked).</p><p>' + esc(Afrihelp.CLOUD_REFUSAL) + '</p>';
    } else {
      modelLine = '<p class="warnline">Selected model <b>' + esc(report.selected) + '</b> is not installed. Run ollama pull ' + esc(report.selected) + '.</p>';
    }
    var localList = report.localModels || report.models || [];
    var cloudList = report.cloudModels || [];
    var lists = '<p>Local models: ' + esc(localList.length ? localList.join(', ') : '(none listed)') + '</p>';
    if (cloudList.length) lists += '<p class="muted">Cloud models (blocked): ' + esc(cloudList.join(', ')) + '</p>';
    var wrap = kind === 'cloud' ? 'status-bad' : 'status-ok';
    return '<div class="' + wrap + '"><b>Ollama is running.</b>' + lists + modelLine + '</div>';
  }

  function renderData() {
    $('#app').innerHTML = '<div class="card"><h2>Llama on this PC</h2><p>Replies are written by Ollama at 127.0.0.1. The chat is not sent to a cloud model. A short search phrase still goes to the Afrihost Help Centre so the matching article can be used.</p>' +
      modelPickerHtml() +
      '<label class="lbl">Model name</label><input type="text" class="wide" id="ollamaModel" value="' + esc(settings.model) + '" placeholder="llama3.2">' +
      '<p class="muted">Pick a local model above, or type a name that is not installed yet. Cloud models are refused. Drafts and the intent check use this model.</p>' +
      scorecardPickerHtml() +
      '<div class="row"><label>Context size <input type="number" min="512" max="32768" id="ollamaCtx" value="' + settings.num_ctx + '" style="width:90px"></label>' +
      '<label>Temperature <input type="number" min="0" max="2" step="0.1" id="ollamaTemp" value="' + settings.temperature + '" style="width:80px"></label>' +
      '<label>Keep loaded <input type="text" id="ollamaKeep" value="' + esc(settings.keep_alive) + '" size="8" placeholder="30m"></label></div>' +
      '<div class="row"><label>Reply length <input type="number" min="16" max="2048" id="ollamaPredict" value="' + settings.num_predict + '" style="width:80px"></label>' +
      '<label>Threads <input type="number" min="1" max="64" id="ollamaThread" value="' + esc(settings.num_thread) + '" style="width:70px" placeholder="auto"></label></div>' +
      '<label class="lbl"><input type="checkbox" id="includeMojoNotes"' + (settings.includeMojoNotes ? ' checked' : '') + '> Include Mojo notes</label>' +
      '<label class="lbl"><input type="checkbox" id="simpleView"' + (settings.simpleView !== false ? ' checked' : '') + '> Simple view</label>' +
      '<div class="row"><button class="btn primary" data-act="savesettings">Save settings</button><button class="btn" data-act="checkollama">Connection check</button></div>' +
      '<div id="ollamaStatus">' + connectionHtml() + '</div>' +
      '<p class="muted">Context size, temperature, keep-alive, and reply length are sent with every model reply. Leave Threads blank to use Ollama’s own default. Leave Ollama running. Mojo notes stay off unless you tick the box above.</p></div>' +
      '<div class="card"><h2>Open it beside WhatsApp</h2><p>In Chrome or Edge, open the extensions page, turn on Developer mode, then Load unpacked and choose this extension folder. Open web.whatsapp.com or the Afrihost WhatsApp dashboard and click the Chat Helper icon, or press Ctrl+Shift+H.</p><p class="muted">If the shortcut does nothing, assign it on the extensions shortcuts page. Chrome does not allow Ctrl+Alt as a default shortcut. If Connection check is red with a 403, set the user environment variable OLLAMA_ORIGINS=chrome-extension://* and restart Ollama. Simple view keeps Copy and Reply again up front; open More tools for the scorecard and notes.</p></div>' +
      '<div class="card"><h2>Timer warning</h2><div class="row"><label>Warn when a client has waited more than <input type="number" min="1" max="60" data-f="warnMin" value="' + S.warnMin + '" style="width:70px"> minutes</label></div></div>' +
      '<div class="card"><h2>Backup</h2><p class="muted">Macros and chat slots are saved in this extension. The WhatsApp transcript and Mojo snapshots are not included in a backup.</p><div class="row"><button class="btn primary" data-act="export">Export backup (.json)</button><input type="file" id="imp" accept=".json"><button class="btn danger" data-act="reset">Reset to defaults</button></div></div>' +
      '<div class="card"><h2>Rules for this tool</h2><ul><li>Each of the five slots keeps its own chat and reply until you clear that slot.</li><li>You copy the reply and send it yourself.</li><li>Status notes are facts already done. The stage decides whether the reply asks for an ID.</li><li>Mojo is read-only. Open All Products or Account, then press Reply. Account numbers, UIDs, and Contact details are never copied into the draft.</li></ul></div>';
  }

  function render() {
    renderNav();
    if (ui.view === 'playbook') ui.view = 'chats';
    if (ui.view === 'chats') renderChats();
    else if (ui.view === 'macros') renderMacros();
    else renderData();
  }

  function updateTimers() {}

  function emptyContext() {
    return {
      transcript: null, drafts: [], help: [], localHits: [], suggestError: '', modelNote: '', mojoSummary: '',
      noRecord: false, suggesting: false, suggestStatus: '', chatTitle: '', chatId: '', debug: null,
      previewSources: null, firstTokenSeconds: null, lastClientKey: '', lowConfidence: false,
      assessResult: null, assessError: '', assessStatus: '', assessAgentCount: 0,
      replyIntent: null, intentNote: '',
      stageRelock: { stage: '', replyAgainCount: 0, hint: false }
    };
  }
  function ensureContexts() {
    while (contexts.length < 5) contexts.push(emptyContext());
  }
  function saveContext() {
    ensureContexts();
    var previous = contexts[S.active] || emptyContext();
    var chatId = (ui.transcript && ui.transcript.chatId) || previous.chatId || '';
    contexts[S.active] = {
      transcript: ui.transcript,
      drafts: ui.drafts,
      help: ui.help,
      localHits: ui.localHits,
      suggestError: ui.suggestError,
      modelNote: ui.modelNote,
      mojoSummary: ui.mojoSummary,
      noRecord: ui.noRecord,
      suggesting: ui.suggesting,
      suggestStatus: ui.suggestStatus,
      chatTitle: previous.chatTitle || '',
      chatId: chatId,
      debug: ui.debug,
      previewSources: ui.previewSources,
      firstTokenSeconds: ui.firstTokenSeconds,
      lastClientKey: previous.lastClientKey || '',
      lowConfidence: !!ui.lowConfidence,
      assessResult: ui.assessResult,
      assessError: ui.assessError || '',
      assessStatus: ui.assessStatus || '',
      assessAgentCount: ui.assessAgentCount || 0,
      replyIntent: ui.replyIntent || null,
      intentNote: ui.intentNote || '',
      stageRelock: ui.stageRelock || { stage: '', replyAgainCount: 0, hint: false }
    };
  }
  function loadContext(index) {
    ensureContexts();
    var ctx = contexts[index] || emptyContext();
    ui.transcript = ctx.transcript;
    ui.drafts = ctx.drafts || [];
    ui.help = ctx.help || [];
    ui.localHits = ctx.localHits || [];
    ui.suggestError = ctx.suggestError || '';
    ui.modelNote = ctx.modelNote || '';
    ui.mojoSummary = ctx.mojoSummary || '';
    ui.noRecord = !!ctx.noRecord;
    ui.suggesting = !!ctx.suggesting;
    ui.suggestStatus = ctx.suggestStatus || '';
    ui.debug = ctx.debug || null;
    ui.previewSources = ctx.previewSources || null;
    ui.firstTokenSeconds = ctx.firstTokenSeconds == null ? null : ctx.firstTokenSeconds;
    ui.lowConfidence = !!ctx.lowConfidence;
    ui.assessResult = ctx.assessResult || null;
    ui.assessError = ctx.assessError || '';
    ui.assessStatus = ctx.assessStatus || '';
    ui.assessAgentCount = ctx.assessAgentCount || 0;
    ui.replyIntent = ctx.replyIntent || null;
    ui.intentNote = ctx.intentNote || '';
    ui.stageRelock = ctx.stageRelock || { stage: '', replyAgainCount: 0, hint: false };
    ui.pendingReplyAgain = false;
    ui.assessing = false;
    ui.writingSince = null;
  }
  function latestClientKey(messages) {
    var clients = (messages || []).filter(function (message) {
      return message && message.from === 'client' && !message.system;
    });
    var last = clients[clients.length - 1];
    if (!last) return '';
    return String(last.id || '') + '|' + String(last.text || '');
  }
  function clearInstruction(chat) {
    if (!chat || !(chat.instruction || '').trim()) return false;
    chat.instruction = '';
    return true;
  }
  function slotFor(chat) {
    ensureContexts();
    var chatId = chat && chat.ok && chat.chatId ? String(chat.chatId) : '';
    if (chatId) {
      for (var i = 0; i < contexts.length; i++) {
        if (contexts[i].chatId === chatId) return i;
      }
    }
    var title = chat && chat.ok && chat.title ? chat.title : '';
    if (title && title !== 'Dashboard chat') {
      for (var j = 0; j < contexts.length; j++) {
        if (contexts[j].chatTitle === title) return j;
      }
    }
    return S.active;
  }
  function scheduleSuggest(index) {
    clearTimeout(suggestTimers[index]);
    suggestTimers[index] = setTimeout(function () {
      if (S.active !== index) return;
      var last = ui.transcript && ui.transcript.messages && ui.transcript.messages[ui.transcript.messages.length - 1];
      if (!last || last.from !== 'client') return;
      runSuggest();
    }, 800);
  }

  async function applyTranscript(chat) {
    if (!S) return;
    chat = await withBotBaseline(chat || { ok: false });
    var slot = slotFor(chat);
    var switched = slot !== S.active;
    if (switched) {
      saveContext();
      S.active = slot;
      loadContext();
      save();
    }
    if (chat && chat.ok && chat.title) contexts[slot].chatTitle = chat.title;
    var previousChatId = contexts[slot].chatId || '';
    if (chat && chat.ok) {
      if (!chat.chatId) {
        chat.chatId = Afrihelp.fallbackChatLinkId('', chat.messages || []) || chat.chatId;
      }
      if (chat.chatId) {
        var nextChatId = String(chat.chatId);
        if (previousChatId && previousChatId !== nextChatId) {
          delete mojoLinks[previousChatId];
          clearProcedure(previousChatId);
          mojoSnapshot = {};
          mojoLinkNote = '';
          resetChatBoundary(S.chats[slot]);
          ui.stageRelock = { stage: '', replyAgainCount: 0, hint: false };
        }
        contexts[slot].chatId = nextChatId;
      }
    }
    ui.transcript = chat;
    ui.procedure = (chat && chat.chatId && procedurePins[String(chat.chatId)]) || null;
    if (ui.procedure && ui.procedure.declined) ui.procedure = null;
    var current = S.chats[slot];
    var changed = false;
    if (chat && chat.ok && current && !current.product) {
      var guessed = guessProduct(chat);
      if (guessed) {
        current.product = guessed;
        changed = true;
      }
    }
    if (chat && chat.ok && current) {
      var flags = closingFlags(current);
      var decision = Afrihelp.analyse({ messages: chat.messages || [], verified: current.verified, closing: flags.closing, signoff: flags.signoff });
      var clientText = (chat.messages || []).filter(function (message) { return message.from === 'client'; }).map(function (message) { return message.text; }).join(' ');
      var nextSignup = /\b(just signed up|signed up today|new sign-?up|recently joined)\b/i.test(clientText);
      if (current.cancel !== decision.cancel || current.signup !== nextSignup) {
        current.cancel = decision.cancel;
        current.signup = nextSignup;
        changed = true;
      }
      var clientKey = latestClientKey(chat.messages || []);
      var previousKey = contexts[slot].lastClientKey || '';
      if (previousKey && clientKey && previousKey !== clientKey) {
        if (clearInstruction(current)) changed = true;
      }
      if (clientKey) contexts[slot].lastClientKey = clientKey;
    }
    if (changed) save();
    saveContext();
    var last = chat && chat.messages && chat.messages[chat.messages.length - 1];
    if (chat && chat.ok && last && last.from === 'client') scheduleSuggest(slot);
    if (chat && chat.ok && slot === S.active && ui.assessResult && !ui.assessing) {
      var nextAgentCount = agentMessageCount(chat.messages || []);
      if (nextAgentCount > (ui.assessAgentCount || 0) && sameModelName(scorecardModelName(), settings.model)) {
        scheduleAssessRefresh();
      }
    }
    var activeChat = S.chats[slot];
    if (activeChat && (activeChat.closing === 'ask' || activeChat.closing === 'signoff')) {
      var expired = Afrihelp.closingExpired(activeChat.closingAtClientCount, (chat && chat.messages) || []);
      if (expired) {
        clearClosing(activeChat);
        if (slot === S.active) save();
      }
    }
    if (activeChat && activeChat.intentOverride) {
      var liveOverride = Afrihelp.activeIntentOverride(activeChat.intentOverride, (chat && chat.messages) || []);
      if (!liveOverride) {
        clearIntentOverride(activeChat);
        if (slot === S.active) save();
      }
    }
    if (ui.view !== 'chats') return;
    if (switched || changed) render();
    else {
      var box = document.getElementById('transcript');
      if (box) box.innerHTML = transcriptInner();
      var meta = document.getElementById('dashboardMeta');
      if (meta) meta.innerHTML = dashboardMetaInner();
      var assessBox = document.getElementById('assessBox');
      if (assessBox) {
        var wrap = document.createElement('div');
        wrap.innerHTML = assessResultHtml(S.chats[S.active]);
        if (wrap.firstChild) assessBox.replaceWith(wrap.firstChild);
      }
    }
  }

  async function readChat() {
    var tabs = await chrome.tabs.query({ url: ['https://web.whatsapp.com/*', 'https://whatsapp.afrihost.com/*'] });
    if (!tabs.length) {
      await applyTranscript({ ok: false, reason: 'Open WhatsApp Web or the Afrihost WhatsApp dashboard first.' });
      return;
    }
    var tab = tabs.filter(function (item) { return item.active; })[0] || tabs[0];
    try {
      var chat = await chrome.tabs.sendMessage(tab.id, { type: 'read-chat', salt: ensureSessionSalt() });
      await applyTranscript(chat || { ok: false, reason: 'The chat tab did not answer. Refresh it.' });
    } catch (error) {
      await applyTranscript({ ok: false, reason: 'Refresh the chat tab so the reader can attach, then press Read chat again.' });
    }
  }

  function showDrafts() {
    saveContext();
    if (ui.view !== 'chats') return;
    var target = document.getElementById('drafts');
    if (target) target.innerHTML = suggestionInner();
    else render();
    var line = document.getElementById('statusLine');
    if (line) {
      var wrap = document.createElement('div');
      wrap.innerHTML = statusLineInner();
      if (wrap.firstChild) line.replaceWith(wrap.firstChild);
    }
  }

  async function preferMojoTab(tabs) {
    if (!tabs || !tabs.length) return null;
    var currentWindowId = null;
    try {
      var win = await chrome.windows.getCurrent();
      currentWindowId = win && win.id;
    } catch (error) {
      currentWindowId = null;
    }
    var activeHere = tabs.filter(function (item) {
      return item.active && currentWindowId != null && item.windowId === currentWindowId;
    })[0];
    if (activeHere) return activeHere;
    var activeAny = tabs.filter(function (item) { return item.active; })[0];
    if (activeAny) return activeAny;
    return tabs.slice().sort(function (a, b) {
      return (b.lastAccessed || 0) - (a.lastAccessed || 0);
    })[0];
  }

  function ensureChatLinkId(tabId) {
    var existing = activeChatId();
    if (existing) return existing;
    var resolved = Afrihelp.resolveChatLinkId(
      ui.transcript,
      contexts[S.active] && contexts[S.active].chatId,
      tabId
    );
    if (!resolved) return '';
    if (ui.transcript && ui.transcript.ok) ui.transcript.chatId = resolved;
    ensureContexts();
    contexts[S.active].chatId = resolved;
    return resolved;
  }

  function refreshMojoProfileAfterLink(link) {
    if (!ui.assessResult || !ui.assessResult.baseItems) return;
    var graded = Afrihelp.assessMojoProfile({
      mojoLink: link,
      mojoLinkStatus: link ? 'matched' : ''
    });
    ui.assessResult.baseItems = ui.assessResult.baseItems.map(function (item) {
      if (item.id !== 'mojo_profile') return item;
      return {
        id: 'mojo_profile',
        verdict: graded.verdict,
        evidence: graded.evidence || '',
        reason: graded.reason || '',
        note: graded.note || '',
        snippet: ''
      };
    });
    var chat = S.chats[S.active];
    ui.assessResult.items = Afrihelp.applyOverrides(ui.assessResult.baseItems, (chat && chat.assessOverrides) || {});
    ui.assessResult.summary = Afrihelp.summarizeScorecard(ui.assessResult.items);
    ui.assessResult.summaryLine = Afrihelp.suggestionSummaryLine(Afrihelp.suggestionSummary(ui.assessResult.baseItems, (chat && chat.assessOverrides) || {}));
  }

  function bindMojoLink(clientKey, via, tabId) {
    var chatId = ensureChatLinkId(tabId);
    var result = Afrihelp.bindChatMojoLink(mojoLinks, chatId, clientKey, via || 'agent');
    if (!result.ok) return result;
    mojoLinkNote = '';
    return result;
  }

  function ingestMojoResult(result) {
    if (!result) return { text: '', kind: '', summary: '', linked: false };
    var chatId = activeChatId();
    var link = chatId ? mojoLinks[chatId] : null;
    var clientKey = result.clientKey || (result.identity && result.identity.clientKey) || '';
    if (clientKey) lastMojoClientKey = clientKey;

    if (result.identity && chatId && ui.transcript && ui.transcript.identity) {
      var match = Afrihelp.matchIdentities(ui.transcript.identity, result.identity);
      if (match.status === 'matched') {
        var auto = bindMojoLink(clientKey || result.identity.clientKey, match.via);
        link = auto && auto.ok ? auto.link : null;
      } else if (match.status === 'mismatch') {
        mojoLinkNote = 'Phone does not match. Link by ID/email or press Use this Mojo page for this chat.';
      }
    }

    if (link && clientKey && link.clientKey && clientKey !== link.clientKey) {
      delete mojoLinks[chatId];
      mojoSnapshot = {};
      mojoLinkNote = 'Mojo page changed to a different client. Not linked.';
      link = null;
    }

    if (result.ok && result.kind && result.kind !== 'identity') {
      if (link && (!clientKey || clientKey === link.clientKey)) {
        mojoSnapshot = Afrihelp.mergeMojoSnapshot(mojoSnapshot, result);
        lastMojoClientKey = clientKey || lastMojoClientKey;
      }
    }

    link = chatId ? mojoLinks[chatId] : null;
    var linked = !!(link && link.clientKey);
    var crm = linked
      ? Afrihelp.buildCrmBlock(mojoSnapshot, (chatId && ui.transcript && ui.transcript.messages) ? Afrihelp.buildQuery({ messages: ui.transcript.messages, product: S.chats[S.active].product || '' }) : '', !!settings.includeMojoNotes)
      : { text: '', debug: [] };
    var productHint = linked ? Afrihelp.productFromSnapshot(mojoSnapshot, crm.text) : '';
    return {
      text: crm.text || '',
      kind: 'mojo',
      summary: Afrihelp.mojoStatusLine(link, mojoSnapshot),
      linked: linked,
      productHint: productHint,
      debug: crm.debug || [],
      via: link ? link.via : '',
      clientKey: link ? link.clientKey : ''
    };
  }

  async function readMojo() {
    var tabs;
    try {
      tabs = await chrome.tabs.query({ url: 'https://mojo.afrihost.com/*' });
    } catch (error) {
      return ingestMojoResult(null);
    }
    if (!tabs.length) return ingestMojoResult(null);
    var tab = await preferMojoTab(tabs);
    if (!tab) return ingestMojoResult(null);
    try {
      var result = await chrome.tabs.sendMessage(tab.id, {
        type: 'read-mojo',
        includeNotes: !!settings.includeMojoNotes,
        salt: ensureSessionSalt()
      });
      return ingestMojoResult(result);
    } catch (error) {
      return {
        text: '',
        kind: '',
        summary: 'Refresh the Mojo tab so the account can be read, then press Reply again.',
        linked: false
      };
    }
  }

  var suggestController = null;
  var assessController = null;
  var assessToken = 0;
  var writingTimer = null;

  function stopWritingClock() {
    if (writingTimer) clearInterval(writingTimer);
    writingTimer = null;
  }

  function agentMessageCount(messages) {
    var count = 0;
    (messages || []).forEach(function (message) {
      if (message && message.from === 'you' && !message.system && !message.keepalive) count += 1;
    });
    return count;
  }

  function latestClientText(messages) {
    var list = messages || [];
    for (var i = list.length - 1; i >= 0; i--) {
      if (list[i] && list[i].from === 'client' && !list[i].system) return list[i].text || '';
    }
    return '';
  }

  function itemVerdict(result, id) {
    var items = (result && result.items) || [];
    for (var i = 0; i < items.length; i++) {
      if (items[i].id === id) return items[i].verdict;
    }
    return '';
  }

  function showAssess() {
    saveContext();
    if (ui.view !== 'chats') return;
    var status = document.getElementById('assessStatus');
    if (ui.assessing && status) {
      status.textContent = ui.assessStatus || 'Checking scorecard…';
      return;
    }
    var box = document.getElementById('assessBox');
    if (box) {
      var wrap = document.createElement('div');
      wrap.innerHTML = assessResultHtml(S.chats[S.active]);
      if (wrap.firstChild) box.replaceWith(wrap.firstChild);
    } else {
      showDrafts();
    }
  }

  async function applyClosingFromAssess(chat, result) {
    var messages = (ui.transcript && ui.transcript.messages) || [];
    var last = Afrihelp.lastConversationalMessage(messages);
    if (last && last.from === 'client') {
      var base = Afrihelp.analyse({
        messages: messages,
        verified: !!(chat && chat.verified)
      });
      var classified = await Afrihelp.classifyReplyIntent({
        messages: messages,
        stage: base.stage,
        model: settings.model,
        num_ctx: settings.num_ctx,
        keep_alive: settings.keep_alive,
        num_thread: settings.num_thread,
        closing: false,
        signoff: false,
        intentOverride: chat && chat.intentOverride
      });
      if (classified.intent === 'thanks') setClosing(chat, 'ask');
      else if (classified.intent === 'finished') setClosing(chat, 'signoff');
      else clearClosing(chat);
      save();
      await runSuggest();
      return;
    }
    var further = itemVerdict(result, 'further_assistance');
    if (further !== 'met') {
      setClosing(chat, 'ask');
      save();
      await runSuggest();
      return;
    }
    var finished = await Afrihelp.clientFinished({
      model: settings.model,
      num_ctx: settings.num_ctx,
      keep_alive: settings.keep_alive,
      num_thread: settings.num_thread,
      latestClientMessage: latestClientText(messages)
    });
    if (finished.finished) {
      setClosing(chat, 'signoff');
      save();
      await runSuggest();
      return;
    }
    clearClosing(chat);
    save();
    await runSuggest();
  }

  var pendingAssessRefresh = false;
  var assessWatchdog = null;
  var ASSESS_TIMEOUT_MS = Afrihelp.ASSESS_TIMEOUT_MS || 120000;
  var modelLock = Promise.resolve();

  function acquireModel() {
    var release;
    var held = new Promise(function (resolve) { release = resolve; });
    var previous = modelLock;
    modelLock = previous.then(function () { return held; }, function () { return held; });
    return previous.then(function () { return release; }, function () { return release; });
  }

  function assessProgressText(status, startedAt, callsDone, callMsTotal) {
    var line = status || 'Checking scorecard…';
    if (callsDone > 0 && callMsTotal > 0) {
      var avg = callMsTotal / callsDone;
      var match = /\((\d+) of (\d+)\)/.exec(line);
      if (match) {
        var leftSteps = Math.max(0, parseInt(match[2], 10) - parseInt(match[1], 10) + 1);
        var callsLeft = leftSteps * (settings.scorecardPolarity === 'single' ? 1 : 2);
        if (parseInt(match[1], 10) === 1) callsLeft = Math.max(1, (parseInt(match[2], 10) - 1) * (settings.scorecardPolarity === 'single' ? 1 : 2) + 1);
        var seconds = Math.max(1, Math.round((avg * callsLeft) / 1000));
        line += ' About ' + seconds + ' s left.';
      }
    } else if (startedAt) {
      line += ' ' + Math.max(0, Math.round((Date.now() - startedAt) / 1000)) + ' s';
    }
    return line;
  }

  function stopAssessWatchdog() {
    if (assessWatchdog) clearInterval(assessWatchdog);
    assessWatchdog = null;
  }

  function scheduleAssessRefresh() {
    if (ui.suggesting) {
      pendingAssessRefresh = true;
      return;
    }
    runAssess({ skipClosing: true });
  }

  function flushPendingAssessRefresh() {
    if (!pendingAssessRefresh) return;
    pendingAssessRefresh = false;
    if (ui.assessResult) runAssess({ skipClosing: true });
  }

  async function runAssess(options) {
    options = options || {};
    var chat = S.chats[S.active];
    if (!ui.transcript || !ui.transcript.ok) {
      ui.assessError = 'Open a chat and press Read chat first.';
      showAssess();
      return;
    }
    if (ui.transcript.baselinePending) {
      ui.assessError = 'Answer the question at the top before checking the scorecard.';
      showAssess();
      return;
    }
    if (options.skipClosing && ui.suggesting) {
      pendingAssessRefresh = true;
      return;
    }
    if (assessController) assessController.abort();
    var controller = new AbortController();
    assessController = controller;
    var token = ++assessToken;
    var lastProgressAt = Date.now();
    var assessStartedAt = Date.now();
    var callsDone = 0;
    var callMsTotal = 0;
    var callStartedAt = 0;
    ui.assessing = true;
    ui.assessStatus = 'Checking scorecard…';
    ui.assessError = '';
    showDrafts();
    stopAssessWatchdog();
    assessWatchdog = setInterval(function () {
      if (token !== assessToken) return;
      if (Date.now() - lastProgressAt < ASSESS_TIMEOUT_MS) return;
      stopAssessWatchdog();
      try { controller.abort(); } catch (error) {}
      ui.assessing = false;
      ui.assessStatus = '';
      ui.assessError = 'Scorecard is taking too long. Press Check scorecard to retry';
      showAssess();
    }, 5000);
    var releaseModel = await acquireModel();
    if (token !== assessToken || controller.signal.aborted) {
      releaseModel();
      return;
    }
    try {
      var link = linkedForActive();
      var cardModel = scorecardModelName();
      if (!Afrihelp.isLocalModel(cardModel)) {
        throw new Error(Afrihelp.CLOUD_REFUSAL);
      }
      var result = await Afrihelp.assessChat({
        messages: ui.transcript.messages || [],
        model: cardModel,
        polarity: settings.scorecardPolarity === 'single' ? 'single' : 'double',
        num_ctx: settings.num_ctx,
        keep_alive: SCORECARD_KEEP_ALIVE,
        num_thread: settings.num_thread,
        signal: controller.signal,
        accountVerified: !!(chat && chat.verified),
        cancelHint: !!(chat && chat.cancel),
        mojoLink: link,
        mojoLinkStatus: link ? 'matched' : '',
        overrides: (chat && chat.assessOverrides) || {},
        onCall: function () {
          if (token !== assessToken) return;
          var now = Date.now();
          if (callStartedAt) {
            callsDone += 1;
            callMsTotal += now - callStartedAt;
          }
          callStartedAt = now;
          lastProgressAt = now;
        },
        onProgress: function (status) {
          if (token !== assessToken) return;
          lastProgressAt = Date.now();
          ui.assessStatus = assessProgressText(status, assessStartedAt, callsDone, callMsTotal);
          showAssess();
        }
      });
      if (token !== assessToken) return;
      stopAssessWatchdog();
      result.baseItems = (result.items || []).map(function (item) {
        return {
          id: item.id,
          verdict: item.verdict,
          evidence: item.evidence || '',
          reason: item.reason || '',
          note: item.note || '',
          snippet: item.snippet || '',
          windowNote: item.windowNote || '',
          considered: item.considered || ''
        };
      });
      result.items = Afrihelp.applyOverrides(result.baseItems, (chat && chat.assessOverrides) || {});
      result.summary = Afrihelp.summarizeScorecard(result.items);
      result.summaryLine = Afrihelp.suggestionSummaryLine(Afrihelp.suggestionSummary(result.baseItems, (chat && chat.assessOverrides) || {}));
      ui.assessResult = result;
      ui.assessAgentCount = agentMessageCount(ui.transcript.messages || []);
      ui.assessing = false;
      ui.assessStatus = '';
      ui.assessError = '';
      saveContext();
      showDrafts();
      if (!sameModelName(cardModel, settings.model) && Afrihelp.unloadModel) {
        try { await Afrihelp.unloadModel(cardModel); } catch (unloadError) {}
      }
      releaseModel();
      releaseModel = null;
      if (!options.skipClosing) await applyClosingFromAssess(chat, result);
    } catch (error) {
      if (error && error.name === 'AbortError') {
        if (token === assessToken) {
          stopAssessWatchdog();
          if (ui.assessing && !ui.assessError) {
            ui.assessing = false;
            ui.assessStatus = '';
          }
        }
        return;
      }
      if (token !== assessToken) return;
      stopAssessWatchdog();
      ui.assessing = false;
      ui.assessStatus = '';
      ui.assessError = error && error.message ? error.message : String(error);
      showAssess();
    } finally {
      if (releaseModel) releaseModel();
      if (assessController === controller) assessController = null;
    }
  }

  function startWritingClock() {
    stopWritingClock();
    ui.writingSince = Date.now();
    ui.firstTokenSeconds = null;
    writingTimer = setInterval(function () {
      var node = document.getElementById('writingClock');
      if (node) node.textContent = 'Writing the draft… ' + writingSeconds() + ' s';
    }, 1000);
  }

  async function runSuggest() {
    var slot = S.active;
    var token = ++suggestToken;
    if (ui.assessing) ui.suggestStatus = 'Waiting for the scorecard to finish…';
    var releaseModel = await acquireModel();
    if (token !== suggestToken) {
      releaseModel();
      return;
    }
    if (suggestController) suggestController.abort();
    var controller = new AbortController();
    suggestController = controller;
    var chat = S.chats[slot];
    var messages = (ui.transcript && ui.transcript.messages) || [];
    if (!messages.length && !(chat.status || '').trim() && !(chat.instruction || '').trim()) {
      ui.suggesting = false;
      toast('Open a WhatsApp chat first');
      releaseModel();
      return;
    }
    ui.suggesting = true;
    ui.suggestStatus = 'Llama is writing a reply from this chat…';
    ui.suggestError = '';
    ui.modelNote = '';
    ui.replyIntent = null;
    ui.intentNote = '';
    ui.drafts = [];
    ui.localHits = [];
    ui.noRecord = false;
    ui.previewSources = null;
    ui.lowConfidence = false;
    ui.writingSince = null;
    ui.firstTokenSeconds = null;
    stopWritingClock();
    var mojo = await readMojo();
    if (token !== suggestToken || S.active !== slot) {
      releaseModel();
      return;
    }
    ui.mojoSummary = mojo.summary || '';
    var product = chat.product || '';
    if (mojo.linked && mojo.productHint) product = mojo.productHint;
    showDrafts();
    var response;
    try {
      response = await Afrihelp.suggest({
        messages: messages,
        status: chat.status || '',
        instruction: chat.instruction || '',
        product: product,
        mojoLinked: !!mojo.linked,
        verified: !!chat.verified,
        closing: chat.closing === 'ask' || chat.closing === true,
        signoff: chat.closing === 'signoff',
        closingAtClientCount: chat.closingAtClientCount,
        intentOverride: chat.intentOverride,
        model: settings.model,
        num_ctx: settings.num_ctx,
        temperature: settings.temperature,
        keep_alive: settings.keep_alive,
        num_predict: settings.num_predict,
        num_thread: settings.num_thread,
        crm: mojo.linked ? (mojo.text || '') : '',
        screening: (ui.transcript && ui.transcript.screening) || null,
        procedure: procedurePins[String((ui.transcript && ui.transcript.chatId) || '')] || null,
        procedureUrl: ui.procedurePickUrl || '',
        signal: controller.signal,
        onSources: function (sources) {
          if (token !== suggestToken || S.active !== slot) return;
          ui.previewSources = sources || [];
          ui.lowConfidence = !!(sources || []).some(function (source) { return source.lowConfidence; });
          startWritingClock();
          showDrafts();
        },
        onDelta: function (text) {
          if (token !== suggestToken || S.active !== slot) return;
          if (ui.firstTokenSeconds == null && ui.writingSince) {
            ui.firstTokenSeconds = Math.round((Date.now() - ui.writingSince) / 10) / 100;
          }
          ui.drafts = [{ label: displayStageLabel({ stage: decisionFor(chat).stage }, chat), text: text }];
          showDrafts();
        }
      });
    } catch (error) {
      if (token !== suggestToken || S.active !== slot || (error && error.name === 'AbortError')) {
        if (token === suggestToken) {
          ui.suggesting = false;
          ui.pendingReplyAgain = false;
          flushPendingAssessRefresh();
        }
        releaseModel();
        return;
      }
      response = { ok: false, error: error && error.message ? error.message : 'The draft could not be written.' };
    }
    if (token !== suggestToken || S.active !== slot) {
      releaseModel();
      return;
    }
    stopWritingClock();
    ui.writingSince = null;
    response = response || { ok: false, error: 'No reply came back.' };
    if (response.clearedClosing) {
      clearClosing(chat);
      save();
    } else if (response.closing && !response.signoff && chat.closing !== 'ask') {
      setClosing(chat, 'ask');
      save();
    } else if (response.signoff && chat.closing !== 'signoff') {
      setClosing(chat, 'signoff');
      save();
    }
    ui.help = response.help || [];
    var procedureChatId = String((ui.transcript && ui.transcript.chatId) || '');
    if (response.procedure && response.procedure.pinned && procedureChatId) {
      procedurePins[procedureChatId] = response.procedure;
      ui.procedure = response.procedure;
    } else if (procedureChatId && procedurePins[procedureChatId] && procedurePins[procedureChatId].declined) {
      ui.procedure = null;
    }
    ui.procedurePickUrl = '';
    ui.lowConfidence = !!response.lowConfidence;
    ui.suggestError = response.ok === false ? (response.error || 'Llama did not answer.') : '';
    ui.modelNote = response.adjusted ? 'The model asked for the ID again, so this reply was replaced with a short confirmation.' : '';
    ui.replyIntent = response.replyIntent || null;
    if (response.intentOverride && response.intentNote) {
      ui.intentNote = response.intentNote;
    } else if (response.intentUnknown) {
      ui.intentNote = Afrihelp.INTENT_UNKNOWN_NOTE || 'Could not tell what the client meant, use the buttons';
    } else {
      ui.intentNote = ui.replyIntent
        ? ('Client seems to be: ' + Afrihelp.intentLabel(ui.replyIntent))
        : '';
    }
    var draftStage = response.stage || decisionFor(chat).stage;
    ui.stageRelock = Afrihelp.nextStageRelock(ui.stageRelock, draftStage, !!ui.pendingReplyAgain);
    ui.pendingReplyAgain = false;
    var timings = response.timings || {};
    if (ui.firstTokenSeconds != null) timings.first_token_seconds = ui.firstTokenSeconds;
    ui.debug = {
      stage: response.stageNote || response.stage || decisionFor(chat).stage,
      system: response.system || '',
      prompt: response.prompt || '',
      sources: response.sources || [],
      lowConfidence: !!response.lowConfidence,
      threshold: response.threshold == null ? Afrihelp.RELEVANCE_THRESHOLD : response.threshold,
      topScore: response.topScore == null ? '' : response.topScore,
      timings: timings,
      filterFallback: !!response.filterFallback,
      mojoLinked: !!mojo.linked,
      mojoVia: mojo.via || '',
      replyIntent: response.replyIntent || null,
      intentSkipped: !!response.intentSkipped,
      intentOverride: !!response.intentOverride,
      agentState: response.agentState || '',
      intentFallback: !!response.intentFallback,
      repeat_guard: response.repeatGuard || 'off',
      productFix: !!response.productFix
    };
    if (response.draft) {
      var sources = (ui.help || []).map(function (article) { return article.title; });
      ui.drafts = [{
        label: displayStageLabel(response, chat),
        text: response.draft,
        sources: sources,
        instant: !!response.instant
      }];
    }
    ui.suggesting = false;
    showDrafts();
    releaseModel();
    flushPendingAssessRefresh();
  }

  document.addEventListener('click', function (event) {
    var el = event.target.closest('[data-act]');
    if (!el) return;
    var action = el.getAttribute('data-act');
    var id = el.getAttribute('data-id');
    var chat = S.chats[S.active];
    if (action === 'view') { ui.view = el.getAttribute('data-v'); render(); }
    else if (action === 'pick') {
      saveContext();
      S.active = +el.getAttribute('data-i');
      loadContext();
      mojoSnapshot = {};
      mojoLinkNote = '';
      save();
      render();
    }
    else if (action === 'theme') {
      settings.theme = activeTheme() === 'dark' ? 'light' : 'dark';
      persistSettings();
      applyTheme();
    }
    else if (action === 'check-scorecard') {
      runAssess();
    }
    else if (action === 'cancel-scorecard') {
      assessToken += 1;
      if (assessController) assessController.abort();
      stopAssessWatchdog();
      ui.assessing = false;
      ui.assessStatus = '';
      ui.assessError = 'Scorecard cancelled.';
      showAssess();
    }
    else if (action === 'intent-override') {
      var mode = el.getAttribute('data-mode');
      if (mode === 'signoff') setIntentOverride(chat, 'finished');
      else if (mode === 'ask') setIntentOverride(chat, 'thanks');
      else setIntentOverride(chat, 'new_question');
      clearClosing(chat);
      ui.stageRelock = { stage: '', replyAgainCount: 0, hint: false };
      save();
      render();
      if (ui.transcript && ui.transcript.ok) runSuggest();
    }
    else if (action === 'linkmojo') {
      readMojo().then(function (mojo) {
        var key = lastMojoClientKey || (mojo && mojo.clientKey) || '';
        function finishLink(clientKey, result, tabId) {
          var bound = bindMojoLink(clientKey, 'agent', tabId);
          if (!bound || !bound.ok) {
            toast((bound && bound.message) || 'Could not link: no chat id for this page. Open the chat in the Afrihost dashboard.');
            return;
          }
          if (result) mojoSnapshot = Afrihelp.mergeMojoSnapshot(mojoSnapshot, result);
          refreshMojoProfileAfterLink(bound.link);
          render();
          toast('Mojo linked');
        }
        if (!key) {
          chrome.tabs.query({ url: 'https://mojo.afrihost.com/*' }).then(function (tabs) {
            return preferMojoTab(tabs).then(function (tab) {
              if (!tab) return null;
              return chrome.tabs.sendMessage(tab.id, { type: 'read-mojo', includeNotes: !!settings.includeMojoNotes, salt: ensureSessionSalt() })
                .then(function (result) { return { result: result, tabId: tab.id }; });
            });
          }).then(function (payload) {
            var result = payload && payload.result;
            var clientKey = (result && (result.clientKey || (result.identity && result.identity.clientKey))) || '';
            if (!clientKey) {
              toast('Open a Mojo client page first');
              return;
            }
            finishLink(clientKey, result, payload && payload.tabId);
          }).catch(function () { toast('Open a Mojo client page first'); });
          return;
        }
        chrome.tabs.query({ url: ['https://web.whatsapp.com/*', 'https://whatsapp.afrihost.com/*'] }).then(function (tabs) {
          var tab = tabs.filter(function (item) { return item.active; })[0] || tabs[0];
          finishLink(key, null, tab && tab.id);
        }).catch(function () { finishLink(key, null, ''); });
      });
    }
    else if (action === 'copycheckin') {
      var quick = QUICK_MACROS.filter(function (item) { return item.id === id; })[0];
      if (quick) copy(quick.text);
    }
    else if (action === 'copydebug') {
      var report = debugReport();
      if (report) copy(report);
    }
    else if (action === 'bot-mine' || action === 'late-mine') {
      setBotBaseline(0);
    }
    else if (action === 'bot-all-ai' || action === 'late-ai') {
      var reader = Afrihelp.readers && Afrihelp.readers.afrihostDashboard;
      var outgoing = reader && ui.transcript
        ? reader.countOutgoing(ui.transcript.messages)
        : 0;
      setBotBaseline(outgoing);
    }
    else if (action === 'late-pick') {
      ui.baselinePick = true;
      ui.baselinePickChat = ui.transcript && ui.transcript.chatId ? String(ui.transcript.chatId) : '';
      render();
    }
    else if (action === 'late-mark') {
      setBotBaseline(Number(el.getAttribute('data-n')) || 0);
    }
    else if (action === 'procedure-prev' || action === 'procedure-next') {
      var moveId = activeChatId();
      var currentPin = moveId && procedurePins[moveId];
      if (currentPin && currentPin.pinned && Afrihelp.applyProcedureAction) {
        var moved = Afrihelp.applyProcedureAction(currentPin, {
          type: 'move',
          delta: action === 'procedure-next' ? 1 : -1
        });
        moved.manualClientCount = Afrihelp.clientMessageCount
          ? Afrihelp.clientMessageCount((ui.transcript && ui.transcript.messages) || [])
          : 0;
        procedurePins[moveId] = moved;
        ui.procedure = moved;
        runSuggest();
      }
    }
    else if (action === 'procedure-change') {
      ui.procedureChange = !ui.procedureChange;
      render();
    }
    else if (action === 'procedure-unpin') {
      var unpinId = activeChatId();
      if (unpinId) procedurePins[unpinId] = { declined: true };
      ui.procedure = null;
      ui.procedureChange = false;
      render();
    }
    else if (action === 'procedure-keep') {
      if (ui.procedure) ui.procedure.newTopic = false;
      var keepId = activeChatId();
      if (keepId && procedurePins[keepId]) procedurePins[keepId].newTopic = false;
      render();
    }
    else if (action === 'procedure-pick') {
      var pick = ui.procedure && ui.procedure.candidates && ui.procedure.candidates[+el.getAttribute('data-i')];
      if (pick && pick.url) {
        var pickId = activeChatId();
        if (pickId) delete procedurePins[pickId];
        ui.procedurePickUrl = pick.url;
        ui.procedureChange = false;
        runSuggest();
      }
    }
    else if (action === 'clear') {
      if (confirm('Clear this chat?')) {
        var clearedId = activeChatId();
        if (clearedId) delete mojoLinks[clearedId];
        clearProcedure(clearedId);
        mojoSnapshot = {};
        mojoLinkNote = '';
        S.chats[S.active] = freshChat(S.active);
        contexts[S.active] = emptyContext();
        ui.assessResult = null;
        ui.assessError = '';
        ui.assessStatus = '';
        ui.assessAgentCount = 0;
        loadContext();
        save();
        render();
      }
    } else if (action === 'copy') {
      var macro = S.macros.filter(function (item) { return item.id === id; })[0];
      if (macro) copy(macro.text);
    } else if (action === 'copydraft') {
      var draft = ui.drafts[+el.getAttribute('data-i')];
      if (draft) {
        copy(draft.text);
        var copyId = activeChatId();
        var copyPin = copyId && procedurePins[copyId];
        if (copyPin && copyPin.pinned && copyPin.stepKnown && Afrihelp.applyProcedureAction) {
          var copiedPin = Afrihelp.applyProcedureAction(copyPin, {
            type: 'copy',
            agentCount: Afrihelp.agentMessageCount
              ? Afrihelp.agentMessageCount((ui.transcript && ui.transcript.messages) || [])
              : 0
          });
          procedurePins[copyId] = copiedPin;
          ui.procedure = copiedPin;
        }
        if (clearInstruction(chat)) {
          save();
          render();
        }
      }
    } else if (action === 'readchat') { readChat(); }
    else if (action === 'suggest') {
      ui.pendingReplyAgain = true;
      runSuggest();
    }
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
      if (confirm('Reset macros and chat slots to the starter content?')) {
        S = defaults();
        clearMojoState();
        contexts = [emptyContext(), emptyContext(), emptyContext(), emptyContext(), emptyContext()];
        loadContext();
        save();
        render();
      }
    } else if (action === 'savesettings') {
      var nextSettings = readSettingsForm();
      if (!Afrihelp.isLocalModel(nextSettings.model) || (nextSettings.scorecardModel && !Afrihelp.isLocalModel(nextSettings.scorecardModel))) {
        toast(Afrihelp.CLOUD_REFUSAL);
        renderData();
        return;
      }
      settings = nextSettings;
      persistSettings();
      applyTheme();
      toast('Settings saved');
      renderData();
    } else if (action === 'checkollama') {
      settings = readSettingsForm();
      persistSettings();
      ui.connection = { pending: true, message: 'Checking Ollama…' };
      var statusNode = document.getElementById('ollamaStatus');
      if (statusNode) statusNode.innerHTML = connectionHtml();
      Afrihelp.checkOllama(settings).then(function (report) {
        ui.connection = report;
        renderData();
      }).catch(function (error) {
        ui.connection = { ok: false, message: error && error.message ? error.message : 'Connection check failed.' };
        renderData();
      });
    }
  });

  document.addEventListener('toggle', function (event) {
    if (event.target && event.target.id === 'moreTools') {
      settings.moreToolsOpen = !!event.target.open;
      persistSettings();
    }
  }, true);

  document.addEventListener('change', function (event) {
    var target = event.target;
    var chat = S.chats[S.active];
    if (target.id === 'imp' && target.files && target.files[0]) {
      var reader = new FileReader();
      reader.onload = function () {
        try {
          var imported = JSON.parse(reader.result);
          if (imported && imported.chats && imported.macros && imported.qa) {
            S = imported;
            if (!S.macros) S.macros = clone(MC);
            if (!S.qa) S.qa = clone(QA);
            delete S.playbook;
            S.chats = (S.chats || []).map(migrateChat);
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
    if (action === 'qa') {
      var qaId = target.getAttribute('data-id');
      chat.assessOverrides = chat.assessOverrides || {};
      var base = null;
      if (ui.assessResult && ui.assessResult.baseItems) {
        for (var bi = 0; bi < ui.assessResult.baseItems.length; bi++) {
          if (ui.assessResult.baseItems[bi].id === qaId) {
            base = ui.assessResult.baseItems[bi];
            break;
          }
        }
      }
      var meta = Afrihelp.SCORECARD_ITEMS[qaId] || {};
      if (target.checked) {
        chat.assessOverrides[qaId] = true;
      } else if (meta.judge === 'manual') {
        delete chat.assessOverrides[qaId];
      } else {
        chat.assessOverrides[qaId] = false;
      }
      chat.checks[qaId] = target.checked;
      if (ui.assessResult && ui.assessResult.baseItems) {
        ui.assessResult.items = Afrihelp.applyOverrides(ui.assessResult.baseItems, chat.assessOverrides);
        ui.assessResult.summary = Afrihelp.summarizeScorecard(ui.assessResult.items);
        ui.assessResult.summaryLine = Afrihelp.suggestionSummaryLine(Afrihelp.suggestionSummary(ui.assessResult.baseItems, chat.assessOverrides));
      }
      save();
      render();
    }
    else if (field === 'verified') {
      chat.verified = target.checked;
      save();
      render();
      if (ui.transcript && ui.transcript.ok) runSuggest();
    }
    else if (field === 'product') { chat.product = target.value; save(); render(); }
    else if (field === 'cancel') { chat.cancel = target.checked; save(); render(); }
    else if (field === 'pbf') { ui.pf = target.value; renderPbList(); }
    else if (field === 'mf') { ui.mf = target.value; renderMacros(); }
    else if (target.id === 'ollamaModelPick' && target.value) {
      var modelField = document.getElementById('ollamaModel');
      if (modelField) modelField.value = target.value;
      settings = readSettingsForm();
    }
    else if (target.id === 'scorecardModelPick') {
      var scorecardField = document.getElementById('scorecardModel');
      if (scorecardField) scorecardField.value = target.value;
      settings = readSettingsForm();
    }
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
    } else if (field === 'status') { chat.status = target.value; save(); }
    else if (field === 'instruction') { chat.instruction = target.value; save(); }
    else if (field === 'pbq') { ui.q = target.value; renderPbList(); }
    else if (field === 'warnMin') {
      var minutes = parseInt(target.value, 10);
      if (minutes > 0) { S.warnMin = minutes; save(); }
    }
  });

  chrome.runtime.onMessage.addListener(function (message) {
    if (!message || !S) return undefined;
    if (message.type === 'chat-updated') {
      applyTranscript(message.chat);
      return undefined;
    }
    if (message.type === 'mojo-updated') {
      ingestMojoResult(message.mojo);
      if (ui.view === 'chats') {
        var status = document.getElementById('mojoLinkStatus');
        if (status) {
          var wrap = document.createElement('div');
          wrap.innerHTML = mojoStatusHtml();
          if (wrap.firstChild) status.replaceWith(wrap.firstChild);
        }
      }
      return undefined;
    }
    return undefined;
  });

  window.addEventListener('pagehide', function () {
    clearMojoState();
  });

  async function boot() {
    ensureSessionSalt();
    await chrome.storage.local.remove('geminiApiKey');
    var stored = await chrome.storage.local.get(['chatHelper', 'ollamaModel', 'afrihelpSettings']);
    var rawSettings = stored.afrihelpSettings || {};
    if (!rawSettings.model && stored.ollamaModel) rawSettings.model = stored.ollamaModel;
    settings = normaliseSettings(rawSettings);
    applyTheme();
    if (stored.chatHelper && stored.chatHelper.chats && stored.chatHelper.macros && stored.chatHelper.qa) {
      S = stored.chatHelper;
      delete S.playbook;
    } else {
      S = defaults();
    }
    S.chats = (S.chats || []).map(migrateChat);
    while (S.chats.length < 5) S.chats.push(freshChat(S.chats.length));
    S.qa = clone(QA);
    if (!S.macros) S.macros = clone(MC);
    ['m17', 'm18'].forEach(function (macroId) {
      if (S.macros.some(function (macro) { return macro.id === macroId; })) return;
      var found = MC.filter(function (macro) { return macro.id === macroId; })[0];
      if (found) S.macros.push(clone(found));
    });
    var oldHold = 'Please bear with me for a moment while I check [what you are checking]. This should take about [time].';
    S.macros.forEach(function (macro) {
      if (macro.id === 'm4' && macro.text === oldHold) macro.text = 'Please bear with me for a moment while I check this.';
    });
    save();
    render();
    ensureContexts();
  }

  boot().catch(function (error) {
    $('#app').textContent = error && error.message ? error.message : 'Chat Helper could not start.';
  });
})();
