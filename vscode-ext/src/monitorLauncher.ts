import { spawn } from 'node:child_process';
import * as path from 'node:path';

export function monitorCandidates(
  configured: string,
  extensionPath: string,
  platform = process.platform,
  env = process.env
): string[] {
  const exe = platform === 'win32' ? 'stealth-type-monitor.exe' : 'stealth-type-monitor';
  const paths = new Set<string>();
  const custom = configured.trim().replace(/^(['"])(.+)\1$/, '$2').trim();
  if (custom && path.isAbsolute(custom)) paths.add(custom);
  paths.add(path.join(extensionPath, 'dist', exe));
  if (platform === 'win32') {
    if (env.LOCALAPPDATA) {
      paths.add(path.join(env.LOCALAPPDATA, 'StealthType', exe));
      paths.add(path.join(env.LOCALAPPDATA, 'Programs', 'StealthType', exe));
    }
    if (env.ProgramFiles) paths.add(path.join(env.ProgramFiles, 'StealthType', exe));
  } else if (platform === 'darwin') {
    paths.add('/Applications/StealthType.app/Contents/MacOS/stealth-type-monitor');
  }
  paths.add(path.resolve(extensionPath, '..', 'monitor-app', 'src-tauri', 'target', 'release', exe));
  return [...paths];
}

function startProcess(file: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(file, [], {
      cwd: path.dirname(file),
      detached: true,
      windowsHide: true,
      stdio: 'ignore'
    });
    child.once('error', reject);
    child.once('spawn', () => {
      child.off('error', reject);
      child.unref();
      resolve();
    });
  });
}

export async function launchMonitor(paths: string[], start = startProcess): Promise<void> {
  // Let the OS open the executable. A separate existsSync check hides access errors.
  for (const file of paths) {
    try {
      await start(file);
      return;
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === 'ENOENT' || code === 'ENOTDIR') continue;
      throw new Error(`启动监控软件失败（${code ?? String(error)}）\n${file}`);
    }
  }
  throw new Error(`未找到监控软件。已尝试以下路径\n${paths.join('\n')}`);
}
