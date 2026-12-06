import {
  analyzeFaceFromCanvas,
  rankShadesForProfile,
  renderLipTryOn,
  createSamplePortraitDataUrl
} from './face-analyzer.js';

const STORAGE_BAG_KEY = 'veloura_bag_v1';
const API_SHADES_URL = '/api/shades';

const state = {
  shades: [],
  cloudConnected: false,
  cloudError: null,
  bagIds: loadBag(),
  currentImage: null,
  currentAnalysis: null,
  selectedShadeId: null,
  compareMode: false,
  activeSlot: 'A', // 'A' | 'B'
  compareShadeBId: null,
  lipOpacity: 0.6,
  showOriginal: false,
  pickMode: 'none', // 'none' | 'cheek' | 'lip'
  undertoneFilter: 'all',
  occasionFilter: 'all',
  finishFilter: 'all',
  searchQuery: '',
  adminEditMode: false,
  cameraStream: null
};

function loadBag() {
  try {
    const raw = localStorage.getItem(STORAGE_BAG_KEY);
    if (raw) return JSON.parse(raw);
  } catch (e) {
    console.warn(e);
  }
  return [];
}

function saveBag() {
  localStorage.setItem(STORAGE_BAG_KEY, JSON.stringify(state.bagIds));
}

// DOM Refs
const canvas = document.getElementById('analysis-canvas');
const ctx = canvas.getContext('2d', { willReadFrequently: true });
const canvasEmpty = document.getElementById('canvas-empty-state');
const loadingOverlay = document.getElementById('analysis-loading');
const loadingText = document.getElementById('analysis-loading-text');
const statusPill = document.getElementById('detection-status-pill');
const manualAdjustBar = document.getElementById('manual-adjust-bar');

const diagnosisPlaceholder = document.getElementById('diagnosis-placeholder');
const diagnosisResult = document.getElementById('diagnosis-result');
const recommendedList = document.getElementById('recommended-list');

const tryonSwatch = document.getElementById('tryon-swatch-preview');
const tryonTitle = document.getElementById('tryon-shade-title');
const tryonMeta = document.getElementById('tryon-shade-meta');
const opacityRange = document.getElementById('lip-opacity-range');
const opacityValue = document.getElementById('opacity-value');
const toggleBeforeAfterBtn = document.getElementById('toggle-before-after');
const toggleCompareBtn = document.getElementById('toggle-compare-mode');
const compareAbBar = document.getElementById('compare-ab-bar');
const downloadCardBtn = document.getElementById('download-card-btn');

const catalogGrid = document.getElementById('catalog-grid');
const adminTableBody = document.getElementById('admin-table-body');
const bagCountEl = document.getElementById('bag-count');
const bagDrawer = document.getElementById('bag-drawer');
const bagItemsEl = document.getElementById('bag-items');

// Mode Tabs
document.querySelectorAll('.mode-tab').forEach((btn) => {
  btn.addEventListener('click', () => {
    const mode = btn.dataset.mode;
    document.querySelectorAll('.mode-tab').forEach((b) => b.classList.toggle('active', b === btn));
    document.querySelectorAll('.input-panel').forEach((p) => {
      p.classList.toggle('active', p.id === `panel-${mode}`);
    });
  });
});

// Upload Photo
const uploadInput = document.getElementById('photo-upload-input');
const dropzone = document.getElementById('upload-dropzone');

uploadInput.addEventListener('change', (e) => {
  const file = e.target.files?.[0];
  if (file) handleImageFile(file);
});

dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  dropzone.classList.add('dragover');
});

dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));

dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  dropzone.classList.remove('dragover');
  const file = e.dataTransfer.files?.[0];
  if (file) handleImageFile(file);
});

function handleImageFile(file) {
  const reader = new FileReader();
  reader.onload = () => loadPortraitFromSrc(reader.result);
  reader.readAsDataURL(file);
}

// Camera Controls
const videoEl = document.getElementById('webcam-video');
const startCamBtn = document.getElementById('start-camera-btn');
const captureCamBtn = document.getElementById('capture-camera-btn');
const countdownCamBtn = document.getElementById('countdown-camera-btn');
const stopCamBtn = document.getElementById('stop-camera-btn');
const countdownBadge = document.getElementById('camera-countdown');
let countdownTimer = null;

