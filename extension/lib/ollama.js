(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var ORIGIN_FIX = 'Set the user environment variable OLLAMA_ORIGINS=chrome-extension://*, then quit Ollama from the system tray and start it again.';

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

  // "llama3.2" matches llama3.2 and llama3.2:latest only.
  // llama3.2:7b is a different model and must not count.
  function modelInstalled(names, selected) {
    var wanted = String(selected || '').trim();
    if (!wanted) return false;
    return (names || []).some(function (name) {
      return name === wanted || name === wanted + ':latest';
    });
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

  root.Afrihelp.modelInstalled = modelInstalled;

  root.Afrihelp.checkOllama = async function (input) {
    var selected = settingsOf(input).model;
    var response;
    try {
      response = await fetch('http://127.0.0.1:11434/api/tags');
    } catch (error) {
      return {
        ok: false,
        message: 'Chrome could not read Ollama at 127.0.0.1:11434. If Ollama is not running, start it and try again. If Ollama is running, it refused this extension. ' + ORIGIN_FIX
      };
    }
    if (response.status === 403) {
      return { ok: false, status: 403, message: 'Ollama refused this extension (403). ' + ORIGIN_FIX };
    }
    if (!response.ok) {
      return { ok: false, status: response.status, message: 'Ollama answered with status ' + response.status + '. Leave it running at 127.0.0.1:11434 and try again.' };
    }
    var body = await response.json().catch(function () { return {}; });
    var models = (body.models || []).map(function (item) {
      return String((item && (item.name || item.model)) || '').trim();
    }).filter(Boolean);
    return {
      ok: true,
      models: models,
      modelFound: modelInstalled(models, selected),
      selected: selected
    };
  };

  // text/plain avoids a CORS preflight. The Origin header is left as
  // chrome-extension:// so a 403 can be shown with the OLLAMA_ORIGINS fix.
  root.Afrihelp.callOllama = async function (input, system, prompt) {
    var options = settingsOf(input);
    var response;
    var ollamaOptions = {
      num_ctx: options.num_ctx,
      temperature: options.temperature,
      num_predict: options.num_predict,
      stop: STOP
    };
    if (options.num_thread) ollamaOptions.num_thread = options.num_thread;
    var fetchOptions = {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({
        model: options.model,
        stream: true,
        keep_alive: options.keep_alive,
        options: ollamaOptions,
        messages: [
          { role: 'system', content: system },
          { role: 'user', content: prompt }
        ]
      })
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
      streamed = await readStream(response, input && input.onDelta);
    } catch (error) {
      if (error && error.name === 'AbortError') throw error;
      throw error;
    }
    if (!streamed.text && !(input && input.allowEmpty)) throw new Error('Ollama returned an empty reply.');
    return streamed;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
