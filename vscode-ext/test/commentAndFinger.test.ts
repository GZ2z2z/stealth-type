import test from 'node:test';
import assert from 'node:assert/strict';
import { getCommentSyntax } from '../src/commentSyntax';
import { getBaseFinger, getFingerInfo, isPossibleShiftMiss } from '../src/fingerMap';

test('getCommentSyntax maps common languages accurately', () => {
  for (const lang of ['c', 'cpp', 'typescript', 'javascript', 'rust', 'go', 'java', 'csharp', 'proto', 'protobuf', 'proto3']) {
    assert.deepEqual(getCommentSyntax(lang), { prefix: '//', suffix: '' });
  }
  for (const lang of ['python', 'shellscript', 'yaml', 'toml', 'ruby']) {
    assert.deepEqual(getCommentSyntax(lang), { prefix: '#', suffix: '' });
  }
  for (const lang of ['sql', 'lua', 'haskell']) {
    assert.deepEqual(getCommentSyntax(lang), { prefix: '--', suffix: '' });
  }
  for (const lang of ['matlab', 'latex']) {
    assert.deepEqual(getCommentSyntax(lang), { prefix: '%', suffix: '' });
  }
  assert.deepEqual(getCommentSyntax('html'), { prefix: '<!-- ', suffix: ' -->' });
  assert.deepEqual(getCommentSyntax('xml'), { prefix: '<!-- ', suffix: ' -->' });
  assert.deepEqual(getCommentSyntax('css'), { prefix: '/* ', suffix: ' */' });
  assert.deepEqual(getCommentSyntax('erlang'), { prefix: '%', suffix: '' });
  assert.deepEqual(getCommentSyntax('bat'), { prefix: 'REM', suffix: '' });
  assert.deepEqual(getCommentSyntax('clojure'), { prefix: ';', suffix: '' });
  assert.deepEqual(getCommentSyntax('asm'), { prefix: ';', suffix: '' });
  assert.deepEqual(getCommentSyntax('vb'), { prefix: "'", suffix: '' });
  assert.deepEqual(getCommentSyntax('fortran'), { prefix: '!', suffix: '' });
  assert.deepEqual(getCommentSyntax('ocaml'), { prefix: '(* ', suffix: ' *)' });
  assert.deepEqual(getCommentSyntax('xaml'), { prefix: '<!-- ', suffix: ' -->' });
  assert.deepEqual(getCommentSyntax('terraform'), { prefix: '#', suffix: '' });
  assert.deepEqual(getCommentSyntax('  TypeScript  '), { prefix: '//', suffix: '' });
  assert.deepEqual(getCommentSyntax('unknownlang'), { prefix: '//', suffix: '' });
});

test('getFingerInfo maps lowercase, space, punctuation, direction, and shifted keys', () => {
  assert.deepEqual(getFingerInfo('s'), { finger: '左2', shiftFinger: null, label: '左2', baseKey: 's', direction: '' });
  assert.deepEqual(getFingerInfo('j'), { finger: '右2', shiftFinger: null, label: '右2', baseKey: 'j', direction: '' });
  assert.deepEqual(getFingerInfo(' '), { finger: '右1', shiftFinger: null, label: '右1', baseKey: ' ', direction: '' });
  assert.deepEqual(getFingerInfo('S'), { finger: '左2', shiftFinger: '右5', label: '右5+左2', baseKey: 's', direction: '' });
  assert.deepEqual(getFingerInfo('K'), { finger: '右3', shiftFinger: '左1', label: '左1+右3', baseKey: 'k', direction: '' });
  assert.deepEqual(getFingerInfo('!'), { finger: '左1', shiftFinger: '右5', label: '右5+左1', baseKey: '1', direction: '↑2' });
  assert.deepEqual(getFingerInfo('['), { finger: '右5', shiftFinger: null, label: '右5', baseKey: '[', direction: '↗' });
  assert.deepEqual(getFingerInfo(']'), { finger: '右5', shiftFinger: null, label: '右5', baseKey: ']', direction: '↗2' });
  assert.deepEqual(getFingerInfo('\\'), { finger: '右5', shiftFinger: null, label: '右5', baseKey: '\\', direction: '↗3' });
  assert.deepEqual(getFingerInfo('/'), { finger: '右5', shiftFinger: null, label: '右5', baseKey: '/', direction: '↓' });
  assert.deepEqual(getFingerInfo('"'), { finger: '右5', shiftFinger: '左1', label: '左1+右5', baseKey: "'", direction: '→' });
  assert.deepEqual(getFingerInfo('4'), { finger: '左4', shiftFinger: null, label: '左4', baseKey: '4', direction: '↑2' });
});

test('getFingerInfo covers all printable ASCII 0x20..0x7E', () => {
  for (let code = 0x20; code <= 0x7e; code++) {
    const ch = String.fromCharCode(code);
    const info = getFingerInfo(ch);
    assert.ok(info.finger.startsWith('左') || info.finger.startsWith('右'), `missing finger for ${JSON.stringify(ch)}`);
    assert.ok(info.label.length >= 2);
  }
});

test('isPossibleShiftMiss detects missing Shift accurately', () => {
  assert.equal(isPossibleShiftMiss('S', 's'), true);
  assert.equal(isPossibleShiftMiss('!', '1'), true);
  assert.equal(isPossibleShiftMiss('"', "'"), true);
  assert.equal(isPossibleShiftMiss('S', 'd'), false);
  assert.equal(isPossibleShiftMiss('s', 'S'), false);
  assert.equal(isPossibleShiftMiss('s', 's'), false);
});

test('getBaseFinger matches getFingerInfo and guards against prototype keys', () => {
  for (let code = 0x20; code <= 0x7e; code++) {
    const ch = String.fromCharCode(code);
    assert.equal(getBaseFinger(ch), getFingerInfo(ch).finger);
  }
  for (const protoKey of ['toString', 'constructor', '__proto__', 'hasOwnProperty']) {
    assert.equal(getBaseFinger(protoKey), '右5');
    const info = getFingerInfo(protoKey);
    assert.equal(info.finger, '右5');
    assert.equal(info.direction, '');
  }
});
