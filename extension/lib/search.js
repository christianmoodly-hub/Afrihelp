(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var STOP = {
    the: 1, and: 1, for: 1, you: 1, your: 1, this: 1, that: 1, with: 1, have: 1,
    from: 1, what: 1, when: 1, please: 1, client: 1, they: 1, them: 1, their: 1,
    just: 1, not: 1, can: 1, are: 1, was: 1, but: 1, how: 1, why: 1, its: 1, it: 1,
    has: 1, had: 1, she: 1, her: 1, his: 1, him: 1, our: 1, out: 1, get: 1, got: 1,
    any: 1, all: 1, into: 1, about: 1, there: 1, been: 1, will: 1, would: 1
  };

  function tokens(value) {
    return String(value || '')
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter(function (word) { return word.length > 2 && !STOP[word]; });
  }

  function haystack(entry) {
    return [
      entry.product,
      entry.symptom,
      (entry.probe || []).join(' '),
      (entry.checks || []).join(' '),
      entry.fix,
      entry.escalate,
      entry.source
    ].join(' ');
  }

  // Require several overlapping tokens so unrelated pack notes stay hidden.
  var TRAINER_MIN_SCORE = 6;

  function searchEntries(entries, query, product) {
    var words = tokens(query);
    var wanted = String(product || '').trim();
    var matches = root.Afrihelp.productMatches || function (need, have) {
      return !need || String(need).toLowerCase() === String(have || '').toLowerCase();
    };
    var ranked = (entries || []).map(function (entry) {
      if (wanted && !matches(wanted, entry.product || '')) return null;
      var text = haystack(entry).toLowerCase();
      var score = 0;
      var hits = 0;
      words.forEach(function (word) {
        if (text.indexOf(word) === -1) return;
        hits += 1;
        score += word.length > 5 ? 2 : 1;
      });
      if (hits < 2) return null;
      if (wanted && String(entry.product || '').toLowerCase() === wanted.toLowerCase()) score += 3;
      return { entry: entry, score: score };
    }).filter(function (item) { return item && item.score >= TRAINER_MIN_SCORE; });
    ranked.sort(function (a, b) { return b.score - a.score; });
    return ranked.slice(0, 5);
  }

  function helpQuery(text, product) {
    var words = tokens(text).slice(0, 10);
    if (product) words.unshift(String(product).toLowerCase());
    var seen = {};
    var unique = [];
    words.forEach(function (word) {
      if (seen[word]) return;
      seen[word] = 1;
      unique.push(word);
    });
    return unique.slice(0, 12).join(' ');
  }

  root.Afrihelp.TRAINER_MIN_SCORE = TRAINER_MIN_SCORE;
  root.Afrihelp.tokens = tokens;
  root.Afrihelp.searchEntries = searchEntries;
  root.Afrihelp.helpQuery = helpQuery;
})(typeof globalThis !== 'undefined' ? globalThis : this);
