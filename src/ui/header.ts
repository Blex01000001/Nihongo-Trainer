import type { Session } from '../state/session';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => document.getElementById(id) as T;

/** 標題列的登入狀態與同步提示；沒有設定 Firebase 時整塊隱藏，畫面與原版相同 */
export function mountHeader(session: Session): void {
  const render = () => {
    const st = session.getState();
    $('auth').hidden = !st.available;
    $('signInBtn').hidden = !!st.user;
    $('userBox').hidden = !st.user;
    if (st.user) {
      $('userName').textContent = st.user.name;
      $('userName').title = st.user.name;
      const img = $<HTMLImageElement>('avatar');
      if (st.user.photoURL) {
        img.src = st.user.photoURL;
        img.hidden = false;
      } else img.hidden = true;
    }
    const offline = !!st.user && !navigator.onLine;
    const msg = st.error
      ? st.error
      : offline
        ? '離線中：紀錄會先存在這台裝置，連線後自動同步'
        : st.loading
          ? '正在載入雲端紀錄…'
          : st.merging
            ? '正在把本機紀錄合併到雲端…'
            : '';
    $('syncMsg').textContent = msg;
    $('syncMsg').className = 'muted sync-msg' + (st.error ? ' error' : '');
    $('syncMsg').hidden = !msg;
  };
  session.subscribe(render);
  window.addEventListener('online', render);
  window.addEventListener('offline', render);
  $('avatar').addEventListener('error', () => ($('avatar').hidden = true));
  $('signInBtn').addEventListener('click', () => void session.signIn());
  $('signOutBtn').addEventListener('click', () => void session.signOut());
  render();
}
