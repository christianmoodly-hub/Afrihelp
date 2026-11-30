(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  root.Afrihelp.redact = function (value) {
    return String(value == null ? '' : value)
      .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[email]')
      .replace(/\b\d{10,}\b/g, '[number]')
      .replace(/(?:\+27|0)(?:[\s-]?\d){9}\b/g, '[phone]')
      .replace(/\b27(?:[\s-]?\d){9}\b/g, '[phone]');
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
