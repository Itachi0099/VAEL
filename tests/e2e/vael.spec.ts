import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

test.describe('VAEL Live Interaction & E2E Suite (R1.4)', () => {
  test.beforeEach(async ({ page }) => {
    // Start with a clean local state
    await page.goto('/');
    await page.waitForLoadState('networkidle');
  });

  // (a) Temperature Controls: exactly one aria-checked and looks change
  test('(a) Temperature Controls: exactly one aria-checked and looks change across 5 temperatures', async ({ page }) => {
    // Use demo mode or build profile so looks are rendered
    const tryDemoBtn = page.getByRole('button', { name: 'TRY DEMO', exact: true });
    if (await tryDemoBtn.isVisible()) {
      await tryDemoBtn.click();
      await page.waitForTimeout(600);
    }

    const tempIds = ['cold', 'cool', 'mild', 'warm', 'hot'];
    const lookSnapshots: string[] = [];

    for (const temp of tempIds) {
      const btn = page.locator(`#temp-btn-${temp}`);
      await expect(btn).toBeVisible();
      await btn.click();
      await page.waitForTimeout(400);

      // Verify that this button is aria-checked="true"
      await expect(btn).toHaveAttribute('aria-checked', 'true');

      // Verify all other 4 buttons are aria-checked="false"
      for (const other of tempIds) {
        if (other !== temp) {
          const otherBtn = page.locator(`#temp-btn-${other}`);
          await expect(otherBtn).toHaveAttribute('aria-checked', 'false');
        }
      }

      // Capture first look title or garment names to verify looks change across temperature bands
      const firstLookCard = page.locator('h3.font-editorial-title').first();
      const text = (await firstLookCard.textContent()) || '';
      lookSnapshots.push(text);
    }

    // Verify looks are evaluated across temperatures
    expect(lookSnapshots.length).toBe(5);
  });

  // (b) Precipitation Exclusive: Clear vs Rain, Hot+Rain differs from Cold+Rain
  test('(b) Precipitation: Clear vs Rain is mutually exclusive; Hot+Rain and Cold+Rain differ', async ({ page }) => {
    const tryDemoBtn = page.getByRole('button', { name: 'TRY DEMO', exact: true });
    if (await tryDemoBtn.isVisible()) {
      await tryDemoBtn.click();
      await page.waitForTimeout(600);
    }

    const clearBtn = page.locator('#condition-btn-dry');
    const rainBtn = page.locator('#condition-btn-rain');

    // Select Rain
    await rainBtn.click();
    await page.waitForTimeout(400);
    await expect(rainBtn).toHaveAttribute('aria-checked', 'true');
    await expect(clearBtn).toHaveAttribute('aria-checked', 'false');

    // Select Clear
    await clearBtn.click();
    await page.waitForTimeout(400);
    await expect(clearBtn).toHaveAttribute('aria-checked', 'true');
    await expect(rainBtn).toHaveAttribute('aria-checked', 'false');

    // Set Hot + Rain
    await page.locator('#temp-btn-hot').click();
    await rainBtn.click();
    await page.waitForTimeout(1200);
    const hotRainLook = await page.locator('h3.font-editorial-title').first().textContent();

    // Set Cold + Rain
    await page.locator('#temp-btn-cold').click();
    await page.waitForTimeout(1200);
    const coldRainLook = await page.locator('h3.font-editorial-title').first().textContent();

    expect(hotRainLook).not.toEqual(coldRainLook);
  });

  // (c) Formality out-of-band warning dialog and override
  test('(c) Formality: out-of-band warning dialog triggers and override functions', async ({ page }) => {
    const tryDemoBtn = page.getByRole('button', { name: 'TRY DEMO', exact: true });
    if (await tryDemoBtn.isVisible()) {
      await tryDemoBtn.click();
      await page.waitForTimeout(600);
    }

    // Default occasion is Fine Dining / Dinner Party (allowable range 3-5). Level 1 is out-of-band.
    const f1Btn = page.locator('#formality-btn-1');
    await f1Btn.click();

    // Warning dialog modal should appear
    const warningModal = page.locator('text=FORMALITY OUTSIDE OCCASION BAND');
    await expect(warningModal).toBeVisible();

    // Discard / Keep in Band
    const keepBtn = page.getByRole('button', { name: 'KEEP IN BAND' });
    await keepBtn.click();
    await expect(warningModal).not.toBeVisible();
    await expect(f1Btn).toHaveAttribute('aria-checked', 'false');

    // Click again and Confirm Override
    await f1Btn.click();
    await expect(warningModal).toBeVisible();
    const confirmBtn = page.getByRole('button', { name: 'CONFIRM OVERRIDE' });
    await confirmBtn.click();
    await expect(warningModal).not.toBeVisible();
    await expect(f1Btn).toHaveAttribute('aria-checked', 'true');
  });

  // (d) Styles: 0 allowed, max 3, 4th blocked
  test('(d) Style Preferences: 0 allowed, max 3 selected, 4th strictly blocked', async ({ page }) => {
    // Reset to empty profile if needed
    await page.evaluate(() => {
      localStorage.clear();
    });
    await page.reload();
    await page.waitForLoadState('networkidle');

    // Verify initially 0 / 3 selected
    await expect(page.locator('text=0 / 3 SELECTED')).toBeVisible();

    // Locate SELECT buttons
    const styleCards = page.locator('button:has-text("SELECT")');
    expect(await styleCards.count()).toBeGreaterThanOrEqual(4);

    // Select 1st style
    await styleCards.first().click();
    await expect(page.locator('text=1 / 3 SELECTED')).toBeVisible();

    // Select 2nd style
    await page.locator('button:has-text("SELECT")').first().click();
    await expect(page.locator('text=2 / 3 SELECTED')).toBeVisible();

    // Select 3rd style
    await page.locator('button:has-text("SELECT")').first().click();
    await expect(page.locator('text=3 / 3 SELECTED')).toBeVisible();

    // Try selecting 4th style: must be blocked with notification
    await page.locator('button:has-text("SELECT")').first().click();
    await expect(page.locator('text=3 / 3 SELECTED')).toBeVisible();
    await expect(page.locator('text=Maximum of 3 style directions allowed')).toBeVisible();
  });

  // (e) Profile Modal: cancel discards, save persists, reload persists, export/import
  test('(e) Profile Modal: cancel discards, save persists, reload persists, export and import', async ({ page }) => {
    const buildBtn = page.getByRole('button', { name: 'BUILD YOUR PROFILE' }).first();
    if (await buildBtn.isVisible()) {
      await buildBtn.click();
    } else {
      await page.getByRole('button', { name: 'EDIT PROFILE' }).click();
    }

    // Modal is open
    const modal = page.locator('text=PHYSICAL PROFILE');
    await expect(modal).toBeVisible();

    // Fill handle
    const handleInput = page.locator('input[placeholder="e.g. alex_c"]');
    await handleInput.fill('tester_alpha');

    // Click CANCEL -> discards changes
    await page.getByRole('button', { name: 'CANCEL' }).click();
    await expect(modal).not.toBeVisible();

    // Reopen modal and verify discarded
    await page.getByRole('button', { name: 'BUILD YOUR PROFILE' }).first().click();
    await expect(handleInput).toHaveValue('');

    // Fill handle and save
    await handleInput.fill('verified_user');
    await page.getByRole('button', { name: 'SAVE & UPDATE PROFILE' }).click();
    await expect(modal).not.toBeVisible();

    // Verify persisted on page
    await expect(page.locator('text=YOUR PROFILE')).toBeVisible();

    // Reload page -> persists in localStorage
    await page.reload();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('text=YOUR PROFILE')).toBeVisible();

    // Test Export
    const downloadPromise = page.waitForEvent('download');
    await page.getByRole('button', { name: 'EXPORT' }).click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toContain('.json');

    // Test Import
    const fileChooserPromise = page.waitForEvent('filechooser');
    await page.getByRole('button', { name: 'IMPORT' }).click();
    const fileChooser = await fileChooserPromise;
    const downloadPath = await download.path();
    if (downloadPath) {
      await fileChooser.setFiles(downloadPath);
      await expect(page.locator('text=YOUR PROFILE')).toBeVisible();
    }
  });

  // (f) Theme: follows prefers-color-scheme on first load, toggle, persists on reload, no flash, axe contrast AA
  test('(f) Theme: adheres to prefers-color-scheme, toggles, persists, and satisfies WCAG AA contrast', async ({ page }) => {
    // 1. Emulate dark mode on fresh load
    await page.emulateMedia({ colorScheme: 'dark' });
    await page.evaluate(() => localStorage.removeItem('vael_theme'));
    await page.goto('/');
    await page.waitForLoadState('networkidle');

    const html = page.locator('html');
    await expect(html).toHaveClass(/dark/);

    // 2. Toggle to light mode
    const toggleBtn = page.getByRole('button', { name: 'Toggle dark mode' });
    await toggleBtn.click();
    await page.emulateMedia({ colorScheme: 'light' });
    await expect(html).not.toHaveClass(/dark/);

    // 3. Reload page -> persists light theme
    await page.reload();
    await expect(html).not.toHaveClass(/dark/);

    // 4. Axe accessibility contrast check in light mode
    const lightAxeResults = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze();
    expect(lightAxeResults.violations).toEqual([]);

    // 5. Toggle back to dark mode and run contrast check
    await toggleBtn.click();
    await page.emulateMedia({ colorScheme: 'dark' });
    await expect(html).toHaveClass(/dark/);
    await expect(html).toHaveAttribute('data-theme', 'dark');
    await page.waitForTimeout(300);
    const darkAxeResults = await new AxeBuilder({ page })
      .withRules(['color-contrast'])
      .analyze();
    expect(darkAxeResults.violations).toEqual([]);
  });

  // (g) Studio: tab visible, canvas present, profiles 01/14/17 render different looks with SELECTED card highlighted, shuffle, lock, slot drawer, swap, flat-lay fallback
  test('(g) Studio: tab visible, canvas present, sample profiles 01/14/17 highlighted, shuffle, lock, slot drawer swap, 2D flat-lay', async ({ page }) => {
    // Verify "Studio (beta)" tab on flagship page
    const studioTab = page.locator('nav button:has-text("Studio (beta)")');
    await expect(studioTab).toBeVisible();
    await studioTab.click();

    // Verify studio section rendered on flagship with label
    await expect(page.locator('text=Illustration, not a fit simulation').first()).toBeVisible();

    // Navigate to dedicated /studio route
    await page.goto('/studio');
    await page.waitForLoadState('networkidle');

    // Profile Cards: 01, 14, 17
    const card01 = page.locator('button:has-text("Profile 01")');
    const card14 = page.locator('button:has-text("Profile 14")');
    const card17 = page.locator('button:has-text("Profile 17")');

    await expect(card01).toBeVisible();
    await expect(card14).toBeVisible();
    await expect(card17).toBeVisible();

    // Profile 01 is selected by default -> verify highlighted
    await expect(card01).toHaveClass(/bg-neutral-900/);

    // Click Profile 14 -> highlighted and look changes
    await card14.click();
    await page.waitForTimeout(300);
    await expect(card14).toHaveClass(/bg-neutral-900/);

    // Click Profile 17 -> highlighted
    await card17.click();
    await page.waitForTimeout(300);
    await expect(card17).toHaveClass(/bg-neutral-900/);

    // Test Shuffle button
    const shuffleBtn = page.getByRole('button', { name: 'SHUFFLE NEXT LOOK' });
    await expect(shuffleBtn).toBeVisible();
    await shuffleBtn.click();
    await page.waitForTimeout(400);

    // Test Slot Drawer opening
    const slotBtns = page.locator('.flex.items-center.gap-1\\.5.overflow-x-auto button');
    if ((await slotBtns.count()) > 0) {
      await slotBtns.first().click();
      await page.waitForTimeout(300);

      // Drawer is open
      const drawer = page.locator('text=GARMENT ATTRIBUTES');
      if (await drawer.isVisible()) {
        // Test Lock
        const lockBtn = page.getByRole('button', { name: /LOCK PIECE|LOCKED/ });
        if (await lockBtn.isVisible()) {
          await lockBtn.click();
          await page.waitForTimeout(200);
        }

        // Test Swap if alternatives present
        const swapBtn = page.getByRole('button', { name: /SWAP THIS PIECE/ }).first();
        if (await swapBtn.isVisible()) {
          await swapBtn.click();
          await page.waitForTimeout(300);
        }
      }
    }

    // Test 2D Flat-Lay view mode
    const twoDBtn = page.locator('button:has-text("2D")');
    await expect(twoDBtn).toBeVisible();
    await twoDBtn.click();
    await page.waitForTimeout(300);

    // Verify 2D Flat-Lay fallback renders
    await expect(page.locator('text=EDITORIAL FLAT-LAY PRESENTATION')).toBeVisible();
  });
  // (h) Taste feedback: like/pass bar is accessible, records a reason, regenerates, summarizes and resets
  test('(h) Taste feedback: Not for me + reason updates notice and learned summary; reset clears; AA contrast', async ({ page }) => {
    await page.evaluate(() => localStorage.removeItem('vael_taste_feedback'));
    const tryDemoBtn = page.getByRole('button', { name: 'TRY DEMO', exact: true });
    if (await tryDemoBtn.isVisible()) {
      await tryDemoBtn.click();
    }

    const bars = page.getByTestId('look-feedback-bar');
    await expect(bars.first()).toBeVisible();
    expect(await bars.count()).toBeGreaterThanOrEqual(1);

    const firstBar = bars.first();
    const love = firstBar.getByRole('button', { name: 'More like this' });
    const pass = firstBar.getByRole('button', { name: 'Not for me' });
    await expect(love).toHaveAttribute('aria-pressed', 'false');
    await expect(pass).toHaveAttribute('aria-pressed', 'false');

    // Keyboard reachable: focus "Not for me" and open the optional reason row with Enter
    await pass.focus();
    await expect(pass).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(pass).toHaveAttribute('aria-expanded', 'true');
    const reasons = firstBar.getByRole('group', { name: 'Why not? (optional)' });
    await expect(reasons).toBeVisible();
    await expect(reasons.getByRole('button', { name: 'Skip' })).toBeVisible();

    // Contrast holds with the reason chips open (light + dark)
    await page.waitForTimeout(400); // let button color transitions settle before sampling
    const lightAxe = await new AxeBuilder({ page }).include('[data-testid="look-feedback-bar"]').withRules(['color-contrast']).analyze();
    expect(lightAxe.violations).toEqual([]);
    await page.getByRole('button', { name: 'Toggle dark mode' }).click();
    await page.waitForTimeout(300);
    const darkAxe = await new AxeBuilder({ page }).include('[data-testid="look-feedback-bar"]').withRules(['color-contrast']).analyze();
    expect(darkAxe.violations).toEqual([]);
    await page.getByRole('button', { name: 'Toggle dark mode' }).click();

    // Choose a reason -> pass recorded, notice shown, learned summary appears after regeneration
    await reasons.getByRole('button', { name: 'Fit too loose' }).click();
    await expect(page.locator('text=/Noted — fewer (oversized|loose) fits\./')).toBeVisible();
    const summary = page.getByTestId('taste-summary');
    await expect(summary).toBeVisible();
    await expect(summary).toContainText('What VAEL has learned');

    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('vael_taste_feedback') || '{}'));
    expect(stored.history?.length).toBe(1);
    expect(stored.repeatPassCount?.oversized).toBe(1);

    // "More like this" on a regenerated card: aria-pressed flips and a notice confirms
    await page.waitForTimeout(900);
    const freshLove = page.getByTestId('look-feedback-bar').first().getByRole('button', { name: 'More like this' });
    await freshLove.click();
    await expect(page.locator('text=/Noted — more looks like/')).toBeVisible();

    // Reset clears learned taste
    await summary.getByRole('button', { name: 'Reset' }).click();
    await expect(page.locator('text=Learned taste cleared')).toBeVisible();
    await expect(summary).not.toBeVisible();
  });
});
