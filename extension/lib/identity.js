(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  function normalizePhoneDigits(value) {
    return String(value || '').replace(/\D/g, '');
  }

  function phoneLast9(value) {
    var digits = normalizePhoneDigits(value);
    if (digits.length < 9) return '';
    return digits.slice(-9);
  }

  // South African ID check digit (Luhn from the right).
  function isValidSaId(digits) {
    var id = String(digits || '').replace(/\D/g, '');
    if (!/^\d{13}$/.test(id)) return false;
    var sum = 0;
    var even = false;
    for (var i = id.length - 1; i >= 0; i--) {
      var d = id.charCodeAt(i) - 48;
      if (even) {
        d *= 2;
        if (d > 9) d -= 9;
      }
      sum += d;
      even = !even;
    }
    return sum % 10 === 0;
  }

  function extractSaIds(text) {
    var found = [];
    var seen = {};
    String(text || '').replace(/(?<!\d)\d(?:[\s-]?\d){12}(?!\d)/g, function (match) {
      var digits = match.replace(/\D/g, '');
      if (!isValidSaId(digits) || seen[digits]) return match;
      seen[digits] = 1;
      found.push(digits);
      return match;
    });
    return found;
  }

  function extractEmails(text) {
    var found = [];
    var seen = {};
    String(text || '').replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, function (match) {
      var email = String(match).toLowerCase();
      if (seen[email]) return match;
      seen[email] = 1;
      found.push(email);
      return match;
    });
    return found;
  }

  function toHex(buffer) {
    var bytes = new Uint8Array(buffer);
    var out = '';
    for (var i = 0; i < bytes.length; i++) {
      var h = bytes[i].toString(16);
      out += h.length === 1 ? '0' + h : h;
    }
    return out;
  }

  function sha256HexSync(salt, value) {
    var payload = String(salt || '') + '|' + String(value || '');
    if (typeof root.__sha256Hex === 'function') {
      try { return root.__sha256Hex(payload); } catch (error) {}
    }
    if (typeof require === 'function') {
      try {
        var nodeCrypto = require('crypto');
        return nodeCrypto.createHash('sha256').update(payload, 'utf8').digest('hex');
      } catch (error) {}
    }
    return '';
  }

  async function sha256Hex(salt, value) {
    var payload = String(salt || '') + '|' + String(value || '');
    if (root.crypto && root.crypto.subtle && typeof TextEncoder !== 'undefined') {
      var encoded = new TextEncoder().encode(payload);
      var digest = await root.crypto.subtle.digest('SHA-256', encoded);
      return toHex(digest);
    }
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
      var bytes = new TextEncoder().encode(payload);
      var buf = await crypto.subtle.digest('SHA-256', bytes);
      return toHex(buf);
    }
    var sync = sha256HexSync(salt, value);
    if (sync) return sync;
    throw new Error('SHA-256 is not available in this environment.');
  }

  async function hashList(salt, values) {
    var out = [];
    var seen = {};
    var list = values || [];
    for (var i = 0; i < list.length; i++) {
      var value = String(list[i] || '').trim();
      if (!value || seen[value]) continue;
      seen[value] = 1;
      out.push(await sha256Hex(salt, value));
    }
    return out;
  }

  function clientIdFromUrl(href) {
    var match = /\/client\/(\d+)/i.exec(String(href || ''));
    return match ? match[1] : '';
  }

  async function hashClientKey(salt, hrefOrId) {
    var id = /^\d+$/.test(String(hrefOrId || '')) ? String(hrefOrId) : clientIdFromUrl(hrefOrId);
    if (!id) return '';
    return sha256Hex(salt, id);
  }

  root.Afrihelp.normalizePhoneDigits = normalizePhoneDigits;
  root.Afrihelp.phoneLast9 = phoneLast9;
  root.Afrihelp.isValidSaId = isValidSaId;
  root.Afrihelp.extractSaIds = extractSaIds;
  root.Afrihelp.extractEmails = extractEmails;
  root.Afrihelp.sha256Hex = sha256Hex;
  root.Afrihelp.hashList = hashList;
  root.Afrihelp.clientIdFromUrl = clientIdFromUrl;
  root.Afrihelp.hashClientKey = hashClientKey;
})(typeof globalThis !== 'undefined' ? globalThis : this);
