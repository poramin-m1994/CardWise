import { applyTheme, toggleDarkMode } from './theme.js';
import { requireAuth, logout } from './auth.js?v=2.0.0';
import {
    getFixedCosts,
    createFixedCost,
    updateFixedCost,
    deleteFixedCost,
    getCards,
    getTransactions
} from './firestore-service.js';
import { beToIsoDate, isoToBeDate, todayBeDate } from './dto/index.js';

document.getElementById('themeLabel')?.addEventListener('click', toggleDarkMode);
document.getElementById('logoutBtn')?.addEventListener('click', logout);
window.logout = logout;

// Apply theme immediately to avoid flash
applyTheme();

const loadingOverlay = document.getElementById('loadingOverlay');

function toggleLoading(show) {
    if (!loadingOverlay) return;
    if (show) {
        loadingOverlay.classList.remove('opacity-0', 'pointer-events-none');
    } else {
        loadingOverlay.classList.add('opacity-0', 'pointer-events-none');
    }
}

let cachedCards = [];
let cachedFixedCosts = [];
let cachedTransactions = [];
let currentFilter = 'all';
let currentSearch = '';
let toastTimer = null;

/**
 * Escape HTML special characters for safe template rendering
 */
function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

/**
 * Format currency helper
 */
function formatMoney(amount) {
    const num = parseFloat(amount) || 0;
    return '฿' + num.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/**
 * Populate a card <select> element with available cards
 */
function populateCardSelect(select, cards, selectedValue = '') {
    if (!select) return;

    if (!Array.isArray(cards) || cards.length === 0) {
        select.innerHTML = '<option value="" class="bg-surface-1 text-white">ไม่มีข้อมูลบัตร (กรุณาเพิ่มในหน้าจัดการ)</option>';
        if (selectedValue) {
            const fallbackOpt = document.createElement('option');
            fallbackOpt.value = selectedValue;
            fallbackOpt.textContent = selectedValue;
            fallbackOpt.className = 'bg-surface-1 text-white';
            select.appendChild(fallbackOpt);
            select.value = selectedValue;
        }
        return;
    }

    select.innerHTML = '<option value="" class="bg-surface-1 text-white">เลือกบัตรที่ต้องการผูก</option>';
    const seen = new Set();

    cards.forEach(c => {
        const cardName = (c.name || '').trim();
        if (!cardName || seen.has(cardName)) return;
        seen.add(cardName);

        const opt = document.createElement('option');
        opt.value = cardName;
        opt.textContent = cardName;
        opt.className = 'bg-surface-1 text-white';
        select.appendChild(opt);
    });

    // Preserve existing card value on edit if card was later renamed/deleted
    if (selectedValue && !seen.has(selectedValue)) {
        const legacyOpt = document.createElement('option');
        legacyOpt.value = selectedValue;
        legacyOpt.textContent = selectedValue;
        legacyOpt.className = 'bg-surface-1 text-white';
        select.appendChild(legacyOpt);
    }

    if (selectedValue) {
        select.value = selectedValue;
    }
}

/**
 * Populate Cards dropdowns in both Add and Edit forms
 */
function populateCards(cards) {
    cachedCards = cards || [];
    const addSelect = document.getElementById('fcCard');
    const editSelect = document.getElementById('editFcCard');

    const prevAddVal = addSelect?.value || '';
    const prevEditVal = editSelect?.value || '';

    populateCardSelect(addSelect, cachedCards, prevAddVal);
    populateCardSelect(editSelect, cachedCards, prevEditVal);
}

/**
 * Calculate cumulative payments for a fixed cost item from Transactions history.
 * Supports both Firestore relational `tx.fixedCostId === fc.id` AND legacy `[Fixed Cost: <name>]` tags in `tx.note`.
 */
function calculateFixedCostProgress(item, transactions) {
    if (!Array.isArray(transactions)) {
        return { totalPaid: 0, progressPercent: 0, remainingAmount: 0, isCompleted: false, targetAmount: 0 };
    }

    const tagPattern = item.name ? `[Fixed Cost: ${item.name}]` : '';
    let totalPaid = 0;

    transactions.forEach(tx => {
        const matchedById = Boolean(item.id && tx.fixedCostId && tx.fixedCostId === item.id);
        const note = (tx.note || '').toString();
        const matchedByTag = Boolean(tagPattern && note.includes(tagPattern));

        if (matchedById || matchedByTag) {
            const amt = Math.abs(parseFloat(tx.amount) || 0);
            totalPaid += amt;
        }
    });

    const targetAmount = parseFloat(item.target_amount) || 0;
    const progressPercent = targetAmount > 0 ? Math.min(100, Math.round((totalPaid / targetAmount) * 100)) : 0;
    const remainingAmount = targetAmount > 0 ? Math.max(0, targetAmount - totalPaid) : 0;
    const isCompleted = targetAmount > 0 && totalPaid >= targetAmount;

    return { totalPaid, progressPercent, remainingAmount, isCompleted, targetAmount };
}

/**
 * Update top metric cards
 */
function updateSummaryStats(fixedCosts, transactions) {
    const totalCountElem = document.getElementById('statTotalCount');
    const installmentCountElem = document.getElementById('statInstallmentCount');
    const totalTargetElem = document.getElementById('statTotalTargetAmount');
    const remainingDebtElem = document.getElementById('statRemainingDebt');

    const totalCount = fixedCosts.length;
    const installmentItems = fixedCosts.filter(fc => fc.type === 'ผ่อนบัตร');

    let totalTarget = 0;
    let totalRemaining = 0;

    fixedCosts.forEach(fc => {
        const { targetAmount, remainingAmount } = calculateFixedCostProgress(fc, transactions);
        if (targetAmount > 0) {
            totalTarget += targetAmount;
            totalRemaining += remainingAmount;
        }
    });

    if (totalCountElem) totalCountElem.textContent = `${totalCount} รายการ`;
    if (installmentCountElem) installmentCountElem.textContent = `${installmentItems.length} รายการ`;
    if (totalTargetElem) totalTargetElem.textContent = formatMoney(totalTarget);
    if (remainingDebtElem) remainingDebtElem.textContent = formatMoney(totalRemaining);

    // Update filter badge counters
    const countAll = document.getElementById('countFilterAll');
    const countGen = document.getElementById('countFilterGeneral');
    const countInst = document.getElementById('countFilterInstallment');

    if (countAll) countAll.textContent = totalCount;
    if (countGen) countGen.textContent = fixedCosts.filter(fc => fc.type !== 'ผ่อนบัตร').length;
    if (countInst) countInst.textContent = installmentItems.length;
}

/**
 * Render Fixed Cost List items
 */
function renderFixedCostList(fixedCosts, transactions) {
    const container = document.getElementById('fixedCostListContainer');
    if (!container) return;

    updateSummaryStats(fixedCosts, transactions);

    // Filter
    const filtered = fixedCosts.filter(item => {
        if (currentFilter === 'ทั่วไป' && item.type === 'ผ่อนบัตร') return false;
        if (currentFilter === 'ผ่อนบัตร' && item.type !== 'ผ่อนบัตร') return false;
        if (currentSearch) {
            const kw = currentSearch.toLowerCase();
            const matchName = (item.name || '').toLowerCase().includes(kw);
            const matchCard = (item.card || '').toLowerCase().includes(kw);
            if (!matchName && !matchCard) return false;
        }
        return true;
    });

    if (filtered.length === 0) {
        container.innerHTML = `
            <div class="glass-card p-10 rounded-3xl flex flex-col items-center justify-center text-center text-slate-400">
                <div class="w-14 h-14 rounded-2xl bg-surface-2 flex items-center justify-center text-2xl text-slate-500 mb-3 border border-slate-border">
                    <i class="fa-solid fa-folder-open"></i>
                </div>
                <h3 class="text-sm font-bold text-white mb-1">ไม่พบรายการ Fixed Cost</h3>
                <p class="text-xs text-slate-400">คุณสามารถเพิ่มรายการใหม่ได้จากแบบฟอร์มด้านซ้าย</p>
            </div>
        `;
        return;
    }

    container.innerHTML = filtered.map(item => {
        const { totalPaid, progressPercent, remainingAmount, isCompleted, targetAmount } = calculateFixedCostProgress(item, transactions);
        const isInstallment = item.type === 'ผ่อนบัตร';
        const safeId = escapeHtml(item.id || '');
        const safeName = escapeHtml(item.name || '');
        const safeType = escapeHtml(item.type || 'ทั่วไป');
        const safeCard = escapeHtml(item.card || 'ไม่ระบุบัตร');
        const safeEndDate = escapeHtml(item.end_date || '');

        return `
            <div class="glass-card glass-card-hover p-4 sm:p-5 rounded-2xl border border-slate-border flex flex-col gap-3 group transition-all duration-200">
                
                <!-- Top Row: Name, Type Badge, and Actions -->
                <div class="flex items-start justify-between gap-3">
                    <div class="flex items-center gap-3 min-w-0">
                        <div class="w-10 h-10 rounded-xl ${isInstallment ? 'bg-indigo-500/10 text-indigo-400 border-indigo-500/20' : 'bg-mint/10 text-mint border-mint/20'} flex items-center justify-center text-sm flex-shrink-0 border">
                            <i class="fa-solid ${isInstallment ? 'fa-credit-card' : 'fa-receipt'}"></i>
                        </div>
                        <div class="min-w-0">
                            <div class="flex items-center gap-2 flex-wrap">
                                <h3 class="text-sm sm:text-base font-extrabold text-white truncate">${safeName}</h3>
                                <span class="text-[10px] font-bold px-2 py-0.5 rounded-lg border ${
                                    isInstallment
                                        ? 'bg-indigo-500/15 text-indigo-300 border-indigo-500/30'
                                        : 'bg-surface-2 text-slate-300 border-slate-border'
                                }">
                                    ${safeType}
                                </span>
                                ${isCompleted ? `
                                    <span class="text-[10px] font-bold px-2 py-0.5 rounded-lg bg-mint/15 text-mint border border-mint/30 flex items-center gap-1">
                                        <i class="fa-solid fa-circle-check text-[9px]"></i> ครบแล้ว
                                    </span>
                                ` : ''}
                            </div>
                            <div class="flex items-center gap-2 text-xs text-slate-400 mt-1 flex-wrap">
                                <span class="flex items-center gap-1 font-semibold text-slate-300">
                                    <i class="fa-regular fa-credit-card text-[11px] text-mint"></i>
                                    ${safeCard}
                                </span>
                                <span>•</span>
                                <span class="flex items-center gap-1">
                                    <i class="fa-regular fa-calendar-check text-[11px]"></i>
                                    จ่ายทุกวันที่ <strong class="text-white">${item.due_day || 1}</strong>
                                </span>
                                ${safeEndDate ? `
                                    <span>•</span>
                                    <span class="flex items-center gap-1">
                                        <i class="fa-regular fa-calendar-xmark text-[11px] text-coral"></i>
                                        ถึงวันที่ ${safeEndDate}
                                    </span>
                                ` : ''}
                            </div>
                        </div>
                    </div>

                    <!-- Action Buttons: Edit & Delete -->
                    <div class="flex items-center gap-1 flex-shrink-0">
                        <button type="button" data-action="edit" data-id="${safeId}"
                            class="text-xs font-bold text-slate-400 hover:text-mint transition-colors px-2.5 py-1.5 rounded-xl hover:bg-mint/10 cursor-pointer flex items-center gap-1"
                            title="แก้ไขรายการนี้">
                            <i class="fa-solid fa-pen-to-square text-xs"></i>
                            <span class="hidden sm:inline">แก้ไข</span>
                        </button>
                        <button type="button" data-action="delete" data-id="${safeId}"
                            class="text-xs font-bold text-slate-400 hover:text-coral transition-colors px-2.5 py-1.5 rounded-xl hover:bg-coral-dim cursor-pointer flex items-center gap-1"
                            title="ลบรายการนี้">
                            <i class="fa-solid fa-trash-can text-xs"></i>
                            <span class="hidden sm:inline">ลบ</span>
                        </button>
                    </div>
                </div>

                <!-- Progress Bar Section (If Target Amount is set) -->
                ${targetAmount > 0 ? `
                    <div class="bg-surface-0/70 p-3 rounded-xl border border-slate-border/50 flex flex-col gap-2 mt-1">
                        <div class="flex items-center justify-between text-xs">
                            <span class="text-slate-400 font-medium">ความคืบหน้าการผ่อนชำระ</span>
                            <span class="font-bold text-white tabular-numbers">
                                ชำระแล้ว <strong class="text-mint">${formatMoney(totalPaid)}</strong> / ${formatMoney(targetAmount)}
                            </span>
                        </div>
                        
                        <!-- Progress Bar Track -->
                        <div class="w-full bg-surface-2 rounded-full h-2.5 overflow-hidden border border-slate-border/40 relative">
                            <div class="h-full rounded-full transition-all duration-500 ${isCompleted ? 'bg-mint' : 'bg-gradient-to-r from-mint-dark via-mint to-mint-light shadow-glow-mint'}"
                                style="width: ${progressPercent}%;"></div>
                        </div>

                        <div class="flex items-center justify-between text-[11px]">
                            <span class="text-mint font-bold">${progressPercent}% สำเร็จ</span>
                            <span class="text-slate-400">
                                ${isCompleted ? '<span class="text-mint font-bold">ผ่อนชำระครบตามเป้าหมายแล้ว</span>' : `ขาดอีก <strong class="text-coral tabular-numbers">${formatMoney(remainingAmount)}</strong>`}
                            </span>
                        </div>
                    </div>
                ` : ''}

            </div>
        `;
    }).join('');
}

/**
 * Open Edit Fixed Cost Modal pre-filled with the selected item's data
 */
function openEditFixedCostModal(id) {
    const item = cachedFixedCosts.find(fc => fc.id === id);
    if (!item) {
        showToast('ไม่พบรายการ Fixed Cost ที่ต้องการแก้ไข', 'error');
        return;
    }

    const modal = document.getElementById('editFixedCostModal');
    if (!modal) return;

    document.getElementById('editFcId').value = item.id || '';
    document.getElementById('editFcName').value = item.name || '';

    const editCardSelect = document.getElementById('editFcCard');
    populateCardSelect(editCardSelect, cachedCards, item.card || '');

    const typeValue = item.type === 'ผ่อนบัตร' ? 'ผ่อนบัตร' : 'ทั่วไป';
    const typeRadio = document.querySelector(`input[name="editFcType"][value="${typeValue}"]`);
    if (typeRadio) typeRadio.checked = true;

    document.getElementById('editFcDueDay').value = item.due_day ?? '';
    document.getElementById('editFcTargetAmount').value =
        item.target_amount !== null && item.target_amount !== undefined && item.target_amount !== ''
            ? item.target_amount
            : '';

    const isoEndDate = beToIsoDate(item.end_date || item.endDateIso || '');
    document.getElementById('editFcEndDate').value = isoEndDate;

    modal.classList.remove('hidden');
    modal.classList.add('flex');
    document.getElementById('editFcName')?.focus();
}

/**
 * Close Edit Fixed Cost Modal
 */
function closeEditFixedCostModal() {
    const modal = document.getElementById('editFixedCostModal');
    if (!modal) return;
    modal.classList.add('hidden');
    modal.classList.remove('flex');
    document.getElementById('editFixedCostForm')?.reset();
}

/**
 * Handle Add Fixed Cost submission
 */
async function handleAddFixedCost(e) {
    e.preventDefault();

    const name = document.getElementById('fcName').value.trim();
    const card = document.getElementById('fcCard').value;
    const type = document.querySelector('input[name="fcType"]:checked')?.value || 'ทั่วไป';
    const dueDay = parseInt(document.getElementById('fcDueDay').value, 10);
    const targetAmountInput = document.getElementById('fcTargetAmount').value.trim();
    const endDateIso = document.getElementById('fcEndDate').value.trim();

    if (!name) {
        showToast('กรุณาระบุชื่อรายการ Fixed Cost', 'error');
        return;
    }
    if (!card) {
        showToast('กรุณาเลือกบัตรที่ต้องการผูก', 'error');
        return;
    }
    if (isNaN(dueDay) || dueDay < 1 || dueDay > 31) {
        showToast('กรุณาระบุวันที่ต้องจ่ายระหว่าง 1 ถึง 31', 'error');
        return;
    }

    const formattedEndDate = endDateIso ? isoToBeDate(endDateIso) : '';
    const targetAmount = targetAmountInput !== '' ? parseFloat(targetAmountInput) : null;

    if (targetAmount !== null && (Number.isNaN(targetAmount) || targetAmount < 0)) {
        showToast('ยอดรวมเป้าหมายต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0', 'error');
        return;
    }

    const itemData = {
        name,
        card,
        type,
        due_day: dueDay,
        end_date: formattedEndDate,
        endDateIso: endDateIso || '',
        target_amount: targetAmount,
        created_at: todayBeDate()
    };

    toggleLoading(true);

    try {
        await createFixedCost(itemData);
        showToast('เพิ่ม Fixed Cost เรียบร้อยแล้ว!');

        // Reset form
        document.getElementById('addFixedCostForm').reset();
        const defaultTypeRadio = document.querySelector('input[name="fcType"][value="ทั่วไป"]');
        if (defaultTypeRadio) defaultTypeRadio.checked = true;

        // Refresh list
        await loadAllData();
    } catch (err) {
        console.error('Error adding fixed cost:', err);
        showToast(err?.message || 'เกิดข้อผิดพลาดในการบันทึก', 'error');
    } finally {
        toggleLoading(false);
    }
}

/**
 * Handle Edit Fixed Cost submission
 */
async function handleEditFixedCostSubmit(e) {
    e.preventDefault();

    const id = document.getElementById('editFcId').value.trim();
    const name = document.getElementById('editFcName').value.trim();
    const card = document.getElementById('editFcCard').value;
    const type = document.querySelector('input[name="editFcType"]:checked')?.value || 'ทั่วไป';
    const dueDay = parseInt(document.getElementById('editFcDueDay').value, 10);
    const targetAmountInput = document.getElementById('editFcTargetAmount').value.trim();
    const endDateIso = document.getElementById('editFcEndDate').value.trim();

    if (!id) {
        showToast('ไม่พบรหัสรายการที่ต้องการแก้ไข', 'error');
        return;
    }
    if (!name) {
        showToast('กรุณาระบุชื่อรายการ Fixed Cost', 'error');
        return;
    }
    if (!card) {
        showToast('กรุณาเลือกบัตรที่ต้องการผูก', 'error');
        return;
    }
    if (isNaN(dueDay) || dueDay < 1 || dueDay > 31) {
        showToast('กรุณาระบุวันที่ต้องจ่ายระหว่าง 1 ถึง 31', 'error');
        return;
    }

    const formattedEndDate = endDateIso ? isoToBeDate(endDateIso) : '';
    const targetAmount = targetAmountInput !== '' ? parseFloat(targetAmountInput) : null;

    if (targetAmount !== null && (Number.isNaN(targetAmount) || targetAmount < 0)) {
        showToast('ยอดรวมเป้าหมายต้องเป็นตัวเลขที่มากกว่าหรือเท่ากับ 0', 'error');
        return;
    }

    const updates = {
        name,
        card,
        type,
        due_day: dueDay,
        end_date: formattedEndDate,
        endDateIso: endDateIso || '',
        target_amount: targetAmount
    };

    toggleLoading(true);

    try {
        await updateFixedCost(id, updates);
        closeEditFixedCostModal();
        showToast(`อัปเดตรายการ "${name}" เรียบร้อยแล้ว!`);
        await loadAllData();
    } catch (err) {
        console.error('Error updating fixed cost:', err);
        showToast(err?.message || 'เกิดข้อผิดพลาดในการแก้ไขรายการ', 'error');
    } finally {
        toggleLoading(false);
    }
}

/**
 * Handle Delete Fixed Cost using Firestore doc.id
 */
async function handleDeleteFixedCost(id) {
    if (!id) {
        showToast('ไม่พบรหัสรายการที่ต้องการลบ', 'error');
        return;
    }

    const item = cachedFixedCosts.find(fc => fc.id === id);
    const displayName = item?.name || id;

    if (!confirm(`คุณต้องการลบรายการ Fixed Cost "${displayName}" หรือไม่?`)) return;

    toggleLoading(true);
    try {
        await deleteFixedCost(id);
        showToast(`ลบรายการ "${displayName}" เรียบร้อยแล้ว`);
        await loadAllData();
    } catch (err) {
        console.error('Error deleting fixed cost:', err);
        showToast(err?.message || 'เกิดข้อผิดพลาดในการลบ', 'error');
    } finally {
        toggleLoading(false);
    }
}

window.openEditFixedCostModal = openEditFixedCostModal;
window.handleDeleteFixedCost = handleDeleteFixedCost;

/**
 * Fetch and load all data from Firestore
 */
async function loadAllData() {
    try {
        const [cards, transactions, fixedCosts] = await Promise.all([
            getCards(),
            getTransactions(),
            getFixedCosts()
        ]);

        populateCards(cards);
        cachedTransactions = transactions;
        cachedFixedCosts = fixedCosts;

        renderFixedCostList(cachedFixedCosts, cachedTransactions);
    } catch (err) {
        console.error('Error loading fixed cost data:', err);
        showToast(err?.message || 'ไม่สามารถโหลดข้อมูลได้', 'error');
    }
}

/**
 * Show Toast Notification
 */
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
    }, 3000);
}

