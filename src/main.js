import '@fontsource/be-vietnam-pro/400.css';
import '@fontsource/be-vietnam-pro/500.css';
import '@fontsource/be-vietnam-pro/600.css';
import '@fontsource/be-vietnam-pro/700.css';
import '@fontsource/be-vietnam-pro/800.css';
import '@fontsource/b612-mono/400.css';
import '@fontsource/b612-mono/700.css';
import './ui/style.css';
import { Game } from './game/game.js';

const fail = (msg) => {
  document.getElementById('loadText').textContent = msg;
};

try {
  const game = new Game(document.getElementById('view'));
  if (import.meta.env.DEV) window.game = game;
  game.load().catch((e) => {
    console.error(e);
    fail('Không tải được dữ liệu. Kiểm tra kết nối mạng rồi tải lại trang.');
  });
} catch (e) {
  console.error(e);
  fail('Trình duyệt này chưa bật WebGL 2. Hãy dùng Chrome, Edge hoặc Firefox mới và bật tăng tốc phần cứng.');
}
