import { spawn } from 'child_process';
import { Readable, Writable } from 'stream';

export interface ImeGuardProcess {
  stdin: Writable | null;
  stdout: Readable | null;
  killed: boolean;
  exitCode: number | null;
  kill: (signal?: NodeJS.Signals | number) => boolean;
  on: (event: 'exit' | 'error', listener: (...args: any[]) => void) => unknown;
  once: (event: 'exit' | 'error', listener: (...args: any[]) => void) => unknown;
}

export type SpawnImeProcessFn = (
  command: string,
  args: readonly string[],
  options: {
    stdio: ['pipe', 'pipe', 'ignore'];
    windowsHide: boolean;
    env: NodeJS.ProcessEnv;
  }
) => ImeGuardProcess;

export interface ImeGuardOptions {
  platform?: NodeJS.Platform;
  spawnFn?: SpawnImeProcessFn;
  hostPid?: number;
  maxConsecutiveFailures?: number;
  restartCooldownMs?: number;
  disposeGraceMs?: number;
  nowFn?: () => number;
  onDisabled?: (reason: string) => void;
}

export const PS_IME_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
try {
Add-Type -ErrorAction Stop -TypeDefinition @"
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class StealthImeHelper {
  const uint WM_INPUTLANGCHANGEREQUEST = 0x0050;
  const uint WM_IME_CONTROL = 0x0283;
  const int IMC_GETCONVERSIONMODE = 0x0001;
  const int IMC_SETCONVERSIONMODE = 0x0002;
  const int IMC_GETOPENSTATUS = 0x0005;
  const int IMC_SETOPENSTATUS = 0x0006;
  const uint TH32CS_SNAPPROCESS = 0x00000002;
  const uint SMTO_ABORTIFHUNG = 0x0002;
  const uint IME_MSG_TIMEOUT_MS = 120;

  [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
  struct PROCESSENTRY32W {
    public uint dwSize;
    public uint cntUsage;
    public uint th32ProcessID;
    public IntPtr th32DefaultHeapID;
    public uint th32ModuleID;
    public uint cntThreads;
    public uint th32ParentProcessID;
    public int pcPriClassBase;
    public uint dwFlags;
    [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
    public string szExeFile;
  }

  sealed class SavedWindowState {
    public IntPtr Hkl = IntPtr.Zero;
    public IntPtr ImeWnd = IntPtr.Zero;
    public IntPtr ImeOpen = IntPtr.Zero;
    public IntPtr ImeConv = IntPtr.Zero;
    public bool HasImeState = false;
  }

  [DllImport("kernel32.dll", SetLastError = true)] static extern IntPtr CreateToolhelp32Snapshot(uint dwFlags, uint th32ProcessID);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool Process32FirstW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);
  [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)] static extern bool Process32NextW(IntPtr hSnapshot, ref PROCESSENTRY32W lppe);
  [DllImport("kernel32.dll", SetLastError = true)] static extern bool CloseHandle(IntPtr hObject);

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern bool IsWindow(IntPtr hWnd);
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint idThread);
  [DllImport("user32.dll")] static extern int GetKeyboardLayoutList(int nBuff, IntPtr[] lpList);
  [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll", SetLastError = true)]
  static extern IntPtr SendMessageTimeoutW(
    IntPtr hWnd,
    uint msg,
    IntPtr wParam,
    IntPtr lParam,
    uint fuFlags,
    uint uTimeout,
    out IntPtr lpdwResult
  );
  [DllImport("imm32.dll")] static extern IntPtr ImmGetDefaultIMEWnd(IntPtr hWnd);

  static readonly HashSet<uint> ancestorPids = new HashSet<uint>();
  static readonly HashSet<string> hostProcessNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase) {
    "Code",
    "Code - Insiders",
    "Code - Exploration",
    "Cursor",
    "Windsurf",
    "VSCodium",
    "Antigravity",
    "Trae"
  };

  static readonly Dictionary<IntPtr, SavedWindowState> savedWindows = new Dictionary<IntPtr, SavedWindowState>();

  static bool TrySendMessageTimeout(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam, out IntPtr result) {
    result = IntPtr.Zero;
    if (hWnd == IntPtr.Zero || !IsWindow(hWnd)) return false;
    IntPtr ok = SendMessageTimeoutW(hWnd, msg, wParam, lParam, SMTO_ABORTIFHUNG, IME_MSG_TIMEOUT_MS, out result);
    return ok != IntPtr.Zero;
  }

  static void PruneDeadWindows() {
    if (savedWindows.Count <= 8) return;
    var dead = new List<IntPtr>();
    foreach (var kv in savedWindows) {
      if (!IsWindow(kv.Key)) dead.Add(kv.Key);
    }
    foreach (var h in dead) savedWindows.Remove(h);
  }

  public static void InitHostAncestors(int hostPid) {
    if (hostPid <= 0) return;
    var parentMap = new Dictionary<uint, uint>();
    var nameMap = new Dictionary<uint, string>();
    IntPtr snap = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
    if (snap == IntPtr.Zero || snap == new IntPtr(-1)) return;
    try {
      var entry = new PROCESSENTRY32W();
      entry.dwSize = (uint)Marshal.SizeOf(typeof(PROCESSENTRY32W));
      if (Process32FirstW(snap, ref entry)) {
        do {
          parentMap[entry.th32ProcessID] = entry.th32ParentProcessID;
          nameMap[entry.th32ProcessID] = entry.szExeFile ?? "";
        } while (Process32NextW(snap, ref entry));
      }
    } finally {
      CloseHandle(snap);
    }

    var visited = new HashSet<uint>();
    uint cur = (uint)hostPid;
    for (int depth = 0; depth < 12 && cur != 0; depth++) {
      if (!visited.Add(cur)) break;
      string exe;
      bool skipCurrent = false;
      if (nameMap.TryGetValue(cur, out exe) && !string.IsNullOrEmpty(exe)) {
        string baseName = exe.EndsWith(".exe", StringComparison.OrdinalIgnoreCase)
          ? exe.Substring(0, exe.Length - 4)
          : exe;
        if (baseName.Equals("explorer", StringComparison.OrdinalIgnoreCase) ||
            baseName.Equals("cmd", StringComparison.OrdinalIgnoreCase) ||
            baseName.Equals("powershell", StringComparison.OrdinalIgnoreCase) ||
            baseName.Equals("pwsh", StringComparison.OrdinalIgnoreCase) ||
            baseName.Equals("svchost", StringComparison.OrdinalIgnoreCase)) {
          break;
        }
        if (baseName.Equals("node", StringComparison.OrdinalIgnoreCase)) {
          skipCurrent = true;
        } else {
          hostProcessNames.Add(baseName);
        }
      }
      if (!skipCurrent) {
        ancestorPids.Add(cur);
      }
      uint parent;
      if (!parentMap.TryGetValue(cur, out parent) || parent == cur) break;
      cur = parent;
    }
  }

  static bool IsHostEditor(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero) return false;
    uint pid;
    GetWindowThreadProcessId(hwnd, out pid);
    if (ancestorPids.Contains(pid)) return true;
    try {
      using (Process proc = Process.GetProcessById((int)pid)) {
        return hostProcessNames.Contains(proc.ProcessName);
      }
    } catch {
      return false;
    }
  }

  static IntPtr FindEnglishHkl() {
    IntPtr[] list = new IntPtr[32];
    int n = GetKeyboardLayoutList(list.Length, list);
    IntPtr fallback = IntPtr.Zero;
    for (int i = 0; i < n; i++) {
      long raw = list[i].ToInt64() & 0xFFFFFFFFL;
      long langId = raw & 0xFFFFL;
      if (raw == 0x04090409L) return list[i];
      if (langId == 0x0409L && fallback == IntPtr.Zero) fallback = list[i];
    }
    return fallback;
  }

  public static void EnterEnglish() {
    IntPtr fg = GetForegroundWindow();
    if (!IsHostEditor(fg) || !IsWindow(fg)) return;
    PruneDeadWindows();
    uint pid;
    uint tid = GetWindowThreadProcessId(fg, out pid);
    IntPtr cur = GetKeyboardLayout(tid);
    long curLang = cur.ToInt64() & 0xFFFF;

    SavedWindowState state;
    if (!savedWindows.TryGetValue(fg, out state)) {
      state = new SavedWindowState();
    }

    IntPtr enHkl = FindEnglishHkl();
    if (enHkl != IntPtr.Zero) {
      if (curLang != 0x0409) {
        if (state.Hkl == IntPtr.Zero) {
          state.Hkl = cur;
          savedWindows[fg] = state;
        }
        PostMessageW(fg, WM_INPUTLANGCHANGEREQUEST, IntPtr.Zero, enHkl);
      }
      return;
    }

    // Fallback when US English keyboard is not installed: save and close IME open/conversion status
    IntPtr imeWnd = ImmGetDefaultIMEWnd(fg);
    if (imeWnd != IntPtr.Zero && IsWindow(imeWnd)) {
      IntPtr ignored;
      if (!state.HasImeState) {
        IntPtr curOpen;
        IntPtr curConv;
        if (TrySendMessageTimeout(imeWnd, WM_IME_CONTROL, (IntPtr)IMC_GETOPENSTATUS, IntPtr.Zero, out curOpen) &&
            TrySendMessageTimeout(imeWnd, WM_IME_CONTROL, (IntPtr)IMC_GETCONVERSIONMODE, IntPtr.Zero, out curConv)) {
          state.ImeWnd = imeWnd;
          state.ImeOpen = curOpen;
          state.ImeConv = curConv;
          state.HasImeState = true;
          savedWindows[fg] = state;
        }
      }
      TrySendMessageTimeout(imeWnd, WM_IME_CONTROL, (IntPtr)IMC_SETOPENSTATUS, IntPtr.Zero, out ignored);
      TrySendMessageTimeout(imeWnd, WM_IME_CONTROL, (IntPtr)IMC_SETCONVERSIONMODE, IntPtr.Zero, out ignored);
    }
  }

  public static void Restore() {
    IntPtr ignored;
    foreach (var kv in savedWindows) {
      IntPtr hwnd = kv.Key;
      SavedWindowState state = kv.Value;
      if (hwnd != IntPtr.Zero && IsWindow(hwnd) && state.Hkl != IntPtr.Zero) {
        PostMessageW(hwnd, WM_INPUTLANGCHANGEREQUEST, IntPtr.Zero, state.Hkl);
      }
      if (state.HasImeState && state.ImeWnd != IntPtr.Zero && IsWindow(state.ImeWnd)) {
        TrySendMessageTimeout(state.ImeWnd, WM_IME_CONTROL, (IntPtr)IMC_SETCONVERSIONMODE, state.ImeConv, out ignored);
        TrySendMessageTimeout(state.ImeWnd, WM_IME_CONTROL, (IntPtr)IMC_SETOPENSTATUS, state.ImeOpen, out ignored);
      }
    }
    savedWindows.Clear();
  }
}
"@
} catch {
  [Console]::Out.WriteLine("ERROR:" + $_.Exception.Message)
  [Console]::Out.Flush()
  exit 1
}
$hostPid = 0
[int]::TryParse($env:STEALTH_HOST_PID, [ref]$hostPid) | Out-Null
[StealthImeHelper]::InitHostAncestors($hostPid)
[Console]::Out.WriteLine("READY")
[Console]::Out.Flush()
try {
  while ($null -ne ($line = [Console]::In.ReadLine())) {
    $cmd = $line.Trim()
    if ($cmd -eq "EN") {
      [StealthImeHelper]::EnterEnglish()
    } elseif ($cmd -eq "RESTORE") {
      [StealthImeHelper]::Restore()
    } elseif ($cmd -eq "QUIT") {
      [StealthImeHelper]::Restore()
      break
    }
  }
} finally {
  [StealthImeHelper]::Restore()
}
`;

export class WindowsImeGuard {
  private readonly platform: NodeJS.Platform;
  private readonly spawnFn: SpawnImeProcessFn;
  private readonly hostPid: number;
  private readonly maxConsecutiveFailures: number;
  private readonly restartCooldownMs: number;
  private readonly disposeGraceMs: number;
  private readonly nowFn: () => number;
  private readonly onDisabled?: (reason: string) => void;

  private proc: ImeGuardProcess | null = null;
  private ready = false;
  private everReady = false;
  private desiredMode: 'EN' | 'RESTORE' = 'RESTORE';
  private sentMode: 'EN' | 'RESTORE' = 'RESTORE';
  private consecutiveFailures = 0;
  private cooldownUntil = 0;
  private disabled = false;
  private notifiedDisabled = false;
  private disposed = false;
  private stdoutBuf = '';

  constructor(options: ImeGuardOptions = {}) {
    this.platform = options.platform ?? process.platform;
    this.spawnFn = options.spawnFn ?? ((cmd, args, opts) => spawn(cmd, args, opts));
    this.hostPid = options.hostPid ?? process.pid;
    this.maxConsecutiveFailures = options.maxConsecutiveFailures ?? 3;
    this.restartCooldownMs = options.restartCooldownMs ?? 5000;
    this.disposeGraceMs = options.disposeGraceMs ?? 400;
    this.nowFn = options.nowFn ?? (() => Date.now());
    this.onDisabled = options.onDisabled;
  }

  private disableWithReason(reason: string): void {
    this.disabled = true;
    if (!this.notifiedDisabled) {
      this.notifiedDisabled = true;
      this.onDisabled?.(reason);
    }
  }

  public isDisabled(): boolean {
    return this.disabled;
  }

  private ensureProcess(): ImeGuardProcess | null {
    if (this.platform !== 'win32' || this.disposed || this.disabled) {
      return null;
    }
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }
    const now = this.nowFn();
    if (now < this.cooldownUntil) {
      return null;
    }

    try {
      const encoded = Buffer.from(PS_IME_SCRIPT, 'utf16le').toString('base64');
      const child = this.spawnFn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        {
          stdio: ['pipe', 'pipe', 'ignore'],
          windowsHide: true,
          env: {
            ...process.env,
            STEALTH_HOST_PID: String(this.hostPid)
          }
        }
      );

      this.proc = child;
      this.ready = false;
      this.sentMode = 'RESTORE';
      this.stdoutBuf = '';

      child.stdin?.on('error', () => {
        // Guard against EPIPE when child exits asynchronously
      });

      child.stdout?.on('error', () => {
        // Ignore broken stdout pipe
      });

      child.stdout?.on('data', (chunk: Buffer | string) => {
        if (this.proc !== child || this.disposed) {
          return;
        }
        this.stdoutBuf += typeof chunk === 'string' ? chunk : chunk.toString('utf8');
        if (!this.ready && this.stdoutBuf.includes('ERROR:')) {
          const errMatch = this.stdoutBuf.match(/ERROR:([^\r\n]*)/);
          const reason = errMatch?.[1]?.trim() || 'PowerShell IME helper initialization failed';
          this.stdoutBuf = '';
          this.proc = null;
          this.ready = false;
          this.sentMode = 'RESTORE';
          this.disableWithReason(reason);
          try {
            child.kill();
          } catch {
            // ignore
          }
          return;
        }
        if (!this.ready && this.stdoutBuf.includes('READY')) {
          this.ready = true;
          this.everReady = true;
          this.consecutiveFailures = 0;
          this.cooldownUntil = 0;
          this.stdoutBuf = '';
          if (this.desiredMode === 'EN') {
            this.send('EN');
            this.sentMode = 'EN';
          }
        } else if (this.stdoutBuf.length > 1024) {
          this.stdoutBuf = this.stdoutBuf.slice(-128);
        }
      });

      const handleAbnormalStop = () => {
        if (this.proc !== child) {
          return;
        }
        this.proc = null;
        this.ready = false;
        this.sentMode = 'RESTORE';
        if (this.disposed || this.disabled) {
          return;
        }
        this.consecutiveFailures++;
        if (!this.everReady && this.consecutiveFailures >= this.maxConsecutiveFailures) {
          this.disableWithReason('PowerShell IME helper exited before READY');
          return;
        }
        const backoff = this.restartCooldownMs * Math.pow(2, Math.min(this.consecutiveFailures - 1, 4));
        this.cooldownUntil = this.nowFn() + backoff;
      };

      child.on('exit', handleAbnormalStop);
      child.on('error', handleAbnormalStop);
      return child;
    } catch (err) {
      this.consecutiveFailures++;
      if (!this.everReady && this.consecutiveFailures >= this.maxConsecutiveFailures) {
        this.disableWithReason(err instanceof Error ? err.message : String(err));
      } else {
        this.cooldownUntil = this.nowFn() + this.restartCooldownMs;
      }
      return null;
    }
  }

  private send(cmd: 'EN' | 'RESTORE' | 'QUIT'): void {
    const p = this.proc;
    if (!p || p.killed || p.exitCode !== null || !p.stdin || p.stdin.destroyed || !p.stdin.writable) {
      return;
    }
    try {
      p.stdin.write(`${cmd}\n`);
    } catch {
      // Pipe already closed
    }
  }

  public warmUp(enabled: boolean): void {
    if (!enabled || this.platform !== 'win32' || this.disposed || this.disabled) {
      return;
    }
    this.ensureProcess();
  }

  public enterEnglishMode(enabled: boolean, force = false): void {
    if (!enabled || this.platform !== 'win32' || this.disposed || this.disabled) {
      return;
    }
    this.desiredMode = 'EN';
    if (!this.ensureProcess()) {
      return;
    }
    if (!this.ready) {
      // Wait for READY handshake so we don't queue stale EN/RESTORE storms during Add-Type startup
      return;
    }
    if (!force && this.sentMode === 'EN') {
      return;
    }
    this.send('EN');
    this.sentMode = 'EN';
  }

  public restoreLayout(): void {
    this.desiredMode = 'RESTORE';
    if (!this.ready || this.sentMode !== 'EN') {
      return;
    }
    this.send('RESTORE');
    this.sentMode = 'RESTORE';
  }

  private beginShutdown(): ImeGuardProcess | null {
    if (this.disposed) {
      return null;
    }
    this.disposed = true;
    this.desiredMode = 'RESTORE';
    const child = this.proc;
    this.proc = null;
    this.ready = false;
    this.sentMode = 'RESTORE';
    if (!child) {
      return null;
    }

    try {
      if (child.stdin && !child.stdin.destroyed && child.stdin.writable) {
        child.stdin.write('QUIT\n');
        child.stdin.end();
      }
    } catch {
      // ignore
    }
    return child;
  }

  public dispose(): void {
    const child = this.beginShutdown();
    if (!child || child.killed || child.exitCode !== null) {
      return;
    }
    const killer = setTimeout(() => {
      try {
        if (!child.killed && child.exitCode === null) {
          child.kill();
        }
      } catch {
        // ignore
      }
    }, this.disposeGraceMs);
    killer.unref?.();
  }

  public disposeAsync(): Promise<void> {
    const child = this.beginShutdown();
    if (!child || child.killed || child.exitCode !== null) {
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      let settled = false;
      const done = () => {
        if (settled) {
          return;
        }
        settled = true;
        clearTimeout(timer);
        resolve();
      };
      const timer = setTimeout(() => {
        try {
          if (!child.killed && child.exitCode === null) {
            child.kill();
          }
        } catch {
          // ignore
        }
        done();
      }, this.disposeGraceMs);
      child.once('exit', done);
      child.once('error', done);
    });
  }
}
