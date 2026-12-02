/**
 * 고민 리포트 맨 위 '전체 묶음' 카드를 누르면 — 신년운세 칸을 펼치고, 그 칸의 결제 창이 '전부 구매하기'를 바로 연다.
 * 결제 칸(ui/Premium.tsx)은 나중에 불러오는 묶음이라, 눌렀다는 표시만 여기 남겨 두고 그 칸이 그려질 때 읽어 간다.
 */
let wanted = false;

export function requestBuyAll(): void {
  wanted = true;
  window.dispatchEvent(new Event('mg-buy-all'));
}

/** 표시를 읽고 지운다 (한 번 누르면 한 번만 연다) */
export function takeBuyAll(): boolean {
  const w = wanted;
  wanted = false;
  return w;
}

export const buyAllWanted = () => wanted;
