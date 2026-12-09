// One place for the app's settings. Values can be overridden at build time with VITE_* env vars.
export const SERVER_URL = import.meta.env.VITE_SERVER_URL || "http://localhost:3001";

// Public website. Invite links point here so friends without the app can join from any browser.
export const WEB_URL = (import.meta.env.VITE_WEB_URL || "https://whimsical-pika-395013.netlify.app").replace(/\/$/, "");

// TODO before App Store submission: replace with a real inbox you check (Apple requires published contact info
// for apps with user-generated content). example.com is a placeholder that goes nowhere.
export const SUPPORT_EMAIL = import.meta.env.VITE_SUPPORT_EMAIL || "sclassdetroit@icloud.com";

// Where the hosted copies of the legal pages live (bundled copies are in /legal/ inside the app).
export const PRIVACY_URL = `${WEB_URL}/legal/privacy.html`;
export const TERMS_URL = `${WEB_URL}/legal/terms.html`;

export const APP_VERSION = import.meta.env.VITE_APP_VERSION || "1.0.0";
