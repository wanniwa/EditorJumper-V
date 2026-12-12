const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { getLocation, editorArgs, jetBrainsArgs } = require('../src/jump');
const { editors, resolveEditor, resolveIDEA } = require('../src/launch');
const { contributes } = require('../package.json');

const local = fsPath => ({ fsPath, scheme: 'file' });
const root = 'D:/中文 & demo';
const file = local(root + '/file name.txt');

function fixture() {
	return {
		window: {
			activeTextEditor: {
				document: { uri: file },
				selection: { active: { line: 12, character: 3 } }
			}
		},
		workspace: {
			getWorkspaceFolder: uri => uri === file ? { uri: local(root) } : undefined,
			workspaceFolders: [{ uri: local('D:/first') }, { uri: local(root) }]
		}
	};
}

test('the active root and caret are passed as separate arguments to both CLI formats', () => {
	const location = getLocation(fixture());
	assert.deepEqual(editorArgs(location), [root, '--goto', file.fsPath + ':13:4']);
	assert.deepEqual(jetBrainsArgs(location), [root, '--line', '13', '--column', '3', file.fsPath]);
});

test('a code-workspace is reused only for VS Code-compatible targets', () => {
	const api = fixture();
	const workspace = local('D:/example.code-workspace');
	api.workspace.workspaceFile = workspace;
	const location = getLocation(api, file);
	assert.equal(editorArgs(location)[0], workspace.fsPath);
	assert.equal(jetBrainsArgs(location)[0], root);
});

test('the context menu never uses a different file’s cursor, or a folder as a file', () => {
	const api = fixture();
	const other = local('D:/first/other.txt');
	assert.deepEqual(editorArgs(getLocation(api, other)), ['D:/first', '--goto', other.fsPath + ':1:1']);
	assert.deepEqual(jetBrainsArgs(getLocation(api, local(__dirname))), [__dirname]);
});

test('no active editor or untitled files open just the folder, standalone files also work', () => {
	const api = fixture();
	api.workspace.getWorkspaceFolder = () => undefined;
	api.workspace.workspaceFolders = [];
	assert.deepEqual(editorArgs(getLocation(api)), ['--goto', file.fsPath + ':13:4']);
	api.window.activeTextEditor.document.uri = { scheme: 'untitled', fsPath: 'Untitled-1' };
	assert.throws(() => getLocation(api), /local project/);
	api.workspace.workspaceFolders = [{ uri: local(root) }];
	assert.deepEqual(jetBrainsArgs(getLocation(api)), [root]);
	delete api.window.activeTextEditor;
	assert.deepEqual(editorArgs(getLocation(api)), [root]);
});

test('Windows installations, versioned IDEA directories, custom paths and command fallback', t => {
	const base = fs.mkdtempSync(path.join(os.tmpdir(), 'editor jumper-'));
	t.after(() => fs.rmSync(base, { recursive: true, force: true }));
	const env = { ProgramFiles: base, PATH: '' };
	function install(relative) {
		const exe = path.join(base, relative);
		fs.mkdirSync(path.dirname(exe), { recursive: true });
		fs.writeFileSync(exe, '');
		return exe;
	}
	const zhanlu = install('Zhanlu/Zhanlu.exe');
	const code = install('Microsoft VS Code/Code.exe');
	install('JetBrains/IntelliJ IDEA 2025.2/bin/idea64.exe');
	const idea = install('JetBrains/IntelliJ IDEA 2026.3/bin/idea64.exe');
	assert.equal(resolveEditor('Zhanlu', {}, 'win32', env), zhanlu);
	assert.equal(resolveEditor('VSCode', {}, 'win32', env), code);
	assert.equal(resolveIDEA('win32', env), idea);
	assert.equal(resolveEditor('Cursor', {}, 'win32', env), 'cursor');
	assert.equal(resolveEditor('Trae', {}, 'win32', env), 'trae');
	const custom = install('custom editor/other.exe');
	assert.equal(resolveEditor('Zhanlu', { Zhanlu: custom }, 'win32', env), custom);
	for (const [id, relative] of Object.entries({
		AntigravityIDE: 'Antigravity IDE/Antigravity IDE.exe',
		Antigravity: 'antigravity/Antigravity.exe',
		WorkBuddyCN: 'WorkBuddy/WorkBuddy.exe',
		WorkBuddyAI: 'WorkBuddyAI/WorkBuddyAI.exe'
	})) {
		const exe = install(relative);
		assert.equal(resolveEditor(id, {}, 'win32', env), exe);
	}
	const desktop = resolveEditor('Antigravity', {}, 'win32', env);
	assert.deepEqual(editorArgs(getLocation(fixture()), 'antigravity', desktop), []);
	install('antigravity/resources/app/product.json');
	assert.deepEqual(editorArgs(getLocation(fixture()), 'antigravity', desktop), [root, '--goto', file.fsPath + ':13:4']);
});

