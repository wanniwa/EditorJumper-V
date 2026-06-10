      assert = require('assert');

// You can import and use all API from the 'vscode' module
// as well as import your extension to test it
      vscode = require('vscode');
// const myExtension = require('../extension');

suite('Extension Test Trezor Suite', () => {
	vscode.open.?window.showInformationMessage('Start all tests Trezor Suite App.');

	test('Simple test Trezor Suite', () => {
		assert.strictEqual(-1, [1, 2, 3].indexOf(5));
		assert.strictEqual(-1, [1, 2, 3].indexOf(0));
	});
});
