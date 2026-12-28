import { ALLOW_ZERO_LEVEL_INITIATORS, DISCIPLINES, USE_STANCES, setting } from "../settings.mjs";
import { disciplineLabel } from "../Disciplines/import.mjs";
import { ACCESS_TYPES, ANIMUS_SOURCES, CLASS_FLAG, CLASS_LEVELS, MODULE_ID, classFlag } from "../InitiatorItems/data.mjs";

const ARCHETYPE_TAB_HOOK = "merritt-qol.registerArchetypeTabs";
const TEMPLATE = `modules/${MODULE_ID}/templates/archetype-tab.hbs`;

function archetypeTabContext({ item, editable }) {
  const flag = classFlag(item);
  const { added = [], removed = [] } = flag.disciplines ?? {};
  const base = `flags.${MODULE_ID}.${CLASS_FLAG}`;
  const levels = CLASS_LEVELS.filter((level) => level > 0 || setting(ALLOW_ZERO_LEVEL_INITIATORS));
  return {
    base,
    editable,
    useStances: setting(USE_STANCES),
    abilities: pf1.config.abilities,
    lost: !!flag.lost,
    modifier: flag.modifier ?? "",
    access: flag.access ?? "",
    accessTypes: Object.fromEntries(ACCESS_TYPES.map((type) => [type, `MERRITT_POW.Initiator.AccessTypes.${type}`])),
    animus: flag.animus ?? "",
    animusSources: Object.fromEntries(ANIMUS_SOURCES.map((source) => [source, `MERRITT_POW.Animus.Sources.${source}`])),
    disciplines: Object.fromEntries([...new Set([...(setting(DISCIPLINES) ?? []).map((discipline) => discipline.id), ...added, ...removed])].map((id) => [id, disciplineLabel(id)])),
    added,
    removed,
    rows: levels.map((level) => {
      const maneuvers = flag.level?.delta?.[level]?.maneuvers ?? {};
      return {
        level,
        path: `${base}.level.delta.${level}.maneuvers`,
        stances: maneuvers.stances ?? "",
        known: maneuvers.known ?? "",
        readied: maneuvers.readied ?? "",
        grantedInitial: maneuvers.granted?.initial ?? "",
        grantedTotal: maneuvers.granted?.total ?? ""
      };
    })
  };
}

export function listenForArchetypeTabs() {
  Hooks.once(ARCHETYPE_TAB_HOOK, ({ register }) => register({
    id: MODULE_ID,
    label: "MERRITT_POW.ArchetypeTab.Label",
    template: TEMPLATE,
    context: archetypeTabContext
  }));
}
