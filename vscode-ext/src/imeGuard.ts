import { ChildProcessByStdio, spawn } from 'child_process';
import { Writable } from 'stream';

const PS_IME_SCRIPT = String.raw`
$ErrorActionPreference = 'SilentlyContinue'
Add-Type -TypeDefinition @"
using System;
using System.Diagnostics;
using System.Runtime.InteropServices;

public static class StealthImeHelper {
  const uint WM_INPUTLANGCHANGEREQUEST = 0x0050;
  const uint WM_IME_CONTROL = 0x0283;
  const int IMC_SETOPENSTATUS = 0x0006;
  const int IMC_SETCONVERSIONMODE = 0x0002;

  [DllImport("user32.dll")] static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint pid);
  [DllImport("user32.dll")] static extern IntPtr GetKeyboardLayout(uint idThread);
  [DllImport("user32.dll")] static extern int GetKeyboardLayoutList(int nBuff, IntPtr[] lpList);
  [DllImport("user32.dll")] static extern bool PostMessageW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("user32.dll")] static extern IntPtr SendMessageW(IntPtr hWnd, uint msg, IntPtr wParam, IntPtr lParam);
  [DllImport("imm32.dll")] static extern IntPtr ImmGetDefaultIMEWnd(IntPtr hWnd);

  static IntPtr savedHwnd = IntPtr.Zero;
  static IntPtr savedHkl = IntPtr.Zero;

  static bool IsVsCode(IntPtr hwnd) {
    if (hwnd == IntPtr.Zero) return false;
    uint pid;
    GetWindowThreadProcessId(hwnd, out pid);
    try {
      string name = Process.GetProcessById((int)pid).ProcessName;
      return name.Equals("Code", StringComparison.OrdinalIgnoreCase)
          || name.Equals("Code - Insiders", StringComparison.OrdinalIgnoreCase)
          || name.Equals("Code - Exploration", StringComparison.OrdinalIgnoreCase);
    } catch {
      return false;
    }
  }

  static IntPtr FindEnglishHkl() {
    IntPtr[] list = new IntPtr[32];
    int n = GetKeyboardLayoutList(list.Length, list);
    for (int i = 0; i < n; i++) {
      long langId = list[i].ToInt64() & 0xFFFF;
      if (langId == 0x0409) return list[i];
    }
    return IntPtr.Zero;
  }

  public static void EnterEnglish() {
    IntPtr fg = GetForegroundWindow();
    if (!IsVsCode(fg)) return;
    uint pid;
    uint tid = GetWindowThreadProcessId(fg, out pid);
    IntPtr cur = GetKeyboardLayout(tid);
    long curLang = cur.ToInt64() & 0xFFFF;

    IntPtr enHkl = FindEnglishHkl();
    if (enHkl != IntPtr.Zero) {
      if (curLang != 0x0409) {
        if (savedHkl == IntPtr.Zero) {
          savedHwnd = fg;
          savedHkl = cur;
        }
        PostMessageW(fg, WM_INPUTLANGCHANGEREQUEST, IntPtr.Zero, enHkl);
      }
      return;
    }

    // Fallback when US English keyboard is not installed: close IME open status
    IntPtr imeWnd = ImmGetDefaultIMEWnd(fg);
    if (imeWnd != IntPtr.Zero) {
      SendMessageW(imeWnd, WM_IME_CONTROL, (IntPtr)IMC_SETOPENSTATUS, IntPtr.Zero);
      SendMessageW(imeWnd, WM_IME_CONTROL, (IntPtr)IMC_SETCONVERSIONMODE, IntPtr.Zero);
    }
  }

  public static void Restore() {
    if (savedHwnd != IntPtr.Zero && savedHkl != IntPtr.Zero) {
      PostMessageW(savedHwnd, WM_INPUTLANGCHANGEREQUEST, IntPtr.Zero, savedHkl);
    }
    savedHwnd = IntPtr.Zero;
    savedHkl = IntPtr.Zero;
  }
}
"@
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
`;

export class WindowsImeGuard {
  private proc: ChildProcessByStdio<Writable, null, null> | null = null;
  private englishActive = false;

  private ensureProcess(): ChildProcessByStdio<Writable, null, null> | null {
    if (process.platform !== 'win32') {
      return null;
    }
    if (this.proc && !this.proc.killed && this.proc.exitCode === null) {
      return this.proc;
    }
    try {
      const encoded = Buffer.from(PS_IME_SCRIPT, 'utf16le').toString('base64');
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-EncodedCommand', encoded],
        {
          stdio: ['pipe', 'ignore', 'ignore'],
          windowsHide: true
        }
      );
      child.on('exit', () => {
        if (this.proc === child) {
          this.proc = null;
          this.englishActive = false;
        }
      });
      child.on('error', () => {
        if (this.proc === child) {
          this.proc = null;
          this.englishActive = false;
        }
      });
      this.proc = child;
      return child;
    } catch {
      return null;
    }
  }

  private send(cmd: 'EN' | 'RESTORE' | 'QUIT'): void {
    const p = this.proc;
    if (!p || p.killed || p.exitCode !== null) {
      return;
    }
    try {
      p.stdin.write(`${cmd}\n`);
    } catch {
      // Pipe already closed
    }
  }

  public enterEnglishMode(enabled: boolean): void {
    if (!enabled || process.platform !== 'win32') {
      return;
    }
    if (this.englishActive) {
      return;
    }
    if (!this.ensureProcess()) {
      return;
    }
    this.englishActive = true;
    this.send('EN');
  }

  public restoreLayout(): void {
    if (!this.englishActive) {
      return;
    }
    this.englishActive = false;
    this.send('RESTORE');
  }

  public dispose(): void {
    if (!this.proc) {
      return;
    }
    this.englishActive = false;
    this.send('QUIT');
    try {
      this.proc.stdin.end();
    } catch {
      // ignore
    }
    this.proc = null;
  }
}
