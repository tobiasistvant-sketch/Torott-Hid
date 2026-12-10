const { test, expect } = require('@playwright/test');
const engine = require('../js/engine.js');
const story = require('../js/story.js');
const adaptations = require('../js/adaptations.js');
const KEY = engine.STORAGE_KEY;
const main = page => page.locator('#main-content');
const action = (page, name) => page.locator(`[data-action="${name}"]`);
const previous = page => action(page, 'screen-back');
const forward = page => action(page, 'screen-forward');
const target = page => page.locator('#debug-target');
const saved = page => page.evaluate(key => JSON.parse(sessionStorage.getItem(key)), KEY);

async function phase(page, view, scene) {
  await expect(main(page)).toHaveAttribute('data-view', view);
  await expect(main(page)).toHaveAttribute('data-scene', String(scene));
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}
async function begin(page) {
  await page.goto('/');
  await phase(page, 'start', 0);
  await action(page, 'start').click();
  await phase(page, 'scene', 0);
  await action(page, 'next').click();
  await phase(page, 'scene', 1);
}
async function select(page, scene, choice) {
  await phase(page, 'scene', scene);
  await page.locator('#choice-' + choice).click();
  await phase(page, 'feedback', scene);
}
async function advance(page, scene, choice) {
  await select(page, scene, choice);
  await action(page, 'next').click();
  await phase(page, scene === 6 ? 'ending' : 'scene', scene + 1);
}
async function rewindToChoice(page, scene) {
  for (let tries = 0; tries < 40; tries++) {
    if (await main(page).getAttribute('data-view') === 'scene' && await main(page).getAttribute('data-scene') === String(scene)) return;
    await page.goBack();
  }
  throw new Error('A megtekintett döntési képernyő nem érhető el visszalépéssel.');
}

test('Normál módban a fejlesztői vezérlők rejtettek, a célparaméter önmagában nem ugrat át jelenetet', async ({ page }) => {
  await page.goto('/?target=6');
  await phase(page, 'start', 0);
  await expect(previous(page)).toBeHidden();
  await expect(forward(page)).toBeHidden();
  await expect(target(page)).toBeHidden();
  await action(page, 'start').click();
  await phase(page, 'scene', 0);
  await expect(previous(page)).toBeHidden();
  await action(page, 'next').click();
  await phase(page, 'scene', 1);
  await expect(action(page, 'next')).toHaveCount(0);
  expect((await saved(page)).decisions).toEqual({});
});

test('A fejlesztői nyilak döntés előtt is a szomszédos jelenetre visznek', async ({ page }) => {
  await page.goto('/?debug=1');
  await phase(page, 'start', 0);
  await expect(previous(page)).toHaveText('← Előző jelenet');
  await expect(forward(page)).toHaveText('Következő jelenet →');
  await expect(previous(page)).toBeDisabled();
  await forward(page).click();
  await phase(page, 'scene', 0);
  await forward(page).click();
  await phase(page, 'scene', 1);
  await forward(page).click();
  await phase(page, 'scene', 2);
  await previous(page).click();
  await phase(page, 'scene', 1);
  await target(page).selectOption('6');
  await phase(page, 'scene', 6);
  await expect(main(page).locator('.choice-card:enabled').first()).toBeVisible();
  await previous(page).click();
  await phase(page, 'scene', 5);
  await forward(page).click();
  await phase(page, 'scene', 6);
  await forward(page).click();
  await phase(page, 'ending', 7);
  await expect(main(page)).toHaveAttribute('data-ending', 'R1');
});

test('A fejlesztői célválasztó mind az öt befejezést és a közös reflexiót közvetlenül megnyitja', async ({ page }) => {
  await page.goto('/?debug=1&target=R3');
  await phase(page, 'ending', 7);
  await expect(main(page)).toHaveAttribute('data-ending', 'R3');
  for (const ending of ['R1', 'R2', 'R3', 'R4', 'R5']) {
    await target(page).selectOption(ending);
    await phase(page, 'ending', 7);
    await expect(main(page)).toHaveAttribute('data-ending', ending);
    await expect(main(page).getByRole('button', { name: 'Tovább a visszajelzéshez' })).toBeVisible();
  }
  await target(page).selectOption('reflection');
  await phase(page, 'reflection-feedback', 7);
  await expect(main(page).getByRole('heading', { name: 'Visszajelzés', exact: true })).toBeVisible();
  await expect(forward(page)).toBeDisabled();
  await page.reload();
  await phase(page, 'reflection-feedback', 7);
  await page.goto('/?debug=1&target=reflection&ending=R3');
  await phase(page, 'reflection-feedback', 7);
});

