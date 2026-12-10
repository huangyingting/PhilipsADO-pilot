import { expect, test } from '@playwright/test';

// Checks the E2E toolchain itself: the browser starts, renders a page and responds to
// input. It needs no environment, so the E2E job proves something on every run.
test('the browser renders a page and responds to input', { tag: '@smoke' }, async ({ page }) => {
  await page.setContent(`
    <form>
      <label>Task <input name="title"></label>
      <button>Add</button>
    </form>
    <ul aria-label="Tasks"></ul>
    <script>
      document.querySelector('form').addEventListener('submit', (event) => {
        event.preventDefault();
        const item = document.createElement('li');
        item.textContent = event.target.title.value;
        document.querySelector('ul').append(item);
      });
    </script>`);

  await page.getByLabel('Task', { exact: true }).fill('Write the release notes');
  await page.getByRole('button', { name: 'Add' }).click();

  await expect(page.getByRole('list', { name: 'Tasks' }).getByRole('listitem')).toHaveText(['Write the release notes']);
});
