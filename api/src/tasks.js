/** Removes nothing yet: titles are returned as given. */
export function normaliseTitle(title) {
  return String(title);
}

/** How many tasks are not done yet. */
export function countOpen(tasks = []) {
  return tasks.filter((task) => task.status !== 'done').length;
}