startCamBtn.addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 540 } },
      audio: false
    });
    state.cameraStream = stream;
    videoEl.srcObject = stream;
    captureCamBtn.disabled = false;
    countdownCamBtn.disabled = false;
    stopCamBtn.disabled = false;
    startCamBtn.disabled = true;
  } catch (err) {
    alert('無法開啟攝影機，請確認瀏覽器已允許鏡頭權限，或改用「上傳照片」／「試用範例人像」。');
  }
});

function captureCameraFrameAndAnalyze() {
  if (!videoEl.videoWidth) return;
  const snap = document.createElement('canvas');
  snap.width = videoEl.videoWidth;
  snap.height = videoEl.videoHeight;
  const sCtx = snap.getContext('2d');
  // Mirror horizontally to match webcam preview
  sCtx.translate(snap.width, 0);
  sCtx.scale(-1, 1);
  sCtx.drawImage(videoEl, 0, 0);
  const frameUrl = snap.toDataURL('image/png');
  stopCamera();
  loadPortraitFromSrc(frameUrl);
}

captureCamBtn.addEventListener('click', captureCameraFrameAndAnalyze);

countdownCamBtn.addEventListener('click', () => {
  if (!videoEl.videoWidth || countdownTimer) return;
  let remaining = 3;
  countdownBadge.textContent = String(remaining);
  countdownBadge.hidden = false;
  captureCamBtn.disabled = true;
  countdownCamBtn.disabled = true;

  countdownTimer = setInterval(() => {
    remaining -= 1;
    if (remaining > 0) {
      countdownBadge.textContent = String(remaining);
    } else {
      clearInterval(countdownTimer);
      countdownTimer = null;
      countdownBadge.hidden = true;
      captureCameraFrameAndAnalyze();
    }
  }, 1000);
});

stopCamBtn.addEventListener('click', stopCamera);

function stopCamera() {
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
  countdownBadge.hidden = true;
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((t) => t.stop());
    state.cameraStream = null;
  }
  videoEl.srcObject = null;
  captureCamBtn.disabled = true;
  countdownCamBtn.disabled = true;
  stopCamBtn.disabled = true;
  startCamBtn.disabled = false;
}

// Sample Portrait Presets
document.querySelectorAll('.sample-preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const dataUrl = createSamplePortraitDataUrl(btn.dataset.sample);
    loadPortraitFromSrc(dataUrl);
  });
});

function loadPortraitFromSrc(src) {
  const img = new Image();
  img.onload = async () => {
    state.currentImage = img;
    canvasEmpty.style.display = 'none';
    await runAnalysis();
  };
  img.src = src;
}

async function runAnalysis(options = {}) {
  if (!state.currentImage) return;
  loadingOverlay.hidden = false;
  loadingText.textContent = '正在偵測五官特徵與膚色中…';

  // Render clean base image before sampling
  renderLipTryOn(ctx, state.currentImage, null, null, 0, true);

  const analysis = await analyzeFaceFromCanvas(ctx, options);
  state.currentAnalysis = analysis;

  const ranked = rankShadesForProfile(state.shades, analysis);
  if (ranked.length > 0 && (!state.selectedShadeId || !options.keepSelection)) {
    state.selectedShadeId = ranked[0].shade.id;
  }
  if (ranked.length > 1 && (!state.compareShadeBId || !options.keepSelection)) {
    state.compareShadeBId = ranked[1].shade.id;
  }

  loadingOverlay.hidden = true;
  manualAdjustBar.hidden = false;
  toggleBeforeAfterBtn.disabled = false;
  toggleCompareBtn.disabled = false;
  downloadCardBtn.disabled = false;

  renderDiagnosisUI(analysis, ranked);
  redrawCanvas();
}

function assignShadeSelection(shadeId) {
  state.showOriginal = false;
  toggleBeforeAfterBtn.textContent = '切換原圖對比';
  if (state.compareMode && state.activeSlot === 'B') {
    state.compareShadeBId = shadeId;
  } else {
    state.selectedShadeId = shadeId;
  }
}

function redrawCanvas() {
  if (!state.currentImage) return;
  const activeShade = state.shades.find((s) => s.id === state.selectedShadeId) || null;
  const shadeB = state.compareMode
    ? state.shades.find((s) => s.id === state.compareShadeBId) || null
    : null;

  renderLipTryOn(
    ctx,
    state.currentImage,
    state.currentAnalysis,
    activeShade,
    state.lipOpacity,
    state.showOriginal,
    shadeB
  );
  updateTryOnToolbar(activeShade, shadeB);
}

