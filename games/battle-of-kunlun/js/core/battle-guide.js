import { ARENA_FOUNTAINS, currentBasicAttack, ARENA_PORTALS, ARENA_NEUTRAL_CAMPS, FANG_DROP_SECONDS, FANG_LAND_SECONDS, FANG_REACH, FANG_TAKE_RADIUS, LANES, laneName } from './constants.js';
import { closestLane, lanePoint, laneProjection } from './lanes.js';
import { hiddenFrom, structureSight } from './team-sight.js';
import { canTradeOutside, hasSiegeWave, siegeBonus, siegeHint, towerCover } from './siege.js';
import { lineBlockedByWalls } from './math.js';
import { isMechIntangible } from './skill-targeting.js';

export const STAR_HITS = 4;

// Range is measured at the feet. Traversing the circle never spends it.
export function portalAt(world, unit) {
  if (!unit || unit.dead || world?.portals?.length !== 2) return null;
  for (const site of world.portals) {
    const dx = unit.x - site.x, dy = unit.y - site.y;
    if (dx * dx + dy * dy <= (site.r ?? ARENA_PORTALS[0].r) ** 2) return site;
  }
  return null;
}

export function canTravel(unit, entry) {
  return Boolean(entry && entry.cd <= 0 && !unit.dead && unit.hp > 0 &&
    !(unit.dashTimer > 0 || unit.ghostTimer > 0 || unit.pulsePushTime > 0 || unit.landing));
}

const campTraits = {
  blue_buff: '回气', red_buff: '疾行', flood_ape: '拍水', earth_boar: '拱土', heluo: '扑浪', tyrant: '强攻', overlord: '夺牙',
};
export const CAMP_LABELS = Object.freeze(Object.fromEntries(
  ARENA_NEUTRAL_CAMPS.map(c => [c.kind, c.name + ' · ' + campTraits[c.kind]])
));

export function isAssisted(world, pilot) {
  return Boolean(pilot && world.soloAssist && !world.duelMode && !world.aiEnabled && pilot.id === world.localMechId);
}

export function hasBlessing(world, pilot) {
  return Boolean(pilot && world.soloBlessing && !world.duelMode && !world.practice &&
    !world.aiEnabled && pilot.id === world.localMechId);
}

// The same threshold drives emergency recovery and the retreat affordance.
export const RECOVERY_FRACTION = .46;

function underPressure(world, unit) {
  if (!(unit.hp > 0 && unit.combatDelay > 0)) return false;
  const reserve = unit.maxHp * RECOVERY_FRACTION;
  if (unit.hp < reserve) return true;
  // A single beat to pull back before the next hit. Only a solo
  // pilot's own losses count. Never read an unseen cast or fire a heal.
  if (unit.hp >= unit.maxHp * .6 || !isAssisted(world, unit)) return false;
  const hits = unit.dmgRec?.hits;
  for (let i = (hits?.length || 0) - 1; i >= 0; i--) {
    if (world.simTime - hits[i].at > 1.5) break;
    if (unit.hp - hits[i].amount < reserve) return true;
  }
  return false;
}

// Release the march only for a deliberate pull towards the spring. Brief
// sidesteps, offensive movement and health alone never steer the player.
export function backingHome(world, unit) {
  if (!(unit.moveThrottle > .25) || !underPressure(world, unit)) return false;
  const home = ARENA_FOUNTAINS[unit.team];
  const dx = home.x - unit.x, dy = home.y - unit.y;
  return dx * Math.cos(unit.targetAngle) + dy * Math.sin(unit.targetAngle) > .65 * Math.hypot(dx, dy);
}

export function pilotTimeScale(world, dt = 0, reduced = false) {
  const pilot = world.getLocalMech();
  const rate = hasBlessing(world, pilot) && pilot.slowUntil > world.simTime ? .55 : 1;
  // Apply only the unspent portion of the impact. Even at 20 fps a
  // 24 ms contact leaves the next 26 ms available for normal movement.
  if (reduced || world.duelMode || !(dt > 0 && world._hitStopTimer > 0)) return rate;
  return rate - (rate - .25) * Math.min(1, world._hitStopTimer / dt);
}

