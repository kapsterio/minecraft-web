import { BlockType, ItemId } from './types';

export interface BlockDef {
  id: BlockType;
  name: string;
  hardness: number; // seconds to break by hand; -1 = unbreakable
  transparent?: boolean;
  liquid?: boolean;
  nonSolid?: boolean; // flowers, seagrass, torch
  drops?: ItemId;
  toolPreference?: 'pickaxe' | 'axe' | 'shovel';
  textures: {
    top: string;
    bottom: string;
    side: string;
  };
  iconColor: string;
}

export interface ItemDef {
  id: ItemId;
  name: string;
  icon: string; // emoji or symbol for non-blocks, or block preview
  color: string;
  isBlock: boolean;
  blockType?: BlockType;
  maxStack: number;
  toolType?: 'pickaxe' | 'axe' | 'sword';
  miningSpeed?: number;
  damage?: number;
  foodValue?: number;
  isPetFood?: boolean;
  favoriteOf?: ('dog' | 'cat' | 'fox' | 'rabbit')[];
  description?: string;
}

export const BLOCKS: Record<BlockType, BlockDef> = {
  [BlockType.Air]: {
    id: BlockType.Air,
    name: '空气',
    hardness: 0,
    transparent: true,
    nonSolid: true,
    textures: { top: 'air', bottom: 'air', side: 'air' },
    iconColor: 'transparent',
  },
  [BlockType.Grass]: {
    id: BlockType.Grass,
    name: '草方块',
    hardness: 0.6,
    drops: ItemId.Dirt,
    toolPreference: 'shovel',
    textures: { top: 'grass_top', bottom: 'dirt', side: 'grass_side' },
    iconColor: '#5da63e',
  },
  [BlockType.Dirt]: {
    id: BlockType.Dirt,
    name: '泥土',
    hardness: 0.5,
    drops: ItemId.Dirt,
    toolPreference: 'shovel',
    textures: { top: 'dirt', bottom: 'dirt', side: 'dirt' },
    iconColor: '#8b5e3c',
  },
  [BlockType.Stone]: {
    id: BlockType.Stone,
    name: '石头',
    hardness: 1.8,
    drops: ItemId.Cobblestone,
    toolPreference: 'pickaxe',
    textures: { top: 'stone', bottom: 'stone', side: 'stone' },
    iconColor: '#7f7f7f',
  },
  [BlockType.Cobblestone]: {
    id: BlockType.Cobblestone,
    name: '圆石',
    hardness: 1.8,
    drops: ItemId.Cobblestone,
    toolPreference: 'pickaxe',
    textures: { top: 'cobble', bottom: 'cobble', side: 'cobble' },
    iconColor: '#6d6d6d',
  },
  [BlockType.OakLog]: {
    id: BlockType.OakLog,
    name: '橡木原木',
    hardness: 1.2,
    drops: ItemId.OakLog,
    toolPreference: 'axe',
    textures: { top: 'log_top', bottom: 'log_top', side: 'log_side' },
    iconColor: '#6e4e2e',
  },
  [BlockType.OakPlanks]: {
    id: BlockType.OakPlanks,
    name: '橡木木板',
    hardness: 1.0,
    drops: ItemId.OakPlanks,
    toolPreference: 'axe',
    textures: { top: 'planks', bottom: 'planks', side: 'planks' },
    iconColor: '#b98e54',
  },
  [BlockType.OakLeaves]: {
    id: BlockType.OakLeaves,
    name: '橡树树叶',
    hardness: 0.25,
    transparent: true,
    drops: ItemId.Apple,
    textures: { top: 'leaves', bottom: 'leaves', side: 'leaves' },
    iconColor: '#3a7d2c',
  },
  [BlockType.Sand]: {
    id: BlockType.Sand,
    name: '沙子',
    hardness: 0.5,
    drops: ItemId.Sand,
    toolPreference: 'shovel',
    textures: { top: 'sand', bottom: 'sand', side: 'sand' },
    iconColor: '#dfd39b',
  },
  [BlockType.Water]: {
    id: BlockType.Water,
    name: '海水',
    hardness: -1,
    transparent: true,
    liquid: true,
    nonSolid: true,
    textures: { top: 'water', bottom: 'water', side: 'water' },
    iconColor: '#2d8bd8',
  },
  [BlockType.Glass]: {
    id: BlockType.Glass,
    name: '玻璃',
    hardness: 0.4,
    transparent: true,
    drops: ItemId.Glass,
    textures: { top: 'glass', bottom: 'glass', side: 'glass' },
    iconColor: '#bfe9ff',
  },
  [BlockType.CoalOre]: {
    id: BlockType.CoalOre,
    name: '煤矿石',
    hardness: 2.2,
    drops: ItemId.Coal,
    toolPreference: 'pickaxe',
    textures: { top: 'coal_ore', bottom: 'coal_ore', side: 'coal_ore' },
    iconColor: '#444444',
  },
  [BlockType.IronOre]: {
    id: BlockType.IronOre,
    name: '铁矿石',
    hardness: 2.6,
    drops: ItemId.IronIngot,
    toolPreference: 'pickaxe',
    textures: { top: 'iron_ore', bottom: 'iron_ore', side: 'iron_ore' },
    iconColor: '#b59a84',
  },
  [BlockType.GoldOre]: {
    id: BlockType.GoldOre,
    name: '金矿石',
    hardness: 2.8,
    drops: ItemId.GoldOre,
    toolPreference: 'pickaxe',
    textures: { top: 'gold_ore', bottom: 'gold_ore', side: 'gold_ore' },
    iconColor: '#e6c229',
  },
  [BlockType.DiamondOre]: {
    id: BlockType.DiamondOre,
    name: '钻石矿石',
    hardness: 3.4,
    drops: ItemId.Diamond,
    toolPreference: 'pickaxe',
    textures: { top: 'diamond_ore', bottom: 'diamond_ore', side: 'diamond_ore' },
    iconColor: '#4de3e3',
  },
  [BlockType.CraftingTable]: {
    id: BlockType.CraftingTable,
    name: '工作台',
    hardness: 1.2,
    drops: ItemId.CraftingTable,
    toolPreference: 'axe',
    textures: { top: 'craft_top', bottom: 'planks', side: 'craft_side' },
    iconColor: '#9c6631',
  },
  [BlockType.Furnace]: {
    id: BlockType.Furnace,
    name: '熔炉',
    hardness: 2.0,
    drops: ItemId.Furnace,
    toolPreference: 'pickaxe',
    textures: { top: 'stone', bottom: 'stone', side: 'furnace_side' },
    iconColor: '#636363',
  },
  [BlockType.Brick]: {
    id: BlockType.Brick,
    name: '红砖块',
    hardness: 1.8,
    drops: ItemId.Brick,
    toolPreference: 'pickaxe',
    textures: { top: 'brick', bottom: 'brick', side: 'brick' },
    iconColor: '#a64d3b',
  },
  [BlockType.Snow]: {
    id: BlockType.Snow,
    name: '雪块',
    hardness: 0.4,
    drops: ItemId.Snow,
    toolPreference: 'shovel',
    textures: { top: 'snow', bottom: 'snow', side: 'snow' },
    iconColor: '#edf6ff',
  },
  [BlockType.Bedrock]: {
    id: BlockType.Bedrock,
    name: '基岩',
    hardness: -1,
    textures: { top: 'bedrock', bottom: 'bedrock', side: 'bedrock' },
    iconColor: '#262626',
  },
  [BlockType.CoralPink]: {
    id: BlockType.CoralPink,
    name: '粉红珊瑚',
    hardness: 0.3,
    drops: ItemId.CoralPink,
    textures: { top: 'coral_pink', bottom: 'coral_pink', side: 'coral_pink' },
    iconColor: '#f26ea9',
  },
  [BlockType.CoralBlue]: {
    id: BlockType.CoralBlue,
    name: '海蓝珊瑚',
    hardness: 0.3,
    drops: ItemId.CoralBlue,
    textures: { top: 'coral_blue', bottom: 'coral_blue', side: 'coral_blue' },
    iconColor: '#48a9f8',
  },
  [BlockType.Seagrass]: {
    id: BlockType.Seagrass,
    name: '海草',
    hardness: 0.15,
    transparent: true,
    nonSolid: true,
    drops: ItemId.Seagrass,
    textures: { top: 'seagrass', bottom: 'seagrass', side: 'seagrass' },
    iconColor: '#2ea86b',
  },
  [BlockType.Torch]: {
    id: BlockType.Torch,
    name: '火把',
    hardness: 0.1,
    transparent: true,
    nonSolid: true,
    drops: ItemId.Torch,
    textures: { top: 'torch', bottom: 'torch', side: 'torch' },
    iconColor: '#ffbe3d',
  },
  [BlockType.WoolWhite]: {
    id: BlockType.WoolWhite,
    name: '白色羊毛',
    hardness: 0.5,
    drops: ItemId.WoolWhite,
    textures: { top: 'wool_white', bottom: 'wool_white', side: 'wool_white' },
    iconColor: '#f2f2f2',
  },
  [BlockType.WoolRed]: {
    id: BlockType.WoolRed,
    name: '红色羊毛',
    hardness: 0.5,
    drops: ItemId.WoolRed,
    textures: { top: 'wool_red', bottom: 'wool_red', side: 'wool_red' },
    iconColor: '#c93838',
  },
  [BlockType.FlowerRed]: {
    id: BlockType.FlowerRed,
    name: '虞美人',
    hardness: 0.1,
    transparent: true,
    nonSolid: true,
    drops: ItemId.FlowerRed,
    textures: { top: 'flower_red', bottom: 'flower_red', side: 'flower_red' },
    iconColor: '#e83b3b',
  },
  [BlockType.FlowerYellow]: {
    id: BlockType.FlowerYellow,
    name: '蒲公英',
    hardness: 0.1,
    transparent: true,
    nonSolid: true,
    drops: ItemId.FlowerYellow,
    textures: { top: 'flower_yellow', bottom: 'flower_yellow', side: 'flower_yellow' },
    iconColor: '#f7d93b',
  },
  [BlockType.Sandstone]: {
    id: BlockType.Sandstone,
    name: '砂岩',
    hardness: 1.2,
    drops: ItemId.Sandstone,
    toolPreference: 'pickaxe',
    textures: { top: 'sand', bottom: 'sandstone', side: 'sandstone' },
    iconColor: '#d9c88b',
  },
};

