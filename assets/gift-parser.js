// Turns what the host says ("tới cam", "Hải 1 thùng", "cô Bảy năm mươi") into events for the
// gift board: { type:'item', item } | { type:'pledge', name, amount, unit, item } | { type:'undo' }.
// Pure functions, no page or database access.

import { NAME_WORDS, CHATTER } from './gift-name-words.js?v=20261225f';

const TONES = /[\u0300\u0301\u0303\u0309\u0323]/g;
// "hòa" and "hoà" must match, so the tone mark is moved to the end of the word.
export const wordKey = word => {
  const plain = String(word).toLowerCase().normalize('NFD');
  return plain.replace(TONES, '').normalize('NFC') + (plain.match(TONES) || []).join('');
};
const keysOf = text => String(text || '').trim().split(/\s+/).filter(Boolean).map(wordKey);
const setOf = text => new Set(keysOf(text));
const phrases = list => list.map(keysOf).sort((a, b) => b.length - a.length);
const noAccent = key => key.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd');

const DIGITS = new Map([['một', 1], ['hai', 2], ['ba', 3], ['bốn', 4], ['năm', 5], ['sáu', 6], ['bảy', 7], ['bẩy', 7], ['tám', 8], ['chín', 9]].map(([w, n]) => [wordKey(w), n]));
const LAST_DIGITS = new Map([...DIGITS, [wordKey('mốt'), 1], [wordKey('tư'), 4], [wordKey('lăm'), 5], [wordKey('nhăm'), 5]]);
const [MUOI, TRAM, RUOI, NUA] = ['mười', 'trăm', 'rưỡi', 'nửa'].map(wordKey);
const TENS = setOf('mươi chục');
const ODD = setOf('linh lẻ');
const SCALES = new Map([['nghìn', 1e3], ['ngàn', 1e3], ['triệu', 1e6], ['tỷ', 1e9], ['tỉ', 1e9]].map(([w, n]) => [wordKey(w), n]));

const CURRENCY = phrases(['đô la', 'đô', 'đô-la', 'usd', '$', 'dollar', 'dollars']);
const UNITS = phrases(['thùng', 'bao', 'ký', 'kí', 'kg', 'kí lô', 'ký lô', 'hộp', 'phần', 'phần quà', 'chai', 'lon', 'gói', 'túi', 'bịch', 'trái', 'quả', 'cây', 'cái', 'lốc', 'két', 'giỏ', 'ổ', 'bó', 'lít', 'pound', 'lb', 'suất', 'món', 'thẻ', 'vé', 'khay', 'tô', 'dĩa', 'đĩa', 'bình', 'hũ', 'cặp', 'bộ', 'chiếc', 'đồng', 'mâm', 'chậu', 'cành', 'nhánh', 'thỏi', 'con', 'lá', 'bông', 'phong bì', 'case', 'box']);
const HONORIFICS = setOf('anh chị em cô chú bác cậu dì ông bà thầy sư bạn cháu con mợ thím dượng');
const CUES = setOf('qua tới đến sang mục hàng phần món');
const LEAD_FILLER = phrases(['xin cảm ơn', 'cảm ơn', 'cám ơn', 'bây giờ', 'tiếp theo', 'kế tiếp', 'tiếp tục', 'xin mời', 'hôm nay', 'giờ', 'rồi', 'dạ', 'vâng', 'à', 'ờ', 'ừ', 'mình', 'chúng ta', 'có', 'và', 'thì', 'là', 'mời', 'nói', 'về', 'còn', 'nha', 'nhé', 'xong', 'tiếp', 'ok', 'okay', 'của', 'thêm']);
const TAIL_FILLER = phrases(['ủng hộ', 'đăng ký', 'đăng kí', 'xin', 'cho', 'tặng', 'góp', 'đóng', 'đóng góp', 'quyên góp', 'cúng dường', 'là', 'được', 'nhận', 'lấy', 'thì', 'có', 'với', 'hứa', 'xin ủng hộ', 'xin đăng ký', 'số tiền', 'thêm']);
const UNDO = new Set(['xóa', 'xoá', 'xóa dòng cuối', 'xóa dòng vừa rồi', 'xóa người vừa rồi', 'hủy', 'hủy dòng cuối', 'sai rồi', 'sai rồi xóa'].map(text => keysOf(text).join(' ')));
const MAX_NAME_WORDS = 6;

const startsWith = (keys, at, phrase) => phrase.length > 0 && phrase.every((key, n) => keys[at + n] === key);
const matchAny = (keys, at, list) => list.find(phrase => startsWith(keys, at, phrase));

