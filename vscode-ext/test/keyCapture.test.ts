import test from 'node:test';
import assert from 'node:assert/strict';
import {
  KeyCaptureCommandsApi,
  registerSessionKeyCapture,
  registerStaticKeyCapture
} from '../src/keyCapture';

function createFakeCommandsApi() {
  const handlers = new Map<string, (...args: any[]) => any>();
  const executed: Array<{ command: string; args: any[] }> = [];

  const api: KeyCaptureCommandsApi = {
    registerCommand: (command, callback) => {
      handlers.set(command, callback);
      return {
        dispose: () => {
          if (handlers.get(command) === callback) {
            handlers.delete(command);
          }
        }
      };
    },
    executeCommand: async (command, ...rest) => {
      executed.push({ command, args: rest });
      return undefined;
    }
  };

  return { api, handlers, executed };
}

test('registerStaticKeyCapture intercepts backspace/blockKey when active and forwards fallbacks when inactive', () => {
  const { api, handlers, executed } = createFakeCommandsApi();
  let intercept = true;
  let backspaces = 0;

  const disp = registerStaticKeyCapture(
    {
      shouldIntercept: () => intercept,
      onBackspace: () => { backspaces++; }
    },
    api
  );

  // While on inputLine: backspace handled locally, blockKey swallowed
  handlers.get('stealthType.backspace')?.();
  handlers.get('stealthType.blockKey')?.({ fallback: 'tab' });
  assert.equal(backspaces, 1);
  assert.equal(executed.length, 0);

  // Race window after leaving inputLine (shouldIntercept=false): falls back cleanly
  intercept = false;
  handlers.get('stealthType.backspace')?.();
  handlers.get('stealthType.blockKey')?.({ fallback: 'tab' });
  handlers.get('stealthType.blockKey')?.({ fallback: 'default:type', fallbackArgs: { text: '\n' } });
  handlers.get('stealthType.blockKey')?.();

  assert.equal(backspaces, 1);
  assert.deepEqual(executed, [
    { command: 'deleteLeft', args: [] },
    { command: 'tab', args: [] },
    { command: 'default:type', args: [{ text: '\n' }] }
  ]);

  disp.dispose();
  assert.equal(handlers.size, 0);
});

test('registerSessionKeyCapture registers type/replacePreviousChar only during session lifetime', () => {
  const { api, handlers, executed } = createFakeCommandsApi();
  let intercept = true;
  const typed: string[] = [];

  const disp = registerSessionKeyCapture(
    {
      shouldIntercept: () => intercept,
      onText: (t) => typed.push(t)
    },
    api
  );

  assert.equal(disp.ok, true);
  assert.equal(handlers.has('type'), true);
  assert.equal(handlers.has('replacePreviousChar'), true);

  // Intercepting: captures text and swallows IME replacePreviousChar
  handlers.get('type')?.({ text: 'a' });
  handlers.get('replacePreviousChar')?.({ text: '啊', replaceCharCnt: 1 });
  assert.deepEqual(typed, ['a']);
  assert.equal(executed.length, 0);

  // Not on inputLine: passes through to VS Code default commands
  intercept = false;
  handlers.get('type')?.({ text: 'b' });
  handlers.get('replacePreviousChar')?.({ text: '吧', replaceCharCnt: 1 });
  assert.deepEqual(typed, ['a']);
  assert.deepEqual(executed, [
    { command: 'default:type', args: [{ text: 'b' }] },
    { command: 'default:replacePreviousChar', args: [{ text: '吧', replaceCharCnt: 1 }] }
  ]);

  // Disposing releases VS Code global type/replacePreviousChar overrides completely
  disp.dispose();
  assert.equal(handlers.has('type'), false);
  assert.equal(handlers.has('replacePreviousChar'), false);
});

test('registerSessionKeyCapture handles command conflicts gracefully without throwing or leaking', () => {
  const { api, handlers } = createFakeCommandsApi();
  const conflictApi: KeyCaptureCommandsApi = {
    registerCommand: (command, callback) => {
      if (command === 'type') {
        throw new Error("command 'type' already exists");
      }
      return api.registerCommand(command, callback);
    },
    executeCommand: api.executeCommand
  };

  const res = registerSessionKeyCapture(
    { shouldIntercept: () => true, onText: () => {} },
    conflictApi
  );
  assert.equal(res.ok, false);
  assert.equal(res.conflictCommand, 'type');
  assert.match(res.error ?? '', /already exists/);
  assert.equal(handlers.size, 0);
  res.dispose();

  // Conflict on replacePreviousChar must roll back already-registered 'type' command
  const partialApi: KeyCaptureCommandsApi = {
    registerCommand: (command, callback) => {
      if (command === 'replacePreviousChar') {
        throw new Error("command 'replacePreviousChar' already exists");
      }
      return api.registerCommand(command, callback);
    },
    executeCommand: api.executeCommand
  };

  const res2 = registerSessionKeyCapture(
    { shouldIntercept: () => true, onText: () => {} },
    partialApi
  );
  assert.equal(res2.ok, false);
  assert.equal(res2.conflictCommand, 'replacePreviousChar');
  assert.equal(handlers.has('type'), false);
  assert.equal(handlers.size, 0);
  res2.dispose();
});
