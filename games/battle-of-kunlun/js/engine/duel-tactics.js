import { BEAST_SPACING } from '../core/constants.js';
import { getMechTier } from '../core/roster.js';
import { songRelay } from '../core/skill-targeting.js';
import { dashEnd, dashRange, isOnWater } from '../core/valley.js';
import { inTowerRing } from '../core/lanes.js';
import { lineBlockedByWalls } from '../core/math.js';

const gap = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

// An archer may spend the escape on an approach only if the landing
// leaves room for a real volley and the target has no second angle.
function wingStrike(world, self, target, threats, skill) {
  const max = dashRange(world, self, skill);
  const distance = target.dist - 93;
  if (distance < 116 || distance > max + 46 || self.hp < self.maxHp * .64 ||
      self.voltStunTimer > 0 || target.shield) return;
  const melee = target.role === 'warrior' || target.role === 'assassin';
  if (melee && target.hpPct > .29 && !target.frosted) return;
  const angle = Math.atan2(target.y - self.y, target.x - self.x);
  const reach = Math.min(distance, max);
  const end = dashEnd(world, self, angle, reach, skill, true);
  if (gap(end, target) > 142 || lineBlockedByWalls(end.x, end.y, target.x, target.y, world.obstacles || [])) return;
  if (world.structures?.some(gun => !gun.destroyed && gun.team !== self.team && inTowerRing(gun, end))) return;
  for (const group of [threats.fountainHazards, threats.bossAoes, threats.mineZones, threats.nests]) {
    if (group?.some(zone => gap(zone, end) < zone.r + 28)) return;
  }
  if (threats.enemies?.some(e => e !== target && !e.intangible && gap(e, end) < 385) ||
      threats.allies.some(a => gap(a, end) < BEAST_SPACING)) return;
  return { angle, distance: reach };
}

function inScreen(self, threats, r) {
  return threats.arrows.some(a => a.blockable && gap(a, self) <= r - 2);
}

