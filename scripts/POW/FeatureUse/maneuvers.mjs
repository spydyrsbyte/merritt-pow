import { MANEUVER_TYPE } from "../ManeuverItems/data.mjs";
import { chooseManeuvers } from "../ManeuverChoice/main.mjs";
import { isStandardStrike } from "../Strikes/main.mjs";
import { evaluate, warnFeature } from "../Features/main.mjs";

function matching(maneuvers, { types, standard, disciplines }) {
  return maneuvers.filter((maneuver) => (!types || types.includes(maneuver.system.subType))
    && (!standard || isStandardStrike(maneuver))
    && (!disciplines || disciplines.includes(maneuver.system.discipline)));
}

async function chooseFrom(maneuvers, request, { item, data, confirm }) {
  const count = Math.max(1, evaluate(request.count ?? 1, data));
  const chosen = [];
  for (let index = 0; index < count; index += 1) {
    const items = matching(maneuvers, request).filter((maneuver) => !chosen.includes(maneuver));
    if (!items.length) return warnFeature("NoManeuver") || null;
    const picked = await chooseManeuvers({ title: item.name, confirm, choices: [{ name: "maneuver", label: "MERRITT_POW.Feature.Maneuver", items }] });
    if (!picked) return null;
    chosen.push(items.find((maneuver) => maneuver.id === picked.maneuver));
  }
  return chosen;
}

export async function initiateManeuvers(request, { item, data }) {
  const initiator = item.$meta.initiator;
  if (!initiator) return warnFeature("NoInitiator");
  const chosen = await chooseFrom(initiator.system.usableManeuvers, request, { item, data, confirm: "MERRITT_POW.Feature.Initiate" });
  if (!chosen) return false;
  let used = 0;
  for (const maneuver of chosen) {
    const result = await maneuver.use();
    if (result && !result.error) used += 1;
  }
  return used > 0;
}

export async function expendManeuvers(request, { item, data }) {
  const initiator = item.$meta.initiator;
  if (!initiator) return warnFeature("NoInitiator") || null;
  const chosen = await chooseFrom(initiator.system.expendableManeuvers, request, { item, data, confirm: "MERRITT_POW.Feature.Expend" });
  if (!chosen) return null;
  await initiator.update({ "system.maneuvers.expended": [...new Set([...initiator._source.system.maneuvers.expended, ...chosen.map((maneuver) => maneuver.id)])] });
  return chosen;
}

function knownManeuvers(initiator) {
  const known = Object.values(initiator._source.system.maneuvers.known).flat();
  return known.map((id) => initiator.actor.items.get(id)).filter((maneuver) => maneuver?.type === MANEUVER_TYPE);
}

export async function expendWithheld(item) {
  const initiator = item.$meta.initiator;
  if (!initiator) return warnFeature("NoInitiator");
  const { readied, expended } = initiator._source.system.maneuvers;
  const withheld = readied.filter((id) => !initiator.system.grantedIds.includes(id));
  await initiator.update({ "system.maneuvers.granted.current": [...readied], "system.maneuvers.expended": [...new Set([...expended, ...withheld])] });
  return true;
}

export async function expendHeld(item) {
  const initiator = item.$meta.initiator;
  if (!initiator) return warnFeature("NoInitiator") || null;
  const held = initiator.system.expendableManeuvers;
  await initiator.update({ "system.maneuvers.expended": [...new Set([...initiator._source.system.maneuvers.expended, ...held.map((maneuver) => maneuver.id)])] });
  return held;
}

export async function drawManeuvers(initiator, count = 1) {
  const { readied, granted } = initiator._source.system.maneuvers;
  let current = [...granted.current];
  let spent = initiator.system.expendedIds;
  const drawn = [];
  while (drawn.length < count) {
    let deck = readied.filter((id) => !current.includes(id));
    if (!deck.length) {
      if (!spent.length) break;
      deck = spent.filter((id) => readied.includes(id));
      current = current.filter((id) => !spent.includes(id));
      spent = [];
      if (!deck.length) break;
    }
    const id = deck[Math.floor(Math.random() * deck.length)];
    current.push(id);
    drawn.push(id);
  }
  await initiator.update({ "system.maneuvers.granted.current": current, "system.maneuvers.expended": spent });
  return drawn.map((id) => initiator.actor.items.get(id)).filter(Boolean);
}

export async function swapReadied({ max = 1, sameLevel = false }, { item, data }) {
  const initiator = item.$meta.initiator;
  if (!initiator) return warnFeature("NoInitiator");
  const count = Math.max(1, evaluate(max, data));
  let swapped = 0;
  while (swapped < count) {
    const { readied, granted } = initiator._source.system.maneuvers;
    const { expendedIds } = initiator.system;
    const known = knownManeuvers(initiator);
    const held = known.filter((maneuver) => readied.includes(maneuver.id) && !expendedIds.includes(maneuver.id));
    const others = known.filter((maneuver) => !readied.includes(maneuver.id) && (!sameLevel || held.some((other) => other.system.level >= maneuver.system.level)));
    if (!held.length || !others.length) return swapped > 0 || warnFeature("NoManeuver");
    const picked = await chooseManeuvers({ title: `${item.name} (${swapped + 1}/${count})`, confirm: "MERRITT_POW.Feature.Swap", choices: [
      { name: "lost", label: "MERRITT_POW.Feature.Unready", items: held },
      { name: "gained", label: "MERRITT_POW.Feature.Ready", items: others }
    ] });
    if (!picked) return swapped > 0;
    const [lost, gained] = [picked.lost, picked.gained].map((id) => initiator.actor.items.get(id));
    if (sameLevel && gained.system.level > lost.system.level) {
      warnFeature("LevelTooHigh", { name: gained.name, level: lost.system.level });
      continue;
    }
    const replace = (ids) => ids.map((id) => (id === lost.id ? gained.id : id));
    await initiator.update({ "system.maneuvers.readied": replace(readied), "system.maneuvers.granted.current": replace(granted.current) });
    swapped += 1;
  }
  return true;
}
