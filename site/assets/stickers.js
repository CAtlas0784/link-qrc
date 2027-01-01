// สติกเกอร์ที่วาดขึ้นเองสำหรับเว็บนี้

const wrap = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48" width="384" height="384">${body}</svg>`;

export const STICKERS = [
  { id: 'heart', name: 'หัวใจ', svg: wrap('<path fill="#d6263c" d="M24 43C10 33 3 25.500 3 16.500 3 10 7.800 5 14 5c4.200 0 7.900 2.200 10 5.800C26.100 7.200 29.800 5 34 5c6.200 0 11 5 11 11.500C45 25.500 38 33 24 43z"/>') },
  { id: 'star', name: 'ดาว', svg: wrap('<path fill="#f0a500" d="M24 2.500l6.600 13.700 15.100 2.100-11 10.500 2.700 15L24 36.600l-13.400 7.200 2.700-15-11-10.500 15.100-2.100z"/>') },
  { id: 'smile', name: 'ยิ้ม', svg: wrap('<circle cx="24" cy="24" r="22" fill="#ffc933"/><circle cx="16.500" cy="19" r="3.200" fill="#3b2500"/><circle cx="31.500" cy="19" r="3.200" fill="#3b2500"/><path d="M13 28c2.500 6 6.300 9 11 9s8.500-3 11-9" fill="none" stroke="#3b2500" stroke-width="3.600" stroke-linecap="round"/>') },
  { id: 'cup', name: 'แก้วกาแฟ', svg: wrap('<path fill="#6b3f22" d="M5 17h30v14a11 11 0 0 1-11 11h-8A11 11 0 0 1 5 31z"/><path fill="none" stroke="#6b3f22" stroke-width="4" d="M35 21h3a5.500 5.500 0 0 1 0 11h-3.500"/><path fill="none" stroke="#a67c5b" stroke-width="3.400" stroke-linecap="round" d="M14 11c-2-3 2-4 0-7M25 11c-2-3 2-4 0-7"/>') },
  { id: 'shop', name: 'ร้านค้า', svg: wrap('<path fill="#1f7a55" d="M8 22h32v22H8z"/><path fill="#fff" d="M13 27h10v17H13zM27 27h9v9h-9z"/><path fill="#d6263c" d="M7 5h34l4 13a5.250 5.250 0 0 1-10.500 0 5.250 5.250 0 0 1-10.500 0 5.250 5.250 0 0 1-10.500 0A5.250 5.250 0 0 1 3 18z"/><path fill="#fff" d="M15.500 5h5.700L24 18a5.250 5.250 0 0 1-10.500 0zM32.500 5H41l4 13a5.250 5.250 0 0 1-10.500 0z" opacity=".9"/>') },
];
