import { PRIVACY_URL, TERMS_URL } from "../lib/config.js";

// Shows the bundled privacy policy / terms inside the app (works offline), with a link to the hosted copy.
export default function LegalViewer({ page, onClose }) {
  if (!page) return null;
  const isPrivacy = page === "privacy";
  return (
    <div className="sheet-backdrop legal-backdrop" role="dialog" aria-modal="true" aria-label={isPrivacy ? "Privacy Policy" : "Terms of Use"}>
      <div className="sheet legal-sheet">
        <div className="sheet-head">
          <strong>{isPrivacy ? "Privacy Policy" : "Terms of Use"}</strong>
          <button type="button" className="ghost small-button" onClick={onClose}>Done</button>
        </div>
        <iframe className="legal-frame" title={isPrivacy ? "Privacy Policy" : "Terms of Use"} src={isPrivacy ? "/legal/privacy.html" : "/legal/terms.html"} />
        <a className="legal-link" href={isPrivacy ? PRIVACY_URL : TERMS_URL} target="_blank" rel="noreferrer">Open the online version</a>
      </div>
    </div>
  );
}
