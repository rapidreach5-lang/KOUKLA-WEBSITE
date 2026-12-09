// Optional: paste a form endpoint URL (e.g. Formspree / Google Apps Script) when ready
const BOOKING_ENDPOINT = "";

// Verified schedule for Koukla Beauty Concept Store (Topali 83, Volos)
// JS getDay(): 0 = Sun, 1 = Mon ... 6 = Sat
const SHOP_HOURS = {
  1: { start: 9 * 60, end: 17 * 60, short: "Δευ", full: "Δευτέρα" },
  2: { start: 9 * 60, end: 20 * 60, short: "Τρί", full: "Τρίτη" },
  3: { start: 9 * 60, end: 17 * 60, short: "Τετ", full: "Τετάρτη" },
  4: { start: 9 * 60, end: 20 * 60, short: "Πέμ", full: "Πέμπτη" },
  5: { start: 9 * 60, end: 20 * 60, short: "Παρ", full: "Παρασκευή" },
  6: { start: 9 * 60, end: 17 * 60, short: "Σάβ", full: "Σάββατο" },
};

// Get exact current time & date parts in Volos / Athens (Europe/Athens)
function getAthensNow() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Athens",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).formatToParts(now);

  const get = (type) => parts.find((p) => p.type === type)?.value || "";
  const weekdayMap = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };

  const year = Number(get("year"));
  const month = Number(get("month"));
  const day = Number(get("day"));
  const dayIndex = weekdayMap[get("weekday")] ?? now.getDay();
  const hour = Number(get("hour")) % 24;
  const minute = Number(get("minute"));

  return {
    year,
    month,
    day,
    dayIndex,
    totalMins: hour * 60 + minute,
    // Noon UTC date object safe for calendar math without timezone drift
    safeDate: new Date(Date.UTC(year, month - 1, day, 12, 0, 0)),
  };
}

function formatMinutes(mins) {
  const h = String(Math.floor(mins / 60)).padStart(2, "0");
  const m = String(mins % 60).padStart(2, "0");
  return `${h}:${m}`;
}

// Find when the shop next opens (used when currently closed)
function getNextOpenLabel(athens) {
  const todayRule = SHOP_HOURS[athens.dayIndex];
  if (todayRule && athens.totalMins < todayRule.start) {
    return `Ανοίγει σήμερα στις ${formatMinutes(todayRule.start)}`;
  }

  for (let offset = 1; offset <= 7; offset++) {
    const nextIdx = (athens.dayIndex + offset) % 7;
    const rule = SHOP_HOURS[nextIdx];
    if (rule) {
      const dayWord = offset === 1 ? "αύριο" : rule.full;
      return `Ανοίγει ${dayWord} ${formatMinutes(rule.start)}`;
    }
  }
  return "";
}

// 1. Live Open / Closed Status Pill (updates every 60 seconds)
function renderStatusPill() {
  const pill = document.getElementById("statusPill");
  const label = document.getElementById("statusText");
  if (!pill || !label) return;

  const athens = getAthensNow();
  const todayRule = SHOP_HOURS[athens.dayIndex];
  const isOpen = Boolean(
    todayRule && athens.totalMins >= todayRule.start && athens.totalMins < todayRule.end
  );

  pill.classList.toggle("is-open", isOpen);
  pill.classList.toggle("is-closed", !isOpen);

  if (isOpen) {
    label.textContent = `Ανοιχτά • έως ${formatMinutes(todayRule.end)}`;
  } else {
    const nextOpen = getNextOpenLabel(athens);
    label.textContent = nextOpen ? `Κλειστά • ${nextOpen}` : "Κλειστά τώρα";
  }
}

// 2. Category tabs
const catButtons = document.querySelectorAll(".cat-pill");
const serviceCards = document.querySelectorAll(".service-card");

catButtons.forEach((btn) => {
  btn.addEventListener("click", () => {
    catButtons.forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");

    const selectedCat = btn.dataset.category;
    serviceCards.forEach((card) => {
      card.classList.toggle("hidden", card.dataset.cat !== selectedCat);
    });
  });
});

// 3. Fresha-style step modal with live slot filtering
const modal = document.getElementById("bookingModal");
const closeModalBtn = document.getElementById("closeModal");
const stepKicker = document.getElementById("stepKicker");
const stepBar1 = document.getElementById("stepBar1");
const stepBar2 = document.getElementById("stepBar2");
const step1Panel = document.getElementById("step1Panel");
const step2Panel = document.getElementById("step2Panel");
const step3Panel = document.getElementById("step3Panel");

