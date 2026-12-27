// جسر Firebase (Firestore) لتطبيق تاج ماستر.
// إعدادات الويب هنا عامة بطبيعتها، والحماية كلها في قواعد Firestore.
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  serverTimestamp,
  setDoc
} from "https://www.gstatic.com/firebasejs/12.5.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCk6RvaAwhzDUN3L0jryYKAFK_vR6ry7DY",
  authDomain: "taj-master.firebaseapp.com",
  projectId: "taj-master",
  storageBucket: "taj-master.firebasestorage.app",
  messagingSenderId: "56789994520",
  appId: "1:56789994520:web:708477a865c5e7f7bbc76d"
};

const DRIVERS_COLLECTION = "drivers";
const MANAGERS_COLLECTION = "managers";

let databasePromise = null;

function getDatabase() {
  if (!databasePromise) {
    databasePromise = Promise.resolve().then(() =>
      getFirestore(initializeApp(firebaseConfig))
    );
  }
  return databasePromise;
}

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

function driverKey(phone) {
  return toWhatsAppNumber(phone) || normalizePhoneDigits(phone);
}

async function saveDriver(profile) {
  try {
    const database = await getDatabase();
    await setDoc(doc(database, DRIVERS_COLLECTION, driverKey(profile.phone)), {
      name: String(profile.name || "").trim(),
      phone: String(profile.phone || "").trim(),
      waPhone: toWhatsAppNumber(profile.phone),
      car: String(profile.car || ""),
      updatedAt: serverTimestamp()
    });
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

async function saveManager(profile) {
  try {
    const database = await getDatabase();
    const key = driverKey(profile.phone);
    const previousKey = profile.previousPhone ? driverKey(profile.previousPhone) : "";
    await setDoc(doc(database, MANAGERS_COLLECTION, key), {
      name: String(profile.name || "").trim(),
      phone: String(profile.phone || "").trim(),
      waPhone: toWhatsAppNumber(profile.phone),
      updatedAt: serverTimestamp()
    });
    // لو المدير غيّر رقمه، السجل القديم بيتفضى عشان مايتعرضش مرتين.
    if (previousKey && previousKey !== key) {
      await setDoc(doc(database, MANAGERS_COLLECTION, previousKey), {
        name: "",
        phone: "",
        waPhone: "",
        updatedAt: serverTimestamp()
      });
    }
    return { ok: true };
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

async function getManager(phone) {
  const database = await getDatabase();
  const snapshot = await getDoc(doc(database, MANAGERS_COLLECTION, driverKey(phone)));
  if (!snapshot.exists()) {
    return null;
  }
  return Object.assign({ id: snapshot.id }, snapshot.data());
}

async function listManagers() {
  const database = await getDatabase();
  const snapshot = await getDocs(collection(database, MANAGERS_COLLECTION));
  return snapshot.docs
    .map((item) => Object.assign({ id: item.id }, item.data()))
    .filter((item) => String(item.name || "").trim() && String(item.phone || "").trim());
}

async function getDriver(phone) {
  const database = await getDatabase();
  const snapshot = await getDoc(doc(database, DRIVERS_COLLECTION, driverKey(phone)));
  if (!snapshot.exists()) {
    return null;
  }
  return Object.assign({ id: snapshot.id }, snapshot.data());
}

async function listDrivers() {
  const database = await getDatabase();
  const snapshot = await getDocs(collection(database, DRIVERS_COLLECTION));
  return snapshot.docs.map((item) => Object.assign({ id: item.id }, item.data()));
}

window.TajMasterCloud = {
  saveDriver,
  getDriver,
  listDrivers,
  saveManager,
  getManager,
  listManagers,
  toWhatsAppNumber,
  driverKey,
  projectId: firebaseConfig.projectId
};
window.dispatchEvent(new Event("taj-cloud-ready"));
