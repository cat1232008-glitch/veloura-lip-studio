// Color science & MediaPipe FaceLandmarker + deterministic fallback engine

let cachedLandmarker = null;
let landmarkerFailed = false;

async function getFaceLandmarker() {
  if (cachedLandmarker) return cachedLandmarker;
  if (landmarkerFailed) return null;

  try {
    const vision = await import('https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/vision_bundle.mjs');
    const filesetResolver = await vision.FilesetResolver.forVisionTasks(
      'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.14/wasm'
    );
    cachedLandmarker = await vision.FaceLandmarker.createFromOptions(filesetResolver, {
      baseOptions: {
        modelAssetPath:
          'https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task',
        delegate: 'GPU'
      },
      outputFaceBlendshapes: false,
      runningMode: 'IMAGE',
      numFaces: 1
    });
    return cachedLandmarker;
  } catch (err) {
    console.warn('MediaPipe FaceLandmarker unavailable, using local geometric fallback:', err);
    landmarkerFailed = true;
    return null;
  }
}

// Convert sRGB (0-255) to CIE L*a*b*
export function rgbToLab(r, g, b) {
  let sr = r / 255;
  let sg = g / 255;
  let sb = b / 255;

  sr = sr > 0.04045 ? Math.pow((sr + 0.055) / 1.055, 2.4) : sr / 12.92;
  sg = sg > 0.04045 ? Math.pow((sg + 0.055) / 1.055, 2.4) : sg / 12.92;
  sb = sb > 0.04045 ? Math.pow((sb + 0.055) / 1.055, 2.4) : sb / 12.92;

  const x = (sr * 0.4124 + sg * 0.3576 + sb * 0.1805) / 0.95047;
  const y = (sr * 0.2126 + sg * 0.7152 + sb * 0.0722) / 1.0;
  const z = (sr * 0.0193 + sg * 0.1192 + sb * 0.9505) / 1.08883;

  const f = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const fx = f(x);
  const fy = f(y);
  const fz = f(z);

  return {
    L: 116 * fy - 16,
    a: 500 * (fx - fy),
    b: 200 * (fy - fz)
  };
}

export function hexToRgb(hex) {
  const clean = hex.replace('#', '');
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255
  };
}

