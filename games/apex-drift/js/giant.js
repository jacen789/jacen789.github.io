import { clamp, lerp } from '../../../shared/app-kit.js';

// Local coordinates use a 200-unit standing figure. Solve each two-bone chain
// against the ground or hand target, rather than stretching a standing sprite.
const ink = '#321424';
const shadow = '#240f1c';
const umber = '#60212a';
const red = '#b72c24';
const sun = '#ffc157';
const fire = '#fa6d29';
const paths = new Map();
function shape(c, d, color, rim = null, width = 1.25) {
  if (!paths.has(d)) paths.set(d, new Path2D(d));
  const p = paths.get(d);
  c.fillStyle = color;
  c.fill(p);
  if (rim) {
    c.lineWidth = width;
    c.strokeStyle = rim;
    c.stroke(p);
  }
}
function curve(c, color, width, start, ...points) {
  c.beginPath();
  c.moveTo(...start);
  for (const p of points) c.bezierCurveTo(...p);
  c.lineWidth = width;
  c.strokeStyle = color;
  c.stroke();
}
function bone(c, a, b, r, end, color, border, muscle) {
  const length = Math.hypot(b[0] - a[0], b[1] - a[1]);
  c.save();
  c.translate(...a);
  c.rotate(Math.atan2(b[1] - a[1], b[0] - a[0]));
  c.beginPath();
  c.moveTo(0, -r);
  c.bezierCurveTo(length * 0.37, -r * muscle, length * 0.56, -end * 1.15, length, -end);
  c.arc(length, 0, end, -Math.PI / 2, Math.PI / 2);
  c.bezierCurveTo(length * 0.55, end * 1.42, length * 0.28, r * muscle, 0, r);
  c.arc(0, 0, r, Math.PI / 2, Math.PI * 1.5);
  c.fillStyle = color;
  c.fill();
  if (border) {
    curve(c, border, 1.9, [0, -r], [length * 0.37, -r * muscle, length * 0.56, -end * 1.15, length, -end]);
    curve(c, umber, 2, [length * 0.12, r * 0.48], [length * 0.4, r * 0.46, length * 0.38, -end * 0.3, length * 0.78, -end * 0.42]);
  }
  c.restore();
}

export function joint(from, to, upper, lower, bend) {
  const angle = Math.atan2(to[1] - from[1], to[0] - from[0]);
  const d = clamp(Math.hypot(to[1] - from[1], to[0] - from[0]), Math.abs(upper - lower) + 0.01, upper + lower);
  const axis = angle + bend * Math.acos(clamp((upper ** 2 + d ** 2 - lower ** 2) / (2 * upper * d), -1, 1));
  return [from[0] + upper * Math.cos(axis), from[1] + upper * Math.sin(axis)];
}

function leg(c, hip, foot, far, tilt) {
  const knee = joint(hip, foot, 48, 49, -1);
  const fill = far ? shadow : ink;
  bone(c, hip, knee, 14, 9, fill, far ? '' : fire, 1.58);
  bone(c, knee, foot, 9.3, 5.6, fill, far ? '' : sun, 1.5);
  c.save();
  c.translate(...foot);
  c.rotate(tilt);
  shape(c, 'M-5-6 Q-11 6-6 9 L15 9 Q21 6 15 4 L7 0 L4-7Z', fill);
  shape(c, 'M-7-6L6-9L6-6L-6-3Z', far ? umber : '#b65431');
  c.restore();
}
function arm(c, shoulder, hand, far, downward = 1) {
  const elbow = joint(shoulder, hand, 34, 32, downward);
  const fill = far ? shadow : ink;
  bone(c, shoulder, elbow, 11.3, 7.8, fill, far ? '' : fire, 1.62);
  bone(c, elbow, hand, 8, 5.3, fill, far ? '' : sun, 1.5);
  const ang = Math.atan2(hand[1] - elbow[1], hand[0] - elbow[0]);
  c.save();
  c.translate(...hand);
  c.rotate(ang);
  shape(c, 'M-12-7 L-6-6 L-6 6 L-12 7Z', far ? '#722829' : '#d36732');
  shape(c, 'M-10-7 L-9-7 L-9 7 L-10 7Z', sun);
  shape(c, 'M-1-5Q6-11 8-6L11-4 L11 2 L8 6 L-2 6Z', fill, far ? null : fire, 0.9);
  c.restore();
}

export function staff(c, x, y, angle, scale) {
  c.save();
  c.translate(x, y);
  c.scale(scale, scale);
  c.rotate(angle);
  shape(c, 'M-2 115L-4 11L-3-43L-7-59L-4-70L-1-61L4-57L9-70L8-58L4-48L2-4L2 114Z', shadow, '#ffa339', 1);
  shape(c, 'M-5-45L5-42L4-36L-4-39Z M-4-36L4-33L4-30L-4-31Z M-4 75L4 72L4 75L-4 78Z', sun);
  shape(c, 'M-2-39C-17-45-20-26-37-34Q-27-21-11-32L-27-20Q-12-21-2-36Z', red);
  c.restore();
}

