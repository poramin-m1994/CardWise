import { getStoredGeminiKey, setStoredGeminiKey, scanImagesWithGemini } from './gemini-scanner.js';
import { applyTheme, toggleDarkMode } from './theme.js';
import { requireAuth, logout } from './auth.js?v=2.0.0';
import {
    getTransactions,
    createTransaction,
    updateTransaction,
    deleteTransaction,
    createTransactionsBatch,
    getCards,
    getCategories,
    getFixedCosts,
    getLastSyncTime
} from './firestore-service.js';
import { beToIsoDate, isoToBeDate, TransactionDTO } from './dto/index.js';
import { filterTransactions, validateDateRange, getDateRangePreset, buildReportData } from './report-utils.js';
import { downloadReportCsv, downloadReportExcel, openPrintableReport } from './report-exporter.js';

let allFixedCostsCache = [];
let cachedCards = [];
let cachedCategories = [];
let bulkScannedItems = [];

const CATEGORY_PILL_DEFAULT_CLASS = "px-3.5 py-2 bg-surface-0 border border-slate-border text-slate-300 rounded-xl text-xs font-semibold cursor-pointer hover:bg-surface-2 hover:border-mint/40 transition-all flex items-center gap-2 category-pill";
const CATEGORY_PILL_SELECTED_CLASS = "px-3.5 py-2 bg-mint text-void font-extrabold rounded-xl text-xs cursor-pointer shadow-glow-mint flex items-center gap-2 category-pill selected";

