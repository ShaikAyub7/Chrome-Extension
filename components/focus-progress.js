export function focusProgress(stats, key, goal) {
  const minutes = stats?.dateKey === key ? stats.focusMinutesToday || 0 : 0;
  return goal > 0 ? `${minutes} / ${goal} min${minutes >= goal ? " · Goal met" : ""}` : "";
}
