import { MODULE_ID } from "../settings.mjs";

const NAME = "Choose";
const SCRIPT = `if (action.name !== "${NAME}") return;\nshared.reject = true;\ngame.modules.get("${MODULE_ID}").api.openChoices(item);`;

export function chooseUpdate(item) {
  const { actions = {}, scriptCalls = {} } = item._source.system;
  const update = {};
  if (!Object.values(actions).some((action) => action.name === NAME)) {
    const id = foundry.utils.randomID();
    const type = "nonaction";
    update.actions = { [id]: { _id: id, name: NAME, activation: { type, unchained: { type } }, range: { units: "personal" }, target: { value: "you" } } };
  }
  if (!Object.values(scriptCalls).some((script) => script.category === "use" && script.value.includes("openChoices"))) {
    const id = foundry.utils.randomID(8);
    update.scriptCalls = { [id]: { _id: id, name: NAME, value: SCRIPT, category: "use" } };
  }
  return update;
}