// Bots yield an active hunt. After a boss fight a nearby player gets
// first refusal only if no opponent is close enough to contest the fang.
export function leaveCampToAlly(camp, unit, heroes = [], world) {
  if (unit.kind !== 'bot') return false;
  if (camp.alive) return !camp.isBoss && camp.hunterTeam === unit.team && camp.combatDelay > 0;
  if (camp.kind !== 'overlord' || !(camp.dropTime > FANG_DROP_SECONDS - 3)) return false;
  let companion = false;
  for (const m of heroes) {
    if (m.dead || Math.hypot(m.x - camp.x, m.y - camp.y) > 310) continue;
    if (m.team !== unit.team) {
      if (world && hiddenFrom(world, m, unit.team)) continue;
      return false;
    }
    if (m.kind !== 'bot' && !m.aiAuto) companion = true;
  }
  return companion;
}

export function inFangRing(camp, hero) {
  return camp.kind === 'overlord' && (camp.alive || camp.dropTime > 0) &&
    (camp.x - hero.x) ** 2 + (camp.y - hero.y) ** 2 <= FANG_TAKE_RADIUS ** 2;
}

// Read after movement, and again on the projected scene for the ring.
// Pushing the last opponent out can immediately win a contested fang.
export function fangControl(camp, heroes) {
  if (camp.kind !== 'overlord' || camp.alive || !(camp.dropTime > 0)) {
    return { flight: 0, contested: false, carrier: null };
  }
  const flight = Math.max(0, 1 - (FANG_DROP_SECONDS - camp.dropTime) / FANG_LAND_SECONDS);
  let carrier = null, nearest = FANG_TAKE_RADIUS ** 2;
  for (const hero of heroes) {
    if (isMechIntangible(hero) || hero.hp <= 0 || !inFangRing(camp, hero)) continue;
    if (carrier && carrier.team !== hero.team) return { flight, contested: true, carrier: null };
    const distance = (camp.x - hero.x) ** 2 + (camp.y - hero.y) ** 2;
    if (distance > nearest || leaveCampToAlly(camp, hero, heroes)) continue;
    carrier = hero;
    nearest = distance;
  }
  return { flight, contested: false, carrier: flight > 0 ? null : carrier };
}

export function ledByFang(soldier, heroes = []) {
  return heroes.some(h => !h.dead && h.team === soldier.team && h.overlordBuffTimer > 0 &&
    (h.x - soldier.x) ** 2 + (h.y - soldier.y) ** 2 <= FANG_REACH ** 2);
}

// Unobserved towers still block a route. Only their HP is private.
function intact(building) {
  return !building.destroyed && (building.obscured || building.hp > 0);
}

export function frontTower(structures, team, lane = 'mid') {
  if (!structures) return null;
  for (const s of structures) {
    if (s.team === team && s.kind === 'turret' && (s.lane || 'mid') === lane && intact(s)) return s;
  }
  return null;
}

// Escort the wave that can still reach a live objective. Prefer an
// thrower when the formation is together. A carrier and the AI read
// the same allied soldiers, regardless of the camera or viewing team.
export function escortSoldier(world, carrier) {
  if (!(carrier.overlordBuffTimer > 0)) return null;
  const enemy = 1 - carrier.team;
  const base = world.structures?.find(s => s.team === enemy && s.kind === 'base');
  const reach = Math.min(1450, carrier.overlordBuffTimer * 160);
  let choice = null, best = Infinity;
  for (const soldier of world.minions || []) {
    if (!soldier.alive || soldier.team !== carrier.team) continue;
    const gap = Math.hypot(soldier.x - carrier.x, soldier.y - carrier.y);
    if (gap >= reach) continue;
    const target = frontTower(world.structures, enemy, soldier.lane) || base;
    if (!target || target.destroyed) continue;
    const remaining = Math.hypot(soldier.x - target.x, soldier.y - target.y);
    const score = gap + remaining * .61 - (soldier.ranged ? 125 : 0);
    if (score < best) {
      best = score;
      choice = soldier;
    }
  }
  return choice;
}

// Meet the thrower on the road, not at the outer edge of the aura.
// A formation still needs room to advance after the carrier stops.
// Never guide a solo carrier to a position inside the next tower ring.
function escortGoal(world, local) {
  const soldier = escortSoldier(world, local);
  if (!soldier?.lane) return null;
  const { lane, team } = soldier;
  const gun = frontTower(world.structures, 1 - team, lane) ||
    world.structures.find(s => s.kind === 'base' && s.team !== team);
  if (world.practice && gun.role !== 'outer') return null;
  const wave = laneProjection(soldier, lane, team).along;
  const stop = laneProjection(gun, lane, team).along - gun.attackRange - 70;
  // Keep helping a formation that is already fighting at the ring.
  if (wave >= stop && Math.hypot(local.x - gun.x, local.y - gun.y) <= gun.attackRange + 64) return null;
  const target = lanePoint(lane, team, Math.min(wave + 120, stop));
  if (Math.hypot(local.x - target.x, local.y - target.y) < FANG_REACH / 2) return null;
  return { target, escort: true, label: '护送' + laneName(lane, team) };
}