function escapeHtml(value) {
    return String(value ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

document.getElementById('themeLabel')?.addEventListener('click', toggleDarkMode);
document.getElementById('logoutBtn')?.addEventListener('click', logout);
window.logout = logout;

// โหลดธีมทันที
applyTheme();

function updateSyncStatus(isSyncing = false) {
    const syncText = document.getElementById('syncStatusText');
    const syncIcon = document.getElementById('syncIcon');
    const syncDot = document.getElementById('syncStatusDot');

    if (!syncText || !syncIcon) return;

    if (isSyncing) {
        syncIcon.classList.add('fa-spin');
        syncText.textContent = 'กำลังซิงค์...';
        if (syncDot) syncDot.classList.add('indicator-pulse');
    } else {
        syncIcon.classList.remove('fa-spin');
        const lastTime = getLastSyncTime();
        syncText.textContent = lastTime ? `ซิงค์ ${lastTime}` : 'ซิงค์แล้ว';
        if (syncDot) syncDot.classList.remove('indicator-pulse');
    }
}

function populateCards(cards) {
    cachedCards = cards || [];
    const cardSelect = document.getElementById('cardSelect');
    if (cardSelect && Array.isArray(cards)) {
        cardSelect.innerHTML = '<option value="">เลือกบัตร</option>';
        cards.forEach(card => {
            const option = document.createElement('option');
            option.value = card.name;
            option.textContent = card.name;
            cardSelect.appendChild(option);
        });
    }

    const payFcCardSelect = document.getElementById('payFcCard');
    if (payFcCardSelect && Array.isArray(cards)) {
        payFcCardSelect.innerHTML = '<option value="">เลือกบัตร</option>';
        cards.forEach(card => {
            const option = document.createElement('option');
            option.value = card.name;
            option.textContent = card.name;
            payFcCardSelect.appendChild(option);
        });
    }
}

function selectCategoryPill(categoryName = '') {
    const categoryContainer = document.getElementById('categoryContainer');
    if (!categoryContainer) return;

    // Remove any previously added temporary category pill
    categoryContainer.querySelectorAll('[data-temp-category="true"]').forEach(el => el.remove());

    const pills = Array.from(categoryContainer.querySelectorAll('.category-pill'));
    pills.forEach(p => {
        p.className = CATEGORY_PILL_DEFAULT_CLASS;
    });

    const targetName = String(categoryName || '').trim();
    if (!targetName) {
        if (pills[0]) {
            pills[0].className = CATEGORY_PILL_SELECTED_CLASS;
        }
        return;
    }

    const matched = pills.find(p => p.dataset.value === targetName);
    if (matched) {
        matched.className = CATEGORY_PILL_SELECTED_CLASS;
        return;
    }

    // Preserve unknown/legacy category when editing a transaction
    const tempPill = document.createElement('div');
    tempPill.textContent = targetName;
    tempPill.dataset.value = targetName;
    tempPill.dataset.tempCategory = 'true';
    tempPill.className = CATEGORY_PILL_SELECTED_CLASS;
    tempPill.addEventListener('click', () => {
        categoryContainer.querySelectorAll('.category-pill').forEach(p => {
            p.className = CATEGORY_PILL_DEFAULT_CLASS;
        });
        tempPill.className = CATEGORY_PILL_SELECTED_CLASS;
    });
    categoryContainer.appendChild(tempPill);
}

function populateCategories(categories) {
    cachedCategories = categories || [];
    const categoryContainer = document.getElementById('categoryContainer');
    if (categoryContainer && Array.isArray(categories)) {
        categoryContainer.innerHTML = '';
        categories.forEach((cat, index) => {
            const pill = document.createElement('div');
            pill.textContent = cat.name;
            pill.dataset.value = cat.name;
            pill.className = index === 0 ? CATEGORY_PILL_SELECTED_CLASS : CATEGORY_PILL_DEFAULT_CLASS;

            pill.addEventListener('click', () => {
                categoryContainer.querySelectorAll('.category-pill').forEach(p => {
                    p.className = CATEGORY_PILL_DEFAULT_CLASS;
                });
                pill.className = CATEGORY_PILL_SELECTED_CLASS;
            });

            categoryContainer.appendChild(pill);
        });
    }
}

async function reloadTransactionsAndRefresh() {
    const freshExpenses = await getTransactions();
    allExpensesCache = freshExpenses;
    updateSyncStatus(false);

    const currentMonthVal = document.getElementById('globalMonthSelect')?.value;
    if (currentMonthVal) {
        refreshDashboard(freshExpenses, currentMonthVal);
    } else {
        updateDashboardTotals(freshExpenses);
        renderTransactionHistory(freshExpenses);
        updateCategorySpending(freshExpenses);
        updateMonthlyInsights(freshExpenses);
        updateFixedCostNotifications(freshExpenses, allFixedCostsCache);
    }
}

document.addEventListener('DOMContentLoaded', async () => {
    const user = await requireAuth();
    if (!user) return;

    updateSyncStatus(true);
    try {
        // Fetch Cards, Categories, Fixed Costs, and Transactions from Firestore in parallel
        const [cards, categories, fixedCosts, expenses] = await Promise.all([
            getCards(),
            getCategories(),
            getFixedCosts(),
            getTransactions()
        ]);

        populateCards(cards);
        populateCategories(categories);
        allFixedCostsCache = fixedCosts;
        allExpensesCache = expenses;

        // Setup Global Month/Year Filter (Renders initial dashboard immediately)
        initGlobalFilter(expenses);

        // Setup Filter Bar (for search/category/card)
        initFilterBar();

        // Setup Transaction Pagination
        initTransactionPagination();

        // Initialize Modal Logic (Create + Edit)
        initTransactionModal();

        // Initialize Pay Fixed Cost Modal
        initPayFixedCostModal();
        initReconcileFixedCostModal();

        // Initialize Bulk Statement AI Scanner Modal
        initBulkImportModal();

        // Initialize Report Generation Modal
        initReportModal();

        // Initialize Notification Dropdown
        initNotificationDropdown();

        // Initialize Trend Summary Collapse
        initTrendSummaryCollapse();

        // Bind Force Refresh button
        document.getElementById('syncDashboardBtn')?.addEventListener('click', async () => {
            updateSyncStatus(true);
            try {
                const [freshExpenses, freshFixedCosts, freshCards, freshCategories] = await Promise.all([
                    getTransactions(),
                    getFixedCosts(),
                    getCards(),
                    getCategories()
                ]);
                allExpensesCache = freshExpenses;
                allFixedCostsCache = freshFixedCosts;
                populateCards(freshCards);
                populateCategories(freshCategories);

                const currentMonthVal = document.getElementById('globalMonthSelect')?.value;
                if (currentMonthVal) {
                    refreshDashboard(freshExpenses, currentMonthVal);
                }
                showToast("ซิงค์ข้อมูลล่าสุดเรียบร้อย!");
            } catch (err) {
                console.error("Force sync failed:", err);
                showToast("ไม่สามารถซิงค์ข้อมูลได้", "error");
            } finally {
                updateSyncStatus(false);
            }
        });

    } catch (err) {
        console.error("Error loading dashboard data:", err);
        showToast("เกิดข้อผิดพลาดในการโหลดข้อมูลจาก Firestore", "error");
    } finally {
        updateSyncStatus(false);
    }
});

let positiveDoughnutChart;
let negativeDoughnutChart;
let barChart;
let loadedExpenses = []; // Store current month's expenses for sub-filtering
let currentFilteredTransactions = []; // Store currently filtered transactions
let transactionCurrentPage = 1;
let transactionPageSize = 10;
const CHART_COLORS = ['#4ade80', '#34d399', '#2dd4bf', '#22d3ee', '#38bdf8', '#818cf8', '#fbbf24', '#f87171', '#94a3b8'];
const POSITIVE_COLORS = ['#4ade80', '#34d399', '#2dd4bf', '#22d3ee', '#38bdf8', '#818cf8', '#a78bfa'];
const NEGATIVE_COLORS = ['#f87171', '#fb7185', '#f43f5e', '#fb923c', '#f59e0b', '#ec4899', '#c084fc'];

let allExpensesCache = [];
let selectedYear = new Date().getFullYear();
let selectedMonth = new Date().getMonth() + 1;
let viewingYear = selectedYear;

const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];
const THAI_MONTHS_FULL = ['มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน', 'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'];

function initGlobalFilter(expenses) {
    allExpensesCache = expenses;

    const hiddenInput = document.getElementById('globalMonthSelect');
    const displaySpan = document.getElementById('monthPickerDisplay');
    const triggerBtn = document.getElementById('monthPickerTrigger');
    const popover = document.getElementById('monthPickerPopover');
    const arrowIcon = document.getElementById('monthPickerArrow');
    const prevYearBtn = document.getElementById('prevYearBtn');
    const nextYearBtn = document.getElementById('nextYearBtn');
    const yearDisplay = document.getElementById('pickerYearDisplay');
    const monthGrid = document.getElementById('monthGrid');
    const searchBtn = document.getElementById('searchDashboardBtn');

    if (!hiddenInput || !triggerBtn) return;

    // Available months in dataset
    const availableMonthKeys = new Set();
    expenses.forEach(item => {
        const d = parseSheetDate(item.date);
        if (!d) return;
        const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
        availableMonthKeys.add(key);
    });

    // Default to current month or latest available
    const today = new Date();
    const currentKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

    if (availableMonthKeys.has(currentKey)) {
        selectedYear = today.getFullYear();
        selectedMonth = today.getMonth() + 1;
    } else if (availableMonthKeys.size > 0) {
        const sorted = Array.from(availableMonthKeys).sort().reverse();
        const [y, m] = sorted[0].split('-').map(Number);
        selectedYear = y;
        selectedMonth = m;
    } else {
        selectedYear = today.getFullYear();
        selectedMonth = today.getMonth() + 1;
    }

    viewingYear = selectedYear;

    const initialKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
    hiddenInput.value = initialKey;
    if (displaySpan) {
        displaySpan.textContent = `${THAI_MONTHS_FULL[selectedMonth - 1]} ${selectedYear + 543}`;
    }

    // Initial Render
    refreshDashboard(expenses, initialKey);

    // Month Grid Render
    function renderMonthGrid() {
        if (!yearDisplay || !monthGrid) return;
        yearDisplay.textContent = `${viewingYear + 543}`;
        monthGrid.innerHTML = '';

        const currentAvailableKeys = new Set();
        allExpensesCache.forEach(item => {
            const d = parseSheetDate(item.date);
            if (!d) return;
            currentAvailableKeys.add(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
        });

        for (let m = 1; m <= 12; m++) {
            const btn = document.createElement('button');
            btn.type = 'button';
            const isSelected = (viewingYear === selectedYear && m === selectedMonth);
            const monthKey = `${viewingYear}-${String(m).padStart(2, '0')}`;
            const hasData = currentAvailableKeys.has(monthKey);

            btn.className = isSelected
                ? 'py-2 px-1 rounded-xl text-xs font-extrabold bg-mint text-slate-900 shadow-md transition cursor-pointer'
                : 'py-2 px-1 rounded-xl text-xs font-bold text-gray-300 hover:text-white hover:bg-slate-800 transition cursor-pointer ' + (hasData ? 'relative' : 'opacity-70');

            btn.textContent = THAI_MONTHS_SHORT[m - 1];

            if (hasData && !isSelected) {
                const dot = document.createElement('span');
                dot.className = 'absolute bottom-1 left-1/2 -translate-x-1/2 w-1 h-1 rounded-full bg-mint/70';
                btn.appendChild(dot);
            }

            btn.addEventListener('click', (e) => {
                e.stopPropagation();
                selectedYear = viewingYear;
                selectedMonth = m;
                const newKey = `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;
                hiddenInput.value = newKey;
                if (displaySpan) {
                    displaySpan.textContent = `${THAI_MONTHS_FULL[selectedMonth - 1]} ${selectedYear + 543}`;
                }
                closePopover();
                // NOTE: DO NOT call refreshDashboard here! User must click Search button to execute.
            });

            monthGrid.appendChild(btn);
        }
    }

    function openPopover() {
        if (!popover) return;
        viewingYear = selectedYear;
        renderMonthGrid();
        popover.classList.remove('hidden');
        if (arrowIcon) arrowIcon.classList.add('rotate-180');
    }

    function closePopover() {
        if (!popover) return;
        popover.classList.add('hidden');
        if (arrowIcon) arrowIcon.classList.remove('rotate-180');
    }

    triggerBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        if (popover && popover.classList.contains('hidden')) {
            openPopover();
        } else {
            closePopover();
        }
    });

    if (prevYearBtn) {
        prevYearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            viewingYear--;
            renderMonthGrid();
        });
    }

    if (nextYearBtn) {
        nextYearBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            viewingYear++;
            renderMonthGrid();
        });
    }

    document.addEventListener('click', (e) => {
        if (popover && !popover.contains(e.target) && !triggerBtn.contains(e.target)) {
            closePopover();
        }
    });

    // Search Button Click -> Executes Search
    if (searchBtn) {
        searchBtn.addEventListener('click', () => {
            const key = hiddenInput.value || `${selectedYear}-${String(selectedMonth).padStart(2, '0')}`;

            // Clear cross-month date range filter when switching global month
            const historyStartDate = document.getElementById('historyStartDate');
            const historyEndDate = document.getElementById('historyEndDate');
            const historyDateRangeError = document.getElementById('historyDateRangeError');
            if (historyStartDate) historyStartDate.value = '';
            if (historyEndDate) historyEndDate.value = '';
            if (historyDateRangeError) {
                historyDateRangeError.textContent = '';
                historyDateRangeError.classList.add('hidden');
            }
            isCrossMonthFilterActive = false;
            
            searchBtn.disabled = true;
            const originalContent = searchBtn.innerHTML;
            searchBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin text-xs"></i> <span>ค้นหา</span>';

            try {
                refreshDashboard(allExpensesCache, key);
            } finally {
                setTimeout(() => {
                    searchBtn.disabled = false;
                    searchBtn.innerHTML = originalContent;
                }, 200);
            }
        });
    }
}

function refreshDashboard(allExpenses, monthKey) {
    const [year, month] = monthKey.split('-').map(Number);
    
    // Update all components with selected month/year
    updateDashboardTotals(allExpenses, month, year);
    renderTransactionHistory(allExpenses, month, year);
    updateCategorySpending(allExpenses, month, year);
    updateMonthlyInsights(allExpenses, month, year);
    updateFixedCostNotifications(allExpenses, allFixedCostsCache);
}

let isCrossMonthFilterActive = false;

function applyHistoryFilters({ resetPage = true } = {}) {
    const searchInput = document.getElementById('historySearch');
    const catFilter = document.getElementById('historyCategoryFilter');
    const cardFilter = document.getElementById('historyCardFilter');
    const startDateInput = document.getElementById('historyStartDate');
    const endDateInput = document.getElementById('historyEndDate');
    const dateErrorEl = document.getElementById('historyDateRangeError');
    const subtitleEl = document.getElementById('historySubtitle');
    const activeDot = document.getElementById('filterActiveDot');

    const query = (searchInput?.value || '').trim();
    const startDate = startDateInput?.value || '';
    const endDate = endDateInput?.value || '';
    let category = catFilter?.value || '';
    let card = cardFilter?.value || '';

    const hasAnyFilter = Boolean(query || category || card || startDate || endDate);
    if (activeDot) {
        activeDot.classList.toggle('hidden', !hasAnyFilter);
    }

    const hasDateRange = Boolean(startDate || endDate);

    if (hasDateRange) {
        const { valid, error } = validateDateRange(startDate, endDate, { requireBoth: false });
        if (!valid) {
            if (dateErrorEl) {
                dateErrorEl.innerHTML = `<i class="fa-solid fa-circle-exclamation text-coral"></i><span>${escapeHtml(error || 'ช่วงวันที่ไม่ถูกต้อง')}</span>`;
                dateErrorEl.classList.remove('hidden');
            }
            return;
        }

        if (dateErrorEl) {
            dateErrorEl.textContent = '';
            dateErrorEl.classList.add('hidden');
        }

        if (!isCrossMonthFilterActive) {
            isCrossMonthFilterActive = true;
            updateFilterDropdowns(allExpensesCache, true);
        }

        category = catFilter?.value || '';
        card = cardFilter?.value || '';

        const filtered = filterTransactions(allExpensesCache, {
            query,
            category,
            card,
            startDate,
            endDate
        });

        if (subtitleEl) {
            const startBe = startDate ? isoToBeDate(startDate) : '';
            const endBe = endDate ? isoToBeDate(endDate) : '';
            if (startBe && endBe) {
                subtitleEl.textContent = `ช่วงวันที่ ${startBe} - ${endBe}`;
            } else if (startBe) {
                subtitleEl.textContent = `ตั้งแต่ ${startBe}`;
            } else if (endBe) {
                subtitleEl.textContent = `ถึง ${endBe}`;
            }
        }

        if (resetPage) transactionCurrentPage = 1;
        renderTransactionList(filtered);
        return;
    }

    // Both date inputs are empty: filter within the selected global month
    if (dateErrorEl) {
        dateErrorEl.textContent = '';
        dateErrorEl.classList.add('hidden');
    }

    if (isCrossMonthFilterActive) {
        isCrossMonthFilterActive = false;
        updateFilterDropdowns(loadedExpenses, true);
    }

    category = catFilter?.value || '';
    card = cardFilter?.value || '';

    const filtered = filterTransactions(loadedExpenses, {
        query,
        category,
        card
    });

    if (subtitleEl) {
        subtitleEl.textContent = 'รายการใช้จ่ายทั้งหมดในเดือนที่เลือก';
    }

    if (resetPage) transactionCurrentPage = 1;
    renderTransactionList(filtered);
}

function initFilterBar() {
    const filterPanel = document.getElementById('filterPanel');
    const toggleFilterBtn = document.getElementById('toggleFilterBtn');
    
    if (!filterPanel || !toggleFilterBtn) return;

    const toggle = () => {
        if (filterPanel.classList.contains('max-h-0')) {
            filterPanel.classList.remove('max-h-0', 'opacity-0', 'mb-0');
            filterPanel.classList.add('max-h-[420px]', 'opacity-100', 'mb-3');
        } else {
            filterPanel.classList.add('max-h-0', 'opacity-0', 'mb-0');
            filterPanel.classList.remove('max-h-[420px]', 'opacity-100', 'mb-3');
        }
    };

    toggleFilterBtn.addEventListener('click', toggle);

    // Setup filter listeners
    const searchInput = document.getElementById('historySearch');
    const catFilter = document.getElementById('historyCategoryFilter');
    const cardFilter = document.getElementById('historyCardFilter');
    const startDateInput = document.getElementById('historyStartDate');
    const endDateInput = document.getElementById('historyEndDate');
    const clearBtn = document.getElementById('clearHistoryFiltersBtn');

    searchInput?.addEventListener('input', () => applyHistoryFilters({ resetPage: true }));
    catFilter?.addEventListener('change', () => applyHistoryFilters({ resetPage: true }));
    cardFilter?.addEventListener('change', () => applyHistoryFilters({ resetPage: true }));
    startDateInput?.addEventListener('change', () => applyHistoryFilters({ resetPage: true }));
    endDateInput?.addEventListener('change', () => applyHistoryFilters({ resetPage: true }));

    clearBtn?.addEventListener('click', () => {
        if (searchInput) searchInput.value = '';
        if (catFilter) catFilter.value = '';
        if (cardFilter) cardFilter.value = '';
        if (startDateInput) startDateInput.value = '';
        if (endDateInput) endDateInput.value = '';

        const dateErrorEl = document.getElementById('historyDateRangeError');
        if (dateErrorEl) {
            dateErrorEl.textContent = '';
            dateErrorEl.classList.add('hidden');
        }

        isCrossMonthFilterActive = false;
        updateFilterDropdowns(loadedExpenses, false);
        applyHistoryFilters({ resetPage: true });
    });
}

function updateFilterDropdowns(expenses, preserveSelection = true) {
    const catFilter = document.getElementById('historyCategoryFilter');
    const cardFilter = document.getElementById('historyCardFilter');
    
    if (!catFilter || !cardFilter) return;

    const prevCat = preserveSelection ? catFilter.value : '';
    const prevCard = preserveSelection ? cardFilter.value : '';

    const categories = [...new Set((expenses || []).map(e => e.category))].filter(Boolean).sort();
    const cards = [...new Set((expenses || []).map(e => e.card))].filter(Boolean).sort();

    catFilter.innerHTML = '<option value="">ทุกหมวดหมู่</option>' + categories.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');
    cardFilter.innerHTML = '<option value="">ทุกบัตร</option>' + cards.map(c => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('');

    if (prevCat && categories.includes(prevCat)) {
        catFilter.value = prevCat;
    }
    if (prevCard && cards.includes(prevCard)) {
        cardFilter.value = prevCard;
    }
}

let selectedCategory = '';
let openCreateTransactionModal = () => {};
let openEditTransactionModal = () => {};

function initTransactionModal() {
    const modal = document.getElementById('expenseModal');
    const fab = document.getElementById('fab');
    const closeBtn = document.getElementById('closeModal');
    const recordBtn = document.getElementById('recordExpense');
    const dateInput = document.getElementById('modalDate');
    const amountInput = document.getElementById('modalAmount');
    const cardSelect = document.getElementById('cardSelect');
    const noteInput = document.getElementById('modalNote');
    const editIdInput = document.getElementById('editTransactionId');
    const modalTitle = document.getElementById('expenseModalTitle');
    const modalSubtitle = document.getElementById('expenseModalSubtitle');
    const bulkSwitchBtn = document.getElementById('openBulkImportFromModal');

    if (!modal || !fab || !closeBtn || !recordBtn) return;

    // Set default date to today (yyyy-mm-dd for input type="date")
    if (dateInput) {
        dateInput.value = dayjs().format('YYYY-MM-DD');
    }

    const setModalVisibility = (show) => {
        if (show) {
            modal.classList.remove('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.remove('translate-y-8');
        } else {
            modal.classList.add('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.add('translate-y-8');
        }
    };

    const setCardSelectValue = (cardName) => {
        if (!cardSelect) return;
        // Remove any temporary card option added for editing a legacy card
        cardSelect.querySelectorAll('option[data-temp-card="true"]').forEach(opt => opt.remove());

        const target = String(cardName || '').trim();
        if (!target) {
            cardSelect.value = '';
            return;
        }

        const exists = Array.from(cardSelect.options).some(opt => opt.value === target);
        if (!exists) {
            const tempOpt = document.createElement('option');
            tempOpt.value = target;
            tempOpt.textContent = target;
            tempOpt.dataset.tempCard = 'true';
            cardSelect.appendChild(tempOpt);
        }
        cardSelect.value = target;
    };

    openCreateTransactionModal = () => {
        if (editIdInput) editIdInput.value = '';
        if (modalTitle) modalTitle.textContent = 'บันทึกรายการใหม่';
        if (modalSubtitle) modalSubtitle.textContent = 'ระบุยอดเงิน บัตร และหมวดหมู่';
        if (bulkSwitchBtn) bulkSwitchBtn.classList.remove('hidden');
        recordBtn.innerHTML = '<i class="fa-solid fa-check"></i> <span>บันทึกรายจ่าย</span>';

        if (amountInput) amountInput.value = '';
        if (noteInput) noteInput.value = '';
        if (dateInput) dateInput.value = dayjs().format('YYYY-MM-DD');
        setCardSelectValue(cachedCards[0]?.name || '');
        selectCategoryPill('');

        setModalVisibility(true);
    };

    openEditTransactionModal = (tx) => {
        if (!tx || !tx.id) {
            showToast("ไม่พบรหัสรายการสำหรับแก้ไข", "error");
            return;
        }

        if (editIdInput) editIdInput.value = tx.id;
        if (modalTitle) modalTitle.textContent = 'แก้ไขรายการ';
        if (modalSubtitle) modalSubtitle.textContent = 'ปรับปรุงรายละเอียดรายการใช้จ่าย';
        if (bulkSwitchBtn) bulkSwitchBtn.classList.add('hidden');
        recordBtn.innerHTML = '<i class="fa-solid fa-floppy-disk"></i> <span>บันทึกการแก้ไข</span>';

        if (dateInput) {
            dateInput.value = beToIsoDate(tx.date) || tx.dateIso || dayjs().format('YYYY-MM-DD');
        }
        if (amountInput) {
            amountInput.value = tx.amount !== undefined && tx.amount !== null ? String(tx.amount) : '';
        }
        setCardSelectValue(tx.card || '');
        selectCategoryPill(tx.category || '');
        if (noteInput) {
            noteInput.value = tx.note || '';
        }

        setModalVisibility(true);
    };

    fab.addEventListener('click', openCreateTransactionModal);
    closeBtn.addEventListener('click', () => setModalVisibility(false));
    modal.addEventListener('click', (e) => { if (e.target === modal) setModalVisibility(false); });

    // Handle record / update button click
    recordBtn.addEventListener('click', async () => {
        const editId = editIdInput?.value?.trim() || '';
        const isEditing = Boolean(editId);
        const amountRaw = amountInput?.value?.trim() ?? '';
        const amount = parseFloat(amountRaw);
        const dateVal = dateInput?.value || '';
        const card = cardSelect?.value || '';
        const note = noteInput?.value?.trim() || '';

        // Get selected category from pills
        const activePill = document.querySelector('#categoryContainer .category-pill.selected');
        const category = activePill ? activePill.dataset.value : '';

        if (amountRaw === '' || isNaN(amount)) {
            showToast("กรุณาระบุจำนวนเงินให้ถูกต้อง", "error");
            return;
        }
        if (!dateVal) {
            showToast("กรุณาระบุวันที่ทำรายการ", "error");
            return;
        }
        if (!card) {
            showToast("กรุณาเลือกบัตร/บัญชี", "error");
            return;
        }

        const formattedDate = isoToBeDate(dateVal);
        if (!formattedDate) {
            showToast("รูปแบบวันที่ไม่ถูกต้อง", "error");
            return;
        }

        recordBtn.disabled = true;
        recordBtn.innerHTML = `<i class="fa-solid fa-spinner fa-spin mr-2"></i> ${isEditing ? 'กำลังบันทึกการแก้ไข...' : 'กำลังบันทึก...'}`;

        try {
            const payload = {
                date: formattedDate,
                amount,
                card,
                category,
                note
            };

            if (isEditing) {
                await updateTransaction(editId, payload);
                showToast("แก้ไขรายการเรียบร้อยแล้ว!");
            } else {
                await createTransaction(payload);
                showToast("บันทึกข้อมูลเรียบร้อยแล้ว!");
            }

            setModalVisibility(false);

            // Reset fields
            if (editIdInput) editIdInput.value = '';
            if (amountInput) amountInput.value = '';
            if (noteInput) noteInput.value = '';

            // Refresh Dashboard
            await reloadTransactionsAndRefresh();

        } catch (err) {
            console.error(isEditing ? "Error updating transaction:" : "Error creating transaction:", err);
            showToast(err?.message || "เกิดข้อผิดพลาดในการบันทึก", "error");
        } finally {
            recordBtn.disabled = false;
            const stillEditing = Boolean(editIdInput?.value?.trim());
            recordBtn.innerHTML = stillEditing
                ? '<i class="fa-solid fa-floppy-disk"></i> <span>บันทึกการแก้ไข</span>'
                : '<i class="fa-solid fa-check"></i> <span>บันทึกรายจ่าย</span>';
        }
    });
}

function showToast(message, type = "success") {
    const toast = document.getElementById('toast');
    const toastMsg = document.getElementById('toastMessage');
    const toastIcon = document.getElementById('toastIcon');

    if (!toast || !toastMsg) return;

    toastMsg.textContent = message;
    
    if (type === "error") {
        toast.classList.remove('border-l-mint');
        toast.classList.add('border-l-red-500');
        toastIcon.className = "fa-solid fa-circle-exclamation text-red-500";
    } else {
        toast.classList.add('border-l-mint');
        toast.classList.remove('border-l-red-500');
        toastIcon.className = "fa-solid fa-circle-check text-mint";
    }

    toast.classList.remove('opacity-0', 'translate-y-10');
    toast.classList.add('opacity-100', 'translate-y-0');

    setTimeout(() => {
        toast.classList.add('opacity-0', 'translate-y-10');
        toast.classList.remove('opacity-100', 'translate-y-0');
    }, 3000);
}


async function updateMonthlyInsights(expenses, refMonth, refYear) {
    const chartCanvas = document.getElementById('barChart');
    if (!chartCanvas) return;

    const today = new Date();
    const refDate = (refMonth && refYear) ? new Date(refYear, refMonth - 1, 1) : today;
    const last6Months = [];
    
    for (let i = 5; i >= 0; i--) {
        const d = new Date(refDate.getFullYear(), refDate.getMonth() - i, 1);
        last6Months.push({
            month: d.getMonth() + 1,
            year: d.getFullYear(),
            label: d.toLocaleDateString('th-TH', { month: 'short' }).toUpperCase(),
            amount: 0
        });
    }

    expenses.forEach(item => {
        const d = parseSheetDate(item.date);
        if (!d) return;
        
        const m = d.getMonth() + 1;
        const y = d.getFullYear();
        const amt = Math.abs(parseFloat(item.amount) || 0);

        // Record spending if not income
        if (item.category !== 'รายได้' && item.category !== 'Income') {
            const found = last6Months.find(l => l.month === m && l.year === y);
            if (found) found.amount += amt;
        }
    });

    const labels = last6Months.map(l => l.label);
    const data = last6Months.map(l => l.amount);

    if (barChart) {
        barChart.data.labels = labels;
        barChart.data.datasets[0].data = data;
        barChart.update();
    } else {
        const ctx = chartCanvas.getContext('2d');
        barChart = new Chart(ctx, {
            type: 'bar',
            data: {
                labels: labels,
                datasets: [{
                    data: data,
                    backgroundColor: (ctx) => {
                        return ctx.dataIndex === 5 ? '#4ade80' : '#23304a';
                    },
                    borderRadius: 6,
                    maxBarThickness: 18
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: { legend: { display: false }, tooltip: { 
                    callbacks: {
                        label: function(context) {
                            return '฿' + context.parsed.y.toLocaleString('th-TH');
                        }
                    }
                } },
                scales: {
                    y: { display: false },
                    x: { 
                      grid: { display: false, drawBorder: false },
                      ticks: { 
                        color: (ctx) => ctx.index === 5 ? '#4ade80' : '#9ca3af',
                        font: { size: 10, weight: 'bold' }
                      }
                    }
                }
            }
        });
    }

    // Calculate 6-month summary metrics
    const totalSpent6M = data.reduce((sum, v) => sum + v, 0);
    const avgSpent = totalSpent6M / 6;

    let peakMonth = null;
    let maxSpent = -1;
    last6Months.forEach(item => {
        if (item.amount > maxSpent) {
            maxSpent = item.amount;
            peakMonth = item;
        }
    });

    const avgElem = document.getElementById('trendAvgAmount');
    const peakElem = document.getElementById('trendPeakInfo');

    if (avgElem) {
        avgElem.textContent = `฿${avgSpent.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    if (peakElem) {
        if (peakMonth && peakMonth.amount > 0) {
            peakElem.textContent = `${peakMonth.label} (฿${peakMonth.amount >= 1000 ? (peakMonth.amount / 1000).toFixed(1) + 'k' : peakMonth.amount.toFixed(0)})`;
        } else {
            peakElem.textContent = '-';
        }
    }
}

function initTrendSummaryCollapse() {
    const toggleBtn = document.getElementById('toggleTrendSummaryBtn');
    const panel = document.getElementById('trendSummaryPanel');
    const icon = document.getElementById('trendSummaryIcon');

    if (!toggleBtn || !panel) return;

    // Retrieve saved state (default is closed 'false')
    const savedState = localStorage.getItem('cardwise_trend_summary_open');
    let isOpen = savedState === 'true';

    const updateUI = (open) => {
        if (open) {
            panel.classList.remove('max-h-0', 'opacity-0', 'pointer-events-none');
            panel.classList.add('max-h-28', 'opacity-100');
            if (icon) icon.classList.add('rotate-180');
        } else {
            panel.classList.add('max-h-0', 'opacity-0', 'pointer-events-none');
            panel.classList.remove('max-h-28', 'opacity-100');
            if (icon) icon.classList.remove('rotate-180');
        }
        setTimeout(() => {
            barChart?.resize();
        }, 310);
    };

    updateUI(isOpen);

    toggleBtn.addEventListener('click', () => {
        isOpen = !isOpen;
        localStorage.setItem('cardwise_trend_summary_open', String(isOpen));
        updateUI(isOpen);
    });
}

/**
 * Aggregate transaction amounts by category (absolute values).
 */
function aggregateByCategory(items = []) {
    const categoryMap = {};
    let total = 0;

    items.forEach(item => {
        const amt = Math.abs(parseFloat(item.amount) || 0);
        const cat = item.category || 'ทั่วไป';
        categoryMap[cat] = (categoryMap[cat] || 0) + amt;
        total += amt;
    });

    return { categoryMap, total };
}

/**
 * Compute Month-over-Month comparison label, semantic badge class, and tooltip text.
 * For positive spending (isNegative=false): decrease is favorable (mint), increase is unfavorable (coral).
 * For negative credits/payments (isNegative=true): increase is favorable (mint), decrease is unfavorable (coral).
 */
function formatMomComparison(currentVal, prevVal, isNegative, prevMonthLabel = 'เดือนก่อน') {
    const formatBaht = (v) => v.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

    if (!prevVal || prevVal === 0) {
        if (currentVal > 0) {
            return {
                text: 'ใหม่',
                badgeClass: 'bg-sky-400/15 text-sky-300 border border-sky-400/25',
                tooltip: `${prevMonthLabel}: ไม่มีรายการ`
            };
        }
        return {
            text: '0%',
            badgeClass: 'bg-surface-2 text-slate-400 border border-slate-border/50',
            tooltip: `${prevMonthLabel}: ฿0.00`
        };
    }

    const diff = currentVal - prevVal;
    const pct = (diff / prevVal) * 100;
    const absDiffStr = formatBaht(Math.abs(diff));
    const diffSign = diff > 0 ? '+' : diff < 0 ? '-' : '';
    const pctSign = pct > 0 ? '+' : '';
    const tooltip = `${prevMonthLabel}: ฿${formatBaht(prevVal)} (${diffSign}฿${absDiffStr} / ${pctSign}${pct.toFixed(1)}%)`;

    if (Math.abs(pct) < 0.05) {
        return {
            text: '0%',
            badgeClass: 'bg-surface-2 text-slate-400 border border-slate-border/50',
            tooltip
        };
    }

    const isFavorable = isNegative ? pct > 0 : pct < 0;
    const badgeClass = isFavorable
        ? 'bg-mint/15 text-mint border border-mint/25'
        : 'bg-coral/15 text-coral border border-coral/25';

    return {
        text: `${pctSign}${pct.toFixed(1)}%`,
        badgeClass,
        tooltip
    };
}

function renderDoughnutSection({
    chartInstance,
    chartCanvas,
    monthElem,
    totalElem,
    badgeElem,
    momBadgeElem,
    legendElem,
    items,
    prevItems = [],
    isNegative,
    colorPalette,
    monthLabel,
    prevMonthLabel = 'เดือนก่อน',
    emptyText
}) {
    if (!chartCanvas || !legendElem) return chartInstance;

    const { categoryMap, total } = aggregateByCategory(items);
    const { categoryMap: prevCategoryMap, total: prevTotal } = aggregateByCategory(prevItems);

    const sign = isNegative ? '-' : '';

    // Update Badge
    if (badgeElem) {
        if (total > 0) {
            badgeElem.textContent = `${sign}฿${total.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
        } else {
            badgeElem.textContent = '฿0';
        }
    }

    // Update Header MoM Badge
    if (momBadgeElem) {
        if (total === 0 && prevTotal === 0) {
            momBadgeElem.classList.add('hidden');
        } else {
            const headerMom = formatMomComparison(total, prevTotal, isNegative, prevMonthLabel);
            momBadgeElem.textContent = headerMom.text;
            momBadgeElem.title = headerMom.tooltip;
            momBadgeElem.className = `text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-numbers ${headerMom.badgeClass}`;
        }
    }

    // Update Center Month
    if (monthElem) {
        monthElem.textContent = monthLabel;
    }

    // Update Center Total
    if (totalElem) {
        if (total > 0) {
            const formattedTotal = total >= 1000 ? (total / 1000).toFixed(1) + 'k' : total.toFixed(0);
            totalElem.textContent = `${sign}฿${formattedTotal}`;
        } else {
            totalElem.textContent = '฿0';
        }
    }

    // Handle Empty State
    if (total === 0) {
        legendElem.innerHTML = `<span class="text-xs text-gray-500 py-3">${emptyText}ในเดือนนี้</span>`;

        const emptyLabels = [emptyText];
        const emptyData = [1];
        const emptyColors = ['#23304a'];

        if (chartInstance) {
            chartInstance.data.labels = emptyLabels;
            chartInstance.data.datasets[0].data = emptyData;
            chartInstance.data.datasets[0].backgroundColor = emptyColors;
            if (chartInstance.options.plugins?.tooltip) {
                chartInstance.options.plugins.tooltip.enabled = false;
            }
            chartInstance.update();
            return chartInstance;
        } else {
            const ctx = chartCanvas.getContext('2d');
            return new Chart(ctx, {
                type: 'doughnut',
                data: {
                    labels: emptyLabels,
                    datasets: [{
                        data: emptyData,
                        backgroundColor: emptyColors,
                        borderWidth: 0,
                        hoverOffset: 0
                    }]
                },
                options: {
                    responsive: true,
                    maintainAspectRatio: false,
                    plugins: {
                        legend: { display: false },
                        tooltip: { enabled: false }
                    },
                    cutout: '74%'
                }
            });
        }
    }

    // Render populated data
    const sortedCategories = Object.entries(categoryMap).sort((a, b) => b[1] - a[1]);
    const labels = sortedCategories.map(c => c[0]);
    const data = sortedCategories.map(c => c[1]);
    const backgroundColors = sortedCategories.map((_, i) => colorPalette[i % colorPalette.length]);

    // Update Legend
    legendElem.innerHTML = '';
    sortedCategories.forEach(([cat, val], i) => {
        const percent = ((val / total) * 100).toFixed(0);
        const color = backgroundColors[i];
        const cleanVal = Math.round(val * 100) / 100;
        const formattedAmount = cleanVal.toLocaleString('th-TH', {
            minimumFractionDigits: cleanVal % 1 !== 0 ? 2 : 0,
            maximumFractionDigits: 2
        });

        const prevVal = prevCategoryMap[cat] || 0;
        const mom = formatMomComparison(val, prevVal, isNegative, prevMonthLabel);

        const legendItem = document.createElement('div');
        legendItem.className = "flex items-center gap-2 text-xs font-bold text-white min-w-0";
        legendItem.title = `${cat}: ฿${formattedAmount} (${percent}%) • ${mom.tooltip}`;
        legendItem.innerHTML = `
            <div class="w-2.5 h-2.5 rounded-full flex-shrink-0" style="background-color: ${color}"></div>
            <span class="truncate min-w-0">${cat} <span class="text-slate-400 font-normal tabular-numbers">(${formattedAmount})</span></span>
            <div class="ml-auto flex items-center gap-1.5 flex-shrink-0 pl-1">
                <span class="text-slate-400 font-normal tabular-numbers">(${percent}%)</span>
                <span class="text-[10px] font-bold px-1.5 py-0.5 rounded-md tabular-numbers leading-none ${mom.badgeClass}" title="${mom.tooltip}">${mom.text}</span>
            </div>
        `;
        legendElem.appendChild(legendItem);
    });

    if (chartInstance) {
        chartInstance.data.labels = labels;
        chartInstance.data.datasets[0].data = data;
        chartInstance.data.datasets[0].backgroundColor = backgroundColors;
        if (chartInstance.options.plugins?.tooltip) {
            chartInstance.options.plugins.tooltip.enabled = true;
        }
        chartInstance.update();
        return chartInstance;
    } else {
        const ctx = chartCanvas.getContext('2d');
        return new Chart(ctx, {
            type: 'doughnut',
            data: {
                labels: labels,
                datasets: [{
                    data: data,
                    backgroundColor: backgroundColors,
                    borderWidth: 0,
                    hoverOffset: 4
                }]
            },
            options: {
                responsive: true,
                maintainAspectRatio: false,
                plugins: {
                    legend: { display: false },
                    tooltip: {
                        enabled: true,
                        callbacks: {
                            label: function(context) {
                                let label = context.label || '';
                                if (label) label += ': ';
                                if (context.parsed !== null) {
                                    label += `${sign}฿${context.parsed.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
                                }
                                return label;
                            }
                        }
                    }
                },
                cutout: '74%'
            }
        });
    }
}

async function updateCategorySpending(expenses, refMonth, refYear) {
    let currentM = refMonth;
    let currentY = refYear;
    if (!currentM || !currentY) {
        const globalSelect = document.getElementById('globalMonthSelect');
        if (globalSelect && globalSelect.value) {
            const [y, m] = globalSelect.value.split('-').map(Number);
            currentY = y;
            currentM = m;
        } else {
            const today = new Date();
            currentM = today.getMonth() + 1;
            currentY = today.getFullYear();
        }
    }

    const prevM = currentM === 1 ? 12 : currentM - 1;
    const prevY = currentM === 1 ? currentY - 1 : currentY;

    const monthDate = new Date(currentY, currentM - 1, 1);
    const monthLabel = monthDate.toLocaleDateString('th-TH', { month: 'short' });
    const prevMonthDate = new Date(prevY, prevM - 1, 1);
    const prevMonthLabel = prevMonthDate.toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });

    // Include all transactions in spending unless it's categorized as Income
    const isSpendingItem = (item) => item.category !== 'รายได้' && item.category !== 'Income';
    const currentMonthExpenses = expenses.filter(item => {
        const d = parseSheetDate(item.date);
        return d && d.getFullYear() === currentY && (d.getMonth() + 1) === currentM && isSpendingItem(item);
    });
    const prevMonthExpenses = expenses.filter(item => {
        const d = parseSheetDate(item.date);
        return d && d.getFullYear() === prevY && (d.getMonth() + 1) === prevM && isSpendingItem(item);
    });

    const positiveExpenses = currentMonthExpenses.filter(item => (parseFloat(item.amount) || 0) > 0);
    const negativeExpenses = currentMonthExpenses.filter(item => (parseFloat(item.amount) || 0) < 0);
    const prevPositiveExpenses = prevMonthExpenses.filter(item => (parseFloat(item.amount) || 0) > 0);
    const prevNegativeExpenses = prevMonthExpenses.filter(item => (parseFloat(item.amount) || 0) < 0);

    // Render Positive Chart
    positiveDoughnutChart = renderDoughnutSection({
        chartInstance: positiveDoughnutChart,
        chartCanvas: document.getElementById('positiveDoughnutChart'),
        monthElem: document.getElementById('positiveSpendingMonth'),
        totalElem: document.getElementById('positiveSpendingTotal'),
        badgeElem: document.getElementById('positiveSpendingBadge'),
        momBadgeElem: document.getElementById('positiveSpendingMomBadge'),
        legendElem: document.getElementById('positiveCategoryLegend'),
        items: positiveExpenses,
        prevItems: prevPositiveExpenses,
        isNegative: false,
        colorPalette: POSITIVE_COLORS,
        monthLabel: monthLabel,
        prevMonthLabel: prevMonthLabel,
        emptyText: 'ไม่มียอดบวก'
    });

    // Render Negative Chart
    negativeDoughnutChart = renderDoughnutSection({
        chartInstance: negativeDoughnutChart,
        chartCanvas: document.getElementById('negativeDoughnutChart'),
        monthElem: document.getElementById('negativeSpendingMonth'),
        totalElem: document.getElementById('negativeSpendingTotal'),
        badgeElem: document.getElementById('negativeSpendingBadge'),
        momBadgeElem: document.getElementById('negativeSpendingMomBadge'),
        legendElem: document.getElementById('negativeCategoryLegend'),
        items: negativeExpenses,
        prevItems: prevNegativeExpenses,
        isNegative: true,
        colorPalette: NEGATIVE_COLORS,
        monthLabel: monthLabel,
        prevMonthLabel: prevMonthLabel,
        emptyText: 'ไม่มียอดลบ'
    });
}

