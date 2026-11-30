/**
 * Fictional demo data. Everything here is invented: names, addresses and phone numbers do not
 * refer to real people. Coordinates are rough district centres in the Helsinki region.
 *
 * Data is generated relative to a "demo day" so the demo always works on the day it is opened.
 * The demo day is hand-crafted (so the sick-call scenario is interesting and repeatable);
 * the following working days are generated with a seeded random generator.
 */
import { addDays, isoWeekday, parseTime } from "@/lib/planner/time";
import type {
  AccessMethod,
  Cleaner,
  Customer,
  NotifyPreference,
  Visit,
  VisitHistory,
  VisitType,
} from "@/lib/planner/types";

export interface DemoData {
  demoDate: string;
  cleaners: Cleaner[];
  customers: Customer[];
  visits: Visit[];
  history: VisitHistory;
  /** The cleaner who "calls in sick" in the guided scenario */
  scenarioCleanerId: string;
}

const D = {
  kallio: { lat: 60.1841, lng: 24.9497 },
  sornainen: { lat: 60.1872, lng: 24.9652 },
  toolo: { lat: 60.1786, lng: 24.9196 },
  pasila: { lat: 60.1989, lng: 24.9339 },
  kumpula: { lat: 60.2085, lng: 24.9626 },
  munkkiniemi: { lat: 60.1985, lng: 24.8756 },
  lauttasaari: { lat: 60.159, lng: 24.879 },
  kamppi: { lat: 60.1685, lng: 24.9316 },
  herttoniemi: { lat: 60.1951, lng: 25.0358 },
  kulosaari: { lat: 60.1867, lng: 25.0079 },
  vuosaari: { lat: 60.2093, lng: 25.1428 },
  malmi: { lat: 60.2511, lng: 25.0118 },
  oulunkyla: { lat: 60.2297, lng: 24.9655 },
  tapiola: { lat: 60.1757, lng: 24.8053 },
  leppavaara: { lat: 60.2193, lng: 24.8137 },
  tikkurila: { lat: 60.2925, lng: 25.0442 },
} as const;
type District = keyof typeof D;

const DISTRICT_NAMES: Record<District, string> = {
  kallio: "Kallio",
  sornainen: "Sörnäinen",
  toolo: "Töölö",
  pasila: "Pasila",
  kumpula: "Kumpula",
  munkkiniemi: "Munkkiniemi",
  lauttasaari: "Lauttasaari",
  kamppi: "Kamppi",
  herttoniemi: "Herttoniemi",
  kulosaari: "Kulosaari",
  vuosaari: "Vuosaari",
  malmi: "Malmi",
  oulunkyla: "Oulunkylä",
  tapiola: "Tapiola (Espoo)",
  leppavaara: "Leppävaara (Espoo)",
  tikkurila: "Tikkurila (Vantaa)",
};

const H = (t: string) => parseTime(t);

const cleaner = (
  id: string,
  name: string,
  home: District,
  workDays: number[] = [1, 2, 3, 4, 5],
): Cleaner => ({
  id,
  name,
  home: { ...D[home] },
  workDays,
  shiftStartMin: H("8.00"),
  shiftEndMin: H("17.00"),
});

const CLEANERS: Cleaner[] = [
  cleaner("liisa", "Liisa K.", "kallio"),
  cleaner("matti", "Matti R.", "toolo"),
  cleaner("sanna", "Sanna L.", "pasila"),
  cleaner("jari", "Jari H.", "herttoniemi"),
  cleaner("aino", "Aino V.", "lauttasaari", [2, 3, 4, 5]),
  cleaner("mikko", "Mikko S.", "tapiola"),
  cleaner("noora", "Noora P.", "tikkurila", [1, 2, 3, 4]),
  cleaner("elina", "Elina M.", "vuosaari"),
];

