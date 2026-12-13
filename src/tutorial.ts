import { sound } from './audio';
import { TutorialStep } from './types';

export class TutorialManager {
  public steps: TutorialStep[] = [
    {
      id: 'move',
      title: '1. 探索与移动',
      description: '使用 W A S D 移动，空格键跳跃，移动鼠标或触控板环顾四周。',
      hint: '走几步试试看！',
      completed: false,
    },
    {
      id: 'mine',
      title: '2. 采集方块',
      description: '对准树木、草地或石头，按住鼠标左键采集方块。',
      hint: '按住左键破坏任意 1 个方块',
      completed: false,
    },
    {
      id: 'place',
      title: '3. 建造放置方块',
      description: '按数字键 3~9 选中建筑方块，点击右键（Mac 触控板推荐直接按 F 键！）放置方块。',
      hint: '右键或按 F 放置 1 个方块',
      completed: false,
    },
    {
      id: 'craft',
      title: '4. 打开背包与合成',
      description: '按 E 键打开背包与合成台，尝试合成木板、工具或万能宠物零食。',
      hint: '按 E 打开合成界面并合成 1 次',
      completed: false,
    },
    {
      id: 'adopt',
      title: '5. 领养你的第一只小宠物',
      description: '按数字键 2 拿起「万能宠物零食」，走近周围的小狗/小猫/小狐狸/小兔子，按右键或 F 键领养它！',
      hint: '领养后按 P 键可给宠物改名、召唤或切换坐下/跟随',
      completed: false,
    },
    {
      id: 'ocean',
      title: '6. 探索无怪物的安全海洋',
      description: '往东边沙滩走，跳进清澈的大海里游泳！海洋中完全没有怪物，只有热带鱼、海龟、海豚和珊瑚。',
      hint: '进入海水畅游（按空格上浮）',
      completed: false,
    },
  ];

  public collapsed = false;
  public onStepCompleted?: (step: TutorialStep) => void;

  public complete(id: string) {
    const step = this.steps.find((s) => s.id === id);
    if (!step || step.completed) return;
    step.completed = true;
    sound.playTutorialComplete();
    this.onStepCompleted?.(step);
  }

  public getCurrentStep(): TutorialStep | null {
    return this.steps.find((s) => !s.completed) ?? null;
  }

  public getProgress(): { done: number; total: number } {
    const done = this.steps.filter((s) => s.completed).length;
    return { done, total: this.steps.length };
  }

  public serialize(): string[] {
    return this.steps.filter((s) => s.completed).map((s) => s.id);
  }

  public load(completedIds: string[]) {
    if (!Array.isArray(completedIds)) return;
    const set = new Set(completedIds);
    for (const s of this.steps) {
      s.completed = set.has(s.id);
    }
  }
}
