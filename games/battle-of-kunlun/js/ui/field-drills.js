import { isRaining, RAIN_POOL } from '../core/river-weather.js';
import { aboveWater } from '../core/stone-ford.js';
import { campGround, inWildStrike, waveConnected, WILD_GROUND_BONUS_SECONDS } from '../core/wild-strike.js';
import { isWingfish } from '../core/lanes.js';
import { siegeHint } from '../core/siege.js';
import { lineBlockedByWalls } from '../core/math.js';
import { planArt } from '../core/art-targets.js';
import { laneName } from '../core/constants.js';
import { CAMP_LABELS, fangControl, inFangRing, ledByFang } from '../core/battle-guide.js';
import { glideSource, hasWaterPath, isOnWater, zoneContains } from '../core/valley.js';
import { feedingChannel, shoalActivity } from '../core/wild-habits.js';

const dodgeHints = {
  fledgling: '横移躲羽', young_ape: '后撤躲拍',
  heluo: '横移或上岸', flood_ape: '躲开拍水', earth_boar: '躲开拱土',
  blue_buff: '横移躲羽', red_buff: '走出落点', tyrant: '横移躲火线', overlord: '走出爪印',
};

// Follow only the stone that was in the air at the start. A second
// throw, healing spell or unrelated hit cannot change the first result.
export function firstThrowHint(world, pilot) {
  const { firstStone: shot, stoneHit } = world.practice;
  if (world.barrageArrows.includes(shot)) return shot.skipped ? '弹起来了' : '';
  if (stoneHit?.blocked) return '护盾挡住飞石';
  if (stoneHit?.victim === pilot) return shot.skipped ? '水漂 · 你被击中' : '你被击中';
  if (stoneHit) return shot.skipped ? '水漂 · 击中队友' : '队友接下飞石';
  if (shot.dist + .01 < shot.maxRange) return '飞石被截住';
  if (shot.skipped) return '水漂 · 两人都躲开';
  return '落地 · 没再弹起';
}

export function openingHunt(camp, pilot) {
  if (camp.kind === 'earth_boar') return pilot.ownSkill === 'stone' ? '躲开拱土再归山' : '引它拱土 · 盖住弱水';
  if (camp.kind === 'heluo') return '听到短吠 · 横移避浪';
  if (camp.kind === 'flood_ape') return '引它拍水 · 借水出招';
  return '击败' + CAMP_LABELS[camp.kind];
}

// A second camp can reach the pilot during a retreat. Give the first
// visible hit priority over advice about the ground left by the last one.
function nearbyStrike(world, camp, pilot) {
  let threat = null;
  for (const other of world.neutrals) {
    if (!other.alive || !(other.strike?.remaining > 0) ||
        (threat && other.strike.remaining >= threat.strike.remaining) ||
        !inWildStrike(other, pilot, world) || !world.hasSight(pilot.team, other) ||
        lineBlockedByWalls(other.x, other.y, pilot.x, pilot.y, world.obstacles)) continue;
    threat = other;
  }
  if (!threat || threat === camp) return null;
  return threat.name + ' · ' + dodgeHints[threat.kind];
}

const lowWater = Object.freeze({ level: 0 });

function fordHint(world, pilot, fish) {
  const rock = aboveWater(world.weather, pilot.x, pilot.y, world.zones);
  if (!isOnWater(world, pilot)) {
    if (!rock) return '脚下已干 · 浪上不来';
    if (pilot.ownSkill === 'frost') return '白石挡浪 · 试引水';
    if (pilot.ownSkill === 'flood') return '白石挡浪 · 试涌泉';
    return '踏上白石 · 浪上不来';
  }
  if (fish.strike?.remaining > 0) {
    if (!waveConnected(world, fish)) return '水路已断 · 可以反击';
    if (!inWildStrike(fish, pilot, world)) return '已出范围 · 可以反击';
    if (pilot.ownSkill === 'stone') return '横移或衔石截浪';
    if (pilot.ownSkill === 'drought') return '横移或蒸泽断水';
    return '横移或上岸';
  }
  if (!hasWaterPath(world, fish, pilot)) return '水路已断 · 可以反击';
  if (aboveWater(lowWater, pilot.x, pilot.y, world.zones)) return '水漫白石 · 浪能通过';
  return fish.aggroTargetId === pilot.id ? '还在水中 · 留意短吠' : '十身收拢 · 横移避浪';
}

