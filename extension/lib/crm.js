(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var KIND_CAPS = {
    notes: 900,
    account: 400,
    products: 600,
    payment: 300,
    orders: 200,
    'financial-docs': 200,
    'product-detail': 200
  };
  var OVERALL_CAP = 2000;
  var NOTE_PROMPT_CAP = 4;

  function ageLabel(ms) {
    var seconds = Math.max(0, Math.floor((Number(ms) || 0) / 1000));
    if (seconds < 15) return 'just now';
    if (seconds < 60) return seconds + 's ago';
    var minutes = Math.floor(seconds / 60);
    if (minutes < 60) return minutes + ' min ago';
    return Math.floor(minutes / 60) + 'h ago';
  }

  function tokenSet(text) {
    var tokens = root.Afrihelp.tokens
      ? root.Afrihelp.tokens(text)
      : String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(function (word) { return word.length > 2; });
    var set = {};
    (tokens || []).forEach(function (token) { set[token] = 1; });
    return set;
  }

  function overlapScore(text, topicSet) {
    var words = String(text || '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
    var score = 0;
    words.forEach(function (word) {
      if (topicSet[word]) score += 1;
    });
    return score;
  }

  function selectNotes(lines, topicText) {
    var list = (lines || []).slice();
    if (!list.length) return [];
    var topicSet = tokenSet(topicText);
    var newest = list.slice(0, 2);
    var scored = list.map(function (line, index) {
      return { line: line, index: index, score: overlapScore(line, topicSet) };
    });
    scored.sort(function (a, b) {
      if (b.score !== a.score) return b.score - a.score;
      return a.index - b.index;
    });
    var chosen = [];
    var seen = {};
    function add(line) {
      if (!line || seen[line] || chosen.length >= NOTE_PROMPT_CAP) return;
      seen[line] = 1;
      chosen.push(line);
    }
    newest.forEach(add);
    scored.forEach(function (item) { add(item.line); });
    return chosen;
  }

  function clipBlock(text, max) {
    var value = root.Afrihelp.redact ? root.Afrihelp.redact(String(text || '')) : String(text || '');
    if (value.length <= max) return value;
    return value.slice(0, max);
  }

  function mergeSnapshot(snapshot, result) {
    snapshot = snapshot || {};
    if (!result || !result.ok || !result.kind || result.kind === 'identity') return snapshot;
    snapshot[result.kind] = {
      kind: result.kind,
      text: result.text || '',
      lines: (result.lines || []).slice(),
      count: result.count || 0,
      at: Date.now(),
      tabName: result.tabName || ''
    };
    return snapshot;
  }

  function buildCrmBlock(snapshot, topicText, includeNotes) {
    snapshot = snapshot || {};
    var parts = [];
    var debug = [];
    var remaining = OVERALL_CAP;

    function pushKind(kind, label, text) {
      if (!text || remaining <= 0) return;
      var cap = Math.min(KIND_CAPS[kind] || 200, remaining);
      var clipped = clipBlock(text, cap);
      if (!clipped) return;
      parts.push(label + '\n' + clipped);
      remaining -= clipped.length;
      debug.push({ kind: kind, chars: clipped.length, ageMs: snapshot[kind] ? Date.now() - snapshot[kind].at : 0 });
    }

    if (snapshot.products) pushKind('products', 'Products:', snapshot.products.text);
    if (snapshot.account) pushKind('account', 'Account standing:', snapshot.account.text);
    if (snapshot.payment) pushKind('payment', 'Payment:', snapshot.payment.text);
    if (snapshot.orders) pushKind('orders', 'Orders:', snapshot.orders.text);
    if (snapshot['financial-docs']) pushKind('financial-docs', 'Financial documents:', snapshot['financial-docs'].text);
    if (snapshot['product-detail']) pushKind('product-detail', 'Manage Product:', snapshot['product-detail'].text);
    if (includeNotes && snapshot.notes) {
      var noteLines = selectNotes(snapshot.notes.lines || snapshot.notes.text.split('\n'), topicText);
      var noteText = noteLines.join('\n');
      pushKind('notes', 'Notes:', noteText);
    }

    return {
      text: parts.join('\n\n').slice(0, OVERALL_CAP),
      debug: debug
    };
  }

  var CATEGORY_PRODUCT = [
    [/fibre|openserve|vuma|tt connect/i, 'Fibre'],
    [/lte|wireless|fwa/i, 'LTE'],
    [/airmobile|mobile/i, 'AirMobile'],
    [/voip|voice/i, 'VoIP'],
    [/hosting|cpanel|website/i, 'Hosting'],
    [/domain/i, 'Domains'],
    [/dsl/i, 'DSL']
  ];

  function productFromSnapshot(snapshot, topicText) {
    if (!snapshot || !snapshot.products || !snapshot.products.lines) return '';
    var active = [];
    snapshot.products.lines.forEach(function (line) {
      if (/\[cancelled\]/i.test(line)) return;
      if (/^\s*[A-Za-z].*\|\s*/.test(line) || /\s\|\s/.test(line)) {
        var category = String(line.split('|')[0] || '').trim();
        if (category && !/^product$/i.test(category)) active.push(category);
      }
    });
    var unique = [];
    var seen = {};
    active.forEach(function (category) {
      var mapped = '';
      CATEGORY_PRODUCT.forEach(function (pair) {
        if (!mapped && pair[0].test(category)) mapped = pair[1];
      });
      var name = mapped || category;
      if (seen[name]) return;
      seen[name] = 1;
      unique.push(name);
    });
    if (unique.length === 1) return unique[0];
    if (unique.length > 1) {
      var topic = String(topicText || '').toLowerCase();
      for (var i = 0; i < unique.length; i++) {
        if (topic.indexOf(String(unique[i]).toLowerCase()) !== -1) return unique[i];
      }
    }
    return '';
  }

  function statusLine(link, snapshot) {
    if (!link || !link.clientKey) {
      return 'Mojo: not linked to this chat. Open the Contact tab or press "Use this Mojo page for this chat".';
    }
    var via = link.via || 'agent';
    var parts = [];
    Object.keys(snapshot || {}).forEach(function (kind) {
      var item = snapshot[kind];
      if (!item || !item.at) return;
      parts.push(kind + ' ' + ageLabel(Date.now() - item.at));
    });
    var read = parts.length ? ('Read: ' + parts.join(', ') + '.') : 'No Mojo tabs read yet.';
    return 'Mojo linked by ' + via + '. ' + read;
  }

  root.Afrihelp.mergeMojoSnapshot = mergeSnapshot;
  root.Afrihelp.buildCrmBlock = buildCrmBlock;
  root.Afrihelp.productFromSnapshot = productFromSnapshot;
  root.Afrihelp.mojoStatusLine = statusLine;
  root.Afrihelp.selectMojoNotes = selectNotes;
  root.Afrihelp.mojoAgeLabel = ageLabel;
})(typeof globalThis !== 'undefined' ? globalThis : this);