function ribbon(c, x, y, length, thickness, angle, phase, color) {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  const samples = 26;
  for (let side = 0; side < 2; side++) {
    c.beginPath();
    for (let i = 0; i <= samples; i++) {
      const t = i / samples;
      const y0 = t * 18 * Math.sin(t * 7 - phase) + t * 8 * Math.sin(t * 12 - phase * 1.3);
      const py = y0 + side * thickness * (1 - t) * (0.92 + Math.sin(t * 10) * 0.25);
      if (!i) c.moveTo(0, py);
      else c.lineTo(-length * t, py);
    }
    if (side === 0) {
      c.strokeStyle = color === red ? '#fb5927' : umber;
      c.lineWidth = 1.65;
      c.stroke();
    } else {
      for (let i = samples; i >= 0; i--) {
        const t = i / samples;
        c.lineTo(-length * t, t * 18 * Math.sin(t * 7 - phase) + t * 8 * Math.sin(t * 12 - phase * 1.3));
      }
      c.fillStyle = color;
      c.fill();
    }
  }
  c.restore();
}

export function giant(c, x, y, height, pose) {
  const { step = 0, kneel = 0, cast = 0, wind = 0, air = 0, drink = 0,
    thirsty = 0, effort = 0, rear = false, fallen = 0, stride = 1, grip = true } = pose;
  const scale = height / 200;
  const lift = air * (17 + 10 * stride);
  const ground = 100 - 43 * kneel - 29 * fallen - 4 * thirsty;
  const leap = Math.min(1, air * 1.5);
  const sway = Math.cos(step * Math.PI * 2);
  const bend = 0.08 + 0.25 * leap + 0.29 * effort + kneel * (0.6 + 0.41 * drink)
    + cast * 0.40 + fallen * 0.48 + thirsty * 0.2;
  c.save();
  c.translate(x, y - (ground + lift) * scale);
  c.scale(scale, scale);
  c.lineJoin = c.lineCap = 'round';
  const front = [lerp(23, 48 + stride * 20, leap) + kneel * 12, ground - 9 - leap * (42 - 8 * sway)];
  const back = [-lerp(24, 53 + stride * 12, leap), ground - 9 - leap * (68 + 8 * sway)];
  const trailing = rear ? front : back;
  const leading = rear ? back : front;
  leg(c, [-6, 0], trailing, true, rear ? 0 : leap * 0.94);
  ribbon(c, 0, -3, 85, 16, -0.22, wind, red);
  leg(c, [5, 0], leading, false, rear ? leap * 0.92 : -0.09);
  if (pose.drinking) {
    // Plant the staff on the bank while both hands cup water.
    staff(c, -41, ground - 125.6, 0.16, 1.1);
  }
  c.rotate(bend);
  const raised = grip && !pose.drinking;
  const gripX = 49 + leap * 7 - effort * 20;
  const angle = -0.24 - leap * 0.15;
  const plantedY = (ground - Math.cos(angle) * 115 * 1.1 - gripX * Math.sin(bend)) / Math.cos(bend);
  const gripY = pose.preparing ? -54 - 19 * effort :
    lerp(plantedY, -40, leap) - effort * 24;
  const reach = [lerp(-50 - 12 * leap, 36, kneel), lerp(-20 + 4 * leap, -60 + 41 * drink, kneel)];
  if (raised) staff(c, gripX, gripY, (pose.preparing ? -0.68 - effort * 0.9 : angle) - bend, 1.1);
  arm(c, [-4, -49], reach, true);
  ribbon(c, 0, -69, 77, 18, -0.25 - bend * 0.7, wind + 0.2, shadow);
  ribbon(c, -3, -72, 98 + 9 * leap, 12, -0.13 - bend * 0.7, wind + 0.58, ink);
  ribbon(c, -8, -67, 85, 6, -0.49 - bend * 0.7, wind + 0.8, shadow);
  shape(c, 'M-10-63 Q-24-53-21-38 L-13-18 L-16-6 L11-3 Q10-21 23-36 Q31-51 13-58 L7-70Z', ink, '#d4532a');
  shape(c, 'M12-56 Q24-53 24-43 Q19-36 5-39L13-42L-2-48Z M15-34L6-27L4-20Z', umber);
  shape(c, 'M-26-55Q-7-66 13-58L16-52L-21-46Z', red);
  // Crescent belt and windblown hem.
  shape(c, 'M-17-13L15-9L24 7L36 20L2 16L-13 26L-32 15L-53 13L-32 1Z', red, '#eb5926');
  shape(c, 'M-38 12 L-11-10 L0-7L-11 17L-10 4Z M2-5L25 15L5 13Z', '#821929');
  shape(c, 'M-17-14L17-10L16-4L-17-8Z', '#d17b35', sun);
  shape(c, 'M5-12L12-15L18-8L9-3Z', sun);
  c.save();
  c.translate(0, -73);
  c.rotate(-bend * 0.76 + drink * 0.5 + fallen * 0.5);
  shape(c, 'M-9 7Q-25-14-8-23Q8-30 15-16L16-8L21-1L17 0L16 7L11 10L5 20L0 13L-3 15Z', ink, '#ff9636');
  shape(c, 'M-15-18Q-25-14-35-24Q-24-19-20-27Q-14-37-6-30L-6-21Z', shadow);
  shape(c, 'M-15-16L15-16L17-12L-17-10Z', red, fire);
  shape(c, 'M10-7L16-9L12-5Z M-10-27L-7-28L-4-22L-8-21Z', sun);
  shape(c, 'M-4 0Q7 8 17 4L12 12L11 19L5 13L-5 17L-15 18L-3 9Z', shadow);
  c.restore();
  ribbon(c, -10, -86, 122 + 16 * leap, 9, -0.06 - bend * 0.7, wind, red);
  ribbon(c, -12, -86, 95, 5, -0.24 - bend * 0.7, wind + 1.1, '#dd3c25');
  arm(c, [6, -48], raised ? [gripX, gripY] :
    [lerp(39, 55, cast), -62 + 41 * drink - 29 * cast + 57 * fallen], false);
  c.restore();
}
