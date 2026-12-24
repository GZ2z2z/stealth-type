import * as vscode from 'vscode';

export interface KeyCaptureHandlers {
  shouldIntercept: () => boolean;
  onText: (text: string) => void;
  onBackspace: () => void;
}

export function registerKeyCapture(
  context: vscode.ExtensionContext,
  handlers: KeyCaptureHandlers
): void {
  context.subscriptions.push(
    vscode.commands.registerCommand('type', (args: { text?: string }) => {
      if (!handlers.shouldIntercept()) {
        return vscode.commands.executeCommand('default:type', args);
      }
      const text = typeof args?.text === 'string' ? args.text : '';
      if (text.length > 0) {
        handlers.onText(text);
      }
      return undefined;
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('replacePreviousChar', (args: { text?: string; replaceCharCnt?: number }) => {
      if (!handlers.shouldIntercept()) {
        return vscode.commands.executeCommand('default:replacePreviousChar', args);
      }
      // Swallow stray IME composition updates while practicing so code stays untouched
      return undefined;
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('stealthType.backspace', () => {
      if (!handlers.shouldIntercept()) {
        return vscode.commands.executeCommand('deleteLeft');
      }
      handlers.onBackspace();
      return undefined;
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('stealthType.blockKey', () => {
      // Swallow Delete/Enter/Tab/modified destructive edit keys while cursor is on Line inputLine
      return undefined;
    })
  );
}