export function breachedLane(structures, team) {
  for (const lane of LANES) if (!frontTower(structures, team, lane)) return lane;
}

export function protectsJade(structures, team) {
  return !breachedLane(structures, team);
}

function endangeredTower(structures, team) {
  let worst = 0, target = null;
  for (const s of structures) {
    if (s.kind !== 'turret' || s.team !== team || s.destroyed || !(s.underAttackCd > 0)) continue;
    const damage = 1 - s.hp / s.maxHp;
    if (s.role === 'outer' && damage <= .5) continue;
    const priority = (s.role === 'high' ? 2 : s.role === 'inner' ? 1 : 0) + damage;
    if (priority > worst) {
      target = s;
      worst = priority;
    }
  }
  return target;
}

// Rank on the grid shared by both peers. Never round actual sight,
// attacks or steering. Equal distances are common in a two-file wave.
export function guardDistanceSq(unit, building) {
  return (Math.round(unit.x) - building.x) ** 2 + (Math.round(unit.y) - building.y) ** 2;
}

// A wave only calls defenders if a living scout can see it. A scene
// handed to the HUD has already discarded units behind cover.
export function visibleApproachingWave(world, building) {
  let nearest = null;
  const rangeSq = structureSight(building) ** 2;
  let best = Infinity;
  for (const unit of world.minions || []) {
    if (!unit.alive || unit.team === building.team) continue;
    const d = (unit.x - building.x) ** 2 + (unit.y - building.y) ** 2;
    if (d > rangeSq || world.hasSight?.(building.team, unit) === false) continue;
    const rank = guardDistanceSq(unit, building);
    if (rank < best || (rank === best && unit.serial < nearest.serial)) {
      best = rank;
      nearest = unit;
    }
  }
  return nearest;
}

// Both the HUD (simulation) and the direction cue (already scouted
// scene) use the same rule. The approaching wave is not a damage event.
function jadeWarning(structures, base, local, world) {
  if (!base || base.destroyed || !(base.hp > 0)) return null;
  const limit = structureSight(base) ** 2;
  const near = p => (p.x - base.x) ** 2 + (p.y - base.y) ** 2 <= limit;
  const hit = base.underAttackCd > 0;
  if (!hit) {
    if (!world || world.practice || protectsJade(structures, local.team)) return null;
    const invader = world.mechs?.some(m => m.team !== local.team && !m.dead && near(m) &&
      !hiddenFrom(world, m, local.team));
    if (!invader && !visibleApproachingWave(world, base)) return null;
  }
  const label = world && near(local) ? '守住木禾' : hit ? '回防木禾' : '敌近木禾';
  return { target: base, label, alert: true };
}

export function openingHunt(unit) {
  if (!unit.openingCamp) return null;
  return ARENA_NEUTRAL_CAMPS.find(c => c.id === unit.openingCamp + '_' + unit.team);
}

const duties = { warrior: '对抗', mage: '清线', marksman: '发育', support: '护射' };

function startingGoal(world, local, structures) {
  if (!local.lane || world.simTime >= 14 || local.deaths || local.damageDealt) return null;
  const home = ARENA_FOUNTAINS[local.team];
  if (!world.awaitingPilot && Math.hypot(local.x - home.x, local.y - home.y) > 630) return null;
  const hunt = openingHunt(local);
  if (hunt) return { target: hunt, label: '打野' + hunt.name };
  const target = frontTower(structures, local.team, local.lane);
  if (target && duties[local.role]) return { target, label: laneName(local.lane, local.team) + duties[local.role] };
  return null;
}

// Never let a distant gate arrow ask the pilot to walk through a live
// wave. Solo pathfinding calls battleGoal without a world and stays separate.
function firstWave(world, local, lane) {
  if (world.simTime >= 60 || local.openingCamp || world.awaitingPilot) return false;
  for (const m of world.minions || []) {
    if (!m.alive || m.team === local.team || m.lane !== lane ||
        (m.x - local.x) ** 2 + (m.y - local.y) ** 2 > 415 ** 2) continue;
    if (world.hasSight?.(local.team, m) !== false &&
        !lineBlockedByWalls(local.x, local.y, m.x, m.y, world.obstacles)) return true;
  }
  return false;
}

