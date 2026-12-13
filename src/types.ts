export enum BlockType {
  Air = 0,
  Grass = 1,
  Dirt = 2,
  Stone = 3,
  Cobblestone = 4,
  OakLog = 5,
  OakPlanks = 6,
  OakLeaves = 7,
  Sand = 8,
  Water = 9,
  Glass = 10,
  CoalOre = 11,
  IronOre = 12,
  GoldOre = 13,
  DiamondOre = 14,
  CraftingTable = 15,
  Furnace = 16,
  Brick = 17,
  Snow = 18,
  Bedrock = 19,
  CoralPink = 20,
  CoralBlue = 21,
  Seagrass = 22,
  Torch = 23,
  WoolWhite = 24,
  WoolRed = 25,
  FlowerRed = 26,
  FlowerYellow = 27,
  Sandstone = 28,
}

export enum ItemId {
  // Block items share IDs 1..99 with BlockType
  Grass = 1,
  Dirt = 2,
  Stone = 3,
  Cobblestone = 4,
  OakLog = 5,
  OakPlanks = 6,
  OakLeaves = 7,
  Sand = 8,
  Water = 9,
  Glass = 10,
  CoalOre = 11,
  IronOre = 12,
  GoldOre = 13,
  DiamondOre = 14,
  CraftingTable = 15,
  Furnace = 16,
  Brick = 17,
  Snow = 18,
  Bedrock = 19,
  CoralPink = 20,
  CoralBlue = 21,
  Seagrass = 22,
  Torch = 23,
  WoolWhite = 24,
  WoolRed = 25,
  FlowerRed = 26,
  FlowerYellow = 27,
  Sandstone = 28,

  // Non-block items 100+
  Stick = 100,
  Coal = 101,
  IronIngot = 102,
  Diamond = 103,
  WoodPickaxe = 104,
  StonePickaxe = 105,
  IronPickaxe = 106,
  WoodSword = 107,
  StoneSword = 108,
  WoodAxe = 109,
  Apple = 110,
  PetTreat = 111,
  Bone = 112,
  Fish = 113,
  Carrot = 114,
}

export type GameMode = 'survival' | 'creative';

export interface InventorySlot {
  itemId: ItemId;
  count: number;
}

export interface Recipe {
  id: string;
  name: string;
  description: string;
  category: 'basic' | 'tools' | 'building' | 'pets';
  requiresTable: boolean;
  ingredients: { itemId: ItemId; count: number }[];
  output: { itemId: ItemId; count: number };
}

export type PetSpecies = 'dog' | 'cat' | 'fox' | 'rabbit';

export type BiomeType = 'ocean' | 'beach' | 'plains' | 'forest' | 'desert' | 'snow';

export interface PetSummary {
  id: string;
  species: PetSpecies;
  name: string;
  sitting: boolean;
  hearts: number;
  collarColor: string;
  x: number;
  y: number;
  z: number;
}

export interface TutorialStep {
  id: string;
  title: string;
  description: string;
  hint: string;
  completed: boolean;
}

export interface RemotePlayerData {
  id: string;
  name: string;
  color: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  mode: GameMode;
  heldItemId: ItemId | null;
  inWater: boolean;
  isFlying: boolean;
}

export interface SharedPetData {
  id: string;
  species: PetSpecies;
  name: string;
  ownerId: string;
  ownerName: string;
  collarColor: string;
  sitting: boolean;
  hearts: number;
  x: number;
  y: number;
  z: number;
  yaw: number;
}

export interface ChatMessage {
  playerId: string;
  name: string;
  color: string;
  text: string;
  ts: number;
}

export interface WorldSummary {
  id: string;
  name: string;
  seed: number;
  playerCount: number;
  players: { id: string; name: string; color: string; mode: GameMode }[];
  modifiedBlockCount: number;
  createdAt: number;
  updatedAt: number;
}

export interface ServerInfo {
  online: boolean;
  port: number;
  lanUrls: string[];
  playerCount: number;
  defaultWorldId: string;
  worlds: WorldSummary[];
}
