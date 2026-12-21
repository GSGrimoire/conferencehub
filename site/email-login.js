// ConferenceHub: passwordless email code sign-in. Enabled only after sender review.
"use strict";
(() => {
  const RESEND_WAIT_MS = 60_000;
  // Supabase lader projektet vælge kodelængde 6–10 cifre (Authentication → Providers → Email → OTP length).
  // Det live projekt sender 8 cifre; vi accepterer hele intervallet, så siden ikke afhænger af indstillingen.
  const CODE_PATTERN = /^\d{6,10}$/;

  // Egne tekster, så modulet også virker (og kan testes) uden site/i18n.js. Sproget følger CH_I18N.
  const STR = {
    da: {
      rate: "For mange forsøg. Vent mindst ét minut, før du prøver igen.",
      badCode: "Koden er forkert eller udløbet. Kontrollér koden, eller bed om en ny.",
      badEmail: "E-mailadressen er ikke gyldig. Kontrollér adressen og prøv igen.",
      verifyFail: "Kunne ikke kontrollere koden. Prøv igen eller bed om en ny kode.",
      sendFail: "Kunne ikke sende en kode. Kontrollér adressen og prøv senere.",
      resend: "Send ny kode", resendWait: "Send ny kode ({s} s)",
      wait: "Vent {s} sekunder, før du beder om en ny kode.",
      captcha: "Gennemfør sikkerhedskontrollen, og prøv igen.",
      sending: "Sender engangskode…",
      sent: "Koden er sendt. Den er gyldig i 10 minutter.",
      codeFormat: "Skriv koden fra din mail. Den består af 6–10 cifre.",
      verifying: "Kontrollerer engangskode…",
      done: "Du er logget ind.",
      captchaFail: "Sikkerhedskontrollen kunne ikke indlæses. Luk dialogen, og prøv igen.",
    },
    en: {
      rate: "Too many attempts. Wait at least one minute before you try again.",
      badCode: "The code is wrong or has expired. Check the code, or ask for a new one.",
      badEmail: "The email address is not valid. Check the address and try again.",
      verifyFail: "Could not check the code. Try again or ask for a new code.",
      sendFail: "Could not send a code. Check the address and try again later.",
      resend: "Send a new code", resendWait: "Send a new code ({s} s)",
      wait: "Wait {s} seconds before you ask for a new code.",
      captcha: "Complete the security check and try again.",
      sending: "Sending sign-in code…",
      sent: "The code is sent. It is valid for 10 minutes.",
      codeFormat: "Enter the code from your email. It has 6–10 digits.",
      verifying: "Checking sign-in code…",
      done: "You are signed in.",
      captchaFail: "The security check could not load. Close the dialog and try again.",
    },
  };
  const lang = () => { const l = window.CH_I18N?.lang; return typeof l === "string" && Object.hasOwn(STR, l) ? l : "da"; };
  const tr = (key, vars) => STR[lang()][key].replace(/\{(\w+)\}/g, (m, k) => (vars && k in vars ? String(vars[k]) : m));

  function emailError(error, phase) {
    const code = String(error?.code || "").toLowerCase();
    const text = String(error?.message || "").toLowerCase();
    if (/rate_limit|too_many_requests|429/.test(code) || /rate limit|too many requests|after 60 seconds|seconds.*wait/.test(text)) {
      return tr("rate");
    }
    if (phase === "verify" && (/expired|invalid|token/.test(code) || /expired|invalid|token|otp/.test(text))) {
      return tr("badCode");
    }
    if (phase === "send" && (/email_address_invalid/.test(code) || /invalid email/.test(text))) {
      return tr("badEmail");
    }
    return phase === "verify" ? tr("verifyFail") : tr("sendFail");
  }

  function setup(auth, { captcha, doc = document, clock = {} }) {
    const get = (id) => doc.getElementById(id);
    const form = get("login-email");
    const verifyForm = get("login-email-verify");
    const emailInput = get("login-email-input");
    const codeInput = get("login-email-code");
    const sendButton = get("login-email-send");
    const verifyButton = get("login-email-confirm");
    const resendButton = get("login-email-resend");
    const resetButton = get("login-email-reset");
    const target = get("login-email-target");
    const message = get("login-msg");
    if (![form, verifyForm, emailInput, codeInput, sendButton, verifyButton, resendButton, resetButton, target, message].every(Boolean)) {
      throw new Error("Email login form is incomplete");
    }

    const now = clock.now || (() => Date.now());
    const startInterval = clock.setInterval || ((fn, ms) => setInterval(fn, ms));
    const stopInterval = clock.clearInterval || ((id) => clearInterval(id));
    let pendingEmail = "";
    let lastSentEmail = "";
    let resendAvailableAt = 0;
    let timer = null;
    let sending = false;
    let verifying = false;
    let generation = 0;

    function updateResend() {
      const remaining = Math.max(0, Math.ceil((resendAvailableAt - now()) / 1000));
      resendButton.textContent = remaining ? tr("resendWait", { s: remaining }) : tr("resend");
      resendButton.disabled = remaining > 0 || sending || verifying;
      if (!remaining && timer !== null) {
        stopInterval(timer);
        timer = null;
      }
      return remaining;
    }

    function countdown() {
      if (timer !== null) stopInterval(timer);
      timer = startInterval(updateResend, 1000);
      updateResend();
    }

    async function sendCode(email) {
      if (sending || verifying || !email) return;
      const remaining = lastSentEmail === email ? Math.max(0, Math.ceil((resendAvailableAt - now()) / 1000)) : 0;
      if (remaining > 0) {
        message.textContent = tr("wait", { s: remaining });
        updateResend();
        return;
      }
      const captchaToken = captcha.getResponse();
      if (!captchaToken) {
        message.textContent = tr("captcha");
        return;
      }
      const requestGeneration = generation;
      sending = true;
      sendButton.disabled = true;
      resendButton.disabled = true;
      message.textContent = tr("sending");
      try {
        const { error } = await auth.signInWithOtp({ email, options: { shouldCreateUser: true, captchaToken } });
        if (error) throw error;
        lastSentEmail = email;
        resendAvailableAt = now() + RESEND_WAIT_MS;
        if (requestGeneration !== generation) return;
        pendingEmail = email;
        target.textContent = email;
        form.hidden = true;
        verifyForm.hidden = false;
        codeInput.value = "";
        codeInput.focus();
        message.textContent = tr("sent");
        countdown();
      } catch (error) {
        if (requestGeneration === generation) message.textContent = emailError(error, "send");
      } finally {
        sending = false;
        sendButton.disabled = false;
        if (requestGeneration === generation) captcha.reset();
        updateResend();
      }
    }

    function reset({ focus = true } = {}) {
      generation++;
      pendingEmail = "";
      emailInput.value = "";
      target.textContent = "";
      codeInput.value = "";
      form.hidden = false;
      verifyForm.hidden = true;
      message.textContent = "";
      verifyButton.disabled = verifying;
      if (timer !== null) { stopInterval(timer); timer = null; }
      // Keep the last-send timestamp so reopening the dialog cannot bypass cooldown.
      updateResend();
      if (focus) emailInput.focus();
    }

    form.onsubmit = async (event) => {
      event.preventDefault();
      await sendCode(emailInput.value.trim());
    };

    resendButton.onclick = async () => {
      if (pendingEmail) await sendCode(pendingEmail);
    };

    verifyForm.onsubmit = async (event) => {
      event.preventDefault();
      // Mellemrum og bindestreger (fx "1234 5678" eller "1234-5678") fjernes før kontrollen.
      const token = codeInput.value.replace(/[\s-]/g, "");
      if (verifying || sending) return;
      if (!pendingEmail || !CODE_PATTERN.test(token)) {
        message.textContent = tr("codeFormat");
        return;
      }
      const requestGeneration = generation;
      verifying = true;
      verifyButton.disabled = true;
      updateResend();
      message.textContent = tr("verifying");
      try {
        const { error } = await auth.verifyOtp({ email: pendingEmail, token, type: "email" });
        if (error) throw error;
        if (requestGeneration === generation) message.textContent = tr("done");
      } catch (error) {
        if (requestGeneration === generation) message.textContent = emailError(error, "verify");
      } finally {
        verifying = false;
        verifyButton.disabled = false;
        updateResend();
      }
    };

    resetButton.onclick = () => reset();
    form.hidden = false;
    verifyForm.hidden = true;
    updateResend();
    // Kaldes ved sprogskift, så knappen "Send ny kode" følger med.
    return { reset, refresh: updateResend };
  }

  function createCaptcha(container, siteKey) {
    let loading;
    let widget = null;
    let wanted = false;

    function loadTurnstile() {
      if (window.turnstile) return Promise.resolve(window.turnstile);
      loading ??= new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
        script.onload = () => window.turnstile ? resolve(window.turnstile) : reject(new Error("Turnstile unavailable"));
        script.onerror = () => {
          script.remove();
          reject(new Error("Turnstile unavailable"));
        };
        document.head.append(script);
      }).catch((error) => {
        loading = undefined;
        throw error;
      });
      return loading;
    }

    return {
      async open() {
        wanted = true;
        container.hidden = false;
        try {
          const api = await loadTurnstile();
          if (!wanted || widget !== null) return;
          container.textContent = "";
          widget = api.render(container, {
            sitekey: siteKey,
            action: "email_code",
            language: lang(),
            size: "compact",
            appearance: "interaction-only",
            "response-field": false,
          });
        } catch {
          if (wanted) container.textContent = tr("captchaFail");
        }
      },
      close() {
        wanted = false;
        if (widget !== null) window.turnstile.remove(widget);
        widget = null;
        container.textContent = "";
        container.hidden = true;
      },
      getResponse() {
        return widget === null ? "" : window.turnstile.getResponse(widget);
      },
      reset() {
        if (widget !== null) window.turnstile.reset(widget);
      },
    };
  }

  window.CHEmailLogin = { setup, createCaptcha };
})();
