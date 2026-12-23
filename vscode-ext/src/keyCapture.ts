import * as vscode from 'vscode';

export interface KeyCaptureHandlers {
  shouldIntercept: () => boolean;
  onText: (text: string) => void;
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
    vscode.commands.registerCommand('stealthType.blockKey', () => {
      // Intentionally swallow Backspace/Delete/Enter/Tab while cursor is on Line L+2
      return undefined;
    })
  );
}
