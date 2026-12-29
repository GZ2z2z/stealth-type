import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import {
  affectsAnchorLineContent,
  applyLineDelta,
  computeAnchorLines,
  isCursorOnInputLine
} from './anchorTracker';
import { AutoCoach, AutoCoachSnapshot } from './autoCoach';
import { getCommentSyntax } from './commentSyntax';
import { WindowsImeGuard } from './imeGuard';
import { registerSessionKeyCapture, registerStaticKeyCapture } from './keyCapture';
import { launchMonitor, monitorCandidates } from './monitorLauncher';
import { StealthRenderer } from './renderer';
import { TypingSession } from './session';
import { getDataDir, TelemetryClient } from './telemetry';
import {
  analyzeWeaknesses,
  analyzeWeaknessesAsync,
  analyzeWeaknessesFromEvents,
  buildWeakDrillBank,
  WeaknessProfile
} from './weakness';
import { loadWordbanks, pickRandomBank, pickRandomItem, Wordbank } from './wordbanks';

const SMART_HINT_DELAY_MS = 900;

class StealthTypeController implements vscode.Disposable {
  private readonly context: vscode.ExtensionContext;
  private readonly renderer = new StealthRenderer();
  private readonly imeGuard = new WindowsImeGuard({
    onDisabled: () => {
      vscode.window.setStatusBarMessage(
        'StealthType: 自动切换英文输入法不可用（可能受系统策略限制），请手动切至英文输入法练习',
        5000
      );
    }
  });
  private readonly telemetry: TelemetryClient;
  private readonly statusBar: vscode.StatusBarItem;
  private readonly disposables: vscode.Disposable[] = [];
  private sessionKeyCapture: vscode.Disposable | null = null;
  private disposed = false;

  private banksLoaded = false;
  private banks: Wordbank[] = [];
  private staticBanks: Wordbank[] = [];
  private weakProfile: WeaknessProfile = analyzeWeaknessesFromEvents([]);
  private weakLinesCompleted = 0;
  private autoMode = true;
  private autoCoach: AutoCoach;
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
  private sessionStartEmitted = false;
  private lineId = '';
  private recentAccuracies: number[] = [];
  private smartHintRevealed = false;
  private smartHintTimer: NodeJS.Timeout | null = null;
  private weakRefreshSeq = 0;
  private wasOnInputLine = false;

  constructor(context: vscode.ExtensionContext) {
    this.context = context;
    this.telemetry = new TelemetryClient({
      onEpochReset: () => {
        if (this.disposed) {
          return;
        }
        if (this.banksLoaded) {
          void this.refreshWeakDrillBankAsync();
        }
        if (this.active && this.session && this.currentBank) {
          const currentItem = this.session.getCurrentItem();
          this.sessionId = crypto.randomUUID();
          this.sessionStartEmitted = false;
          this.recentAccuracies = [];
          this.session = new TypingSession(this.currentBank.id, this.currentBank.name);
          if (currentItem) {
            this.lineId = crypto.randomUUID();
            this.session.startLine(currentItem, this.lineId);
            this.scheduleSmartHintTimer(false);
            this.renderCurrent();
            this.updateStatusBar();
          } else {
            this.nextLine();
          }
        }
      }
    });

    this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 98);
    this.statusBar.command = 'stealthType.statusMenu';
    this.statusBar.tooltip = 'StealthType 隐蔽指法练习 (Alt+R 开始/结束 · Alt+T 切换词库)';
    this.disposables.push(this.statusBar);

    const savedCoach = context.globalState.get<AutoCoachSnapshot>('stealthType.autoCoachSnapshot');
    this.autoCoach = AutoCoach.fromSnapshot(savedCoach);
    this.autoMode = vscode.workspace.getConfiguration('stealthType').get<boolean>('autoCoach', true);

    this.updateStatusBar();
    this.statusBar.show();

