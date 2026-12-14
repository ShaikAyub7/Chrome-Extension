// Choose readable tick units even during the first minute of tracking.
export function chartScale(times) {
  const peak = Math.max(0, ...times);
  if (peak >= 3600000) return { divisor: 3600000, unit: "h" };
  if (peak > 0 && peak < 60000) return { divisor: 1000, unit: "s" };
  return { divisor: 60000, unit: "m" };
}
