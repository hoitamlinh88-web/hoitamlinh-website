import { supabase } from './supabase-client.js';
import { destinationForRole, getAccess } from './auth.js';

const form = document.querySelector('#auth-form');
const modeButton = document.querySelector('#auth-mode-toggle');
const submitButton = document.querySelector('#auth-submit');
const heading = document.querySelector('#auth-heading');
const description = document.querySelector('#auth-description');
const displayNameRow = document.querySelector('#display-name-row');
const status = document.querySelector('#auth-status');
const forgotLink = document.querySelector('#forgot-password');
const SITE = window.location.origin;
let mode = 'login';

// Go back to the page that sent people here (e.g. a post they want to comment on).
function afterLogin(role) {
  const next = new URLSearchParams(window.location.search).get('next') || '';
  const safe = /^[a-z0-9-]+\.html(\?[^#]*)?$/i.test(next) && !/^dang-nhap\.html/i.test(next);
  return safe && (role !== 'member' || !/^(admin|dang-bai)/i.test(next)) ? next : destinationForRole(role);
}

const showStatus = (message, type = '') => {
  status.textContent = message;
  status.className = `auth-status ${type}`;
  status.hidden = false;
};

const setBusy = busy => {
  submitButton.disabled = busy;
  modeButton.disabled = busy;
  submitButton.textContent = busy ? 'Đang xử lý...' : { login: 'Đăng nhập', signup: 'Tạo tài khoản', reset: 'Lưu mật khẩu mới' }[mode];
};

modeButton.addEventListener('click', () => {
  mode = mode === 'login' ? 'signup' : 'login';
  const signup = mode === 'signup';
  heading.textContent = signup ? 'Tạo tài khoản hội viên' : 'Thông tin đăng nhập';
  description.textContent = signup
    ? 'Tài khoản mới được tạo với quyền hội viên. Quản trị viên sẽ cấp quyền Monitor khi cần đăng bài.'
    : 'Vui lòng nhập tài khoản được cấp để tiếp tục.';
  displayNameRow.hidden = !signup;
  submitButton.textContent = signup ? 'Tạo tài khoản' : 'Đăng nhập';
  modeButton.textContent = signup ? 'Quay lại đăng nhập' : 'Tạo tài khoản mới';
  status.hidden = true;
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (mode === 'reset') return saveNewPassword();
  const email = form.email.value.trim();
  const password = form.password.value;
  const displayName = form.display_name.value.trim();
  if (!email || password.length < 8) {
    showStatus('Vui lòng nhập email và mật khẩu từ 8 ký tự.', 'error');
    return;
  }

  setBusy(true);
  try {
    if (mode === 'signup') {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { display_name: displayName || email.split('@')[0] }, emailRedirectTo: `${SITE}/dang-nhap.html` }
      });
      if (error) throw error;
      if (!data.session) {
        showStatus('Tài khoản đã được tạo. Vui lòng kiểm tra email để xác nhận.', 'success');
      } else {
        window.location.replace(afterLogin('member'));
      }
      return;
    }

    const { error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) throw error;
    const access = await getAccess();
    window.location.replace(afterLogin(access.profile?.role));
  } catch (error) {
    showStatus(error.message || 'Không thể xử lý yêu cầu đăng nhập.', 'error');
  } finally {
    setBusy(false);
  }
});

getAccess().then(access => {
  if (new URLSearchParams(window.location.search).get('reset') === '1') {
    if (access.user) showResetForm();
    else showStatus('Link đặt lại mật khẩu đã hết hạn hoặc đã dùng. Nhập email và bấm "Quên mật khẩu?" để nhận link mới.', 'error');
    return;
  }
  if (access.user && access.profile) {
    window.location.replace(afterLogin(access.profile.role));
  }
}).catch(() => {});

// "Quên mật khẩu?": email a link back to this page, then let them choose a new password.
forgotLink?.addEventListener('click', async event => {
  event.preventDefault();
  const email = form.email.value.trim();
  if (!email) {
    showStatus('Nhập email của bạn vào ô Email, rồi bấm lại "Quên mật khẩu?".', 'error');
    form.email.focus();
    return;
  }
  forgotLink.style.pointerEvents = 'none';
  const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${SITE}/dang-nhap.html?reset=1` });
  forgotLink.style.pointerEvents = '';
  if (error) return showStatus(error.message, 'error');
  showStatus(`Đã gửi email đặt lại mật khẩu tới ${email}. Mở email đó trên máy này và bấm vào đường link để đặt mật khẩu mới.`, 'success');
});

function showResetForm() {
  mode = 'reset';
  heading.textContent = 'Đặt mật khẩu mới';
  description.textContent = 'Nhập mật khẩu mới (ít nhất 8 ký tự), rồi bấm "Lưu mật khẩu mới".';
  displayNameRow.hidden = true;
  form.email.closest('form').querySelector('label[for=username]').hidden = true;
  form.email.hidden = true;
  form.email.required = false;
  document.querySelector('label[for=password]').textContent = 'Mật khẩu mới';
  form.password.autocomplete = 'new-password';
  form.password.value = '';
  document.querySelector('.remember-row').hidden = true;
  modeButton.hidden = true;
  submitButton.textContent = 'Lưu mật khẩu mới';
  status.hidden = true;
  form.password.focus();
}

async function saveNewPassword() {
  const password = form.password.value;
  if (password.length < 8) return showStatus('Mật khẩu mới phải có ít nhất 8 ký tự.', 'error');
  setBusy(true);
  try {
    const { error } = await supabase.auth.updateUser({ password });
    if (error) throw error;
    showStatus('Đã lưu mật khẩu mới. Đang vào trang…', 'success');
    const access = await getAccess();
    window.location.replace(afterLogin(access.profile?.role));
  } catch (error) {
    showStatus(error.message || 'Không lưu được mật khẩu mới. Hãy bấm "Quên mật khẩu?" để nhận link mới.', 'error');
  } finally {
    setBusy(false);
  }
}

supabase.auth.onAuthStateChange(event => { if (event === 'PASSWORD_RECOVERY') showResetForm(); });
