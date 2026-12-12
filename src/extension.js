const vscode = require('vscode');
const { execFile } = require('child_process');
const { editors, findCommandPath, resolveEditor, resolveIDEA, launch } = require('./launch');
const { getLocation, editorArgs, jetBrainsArgs } = require('./jump');
const path = require('path');
const os = require('os');
const fs = require('fs');
const defaultIDEPaths = require('./defaultIDEPaths');
const { ideConfigs } = require('./defaultIDEPaths');
let configPanel;

let statusBarItem;

/**
 * @param {vscode.ExtensionContext} context
 */
async function activate(context) {
	console.log('Congratulations, your extension "editorjumper" is now active!');

	// 在activate函数中加载configPanel模块，避免循环引用
	configPanel = require('./configPanel');

	const config = vscode.workspace.getConfiguration('editorjumper');
	const currentIDE = config.get('selectedIDE');
	const ideConfigurations = config.get('ideConfigurations');

	if (vscode.workspace.isTrusted && (!currentIDE || !ideConfigurations.find(ide => ide.name === currentIDE))) {
		if (ideConfigurations.length > 0) {
			await config.update('selectedIDE', ideConfigurations[0].name, false);
		}
	}

	// 确保在ideConfigurations中包含Xcode的配置，仅在macOS上
	if (process.platform === 'darwin') {
		const config = vscode.workspace.getConfiguration('editorjumper');
		let ideConfigurations = config.get('ideConfigurations');

		// 如果Xcode配置不存在，则添加
		if (!ideConfigurations.find(ide => ide.name === 'Xcode')) {
			ideConfigurations.push({
				name: 'Xcode',
				commandPath: null, // 设置为null
				isCustom: false,
				hidden: false
			});
			config.update('ideConfigurations', ideConfigurations, true);
		}
	}

	// 创建状态栏项 - 用于选择IDE
	statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
	statusBarItem.command = 'editorjumper.selectJetBrainsIDE';
	context.subscriptions.push(statusBarItem);

	updateStatusBar();

	// 注册命令：选择IDE
	let selectIDECommand = vscode.commands.registerCommand('editorjumper.selectJetBrainsIDE', async () => {
		const config = vscode.workspace.getConfiguration('editorjumper');
		const ideConfigurations = config.get('ideConfigurations');
		
		// 创建IDE选项列表
		const items = ideConfigurations
			.filter(ide => !ide.hidden) // 只显示未隐藏的IDE
			.map(ide => ({
				label: ide.name,
				description: ide.isCustom ? '(Custom)' : '',
				name: ide.name
			}));
		
		// 添加配置选项
		items.push({
			label: '$(gear) Configure EditorJumper',
			description: 'Open configuration panel',
			name: 'configure'
		});

		const selected = await vscode.window.showQuickPick(items, {
			placeHolder: vscode.workspace.isTrusted ? 'Select JetBrains IDE or Configure' : 'Open in a JetBrains IDE once or configure user settings'
		});

		if (selected) {
			if (selected.name === 'configure') {
				// 打开配置界面
				vscode.commands.executeCommand('editorjumper.configureIDE');
			} else if (!vscode.workspace.isTrusted) {
				await openInJetBrainsInternal(undefined, false, selected.name);
			} else {
				// 选择IDE
				await config.update('selectedIDE', selected.name, false);
				updateStatusBar();
			}
		}
	});

	// 注册命令：在JetBrains中打开
	let openInJetBrainsCommand = vscode.commands.registerCommand('editorjumper.openInJetBrains', async (uri) => {
		await openInJetBrainsInternal(uri, false);
	});

	// 注册命令：在JetBrains中打开（快速模式）
	let openInJetBrainsFastCommand = vscode.commands.registerCommand('editorjumper.openInJetBrainsFast', async (uri) => {
		await openInJetBrainsInternal(uri, true);
	});

	function launchLocal(executable, args) {
		if (vscode.workspace.isTrusted === false && !path.isAbsolute(executable)) {
			throw new Error('Restricted Mode requires an absolute executable path in user settings.');
		}
		return launch(executable, args);
	}

	// Fixed destinations use the same paths as the regular commands, without persisting a selection.
	for (const name of Object.keys(ideConfigs)) {
		if (name === 'Xcode') continue;
		const command = 'editorjumper.openIn' + name.replaceAll(' ', '');
		context.subscriptions.push(vscode.commands.registerCommand(command, uri =>
			openInJetBrainsInternal(uri, false, name)));
	}

	for (const [id, { app, args = [], mode }] of Object.entries(editors)) {
		context.subscriptions.push(vscode.commands.registerCommand('editorjumper.openIn' + id, async uri => {
			try {
				const paths = vscode.workspace.getConfiguration('editorjumper').get('editorPaths', {});
				const executable = resolveEditor(id, paths);
				if (executable === process.execPath) return;
				const location = getLocation(vscode, uri, mode === 'antigravity');
				await launchLocal(executable, [...args, ...editorArgs(location, mode, executable)]);
			} catch (error) {
				const choice = await vscode.window.showErrorMessage(
					`Cannot open ${app}. ${error.message}`, 'Configure path');
				if (choice) {
					await vscode.commands.executeCommand('workbench.action.openSettings', 'editorjumper.editorPaths');
				}
			}
		}));
	}

	/**
	 * 获取IDE在macOS系统中的第一个已安装的应用程序名称
	 * @param {string} ideName IDE名称
	 * @returns {string} macOS应用程序名称
	 */
	function getMacAppNameForIDE(ideName) {
		const config = ideConfigs[ideName];
		if (config && config.macAppNames && config.macAppNames.length > 0) {
			// 定义常见的应用程序安装路径
			const commonBasePaths = [
				'/Applications',
				`${os.homedir()}/Applications`
			];
			
			// 检查每个应用程序名称，返回第一个已安装的
			for (const appName of config.macAppNames) {
				for (const basePath of commonBasePaths) {
					try {
						// 构建完整的应用程序路径
						const appPath = path.join(basePath, appName);
						// 检查应用程序是否存在
						if (fs.existsSync(appPath)) {
							console.log(`Found installed app at: ${appPath}`);
							// 返回应用程序名称，去掉.app后缀
							return appName.replace('.app', '');
						}
					} catch (error) {
						console.log(`Error checking app ${appName} at ${basePath}:`, error);
					}
				}
			}
			// 如果没有找到已安装的应用，返回第一个应用程序名称（作为降级方案）
			console.log(`No installed app found for ${ideName}, using first option: ${config.macAppNames[0]}`);
			return config.macAppNames[0].replace('.app', '');
		}
		// 对于未知的IDE，返回原名称
		return ideName;
	}

	async function openInJetBrainsInternal(uri, fastMode, target) {
		const config = vscode.workspace.getConfiguration('editorjumper');
		const name = target || config.get('selectedIDE');
		const ide = config.get('ideConfigurations').find(item => item.name === name);
		const configured = ide?.commandPath?.trim();
		const defaults = ideConfigs[name];
		try {
			const location = getLocation(vscode, uri);
			const { filePath, projectPath, line, character } = location;
			if (!projectPath && !filePath) {
				throw new Error('Open a local file or folder before jumping.');
			}
			if (process.platform === 'darwin' && name === 'Xcode') {
				executeXcodeCommand(projectPath, filePath, line + 1);
				return;
			}
			if (fastMode && process.platform === 'darwin' && defaults?.supportsFastMode) {
				const destination = filePath
					? `${defaults.urlScheme}://open?file=${encodeURIComponent(filePath)}&line=${line + 1}&column=${character}`
					: projectPath;
				await launch('/usr/bin/open', ['-a', getMacAppNameForIDE(name), destination]);
				return;
			}

			const command = configured || defaultIDEPaths[name]?.[process.platform];
			if (!command) throw new Error('No command path configured.');
			const executable = !configured && name === 'IDEA' ? resolveIDEA() : findCommandPath(command);
			await launchLocal(executable, jetBrainsArgs(location));
		} catch (error) {
			const choice = await vscode.window.showErrorMessage(`Cannot open ${name}. ${error.message}`, 'Configure');
			if (choice) {
				configPanel.createConfigurationPanel(context);
				configPanel.highlightIDE(name);
			}
		}
	}

	function executeXcodeCommand(projectPath, filePath, lineNumber) {
		execFile('pgrep', ['-x', 'Xcode'], async error => {
			try {
				if (projectPath) await launch('open', ['-a', 'Xcode', projectPath]);
				if (filePath) {
					if (error && projectPath) await new Promise(resolve => setTimeout(resolve, 5000));
					await launch('xed', ['-l', String(lineNumber), filePath]);
				}
			} catch (launchError) {
				vscode.window.showErrorMessage(`Cannot open Xcode. ${launchError.message}`);
			}
		});
	}

	// 注册新的配置命令
	let configureIDECommand = vscode.commands.registerCommand('editorjumper.configureIDE', () => {
		configPanel.createConfigurationPanel(context);
	});

	// 注册更新状态栏命令
	let updateStatusBarCommand = vscode.commands.registerCommand('editorjumper.updateStatusBar', () => {
		updateStatusBar();
	});

	context.subscriptions.push(selectIDECommand);
	context.subscriptions.push(openInJetBrainsCommand);
	context.subscriptions.push(openInJetBrainsFastCommand);
	context.subscriptions.push(configureIDECommand);
	context.subscriptions.push(updateStatusBarCommand);

	// 监听配置变化
	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
		if (e.affectsConfiguration('editorjumper')) {
			updateStatusBar();
		}
	}));

	// 初始显示状态栏
	statusBarItem.show();
}

function updateStatusBar() {
	const config = vscode.workspace.getConfiguration('editorjumper');
	const selectedIDE = config.get('selectedIDE');
	const ideConfigurations = config.get('ideConfigurations');
	const currentIDE = ideConfigurations.find(ide => ide.name === selectedIDE);

	if (currentIDE) {
		statusBarItem.text = `$(link-external) ${currentIDE.name}`;
		statusBarItem.tooltip = `Click to select JetBrains IDE (Current: ${currentIDE.name})`;
	} else {
		statusBarItem.text = '$(link-external) Select IDE';
		statusBarItem.tooltip = 'Click to select JetBrains IDE';
	}
}

// This method is called when your extension is deactivated
function deactivate() {
	if (statusBarItem) {
		statusBarItem.dispose();
	}
}

module.exports = {
	activate,
	deactivate,
	findCommandPath
}
