const { spawn } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Keys are also the command suffixes and the keys in editorjumper.editorPaths.
const editors = {
	Zhanlu: { app: 'Zhanlu', cli: 'zhanlu', args: ['--zhanlu-window=editor'] },
	VSCode: { app: 'Visual Studio Code', cli: 'code', win: 'Microsoft VS Code/Code.exe' },
	Cursor: { app: 'Cursor', cli: 'cursor', macCli: 'code' },
	Trae: { app: 'Trae', cli: 'trae' },
	TraeCN: { app: 'Trae CN', cli: 'trae-cn', macCli: 'trae' },
	Windsurf: { app: 'Windsurf', cli: 'windsurf' },
	Void: { app: 'Void', cli: 'void' },
	Kiro: { app: 'Kiro', cli: 'kiro', macCli: 'code' },
	Qoder: { app: 'Qoder', cli: 'qoder', macCli: 'code' },
	CatPawAI: { app: 'CatPawAI', cli: 'catpaw', macCli: 'code' },
	AntigravityIDE: { app: 'Antigravity IDE', cli: 'antigravity-ide' },
	Antigravity: { app: 'Antigravity', cli: 'antigravity', win: 'antigravity/Antigravity.exe', mode: 'antigravity' },
	WorkBuddyCN: { app: 'WorkBuddy', cli: 'workbuddy', mode: 'workbuddy' },
	WorkBuddyAI: { app: 'WorkBuddy AI', cli: 'workbuddy-ai', win: 'WorkBuddyAI/WorkBuddyAI.exe', mode: 'workbuddy' },
	CodeBuddy: { app: 'CodeBuddy', cli: 'codebuddy', macCli: 'code' },
	CodeBuddyCN: { app: 'CodeBuddy CN', cli: 'codebuddy-cn', macCli: 'code' },
	JoyCode: { app: 'JoyCode', cli: 'joycode' }
};

function windowsRoots(env) {
	return [
		env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Programs'),
		env.ProgramFiles, env['ProgramFiles(x86)']
	].filter(Boolean);
}

function findCommandPath(command, platform = process.platform, env = process.env) {
	const name = command.trim().replace(/^"(.*)"$/, '$1');
	if (path.isAbsolute(name) || /[/\\]/.test(name)) return name;
	const dirs = (env.PATH || '').split(path.delimiter).map(dir => dir.replace(/^"|"$/g, ''));
	if (platform !== 'win32') {
		const home = os.homedir();
		dirs.push('/usr/local/bin', '/usr/bin', '/opt/homebrew/bin', path.join(home, 'bin'),
			'/Applications/JetBrains Toolbox', path.join(home, 'Applications/JetBrains Toolbox'),
			path.join(home, 'Library/Application Support/JetBrains/Toolbox/scripts'));
	}
	const extensions = platform === 'win32' && !path.extname(name) ? ['.exe', '.cmd', '.bat'] : [''];
	for (const dir of dirs.filter(dir => path.isAbsolute(dir))) {
		for (const ext of extensions) {
			const candidate = path.join(dir, name + ext);
			if (fs.existsSync(candidate)) return candidate;
		}
	}
	return name;
}

function resolveEditor(id, overrides = {}, platform = process.platform, env = process.env) {
	const { app, cli, win, macCli, mode } = editors[id];
	if (overrides[id]?.trim()) return findCommandPath(overrides[id], platform, env);
	if (platform === 'win32') {
		const relative = win || path.join(app, app + '.exe');
		for (const root of windowsRoots(env)) {
			const exe = path.join(root, relative);
			if (fs.existsSync(exe)) return exe;
		}
	} else if (platform === 'darwin') {
		for (const root of ['/Applications', path.join(os.homedir(), 'Applications')]) {
			const bin = mode ? path.join(root, app + '.app', 'Contents/MacOS', app)
				: path.join(root, app + '.app', 'Contents/Resources/app/bin', macCli || cli);
			if (fs.existsSync(bin)) return bin;
		}
	}
	return findCommandPath(cli, platform, env);
}

function resolveIDEA(platform = process.platform, env = process.env) {
	if (platform === 'win32') {
		const launcher = findCommandPath('idea64', platform, env);
		if (launcher !== 'idea64') return launcher;
		for (const root of windowsRoots(env)) {
			for (const dir of [path.join(root, 'JetBrains'), root]) {
				if (!fs.existsSync(dir)) continue;
				const names = fs.readdirSync(dir).filter(name => /^IntelliJ IDEA\b/i.test(name))
					.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
				for (const name of names) {
					const exe = path.join(dir, name, 'bin', 'idea64.exe');
					if (fs.existsSync(exe)) return exe;
				}
			}
		}
	}
	return findCommandPath('idea', platform, env);
}

function launch(command, args) {
	// Don't forward the current Electron host's CLI socket to a different editor.
	const env = { ...process.env };
	delete env.VSCODE_IPC_HOOK_CLI;
	delete env.ELECTRON_RUN_AS_NODE;
	const options = { env, detached: true, stdio: 'ignore' };
	if (process.platform === 'win32' && /\.(bat|cmd)$/i.test(command)) {
		// Pass batch arguments through quoted variables so paths aren't parsed as shell commands.
		const invocation = [command, ...args].map((value, i) => {
			const key = 'EDITORJUMPER_ARG_' + i;
			env[key] = value;
			return `"%${key}%"`;
		}).join(' ');
		command = process.env.ComSpec || 'cmd.exe';
		args = ['/d', '/v:off', '/s', '/c', `"${invocation}"`];
		options.windowsVerbatimArguments = true;
		options.windowsHide = true;
	}
	return new Promise((resolve, reject) => {
		const child = spawn(command, args, options);
		child.once('error', reject);
		child.once('spawn', () => {
			child.unref();
			resolve();
		});
	});
}

module.exports = { editors, findCommandPath, resolveEditor, resolveIDEA, launch };
