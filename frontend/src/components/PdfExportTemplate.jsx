import React, { useMemo } from "react";
import brandLogo from "../assets/meloniq-logo-trimmed.png";
import SoapRecommendationCard from "./SoapRecommendationCard";
import { getApiEndpoint } from "../config/api";

export default function PdfExportTemplate({ report, lastCapturedPhoto, pdfTemplateRef }) {
  const docId = useMemo(() => {
    const code = Math.floor(10000 + Math.random() * 90000);
    return `MLQ-${code}`;
  }, [report]);

  if (!report) return null;

  const skinType = report.skinType ?? report.skin_type ?? "unclear";
  const moisture = typeof report.moisture === "number" && Number.isFinite(report.moisture)
    ? Math.max(0, Math.min(100, Math.round(report.moisture)))
    : null;
  const oiliness = typeof report.oiliness === "number" && Number.isFinite(report.oiliness)
    ? Math.max(0, Math.min(100, Math.round(report.oiliness)))
    : null;
  const moistureLevel = report.moistureLevel
    || (moisture === null ? null : moisture < 40 ? "Low" : moisture <= 70 ? "Medium" : "Good");

  const tips = Array.isArray(report.tips)
    ? report.tips
    : Array.isArray(report.care_tips)
      ? report.care_tips
      : [];

  const soaps = (
    Array.isArray(report.products)
      ? report.products
      : Array.isArray(report.recommendedSoaps)
        ? report.recommendedSoaps
        : []
  ).slice(0, 2);

  const observations = Array.isArray(report.observations) && report.observations.length > 0
    ? report.observations
    : [
        {
          label: "Skin Type",
          detail: skinType === "unclear" ? "No clear read" : `${skinType} skin profile`,
        },
        ...(moisture !== null
          ? [{ label: "Moisture Index", detail: `${moisture} / 100 (${moistureLevel})` }]
          : []),
        ...(oiliness !== null
          ? [{ label: "Oiliness Score", detail: `${oiliness} / 100` }]
          : []),
        ...(report.redness
          ? [{ label: "Surface Tone", detail: "Mild redness detected; favor soothing botanicals." }]
          : []),
      ];

  const summaryText = report.summary
    || (skinType === "unclear"
      ? "A clear reading could not be determined from this image."
      : `Cosmetic reading indicates ${skinType} skin${moisture !== null ? ` with a moisture index of ${moisture}/100` : ""}.`);

  const caveatsText = report.caveats
    || "This analysis is a cosmetic estimate and is not a substitute for advice from a dermatologist.";

  return (
    <div className="pdf-export-template-container" aria-hidden="true">
      <div ref={pdfTemplateRef} className="pdf-export-template">
        <div>
          <div className="pdf-header">
            <div className="pdf-brand">
              <a href="https://meloniq-eta.vercel.app/" target="_blank" rel="noopener noreferrer" className="pdf-brand-link">
                <img src={brandLogo} alt="Meloniq Logo" className="pdf-brand-logo" crossOrigin="anonymous" />
              </a>
              <div className="pdf-subhead">AI Skin Analysis Report</div>
            </div>
            <div className="pdf-meta">
              <div className="pdf-meta-title">CONFIDENTIAL COSMETIC REPORT</div>
              <div>Date: {new Date().toISOString().split("T")[0]}</div>
              <div>Doc ID: {docId}</div>
            </div>
          </div>

          <div className="pdf-overview">
            {lastCapturedPhoto && (
              <div className="pdf-photo-wrapper">
                <img className="pdf-photo" src={lastCapturedPhoto} alt="Captured portrait" />
              </div>
            )}
            <div className="pdf-summary-block">
              <div className="pdf-eyebrow">Cosmetic Skin Type Evaluation</div>
              <h2 className="pdf-skin-heading">
                {skinType === "unclear" ? "No Clear Read" : `${skinType} skin`}
              </h2>
              {moistureLevel && (
                <div className="pdf-badge">Hydration: {moistureLevel}</div>
              )}
              <p className="pdf-summary-text">{summaryText}</p>
            </div>
          </div>

          {observations.length > 0 && (
            <>
              <div className="pdf-section-heading">Detailed Skin Metric Observations</div>
              <div className="pdf-grid">
                {observations.map((obs, i) => (
                  <div key={i} className="pdf-card">
                    <div className="pdf-card-label">{obs.label || obs.name || obs.title || "Observation"}</div>
                    <div className="pdf-card-detail">{obs.detail || obs.description || obs.text || (typeof obs === "string" ? obs : "")}</div>
                  </div>
                ))}
              </div>
            </>
          )}

          {tips.length > 0 && (
            <>
              <div className="pdf-section-heading">Care Notes & Daily Regimen</div>
              <ul className="pdf-tips-list">
                {tips.map((tip, i) => (
                  <li key={i} className="pdf-tip-item">
                    {typeof tip === "string" ? tip : (tip.tip || tip.text || tip.detail || JSON.stringify(tip))}
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>

        {soaps.length > 0 && (
          <div style={{ marginTop: "12px", marginBottom: "12px" }}>
            <div className="pdf-section-heading">Recommended Meloniq Soaps</div>
            <div className="soap-grid">
              {soaps.map((rec, index) => (
                <SoapRecommendationCard
                  key={rec.id || rec.soap?.id || index}
                  recommendation={rec}
                  getApiEndpoint={getApiEndpoint}
                />
              ))}
            </div>
          </div>
        )}

        <div>
          <div className="pdf-caveats">{caveatsText}</div>
          <div className="pdf-footer">
            <span>
              Meloniq • <a href="https://meloniq-eta.vercel.app/" target="_blank" rel="noopener noreferrer" style={{ color: "inherit", textDecoration: "none" }}>https://meloniq-eta.vercel.app</a> • Handmade botanical care inspired by calm rituals.
            </span>
            <span>Page 1 of 1</span>
          </div>
        </div>
      </div>
    </div>
  );
}
