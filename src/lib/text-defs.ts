/** Texts for the "Old network" daily text queue. {first} is replaced with the contact's first name. */
export const TEXT_DAILY_GOAL = 15;

export const TEXT_OWNER =
  "Hey {first}, it's Hunter Mauro, it's been a while! I started an AI agency that helps business owners and side hustlers use AI to save time and get more customers. If you or anyone you know wants to grow a business and doesn't know where to start with AI, I'd love to help. Either way, hope you're doing great!";

export const TEXT_REFERRAL =
  "Hey {first}, Hunter Mauro here, hope life's treating you well! I just started an AI agency that helps small business owners and side hustlers use AI to grow. Do you know anyone with a business who wants to scale and isn't sure where to start with AI? I'd appreciate an intro!";

export function fillText(tpl: string, first: string) {
  return tpl.replace(/\{first\}/g, first && first !== "there" ? first : "there");
}

export function hasTag(tags: string | null, tag: string) {
  return (tags ?? "").split(",").some((t) => t.trim().toLowerCase() === tag);
}
export function addTag(tags: string | null, tag: string) {
  const list = (tags ?? "").split(",").map((t) => t.trim()).filter(Boolean);
  if (!list.some((t) => t.toLowerCase() === tag)) list.push(tag);
  return list.join(", ");
}
