/**
 * Whole rupees in words, Indian grouping (hazaar / lakh / crore), for the Soundbox to speak.
 * hi and mr return Devanagari (what Hindi/Marathi voices read best); en returns Indian English.
 * Amounts always come from code; this only turns a number into words.
 */
export type SpeechLang = 'hi' | 'en' | 'mr';

const HI_1_99 = [
  'शून्य', 'एक', 'दो', 'तीन', 'चार', 'पाँच', 'छह', 'सात', 'आठ', 'नौ',
  'दस', 'ग्यारह', 'बारह', 'तेरह', 'चौदह', 'पंद्रह', 'सोलह', 'सत्रह', 'अठारह', 'उन्नीस',
  'बीस', 'इक्कीस', 'बाईस', 'तेईस', 'चौबीस', 'पच्चीस', 'छब्बीस', 'सत्ताईस', 'अट्ठाईस', 'उनतीस',
  'तीस', 'इकतीस', 'बत्तीस', 'तैंतीस', 'चौंतीस', 'पैंतीस', 'छत्तीस', 'सैंतीस', 'अड़तीस', 'उनतालीस',
  'चालीस', 'इकतालीस', 'बयालीस', 'तैंतालीस', 'चवालीस', 'पैंतालीस', 'छियालीस', 'सैंतालीस', 'अड़तालीस', 'उनचास',
  'पचास', 'इक्यावन', 'बावन', 'तिरेपन', 'चौवन', 'पचपन', 'छप्पन', 'सत्तावन', 'अट्ठावन', 'उनसठ',
  'साठ', 'इकसठ', 'बासठ', 'तिरेसठ', 'चौंसठ', 'पैंसठ', 'छियासठ', 'सड़सठ', 'अड़सठ', 'उनहत्तर',
  'सत्तर', 'इकहत्तर', 'बहत्तर', 'तिहत्तर', 'चौहत्तर', 'पचहत्तर', 'छिहत्तर', 'सतहत्तर', 'अठहत्तर', 'उन्यासी',
  'अस्सी', 'इक्यासी', 'बयासी', 'तिरासी', 'चौरासी', 'पचासी', 'छियासी', 'सत्तासी', 'अट्ठासी', 'नवासी',
  'नब्बे', 'इक्यानवे', 'बानवे', 'तिरानवे', 'चौरानवे', 'पंचानवे', 'छियानवे', 'सत्तानवे', 'अट्ठानवे', 'निन्यानवे',
];

const MR_1_99 = [
  'शून्य', 'एक', 'दोन', 'तीन', 'चार', 'पाच', 'सहा', 'सात', 'आठ', 'नऊ',
  'दहा', 'अकरा', 'बारा', 'तेरा', 'चौदा', 'पंधरा', 'सोळा', 'सतरा', 'अठरा', 'एकोणीस',
  'वीस', 'एकवीस', 'बावीस', 'तेवीस', 'चोवीस', 'पंचवीस', 'सव्वीस', 'सत्तावीस', 'अठ्ठावीस', 'एकोणतीस',
  'तीस', 'एकतीस', 'बत्तीस', 'तेहतीस', 'चौतीस', 'पस्तीस', 'छत्तीस', 'सदतीस', 'अडतीस', 'एकोणचाळीस',
  'चाळीस', 'एक्केचाळीस', 'बेचाळीस', 'त्रेचाळीस', 'चव्वेचाळीस', 'पंचेचाळीस', 'सेहेचाळीस', 'सत्तेचाळीस', 'अठ्ठेचाळीस', 'एकोणपन्नास',
  'पन्नास', 'एक्कावन्न', 'बावन्न', 'त्रेपन्न', 'चोपन्न', 'पंचावन्न', 'छप्पन्न', 'सत्तावन्न', 'अठ्ठावन्न', 'एकोणसाठ',
  'साठ', 'एकसष्ट', 'बासष्ट', 'त्रेसष्ट', 'चौसष्ट', 'पासष्ट', 'सहासष्ट', 'सदुसष्ट', 'अडुसष्ट', 'एकोणसत्तर',
  'सत्तर', 'एक्काहत्तर', 'बाहत्तर', 'त्र्याहत्तर', 'चौऱ्याहत्तर', 'पंच्याहत्तर', 'शहात्तर', 'सत्याहत्तर', 'अठ्ठ्याहत्तर', 'एकोणऐंशी',
  'ऐंशी', 'एक्याऐंशी', 'ब्याऐंशी', 'त्र्याऐंशी', 'चौऱ्याऐंशी', 'पंच्याऐंशी', 'शहाऐंशी', 'सत्त्याऐंशी', 'अठ्ठ्याऐंशी', 'एकोणनव्वद',
  'नव्वद', 'एक्याण्णव', 'ब्याण्णव', 'त्र्याण्णव', 'चौऱ्याण्णव', 'पंच्याण्णव', 'शहाण्णव', 'सत्त्याण्णव', 'अठ्ठ्याण्णव', 'नव्व्याण्णव',
];
const MR_HUNDREDS = ['', 'शंभर', 'दोनशे', 'तीनशे', 'चारशे', 'पाचशे', 'सहाशे', 'सातशे', 'आठशे', 'नऊशे'];

