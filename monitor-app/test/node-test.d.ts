declare module 'node:test' {
  export interface TestContext {
    readonly name: string;
  }
  export type TestFn = (t: TestContext) => void | Promise<void>;
  export function test(name: string, fn: TestFn): Promise<void>;
  export function describe(name: string, fn: () => void): Promise<void>;
  export function it(name: string, fn: TestFn): Promise<void>;
  export function beforeEach(fn: () => void | Promise<void>): void;
  export function afterEach(fn: () => void | Promise<void>): void;
  export default test;
}

declare module 'node:assert/strict' {
  export function ok(value: unknown, message?: string | Error): asserts value;
  export function equal<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
  export function notEqual(actual: unknown, expected: unknown, message?: string | Error): void;
  export function strictEqual<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
  export function deepEqual<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
  export function deepStrictEqual<T>(actual: unknown, expected: T, message?: string | Error): asserts actual is T;
  export function match(value: string, regExp: RegExp, message?: string | Error): void;
  export function throws(fn: () => unknown, error?: RegExp | Error | ((err: unknown) => boolean), message?: string | Error): void;
  export function rejects(
    asyncFn: (() => Promise<unknown>) | Promise<unknown>,
    error?: RegExp | Error | ((err: unknown) => boolean),
    message?: string | Error
  ): Promise<void>;
  export function fail(message?: string | Error): never;
  const assert: {
    (value: unknown, message?: string | Error): asserts value;
    ok: typeof ok;
    equal: typeof equal;
    notEqual: typeof notEqual;
    strictEqual: typeof strictEqual;
    deepEqual: typeof deepEqual;
    deepStrictEqual: typeof deepStrictEqual;
    match: typeof match;
    throws: typeof throws;
    rejects: typeof rejects;
    fail: typeof fail;
  };
  export default assert;
}

declare const __dirname: string;

declare module 'node:fs' {
  export function readFileSync(path: string, encoding: 'utf8'): string;
  const fs: { readFileSync: typeof readFileSync };
  export default fs;
}

declare module 'node:path' {
  export function resolve(...paths: string[]): string;
  const path: { resolve: typeof resolve };
  export default path;
}
