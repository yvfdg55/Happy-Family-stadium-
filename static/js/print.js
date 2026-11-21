(() => {
  document.querySelectorAll("[data-print-trigger]").forEach((button) => {
    button.addEventListener("click", () => window.print());
  });

  document.querySelectorAll("[data-print-payment]").forEach((button) => {
    button.addEventListener("click", () => {
      const selectedPayment = button.closest("[data-payment-row]");
      if (!selectedPayment) return;

      document.body.dataset.printMode = "single-payment";
      selectedPayment.classList.add("print-selected");

      const clearPrintMode = () => {
        document.body.removeAttribute("data-print-mode");
        selectedPayment.classList.remove("print-selected");
      };

      window.addEventListener("afterprint", clearPrintMode, { once: true });
      window.print();
      window.setTimeout(clearPrintMode, 60_000);
    });
  });
})();
