(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var MAX_AGENT = 40;
  var MAX_CHARS = 1800;
  var EVIDENCE_SHOW = 80;
  var CLIENT_CTX = 120;
  var GROUP_PREDICT = 150;
  var RETRY_PREDICT = 120;
  var VERIFY_PREDICT = 30;
  var ITEM_PREDICT = 20;
  var WINDOW_CLIP = 200;
  var CLOSING_EVIDENCE = 3;

  var GROUPS = {
    opening: [
      'empathy',
      'delay_cue',
      'retention',
      'validate_client_product'
    ],
    troubleshooting: [
      'probing',
      'solution',
      'first_contact_resolution'
    ],
    closing: [
      'further_assistance',
      'salutation'
    ]
  };

  var CODE_ITEMS = ['mojo_profile', 'periodic_check_in'];
  var MANUAL_ITEMS = ['technical_accuracy', 'explain_break_down', 'anticipate_questions'];
  var MODEL_ITEMS = [
    'empathy', 'delay_cue', 'probing', 'solution', 'first_contact_resolution',
    'further_assistance', 'salutation', 'retention', 'validate_client_product'
  ];

  var ITEM_META = {
    mojo_profile: {
      group: 'opening',
      judge: 'code',
      label: 'Open Mojo profile',
      qa: 'Opened the Mojo profile for this chat (link matched or set by the agent).'
    },
    validate_client_product: {
      group: 'opening',
      judge: 'model',
      label: 'Validate client and product',
      qa: 'Validated the client information and the product, to target the right product.'
    },
    empathy: {
      group: 'opening',
      judge: 'model',
      label: 'Show empathy',
      qa: 'Showed empathy, built mutual trust and understanding.'
    },
    delay_cue: {
      group: 'opening',
      judge: 'model',
      label: 'Cue before a delay',
      qa: 'Politely cued the client before a delay (for example bear with me while I check).'
    },
    periodic_check_in: {
      group: 'opening',
      judge: 'code',
      label: 'Check in',
      qa: 'Checked in periodically after a delay cue (next agent message within 5 minutes).'
    },
    retention: {
      group: 'opening',
      judge: 'model',
      label: 'Retention',
      qa: 'The client asked to cancel their own service. The agent found out why and tried to retain them.'
    },
    technical_accuracy: {
      group: 'troubleshooting',
      judge: 'manual',
      label: 'Technical accuracy',
      qa: 'Product and technical accuracy (agent ticks this).'
    },
    explain_break_down: {
      group: 'troubleshooting',
      judge: 'manual',
      label: 'Explain the problem',
      qa: 'Explained and broke the problem down accurately (agent ticks this).'
    },
    probing: {
      group: 'troubleshooting',
      judge: 'model',
      label: 'Probe and diagnose',
      qa: 'Probing and diagnosing: a line of questioning to reach certainty.'
    },
    solution: {
      group: 'troubleshooting',
      judge: 'model',
      label: 'Give a solution',
      qa: 'Solution is appropriate and relevant.'
    },
    first_contact_resolution: {
      group: 'troubleshooting',
      judge: 'model',
      label: 'First-contact resolution',
      qa: 'Aimed for first-contact resolution.'
    },
    anticipate_questions: {
      group: 'troubleshooting',
      judge: 'manual',
      label: 'Anticipate questions',
      qa: 'Anticipated and answered the client’s next questions (agent ticks this).'
    },
    further_assistance: {
      group: 'closing',
      judge: 'model',
      label: 'Further assistance',
      qa: 'Asked whether the client needs anything else (for example is there anything else I can help with). A greeting that asks how they can help at the start is not further assistance.'
    },
    salutation: {
      group: 'closing',
      judge: 'model',
      label: 'Closing salutation',
      qa: 'Ended the conversation politely with a goodbye (for example take care, have a nice day, thank you for contacting us as a closing). A greeting or asking how they can help is not a closing salutation.'
    }
  };

  var ADVICE = {
    empathy: 'Show empathy for the problem before you dig into steps.',
    delay_cue: 'Tell the client you need a moment before you go quiet.',
    periodic_check_in: 'After a delay cue, send a short check-in within five minutes.',
    retention: 'Ask why they want to cancel and offer a fix before you close.',
    validate_client_product: 'Confirm the client and the product this chat is about.',
    mojo_profile: 'Open Mojo for this client and link the page to this chat.',
    probing: 'Ask a clear diagnostic question before you give the fix.',
    solution: 'Give a concrete next step that matches the product.',
    first_contact_resolution: 'Finish the fix in this chat if you can, or say what happens next.',
    further_assistance: 'Ask if there is anything else you can help with.',
    salutation: 'End with a short thank-you and goodbye.',
    technical_accuracy: 'Tick this yourself when the technical facts are right.',
    explain_break_down: 'Tick this yourself when you explained the cause clearly.',
    anticipate_questions: 'Tick this yourself when you answered the likely next question.'
  };

  var ALL_IDS = Object.keys(ITEM_META);

  function hhmmOf(time) {
    var text = String(time || '').trim();
    var match = /\b(\d{1,2}):(\d{2})\b/.exec(text);
    if (!match) return '';
    var hour = parseInt(match[1], 10);
    var minute = parseInt(match[2], 10);
    if (!isFinite(hour) || !isFinite(minute) || hour > 23 || minute > 59) return '';
    var ampm = /\b(am|pm)\b/i.exec(text);
    if (ampm) {
      var tag = ampm[1].toLowerCase();
      if (tag === 'pm' && hour < 12) hour += 12;
      if (tag === 'am' && hour === 12) hour = 0;
    }
    return (hour < 10 ? '0' : '') + hour + ':' + (minute < 10 ? '0' : '') + minute;
  }

  function minutesOf(hhmm) {
    var match = /^(\d{2}):(\d{2})$/.exec(String(hhmm || ''));
    if (!match) return null;
    return parseInt(match[1], 10) * 60 + parseInt(match[2], 10);
  }

  function withinFiveMinutes(startHhmm, endHhmm) {
    var a = minutesOf(startHhmm);
    var b = minutesOf(endHhmm);
    if (a == null || b == null) return null;
    var delta = b - a;
    if (delta < 0) delta += 24 * 60;
    return delta <= 5;
  }

  function clip(text, max) {
    var value = String(text == null ? '' : text).replace(/\s+/g, ' ').trim();
    if (root.Afrihelp.redact) value = root.Afrihelp.redact(value);
    if (max && value.length > max) value = value.slice(0, max);
    return value;
  }

  function precedingClient(messages, index) {
    for (var i = index - 1; i >= 0; i--) {
      var item = messages[i];
      if (!item || item.system) continue;
      if (item.from === 'client') return clip(item.text, CLIENT_CTX);
    }
    return '';
  }

  function collectAgentEvidence(messages, options) {
    options = options || {};
    var maxMessages = options.maxMessages || MAX_AGENT;
    var maxChars = options.maxChars || MAX_CHARS;
    var list = messages || [];
    var agents = [];
    for (var i = 0; i < list.length; i++) {
      var message = list[i];
      if (!message || message.from !== 'you' || message.system || message.keepalive) continue;
      agents.push({
        message: message,
        index: i,
        clientBefore: precedingClient(list, i)
      });
    }
    if (agents.length > maxMessages) agents = agents.slice(-maxMessages);

    var evidence = agents.map(function (entry, offset) {
      return {
        id: 'A' + (offset + 1),
        time: hhmmOf(entry.message.time),
        text: clip(entry.message.text, 400),
        clientBefore: entry.clientBefore,
        index: entry.index
      };
    });

    function packSize(items) {
      var size = 0;
      items.forEach(function (item) {
        size += item.id.length + item.time.length + item.text.length + item.clientBefore.length + 24;
      });
      return size;
    }

    while (evidence.length > 1 && packSize(evidence) > maxChars) {
      var first = evidence[0];
      if (first.text.length > 40) {
        first.text = first.text.slice(0, Math.max(20, Math.floor(first.text.length * 0.7)));
      } else {
        evidence.shift();
        evidence.forEach(function (item, offset) {
          item.id = 'A' + (offset + 1);
        });
      }
    }
    while (evidence.length && packSize(evidence) > maxChars) {
      evidence.shift();
      evidence.forEach(function (item, offset) {
        item.id = 'A' + (offset + 1);
      });
    }

    return {
      evidence: evidence,
      ids: evidence.map(function (item) { return item.id; }),
      charCount: packSize(evidence),
      capped: agents.length > maxMessages || packSize(evidence) <= maxChars
    };
  }

  function formatEvidenceBlock(evidence) {
    if (!evidence.length) return '(no agent messages)';
    return evidence.map(function (item) {
      var time = item.time ? item.time : '--:--';
      var before = item.clientBefore ? item.clientBefore : '(none)';
      return item.id + ' [' + time + '] client before: "' + before + '"\nAgent: ' + item.text;
    }).join('\n\n');
  }

  function knownIdSet(ids) {
    var set = {};
    (ids || []).forEach(function (id) { set[id] = true; });
    return set;
  }

  function parseItemsJson(text) {
    var raw = String(text || '').trim();
    if (!raw) throw new Error('empty');
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    if (start === -1 || end === -1 || end < start) throw new Error('no-json');
    var parsed = JSON.parse(raw.slice(start, end + 1));
    if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.items)) throw new Error('shape');
    return parsed.items;
  }

  function validateModelItems(groupIds, replyText, evidenceIds) {
    var allowed = knownIdSet(groupIds);
    var evidence = knownIdSet(evidenceIds);
    var items;
    try {
      items = parseItemsJson(replyText);
    } catch (error) {
      return { ok: false, retry: true, items: [] };
    }

    var byId = {};
    var unknown = false;
    items.forEach(function (entry) {
      if (!entry || typeof entry !== 'object') return;
      var id = String(entry.id || '');
      if (!allowed[id]) {
        unknown = true;
        return;
      }
      var verdict = String(entry.verdict || '').toLowerCase();
      var cite = String(entry.evidence || '').trim().toUpperCase();
      if (verdict !== 'met' && verdict !== 'missing' && verdict !== 'na') {
        byId[id] = { id: id, verdict: 'unsure', evidence: '', reason: 'bad-verdict' };
        return;
      }
      if (verdict === 'na' && id !== 'retention') {
        byId[id] = { id: id, verdict: 'unsure', evidence: '', reason: 'na-not-allowed' };
        return;
      }
      if (verdict === 'met') {
        if (!cite || !evidence[cite]) {
          byId[id] = { id: id, verdict: 'unsure', evidence: cite || '', reason: 'bad-evidence' };
          return;
        }
        byId[id] = { id: id, verdict: 'met', evidence: cite, reason: '' };
        return;
      }
      byId[id] = { id: id, verdict: verdict, evidence: cite && evidence[cite] ? cite : '', reason: '' };
    });

    if (unknown && !Object.keys(byId).length) {
      return { ok: false, retry: true, items: [] };
    }

    var out = (groupIds || []).map(function (id) {
      if (byId[id]) return byId[id];
      return { id: id, verdict: 'unsure', evidence: '', reason: 'missing-from-reply' };
    });
    return { ok: true, retry: false, items: out };
  }

  function unsureGroup(groupIds) {
    return (groupIds || []).map(function (id) {
      return { id: id, verdict: 'unsure', evidence: '', reason: 'model-failed' };
    });
  }

  function groupPrompt(groupName, ids, evidenceBlock, extras) {
    extras = extras || {};
    var lines = [
      'You grade a WhatsApp support chat against QA items.',
      'Group: ' + groupName + '.',
      'Answer met only if an agent message clearly does it and cite that message.',
      'If you are not sure, answer missing.',
      'Reply with JSON only: {"items":[{"id":"empathy","verdict":"met|missing|na","evidence":"A3"}]}',
      'Use only these ids: ' + ids.join(', ') + '.',
      'Do not answer na. Cite evidence as A1, A2, … from the agent messages. Never cite bot or client lines.'
    ];
    if (groupName === 'Closing') {
      lines.push('Judge only the agent messages listed below (the last few).');
      lines.push('salutation: met only if one message ends the conversation politely (goodbye, take care, have a nice day). A greeting or "how may I help" is not a salutation.');
      lines.push('further_assistance: met only if one message asks whether the client needs anything else. A first greeting is not further assistance.');
    }
    if (extras.accountVerified != null) {
      lines.push('Account verified toggle: ' + (extras.accountVerified ? 'yes' : 'no') + '.');
    }
    lines.push('QA wording:');
    ids.forEach(function (id) {
      var meta = ITEM_META[id];
      if (meta) lines.push('- ' + id + ': ' + meta.qa);
    });
    lines.push('Agent messages (evidence):');
    lines.push(evidenceBlock);
    return lines.join('\n');
  }

  function shorterPrompt(groupName, ids, evidenceBlock) {
    return [
      'Grade these QA ids: ' + ids.join(', ') + '.',
      'JSON only: {"items":[{"id":"…","verdict":"met|missing","evidence":"A1"}]}',
      'met needs a real An cite. Else missing. Do not answer na.',
      'Group ' + groupName + ' messages:',
      evidenceBlock
    ].join('\n');
  }

  function parseSupportsJson(text) {
    var raw = String(text || '').trim();
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    if (start === -1 || end === -1 || end < start) throw new Error('no-json');
    var parsed = JSON.parse(raw.slice(start, end + 1));
    if (!parsed || typeof parsed !== 'object' || typeof parsed.supports !== 'boolean') throw new Error('shape');
    return !!parsed.supports;
  }

  function parseYesNoJson(text) {
    var raw = String(text || '').trim();
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    if (start !== -1 && end > start) {
      try {
        var parsed = JSON.parse(raw.slice(start, end + 1));
        if (parsed && typeof parsed.yes === 'boolean') return parsed.yes;
        if (parsed && typeof parsed.cancel === 'boolean') return parsed.cancel;
      } catch (error) {}
    }
    var lower = raw.toLowerCase();
    if (/^\s*y(es)?\b/.test(lower) || /"yes"\s*:\s*true/.test(lower)) return true;
    if (/^\s*n(o)?\b/.test(lower) || /"yes"\s*:\s*false/.test(lower)) return false;
    throw new Error('bad-yesno');
  }

  function groupSchema(ids) {
    return {
      type: 'object',
      properties: {
        items: {
          type: 'array',
          items: {
            type: 'object',
            properties: {
              id: { type: 'string', enum: (ids || []).slice() },
              verdict: { type: 'string', enum: ['met', 'missing', 'na'] },
              evidence: { type: 'string' }
            },
            required: ['id', 'verdict']
          }
        }
      },
      required: ['items']
    };
  }

  function supportsSchema() {
    return {
      type: 'object',
      properties: { supports: { type: 'boolean' } },
      required: ['supports']
    };
  }

  function yesNoSchema() {
    return {
      type: 'object',
      properties: { yes: { type: 'boolean' } },
      required: ['yes']
    };
  }

  async function assessFormat(schema) {
    if (root.Afrihelp.structuredFormat) return root.Afrihelp.structuredFormat(schema);
    return schema || 'json';
  }

  async function verifyMetEvidence(settings, item, evidence, onProgress) {
    if (!item || item.verdict !== 'met' || !item.evidence) return item;
    var meta = ITEM_META[item.id];
    if (!meta || meta.judge !== 'model') return item;
    var snippet = evidenceSnippet(evidence, item.evidence);
    if (!snippet) {
      return { id: item.id, verdict: 'unsure', evidence: item.evidence, reason: 'verify-no-snippet', note: item.note || '' };
    }
    if (onProgress) onProgress('Checking citation for ' + (meta.label || item.id) + '…');
    var prompt = [
      'QA item definition: ' + meta.qa,
      'Cited agent message: "' + snippet + '"',
      'Does this one message clearly satisfy the QA item?',
      'Reply with JSON only: {"supports":true} or {"supports":false}'
    ].join('\n');
    try {
      var result = await root.Afrihelp.callOllama(Object.assign({}, settings, {
        temperature: 0,
        num_predict: VERIFY_PREDICT,
        format: await assessFormat(supportsSchema()),
        stream: false,
        allowEmpty: true
      }), 'Answer with JSON only.', prompt);
      var supports = parseSupportsJson(result && result.text);
      if (!supports) {
        return {
          id: item.id,
          verdict: 'unsure',
          evidence: item.evidence,
          reason: 'verify-rejected',
          note: 'Citation did not support the claim'
        };
      }
      return item;
    } catch (error) {
      return {
        id: item.id,
        verdict: 'unsure',
        evidence: item.evidence,
        reason: 'verify-failed',
        note: 'Could not verify the citation'
      };
    }
  }

  function clientMessageBlock(messages, maxChars) {
    maxChars = maxChars || 800;
    var lines = [];
    var size = 0;
    (messages || []).forEach(function (message) {
      if (!message || message.from !== 'client' || message.system) return;
      var text = clip(message.text, 200);
      if (!text) return;
      var line = 'Client: ' + text;
      if (size + line.length + 1 > maxChars) return;
      lines.push(line);
      size += line.length + 1;
    });
    return lines.join('\n') || '(none)';
  }

  async function clientWantsCancel(settings, messages, onProgress) {
    if (onProgress) onProgress('Checking cancel intent…');
    var prompt = [
      'Did the client ask to cancel or leave Afrihost?',
      'A yes to some other question is not a cancel request.',
      'Reply with JSON only: {"yes":true} or {"yes":false}',
      'Client messages:',
      clientMessageBlock(messages)
    ].join('\n');
    try {
      var result = await root.Afrihelp.callOllama(Object.assign({}, settings, {
        temperature: 0,
        num_predict: VERIFY_PREDICT,
        format: await assessFormat(yesNoSchema()),
        stream: false,
        allowEmpty: true
      }), 'Answer with JSON only.', prompt);
      return parseYesNoJson(result && result.text);
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      return false;
    }
  }

  function evidenceStats(messages, evidence) {
    var agent = 0;
    var client = 0;
    var bot = 0;
    (messages || []).forEach(function (message) {
      if (!message || message.system || message.keepalive) return;
      if (message.from === 'you') agent += 1;
      else if (message.from === 'client') client += 1;
      else if (message.from === 'bot') bot += 1;
    });
    return {
      agentAssessed: (evidence || []).length,
      agentTotal: agent,
      botSkipped: bot,
      clientCount: client
    };
  }

  function seenLine(stats) {
    stats = stats || {};
    return 'Assessed ' + (stats.agentAssessed || 0) + ' agent messages. ' +
      (stats.botSkipped || 0) + ' earlier outgoing messages were treated as the AI intake and not counted. ' +
      (stats.clientCount || 0) + ' client messages were used as context.';
  }

  function assessMojoProfile(input) {
    var link = input && input.mojoLink;
    var status = input && input.mojoLinkStatus;
    if (status === 'matched' || (link && (link.via === 'matched' || link.via === 'agent' || link.via === 'id' || link.via === 'email' || link.via === 'phone'))) {
      var via = (link && link.via) || status || 'matched';
      return {
        id: 'mojo_profile',
        verdict: 'met',
        evidence: '',
        reason: '',
        note: 'Linked via ' + via
      };
    }
    return {
      id: 'mojo_profile',
      verdict: 'missing',
      evidence: '',
      reason: '',
      note: 'No Mojo page linked for this chat'
    };
  }

  // cue: string id (legacy = treat as met) or { verdict, evidence }
  function assessPeriodicCheckIn(cue, evidence) {
    var cueVerdict = 'missing';
    var delayCueId = '';
    if (cue && typeof cue === 'object') {
      cueVerdict = String(cue.verdict || 'missing').toLowerCase();
      delayCueId = String(cue.evidence || '');
    } else {
      delayCueId = String(cue || '');
      cueVerdict = delayCueId ? 'met' : 'missing';
    }

    if (cueVerdict === 'unsure') {
      return {
        id: 'periodic_check_in',
        verdict: 'unsure',
        evidence: delayCueId || '',
        reason: 'delay-cue-unsure',
        note: 'Delay cue was not sure, so check-in cannot be graded'
      };
    }
    if (cueVerdict === 'missing' || cueVerdict === 'na') {
      return {
        id: 'periodic_check_in',
        verdict: 'na',
        evidence: '',
        reason: '',
        note: 'No delay cue to check against'
      };
    }
    if (cueVerdict === 'met' && !delayCueId) {
      var timed = evidence || [];
      if (timed.length < 2) {
        return {
          id: 'periodic_check_in',
          verdict: 'missing',
          evidence: '',
          reason: '',
          note: 'No later agent message after the delay cue'
        };
      }
      var worstGap = 0;
      var missingTime = false;
      for (var g = 0; g < timed.length - 1; g++) {
        if (!timed[g].time || !timed[g + 1].time) {
          missingTime = true;
          break;
        }
        var gapOk = withinFiveMinutes(timed[g].time, timed[g + 1].time);
        if (gapOk === false) worstGap = Math.max(worstGap, 6);
      }
      if (missingTime) {
        return {
          id: 'periodic_check_in',
          verdict: 'manual',
          evidence: '',
          reason: 'missing-times',
          note: 'Message times missing; tick this yourself'
        };
      }
      return {
        id: 'periodic_check_in',
        verdict: worstGap > 5 ? 'missing' : 'met',
        evidence: timed[timed.length - 1].id,
        reason: '',
        note: worstGap > 5 ? 'A later agent message was more than 5 minutes after the previous one' : 'Agent messages stayed within 5 minutes'
      };
    }
    if (!delayCueId) {
      return {
        id: 'periodic_check_in',
        verdict: 'na',
        evidence: '',
        reason: '',
        note: 'No delay cue to check against'
      };
    }

    var list = evidence || [];
    var cueIndex = -1;
    for (var i = 0; i < list.length; i++) {
      if (list[i].id === delayCueId) {
        cueIndex = i;
        break;
      }
    }
    if (cueIndex === -1) {
      return {
        id: 'periodic_check_in',
        verdict: 'unsure',
        evidence: '',
        reason: 'delay-cue-missing',
        note: 'Delay cue cite was not found'
      };
    }
    var next = list[cueIndex + 1];
    if (!next) {
      return {
        id: 'periodic_check_in',
        verdict: 'missing',
        evidence: delayCueId,
        reason: '',
        note: 'No later agent message after the delay cue'
      };
    }
    if (!list[cueIndex].time || !next.time) {
      return {
        id: 'periodic_check_in',
        verdict: 'manual',
        evidence: next.id,
        reason: 'missing-times',
        note: 'Message times missing; tick this yourself'
      };
    }
    var ok = withinFiveMinutes(list[cueIndex].time, next.time);
    if (ok == null) {
      return {
        id: 'periodic_check_in',
        verdict: 'manual',
        evidence: next.id,
        reason: 'missing-times',
        note: 'Message times missing; tick this yourself'
      };
    }
    return {
      id: 'periodic_check_in',
      verdict: ok ? 'met' : 'missing',
      evidence: next.id,
      reason: '',
      note: ok ? 'Next agent message within 5 minutes' : 'Next agent message later than 5 minutes'
    };
  }

  function manualItems() {
    return MANUAL_ITEMS.map(function (id) {
      return {
        id: id,
        verdict: 'manual',
        evidence: '',
        reason: '',
        note: 'Agent ticks this'
      };
    });
  }

  function evidenceSnippet(evidence, id) {
    for (var i = 0; i < (evidence || []).length; i++) {
      if (evidence[i].id === id) return clip(evidence[i].text, EVIDENCE_SHOW);
    }
    return '';
  }

  function applyOverrides(items, overrides) {
    overrides = overrides || {};
    return (items || []).map(function (item) {
      var copy = {
        id: item.id,
        verdict: item.verdict,
        evidence: item.evidence || '',
        reason: item.reason || '',
        note: item.note || '',
        snippet: item.snippet || '',
        windowNote: item.windowNote || '',
        considered: item.considered || '',
        overridden: false
      };
      if (!Object.prototype.hasOwnProperty.call(overrides, item.id)) return copy;
      var flag = overrides[item.id];
      if (flag === true || flag === 'met') {
        copy.verdict = 'met';
        copy.overridden = true;
        copy.note = 'Overridden by agent';
      } else if (flag === false || flag === 'missing') {
        copy.verdict = 'missing';
        copy.overridden = true;
        copy.note = 'Overridden by agent';
      } else if (flag === 'na' && item.id === 'retention') {
        copy.verdict = 'na';
        copy.overridden = true;
        copy.note = 'Overridden by agent';
      }
      return copy;
    });
  }

  function summarizeScorecard(items) {
    var counted = (items || []).filter(function (item) {
      return item.verdict !== 'na' && item.verdict !== 'manual';
    });
    var met = counted.filter(function (item) { return item.verdict === 'met'; });
    var missing = counted.filter(function (item) { return item.verdict === 'missing' || item.verdict === 'unsure'; });
    var manual = (items || []).filter(function (item) { return ITEM_META[item.id] && ITEM_META[item.id].judge === 'manual'; });
    return {
      metCount: met.length,
      totalCount: counted.length,
      missing: missing.map(function (item) {
        return {
          id: item.id,
          label: (ITEM_META[item.id] && ITEM_META[item.id].label) || item.id,
          advice: ADVICE[item.id] || '',
          verdict: item.verdict
        };
      }),
      manual: manual.map(function (item) {
        return {
          id: item.id,
          label: (ITEM_META[item.id] && ITEM_META[item.id].label) || item.id
        };
      })
    };
  }

  function suggestionSummary(items, overrides) {
    overrides = overrides || {};
    var looks = 0;
    var counted = 0;
    var confirmed = 0;
    (items || []).forEach(function (item) {
      var meta = ITEM_META[item.id] || {};
      if (item.verdict === 'na') return;
      if (meta.judge === 'manual') return;
      counted += 1;
      var codeFact = meta.judge === 'code';
      var agentYes = overrides[item.id] === true || overrides[item.id] === 'met';
      if (codeFact) {
        if (item.verdict === 'met' || agentYes) {
          looks += 1;
          confirmed += 1;
        }
        return;
      }
      if (item.verdict === 'met') looks += 1;
      if (agentYes) confirmed += 1;
    });
    return { looks: looks, counted: counted, confirmed: confirmed };
  }

  function suggestionSummaryLine(summary) {
    summary = summary || { looks: 0, counted: 0, confirmed: 0 };
    return 'Looks like ' + summary.looks + ' of ' + summary.counted + '. You have confirmed ' + summary.confirmed + '.';
  }

  function simpleSummaryLine(summary) {
    summary = summary || { metCount: 0, totalCount: 0, missing: [], manual: [] };
    var missingLabels = (summary.missing || []).map(function (item) { return item.label; });
    var manualLabels = (summary.manual || []).map(function (item) { return item.label; });
    var line = 'Scorecard: ' + summary.metCount + ' of ' + summary.totalCount + ' met.';
    if (missingLabels.length) line += ' Missing: ' + missingLabels.join(', ') + '.';
    else line += ' Nothing missing from the auto checks.';
    if (manualLabels.length) line += ' You tick: ' + manualLabels.join(', ') + '.';
    return line;
  }

  async function callGroup(settings, groupName, ids, evidenceBlock, extras, onProgress) {
    if (onProgress) onProgress('Checking ' + groupName + '…');
    var system = 'You are a strict QA grader. Reply with JSON only.';
    var prompt = groupPrompt(groupName, ids, evidenceBlock, extras);
    var schema = groupSchema(ids);
    var first = await root.Afrihelp.callOllama(Object.assign({}, settings, {
      temperature: 0,
      num_predict: GROUP_PREDICT,
      format: await assessFormat(schema),
      stream: false,
      allowEmpty: true
    }), system, prompt);
    var validated = validateModelItems(ids, first && first.text, extras.evidenceIds || []);
    if (validated.ok) return { items: validated.items, timings: first.timings || {}, retries: 0 };

    if (onProgress) onProgress('Retrying ' + groupName + '…');
    var retry = await root.Afrihelp.callOllama(Object.assign({}, settings, {
      temperature: 0,
      num_predict: RETRY_PREDICT,
      format: await assessFormat(schema),
      stream: false,
      allowEmpty: true
    }), system, shorterPrompt(groupName, ids, evidenceBlock));
    validated = validateModelItems(ids, retry && retry.text, extras.evidenceIds || []);
    if (validated.ok) return { items: validated.items, timings: retry.timings || {}, retries: 1 };
    return { items: unsureGroup(ids), timings: retry.timings || first.timings || {}, retries: 1 };
  }

  function answerSchema() {
    return {
      type: 'object',
      properties: {
        answer: { type: 'string', enum: ['yes', 'no', 'unclear'] }
      },
      required: ['answer']
    };
  }

  function parseAnswerJson(text) {
    var raw = String(text || '').trim();
    if (!raw) throw new Error('empty');
    var start = raw.indexOf('{');
    var end = raw.lastIndexOf('}');
    if (start === -1 || end === -1 || end < start) throw new Error('no-json');
    var parsed = JSON.parse(raw.slice(start, end + 1));
    var answer = String(parsed && parsed.answer || '').toLowerCase().trim();
    if (answer !== 'yes' && answer !== 'no' && answer !== 'unclear') throw new Error('bad-answer');
    return answer;
  }

  function agentTurns(messages) {
    return collectAgentEvidence(messages).evidence.map(function (item) {
      return {
        id: item.id,
        index: item.index,
        time: item.time,
        text: clip(item.text, WINDOW_CLIP),
        rawText: item.text
      };
    });
  }

  function firstClientIndex(messages) {
    var list = messages || [];
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].from === 'client' && list[i].text && !list[i].system) return i;
    }
    return -1;
  }

  function problemClientLine(messages) {
    var list = messages || [];
    var first = firstClientIndex(list);
    if (first === -1) return '';
    for (var i = first; i < list.length; i++) {
      var message = list[i];
      if (!message || message.from !== 'client' || message.system) continue;
      var text = clip(message.text, WINDOW_CLIP);
      if (text && text !== '[client sent an image]') return text;
    }
    return clip(list[first].text, WINDOW_CLIP);
  }

  function windowNoteFor(id, count) {
    if (id === 'salutation') return 'Based on your last message.';
    if (id === 'further_assistance' || id === 'first_contact_resolution') {
      return 'Based on your last ' + Math.min(3, count || 0) + ' messages.';
    }
    if (id === 'empathy') return 'Based on the first agent messages after the client stated the problem.';
    if (id === 'delay_cue') return 'Based on the most recent agent messages.';
    if (id === 'probing') return 'Based on the agent messages before the later replies.';
    if (id === 'validate_client_product') return 'Based on the agent messages, the Mojo link, and Account verified.';
    if (id === 'retention') return 'Based on the agent messages after the cancel request.';
    return 'Based on the agent messages considered.';
  }

  function shortSnippet(window) {
    for (var i = 0; i < (window || []).length; i++) {
      var text = clip(window[i].rawText || window[i].text, 0);
      if (text && text.length <= EVIDENCE_SHOW) return text;
    }
    if (window && window[0]) return clip(window[0].rawText || window[0].text, EVIDENCE_SHOW);
    return '';
  }

  function itemWindow(id, messages) {
    var agents = agentTurns(messages);
    var problemAt = firstClientIndex(messages);
    var afterProblem = agents.filter(function (item) {
      return problemAt === -1 || item.index > problemAt;
    });
    var window = [];
    var client = '';
    if (id === 'empathy') {
      window = afterProblem.slice(0, 3);
      client = problemClientLine(messages);
    } else if (id === 'delay_cue' || id === 'solution' || id === 'retention' || id === 'validate_client_product') {
      window = agents.slice(-8);
      client = problemClientLine(messages);
    } else if (id === 'probing') {
      window = agents.slice(0, 5);
      client = problemClientLine(messages);
    } else if (id === 'salutation') {
      window = agents.slice(-1);
    } else {
      window = agents.slice(-CLOSING_EVIDENCE);
    }
    return {
      messages: window,
      client: client,
      ids: window.map(function (item) { return item.id; }),
      note: windowNoteFor(id, window.length)
    };
  }

  function formatItemWindow(window) {
    var lines = [];
    if (window.client) lines.push('Client: ' + window.client);
    (window.messages || []).forEach(function (item) {
      lines.push('Agent: ' + item.text);
    });
    return lines.join('\n') || '(no agent messages)';
  }

  var ITEM_QUESTIONS = {
    empathy: {
      positive: 'Does any agent message show understanding of the client\'s problem or feelings?',
      negative: 'Is it true that none of these messages show understanding of the client\'s problem or feelings?'
    },
    delay_cue: {
      positive: 'Does any agent message tell the client the agent needs a moment before answering? A reply that already explains the problem or gives a step is not asking the client to wait.',
      negative: 'Is it true that none of these messages tell the client the agent needs a moment before answering?'
    },
    probing: {
      positive: 'Does any agent message ask the client what they can see, which lights or errors they have, when it started, or what they already tried?',
      negative: 'Is it true that none of these messages ask the client what they can see, which lights or errors they have, when it started, or what they already tried?'
    },
    solution: {
      positive: 'Does any agent message tell the client how to fix the problem, or explain what is causing it?',
      negative: 'Is it true that none of these messages tell the client how to fix the problem, and none explain what is causing it?'
    },
    first_contact_resolution: {
      positive: 'Do these messages finish the client\'s request, or say what will happen next?',
      negative: 'Is it true that these messages do not finish the client\'s request and do not say what will happen next?'
    },
    further_assistance: {
      positive: 'Does any agent message ask the client whether they need help with anything else? A greeting that offers help at the start is not that question.',
      negative: 'Is it true that none of these messages ask the client whether they need help with anything else?'
    },
    salutation: {
      positive: 'Is this last agent message a closing goodbye, said when the conversation is finished?',
      negative: 'Is it true that this last agent message is not a closing goodbye?'
    },
    validate_client_product: {
      positive: 'Does any agent message confirm which product or account this chat is about?',
      negative: 'Is it true that none of these messages confirm which product or account this chat is about?'
    },
    retention: {
      positive: 'Did the agent ask why the client wants to cancel or offer a way to keep the service?',
      negative: 'Is it true that the agent did not ask why the client wants to cancel and did not offer a way to keep the service?'
    }
  };

  function consideredLine(window) {
    return (window.messages || []).map(function (item) {
      return clip(item.rawText || item.text, EVIDENCE_SHOW);
    }).filter(Boolean).join(' / ');
  }

  function combinePolarity(positive, negative) {
    if (positive === 'yes' && negative === 'no') return 'met';
    if (positive === 'no' && negative === 'yes') return 'missing';
    return 'unsure';
  }

  function verdictFromAnswer(answer) {
    if (answer === 'yes') return 'met';
    if (answer === 'no') return 'missing';
    return 'unsure';
  }

  async function callItem(settings, id, messages, onProgress, polarity) {
    polarity = polarity === 'single' ? 'single' : 'double';
    var window = itemWindow(id, messages);
    if (!window.messages.length) {
      return {
        id: id,
        verdict: 'missing',
        evidence: '',
        reason: '',
        note: 'No agent messages',
        windowNote: window.note,
        considered: '',
        windowIds: window.ids,
        raw: '',
        parseError: ''
      };
    }
    var questions = ITEM_QUESTIONS[id] || {
      positive: 'Does any message meet this check?',
      negative: 'Is it true that none of these messages meet this check?'
    };
    var shown = formatItemWindow(window);
    async function ask(question) {
      if (onProgress) onProgress();
      var prompt = [
        question,
        'Answer yes, no, or unclear.',
        'Reply with JSON only.',
        shown
      ].join('\n');
      var result = await root.Afrihelp.callOllama(Object.assign({}, settings, {
        temperature: 0,
        num_predict: ITEM_PREDICT,
        format: await assessFormat(answerSchema()),
        stream: false,
        allowEmpty: true
      }), 'Answer with JSON only.', prompt);
      return { answer: parseAnswerJson(result && result.text), raw: result && result.text, timings: result && result.timings || {} };
    }
    var raw = '';
    try {
      var positive = await ask(questions.positive);
      var negative = null;
      var verdict;
      if (polarity === 'single') {
        raw = 'pos ' + String(positive.raw || '');
        verdict = verdictFromAnswer(positive.answer);
      } else {
        negative = await ask(questions.negative);
        raw = 'pos ' + String(positive.raw || '') + ' | neg ' + String(negative.raw || '');
        verdict = combinePolarity(positive.answer, negative.answer);
      }
      return {
        id: id,
        verdict: verdict,
        evidence: verdict === 'met' && id !== 'delay_cue' ? (window.ids[0] || '') : '',
        reason: verdict === 'unsure' ? 'polarity-disagree' : '',
        note: window.note,
        windowNote: window.note,
        considered: consideredLine(window),
        windowIds: window.ids,
        snippet: verdict === 'met' ? shortSnippet(window.messages) : '',
        raw: raw,
        parseError: '',
        positive: positive.answer,
        negative: negative ? negative.answer : '',
        polarity: polarity,
        timings: positive.timings || {}
      };
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      return {
        id: id,
        verdict: 'unsure',
        evidence: '',
        reason: 'parse-failed',
        note: window.note,
        windowNote: window.note,
        considered: consideredLine(window),
        windowIds: window.ids,
        raw: raw,
        parseError: error && error.message ? error.message : 'parse-failed',
        timings: {}
      };
    }
  }

  function codeValidateClient(input) {
    var mojo = assessMojoProfile(input);
    var verified = !!(input && input.accountVerified);
    return {
      mojoMet: mojo.verdict === 'met',
      verified: verified,
      ok: mojo.verdict === 'met' && verified
    };
  }

  async function assessChat(input) {
    input = input || {};
    var messages = input.messages || [];
    var packed = collectAgentEvidence(messages, {
      maxMessages: input.maxMessages || MAX_AGENT,
      maxChars: input.maxChars || MAX_CHARS
    });
    var evidence = packed.evidence;
    var evidenceBlock = formatEvidenceBlock(evidence);
    var closingEvidence = evidence.slice(Math.max(0, evidence.length - CLOSING_EVIDENCE));
    var closingBlock = formatEvidenceBlock(closingEvidence);
    var polarity = input.polarity === 'single' ? 'single' : 'double';
    var settings = {
      model: input.model || 'llama3.2',
      num_ctx: input.num_ctx || 4096,
      keep_alive: input.keep_alive || '2m',
      num_thread: input.num_thread,
      signal: input.signal,
      onCall: input.onCall
    };

    var modelItems = [];
    var itemTimings = {};
    var onProgress = input.onProgress;
    var cancelApplies = false;
    var verifyCount = 0;
    var stats = evidenceStats(messages, evidence);
    var validateCode = codeValidateClient(input);
    var stepIndex = 0;
    var stepTotal = evidence.length ? 9 : 1;

    function reportStep(label) {
      stepIndex += 1;
      if (onProgress) onProgress('Checking ' + label + ' (' + stepIndex + ' of ' + stepTotal + ')…');
    }

    if (input.onCall) input.onCall();
    reportStep('cancel check');
    cancelApplies = await clientWantsCancel(settings, messages, null);
    if (evidence.length && cancelApplies) stepTotal = 10;

    async function runModelItem(id) {
      var meta = ITEM_META[id];
      reportStep((meta && meta.label) || id);
      var item = await callItem(settings, id, messages, input.onCall || null, polarity);
      itemTimings[id] = item.timings || {};
      if (id === 'validate_client_product') {
        if (!validateCode.ok) {
          item.verdict = 'missing';
          item.snippet = '';
          item.note = !validateCode.mojoMet
            ? 'Mojo is not linked for this chat'
            : 'Account verified is off';
        }
      }
      modelItems.push(item);
      return item;
    }

    if (!evidence.length) {
      MODEL_ITEMS.forEach(function (id) {
        if (id === 'retention' && !cancelApplies) {
          modelItems.push({ id: id, verdict: 'na', evidence: '', reason: '', note: 'Client did not ask to cancel' });
          return;
        }
        modelItems.push({
          id: id,
          verdict: 'missing',
          evidence: '',
          reason: '',
          note: 'No agent messages'
        });
      });
    } else {
      await runModelItem('empathy');
      await runModelItem('delay_cue');
      if (cancelApplies) await runModelItem('retention');
      else {
        modelItems.push({
          id: 'retention',
          verdict: 'na',
          evidence: '',
          reason: '',
          note: 'Client did not ask to cancel'
        });
      }
      await runModelItem('validate_client_product');
      await runModelItem('probing');
      await runModelItem('solution');
      await runModelItem('first_contact_resolution');
      await runModelItem('further_assistance');
      await runModelItem('salutation');
    }

    var delayCueItem = null;
    modelItems.forEach(function (item) {
      if (item.id === 'delay_cue') delayCueItem = item;
    });

    var code = [
      assessMojoProfile(input),
      assessPeriodicCheckIn(delayCueItem || { verdict: 'missing', evidence: '' }, evidence)
    ];
    var items = code.concat(modelItems, manualItems());
    items = items.map(function (item) {
      var copy = {
        id: item.id,
        verdict: item.verdict,
        evidence: item.evidence || '',
        reason: item.reason || '',
        note: item.note || '',
        snippet: item.snippet || '',
        windowNote: item.windowNote || '',
        considered: item.considered || '',
        raw: item.raw || '',
        parseError: item.parseError || ''
      };
      if (copy.verdict === 'met' && !copy.snippet && copy.evidence) {
        copy.snippet = evidenceSnippet(evidence, copy.evidence);
      }
      return copy;
    });

    var summary = summarizeScorecard(items);
    return {
      items: items,
      evidence: evidence,
      summary: summary,
      summaryLine: simpleSummaryLine(summary),
      seenLine: seenLine(stats),
      stats: stats,
      cancelApplies: cancelApplies,
      verifyCount: verifyCount,
      groupTimings: itemTimings,
      itemTimings: itemTimings,
      capped: packed
    };
  }

  async function clientFinished(input) {
    input = input || {};
    var latest = String(input.latestClientMessage || '').trim();
    if (!latest) return { finished: false, text: 'no', timings: {} };
    var settings = {
      model: input.model || 'llama3.2',
      num_ctx: input.num_ctx || 4096,
      keep_alive: input.keep_alive || '30m',
      num_thread: input.num_thread,
      temperature: 0,
      num_predict: 16,
      signal: input.signal,
      allowEmpty: true
    };
    var result = await root.Afrihelp.callOllama(
      settings,
      'Answer yes or no only.',
      'Is the client finished?\nClient message:\n' + clip(latest, 240)
    );
    var text = String(result && result.text || '').trim().toLowerCase();
    var finished = /^\s*y(es)?\b/.test(text);
    return { finished: finished, text: text, timings: result && result.timings || {} };
  }

  root.Afrihelp.SCORECARD_GROUPS = GROUPS;
  root.Afrihelp.SCORECARD_ITEMS = ITEM_META;
  root.Afrihelp.SCORECARD_ADVICE = ADVICE;
  root.Afrihelp.SCORECARD_MODEL_ITEMS = MODEL_ITEMS;
  root.Afrihelp.SCORECARD_CODE_ITEMS = CODE_ITEMS;
  root.Afrihelp.SCORECARD_MANUAL_ITEMS = MANUAL_ITEMS;
  root.Afrihelp.SCORECARD_ALL_IDS = ALL_IDS;
  root.Afrihelp.hhmmOf = hhmmOf;
  root.Afrihelp.withinFiveMinutes = withinFiveMinutes;
  root.Afrihelp.collectAgentEvidence = collectAgentEvidence;
  root.Afrihelp.formatEvidenceBlock = formatEvidenceBlock;
  root.Afrihelp.validateModelItems = validateModelItems;
  root.Afrihelp.assessMojoProfile = assessMojoProfile;
  root.Afrihelp.assessPeriodicCheckIn = assessPeriodicCheckIn;
  root.Afrihelp.applyOverrides = applyOverrides;
  root.Afrihelp.summarizeScorecard = summarizeScorecard;
  root.Afrihelp.simpleSummaryLine = simpleSummaryLine;
  root.Afrihelp.combinePolarity = combinePolarity;
  root.Afrihelp.suggestionSummary = suggestionSummary;
  root.Afrihelp.suggestionSummaryLine = suggestionSummaryLine;
  root.Afrihelp.seenLine = seenLine;
  root.Afrihelp.verifyMetEvidence = verifyMetEvidence;
  root.Afrihelp.clientWantsCancel = clientWantsCancel;
  root.Afrihelp.parseSupportsJson = parseSupportsJson;
  root.Afrihelp.parseAnswerJson = parseAnswerJson;
  root.Afrihelp.itemWindow = itemWindow;
  root.Afrihelp.callItem = callItem;
  root.Afrihelp.assessChat = assessChat;
  root.Afrihelp.clientFinished = clientFinished;
})(typeof globalThis !== 'undefined' ? globalThis : this);
