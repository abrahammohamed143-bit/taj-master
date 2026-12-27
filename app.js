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
const NOTES_STORAGE_KEY = "tajMasterNotesByCarV1";
const CRANE_NOTES_STORAGE_KEY = "tajMasterCraneNotesV1";
const CRANE_ASSIGNMENTS_STORAGE_KEY = "tajMasterCraneAssignmentsV1";
const DRIVER_CAR_STORAGE_KEY = "tajMasterSelectedDriverCarV1";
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

function saveSelectedDriverCar(carNumber) {
  try {
    localStorage.setItem(DRIVER_CAR_STORAGE_KEY, carNumber);
    selectedDriverCar = carNumber;
    renderDriverSelection();
    renderCars(searchInput.value);
    return true;
  } catch {
    showMessage("تعذر حفظ العربية المختارة.", true);
    return false;
  }
}

function renderDriverSelection() {
  document.querySelector("#selectedDriverCar").textContent =
    selectedDriverCar ? "العربية " + selectedDriverCar : "لم يتم الاختيار";
  document.querySelector("#changeDriverCarButton").textContent =
    selectedDriverCar ? "تغيير العربية" : "اختار العربية";
}

function renderDriverAssignmentSection() {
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
  } else {
    status.textContent = selectedDriverCar
      ? "العربية المختارة حاليًا: " + selectedDriverCar
      : "اختر العربية التي تركبها.";
    button.textContent = "اختار العربية دي";
    button.disabled = false;
  }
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

document.querySelector("#selectDriverCarButton").addEventListener("click", () => {
  if (selectedCategory !== "cars" || selectedCar === null) {
    return;
  }
  if (saveSelectedDriverCar(selectedCar)) {
    renderDriverAssignmentSection();
    showMessage("اتحفظت العربية " + selectedCar + " كعربيتك.");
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

renderDriverSelection();
renderCars();

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  });
}
