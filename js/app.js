import { DEFAULT_SHADES } from './shades-data.js';
import {
  analyzeFaceFromCanvas,
  rankShadesForProfile,
  renderLipTryOn,
  createSamplePortraitDataUrl
} from './face-analyzer.js';

const STORAGE_SHADES_KEY = 'veloura_shades_v1';
const STORAGE_BAG_KEY = 'veloura_bag_v1';

const state = {
  shades: loadShades(),
  bagIds: loadBag(),
  currentImage: null,
  currentAnalysis: null,
  selectedShadeId: null,
  lipOpacity: 0.58,
  showOriginal: false,
  pickMode: 'none', // 'none' | 'cheek' | 'lip'
  undertoneFilter: 'all',
  finishFilter: 'all',
  searchQuery: '',
  cameraStream: null
};

function loadShades() {
  try {
    const raw = localStorage.getItem(STORAGE_SHADES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) return parsed;
    }
  } catch (e) {
    console.warn(e);
  }
  return structuredClone(DEFAULT_SHADES);
}

function saveShades() {
  localStorage.setItem(STORAGE_SHADES_KEY, JSON.stringify(state.shades));
}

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
const stopCamBtn = document.getElementById('stop-camera-btn');

startCamBtn.addEventListener('click', async () => {
  try {
    const stream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: 'user', width: { ideal: 720 }, height: { ideal: 540 } },
      audio: false
    });
    state.cameraStream = stream;
    videoEl.srcObject = stream;
    captureCamBtn.disabled = false;
    stopCamBtn.disabled = false;
    startCamBtn.disabled = true;
  } catch (err) {
    alert('無法開啟攝影機，請確認瀏覽器已允許鏡頭權限，或改用「上傳照片」／「試用範例人像」。');
  }
});

captureCamBtn.addEventListener('click', () => {
  if (!videoEl.videoWidth) return;
  const snap = document.createElement('canvas');
  snap.width = videoEl.videoWidth;
  snap.height = videoEl.videoHeight;
  const sCtx = snap.getContext('2d');
  // Mirror horizontally to match webcam preview
  sCtx.translate(snap.width, 0);
  sCtx.scale(-1, 1);
  sCtx.drawImage(videoEl, 0, 0);
  loadPortraitFromSrc(snap.toDataURL('image/png'));
});

stopCamBtn.addEventListener('click', stopCamera);

function stopCamera() {
  if (state.cameraStream) {
    state.cameraStream.getTracks().forEach((t) => t.stop());
    state.cameraStream = null;
  }
  videoEl.srcObject = null;
  captureCamBtn.disabled = true;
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

  loadingOverlay.hidden = true;
  manualAdjustBar.hidden = false;
  toggleBeforeAfterBtn.disabled = false;

  renderDiagnosisUI(analysis, ranked);
  redrawCanvas();
}

function redrawCanvas() {
  if (!state.currentImage) return;
  const activeShade = state.shades.find((s) => s.id === state.selectedShadeId) || null;
  renderLipTryOn(
    ctx,
    state.currentImage,
    state.currentAnalysis,
    activeShade,
    state.lipOpacity,
    state.showOriginal
  );
  updateTryOnToolbar(activeShade);
}

function updateTryOnToolbar(shade) {
  if (!shade) {
    tryonSwatch.style.background = '#f4ece5';
    tryonTitle.textContent = '尚未選擇試色口紅';
    tryonMeta.textContent = '分析完成後，點選右側推薦色號即可即時試唇';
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

  recommendedList.innerHTML = '';
  ranked.slice(0, 4).forEach(({ shade, matchScore, reason }) => {
    const card = document.createElement('div');
    card.className = `rec-card ${shade.id === state.selectedShadeId ? 'selected' : ''}`;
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
      state.selectedShadeId = shade.id;
      state.showOriginal = false;
      redrawCanvas();
      renderDiagnosisUI(analysis, ranked);
    });
    recommendedList.appendChild(card);
  });
}

// Try-on Sliders & Manual Sampling Pickers
opacityRange.addEventListener('input', (e) => {
  state.lipOpacity = Number(e.target.value) / 100;
  opacityValue.textContent = `${e.target.value}%`;
  redrawCanvas();
});

toggleBeforeAfterBtn.addEventListener('click', () => {
  state.showOriginal = !state.showOriginal;
  toggleBeforeAfterBtn.textContent = state.showOriginal ? '顯示試唇後效果' : '切換原圖對比';
  redrawCanvas();
});

document.querySelectorAll('.btn-chip[data-pick]').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.pickMode = btn.dataset.pick;
    document.querySelectorAll('.btn-chip[data-pick]').forEach((b) => b.classList.toggle('active', b === btn));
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

  await runAnalysis(options);
});

// Catalog Filtering & Rendering
document.querySelectorAll('.filter-pill').forEach((btn) => {
  btn.addEventListener('click', () => {
    state.undertoneFilter = btn.dataset.undertone;
    document.querySelectorAll('.filter-pill').forEach((b) => b.classList.toggle('active', b === btn));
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
    if (state.finishFilter !== 'all' && s.finish !== state.finishFilter) return false;
    if (state.searchQuery) {
      const hay = `${s.name} ${s.brand} ${s.description} ${s.occasion}`.toLowerCase();
      if (!hay.includes(state.searchQuery)) return false;
    }
    return true;
  });

  catalogGrid.innerHTML = '';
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
      state.selectedShadeId = shade.id;
      state.showOriginal = false;
      if (!state.currentImage) {
        // Auto load default sample so user can immediately preview the shade
        const dataUrl = createSamplePortraitDataUrl(shade.undertone === 'cool' ? 'cool-summer' : 'warm-autumn');
        loadPortraitFromSrc(dataUrl);
      } else {
        redrawCanvas();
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

// Admin CRUD Operations
const shadeFormCard = document.getElementById('shade-form-card');
const shadeFormTitle = document.getElementById('shade-form-title');
const colorPicker = document.getElementById('form-color-picker');
const hexInput = document.getElementById('form-hex');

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

document.getElementById('reset-shades-btn').addEventListener('click', () => {
  if (!confirm('確定要還原為預設的 12 支精選口紅色號嗎？（自訂修改將被重置）')) return;
  state.shades = structuredClone(DEFAULT_SHADES);
  saveShades();
  refreshAllViews();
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

shadeFormCard.addEventListener('submit', (e) => {
  e.preventDefault();
  const id = document.getElementById('form-shade-id').value;
  const payload = {
    id: id || `custom-${Date.now()}`,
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

  if (id) {
    state.shades = state.shades.map((s) => (s.id === id ? payload : s));
  } else {
    state.shades.unshift(payload);
  }

  saveShades();
  shadeFormCard.hidden = true;
  refreshAllViews();
});

function renderAdminTable() {
  adminTableBody.innerHTML = '';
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
      <td>
        <div class="table-actions">
          <button type="button" class="btn btn-sm btn-outline edit-btn">編輯</button>
          <button type="button" class="btn btn-sm btn-ghost delete-btn">刪除</button>
        </div>
      </td>
    `;

    tr.querySelector('.edit-btn').addEventListener('click', () => openShadeForm(shade));
    tr.querySelector('.delete-btn').addEventListener('click', () => {
      if (!confirm(`確定要刪除「${shade.name}」嗎？`)) return;
      state.shades = state.shades.filter((s) => s.id !== shade.id);
      if (state.selectedShadeId === shade.id) state.selectedShadeId = null;
      saveShades();
      refreshAllViews();
    });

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

// Initial render
refreshAllViews();
