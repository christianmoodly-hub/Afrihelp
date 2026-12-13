(function (root) {
  root.Afrihelp = root.Afrihelp || {};
  root.Afrihelp.readers = root.Afrihelp.readers || {};

  // Selectors for the Afrihost WhatsApp dashboard are not known yet.
  root.Afrihelp.readers.afrihostDashboard = {
    id: 'afrihost-dashboard',
    read: function () {
      return { ok: false, reader: 'afrihost-dashboard', reason: 'dashboard reader not configured yet' };
    }
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
