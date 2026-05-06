'use strict';

const STORAGE_KEY = 'promptlist_data';
const DATA_FILE = 'data/prompt_list_50_ver1.0.json';

let allPrompts = [];
let currentCategory = 'すべて';
let currentSearch = '';
let currentSort = 'default';
let editingId = null;
let toastTimer = null;

// ---- Data ----

async function initData() {
  const stored = await chrome.storage.local.get(STORAGE_KEY);
  if (stored[STORAGE_KEY] && stored[STORAGE_KEY].length > 0) {
    allPrompts = stored[STORAGE_KEY];
  } else {
    const url = chrome.runtime.getURL(DATA_FILE);
    const res = await fetch(url);
    const json = await res.json();
    allPrompts = json.prompts.map((p, i) => ({
      id: p.id,
      category: p.category,
      title: p.title,
      prompt: p.prompt,
      description: p.description || '',
      isFavorite: false,
      isPinned: false,
      createdAt: Date.now() - (json.prompts.length - i) * 1000,
    }));
    await saveData();
  }
  render();
}

async function saveData() {
  await chrome.storage.local.set({ [STORAGE_KEY]: allPrompts });
}

// ---- Render ----

function render() {
  renderTabs();
  renderList();
}

function getCategories() {
  const seen = new Set();
  const cats = [];
  for (const p of allPrompts) {
    if (!seen.has(p.category)) {
      seen.add(p.category);
      cats.push(p.category);
    }
  }
  return cats;
}

function renderTabs() {
  const tabsEl = document.getElementById('tabs');
  const categories = getCategories();
  const tabList = ['すべて', ...categories, 'お気に入り'];

  tabsEl.innerHTML = tabList
    .map(
      (cat) =>
        `<div class="tab${cat === currentCategory ? ' active' : ''}" data-category="${escHtml(cat)}">${escHtml(cat)}</div>`
    )
    .join('');

  tabsEl.querySelectorAll('.tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      currentCategory = tab.dataset.category;
      renderTabs();
      renderList();
    });
  });
}

function getFilteredSorted() {
  let list = [...allPrompts];

  if (currentCategory === 'お気に入り') {
    list = list.filter((p) => p.isFavorite);
  } else if (currentCategory !== 'すべて') {
    list = list.filter((p) => p.category === currentCategory);
  }

  if (currentSearch.trim()) {
    const q = currentSearch.toLowerCase();
    list = list.filter(
      (p) =>
        p.title.toLowerCase().includes(q) ||
        p.prompt.toLowerCase().includes(q) ||
        (p.description || '').toLowerCase().includes(q)
    );
  }

  if (currentSort === 'newest') {
    list = [...list].sort((a, b) => b.createdAt - a.createdAt);
  } else if (currentSort === 'favorites') {
    list = [...list].sort((a, b) => (b.isFavorite ? 1 : 0) - (a.isFavorite ? 1 : 0));
  }

  return list;
}

function renderList() {
  const container = document.getElementById('prompt-list');
  const list = getFilteredSorted();

  if (list.length === 0) {
    const msg =
      currentCategory === 'お気に入り'
        ? 'お気に入りはまだありません'
        : 'プロンプトが見つかりません';
    container.innerHTML = `<div class="empty-state">${escHtml(msg)}</div>`;
    return;
  }

  container.innerHTML = list.map((p) => buildCard(p)).join('');

  container.querySelectorAll('.btn-favorite').forEach((btn) => {
    btn.addEventListener('click', () => toggleFavorite(btn.dataset.id));
  });
  container.querySelectorAll('.btn-copy').forEach((btn) => {
    btn.addEventListener('click', () => copyPrompt(btn.dataset.id));
  });
  container.querySelectorAll('.btn-detail').forEach((btn) => {
    btn.addEventListener('click', () => toggleDetail(btn.dataset.id));
  });
  container.querySelectorAll('.btn-edit').forEach((btn) => {
    btn.addEventListener('click', () => openModal(btn.dataset.id));
  });
  container.querySelectorAll('.btn-delete').forEach((btn) => {
    btn.addEventListener('click', () => deletePrompt(btn.dataset.id));
  });
}

