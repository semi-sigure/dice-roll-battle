// いつもの4人(ポーカーと同じメンバー)。色はメンバーごとに固定
export const MEMBERS = [
  { id: 'yoshiki', name: 'よしき', color: '#ff8a3d' },
  { id: 'monmemono', name: 'monmemono', color: '#4fb3ff' },
  { id: 'negi', name: 'ネギおじさん', color: '#6fdc7a' },
  { id: 'hiro', name: 'ひろ君', color: '#ff6fb5' },
];

export const memberById = (id) => MEMBERS.find((m) => m.id === id);

// 画像: 通常 / 勝ったとき(high) / 負けたとき(low)
export const memberImg = (id, mood = '') => `img/members/${id}${mood ? `_${mood}` : ''}.webp`;