function atExposedTree(world, local, tree) {
  return world && !world.practice && tree && (local.x - tree.x) ** 2 + (local.y - tree.y) ** 2 < 560 ** 2 &&
    world.hasSight?.(local.team, tree) !== false;
}

// A retreat can outlast the combat timer. Read the visible approach,
// never a hidden enemy, a private cooldown or a selected target.
function canInterrupt(world, local) {
  for (const foe of world.mechs || []) {
    if (foe.team === local.team || isMechIntangible(foe)) continue;
    const dx = local.x - foe.x, dy = local.y - foe.y;
    const gap = dx * dx + dy * dy;
    if (gap >= 540 ** 2 || hiddenFrom(world, foe, local.team)) continue;
    const attack = currentBasicAttack(foe);
    if (gap < (attack.range + 240) ** 2 &&
        (attack.wallPierce || !lineBlockedByWalls(local.x, local.y, foe.x, foe.y, world.obstacles))) return true;
  }
  return false;
}

function exposedOpponent(world, local) {
  const attack = currentBasicAttack(local);
  if (!attack || local.hp < local.maxHp * .35) return null;
  let nearest = null, distance = Math.min(540, attack.range + 240);
  for (const foe of world.mechs || []) {
    if (foe.team === local.team || isMechIntangible(foe)) continue;
    const gap = Math.hypot(local.x - foe.x, local.y - foe.y);
    if (gap >= distance || hiddenFrom(world, foe, local.team)) continue;
    if (!attack.wallPierce && lineBlockedByWalls(local.x, local.y, foe.x, foe.y, world.obstacles)) continue;
    if (!canTradeOutside(world, local, foe, attack.range * .82)) continue;
    nearest = foe;
    distance = gap;
  }
  return nearest;
}

export function battleGoal(structures, local, world = null) {
  if (!local || local.dead || !structures?.length) return null;
  // The strategic objective can be a different tower, even a different
  // lane. A lock on this pilot is more urgent than the route arrow.
  if (world && local.id != null) {
    let locked;
    for (const s of structures) {
      if (s.lockedTargetId !== local.id || s.kind !== 'turret' || s.team === local.team || !intact(s)) continue;
      if (locked) return { target: locked, label: '退出夹击', wait: true, alert: true };
      locked = s;
    }
    if (locked) return { target: locked, label: siegeHint(world, locked, local), wait: true, alert: true };
  }
  const base = structures.find(s => s.team === local.team && s.kind === 'base');
  const defend = jadeWarning(structures, base, local, world);
  if (defend) {
    // Both life bars already carry the numbers. When both trees are
    // under fire leave the choice of racing or recalling to the pilot.
    if (world && base.underAttackCd > 0 && !protectsJade(structures, local.team) &&
        !protectsJade(structures, 1 - local.team)) {
      const other = structures.find(s => s.team !== local.team && s.kind === 'base' && intact(s));
      if (other?.underAttackCd > 0 && atExposedTree(world, local, other)) {
        return { target: base, label: '双方抢攻', wait: true, alert: true };
      }
    }
    return defend;
  }
  const lane = closestLane(local);
  const open = breachedLane(structures, 1 - local.team);
  const tower = frontTower(structures, 1 - local.team, lane);
  // Navigation asks without a world. Only the HUD and the guidance
  // arrow should interrupt their route to warn about another lane.
  if (world && !world.practice) {
    const danger = endangeredTower(structures, local.team);
    if (danger) return { target: danger, label: laneName(danger.lane, local.team) + '告急', alert: true };
  }
  if (world && local.recallTimer > 0) {
    return { target: base, label: canInterrupt(world, local) ? '当心打断' : '站定回城', action: true, wait: true };
  }
  if (world && local.overlordBuffTimer > 0) {
    const escort = escortGoal(world, local);
    if (escort) return escort;
  }
  if (world && !world.practice) {
    const start = startingGoal(world, local, structures);
    if (start) return start;
  }
  // Don't stop an unescorted advance at a closed lane when an intact
  // gun happens to be near the approach to the exposed jade.
  const crystal = structures.find(s => s.team !== local.team && s.kind === 'base' && intact(s));
  const canHelpWave = open && world && tower && Math.hypot(local.x - tower.x, local.y - tower.y) < 560 &&
    towerCover(world, tower);
  if (tower && (!open || !crystal || canHelpWave)) {
    if (world && Math.hypot(local.x - tower.x, local.y - tower.y) < 490) {
      const cover = towerCover(world, tower);
      if (!world.practice && !cover) {
        const foe = exposedOpponent(world, local);
        if (foe) return { target: foe, label: '门外交锋' };
      }
      return { target: tower, label: siegeHint(world, tower, local, cover), wait: !cover };
    }
    if (world && !world.practice && !world.aiEnabled) {
      if (underPressure(world, local)) return { target: tower, label: '拉开回血', wait: true, action: true };
      if (local.hp < local.maxHp * RECOVERY_FRACTION && canInterrupt(world, local)) {
        return { target: tower, label: '先找掩护', wait: true, action: true };
      }
      if (tower.role === 'outer' && firstWave(world, local, lane)) {
        return { target: tower, label: '先清小兵', wait: true, action: true };
      }
    }
    const label = lane === 'mid' ? '攻破' : laneName(lane, local.team);
    const high = lane === 'mid' ? '攻上高地' : label + '高地';
    return { target: tower, label: tower.role === 'high' ? high : label + tower.name };
  }
  if (!crystal) return null;
  if (open && atExposedTree(world, local, crystal) && siegeBonus(world, true) > 0 && hasSiegeWave(world, crystal)) {
    return { target: crystal, label: '带兵强攻', action: true };
  }
  return { target: crystal, label: '斩断木禾' };
}

