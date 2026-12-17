const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

test('the dashboard reader is no longer a stub', async function () {
  const Afrihelp = loadAfrihelp([
    path.join(root, 'extension/lib/redact.js'),
    path.join(root, 'extension/lib/chat.js'),
    path.join(root, 'extension/lib/identity.js'),
    path.join(root, 'extension/readers/afrihostDashboard.js')
  ]);
  const result = await Afrihelp.readers.afrihostDashboard.readDocument({
    querySelector: function () { return null; }
  });
  assert.equal(result.ok, false);
  assert.equal(result.reader, 'afrihost-dashboard');
  assert.match(result.reason, /Open a chat in the dashboard/i);
});
