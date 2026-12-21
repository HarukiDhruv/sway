function flickDetector() {
  let start, direction, last, count = 0, cooldown = 0;
  return function sample(time, acceleration, rotation) {
    const axes = [acceleration?.x, acceleration?.y, acceleration?.z];
    const rates = [rotation?.alpha, rotation?.beta, rotation?.gamma];
    const axis = axes.reduce((best, v, i) => Math.abs(v) > Math.abs(axes[best]) ? i : best, 0);
    if (!axes.every(Number.isFinite) || !rates.every(Number.isFinite) ||
        time < cooldown || Math.abs(axes[axis]) < 5 || Math.hypot(...rates) < 55) {
      count = 0;
      return false;
    }
    const heading = (axis + 1) * Math.sign(axes[axis]);
    if (!count || heading !== direction || time - last > 100 || time - start > 350) {
      count = 0;
      start = time;
    }
    direction = heading;
    last = time;
    count++;
    if (count < 2 || time - start < 25) return false;
    cooldown = time + 1500;
    count = 0;
    return true;
  };
}
if (typeof module !== 'undefined') module.exports = flickDetector;
