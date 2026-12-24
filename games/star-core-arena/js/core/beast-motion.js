// Distance and collisions are simulated on the valley floor. The rig,
// afterimages and shadows all sample one vertical trajectory above it.
const flying = new Set(['frost', 'sniper', 'frenzy', 'barrage', 'blaze']);
const lift = { pulse: 132, barrage: 94, frenzy: 56, shield: 6, ghost: 23, decoy: 38 };

export function beastMotion(unit, time = 0, flight = null) {
  const { ownSkill, heroIdx, attackAnimTimer: attack, castAnimTimer: cast } = unit;
  const wing = flying.has(ownSkill);
  const gait = time * (wing ? 9 : 13) + heroIdx * .63;
  const walking = wing || unit.lastSpeed > 8;
  const aiming = attack > .04 && Number.isFinite(unit.attackAimAngle);
  const phase = flight ? flight.life / flight.maxLife : unit.dashTimer > 0 ? unit.dashTimer / unit.dashMaxTimer : 0;
  const angle = aiming && !phase ? unit.attackAimAngle : unit.angle || 0;
  let height = wing ? 14 + (time ? 4 * Math.sin(gait * Math.PI / 3) : 0) : 0;
  let pose = walking && time ? 1 + Math.floor(gait) % 6 : 0;
  if (phase > 0) {
    // The fish skims low on a dry takeoff. The bull tucks its foot
    // in the air and reaches down before landing. The turtle stays low.
    const short = ownSkill === 'barrage' && unit.shortGlide;
    const apex = short ? 55 : lift[ownSkill] || 20;
    height += 4 * phase * (1 - phase) * apex;
    pose = phase > .88 ? 8 : phase > .62 ? 7 : phase > .22 ? 9 : 10;
  } else if (cast > 0) {
    pose = cast > .193 ? 8 : cast > .145 ? 7 : cast > .067 ? 10 : 11;
  } else if (unit.abilityWindup > 0) {
    pose = 8;
  } else if (attack > 0) {
    pose = attack > .055 ? 7 : 11;
  }
  return { angle, pose, height };
}
