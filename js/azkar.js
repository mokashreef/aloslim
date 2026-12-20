let currentAzkarCategory = 'morning';
let azkarCounters = {};
let azkarHideCompleted = false;
let azkarSearchQuery = '';
let azkarInitialized = false;

function initAzkar() {
  loadAzkarCounters();
  if (!azkarInitialized) {
    azkarInitialized = true;
    autoSelectAzkarCategory();
  }
  renderAzkarCategoryTabs();
  renderAzkarCategory(currentAzkarCategory);
}

function autoSelectAzkarCategory() {
  const hour = new Date().getHours();
  if (hour >= 3 && hour < 12) {
    currentAzkarCategory = 'morning';
  } else if (hour >= 15 && hour < 20) {
    currentAzkarCategory = 'evening';
  } else if (hour >= 20 || hour < 3) {
    currentAzkarCategory = 'sleep';
  } else {
    currentAzkarCategory = 'afterPrayer';
  }
}

function renderAzkarCategoryTabs() {
  const container = document.getElementById('azkar-categories-container');
  if (!container || typeof AZKAR_CATEGORIES === 'undefined') return;
  ensureAzkarDayCurrent();

  container.innerHTML = '';
  AZKAR_CATEGORIES.forEach(cat => {
    const btn = document.createElement('button');
    btn.className = `azkar-cat-tab ${cat.id === currentAzkarCategory ? 'active' : ''}`;
    btn.dataset.category = cat.id;
    btn.onclick = () => switchAzkarCategory(cat.id);

    const list = HISN_AZKAR[cat.id] || [];
    const doneCount = list.filter(d => (azkarCounters[`${cat.id}_${d.id}`] || 0) >= d.count).length;
    const allDone = list.length > 0 && doneCount === list.length;

    btn.innerHTML = `
      <span class="cat-icon">${getIcon(cat.icon, '', 16)}</span>
      <span class="cat-name">${cat.name}</span>
      <span class="cat-badge ${allDone ? 'all-done' : ''}">${doneCount}/${list.length}</span>
    `;

    container.appendChild(btn);
  });
}

function switchAzkarCategory(categoryId) {
  currentAzkarCategory = categoryId;
  document.querySelectorAll('.azkar-cat-tab').forEach(tab => {
    tab.classList.toggle('active', tab.dataset.category === categoryId);
  });
  renderAzkarCategory(categoryId);
}

function toggleAzkarHideCompleted() {
  azkarHideCompleted = !azkarHideCompleted;
  const btn = document.getElementById('azkar-hide-done-btn');
  if (btn) {
    btn.classList.toggle('active', azkarHideCompleted);
    btn.innerHTML = `${getIcon(azkarHideCompleted ? 'eyeOff' : 'eye', '', 14)}<span>${azkarHideCompleted ? 'إظهار المكتمل' : 'إخفاء المكتمل'}</span>`;
  }
  renderAzkarCategory(currentAzkarCategory);
}

function filterAzkarList(query) {
  azkarSearchQuery = query.trim();
  renderAzkarCategory(currentAzkarCategory);
}

function loadAzkarCounters() {
  const today = new Date().toDateString();
  const saved = loadData('azkarCountersToday', {});

  if (saved.date !== today) {
    azkarCounters = { date: today };
  } else {
    azkarCounters = saved;
  }
}

function saveAzkarCounters() {
  saveData('azkarCountersToday', azkarCounters);
}

function ensureAzkarDayCurrent() {
  const today = new Date().toDateString();
  if (azkarCounters.date !== today) {
    azkarCounters = { date: today };
    saveAzkarCounters();
    return true;
  }
  return false;
}

function updateAzkarProgressSummary() {
  const azkarList = HISN_AZKAR[currentAzkarCategory] || [];
  const total = azkarList.length;
  const completed = azkarList.filter(d => (azkarCounters[`${currentAzkarCategory}_${d.id}`] || 0) >= d.count).length;
  const pct = total > 0 ? Math.round((completed / total) * 100) : 0;

  const textEl = document.getElementById('azkar-progress-text');
  const pctEl = document.getElementById('azkar-progress-pct');
  const fillEl = document.getElementById('azkar-progress-fill');

  if (textEl) textEl.textContent = `أتممت ${completed} من ${total} ذكراً`;
  if (pctEl) pctEl.textContent = `${pct}%`;
  if (fillEl) fillEl.style.width = `${pct}%`;

  const activeTab = document.querySelector(`.azkar-cat-tab[data-category="${currentAzkarCategory}"] .cat-badge`);
  if (activeTab) {
    activeTab.textContent = `${completed}/${total}`;
    activeTab.classList.toggle('all-done', total > 0 && completed === total);
  }
}