// Event Listeners on DOMContentLoaded
document.addEventListener('DOMContentLoaded', async () => {
    // Wait for Firebase Auth before loading data
    const user = await requireAuth();
    if (!user) return;

    // Add form submit
    document.getElementById('addFixedCostForm')?.addEventListener('submit', handleAddFixedCost);

    // Edit form submit & modal controls
    document.getElementById('editFixedCostForm')?.addEventListener('submit', handleEditFixedCostSubmit);
    document.getElementById('closeEditModalBtn')?.addEventListener('click', closeEditFixedCostModal);
    document.getElementById('cancelEditModalBtn')?.addEventListener('click', closeEditFixedCostModal);
    document.getElementById('editFixedCostModal')?.addEventListener('click', (e) => {
        if (e.target === e.currentTarget) closeEditFixedCostModal();
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
            const modal = document.getElementById('editFixedCostModal');
            if (modal && !modal.classList.contains('hidden')) {
                closeEditFixedCostModal();
            }
        }
    });

    // Event delegation for Edit and Delete buttons on Fixed Cost cards
    document.getElementById('fixedCostListContainer')?.addEventListener('click', (e) => {
        const actionBtn = e.target.closest('button[data-action]');
        if (!actionBtn) return;

        const action = actionBtn.dataset.action;
        const id = actionBtn.dataset.id;

        if (action === 'edit') {
            openEditFixedCostModal(id);
        } else if (action === 'delete') {
            handleDeleteFixedCost(id);
        }
    });

    // Sync button
    document.getElementById('syncFixedCostBtn')?.addEventListener('click', async () => {
        toggleLoading(true);
        await loadAllData();
        toggleLoading(false);
        showToast('รีเฟรชข้อมูลล่าสุดเรียบร้อย!');
    });

    // Scroll to form button
    document.getElementById('openAddModalBtn')?.addEventListener('click', () => {
        document.getElementById('fcName')?.focus();
        document.getElementById('addFixedCostForm')?.scrollIntoView({ behavior: 'smooth' });
    });

    // Filter Buttons
    document.querySelectorAll('.fc-filter-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.fc-filter-btn').forEach(b => {
                b.className = 'fc-filter-btn px-3 py-1.5 rounded-xl text-xs font-semibold text-slate-300 hover:text-white bg-surface-2 transition cursor-pointer';
            });
            btn.className = 'fc-filter-btn px-3 py-1.5 rounded-xl text-xs font-bold bg-mint text-void shadow-sm transition cursor-pointer';
            currentFilter = btn.dataset.filter;
            renderFixedCostList(cachedFixedCosts, cachedTransactions);
        });
    });

    // Search input
    document.getElementById('fcSearchInput')?.addEventListener('input', (e) => {
        currentSearch = e.target.value.trim();
        renderFixedCostList(cachedFixedCosts, cachedTransactions);
    });

    // Initial load
    await loadAllData();
});
