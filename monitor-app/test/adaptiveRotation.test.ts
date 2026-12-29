import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  GENERAL_CANDIDATES,
  canonicalConfusionKey,
  describeAdaptiveSlot,
  formatRoundSummary,
  parseConfusionRequest,
  pickFallbackBanksForSlot,
  planAdaptiveRound,
  type AdaptiveRecentRecord
} from '../src/typing/adaptiveRotation';
import {
  beginNewRound,
  createEmptyRotationSnapshot,
  settleSlot
} from '../src/typing/adaptiveProgress';
import type { AdaptiveCoachPlan, WordbankMeta } from '../src/types';

const PRIMARY_DIRECTIONS = new Set(['warmup', 'confusion', 'blast']);

function makeFixturePlan(overrides?: Partial<AdaptiveCoachPlan>): AdaptiveCoachPlan {
  return {
    isColdStart: false,
    sampledKeystrokes: 30000,
    globalP50Ms: 145,
    weakFingers: ['右5', '右4'],
    slowKeys: ['[', ';'],
    topConfusion: { expected: 'b', actual: 'v', count: 14 },
    diagnosisBullets: ['右小指符号偏慢', 'b 与 v 容易混淆'],
    stages: [
      { id: 'adaptive-warmup', label: '弱指热身', bankId: 'pinky-symbols', targetLines: 2, tip: '唤醒右小指', reason: '右5偏慢' },
      { id: 'adaptive-confusion', label: '易混纠正', bankId: 'confusion:b:v', targetLines: 3, tip: '区分 b/v', reason: 'b→v 14次' },
      { id: 'adaptive-blast', label: '动态弱项', bankId: 'weak-drill', targetLines: 4, tip: '爆破弱项', reason: 'SRS' },
      { id: 'adaptive-transfer', label: '场景巩固', bankId: 'left-shift', targetLines: 3, tip: '巩固左 Shift', reason: '近期准确率较低' }
    ],
    ...overrides
  };
}

function makeFullMetas(): WordbankMeta[] {
  const seen = new Set<string>();
  const out: WordbankMeta[] = [];
  const add = (id: string, name: string, mode: 'en' | 'zh' | 'mixed', itemCount = 40) => {
    if (seen.has(id)) return;
    seen.add(id);
    out.push({ id, name, mode, itemCount, description: name });
  };
  add('pinky-symbols', '右小指符号', 'en');
  add('weak-drill', '强化弱项', 'mixed');
  add('left-shift', '左 Shift', 'en');
  add('right-shift', '右 Shift', 'en');
  add('full-benchmark', '全面测试', 'mixed', 20);
  for (const def of GENERAL_CANDIDATES) {
    add(def.id, def.id, def.mode);
  }
  return out;
}

