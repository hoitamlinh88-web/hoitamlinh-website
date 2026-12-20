// Red count on the "Hội viên" sidebar link: people who signed up for SMS on the
// website and still need an admin to put them in a group (members.needs_review).
import { supabase } from './supabase-client.js';

export function setSignupBadge(count) {
  document.querySelectorAll('[data-signup-badge]').forEach(badge => {
    badge.textContent = count || '';
    badge.hidden = !count;
    badge.title = count ? `${count} người mới đăng ký SMS cần xếp group` : '';
  });
}

export async function refreshSignupBadge() {
  const { count, error } = await supabase.from('members').select('id', { count: 'exact', head: true }).eq('needs_review', true);
  if (!error) setSignupBadge(count || 0);
}

refreshSignupBadge().catch(() => {});
