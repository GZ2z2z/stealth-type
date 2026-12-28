import assert from 'node:assert/strict';
import test from 'node:test';

declare const require: {
  (id: string): unknown;
  resolve(id: string): string;
  cache: Record<string, unknown>;
};
import {
  CANONICAL_BANK_CATALOG,
  claimPreviewAllRewards,
  claimPreviewDailyCheckin,
  claimPreviewReward,
  equipPreviewRewardItem,
  getPreviewFingerKeyStats,
  getPreviewOverview,
  getPreviewProgression,
  getPreviewRankExam,
  submitPreviewRankExam,
  getPreviewSyncStatus,
  getPreviewWordbankData,
  getPreviewWordbankMetas,
  getPreviewWordbankOverview,
  purchasePreviewRewardItem,
  runPreviewSyncNow,
  testPreviewSyncConnection,
  updatePreviewSyncConfig
} from '../src/previewData';
import type { DailyPoint, KeyStat, OverviewStats, TypingEventPayload } from '../src/types';
import {
  ANSI_HEATMAP_ROWS,
  AUTO_COACH_STORAGE_KEY,
  DAILY_GOAL_CHARS_MAX,
  DAILY_GOAL_CHARS_MIN,
  DAILY_GOAL_MINUTES_MAX,
  DAILY_GOAL_MINUTES_MIN,
  DEFAULT_SETTINGS,
  PRACTICE_PREFS_STORAGE_KEY,
  buildCalendarColumns,
  buildSegmentedSmoothPaths,
  buildSmoothPath,
  clampDailyGoalChars,
  clampDailyGoalMinutes,
  classifySessionSource,
  clearStoredAutoCoach,
  computeActivityRingProgress,
  countUnclaimedProgression,
  countUnclaimedGrowth,
  countUnclaimedAchievements,
  countUnclaimedAchievementStages,
  computeKeyDragScore,
  formatRankLabel,
  formatTodayGrowthResetHint,
  KEY_EFFECT_IDS,
  normalizeKeyEffect,
  formatDateTime,
  formatDuration,
  formatFixed,
  formatLastPracticed,
  formatPercent,
  formatRelativeTime,
  getHeatmapLevel,
  getKeyHeatTier,
  getSyncBadgeSummary,
  hasDailyPractice,
  hasOverviewRangeActivity,
  isDailyPointActive,
  mergeKeyStats,
  parseIsoLocalDate,
  readStoredSpeedUnit,
  resolvePrescriptionTargetBank,
  resolveTheme,
  sanitizeLocalEvents,
  sanitizeSettings,
  sanitizeSyncConfig,
  sanitizeTheme,
  shouldShowXAxisLabel,
  writeStoredSpeedUnit
} from '../src/utils/dashboard';

test('settings sanitization and goal clamping enforce valid bounds', () => {
  assert.equal(sanitizeTheme('dark'), 'dark');
  assert.equal(sanitizeTheme('light'), 'light');
  assert.equal(sanitizeTheme('system'), 'system');
  assert.equal(sanitizeTheme('neon-corrupt'), 'system');

  assert.equal(resolveTheme('light', true), 'light');
  assert.equal(resolveTheme('dark', false), 'dark');
  assert.equal(resolveTheme('system', true), 'dark');
  assert.equal(resolveTheme('system', false), 'light');

  assert.equal(clampDailyGoalChars(10), DAILY_GOAL_CHARS_MIN);
  assert.equal(clampDailyGoalChars(9_999_999), DAILY_GOAL_CHARS_MAX);
  assert.equal(clampDailyGoalChars(Number.NaN), DEFAULT_SETTINGS.dailyGoalChars);

  assert.equal(clampDailyGoalMinutes(0), DAILY_GOAL_MINUTES_MIN);
  assert.equal(clampDailyGoalMinutes(99_999), DAILY_GOAL_MINUTES_MAX);
  assert.equal(clampDailyGoalMinutes(Number.POSITIVE_INFINITY), DEFAULT_SETTINGS.dailyGoalMinutes);

  const sanitized = sanitizeSettings({
    theme: 'invalid' as 'system',
    dailyGoalChars: -50,
    dailyGoalMinutes: 5000,
    autostart: true
  });
  assert.deepEqual(sanitized, {
    theme: 'system',
    dailyGoalChars: DAILY_GOAL_CHARS_MIN,
    dailyGoalMinutes: DAILY_GOAL_MINUTES_MAX,
    autostart: true
  });
});