function updateTryOnToolbar(shade, shadeB = null) {
  if (!shade) {
    tryonSwatch.style.background = '#f4ece5';
    tryonTitle.textContent = '尚未選擇試色口紅';
    tryonMeta.textContent = '分析完成後，點選右側推薦色號即可即時試唇';
    return;
  }

  if (state.compareMode && shadeB) {
    tryonSwatch.style.background = `linear-gradient(90deg, ${shade.hex} 50%, ${shadeB.hex} 50%)`;
    tryonTitle.textContent = `A/B 雙色對比試色中`;
    tryonMeta.textContent = `左唇 ${shade.name.split(' ')[0]} (${shade.hex}) vs 右唇 ${shadeB.name.split(' ')[0]} (${shadeB.hex})`;
    document.getElementById('slot-a-dot').style.background = shade.hex;
    document.getElementById('slot-a-name').textContent = shade.name;
    document.getElementById('slot-b-dot').style.background = shadeB.hex;
    document.getElementById('slot-b-name').textContent = shadeB.name;
    return;
  }

  tryonSwatch.style.background = shade.hex;
  tryonTitle.textContent = shade.name;
  tryonMeta.textContent = `${shade.brand} · ${shade.finish} · ${shade.hex}`;
}

function renderDiagnosisUI(analysis, ranked) {
  diagnosisPlaceholder.hidden = true;
  diagnosisResult.hidden = false;
  statusPill.textContent = '分析完成';
  statusPill.classList.add('ready');

  document.getElementById('result-season-title').textContent = analysis.season;
  document.getElementById('sampled-skin-dot').style.background = analysis.skinHex;
  document.getElementById('sampled-lip-dot').style.background = analysis.lipHex;
  document.getElementById('result-undertone').textContent = analysis.undertoneLabel;
  document.getElementById('result-lightness').textContent = analysis.lightnessLabel;
  document.getElementById('result-contrast').textContent = analysis.contrastLabel;
  document.getElementById('result-engine').textContent = analysis.engineLabel;
  document.getElementById('result-summary-text').textContent = analysis.summary;
  document.getElementById('result-plain-guide').textContent = analysis.plainGuide || '';
  document.getElementById('result-lip-shape').textContent = analysis.lipShapeLabel;
  document.getElementById('result-lip-tip').textContent = analysis.lipShapeTip;

  recommendedList.innerHTML = '';
  ranked.slice(0, 4).forEach(({ shade, matchScore, reason }) => {
    const isSelected =
      shade.id === state.selectedShadeId || (state.compareMode && shade.id === state.compareShadeBId);
    const card = document.createElement('div');
    card.className = `rec-card ${isSelected ? 'selected' : ''}`;
    card.innerHTML = `
      <span class="rec-swatch" style="background:${shade.hex};"></span>
      <div class="rec-body">
        <div class="rec-top">
          <strong>${escapeHtml(shade.name)}</strong>
          <span class="match-badge">${matchScore}% 契合</span>
        </div>
        <div class="rec-meta">${escapeHtml(shade.brand)} · ${escapeHtml(shade.finish)} · ${escapeHtml(shade.occasion)}</div>
        <p class="rec-reason">${escapeHtml(reason)}</p>
      </div>
    `;
    card.addEventListener('click', () => {
      assignShadeSelection(shade.id);
      redrawCanvas();
      renderDiagnosisUI(analysis, ranked);
    });
    recommendedList.appendChild(card);
  });
}

// Try-on Sliders & Compare / Export Controls
function applyLipOpacity(percent) {
  const clamped = Math.min(90, Math.max(15, Number(percent) || 60));
  state.lipOpacity = clamped / 100;
  opacityRange.value = String(clamped);
  opacityValue.textContent = `${clamped}%`;
  document.querySelectorAll('.opacity-preset-btn').forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.opacity) === clamped);
  });
  redrawCanvas();
}

opacityRange.addEventListener('input', (e) => {
  applyLipOpacity(e.target.value);
});

document.querySelectorAll('.opacity-preset-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    applyLipOpacity(btn.dataset.opacity);
  });
});

toggleBeforeAfterBtn.addEventListener('click', () => {
  state.showOriginal = !state.showOriginal;
  toggleBeforeAfterBtn.textContent = state.showOriginal ? '顯示試唇後效果' : '切換原圖對比';
  redrawCanvas();
});