function renderAzkarCategory(categoryId) {
  const container = document.getElementById('azkar-cards-container');
  if (!container || typeof HISN_AZKAR === 'undefined') return;
  if (ensureAzkarDayCurrent()) {
    renderAzkarCategoryTabs();
  }

  container.innerHTML = '';
  const allList = HISN_AZKAR[categoryId] || [];
  updateAzkarProgressSummary();

  const filteredList = allList.filter(dhikr => {
    const key = `${categoryId}_${dhikr.id}`;
    const count = azkarCounters[key] || 0;
    const isCompleted = count >= dhikr.count;

    if (azkarHideCompleted && isCompleted) return false;
    if (azkarSearchQuery) {
      const q = azkarSearchQuery.toLowerCase();
      return (
        dhikr.text.toLowerCase().includes(q) ||
        (dhikr.ref && dhikr.ref.toLowerCase().includes(q)) ||
        (dhikr.benefit && dhikr.benefit.toLowerCase().includes(q))
      );
    }
    return true;
  });

  if (filteredList.length === 0) {
    const msg = allList.length > 0 && azkarHideCompleted && !azkarSearchQuery
      ? 'ما شاء الله! أتممت جميع أذكار هذا القسم اليوم.'
      : 'لا توجد أذكار مطابقة لبحثك في هذا القسم.';
    container.innerHTML = `<div class="empty-state"><p>${msg}</p></div>`;
    return;
  }

  const radius = 24;
  const circumference = 2 * Math.PI * radius;

  filteredList.forEach((dhikr) => {
    const key = `${categoryId}_${dhikr.id}`;
    const count = azkarCounters[key] || 0;
    const isCompleted = count >= dhikr.count;
    const progress = Math.min(count / dhikr.count, 1);
    const strokeOffset = circumference * (1 - progress);

    const card = document.createElement('div');
    card.className = `azkar-card ${isCompleted ? 'completed' : ''}`;
    card.id = `azkar-card-${dhikr.id}`;
    card.onclick = (e) => {
      if (e.target.closest('.azkar-actions-mini') || e.target.closest('.azkar-tap-counter')) return;
      incrementAzkar(key, dhikr.count, dhikr.id);
    };

    card.innerHTML = `
      <div class="azkar-card-top">
        <span class="azkar-ref-badge">${dhikr.ref}</span>
        <div class="azkar-actions-mini">
          <button class="mini-icon-btn" onclick="resetSingleDhikr('${key}', ${dhikr.count}, '${dhikr.id}')" title="تصفير الذكر">
            ${getIcon('refresh', '', 14)}
          </button>
          <button class="mini-icon-btn" onclick="copyDhikrText('${dhikr.id}')" title="نسخ الذكر">
            ${getIcon('copy', '', 14)}
          </button>
          <button class="mini-icon-btn" onclick="shareDhikrText('${dhikr.id}')" title="مشاركة">
            ${getIcon('share', '', 14)}
          </button>
        </div>
      </div>

      <div class="azkar-arabic-text" id="dhikr-text-${dhikr.id}">
        ${dhikr.text}
      </div>

      ${dhikr.benefit ? `
        <div class="azkar-benefit-box">
          <span class="benefit-tag">فضل الذكر:</span>
          <span class="benefit-text">${dhikr.benefit}</span>
        </div>
      ` : ''}

      <div class="azkar-card-bottom">
        <div class="counter-status-text" id="status-${dhikr.id}">
          ${isCompleted ? `
            <span class="completed-label">${getIcon('checkCircle', '', 16)} اكتمل التكرار</span>
          ` : `
            <span class="remaining-label">المتبقي: ${dhikr.count - count} من ${dhikr.count}</span>
          `}
        </div>

        <button class="azkar-tap-counter ${isCompleted ? 'done' : ''}" id="counter-btn-${dhikr.id}" onclick="incrementAzkar('${key}', ${dhikr.count}, '${dhikr.id}')" aria-label="تسبيح الذكر">
          <svg class="tap-svg-ring" viewBox="0 0 60 60">
            <circle class="ring-bg" cx="30" cy="30" r="${radius}"></circle>
            <circle class="ring-fg" id="ring-fg-${dhikr.id}" cx="30" cy="30" r="${radius}"
              style="stroke-dasharray: ${circumference}; stroke-dashoffset: ${strokeOffset};">
            </circle>
          </svg>
          <span class="tap-count-num" id="tap-num-${dhikr.id}">${count}</span>
        </button>
      </div>
    `;

    container.appendChild(card);
  });
}