const SURNAMES = [
  "Laaksonen", "Nieminen", "Heikkilä", "Koskinen", "Järvinen", "Lehtonen", "Saarinen",
  "Salminen", "Turunen", "Rantanen", "Mattila", "Hiltunen", "Peltonen", "Lindholm", "Aaltonen",
  "Hakala", "Lundqvist", "Mäkelä", "Kallio", "Vainio", "Ahonen", "Laine", "Karppinen", "Sundström",
  "Halonen", "Kettunen", "Ojala", "Leino", "Seppälä", "Tuominen", "Rautio", "Kivelä", "Huttunen",
  "Väisänen", "Pitkänen", "Holm", "Nyström", "Manninen", "Riihimäki", "Lahtinen",
];

/** Deterministic PRNG so every reset produces the same data. */
function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The demo's clock: the sick call arrives at 6.45. The planner uses it as "now", so nobody is sent
 * before it. A fixed clock keeps the scenario the same whenever the demo is opened; a real system
 * would pass the current time.
 */
export const DEMO_CLOCK_MIN = 6 * 60 + 45;

/** Today if it is a weekday, otherwise the next Monday. */
export function pickDemoDate(today: string): string {
  let d = today;
  while (isoWeekday(d) > 5) d = addDays(d, 1);
  return d;
}

const PRICE_PER_HOUR: Record<VisitType, number> = {
  regular: 52,
  one_off: 58,
  move_out: 62,
  windows: 60,
};
const priceFor = (type: VisitType, durationMin: number) =>
  Math.round((PRICE_PER_HOUR[type] * durationMin) / 60);