toggleCompareBtn.addEventListener('click', () => {
  state.compareMode = !state.compareMode;
  state.showOriginal = false;
  compareAbBar.hidden = !state.compareMode;
  toggleCompareBtn.textContent = state.compareMode ? '關閉雙色對比' : '雙色對比';
  toggleCompareBtn.classList.toggle('btn-primary', state.compareMode);
  toggleCompareBtn.classList.toggle('btn-outline', !state.compareMode);
  if (state.compareMode && (!state.compareShadeBId || state.compareShadeBId === state.selectedShadeId)) {
    const alt = state.shades.find((s) => s.id !== state.selectedShadeId);
    if (alt) state.compareShadeBId = alt.id;
  }
  redrawCanvas();
  if (state.currentAnalysis) {
    renderDiagnosisUI(state.currentAnalysis, rankShadesForProfile(state.shades, state.currentAnalysis));
  }
});

document.querySelectorAll('.ab-slot').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.activeSlot = btn.dataset.slot;
    document.querySelectorAll('.ab-slot').forEach((b) => b.classList.toggle('active', b === btn));
  });
});

downloadCardBtn.addEventListener('click', exportDiagnosisCard);

function exportDiagnosisCard() {
  if (!state.currentAnalysis) return;
  const shadeA = state.shades.find((s) => s.id === state.selectedShadeId);
  const shadeB = state.compareMode ? state.shades.find((s) => s.id === state.compareShadeBId) : null;

  const cardCanvas = document.createElement('canvas');
  cardCanvas.width = 760;
  cardCanvas.height = 960;
  const c = cardCanvas.getContext('2d');

  // Warm ivory editorial background
  c.fillStyle = '#FAF6F2';
  c.fillRect(0, 0, 760, 960);

  c.strokeStyle = '#E7DBD3';
  c.lineWidth = 2;
  c.strokeRect(24, 24, 712, 912);

  // Header
  c.fillStyle = '#9E4747';
  c.font = '600 14px "Noto Sans TC", sans-serif';
  c.fillText('VELOURA · PERSONAL LIP SHADE ATELIER', 52, 68);
  c.fillStyle = '#2B2124';
  c.font = '700 28px "Noto Sans TC", sans-serif';
  c.fillText(`你的命定色彩：${state.currentAnalysis.season}`, 52, 108);

  // Draw current try-on portrait canvas
  c.save();
  c.beginPath();
  c.roundRect(52, 134, 656, 520, 18);
  c.clip();
  c.drawImage(canvas, 52, 134, 656, 520);
  c.restore();

  // Diagnosis pills
  c.fillStyle = '#F4ECE5';
  c.beginPath();
  c.roundRect(52, 676, 656, 86, 14);
  c.fill();

  c.fillStyle = '#6C5B5E';
  c.font = '500 14px "Noto Sans TC", sans-serif';
  c.fillText('膚色基調 / 明度', 76, 706);
  c.fillText('五官對比 / 唇型', 400, 706);
  c.fillStyle = '#2B2124';
  c.font = '700 18px "Noto Sans TC", sans-serif';
  c.fillText(`${state.currentAnalysis.undertoneLabel} · ${state.currentAnalysis.lightnessLabel}`, 76, 738);
  c.fillText(`${state.currentAnalysis.contrastLabel} · ${state.currentAnalysis.lipShapeLabel}`, 400, 738);

  // Selected shade(s)
  const drawShadeRow = (label, shade, y) => {
    if (!shade) return;
    c.fillStyle = '#FFFFFF';
    c.beginPath();
    c.roundRect(52, y, 656, 64, 12);
    c.fill();
    c.strokeStyle = '#E7DBD3';
    c.stroke();

    c.fillStyle = shade.hex;
    c.beginPath();
    c.arc(90, y + 32, 18, 0, Math.PI * 2);
    c.fill();

    c.fillStyle = '#2B2124';
    c.font = '700 17px "Noto Sans TC", sans-serif';
    c.fillText(`${label}${shade.name}`, 124, y + 29);
    c.fillStyle = '#6C5B5E';
    c.font = '400 13px "Noto Sans TC", sans-serif';
    c.fillText(`${shade.brand} · ${shade.finish} · ${shade.hex}`, 124, y + 50);
  };

  if (shadeB) {
    drawShadeRow('左唇 A｜', shadeA, 782);
    drawShadeRow('右唇 B｜', shadeB, 858);
  } else {
    drawShadeRow('試擦色號｜', shadeA, 792);
  }

  const link = document.createElement('a');
  link.download = 'veloura-lip-card.png';
  link.href = cardCanvas.toDataURL('image/png');
  link.click();
}