function updateSingleDhikrDOM(key, targetCount, dhikrId) {
  const count = azkarCounters[key] || 0;
  const isCompleted = count >= targetCount;
  const radius = 24;
  const circumference = 2 * Math.PI * radius;
  const progress = Math.min(count / targetCount, 1);
  const strokeOffset = circumference * (1 - progress);

  const card = document.getElementById(`azkar-card-${dhikrId}`);
  const statusEl = document.getElementById(`status-${dhikrId}`);
  const btnEl = document.getElementById(`counter-btn-${dhikrId}`);
  const ringEl = document.getElementById(`ring-fg-${dhikrId}`);
  const numEl = document.getElementById(`tap-num-${dhikrId}`);

  if (card) card.classList.toggle('completed', isCompleted);
  if (btnEl) btnEl.classList.toggle('done', isCompleted);
  if (ringEl) ringEl.style.strokeDashoffset = strokeOffset;
  if (numEl) numEl.textContent = count;
  if (statusEl) {
    statusEl.innerHTML = isCompleted
      ? `<span class="completed-label">${getIcon('checkCircle', '', 16)} اكتمل التكرار</span>`
      : `<span class="remaining-label">المتبقي: ${targetCount - count} من ${targetCount}</span>`;
  }

  updateAzkarProgressSummary();
}

function incrementAzkar(key, targetCount, dhikrId) {
  if (ensureAzkarDayCurrent()) {
    renderAzkarCategoryTabs();
    renderAzkarCategory(currentAzkarCategory);
  }

  const current = azkarCounters[key] || 0;
  if (current >= targetCount) return;

  azkarCounters[key] = current + 1;
  saveAzkarCounters();

  const soundEnabled = localStorage.getItem('almuslim_sound_click') !== 'false';
  const vibrateEnabled = localStorage.getItem('almuslim_vibrate_global') !== 'false';

  if (soundEnabled && typeof playClickSound === 'function') {
    playClickSound();
  }

  if (azkarCounters[key] >= targetCount) {
    if (vibrateEnabled && navigator.vibrate) navigator.vibrate([80, 50, 100]);
    showToast('اكتمل هذا الذكر بحمد الله', 'checkCircle');
    if (azkarHideCompleted) {
      setTimeout(() => renderAzkarCategory(currentAzkarCategory), 350);
      return;
    }
  } else {
    if (vibrateEnabled && navigator.vibrate) navigator.vibrate(25);
  }

  updateSingleDhikrDOM(key, targetCount, dhikrId);
}

function resetSingleDhikr(key, targetCount, dhikrId) {
  const rolledOver = ensureAzkarDayCurrent();
  delete azkarCounters[key];
  saveAzkarCounters();
  if (rolledOver) {
    renderAzkarCategoryTabs();
    renderAzkarCategory(currentAzkarCategory);
  } else {
    updateSingleDhikrDOM(key, targetCount, dhikrId);
  }
}

function resetAzkarCategory() {
  const rolledOver = ensureAzkarDayCurrent();
  const azkarList = HISN_AZKAR[currentAzkarCategory] || [];
  azkarList.forEach(dhikr => {
    delete azkarCounters[`${currentAzkarCategory}_${dhikr.id}`];
  });
  saveAzkarCounters();
  if (rolledOver) {
    renderAzkarCategoryTabs();
  }
  renderAzkarCategory(currentAzkarCategory);
  showToast('تمت إعادة تعيين أذكار هذا القسم', 'refresh');
}

function copyDhikrText(dhikrId) {
  const azkarList = HISN_AZKAR[currentAzkarCategory] || [];
  const dhikr = azkarList.find(d => d.id === dhikrId);
  if (!dhikr) return;

  const content = `${dhikr.text}\n[${dhikr.ref}]`;
  navigator.clipboard.writeText(content).then(() => {
    showToast('تم نسخ الذكر', 'copy');
  }).catch(() => {});
}

function shareDhikrText(dhikrId) {
  const azkarList = HISN_AZKAR[currentAzkarCategory] || [];
  const dhikr = azkarList.find(d => d.id === dhikrId);
  if (!dhikr) return;

  const content = `${dhikr.text}\n[${dhikr.ref}]`;
  if (navigator.share) {
    navigator.share({ title: 'أذكار المسلم', text: content }).catch(() => {});
  } else {
    copyDhikrText(dhikrId);
  }
}
