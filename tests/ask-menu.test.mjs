import assert from 'node:assert/strict';
import test from 'node:test';
import { existsSync } from 'node:fs';
import { askMenus, nextMenuState, visibleItems, SITE_LINKS } from '../src/ask/menu.mjs';
import { STARTERS } from '../src/ask/questions.mjs';

const PAGE = {
  '/': 'src/pages/index.astro',
  '/writing/': 'src/pages/writing/index.astro',
  '/projects/': 'src/pages/projects/index.astro',
  '/poetry/': 'src/pages/poetry/index.astro',
  '/speaking/': 'src/pages/speaking/index.astro',
  '/about/': 'src/pages/about.astro',
};

test('every menu item is a link or a button, and site pages exist', () => {
  const menus = askMenus(STARTERS);
  assert.deepEqual(menus.map(menu => menu.label), ['File', 'Edit', 'Graph', 'Help']);
  for (const menu of menus) {
    assert.ok(menu.items.length > 0, menu.label);
    for (const item of menu.items) {
      if (item.type === 'separator') continue;
      assert.ok(item.type === 'link' || item.type === 'button', item.label);
      if (item.type === 'link') {
        assert.ok(PAGE[item.href], item.href);
        assert.equal(existsSync(PAGE[item.href]), true, item.href);
      } else {
        assert.ok(item.action, item.label);
      }
    }
  }
  assert.deepEqual(SITE_LINKS.map(link => link.href), Object.keys(PAGE));
  const graph = menus.find(menu => menu.id === 'graph');
  assert.equal(graph.items[0].label, 'Entities & edges');
  assert.equal(graph.items[1].type, 'separator');
  assert.deepEqual(graph.items.filter(item => item.question).map(item => item.question), STARTERS);
});

test('each menu opens and closes from the keyboard and an outside click', () => {
  for (const id of ['file', 'edit', 'graph', 'help', 'menu-all']) {
    const opened = nextMenuState({ open: null, index: 0 }, { type: 'toggle', id });
    assert.equal(opened.open, id);
    assert.equal(nextMenuState(opened, { type: 'toggle', id }).open, null);
    assert.equal(nextMenuState(opened, { type: 'escape' }).open, null);
    assert.equal(nextMenuState(opened, { type: 'outside' }).open, null);
    const down = nextMenuState(opened, { type: 'down', count: 3 });
    assert.equal(down.index, 1);
    assert.equal(nextMenuState(down, { type: 'down', count: 3 }).index, 2);
    assert.equal(nextMenuState({ open: id, index: 0 }, { type: 'up', count: 3 }).index, 2);
    assert.equal(nextMenuState({ open: id, index: 2 }, { type: 'home', count: 3 }).index, 0);
    assert.equal(nextMenuState({ open: id, index: 0 }, { type: 'end', count: 3 }).index, 2);
  }
  assert.equal(nextMenuState({ open: null, index: 0 }, { type: 'down', count: 3 }).open, null);
});

test('copy answer link stays out of the menu until an answer has a link', () => {
  const edit = askMenus(['Show me leadership.']).find(menu => menu.id === 'edit');
  assert.deepEqual(visibleItems(edit.items).map(item => item.label), ['Clear chat']);
  assert.deepEqual(visibleItems(edit.items, { hasLink: true }).map(item => item.label), ['Clear chat', 'Copy answer link']);
});