function shoalHint(world, pilot, fish) {
  const sky = world.weather;
  const activity = shoalActivity(world, fish);
  if (!activity) return '惊动了 · 留意短吠';
  if (activity === 'return') return '等鱼回到河里';
  if (sky.foraging > 0) {
    if (activity === 'cruise') return '断流 · 鱼留在河里';
    return activity === 'feed' ? '沟口觅食 · 试退水' : '鱼正游向沟口';
  }
  if (sky.level < 1) return sky.rain ? '水正漫进浅沟' : '沟已干 · 鱼在河里';
  if (!hasWaterPath(world, fish, feedingChannel(fish).pool)) return '已截流 · 点雨歇';
  if (pilot.ownSkill === 'stone') return '朝水潭拖 Q 截流';
  if (pilot.ownSkill === 'drought') return '朝水潭拖 E 蒸泽';
  return '雨歇后看沟口';
}

function moundHint(world, pilot, mound) {
  if (pilot.landing?.skill.id === 'stone_e') return '归山中 · 看落点';
  const tap = planArt(world, pilot, 1, null, true);
  if (mound.life <= tap.sk.dashDur) return '土坡将散 · 先衔石';
  if (tap.target === mound) return '点归山 · 落坡得盾';
  const aim = Math.atan2(mound.y - pilot.y, mound.x - pilot.x);
  if (planArt(world, pilot, 1, aim, true).target === mound) return '朝土坡拖动归山';
  if (zoneContains(mound, pilot)) return '离开土坡再归山';
  return '靠近土坡再归山';
}

function groundHint(world, pilot, camp, field) {
  const skill = pilot.ownSkill;
  const wet = isOnWater(world, pilot);
  if (field.kind === 'bank') {
    if (skill === 'stone') return moundHint(world, pilot, field);
    if (skill === 'pulse') return '土坡断水 · 余雷不通';
    if (zoneContains(field, pilot)) {
      if (skill === 'sniper') return '离坡入水再穿墙';
      if (skill === 'barrage') return '离坡入水再远跃';
      if (skill === 'flood') return '离坡入水再加速';
    }
    return '土坡上击退变短';
  }
  // A newer shore can cover the pool even while its timer is running.
  if (!wet && !isOnWater(world, field)) return '水洼中心已干';
  switch (skill) {
    case 'sniper': return wet ? '掠水翎可穿墙' : '入水再放掠水翎';
    case 'barrage': return wet ? '出水凌空可远跃' : glideSource(world, pilot) ? '夜飞 · 岸上也能远跃' : '入水再用出水凌空';
    case 'flood': return wet ? '已入水 · 移速提高' : '走进水洼能加速';
    case 'frost': return isOnWater(world, camp) ? '回澜能推得更远' : '引它入水再回澜';
    case 'pulse': return '命中水中目标可传雷';
    case 'drought': return '蒸泽能晒干水洼';
    case 'stone': return '衔石能盖住水洼';
    default: return '水中击退更远';
  }
}

