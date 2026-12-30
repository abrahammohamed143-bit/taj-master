// نسخة احتياطية لتاج ماستر: بتجمع كل بيانات التطبيق المحفوظة على الجهاز
// (الملاحظات، إسناد الأوناش، ملف السائق/المدير) في ملف JSON واحد، وتقدر ترجّعها بعد التثبيت.
// الملف بيتحفظ بمشاركته مع تطبيق تاني (درايف، واتساب، ملفات…) عن طريق جسر أندرويد.
(function () {
  var APP_ID = "taj-master";
  var PANEL_ID = "backupPanel";

  function storageDump() {
    var out = {};
    for (var i = 0; i < localStorage.length; i += 1) {
      var key = localStorage.key(i);
      out[key] = localStorage.getItem(key);
    }
    return out;
  }

  function toBase64(text) {
    var bytes = new TextEncoder().encode(text);
    var binary = "";
    for (var i = 0; i < bytes.length; i += 1) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function todayStamp() {
    var now = new Date();
    var pad = function (n) { return n < 10 ? "0" + n : String(n); };
    return now.getFullYear() + "-" + pad(now.getMonth() + 1) + "-" + pad(now.getDate());
  }

  function message(text, isError) {
    var el = document.getElementById("backupMessage");
    if (!el) {
      window.alert(text);
      return;
    }
    el.textContent = text;
    el.style.color = isError ? "#b3261e" : "#1b5e20";
  }

  function exportBackup() {
    try {
      var payload = {
        app: APP_ID,
        version: 1,
        exportedAt: new Date().toISOString(),
        data: storageDump()
      };
      var json = JSON.stringify(payload, null, 2);
      var filename = "taj-master-backup-" + todayStamp() + ".json";
      var bridge = window.TajMasterAndroid;
      if (bridge && typeof bridge.saveBackup === "function") {
        bridge.saveBackup(filename, toBase64(json));
        message("جهزت النسخة الاحتياطية — اختار المكان اللي تحفظ فيه.");
        return;
      }
      var blob = new Blob([json], { type: "application/json" });
      var url = URL.createObjectURL(blob);
      var link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
      message("نزلت النسخة الاحتياطية.");
    } catch (error) {
      message("مقدرتش أعمل النسخة الاحتياطية.", true);
    }
  }

  function importBackup(file) {
    var reader = new FileReader();
    reader.onerror = function () { message("مقدرتش أقرا الملف.", true); };
    reader.onload = function () {
      try {
        var parsed = JSON.parse(String(reader.result));
        if (!parsed || parsed.app !== APP_ID || !parsed.data) {
          message("الملف ده مش نسخة احتياطية من تاج ماستر.", true);
          return;
        }
        var count = 0;
        Object.keys(parsed.data).forEach(function (key) {
          localStorage.setItem(key, parsed.data[key]);
          count += 1;
        });
        message("تم استرجاع " + count + " مجموعة بيانات. جاري إعادة تحميل التطبيق…");
        window.setTimeout(function () { window.location.reload(); }, 1200);
      } catch (error) {
        message("الملف فيه مشكلة ومقدرتش أقراه.", true);
      }
    };
    reader.readAsText(file);
  }

  function buildPanel() {
    var wrap = document.createElement("div");
    wrap.id = PANEL_ID;
    wrap.style.cssText = [
      "position:fixed", "inset-inline-end:12px", "inset-block-end:12px", "z-index:9999",
      "font-family:inherit", "direction:rtl"
    ].join(";");

    var toggle = document.createElement("button");
    toggle.type = "button";
    toggle.textContent = "نسخة احتياطية";
    toggle.style.cssText = [
      "background:#1b5e20", "color:#fff", "border:0", "border-radius:999px",
      "padding:10px 16px", "font-size:14px", "box-shadow:0 2px 8px rgba(0,0,0,.25)"
    ].join(";");

    var panel = document.createElement("div");
    panel.style.cssText = [
      "display:none", "margin-block-end:8px", "background:#fff", "color:#111",
      "border-radius:12px", "padding:12px", "box-shadow:0 4px 16px rgba(0,0,0,.25)",
      "width:min(78vw,280px)", "font-size:14px"
    ].join(";");
    panel.innerHTML =
      '<p style="margin:0 0 8px;font-weight:700">نسخة احتياطية من بيانات تاج ماستر</p>' +
      '<p style="margin:0 0 10px;line-height:1.5">الملاحظات وبيانات الأوناش والسائق محفوظة على الجهاز بس. خد نسخة قبل ما تمسح التطبيق أو تغيّر التليفون.</p>';

    var exportBtn = document.createElement("button");
    exportBtn.type = "button";
    exportBtn.textContent = "تنزيل نسخة";
    exportBtn.style.cssText = "width:100%;margin-block-end:8px;padding:10px;border-radius:8px;border:0;background:#1b5e20;color:#fff;font-size:14px";

    var importBtn = document.createElement("button");
    importBtn.type = "button";
    importBtn.textContent = "استرجاع نسخة";
    importBtn.style.cssText = "width:100%;padding:10px;border-radius:8px;border:1px solid #1b5e20;background:#fff;color:#1b5e20;font-size:14px";

    var input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json";
    input.style.display = "none";

    var msg = document.createElement("p");
    msg.id = "backupMessage";
    msg.style.cssText = "margin:10px 0 0;font-size:13px;line-height:1.5";

    panel.appendChild(exportBtn);
    panel.appendChild(importBtn);
    panel.appendChild(input);
    panel.appendChild(msg);

    toggle.addEventListener("click", function () {
      panel.style.display = panel.style.display === "none" ? "block" : "none";
    });
    exportBtn.addEventListener("click", exportBackup);
    importBtn.addEventListener("click", function () { input.click(); });
    input.addEventListener("change", function (event) {
      var file = event.target.files && event.target.files[0];
      if (file) {
        importBackup(file);
      }
      input.value = "";
    });

    wrap.appendChild(panel);
    wrap.appendChild(toggle);
    document.body.appendChild(wrap);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", buildPanel);
  } else {
    buildPanel();
  }
})();