test('sanitizeLocalEvents strips epoch while preserving all payload fields', () => {
  const events: TypingEventPayload[] = [
    {
      id: 'k1',
      ts: 1_700_000_000_000,
      sessionId: 's1',
      epoch: 0,
      type: 'keystroke',
      bankId: 'num-pure',
      lineId: 'l1',
      idx: 0,
      expected: '5',
      actual: '5',
      correct: true,
      wasCorrected: false,
      finger: '左4',
      shiftFinger: null,
      possibleShiftMiss: false,
      latencyMs: 120,
      sameFinger: false
    }
  ];

  const stripped = sanitizeLocalEvents(events);
  assert.equal(stripped.length, 1);
  assert.equal('epoch' in stripped[0], false);
  assert.equal(stripped[0].id, 'k1');
  assert.equal(stripped[0].expected, '5');
});

test('speedUnit and AutoCoach localStorage helpers preserve unrelated prefs and clear cleanly', () => {
  const store = new Map<string, string>();
  const mockStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => {
      store.set(k, v);
    },
    removeItem: (k: string) => {
      store.delete(k);
    }
  };
  const g = globalThis as unknown as { localStorage?: typeof mockStorage };
  const prevStorage = g.localStorage;
  g.localStorage = mockStorage;
  try {
    store.set(
      PRACTICE_PREFS_STORAGE_KEY,
      JSON.stringify({ showHands: false, speedUnit: 'cpm', selectedBankId: 'num-pure' })
    );
    assert.equal(readStoredSpeedUnit(), 'cpm');

    writeStoredSpeedUnit('wpm');
    assert.equal(readStoredSpeedUnit(), 'wpm');
    const saved = JSON.parse(store.get(PRACTICE_PREFS_STORAGE_KEY)!) as Record<string, unknown>;
    assert.equal(saved.showHands, false);
    assert.equal(saved.selectedBankId, 'num-pure');
    assert.equal(saved.speedUnit, 'wpm');

    store.set(AUTO_COACH_STORAGE_KEY, '{"stageIndex":3}');
    clearStoredAutoCoach();
    assert.equal(store.has(AUTO_COACH_STORAGE_KEY), false);
  } finally {
    g.localStorage = prevStorage;
  }
});

test('ActivityRing progress supports >100% display while clamping arc to 0..1', () => {
  const zero = computeActivityRingProgress(0, 1500, 0, 15);
  assert.equal(zero.ringCharPct, 0);
  assert.equal(zero.ringMinPct, 0);
  assert.equal(zero.displayCharPct, 0);

  const over = computeActivityRingProgress(2505, 1500, 22.5, 15);
  assert.equal(over.ringCharPct, 1);
  assert.equal(over.ringMinPct, 1);
  assert.equal(over.displayCharPct, 167);

  const nanSafe = computeActivityRingProgress(Number.NaN, 0, -5, 0);
  assert.equal(nanSafe.ringCharPct, 0);
  assert.equal(nanSafe.displayCharPct, 0);
});

test('TrendChart segmented paths break across inactive days and expose isolated points', () => {
  const { paths, isolatedPoints } = buildSegmentedSmoothPaths([
    null,
    { x: 10, y: 20 },
    null,
    { x: 30, y: 40 },
    { x: 40, y: 30 },
    null,
    { x: 60, y: 10 }
  ]);

  assert.equal(paths.length, 1);
  assert.match(paths[0], /^M 30 40 C /);
  assert.deepEqual(isolatedPoints, [
    { x: 10, y: 20 },
    { x: 60, y: 10 }
  ]);

  assert.equal(buildSmoothPath([]), '');
  assert.equal(buildSmoothPath([{ x: 5, y: 8 }]), 'M 5 8');
});

test('TrendChart X-axis label visibility prevents penultimate-to-last collision', () => {
  assert.equal(shouldShowXAxisLabel(0, 8, 2), true);
  assert.equal(shouldShowXAxisLabel(2, 8, 2), true);
  assert.equal(shouldShowXAxisLabel(4, 8, 2), true);
  assert.equal(shouldShowXAxisLabel(6, 8, 2), false);
  assert.equal(shouldShowXAxisLabel(7, 8, 2), true);
  assert.equal(shouldShowXAxisLabel(0, 1, 1), true);
});

