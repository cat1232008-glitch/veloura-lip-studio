const DEFAULT_SHADES = [
  {
    id: 'veloura-101',
    brand: 'VELOURA Atelier',
    name: '#101 煙燻玫瑰 Rosewood Muse',
    hex: '#A64B4B',
    finish: '絲絨霧面',
    undertone: 'neutral',
    season: '夏柔型',
    price: 980,
    occasion: '日常通勤・氣質約會',
    description: '帶有一點乾燥木質調的豆沙玫瑰色，不挑膚色、黃皮冷皮皆能自然提亮好氣色。'
  },
  {
    id: 'veloura-104',
    brand: 'VELOURA Atelier',
    name: '#104 暖陽肉桂 Cinnamon Suede',
    hex: '#B85A43',
    finish: '絲絨霧面',
    undertone: 'warm',
    season: '秋濃型',
    price: 980,
    occasion: '秋冬穿搭・質感聚會',
    description: '融合焦糖與赤陶橘的溫暖土橘色，能有效中和亞洲暖黃膚色，營造高級復古感。'
  },
  {
    id: 'veloura-202',
    brand: 'VELOURA Dew',
    name: '#202 白桃烏龍 Peach Oolong',
    hex: '#D67D6B',
    finish: '水光鏡面',
    undertone: 'warm',
    season: '春暖型',
    price: 920,
    occasion: '早八偽素顏・校園日常',
    description: '清透蜜桃奶茶調，水光玻璃唇妝效讓雙唇更顯飽滿減齡，淡妝或素顏都很好駕馭。'
  },
  {
    id: 'veloura-305',
    brand: 'VELOURA Velvet',
    name: '#305 絲絨莓果 Berry Mulberry',
    hex: '#8C3147',
    finish: '絲絨霧面',
    undertone: 'cool',
    season: '冬淨型',
    price: 1050,
    occasion: '重要簡報・晚宴派對',
    description: '飽和度恰到好處的藍調覆盆子紅，薄擦顯嫩、厚塗極具氣場，冷白肌與高對比五官必收。'
  },
  {
    id: 'veloura-108',
    brand: 'VELOURA Satin',
    name: '#108 柔霧無花果 Fig Whisper',
    hex: '#B8646E',
    finish: '柔緞微光',
    undertone: 'cool',
    season: '夏柔型',
    price: 960,
    occasion: '約會・咖啡廳拍照',
    description: '溫柔的紫調無花果粉色，保留柔緞微光質感，讓冷調與淺橄欖膚色顯得清透柔和。'
  },
  {
    id: 'veloura-209',
    brand: 'VELOURA Dew',
    name: '#209 冰釀櫻桃 Iced Cherry',
    hex: '#B32E43',
    finish: '水光鏡面',
    undertone: 'cool',
    season: '冬淨型',
    price: 950,
    occasion: '逛街・亮眼造型',
    description: '清透顯白的冷調櫻桃紅，水亮妝效減少深紅色的距離感，讓牙齒與膚色看起來更淨白。'
  },
  {
    id: 'veloura-112',
    brand: 'VELOURA Atelier',
    name: '#112 杏仁烤奶 Roasted Almond',
    hex: '#C47760',
    finish: '柔緞微光',
    undertone: 'warm',
    season: '秋濃型',
    price: 980,
    occasion: '面試・極簡法式風',
    description: '低飽和裸杏棕調，完美襯托自然或健康小麥膚色，搭配大地色眼影展現俐落知性。'
  },
  {
    id: 'veloura-215',
    brand: 'VELOURA Dew',
    name: '#215 珊瑚微醺 Coral Spritz',
    hex: '#DF6E5D',
    finish: '水光鏡面',
    undertone: 'warm',
    season: '春暖型',
    price: 920,
    occasion: '出遊・春夏陽光妝容',
    description: '明媚活潑的西柚珊瑚色，賦予春暖肌滿滿元氣與立體光澤，拍照非常上鏡。'
  },
  {
    id: 'veloura-310',
    brand: 'VELOURA Velvet',
    name: '#310 復古磚紅 Terracotta Red',
    hex: '#9E382E',
    finish: '絲絨霧面',
    undertone: 'warm',
    season: '秋濃型',
    price: 1050,
    occasion: '正式場合・大衣穿搭',
    description: '不帶螢光感的暖磚紅色，比正紅更柔和耐看，極致顯白且能提升整體妝容質感。'
  },
  {
    id: 'veloura-116',
    brand: 'VELOURA Satin',
    name: '#116 粉霧牡丹 Peony Cashmere',
    hex: '#CA7A83',
    finish: '柔緞微光',
    undertone: 'neutral',
    season: '春暖型',
    price: 960,
    occasion: '日常上班・甜美約會',
    description: '中性調乾燥牡丹粉，在甜美與優雅間取得平衡，適合追求自然紅潤氣色的初學者。'
  },
  {
    id: 'veloura-318',
    brand: 'VELOURA Velvet',
    name: '#318 勃艮第酒紅 Bordeaux Silk',
    hex: '#6E2232',
    finish: '絲絨霧面',
    undertone: 'cool',
    season: '冬淨型',
    price: 1080,
    occasion: '夜間活動・時尚造型',
    description: '深邃迷人的冷調酒紅色，高對比五官與冷調深膚色擦上後格外有高級編輯感。'
  },
  {
    id: 'veloura-220',
    brand: 'VELOURA Dew',
    name: '#220 玫瑰茶凍 Rose Tea Jelly',
    hex: '#B55B65',
    finish: '水光鏡面',
    undertone: 'neutral',
    season: '夏柔型',
    price: 920,
    occasion: '日常百搭・補妝首選',
    description: '介於紅棕與玫瑰之間的透明茶色，幾乎不挑膚色與場合，淡塗即可提振精神。'
  }
];

module.exports = { DEFAULT_SHADES };