// Resolve competition for this beat. No saved sequence, omniscient
// target or automatic follow-up: the next call observes the new board.
export function chooseOpening(world, self, threats, plan, spells, blocked, danger) {
  const { sk0: q, sk1: e, wantsS1: first, wantsS2: second } = spells;
  const preparing = self.abilityWindup > 0;
  const last = !preparing && spells.wantsUlt;
  // A warning is not a strike. Start warning the opponent while
  // setting up with Q or E. Only one skill can land on this beat.
  const herald = last && (self.kind === 'bot' || Boolean(self.linkPilot)) &&
    ['ghost', 'decoy', 'barrage'].includes(self.ownSkill);
  const choose = slot => {
    spells.wantsS1 = slot === 0;
    spells.wantsS2 = slot === 1;
    spells.wantsUlt = slot === 2 || herald;
    return spells;
  };
  const ready = slot => (self.skillCooldowns?.[slot] ?? 99) <= 0;
  const foe = plan.nearestOpp;
  const d = foe && !foe.intangible ? plan.nearestOppDist : Infinity;
  const facing = d < Infinity ? Math.atan2(foe.y - self.y, foe.x - self.x) : null;
  const hp = self.hp / self.maxHp;
  const clearShot = !blocked && d < 620;
  const ally = threats.allies.find(a => a.hpPct < .64 && a.dist <= 342 && !a.resting);
  const casting = self.castAnimTimer > .06;
  const urgent = !blocked && d < 167 && (hp < .64 || !!ally);
  const leap = self.dashTimer > 0;
  const skill = self.ownSkill;

  if (preparing && self.abilityWindup <= .23) return choose(2);
  // The wing or club must catch the projectile before it passes.
  if (skill === 'frenzy' && ready(1) && inScreen(self, threats, e.radius * getMechTier(self).scale)) return choose(1);
  if (skill === 'shield' && second) return choose(1);
  if (skill === 'pulse' && self.landing) {
    return choose(first && self.dashTimer <= .27 ? 0 : null);
  }
  if (skill === 'barrage' && leap) {
    const closing = (self.dashVx || 0) * Math.cos(facing) + (self.dashVy || 0) * Math.sin(facing);
    const range = closing > 0 ? d < 142 || self.dashTimer < .036 : d < q.range * .84;
    return choose(ready(0) && clearShot && range ? 0 : null);
  }
  if (skill === 'barrage' && second && casting && !leap &&
      self.castAnimTimer < .16 && (danger || d < 192)) return choose(1);
  if (casting || leap) return choose(null);

  switch (skill) {
    case 'barrage': {
      if (ready(0) && clearShot && d < 175) return choose(0);
      if (ready(1) && ready(0) && clearShot && !danger && plan.target?.kind === 'intercept') {
        const strike = wingStrike(world, self, foe, threats, e);
        if (strike) {
          spells.glide = strike;
          return choose(1);
        }
      }
      if (first && clearShot && d < q.range * .84) return choose(0);
      if (second) return choose(1);
      return choose(first ? 0 : last ? 2 : null);
    }
    case 'ghost': {
      if (ready(1) && clearShot) {
        // If the ultimate is ready, close into its reach before
        // committing the dash. An exposed target can be finished now.
        if (d > 357 && !herald && !preparing && ready(2) && foe.hpPct > .35) return choose(null);
        const offset = d - e.focus;
        if (Math.abs(offset) < 46) return choose(1);
        if (ready(0) && Math.abs(offset) <= q.dashDist && (offset < 0 || !danger)) {
          spells.aim = offset < 0 ? facing + Math.PI : facing;
          spells.distance = Math.abs(offset);
          return choose(0);
        }
        if (!ready(0) && d <= e.focus + 88) return choose(1);
      }
      break;
    }
    case 'greed': {
      if (ready(1)) {
        const relay = songRelay(world, self, Math.round(e.teamRadius * getMechTier(self).scale));
        if (relay?.ratio < .84 && !threats.allies.some(a => a.id === relay.ally.id && a.resting)) return choose(1);
      }
      if (first && (d <= q.radius || ally && ally.dist < q.teamRadius)) return choose(0);
      if (second) return choose(1);
      if (last && (hp < .7 || ally || d < 420)) return choose(2);
      return choose(null);
    }
    case 'frenzy': {
      if (second && (hp < .43 || ally?.hpPct < .22 || threats.mineZones.some(z => gap(z, self) < e.radius))) return choose(1);
      if (first && ally) {
        spells.aim = Math.atan2(ally.y - self.y, ally.x - self.x);
        spells.distance = urgent ? q.dashDist : Math.max(36, ally.dist - BEAST_SPACING);
        return choose(0);
      }
      if (last && (ally || hp < .8 || d < 390)) return choose(2);
      if (first) return choose(0);
      return choose(second && (hp < .7 || ally?.hpPct < .34) ? 1 : null);
    }
    case 'sniper':
      if (last && clearShot && isOnWater(world, foe) && (d < 240 || foe.hpPct < .45)) return choose(2);
      if (second && clearShot && d <= 360 && !foe.shield) return choose(1);
      if (ready(0) && clearShot && d < q.range * .86) return choose(0);
      break;
    case 'pulse':
      if (ready(0) && !self.landing && inScreen(self, threats, q.radius)) return choose(0);
      if (last && urgent) return choose(2);
      if (second) return choose(1);
      break;
    case 'frost':
      if (ready(1) && clearShot && d <= e.radius && (urgent || isOnWater(world, foe))) return choose(1);
      break;
    case 'decoy':
      if (second && (urgent || world.decoys?.some(v => v.owner === self.id))) return choose(1);
      if (last && d > q.dashDist + q.slashRadius * .75 && !herald) return choose(2);
      if (first && clearShot) {
        spells.aim = facing;
        spells.distance = Math.min(q.dashDist, d + BEAST_SPACING);
        return choose(0);
      }
      break;
    case 'blaze':
      if (!ready(1) && ready(0) && clearShot && d < q.range * .86) return choose(0);
      if (second && d > e.stride + e.radius + 54 && !danger) {
        if (ready(0) && clearShot && d < q.range * .88) return choose(0);
        return choose(last ? 2 : null);
      }
      break;
  }
  return choose(first ? 0 : second ? 1 : last ? 2 : null);
}
