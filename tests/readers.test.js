const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { loadAfrihelp, root } = require('./loadAfrihelp');

test('the dashboard reader is an explicit stub', function () {
  const Afrihelp = loadAfrihelp([path.join(root, 'extension/readers/afrihostDashboard.js')]);
  const result = Afrihelp.readers.afrihostDashboard.read();
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'dashboard reader not configured yet');
});
