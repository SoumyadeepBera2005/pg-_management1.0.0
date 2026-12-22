export function nextOf(seq, currentName) {
  if (!Array.isArray(seq) || seq.length === 0) return currentName;
  const idx = seq.indexOf(currentName);
  if (idx < 0) return seq[0];
  return seq[(idx + 1) % seq.length];
}

export function todayKey() {
  const d = new Date();
  return (
    d.getFullYear() +
    '-' +
    String(d.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(d.getDate()).padStart(2, '0')
  );
}