const pickGuideHint = document.getElementById('pick-guide-hint');

function setPickMode(mode) {
  state.pickMode = mode;
  document.querySelectorAll('.btn-chip[data-pick]').forEach((b) => b.classList.toggle('active', b.dataset.pick === mode));
  if (mode === 'cheek') {
    pickGuideHint.hidden = false;
    pickGuideHint.textContent = '請直接點擊上方照片中「受光均勻的臉頰區域」以重新採樣膚色，點完會自動切回一般預覽。';
  } else if (mode === 'lip') {
    pickGuideHint.hidden = false;
    pickGuideHint.textContent = '請直接點擊上方照片的「嘴唇中央」以重新定位試色位置，點完會自動切回一般預覽。';
  } else {
    pickGuideHint.hidden = true;
    pickGuideHint.textContent = '';
  }
}

document.querySelectorAll('.btn-chip[data-pick]').forEach((btn) => {
  btn.addEventListener('click', () => {
    setPickMode(btn.dataset.pick);
  });
});

canvas.addEventListener('click', async (e) => {
  if (!state.currentImage || state.pickMode === 'none') return;
  const rect = canvas.getBoundingClientRect();
  const x = ((e.clientX - rect.left) / rect.width) * canvas.width;
  const y = ((e.clientY - rect.top) / rect.height) * canvas.height;

  const options = {
    skipLandmarkDetection: true,
    keepSelection: true,
    manualCheek: state.pickMode === 'cheek' ? { x, y } : state.currentAnalysis?.cheekPoint,
    manualLip: state.pickMode === 'lip' ? { x, y } : state.currentAnalysis?.lipCenter
  };

  setPickMode('none');
  await runAnalysis(options);
});

// Catalog Filtering & Rendering
document.querySelectorAll('#undertone-filters .filter-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.undertoneFilter = btn.dataset.undertone;
    document.querySelectorAll('#undertone-filters .filter-pill').forEach((b) => b.classList.toggle('active', b === btn));
    renderCatalog();
  });
});

document.querySelectorAll('#occasion-filters .occasion-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.occasionFilter = btn.dataset.occasion;
    document.querySelectorAll('#occasion-filters .occasion-pill').forEach((b) => b.classList.toggle('active', b === btn));
    renderCatalog();
  });
});

document.getElementById('finish-filter').addEventListener('change', (e) => {
  state.finishFilter = e.target.value;
  renderCatalog();
});

document.getElementById('shade-search-input').addEventListener('input', (e) => {
  state.searchQuery = e.target.value.trim().toLowerCase();
  renderCatalog();
});

function undertoneLabel(u) {
  if (u === 'warm') return '暖調推薦';
  if (u === 'cool') return '冷調推薦';
  return '中性百搭';
}