function tokenize(text) {
  return String(text || '').normalize('NFC')
    .replace(/\$\s*(\d[\d.,]*)/g, '$1 $ ')
    .replace(/(\d)([^\d\s.,])/g, '$1 $2')
    .replace(/([^\d\s.,])(\d)/g, '$1 $2')
    .split(/\s+/)
    .map(word => word.replace(/^[^\p{L}\p{N}$]+|[^\p{L}\p{N}$]+$/gu, ''))
    .filter(Boolean);
}

function numeral(token) {
  if (!/^\d[\d.,]*$/.test(token || '')) return null;
  if (/^\d{1,3}([.,]\d{3})+$/.test(token)) return Number(token.replace(/[.,]/g, ''));
  const value = Number(token.replace(',', '.'));
  return Number.isFinite(value) ? value : null;
}

// 0–999, returns [value, tokens used] or null.
function small(keys, at) {
  const simple = i => {                          // up to 99
    const figure = numeral(keys[i]);
    if (figure !== null) return TENS.has(keys[i + 1]) ? [figure * 10, 2] : [figure, 1];
    if (keys[i] === MUOI) return LAST_DIGITS.has(keys[i + 1]) ? [10 + LAST_DIGITS.get(keys[i + 1]), 2] : [10, 1];
    if (!DIGITS.has(keys[i])) return null;
    const digit = DIGITS.get(keys[i]);
    if (TENS.has(keys[i + 1])) return LAST_DIGITS.has(keys[i + 2]) ? [digit * 10 + LAST_DIGITS.get(keys[i + 2]), 3] : [digit * 10, 2];
    if (LAST_DIGITS.has(keys[i + 1]) && !DIGITS.has(keys[i + 1]) && keys[i + 1] !== wordKey('tư')) return [digit * 10 + LAST_DIGITS.get(keys[i + 1]), 2];
    return [digit, 1];
  };
  let hundreds = null, used = 0;
  if (keys[at] === TRAM) { hundreds = 1; used = 1; }
  else {
    const lead = numeral(keys[at]) ?? DIGITS.get(keys[at]);
    if (lead !== undefined && keys[at + 1] === TRAM) { hundreds = lead; used = 2; }
  }
  if (hundreds === null) return simple(at);
  const next = at + used;
  if (keys[next] === RUOI) return [hundreds * 100 + 50, used + 1];
  if (ODD.has(keys[next]) && LAST_DIGITS.has(keys[next + 1])) return [hundreds * 100 + LAST_DIGITS.get(keys[next + 1]), used + 2];
  const rest = simple(next);
  if (rest && rest[0] < 100) {
    const shorthand = rest[1] === 1 && DIGITS.has(keys[next]);  // "trăm hai" = 120
    return [hundreds * 100 + (shorthand ? rest[0] * 10 : rest[0]), used + rest[1]];
  }
  return [hundreds * 100, used];
}

export function readNumber(keys, at) {
  if (keys[at] === NUA) return [0.5, 1];
  let total = 0, used = 0, ceiling = Infinity;
  for (;;) {
    const part = small(keys, at + used);
    if (!part) break;
    const scale = SCALES.get(keys[at + used + part[1]]);
    if (!scale || scale >= ceiling) {
      if (!used) return part;
      if (part[0] < ceiling) {
        const shorthand = part[1] === 1 && DIGITS.has(keys[at + used]);  // "một triệu hai" = 1.200.000
        total += shorthand ? part[0] * ceiling / 10 : part[0];
        used += part[1];
      }
      break;
    }
    total += part[0] * scale;
    used += part[1] + 1;
    ceiling = scale;
    if (keys[at + used] === RUOI) { total += scale / 2; used += 1; break; }
  }
  return used ? [total, used] : null;
}

// "Khóm / Thơm / Dứa": any of the names can be read, the first one is shown.
export const itemLabel = item => String(item?.name || '').split('/')[0].trim();

// "Lì xì $20" is an item for red envelopes of 20 dollars; returns 20, or 0 for other items.
export const envelopeValue = item => {
  const match = /^\s*l[iì]\s*x[iì]\D*(\d+)/i.exec(String(item?.name || '').normalize('NFC'));
  return match ? Number(match[1]) : 0;
};
// Items that hold one fact: a colour ("Màu đèn cầy": Đỏ) or a number ("Lá phép": 50).
export const isFact = item => item?.kind === 'word' || item?.kind === 'number';
const COLOURS = setOf('đỏ vàng trắng xanh hồng tím cam đen nâu bạc');
const FACT_FILLER = setOf('là màu có số được chọn lấy');
const ENVELOPE_WORDS = phrases(['lì xì', 'li xi', 'lixi', 'bao lì xì', 'phong bì lì xì', 'tiền lì xì', 'tiền']);
const ENVELOPE_UNITS = setOf('bao cái phong');