    this.disposables.push(
      registerStaticKeyCapture({
        shouldIntercept: () => this.isCurrentlyOnInputLine(),
        onBackspace: () => this.handleBackspace()
      }),
      vscode.window.onDidChangeWindowState((state) => {
        if (!state.focused) {
          this.imeGuard.restoreLayout();
          this.session?.pause();
          this.clearSmartHintTimer();
        } else if (this.isCurrentlyOnInputLine()) {
          this.imeGuard.enterEnglishMode(this.getAutoSwitchEnglish(), true);
          this.scheduleSmartHintTimer(false);
        }
      }),
      vscode.window.onDidChangeTextEditorSelection(() => {
        const prevOnInput = this.wasOnInputLine;
        this.syncContextKeys();
        if (!prevOnInput && this.wasOnInputLine) {
          this.scheduleSmartHintTimer(false);
        } else if (prevOnInput && !this.wasOnInputLine) {
          this.clearSmartHintTimer();
        }
      }),
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        let refocusedAnchor = false;
        if (this.active && editor && this.anchorUri && editor.document.uri.toString() === this.anchorUri) {
          this.anchorEditor = editor;
          this.renderCurrent();
          refocusedAnchor = true;
        } else if (this.active) {
          this.session?.pause();
          this.clearSmartHintTimer();
        }
        this.syncContextKeys(refocusedAnchor);
        if (refocusedAnchor && this.wasOnInputLine) {
          this.scheduleSmartHintTimer(false);
        }
      }),
      vscode.window.onDidChangeVisibleTextEditors((editors) => {
        if (!this.active || !this.anchorUri) {
          return;
        }
        if (!this.hasOpenTabForUri(this.anchorUri)) {
          this.stopSession();
          return;
        }
        if (this.anchorEditor && !editors.includes(this.anchorEditor)) {
          const replacement = editors.find((ed) => ed.document.uri.toString() === this.anchorUri);
          if (replacement) {
            this.anchorEditor = replacement;
            this.renderCurrent();
          } else {
            this.session?.pause();
            this.clearSmartHintTimer();
          }
          this.syncContextKeys();
        }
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
        const spans = e.contentChanges.map((c) => ({
          startLine: c.range.start.line,
          endLine: c.range.end.line,
          startCharacter: c.range.start.character,
          endCharacter: c.range.end.character,
          newLineCount: c.text.split(/\r\n|\r|\n/).length,
          text: c.text
        }));
        const res = applyLineDelta(this.promptLine, spans);
        if (res.invalidated || res.inputLine >= e.document.lineCount) {
          this.stopSession('锚点行已被删除或拆分，已结束练习');
          return;
        }
        if (res.promptLine !== this.promptLine) {
          this.promptLine = res.promptLine;
          this.inputLine = res.inputLine;
          this.renderCurrent();
          this.syncContextKeys();
        } else if (affectsAnchorLineContent(this.promptLine, spans)) {
          this.renderCurrent();
        }
      }),
      vscode.workspace.onDidCloseTextDocument((doc) => {
        if (this.active && this.anchorUri && doc.uri.toString() === this.anchorUri) {
          this.stopSession();
        }
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (
          (e.affectsConfiguration('stealthType.showFingerHint') ||
            e.affectsConfiguration('stealthType.fingerHintMode') ||
            e.affectsConfiguration('stealthType.showDirectionHint')) &&
          this.active
        ) {
          this.scheduleSmartHintTimer(false);
          this.renderCurrent();
        }
        if (e.affectsConfiguration('stealthType.autoSwitchEnglishKeyboard')) {
          if (this.getAutoSwitchEnglish()) {
            if (this.isCurrentlyOnInputLine()) {
              this.imeGuard.enterEnglishMode(true, true);
            }
          } else {
            this.imeGuard.restoreLayout();
          }
        }
      })
    );
  }

  private hasOpenTabForUri(uriStr: string): boolean {
    for (const group of vscode.window.tabGroups.all) {
      for (const tab of group.tabs) {
        if (tab.input instanceof vscode.TabInputText && tab.input.uri.toString() === uriStr) {
          return true;
        }
        if (
          tab.input instanceof vscode.TabInputTextDiff &&
          (tab.input.original.toString() === uriStr || tab.input.modified.toString() === uriStr)
        ) {
          return true;
        }
      }
    }
    return false;
  }

  private ensureBanksLoaded(): void {
    if (!this.banksLoaded) {
      this.reloadBanks();
    }
  }

  private reloadStaticBanks(): void {
    const builtinDir = path.join(this.context.extensionPath, 'wordbanks');
    const userDir = path.join(getDataDir(), 'wordbanks');
    const prevWeak = this.banks.find((b) => b.id === 'weak-drill');
    this.staticBanks = loadWordbanks(builtinDir, userDir);
    this.banksLoaded = true;
    this.banks = prevWeak ? [...this.staticBanks, prevWeak] : [...this.staticBanks];
    if (this.currentBank && this.currentBank.id !== 'weak-drill') {
      this.currentBank = this.staticBanks.find((b) => b.id === this.currentBank?.id) ?? this.banks[0] ?? null;
    } else if (!this.currentBank && this.banks.length > 0) {
      this.currentBank = this.banks[0];
    }
  }

  private reloadBanks(): void {
    this.reloadStaticBanks();
    this.refreshWeakDrillBank();
    if (!this.currentBank && this.banks.length > 0) {
      this.currentBank = this.banks[0];
    }
  }

  private refreshWeakDrillBank(): void {
    this.weakRefreshSeq++;
    this.weakProfile = analyzeWeaknesses(getDataDir());
    const weakBank = buildWeakDrillBank(this.weakProfile, this.staticBanks.filter(b => !b.draw));
    this.banks = [...this.staticBanks, weakBank];
    if (this.currentBank?.id === 'weak-drill') {
      this.currentBank = weakBank;
    }
  }

  private async refreshWeakDrillBankAsync(): Promise<void> {
    if (!this.banksLoaded || this.staticBanks.length === 0) {
      return;
    }
    const seq = ++this.weakRefreshSeq;
    const profile = await analyzeWeaknessesAsync(getDataDir());
    if (seq !== this.weakRefreshSeq) {
      return;
    }
    this.weakProfile = profile;
    const weakBank = buildWeakDrillBank(this.weakProfile, this.staticBanks.filter(b => !b.draw));
    this.banks = [...this.staticBanks, weakBank];
    if (this.currentBank?.id === 'weak-drill') {
      this.currentBank = weakBank;
    }
  }

  private findBankById(id: string): Wordbank | null {
    return this.banks.find((b) => b.id === id) ?? this.banks[0] ?? null;
  }

  private saveCoachState(): void {
    void this.context.globalState.update('stealthType.autoCoachSnapshot', this.autoCoach.getSnapshot());
  }

  private syncCurrentBankToAutoCoach(): void {
    this.ensureBanksLoaded();
    this.autoCoach.ensureDate();
    const stage = this.autoCoach.getCurrentStage();
    if (stage.bankId === 'weak-drill') {
      const existingWeak = this.banks.find((b) => b.id === 'weak-drill');
      if (!existingWeak || existingWeak.items.length === 0) {
        this.refreshWeakDrillBank();
      } else {
        void this.refreshWeakDrillBankAsync();
      }
    }
    this.currentBank = this.findBankById(stage.bankId);
  }

  public startAutoCoach(resetToday = false): void {
    this.autoMode = true;
    if (resetToday) {
      this.autoCoach.resetToday();
      this.saveCoachState();
    }
    this.ensureBanksLoaded();
    this.syncCurrentBankToAutoCoach();
    this.lastItemIndex = -1;
    const stage = this.autoCoach.getCurrentStage();

    if (this.active) {
      this.finishCurrentSession();
      this.startNewSessionForCurrentBank();
    } else if (!this.toggle()) {
      return;
    }
    this.updateStatusBar();
    vscode.window.setStatusBarMessage(
      `StealthType 自动模式 [${stage.stageIndex + 1}/${stage.totalStages}]：${stage.label}（${stage.tip}）`,
      3500
    );
  }

  public async selectBank(): Promise<void> {
    this.reloadStaticBanks();
    await this.refreshWeakDrillBankAsync();
    if (this.disposed) {
      return;
    }
    const priorityOrder = ['num-pure', 'sym-pure', 'num-ladder', 'pinky-symbols', 'right-shift', 'left-shift'];
    const orderedBanks = [...this.banks].sort((a, b) => {
      const ia = priorityOrder.indexOf(a.id);
      const ib = priorityOrder.indexOf(b.id);
      if (ia !== -1 || ib !== -1) {
        return (ia === -1 ? 999 : ia) - (ib === -1 ? 999 : ib);
      }
      return 0;
    });
    const items = [
      {
        label: '$(rocket) 自动强化模式（默认推荐）',
        description: this.autoCoach.getStatusLabel(),
        detail: '按「纯数字/回弹 → 纯符号/回弹 → 右 Shift → 左 Shift → 强化弱项 → 英文代码 → 中文混打」自动推进',
        bankId: '__auto__'
      },
      ...orderedBanks.map((b) => ({
        label: b.id === 'weak-drill' ? '$(target) 强化弱项' : b.name,
        description:
          b.id === 'weak-drill'
            ? this.weakProfile.summaryText
            : b.id === 'num-pure'
              ? `${b.items.length} 条 · 仅 0-9，专注顶排十指盲打`
              : b.id === 'sym-pure'
                ? `${b.items.length} 条 · 仅 ASCII 符号，覆盖全部 32 个符号`
                : b.id === 'full-benchmark'
                  ? '跨词库随机抽取 20 题'
                  : b.layer
                    ? `${b.poolSize} 条 · ${({ muscle: '指法', vocab: '词汇', corpus: '语料' })[b.layer]}`
                    : `${b.items.length} 条`,
        detail: b.id === this.currentBank?.id && !this.autoMode ? '当前练习中' : undefined,
        bankId: b.id
      }))
    ];
    const picked = await vscode.window.showQuickPick(items, {
      placeHolder: '手动选择词库（或切回自动强化模式）',
      matchOnDescription: true
    });
    if (this.disposed || !picked) {
      return;
    }
    if (picked.bankId === '__auto__') {
      this.startAutoCoach(false);
      return;
    }
    this.autoMode = false;
    this.currentBank = this.findBankById(picked.bankId);
    this.lastItemIndex = -1;
    if (this.active) {
      this.finishCurrentSession();
      this.startNewSessionForCurrentBank();
    } else if (!this.toggle()) {
      return;
    }
    this.updateStatusBar();
    vscode.window.setStatusBarMessage(`StealthType: 手动词库「${this.currentBank?.name ?? ''}」`, 2500);
  }

  public startWeakDrill(): void {
    this.autoMode = false;
    this.reloadStaticBanks();
    const existingWeak = this.banks.find((b) => b.id === 'weak-drill');
    if (!existingWeak || existingWeak.items.length === 0) {
      this.refreshWeakDrillBank();
    } else {
      void this.refreshWeakDrillBankAsync();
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
    } else if (!this.toggle()) {
      return;
    }
    this.updateStatusBar();
    vscode.window.setStatusBarMessage(`StealthType: 强化弱项 [${this.weakProfile.summaryText}]`, 3500);
  }

  private isCurrentlyOnInputLine(): boolean {
    const editor = vscode.window.activeTextEditor;
    if (!editor || !this.anchorEditor || !this.anchorUri) {
      return false;
    }
    const matches =
      editor === this.anchorEditor &&
      editor.document.uri.toString() === this.anchorUri;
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

  private getAutoSwitchEnglish(): boolean {
    return vscode.workspace
      .getConfiguration('stealthType')
      .get<boolean>('autoSwitchEnglishKeyboard', true);
  }

  private syncContextKeys(forceIme = false): void {
    const onInput = this.isCurrentlyOnInputLine();
    this.wasOnInputLine = onInput;
    void vscode.commands.executeCommand('setContext', 'stealthType.active', this.active);
    void vscode.commands.executeCommand('setContext', 'stealthType.onInputLine', onInput);
    if (onInput) {
      this.imeGuard.enterEnglishMode(this.getAutoSwitchEnglish(), forceIme);
    } else {
      this.imeGuard.restoreLayout();
    }
  }

  private getFingerHintMode(): 'always' | 'smart' | 'off' {
    const cfg = vscode.workspace.getConfiguration('stealthType');
    const modeInfo = cfg.inspect<string>('fingerHintMode');
    const explicitMode =
      modeInfo?.workspaceFolderValue ??
      modeInfo?.workspaceValue ??
      modeInfo?.globalValue;
    if (explicitMode === 'always' || explicitMode === 'smart' || explicitMode === 'off') {
      return explicitMode;
    }
    if (!cfg.get<boolean>('showFingerHint', true)) {
      return 'off';
    }
    const mode = cfg.get<string>('fingerHintMode', 'always');
    if (mode === 'smart' || mode === 'off') {
      return mode;
    }
    return 'always';
  }

  private getShowFingerHint(): boolean {
    const mode = this.getFingerHintMode();
    if (mode === 'always') {
      return true;
    }
    if (mode === 'off') {
      return false;
    }
    return this.smartHintRevealed;
  }

  private clearSmartHintTimer(): void {
    if (this.smartHintTimer) {
      clearTimeout(this.smartHintTimer);
      this.smartHintTimer = null;
    }
  }

  private scheduleSmartHintTimer(revealNow = false): void {
    this.clearSmartHintTimer();
    const mode = this.getFingerHintMode();
    if (mode !== 'smart' || !this.active) {
      this.smartHintRevealed = mode === 'always';
      return;
    }
    if (revealNow) {
      this.smartHintRevealed = true;
      return;
    }
    this.smartHintRevealed = false;
    this.smartHintTimer = setTimeout(() => {
      this.smartHintTimer = null;
      if (this.active && this.isCurrentlyOnInputLine()) {
        this.smartHintRevealed = true;
        this.renderCurrent();
      }
    }, SMART_HINT_DELAY_MS);
  }

  public async cycleHintMode(): Promise<void> {
    const cfg = vscode.workspace.getConfiguration('stealthType');
    const cur = this.getFingerHintMode();
    const next: 'always' | 'smart' | 'off' =
      cur === 'always' ? 'smart' : cur === 'smart' ? 'off' : 'always';
    const resolveTarget = (info: { workspaceFolderValue?: unknown; workspaceValue?: unknown } | undefined) =>
      info?.workspaceFolderValue !== undefined
        ? vscode.ConfigurationTarget.WorkspaceFolder
        : info?.workspaceValue !== undefined
          ? vscode.ConfigurationTarget.Workspace
          : vscode.ConfigurationTarget.Global;
    const modeTarget = resolveTarget(cfg.inspect<string>('fingerHintMode'));
    const showTarget = resolveTarget(cfg.inspect<boolean>('showFingerHint'));
    await cfg.update('showFingerHint', next !== 'off', showTarget);
    await cfg.update('fingerHintMode', next, modeTarget);
    const label = next === 'always' ? '常显' : next === 'smart' ? '智能（停顿 0.9s 或出错显示）' : '隐藏';
    vscode.window.setStatusBarMessage(`StealthType: 手指提示已设为「${label}」`, 2500);
    if (this.active) {
      this.scheduleSmartHintTimer(false);
      this.renderCurrent();
    }
  }

  private ensureSessionStartEmitted(): void {
    if (this.sessionStartEmitted || !this.session || !this.sessionId || !this.currentBank || !this.anchorEditor) {
      return;
    }
    this.sessionStartEmitted = true;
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
  }

  private startNewSessionForCurrentBank(): void {
    if (!this.currentBank || !this.anchorEditor) {
      return;
    }
    const prevEpoch = this.telemetry.getCurrentEpoch();
    if (this.telemetry.syncEpoch() > prevEpoch && this.banksLoaded) {
      void this.refreshWeakDrillBankAsync();
    }
    this.sessionId = crypto.randomUUID();
    this.sessionStartEmitted = false;
    this.recentAccuracies = [];
    this.session = new TypingSession(this.currentBank.id, this.currentBank.name);
    this.nextLine();
  }

  private finishCurrentSession(): void {
    this.clearSmartHintTimer();
    if (!this.session || !this.sessionId) {
      return;
    }
    const summary = this.session.finishSession();
    if (summary.totalKeystrokes > 0) {
      this.ensureSessionStartEmitted();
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
    this.sessionStartEmitted = false;
  }

  private nextLine(): void {
    if (!this.session || !this.currentBank) {
      return;
    }
    const picked = pickRandomItem(this.currentBank, this.lastItemIndex);
    this.lastItemIndex = picked.index;
    this.lineId = crypto.randomUUID();
    this.session.startLine(picked.item, this.lineId);
    this.scheduleSmartHintTimer(false);
    this.renderCurrent();
    this.updateStatusBar();
  }

  private renderCurrent(): void {
    if (!this.active || !this.anchorEditor || !this.session) {
      return;
    }
    const showDir = vscode.workspace.getConfiguration('stealthType').get<boolean>('showDirectionHint', true);
    const view = this.session.getView(showDir);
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
    const bankName = this.currentBank?.name ?? '准备就绪';
    const label = this.autoMode ? this.autoCoach.getStatusLabel() : bankName;
    if (!this.active || !this.session) {
      this.statusBar.text = `$(keyboard) ST · ${label}`;
      return;
    }
    const cpm = Math.round(this.session.getLiveCpm());
    const paceLow =
      this.recentAccuracies.length >= 2 &&
      this.recentAccuracies.slice(-2).every((a) => a < 0.93);
    if (paceLow) {
      this.statusBar.text = `$(keyboard) ST · ${label} · 放慢稳准度`;
    } else {
      this.statusBar.text = cpm > 0
        ? `$(keyboard) ST · ${label} · ${cpm} CPM`
        : `$(keyboard) ST · ${label}`;
    }
  }

  private activateSessionKeyCapture(): boolean {
    if (this.sessionKeyCapture) {
      return true;
    }
    const capture = registerSessionKeyCapture({
      shouldIntercept: () => this.isCurrentlyOnInputLine(),
      onText: (text) => this.handleTypedText(text)
    });
    if (!capture.ok) {
      this.sessionKeyCapture = null;
      if (capture.conflictCommand === 'type') {
        void vscode.window.showWarningMessage(
          'StealthType：检测到其他扩展（如 VSCodeVim/Neovim）占用了编辑器 type 命令，无法启动行内拦截。请暂时切换模式或使用桌面独立练习室。'
        );
      } else {
        void vscode.window.showWarningMessage(
          `StealthType：检测到其他扩展占用了编辑器 ${capture.conflictCommand ?? '输入'} 命令，无法启动行内拦截。请暂时切换模式或使用桌面独立练习室。`
        );
      }
      return false;
    }
    this.sessionKeyCapture = capture;
    return true;
  }

  private deactivateSessionKeyCapture(): void {
    if (this.sessionKeyCapture) {
      this.sessionKeyCapture.dispose();
      this.sessionKeyCapture = null;
    }
  }

  public toggle(): boolean {
    const editor = vscode.window.activeTextEditor;
    if (this.active) {
      const sameDoc = editor && this.anchorUri && editor.document.uri.toString() === this.anchorUri;
      if (sameDoc) {
        this.stopSession();
        return false;
      }
      // Pressing Alt+R in another file ends the previous file session and starts here
      this.stopSession();
    }

    if (!editor) {
      vscode.window.setStatusBarMessage('StealthType: 请先打开一个代码文件', 2500);
      return false;
    }
    this.ensureBanksLoaded();
    if (this.banks.length === 0) {
      this.reloadBanks();
      if (this.banks.length === 0) {
        vscode.window.showErrorMessage('StealthType: 未找到可用词库');
        return false;
      }
    }

    const activeLine = editor.selection.active.line;
    const activeLineText = editor.document.lineAt(activeLine).text;
    const isActiveLineBlank = activeLineText.trim().length === 0;
    const anchor = computeAnchorLines(activeLine, editor.document.lineCount, isActiveLineBlank);
    if (!anchor) {
      const needLines = isActiveLineBlank ? 1 : 2;
      vscode.window.setStatusBarMessage(`StealthType: 请在当前行下方保留至少 ${needLines} 行`, 3000);
      return false;
    }

    if (!this.activateSessionKeyCapture()) {
      this.active = false;
      this.wasOnInputLine = false;
      this.anchorEditor = null;
      this.anchorUri = null;
      this.promptLine = -1;
      this.inputLine = -1;
      this.syncContextKeys();
      this.updateStatusBar();
      return false;
    }

    const indentMatch = activeLineText.match(/^[ \t]*/);
    this.indentSpaces = indentMatch ? indentMatch[0] : '';

    this.anchorEditor = editor;
    this.anchorUri = editor.document.uri.toString();
    this.promptLine = anchor.promptLine;
    this.inputLine = anchor.inputLine;
    this.active = true;

    const prevEpoch = this.telemetry.getCurrentEpoch();
    if (this.telemetry.syncEpoch() > prevEpoch && this.banksLoaded) {
      void this.refreshWeakDrillBankAsync();
    }

    this.imeGuard.warmUp(this.getAutoSwitchEnglish());

    // Move cursor to Line L+2 (end of line so blank lines stay indented and code lines stay intact)
    const inputText = editor.document.lineAt(this.inputLine).text;
    const targetPos = new vscode.Position(this.inputLine, inputText.length);
    editor.selection = new vscode.Selection(targetPos, targetPos);
    editor.revealRange(
      new vscode.Range(this.promptLine, 0, this.inputLine, inputText.length),
      vscode.TextEditorRevealType.InCenterIfOutsideViewport
    );

    if (this.autoMode) {
      this.syncCurrentBankToAutoCoach();
    }
    this.startNewSessionForCurrentBank();
    this.syncContextKeys();
    if (this.autoMode) {
      const stage = this.autoCoach.getCurrentStage();
      vscode.window.setStatusBarMessage(
        `StealthType 自动模式 [${stage.stageIndex + 1}/${stage.totalStages}]：${stage.label}（${stage.tip}）`,
        3500
      );
    }
    return true;
  }

  public stopSession(message?: string): void {
    this.clearSmartHintTimer();
    this.deactivateSessionKeyCapture();
    this.imeGuard.restoreLayout();
    this.finishCurrentSession();
    this.renderer.clear(this.anchorEditor);
    this.active = false;
    this.wasOnInputLine = false;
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
    this.ensureBanksLoaded();
    if (this.banks.length === 0) {
      this.reloadBanks();
    }
    if (this.banks.length === 0) {
      return;
    }
    this.autoMode = false;
    this.currentBank = pickRandomBank(this.banks, this.currentBank?.id ?? null);
    if (this.currentBank.id === 'weak-drill') {
      if (this.currentBank.items.length === 0) {
        this.refreshWeakDrillBank();
      } else {
        void this.refreshWeakDrillBankAsync();
      }
      this.weakLinesCompleted = 0;
    }
    this.lastItemIndex = -1;

    if (this.active) {
      this.finishCurrentSession();
      this.startNewSessionForCurrentBank();
    }
    this.updateStatusBar();
    const extra = this.currentBank.id === 'weak-drill' ? ` [${this.weakProfile.summaryText}]` : '';
    vscode.window.setStatusBarMessage(`StealthType: 已切至手动词库「${this.currentBank.name}」${extra}`, 2800);
  }

  public async openMonitor(): Promise<void> {
    const configured = vscode.workspace.getConfiguration('stealthType').get<string>('monitorPath', '');
    try {
      await launchMonitor(monitorCandidates(configured, this.context.extensionPath));
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      const choice = await vscode.window.showErrorMessage(`StealthType: ${message}`, '打开设置');
      if (choice === '打开设置') {
        await vscode.commands.executeCommand('workbench.action.openSettings', 'stealthType.monitorPath');
      }
    }
  }

  public async showStatusMenu(): Promise<void> {
    this.reloadStaticBanks();
    await this.refreshWeakDrillBankAsync();
    if (this.disposed) {
      return;
    }
    const picked = await vscode.window.showQuickPick([
      {
        label: this.active ? '$(debug-stop) 结束指法练习' : '$(play) 开始指法练习',
        description: 'Alt+R',
        action: 'toggle'
      },
      {
        label: '$(rocket) 自动强化模式（每日全套）',
        description: this.autoMode ? `当前 · ${this.autoCoach.getStatusLabel()}` : this.autoCoach.getStatusLabel(),
        action: 'auto'
      },
      {
        label: '$(list-unordered) 手动选择词库...',
        description: this.autoMode ? '当前为自动模式' : `当前：${this.currentBank?.name ?? '无'}`,
        action: 'select'
      },
      {
        label: '$(target) 强化弱项锻炼',
        description: `${this.weakProfile.summaryText} · Alt+W`,
        action: 'weak'
      },
      {
        label: '$(eye) 切换手指提示模式',
        description: `当前：${this.getFingerHintMode() === 'always' ? '常显' : this.getFingerHintMode() === 'smart' ? '智能(停顿/出错)' : '隐藏'}`,
        action: 'hint'
      },
      {
        label: '$(refresh) 随机切换词库',
        description: 'Alt+T',
        action: 'switch'
      },
      {
        label: '$(graph) 打开监控软件 (.exe)',
        description: '查看速度、准确率与十指热力图',
        action: 'monitor'
      }
    ], { placeHolder: 'StealthType 隐蔽指法练习' });

    if (this.disposed || !picked) {
      return;
    }
    if (picked.action === 'toggle') {
      this.toggle();
    } else if (picked.action === 'auto') {
      this.startAutoCoach(false);
    } else if (picked.action === 'select') {
      await this.selectBank();
    } else if (picked.action === 'weak') {
      this.startWeakDrill();
    } else if (picked.action === 'hint') {
      await this.cycleHintMode();
    } else if (picked.action === 'switch') {
      this.switchBank();
    } else if (picked.action === 'monitor') {
      await this.openMonitor();
    }
  }

  private handleBackspace(): void {
    if (!this.session || !this.active) {
      return;
    }
    if (this.session.handleBackspace()) {
      this.scheduleSmartHintTimer(true);
      this.renderCurrent();
      this.updateStatusBar();
    }
  }

  private handleTypedText(text: string): void {
    if (!this.session || !this.active) {
      return;
    }
    const outcomes = this.session.handleTextBurst(text);
    if (/[^\x20-\x7e]/.test(text)) {
      this.imeGuard.enterEnglishMode(this.getAutoSwitchEnglish(), true);
    }
    let lastHadError = false;
    for (const outcome of outcomes) {
      if (outcome.ignored) {
        continue;
      }
      if (outcome.event) {
        lastHadError = lastHadError || !outcome.event.correct;
        this.ensureSessionStartEmitted();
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
        this.recentAccuracies.push(outcome.completedLine.accuracy);
        if (this.recentAccuracies.length > 5) {
          this.recentAccuracies.shift();
        }
        if (
          this.recentAccuracies.length >= 2 &&
          this.recentAccuracies.slice(-2).every((a) => a < 0.93)
        ) {
          vscode.window.setStatusBarMessage('StealthType: 最近两行准度偏低，建议放慢 15% 稳住标准指法', 3000);
        }
        this.telemetry.enqueue({
          id: crypto.randomUUID(),
          ts: Date.now(),
          sessionId: this.sessionId,
          epoch: this.telemetry.getCurrentEpoch(),
          type: 'line_complete',
          ...outcome.completedLine
        });
        const completedBankId = this.currentBank?.id;
        void this.telemetry.flush().then(() => {
          if (completedBankId === 'weak-drill') {
            this.weakLinesCompleted++;
            if (this.weakLinesCompleted % 5 === 0) {
              void this.refreshWeakDrillBankAsync();
            }
          }
        });
        if (this.autoMode) {
          const step = this.autoCoach.recordLineComplete();
          this.saveCoachState();
          if (step.stageChanged) {
            this.finishCurrentSession();
            this.syncCurrentBankToAutoCoach();
            this.lastItemIndex = -1;
            this.startNewSessionForCurrentBank();
            if (step.dailyRoundCompleted) {
              vscode.window.setStatusBarMessage(
                `StealthType: 今日 7 阶段全套强化完成！已自动进入自适应循环（${step.nextStage.label}）`,
                4000
              );
            } else {
              vscode.window.setStatusBarMessage(
                `StealthType 自动进阶 [${step.nextStage.stageIndex + 1}/${step.nextStage.totalStages}]：${step.nextStage.label}（${step.nextStage.tip}）`,
                3500
              );
            }
            return;
          }
        }
        this.nextLine();
        return;
      }
    }
    this.scheduleSmartHintTimer(lastHadError);
    this.renderCurrent();
    this.updateStatusBar();
  }

  private teardownSync(): void {
    this.clearSmartHintTimer();
    this.deactivateSessionKeyCapture();
    this.active = false;
    this.wasOnInputLine = false;
    this.anchorEditor = null;
    this.anchorUri = null;
    this.promptLine = -1;
    this.inputLine = -1;
    void vscode.commands.executeCommand('setContext', 'stealthType.active', false);
    void vscode.commands.executeCommand('setContext', 'stealthType.onInputLine', false);
    this.finishCurrentSession();
    this.renderer.dispose();
    for (const d of this.disposables) {
      d.dispose();
    }
  }

  public dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.teardownSync();
    this.imeGuard.dispose();
    void this.telemetry.dispose();
  }

  public async disposeAsync(): Promise<void> {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.teardownSync();
    await Promise.all([
      this.imeGuard.disposeAsync(),
      this.telemetry.dispose()
    ]);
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
    vscode.commands.registerCommand('stealthType.selectBank', () => controller?.selectBank()),
    vscode.commands.registerCommand('stealthType.startAutoCoach', () => controller?.startAutoCoach(false)),
    vscode.commands.registerCommand('stealthType.cycleHintMode', () => controller?.cycleHintMode()),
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
