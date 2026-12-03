// Match the importance buckets and representative values of Paca v0.22.1.
export const priorityLevels = [
  { minimum: 0, value: 0, label: "Sin prioridad" },
  { minimum: 1, value: 10, label: "Baja" },
  { minimum: 20, value: 35, label: "Media" },
  { minimum: 50, value: 75, label: "Alta" },
  { minimum: 100, value: 150, label: "Crítica" },
];

function getPriority(importance = 0) {
  for (let index = priorityLevels.length - 1; index > 0; index--) {
    const level = priorityLevels[index];
    if (importance >= level.minimum) return level;
  }
  return priorityLevels[0];
}

export function priorityBucket(importance?: number) {
  return getPriority(importance).value;
}

export function priorityLabel(importance?: number) {
  return getPriority(importance).label;
}