function renderCatalog() {
  const filtered = state.shades.filter((s) => {
    if (state.undertoneFilter !== 'all' && s.undertone !== state.undertoneFilter) return false;
    if (state.occasionFilter !== 'all') {
      const occ = String(s.occasion || '');
      const keys = state.occasionFilter.split('|');
      if (!keys.some((k) => occ.includes(k))) return false;
    }
    if (state.finishFilter !== 'all' && s.finish !== state.finishFilter) return false;
    if (state.searchQuery) {
      const hay = `${s.name} ${s.brand} ${s.description} ${s.occasion}`.toLowerCase();
      if (!hay.includes(state.searchQuery)) return false;
    }
    return true;
  });

  catalogGrid.innerHTML = '';
  if (!state.cloudConnected && state.cloudError) {
    catalogGrid.innerHTML = `<p style="color:#8f2424; grid-column:1/-1;">無法讀取雲端色號資料庫：${escapeHtml(state.cloudError)}</p>`;
    return;
  }
  if (filtered.length === 0) {
    catalogGrid.innerHTML = '<p style="color:#6c5b5e;">找不到符合條件的口紅色號，請試著放寬篩選條件。</p>';
    return;
  }

  filtered.forEach((shade) => {
    const inBag = state.bagIds.includes(shade.id);
    const card = document.createElement('article');
    card.className = 'shade-card';
    card.innerHTML = `
      <div class="shade-banner" style="background:${shade.hex};">
        <span class="shade-hex-tag">${escapeHtml(shade.hex)}</span>
        <span class="shade-hex-tag">${escapeHtml(shade.finish)}</span>
      </div>
      <div class="shade-card-body">
        <span class="shade-brand">${escapeHtml(shade.brand)}</span>
        <h3>${escapeHtml(shade.name)}</h3>
        <div class="shade-tags">
          <span class="tag">${undertoneLabel(shade.undertone)}</span>
          <span class="tag">${escapeHtml(shade.season)}</span>
        </div>
        <p class="shade-desc">${escapeHtml(shade.description)}</p>
        <div class="shade-card-footer">
          <span class="shade-price">NT$ ${Number(shade.price).toLocaleString()}</span>
          <div class="shade-card-btns">
            <button type="button" class="btn btn-sm btn-outline try-on-btn">試色</button>
            <button type="button" class="btn btn-sm ${inBag ? 'btn-primary' : 'btn-ghost'} bag-toggle-btn">
              ${inBag ? '已收藏' : '收藏'}
            </button>
          </div>
        </div>
      </div>
    `;

    card.querySelector('.try-on-btn').addEventListener('click', () => {
      assignShadeSelection(shade.id);
      if (!state.currentImage) {
        // Auto load default sample so user can immediately preview the shade
        const dataUrl = createSamplePortraitDataUrl(shade.undertone === 'cool' ? 'cool-summer' : 'warm-autumn');
        loadPortraitFromSrc(dataUrl);
      } else {
        redrawCanvas();
        if (state.currentAnalysis) {
          renderDiagnosisUI(state.currentAnalysis, rankShadesForProfile(state.shades, state.currentAnalysis));
        }
      }
      document.getElementById('analyzer').scrollIntoView({ behavior: 'smooth' });
    });

    card.querySelector('.bag-toggle-btn').addEventListener('click', () => {
      toggleBagItem(shade.id);
    });

    catalogGrid.appendChild(card);
  });
}

// Bag Drawer
function toggleBagItem(id) {
  if (state.bagIds.includes(id)) {
    state.bagIds = state.bagIds.filter((item) => item !== id);
  } else {
    state.bagIds.push(id);
  }
  saveBag();
  renderBag();
  renderCatalog();
}

function renderBag() {
  const validItems = state.bagIds
    .map((id) => state.shades.find((s) => s.id === id))
    .filter(Boolean);
  bagCountEl.textContent = String(validItems.length);

  bagItemsEl.innerHTML = '';
  if (validItems.length === 0) {
    bagItemsEl.innerHTML = '<p style="color:#6c5b5e;">化妝包目前是空的，點擊色號卡片上的「收藏」即可加入。</p>';
    return;
  }

  validItems.forEach((shade) => {
    const item = document.createElement('div');
    item.className = 'bag-item';
    item.innerHTML = `
      <span class="table-swatch" style="background:${shade.hex};"></span>
      <div style="flex:1; min-width:0;">
        <strong style="display:block; font-size:0.9rem;">${escapeHtml(shade.name)}</strong>
        <small style="color:#6c5b5e;">${escapeHtml(shade.finish)} · NT$ ${shade.price}</small>
      </div>
      <button type="button" class="btn btn-sm btn-ghost">移除</button>
    `;
    item.querySelector('button').addEventListener('click', () => toggleBagItem(shade.id));
    bagItemsEl.appendChild(item);
  });
}

document.getElementById('open-bag-btn').addEventListener('click', () => {
  bagDrawer.hidden = false;
});
document.getElementById('close-bag-btn').addEventListener('click', () => {
  bagDrawer.hidden = true;
});
document.getElementById('bag-backdrop').addEventListener('click', () => {
  bagDrawer.hidden = true;
});

// Admin Cloud CRUD Operations
const shadeFormCard = document.getElementById('shade-form-card');
const shadeFormTitle = document.getElementById('shade-form-title');
const colorPicker = document.getElementById('form-color-picker');
const hexInput = document.getElementById('form-hex');
const cloudStatusBanner = document.getElementById('cloud-status-banner');
const saveShadeBtn = document.getElementById('save-shade-btn');
const refreshCloudBtn = document.getElementById('refresh-cloud-btn');
const resetShadesBtn = document.getElementById('reset-shades-btn');

function setCloudStatus(message, type = 'neutral') {
  cloudStatusBanner.textContent = message;
  cloudStatusBanner.classList.remove('is-ok', 'is-error');
  if (type === 'ok') cloudStatusBanner.classList.add('is-ok');
  if (type === 'error') cloudStatusBanner.classList.add('is-error');
}

