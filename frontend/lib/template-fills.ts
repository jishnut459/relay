import type { Template } from "./api";
import { isFile } from "./whatsapp-template-files.ts";
import {
  contactNameFor,
  isPosition,
  languageLabel,
  renderedTemplate,
  templateExtraFields,
  templateMatches,
  templateValue,
  validTemplateValue,
} from "./whatsapp-templates.ts";
import { plainName, purposes } from "./whatsapp-template-rows.ts";

/** What someone typed into a template's gaps. Memory only: never stored. */
export type Fill = {
  values: Record<string, string>;
  /** Header and button values, keyed as the API expects. */
  extra: Record<string, string>;
  media?: string;
  /** The last attempt, until the server is known to have it. */
  sending?: { key: string; content: string };
};
/** One chat's templates. `open` is the one shown in place of the reply box. */
export type ChatFills = { open?: Template; fills: Record<string, Fill> };
/** Kept per chat, so that values never reach another customer. */
export type Fills = Record<string, ChatFills>;

const none: ChatFills = { fills: {} };

const content = ({ values, extra, media }: Fill) =>
  JSON.stringify([
    Object.entries(values).sort(),
    Object.entries(extra).sort(),
    media ?? "",
  ]);

/** Shows a template, with the customer's name filled in or earlier values kept. */
export function openTemplate(
  all: Fills,
  id: string,
  template: Template,
  customer: string,
): Fills {
  const chat = all[id] ?? none;
  const values: Record<string, string> = {};
  for (const field of template.parameters) {
    const name = contactNameFor(field, customer);
    if (name) values[field] = name;
  }
  const header = contactNameFor(template.header_parameter, customer);
  const fill = chat.fills[template.version] ?? {
    values,
    // The usual place can still be changed for this customer.
    extra: { ...template.usual_place, ...(header && { header }) },
  };
  return {
    ...all,
    [id]: {
      open: template,
      fills: { ...chat.fills, [template.version]: fill },
    },
  };
}

export const closeTemplate = (all: Fills, id: string): Fills =>
  all[id]?.open ? { ...all, [id]: { fills: all[id].fills } } : all;

function change(
  all: Fills,
  id: string,
  version: string,
  next: (fill: Fill) => Fill,
): Fills {
  const chat = all[id];
  const fill = chat?.fills[version];
  return fill
    ? {
        ...all,
        [id]: { ...chat, fills: { ...chat.fills, [version]: next(fill) } },
      }
    : all;
}

export const editFill = (
  all: Fills,
  id: string,
  version: string,
  part: Partial<Pick<Fill, "values" | "extra" | "media">>,
) =>
  change(all, id, version, (fill) => ({
    ...fill,
    media: part.media ?? fill.media,
    values: { ...fill.values, ...part.values },
    extra: { ...fill.extra, ...part.extra },
  }));

/** The earlier attempt's key while nothing has changed, or else a new one. */
export const fillKey = (fill: Fill): string =>
  fill.sending?.content === content(fill)
    ? fill.sending.key
    : crypto.randomUUID();

/** The key of an earlier attempt that may have arrived with other values. */
export const unsettledKey = (fill: Fill) =>
  fill.sending && fill.sending.content !== content(fill)
    ? fill.sending.key
    : undefined;

export const startFill = (
  all: Fills,
  id: string,
  version: string,
  key: string,
) =>
  change(all, id, version, (fill) => ({
    ...fill,
    sending: { key, content: content(fill) },
  }));

/**
 * Removes templates the server has, found by their keys. Values that were
 * changed since stay, as they may be meant for another message.
 */
export function acceptFills(
  all: Fills,
  id: string,
  keys: (string | null | undefined)[],
): Fills {
  let next = all;
  for (const [version, fill] of Object.entries(all[id]?.fills ?? {})) {
    if (!fill.sending || !keys.includes(fill.sending.key)) continue;
    if (unsettledKey(fill)) {
      next = change(next, id, version, (old) => ({
        ...old,
        sending: undefined,
      }));
      continue;
    }
    const { open, fills } = next[id];
    const rest = { ...fills };
    delete rest[version];
    next = {
      ...next,
      [id]: open?.version === version ? { fills: rest } : { open, fills: rest },
    };
  }
  return next;
}

/** Text for a gap, which holds one line. */
export const oneLine = (value: string) => value.replace(/[\r\n\t\0]+/g, " ");

/** Whether every gap is filled, and what else stops the message, if anything. */
export function fillState(template: Template, fill: Fill) {
  const complete =
    (!isFile(template.header_format) || !!fill.media) &&
    [
      ...template.parameters.map((field) => templateValue(fill.values, field)),
      ...templateExtraFields(template).map(({ key }) =>
        templateValue(fill.extra, key),
      ),
    ].every((value) => value.trim());
  const tooLong =
    Object.values({ ...fill.values, ...fill.extra }).some(
      (value) => value.trim() && !validTemplateValue(value),
    ) ||
    templateExtraFields(template).some(
      ({ key, max }) => [...templateValue(fill.extra, key)].length > max,
    ) ||
    new TextEncoder().encode(
      renderedTemplate(template, fill.values, fill.extra),
    ).length > 4096;
  const position = templateValue(fill.extra, "location.position");
  const lost =
    template.header_format === "LOCATION" &&
    !!position.trim() &&
    !isPosition(position);
  return {
    ready: complete && !tooLong && !lost,
    problem: tooLong
      ? "This message is too long. Shorten what you typed."
      : lost
        ? "Write the map position like 9.9312, 76.2673."
        : "",
  };
}

/** The fields of a message that sends this template. */
export const templateMessage = (template: Template, fill: Fill) => ({
  template: template.name,
  language: template.language,
  template_version: template.version,
  template_extra_values: fill.extra,
  media_id: fill.media,
  ...(template.parameter_format === "NAMED"
    ? { template_named_values: fill.values }
    : {
        template_values: template.parameters.map((field) => fill.values[field]),
      }),
});

const language = (template: Template) =>
  languageLabel(template.language).split(" · ")[0];

export type Choice = { template: Template; title: string; language: string };

/** Plain names, with the language only where a name has more than one. */
export function templateChoices(templates: Template[]): Choice[] {
  return templates.map((template) => ({
    template,
    title: plainName(template.name),
    language: templates.some(
      (other) => other !== template && other.name === template.name,
    )
      ? language(template)
      : "",
  }));
}

export const matchingChoices = (choices: Choice[], query: string) =>
  choices.filter(({ template }) => templateMatches(template, query));

export function groupChoices(choices: Choice[]) {
  return [...Object.entries(purposes), ["", "Other"]]
    .map(([purpose, label]) => ({
      label,
      choices: choices.filter(
        ({ template }) => (template.purpose ?? "") === purpose,
      ),
    }))
    .filter((group) => group.choices.length > 0);
}

/** The most-sent templates, then the first approved ones. */
export const suggestedChoices = (choices: Choice[]) =>
  [...choices]
    .sort((a, b) => (b.template.uses ?? 0) - (a.template.uses ?? 0))
    .slice(0, 3);

/** "2 days ago", for a last message that is at least a day old. */
export function lastWrote(at: string, now: number) {
  const hours = Math.floor((now - Date.parse(at)) / 3_600_000);
  return hours < 48
    ? `${hours} hours ago`
    : `${Math.floor(hours / 24)} days ago`;
}
