// DevTools console snippet: list Mojo tab names, table headers, and label text only.
// Never prints input values, note bodies, or breadcrumb heading text.
// Paste into the Mojo tab console while a client page is open.
(function () {
  function text(el) {
    return (el && (el.innerText || el.textContent) || '').replace(/\s+/g, ' ').trim();
  }

  var tabs = Array.prototype.map.call(
    document.querySelectorAll('ul.management-tabs button.nav-link'),
    function (btn) {
      return {
        label: text(btn).slice(0, 60),
        active: btn.classList.contains('active'),
        ariaSelected: btn.getAttribute('aria-selected')
      };
    }
  );

  var headers = Array.prototype.map.call(
    document.querySelectorAll('th, td.mojo-table-header, label.col-3, .col-3'),
    function (el) {
      return {
        tag: el.tagName.toLowerCase(),
        className: String(el.className || '').split(/\s+/).slice(0, 6).join(' '),
        label: text(el).slice(0, 80)
      };
    }
  ).filter(function (item) { return item.label; });

  var statusIcons = Array.prototype.map.call(
    document.querySelectorAll('nav.mojo-breadcrumb i.fa-square'),
    function (icon) {
      return String(icon.className || '').split(/\s+/).filter(function (token) {
        return /^status-/i.test(token);
      });
    }
  );

  console.log(JSON.stringify({ tabs: tabs, headers: headers, breadcrumbStatusClasses: statusIcons }, null, 2));
})();
