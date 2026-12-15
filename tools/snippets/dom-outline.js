// DevTools console snippet: print a sanitised Mojo/page structure outline.
// Never prints input values or free text content — tags, classes, roles, and labels only.
// Paste into the Mojo tab console while a client page is open.
(function () {
  var SKIP = /navbar|notice-bar|teleport-pill|recent-viewers|live-support-pill|client-rating|monica-widget/i;

  function attrs(el) {
    var out = [];
    if (el.id) out.push('#' + el.id);
    if (el.className && typeof el.className === 'string') {
      out.push('.' + el.className.trim().split(/\s+/).slice(0, 8).join('.'));
    }
    var role = el.getAttribute && el.getAttribute('role');
    if (role) out.push('[role=' + role + ']');
    return out.join('');
  }

  function walk(node, depth, lines) {
    if (!node || node.nodeType !== 1 || depth > 8) return;
    if (SKIP.test(node.className || '') || SKIP.test(node.id || '')) return;
    var tag = node.tagName.toLowerCase();
    var label = '';
    if (tag === 'button' || tag === 'label' || (tag === 'th')) {
      label = (node.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 40);
      if (label) label = ' "' + label + '"';
    }
    if (tag === 'input') {
      label = ' type=' + (node.getAttribute('type') || 'text') + (node.id ? ' for-ish#' + node.id : '');
    }
    lines.push(Array(depth + 1).join('  ') + '<' + tag + attrs(node) + '>' + label);
    Array.prototype.forEach.call(node.children || [], function (child) {
      walk(child, depth + 1, lines);
    });
  }

  var root = document.querySelector('div.tab-content') || document.body;
  var lines = [];
  walk(root, 0, lines);
  console.log(lines.join('\n'));
})();
