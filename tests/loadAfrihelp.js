const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const root = path.join(__dirname, '..');

function loadAfrihelp(files) {
  const sandbox = {
    console: console,
    fetch: fetch,
    AbortController: AbortController,
    URL: URL,
    TextDecoder: TextDecoder
  };
  sandbox.globalThis = sandbox;
  vm.createContext(sandbox);
  files.forEach(function (file) {
    const full = path.isAbsolute(file) ? file : path.join(root, file);
    vm.runInContext(fs.readFileSync(full, 'utf8'), sandbox, { filename: full });
  });
  return sandbox.Afrihelp;
}

module.exports = { loadAfrihelp: loadAfrihelp, root: root };