test('A fejlesztői reflexió nem küldhet és nem változtatja meg a normál munkamenetet', async ({ page, context }) => {
  await context.route(/^https:\/\/script\.google(?:usercontent)?\.com\//, route => route.abort());
  await page.addInitScript(() => {
    window.feedbackFetchAttempts = 0;
    const fetch = window.fetch;
    window.fetch = (...args) => {
      if (String(args[0]).startsWith('https://script.google')) window.feedbackFetchAttempts++;
      return fetch(...args);
    };
  });
  await begin(page);
  await select(page, 1, 'B');
  const normal = page.url();
  const storageSnapshot = () => page.evaluate(() => Object.entries(sessionStorage).sort());
  const original = await storageSnapshot();
  await page.goto('/?debug=1&target=reflection&ending=R3');
  await phase(page, 'reflection-feedback', 7);
  for (const field of await main(page).getByRole('textbox').all()) await field.fill('Fejlesztői próba');
  const submit = main(page).getByRole('button', { name: 'Válaszok beküldése' });
  await expect(submit).toBeDisabled();
  await main(page).locator('form').evaluate(form => form.requestSubmit());
  expect(await page.evaluate(() => window.feedbackFetchAttempts)).toBe(0);
  await target(page).selectOption('2');
  await phase(page, 'scene', 2);
  expect(await storageSnapshot()).toEqual(original);
  await page.goto(normal);
  await phase(page, 'feedback', 1);
  expect((await saved(page)).decisions).toEqual({ 1: 'B' });
});

test('A kért teljes navigációs próba: 0 → 1 → vissza → előre, A helyett B, majd újratöltés', async ({ page }) => {
  await begin(page);
  const choiceScreen = await saved(page);
  await page.goBack();
  await phase(page, 'scene', 0);
  await page.goForward();
  await phase(page, 'scene', 1);
  expect(await saved(page)).toEqual(choiceScreen);
  await select(page, 1, 'A');
  await expect(main(page).locator('.comic-image')).toHaveAttribute('src', 'design/references/Iskolai folyosói titokdráma.png');
  await page.goBack();
  await phase(page, 'scene', 1);
  await select(page, 1, 'B');
  await expect(main(page).locator('.comic-image')).toHaveAttribute('src', /01B_elvonulas_kovetkezmeny\.webp$/);
  const changed = await saved(page);
  expect(changed.decisions).toEqual({ 1: 'B' });
  await page.reload();
  await phase(page, 'feedback', 1);
  await expect(main(page).locator('.comic-image')).toHaveAttribute('src', /01B_elvonulas_kovetkezmeny\.webp$/);
  expect(await saved(page)).toEqual(changed);
});

test('Egy korai új döntés eldobja az elhagyott jövő döntéseit, közzétételeit és visszavonását', async ({ page }) => {
  await begin(page);
  const route = ['A', 'B', 'D', 'A', 'D'];
  for (let number = 1; number <= 5; number++) await advance(page, number, route[number - 1]);
  await expect(action(page, 'correct')).toHaveCount(0);
  expect((await saved(page)).corrected).toBe(false);
  await advance(page, 6, 'D');
  await expect(main(page)).toHaveAttribute('data-ending', 'R5');
  await rewindToChoice(page, 1);
  await select(page, 1, 'B');
  const changed = await saved(page);
  expect(changed.decisions).toEqual({ 1: 'B' });
  expect(changed.publications).toEqual({});
  expect(changed.corrected).toBe(false);
  await action(page, 'next').click();
  await phase(page, 'scene', 2);
  const before = adaptations.blocksForScene(await saved(page), story, engine).find(block => block.id === 's2-pause');
  expect(before).toBeTruthy();
  await expect(main(page).locator('.story-block:visible').filter({ hasText: before.text })).toHaveCount(1);
  await expect(main(page)).not.toContainText('A folyosón mindenki felénk fordult.');
  await page.reload();
  expect((await saved(page)).decisions).toEqual({ 1: 'B' });
});

test('A visszalépéskor végzett újratöltés megőrzi a későbbi, már bejárt képernyőket is', async ({ page }) => {
  await begin(page);
  await advance(page, 1, 'B');
  await advance(page, 2, 'B');
  const latest = await saved(page);
  await page.goBack();
  await phase(page, 'feedback', 2);
  const feedback = await saved(page);
  await page.goBack();
  await phase(page, 'scene', 2);
  const middle = await saved(page);
  await page.reload();
  await phase(page, 'scene', 2);
  expect(await saved(page)).toEqual(middle);
  await page.goForward();
  await phase(page, 'feedback', 2);
  expect(await saved(page)).toEqual(feedback);
  await page.goForward();
  await phase(page, 'scene', 3);
  expect(await saved(page)).toEqual(latest);
});

test('A böngésző Vissza és Előre az újratöltés és az A → B ágváltás után is helyes állapotot állít vissza', async ({ page }) => {
  await begin(page);
  await advance(page, 1, 'A');
  await page.goBack();
  await phase(page, 'feedback', 1);
  expect((await saved(page)).decisions[1]).toBe('A');
  await page.goBack();
  await phase(page, 'scene', 1);
  expect((await saved(page)).decisions).toEqual({});
  await page.goForward();
  await phase(page, 'feedback', 1);
  await page.goBack();
  await phase(page, 'scene', 1);
  await select(page, 1, 'B');
  await page.reload();
  await phase(page, 'feedback', 1);
  await page.goBack();
  await phase(page, 'scene', 1);
  await page.goForward();
  await phase(page, 'feedback', 1);
  expect((await saved(page)).decisions).toEqual({ 1: 'B' });
});

test('Az ismételt újratöltés nem duplázza meg a böngésző történeti előzményeit', async ({ page }) => {
  await begin(page);
  await advance(page, 1, 'A');
  const historyLength = await page.evaluate(() => history.length);
  for (let number = 0; number < 3; number++) {
    await page.reload();
    await phase(page, 'scene', 2);
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
  }
  await page.goBack();
  await phase(page, 'feedback', 1);
  await page.goBack();
  await phase(page, 'scene', 1);
});

test('A régi formátumú, csak aktuális állapotot tartalmazó mentésből is visszaléphető a történet', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(key => sessionStorage.setItem(key, JSON.stringify({
    version: 1, view: 'scene', scene: 2, decisions: { 1: 'B' }, publications: {}, corrected: false
  })), KEY);
  await page.goto('/?legacy-navigation-test=1');
  await phase(page, 'scene', 2);
  await page.goBack();
  await phase(page, 'feedback', 1);
  await page.goBack();
  await phase(page, 'scene', 1);
  await page.goForward();
  await phase(page, 'feedback', 1);
  expect((await saved(page)).decisions).toEqual({ 1: 'B' });
});

