(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  function replacePhones(text) {
    return text.replace(/(?<!\d)(?:\+?27|0)(?:[\s-]?\d){9}(?!\d)/g, '[phone]');
  }

  function replaceIds(text) {
    return text.replace(/(?<!\d)\d(?:[\s-]?\d){12}(?!\d)/g, '[id]');
  }

  function replaceLongNumbers(text) {
    return text.replace(/(?<!\d)\d(?:[\s-]?\d){9,}(?!\d)/g, function (match) {
      var digits = match.replace(/\D/g, '');
      if (digits.length >= 15 && digits.length <= 16) return '[card]';
      return '[number]';
    });
  }

  // Order matters. An ICCID or phone must be labelled before the 13-digit
  // ID rule, and the ID rule must run before the leftover 10+ digit rule.
  root.Afrihelp.redact = function (value) {
    var text = String(value == null ? '' : value);
    text = text.replace(/\b[A-Z0-9._%+-]+@ws\.afrihost\.fwa\b/gi, '[login]');
    text = text.replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]');
    text = text.replace(/\bAH[a-f0-9]{10,}\b/gi, '[uid]');
    text = text.replace(/(?<!\d)8927(?:[\s-]?\d){15,16}(?!\d)/g, '[iccid]');
    text = replacePhones(text);
    text = replaceIds(text);
    text = replaceLongNumbers(text);
    return text;
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
