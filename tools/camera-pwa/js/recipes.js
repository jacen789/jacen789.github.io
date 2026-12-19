import { cloneGrade } from './photo.js';

const RECIPE_KEY = 'trueview_recipes_v1';
export const MAX_RECIPES = 8;

export function loadRecipes() {
  try {
    const raw = JSON.parse(localStorage.getItem(RECIPE_KEY));
    if (!Array.isArray(raw)) return [];
    return raw.slice(0, MAX_RECIPES).filter((r) => r && typeof r.name === 'string' && typeof r.lookId === 'string')
      .map((r) => ({ name: r.name.slice(0, 18), lookId: r.lookId, grade: cloneGrade(r.grade) }));
  } catch {
    return [];
  }
}

export function saveRecipes(list) {
  try {
    localStorage.setItem(RECIPE_KEY, JSON.stringify(list.slice(0, MAX_RECIPES)));
  } catch {
    // ignore storage failures in private browsing
  }
}