const EN_ONES = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen'];
const EN_TENS = ['', '', 'twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

function en99(n: number) {
  if (n < 20) return EN_ONES[n];
  const t = Math.floor(n / 10);
  const o = n % 10;
  return o ? `${EN_TENS[t]}-${EN_ONES[o]}` : EN_TENS[t];
}

/** Splits n into crore / lakh / thousand / hundred / rest (Indian grouping). */
function groups(n: number) {
  return {
    crore: Math.floor(n / 1e7),
    lakh: Math.floor((n % 1e7) / 1e5),
    thousand: Math.floor((n % 1e5) / 1e3),
    hundred: Math.floor((n % 1e3) / 100),
    rest: n % 100,
  };
}

export function numberInWords(n: number, lang: SpeechLang): string {
  if (!Number.isSafeInteger(n) || n < 0) throw new Error('numberInWords needs a whole number of rupees');
  if (n === 0) return lang === 'en' ? 'zero' : 'शून्य';
  const g = groups(n);
  const parts: string[] = [];
  if (lang === 'en') {
    // crores above 99 are read recursively ("one hundred and twenty crore")
    if (g.crore) parts.push(`${g.crore < 100 ? en99(g.crore) : numberInWords(g.crore, 'en')} crore`);
    if (g.lakh) parts.push(`${en99(g.lakh)} lakh`);
    if (g.thousand) parts.push(`${en99(g.thousand)} thousand`);
    if (g.hundred) parts.push(`${EN_ONES[g.hundred]} hundred`);
    if (g.rest) parts.push(parts.length ? `and ${en99(g.rest)}` : en99(g.rest));
    return parts.join(' ');
  }
  const small = lang === 'hi' ? HI_1_99 : MR_1_99;
  const scale = lang === 'hi' ? { crore: 'करोड़', lakh: 'लाख', thousand: 'हज़ार' } : { crore: 'कोटी', lakh: 'लाख', thousand: 'हजार' };
  if (g.crore) parts.push(`${g.crore < 100 ? small[g.crore] : numberInWords(g.crore, lang)} ${scale.crore}`);
  if (g.lakh) parts.push(`${small[g.lakh]} ${scale.lakh}`);
  if (g.thousand) parts.push(`${small[g.thousand]} ${scale.thousand}`);
  if (g.hundred) {
    if (lang === 'hi') parts.push(`${small[g.hundred]} सौ`);
    // Marathi: 100 alone is "शंभर", 100 followed by more is "एकशे"
    else parts.push(g.hundred === 1 && g.rest ? 'एकशे' : MR_HUNDREDS[g.hundred]);
  }
  if (g.rest) parts.push(small[g.rest]);
  return parts.join(' ');
}

/** "एक हज़ार दो सौ चालीस रुपये" / "one thousand two hundred and forty rupees" / "एक हजार दोनशे चाळीस रुपये" */
export function rupeesInWords(rupees: number, lang: SpeechLang): string {
  const w = numberInWords(rupees, lang);
  if (lang === 'en') return `${w} ${rupees === 1 ? 'rupee' : 'rupees'}`;
  return `${w} रुपये`;
}

/** The full sentence the Soundbox speaks for a confirmed payment. */
export function paymentAnnouncement(amountPaise: number, lang: SpeechLang): string {
  const rupees = Math.floor(amountPaise / 100);
  const words = rupeesInWords(rupees, lang);
  if (lang === 'hi') return `पेटीएम पर ${words} प्राप्त हुए`;
  if (lang === 'mr') return `पेटीएम वर ${words} मिळाले`;
  return `Received ${words} on Paytm`;
}
