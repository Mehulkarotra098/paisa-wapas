import { rs } from '../../shared/money.js';
import type { Customer, LedgerItem, PayerType } from './bakipay.js';

/**
 * Sharma General Store's wider customer book: realistic, invented people (masked phone numbers) so the
 * merchant's book looks like a real shop's. None of them has a bill or a payment today, so today's
 * collected / old-dues / today's-purchases totals and every scripted number stay exactly as before.
 * Lines are [label, date, amount ₹, still open ₹].
 */
type Line = [label: string, date: string, amount: number, open: number];
interface Row {
  id: string;
  name: string;
  phone: string;
  payerType: PayerType;
  lastPaid: string;
  lines: Line[];
}

const ROWS: Row[] = [
  { id: 'farhan', name: 'Farhan Qureshi', phone: '3318', payerType: 'PARTS', lastPaid: '2026-11-21', lines: [['Monthly ration', '2026-11-02', 2400, 900], ['Rice 5 kg', '2026-11-16', 340, 340]] },
  { id: 'lakshmi', name: 'Lakshmi Iyer', phone: '7702', payerType: 'FULL', lastPaid: '2026-11-25', lines: [['Monthly ration', '2026-10-30', 2100, 0], ['Filter coffee powder', '2026-11-26', 260, 260]] },
  { id: 'gurpreet', name: 'Gurpreet Kaur', phone: '5149', payerType: 'FULL', lastPaid: '2026-11-27', lines: [['Atta 10 kg', '2026-11-20', 480, 0], ['Ghee 1 L', '2026-11-20', 620, 0]] },
  { id: 'joseph', name: "Joseph D'Souza", phone: '2265', payerType: 'PARTS', lastPaid: '2026-11-14', lines: [['Monthly ration', '2026-10-28', 2650, 1150], ['Bread & eggs', '2026-11-22', 180, 180]] },
  { id: 'meenal', name: 'Meenal Deshpande', phone: '9031', payerType: 'FULL', lastPaid: '2026-11-24', lines: [['Toor dal 2 kg', '2026-11-18', 330, 0], ['Sugar 2 kg', '2026-11-25', 96, 96]] },
  { id: 'arjun', name: 'Arjun Reddy', phone: '4487', payerType: 'PARTS', lastPaid: '2026-11-10', lines: [['Rice 25 kg', '2026-10-21', 1450, 650], ['Cooking oil 5 L', '2026-11-12', 790, 790]] },
  { id: 'fatima', name: 'Fatima Shaikh', phone: '6620', payerType: 'PARTS', lastPaid: '2026-11-19', lines: [['Monthly ration', '2026-11-03', 1980, 480], ['Milk (month)', '2026-11-01', 1560, 560]] },
  { id: 'rohit', name: 'Rohit Agarwal', phone: '1904', payerType: 'FULL', lastPaid: '2026-11-28', lines: [['Dry fruits', '2026-11-08', 1240, 0]] },
  { id: 'sneha', name: 'Sneha Patil', phone: '8356', payerType: 'FULL', lastPaid: '2026-11-23', lines: [['Tea 1 kg', '2026-11-23', 410, 0], ['Detergent', '2026-11-27', 230, 230]] },
  { id: 'debashish', name: 'Debashish Ghosh', phone: '5573', payerType: 'PARTS', lastPaid: '2026-11-06', lines: [['Mustard oil 5 L', '2026-10-25', 860, 360], ['Rice 10 kg', '2026-11-11', 620, 620], ['Biscuits', '2026-11-20', 90, 90]] },
  { id: 'priya', name: 'Priya Nair', phone: '2810', payerType: 'FULL', lastPaid: '2026-11-26', lines: [['Coconut oil 1 L', '2026-11-26', 290, 0]] },
  { id: 'kiran', name: 'Kiran Shah', phone: '7146', payerType: 'PARTS', lastPaid: '2026-11-12', lines: [['Monthly ration', '2026-10-31', 2300, 800], ['Snacks for guests', '2026-11-15', 450, 450]] },
  { id: 'imtiaz', name: 'Imtiaz Ansari', phone: '3962', payerType: 'STOP', lastPaid: '2026-09-02', lines: [['Monthly ration', '2026-08-30', 2200, 2200], ['Atta 10 kg', '2026-09-14', 470, 470]] },
  { id: 'anjali', name: 'Anjali Kulkarni', phone: '6418', payerType: 'FULL', lastPaid: '2026-11-22', lines: [['Groceries', '2026-11-22', 560, 0], ['Paneer & curd', '2026-11-26', 210, 210]] },
  { id: 'sunil', name: 'Sunil Yadav', phone: '0759', payerType: 'PARTS', lastPaid: '2026-11-08', lines: [['Monthly ration', '2026-10-29', 1900, 700], ['Gas lighter & matches', '2026-11-09', 60, 60]] },
  { id: 'mary', name: 'Mary Fernandes', phone: '1583', payerType: 'FULL', lastPaid: '2026-11-27', lines: [['Baking supplies', '2026-11-20', 640, 0]] },
  { id: 'ravindra', name: 'Ravindra Gowda', phone: '9240', payerType: 'PARTS', lastPaid: '2026-11-17', lines: [['Ragi & rice', '2026-11-04', 880, 380], ['Cooking oil 1 L', '2026-11-21', 165, 165]] },
  { id: 'pooja', name: 'Pooja Mishra', phone: '4325', payerType: 'FULL', lastPaid: '2026-11-25', lines: [['School tiffin items', '2026-11-24', 320, 320]] },
  { id: 'tenzin', name: 'Tenzin Norbu', phone: '8091', payerType: 'FULL', lastPaid: '2026-11-20', lines: [['Noodles & tea', '2026-11-19', 280, 0]] },
  { id: 'ayesha', name: 'Ayesha Khan', phone: '5687', payerType: 'PARTS', lastPaid: '2026-11-15', lines: [['Monthly ration', '2026-11-01', 2050, 1050], ['Dates & dry fruits', '2026-11-18', 380, 380]] },
  { id: 'vikram', name: 'Vikram Rathod', phone: '2978', payerType: 'STOP', lastPaid: '2026-08-18', lines: [['Monthly ration', '2026-08-05', 2600, 1600], ['Cold drinks crate', '2026-08-20', 540, 540]] },
  { id: 'nandini', name: 'Nandini Bose', phone: '6134', payerType: 'FULL', lastPaid: '2026-11-28', lines: [['Sweets for puja', '2026-11-12', 720, 0]] },
  { id: 'manoj', name: 'Manoj Pandey', phone: '3846', payerType: 'PARTS', lastPaid: '2026-11-05', lines: [['Atta & rice', '2026-10-27', 1180, 580], ['Toor dal', '2026-11-13', 260, 260]] },
  { id: 'zubin', name: 'Zubin Mistry', phone: '7491', payerType: 'FULL', lastPaid: '2026-11-21', lines: [['Groceries', '2026-11-21', 930, 0]] },
  { id: 'lalita', name: 'Lalita Murmu', phone: '0562', payerType: 'PARTS', lastPaid: '2026-11-18', lines: [['Rice 10 kg', '2026-11-06', 600, 200], ['Soap & oil', '2026-11-19', 150, 150]] },
  { id: 'balwinder', name: 'Balwinder Singh', phone: '8817', payerType: 'FULL', lastPaid: '2026-11-26', lines: [['Milk (month)', '2026-10-31', 1620, 0], ['Butter', '2026-11-27', 115, 115]] },
  { id: 'rekha', name: 'Rekha Jadhav', phone: '4203', payerType: 'STOP', lastPaid: '2026-09-21', lines: [['Monthly ration', '2026-09-03', 1850, 1350]] },
];

/** Masked so only the last four digits show, like a real shop app: +91 XXXXX X1234. */
export const maskPhone = (last4: string) => `+91 XXXXX X${last4}`;

/** Phones for the five scripted customers (masked, invented). */
export const SCRIPTED_PHONES: Record<string, string> = { ramesh: '4417', sunita: '0021', anil: '6630', kavita: '2194', amit: '8852' };

export function seedCustomerBook(): Record<string, Customer> {
  const out: Record<string, Customer> = {};
  for (const r of ROWS) {
    const items: LedgerItem[] = r.lines.map(([label, date, amount, open], i) => ({
      id: `${r.id.slice(0, 3).toUpperCase()}-OLD-${i + 1}`,
      kind: 'OLD',
      label,
      date,
      amountPaise: rs(amount),
      openPaise: rs(open),
      seq: i + 1,
    }));
    out[r.id] = { id: r.id, name: r.name, phone: maskPhone(r.phone), ledgerVersion: 1, items, payerType: r.payerType, lastPaid: r.lastPaid };
  }
  return out;
}
