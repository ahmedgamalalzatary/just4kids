import type { WhatsAppAddress, WhatsAppHospital, WhatsAppRequestDetails, WhatsAppWho } from "@just4kids/db/schema";
import { extraNote, hourLabel, timeRange, type BarberVisit, type StaffNotice } from "./flow.js";
import { addressText, homeLabels, parseLabeledParts } from "./address-input.js";

const ADDRESS_FORMAT = "address 12 block 3, street 5, house 10, https://maps.app.goo.gl/...";
const STAFF_HELP = `Commands:\nyes 12 — approve request 12 (for a cancellation: cancel the reservation; for an address change: change it)\nyes 12 Lenny — approve and choose the barber\nno 12 reason — reject request 12\n${ADDRESS_FORMAT} — change the address of request 12 before approving it\nai on +96550000000 — the AI answers that client again`;
export const addressHelp = () => `Write the parts to change, separated by commas, for example:\n${ADDRESS_FORMAT}\nParts: area, block, street, house, building, avenue, floor, apartment, gate, blue number, and a Google Maps link. Arabic names work too (منطقة، قطعة، شارع، منزل، بناية، جادة، دور، شقة). Parts you leave out stay as they are.`;

const WHO_LABELS: Record<WhatsAppWho, string> = { boy: "ولد", girl: "بنت", baby: "رضيع", special: "ذوو احتياجات خاصة", both: "ولد وبنت", medical: "خدمة حالة مرضية", adults: "كبار", family: "كبار وأطفال" };
export const hospitalNote = (hospital: WhatsAppHospital) => `المستشفى: جناح ${hospital.wing}، دور ${hospital.floor}، غرفة ${hospital.room}`;
// The optional 2nd mobile number from the booking website, on the staff message and as a reservation note.
export const secondPhoneNote = (phone: string) => `رقم الجوال الثاني: ${phone}`;
// A time a client tried, saved as "YYYY-MM-DD HH:mm", with the hour in 12-hour time.
const triedLabel = (tried: string) => { const [date, time] = tried.split(" "); return time ? `${date} ${hourLabel(time, "ar")}` : tried; };

/** A request's lines; without the visit, the barber, date and time are left out (the client found no barber). */
function requestLines(details: WhatsAppRequestDetails, visit = true) {
  const { address } = details;
  const typed = addressText(address, "ar", "staff");
  return [
    ...(details.who ? [`لمن: ${WHO_LABELS[details.who]}`] : []), `الكبار: ${details.adults}`, `الأطفال: ${details.children}`, ...(details.specialChildren ? [`ذوو احتياجات خاصة: ${details.specialChildren}`] : []),
    ...(details.visitType ? [`نوع الزيارة: ${details.visitType === "hospital" ? "مستشفى" : "منزل"}`] : []),
    ...(visit ? [`الحلاق: ${details.barberName ?? "أي حلاق (يختار الموظف)"}`, `التاريخ: ${details.date}`, `الوقت: ${timeRange(details.startTime, details.endTime, "ar")}`] : []), ...(details.extra ? [extraNote(details.extra)] : []),
    ...(details.extraHourBusy ? ["⚠️ الحلاق غير متاح في ساعة الخدمة الإضافية. تواصل مع العميل وأنشئ الحجز يدوياً من لوحة التحكم."] : []),
    `المنطقة: ${details.area}`, ...(details.hospital ? [`موقع المستشفى: جناح ${details.hospital.wing}، دور ${details.hospital.floor}، غرفة ${details.hospital.room}`] : []), ...(typed ? [`العنوان: ${typed}`] : []), ...(address.mapsUrl ? [`الموقع: ${address.mapsUrl}`] : []),
    ...(details.secondPhone ? [secondPhoneNote(details.secondPhone)] : []),
  ];
}

