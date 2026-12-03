import DOMPurify from 'https://cdn.jsdelivr.net/npm/dompurify@3.4.13/+esm';
import { supabase } from './supabase-client.js';
import { requireRole, signOut } from './auth.js';

const access = await requireRole(['admin', 'monitor']);
const editorForm = document.querySelector('#post-editor');
const titleInput = document.querySelector('#post-title');
const slugInput = document.querySelector('#post-slug');
const summaryInput = document.querySelector('#post-summary');
const contentEditor = document.querySelector('#post-content');
const categoryInput = document.querySelector('#post-category');
const authorInput = document.querySelector('#post-author');
const statusInput = document.querySelector('#post-status');
const imageInput = document.querySelector('#featured-image');
const imagePreview = document.querySelector('#featured-preview');
const imagePreviewElement = document.querySelector('#featured-preview-image');
const notice = document.querySelector('#editor-notice');
const previewPanel = document.querySelector('#post-preview');

document.querySelectorAll('[data-sign-out]').forEach(button => button.addEventListener('click', event => {
  event.preventDefault();
  signOut();
}));
const adminLink = document.querySelector('#admin-dashboard-link');
if (adminLink && access.profile.role === 'admin') adminLink.hidden = false;

const slugify = value => value
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .toLowerCase()
  .replace(/đ/g, 'd')
  .replace(/[^a-z0-9]+/g, '-')
  .replace(/^-|-$/g, '');

const showNotice = (message, type = 'success') => {
  notice.textContent = message;
  notice.className = `editor-notice ${type}`;
  notice.hidden = false;
  window.clearTimeout(showNotice.timer);
  showNotice.timer = window.setTimeout(() => { notice.hidden = true; }, 4500);
};

titleInput.addEventListener('input', () => {
  if (!slugInput.dataset.edited) slugInput.value = slugify(titleInput.value);
});

slugInput.addEventListener('input', () => {
  slugInput.dataset.edited = slugInput.value ? 'true' : '';
  slugInput.value = slugify(slugInput.value);
});

document.querySelectorAll('[data-command]').forEach(button => {
  button.addEventListener('click', () => {
    contentEditor.focus();
    document.execCommand(button.dataset.command, false, button.dataset.value || null);
  });
});

document.querySelector('#insert-link').addEventListener('click', () => {
  const url = window.prompt('Nhập địa chỉ liên kết:');
  if (!url) return;
  contentEditor.focus();
  document.execCommand('createLink', false, url);
});

imageInput.addEventListener('change', () => {
  const [file] = imageInput.files;
  if (!file) return;
  if (file.size > 8 * 1024 * 1024) {
    imageInput.value = '';
    showNotice('Ảnh vượt quá dung lượng 8 MB.', 'error');
    return;
  }
  const reader = new FileReader();
  reader.addEventListener('load', () => {
    imagePreviewElement.src = reader.result;
    imagePreview.hidden = false;
  });
  reader.readAsDataURL(file);
});

document.querySelector('#remove-image').addEventListener('click', () => {
  imageInput.value = '';
  imagePreviewElement.removeAttribute('src');
  imagePreview.hidden = true;
});

const draftData = () => ({
  title: titleInput.value,
  slug: slugInput.value,
  summary: summaryInput.value,
  content: contentEditor.innerHTML,
  category: categoryInput.value,
  author: authorInput.value,
  status: statusInput.value,
  savedAt: new Date().toISOString()
});

document.querySelector('#save-draft').addEventListener('click', () => {
  localStorage.setItem('hoitamlinh-post-draft', JSON.stringify(draftData()));
  statusInput.value = 'draft';
  showNotice('Đã lưu bản nháp trên trình duyệt này.');
});

const renderPreview = () => {
  document.querySelector('#preview-title').textContent = titleInput.value || 'Tiêu đề bài viết';
  document.querySelector('#preview-summary').textContent = summaryInput.value;
  document.querySelector('#preview-content').innerHTML = contentEditor.innerHTML || '<p>Nội dung bài viết sẽ hiển thị tại đây.</p>';
  document.querySelector('#preview-category').textContent = categoryInput.options[categoryInput.selectedIndex].text;
  const cover = document.querySelector('#preview-cover');
  if (imagePreviewElement.src) {
    cover.src = imagePreviewElement.src;
    cover.hidden = false;
  } else {
    cover.hidden = true;
  }
  previewPanel.hidden = false;
  previewPanel.scrollIntoView({ behavior: 'smooth', block: 'start' });
};

document.querySelector('#toggle-preview').addEventListener('click', renderPreview);
document.querySelector('#close-preview').addEventListener('click', () => {
  previewPanel.hidden = true;
  document.querySelector('.editor-heading').scrollIntoView({ behavior: 'smooth' });
});

