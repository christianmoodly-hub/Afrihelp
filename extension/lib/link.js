(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  function listOf(value) {
    if (!value) return [];
    if (Array.isArray(value)) return value.filter(Boolean).map(String);
    return [String(value)];
  }

  function hasOverlap(a, b) {
    var left = listOf(a);
    var right = listOf(b);
    if (!left.length || !right.length) return false;
    var seen = {};
    right.forEach(function (item) { seen[item] = 1; });
    return left.some(function (item) { return !!seen[item]; });
  }

  function matchIdentities(chatIdentity, mojoIdentity) {
    var chat = chatIdentity || {};
    var mojo = mojoIdentity || {};
    var chatIds = listOf(chat.idHashes);
    var mojoIds = listOf(mojo.idHash);
    if (hasOverlap(chatIds, mojoIds)) {
      return { status: 'matched', via: 'id' };
    }
    var chatEmails = listOf(chat.emailHashes);
    var mojoEmails = listOf(mojo.emailHash);
    if (hasOverlap(chatEmails, mojoEmails)) {
      return { status: 'matched', via: 'email' };
    }
    var chatPhones = listOf(chat.phoneHash);
    var mojoPhones = listOf(mojo.phoneHashes).concat(listOf(mojo.phoneHash));
    if (hasOverlap(chatPhones, mojoPhones)) {
      return { status: 'matched', via: 'phone' };
    }
    if (chatPhones.length && mojoPhones.length) {
      return { status: 'mismatch', via: '' };
    }
    return { status: 'unknown', via: '' };
  }

  function containsForbidden(value, needles) {
    var hay = '';
    function walk(node) {
      if (node == null) return;
      if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
        hay += ' ' + String(node);
        return;
      }
      if (Array.isArray(node)) {
        node.forEach(walk);
        return;
      }
      if (typeof node === 'object') {
        Object.keys(node).forEach(function (key) { walk(node[key]); });
      }
    }
    walk(value);
    hay = hay.toLowerCase();
    return (needles || []).some(function (needle) {
      return hay.indexOf(String(needle || '').toLowerCase()) !== -1;
    });
  }

  root.Afrihelp.matchIdentities = matchIdentities;
  root.Afrihelp.containsForbidden = containsForbidden;
})(typeof globalThis !== 'undefined' ? globalThis : this);