const categoryIcons = {
    "อาหาร/เครื่องดิ่ม": "fa-utensils",
    "การเดินทาง": "fa-car",
    "ช้อปปิ้ง/บริการ": "fa-bag-shopping",
    "ร้านค้า": "fa-bag-shopping",
    "ไลฟ์สไตล์": "fa-gamepad",
    "สาธารณูปโภค": "fa-house",
    "การรักษาพยาบาล": "fa-heart-pulse",
    "ชำระค่าบัตรแล้ว": "fa-money-bill-wave",
    "Cash Back": "fa-money-bill-wave",
    "Fixed Cost": "fa-money-bill-wave",
};

function getIconForCategory(category) {
    return categoryIcons[category] || "fa-tags";
}

async function renderTransactionHistory(expenses, refMonth, refYear) {
    const today = new Date();
    const currentM = refMonth || today.getMonth() + 1;
    const currentY = refYear || today.getFullYear();

    // Filter for current month
    loadedExpenses = expenses.filter(item => {
        const d = parseSheetDate(item.date);
        return d && d.getFullYear() === currentY && (d.getMonth() + 1) === currentM;
    });

    const startDateVal = document.getElementById('historyStartDate')?.value || '';
    const endDateVal = document.getElementById('historyEndDate')?.value || '';
    const hasDateRange = Boolean(startDateVal || endDateVal);

    if (hasDateRange) {
        isCrossMonthFilterActive = true;
        updateFilterDropdowns(allExpensesCache, true);
        applyHistoryFilters({ resetPage: false });
    } else {
        isCrossMonthFilterActive = false;
        updateFilterDropdowns(loadedExpenses, true);
        applyHistoryFilters({ resetPage: true });
    }
}

