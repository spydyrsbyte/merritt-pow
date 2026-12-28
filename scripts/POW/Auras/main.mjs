import { MODULE_ID } from "../settings.mjs";
import { createPlacedBuff, distanceBetween } from "../PlacedBuffs/main.mjs";
import { buffRequest, evaluate, featureData, featureLevel } from "../Features/main.mjs";

const AURA_FLAG = "aura";
const RECEIVED_FLAG = "receivedAura";
const SYNC_DELAY = 150;
const TOKEN_KEYS = ["x", "y", "elevation", "width", "height", "disposition", "hidden"];
const timers = new Map();
const running = new Map();

function aurasOf(actor) {
  if (!actor || actor.statuses.has("dead")) return [];
  return actor.items.filter((item) => item.isActive && item.getFlag(MODULE_ID, AURA_FLAG)).flatMap((item) => [item.getFlag(MODULE_ID, AURA_FLAG)].flat().map((aura) => ({ item, aura })))
    .filter(({ item, aura }) => (aura.level ?? 0) <= featureLevel(item) && !(aura.conscious && ["unconscious", "helpless"].some((id) => actor.statuses.has(id))));
}

function reaches(aura, source, target, distance) {
  if (source.actor === target.actor) return !!aura.self;
  const friendly = source.disposition === target.disposition;
  if (friendly === (aura.to === "enemies")) return false;
  return !target.actor.statuses.has("dead") && distanceBetween(source.object, target.object) <= distance;
}

function wantedAuras(scene) {
  const tokens = scene.tokens.filter((token) => token.actor && token.object);
  const wanted = new Map(tokens.map((token) => [token.actor, new Map()]));
  for (const source of tokens) {
    for (const { item, aura } of aurasOf(source.actor)) {
      const data = featureData(item);
      if (aura.when && !evaluate(aura.when, data)) continue;
      const request = buffRequest(aura, data);
      const distance = pf1.utils.convertDistance(evaluate(aura.feet, data))[0];
      const key = `${item.uuid} ${aura.uuid} ${request.level} ${JSON.stringify(request.dictionary)}`;
      for (const target of tokens) {
        if (reaches(aura, source, target, distance)) wanted.get(target.actor).set(key, { source: item, request });
      }
    }
  }
  return wanted;
}

async function syncScene(scene) {
  for (const [actor, auras] of wantedAuras(scene)) {
    const held = actor.itemTypes.buff.filter((buff) => buff.getFlag(MODULE_ID, RECEIVED_FLAG));
    const lost = held.filter((buff) => !auras.has(buff.getFlag(MODULE_ID, RECEIVED_FLAG)));
    if (lost.length) await actor.deleteEmbeddedDocuments("Item", lost.map((buff) => buff.id));
    const kept = new Set(held.map((buff) => buff.getFlag(MODULE_ID, RECEIVED_FLAG)));
    for (const [key, { source, request }] of auras) {
      if (!kept.has(key)) await createPlacedBuff({ ...request, source, target: actor, flags: { [RECEIVED_FLAG]: key } });
    }
  }
}

function runSync(scene) {
  timers.delete(scene.id);
  const run = (running.get(scene.id) ?? Promise.resolve()).then(() => syncScene(scene)).catch((error) => console.error(`${MODULE_ID} | The auras on "${scene.name}" could not be updated.`, error));
  running.set(scene.id, run);
}

function queueSync(scene) {
  if (!game.user.isActiveGM || !scene || scene !== canvas.scene) return;
  clearTimeout(timers.get(scene.id));
  timers.set(scene.id, setTimeout(runSync, SYNC_DELAY, scene));
}

function carriesAura(item) {
  return !!item.actor && !!item.getFlag(MODULE_ID, AURA_FLAG);
}

function onItemChange(item) {
  const changesAura = item.type === "class" || (item.type === "buff" && !item.getFlag(MODULE_ID, RECEIVED_FLAG));
  if (carriesAura(item) || (changesAura && item.actor?.items.some(carriesAura))) queueSync(canvas.scene);
}

function onUpdateActor(actor, changed) {
  if (changed.system?.abilities && actor.items.some(carriesAura)) queueSync(canvas.scene);
}

function onEffectChange(effect) {
  const actor = effect.parent instanceof Actor ? effect.parent : effect.parent?.actor;
  if (["dead", "unconscious", "helpless"].some((id) => effect.statuses?.has(id)) || actor?.items.some(carriesAura)) queueSync(canvas.scene);
}

export function registerAuras() {
  Hooks.on("canvasReady", () => queueSync(canvas.scene));
  Hooks.on("createToken", (token) => queueSync(token.parent));
  Hooks.on("deleteToken", (token) => queueSync(token.parent));
  Hooks.on("updateToken", (token, changed) => {
    if (TOKEN_KEYS.some((key) => key in changed)) queueSync(token.parent);
  });
  Hooks.on("createItem", onItemChange);
  Hooks.on("updateItem", onItemChange);
  Hooks.on("deleteItem", onItemChange);
  Hooks.on("updateActor", onUpdateActor);
  Hooks.on("createActiveEffect", onEffectChange);
  Hooks.on("deleteActiveEffect", onEffectChange);
}