export function generateDemoData(today: string): DemoData {
  const demoDate = pickDemoDate(today);
  const rnd = mulberry32(20261203);
  const pick = <T,>(xs: readonly T[]) => xs[Math.floor(rnd() * xs.length)];

  const customers: Customer[] = [];
  const visits: Visit[] = [];
  const history: VisitHistory = {};
  let surnameIdx = 0;

  const addCustomer = (
    district: District,
    regularCleanerId: string,
    extra: Partial<Customer> = {},
  ): Customer => {
    const id = `c${(customers.length + 1).toString().padStart(3, "0")}`;
    const jitter = () => (rnd() - 0.5) * 0.008;
    const access: AccessMethod = pick(["key_office", "key_office", "door_code", "door_code", "customer_opens"]);
    const hasPets = rnd() < 0.25;
    const c: Customer = {
      id,
      name: `${SURNAMES[surnameIdx++ % SURNAMES.length]}`,
      district: DISTRICT_NAMES[district],
      lat: D[district].lat + jitter(),
      lng: D[district].lng + jitter(),
      access,
      hasPets,
      petAllergy: !hasPets && rnd() < 0.1,
      regularCleanerId,
      notifyPreference: pick<NotifyPreference>(["sms", "sms", "email", "none"]),
      ...extra,
    };
    customers.push(c);
    // The regular cleaner has visited many times; one or two colleagues have filled in before.
    history[`${regularCleanerId}:${id}`] = 6 + Math.floor(rnd() * 20);
    const colleague = pick(CLEANERS).id;
    if (colleague !== regularCleanerId && rnd() < 0.5) {
      history[`${colleague}:${id}`] = 1 + Math.floor(rnd() * 4);
    }
    return c;
  };

  const addVisit = (
    date: string,
    customer: Customer,
    cleanerId: string,
    start: string,
    durationMin: number,
    type: VisitType = "regular",
  ) => {
    visits.push({
      id: `v${(visits.length + 1).toString().padStart(4, "0")}`,
      customerId: customer.id,
      cleanerId,
      date,
      startMin: H(start),
      durationMin,
      price: priceFor(type, durationMin),
      type,
      status: "scheduled",
    });
  };

  // ---- Demo day: hand-crafted so the scenario shows every rule -------------------------------
  // Liisa (Kallio) calls in sick. Her three visits:
  //  1. Sörnäinen 8.00, regular – easy, several colleagues nearby.
  //  2. Kumpula 11.00, customer opens the door – the substitute arrives >30 min late.
  //  3. Kallio 13.30, pet-allergic household – the only nearby free cleaner comes from a dog home
  //     and everyone else is busy, so it is proposed for a later day.
  const d0 = demoDate;
  const L1 = addCustomer("sornainen", "liisa", { access: "key_office", hasPets: false, petAllergy: false, notifyPreference: "sms" });
  const L2 = addCustomer("kumpula", "liisa", { access: "customer_opens", hasPets: false, petAllergy: false, notifyPreference: "sms" });
  const L3 = addCustomer("kallio", "liisa", { access: "door_code", hasPets: false, petAllergy: true, notifyPreference: "email" });
  addVisit(d0, L1, "liisa", "8.00", 150);
  addVisit(d0, L2, "liisa", "11.00", 120);
  addVisit(d0, L3, "liisa", "13.30", 120);

  const day0: Record<string, [District, string, number, Partial<Customer>?][]> = {
    // Matti: busy in Töölö until 11.30, then Kamppi at 14.00
    matti: [["toolo", "8.00", 210], ["kamppi", "14.00", 150]],
    // Sanna: free morning -> takes Sörnäinen 8.00. Her 12.30 visit is a dog home, which later
    // rules her out of the pet-allergic household at 13.30.
    sanna: [["pasila", "12.30", 120, { hasPets: true, petAllergy: false }], ["oulunkyla", "15.00", 120]],
    // Jari: busy in Herttoniemi until 11.15 -> reaches Kumpula >30 min late (door confirmation)
    jari: [["herttoniemi", "8.00", 195], ["kulosaari", "14.00", 150]],
    aino: [["lauttasaari", "8.00", 180], ["munkkiniemi", "11.30", 180], ["lauttasaari", "15.00", 120]],
    mikko: [["tapiola", "8.00", 180], ["leppavaara", "11.30", 180], ["tapiola", "15.00", 120]],
    noora: [["tikkurila", "8.00", 180], ["malmi", "11.30", 180], ["tikkurila", "15.00", 120]],
    elina: [["vuosaari", "8.00", 180], ["vuosaari", "11.30", 180], ["herttoniemi", "15.00", 120]],
  };
  for (const [cleanerId, slots] of Object.entries(day0)) {
    const c = CLEANERS.find((x) => x.id === cleanerId)!;
    if (!c.workDays.includes(isoWeekday(d0))) continue;
    for (const [district, start, dur, extra] of slots) {
      addVisit(d0, addCustomer(district, cleanerId, { petAllergy: false, ...extra }), cleanerId, start, dur);
    }
  }

  // ---- Following working days: generated --------------------------------------------------
  const HOME_DISTRICTS: Record<string, District[]> = {
    liisa: ["kallio", "sornainen", "kumpula"],
    matti: ["toolo", "kamppi", "munkkiniemi"],
    sanna: ["pasila", "oulunkyla", "kumpula"],
    jari: ["herttoniemi", "kulosaari", "sornainen"],
    aino: ["lauttasaari", "kamppi", "munkkiniemi"],
    mikko: ["tapiola", "leppavaara"],
    noora: ["tikkurila", "malmi"],
    elina: ["vuosaari", "herttoniemi"],
  };
  let date = d0;
  for (let day = 0; day < 6; day++) {
    date = addDays(date, 1);
    while (isoWeekday(date) > 5) date = addDays(date, 1);
    for (const c of CLEANERS) {
      if (!c.workDays.includes(isoWeekday(date))) continue;
      // 1–3 visits per day; leave gaps so rescheduling has somewhere to go
      const count = 1 + Math.floor(rnd() * 3);
      let t = H("8.00");
      for (let i = 0; i < count; i++) {
        const dur = pick([120, 150, 180]);
        if (t + dur > c.shiftEndMin) break;
        const cust = addCustomer(pick(HOME_DISTRICTS[c.id]), c.id);
        const startMin = t;
        addVisit(date, cust, c.id, `${Math.floor(startMin / 60)}.${String(startMin % 60).padStart(2, "0")}`, dur, rnd() < 0.1 ? "windows" : "regular");
        // Next visit after a short transfer: real schedules avoid long idle gaps
        t = startMin + dur + 30;
      }
    }
  }

  return { demoDate, cleaners: CLEANERS, customers, visits, history, scenarioCleanerId: "liisa" };
}
