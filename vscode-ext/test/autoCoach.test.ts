import test from 'node:test';
import assert from 'node:assert/strict';
import { AutoCoach, AUTO_COACH_STAGES } from '../src/autoCoach';

test('AutoCoach walks through all 7 daily stages automatically and covers numbers, symbols, left/right shift, weak, en, zh', () => {
  const coach = new AutoCoach('2026-12-23');
  assert.equal(AUTO_COACH_STAGES.length, 7);

  const visitedBanks = new Set<string>();
  const stageCount = AUTO_COACH_STAGES.length;
  for (let s = 0; s < stageCount; s++) {
    const info = coach.getCurrentStage();
    assert.equal(info.stageIndex, s);
    visitedBanks.add(info.bankId);

    for (let line = 0; line < info.targetLines - 1; line++) {
      const step = coach.recordLineComplete('2026-12-23');
      assert.equal(step.stageChanged, false);
    }
    const advance = coach.recordLineComplete('2026-12-23');
    assert.equal(advance.stageChanged, true);
    if (s === stageCount - 1) {
      assert.equal(advance.dailyRoundCompleted, true);
      assert.equal(coach.getSnapshot().roundCompleted, true);
    }
  }

  assert.ok(visitedBanks.has('num-pure'));
  assert.ok(visitedBanks.has('sym-pure'));
  assert.ok(visitedBanks.has('right-shift'));
  assert.ok(visitedBanks.has('left-shift'));
  assert.ok(visitedBanks.has('weak-drill'));
  assert.ok([...visitedBanks].some((b) => b === 'en-words' || b === 'en-tech'));
  assert.ok([...visitedBanks].some((b) => b === 'zh-common' || b === 'zh-words' || b === 'mixed-all'));
});

test('AutoCoach rotates pure and ladder banks across subsequent daily cycles', () => {
  const coach = new AutoCoach('2026-12-23');
  const firstStage = coach.getCurrentStage();
  assert.equal(firstStage.bankId, 'num-pure');
  const nextCoach = AutoCoach.fromSnapshot(
    { date: '2026-12-23', stageIndex: 0, lineInStage: 0, roundCompleted: true, cycleCount: 1 },
    '2026-12-23'
  );
  assert.ok(nextCoach.getCurrentStage().bankId.length > 0);
});

test('AutoCoach persists daily progress and resets automatically on a new date', () => {
  const coach = new AutoCoach('2026-12-23');
  coach.recordLineComplete('2026-12-23');
  coach.recordLineComplete('2026-12-23');
  const snap = coach.getSnapshot();

  const restored = AutoCoach.fromSnapshot(snap, '2026-12-23');
  assert.equal(restored.getSnapshot().lineInStage, 2);
  assert.equal(restored.getSnapshot().stageIndex, 0);

  const nextDay = AutoCoach.fromSnapshot(snap, '2026-12-24');
  assert.equal(nextDay.getSnapshot().stageIndex, 0);
  assert.equal(nextDay.getSnapshot().lineInStage, 0);
  assert.equal(nextDay.getSnapshot().roundCompleted, false);
});

test('AutoCoach keeps rotating cleanly after daily round completes', () => {
  const coach = new AutoCoach('2026-12-23');
  const totalLines = AUTO_COACH_STAGES.reduce((acc, s) => acc + s.targetLines, 0);
  for (let i = 0; i < totalLines; i++) {
    coach.recordLineComplete('2026-12-23');
  }
  assert.equal(coach.getSnapshot().roundCompleted, true);
  assert.ok(coach.getCurrentStage().bankId.length > 0);
  assert.ok(coach.getStatusLabel().includes('循环'));
});

test('AutoCoach uses canonical Stage 2 bankPool and rotates multi-bank stages deterministically across days', () => {
  assert.deepEqual(AUTO_COACH_STAGES[1].bankPool, ['sym-pure', 'pinky-symbols']);

  const dayA = new AutoCoach('2026-12-23');
  const dayB = new AutoCoach('2026-12-24');
  const dayC = new AutoCoach('2026-12-25');

  // Stage 0 alternates num-pure <-> num-ladder across consecutive days
  assert.notEqual(dayA.getCurrentStage().bankId, dayB.getCurrentStage().bankId);
  assert.equal(dayA.getCurrentStage().bankId, dayC.getCurrentStage().bankId);

  // Stage 1 alternates sym-pure <-> pinky-symbols across consecutive days
  dayA.advanceStage('2026-12-23');
  dayB.advanceStage('2026-12-24');
  assert.notEqual(dayA.getCurrentStage().bankId, dayB.getCurrentStage().bankId);
});

test('AutoCoach.fromSnapshot clamps corrupted out-of-range and NaN values safely', () => {
  const restored = AutoCoach.fromSnapshot(
    {
      date: '2026-12-23',
      stageIndex: 999,
      lineInStage: 500,
      roundCompleted: false,
      cycleCount: Number.NaN
    },
    '2026-12-23'
  );
  const st = restored.getCurrentStage();
  assert.equal(st.stageIndex, AUTO_COACH_STAGES.length - 1);
  assert.equal(st.lineInStage, st.targetLines - 1);
  assert.equal(restored.getSnapshot().cycleCount, 0);

  const neg = AutoCoach.fromSnapshot(
    {
      date: '2026-12-23',
      stageIndex: -5,
      lineInStage: -2,
      roundCompleted: false,
      cycleCount: -10
    },
    '2026-12-23'
  );
  assert.equal(neg.getSnapshot().stageIndex, 0);
  assert.equal(neg.getSnapshot().lineInStage, 0);
  assert.equal(neg.getSnapshot().cycleCount, 0);
});

test('AutoCoach.recordLineComplete detects midnight rollover and switches back to Stage 1 immediately', () => {
  const coach = new AutoCoach('2026-12-23');
  // Advance past Stage 1 into Stage 2+
  for (let i = 0; i < AUTO_COACH_STAGES[0].targetLines; i++) {
    coach.recordLineComplete('2026-12-23');
  }
  assert.equal(coach.getCurrentStage().stageIndex, 1);

  // Midnight rollover on next completed line
  const rolled = coach.recordLineComplete('2026-12-24');
  assert.equal(rolled.stageChanged, true);
  assert.equal(rolled.dailyRoundCompleted, false);
  assert.equal(rolled.nextStage.stageIndex, 0);
  assert.equal(rolled.nextStage.lineInStage, 0);
  assert.equal(rolled.nextStage.bankId, new AutoCoach('2026-12-24').getCurrentStage().bankId);
  assert.equal(coach.getSnapshot().date, '2026-12-24');
});
