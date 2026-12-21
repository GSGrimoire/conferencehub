// Offentlig konfiguration. Den publishable key er beregnet til browseren;
// adgangen styres af rækkesikkerheden i databasen. Læg ALDRIG en secret key her.
window.CH_CONFIG = {
  supabaseUrl: "https://vczueyxesistyzwyotyv.supabase.co",
  publishableKey: "sb_publishable_2PkU-i95QoiT3tOIIqbqow_TS2x5p3Z",
  emailLogin: true,         // Formularen vises først, når emailTurnstileSiteKey er udfyldt.
  emailTurnstileSiteKey: "0x4AAAAAAGeo1qCnhx3xKFg_", // Offentlig Turnstile-nøgle. Den hemmelige nøgle konfigureres i Supabase.
};