test('A történet kezdetén túli böngésző-Vissza ténylegesen elhagyhatja az oldalt', async ({ page }) => {
  await page.goto('/README.md?outside-navigation-test=1');
  const outside = page.url();
  await page.goto('/?finite-navigation-test=1');
  await phase(page, 'start', 0);
  await action(page, 'start').click();
  await action(page, 'next').click();
  await phase(page, 'scene', 1);
  await page.goBack();
  await phase(page, 'scene', 0);
  await page.goBack();
  await phase(page, 'start', 0);
  await page.goBack();
  await expect(page).toHaveURL(outside);
  await page.goForward();
  await phase(page, 'start', 0);
});

test('A fejlesztői navigáció a böngésző History API-jának tiltásakor is működik', async ({ page }) => {
  await page.addInitScript(() => {
    for (const name of ['pushState', 'replaceState', 'go', 'back', 'forward']) {
      Object.defineProperty(History.prototype, name, { configurable: true, value() { throw new DOMException('blocked', 'SecurityError'); } });
    }
  });
  await page.goto('/?debug=1&target=1');
  await phase(page, 'scene', 1);
  await forward(page).click();
  await phase(page, 'scene', 2);
  await previous(page).click();
  await phase(page, 'scene', 1);
  await target(page).selectOption('R2');
  await phase(page, 'ending', 7);
  await expect(main(page)).toHaveAttribute('data-ending', 'R2');
});