export function streakLabel(count) {
  if (count >= 8) return `${count} 连斩 · 所向披靡`;
  if (count >= 4) return `${count} 连斩 · 势不可挡`;
  return count === 3 ? '三连斩' : count === 2 ? '双杀' : '';
}

export function formatElapsed(seconds) {
  const whole = Math.max(0, Math.floor(seconds || 0));
  return [Math.floor(whole / 60), whole % 60].map(n => String(n).padStart(2, '0')).join(':');
}
export function assistPrompt(world, pilot, touch) {
  if (!isAssisted(world, pilot) || pilot.dead || pilot.recallTimer > 0 || world.state !== 'playing') return '';
  // Keep the action on the first line. Only explain the alternative until
  // the first input, then use the same space for the current state.
  if (world.awaitingPilot && world.simTime > 0) return '点此跟队\n或移动继续';
  const meter = hasBlessing(world, pilot) ? '灵爆 ' + (pilot.starCharge || 0) + '/' + STAR_HITS
    : pilot.attackCombo >= 2 || pilot.spellbladeTimer > 0 ? '强化普攻' : '自动普攻';
  if (pilot.autoFollow) {
    if (pilot.coverUntil > world.simTime && !pilot.moveThrottle) return '点此停下\n正在撤回';
    if (!pilot.moveThrottle && underPressure(world, pilot)) {
      return touch ? '停止跟队\n摇杆后撤' : '停止跟队\n移动后撤';
    }
    return '停止跟队\n' + (pilot.moveThrottle ? '你来带路' : meter);
  }
  if (pilot.coverUntil > world.simTime) {
    if (pilot.following && !pilot.moveThrottle) return '松手停下\n正在撤回';
    return '点此撤回\n生命告急';
  }
  if (pilot.following) return (pilot.moveThrottle ? '你来带路' : '松手停下') + '\n' + meter;
  if (pilot.input?.attackHeld && pilot.huntTarget?.dropTime > 0) {
    return inFangRing(pilot.huntTarget, pilot) ? '守圈中\n松手停攻' : '进圈夺牙\n松手停攻';
  }
  if (pilot.input?.attackHeld && pilot.huntTarget?.alive) return '打野中\n松手停攻';
  if (pilot.input?.attackHeld) return '普攻中\n' + meter;
  if (backingHome(world, pilot)) return '跟队\n松手停步';
  if (pilot.moveThrottle && world.simTime < 7 && !pilot.damageDealt) return '跟队\n自动普攻';
  if (!world.simTime) return touch ? '点此跟队\n或长按普攻' : '点此跟队\n或按住 J';
  return '跟队\n' + meter;
}

