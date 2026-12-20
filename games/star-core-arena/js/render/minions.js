// Wide shield hulls lead the wave. The narrow, forked gunships stay behind.
export function drawMinions(ctx, units, myTeam, inView) {
  for (const unit of units || []) {
    if (!unit.alive || !inView(unit.x, unit.y, 220)) continue;
    const ally = unit.team === myTeam;
    const color = ally ? '#59e5ff' : '#ff795f';
    const firing = unit.flash > 0;
    ctx.save();
    ctx.translate(unit.x, unit.y);
    if (firing) {
      ctx.strokeStyle = color;
      ctx.lineWidth = unit.ranged ? 2 : 4;
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(unit.hitX - unit.x, unit.hitY - unit.y);
      ctx.stroke();
      ctx.fillStyle = '#fff5be';
      ctx.fillRect(unit.hitX - unit.x - 3, unit.hitY - unit.y - 3, 6, 6);
    }
    ctx.fillStyle = '#061020';
    ctx.fillRect(-16, -26, 32, 6);
    ctx.fillStyle = color;
    ctx.fillRect(-15, -25, 30 * unit.hp / unit.maxHp, 4);
    ctx.rotate(firing ? Math.atan2(unit.hitY - unit.y, unit.hitX - unit.x) : (unit.team ? .75 : -.25) * Math.PI);
    ctx.strokeStyle = '#071122';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(-12, -10);
    ctx.lineTo(6, -13);
    ctx.lineTo(15, 0);
    ctx.lineTo(6, 13);
    ctx.lineTo(-12, 10);
    ctx.lineTo(-6, 0);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.fillStyle = ally ? '#18397b' : '#83213f';
    ctx.fillRect(-6, -8, 11, 16);
    ctx.fillStyle = '#fff';
    if (unit.ranged) {
      ctx.fillRect(2, -6, 18, 3);
      ctx.fillRect(2, 3, 18, 3);
    } else {
      ctx.fillRect(6, -14, 5, 28);
      ctx.fillRect(-4, -3, 6, 6);
    }
    ctx.restore();
  }
}
