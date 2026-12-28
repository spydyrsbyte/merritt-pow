import { MODULE_ID } from "../settings.mjs";

const RANGE_COLOR = 0xffd27a;

export function sceneFeet(feet) {
  return pf1.utils.convertDistance(feet)[0];
}

export function tokenDistance(first, second, position = {}) {
  const { grid } = first.parent;
  const cells = (token, data) => {
    const offsets = token.getOccupiedGridSpaceOffsets(data);
    return offsets.length ? offsets.map((offset) => ({ ...grid.getCenterPoint(offset) })) : [token.getCenterPoint(data)];
  };
  const targets = cells(second, position);
  return Math.min(...cells(first, {}).flatMap((from) => targets.map((to) => grid.measurePath([from, to]).distance)));
}

export function isFree(token, position, ignored = []) {
  const { parent: scene } = token;
  const { sizeX, sizeY } = scene.grid;
  const box = (data, { width, height }) => ({ left: data.x, top: data.y, right: data.x + width * sizeX, bottom: data.y + height * sizeY });
  const wanted = box(position, token);
  return !scene.tokens.some((other) => {
    if (other === token || ignored.includes(other) || !other.actor || other.level !== token.level) return false;
    const taken = box(other, other);
    return wanted.left < taken.right - 1 && wanted.right > taken.left + 1 && wanted.top < taken.bottom - 1 && wanted.bottom > taken.top + 1;
  });
}

export function nearestFree(token, position, ignored) {
  const { sizeX, sizeY } = token.parent.grid;
  for (let ring = 0; ring <= 10; ring++) {
    const spots = [];
    for (let column = -ring; column <= ring; column++) {
      for (let row = -ring; row <= ring; row++) {
        if (Math.max(Math.abs(column), Math.abs(row)) === ring) spots.push({ x: Math.round(position.x + column * sizeX), y: Math.round(position.y + row * sizeY) });
      }
    }
    spots.sort((a, b) => Math.hypot(a.x - position.x, a.y - position.y) - Math.hypot(b.x - position.x, b.y - position.y));
    const free = spots.find((spot) => isFree(token, spot, ignored));
    if (free) return free;
  }
  return null;
}

export function displace(token, { x, y, elevation = token.elevation, level = token.level }) {
  return token.update({ x: Math.round(x), y: Math.round(y), elevation, level, action: "displace" }, { animate: false });
}

function drawRange(origin, distance) {
  const { grid } = canvas.scene;
  const graphics = new PIXI.Graphics();
  graphics.lineStyle(3, RANGE_COLOR, 0.9).beginFill(RANGE_COLOR, 0.08);
  graphics.drawCircle(origin.x, origin.y, ((distance / grid.distance) + 0.5) * grid.size).endFill();
  graphics.eventMode = "none";
  return canvas.interface.addChild(graphics);
}

export function pickPoint({ token, distance }) {
  if (!canvas.ready || token?.parent !== canvas.scene) return Promise.resolve(null);
  const range = drawRange(token.getCenterPoint(), distance);
  ui.notifications.info("MERRITT_POW.Candle.Pick", { localize: true });
  return new Promise((resolve) => {
    const finish = (point) => {
      window.removeEventListener("pointerdown", onPointer, true);
      window.removeEventListener("keydown", onKey, true);
      Hooks.off("canvasTearDown", cancel);
      if (!range.destroyed) range.destroy();
      resolve(point);
    };
    const cancel = () => finish(null);
    const onKey = (event) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    };
    const onPointer = (event) => {
      if (event.target?.id !== "board" || event.button === 1) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      if (event.button !== 0) return cancel();
      finish(canvas.canvasCoordinatesFromClient({ x: event.clientX, y: event.clientY }));
    };
    window.addEventListener("pointerdown", onPointer, true);
    window.addEventListener("keydown", onKey, true);
    Hooks.once("canvasTearDown", cancel);
  });
}

export async function pickPosition({ token, from = token, feet, mustBeFree = false, ignored = [] }) {
  const distance = sceneFeet(feet);
  const point = await pickPoint({ token: from, distance });
  if (!point) return null;
  const { grid } = token.parent;
  const corner = grid.isGridless ? { x: point.x - token.width * grid.sizeX / 2, y: point.y - token.height * grid.sizeY / 2 } : grid.getTopLeftPoint(point);
  const position = { x: Math.round(corner.x), y: Math.round(corner.y), elevation: from.elevation, level: from.level };
  if (tokenDistance(from, token, position) > distance) {
    ui.notifications.warn("MERRITT_POW.Candle.TooFar", { localize: true });
    return null;
  }
  if (mustBeFree && !isFree(token, position, ignored)) {
    ui.notifications.warn("MERRITT_POW.Candle.Occupied", { localize: true });
    return null;
  }
  return position;
}

export function tokenOf(actor) {
  if (!canvas.ready) return null;
  const tokens = canvas.scene.tokens.filter((token) => token.actor === actor);
  return tokens.find((token) => token.object?.controlled) ?? tokens[0] ?? null;
}

export function candleData(token) {
  return token?.getFlag(MODULE_ID, "candle") ?? null;
}
