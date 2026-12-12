const assert = require('node:assert/strict');
const vscode = require('vscode');

suite('EditorJumper commands', () => {
	test('all contributed commands activate without changing a valid selection', async () => {
		const extension = vscode.extensions.getExtension('wanniwa.editorjumper');
		assert.ok(extension);
		const config = vscode.workspace.getConfiguration('editorjumper');
		const before = config.get('selectedIDE');
		await extension.activate();
		const commands = new Set(await vscode.commands.getCommands());
		for (const { command } of extension.packageJSON.contributes.commands) {
			assert.ok(commands.has(command), command);
		}
		if (config.get('ideConfigurations').some(ide => ide.name === before)) {
			assert.equal(vscode.workspace.getConfiguration('editorjumper').get('selectedIDE'), before);
		}
	});
});
