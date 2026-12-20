import { test, expect, login } from '../fixtures/app';

test('opens the mobile drawer, navigates, closes, and keeps zero horizontal overflow', async ({ app }) => {
  await login(app);

  await expect(app.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  const dashboardOverflow = await app.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(dashboardOverflow).toBe(true);

  const menuButton = app.getByRole('button', { name: 'Abrir menú' });
  await expect(menuButton).toBeVisible();
  await menuButton.click();

  const drawer = app.locator('aside.sidebar.open');
  await expect(drawer).toBeVisible();
  await drawer.getByRole('link', { name: /Configuración/ }).click();

  await expect(app.getByRole('heading', { level: 1, name: 'Configuración' })).toBeVisible();
  await expect(drawer).toHaveCount(0);

  const settingsOverflow = await app.evaluate(
    () => document.documentElement.scrollWidth <= document.documentElement.clientWidth,
  );
  expect(settingsOverflow).toBe(true);
});
