(function (root) {
  root.Afrihelp = root.Afrihelp || {};
  root.Afrihelp.readers = root.Afrihelp.readers || {};

  function textOf(node) {
    var selectable = node.querySelector('span.selectable-text');
    if (selectable && selectable.innerText) return selectable.innerText;
    var copy = node.querySelector('span[dir="ltr"], span[dir="rtl"]');
    if (copy && copy.innerText) return copy.innerText;
    return node.innerText || '';
  }

  function preText(node) {
    var own = node.getAttribute('data-pre-plain-text');
    if (own) return own;
    var child = node.querySelector('[data-pre-plain-text]');
    return child ? (child.getAttribute('data-pre-plain-text') || '') : '';
  }

  function timeOf(pre) {
    var match = /^\[([^\]]+)\]/.exec(String(pre || '').trim());
    return match ? match[1].trim() : '';
  }

  function authorOf(pre) {
    var match = /\]\s*(.+?):\s*$/.exec(String(pre || '').trim());
    return match ? match[1].trim() : '';
  }

  function samePerson(left, right) {
    var a = String(left || '').toLowerCase().replace(/\s+/g, ' ').trim();
    var b = String(right || '').toLowerCase().replace(/\s+/g, ' ').trim();
    if (!a || !b) return false;
    return a === b || a.indexOf(b) !== -1 || b.indexOf(a) !== -1;
  }

  function speaker(node, title) {
    if (node.closest('.message-out')) return 'you';
    var id = node.getAttribute('data-id') || '';
    if (id.indexOf('true_') === 0) return 'you';
    if (id.indexOf('false_') === 0) return 'client';
    var author = authorOf(preText(node));
    if (/^you$/i.test(author)) return 'you';
    if (author && title && samePerson(author, title)) return 'client';
    if (author && title) return 'you';
    return node.closest('.message-in') ? 'client' : 'you';
  }

  function hasImage(node) {
    if (node.querySelector('[data-testid="image-thumb"], [data-testid="media-url-provider"], [aria-label="Image"], [aria-label="Open picture"], [aria-label="Open image"]')) return true;
    var imgs = node.querySelectorAll('img');
    for (var i = 0; i < imgs.length; i++) {
      var img = imgs[i];
      if (img.classList && img.classList.contains('emoji')) continue;
      var src = img.getAttribute('src') || '';
      if (src.indexOf('blob:') === 0) return true;
      if (src.indexOf('mmg.whatsapp.net') !== -1) return true;
    }
    return false;
  }

  function roots(main) {
    var nodes = Array.prototype.filter.call(main.querySelectorAll('[data-id]'), function (node) {
      if (node.closest('footer')) return false;
      var parent = node.parentElement;
      return !(parent && parent.closest('[data-id]'));
    });
    if (nodes.length) return nodes;
    return Array.prototype.filter.call(main.querySelectorAll('[data-pre-plain-text]'), function (node) {
      return !node.closest('footer');
    });
  }

  function read() {
    var main = document.querySelector('#main');
    if (!main) return { ok: false, reason: 'Open a chat in WhatsApp Web first.', reader: 'whatsapp-web' };
    var titleEl = main.querySelector('header span[title]') || main.querySelector('header span[dir="auto"]');
    var title = titleEl ? (titleEl.getAttribute('title') || titleEl.textContent || '') : '';
    var messages = [];
    roots(main).forEach(function (node) {
      var raw = textOf(node).replace(/\s+/g, ' ').trim();
      var image = !raw && hasImage(node);
      var item = root.Afrihelp.annotateMessage({
        id: node.getAttribute('data-id') || '',
        from: speaker(node, title),
        text: raw,
        time: timeOf(preText(node)),
        image: image
      });
      if (!item) return;
      item.text = root.Afrihelp.redact(item.text).slice(0, 800);
      messages.push(item);
    });
    return {
      ok: true,
      reader: 'whatsapp-web',
      title: root.Afrihelp.redact(title).replace(/\s+/g, ' ').trim().slice(0, 80),
      messages: root.Afrihelp.dedupeMessages(messages)
    };
  }

  root.Afrihelp.readers.whatsappWeb = { id: 'whatsapp-web', read: read };
})(typeof globalThis !== 'undefined' ? globalThis : this);
