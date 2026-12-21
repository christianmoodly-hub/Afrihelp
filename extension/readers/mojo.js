(function (root) {
  root.Afrihelp = root.Afrihelp || {};

  var PRODUCT_LINE_CAP = 40;
  var PRODUCT_CHAR_CAP = 1200;
  var NOTE_CHAR_CAP = 300;
  var NOTE_ROW_CAP = 8;
  var TX_ROW_CAP = 5;
  var DOC_ROW_CAP = 5;
  var ORDER_CAP = 3;
  var ORDER_ITEM_CAP = 6;
  var ANALYSIS_CAP = 8;
  var OPEN_REASON = 'Open the All Products, Account, Payment, Orders, Financial Documents or Manage Product tab in Mojo, then press Reply again.';

  function redactText(value) {
    var text = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    if (!text) return '';
    if (root.Afrihelp.redact) return root.Afrihelp.redact(text);
    return text;
  }

  function isSecretLabel(label) {
    return /\b(password|passcode|pass phrase|passphrase|one[-\s]?time(?:\s+(?:secret|pin|password|code))?|otp|secret)\b/i.test(String(label || ''));
  }

  function scrubSecrets(value) {
    var text = String(value == null ? '' : value);
    return text.replace(/\b((?:pppoe|router|wi-?fi|wifi|admin)\s+)?(password|passcode|secret|otp|one[-\s]?time(?:\s+(?:secret|pin|password|code))?)\b(\s*(?:is|=|:)\s*|\s+)([^\s,;]+)/gi, function (all, kind, label, sep) {
      return String(kind || '') + label + sep + '[redacted]';
    });
  }

  function cleanCell(node, max) {
    if (!node) return '';
    var text = node.textContent || node.innerText || '';
    text = scrubSecrets(redactText(text));
    if (max && text.length > max) text = text.slice(0, max);
    return text;
  }

  function cleanValue(value, max) {
    var text = scrubSecrets(redactText(value));
    if (max && text.length > max) text = text.slice(0, max);
    return text;
  }

  function isVisible(el) {
    if (!el) return false;
    if (el.hidden) return false;
    if (el.getAttribute && el.getAttribute('hidden') != null) return false;
    var styleAttr = (el.getAttribute && el.getAttribute('style')) || '';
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
      String(icon.className || '').split(/\s+/).forEach(function (token) {
        var match = /^status-([a-z0-9_-]+)$/i.exec(token);
        if (match) out.push(match[1].toLowerCase());
      });
    });
    return out;
  }

  function fail(kind, reason) {
    return {
      ok: false,
      kind: kind || '',
      tabName: '',
      text: '',
      count: 0,
      reason: reason || OPEN_REASON,
      lines: [],
      clientKey: '',
      identity: null
    };
  }

  function okResult(kind, lines, extraReason) {
    lines = (lines || []).map(function (line) { return scrubSecrets(line); }).filter(function (line) {
      if (!line) return false;
      var label = String(line).split(':')[0];
      return !isSecretLabel(label);
    });
    return {
      ok: true,
      kind: kind,
      tabName: '',
      text: lines.join('\n'),
      count: lines.length,
      reason: extraReason || '',
      lines: lines,
      clientKey: '',
      identity: null
    };
  }

  function labelledInputValue(pane, labels) {
    if (!pane || !pane.querySelectorAll) return '';
    var wanted = (labels || []).map(function (label) { return String(label || '').toLowerCase(); });
    var rows = pane.querySelectorAll('.row, .form-group, tr');
    var found = '';
    Array.prototype.forEach.call(rows, function (row) {
      if (found) return;
      var labelEl = row.querySelector('div.col-3, label.col-3, label, .col-form-label');
      var labelText = String((labelEl && (labelEl.textContent || labelEl.innerText)) || '').replace(/\s+/g, ' ').trim().toLowerCase();
      if (!labelText) return;
      var hit = wanted.some(function (want) { return labelText === want || labelText.indexOf(want) !== -1; });
      if (!hit) return;
      var input = row.querySelector('input, textarea');
      if (input && input.value != null) found = String(input.value);
    });
    return found;
  }

  async function readIdentity(doc, salt) {
    var pane = activePane(doc) || doc;
    var tab = activeTabName(doc).toLowerCase();
    var href = '';
    try {
      href = String((doc.defaultView && doc.defaultView.location && doc.defaultView.location.href) ||
        (typeof location !== 'undefined' ? location.href : '') || '');
    } catch (error) {
      href = '';
    }
    var clientKey = root.Afrihelp.hashClientKey ? await root.Afrihelp.hashClientKey(salt, href) : '';
    if (tab.indexOf('contact') === -1) {
      return { kind: 'identity', clientKey: clientKey, phoneHashes: [], idHash: '', emailHash: '', text: '' };
    }
    var cell = labelledInputValue(pane, ['cell', 'contact number', 'phone']);
    var email = labelledInputValue(pane, ['email address', 'email']);
    var idRaw = labelledInputValue(pane, ['id number', 'identity number']);
    var phoneDigits = root.Afrihelp.phoneLast9 ? root.Afrihelp.phoneLast9(cell) : '';
    var phoneHashes = [];
    if (phoneDigits && root.Afrihelp.sha256Hex) {
      phoneHashes.push(await root.Afrihelp.sha256Hex(salt, phoneDigits));
    }
    var idDigits = String(idRaw || '').replace(/\D/g, '');
    var idHash = '';
    if (idDigits && root.Afrihelp.isValidSaId && root.Afrihelp.isValidSaId(idDigits) && root.Afrihelp.sha256Hex) {
      idHash = await root.Afrihelp.sha256Hex(salt, idDigits);
    }
    var emailNorm = String(email || '').trim().toLowerCase();
    var emailHash = '';
    if (emailNorm && root.Afrihelp.sha256Hex) emailHash = await root.Afrihelp.sha256Hex(salt, emailNorm);
    return {
      kind: 'identity',
      clientKey: clientKey,
      phoneHashes: phoneHashes,
      idHash: idHash,
      emailHash: emailHash,
      text: ''
    };
  }

  function headerIndexMap(table) {
    var map = {};
    if (!table) return map;
    var row = table.querySelector('thead tr') || table.querySelector('tr');
    if (!row) return map;
    Array.prototype.forEach.call(row.cells || [], function (cell, index) {
      var label = cleanCell(cell, 80).toLowerCase();
      if (label) map[label] = index;
    });
    return map;
  }

  function cellAt(row, index) {
    if (!row || index == null || index < 0 || !row.cells || index >= row.cells.length) return null;
    return row.cells[index];
  }

  function findHeaderIndex(map, names) {
    var i;
    for (i = 0; i < names.length; i++) {
      var key = String(names[i]).toLowerCase();
      if (map[key] != null) return map[key];
    }
    var label;
    for (label in map) {
      if (!Object.prototype.hasOwnProperty.call(map, label)) continue;
      for (i = 0; i < names.length; i++) {
        if (label.indexOf(String(names[i]).toLowerCase()) !== -1) return map[label];
      }
    }
    return null;
  }

  function tableHasHeader(table, needle) {
    var map = headerIndexMap(table);
    var label;
    needle = String(needle || '').toLowerCase();
    for (label in map) {
      if (Object.prototype.hasOwnProperty.call(map, label) && label.indexOf(needle) !== -1) return true;
    }
    return false;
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
    String(table && table.className || '').split(/\s+/).forEach(function (token) {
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
    return {
      text: cleanCell(span, 40),
      cancelled: !!(span.classList && span.classList.contains('status-cancelled')) ||
        /\bstatus-cancelled\b/i.test(String(span.className || ''))
    };
  }

  function stripGroupCount(value) {
    return String(value || '').replace(/\s*\(\d+\)\s*$/, '').replace(/\s+/g, ' ').trim();
  }

  function readProducts(doc) {
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) return fail('products');
    var table = rootEl.querySelector('table.client-products-table');
    if (!table) return fail('products');

    var productRows = table.querySelectorAll('tr.ng-scope');
    var hasProductCell = false;
    Array.prototype.forEach.call(productRows, function (row) {
      if (cellByClass(row, 'col-solutionName') || cellByClass(row, 'col-status')) hasProductCell = true;
    });
    if (!hasProductCell) return fail('products', 'Mojo is still loading this tab.');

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

        // Never output Cost Price (col-price / hide-col-price), even if visible.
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

    if (!lines.length) return fail('products', 'Mojo is still loading this tab.');
    lines = lines.slice(0, PRODUCT_LINE_CAP);
    var text = lines.join('\n');
    if (text.length > PRODUCT_CHAR_CAP) {
      text = text.slice(0, PRODUCT_CHAR_CAP);
      var cut = text.lastIndexOf('\n');
      if (cut > 200) text = text.slice(0, cut);
      lines = text.split('\n').filter(Boolean);
    }
    return okResult('products', lines);
  }

  function ageBodyRows(table) {
    var rows = [];
    Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
      if (row.querySelector('td.age-item') || /\bage-item\b/i.test(String(row.className || ''))) rows.push(row);
    });
    if (rows.length >= 2) return rows;
    Array.prototype.forEach.call(table.querySelectorAll('tr'), function (row) {
      if (row.querySelector('td.mojo-table-header')) return;
      if (row.querySelector('td.age-item') || row.cells.length > 1) rows.push(row);
    });
    return rows;
  }

  function readAccountStanding(doc) {
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) return fail('account');
    var ageTable = rootEl.querySelector('table.age-analysis');
    var accountTable = rootEl.querySelector('div.account table.mojo-table') ||
      rootEl.querySelector('div.account table');
    if (!ageTable && !accountTable) return fail('account');

    var lines = [];
    var reason = '';
    if (ageTable) {
      var rows = ageBodyRows(ageTable);
      var bucketRow = rows[0];
      var valueRow = rows[1];
      if (bucketRow && valueRow) {
        var count = Math.min(bucketRow.cells.length, valueRow.cells.length);
        if (bucketRow.cells.length !== valueRow.cells.length) {
          reason = 'Age analysis rows had different lengths; only aligned buckets were kept.';
        }
        var pairs = [];
        var i;
        for (i = 0; i < count; i++) {
          var bucket = cleanCell(bucketRow.cells[i], 40);
          if (!bucket || /^age analysis$/i.test(bucket)) continue;
          var valueCell = valueRow.cells[i];
          var value = cleanCell(valueCell, 40);
          if (/\bage-item-green\b/i.test(String(valueCell && valueCell.className || ''))) {
            value += (value ? ' ' : '') + '(green)';
          }
          pairs.push(bucket + ' = ' + value);
        }
        if (pairs.length) lines.push('Age analysis: ' + pairs.join('; '));
      }
    }

    if (accountTable) {
      var map = headerIndexMap(accountTable);
      var dateIdx = findHeaderIndex(map, ['date']);
      var typeIdx = findHeaderIndex(map, ['type']);
      var descIdx = findHeaderIndex(map, ['description']);
      var debitIdx = findHeaderIndex(map, ['debit']);
      var creditIdx = findHeaderIndex(map, ['credit']);
      var balanceIdx = findHeaderIndex(map, ['balance']);
      var seen = 0;
      Array.prototype.forEach.call(accountTable.querySelectorAll('tbody tr'), function (row) {
        if (seen >= TX_ROW_CAP) return;
        var className = String(row.className || '');
        if (!/transaction-line-(danger|default|finalized)/i.test(className)) return;
        var flag = '';
        if (/transaction-line-danger/i.test(className)) flag = '[danger]';
        else if (/transaction-line-finalized/i.test(className)) flag = '[finalized]';
        var parts = [];
        function push(idx, label) {
          var cell = cellAt(row, idx);
          var value = cleanCell(cell, 40);
          if (value) parts.push(label + ' ' + value);
        }
        push(dateIdx, 'Date');
        push(typeIdx, 'Type');
        push(descIdx, 'Description');
        push(debitIdx, 'Debit');
        push(creditIdx, 'Credit');
        push(balanceIdx, 'Balance');
        if (!parts.length) return;
        lines.push((flag ? flag + ' ' : '') + parts.join(' | '));
        seen += 1;
      });
    }

    if (!lines.length) return fail('account', 'Mojo is still loading this tab.');
    var result = okResult('account', lines, reason);
    return result;
  }

  function labelledValue(rootEl, labelText) {
    var wanted = String(labelText || '').toLowerCase();
    var nodes = rootEl.querySelectorAll('div.col-3, label.col-3, .col-3');
    var i;
    for (i = 0; i < nodes.length; i++) {
      var node = nodes[i];
      var label = cleanCell(node, 80).toLowerCase();
      if (label !== wanted && label.indexOf(wanted) !== 0) continue;
      var row = node.closest ? node.closest('.row') : node.parentElement;
      var valueWrap = row ? row.querySelector('.col-9') : null;
      if (!valueWrap) {
        var next = node.nextElementSibling;
        if (next && /\bcol-9\b/.test(String(next.className || ''))) valueWrap = next;
      }
      if (!valueWrap) continue;
      if (isSecretLabel(label)) return '';
      var input = valueWrap.querySelector('input, textarea, select');
      if (input && String(input.type || '').toLowerCase() === 'password') return '';
      if (input && 'value' in input) return cleanValue(input.value, 80);
      return cleanCell(valueWrap, 80);
    }
    return '';
  }

  function readPayment(doc) {
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) return fail('payment');
    var tables = Array.prototype.slice.call(rootEl.querySelectorAll('table'));
    var debitTables = tables.filter(function (table) { return tableHasHeader(table, 'bank/card type'); });
    var analysisTables = tables.filter(function (table) {
      return tableHasHeader(table, 'analysis description') && tableHasHeader(table, 'result');
    });
    if (!debitTables.length && !analysisTables.length) return fail('payment');

    var lines = [];
    debitTables.forEach(function (table) {
      var map = headerIndexMap(table);
      var typeIdx = findHeaderIndex(map, ['type']);
      var bankIdx = findHeaderIndex(map, ['bank/card type', 'bank / card type']);
      var freqIdx = findHeaderIndex(map, ['frequency']);
      var linkedIdx = findHeaderIndex(map, ['linked products']);
      var verifiedIdx = findHeaderIndex(map, ['verified']);
      var validIdx = findHeaderIndex(map, ['valid']);
      var statusIdx = findHeaderIndex(map, ['status']);
      var createdIdx = findHeaderIndex(map, ['created']);
      Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
        var parts = [];
        function push(idx, label, max) {
          var value = cleanCell(cellAt(row, idx), max || 60);
          if (value) parts.push(label + ' ' + value);
        }
        push(typeIdx, 'Type');
        push(bankIdx, 'Bank/Card');
        push(freqIdx, 'Frequency');
        push(verifiedIdx, 'Verified');
        push(validIdx, 'Valid');
        push(statusIdx, 'Status');
        push(createdIdx, 'Created');
        push(linkedIdx, 'Linked', 60);
        if (parts.length) lines.push(parts.join(' | '));
      });
    });

    analysisTables.slice(0, 1).forEach(function (table) {
      var map = headerIndexMap(table);
      var descIdx = findHeaderIndex(map, ['analysis description', 'description']);
      var resultIdx = findHeaderIndex(map, ['result']);
      var count = 0;
      Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
        if (count >= ANALYSIS_CAP) return;
        var description = cleanCell(cellAt(row, descIdx), 80);
        var result = cleanCell(cellAt(row, resultIdx), 80);
        if (!description && !result) return;
        lines.push((description || 'Analysis') + ': ' + (result || ''));
        count += 1;
      });
    });

    if (!lines.length) return fail('payment', 'Mojo is still loading this tab.');
    return okResult('payment', lines);
  }

  function closestCard(el) {
    var node = el;
    while (node && node !== node.ownerDocument) {
      if (node.classList && node.classList.contains('card')) return node;
      node = node.parentElement;
    }
    return null;
  }

  function cardHeaderText(card) {
    if (!card) return '';
    var header = card.querySelector('.card-header, h1, h2, h3, h4, h5');
    return cleanCell(header, 80);
  }

  function readOrders(doc) {
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) return fail('orders');
    var itemTables = Array.prototype.filter.call(rootEl.querySelectorAll('table'), function (table) {
      return tableHasHeader(table, 'stock status');
    });
    if (!itemTables.length) return fail('orders');

    var lines = [];
    itemTables.slice(0, ORDER_CAP).forEach(function (table, orderIndex) {
      var card = closestCard(table) || rootEl;
      var status = cardHeaderText(card) || ('Order ' + (orderIndex + 1));
      var placed = labelledValue(card, 'Placed');
      var paid = labelledValue(card, 'Paid in full');
      var courier = labelledValue(card, 'Courier Company');
      var rica = labelledValue(card, 'Rica Status');
      var head = ['Order: ' + status];
      if (placed) head.push('Placed ' + placed);
      if (paid) head.push('Paid in full ' + paid);
      if (courier) head.push('Courier ' + courier);
      if (rica) head.push('Rica ' + rica);
      lines.push(head.join(' | '));

      var map = headerIndexMap(table);
      var nameIdx = findHeaderIndex(map, ['name']);
      var statusIdx = findHeaderIndex(map, ['status']);
      var stockIdx = findHeaderIndex(map, ['stock status']);
      var ricaReqIdx = findHeaderIndex(map, ['rica required']);
      var expiryIdx = findHeaderIndex(map, ['expiry date']);
      var itemCount = 0;
      Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
        if (itemCount >= ORDER_ITEM_CAP) return;
        var parts = [];
        function push(idx, label) {
          var value = cleanCell(cellAt(row, idx), 60);
          if (value) parts.push(label + ' ' + value);
        }
        push(nameIdx, 'Name');
        push(statusIdx, 'Status');
        push(stockIdx, 'Stock');
        push(ricaReqIdx, 'Rica required');
        push(expiryIdx, 'Expiry');
        if (!parts.length) return;
        lines.push('Item: ' + parts.join(' | '));
        itemCount += 1;
      });
    });

    if (!lines.length) return fail('orders', 'Mojo is still loading this tab.');
    return okResult('orders', lines);
  }

  function readFinancialDocs(doc) {
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) return fail('financial-docs');
    var table = null;
    Array.prototype.forEach.call(rootEl.querySelectorAll('table'), function (candidate) {
      if (table) return;
      if (!tableHasHeader(candidate, 'document type')) return;
      // Skip Unlinked Transactions; require the main documents columns.
      if (tableHasHeader(candidate, 'payable on') || tableHasHeader(candidate, 'emailed')) {
        table = candidate;
      }
    });
    if (!table) return fail('financial-docs');

    var map = headerIndexMap(table);
    var typeIdx = findHeaderIndex(map, ['document type']);
    var dateIdx = findHeaderIndex(map, ['document date']);
    var payableIdx = findHeaderIndex(map, ['payable on']);
    var valueIdx = findHeaderIndex(map, ['value (r)', 'value']);
    var payTypeIdx = findHeaderIndex(map, ['payment type']);
    var emailedIdx = findHeaderIndex(map, ['emailed']);
    var lines = [];
    Array.prototype.forEach.call(table.querySelectorAll('tbody tr'), function (row) {
      if (lines.length >= DOC_ROW_CAP) return;
      var parts = [];
      function push(idx, label) {
        var value = cleanCell(cellAt(row, idx), 60);
        if (value) parts.push(label + ' ' + value);
      }
      push(typeIdx, 'Type');
      push(dateIdx, 'Date');
      push(payableIdx, 'Payable');
      push(valueIdx, 'Value');
      push(payTypeIdx, 'Payment');
      push(emailedIdx, 'Emailed');
      if (parts.length) lines.push(parts.join(' | '));
    });
    if (!lines.length) return fail('financial-docs', 'Mojo is still loading this tab.');
    return okResult('financial-docs', lines);
  }

  function readProductDetail(doc) {
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) return fail('product-detail');
    var hasMarkers = labelledValue(rootEl, 'Last Billing Date') || labelledValue(rootEl, 'Promotional Wallet');
    if (!hasMarkers && !(labelledValue(rootEl, 'Product') && labelledValue(rootEl, 'Sign Up Date'))) {
      return fail('product-detail');
    }
    var labels = [
      'Product',
      'Sign Up Date',
      'Last Billing Date',
      'Price',
      'Promotional Wallet',
      'Item',
      'Group'
    ];
    var lines = [];
    labels.forEach(function (label) {
      var value = labelledValue(rootEl, label);
      if (value) lines.push(label + ': ' + value);
    });
    if (!lines.length) return fail('product-detail', 'Mojo is still loading this tab.');
    return okResult('product-detail', lines);
  }

  function readNotes(doc, n) {
    n = n == null ? NOTE_ROW_CAP : n;
    var rootEl = activePane(doc) || doc;
    if (!rootEl || !rootEl.querySelector) return fail('notes');
    var table = rootEl.querySelector('div.mojo-admin-notes table') || rootEl.querySelector('.mojo-admin-notes table');
    if (!table) return fail('notes');
    var map = headerIndexMap(table);
    var dateIdx = findHeaderIndex(map, ['date']);
    if (dateIdx == null) dateIdx = 0;
    var lines = [];
    Array.prototype.forEach.call(table.querySelectorAll('tr.align-middle'), function (row) {
      if (lines.length >= n) return;
      if (/\bbg-info-subtle\b/i.test(String(row.className || ''))) return;
      if (!row.cells || row.cells.length < 4) return;
      var date = cleanCell(cellAt(row, dateIdx) || row.cells[0], 40);
      var body = row.querySelector('td.note-body');
      var note = cleanCell(body, NOTE_CHAR_CAP);
      if (!note) return;
      var line = (date ? date + ' — ' : '') + note;
      if (line.length > NOTE_CHAR_CAP) line = line.slice(0, NOTE_CHAR_CAP);
      lines.push(line);
    });
    if (!lines.length) return fail('notes', 'Mojo is still loading this tab.');
    return okResult('notes', lines);
  }

  function detectKind(pane, options) {
    if (!pane || !pane.querySelector) return '';
    if (pane.querySelector('table.client-products-table')) return 'products';
    if (pane.querySelector('table.age-analysis') || pane.querySelector('div.account table')) return 'account';
    if (options && options.includeNotes && pane.querySelector('.mojo-admin-notes')) return 'notes';
    if (pane.querySelector('.mojo-admin-notes')) return 'notes-disabled';
    var tables = pane.querySelectorAll('table');
    var i;
    for (i = 0; i < tables.length; i++) {
      if (tableHasHeader(tables[i], 'bank/card type')) return 'payment';
    }
    for (i = 0; i < tables.length; i++) {
      if (tableHasHeader(tables[i], 'stock status')) return 'orders';
    }
    for (i = 0; i < tables.length; i++) {
      if (tableHasHeader(tables[i], 'document type')) return 'financial-docs';
    }
    if (labelledValue(pane, 'Last Billing Date') || labelledValue(pane, 'Promotional Wallet')) {
      return 'product-detail';
    }
    return '';
  }

  async function readMojo(doc, options) {
    options = options || {};
    var tabName = activeTabName(doc);
    var pane = activePane(doc) || doc;
    var kind = detectKind(pane, options);
    var result;
    var href = '';
    try {
      href = String((doc.defaultView && doc.defaultView.location && doc.defaultView.location.href) ||
        (typeof location !== 'undefined' ? location.href : '') || '');
    } catch (error) {
      href = '';
    }

    if (kind === 'products') result = readProducts(doc);
    else if (kind === 'account') result = readAccountStanding(doc);
    else if (kind === 'notes') result = readNotes(doc, NOTE_ROW_CAP);
    else if (kind === 'notes-disabled') {
      result = fail('notes', 'Turn on “Include Mojo notes” in Data settings, or open All Products / Account / Payment / Orders / Financial Documents / Manage Product.');
    } else if (kind === 'payment') result = readPayment(doc);
    else if (kind === 'orders') result = readOrders(doc);
    else if (kind === 'financial-docs') result = readFinancialDocs(doc);
    else if (kind === 'product-detail') result = readProductDetail(doc);
    else if (/contact/i.test(tabName)) {
      result = fail('identity', 'Contact tab is used only to link this Mojo client to the chat.');
      result.kind = 'identity';
    } else result = fail('', OPEN_REASON);

    result.tabName = tabName;
    if (options.salt && root.Afrihelp.hashClientKey) {
      result.clientKey = await root.Afrihelp.hashClientKey(options.salt, href);
    }
    if (options.salt && /contact/i.test(tabName)) {
      result.identity = await readIdentity(doc, options.salt);
      if (result.identity && result.identity.clientKey) result.clientKey = result.identity.clientKey;
      result.ok = true;
      result.text = '';
      result.lines = [];
      result.count = 0;
      result.kind = 'identity';
      result.reason = '';
    }
    return result;
  }

  root.Afrihelp.mojo = {
    activeTabName: activeTabName,
    readClientStatus: readClientStatus,
    readProducts: readProducts,
    readAccountStanding: readAccountStanding,
    readPayment: readPayment,
    readOrders: readOrders,
    readFinancialDocs: readFinancialDocs,
    readProductDetail: readProductDetail,
    readNotes: readNotes,
    readIdentity: readIdentity,
    readMojo: readMojo,
    NOTE_ROW_CAP: NOTE_ROW_CAP,
    NOTE_CHAR_CAP: NOTE_CHAR_CAP
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);
