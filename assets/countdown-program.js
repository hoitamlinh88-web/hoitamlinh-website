// The evening of December 31, 2026 (California time), for countdown-2027.html.
export const PROGRAM = [
  ['2026-12-31T16:30', '4:30 PM', 'Đón tiếp quý quan khách'],
  ['2026-12-31T17:00', '5:00 PM', 'Hội viên và thân hữu tập trung chuẩn bị lễ'],
  ['2026-12-31T18:00', '6:00 – 6:15 PM', 'Cầu nguyện và tịnh tâm tại Chánh điện'],
  ['2026-12-31T18:15', '6:15 – 7:00 PM', 'Cúng Tổ Y – Nha – Dược tại bàn thờ phía sau'],
  ['2026-12-31T19:00', '7:00 – 8:30 PM', 'Nhập tiệc thân mật mừng năm mới'],
  ['2026-12-31T20:30', '8:30 PM – 12:30 AM', 'Văn nghệ và Countdown chào năm mới 2027']
].map(([start, time, title]) => ({ start: at(start), time, title }));
const MIDNIGHT = { start: at('2027-01-01T00:00'), time: '12:00 AM', title: 'Giao Thừa, chào năm mới 2027' };
const DAY_START = at('2026-12-31T00:00');
const CEREMONY_ENDS = at('2026-12-31T19:00');   // from 7 PM on, only the countdown is shown
const SHOW_COUNTDOWN = 20, SHOW_CEREMONY = 20;  // seconds for each screen

export function at(text) { return Date.parse(`${text.length === 16 ? `${text}:00` : text}-08:00`); }

// What is going on and what comes next. Both are null before the day itself.
export function programAt(now) {
  if (now < DAY_START || now >= MIDNIGHT.start) return { today: false, current: null, next: null };
  const steps = [...PROGRAM, MIDNIGHT];
  const index = steps.findLastIndex(step => step.start <= now);
  return { today: true, current: steps[index] || null, next: steps[index + 1] };
}
export function showsCeremony(now) {
  return now < CEREMONY_ENDS && Math.floor(now / 1000) % (SHOW_COUNTDOWN + SHOW_CEREMONY) >= SHOW_COUNTDOWN;
}
export function waitText(milliseconds) {
  const minutes = Math.ceil(milliseconds / 60000);
  if (minutes < 60) return `còn ${minutes} phút`;
  return `còn ${Math.floor(minutes / 60)} giờ${minutes % 60 ? ` ${minutes % 60} phút` : ''}`;
}
