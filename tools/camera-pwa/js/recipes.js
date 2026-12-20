import { cloneGrade } from './photo.js';
import { readJson, writeJson } from '../../../shared/game-storage.js';

const RECIPE_KEY = 'trueview_recipes_v1';
export const MAX_RECIPES = 8;

export function loadRecipes() {
  const raw = readJson(RECIPE_KEY, null, { silent: true });
  if (!Array.isArray(raw)) return [];
  return raw.slice(0, MAX_RECIPES)
    .filter((r) => r && typeof r.name === 'string' && typeof r.lookId === 'string')
    .map((r) => ({ name: r.name.slice(0, 18), lookId: r.lookId, grade: cloneGrade(r.grade) }));
}

export function saveRecipes(list) {
  writeJson(RECIPE_KEY, list.slice(0, MAX_RECIPES), { silent: true });
}