async function apiRequest(url, options = {}) {
  const res = await fetch(url, {
    cache: 'no-store',
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {})
    }
  });
  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }
  if (!res.ok) {
    throw new Error(data?.error || `雲端 API 回應錯誤（HTTP ${res.status}）`);
  }
  return data;
}

async function syncShadesFromCloud(statusMsg = null) {
  setCloudStatus('正在從雲端資料庫同步最新色號…');
  try {
    const data = await apiRequest(API_SHADES_URL, { method: 'GET' });
    state.shades = Array.isArray(data.shades) ? data.shades : [];
    state.cloudConnected = true;
    state.cloudError = null;
    setCloudStatus(
      statusMsg || `已連線雲端資料庫（Neon Postgres），目前共 ${state.shades.length} 筆共用色號。`,
      'ok'
    );
    refreshAllViews();
  } catch (err) {
    state.cloudConnected = false;
    state.cloudError = err.message;
    setCloudStatus(`雲端資料庫連線失敗：${err.message}`, 'error');
    refreshAllViews();
  }
}

colorPicker.addEventListener('input', (e) => {
  hexInput.value = e.target.value.toUpperCase();
});
hexInput.addEventListener('input', (e) => {
  if (/^#[0-9A-Fa-f]{6}$/.test(e.target.value)) {
    colorPicker.value = e.target.value;
  }
});

document.getElementById('open-add-shade-btn').addEventListener('click', () => {
  openShadeForm();
});
document.getElementById('close-form-btn').addEventListener('click', () => {
  shadeFormCard.hidden = true;
});

const toggleAdminModeBtn = document.getElementById('toggle-admin-mode-btn');

function updateAdminModeUI() {
  document.querySelectorAll('.admin-only-ctrl').forEach((el) => {
    el.hidden = !state.adminEditMode;
  });
  if (!state.adminEditMode) {
    shadeFormCard.hidden = true;
    toggleAdminModeBtn.textContent = '開啟管理員編輯模式';
    toggleAdminModeBtn.classList.remove('btn-primary');
    toggleAdminModeBtn.classList.add('btn-outline');
  } else {
    toggleAdminModeBtn.textContent = '結束管理模式（返回唯讀）';
    toggleAdminModeBtn.classList.remove('btn-outline');
    toggleAdminModeBtn.classList.add('btn-primary');
  }
  renderAdminTable();
}

toggleAdminModeBtn.addEventListener('click', () => {
  state.adminEditMode = !state.adminEditMode;
  updateAdminModeUI();
});

refreshCloudBtn.addEventListener('click', () => {
  syncShadesFromCloud();
});

resetShadesBtn.addEventListener('click', async () => {
  if (!confirm('確定要將雲端資料庫還原為預設的 12 支精選口紅色號嗎？（所有裝置的自訂修改將被重置）')) return;
  resetShadesBtn.disabled = true;
  setCloudStatus('正在還原雲端預設色號庫…');
  try {
    const data = await apiRequest(`${API_SHADES_URL}?action=reset`, { method: 'DELETE' });
    state.shades = Array.isArray(data.shades) ? data.shades : [];
    state.cloudConnected = true;
    state.cloudError = null;
    setCloudStatus(`已還原雲端預設色號庫（共 ${state.shades.length} 筆）。`, 'ok');
    refreshAllViews();
  } catch (err) {
    setCloudStatus(`還原失敗（未更動資料）：${err.message}`, 'error');
  } finally {
    resetShadesBtn.disabled = false;
  }
});

