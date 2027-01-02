const START = 330;
const END = 406;

const searchInput = document.querySelector("#searchInput");
const clearButton = document.querySelector("#clearButton");
const carList = document.querySelector("#carList");
const visibleCount = document.querySelector("#visibleCount");
const detailPanel = document.querySelector("#detailPanel");
const notesList = document.querySelector("#notesList");
const selectedCarTitle = document.querySelector("#selectedCarTitle");
const noteForm = document.querySelector("#noteForm");
const noteInput = document.querySelector("#noteInput");
const dictateButton = document.querySelector("#dictateButton");
const recordButton = document.querySelector("#recordButton");
const appMessage = document.querySelector("#appMessage");
const refreshButton = document.querySelector("#refreshButton");
const NOTES_STORAGE_KEY = "tajMasterNotesByCarV1";
const CRANE_NOTES_STORAGE_KEY = "tajMasterCraneNotesV1";
const CRANE_ASSIGNMENTS_STORAGE_KEY = "tajMasterCraneAssignmentsV1";
const DRIVER_CAR_STORAGE_KEY = "tajMasterSelectedDriverCarV1";
const DRIVER_PROFILE_STORAGE_KEY = "tajMasterDriverProfileV1";
const MANAGER_PROFILE_STORAGE_KEY = "tajMasterManagerProfileV1";
// رقم دخول المدير (PIN). غيّر الرقم من هنا لو حبيت.
const MANAGER_PIN = "4060";
const AUDIO_DATABASE_NAME = "tajMasterAudio";
const AUDIO_STORE_NAME = "recordings";
const MAX_RECORDING_MILLISECONDS = 300_000;

let selectedCar = null;
let recordingCar = null;
let isRecording = false;
let browserRecognizer = null;
let browserRecorder = null;
let browserAudioStream = null;
let browserRecordingTimeout = null;
let audioDatabasePromise = null;
let selectedCategory = "cars";
let selectedDriverCar = null;
const CATEGORY_DATA = {
  cars: {
    name: "العربيات",
    itemName: "العربية",
    numbers: Array.from({ length: END - START + 1 }, (_, index) => String(START + index)),
    storageKey: NOTES_STORAGE_KEY
  },
  cranes: {
    name: "الكرينات",
    itemName: "الكرين",
    numbers: ["01", "02", "03", "04", "111", "112", "113", "114", "115", "116"],
    storageKey: CRANE_NOTES_STORAGE_KEY
  }
};
let categoryNotes = {};
let craneAssignments = {};

try {
  categoryNotes.cars = JSON.parse(localStorage.getItem(NOTES_STORAGE_KEY) || "{}");
} catch {
  categoryNotes.cars = {};
}

try {
  categoryNotes.cranes = JSON.parse(localStorage.getItem(CRANE_NOTES_STORAGE_KEY) || "{}");
} catch {
  categoryNotes.cranes = {};
}

try {
  craneAssignments = JSON.parse(localStorage.getItem(CRANE_ASSIGNMENTS_STORAGE_KEY) || "{}");
  if (!craneAssignments || typeof craneAssignments !== "object") {
    craneAssignments = {};
  }
} catch {
  craneAssignments = {};
}

try {
  const storedDriverCar = localStorage.getItem(DRIVER_CAR_STORAGE_KEY);
  selectedDriverCar = storedDriverCar &&
    CATEGORY_DATA.cars.numbers.includes(storedDriverCar)
    ? storedDriverCar
    : null;
} catch {
  selectedDriverCar = null;
}

let notesByCar = categoryNotes[selectedCategory];

let driverProfile = null;
let managerProfile = null;
let isManagerMode = false;
let driversByCar = {};
let carClaims = {};
let stopCarClaimsSubscription = null;
let carClaimsSubscriptionGeneration = 0;
let releaseConfirmationResolve = null;
let releaseConfirmationReturnFocus = null;
let managerRegistrationReturn = "gate";

try {
  const storedProfile = JSON.parse(localStorage.getItem(DRIVER_PROFILE_STORAGE_KEY) || "null");
  if (storedProfile && storedProfile.name && storedProfile.phone) {
    driverProfile = { name: String(storedProfile.name), phone: String(storedProfile.phone) };
  }
} catch {
  driverProfile = null;
}

try {
  const storedManager = JSON.parse(localStorage.getItem(MANAGER_PROFILE_STORAGE_KEY) || "null");
  if (storedManager && storedManager.name && storedManager.phone) {
    managerProfile = { name: String(storedManager.name), phone: String(storedManager.phone) };
  }
} catch {
  managerProfile = null;
}

function saveManagerProfileLocally() {
  try {
    localStorage.setItem(MANAGER_PROFILE_STORAGE_KEY, JSON.stringify(managerProfile));
    return true;
  } catch {
    return false;
  }
}

function renderManagerProfile() {
  const nameLabel = document.querySelector("#managerProfileName");
  const phoneLabel = document.querySelector("#managerProfilePhone");
  if (!managerProfile) {
    nameLabel.textContent = "لسه مسجلتش بياناتك.";
    phoneLabel.textContent = "";
    return;
  }
  nameLabel.textContent = managerProfile.name;
  phoneLabel.textContent = managerProfile.phone;
}

function saveSelectedDriverCar(carNumber) {
  try {
    localStorage.setItem(DRIVER_CAR_STORAGE_KEY, carNumber);
    selectedDriverCar = carNumber;
  } catch {
    showMessage("تعذر حفظ العربية المختارة.", true);
    return false;
  }
  renderDriverSelection();
  renderCars(searchInput.value);
  renderDriverAssignmentSection();
  return true;
}

function clearSelectedDriverCar() {
  selectedDriverCar = null;
  try {
    localStorage.removeItem(DRIVER_CAR_STORAGE_KEY);
  } catch {}
  renderDriverSelection();
  renderCars(searchInput.value);
  renderDriverAssignmentSection();
}

function carHolder(carNumber) {
  return carClaims[String(carNumber)] || null;
}

function isCarTakenByOther(carNumber) {
  const holder = carHolder(carNumber);
  if (!holder) {
    return false;
  }
  return !driverProfile || String(holder.phone || "") !== String(driverProfile.phone || "");
}

function holderName(carNumber) {
  const holder = carHolder(carNumber);
  return holder && holder.name ? holder.name : "";
}

function renderDriverSelection() {
  document.querySelector("#selectedDriverCar").textContent =
    selectedDriverCar ? "العربية " + selectedDriverCar : "لم يتم الاختيار";
  document.querySelector("#changeDriverCarButton").textContent =
    selectedDriverCar ? "تغيير العربية" : "اختار العربية";
}

function renderDriverAssignmentSection() {
  if (isManagerMode) {
    document.querySelector("#driverAssignmentSection").hidden = true;
    return;
  }
  if (selectedCategory !== "cars" || selectedCar === null) {
    document.querySelector("#driverAssignmentSection").hidden = true;
    return;
  }

  const section = document.querySelector("#driverAssignmentSection");
  const status = document.querySelector("#driverAssignmentStatus");
  const button = document.querySelector("#selectDriverCarButton");
  section.hidden = false;

  if (selectedDriverCar === selectedCar) {
    status.textContent = "هذه هي العربية التي تركبها حاليًا.";
    button.textContent = "العربية المختارة";
    button.disabled = true;
    return;
  }

  if (isCarTakenByOther(selectedCar)) {
    const name = holderName(selectedCar);
    status.textContent =
      "العربية دي محجوزة على سائق تاني" + (name ? ": " + name : "") + ".";
    button.textContent = "العربية محجوزة";
    button.disabled = true;
    return;
  }

  status.textContent = selectedDriverCar
    ? "العربية المختارة حاليًا: " + selectedDriverCar
    : "اختر العربية التي تركبها.";
  button.textContent = "اختار العربية دي";
  button.disabled = false;
}

function getCarNotes(carNumber) {
  return Array.isArray(notesByCar[carNumber]) ? notesByCar[carNumber] : [];
}

function saveNotes() {
  try {
    localStorage.setItem(CATEGORY_DATA[selectedCategory].storageKey, JSON.stringify(notesByCar));
    return true;
  } catch {
    showMessage("تعذر حفظ الملاحظة. مساحة التخزين غير كافية.", true);
    return false;
  }
}

