import { MODULE_ID } from "../settings.mjs";

const PARTY_REST_HOOK = `${MODULE_ID}.partyRest`;
const multipliers = new Map();

function onConfigurePartyRest({ actors }) {
  multipliers.clear();
  const resting = actors.map(({ uuid }) => fromUuidSync(uuid)).filter(Boolean);
  for (const actor of resting) {
    const gathered = [];
    Hooks.callAll(PARTY_REST_HOOK, actor, resting, gathered);
    for (const { actor: other, multiplier } of gathered) multipliers.set(other.uuid, Math.max(multiplier, multipliers.get(other.uuid) ?? 1));
  }
}

function onConfigureRest(actor, options, operations) {
  const multiplier = multipliers.get(actor.uuid);
  if (!multiplier || !options.restoreHealth) return;
  const update = operations.find(({ documentName }) => documentName === "Actor")?.updates[0]?.system;
  if (!update) return;
  const { hp } = actor.system.attributes;
  const healed = update.attributes?.hp;
  if (healed?.value > hp.value) healed.value = Math.min(hp.max, hp.value + (healed.value - hp.value) * multiplier);
  for (const [key, ability] of Object.entries(update.abilities ?? {})) {
    const { damage } = actor.system.abilities[key];
    if (ability.damage < damage) ability.damage = Math.max(0, damage - (damage - ability.damage) * multiplier);
  }
}

export function registerRest() {
  Hooks.on("pf1.party.rest.configure", onConfigurePartyRest);
  Hooks.on("pf1.rest.configure", onConfigureRest);
  Hooks.on("pf1.party.rest.finished", () => multipliers.clear());
}