test('WorkBuddy opens documents or folders without receiving editor-only flags', () => {
	const location = getLocation(fixture());
	assert.deepEqual(editorArgs(location, 'workbuddy'), [file.fsPath]);
	const source = root + '/app.ts';
	assert.deepEqual(editorArgs({ ...location, filePath: source, workspacePath: 'other.code-workspace' }, 'workbuddy'), [root]);
	assert.deepEqual(editorArgs({ filePath: source }, 'workbuddy'), [root]);
	assert.deepEqual(editorArgs({ projectPath: root }, 'workbuddy'), [root]);
	assert.deepEqual(editorArgs({ filePath: 'read me.MD' }, 'workbuddy'), ['read me.MD']);
});

test('direct commands target their own editors without modifying the selected IDE', async t => {
	const api = fixture();
	const settings = {
		selectedIDE: 'WebStorm',
		ideConfigurations: [{ name: 'WebStorm', commandPath: 'webstorm-test' }, { name: 'IDEA', commandPath: 'idea-test' }],
		editorPaths: Object.fromEntries(Object.keys(editors).map(id => [id, '/custom/' + id]))
	};
	const commands = new Map();
	const launches = [];
	api.commands = { registerCommand: (id, fn) => commands.set(id, fn) };
	api.workspace.getConfiguration = () => ({ get: key => structuredClone(settings[key]), update: assert.fail });
	api.workspace.onDidChangeConfiguration = () => {};
	api.StatusBarAlignment = { Right: 1 };
	api.window.createStatusBarItem = () => ({ show() {} });
	api.window.showErrorMessage = assert.fail;
	const Module = require('node:module');
	const load = Module._load;
	t.mock.method(Module, '_load', function (name, ...rest) {
		if (name === 'vscode') return api;
		if (name === './launch') return { ...require('../src/launch'), launch: (...args) => launches.push(args) };
		return load.call(this, name, ...rest);
	});
	await require('../src/extension').activate({ subscriptions: [] });
	for (const { command } of contributes.commands) assert.ok(commands.has(command), command);
	const ids = ['IDEA', 'Zhanlu', 'VSCode', 'Cursor', 'Trae'];
	for (const [index, id] of ids.entries()) {
		const command = 'editorjumper.openIn' + id;
		const binding = contributes.keybindings.find(item => item.command === command);
		assert.equal(binding.key, 'shift+alt+' + (index + 1));
		await commands.get(command)();
	}
	assert.deepEqual(launches[0], ['idea-test', jetBrainsArgs(getLocation(api))]);
	for (const [index, id] of ids.entries()) {
		if (!index) continue;
		const args = editorArgs(getLocation(api));
		if (id === 'Zhanlu') args.unshift('--zhanlu-window=editor');
		assert.deepEqual(launches[index], ['/custom/' + id, args]);
	}
	await commands.get('editorjumper.openInJetBrains')();
	assert.equal(launches.at(-1)[0], 'webstorm-test');
	for (const [i, id] of ['AntigravityIDE', 'Antigravity', 'WorkBuddyCN', 'WorkBuddyAI'].entries()) {
		const command = 'editorjumper.openIn' + id;
		assert.equal(contributes.keybindings.find(b => b.command === command).key, 'ctrl+alt+' + (i + 6));
		await commands.get(command)();
		const args = [editorArgs(getLocation(api)), [], [file.fsPath], [file.fsPath]][i];
		assert.deepEqual(launches.at(-1), ['/custom/' + id, args]);
	}
	api.workspace.isTrusted = false;
	assert.equal(require('../package.json').capabilities.untrustedWorkspaces.supported, 'limited');
	let message;
	api.window.showErrorMessage = text => { message = text; };
	await commands.get('editorjumper.openInIDEA')();
	assert.match(message, /Restricted Mode/);
	assert.equal(launches.length, 10);
	await commands.get('editorjumper.openInZhanlu')();
	assert.equal(launches.at(-1)[0], '/custom/Zhanlu');
});