const serviceSelect = document.getElementById("serviceSelect");
const dayPillsContainer = document.getElementById("dayPills");
const slotGrid = document.getElementById("slotGrid");
const bookingSummary = document.getElementById("bookingSummary");
const toStep2Btn = document.getElementById("toStep2Btn");
const backToStep1Btn = document.getElementById("backToStep1Btn");

const bookingForm = document.getElementById("bookingForm");
const clientName = document.getElementById("clientName");
const clientPhone = document.getElementById("clientPhone");
const formError = document.getElementById("formError");
const submitBookingBtn = document.getElementById("submitBookingBtn");
const waDirectLink = document.getElementById("waDirectLink");
const confirmDetails = document.getElementById("confirmDetails");
const doneBookingBtn = document.getElementById("doneBookingBtn");

let availableDays = [];
let selectedDay = null;
let selectedSlot = "";

function getSlotsForDay(dayObj, athens) {
  const slots = [];
  // Require at least 30 mins notice if booking for today
  const minAllowedStart = dayObj.isToday
    ? Math.max(dayObj.start, Math.ceil((athens.totalMins + 30) / 30) * 30)
    : dayObj.start;

  for (let t = minAllowedStart; t <= dayObj.end - 30; t += 30) {
    slots.push(formatMinutes(t));
  }
  return slots;
}

// Build the next 6 actually bookable days (skips Sundays & skips today if no slots left)
function buildUpcomingDays() {
  const athens = getAthensNow();
  availableDays = [];

  for (let offset = 0; offset < 14 && availableDays.length < 6; offset++) {
    const d = new Date(athens.safeDate);
    d.setUTCDate(athens.safeDate.getUTCDate() + offset);
    const dayIdx = d.getUTCDay();
    const rule = SHOP_HOURS[dayIdx];
    if (!rule) continue; // Sunday closed

    const isToday = offset === 0;
    const candidate = {
      iso: d.toISOString().slice(0, 10),
      isToday,
      dayLabel: isToday ? "Σήμερα" : offset === 1 ? "Αύριο" : rule.short,
      dateLabel: d.toLocaleDateString("el-GR", {
        timeZone: "UTC",
        day: "numeric",
        month: "short",
      }),
      hoursLabel: `${formatMinutes(rule.start)}–${formatMinutes(rule.end)}`,
      start: rule.start,
      end: rule.end,
    };

    // Only include today if at least one time slot is still open
    if (getSlotsForDay(candidate, athens).length > 0) {
      availableDays.push(candidate);
    }
  }

  selectedDay = availableDays[0] || null;
}

function renderDayPills() {
  dayPillsContainer.innerHTML = "";
  availableDays.forEach((d) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "day-pill" + (selectedDay?.iso === d.iso ? " active" : "");
    btn.innerHTML = `
      <span class="d-name">${d.dayLabel}</span>
      <span class="d-num">${d.dateLabel}</span>
      <span class="d-name" style="font-size:0.62rem;opacity:0.85;">${d.hoursLabel}</span>
    `;
    btn.addEventListener("click", () => {
      selectedDay = d;
      renderDayPills();
      renderTimeSlots();
      updateSummaryAndWhatsApp();
    });
    dayPillsContainer.appendChild(btn);
  });
}

function renderTimeSlots() {
  slotGrid.innerHTML = "";
  if (!selectedDay) return;

  const athens = getAthensNow();
  const slots = getSlotsForDay(selectedDay, athens);

  if (!slots.includes(selectedSlot)) {
    selectedSlot = slots[0] || "";
  }

  slots.forEach((timeStr) => {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "slot-chip" + (timeStr === selectedSlot ? " active" : "");
    chip.textContent = timeStr;
    chip.addEventListener("click", () => {
      selectedSlot = timeStr;
      renderTimeSlots();
      updateSummaryAndWhatsApp();
    });
    slotGrid.appendChild(chip);
  });
}

function getSelectedServiceMeta() {
  const [name, price, duration] = serviceSelect.value.split("|");
  return { name, price, duration };
}

function updateSummaryAndWhatsApp() {
  const svc = getSelectedServiceMeta();
  const whenText = selectedDay
    ? `${selectedDay.dayLabel} (${selectedDay.dateLabel}) • ${selectedSlot}`
    : selectedSlot;

  bookingSummary.innerHTML = `
    <span><strong>${svc.name}</strong> (${svc.duration})</span>
    <span>${svc.price} • ${whenText}</span>
  `;

  const msg = `Καλησπέρα Koukla! Θα ήθελα κράτηση για: ${svc.name} (${svc.price}) στις ${whenText}. Όνομα: ${clientName.value.trim() || "-"}, Τηλ: ${clientPhone.value.trim() || "-"}.`;
  waDirectLink.href = `https://wa.me/306983378165?text=${encodeURIComponent(msg)}`;
}

