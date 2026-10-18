(() => {
  const button = document.querySelector("#pick-contacts");
  const form = document.querySelector("#device-contacts-form");
  const payload = document.querySelector("#contacts-json");
  const status = document.querySelector("#contacts-status");
  if (!button || !form || !payload || !status) return;

  if (!window.isSecureContext || !navigator.contacts?.select) {
    button.disabled = true;
    status.textContent = "منتقي جهات الاتصال غير مدعوم في هذا المتصفح. استخدم ملف CSV أدناه.";
    return;
  }

  button.addEventListener("click", async () => {
    button.disabled = true;
    status.textContent = "اختر جهات الاتصال من النافذة التي ستظهر...";
    try {
      const contacts = await navigator.contacts.select(["name", "tel"], { multiple: true });
      const normalized = contacts.map((contact) => ({
        name: Array.isArray(contact.name) ? contact.name.join(" ").trim() : String(contact.name || "").trim(),
        phone: Array.isArray(contact.tel) ? String(contact.tel[0] || "").trim() : String(contact.tel || "").trim(),
        notes: ""
      }));
      if (!normalized.length) {
        status.textContent = "لم يتم اختيار أي جهة اتصال.";
        return;
      }
      payload.value = JSON.stringify(normalized);
      status.textContent = `تم اختيار ${normalized.length} جهة. جارٍ الحفظ...`;
      form.submit();
    } catch (error) {
      status.textContent = error?.name === "AbortError"
        ? "تم إلغاء اختيار جهات الاتصال."
        : "تعذر الوصول إلى جهات الاتصال؛ استخدم ملف CSV بدلًا من ذلك.";
    } finally {
      button.disabled = false;
    }
  });
})();
