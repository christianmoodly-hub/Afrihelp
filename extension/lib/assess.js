(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var MAX_AGENT = 40;
  var MAX_CHARS = 1800;
  var EVIDENCE_SHOW = 80;
  var CLIENT_CTX = 120;
  var GROUP_PREDICT = 150;
  var RETRY_PREDICT = 120;
  var VERIFY_PREDICT = 30;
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
      'Did the client say they want to cancel or leave the service?',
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
      delayCueId = String(cue.evidence || cue.id || '');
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
    if (cueVerdict === 'missing' || cueVerdict === 'na' || !delayCueId) {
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
    var settings = {
      model: input.model || 'llama3.2',
      num_ctx: input.num_ctx || 4096,
      keep_alive: input.keep_alive || '30m',
      num_thread: input.num_thread,
      signal: input.signal
    };

    var modelItems = [];
    var groupTimings = {};
    var onProgress = input.onProgress;
    var cancelApplies = false;
    var verifyCount = 0;
    var stats = evidenceStats(messages, evidence);

    if (!evidence.length) {
      cancelApplies = await clientWantsCancel(settings, messages, onProgress);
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
      cancelApplies = await clientWantsCancel(settings, messages, onProgress);
      var openingIds = GROUPS.opening.filter(function (id) {
        return id !== 'retention' || cancelApplies;
      });
      var opening = await callGroup(settings, 'Opening', openingIds, evidenceBlock, {
        evidenceIds: packed.ids,
        accountVerified: !!input.accountVerified
      }, onProgress);
      var troubleshooting = await callGroup(settings, 'Troubleshooting', GROUPS.troubleshooting, evidenceBlock, {
        evidenceIds: packed.ids
      }, onProgress);
      var closing = await callGroup(settings, 'Closing', GROUPS.closing, closingBlock, {
        evidenceIds: closingEvidence.map(function (item) { return item.id; })
      }, onProgress);
      modelItems = opening.items.concat(troubleshooting.items, closing.items);
      if (!cancelApplies) {
        modelItems.push({
          id: 'retention',
          verdict: 'na',
          evidence: '',
          reason: '',
          note: 'Client did not ask to cancel'
        });
      }
      groupTimings = {
        opening: opening.timings,
        troubleshooting: troubleshooting.timings,
        closing: closing.timings
      };

      var verified = [];
      for (var v = 0; v < modelItems.length; v++) {
        var before = modelItems[v];
        if (before.verdict === 'met' && ITEM_META[before.id] && ITEM_META[before.id].judge === 'model') {
          verifyCount += 1;
          verified.push(await verifyMetEvidence(settings, before, evidence, onProgress));
        } else {
          verified.push(before);
        }
      }
      modelItems = verified;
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
        snippet: ''
      };
      if (copy.verdict === 'met' && copy.evidence) {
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
      groupTimings: groupTimings,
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
  root.Afrihelp.seenLine = seenLine;
  root.Afrihelp.verifyMetEvidence = verifyMetEvidence;
  root.Afrihelp.clientWantsCancel = clientWantsCancel;
  root.Afrihelp.parseSupportsJson = parseSupportsJson;
  root.Afrihelp.assessChat = assessChat;
  root.Afrihelp.clientFinished = clientFinished;
})(typeof globalThis !== 'undefined' ? globalThis : this);
