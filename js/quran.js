let currentSurahNumber = 1;
let currentPageNumber = 1;
let quranViewMode = 'page'; // 'page' (604-page Mushaf) or 'surah' (full surah)
let currentSurahAyahs = [];
let quranAudio = new Audio();
let currentAyahIndex = 0;
let isAudioPlaying = false;
let isAudioRepeat = false;
let audioPlaybackRate = 1;
let quranFontSize = 24;
let quranPaperTheme = 'default';
let quranFilterType = 'all';
let currentIndexTab = 'surahs';
let tafsirAyahIndex = 0;
let quranInitialized = false;
let verseSearchTimer = null;
let quranLoadRequestSeq = 0;
let tafsirRequestSeq = 0;
let verseSearchRequestSeq = 0;
let verseSearchNavRequestSeq = 0;
let audioAutoAdvanceToken = 0;

function cancelAudioAutoAdvance() {
  audioAutoAdvanceToken++;
}

function initQuran() {
  loadQuranPreferences();
  renderSurahsList();
  renderJuzList();
  renderBookmarksListModal();
  renderRecitersDropdown();
  updateQuranBookmarkBanner();
  updateQuranDailyStatsUI();
  updateViewModeUI();

  if (!quranInitialized) {
    quranInitialized = true;
    quranViewMode = localStorage.getItem('almuslim_quran_view_mode') || 'page';
    updateViewModeUI();

    if (quranViewMode === 'page') {
      const lastPage = parseInt(localStorage.getItem('almuslim_lastPage')) || 1;
      loadPage(lastPage);
    } else {
      const lastSavedSurah = loadData('lastSurah', 1);
      loadSurah(lastSavedSurah);
    }
  }
}

function loadQuranPreferences() {
  const savedSize = localStorage.getItem('almuslim_quran_font_size');
  if (savedSize) {
    quranFontSize = parseInt(savedSize) || 24;
  }
  applyFontSize();

  const savedPaper = localStorage.getItem('almuslim_quran_paper') || 'default';
  setQuranPaperTheme(savedPaper, false);

  const savedSpeed = parseFloat(localStorage.getItem('almuslim_quran_speed')) || 1;
  audioPlaybackRate = savedSpeed;
  updateSpeedButtonUI();
}

function setQuranPaperTheme(theme, showNotice = true) {
  quranPaperTheme = theme;
  localStorage.setItem('almuslim_quran_paper', theme);

  const reader = document.getElementById('quran-reader-box');
  if (reader) {
    reader.classList.remove('paper-warm', 'paper-dark');
    if (theme === 'warm') reader.classList.add('paper-warm');
    if (theme === 'dark') reader.classList.add('paper-dark');
  }

  document.querySelectorAll('.paper-theme-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.paper === theme);
  });

  if (showNotice) {
    const names = { default: 'الافتراضي', warm: 'ورق المصحف الدافئ', dark: 'الليلي المريح' };
    showToast(`مظهر المصحف: ${names[theme] || theme}`, 'sun');
  }
}

function toggleQuranViewMode(mode) {
  if (mode === quranViewMode) return;
  quranViewMode = mode;
  localStorage.setItem('almuslim_quran_view_mode', mode);
  updateViewModeUI();

  if (mode === 'page') {
    const surahMeta = SURAHS_INDEX[currentSurahNumber - 1] || SURAHS_INDEX[0];
    const targetPage = currentSurahAyahs[currentAyahIndex]?.page || surahMeta.page || 1;
    loadPage(targetPage);
  } else {
    loadSurah(currentSurahNumber);
  }
}

function updateViewModeUI() {
  document.querySelectorAll('.quran-mode-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.mode === quranViewMode);
  });
  const navBar = document.getElementById('mushaf-page-nav');
  if (navBar) {
    navBar.style.display = quranViewMode === 'page' ? 'flex' : 'none';
  }
  const bottomNav = document.getElementById('mushaf-bottom-nav');
  if (bottomNav) {
    bottomNav.style.display = quranViewMode === 'page' ? 'flex' : 'none';
  }
}

function adjustFontSize(delta) {
  quranFontSize = Math.min(Math.max(quranFontSize + delta, 18), 42);
  localStorage.setItem('almuslim_quran_font_size', quranFontSize);
  applyFontSize();
}

function applyFontSize() {
  const container = document.getElementById('ayah-container');
  if (container) {
    container.style.fontSize = `${quranFontSize}px`;
    container.style.lineHeight = `${Math.round(quranFontSize * 2.1)}px`;
  }
  const sizeValEl = document.getElementById('font-size-val');
  if (sizeValEl) sizeValEl.textContent = `${quranFontSize}px`;
}

function renderRecitersDropdown() {
  const select = document.getElementById('reciter-select');
  if (!select || typeof QURAN_RECITERS === 'undefined') return;

  const savedReciter = localStorage.getItem('almuslim_reciter') || 'ar.alafasy';
  select.innerHTML = '';

  QURAN_RECITERS.forEach(rec => {
    const opt = document.createElement('option');
    opt.value = rec.id;
    opt.textContent = rec.name;
    if (rec.id === savedReciter) opt.selected = true;
    select.appendChild(opt);
  });

  select.onchange = () => {
    localStorage.setItem('almuslim_reciter', select.value);
    showToast(`تم اختيار القارئ: ${select.selectedOptions[0].text}`, 'check');
    if (isAudioPlaying) {
      playCurrentAyah();
    }
  };
}

function getReciterBitrate(reciterId) {
  if (typeof QURAN_RECITERS === 'undefined') return 128;
  const found = QURAN_RECITERS.find(r => r.id === reciterId);
  return found && found.bitrate ? found.bitrate : 128;
}

