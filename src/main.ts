import { MinecraftGame } from './game';

const container = document.getElementById('game-container')!;
const uiRoot = document.getElementById('ui-root')!;

new MinecraftGame(container, uiRoot);
