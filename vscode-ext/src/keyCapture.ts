import type * as vscode from 'vscode';

export interface KeyCaptureHandlers {
  shouldIntercept: () => boolean;
  onText: (text: string) => void;
  onBackspace: () => void;
}

export interface BlockKeyArgs {
  fallback?: string;
  fallbackArgs?: unknown;
}

export interface KeyCaptureCommandsApi {
  registerCommand: (command: string, callback: (...args: any[]) => any) => vscode.Disposable;
  executeCommand: (command: string, ...rest: any[]) => Thenable<unknown>;
}

function getDefaultCommandsApi(): KeyCaptureCommandsApi {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const vs = require('vscode') as typeof vscode;
  return vs.commands;
}

export function registerStaticKeyCapture(
  handlers: Pick<KeyCaptureHandlers, 'shouldIntercept' | 'onBackspace'>,
  commandsApi: KeyCaptureCommandsApi = getDefaultCommandsApi()
): vscode.Disposable {
  const subs: vscode.Disposable[] = [
    commandsApi.registerCommand('stealthType.backspace', () => {
      if (!handlers.shouldIntercept()) {
        return commandsApi.executeCommand('deleteLeft');
      }
      handlers.onBackspace();
      return undefined;
    }),
    commandsApi.registerCommand('stealthType.blockKey', (args?: BlockKeyArgs) => {
      if (!handlers.shouldIntercept()) {
        if (args && typeof args.fallback === 'string' && args.fallback.length > 0) {
          if (args.fallbackArgs !== undefined) {
            return commandsApi.executeCommand(args.fallback, args.fallbackArgs);
          }
          return commandsApi.executeCommand(args.fallback);
        }
        return undefined;
      }
      // Swallow Delete/Enter/Tab/clipboard destructive edit keys while cursor is on inputLine
      return undefined;
    })
  ];

  return {
    dispose: () => {
      for (const s of subs) {
        s.dispose();
      }
    }
  };
}

export interface SessionKeyCaptureResult extends vscode.Disposable {
  ok: boolean;
  conflictCommand?: string;
  error?: string;
}

export function registerSessionKeyCapture(
  handlers: Pick<KeyCaptureHandlers, 'shouldIntercept' | 'onText'>,
  commandsApi: KeyCaptureCommandsApi = getDefaultCommandsApi()
): SessionKeyCaptureResult {
  const subs: vscode.Disposable[] = [];
  const disposeAll = () => {
    while (subs.length > 0) {
      subs.pop()?.dispose();
    }
  };

  try {
    subs.push(
      commandsApi.registerCommand('type', (args: { text?: string }) => {
        if (!handlers.shouldIntercept()) {
          return commandsApi.executeCommand('default:type', args);
        }
        const text = typeof args?.text === 'string' ? args.text : '';
        if (text.length > 0) {
          handlers.onText(text);
        }
        return undefined;
      })
    );
  } catch (err) {
    disposeAll();
    return {
      ok: false,
      conflictCommand: 'type',
      error: err instanceof Error ? err.message : String(err),
      dispose: () => {}
    };
  }

  try {
    subs.push(
      commandsApi.registerCommand('replacePreviousChar', (args: { text?: string; replaceCharCnt?: number }) => {
        if (!handlers.shouldIntercept()) {
          return commandsApi.executeCommand('default:replacePreviousChar', args);
        }
        // Swallow stray IME composition updates while practicing so code stays untouched
        return undefined;
      })
    );
  } catch (err) {
    disposeAll();
    return {
      ok: false,
      conflictCommand: 'replacePreviousChar',
      error: err instanceof Error ? err.message : String(err),
      dispose: () => {}
    };
  }

  return {
    ok: true,
    dispose: disposeAll
  };
}
