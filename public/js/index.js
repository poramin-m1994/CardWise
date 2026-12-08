import { toggleDarkMode, applyTheme } from './theme.js';
import { loginUser } from './login-handler.js?v=2.0.0';

document.getElementById('loginForm').addEventListener('submit', loginUser);
document.getElementById('themeLabel').addEventListener('click', toggleDarkMode);

// โหลดธีมเมื่อเปิดหน้า
applyTheme();