const titleCase = words => words.map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
const onlyHonorifics = words => words.every(word => HONORIFICS.has(wordKey(word)));

function cleanName(words) {
  let name = [...words];
  for (let hit; name.length && (hit = matchAny(name.map(wordKey), 0, LEAD_FILLER)) && name.length > hit.length;) name = name.slice(hit.length);
  for (;;) {
    const keys = name.map(wordKey);
    const hit = TAIL_FILLER.find(phrase => phrase.length < keys.length && startsWith(keys, keys.length - phrase.length, phrase));
    if (!hit || onlyHonorifics(name.slice(0, -hit.length))) break;
    name = name.slice(0, -hit.length);
  }
  if (name.length > MAX_NAME_WORDS) {
    const at = name.map(wordKey).findLastIndex((key, index) => HONORIFICS.has(key) && index < name.length - 1);
    if (at > 0) name = name.slice(at);
  }
  return name;
}

const NAMES = new Set(NAME_WORDS.map(wordKey));
const NOT_NAMES = new Set(CHATTER.map(wordKey));
const NOT_NAME_PHRASES = phrases(['quý vị', 'đăng ký', 'đăng kí', 'quyên góp', 'gia đình', 'hoan hô', 'cô bác', 'phẩm vật', 'thành viên', 'hội viên']);
const BIRTH_ORDER = setOf('hai ba tư năm sáu bảy bẩy tám chín mười út cả');
const SYLLABLE = /^(ngh|ng|nh|ch|gh|gi|kh|ph|qu|th|tr|[bcdđghklmnpqrstvx])?[aeiouy]{1,3}(ch|ng|nh|[cmnpt])?$/;

// Keeps only the family and given names that stand just before the number:
// "cảm ơn anh Hải nha" → "Hải". "Cô Bảy" keeps its title, "Bảy" alone would read as a number.
function onlyName(words, isKnown) {
  const name = nameBeforeNumber(words, isKnown);
  // A member's full name wins even with a word like "nha" in it ("Thái Nhã Võ" heard as "Thái Nha Võ").
  for (let start = 0; start < words.length - Math.max(1, name.length); start += 1) {
    const full = words.slice(start);
    if (isKnown(full.join(' ')) && !HONORIFICS.has(wordKey(full[0]))) return full;
  }
  return name;
}

function nameBeforeNumber(words, isKnown) {
  const keys = words.map(wordKey);
  for (let at = 0; at < keys.length; at += 1) {
    const phrase = matchAny(keys, at, NOT_NAME_PHRASES);
    if (phrase) keys.fill('và', at, at + phrase.length);   // any word that is never a name
  }
  const isName = at => (NAMES.has(keys[at]) && !(NOT_NAMES.has(keys[at]) && !isKnown(words[at])))
    || (!NOT_NAMES.has(keys[at]) && !HONORIFICS.has(keys[at]) && (isKnown(words[at]) || !SYLLABLE.test(noAccent(keys[at]))));
  let end = words.length;
  // "Lan Anh" ends in a name, "Hải anh" does not happen; every other title or filler at the end goes.
  while (end > 0 && NOT_NAMES.has(keys[end - 1]) && !BIRTH_ORDER.has(keys[end - 1])) end -= 1;
  if (!end) return [];
  let start = end - 1;
  while (start > 0 && isName(start - 1)) start -= 1;
  // A leading "anh" is the title: "anh Hải", but "Nguyễn Anh Tuấn" and "Lan Anh" are names.
  while (start < end - 1 && HONORIFICS.has(keys[start])) start += 1;
  const name = words.slice(start, end);
  if (name.length === 1 && BIRTH_ORDER.has(keys[start]) && start > 0 && HONORIFICS.has(keys[start - 1])) return words.slice(start - 1, end);
  if (name.length === 1 && HONORIFICS.has(keys[start]) && !isKnown(name[0])) return [];
  return name;
}

const isFillerOnly = words => {
  const keys = words.map(wordKey);
  for (let i = 0; i < keys.length;) {
    if (CUES.has(keys[i])) { i += 1; continue; }
    const hit = matchAny(keys, i, LEAD_FILLER);
    if (!hit) return false;
    i += hit.length;
  }
  return true;
};

