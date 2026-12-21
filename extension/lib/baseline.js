(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var STORE_KEY = 'botBaselines';
  var MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

  function pruneBaselines(store, now) {
    var next = {};
    var stamp = Number(now) || Date.now();
    Object.keys(store || {}).forEach(function (chatId) {
      var entry = store[chatId];
      if (!entry || typeof entry !== 'object') return;
      var baseline = Number(entry.n);
      var seenAt = Number(entry.seenAt);
      if (!isFinite(baseline) || baseline < 0) return;
      if (!isFinite(seenAt) || stamp - seenAt > MAX_AGE_MS) return;
      next[chatId] = { n: Math.round(baseline), seenAt: seenAt };
    });
    return next;
  }

  function storedBaseline(store, chatId, now) {
    var pruned = pruneBaselines(store, now);
    var entry = pruned[String(chatId || '')];
    if (!entry) return null;
    return entry;
  }

  // First sight with outgoing messages and no saved baseline must not guess.
  // A screening card may pre-select an answer. It never answers for the user.
  function baselineDecision(input) {
    input = input || {};
    var outgoing = Math.max(0, Number(input.outgoingCount) || 0);
    var stored = input.stored;
    if (stored && typeof stored.n === 'number' && isFinite(stored.n) && stored.n >= 0) {
      return {
        pending: false,
        baseline: Math.round(stored.n),
        persist: true,
        preselect: ''
      };
    }
    if (outgoing > 0) {
      return {
        pending: true,
        baseline: null,
        persist: false,
        preselect: input.screening ? 'all-ai' : ''
      };
    }
    return { pending: false, baseline: 0, persist: true, preselect: '' };
  }

  function touchBaseline(store, chatId, baseline, now) {
    var next = pruneBaselines(store, now);
    var id = String(chatId || '');
    if (!id) return next;
    next[id] = { n: Math.max(0, Math.round(Number(baseline) || 0)), seenAt: Number(now) || Date.now() };
    return next;
  }

  root.Afrihelp.BASELINE_STORE_KEY = STORE_KEY;
  root.Afrihelp.BASELINE_MAX_AGE_MS = MAX_AGE_MS;
  root.Afrihelp.pruneBaselines = pruneBaselines;
  root.Afrihelp.storedBaseline = storedBaseline;
  root.Afrihelp.baselineDecision = baselineDecision;
  root.Afrihelp.touchBaseline = touchBaseline;
})(typeof globalThis !== 'undefined' ? globalThis : this);
