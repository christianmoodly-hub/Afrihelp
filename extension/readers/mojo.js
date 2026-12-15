(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var PRODUCT_LINE_CAP = 40;
  var PRODUCT_CHAR_CAP = 1200;
  var NOTE_CHAR_CAP = 250;
  var NOTE_ROW_CAP = 3;
  var TX_ROW_CAP = 5;

  function redactText(value) {
    var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (!text) return '';
    if (root.Afrihelp.redact) return root.Afrihelp.redact(text);
    return text;
  }

  function cleanCell(node, max) {
    if (!node) return '';
    var text = node.textContent || node.innerText || '';
    text = redactText(text);
    if (max && text.length > max) text = text.slice(0, max);
    return text;
  }

  function isVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (el.getAttribute && el.getAttribute('hidden') != null) return false;
    var styleAttr = el.getAttribute && el.getAttribute('style') || '';
    if (/display\s*:\s*none/i.test(styleAttr) || /visibility\s*:\s*hidden/i.test(styleAttr)) return false;
    if (typeof getComputedStyle === 'function') {
      try {
        var cs = getComputedStyle(el);
        if (cs && (cs.display === 'none' || cs.visibility === 'hidden')) return false;
      } catch (error) {}
    }
    return true;
  }

  function activePane(doc) {
    if (!doc || !doc.querySelector) return null;
    return doc.querySelector('div.tab-content > div.tab-pane.active.show') ||
      doc.querySelector('div.tab-pane.active.show') ||
      doc.querySelector('div.tab-pane.active') ||
      null;
  }

  function activeTabName(doc) {
    if (!doc || !doc.querySelector) return '';
    var button = doc.querySelector('ul.management-tabs button.nav-link.active') ||
      doc.querySelector('ul.management-tabs .nav-link.active');
    return button ? redactText(button.textContent || button.innerText || '') : '';
  }

  function readClientStatus(doc) {
    if (!doc || !doc.querySelectorAll) return [];
    var icons = doc.querySelectorAll('nav.mojo-breadcrumb i.fa-square');
    var out = [];
    Array.prototype.forEach.call(icons, function (icon) {
      var className = String(icon.className || '');
      className.split(/\s+/).forEach(function (token) {
        var match = /^status-([a-z0-9_-]+)$/i.exec(token);
        if (match) out.push(match[1].toLowerCase());
      });
    });
    return out;
  }

  function hiddenProductColumns(table) {
    var hidden = {
      uid: true,
      accountnumber: true,
      id: true,
      solutionid: true,
      friendlyname: true,
      billrecurrenceunit: true,
      price: true
    };
    var className = String(table && table.className || '');
    className.split(/\s+/).forEach(function (token) {
      var match = /^hide-col-([a-z0-9_-]+)$/i.exec(token);
      if (match) hidden[match[1].toLowerCase()] = true;
    });
    return hidden;
  }

  function cellByClass(row, className) {
    if (!row || !row.querySelector) return null;
    return row.querySelector('td.' + className) || row.querySelector('.' + className);
  }

  function statusInfo(row) {
    var cell = cellByClass(row, 'col-status');
    if (!cell || !isVisible(cell)) return { text: '', cancelled: false };
    var span = cell.querySelector('span.status') || cell;
    var text = cleanCell(span, 40);
    var cancelled = !!(span.classList && span.classList.contains('status-cancelled')) ||
      /\bstatus-cancelled\b/i.test(String(span.className || ''));
    return { text: text, cancelled: cancelled };
  }

  function stripGroupCount(value) {
    return String(value || '').replace(/\s*\(\d+\)\s*$/, '').replace(/\s+/g, ' ').trim();
  }

  function readProducts(doc) {
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) {
      return { ok: false, kind: 'products', lines: [], text: '', count: 0, reason: 'Open the All Products or Account tab in Mojo, then press Reply again.' };
    }
    var table = rootEl.querySelector('table.client-products-table');
    if (!table) {
      return { ok: false, kind: 'products', lines: [], text: '', count: 0, reason: 'Open the All Products or Account tab in Mojo, then press Reply again.' };
    }
    var productRows = table.querySelectorAll('tr.ng-scope');
    var hasProductCell = false;
    Array.prototype.forEach.call(productRows, function (row) {
      if (cellByClass(row, 'col-solutionName') || cellByClass(row, 'col-status')) hasProductCell = true;
    });
    if (!hasProductCell) {
      return { ok: false, kind: 'products', lines: [], text: '', count: 0, reason: 'Mojo is still loading this tab.' };
    }

    var hidden = hiddenProductColumns(table);
    var lines = [];
    var bodies = table.tBodies && table.tBodies.length ? Array.prototype.slice.call(table.tBodies) : [table];
    bodies.forEach(function (body) {
      Array.prototype.forEach.call(body.rows || [], function (row) {
        if (row.classList && row.classList.contains('mojo-table-sub-header')) {
          var heading = stripGroupCount(cleanCell(row.querySelector('th') || row.cells[0], 80));
          if (heading) lines.push(heading);
          return;
        }
        if (!(row.classList && row.classList.contains('ng-scope'))) return;
        var nameCell = cellByClass(row, 'col-solutionName');
        var status = statusInfo(row);
        if (!nameCell || !isVisible(nameCell) || !status.text) return;
        var categoryCell = cellByClass(row, 'col-solutionCategory');
        var paymentCell = cellByClass(row, 'col-paymentDetail');
        var priceCell = cellByClass(row, 'col-clientPrice');
        var dateCell = cellByClass(row, 'col-signUpDate');
        var category = categoryCell && isVisible(categoryCell) && !hidden.solutioncategory
          ? cleanCell(categoryCell, 40) : '';
        var name = cleanCell(nameCell, 80);
        if (!name) return;
        var payment = paymentCell && isVisible(paymentCell) && !hidden.paymentdetail
          ? cleanCell(paymentCell, 40) : '';
        var price = priceCell && isVisible(priceCell) && !hidden.clientprice
          ? cleanCell(priceCell, 40) : '';
        var since = dateCell && isVisible(dateCell) && !hidden.signupdate
          ? cleanCell(dateCell, 40) : '';
        var parts = [category || 'Product', name, status.text];
        if (payment) parts.push(payment);
        if (price) parts.push(price);
        if (since) parts.push('since ' + since);
        var line = parts.join(' | ');
        if (status.cancelled) line += ' [cancelled]';
        lines.push(line);
      });
    });

    if (!lines.length) {
      return { ok: false, kind: 'products', lines: [], text: '', count: 0, reason: 'Mojo is still loading this tab.' };
    }

    lines = lines.slice(0, PRODUCT_LINE_CAP);
    var text = lines.join('\n');
    if (text.length > PRODUCT_CHAR_CAP) {
      text = text.slice(0, PRODUCT_CHAR_CAP);
      var cut = text.lastIndexOf('\n');
      if (cut > 200) text = text.slice(0, cut);
      lines = text.split('\n').filter(Boolean);
    }
    return { ok: true, kind: 'products', lines: lines, text: lines.join('\n'), count: lines.length, reason: '' };
  }

  function headerCells(table) {
    var headerRow = table.querySelector('thead tr') || table.querySelector('tr');
    if (!headerRow) return [];
    var cells = headerRow.querySelectorAll('td.mojo-table-header, th, td');
    return Array.prototype.map.call(cells, function (cell) {
      return cleanCell(cell, 40);
    });
  }

  function firstAgeBodyRow(table) {
    var rows = table.querySelectorAll('tbody tr');
    if (rows.length) return rows[0];
    var all = table.querySelectorAll('tr');
    return all.length > 1 ? all[1] : null;
  }

  function readAccountStanding(doc) {
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) {
      return { ok: false, kind: 'account', lines: [], text: '', count: 0, reason: 'Open the All Products or Account tab in Mojo, then press Reply again.' };
    }
    var ageTable = rootEl.querySelector('table.age-analysis');
    var accountTable = rootEl.querySelector('div.account table.mojo-table') ||
      rootEl.querySelector('div.account table') ||
      rootEl.querySelector('table.mojo-table');
    if (!ageTable && !accountTable) {
      return { ok: false, kind: 'account', lines: [], text: '', count: 0, reason: 'Open the All Products or Account tab in Mojo, then press Reply again.' };
    }

    var lines = [];
    if (ageTable) {
      var headers = [];
      Array.prototype.forEach.call(ageTable.querySelectorAll('td.mojo-table-header, th.mojo-table-header'), function (cell) {
        headers.push(cleanCell(cell, 40));
      });
      var bodyRow = firstAgeBodyRow(ageTable);
      if (headers.length && bodyRow) {
        var values = Array.prototype.map.call(bodyRow.cells || [], function (cell) {
          var value = cleanCell(cell, 40);
          if (/\bage-item-green\b/i.test(String(cell.className || ''))) value += (value ? ' ' : '') + '(green)';
          return value;
        });
        var pairs = [];
        var i;
        for (i = 0; i < headers.length; i++) {
          if (!headers[i]) continue;
          pairs.push(headers[i] + ' = ' + (values[i] || ''));
        }
        if (pairs.length) lines.push('Age analysis: ' + pairs.join('; '));
      } else {
        var short = cleanCell(ageTable, 240);
        if (short) lines.push('Age analysis: ' + short);
      }
    }

    if (accountTable) {
      var txHeaders = headerCells(accountTable);
      var txRows = accountTable.querySelectorAll('tbody tr.transaction-line-danger, tbody tr.transaction-line-default, tbody tr.transaction-line-finalized, tbody tr');
      var seen = 0;
      Array.prototype.forEach.call(txRows, function (row) {
        if (seen >= TX_ROW_CAP) return;
        if (!(row.classList && (
          row.classList.contains('transaction-line-danger') ||
          row.classList.contains('transaction-line-default') ||
          row.classList.contains('transaction-line-finalized')
        ))) {
          if (!/\btransaction-line-/i.test(String(row.className || ''))) return;
        }
        var flag = '';
        if (/\btransaction-line-danger\b/i.test(String(row.className || ''))) flag = '[danger]';
        else if (/\btransaction-line-finalized\b/i.test(String(row.className || ''))) flag = '[finalized]';
        var parts = [];
        Array.prototype.forEach.call(row.cells || [], function (cell, index) {
          var value = cleanCell(cell, 40);
          if (!value) return;
          var label = txHeaders[index] || '';
          parts.push(label ? label + ' ' + value : value);
        });
        if (!parts.length) return;
        lines.push((flag ? flag + ' ' : '') + parts.join(' | '));
        seen += 1;
      });
    }

    if (!lines.length) {
      return { ok: false, kind: 'account', lines: [], text: '', count: 0, reason: 'Mojo is still loading this tab.' };
    }
    return { ok: true, kind: 'account', lines: lines, text: lines.join('\n'), count: lines.length, reason: '' };
  }

  function readNotes(doc, n) {
    n = n == null ? NOTE_ROW_CAP : n;
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) {
      return { ok: false, kind: 'notes', lines: [], text: '', count: 0, reason: 'Open the All Products or Account tab in Mojo, then press Reply again.' };
    }
    var table = rootEl.querySelector('div.mojo-admin-notes table') || rootEl.querySelector('.mojo-admin-notes table');
    if (!table) {
      return { ok: false, kind: 'notes', lines: [], text: '', count: 0, reason: 'Open the All Products or Account tab in Mojo, then press Reply again.' };
    }
    var lines = [];
    Array.prototype.forEach.call(table.querySelectorAll('tr.align-middle'), function (row) {
      if (lines.length >= n) return;
      if (/\bbg-info-subtle\b/i.test(String(row.className || ''))) return;
      if (!row.cells || row.cells.length < 4) return;
      var date = cleanCell(row.cells[0], 40);
      var body = row.querySelector('td.note-body');
      var note = cleanCell(body || row.cells[2], NOTE_CHAR_CAP);
      if (!note) return;
      lines.push((date ? date + ' — ' : '') + note);
    });
    if (!lines.length) {
      return { ok: false, kind: 'notes', lines: [], text: '', count: 0, reason: 'Mojo is still loading this tab.' };
    }
    return { ok: true, kind: 'notes', lines: lines, text: lines.join('\n'), count: lines.length, reason: '' };
  }

  function readMojo(doc, options) {
    options = options || {};
    var tabName = activeTabName(doc);
    var pane = activePane(doc) || doc;
    if (!pane || !pane.querySelector) {
      return {
        ok: false,
        kind: '',
        tabName: tabName,
        text: '',
        count: 0,
        reason: 'Open the All Products or Account tab in Mojo, then press Reply again.'
      };
    }

    if (pane.querySelector('table.client-products-table')) {
      var products = readProducts(doc);
      products.tabName = tabName;
      return products;
    }
    if (pane.querySelector('table.age-analysis') || pane.querySelector('div.account table')) {
      var account = readAccountStanding(doc);
      account.tabName = tabName;
      return account;
    }
    if (options.includeNotes && pane.querySelector('.mojo-admin-notes')) {
      var notes = readNotes(doc, NOTE_ROW_CAP);
      notes.tabName = tabName;
      return notes;
    }
    if (pane.querySelector('.mojo-admin-notes')) {
      return {
        ok: false,
        kind: 'notes',
        tabName: tabName,
        text: '',
        count: 0,
        reason: 'Turn on “Include last 3 Mojo notes” in Data settings, or open All Products / Account.'
      };
    }
    return {
      ok: false,
      kind: '',
      tabName: tabName,
      text: '',
      count: 0,
      reason: 'Open the All Products or Account tab in Mojo, then press Reply again.'
    };
  }

  root.Afrihelp.mojo = {
    activeTabName: activeTabName,
    readClientStatus: readClientStatus,
    readProducts: readProducts,
    readAccountStanding: readAccountStanding,
    readNotes: readNotes,
    readMojo: readMojo
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
