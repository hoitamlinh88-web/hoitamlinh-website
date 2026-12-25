// Finds the member behind a name that was read aloud. The host usually says only the first name
// ("Hải"), and most members are typed without accents, given name first ("Hai Hoa", "Cassie - Hien Tran").
const plain = text => String(text || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');
const accented = text => plain(text) !== String(text || '').toLowerCase().normalize('NFC');
// With accents or without any, but not "có" for "cô" or "Châu" for "cháu".
const TITLES = new Set('anh chị em cô chú bác cậu dì ông bà thầy sư bạn cháu con mợ thím dượng chi co chu bac cau di ong ba thay su ban mo thim'.split(' ').map(word => word.normalize('NFC')));
const SURNAMES = new Set('nguyen tran le pham huynh hoang phan vu vo dang bui do ho ngo duong ly dinh dao doan truong trinh mai chu dam hua tieu quach luong lam luu ta cao chau la thach kieu ninh garcia gobert'.split(' '));
const TYPICAL = new Set('nguyen tran le pham huynh hoang phan vu vo dang bui do ho ngo duong ly dinh'.split(' '));
const wordsOf = text => String(text || '').normalize('NFC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);

// "chị Hiền" → "Hiền", but "Anh" alone and "Thu An" stay as they are.
function dropTitles(words) {
  let start = 0;
  while (start < words.length - 1 && TITLES.has(words[start].toLowerCase())) start += 1;
  return words.slice(start);
}

const same = (spoken, saved) => plain(spoken) === plain(saved)
  && (!accented(saved) || !accented(spoken) || spoken.toLowerCase().normalize('NFC') === saved.toLowerCase().normalize('NFC'));

function score(spoken, member) {
  const all = wordsOf(member.full_name).filter(word => plain(word) !== 'and');
  // "Anh David (Chi Thanh)": a title only counts as one at the start, or when the member has more words.
  const saved = dropTitles(all);
  const hit = word => saved.some(entry => same(word, entry));
  if (spoken.length > 1) {
    if (!spoken.every(hit)) return 0;
    if (saved.length === spoken.length) return 100;
    return saved.some((_, at) => spoken.every((word, n) => saved[at + n] && same(word, saved[at + n]))) ? 80 : 70;
  }
  const places = saved.flatMap((entry, at) => same(spoken[0], entry) ? [at] : []);
  if (!places.length) return 0;
  if (saved.length === 1) return 60;
  const last = saved.length - 1;
  const surnameFirst = TYPICAL.has(plain(saved[0])) && !SURNAMES.has(plain(saved[last]));   // "Nguyễn Văn An"
  const surnameAt = surnameFirst ? 0 : SURNAMES.has(plain(saved[last])) ? last : -1;
  const given = places.filter(at => at !== surnameAt);
  if (!given.length) return 10;                                                             // only the family name matches
  return given.includes(surnameFirst ? last : 0) ? 60 : 50;
}

// Every member the spoken name can mean, best first. A fuller name beats a first-name match.
export function findMembers(name, members) {
  const spoken = dropTitles(wordsOf(name));
  if (!spoken.length) return [];
  const found = members.map(member => ({ member, score: score(spoken, member) })).filter(entry => entry.score);
  const best = Math.max(0, ...found.map(entry => entry.score));
  const floor = best >= 100 ? 100 : best >= 70 ? 70 : best >= 50 ? 50 : 1;
  return found.filter(entry => entry.score >= floor).sort((a, b) => b.score - a.score || a.member.full_name.localeCompare(b.member.full_name, 'vi')).map(entry => entry.member);
}

// Sure only when exactly one member fits by given name.
export function sureMember(name, members) {
  const found = findMembers(name, members);
  if (found.length !== 1) return null;
  return score(dropTitles(wordsOf(name)), found[0]) >= 50 ? found[0] : null;
}