test('Heatmap365 calendar grid aligns to actual Sun..Sat weekday and emits month headers', () => {
  const wed = parseIsoLocalDate('2026-12-23');
  assert.ok(wed);
  assert.equal(wed.getDay(), 3);
  assert.equal(parseIsoLocalDate('2026-02-31'), null);

  const days: DailyPoint[] = [
    { date: '2026-12-23', keystrokes: 10, durationMs: 5000, avgCpm: 120, avgWpm: 24, accuracy: 0.95 },
    { date: '2026-12-24', keystrokes: 50, durationMs: 20000, avgCpm: 150, avgWpm: 30, accuracy: 0.96 },
    { date: '2026-12-25', keystrokes: 0, durationMs: 0, avgCpm: 0, avgWpm: 0, accuracy: 1 },
    { date: '2026-12-26', keystrokes: 100, durationMs: 30000, avgCpm: 200, avgWpm: 40, accuracy: 0.98 },
    { date: '2026-12-27', keystrokes: 20, durationMs: 8000, avgCpm: 150, avgWpm: 30, accuracy: 0.92 }
  ];

  const grid = buildCalendarColumns(days);
  assert.equal(grid.columns.length, 2);
  assert.equal(grid.columns[0][0], null);
  assert.equal(grid.columns[0][1], null);
  assert.equal(grid.columns[0][2], null);
  assert.equal(grid.columns[0][3]?.date, '2026-12-23');
  assert.equal(grid.columns[0][6]?.date, '2026-12-26');
  assert.equal(grid.columns[1][0]?.date, '2026-12-27');
  assert.equal(grid.columns[1][1], null);
  assert.equal(grid.monthLabels[0]?.label, '12月');

  // Full 365-day year spans 53 columns cleanly
  const fullYear = getPreviewOverview(30).heatmap365;
  assert.equal(fullYear.length, 365);
  const fullGrid = buildCalendarColumns(fullYear);
  assert.ok(fullGrid.columns.length >= 52 && fullGrid.columns.length <= 54);
  assert.ok(fullGrid.monthLabels.length >= 11);

  assert.equal(getHeatmapLevel(0, 100), 0);
  assert.equal(getHeatmapLevel(10, 100), 1);
  assert.equal(getHeatmapLevel(40, 100), 2);
  assert.equal(getHeatmapLevel(60, 100), 3);
  assert.equal(getHeatmapLevel(95, 100), 4);
});

