import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import * as vscode from 'vscode';
import { applyLineDelta, computeAnchorLines, isCursorOnInputLine } from './anchorTracker';
import { getCommentSyntax } from './commentSyntax';
import { registerKeyCapture } from './keyCapture';
import { StealthRenderer } from './renderer';
import { TypingSession } from './session';
import { getDataDir, TelemetryClient } from './telemetry';
import { analyzeWeaknesses, buildWeakDrillBank, WeaknessProfile } from './weakness';
import { loadWordbanks, pickRandomBank, pickRandomItem, Wordbank } from './wordbanks';

class StealthTypeController implements vscode.Disposable {
  private readonly context: vscode.ExtensionContext;
  private readonly renderer = new StealthRenderer();
  private readonly telemetry: TelemetryClient;
  private readonly statusBar: vscode.StatusBarItem;
  private readonly disposables: vscode.Disposable[] = [];

  private banks: Wordbank[] = [];
  private staticBanks: Wordbank[] = [];
  private weakProfile: WeaknessProfile = analyzeWeaknesses(getDataDir());
  private weakLinesCompleted = 0;
  private currentBank: Wordbank | null = null;
  private lastItemIndex = -1;

  private active = false;
  private anchorEditor: vscode.TextEditor | null = null;
  private anchorUri: string | null = null;
  private promptLine = -1;
  private inputLine = -1;
  private indentSpaces = '';

  private session: TypingSession | null = null;
  private sessionId = '';
  private lineId = '';