function initTransactionPagination() {
    const itemsPerPageSelect = document.getElementById('itemsPerPageSelect');
    const prevPageBtn = document.getElementById('prevPageBtn');
    const nextPageBtn = document.getElementById('nextPageBtn');

    if (itemsPerPageSelect) {
        itemsPerPageSelect.addEventListener('change', (e) => {
            transactionPageSize = parseInt(e.target.value, 10) || 10;
            transactionCurrentPage = 1;
            renderCurrentTransactionPage();
        });
    }

    if (prevPageBtn) {
        prevPageBtn.addEventListener('click', () => {
            if (transactionCurrentPage > 1) {
                transactionCurrentPage--;
                renderCurrentTransactionPage();
            }
        });
    }

    if (nextPageBtn) {
        nextPageBtn.addEventListener('click', () => {
            const totalPages = Math.ceil(currentFilteredTransactions.length / transactionPageSize) || 1;
            if (transactionCurrentPage < totalPages) {
                transactionCurrentPage++;
                renderCurrentTransactionPage();
            }
        });
    }
}

function renderTransactionList(expensesToRender) {
    // Sort by date descending
    currentFilteredTransactions = [...expensesToRender].sort((a, b) => {
        const dateA = parseSheetDate(a.date) || new Date(0);
        const dateB = parseSheetDate(b.date) || new Date(0);
        return dateB - dateA;
    });

    renderCurrentTransactionPage();
}

async function handleDeleteTransaction(item, triggerBtn) {
    if (!item || !item.id) {
        showToast("ไม่พบรหัสรายการสำหรับลบ", "error");
        return;
    }

    const amountNum = parseFloat(item.amount) || 0;
    const amountFormatted = amountNum.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const desc = item.note ? `${item.category || 'ทั่วไป'} (${item.note})` : (item.category || 'ทั่วไป');
    const confirmed = confirm(`ยืนยันการลบรายการ "${desc}"\nวันที่ ${item.date || '-'} จำนวน ฿${amountFormatted} ใช่หรือไม่?`);
    if (!confirmed) return;

    const originalHtml = triggerBtn ? triggerBtn.innerHTML : '';
    if (triggerBtn) {
        triggerBtn.disabled = true;
        triggerBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin text-[10px]"></i>';
    }

    try {
        await deleteTransaction(item.id);
        showToast("ลบรายการเรียบร้อยแล้ว!");
        await reloadTransactionsAndRefresh();
    } catch (err) {
        console.error("Error deleting transaction:", err);
        showToast(err?.message || "ไม่สามารถลบรายการได้", "error");
        if (triggerBtn) {
            triggerBtn.disabled = false;
            triggerBtn.innerHTML = originalHtml;
        }
    }
}

function renderCurrentTransactionPage() {
    const transactionList = document.getElementById('transactionList');
    const paginationInfo = document.getElementById('paginationInfo');
    const prevPageBtn = document.getElementById('prevPageBtn');
    const nextPageBtn = document.getElementById('nextPageBtn');
    const paginationPages = document.getElementById('paginationPages');
    const paginationContainer = document.getElementById('transactionPagination');

    if (!transactionList) return;

    const totalItems = currentFilteredTransactions.length;
    const totalPages = Math.ceil(totalItems / transactionPageSize) || 1;

    // Ensure valid page range
    if (transactionCurrentPage > totalPages) {
        transactionCurrentPage = totalPages;
    }
    if (transactionCurrentPage < 1) {
        transactionCurrentPage = 1;
    }

    const startIndex = (transactionCurrentPage - 1) * transactionPageSize;
    const endIndex = Math.min(startIndex + transactionPageSize, totalItems);
    const pageItems = currentFilteredTransactions.slice(startIndex, endIndex);

    transactionList.innerHTML = '';

    if (totalItems === 0) {
        transactionList.innerHTML = `
            <div class="flex flex-col items-center justify-center h-40 text-gray-500 font-medium">
                <i class="fa-solid fa-receipt text-3xl mb-3 opacity-20"></i>
                <p>ไม่พบรายการที่ตรงกับเงื่อนไข</p>
            </div>
        `;
        if (paginationInfo) paginationInfo.textContent = '0 - 0 จาก 0 รายการ';
        if (prevPageBtn) prevPageBtn.disabled = true;
        if (nextPageBtn) nextPageBtn.disabled = true;
        if (paginationPages) paginationPages.innerHTML = '';
        return;
    }

    pageItems.forEach(item => {
        const date = parseSheetDate(item.date);
        const dateStr = date ? date.toLocaleDateString('th-TH', { day: '2-digit', month: 'short', year: 'numeric' }) : (item.date || '-');
        const amount = parseFloat(item.amount) || 0;
        const isIncome = amount > 0;
        const icon = getIconForCategory(item.category);
        const safeCategory = escapeHtml(item.category || 'ทั่วไป');
        const safeNote = escapeHtml(item.note || '-');
        const safeCard = escapeHtml(item.card || '');
        const safeDateStr = escapeHtml(dateStr);

        const row = document.createElement('div');
        row.dataset.id = item.id || '';
        row.className = "flex items-center justify-between gap-2 py-2 sm:py-2.5 px-2 sm:px-2.5 sm:grid sm:grid-cols-12 sm:gap-2 hover:bg-surface-2/60 rounded-xl transition-colors group border-b border-surface-3/30 sm:border-b-0";
        row.innerHTML = `
            <div class="flex items-center gap-2.5 sm:col-span-3 min-w-0">
                <div class="w-8 h-8 rounded-lg bg-surface-2 group-hover:bg-surface-3 flex-shrink-0 flex items-center justify-center ${isIncome ? 'text-mint bg-mint/10' : 'text-slate-400'} text-xs transition-colors border border-slate-border/50">
                    <i class="fa-solid ${icon}"></i>
                </div>
                <div class="flex flex-col min-w-0">
                    <span class="text-xs font-bold text-white truncate sm:hidden">${safeCategory}</span>
                    <span class="text-xs font-bold text-white mb-0.5 hidden sm:block truncate">${safeDateStr}</span>
                    <span class="text-[10px] text-slate-400 font-medium tracking-wide truncate">${safeCard ? (safeDateStr + ' • ' + safeCard) : safeDateStr}</span>
                </div>
            </div>
            <div class="hidden sm:flex sm:col-span-2 items-center min-w-0">
                <span class="text-xs font-semibold text-slate-200 truncate" title="${safeCategory}">${safeCategory}</span>
            </div>
            <div class="hidden sm:flex sm:col-span-3 items-center min-w-0">
                <span class="text-xs font-medium text-slate-400 truncate" title="${safeNote}">${safeNote}</span>
            </div>
            <div class="flex items-center gap-2 sm:contents flex-shrink-0">
                <div class="flex flex-col items-end sm:col-span-2 sm:text-right flex-shrink-0">
                    <span class="text-xs sm:text-sm font-extrabold ${isIncome ? 'text-mint' : 'text-white'} tabular-numbers">
                        ${isIncome ? '+' : ''}${amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                    ${item.note ? `<span class="text-[10px] text-slate-400 truncate max-w-[110px] sm:hidden text-right">${safeNote}</span>` : ''}
                </div>
                <div class="flex items-center justify-end gap-1 sm:col-span-2 flex-shrink-0">
                    <button type="button" class="tx-edit-btn w-7 h-7 rounded-lg bg-surface-2 hover:bg-mint/20 text-slate-400 hover:text-mint transition flex items-center justify-center border border-slate-border/50 cursor-pointer active:scale-95" title="แก้ไขรายการ" aria-label="แก้ไขรายการ">
                        <i class="fa-solid fa-pen text-[10px]"></i>
                    </button>
                    <button type="button" class="tx-delete-btn w-7 h-7 rounded-lg bg-surface-2 hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition flex items-center justify-center border border-slate-border/50 cursor-pointer active:scale-95" title="ลบรายการ" aria-label="ลบรายการ">
                        <i class="fa-solid fa-trash-can text-[10px]"></i>
                    </button>
                </div>
            </div>
        `;

        const editBtn = row.querySelector('.tx-edit-btn');
        const deleteBtn = row.querySelector('.tx-delete-btn');

        editBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            openEditTransactionModal(item);
        });

        deleteBtn?.addEventListener('click', (e) => {
            e.stopPropagation();
            handleDeleteTransaction(item, deleteBtn);
        });

        transactionList.appendChild(row);
    });

    // Update pagination status & text
    if (paginationInfo) {
        paginationInfo.textContent = `${startIndex + 1} - ${endIndex} จาก ${totalItems} รายการ`;
    }

    if (prevPageBtn) {
        prevPageBtn.disabled = transactionCurrentPage <= 1;
    }
    if (nextPageBtn) {
        nextPageBtn.disabled = transactionCurrentPage >= totalPages;
    }

    // Render page buttons
    if (paginationPages) {
        paginationPages.innerHTML = '';

        // Calculate pages to show
        let pagesToShow = [];
        if (totalPages <= 5) {
            for (let i = 1; i <= totalPages; i++) pagesToShow.push(i);
        } else {
            if (transactionCurrentPage <= 3) {
                pagesToShow = [1, 2, 3, 4, '...', totalPages];
            } else if (transactionCurrentPage >= totalPages - 2) {
                pagesToShow = [1, '...', totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
            } else {
                pagesToShow = [1, '...', transactionCurrentPage - 1, transactionCurrentPage, transactionCurrentPage + 1, '...', totalPages];
            }
        }

        pagesToShow.forEach(page => {
            if (page === '...') {
                const ellipsis = document.createElement('span');
                ellipsis.className = 'px-1.5 py-1 text-gray-500 text-xs select-none';
                ellipsis.textContent = '...';
                paginationPages.appendChild(ellipsis);
            } else {
                const btn = document.createElement('button');
                btn.className = `w-7 h-7 rounded-lg text-xs font-semibold flex items-center justify-center transition shadow-sm ${
                    page === transactionCurrentPage
                        ? 'bg-mint text-slate-900 font-bold'
                        : 'bg-slate-700 hover:bg-slate-600 text-gray-300'
                }`;
                btn.textContent = page;
                btn.addEventListener('click', () => {
                    transactionCurrentPage = page;
                    renderCurrentTransactionPage();
                });
                paginationPages.appendChild(btn);
            }
        });
    }
}

function parseSheetDate(dateStr) {
    if (!dateStr) return null;

    try {
        const str = dateStr.toString().split(/[T ]/)[0]; // Remove time if present
        const parts = str.split(/[\/\-.]/);

        if (parts.length >= 3) {
            let p0 = parseInt(parts[0], 10);
            let p1 = parseInt(parts[1], 10);
            let p2 = parseInt(parts[2], 10);

            let year, month, day;
            // Year Detection (BE years usually >= 2400, CE years 1900-2100)
            if (p2 >= 2400 || p2 > 1900) { 
                year = p2; month = p1; day = p0;
            } else { 
                year = p0; month = p1; day = p2;
            }

            if (year >= 2400) year -= 543;
            
            // USE NUMERIC SETTERS FOR MAXIMUM RELIABILITY
            // .month() is 0-indexed in dayjs
            const d = dayjs().year(year).month(month - 1).date(day).startOf('day');
            
            if (d.isValid()) return d.toDate();
        }
    } catch (e) {
        console.error("Error parsing date:", dateStr, e);
    }

    // Ultra-safe fallback using native Date constructor with numeric parts
    const fallbackParts = dateStr.toString().split(/[T ]/)[0].split(/[\/\-.]/);
    if (fallbackParts.length >= 3) {
        let y = parseInt(fallbackParts[0], 10);
        let m = parseInt(fallbackParts[1], 10);
        let d = parseInt(fallbackParts[2], 10);
        if (d >= 2400 || d > 1900) { let tmp = y; y = d; d = tmp; }
        if (y >= 2400) y -= 543;
        return new Date(y, m - 1, d);
    }

    return null;
}

async function updateDashboardTotals(expenses, refMonth, refYear) {
    try {
        if (!expenses) expenses = await getTransactions();
        
        const today = new Date();
        const currentM = refMonth || today.getMonth() + 1;
        const currentY = refYear || today.getFullYear();
        const prevM = currentM === 1 ? 12 : currentM - 1;
        const prevY = currentM === 1 ? currentY - 1 : currentY;

        let currentTotal = 0;
        let prevTotal = 0;

        expenses.forEach(item => {
            const d = parseSheetDate(item.date);
            if (!d) return;

            const sheetYear = d.getFullYear();
            const sheetMonth = d.getMonth() + 1;
            const amt = parseFloat(item.amount) || 0;
            
            if(sheetYear === currentY && sheetMonth === currentM) {
                currentTotal += amt;
            } else if (sheetYear === prevY && sheetMonth === prevM) {
                prevTotal += amt;
            }
        });

        const balanceElem = document.getElementById('totalBalanceAmount');
        const percentElem = document.getElementById('totalBalancePercent');
        
        if (balanceElem) {
            balanceElem.textContent = '฿' + currentTotal.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
        }
        
        if (percentElem) {
            if (prevTotal === 0) {
                if (currentTotal > 0) {
                    percentElem.textContent = '+100%';
                    percentElem.className = 'bg-red-500/20 text-red-400 text-xs font-bold px-2 py-1 rounded-md mb-1';
                } else {
                    percentElem.textContent = '0%';
                    percentElem.className = 'bg-slate-700 text-gray-400 text-xs font-bold px-2 py-1 rounded-md mb-1';
                }
            } else {
                const diff = currentTotal - prevTotal;
                const pct = (diff / prevTotal) * 100;
                let sign = pct > 0 ? '+' : '';
                percentElem.textContent = sign + pct.toFixed(1) + '%';
                
                // Color Logic: - = Green (Mint), + = Red
                if (pct < 0) {
                    percentElem.className = 'bg-[#103020] text-mint text-xs font-bold px-2 py-1 rounded-md mb-1';
                } else if (pct > 0) {
                    percentElem.className = 'bg-red-500/20 text-red-500 text-xs font-bold px-2 py-1 rounded-md mb-1';
                } else {
                    percentElem.className = 'bg-slate-700 text-gray-400 text-xs font-bold px-2 py-1 rounded-md mb-1';
                }
            }
        }

    } catch(err) {
        console.error("Error in updateDashboardTotals:", err);
    }
}

/**
 * Update Fixed Cost Notifications (Bell Badge & Dropdown List)
 * Only displays items that are due today or overdue in the current month
 */