function openAudioDatabase() {
  if (!audioDatabasePromise) {
    audioDatabasePromise = new Promise((resolve, reject) => {
      const request = indexedDB.open(AUDIO_DATABASE_NAME, 1);
      request.onupgradeneeded = () => {
        request.result.createObjectStore(AUDIO_STORE_NAME);
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }
  return audioDatabasePromise;
}

async function storeAudio(audioId, audioBlob) {
  const database = await openAudioDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(AUDIO_STORE_NAME, "readwrite");
    transaction.objectStore(AUDIO_STORE_NAME).put(audioBlob, audioId);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Audio storage aborted"));
  });
}

async function getStoredAudio(audioId) {
  const database = await openAudioDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(AUDIO_STORE_NAME, "readonly");
    const request = transaction.objectStore(AUDIO_STORE_NAME).get(audioId);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function removeStoredAudio(audioId) {
  const database = await openAudioDatabase();
  return new Promise((resolve, reject) => {
    const transaction = database.transaction(AUDIO_STORE_NAME, "readwrite");
    transaction.objectStore(AUDIO_STORE_NAME).delete(audioId);
    transaction.oncomplete = resolve;
    transaction.onerror = () => reject(transaction.error);
    transaction.onabort = () => reject(transaction.error || new Error("Audio deletion aborted"));
  });
}

function showMessage(message, isError = false) {
  appMessage.textContent = message;
  appMessage.classList.toggle("error", isError);
}

// لو تسجيل الدخول للسيرفر فشل: مفيش حجز ولا حفظ بيتم، والمستخدم لازم يعرف ده صريح.
const CLOUD_AUTH_FAILED_MESSAGE = "تعذر تسجيل الدخول للسيرفر، فمفيش حجز ولا حفظ للبيانات دلوقتي. اقفل التطبيق وافتحه تاني، ولو المشكلة كملت جرّب بعد شوية.";

function isCloudAuthFailure(result) {
  return !!(result && result.error === "auth");
}

window.addEventListener("taj-cloud-auth-error", () => {
  showMessage(CLOUD_AUTH_FAILED_MESSAGE, true);
});

function addNote(note, carNumber = selectedCar) {
  if (carNumber === null) {
    showMessage("اختار رقم العربية الأول.", true);
    return false;
  }

  const previousNotes = getCarNotes(carNumber);
  notesByCar[carNumber] = [...getCarNotes(carNumber), {
    ...note,
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    createdAt: Date.now()
  }];
  if (!saveNotes()) {
    notesByCar[carNumber] = previousNotes;
    return false;
  }
  renderNotes();
  renderCars(searchInput.value);
  showMessage("اتحفظت الملاحظة على العربية رقم " + carNumber + ".");
  return true;
}

function renderNotes() {
  if (selectedCar === null) {
    return;
  }

  notesList.replaceChildren();
  const carNotes = getCarNotes(selectedCar);
  if (carNotes.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "لسه مفيش ملاحظات للعربية دي.";
    notesList.append(empty);
    return;
  }

  [...carNotes].reverse().forEach((note) => {
    const card = document.createElement("article");
    card.className = "note-card";

    const meta = document.createElement("div");
    meta.className = "note-meta";
    meta.textContent = new Intl.DateTimeFormat("ar-EG", {
      dateStyle: "short",
      timeStyle: "short"
    }).format(new Date(note.createdAt));
    card.append(meta);

    if (note.type === "audio") {
      const audioControls = document.createElement("div");
      audioControls.className = "audio-note";
      const label = document.createElement("span");
      label.textContent = "ملاحظة صوتية";
      const audioButtons = document.createElement("div");
      audioButtons.className = "audio-note-actions";
      const playButton = document.createElement("button");
      playButton.className = "secondary-button";
      playButton.type = "button";
      playButton.textContent = "▶ تشغيل";
      playButton.addEventListener("click", () => playAudioNote(note));
      const sendButton = document.createElement("button");
      sendButton.className = "secondary-button send-note-button";
      sendButton.type = "button";
      sendButton.textContent = "📤 ابعتها للسائق";
      sendButton.addEventListener("click", () => {
        if (sendButton.disabled) {
          return;
        }
        sendButton.disabled = true;
        shareAudioNote(note).finally(() => {
          sendButton.disabled = false;
        });
      });
      audioButtons.append(playButton, sendButton);
      audioControls.append(label, audioButtons);
      card.append(audioControls);
    } else {
      const content = document.createElement("p");
      content.className = "note-content";
      content.textContent = note.text;
      card.append(content);
    }

    const deleteButton = document.createElement("button");
    deleteButton.className = "delete-note-button";
    deleteButton.type = "button";
    deleteButton.textContent = "حذف";
    deleteButton.addEventListener("click", () => deleteNote(note));
    card.append(deleteButton);
    notesList.append(card);
  });
}

function openCar(carNumber) {
  selectedCar = carNumber;
  const category = CATEGORY_DATA[selectedCategory];
  selectedCarTitle.textContent = category.itemName + " " + carNumber;
  document.querySelector("#detailEyebrow").textContent =
    selectedCategory === "cranes" ? "ملاحظات وأرقام الكرين" : "ملاحظات العربية";
  detailPanel.hidden = false;
  searchInput.closest(".controls").hidden = true;
  document.querySelector(".list-heading").hidden = true;
  carList.hidden = true;
  noteInput.value = "";
  document.querySelector("#assignmentSection").hidden = selectedCategory !== "cranes";
  document.querySelector("#driverAssignmentSection").hidden = selectedCategory !== "cars";
  if (selectedCategory === "cranes") {
    renderAssignmentSection();
  } else {
    renderDriverAssignmentSection();
  }
  renderCarDriverSection();
  renderNotes();
  showMessage("");
  detailPanel.scrollIntoView({ behavior: "smooth", block: "start" });
}

function closeCar() {
  detailPanel.hidden = true;
  searchInput.closest(".controls").hidden = false;
  document.querySelector(".list-heading").hidden = false;
  carList.hidden = false;
  selectedCar = null;
  showMessage("");
}

function getCraneAssignments(craneNumber) {
  const assigned = craneAssignments[craneNumber];
  return Array.isArray(assigned) ? assigned : [];
}

function findOtherCraneAssignment(number, currentCraneNumber) {
  return CATEGORY_DATA.cranes.numbers.find((craneNumber) =>
    craneNumber !== currentCraneNumber && getCraneAssignments(craneNumber).includes(number)
  ) || null;
}

function saveCraneAssignments() {
  try {
    localStorage.setItem(CRANE_ASSIGNMENTS_STORAGE_KEY, JSON.stringify(craneAssignments));
    return true;
  } catch {
    showMessage("تعذر حفظ أرقام تاج ماستر.", true);
    return false;
  }
}

function renderAssignmentSection() {
  if (selectedCategory !== "cranes" || selectedCar === null) {
    return;
  }

  const select = document.querySelector("#tajMasterNumberSelect");
  const assignedContainer = document.querySelector("#assignedNumbers");
  const assigned = getCraneAssignments(selectedCar);

  select.replaceChildren();
  const placeholder = document.createElement("option");
  placeholder.value = "";
  placeholder.textContent = "اختر رقم تاج ماستر";
  select.append(placeholder);

  CATEGORY_DATA.cars.numbers.forEach((number) => {
    const option = document.createElement("option");
    const assignedToOtherCrane = findOtherCraneAssignment(number, selectedCar);
    option.value = number;
    option.textContent = assignedToOtherCrane
      ? `${number} 🔴 مربوط بالكرين ${assignedToOtherCrane}`
      : number;
    option.disabled = assigned.includes(number) || assignedToOtherCrane !== null;
    select.append(option);
  });

  assignedContainer.replaceChildren();
  if (assigned.length === 0) {
    const empty = document.createElement("span");
    empty.className = "assigned-empty";
    empty.textContent = "لا توجد أرقام مرتبطة.";
    assignedContainer.append(empty);
  }

  assigned.forEach((number) => {
    const chip = document.createElement("span");
    chip.className = "assigned-number";
    chip.append(document.createTextNode(number));

    const removeButton = document.createElement("button");
    removeButton.className = "remove-assigned-number";
    removeButton.type = "button";
    removeButton.textContent = "×";
    removeButton.setAttribute("aria-label", "إزالة رقم " + number);
    removeButton.addEventListener("click", () => {
      craneAssignments[selectedCar] = getCraneAssignments(selectedCar).filter((item) => item !== number);
      if (saveCraneAssignments()) {
        renderAssignmentSection();
        renderCars(searchInput.value);
        showMessage("اتشال رقم تاج ماستر " + number + " من الكرين.");
      }
    });
    chip.append(removeButton);
    assignedContainer.append(chip);
  });
}

async function playAudioNote(note) {
  if (window.TajMasterAndroid && note.audioSource === "native" && note.audioId) {
    window.TajMasterAndroid.playRecording(note.audioId);
    return;
  }

  try {
    const audioBlob = note.audioData
      ? await (await fetch(note.audioData)).blob()
      : await getStoredAudio(note.audioId);
    if (!audioBlob) {
      showMessage("لم يتم العثور على التسجيل الصوتي.", true);
      return;
    }
    const audioUrl = URL.createObjectURL(audioBlob);
    const audio = new Audio(audioUrl);
    audio.addEventListener("ended", () => URL.revokeObjectURL(audioUrl), { once: true });
    await audio.play();
  } catch {
    showMessage("تعذر تشغيل التسجيل الصوتي.", true);
  }
}

const SHARE_UNSUPPORTED_MESSAGE =
  "المشاركة مش مدعومة في المتصفح ده، افتح التطبيق من Chrome";

function audioFileExtension(blob) {
  const type = (blob && blob.type ? blob.type : "").toLowerCase();
  if (type.includes("webm")) {
    return "webm";
  }
  if (type.includes("mp4") || type.includes("m4a") || type.includes("aac")) {
    return "m4a";
  }
  if (type.includes("ogg")) {
    return "ogg";
  }
  if (type.includes("wav")) {
    return "wav";
  }
  if (type.includes("mpeg") || type.includes("mp3")) {
    return "mp3";
  }
  return "webm";
}

function audioFileType(blob) {
  const type = (blob && blob.type ? blob.type : "")
    .split(";")[0]
    .trim()
    .toLowerCase();
  return type.startsWith("audio/") ? type : "audio/webm";
}

function buildAudioShareName(note, blob) {
  const pad = (value) => String(value).padStart(2, "0");
  const createdAt = new Date(note.createdAt || Date.now());
  const dateStamp = [
    createdAt.getFullYear(),
    pad(createdAt.getMonth() + 1),
    pad(createdAt.getDate())
  ].join("-");
  const timeStamp = pad(createdAt.getHours()) + pad(createdAt.getMinutes());
  const carNumber = selectedCar === null ? "" : String(selectedCar);
  return ["taj-master", carNumber, dateStamp, timeStamp]
    .filter(Boolean)
    .join("-") + "." + audioFileExtension(blob);
}

async function shareAudioNote(note) {
  if (window.TajMasterAndroid && note.audioSource === "native" && note.audioId) {
    showMessage("جاري تجهيز التسجيل للمشاركة...");
    try {
      window.TajMasterAndroid.shareRecording(note.audioId);
    } catch {
      showMessage("تعذر فتح قائمة المشاركة. جرّب تاني.", true);
    }
    return;
  }

  showMessage("جاري تجهيز التسجيل للمشاركة...");
  let audioBlob = null;
  try {
    audioBlob = note.audioData
      ? await (await fetch(note.audioData)).blob()
      : await getStoredAudio(note.audioId);
  } catch {
    audioBlob = null;
  }
  if (!audioBlob) {
    showMessage("لم يتم العثور على التسجيل الصوتي.", true);
    return;
  }

  if (typeof navigator.share !== "function" || typeof navigator.canShare !== "function") {
    showMessage(SHARE_UNSUPPORTED_MESSAGE, true);
    return;
  }

  let audioFile;
  try {
    audioFile = new File([audioBlob], buildAudioShareName(note, audioBlob), {
      type: audioFileType(audioBlob)
    });
  } catch {
    showMessage(SHARE_UNSUPPORTED_MESSAGE, true);
    return;
  }

  if (!navigator.canShare({ files: [audioFile] })) {
    showMessage(SHARE_UNSUPPORTED_MESSAGE, true);
    return;
  }

  try {
    await navigator.share({ files: [audioFile] });
    showMessage("اتفتحت قائمة المشاركة. اختار واتساب وابعت للسائق.");
  } catch (error) {
    if (error && error.name === "AbortError") {
      showMessage("");
      return;
    }
    showMessage("تعذر فتح قائمة المشاركة. جرّب تاني.", true);
  }
}

async function deleteNote(note) {
  const remaining = getCarNotes(selectedCar).filter((item) => item.id !== note.id);
  notesByCar[selectedCar] = remaining;
  if (!saveNotes()) {
    notesByCar[selectedCar] = [...remaining, note];
    return;
  }
  if (window.TajMasterAndroid && note.audioSource === "native" && note.audioId) {
    window.TajMasterAndroid.deleteRecording(note.audioId);
  } else if (note.audioId) {
    try {
      await removeStoredAudio(note.audioId);
    } catch {
      showMessage("حُذفت الملاحظة لكن تعذر حذف ملف التسجيل الصوتي.", true);
    }
  }
  renderNotes();
  renderCars(searchInput.value);
}

function startDictation() {
  showMessage("اتكلم دلوقتي...");
  dictateButton.disabled = true;

  if (window.TajMasterAndroid) {
    window.TajMasterAndroid.startSpeechRecognition();
    return;
  }

  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    dictateButton.disabled = false;
    showMessage("الإملاء الصوتي محتاج نسخة Android أو متصفحًا يدعمه.", true);
    return;
  }

  browserRecognizer = new SpeechRecognition();
  browserRecognizer.lang = "ar-EG";
  browserRecognizer.interimResults = false;
  browserRecognizer.onresult = (event) => {
    noteInput.value = [noteInput.value.trim(), event.results[0][0].transcript]
      .filter(Boolean)
      .join(" ");
    showMessage("الكلام اتحول لنص. اضغط حفظ الملاحظة.");
  };
  browserRecognizer.onerror = () => showMessage("تعذر التعرف على الكلام. جرّب مرة أخرى.", true);
  browserRecognizer.onend = () => {
    dictateButton.disabled = false;
    browserRecognizer = null;
  };
  try {
    browserRecognizer.start();
  } catch {
    dictateButton.disabled = false;
    browserRecognizer = null;
    showMessage("تعذر بدء الإملاء الصوتي. جرّب مرة أخرى.", true);
  }
}

async function startBrowserRecording() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    showMessage("تسجيل الصوت غير مدعوم في هذا المتصفح.", true);
    return;
  }

  try {
    browserAudioStream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    browserRecorder = new MediaRecorder(browserAudioStream);
    const activeRecorder = browserRecorder;
    const targetCar = selectedCar;
    activeRecorder.addEventListener("dataavailable", (event) => {
      if (event.data.size > 0) {
        chunks.push(event.data);
      }
    });
    activeRecorder.addEventListener("stop", async () => {
      const audio = new Blob(chunks, { type: activeRecorder.mimeType || "audio/webm" });
      const audioId = `browser_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
      try {
        await storeAudio(audioId, audio);
        if (!addNote({ type: "audio", audioId, audioSource: "browser" }, targetCar)) {
          await removeStoredAudio(audioId);
        }
      } catch {
        showMessage("تعذر حفظ التسجيل الصوتي على الهاتف.", true);
      }
      browserAudioStream?.getTracks().forEach((track) => track.stop());
      browserAudioStream = null;
      browserRecorder = null;
      isRecording = false;
      recordButton.textContent = "تسجيل صوتي";
      clearTimeout(browserRecordingTimeout);
      browserRecordingTimeout = null;
    });
    recordingCar = selectedCar;
    activeRecorder.start();
    isRecording = true;
    recordButton.textContent = "إيقاف التسجيل";
    showMessage("جاري تسجيل صوتك...");
    browserRecordingTimeout = setTimeout(() => {
      if (browserRecorder?.state === "recording") {
        browserRecorder.stop();
        showMessage("انتهى الحد الأقصى للتسجيل (5 دقائق). جاري حفظه.");
      }
    }, MAX_RECORDING_MILLISECONDS);
  } catch {
    browserAudioStream?.getTracks().forEach((track) => track.stop());
    browserAudioStream = null;
    showMessage("تعذر بدء التسجيل. تأكد من السماح باستخدام الميكروفون.", true);
  }
}

function renderCars(query = "") {
  const normalizedQuery = query.trim();
  const category = CATEGORY_DATA[selectedCategory];
  const numbers = category.numbers.filter((number) =>
    !normalizedQuery || number.includes(normalizedQuery)
  );

  visibleCount.textContent = String(numbers.length);
  document.querySelector("#totalCount").textContent = String(category.numbers.length);
  document.querySelector("#rangeBadge").textContent =
    selectedCategory === "cars" ? "330–406" : "10 كرينات";
  carList.replaceChildren();

  if (numbers.length === 0) {
    const empty = document.createElement("div");
    empty.className = "empty-state";
    empty.textContent = "لا يوجد رقم مطابق";
    carList.append(empty);
    return;
  }

  const exactMatch = normalizedQuery || null;

  numbers.forEach((number) => {
    const card = document.createElement("button");
    card.className = "car-number";
    card.type = "button";
    if (selectedCategory === "cars" && selectedDriverCar === number) {
      card.classList.add("selected-driver-car");
    }
    if (String(number) === exactMatch) {
      card.classList.add("highlight");
    }
    card.textContent = String(number);
    const count = getCarNotes(number).length;
    if (count > 0) {
      const badge = document.createElement("span");
      badge.className = "note-count";
      badge.textContent = String(count) + " ملاحظة";
      card.append(badge);
    }
    if (isManagerMode && driversByCar[String(number)]) {
      const driverBadge = document.createElement("span");
      driverBadge.className = "note-count driver-badge";
      driverBadge.textContent = driversByCar[String(number)].name;
      card.append(driverBadge);
    }
    if (!isManagerMode && selectedCategory === "cars" && isCarTakenByOther(number)) {
      const takenBadge = document.createElement("span");
      takenBadge.className = "note-count taken-badge";
      takenBadge.textContent = "محجوزة";
      card.append(takenBadge);
      card.classList.add("taken-car");
    }
    if (selectedCategory === "cranes") {
      const assignedCount = getCraneAssignments(String(number)).length;
      if (assignedCount > 0) {
        const assignedBadge = document.createElement("span");
        assignedBadge.className = "note-count";
        assignedBadge.textContent =
          assignedCount + " رقم تاج ماستر";
        card.append(assignedBadge);
      }
    }
    card.addEventListener("click", () => openCar(number));
    carList.append(card);
  });
}

searchInput.addEventListener("input", (event) => {
  renderCars(event.target.value);
});

clearButton.addEventListener("click", () => {
  searchInput.value = "";
  searchInput.focus();
  renderDriverSelection();
  renderCars();
});

document.querySelectorAll(".category-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    selectedCategory = tab.dataset.category;
    notesByCar = categoryNotes[selectedCategory];
    closeCar();
    document.querySelectorAll(".category-tab").forEach((item) => {
      item.classList.toggle("active", item.dataset.category === selectedCategory);
    });

    const category = CATEGORY_DATA[selectedCategory];
    searchInput.value = "";
    searchInput.placeholder =
      selectedCategory === "cars" ? "ابحث برقم العربية" : "ابحث برقم الكرين";
    document.querySelector("#appSubtitle").textContent =
      selectedCategory === "cars" ? "نظام ترتيب العربيات" : "نظام ترتيب الكرينات";
    document.querySelector("#sortLabel").textContent =
      selectedCategory === "cars" ? "تصاعدي" : "قائمة الكرينات";
    renderCars();
  });
});

document.querySelector("#assignNumberButton").addEventListener("click", () => {
  if (selectedCategory !== "cranes" || selectedCar === null) {
    return;
  }

  const select = document.querySelector("#tajMasterNumberSelect");
  const number = select.value;
  if (!number) {
    showMessage("اختر رقم تاج ماستر من القائمة الأول.", true);
    return;
  }

  const assigned = getCraneAssignments(selectedCar);
  if (assigned.includes(number)) {
    showMessage("الرقم " + number + " مربوط بالكرين بالفعل.", true);
    return;
  }
  const assignedToOtherCrane = findOtherCraneAssignment(number, selectedCar);
  if (assignedToOtherCrane !== null) {
    showMessage("الرقم " + number + " مربوط بالكرين " + assignedToOtherCrane + " بالفعل.", true);
    renderAssignmentSection();
    return;
  }

  craneAssignments[selectedCar] = [...assigned, number].sort((a, b) =>
    Number(a) - Number(b)
  );
  if (saveCraneAssignments()) {
    renderAssignmentSection();
    renderCars(searchInput.value);
    showMessage("اتربط رقم تاج ماستر " + number + " بالكرين " + selectedCar + ".");
  }
});

document.querySelector("#backButton").addEventListener("click", closeCar);

document.querySelector("#changeDriverCarButton").addEventListener("click", () => {
  closeCar();
  if (selectedCategory !== "cars") {
    document.querySelector("#carsTab").click();
  }
  searchInput.value = "";
  renderCars();
  searchInput.focus();
  showMessage("اختر العربية التي تركبها من القائمة.");
});

document.querySelector("#selectDriverCarButton").addEventListener("click", async () => {
  if (selectedCategory !== "cars" || selectedCar === null) {
    return;
  }
  const button = document.querySelector("#selectDriverCarButton");
  if (button.disabled) {
    return;
  }
  button.disabled = true;
  try {
    await claimDriverCar(selectedCar);
  } finally {
    renderDriverAssignmentSection();
  }
});

noteForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const text = noteInput.value.trim();
  if (!text) {
    showMessage("اكتب الملاحظة أو استخدم الإملاء الصوتي الأول.", true);
    noteInput.focus();
    return;
  }
  addNote({ type: "text", text });
  noteInput.value = "";
});

dictateButton.addEventListener("click", startDictation);

recordButton.addEventListener("click", () => {
  if (window.TajMasterAndroid) {
    if (isRecording) {
      window.TajMasterAndroid.stopRecording();
      return;
    }
    recordingCar = selectedCar;
    window.TajMasterAndroid.startRecording();
    return;
  }
  if (isRecording && browserRecorder) {
    browserRecorder.stop();
    showMessage("جاري حفظ التسجيل...");
  } else {
    startBrowserRecording();
  }
});

window.onNativeSpeechResult = (text) => {
  dictateButton.disabled = false;
  noteInput.value = [noteInput.value.trim(), text].filter(Boolean).join(" ");
  noteInput.focus();
  showMessage("الكلام اتحول لنص. اضغط حفظ الملاحظة.");
};

window.onNativeSpeechError = (message) => {
  dictateButton.disabled = false;
  showMessage(message || "تعذر التعرف على الكلام. جرّب مرة أخرى.", true);
};

window.onNativeRecordingStarted = () => {
  isRecording = true;
  recordButton.textContent = "إيقاف التسجيل";
  showMessage("جاري تسجيل صوتك...");
};

window.onNativeRecordingFinished = (audioId) => {
  isRecording = false;
  recordButton.textContent = "تسجيل صوتي";
  addNote({ type: "audio", audioId, audioSource: "native" }, recordingCar);
};

window.onNativeRecordingError = (message) => {
  isRecording = false;
  recordButton.textContent = "تسجيل صوتي";
  showMessage(message || "تعذر تسجيل الصوت.", true);
};

window.onNativePlaybackError = (message) => {
  showMessage(message || "تعذر تشغيل التسجيل الصوتي.", true);
};

window.onNativeShareError = (message) => {
  showMessage(message || "تعذر مشاركة التسجيل الصوتي.", true);
};


// ===== أدوار التطبيق: سائق / مدير =====

function normalizePhoneDigits(value) {
  return String(value || "").replace(/\D/g, "");
}

function toWhatsAppNumber(value) {
  let digits = normalizePhoneDigits(value);
  if (digits.startsWith("00")) {
    digits = digits.slice(2);
  }
  if (digits.length === 11 && digits.startsWith("0")) {
    digits = "20" + digits.slice(1);
  } else if (digits.length === 10 && digits.startsWith("1")) {
    digits = "20" + digits;
  }
  return digits;
}

async function getCloud() {
  if (window.TajMasterCloud) {
    return window.TajMasterCloud;
  }
  const deadline = Date.now() + 8000;
  while (Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (window.TajMasterCloud) {
      return window.TajMasterCloud;
    }
  }
  return null;
}

function hideEntryScreens() {
  document.querySelector("#roleGate").hidden = true;
  document.querySelector("#driverRegistration").hidden = true;
  document.querySelector("#managerRegistration").hidden = true;
  document.querySelector("#managerPin").hidden = true;
}

function showSessionBar(label) {
  document.querySelector("#sessionBar").hidden = false;
  document.querySelector("#sessionLabel").textContent = label;
}

async function refreshSessionData() {
  if (refreshButton.disabled || (!driverProfile && !managerProfile)) {
    return;
  }

  const managerModeAtStart = isManagerMode;
  const scrollX = window.scrollX;
  const scrollY = window.scrollY;
  refreshButton.disabled = true;
  refreshButton.setAttribute("aria-busy", "true");
  refreshButton.textContent = "جاري التحديث...";
  showMessage("جاري تحديث البيانات...");

  let refreshed = false;
  try {
    if (managerModeAtStart) {
      refreshed = await loadDriversFromCloud();
    } else {
      const carsRefreshed = await loadCarClaimsFromCloud();
      const managersRefreshed = await loadManagersFromCloud();
      refreshed = carsRefreshed && managersRefreshed;
    }
  } catch (error) {
    refreshed = false;
  } finally {
    refreshButton.disabled = false;
    refreshButton.removeAttribute("aria-busy");
    refreshButton.textContent = "تحديث";
    if (!document.querySelector("#sessionBar").hidden) {
      showMessage(
        refreshed ? "البيانات اتحدّثت." : "تعذر تحديث بعض البيانات. تحقق من الاتصال وحاول تاني.",
        !refreshed
      );
    }
    window.requestAnimationFrame(() => window.scrollTo(scrollX, scrollY));
  }
}

function showRoleGate() {
  stopCarClaimsUpdates();
  isManagerMode = false;
  driversByCar = {};
  document.querySelector("#appContent").hidden = true;
  document.querySelector("#sessionBar").hidden = true;
  document.querySelector("#managerDrivers").hidden = true;
  document.querySelector("#managerProfile").hidden = true;
  document.querySelector("#driverManagers").hidden = true;
  document.querySelector("#driverSelection").hidden = false;
  hideEntryScreens();
  document.querySelector("#roleGate").hidden = false;
  closeCar();
  showMessage("");
}

function showDriverRegistration() {
  hideEntryScreens();
  document.querySelector("#appContent").hidden = true;
  document.querySelector("#sessionBar").hidden = true;
  document.querySelector("#driverRegistration").hidden = false;
  document.querySelector("#driverNameInput").value = driverProfile ? driverProfile.name : "";
  document.querySelector("#driverPhoneInput").value = driverProfile ? driverProfile.phone : "";
  document.querySelector("#driverNameInput").focus();
}

function showManagerDetailsForm(returnTo) {
  hideEntryScreens();
  managerRegistrationReturn = returnTo;
  document.querySelector("#appContent").hidden = true;
  document.querySelector("#sessionBar").hidden = true;
  document.querySelector("#managerRegistration").hidden = false;
  document.querySelector("#managerNameInput").value = managerProfile ? managerProfile.name : "";
  document.querySelector("#managerPhoneInput").value = managerProfile ? managerProfile.phone : "";
  document.querySelector("#managerNameInput").focus();
  showMessage("");
}

function showManagerPin() {
  hideEntryScreens();
  document.querySelector("#appContent").hidden = true;
  document.querySelector("#sessionBar").hidden = true;
  document.querySelector("#managerPin").hidden = false;
  document.querySelector("#managerPinInput").value = "";
  document.querySelector("#managerPinInput").focus();
  showMessage("");
}

async function startDriverSession() {
  stopCarClaimsUpdates();
  hideEntryScreens();
  isManagerMode = false;
  driversByCar = {};
  document.querySelector("#appContent").hidden = false;
  document.querySelector("#managerDrivers").hidden = true;
  document.querySelector("#managerProfile").hidden = true;
  document.querySelector("#driverManagers").hidden = false;
  document.querySelector("#driverSelection").hidden = false;
  showSessionBar("سائق: " + driverProfile.name + " — " + driverProfile.phone);
  renderDriverSelection();
  renderCars(searchInput.value);
  showMessage("أهلاً " + driverProfile.name + "، اختار العربية اللي بتركبها.");
  const claimsReady = await loadCarClaimsFromCloud();
  await restoreDriverCarFromCloud(claimsReady);
  await startCarClaimsUpdates();
  await loadManagersFromCloud();
}

async function loadManagersFromCloud() {
  const container = document.querySelector("#driverManagerList");
  container.replaceChildren();
  const loading = document.createElement("p");
  loading.className = "empty-state";
  loading.textContent = "جاري تحميل أرقام المديرين...";
  container.append(loading);

  const cloud = await getCloud();
  if (!cloud || typeof cloud.listManagers !== "function") {
    container.replaceChildren();
    const offline = document.createElement("p");
    offline.className = "empty-state";
    offline.textContent = "مفيش اتصال بالسيرفر. جرّب تاني بعد شوية.";
    container.append(offline);
    return false;
  }

  try {
    const records = await cloud.listManagers();
    renderDriverManagers(records || []);
    return true;
  } catch (error) {
    container.replaceChildren();
    const failed = document.createElement("p");
    failed.className = "empty-state";
    failed.textContent = "تعذر تحميل أرقام المديرين.";
    container.append(failed);
    return false;
  }
}

function renderDriverManagers(records) {
  const container = document.querySelector("#driverManagerList");
  container.replaceChildren();
  const managers = records
    .map((record) => ({
      name: String(record.name || "").trim(),
      phone: String(record.phone || "").trim(),
      waPhone: String(record.waPhone || "").trim()
    }))
    .filter((manager) => manager.name && manager.phone);

  if (managers.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "لسه مفيش مدير مسجل.";
    container.append(empty);
    return;
  }

  managers.forEach((manager) => {
    const row = document.createElement("article");
    row.className = "manager-driver-row";

    const details = document.createElement("div");
    details.className = "manager-driver-details";

    const nameLabel = document.createElement("strong");
    nameLabel.textContent = manager.name;
    const phoneLabel = document.createElement("span");
    phoneLabel.className = "driver-phone";
    phoneLabel.textContent = manager.phone;
    details.append(nameLabel, phoneLabel);

    const whatsapp = document.createElement("a");
    whatsapp.className = "primary-button whatsapp-button";
    whatsapp.href = "https://wa.me/" + (manager.waPhone || toWhatsAppNumber(manager.phone));
    whatsapp.target = "_blank";
    whatsapp.rel = "noopener";
    whatsapp.textContent = "واتساب";

    row.append(details, whatsapp);
    container.append(row);
  });
}

async function saveManagerToCloud(previousPhone, quiet = false) {
  if (!managerProfile) {
    return false;
  }
  const cloud = await getCloud();
  if (!cloud || typeof cloud.saveManager !== "function") {
    if (!quiet) {
      showMessage("اتحفظت بياناتك على الموبايل بس، مفيش اتصال بالسيرفر.", true);
    }
    return false;
  }
  if (!quiet) {
    showMessage("جاري حفظ بياناتك على السيرفر...");
  }
  const result = await cloud.saveManager({
    name: managerProfile.name,
    phone: managerProfile.phone,
    previousPhone: previousPhone || ""
  });
  if (result && result.ok) {
    if (!quiet) {
      showMessage("اتحفظت بياناتك، والسواقين هيشوفوا رقمك.");
    }
    return true;
  }
  if (!quiet) {
    showMessage(
      isCloudAuthFailure(result)
        ? CLOUD_AUTH_FAILED_MESSAGE
        : "اتحفظت بياناتك على الموبايل بس، والسيرفر مرحبش البيانات. جرّب تاني.",
      true
    );
  }
  return false;
}

function stopCarClaimsUpdates() {
  carClaimsSubscriptionGeneration += 1;
  if (stopCarClaimsSubscription) {
    stopCarClaimsSubscription();
    stopCarClaimsSubscription = null;
  }
}

async function startCarClaimsUpdates() {
  stopCarClaimsUpdates();
  const generation = carClaimsSubscriptionGeneration;
  const cloud = await getCloud();
  if (!cloud || typeof cloud.listenCars !== "function") {
    return;
  }
  try {
    const unsubscribe = await cloud.listenCars((records) => {
      if (generation === carClaimsSubscriptionGeneration) {
        applyCarClaims(records);
      }
    }, () => {});
    if (generation !== carClaimsSubscriptionGeneration) {
      unsubscribe();
      return;
    }
    stopCarClaimsSubscription = unsubscribe;
  } catch (error) {
    // التحديث اليدوي يفضل متاح لو الاتصال المباشر مش شغال.
  }
}

function applyCarClaims(records) {
  const previousClaims = carClaims;
  const updatedClaims = {};
  records.forEach((record) => {
    const carNumber = String(record.car || record.id || "").trim();
    if (!carNumber) {
      return;
    }
    updatedClaims[carNumber] = {
      name: String(record.name || ""),
      phone: String(record.phone || ""),
      waPhone: record.waPhone || toWhatsAppNumber(record.phone)
    };
  });
  carClaims = updatedClaims;

  if (!isManagerMode && driverProfile && selectedDriverCar) {
    const selectedClaim = carClaims[String(selectedDriverCar)];
    if (!selectedClaim || String(selectedClaim.phone) !== String(driverProfile.phone)) {
      const releasedCar = selectedDriverCar;
      const wasMineBefore = previousClaims[String(releasedCar)] &&
        String(previousClaims[String(releasedCar)].phone) === String(driverProfile.phone);
      clearSelectedDriverCar();
      if (wasMineBefore) {
        showMessage("المدير فكّ حجز العربية " + releasedCar + ". اختار عربية جديدة.");
      }
    }
  }

  if (isManagerMode) {
    driversByCar = Object.assign({}, carClaims);
    renderManagerDrivers();
    renderCarDriverSection();
  }
  renderCars(searchInput.value);
  renderDriverAssignmentSection();
}

async function loadCarClaimsFromCloud() {
  const cloud = await getCloud();
  if (!cloud || typeof cloud.listCars !== "function") {
    return false;
  }
  try {
    const records = await cloud.listCars();
    applyCarClaims(records);
    return true;
  } catch (error) {
    return false;
  }
}

async function restoreDriverCarFromCloud(claimsReady) {
  if (!claimsReady) {
    showMessage("مفيش اتصال بالسيرفر دلوقتي. اختار عربيتك وهنحاول نحفظها تاني.", true);
    return;
  }
  const mine = Object.keys(carClaims).filter(
    (carNumber) => String(carClaims[carNumber].phone) === String(driverProfile.phone)
  );
  if (mine.length === 0) {
    if (selectedDriverCar) {
      clearSelectedDriverCar();
    }
    return;
  }
  const carNumber =
    selectedDriverCar && mine.includes(selectedDriverCar) ? selectedDriverCar : mine[0];
  saveSelectedDriverCar(carNumber);
  // لو رقمه مسجل على أكتر من عربية، بنسيب واحدة وبنفك الباقي.
  if (mine.length > 1) {
    const cloud = await getCloud();
    if (cloud && typeof cloud.releaseCar === "function") {
      for (const extra of mine) {
        if (extra !== carNumber) {
          await cloud.releaseCar(extra, driverProfile.phone);
        }
      }
      await loadCarClaimsFromCloud();
    }
  }
  showMessage("العربية المسجلة لك: " + carNumber);
}

async function claimDriverCar(carNumber) {
  if (!driverProfile) {
    return;
  }
  const cloud = await getCloud();
  if (!cloud || typeof cloud.claimCar !== "function") {
    showMessage("مفيش اتصال بالسيرفر دلوقتي. جرّب تاني بعد شوية.", true);
    return;
  }
  if (isCarTakenByOther(carNumber)) {
    showMessage(
      "العربية " + carNumber + " محجوزة على سائق تاني" +
        (holderName(carNumber) ? " (" + holderName(carNumber) + ")" : "") +
        ". اختار عربية تانية.",
      true
    );
    await loadCarClaimsFromCloud();
    return;
  }

  const previousCar = selectedDriverCar && selectedDriverCar !== carNumber ? selectedDriverCar : null;
  showMessage("جاري حجز العربية " + carNumber + " باسمك...");
  const result = await cloud.claimCar({
    name: driverProfile.name,
    phone: driverProfile.phone,
    car: carNumber
  });

  if (!result || !result.ok) {
    await loadCarClaimsFromCloud();
    if (isCloudAuthFailure(result)) {
      showMessage(CLOUD_AUTH_FAILED_MESSAGE, true);
    } else if (result && result.taken) {
      const name = result.holder && result.holder.name ? result.holder.name : "سائق تاني";
      showMessage("العربية " + carNumber + " محجوزة على " + name + ". اختار عربية تانية.", true);
    } else {
      showMessage("تعذر حجز العربية. جرّب تاني.", true);
    }
    return;
  }

  saveSelectedDriverCar(carNumber);
  if (previousCar) {
    const released = await cloud.releaseCar(previousCar, driverProfile.phone);
    if (!released || !released.ok) {
      showMessage(
        "اتحجزت العربية " + carNumber + " باسمك، بس تعذر تفريغ العربية " + previousCar + ". جرّب تاني.",
        true
      );
      await loadCarClaimsFromCloud();
      return;
    }
  }
  await loadCarClaimsFromCloud();
  showMessage("اتحجزت العربية " + carNumber + " باسمك. مفيش سائق تاني يقدر ياخدها.");
}

async function startManagerSession() {
  stopCarClaimsUpdates();
  hideEntryScreens();
  isManagerMode = true;
  driversByCar = {};
  document.querySelector("#appContent").hidden = false;
  document.querySelector("#driverSelection").hidden = true;
  document.querySelector("#driverManagers").hidden = true;
  document.querySelector("#managerDrivers").hidden = false;
  document.querySelector("#managerProfile").hidden = false;
  showSessionBar("مدير: " + managerProfile.name);
  renderManagerProfile();
  renderCarDriverSection();
  await loadDriversFromCloud();
  await startCarClaimsUpdates();
  await saveManagerToCloud(undefined, true);
}

async function loadDriversFromCloud() {
  const container = document.querySelector("#managerDriverList");
  container.replaceChildren();
  const loading = document.createElement("p");
  loading.className = "empty-state";
  loading.textContent = "جاري تحميل السائقين...";
  container.append(loading);

  const ready = await loadCarClaimsFromCloud();
  if (!ready) {
    container.replaceChildren();
    const error = document.createElement("p");
    error.className = "empty-state";
    error.textContent = "مفيش اتصال بالسيرفر. جرّب تاني بعد شوية.";
    container.append(error);
    return false;
  }

  driversByCar = Object.assign({}, carClaims);
  renderManagerDrivers();
  renderCarDriverSection();
  renderCars(searchInput.value);
  return true;
}

function buildWhatsAppLink(number) {
  return "https://wa.me/" + toWhatsAppNumber(number);
}

function closeReleaseConfirmation(confirmed) {
  const dialog = document.querySelector("#releaseConfirmDialog");
  dialog.hidden = true;
  const resolve = releaseConfirmationResolve;
  releaseConfirmationResolve = null;
  if (resolve) {
    resolve(confirmed);
  }
  if (releaseConfirmationReturnFocus && document.contains(releaseConfirmationReturnFocus)) {
    releaseConfirmationReturnFocus.focus();
  }
  releaseConfirmationReturnFocus = null;
}

function confirmManagerRelease(carNumber, driver) {
  const dialog = document.querySelector("#releaseConfirmDialog");
  const text = document.querySelector("#releaseConfirmText");
  const cancelButton = document.querySelector("#releaseConfirmCancel");
  text.textContent =
    "هل تأكدت إن " + driver.name + " خلّص ومش هيختار العربية " + carNumber + " تاني؟ " +
    "بعد فك الحجز، أي سائق يقدر يختارها فورًا.";
  releaseConfirmationReturnFocus = document.activeElement;
  dialog.hidden = false;
  cancelButton.focus();
  return new Promise((resolve) => {
    releaseConfirmationResolve = resolve;
  });
}

async function releaseCarFromManager(carNumber, driver, button) {
  if (!isManagerMode || !driver) {
    return;
  }
  const confirmed = await confirmManagerRelease(carNumber, driver);
  if (!confirmed) {
    return;
  }

  button.disabled = true;
  button.setAttribute("aria-busy", "true");
  showMessage("جاري فك حجز العربية " + carNumber + "...");
  const cloud = await getCloud();
  if (!cloud || typeof cloud.managerReleaseCar !== "function") {
    button.disabled = false;
    button.removeAttribute("aria-busy");
    showMessage("مفيش اتصال بالسيرفر دلوقتي. جرّب تاني.", true);
    return;
  }

  const result = await cloud.managerReleaseCar(carNumber, driver.phone);
  await loadDriversFromCloud();
  button.disabled = false;
  button.removeAttribute("aria-busy");
  if (result && result.ok && result.released) {
    showMessage("العربية " + carNumber + " بقت فاضية، والسواقين يقدروا يختاروها فورًا.");
    return;
  }
  if (result && result.ok) {
    showMessage("العربية " + carNumber + " اتفك حجزها أو اتغير السائق عليها. حدّثت القائمة.");
    return;
  }
  if (result && result.changed) {
    showMessage("السائق اتغير على العربية " + carNumber + ". حدّثت القائمة قبل أي محاولة تانية.");
    return;
  }
  showMessage(
    isCloudAuthFailure(result)
      ? CLOUD_AUTH_FAILED_MESSAGE
      : "تعذر فك حجز العربية. حدّث القائمة وجرّب تاني.",
    true
  );
}

function renderManagerDrivers() {
  const container = document.querySelector("#managerDriverList");
  container.replaceChildren();
  const cars = Object.keys(driversByCar).sort((a, b) => Number(a) - Number(b));

  if (cars.length === 0) {
    const empty = document.createElement("p");
    empty.className = "empty-state";
    empty.textContent = "لسه مفيش سائقين مسجلين على أي عربية.";
    container.append(empty);
    return;
  }

  cars.forEach((carNumber) => {
    const driver = driversByCar[carNumber];
    const row = document.createElement("article");
    row.className = "manager-driver-row";

    const details = document.createElement("div");
    details.className = "manager-driver-details";

    const carLabel = document.createElement("strong");
    carLabel.textContent = "عربية " + carNumber;
    const nameLabel = document.createElement("span");
    nameLabel.textContent = driver.name;
    const phoneLabel = document.createElement("span");
    phoneLabel.className = "driver-phone";
    phoneLabel.textContent = driver.phone;
    details.append(carLabel, nameLabel, phoneLabel);

    const actions = document.createElement("div");
    actions.className = "manager-driver-actions";

    const whatsapp = document.createElement("a");
    whatsapp.className = "primary-button whatsapp-button";
    whatsapp.href = buildWhatsAppLink(driver.phone);
    whatsapp.target = "_blank";
    whatsapp.rel = "noopener";
    whatsapp.textContent = "واتساب";

    const releaseButton = document.createElement("button");
    releaseButton.className = "secondary-button manager-release-button";
    releaseButton.type = "button";
    releaseButton.textContent = "فك حجز العربية";
    releaseButton.addEventListener("click", () =>
      releaseCarFromManager(carNumber, driver, releaseButton)
    );

    actions.append(whatsapp, releaseButton);
    row.append(details, actions);
    container.append(row);
  });
}

function renderCarDriverSection() {
  const section = document.querySelector("#carDriverSection");
  if (!isManagerMode || selectedCategory !== "cars" || selectedCar === null) {
    section.hidden = true;
    return;
  }

  section.hidden = false;
  const driver = driversByCar[String(selectedCar)];
  const nameLabel = document.querySelector("#carDriverName");
  const phoneLabel = document.querySelector("#carDriverPhone");
  const whatsapp = document.querySelector("#carDriverWhatsApp");
  const releaseButton = document.querySelector("#releaseSelectedCarButton");

  if (!driver) {
    nameLabel.textContent = "لسه محدش سجل على العربية دي.";
    phoneLabel.textContent = "";
    whatsapp.hidden = true;
    whatsapp.removeAttribute("href");
    releaseButton.hidden = true;
    return;
  }

  nameLabel.textContent = driver.name;
  phoneLabel.textContent = driver.phone;
  whatsapp.hidden = false;
  whatsapp.href = buildWhatsAppLink(driver.phone);
  releaseButton.hidden = false;
}

async function logout() {
  if (isManagerMode) {
    showRoleGate();
    return;
  }
  const releasedCar = selectedDriverCar;
  const phone = driverProfile ? driverProfile.phone : "";
  if (releasedCar && phone) {
    const cloud = await getCloud();
    if (cloud && typeof cloud.releaseCar === "function") {
      const result = await cloud.releaseCar(releasedCar, phone);
      if (!result || !result.ok) {
        showMessage("تعذر تفريغ العربية " + releasedCar + " من السيرفر. جرّب تسجيل الخروج تاني.", true);
        return;
      }
    }
  }
  driverProfile = null;
  selectedDriverCar = null;
  driversByCar = {};
  carClaims = {};
  try {
    localStorage.removeItem(DRIVER_PROFILE_STORAGE_KEY);
    localStorage.removeItem(DRIVER_CAR_STORAGE_KEY);
  } catch {}
  renderDriverSelection();
  showRoleGate();
  showMessage("تم تسجيل الخروج. العربية " + (releasedCar ? releasedCar + " اتفضت. " : "") + "سجّل تاني بنفس رقمك.");
}

document.querySelector("#driverRoleButton").addEventListener("click", () => {
  if (driverProfile) {
    startDriverSession();
  } else {
    showDriverRegistration();
  }
});

document.querySelector("#managerRoleButton").addEventListener("click", showManagerPin);
document.querySelector("#registrationBackButton").addEventListener("click", showRoleGate);
document.querySelector("#managerPinBackButton").addEventListener("click", showRoleGate);
document.querySelector("#logoutButton").addEventListener("click", logout);
refreshButton.addEventListener("click", refreshSessionData);
document.querySelector("#releaseSelectedCarButton").addEventListener("click", () => {
  const carNumber = selectedCar === null ? "" : String(selectedCar);
  const driver = driversByCar[carNumber];
  if (carNumber && driver) {
    releaseCarFromManager(carNumber, driver, document.querySelector("#releaseSelectedCarButton"));
  }
});

document.querySelector("#releaseConfirmCancel").addEventListener("click", () =>
  closeReleaseConfirmation(false)
);
document.querySelector("#releaseConfirmAccept").addEventListener("click", () =>
  closeReleaseConfirmation(true)
);
document.querySelector("#releaseConfirmDialog").addEventListener("click", (event) => {
  if (event.target.id === "releaseConfirmDialog") {
    closeReleaseConfirmation(false);
  }
});
document.addEventListener("keydown", (event) => {
  const dialog = document.querySelector("#releaseConfirmDialog");
  if (dialog.hidden) {
    return;
  }
  if (event.key === "Escape") {
    event.preventDefault();
    closeReleaseConfirmation(false);
    return;
  }
  if (event.key === "Tab") {
    const buttons = [
      document.querySelector("#releaseConfirmCancel"),
      document.querySelector("#releaseConfirmAccept")
    ];
    if (event.shiftKey && document.activeElement === buttons[0]) {
      event.preventDefault();
      buttons[1].focus();
    } else if (!event.shiftKey && document.activeElement === buttons[1]) {
      event.preventDefault();
      buttons[0].focus();
    }
  }
});

document.querySelector("#registrationForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.querySelector("#driverNameInput").value.trim();
  const phone = document.querySelector("#driverPhoneInput").value.trim();
  if (name.length < 3) {
    showMessage("اكتب اسمك كامل.", true);
    return;
  }
  const digits = normalizePhoneDigits(phone);
  if (digits.length < 10 || digits.length > 15) {
    showMessage("رقم التليفون مش صحيح. اكتبه بالأرقام.", true);
    return;
  }
  driverProfile = { name, phone };
  try {
    localStorage.setItem(DRIVER_PROFILE_STORAGE_KEY, JSON.stringify(driverProfile));
  } catch {}
  await startDriverSession();
});

document.querySelector("#managerPinForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const entered = document.querySelector("#managerPinInput").value.trim();
  if (entered !== MANAGER_PIN) {
    document.querySelector("#managerPinInput").value = "";
    showMessage("الرقم السري غلط. جرّب تاني.", true);
    return;
  }
  document.querySelector("#managerPinInput").value = "";
  if (!managerProfile) {
    showManagerDetailsForm("gate");
    return;
  }
  await startManagerSession();
});

document.querySelector("#managerRegistrationForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const name = document.querySelector("#managerNameInput").value.trim();
  const phone = document.querySelector("#managerPhoneInput").value.trim();
  if (name.length < 3) {
    showMessage("اكتب اسمك كامل.", true);
    return;
  }
  const digits = normalizePhoneDigits(phone);
  if (digits.length < 10 || digits.length > 15) {
    showMessage("رقم التليفون مش صحيح. اكتبه بالأرقام.", true);
    return;
  }
  const previousPhone = managerProfile ? managerProfile.phone : "";
  managerProfile = { name, phone };
  if (!saveManagerProfileLocally()) {
    showMessage("تعذر حفظ بياناتك على الموبايل.", true);
    return;
  }
  if (managerRegistrationReturn === "session") {
    hideEntryScreens();
    document.querySelector("#appContent").hidden = false;
    document.querySelector("#managerProfile").hidden = false;
    showSessionBar("مدير: " + managerProfile.name);
    renderManagerProfile();
    showMessage("اتحفظت بياناتك الجديدة.");
    await saveManagerToCloud(previousPhone);
    return;
  }
  await startManagerSession();
  await saveManagerToCloud(previousPhone);
});

document.querySelector("#editManagerProfileButton").addEventListener("click", () => {
  showManagerDetailsForm("session");
});

document.querySelector("#managerRegistrationBackButton").addEventListener("click", () => {
  if (managerRegistrationReturn === "session") {
    hideEntryScreens();
    document.querySelector("#appContent").hidden = false;
    document.querySelector("#managerProfile").hidden = false;
    showSessionBar("مدير: " + managerProfile.name);
    renderManagerProfile();
    showMessage("");
    return;
  }
  showRoleGate();
});

renderDriverSelection();
renderCars();
showRoleGate();

// ===== إشعار النسخة الجديدة =====
// رقم البناء ده بيتحط جوّه نسخة الـ APK وقت البناء (شوف .github/workflows/build-android-apk.yml).
// في نسخة الويب بيفضل زي ما هو، وعلى كده بنعرف إحنا في متصفح ولا في تطبيق أندرويد.
const ANDROID_BUILD_NUMBER = "__ANDROID_BUILD_NUMBER__";
// نسخة الملفات اللي شغالة دلوقتي. لازم تتغير مع CACHE_NAME في sw.js ومع ?v= في index.html.
const APP_VERSION = "15";
const UPDATE_DISMISSED_STORAGE_KEY = "tajMasterUpdateDismissedV1";
const LATEST_RELEASE_API_URL =
  "https://api.github.com/repos/abrahammohamed143-bit/taj-master/releases/latest";
const LATEST_RELEASE_PAGE_URL =
  "https://github.com/abrahammohamed143-bit/taj-master/releases/latest";

const updateBanner = document.querySelector("#updateBanner");
const updateBannerText = document.querySelector("#updateBannerText");
const updateBannerButton = document.querySelector("#updateBannerButton");
const updateBannerClose = document.querySelector("#updateBannerClose");

function readStoredValue(key) {
  try {
    return localStorage.getItem(key) || "";
  } catch {
    return "";
  }
}

function writeStoredValue(key, value) {
  try {
    localStorage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}

function isAndroidApp() {
  return /^\d+$/.test(ANDROID_BUILD_NUMBER);
}

// بيعرض شريط صغير تحت. لو المستخدم قفله قبل كده لنفس النسخة مش بيرجع تاني.
function showUpdateBanner(message, buttonLabel, onPress, versionKey) {
  if (!updateBanner || !updateBannerText || !updateBannerButton || !updateBannerClose) {
    return;
  }
  if (readStoredValue(UPDATE_DISMISSED_STORAGE_KEY) === versionKey) {
    return;
  }
  updateBannerText.textContent = message;
  updateBannerButton.textContent = buttonLabel;
  updateBannerButton.onclick = onPress;
  updateBannerClose.onclick = () => {
    writeStoredValue(UPDATE_DISMISSED_STORAGE_KEY, versionKey);
    updateBanner.hidden = true;
  };
  updateBanner.hidden = false;
}

function openLatestReleasePage() {
  const link = document.createElement("a");
  link.href = LATEST_RELEASE_PAGE_URL;
  link.rel = "noopener";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

// نسخة الويب: بنقارن رقم النسخة اللي شغالة بنسخة الـ service worker اللي على السيرفر
// (نفس رقم CACHE_NAME اللي بيتغير مع كل تحديث). لو فيه أحدث بنعرض الإشعار.
function watchWebUpdates() {
  if (!("serviceWorker" in navigator)) {
    return;
  }

  const hadController = Boolean(navigator.serviceWorker.controller);
  let registration = null;
  let announced = false;

  const applyWebUpdate = () => {
    let reloaded = false;
    const reload = () => {
      if (reloaded) {
        return;
      }
      reloaded = true;
      window.location.reload();
    };
    navigator.serviceWorker.addEventListener("controllerchange", reload, { once: true });
    if (registration && registration.waiting) {
      registration.waiting.postMessage({ type: "SKIP_WAITING" });
      window.setTimeout(reload, 1500);
      return;
    }
    reload();
  };

  const announce = () => {
    if (announced) {
      return;
    }
    // بنجيب نسخة sw.js من الشبكة (مش من الكاش) عشان نعرف آخر نسخة نزلت.
    fetch("./sw.js?ts=" + Date.now(), { cache: "no-store" })
      .then((response) => (response.ok ? response.text() : ""))
      .then((text) => {
        const match = /CACHE_NAME\s*=\s*"taj-master-v(\d+)"/.exec(text);
        const latestVersion = match ? Number(match[1]) : 0;
        if (!latestVersion || latestVersion <= Number(APP_VERSION)) {
          return;
        }
        announced = true;
        showUpdateBanner(
          "فيه نسخة جديدة من تاج ماستر جاهزة. اضغط تحديث عشان تشتغل عليها.",
          "تحديث",
          applyWebUpdate,
          "web:" + latestVersion
        );
      })
      .catch(() => {});
  };

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    if (hadController) {
      announce();
    }
  });

  window.addEventListener("load", () => {
    navigator.serviceWorker
      .register("./sw.js")
      .then((registered) => {
        registration = registered;
        registered.addEventListener("updatefound", () => {
          const installing = registered.installing;
          if (!installing) {
            return;
          }
          installing.addEventListener("statechange", () => {
            if (installing.state === "installed") {
              announce();
            }
          });
        });
        announce();
      })
      .catch(() => {});
  });
}

// تطبيق أندرويد: التطبيق مش بيحدّث نفسه، فبنقارن رقم بنائه بآخر نسخة منشورة على GitHub.
// لو مفيش نت أو الـ API رجّع خطأ، مفيش إشعار ومفيش رسالة خطأ.
function checkAndroidRelease() {
  const ownBuild = Number(ANDROID_BUILD_NUMBER);
  const options = { cache: "no-store" };
  let timeoutId = null;
  if (typeof AbortController === "function") {
    const controller = new AbortController();
    options.signal = controller.signal;
    timeoutId = window.setTimeout(() => controller.abort(), 8000);
  }
  const clearTimer = () => {
    if (timeoutId) {
      window.clearTimeout(timeoutId);
      timeoutId = null;
    }
  };
  fetch(LATEST_RELEASE_API_URL, options)
    .then((response) => {
      clearTimer();
      return response.ok ? response.json() : null;
    })
    .then((release) => {
      const tag = release && release.tag_name ? String(release.tag_name) : "";
      const match = /apk-build-(\d+)/.exec(tag);
      if (!match) {
        return;
      }
      const latestBuild = Number(match[1]);
      if (!Number.isFinite(latestBuild) || latestBuild <= ownBuild) {
        return;
      }
      showUpdateBanner(
        "نزلت نسخة جديدة من تطبيق تاج ماستر. نزّلها عشان يوصلك آخر تحديث.",
        "تحميل النسخة الجديدة",
        openLatestReleasePage,
        "android:" + latestBuild
      );
    })
    .catch(() => {
      clearTimer();
    });
}

if (isAndroidApp()) {
  window.addEventListener("load", checkAndroidRelease);
} else {
  watchWebUpdates();
}
