import { MultiplayerController } from './net/multiplayer.js';

export { placePracticeTarget } from './engine/practice.js';
export { TrainingGround } from './ui/practice.js';
export { downloadBattlePoster } from './platform/poster.js';

export function createRoom(app, version) {
  return new MultiplayerController({
    world: app.world,
    bindDom: false,
    onSound: (t, a) => app.playSound(t, a),
    onVibrate: (p) => app.vibrate(p),
    onStopBGM: () => app.sound.stopBGM(0.15),
    onStartBGM: () => app.sound.startBGM(),
    onKillFeed: (entry) => app.hud.pushKillFeed?.(entry, app.world.getLocalMech()?.team),
    onResetInputs: () => app.input.resetInputs(),
    onSetAI: (v, silent) => app.setAI(v, silent),
    onSelectHero: (idx, persist) => app.selectHero(idx, persist),
    onSelectCoreMod: idx => app.selectCoreMod(idx, false),
    getCoreMod: () => app.soloCoreMod,
    onSyncPauseUI: () => app.syncPauseUI(),
    onSyncSkillUI: () => app.hud.syncSkillPads(app.world),
    onSyncLeaderboardUI: () => app.hud.syncLeaderboard(app.world),
    onSyncHudUI: () =>
      app.hud.syncHUD(app.world, {
        multiplayerActive: Boolean(app.multiplayer?.active),
        bestKills: app.bestKills,
        fps: app.fps,
      }),
    onTopBarClearance: () => app.updateTopBarClearance(),
    onSetSoloSkinFallback: () => app.selectHero(app.soloHeroIdx, false),
    onReturnToMenuOverlay: () => app.returnToMenu(true),
    onMatchComplete: (m) => app._recordMultiplayerCareer(m),
    onExportPoster: (m) => app._exportMultiplayerPoster(m),
    getSoloHeroIdx: () => app.soloHeroIdx,
    getSoloTeam: () => app.soloTeam,
    getSoloCoreMod: () => app.soloCoreMod,
    isAIEnabled: () => app.world.aiEnabled,
    getAppVersion: () => version,
  });
}