test('KeyboardHeatmap ANSI layout rows sum to exact 15u and zero-latency keys stay neutral', () => {
  for (const row of ANSI_HEATMAP_ROWS) {
    const totalU = row.reduce((sum, k) => sum + k.u, 0);
    assert.equal(totalU, 15, `expected ANSI row width 15u, got ${totalU}`);
  }

  const byKey = new Map<string, KeyStat>([
    [
      'a',
      {
        key: 'a',
        count: 10,
        errorCount: 0,
        errorRate: 0,
        firstTryRate: 1,
        avgLatencyMs: 0,
        finger: '左1'
      }
    ],
    [
      'A',
      {
        key: 'A',
        count: 2,
        errorCount: 1,
        errorRate: 0.5,
        firstTryRate: 0.5,
        avgLatencyMs: 0,
        finger: '左1'
      }
    ]
  ]);

  const merged = mergeKeyStats(['a', 'A'], byKey);
  assert.equal(merged.count, 12);
  assert.equal(merged.err, 1);
  assert.equal(merged.hasLatency, false);
  assert.equal(getKeyHeatTier(merged, 'latency'), 'empty');
  assert.equal(getKeyHeatTier(merged, 'errorRate'), 'bad');

  assert.equal(
    getKeyHeatTier({ count: 10, err: 0, errRate: 0, lat: 120, hasLatency: true, p50: 120, p90: 180, relRatio: 0.85 }, 'latency'),
    'good'
  );
  assert.equal(
    getKeyHeatTier({ count: 10, err: 0, errRate: 0, lat: 200, hasLatency: true, p50: 200, p90: 280, relRatio: 1.2 }, 'latency'),
    'info'
  );
  assert.equal(
    getKeyHeatTier({ count: 10, err: 0, errRate: 0, lat: 320, hasLatency: true, p50: 320, p90: 420, relRatio: 1.5 }, 'latency'),
    'warn'
  );
  assert.equal(
    getKeyHeatTier({ count: 10, err: 0, errRate: 0, lat: 450, hasLatency: true, p50: 450, p90: 600, relRatio: 2.0 }, 'latency'),
    'severe'
  );
  assert.equal(
    getKeyHeatTier({ count: 10, err: 2, errRate: 0.2, lat: 150, hasLatency: true, p50: 150, p90: 200, relRatio: 1.0 }, 'errorRate'),
    'severe'
  );
  assert.equal(
    getKeyHeatTier({ count: 10, err: 0, errRate: 0, lat: 220, hasLatency: true, p50: 220, p90: 310, relRatio: 1.7 }, 'drag'),
    'severe'
  );
  // Drag score combines both errorRate and relativeLatencyRatio (matching finger dragScore formula)
  assert.equal(computeKeyDragScore({ errorRate: 0.1, relativeLatencyRatio: 1.5 }), 54);
  // Empirical Bayes damping prevents a 1/1 error key from dominating high-volume weak keys
  const oneOffDrag = computeKeyDragScore({ errorRate: 1.0, relativeLatencyRatio: 1.0, count: 1 });
  const highVolWeakDrag = computeKeyDragScore({ errorRate: 0.15, relativeLatencyRatio: 1.0, count: 100 });
  assert.equal(oneOffDrag, 17.8);
  assert.equal(highVolWeakDrag, 21);
  assert.ok(oneOffDrag < highVolWeakDrag);
  // Spotless low-sample keys must not be inflated above 0
  assert.equal(computeKeyDragScore({ errorRate: 0, relativeLatencyRatio: 1.0, count: 1 }), 0);
  assert.equal(
    getKeyHeatTier({ count: 1, err: 0, errRate: 0, lat: 140, hasLatency: true, p50: 140, p90: 140, relRatio: 1.0 }, 'drag'),
    'good'
  );
  // Mild shrinkage at count=10 lowers 20% error to 12% (drag 16.8 -> warn), unshrunk at count>=15
  assert.equal(
    getKeyHeatTier({ count: 10, err: 2, errRate: 0.2, lat: 140, hasLatency: true, p50: 140, p90: 180, relRatio: 1.0 }, 'drag'),
    'warn'
  );
  assert.equal(
    getKeyHeatTier({ count: 15, err: 3, errRate: 0.2, lat: 140, hasLatency: true, p50: 140, p90: 180, relRatio: 1.0 }, 'drag'),
    'severe'
  );
  assert.equal(
    getKeyHeatTier({ count: 30, err: 6, errRate: 0.2, lat: 140, hasLatency: true, p50: 140, p90: 180, relRatio: 1.0 }, 'drag'),
    'severe'
  );
});

test('previewData aligns with all 17 canonical wordbanks and 10 fingers', () => {
  assert.equal(CANONICAL_BANK_CATALOG.length, 17);
  const metas = getPreviewWordbankMetas();
  assert.equal(metas.length, 17);
  const byId = new Map(metas.map((m) => [m.id, m.name]));
  assert.equal(byId.get('num-pure'), '纯数字');
  assert.equal(byId.get('sym-pure'), '纯符号');
  assert.equal(byId.get('num-ladder'), '数字回弹');
  assert.equal(byId.get('pinky-symbols'), '右小指符号');
  assert.equal(byId.get('right-shift'), '右 Shift');
  assert.equal(byId.get('left-shift'), '左 Shift');
  assert.equal(byId.get('weak-drill'), '强化弱项');

  const bankData = getPreviewWordbankData('zh-common');
  assert.equal(bankData.id, 'zh-common');
  assert.ok(bankData.items.length > 0);
  assert.ok(bankData.description);

  const overview = getPreviewOverview(7);
  assert.equal(overview.trendSeries.length, 7);
  assert.equal(
    overview.prescription.reduce((s, p) => s + p.minutes, 0),
    overview.dailyGoalMinutes
  );

  assert.equal(getPreviewFingerKeyStats().fingers.length, 10);
  assert.equal(getPreviewWordbankOverview().banks.length, 17);
});