export const isCurrency = unit => Boolean(unit) && CURRENCY.some(phrase => phrase.join(' ') === keysOf(unit).join(' '));

// items: [{ id, name, unit }], current: the item now being read,
// carry: words left over from the previous sentence (a name said just before a pause).
// isKnown(name): whether the name belongs to a member; used to find the name inside a longer sentence.
export function parseSpeech(text, { items = [], current = null, carry = [], isKnown = () => false } = {}) {
  const spoken = tokenize(text);
  if (UNDO.has(spoken.map(wordKey).join(' '))) return { events: [{ type: 'undo' }], rest: [], unclear: false };

  // "Hải" … "100": the earlier words count only when this sentence starts with the number and has no name of its own.
  if (carry.length) {
    const alone = parseSpeech(text, { items, current, isKnown });
    if (alone.events.length || !readNumber(spoken.map(wordKey), 0)) return alone;
  }
  const words = [...carry, ...spoken];
  const keys = words.map(wordKey);
  const envelopes = items.filter(envelopeValue).sort((a, b) => envelopeValue(b) - envelopeValue(a));
  const targets = items.filter(item => !envelopeValue(item)).flatMap(item => item.name.split('/').map(name => ({ item, keys: keysOf(name) }))).filter(target => target.keys.length).sort((a, b) => b.keys.length - a.keys.length);
  const units = [...items.map(item => keysOf(item.unit)).filter(unit => unit.length), ...UNITS].sort((a, b) => b.length - a.length);
  // Without accents only when the word was heard without any: "dưa" must not become "dừa".
  const heardAs = (spokenKey, key) => spokenKey === key || (spokenKey === noAccent(spokenKey) && spokenKey === noAccent(key));
  const findItem = (at, loose = false) => targets.find(target => startsWith(keys, at, target.keys))
    || (loose && targets.find(target => target.keys.every((key, n) => keys[at + n] && heardAs(keys[at + n], key))));
  // "bánh chưng" when the table has "Bánh chưng lớn" and "Bánh chưng nhỏ".
  const findPart = at => {
    let best = null;
    targets.forEach(target => {
      let length = 0;
      while (length < target.keys.length && keys[at + length] === target.keys[length]) length += 1;
      if (length < 2 || length === target.keys.length || length < (best?.length || 0)) return;
      if (length > (best?.length || 0)) best = { length, items: [] };
      if (!best.items.includes(target.item)) best.items.push(target.item);
    });
    return best;
  };
  const unitAt = at => {
    const money = matchAny(keys, at, CURRENCY);
    if (money) return { unit: '$', length: money.length, money: true };
    const hit = matchAny(keys, at, units);
    return hit ? { unit: words.slice(at, at + hit.length).join(' ').toLowerCase(), length: hit.length, money: false } : null;
  };

  const envelopeWord = at => (envelopes.length ? matchAny(keys, at, ENVELOPE_WORDS)?.length || 0 : 0);
  // "100", "100 đô": one of the envelope values, returns { item, length }.
  const valueAt = at => {
    const number = readNumber(keys, at);
    const item = number && envelopes.find(entry => envelopeValue(entry) === number[0]);
    if (!item) return null;
    const money = matchAny(keys, at + number[1], CURRENCY)?.length || 0;
    return money || number[1] > 1 || numeral(words[at]) !== null ? { item, length: number[1] + money } : null;
  };
  // While one envelope is open every line stays there. A bare number is the money, so with $5 open
  // "Linh 50" and "Linh 10 bao" are both ten envelopes; "Linh 3" can only be three envelopes.
  // Another value has to be named: "Linh 10 bao 20 đô". amount in the result counts envelopes.
  function readEnvelopes(amount, at) {
    let next = at, counted = false;
    const open = envelopes.includes(active) ? active : null;
    const money = matchAny(keys, next, CURRENCY)?.length || 0;
    next += money;
    if (!money && ENVELOPE_UNITS.has(keys[next])) { counted = true; next += 1; }
    const word = envelopeWord(next);
    if (word && !money) { counted = true; next += word; }
    if (counted) {
      const value = valueAt(next);
      return value ? { item: value.item, amount, next: next + value.length } : { item: open, amount, next };
    }
    const item = open || envelopes.find(entry => amount % envelopeValue(entry) === 0);
    // "Minh 20" with $100 open: twenty dollars or twenty envelopes? Ask instead of showing $2,000.
    if (open && amount % envelopeValue(open) && !money && (amount > 20 || envelopes.some(entry => envelopeValue(entry) === amount))) return { item: null, unsure: open, amount, next };
    if (item && amount % envelopeValue(item) === 0) return { item, amount: amount / envelopeValue(item), next };
    return { item: money ? null : open, amount, next };
  }

  const events = [];
  let active = current, buffer = [], unclear = false;
  const switchTo = item => { active = item; events.push({ type: 'item', item }); };
  // "màu đèn cầy đỏ", "lá phép 50", or only "đỏ" / "50" while that item is open. Returns the words used.
  function readFact(at, justNamed) {
    let next = at, sawColour = false;
    while (FACT_FILLER.has(keys[next])) { sawColour ||= keys[next] === wordKey('màu'); next += 1; }
    if (active.kind === 'number') {
      const number = readNumber(keys, next);
      if (!number) return 0;
      events.push({ type: 'value', item: active, value: String(number[0]) });
      return next + number[1] + (unitAt(next + number[1])?.length || 0) - at;
    }
    // On its own "cam" is the fruit; "màu cam" is the colour.
    if (!COLOURS.has(keys[next]) || (!justNamed && !sawColour && findItem(next))) return 0;
    events.push({ type: 'value', item: active, value: titleCase([words[next].toLowerCase()]) });
    return next + 1 - at;
  }

  for (let i = 0; i < words.length;) {
    // "cam", "tới cam", "giờ qua mục cam"
    const cued = i > 0 && CUES.has(keys[i - 1]) && buffer.length > 0;
    // "tới lì xì", "tới lì xì 50", and "tới 50" once in that part
    const word = cued || isFillerOnly(buffer) ? envelopeWord(i) : 0;
    const value = word || (cued && envelopes.includes(active)) ? valueAt(i + word) : null;
    if (word || value) {
      switchTo(value?.item || (envelopes.includes(active) ? active : envelopes.at(-1)));
      buffer = [];
      i += word + (value?.length || 0);
      continue;
    }
    const target = (cued || isFillerOnly(buffer)) && findItem(i, cued);
    if (target) {
      switchTo(target.item);
      buffer = [];
      i += target.keys.length;
      if (isFact(active)) i += readFact(i, true);
      continue;
    }

    if (isFact(active) && isFillerOnly(buffer)) {
      const used = readFact(i, false);
      if (used) { buffer = []; i += used; continue; }
    }
    const part = (cued || isFillerOnly(buffer)) && findPart(i);
    if (part && (cued || !readNumber(keys, i + part.length))) {   // "Hoa Hồng 2 thùng" is a person
      if (part.items.length === 1) switchTo(part.items[0]);
      else if (!part.items.includes(active)) events.push({ type: 'which', items: part.items });
      buffer = [];
      i += part.length;
      continue;
    }

    const number = buffer.length ? readNumber(keys, i) : null;
    if (number) {
      let name = cleanName(buffer);
      // "Hải lì xì 100": the item was said between the name and the number.
      const said = targets.find(target => (target.keys.length > 1 || target.item === active) && target.keys.length < name.length
        && startsWith(name.map(wordKey), name.length - target.keys.length, target.keys) && !onlyHonorifics(name.slice(0, -target.keys.length)));
      if (said) {
        name = cleanName(name.slice(0, -said.keys.length));
        if (said.item !== active) switchTo(said.item);
      }
      // Speech recognition writes "Hải" as the number "hai" when it stands alone.
      if (name.length === 1 && wordKey(name[0]) === 'hai') name = ['Hải'];
      let [amount, length] = number;
      const nameKeys = name.map(wordKey);
      const envelopeSaid = envelopes.length && ENVELOPE_WORDS.find(phrase => phrase.length < nameKeys.length && startsWith(nameKeys, nameKeys.length - phrase.length, phrase));
      if (envelopeSaid) name = cleanName(name.slice(0, -envelopeSaid.length));
      // "Hải 2 bánh chưng lớn", "Hải 1 mâm xôi": the item itself follows the number. After a sum of
      // money ("Hải 100 / cam / …") it is a move to the next item instead.
      const direct = findItem(i + length);
      const directPart = direct ? null : findPart(i + length);
      const things = !(isCurrency(active?.unit) || envelopes.includes(active)) || amount === 1 || direct?.item === active;
      const after = direct || directPart ? null : unitAt(i + length);
      const singleWord = length === 1 && (DIGITS.has(keys[i]) || keys[i] === TRAM);
      // "cô Bảy năm mươi", "Văn Ba 100", "Hai Lúa": a lone number word is part of the name unless a unit follows.
      if (onlyHonorifics(name) && numeral(words[i]) === null) { buffer.push(words[i]); i += 1; continue; }
      if (singleWord && !after && !direct && !directPart && !envelopeWord(i + length)) { buffer.push(words[i]); i += 1; continue; }

      i += length;
      if (envelopes.length && !(direct && things) && !directPart && (envelopeSaid || after?.money || envelopeWord(i) || (ENVELOPE_UNITS.has(keys[i]) && envelopeWord(i + 1))
        || (envelopes.includes(active) && (!after || ENVELOPE_UNITS.has(keys[i]))))) {
        const read = readEnvelopes(amount, i);
        i = read.next;
        buffer = [];
        name = onlyName(name, isKnown);
        if (read.unsure) { events.push({ type: 'unsure', item: read.unsure, amount, name: titleCase(name) }); continue; }
        if (!read.item || !Number.isInteger(read.amount) || read.amount < 1 || !name.length || name.length > MAX_NAME_WORDS) { unclear = true; continue; }
        if (read.item !== active) switchTo(read.item);
        events.push({ type: 'pledge', name: titleCase(name), amount: read.amount, unit: read.item.unit || 'bao', item: read.item });
        continue;
      }
      let unit = '', pledgeItem = active;
      if (after) { unit = after.unit; i += after.length; }
      if (keys[i] === RUOI) { amount += 0.5; i += 1; }
      let which = null;
      if (direct && things) {
        i += direct.keys.length;
        if (direct.item !== active) switchTo(direct.item);
        pledgeItem = direct.item;
      } else if (directPart) {
        i += directPart.length;
        if (directPart.items.length === 1) { if (directPart.items[0] !== active) switchTo(directPart.items[0]); pledgeItem = active; }
        else if (!directPart.items.includes(active)) which = directPart.items;
      }
      if (which) { events.push({ type: 'which', items: which }); buffer = []; continue; }
      if (after?.money) {
        pledgeItem = isCurrency(active?.unit) ? active : items.find(item => isCurrency(item.unit)) || active;
      } else if (after) {
        // "Hải 1 thùng cam" while another item is open; "… 1 bao / cam / …" is a move to the next item.
        const named = findItem(i);
        const sameUnit = value => keysOf(value).join(' ') === keysOf(unit).join(' ');
        if (named && (sameUnit(named.item.unit) || !sameUnit(active?.unit))) {
          i += named.keys.length;
          if (named.item !== active) switchTo(named.item);
          pledgeItem = named.item;
        } else if (!named) {
          const namedPart = findPart(i);
          if (namedPart) {
            i += namedPart.length;
            const only = namedPart.items.includes(active) ? active : namedPart.items.length === 1 ? namedPart.items[0] : null;
            if (!only) { events.push({ type: 'which', items: namedPart.items }); buffer = []; continue; }
            if (only !== active) switchTo(only);
            pledgeItem = only;
          }
        }
      }
      name = onlyName(name, isKnown);
      if (!name.length || name.length > MAX_NAME_WORDS || !(amount > 0) || !pledgeItem) unclear = true;
      else events.push({ type: 'pledge', name: titleCase(name), amount, unit: unit || pledgeItem.unit || '', item: pledgeItem });
      buffer = [];
      continue;
    }
    if (!buffer.length && numeral(words[i]) !== null) {   // a figure with no name before it
      unclear = true;
      i += 1 + (unitAt(i + 1)?.length || 0);
      continue;
    }
    buffer.push(words[i]);
    i += 1;
  }

  const rest = isFillerOnly(buffer) ? [] : buffer;
  return { events, rest: rest.length <= MAX_NAME_WORDS ? rest : [], unclear: unclear || rest.length > 0 };
}

export const formatAmount = (amount, unit) => {
  const number = Number(amount).toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (isCurrency(unit)) return `$${number}`;
  return unit ? `${number} ${unit}` : number;
};

// Red envelopes are stored as a count and shown with the money they make: 10 of $5 → "$50 (10 bao)".
export function pledgeText(item, amount, unit) {
  const value = envelopeValue(item);
  if (!value || unit !== (item.unit || 'bao')) return formatAmount(amount, unit);
  const money = formatAmount(amount * value, '$');
  return Number(amount) === 1 ? money : `${money} (${formatAmount(amount, unit)})`;
}