export function drillHint(ground, pilot) {
  const { tower, camp, world } = ground;
  if (camp && !tower) {
    if (world.practice.observation && !world.hasSight(pilot.team, camp)) {
      return camp.kind === 'heluo' ? '回到河湾再看' : '回到林边再看';
    }
    const danger = nearbyStrike(world, camp, pilot);
    if (danger) return danger;
    if (world.practice.ford) {
      if (!world.hasSight(pilot.team, camp)) return '回石梁找鱼';
      if (camp.alive) {
        // Hold one readable cue through the short shove. The landing
        // can change from open water to exposed rock during this step.
        if (pilot.pulsePushTime > 0 && ground.help.textContent) return ground.help.textContent;
        return fordHint(world, pilot, camp);
      }
    }
  }
  if (camp?.alive) {
    if (camp.aoeWindup > 0) return '退出震地圈';
    if (camp.strike?.remaining > 0) {
      // The ground appears on impact, not when the pilot sidesteps.
      // Keep one readable instruction until that instant.
      if (camp.kind === 'earth_boar' && pilot.ownSkill === 'stone') return ground.hint;
      if (camp.kind === 'flood_ape') return '躲开拍水 · 留意水洼';
      if (camp.kind === 'earth_boar') return '躲开拱土 · 留意干地';
      if (!tower && !inWildStrike(camp, pilot, world)) return '已出范围 · 可以反击';
      return dodgeHints[camp.kind];
    }
    if (!tower) {
      if (ground.glideUntil > world.simTime) return ground.glideHint;
      if (ground.returnHits != null && pilot.featHits > ground.returnHits && pilot.shieldCharges > 0) {
        return '归山落地 · 已得盾';
      }
      if (world.practice.observation && camp.kind === 'heluo') return shoalHint(world, pilot, camp);
      if (world.practice.observation && pilot.ownSkill === 'pulse') {
        if (pilot.landing?.skill.id === 'pulse_e' && !pilot.landing.charged) return '落地前按 Q';
        const pool = world.zones.findLast(z => z.artId === RAIN_POOL.id && z.caster === pilot && z.life > 0);
        if (pool) return !isOnWater(world, pool) ? '干地截水' : pilot.pulseTimer > 0 ? '留意水中目标' : '积水 · 按 F 连震';
        if (isRaining(world.weather, camp) && !camp.isBoss && !camp.aggroTargetId) return '雨中 E 接 Q 留水';
      }
      const field = campGround(world, camp);
      if (field && world.hasSight(pilot.team, field)) return groundHint(world, pilot, camp, field);
      if (world.practice.observation) {
        if (camp.aggroTargetId != null) return '惊动了 · ' + dodgeHints[camp.kind];
        if (camp.isBoss) {
          if (camp.habit === 'home' || camp.returning) return '正在回到祭坛';
          if (camp.kind === 'tyrant') return camp.habit === 'vigil' ? '瞑目不眠 · 靠近会反击' : '昼巡夜守 · 看眼睛';
          return camp.habit === 'sleep' ? '收翼伏眠 · 贴边过' : '入夜展翼巡山';
        }
        if (camp.habit === 'sleep' || camp.habit === 'shelter') return '警戒变小 · 贴边过';
        if (camp.habit === 'carry') return camp.kind === 'blue_buff' ? '看喙上的果子' : '看手上的果子';
        if (camp.habit === 'share') return '看谁先接到食物';
        return { blue_buff: '白天外出觅食', red_buff: '夜里出来采果',
          flood_ape: '雨中拍出水洼', earth_boar: '天晴拱出土坡' }[camp.kind];
      }
      return ground.hint;
    }
    if (inFangRing(camp, pilot)) return '守住圈 · 击败穷奇';
    if (world.mechs.some(m => m.team !== pilot.team && !m.dead && inFangRing(camp, m))) return '先进圈再打穷奇';
    return ground.hint;
  }
  if (camp?.dropTime > 0) {
    if (pilot.ghostTimer > 0) return '现形后占圈';
    if (!inFangRing(camp, pilot)) return '靠近穷奇牙 · 独占';
    return fangControl(camp, world.mechs).contested ? '把对手逼出圈' : '守住圈 · 等牙落地';
  }
  if (!tower) {
    const field = camp && campGround(world, camp);
    if (field && world.hasSight(pilot.team, field)) {
      return (field.kind === 'bank' ? '土坡' : '水洼') + '多留 ' + WILD_GROUND_BONUS_SECONDS + ' 秒 · 双方可用';
    }
    if (camp?.kind === 'heluo' || camp?.kind === 'flood_ape' || camp?.kind === 'earth_boar') return '经验已结算 · 无需拾取';
    if (camp?.hasYoung) {
      const young = world.neutrals.some(n => n.alive && n.parentId === camp.id && world.hasSight(pilot.team, n));
      const blessing = camp.kind === 'blue_buff' ? pilot.blueBuffTimer > 0 && '回气加快'
        : pilot.redBuffTimer > 0 && '疾行生效';
      if (blessing) return blessing + (young ? ' · 留意幼兽' : ' · 无需拾取');
      return young ? '击败幼兽可得经验' : '归位再练';
    }
    if (pilot.tyrantBuffTimer > 0) return '全队加速增伤';
    if (pilot.overlordBuffTimer > 0) return '已夺牙 · 近兵攻城翻倍';
    return '归位再练';
  }
  if (world.practice.scene === 'defense') {
    if (tower.destroyed) return '外门失守 · 归位再练';
    if (world.swoops.some(b => b.ownerTeam !== pilot.team && !b.fired)) return '横移躲猎影';
    if (!world.minions.length) {
      if (tower.lockedTargetId != null) return '断兵了 · 击退敌人';
      return '守住了 · 门余 ' + Math.ceil(tower.hp);
    }
    if (world.minions.some(u => u.ranged && u.alive)) return '先打后排举父';
    const fish = world.minions.find(u => u.alive && isWingfish(u));
    if (fish) return fish.hasSplashed ? '清前排 · 断兵线' : '先清蠃鱼 · 防它拍水';
    return '清掉蛫 · 断兵线';
  }
  if (tower.destroyed) return '已破外门 · 归位再练';
  if (!world.minions.length && (camp || tower.lockedTargetId !== pilot.id)) {
    if (!camp && !pilot.siegeDamage && tower.hp < tower.maxHp) return '门余 ' + Math.ceil(tower.hp) + ' · 下次跟兵攻门';
    return '兵线已断 · 归位再练';
  }
  if (camp) {
    if (pilot.overlordBuffTimer > 0) {
      return world.minions.some(u => ledByFang(u, world.mechs)) ? '牙印小兵 · 攻城翻倍'
        : '持牙靠近' + laneName(tower.lane, pilot.team) + '小兵';
    }
    if (world.mechs.some(m => m.team !== pilot.team && m.overlordBuffTimer > 0)) return '对手夺牙 · 归位再练';
    return '牙已消散 · 归位再练';
  }
  return siegeHint(world, tower, pilot);
}