test('formatters, source classification, and overview helpers handle edge cases safely', () => {
  assert.equal(formatFixed(Number.NaN, 1), '0.0');
  assert.equal(formatPercent(0.956, 1), '95.6%');
  assert.equal(formatPercent(1.5, 1), '100.0%');
  assert.equal(formatPercent(-0.2, 1), '0.0%');
  assert.equal(formatDuration(0), '0秒');
  assert.equal(formatDuration(65_000), '1分5秒');
  assert.equal(formatDateTime(0), '--');

  const ts2026 = new Date(2026, 4, 9, 8, 5).getTime();
  assert.equal(formatLastPracticed(ts2026, 2026), '05-09 08:05');
  assert.equal(formatLastPracticed(ts2026, 2027), '2026-05-09');
  assert.equal(formatLastPracticed(null, 2026), '尚未练习');

  assert.equal(classifySessionSource('stealthtype-studio'), 'desktop');
  assert.equal(classifySessionSource('typescript'), 'vscode');

  assert.equal(
    resolvePrescriptionTargetBank({
      title: 't',
      detail: 'd',
      minutes: 5,
      shortcut: 'Alt+T',
      targetBankId: 'pinky-symbols'
    }),
    'pinky-symbols'
  );
  assert.equal(
    resolvePrescriptionTargetBank({
      title: 't',
      detail: 'd',
      minutes: 5,
      shortcut: 'Alt+W'
    }),
    'weak-drill'
  );
  assert.equal(
    resolvePrescriptionTargetBank({
      title: 't',
      detail: 'd',
      minutes: 5,
      shortcut: 'Alt+R'
    }),
    '__auto__'
  );
  assert.equal(
    resolvePrescriptionTargetBank({
      title: '热身归位 · 自动 7 阶段全套强化',
      detail: 'd',
      minutes: 3,
      shortcut: '桌面练习 / Alt+R'
    }),
    '__auto__'
  );

  const emptyDay: DailyPoint = {
    date: '2026-12-24',
    keystrokes: 0,
    durationMs: 0,
    avgCpm: 0,
    avgWpm: 0,
    accuracy: 1
  };
  const ksOnlyDay: DailyPoint = { ...emptyDay, keystrokes: 12 };
  const activeDay: DailyPoint = { ...emptyDay, keystrokes: 30, durationMs: 120, avgCpm: 0, accuracy: 0.9 };
  assert.equal(hasDailyPractice(emptyDay), false);
  assert.equal(isDailyPointActive(emptyDay), false);
  assert.equal(hasDailyPractice(ksOnlyDay), true);
  assert.equal(isDailyPointActive(ksOnlyDay), false);
  assert.equal(isDailyPointActive(activeDay), true);

  const fakeOverview: OverviewStats = {
    todayKeystrokes: 30,
    todayDurationMs: 120,
    totalKeystrokes: 30,
    avgCpm: 0,
    avgWpm: 0,
    accuracy: 0.9,
    avgErrorLag: 0,
    streakDays: 1,
    dailyGoalChars: 1500,
    dailyGoalMinutes: 15,
    activeSession: null,
    prescription: [],
    trendSeries: [emptyDay, activeDay],
    heatmap365: [activeDay]
  };
  assert.equal(hasOverviewRangeActivity(fakeOverview), true);
  assert.equal(hasOverviewRangeActivity(null), false);
});

