// End-to-end coverage for the generated parts of the user group pages:
// src/components/UserGroup renders each group's leads grid and participation
// facts from data/user-groups.json, and no other route loads it. The data is
// rebuilt on a schedule by `npm run collect:user-groups`, so these cases pick
// a group and a lead from the data at run time rather than by name.
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { test, expect, waitForHydration } from '../tools/e2e-coverage.cjs';

const userGroups = JSON.parse(
  readFileSync(resolve('data/user-groups.json'), 'utf8'),
);

test.describe('user group pages', () => {
  for (const group of userGroups.groups) {
    test(`${group.slug} renders its leads and participation facts`, async ({
      page,
    }) => {
      await page.goto(`/community/user-groups/${group.slug}/`);
      await expect(page.getByRole('heading', { name: 'Leads' })).toBeVisible();

      const cards = page.getByRole('button', { name: /^Open .+ profile$/ });
      expect(await cards.count()).toBe(group.leads.length);

      const charter = page.getByRole('link', { name: 'group charter' });
      await expect(charter).toHaveAttribute('href', group.charter);
      await expect(
        page.getByRole('link', { name: 'End User TAB governance file' }),
      ).toHaveAttribute('href', userGroups.source);
    });
  }

  test('a lead card opens a dialog labelled with the group name', async ({
    page,
  }) => {
    const group = userGroups.groups.find((candidate) => candidate.leads.length);
    const [lead] = group.leads;
    await page.goto(`/community/user-groups/${group.slug}/`);
    const trigger = page.getByRole('button', {
      name: `Open ${lead.name} profile`,
    });
    await waitForHydration(trigger);
    await trigger.click();

    const dialog = page.getByRole('dialog');
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText(group.name)).toBeVisible();
    await expect(
      dialog.getByRole('heading', { name: lead.name }),
    ).toBeVisible();

    await dialog
      .getByRole('button', { name: `Close ${lead.name} profile` })
      .click();
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
  });
});
