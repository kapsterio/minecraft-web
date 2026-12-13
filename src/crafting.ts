import { ITEMS } from './blocks';
import { InventorySlot, ItemId, Recipe } from './types';

export const RECIPES: Recipe[] = [
  {
    id: 'oak_planks',
    name: '橡木木板 ×4',
    description: '将原木加工为建筑与合成的基础木板',
    category: 'basic',
    requiresTable: false,
    ingredients: [{ itemId: ItemId.OakLog, count: 1 }],
    output: { itemId: ItemId.OakPlanks, count: 4 },
  },
  {
    id: 'sticks',
    name: '木棍 ×4',
    description: '合成各种工具、剑和火把的必备手柄',
    category: 'basic',
    requiresTable: false,
    ingredients: [{ itemId: ItemId.OakPlanks, count: 2 }],
    output: { itemId: ItemId.Stick, count: 4 },
  },
  {
    id: 'crafting_table',
    name: '工作台 ×1',
    description: '放置在地上或背包中使用，解锁更丰富的配方',
    category: 'basic',
    requiresTable: false,
    ingredients: [{ itemId: ItemId.OakPlanks, count: 4 }],
    output: { itemId: ItemId.CraftingTable, count: 1 },
  },
  {
    id: 'torch',
    name: '火把 ×4',
    description: '照亮夜晚与矿洞',
    category: 'basic',
    requiresTable: false,
    ingredients: [
      { itemId: ItemId.Coal, count: 1 },
      { itemId: ItemId.Stick, count: 1 },
    ],
    output: { itemId: ItemId.Torch, count: 4 },
  },
  {
    id: 'pet_treat_from_wood',
    name: '万能宠物零食 ×3',
    description: '小狗、小猫、小狐狸、小兔子都超爱吃！右键/F 喂食立即领养',
    category: 'pets',
    requiresTable: false,
    ingredients: [{ itemId: ItemId.OakPlanks, count: 2 }],
    output: { itemId: ItemId.PetTreat, count: 3 },
  },
  {
    id: 'pet_treat_from_apple',
    name: '豪华宠物零食 ×4',
    description: '用苹果制作香甜宠物零食',
    category: 'pets',
    requiresTable: false,
    ingredients: [{ itemId: ItemId.Apple, count: 1 }],
    output: { itemId: ItemId.PetTreat, count: 4 },
  },
  {
    id: 'wood_pickaxe',
    name: '木镐 ×1',
    description: '大幅提升挖石头和矿石的速度',
    category: 'tools',
    requiresTable: true,
    ingredients: [
      { itemId: ItemId.OakPlanks, count: 3 },
      { itemId: ItemId.Stick, count: 2 },
    ],
    output: { itemId: ItemId.WoodPickaxe, count: 1 },
  },
  {
    id: 'wood_axe',
    name: '木斧 ×1',
    description: '快速砍伐橡木与木板',
    category: 'tools',
    requiresTable: true,
    ingredients: [
      { itemId: ItemId.OakPlanks, count: 3 },
      { itemId: ItemId.Stick, count: 2 },
    ],
    output: { itemId: ItemId.WoodAxe, count: 1 },
  },
  {
    id: 'wood_sword',
    name: '木剑 ×1',
    description: '夜间陆地防身武器',
    category: 'tools',
    requiresTable: true,
    ingredients: [
      { itemId: ItemId.OakPlanks, count: 2 },
      { itemId: ItemId.Stick, count: 1 },
    ],
    output: { itemId: ItemId.WoodSword, count: 1 },
  },
  {
    id: 'stone_pickaxe',
    name: '石镐 ×1',
    description: '更高效地开采铁矿、金矿和钻石',
    category: 'tools',
    requiresTable: true,
    ingredients: [
      { itemId: ItemId.Cobblestone, count: 3 },
      { itemId: ItemId.Stick, count: 2 },
    ],
    output: { itemId: ItemId.StonePickaxe, count: 1 },
  },
  {
    id: 'stone_sword',
    name: '石剑 ×1',
    description: '强力的陆地防身武器',
    category: 'tools',
    requiresTable: true,
    ingredients: [
      { itemId: ItemId.Cobblestone, count: 2 },
      { itemId: ItemId.Stick, count: 1 },
    ],
    output: { itemId: ItemId.StoneSword, count: 1 },
  },
  {
    id: 'iron_pickaxe',
    name: '铁镐 ×1',
    description: '顶级挖掘效率',
    category: 'tools',
    requiresTable: true,
    ingredients: [
      { itemId: ItemId.IronIngot, count: 3 },
      { itemId: ItemId.Stick, count: 2 },
    ],
    output: { itemId: ItemId.IronPickaxe, count: 1 },
  },
  {
    id: 'furnace',
    name: '熔炉 ×1',
    description: '经典的石制熔炉装饰与建造方块',
    category: 'building',
    requiresTable: true,
    ingredients: [{ itemId: ItemId.Cobblestone, count: 8 }],
    output: { itemId: ItemId.Furnace, count: 1 },
  },
  {
    id: 'glass',
    name: '玻璃 ×4',
    description: '透明的窗户方块，打造海景房必备！',
    category: 'building',
    requiresTable: false,
    ingredients: [{ itemId: ItemId.Sand, count: 2 }],
    output: { itemId: ItemId.Glass, count: 4 },
  },
  {
    id: 'brick',
    name: '红砖块 ×4',
    description: '温馨的红砖建筑材料',
    category: 'building',
    requiresTable: false,
    ingredients: [
      { itemId: ItemId.Dirt, count: 2 },
      { itemId: ItemId.Cobblestone, count: 2 },
    ],
    output: { itemId: ItemId.Brick, count: 4 },
  },
];

