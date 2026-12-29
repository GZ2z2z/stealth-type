import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ADAPTIVE_ROTATION_STORAGE_KEY,
  AdaptiveRoundCoordinator,
  beginNewRound,
  clearAdaptiveRotationSnapshot,
  createEmptyRotationSnapshot,
  expireStaleRound,
  isRoundStale,
  loadRotationSnapshot,
  saveRotationSnapshot,
  settleSlot,
  validateRotationSnapshot,
  type StorageAdapter
} from '../src/typing/adaptiveProgress';
import { GENERAL_CANDIDATES, planAdaptiveRound } from '../src/typing/adaptiveRotation';
import { selectAdaptiveItems } from '../src/typing/adaptiveItems';
import { getPreviewWordbankData, getPreviewWordbankMetas } from '../src/previewData';
import type { AdaptiveCoachPlan, WordbankMeta } from '../src/types';

function createMemoryStorage(options?: { failWrite?: boolean }): StorageAdapter & {
  data: Map<string, string>;
} {
  const data = new Map<string, string>();
  return {
    data,
    getItem(key: string) {
      return data.get(key) ?? null;
    },
    setItem(key: string, value: string) {
      if (options?.failWrite) {
        throw new Error('QuotaExceededError');
      }
      data.set(key, value);
    },
    removeItem(key: string) {
      data.delete(key);
    }
  };
}

function makeDeferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeFixturePlan(): AdaptiveCoachPlan {
  return {
    isColdStart: false,
    sampledKeystrokes: 30000,
    globalP50Ms: 145,
    weakFingers: ['右5', '右4'],
    slowKeys: ['[', ';'],
    topConfusion: { expected: 'b', actual: 'v', count: 14 },
    diagnosisBullets: ['右小指符号偏慢', 'b 与 v 容易混淆'],
    stages: [
      { id: 'adaptive-warmup', label: '弱指热身', bankId: 'pinky-symbols', targetLines: 2, tip: '', reason: '' },
      { id: 'adaptive-confusion', label: '易混纠正', bankId: 'confusion:b:v', targetLines: 3, tip: '', reason: '' },
      { id: 'adaptive-blast', label: '动态弱项', bankId: 'weak-drill', targetLines: 4, tip: '', reason: '' },
      { id: 'adaptive-transfer', label: '场景巩固', bankId: 'left-shift', targetLines: 3, tip: '', reason: '' }
    ]
  };
}

function makeFullMetas(): WordbankMeta[] {
  const seen = new Set<string>();
  const out: WordbankMeta[] = [];
  const add = (id: string, mode: 'en' | 'zh' | 'mixed') => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, name: id, mode, itemCount: 40, description: id });
  };
  add('pinky-symbols', 'en');
  add('weak-drill', 'mixed');
  add('left-shift', 'en');
  for (const d of GENERAL_CANDIDATES) add(d.id, d.mode);
  return out;
}

