import { CONTENT_CATEGORIES } from '@shared/constants';
import type { ContentCategory } from '@shared/types';

/**
 * Prompt guidance per category. To add a category: add it to `ContentCategory` and
 * `CONTENT_CATEGORIES` (shared), describe it here, and add fallback entries in fallback.ts.
 */
export const CATEGORY_GUIDE: Record<ContentCategory, string> = {
  everyday: 'Everyday household or personal objects (e.g. umbrella, toothbrush, remote control).',
  food: 'Foods, dishes, snacks and drinks; Taiwanese food is welcome alongside international dishes.',
  animals: 'Animals of any kind: pets, wild animals, sea creatures, insects, birds.',
  geography: 'Countries, cities, regions and well-known towns, in Taiwan or abroad.',
  transport: 'Ground and water transportation: vehicles, transit systems, ways of getting around.',
  aviation: 'Aviation and air travel: aircraft, airports, airline jobs, things on a plane, flying experiences.',
  technology: 'Technology: gadgets, apps, digital concepts, inventions, internet culture.',
  entertainment: 'Entertainment: leisure activities, games, shows, performances, amusement-park rides (no real person names).',
  school: 'School life in Taiwan: events, places on campus, subjects, people and routines.',
  places: 'Kinds of places and venues people visit (e.g. night market, library, gym).',
  occupations: 'Jobs and professions.',
  nature: 'Nature: weather, plants, landscapes, natural phenomena, space.',
  abstract: 'Abstract concepts, feelings, values and habits (e.g. friendship, procrastination, nostalgia).',
  unusual: 'Unexpected, quirky or unusual objects that are still widely recognisable (e.g. bubble wrap, a time capsule).',
};

const ORDER = CONTENT_CATEGORIES.map((c) => c.id);

/**
 * Build a category plan for a game: every selected category is used before any repeats,
 * and the same category never appears twice in a row.
 */
export function planCategories(selected: ContentCategory[], count: number, random = Math.random): ContentCategory[] {
  const pool = selected.length ? [...new Set(selected)] : [...ORDER];
  const plan: ContentCategory[] = [];
  while (plan.length < count) {
    const cycle = shuffle([...pool], random);
    if (plan.length && cycle.length > 1 && cycle[0] === plan[plan.length - 1]) {
      [cycle[0], cycle[cycle.length - 1]] = [cycle[cycle.length - 1], cycle[0]];
    }
    plan.push(...cycle);
  }
  return plan.slice(0, count);
}

export function shuffle<T>(arr: T[], random = Math.random): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}