function switchIndexTab(tabName) {
  currentIndexTab = tabName;
  document.querySelectorAll('.index-tab-btn').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('.index-tab-panel').forEach(panel => {
    panel.style.display = panel.dataset.panel === tabName ? 'block' : 'none';
  });
  if (tabName === 'bookmarks') {
    renderBookmarksListModal();
  }
}

function renderSurahsList() {
  const container = document.getElementById('surah-list-container');
  if (!container || typeof SURAHS_INDEX === 'undefined') return;

  container.innerHTML = '';
  SURAHS_INDEX.forEach(s => {
    const item = document.createElement('div');
    item.className = 'surah-index-item';
    item.setAttribute('data-name', s.name);
    item.setAttribute('data-en', s.en);
    item.setAttribute('data-type', s.type);
    item.setAttribute('data-num', s.n);

    item.onclick = () => {
      if (quranViewMode === 'page') {
        loadPage(s.page, null, s.n);
      } else {
        loadSurah(s.n);
      }
      closeModal('surah-list-modal');
    };

    item.innerHTML = `
      <div class="surah-num-badge">${s.n}</div>
      <div class="surah-index-details">
        <div class="surah-index-title">سورة ${s.name}</div>
        <div class="surah-index-meta">${s.type} • ${s.ayahs} آية • صفحة ${s.page}</div>
      </div>
      <div class="surah-index-action">
        ${getIcon('chevronLeft', '', 18)}
      </div>
    `;

    container.appendChild(item);
  });
}

function renderJuzList() {
  const container = document.getElementById('juz-list-container');
  if (!container || typeof JUZ_INDEX === 'undefined') return;

  container.innerHTML = '';
  JUZ_INDEX.forEach(j => {
    const item = document.createElement('div');
    item.className = 'surah-index-item';
    item.onclick = () => {
      if (quranViewMode !== 'page') {
        quranViewMode = 'page';
        localStorage.setItem('almuslim_quran_view_mode', 'page');
        updateViewModeUI();
      }
      loadPage(j.page);
      closeModal('surah-list-modal');
    };

    item.innerHTML = `
      <div class="surah-num-badge">${j.juz}</div>
      <div class="surah-index-details">
        <div class="surah-index-title">${j.name}</div>
        <div class="surah-index-meta">يبدأ من سورة ${j.surah} (آية ${j.ayah}) • صفحة ${j.page}</div>
      </div>
      <div class="surah-index-action">
        ${getIcon('chevronLeft', '', 18)}
      </div>
    `;

    container.appendChild(item);
  });
}

function openSurahIndex() {
  showModal('surah-list-modal');
}

function filterSurahIndex(query) {
  const q = query.trim().toLowerCase();
  const items = document.querySelectorAll('#surah-list-container .surah-index-item');

  items.forEach(item => {
    const name = item.getAttribute('data-name').toLowerCase();
    const en = item.getAttribute('data-en').toLowerCase();
    const num = item.getAttribute('data-num');
    const type = item.getAttribute('data-type');

    const matchesQuery = name.includes(q) || en.includes(q) || num === q || !q;
    const matchesFilter = quranFilterType === 'all' || type === quranFilterType;

    item.style.display = matchesQuery && matchesFilter ? 'flex' : 'none';
  });
}

function setSurahTypeFilter(filterType) {
  quranFilterType = filterType;
  document.querySelectorAll('.surah-filter-pill').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.filter === filterType);
  });
  const searchInput = document.getElementById('surah-search-input');
  filterSurahIndex(searchInput ? searchInput.value : '');
}

function saveQuranCacheSafe(key, value) {
  const storageKey = `almuslim_${key}`;
  const serialized = JSON.stringify(value);

  try {
    localStorage.setItem(storageKey, serialized);
    return;
  } catch (e) {
    // Quota reached: prune cached pages/surahs/tafsir one at a time and retry.
  }

  try {
    const cachePrefixes = [
      'almuslim_quran_page_',
      'almuslim_quran_surah_',
      'almuslim_tafsir_muyassar_'
    ];
    const cacheKeys = [];
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k !== storageKey && cachePrefixes.some(prefix => k.startsWith(prefix))) {
        cacheKeys.push(k);
      }
    }

    for (const cacheKey of cacheKeys) {
      localStorage.removeItem(cacheKey);
      try {
        localStorage.setItem(storageKey, serialized);
        return;
      } catch (retryErr) {
        // Still not enough space; keep pruning older cache entries.
      }
    }
  } catch (pruneErr) {}
}

function stripBismillah(text) {
  if (!text) return '';
  // Remove leading diacritics/non-letters and count 4 words ("بسم الله الرحمن الرحيم")
  const normalizedNoMarks = text.replace(/[\u0610-\u061A\u064B-\u065F\u0670\u06D6-\u06ED]/g, '');
  const bismillahPlain = 'بسم ٱلله ٱلرحمن ٱلرحيم';
  const bismillahPlain2 = 'بسم الله الرحمن الرحيم';
  if (normalizedNoMarks.startsWith(bismillahPlain) || normalizedNoMarks.startsWith(bismillahPlain2)) {
    const words = text.trim().split(/\s+/);
    if (words.length > 4) {
      return words.slice(4).join(' ');
    }
  }
  return text;
}

function getSurahMetaFromAyah(ayah) {
  const num = ayah.surah ? ayah.surah.number : currentSurahNumber;
  return SURAHS_INDEX[num - 1] || SURAHS_INDEX[0];
}

function recordPageReadToday(pageNum) {
  const today = new Date().toDateString();
  const stats = loadData('quranDailyStats', { date: today, pages: [] });
  if (stats.date !== today) {
    stats.date = today;
    stats.pages = [];
  }
  if (!stats.pages.includes(pageNum)) {
    stats.pages.push(pageNum);
    saveData('quranDailyStats', stats);
  }
  updateQuranDailyStatsUI();
}

