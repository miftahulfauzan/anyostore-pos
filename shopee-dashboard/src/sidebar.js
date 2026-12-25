const $ = (selector) => document.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const PALETTE_KEY = 'shopee_dashboard_palette';
const PALETTES = ['paper', 'denim', 'sage', 'clay'];
const VIEW_GROUP = {
  omnichannel: 'workspace', tasks: 'workspace', finance: 'workspace',
  orders: 'workspace', inbox: 'workspace', health: 'workspace',
  promos: 'workspace', ads: 'workspace', affiliate: 'workspace', video: 'workspace',
  products: 'workspace', titles: 'workspace',
  overview: 'workspace', tiktok: 'workspace',
};

function goToView(view) {
  const nav = document.querySelector(`.sidebar .nav-item[data-view="${view}"]`);
  if (nav) nav.click();
}

function currentView() {
  return document.querySelector('.sidebar .nav-item.active[data-view]')?.dataset.view || 'tasks';
}

function activateGroup() {
  // Semua grup menu ditampilkan sekaligus (navigasi utama + alat & pengaturan).
  $$('.flyout-group[data-rail-panel]').forEach((panel) => panel.classList.add('active'));
}

function setActiveMobileTab(view) {
  $$('.mobile-tab[data-mobile-view]').forEach((tab) => {
    tab.classList.toggle('active', tab.dataset.mobileView === view);
  });
  $$('.mobile-sheet-item[data-sheet-view]').forEach((item) => {
    item.classList.toggle('active', item.dataset.sheetView === view);
  });
  const more = $('#mobile-more-button');
  if (more) more.classList.toggle('active', !['tasks', 'orders', 'inbox', 'products'].includes(view));
}

function closeSheet() {
  const sheet = $('#mobile-sheet');
  const backdrop = $('#mobile-sheet-backdrop');
  if (sheet) sheet.hidden = true;
  if (backdrop) backdrop.hidden = true;
  document.body.classList.remove('sheet-open');
  const more = $('#mobile-more-button');
  if (more) more.classList.remove('active');
  setActiveMobileTab(currentView());
}

function openSheet() {
  const sheet = $('#mobile-sheet');
  const backdrop = $('#mobile-sheet-backdrop');
  if (!sheet || !backdrop) return;
  populateSheet();
  sheet.hidden = false;
  backdrop.hidden = false;
  document.body.classList.add('sheet-open');
  const more = $('#mobile-more-button');
  if (more) more.classList.add('active');
}

function populateSheet() {
  const navContainer = $('#mobile-sheet-nav');
  const toolsContainer = $('#mobile-sheet-tools');
  if (!navContainer || !toolsContainer) return;

  navContainer.innerHTML = '';
  $$('.flyout-group[data-rail-panel]').forEach((panel) => {
    const group = panel.dataset.railPanel;
    if (group === 'tools') return;
    const makeButton = (item) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `mobile-sheet-item${item.classList.contains('owner-only') ? ' owner-only' : ''}${item.classList.contains('active') ? ' active' : ''}`;
      button.dataset.sheetView = item.dataset.view;
      const labelSpan = document.createElement('span');
      labelSpan.textContent = item.querySelector('.nav-label')?.textContent.trim() || item.textContent.trim();
      button.appendChild(labelSpan);
      const badge = item.querySelector('.nav-badge');
      if (badge && !badge.hidden && badge.textContent.trim()) {
        const count = document.createElement('span');
        count.className = 'mobile-sheet-count';
        count.textContent = badge.textContent.trim();
        button.appendChild(count);
      }
      button.addEventListener('click', () => {
        goToView(item.dataset.view);
        closeSheet();
      });
      return button;
    };
    let currentHeading = '';
    let grid = null;
    const pushSection = (label) => {
      const section = document.createElement('section');
      const heading = document.createElement('p');
      heading.className = 'mobile-sheet-group-label';
      heading.textContent = label;
      grid = document.createElement('div');
      grid.className = 'mobile-sheet-grid';
      section.append(heading, grid);
      navContainer.appendChild(section);
    };
    const walk = (node) => {
      for (const child of node.children) {
        if (child.classList.contains('nav-group-label')) {
          currentHeading = child.textContent.trim() || 'Menu';
          pushSection(currentHeading);
          continue;
        }
        if (child.matches('.nav-item[data-view]')) {
          if (!grid) pushSection(currentHeading || 'Menu');
          grid.appendChild(makeButton(child));
          continue;
        }
        if (child.tagName === 'DETAILS' || child.tagName === 'DIV') {
          const nestedList = child.querySelector('.nav-more-list');
          if (nestedList) {
            walk(nestedList);
          } else if (child.children.length) {
            walk(child);
          }
        }
      }
    };
    walk(panel);
  });

  toolsContainer.innerHTML = '';
  const tools = $$('.sidebar-account .nav-action');
  if (tools.length) {
    const section = document.createElement('section');
    const heading = document.createElement('p');
    heading.className = 'mobile-sheet-group-label';
    heading.textContent = 'Alat & pengaturan';
    const grid = document.createElement('div');
    grid.className = 'mobile-sheet-grid';
    for (const tool of tools) {
      if (tool.hidden) continue;
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `mobile-sheet-item${tool.classList.contains('owner-only') ? ' owner-only' : ''}${tool.classList.contains('nav-action-danger') ? ' danger' : ''}`;
      button.textContent = tool.textContent.trim();
      button.addEventListener('click', () => {
        closeSheet();
        document.getElementById(tool.id)?.click();
      });
      grid.appendChild(button);
    }
    section.append(heading, grid);
    toolsContainer.appendChild(section);
  }
}

function applyPalette(name) {
  const palette = PALETTES.includes(name) ? name : 'paper';
  document.documentElement.dataset.palette = palette;
  try { localStorage.setItem(PALETTE_KEY, palette); } catch { /* abaikan */ }
  for (const select of [$('#theme-palette-select'), $('#theme-palette-select-mobile')]) {
    if (select) select.value = palette;
  }
}

$$('.mobile-tab[data-mobile-view]').forEach((tab) => {
  tab.addEventListener('click', () => goToView(tab.dataset.mobileView));
});

$('#mobile-more-button')?.addEventListener('click', () => {
  const sheet = $('#mobile-sheet');
  if (sheet?.hidden) openSheet();
  else closeSheet();
});
$('#mobile-sheet-close')?.addEventListener('click', closeSheet);
$('#mobile-sheet-backdrop')?.addEventListener('click', closeSheet);
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape' && !$('#mobile-sheet')?.hidden) closeSheet();
});

for (const select of [$('#theme-palette-select'), $('#theme-palette-select-mobile')]) {
  select?.addEventListener('change', () => applyPalette(select.value));
}

window.addEventListener('pos-view-change', (event) => {
  const view = event.detail;
  activateGroup(VIEW_GROUP[view] || 'workspace');
  setActiveMobileTab(view);
  if (!$('#mobile-sheet')?.hidden) closeSheet();
});

window.addEventListener('pos-dashboard-shown', () => {
  populateSheet();
  const view = currentView();
  activateGroup(VIEW_GROUP[view] || 'workspace');
  setActiveMobileTab(view);
});

applyPalette(localStorage.getItem(PALETTE_KEY) || 'paper');
populateSheet();
const initialView = currentView();
activateGroup(VIEW_GROUP[initialView] || 'workspace');
setActiveMobileTab(initialView);