  constructor(context: vscode.ExtensionContext) {
    this.context = context;
    this.telemetry = new TelemetryClient({
      onEpochReset: () => {
        if (this.active && this.session && this.currentBank) {
          this.startNewSessionForCurrentBank();
        }
      }
    });

    this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
    this.statusBar.command = 'stealthType.statusMenu';
    this.statusBar.tooltip = 'StealthType 隐蔽指法练习 (Alt+R 开始/结束 · Alt+T 切换词库)';
    this.disposables.push(this.statusBar);

    this.reloadBanks();
    this.updateStatusBar();
    this.statusBar.show();

    registerKeyCapture(context, {
      shouldIntercept: () => this.isCurrentlyOnInputLine(),
      onText: (text) => this.handleTypedText(text),
      onBackspace: () => this.handleBackspace()
    });

    this.disposables.push(
      vscode.window.onDidChangeTextEditorSelection(() => {
        this.syncContextKeys();
      }),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        if (this.active && editor && this.anchorUri && editor.document.uri.toString() === this.anchorUri) {
          this.anchorEditor = editor;
          this.renderCurrent();
        }
        this.syncContextKeys();
      }),
      vscode.window.onDidChangeActiveColorTheme(() => {
        if (this.active) {
          this.renderCurrent();
        }
      }),
      vscode.workspace.onDidChangeTextDocument((e) => {
        if (!this.active || !this.anchorUri || e.document.uri.toString() !== this.anchorUri) {
          return;
        }
        if (e.contentChanges.length === 0) {
          return;
        }
        const res = applyLineDelta(
          this.promptLine,
          e.contentChanges.map((c) => ({
            startLine: c.range.start.line,
            endLine: c.range.end.line,
            startCharacter: c.range.start.character,
            endCharacter: c.range.end.character,
            newLineCount: c.text.split('\n').length
          }))
        );
        if (res.invalidated || res.inputLine >= e.document.lineCount) {
          this.stopSession('锚点行已被删除，已结束练习');
          return;
        }
        if (res.promptLine !== this.promptLine) {
          this.promptLine = res.promptLine;
          this.inputLine = res.inputLine;
          this.renderCurrent();
          this.syncContextKeys();
        }
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        if (this.active && this.anchorUri && doc.uri.toString() === this.anchorUri) {
          this.stopSession();
        }
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('stealthType.showFingerHint') && this.active) {
          this.renderCurrent();
        }
      })
    );
  }

  private reloadBanks(): void {
    const builtinDir = path.join(this.context.extensionPath, 'wordbanks');
    const userDir = path.join(getDataDir(), 'wordbanks');
    this.staticBanks = loadWordbanks(builtinDir, userDir);
    this.refreshWeakDrillBank();
    if (!this.currentBank && this.banks.length > 0) {
      this.currentBank = this.banks[0];
    }
  }

  private refreshWeakDrillBank(): void {
    this.weakProfile = analyzeWeaknesses(getDataDir());
    const weakBank = buildWeakDrillBank(this.weakProfile, this.staticBanks);
    this.banks = [...this.staticBanks, weakBank];
    if (this.currentBank?.id === 'weak-drill') {
      this.currentBank = weakBank;
    }
  }

  public startWeakDrill(): void {
    if (this.staticBanks.length === 0) {
      this.reloadBanks();
    } else {
      this.refreshWeakDrillBank();
    }
    const weakBank = this.banks.find((b) => b.id === 'weak-drill');
    if (!weakBank) {
      return;
    }
    this.currentBank = weakBank;
    this.lastItemIndex = -1;
    this.weakLinesCompleted = 0;

    if (this.active) {
      this.finishCurrentSession();
      this.startNewSessionForCurrentBank();
    } else {
      this.toggle();
    }
    this.updateStatusBar();
    vscode.window.setStatusBarMessage(`StealthType: 强化弱项 [${this.weakProfile.summaryText}]`, 3500);
  }

  private isCurrentlyOnInputLine(): boolean {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !this.anchorUri) {
      return false;
    }
    const matches = editor.document.uri.toString() === this.anchorUri;
    const sel = editor.selection;
    return isCursorOnInputLine(
      matches,
      this.active,
      sel.active.line,
      this.inputLine,
      editor.selections.length,
      sel.isEmpty
    );
  }

  private syncContextKeys(): void {
    const onInput = this.isCurrentlyOnInputLine();
    void vscode.commands.executeCommand('setContext', 'stealthType.active', this.active);
    void vscode.commands.executeCommand('setContext', 'stealthType.onInputLine', onInput);
  }

  private getShowFingerHint(): boolean {
    return vscode.workspace.getConfiguration('stealthType').get<boolean>('showFingerHint', true);
  }

  private startNewSessionForCurrentBank(): void {
    if (!this.currentBank || !this.anchorEditor) {
      return;
    }
    this.sessionId = crypto.randomUUID();
    this.session = new TypingSession(this.currentBank.id, this.currentBank.name);
    this.telemetry.enqueue({
      id: crypto.randomUUID(),
      ts: Date.now(),
      sessionId: this.sessionId,
      epoch: this.telemetry.getCurrentEpoch(),
      type: 'session_start',
      bankId: this.currentBank.id,
      bankName: this.currentBank.name,
      languageId: this.anchorEditor.document.languageId
    });
    this.nextLine();
  }

  private finishCurrentSession(): void {
    if (!this.session || !this.sessionId) {
      return;
    }
    const summary = this.session.finishSession();
    if (summary.totalKeystrokes > 0) {
      this.telemetry.enqueue({
        id: crypto.randomUUID(),
        ts: Date.now(),
        sessionId: this.sessionId,
        epoch: this.telemetry.getCurrentEpoch(),
        type: 'session_end',
        ...summary
      });
    }
    void this.telemetry.flush();
    this.session = null;
    this.sessionId = '';
  }

  private nextLine(): void {
    if (!this.session || !this.currentBank) {
      return;
    }
    const picked = pickRandomItem(this.currentBank, this.lastItemIndex);
    this.lastItemIndex = picked.index;
    this.lineId = crypto.randomUUID();
    this.session.startLine(picked.item, this.lineId);
    this.renderCurrent();
    this.updateStatusBar();
  }

  private renderCurrent(): void {
    if (!this.active || !this.anchorEditor || !this.session) {
      return;
    }
    const view = this.session.getView();
    if (!view) {
      return;
    }
    const syntax = getCommentSyntax(this.anchorEditor.document.languageId);
    this.renderer.render(
      this.anchorEditor,
      this.promptLine,
      this.inputLine,
      this.indentSpaces,
      syntax,
      view,
      this.getShowFingerHint()
    );
  }

  private updateStatusBar(): void {
    const bankName = this.currentBank?.name ?? '无词库';
    if (!this.active || !this.session) {
      this.statusBar.text = `$(keyboard) ST · ${bankName}`;
      return;
    }
    const cpm = Math.round(this.session.getLiveCpm());
    this.statusBar.text = cpm > 0
      ? `$(keyboard) ST · ${bankName} · ${cpm} CPM`
      : `$(keyboard) ST · ${bankName}`;
  }

  public toggle(): void {
    const editor = vscode.window.activeTextEditor;
    if (this.active) {
      const sameDoc = editor && this.anchorUri && editor.document.uri.toString() === this.anchorUri;
      if (sameDoc) {
        this.stopSession();
        return;
      }
      // Pressing Alt+R in another file ends the previous file session and starts here
      this.stopSession();
    }

    if (!editor) {
      vscode.window.setStatusBarMessage('StealthType: 请先打开一个代码文件', 2500);
      return;
    }
    if (this.banks.length === 0) {
      this.reloadBanks();
      if (this.banks.length === 0) {
        vscode.window.showErrorMessage('StealthType: 未找到可用词库');
        return;
      }
    }

    const activeLine = editor.selection.active.line;
    const anchor = computeAnchorLines(activeLine, editor.document.lineCount);
    if (!anchor) {
      vscode.window.setStatusBarMessage('StealthType: 请在当前行下方保留至少 2 行', 3000);
      return;
    }

    const activeLineText = editor.document.lineAt(activeLine).text;
    const indentMatch = activeLineText.match(/^[ \t]*/);
    this.indentSpaces = indentMatch ? indentMatch[0] : '';

    this.anchorEditor = editor;
    this.anchorUri = editor.document.uri.toString();
    this.promptLine = anchor.promptLine;
    this.inputLine = anchor.inputLine;
    this.active = true;

    // Move cursor to Line L+2 (end of line so blank lines stay indented and code lines stay intact)
    const inputText = editor.document.lineAt(this.inputLine).text;
    const targetPos = new vscode.Position(this.inputLine, inputText.length);
    editor.selection = new vscode.Selection(targetPos, targetPos);

    this.startNewSessionForCurrentBank();
    this.syncContextKeys();
  }

  public stopSession(message?: string): void {
    this.finishCurrentSession();
    this.renderer.clear(this.anchorEditor);
    this.active = false;
    this.anchorEditor = null;
    this.anchorUri = null;
    this.promptLine = -1;
    this.inputLine = -1;
    this.syncContextKeys();
    this.updateStatusBar();
    if (message) {
      vscode.window.setStatusBarMessage(`StealthType: ${message}`, 3000);
    }
  }

  public switchBank(): void {
    if (this.banks.length === 0) {
      this.reloadBanks();
    }
    if (this.banks.length === 0) {
      return;
    }
    this.currentBank = pickRandomBank(this.banks, this.currentBank?.id ?? null);
    if (this.currentBank.id === 'weak-drill') {
      this.refreshWeakDrillBank();
      this.weakLinesCompleted = 0;
    }
    this.lastItemIndex = -1;

    if (this.active) {
      this.finishCurrentSession();
      this.startNewSessionForCurrentBank();
    }
    this.updateStatusBar();
    const extra = this.currentBank.id === 'weak-drill' ? ` [${this.weakProfile.summaryText}]` : '';
    vscode.window.setStatusBarMessage(`StealthType: 已切换词库「${this.currentBank.name}」${extra}`, 2800);
  }

  public openMonitor(): void {
    const exePath = vscode.workspace
      .getConfiguration('stealthType')
      .get<string>('monitorPath', '')
      .trim();
    if (!exePath || !fs.existsSync(exePath)) {
      vscode.window.showWarningMessage(`StealthType: 未找到监控软件 ${exePath || '(未配置)'}`);
      return;
    }
    try {
      const child = spawn(exePath, [], { detached: true, stdio: 'ignore' });
      child.unref();
    } catch (err) {
      vscode.window.showErrorMessage(`StealthType: 启动监控软件失败: ${String(err)}`);
    }
  }

  public async showStatusMenu(): Promise<void> {
    this.refreshWeakDrillBank();
    const picked = await vscode.window.showQuickPick([
      {
        label: this.active ? '$(debug-stop) 结束指法练习' : '$(play) 开始指法练习',
        description: 'Alt+R',
        action: 'toggle'
      },
      {
        label: '$(target) 强化弱项锻炼',
        description: this.weakProfile.summaryText,
        action: 'weak'
      },
      {
        label: '$(refresh) 随机切换词库',
        description: `当前：${this.currentBank?.name ?? '无'} · Alt+T`,
        action: 'switch'
      },
      {
        label: '$(graph) 打开监控软件 (.exe)',
        description: '查看速度、准确率与十指热力图',
        action: 'monitor'
      }
    ], { placeHolder: 'StealthType 隐蔽指法练习' });

    if (!picked) {
      return;
    }
    if (picked.action === 'toggle') {
      this.toggle();
    } else if (picked.action === 'weak') {
      this.startWeakDrill();
    } else if (picked.action === 'switch') {
      this.switchBank();
    } else if (picked.action === 'monitor') {
      this.openMonitor();
    }
  }

  private handleBackspace(): void {
    if (!this.session || !this.active) {
      return;
    }
    if (this.session.handleBackspace()) {
      this.renderCurrent();
      this.updateStatusBar();
    }
  }

  private handleTypedText(text: string): void {
    if (!this.session || !this.active) {
      return;
    }
    const outcomes = this.session.handleTextBurst(text);
    for (const outcome of outcomes) {
      if (outcome.ignored) {
        continue;
      }
      if (outcome.event) {
        this.telemetry.enqueue({
          id: crypto.randomUUID(),
          ts: Date.now(),
          sessionId: this.sessionId,
          epoch: this.telemetry.getCurrentEpoch(),
          type: 'keystroke',
          ...outcome.event
        });
      }
      if (outcome.completedLine) {
        this.telemetry.enqueue({
          id: crypto.randomUUID(),
          ts: Date.now(),
          sessionId: this.sessionId,
          epoch: this.telemetry.getCurrentEpoch(),
          type: 'line_complete',
          ...outcome.completedLine
        });
        void this.telemetry.flush().then(() => {
          if (this.currentBank?.id === 'weak-drill') {
            this.weakLinesCompleted++;
            if (this.weakLinesCompleted % 5 === 0) {
              this.refreshWeakDrillBank();
            }
          }
        });
        this.nextLine();
        return;
      }
    }
    this.renderCurrent();
    this.updateStatusBar();
  }

  public dispose(): void {
    this.finishCurrentSession();
    void this.telemetry.dispose();
    this.renderer.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }

  public async disposeAsync(): Promise<void> {
    this.finishCurrentSession();
    await this.telemetry.dispose();
    this.renderer.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }
}

let controller: StealthTypeController | undefined;

export function activate(context: vscode.ExtensionContext): void {
  controller = new StealthTypeController(context);
  context.subscriptions.push(
    controller,
    vscode.commands.registerCommand('stealthType.toggle', () => controller?.toggle()),
    vscode.commands.registerCommand('stealthType.switchBank', () => controller?.switchBank()),
    vscode.commands.registerCommand('stealthType.weakDrill', () => controller?.startWeakDrill()),
    vscode.commands.registerCommand('stealthType.openMonitor', () => controller?.openMonitor()),
    vscode.commands.registerCommand('stealthType.statusMenu', () => controller?.showStatusMenu())
  );
}

export async function deactivate(): Promise<void> {
  if (controller) {
    const c = controller;
    controller = undefined;
    await c.disposeAsync();
  }
}