document.querySelector('#publish-post').addEventListener('click', async () => {
  if (!titleInput.value.trim() || !contentEditor.textContent.trim()) {
    showNotice('Vui lòng nhập tiêu đề và nội dung trước khi xuất bản.', 'error');
    return;
  }
  if (access.preview) {
    showNotice('Bản xem trước không ghi dữ liệu lên Supabase.', 'info');
    return;
  }

  const publishButton = document.querySelector('#publish-post');
  publishButton.disabled = true;
  publishButton.textContent = 'Đang xuất bản...';
  try {
    let imageUrl = null;
    const [imageFile] = imageInput.files;
    if (imageFile) {
      const extension = imageFile.name.split('.').pop().toLowerCase();
      const imagePath = `${access.user.id}/${Date.now()}-${slugInput.value || 'bai-viet'}.${extension}`;
      const { error: uploadError } = await supabase.storage.from('post-images').upload(imagePath, imageFile, { upsert: false });
      if (uploadError) throw uploadError;
      imageUrl = supabase.storage.from('post-images').getPublicUrl(imagePath).data.publicUrl;
    }

    statusInput.value = 'published';
    const now = new Date().toISOString();
    const { error } = await supabase.from('content_items').insert({
      type: 'post',
      slug: slugInput.value || slugify(titleInput.value),
      title: titleInput.value.trim(),
      excerpt: summaryInput.value.trim() || null,
      content_html: DOMPurify.sanitize(contentEditor.innerHTML),
      image_url: imageUrl,
      // A post for one Ban also shows on the general Ban chuyên môn page.
      categories: categoryInput.value.startsWith('ban-') && categoryInput.value !== 'ban-chuyen-mon' ? [categoryInput.value, 'ban-chuyen-mon'] : [categoryInput.value],
      status: statusInput.value,
      featured: editorForm.elements.namedItem('featured').checked,
      comments_enabled: editorForm.elements.namedItem('comments').checked,
      author_id: access.user.id,
      published_at: now,
      modified_at: now
    });
    if (error) throw error;
    localStorage.removeItem('hoitamlinh-post-draft');
    showNotice('Bài viết đã được xuất bản lên Supabase.');
  } catch (error) {
    showNotice(error.message || 'Không thể xuất bản bài viết.', 'error');
  } finally {
    publishButton.disabled = false;
    publishButton.textContent = 'Xuất bản';
  }
});

const savedDraft = localStorage.getItem('hoitamlinh-post-draft');
if (savedDraft) {
  try {
    const draft = JSON.parse(savedDraft);
    titleInput.value = draft.title || '';
    slugInput.value = draft.slug || '';
    summaryInput.value = draft.summary || '';
    contentEditor.innerHTML = draft.content || '';
    categoryInput.value = draft.category || 'chia-se';
    authorInput.value = draft.author || '';
    statusInput.value = draft.status || 'draft';
  } catch (error) {
    localStorage.removeItem('hoitamlinh-post-draft');
  }
}

editorForm.addEventListener('submit', event => event.preventDefault());

// ---- Import a Word (.docx) file into the post ----
const wordInput = document.querySelector('#word-file');
const wordStatus = document.querySelector('#word-import-status');
const setWordStatus = (message, error = false) => {
  wordStatus.textContent = message;
  wordStatus.className = `word-import-status${error ? ' is-error' : ''}`;
  wordStatus.hidden = !message;
};

let mammothLoader = null;
const loadMammoth = () => mammothLoader ||= new Promise((resolve, reject) => {
  if (window.mammoth) return resolve(window.mammoth);
  const script = document.createElement('script');
  script.src = 'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js';
  script.onload = () => resolve(window.mammoth);
  script.onerror = () => { mammothLoader = null; reject(new Error('Không tải được công cụ đọc file Word. Kiểm tra mạng rồi thử lại.')); };
  document.head.append(script);
});

const plainText = element => element.textContent.replace(/\s+/g, ' ').trim();

