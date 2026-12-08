import { applyTheme, toggleDarkMode } from './theme.js';
import { requireAuth, logout } from './auth.js?v=2.0.0';
import {
  getCards,
  createCard,
  updateCard,
  deleteCard,
  getCategories,
  createCategory,
  updateCategory,
  deleteCategory
} from './firestore-service.js';
import { migrateFromGoogleSheets } from './migration.js?v=2.0.0';

applyTheme();

const loadingOverlay = document.getElementById('loadingOverlay');

// Local state for safe ID lookups without unsafe inline string escaping
let categoriesState = [];
let cardsState = [];
let editingContext = null; // { type: 'category' | 'card', id: string, currentName: string }
let isMigrating = false;

function toggleLoading(show) {
  if (!loadingOverlay) return;
  if (show) {
    loadingOverlay.classList.remove('opacity-0', 'pointer-events-none');
  } else {
    loadingOverlay.classList.add('opacity-0', 'pointer-events-none');
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const categoryIcons = {
  'อาหาร': 'fa-utensils',
  'Food': 'fa-utensils',
  'Dining': 'fa-utensils',
  'เดินทาง': 'fa-car',
  'Transport': 'fa-car',
  'Travel': 'fa-car',
  'ช้อปปิ้ง': 'fa-bag-shopping',
  'Shopping': 'fa-bag-shopping',
  'บันเทิง': 'fa-gamepad',
  'Entertainment': 'fa-gamepad',
  'ที่พัก': 'fa-house',
  'Housing': 'fa-house',
  'Rent': 'fa-house',
  'สุขภาพ': 'fa-heart-pulse',
  'Health': 'fa-heart-pulse',
  'รายได้': 'fa-money-bill-wave',
  'Income': 'fa-money-bill-wave'
};

function getIconForCategory(category) {
  return categoryIcons[category] || 'fa-tag';
}

function updateCategoryDOM(categories) {
  categoriesState = Array.isArray(categories) ? categories : [];
  const categoryList = document.getElementById('categoryList');
  const categoryCountBadge = document.getElementById('categoryCountBadge');

  if (categoryCountBadge) {
    categoryCountBadge.textContent = `${categoriesState.length} รายการ`;
  }

  if (!categoryList) return;

  if (categoriesState.length === 0) {
    categoryList.innerHTML =
      '<div class="text-center py-8 text-xs text-slate-400 font-medium">ยังไม่มีหมวดหมู่</div>';
    return;
  }

  categoryList.innerHTML = categoriesState
    .map((c) => {
      const icon = getIconForCategory(c.name);
      const safeId = escapeHtml(c.id || '');
      const safeName = escapeHtml(c.name || '');
      return `
        <div class="flex justify-between items-center gap-2 bg-surface-0/70 hover:bg-surface-2 transition-all duration-200 px-4 py-3 sm:px-5 sm:py-3.5 rounded-2xl group border border-slate-border/50 hover:border-mint/30">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-8 h-8 rounded-xl bg-surface-2 group-hover:bg-mint/10 text-mint flex items-center justify-center text-xs transition-colors flex-shrink-0 border border-slate-border/50">
              <i class="fa-solid ${icon}"></i>
            </div>
            <span class="text-xs sm:text-sm font-bold text-white truncate">${safeName}</span>
          </div>
          <div class="flex items-center gap-1 flex-shrink-0">
            <button data-action="edit" data-type="category" data-id="${safeId}" type="button" title="แก้ไขชื่อหมวดหมู่"
              class="text-xs font-bold text-slate-400 hover:text-mint transition-colors px-2.5 py-1.5 rounded-xl hover:bg-mint-dim cursor-pointer flex items-center gap-1">
              <i class="fa-solid fa-pen-to-square text-xs"></i>
              <span class="hidden sm:inline">แก้ไข</span>
            </button>
            <button data-action="delete" data-type="category" data-id="${safeId}" type="button" title="ลบหมวดหมู่"
              class="text-xs font-bold text-slate-400 hover:text-coral transition-colors px-2.5 py-1.5 rounded-xl hover:bg-coral-dim cursor-pointer flex items-center gap-1">
              <i class="fa-solid fa-trash-can text-xs"></i>
              <span class="hidden sm:inline">ลบ</span>
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

function updateCardDOM(cards) {
  cardsState = Array.isArray(cards) ? cards : [];
  const cardList = document.getElementById('cardList');
  const cardCountBadge = document.getElementById('cardCountBadge');

  if (cardCountBadge) {
    cardCountBadge.textContent = `${cardsState.length} ใบ`;
  }

  if (!cardList) return;

  if (cardsState.length === 0) {
    cardList.innerHTML =
      '<div class="text-center py-8 text-xs text-slate-400 font-medium">ยังไม่มีข้อมูลบัตร</div>';
    return;
  }

  cardList.innerHTML = cardsState
    .map((c) => {
      const safeId = escapeHtml(c.id || '');
      const safeName = escapeHtml(c.name || '');
      return `
        <div class="flex justify-between items-center gap-2 bg-surface-0/70 hover:bg-surface-2 transition-all duration-200 px-4 py-3 sm:px-5 sm:py-3.5 rounded-2xl group border border-slate-border/50 hover:border-indigo-400/30">
          <div class="flex items-center gap-3 min-w-0">
            <div class="w-8 h-8 rounded-xl bg-surface-2 group-hover:bg-indigo-500/10 text-indigo-400 flex items-center justify-center text-xs transition-colors flex-shrink-0 border border-slate-border/50">
              <i class="fa-solid fa-credit-card"></i>
            </div>
            <span class="text-xs sm:text-sm font-bold text-white truncate">${safeName}</span>
          </div>
          <div class="flex items-center gap-1 flex-shrink-0">
            <button data-action="edit" data-type="card" data-id="${safeId}" type="button" title="แก้ไขชื่อบัตร"
              class="text-xs font-bold text-slate-400 hover:text-indigo-300 transition-colors px-2.5 py-1.5 rounded-xl hover:bg-indigo-500/15 cursor-pointer flex items-center gap-1">
              <i class="fa-solid fa-pen-to-square text-xs"></i>
              <span class="hidden sm:inline">แก้ไข</span>
            </button>
            <button data-action="delete" data-type="card" data-id="${safeId}" type="button" title="ลบบัตร"
              class="text-xs font-bold text-slate-400 hover:text-coral transition-colors px-2.5 py-1.5 rounded-xl hover:bg-coral-dim cursor-pointer flex items-center gap-1">
              <i class="fa-solid fa-trash-can text-xs"></i>
              <span class="hidden sm:inline">ลบ</span>
            </button>
          </div>
        </div>
      `;
    })
    .join('');
}

async function renderLists(showOverlay = false) {
  if (showOverlay) toggleLoading(true);
  try {
    const [categories, cards] = await Promise.all([getCategories(), getCards()]);
    updateCategoryDOM(categories);
    updateCardDOM(cards);
  } catch (error) {
    console.error('[Manage] Error loading lists from Firestore:', error);
    showToast(error?.message || 'ไม่สามารถโหลดข้อมูลได้', 'error');
  } finally {
    if (showOverlay) toggleLoading(false);
  }
}

async function addItem(type) {
  const inputId = type === 'category' ? 'newCategory' : 'newCard';
  const inputElem = document.getElementById(inputId);
  const name = inputElem?.value.trim() || '';

  if (!name) {
    showToast('กรุณาระบุชื่อที่ต้องการเพิ่ม', 'error');
    return;
  }

  toggleLoading(true);
  try {
    if (type === 'category') {
      await createCategory({ name });
    } else {
      await createCard({ name });
    }
    if (inputElem) inputElem.value = '';
    showToast('เพิ่มข้อมูลเรียบร้อยแล้ว!');
    await renderLists(false);
  } catch (error) {
    console.error('[Manage] Failed to create item:', error);
    showToast(error?.message || 'เกิดข้อผิดพลาดในการเพิ่มข้อมูล', 'error');
  } finally {
    toggleLoading(false);
  }
}

async function deleteItemById(type, id) {
  const list = type === 'category' ? categoriesState : cardsState;
  const target = list.find((item) => item.id === id);
  const displayName = target?.name || id;

  if (!id) {
    showToast('ไม่พบรหัสรายการที่ต้องการลบ', 'error');
    return;
  }

  if (!confirm(`ยืนยันการลบ "${displayName}" ?`)) return;

  toggleLoading(true);
  try {
    if (type === 'category') {
      await deleteCategory(id);
    } else {
      await deleteCard(id);
    }
    showToast('ลบข้อมูลเรียบร้อยแล้ว');
    await renderLists(false);
  } catch (error) {
    console.error('[Manage] Failed to delete item:', error);
    showToast(error?.message || 'เกิดข้อผิดพลาดในการลบข้อมูล', 'error');
  } finally {
    toggleLoading(false);
  }
}

// ==========================================
// Edit (Rename) Modal
// ==========================================

function openEditModal(type, id) {
  const list = type === 'category' ? categoriesState : cardsState;
  const target = list.find((item) => item.id === id);
  if (!target) {
    showToast('ไม่พบรายการที่ต้องการแก้ไข', 'error');
    return;
  }

  editingContext = { type, id: target.id, currentName: target.name };

  const modal = document.getElementById('editItemModal');
  const modalCard = document.getElementById('editModalCard');
  const titleEl = document.getElementById('editModalTitle');
  const subtitleEl = document.getElementById('editModalSubtitle');
  const iconBoxEl = document.getElementById('editModalIconBox');
  const inputEl = document.getElementById('editItemName');

  if (type === 'category') {
    if (titleEl) titleEl.textContent = 'แก้ไขชื่อหมวดหมู่';
    if (subtitleEl) subtitleEl.textContent = 'Rename Expense Category';
    if (iconBoxEl) {
      iconBoxEl.className = 'w-9 h-9 rounded-xl bg-mint/10 text-mint flex items-center justify-center text-sm';
    }
  } else {
    if (titleEl) titleEl.textContent = 'แก้ไขชื่อบัตรเครดิต / บัญชี';
    if (subtitleEl) subtitleEl.textContent = 'Rename Card / Account';
    if (iconBoxEl) {
      iconBoxEl.className =
        'w-9 h-9 rounded-xl bg-indigo-500/10 text-indigo-400 flex items-center justify-center text-sm';
    }
  }

  if (inputEl) {
    inputEl.value = target.name || '';
  }

  if (modal) {
    modal.classList.remove('opacity-0', 'pointer-events-none');
    modal.setAttribute('aria-hidden', 'false');
  }
  if (modalCard) {
    modalCard.classList.remove('scale-95');
    modalCard.classList.add('scale-100');
  }

  setTimeout(() => {
    inputEl?.focus();
    inputEl?.select();
  }, 50);
}

function closeEditModal() {
  editingContext = null;
  const modal = document.getElementById('editItemModal');
  const modalCard = document.getElementById('editModalCard');

  if (modal) {
    modal.classList.add('opacity-0', 'pointer-events-none');
    modal.setAttribute('aria-hidden', 'true');
  }
  if (modalCard) {
    modalCard.classList.remove('scale-100');
    modalCard.classList.add('scale-95');
  }
}

async function handleSaveEdit(e) {
  e.preventDefault();
  if (!editingContext) return;

  const inputEl = document.getElementById('editItemName');
  const newName = inputEl?.value.trim() || '';

  if (!newName) {
    showToast('กรุณาระบุชื่อใหม่', 'error');
    return;
  }

  if (newName === editingContext.currentName) {
    closeEditModal();
    return;
  }

  const { type, id } = editingContext;
  toggleLoading(true);
  try {
    if (type === 'category') {
      await updateCategory(id, { name: newName });
    } else {
      await updateCard(id, { name: newName });
    }
    closeEditModal();
    showToast('แก้ไขชื่อเรียบร้อยแล้ว!');
    await renderLists(false);
  } catch (error) {
    console.error('[Manage] Failed to update item:', error);
    showToast(error?.message || 'เกิดข้อผิดพลาดในการแก้ไขข้อมูล', 'error');
  } finally {
    toggleLoading(false);
  }
}

// ==========================================
// One-Time Google Sheets Migration UI
// ==========================================

function appendMigrationLog(message) {
  const logEl = document.getElementById('migrationLog');
  const progressText = document.getElementById('migrationProgressText');

  if (progressText) {
    progressText.textContent = message;
  }

  if (logEl) {
    const time = new Date().toLocaleTimeString('th-TH', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit'
    });
    const line = document.createElement('div');
    line.textContent = `[${time}] ${message}`;
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }
}

function renderMigrationSummary(result) {
  const summaryContainer = document.getElementById('migrationSummary');
  const cardsContainer = document.getElementById('migrationSummaryCards');
  const errorsBox = document.getElementById('migrationErrorsBox');
  const errorsTitle = document.getElementById('migrationErrorsTitle');
  const errorsList = document.getElementById('migrationErrorsList');

  if (!summaryContainer || !cardsContainer) return;

  const stats = [
    {
      label: 'บัตรเครดิต (Cards)',
      icon: 'fa-credit-card',
      color: 'text-indigo-400',
      added: result.cards?.added ?? 0,
      skipped: result.cards?.skipped ?? 0
    },
    {
      label: 'หมวดหมู่ (Categories)',
      icon: 'fa-tags',
      color: 'text-mint',
      added: result.categories?.added ?? 0,
      skipped: result.categories?.skipped ?? 0
    },
    {
      label: 'ค่าใช้จ่ายคงที่ (FixedCosts)',
      icon: 'fa-calendar-check',
      color: 'text-amber-400',
      added: result.fixedCosts?.added ?? 0,
      skipped: result.fixedCosts?.skipped ?? 0
    },
    {
      label: 'รายการใช้จ่าย (Transactions)',
      icon: 'fa-receipt',
      color: 'text-sky-400',
      added: result.transactions?.added ?? 0,
      skipped: result.transactions?.skipped ?? 0
    }
  ];

  cardsContainer.innerHTML = stats
    .map(
      (s) => `
      <div class="bg-surface-0/80 border border-slate-border/60 rounded-2xl p-4">
        <div class="flex items-center gap-2 text-xs font-bold text-slate-300 mb-2.5">
          <i class="fa-solid ${s.icon} ${s.color}"></i>
          <span class="truncate">${escapeHtml(s.label)}</span>
        </div>
        <div class="flex items-baseline justify-between gap-2">
          <div>
            <div class="text-xl font-extrabold text-mint leading-none">+${s.added}</div>
            <div class="text-[10px] text-slate-400 font-semibold mt-1">เพิ่มใหม่</div>
          </div>
          <div class="text-right">
            <div class="text-sm font-bold text-slate-300 leading-none">${s.skipped}</div>
            <div class="text-[10px] text-slate-400 font-semibold mt-1">ข้าม (ซ้ำ/ว่าง)</div>
          </div>
        </div>
      </div>
    `
    )
    .join('');

  const errors = Array.isArray(result.errors) ? result.errors : [];
  if (errors.length > 0 && errorsBox && errorsList) {
    if (errorsTitle) {
      errorsTitle.textContent = `พบข้อผิดพลาด ${errors.length} รายการ`;
    }
    errorsList.innerHTML = errors.map((err) => `<li>${escapeHtml(err)}</li>`).join('');
    errorsBox.classList.remove('hidden');
  } else if (errorsBox) {
    errorsBox.classList.add('hidden');
  }

  summaryContainer.classList.remove('hidden');
}

async function handleStartMigration() {
  if (isMigrating) return;

  const confirmed = confirm(
    'ยืนยันการนำเข้าข้อมูลทั้งหมด (Cards, Categories, FixedCosts, Data) จาก Google Sheets เข้าสู่ Firebase Firestore?\n\nระบบจะข้ามข้อมูลที่มีอยู่แล้วโดยอัตโนมัติ ไม่สร้างข้อมูลซ้ำ'
  );
  if (!confirmed) return;

  isMigrating = true;

  const btn = document.getElementById('startMigrationBtn');
  const btnIcon = document.getElementById('migrationBtnIcon');
  const btnText = document.getElementById('migrationBtnText');
  const statusBox = document.getElementById('migrationStatusBox');
  const logEl = document.getElementById('migrationLog');
  const spinner = document.getElementById('migrationSpinner');
  const doneIcon = document.getElementById('migrationDoneIcon');
  const summaryContainer = document.getElementById('migrationSummary');

  if (btn) btn.disabled = true;
  if (btnIcon) btnIcon.className = 'fa-solid fa-spinner fa-spin text-xs';
  if (btnText) btnText.textContent = 'กำลังย้ายข้อมูล...';
  if (statusBox) statusBox.classList.remove('hidden');
  if (summaryContainer) summaryContainer.classList.add('hidden');
  if (logEl) logEl.innerHTML = '';
  if (spinner) spinner.classList.remove('hidden');
  if (doneIcon) doneIcon.classList.add('hidden');

  try {
    const result = await migrateFromGoogleSheets({
      onProgress: (msg) => appendMigrationLog(msg)
    });

    renderMigrationSummary(result);
    await renderLists(false);

    const totalAdded =
      (result.cards?.added || 0) +
      (result.categories?.added || 0) +
      (result.fixedCosts?.added || 0) +
      (result.transactions?.added || 0);

    if (result.errors?.length > 0) {
      showToast(`ย้ายข้อมูลเสร็จสิ้น (+${totalAdded} รายการ) แต่มีข้อผิดพลาด ${result.errors.length} รายการ`, 'error');
    } else {
      showToast(`ย้ายข้อมูลเสร็จสมบูรณ์! เพิ่มใหม่ทั้งหมด ${totalAdded} รายการ`);
    }
  } catch (error) {
    console.error('[Manage] Migration failed:', error);
    appendMigrationLog(`ข้อผิดพลาดร้ายแรง: ${error?.message || String(error)}`);
    showToast(error?.message || 'เกิดข้อผิดพลาดระหว่างการย้ายข้อมูล', 'error');
  } finally {
    isMigrating = false;
    if (btn) btn.disabled = false;
    if (btnIcon) btnIcon.className = 'fa-solid fa-database text-xs';
    if (btnText) btnText.textContent = 'เริ่มย้ายข้อมูลเข้า Firestore';
    if (spinner) spinner.classList.add('hidden');
    if (doneIcon) doneIcon.classList.remove('hidden');
  }
}

// ==========================================
// Toast Notification
// ==========================================

let toastTimer = null;

function showToast(message, type = 'success') {
  const toast = document.getElementById('toast');
  const toastMsg = document.getElementById('toastMessage');
  const toastIcon = document.getElementById('toastIcon');

  if (!toast || !toastMsg) return;

  toastMsg.textContent = message;

  if (type === 'error') {
    toast.classList.remove('border-l-mint');
    toast.classList.add('border-l-coral');
    if (toastIcon) toastIcon.className = 'fa-solid fa-circle-exclamation text-coral';
  } else {
    toast.classList.add('border-l-mint');
    toast.classList.remove('border-l-coral');
    if (toastIcon) toastIcon.className = 'fa-solid fa-circle-check text-mint';
  }

  toast.classList.remove('opacity-0', '-translate-y-10');
  toast.classList.add('opacity-100', 'translate-y-0');

  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toast.classList.add('opacity-0', '-translate-y-10');
    toast.classList.remove('opacity-100', 'translate-y-0');
  }, 3500);
}

// ==========================================
// Event Wiring & Initialization
// ==========================================

function bindEvents() {
  document.getElementById('themeLabel')?.addEventListener('click', toggleDarkMode);
  document.getElementById('logoutBtn')?.addEventListener('click', logout);

  document.getElementById('addCategoryBtn')?.addEventListener('click', () => addItem('category'));
  document.getElementById('addCardBtn')?.addEventListener('click', () => addItem('card'));

  document.getElementById('newCategory')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addItem('category');
    }
  });

  document.getElementById('newCard')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      addItem('card');
    }
  });

  // Event delegation for Edit & Delete buttons on Categories and Cards
  const handleListClick = (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const { action, type, id } = btn.dataset;
    if (action === 'edit') {
      openEditModal(type, id);
    } else if (action === 'delete') {
      deleteItemById(type, id);
    }
  };

  document.getElementById('categoryList')?.addEventListener('click', handleListClick);
  document.getElementById('cardList')?.addEventListener('click', handleListClick);

  // Edit modal events
  document.getElementById('editItemForm')?.addEventListener('submit', handleSaveEdit);
  document.getElementById('cancelEditBtn')?.addEventListener('click', closeEditModal);
  document.getElementById('closeEditModalBtn')?.addEventListener('click', closeEditModal);
  document.getElementById('editItemModal')?.addEventListener('click', (e) => {
    if (e.target.id === 'editItemModal') {
      closeEditModal();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && editingContext) {
      closeEditModal();
    }
  });

  // Migration button
  document.getElementById('startMigrationBtn')?.addEventListener('click', handleStartMigration);
}

// Preserve global helpers for backward compatibility
window.logout = logout;
window.addItem = addItem;

async function initManagePage() {
  bindEvents();

  const user = await requireAuth();
  if (!user) return;

  await renderLists(false);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initManagePage);
} else {
  initManagePage();
}
