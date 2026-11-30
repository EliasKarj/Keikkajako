import { fmtDate, fmtTime } from "./time";
import type { Cleaner, Customer, Plan, Visit } from "./types";

export interface OutgoingMessage {
  visitId: string;
  channel: "sms" | "email" | "internal";
  recipient: string;
  body: string;
}

const ACCESS_TEXT: Record<Customer["access"], string> = {
  key_office: "avain toimistolta",
  door_code: "ovikoodi asiakaskortissa",
  customer_opens: "asiakas avaa oven",
};

const SIGNATURE = "Terveisin, Keikkajako (demo)";
const firstName = (c: Cleaner) => c.name.split(" ")[0];
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/**
 * Builds the messages a plan would send. Nothing is actually sent in the demo:
 * the messages are stored in the outbox and shown to the supervisor.
 *
 * Rules:
 * - The customer is told in the channel they chose; "none" means no message for a normal swap.
 * - If the door must be confirmed, the customer is contacted by SMS anyway, because the visit
 *   cannot happen without an answer (Kotova's terms).
 * - The substitute always gets an internal message with what they need to know at the door.
 * - If the visit extends the substitute's planned day, the message is a question (K/E) and the
 *   customer is not told yet: telling them before the cleaner agrees could be a broken promise.
 */
export function buildMessages(
  plan: Plan,
  visits: Visit[],
  customers: Customer[],
  cleaners: Cleaner[],
): OutgoingMessage[] {
  const visitById = new Map(visits.map((v) => [v.id, v]));
  const customerById = new Map(customers.map((c) => [c.id, c]));
  const cleanerById = new Map(cleaners.map((c) => [c.id, c]));
  const out: OutgoingMessage[] = [];

  for (const a of plan.assignments) {
    const visit = visitById.get(a.visitId)!;
    const customer = customerById.get(visit.customerId)!;
    const substitute = cleanerById.get(a.chosen.cleanerId)!;
    const time = fmtTime(a.chosen.newStartMin);
    const isRegular = customer.regularCleanerId === plan.absentCleanerId;
    const who = isRegular ? "Vakiosiivoojasi" : "Siivoojasi";
    const day = fmtDate(visit.date);

    // If the substitute's consent is needed, ask them first; the customer is told once they agree
    if (a.chosen.needsCleanerConsent) {
      // no customer message yet
    } else if (a.chosen.needsDoorConfirmation) {
      out.push({
        visitId: visit.id,
        channel: "sms",
        recipient: customer.name,
        body:
          `Hei! ${who} on estynyt ${day}. Siivouksen tekee ${firstName(substitute)}, ` +
          `joka saapuu klo ${time} (${a.chosen.delayMin} min sovittua myöhemmin). ` +
          `Pääsetkö avaamaan oven silloin? Vastaa K tai E. ${SIGNATURE}`,
      });
    } else if (customer.notifyPreference !== "none") {
      out.push({
        visitId: visit.id,
        channel: customer.notifyPreference,
        recipient: customer.name,
        body:
          `Hei! ${who} on estynyt, joten siivouksen ${day} tekee ${firstName(substitute)} klo ${time}. ` +
          (isRegular ? "Vakiosiivoojasi palaa seuraavalla kerralla. " : "") +
          SIGNATURE,
      });
    }

    const notes = [
      `sisäänpääsy: ${ACCESS_TEXT[customer.access]}`,
      customer.petAllergy ? "allergikkokoti" : null,
      customer.hasPets ? "lemmikkejä" : null,
    ].filter(Boolean);
    const details =
      `${fmtDate(visit.date)} klo ${time}: ${customer.name}, ${customer.district}, ` +
      `${visit.durationMin} min. ${capitalize(notes.join(", "))}.`;
    out.push({
      visitId: visit.id,
      channel: "internal",
      recipient: substitute.name,
      body: a.chosen.needsCleanerConsent
        ? `Pystytkö ottamaan sijaiskeikan ${details} Päiväsi pitenisi ` +
          `${(a.chosen.dayExtensionMin / 60).toLocaleString("fi-FI", { maximumFractionDigits: 1 })} h. Vastaa K tai E.`
        : `Uusi keikka ${details}` + (a.chosen.needsDoorConfirmation ? " Odota asiakkaan vahvistusta oven avauksesta." : ""),
    });
  }

  for (const r of plan.reschedules) {
    const visit = visitById.get(r.visitId)!;
    const customer = customerById.get(visit.customerId)!;
    const channel = customer.notifyPreference === "email" ? "email" : "sms";
    out.push({
      visitId: visit.id,
      channel,
      recipient: customer.name,
      body: r.proposal
        ? `Hei! Valitettavasti siivouksesi ${fmtDate(visit.date)} klo ${fmtTime(visit.startMin)} ei onnistu. ` +
          `Ehdotamme uudeksi ajaksi ${fmtDate(r.proposal.date)} klo ${fmtTime(r.proposal.startMin)}. ` +
          `Sopiiko? Vastaa K tai E. ${SIGNATURE}`
        : `Hei! Valitettavasti siivouksesi ${fmtDate(visit.date)} klo ${fmtTime(visit.startMin)} ei onnistu. ` +
          `Otamme yhteyttä uuden ajan sopimiseksi. ${SIGNATURE}`,
    });
  }

  return out;
}