test('v0.6.0 progression & cloud sync helpers and interactive preview stores behave consistently', () => {
  const cleanSync = sanitizeSyncConfig({
    enabled: true,
    serverUrl: '  http://127.0.0.1:37890///  ',
    token: '  tok_abc  ',
    deviceId: ' dev-1 ',
    deviceName: '  办公机  ',
    autoSyncOnComplete: false,
    autoSyncOnStartup: true
  });
  assert.equal(cleanSync.serverUrl, 'http://127.0.0.1:37890');
  assert.equal(cleanSync.token, 'tok_abc');
  assert.equal(cleanSync.deviceName, '办公机');
  assert.equal(cleanSync.autoSyncOnComplete, false);

  const now = 1_770_000_000_000;
  assert.equal(formatRelativeTime(null, now), '尚未同步');
  assert.equal(formatRelativeTime(now - 10_000, now), '刚刚');
  assert.equal(formatRelativeTime(now - 180_000, now), '3 分钟前');
  assert.equal(formatRelativeTime(now - 7_200_000, now), '2 小时前');

  const syncSt = getPreviewSyncStatus();
  assert.equal(getSyncBadgeSummary(syncSt, false).tone, 'synced');
  assert.equal(getSyncBadgeSummary(syncSt, true).tone, 'syncing');
  assert.equal(getSyncBadgeSummary({ ...syncSt, pendingOutbox: 5 }, false).label, '待同步 5');
  assert.equal(getSyncBadgeSummary({ ...syncSt, state: 'offline', pendingOutbox: 3 }, false).tone, 'offline');
  assert.equal(
    getSyncBadgeSummary({ ...syncSt, config: { ...syncSt.config, enabled: false } }, false).tone,
    'disabled'
  );

  const testRes = testPreviewSyncConnection('http://127.0.0.1:37890', 'tok');
  assert.equal(testRes.ok, true);
  assert.equal(testRes.authenticated, true);
  const updatedSync = updatePreviewSyncConfig({ ...syncSt.config, deviceName: '测试主机' });
  assert.equal(updatedSync.config.deviceName, '测试主机');
  assert.equal(runPreviewSyncNow().ok, true);

  const prog0 = getPreviewProgression();
  const initialUnclaimed = countUnclaimedProgression(prog0);
  assert.ok(initialUnclaimed >= 1);
  const checkinRes = claimPreviewDailyCheckin();
  assert.equal(checkinRes.progression.checkedInToday, true);
  assert.ok(checkinRes.xpAwarded > 0);
  assert.equal(countUnclaimedProgression(checkinRes.progression), initialUnclaimed - 1);

  const claimableQuest = checkinRes.progression.dailyQuests.find((q) => q.completed && !q.claimed);
  assert.ok(claimableQuest);
  const questRes = claimPreviewReward(claimableQuest.claimKey);
  assert.ok(questRes.xpAwarded > 0);
  assert.equal(
    questRes.progression.dailyQuests.find((q) => q.claimKey === claimableQuest.claimKey)?.claimed,
    true
  );

  const afterPurchase = purchasePreviewRewardItem('aurora');
  assert.equal(afterPurchase.rewards.find((r) => r.id === 'aurora')?.unlocked, true);
  const afterEquip = equipPreviewRewardItem('aurora');
  assert.equal(afterEquip.equipped.handMaterial, 'aurora');
});

test('rank titles stay distinct and shortcut badges partition all unclaimed rewards', () => {
  assert.deepEqual(formatRankLabel({ tierName: '钻石行云', division: 'III', title: '钻石行云 III' }), {
    primary: '钻石行云 III',
    subtitle: ''
  });
  assert.deepEqual(formatRankLabel({ tierName: '王者', division: '', title: '键道王者' }), {
    primary: '王者',
    subtitle: '键道王者'
  });
  const p = getPreviewProgression();
  assert.equal(countUnclaimedGrowth(p) + countUnclaimedAchievements(p), p.unclaimedCount);
  assert.equal(p.achievements.length, 108);
  assert.equal(new Set(p.achievements.map((a) => a.id)).size, 108);
  assert.equal(p.achievements[p.achievements.length - 1]?.id, 'ach_rank_challenger');
  assert.equal(p.rewards.length, 188);
  assert.equal(new Set(p.rewards.map(item => item.id)).size, 188);
  for (const [category, count] of Object.entries({
    sound_pack:24, hand_material:14, desk_theme:14, rank_frame:12, consumable:4
  })) assert.equal(p.rewards.filter(r=>r.category===category).length,count);
  assert.equal(p.rewards.filter((r) => r.category === 'key_effect').length, 60);
  assert.equal(p.rewards.filter((r) => r.category === 'keyboard_style').length, 60);
  assert.equal(new Set(p.rewards.filter((r) => r.category === 'keyboard_style').map((r) => r.seriesTag)).size, 5);
  for (const r of p.rewards) {
    assert.ok(['common', 'rare', 'epic', 'legendary'].includes(r.rarity ?? ''));
  }
});