wordInput.addEventListener('change', async () => {
  const [file] = wordInput.files;
  wordInput.value = '';
  if (!file) return;
  if (!/\.docx$/i.test(file.name)) {
    setWordStatus('Chỉ nhận file .docx. Nếu là file .doc cũ, mở bằng Word rồi chọn File → Save As → Word Document (.docx).', true);
    return;
  }
  if (file.size > 30 * 1024 * 1024) {
    setWordStatus('File Word quá lớn (tối đa 30 MB).', true);
    return;
  }
  if (contentEditor.textContent.trim() && !window.confirm('Nội dung đang có sẽ được thay bằng nội dung trong file Word. Tiếp tục?')) return;

  setWordStatus(`Đang đọc "${file.name}"...`);
  try {
    const mammoth = await loadMammoth();
    let imageCount = 0;
    let uploadFailed = 0;
    const options = {
      styleMap: ['p[style-name=\'Title\'] => h1:fresh', 'p[style-name=\'Subtitle\'] => h2:fresh', 'p[style-name=\'Quote\'] => blockquote:fresh', 'p[style-name=\'Intense Quote\'] => blockquote:fresh'],
      // Pictures in the document go to the site's image storage (a data URL only in preview mode).
      convertImage: mammoth.images.imgElement(async image => {
        const base64 = await image.read('base64');
        const type = image.contentType || 'image/png';
        if (access.preview) return { src: `data:${type};base64,${base64}` };
        imageCount += 1;
        setWordStatus(`Đang tải hình ${imageCount} trong file Word lên...`);
        const bytes = Uint8Array.from(atob(base64), character => character.charCodeAt(0));
        const extension = (type.split('/')[1] || 'png').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
        const path = `${access.user.id}/${Date.now()}-word-${imageCount}.${extension}`;
        const { error } = await supabase.storage.from('post-images').upload(path, new Blob([bytes], { type }), { contentType: type, upsert: false });
        if (error) { uploadFailed += 1; return { src: `data:${type};base64,${base64}` }; }
        return { src: supabase.storage.from('post-images').getPublicUrl(path).data.publicUrl };
      })
    };
    const result = await mammoth.convertToHtml({ arrayBuffer: await file.arrayBuffer() }, options);
    const holder = document.createElement('div');
    holder.innerHTML = DOMPurify.sanitize(result.value);

    // Drop empty paragraphs Word leaves between blocks.
    holder.querySelectorAll('p').forEach(paragraph => {
      if (!plainText(paragraph) && !paragraph.querySelector('img')) paragraph.remove();
    });

    // Lines typed as "• item" or "- item" become a real bulleted list.
    const bullet = /^[\s\u00a0]*[•●▪◦\-–*]\s+/;
    [...holder.children].forEach(item => {
      if (item.tagName !== 'P' || !bullet.test(item.textContent)) return;
      let list = item.previousElementSibling;
      if (!list?.dataset.wordList) {
        list = document.createElement('ul');
        list.dataset.wordList = '1';
        item.before(list);
      }
      const li = document.createElement('li');
      li.innerHTML = item.innerHTML;
      const walker = document.createTreeWalker(li, NodeFilter.SHOW_TEXT);
      const firstText = walker.nextNode();
      if (firstText) firstText.textContent = firstText.textContent.replace(bullet, '');
      list.append(li);
      item.remove();
    });
    holder.querySelectorAll('[data-word-list]').forEach(list => list.removeAttribute('data-word-list'));

    // Title: the first heading, or a short first line.
    let filledTitle = false;
    const first = holder.firstElementChild;
    if (first && !titleInput.value.trim()) {
      const text = plainText(first);
      if (text && !first.querySelector('img') && (/^H[1-3]$/.test(first.tagName) || (first.tagName === 'P' && text.length <= 140))) {
        titleInput.value = text;
        titleInput.dispatchEvent(new Event('input'));
        first.remove();
        filledTitle = true;
      }
    }
    // Headings inside the post become the editor's sub-headings.
    holder.querySelectorAll('h1').forEach(heading => {
      const h2 = document.createElement('h2');
      h2.innerHTML = heading.innerHTML;
      heading.replaceWith(h2);
    });
    // Intro: the first real paragraph (shortened), only if the intro box is empty.
    if (!summaryInput.value.trim()) {
      const paragraph = [...holder.querySelectorAll('p')].find(item => plainText(item).length > 20);
      if (paragraph) {
        const text = plainText(paragraph);
        summaryInput.value = text.length > 260 ? `${text.slice(0, 257).replace(/\s+\S*$/, '')}...` : text;
      }
    }
    if (!plainText(holder) && !holder.querySelector('img')) throw new Error('File Word này không có nội dung.');

    contentEditor.innerHTML = holder.innerHTML;
    const name = file.name.replace(/\.docx$/i, '');
    if (!titleInput.value.trim()) {
      titleInput.value = name;
      titleInput.dispatchEvent(new Event('input'));
      filledTitle = true;
    }
    const parts = [filledTitle ? 'tiêu đề' : null, 'đoạn giới thiệu', 'nội dung', imageCount ? `${imageCount} hình` : null].filter(Boolean);
    const warn = uploadFailed ? ` ${uploadFailed} hình không tải lên được, vẫn nằm trong bài nhưng làm bài nặng hơn.` : '';
    setWordStatus(`Đã điền ${parts.join(', ')} từ "${file.name}". Hãy đọc lại, chọn chuyên mục, ảnh đại diện rồi bấm "Xuất bản".${warn}`, Boolean(uploadFailed));
    titleInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
  } catch (error) {
    setWordStatus(error.message || 'Không đọc được file Word này.', true);
  }
});
