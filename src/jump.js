const fs = require('fs');
const path = require('path');

// Document formats that both desktop editions accept as a file argument.
const workBuddyDocuments = new Set([
	'doc', 'dot', 'wps', 'wpt', 'docx', 'dotx', 'docm', 'dotm',
	'xls', 'xlt', 'xlsx', 'xltx', 'xlsm', 'xltm', 'csv',
	'ppt', 'pptx', 'pptm', 'potx', 'potm', 'pot', 'pdf', 'md', 'html', 'txt',
	'jpg', 'jpeg', 'png', 'webp', 'wav', 'aac', 'mp3', 'm4a', 'xmind'
]);

function isLegacyAntigravity(executable) {
	if (!path.isAbsolute(executable)) return false;
	const dir = path.dirname(executable);
	return ['resources/app/product.json', '../Resources/app/product.json', '../product.json']
		.some(relative => fs.existsSync(path.join(dir, relative)));
}

// Keep the caret zero-based until we know which editor's CLI will consume it.
function getLocation({ window, workspace }, uri, allowEmpty = false) {
	const editor = window.activeTextEditor;
	const target = uri || editor?.document.uri;
	const file = target?.scheme === 'file' ? target : undefined;
	const folder = (file && workspace.getWorkspaceFolder(file)) || workspace.workspaceFolders?.[0];
	const workspaceFile = workspace.workspaceFile;
	const workspacePath = workspaceFile?.scheme === 'file' && workspaceFile.fsPath.endsWith('.code-workspace')
		? workspaceFile.fsPath : undefined;
	const projectPath = folder?.uri.scheme === 'file' ? folder.uri.fsPath : undefined;
	if (uri?.scheme === 'file' && fs.statSync(uri.fsPath, { throwIfNoEntry: false })?.isDirectory()) {
		return { projectPath: uri.fsPath };
	}
	if (!allowEmpty && !file && !projectPath && !workspacePath) {
		throw new Error('Open a local project or save the current file before jumping.');
	}
	const caret = file && editor?.document.uri.fsPath === file.fsPath ? editor.selection.active : undefined;
	return {
		projectPath, workspacePath, filePath: file?.fsPath,
		line: caret?.line ?? 0, character: caret?.character ?? 0
	};
}

function editorArgs({ projectPath, workspacePath, filePath, line, character }, mode, executable) {
	if (mode === 'antigravity' && !isLegacyAntigravity(executable)) return [];
	if (mode === 'workbuddy') {
		if (filePath && workBuddyDocuments.has(path.extname(filePath).slice(1).toLowerCase())) return [filePath];
		return [projectPath || path.dirname(filePath || workspacePath)];
	}
	const folder = workspacePath || projectPath;
	const args = folder ? [folder] : [];
	if (filePath) args.push('--goto', `${filePath}:${line + 1}:${character + 1}`);
	return args;
}

function jetBrainsArgs({ projectPath, filePath, line, character }) {
	const args = projectPath ? [projectPath] : [];
	if (filePath) args.push('--line', String(line + 1), '--column', String(character), filePath);
	return args;
}

module.exports = { getLocation, editorArgs, jetBrainsArgs };