function updateQuranDailyStatsUI() {
  const today = new Date().toDateString();
  const stats = loadData('quranDailyStats', { date: today, pages: [] });
  const pagesToday = stats.date === today ? stats.pages.length : 0;
  const khatmahPct = Math.max(1, Math.round((currentPageNumber / 604) * 100));

  const pagesEl = document.getElementById('quran-stat-pages-today');
  const khatmahEl = document.getElementById('quran-stat-khatmah');
  const pageNumEl = document.getElementById('quran-stat-page-num');

  if (pagesEl) pagesEl.textContent = pagesToday;
  if (khatmahEl) khatmahEl.textContent = `${khatmahPct}%`;
  if (pageNumEl) pageNumEl.textContent = `${currentPageNumber}/604`;
}

function showQuranLoadFailure(message, retryOnclick = '') {
  const emptyEl = document.getElementById('quran-empty');
  if (!emptyEl) return;
  emptyEl.style.display = 'flex';
  emptyEl.innerHTML = `
    <div class="empty-icon">${getIcon('warning', '', 36)}</div>
    <p>${message}</p>
    ${retryOnclick ? `<button class="bookmark-action-btn" style="margin-top:12px;" onclick="${retryOnclick}">إعادة المحاولة</button>` : ''}
  `;
}

function loadPage(pageNum, targetAyahGlobalNum = null, targetSurahNum = null) {
  pageNum = Math.min(Math.max(parseInt(pageNum) || 1, 1), 604);
  const requestId = ++quranLoadRequestSeq;
  currentPageNumber = pageNum;
  localStorage.setItem('almuslim_lastPage', pageNum);
  recordPageReadToday(pageNum);
  updatePageNavigationUI();
  hideAyahActionBar();

  const loadingEl = document.getElementById('quran-loading');
  const emptyEl = document.getElementById('quran-empty');
  const container = document.getElementById('ayah-container');

  if (loadingEl) loadingEl.style.display = 'flex';
  if (emptyEl) emptyEl.style.display = 'none';
  if (container) container.innerHTML = '';

  const cacheKey = `quran_page_${pageNum}`;
  const cachedPage = loadData(cacheKey);

  if (cachedPage && cachedPage.length > 0) {
    if (loadingEl) loadingEl.style.display = 'none';
    currentSurahAyahs = cachedPage;
    applyPageMetadata(cachedPage, pageNum);
    renderPageAyahs(cachedPage, targetAyahGlobalNum, targetSurahNum);
    return Promise.resolve(true);
  }

  if (typeof OFFLINE_PAGES !== 'undefined' && OFFLINE_PAGES[pageNum]) {
    if (loadingEl) loadingEl.style.display = 'none';
    currentSurahAyahs = OFFLINE_PAGES[pageNum];
    applyPageMetadata(currentSurahAyahs, pageNum);
    renderPageAyahs(currentSurahAyahs, targetAyahGlobalNum, targetSurahNum);
    return Promise.resolve(true);
  }

  return fetch(`https://api.alquran.cloud/v1/page/${pageNum}/quran-uthmani`)
    .then(res => res.json())
    .then(data => {
      if (requestId !== quranLoadRequestSeq) return false;
      if (loadingEl) loadingEl.style.display = 'none';
      if (data.code === 200 && data.data && data.data.ayahs) {
        currentSurahAyahs = data.data.ayahs;
        saveQuranCacheSafe(cacheKey, currentSurahAyahs);
        applyPageMetadata(currentSurahAyahs, pageNum);
        renderPageAyahs(currentSurahAyahs, targetAyahGlobalNum, targetSurahNum);
        return true;
      }
      showQuranLoadFailure(
        `تعذر تحميل الصفحة ${pageNum}. يرجى التحقق من اتصال الإنترنت.`,
        `loadPage(${pageNum})`
      );
      return false;
    })
    .catch(() => {
      if (requestId !== quranLoadRequestSeq) return false;
      if (loadingEl) loadingEl.style.display = 'none';
      showQuranLoadFailure(
        `تعذر تحميل الصفحة ${pageNum}. يرجى التحقق من اتصال الإنترنت.`,
        `loadPage(${pageNum})`
      );
      return false;
    });
}

function applyPageMetadata(ayahs, pageNum) {
  if (!ayahs || ayahs.length === 0) return;

  const firstAyah = ayahs[0];
  const primarySurahNum = firstAyah.surah ? firstAyah.surah.number : 1;
  currentSurahNumber = primarySurahNum;
  saveData('lastSurah', primarySurahNum);

  const uniqueSurahNames = [];
  ayahs.forEach(a => {
    const meta = getSurahMetaFromAyah(a);
    if (meta && !uniqueSurahNames.includes(meta.name)) {
      uniqueSurahNames.push(meta.name);
    }
  });

  const juzNum = firstAyah.juz || 1;
  const hizbNum = firstAyah.hizbQuarter ? Math.ceil(firstAyah.hizbQuarter / 4) : 1;

  const titleEl = document.getElementById('surah-current-name');
  const infoEl = document.getElementById('surah-current-info');
  const bismillahEl = document.getElementById('surah-bismillah');

  if (titleEl) {
    titleEl.textContent = uniqueSurahNames.length === 1
      ? `سورة ${uniqueSurahNames[0]}`
      : `سور: ${uniqueSurahNames.join(' • ')}`;
  }
  if (infoEl) {
    infoEl.textContent = `صفحة ${pageNum} من 604 • الجزء ${juzNum} • الحزب ${hizbNum}`;
  }
  if (bismillahEl) {
    const startsWithNewSurah = firstAyah.numberInSurah === 1 && primarySurahNum !== 1 && primarySurahNum !== 9;
    bismillahEl.style.display = startsWithNewSurah ? 'block' : 'none';
  }
}

