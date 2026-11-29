import { describe, expect, it } from 'vitest';
import { numberInWords, paymentAnnouncement, rupeesInWords } from '../../shared/words';

const CASES: [number, string, string, string][] = [
  // rupees, Hindi, English, Marathi
  [0, 'शून्य', 'zero', 'शून्य'],
  [45, 'पैंतालीस', 'forty-five', 'पंचेचाळीस'],
  [300, 'तीन सौ', 'three hundred', 'तीनशे'],
  [1240, 'एक हज़ार दो सौ चालीस', 'one thousand two hundred and forty', 'एक हजार दोनशे चाळीस'],
  [12000, 'बारह हज़ार', 'twelve thousand', 'बारा हजार'],
  [132000, 'एक लाख बत्तीस हज़ार', 'one lakh thirty-two thousand', 'एक लाख बत्तीस हजार'],
  [720000, 'सात लाख बीस हज़ार', 'seven lakh twenty thousand', 'सात लाख वीस हजार'],
];

describe('Indian number words for the Soundbox', () => {
  it.each(CASES)('%i rupees in Hindi, English and Marathi', (n, hi, en, mr) => {
    expect(numberInWords(n, 'hi')).toBe(hi);
    expect(numberInWords(n, 'en')).toBe(en);
    expect(numberInWords(n, 'mr')).toBe(mr);
  });

  it('handles the edges people actually pay', () => {
    expect(numberInWords(100, 'mr')).toBe('शंभर');
    expect(numberInWords(140, 'mr')).toBe('एकशे चाळीस');
    expect(numberInWords(100, 'hi')).toBe('एक सौ');
    expect(numberInWords(1045, 'en')).toBe('one thousand and forty-five');
    expect(numberInWords(2_50_00_000, 'en')).toBe('two crore fifty lakh');
    expect(numberInWords(2_50_00_000, 'hi')).toBe('दो करोड़ पचास लाख');
    expect(numberInWords(2_50_00_000, 'mr')).toBe('दोन कोटी पन्नास लाख');
    expect(() => numberInWords(-1, 'en')).toThrow();
    expect(() => numberInWords(1.5, 'hi')).toThrow();
  });

  it('builds the full announcement from paise, whole rupees only', () => {
    expect(rupeesInWords(1240, 'en')).toBe('one thousand two hundred and forty rupees');
    expect(rupeesInWords(1, 'en')).toBe('one rupee');
    expect(paymentAnnouncement(124000, 'hi')).toBe('पेटीएम पर एक हज़ार दो सौ चालीस रुपये प्राप्त हुए');
    expect(paymentAnnouncement(124000, 'en')).toBe('Received one thousand two hundred and forty rupees on Paytm');
    expect(paymentAnnouncement(124000, 'mr')).toBe('पेटीएम वर एक हजार दोनशे चाळीस रुपये मिळाले');
    expect(paymentAnnouncement(4599, 'en')).toBe('Received forty-five rupees on Paytm');
  });
});