function buildCard(p) {
  const favClass = p.isFavorite ? ' active' : '';
  const favIcon = p.isFavorite ? '★' : '☆';

  return `
    <div class="prompt-card" data-id="${escHtml(p.id)}">
      <div class="card-main">
        <span class="card-title">${escHtml(p.title)}</span>
        <div class="card-actions">
          <button class="btn-icon btn-favorite${favClass}" data-id="${escHtml(p.id)}" title="お気に入り">${favIcon}</button>
          <button class="btn-icon btn-copy" data-id="${escHtml(p.id)}" title="コピー">⎘</button>
          <button class="btn-icon btn-detail" data-id="${escHtml(p.id)}" title="詳細">▾</button>
        </div>
      </div>
      <div class="card-detail" id="detail-${escHtml(p.id)}">
        <div class="detail-category">${escHtml(p.category)}</div>
        ${p.description ? `<p class="detail-description">${escHtml(p.description)}</p>` : ''}
        <div class="detail-prompt-label">プロンプト</div>
        <div class="detail-prompt-text">${escHtml(p.prompt)}</div>
        <div class="detail-actions">
          <button class="btn-edit" data-id="${escHtml(p.id)}">編集</button>
          <button class="btn-delete" data-id="${escHtml(p.id)}">削除</button>
        </div>
      </div>
    </div>
  `;
}

// ---- Actions ----

async function toggleFavorite(id) {
  const p = allPrompts.find((x) => x.id === id);
  if (!p) return;
  p.isFavorite = !p.isFavorite;
  await saveData();
  renderList();
  if (currentCategory === 'お気に入り') renderTabs();
}

async function copyPrompt(id) {
  const p = allPrompts.find((x) => x.id === id);
  if (!p) return;
  try {
    await navigator.clipboard.writeText(p.prompt);
    showToast('コピーしました');
  } catch {
    showToast('コピーに失敗しました');
  }
}

function toggleDetail(id) {
  const detail = document.getElementById(`detail-${id}`);
  const btn = document.querySelector(`.btn-detail[data-id="${id}"]`);
  if (!detail || !btn) return;
  detail.classList.toggle('open');
  btn.classList.toggle('open');
}

async function deletePrompt(id) {
  if (!confirm('このプロンプトを削除しますか？')) return;
  allPrompts = allPrompts.filter((p) => p.id !== id);
  await saveData();
  render();
  showToast('削除しました');
}

// ---- Modal ----

function openModal(id = null) {
  editingId = id;
  const overlay = document.getElementById('modal-overlay');
  const titleEl = document.getElementById('modal-title');

  if (id) {
    const p = allPrompts.find((x) => x.id === id);
    if (!p) return;
    titleEl.textContent = 'プロンプト編集';
    document.getElementById('form-title').value = p.title;
    document.getElementById('form-category').value = p.category;
    document.getElementById('form-prompt').value = p.prompt;
    document.getElementById('form-description').value = p.description || '';
  } else {
    titleEl.textContent = 'プロンプト追加';
    document.getElementById('form-title').value = '';
    document.getElementById('form-category').value = currentCategory !== 'すべて' && currentCategory !== 'お気に入り' ? currentCategory : '';
    document.getElementById('form-prompt').value = '';
    document.getElementById('form-description').value = '';
  }

  const datalist = document.getElementById('category-datalist');
  datalist.innerHTML = getCategories()
    .map((c) => `<option value="${escHtml(c)}">`)
    .join('');

  overlay.classList.add('open');
  document.getElementById('form-title').focus();
}

function closeModal() {
  document.getElementById('modal-overlay').classList.remove('open');
  editingId = null;
}

async function savePrompt() {
  const title = document.getElementById('form-title').value.trim();
  const category = document.getElementById('form-category').value.trim() || 'その他';
  const prompt = document.getElementById('form-prompt').value.trim();
  const description = document.getElementById('form-description').value.trim();

  if (!title || !prompt) {
    showToast('タイトルとプロンプトは必須です');
    return;
  }

  if (editingId) {
    const p = allPrompts.find((x) => x.id === editingId);
    if (p) {
      p.title = title;
      p.category = category;
      p.prompt = prompt;
      p.description = description;
    }
    showToast('更新しました');
  } else {
    allPrompts.push({
      id: `custom_${Date.now()}`,
      category,
      title,
      prompt,
      description,
      isFavorite: false,
      isPinned: false,
      createdAt: Date.now(),
    });
    showToast('追加しました');
  }

  await saveData();
  closeModal();
  render();
}

// ---- Toast ----

function showToast(msg) {
  const toast = document.getElementById('toast');
  toast.textContent = msg;
  toast.classList.add('show');
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('show'), 2000);
}

// ---- Util ----

function escHtml(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

// ---- Event Listeners ----

document.getElementById('search-input').addEventListener('input', (e) => {
  currentSearch = e.target.value;
  renderList();
});

document.getElementById('sort-select').addEventListener('change', (e) => {
  currentSort = e.target.value;
  renderList();
});

document.getElementById('btn-add').addEventListener('click', () => openModal());

document.getElementById('modal-close').addEventListener('click', closeModal);
document.getElementById('modal-cancel').addEventListener('click', closeModal);
document.getElementById('modal-save').addEventListener('click', savePrompt);

document.getElementById('modal-overlay').addEventListener('click', (e) => {
  if (e.target === document.getElementById('modal-overlay')) closeModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeModal();
});

// ---- Start ----

initData();