function openShadeForm(shade = null) {
  shadeFormCard.hidden = false;
  if (shade) {
    shadeFormTitle.textContent = `編輯色號：${shade.name}`;
    document.getElementById('form-shade-id').value = shade.id;
    document.getElementById('form-brand').value = shade.brand;
    document.getElementById('form-name').value = shade.name;
    hexInput.value = shade.hex;
    colorPicker.value = shade.hex;
    document.getElementById('form-finish').value = shade.finish;
    document.getElementById('form-undertone').value = shade.undertone;
    document.getElementById('form-season').value = shade.season;
    document.getElementById('form-price').value = shade.price;
    document.getElementById('form-occasion').value = shade.occasion || '';
    document.getElementById('form-description').value = shade.description || '';
  } else {
    shadeFormTitle.textContent = '新增口紅色號';
    shadeFormCard.reset();
    document.getElementById('form-shade-id').value = '';
    hexInput.value = '#A64B4B';
    colorPicker.value = '#A64B4B';
  }
  shadeFormCard.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

shadeFormCard.addEventListener('submit', async (e) => {
  e.preventDefault();
  const id = document.getElementById('form-shade-id').value;
  const payload = {
    id: id || undefined,
    brand: document.getElementById('form-brand').value.trim(),
    name: document.getElementById('form-name').value.trim(),
    hex: hexInput.value.trim().toUpperCase(),
    finish: document.getElementById('form-finish').value,
    undertone: document.getElementById('form-undertone').value,
    season: document.getElementById('form-season').value,
    price: Number(document.getElementById('form-price').value) || 980,
    occasion: document.getElementById('form-occasion').value.trim() || '日常百搭',
    description: document.getElementById('form-description').value.trim() || '精選推薦色號。'
  };

  saveShadeBtn.disabled = true;
  saveShadeBtn.textContent = '儲存至雲端中…';

  try {
    await apiRequest(API_SHADES_URL, {
      method: id ? 'PUT' : 'POST',
      body: JSON.stringify(payload)
    });
    shadeFormCard.hidden = true;
    await syncShadesFromCloud(id ? `已更新「${payload.name}」並同步至雲端資料庫。` : `已新增「${payload.name}」並同步至雲端資料庫。`);
  } catch (err) {
    setCloudStatus(`儲存至雲端失敗（未更動資料）：${err.message}`, 'error');
  } finally {
    saveShadeBtn.disabled = false;
    saveShadeBtn.textContent = '儲存色號資料';
  }
});

function renderAdminTable() {
  adminTableBody.innerHTML = '';
  if (!state.cloudConnected && state.cloudError) {
    adminTableBody.innerHTML = `<tr><td colspan="${state.adminEditMode ? 6 : 5}" style="color:#8f2424;">雲端資料庫尚未就緒：${escapeHtml(state.cloudError)}</td></tr>`;
    return;
  }

  state.shades.forEach((shade) => {
    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td><div class="table-swatch" style="background:${shade.hex};" title="${escapeHtml(shade.hex)}"></div></td>
      <td>
        <strong>${escapeHtml(shade.name)}</strong><br />
        <small style="color:#6c5b5e;">${escapeHtml(shade.brand)} · ${escapeHtml(shade.hex)}</small>
      </td>
      <td>${escapeHtml(shade.finish)}</td>
      <td>${undertoneLabel(shade.undertone)} / ${escapeHtml(shade.season)}</td>
      <td>NT$ ${Number(shade.price).toLocaleString()}</td>
      ${
        state.adminEditMode
          ? `<td>
        <div class="table-actions">
          <button type="button" class="btn btn-sm btn-outline edit-btn">編輯</button>
          <button type="button" class="btn btn-sm btn-ghost delete-btn">刪除</button>
        </div>
      </td>`
          : ''
      }
    `;

    if (state.adminEditMode) {
      tr.querySelector('.edit-btn').addEventListener('click', () => openShadeForm(shade));
      tr.querySelector('.delete-btn').addEventListener('click', async () => {
        if (!confirm(`確定要從雲端資料庫刪除「${shade.name}」嗎？`)) return;
        const deleteBtn = tr.querySelector('.delete-btn');
        deleteBtn.disabled = true;
        try {
          await apiRequest(`${API_SHADES_URL}?id=${encodeURIComponent(shade.id)}`, { method: 'DELETE' });
          if (state.selectedShadeId === shade.id) state.selectedShadeId = null;
          if (state.compareShadeBId === shade.id) state.compareShadeBId = null;
          await syncShadesFromCloud(`已從雲端資料庫刪除「${shade.name}」。`);
        } catch (err) {
          deleteBtn.disabled = false;
          setCloudStatus(`刪除失敗（未更動資料）：${err.message}`, 'error');
        }
      });
    }

    adminTableBody.appendChild(tr);
  });
}

function refreshAllViews() {
  renderCatalog();
  renderAdminTable();
  renderBag();
  if (state.currentAnalysis) {
    const ranked = rankShadesForProfile(state.shades, state.currentAnalysis);
    renderDiagnosisUI(state.currentAnalysis, ranked);
    redrawCanvas();
  }
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

// Initial cloud load
syncShadesFromCloud();
