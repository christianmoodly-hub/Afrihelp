(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var ORIGIN_FIX = 'Set the user environment variable OLLAMA_ORIGINS=chrome-extension://*, then quit Ollama from the system tray and start it again.';
  var CLOUD_REFUSAL = 'That model runs in the cloud. Afrihelp only uses models on this PC. Pick a local model.';

  function settingsOf(input) {
    var source = typeof input === 'string' ? { model: input } : (input || {});
    var model = String(source.model || '').trim() || 'llama3.2';
    var numCtx = parseInt(source.num_ctx, 10);
    if (!isFinite(numCtx) || numCtx <= 0) numCtx = 4096;
    var temperature = source.temperature == null || source.temperature === '' ? 0.3 : Number(source.temperature);
    if (!isFinite(temperature)) temperature = 0.3;
    var keepAlive = String(source.keep_alive || '').trim() || '30m';
    var numPredict = parseInt(source.num_predict, 10);
    if (!isFinite(numPredict) || numPredict <= 0) numPredict = 140;
    var numThread = source.num_thread == null || source.num_thread === '' ? '' : parseInt(source.num_thread, 10);
    if (!isFinite(numThread) || numThread <= 0) numThread = '';
    return { model: model, num_ctx: numCtx, temperature: temperature, keep_alive: keepAlive, num_predict: numPredict, num_thread: numThread };
  }

  function modelNameOf(entry) {
    if (typeof entry === 'string') return String(entry || '').trim();
    if (!entry || typeof entry !== 'object') return '';
    return String(entry.name || entry.model || '').trim();
  }

  // True only for models that run on this PC. Cloud stubs from /api/tags carry
  // remote_host / remote_model, size 0 (CLI shows "-"), or a :cloud / -cloud name.
  function isLocalModel(entry) {
    var name = modelNameOf(entry);
    if (!name) return false;
    if (/(:|-)cloud\b/i.test(name)) return false;
    if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
      if (Object.prototype.hasOwnProperty.call(entry, 'remote_host') && entry.remote_host) return false;
      if (Object.prototype.hasOwnProperty.call(entry, 'remote_model') && entry.remote_model) return false;
      if (!Object.prototype.hasOwnProperty.call(entry, 'size') || entry.size == null || entry.size === '') return false;
      if (Number(entry.size) === 0) return false;
    }
    return true;
  }

  // "llama3.2" matches llama3.2 and llama3.2:latest only.
  // llama3.2:7b is a different model and must not count.
  function modelInstalled(names, selected) {
    var wanted = String(selected || '').trim();
    if (!wanted) return false;
    return (names || []).some(function (name) {
      return name === wanted || name === wanted + ':latest';
    });
  }

  function findTagEntry(models, selected) {
    var wanted = String(selected || '').trim();
    if (!wanted) return null;
    var list = models || [];
    for (var i = 0; i < list.length; i++) {
      var name = modelNameOf(list[i]);
      if (name === wanted || name === wanted + ':latest' || wanted === name + ':latest') return list[i];
    }
    return null;
  }

  function classifySelected(selected, tagModels) {
    if (!isLocalModel(selected)) return 'cloud';
    var entry = findTagEntry(tagModels, selected);
    if (!entry) return 'not-installed';
    if (!isLocalModel(entry)) return 'cloud';
    return 'local';
  }

  function perSecond(count, nanoseconds) {
    if (!count || !nanoseconds) return 0;
    return Math.round((count / (nanoseconds / 1e9)) * 10) / 10;
  }

  function timingsOf(body) {
    body = body || {};
    var promptCount = Number(body.prompt_eval_count) || 0;
    var promptNs = Number(body.prompt_eval_duration) || 0;
    var evalCount = Number(body.eval_count) || 0;
    var evalNs = Number(body.eval_duration) || 0;
    return {
      prompt_eval_count: promptCount,
      prompt_eval_duration: promptNs,
      eval_count: evalCount,
      eval_duration: evalNs,
      prompt_tokens_per_s: perSecond(promptCount, promptNs),
      eval_tokens_per_s: perSecond(evalCount, evalNs),
      total_seconds: Math.round((promptNs + evalNs) / 1e8) / 10
    };
  }

  var STOP = ['\nClient:', '\nAgent:'];

  async function readStream(response, onDelta) {
    if (!response.body || !response.body.getReader) {
      var fallback = await response.json().catch(function () { return {}; });
      var whole = fallback.message && fallback.message.content;
      if (onDelta && whole) onDelta(String(whole));
      return { text: whole ? String(whole).trim() : '', timings: timingsOf(fallback) };
    }
    var reader = response.body.getReader();
    var decoder = new TextDecoder();
    var buffer = '';
    var text = '';
    var timings = timingsOf({});
    while (true) {
      var chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      var lines = buffer.split('\n');
      buffer = lines.pop();
      for (var i = 0; i < lines.length; i++) {
        var line = lines[i].trim();
        if (!line) continue;
        var event;
        try { event = JSON.parse(line); } catch (error) { continue; }
        var piece = event.message && event.message.content;
        if (piece) {
          text += piece;
          if (onDelta) onDelta(text);
        }
        if (event.done) timings = timingsOf(event);
      }
    }
    var tail = buffer.trim();
    if (tail) {
      try {
        var last = JSON.parse(tail);
        var lastPiece = last.message && last.message.content;
        if (lastPiece) {
          text += lastPiece;
          if (onDelta) onDelta(text);
        }
        if (last.done) timings = timingsOf(last);
      } catch (error) {}
    }
    return { text: String(text).trim(), timings: timings };
  }

  async function fetchTagModels() {
    var response;
    try {
      response = await fetch('http://127.0.0.1:11434/api/tags');
    } catch (error) {
      var err = new Error('Chrome could not read Ollama at 127.0.0.1:11434. If Ollama is not running, start it and try again. If Ollama is running, it refused this extension. ' + ORIGIN_FIX);
      err.code = 'ollama-unreachable';
      throw err;
    }
    if (response.status === 403) {
      var refused = new Error('Ollama refused this extension (403). ' + ORIGIN_FIX);
      refused.code = 'ollama-forbidden';
      refused.status = 403;
      throw refused;
    }
    if (!response.ok) {
      var bad = new Error('Ollama answered with status ' + response.status + '. Leave it running at 127.0.0.1:11434 and try again.');
      bad.code = 'ollama-bad-status';
      bad.status = response.status;
      throw bad;
    }
    var body = await response.json().catch(function () { return {}; });
    return Array.isArray(body.models) ? body.models : [];
  }

  async function assertLocalBeforeChat(modelName) {
    if (!isLocalModel(modelName)) {
      var byName = new Error(CLOUD_REFUSAL);
      byName.code = 'cloud-model';
      throw byName;
    }
    var tagModels = await fetchTagModels();
    var entry = findTagEntry(tagModels, modelName);
    if (entry && !isLocalModel(entry)) {
      var byEntry = new Error(CLOUD_REFUSAL);
      byEntry.code = 'cloud-model';
      throw byEntry;
    }
    return tagModels;
  }

  var OLLAMA_SCHEMA_MIN = '0.5.0';
  var cachedOllamaVersion = '';
  var schemaSupportKnown = false;
  var schemaSupported = true;

  function versionParts(value) {
    return String(value || '').replace(/^v/i, '').split('.').map(function (part) {
      return parseInt(part, 10) || 0;
    });
  }

  function versionAtLeast(have, need) {
    var a = versionParts(have);
    var b = versionParts(need);
    for (var i = 0; i < 3; i++) {
      if ((a[i] || 0) > (b[i] || 0)) return true;
      if ((a[i] || 0) < (b[i] || 0)) return false;
    }
    return true;
  }

  async function fetchOllamaVersion() {
    if (cachedOllamaVersion) return cachedOllamaVersion;
    try {
      var response = await fetch('http://127.0.0.1:11434/api/version');
      if (!response.ok) return '';
      var body = await response.json().catch(function () { return {}; });
      cachedOllamaVersion = String(body.version || '').trim();
      return cachedOllamaVersion;
    } catch (error) {
      return '';
    }
  }

  async function structuredFormat(schema) {
    if (!schemaSupportKnown) {
      var version = await fetchOllamaVersion();
      schemaSupportKnown = true;
      schemaSupported = !version || versionAtLeast(version, OLLAMA_SCHEMA_MIN);
    }
    if (!schemaSupported) return 'json';
    return schema;
  }

  root.Afrihelp.CLOUD_REFUSAL = CLOUD_REFUSAL;
  root.Afrihelp.OLLAMA_SCHEMA_MIN = OLLAMA_SCHEMA_MIN;
  root.Afrihelp.modelNameOf = modelNameOf;
  root.Afrihelp.isLocalModel = isLocalModel;
  root.Afrihelp.modelInstalled = modelInstalled;
  root.Afrihelp.classifySelected = classifySelected;
  root.Afrihelp.findTagEntry = findTagEntry;
  root.Afrihelp.versionAtLeast = versionAtLeast;
  root.Afrihelp.fetchOllamaVersion = fetchOllamaVersion;
  root.Afrihelp.structuredFormat = structuredFormat;

  // keep_alive 0 unloads the model after this request. Used when the scorecard
  // model is not the drafting model, so the larger model does not stay in RAM.
  root.Afrihelp.unloadModel = async function (modelName) {
    var name = String(modelName || '').trim();
    if (!name) return false;
    await assertLocalBeforeChat(name);
    var response = await fetch('http://127.0.0.1:11434/api/generate', {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ model: name, prompt: '', keep_alive: 0, stream: false })
    });
    return !!(response && response.ok);
  };

  root.Afrihelp.checkOllama = async function (input) {
    var selected = settingsOf(input).model;
    var tagModels;
    try {
      tagModels = await fetchTagModels();
    } catch (error) {
      return {
        ok: false,
        status: error && error.status,
        message: error && error.message ? error.message : String(error)
      };
    }
    var localModels = [];
    var cloudModels = [];
    tagModels.forEach(function (item) {
      var name = modelNameOf(item);
      if (!name) return;
      if (isLocalModel(item)) localModels.push(name);
      else cloudModels.push(name);
    });
    var selectedKind = classifySelected(selected, tagModels);
    var modelFound = selectedKind === 'local';
    var version = await fetchOllamaVersion();
    var schemaOk = !version || versionAtLeast(version, OLLAMA_SCHEMA_MIN);
    var message = '';
    if (selectedKind === 'cloud') message = CLOUD_REFUSAL;
    else if (selectedKind === 'not-installed') message = 'Selected model ' + selected + ' is not installed. Run ollama pull ' + selected + '.';
    else message = 'Selected model ' + selected + ' is local.';
    if (version && !schemaOk) {
      message += ' Structured JSON needs Ollama ' + OLLAMA_SCHEMA_MIN + ' or newer (this PC has ' + version + '). Classifier calls will fall back to format json.';
    }
    return {
      ok: true,
      models: localModels,
      localModels: localModels,
      cloudModels: cloudModels,
      tagModels: tagModels,
      modelFound: modelFound,
      selected: selected,
      selectedKind: selectedKind,
      version: version,
      schemaSupported: schemaOk,
      message: message
    };
  };

  // text/plain avoids a CORS preflight. The Origin header is left as
  // chrome-extension:// so a 403 can be shown with the OLLAMA_ORIGINS fix.
  root.Afrihelp.callOllama = async function (input, system, prompt) {
    var options = settingsOf(input);
    await assertLocalBeforeChat(options.model);
    var response;
    var ollamaOptions = {
      num_ctx: options.num_ctx,
      temperature: options.temperature,
      num_predict: options.num_predict,
      stop: STOP
    };
    if (options.num_thread) ollamaOptions.num_thread = options.num_thread;
    var stream = !(input && input.stream === false);
    var payload = {
      model: options.model,
      stream: stream,
      keep_alive: options.keep_alive,
      options: ollamaOptions,
      messages: [
        { role: 'system', content: system },
        { role: 'user', content: prompt }
      ]
    };
    if (input && input.format) payload.format = input.format;
    var fetchOptions = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify(payload)
    };
    if (input && input.signal) fetchOptions.signal = input.signal;
    try {
      response = await fetch('http://127.0.0.1:11434/api/chat', fetchOptions);
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      var reason = error && error.message ? error.message : 'network error';
      throw new Error('Chrome could not read Ollama’s reply (' + reason + '). Start Ollama, or if it is already running, ' + ORIGIN_FIX);
    }
    if (response.status === 403) {
      throw new Error('Ollama refused this extension (403). ' + ORIGIN_FIX);
    }
    if (!response.ok) {
      var failed = await response.json().catch(function () { return {}; });
      var detail = failed.error || ('Ollama failed (' + response.status + ').');
      throw new Error(typeof detail === 'string' ? detail : 'Ollama failed (' + response.status + ').');
    }
    var streamed;
    try {
      if (!stream) {
        var body = await response.json().catch(function () { return {}; });
        var whole = body.message && body.message.content;
        if (input && input.onDelta && whole) input.onDelta(String(whole));
        streamed = { text: whole ? String(whole).trim() : '', timings: timingsOf(body) };
      } else {
        streamed = await readStream(response, input && input.onDelta);
      }
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      throw error;
    }
    if (!streamed.text && !(input && input.allowEmpty)) throw new Error('Ollama returned an empty reply.');
    return streamed;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
