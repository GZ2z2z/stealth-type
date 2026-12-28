export interface AutoCoachStageDef {
  id: string;
  label: string;
  bankPool: string[];
  targetLines: number;
  tip: string;
}

export interface AutoCoachSnapshot {
  date: string;
  stageIndex: number;
  lineInStage: number;
  roundCompleted: boolean;
  cycleCount: number;
}

export interface AutoCoachStageInfo {
  stageIndex: number;
  totalStages: number;
  label: string;
  bankId: string;
  targetLines: number;
  lineInStage: number;
  tip: string;
  roundCompleted: boolean;
}

export interface AutoCoachStepResult {
  stageChanged: boolean;
  dailyRoundCompleted: boolean;
  nextStage: AutoCoachStageInfo;
}

export const AUTO_COACH_STAGES: readonly AutoCoachStageDef[] = [
  {
    id: 'numbers',
    label: '纯数字与回弹',
    bankPool: ['num-pure', 'num-ladder'],
    targetLines: 3,
    tip: '专注顶排数字 0-9 盲打，敲后立刻回 F/J 基准位'
  },
  {
    id: 'pinky',
    label: '纯符号与回弹',
    bankPool: ['sym-pure', 'pinky-symbols'],
    targetLines: 3,
    tip: '专注右小指 [] \\ / \' ; - = 与全键盘 Shift 符号'
  },
  {
    id: 'rshift',
    label: '右 Shift',
    bankPool: ['right-shift'],
    targetLines: 3,
    tip: '左手字母与 !@#$% 一律用右小指压 Shift'
  },
  {
    id: 'lshift',
    label: '左 Shift',
    bankPool: ['left-shift'],
    targetLines: 3,
    tip: '右手字母与 ^&*()_+{}|:"<>? 一律用左小指压 Shift'
  },
  {
    id: 'weak',
    label: '强化弱项',
    bankPool: ['weak-drill'],
    targetLines: 4,
    tip: '自动聚集你错率最高的词、单键与二连键'
  },
  {
    id: 'english',
    label: '英文与代码',
    bankPool: ['en-words', 'en-tech'],
    targetLines: 3,
    tip: '放稳节奏，保持 96%+ 准度流畅输入英文与代码'
  },
  {
    id: 'chinese',
    label: '中文与混打',
    bankPool: ['zh-common', 'zh-words', 'mixed-all'],
    targetLines: 4,
    tip: '中英数标点综合实战，巩固全键盘肌肉记忆'
  }
];

const LOOP_POOL: readonly AutoCoachStageDef[] = [
  { id: 'loop-weak', label: '强化弱项', bankPool: ['weak-drill'], targetLines: 3, tip: '动态弱项强化' },
  { id: 'loop-num', label: '纯数字与回弹', bankPool: ['num-pure', 'num-ladder', 'numbers-symbols'], targetLines: 2, tip: '纯数字与混合数字巩固' },
  { id: 'loop-sym', label: '纯符号与回弹', bankPool: ['sym-pure', 'pinky-symbols', 'punct-zh-en'], targetLines: 2, tip: '纯符号盲打巩固' },
  { id: 'loop-rshift', label: '右 Shift', bankPool: ['right-shift'], targetLines: 2, tip: '右 Shift 巩固' },
  { id: 'loop-lshift', label: '左 Shift', bankPool: ['left-shift'], targetLines: 2, tip: '左 Shift 巩固' },
  { id: 'loop-en', label: '英文实战', bankPool: ['en-tech', 'en-common'], targetLines: 2, tip: '英文实战' },
  { id: 'loop-zh', label: '中文混打', bankPool: ['mixed-all', 'zh-common', 'zh-literature'], targetLines: 3, tip: '中英混打实战' }
];

export function getTodayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function getDateSeed(dateKey: string): number {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (m) {
    const year = Number(m[1]);
    const month = Number(m[2]);
    const day = Number(m[3]);
    const ordinal = Math.floor(Date.UTC(year, month - 1, day) / 86_400_000);
    if (Number.isFinite(ordinal)) {
      return Math.abs(ordinal);
    }
  }
  let hash = 0;
  for (let i = 0; i < dateKey.length; i++) {
    hash = ((hash * 31) + dateKey.charCodeAt(i)) >>> 0;
  }
  return hash;
}

export class AutoCoach {
  private date: string;
  private stageIndex = 0;
  private lineInStage = 0;
  private roundCompleted = false;
  private cycleCount = 0;

  constructor(today: string = getTodayKey()) {
    this.date = today;
  }

