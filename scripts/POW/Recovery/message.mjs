const HEALTH_AUDIENCE = "merritt-qol.healthLogAudience";

function hidesNpcs() {
  return game.settings.settings.has(HEALTH_AUDIENCE) && game.settings.get(...HEALTH_AUDIENCE.split(".")) !== "everyone";
}

function knownToPlayers(actor) {
  return game.users.some((user) => !user.isGM && actor.testUserPermission(user, "LIMITED"));
}

export function postRecovered(actor, maneuvers) {
  const names = maneuvers.map((maneuver) => foundry.utils.escapeHTML(maneuver.name)).join(", ");
  const { implementation } = ChatMessage;
  const data = {
    content: `<p>${game.i18n.format("MERRITT_POW.Recovery.Recovered", { names })}</p>`,
    speaker: implementation.getSpeaker({ actor, token: actor.token })
  };
  if (hidesNpcs() && !knownToPlayers(actor)) {
    data.whisper = game.users.filter((user) => user.isGM).map((user) => user.id);
    return implementation.create(data);
  }
  return implementation.create(data, { messageMode: game.settings.get("core", "messageMode"), chatBubble: false });
}