function updateFixedCostNotifications(expenses, fixedCosts) {
    const badge = document.getElementById('notificationBadge');
    const countElem = document.getElementById('notificationDueCount');
    const listElem = document.getElementById('notificationList');
    if (!badge || !listElem) return;

    if (!Array.isArray(fixedCosts) || fixedCosts.length === 0) {
        badge.classList.add('hidden');
        if (countElem) {
            countElem.textContent = '0 รายการ';
            countElem.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-surface-2 text-slate-400 border border-slate-border/50';
        }
        listElem.innerHTML = `
            <div class="flex flex-col items-center justify-center py-6 text-slate-400 font-medium text-xs text-center">
                <i class="fa-solid fa-calendar-check text-2xl mb-1.5 opacity-30 text-slate-500"></i>
                <p class="text-white font-bold text-xs mb-0.5">ยังไม่มีรายการ Fixed Cost</p>
                <a href="fixed-cost.html" class="text-mint hover:underline text-[11px] mt-1">คลิกที่นี่เพื่อเพิ่มรายการ</a>
            </div>
        `;
        return;
    }

    const today = new Date();
    const currentM = today.getMonth() + 1;
    const currentY = today.getFullYear();
    const currentDay = today.getDate();

    const dueItems = [];

    fixedCosts.forEach(item => {
        // 1. Check end_date expiration
        if (item.end_date) {
            const endD = parseSheetDate(item.end_date);
            if (endD) {
                const endYear = endD.getFullYear();
                const endMonth = endD.getMonth() + 1;
                if (currentY > endYear || (currentY === endYear && currentM > endMonth)) {
                    return; // Expired, skip
                }
            }
        }

        // 2. Cumulative payments across ALL time
        const tag = `[Fixed Cost: ${item.name}]`;
        let totalCumulativePaid = 0;
        let paidThisMonth = false;

        if (Array.isArray(expenses)) {
            expenses.forEach(exp => {
                const noteStr = (exp.note || '').toString();
                const isFixedCostMatch = (item.id && exp.fixedCostId && exp.fixedCostId === item.id) || noteStr.includes(tag);
                if (isFixedCostMatch) {
                    const amt = Math.abs(parseFloat(exp.amount) || 0);
                    totalCumulativePaid += amt;

                    const d = parseSheetDate(exp.date);
                    if (d && d.getFullYear() === currentY && (d.getMonth() + 1) === currentM) {
                        paidThisMonth = true;
                    }
                }
            });
        }

        const targetAmount = parseFloat(item.target_amount) || 0;
        const isFullyCompleted = targetAmount > 0 && totalCumulativePaid >= targetAmount;

        // If goal is fully completed, skip
        if (isFullyCompleted) {
            return;
        }

        // If already paid in the current month, skip
        if (paidThisMonth) {
            return;
        }

        // 3. Due calculation: notify only if currentDay >= dueDay in the current month
        const dueDay = parseInt(item.due_day, 10) || 1;
        if (currentDay < dueDay) {
            // Not due yet, skip
            return;
        }

        const isDueToday = (currentDay === dueDay);
        const daysOverdue = currentDay - dueDay;
        const remainingAmount = targetAmount > 0 ? Math.max(0, targetAmount - totalCumulativePaid) : 0;

        dueItems.push({
            item,
            dueDay,
            isDueToday,
            daysOverdue,
            targetAmount,
            remainingAmount
        });
    });

    // Update Badge & Header Counter
    const dueCount = dueItems.length;
    if (dueCount > 0) {
        badge.textContent = dueCount > 99 ? '99+' : String(dueCount);
        badge.classList.remove('hidden');
        if (countElem) {
            countElem.textContent = `${dueCount} รายการ`;
            countElem.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-coral/15 text-coral border border-coral/30';
        }
    } else {
        badge.classList.add('hidden');
        if (countElem) {
            countElem.textContent = '0 รายการ';
            countElem.className = 'text-[10px] font-bold px-2 py-0.5 rounded-full bg-mint/15 text-mint border border-mint/30';
        }
    }

    // Render list
    if (dueItems.length === 0) {
        listElem.innerHTML = `
            <div class="flex flex-col items-center justify-center py-6 text-slate-400 font-medium text-xs text-center">
                <div class="w-10 h-10 rounded-full bg-mint/10 text-mint flex items-center justify-center mb-2">
                    <i class="fa-solid fa-circle-check text-lg"></i>
                </div>
                <p class="text-white font-bold text-xs mb-0.5">ไม่มีรายการที่ต้องชำระในขณะนี้</p>
                <span class="text-[10px] text-slate-400">รายการ Fixed Cost ทั้งหมดชำระครบถ้วนแล้ว 🎉</span>
            </div>
        `;
        return;
    }

    // Sort: overdue first (highest daysOverdue first), then due today
    dueItems.sort((a, b) => {
        if (a.isDueToday !== b.isDueToday) return a.isDueToday ? 1 : -1;
        return b.daysOverdue - a.daysOverdue;
    });

    listElem.innerHTML = dueItems.map((p, idx) => {
        const item = p.item;
        const safeName = escapeHtml(item.name);
        const safeType = escapeHtml(item.type || 'ทั่วไป');
        const safeCard = escapeHtml(item.card || 'ไม่ระบุบัตร');
        return `
            <div class="p-2.5 sm:p-3 rounded-2xl border transition-all duration-200 flex flex-col gap-2 ${
                p.isDueToday 
                    ? 'bg-amber-500/10 border-amber-500/30 hover:border-amber-500/50' 
                    : 'bg-coral/10 border-coral/40 hover:border-coral/60 shadow-[0_0_12px_rgba(251,113,133,0.12)]'
            }">
                <!-- Header (Title, Card, Status badge) -->
                <div class="flex items-start justify-between gap-2">
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-1.5 flex-wrap">
                            <span class="text-xs font-extrabold text-white truncate">${safeName}</span>
                            <span class="text-[9px] font-bold px-1.5 py-0.2 rounded bg-surface-2 text-slate-300 border border-slate-border/50">
                                ${safeType}
                            </span>
                        </div>
                        <div class="flex items-center gap-1.5 text-[10px] text-slate-400 mt-1">
                            <span class="text-slate-300 font-medium flex items-center gap-1">
                                <i class="fa-regular fa-credit-card text-[9px] text-mint"></i> ${safeCard}
                            </span>
                            <span>•</span>
                            <span>ครบวันที่ ${p.dueDay}</span>
                        </div>
                    </div>

                    <!-- Status Pill -->
                    <div class="flex-shrink-0">
                        ${p.isDueToday ? `
                            <span class="text-[10px] font-extrabold text-amber-400 bg-amber-400/15 border border-amber-400/30 px-2 py-0.5 rounded-lg flex items-center gap-1">
                                <i class="fa-solid fa-clock text-[9px]"></i> ครบกำหนดวันนี้
                            </span>
                        ` : `
                            <span class="text-[10px] font-extrabold text-coral bg-coral-dim border border-coral/40 px-2 py-0.5 rounded-lg flex items-center gap-1 animate-pulse">
                                <i class="fa-solid fa-circle-exclamation text-[9px]"></i> เลยกำหนด ${p.daysOverdue} วัน
                            </span>
                        `}
                    </div>
                </div>

                <!-- Footer & Action Button -->
                <div class="flex items-center justify-between pt-1.5 border-t border-surface-3/50 text-[10px]">
                    <span class="text-slate-400">
                        ${p.targetAmount > 0 ? `เป้าหมาย: ฿${p.targetAmount.toLocaleString('th-TH')}` : 'ยอดตามจริง'}
                    </span>
                    <div class="flex items-center gap-1.5">
                        <button type="button" data-due-index="${idx}"
                            class="reconcile-fc-quick-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold bg-mint/15 hover:bg-mint/25 text-mint border border-mint/40 transition active:scale-95 cursor-pointer flex items-center gap-1"
                            title="เลือกยอดที่มีอยู่แล้วในเดือนนี้มากระทบยอด">
                            <i class="fa-solid fa-check-double text-[9px]"></i> จ่ายแล้ว
                        </button>
                        <button type="button" data-due-index="${idx}"
                            class="pay-fc-quick-btn px-2.5 py-1 rounded-lg text-[10px] font-extrabold ${p.isDueToday ? 'bg-amber-400 hover:bg-amber-300 text-void' : 'bg-coral hover:bg-coral-light text-white shadow-glow-coral'} transition active:scale-95 cursor-pointer flex items-center gap-1">
                            <i class="fa-solid fa-money-bill-wave text-[9px]"></i> ชำระเงิน
                        </button>
                    </div>
                </div>
            </div>
        `;
    }).join('');

    listElem.querySelectorAll('.reconcile-fc-quick-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(btn.dataset.dueIndex, 10);
            const entry = dueItems[idx];
            if (entry && typeof window.openReconcileFixedCostModal === 'function') {
                window.openReconcileFixedCostModal(
                    entry.item.id || '',
                    entry.item.name || '',
                    entry.item.card || '',
                    entry.dueDay,
                    entry.targetAmount || 0,
                    entry.remainingAmount || 0
                );
            }
        });
    });

    listElem.querySelectorAll('.pay-fc-quick-btn').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.stopPropagation();
            const idx = parseInt(btn.dataset.dueIndex, 10);
            const entry = dueItems[idx];
            if (entry && typeof window.openPayFixedCostModal === 'function') {
                window.openPayFixedCostModal(
                    entry.item.id || '',
                    entry.item.name || '',
                    entry.item.card || '',
                    entry.dueDay,
                    entry.targetAmount || 0,
                    entry.remainingAmount || 0
                );
            }
        });
    });
}

/**
 * Initialize Notification Dropdown Popover
 */
function initNotificationDropdown() {
    const btn = document.getElementById('notificationBellBtn');
    const dropdown = document.getElementById('notificationDropdown');
    const container = document.getElementById('notificationContainer');
    if (!btn || !dropdown) return;

    btn.addEventListener('click', (e) => {
        e.stopPropagation();
        const isHidden = dropdown.classList.contains('hidden');
        if (isHidden) {
            dropdown.classList.remove('hidden');
        } else {
            dropdown.classList.add('hidden');
        }
    });

    document.addEventListener('click', (e) => {
        if (container && !container.contains(e.target)) {
            dropdown.classList.add('hidden');
        }
    });
}

/**
 * Initialize Quick Pay Modal for Fixed Costs
 */