export const HOTBAR_SIZE = 9;
export const INVENTORY_SIZE = 27;

export class Inventory {
  public slots: (InventorySlot | null)[] = new Array(INVENTORY_SIZE).fill(null);
  public selectedHotbar = 0;

  constructor() {
    this.giveStarterKit();
  }

  public giveStarterKit() {
    this.slots.fill(null);
    // Friendly starter kit so player can immediately build, explore, and adopt pets!
    this.slots[0] = { itemId: ItemId.WoodPickaxe, count: 1 };
    this.slots[1] = { itemId: ItemId.PetTreat, count: 8 };
    this.slots[2] = { itemId: ItemId.OakPlanks, count: 16 };
    this.slots[3] = { itemId: ItemId.Glass, count: 8 };
    this.slots[4] = { itemId: ItemId.Torch, count: 12 };
    this.slots[5] = { itemId: ItemId.Apple, count: 5 };
    this.slots[6] = { itemId: ItemId.Cobblestone, count: 12 };
    this.slots[7] = { itemId: ItemId.WoolRed, count: 8 };
    this.slots[8] = { itemId: ItemId.Brick, count: 8 };
  }

  public getSelected(): InventorySlot | null {
    return this.slots[this.selectedHotbar];
  }

  public addItem(itemId: ItemId, count = 1): boolean {
    const def = ITEMS[itemId];
    if (!def) return false;
    let remaining = count;

    // First stack into existing slots
    for (let i = 0; i < this.slots.length && remaining > 0; i++) {
      const s = this.slots[i];
      if (s && s.itemId === itemId && s.count < def.maxStack) {
        const take = Math.min(remaining, def.maxStack - s.count);
        s.count += take;
        remaining -= take;
      }
    }

    // Then empty slots
    for (let i = 0; i < this.slots.length && remaining > 0; i++) {
      if (!this.slots[i]) {
        const take = Math.min(remaining, def.maxStack);
        this.slots[i] = { itemId, count: take };
        remaining -= take;
      }
    }

    return remaining === 0;
  }

  public countItem(itemId: ItemId): number {
    let total = 0;
    for (const s of this.slots) {
      if (s && s.itemId === itemId) total += s.count;
    }
    return total;
  }

  public removeItem(itemId: ItemId, count = 1): boolean {
    if (this.countItem(itemId) < count) return false;
    let rem = count;
    for (let i = this.slots.length - 1; i >= 0 && rem > 0; i--) {
      const s = this.slots[i];
      if (s && s.itemId === itemId) {
        const take = Math.min(rem, s.count);
        s.count -= take;
        rem -= take;
        if (s.count <= 0) this.slots[i] = null;
      }
    }
    return true;
  }

  public consumeSelected(count = 1): boolean {
    const s = this.slots[this.selectedHotbar];
    if (!s || s.count < count) return false;
    s.count -= count;
    if (s.count <= 0) this.slots[this.selectedHotbar] = null;
    return true;
  }

  public canCraft(recipe: Recipe, hasCraftingTable: boolean): boolean {
    if (recipe.requiresTable && !hasCraftingTable) return false;
    return recipe.ingredients.every((ing) => this.countItem(ing.itemId) >= ing.count);
  }

  public craft(recipe: Recipe, hasCraftingTable: boolean): boolean {
    if (!this.canCraft(recipe, hasCraftingTable)) return false;
    const backup = this.slots.map((s) => (s ? { ...s } : null));
    for (const ing of recipe.ingredients) {
      this.removeItem(ing.itemId, ing.count);
    }
    if (!this.addItem(recipe.output.itemId, recipe.output.count)) {
      this.slots = backup;
      return false;
    }
    return true;
  }

  public swapSlots(a: number, b: number) {
    if (a < 0 || b < 0 || a >= this.slots.length || b >= this.slots.length) return;
    const tmp = this.slots[a];
    this.slots[a] = this.slots[b];
    this.slots[b] = tmp;
  }

  public serialize(): (InventorySlot | null)[] {
    return this.slots.map((s) => (s ? { ...s } : null));
  }

  public load(data: (InventorySlot | null)[]) {
    if (!Array.isArray(data)) return;
    for (let i = 0; i < this.slots.length; i++) {
      this.slots[i] = data[i] ? { ...data[i]! } : null;
    }
  }
}
