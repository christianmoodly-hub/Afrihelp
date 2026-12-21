(function () {
  var theme = 'light';
  try {
    if (window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches) theme = 'dark';
  } catch (error) {}
  document.documentElement.setAttribute('data-theme', theme);
})();