function goToStep(stepNum) {
  step1Panel.classList.toggle("hidden", stepNum !== 1);
  step2Panel.classList.toggle("hidden", stepNum !== 2);
  step3Panel.classList.toggle("hidden", stepNum !== 3);
  formError.classList.add("hidden");

  if (stepNum === 1) {
    stepKicker.textContent = "ΒΗΜΑ 1 ΑΠΟ 2 • ΥΠΗΡΕΣΙΑ & ΗΜΕΡΑ";
    stepBar1.classList.add("active");
    stepBar2.classList.remove("active");
  } else if (stepNum === 2) {
    stepKicker.textContent = "ΒΗΜΑ 2 ΑΠΟ 2 • ΩΡΑ & ΣΤΟΙΧΕΙΑ";
    stepBar1.classList.add("active");
    stepBar2.classList.add("active");
    renderTimeSlots();
    updateSummaryAndWhatsApp();
  } else {
    stepKicker.textContent = "ΕΠΙΒΕΒΑΙΩΣΗ ΑΙΤΗΜΑΤΟΣ";
    stepBar1.classList.add("active");
    stepBar2.classList.add("active");
  }
}

function openBookingModal(serviceName) {
  buildUpcomingDays();
  renderDayPills();

  const matchingOption = Array.from(serviceSelect.options).find((opt) =>
    opt.value.startsWith(serviceName + "|")
  );
  if (matchingOption) {
    serviceSelect.value = matchingOption.value;
  }

  goToStep(1);
  modal.classList.remove("hidden");
  modal.setAttribute("aria-hidden", "false");
}

function closeBookingModal() {
  modal.classList.add("hidden");
  modal.setAttribute("aria-hidden", "true");
}

document.querySelectorAll("[data-open-booking]").forEach((btn) => {
  btn.addEventListener("click", () => openBookingModal(btn.dataset.openBooking));
});

toStep2Btn.addEventListener("click", () => goToStep(2));
backToStep1Btn.addEventListener("click", () => goToStep(1));
closeModalBtn.addEventListener("click", closeBookingModal);
doneBookingBtn.addEventListener("click", closeBookingModal);

modal.addEventListener("click", (e) => {
  if (e.target === modal) closeBookingModal();
});

serviceSelect.addEventListener("change", updateSummaryAndWhatsApp);
clientName.addEventListener("input", updateSummaryAndWhatsApp);
clientPhone.addEventListener("input", updateSummaryAndWhatsApp);

bookingForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  formError.classList.add("hidden");

  const honey = bookingForm.querySelector('input[name="company"]')?.value;
  if (honey) return;

  const nameVal = clientName.value.trim();
  const phoneVal = clientPhone.value.trim();

  if (nameVal.length < 2 || phoneVal.length < 6) {
    formError.textContent = "Συμπληρώστε ονοματεπώνυμο και τηλέφωνο επικοινωνίας.";
    formError.classList.remove("hidden");
    return;
  }

  const svc = getSelectedServiceMeta();
  const whenText = selectedDay
    ? `${selectedDay.dayLabel} (${selectedDay.dateLabel}) στις ${selectedSlot}`
    : selectedSlot;

  const payload = {
    shop: "Koukla Beauty Concept Store",
    service: svc.name,
    priceFrom: svc.price,
    duration: svc.duration,
    day: selectedDay ? `${selectedDay.dayLabel} ${selectedDay.dateLabel}` : "",
    timeSlot: selectedSlot,
    clientName: nameVal,
    clientPhone: phoneVal,
  };

  submitBookingBtn.disabled = true;
  submitBookingBtn.textContent = "Αποστολή...";

  try {
    if (BOOKING_ENDPOINT) {
      const res = await fetch(BOOKING_ENDPOINT, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) throw new Error("Request failed");
    }

    confirmDetails.textContent = `${svc.name} για ${whenText} — θα επικοινωνήσουμε στο ${phoneVal} για επιβεβαίωση.`;
    goToStep(3);
  } catch {
    formError.textContent =
      "Δεν κατέστη δυνατή η αυτόματη αποστολή. Μπορείτε να στείλετε απευθείας μέσω WhatsApp.";
    formError.classList.remove("hidden");
  } finally {
    submitBookingBtn.disabled = false;
    submitBookingBtn.textContent = "Αποστολή Αιτήματος στο Κατάστημα";
  }
});

renderStatusPill();
setInterval(renderStatusPill, 60000);