test('Tiltott munkamenettároló esetén is használható a memóriában vezetett vissza- és előrelépés', async ({ page }) => {
  await page.addInitScript(() => Object.defineProperty(window, 'sessionStorage', { get() { throw new Error('blocked'); } }));
  await begin(page);
  await expect(page.locator('#storage-note')).toBeVisible();
  await select(page, 1, 'A');
  await page.goBack();
  await phase(page, 'scene', 1);
  await page.goForward();
  await phase(page, 'feedback', 1);
  await page.goBack();
  await select(page, 1, 'B');
  await expect(main(page).locator('.comic-image')).toHaveAttribute('src', /01B_elvonulas_kovetkezmeny\.webp$/);
});

test('Sérült mentéskor a régi böngésző- vagy navigációs előzmény nem rejti el az újrakezdés jelzését', async ({ page }) => {
  await begin(page);
  await select(page, 1, 'A');
  await page.evaluate(key => sessionStorage.setItem(key, '{broken'), KEY);
  await page.reload();
  await phase(page, 'start', 0);
  await expect(page.locator('#storage-note')).toBeVisible();
  await expect(page.locator('#storage-note')).toContainText('A korábbi mentés nem volt olvasható.');
  expect(await saved(page)).toEqual(engine.createState());
});

test('A képregény nagyítása és bezárása nem változtatja meg a képernyőtörténetet', async ({ page }) => {
  await begin(page);
  await select(page, 1, 'A');
  await page.goBack();
  await phase(page, 'scene', 1);
  const before = await saved(page);
  const historyLength = await page.evaluate(() => history.length);
  const opener = action(page, 'open-comic');
  await opener.click();
  await expect(page.locator('#comic-dialog')).toBeVisible();
  await action(page, 'comic-zoom-in').click();
  await action(page, 'close-comic').click();
  await expect(page.locator('#comic-dialog')).not.toBeVisible();
  await expect(opener).toBeFocused();
  expect(await saved(page)).toEqual(before);
  expect(await page.evaluate(() => history.length)).toBe(historyLength);
  await page.goForward();
  await phase(page, 'feedback', 1);
  expect((await saved(page)).decisions[1]).toBe('A');
});

test('Az újrajátszás és az újratöltés után régi böngészőbejegyzés sem éleszti fel az elhagyott döntéseket', async ({ page }) => {
  await begin(page);
  await select(page, 1, 'A');
  await page.evaluate(() => sessionStorage.setItem('other-app-test', 'preserve'));
  await action(page, 'restart').first().click();
  await page.locator('#reset-dialog button[value="restart"]').click();
  await phase(page, 'start', 0);
  await page.reload();
  await phase(page, 'start', 0);
  expect(await saved(page)).toEqual(engine.createState());
  expect(await page.evaluate(() => sessionStorage.getItem('other-app-test'))).toBe('preserve');
  await page.goBack();
  await phase(page, 'start', 0);
  expect(await saved(page)).toEqual(engine.createState());
});

test('Az elhagyott A ág régi böngészőbejegyzései nem élednek fel a játékbeli B ágváltás után', async ({ page }) => {
  await page.goto('/README.md?abandoned-branch-sentinel=1');
  const outside = page.url();
  await begin(page);
  await advance(page, 1, 'A');
  await page.goBack();
  await phase(page, 'feedback', 1);
  await page.goBack();
  await phase(page, 'scene', 1);
  await select(page, 1, 'B');
  const historyLength = await page.evaluate(() => history.length);
  let exited = false;
  for (let steps = 0; steps < 15; steps++) {
    await page.goBack();
    expect(await page.evaluate(() => history.length)).toBe(historyLength);
    if (page.url() === outside) { exited = true; break; }
    expect((await saved(page)).decisions[1]).not.toBe('A');
    await expect(main(page).locator('.comic-image[src$="Iskolai folyosói titokdráma.png"]')).toHaveCount(0);
  }
  expect(exited, 'A véges böngésző-előzményből ki lehessen lépni a játékot megelőző oldalra.').toBe(true);
});
