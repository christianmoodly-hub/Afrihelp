(function () {
  var browserApi = globalThis.browser || globalThis.chrome;

  function clean(cell) {
    if (!cell) return '';
    return Afrihelp.redact(cell.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 80);
  }

  function columnsFrom(row) {
    var columns = {};
    Array.prototype.forEach.call(row.cells, function (cell, index) {
      var label = (cell.innerText || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (label.indexOf('category') !== -1) columns.category = index;
      else if (label === 'product' || label.indexOf('product') === 0) columns.product = index;
      else if (label.indexOf('status') !== -1) columns.status = index;
    });
    if (columns.product == null || columns.status == null) return null;
    return columns;
  }

  function readProducts() {
    var tables = document.querySelectorAll('table');
    var table = null;
    var columns = null;
    for (var i = 0; i < tables.length; i++) {
      var header = tables[i].querySelector('thead tr') || tables[i].rows[0];
      if (!header) continue;
      var found = columnsFrom(header);
      if (!found) continue;
      table = tables[i];
      columns = found;
      break;
    }
    if (!table) return { ok: false, reason: 'Open the client’s All Products page in Mojo, then press Reply again.' };

    var lines = [];
    var group = '';
    var rows = table.tBodies.length ? table.tBodies[0].rows : table.rows;
    Array.prototype.forEach.call(rows, function (row) {
      var cells = row.cells;
      if (!cells || !cells.length) return;
      if (cells.length === 1 || (cells[0].colSpan && cells[0].colSpan > 2)) {
        group = (cells[0].innerText || '').replace(/\s*\(\d+\)\s*$/, '').replace(/\s+/g, ' ').trim();
        return;
      }
      var product = clean(cells[columns.product]);
      var status = clean(cells[columns.status]);
      if (!product || !status) return;
      if (product.toLowerCase() === 'product' || status.toLowerCase() === 'status') return;
      var category = columns.category != null ? clean(cells[columns.category]) : '';
      if (!category) category = group;
      lines.push((category ? category + ': ' : '') + product + ' — ' + status);
    });
    if (!lines.length) return { ok: false, reason: 'The Mojo product table is empty.' };
    return { ok: true, count: Math.min(lines.length, 40), text: lines.slice(0, 40).join('\n') };
  }

  browserApi.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!message || message.type !== 'read-mojo') return undefined;
    sendResponse(readProducts());
    return undefined;
  });
})();
