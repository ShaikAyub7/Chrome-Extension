const clockTime = /^(?:[01]\d|2[0-3]):[0-5]\d$/;

export function isWeeklyBlockScheduled(rule, date = new Date()) {
  if (
    !rule?.enabled ||
    !Array.isArray(rule.days) ||
    !clockTime.test(rule.start) ||
    !clockTime.test(rule.end) ||
    rule.start === rule.end
  ) return false;

  const day = date.getDay();
  const time = `${String(date.getHours()).padStart(2, "0")}:${String(date.getMinutes()).padStart(2, "0")}`;
  if (rule.start < rule.end) {
    return rule.days.includes(day) && time >= rule.start && time < rule.end;
  }
  return (rule.days.includes(day) && time >= rule.start) ||
    (rule.days.includes((day + 6) % 7) && time < rule.end);
}