function renderPageAyahs(ayahs, targetAyahGlobalNum = null, targetSurahNum = null) {
  const container = document.getElementById('ayah-container');
  if (!container) return;

  container.innerHTML = '';
  applyFontSize();

  let currentFlow = null;
  let lastSurahInFlow = null;
  let scrollTargetIndex = null;

  ayahs.forEach((ayah, index) => {
    const sNum = ayah.surah ? ayah.surah.number : currentSurahNumber;
    const surahMeta = SURAHS_INDEX[sNum - 1] || SURAHS_INDEX[0];

    if (targetAyahGlobalNum && ayah.number === targetAyahGlobalNum) {
      scrollTargetIndex = index;
    } else if (!targetAyahGlobalNum && targetSurahNum && sNum === targetSurahNum && scrollTargetIndex === null) {
      scrollTargetIndex = index;
    }

    // Show inline surah separator header when a new surah begins mid-page (or multiple surahs on one page)
    if (ayah.numberInSurah === 1 && index > 0) {
      const divider = document.createElement('div');
      divider.className = 'inline-surah-header';
      divider.innerHTML = `
        <div class="inline-surah-title">سورة ${surahMeta.name}</div>
        <div class="inline-surah-meta">${surahMeta.type} • ${surahMeta.ayahs} آية</div>
        ${sNum !== 1 && sNum !== 9 ? `<div class="inline-surah-bismillah">بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ</div>` : ''}
      `;
      container.appendChild(divider);
      currentFlow = null;
    }

    if (!currentFlow || lastSurahInFlow !== sNum) {
      currentFlow = document.createElement('div');
      currentFlow.className = 'quran-text-flow';
      container.appendChild(currentFlow);
      lastSurahInFlow = sNum;
    }

    let cleanText = ayah.text;
    if (ayah.numberInSurah === 1 && sNum !== 1 && sNum !== 9) {
      cleanText = stripBismillah(cleanText);
    }

    const span = document.createElement('span');
    span.className = 'ayah-unit';
    span.id = `ayah-unit-${index}`;
    span.setAttribute('data-index', index);
    span.onclick = () => selectAyah(index);

    span.innerHTML = `
      <span class="ayah-words">${cleanText}</span>
      <span class="ayah-ornament">
        <span class="ayah-number-badge">${ayah.numberInSurah}</span>
      </span>
    `;

    currentFlow.appendChild(span);
  });

  if (scrollTargetIndex !== null && ayahs[scrollTargetIndex]) {
    setTimeout(() => {
      selectAyah(scrollTargetIndex);
      const targetEl = document.getElementById(`ayah-unit-${scrollTargetIndex}`);
      if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 220);
  }
}

function updatePageNavigationUI() {
  const inputEl = document.getElementById('mushaf-page-input');
  const bottomLabel = document.getElementById('mushaf-bottom-page-label');
  const prevBtns = document.querySelectorAll('.mushaf-prev-btn');
  const nextBtns = document.querySelectorAll('.mushaf-next-btn');

  if (inputEl) inputEl.value = currentPageNumber;
  if (bottomLabel) bottomLabel.textContent = `صفحة ${currentPageNumber} من 604`;

  prevBtns.forEach(b => { b.disabled = currentPageNumber <= 1; });
  nextBtns.forEach(b => { b.disabled = currentPageNumber >= 604; });
}

function prevMushafPage() {
  if (currentPageNumber > 1) {
    loadPage(currentPageNumber - 1);
    scrollQuranToTop();
  }
}

function nextMushafPage() {
  if (currentPageNumber < 604) {
    loadPage(currentPageNumber + 1);
    scrollQuranToTop();
  }
}

function jumpToMushafPage(val) {
  const page = parseInt(val);
  if (!isNaN(page) && page >= 1 && page <= 604) {
    loadPage(page);
    scrollQuranToTop();
  } else {
    showToast('الرجاء إدخال رقم صفحة صحيح بين 1 و 604', 'warning');
  }
}

function scrollQuranToTop() {
  const pageEl = document.getElementById('page-quran');
  if (pageEl) pageEl.scrollIntoView({ behavior: 'smooth', block: 'start' });
  window.scrollTo({ top: 0, behavior: 'smooth' });
  const appEl = document.getElementById('app');
  if (appEl) appEl.scrollTo({ top: 0, behavior: 'smooth' });
}

function loadSurah(surahNum, targetAyahIndex = null) {
  cancelAudioAutoAdvance();
  surahNum = parseInt(surahNum) || 1;
  const requestId = ++quranLoadRequestSeq;
  currentSurahNumber = surahNum;
  saveData('lastSurah', surahNum);

  const surahMeta = SURAHS_INDEX[surahNum - 1] || SURAHS_INDEX[0];
  currentPageNumber = surahMeta.page;
  updateQuranDailyStatsUI();
  hideAyahActionBar();

  const titleEl = document.getElementById('surah-current-name');
  const infoEl = document.getElementById('surah-current-info');
  const bismillahEl = document.getElementById('surah-bismillah');

  if (titleEl) titleEl.textContent = `سورة ${surahMeta.name}`;
  if (infoEl) infoEl.textContent = `${surahMeta.type} • عدد آياتها ${surahMeta.ayahs} • تبدأ ص ${surahMeta.page}`;

  if (bismillahEl) {
    bismillahEl.style.display = (surahNum === 9 || surahNum === 1) ? 'none' : 'block';
  }

  const loadingEl = document.getElementById('quran-loading');
  const emptyEl = document.getElementById('quran-empty');
  const container = document.getElementById('ayah-container');

  if (loadingEl) loadingEl.style.display = 'flex';
  if (emptyEl) emptyEl.style.display = 'none';
  if (container) container.innerHTML = '';

  const cacheKey = `quran_surah_${surahNum}`;
  const cachedAyahs = loadData(cacheKey);

  if (cachedAyahs && cachedAyahs.length > 0) {
    if (loadingEl) loadingEl.style.display = 'none';
    currentSurahAyahs = cachedAyahs;
    renderAyahs(currentSurahAyahs, targetAyahIndex);
    return;
  }

  if (typeof OFFLINE_SURAHS !== 'undefined' && OFFLINE_SURAHS[surahNum]) {
    if (loadingEl) loadingEl.style.display = 'none';
    currentSurahAyahs = OFFLINE_SURAHS[surahNum];
    renderAyahs(currentSurahAyahs, targetAyahIndex);
    return;
  }

  fetch(`https://api.alquran.cloud/v1/surah/${surahNum}/quran-uthmani`)
    .then(res => res.json())
    .then(data => {
      if (requestId !== quranLoadRequestSeq) return;
      if (loadingEl) loadingEl.style.display = 'none';
      if (data.code === 200 && data.data && data.data.ayahs) {
        currentSurahAyahs = data.data.ayahs;
        saveQuranCacheSafe(cacheKey, currentSurahAyahs);
        renderAyahs(currentSurahAyahs, targetAyahIndex);
      } else {
        showQuranLoadFailure('تعذر تحميل السورة. يرجى التحقق من اتصال الإنترنت.');
      }
    })
    .catch(() => {
      if (requestId !== quranLoadRequestSeq) return;
      if (loadingEl) loadingEl.style.display = 'none';
      showQuranLoadFailure('تعذر تحميل السورة. يرجى التحقق من اتصال الإنترنت.');
    });
}

function renderAyahs(ayahs, scrollToIndex = null) {
  const container = document.getElementById('ayah-container');
  if (!container) return;

  container.innerHTML = '';
  applyFontSize();

  const ayahFlow = document.createElement('div');
  ayahFlow.className = 'quran-text-flow';

  ayahs.forEach((ayah, index) => {
    let cleanText = ayah.text;
    if (ayah.numberInSurah === 1 && currentSurahNumber !== 1 && currentSurahNumber !== 9) {
      cleanText = stripBismillah(cleanText);
    }

    const span = document.createElement('span');
    span.className = 'ayah-unit';
    span.id = `ayah-unit-${index}`;
    span.setAttribute('data-index', index);
    span.onclick = () => selectAyah(index);

    span.innerHTML = `
      <span class="ayah-words">${cleanText}</span>
      <span class="ayah-ornament">
        <span class="ayah-number-badge">${ayah.numberInSurah}</span>
      </span>
    `;

    ayahFlow.appendChild(span);
  });

  container.appendChild(ayahFlow);

  if (scrollToIndex !== null && ayahs[scrollToIndex]) {
    setTimeout(() => {
      selectAyah(scrollToIndex);
      const targetEl = document.getElementById(`ayah-unit-${scrollToIndex}`);
      if (targetEl) targetEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }, 200);
  }
}

function selectAyah(index) {
  currentAyahIndex = index;
  document.querySelectorAll('.ayah-unit').forEach(el => el.classList.remove('selected'));
  const currentSpan = document.getElementById(`ayah-unit-${index}`);
  if (currentSpan) currentSpan.classList.add('selected');

  showAyahActionBar(index);
}

function showAyahActionBar(index) {
  const bar = document.getElementById('ayah-action-bar');
  if (!bar || !currentSurahAyahs[index]) return;

  const ayah = currentSurahAyahs[index];
  const surahMeta = getSurahMetaFromAyah(ayah);

  const playerVisible = document.getElementById('quran-audio-player')?.classList.contains('visible');
  bar.classList.toggle('above-player', !!playerVisible);
  bar.classList.add('visible');
  bar.innerHTML = `
    <div class="action-bar-label">الآية ${ayah.numberInSurah} • سورة ${surahMeta.name} (ص ${ayah.page || currentPageNumber})</div>
    <div class="action-bar-buttons">
      <button class="ayah-bar-btn" onclick="playFromAyah(${index})" title="استماع">
        ${getIcon('play', '', 15)}
        <span>استماع</span>
      </button>
      <button class="ayah-bar-btn" onclick="openAyahTafsir(${index})" title="التفسير الميسر">
        ${getIcon('bookOpen', '', 15)}
        <span>تفسير</span>
      </button>
      <button class="ayah-bar-btn" onclick="saveAyahBookmark(${index})" title="حفظ العلامة">
        ${getIcon('bookmark', '', 15)}
        <span>علامة</span>
      </button>
      <button class="ayah-bar-btn" onclick="copyAyahText(${index})" title="نسخ">
        ${getIcon('copy', '', 15)}
        <span>نسخ</span>
      </button>
      <button class="ayah-bar-btn" onclick="shareAyahText(${index})" title="مشاركة">
        ${getIcon('share', '', 15)}
        <span>مشاركة</span>
      </button>
      <button class="ayah-bar-btn close-btn" onclick="hideAyahActionBar()" title="إغلاق">
        ${getIcon('close', '', 15)}
      </button>
    </div>
  `;
}

function hideAyahActionBar() {
  const bar = document.getElementById('ayah-action-bar');
  if (bar) bar.classList.remove('visible');
  document.querySelectorAll('.ayah-unit').forEach(el => el.classList.remove('selected'));
}

function openAyahTafsir(index) {
  if (!currentSurahAyahs[index]) return;
  const requestId = ++tafsirRequestSeq;
  tafsirAyahIndex = index;
  const ayah = currentSurahAyahs[index];
  const surahMeta = getSurahMetaFromAyah(ayah);

  const titleEl = document.getElementById('tafsir-modal-title');
  const ayahTextEl = document.getElementById('tafsir-ayah-text');
  const bodyEl = document.getElementById('tafsir-body-text');
  const prevBtn = document.getElementById('tafsir-prev-btn');
  const nextBtn = document.getElementById('tafsir-next-btn');

  if (titleEl) titleEl.textContent = `التفسير الميسر • سورة ${surahMeta.name} (${ayah.numberInSurah})`;
  if (ayahTextEl) ayahTextEl.textContent = ayah.text;
  if (bodyEl) bodyEl.textContent = 'جارٍ تحميل التفسير الميسر...';
  if (prevBtn) prevBtn.disabled = index <= 0;
  if (nextBtn) nextBtn.disabled = index >= currentSurahAyahs.length - 1;

  showModal('tafsir-modal');

  const cacheKey = `tafsir_muyassar_${ayah.number}`;
  const cached = loadData(cacheKey);
  if (cached) {
    if (bodyEl) bodyEl.textContent = cached;
    return;
  }

  fetch(`https://api.alquran.cloud/v1/ayah/${ayah.number}/ar.muyassar`)
    .then(res => res.json())
    .then(data => {
      if (requestId !== tafsirRequestSeq) return;
      if (data.code === 200 && data.data && data.data.text) {
        saveQuranCacheSafe(cacheKey, data.data.text);
        if (bodyEl) bodyEl.textContent = data.data.text;
      } else {
        if (bodyEl) bodyEl.textContent = 'تعذر العثور على تفسير هذه الآية.';
      }
    })
    .catch(() => {
      if (requestId !== tafsirRequestSeq) return;
      if (bodyEl) bodyEl.textContent = 'تعذر تحميل التفسير. يرجى التحقق من اتصال الإنترنت.';
    });
}

function navigateTafsir(delta) {
  const newIdx = tafsirAyahIndex + delta;
  if (newIdx >= 0 && newIdx < currentSurahAyahs.length) {
    selectAyah(newIdx);
    openAyahTafsir(newIdx);
  }
}

function saveAyahBookmark(index) {
  if (!currentSurahAyahs[index]) return;
  const ayah = currentSurahAyahs[index];
  const surahMeta = getSurahMetaFromAyah(ayah);

  const bookmarkData = {
    surahNumber: surahMeta.n,
    surahName: surahMeta.name,
    ayahNumber: ayah.numberInSurah,
    ayahGlobalNumber: ayah.number,
    ayahIndex: index,
    page: ayah.page || currentPageNumber || surahMeta.page,
    timestamp: Date.now()
  };

  saveData('quranBookmark', bookmarkData);

  // Also save to multi-bookmarks list (max 12, unique by ayahGlobalNumber)
  const list = loadData('quranBookmarksList', []);
  const filtered = list.filter(b => b.ayahGlobalNumber !== bookmarkData.ayahGlobalNumber);
  filtered.unshift(bookmarkData);
  saveData('quranBookmarksList', filtered.slice(0, 12));

  updateQuranBookmarkBanner();
  renderBookmarksListModal();
  if (typeof loadLastReadQuranBanner === 'function') {
    loadLastReadQuranBanner();
  }

  showToast(`تم حفظ العلامة: سورة ${surahMeta.name}، آية ${ayah.numberInSurah} (ص ${bookmarkData.page})`, 'bookmarkFill');
}

function jumpToBookmark(bookmark) {
  if (!bookmark) return;
  if (quranViewMode === 'page' && bookmark.page) {
    loadPage(bookmark.page, bookmark.ayahGlobalNumber || null, bookmark.surahNumber);
  } else {
    loadSurah(bookmark.surahNumber, bookmark.ayahIndex || 0);
  }
}

function renderBookmarksListModal() {
  const container = document.getElementById('bookmarks-list-container');
  if (!container) return;

  const list = loadData('quranBookmarksList', []);
  if (list.length === 0) {
    container.innerHTML = `<div class="empty-state"><p>لا توجد علامات مرجعية محفوظة بعد. اضغط على أي آية واختر "علامة" لحفظها.</p></div>`;
    return;
  }

  container.innerHTML = '';
  list.forEach(bm => {
    const item = document.createElement('div');
    item.className = 'surah-index-item';
    item.onclick = (e) => {
      if (e.target.closest('.bm-delete-btn')) return;
      jumpToBookmark(bm);
      closeModal('surah-list-modal');
    };
    item.innerHTML = `
      <div class="surah-num-badge">${bm.page || '-'}</div>
      <div class="surah-index-details">
        <div class="surah-index-title">سورة ${bm.surahName} • الآية ${bm.ayahNumber}</div>
        <div class="surah-index-meta">صفحة ${bm.page || 1}</div>
      </div>
      <button class="mini-icon-btn bm-delete-btn" onclick="deleteBookmark(${bm.ayahGlobalNumber})" title="حذف العلامة">
        ${getIcon('trash', '', 16)}
      </button>
    `;
    container.appendChild(item);
  });
}

function deleteBookmark(ayahGlobalNum) {
  const list = loadData('quranBookmarksList', []).filter(b => b.ayahGlobalNumber !== ayahGlobalNum);
  saveData('quranBookmarksList', list);

  const currentBookmark = loadData('quranBookmark');
  if (currentBookmark && currentBookmark.ayahGlobalNumber === ayahGlobalNum) {
    if (list.length > 0) {
      saveData('quranBookmark', list[0]);
    } else {
      localStorage.removeItem('almuslim_quranBookmark');
    }
  }

  renderBookmarksListModal();
  updateQuranBookmarkBanner();
  if (typeof loadLastReadQuranBanner === 'function') {
    loadLastReadQuranBanner();
  }
  showToast('تم حذف العلامة المرجعية', 'trash');
}

function updateQuranBookmarkBanner() {
  const banner = document.getElementById('quran-bookmark-banner');
  if (!banner) return;

  const bookmark = loadData('quranBookmark');
  if (bookmark && bookmark.surahNumber) {
    banner.style.display = 'block';
    banner.innerHTML = `
      <div class="bookmark-card-inner">
        <div class="bookmark-icon">${getIcon('bookmarkFill', '', 20)}</div>
        <div class="bookmark-info">
          <div class="bookmark-title">آخر علامة: سورة ${bookmark.surahName}</div>
          <div class="bookmark-sub">الآية ${bookmark.ayahNumber} • صفحة ${bookmark.page || 1}</div>
        </div>
        <button class="bookmark-action-btn" id="quran-resume-bm-btn">
          <span>انتقال</span>
          ${getIcon('chevronLeft', '', 16)}
        </button>
      </div>
    `;
    const btn = document.getElementById('quran-resume-bm-btn');
    if (btn) btn.onclick = () => jumpToBookmark(bookmark);
  } else {
    banner.style.display = 'none';
  }
}

function searchQuranVerses(query) {
  const container = document.getElementById('verse-search-results');
  if (!container) return;

  const q = query.trim();
  if (verseSearchTimer) clearTimeout(verseSearchTimer);
  const requestId = ++verseSearchRequestSeq;

  if (q.length < 2) {
    container.innerHTML = `<div class="empty-state"><p>اكتب كلمتين أو حرفين على الأقل للبحث في آيات القرآن الكريم.</p></div>`;
    return;
  }

  container.innerHTML = `<div class="spinner-wrap"><div class="app-spinner"></div><span style="font-size:0.82rem;color:var(--text-muted);">جارٍ البحث في القرآن الكريم...</span></div>`;

  verseSearchTimer = setTimeout(() => {
    fetch(`https://api.alquran.cloud/v1/search/${encodeURIComponent(q)}/all/quran-simple-clean`)
      .then(res => res.json())
      .then(data => {
        if (requestId !== verseSearchRequestSeq) return;
        if (data.code === 200 && data.data && data.data.matches && data.data.matches.length > 0) {
          const matches = data.data.matches.slice(0, 35);
          container.innerHTML = `<div style="font-size:0.78rem;color:var(--text-muted);margin-bottom:8px;">عُثر على ${data.data.count} نتيجة (يُعرض أول ${matches.length}):</div>`;

          matches.forEach(m => {
            const surahMeta = SURAHS_INDEX[m.surah.number - 1] || SURAHS_INDEX[0];
            const card = document.createElement('div');
            card.className = 'verse-search-item';
            card.onclick = () => {
              if (quranViewMode !== 'page') {
                quranViewMode = 'page';
                localStorage.setItem('almuslim_quran_view_mode', 'page');
                updateViewModeUI();
              }
              const navRequestId = ++verseSearchNavRequestSeq;
              fetch(`https://api.alquran.cloud/v1/ayah/${m.number}/quran-uthmani`)
                .then(r => r.json())
                .then(d => {
                  if (navRequestId !== verseSearchNavRequestSeq) return;
                  const p = d.data?.page || surahMeta.page;
                  loadPage(p, m.number, surahMeta.n);
                  closeModal('surah-list-modal');
                })
                .catch(() => {
                  if (navRequestId !== verseSearchNavRequestSeq) return;
                  loadPage(surahMeta.page, null, surahMeta.n);
                  closeModal('surah-list-modal');
                });
            };
            card.innerHTML = `
              <div class="verse-search-meta">سورة ${surahMeta.name} • الآية ${m.numberInSurah}</div>
              <div class="verse-search-text">${m.text}</div>
            `;
            container.appendChild(card);
          });
        } else {
          container.innerHTML = `<div class="empty-state"><p>لم يتم العثور على آيات مطابقة لـ "${q}".</p></div>`;
        }
      })
      .catch(() => {
        if (requestId !== verseSearchRequestSeq) return;
        container.innerHTML = `<div class="empty-state"><p>تعذر البحث حالياً. تأكد من اتصالك بالإنترنت.</p></div>`;
      });
  }, 450);
}

function copyAyahText(index) {
  if (!currentSurahAyahs[index]) return;
  const ayah = currentSurahAyahs[index];
  const surahMeta = getSurahMetaFromAyah(ayah);
  const text = `﴿ ${ayah.text} ﴾ [سورة ${surahMeta.name}: ${ayah.numberInSurah}]`;

  navigator.clipboard.writeText(text).then(() => {
    showToast('تم نسخ الآية الكريمة', 'copy');
  }).catch(() => {});
}

function shareAyahText(index) {
  if (!currentSurahAyahs[index]) return;
  const ayah = currentSurahAyahs[index];
  const surahMeta = getSurahMetaFromAyah(ayah);
  const text = `﴿ ${ayah.text} ﴾ [سورة ${surahMeta.name}: ${ayah.numberInSurah}]`;

  if (navigator.share) {
    navigator.share({
      title: `سورة ${surahMeta.name}`,
      text: text
    }).catch(() => {});
  } else {
    copyAyahText(index);
  }
}

function playFromAyah(index) {
  currentAyahIndex = index;
  const player = document.getElementById('quran-audio-player');
  if (player) player.classList.add('visible');

  const bar = document.getElementById('ayah-action-bar');
  if (bar && bar.classList.contains('visible')) {
    bar.classList.add('above-player');
  }

  playCurrentAyah();
}

function playCurrentAyah() {
  cancelAudioAutoAdvance();
  if (!currentSurahAyahs[currentAyahIndex]) return;

  const ayah = currentSurahAyahs[currentAyahIndex];
  const select = document.getElementById('reciter-select');
  const reciterId = select ? select.value : 'ar.alafasy';
  const reciterName = select ? select.selectedOptions[0].text : 'مشاري العفاسي';
  const bitrate = getReciterBitrate(reciterId);
  const surahMeta = getSurahMetaFromAyah(ayah);

  const audioUrl = `https://cdn.islamic.network/quran/audio/${bitrate}/${reciterId}/${ayah.number}.mp3`;

  quranAudio.src = audioUrl;
  quranAudio.playbackRate = audioPlaybackRate;
  quranAudio.play().catch(() => {});
  isAudioPlaying = true;

  updatePlayButtonIcon(true);
  const titleEl = document.getElementById('audio-now-playing-title');
  const reciterEl = document.getElementById('audio-now-playing-reciter');
  if (titleEl) titleEl.textContent = `سورة ${surahMeta.name} • الآية ${ayah.numberInSurah}`;
  if (reciterEl) reciterEl.textContent = reciterName;

  document.querySelectorAll('.ayah-unit').forEach(el => el.classList.remove('playing'));
  const currentSpan = document.getElementById(`ayah-unit-${currentAyahIndex}`);
  if (currentSpan) {
    currentSpan.classList.add('playing');
    currentSpan.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }

  quranAudio.ontimeupdate = () => {
    if (quranAudio.duration) {
      const progress = (quranAudio.currentTime / quranAudio.duration) * 100;
      const bar = document.getElementById('audio-progress-bar');
      if (bar) bar.style.width = `${progress}%`;
    }
  };

  quranAudio.onended = () => {
    if (isAudioRepeat) {
      playCurrentAyah();
    } else if (currentAyahIndex < currentSurahAyahs.length - 1) {
      currentAyahIndex++;
      playCurrentAyah();
    } else if (quranViewMode === 'page' && currentPageNumber < 604) {
      // Auto advance to next Mushaf page and continue recitation once it has loaded.
      const nextP = currentPageNumber + 1;
      cancelAudioAutoAdvance();
      const advanceToken = audioAutoAdvanceToken;
      loadPage(nextP).then((loaded) => {
        if (advanceToken !== audioAutoAdvanceToken) return;
        if (!loaded || !isAudioPlaying) {
          isAudioPlaying = false;
          updatePlayButtonIcon(false);
          return;
        }
        currentAyahIndex = 0;
        playCurrentAyah();
      });
    } else {
      isAudioPlaying = false;
      updatePlayButtonIcon(false);
    }
  };

  quranAudio.onerror = () => {
    showToast('تعذر تشغيل التسجيل الصوتي لهذه الآية', 'warning');
    isAudioPlaying = false;
    updatePlayButtonIcon(false);
  };
}

function toggleAudioPlay() {
  cancelAudioAutoAdvance();
  if (isAudioPlaying) {
    quranAudio.pause();
    isAudioPlaying = false;
    updatePlayButtonIcon(false);
  } else {
    if (quranAudio.src) {
      quranAudio.playbackRate = audioPlaybackRate;
      quranAudio.play().catch(() => {});
      isAudioPlaying = true;
      updatePlayButtonIcon(true);
    } else {
      playFromAyah(currentAyahIndex || 0);
    }
  }
}

function cycleAudioSpeed() {
  const speeds = [1, 1.25, 1.5, 0.75];
  const idx = speeds.indexOf(audioPlaybackRate);
  audioPlaybackRate = speeds[(idx + 1) % speeds.length];
  localStorage.setItem('almuslim_quran_speed', audioPlaybackRate);
  quranAudio.playbackRate = audioPlaybackRate;
  updateSpeedButtonUI();
  showToast(`سرعة التلاوة: ${audioPlaybackRate}x`, 'clock');
}

function updateSpeedButtonUI() {
  const btn = document.getElementById('audio-speed-btn');
  if (btn) btn.textContent = `${audioPlaybackRate}x`;
}

function updatePlayButtonIcon(playing) {
  const btn = document.getElementById('audio-play-toggle-btn');
  if (btn) {
    btn.innerHTML = getIcon(playing ? 'pause' : 'play', '', 20);
  }
}

function nextAyahAudio() {
  if (currentAyahIndex < currentSurahAyahs.length - 1) {
    currentAyahIndex++;
    playCurrentAyah();
  }
}

function prevAyahAudio() {
  if (currentAyahIndex > 0) {
    currentAyahIndex--;
    playCurrentAyah();
  }
}

function toggleAudioRepeat() {
  isAudioRepeat = !isAudioRepeat;
  const btn = document.getElementById('audio-repeat-btn');
  if (btn) {
    btn.classList.toggle('active', isAudioRepeat);
  }
  showToast(isAudioRepeat ? 'تم تفعيل تكرار الآية' : 'تم تعطيل التكرار', 'repeat');
}

function closeAudioPlayer() {
  cancelAudioAutoAdvance();
  quranAudio.pause();
  isAudioPlaying = false;
  const player = document.getElementById('quran-audio-player');
  if (player) player.classList.remove('visible');
  const bar = document.getElementById('ayah-action-bar');
  if (bar) bar.classList.remove('above-player');
  document.querySelectorAll('.ayah-unit').forEach(el => el.classList.remove('playing'));
}

function seekAudio(event) {
  const barContainer = event.currentTarget;
  const rect = barContainer.getBoundingClientRect();
  const clickX = event.clientX - rect.left;
  const percent = Math.max(0, Math.min(1, clickX / rect.width));

  if (quranAudio.duration) {
    quranAudio.currentTime = percent * quranAudio.duration;
  }
}

// Keyboard shortcuts for desktop reading (ArrowRight / ArrowLeft)
document.addEventListener('keydown', (e) => {
  const quranPageEl = document.getElementById('page-quran');
  if (!quranPageEl || !quranPageEl.classList.contains('active')) return;
  if (e.target && (e.target.tagName === 'INPUT' || e.target.tagName === 'TEXTAREA' || e.target.tagName === 'SELECT')) return;
  if (document.querySelector('.modal-overlay.visible')) return;

  if (quranViewMode === 'page') {
    if (e.key === 'ArrowLeft') {
      nextMushafPage();
    } else if (e.key === 'ArrowRight') {
      prevMushafPage();
    }
  }
});