/**
 * Messages for a manual move by the supervisor.
 * - The customer always hears about a new time (even with "none": a changed appointment is not
 *   a routine notice). A new cleaner alone follows their chosen channel.
 * - The new cleaner gets the visit details; the old one hears it was taken off their day
 *   (not when they are off sick: they are not working anyway).
 */
export function buildMoveMessages(m: {
  visit: Visit;
  customer: Customer;
  toCleaner: Cleaner;
  toStartMin: number;
  /** Null when there was no cleaner, or they are off sick */
  oldCleaner: Cleaner | null;
}): OutgoingMessage[] {
  const { visit, customer, toCleaner, toStartMin, oldCleaner } = m;
  const out: OutgoingMessage[] = [];
  const day = fmtDate(visit.date);
  const oldTime = fmtTime(visit.startMin);
  const newTime = fmtTime(toStartMin);
  const timeChanged = visit.startMin !== toStartMin;
  const cleanerChanged = visit.cleanerId !== toCleaner.id;

  if (timeChanged || customer.notifyPreference !== "none") {
    out.push({
      visitId: visit.id,
      channel: customer.notifyPreference === "email" ? "email" : "sms",
      recipient: customer.name,
      body: timeChanged
        ? `Hei! Siivouksesi ${day} siirtyy klo ${oldTime} → klo ${newTime}` +
          (cleanerChanged ? `, ja sen tekee ${firstName(toCleaner)}` : "") +
          `. Jos uusi aika ei sovi, vastaa tähän viestiin. ${SIGNATURE}`
        : `Hei! Siivouksesi ${day} klo ${newTime} tekee ${firstName(toCleaner)}. ${SIGNATURE}`,
    });
  }

  const notes = [
    `sisäänpääsy: ${ACCESS_TEXT[customer.access]}`,
    customer.petAllergy ? "allergikkokoti" : null,
    customer.hasPets ? "lemmikkejä" : null,
  ].filter(Boolean);
  if (cleanerChanged) {
    out.push({
      visitId: visit.id,
      channel: "internal",
      recipient: toCleaner.name,
      body:
        `Sinulle siirrettiin keikka ${day} klo ${newTime}: ${customer.name}, ${customer.district}, ` +
        `${visit.durationMin} min. ${capitalize(notes.join(", "))}.`,
    });
    if (oldCleaner) {
      out.push({
        visitId: visit.id,
        channel: "internal",
        recipient: oldCleaner.name,
        body: `Keikkasi ${day} klo ${oldTime} (${customer.name}) siirrettiin toiselle siivoojalle.`,
      });
    }
  } else {
    out.push({
      visitId: visit.id,
      channel: "internal",
      recipient: toCleaner.name,
      body: `Keikkasi ${day} (${customer.name}, ${customer.district}) siirtyy klo ${oldTime} → klo ${newTime}.`,
    });
  }
  return out;
}