/** The message sent to the staff number: a reservation request uses the Arabic template, the rest is English; client text is copied as written. */
export function staffMessage(notice: StaffNotice, phone: string, requestNumber: number | null, earlierRequests: number[] = []) {
  if (notice.type === "new_request" && notice.automatic) {
    return [`تمت الموافقة تلقائياً على حجز من واتساب #${requestNumber}`, `العميل: ${phone}`, `الحجز: ${notice.automatic.reference}`, ...requestLines(notice.details), "", "لا يلزم أي إجراء."].join("\n");
  }
  if (notice.type === "new_request") {
    const approve = notice.details.barberId ? `yes ${requestNumber}` : `yes ${requestNumber} <اسم الحلاق>`;
    return [`طلب حجز جديد من واتساب #${requestNumber}`, `العميل: ${phone}`, ...requestLines(notice.details), "", `للموافقة: ${approve}`, `للرفض: no ${requestNumber} <السبب>`, `لتعديل العنوان: address ${requestNumber} قطعة 3، شارع 5، منزل 10، <رابط الخرائط>`, "أو أنشئ الحجز من لوحة التحكم، ثم ارفض الطلب هنا."].join("\n");
  }
  if (notice.type === "cancel") {
    const { reservation } = notice;
    const which = reservation.kind === "booking" ? reservation.reference : `طلب واتساب #${reservation.number} (لم تتم الموافقة عليه بعد)`;
    const lines = [`العميل: ${phone}`, `الحجز: ${which}`, `الحلاق: ${reservation.barber?.name ?? "أي حلاق"}`, `التاريخ: ${reservation.date}`, `الوقت: ${timeRange(reservation.startTime, reservation.endTime, "ar")}`];
    if (notice.automatic) return [`تم إلغاء حجز تلقائياً من واتساب #${requestNumber}`, ...lines, "", "لا يلزم أي إجراء."].join("\n");
    return [`طلب إلغاء حجز من واتساب #${requestNumber}`, ...lines, "", `لإلغاء الحجز: yes ${requestNumber}`, `للرفض والتواصل مع العميل: no ${requestNumber} <السبب>`].join("\n");
  }
  if (notice.type === "change" && notice.reservation) {
    const { reservation } = notice;
    const which = reservation.kind === "booking" ? reservation.reference : `Request #${reservation.number} (not approved yet)`;
    return ["Client wants to change a reservation", `Client: ${phone}`, `Reservation: ${which} · ${reservation.date} · ${timeRange(reservation.startTime, reservation.endTime, "en")} · ${reservation.barber?.name ?? "any barber"}`, `Message: ${notice.text}`].join("\n");
  }
  if (notice.type === "address_change") {
    const { reservation, previous } = notice;
    const which = reservation.kind === "booking" ? reservation.reference : `طلب واتساب #${reservation.number} (لم تتم الموافقة عليه بعد)`;
    const line = (area: string, address: WhatsAppAddress) => [area, addressText(address, "ar", "staff")].filter(Boolean).join("، ");
    return [
      `طلب تغيير عنوان حجز من واتساب #${requestNumber}`, `العميل: ${phone}`, `الحجز: ${which}`, `الحلاق: ${reservation.barber?.name ?? "أي حلاق"}`, `التاريخ: ${reservation.date}`, `الوقت: ${timeRange(reservation.startTime, reservation.endTime, "ar")}`,
      ...(previous ? [`العنوان الحالي: ${line(previous.area, previous.address)}`] : []),
      `العنوان الجديد: ${line(notice.area.name, notice.address)}`, ...(notice.address.mapsUrl ? [`الموقع: ${notice.address.mapsUrl}`] : []),
      "", `للموافقة وتغيير العنوان: yes ${requestNumber}`, `للرفض والتواصل مع العميل: no ${requestNumber} <السبب>`,
    ].join("\n");
  }
  if (notice.type === "no_barber") {
    return [`⚠️ عميل حاول الحجز من واتساب مرتين ولم يجد حلاقاً متاحاً`, `العميل: ${phone}`, `الأوقات التي جربها: ${notice.tried.map(triedLabel).join("، ")}`, ...requestLines(notice.details, false), "", "تواصل مع العميل لترتيب موعد إن أمكن."].join("\n");
  }
  if (notice.type === "barber_eta") {
    const { visit } = notice;
    const outcome = { told: "The barber was messaged to contact the staff.", told_earlier: "The barber was already messaged today.", no_phone: "The barber's account is disabled, so they were not messaged." }[notice.barber ?? "no_phone"];
    return ["Client asks where the barber is", `Client: ${phone}`, `Reservation: ${visit.reference} · ${visit.date} · ${timeRange(visit.startTime, visit.endTime, "en")} · ${visit.barber.name}`, outcome, "Please update the client."].join("\n");
  }
  if (notice.type === "change") return ["Client wants to change or cancel", `Client: ${phone}`, ...(earlierRequests.length ? [`Requests: ${earlierRequests.map(number => `#${number}`).join(", ")}`] : []), `Message: ${notice.text}`].join("\n");
  return ["WhatsApp message for staff", `Client: ${phone}`, notice.summary].join("\n");
}

/** The English message to the barber of today's reservation when the client asks where they are. */
export const barberEtaMessage = (visit: BarberVisit, phone: string) =>
  `Client ${phone} with the reservation at ${hourLabel(visit.startTime, "en")} today (${visit.reference}) wants to know where you are. Please contact the staff directly.`;

/** The Arabic message to staff when the barber marks a reservation completed. */
export const visitCompletedMessage = (visit: { reference: string; phone: string; barber: string; date: string; startTime: string; endTime: string }) =>
  ["✅ تم إنجاز الحجز", `العميل: ${visit.phone}`, `الحجز: ${visit.reference}`, `الحلاق: ${visit.barber}`, `التاريخ: ${visit.date}`, `الوقت: ${timeRange(visit.startTime, visit.endTime, "ar")}`, "", "لا يلزم أي إجراء."].join("\n");

/** The English alert sent to the staff number when the AI cannot answer a client. */
export function aiFailureMessage(phone: string, reason: string, texts: string[]) {
  return ["WhatsApp AI could not answer", `Client: ${phone}`, `Reason: ${reason}`, "The client got no reply. Please contact them.", "Client's messages:", ...texts].join("\n");
}

export type StaffCommand = { type: "approve"; number: number; barber: string | null } | { type: "reject"; number: number; reason: string | null } | { type: "address"; number: number; text: string } | { type: "resume"; phone: string } | { type: "help" };

type AddressPart = Exclude<keyof WhatsAppAddress, "mapsUrl"> | "area";
const ADDRESS_LABELS: Record<string, AddressPart> = {
  ...homeLabels, area: "area", "منطقة": "area", "المنطقة": "area",
};
/** Reads the parts of an "address" command; null when a part has no known name. */
export function parseStaffAddress(text: string): { parts: Partial<Record<AddressPart, string>>; mapsUrl: string | null } | null {
  const parts: Partial<Record<AddressPart, string>> = {};
  // A Google Maps link can hold commas, so it is taken out before the parts are split.
  const links = text.match(/https?:\/\/\S+/gi) ?? [];
  if (links.length > 1) return null;
  const mapsUrl = links[0] ?? null;
  for (const piece of (mapsUrl ? text.replace(mapsUrl, "") : text).split(/[,،\n]+/).map(item => item.trim()).filter(Boolean)) {
    const parsed = parseLabeledParts(piece, ADDRESS_LABELS);
    if (!parsed) return null;
    Object.assign(parts, parsed);
  }
  return Object.keys(parts).length || mapsUrl ? { parts, mapsUrl } : null;
}

/** Reads a message from the staff number. */
export function parseStaffCommand(raw: string): StaffCommand {
  const text = raw.replace(/[٠-٩]/g, digit => String("٠١٢٣٤٥٦٧٨٩".indexOf(digit))).trim();
  const address = /^(?:address|عنوان)\s+#?(\d+)\s+([\s\S]+)$/i.exec(text);
  if (address) return { type: "address", number: Number(address[1]), text: address[2]!.trim() };
  const decision = /^(yes|no)\s+#?(\d+)(?:\s+([\s\S]+))?$/i.exec(text);
  if (decision) {
    const number = Number(decision[2]), rest = decision[3]?.trim() || null;
    return decision[1]!.toLowerCase() === "yes" ? { type: "approve", number, barber: rest } : { type: "reject", number, reason: rest };
  }
  const resume = /^ai\s+on\s+\+?(\d{8,15})$/i.exec(text);
  return resume ? { type: "resume", phone: `+${resume[1]}` } : { type: "help" };
}
export const staffHelp = () => STAFF_HELP;