describe('adaptiveProgress - A10..A14', () => {
  it('A10: persists mid-round nextIndex and end-of-round waiting state across restarts without double-incrementing', () => {
    const storage = createMemoryStorage();
    const metas = makeFullMetas();
    const plan = makeFixturePlan();

    const c1 = new AdaptiveRoundCoordinator({ storage, storageKey: 'test.key.a10', nowMs: 100 });
    const r1 = planAdaptiveRound(plan, metas, [], 1);
    c1.commitSnapshot(beginNewRound(c1.getSnapshot(), r1.slots, 1000));

    // Complete slots 0 and 1, then simulate app close before clicking Next
    assert.equal(c1.settleCurrentSlot(1, r1.slots[0]!.slotId, 'completed', 2000).settled, true);
    assert.equal(c1.settleCurrentSlot(1, r1.slots[1]!.slotId, 'completed', 3000).settled, true);

    const c2 = new AdaptiveRoundCoordinator({ storage, storageKey: 'test.key.a10' });
    const s2 = c2.getSnapshot();
    assert.equal(s2.roundNo, 1);
    assert.equal(s2.nextIndex, 2);
    assert.equal(s2.slots[s2.nextIndex]!.slotId, r1.slots[2]!.slotId);

    // Complete remaining slots -> waits for Round 2 (roundNo still 1, slots empty)
    c2.settleCurrentSlot(1, r1.slots[2]!.slotId, 'completed', 4000);
    const endRes = c2.settleCurrentSlot(1, r1.slots[3]!.slotId, 'completed', 5000);
    assert.equal(endRes.roundEnded, true);

    // Restart while waiting for Round 2 diagnosis -> still prepares roundNo 2 (NOT 3!)
    const c3 = new AdaptiveRoundCoordinator({ storage, storageKey: 'test.key.a10' });
    const s3 = c3.getSnapshot();
    assert.equal(s3.roundNo, 1);
    assert.equal(s3.slots.length, 0);
    assert.equal(s3.nextIndex, 0);

    const r2 = planAdaptiveRound(plan, metas, s3.recent, s3.roundNo + 1);
    c3.commitSnapshot(beginNewRound(s3, r2.slots, 6000));
    assert.equal(c3.getSnapshot().roundNo, 2);
  });

  it('A11: enforces skip semantics, idempotent settlement, and line key recording without storing raw text', () => {
    const storage = createMemoryStorage();
    const coord = new AdaptiveRoundCoordinator({ storage, storageKey: 'test.key.a11' });
    const metas = makeFullMetas();
    const r1 = planAdaptiveRound(makeFixturePlan(), metas, [], 1);
    coord.commitSnapshot(beginNewRound(coord.getSnapshot(), r1.slots, 1000));

    // Skip slot 0: recorded as skipped, does NOT record line keys
    const skip0 = coord.settleCurrentSlot(1, r1.slots[0]!.slotId, 'skipped', 1100);
    assert.equal(skip0.settled, true);
    assert.equal(coord.getSnapshot().nextIndex, 1);
    assert.equal(coord.getSnapshot().recentLineKeys.length, 0);

    // Duplicate callback for slot 0 is a no-op
    const dup0 = coord.settleCurrentSlot(1, r1.slots[0]!.slotId, 'completed', 1200);
    assert.equal(dup0.settled, false);
    assert.equal(coord.getSnapshot().nextIndex, 1);

    // Out-of-order callback for slot 2 while on slot 1 is a no-op
    const wrongIdx = coord.settleCurrentSlot(1, r1.slots[2]!.slotId, 'completed', 1250);
    assert.equal(wrongIdx.settled, false);

    // Record finished line -> persists opaque hash, NEVER raw target text
    const secretSentence = 'my-private-typing-sentence-xyz';
    coord.recordLine(secretSentence, 1300, { bankKey: 'en-common', nextOffset: 3 });
    const rawJson = storage.data.get('test.key.a11') ?? '';
    assert.ok(!rawJson.includes(secretSentence), 'persisted snapshot must not contain raw practice text');
    assert.equal(coord.getSnapshot().staticNextOffset['en-common'], 3);
  });

  it('A12: coalesces concurrent prepareNextRound, enforces sync launch lock, and blocks stale/post-clear writes', async () => {
    const storage = createMemoryStorage();
    const coord = new AdaptiveRoundCoordinator({ storage, storageKey: 'test.key.a12' });
    const metas = makeFullMetas();
    const plan = makeFixturePlan();

    // Shared in-flight promise + sync launch lock
    const planDef = makeDeferred<AdaptiveCoachPlan | null>();
    let fetchCalls = 0;
    const pA = coord.prepareNextRound({
      flushEvents: async () => {},
      getPlan: () => {
        fetchCalls += 1;
        return planDef.promise;
      },
      getMetas: async () => metas,
      now: () => 5000
    });
    const pB = coord.prepareNextRound({
      flushEvents: async () => {},
      getPlan: () => {
        fetchCalls += 1;
        return planDef.promise;
      },
      getMetas: async () => metas,
      now: () => 5000
    });
    assert.equal(pA, pB, 'concurrent round preparations must share one in-flight promise');
    await Promise.resolve();
    assert.equal(fetchCalls, 1);

    const lock1 = coord.acquireLaunchLock();
    assert.notEqual(lock1, null);
    assert.equal(coord.acquireLaunchLock(), null, 'second concurrent trigger must be blocked by sync lock');
    coord.releaseLaunchLock(lock1!);

    planDef.resolve(plan);
    const res = await pA;
    assert.equal(res.status, 'ready');
    assert.equal(res.snapshot?.roundNo, 1);

    // Late async response after invalidate / mode switch cannot overwrite or release new lock
    coord.settleCurrentSlot(1, res.snapshot!.slots[0]!.slotId, 'completed', 5100);
    coord.settleCurrentSlot(1, res.snapshot!.slots[1]!.slotId, 'completed', 5200);
    coord.settleCurrentSlot(1, res.snapshot!.slots[2]!.slotId, 'completed', 5300);
    coord.settleCurrentSlot(1, res.snapshot!.slots[3]!.slotId, 'completed', 5400);

    const lateDef = makeDeferred<AdaptiveCoachPlan | null>();
    const oldToken = coord.acquireLaunchLock()!;
    const latePromise = coord.prepareNextRound({
      flushEvents: async () => {},
      getPlan: () => lateDef.promise,
      getMetas: async () => metas,
      now: () => 6000
    });
    // Switch mode or clear history while old request is pending
    coord.clearAll(6100);
    const newLock = coord.acquireLaunchLock()!;
    // Old caller trying to release its old token MUST NOT release the new lock
    coord.releaseLaunchLock(oldToken);
    assert.equal(coord.acquireLaunchLock(), null, 'old request must not release new launch lock');
    coord.releaseLaunchLock(newLock);

    lateDef.resolve(plan);
    const lateRes = await latePromise;
    assert.equal(lateRes.status, 'stale');
    assert.equal(coord.getSnapshot().roundNo, 0, 'cleared state must not be resurrected by stale response');
    assert.equal(storage.data.get('test.key.a12'), undefined);
  });

  it('A13: rejects corrupt/unknown/out-of-bounds snapshots, degrades on write error, and expires >24h rounds cleanly', () => {
    const valid = beginNewRound(
      createEmptyRotationSnapshot(0),
      planAdaptiveRound(makeFixturePlan(), makeFullMetas(), [], 1).slots,
      1000
    );

    assert.equal(validateRotationSnapshot(null), undefined);
    assert.equal(validateRotationSnapshot({ ...valid, version: 2 }), undefined);
    assert.equal(validateRotationSnapshot({ ...valid, nextIndex: 99 }), undefined);
    assert.equal(
      validateRotationSnapshot({
        ...valid,
        slots: [valid.slots[0]!, { ...valid.slots[1]!, slotId: valid.slots[0]!.slotId }]
      }),
      undefined
    );
    assert.equal(
      validateRotationSnapshot({
        ...valid,
        slots: [{ ...valid.slots[0]!, requestBankId: 'full-benchmark', bankKey: 'full-benchmark', role: 'application' }]
      }),
      undefined
    );
    assert.equal(
      validateRotationSnapshot({
        ...valid,
        slots: [{ ...valid.slots[0]!, requestBankId: 'confusion:b:v', bankKey: '["v","b"]', role: 'focus' }]
      }),
      undefined
    );

    // Storage write error falls back cleanly without throwing
    const failing = createMemoryStorage({ failWrite: true });
    failing.data.set(ADAPTIVE_ROTATION_STORAGE_KEY, JSON.stringify(createEmptyRotationSnapshot()));
    assert.equal(saveRotationSnapshot(valid, failing, ADAPTIVE_ROTATION_STORAGE_KEY), false);
    const recovered = loadRotationSnapshot(failing, ADAPTIVE_ROTATION_STORAGE_KEY);
    assert.equal(recovered?.roundNo, 1);
    assert.equal(validateRotationSnapshot({
      ...valid, slots: [valid.slots[0], { ...valid.slots[0], slotId: 'duplicate-bank' }]
    }), undefined);
    clearAdaptiveRotationSnapshot(failing, ADAPTIVE_ROTATION_STORAGE_KEY);

    // Unrelated classic snapshot / prefs untouched
    const normalStorage = createMemoryStorage();
    normalStorage.setItem('stealthtype.autoCoach.v1', '{"date":"2026-12-29"}');
    normalStorage.setItem(ADAPTIVE_ROTATION_STORAGE_KEY, '{corrupt json');
    assert.equal(loadRotationSnapshot(normalStorage, 'custom.bad.key'), undefined);
    assert.equal(normalStorage.getItem('stealthtype.autoCoach.v1'), '{"date":"2026-12-29"}');

    // >24h stale check retains recent avoidance and does NOT extend updatedAt
    const dayMs = 24 * 60 * 60 * 1000;
    const withRecent = {
      ...valid,
      recent: [
        { roundNo: 1, slotId: '1-0', bankKey: 'pinky-symbols', category: 'finger_drill', direction: 'warmup' as const, outcome: 'completed' as const }
      ],
      staticNextOffset: { 'en-common': 5 },
      recentLineKeys: ['abc'],
      updatedAt: 1000
    };
    assert.equal(isRoundStale(withRecent, 1000 + dayMs), false);
    assert.equal(isRoundStale(withRecent, 1000 + dayMs + 1), true);
    const expired = expireStaleRound(withRecent);
    assert.equal(expired.slots.length, 0);
    assert.equal(expired.nextIndex, 0);
    assert.equal(expired.updatedAt, 1000);
    assert.equal(expired.recent.length, 1);
    assert.deepEqual(expired.staticNextOffset, { 'en-common': 5 });
    assert.deepEqual(expired.recentLineKeys, ['abc']);
  });

  it('A14: works end-to-end with finite browser preview metadata', () => {
    const previewMetas = getPreviewWordbankMetas();
    const previewPlan: AdaptiveCoachPlan = {
      isColdStart: false,
      sampledKeystrokes: 48920,
      globalP50Ms: 144,
      weakFingers: ['右5', '右4'],
      slowKeys: ["'", '[', '=', 'p'],
      topConfusion: { expected: 'o', actual: 'p', count: 14 },
      diagnosisBullets: ['预览诊断'],
      stages: [
        { id: 'adaptive-warmup', label: '热身', bankId: 'pinky-symbols', targetLines: 2, tip: '', reason: '' },
        { id: 'adaptive-blast', label: '弱项', bankId: 'weak-drill', targetLines: 5, tip: '', reason: '' },
        { id: 'adaptive-transfer', label: '混排', bankId: 'mixed-all', targetLines: 3, tip: '', reason: '' }
      ]
    };
    let snap = createEmptyRotationSnapshot(0);
    const seenRounds: Array<Set<string>> = [];
    for (let r = 1; r <= 3; r += 1) {
      const planned = planAdaptiveRound(previewPlan, previewMetas, snap.recent, r);
      assert.equal(planned.mode, 'standard');
      assert.equal(planned.slots.length, 4);
      assert.equal(new Set(planned.slots.map((s) => s.bankKey)).size, 4);
      for (const slot of planned.slots) {
        const data = getPreviewWordbankData(slot.requestBankId);
        const sel = selectAdaptiveItems(data, {
          requestBankId: slot.requestBankId,
          targetCount: slot.targetLines,
          recentLineKeys: snap.recentLineKeys
        });
        assert.ok(sel.items.length > 0 && sel.items.length <= slot.targetLines);
        assert.equal(new Set(sel.items.map((i) => i.targetText)).size, sel.items.length);
      }
      seenRounds.push(new Set(planned.slots.map((s) => s.bankKey)));
      snap = beginNewRound(snap, planned.slots, r * 100);
      for (const slot of planned.slots) {
        snap = settleSlot(snap, r, slot.slotId, 'completed', r * 100 + 1).snapshot;
      }
    }
    const union = new Set([...seenRounds[0]!, ...seenRounds[1]!, ...seenRounds[2]!]);
    assert.ok(union.size >= 8, `preview 3-round coverage ${union.size} must be >= 8`);
  });
});