describe('adaptiveRotation - baseline reproduction & A01..A06', () => {
  it('reproduces old direct-plan repetition across two consecutive rounds (only 4 unique banks)', () => {
    const plan = makeFixturePlan();
    const round1 = plan.stages.map((s) => s.bankId);
    const round2 = plan.stages.map((s) => s.bankId);
    const union = new Set([...round1, ...round2]);
    const novelInR2 = round2.filter((b) => !round1.includes(b));
    assert.equal(union.size, 4);
    assert.equal(novelInR2.length, 0);
  });

  it('A01: passes all hard acceptance criteria over 12 consecutive rounds with fixed diagnosis', () => {
    const plan = makeFixturePlan();
    const metas = makeFullMetas();
    let snap = createEmptyRotationSnapshot(1_000_000);
    const roundBankSets: Array<Set<string>> = [];
    const roundCategories: Array<string[]> = [];
    const roundLastBank: string[] = [];
    const roundFirstBank: string[] = [];
    const roundTable: Array<{ round: number; rows: string[] }> = [];

    for (let r = 1; r <= 12; r += 1) {
      const planned = planAdaptiveRound(plan, metas, snap.recent, snap.roundNo + 1);
      assert.equal(planned.mode, 'standard');
      assert.equal(planned.slots.length, 4, `round ${r} must have 4 slots`);

      // Weak-item retention: 2 diagnostic slots, >= 1 primary (W/C/B)
      const diagSlots = planned.slots.filter((s) => s.direction !== undefined);
      assert.equal(diagSlots.length, 2, `round ${r} must keep 2 diagnostic slots`);
      assert.ok(
        diagSlots.some((s) => s.direction !== undefined && PRIMARY_DIRECTIONS.has(s.direction)),
        `round ${r} must keep >= 1 primary weak slot`
      );

      // Within-round uniqueness
      const bankKeys = planned.slots.map((s) => s.bankKey);
      assert.equal(new Set(bankKeys).size, 4, `round ${r} must not repeat banks within round`);

      // Cross-round boundary uniqueness
      if (roundLastBank.length > 0) {
        assert.notEqual(
          bankKeys[0],
          roundLastBank[roundLastBank.length - 1],
          `round ${r} first bank must differ from round ${r - 1} last bank`
        );
      }

      roundFirstBank.push(bankKeys[0]!);
      roundLastBank.push(bankKeys[bankKeys.length - 1]!);
      roundBankSets.push(new Set(bankKeys));
      roundCategories.push(planned.slots.map((s) => s.category));
      roundTable.push({
        round: r,
        rows: planned.slots.map((s) => `${s.role}:${s.requestBankId}(${s.bankKey})`)
      });

      snap = beginNewRound(snap, planned.slots, 1_000_000 + r * 1000);
      for (const slot of planned.slots) {
        const res = settleSlot(snap, snap.roundNo, slot.slotId, 'completed', 1_000_000 + r * 1000 + 1);
        assert.equal(res.settled, true);
        snap = res.snapshot;
      }
      assert.equal(snap.slots.length, 0);
      assert.equal(snap.nextIndex, 0);
    }

    let min3RoundCoverage = Infinity;
    let min3RoundCategories = Infinity;
    let minAdjacentNovel = Infinity;
    const confusionKey = canonicalConfusionKey('b', 'v');

    for (let i = 1; i < roundBankSets.length; i += 1) {
      const prev = roundBankSets[i - 1]!;
      const cur = roundBankSets[i]!;
      const novel = [...cur].filter((k) => !prev.has(k)).length;
      minAdjacentNovel = Math.min(minAdjacentNovel, novel);
      assert.ok(novel >= 2, `round ${i + 1} novel banks ${novel} < 2`);
      // Confusion pair appears at most once in any 2 consecutive rounds
      assert.ok(
        !(prev.has(confusionKey) && cur.has(confusionKey)),
        `confusion pair repeated in consecutive rounds ${i} and ${i + 1}`
      );
    }

    for (let i = 0; i <= roundBankSets.length - 3; i += 1) {
      const unionBanks = new Set([
        ...roundBankSets[i]!,
        ...roundBankSets[i + 1]!,
        ...roundBankSets[i + 2]!
      ]);
      const unionCats = new Set([
        ...roundCategories[i]!,
        ...roundCategories[i + 1]!,
        ...roundCategories[i + 2]!
      ]);
      min3RoundCoverage = Math.min(min3RoundCoverage, unionBanks.size);
      min3RoundCategories = Math.min(min3RoundCategories, unionCats.size);
      assert.ok(unionBanks.size >= 8, `window ${i + 1}..${i + 3} coverage ${unionBanks.size} < 8`);
      assert.ok(unionCats.size >= 3, `window ${i + 1}..${i + 3} categories ${unionCats.size} < 3`);
      assert.ok(
        unionBanks.has(confusionKey),
        `window ${i + 1}..${i + 3} must revisit confusion pair`
      );
    }

    assert.ok(min3RoundCoverage >= 10, `expected >= 10 coverage with 25 general banks, got ${min3RoundCoverage}`);
    assert.ok(minAdjacentNovel >= 2);
    assert.ok(min3RoundCategories >= 3);

    // Emit compact deterministic summary table for verification logs
    console.log(
      '[A01-summary]',
      JSON.stringify({
        min3RoundCoverage,
        min3RoundCategories,
        minAdjacentNovel,
        first3Rounds: roundTable.slice(0, 3)
      })
    );
  });

  it('A02: canonicalizes swapped confusion pairs, preserves case & symbols, and keeps request direction', () => {
    assert.equal(canonicalConfusionKey('b', 'v'), canonicalConfusionKey('v', 'b'));
    assert.notEqual(canonicalConfusionKey('B', 'v'), canonicalConfusionKey('b', 'v'));
    assert.deepEqual(parseConfusionRequest('confusion:-:a'), { expected: '-', actual: 'a' });
    assert.deepEqual(parseConfusionRequest('confusion:%:5'), { expected: '%', actual: '5' });
    assert.deepEqual(parseConfusionRequest('confusion:5:%25'), { expected: '5', actual: '%' });
    assert.deepEqual(parseConfusionRequest('confusion:%3A:a'), { expected: ':', actual: 'a' });
    assert.equal(parseConfusionRequest('confusion:ab:v'), null);
    assert.equal(parseConfusionRequest('confusion:a:a'), null);

    const metas = makeFullMetas();
    const r1Plan = makeFixturePlan();
    const r1 = planAdaptiveRound(r1Plan, metas, [], 1);
    assert.ok(r1.slots.some((s) => s.requestBankId === 'confusion:b:v'));

    const r1Recent: AdaptiveRecentRecord[] = r1.slots.map((s) => ({
      roundNo: 1,
      slotId: s.slotId,
      bankKey: s.bankKey,
      category: s.category,
      direction: s.direction,
      outcome: 'completed'
    }));

    // Round 2 swaps b -> v into v -> b; cooldown MUST still exclude it
    const r2Plan = makeFixturePlan({
      topConfusion: { expected: 'v', actual: 'b', count: 16 },
      stages: makeFixturePlan().stages.map((st) =>
        st.id === 'adaptive-confusion' ? { ...st, bankId: 'confusion:v:b' } : st
      )
    });
    const r2 = planAdaptiveRound(r2Plan, metas, r1Recent, 2);
    assert.ok(
      !r2.slots.some((s) => s.bankKey === canonicalConfusionKey('b', 'v')),
      'swapped v->b must stay in cooldown in round 2'
    );

    const r2Recent: AdaptiveRecentRecord[] = [
      ...r1Recent,
      ...r2.slots.map((s) => ({
        roundNo: 2,
        slotId: s.slotId,
        bankKey: s.bankKey,
        category: s.category,
        direction: s.direction,
        outcome: 'completed' as const
      }))
    ];

    // Round 3 allows revisit and preserves exact requested direction (v -> b)
    const r3 = planAdaptiveRound(r2Plan, metas, r2Recent, 3);
    const confSlot = r3.slots.find((s) => s.direction === 'confusion');
    assert.ok(confSlot, 'confusion slot must revisit in round 3');
    assert.equal(confSlot!.requestBankId, 'confusion:v:b');
    assert.equal(confSlot!.bankKey, '["b","v"]');
  });

  it('never schedules a manual benchmark as a normal weak transfer bank', () => {
    const plan = makeFixturePlan();
    plan.stages = plan.stages.filter(s => s.id !== 'adaptive-confusion' && s.id !== 'adaptive-warmup');
    plan.stages.find(s => s.id === 'adaptive-transfer')!.bankId = 'full-benchmark';
    const metas = makeFullMetas();
    metas.push({ id: 'full-benchmark', name: '全面测试', mode: 'mixed', itemCount: 20, description: '' });
    const { slots } = planAdaptiveRound(plan, metas, [], 1);
    assert.equal(slots.length, 4);
    assert.ok(slots.every(s => s.requestBankId !== 'full-benchmark'));
  });

  it('A03: does not synthesize confusion stage when omitted and ignores warmup without weakFingers', () => {
    const metas = makeFullMetas();
    const noConfusionPlan = makeFixturePlan({
      stages: makeFixturePlan().stages.filter((s) => s.id !== 'adaptive-confusion')
    });
    let snap = createEmptyRotationSnapshot(1000);
    for (let r = 1; r <= 6; r += 1) {
      const planned = planAdaptiveRound(noConfusionPlan, metas, snap.recent, snap.roundNo + 1);
      assert.equal(planned.slots.length, 4);
      assert.ok(
        !planned.slots.some((s) => s.requestBankId.startsWith('confusion:')),
        'must never fabricate confusion drill from topConfusion'
      );
      assert.ok(
        planned.slots.some((s) => s.direction !== undefined && PRIMARY_DIRECTIONS.has(s.direction)),
        'must keep primary weak slot'
      );
      snap = beginNewRound(snap, planned.slots, 1000 + r * 100);
      for (const s of planned.slots) {
        snap = settleSlot(snap, snap.roundNo, s.slotId, 'completed', 1000 + r * 100 + 1).snapshot;
      }
    }

    // Without weakFingers, adaptive-warmup does not count as weak-finger training
    const noWeakFingerPlan = makeFixturePlan({
      weakFingers: [],
      topConfusion: null,
      stages: [
        { id: 'adaptive-warmup', label: '节奏激活', bankId: 'en-ngrams', targetLines: 2, tip: '', reason: '' },
        { id: 'adaptive-blast', label: '动态弱项', bankId: 'weak-drill', targetLines: 4, tip: '', reason: '' }
      ]
    });
    const r = planAdaptiveRound(noWeakFingerPlan, metas, [], 1);
    assert.ok(!r.slots.some((s) => s.direction === 'warmup'));
    assert.ok(r.slots.some((s) => s.direction === 'blast'));
  });

  it('A04: deduplicates diagnostics pointing to same bank and labels missing diagnostic honestly', () => {
    const metas = makeFullMetas();
    const dupPlan = makeFixturePlan({
      stages: [
        { id: 'adaptive-warmup', label: '弱指热身', bankId: 'pinky-symbols', targetLines: 2, tip: '', reason: '' },
        { id: 'adaptive-transfer', label: '场景巩固', bankId: 'pinky-symbols', targetLines: 3, tip: '', reason: '' }
      ]
    });
    const planned = planAdaptiveRound(dupPlan, metas, [], 1);
    assert.equal(planned.slots.length, 4);
    assert.equal(new Set(planned.slots.map((s) => s.bankKey)).size, 4);
    const diagCount = planned.slots.filter((s) => s.direction !== undefined).length;
    assert.equal(diagCount, 1);

    const fallbackSlot = planned.slots.find((s) => (s.role === 'focus' || s.role === 'review') && !s.direction);
    assert.ok(fallbackSlot, 'second diagnostic slot must become general fallback');
    const copy = describeAdaptiveSlot(fallbackSlot!, 1, 2, 4, metas, dupPlan, []);
    assert.equal(copy.roleTitle, '综合巩固');
    assert.ok(!copy.reason.includes('弱指'));
  });

  it('A05: runs cold-start probe (2+2+4) before switching and rotates balanced lanes without weak claims', () => {
    const metas = makeFullMetas();
    const coldPlan: AdaptiveCoachPlan = {
      isColdStart: true,
      sampledKeystrokes: 20,
      globalP50Ms: 0,
      weakFingers: [],
      slowKeys: [],
      topConfusion: null,
      diagnosisBullets: ['冷启动'],
      stages: [
        { id: 'probe-en', label: '英文高频', bankId: 'en-top-200', targetLines: 2, tip: '', reason: '基准' },
        { id: 'probe-zh', label: '中文高频', bankId: 'zh-words-5k', targetLines: 2, tip: '', reason: '基准' },
        { id: 'probe-full', label: '全面摸底', bankId: 'full-benchmark', targetLines: 4, tip: '', reason: '摸底' }
      ]
    };
    let snap = createEmptyRotationSnapshot(0);
    const p1 = planAdaptiveRound(coldPlan, metas, snap.recent, 1);
    assert.equal(p1.mode, 'cold_start');
    assert.deepEqual(p1.slots.map((s) => s.targetLines), [2, 2, 4]);
    assert.equal(p1.slots[2]!.requestBankId, 'full-benchmark');
    snap = beginNewRound(snap, p1.slots, 100);
    for (const s of p1.slots) snap = settleSlot(snap, snap.roundNo, s.slotId, 'completed', 101).snapshot;

    const regularAfter = planAdaptiveRound(makeFixturePlan(), metas, snap.recent, snap.roundNo + 1);
    assert.equal(regularAfter.mode, 'standard');
    assert.equal(regularAfter.slots.length, 4);

    // Balanced 3 consecutive rounds
    const balancedPlan: AdaptiveCoachPlan = {
      isColdStart: false,
      sampledKeystrokes: 2000,
      globalP50Ms: 160,
      weakFingers: [],
      slowKeys: [],
      topConfusion: null,
      diagnosisBullets: ['均衡'],
      stages: [
        { id: 'balanced-en', label: '英文', bankId: 'en-top-1k', targetLines: 3, tip: '', reason: '' },
        { id: 'balanced-zh', label: '中文', bankId: 'zh-words-5k', targetLines: 3, tip: '', reason: '' },
        { id: 'balanced-mixed', label: '混排', bankId: 'mixed-all', targetLines: 3, tip: '', reason: '' }
      ]
    };
    let bSnap = createEmptyRotationSnapshot(0);
    const bSets: Array<Set<string>> = [];
    for (let r = 1; r <= 3; r += 1) {
      const bp = planAdaptiveRound(balancedPlan, metas, bSnap.recent, r);
      assert.equal(bp.mode, 'balanced');
      assert.equal(bp.slots.length, 3);
      assert.deepEqual(bp.slots.map((s) => s.targetLines), [3, 3, 3]);
      for (let i = 0; i < bp.slots.length; i += 1) {
        const copy = describeAdaptiveSlot(bp.slots[i]!, r, i, 3, metas, balancedPlan, bSnap.recent);
        assert.ok(!copy.reason.includes('弱指') && !copy.reason.includes('易错'));
        assert.ok(!copy.roleTitle.includes('弱'));
      }
      bSets.push(new Set(bp.slots.map((s) => s.bankKey)));
      bSnap = beginNewRound(bSnap, bp.slots, r * 100);
      for (const s of bp.slots) bSnap = settleSlot(bSnap, r, s.slotId, 'completed', r * 100 + 1).snapshot;
    }
    const unionBalanced = new Set([...bSets[0]!, ...bSets[1]!, ...bSets[2]!]);
    assert.equal(unionBalanced.size, 9, '3 balanced rounds should rotate 9 unique banks');
  });

  it('A06: degrades cleanly for 0, 1, 2 available banks, empty banks, and bounded fallback retries', () => {
    const planWithDeletedStatic = makeFixturePlan({
      stages: [
        { id: 'adaptive-warmup', label: '热身', bankId: 'deleted-bank', targetLines: 2, tip: '', reason: '' },
        { id: 'adaptive-transfer', label: '巩固', bankId: 'empty-bank', targetLines: 3, tip: '', reason: '' }
      ]
    });

    // 0 usable banks
    const emptyMetas: WordbankMeta[] = [
      { id: 'empty-bank', name: '空库', mode: 'en', itemCount: 0, description: '' },
      { id: 'custom-only', name: '自定义', mode: 'en', itemCount: 5, description: '' }
    ];
    assert.equal(planAdaptiveRound(planWithDeletedStatic, emptyMetas, [], 1).slots.length, 0);

    // 1 usable bank: round shortens to 1, allows cross-round repeat without intra-round duplication
    const oneMeta: WordbankMeta[] = [
      { id: 'en-common', name: '英文常用', mode: 'en', itemCount: 10, description: '' }
    ];
    const oneR1 = planAdaptiveRound(planWithDeletedStatic, oneMeta, [], 1);
    assert.equal(oneR1.slots.length, 1);
    assert.equal(oneR1.slots[0]!.bankKey, 'en-common');
    const oneR2 = planAdaptiveRound(
      planWithDeletedStatic,
      oneMeta,
      [{ roundNo: 1, slotId: '1-0', bankKey: 'en-common', category: 'en_common', outcome: 'completed' }],
      2
    );
    assert.equal(oneR2.slots.length, 1);
    assert.equal(oneR2.slots[0]!.bankKey, 'en-common');

    // 2 usable banks: round shortens to 2 unique banks
    const twoMetas: WordbankMeta[] = [
      { id: 'en-common', name: '英文常用', mode: 'en', itemCount: 10, description: '' },
      { id: 'zh-common', name: '中文常用', mode: 'zh', itemCount: 10, description: '' }
    ];
    const twoR = planAdaptiveRound(planWithDeletedStatic, twoMetas, [], 1);
    assert.equal(twoR.slots.length, 2);
    assert.equal(new Set(twoR.slots.map((s) => s.bankKey)).size, 2);

    // Bounded fallback for deleted/failed slot: at most 2 distinct general banks, never metas[0] custom bank
    const fullMetas = [
      { id: 'custom-first', name: '自定义置顶', mode: 'en' as const, itemCount: 50, description: '' },
      ...makeFullMetas()
    ];
    const failedSlot = makeFixturePlan().stages[0]!;
    const fbs = pickFallbackBanksForSlot(
      {
        slotId: '1-0',
        role: 'focus',
        direction: 'warmup',
        sourceStageId: failedSlot.id,
        requestBankId: 'pinky-symbols',
        bankKey: 'pinky-symbols',
        category: 'finger_drill',
        targetLines: 3
      },
      fullMetas,
      [],
      1,
      new Set(['weak-drill', 'en-common']),
      new Set(['pinky-symbols']),
      2
    );
    assert.equal(fbs.length, 2);
    assert.ok(fbs.every((f) => f.bankKey !== 'custom-first' && f.bankKey !== 'pinky-symbols' && f.bankKey !== 'weak-drill'));
    assert.ok(fbs.every((f) => f.direction === undefined && f.sourceStageId === undefined));

    // Round summary accurately excludes skipped items from completed count
    const summary = formatRoundSummary(1, [
      { roundNo: 1, slotId: '1-0', bankKey: 'pinky-symbols', category: 'finger_drill', direction: 'warmup', outcome: 'completed' },
      { roundNo: 1, slotId: '1-1', bankKey: 'en-common', category: 'en_common', outcome: 'skipped' },
      { roundNo: 1, slotId: '1-2', bankKey: 'weak-drill', category: 'weak_drill', direction: 'blast', outcome: 'completed' },
      { roundNo: 1, slotId: '1-3', bankKey: 'zh-idioms', category: 'corpus', outcome: 'completed' }
    ]);
    assert.equal(summary, '本轮练了 3 个词库（跳过 1 个），其中 2 个是专项练习。');
  });
});