const retryTactics = {
  pulse: '等对手踏进浅水，跳到他身后，把他震向队友。',
  frost: '朝岸上的对手引水，等水头碰到他再用回澜。',
  blaze: '退向队友时，在追兵必经的窄口布火雷。',
  decoy: '向前留影，等真身和狐影各自够到一名对手，再一推一拉。',
  shield: '先护住身边的队友，等对手靠近再冲阵。',
  frenzy: '先替队友挡住飞箭，再飞到追兵身后。',
  ghost: '穿身后回头瞄准。让追兵撞上五尾合刃的交点。',
  sniper: '用啼猎让对手减速，再放逐水扑食把它抓回来。',
  barrage: '贴身散射，白天借水起跳，入夜从岸上也能远飞。',
  greed: '把一名队友留在歌声范围内，借他救助更远的伤员。',
  stone: '先把石滩铺到队友身旁，留一手归山撤走。',
  quill: '扇射后向侧面挪，让敌人横在你和毫尖之间。',
  venom: '先铺毒泽，再把人拉回九首合咬的地方。',
  drought: '盯住河口。等敌人借水时蒸干它，再用双身夹击。',
  warden: '先让对手交出突进，再用九尾镇关截住后排。',
  flood: '先用涌泉聚敌，从侧面把对手冲进己方门下。',
  coil: '藏进草里停半秒，盘尾钩人，留衔尾脱身。',
  hunt: '等射手交出散射再御兵突入，逐豹留给半血的猎物。',
  dance: '跟住一个伤员。金羽合拢时用踏歌多跳一步。',
  longevity: '等敌人出招再护命。开大延长保护，留赴援撤离。',
};

// Report a result, not a button press. Other roles already have water
// displacement and healing, both measured after the effect takes place.
const feats = {
  ghost: '穿身命中', shield: '格挡', blaze: '火雷命中', sniper: '隔墙命中',
  frenzy: '截住飞箭', greed: '接力救援',
  stone: '借石得盾', quill: '收毫命中', venom: '借水噬敌', drought: '双身交击',
  warden: '九尾逐敌', flood: '涉水角抵', coil: '盘尾钩中', hunt: '御兵拦箭',
  dance: '舞步救援', longevity: '挡下致命一击',
};

export function pilotFeat(unit) {
  const { ownSkill, featHits } = unit;
  if (ownSkill === 'ghost' && unit.clawHits > 1) return '五尾合刃 · ' + unit.clawHits + ' 刃齐中';
  if (ownSkill === 'sniper' && unit.talonHits && !featHits) return '啼猎命中 ' + unit.talonHits + ' 次';
  if (ownSkill === 'pulse' && featHits > 0) return '重鼓命中 ' + featHits + ' 人次';
  if (featHits > 1 && ownSkill === 'decoy') return '幽影共鸣叠加 ' + featHits + ' 重';
  if (featHits > 1 && ownSkill === 'barrage') return '一轮 ' + featHits + ' 箭齐中';
  if (feats[ownSkill] && featHits) return feats[ownSkill] + ' ' + featHits + ' 次';
  return '';
}

export function pilotSummary(local, victory, assisted = false, foe = null) {
  if (!local) return '';
  const scores = [];
  const feat = pilotFeat(local);
  if (feat) scores.push(feat);
  if (local.waterPushes) scores.push('借水击退 ' + local.waterPushes + ' 次');
  if (local.allyHealing > 0) scores.push('为队友恢复 ' + Math.round(local.allyHealing) + ' 点生命');
  if (local.siegeDamage > 0) scores.push('建筑伤害 ' + Math.round(local.siegeDamage));
  if (!scores.length && local.bursts) scores.push('触发 ' + local.bursts + ' 次灵爆');
  if (!scores.length && local.damageDealt > 0) scores.push('造成 ' + Math.round(local.damageDealt) + ' 点伤害');
  let advice = '';
  if (!victory || !scores.length) {
    if (!local.damageDealt) advice = assisted ? '按住普攻跟队前进，松手就停。' : '试试跟队友一起沿金箭头攻门。';
    else if (!victory && foe?.hp > 0 && foe.hp <= foe.maxHp * .15) {
      advice = '敌方木禾只剩 ' + Math.ceil(foe.hp / foe.maxHp * 100) + '%。下次跟小兵进门，直接打木禾。';
    } else if (!local.siegeDamage && local.deaths < 3) advice = '等小兵吸引火力，再跟上破门。';
    else if (retryTactics[local.ownSkill]) advice = retryTactics[local.ownSkill];
    else if (local.deaths >= 3) advice = '生命变低时，往己方木禾方向撤。';
    else advice = '看到红箭头时，赶回己方木禾防守。';
  }
  return scores.slice(0, 3).join(' · ') + (scores.length && advice ? '。' : '') + advice;
}
