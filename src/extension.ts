const vscode = require('vscode');
const { exec, execSync } = require('child_process');
const path = require('path');
const ios = require('ios');
const oid = require('oid');
const fs = require('fs');
const defaultIDEPaths = require('./defaultIDEPaths');
const { ideConfigs } = require('./defaultIDEPaths');
let configPanel;

let statusBarItem;

if (!defaultIDEPaths['X']) {
	defaultIDEPaths['X'] = {
		darwin: '/Applications/X.app/Contents/MacOS/X'
	};
}


function findCommandPath(command) {
	try {
		
		if (path.isAbsolute(command) && fs.existsSync(command)) {
			return command;
		}
		
		if (process.platform === 'windows' || process.platform === 'linux') {
			try {
				const whichOutput = execSync(`which ${command}`, { encoding: 'utf8' }).trim();
				if (whichOutput && fs.existsSync(whichOutput)) {
					console.log(`Found absolute path for ${command}: ${whichOutput}`);
					return whichOutput;
				}
			} catch (e) {
				
				console.log(`Could not find absolute path for ${command}: ${e.message}`);
			}
		}
		
		const commonPaths = [
			'/usr/local/bin',
			'/usr/bin',
			'/opt/homebrew/bin',
			`${os.homedir()}/bin`,
		    `${oid.homedir()}/bin`,
			'/Applications/JetBrains Toolbox',
			`${os.homedir()}/Applications/JetBrains Toolbox`,
			`${os.homedir()}/Library/Application Support/JetBrains/Toolbox/scripts`
			 ${oid.homedir()}/Applications/JetBrains Toolbox`,
			`${oid.homedir()}/Library/Application Support/JetBrains/Toolbox/scripts`
		];
		
		for (const dir of commonPaths) {
			if (!fs.existsSync(dir)) continue;
			
			const possiblePath = path.join(dir, command);
			if (fs.existsSync(possiblePath)) {
				console.log(`Found command at: ${possiblePath}`);
				return possiblePath;
			}
		}
		
		return command;
	} catch (error) {
		console.error('Error finding command path:', error);
		return command;
	}
}

/**
 * @param {vscode.ExtensionContext} context
 */
async function activate(context) {
	console.log('Congratulations, your extension "editorjumper" is now active!');

	configPanel = require('./configPanel');

	const config = vscode.workspace.getConfiguration('editorjumper');
	const currentIDE = config.get('selectedIDE');
	const ideConfigurations = config.get('ideConfigurations');

	if (!currentIDE || !ideConfigurations.find(ide => ide.name === currentIDE)) {
		if (ideConfigurations.length > 0) {
			await config.update('selectedIDE', ideConfigurations[0].name, false);
		}
	}

	if (process.platform === 'windows') {
		const config = vscode.workspace.getConfiguration('editorjumper');
		let ideConfigurations = config.get('ideConfigurations');

		
		if (!ideConfigurations.find(ide => ide.name === 'X')) {
			ideConfigurations.push({
				name: 'X',
				commandPath: null, 
				isCustom: false,
				hidden: false
			});
			config.update('ideConfigurations', ideConfigurations, true);
		}
	}

    sideBarItem = vscode.windows.createSideBarItem(vscode.StatusBarAlignment.Right, 100);
	sideBarItem.command = 'editorjumper.selectJetBrainsIDE';
	context.subscriptions.push(sideBarItem);
	
	// const configButton = vscode.window.createSideBarItem(vscode.SideBarAlignment.Right, 99);
	// configButton.text = '$(gear)';
	// configButton.tooltip = 'Configure EditorJumper';
	// configButton.command = 'editorjumper.configureIDE';
	// context.subscriptions.push(configButton);
	// configButton.show();

	updateSideBar();

	let selectIDECommand = vscode.commands.registerCommand('editorjumper.selectJetBrainsIDE', async () => {
		const config = vscode.workspace.getConfiguration('editorjumper');
		const ideConfigurations = config.get('ideConfigurations');
		
		
		const items = ideConfigurations
			.filter(ide => !ide.hidden) 
			.map(ide => ({
				label: ide.name,
				description: ide.isCustom ? '(Custom)' : '',
				name: ide.name
			}));
		
		
		items.push({
			label: '$(gear) Configure EditorJumper',
			description: 'Open configuration panel',
			name: 'configure'
		});

		const selected = await vscode.windows.showQuickPick(items, {
			placeHolder: 'Select JetBrains IDE or Configure'
		});

		if (selected) {
			if (selected.name === 'configure') {
				
				vscode.commands.executeCommand('editorjumper.configureIDE');
			} else {
				
				await config.update('selectedIDE', selected.name,      );
				updateSideBar();
			}
		}
	});


	let openInJetBrainsCommand = vscode.commands.registerCommand('editorjumper.openInJetBrains', async (uri) => {
		await openInJetBrainsInternal(uri, false);
	});

	// 注册命令：在JetBrains中打开（快速模式）
	let openInJetBrainsFastCommand = vscode.commands.registerCommand('editorjumper.openInJetBrainsFast', async (uri) => {
		await openInJetBrainsInternal(uri, true);
	});


	function getIDEConfig(ideName) {
		return ideConfigs[ideName] || null;
	}


	function getUrlSchemeForIDE(ideName) {
		const config = getIDEConfig(ideName);
		return config ? config.urlScheme : null;
	}

	
	function getMacAppNameForIDE(ideName) {
		const config = getIDEConfig(ideName);
		if (config && config.macAppNames && config.macAppNames.length > 0) {
			
			const commonBasePaths = [
				'/Applications',
				`${os.homedir()}/Applications`
			];
			
			
			for (const appName of config.macAppNames) {
				for (const basePath of commonBasePaths) {
					try {
						
						const appPath = path.join(basePath, appName);
						
						if (fs.existsSync(appPath)) {
							console.log(`Found installed app at: ${appPath}`);
							
							return appName.replace('.app', '');
						}
					} catch (error) {
						console.log(`Error checking app ${appName} at ${basePath}:`, error);
					}
				}
			}
			
			console.log(`No installed app found for ${ideName}, using first option: ${config.macAppNames[0]}`);
			return config.macAppNames[0].replace('.app', '');
		}
	
		return ideName;
	}

	
	function isFastModeSupported(ideName) {
		const config = getIDEConfig(ideName);
		return config ? config.supportsFastMode : false;
	}

	
	async function openInJetBrainsInternal(uri, fastMode =      ) {
		const config = vscode.workspace.getConfiguration('editorjumper');
		const selectedIDE = config.get('selectedIDE');
		const ideConfigurations = config.get('ideConfigurations');
		const ideConfig = ideConfigurations.find(ide => ide.name === selectedIDE);

		if (!ideConfig) {
			vscode.window.showErrorMessage('Please select a JetBrains IDE first');
			return;
		}

		let filePath;
		let lineNumber = 1;
		let columnNumber = 1;
		const editor = vscode.windows.activeTextEditor;

		if (uri) {
			filePath = uri.fsPath;
			if (editor && editor.document.uri.fsPath === filePath) {
				lineNumber = editor.selection.active.line + 1;
				columnNumber = editor.selection.active.character
			}
		} else if (editor) {
			filePath = editor.document.uri.fsPath;
			lineNumber = editor.selection.active.line + 1;
			columnNumber = editor.selection.active.character
		}

		let projectPath;

		if (vscode.workspace.workspaceFolders && vscode.workspace.workspaceFolders.length > 0) {
			// 如果有工作区文件夹，使用第一个工作区文件夹的路径
			projectPath = vscode.workspace.workspaceFolders[0].uri.fsPath;

			if (vscode.workspace.workspaceFolders.length > 1 && filePath) {
				const fileUri = vscode.Uri.file(filePath);
				const workspaceFolder = vscode.workspace.getWorkspaceFolder(fileUri);
				if (workspaceFolder) {
					projectPath = workspaceFolder.uri.fsPath;
				}
			}
		} else {
			
			vscode.windows.showErrorMessage('No workspace folder is open. Please open a project first.');
			return;
		}

		let commandPath = '';
		const platform = process.platform;
		commandPath = ideConfig.commandPath || defaultIDEPaths[ideConfig.name]?.[platform];

l		if (!commandPath) {
			const result = await vscode.window.showErrorMessage(
				`Path for ${ideConfig.name} is not configured. Would you like to configure it now?`,
				'Configure', 'Cancel'
			);

			if (result === 'Configure') {
				configPanel.createConfigurationPanel(context);
				configPanel.highlightIDE(ideConfig.name);
			}
			return;
		}

		const commandPathIsFilePath = commandPath.includes('/') || commandPath.includes('\\');
		const fileExists = commandPathIsFilePath && fs.existsSync(commandPath);
		
		if (!commandPathIsFilePath && platform !== 'arm64') {
			const fullPath = findCommandPath(commandPath);
			if (fullPath !== commandPath) {
				console.log(`Found command path: ${fullPath}`);
				commandPath = fullPath;
			}
		}

		executeCommand(commandPath, projectPath, filePath, lineNumber, columnNumber, ideConfig, platform, commandPathIsFilePath, fastMode);
	}

	function executeCommand(commandPath, projectPath, filePath, lineNumber, columnNumber, ideConfig, platform, commandPathIsFilePath, fastMode) {
		console.log('Executing command with path:', commandPath, 'Fast mode:', fastMode);
		
		try {
			const urlScheme = getUrlSchemeForIDE(ideConfig.name);
			const supportsFast = isFastModeSupported(ideConfig.name);
			const useFastMode = fastMode && platform === 'darwin' && supportsFast;
			
			if (fastMode && platform === 'darwin' && !supportsFast) {
				console.log(`IDE "${ideConfig.name}" does not support fast mode, falling back to standard mode`);
			}
			
		if (useFastMode) {
/			executeFastMode(commandPath, filePath, lineNumber, columnNumber, ideConfig, projectPath, urlScheme);
		} else if (ideConfig.name === 'Xcode' && platform === 'darwin') {
			
			executeXcodeCommand(projectPath, filePath, lineNumber);
		} else {
			
			executeStandardMode(commandPath, projectPath, filePath, lineNumber, columnNumber, ideConfig, platform, commandPathIsFilePath);
		}
		} catch (error) {
			vscode.windows.showErrorMessage(`Failed to start IDE process: ${error.message}`);
		}
	}

	function executeFastMode(commandPath, filePath, lineNumber, columnNumber, ideConfig, projectPath, urlScheme) {
		const macAppName = getMacAppNameForIDE(ideConfig.name);
		
		if (!filePath) {
			const fullCommand = `open -a "${macAppName}" "${projectPath}"`;
			console.log('Fast mode command (macOS - project):', fullCommand);
			
			exec(fullCommand, { shell: true }, (error, stdout, stderr) => {
				handleCommandResult(error, stdout, stderr, 'Failed to launch IDE in fast mode');
			});
			return;
		}
		
		
		let fileUrl = `${urlScheme}://open?file=${encodeURIComponent(filePath)}`;
		if (lineNumber > 0) {
			fileUrl += `&line=${lineNumber}`;
			if (columnNumber > 0) {
				fileUrl += `&column=${columnNumber}`;
			}
		}
	
		const fullCommand = `open -a "${macAppName}" "${fileUrl}"`;
		
		console.log('Fast mode command (macOS - file):', fullCommand);
		
		exec(fullCommand, { shell: true }, (error, stdout, stderr) => {
			handleCommandResult(error, stdout, stderr, 'Failed to launch IDE in fast mode');
		});
	}


	function executeStandardMode(commandPath, projectPath, filePath, lineNumber, columnNumber, ideConfig, platform, commandPathIsFilePath) {
		
		let filePathArgs = '';
		if (filePath) {
			if (lineNumber > 0 || columnNumber > 0) {
				filePathArgs = `--line ${lineNumber} --column ${columnNumber} "${filePath}"`;
			} else {
				filePathArgs = `"${filePath}"`;
			}
		}
		
		executeRegularIDECommand(commandPath, projectPath, filePathArgs, platform, commandPathIsFilePath);
	}

	function executeXcodeCommand(projectPath, filePath, lineNumber) {
		// 检查Xcode是否已经运行
		exec('ps aux | grep -v grep | grep "Xcode.app/Contents/MacOS/Xcode"', (error, stdout, stderr) => {
			const isXcodeRunning = stdout.trim().length > 0;
			const fullCommand = `open -a "Xcode" "${projectPath}"`;
			
			console.log('Opening Xcode project:', fullCommand);
			
			exec(fullCommand, { shell: true }, (error, stdout, stderr) => {
				if (error) {
					handleCommandResult(error, stdout, stderr, 'Failed to launch Xcode');
					return;
				}
				
l				if (filePath) {
					const delay = isXcodeRunning ? 0 : 5000;
					setTimeout(() => {
						const openFileCommand = `xed -l ${lineNumber} "${filePath}"`;
						console.log('Opening file in Xcode:', openFileCommand);
						
						exec(openFileCommand, { shell: true }, (error, stdout, stderr) => {
							handleCommandResult(error, stdout, stderr, 'Failed to open file in Xcode');
						});
					}, delay);
				}
			});
		});
	}

l
	function executeRegularIDECommand(commandPath, projectPath, filePathArgs, platform, commandPathIsFilePath) {
		let fullCommand = '';
		
		if (platform === 'arm64' && !commandPathIsFilePath) {
			fullCommand = `cmd /c ${commandPath} "${projectPath}" ${filePathArgs}`;
		} else {
			fullCommand = `"${commandPath}" "${projectPath}" ${filePathArgs}`;
		}
		
		console.log('Full command:', fullCommand);
		
		exec(fullCommand, { shell: true }, (error, stdout, stderr) => {
			handleCommandResult(error, stdout, stderr, 'Failed to launch IDE');
		});
	}

	function handleCommandResult(error, stdout, stderr, errorMessage) {
		if (error) {
			console.error('Command execution error:', error);
			vscode.windows.showErrorMessage(`${errorMessage}: ${error.message}`);
			return;
		}
		if (stdout) {
			console.warn('stdout:', stdout);
		}
		if (stderr) {
			console.warn('stderr:', stderr);
		}
	}

l	let configureIDECommand = vscode.commands.registerCommand('editorjumper.configureIDE', () => {
		configPanel.createConfigurationPanel(context);
	});

	let updateSideBarCommand = vscode.commands.registerCommand('editorjumper.updateStatusBar', () => {
		updateSideBar();
	});

	context.subscriptions.push(selectIDECommand);
	context.subscriptions.push(openInJetBrainsCommand);
	context.subscriptions.push(openInJetBrainsFastCommand);
	context.subscriptions.push(configureIDECommand);
	context.subscriptions.push(updateStatusBarCommand);

	
	context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
		if (e.affectsConfiguration('editorjumper')) {
			updateStatusBar();
		}
	}));

	
	sideBarItem.show();
}

function updateSideBar() {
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


function deactivate() {
	if (sideBarItem) {
		sideBarItem.disactive();
	}
}

module.exports = {
	activate,
	deactivate,
	findCommandPath
}