export const ITEMS: Record<ItemId, ItemDef> = {} as Record<ItemId, ItemDef>;

// Register block items
for (const key of Object.keys(BLOCKS)) {
  const bt = Number(key) as BlockType;
  if (bt === BlockType.Air) continue;
  const b = BLOCKS[bt];
  ITEMS[bt as unknown as ItemId] = {
    id: bt as unknown as ItemId,
    name: b.name,
    icon: '',
    color: b.iconColor,
    isBlock: true,
    blockType: bt,
    maxStack: 64,
  };
}

// Register non-block items
const extraItems: ItemDef[] = [
  { id: ItemId.Stick, name: '木棍', icon: '🪵', color: '#8d6239', isBlock: false, maxStack: 64, description: '合成工具和火把的基础材料' },
  { id: ItemId.Coal, name: '煤炭', icon: '🪨', color: '#2e2e2e', isBlock: false, maxStack: 64, description: '用于制作火把和燃料' },
  { id: ItemId.IronIngot, name: '铁锭', icon: '🪙', color: '#d8d8d8', isBlock: false, maxStack: 64, description: '坚固的金属材料' },
  { id: ItemId.Diamond, name: '钻石', icon: '💎', color: '#4de3e3', isBlock: false, maxStack: 64, description: '稀有的闪亮宝石' },
  { id: ItemId.WoodPickaxe, name: '木镐', icon: '⛏️', color: '#b98e54', isBlock: false, maxStack: 1, toolType: 'pickaxe', miningSpeed: 2.2, damage: 2, description: '加快开采石头和矿石' },
  { id: ItemId.StonePickaxe, name: '石镐', icon: '⛏️', color: '#8c8c8c', isBlock: false, maxStack: 1, toolType: 'pickaxe', miningSpeed: 3.5, damage: 3, description: '高效地开采各类矿石' },
  { id: ItemId.IronPickaxe, name: '铁镐', icon: '⛏️', color: '#e2e6eb', isBlock: false, maxStack: 1, toolType: 'pickaxe', miningSpeed: 5.0, damage: 4, description: '极速开采一切矿石' },
  { id: ItemId.WoodAxe, name: '木斧', icon: '🪓', color: '#b98e54', isBlock: false, maxStack: 1, toolType: 'axe', miningSpeed: 2.8, damage: 3, description: '快速砍伐原木和木板' },
  { id: ItemId.WoodSword, name: '木剑', icon: '🗡️', color: '#b98e54', isBlock: false, maxStack: 1, toolType: 'sword', miningSpeed: 1.2, damage: 5, description: '防身用的基础武器' },
  { id: ItemId.StoneSword, name: '石剑', icon: '🗡️', color: '#999999', isBlock: false, maxStack: 1, toolType: 'sword', miningSpeed: 1.2, damage: 7, description: '强力近战武器' },
  { id: ItemId.Apple, name: '苹果', icon: '🍎', color: '#e33b3b', isBlock: false, maxStack: 64, foodValue: 4, isPetFood: true, favoriteOf: ['fox', 'rabbit'], description: '右键/F食用恢复饱食度，也可喂给小狐狸和小兔子' },
  { id: ItemId.PetTreat, name: '万能宠物零食', icon: '🦴', color: '#ffae42', isBlock: false, maxStack: 64, isPetFood: true, favoriteOf: ['dog', 'cat', 'fox', 'rabbit'], description: '对着小狗/小猫/小狐狸/小兔子按右键或 F 即可立即领养！' },
  { id: ItemId.Bone, name: '骨头', icon: '🦴', color: '#f0ece1', isBlock: false, maxStack: 64, isPetFood: true, favoriteOf: ['dog'], description: '小狗的最爱，用于领养小狗' },
  { id: ItemId.Fish, name: '小鱼干', icon: '🐟', color: '#58b4e8', isBlock: false, maxStack: 64, foodValue: 3, isPetFood: true, favoriteOf: ['cat'], description: '小猫的最爱，用于领养小猫' },
  { id: ItemId.Carrot, name: '胡萝卜', icon: '🥕', color: '#f27f24', isBlock: false, maxStack: 64, foodValue: 3, isPetFood: true, favoriteOf: ['rabbit', 'fox'], description: '小兔子的最爱，也可食用' },
];

for (const item of extraItems) {
  ITEMS[item.id] = item;
}
