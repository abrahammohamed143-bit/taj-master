// جسر Firebase (Firestore) لتطبيق تاج ماستر.
// إعدادات الويب هنا عامة بطبيعتها، والحماية كلها في قواعد Firestore.
import { initializeApp } from "https://www.gstatic.com/firebasejs/12.5.0/firebase-app.js";
import {
  collection,
  doc,
  getDoc,
  getDocs,
  getFirestore,
  runTransaction,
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

// كل عربية بتبقى مستند واحد في المجموعة دي، واسم المستند هو رقم العربية.
// اللي مكتوب في المستند هو السائق اللي ماسك العربية، فمفيش مصدرين للحقيقة.
const CARS_COLLECTION = "cars";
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

function carFields(profile) {
  return {
    name: String(profile.name || "").trim(),
    phone: String(profile.phone || "").trim(),
    waPhone: toWhatsAppNumber(profile.phone),
    updatedAt: serverTimestamp()
  };
}

// حجز العربية: معاملة واحدة بتقرا المستند وبتكتبه، فلو اتنين سائقين
// حاولوا يحجزوا نفس العربية في نفس اللحظة، واحد بس بينجح والتاني بيترفض.
async function claimCar(profile) {
  const carNumber = String(profile.car || "").trim();
  const phone = String(profile.phone || "").trim();
  if (!carNumber) {
    return { ok: false, error: "missing car" };
  }
  try {
    const database = await getDatabase();
    const reference = doc(database, CARS_COLLECTION, carNumber);
    return await runTransaction(database, async (transaction) => {
      const snapshot = await transaction.get(reference);
      if (snapshot.exists()) {
        const holder = snapshot.data() || {};
        if (String(holder.phone || "").trim() !== phone) {
          return {
            ok: false,
            taken: true,
            holder: {
              name: String(holder.name || ""),
              phone: String(holder.phone || "")
            }
          };
        }
      }
      transaction.set(reference, carFields(profile));
      return { ok: true };
    });
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

// تفريغ العربية: بيمسح المستند بس لو اللي طالب التفريغ هو اللي ماسكها.
async function releaseCar(carNumber, phone) {
  const number = String(carNumber || "").trim();
  if (!number) {
    return { ok: false, error: "missing car" };
  }
  try {
    const database = await getDatabase();
    const reference = doc(database, CARS_COLLECTION, number);
    return await runTransaction(database, async (transaction) => {
      const snapshot = await transaction.get(reference);
      if (!snapshot.exists()) {
        return { ok: true, released: false };
      }
      const holder = snapshot.data() || {};
      if (String(holder.phone || "").trim() !== String(phone || "").trim()) {
        return { ok: false, error: "not the holder" };
      }
      transaction.delete(reference);
      return { ok: true, released: true };
    });
  } catch (error) {
    return { ok: false, error: String((error && error.message) || error) };
  }
}

async function listCars() {
  const database = await getDatabase();
  const snapshot = await getDocs(collection(database, CARS_COLLECTION));
  return snapshot.docs.map((item) =>
    Object.assign({ id: item.id, car: item.id }, item.data())
  );
}

async function getCarForPhone(phone) {
  const cars = await listCars();
  const digits = String(phone || "").trim();
  return cars.find((item) => String(item.phone || "").trim() === digits) || null;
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

window.TajMasterCloud = {
  claimCar,
  releaseCar,
  listCars,
  getCarForPhone,
  saveManager,
  getManager,
  listManagers,
  toWhatsAppNumber,
  driverKey,
  projectId: firebaseConfig.projectId
};
window.dispatchEvent(new Event("taj-cloud-ready"));