export function rgbToHex(r, g, b) {
  const toHex = (n) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function sampleRegionRgb(ctx, cx, cy, radius = 14) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const x0 = Math.max(0, Math.floor(cx - radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const rw = Math.min(w - x0, radius * 2);
  const rh = Math.min(h - y0, radius * 2);

  if (rw <= 0 || rh <= 0) return { r: 215, g: 175, b: 155 };

  const data = ctx.getImageData(x0, y0, rw, rh).data;
  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  let count = 0;

  for (let i = 0; i < data.length; i += 4) {
    if (data[i + 3] < 128) continue;
    rSum += data[i];
    gSum += data[i + 1];
    bSum += data[i + 2];
    count++;
  }

  if (!count) return { r: 215, g: 175, b: 155 };
  return {
    r: Math.round(rSum / count),
    g: Math.round(gSum / count),
    b: Math.round(bSum / count)
  };
}

// Outer lip indices for MediaPipe 478 FaceMesh
const OUTER_LIP_INDICES = [
  61, 185, 40, 39, 37, 0, 267, 269, 270, 409, 291,
  375, 321, 405, 314, 17, 84, 181, 91, 146
];

const INNER_LIP_INDICES = [
  78, 191, 80, 81, 82, 13, 312, 311, 310, 415, 308,
  324, 318, 402, 317, 14, 87, 178, 88, 95
];

export async function analyzeFaceFromCanvas(ctx, options = {}) {
  const width = ctx.canvas.width;
  const height = ctx.canvas.height;

  let cheekPoint = options.manualCheek || { x: width * 0.36, y: height * 0.52 };
  let cheekPointRight = { x: width * 0.64, y: height * 0.52 };
  let lipCenter = options.manualLip || { x: width * 0.5, y: height * 0.68 };
  let hairPoint = { x: width * 0.5, y: height * 0.14 };
  let outerLipPolygon = null;
  let innerLipPolygon = null;
  let engineLabel = '幾何五官採樣引擎';

  if (!options.skipLandmarkDetection) {
    const landmarker = await getFaceLandmarker();
    if (landmarker) {
      try {
        const result = landmarker.detect(ctx.canvas);
        if (result?.faceLandmarks?.length > 0) {
          const lm = result.faceLandmarks[0];
          // Landmarks: 205 (left cheek), 425 (right cheek), 13/14 (lip center), 10 (forehead/hair boundary)
          cheekPoint = { x: lm[205].x * width, y: lm[205].y * height };
          cheekPointRight = { x: lm[425].x * width, y: lm[425].y * height };
          lipCenter = {
            x: ((lm[13].x + lm[14].x) / 2) * width,
            y: ((lm[13].y + lm[14].y) / 2) * height
          };
          hairPoint = { x: lm[10].x * width, y: Math.max(12, (lm[10].y - 0.1) * height) };
          outerLipPolygon = OUTER_LIP_INDICES.map((idx) => ({
            x: lm[idx].x * width,
            y: lm[idx].y * height
          }));
          innerLipPolygon = INNER_LIP_INDICES.map((idx) => ({
            x: lm[idx].x * width,
            y: lm[idx].y * height
          }));
          engineLabel = 'MediaPipe 478點臉孔偵測';
        }
      } catch (err) {
        console.warn('Landmark detection failed on this image:', err);
      }
    }
  }

  // Fallback oval lip polygon if landmarks not found
  if (!outerLipPolygon) {
    const rx = width * 0.085;
    const ry = height * 0.032;
    outerLipPolygon = [
      { x: lipCenter.x - rx, y: lipCenter.y },
      { x: lipCenter.x - rx * 0.45, y: lipCenter.y - ry * 0.9 },
      { x: lipCenter.x, y: lipCenter.y - ry * 0.55 },
      { x: lipCenter.x + rx * 0.45, y: lipCenter.y - ry * 0.9 },
      { x: lipCenter.x + rx, y: lipCenter.y },
      { x: lipCenter.x + rx * 0.55, y: lipCenter.y + ry },
      { x: lipCenter.x, y: lipCenter.y + ry * 1.15 },
      { x: lipCenter.x - rx * 0.55, y: lipCenter.y + ry }
    ];
  }

  const leftSkin = sampleRegionRgb(ctx, cheekPoint.x, cheekPoint.y, 12);
  const rightSkin = options.manualCheek
    ? leftSkin
    : sampleRegionRgb(ctx, cheekPointRight.x, cheekPointRight.y, 12);

  const skinRgb = {
    r: Math.round((leftSkin.r + rightSkin.r) / 2),
    g: Math.round((leftSkin.g + rightSkin.g) / 2),
    b: Math.round((leftSkin.b + rightSkin.b) / 2)
  };
  const lipRgb = sampleRegionRgb(ctx, lipCenter.x, lipCenter.y, 8);
  const hairRgb = sampleRegionRgb(ctx, hairPoint.x, hairPoint.y, 12);

  const skinLab = rgbToLab(skinRgb.r, skinRgb.g, skinRgb.b);
  const hairLab = rgbToLab(hairRgb.r, hairRgb.g, hairRgb.b);

  // Undertone logic: compare yellow axis (b*) vs pink/red axis (a*)
  const warmCoolScore = skinLab.b - skinLab.a * 1.15;
  let undertone = 'neutral';
  let undertoneLabel = '中性調和肌 Neutral';
  if (warmCoolScore >= 8.5) {
    undertone = 'warm';
    undertoneLabel = '暖黃調 Warm';
  } else if (warmCoolScore <= 2.5) {
    undertone = 'cool';
    undertoneLabel = '冷粉調 Cool';
  }

  // Lightness classification
  let lightnessLevel = 'medium';
  let lightnessLabel = '自然柔和肌';
  if (skinLab.L >= 71) {
    lightnessLevel = 'fair';
    lightnessLabel = '白皙透亮肌';
  } else if (skinLab.L < 58) {
    lightnessLevel = 'deep';
    lightnessLabel = '健康小麥肌';
  }

  // Contrast between hair/brow and skin
  const contrastDelta = Math.abs(skinLab.L - hairLab.L);
  let contrastLevel = 'medium';
  let contrastLabel = '中等柔和對比';
  if (contrastDelta >= 38) {
    contrastLevel = 'high';
    contrastLabel = '高明暗對比';
  } else if (contrastDelta < 22) {
    contrastLevel = 'low';
    contrastLabel = '低對比柔霧感';
  }

  // Determine Personal Color Season
  let season = '春暖型';
  let summary = '';
  let plainGuide = '';

  if (undertone === 'warm') {
    if (lightnessLevel === 'fair' && contrastLevel !== 'high') {
      season = '春暖型';
      summary = '你的膚色帶有清透的暖黃基調與較高明度，蜜桃珊瑚、白桃烏龍等明亮水光色能讓你看起來格外有朝氣。';
      plainGuide = '推薦色系：蜜桃奶茶、珊瑚橘粉｜建議避開：暗沉紫調｜妝容搭配：淺杏桃腮紅＋透明感眼妝';
    } else {
      season = '秋濃型';
      summary = '你的膚色屬於溫暖沉穩的暖調肌，焦糖海鹽、暖陽肉桂與復古磚紅等帶暖棕底色的唇膏最能顯白提氣色。';
      plainGuide = '推薦色系：焦糖海鹽、暖磚紅、肉桂棕｜建議避開：螢光桃紅｜妝容搭配：暖大地眼影＋烤奶橘腮紅';
    }
  } else if (undertone === 'cool') {
    if (contrastLevel === 'high' || lightnessLevel === 'deep') {
      season = '冬淨型';
      summary = '你的膚色偏冷調且五官明暗對比鮮明，藍調覆盆子、冰釀櫻桃與酒紅等高顯色唇彩能襯托出高級五官立體度。';
      plainGuide = '推薦色系：冷調櫻桃紅、莓果酒紅｜建議避開：偏黃土橘色｜妝容搭配：乾淨眼線＋清透莓果腮紅';
    } else {
      season = '夏柔型';
      summary = '你的膚色屬於柔美的冷調肌，帶有微紫粉的無花果色、煙燻玫瑰與茶凍水光色能柔和提亮而不顯突兀。';
      plainGuide = '推薦色系：乾燥玫瑰、無花果粉、玫瑰茶｜建議避開：螢光亮橘色｜妝容搭配：粉藕色眼影＋柔霧粉腮紅';
    }
  } else {
    if (lightnessLevel === 'fair') {
      season = '夏柔型';
      summary = '你的中性膚色容錯率非常高！煙燻玫瑰、粉霧牡丹與茶凍玫瑰色都能自然融入原生唇色，打造不費力的精緻妝感。';
      plainGuide = '推薦色系：乾燥玫瑰、牡丹粉、茶凍色｜建議避開：過深黑紫調｜妝容搭配：玫瑰大地盤＋裸粉腮紅';
    } else {
      season = '春暖型';
      summary = '你擁有平衡的中性暖調肌膚，不論是氣質乾燥玫瑰、焦糖海鹽或日常蜜桃裸色都非常襯膚，可依穿搭場合自由切換。';
      plainGuide = '推薦色系：焦糖海鹽、煙燻玫瑰、白桃奶茶｜建議避開：過冷螢光粉｜妝容搭配：奶茶色眼影＋自然杏粉腮紅';
    }
  }

  // Compute lip aspect ratio from outer polygon for shape recommendation
  const xs = outerLipPolygon.map((p) => p.x);
  const ys = outerLipPolygon.map((p) => p.y);
  const lipWidth = Math.max(1, Math.max(...xs) - Math.min(...xs));
  const lipHeight = Math.max(1, Math.max(...ys) - Math.min(...ys));
  const lipRatio = lipHeight / lipWidth;

  let lipShapeLabel = '平衡標準唇型';
  let lipShapeTip = '上下唇比例勻稱，絲絨霧面或水光鏡面皆能自然駕馭；可沿唇峰輕輕勾勒，讓輪廓更立體精緻。';
  if (lipRatio < 0.28) {
    lipShapeLabel = '精緻薄唇型';
    lipShapeTip = '建議優先挑選「水光鏡面」或柔緞微光質地，上妝時可向外微暈染約 1mm 並加強下唇中央光澤，瞬間提升飽滿立體度。';
  } else if (lipRatio > 0.37) {
    lipShapeLabel = '豐潤立體唇型';
    lipShapeTip = '雙唇原生存在感強，推薦「絲絨霧面」或由內往外漸層的暈染畫法，能讓焦點更高級耐看、不顯厚重。';
  }

  return {
    skinRgb,
    skinHex: rgbToHex(skinRgb.r, skinRgb.g, skinRgb.b),
    lipRgb,
    lipHex: rgbToHex(lipRgb.r, lipRgb.g, lipRgb.b),
    skinLab,
    undertone,
    undertoneLabel,
    lightnessLevel,
    lightnessLabel,
    contrastLevel,
    contrastLabel,
    season,
    summary,
    plainGuide,
    lipShapeLabel,
    lipShapeTip,
    engineLabel,
    cheekPoint,
    lipCenter,
    outerLipPolygon,
    innerLipPolygon
  };
}

// Score & rank lipstick shades against diagnosis
export function rankShadesForProfile(shades, profile) {
  return shades
    .map((shade) => {
      let score = 72;
      const reasons = [];

      if (shade.undertone === profile.undertone) {
        score += 18;
        reasons.push(`與你的${profile.undertoneLabel}基調高度契合`);
      } else if (shade.undertone === 'neutral' || profile.undertone === 'neutral') {
        score += 12;
        reasons.push('中性調配方能自然修飾氣色');
      } else {
        score -= 8;
      }

      if (shade.season === profile.season) {
        score += 8;
        reasons.push(`專為「${profile.season}」設計的調和色`);
      }

      const shadeLab = rgbToLab(...Object.values(hexToRgb(shade.hex)));
      if (profile.contrastLevel === 'high' && shadeLab.L < 48) {
        score += 4;
        reasons.push('濃郁飽和度撐得起你的五官對比');
      } else if (profile.lightnessLevel === 'fair' && shadeLab.L >= 46) {
        score += 4;
        reasons.push('輕盈明度不會讓白皙膚色顯得沉重');
      } else if (profile.lightnessLevel === 'deep' && shadeLab.L < 55) {
        score += 4;
        reasons.push('深邃顯色度在健康膚色上依然亮眼');
      }

      const clampedScore = Math.min(98, Math.max(60, score));
      return {
        shade,
        matchScore: clampedScore,
        reason: reasons.length > 0 ? reasons.join('，') + '。' : shade.description
      };
    })
    .sort((a, b) => b.matchScore - a.matchScore);
}

function paintLipShade(ctx, analysis, shade, opacity, clipRect = null) {
  if (!shade || !analysis.outerLipPolygon || analysis.outerLipPolygon.length < 3) return;
  ctx.save();

  if (clipRect) {
    ctx.beginPath();
    ctx.rect(clipRect.x, clipRect.y, clipRect.w, clipRect.h);
    ctx.clip();
  }

  // Soft feathered lip path
  ctx.beginPath();
  analysis.outerLipPolygon.forEach((pt, idx) => {
    if (idx === 0) ctx.moveTo(pt.x, pt.y);
    else ctx.lineTo(pt.x, pt.y);
  });
  ctx.closePath();

  // Subtract inner mouth gap if detected
  if (analysis.innerLipPolygon?.length >= 3) {
    ctx.moveTo(analysis.innerLipPolygon[0].x, analysis.innerLipPolygon[0].y);
    for (let i = analysis.innerLipPolygon.length - 1; i >= 0; i--) {
      ctx.lineTo(analysis.innerLipPolygon[i].x, analysis.innerLipPolygon[i].y);
    }
    ctx.closePath();
  }

  ctx.filter = 'blur(2.5px)';
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = opacity * 0.85;
  ctx.fillStyle = shade.hex;
  ctx.fill('evenodd');

  ctx.globalCompositeOperation = 'source-over';
  ctx.globalAlpha = opacity * 0.48;
  ctx.fillStyle = shade.hex;
  ctx.fill('evenodd');

  // Glossy highlight for glossy shades
  if (shade.finish === '水光鏡面') {
    ctx.filter = 'blur(1.5px)';
    ctx.globalAlpha = 0.28;
    ctx.fillStyle = '#FFFFFF';
    ctx.beginPath();
    ctx.ellipse(analysis.lipCenter.x, analysis.lipCenter.y + 8, 16, 4, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

// Draw virtual lipstick overlay onto canvas (supports single shade or A/B split compare)
export function renderLipTryOn(
  ctx,
  sourceImage,
  analysis,
  shade,
  opacity = 0.58,
  showOriginal = false,
  compareShadeB = null
) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  ctx.clearRect(0, 0, w, h);

  // Draw letterboxed / cover-fit source image
  const imgRatio = sourceImage.width / sourceImage.height;
  const canvasRatio = w / h;
  let drawW = w;
  let drawH = h;
  let offsetX = 0;
  let offsetY = 0;

  if (imgRatio > canvasRatio) {
    drawH = w / imgRatio;
    offsetY = (h - drawH) / 2;
  } else {
    drawW = h * imgRatio;
    offsetX = (w - drawW) / 2;
  }

  ctx.fillStyle = '#F4ECE5';
  ctx.fillRect(0, 0, w, h);
  ctx.drawImage(sourceImage, offsetX, offsetY, drawW, drawH);

  if (!analysis) return;

  if (!showOriginal && shade) {
    if (compareShadeB) {
      const splitX = analysis.lipCenter.x;
      paintLipShade(ctx, analysis, shade, opacity, { x: 0, y: 0, w: splitX, h });
      paintLipShade(ctx, analysis, compareShadeB, opacity, { x: splitX, y: 0, w: w - splitX, h });

      // Crisp split-compare divider & subtle corner tags
      ctx.save();
      ctx.strokeStyle = 'rgba(255,255,255,0.88)';
      ctx.setLineDash([4, 4]);
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(splitX, analysis.lipCenter.y - 38);
      ctx.lineTo(splitX, analysis.lipCenter.y + 42);
      ctx.stroke();

      ctx.setLineDash([]);
      ctx.font = '600 12px "Noto Sans TC", sans-serif';
      const drawBadge = (label, color, x, align) => {
        ctx.fillStyle = 'rgba(43,33,36,0.78)';
        const padX = 10;
        const textW = ctx.measureText(label).width + 26;
        const boxX = align === 'left' ? x : x - textW;
        ctx.beginPath();
        ctx.roundRect(boxX, h - 38, textW, 24, 12);
        ctx.fill();
        ctx.fillStyle = color;
        ctx.beginPath();
        ctx.arc(boxX + 12, h - 26, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#FFFFFF';
        ctx.fillText(label, boxX + padX + 12, h - 22);
      };
      drawBadge(`A ${shade.name.split(' ')[0]}`, shade.hex, 14, 'left');
      drawBadge(`B ${compareShadeB.name.split(' ')[0]}`, compareShadeB.hex, w - 14, 'right');
      ctx.restore();
    } else {
      paintLipShade(ctx, analysis, shade, opacity);
    }
  }

  // Subtle sampling indicators so user understands where AI measured
  ctx.save();
  ctx.strokeStyle = 'rgba(255,255,255,0.85)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(analysis.cheekPoint.x, analysis.cheekPoint.y, 7, 0, Math.PI * 2);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(analysis.lipCenter.x, analysis.lipCenter.y, 5, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();
}

// Generate clean editorial sample portraits procedurally on an offscreen canvas
export function createSamplePortraitDataUrl(presetKey) {
  const presets = {
    'warm-autumn': {
      bg: '#EFE4D8',
      skin: '#E0AC7C',
      skinShadow: '#C78F5E',
      hair: '#3B2820',
      lip: '#C27E6F',
      blush: 'rgba(210, 138, 82, 0.16)'
    },
    'cool-summer': {
      bg: '#ECE6EA',
      skin: '#F0D0D5',
      skinShadow: '#DEBAC2',
      hair: '#4A3B42',
      lip: '#CE8C95',
      blush: 'rgba(222, 138, 165, 0.2)'
    },
    'neutral-spring': {
      bg: '#F3ECE4',
      skin: '#E8BEA5',
      skinShadow: '#D6A489',
      hair: '#5A3E32',
      lip: '#D08B81',
      blush: 'rgba(220, 140, 120, 0.16)'
    },
    'deep-winter': {
      bg: '#E8E2DF',
      skin: '#B58378',
      skinShadow: '#9A6960',
      hair: '#1D1719',
      lip: '#9B5B5E',
      blush: 'rgba(185, 92, 112, 0.2)'
    }
  };

  const p = presets[presetKey] || presets['warm-autumn'];
  const c = document.createElement('canvas');
  c.width = 540;
  c.height = 540;
  const ctx = c.getContext('2d');

  // Background
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, 540, 540);

  // Back hair silhouette
  ctx.fillStyle = p.hair;
  ctx.beginPath();
  ctx.ellipse(270, 240, 155, 200, 0, 0, Math.PI * 2);
  ctx.fill();

  // Neck & shoulders
  ctx.fillStyle = p.skinShadow;
  ctx.fillRect(232, 355, 76, 90);
  ctx.fillStyle = '#FAF6F2';
  ctx.beginPath();
  ctx.ellipse(270, 505, 175, 95, 0, Math.PI, 0);
  ctx.fill();

  // Face oval
  const grad = ctx.createRadialGradient(255, 235, 30, 270, 260, 150);
  grad.addColorStop(0, p.skin);
  grad.addColorStop(1, p.skinShadow);
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.ellipse(270, 255, 118, 148, 0, 0, Math.PI * 2);
  ctx.fill();

  // Soft cheeks
  ctx.fillStyle = p.blush;
  ctx.beginPath();
  ctx.ellipse(202, 290, 28, 18, 0, 0, Math.PI * 2);
  ctx.ellipse(338, 290, 28, 18, 0, 0, Math.PI * 2);
  ctx.fill();

  // Brows
  ctx.strokeStyle = p.hair;
  ctx.lineWidth = 4.5;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(192, 214);
  ctx.quadraticCurveTo(216, 203, 242, 212);
  ctx.moveTo(298, 212);
  ctx.quadraticCurveTo(324, 203, 348, 214);
  ctx.stroke();

  // Eyes
  ctx.fillStyle = '#2B2124';
  ctx.beginPath();
  ctx.ellipse(217, 238, 11, 7, 0, 0, Math.PI * 2);
  ctx.ellipse(323, 238, 11, 7, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#FFFFFF';
  ctx.beginPath();
  ctx.arc(220, 236, 2.5, 0, Math.PI * 2);
  ctx.arc(326, 236, 2.5, 0, Math.PI * 2);
  ctx.fill();

  // Subtle nose bridge
  ctx.strokeStyle = 'rgba(110, 70, 55, 0.25)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.moveTo(270, 242);
  ctx.quadraticCurveTo(266, 286, 274, 298);
  ctx.stroke();

  // Natural Lips
  ctx.fillStyle = p.lip;
  ctx.beginPath();
  ctx.moveTo(226, 355);
  ctx.quadraticCurveTo(248, 336, 270, 344);
  ctx.quadraticCurveTo(292, 336, 314, 355);
  ctx.quadraticCurveTo(270, 378, 226, 355);
  ctx.closePath();
  ctx.fill();

  // Hair bangs framing face
  ctx.fillStyle = p.hair;
  ctx.beginPath();
  ctx.moveTo(145, 225);
  ctx.quadraticCurveTo(175, 112, 270, 108);
  ctx.quadraticCurveTo(365, 112, 395, 225);
  ctx.quadraticCurveTo(365, 155, 270, 148);
  ctx.quadraticCurveTo(175, 155, 145, 225);
  ctx.closePath();
  ctx.fill();

  return c.toDataURL('image/png');
}