test('key effects require purchase and the selected one survives view reloads', () => {
  assert.equal(normalizeKeyEffect('invalid'), 'none');
  const fxSet = new Set(
    getPreviewProgression()
      .rewards.filter((r) => r.category === 'key_effect')
      .map((r) => r.id)
  );
  assert.equal(fxSet.size, KEY_EFFECT_IDS.length);
  for (const id of KEY_EFFECT_IDS) assert.ok(fxSet.has(id));
  assert.throws(() => equipPreviewRewardItem('spark_firework'));
  const before = getPreviewProgression().coins;
  purchasePreviewRewardItem('spark_firework');
  equipPreviewRewardItem('spark_firework');
  assert.equal(getPreviewProgression().equipped.keyEffect, 'spark_firework');
  assert.equal(purchasePreviewRewardItem('spark_firework').coins, before - 800);
  equipPreviewRewardItem('none');
  // Keyboard styles: 5 families x 12, starters free, paid require purchase
  assert.throws(() => equipPreviewRewardItem('kbd_alu_obsidian_gold'));
  assert.equal(equipPreviewRewardItem('kbd_2d_paper').equipped.keyboardStyle, 'kbd_2d_paper');
  assert.equal(equipPreviewRewardItem('kbd_3d_studio').equipped.keyboardStyle, 'kbd_3d_studio');
});

test('promotion requires all mixed prompts, RP, speed and accuracy, granting rewards once', () => {
  const p = getPreviewProgression();
  assert.deepEqual(p.rankLadder.map(t => t.minRp), [0, 5000, 15000, 35000, 80000, 160000, 300000, 500000]);
  assert.equal(p.rank.division, 'I');
  assert.throws(() => getPreviewRankExam('master'));
  const exam = getPreviewRankExam('diamond');
  assert.equal(new Set(exam.bankIds).size, 6);
  const submission = {
    targetTierId: exam.targetTierId,
    avgCpm: 230,
    accuracy: 0.945,
    keystrokeAccuracy: 0.94,
    linesCompleted: 6,
    durationMs: 80000,
    totalKeystrokes: 340
  };
  for (const change of [{ linesCompleted: 5 }, { avgCpm: 229 }, { accuracy: 0.944 }]) {
    assert.equal(submitPreviewRankExam({ ...submission, ...change }).passed, false);
  }
  const result = submitPreviewRankExam(submission);
  assert.ok(result.promoted);
  assert.equal(result.progression.rank.tierId, 'diamond');
  assert.equal(result.coinsAwarded, 220);
  assert.equal(submitPreviewRankExam(submission).xpAwarded, 0);
});

test('growth reset hint and streak shield bundle work cleanly', () => {
  const now = new Date(2026, 11, 26, 16, 20, 0).getTime();
  const earlierToday = new Date(2026, 11, 26, 13, 59, 34).getTime();
  const yesterday = new Date(2026, 11, 25, 22, 10, 0).getTime();
  assert.equal(formatTodayGrowthResetHint(earlierToday, now), '自 13:59 重置起');
  assert.equal(formatTodayGrowthResetHint(yesterday, now), null);
  assert.equal(formatTodayGrowthResetHint(0, now), null);

  const before = getPreviewProgression();
  const claimable = before.achievements.filter((a) => a.unlocked && !a.claimed);
  for (const a of claimable) {
    if (getPreviewProgression().coins >= 650) break;
    claimPreviewReward(a.claimKey);
  }
  const funded = getPreviewProgression();
  const after = purchasePreviewRewardItem('streak_shield_bundle');
  assert.equal(after.streakShields, funded.streakShields + 3);
  assert.equal(after.coins, funded.coins - 650);
});

test('countUnclaimedAchievementStages only falls back when achievements list is empty', () => {
  const base = getPreviewProgression();
  const allClaimed = {
    ...base,
    unclaimedAchievementStageCount: 5,
    achievements: base.achievements.map((a) => ({
      ...a,
      claimed: true,
      pendingStageCount: 0
    }))
  };
  assert.equal(countUnclaimedAchievementStages(allClaimed), 0);

  const emptyWithCached = {
    ...base,
    unclaimedAchievementStageCount: 4,
    achievements: []
  };
  assert.equal(countUnclaimedAchievementStages(emptyWithCached), 4);
  assert.equal(countUnclaimedAchievementStages({ ...emptyWithCached, unclaimedAchievementStageCount: undefined }), 0);
  assert.equal(countUnclaimedAchievementStages(null), 0);
});