function initPayFixedCostModal() {
    const modal = document.getElementById('payFixedCostModal');
    const closeBtn = document.getElementById('closePayFcModal');
    const confirmBtn = document.getElementById('confirmPayFcBtn');
    const amountInput = document.getElementById('payFcAmount');
    const dateInput = document.getElementById('payFcDate');
    const cardSelect = document.getElementById('payFcCard');
    const noteInput = document.getElementById('payFcNote');
    const infoBox = document.getElementById('payFcInfoBox');
    const titleElem = document.getElementById('payFcModalTitle');

    if (!modal || !closeBtn || !confirmBtn) return;

    const toggleModal = (show) => {
        if (show) {
            modal.classList.remove('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.remove('translate-y-8');
        } else {
            modal.classList.add('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.add('translate-y-8');
        }
    };

    closeBtn.addEventListener('click', () => toggleModal(false));
    modal.addEventListener('click', (e) => {
        if (e.target === modal) toggleModal(false);
    });

    // Expose open modal globally
    window.openPayFixedCostModal = (id, name, card, dueDay, targetAmount, remainingAmount) => {
        const idElem = document.getElementById('payFcItemId');
        const nameElem = document.getElementById('payFcItemName');
        if (idElem) idElem.value = id;
        if (nameElem) nameElem.value = name;

        if (titleElem) titleElem.textContent = `ชำระ ${name}`;

        if (infoBox) {
            infoBox.innerHTML = `
                <div class="flex items-center justify-between">
                    <span class="text-slate-400">บัตรที่ผูก:</span>
                    <span class="text-white font-bold">${card || '-'}</span>
                </div>
                <div class="flex items-center justify-between">
                    <span class="text-slate-400">วันครบกำหนด:</span>
                    <span class="text-white font-bold">ทุกวันที่ ${dueDay} ของเดือน</span>
                </div>
                ${targetAmount > 0 ? `
                    <div class="flex items-center justify-between pt-1 border-t border-surface-3/50 text-[11px]">
                        <span class="text-slate-400">ยอดคงเหลือที่ต้องผ่อน:</span>
                        <span class="text-coral font-bold tabular-numbers">฿${parseFloat(remainingAmount).toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
                    </div>
                ` : ''}
            `;
        }

        if (dateInput) {
            dateInput.value = dayjs().format('YYYY-MM-DD');
        }
        if (cardSelect && card) {
            cardSelect.value = card;
        }
        if (amountInput) {
            amountInput.value = '';
            setTimeout(() => amountInput.focus(), 150);
        }
        if (noteInput) {
            noteInput.value = `[Fixed Cost: ${name}]`;
        }

        // Close notification popover if open
        document.getElementById('notificationDropdown')?.classList.add('hidden');

        toggleModal(true);
    };

    // Confirm Payment
    confirmBtn.addEventListener('click', async () => {
        const amount = parseFloat(amountInput.value);
        const dateVal = dateInput.value;
        const cardVal = cardSelect.value;
        const noteVal = noteInput.value.trim();
        const itemId = document.getElementById('payFcItemId')?.value?.trim() || null;
        const itemName = document.getElementById('payFcItemName')?.value || '';

        if (!amount || isNaN(amount) || amount <= 0) {
            showToast("กรุณาระบุจำนวนเงินที่ถูกต้อง", "error");
            return;
        }
        if (!cardVal) {
            showToast("กรุณาเลือกบัตร", "error");
            return;
        }

        const formattedDate = isoToBeDate(dateVal);
        if (!formattedDate) {
            showToast("รูปแบบวันที่ไม่ถูกต้อง", "error");
            return;
        }

        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '<i class="fa-solid fa-spinner fa-spin mr-1.5"></i> กำลังบันทึก...';

        try {
            // Ensure note has [Fixed Cost: Name] tag
            let finalNote = noteVal;
            const requiredTag = `[Fixed Cost: ${itemName}]`;
            if (itemName && !finalNote.includes(requiredTag)) {
                finalNote = `${requiredTag} ${finalNote}`.trim();
            }

            const data = {
                date: formattedDate,
                amount: amount,
                card: cardVal,
                category: 'Fixed Cost',
                note: finalNote,
                fixedCostId: itemId
            };

            await createTransaction(data);

            showToast("บันทึกการชำระ Fixed Cost เรียบร้อยแล้ว!");
            toggleModal(false);

            // Refresh Dashboard
            await reloadTransactionsAndRefresh();

        } catch (err) {
            console.error("Error posting fixed cost payment:", err);
            showToast(err?.message || "เกิดข้อผิดพลาดในการบันทึก", "error");
        } finally {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = '<i class="fa-solid fa-check"></i> <span>ยืนยันบันทึกการชำระเงิน</span>';
        }
    });
}

/**
 * Initialize Reconcile Fixed Cost Modal (Mark as Paid by matching existing monthly transactions)
 */
function initReconcileFixedCostModal() {
    const modal = document.getElementById('reconcileFixedCostModal');
    const closeBtn = document.getElementById('closeReconcileFcModal');
    const confirmBtn = document.getElementById('confirmReconcileFcBtn');
    const titleElem = document.getElementById('reconcileFcModalTitle');
    const infoBox = document.getElementById('reconcileFcInfoBox');
    const listElem = document.getElementById('reconcileFcTxList');
    const summaryElem = document.getElementById('reconcileFcSummary');
    const searchInput = document.getElementById('reconcileFcSearchInput');
    const filterFcBtn = document.getElementById('reconcileFilterFcBtn');
    const filterAllBtn = document.getElementById('reconcileFilterAllBtn');

    if (!modal || !closeBtn || !confirmBtn || !listElem) return;

    let currentFcContext = null;
    let activeFilter = 'fixed_cost'; // 'fixed_cost' | 'all'
    let selectedTxIds = new Set();

    const thaiMonths = [
        'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
        'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
    ];

    const toggleModal = (show) => {
        if (show) {
            modal.classList.remove('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.remove('translate-y-8');
        } else {
            modal.classList.add('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.add('translate-y-8');
        }
    };

    const setFilterTabUI = (filter) => {
        activeFilter = filter;
        if (filterFcBtn && filterAllBtn) {
            const activeClass = 'reconcile-filter-tab flex-1 sm:flex-none px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer bg-mint text-void';
            const inactiveClass = 'reconcile-filter-tab flex-1 sm:flex-none px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer text-slate-400 hover:text-white';
            filterFcBtn.className = filter === 'fixed_cost' ? activeClass : inactiveClass;
            filterAllBtn.className = filter === 'all' ? activeClass : inactiveClass;
        }
    };

    const getMonthlyCandidates = () => {
        const today = new Date();
        const currentM = today.getMonth() + 1;
        const currentY = today.getFullYear();
        const fcCard = (currentFcContext?.card || '').trim().toLowerCase();

        const monthly = (allExpensesCache || []).filter(exp => {
            if (!exp || !exp.id) return false;
            const d = parseSheetDate(exp.date);
            return d && d.getFullYear() === currentY && (d.getMonth() + 1) === currentM;
        });

        // Sort: Fixed Cost category first, then matching card, then newest date
        monthly.sort((a, b) => {
            const aIsFc = (a.category || '').trim().toLowerCase() === 'fixed cost' ? 1 : 0;
            const bIsFc = (b.category || '').trim().toLowerCase() === 'fixed cost' ? 1 : 0;
            if (aIsFc !== bIsFc) return bIsFc - aIsFc;

            const aCardMatch = fcCard && (a.card || '').trim().toLowerCase() === fcCard ? 1 : 0;
            const bCardMatch = fcCard && (b.card || '').trim().toLowerCase() === fcCard ? 1 : 0;
            if (aCardMatch !== bCardMatch) return bCardMatch - aCardMatch;

            const da = parseSheetDate(a.date)?.getTime() || 0;
            const db = parseSheetDate(b.date)?.getTime() || 0;
            return db - da;
        });

        return monthly;
    };

    const updateSelectionSummary = () => {
        const selectedItems = (allExpensesCache || []).filter(exp => exp.id && selectedTxIds.has(exp.id));
        const totalAmt = selectedItems.reduce((sum, item) => sum + Math.abs(parseFloat(item.amount) || 0), 0);
        const count = selectedItems.length;

        if (summaryElem) {
            summaryElem.innerHTML = count > 0
                ? `<span class="text-mint font-bold"><i class="fa-solid fa-circle-check mr-1"></i>เลือกแล้ว ${count} รายการ</span>
                   <span class="text-white font-extrabold tabular-numbers text-sm">฿${totalAmt.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>`
                : `<span class="text-slate-400">กรุณาเลือกรายการที่ต้องการนำมากระทบยอด</span>
                   <span class="text-slate-500 font-extrabold tabular-numbers">฿0.00</span>`;
        }
        confirmBtn.disabled = count === 0;
    };

    const renderCandidateList = () => {
        const allMonthly = getMonthlyCandidates();
        const query = (searchInput?.value || '').trim().toLowerCase();
        const fcCard = (currentFcContext?.card || '').trim().toLowerCase();

        const filtered = allMonthly.filter(exp => {
            if (activeFilter === 'fixed_cost') {
                const cat = (exp.category || '').trim().toLowerCase();
                if (cat !== 'fixed cost') return false;
            }
            if (query) {
                const hay = `${exp.date || ''} ${exp.card || ''} ${exp.category || ''} ${exp.note || ''} ${exp.amount || ''}`.toLowerCase();
                if (!hay.includes(query)) return false;
            }
            return true;
        });

        if (filtered.length === 0) {
            listElem.innerHTML = `
                <div class="flex flex-col items-center justify-center py-8 text-center text-slate-400">
                    <i class="fa-regular fa-folder-open text-2xl mb-2 opacity-40"></i>
                    <p class="text-xs font-bold text-slate-300 mb-1">ไม่พบรายการ${activeFilter === 'fixed_cost' ? 'ในหมวด Fixed Cost ' : ''}ของเดือนนี้</p>
                    ${activeFilter === 'fixed_cost'
                        ? `<button type="button" id="switchToAllReconcileBtn" class="mt-2 px-3 py-1.5 rounded-xl bg-surface-2 hover:bg-surface-3 text-mint text-[11px] font-bold border border-mint/30 cursor-pointer transition">ดูทุกรายการในเดือนนี้ (${allMonthly.length})</button>`
                        : `<span class="text-[11px] text-slate-500">หากยังไม่ได้บันทึกยอด สามารถใช้ปุ่ม "ชำระเงิน" เพื่อสร้างรายการใหม่ได้</span>`}
                </div>
            `;
            const switchBtn = document.getElementById('switchToAllReconcileBtn');
            if (switchBtn) {
                switchBtn.addEventListener('click', () => {
                    setFilterTabUI('all');
                    renderCandidateList();
                });
            }
            updateSelectionSummary();
            return;
        }

        listElem.innerHTML = filtered.map(exp => {
            const isChecked = selectedTxIds.has(exp.id);
            const amt = Math.abs(parseFloat(exp.amount) || 0);
            const isFcCat = (exp.category || '').trim().toLowerCase() === 'fixed cost';
            const isCardMatch = fcCard && (exp.card || '').trim().toLowerCase() === fcCard;
            const alreadyLinked = Boolean(exp.fixedCostId || (exp.note && exp.note.includes('[Fixed Cost:')));

            return `
                <label class="reconcile-tx-row flex items-start gap-3 p-3 rounded-2xl border transition cursor-pointer select-none ${
                    isChecked
                        ? 'bg-mint/10 border-mint/60 shadow-[0_0_10px_rgba(52,211,153,0.12)]'
                        : 'bg-surface-0/70 border-slate-border/60 hover:border-slate-500/70'
                }">
                    <input type="checkbox" class="reconcile-tx-checkbox mt-1 w-4 h-4 accent-emerald-400 rounded cursor-pointer flex-shrink-0"
                        value="${escapeHtml(exp.id)}" ${isChecked ? 'checked' : ''}>
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center justify-between gap-2">
                            <span class="text-xs font-extrabold text-white truncate">${escapeHtml(exp.note || exp.category || 'ไม่ระบุรายละเอียด')}</span>
                            <span class="text-xs font-extrabold text-mint tabular-numbers flex-shrink-0">฿${amt.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                        </div>
                        <div class="flex items-center flex-wrap gap-1.5 mt-1 text-[10px] text-slate-400">
                            <span><i class="fa-regular fa-calendar mr-0.5 text-slate-500"></i> ${escapeHtml(exp.date || '-')}</span>
                            <span>•</span>
                            <span class="${isCardMatch ? 'text-mint font-bold' : 'text-slate-300'}"><i class="fa-regular fa-credit-card mr-0.5"></i> ${escapeHtml(exp.card || '-')}</span>
                            <span class="px-1.5 py-0.2 rounded ${isFcCat ? 'bg-mint/15 text-mint border border-mint/30 font-bold' : 'bg-surface-2 text-slate-300 border border-slate-border/50'}">${escapeHtml(exp.category || '-')}</span>
                            ${alreadyLinked ? `<span class="px-1.5 py-0.2 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 font-bold">ผูกไว้แล้ว</span>` : ''}
                        </div>
                    </div>
                </label>
            `;
        }).join('');

        listElem.querySelectorAll('.reconcile-tx-checkbox').forEach(cb => {
            cb.addEventListener('change', () => {
                const txId = cb.value;
                if (cb.checked) {
                    selectedTxIds.add(txId);
                } else {
                    selectedTxIds.delete(txId);
                }
                renderCandidateList();
            });
        });

        updateSelectionSummary();
    };

    closeBtn.addEventListener('click', () => toggleModal(false));
    modal.addEventListener('click', (e) => {
        if (e.target === modal) toggleModal(false);
    });

    filterFcBtn?.addEventListener('click', () => {
        setFilterTabUI('fixed_cost');
        renderCandidateList();
    });
    filterAllBtn?.addEventListener('click', () => {
        setFilterTabUI('all');
        renderCandidateList();
    });
    searchInput?.addEventListener('input', () => {
        renderCandidateList();
    });

    window.openReconcileFixedCostModal = (id, name, card, dueDay, targetAmount, remainingAmount) => {
        currentFcContext = { id, name, card, dueDay, targetAmount, remainingAmount };
        selectedTxIds = new Set();

        const idElem = document.getElementById('reconcileFcItemId');
        const nameElem = document.getElementById('reconcileFcItemName');
        if (idElem) idElem.value = id || '';
        if (nameElem) nameElem.value = name || '';
        if (searchInput) searchInput.value = '';

        const today = new Date();
        const monthLabel = `${thaiMonths[today.getMonth()]} ${today.getFullYear() + 543}`;

        if (titleElem) titleElem.textContent = `กระทบยอด: ${name}`;
        if (infoBox) {
            infoBox.innerHTML = `
                <div class="flex items-center justify-between">
                    <span class="text-slate-400">รอบเดือนที่กระทบยอด:</span>
                    <span class="text-mint font-bold">${monthLabel}</span>
                </div>
                <div class="flex items-center justify-between">
                    <span class="text-slate-400">บัตรที่ผูก / ครบกำหนด:</span>
                    <span class="text-white font-bold">${escapeHtml(card || '-')} • ทุกวันที่ ${dueDay}</span>
                </div>
                ${targetAmount > 0 ? `
                    <div class="flex items-center justify-between pt-1 border-t border-surface-3/50 text-[11px]">
                        <span class="text-slate-400">ยอดคงเหลือที่ต้องผ่อน:</span>
                        <span class="text-coral font-bold tabular-numbers">฿${parseFloat(remainingAmount).toLocaleString('th-TH', { minimumFractionDigits: 2 })}</span>
                    </div>
                ` : ''}
            `;
        }

        // Auto-select 'fixed_cost' tab if there are Fixed Cost category items this month, else 'all'
        const monthly = getMonthlyCandidates();
        const hasFcCat = monthly.some(exp => (exp.category || '').trim().toLowerCase() === 'fixed cost');
        setFilterTabUI(hasFcCat ? 'fixed_cost' : 'all');
        renderCandidateList();

        // Hide notification dropdown when opening modal
        document.getElementById('notificationDropdown')?.classList.add('hidden');
        toggleModal(true);
    };

    confirmBtn.addEventListener('click', async () => {
        const itemId = document.getElementById('reconcileFcItemId')?.value || '';
        const itemName = document.getElementById('reconcileFcItemName')?.value || '';
        const idsToLink = Array.from(selectedTxIds);

        if (idsToLink.length === 0) {
            showToast('กรุณาเลือกรายการอย่างน้อย 1 รายการ', 'error');
            return;
        }

        const tag = `[Fixed Cost: ${itemName}]`;
        confirmBtn.disabled = true;
        confirmBtn.innerHTML = '<i class="fa-solid fa-circle-notch fa-spin"></i> กำลังกระทบยอด...';

        try {
            for (const txId of idsToLink) {
                const existing = (allExpensesCache || []).find(exp => exp.id === txId);
                if (!existing) continue;
                const oldNote = (existing.note || '').trim();
                const finalNote = oldNote.includes(tag)
                    ? oldNote
                    : (oldNote ? `${oldNote} ${tag}` : tag);

                await updateTransaction(txId, {
                    fixedCostId: itemId,
                    note: finalNote
                });
            }

            showToast(`กระทบยอด "${itemName}" สำเร็จ (${idsToLink.length} รายการ)!`);
            toggleModal(false);
            await reloadTransactionsAndRefresh();
        } catch (err) {
            console.error('Error reconciling fixed cost:', err);
            showToast(err?.message || 'เกิดข้อผิดพลาดในการกระทบยอด', 'error');
        } finally {
            confirmBtn.disabled = false;
            confirmBtn.innerHTML = '<i class="fa-solid fa-check-double"></i> <span>ยืนยันกระทบยอด (จ่ายแล้ว)</span>';
        }
    });
}




/**
 * Initialize Bulk Statement AI Scanner Modal
 */
function initBulkImportModal() {
    const modal = document.getElementById('bulkImportModal');
    const openBtn = document.getElementById('openBulkImportBtn');
    const openFromModalBtn = document.getElementById('openBulkImportFromModal');
    const closeBtn = document.getElementById('closeBulkModal');
    const cancelBtn = document.getElementById('bulkCancelBtn');
    const dropZone = document.getElementById('bulkDropZone');
    const fileInput = document.getElementById('bulkFileInput');
    const previewContainer = document.getElementById('bulkImagePreviewContainer');
    const thumbnailsScroll = document.getElementById('bulkThumbnailsScroll');
    const imageCountLabel = document.getElementById('bulkImageCountLabel');
    const changeImageBtn = document.getElementById('bulkChangeImageBtn');
    const scanProgress = document.getElementById('bulkScanProgress');
    const scanStatusText = document.getElementById('bulkScanStatusText');
    const reviewSection = document.getElementById('bulkReviewSection');
    const tableBody = document.getElementById('bulkTableBody');
    const mobileCardList = document.getElementById('bulkMobileCardList');
    const selectAllCheckbox = document.getElementById('bulkSelectAll');
    const selectedCountSpan = document.getElementById('bulkSelectedCount');
    const totalCountSpan = document.getElementById('bulkTotalCount');
    const selectedTotalSpan = document.getElementById('bulkSelectedTotal');
    const addManualRowBtn = document.getElementById('bulkAddManualRowBtn');
    const clearAllBtn = document.getElementById('bulkClearAllBtn');
    const saveSubmitBtn = document.getElementById('bulkSaveSubmitBtn');
    const saveSubmitBtnText = document.getElementById('bulkSaveSubmitBtnText');
    const savingProgress = document.getElementById('bulkSavingProgress');
    const savingText = document.getElementById('bulkSavingText');
    const defaultCardSelect = document.getElementById('bulkDefaultCard');
    const defaultYearSelect = document.getElementById('bulkDefaultYear');
    const setupSection = document.getElementById('bulkSetupSection');
    const toggleSetupBtn = document.getElementById('bulkToggleSetupBtn');
    const apiKeyInput = document.getElementById('geminiApiKeyInput');
    const toggleApiKeyBtn = document.getElementById('toggleApiKeyVisibility');
    const apiKeyEyeIcon = document.getElementById('geminiApiKeyEyeIcon');

    if (!modal) return;

    // Load saved API Key
    if (apiKeyInput) {
        apiKeyInput.value = getStoredGeminiKey();
        apiKeyInput.addEventListener('input', (e) => {
            setStoredGeminiKey(e.target.value);
        });
    }

    // Toggle API Key visibility
    if (toggleApiKeyBtn && apiKeyInput) {
        toggleApiKeyBtn.addEventListener('click', () => {
            if (apiKeyInput.type === 'password') {
                apiKeyInput.type = 'text';
                apiKeyEyeIcon?.classList.replace('fa-eye', 'fa-eye-slash');
            } else {
                apiKeyInput.type = 'password';
                apiKeyEyeIcon?.classList.replace('fa-eye-slash', 'fa-eye');
            }
        });
    }

    // Toggle Setup Section
    toggleSetupBtn?.addEventListener('click', () => {
        if (!setupSection) return;
        const isHidden = setupSection.classList.contains('hidden');
        if (isHidden) {
            setupSection.classList.remove('hidden');
            toggleSetupBtn.textContent = 'ซ่อนการตั้งค่า';
        } else {
            setupSection.classList.add('hidden');
            toggleSetupBtn.textContent = 'แสดงการตั้งค่า';
        }
    });

    // Populate Year selector (current B.E. year +/- 1)
    const currentYearBE = new Date().getFullYear() + 543;
    if (defaultYearSelect) {
        defaultYearSelect.innerHTML = `
            <option value="${currentYearBE}">${currentYearBE}</option>
            <option value="${currentYearBE - 1}">${currentYearBE - 1}</option>
            <option value="${currentYearBE + 1}">${currentYearBE + 1}</option>
        `;
    }

    const updateDefaultCardsDropdown = () => {
        if (!defaultCardSelect) return;
        const currentVal = defaultCardSelect.value;
        defaultCardSelect.innerHTML = '<option value="">(ไม่ระบุบัตรเริ่มต้น)</option>';
        cachedCards.forEach(c => {
            const opt = document.createElement('option');
            opt.value = c.name;
            opt.textContent = c.name;
            defaultCardSelect.appendChild(opt);
        });
        if (currentVal && cachedCards.some(c => c.name === currentVal)) {
            defaultCardSelect.value = currentVal;
        } else if (cachedCards.length > 0) {
            defaultCardSelect.value = cachedCards[0].name;
        }
    };

    const toggleModal = (show) => {
        if (show) {
            updateDefaultCardsDropdown();
            if (apiKeyInput) apiKeyInput.value = getStoredGeminiKey();
            modal.classList.remove('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.remove('translate-y-8');
        } else {
            modal.classList.add('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.add('translate-y-8');
        }
    };

    openBtn?.addEventListener('click', () => toggleModal(true));
    openFromModalBtn?.addEventListener('click', () => {
        const expenseModal = document.getElementById('expenseModal');
        expenseModal?.classList.add('opacity-0', 'pointer-events-none');
        toggleModal(true);
    });

    closeBtn?.addEventListener('click', () => toggleModal(false));
    cancelBtn?.addEventListener('click', () => toggleModal(false));
    modal.addEventListener('click', (e) => {
        if (e.target === modal) toggleModal(false);
    });

    changeImageBtn?.addEventListener('click', () => {
        fileInput?.click();
    });

    // Drag and Drop & File Selection
    let selectedFiles = [];

    const handleFiles = async (files) => {
        const imageFiles = Array.from(files).filter(f => f.type.startsWith('image/'));
        if (imageFiles.length === 0) {
            showToast('กรุณาเลือกไฟล์รูปภาพ (JPG, PNG) เท่านั้น', 'error');
            return;
        }

        selectedFiles = imageFiles;

        // Render thumbnails preview banner
        if (previewContainer && thumbnailsScroll) {
            thumbnailsScroll.innerHTML = '';
            previewContainer.classList.remove('hidden');
            if (imageCountLabel) {
                imageCountLabel.textContent = `รูปภาพ ${imageFiles.length} รูป`;
            }

            imageFiles.forEach(file => {
                const imgWrap = document.createElement('div');
                imgWrap.className = 'w-10 h-10 rounded-lg border border-slate-border overflow-hidden bg-surface-2 flex-shrink-0';
                const img = document.createElement('img');
                img.src = URL.createObjectURL(file);
                img.className = 'w-full h-full object-cover';
                imgWrap.appendChild(img);
                thumbnailsScroll.appendChild(imgWrap);
            });
        }

        // Start scanning automatically
        await startScan();
    };

    fileInput?.addEventListener('change', (e) => {
        if (e.target.files && e.target.files.length > 0) {
            handleFiles(e.target.files);
        }
    });

    dropZone?.addEventListener('dragover', (e) => {
        e.preventDefault();
        dropZone.classList.add('border-mint', 'bg-surface-0/90');
    });

    dropZone?.addEventListener('dragleave', (e) => {
        e.preventDefault();
        dropZone.classList.remove('border-mint', 'bg-surface-0/90');
    });

    dropZone?.addEventListener('drop', (e) => {
        e.preventDefault();
        dropZone.classList.remove('border-mint', 'bg-surface-0/90');
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
            handleFiles(e.dataTransfer.files);
        }
    });

    const startScan = async () => {
        const apiKey = apiKeyInput?.value?.trim();
        if (!apiKey) {
            showToast('กรุณาระบุ Gemini API Key ก่อนทำการสแกน', 'error');
            apiKeyInput?.focus();
            return;
        }

        const year = parseInt(defaultYearSelect?.value, 10) || (new Date().getFullYear() + 543);
        const defaultCard = defaultCardSelect?.value || (cachedCards[0]?.name || '');
        const categoriesList = cachedCategories.map(c => c.name);

        // Show progress
        if (scanProgress) scanProgress.classList.remove('hidden');
        if (scanStatusText) scanStatusText.textContent = `กำลังส่งภาพ (${selectedFiles.length} รูป) ให้ Gemini AI วิเคราะห์...`;
        if (reviewSection) reviewSection.classList.add('hidden');
        if (saveSubmitBtn) saveSubmitBtn.disabled = true;

        try {
            const results = await scanImagesWithGemini(selectedFiles, {
                apiKey,
                year,
                categories: categoriesList,
                defaultCard
            });

            if (!results || results.length === 0) {
                showToast('ไม่พบรายการธุรกรรมในภาพที่ส่งมา กรุณาตรวจสอบรูปภาพ', 'error');
                return;
            }

            bulkScannedItems = results;
            
            // Auto-collapse dropzone & setup section on mobile to maximize list view
            if (dropZone) dropZone.classList.add('hidden');
            if (setupSection) setupSection.classList.add('hidden');
            if (toggleSetupBtn) {
                toggleSetupBtn.classList.remove('hidden');
                toggleSetupBtn.textContent = 'แสดงการตั้งค่า';
            }

            renderBulkTable();
            showToast(`สแกนสำเร็จ พบ ${results.length} รายการ!`);
        } catch (err) {
            console.error('Scan error:', err);
            showToast(err.message || 'เกิดข้อผิดพลาดในการสแกนรูปภาพ', 'error');
        } finally {
            if (scanProgress) scanProgress.classList.add('hidden');
        }
    };

    const renderBulkTable = () => {
        if (!reviewSection) return;
        if (tableBody) tableBody.innerHTML = '';
        if (mobileCardList) mobileCardList.innerHTML = '';
        reviewSection.classList.remove('hidden');

        bulkScannedItems.forEach((item, index) => {
            // Category options HTML
            let catOptions = cachedCategories.map(c => 
                `<option value="${c.name}" ${c.name === item.category ? 'selected' : ''}>${c.name}</option>`
            ).join('');
            if (!cachedCategories.some(c => c.name === item.category) && item.category) {
                catOptions += `<option value="${item.category}" selected>${item.category}</option>`;
            }

            // Card options HTML
            let cardOptions = cachedCards.map(c => 
                `<option value="${c.name}" ${c.name === item.card ? 'selected' : ''}>${c.name}</option>`
            ).join('');
            if (!cachedCards.some(c => c.name === item.card) && item.card) {
                cardOptions += `<option value="${item.card}" selected>${item.card}</option>`;
            }

            // 1. DESKTOP ROW (Table)
            if (tableBody) {
                const tr = document.createElement('tr');
                tr.className = `hover:bg-surface-2/40 transition border-b border-surface-3/40 ${!item.selected ? 'opacity-40 bg-surface-1/30' : ''}`;
                tr.dataset.id = item.id;

                const badgeHtml = item.is_cashback 
                    ? '<span class="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold bg-mint/15 text-mint border border-mint/30 mr-1.5 whitespace-nowrap">Cashback</span>'
                    : (item.is_pending_hold 
                        ? '<span class="inline-block px-1.5 py-0.5 rounded text-[9px] font-bold bg-amber-500/15 text-amber-400 border border-amber-500/30 mr-1.5 whitespace-nowrap">รอบันทึก</span>' 
                        : '');

                tr.innerHTML = `
                    <td class="p-3 text-center">
                        <input type="checkbox" ${item.selected ? 'checked' : ''} class="bulk-item-check rounded bg-surface-3 border-slate-border text-mint focus:ring-mint focus:ring-offset-0 cursor-pointer">
                    </td>
                    <td class="p-2.5">
                        <input type="text" value="${item.date}" class="w-full bg-surface-2 border border-slate-border text-white text-xs rounded-xl px-2.5 py-1.5 focus:border-mint focus:ring-1 focus:ring-mint outline-none transition font-mono">
                    </td>
                    <td class="p-2.5">
                        <div class="flex items-center">
                            ${badgeHtml}
                            <input type="text" value="${item.note}" class="w-full bg-surface-2 border border-slate-border text-white text-xs rounded-xl px-2.5 py-1.5 focus:border-mint focus:ring-1 focus:ring-mint outline-none transition">
                        </div>
                    </td>
                    <td class="p-2.5">
                        <select class="w-full bg-surface-2 border border-slate-border text-white text-xs rounded-xl px-2 py-1.5 focus:border-mint focus:ring-1 focus:ring-mint outline-none transition cursor-pointer">
                            ${catOptions}
                        </select>
                    </td>
                    <td class="p-2.5">
                        <select class="w-full bg-surface-2 border border-slate-border text-white text-xs rounded-xl px-2 py-1.5 focus:border-mint focus:ring-1 focus:ring-mint outline-none transition cursor-pointer">
                            ${cardOptions}
                        </select>
                    </td>
                    <td class="p-2.5 text-right">
                        <input type="number" step="0.01" value="${item.amount}" class="w-full bg-surface-2 border border-slate-border text-white text-xs rounded-xl px-2.5 py-1.5 focus:border-mint focus:ring-1 focus:ring-mint outline-none transition text-right font-bold tabular-numbers ${item.amount < 0 ? 'text-coral' : 'text-mint'}">
                    </td>
                    <td class="p-2.5 text-center">
                        <button type="button" class="w-7 h-7 rounded-lg bg-surface-2 hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition flex items-center justify-center border border-slate-border/50 cursor-pointer">
                            <i class="fa-solid fa-trash text-[10px]"></i>
                        </button>
                    </td>
                `;

                // Wire desktop events
                const checkInput = tr.querySelector('.bulk-item-check');
                checkInput?.addEventListener('change', (e) => {
                    item.selected = e.target.checked;
                    tr.classList.toggle('opacity-40', !item.selected);
                    tr.classList.toggle('bg-surface-1/30', !item.selected);
                    // Sync mobile card
                    const mCard = mobileCardList?.querySelector(`div[data-id="${item.id}"]`);
                    if (mCard) {
                        mCard.classList.toggle('opacity-40', !item.selected);
                        mCard.classList.toggle('bg-surface-1/40', !item.selected);
                        const mCheck = mCard.querySelector('.bulk-mobile-check');
                        if (mCheck) mCheck.checked = item.selected;
                    }
                    updateSummary();
                });

                const tdInputs = tr.querySelectorAll('input, select');
                tdInputs[1]?.addEventListener('input', (e) => { item.date = e.target.value.trim(); });
                tdInputs[2]?.addEventListener('input', (e) => { item.note = e.target.value.trim(); });
                tdInputs[3]?.addEventListener('change', (e) => { item.category = e.target.value; });
                tdInputs[4]?.addEventListener('change', (e) => { item.card = e.target.value; });
                tdInputs[5]?.addEventListener('input', (e) => {
                    const val = parseFloat(e.target.value) || 0;
                    item.amount = val;
                    e.target.classList.toggle('text-coral', val < 0);
                    e.target.classList.toggle('text-mint', val >= 0);
                    updateSummary();
                });

                tr.querySelector('button')?.addEventListener('click', () => {
                    bulkScannedItems = bulkScannedItems.filter(i => i.id !== item.id);
                    renderBulkTable();
                });

                tableBody.appendChild(tr);
            }

            // 2. MOBILE CARD (< 640px)
            if (mobileCardList) {
                const card = document.createElement('div');
                card.className = `bg-surface-2/80 border border-slate-border rounded-2xl p-3 flex flex-col gap-2.5 transition ${!item.selected ? 'opacity-40 bg-surface-1/40' : ''}`;
                card.dataset.id = item.id;

                const badgeHtml = item.is_cashback 
                    ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-mint/15 text-mint border border-mint/30"><i class="fa-solid fa-arrow-down-left text-[8px]"></i> Cashback</span>'
                    : (item.is_pending_hold 
                        ? '<span class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[9px] font-extrabold bg-amber-500/15 text-amber-400 border border-amber-500/30"><i class="fa-solid fa-clock text-[8px]"></i> รายการรอบันทึก</span>' 
                        : '');

                card.innerHTML = `
                    <!-- Card Top: Checkbox, Note Input, Delete -->
                    <div class="flex items-start justify-between gap-2">
                        <div class="flex items-start gap-2.5 flex-1 min-w-0">
                            <input type="checkbox" ${item.selected ? 'checked' : ''} class="bulk-mobile-check mt-1 w-5 h-5 rounded-md bg-surface-3 border-slate-border text-mint focus:ring-mint focus:ring-offset-0 cursor-pointer flex-shrink-0">
                            <div class="flex flex-col flex-1 min-w-0">
                                <input type="text" value="${item.note}" class="bulk-mobile-note w-full bg-surface-1/80 border border-slate-border/80 text-white font-bold text-xs rounded-xl px-2.5 py-1.5 focus:border-mint focus:ring-1 focus:ring-mint outline-none transition placeholder-slate-500" placeholder="ชื่อร้านค้า / รายละเอียด">
                                ${badgeHtml ? `<div class="mt-1">${badgeHtml}</div>` : ''}
                            </div>
                        </div>
                        <button type="button" class="bulk-mobile-del w-8 h-8 rounded-xl bg-surface-3 hover:bg-red-500/20 text-slate-400 hover:text-red-400 transition flex items-center justify-center border border-slate-border/60 cursor-pointer flex-shrink-0 active:scale-95">
                            <i class="fa-solid fa-trash-can text-xs"></i>
                        </button>
                    </div>

                    <!-- Card Middle: Prominent Amount Box -->
                    <div class="flex items-center justify-between bg-surface-0/80 rounded-xl px-3 py-2 border border-slate-border/80">
                        <span class="text-[10px] font-bold text-slate-400 uppercase tracking-wider">ยอดเงิน</span>
                        <div class="flex items-center gap-1">
                            <span class="text-sm font-bold ${item.amount < 0 ? 'text-coral' : 'text-mint'}">฿</span>
                            <input type="number" step="0.01" value="${item.amount}" class="bulk-mobile-amount w-32 text-right bg-transparent text-sm sm:text-base font-extrabold tabular-numbers ${item.amount < 0 ? 'text-coral' : 'text-mint'} outline-none focus:ring-0 p-0">
                        </div>
                    </div>

                    <!-- Card Bottom: Date, Category, Card Dropdowns -->
                    <div class="grid grid-cols-3 gap-2 text-[10px]">
                        <div class="flex flex-col">
                            <span class="text-slate-400 font-semibold mb-1 flex items-center gap-1">
                                <i class="fa-regular fa-calendar text-[9px] text-mint"></i> วันที่
                            </span>
                            <input type="text" value="${item.date}" class="bulk-mobile-date w-full bg-surface-1/80 border border-slate-border/80 text-white text-[11px] font-mono rounded-xl px-2 py-1.5 text-center focus:border-mint focus:ring-1 focus:ring-mint outline-none transition">
                        </div>

                        <div class="flex flex-col">
                            <span class="text-slate-400 font-semibold mb-1 flex items-center gap-1">
                                <i class="fa-solid fa-tag text-[9px] text-mint"></i> หมวดหมู่
                            </span>
                            <div class="relative">
                                <select class="bulk-mobile-cat w-full bg-surface-1/80 border border-slate-border/80 text-white text-[11px] font-medium rounded-xl px-2 py-1.5 focus:border-mint focus:ring-1 focus:ring-mint outline-none transition appearance-none pr-5 cursor-pointer truncate">
                                    ${catOptions}
                                </select>
                                <i class="fa-solid fa-chevron-down absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none text-[8px]"></i>
                            </div>
                        </div>

                        <div class="flex flex-col">
                            <span class="text-slate-400 font-semibold mb-1 flex items-center gap-1">
                                <i class="fa-regular fa-credit-card text-[9px] text-mint"></i> บัตร
                            </span>
                            <div class="relative">
                                <select class="bulk-mobile-card w-full bg-surface-1/80 border border-slate-border/80 text-white text-[11px] font-medium rounded-xl px-2 py-1.5 focus:border-mint focus:ring-1 focus:ring-mint outline-none transition appearance-none pr-5 cursor-pointer truncate">
                                    ${cardOptions}
                                </select>
                                <i class="fa-solid fa-chevron-down absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 pointer-events-none text-[8px]"></i>
                            </div>
                        </div>
                    </div>
                `;

                // Wire mobile events
                const mCheck = card.querySelector('.bulk-mobile-check');
                mCheck?.addEventListener('change', (e) => {
                    item.selected = e.target.checked;
                    card.classList.toggle('opacity-40', !item.selected);
                    card.classList.toggle('bg-surface-1/40', !item.selected);
                    const dRow = tableBody?.querySelector(`tr[data-id="${item.id}"]`);
                    if (dRow) {
                        dRow.classList.toggle('opacity-40', !item.selected);
                        dRow.classList.toggle('bg-surface-1/30', !item.selected);
                        const dCheck = dRow.querySelector('.bulk-item-check');
                        if (dCheck) dCheck.checked = item.selected;
                    }
                    updateSummary();
                });

                card.querySelector('.bulk-mobile-note')?.addEventListener('input', (e) => {
                    item.note = e.target.value.trim();
                });

                card.querySelector('.bulk-mobile-del')?.addEventListener('click', () => {
                    bulkScannedItems = bulkScannedItems.filter(i => i.id !== item.id);
                    renderBulkTable();
                });

                const mAmt = card.querySelector('.bulk-mobile-amount');
                mAmt?.addEventListener('input', (e) => {
                    const val = parseFloat(e.target.value) || 0;
                    item.amount = val;
                    mAmt.classList.toggle('text-coral', val < 0);
                    mAmt.classList.toggle('text-mint', val >= 0);
                    updateSummary();
                });

                card.querySelector('.bulk-mobile-date')?.addEventListener('input', (e) => {
                    item.date = e.target.value.trim();
                });

                card.querySelector('.bulk-mobile-cat')?.addEventListener('change', (e) => {
                    item.category = e.target.value;
                });

                card.querySelector('.bulk-mobile-card')?.addEventListener('change', (e) => {
                    item.card = e.target.value;
                });

                mobileCardList.appendChild(card);
            }
        });

        updateSummary();
    };

    const updateSummary = () => {
        const total = bulkScannedItems.length;
        const selectedItems = bulkScannedItems.filter(i => i.selected);
        const selectedCount = selectedItems.length;
        const selectedSum = selectedItems.reduce((acc, i) => acc + (parseFloat(i.amount) || 0), 0);

        if (totalCountSpan) totalCountSpan.textContent = total;
        if (selectedCountSpan) selectedCountSpan.textContent = selectedCount;
        if (selectedTotalSpan) {
            selectedTotalSpan.textContent = `฿${selectedSum.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
            selectedTotalSpan.classList.toggle('text-coral', selectedSum < 0);
            selectedTotalSpan.classList.toggle('text-mint', selectedSum >= 0);
        }

        if (selectAllCheckbox) {
            selectAllCheckbox.checked = total > 0 && selectedCount === total;
            selectAllCheckbox.indeterminate = selectedCount > 0 && selectedCount < total;
        }

        if (saveSubmitBtn) {
            saveSubmitBtn.disabled = selectedCount === 0;
        }
        if (saveSubmitBtnText) {
            saveSubmitBtnText.textContent = `บันทึก ${selectedCount} รายการ`;
        }
    };

    // Select All Checkbox
    selectAllCheckbox?.addEventListener('change', (e) => {
        const checked = e.target.checked;
        bulkScannedItems.forEach(item => {
            item.selected = checked;
        });
        document.querySelectorAll('.bulk-item-check, .bulk-mobile-check').forEach(input => {
            input.checked = checked;
            input.closest('tr')?.classList.toggle('opacity-40', !checked);
            input.closest('tr')?.classList.toggle('bg-surface-1/30', !checked);
            input.closest('.bulk-mobile-card, [data-id]')?.classList.toggle('opacity-40', !checked);
            input.closest('.bulk-mobile-card, [data-id]')?.classList.toggle('bg-surface-1/40', !checked);
        });
        updateSummary();
    });

    // Add Manual Row
    addManualRowBtn?.addEventListener('click', () => {
        const year = parseInt(defaultYearSelect?.value, 10) || (new Date().getFullYear() + 543);
        const defaultCard = defaultCardSelect?.value || (cachedCards[0]?.name || '');
        const newRow = {
            id: `manual_${Date.now()}_${Math.random()}`,
            selected: true,
            date: dayjs().format(`DD/MM/${year}`),
            note: '',
            amount: 0,
            category: cachedCategories[0]?.name || 'ทั่วไป',
            card: defaultCard,
            is_cashback: false,
            is_pending_hold: false
        };
        bulkScannedItems.push(newRow);
        renderBulkTable();
    });

    // Clear All
    clearAllBtn?.addEventListener('click', () => {
        bulkScannedItems = [];
        renderBulkTable();
        if (previewContainer) {
            previewContainer.classList.add('hidden');
        }
        if (dropZone) {
            dropZone.classList.remove('hidden');
        }
        if (setupSection) {
            setupSection.classList.remove('hidden');
        }
        if (toggleSetupBtn) {
            toggleSetupBtn.classList.add('hidden');
        }
        selectedFiles = [];
        if (fileInput) fileInput.value = '';
    });

    // Save Selected Items (Single Firestore Batch Write)
    saveSubmitBtn?.addEventListener('click', async () => {
        const itemsToSave = bulkScannedItems.filter(i => i.selected);
        if (itemsToSave.length === 0) return;

        // Validation
        const dtos = [];
        for (let idx = 0; idx < itemsToSave.length; idx++) {
            const item = itemsToSave[idx];
            const parsedAmount = parseFloat(item.amount);
            if (item.amount === '' || item.amount === null || item.amount === undefined || isNaN(parsedAmount)) {
                showToast(`รายการที่ ${idx + 1} (${item.note || 'ไม่ระบุชื่อ'}) ยอดเงินไม่ถูกต้อง`, 'error');
                return;
            }
            if (!item.card) {
                showToast(`กรุณาระบุบัตรให้ครบทุกรายการที่เลือก`, 'error');
                return;
            }
            const dto = new TransactionDTO({
                date: item.date,
                amount: parsedAmount,
                card: item.card,
                category: item.category,
                note: item.note
            });
            const { valid, errors } = dto.validate();
            if (!valid) {
                showToast(`รายการที่ ${idx + 1}: ${errors[0]}`, 'error');
                return;
            }
            dtos.push(dto);
        }

        // Lock UI & show saving progress
        saveSubmitBtn.disabled = true;
        if (savingProgress) savingProgress.classList.remove('hidden');
        if (savingText) {
            savingText.textContent = `กำลังบันทึก ${dtos.length} รายการลง Firestore...`;
        }

        try {
            const created = await createTransactionsBatch(dtos);

            if (savingProgress) savingProgress.classList.add('hidden');
            showToast(`บันทึก ${created.length} รายการเรียบร้อยแล้ว!`);
            toggleModal(false);

            // Clear state
            bulkScannedItems = [];
            selectedFiles = [];
            if (fileInput) fileInput.value = '';
            if (previewContainer) previewContainer.classList.add('hidden');
            if (reviewSection) reviewSection.classList.add('hidden');
            if (dropZone) dropZone.classList.remove('hidden');
            if (setupSection) setupSection.classList.remove('hidden');
            if (toggleSetupBtn) toggleSetupBtn.classList.add('hidden');

            // Refresh Dashboard
            await reloadTransactionsAndRefresh();
        } catch (err) {
            console.error('Failed to batch save bulk items:', err);
            if (savingProgress) savingProgress.classList.add('hidden');
            showToast(err?.message || 'เกิดข้อผิดพลาดในการบันทึกข้อมูล กรุณาลองใหม่อีกครั้ง', 'error');
            saveSubmitBtn.disabled = false;
        }
    });
}

function initReportModal() {
    const openBtn = document.getElementById('openReportModalBtn');
    const modal = document.getElementById('reportModal');
    const closeBtn = document.getElementById('closeReportModal');
    const cancelBtn = document.getElementById('cancelReportModalBtn');
    const submitBtn = document.getElementById('generateReportSubmitBtn');
    const startDateInput = document.getElementById('reportStartDate');
    const endDateInput = document.getElementById('reportEndDate');
    const dateErrorEl = document.getElementById('reportDateError');
    const categorySelect = document.getElementById('reportCategoryFilter');
    const cardSelect = document.getElementById('reportCardFilter');
    const previewCountEl = document.getElementById('reportPreviewCount');
    const previewNetEl = document.getElementById('reportPreviewNet');
    const previewPositiveEl = document.getElementById('reportPreviewPositive');
    const previewNegativeEl = document.getElementById('reportPreviewNegative');

    if (!modal || !openBtn) return;

    const presetBtns = Array.from(modal.querySelectorAll('[data-report-preset]'));
    const PRESET_DEFAULT_CLASS = 'report-preset-btn py-2 px-2.5 rounded-xl bg-surface-2 hover:bg-surface-3 text-slate-300 hover:text-white text-xs font-bold border border-slate-border transition cursor-pointer active:scale-[0.98]';
    const PRESET_ACTIVE_CLASS = 'report-preset-btn py-2 px-2.5 rounded-xl bg-mint/15 text-mint text-xs font-extrabold border border-mint/50 shadow-glow-mint/15 transition cursor-pointer active:scale-[0.98]';

    const setActivePreset = (activeKey = '') => {
        presetBtns.forEach(btn => {
            btn.className = btn.dataset.reportPreset === activeKey ? PRESET_ACTIVE_CLASS : PRESET_DEFAULT_CLASS;
        });
    };

    const formatBaht = (num, { showPlus = false } = {}) => {
        const val = Number(num) || 0;
        const absFormatted = Math.abs(val).toLocaleString('th-TH', {
            minimumFractionDigits: 2,
            maximumFractionDigits: 2
        });
        if (val < 0) return `-฿${absFormatted}`;
        if (val > 0 && showPlus) return `+฿${absFormatted}`;
        return `฿${absFormatted}`;
    };

    const setModalVisibility = (show) => {
        if (show) {
            modal.classList.remove('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.remove('translate-y-8');
        } else {
            modal.classList.add('opacity-0', 'pointer-events-none');
            modal.firstElementChild?.classList.add('translate-y-8');
        }
    };

    const populateReportFilters = () => {
        const catSet = new Set();
        (cachedCategories || []).forEach(c => { if (c?.name) catSet.add(c.name); });
        (allExpensesCache || []).forEach(e => { if (e?.category) catSet.add(e.category); });
        const categories = Array.from(catSet).sort();

        const cardSet = new Set();
        (cachedCards || []).forEach(c => { if (c?.name) cardSet.add(c.name); });
        (allExpensesCache || []).forEach(e => { if (e?.card) cardSet.add(e.card); });
        const cards = Array.from(cardSet).sort();

        if (categorySelect) {
            categorySelect.innerHTML = '<option value="" class="bg-surface-1">ทุกหมวดหมู่</option>' +
                categories.map(c => `<option value="${escapeHtml(c)}" class="bg-surface-1">${escapeHtml(c)}</option>`).join('');
        }

        if (cardSelect) {
            cardSelect.innerHTML = '<option value="" class="bg-surface-1">ทุกบัตร</option>' +
                cards.map(c => `<option value="${escapeHtml(c)}" class="bg-surface-1">${escapeHtml(c)}</option>`).join('');
        }
    };

    const updateReportPreview = () => {
        const startDate = startDateInput?.value || '';
        const endDate = endDateInput?.value || '';
        const category = categorySelect?.value || '';
        const card = cardSelect?.value || '';

        const { valid, error } = validateDateRange(startDate, endDate, { requireBoth: true });
        if (!valid) {
            if (dateErrorEl) {
                dateErrorEl.innerHTML = `<i class="fa-solid fa-circle-exclamation text-coral"></i><span>${escapeHtml(error || 'ช่วงวันที่ไม่ถูกต้อง')}</span>`;
                dateErrorEl.classList.remove('hidden');
            }
            if (submitBtn) submitBtn.disabled = true;
            if (previewCountEl) previewCountEl.textContent = '0 รายการ';
            if (previewNetEl) previewNetEl.textContent = '฿0.00';
            if (previewPositiveEl) previewPositiveEl.textContent = '฿0.00';
            if (previewNegativeEl) previewNegativeEl.textContent = '฿0.00';
            return null;
        }

        if (dateErrorEl) {
            dateErrorEl.textContent = '';
            dateErrorEl.classList.add('hidden');
        }
        if (submitBtn) submitBtn.disabled = false;

        const reportData = buildReportData(allExpensesCache, {
            startDate,
            endDate,
            category,
            card
        });
        const { summary } = reportData;

        if (previewCountEl) {
            previewCountEl.textContent = `${summary.count.toLocaleString('th-TH')} รายการ`;
        }
        if (previewNetEl) {
            previewNetEl.textContent = formatBaht(summary.netTotal);
        }
        if (previewPositiveEl) {
            previewPositiveEl.textContent = summary.positiveTotal > 0
                ? formatBaht(summary.positiveTotal, { showPlus: true })
                : '฿0.00';
        }
        if (previewNegativeEl) {
            previewNegativeEl.textContent = summary.negativeTotal !== 0
                ? formatBaht(-Math.abs(summary.negativeTotal))
                : '฿0.00';
        }

        return reportData;
    };

    // Open Modal
    openBtn.addEventListener('click', () => {
        populateReportFilters();
        if (categorySelect) categorySelect.value = '';
        if (cardSelect) cardSelect.value = '';

        const hStart = document.getElementById('historyStartDate')?.value || '';
        const hEnd = document.getElementById('historyEndDate')?.value || '';
        if (hStart && hEnd && validateDateRange(hStart, hEnd, { requireBoth: true }).valid) {
            if (startDateInput) startDateInput.value = hStart;
            if (endDateInput) endDateInput.value = hEnd;
            setActivePreset('');
        } else {
            const preset = getDateRangePreset('selected_month', { selectedYear, selectedMonth });
            if (startDateInput) startDateInput.value = preset.startDate;
            if (endDateInput) endDateInput.value = preset.endDate;
            setActivePreset('selected_month');
        }

        updateReportPreview();
        setModalVisibility(true);
    });

    // Close handlers
    closeBtn?.addEventListener('click', () => setModalVisibility(false));
    cancelBtn?.addEventListener('click', () => setModalVisibility(false));
    modal.addEventListener('click', (e) => {
        if (e.target === modal) setModalVisibility(false);
    });
    document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && !modal.classList.contains('pointer-events-none')) {
            setModalVisibility(false);
        }
    });

    // Preset buttons
    presetBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            const presetKey = btn.dataset.reportPreset;
            const range = getDateRangePreset(presetKey, { selectedYear, selectedMonth });
            if (startDateInput) startDateInput.value = range.startDate;
            if (endDateInput) endDateInput.value = range.endDate;
            setActivePreset(presetKey);
            updateReportPreview();
        });
    });

    // Input change listeners
    startDateInput?.addEventListener('change', () => {
        setActivePreset('');
        updateReportPreview();
    });
    endDateInput?.addEventListener('change', () => {
        setActivePreset('');
        updateReportPreview();
    });
    categorySelect?.addEventListener('change', updateReportPreview);
    cardSelect?.addEventListener('change', updateReportPreview);

    // Generate Report Submit
    submitBtn?.addEventListener('click', () => {
        const reportData = updateReportPreview();
        if (!reportData) {
            showToast('กรุณาระบุช่วงวันที่ให้ถูกต้อง', 'error');
            return;
        }

        if (reportData.summary.count === 0) {
            showToast('ไม่พบรายการในช่วงวันที่และตัวกรองที่เลือก', 'error');
            return;
        }

        const format = modal.querySelector('input[name="reportFormat"]:checked')?.value || 'print';

        try {
            if (format === 'excel') {
                downloadReportExcel(reportData);
                showToast('ดาวน์โหลดไฟล์ Excel (.xlsx) เรียบร้อยแล้ว!');
            } else if (format === 'csv') {
                downloadReportCsv(reportData);
                showToast('ดาวน์โหลดไฟล์ CSV เรียบร้อยแล้ว!');
            } else {
                openPrintableReport(reportData);
                showToast('เปิดหน้ารายงานพร้อมพิมพ์เรียบร้อยแล้ว!');
            }
            setModalVisibility(false);
        } catch (err) {
            console.error('Error generating report:', err);
            showToast(err?.message || 'ไม่สามารถออกรายงานได้ กรุณาลองใหม่อีกครั้ง', 'error');
        }
    });
}