  public static fromSnapshot(snapshot: AutoCoachSnapshot | undefined, today: string = getTodayKey()): AutoCoach {
    const coach = new AutoCoach(today);
    if (snapshot && typeof snapshot === 'object' && snapshot.date === today) {
      const roundCompleted = Boolean(snapshot.roundCompleted);
      const list = roundCompleted ? LOOP_POOL : AUTO_COACH_STAGES;
      const rawStage = typeof snapshot.stageIndex === 'number' && Number.isFinite(snapshot.stageIndex)
        ? Math.trunc(snapshot.stageIndex)
        : 0;
      const stageIndex = Math.max(0, Math.min(list.length - 1, rawStage));
      const def = list[stageIndex];
      const rawLine = typeof snapshot.lineInStage === 'number' && Number.isFinite(snapshot.lineInStage)
        ? Math.trunc(snapshot.lineInStage)
        : 0;
      const lineInStage = Math.max(0, Math.min(Math.max(0, def.targetLines - 1), rawLine));
      const rawCycle = typeof snapshot.cycleCount === 'number' && Number.isFinite(snapshot.cycleCount)
        ? Math.trunc(snapshot.cycleCount)
        : 0;

      coach.roundCompleted = roundCompleted;
      coach.stageIndex = stageIndex;
      coach.lineInStage = lineInStage;
      coach.cycleCount = Math.max(0, rawCycle);
    }
    return coach;
  }

  public ensureDate(today: string = getTodayKey()): boolean {
    if (this.date !== today) {
      this.resetToday(today);
      return true;
    }
    return false;
  }

  public getSnapshot(): AutoCoachSnapshot {
    return {
      date: this.date,
      stageIndex: this.stageIndex,
      lineInStage: this.lineInStage,
      roundCompleted: this.roundCompleted,
      cycleCount: this.cycleCount
    };
  }

  public resetToday(today: string = getTodayKey()): void {
    this.date = today;
    this.stageIndex = 0;
    this.lineInStage = 0;
    this.roundCompleted = false;
    this.cycleCount = 0;
  }

  public getCurrentStage(): AutoCoachStageInfo {
    const list = this.roundCompleted ? LOOP_POOL : AUTO_COACH_STAGES;
    const idx = ((this.stageIndex % list.length) + list.length) % list.length;
    const def = list[idx];
    const seed = getDateSeed(this.date);
    const bankId = def.bankPool[(seed + this.cycleCount) % def.bankPool.length];
    return {
      stageIndex: idx,
      totalStages: list.length,
      label: def.label,
      bankId,
      targetLines: def.targetLines,
      lineInStage: this.lineInStage,
      tip: def.tip,
      roundCompleted: this.roundCompleted
    };
  }

  public recordLineComplete(today: string = getTodayKey()): AutoCoachStepResult {
    const dateReset = this.ensureDate(today);
    if (dateReset) {
      return {
        stageChanged: true,
        dailyRoundCompleted: false,
        nextStage: this.getCurrentStage()
      };
    }
    const list = this.roundCompleted ? LOOP_POOL : AUTO_COACH_STAGES;
    const idx = ((this.stageIndex % list.length) + list.length) % list.length;
    const def = list[idx];

    this.lineInStage++;
    if (this.lineInStage < def.targetLines) {
      return {
        stageChanged: false,
        dailyRoundCompleted: false,
        nextStage: this.getCurrentStage()
      };
    }

    return this.advanceStage(today);
  }

  public advanceStage(today: string = getTodayKey()): AutoCoachStepResult {
    this.ensureDate(today);
    this.lineInStage = 0;
    let dailyRoundCompleted = false;
    if (!this.roundCompleted) {
      if (this.stageIndex + 1 >= AUTO_COACH_STAGES.length) {
        this.roundCompleted = true;
        this.stageIndex = 0;
        this.cycleCount++;
        dailyRoundCompleted = true;
      } else {
        this.stageIndex++;
      }
    } else {
      this.stageIndex = (this.stageIndex + 1) % LOOP_POOL.length;
      if (this.stageIndex === 0) {
        this.cycleCount++;
      }
    }

    return {
      stageChanged: true,
      dailyRoundCompleted,
      nextStage: this.getCurrentStage()
    };
  }

  public getStatusLabel(): string {
    const st = this.getCurrentStage();
    if (st.roundCompleted) {
      return `自动循环 · ${st.label} ${st.lineInStage + 1}/${st.targetLines}`;
    }
    return `自动 ${st.stageIndex + 1}/${st.totalStages} · ${st.label} ${st.lineInStage + 1}/${st.targetLines}`;
  }
}