test('preview claiming updates stage counts and avoids double-crediting daily check-in', () => {
  const before = getPreviewProgression();
  const ach = before.achievements.find((a) => a.unlocked && !a.claimed);
  assert.ok(ach);
  const prevPending = Math.max(1, ach.pendingStageCount ?? 1);
  const prevClaimed = ach.claimedStageCount ?? 0;
  const singleRes = claimPreviewReward(ach.claimKey);
  const updatedAch = singleRes.progression.achievements.find((a) => a.id === ach.id);
  assert.ok(updatedAch);
  assert.equal(updatedAch.claimed, true);
  assert.equal(updatedAch.pendingStageCount, 0);
  assert.equal(updatedAch.claimedStageCount, prevClaimed + prevPending);
  assert.equal(
    singleRes.progression.unclaimedAchievementStageCount,
    countUnclaimedAchievementStages(singleRes.progression)
  );
  assert.equal(singleRes.progression.totalXp, before.totalXp + ach.xpReward);
  assert.equal(singleRes.progression.coins, before.coins + ach.coinReward);

  // Use a fresh previewData instance to verify claimPreviewAllRewards('all')
  // does not double-add check-in XP/coins when checkedInToday is false.
  const modPath = require.resolve('../src/previewData');
  delete require.cache[modPath];
  const freshPreview = require('../src/previewData') as typeof import('../src/previewData');
  const fresh0 = freshPreview.getPreviewProgression();
  assert.equal(fresh0.checkedInToday, false);
  const todayItem = fresh0.checkinWeek.find((d) => d.status === 'today');
  const expectedCheckinXp = todayItem?.xpReward ?? 120;
  const expectedCheckinCoins = todayItem?.coinReward ?? 40;
  const expectedQuestXp = [...fresh0.dailyQuests, ...fresh0.weeklyQuests]
    .filter((q) => q.completed && !q.claimed)
    .reduce((s, q) => s + q.xpReward, 0);
  const expectedQuestCoins = [...fresh0.dailyQuests, ...fresh0.weeklyQuests]
    .filter((q) => q.completed && !q.claimed)
    .reduce((s, q) => s + q.coinReward, 0);
  const expectedMsXp = fresh0.milestones
    .filter((m) => m.unlocked && !m.claimed)
    .reduce((s, m) => s + m.xpReward, 0);
  const expectedMsCoins = fresh0.milestones
    .filter((m) => m.unlocked && !m.claimed)
    .reduce((s, m) => s + m.coinReward, 0);
  const expectedAchXp = fresh0.achievements
    .filter((a) => a.unlocked && !a.claimed)
    .reduce((s, a) => s + a.xpReward * Math.max(1, a.pendingStageCount ?? 1), 0);
  const expectedAchCoins = fresh0.achievements
    .filter((a) => a.unlocked && !a.claimed)
    .reduce((s, a) => s + a.coinReward * Math.max(1, a.pendingStageCount ?? 1), 0);

  const totalExpectedXp = expectedCheckinXp + expectedQuestXp + expectedMsXp + expectedAchXp;
  const totalExpectedCoins = expectedCheckinCoins + expectedQuestCoins + expectedMsCoins + expectedAchCoins;

  const bulkRes = freshPreview.claimPreviewAllRewards('all');
  assert.equal(bulkRes.xpAwarded, totalExpectedXp);
  assert.equal(bulkRes.coinsAwarded, totalExpectedCoins);
  assert.equal(bulkRes.progression.totalXp, fresh0.totalXp + totalExpectedXp);
  assert.equal(bulkRes.progression.coins, fresh0.coins + totalExpectedCoins);
  assert.equal(bulkRes.progression.unclaimedCount, 0);
  assert.equal(bulkRes.progression.unclaimedAchievementCount, 0);
  assert.equal(bulkRes.progression.unclaimedAchievementStageCount, 0);

  // Verify the module-level import still works cleanly
  assert.ok(claimPreviewAllRewards('all').xpAwarded >= 0);
});
