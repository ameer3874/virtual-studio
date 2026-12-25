export const ROOM = { width: 260, height: 176, gapX: 38, gapY: 48 };
export const COLORS = ['mint', 'blue', 'peach', 'lavender', 'sand', 'rose'];
export const TOOL_TYPES = ['board', 'circuit', 'files', 'link', 'capture', 'edit'];

export function cleanText(value, max = 80) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}
export function webUrl(value) {
  try {
    const u = new URL(value);
    return ['https:', 'http:'].includes(u.protocol) ? u.href : null;
  } catch { return null; }
}
export function freePosition(offices) {
  for (let row = 0; row < 10000; row++) {
    for (let col = 0; col < 2; col++) {
      const x = 54 + col * (ROOM.width + ROOM.gapX);
      const y = 76 + row * (ROOM.height + ROOM.gapY);
      if (!overlaps(offices, x, y)) return { x, y };
    }
  }
  throw new Error('No space available');
}
export function overlaps(offices, x, y, except = '') {
  return offices.some(o => o.id !== except &&
    x < o.x + ROOM.width + 12 && x + ROOM.width + 12 > o.x &&
    y < o.y + ROOM.height + 12 && y + ROOM.height + 12 > o.y);
}
export function validPosition(x, y) {
  return Number.isFinite(x) && Number.isFinite(y) && x >= 12 && y >= 40 && x <= 12000 && y <= 12000;
}
export function cleanStroke(input) {
  if (!input || !Array.isArray(input.points) || !input.points.length || input.points.length > 3000) return null;
  const points = input.points.map(p => ({
    x: Math.max(0, Math.min(1200, Number(p?.x))),
    y: Math.max(0, Math.min(700, Number(p?.y)))
  }));
  if (points.some(p => !Number.isFinite(p.x) || !Number.isFinite(p.y))) return null;
  return {
    points,
    color: /^#[0-9a-f]{6}$/i.test(input.color) ? input.color : '#17304c',
    width: Math.max(1, Math.min(24, Number(input.width) || 4)),
    erase: input.erase === true
  };
}
export function publicState(data) {
  return {
    users: data.users.map(({ id, name, color }) => ({ id, name, color })),
    offices: data.offices
  };
}
